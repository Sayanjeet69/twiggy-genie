import { z } from "zod";
import { Prisma } from "../../database/generated/client.js";
import type { Allergen } from "../../database/generated/enums.js";
import { dietMatches, preferenceFilter } from "../../shared/diet.js";
import type {
  GroupInvitation,
  GroupState,
  GroupSummary,
  GroupView,
} from "../../shared/group.js";
import { hoursNotice } from "../catalogue/delivery.js";
import { searchQuery, type Search } from "../catalogue/query.js";
import { isAllergen } from "../genie/exclusions.js";
import { mergedDiet } from "../mcp/policy.js";
import { digest, issue } from "./auth.js";
import {
  command,
  CommerceError,
  dishId,
  prefs,
  secret,
  version,
  type Preferences,
} from "./input.js";
import { location, quote, statusAt, subtotal, type Line } from "./rules.js";
import { held, repaired, safetySchema, type Safety } from "./safety.js";
import type { checkout, Checkout, GroupCart } from "./service.js";
import { lockOwner, orderFields, type Run, type Tx } from "./store.js";

// Several people fill one cart here. The rules, the approval and the order are
// the ones of a personal checkout. See docs/groups.md.
export const maxMembers = 15;
const maxActive = 5;
const inviteMs = 2 * 3600000;
const lifeMs = 12 * 3600000;
const inviteDigest = (invite: string) =>
  digest("twiggy/group/invite/v1:" + invite);

// Letters of any language, but no control or direction characters.
const label = (max: number, pattern: RegExp) =>
  z.string().trim().min(1).max(max).regex(pattern);
const personName = label(40, /^[^\p{C}<>@]+$/u);
const createSchema = z.strictObject({
  name: label(60, /^[^\p{C}<>]+$/u),
  displayName: personName,
});
const joinSchema = z.strictObject({ invite: secret, displayName: personName });
const inviteSchema = z.strictObject({ invite: secret });
const amount = z.int().min(0).max(100);
// `seen` is the caller's own quantity on their screen. It stops a repeated click
// or an old page, but not two friends who add dishes at the same time.
const putSchema = z.strictObject({ dishId, quantity: amount, seen: amount });
const revision = version;
const seen = revision.optional();
const actionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("review"), revision }),
  z.strictObject({ action: z.literal("reopen"), revision: seen }),
  z.strictObject({ action: z.literal("cancel"), revision: seen }),
  z.strictObject({ action: z.literal("leave"), revision: seen }),
  z.strictObject({
    action: z.literal("restaurant"),
    revision,
    clear: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("invite"),
    revision: seen,
    replace: z.boolean(),
  }),
  z.strictObject({
    action: z.literal("remove"),
    revision: seen,
    member: z.uuid(),
  }),
  z.strictObject({
    action: z.literal("removeItem"),
    revision: seen,
    member: z.uuid(),
    dishId,
  }),
]);
const previewSchema = z.strictObject({
  action: z.literal("preview"),
  revision,
});
const menuSchema = z.strictObject({
  q: searchQuery.shape.q,
  page: searchQuery.shape.page,
  limit: searchQuery.shape.limit,
});

const neutral = "This dish doesn’t meet the group’s dietary requirements.";
const conflict =
  "Some dishes don’t meet the group’s dietary requirements. Remove them to continue.";
const missing = () => new CommerceError(404, "Group order not found.");
const badLink = () =>
  new CommerceError(
    404,
    "This invitation link is no longer valid. Ask the organizer for a new one.",
  );
const outdated = () =>
  new CommerceError(409, "The group order changed. Check it and try again.");

type Policy = {
  /** Applies to the whole order. */
  diet: Preferences["diet"];
  allergens: Allergen[];
  unknown: boolean;
  held: boolean;
};
type Row = Line & { userId: string };

