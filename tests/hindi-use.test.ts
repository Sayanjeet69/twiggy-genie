import { expect, it } from "vitest";
import { requestHindi } from "../frontend/Hindi.js";
import { openShop, rows } from "./shop.js";
import { namedDish } from "../backend/genie/phrases.js";
import { open, world } from "./browser.js";
it.each(["हाँ", "ठीक है", "कन्फ़र्म"])(
  "requires a review button for %s",
  async (word) => {
    const ui = await open();
    await ui.click("Review checkout");
    await ui.see(() => ui.button("Confirm items"));
    await ui.say(word);
    await ui.see(() =>
      ui.text().includes("No order was placed. To confirm, use the button"),
    );
    expect(ui.sent("checkout/confirm")).toHaveLength(0);
    expect(ui.sent("orders")).toHaveLength(0);
  },
);
it("persists the switch and explains denied access", async () => {
  const ui = await open();
  await ui.click("Hindi");
  await ui.click("Dictate");
  expect(ui.window.localStorage.getItem("twiggy.voice")).toBe("hi");
  ui.mics.at(-1)!.onerror({ error: "not-allowed" });
  await ui.see(() => ui.text().includes("Microphone access denied"));
});
it.each([
  "मूंगफली, दूध नहीं",
  "बिना मूंगफली या दूध",
  "मूंगफली नहीं दूध नहीं",
  "बिना मूंगफली और दूध",
])("keeps both exclusions %s", (phrase) => {
  expect(requestHindi(phrase)).toBe("without peanut and dairy");
});

const everyday = `कृपया मुझे पनीर दीजिए|order paneer
Paneer चाहिए|order paneer
2 masala dosa मंगवा दो|order 2 masala dosa
मुझे दिल्ली में दो डोसे दिखाओ|show 2 dosa in Delhi
मुंबई में तीन इडली दे दो|order 3 idli in Mumbai
पुणे में सस्ता खाना बताओ|show cheap food in Pune
चेन्नई में हल्का खाना सुझाओ|show light food in Chennai
हैदराबाद में बिरयानी चाहिए|order biryani in Hyderabad
खाना दिखाओ बेंगलुरु में|show food in Bengaluru
पाँच सौ रुपए तक खाना दिखाओ|show food under 500
ढाई सौ के अंदर डोसा चाहिए|order dosa under 250
डेढ़ सौ रुपये तक पाव भाजी दिखाओ|show pav bhaji under 150
एक हज़ार के अंदर दो डोसा|2 dosa under 1000
तीखा शाकाहारी खाना दिखाओ|show spicy vegetarian food
थोड़ा कम तीखा खाना दिखाओ|show mild food
कुछ मीठा सुझाओ|show sweet food
मुझे भूख लगी है|I am hungry
कुछ अच्छा बताओ|show something nice
बारिश हो रही है|it is raining
गर्मी है|it is hot outside
ठंड है|it is cold outside
बिना मूंगफली के मसाला डोसा दिखाओ|show masala dosa without peanut
मुझे दूध और अंडे से एलर्जी है|I am allergic to dairy and egg
peanut नहीं चाहिए|without peanut
डोसा दिखाओ बिना दूध के|show dosa without dairy
डोसा मंगाओ|order dosa
डोसा ऑर्डर कर दो|order dosa
मुझे मसाला डोसा खाना है|order masala dosa
डोसा खाने का मन है|I feel like having dosa
मुझे इडली खिलाओ|order idli
मेरा कार्ट दिखाओ|view my cart
और दिखाओ|show more
मेरा ऑर्डर कहाँ है?|where is my order?
कार्ट में डोसा डालो|add dosa to cart
डोसा हटाओ|remove dosa
दो कर दो|make it 2
सस्ता दिखाओ|show something cheaper
जैन खाना दिखाओ|show jain food
दस मिनट में खाना बताओ|show food within 10 minutes
मुझे दो डोसा बिना दूध और मूंगफली के दिखाओ|show 2 dosa without dairy and peanut
मूंगफली नहीं, पनीर चाहिए|order paneer without peanut
चाइनीज़ खाना दिखाओ|show chinese food
कृपया चिकन बिरयानी दिखाओ?|show chicken biryani
तीन सौ के अंदर बिना मूंगफली के शाकाहारी खाना दिखाओ|show vegetarian food under 300 without peanut`
  .split("\n")
  .map((x) => x.split("|"));
