import { favorites } from "../catalogue/context.js";
import { randomUUID } from "node:crypto";
import { identities, digest, issue } from "./auth.js";
import { groupOrders } from "./groups.js";
import { savedChats } from "./saved.js";
export { mcpCredential } from "./auth.js";
import {
  command,
  CommerceError,
  secret,
  type Address,
  type Command,
  type Preferences,
} from "./input.js";
import {
  cartWarnings,
  location,
  quote,
  safetyChecks,
  statusAt,
  subtotal,
  type Line,
} from "./rules.js";
import {
  bump,
  saveSafety,
  linesFor,
  lockOwner,
  orderFields,
  type Owner,
  type Run,
  type Tx,
} from "./store.js";

import type { Search } from "../catalogue/query.js";
type City = NonNullable<Search["city"]>;
import { canTightenDiet, mergeSearch } from "../mcp/policy.js";
import {
  answered,
  held,
  limitsFor,
  restrictSearch,
  safetySchema,
  unclear,
  type Safety,
} from "./safety.js";

// Different digest domains stop a token from crossing audiences or stages.
const domains = {
  browser: "",
  extra: "twiggy/checkout/extra/v1:",
  mcp: "twiggy/mcp/checkout/v1:",
};
const confirmationHash = (
  token: string,
  domain: keyof typeof domains,
  group?: GroupCart,
) =>
  digest(
    (group ? "twiggy/group/" + group.id + "/v1:" : "") +
      domains[domain] +
      token,
  );
/** What a group changes about a checkout. Every other rule stays the same. */
export type GroupCart = {
  id: string;
  lines: Line[];
  preferences: Preferences;
  filters: Safety["filters"];
  /** Everything else that an approval has to stand for. */
  bound: object;
  warnings: string[];
  placed(orderId: string): Promise<void>;
};
// The table only accepts a stored EXTRA stage above ₹2,000. A smaller over-budget
// total waits as REVIEW, where the extra digest domain still marks its real stage.
const extraStage = (total: number) => (total > 2000 ? "EXTRA" : "REVIEW");
const stale = () =>
  new CommerceError(409, "Checkout changed or expired. Request a new preview.");