/** What one person's saved profile and chat limits mean for shared food. */
function policyOf(p: Preferences, safety: Safety): Policy {
  const f = safety.filters;
  const diets = [p.diet, f.diet];
  return {
    // Every diet in this order also satisfies the ones after it. A plain
    // "egg" or "nonveg" is a wish for the person's own dish.
    diet:
      (["jain", "veg", "eggetarian"] as const).find((d) => diets.includes(d)) ??
      null,
    allergens: [
      ...(p.exclusions ?? []),
      ...(f.excludeAllergens ?? []),
      ...safety.unresolved.filter(isAllergen),
    ],
    unknown: p.exclusions === null,
    held: held(safety),
  };
}
function combined(policies: Policy[]): Policy {
  return {
    diet:
      (["jain", "veg", "eggetarian"] as const).find((d) =>
        policies.some((p) => p.diet === d),
      ) ?? null,
    allergens: [...new Set(policies.flatMap((p) => p.allergens))].sort(),
    unknown: policies.some((p) => p.unknown),
    held: policies.some((p) => p.held),
  };
}
const fits = (d: Line, p: Policy) =>
  dietMatches(d, preferenceFilter(p.diet)) &&
  !d.allergens.some((a) => p.allergens.includes(a));

/** One line for each dish. The order itself does not repeat a dish. */
function together(rows: Row[]) {
  const lines = new Map<string, Line>();
  for (const { userId: _, ...row } of rows) {
    void _;
    const line = lines.get(row.dishId);
    if (line) line.quantity += row.quantity;
    else lines.set(row.dishId, row);
  }
  const all = [...lines.values()];
  if (all.some((l) => l.quantity > 100))
    throw new CommerceError(
      422,
      "Maximum quantity is 100 per dish for the whole group.",
    );
  return all;
}

async function contributions(tx: Tx, groupId: string, lock: boolean) {
  return tx.$queryRaw<
    Row[]
  >`SELECT i."userId",d.id AS "dishId",d.name,i.quantity,d.price AS "unitPrice",
 d.rating::float8 AS "dishRating",r.rating::float8 AS "restaurantRating",d.spice_level,d.veg_type::text AS veg_type,d.jain_friendly,d.allergens::text[] AS allergens,d.prep_minutes,
 r.id AS "restaurantId",r.name AS "restaurantName",r.city,r.lat::float8 AS lat,r.lng::float8 AS lng,r.is_open,r.open_hours,
 d.xmin::text AS "dishRevision",r.xmin::text AS "restaurantRevision"
 FROM "GroupContribution" i JOIN "Dish" d ON i."dishId"=d.id JOIN "Restaurant" r ON r.id=d.restaurant_id
 WHERE i."groupId"=${groupId}::uuid ORDER BY d.id,i."userId" ${lock ? Prisma.sql`FOR SHARE OF d,r` : Prisma.empty}`;
}
async function load(tx: Tx, id: string, lock: boolean) {
  const group = await tx.groupOrder.findUnique({
    where: { id },
    include: {
      restaurant: { select: { id: true, name: true } },
      order: { select: orderFields },
      members: {
        where: { state: "ACTIVE" },
        orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
        include: {
          user: {
            select: {
              diet: true,
              exclusions: true,
              allergiesDeclared: true,
              safety: true,
              city: true,
              lat: true,
              lng: true,
              budget: true,
            },
          },
        },
      },
    },
  });
  if (!group) throw missing();
  const members = group.members.map(({ user, ...m }) => {
    const { allergiesDeclared, exclusions, safety, ...rest } = user;
    const preferences = prefs.parse({
      ...rest,
      exclusions: allergiesDeclared ? exclusions : null,
    });
    const limits = repaired(safetySchema.parse(safety));
    return {
      ...m,
      preferences,
      safety: limits,
      policy: policyOf(preferences, limits),
    };
  });
  const host = members.find((m) => m.userId === group.organizerId);
  if (!host) throw missing();
  // The organizer comes first. Everyone else follows in the order they joined.
  members.sort((a, b) => Number(b === host) - Number(a === host));
  return {
    ...group,
    members,
    host,
    policy: combined(members.map((m) => m.policy)),
    rows: await contributions(tx, id, lock),
  };
}
type Group = Awaited<ReturnType<typeof load>>;
type Member = Group["members"][number];

const stateOf = (
  g: { status: Exclude<GroupState, "EXPIRED">; expiresAt: Date },
  at: Date,
): GroupState =>
  (g.status === "OPEN" || g.status === "REVIEW") && g.expiresAt <= at
    ? "EXPIRED"
    : g.status;
