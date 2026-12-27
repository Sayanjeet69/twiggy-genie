import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../backend/app.js";
import { catalogueReader } from "../backend/catalogue/data.js";
import { catalogue } from "../backend/catalogue/service.js";
import { commerce, mcpCredential } from "../backend/commerce/service.js";
import { transactions } from "../backend/commerce/store.js";
import { connect } from "../backend/mcp/client.js";
import type { PrismaClient } from "../database/generated/client.js";
import type { GroupView } from "../shared/group.js";
import { isLocal, localDatabase } from "../scripts/local-database.js";
import { source } from "./shop.js";

// The real app, transactions and locks on a disposable PostgreSQL database.
const url = process.env.TEST_DATABASE_URL ?? "";
if (!isLocal(url, "twiggy_group_test"))
  throw Error("Provide a disposable local twiggy_group_test database.");

let db: PrismaClient;
let app: ReturnType<typeof createApp>;
let offset = 0;
const start = Date.parse("2026-12-27T13:00:00+05:30");
const now = () => new Date(start + offset);
const minutes = (n: number) => (offset += n * 60000);
const logged: string[] = [];
const build = () => {
  app = createApp(
    async () => 1,
    catalogue(catalogueReader(db), now),
    commerce(transactions(db), now),
  );
};
beforeAll(async () => {
  db = await localDatabase(url);
  for (const name of ["log", "warn", "error"] as const) {
    const old = console[name];
    console[name] = (...args: unknown[]) => {
      logged.push(args.join(" "));
      old(...args);
    };
  }
}, 60000);
afterAll(() => db.$disconnect());
beforeEach(() => {
  offset = 0;
  // A new application resets its rate limits. The database stays.
  build();
});

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
type Saved = Partial<{
  diet: string | null;
  exclusions: string[] | null;
  city: string | null;
  budget: number | null;
  safety: object;
  lat: number;
  lng: number;
  addresses: object[];
}>;
type Person = { token: string; id: string; email: string };
const fresh = () => commerce(transactions(db), now);
async function person(saved: Saved = {}, registered = true): Promise<Person> {
  const { token } = await fresh().create();
  const { userId: id } = await db.authSession.findUniqueOrThrow({
    where: { tokenHash: hash(token) },
  });
  const email = id + "@example.test";
  await change(id, {
    city: "Bengaluru",
    ...saved,
    ...(registered && { email, passwordHash: "x" }),
  });
  return { token, id, email };
}
const change = (id: string, saved: Saved & Record<string, unknown>) => {
  const { exclusions, ...rest } = saved;
  return db.user.update({
    where: { id },
    data: {
      ...rest,
      ...(exclusions !== undefined && {
        exclusions: (exclusions ?? []) as never,
        allergiesDeclared: exclusions !== null,
      }),
    },
  });
};
async function api<T = GroupView>(
  who: Person | undefined,
  method: "get" | "post" | "put" | "delete",
  path: string,
  body?: object,
  status = 200,
): Promise<T & { error?: string }> {
  const agent = request(app);
  const r = agent[method]("/api/" + path).set("X-Twiggy", "browser");
  if (who) r.set("Cookie", "twiggy=" + who.token);
  const res = await (body ? r.send(body) : r);
  expect(res.status, path + " " + JSON.stringify(res.body)).toBe(status);
  return res.body;
}
type Created = GroupView & { invite: string };
const create = (who: Person, name = "Friday lunch") =>
  api<Created>(who, "post", "groups", { name, displayName: "Asha" }, 201);
const join = (
  who: Person | undefined,
  invite: string,
  displayName = "Ravi",
  status = 200,
) => api(who, "post", "groups/join", { invite, displayName }, status);
const put = (
  who: Person,
  group: string,
  dishId: string,
  quantity: number,
  seen = 0,
  status = 200,
) =>
  api(
    who,
    "put",
    "groups/" + group + "/items/" + dishId,
    { quantity, seen },
    status,
  );
const act = (
  who: Person,
  group: GroupView,
  action: string,
  body: object = {},
  status = 200,
) =>
  api<GroupView & { invite?: string }>(
    who,
    "post",
    "groups/" + group.id + "/" + action,
    { revision: group.revision, ...body },
    status,
  );
const see = (who: Person, group: { id: string }, status = 200) =>
  api(who, "get", "groups/" + group.id, undefined, status);
type Proof = {
  version: number;
  total: number;
  token: string;
  stage: string;
  extraRequired: boolean;
  warnings: string[];
};
const pay = <T = Proof>(who: Person, id: string, body: object, status = 200) =>
  api<T>(who, "post", "groups/" + id + "/checkout", body, status);
const proof = ({ version, total, token }: Proof) => ({ version, total, token });
type Placed = { id: string; total: number; status: string };
async function approve(host: Person, group: GroupView) {
  let step = await pay(host, group.id, {
    action: "preview",
    revision: group.revision,
  });
  const extra = step.extraRequired;
  step = await pay(host, group.id, {
    action: "confirm",
    ...proof(step),
    approve: true,
  });
  if (extra) {
    expect(step.stage).toBe("EXTRA");
    step = await pay(host, group.id, {
      action: "extra",
      ...proof(step),
      approveExtra: true,
    });
  }
  expect(step.stage).toBe("READY");
  return step;
}
const place = (host: Person, id: string, ready: Proof, status = 200) =>
  pay<Placed>(host, id, { action: "place", ...proof(ready) }, status);

type Dish = (typeof source.dishes)[number];
/** Dishes from one open restaurant in Bengaluru, one for each description. */
function dishes(...wanted: ((d: Dish) => boolean)[]) {
  for (const r of source.restaurants) {
    if (r.city !== "Bengaluru" || !r.is_open) continue;
    const menu = source.dishes.filter((d) => d.restaurant_id === r.id);
    const found: Dish[] = [];
    for (const want of wanted) {
      const hit = menu.find((d) => want(d) && !found.includes(d));
      if (hit) found.push(hit);
    }
    if (found.length === wanted.length) return found;
  }
  throw Error("No such restaurant");
}
const any = () => true;
const veg = (d: Dish) => d.veg_type === "veg";
const plain = (d: Dish) => d.veg_type === "veg" && !d.allergens.length;
const meat = (d: Dish) => d.veg_type === "nonveg";
const has = (a: string) => (d: Dish) => d.allergens.includes(a as never);
const neutral = "This dish doesn’t meet the group’s dietary requirements.";

