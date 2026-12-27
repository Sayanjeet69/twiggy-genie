import { expect, it } from "vitest";
import { quote, safetyChecks, type Line } from "../backend/commerce/rules.js";
import type { Preferences } from "../backend/commerce/input.js";
import type { Safety } from "../backend/commerce/safety.js";
import { mcpCredential } from "../backend/commerce/service.js";
import { openShop } from "./shop.js";
import { open, world } from "./browser.js";

const line: Line = {
  spice_level: 1,
  dishId: "D0001",
  name: "Masala Dosa",
  quantity: 2,
  unitPrice: 100,
  veg_type: "veg",
  jain_friendly: true,
  allergens: ["dairy"],
  prep_minutes: 10,
  restaurantId: "R001",
  restaurantName: "Lotus",
  city: "Bengaluru",
  lat: 12.97,
  lng: 77.59,
  is_open: true,
  open_hours: "10:00-23:00",
};
const nothing: Preferences = {
  city: "Bengaluru",
  lat: null,
  lng: null,
  exclusions: null,
  diet: null,
  budget: null,
};
const checks = (
  saved: Partial<Preferences> = {},
  chat: Safety["filters"] = {},
  group?: { unknown: boolean },
) => {
  const at = new Date("2026-12-25T13:00:00+05:30");
  const p = { ...nothing, ...saved };
  const q = quote([line], p, at, 15, null, chat, !!group);
  return safetyChecks(q, chat, group);
};
const always = [
  { ok: true, text: "Lotus is taking orders" },
  { ok: true, text: "Price confirmed: ₹200" },
];

it("ticks every check that ran", () =>
  expect(
    checks(
      { diet: "veg", exclusions: ["peanut"], budget: 500 },
      { diet: "jain", excludeAllergens: ["egg", "peanut"], maxTotal: 300 },
    ),
  ).toEqual([
    { ok: true, text: "Diet: vegetarian, Jain-friendly" },
    { ok: true, text: "No peanuts, egg by label" },
    { ok: true, text: "Within your limit of ₹300" },
    ...always,
  ]));
it("shows no tick for what nobody told Genie", () => {
  expect(checks()).toEqual([
    { ok: false, text: "Allergies: not provided" },
    ...always,
  ]);
  // Nothing was checked, so nothing is claimed. The warnings say what is known.
  expect(checks({ exclusions: [], diet: "nonveg" })).toEqual(always);
});
it("shows no tick for a total above the saved budget", () =>
  expect(checks({ exclusions: [], budget: 150 })).toEqual([
    { ok: false, text: "₹50 over your saved budget of ₹150" },
    ...always,
  ]));
it("tells a group nothing about its members", () => {
  const strict = { diet: "jain", exclusions: ["peanut"], budget: 150 } as const;
  const everyone = { ok: true, text: "Everyone’s restrictions checked" };
  const saved = { ...strict, exclusions: [...strict.exclusions] };
  expect(
    checks(saved, { excludeAllergens: ["egg"] }, { unknown: false }),
  ).toEqual([everyone, ...always]);
  expect(checks(saved, {}, { unknown: true })).toEqual([
    everyone,
    { ok: false, text: "Some allergies: not provided" },
    ...always,
  ]);
});
it("shows the checks on the review card, with words and not only a mark", async () => {
  const w = world();
  w.review.checks = [
    { ok: true, text: "No peanuts by label" },
    { ok: false, text: "Allergies: not provided" },
  ];
  const ui = await open(w);
  await ui.click("Review checkout");
  await ui.see(() => ui.button("Confirm items"));
  const items = [
    ...ui.document.querySelectorAll('[aria-label="Safety checks"] li'),
  ];
  expect(items.map((x) => [x.className, x.textContent?.trim()])).toEqual([
    ["passed", "Checked: No peanuts by label"],
    ["", "Allergies: not provided"],
  ]);
});
it("shows no list when the server ran no checks", async () => {
  const ui = await open();
  await ui.click("Review checkout");
  await ui.see(() => ui.button("Confirm items"));
  expect(ui.document.querySelector('[aria-label="Safety checks"]')).toBeNull();
});
it("keeps the checks off the MCP quote", async () => {
  const env = openShop({
    plan: async () => ({
      action: "search_dishes",
      dish: "masala dosa",
      restaurant: "",
      cuisine: "",
    }),
    async *respond() {},
  });
  try {
    const { token } = env.guest({ city: "Mumbai" });
    const { quote: ready } = await env.chat(token, "order a masala dosa");
    const seen = await env.shop.execute(
      mcpCredential(token),
      { action: "inspect", version: ready!.version },
      "mcp",
    );
    expect(seen).toHaveProperty("warnings");
    expect(seen).not.toHaveProperty("checks");
  } finally {
    env.close();
  }
});
