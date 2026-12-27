import type {
  HTMLElement,
  HTMLInputElement,
  HTMLSelectElement,
} from "happy-dom";
import { expect, it, vi } from "vitest";
import type { ChatEvent } from "../shared/genie.js";
import { open, world } from "./browser.js";

const answer = (event: object) => () =>
  new Response(
    [
      { type: "answer", text: "", limits: {}, ...event } as ChatEvent,
      { type: "done", planner: "rules" } as ChatEvent,
    ]
      .map((e) => JSON.stringify(e))
      .join("\n") + "\n",
  );
/** A user with food from Bengaluru in the cart and some chat limits. */
function start(cart = true) {
  const w = world();
  w.profile.limits = {
    diet: "veg",
    excludeAllergens: ["dairy", "soy"],
    maxTotal: 600,
    minSpice: 4,
  };
  if (!cart)
    w.on["GET cart"] = () => ({
      version: w.profile.version,
      restaurantId: null,
      items: [],
      subtotal: 0,
    });
  const stored = (change: () => void) => () => {
    w.profile.version++;
    change();
    return { version: w.profile.version };
  };
  w.on["POST city"] = stored(() => (w.profile.preferences.city = "Delhi"));
  w.on["POST chat/new"] = stored(() => (w.profile.limits = {}));
  w.on["POST limits/remove"] = stored(() => delete w.profile.limits.maxTotal);
  w.on["PUT preferences"] = stored(() => {});
  w.on["POST chat"] = answer({
    text: "Your city is Bengaluru. Switch to Delhi?",
    move: { from: "Bengaluru", to: "Delhi" },
  });
  return w;
}
const ready = "Send message";
const labelled = (ui: Awaited<ReturnType<typeof open>>, name: string) =>
  ui.document.querySelector<HTMLElement>(
    `[aria-label="${name}"]:not([disabled])`,
  )!;