it.each(everyday)("everyday %s matches %s", async (hi, en) => {
  const draft = requestHindi(hi);
  expect(draft).toBe(en);
  const app = openShop({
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
  try {
    async function turn(message: string) {
      const { token, user } = app.guest();
      const r = await app.chat(token, message);
      expect(r.errors).toEqual([]);
      expect(app.orders).toHaveLength(0);
      return {
        limits: r.limits,
        city: user.city,
        diet: user.diet,
        budget: user.budget,
        exclusions: user.exclusions,
        safety: user.safety,
        cart: [...user.cart],
        qty: r.picks.map((x) => x.quantity),
        action: r.tools,
        review: !!r.quote,
      };
    }
    expect(await turn(draft!)).toEqual(await turn(en));
  } finally {
    app.close();
  }
});
it("covers the complete catalogue including variants", () => {
  for (const name of new Set([...rows.values()].map((r) => r.dish.name))) {
    for (const [suffix, verb] of [
      ["चाहिए", "order"],
      ["दिखाओ", "show"],
    ]) {
      expect(requestHindi(name + " " + suffix), name).toBe(
        verb + " " + name.toLowerCase(),
      );
      expect(requestHindi("दो " + name + " " + suffix), name).toBe(
        verb + " 2 " + name.toLowerCase(),
      );
    }
  }
});
it("all labels in both orders", () => {
  for (const [hi, en] of Object.entries({
    मूंगफली: "peanut",
    दूध: "dairy",
    अंडा: "egg",
    सोया: "soy",
    ग्लूटेन: "gluten",
    काजू: "tree nuts",
    झींगा: "shellfish",
  })) {
    for (const form of [
      "बिना X के",
      "X नहीं",
      "X मत देना",
      "X ना देना",
      "X छोड़कर",
      "X के अलावा",
      "X से एलर्जी है",
      "X से परहेज़ है",
    ]) {
      const clause = form.replace("X", hi);
      for (const s of [clause + " डोसा", "डोसा " + clause])
        expect(requestHindi(s), s).toBe("dosa without " + en);
    }
  }
});
it.each(
  "शाकाहारी चिकन चाहिए|बिना मूंगफली के मूंगफली की चिक्की|डोसा मत दिखाओ|कल डोसा खाया था|पनीर ना|मुझे दूध से एलर्जी नहीं है|बिना प्याज के|मूंगफली थोड़ी चलेगी|डोसा नहीं चाहिए|बिना तिल के|बिना दूध और तिल|हाँ|ठीक है|कन्फ़र्म|yes डोसा|डोसा confirm|नहीं|नहीं पनीर|ऑर्डर मत करो|कल dosa|पनीर अच्छा था|जैन नॉन वेज डोसा|दो तीन डोसा|दिल्ली में मुंबई में खाना|खाना दिखाओ मंगाओ|डोसा extra|extra डोसा|दो extra डोसा|मुझे डोसा पसंद है|मेरे दोस्त को डोसा चाहिए|मूंगफली से एलर्जी है मगर थोड़ी चलेगी|डोसा छोड़कर|डोसा के अलावा|दूध या तिल नहीं|डोसा ३.५ रुपये तक|डोसा बिना|दो डोसा मंगवा दो?".split(
    "|",
  ),
)("refuse %s", (s) => expect(requestHindi(s)).toBeUndefined());
it("edits Hindi dictation before reviewing", async () => {
  const w = world();
  w.on["POST chat"] = () => {
    w.profile.version = w.review.version = 2;
    return new Response(
      JSON.stringify({
        type: "answer",
        text: "Review",
        limits: {},
        quote: { reference: "quote_" + "a".repeat(64), version: 2 },
      }) +
        "\n" +
        JSON.stringify({ type: "done" }) +
        "\n",
      { headers: { "Content-Type": "application/x-ndjson" } },
    );
  };
  const ui = await open(w);
  await ui.click("Hindi");
  await ui.click("Dictate");
  const m = ui.mics.at(-1)!;
  m.onresult({ results: [{ isFinal: true, 0: { transcript: "इडली चाहिए" } }] });
  await ui.click("Stop recording");
  m.onend();
  await ui.see(() => ui.box().value === "इडली चाहिए");
  await ui.type("डोसा चाहिए");
  expect(ui.sent("chat")).toHaveLength(0);
  await ui.say("");
  await ui.see(() => ui.button("Confirm items"));
  expect(ui.sent("chat")[0].body).toContain("order dosa");
  expect(ui.sent("orders")).toHaveLength(0);
});
it("offers an editable example after a refusal", async () => {
  const ui = await open();
  await ui.say("डोसा अजवाइन");
  await ui.see(() => ui.text().includes("अजवाइन"));
  expect(ui.box().value).toBe("डोसा अजवाइन");
  await ui.click("dosa dikhao");
  await ui.see(() => ui.box().value === "dosa dikhao");
  expect(ui.sent("chat")).toHaveLength(0);
});
