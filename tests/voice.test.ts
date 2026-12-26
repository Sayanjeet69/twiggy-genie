import type { HTMLInputElement } from "happy-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { open, world } from "./browser.js";

// A simulated recognizer. Real microphones are not covered here.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
});
afterEach(() => {
  vi.useRealTimers();
});
type Ui = Awaited<ReturnType<typeof open>>;
type Word = string | [string, number?];
/** A final word is a string. An array is still provisional, or carries a confidence. */
const hear = (ui: Ui, finals: Word[], pending = "", mic = ui.mics.at(-1)!) =>
  mic.onresult({
    results: [
      ...finals.map((w) => ({
        isFinal: true,
        0: {
          transcript: typeof w === "string" ? w : w[0],
          confidence: typeof w === "string" ? 0.9 : w[1],
        },
      })),
      ...(pending ? [{ isFinal: false, 0: { transcript: pending } }] : []),
    ],
  });
const wait = (seconds: number) => vi.advanceTimersByTime(seconds * 1000);
async function start(w = world()) {
  const ui = await open(w);
  await ui.click("Dictate");
  await ui.see(() => ui.button("Stop recording"));
  return ui;
}
const has = (ui: Ui, value: string) => ui.see(() => ui.box().value === value);

it("keeps recording through silence until the user taps Stop", async () => {
  const ui = await start();
  expect(ui.mics[0].continuous).toBe(true);
  hear(ui, ["one masala dosa"]);
  await has(ui, "one masala dosa");
  for (let i = 0; i < 4; i++) {
    wait(8);
    ui.mics.at(-1)!.onerror({ error: "no-speech" });
    ui.mics.at(-1)!.onend();
  }
  expect(ui.mics).toHaveLength(5);
  expect(ui.button("Stop recording")).toBeTruthy();
  hear(ui, ["and one idli"]);
  await has(ui, "one masala dosa and one idli");
  expect(
    ui.document.querySelector('.dock [role="status"]')?.textContent,
  ).toMatch(/Voice draft/);
  await ui.click("Stop recording");
  expect(ui.mics.at(-1)!.stopped).toBe(1);
  ui.mics.at(-1)!.onend();
  await ui.see(() => ui.button("Dictate"));
  expect(ui.mics).toHaveLength(5);
  expect(ui.sent("chat")).toHaveLength(0);
});
it("neither loses nor repeats words across restarts", async () => {
  const ui = await start();
  const first = ui.mics[0];
  hear(ui, ["two masala dosa"]);
  hear(ui, ["two masala dosa"], "and");
  hear(ui, ["two masala dosa"], "and one");
  // The browser ends the session before it settles the last words.
  wait(5);
  first.onend();
  await has(ui, "two masala dosa and one");
  hear(ui, ["late"], "", first);
  first.onend();
  expect(ui.mics).toHaveLength(2);
  hear(ui, ["idli"], "please");
  await has(ui, "two masala dosa and one idli");
  await ui.click("Stop recording");
  hear(ui, ["idli", "please"]);
  ui.mics[1].onend();
  await has(ui, "two masala dosa and one idli please");
});
it("does not repeat the growing results some phones report", async () => {
  const ui = await start();
  hear(ui, [
    ["paneer", 0],
    ["paneer tikka", 0],
    ["paneer tikka in Pune", 0],
  ]);
  await has(ui, "paneer tikka in Pune");
});
it("keeps a word the user really said twice", async () => {
  const ui = await start();
  hear(ui, ["very", "very spicy"]);
  await has(ui, "very very spicy");
});
it("stops after three instant failures in a row", async () => {
  const ui = await start();
  const fail = () => {
    ui.mics.at(-1)!.onerror({ error: "network" });
    ui.mics.at(-1)!.onend();
  };
  fail();
  fail();
  wait(3);
  // This session lasted, so the count starts again.
  fail();
  fail();
  fail();
  expect(ui.mics).toHaveLength(6);
  expect(ui.button("Stop recording")).toBeTruthy();
  fail();
  await ui.see(() => ui.text().includes("Microphone unavailable"));
  expect(ui.mics).toHaveLength(6);
  expect(ui.button("Dictate")).toBeTruthy();
});
it.each(["not-allowed", "service-not-allowed"])(
  "stops at once on %s and keeps the words",
  async (error) => {
    const ui = await start();
    hear(ui, ["veg thali"]);
    ui.mics[0].onerror({ error });
    ui.mics[0].onend();
    await ui.see(() => ui.text().includes("Microphone access denied"));
    expect(ui.mics).toHaveLength(1);
    await has(ui, "veg thali");
  },
);
it("stops when the tab is hidden and keeps the words", async () => {
  const ui = await start();
  hear(ui, ["veg thali"], "in Pune");
  Object.defineProperty(ui.document, "hidden", {
    value: true,
    configurable: true,
  });
  ui.document.dispatchEvent(new ui.window.Event("visibilitychange"));
  await ui.see(() => ui.button("Dictate"));
  expect(ui.mics[0].aborted).toBe(1);
  ui.mics[0].onend();
  expect(ui.mics).toHaveLength(1);
  await has(ui, "veg thali in Pune");
});
it("releases the microphone and every timer when the session ends", async () => {
  const before = vi.getTimerCount();
  const ui = await start();
  const mic = ui.mics[0];
  expect(vi.getTimerCount()).toBeGreaterThan(before);
  ui.close();
  await ui.see(() => mic.aborted === 1);
  expect(vi.getTimerCount()).toBe(before);
  mic.onend();
  expect(ui.mics).toHaveLength(1);
});
it("adds to a draft that is already there", async () => {
  const ui = await open();
  await ui.type("paneer tikka");
  await ui.click("Dictate");
  hear(ui, ["under 300 rupees"]);
  await has(ui, "paneer tikka under 300 rupees");
});
it("puts the draft back when a recording is discarded", async () => {
  const ui = await open();
  await ui.type("paneer tikka");
  await ui.click("Dictate");
  hear(ui, ["wrong words"], "more");
  await has(ui, "paneer tikka wrong words");
  await ui.click("Discard");
  await has(ui, "paneer tikka");
  expect(ui.button("Dictate")).toBeTruthy();
});
it("shows live words and a running timer", async () => {
  const ui = await start();
  await ui.see(() => ui.text().includes("Recording 0:0"));
  hear(ui, [], "chicken biry");
  wait(65);
  await ui.see(() => /Recording 1:0\d/.test(ui.text()));
  expect(ui.text()).toContain("chicken biry");
});
it("stops at five minutes and keeps the words", async () => {
  const ui = await start();
  hear(ui, ["veg thali"]);
  wait(290);
  expect(ui.mics[0].stopped).toBe(0);
  wait(11);
  expect(ui.mics[0].stopped).toBe(1);
  // Even if the browser never confirms the end.
  wait(4);
  await ui.see(() => ui.text().includes("Stopped after 5 minutes"));
  expect(ui.mics).toHaveLength(1);
  await has(ui, "veg thali");
});
it("keeps a draft that is too long and warns", async () => {
  const ui = await start();
  const long = "spicy ".repeat(110).trim();
  hear(ui, [long]);
  await has(ui, long);
  await ui.see(() => ui.text().includes("659 of 600 characters"));
  expect(ui.button("Stop recording")).toBeTruthy();
  await ui.click("Stop recording");
  ui.mics[0].onend();
  await ui.see(() => ui.button("Dictate"));
  ui.box().form!.dispatchEvent(
    new ui.window.Event("submit", { bubbles: true, cancelable: true }),
  );
  expect(ui.box().value).toBe(long);
  expect(ui.sent("chat")).toHaveLength(0);
});
it("leaves out a phrase that looks like a credential and keeps the rest", async () => {
  const ui = await start();
  hear(ui, ["veg thali", "bearer token abc"]);
  await ui.see(() => ui.text().includes("looked like a credential"));
  await has(ui, "veg thali");
  expect(ui.text()).not.toContain("bearer");
});
it("remembers dictation after an edit, so it cannot approve checkout", async () => {
  const ui = await open();
  await ui.click("Review checkout");
  await ui.see(() => ui.button("Confirm items"));
  await ui.click("Dictate");
  hear(ui, ["yes please"]);
  await ui.click("Stop recording");
  ui.mics[0].onend();
  await has(ui, "yes please");
  expect(ui.sent("chat")).toHaveLength(0);
  await ui.say("yes");
  await ui.see(() => ui.text().includes("Voice drafts cannot approve"));
  expect(ui.sent("checkout/confirm")).toHaveLength(0);
});
it("keeps recording while a cart button is used", async () => {
  const w = world();
  w.on["PUT cart/items/D0001"] = () => w.on["GET cart"]();
  const ui = await start(w);
  hear(ui, ["and some"]);
  await has(ui, "and some");
  ui.document
    .querySelector<HTMLInputElement>('button[aria-label^="Increase"]')!
    .click();
  await ui.see(() => ui.sent("cart/items/D0001").length === 1);
  await ui.see(() => ui.button("Stop recording"));
  hear(ui, ["and some", "chutney"]);
  await has(ui, "and some chutney");
  expect(ui.mics[0].aborted).toBe(0);
});
