import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { namedDish } from "../backend/genie/phrases.js";
import type { Brain } from "../backend/genie/provider.js";
import { requestHindi, understood } from "../frontend/Hindi.js";
import { open, world } from "./browser.js";
import { openShop, rows } from "./shop.js";

// The owner's own sentences, as Chrome's hi-IN dictation writes them.
const spoken: [string, string, string][] = [
  [
    "कुछ हेल्दी खिला दे जिसमें सोया नहीं है",
    "order healthy food without soy",
    "something healthy, without soy",
  ],
  [
    "कुछ हेल्दी खिला दे जिसमें SOY नहीं है",
    "order healthy food without soy",
    "something healthy, without soy",
  ],
  ["कुछ वेज में खिला दे", "order veg food", "something veg"],
  ["कुछ वेज खिला दे", "order veg food", "something veg"],
  ["भैया कुछ वेज खिला दे", "order veg food", "something veg"],
  ["कुछ वेजिटेरियन खिला दे", "order vegetarian food", "something vegetarian"],
  [
    "कुछ नॉन वेजिटेरियन खिला दे जिसमें शेलफिश नहीं है",
    "order nonveg food without shellfish",
    "something non-veg, without shellfish",
  ],
  [
    "भाई यार कुछ तीखा खिला दे बढ़िया नॉन वेज",
    "order spicy nonveg food",
    "something spicy and non-veg",
  ],
  [
    "कुछ वेज चाहिए जिसमें मूंगफली ना हो",
    "order veg food without peanut",
    "something veg, without peanut",
  ],
  [
    "कुछ वेज चाहिए जिसमें मूंगफली न हो",
    "order veg food without peanut",
    "something veg, without peanut",
  ],
  ["कुछ और दिखाओ", "show something else", "show something else"],
];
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
const { guest, chat, close, shop } = openShop(brain);
afterAll(close);

