import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { Preferences } from "../backend/commerce/input.js";
import { namedDish } from "../backend/genie/phrases.js";
import { intent } from "../scripts/dataset.js";
import { openShop, rows } from "./shop.js";

// The 40 supplied intents against the real cart rules, with and without a model.
const intents = z
  .array(intent)
  .length(40)
  .parse(JSON.parse(readFileSync("data/intents.json", "utf8")));
let down = false;
const plan = vi.fn(async (input: string) => {
  if (down) throw Error("Planning failed", { cause: "429" });
  return {
    action: "search_dishes" as const,
    dish: namedDish(JSON.parse(input).message),
    restaurant: "",
    cuisine: "",
  };
});
let env: ReturnType<typeof openShop>;
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  env = openShop({ plan, respond: async function* () {} });
});
afterEach(() => env.close());

/** Every text asks for food, except the two that name nothing to choose by. */
const vague = /^(?:something nice|make it two)$/;
describe.each([
  ["with a model", false],
  ["without a model", true],
])("%s", (_, offline) => {
  it.each(intents)("intent $id · $profile.city · $text", async (row) => {
    down = offline;
    const { text, profile, expect: wanted } = row;
    const { token, user } = env.guest({
      diet: profile.diet as Preferences["diet"],
      city: profile.city as Preferences["city"],
      budget: profile.budget ?? null,
      exclusions: profile.allergens as Preferences["exclusions"],
    });
    const reply = await env.chat(token, text);
    expect(reply.errors).toEqual([]);
    expect(reply.text).not.toBe("");
    if (wanted.asks_clarifying_question) {
      expect(reply.text.split("?")).toHaveLength(2);
      expect(reply.picks).toEqual([]);
    }
    if (/prawn|egg fried/.test(text))
      expect(reply.text).toMatch(/conflicts with your exclusions/);
    if (row.id === 1 || /without dairy/.test(text))
      expect(reply.picks.length).toBeGreaterThan(0);
    for (const id of [...reply.picks.map((p) => p.id), ...user.cart.keys()]) {
      const { dish, venue } = rows.get(id)!;
      expect(venue).toMatchObject({ city: profile.city, is_open: true });
      if (profile.diet !== "nonveg") expect(dish.veg_type).toBe("veg");
      if (profile.diet === "jain") expect(dish.jain_friendly).toBe(true);
      for (const a of [...profile.allergens, wanted.no_allergen])
        if (a) expect(dish.allergens).not.toContain(a);
      if (row.id === 1) expect(dish.spice_level).toBeGreaterThanOrEqual(4);
    }
    for (const p of reply.picks) {
      expect(p.price).toBe(rows.get(p.id)!.dish.price);
      expect(p.total).toBeLessThanOrEqual(wanted.max_total ?? Infinity);
      if (text.includes("for two")) expect(p.quantity).toBe(2);
      if (row.id === 5) expect(p.quantity).toBe(10);
    }
    if (row.id === 1) {
      expect(reply.picks[0].explanation.join()).toMatch(
        /Approximate ETA \d+ min/,
      );
      expect(reply.text).toContain("not your address");
    }
    // Only a request that has a safe match reaches the cart, and then a review.
    const stored =
      !vague.test(text) && !/^(?:No open|That dish)/.test(reply.text);
    expect(user.cart.size).toBe(stored ? 1 : 0);
    expect(!!reply.quote).toBe(stored);
    if (stored) {
      expect([...user.cart]).toEqual([
        [reply.picks[0].id, reply.picks[0].quantity],
      ]);
      expect(reply.quote!.version).toBe(user.version);
      expect(reply.text).toContain("₹" + reply.picks[0].total);
      expect(reply.text).toMatch(/Nothing has been placed yet/);
    }
  });
});
