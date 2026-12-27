import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { namedDish } from "../backend/genie/phrases.js";
import type { Brain } from "../backend/genie/provider.js";
import type { ChatEvent, PickCard } from "../shared/genie.js";
import { open, world } from "./browser.js";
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
const { guest, chat, close } = openShop(brain);
afterAll(close);

/** Everything in the dataset that the search could have shown. */
const fitting = (city: string, name: RegExp, max = Infinity) =>
  [...rows.values()].filter(
    ({ dish, venue }) =>
      venue.city === city &&
      venue.is_open &&
      name.test(dish.name) &&
      dish.price <= max,
  );
let claims = 0;
it.each(["Mumbai", "Delhi", "Pune", "Chennai", "Hyderabad"] as const)(
  "claims only what is true of everything in %s",
  async (city) => {
    for (const [message, name, max] of [
      ["show me dosa", /dosa/i, undefined],
      ["show me biryani under 300", /biryani/i, 300],
      ["show me something under 250", /./, 250],
    ] as const) {
      const { token } = guest({ city });
      const { picks } = await chat(token, message);
      const all = fitting(city, name, max);
      if (all.length) expect(picks.length, city + message).toBeGreaterThan(0);
      for (const { id, why } of picks) {
        if (why === undefined) continue;
        claims++;
        expect(why).toMatch(
          /^(?:Joint (?:highest|fastest|cheapest)|Highest|Fastest|Cheapest)/,
        );
        expect(why.length).toBeLessThan(80);
        expect(why).toContain(max ? "within ₹" + max : "in " + city);
        const { dish } = rows.get(id)!;
        if (/highest rated/i.test(why))
          expect(dish.rating).toBe(Math.max(...all.map((r) => r.dish.rating)));
        if (/cheapest/i.test(why))
          expect(dish.price).toBe(Math.min(...all.map((r) => r.dish.price)));
      }
    }
  },
);
it("makes such claims at all", () => expect(claims).toBeGreaterThan(5));
it("says nothing without a real reason", async () => {
  const { token } = guest({ city: "Mumbai" });
  const best = (await chat(token, "show me dosa")).picks;
  const { picks } = await chat(token, "show me more");
  expect(picks.length).toBeGreaterThan(0);
  const top = Math.max(...fitting("Mumbai", /dosa/i).map((r) => r.dish.rating));
  for (const p of picks)
    if (rows.get(p.id)!.dish.rating < top)
      expect(p.why ?? "").not.toMatch(/highest rated/i);
  expect(best.concat(picks).every((p) => p.why !== "")).toBe(true);
});
it("never names a dish that is not part of the claim", async () => {
  // Chennai has a shellfish allergy here, so other dishes are offered instead.
  const { token } = guest({ city: "Chennai", exclusions: ["shellfish"] });
  const { picks } = await chat(token, "I want prawn curry");
  for (const p of picks) expect(p.why ?? "").not.toMatch(/prawn/i);
});

const card: PickCard = {
  id: "D2114",
  name: "Mysore Masala Dosa",
  restaurant: { id: "R085", name: "Lotus", city: "Bengaluru" },
  price: 272,
  quantity: 1,
  total: 272,
  allergens: [],
  explanation: [],
};
const answering = (events: object[]) => () =>
  new Response(events.map((e) => JSON.stringify(e)).join("\n") + "\n");
const answer = (picks: PickCard[]) => ({
  type: "answer",
  text: "Here are 2 picks.",
  limits: {},
  picks,
  list: { id: "a", version: 1 },
});
it("shows the line on its own card only", async () => {
  const w = world();
  w.on["POST chat"] = answering([
    answer([
      { ...card, why: "Fastest in Bengaluru" },
      { ...card, id: "D0001", name: "Plain Dosa" },
    ]),
    { type: "done", planner: "model" } satisfies ChatEvent,
  ]);
  const ui = await open(w);
  await ui.say("dosa");
  await ui.see(() => ui.text().includes("Fastest in Bengaluru"));
  const lines = ui.document.querySelectorAll(".pick .reason");
  expect(lines).toHaveLength(1);
  expect(lines[0].closest(".pick")?.textContent).toContain("Mysore");
});
it("never costs the answer when a limit changes", async () => {
  const { token } = guest();
  await chat(token, "I eat everything. Get me something nice, non-veg");
  const { picks, text } = await chat(
    token,
    "show me something spicy, vegetarian",
  );
  expect(text).not.toContain("Tool unavailable");
  expect(picks.length).toBeGreaterThan(0);
  expect(picks.every((p) => rows.get(p.id)!.dish.veg_type === "veg")).toBe(
    true,
  );
});
it("compares with the limits as they are after the message", async () => {
  const { token } = guest({ city: "Mumbai" });
  await chat(token, "show me biryani under ₹200");
  const { picks } = await chat(token, "raise my budget to ₹400");
  const best = Math.max(
    ...fitting("Mumbai", /biryani/i, 400).map(({ dish }) => dish.rating),
  );
  for (const p of picks.filter((p) => /highest rated/i.test(p.why ?? "")))
    expect(p.rating).toBe(best);
  expect(picks.length).toBeGreaterThan(0);
});
