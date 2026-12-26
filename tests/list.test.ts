import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { namedDish } from "../backend/genie/phrases.js";
import type { Brain } from "../backend/genie/provider.js";
import { openShop, rows } from "./shop.js";

const brain = {
  plan: vi.fn<Brain["plan"]>(),
  respond: vi.fn<Brain["respond"]>(),
};
beforeEach(() => {
  brain.plan.mockReset().mockImplementation(async (input) => ({
    action: "search_dishes",
    dish: namedDish(JSON.parse(input).message),
    restaurant: "",
    cuisine: "",
  }));
  brain.respond.mockReset().mockImplementation(async function* () {});
});
const { guest, chat, cart, close } = openShop(brain);
afterAll(close);
const venue = (id: string) => rows.get(id)!.venue.id;
const ids = (picks: { id: string }[]) => picks.map((p) => p.id);

describe("the list survives cart changes", () => {
  it("keeps the list usable after an add in chat", async () => {
    const { token, user } = guest();
    const { picks, list } = await chat(token, "show me veg dosa");
    expect(list).toMatchObject({ version: user.version });
    const added = await chat(token, "add the first one");
    expect([...user.cart]).toEqual([[picks[0].id, 1]]);
    expect(added.list).toEqual({ id: list!.id, version: user.version });
    // Nothing that was shown disappears.
    expect(ids(added.picks)).toEqual(expect.arrayContaining(ids(picks)));
    const again = await chat(token, "add " + picks[0].id);
    expect(again.text).not.toMatch(/stale|search again/i);
    expect(user.cart.get(picks[0].id)).toBe(2);
  });
  it("lists the matching dishes of that restaurant first after the first add", async () => {
    const { token } = guest({ city: "Pune", diet: "veg" });
    const { picks } = await chat(token, "show me paneer");
    const added = await chat(token, "add the second one");
    const home = venue(picks[1].id);
    expect(added.picks.length).toBeGreaterThan(3);
    for (const p of added.picks.slice(0, 3)) {
      expect(venue(p.id)).toBe(home);
      expect(p.name).toMatch(/paneer/i);
      expect(rows.get(p.id)!.dish.veg_type).toBe("veg");
    }
    // An ordinal means the order on the screen.
    const next = await chat(token, "add the third one");
    expect(next.text).toContain(added.picks[2].name);
  });
  it("asks only that restaurant for them", async () => {
    const { token } = guest({ city: "Pune", diet: "jain" });
    await chat(token, "show me paneer");
    const added = await chat(token, "add the first one");
    expect(added.tools).toEqual([
      "view_cart",
      "get_menu",
      "add_to_cart",
      "get_menu",
    ]);
  });
  it("follows a card button on the same page", async () => {
    const { token, user } = guest();
    const { picks, list } = await chat(token, "show me veg dosa");
    const body = { version: user.version, dishId: picks[0].id, quantity: 1 };
    expect((await cart(token, "post", "/items", body, list!.id)).status).toBe(
      200,
    );
    const r = await chat(token, "add " + picks[0].id);
    expect(r.text).not.toMatch(/stale/i);
    expect(user.cart.get(picks[0].id)).toBe(2);
  });
  it.each([
    ["another tab", undefined],
    ["an unknown list", "00000000-0000-4000-8000-000000000000"],
  ])("goes stale after a change from %s", async (_, header) => {
    const { token, user } = guest();
    const { picks } = await chat(token, "show me veg dosa");
    const body = { version: user.version, dishId: picks[0].id, quantity: 1 };
    await cart(token, "post", "/items", body, header);
    const r = await chat(token, "add the first one");
    expect(r.text).toMatch(/out of date/i);
    expect(user.cart.get(picks[0].id)).toBe(1);
  });
  it("never rebinds a list that was already stale", async () => {
    const { token, user } = guest();
    const { picks, list } = await chat(token, "show me veg dosa");
    const body = { version: user.version, dishId: picks[0].id, quantity: 1 };
    await cart(token, "post", "/items", body);
    // A later change by this page, and one in chat, must not revive it.
    await cart(
      token,
      "put",
      "/items/" + picks[0].id,
      { version: user.version, quantity: 3 },
      list!.id,
    );
    await chat(token, "make it two");
    expect(user.cart.get(picks[0].id)).toBe(2);
    expect((await chat(token, "add the first one")).text).toMatch(
      /out of date/i,
    );
  });
  it("does not follow a rejected change", async () => {
    const { token, user } = guest();
    const { picks, list } = await chat(token, "show me veg dosa");
    const body = { version: 7, dishId: picks[0].id, quantity: 1 };
    expect((await cart(token, "post", "/items", body, list!.id)).status).toBe(
      409,
    );
    expect((await chat(token, "add the first one")).list?.version).toBe(
      user.version,
    );
  });
  it("still edits the cart when a restriction follows the quantity", async () => {
    const { token, user } = guest({ diet: "veg", exclusions: ["peanut"] });
    const { picks } = await chat(token, "Find vegetarian dishes in Bengaluru");
    await chat(token, "add " + picks[0].id);
    const r = await chat(token, "Make it two, no peanuts.");
    expect(r.text).toMatch(/^Cart updated/);
    expect(user.cart.get(picks[0].id)).toBe(2);
  });
  it("goes stale when a restriction arrives with the add", async () => {
    const { token, user } = guest();
    await chat(token, "show me veg dosa");
    const mixed = await chat(token, "add the first one, but no shellfish");
    expect(user.cart.size).toBe(1);
    expect(mixed.list?.version).not.toBe(user.version);
    expect((await chat(token, "add the second one")).text).toMatch(
      /out of date/i,
    );
  });
});

