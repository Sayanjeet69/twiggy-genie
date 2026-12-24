import express, {
  type RequestHandler,
  type ErrorRequestHandler,
} from "express";
import { z } from "zod";
import type { Commerce } from "./service.js";
import { evaluatorProfile, CommerceError, type Command } from "./input.js";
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
export function commerceRoutes(service: Commerce, chat?: RequestHandler) {
  const router = express.Router();
  const limit = limiter();
  const protect: RequestHandler = (req, res, next) => {
    const local = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
      req.socket.remoteAddress ?? "",
    );
    if (
      (!req.secure && !local) ||
      req.get("sec-fetch-site") === "cross-site" ||
      (req.get("x-forwarded-proto") && req.get("x-forwarded-proto") !== "https")
    )
      throw new CommerceError(403, "Use same-site HTTPS or local loopback.");
    if (req.method !== "GET") limit("write:" + req.ip, 120);
    else limit("read:" + req.ip, 240);
    if (
      (req.headers["transfer-encoding"] ||
        Number(req.headers["content-length"]) > 0) &&
      !req.is("application/json")
    )
      throw new CommerceError(415, "Use application/json.");
    if (Object.keys(req.query).length)
      throw new CommerceError(400, "Query parameters are not supported.");
    next();
  };
  const json = express.json({ limit: "8kb", inflate: false });
  if (chat) router.post("/chat", protect, json, chat);
  router.post("/eval/token", protect, json, async (req, res) => {
    if (req.headers.authorization !== undefined)
      throw new CommerceError(403, "Anonymous creation only.");
    limit("eval:" + req.ip, 60);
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
        limit("create:" + req.ip, 5);
        z.strictObject({}).parse(data);
        res.status(201).json(await service.create());
        return;
      }
      const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(
        req.get("Authorization") ?? "",
      )?.[1];
      if (!token) throw new CommerceError(401, "Authentication required.");
      if (action === "mcp" || action === "renew") {
        z.strictObject({}).parse(data);
        res.json(await service.session(token, action));
        return;
      }
      res.json(
        await service.execute(token, { ...data, ...req.params, action }),
      );
    };
  function add(
    method: "get" | "post" | "put" | "delete",
    path: string,
    action: Command["action"] | "create" | "renew" | "mcp",
  ) {
    router[method](path, protect, json, route(action));
  }
  add("post", "/sessions", "create");
  add("post", "/sessions/current/mcp", "mcp");
  add("post", "/sessions/current/renew", "renew");
  add("delete", "/sessions/current", "logout");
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
  add("get", "/orders/:orderId", "track");
  add("post", "/orders/:orderId/cancel", "cancel");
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