/** An open group with an organizer and two friends. */
async function party(
  hostSaved: Saved = {},
  first: Saved = {},
  second: Saved = {},
) {
  const [host, a, b] = await Promise.all([
    person(hostSaved),
    person(first),
    person(second),
  ]);
  const group = await create(host);
  await join(a, group.invite, "Ravi");
  await join(b, group.invite, "Meera");
  return { host, a, b, group, id: group.id, invite: group.invite };
}
const review = async (host: Person, id: string) =>
  act(host, await see(host, { id }), "review");
const orders = (userId: string) => db.order.count({ where: { userId } });

describe("invitations", () => {
  it("gives 256 random bits once and stores only a digest", async () => {
    const host = await person();
    const [one, two] = [await create(host), await create(host)];
    expect(one.invite).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(one.invite).not.toBe(two.invite);
    const row = await db.groupOrder.findUniqueOrThrow({
      where: { id: one.id },
    });
    expect(JSON.stringify(row)).not.toContain(one.invite);
    expect(row.inviteHash).not.toBe(hash(one.invite));
    expect(+row.inviteExpiresAt! - +now()).toBe(2 * 3600000);
    expect(JSON.stringify(await see(host, one))).not.toContain(one.invite);
  });
  it("shows safe details before joining, and joins only on request", async () => {
    const [host, a] = [await person(), await person()];
    const { invite, id } = await create(host);
    const info = await api<object>(a, "post", "groups/invitation", { invite });
    expect(info).toEqual({
      name: "Friday lunch",
      organizer: "Asha",
      members: 1,
      restaurant: null,
      city: "Bengaluru",
      expiresAt: new Date(+now() + 2 * 3600000).toISOString(),
      joined: false,
    });
    await see(a, { id }, 404);
    expect((await join(a, invite)).members).toHaveLength(2);
  });
  it("needs a signed-in account, not only the link", async () => {
    const host = await person();
    const { invite } = await create(host);
    await join(undefined, invite, "Ravi", 401);
    const guest = await person({}, false);
    await join(guest, invite, "Ravi", 403);
    await api(guest, "post", "groups/invitation", { invite }, 403);
    await api(
      guest,
      "post",
      "groups",
      { name: "x", displayName: "Guest" },
      403,
    );
    // A personal MCP credential is no browser session either.
    const res = await request(app)
      .post("/api/groups/join")
      .set("Authorization", "Bearer " + mcpCredential(host.token))
      .send({ invite, displayName: "x" });
    expect(res.status).toBe(401);
    const bearer = await request(app)
      .post("/api/groups/join")
      .set("Authorization", "Bearer " + host.token)
      .send({ invite, displayName: "x" });
    expect(bearer.status).toBe(401);
  });
  it.each([
    ["a random secret", "A".repeat(43), 404],
    ["a short secret", "abc", 400],
  ])("refuses %s", async (_, invite, status) => {
    await join(await person(), invite, "Ravi", status);
  });
  it("expires after two hours", async () => {
    const host = await person();
    const { invite, id } = await create(host);
    minutes(121);
    const late = await person();
    expect((await join(late, invite, "Late", 404)).error).toMatch(/link/i);
    expect((await see(host, { id })).inviteActive).toBe(false);
  });
  it("ends an old link when it is revoked or replaced", async () => {
    const [host, a] = [await person(), await person()];
    let group = await create(host);
    const old = group.invite;
    const next = await act(host, group, "invite", { replace: true });
    expect(next.invite).toMatch(/^[\w-]{43}$/);
    await join(a, old, "Ravi", 404);
    group = { ...next, invite: next.invite! };
    const closed = await act(host, group, "invite", { replace: false });
    expect(closed.invite).toBeUndefined();
    expect(closed.inviteActive).toBe(false);
    await join(a, group.invite, "Ravi", 404);
  });
  it("counts a second join of the same person once", async () => {
    const { a, invite, id } = await party();
    const results = await Promise.all([
      join(a, invite, "Again"),
      join(a, invite, "Again"),
    ]);
    for (const r of results) expect(r.members).toHaveLength(3);
    expect(await db.groupMember.count({ where: { groupId: id } })).toBe(3);
  });
  it("stops at fifteen people, also when they arrive together", async () => {
    const host = await person();
    const { invite, id } = await create(host);
    const people = await Promise.all(
      Array.from({ length: 16 }, () => person()),
    );
    const joined = await Promise.all(
      people.map((p) =>
        request(app)
          .post("/api/groups/join")
          .set("X-Twiggy", "browser")
          .set("Cookie", "twiggy=" + p.token)
          .send({ invite, displayName: "P" }),
      ),
    );
    expect(joined.filter((r) => r.status === 200)).toHaveLength(14);
    expect(joined.filter((r) => r.status === 409)).toHaveLength(2);
    expect(
      await db.groupMember.count({ where: { groupId: id, state: "ACTIVE" } }),
    ).toBe(15);
  });
  it("closes with the review, the order and the cancellation", async () => {
    const { host, a, id, invite } = await party();
    const [dish] = dishes(any);
    await put(a, id, dish.id, 1);
    const late = await person();
    const locked = await review(host, id);
    expect((await join(late, invite, "Late", 409)).error).toMatch(/review/i);
    await place(host, id, await approve(host, locked));
    await join(late, invite, "Late", 409);
    const other = await create(host);
    await act(host, other, "cancel");
    await join(late, other.invite, "Late", 409);
  });
  it("never lets a removed person back in with the same link", async () => {
    const { host, a, invite, id } = await party();
    const view = await see(host, { id });
    const member = view.members.find((m) => m.name === "Ravi")!.id;
    await act(host, view, "remove", { member });
    await join(a, invite, "Ravi", 403);
    await see(a, { id }, 404);
  });
  it("limits guessing", async () => {
    const who = await person();
    const codes = [];
    for (let i = 0; i < 25; i++)
      codes.push(
        (
          await request(app)
            .post("/api/groups/invitation")
            .set("X-Twiggy", "browser")
            .set("Cookie", "twiggy=" + who.token)
            .send({ invite: "B".repeat(43) })
        ).status,
      );
    expect(codes.at(-1)).toBe(429);
  });
});