it("offers one button for a city that the message names", async () => {
  const ui = await open(start(false), ready);
  await ui.say("veg dosa in Delhi");
  await ui.see(() => ui.button("Switch to Delhi"));
  expect(ui.sent("city")).toEqual([]);
  await ui.click("Switch to Delhi");
  await ui.see(() => ui.sent("chat").length === 2);
  expect(JSON.parse(ui.sent("city")[0].body)).toEqual({
    version: 1,
    city: "Delhi",
  });
  // The request that named the city now runs there.
  expect(JSON.parse(ui.sent("chat")[1].body).message).toBe("veg dosa in Delhi");
});
it("asks before it empties a cart from the old city", async () => {
  const ui = await open(start());
  await ui.say("veg dosa in Delhi");
  await ui.click("Switch to Delhi");
  await ui.see(() => /Your cart has food from Bengaluru/.test(ui.text()));
  expect(ui.sent("city")).toEqual([]);
  await ui.click("Keep my cart");
  await ui.see(() => !ui.button("Empty cart and switch"));
  expect(ui.sent("city")).toEqual([]);
  await ui.say("veg dosa in Delhi");
  await ui.click("Switch to Delhi");
  await ui.click("Empty cart and switch");
  await ui.see(() => ui.sent("city").length === 1);
  expect(JSON.parse(ui.sent("city")[0].body)).toMatchObject({
    city: "Delhi",
    emptyCart: true,
  });
});
it("starts a new chat with both boxes unticked", async () => {
  const ui = await open(start());
  await ui.say("veg dosa in Delhi");
  await ui.see(() => ui.button("Switch to Delhi"));
  await ui.click("New chat");
  const boxes = [
    ...ui.document.querySelectorAll<HTMLInputElement>(
      '[aria-label="New chat"] input[type="checkbox"]',
    ),
  ];
  expect(boxes.map((b) => b.closest("label")!.textContent!.trim())).toEqual([
    "Also forget allergies and diet from this chat",
    "Empty my cart",
  ]);
  expect(boxes.some((b) => b.checked)).toBe(false);
  await ui.click("Start new chat");
  await ui.see(() => /What are you/.test(ui.text()));
  expect(JSON.parse(ui.sent("chat/new")[0].body)).toEqual({ version: 1 });
  expect(ui.text()).not.toContain("veg dosa in Delhi");
  expect(ui.button("Switch to Delhi")).toBeUndefined();
});
it("sends a ticked box of the new chat", async () => {
  const ui = await open(start());
  await ui.click("New chat");
  for (const box of ui.document.querySelectorAll<HTMLInputElement>(
    '[aria-label="New chat"] input[type="checkbox"]',
  ))
    box.click();
  await ui.click("Start new chat");
  await ui.see(() => ui.sent("chat/new").length);
  expect(JSON.parse(ui.sent("chat/new")[0].body)).toEqual({
    version: 1,
    forget: true,
    emptyCart: true,
  });
});
it("ends an open review with a new chat", async () => {
  const ui = await open(start());
  await ui.click("Review checkout");
  await ui.see(() => ui.sent("checkout/preview").length);
  await ui.see(() => ui.button("Review cart"));
  await ui.click("New chat");
  await ui.click("Start new chat");
  await ui.see(() => ui.sent("chat/new").length);
  await ui.see(() => !ui.button("Review cart"));
});
it.each([
  ["Remove diet: Vegetarian", { limit: "diet" }],
  ["Remove No dairy", { limit: "excludeAllergens", allergen: "dairy" }],
  ["Remove ₹600 total", { limit: "maxTotal" }],
])("confirms “%s” first", async (name, body) => {
  const ui = await open(start());
  const confirm = vi.fn(() => false);
  Object.assign(ui.window, { confirm });
  await ui.see(() => labelled(ui, name));
  labelled(ui, name).click();
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(ui.sent("limits/remove")).toEqual([]);
  confirm.mockReturnValue(true);
  labelled(ui, name).click();
  await ui.see(() => ui.sent("limits/remove").length);
  expect(JSON.parse(ui.sent("limits/remove")[0].body)).toEqual({
    version: 1,
    ...body,
    confirmRemoval: true,
  });
});
it("removes a taste with one tap", async () => {
  const ui = await open(start());
  const confirm = vi.fn(() => false);
  Object.assign(ui.window, { confirm });
  await ui.see(() => labelled(ui, "Remove Spice ≥ 4"));
  labelled(ui, "Remove Spice ≥ 4").click();
  await ui.see(() => ui.sent("limits/remove").length);
  expect(confirm).not.toHaveBeenCalled();
  expect(JSON.parse(ui.sent("limits/remove")[0].body)).toEqual({
    version: 1,
    limit: "minSpice",
  });
});
it("asks about the cart when the profile gets a new city", async () => {
  const ui = await open(start());
  const confirm = vi.fn<(question: string) => boolean>(() => false);
  Object.assign(ui.window, { confirm });
  await ui.see(() => labelled(ui, "Delivery city, Bengaluru"));
  labelled(ui, "Delivery city, Bengaluru").click();
  await ui.see(() =>
    ui.document.querySelector(
      'dialog[open] fieldset:not([disabled]) select[name="city"]',
    ),
  );
  const form = ui.document
    .querySelector('select[name="diet"]')!
    .closest("form")!;
  form.querySelector<HTMLSelectElement>('select[name="city"]')!.value = "Delhi";
  const submit = () =>
    form.dispatchEvent(
      new ui.window.Event("submit", {
        bubbles: true,
        cancelable: true,
      }),
    );
  submit();
  expect(confirm.mock.calls[0][0]).toMatch(/Your cart has food from Bengaluru/);
  expect(ui.sent("preferences")).toEqual([]);
  confirm.mockReturnValue(true);
  submit();
  await ui.see(() => ui.sent("preferences").length);
  expect(JSON.parse(ui.sent("preferences")[0].body)).toMatchObject({
    preferences: { city: "Delhi" },
    emptyCart: true,
  });
});
