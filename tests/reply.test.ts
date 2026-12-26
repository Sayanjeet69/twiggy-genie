import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Brain, Plan } from "../backend/genie/provider.js";
import { compose } from "../backend/genie/reply.js";
import type { PickCard } from "../shared/genie.js";
import { compared } from "../backend/genie/words.js";
import { openShop, rows } from "./shop.js";

const card = (
  id: string,
  name: string,
  price: number,
  spice_level: number,
  restaurant = "Lotus Kitchen 4",
): PickCard => ({
  id,
  name,
  price,
  spice_level,
  quantity: 2,
  total: price * 2,
  allergens: [],
  explanation: [],
  restaurant: { id: "R1", name: restaurant, city: "Pune" },
});
const picks = [
  card("D0001", "Masala Dosa (Regular)", 180, 1),
  card("D0002", "Mysore Masala Dosa", 240, 4, "Spice House 7"),
  card("D0003", "Rava Dosa", 210, 2),
];
const names = {
  dishes: ["masala dosa", "mysore masala dosa", "rava dosa", "paneer tikka"],
  venues: ["lotus kitchen", "spice house", "tadka junction"],
};
type Part = { text: string; dish?: string; other?: string };
const check = (sentences: Part[], diet?: "veg" | "jain") =>
  compose(
    JSON.stringify({
      sentences: sentences.map((s) => ({ dish: "", other: "", ...s })),
    }),
    picks,
    names,
    diet,
  );