describe("Hindi mode", () => {
  it.each(spoken)("understands “%s”", (hindi, english, plain) => {
    expect(requestHindi(hindi)).toBe(english);
    expect(understood(english)).toBe(plain);
  });
  it.each(spoken.slice(0, -1))("obeys “%s”", async (_, english) => {
    const { token } = guest({ city: "Delhi" });
    const { picks, limits } = await chat(token, english);
    expect(picks.length).toBeGreaterThan(0);
    const [, avoid] = english.split(" without ");
    if (avoid) expect(limits?.excludeAllergens).toEqual([avoid]);
    for (const { id } of picks) {
      const { dish, venue } = rows.get(id)!;
      if (avoid) expect(dish.allergens).not.toContain(avoid);
      if (/healthy/.test(english)) expect(venue.cuisine).toMatch(/healthy/i);
      if (/\bveg/.test(english)) expect(dish.veg_type).toBe("veg");
      if (/nonveg/.test(english)) expect(dish.veg_type).toBe("nonveg");
      if (/spicy/.test(english))
        expect(dish.spice_level).toBeGreaterThanOrEqual(4);
    }
  });
  it.each(
    Object.entries({
      मूंगफली: "peanut",
      दूध: "dairy",
      अंडा: "egg",
      सोया: "soy",
      ग्लूटेन: "gluten",
      काजू: "tree nuts",
      शेलफिश: "shellfish",
      "मूंगफली और दूध": "peanut and dairy",
    }),
  )("excludes %s in every form of jisme", (hindi, english) => {
    for (const no of ["नहीं है", "नहीं हो", "ना हो", "न हो"])
      expect(requestHindi(`कुछ खिला दे जिसमें ${hindi} ${no}`), no).toBe(
        "order something without " + english,
      );
    for (const yes of ["हो", "है", ""])
      expect(
        requestHindi(`कुछ खिला दे जिसमें ${hindi} ${yes}`.trim()),
        yes,
      ).toBeUndefined();
  });
  it.each([
    "कुछ वेज खिला दे जिसमें अजवाइन नहीं है",
    "कुछ वेज खिला दे जिसमें मूंगफली और अजवाइन नहीं है",
    "कुछ अजवाइन वेज खिला दे",
    "जिसमें नहीं है",
    "कुछ वेज खिला दे जिसमें",
    "बढ़िया",
    "यार",
    "यार को वेज खिला दे",
  ])("still refuses “%s”", (text) =>
    expect(requestHindi(text)).toBeUndefined(),
  );
  it("shows what Genie understood before anything is sent", async () => {
    const ui = await open();
    await ui.click("Hindi");
    await ui.type("कुछ हेल्दी खिला दे जिसमें सोया नहीं है");
    await ui.see(() =>
      ui.text().includes("Genie understood: something healthy, without soy"),
    );
    expect(ui.sent("chat")).toEqual([]);
    await ui.type("कुछ अजवाइन");
    await ui.see(() => !ui.text().includes("Genie understood"));
  });
  it("writes its own words in Latin letters only", async () => {
    const script = /[\u0900-\u097f]/;
    const ui = await open();
    await ui.click("Hindi");
    expect(ui.text()).not.toMatch(script);
    for (const e of ui.document.querySelectorAll("[title],[aria-label]"))
      expect(
        (e.getAttribute("title") ?? "") + e.getAttribute("aria-label"),
      ).not.toMatch(script);
    await ui.click("Dictate");
    ui.mics.at(-1)!.onerror({ error: "not-allowed" });
    await ui.see(() => /Microphone access denied/.test(ui.text()));
    expect(ui.text()).not.toMatch(script);
    await ui.say("हाँ");
    await ui.see(() => /No order was placed/.test(ui.text()));
    expect(ui.text()).not.toMatch(script);
    // The word that stopped it is the user's own, so it stays as it is.
    await ui.say("डोसा अजवाइन");
    await ui.see(() => /did not understand/.test(ui.text()));
    expect([...new Set(ui.text().match(/[\u0900-\u097f]+/g))]).toEqual([
      "अजवाइन",
    ]);
  });
});

const pending = (user: { safety: unknown }) =>
  (user.safety as { unresolved?: string[] }).unresolved;
const answer = (
  token: string,
  user: { version: number },
  term: string,
  said: string,
) =>
  shop.execute(token, {
    action: "restriction",
    version: user.version,
    term,
    answer: said,
  });

