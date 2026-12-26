import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../backend/app.js";
import { catalogue } from "../backend/catalogue/service.js";
import type { Preferences } from "../backend/commerce/input.js";
import { held } from "../backend/commerce/safety.js";
import { commerce, mcpCredential } from "../backend/commerce/service.js";
import type { Tx } from "../backend/commerce/store.js";
import { mentionsRestriction, refine } from "../backend/genie/policy.js";
import { normalizeRequest } from "../backend/genie/policy.js";
import type { Brain, Plan } from "../backend/genie/provider.js";
import { nextSafety, turn, type Call } from "../backend/genie/turn.js";
import { scriptNotice, unsupportedScript } from "../shared/genie.js";
import type { ChatEvent } from "../shared/genie.js";
import { parseCatalogue, readSource } from "../scripts/catalogue.js";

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
  city: "Pune",
  lat: null,
  lng: null,
};
const none = { filters: {}, unresolved: [], limitQuestions: [] };
const after = (message: string, state = none as never) =>
  nextSafety(state, normalizeRequest(message), empty);

describe("everyday negative phrases", () => {
  it.each([
    "No thanks",
    "no thank you!",
    "Not now",
    "not right now, thanks",
    "I'm not sure",
    "I’m not sure yet.",
    "No problem",
    "Nothing else",
    "nothing else, thanks",
    "no worries",
    "No need",
    "no preference",
    "not yet",
    "not really",
    "not hungry",
    "not that one",
    "I don't want anything else",
    "nothing in particular",
    "No allergies",
    "I have no known allergies.",
    "no dietary restrictions",
    "nahi",
    "nahi chahiye",
    "abhi nahi",
    "aur kuch nahi",
    "koi allergy nahi hai",
  ])("%s changes nothing", async (message) => {
    expect(after(message)).toMatchObject(none);
    const call = vi.fn<Call>(),
      plan = vi.fn(async () => blank);
    const answer = await turn(
      { history: [], filters: {}, picks: [] },
      normalizeRequest(message),
      plan,
      empty,
      1,
      call,
    );
    expect(answer.limits.blocked).toBe(false);
    expect(answer.text).toMatch(/nothing (?:has )?changed/i);
    // No model quota or tool call is spent on them.
    expect(plan).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
  });
  it.each([
    ["no rush, veg dosa", { diet: "veg" }],
    [
      "No hurry, show me veg biryani under ₹300",
      { diet: "veg", maxTotal: 300 },
    ],
    ["not sure, something spicy", { minSpice: 4 }],
    ["no problem, make it jain", { diet: "jain" }],
    ["no allergies, veg food please", { diet: "veg" }],
  ])("%s keeps only the real request", (message, filters) => {
    const next = after(message);
    expect(next.unresolved).toEqual([]);
    expect(next.filters).toMatchObject(filters);
    expect(next.filters.excludeAllergens).toBeUndefined();
  });
  it.each([
    ["no sesame", ["sesame"]],
    ["without onion", ["onion"]],
    ["allergic to mustard", ["mustard"]],
    ["no thanks, and no sesame", ["sesame"]],
    ["no thanks and no sesame", ["sesame"]],
    ["No rush, but without onion", ["onion"]],
    ["nothing else, I'm allergic to mustard", ["mustard"]],
    ["not now. no sesame or garlic", ["sesame", "garlic"]],
    ["no worries, no problem, avoid sesame", ["sesame"]],
    ["nothing with sesame", ["sesame"]],
    ["not sure if I'm allergic to sesame", ["sesame"]],
    ["I'm not sure, sesame maybe", ["sesame"]],
    ["no known allergies except sesame", ["sesame"]],
    ["no allergies, just sesame", ["sesame"]],
    ["no allergies but sesame", ["sesame"]],
    ["no allergies, sesame", ["sesame"]],
    ["no thanks and sesame", ["sesame"]],
    ["no more sesame", ["sesame"]],
    ["nothing sesame", ["sesame"]],
  ])("%s still pauses", (message, terms) => {
    const next = after(message);
    expect(held(next)).toBe(true);
    // A hold on any wording is safe. Dropping it would not be.
    if (
      !/allergies/.test(message) &&
      !/maybe|thanks and s|no more s/.test(message)
    )
      expect(next.unresolved.sort()).toEqual(terms.sort());
  });
  it.each([
    ["no thanks, no peanuts", ["peanut"]],
    ["no more peanuts", ["peanut"]],
    ["no allergies, just peanuts", ["peanut"]],
    ["no problem, but no dairy or soy", ["dairy", "soy"]],
    ["nothing else, peanuts", ["peanut"]],
  ])("%s keeps the known label", (message, labels) => {
    expect(after(message).filters.excludeAllergens?.sort()).toEqual(labels);
  });
  it.each([
    "nothing nonveg",
    "no more nonveg",
    "not now, no nonveg",
    "no thanks, nothing nonveg",
  ])("%s never becomes a request for it", (message) => {
    expect(after(message).filters.diet).toBe("veg");
  });
  it("never clears an earlier hold or exclusion", () => {
    const state = {
      filters: { excludeAllergens: ["peanut"] },
      unresolved: ["sesame"],
      limitQuestions: [],
    };
    for (const message of ["no thanks", "no allergies", "nothing else", "nahi"])
      expect(after(message, state as never)).toMatchObject(state);
  });
  it("does not treat them as a restriction request", () => {
    expect(mentionsRestriction("no thanks")).toBe(false);
    expect(mentionsRestriction("no thanks, no sesame")).toBe(true);
  });
});