describe("replies that are true", () => {
  it.each<[string, Part[], string]>([
    [
      "facts by ID",
      [
        {
          dish: "D0001",
          text: "{name} is the mildest here, at {price} from {restaurant}.",
        },
      ],
      "Masala Dosa (Regular) is the mildest here, at ₹180 from Lotus Kitchen 4.",
    ],
    [
      "a comparison",
      [
        {
          dish: "D0003",
          other: "D0002",
          text: "{name} at {price} is cheaper than {other.name} at {other.price}.",
        },
        { text: "Would you like something spicier?" },
      ],
      "Rava Dosa at ₹210 is cheaper than Mysore Masala Dosa at ₹240. Would you like something spicier?",
    ],
    [
      "a name and price typed out correctly",
      [
        {
          dish: "D0002",
          text: "Mysore Masala Dosa has a fiery kick for ₹240.",
        },
      ],
      "Mysore Masala Dosa has a fiery kick for ₹240.",
    ],
    [
      "a dish that is named but not referenced",
      [{ text: "Rava Dosa is a gentle, comforting choice." }],
      "Rava Dosa is a gentle, comforting choice.",
    ],
    [
      "a kind word",
      [{ text: "That sounds like a rough day, so let's keep dinner easy." }],
      "That sounds like a rough day, so let's keep dinner easy.",
    ],
    [
      "a mild dish called not too spicy",
      [{ dish: "D0001", text: "{name} is not too spicy." }],
      "Masala Dosa (Regular) is not too spicy.",
    ],
  ])("accepts %s", (_, sentences, text) => {
    expect(check(sentences)).toEqual({ text });
  });
  it("accepts a plain question", () => {
    expect(
      compose("Would you like to try another option?", picks, names),
    ).toEqual({ text: "Would you like to try another option?" });
  });
});
describe("replies that are refused", () => {
  it.each<[string, string, Part[]]>([
    ["dish", "an unknown ID", [{ dish: "D9999", text: "{name} is lovely." }]],
    [
      "dish",
      "another shown dish",
      [{ dish: "D0001", text: "Mysore Masala Dosa is lovely." }],
    ],
    [
      "dish",
      "a dish that is not shown",
      [{ text: "Paneer Tikka is a great pick today." }],
    ],
    [
      "price",
      "a wrong price",
      [{ dish: "D0001", text: "{name} is only ₹99." }],
    ],
    [
      "price",
      "the price of another dish",
      [{ dish: "D0001", text: "{name} costs ₹240." }],
    ],
    [
      "price",
      "swapped prices",
      [
        {
          dish: "D0001",
          other: "D0002",
          text: "{name} at {other.price} is close to {other.name} at {price}.",
        },
      ],
    ],
    [
      "restaurant",
      "the restaurant of another dish",
      [{ dish: "D0001", text: "{name} comes from Spice House 7." }],
    ],
    [
      "quantity",
      "a wrong quantity",
      [{ dish: "D0001", text: "{name} is set for three portions." }],
    ],
    ["number", "a stray number", [{ text: "There are 40 more to see." }]],
    [
      "availability",
      "a wrong availability",
      [{ dish: "D0001", text: "{name} is sold out." }],
    ],
    [
      "comparison",
      "a false superlative",
      [{ dish: "D0002", text: "{name} is the cheapest." }],
    ],
    [
      "comparison",
      "a false comparison",
      [
        {
          dish: "D0002",
          other: "D0001",
          text: "{name} is milder than {other.name}.",
        },
      ],
    ],
    [
      "comparison",
      "a comparison turned around",
      [
        {
          dish: "D0001",
          other: "D0002",
          text: "{other.name} is cheaper than {name}.",
        },
      ],
    ],
    [
      "comparison",
      "a mild dish called spicy",
      [{ dish: "D0001", text: "{name} is very spicy." }],
    ],
    [
      "comparison",
      "a claim about no dish",
      [{ text: "These are the cheapest around." }],
    ],
    [
      "claim",
      "an allergen claim",
      [{ dish: "D0001", text: "{name} has no nuts." }],
    ],
    [
      "claim",
      "a safety claim",
      [{ dish: "D0001", text: "{name} is safe for you." }],
    ],
    ["claim", "a delivery claim", [{ text: "It will arrive in minutes." }]],
    ["claim", "a diet that is not set", [{ text: "All of these are Jain." }]],
    ["action", "a cart claim", [{ dish: "D0001", text: "I added {name}." }]],
    ["action", "an approval", [{ text: "Shall I place the order?" }]],
    ["format", "markup", [{ text: "Look at [this](https://example.com)." }]],
    [
      "format",
      "an unknown field",
      [{ dish: "D0001", text: "{rating} is nice." }],
    ],
    ["length", "too many sentences", [{ text: "Nice. Very nice. So nice." }]],
    [
      "questions",
      "two questions",
      [{ text: "Hungry?" }, { text: "Something sweet?" }],
    ],
  ])("%s: %s", (rule, _, sentences) => {
    expect(check(sentences)).toEqual({ rule });
  });
  it("allows a diet word only when that diet is active", () => {
    const vegetarian = [{ text: "All of these are vegetarian." }];
    expect(check(vegetarian)).toEqual({ rule: "claim" });
    expect(check(vegetarian, "veg")).toHaveProperty("text");
  });
  it.each(["", "{", '{"sentences":[]}', '{"sentences":[{"text":1}]}'])(
    "refuses broken output %j",
    (raw) => {
      expect(compose(raw, picks, names)).toEqual({ rule: "format" });
    },
  );
});

const brain = {
  plan: vi.fn<Brain["plan"]>(),
  respond: vi.fn<Brain["respond"]>(),
};
const planned = (extra: Partial<Plan>) =>
  brain.plan.mockResolvedValueOnce({
    action: "search_dishes",
    dish: "",
    restaurant: "",
    cuisine: "",
    ...extra,
  });
const says = (text: string) =>
  brain.respond.mockImplementation(async function* () {
    yield text;
  });
beforeEach(() => {
  vi.restoreAllMocks();
  brain.plan.mockReset();
  brain.respond.mockReset();
  says("Does one of these sound good?");
});
const { guest, chat, close } = openShop(brain);
afterAll(close);
const delta = ({ events }: Awaited<ReturnType<typeof chat>>) =>
  events.map((e) => (e.type === "delta" ? e.text : "")).join("");
async function dosas(saved: Parameters<typeof guest>[0] = {}) {
  const who = guest({ city: "Pune", diet: "veg", ...saved });
  planned({ dish: "dosa" });
  const shown = await chat(who.token, "show me dosa");
  return { ...who, shown };
}