describe("English mode that mishears Hinglish", () => {
  it.each([
    ["kuch wage khiladi", "veg", "kuch veg khila de"],
    ["something wage please", "veg", "something veg please"],
    ["kuch non wage khila de", "non-veg", "kuch non veg khila de"],
    ["kuch haldi khiladi", "healthy", "kuch healthy khila de"],
  ])(
    "asks about “%s” and changes nothing yet",
    async (said, meant, message) => {
      const { token, user } = guest({ city: "Delhi" });
      const r = await chat(token, said);
      expect(r.text).toBe(`Did you mean ${meant}?`);
      expect(r.guess).toEqual({ meant, message });
      expect(r.picks).toEqual([]);
      expect(r.limits?.diet).toBeUndefined();
      // Nobody has to answer. The next message works as always.
      const next = await chat(token, "show me dal makhani");
      expect(next.picks.length).toBeGreaterThan(0);
      expect(next.limits).toMatchObject({ blocked: false });
      const yes = await chat(guest({ city: "Delhi" }).token, message);
      expect(yes.picks.length).toBeGreaterThan(0);
      for (const { id } of yes.picks) {
        const { dish, venue } = rows.get(id)!;
        if (meant === "veg") expect(dish.veg_type).toBe("veg");
        if (meant === "non-veg") expect(dish.veg_type).toBe("nonveg");
        if (meant === "healthy") expect(venue.cuisine).toMatch(/healthy/i);
      }
      expect(user.cart.size).toBe(0);
    },
  );
  it.each([
    "I am allergic to haldi",
    "kuch khila de bina haldi",
    "what is the minimum wage",
  ])("does not guess in “%s”", async (said) => {
    const { token } = guest({ city: "Delhi" });
    const r = await chat(token, said);
    expect(r.guess).toBeUndefined();
    if (/haldi/.test(said)) expect(r.limits?.blocked).toBe(true);
  });
  it.each([
    ["shells", "shellfish"],
    ["soye", "soy"],
  ])("asks whether “%s” is %s", async (word, meant) => {
    const { token, user } = guest({ city: "Delhi" });
    const r = await chat(token, `something non vegetarian without ${word}`);
    expect(r.text).toBe(`Did you mean ${meant}?`);
    expect(r.resume).toBe(true);
    expect(pending(user)).toEqual([word]);
    await answer(token, user, word, "yes");
    expect(user.safety).toMatchObject({
      unresolved: [],
      filters: { diet: "nonveg", excludeAllergens: [meant] },
    });
    // The rest of the sentence follows, and nothing stays locked.
    const rest = await chat(token, "show the dishes");
    expect(rest.limits).toMatchObject({ blocked: false, diet: "nonveg" });
    expect(rest.picks.length).toBeGreaterThan(0);
    for (const { id } of rest.picks) {
      expect(rows.get(id)!.dish.veg_type).toBe("nonveg");
      expect(rows.get(id)!.dish.allergens).not.toContain(meant);
    }
  });
  it("never drops the restriction when the guess is wrong", async () => {
    const { token, user } = guest({ city: "Delhi" });
    await chat(token, "something non vegetarian without shells");
    await answer(token, user, "shells", "no");
    expect(pending(user)).toEqual(["“shells”"]);
    const r = await chat(token, "order a rogan josh");
    expect(r.text).toContain("Do you need to avoid “shells”?");
    expect(user.cart.size).toBe(0);
  });
  it("leaves out the guess while it is open", async () => {
    const { token } = guest({ city: "Mumbai" });
    await chat(token, "something without shells");
    const { picks } = await chat(token, "show me prawn curry");
    for (const p of picks) expect(p.allergens).not.toContain("shellfish");
  });
  it.each(["yes", "no"])(
    "applies the rest after “%s” to an unknown ingredient",
    async (said) => {
      const { token, user } = guest({ city: "Delhi" });
      const r = await chat(token, "something non vegetarian without kiwi");
      expect(r.resume).toBe(true);
      await answer(token, user, "kiwi", said);
      const rest = await chat(token, "show the dishes");
      expect(rest.picks.length).toBeGreaterThan(0);
      for (const { id } of rest.picks)
        expect(rows.get(id)!.dish.veg_type).toBe("nonveg");
      expect(rest.limits?.blocked).toBe(said === "yes");
    },
  );
  it("asks both questions of one sentence, one at a time", async () => {
    const { token, user } = guest({ city: "Delhi" });
    const r = await chat(token, "kuch wage khiladi jisme shells nahi hai");
    expect(r.text).toBe("Did you mean shellfish?");
    expect(r.guess).toBeUndefined();
    await answer(token, user, "shells", "yes");
    const next = await chat(token, "show the dishes");
    expect(next.text).toBe("Did you mean veg?");
    const done = await chat(token, next.guess!.message);
    expect(done.limits).toMatchObject({
      blocked: false,
      diet: "veg",
      excludeAllergens: ["shellfish"],
    });
    expect(done.picks.length).toBeGreaterThan(0);
  });
  it("needs no rest for a bare allergy", async () => {
    const { token } = guest({ city: "Delhi" });
    expect((await chat(token, "no kiwi")).resume).toBeUndefined();
  });
});

