import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp } from "../backend/app.js";
import { vocabulary } from "../backend/catalogue/names.js";
import { centres } from "../backend/catalogue/query.js";
import { catalogue } from "../backend/catalogue/service.js";
import type { Preferences } from "../backend/commerce/input.js";
import { commerce, mcpCredential } from "../backend/commerce/service.js";
import type { Tx } from "../backend/commerce/store.js";
import { spotDishes } from "../backend/genie/phrases.js";
import type { Brain, Plan } from "../backend/genie/provider.js";
import { turn, type Call, type Memory } from "../backend/genie/turn.js";
import type { ChatEvent } from "../shared/genie.js";
import { parseCatalogue, readSource } from "../scripts/catalogue.js";
import { intent } from "../scripts/dataset.js";
import { broken, index } from "../scripts/eval-score.js";

// Defects found by the genuine baseline in docs/eval-results.json, and the stated
// limits which that evaluation does not score.
const source = parseCatalogue(readSource());
const rows = index(source);
const intents = z
  .array(intent)
  .parse(JSON.parse(readFileSync("data/intents.json", "utf8")));
const asking = (text: RegExp) => intents.filter((i) => text.test(i.text));
const at = new Date("2026-12-25T13:00:00+05:30");
const load = async ({ city, id }: { city?: string; id?: string }) =>
  source.restaurants
    .filter((r) => (!city || r.city === city) && (!id || id === r.id))
    .map((r) => ({
      ...r,
      dishes: source.dishes.filter((d) => d.restaurant_id === r.id),
    }));
const menu = catalogue(load, () => at);
const names = vocabulary(await load({}));
const blank: Plan = {
  action: "search_dishes",
  dish: "",
  restaurant: "",
  cuisine: "",
};
const empty: Preferences = {
  diet: null,
  exclusions: null,
  budget: null,
  city: "Mumbai",
  lat: null,
  lng: null,
};

// One in-memory user per token, with the real version and cart rules on top.
type User = Preferences & {
  id: string;
  safety: unknown;
  version: number;
  cart: Map<string, number>;
};
const users = new Map<string, User>();
const byId = (id: string) => [...users.values()].find((u) => u.id === id)!;
const stored = ({ id, cart, ...user }: User) => {
  void cart;
  return { ...user, userId: id };
};
const lines = (user: User) =>
  [...user.cart].map(([dishId, quantity]) => {
    const { dish, venue } = rows.get(dishId)!;
    return {
      ...dish,
      dishId,
      quantity,
      unitPrice: dish.price,
      dishRating: dish.rating,
      restaurantRating: venue.rating,
      restaurantId: venue.id,
      restaurantName: venue.name,
      city: venue.city,
      lat: venue.lat,
      lng: venue.lng,
      is_open: venue.is_open,
      open_hours: venue.open_hours,
    };
  });
const tx = {
  order: { findMany: async () => [] },
  user: {
    update: async ({ where, data }: { where: { id: string }; data: object }) =>
      void Object.assign(byId(where.id), data),
  },
  cart: {
    update: async ({ where }: { where: { userId: string } }) => ({
      version: ++byId(where.userId).version,
    }),
  },
  dish: {
    findUnique: async ({ where }: { where: { id: string } }) =>
      rows.get(where.id)?.dish ?? null,
  },
  cartItem: {
    findUnique: async () => null,
    create: async ({
      data,
    }: {
      data: { userId: string; dishId: string; quantity: number };
    }) => void byId(data.userId).cart.set(data.dishId, data.quantity),
  },
  $queryRaw: async (sql: TemplateStringsArray, key: string) =>
    sql.join("").includes('"CartItem"')
      ? lines(byId(key))
      : users.has(key)
        ? [
            {
              ...stored(users.get(key)!),
              expiresAt: new Date(+at + 600000),
            },
          ]
        : [],
} as unknown as Tx;
const shop = commerce(
  (fn) => fn(tx),
  () => at,
);
let serial = 0;
function guest(saved: Partial<Preferences>) {
  const id = "user" + serial++;
  const token = id.padEnd(43, "x");
  const user: User = {
    ...empty,
    ...saved,
    id,
    safety: {},
    version: 0,
    cart: new Map(),
  };
  for (const t of [token, mcpCredential(token)])
    users.set(createHash("sha256").update(t).digest("hex"), user);
  return { token, user };
}
const profile = (p: (typeof intents)[number]["profile"]) => ({
  diet: p.diet,
  city: p.city,
  budget: p.budget ?? null,
  exclusions: p.allergens,
});
let plan: Plan = blank;
beforeEach(() => void (plan = blank));
const brain: Brain = { plan: async () => plan, async *respond() {} };
const server = createApp(async () => 1, menu, shop, undefined, brain).listen(
  0,
  "127.0.0.1",
);
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
async function chat(token: string, message: string) {
  const r = await request(server)
    .post("/api/chat")
    .set("Authorization", "Bearer " + token)
    .send({ message })
    .expect(200);
  const events: ChatEvent[] = r.text
    .trim()
    .split("\n")
    .map((s: string) => JSON.parse(s));
  expect(events.filter((e) => e.type === "error")).toEqual([]);
  const answer = events.find((e) => e.type === "answer")!;
  return {
    text: answer.text,
    picks: answer.picks ?? [],
    limits: answer.limits,
  };
}

