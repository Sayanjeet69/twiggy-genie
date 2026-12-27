import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { namedDish } from "../backend/genie/phrases.js";
import type { Brain } from "../backend/genie/provider.js";
import {
  avoiding,
  latin,
  partly,
  requestHindi,
  understood,
} from "../frontend/Hindi.js";
import { open } from "./browser.js";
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

// The owner's sentences, as Chrome's hi-IN dictation writes them.
const spoken: [string, string][] = [
  ["कुछ बढ़िया खिला दे भाई नॉन वेज में", "order nonveg food"],
  [
    "ऐसा कुछ खिला दे, भाई। बढ़िया जिसमें। मूंगफली ना हो।",
    "order something without peanut",
  ],
  [
    "ऐसा कुछ खिला दे, भाई. बढ़िया जिसमें. मूंगफली ना हो.",
    "order something without peanut",
  ],
  ["ऐसा कुछ खिला दे भाई बढ़िया जिसमें मूंगफली नाव", "order something without peanut"],
  ["वेज में कुछ तीखा दिखाओ यार", "show veg spicy food"],
  [
    "भाई मुंबई में कुछ अच्छा खिला दे 300 के अंदर",
    "order something nice in Mumbai under 300",
  ],
  ["कुछ वेज खिला दे ना भाई", "order veg food"],
  ["ज़रा डोसा दिखाओ प्लीज़", "show dosa"],
];

describe("Hindi in any order", () => {
  it.each(spoken)("understands “%s”", (hindi, english) =>
    expect(requestHindi(hindi)).toBe(english),
  );
  it.each(spoken)("obeys “%s”", async (_, english) => {
    const { token } = guest({ city: "Mumbai" });
    const { picks } = await chat(token, english);
    expect(picks.length).toBeGreaterThan(0);
    for (const { id, total } of picks) {
      const { dish } = rows.get(id)!;
      if (/without peanut/.test(english))
        expect(dish.allergens).not.toContain("peanut");
      if (/nonveg/.test(english)) expect(dish.veg_type).toBe("nonveg");
      if (/\bveg\b/.test(english)) expect(dish.veg_type).toBe("veg");
      if (/300/.test(english)) expect(total).toBeLessThanOrEqual(300);
    }
  });
  it.each([
    "जिसमें मूंगफली हो",
    "कुछ खिला दे भाई जिसमें मूंगफली हो",
    "मूंगफली नाव",
    "डोसा नाव",
    "बिना मूंगफली नाव डोसा",
    "नाव में डोसा",
    // "Two, brother, dosa" can be a number or "give".
    "दो भाई डोसा",
    "डोसा अच्छा नहीं",
    "तीखा अच्छा ना हो",
    "ऐसा ना हो",
    "ना भाई डोसा",
  ])("still refuses “%s”", (text) =>
    expect(requestHindi(text)).toBeUndefined(),
  );

  const diets = {
    वेज: "veg",
    शाकाहारी: "vegetarian",
    जैन: "jain",
    "नॉन वेज": "nonveg",
    एग: "egg",
    एगेटेरियन: "eggetarian",
  };
  const allergens = {
    मूंगफली: "peanut",
    दूध: "dairy",
    अंडा: "egg",
    सोया: "soy",
    ग्लूटेन: "gluten",
    काजू: "tree nuts",
    शेलफिश: "shellfish",
  };
  const verbs = {
    "खिला दे": "order",
    "खिला दो": "order",
    दिखाओ: "show",
    "दिखा दो": "show",
    चाहिए: "order",
  };
  const fillers = "ऐसा ऐसे भाई भैया यार बढ़िया अच्छा ज़रा प्लीज़ please".split(" ");
  const orders = <T>(parts: T[]): T[][] =>
    parts.length < 2
      ? [parts]
      : parts.flatMap((p, i) =>
          orders(parts.filter((_, j) => j !== i)).map((rest) => [p, ...rest]),
        );
  /** Every diet and allergen, in each order, with a filler at a moving place. */
  function* mixed(endings: string[]) {
    let n = 0;
    for (const [diet, meant] of Object.entries(diets))
      for (const [label, allergen] of Object.entries(allergens))
        for (const no of endings)
          for (const parts of orders([0, 1, 2, 3])) {
            const [verb, action] = Object.entries(verbs)[n % 5];
            const words = parts
              .map(
                (p) =>
                  [diet + " में", "कुछ", verb, `जिसमें ${label} ${no}`.trim()][p],
              )
              .join(n % 3 ? " " : ", ")
              .split(" ");
            // Between any two words, inside the exclusion too.
            words.splice(n % (words.length + 1), 0, fillers[n % 10]);
            words.splice(
              (n * 7) % (words.length + 1),
              0,
              fillers[(n * 3) % 10],
            );
            n++;
            yield { text: words.join(" "), action, meant, allergen };
          }
  }
  it("reads every diet and allergen in every order without a wrong meaning", () => {
    const wrong: string[] = [];
    let count = 0;
    for (const { text, action, meant, allergen } of mixed([
      "ना हो",
      "न हो",
      "नहीं है",
      "नहीं होना चाहिए",
      "नाव",
    ])) {
      count++;
      const said = requestHindi(text);
      if (said !== `${action} ${meant} food without ${allergen}`)
        wrong.push(text + " → " + said);
    }
    expect(count).toBe(6 * 7 * 5 * 24);
    expect(wrong).toEqual([]);
  });
  it("never turns the presence of an allergen into anything else", () => {
    for (const { text } of mixed(["हो", "है", ""]))
      expect(requestHindi(text), text).toBeUndefined();
  });
  it("never loses a negative that belongs to something else", () => {
    for (const filler of fillers)
      for (const text of [
        `डोसा ${filler} मत दिखाओ`,
        `तीखा ${filler} नहीं चाहिए`,
        `कुछ वेज खिला दे ${filler} मूंगफली`,
        `बिना ${filler} प्याज के डोसा`,
        `डोसा ${filler} नहीं`,
      ])
        expect(requestHindi(text), text).toBeUndefined();
  });
});