describe("ownership", () => {
  it("lets everyone edit only their own dishes", async () => {
    const { host, a, b, id } = await party();
    const [one, two] = dishes(any, any);
    await put(a, id, one.id, 2);
    await put(b, id, two.id, 1);
    // The same path always means the caller's own line.
    const view = await put(b, id, one.id, 1);
    const line = (name: string) =>
      view.members.find((m) => m.name === name)!.items;
    expect(line("Ravi")).toMatchObject([{ dishId: one.id, quantity: 2 }]);
    expect(line("Meera").map((i) => i.quantity)).toEqual([1, 1]);
    await put(b, id, one.id, 0, 2, 409);
    expect((await put(a, id, one.id, 3, 2)).total).toBe(
      4 * one.price + two.price,
    );
    await put(a, id, one.id, 0, 3);
    const left = await see(host, { id });
    expect(left.members.find((m) => m.name === "Ravi")!.items).toEqual([]);
  });
  it("hides a group from everyone else", async () => {
    const { id } = await party();
    const stranger = await person();
    const [dish] = dishes(any);
    await see(stranger, { id }, 404);
    await see(stranger, { id: randomUUID() }, 404);
    await put(stranger, id, dish.id, 1, 0, 404);
    await api(stranger, "get", "groups/" + id + "/menu", undefined, 404);
    await pay(stranger, id, { action: "preview", revision: 0 }, 404);
    for (const action of ["review", "reopen", "cancel", "leave"])
      await act(stranger, { id, revision: 0 } as GroupView, action, {}, 404);
    expect(await api(stranger, "get", "groups")).toEqual({ groups: [] });
    await api(undefined, "get", "groups/" + id, undefined, 401);
  });
  it("keeps groups apart when only the ID changes", async () => {
    const one = await party();
    const two = await party();
    const [dish] = dishes(any);
    await put(one.a, two.id, dish.id, 1, 0, 404);
    const target = (await see(two.host, two)).members[1].id;
    await act(
      one.host,
      await see(one.host, one),
      "remove",
      { member: target },
      404,
    );
  });
  it("reserves the controls for the organizer", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(any);
    await put(a, id, dish.id, 1);
    const view = await see(a, { id });
    const member = view.members[0].id;
    for (const [action, body] of [
      ["review", {}],
      ["cancel", {}],
      ["restaurant", { clear: true }],
      ["invite", { replace: true }],
      ["remove", { member }],
      ["removeItem", { member, dishId: dish.id }],
    ] as const)
      await act(a, view, action, body, 403);
    const locked = await review(host, id);
    await act(a, locked, "reopen", {}, 403);
    await pay(a, id, { action: "preview", revision: locked.revision }, 403);
    const ready = await approve(host, locked);
    // Even the organizer's own proof is worthless in other hands.
    await place(a, id, ready, 403);
    const order = await place(host, id, ready);
    await api(a, "get", "orders/" + order.id, undefined, 404);
    await api(a, "post", "orders/" + order.id + "/cancel", {}, 404);
    expect((await api<{ orders: [] }>(a, "get", "orders")).orders).toEqual([]);
  });
  it("lets the organizer remove a dish and a person", async () => {
    const { host, a, b, id } = await party();
    const [one, two] = dishes(any, any);
    await put(a, id, one.id, 1);
    await put(b, id, two.id, 1);
    let view = await see(host, { id });
    const at = (name: string) => view.members.find((m) => m.name === name)!;
    view = await act(host, view, "removeItem", {
      member: at("Ravi").id,
      dishId: one.id,
    });
    expect(at("Ravi").items).toEqual([]);
    view = await act(host, view, "remove", { member: at("Meera").id });
    expect(view.members.map((m) => m.name)).toEqual(["Asha", "Ravi"]);
    expect(view.total).toBe(0);
    await act(host, view, "remove", { member: at("Asha").id }, 409);
  });
  it("lets a friend leave before the review, and come back", async () => {
    const { host, a, id, invite } = await party();
    const [dish] = dishes(any);
    await put(a, id, dish.id, 1);
    await act(a, await see(a, { id }), "leave");
    expect((await see(host, { id })).total).toBe(0);
    await see(a, { id }, 404);
    await join(a, invite, "Ravi");
    await put(a, id, dish.id, 1);
    const locked = await review(host, id);
    await act(a, locked, "leave", {}, 409);
    await act(host, locked, "leave", {}, 409);
  });
});