function mustBe(
  g: Parameters<typeof stateOf>[0],
  at: Date,
  ...allowed: GroupState[]
) {
  const state = stateOf(g, at);
  if (allowed.includes(state)) return;
  throw new CommerceError(
    409,
    {
      OPEN: "The organizer has to start the review first.",
      REVIEW: "The organizer is reviewing this order, so it can’t change now.",
      PLACED: "This group order was already placed.",
      CANCELLED: "This group order was cancelled.",
      EXPIRED: "This group order has expired.",
    }[state],
  );
}
/** The organizer's city, budget and hard limits decide for the whole order. */
function cartOf(g: Group, safe: boolean) {
  const { city, maxTotal, maxPrice, maxEta } = g.host.safety.filters;
  return {
    preferences: {
      ...g.host.preferences,
      diet: (safe && g.policy.diet) || "nonveg",
      exclusions: safe ? g.policy.allergens : [],
    } satisfies Preferences,
    filters: { city, maxTotal, maxPrice, maxEta },
  };
}
/** Prices, availability, city and time, without the dietary rules. */
function priced(g: Group, at: Date, speed: number) {
  const { preferences, filters } = cartOf(g, false);
  return quote(together(g.rows), preferences, at, speed, null, filters, true);
}
function heldError(g: Group, me: Member) {
  return me.policy.held
    ? "Answer the open question about your own food limits in chat first."
    : "Someone in the group has a food limit that Twiggy can’t check yet. Nothing can be added or ordered until they answer in chat.";
}
/** Throws unless everyone can share every dish. */
function mustBeSafe(g: Group, me: Member) {
  if (!g.rows.length) throw new CommerceError(422, "Add a dish first.");
  if (g.policy.held) throw new CommerceError(409, heldError(g, me));
  if (!g.rows.every((r) => fits(r, g.policy)))
    throw new CommerceError(422, conflict);
}
/** The organizer's own limits stay private, so friends get a general reason. */
function reason(e: unknown, me: Member, host: Member, rows: Row[]) {
  if (!(e instanceof CommerceError)) throw e;
  return me === host ||
    rows.some((r) => !r.is_open) ||
    /per dish/.test(e.message)
    ? e.message
    : "This goes over a delivery limit of the organizer.";
}
const unknownAllergies =
  "Not everyone in the group has told Twiggy about allergies.";

function view(g: Group, me: Member, at: Date, speed: number): GroupView {
  const mine = me === g.host;
  const status = stateOf(g, at);
  const live = status === "OPEN" || status === "REVIEW";
  // A placed order keeps the prices it was placed with.
  const paid = new Map(g.order?.items.map((i) => [i.dishId, i]));
  const rows = g.rows.map((r) => ({ ...r, ...pick(paid.get(r.dishId)) }));
  const problems: string[] = [];
  const warnings: string[] = [];
  let eta: number | null = null;
  if (live && rows.length) {
    if (g.policy.held) problems.push(heldError(g, me));
    if (!rows.every((r) => fits(r, g.policy))) problems.push(conflict);
    try {
      const q = priced(g, at, speed);
      eta = q.eta.minutes;
      if (mine) warnings.push(...q.warnings);
      else {
        const r = rows[0];
        const hours = hoursNotice(r.is_open, r.open_hours, at);
        if (hours)
          warnings.push(r.restaurantName + " is outside its listed hours.");
        warnings.push(
          "Allergens reflect catalogue labels only. Cross-contact is unknown.",
        );
      }
    } catch (e) {
      problems.push(reason(e, me, g.host, g.rows));
    }
    if (g.policy.unknown) warnings.push(unknownAllergies);
  } else if (g.order) eta = g.order.etaMinutes;
  // An exact time would tell friends how far away the organizer lives.
  if (!mine && eta !== null) eta = Math.ceil(eta / 10) * 10;
  return {
    id: g.id,
    name: g.name,
    status,
    revision: g.revision,
    organizer: mine,
    city: cityOf(g.host.preferences),
    restaurant: g.restaurant,
    members: g.members.map((m) => {
      const own = rows.filter((r) => r.userId === m.userId);
      return {
        id: m.id,
        name: m.name,
        organizer: m === g.host,
        you: m === me,
        subtotal: subtotal(own),
        items: own.map((r) => ({
          dishId: r.dishId,
          name: r.name,
          quantity: r.quantity,
          unitPrice: r.unitPrice,
          veg_type: r.veg_type,
          allergens: r.allergens,
          fits: !live || fits(r, g.policy),
        })),
      };
    }),
    total: subtotal(rows),
    eta,
    warnings,
    problems,
    inviteActive:
      status === "OPEN" && !!g.inviteHash && g.inviteExpiresAt! > at,
    inviteExpiresAt: g.inviteHash && g.inviteExpiresAt,
    expiresAt: g.expiresAt,
    ...(g.order && {
      order: {
        status: statusAt(g.order.status, g.order.placedAt, at),
        ...(mine && { id: g.order.id }),
      },
    }),
  };
}
const pick = (i?: { name: string; unitPrice: number }) =>
  i && { name: i.name, unitPrice: i.unitPrice };