describe("the question on screen", () => {
  const reply = (event: object) =>
    new Response(
      [
        { type: "answer", text: "", limits: {}, ...event },
        { type: "done", planner: "rules" },
      ]
        .map((e) => JSON.stringify(e))
        .join("\n") + "\n",
    );
  it.each(["tap", "type", "dictate"])("takes a yes by %s", async (way) => {
    const w = world();
    const guess = { meant: "veg", message: "kuch veg khila de" };
    w.on["POST chat"] = () =>
      reply(
        w.calls.filter((c) => c.path === "chat").length === 1
          ? { text: "Did you mean veg?", guess }
          : { text: "Here are 3 picks." },
      );
    const ui = await open(w);
    await ui.say("kuch wage khiladi");
    await ui.see(() => ui.button("Yes"));
    if (way === "tap") await ui.click("Yes");
    else if (way === "type") await ui.say("yes");
    else {
      await ui.click("Dictate");
      const mic = ui.mics.at(-1)!;
      mic.onresult({ results: [{ isFinal: true, 0: { transcript: "yes" } }] });
      await ui.click("Stop recording");
      mic.onend();
      await ui.see(() => ui.box().value === "yes");
      await ui.say("");
    }
    await ui.see(() => ui.sent("chat").length === 2);
    expect(JSON.parse(ui.sent("chat")[1].body).message).toBe(guess.message);
    expect(ui.sent("checkout/confirm")).toEqual([]);
    expect(ui.sent("orders")).toEqual([]);
  });
  it("sends nothing after a no", async () => {
    const w = world();
    w.on["POST chat"] = () =>
      reply({
        text: "Did you mean veg?",
        guess: { meant: "veg", message: "kuch veg khila de" },
      });
    const ui = await open(w);
    await ui.say("kuch wage khiladi");
    await ui.click("No");
    await ui.see(() => !ui.button("Yes"));
    expect(ui.sent("chat")).toHaveLength(1);
  });
  it("runs the rest of the sentence after the allergy question", async () => {
    const w = world();
    const message = "something non vegetarian without shells";
    w.on["POST chat"] = () => {
      const first = w.calls.filter((c) => c.path === "chat").length === 1;
      w.profile.version++;
      w.profile.limits = first
        ? { blocked: true, restriction: { pending: ["shells"], confirmed: [] } }
        : {};
      return reply(
        first
          ? {
              text: "Did you mean shellfish?",
              resume: true,
              limits: w.profile.limits,
            }
          : { text: "Here are 3 picks." },
      );
    };
    w.on["POST restrictions"] = () => {
      w.profile.version++;
      w.profile.limits = { excludeAllergens: ["shellfish"] };
      return { version: w.profile.version, limits: w.profile.limits };
    };
    const ui = await open(w);
    await ui.say(message);
    await ui.see(() => /Did you mean shellfish\?/.test(ui.text()));
    await ui.click("Yes");
    await ui.see(() => ui.sent("chat").length === 2);
    expect(JSON.parse(ui.sent("restrictions")[0].body)).toMatchObject({
      term: "shells",
      answer: "yes",
    });
    expect(JSON.parse(ui.sent("chat")[1].body).message).toBe("show the dishes");
    await ui.see(() => /leave out shellfish/.test(ui.text()));
  });
  it("offers Hindi mode when it hears Hindi", async () => {
    const ui = await open();
    await ui.click("Dictate");
    const mic = ui.mics.at(-1)!;
    mic.onresult({
      results: [{ isFinal: true, 0: { transcript: "kuch wage khiladi" } }],
    });
    await ui.click("Stop recording");
    mic.onend();
    await ui.see(() => /Speaking Hindi\?/.test(ui.text()));
    await ui.click("Switch to Hindi mode");
    await ui.see(() => !/Speaking Hindi\?/.test(ui.text()));
    expect(ui.window.localStorage.getItem("twiggy.voice")).toBe("hi");
    await ui.type("spicy dosa in Pune");
    expect(ui.text()).not.toMatch(/Speaking Hindi\?/);
  });
});
