import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { namedDish } from "../backend/genie/phrases.js";
import type { Brain, Plan } from "../backend/genie/provider.js";
import { openShop, rows } from "./shop.js";

// From the owner's own testing: what an earlier message leaves behind.
let plan: Partial<Plan> = {};
const brain = {
  plan: vi.fn<Brain["plan"]>(),
  respond: vi.fn<Brain["respond"]>(),
};
beforeEach(() => {
  plan = {};
  brain.plan.mockReset().mockImplementation(async (input) => ({
    action: "search_dishes",
    dish: namedDish(JSON.parse(input).message),
    restaurant: "",
    cuisine: "",
    ...plan,
  }));
  brain.respond.mockReset().mockImplementation(async function* () {});
});
const { guest, chat, close } = openShop(brain);
afterAll(close);
const ids = (picks: { id: string }[]) => picks.map((p) => p.id);
const kind = (name: string) => name.replace(/\s*\(.*$/, "").toLowerCase();
const heat = (id: string) => rows.get(id)!.dish.spice_level;
const cuisineOf = (id: string) => rows.get(id)!.venue.cuisine.toLowerCase();

describe("a named dish beats an old taste", () => {
  it.each([null, "Bengaluru"] as const)(
    "finds the dosa after “non veg, spicy” with saved city %s",
    async (city) => {
      const { token, user } = guest({ city });
      await chat(token, "non veg, spicy");
      const r = await chat(token, "Mysore masala dosa for 2 in Bangalore");
      expect(r.picks.length).toBeGreaterThan(0);
      for (const p of r.picks) {
        expect(p.name).toMatch(/mysore masala dosa/i);
        expect(p.quantity).toBe(2);
        expect(p.restaurant.city).toBe("Bengaluru");
      }
      expect(r.text).toMatch(/non-veg/i);
      expect(r.limits?.diet).toBeUndefined();
      expect(user.safety).not.toMatchObject({ filters: { diet: "nonveg" } });
      // Said once. The next message has nothing left to give up.
      expect((await chat(token, "show more")).text).not.toMatch(/non-veg/i);
    },
  );
  it("keeps a taste that the dish can meet", async () => {
    const { token } = guest({ city: "Hyderabad" });
    await chat(token, "non veg");
    const r = await chat(token, "show me biryani");
    expect(r.limits?.diet).toBe("nonveg");
    for (const p of r.picks)
      expect(rows.get(p.id)!.dish.veg_type).toBe("nonveg");
  });
  it("keeps a taste stated together with the dish", async () => {
    const { token } = guest({ city: "Bengaluru" });
    const r = await chat(token, "non veg mysore masala dosa");
    expect(r.limits?.diet).toBe("nonveg");
  });
  it.each([
    ["I am vegetarian", "chicken biryani", { diet: "veg" }],
    ["I am jain", "chicken biryani", { diet: "jain" }],
    ["I am eggetarian", "chicken biryani", { diet: "eggetarian" }],
    ["no dairy", "paneer butter masala", { excludeAllergens: ["dairy"] }],
    ["under ₹50", "chicken biryani", { maxTotal: 50 }],
    ["within 5 minutes", "chicken biryani", { maxEta: 5 }],
  ])("never gives up “%s” for %s", async (limit, dish, kept) => {
    const { token, user } = guest({ city: "Mumbai" });
    await chat(token, limit);
    const r = await chat(token, dish);
    expect(r.limits).toMatchObject(kept);
    expect(user.safety).toMatchObject({ filters: kept });
    expect(r.text).not.toMatch(/set aside/);
  });
});

describe("Genie's own suggestions", () => {
  it("never turn into the user's cuisine", async () => {
    const { token } = guest({ city: "Bengaluru" });
    const first = await chat(token, "non veg mysore masala dosa");
    expect(first.text).toMatch(/alternatives/);
    for (const p of first.picks) expect(cuisineOf(p.id)).toBe("south indian");
    const r = await chat(token, "something spicy under ₹900");
    expect(r.text).not.toMatch(/south indian|dosa/i);
    expect(r.picks.some((p) => cuisineOf(p.id) !== "south indian")).toBe(true);
  });
  it("leave the shown alternatives open to follow-ups", async () => {
    const { token } = guest({ city: "Delhi", diet: "nonveg" });
    const first = await chat(token, "chicken biryani");
    expect(first.text).toMatch(/alternatives/);
    const more = await chat(token, "show more");
    for (const p of more.picks) expect(ids(first.picks)).not.toContain(p.id);
    const cheaper = await chat(token, "something cheaper");
    for (const p of cheaper.picks)
      expect(p.price).toBeLessThan(
        Math.max(...first.picks.concat(more.picks).map((x) => x.price)),
      );
  });
  it("forget a dish that only the model thought of", async () => {
    const { token } = guest({ city: "Bengaluru" });
    plan = { dish: "", ideas: "rava upma" };
    const idea = await chat(token, "I am in the mood for comfort");
    expect(idea.picks.every((p) => /upma/i.test(p.name))).toBe(true);
    plan = { dish: "" };
    const next = await chat(token, "something under ₹900");
    expect(next.picks.some((p) => !/upma/i.test(p.name))).toBe(true);
  });
});

describe("quantity", () => {
  it.each([
    ["masala dosa for 2", "show me paneer biryani"],
    ["masala dosa for 2", "chicken biryani"],
    ["masala dosa for 2", "something healthy"],
    ["masala dosa for 2", "chinese food"],
  ])("“%s”, then “%s” starts at one", async (first, second) => {
    const { token } = guest({ city: "Mumbai" });
    const a = await chat(token, first);
    expect(a.picks[0].quantity).toBe(2);
    const b = await chat(token, second);
    for (const p of b.picks) expect(p.quantity).toBe(1);
  });
  it.each([
    "show more",
    "something cheaper",
    "under ₹900",
    "make it less spicy",
  ])("stays for “%s”", async (message) => {
    const { token } = guest({ city: "Mumbai" });
    await chat(token, "dosa for 2");
    const { picks } = await chat(token, message);
    for (const p of picks) expect(p.quantity).toBe(2);
  });
  it("stays when the dish answers Genie's own question", async () => {
    const { token, user } = guest({ city: "Mumbai" });
    const asked = await chat(token, "order food for 3");
    if (!user.cart.size) {
      expect(asked.text).toContain("?");
      await chat(token, "paneer biryani");
    }
    expect([...user.cart.values()]).toEqual([3]);
  });
});

describe("another option", () => {
  const ways = [
    "Yes, I would like to try another option",
    "another option",
    "something else",
    "Something else please",
    "yes, show me something else",
    "show me a different dish",
    "yes, another one",
    "kuch aur dikhao",
  ];
  it.each(ways)("“%s” shows different dishes", async (message) => {
    const { token, user } = guest({ city: "Bengaluru" });
    const first = await chat(token, "show me mysore masala dosa");
    expect(first.picks.length).toBeGreaterThan(0);
    const r = await chat(token, message);
    expect(r.picks.length).toBeGreaterThan(0);
    const before = new Set(first.picks.map((p) => kind(p.name)));
    for (const p of r.picks) expect(before.has(kind(p.name))).toBe(false);
    expect(new Set(r.picks.map((p) => kind(p.name))).size).toBe(3);
    expect(r.tools.length).toBeLessThanOrEqual(4);
    expect(user.cart.size).toBe(0);
    expect(r.quote).toBeUndefined();
    const again = await chat(token, message);
    for (const p of again.picks)
      expect(ids([...first.picks, ...r.picks])).not.toContain(p.id);
  });
  it.each(ways)("“%s” orders nothing at a review", async (message) => {
    const { token, user } = guest({ city: "Bengaluru" });
    await chat(token, "order a mysore masala dosa");
    const lines = [...user.cart];
    expect(lines).toHaveLength(1);
    const r = await chat(token, message);
    expect([...user.cart]).toEqual(lines);
    expect(r.tools).not.toContain("place_order");
    expect(r.quote).toBeUndefined();
    for (const p of r.picks) expect(p.id).not.toBe(lines[0][0]);
  });
  it.each(["Delhi", "Pune"] as const)(
    "keeps finding other dishes in %s after a wide request",
    async (city) => {
      const { token } = guest({ city });
      const seen = new Set(
        (await chat(token, "show me food")).picks.map((p) => kind(p.name)),
      );
      for (const message of ["another option", "something else"]) {
        const { picks, tools } = await chat(token, message);
        const now = new Set(picks.map((p) => kind(p.name)));
        expect(now.size).toBe(3);
        for (const name of now) expect(seen.has(name)).toBe(false);
        now.forEach((name) => seen.add(name));
        expect(tools.length).toBeLessThanOrEqual(4);
      }
    },
  );
  it("keeps every limit", async () => {
    const { token } = guest({
      city: "Bengaluru",
      diet: "veg",
      exclusions: ["dairy"],
    });
    await chat(token, "masala dosa under ₹400");
    const { picks } = await chat(token, "something else");
    expect(picks.length).toBeGreaterThan(0);
    for (const p of picks) {
      expect(rows.get(p.id)!.dish.veg_type).toBe("veg");
      expect(p.allergens).not.toContain("dairy");
      expect(p.total).toBeLessThanOrEqual(400);
    }
  });
});

describe("variety", () => {
  it.each([
    "something spicy",
    "biryani",
    "paneer",
    "south indian food",
    "dinner",
  ])("“%s” shows three different dishes where three exist", async (message) => {
    for (const city of ["Mumbai", "Bengaluru", "Hyderabad"] as const) {
      const { token } = guest({ city });
      const { picks } = await chat(token, message);
      const page = new Set(
        [...rows.values()]
          .filter(
            ({ dish, venue }) =>
              venue.city === city &&
              venue.is_open &&
              (message === "something spicy"
                ? heat(dish.id) >= 4
                : message === "south indian food"
                  ? cuisineOf(dish.id) === "south indian"
                  : message === "dinner" ||
                    dish.name.toLowerCase().includes(message)),
          )
          .map(({ dish }) => kind(dish.name)),
      );
      if (picks.length === 3)
        expect(new Set(picks.map((p) => kind(p.name))).size).toBe(
          Math.min(3, page.size),
        );
    }
  });
});

describe("why nothing matched", () => {
  it.each([
    [
      "chicken biryani",
      { city: "Delhi" },
      /^No open restaurant in Delhi has chicken biryani\./,
    ],
    [
      "order a masala dosa under ₹1",
      { city: "Mumbai" },
      /^No open restaurant in Mumbai has masala dosa within ₹1 in total\./,
    ],
    [
      "show me thai food under ₹1",
      { city: "Mumbai" },
      /^No open restaurant has a dish that fits all your limits\./,
    ],
  ] as const)("“%s” gets one plain reason", async (message, saved, words) => {
    const { token } = guest(saved);
    const { text } = await chat(token, message);
    expect(text).toMatch(words);
    expect(text).not.toMatch(/matches all filters/);
  });
  it("names the limits that only fail together", async () => {
    const dosas = [...rows.values()]
      .filter(
        ({ dish, venue }) =>
          venue.city === "Mumbai" &&
          venue.is_open &&
          /masala dosa/i.test(dish.name),
      )
      .map((r) => r.dish);
    const price = Math.min(...dosas.map((d) => d.price));
    const top = Math.max(
      ...dosas.filter((d) => d.price === price).map((d) => d.spice_level),
    );
    expect(top).toBeLessThan(4);
    expect(dosas.some((d) => d.spice_level >= 4)).toBe(true);
    const { token } = guest({ city: "Mumbai" });
    const { text } = await chat(token, `spicy masala dosa under ₹${price}`);
    expect(text).toMatch(
      new RegExp(
        `^No open restaurant in Mumbai has masala dosa within ₹${price} in total and with spice 4 or more\\.`,
      ),
    );
  });
});