const cityOf = (p: Preferences) => location(p)?.city ?? p.city;

const deadlock = (e: unknown) =>
  e instanceof Error &&
  (("code" in e && e.code === "P2034") ||
    /40P01|deadlock detected/i.test(e.message + JSON.stringify(e)));

export function groupOrders(
  run: Run,
  now: () => Date,
  speed: number,
  pay: typeof checkout,
) {
  /** Nothing was stored when the database breaks a deadlock, so try again. */
  async function safely<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    for (let tries = 1; ; tries++)
      try {
        return await run(fn);
      } catch (e) {
        if (tries === 3 || !deadlock(e)) throw e;
      }
  }
  /** Who is asking. Groups need an account, so that a seat is one person. */
  async function person(tx: Tx, bearer: string) {
    const session = await tx.authSession.findUnique({
      where: { tokenHash: digest(bearer) },
      select: {
        userId: true,
        expiresAt: true,
        revokedAt: true,
        user: { select: { email: true } },
      },
    });
    if (!session || session.revokedAt || session.expiresAt <= now())
      throw new CommerceError(401, "Invalid or expired session.");
    if (!session.user.email)
      throw new CommerceError(
        403,
        "Sign in or create an account to use group orders.",
      );
    return session.userId;
  }
  function seat(g: Group, userId: string) {
    const me = g.members.find((m) => m.userId === userId);
    // The same answer as for a group that does not exist.
    if (!me) throw missing();
    return me;
  }
  /**
   * Locks the group, then the carts of everyone in it in ID order. Each change to
   * a person's food limits takes their cart lock, so none can slip in between.
   */
  async function lockMembers(
    tx: Tx,
    groupId: string,
    userId: string,
    bearer: string,
  ) {
    await tx.$queryRaw`SELECT c."userId" FROM "Cart" c WHERE c."userId"=${userId}::uuid OR c."userId" IN
 (SELECT m."userId" FROM "GroupMember" m WHERE m."groupId"=${groupId}::uuid AND m.state='ACTIVE') ORDER BY c."userId" FOR UPDATE OF c`;
    return lockOwner(tx, digest(bearer), now);
  }
  async function enter(tx: Tx, bearer: string, id: string) {
    const userId = await person(tx, bearer);
    await tx.$queryRaw`SELECT id FROM "GroupOrder" WHERE id=${id}::uuid FOR UPDATE`;
    const member = await tx.groupMember.findUnique({
      where: { groupId_userId: { groupId: id, userId }, state: "ACTIVE" },
      select: { id: true },
    });
    if (!member) throw missing();
    const owner = await lockMembers(tx, id, userId, bearer);
    const group = await load(tx, id, true);
    return { group, owner, me: seat(group, userId) };
  }
  /** Stores one change and returns the group as it is afterwards. */
  async function changed(
    tx: Tx,
    id: string,
    userId: string,
    data: Prisma.GroupOrderUncheckedUpdateInput = {},
  ) {
    // Without food there is nothing left that ties the group to a restaurant.
    const empty = !(await tx.groupContribution.count({
      where: { groupId: id },
    }));
    await tx.groupOrder.update({
      where: { id },
      data: {
        ...(empty && { restaurantId: null }),
        ...data,
        revision: { increment: 1 },
      },
    });
    const g = await load(tx, id, false);
    return view(g, seat(g, userId), now(), speed);
  }

  async function create(bearer: string, input: unknown) {
    const { name, displayName } = createSchema.parse(input);
    return safely(async (tx) => {
      await person(tx, bearer);
      const { userId, preferences } = await lockOwner(tx, digest(bearer), now);
      if (!cityOf(preferences))
        throw new CommerceError(422, "Set your delivery city first.");
      const at = now();
      const active = await tx.groupOrder.count({
        where: {
          organizerId: userId,
          status: { in: ["OPEN", "REVIEW"] },
          expiresAt: { gt: at },
        },
      });
      if (active >= maxActive)
        throw new CommerceError(
          409,
          "You already organize " +
            maxActive +
            " group orders. Close one first.",
        );
      const invite = issue();
      const { id } = await tx.groupOrder.create({
        data: {
          organizerId: userId,
          name,
          inviteHash: inviteDigest(invite),
          inviteExpiresAt: new Date(+at + inviteMs),
          createdAt: at,
          expiresAt: new Date(+at + lifeMs),
          members: { create: { userId, name: displayName, joinedAt: at } },
        },
        select: { id: true },
      });
      const g = await load(tx, id, false);
      return { ...view(g, g.host, at, speed), invite };
    });
  }
  async function list(bearer: string) {
    return run(async (tx) => {
      const userId = await person(tx, bearer);
      const at = now();
      const rows = await tx.groupMember.findMany({
        where: {
          userId,
          state: "ACTIVE",
          group: { status: { not: "CANCELLED" }, expiresAt: { gt: at } },
        },
        orderBy: [{ joinedAt: "desc" }, { id: "desc" }],
        take: 20,
        select: {
          group: {
            select: {
              id: true,
              name: true,
              status: true,
              expiresAt: true,
              organizerId: true,
            },
          },
        },
      });
      return {
        groups: rows.map(({ group: g }): GroupSummary => ({
          id: g.id,
          name: g.name,
          status: stateOf(g, at),
          organizer: g.organizerId === userId,
        })),
      };
    });
  }
  /** Shown before joining. It changes nothing. */
  async function invitation(
    bearer: string,
    input: unknown,
  ): Promise<GroupInvitation> {
    const { invite } = inviteSchema.parse(input);
    return run(async (tx) => {
      const userId = await person(tx, bearer);
      const at = now();
      const found = await tx.groupOrder.findUnique({
        where: { inviteHash: inviteDigest(invite) },
        select: { id: true, inviteExpiresAt: true },
      });
      if (!found || found.inviteExpiresAt! <= at) throw badLink();
      const g = await load(tx, found.id, false);
      const joined = g.members.some((m) => m.userId === userId);
      if (!joined) mustBe(g, at, "OPEN");
      return {
        name: g.name,
        organizer: g.host.name,
        members: g.members.length,
        restaurant: g.restaurant?.name ?? null,
        city: cityOf(g.host.preferences),
        expiresAt: found.inviteExpiresAt!,
        joined,
        ...(joined && { id: g.id }),
      };
    });
  }
  async function join(bearer: string, input: unknown) {
    const { invite, displayName } = joinSchema.parse(input);
    return safely(async (tx) => {
      const userId = await person(tx, bearer);
      // A revoked or replaced link no longer matches once this lock is granted.
      const [found] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM "GroupOrder" WHERE "inviteHash"=${inviteDigest(invite)} AND "inviteExpiresAt">${now()} FOR UPDATE`;
      if (!found) throw badLink();
      await lockMembers(tx, found.id, userId, bearer);
      const g = await load(tx, found.id, false);
      const at = now();
      const already = g.members.find((m) => m.userId === userId);
      if (already) return view(g, already, at, speed);
      mustBe(g, at, "OPEN");
      const where = { groupId_userId: { groupId: g.id, userId } };
      const past = await tx.groupMember.findUnique({
        where,
        select: { state: true },
      });
      if (past?.state === "REMOVED")
        throw new CommerceError(
          403,
          "The organizer removed you from this group order.",
        );
      if (g.members.length >= maxMembers)
        throw new CommerceError(
          409,
          "This group order is full (" + maxMembers + " people).",
        );
      const data = {
        name: displayName,
        state: "ACTIVE" as const,
        joinedAt: at,
      };
      await tx.groupMember.upsert({
        where,
        create: { groupId: g.id, userId, ...data },
        update: data,
      });
      // Their limits apply from now on. Existing food stays and is flagged.
      return changed(tx, g.id, userId);
    });
  }
  async function get(bearer: string, id: string) {
    return run(async (tx) => {
      const userId = await person(tx, bearer);
      const g = await load(tx, id, false);
      return view(g, seat(g, userId), now(), speed);
    });
  }
  async function put(bearer: string, id: string, input: unknown) {
    const c = putSchema.parse(input);
    return safely(async (tx) => {
      const { group: g, me } = await enter(tx, bearer, id);
      const { userId } = me;
      const at = now();
      mustBe(g, at, "OPEN");
      const old = g.rows.find(
        (r) => r.userId === userId && r.dishId === c.dishId,
      );
      if ((old?.quantity ?? 0) !== c.seen) throw outdated();
      const where = {
        groupId_userId_dishId: { groupId: id, userId, dishId: c.dishId },
      };
      if (c.quantity === c.seen) return view(g, me, at, speed);
      if (!c.quantity) {
        await tx.groupContribution.delete({ where });
        return changed(tx, id, userId);
      }
      const dish = await tx.dish.findUnique({
        where: { id: c.dishId },
        select: { restaurant_id: true },
      });
      if (!dish) throw new CommerceError(404, "Dish not found.");
      if (g.restaurantId && g.restaurantId !== dish.restaurant_id)
        throw new CommerceError(
          409,
          "This group orders from one restaurant. Only the organizer can start over with another one.",
        );
      await tx.groupContribution.upsert({
        where,
        create: {
          groupId: id,
          userId,
          dishId: c.dishId,
          quantity: c.quantity,
          addedAt: at,
        },
        update: { quantity: c.quantity },
      });
      const next = { ...g, rows: await contributions(tx, id, true) };
      // Taking less is always possible. Everything below undoes the change.
      if (c.quantity > c.seen) allow(next, me, c.dishId, at);
      return changed(tx, id, userId, { restaurantId: dish.restaurant_id });
    });
  }
  function allow(g: Group, me: Member, dish: string, at: Date) {
    if (g.policy.held) throw new CommerceError(409, heldError(g, me));
    const own = g.rows.filter((r) => r.userId === me.userId);
    const line = own.find((r) => r.dishId === dish)!;
    if (!fits(line, g.policy)) throw new CommerceError(422, neutral);
    const f = me.safety.filters;
    if (
      !dietMatches(line, f.diet) ||
      line.unitPrice > (f.maxPrice ?? Infinity) ||
      line.spice_level < (f.minSpice ?? 0) ||
      line.spice_level > (f.maxSpice ?? 5) ||
      line.dishRating! < (f.minDishRating ?? 0) ||
      line.restaurantRating! < (f.minRestaurantRating ?? 0) ||
      (me !== g.host && subtotal(own) > (f.maxTotal ?? Infinity))
    )
      throw new CommerceError(
        422,
        "This dish is outside a limit you set in chat.",
      );
    try {
      priced(g, at, speed);
    } catch (e) {
      const text = reason(e, me, g.host, g.rows);
      throw new CommerceError((e as CommerceError).status, text);
    }
  }
  async function act(bearer: string, id: string, input: unknown) {
    const c = actionSchema.parse(input);
    return safely(async (tx) => {
      const { group: g, me } = await enter(tx, bearer, id);
      const { userId } = me;
      const at = now();
      const mine = me === g.host;
      if (c.action === "leave") {
        mustBe(g, at, "OPEN");
        if (mine)
          throw new CommerceError(409, "Cancel the group order instead.");
        await depart(tx, id, userId, "LEFT");
        await changed(tx, id, g.host.userId);
        return { left: true };
      }
      if (!mine)
        throw new CommerceError(403, "Only the organizer can do this.");
      if (c.action === "cancel") {
        mustBe(g, at, "OPEN", "REVIEW");
        return changed(tx, id, userId, {
          status: "CANCELLED",
        });
      }
      if (c.action === "reopen") {
        mustBe(g, at, "REVIEW");
        return changed(tx, id, userId, { status: "OPEN" });
      }
      if (c.action === "invite") {
        mustBe(g, at, "OPEN", "REVIEW");
        const invite = c.replace ? issue() : undefined;
        // The food did not change, so an approval under way stays valid.
        await tx.groupOrder.update({
          where: { id },
          data: {
            inviteHash: invite ? inviteDigest(invite) : null,
            inviteExpiresAt: new Date(Math.min(+at + inviteMs, +g.expiresAt)),
          },
        });
        const next = await load(tx, id, false);
        return {
          ...view(next, next.host, at, speed),
          ...(invite && { invite }),
        };
      }
      mustBe(g, at, "OPEN");
      if (c.action === "remove" || c.action === "removeItem") {
        const other = g.members.find((m) => m.id === c.member);
        if (!other)
          throw new CommerceError(404, "This person is not in the group.");
        if (c.action === "remove") {
          if (other === g.host)
            throw new CommerceError(409, "Cancel the group order instead.");
          await depart(tx, id, other.userId, "REMOVED");
        } else {
          const gone = await tx.groupContribution.deleteMany({
            where: { groupId: id, userId: other.userId, dishId: c.dishId },
          });
          if (!gone.count)
            throw new CommerceError(404, "This dish is no longer there.");
        }
        return changed(tx, id, userId);
      }
      // These two decide about everyone's food, so the page has to be current.
      if (c.revision !== g.revision) throw outdated();
      if (c.action === "restaurant") {
        await tx.groupContribution.deleteMany({ where: { groupId: id } });
        return changed(tx, id, userId);
      }
      mustBeSafe(g, me);
      priced(g, at, speed);
      return changed(tx, id, userId, { status: "REVIEW" });
    });
  }
  async function depart(
    tx: Tx,
    groupId: string,
    userId: string,
    state: "LEFT" | "REMOVED",
  ) {
    await tx.groupContribution.deleteMany({ where: { groupId, userId } });
    await tx.groupMember.update({
      where: { groupId_userId: { groupId, userId } },
      data: { state },
    });
  }
  async function menu(bearer: string, id: string, input: unknown) {
    const query = menuSchema.parse(input);
    return run(async (tx) => {
      const userId = await person(tx, bearer);
      const g = await load(tx, id, false);
      const me = seat(g, userId);
      if (g.policy.held) throw new CommerceError(409, heldError(g, me));
      const f = me.safety.filters;
      const host = g.host.safety.filters;
      const least = (a?: number, b?: number) =>
        a === undefined ? b : Math.min(a, b ?? Infinity);
      const q: Search = {
        ...searchQuery.parse({}),
        ...query,
        // Only the city. Exact distances would reveal the organizer's address.
        city: cityOf(g.host.preferences) as Search["city"],
        excludeAllergens: g.policy.allergens,
        maxPrice: least(f.maxPrice, host.maxPrice),
        maxTotal: least(f.maxTotal, host.maxTotal),
        maxEta: host.maxEta,
        minDishRating: f.minDishRating,
        minRestaurantRating: f.minRestaurantRating,
        minSpice: f.minSpice ?? 0,
        maxSpice: f.maxSpice ?? 5,
      };
      try {
        q.diet = mergedDiet(g.policy.diet as Search["diet"], f.diet);
      } catch {
        throw new CommerceError(422, "No dish suits both you and the group.");
      }
      return { q, restaurantId: g.restaurantId ?? undefined };
    });
  }
  async function buy(bearer: string, id: string, input: unknown) {
    const wanted = z.looseObject({ action: z.string() }).parse(input).action;
    const preview = wanted === "preview" ? previewSchema.parse(input) : null;
    const step = preview ? null : command.parse(input);
    if (
      step &&
      step.action !== "confirm" &&
      step.action !== "extra" &&
      step.action !== "place"
    )
      throw new CommerceError(400, "Unknown checkout step.");
    const result = await safely(async (tx) => {
      const { group: g, me, owner } = await enter(tx, bearer, id);
      if (me !== g.host)
        throw new CommerceError(403, "Only the organizer can check out.");
      const at = now();
      // A repeated placement finds the order that the same proof created.
      const repeated = step?.action === "place" && g.status === "PLACED";
      if (!repeated) {
        mustBe(g, at, "REVIEW");
        if (preview && preview.revision !== g.revision) throw outdated();
        mustBeSafe(g, me);
      }
      const { preferences, filters } = cartOf(g, true);
      const cart: GroupCart = {
        id,
        lines: together(g.rows),
        preferences,
        filters: { ...filters, excludeAllergens: g.policy.allergens },
        bound: {
          id,
          revision: g.revision,
          contributions: g.rows.map((r) => [r.userId, r.dishId, r.quantity]),
          members: g.members.map((m) => [
            m.userId,
            m.preferences.diet,
            m.preferences.exclusions,
            m.safety,
          ]),
        },
        warnings: g.policy.unknown ? [unknownAllergies] : [],
        placed: async (orderId) => {
          await tx.groupOrder.update({
            where: { id, status: "REVIEW", revision: g.revision },
            data: { status: "PLACED", orderId, revision: { increment: 1 } },
          });
        },
      };
      return pay(
        tx,
        owner,
        preview
          ? { action: "preview", version: owner.version }
          : (step as Checkout),
        now,
        speed,
        cart,
      );
    });
    if (result instanceof CommerceError) throw result;
    return result;
  }
  return { create, list, invitation, join, get, put, act, menu, checkout: buy };
}
