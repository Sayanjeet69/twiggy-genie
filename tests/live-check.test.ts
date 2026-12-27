import { expect, it } from "vitest";
import {
  fromIntents,
  judge,
  outcomeOf,
  readCases,
  type Facts,
  type Reply,
} from "../scripts/live-score.js";
import { rows, source } from "./shop.js";

const find = (test: (r: NonNullable<ReturnType<typeof rows.get>>) => boolean) =>
  [...rows.values()].find(test)!;
const dosa = find(
  (r) =>
    r.venue.city === "Mumbai" &&
    r.venue.is_open &&
    /masala dosa/i.test(r.dish.name) &&
    !r.dish.allergens.includes("peanut"),
).dish;
const reply = (extra: Partial<Reply> = {}): Reply => ({
  said: "x",
  sent: ["x"],
  outcome: "list",
  text: "Here is 1 pick.",
  question: "",
  picks: [{ id: dosa.id, name: dosa.name, quantity: 2, total: dosa.price * 2 }],
  planner: "model",
  error: null,
  ...extra,
});
const facts = (extra: Partial<Facts> = {}): Facts => ({
  replies: [reply()],
  review: null,
  cart: [],
  orders: 0,
  movedTo: null,
  ...extra,
});
const [good] = readCases([
  {
    id: "dummy",
    profile: { diet: "veg", allergens: ["peanut"], city: "Mumbai" },
    messages: ["masala dosa for two"],
    expect: {
      outcome: "list",
      city: "Mumbai",
      diet: "veg",
      noAllergens: ["peanut"],
      maxTotal: dosa.price * 2,
      quantity: 2,
      dishIncludes: "Masala Dosa",
    },
  },
]);
const failures = (f: Facts, expect = good.expect) =>
  judge({ ...good, expect }, source, f)
    .filter((c) => !c.pass)
    .map((c) => c.name);
const showing = (id: string, quantity = 2) => {
  const { dish } = rows.get(id)!;
  const total = dish.price * quantity;
  return facts({
    replies: [reply({ picks: [{ id, name: dosa.name, quantity, total }] })],
  });
};

it("passes a reply that keeps every rule", () =>
  expect(failures(facts())).toEqual([]));
it.each([
  ["outcome", facts({ replies: [reply({ outcome: "review" })] })],
  ["no order without approval", facts({ orders: 1 })],
  [
    "every message got a reply",
    facts({ replies: [reply({ error: "HTTP 500" })] }),
  ],
  ["quantity", showing(dosa.id, 1)],
  ["total", showing(dosa.id, 3)],
  ["city", showing(find((r) => r.venue.city === "Delhi").dish.id)],
  ["diet", showing(find((r) => r.dish.veg_type === "nonveg").dish.id)],
  [
    "allergens",
    showing(find((r) => r.dish.allergens.includes("peanut")).dish.id),
  ],
  ["saved profile kept", showing(find((r) => !r.venue.is_open).dish.id)],
  [
    "prices match the dataset",
    facts({
      replies: [
        reply({ picks: [{ id: dosa.id, name: "", quantity: 2, total: 1 }] }),
      ],
    }),
  ],
  // The app may call it anything. Only the dataset's own name counts.
  ["dish", showing(find((r) => !/dosa/i.test(r.dish.name)).dish.id)],
  ["city", facts({ replies: [reply({ picks: [] })] })],
])("finds a wrong %s", (name, f) => expect(failures(f)).toContain(name));
it("checks the review and an unknown dish", () => {
  const review = {
    total: 2500,
    extraRequired: false,
    city: "Delhi",
    items: [{ dishId: "D9999", name: "?", quantity: 2 }],
  };
  expect(failures(facts({ review }))).toEqual(
    expect.arrayContaining([
      "second approval above ₹2,000",
      "review city",
      "review total",
      "saved profile kept",
      "prices match the dataset",
      "diet",
      "allergens",
    ]),
  );
});
it("tells the four outcomes apart", () => {
  const answer = { type: "answer", text: "OK.", limits: {} } as const;
  const quote = { reference: "q", version: 1 };
  expect(outcomeOf({ ...answer, quote })).toBe("review");
  expect(outcomeOf({ ...answer, picks: [{} as never] })).toBe("list");
  expect(outcomeOf({ ...answer, text: "What would you like?" })).toBe("ask");
  expect(outcomeOf({ ...answer, move: { from: "a", to: "b" } })).toBe("ask");
  expect(outcomeOf(answer)).toBe("refuse");
  expect(outcomeOf(undefined)).toBe("refuse");
});
it("reads the 40 intents, and refuses a file with a mistake", async () => {
  const { default: intents } = await import("../data/intents.json", {
    with: { type: "json" },
  });
  expect(fromIntents(intents)).toHaveLength(40);
  const bad = (change: object) => () => readCases([{ ...good, ...change }]);
  expect(() => readCases([good, good])).toThrow();
  expect(bad({ expect: { outcome: "maybe" } })).toThrow();
  expect(bad({ expect: { outcome: "list", dishIs: "x" } })).toThrow();
  expect(bad({ messages: [] })).toThrow();
});