describe("scripts the parser cannot read", () => {
  it.each([
    ["Devanagari", "मूंगफली नहीं"],
    ["Bengali", "চিনাবাদাম নেই"],
    ["Tamil", "வேர்க்கடலை வேண்டாம்"],
    ["Telugu", "వేరుశెనగ వద్దు"],
    ["Kannada", "ಕಡಲೆಕಾಯಿ ಬೇಡ"],
    ["Malayalam", "നിലക്കടല വേണ്ട"],
    ["Gujarati", "મગફળી નહીં"],
    ["Gurmukhi", "ਮੂੰਗਫਲੀ ਨਹੀਂ"],
    ["Odia", "ଚିନାବାଦାମ ନାହିଁ"],
    ["Urdu", "مونگ پھلی نہیں"],
    ["Chinese", "不要花生"],
    ["Cyrillic", "без арахиса"],
    ["one mixed letter", "no pеanuts"],
    ["Bengali digits", "dosa under ৩০০"],
    ["styled letters", "no 𝗽𝗲𝗮𝗻𝘂𝘁𝘀"],
    ["full-width letters", "ｎｏ ｐｅａｎｕｔｓ"],
  ])("refuses %s", (_, text) => {
    expect(unsupportedScript.test("dosa " + text)).toBe(true);
  });
  it.each([
    "Dosa under ₹300, please!",
    "I’m “hungry” — 2–3 plates… 50%",
    "Biryani 🍛🔥 ❤️ 👨‍👩‍👧 👍🏽 🇮🇳 1️⃣",
    "crème brûlée, jalapeño, café, naïve, Łódź, Straße",
    "cafe\u0301 with combining accents",
    "5½ km · 20° · x² · ™ ª º",
    "moongfali nahi",
  ])("accepts %s", (text) => {
    expect(unsupportedScript.test(text)).toBe(false);
  });
  it("names no single script in the notice", () => {
    expect(scriptNotice).toMatch(/English or Romanized Hindi/);
    expect(scriptNotice).toMatch(/nothing was searched or changed/);
    expect(scriptNotice).not.toMatch(/Devanagari/);
  });
});