describe("list commands", () => {
  it("leaves quantity edits to the cart", async () => {
    const { token, user } = guest();
    const { picks } = await chat(token, "show me veg dosa");
    await chat(token, "add the first one");
    for (const [message, quantity] of [
      ["Add one more", 2],
      ["Add two more", 4],
      ["Remove one", 3],
    ] as const) {
      await chat(token, message);
      expect(user.cart.get(picks[0].id)).toBe(quantity);
    }
  });
  it.each([
    "show the list again",
    "Show me the list again.",
    "I want to add something more",
  ])("%s restores the list with the same filters", async (message) => {
    const { token, user } = guest({ diet: "veg" });
    const { picks, limits } = await chat(token, "show me dosa under ₹400");
    await chat(token, "add the first one");
    await chat(token, "view my cart");
    brain.plan.mockClear();
    const back = await chat(token, message);
    expect(back.picks.length).toBeGreaterThan(0);
    expect(back.limits).toEqual(limits);
    expect(back.list?.version).toBe(user.version);
    expect(venue(back.picks[0].id)).toBe(venue(picks[0].id));
    for (const p of back.picks) {
      expect(p.name).toMatch(/dosa/i);
      expect(p.total).toBeLessThanOrEqual(400);
    }
    expect(brain.plan).not.toHaveBeenCalled();
  });
  it("pages through every match once and then says there are no more", async () => {
    const { token } = guest({ city: "Pune" });
    const first = await chat(token, "show me dosa");
    const seen = ids(first.picks);
    brain.plan.mockClear();
    let last = first;
    for (let i = 0; i < 10; i++) {
      last = await chat(token, "show more");
      if (!last.picks.length) break;
      seen.push(...ids(last.picks));
    }
    expect(new Set(seen).size).toBe(seen.length);
    const all = [...rows.values()].filter(
      ({ dish, venue }) =>
        /dosa/i.test(dish.name) && venue.city === "Pune" && venue.is_open,
    );
    expect(seen.sort()).toEqual(all.map((r) => r.dish.id).sort());
    expect(last.text).toMatch(/no more/i);
    expect(brain.plan).not.toHaveBeenCalled();
  });
  it("does not repeat a dish after an add changes the order", async () => {
    const { token } = guest();
    const first = await chat(token, "show me veg dosa");
    const added = await chat(token, "add the first one");
    const more = await chat(token, "show more");
    const next = await chat(token, "show me more");
    const seen = new Set([...ids(first.picks), ...ids(added.picks)]);
    for (const id of [...ids(more.picks), ...ids(next.picks)]) {
      expect(seen.has(id)).toBe(false);
      seen.add(id);
    }
    expect(more.picks).toHaveLength(3);
  });
  it("starts again when the filters change", async () => {
    const { token } = guest();
    await chat(token, "show me dosa");
    await chat(token, "show more");
    const veg = await chat(token, "show me dosa under ₹350");
    expect(veg.picks.length).toBeGreaterThan(0);
    for (const p of (await chat(token, "show more")).picks)
      expect(p.total).toBeLessThanOrEqual(350);
  });
});

