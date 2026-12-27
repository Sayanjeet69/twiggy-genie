import type { HTMLElement, HTMLInputElement } from "happy-dom";
import { expect, it } from "vitest";
import { line, open, orderId, world } from "./browser.js";

it.each(["veg", "jain", "eggetarian", "nonveg"])(
  "saves and restores the %s diet without losing it on the next save",
  async (diet) => {
    const w = world();
    w.on["PUT preferences"] = () => {
      const body = JSON.parse(w.calls.at(-1)!.body);
      w.profile.preferences = body.preferences;
      w.profile.version++;
      return {};
    };
    const ui = await open(w);
    const select = () =>
      ui.document.querySelector<HTMLInputElement>('select[name="diet"]')!;
    await ui.click("Sign in / Profile");
    await ui.see(select);
    const wanted = {
      veg: "Vegetarian",
      jain: "Jain",
      eggetarian: "Eggetarian",
      nonveg: "All diets (non-veg allowed)",
    }[diet];
    const choices = Array.from(
      (select() as unknown as HTMLElement).querySelectorAll("option"),
    );
    // Choose by the label people see, then send whatever value it carries.
    select().value = choices.find((o) => o.textContent === wanted)!.value;
    for (let saves = 1; saves <= 2; saves++) {
      await ui.click("Save profile");
      await ui.see(() => w.profile.version === saves + 1);
      expect(JSON.parse(ui.sent("preferences").at(-1)!.body)).toMatchObject({
        preferences: { diet },
      });
      await ui.see(() => ui.text().includes("Account updated."));
      await ui.see(() => ui.button("Save profile"));
      expect(select().value).toBe(diet);
    }
  },
);
it("stops Devanagari chat in the browser before any request", async () => {
  const ui = await open();
  await ui.click("Review checkout");
  await ui.see(() => ui.button("Confirm items"));
  const before = ui.calls.length;
  await ui.say("मूंगफली नहीं, dosa add karo");
  await ui.see(() => ui.document.querySelector('[role="alert"]'));
  expect(ui.text()).toContain("English or Romanized Hindi");
  expect(ui.calls).toHaveLength(before);
  // The restriction was not understood, so the earlier review cannot be approved.
  expect(ui.button("Confirm items")).toBeUndefined();
});
it("defaults to English dictation and never lets speech approve checkout", async () => {
  const ui = await open();
  await ui.click("Review checkout");
  await ui.see(() => ui.button("Confirm items"));
  expect(ui.document.querySelector(".voice select")).toBeNull();
  expect(ui.button("Hindi")?.getAttribute("aria-pressed")).toBe("false");
  await ui.click("Dictate");
  const mic = ui.mics.at(-1)!;
  expect(mic.lang).toBe("en-IN");
  mic.onresult({ results: [{ isFinal: true, 0: { transcript: "Yes" } }] });
  await ui.click("Stop recording");
  mic.onend();
  await ui.say("");
  await ui.see(() => ui.text().includes("Voice drafts cannot approve"));
  expect(ui.sent("checkout/confirm")).toHaveLength(0);
  expect(ui.sent("orders")).toHaveLength(0);
});
it("submits each checkout step once when a button is pressed repeatedly", async () => {
  const ui = await open();
  await ui.click("Review checkout", 3);
  await ui.click("Confirm items", 3);
  await ui.click("Place order", 3);
  await ui.see(() => ui.text().includes(orderId));
  for (const path of ["checkout/preview", "checkout/confirm", "orders"])
    expect(ui.sent(path)).toHaveLength(1);
});
it.each(["network", "server"])(
  "recovers an order after a lost %s response with the same proof",
  async (kind) => {
    const w = world();
    let attempts = 0;
    w.on["POST orders"] = () => {
      if (++attempts > 1) return w.order;
      if (kind === "network") throw new TypeError("Failed to fetch");
      return Response.json({}, { status: 503 });
    };
    const ui = await open(w);
    await ui.click("Review checkout");
    await ui.click("Confirm items");
    await ui.click("Place order");
    await ui.see(() => ui.button("Retry same placement"));
    // Chat cannot discard the recoverable placement.
    await ui.say("मूंगफली नहीं");
    await ui.see(() => ui.button("Retry same placement"));
    await ui.click("Retry same placement");
    await ui.see(() => ui.text().includes(orderId));
    const [first, second] = ui.sent("orders");
    expect(second.body).toBe(first.body);
    expect(ui.sent("orders")).toHaveLength(2);
    expect(ui.sent("checkout/confirm")).toHaveLength(1);
  },
);
it("falls back to manual tracking when live updates fail", async () => {
  const w = world();
  w.on["GET orders"] = () => ({ orders: [w.order] });
  w.on["GET orders/" + orderId + "/events"] = () =>
    Response.json({}, { status: 500 });
  const ui = await open(w);
  await ui.see(() => ui.text().includes("Live updates paused"));
  w.order.status = "ACCEPTED";
  await ui.click("Track order");
  await ui.see(() => ui.text().includes("ACCEPTED"));
  expect(ui.button("Cancel order")).toBeUndefined();
});
it.each([
  [600, "Confirm over budget", "Over your saved budget"],
  [2100, "Confirm above ₹2,000", "Above ₹2,000 and over your saved budget"],
])(
  "asks for one extra approval when ₹%s is over budget",
  async (total, label, reason) => {
    const w = world();
    const warning = "Total is over your saved budget.";
    Object.assign(w.review, {
      total,
      extraRequired: true,
      overBudget: true,
      warnings: [warning],
    });
    w.on["GET cart"] = () => ({
      version: 1,
      restaurantId: "R001",
      items: [line],
      subtotal: total,
      warnings: [warning],
    });
    w.on["POST checkout/confirm"] = () => ({ ...w.review, stage: "EXTRA" });
    w.on["POST checkout/confirm-high"] = () => ({
      ...w.review,
      stage: "READY",
    });
    const ui = await open(w);
    expect(ui.text()).toContain(warning);
    await ui.click("Review checkout");
    await ui.see(() => ui.text().includes(reason));
    await ui.click("Confirm items");
    await ui.click(label, 2);
    await ui.see(() => ui.button("Place order"));
    expect(ui.sent("checkout/confirm-high")).toHaveLength(1);
    expect(JSON.parse(ui.sent("checkout/confirm-high")[0].body)).toMatchObject({
      approveExtra: true,
      total,
    });
    expect(ui.sent("orders")).toHaveLength(0);
  },
);
it("labels a city-centre estimate as approximate at checkout", async () => {
  const w = world();
  Object.assign(w.review, { eta: { minutes: 24, kind: "approximate" } });
  const ui = await open(w);
  await ui.click("Review checkout");
  await ui.see(() =>
    ui.text().includes("24 min (approximate, from the city centre)"),
  );
  w.on["GET discover?city=Bengaluru&page=1&limit=10"] = () => ({
    items: [],
    page: 1,
    limit: 10,
    total: 0,
    message: "None",
  });
  w.on["GET restaurants?city=Bengaluru&page=1&limit=10"] =
    w.on["GET discover?city=Bengaluru&page=1&limit=10"];
  await ui.click("Discover");
  await ui.click("Dishes");
  await ui.see(() => ui.document.querySelector('input[name="maxEta"]'));
  expect(
    ui.document.querySelector<HTMLInputElement>('input[name="maxEta"]')!
      .disabled,
  ).toBe(false);
  expect(ui.text()).toContain("assume the centre of Bengaluru");
});
/** One finished turn: Genie stored a dish and holds a review reference for it. */
function ordered(w: ReturnType<typeof world>) {
  const lead = "I chose Dosa from Lotus for ₹343 and added it to your cart.";
  const answer = {
    type: "answer",
    text: lead + " Nothing has been placed yet. Shall I place this order?",
    lead,
    limits: {},
    quote: { reference: "quote_" + "a".repeat(64), version: 2 },
  };
  w.on["POST chat"] = () => {
    w.profile.version = 2;
    w.review.version = 2;
    return new Response(
      [answer, { type: "done" }].map((e) => JSON.stringify(e) + "\n").join(""),
      { headers: { "Content-Type": "application/x-ndjson" } },
    );
  };
  return { lead, answer };
}
it("keeps Genie's reason above one verified review and waits for a typed yes", async () => {
  const w = world();
  const { lead, answer } = ordered(w);
  const ui = await open(w);
  await ui.say("Order me a dosa");
  await ui.see(() => ui.text().includes("Reply Yes to confirm."));
  expect(ui.text()).toContain(lead);
  // The browser's own review replaces the server's closing question.
  expect(ui.text()).not.toContain("Shall I place this order?");
  expect(ui.sent("checkout/preview").map((c) => JSON.parse(c.body))).toEqual([
    { version: 2, reference: answer.quote.reference },
  ]);
  expect(ui.sent("checkout/confirm")).toHaveLength(0);
  expect(ui.sent("orders")).toHaveLength(0);
  await ui.say("yes");
  await ui.see(() => ui.text().includes(orderId));
  expect(ui.sent("orders")).toHaveLength(1);
  expect(ui.sent("chat")).toHaveLength(1);
});
it("does not ask for approval when the review could not be prepared", async () => {
  const w = world();
  const { lead } = ordered(w);
  w.on["POST checkout/preview"] = () =>
    Response.json({ error: "Cart changed" }, { status: 409 });
  const ui = await open(w);
  await ui.say("Order me a dosa");
  await ui.see(() => ui.document.querySelector('[role="alert"]'));
  expect(ui.text()).toContain(lead);
  expect(ui.text()).not.toContain("Shall I place this order?");
  await ui.say("yes");
  await ui.see(() => ui.text().includes("No active review"));
  expect(ui.sent("checkout/confirm")).toHaveLength(0);
  expect(ui.sent("orders")).toHaveLength(0);
});
