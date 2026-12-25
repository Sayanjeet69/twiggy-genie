import { describe, expect, it, vi } from "vitest";
import { catalogue } from "../backend/catalogue/service.js";
import { searchQuery } from "../backend/catalogue/query.js";
import type { Preferences } from "../backend/commerce/input.js";
import { quote, type Line } from "../backend/commerce/rules.js";
import { commerce, mcpCredential } from "../backend/commerce/service.js";
import type { Tx } from "../backend/commerce/store.js";
import { refine } from "../backend/genie/policy.js";
import { turn, type Call } from "../backend/genie/turn.js";
import { mergeSearch } from "../backend/mcp/policy.js";

const at = new Date("2026-12-23T13:00:00+05:30");
const line: Line = {
  dishId: "D0001",
  name: "Dosa",
  quantity: 1,
  unitPrice: 600,
  veg_type: "veg",
  spice_level: 2,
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
const saved: Preferences = {
  diet: "veg",
  exclusions: [],
  city: "Bengaluru",
  lat: null,
  lng: null,
  budget: 500,
};
const bearer = "k".repeat(43);
// Stateful stand-in for the tables checkout touches. Failed calls roll back.
function store() {
  const owner = { ...saved, safety: {} as object, version: 1 };
  const cart = [{ ...line }];
  let row: Record<string, unknown> | undefined;
  const orders: { id: string; version: number; total: number }[] = [];
  type Where = Record<string, unknown>;
  const matches = (w: Where) =>
    !!row &&
    ["tokenHash", "stage", "version", "snapshotHash", "total"].every(
      (k) => w[k] === undefined || w[k] === row![k],
    );
  const tx = {
    $queryRaw: async (parts: TemplateStringsArray) =>
      parts[0].includes("AuthSession")
        ? [{ ...owner, userId: "owner", expiresAt: new Date(+at + 3600000) }]
        : structuredClone(cart),
    checkoutConfirmation: {
      upsert: async ({ create }: { create: Where }) => (row = { ...create }),
      update: async ({ data }: { data: Where }) => (row = { ...row, ...data }),
      findFirst: async ({ where }: { where: Where }) =>
        matches(where) ? { ...row } : null,
      updateMany: async ({ where, data }: { where: Where; data: Where }) => {
        if (!matches(where)) return { count: 0 };
        row = { ...row, ...data };
        return { count: 1 };
      },
    },
    order: {
      create: async ({
        data,
      }: {
        data: { version: number; total: number };
      }) => {
        const o = { id: "order" + orders.length, ...data };
        orders.push(o);
        return o;
      },
      findMany: async () => [],
    },
    cartItem: {
      findUnique: async () => ({ quantity: cart[0].quantity }),
      update: async ({ data }: { data: { quantity: number } }) => {
        cart[0].quantity = data.quantity;
      },
      deleteMany: async () => ({ count: 1 }),
    },
    cart: { update: async () => void owner.version++ },
  } as unknown as Tx;
  const shop = commerce(
    async (fn) => {
      const before = [structuredClone(cart), row, owner.version] as const;
      try {
        return await fn(tx);
      } catch (e) {
        cart.splice(0, cart.length, ...before[0]);
        [, row, owner.version] = before;
        throw e;
      }
    },
    () => at,
  );
  type Reply = {
    stage: string;
    token: string;
    total: number;
    confirmation_id: string;
    warnings: string[];
    extraRequired: boolean;
    overBudget: boolean;
  };
  const rest = (cmd: object) =>
    shop.execute(bearer, cmd) as unknown as Promise<Reply>;
  const mcp = (cmd: object) =>
    shop.execute(
      mcpCredential(bearer),
      cmd,
      "mcp",
    ) as unknown as Promise<Reply>;
  const proof = (r: Reply) => ({
    version: owner.version,
    total: r.total,
    token: r.token,
  });
  return { owner, cart, orders, rest, mcp, proof, row: () => row };
}
const reject = (job: Promise<unknown>, status: number, message = /./) =>
  expect(job).rejects.toMatchObject({
    status,
    message: expect.stringMatching(message),
  });

describe("quote", () => {
  const price = (unitPrice: number, budget: number | null, filters = {}) =>
    quote(
      [{ ...line, unitPrice }],
      { ...saved, budget },
      at,
      15,
      null,
      filters,
    );
  it("needs no extra approval at or below the saved budget", () => {
    for (const q of [price(499, 500), price(500, 500), price(2000, null)]) {
      expect(q).toMatchObject({ overBudget: false, extraRequired: false });
      expect(q.warnings.join()).not.toMatch(/budget/);
    }
  });
  it("warns and asks for one extra approval above the saved budget", () => {
    const q = price(501, 500);
    expect(q).toMatchObject({ overBudget: true, extraRequired: true });
    expect(q.warnings.join()).toMatch(/₹1 over your saved budget of ₹500/);
  });
  it("keeps the approval above ₹2,000 inside a larger budget", () => {
    expect(price(2001, 9000)).toMatchObject({
      overBudget: false,
      extraRequired: true,
    });
  });
  it("keeps an explicit chat limit hard, whatever the saved budget is", () => {
    for (const budget of [null, 100, 9000])
      expect(() => price(600, budget, { maxTotal: 599 })).toThrow(/limit/);
    expect(() => price(600, 9000, { maxPrice: 599 })).toThrow(/restrictions/);
    expect(price(600, 500, { maxTotal: 600 }).overBudget).toBe(true);
  });
});
it("adds an over-budget dish with a warning and still enforces safety", async () => {
  const s = store();
  const r = await s.rest({
    action: "add",
    version: 1,
    dishId: "D0001",
    quantity: 1,
  });
  expect(r.warnings.join()).toMatch(/₹700 over your saved budget of ₹500/);
  for (const [change, message] of [
    [{ veg_type: "nonveg" as const }, /Diet/],
    [{ is_open: false }, /unavailable/],
  ] as const) {
    const t = store();
    Object.assign(t.cart[0], change);
    await reject(
      t.rest({ action: "add", version: 1, dishId: "D0001", quantity: 1 }),
      422,
      message,
    );
  }
});
describe("omitted cart versions", () => {
  const add = { action: "add", dishId: "D0001", quantity: 1 };
  it("uses the locked version for MCP and still rejects a stale one", async () => {
    const s = store();
    s.owner.version = 5;
    const after = await s.mcp(add);
    expect(after).toMatchObject({ version: 6 });
    await s.mcp({ action: "update", dishId: "D0001", quantity: 2 });
    await s.mcp({ action: "remove", dishId: "D0001" });
    expect(s.owner.version).toBe(8);
    for (const action of ["add", "update", "remove"])
      for (const version of [7, 9])
        await reject(
          s.mcp({
            action,
            dishId: "D0001",
            version,
            ...(action === "remove" ? {} : { quantity: 1 }),
          }),
          409,
          /Stale cart version/,
        );
    await reject(s.mcp({ action: "mcpPreview", version: 7 }), 409);
    expect(await s.mcp({ action: "mcpPreview" })).toMatchObject({ version: 8 });
    expect(await s.mcp({ action: "inspect" })).toMatchObject({ version: 8 });
  });
  it("stays required for the browser API", async () => {
    const s = store();
    for (const cmd of [
      add,
      { ...add, action: "update" },
      { action: "remove", dishId: "D0001" },
      { action: "inspect" },
      { action: "preview" },
      { action: "clear" },
    ])
      await expect(s.rest(cmd), cmd.action).rejects.toThrow();
    expect(s.owner.version).toBe(1);
    expect(s.cart[0].quantity).toBe(1);
  });
  it("voids an open confirmation like any other cart change", async () => {
    const s = store();
    const p = await s.mcp({ action: "mcpPreview" });
    await reject(
      s.mcp({ action: "mcpPlace", confirmation_id: p.confirmation_id }),
      403,
    );
    await s.mcp(add);
    await reject(
      s.mcp({
        action: "mcpPlace",
        confirmation_id: p.confirmation_id,
        approveExtra: true,
      }),
      409,
    );
    expect(s.orders).toHaveLength(0);
  });
});
describe("browser checkout over the saved budget", () => {
  it("binds the extra approval to its own single-use stage", async () => {
    const s = store();
    const review = await s.rest({ action: "preview", version: 1 });
    expect(review).toMatchObject({ stage: "REVIEW", extraRequired: true });
    // A flag cannot replace the first approval, and neither token can place.
    for (const cmd of [
      { action: "extra", approveExtra: true },
      { action: "place" },
    ])
      await reject(s.rest({ ...cmd, ...s.proof(review) }), 409);
    const extra = await s.rest({
      action: "confirm",
      ...s.proof(review),
      approve: true,
    });
    expect(extra.stage).toBe("EXTRA");
    // Database rule: a stored EXTRA stage requires a total above ₹2,000.
    expect(s.row()!.stage).toBe("REVIEW");
    await reject(
      s.rest({ action: "confirm", ...s.proof(extra), approve: true }),
      409,
    );
    await reject(s.rest({ action: "place", ...s.proof(extra) }), 409);
    const ready = await s.rest({
      action: "extra",
      ...s.proof(extra),
      approveExtra: true,
    });
    expect(ready.stage).toBe("READY");
    await reject(
      s.rest({ action: "extra", ...s.proof(extra), approveExtra: true }),
      409,
    );
    await s.rest({ action: "place", ...s.proof(ready) });
    expect(s.orders).toHaveLength(1);
  });
  it("covers an over-budget total above ₹2,000 with one extra approval", async () => {
    const s = store();
    s.cart[0].quantity = 4;
    const review = await s.rest({ action: "preview", version: 1 });
    const extra = await s.rest({
      action: "confirm",
      ...s.proof(review),
      approve: true,
    });
    expect(s.row()!.stage).toBe("EXTRA");
    const ready = await s.rest({
      action: "extra",
      ...s.proof(extra),
      approveAbove2000: true,
    });
    expect(ready.stage).toBe("READY");
  });
  it.each(["quantity", "price", "budget"])(
    "rejects an extra approval after the %s changes",
    async (kind) => {
      const s = store();
      const review = await s.rest({ action: "preview", version: 1 });
      const extra = await s.rest({
        action: "confirm",
        ...s.proof(review),
        approve: true,
      });
      const proof = s.proof(extra);
      if (kind === "quantity") s.cart[0].quantity = 2;
      if (kind === "price") s.cart[0].unitPrice = 601;
      if (kind === "budget") s.owner.budget = 550;
      await reject(
        s.rest({ action: "extra", ...proof, approveExtra: true }),
        409,
      );
      expect(s.orders).toHaveLength(0);
    },
  );
});
describe("MCP checkout with only preview_order and place_order", () => {
  const place = (confirmation_id: string, flags = {}) => ({
    action: "mcpPlace",
    confirmation_id,
    ...flags,
  });
  it("places a normal order with one call", async () => {
    const s = store();
    s.owner.budget = 600;
    const p = await s.mcp({ action: "mcpPreview", version: 1 });
    await s.mcp(place(p.confirmation_id));
    expect(s.orders).toHaveLength(1);
  });
  it.each([
    [1, { approveExtra: true }],
    [1, { approveAbove2000: true }],
    [4, { approveExtra: true }],
    [4, { approveAbove2000: true }],
  ])("asks once, then places quantity %s with %j", async (quantity, flags) => {
    const s = store();
    s.cart[0].quantity = quantity;
    const p = await s.mcp({ action: "mcpPreview", version: 1 });
    expect(p).toMatchObject({ extraRequired: true, overBudget: true });
    // The flag alone does not skip the refusal that asks the user.
    const next =
      /Nothing was placed.*over the saved budget.*place_order again with the same confirmation_id and approveExtra: true/;
    await reject(s.mcp(place(p.confirmation_id, flags)), 403, next);
    expect(s.orders).toHaveLength(0);
    await reject(s.mcp(place(p.confirmation_id)), 403, next);
    await reject(s.mcp(place(p.confirmation_id, { approveExtra: false })), 403);
    await s.mcp(place(p.confirmation_id, flags));
    expect(s.orders).toHaveLength(1);
    await reject(s.mcp(place(p.confirmation_id, flags)), 409);
  });
  it("places nothing when the two approval names disagree", async () => {
    const s = store();
    const p = await s.mcp({ action: "mcpPreview", version: 1 });
    await reject(s.mcp(place(p.confirmation_id)), 403);
    for (const approveExtra of [true, false])
      await expect(
        s.mcp(
          place(p.confirmation_id, {
            approveExtra,
            approveAbove2000: !approveExtra,
          }),
        ),
      ).rejects.toThrow();
    expect(s.orders).toHaveLength(0);
  });
  it.each(["quantity", "price", "budget", "limit"])(
    "voids a requested approval when the %s changes",
    async (kind) => {
      const s = store();
      const p = await s.mcp({ action: "mcpPreview", version: 1 });
      await reject(s.mcp(place(p.confirmation_id)), 403);
      if (kind === "quantity") s.cart[0].quantity = 2;
      if (kind === "price") s.cart[0].unitPrice = 601;
      if (kind === "budget") s.owner.budget = 550;
      if (kind === "limit") s.owner.safety = { filters: { maxTotal: 700 } };
      await reject(
        s.mcp(place(p.confirmation_id, { approveExtra: true })),
        409,
      );
      expect(s.orders).toHaveLength(0);
    },
  );
  it("requires a new preview to be asked about again", async () => {
    const s = store();
    const old = await s.mcp({ action: "mcpPreview", version: 1 });
    await reject(s.mcp(place(old.confirmation_id)), 403);
    const fresh = await s.mcp({ action: "mcpPreview", version: 1 });
    await reject(
      s.mcp(place(old.confirmation_id, { approveExtra: true })),
      409,
    );
    await reject(
      s.mcp(place(fresh.confirmation_id, { approveExtra: true })),
      403,
    );
    expect(s.orders).toHaveLength(0);
  });
});
describe("discovery", () => {
  const venue = {
    id: "R001",
    name: "Lotus",
    city: "Bengaluru",
    cuisine: "South Indian",
    rating: 4,
    price_band: 2,
    is_open: true,
    open_hours: "10:00-23:00",
    lat: 12.97,
    lng: 77.59,
    description: "",
    dishes: [900, 400, 500].map((price, i) => ({
      ...line,
      id: "D000" + (i + 1),
      restaurant_id: "R001",
      price,
      rating: price === 900 ? 5 : 3,
    })),
  };
  const service = catalogue(
    async () => [venue] as never,
    () => at,
  );
  it("lists dishes over the saved budget last and labels them", async () => {
    const q = mergeSearch(saved, searchQuery.parse({}));
    const items = (await service.dishes(q))!.items;
    expect(
      items
        .map((d) => d.price)
        .slice(0, 2)
        .sort(),
    ).toEqual([400, 500]);
    expect(items[2].price).toBe(900);
    expect(items[2].explanation.join()).toMatch(/₹400 over your saved budget/);
    expect(items[0].explanation.join()).not.toMatch(/budget/);
  });
  it("still filters by an explicit limit", async () => {
    const q = mergeSearch(saved, searchQuery.parse({ maxTotal: "450" }));
    expect((await service.dishes(q))!.items.map((d) => d.price)).toEqual([400]);
  });
});
describe("Genie", () => {
  const plan = {
    action: "search_dishes" as const,
    dish: "",
    restaurant: "",
    cuisine: "",
  };
  it("treats only a stated budget as a limit", () => {
    expect(
      refine({}, "dosa in Bengaluru", plan, saved).filters.maxTotal,
    ).toBeUndefined();
    expect(
      refine({}, "dosa in Bengaluru under 900", plan, saved).filters.maxTotal,
    ).toBe(900);
  });
  const view = {
    version: 4,
    restaurantId: "R001",
    subtotal: 300,
    items: [
      {
        dishId: "D0001",
        name: "Paneer",
        quantity: 1,
        unitPrice: 300,
        spice_level: 4,
      },
    ],
  };
  const edit = (filters: object, call: Call) =>
    turn(
      { history: [], picks: [], filters },
      "Make it two",
      plan,
      saved,
      4,
      call,
    );
  it("edits past the saved budget with the server warning", async () => {
    const call = vi
      .fn<Call>()
      .mockResolvedValueOnce(view)
      .mockResolvedValueOnce({
        ...view,
        subtotal: 600,
        warnings: ["Total is ₹100 over your saved budget of ₹500."],
      });
    const answer = await edit({}, call);
    expect(answer.text).toMatch(/Cart updated.*over your saved budget/);
  });
  it("refuses an edit past a stated limit", async () => {
    const call = vi.fn<Call>().mockResolvedValueOnce(view);
    expect((await edit({ maxTotal: 599 }, call)).text).toMatch(/exceeds/);
    expect(call).toHaveBeenCalledTimes(1);
  });
});