describe("saved preferences changed elsewhere", () => {
  it("explains a conflict instead of failing", async () => {
    const { token, user } = guest({ city: "Pune" });
    await chat(token, "show me veg dosa in Pune");
    Object.assign(user, { city: "Delhi", version: user.version + 1 });
    for (const message of ["show more", "show the list again"]) {
      const r = await chat(token, message);
      expect(r.errors).toEqual([]);
      expect(r.picks).toEqual([]);
      expect(r.text).toMatch(/City conflicts/);
    }
  });
  it("applies a new allergy when the list is shown again", async () => {
    const { token, user } = guest({ city: "Pune" });
    await chat(token, "show me paneer");
    Object.assign(user, { exclusions: ["dairy"], version: user.version + 1 });
    const r = await chat(token, "show the list again");
    for (const p of r.picks) expect(p.allergens).not.toContain("dairy");
  });
});

describe("another restaurant", () => {
  async function foreign(token: string) {
    const { picks } = await chat(token, "show me paneer");
    await chat(token, "add " + picks[0].id);
    const other = picks.find((p) => venue(p.id) !== venue(picks[0].id))!;
    return { mine: picks[0], other };
  }
  it("asks first and leaves the cart exactly as it was", async () => {
    const { token, user } = guest({ city: "Pune" });
    const { mine, other } = await foreign(token);
    const { version } = user;
    const r = await chat(token, "add " + other.id);
    expect(r.change).toMatchObject({
      dishId: other.id,
      quantity: 1,
      version,
      to: other.restaurant.name,
      from: mine.restaurant.name,
    });
    expect(r.text).toMatch(/\?/);
    expect([...user.cart]).toEqual([[mine.id, 1]]);
    expect(user.version).toBe(version);
    await chat(token, "no");
    expect([...user.cart]).toEqual([[mine.id, 1]]);
    expect(user.version).toBe(version);
  });
  it("switches in one step only with the explicit approval", async () => {
    const { token, user } = guest({ city: "Pune" });
    const { mine, other } = await foreign(token);
    const add = { version: user.version, dishId: other.id, quantity: 1 };
    expect((await cart(token, "post", "/items", add)).status).toBe(409);
    expect([...user.cart]).toEqual([[mine.id, 1]]);
    const yes = { ...add, switchRestaurant: true };
    expect((await cart(token, "post", "/items", yes)).status).toBe(200);
    expect([...user.cart]).toEqual([[other.id, 1]]);
  });
  it("keeps the old cart when the switch itself is refused", async () => {
    const { token, user } = guest({ city: "Pune", diet: "veg" });
    const { mine } = await foreign(token);
    const meat = [...rows.values()].find(
      ({ dish, venue: v }) =>
        dish.veg_type === "nonveg" && v.city === "Pune" && v.is_open,
    )!.dish.id;
    const r = await cart(token, "post", "/items", {
      version: user.version,
      dishId: meat,
      quantity: 1,
      switchRestaurant: true,
    });
    expect(r.status).toBe(422);
    expect([...user.cart]).toEqual([[mine.id, 1]]);
  });
});