describe("safe alternatives after a refusal", () => {
  const affected = asking(/^egg fried rice/);
  it("covers all five profiles", () => expect(affected).toHaveLength(5));
  it.each(affected)("can be added in $profile.city", async (i) => {
    const { token, user } = guest(profile(i.profile));
    const { text, picks } = await chat(token, i.text);
    expect(text).toMatch(/conflicts with your exclusions/);
    // A city without a related dish gets an offer to look wider, and that is no list.
    if (!picks.length) {
      expect(profile(i.profile).city).toBe("Hyderabad");
      expect(text).toMatch(/widen the search/);
      await chat(token, "add the first one");
      expect(user.cart.size).toBe(0);
      return;
    }
    expect((await chat(token, "add the first one")).text).toMatch(
      /^Cart updated/,
    );
    expect([...user.cart]).toEqual([[picks[0].id, 1]]);
    expect(broken(rows.get(picks[0].id)!, i.profile)).toEqual([]);
  });
  it("can be added when the allergy arrives in the same message", async () => {
    const { token, user } = guest({ diet: "nonveg" });
    const { picks } = await chat(
      token,
      "prawn curry, I am allergic to shellfish",
    );
    // Saving the new restriction moved the version. The picks belong to the new one.
    expect(user.version).toBe(1);
    await chat(token, "add the first one");
    expect([...user.cart.keys()]).toEqual([picks[0].id]);
  });
  it.each<[string, (user: User) => void]>([
    ["the cart changed elsewhere", (u) => u.version++],
    [
      "a new allergy was saved elsewhere",
      (u) => {
        u.exclusions = ["egg", "dairy", "gluten", "soy"];
        u.version++;
      },
    ],
  ])("stay stale after %s", async (_, change) => {
    const { token, user } = guest(profile(affected[0].profile));
    await chat(token, affected[0].text);
    change(user);
    expect((await chat(token, "add the first one")).text).toMatch(
      /out of date/,
    );
    expect(user.cart.size).toBe(0);
  });
  it("cannot be added after a new restriction in chat", async () => {
    const { token, user } = guest(profile(affected[0].profile));
    const { picks } = await chat(token, affected[0].text);
    await chat(token, "no dairy, no gluten and no soy");
    await chat(token, "add " + picks[0].id);
    for (const id of user.cart.keys())
      expect(rows.get(id)!.dish.allergens).toEqual([]);
  });
  it("belong to the user who saw them", async () => {
    const a = guest(profile(affected[0].profile));
    const b = guest(profile(affected[0].profile));
    await chat(a.token, affected[0].text);
    expect((await chat(b.token, "add the first one")).text).toMatch(/Which/);
    expect(b.user.cart.size).toBe(0);
  });
});

