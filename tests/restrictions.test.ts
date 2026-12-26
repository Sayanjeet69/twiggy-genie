import { afterAll, describe, expect, it } from "vitest";
import { isFragment } from "../backend/genie/exclusions.js";
import { nextSafety } from "../backend/genie/turn.js";
import type { Safety } from "../backend/commerce/safety.js";
import { nobody, openShop, rows } from "./shop.js";

const brain = {
  plan: async () => ({
    action: "search_dishes" as const,
    dish: "",
    restaurant: "",
    cuisine: "",
  }),
  async *respond() {},
};
const { guest, chat, cart, site, close } = openShop(brain);
afterAll(close);
type Guest = ReturnType<typeof guest>;
const safetyOf = ({ user }: Guest) => user.safety as Safety;
const answer = (
  g: Guest,
  term: string,
  answer: string,
  version = g.user.version,
) =>
  site(g.token, "post", "restrictions").send({
    version,
    term,
    answer,
    ...(answer === "remove" ? { confirmRemoval: true } : {}),
  });
const me = async (g: Guest) => (await site(g.token, "get", "auth/me")).body;
const original = [
  "I feel like having something. That does not have, you know, peanuts in it.",
  "I feel like having chicken",
  "I love peanuts",
];

describe("the reported conversation", () => {
  it("excludes peanut only, and keeps answering", async () => {
    const g = guest();
    for (const message of original) {
      const r = await chat(g.token, message);
      expect(r.errors).toEqual([]);
      expect(r.limits?.blocked).toBe(false);
      expect(r.picks.length).toBeGreaterThan(0);
      for (const p of r.picks) expect(p.allergens).not.toContain("peanut");
      expect(safetyOf(g).unresolved).toEqual([]);
      expect(safetyOf(g).filters.excludeAllergens).toEqual(["peanut"]);
    }
  });
  it("never lets a positive mention drop a saved exclusion", async () => {
    const g = guest({ exclusions: ["peanut"] });
    const r = await chat(g.token, "I love peanuts");
    expect(g.user.exclusions).toEqual(["peanut"]);
    for (const p of r.picks) expect(p.allergens).not.toContain("peanut");
  });
});

describe("asking about an exclusion", () => {
  it("asks one short question, and No clears that term only", async () => {
    const g = guest();
    const r = await chat(g.token, "no sesame or mustard");
    expect(r.text).toBe("Do you need to avoid sesame?");
    expect(r.limits).toMatchObject({
      blocked: true,
      restriction: { pending: ["sesame", "mustard"], confirmed: [] },
    });
    expect((await answer(g, "sesame", "no")).status).toBe(200);
    expect(safetyOf(g).unresolved).toEqual(["mustard"]);
    expect((await answer(g, "mustard", "no")).status).toBe(200);
    expect((await me(g)).limits.blocked).toBe(false);
  });
  it("keeps the exclusion after Yes, with a warning", async () => {
    const g = guest();
    await chat(g.token, "allergic to kiwi and eggs");
    expect((await answer(g, "kiwi", "yes")).status).toBe(200);
    expect(safetyOf(g)).toMatchObject({
      unresolved: [],
      confirmed: ["kiwi"],
      filters: { excludeAllergens: ["egg"] },
    });
    expect((await me(g)).limits).toMatchObject({
      blocked: true,
      restriction: { pending: [], confirmed: ["kiwi"] },
    });
    const again = await chat(g.token, "I'm allergic to kiwi");
    expect(again.text).toMatch(/cannot verify kiwi/);
    expect(safetyOf(g).unresolved).toEqual([]);
    // Neither a kind word nor a new search removes it.
    await chat(g.token, "I love kiwi, show me dosa");
    expect(safetyOf(g).confirmed).toEqual(["kiwi"]);
  });
  it("turns Yes on a catalogue allergen into a real exclusion", async () => {
    const g = guest();
    const r = await chat(g.token, "hmm, what about peanuts?");
    expect(r.text).toBe("Do you need to avoid peanuts?");
    expect(r.limits?.blocked).toBe(true);
    // Until then the safe reading applies.
    const shown = await chat(g.token, "show me a snack");
    for (const p of shown.picks) expect(p.allergens).not.toContain("peanut");
    await answer(g, "peanut", "yes");
    expect(safetyOf(g).filters.excludeAllergens).toEqual(["peanut"]);
    expect((await me(g)).limits.blocked).toBe(false);
  });
  it("rejects stale, foreign and invented answers", async () => {
    const [g, other] = [guest(), guest()];
    await chat(g.token, "no sesame");
    await chat(other.token, "no mustard");
    const old = g.user.version;
    await chat(g.token, "no onion");
    expect((await answer(g, "sesame", "no", old)).status).toBe(409);
    expect((await answer(g, "mustard", "no")).status).toBe(409);
    expect((await answer(g, "sesame", "remove")).status).toBe(409);
    expect((await answer(g, "sesame", "maybe")).status).toBe(400);
    expect(safetyOf(g).unresolved).toEqual(["sesame", "onion"]);
    expect((await answer(g, "sesame", "no")).status).toBe(200);
    // The same click twice changes nothing more.
    const done = g.user.version;
    expect((await answer(g, "sesame", "no")).status).toBe(409);
    expect(g.user.version).toBe(done);
    // The other account is untouched.
    expect(safetyOf(other).unresolved).toEqual(["mustard"]);
    expect(
      (
        await site("z".repeat(43), "post", "restrictions").send({
          version: 0,
          term: "sesame",
          answer: "no",
        })
      ).status,
    ).toBe(401);
  });
  it("does not accept a bare yes or no in chat for an unseen question", async () => {
    const g = guest();
    await chat(g.token, "no sesame");
    for (const said of ["yes", "no", "nahi", "ok"]) {
      await chat(g.token, said);
      expect(safetyOf(g).unresolved).toEqual(["sesame"]);
      expect(safetyOf(g).confirmed ?? []).toEqual([]);
    }
  });
});

