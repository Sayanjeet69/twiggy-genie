import { Window, type HTMLInputElement } from "happy-dom";
import { afterEach, expect, vi } from "vitest";
import type { Order, Profile, Review } from "../frontend/api.js";

// Runs the real React app against an in-memory API. No network, model or database.
export const line = {
  dishId: "D0001",
  name: "Dosa",
  unitPrice: 343,
  quantity: 1,
  allergens: [],
  veg_type: "veg",
  jain_friendly: true,
};
export const orderId = "3b394b72-e0f5-4c44-8a28-0ecda702a842";
export function world() {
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
  const calls: { path: string; method: string; body: string; list?: string }[] =
    [];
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
const opened: (() => Promise<void>)[] = [];
afterEach(async () => {
  // A test may open several pages, and each one has its own window to wait for.
  for (const close of opened.splice(0)) await close();
  vi.unstubAllGlobals();
});
type Heard = {
  lang: string;
  continuous: boolean;
  stopped: number;
  aborted: number;
  onresult: (e: unknown) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
};
export async function open(
  w = world(),
  ready = "Review checkout",
  url = "http://127.0.0.1",
) {
  const window = new Window({ url });
  const { document } = window;
  document.body.innerHTML = '<div id="root"></div>';
  const mics: Heard[] = [];
  class Recognition {
    lang = "";
    continuous = false;
    stopped = 0;
    aborted = 0;
    onresult() {}
    onerror() {}
    onend() {}
    constructor() {
      mics.push(this);
    }
    start() {}
    stop() {
      this.stopped++;
    }
    abort() {
      this.aborted++;
    }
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
    const list = new Headers(init.headers).get("X-Twiggy-List") ?? undefined;
    w.calls.push({ path, method, body: String(init.body ?? ""), list });
    const reply = w.on[method + " " + path];
    if (!reply) throw Error("Unexpected request " + method + " " + path);
    const value = await reply();
    return value instanceof Response ? value : Response.json(value);
  });
  vi.resetModules();
  const { root } = await import("../frontend/main.js");
  opened.push(async () => {
    root.unmount();
    // React may still have one task queued, which reads the window.
    await new Promise((done) => setImmediate(done));
    await window.happyDOM.close();
  });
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
  const box = () =>
    document.querySelector<HTMLInputElement>(
      'input[aria-label="Message Genie"]',
    )!;
  async function type(message: string) {
    const input = box();
    await see(() => !input.disabled);
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, message);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  }
  async function say(message: string) {
    const input = box();
    await see(() => !input.disabled);
    if (message) await type(message);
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
  await see(() =>
    ready === "Send message"
      ? document.querySelector('button[aria-label="Send message"]') &&
        document.querySelector("aside")
      : button(ready),
  );
  return {
    ...w,
    window,
    document,
    text,
    button,
    see,
    click,
    type,
    say,
    sent,
    mics,
    box,
    close: () => root.unmount(),
  };
}