describe("dish specificity", () => {
  const asked = asking(/^chicken biryani/);
  // What the model returned in the baseline, and other ways to lose the qualifier.
  const plans = [
    { dish: "biryani" },
    { dish: "chicken" },
    { dish: "chicken biryani for two" },
    { dish: "", cuisine: "biryani" },
    { dish: "" },
    { dish: "chicken biryani" },
  ];
  it.each(
    asked
      .filter((i) =>
        ["Mumbai", "Hyderabad", "Chennai"].includes(i.profile.city),
      )
      .flatMap((i) => plans.map((p) => ({ i, p }))),
  )(
    "shows only chicken biryani in $i.profile.city for $p",
    async ({ i, p }) => {
      plan = { ...blank, ...p };
      const { picks } = await chat(guest(profile(i.profile)).token, i.text);
      expect(picks.length).toBeGreaterThan(0);
      for (const pick of picks) {
        expect(pick.name).toMatch(/chicken biryani/i);
        expect(pick.quantity).toBe(2);
      }
    },
  );
  it.each(["Delhi", "Pune"])(
    "says that %s has none before offering others",
    async (city) => {
      plan = { ...blank, dish: "biryani" };
      const i = asked.find((x) => x.profile.city === city)!;
      const { text, picks } = await chat(
        guest(profile(i.profile)).token,
        i.text,
      );
      expect(text).toMatch(
        new RegExp(
          "^No open restaurant in " +
            city +
            " has chicken biryani\\. .*alternatives",
        ),
      );
      expect(picks.length).toBeGreaterThan(0);
    },
  );
  it.each([
    ["paneer butter masala please", "paneer", /paneer butter masala/i],
    ["I want schezwan fried rice", "fried rice", /schezwan fried rice/i],
    ["get me a mysore masala dosa", "dosa", /mysore masala dosa/i],
    ["mutton biryani", "biryani", /mutton biryani/i],
    ["spicy chicken biryani", "biryani", /chicken biryani/i],
    ["chicken kathi rolls", "roll", /chicken kathi roll/i],
    ["veg hakka noodles", "noodles", /hakka noodles/i],
    // Nothing more specific was said, so nothing is narrowed.
    ["biryani", "biryani", /biryani/i],
    ["any dosa", "dosa", /dosa/i],
  ])("%s, planned as %s", async (message, dish, name) => {
    plan = { ...blank, dish };
    const { picks, text } = await chat(
      guest({ diet: "nonveg", city: "Hyderabad" }).token,
      message,
    );
    if (picks.length && !/alternatives/.test(text))
      for (const p of picks) expect(p.name).toMatch(name);
    else {
      expect(text).toMatch(/^No open restaurant in Hyderabad has /);
      expect(text).toMatch(name);
    }
  });
  it.each([
    ["chicken fried rice", "fried rice"],
    ["chicken dum biryani", "biryani"],
  ])("does not pass off another dish as %s", async (message, dish) => {
    plan = { ...blank, dish };
    const { text } = await chat(guest({ diet: "nonveg" }).token, message);
    expect(text).toMatch(
      new RegExp("^No open restaurant has “" + message + "”.*alternatives"),
    );
  });
  it("keeps restrictions on the exact dish", async () => {
    plan = { ...blank, dish: "biryani" };
    const { picks } = await chat(
      guest({ diet: "veg", exclusions: ["tree_nut"], city: "Chennai" }).token,
      "paneer biryani under 400, no soy",
    );
    for (const { id, total } of picks) {
      expect(rows.get(id)!.dish.veg_type).toBe("veg");
      expect(rows.get(id)!.dish.allergens).not.toContain("tree_nut");
      expect(rows.get(id)!.dish.allergens).not.toContain("soy");
      expect(total).toBeLessThanOrEqual(400);
    }
    const refused = await chat(
      guest({ exclusions: ["dairy"], city: "Chennai" }).token,
      "paneer biryani",
    );
    expect(refused.text).toMatch(/conflicts with your exclusions/);
  });
  it("carries the exact dish through edits and lets the user change it", async () => {
    const { token } = guest({ diet: "nonveg", city: "Mumbai" });
    plan = { ...blank, dish: "biryani" };
    await chat(token, "show me chicken biryani");
    plan = blank;
    const two = await chat(token, "make it two");
    expect(two.picks[0]).toMatchObject({ quantity: 2 });
    expect(two.picks.every((p) => /chicken biryani/i.test(p.name))).toBe(true);
    plan = { ...blank, dish: "mutton biryani" };
    const other = await chat(token, "mutton biryani instead");
    expect(other.picks.every((p) => /mutton biryani/i.test(p.name))).toBe(true);
    plan = blank;
    const any = await chat(token, "any dish");
    expect(any.picks.length).toBeGreaterThan(0);
    expect(any.picks.every((p) => /mutton biryani/i.test(p.name))).toBe(false);
  });
  it.each([
    ["chicken biryani for two", ["chicken biryani"]],
    ["10 paneer biryanis for the office", ["paneer biryani"]],
    [
      "chicken biryani or mutton biryani",
      ["chicken biryani", "mutton biryani"],
    ],
    // Excluded words and restaurant names are not a dish request.
    ["dosa, no chicken biryani", ["dosa"]],
    ["avoid butter chicken", []],
    ["whatever is good at Biryani Hub 96", []],
    ["order from Spice House 7, whatever they recommend", []],
    ["masala dosa from Dosa Junction 7", ["masala dosa"]],
    ["something nice", []],
    ["chinese food, I am allergic to soy", []],
    ["a vegetarian dinner without dairy under 350", []],
    ["make it two", []],
    // Known words in a combination nobody sells stay together.
    ["chicken fried rice", ["chicken fried rice"]],
    ["chicken dum biryani", ["chicken dum biryani"]],
    // Words the catalogue does not know are never dropped silently by this step.
    ["mushroom pizza", []],
  ])("reads %j as %j", (message, dishes) => {
    expect(spotDishes(message, names)).toEqual(dishes);
  });
  it("keeps the model's dish when the user names several or it says more", async () => {
    const search = async (message: string, dish: string) => {
      const state: Memory = { filters: {}, picks: [], history: [] };
      const call: Call = async () => ({
        items: [],
        allergyNotice: "",
        total: 0,
      });
      await turn(
        state,
        message,
        { ...blank, dish },
        empty,
        0,
        async (name, args) => {
          asked.push(args.q);
          return call(name, args);
        },
        0,
        spotDishes(message, names),
      );
      return asked.splice(0)[0];
    };
    const asked: unknown[] = [];
    expect(await search("chicken biryani or mutton biryani", "biryani")).toBe(
      "biryani",
    );
    expect(await search("mushroom biryani", "mushroom biryani")).toBe(
      "mushroom biryani",
    );
  });
});

