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
const { guest, chat, close, shop, orders } = openShop(brain);
afterAll(close);
type User = ReturnType<typeof guest>["user"];
const settle = (token: string, user: User, answer: "yes" | "no") =>
  shop.execute(token, {
    action: "restriction",
    version: user.version,
    term: (user.safety as { unresolved: string[] }).unresolved[0],
    answer,
  });

describe("after the ingredient question", () => {
  it.each([
    ["order a masala dosa for 2, peanut", /masala dosa/i],
    ["chicken biryani for two, peanuts", /chicken biryani/i],
  ])("continues “%s” up to its review", async (message, dish) => {
    for (const answer of ["yes", "no"] as const) {
      const { token, user } = guest({ city: "Mumbai" });
      const first = await chat(token, message);
      expect(first.text).toBe("Do you need to avoid peanuts?");
      expect(first.resume).toBe(true);
      expect(user.cart.size).toBe(0);
      await settle(token, user, answer);
      const r = await chat(token, "show the dishes");
      expect(r.quote, r.text).toBeDefined();
      const [[id, quantity]] = [...user.cart];
      expect(quantity).toBe(2);
      expect(rows.get(id)!.dish.name).toMatch(dish);
      if (answer === "yes")
        expect(rows.get(id)!.dish.allergens).not.toContain("peanut");
    }
    expect(orders).toHaveLength(0);
  });
  it("only shows dishes when the message only asked to see them", async () => {
    const { token, user } = guest({ city: "Mumbai" });
    await chat(token, "show me masala dosa, peanuts");
    await settle(token, user, "yes");
    const r = await chat(token, "show the dishes");
    expect(r.picks.length).toBeGreaterThan(0);
    expect(user.cart.size).toBe(0);
  });
  it("adds nothing for an ingredient that nobody can check", async () => {
    const { token, user } = guest({ city: "Mumbai" });
    await chat(token, "order a masala dosa without kiwi");
    await settle(token, user, "yes");
    const r = await chat(token, "show the dishes");
    expect(r.limits?.blocked).toBe(true);
    expect(r.quote).toBeUndefined();
    expect(user.cart.size).toBe(0);
  });
  it("orders only once", async () => {
    const { token, user } = guest({ city: "Mumbai" });
    await chat(token, "order a masala dosa for 2, peanut");
    await settle(token, user, "yes");
    await chat(token, "show the dishes");
    const before = [...user.cart];
    await chat(token, "show the dishes");
    expect([...user.cart]).toEqual(before);
  });
});

describe("“you choose”", () => {
  it.each([
    ["Ismein se jo tere pasand ka ho add kar de, for 2 people", 2],
    ["you choose", 1],
    ["add your favourite", 1],
    ["you choose, for two", 2],
    ["add your favorite for 3 people", 3],
    ["apni pasand ka add kar do bhai", 1],
  ])("takes the best dish of the list for “%s”", async (message, count) => {
    const { token, user } = guest({ city: "Mumbai", exclusions: ["peanut"] });
    const { picks } = await chat(token, "show me dosa");
    const r = await chat(token, message);
    expect([...user.cart], r.text).toEqual([[picks[0].id, count]]);
    expect(r.text).toContain("I picked");
    expect(r.quote).toBeDefined();
    expect(orders).toHaveLength(0);
  });
  it.each([
    "Ismein se jo tere pasand ka ho add kar de, for 2 people",
    "you choose",
    "add your favourite",
  ])("asks first without a list: “%s”", async (message) => {
    const { token, user } = guest({ city: "Mumbai" });
    const r = await chat(token, message);
    expect(r.text).toMatch(/^What do you feel like\?/);
    expect(r.picks).toEqual([]);
    expect(user.cart.size).toBe(0);
    // The number belongs to the answer.
    const next = await chat(token, "masala dosa");
    expect(next.quote).toBeDefined();
    expect([...user.cart.values()]).toEqual([/2/.test(message) ? 2 : 1]);
  });
  it("keeps the total within its limit", async () => {
    const { token, user } = guest({ city: "Mumbai" });
    const { picks } = await chat(token, "show me dosa under 500");
    const r = await chat(token, "you choose for 2");
    const fits = picks.filter((p) => p.price * 2 <= 500);
    expect(r.text).toBeTruthy();
    expect([...user.cart]).toEqual(fits.length ? [[fits[0].id, 2]] : []);
  });
  it.each([
    "I don't want your favourite",
    "tere pasand ka nahi chahiye",
    "is your favourite dish spicy?",
  ])("does not choose for “%s”", async (message) => {
    const { token, user } = guest({ city: "Mumbai" });
    await chat(token, "show me dosa");
    await chat(token, message);
    expect(user.cart.size).toBe(0);
  });
  it("adds nothing while an ingredient is open", async () => {
    const { token, user } = guest({ city: "Mumbai" });
    await chat(token, "show me dosa");
    await chat(token, "no kiwi");
    const r = await chat(token, "add your favourite");
    expect(r.limits?.blocked).toBe(true);
    expect(user.cart.size).toBe(0);
  });
  it("does not use an old list", async () => {
    const { token, user } = guest({ city: "Mumbai" });
    await chat(token, "show me dosa");
    user.version++;
    const r = await chat(token, "you choose");
    expect(r.text).toContain("out of date");
    expect(user.cart.size).toBe(0);
  });
});