describe("a word that Genie does not know", () => {
  it.each([
    ["अजवाइन", "ajwain"],
    ["तिल", "til"],
    ["सरसों", "sarson"],
    ["कीवी", "kivi"],
    ["extra", "extra"],
  ])("writes %s as %s", (word, letters) => expect(latin(word)).toBe(letters));
  it.each([
    ["कुछ वेज खिला दे करारा", ["करारा"], "order veg food"],
    ["कुछ करारा वेज खिला दे मुंबई में", ["करारा"], "order veg food in Mumbai"],
    ["बिना मूंगफली के दो डोसा अजवाइन", ["अजवाइन"], "2 dosa without peanut"],
    ["दो अजवाइन डोसा", ["अजवाइन"], "2 dosa"],
    [
      "करारा कुछ वेज खिला दे जिसमें मूंगफली ना हो",
      ["करारा"],
      "order veg food without peanut",
    ],
  ])("can continue without it in “%s”", (text, words, english) =>
    expect(partly(text)).toEqual({ words, english, clear: true }),
  );
  it.each([
    ["कुछ वेज खिला दे जिसमें अजवाइन नहीं है", "order veg food"],
    [
      "कुछ वेज खिला दे जिसमें मूंगफली और अजवाइन नहीं है",
      "order veg food without peanut",
    ],
    ["दूध और अजवाइन से एलर्जी है", "I am allergic to dairy"],
    ["बिना अजवाइन के दो डोसा", "2 dosa"],
    ["अजवाइन मूंगफली नहीं, डोसा दिखाओ", "show dosa without peanut"],
    ["बिना मूंगफली के अजवाइन डोसा", "dosa without peanut"],
    ["डोसा दिखाओ मूंगफली अजवाइन", undefined],
    ["डोसा नाव", "dosa"],
    ["डोसा दिखाओ no", "show dosa"],
    ["डोसा दिखाओ एलर्जिक", "show dosa"],
    ["अजवाइन", undefined],
  ])("does not offer to continue in “%s”", (text, english) => {
    const part = partly(text);
    expect(part?.clear).toBe(false);
    expect(part?.english).toBe(english);
  });
  it.each(["डोसा मत दिखाओ", "डोसा दिखाओ", "हाँ", "dosa", "जिसमें मूंगफली हो"])(
    "has nothing to ask about “%s”",
    (text) => expect(partly(text)).toBeUndefined(),
  );
  it("only shows dishes when the word is skipped", async () => {
    for (const text of [
      "डोसा दो करारा",
      "दो करारा डोसा",
      "कुछ वेज खिला दे करारा",
      "डोसा खाने का मन है करारा",
    ]) {
      const message = avoiding(partly(text)!, []);
      expect(message).toMatch(/^show /);
      const { token, user } = guest({ city: "Mumbai" });
      const r = await chat(token, message);
      expect(r.picks.length, message).toBeGreaterThan(0);
      expect(r.quote).toBeUndefined();
      expect(user.cart.size).toBe(0);
    }
    expect(partly("कार्ट में डोसा डालो करारा")?.clear).toBe(false);
  });
  it("leaves out the allergen that the user names", async () => {
    const part = partly("कुछ वेज खिला दे जिसमें सिंगदाना नहीं है")!;
    const message = avoiding(part, ["peanut"]);
    expect(message).toBe("show veg food without peanut");
    const { token, user } = guest({ city: "Mumbai" });
    const r = await chat(token, message);
    expect(r.limits?.excludeAllergens).toEqual(["peanut"]);
    expect(user.cart.size).toBe(0);
  });
  it.each(["अजवाइन", "तिल", "सरसों", "कीवी", "प्याज", "को", "नमक", "करारा"])(
    "stops when the catalogue cannot check %s",
    async (word) => {
      for (const text of [
        `कुछ वेज खिला दे जिसमें ${word} नहीं है`,
        `कुछ वेज खिला दे जिसमें मूंगफली और ${word} नहीं है`,
      ]) {
        const part = partly(text)!;
        const { token, user } = guest({ city: "Mumbai" });
        const r = await chat(token, avoiding(part, [], [word]));
        expect(r.limits?.blocked, r.text).toBe(true);
        expect(r.picks).toEqual([]);
        expect(user.cart.size).toBe(0);
      }
    },
  );
});

