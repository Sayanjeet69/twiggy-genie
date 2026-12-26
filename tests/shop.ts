import { createHash } from "node:crypto";
import request from "supertest";
import { createApp } from "../backend/app.js";
import { catalogue } from "../backend/catalogue/service.js";
import type { Preferences } from "../backend/commerce/input.js";
import { commerce, mcpCredential } from "../backend/commerce/service.js";
import type { Tx } from "../backend/commerce/store.js";
import type { Brain } from "../backend/genie/provider.js";
import type { ChatEvent } from "../shared/genie.js";
import { parseCatalogue, readSource } from "../scripts/catalogue.js";
import { index } from "../scripts/eval-score.js";

// The real app, cart rules and original catalogue over an in-memory store.
export const source = parseCatalogue(readSource());
export const rows = index(source);
const at = new Date("2026-12-25T13:00:00+05:30");
export const nobody: Preferences = {
  diet: null,
  exclusions: [],
  budget: null,
  city: "Bengaluru",
  lat: null,
  lng: null,
};
type User = Preferences & {
  id: string;
  safety: unknown;
  version: number;
  cart: Map<string, number>;
};
type Where = { userId: string; dishId?: string; dish?: unknown };
export function openShop(brain: Brain) {
  const users = new Map<string, User>();
  const byId = (id: string) => [...users.values()].find((u) => u.id === id)!;
  const lines = (user: User) =>
    [...user.cart].map(([dishId, quantity]) => {
      const { dish, venue } = rows.get(dishId)!;
      return {
        ...dish,
        dishId,
        quantity,
        unitPrice: dish.price,
        dishRating: dish.rating,
        restaurantRating: venue.rating,
        restaurantId: venue.id,
        restaurantName: venue.name,
        city: venue.city,
        lat: venue.lat,
        lng: venue.lng,
        is_open: venue.is_open,
        open_hours: venue.open_hours,
      };
    });
  const put = async ({
    where,
    data,
  }: {
    where?: { userId_dishId: Where };
    data: { userId?: string; dishId?: string; quantity: number };
  }) => {
    const { userId, dishId } = where?.userId_dishId ?? data;
    byId(userId!).cart.set(dishId!, data.quantity);
  };
  const tx = {
    order: { findMany: async () => [] },
    user: {
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: object;
      }) => void Object.assign(byId(where.id), data),
    },
    cart: {
      update: async ({ where }: { where: { userId: string } }) =>
        void byId(where.userId).version++,
    },
    dish: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        rows.get(where.id)?.dish ?? null,
    },
    cartItem: {
      findUnique: async ({ where }: { where: { userId_dishId: Where } }) => {
        const { userId, dishId } = where.userId_dishId;
        const quantity = byId(userId).cart.get(dishId!);
        return quantity ? { quantity } : null;
      },
      create: put,
      update: put,
      deleteMany: async ({ where }: { where: Where }) => {
        const { cart } = byId(where.userId);
        const gone = where.dishId ? [where.dishId] : [...cart.keys()];
        return { count: gone.filter((id) => cart.delete(id)).length };
      },
    },
    $queryRaw: async (sql: TemplateStringsArray, key: string) => {
      if (sql.join("").includes('"CartItem"')) return lines(byId(key));
      const user = users.get(key);
      if (!user) return [];
      const { id, cart: _, ...rest } = user;
      void _;
      return [{ ...rest, userId: id, expiresAt: new Date(+at + 600000) }];
    },
  } as unknown as Tx;
  const menu = catalogue(
    async ({ city, id }) =>
      source.restaurants
        .filter((r) => (!city || r.city === city) && (!id || id === r.id))
        .map((r) => ({
          ...r,
          dishes: source.dishes.filter((d) => d.restaurant_id === r.id),
        })),
    () => at,
  );
  const shop = commerce(
    // A failed command leaves the store untouched, like a database transaction.
    async (fn) => {
      const before = [...users.values()].map(
        (u) => [u, { ...u, cart: new Map(u.cart) }] as const,
      );
      try {
        return await fn(tx);
      } catch (error) {
        for (const [user, old] of before) Object.assign(user, old);
        throw error;
      }
    },
    () => at,
  );
  const server = createApp(async () => 1, menu, shop, undefined, brain).listen(
    0,
    "127.0.0.1",
  );
  let serial = 0;
  function guest(saved: Partial<Preferences> = {}) {
    const id = "user" + serial++;
    const token = id.padEnd(43, "x");
    const user: User = {
      ...nobody,
      ...saved,
      id,
      safety: {},
      version: 0,
      cart: new Map(),
    };
    for (const t of [token, mcpCredential(token)])
      users.set(createHash("sha256").update(t).digest("hex"), user);
    return { token, user };
  }
  async function chat(token: string, message: string) {
    const r = await request(server)
      .post("/api/chat")
      .set("Authorization", "Bearer " + token)
      .send({ message })
      .expect(200);
    const events: ChatEvent[] = r.text
      .trim()
      .split("\n")
      .map((s: string) => JSON.parse(s));
    const answer = events.find((e) => e.type === "answer");
    return {
      events,
      text: answer?.text ?? "",
      picks: answer?.picks ?? [],
      list: answer?.list,
      change: answer?.change,
      limits: answer?.limits,
      errors: events.filter((e) => e.type === "error"),
      tools: events.flatMap((e) => (e.type === "tool" ? [e.name] : [])),
      planner: events.flatMap((e) => (e.type === "done" ? [e.planner] : []))[0],
    };
  }
  /** The website's cart buttons. `list` names the list shown on that page. */
  async function cart(
    token: string,
    method: "post" | "put" | "delete",
    path: string,
    body: object,
    list?: string,
  ) {
    const agent = request(server);
    const r = agent[method]("/api/cart" + path)
      .set("X-Twiggy", "browser")
      .set("Cookie", "twiggy=" + token);
    if (list) r.set("X-Twiggy-List", list);
    return r.send(body);
  }
  /** Any other call that the website makes, with the browser cookie. */
  const site = (token: string, method: "get" | "post", path: string) => {
    const agent = request(server);
    return agent[method]("/api/" + path)
      .set("X-Twiggy", "browser")
      .set("Cookie", "twiggy=" + token);
  };
  return {
    guest,
    chat,
    cart,
    site,
    shop,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