describe("shared safety", () => {
  it.each([
    ["a vegetarian", { diet: "veg" }, meat],
    [
      "a Jain friend",
      { diet: "jain" },
      (d: Dish) => veg(d) && !d.jain_friendly,
    ],
    ["an eggetarian", { diet: "eggetarian" }, meat],
    ["a peanut allergy", { exclusions: ["peanut"] }, has("peanut")],
    ["a soy allergy", { exclusions: ["soy"] }, has("soy")],
    [
      "an egg allergy next to an eggetarian diet",
      { diet: "eggetarian", exclusions: ["egg"] },
      (d: Dish) => d.veg_type === "egg" && has("egg")(d),
    ],
    [
      "a limit said in chat",
      { safety: { filters: { excludeAllergens: ["dairy"] } } },
      has("dairy"),
    ],
  ] as const)("applies %s to everyone", async (_, saved, refused) => {
    const { host, a, id } = await party({}, {}, saved as Saved);
    const [dish] = dishes(refused);
    for (const who of [host, a])
      expect((await put(who, id, dish.id, 1, 0, 422)).error).toBe(neutral);
    expect((await see(host, { id })).total).toBe(0);
  });
  it("combines several allergies and allows what fits all", async () => {
    const { host, id } = await party(
      { exclusions: ["dairy"] },
      { exclusions: ["peanut", "soy"] },
      { diet: "veg", exclusions: ["gluten"] },
    );
    for (const a of ["dairy", "peanut", "soy", "gluten"])
      await put(host, id, dishes(has(a))[0].id, 1, 0, 422);
    const [good] = dishes(plain);
    expect((await put(host, id, good.id, 1)).problems).toEqual([]);
  });
  it("offers only dishes that fit everyone", async () => {
    const { host, a, id } = await party(
      {},
      { diet: "veg" },
      { exclusions: ["dairy"] },
    );
    type Menu = {
      items: { id: string; veg_type: string; allergens: string[] }[];
    };
    const menu = await api<Menu>(a, "get", "groups/" + id + "/menu");
    expect(menu.items.length).toBeGreaterThan(0);
    for (const d of menu.items) {
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("dairy");
    }
    const [dish] = dishes(plain);
    await put(host, id, dish.id, 1);
    const next = await api<Menu>(a, "get", "groups/" + id + "/menu?q=" + "a");
    const venue = source.dishes.find((d) => d.id === dish.id)!.restaurant_id;
    for (const d of next.items)
      expect(source.dishes.find((s) => s.id === d.id)!.restaurant_id).toBe(
        venue,
      );
  });
  it("keeps food that a newcomer cannot share, but blocks the order", async () => {
    const [host, a, late] = [
      await person(),
      await person(),
      await person({ diet: "veg" }),
    ];
    const group = await create(host);
    await join(a, group.invite);
    const [dish, other] = dishes(meat, plain);
    await put(a, group.id, dish.id, 2);
    const view = await join(late, group.invite, "Late");
    expect(view.members.find((m) => m.name === "Ravi")!.items).toMatchObject([
      { dishId: dish.id, quantity: 2, fits: false },
    ]);
    expect(view.problems.join()).toMatch(/dietary/);
    expect(view.problems.join()).not.toMatch(/veg|Late/);
    await act(host, await see(host, group), "review", {}, 422);
    // Adding suitable food and taking the other away both stay possible.
    await put(host, group.id, other.id, 1);
    await put(a, group.id, dish.id, 0, 2);
    expect((await review(host, group.id)).status).toBe("REVIEW");
  });
  it("closes when an exclusion cannot be verified", async () => {
    const [dish] = dishes(plain);
    for (const safety of [
      { confirmed: ["sesame"] },
      { unresolved: ["sesame"] },
      { question: "meat" },
    ]) {
      const { host, a, b, id } = await party();
      await put(a, id, dish.id, 1);
      await change(b.id, { safety });
      expect((await put(host, id, dish.id, 1, 0, 409)).error).not.toMatch(
        /sesame|Meera|meat/i,
      );
      const view = await see(host, { id });
      expect(view.problems).not.toEqual([]);
      expect(JSON.stringify(view)).not.toMatch(/sesame/i);
      await act(host, view, "review", {}, 409);
      await put(a, id, dish.id, 0, 1);
    }
  });
  it("says that allergies are unknown instead of assuming none", async () => {
    const [dish] = dishes(plain);
    const { host, id } = await party(
      { exclusions: [] },
      { exclusions: null },
      { exclusions: [] },
    );
    await put(host, id, dish.id, 1);
    const said = (await see(host, { id })).warnings.join();
    expect(said).toMatch(/not everyone/i);
    expect(said).not.toMatch(/Ravi/);
    const all = await party(
      { exclusions: [] },
      { exclusions: [] },
      { exclusions: [] },
    );
    await put(all.host, all.id, dish.id, 1);
    expect((await see(all.host, all)).warnings.join()).not.toMatch(
      /not everyone/i,
    );
  });
  it("recomputes when someone leaves or changes their diet", async () => {
    const { host, a, b, id } = await party({}, {}, { diet: "veg" });
    const [dish] = dishes(meat);
    await put(a, id, dish.id, 1, 0, 422);
    await act(b, await see(b, { id }), "leave");
    await put(a, id, dish.id, 1);
    await change(a.id, { diet: "jain" });
    const view = await see(host, { id });
    expect(view.members[1].items[0].fits).toBe(false);
    await act(host, view, "review", {}, 422);
  });
  it("keeps a member's own chat limits on their own dishes only", async () => {
    const { host, a, id } = await party(
      {},
      { safety: { filters: { maxPrice: 1, minSpice: 5 } } },
    );
    const [dish] = dishes((d) => plain(d) && d.spice_level < 3);
    expect((await put(a, id, dish.id, 1, 0, 422)).error).toMatch(/you set/);
    await put(host, id, dish.id, 1);
  });
});

