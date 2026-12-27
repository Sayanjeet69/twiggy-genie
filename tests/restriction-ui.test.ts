import { describe, expect, it } from "vitest";
import { open, world } from "./browser.js";

/** The page with an exclusion waiting, and a server that settles it. */
async function start(pending = ["sesame", "kiwi"], confirmed: string[] = []) {
  const w = world();
  const set = (p: string[], c: string[]) => {
    w.profile.limits = {
      blocked: !!(p.length || c.length),
      ...(p.length || c.length
        ? { restriction: { pending: p, confirmed: c } }
        : {}),
    };
  };
  set(pending, confirmed);
  w.on["POST restrictions"] = () => {
    const { term, answer } = JSON.parse(w.calls.at(-1)!.body);
    pending = pending.filter((t) => t !== term);
    confirmed = confirmed.filter((t) => t !== term);
    if (answer === "yes") confirmed = [...confirmed, term];
    set(pending, confirmed);
    w.profile.version++;
    return { version: w.profile.version, limits: w.profile.limits };
  };
  const ui = await open(w, pending.length ? "Yes" : "Remove this restriction");
  const answers = () =>
    ui.sent("restrictions").map((c) => JSON.parse(c.body as string));
  const orders = () =>
    w.calls.filter(
      (c) => /^(?:orders|checkout)/.test(c.path) && c.method === "POST",
    );
  return { ...ui, w, answers, orders };
}
describe("an unverified exclusion on the page", () => {
  it.each(["button", "message"])("asks one at a time · %s", async (how) => {
    const ui = await start();
    expect(ui.text()).toContain("Do you need to avoid sesame?");
    expect(ui.text()).not.toContain("Do you need to avoid kiwi?");
    if (how === "button") await ui.click("No");
    else await ui.say("no");
    await ui.see(() => ui.text().includes("Do you need to avoid kiwi?"));
    if (how === "button") await ui.click("Yes");
    else await ui.say("Yes.");
    await ui.see(() => ui.text().includes("cannot verify kiwi"));
    expect(ui.answers()).toEqual([
      { version: 1, term: "sesame", answer: "no" },
      { version: 2, term: "kiwi", answer: "yes" },
    ]);
    // Neither answer was sent to chat or read as an approval.
    expect(ui.sent("chat")).toHaveLength(0);
    expect(ui.orders()).toEqual([]);
  });
  it("says what to do next at each step", async () => {
    const ui = await start(["kiwi"]);
    expect(ui.text()).toContain(
      "Tap Yes or No. Until then, adding dishes and checkout are paused.",
    );
    await ui.click("Yes");
    await ui.see(() =>
      ui
        .text()
        .includes(
          "so ordering is paused. You can still browse. Ask the restaurant, or remove it here if you can eat it.",
        ),
    );
  });
  it("removes a kept restriction after one confirmation", async () => {
    const ui = await start([], ["kiwi"]);
    await ui.click("Remove this restriction");
    expect(ui.answers()).toEqual([]);
    await ui.click("Keep it");
    await ui.click("Remove this restriction");
    await ui.click("Yes, remove it");
    await ui.see(() => !ui.text().includes("cannot verify kiwi"));
    expect(ui.answers()).toEqual([
      { version: 1, term: "kiwi", answer: "remove", confirmRemoval: true },
    ]);
    expect(ui.orders()).toEqual([]);
  });
  it("does not take a yes for checkout while a restriction is kept", async () => {
    const ui = await start([], ["kiwi"]);
    await ui.say("yes");
    await ui.see(() => ui.sent("restrictions").length === 0);
    expect(ui.orders()).toEqual([]);
  });
  it("shows a newer question after a stale answer", async () => {
    const ui = await start(["sesame"]);
    ui.w.on["POST restrictions"] = () => {
      ui.w.profile.version = 5;
      ui.w.profile.limits = {
        blocked: true,
        restriction: { pending: ["onion"], confirmed: [] },
      };
      return new Response(
        JSON.stringify({ error: "Stale cart version. Refresh the cart." }),
        { status: 409 },
      );
    };
    await ui.click("No");
    await ui.see(() => ui.text().includes("Do you need to avoid onion?"));
  });
  it("does not take a dictated answer", async () => {
    const ui = await start(["sesame"]);
    await ui.click("Dictate");
    await ui.see(() => ui.button("Stop recording"));
    ui.mics[0].onresult({
      results: [{ isFinal: true, 0: { transcript: "no", confidence: 0.9 } }],
    });
    await ui.click("Stop recording");
    ui.mics[0].onend();
    await ui.see(() => ui.box().value === "no");
    await ui.say("");
    await ui.see(() => ui.text().includes("cannot answer an allergy question"));
    expect(ui.answers()).toEqual([]);
  });
});
