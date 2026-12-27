import { it, expect } from "vitest";
import { requestHindi, hindiSummary } from "../frontend/Hindi.js";
it.each([
  [
    "मुझे मूंगफली के बिना कुछ तीखा शाकाहारी खाना चाहिए",
    "order spicy vegetarian food without peanut",
  ],
  ["३० मिनट में दिल्ली में डोसा दिखाओ", "show dosa in Delhi within 30 minutes"],
  ["दिल्ली में दो मसाला डोसा दिखाओ", "show 2 masala dosa in Delhi"],
  ["मुझे चिकन बिरयानी चाहिए", "order chicken biryani"],
  [
    "तीन सौ रुपये के अंदर तीखा शाकाहारी खाना बिना मूंगफली",
    "spicy vegetarian food under 300 without peanut",
  ],
  [
    "बेंगलुरु में ३० मिनट में वेज डोसा ऑर्डर करो",
    "order veg dosa in Bengaluru within 30 minutes",
  ],
  ["मुझे दूध से एलर्जी है", "I am allergic to dairy"],
  ["मूंगफली नहीं", "without peanut"],
  ["डोसा बिना दूध और काजू", "dosa without dairy and tree nuts"],
  ["मेरा कार्ट दिखाओ", "view my cart"],
  ["मेरा ऑर्डर कहाँ है", "where is my order?"],
])("maps %s without losing limits", (input, out) =>
  expect(requestHindi(input)).toBe(out),
);
it.each([
  "हाँ",
  "नहीं",
  "ऑर्डर मत करो",
  "डोसा बिना तिल",
  "मुझे डोसा पसंद है",
  "डोसा नहीं",

  "डोसा yes",
  "चिकन बिरयानी?",
  "मुझे डोसा चाहिए लेकिन मूंगफली नहीं",
])("blocks uncertain input %s", (s) => expect(requestHindi(s)).toBeUndefined());
it("reads actual totals and warnings", () =>
  expect(
    hindiSummary([{ name: "Dosa", total: 272, allergens: ["dairy"] }]),
  ).toMatch(/Dosa.*272.*दूध/));
import { open } from "./browser.js";
it("Hindi mic drafts need deliberate send, retain the food and city", async () => {
  const ui = await open();
  await ui.click("Hindi");
  await ui.click("Dictate");
  const mic = ui.mics.at(-1)!;
  expect(mic.lang).toBe("hi-IN");
  mic.onresult({
    results: [{ isFinal: true, 0: { transcript: "दिल्ली में डोसा दिखाओ" } }],
  });
  await ui.click("Stop recording");
  mic.onend();
  await ui.see(() => ui.box().value === "दिल्ली में डोसा दिखाओ");
  expect(ui.sent("chat")).toHaveLength(0);
  await ui.say("");
  await ui.see(() => ui.sent("chat").length === 1);
  expect(ui.sent("chat")[0].body).toContain("show dosa in Delhi");
});
it("never accepts Hindi voice approval", async () => {
  const ui = await open();
  await ui.click("Review checkout");
  await ui.see(() => ui.button("Confirm items"));
  await ui.click("Hindi");
  await ui.click("Dictate");
  const mic = ui.mics.at(-1)!;
  mic.onresult({ results: [{ isFinal: true, 0: { transcript: "हाँ" } }] });
  await ui.click("Stop recording");
  mic.onend();
  await ui.say("");
  await ui.see(() => ui.document.querySelector('[role="alert"]'));
  expect(ui.sent("checkout/confirm")).toHaveLength(0);
  expect(ui.sent("orders")).toHaveLength(0);
});
it("routes typed Hindi allergies through the regular chat path", async () => {
  const ui = await open();
  await ui.say("मुझे मूंगफली से एलर्जी है");
  await ui.see(() => ui.sent("chat").length === 1);
  expect(ui.sent("chat")[0].body).toContain("I am allergic to peanut");
});