function cartView(
  version: number,
  lines: Line[],
  budget: number | null,
  at: Date,
) {
  const total = subtotal(lines);
  return {
    warnings: cartWarnings(lines, total, budget, at),
    version,
    restaurantId: lines[0]?.restaurantId ?? null,
    items: lines.map(({ dishId, name, unitPrice, quantity, spice_level }) => ({
      spice_level,
      dishId,
      name,
      unitPrice,
      quantity,
    })),
    subtotal: total,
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

export type Checkout = Extract<
  Command,
  {
    action:
      | "inspect"
      | "mcpPreview"
      | "mcpPlace"
      | "preview"
      | "confirm"
      | "extra"
      | "place";
  }
>;
export async function checkout(
  tx: Tx,
  owner: Owner,
  c: Checkout,
  now: () => Date,
  speed: number,
  group?: GroupCart,
) {
  const { userId, version } = owner;
  const preferences = group?.preferences ?? owner.preferences;
  const where = { userId_version: { userId, version } };
  const quoting =
    c.action === "preview" ||
    c.action === "inspect" ||
    c.action === "mcpPreview";
  const suppliedHash = quoting
    ? undefined
    : c.action === "mcpPlace"
      ? confirmationHash(c.confirmation_id, "mcp")
      : confirmationHash(
          c.token,
          c.action === "extra" ? "extra" : "browser",
          group,
        );
  const previous = quoting
    ? null
    : await tx.checkoutConfirmation.findFirst({
        where: {
          userId,
          version: c.action === "mcpPlace" ? version : c.version,
          tokenHash: suppliedHash,
        },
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
    const expected: string[] = {
      confirm: ["REVIEW"],
      extra: [extraStage(previous.total)],
      place: ["READY"],
      mcpPlace: ["REVIEW", "READY"],
    }[c.action];
    if (
      !expected.includes(previous.stage) ||
      (c.action !== "mcpPlace" && previous.total !== c.total) ||
      previous.expiresAt <= now()
    )
      throw stale();
  }
  if (c.action !== "mcpPlace" && c.version !== version) throw stale();
  const lines = group?.lines ?? (await linesFor(tx, userId));
  const at = now();
  const maxEta = quoting ? (c.maxEta ?? null) : previous!.maxEta;
  const preview = quote(
    lines,
    preferences,
    at,
    speed,
    maxEta,
    group?.filters ?? owner.safety.filters,
    !!group,
  );
  const { total } = preview;
  const delivery = owner.addresses.find((a) => a.active) ?? {
    city: preferences.city ?? preview.restaurant.city,
    lat: preferences.lat,
    lng: preferences.lng,
  };
  const snapshotHash = digest(
    JSON.stringify({
      userId,
      version,
      lines,
      preview,
      delivery,
      safety: owner.safety,
      group: group?.bound,
    }),
  );
  const reference = "quote_" + digest("display:" + snapshotHash);
  // Keep saved preferences and coordinates off the MCP wire.
  const publicQuote = () => {
    const {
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
      overBudget,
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
      overBudget,
    };
  };
  if (c.action === "inspect") return publicQuote();
  if (c.action === "preview" && c.reference && c.reference !== reference)
    throw stale();
  if (
    previous &&
    (previous.snapshotHash !== snapshotHash || previous.expiresAt <= at)
  )
    throw stale();
  // One decision covers both reasons. approveAbove2000 is an older name for it.
  const approved =
    c.action === "mcpPlace" && (c.approveExtra || c.approveAbove2000);
  const reasons = [
    preview.overBudget && "over the saved budget of ₹" + preferences.budget,
    total > 2000 && "above ₹2,000",
  ]
    .filter(Boolean)
    .join(" and ");
  if (c.action === "mcpPlace" && preview.extraRequired) {
    const asked = previous!.stage === "READY";
    if (!asked) {
      const moved = await tx.checkoutConfirmation.updateMany({
        where: {
          userId,
          version,
          tokenHash: suppliedHash,
          stage: "REVIEW",
          expiresAt: { gt: at },
          snapshotHash,
          total,
        },
        data: { stage: "READY" },
      });
      if (moved.count !== 1) throw stale();
    }
    // Returned, not thrown, so that the recorded request is committed.
    if (!asked || !approved)
      return new CommerceError(
        403,
        "Nothing was placed. The total of ₹" +
          total +
          " is " +
          reasons +
          ". Show the user this total and ask for explicit approval. If they agree, call place_order again with the same confirmation_id and approveExtra: true. If they decline, do not call it again.",
      );
  }
  if (c.action === "place" || c.action === "mcpPlace") {
    const consumed = await tx.checkoutConfirmation.updateMany({
      where: {
        userId,
        version,
        tokenHash: suppliedHash,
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
        delivery,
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
    // A group order leaves the organizer's own cart as it is.
    if (group) await group.placed(created.id);
    else await tx.cartItem.deleteMany({ where: { userId } });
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
    tokenHash: confirmationHash(
      token,
      c.action === "mcpPreview"
        ? "mcp"
        : stage === "EXTRA"
          ? "extra"
          : "browser",
      group,
    ),
    snapshotHash,
    total,
    maxEta,
    expiresAt,
    stage:
      stage === "EXTRA"
        ? extraStage(total)
        : c.action === "mcpPreview" && preview.extraRequired
          ? "REVIEW"
          : stage,
  } as const;
  if (!previous)
    await tx.checkoutConfirmation.upsert({
      where,
      create: { ...data, userId, version },
      update: data,
    });
  else await tx.checkoutConfirmation.update({ where, data });
  if (c.action === "mcpPreview")
    return { ...publicQuote(), confirmation_id: token, expiresAt };
  // Only for the review in the browser. The MCP quote stays as it is.
  const checks = safetyChecks(
    preview,
    group?.filters ?? owner.safety.filters,
    group && { unknown: group.warnings.length > 0 },
  );
  if (group) {
    // The merged restrictions would tell the organizer about the others.
    const { preferences: _, warnings, ...rest } = preview;
    void _;
    return {
      ...rest,
      checks,
      warnings: [...warnings, ...group.warnings],
      delivery,
      version,
      stage,
      expiresAt,
      token,
    };
  }
  return { ...preview, checks, delivery, version, stage, expiresAt, token };
}
/** Food from one city cannot be delivered in another, so the user decides first. */
async function leaveCart(tx: Tx, owner: Owner, city: City, empty?: true) {
  const [line] = await linesFor(tx, owner.userId);
  if (!line || line.city === city) return;
  if (!empty)
    throw new CommerceError(
      409,
      `Your cart has food from ${line.city}. Empty it to switch to ${city}.`,
    );
  await tx.cartItem.deleteMany({ where: { userId: owner.userId } });
}
const otherAddress = (a: Address, city: string) =>
  new CommerceError(
    409,
    `Your selected address “${a.label}” is in ${a.city}. In your profile, select an address in ${city}, or remove this one first.`,
  );
/** The chat follows a city that the user chose outside it. */
const movedTo = (safety: Safety, city: City): Safety => ({
  ...safety,
  filters: { ...safety.filters, city },
});
async function changeAddress(
  tx: Tx,
  owner: Owner,
  c: Extract<
    Command,
    { action: "addAddress" | "editAddress" | "deleteAddress" | "selectAddress" }
  >,
) {
  const { addresses, userId, preferences } = owner;
  if ("address" in c) location({ ...preferences, ...c.address });
  const old = addresses.find((a) => a.active);
  let safety: Safety | undefined;
  if (c.action === "addAddress") {
    if (addresses.length >= 10)
      throw new CommerceError(422, "Save at most ten addresses.");
    addresses.push({ ...c.address, id: randomUUID(), active: false });
  } else {
    const i = addresses.findIndex((a) => a.id === c.id);
    if (i < 0) throw new CommerceError(404, "Address not found.");
    if (c.action === "deleteAddress") addresses.splice(i, 1);
    else if (c.action === "editAddress")
      addresses[i] = { ...addresses[i], ...c.address };
    else for (const a of addresses) a.active = a.id === c.id;
  }
  const active = addresses.find((a) => a.active);
  if (active && active !== old) {
    const chosen = owner.safety.filters.city;
    if (
      [preferences.city, chosen].some((city) => city && city !== active.city)
    ) {
      if (c.action !== "selectAddress")
        throw new CommerceError(
          409,
          `To move to ${active.city}, save it as a new address and select that one.`,
        );
      if (!c.confirmCityChange)
        throw new CommerceError(
          409,
          "Confirm the change of delivery city when selecting an address.",
        );
      await leaveCart(tx, owner, active.city, c.emptyCart);
      if (chosen) safety = movedTo(owner.safety, active.city);
    }
  }
  const point = active
    ? { city: active.city, lat: active.lat, lng: active.lng }
    : old
      ? { lat: null, lng: null }
      : {};
  await tx.user.update({
    where: { id: userId },
    data: { addresses, ...point, ...(safety && { safety }) },
    select: { id: true },
  });
  return { addresses, version: await bump(tx, owner) };
}
export function commerce(run: Run, now = () => new Date(), speed = 15) {
  async function history(tx: Tx, userId: string) {
    const rows = await tx.order.findMany({
      // A group order says what friends like, not what this user likes.
      where: { userId, status: { not: "CANCELLED" }, group: null },
      orderBy: [{ placedAt: "desc" }, { id: "desc" }],
      take: 20,
      select: {
        status: true,
        placedAt: true,
        restaurantId: true,
        restaurant: { select: { cuisine: true } },
        items: {
          take: 25,
          orderBy: { dishId: "asc" },
          select: { dishId: true },
        },
      },
    });
    const at = now();
    return favorites(
      rows.filter((o) => statusAt(o.status, o.placedAt, at) === "DELIVERED"),
    );
  }
  async function underway(tx: Tx, userId: string) {
    const at = now();
    const rows = await tx.order.findMany({
      where: { userId, status: { notIn: ["CANCELLED", "DELIVERED"] } },
      orderBy: [{ placedAt: "desc" }, { id: "desc" }],
      take: 5,
      select: orderFields,
    });
    return rows
      .filter((o) => statusAt(o.status, o.placedAt, at) !== "DELIVERED")
      .map(({ id, total, items }) => ({
        id,
        total,
        dishes: items.map((i) => i.name).join(", "),
      }));
  }
  async function discovery(bearer: string, query: Search, menu = false) {
    return run(async (tx) => {
      const owner = await lockOwner(tx, digest(bearer), now);
      if (unclear(owner.safety))
        throw new CommerceError(
          409,
          "Resolve the pending restriction in chat first.",
        );
      const q = restrictSearch(
        mergeSearch(owner.preferences, query),
        owner.safety,
      );
      return {
        q,
        memory:
          menu || q.q || q.restaurant || q.cuisine
            ? undefined
            : await history(tx, owner.userId),
      };
    });
  }
  async function mcpContext(bearer: string) {
    return run(async (tx) => {
      const { safety, preferences, version, userId } = await lockOwner(
        tx,
        digest(bearer),
        now,
        "mcp",
      );
      return {
        safety,
        preferences,
        version,
        history: () => run((t) => history(t, userId)),
      };
    });
  }
  async function beginTurn(
    bearer: string,
    change: (state: Safety, p: Preferences) => Safety,
    withOrders = false,
  ) {
    return run(async (tx) => {
      const owner = await lockOwner(tx, digest(bearer), now);
      const { safety, preferences } = owner;
      let version = owner.version;
      const next = safetySchema.parse(change(safety, preferences));
      if (JSON.stringify(next) !== JSON.stringify(safety)) {
        version = await saveSafety(tx, owner, next);
      }
      // The turn replays the message once against the prior state, with the new cart version.
      const [line] = await linesFor(tx, owner.userId);
      const venue = line?.restaurantId
        ? { id: line.restaurantId, name: line.restaurantName, city: line.city }
        : undefined;
      return {
        safety,
        preferences,
        version,
        priorVersion: owner.version,
        venue,
        // Only this user's orders that are still on their way.
        active: withOrders ? await underway(tx, owner.userId) : undefined,
      };
    });
  }
  async function execute(
    bearer: string,
    input: unknown,
    audience: "trusted" | "mcp" = "trusted",
  ) {
    if (!secret.safeParse(bearer).success)
      throw new CommerceError(401, "Authentication required.");
    const parsed = command.parse(input);
    const mcp = audience === "mcp";
    const omitted =
      (parsed.action === "add" ||
        parsed.action === "update" ||
        parsed.action === "remove" ||
        parsed.action === "inspect" ||
        parsed.action === "mcpPreview") &&
      parsed.version === undefined;
    if (omitted && !mcp) throw new CommerceError(400, "Cart version required.");
    const hash = digest(bearer);
    const result = await run(async (tx) => {
      const owner = await lockOwner(tx, hash, now, audience);
      // Resolved under the owner lock, so it cannot race another cart change.
      const c = omitted ? { ...parsed, version: owner.version } : parsed;
      if (!mcp && (c.action === "mcpPreview" || c.action === "mcpPlace"))
        throw new CommerceError(403, "MCP session required.");
      if (
        mcp &&
        ![
          "cart",
          "add",
          "update",
          "remove",
          "inspect",
          "mcpPreview",
          "mcpPlace",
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
          "mcpPreview",
          "mcpPlace",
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
      if (c.action === "me")
        return {
          // Only the terms the user must answer, never the conversation.
          limits: { ...owner.safety.filters, ...limitsFor(owner.safety) },
          email: owner.email,
          displayName: owner.displayName,
          preferences,
          addresses: owner.addresses,
          version,
          expiresAt: owner.expiresAt,
        };
      if (c.action === "addresses")
        return { addresses: owner.addresses, version };
      if (c.action === "history") {
        const orders = await tx.order.findMany({
          where: { userId },
          select: { ...orderFields, delivery: true },
          orderBy: [{ placedAt: "desc" }, { id: "desc" }],
          take: 50,
        });
        const at = now();
        return {
          orders: orders.map((o) => ({
            ...o,
            status: statusAt(o.status, o.placedAt, at),
          })),
        };
      }
      if (c.action === "logout") {
        await tx.authSession.update({
          where: { tokenHash: hash, userId },
          data: { revokedAt: now() },
        });
        return { revoked: true };
      }
      if (c.action === "preferences") return { preferences, version };
      if (c.action === "cart")
        return cartView(
          version,
          await linesFor(tx, userId),
          preferences.budget,
          now(),
        );
      if (c.action === "track" || c.action === "cancel")
        return order(tx, userId, c.orderId, c.action === "cancel", now);
      if (
        c.action === "inspect" ||
        c.action === "mcpPreview" ||
        c.action === "mcpPlace" ||
        c.action === "preview" ||
        c.action === "confirm" ||
        c.action === "extra" ||
        c.action === "place"
      )
        return checkout(tx, owner, c, now, speed);
      if (c.version !== version)
        throw new CommerceError(409, "Stale cart version. Refresh the cart.");
      if (c.action === "restriction") {
        const next = answered(owner.safety, c.term, c.answer);
        if (!next)
          throw new CommerceError(409, "That question is no longer open.");
        return {
          version: await saveSafety(tx, owner, next),
          limits: { ...next.filters, ...limitsFor(next) },
        };
      }
      const active = owner.addresses.find((a) => a.active);
      const chat = owner.safety.filters;
      if (c.action === "switchCity") {
        const { city } = c;
        if (active && active.city !== city) throw otherAddress(active, city);
        await leaveCart(tx, owner, city, c.emptyCart);
        // Without a saved city only the chat moves. Old coordinates never stay.
        if (
          (preferences.city && preferences.city !== city) ||
          (!preferences.city && preferences.lat !== null)
        )
          await tx.user.update({
            where: { id: userId },
            data: { city, lat: null, lng: null },
          });
        const next = movedTo(owner.safety, city);
        return { version: await saveSafety(tx, owner, next) };
      }
      if (c.action === "newChat") {
        const { diet, excludeAllergens } = chat;
        const next: Safety = c.forget
          ? { filters: {}, unresolved: [], limitQuestions: [] }
          : {
              ...owner.safety,
              filters: {
                // "Non-veg" is a taste. Every other diet is a limit.
                ...(diet && diet !== "nonveg" && { diet }),
                ...(excludeAllergens && { excludeAllergens }),
              },
              limitQuestions: [],
            };
        if (c.emptyCart) await tx.cartItem.deleteMany({ where: { userId } });
        return { version: await saveSafety(tx, owner, next) };
      }
      if (c.action === "dropLimit") {
        const filters = { ...chat };
        delete filters[c.limit];
        if (
          ["diet", "excludeAllergens", "maxTotal", "maxPrice"].includes(
            c.limit,
          ) &&
          !c.confirmRemoval
        )
          throw new CommerceError(403, "Confirm the removal of this limit.");
        const rest = chat.excludeAllergens?.filter((a) => a !== c.allergen);
        if (c.limit === "excludeAllergens" && c.allergen && rest?.length)
          filters.excludeAllergens = rest;
        return {
          version: await saveSafety(tx, owner, { ...owner.safety, filters }),
        };
      }
      if (
        c.action === "addAddress" ||
        c.action === "editAddress" ||
        c.action === "selectAddress" ||
        c.action === "deleteAddress"
      )
        return changeAddress(tx, owner, c);
      if (c.action === "save") {
        const p = c.preferences;
        location(p);
        const newDiet = !mcp && p.diet !== preferences.diet;
        // "Non-veg" and "egg" in chat ask for a dish. They restrict nobody.
        const strict =
          chat.diet === "nonveg" || chat.diet === "egg" ? undefined : chat.diet;
        if (
          !mcp &&
          !c.confirmRemoval &&
          (!canTightenDiet(preferences.diet, p.diet) ||
            (newDiet && strict && !canTightenDiet(strict, p.diet)) ||
            (preferences.budget !== null &&
              (p.budget === null || p.budget > preferences.budget)))
        )
          throw new CommerceError(
            403,
            "Confirm removal of saved dietary or budget limits.",
          );
        if (mcp && c.displayName !== undefined)
          throw new CommerceError(403, "Trusted session required.");
        if (!mcp && active && p.city && active.city !== p.city)
          throw otherAddress(active, p.city);
        if (
          active &&
          (active.city !== p.city ||
            active.lat !== p.lat ||
            active.lng !== p.lng)
        )
          throw new CommerceError(
            409,
            "Edit or remove the selected address first.",
          );
        if (
          mcp &&
          p.city &&
          chat.city &&
          p.city !== chat.city &&
          p.city !== preferences.city
        )
          throw new CommerceError(
            409,
            "City conflicts with chat restrictions.",
          );
        if (
          mcp &&
          ((preferences.budget !== null &&
            (p.budget === null || p.budget > preferences.budget)) ||
            !canTightenDiet(preferences.diet, p.diet) ||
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
        if (!mcp && p.city && p.city !== preferences.city)
          await leaveCart(tx, owner, p.city, c.emptyCart);
        const { diet: _, ...others } = chat;
        void _;
        const safety: Safety = {
          ...owner.safety,
          filters: {
            ...(newDiet ? others : chat),
            // "All diets" and "Unspecified" leave no diet limit in the chat.
            ...(newDiet && p.diet && p.diet !== "nonveg" && { diet: p.diet }),
            ...(!mcp && chat.city && p.city && { city: p.city }),
          },
        };
        await tx.user.update({
          where: { id: userId },
          data: {
            ...p,
            displayName: c.displayName,
            allergiesDeclared: p.exclusions !== null,
            exclusions: p.exclusions ?? [],
            ...(JSON.stringify(safety) !== JSON.stringify(owner.safety) && {
              safety,
            }),
          },
        });
        return { preferences: p, version: await bump(tx, owner) };
      }
      if (c.action === "update" && c.replacement) {
        const swap = c.replacement;
        const before = await linesFor(tx, userId);
        const old = before.find((i) => i.dishId === c.dishId);
        if (
          !old ||
          old.quantity !== c.quantity ||
          before.some((i) => i.dishId === swap.dishId)
        )
          throw stale();
        const candidate = await tx.dish.findUnique({
          where: { id: swap.dishId },
          select: { restaurant_id: true },
        });
        if (candidate?.restaurant_id !== old.restaurantId)
          throw new CommerceError(
            422,
            "Choose another dish from this restaurant.",
          );
        await tx.cartItem.update({
          where: { userId_dishId: { userId, dishId: c.dishId } },
          data: { dishId: swap.dishId },
        });
        const after = await linesFor(tx, userId);
        const next = after.find((i) => i.dishId === swap.dishId);
        if (
          !next ||
          next.restaurantId !== old.restaurantId ||
          next.unitPrice !== swap.price ||
          (swap.reason === "milder"
            ? next.spice_level >= old.spice_level
            : next.unitPrice >= old.unitPrice)
        )
          throw stale();
        quote(after, preferences, now(), speed, null, owner.safety.filters);
        return cartView(
          await bump(tx, owner),
          after,
          preferences.budget,
          now(),
        );
      }
      // One transaction: if the new dish is refused below, the old cart stays.
      if (c.action === "add" && c.switchRestaurant) {
        if (mcp) throw new CommerceError(403, "Trusted session required.");
        const [old] = await linesFor(tx, userId);
        const next = await tx.dish.findUnique({
          where: { id: c.dishId },
          select: { restaurant_id: true },
        });
        if (next && old && old.restaurantId !== next.restaurant_id)
          await tx.cartItem.deleteMany({ where: { userId } });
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
      return cartView(await bump(tx, owner), lines, preferences.budget, now());
    });
    if (result instanceof CommerceError) throw result;
    return result;
  }
  return {
    ...identities(run, now),
    discovery,
    execute,
    mcpContext,
    beginTurn,
    groups: groupOrders(run, now, speed, checkout),
    chats: savedChats(run, now),
  };
}
export type Commerce = ReturnType<typeof commerce>;