describe("one order", () => {
  it("takes its restaurant from the first dish and keeps to it", async () => {
    const { host, a, b, id } = await party();
    const [one, two] = dishes(any, any);
    const other = source.dishes.find((d) => {
      const r = source.restaurants.find((r) => r.id === d.restaurant_id)!;
      return r.city === "Bengaluru" && r.is_open && r.id !== one.restaurant_id;
    })!;
    const view = await put(a, id, one.id, 1);
    expect(view.restaurant?.id).toBe(one.restaurant_id);
    await put(b, id, two.id, 1);
    expect((await put(b, id, other.id, 1, 0, 409)).error).toMatch(/restaurant/);
    expect((await see(host, { id })).total).toBe(one.price + two.price);
    // Only the organizer can start over, and only on purpose.
    await act(host, await see(host, { id }), "restaurant", {}, 400);
    const cleared = await act(host, await see(host, { id }), "restaurant", {
      clear: true,
    });
    expect(cleared).toMatchObject({ restaurant: null, total: 0 });
    await put(b, id, other.id, 1);
  });
  it("refuses a closed restaurant, another city and an unknown dish", async () => {
    const { host, id } = await party();
    const of = (want: (r: (typeof source.restaurants)[number]) => boolean) =>
      source.dishes.find((d) =>
        want(source.restaurants.find((r) => r.id === d.restaurant_id)!),
      )!.id;
    const closed = source.restaurants.find((r) => !r.is_open)!;
    const away = await party({ city: closed.city });
    await put(
      away.host,
      away.id,
      of((r) => r.id === closed.id),
      1,
      0,
      422,
    );
    await put(
      host,
      id,
      of((r) => r.city === "Delhi" && r.is_open),
      1,
      0,
      422,
    );
    await put(host, id, "D9999", 1, 0, 404);
    await put(host, id, "nope", 1, 0, 400);
  });
  it("adds up quantities, shares and the shared limit of 100", async () => {
    const { host, a, b, id } = await party();
    const [one, two] = dishes(any, any);
    await put(a, id, one.id, 60);
    await put(b, id, two.id, 2);
    const view = await put(b, id, one.id, 40);
    const share = Object.fromEntries(
      view.members.map((m) => [m.name, m.subtotal]),
    );
    expect(share).toEqual({
      Asha: 0,
      Ravi: 60 * one.price,
      Meera: 40 * one.price + 2 * two.price,
    });
    expect(view.total).toBe(100 * one.price + 2 * two.price);
    await put(host, id, one.id, 1, 0, 422);
    for (const quantity of [-1, 1.5, 101])
      await put(host, id, one.id, quantity, 0, 400);
  });
  it("holds everyone to the organizer's hard limits", async () => {
    const [dish] = dishes(plain);
    const { host, a, id } = await party({
      safety: { filters: { maxTotal: dish.price * 2 } },
    });
    await put(a, id, dish.id, 2);
    const { error } = await put(host, id, dish.id, 1, 0, 422);
    expect(error).toMatch(/limit/);
    const told = (await put(a, id, dish.id, 3, 2, 422)).error!;
    expect(told).toMatch(/organizer/);
    expect(told).not.toMatch(/\d/);
    const slow = await party({ safety: { filters: { maxEta: 1 } } });
    await put(slow.a, slow.id, dish.id, 1, 0, 422);
  });
  it("ignores prices, totals and owners sent by the client", async () => {
    const { a, host, id } = await party();
    const [dish] = dishes(any);
    for (const extra of [
      { price: 1 },
      { unitPrice: 1 },
      { userId: host.id },
      { total: 1 },
    ])
      await api(
        a,
        "put",
        "groups/" + id + "/items/" + dish.id,
        { quantity: 1, seen: 0, ...extra },
        400,
      );
  });
  it("leaves every personal cart alone", async () => {
    const { host, a, b, id } = await party();
    const [one, two] = dishes(any, any);
    for (const who of [host, a, b])
      await api(who, "post", "cart/items", {
        version: 0,
        dishId: two.id,
        quantity: 3,
      });
    const cart = async (who: Person) =>
      (await api<{ items: { dishId: string; quantity: number }[] }>(
        who,
        "get",
        "cart",
      ).then((c) => c.items)) as { dishId: string; quantity: number }[];
    await put(a, id, one.id, 1);
    await put(b, id, one.id, 1);
    await act(b, await see(b, { id }), "leave");
    const order = await place(
      host,
      id,
      await approve(host, await review(host, id)),
    );
    expect(order.total).toBe(one.price);
    const other = await create(host);
    await act(host, other, "cancel");
    for (const who of [host, a, b])
      expect(await cart(who)).toMatchObject([{ dishId: two.id, quantity: 3 }]);
  });
});