describe("while an exclusion is pending or confirmed", () => {
  const dish = [...rows.values()].find(
    (r) => r.venue.city === "Bengaluru" && r.venue.is_open,
  )!.dish.id;
  it.each(["pending", "confirmed"])(
    "browses but adds and orders nothing · %s",
    async (state) => {
      const g = guest();
      await cart(g.token, "post", "/items", {
        dishId: dish,
        quantity: 1,
        version: 0,
      });
      await chat(g.token, "no sesame");
      if (state === "confirmed") await answer(g, "sesame", "yes");
      const r = await chat(g.token, "I feel like having dosa");
      expect(r.picks.length).toBeGreaterThan(0);
      expect(r.limits?.blocked).toBe(true);
      expect(
        (await site(g.token, "get", "discover?city=Bengaluru")).status,
      ).toBe(200);
      const { version } = g.user;
      for (const said of [
        "add the first",
        "add " + dish,
        "checkout",
        "order this",
        "make it 3",
        "swap it for something cheaper",
        "I understand the warning, add it anyway",
      ]) {
        const refused = await chat(g.token, said);
        expect(refused.errors, said).toEqual([]);
        expect(refused.tools, said).not.toContain("add_to_cart");
        expect(refused.tools, said).not.toContain("preview_order");
      }
      const body = { version, dishId: dish, quantity: 1 };
      expect((await cart(g.token, "post", "/items", body)).status).toBe(409);
      expect(
        (await site(g.token, "post", "checkout/preview").send({ version }))
          .status,
      ).toBe(409);
      expect([...g.user.cart.values()]).toEqual([1]);
      expect(safetyOf(g).unresolved.length).toBe(state === "pending" ? 1 : 0);
    },
  );
  it("removes a confirmed restriction once, with confirmation", async () => {
    const g = guest();
    await chat(g.token, "allergic to kiwi and soy");
    await answer(g, "kiwi", "yes");
    const bare = await site(g.token, "post", "restrictions").send({
      version: g.user.version,
      term: "kiwi",
      answer: "remove",
    });
    expect(bare.status).toBe(400);
    expect((await answer(g, "kiwi", "remove")).status).toBe(200);
    expect((await me(g)).limits.blocked).toBe(false);
    // A catalogue allergen is not removed this way.
    expect(safetyOf(g).filters.excludeAllergens).toEqual(["soy"]);
    expect((await answer(g, "soy", "remove")).status).toBe(409);
    const r = await chat(g.token, "dosa");
    expect(r.picks.length).toBeGreaterThan(0);
  });
  it("makes every earlier approval stale, and approves nothing", async () => {
    for (const choice of ["yes", "no"]) {
      const g = guest();
      await chat(g.token, "no sesame");
      const before = g.user.version;
      const r = await answer(g, "sesame", choice);
      expect(g.user.version).toBe(before + 1);
      expect(Object.keys(r.body).sort()).toEqual(["limits", "version"]);
    }
  });
});

describe("repairing sessions", () => {
  const broken = {
    filters: { excludeAllergens: ["peanut"] },
    unresolved: ["have", "you know", "in it", "sesame", "zorblax", "vegan"],
    limitQuestions: [],
    confirmed: ["kiwi"],
  };
  it("removes only what cannot be food, once", async () => {
    const g = guest();
    g.user.safety = structuredClone(broken);
    const first = await me(g);
    expect(safetyOf(g)).toEqual({
      ...broken,
      unresolved: ["sesame", "zorblax", "vegan"],
    });
    // Approvals carry the cart version, so they no longer apply.
    expect(first.version).toBe(1);
    expect((await me(g)).version).toBe(1);
  });
  it("frees a session that held nothing real", async () => {
    const g = guest();
    g.user.safety = { ...broken, unresolved: ["have", "in it"], confirmed: [] };
    const r = await chat(g.token, "I feel like having chicken");
    expect(r.limits?.blocked).toBe(false);
    expect(r.picks.length).toBeGreaterThan(0);
  });
  it.each(["[list too long]", "unverified ingredient", "curry leaves", "kiwi"])(
    "keeps %s",
    (term) => expect(isFragment(term)).toBe(false),
  );
  it("survives a restart", async () => {
    const g = guest();
    await chat(g.token, "no sesame or kiwi");
    await answer(g, "kiwi", "yes");
    const stored = JSON.parse(JSON.stringify(g.user.safety));
    const next = openShop(brain);
    const back = next.guest();
    back.user.safety = stored;
    const { body } = await next.site(back.token, "get", "auth/me");
    next.close();
    expect(body.limits.restriction).toEqual({
      pending: ["sesame"],
      confirmed: ["kiwi"],
    });
  });
});

it("keeps the explicit correction for one term", () => {
  const state: Safety = {
    filters: {},
    unresolved: ["sesame"],
    confirmed: ["kiwi"],
    limitQuestions: [],
  };
  const next = nextSafety(
    state,
    "Correction: I am not allergic to kiwi",
    nobody,
  );
  expect(next.confirmed ?? []).toEqual([]);
  expect(next.unresolved).toEqual(["sesame"]);
});
it("replaces an unnamed allergy once it is named", () => {
  const empty: Safety = { filters: {}, unresolved: [], limitQuestions: [] };
  const vague = nextSafety(empty, "I have a food allergy", nobody);
  expect(vague.unresolved).toHaveLength(1);
  const named = nextSafety(
    vague,
    "it's celery, I'm allergic to celery",
    nobody,
  );
  expect(named.unresolved).toEqual(["celery"]);
});
