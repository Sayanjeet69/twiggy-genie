import { Window, type HTMLElement, type HTMLInputElement } from "happy-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { Order, Profile, Review } from "../frontend/api.js";

// Runs the real React app against an in-memory API. No network, model or database.
const line = {
  dishId: "D0001",
  name: "Dosa",
  unitPrice: 343,
  quantity: 1,
  allergens: [],
  veg_type: "veg",
  jain_friendly: true,
};
const orderId = "3b394b72-e0f5-4c44-8a28-0ecda702a842";
function world() {
  const profile: Profile = {
    limits: {},
    email: null,
    displayName: null,
    preferences: {
      city: "Bengaluru",
      lat: null,
      lng: null,
      exclusions: null,
      diet: null,
      budget: null,
    },
    addresses: [],
    version: 1,
  };
  const review: Review = {
    version: 1,
    restaurant: { name: "Lotus", city: "Bengaluru" },
    items: [line],
    total: 343,
    token: "r".repeat(43),
    stage: "REVIEW",
    expiresAt: "2026-12-23T13:05:00+05:30",
    warnings: [],
    extraRequired: false,
    eta: { minutes: null },
    maxEta: null,
  };
  const order: Order = {
    id: orderId,
    placedAt: "2026-12-23T13:00:00+05:30",
    restaurantId: "R001",
    etaMinutes: null,
    total: 343,
    status: "PLACED",
    items: [line],
  };
  const calls: { path: string; method: string; body: string }[] = [];
  // Tests override single endpoints. Everything else behaves like the API.
  const on: Record<string, () => unknown> = {
    "GET auth/me": () => profile,
    "GET orders": () => ({ orders: [] }),
    "GET cart": () => ({
      version: profile.version,
      restaurantId: "R001",
      items: [line],
      subtotal: 343,
    }),
    "GET restaurants/R001/menu?limit=1": () => ({
      restaurant: { name: "Lotus", city: "Bengaluru" },
    }),
    "POST checkout/preview": () => review,
    "POST checkout/confirm": () => ({
      ...review,
      stage: "READY",
      token: "p".repeat(43),
    }),
    "POST orders": () => order,
    ["GET orders/" + orderId]: () => order,
    ["GET orders/" + orderId + "/events"]: () => new Promise(() => {}),
  };
  return { profile, review, order, calls, on };
}
let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
  vi.unstubAllGlobals();
});
type Heard = {
  lang: string;
  onresult: (e: unknown) => void;
  onend: () => void;
};
async function open(w = world()) {
  const window = new Window({ url: "http://127.0.0.1" });
  const { document } = window;
  document.body.innerHTML = '<div id="root"></div>';
  const mics: Heard[] = [];
  class Recognition {
    lang = "";
    onresult() {}
    onend() {}
    constructor() {
      mics.push(this);
    }
    start() {}
    stop() {}
    abort() {}
  }
  Object.assign(window, {
    SpeechRecognition: Recognition,
    BroadcastChannel: undefined,
    confirm: () => true,
  });
  for (const [k, v] of Object.entries({
    window,
    document,
    FormData: window.FormData,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    Event: window.Event,
  }))
    vi.stubGlobal(k, v);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const path = url.replace("/api/", "");
    const method = init.method ?? "GET";
    w.calls.push({ path, method, body: String(init.body ?? "") });
    const reply = w.on[method + " " + path];
    if (!reply) throw Error("Unexpected request " + method + " " + path);
    const value = await reply();
    return value instanceof Response ? value : Response.json(value);
  });
  vi.resetModules();
  const { root } = await import("../frontend/main.js");
  close = async () => {
    root.unmount();
    await window.happyDOM.close();
  };
  const text = () => document.body.textContent ?? "";
  const button = (name: string) =>
    Array.from(document.querySelectorAll("button")).find(
      (b) =>
        !b.disabled &&
        !b.closest("fieldset[disabled]") &&
        b.textContent?.trim().startsWith(name),
    );
  const see = (test: () => unknown) =>
    vi.waitFor(() => expect(test()).toBeTruthy(), {
      timeout: 4000,
      interval: 10,
    });
  async function click(name: string, times = 1) {
    await see(() => button(name));
    const target = button(name)!;
    for (let i = 0; i < times; i++) target.click();
  }
  async function say(message: string) {
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-label="Message Genie"]',
    )!;
    await see(() => !input.disabled);
    if (message) {
      Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, message);
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
    }
    await see(() =>
      document.querySelector(
        'button[aria-label="Send message"]:not([disabled])',
      ),
    );
    input.form!.dispatchEvent(
      new window.Event("submit", { bubbles: true, cancelable: true }),
    );
  }
  const sent = (path: string) =>
    w.calls.filter((c) => c.method !== "GET" && c.path === path);
  await see(() => button("Review checkout"));
  return { ...w, window, document, text, button, see, click, say, sent, mics };
}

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
it("dictates in English only and never lets speech approve checkout", async () => {
  const ui = await open();
  await ui.click("Review checkout");
  await ui.see(() => ui.button("Confirm items"));
  expect(ui.document.querySelector(".voice select")).toBeNull();
  expect(ui.document.body.innerHTML).not.toMatch(/[\u0900-\u097f]|hi-IN/);
  await ui.click("Dictate");
  const mic = ui.mics.at(-1)!;
  expect(mic.lang).toBe("en-IN");
  mic.onresult({ results: [{ isFinal: true, 0: { transcript: "Yes" } }] });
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