describe("checkout", () => {
  const cheap = (d: Dish) => plain(d) && d.price < 600;
  it("places one order with everyone's dishes and keeps who chose what", async () => {
    const { host, a, b, id } = await party();
    const [one, two] = dishes(cheap, cheap);
    await put(a, id, one.id, 1);
    await put(b, id, one.id, 1);
    await put(host, id, two.id, 1);
    const locked = await review(host, id);
    const order = await place(host, id, await approve(host, locked));
    expect(order).toMatchObject({
      status: "PLACED",
      total: 2 * one.price + two.price,
    });
    const stored = await db.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { items: { orderBy: { dishId: "asc" } } },
    });
    expect(stored.userId).toBe(host.id);
    expect(
      Object.fromEntries(stored.items.map((i) => [i.dishId, i.quantity])),
    ).toEqual({ [one.id]: 2, [two.id]: 1 });
    const seen = await see(a, { id });
    expect(seen).toMatchObject({
      status: "PLACED",
      order: { status: "PLACED" },
    });
    expect(seen.members.map((m) => m.items.length)).toEqual([1, 1, 1]);
    // Nothing about a placed order can change any more.
    await put(a, id, one.id, 2, 1, 409);
    for (const action of ["reopen", "cancel", "review", "leave"])
      await act(host, seen, action, {}, 409);
    // The organizer tracks and cancels it like any other order.
    await api(host, "get", "orders/" + order.id);
    await api(host, "post", "orders/" + order.id + "/cancel", {});
    expect((await see(b, { id })).order?.status).toBe("CANCELLED");
  });
  it("freezes the dishes during the review, and voids it on reopening", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(cheap);
    await put(a, id, dish.id, 1);
    const locked = await review(host, id);
    expect((await put(a, id, dish.id, 2, 1, 409)).error).toMatch(/review/);
    const ready = await approve(host, locked);
    const open = await act(host, locked, "reopen");
    expect(open.status).toBe("OPEN");
    await place(host, id, ready, 409);
    // The same dishes again are still a new decision.
    await review(host, id);
    await place(host, id, ready, 409);
    expect(await orders(host.id)).toBe(0);
  });
  it("asks twice above ₹2,000 and over the saved budget", async () => {
    const [dish] = dishes(cheap);
    for (const [saved, n] of [
      [{}, Math.ceil(2001 / dish.price)],
      [{ budget: dish.price }, 2],
    ] as const) {
      const { host, a, id } = await party(saved);
      await put(a, id, dish.id, n);
      const locked = await review(host, id);
      let step = await pay(host, id, {
        action: "preview",
        revision: locked.revision,
      });
      expect(step.extraRequired).toBe(true);
      await place(host, id, step, 409);
      step = await pay(host, id, {
        action: "confirm",
        ...proof(step),
        approve: true,
      });
      expect(step.stage).toBe("EXTRA");
      await place(host, id, step, 409);
      step = await pay(host, id, {
        action: "extra",
        ...proof(step),
        approveExtra: true,
      });
      expect((await place(host, id, step)).status).toBe("PLACED");
    }
  });
  it("needs a lock, an exact proof and every approval", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(cheap);
    await act(host, await see(host, { id }), "review", {}, 422);
    await put(a, id, dish.id, 1);
    const open = await see(host, { id });
    await pay(host, id, { action: "preview", revision: open.revision }, 409);
    const locked = await review(host, id);
    await pay(host, id, { action: "preview", revision: open.revision }, 409);
    const first = await pay(host, id, {
      action: "preview",
      revision: locked.revision,
    });
    await place(host, id, first, 409);
    await place(host, id, { ...first, token: "C".repeat(43) }, 409);
    await pay(host, id, { action: "place" }, 400);
    await pay(host, id, { action: "confirm", ...proof(first) }, 400);
    const wrong = { ...proof(first), total: first.total - 1 };
    await pay(host, id, { action: "confirm", ...wrong, approve: true }, 409);
    expect(await orders(host.id)).toBe(0);
  });
  it("expires after five minutes, and never outlives the session", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(cheap);
    await put(a, id, dish.id, 1);
    const ready = await approve(host, await review(host, id));
    minutes(5.1);
    await place(host, id, ready, 409);
    await db.authSession.update({
      where: { userId: host.id },
      data: { expiresAt: new Date(+now() + 60000) },
    });
    const next = await pay<Proof & { expiresAt: string }>(host, id, {
      action: "preview",
      revision: (await see(host, { id })).revision,
    });
    expect(Date.parse(next.expiresAt) - +now()).toBeLessThanOrEqual(60000);
  });
  it("returns the same order for a repeated placement", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(cheap);
    await put(a, id, dish.id, 1);
    const ready = await approve(host, await review(host, id));
    const [one, two] = [
      await place(host, id, ready),
      await place(host, id, ready),
    ];
    expect(one.id).toBe(two.id);
    expect(await orders(host.id)).toBe(1);
    // An older or different proof does not find it.
    await place(host, id, { ...ready, token: "D".repeat(43) }, 409);
  });
  it("creates one order when placed many times at once", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(cheap);
    await put(a, id, dish.id, 1);
    const ready = await approve(host, await review(host, id));
    const all = await Promise.all(
      Array.from({ length: 8 }, () => place(host, id, ready)),
    );
    expect(new Set(all.map((o) => o.id)).size).toBe(1);
    expect(await orders(host.id)).toBe(1);
  });
  it("keeps personal and group approvals apart", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(cheap);
    await api(host, "post", "cart/items", {
      version: 0,
      dishId: dish.id,
      quantity: 1,
    });
    // The same dish, total, person and cart version in both.
    await put(a, id, dish.id, 1);
    const locked = await review(host, id);
    const group = await pay(host, id, {
      action: "preview",
      revision: locked.revision,
    });
    const body = { ...proof(group), approve: true };
    await api(host, "post", "checkout/confirm", body, 409);
    const ready = await approve(host, locked);
    await api(host, "post", "orders", proof(ready), 409);

    const own = await api<Proof>(host, "post", "checkout/preview", {
      version: ready.version,
    });
    await place(host, id, ready, 409);
    await pay(
      host,
      id,
      { action: "confirm", ...proof(own), approve: true },
      409,
    );
    const mine = await api<Proof>(host, "post", "checkout/confirm", {
      ...proof(own),
      approve: true,
    });
    await place(host, id, mine, 409);
    expect(await orders(host.id)).toBe(0);
    // One group's proof is no use in another one either.
    const other = await create(host);
    await put(host, other.id, dish.id, 1);
    const second = await review(host, other.id);
    const again = await approve(host, await see(host, { id }));
    expect(second.status).toBe("REVIEW");
    await place(host, other.id, again, 409);
  });
  it("finds a placed order only with the proof and route that made it", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(cheap);
    await put(a, id, dish.id, 1);
    const ready = await approve(host, await review(host, id));
    await place(host, id, ready);
    await api(host, "post", "orders", proof(ready), 409);
    const other = await create(host);
    await put(host, other.id, dish.id, 1);
    const second = await approve(host, await review(host, other.id));
    await place(host, other.id, second);
    await place(host, other.id, ready, 409);
    await place(host, id, second, 409);
    expect(await orders(host.id)).toBe(2);
  });
  it("cannot be placed through the organizer's MCP connection", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(cheap);
    await put(a, id, dish.id, 1);
    const ready = await approve(host, await review(host, id));
    const server = app.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const { port } = server.address() as { port: number };
      const client = await connect(
        new URL("http://127.0.0.1:" + port + "/mcp"),
        mcpCredential(host.token),
        "auto",
      );
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(13);
      expect(tools.map((t) => t.name).join()).not.toMatch(/group/);
      for (const approveExtra of [undefined, true])
        expect(
          (
            await client.callTool({
              name: "place_order",
              arguments: { confirmation_id: ready.token, approveExtra },
            })
          ).isError,
        ).toBe(true);
      await client.close();
    } finally {
      server.closeAllConnections();
      server.close();
    }
    expect(await orders(host.id)).toBe(0);
    expect((await place(host, id, ready)).status).toBe("PLACED");
  });
  it.each([
    [
      "a price",
      (id: string) =>
        db.dish.update({ where: { id }, data: { price: { increment: 1 } } }),
      (id: string) =>
        db.dish.update({ where: { id }, data: { price: { decrement: 1 } } }),
    ],
    [
      "the opening of the restaurant",
      (id: string) =>
        db.restaurant.updateMany({
          where: { dishes: { some: { id } } },
          data: { is_open: false },
        }),
      (id: string) =>
        db.restaurant.updateMany({
          where: { dishes: { some: { id } } },
          data: { is_open: true },
        }),
    ],
  ])("is void when %s changes", async (_, alter, restore) => {
    const { host, a, id } = await party();
    const [dish] = dishes(cheap);
    await put(a, id, dish.id, 1);
    const ready = await approve(host, await review(host, id));
    await alter(dish.id);
    try {
      const res = await request(app)
        .post("/api/groups/" + id + "/checkout")
        .set("X-Twiggy", "browser")
        .set("Cookie", "twiggy=" + host.token)
        .send({ action: "place", ...proof(ready) });
      expect([409, 422]).toContain(res.status);
      expect(await orders(host.id)).toBe(0);
    } finally {
      await restore(dish.id);
    }
  });
  it("is void when a friend's restrictions change, even harmlessly", async () => {
    const { host, a, b, id } = await party();
    const [dish] = dishes((d) => cheap(d) && !d.jain_friendly);
    await put(a, id, dish.id, 1);
    let ready = await approve(host, await review(host, id));
    await change(b.id, { diet: "eggetarian" });
    await place(host, id, ready, 409);
    ready = await approve(host, await see(host, { id }));
    // Said in chat, and no dish here even contains it.
    await change(b.id, {
      safety: { filters: { excludeAllergens: ["shellfish"] } },
    });
    await place(host, id, ready, 409);
    ready = await approve(host, await see(host, { id }));
    await change(b.id, { diet: "jain" });
    const { error } = await place(host, id, ready, 422);
    expect(error).toMatch(/dietary requirements/);
    expect(error).not.toMatch(/jain|Meera/i);
    ready = await change(b.id, { diet: null }).then(async () =>
      approve(host, await see(host, { id })),
    );
    await change(b.id, { safety: { confirmed: ["sesame"] } });
    await place(host, id, ready, 409);
    expect(await orders(host.id)).toBe(0);
  });
  it("is void after another session or a personal cart change", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(cheap);
    await put(a, id, dish.id, 1);
    const ready = await approve(host, await review(host, id));
    await api(host, "post", "cart/items", {
      version: ready.version,
      dishId: dish.id,
      quantity: 1,
    });
    await place(host, id, ready, 409);
  });
  it("continues after the server restarts", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(cheap);
    await put(a, id, dish.id, 1);
    const locked = await review(host, id);
    build();
    const ready = await approve(host, locked);
    build();
    const order = await place(host, id, ready);
    build();
    expect((await place(host, id, ready)).id).toBe(order.id);
    expect(
      await api<{ groups: { id: string }[] }>(a, "get", "groups"),
    ).toMatchObject({ groups: [{ id }] });
  });
  it("leaves nothing behind when the order cannot be stored", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(cheap);
    await put(a, id, dish.id, 1);
    const ready = await approve(host, await review(host, id));
    // Fails after the approval was used and the order was written.
    const broken = commerce(async (fn) => {
      return transactions(db)(async (tx) => {
        await fn(tx);
        throw Error("lost before commit");
      });
    }, now);
    await expect(
      broken.groups.checkout(host.token, id, {
        action: "place",
        ...proof(ready),
      }),
    ).rejects.toThrow("lost before commit");
    expect(await orders(host.id)).toBe(0);
    expect((await see(host, { id })).status).toBe("REVIEW");
    expect((await place(host, id, ready)).status).toBe("PLACED");
  });
  it("does not teach the organizer's favourites what friends ordered", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(cheap);
    for (let i = 0; i < 2; i++) {
      const group = i ? await create(host) : { id };
      await put(i ? host : a, group.id, dish.id, 1);
      await place(
        host,
        group.id,
        await approve(host, await review(host, group.id)),
      );
    }
    minutes(60);
    const found = await api<{ inferred?: { dishes: string[] } }>(
      host,
      "get",
      "discover?limit=1",
    );
    expect(found.inferred?.dishes ?? []).toEqual([]);
  });
});

