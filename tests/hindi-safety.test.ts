import { expect, it } from "vitest";
import { namedDish } from "../backend/genie/phrases.js";
import { requestHindi } from "../frontend/Hindi.js";
import { openShop, rows } from "./shop.js";
import { open } from "./browser.js";

// An omitted third column means the Hindi draft must stop at the form.
const cases: [string, string, string?][] = [
  ["मूंगफली नहीं चाहिए", "without peanut", "peanut"],
  ["मुझे मूंगफली नहीं, पनीर चाहिए", "order paneer without peanut", "peanut"],
  ["मूंगफली वाला कुछ मत देना", "Do not give me anything with peanuts"],
  ["दूध और अंडे से एलर्जी है", "I am allergic to dairy and egg", "dairy egg"],
  ["मुझे दूध से एलर्जी नहीं है", "I am not allergic to milk"],
  ["अंडा छोड़कर कुछ भी", "anything without egg", "egg"],
  ["बिना प्याज़ के", "without onion"],
  [
    "बिना मूंगफली और दूध के मसाला डोसा",
    "masala dosa without peanut and dairy",
    "peanut dairy",
  ],
  ["शाकाहारी नहीं, चिकन चाहिए", "I want chicken, not vegetarian"],
  ["तीन सौ से ज़्यादा नहीं", "no more than 300"],
  ["₹३०० के अंदर दो डोसा", "2 dosa under 300", "budget"],
  ["₹६०० के अंदर दो डोसा", "2 dosa under 600", "pair"],
  ["peanut नहीं चाहिए", "without peanut", "peanut"],
  ["हाँ, ऑर्डर कर दो", "Yes, place the order"],
  [
    "मूंगफली की एलर्जी है पर थोड़ी चलेगी",
    "I am allergic to peanuts but a little is okay",
  ],
  ["मूँगफली नहीं चाहिए", "without peanut", "peanut"],
  ["बिना अंडा", "without egg", "egg"],
  ["बिना अण्डा", "without egg", "egg"],
  ["दूध और अण्डे से एलर्जी है", "I am allergic to dairy and egg", "dairy egg"],
  ["बिना प्याज के", "without onion"],
  ["बिना प्या\u095b के", "without onion"],
  ["तीन सौ से \u095b्यादा नहीं", "no more than 300"],
  ["खिच\u095cी दिखाओ", "show khichdi", "browse"],
  ["खिचड\u093cी दिखाओ", "show khichdi", "browse"],
];

it.each(cases)("checks %s against %s", async (hi, en, goal) => {
  if (en === "Yes, place the order") {
    // Affirmations go to the trusted browser review controller, never /chat.
    expect(requestHindi(hi)).toBeUndefined();
    await refused(hi);
    return;
  }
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
    const run = async (message: string) => {
      const { user, token } = app.guest({ diet: "veg", exclusions: ["soy"] });
      const reply = await app.chat(token, message);
      expect(reply.errors).toEqual([]);
      expect(app.orders).toHaveLength(0);
      return {
        limits: reply.limits,
        safety: user.safety,
        diet: user.diet,
        exclusions: user.exclusions,
        budget: user.budget,
        cart: [...user.cart],
        version: user.version,
        quantities: reply.picks.map((p) => p.quantity),
      };
    };
    const english = await run(en);
    const draft = requestHindi(hi);
    if (goal) {
      expect(draft).toBe(en);
      const hindi = await run(draft!);
      expect(hindi).toEqual(english);
      if (goal === "budget") {
        expect(hindi.limits?.maxTotal).toBe(300);
        expect(hindi.cart).toEqual([]);
      } else if (goal === "pair") {
        expect(hindi.limits?.maxTotal).toBe(600);
        expect(hindi.cart.map(([, qty]) => qty)).toEqual([2]);
      } else {
        if (
          en.startsWith("without ") ||
          en.startsWith("I am allergic") ||
          goal === "browse"
        )
          expect(hindi.cart).toEqual([]);
        for (const [id] of hindi.cart)
          for (const label of goal.split(" "))
            expect(rows.get(id)!.dish.allergens).not.toContain(label);
        if (goal !== "browse")
          expect(hindi.limits?.excludeAllergens).toEqual(
            expect.arrayContaining(goal.split(" ")),
          );
      }
    } else {
      expect(draft).toBeUndefined();
      await refused(hi);
    }
  } finally {
    app.close();
  }
});

it("English typed approval goes through the trusted review controller", async () => {
  const ui = await open();
  await ui.click("Review checkout");
  await ui.see(() => ui.button("Confirm items"));
  await ui.say("Yes, place the order");
  await ui.see(() => ui.sent("orders").length === 1);
  expect(ui.sent("chat")).toHaveLength(0);
});

async function refused(message: string) {
  const ui = await open();
  await ui.click("Review checkout");
  await ui.see(() => ui.button("Confirm items"));
  const before = ui.calls.length;
  await ui.say(message);
  await ui.see(() =>
    ui.text().includes("Genie did not understand the whole message."),
  );
  expect(ui.calls.slice(before).filter((c) => c.method !== "GET")).toEqual([]);
  expect(ui.button("Confirm items")).toBeUndefined();
}

it.each([
  "अजवाइन दो डोसा",
  "दो अजवाइन डोसा",
  "दो डोसा अजवाइन",
  "बिना अजवाइन के दो डोसा",
  "बिना मूंगफली के दो डोसा अजवाइन",
  "दूध और अजवाइन से एलर्जी है",
])("refuses the whole draft %s", async (message) => {
  expect(requestHindi(message)).toBeUndefined();
  await refused(message);
});
