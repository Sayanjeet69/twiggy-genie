import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Preferences } from "../backend/commerce/input.js";
import { mcpCredential } from "../backend/commerce/service.js";
import { quote, type Line } from "../backend/commerce/rules.js";
import type { Safety } from "../backend/commerce/safety.js";
import { namedDish } from "../backend/genie/phrases.js";
import type { Brain } from "../backend/genie/provider.js";
import { reviewText } from "../frontend/Checkout.js";
import type { Review } from "../frontend/api.js";
import { nobody, openShop, rows } from "./shop.js";

const brain = {
  plan: vi.fn<Brain["plan"]>(),
  respond: vi.fn<Brain["respond"]>(),
};
let env: ReturnType<typeof openShop>;
beforeEach(() => {
  env = openShop(brain);
  brain.respond.mockReset().mockImplementation(async function* () {});
  brain.plan.mockReset().mockImplementation(async (input) => ({
    action: "search_dishes",
    dish: namedDish(JSON.parse(input).message),
    restaurant: "",
    cuisine: "",
  }));
});
afterEach(() => env.close());
const say = async (message: string, saved: Partial<Preferences> = {}) => {
  const { token, user } = env.guest(saved);
  return { ...(await env.chat(token, message)), user };
};
/** Straight from the original files. */
const sold = (city: string, name: RegExp) =>
  [...rows.values()].filter(
    ({ dish, venue }) =>
      venue.city === city && venue.is_open && name.test(dish.name),
  );

describe("a dish that the city does not have", () => {
  it.each(["Bengaluru", "Delhi", "Pune"] as const)(
    "says so in %s",
    async (city) => {
      const { text, picks, user } = await say("chicken biryani", { city });
      expect(sold(city, /chicken biryani/i)).toEqual([]);
      expect(text).toMatch(
        new RegExp(
          "^No open restaurant in " + city + " has chicken biryani\\. ",
        ),
      );
      expect(text).toContain(
        "You can find it in Chennai, Hyderabad and Mumbai.",
      );
      // The city stays, and the related dishes come from it.
      expect(user.city).toBe(city);
      expect(picks.length).toBeGreaterThan(0);
      for (const p of picks) expect(p.restaurant.city).toBe(city);
    },
  );
  it("names at most three cities, and only ones that sell it", async () => {
    const { text } = await say("order a gulab jamun", { city: "Mumbai" });
    expect(text).toMatch(/^No open restaurant in Mumbai has gulab jamun\. /);
    expect(text).toContain("You can find it in Bengaluru, Delhi and Pune.");
  });
  it("names no city whose dish breaks the user's own limits", async () => {
    const { text } = await say("paneer butter masala", {
      city: "Hyderabad",
      exclusions: ["egg"],
    });
    const named = /You can find it in (.*?)\./.exec(text)?.[1] ?? "";
    for (const city of named.split(/, | and /).filter(Boolean))
      expect(
        sold(city, /paneer butter masala/i).some(
          ({ dish }) => !dish.allergens.includes("egg"),
        ),
      ).toBe(true);
  });
  it("does not blame the city for a budget", async () => {
    const { text } = await say("order a masala dosa under ₹1", {
      city: "Mumbai",
    });
    expect(text).not.toMatch(/has masala dosa\./);
    expect(text).toContain("has masala dosa within ₹1 in total.");
  });
  it("does not offer to raise a budget that is not the reason", async () => {
    const { text } = await say("order a chicken biryani under ₹300", {
      city: "Delhi",
    });
    expect(text).toMatch(/^No open restaurant in Delhi has chicken biryani\. /);
    expect(text).not.toMatch(/raise (?:it|my)|higher limit/);
  });
  it("says when only restaurants that take no orders have it", async () => {
    const { text } = await say("aloo paratha", { city: "Chennai" });
    expect(text).toMatch(
      /^No open restaurant in Chennai has aloo paratha right now, because the restaurants that have it are not taking orders\./,
    );
  });
  it.each([
    ["chinese food", "Mumbai", "Chinese food"],
    ["a dessert", "Chennai", "desserts"],
  ])("says so for %s in %s", async (message, city, words) => {
    const { text } = await say(message, { city: city as "Mumbai" });
    if (
      sold(city, /./).some((r) =>
        words.toLowerCase().includes(r.venue.cuisine.toLowerCase()),
      )
    )
      expect(text).not.toContain(" has " + words + ".");
    else expect(text).toContain(`No open restaurant in ${city} has ${words}.`);
  });
  it("says when no city has it", async () => {
    const { text } = await say("order a mushroom biryani", { city: "Mumbai" });
    expect(text).toMatch(
      /^No open restaurant has “mushroom biryani” in Mumbai or any other city\./,
    );
  });
  it.each([
    "Show me veg biryani in Bengaluru",
    "veg biryani in Bengaluru",
    "I had biryani yesterday",
  ])("names the cities for “%s”, which states no quantity", async (message) => {
    const { text } = await say(message, { city: "Bengaluru", diet: "veg" });
    expect(text).toContain("No open restaurant in Bengaluru has biryani.");
    expect(text).toContain("You can find it in Chennai, Hyderabad and Mumbai.");
  });
});
describe("a limit that blocks a dish", () => {
  it.each([
    ["order a masala dosa under ₹1", "within ₹1 in total"],
    ["order a masala dosa within 5 minutes", "within the 5 minute ETA limit"],
  ])("is named for “%s”", async (message, reason) => {
    const { text } = await say(message, { city: "Mumbai" });
    expect(
      text.startsWith(
        "No open restaurant in Mumbai has masala dosa " + reason + ".",
      ),
    ).toBe(true);
  });
  it("is not named when no single limit is the reason", async () => {
    // Each limit alone leaves a dosa. Only both together leave none.
    const all = sold("Mumbai", /masala dosa/i).map((r) => r.dish);
    const price = Math.min(...all.map((d) => d.price));
    const cheap = all.filter((d) => d.price === price);
    const heat = Math.max(...cheap.map((d) => d.spice_level)) + 1;
    expect(all.some((d) => d.spice_level >= heat)).toBe(true);
    const { text } = await say(
      `order a masala dosa under ₹${price}, spice at least ${heat}`,
      { city: "Mumbai" },
    );
    // Then both are named, and neither alone.
    if (/^No open restaurant/.test(text))
      expect(text).toContain(
        `within ₹${price} in total and with spice ${heat} or more.`,
      );
  });
});

