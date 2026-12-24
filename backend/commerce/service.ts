import { randomBytes, createHash, createHmac } from "node:crypto";
import {
  command,
  CommerceError,
  secret,
  type Command,
  type Preferences,
} from "./input.js";
import { location, quote, statusAt, subtotal, type Line } from "./rules.js";
import {
  bump,
  linesFor,
  lockOwner,
  orderFields,
  type Owner,
  type Run,
  type Tx,
} from "./store.js";

import { held, safetySchema, type Safety } from "./safety.js";

// A one-way audience-specific bearer lets Genie call MCP without forwarding REST authority.
export const mcpCredential = (trusted: string) =>
  createHmac("sha256", trusted).update("twiggy/mcp/v1").digest("base64url");
const hashes = (token: string) => ({
  tokenHash: digest(token),
  mcpTokenHash: digest(mcpCredential(token)),
});
const issue = () => randomBytes(32).toString("base64url");
const digest = (input: string) =>
  createHash("sha256").update(input).digest("hex");
const stale = () =>
  new CommerceError(409, "Checkout changed or expired. Request a new preview.");
function cartView(version: number, lines: Line[]) {
  return {
    version,
    restaurantId: lines[0]?.restaurantId ?? null,
    items: lines.map(({ dishId, name, unitPrice, quantity }) => ({
      dishId,
      name,
      unitPrice,
      quantity,
    })),
    subtotal: subtotal(lines),
    currency: "INR",
  };
}
async function order(
  tx: Tx,
  userId: string,
  id: string,
  cancel: boolean,
  now: () => Date,
) {
  const current = await tx.order.findFirst({
    where: { id, userId },
    select: orderFields,
  });
  if (!current) throw new CommerceError(404, "Order not found.");
  const at = now();
  const state = statusAt(current.status, current.placedAt, at);
  if (cancel && state !== "PLACED")
    throw new CommerceError(409, "Cancellation requires PLACED status.");
  const status = cancel ? "CANCELLED" : state;
  const cancelledAt = cancel ? at : current.cancelledAt;
  if (status !== current.status)
    await tx.order.update({
      where: { id, userId },
      data: { status, cancelledAt },
    });
  return { ...current, status, cancelledAt, simulated: true, currency: "INR" };
}

type Checkout = Extract<
  Command,
  { action: "inspect" | "preview" | "confirm" | "extra" | "place" }
