import { tracking } from "./events.js";
import express, {
  type RequestHandler,
  type Response,
  type ErrorRequestHandler,
} from "express";
import { peer } from "../network.js";
import type { Placed } from "../../shared/genie.js";
import { browserTag, digest } from "./auth.js";
import { secret } from "./input.js";
import { searchQuery, restaurantId } from "../catalogue/query.js";
import type { Catalogue } from "../catalogue/service.js";
import type { City, WeatherSource } from "../catalogue/weather.js";
import { z } from "zod";
import type { Commerce } from "./service.js";
import {
  evaluatorProfile,
  CommerceError,
  type Command,
  type Preferences,
} from "./input.js";
import { location } from "./rules.js";
import { LocationError } from "../catalogue/delivery.js";

export function limiter() {
  const buckets = new Map<string, number>();
  let reset = Date.now() + 60000;
  return (key: string, max: number) => {
    if (Date.now() >= reset) {
      buckets.clear();
      reset = Date.now() + 60000;
    }
    const count = buckets.get(key) ?? 0;
    if (count >= max || (!count && buckets.size >= 10000))
      throw new CommerceError(429, "Rate limit exceeded. Retry in one minute.");
    buckets.set(key, count + 1);
  };
}
export function commerceRoutes(
  service: Commerce,
  chat?: {
    handler: RequestHandler;
    follow(token: string, list: string, from: unknown, result: object): void;
    restart(token: string): Promise<() => void>;
    saved(token: string): Promise<object>;
    settled(token: string, order?: Placed): Promise<void>;
  },
  origin?: string,
  catalogue?: Catalogue,
  shutdown?: AbortSignal,
  weather?: WeatherSource,
) {
  const secure = !!origin || process.env.NODE_ENV === "production";
  const name = secure ? "__Host-twiggy" : "twiggy";
  const options = {
    httpOnly: true,
    secure,
    sameSite: "strict" as const,
    path: "/",
  };
  function setSession(
    res: Response,
    session: { token: string; expiresAt: Date },
  ) {
    res.cookie(name, session.token, { ...options, expires: session.expiresAt });
    res.set("X-Twiggy-Context", browserTag(session.token));
  }
  const router = express.Router();
  const limit = limiter();
  const protect: RequestHandler = (req, res, next) => {
    const client = peer(req);
    if (
      (!client.secure && !client.local) ||
      req.get("sec-fetch-site") === "cross-site" ||
      (req.get("x-forwarded-proto") && req.get("x-forwarded-proto") !== "https")
    )
      throw new CommerceError(403, "Use same-site HTTPS or local loopback.");
    const cookie = req.headers.cookie
      ?.split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith(name + "="))
      ?.slice(name.length + 1);
    const auth = req.headers.authorization;
    const browser =
      auth === undefined &&
      (cookie !== undefined || req.get("X-Twiggy") === "browser");
    if (browser || /^\/auth\/(register|login|guest)$/i.test(req.path)) {
      const host = req.get("host") ?? "";
      const expected = origin ?? (secure ? "https" : "http") + "://" + host;
      if (
        req.get("X-Twiggy") !== "browser" ||
        (req.get("origin") !== undefined && req.get("origin") !== expected) ||
        (req.get("sec-fetch-site") &&
          req.get("sec-fetch-site") !== "same-origin") ||
        (origin && host !== new URL(origin).host) ||
        (!origin && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)) ||
        (secure && !client.secure)
      )
        throw new CommerceError(403, "Same-origin browser required.");
      if (browser && secret.safeParse(cookie).success) {
        res.locals.browser = cookie;
        const tag = browserTag(cookie!);
        if (req.get("X-Twiggy-Context") && req.get("X-Twiggy-Context") !== tag)
          throw new CommerceError(401, "Browser session changed. Reload.");
        res.set("X-Twiggy-Context", tag);
      }
    }
    if (req.method !== "GET") limit("write:" + client.ip, 120);
    else limit("read:" + client.ip, 240);
    if (
      (req.headers["transfer-encoding"] ||
        Number(req.headers["content-length"]) > 0) &&
      !req.is("application/json")
    )
      throw new CommerceError(415, "Use application/json.");
    if (
      req.path !== "/discover" &&
      !/^\/groups\/[^/]+\/menu$/.test(req.path) &&
      Object.keys(req.query).length
    )
      throw new CommerceError(400, "Query parameters are not supported.");
    next();
  };
  const json = express.json({ limit: "8kb", inflate: false });
  router.post("/auth/guest", protect, json, async (req, res) => {
    if (
      req.get("X-Twiggy") !== "browser" ||
      req.headers.authorization !== undefined
    )
      throw new CommerceError(403, "Browser session required.");
    z.strictObject({}).parse(req.body);
    if (res.locals.browser) {
      try {
        await service.execute(res.locals.browser, { action: "me" });
        res.json({ ok: true });
        return;
      } catch (e) {
        if (!(e instanceof CommerceError && e.status === 401)) throw e;
      }
    }
    limit("create:" + peer(req).ip, 5);
    setSession(res, await service.create());
    res.status(201).json({ ok: true });
  });
  for (const action of ["login", "register"] as const)
    router.post("/auth/" + action, protect, json, async (req, res) => {
      limit(action + ":" + peer(req).ip, action === "login" ? 12 : 6);
      if (
        req.get("X-Twiggy") !== "browser" ||
        req.headers.authorization !== undefined
      )
        throw new CommerceError(403, "Browser session required.");
      if (typeof req.body?.email === "string")
        limit(
          action + ":email:" + digest(req.body.email.trim().toLowerCase()),
          6,
        );
      setSession(
        res,
        await service.authenticate(action, req.body, res.locals.browser),
      );
      res.status(action === "register" ? 201 : 200).json({ ok: true });
    });
  if (catalogue)
    router.get("/discover", protect, async (req, res) => {
      if (!res.locals.browser) throw new CommerceError(401, "Sign in first.");
      const { menuId, ...filters } = req.query;
      const id = restaurantId.optional().parse(menuId);
      const { q, memory } = await service.discovery(
        res.locals.browser,
        searchQuery.parse(filters),
        !!id,
      );
      const result = await catalogue.dishes(q, id, memory);
      if (!result) throw new CommerceError(404, "Restaurant not found.");
      if (result.restaurant && q.city && result.restaurant.city !== q.city)
        throw new CommerceError(422, "Menu outside your delivery city.");
      res.json(result);
    });
  // The city is the saved one. The caller cannot choose what is looked up.
  router.get("/weather", protect, async (_req, res) => {
    if (!res.locals.browser) throw new CommerceError(401, "Sign in first.");
    const { preferences } = (await service.execute(res.locals.browser, {
      action: "preferences",
    })) as { preferences: Preferences };
    const place = location(preferences)?.city ?? preferences.city;
    res.json({
      weather: (place && (await weather?.(place as City))) || null,
    });
  });
  if (chat) {
    router.post("/chat", protect, json, chat.handler);
    router.get("/chat/saved", protect, async (_req, res) => {
      const token: string | undefined = res.locals.browser;
      if (!token) throw new CommerceError(401, "Sign in first.");
      await service.execute(token, { action: "me" });
      res.json(await chat.saved(token));
    });
  }
  router.post("/eval/token", protect, json, async (req, res) => {
    if (req.headers.authorization !== undefined)
      throw new CommerceError(403, "Anonymous creation only.");
    limit("eval:" + peer(req).ip, 60);
    const profile = evaluatorProfile.parse(req.body);
    const { token } = await service.create(profile);
    res.json({ token });
  });
  const body = z.record(z.string(), z.unknown());
  const route =
    (action: Command["action"] | "create" | "renew" | "mcp"): RequestHandler =>
    async (req, res) => {
      const data = body.parse(req.body ?? {});
      if ("action" in data || Object.keys(req.params).some((k) => k in data))
        throw new CommerceError(400, "Unexpected request fields.");
      if (action === "create") {
        if (req.headers.authorization !== undefined)
          throw new CommerceError(403, "Anonymous creation only.");
        limit("create:" + peer(req).ip, 5);
        z.strictObject({}).parse(data);
        res.status(201).json(await service.create());
        return;
      }
      const token: string | undefined =
        res.locals.browser ??
        /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(
          req.get("Authorization") ?? "",
        )?.[1];
      if (!token) throw new CommerceError(401, "Authentication required.");
      if (action === "mcp" || action === "renew") {
        z.strictObject({}).parse(data);
        const next = await service.session(token, action);
        if (action === "renew" && res.locals.browser) {
          setSession(res, next);
          res.json({ expiresAt: next.expiresAt });
          return;
        }
        res.json(next);
        return;
      }
      // A chat that is still answering must not outlive its own reset.
      const forget =
        action === "newChat" ? await chat?.restart(token) : undefined;
      const result = await service.execute(token, {
        ...data,
        ...req.params,
        action,
      });
      forget?.();
      if (action === "place" || action === "switchCity")
        await chat
          ?.settled(token, action === "place" ? (result as Placed) : undefined)
          .catch(() => {});
      const list = req.get("X-Twiggy-List");
      if (
        list &&
        res.locals.browser &&
        ["add", "update", "remove", "clear"].includes(action)
      )
        chat?.follow(token, list, data.version, result);
      if (action === "logout" && res.locals.browser)
        res.clearCookie(name, options);
      res.status(action === "addAddress" ? 201 : 200).json(result);
    };
  function add(
    method: "get" | "post" | "put" | "delete",
    path: string,
    action: Command["action"] | "create" | "renew" | "mcp",
  ) {
    router[method](path, protect, json, route(action));
  }
  add("get", "/auth/me", "me");
  add("post", "/auth/logout", "logout");
  add("get", "/orders", "history");
  add("get", "/addresses", "addresses");
  add("post", "/addresses", "addAddress");
  add("put", "/addresses/:id", "editAddress");
  add("delete", "/addresses/:id", "deleteAddress");
  add("post", "/addresses/:id/select", "selectAddress");
  add("post", "/sessions", "create");
  add("post", "/sessions/current/mcp", "mcp");
  add("post", "/sessions/current/renew", "renew");
  add("delete", "/sessions/current", "logout");
  add("post", "/restrictions", "restriction");
  add("post", "/city", "switchCity");
  add("post", "/chat/new", "newChat");
  add("post", "/limits/remove", "dropLimit");
  add("get", "/preferences", "preferences");
  add("put", "/preferences", "save");
  add("get", "/cart", "cart");
  add("post", "/cart/items", "add");
  add("put", "/cart/items/:dishId", "update");
  add("delete", "/cart/items/:dishId", "remove");
  add("delete", "/cart", "clear");
  add("post", "/checkout/preview", "preview");
  add("post", "/checkout/confirm", "confirm");
  add("post", "/checkout/confirm-high", "extra");
  add("post", "/orders", "place");
  router.get("/orders/:id/events", protect, tracking(service, 10000, shutdown));
  add("get", "/orders/:orderId", "track");
  add("post", "/orders/:orderId/cancel", "cancel");
  // Group orders exist only for a signed-in browser. No bearer or MCP credential
  // reaches them, so no assistant can join, change or place one.
  const { groups } = service;
  function group(
    method: "get" | "post" | "put",
    path: string,
    handle: (
      token: string,
      body: Record<string, unknown>,
      params: { id: string; action: string; dishId: string },
      query: unknown,
    ) => Promise<object>,
    status = 200,
  ) {
    router[method](path, protect, json, async (req, res) => {
      const token: string | undefined = res.locals.browser;
      if (!token) throw new CommerceError(401, "Sign in first.");
      if (path === "/groups/invitation" || path === "/groups/join")
        limit("invite:" + digest(token), 20);
      const data = body.parse(req.body ?? {});
      const params = req.params as {
        id: string;
        action: string;
        dishId: string;
      };
      if (Object.keys(params).some((k) => k !== "id" && k in data))
        throw new CommerceError(400, "Unexpected request fields.");
      if (params.id !== undefined) z.uuid().parse(params.id);
      res.status(status).json(await handle(token, data, params, req.query));
    });
  }
  group("get", "/groups", (t) => groups.list(t));
  group("post", "/groups", (t, data) => groups.create(t, data), 201);
  group("post", "/groups/invitation", (t, data) => groups.invitation(t, data));
  group("post", "/groups/join", (t, data) => groups.join(t, data));
  group("get", "/groups/:id", (t, _, { id }) => groups.get(t, id));
  if (catalogue)
    group("get", "/groups/:id/menu", async (t, _, { id }, query) => {
      const { q, restaurantId } = await groups.menu(t, id, query);
      const found = await catalogue.dishes(q, restaurantId);
      return found ?? { items: [] };
    });
  group("put", "/groups/:id/items/:dishId", (t, data, { id, dishId }) =>
    groups.put(t, id, { ...data, dishId }),
  );
  group("post", "/groups/:id/checkout", (t, data, { id }) =>
    groups.checkout(t, id, data),
  );
  group("post", "/groups/:id/:action", (t, data, { id, action }) =>
    groups.act(t, id, { ...data, action }),
  );
  const errors: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof CommerceError)
      res.status(err.status).json({ error: err.message });
    else if (err instanceof LocationError)
      res
        .status(422)
        .json({ error: "Location outside the selected delivery area." });
    else if (
      err instanceof z.ZodError ||
      err instanceof URIError ||
      err.type === "entity.parse.failed"
    )
      res.status(400).json({ error: "Invalid request fields or JSON." });
    else if (err.type === "entity.too.large")
      res.status(413).json({ error: "Body too large." });
    else if (err.status === 415)
      res.status(415).json({ error: "Unsupported encoding." });
    else res.status(503).json({ error: "Commerce temporarily unavailable." });
  };
  router.use(errors);
  return router;
}