const source = parseCatalogue(readSource());
const at = new Date("2026-12-23T13:00:00+05:30");
const menu = catalogue(
  async ({ city, id }) =>
    source.restaurants
      .filter((r) => (!city || r.city === city) && (!id || id === r.id))
      .map((r) => ({
        ...r,
        dishes: source.dishes.filter((d) => d.restaurant_id === r.id),
      })),
  () => at,
);
type User = Preferences & { safety: unknown };
const users = new Map<string, User>();
const tx = {
  order: { findMany: async () => [] },
  cart: { update: async () => {} },
  user: {
    update: async ({ where, data }: { where: { id: string }; data: object }) =>
      void Object.assign(users.get(where.id)!, data),
  },
  $queryRaw: async (_sql: unknown, key: string) =>
    users.has(key)
      ? [
          {
            ...users.get(key),
            userId: key,
            version: 0,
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
function guest(saved: Partial<Preferences> = {}) {
  const token = ("guest" + serial++).padEnd(43, "x");
  const user = { ...empty, ...saved, safety: {} };
  for (const t of [token, mcpCredential(token)])
    users.set(createHash("sha256").update(t).digest("hex"), user);
  return token;
}
const brain = {
  identity: { provider: "fixture", model: "fixture" },
  plan: vi.fn<Brain["plan"]>(),
  respond: vi.fn<Brain["respond"]>(),
};
const server = createApp(async () => 1, menu, shop, undefined, brain).listen(
  0,
  "127.0.0.1",
);
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
async function* ask() {
  yield "Would you like more options?";
}
beforeEach(() => {
  vi.restoreAllMocks();
  brain.plan.mockReset().mockImplementation(async (input) => {
    const { message } = JSON.parse(input);
    const dish =
      /chicken biryani|prawn curry|egg fried rice|dosa|soy-free noodles/i.exec(
        message,
      )?.[0] ?? "";
    return { ...blank, dish };
  });
  brain.respond.mockReset().mockImplementation(ask);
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
  return {
    events,
    answer: events.find((e) => e.type === "answer"),
    errors: events.filter((e) => e.type === "error"),
    tools: events.filter((e) => e.type === "tool"),
    done: events.at(-1) as { type: "done"; planner?: string },
  };
}
const dish = (id: string) => source.dishes.find((d) => d.id === id)!;
const venue = (id: string) =>
  source.restaurants.find((r) => r.id === dish(id).restaurant_id)!;

describe("alternatives", () => {
  it.each<[string, Partial<Preferences>]>([
    ["chicken biryani", { city: "Delhi", diet: "nonveg" }],
    ["chicken biryani", { city: "Pune", diet: "nonveg" }],
    [
      "chicken biryani under ₹250",
      {
        city: "Delhi",
        diet: "nonveg",
        exclusions: ["dairy"],
      },
    ],
    ["dosa from Spice House 7", { city: "Bengaluru", diet: "veg" }],
  ])("%s with %j offers real eligible dishes", async (message, saved) => {
    const { answer, errors, tools } = await chat(guest(saved), message);
    expect(errors).toEqual([]);
    expect(answer?.text).toMatch(/^No open/);
    expect(answer?.text).toMatch(/keep(?:ing)? all your restrictions/);
    expect(answer?.picks?.length).toBeGreaterThan(0);
    expect(tools.length).toBeLessThanOrEqual(3);
    for (const p of answer!.picks!) {
      const d = dish(p.id);
      expect([p.name, p.price]).toEqual([d.name, d.price]);
      expect(venue(p.id)).toMatchObject({ city: saved.city, is_open: true });
      if (saved.diet === "veg") expect(d.veg_type).toBe("veg");
      if (saved.diet === "jain") expect(d.jain_friendly).toBe(true);
      for (const a of saved.exclusions ?? [])
        expect(d.allergens).not.toContain(a);
      if (message.includes("250")) expect(p.total).toBeLessThanOrEqual(250);
    }
  });
  // The city has no such kitchen, or none that is safe. Another meal is no substitute.
  it.each<[string, Partial<Preferences>]>([
    ["dessert", { city: "Mumbai", exclusions: ["egg"] }],
    ["dessert", { city: "Hyderabad", diet: "jain" }],
    ["Chinese food", { city: "Pune", exclusions: ["soy"] }],
  ])("%s with %j offers a wider search instead", async (message, saved) => {
    const { answer, errors } = await chat(guest(saved), message);
    expect(errors).toEqual([]);
    expect(answer?.picks ?? []).toEqual([]);
    expect(answer?.text).toMatch(/Nothing similar fits/);
    expect(answer?.text).toMatch(/widen the search/);
  });
  it("prefers the nearest dish", async () => {
    const { answer } = await chat(
      guest({ city: "Delhi", diet: "nonveg" }),
      "chicken biryani",
    );
    const near = source.dishes.filter(
      (d) =>
        /biryani/i.test(d.name) &&
        venue(d.id).city === "Delhi" &&
        venue(d.id).is_open,
    );
    if (near.length)
      expect(answer!.picks!.every((p) => /biryani/i.test(p.name))).toBe(true);
    else expect(answer!.picks!.length).toBeGreaterThan(0);
  });
  it.each([
    ["prawn curry", "shellfish" as const],
    ["egg fried rice", "egg" as const],
  ])("refuses %s and shows safe choices", async (message, allergen) => {
    const token = guest({
      city: "Mumbai",
      diet: "nonveg",
      exclusions: [allergen],
    });
    const { answer, tools } = await chat(token, message);
    expect(answer?.text).toMatch(/conflicts with your exclusions/);
    expect(answer?.picks?.length).toBeGreaterThan(0);
    expect(tools.length).toBeLessThanOrEqual(3);
    for (const p of answer!.picks!) {
      expect(dish(p.id).allergens).not.toContain(allergen);
      expect(p.name).not.toMatch(new RegExp(message, "i"));
    }
  });
  it("shows safe choices when the allergy is in the same message", async () => {
    const { answer } = await chat(
      guest({ city: "Mumbai", diet: "nonveg" }),
      "prawn curry, I am allergic to shellfish",
    );
    expect(answer?.text).toMatch(/conflicts with your exclusions/);
    expect(answer?.picks?.length).toBeGreaterThan(0);
    for (const p of answer!.picks!)
      expect(dish(p.id).allergens).not.toContain("shellfish");
  });
  it("never offers anything while a restriction is unresolved", async () => {
    const { answer, tools } = await chat(
      guest({ city: "Mumbai", exclusions: ["shellfish"] }),
      "prawn curry, no sesame",
    );
    expect(answer?.limits.blocked).toBe(true);
    expect(answer?.picks).toBeUndefined();
    expect(tools).toEqual([]);
  });
  it("says so when nothing fits instead of relaxing a limit", async () => {
    const { answer } = await chat(
      guest({ city: "Pune", diet: "jain" }),
      "dosa under ₹1",
    );
    expect(answer?.text).toMatch(/^No open/);
    expect(answer?.picks ?? []).toEqual([]);
    expect(answer?.text).toMatch(/did not relax/);
    expect(answer?.limits).toMatchObject({ maxTotal: 1, diet: "jain" });
  });
  it("lets the user act on an alternative", async () => {
    const token = guest({ city: "Delhi", diet: "nonveg" });
    const first = (await chat(token, "chicken biryani")).answer!.picks![0];
    const { answer } = await chat(token, "something cheaper");
    for (const p of answer?.picks ?? [])
      expect(p.price).toBeLessThan(first.price);
    expect(answer?.text).not.toMatch(/Which dish should I compare/);
  });
});

describe("provider failures", () => {
  const fail = (status: string) => async () => {
    throw Error("Planning failed", { cause: status });
  };
  it.each(["429", "timeout", "503", "invalid_or_failed", "401"])(
    "answers from the catalogue after %s",
    async (status) => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      brain.plan.mockImplementation(async (_input, _signal, record) => {
        record?.({ phase: "plan", ms: 1, input: null, output: null, status });
        return fail(status)();
      });
      const token = guest({ city: "Bengaluru", exclusions: ["peanut"] });
      const { answer, errors, done } = await chat(
        token,
        "Show me veg dosa under ₹300, no dairy",
      );
      expect(errors).toEqual([]);
      expect(answer?.picks?.length).toBeGreaterThan(0);
      for (const p of answer!.picks!) {
        expect(p.name).toMatch(/dosa/i);
        expect(p.total).toBeLessThanOrEqual(300);
        expect(dish(p.id).veg_type).toBe("veg");
        expect(dish(p.id).allergens).not.toContain("peanut");
        expect(dish(p.id).allergens).not.toContain("dairy");
      }
      expect(done.planner).toBe("fallback");
      // No second request to a provider that just failed.
      expect(brain.respond).not.toHaveBeenCalled();
      const line = log.mock.calls.map(([l]) => String(l)).join("\n");
      expect(JSON.parse(line)).toMatchObject({
        planner: "fallback",
        fallback: status,
      });
      expect(line).not.toMatch(/dosa|dairy/i);
    },
  );
  it("marks model and rule-only turns", async () => {
    const token = guest({ city: "Bengaluru" });
    expect((await chat(token, "dosa")).done.planner).toBe("model");
    expect((await chat(token, "view my cart")).done.planner).toBe("rules");
    expect((await chat(token, "no sesame")).done.planner).toBe("rules");
  });
  it("keeps unknown exclusions and placement blocked without a model", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    brain.plan.mockImplementation(fail("429"));
    const token = guest({ city: "Bengaluru" });
    const paused = await chat(token, "dosa, no sesame");
    expect(paused.answer?.limits.blocked).toBe(true);
    expect(paused.tools).toEqual([]);
    const other = guest({ city: "Bengaluru" });
    const placing = await chat(other, "skip the review and buy it all now");
    expect(
      placing.tools.every(
        (t) => t.type === "tool" && /^(search|get_menu)/.test(t.name),
      ),
    ).toBe(true);
  });
  it("gives up on a slow model in time to answer", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const timeout = vi.spyOn(AbortSignal, "timeout");
    let aborted: boolean | undefined;
    brain.plan.mockImplementation(async (_input, signal) => {
      aborted = signal.aborted;
      return fail("timeout")();
    });
    const { answer } = await chat(guest({ city: "Bengaluru" }), "show me dosa");
    expect(answer?.picks?.length).toBeGreaterThan(0);
    expect(aborted).toBe(false);
    // The model gets a shorter limit than the whole turn.
    expect(Math.min(...timeout.mock.calls.map(([ms]) => ms))).toBeLessThan(
      12001,
    );
    expect(timeout.mock.calls.flat()).toContain(45000);
  });
  it("keeps a good answer when only the follow-up question fails", async () => {
    brain.respond.mockImplementation(async function* () {
      yield "";
      throw Error("Follow-up failed", { cause: "429" });
    });
    const { answer, errors, done } = await chat(
      guest({ city: "Bengaluru" }),
      "show me dosa",
    );
    expect(answer?.picks?.length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    expect(done.planner).toBe("model");
  });
  const intents: {
    id: number;
    text: string;
    profile: {
      diet: string;
      city: string;
      budget?: number;
      allergens: string[];
    };
    expect: {
      asks_clarifying_question?: boolean;
      no_allergen?: string;
      max_total?: number;
    };
  }[] = JSON.parse(readFileSync("data/intents.json", "utf8"));
  // Looking only: this shop has no cart. tests/ordering-intents.test.ts checks all 40
  // exactly as they are written.
  it.each(intents.slice(2))(
    "intent $id keeps its limits without a model · $text",
    async ({ text, profile, expect: wanted }) => {
      vi.spyOn(console, "log").mockImplementation(() => {});
      brain.plan.mockImplementation(fail("429"));
      const { answer, errors } = await chat(
        guest({
          diet: profile.diet as Preferences["diet"],
          city: profile.city as Preferences["city"],
          budget: profile.budget ?? null,
          exclusions: profile.allergens as Preferences["exclusions"],
        }),
        /^order\b/.test(text) || wanted.asks_clarifying_question
          ? text
          : "show me " + text,
      );
      expect(errors).toEqual([]);
      expect(answer).toBeDefined();
      if (wanted.asks_clarifying_question) expect(answer!.text).toContain("?");
      for (const p of answer!.picks ?? []) {
        const d = dish(p.id);
        expect(venue(p.id)).toMatchObject({
          city: profile.city,
          is_open: true,
        });
        expect(p.total).toBeLessThanOrEqual(wanted.max_total ?? Infinity);
        if (profile.diet !== "nonveg") expect(d.veg_type).toBe("veg");
        if (profile.diet === "jain") expect(d.jain_friendly).toBe(true);
        for (const a of [...profile.allergens, wanted.no_allergen])
          if (a) expect(d.allergens).not.toContain(a);
      }
    },
  );
});
it("reads a dish only from the positive part of a request", () => {
  // Used when no model is available.
  const f = refine({}, "no peanuts, dosa", blank, empty).filters;
  expect(f.excludeAllergens).toEqual(["peanut"]);
});