describe("at the same time", () => {
  const cheap = (d: Dish) => plain(d) && d.price < 600;
  const raw = (
    who: Person,
    id: string,
    dish: string,
    quantity: number,
    seen = 0,
  ) =>
    request(app)
      .put("/api/groups/" + id + "/items/" + dish)
      .set("X-Twiggy", "browser")
      .set("Cookie", "twiggy=" + who.token)
      .send({ quantity, seen });
  it("keeps every addition of different people", async () => {
    const { host, a, b, id } = await party();
    const [one, two] = dishes(cheap, cheap);
    const all = await Promise.all([
      raw(host, id, one.id, 1),
      raw(a, id, one.id, 2),
      raw(b, id, one.id, 3),
      raw(a, id, two.id, 1),
      raw(b, id, two.id, 1),
    ]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect((await see(host, { id })).total).toBe(6 * one.price + 2 * two.price);
  });
  it("counts a double click once", async () => {
    const { a, id } = await party();
    const [dish] = dishes(cheap);
    const all = await Promise.all(
      Array.from({ length: 6 }, () => raw(a, id, dish.id, 1)),
    );
    expect(all.filter((r) => r.status === 200)).toHaveLength(1);
    expect(all.filter((r) => r.status === 409)).toHaveLength(5);
    const edits = await Promise.all([
      raw(a, id, dish.id, 2, 1),
      raw(a, id, dish.id, 5, 1),
    ]);
    expect(edits.map((r) => r.status).sort()).toEqual([200, 409]);
  });
  it("lets only one first dish choose the restaurant", async () => {
    const [one] = dishes(cheap);
    const other = source.dishes.find((d) => {
      const r = source.restaurants.find((r) => r.id === d.restaurant_id)!;
      return r.city === "Bengaluru" && r.is_open && r.id !== one.restaurant_id;
    })!;
    for (let i = 0; i < 5; i++) {
      const { a, b, id, host } = await party();
      const all = await Promise.all([
        raw(a, id, one.id, 1),
        raw(b, id, other.id, 1),
      ]);
      expect(all.map((r) => r.status).sort()).toEqual([200, 409]);
      const view = await see(host, { id });
      expect(view.members.flatMap((m) => m.items)).toHaveLength(1);
    }
  });
  it("never reviews a dish that was added too late", async () => {
    const [one, two] = dishes(cheap, cheap);
    for (let i = 0; i < 5; i++) {
      const { host, a, b, id } = await party();
      await put(a, id, one.id, 1);
      const { revision } = await see(host, { id });
      const [added, locked] = await Promise.all([
        raw(b, id, two.id, 1),
        request(app)
          .post("/api/groups/" + id + "/review")
          .set("X-Twiggy", "browser")
          .set("Cookie", "twiggy=" + host.token)
          .send({ revision }),
      ]);
      // Whoever came second was refused.
      expect([added.status, locked.status].sort()).toEqual([200, 409]);
    }
  });
  it("lets a leaving friend add nothing afterwards", async () => {
    const [dish] = dishes(cheap);
    for (let i = 0; i < 5; i++) {
      const { host, a, id } = await party();
      const { revision } = await see(a, { id });
      await Promise.all([
        raw(a, id, dish.id, 1),
        request(app)
          .post("/api/groups/" + id + "/leave")
          .set("X-Twiggy", "browser")
          .set("Cookie", "twiggy=" + a.token)
          .send({ revision }),
      ]);
      const view = await see(host, { id });
      if (!view.members.some((m) => m.name === "Ravi"))
        expect(view.total).toBe(0);
    }
  });
  it("admits nobody after a revocation", async () => {
    for (let i = 0; i < 5; i++) {
      const [host, a] = [await person(), await person()];
      const group = await create(host);
      const [joined] = await Promise.all([
        request(app)
          .post("/api/groups/join")
          .set("X-Twiggy", "browser")
          .set("Cookie", "twiggy=" + a.token)
          .send({ invite: group.invite, displayName: "Ravi" }),
        request(app)
          .post("/api/groups/" + group.id + "/invite")
          .set("X-Twiggy", "browser")
          .set("Cookie", "twiggy=" + host.token)
          .send({ revision: group.revision, replace: false }),
      ]);
      const { members } = await see(host, group);
      expect(members).toHaveLength(joined.status === 200 ? 2 : 1);
      await join(await person(), group.invite, "Late", 404).catch((e) => {
        // The revocation itself may have been the stale one of the two.
        if (joined.status !== 200) throw e;
      });
    }
  });
  it("orders nothing that a new restriction forbids", async () => {
    const [dish] = dishes((d) => cheap(d) && !d.jain_friendly);
    for (let i = 0; i < 5; i++) {
      const { host, a, b, id } = await party();
      await put(a, id, dish.id, 1);
      const ready = await approve(host, await review(host, id));
      const me = await api<{ version: number }>(b, "get", "auth/me");
      const [placed, saved] = await Promise.all([
        request(app)
          .post("/api/groups/" + id + "/checkout")
          .set("X-Twiggy", "browser")
          .set("Cookie", "twiggy=" + host.token)
          .send({ action: "place", ...proof(ready) }),
        request(app)
          .put("/api/preferences")
          .set("X-Twiggy", "browser")
          .set("Cookie", "twiggy=" + b.token)
          .send({
            version: me.version,
            preferences: {
              diet: "jain",
              exclusions: null,
              city: "Bengaluru",
              lat: null,
              lng: null,
              budget: null,
            },
          }),
      ]);
      expect(saved.status).toBe(200);
      expect([200, 409, 422]).toContain(placed.status);
      expect(await orders(host.id)).toBe(placed.status === 200 ? 1 : 0);
    }
  });
  it("stays free of deadlocks between groups that share people", async () => {
    const [x, y, z] = [await person(), await person(), await person()];
    const [one, two] = [await create(x), await create(y)];
    for (const [who, g] of [
      [y, one],
      [z, one],
      [x, two],
      [z, two],
    ] as const)
      await join(who, g.invite);
    const [dish] = dishes(cheap);
    const jobs = [x, y, z].flatMap((who) =>
      [one, two].flatMap((g) => [
        raw(who, g.id, dish.id, 1),
        request(app)
          .get("/api/cart")
          .set("X-Twiggy", "browser")
          .set("Cookie", "twiggy=" + who.token),
      ]),
    );
    const all = await Promise.all(jobs);
    expect(all.map((r) => r.status)).toEqual(all.map(() => 200));
  });
});

describe("privacy", () => {
  it("shows guests names and dishes, and nothing private", async () => {
    const line = "221B Secret Street";
    const { host, a, b, id } = await party(
      {
        budget: 1,
        diet: "nonveg",
        exclusions: ["shellfish"],
        lat: 12.97123,
        lng: 77.58812,
        addresses: [
          {
            id: randomUUID(),
            active: true,
            label: "Home",
            line,
            city: "Bengaluru",
            postalCode: "560001",
            lat: 12.97123,
            lng: 77.58812,
          },
        ],
      },
      { exclusions: ["tree_nut"], diet: "eggetarian" },
    );
    const [dish] = dishes(plain);
    await put(a, id, dish.id, 1);
    const views = [await see(b, { id })];
    // The organizer's exact time would give away the distance.
    const exact = (await see(host, { id })).eta!;
    expect(exact % 10).not.toBe(0);
    expect(views[0].eta).toBe(Math.ceil(exact / 10) * 10);
    const locked = await review(host, id);
    views.push(await see(b, { id }));
    await place(host, id, await approve(host, locked));
    views.push(await see(b, { id }));
    const text = JSON.stringify(views);
    for (const secret of [
      line,
      "560001",
      "12.97123",
      "77.58812",
      "shellfish",
      "tree_nut",
      "eggetarian",
      "nonveg",
      "budget",
      host.id,
      a.id,
      b.id,
      host.email,
      a.email,
      host.token,
    ])
      expect(text).not.toContain(secret);
    // The order ID opens the organizer's address, so guests do not get it.
    expect(views[2].order).toEqual({ status: "PLACED" });
    expect((await see(host, { id })).order?.id).toBeDefined();
  });
  it("tells the organizer nothing about friends' restrictions either", async () => {
    const { host, a, id } = await party(
      { exclusions: [] },
      { exclusions: ["tree_nut"], diet: "jain" },
    );
    const [dish] = dishes((d) => plain(d) && d.jain_friendly);
    await put(a, id, dish.id, 1);
    const locked = await review(host, id);
    const preview = await pay<Record<string, unknown>>(host, id, {
      action: "preview",
      revision: locked.revision,
    });
    expect(preview.preferences).toBeUndefined();
    expect(JSON.stringify([locked, preview])).not.toMatch(/tree_nut|"jain"/);
  });
  it.each(["someone@example.test", "a\u202Eb", "", "x".repeat(41), "<b>"])(
    "refuses the display name %j",
    async (displayName) => {
      const host = await person();
      await api(host, "post", "groups", { name: "Lunch", displayName }, 400);
    },
  );
  it("writes no secret to the log and refuses other sites", async () => {
    const { host, a, id, invite } = await party();
    const [dish] = dishes(plain);
    await put(a, id, dish.id, 1);
    const ready = await approve(host, await review(host, id));
    const log = logged.join("\n");
    for (const secret of [invite, ready.token, host.token])
      expect(log).not.toContain(secret);
    const res = await request(app)
      .post("/api/groups/join")
      .set("X-Twiggy", "browser")
      .set("Cookie", "twiggy=" + a.token)
      .set("Origin", "https://evil.example")
      .send({ invite, displayName: "x" });
    expect(res.status).toBe(403);
  });
  it("expires as a whole and then changes no more", async () => {
    const { host, a, id } = await party();
    const [dish] = dishes(plain);
    await put(a, id, dish.id, 1);
    minutes(12 * 60 + 1);
    const view = await see(host, { id });
    expect(view.status).toBe("EXPIRED");
    await put(a, id, dish.id, 2, 1, 409);
    await act(host, view, "review", {}, 409);
    expect(await api(host, "get", "groups")).toEqual({ groups: [] });
  });
});
