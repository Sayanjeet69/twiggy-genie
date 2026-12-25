import { expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../backend/app.js";
import { Allergen } from "../database/generated/enums.js";
import { command, prefs, type Preferences } from "../backend/commerce/input.js";
import { commerce } from "../backend/commerce/service.js";
import {
  quote,
  subtotal,
  statusAt,
  type Line,
} from "../backend/commerce/rules.js";
import type { Tx } from "../backend/commerce/store.js";

const at = new Date("2026-12-23T13:00:00+05:30");
const item: Line = {
  spice_level: 1,
  dishId: "D0001",
  name: "Dosa",
  quantity: 2,
  unitPrice: 1000,
  veg_type: "veg",
  jain_friendly: true,
  allergens: [],
  prep_minutes: 10,
  restaurantId: "R001",
  restaurantName: "Lotus",
  city: "Bengaluru",
  lat: 12.97,
  lng: 77.59,
  is_open: true,
  open_hours: "10:00-23:00",
};
const profile: Preferences = {
  diet: null,
  exclusions: null,
  city: null,
  lat: null,
  lng: null,
  budget: null,
};
function preview(
  line: Partial<Line> = {},
  preferences: Partial<Preferences> = {},
  eta: number | null = null,
) {
  return quote(
    [{ ...item, ...line }],
    { ...profile, ...preferences },
    at,
    15,
    eta,
  );
}
it("binds exact line totals, prices and safety warnings without invented costs", () => {
  const view = preview();
  expect(view).toMatchObject({
    subtotal: 2000,
    total: 2000,
    confirmationRequired: true,
    extraRequired: false,
    items: [{ dishId: "D0001", unitPrice: 1000, quantity: 2, lineTotal: 2000 }],
    eta: { kind: "unknown", minutes: null },
  });
  expect(view.warnings).toContain("Allergy information not provided.");
  expect(preview({ quantity: 1, unitPrice: 2001 }).extraRequired).toBe(true);
  expect(preview({}, { exclusions: [] }).warnings).not.toContain(
    "Allergy information not provided.",
  );
});
it.each(Object.values(Allergen))("rejects excluded allergen %s", (a) => {
  expect(() => preview({ allergens: [a] }, { exclusions: [a] })).toThrow(
    /Allergen/,
  );
});
it("requires both vegetarian and Jain flags", () => {
  expect(() => preview({ veg_type: "egg" }, { diet: "veg" })).toThrow(/Diet/);
  expect(() => preview({ veg_type: "nonveg" }, { diet: "jain" })).toThrow(
    /Diet/,
  );
  expect(() => preview({ jain_friendly: false }, { diet: "jain" })).toThrow(
    /Diet/,
  );
  expect(preview({}, { diet: "nonveg" }).total).toBe(2000);
  expect(preview({}, { diet: "jain" }).total).toBe(2000);
});
it.each([-1, 0, 1.5, 101, Number.MAX_SAFE_INTEGER])(
  "blocks quantity %s",
  (quantity) => {
    expect(() => preview({ quantity })).toThrow();
    expect(
      command.safeParse({
        action: "add",
        dishId: "D0001",
        quantity,
        version: 1,
      }).success,
    ).toBe(false);
  },
);
it("rejects overflow and non-positive or fractional prices", () => {
  for (const unitPrice of [0, -1, 0.5, 2147483647])
    expect(() => preview({ unitPrice })).toThrow();
  expect(() =>
    subtotal([item, { unitPrice: 2147483647, quantity: 1 }]),
  ).toThrow();
  expect(preview({}, { budget: 1999 })).toMatchObject({
    total: 2000,
    overBudget: true,
    extraRequired: true,
  });
  expect(preview({}, { budget: 2000 }).extraRequired).toBe(false);
});
it("requires available single restaurant and nonempty cart", () => {
  expect(() => quote([], profile, at, 15, null)).toThrow(/empty/);
  expect(() =>
    quote([item, { ...item, restaurantId: "R002" }], profile, at, 15, null),
  ).toThrow(/restaurant/);
  expect(() => preview({ is_open: false })).toThrow(/unavailable/);
  // Listed hours are informational. Only is_open blocks an order.
  expect(preview({ open_hours: "18:00-02:00" }).total).toBe(2000);
});
it("uses slowest preparation time and checks the selected city and ETA", () => {
  expect(() => preview({}, { city: "Mumbai" })).toThrow();
  expect(() =>
    preview({}, { city: "Delhi", lat: 12.97, lng: 77.59 }),
  ).toThrow();
  expect(() => preview({}, {}, 15)).toThrow(/coordinates/);
  expect(() => preview({}, { lat: 12.97, lng: 77.59 }, 9)).toThrow(/limit/);
  expect(
    quote(
      [item, { ...item, prep_minutes: 30 }],
      { ...profile, lat: 12.97, lng: 77.59 },
      at,
      15,
      30,
    ).eta.minutes,
  ).toBe(30);
  expect(prefs.safeParse({ ...profile, lat: 5 }).success).toBe(false);
});
it("advances on precise boundaries without reversing terminal states", () => {
  for (const [seconds, state] of [
    [0, "PLACED"],
    [59, "PLACED"],
    [60, "ACCEPTED"],
    [119, "ACCEPTED"],
    [120, "PREPARING"],
    [899, "PREPARING"],
    [900, "OUT_FOR_DELIVERY"],
    [1800, "DELIVERED"],
  ] as const)
    expect(statusAt("PLACED", at, new Date(+at + seconds * 1000))).toBe(state);
  expect(statusAt("ACCEPTED", at, at)).toBe("ACCEPTED");
  expect(statusAt("CANCELLED", at, new Date(+at + 7200000))).toBe("CANCELLED");
  expect(statusAt("DELIVERED", at, at)).toBe("DELIVERED");
});
it.each([false, true])(
  "sets protected browser cookies (HTTPS %s) and enforces CSRF",
  async (secure) => {
    const mock = commerce((fn) =>
      fn({ user: { create: async () => ({ id: "guest" }) } } as unknown as Tx),
    );
    const origin = secure
      ? "https://shop.example.test"
      : "http://localhost:5173";
    const browser = createApp(
      async () => 1,
      undefined,
      mock,
      secure ? origin : undefined,
    );
    const post = () =>
      request(browser)
        .post("/api/auth/guest")
        .set("Host", new URL(origin).host)
        .set("X-Twiggy", "browser");
    const valid = post().set("Origin", origin);
    if (secure) valid.set("X-Forwarded-Proto", "https");
    const response = await valid.send({}).expect(201);
    expect(response.body).toEqual({ ok: true });
    const cookie = response.headers["set-cookie"][0];
    for (const attr of ["HttpOnly", "SameSite=Strict", "Path=/", "Expires="])
      expect(cookie.includes(attr)).toBe(true);
    expect(cookie.includes("Secure")).toBe(secure);
    expect(cookie.startsWith("__Host-")).toBe(secure);
    await post()
      .set("Origin", "https://foreign.example.test")
      .set("X-Forwarded-Proto", "https")
      .send({})
      .expect(403);
    await request(browser)
      .post("/api/auth/logout")
      .set("Cookie", cookie.split(";")[0])
      .send({})
      .expect(403);
  },
);
it("rejects invalid registration before database work", async () => {
  for (const input of [
    { email: "bad", password: "x".repeat(16) },
    { email: "a@example.test", password: "short" },
    { email: "a@example.test", password: "x".repeat(129) },
    { email: "a@example.test", password: "x".repeat(16), admin: true },
  ]) {
    await request(api())
      .post("/api/auth/register")
      .set("X-Twiggy", "browser")
      .send(input)
      .expect(400);
  }
});
const fake = "k".repeat(43);
async function approvedFixture() {
  let current = { ...item };
  let confirmation: Record<string, unknown> = {};
  const consume = vi.fn(
    async ({ where }: { where: { stage: string; tokenHash: string } }) => {
      if (
        where.stage !== confirmation.stage ||
        where.tokenHash !== confirmation.tokenHash
      )
        return { count: 0 };
      confirmation = { ...confirmation, stage: "USED" };
      return { count: 1 };
    },
  );
  const insert = vi.fn(async () => ({ id: "fixture" }));
  const tx = {
    order: { create: insert },
    cartItem: { deleteMany: vi.fn() },
    cart: { update: vi.fn() },
    $queryRaw: async (parts: TemplateStringsArray) =>
      parts[0].includes("AuthSession")
        ? [
            {
              ...profile,
              userId: "owner",
              safety: {},
              version: 1,
              expiresAt: new Date(+at + 3600000),
            },
          ]
        : [current],
    checkoutConfirmation: {
      upsert: async ({ create }: { create: Record<string, unknown> }) => {
        confirmation = create;
      },
      update: async ({ data }: { data: Record<string, unknown> }) => {
        confirmation = { ...confirmation, ...data };
      },
      findFirst: async ({ where }: { where: { tokenHash: string } }) =>
        where.tokenHash === confirmation.tokenHash ? confirmation : null,
      updateMany: consume,
    },
  } as unknown as Tx;
  const shop = commerce(
    (fn) => fn(tx),
    () => at,
  );
  const review = await shop.execute(fake, { action: "preview", version: 1 });
  if (!("token" in review)) throw Error("missing review");
  const confirm = {
    action: "confirm",
    version: 1,
    total: 2000,
    approve: true,
    token: review.token,
  };
  const ready = await shop.execute(fake, confirm);
  if (!("token" in ready)) throw Error("missing approval");
  await expect(shop.execute(fake, confirm)).rejects.toMatchObject({
    status: 409,
  });
  const place = {
    action: "place",
    version: 1,
    total: 2000,
    token: ready.token,
  };
  return {
    shop,
    place,
    consume,
    insert,
    change: (line: Line) => {
      current = line;
    },
  };
}
it("rechecks price, availability and metadata before consuming a ready credential", async () => {
  const { shop, place, consume, change } = await approvedFixture();
  change({ ...item, unitPrice: 1001 });
  await expect(shop.execute(fake, place)).rejects.toMatchObject({
    status: 409,
  });
  change({ ...item, is_open: false });
  await expect(shop.execute(fake, place)).rejects.toMatchObject({
    status: 422,
  });
  change({ ...item, allergens: ["peanut"] });
  await expect(shop.execute(fake, place)).rejects.toMatchObject({
    status: 409,
  });
  expect(consume).not.toHaveBeenCalled();
});
it("permits one insert when two callers race past the same READY read", async () => {
  // Deliberately omit the cart lock to exercise the independent conditional update.
  const { shop, place, consume, insert } = await approvedFixture();
  const outcomes = await Promise.allSettled([
    shop.execute(fake, place),
    shop.execute(fake, place),
  ]);
  expect(consume).toHaveBeenCalledTimes(2);
  expect(insert).toHaveBeenCalledTimes(1);
  expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
  expect(outcomes.find((o) => o.status === "rejected")?.reason).toMatchObject({
    status: 409,
  });
});
function api() {
  const unavailable = vi.fn(async () => {
    throw Error("internal credential and SQL");
  });
  return createApp(async () => 1, undefined, commerce(unavailable));
}
it("issues independent opaque credentials and stores only digests", async () => {
  const create = vi.fn(async () => ({ id: "fixture" }));
  const tx = { user: { create } } as unknown as Tx;
  const service = commerce(
    (fn) => fn(tx),
    () => at,
  );
  const a = await service.create();
  const b = await service.create();
  expect(a.token.length).toBe(43);
  expect(a.token === b.token).toBe(false);
  expect(JSON.stringify(create.mock.calls).includes(a.token)).toBe(false);
  expect(+a.expiresAt - +at).toBe(86400000);
});
it("does not accept user IDs or tokens via URL or client-controlled prices", async () => {
  const app = api();
  await request(app).get("/api/cart").expect(401);
  await request(app).get("/api/cart?token=test").expect(400);
  for (const extra of [
    { price: 1 },
    { userId: "a" },
    { action: "clear" },
    { exclusions: [] },
  ]) {
    await request(app)
      .post("/api/cart/items")
      .set("Authorization", "Bearer " + fake)
      .send({ dishId: "D0001", quantity: 1, version: 0, ...extra })
      .expect(400);
  }
});
it("requires approval booleans, version, total and a credential", async () => {
  const app = api();
  for (const [path, data] of [
    ["checkout/confirm", { approve: "yes" }],
    ["checkout/confirm-high", { approve: true }],
    ["orders", { token: "fake" }],
    ["orders", { version: null }],
    ["orders", { total: 0 }],
  ] as const) {
    await request(app)
      .post("/api/" + path)
      .set("Authorization", "Bearer " + fake)
      .send({ total: 2001, version: 1, token: fake, ...data })
      .expect(400);
  }
});
it("rejects malformed or oversized JSON and unsafe transport and sanitizes failures", async () => {
  const app = api();
  await request(app).post("/api/sessions").type("json").send("{").expect(400);
  await request(app)
    .post("/api/sessions")
    .type("text")
    .send("untrusted")
    .expect(415);
  await request(app)
    .post("/api/sessions")
    .send({ x: "x".repeat(9000) })
    .expect(413);
  await request(app)
    .post("/api/sessions")
    .set("Sec-Fetch-Site", "cross-site")
    .expect(403);
  await request(app)
    .post("/api/sessions")
    .set("X-Forwarded-Proto", "http")
    .expect(403);
  await request(app)
    .get("/api/cart")
    .set("Authorization", "Bearer " + fake)
    .expect(503, { error: "Commerce temporarily unavailable." })
    .expect("Cache-Control", "no-store");
});
it("limits identity creation attempts", async () => {
  const app = api();
  for (let i = 0; i < 5; i++)
    await request(app).post("/api/sessions").send({ userId: 1 }).expect(400);
  await request(app).post("/api/sessions").send({}).expect(429);
});

it.each(["veg", "egg", "nonveg"] as const)(
  "checks eggetarian and unrestricted compatibility for %s",
  (veg_type) => {
    const line = { veg_type };
    expect(preview(line, { diet: "nonveg" }).total).toBe(2000);
    if (veg_type === "nonveg")
      expect(() => preview(line, { diet: "eggetarian" })).toThrow(/Diet/);
    else expect(preview(line, { diet: "eggetarian" }).total).toBe(2000);
    if (veg_type !== "veg")
      expect(() => preview(line, { diet: "veg" })).toThrow(/Diet/);
  },
);
it("egg exclusion overrides eggetarian permission", () => {
  expect(() =>
    preview(
      { veg_type: "egg", allergens: ["egg"] },
      { diet: "eggetarian", exclusions: ["egg"] },
    ),
  ).toThrow(/Allergen/);
});
