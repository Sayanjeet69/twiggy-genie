import { expect, it } from "vitest";
import { open, world } from "./browser.js";

/** Somebody without a session, as on a first visit. */
function visitor() {
  const w = world();
  w.profile.preferences.city = null;
  const me = w.on["GET auth/me"];
  let session = false;
  w.on["GET auth/me"] = () =>
    session
      ? me()
      : Response.json({ error: "Sign in first." }, { status: 401 });
  w.on["POST auth/guest"] = () => {
    session = true;
    return { ok: true };
  };
  w.on["PUT preferences"] = () => {
    const sent = JSON.parse(w.calls.at(-1)!.body);
    Object.assign(w.profile, { displayName: sent.displayName });
    Object.assign(w.profile.preferences, sent.preferences);
    w.profile.version++;
    return { version: w.profile.version };
  };
  return w;
}
type Ui = Awaited<ReturnType<typeof open>>;
const saved = (ui: Ui) => JSON.parse(ui.sent("preferences")[0].body);
const fill = (ui: Ui, name: string, value: string) => {
  const field = ui.document.querySelector(`[name="${name}"]`);
  (field as unknown as { value: string }).value = value;
};
const pressed = (ui: Ui) =>
  [...ui.document.querySelectorAll('[aria-pressed="true"]')].map((b) =>
    b.textContent?.trim(),
  );

it("saves what a new guest tells, and is shown once", async () => {
  const ui = await open(visitor(), "Start ordering");
  fill(ui, "name", "Asha");
  fill(ui, "city", "Mumbai");
  fill(ui, "diet", "veg");
  fill(ui, "budget", "400");
  await ui.click("Peanut");
  await ui.click("Dairy");
  expect(ui.button("Review checkout")).toBeUndefined();
  await ui.click("Start ordering");
  await ui.see(() => ui.button("Review checkout"));
  expect(saved(ui)).toEqual({
    version: 1,
    displayName: "Asha",
    preferences: {
      city: "Mumbai",
      diet: "veg",
      exclusions: ["peanut", "dairy"],
      budget: 400,
      lat: null,
      lng: null,
    },
  });
  expect(ui.window.localStorage.getItem("twiggy.welcome")).toBe("done");
});
it("keeps “None” apart from an allergen and from no answer", async () => {
  const ui = await open(visitor(), "Start ordering");
  expect(pressed(ui)).toEqual([]);
  await ui.click("Egg");
  await ui.click("None");
  await ui.see(() => pressed(ui).join() === "None");
  await ui.click("Soy");
  await ui.see(() => pressed(ui).join() === "Soy");
  await ui.click("Soy");
  await ui.click("None");
  await ui.see(() => pressed(ui).join() === "None");
  await ui.click("Start ordering");
  await ui.see(() => ui.sent("preferences").length === 1);
  expect(saved(ui).preferences.exclusions).toEqual([]);
});
it("leaves allergies unknown when only the city is given", async () => {
  const ui = await open(visitor(), "Start ordering");
  fill(ui, "city", "Pune");
  await ui.click("Start ordering");
  await ui.see(() => ui.sent("preferences").length === 1);
  expect(saved(ui).preferences.exclusions).toBeNull();
  expect(saved(ui).displayName).toBeNull();
});
it("saves nothing after Skip, and says that allergies are unknown", async () => {
  const ui = await open(visitor(), "Skip");
  await ui.click("Egg");
  await ui.click("Skip");
  await ui.see(() => ui.button("Review checkout"));
  expect(ui.sent("preferences")).toEqual([]);
  expect(ui.text()).toContain("Allergies unspecified");
});
it("does not ask a guest who was here before", async () => {
  const ui = await open();
  expect(ui.button("Start ordering")).toBeUndefined();
});
it("never stands in front of a group invitation", async () => {
  const w = visitor();
  const url = "http://127.0.0.1/#join=" + "g".repeat(43);
  const ui = await open(w, "Sign in or create account", url);
  expect(ui.button("Start ordering")).toBeUndefined();
  expect(ui.document.querySelector('[data-view="Cart"]')).not.toBeNull();
});
it("stays when saving fails", async () => {
  const w = visitor();
  w.on["PUT preferences"] = () =>
    Response.json({ error: "Try again." }, { status: 422 });
  const ui = await open(w, "Start ordering");
  fill(ui, "city", "Pune");
  await ui.click("Start ordering");
  await ui.see(() => ui.document.querySelector('[role="alert"]'));
  expect(ui.button("Start ordering")).toBeTruthy();
});