describe("comparing", () => {
  it("names the cheapest and the mildest with their restaurants", () => {
    expect(compared(picks)).toBe(
      "Masala Dosa (Regular) from Lotus Kitchen 4 is the cheapest at ₹180. Masala Dosa (Regular) from Lotus Kitchen 4 is the mildest, with spice 1 out of 5.",
    );
  });
  it("says so when they are equal", () => {
    expect(compared([picks[0], picks[0]])).toBe(
      "They all cost ₹180. They all have spice 1 out of 5.",
    );
  });
});
describe("understanding", () => {
  it("turns a mood into a real search under every restriction", async () => {
    const { token } = guest({
      city: "Mumbai",
      diet: "veg",
      exclusions: ["dairy"],
    });
    planned({ ideas: "unicorn stew, khichdi" });
    const r = await chat(token, "I had a rough day, something comforting");
    expect(r.errors).toEqual([]);
    expect(r.picks.length).toBeGreaterThan(0);
    for (const p of r.picks) {
      expect(p.name).toMatch(/khichdi/i);
      expect(rows.get(p.id)!.dish.veg_type).toBe("veg");
      expect(rows.get(p.id)!.dish.allergens).not.toContain("dairy");
      expect(p.restaurant.city).toBe("Mumbai");
    }
    expect(r.tools.length).toBeLessThanOrEqual(4);
  });
  it("ignores a model idea when the user named the dish", async () => {
    const { token } = guest({ city: "Pune" });
    planned({ dish: "dosa", ideas: "khichdi" });
    const { picks } = await chat(token, "dosa for a rainy evening");
    for (const p of picks) expect(p.name).toMatch(/dosa/i);
  });
  it("does not let an idea replace the dish when only a limit is added", async () => {
    const { token } = await dosas();
    planned({ ideas: "khichdi" });
    const { picks } = await chat(token, "under 300 please");
    expect(picks.length).toBeGreaterThan(0);
    for (const p of picks) expect(p.name).toMatch(/dosa/i);
  });
  it("finds something cheaper than the second one", async () => {
    const { token, shown } = await dosas();
    planned({ like: "second", change: "cheaper" });
    const { picks, errors } = await chat(token, "the second one but cheaper");
    expect(errors).toEqual([]);
    expect(picks.length).toBeGreaterThan(0);
    for (const p of picks) {
      expect(p.price).toBeLessThan(shown.picks[1].price);
      expect(p.name).toMatch(/dosa/i);
    }
  });
  it("trusts the user's ordinal over the model's", async () => {
    const { token, shown } = await dosas();
    planned({ like: "first", change: "cheaper" });
    const { picks } = await chat(token, "like the third one but less pricey");
    for (const p of picks) expect(p.price).toBeLessThan(shown.picks[2].price);
  });
  it("applies a new allergy in the same message as a comparison", async () => {
    const { token } = await dosas();
    planned({ like: "second", change: "cheaper" });
    const r = await chat(token, "the second one but cheaper, no dairy");
    expect(r.limits?.excludeAllergens).toEqual(["dairy"]);
    for (const p of r.picks)
      expect(rows.get(p.id)!.dish.allergens).not.toContain("dairy");
  });
  it("never goes past a spice limit to find something spicier", async () => {
    const { token } = guest({ city: "Pune" });
    planned({ dish: "dosa" });
    const { picks } = await chat(token, "show me mild dosa");
    expect(picks.length).toBeGreaterThan(0);
    planned({ like: "first", change: "spicier" });
    const next = await chat(token, "like the first with more kick");
    for (const p of next.picks) expect(p.spice_level).toBeLessThanOrEqual(2);
  });
  it("shows something else without repeating or relaxing", async () => {
    const { token, shown } = await dosas({ exclusions: ["peanut"] });
    planned({ other: true });
    const { picks } = await chat(
      token,
      "hmm, not feeling these, something else",
    );
    expect(picks.length).toBeGreaterThan(0);
    for (const p of picks) {
      expect(shown.picks.map((x) => x.id)).not.toContain(p.id);
      expect(rows.get(p.id)!.dish.veg_type).toBe("veg");
      expect(rows.get(p.id)!.dish.allergens).not.toContain("peanut");
    }
  });
  it.each(["not feeling peanuts", "not in the mood for dairy"])(
    "still reads %j as an exclusion",
    async (message) => {
      const { token } = await dosas();
      planned({ other: true });
      const { limits } = await chat(token, message + ", something else");
      expect(limits?.blocked || limits?.excludeAllergens?.length).toBeTruthy();
    },
  );
  it("compares the shown dishes from their own facts", async () => {
    const { token, shown } = await dosas();
    planned({ action: "compare" });
    const r = await chat(token, "which of these is easiest on the wallet?");
    const low = Math.min(...shown.picks.map((p) => p.price));
    expect(r.text).toContain("₹" + low);
    expect(r.tools).toEqual([]);
    expect(r.picks).toEqual(shown.picks);
    expect(r.list).toEqual(shown.list);
  });
  it("gives the model the shown list and recent turns, never descriptions", async () => {
    const { token, shown } = await dosas();
    planned({ like: "second", change: "cheaper" });
    await chat(token, "the second one but cheaper");
    const sent = JSON.parse(brain.plan.mock.calls[1][0]);
    expect(sent.previous).toEqual(["show me dosa"]);
    expect(sent.shown).toHaveLength(shown.picks.length);
    expect(sent.shown[1]).toEqual({
      place: 2,
      name: shown.picks[1].name,
      price: shown.picks[1].price,
      spice: shown.picks[1].spice_level,
    });
    const all = [...brain.plan.mock.calls, ...brain.respond.mock.calls]
      .map(([input]) => input)
      .join(" ");
    for (const { venue } of rows.values())
      expect(all).not.toContain(venue.description);
    for (const p of shown.picks) expect(all).not.toContain(p.restaurant.name);
  });
});

