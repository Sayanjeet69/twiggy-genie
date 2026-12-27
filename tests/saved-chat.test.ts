import { expect, it } from "vitest";
import { pack, unpack } from "../backend/genie/saved.js";
import { open, world } from "./browser.js";

const pick = {
  id: "D2114",
  name: "Mysore Masala Dosa",
  restaurant: { id: "R085", name: "Lotus", city: "Bengaluru" },
  price: 272,
  quantity: 1,
  total: 272,
  allergens: [],
  explanation: [],
};
const list = { id: "a", version: 1 };
const turns = [
  {
    message: "show me dosa",
    answer: "Here is 1 pick.",
    question: "",
    picks: [pick],
    list: "a",
  },
  { message: "", answer: "Order placed: 1 × Dosa, ₹343.", question: "" },
];

it("shows the conversation again after a refresh", async () => {
  const w = world();
  w.on["GET chat/saved"] = () => ({ turns, list });
  const page = await open(w);
  await page.see(() => page.text().includes("Here is 1 pick."));
  expect(page.text()).toContain("show me dosa");
  expect(page.text()).toContain("Order placed: 1 × Dosa");
  expect(page.document.querySelectorAll(".mine")).toHaveLength(1);
  expect(page.button("+ Add 1")).toBeTruthy();
});
it("starts without the conversation when it cannot be read", async () => {
  const w = world();
  w.on["GET chat/saved"] = () => {
    throw Error("down");
  };
  const page = await open(w);
  expect(page.document.querySelector('[role="alert"]')).toBeNull();
  expect(page.text()).toContain("What are you craving?");
});
it("never packs a token or a review", () => {
  const memory = {
    filters: { q: "dosa", diet: "veg" as const },
    picks: [],
    history: [],
    checkout: true,
  };
  expect(JSON.stringify(pack({ memory, turns: [] }))).not.toMatch(
    /checkout|diet/,
  );
  const said = (message: string) => [{ message, answer: "", question: "" }];
  expect(pack({ memory, turns: said("t".repeat(43)) })).toBeUndefined();
  expect(unpack(pack({ memory, turns: said("hi") }))?.turns).toHaveLength(1);
  for (const bad of [null, {}, { v: 2 }, { v: 1, turns: [], memory: {} }])
    expect(unpack(bad)).toBeUndefined();
});