const line: Line = {
  spice_level: 1,
  dishId: "D0001",
  name: "Dosa",
  quantity: 1,
  unitPrice: 100,
  veg_type: "veg",
  jain_friendly: true,
  allergens: [],
  prep_minutes: 10,
  restaurantId: "R001",
  restaurantName: "Lotus",
  city: "Bengaluru",
  lat: 12.97,
  lng: 77.59,
  is_open: true,
  open_hours: "10:00-23:00",
};
const unknown: Preferences = { ...nobody, exclusions: null };
const reviewed = (
  saved: Partial<Preferences>,
  chat: Safety["filters"] = {},
  shared = false,
) =>
  quote(
    [line],
    { ...unknown, ...saved },
    new Date("2026-12-25T13:00:00+05:30"),
    15,
    null,
    chat,
    shared,
  ).warnings.filter((w) => /diet|allerg/i.test(w) && !/labels only/.test(w));

describe("the limits in a review", () => {
  it("come from the profile", () => {
    expect(
      reviewed({ diet: "jain", exclusions: ["peanut", "tree_nut"] }),
    ).toEqual([
      "Diet applied: Jain-friendly.",
      "Allergens avoided: peanuts, tree nuts.",
    ]);
  });
  it("come from the chat", () => {
    expect(reviewed({}, { diet: "veg", excludeAllergens: ["peanut"] })).toEqual(
      ["Diet applied: vegetarian.", "Allergens avoided: peanuts."],
    );
  });
  it("come from both, each once", () => {
    expect(
      reviewed(
        { diet: "veg", exclusions: ["peanut", "dairy"] },
        { diet: "veg", excludeAllergens: ["peanut", "egg"] },
      ),
    ).toEqual([
      "Diet applied: vegetarian.",
      "Allergens avoided: peanuts, dairy, egg.",
    ]);
    expect(reviewed({ diet: "veg" }, { diet: "jain" })[0]).toBe(
      "Diet applied: vegetarian, Jain-friendly.",
    );
  });
  it("are not provided only when neither has one", () => {
    expect(reviewed({})).toEqual([
      "No dietary preference specified.",
      "Allergy information not provided.",
    ]);
  });
  it("keep no known allergies apart from unknown", () => {
    expect(reviewed({ exclusions: [] })).toContain(
      "No known allergies, as you told Twiggy.",
    );
    expect(reviewed({ exclusions: [] }).join()).not.toMatch(/not provided/);
    expect(
      reviewed({ exclusions: [] }, { excludeAllergens: ["egg"] }).join(),
    ).not.toMatch(/no known/i);
  });
  it("stay private in a group review", () => {
    expect(
      reviewed(
        { diet: "jain", exclusions: ["peanut"] },
        { excludeAllergens: ["egg"] },
        true,
      ),
    ).toEqual([]);
    // The organizer's part of a shared cart never claims that nobody is allergic.
    expect(reviewed({ exclusions: [] }, {}, true)).toEqual([]);
  });
  it("reach the review after they were said in chat", async () => {
    const { token, user } = env.guest({
      city: "Mumbai",
      exclusions: null,
    });
    await env.chat(token, "vegetarian, no peanuts");
    const { quote: ready } = await env.chat(token, "order a masala dosa");
    expect(user.cart.size).toBe(1);
    expect(ready).toBeDefined();
    const { warnings } = (await env.shop.execute(
      mcpCredential(token),
      { action: "inspect", version: ready!.version },
      "mcp",
    )) as { warnings: string[] };
    expect(warnings).toContain("Diet applied: vegetarian.");
    expect(warnings).toContain("Allergens avoided: peanuts.");
    expect(warnings.join()).not.toMatch(/not provided|No dietary/);
  });
});
describe("Genie's message above a review", () => {
  const notice =
    "Allergens reflect catalogue labels only. Cross-contact is unknown.";
  const review = {
    restaurant: { name: "Lotus", city: "Bengaluru" },
    items: [{ ...line, allergens: ["dairy"] }],
    total: 100,
    eta: { kind: "approximate", minutes: 24 },
    warnings: [notice, "Diet applied: vegetarian."],
    extraRequired: false,
  } as unknown as Review;
  it("is short and leaves the details to the card", () => {
    const text = reviewText(review);
    expect(text).toContain("Lotus");
    expect(text).toContain("₹100");
    expect(text).toContain("24 min (approximate, from the city centre)");
    expect(text).toContain("Reply Yes to confirm.");
    expect(text).not.toMatch(/dairy|cross-contact|Diet applied/i);
    expect(text).toContain("Allergens and your limits are in the review.");
    expect(text.length).toBeLessThan(200);
  });
  it("still says that a second approval is needed", () => {
    expect(reviewText({ ...review, extraRequired: true })).toContain(
      "Two separate confirmations required.",
    );
  });
});