describe("speaking", () => {
  it("sends a checked reply about the shown dishes", async () => {
    brain.respond.mockImplementation(async function* (input) {
      const { dishes } = JSON.parse(input);
      yield JSON.stringify({
        sentences: [
          { dish: dishes[0].id, other: "", text: "{name} is {price}." },
        ],
      });
    });
    const { shown } = await dosas();
    const [first] = shown.picks;
    expect(delta(shown)).toBe(first.name + " is ₹" + first.price + ".");
  });
  it("uses a fixed line and logs the rule when a check fails", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    says("Dosa is free of nuts, I promise.");
    const { shown } = await dosas();
    expect(delta(shown)).toBe(
      "Tap Add on one you like, or tell me what to change.",
    );
    const line = log.mock.calls.map(([l]) => String(l)).join("\n");
    expect(JSON.parse(line)).toMatchObject({
      reply: "template",
      rule: "claim",
    });
    expect(line).not.toMatch(/nuts|promise|dosa/i);
  });
  it("uses the fixed line when the reply never arrives", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    brain.respond.mockImplementation(async function* () {
      yield "";
      throw Error("Follow-up failed", { cause: "429" });
    });
    const { shown } = await dosas();
    expect(shown.errors).toEqual([]);
    expect(delta(shown)).toContain("Tap Add");
  });
  it("uses no model for clear edits and list commands", async () => {
    const { token } = await dosas();
    brain.plan.mockClear();
    brain.respond.mockClear();
    for (const m of [
      "add the first one",
      "make it two",
      "show more",
      "show the list again",
      "something cheaper",
      "remove it",
    ])
      expect((await chat(token, m)).errors).toEqual([]);
    expect(brain.plan).not.toHaveBeenCalled();
    expect(brain.respond).not.toHaveBeenCalled();
  });
  it("speaks in short sentences without the long allergen notice", async () => {
    const { shown } = await dosas({ exclusions: ["peanut"] });
    expect(shown.text).toMatch(/^Here are 3 dosa picks in Pune/);
    expect(shown.text).toContain("vegetarian");
    expect(shown.text).toContain("no listed peanut");
    expect(shown.text).not.toMatch(/cross-contact|labels|·/i);
    expect(shown.text.match(/[.!?](?:\s|$)/g)!.length).toBeLessThanOrEqual(3);
    expect((shown.text + delta(shown)).split("?").length - 1).toBeLessThan(2);
  });
  it("still leads with an allergy conflict", async () => {
    const { token } = guest({ city: "Mumbai", exclusions: ["shellfish"] });
    planned({ dish: "prawn curry" });
    const r = await chat(token, "prawn curry");
    expect(r.text).toMatch(/^That dish conflicts with your exclusions/);
  });
});
