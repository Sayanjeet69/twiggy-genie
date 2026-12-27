import { createHash, randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../backend/app.js";
import { catalogue } from "../backend/catalogue/service.js";
import type { Preferences } from "../backend/commerce/input.js";
import { commerce, mcpCredential } from "../backend/commerce/service.js";
import type { Tx } from "../backend/commerce/store.js";
import type { Brain } from "../backend/genie/provider.js";
import type { WeatherSource } from "../backend/catalogue/weather.js";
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
  allergiesDeclared?: boolean;
  cart: Map<string, number>;
};
type Where = { userId: string; dishId?: string; dish?: unknown };
type Past = {
  id: string;
  userId: string;
  status: string;
  placedAt: Date;
  cancelledAt: Date | null;
  restaurantId: string;
  restaurant: { cuisine: string };
  total: number;
  etaMinutes: number;
  items: {
    dishId: string;
    name: string;
    quantity: number;
    unitPrice: number;
  }[];
};
export function openShop(brain: Brain, weather?: WeatherSource) {
  const users = new Map<string, User>();
  const orders: Past[] = [];
  /** Every command that reached the real cart rules, in order. */
  const commands: string[] = [];
  /** Makes one command fail, before or after it was stored. */
  const faults = new Map<string, "before" | "after">();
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
    const { cart } = byId(userId!);
    // A swap renames the line and keeps its quantity.
    if (where && data.dishId) {
      cart.set(data.dishId, cart.get(dishId!)!);
      cart.delete(dishId!);
    } else cart.set(dishId!, data.quantity);
  };
  const tx = {
    // There is no way to create an order here, so an attempt fails the test.
    order: {
      findMany: async ({ where }: { where: { userId: string } }) =>
        orders
          .filter((o) => o.userId === where.userId)
          .sort((a, b) => +b.placedAt - +a.placedAt),
      findFirst: async ({ where }: { where: { id: string; userId: string } }) =>
        orders
          .filter((o) => o.id === where.id && o.userId === where.userId)
          .map(({ userId: _, restaurant: __, ...order }) => {
            void _;
            void __;
            return order;
          })[0] ?? null,
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: object;
      }) =>
        void Object.assign(
          orders.find((o) => o.id === where.id)!,
          data,
        ),
    },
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
      const { id, cart: _, allergiesDeclared: __, ...rest } = user;
      void _;
      // The real query turns this column into `exclusions`.
      void __;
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
  const real = commerce(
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
  const shop: typeof real = {
    ...real,
    execute: async (bearer, input, audience) => {
      const { action } = input as { action: string };
      const fault = faults.get(action);
      if (fault === "before") throw Error("Injected failure");
      commands.push(action);
      const result = await real.execute(bearer, input, audience);
      if (fault === "after") throw Error("Injected lost response");
      return result;
    },
  };
  const server = createApp(
    async () => 1,
    menu,
    shop,
    undefined,
    brain,
    undefined,
    { weather },
  ).listen(0, "127.0.0.1");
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
  const post = (token: string, message: string) =>
    request(server)
      .post("/api/chat")
      .set("Authorization", "Bearer " + token)
      .send({ message });
  /** An earlier order of one dish, placed this many minutes ago. */
  function past(user: User, dishId: string, minutes: number) {
    const { dish, venue } = rows.get(dishId)!;
    const { name, price } = dish;
    const id = randomUUID();
    orders.push({
      id,
      userId: user.id,
      status: "PLACED",
      placedAt: new Date(+at - minutes * 60000),
      cancelledAt: null,
      restaurantId: venue.id,
      restaurant: { cuisine: venue.cuisine },
      total: price,
      etaMinutes: 40,
      items: [{ dishId, name, quantity: 1, unitPrice: price }],
    });
    return id;
  }
  async function chat(token: string, message: string) {
    const r = await post(token, message).expect(200);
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
      move: answer?.move,
      guess: answer?.guess,
      resume: answer?.resume,
      limits: answer?.limits,
      quote: answer?.quote,
      weather: answer?.weather,
      orderId: answer?.orderId,
      errors: events.filter((e) => e.type === "error"),
      tools: events.flatMap((e) => (e.type === "tool" ? [e.name] : [])),
      planner: events.flatMap((e) => (e.type === "done" ? [e.planner] : []))[0],
      busy: events.find((e) => e.type === "done")?.busy,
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
    past,
    orders,
    commands,
    faults,
    post,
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