describe("the question about that word", () => {
  const said = "कुछ वेज खिला दे करारा";
  const message = (ui: Awaited<ReturnType<typeof open>>) =>
    JSON.parse(ui.sent("chat")[0].body).message;
  it("shows what was understood and continues with dishes only", async () => {
    const ui = await open();
    await ui.say(said);
    await ui.see(() =>
      ui.text().includes("Is this something you need to avoid?"),
    );
    expect(ui.text()).toContain("Genie understood: something veg");
    expect(ui.text()).toContain("“karara”");
    expect(ui.sent("chat")).toEqual([]);
    await ui.click("No, continue");
    await ui.see(() => ui.sent("chat").length === 1);
    expect(message(ui)).toBe("show veg food");
    expect(ui.sent("orders")).toEqual([]);
    expect(ui.sent("checkout/confirm")).toEqual([]);
  });
  it("lists the allergens after a yes", async () => {
    const ui = await open();
    await ui.say(said);
    await ui.see(() => ui.button("No, continue"));
    await ui.click("Yes");
    for (const label of [
      "Peanut",
      "Tree nuts",
      "Egg",
      "Dairy",
      "Soy",
      "Gluten",
      "Shellfish",
    ])
      expect(ui.button(label), label).toBeTruthy();
    expect(ui.button("No, continue")).toBeUndefined();
    await ui.click("Peanut");
    await ui.see(() => ui.sent("chat").length === 1);
    expect(message(ui)).toBe("show veg food without peanut");
  });
  it("keeps the strict path when no allergen fits", async () => {
    const ui = await open();
    await ui.say("कुछ वेज खिला दे जिसमें अजवाइन नहीं है");
    await ui.see(() =>
      ui.text().includes("Is this something you need to avoid?"),
    );
    expect(ui.button("No, continue")).toBeUndefined();
    await ui.click("Yes");
    await ui.click("None of these");
    await ui.see(() => ui.sent("chat").length === 1);
    expect(message(ui)).toBe("show veg food without ajwain_");
  });
  it("asks about each unknown word, and goes away with the draft", async () => {
    const ui = await open();
    await ui.say("करारा डोसा दिखाओ नमकीन");
    await ui.see(() => ui.text().includes("“karara”"));
    await ui.click("No, continue");
    await ui.see(() => ui.text().includes("“namkin”"));
    expect(ui.sent("chat")).toEqual([]);
    await ui.type("डोसा दिखाओ");
    await ui.see(() => !ui.button("No, continue"));
    expect(ui.sent("chat")).toEqual([]);
  });
});
it("says something general in plain words", () =>
  expect(understood("order something without peanut")).toBe(
    "something, without peanut",
  ));