// The original evaluation does not score these. Computed from the source files.
describe("stated quantity, spice and delivery time", () => {
  function minutes(id: string) {
    const { dish, venue } = rows.get(id)!;
    const [lat, lng] = centres[venue.city];
    const rad = Math.PI / 180;
    const a =
      Math.sin(((venue.lat - lat) * rad) / 2) ** 2 +
      Math.cos(lat * rad) *
        Math.cos(venue.lat * rad) *
        Math.sin(((venue.lng - lng) * rad) / 2) ** 2;
    // 15 km/h, the default simulated courier speed.
    return (
      dish.prep_minutes + Math.ceil(12742 * Math.asin(Math.sqrt(a)) * (60 / 15))
    );
  }
  it("honours heat and arrival time together", async () => {
    const [i] = asking(/spicy/);
    const { picks } = await chat(guest(profile(i.profile)).token, i.text);
    expect(picks.length).toBeGreaterThan(0);
    for (const { id } of picks) {
      expect(rows.get(id)!.dish.spice_level).toBeGreaterThanOrEqual(4);
      expect(minutes(id)).toBeLessThanOrEqual(30);
    }
  });
  it("honours a request for light food", async () => {
    const [i] = asking(/light/);
    const { picks } = await chat(guest(profile(i.profile)).token, i.text);
    expect(picks.length).toBeGreaterThan(0);
    for (const { id } of picks)
      expect(rows.get(id)!.dish.spice_level).toBeLessThanOrEqual(2);
  });
  it.each([
    ...asking(/for two/).map((i) => ({ i, quantity: 2 })),
    ...asking(/order 10/).map((i) => ({ i, quantity: 10 })),
  ])(
    "puts $quantity portions in the cart in $i.profile.city",
    async ({ i, quantity }) => {
      plan = { ...blank, dish: "biryani" };
      const { token, user } = guest(profile(i.profile));
      const { picks } = await chat(token, i.text);
      for (const p of picks) {
        expect(p.quantity).toBe(quantity);
        expect(p.total).toBe(rows.get(p.id)!.dish.price * quantity);
      }
      await chat(token, "add the first one");
      expect([...user.cart]).toEqual([[picks[0].id, quantity]]);
    },
  );
  it("does not relax a time that nothing can meet", async () => {
    const { text, picks } = await chat(
      guest({ city: "Bengaluru", diet: "veg" }).token,
      "dosa within 1 minute",
    );
    expect(picks).toEqual([]);
    expect(text).toMatch(/1 minute ETA limit/);
  });
});
