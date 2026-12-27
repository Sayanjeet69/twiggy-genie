import { describe, expect, it } from "vitest";
import { affirmative } from "../frontend/Checkout.js";
import {
  dishNames,
  hindiName,
  hindiSpeech,
  menuWords,
  requestHindi,
} from "../frontend/Hindi.js";
import { weatherRequest } from "../backend/genie/weather.js";
import { namedDish } from "../backend/genie/phrases.js";
import { open, world } from "./browser.js";
import { openShop, rows, source } from "./shop.js";

const catalogue = [...new Set([...rows.values()].map((r) => r.dish.name))];
const plain = (name: string) => name.replace(/\s*\(.*$/, "").toLowerCase();
const names = [...new Set(catalogue.map(plain))];
const refusal = (text: string) => {
  let word = "";
  const draft = requestHindi(text, (w) => (word = w));
  return { draft, word };
};
const shop = () =>
  openShop({
    async plan(input) {
      return {
        action: "search_dishes",
        dish: namedDish(JSON.parse(input).message),
        restaurant: "",
        cuisine: "",
      };
    },
    async *respond() {},
  });

describe("दो is a number before its dish and a verb at the end", () => {
  it.each([
    ["डोसा दो", "order dosa"],
    ["दो डोसा", "2 dosa"],
    ["दो डोसा दो", "order 2 dosa"],
    ["डोसा दो दो", "order 2 dosa"],
    ["मुझे मसाला डोसा दो", "order masala dosa"],
    ["मुझे दो मसाला डोसा दो", "order 2 masala dosa"],
    ["बिना मूंगफली के डोसा दो", "order dosa without peanut"],
    ["डोसा दो बिना मूंगफली के", "order dosa without peanut"],
    ["दिल्ली में डोसा दो", "order dosa in Delhi"],
    ["दो सौ रुपये के अंदर डोसा दो", "order dosa under 200"],
    ["दो कर दो", "make it 2"],
    ["भाई एक डोसा दे दो", "order 1 dosa"],
    ["दो प्लेट इडली चाहिए", "order 2 idli"],
    ["दो लोगों के लिए चिकन बिरयानी", "chicken biryani for 2"],
    ["चिकन बिरयानी दो लोगों के लिए", "chicken biryani for 2"],
  ])("%s", (hindi, english) => expect(requestHindi(hindi)).toBe(english));
  it.each([
    "दो",
    "डोसा दो इडली",
    "दो दो डोसा",
    "डोसा दो दो दो",
    "दो डोसा दो दो",
  ])("refuses the unclear “%s”", (text) =>
    expect(requestHindi(text)).toBeUndefined(),
  );
  it("stores one dosa for डोसा दो and two for दो डोसा", async () => {
    const app = shop();
    try {
      for (const [text, count] of [
        ["मसाला डोसा दो", 1],
        ["दो मसाला डोसा दो", 2],
      ] as const) {
        const { token, user } = app.guest({ city: "Mumbai" });
        await app.chat(token, requestHindi(text)!);
        expect([...user.cart.values()], text).toEqual([count]);
      }
    } finally {
      app.close();
    }
  });
});
describe("a sentence that can mean two things", () => {
  it.each([
    // "No peanuts, two dosas" needs its comma. Without it: "don't give peanuts".
    ["मूंगफली नहीं, दो डोसा", "2 dosa without peanut"],
    ["मूंगफली नहीं दो डोसा", undefined],
    ["मूंगफली ना दो डोसा", undefined],
    ["मूंगफली मत दो डोसा", undefined],
    ["मूंगफली ना, डोसा दो", "order dosa without peanut"],
    ["दो खाना", undefined],
    ["दो चिकन", undefined],
    ["दो लोगों के लिए दो डोसा", undefined],
    ["डोसा दो चाहिए", "order 2 dosa"],
    ["डोसा नहीं दो", undefined],
    ["डोसा दो नहीं", undefined],
    ["दो नहीं एक डोसा", undefined],
    ["भाई को डोसा दो", undefined],
    ["दो बजे डोसा", undefined],
    ["दाल मखनी दो सौ रुपये तक", "dal makhani under 200"],
    ["मैं शाकाहारी हूँ डोसा दो", "order vegetarian dosa"],
    ["मैं शाकाहारी हूँ, चिकन बिरयानी दो", undefined],
    ["मैं जैन हूँ मूंगफली नहीं", "I am jain, without peanut"],
    ["क्या डोसा दो", undefined],
    ["डोसा नहीं मिलेगा", undefined],
    ["पहला वाला मत जोड़ो", undefined],
    ["डोसा चाहिए ना", undefined],
  ])("%s", (hindi, english) => expect(requestHindi(hindi)).toBe(english));
});
describe("everyday sentences", () => {
  it.each([
    ["मैं शाकाहारी हूँ", "I am vegetarian"],
    ["मैं शाकाहारी हूं", "I am vegetarian"],
    ["मैं जैन हूँ", "I am jain"],
    ["आज कुछ तीखा खाना है", "order spicy food"],
    ["पहला वाला जोड़ो", "add the first one"],
    ["दूसरा वाला जोड़ो", "add the second one"],
    ["तीसरा वाला जोड़ो", "add the third one"],
    ["पहला जोड़ो", "add the first one"],
  ])("%s", (hindi, english) => expect(requestHindi(hindi)).toBe(english));
  it.each([
    ["चिकन बिरयानी मिलेगी?", "show chicken biryani"],
    ["क्या मसाला डोसा मिलेगा", "show masala dosa"],
    ["क्या मसाला डोसा मिलेगा?", "show masala dosa"],
    ["दिल्ली में पाव भाजी मिलेगी?", "show pav bhaji in Delhi"],
  ])("only shows for %s", async (hindi, english) => {
    expect(requestHindi(hindi)).toBe(english);
    const app = shop();
    try {
      const { token, user } = app.guest({ city: null });
      const { quote } = await app.chat(token, english + " in Mumbai");
      expect(user.cart.size).toBe(0);
      expect(quote).toBeUndefined();
    } finally {
      app.close();
    }
  });
  it.each(["मैं शाकाहारी", "मैं जैन नहीं हूँ", "मैं डोसा हूँ", "मैं भूखा हूँ"])(
    "refuses “%s”",
    (text) => expect(requestHindi(text)).toBeUndefined(),
  );
  it("a diet in Hindi limits the food like the same words in English", async () => {
    const app = shop();
    try {
      for (const [hindi, diet] of [
        ["मैं शाकाहारी हूँ", "veg"],
        ["मैं जैन हूँ", "jain"],
      ]) {
        const { token } = app.guest({ city: "Mumbai" });
        const { limits } = await app.chat(token, requestHindi(hindi)!);
        expect(limits?.diet, hindi).toBe(diet);
      }
    } finally {
      app.close();
    }
  });
});
describe("ना", () => {
  it.each([
    ["डोसा दिखाओ ना", "show dosa"],
    ["एक डोसा दे दो ना", "order 1 dosa"],
    ["डोसा दो ना", "order dosa"],
  ])("is polite at the end of “%s”", (hindi, english) =>
    expect(requestHindi(hindi)).toBe(english),
  );
  it.each([
    "पनीर ना",
    "डोसा ना",
    "ना डोसा दो",
    "बिना मूंगफली के डोसा दो ना",
    "डोसा दो मूंगफली ना दो ना",
    "डोसा मत दो ना",
    "अंडा ना",
    "दूध दो ना",
    "डोसा दो नहीं ना",
    "एग बिरयानी दो ना",
  ])("is never taken as polite in “%s”", (text) => {
    const draft = requestHindi(text);
    // Either refused, or still the exclusion that it was before.
    if (draft !== undefined) expect(draft).toMatch(/^without /);
  });
});
describe("dish names", () => {
  it("cover every dish of the catalogue with exactly its own name", () => {
    const covered = Object.entries(dishNames);
    for (const name of names)
      expect(
        covered.some(([, english]) => english === name),
        name,
      ).toBe(true);
    for (const [hindi, english] of covered)
      expect(requestHindi(hindi + " दिखाओ"), hindi).toBe("show " + english);
  });
  it("give no two dishes the same word, generated plurals included", () => {
    const seen = new Map<string, string>();
    for (const [word, dish] of menuWords()) {
      expect(seen.get(word) ?? dish, word).toBe(dish);
      seen.set(word, dish);
      expect(requestHindi(word + " दिखाओ"), word).toBe("show " + dish);
    }
    expect(seen.size).toBeGreaterThan(names.length);
  });
  it("name real dishes or a type of dish", () => {
    // Words for food that this catalogue does not sell still search, and find none.
    const general =
      /^(?:samosa|pizza|chai|food|something|dessert|roti|burger|rajma chawal|anything|something nice)$/;
    for (const [word, dish] of menuWords())
      if (!general.test(dish))
        expect(
          names.some((n) => (" " + n + " ").includes(" " + dish + " ")),
          word + " → " + dish,
        ).toBe(true);
  });
  it.each(catalogue)("%s has a Hindi name that leads back to it", (name) => {
    const hindi = hindiName(name)!;
    expect(hindi).toMatch(/^[\u0900-\u097f ]+$/);
    expect(requestHindi(hindi + " दिखाओ")).toBe("show " + name.toLowerCase());
  });
});
describe("words with two meanings", () => {
  it.each([
    // Chinese food, or sugar.
    ["चीनी खाना दिखाओ", "show chinese food"],
    ["चीनी दिखाओ", undefined],
    ["चीनी चाहिए", undefined],
    ["डोसा बिना चीनी के", undefined],
    ["चीनी नहीं", undefined],
    ["चीनी कम", undefined],
    // Soy, or slept.
    ["सोया नहीं", undefined],
    ["सोया", undefined],
    ["सोया नहीं चाहिए", "without soy"],
    ["बिना सोया के डोसा", "dosa without soy"],
    ["सोया से एलर्जी है", "I am allergic to soy"],
    // An ingredient to avoid, or a dish.
    ["अंडा बिरयानी चाहिए", "order egg biryani"],
    ["अंडा चाहिए", undefined],
    ["अंडा नहीं", "without egg"],
    // Do not, or opinion.
    ["मेरा मत है डोसा", undefined],
    ["डोसा मत दो", undefined],
    ["मूंगफली मत दो", "without peanut"],
    ["मूंगफली ना दो", "without peanut"],
  ])("%s", (hindi, english) => expect(requestHindi(hindi)).toBe(english));
});
describe("an unknown word", () => {
  const ordinary = [
    "मसाला डोसा दिखाओ",
    "दो डोसा दो",
    "मैं शाकाहारी हूँ",
    "चिकन बिरयानी दो लोगों के लिए",
    "बिना मूंगफली के डोसा दो",
    "क्या मसाला डोसा मिलेगा",
    "डोसा दिखाओ ना",
    "मुझे दूध से एलर्जी है",
  ];
  it("refuses the whole message and is named, wherever it stands", () => {
    for (const text of ordinary) {
      expect(requestHindi(text), text).toBeDefined();
      const words = text.split(" ");
      for (let i = 0; i <= words.length; i++) {
        const said = [...words.slice(0, i), "अजवाइन", ...words.slice(i)];
        const { draft, word } = refusal(said.join(" "));
        expect(draft, said.join(" ")).toBeUndefined();
        expect(word, said.join(" ")).toContain("अजवाइन");
      }
    }
  });
});
describe("Hindi and approval", () => {
  const words =
    "हाँ|हां|हाँ जी|जी|जी हाँ|ठीक है|ठीक|ओके|अच्छा|हाँ ठीक है|कन्फ़र्म|पक्का|ऑर्डर कर दो|हाँ ऑर्डर कर दो|हाँ, ऑर्डर कर दो|कर दो|बिल्कुल|सही है".split(
      "|",
    );
  it.each(words)("“%s” never turns into a yes", (word) => {
    expect(affirmative(word)).toBe(false);
    const draft = requestHindi(word);
    if (draft !== undefined) expect(affirmative(draft)).toBe(false);
  });
  it.each([false, true])("approves nothing, dictated: %s", async (spoken) => {
    const ui = await open();
    // Every word above stops in the parser. These four cover each path of the page.
    for (const word of ["हाँ", "ठीक है", "ओके", "हाँ, ऑर्डर कर दो"]) {
      if (!ui.button("Confirm items")) {
        await ui.click("Review checkout");
        await ui.see(() => ui.button("Confirm items"));
      }
      if (spoken) {
        if (ui.button("Hindi")!.getAttribute("aria-pressed") !== "true")
          await ui.click("Hindi");
        // A refused draft stays for editing, and dictation would add to it.
        await ui.type("");
        await ui.click("Dictate");
        const mic = ui.mics.at(-1)!;
        mic.onresult({
          results: [{ isFinal: true, 0: { transcript: word } }],
        });
        await ui.click("Stop recording");
        mic.onend();
        await ui.see(() => ui.box().value === word);
        await ui.say("");
      } else await ui.say(word);
      await ui.see(() => ui.document.querySelector('[role="alert"]'));
    }
    expect(ui.sent("checkout/confirm")).toHaveLength(0);
    expect(ui.sent("orders")).toHaveLength(0);
  });
});
describe("reading aloud in Hindi", () => {
  const latin = /[a-z]/i;
  it("reads every dish and allergen fully in Hindi", () => {
    const picks = source.dishes.map((d) => ({
      name: d.name,
      total: d.price,
      allergens: d.allergens,
    }));
    for (const pick of picks) {
      const said = hindiSpeech("Here is 1 pick.", [pick])!;
      expect(said).not.toMatch(latin);
      expect(said).toContain(pick.total + " रुपये");
    }
  });
  it("translates the cart sentence completely", () => {
    const said = hindiSpeech(
      "Cart updated. You now have 2 × Masala Dosa (Regular). Subtotal ₹400. Nothing has been placed.",
    )!;
    expect(said).not.toMatch(latin);
    expect(said).toContain("400 रुपये");
    expect(said).toContain("मसाला डोसा");
  });
  it("reads all of it in English when any part has no Hindi", () => {
    expect(
      hindiSpeech("Your cart is empty. Something else happened."),
    ).toBeUndefined();
    expect(
      hindiSpeech("Here is 1 pick.", [
        { name: "Mystery Stew", total: 100, allergens: [] },
      ]),
    ).toBeUndefined();
    expect(
      hindiSpeech("Here is 1 pick.", [
        { name: "Masala Dosa", total: 100, allergens: ["sesame"] },
      ]),
    ).toBeUndefined();
  });
});
describe("Hindi beside weather and groups", () => {
  it.each([
    ["बारिश हो रही है", "rain"],
    ["गर्मी है", "hot"],
    ["ठंड है", "cool"],
  ])("%s reaches the weather suggestions as %s", (hindi, mood) =>
    expect(weatherRequest(requestHindi(hindi)!)?.mood).toBe(mood),
  );
  it("keeps a spicy request apart from the weather", () => {
    expect(weatherRequest(requestHindi("कुछ तीखा खाना है")!)).toBeUndefined();
  });
  it("adds to the own cart and never touches a group", async () => {
    const w = world();
    const ui = await open(w);
    await ui.say("मसाला डोसा दिखाओ");
    await ui.see(() => ui.sent("chat").length === 1);
    expect(ui.sent("chat")[0].body).toContain("show masala dosa");
    expect(
      ui.calls.filter((c) => /^groups/.test(c.path) && c.method !== "GET"),
    ).toEqual([]);
  });
});