>;
async function checkout(
  tx: Tx,
  owner: Owner,
  c: Checkout,
  now: () => Date,
  speed: number,
) {
  const { userId, version, preferences } = owner;
  const where = { userId_version: { userId, version } };
  const quoting = c.action === "preview" || c.action === "inspect";
  const previous = quoting
    ? null
    : await tx.checkoutConfirmation.findFirst({
        where: { userId, version: c.version, tokenHash: digest(c.token) },
      });
  if (!quoting) {
    if (!previous) throw stale();
    if (
      c.action === "place" &&
      previous.stage === "USED" &&
      previous.total === c.total
    ) {
      const existing = await tx.order.findUniqueOrThrow({
        where: { userId_version: { userId, version: c.version } },
        select: { id: true },
      });
      return order(tx, userId, existing.id, false, now);
    }
    const expected = { confirm: "REVIEW", extra: "EXTRA", place: "READY" }[
      c.action
    ];
    if (
      previous.stage !== expected ||
      previous.total !== c.total ||
      previous.expiresAt <= now()
    )
      throw stale();
  }
  if (c.version !== version) throw stale();
  const lines = await linesFor(tx, userId);
  const at = now();
  const maxEta = quoting ? (c.maxEta ?? null) : previous!.maxEta;
  const preview = quote(
    lines,
    preferences,
    at,
    speed,
    maxEta,
    owner.safety.filters,
  );
  const { total } = preview;
  const snapshotHash = digest(
    JSON.stringify({ userId, version, lines, preview }),
  );
  const reference = "quote_" + digest("display:" + snapshotHash);
  if (c.action === "inspect") {
    const {
      restaurant,
      items,
      currency,
      subtotal,
      total,
      eta,
      warnings,
      confirmationRequired,
      extraRequired,
    } = preview;
    return {
      reference,
      version,
      restaurant,
      items,
      currency,
      subtotal,
      total,
      eta,
      maxEta,
      warnings,
      confirmationRequired,
      extraRequired,
    };
  }
  if (c.action === "preview" && c.reference && c.reference !== reference)
    throw stale();
  if (
    previous &&
    (previous.snapshotHash !== snapshotHash || previous.expiresAt <= at)
  )
    throw stale();
  if (c.action === "place") {
    const consumed = await tx.checkoutConfirmation.updateMany({
      where: {
        userId,
        version,
        tokenHash: digest(c.token),
        stage: "READY",
        expiresAt: { gt: at },
        snapshotHash,
        total,
      },
      data: { stage: "USED", consumedAt: at },
    });
    if (consumed.count !== 1) throw stale();
    const created = await tx.order.create({
      data: {
        userId,
        version,
        total,
        restaurantId: preview.restaurant.id,
        etaMinutes: preview.eta.minutes,
        placedAt: at,
        items: {
          createMany: {
            data: lines.map(({ dishId, name, quantity, unitPrice }) => ({
              dishId,
              name,
              quantity,
              unitPrice,
            })),
          },
        },
      },
      select: orderFields,
    });
    await tx.cartItem.deleteMany({ where: { userId } });
    await bump(tx, owner);
    return { ...created, simulated: true, currency: "INR" };
  }
  const token = issue();
  const expiresAt =
    previous?.expiresAt ??
    new Date(Math.min(at.getTime() + 300000, owner.expiresAt.getTime()));
  const stage =
    c.action === "preview"
      ? "REVIEW"
      : c.action === "confirm" && preview.extraRequired
        ? "EXTRA"
        : "READY";
  const data = {
    tokenHash: digest(token),
    snapshotHash,
    total,
    maxEta,
    expiresAt,
    stage,
  } as const;
  if (!previous)
    await tx.checkoutConfirmation.upsert({
      where,
      create: { ...data, userId, version },
      update: data,
    });
  else await tx.checkoutConfirmation.update({ where, data });
  return { ...preview, version, stage, expiresAt, token };
}
export function commerce(run: Run, now = () => new Date(), speed = 15) {
  async function create() {
    const token = issue();
    const expiresAt = new Date(now().getTime() + 24 * 3600000);
    await run((tx) =>
      tx.user.create({
        data: {
          cart: { create: {} },
          session: { create: { ...hashes(token), expiresAt } },
        },
        select: { id: true },
      }),
    );
    return { token, expiresAt, version: 0 };
  }
  async function session(bearer: string, action: "mcp" | "renew") {
    return run(async (tx) => {
      const owner = await lockOwner(tx, digest(bearer), now);
      if (action === "mcp")
        return { token: mcpCredential(bearer), expiresAt: owner.expiresAt };
      const token = issue(),
        expiresAt = new Date(now().getTime() + 86400000);
      await tx.authSession.update({
        where: { userId: owner.userId },
        data: { ...hashes(token), expiresAt },
      });
      return { token, expiresAt, version: await bump(tx, owner) };
    });
  }
  async function mcpContext(bearer: string) {
    return run(async (tx) => {
      const { safety, preferences, version } = await lockOwner(
        tx,
        digest(bearer),
        now,
        "mcp",
      );
      return { safety, preferences, version };
    });
  }
  async function beginTurn(
    bearer: string,
    change: (state: Safety, p: Preferences) => Safety,
  ) {
    return run(async (tx) => {
      const owner = await lockOwner(tx, digest(bearer), now);
      const { safety, preferences } = owner;
      let version = owner.version;
      const next = safetySchema.parse(change(safety, preferences));
      if (JSON.stringify(next) !== JSON.stringify(safety)) {
        await tx.user.update({
          where: { id: owner.userId },
          data: { safety: next },
        });
        version = await bump(tx, owner);
      }
      // The turn replays the message once against the prior state, with the new cart version.
      return { safety, preferences, version };
    });
  }
  async function execute(
    bearer: string,
    input: unknown,
    audience: "trusted" | "mcp" = "trusted",
  ) {
    if (!secret.safeParse(bearer).success)
      throw new CommerceError(401, "Authentication required.");
    const c = command.parse(input);
    const hash = digest(bearer);
    return run(async (tx) => {
      const owner = await lockOwner(tx, hash, now, audience);
      const mcp = audience === "mcp";
      if (
        mcp &&
        ![
          "cart",
          "add",
          "update",
          "remove",
          "inspect",
          "track",
          "cancel",
          "preferences",
          "save",
        ].includes(c.action)
      )
        throw new CommerceError(403, "Trusted session required.");
      if (
        held(owner.safety) &&
        [
          "add",
          "update",
          "inspect",
          "preview",
          "confirm",
          "extra",
          "place",
        ].includes(c.action)
      )
        throw new CommerceError(
          409,
          "Resolve the pending restriction in chat before continuing.",
        );
      const { userId, version, preferences } = owner;
      if (c.action === "logout") {
        await tx.authSession.update({
          where: { tokenHash: hash, userId },
          data: { revokedAt: now() },
        });
        return { revoked: true };
      }
      if (c.action === "preferences") return { preferences, version };
      if (c.action === "cart")
        return cartView(version, await linesFor(tx, userId));
      if (c.action === "track" || c.action === "cancel")
        return order(tx, userId, c.orderId, c.action === "cancel", now);
      if (
        c.action === "inspect" ||
        c.action === "preview" ||
        c.action === "confirm" ||
        c.action === "extra" ||
        c.action === "place"
      )
        return checkout(tx, owner, c, now, speed);
      if (c.version !== version)
        throw new CommerceError(409, "Stale cart version. Refresh the cart.");
      if (c.action === "save") {
        const p = c.preferences;
        location(p);
        if (
          mcp &&
          ((preferences.budget !== null &&
            (p.budget === null || p.budget > preferences.budget)) ||
            (preferences.diet &&
              preferences.diet !== p.diet &&
              !(preferences.diet === "veg" && p.diet === "jain")) ||
            (preferences.city && preferences.city !== p.city) ||
            p.lat !== preferences.lat ||
            p.lng !== preferences.lng)
        )
          throw new CommerceError(
            403,
            "Cannot weaken saved preferences or change location.",
          );
        if (
          preferences.exclusions?.some((a) => !p.exclusions?.includes(a)) &&
          (mcp || !c.confirmRemoval)
        )
          throw new CommerceError(
            403,
            "Explicit confirmation required to remove allergy exclusions.",
          );
        await tx.user.update({
          where: { id: userId },
          data: {
            ...p,
            allergiesDeclared: p.exclusions !== null,
            exclusions: p.exclusions ?? [],
          },
        });
        return { preferences: p, version: await bump(tx, owner) };
      }
      if (c.action === "clear")
        await tx.cartItem.deleteMany({ where: { userId } });
      else {
        const dishId = c.dishId;
        const where = { userId, dishId };
        if (c.action === "remove") {
          if (!(await tx.cartItem.deleteMany({ where })).count)
            throw new CommerceError(404, "Cart item not found.");
        } else {
          const existing = await tx.cartItem.findUnique({
            where: { userId_dishId: where },
          });
          if (c.action === "update" && !existing)
            throw new CommerceError(404, "Cart item not found.");
          const quantity =
            c.quantity + (c.action === "add" ? (existing?.quantity ?? 0) : 0);
          if (quantity > 100)
            throw new CommerceError(422, "Maximum quantity is 100 per dish.");
          if (existing)
            await tx.cartItem.update({
              where: { userId_dishId: where },
              data: { quantity },
            });
          else {
            if (
              !(await tx.dish.findUnique({
                where: { id: dishId },
                select: { id: true },
              }))
            )
              throw new CommerceError(404, "Dish not found.");
            await tx.cartItem.create({ data: { ...where, quantity } });
          }
        }
      }
      const lines = await linesFor(tx, userId);
      if (c.action === "add" || c.action === "update")
        quote(lines, preferences, now(), speed, null, owner.safety.filters);
      return cartView(await bump(tx, owner), lines);
    });
  }
  return { create, execute, session, mcpContext, beginTurn };
}
export type Commerce = ReturnType<typeof commerce>;
