import type { RequestHandler } from "express";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import type { Catalogue } from "../catalogue/service.js";
import type { Commerce } from "../commerce/service.js";
import { CommerceError } from "../commerce/input.js";
import { limiter } from "../commerce/routes.js";
import { toolsFor } from "./tools.js";

const maxRequestBodySize = 16384;
export function mcpEndpoint(
  shop: Commerce,
  catalogue: Catalogue,
  publicOrigin?: string,
  blocked?: (token: string) => boolean,
): RequestHandler {
  const limit = limiter();
  return async (req, res) => {
    res.set({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Authorization, Origin",
    });
    const host = req.get("host")?.toLowerCase() ?? "";
    const loopback = ["::1", "127.0.0.1", "::ffff:127.0.0.1"].includes(
      req.socket.remoteAddress ?? "",
    );
    const local =
      !publicOrigin &&
      loopback &&
      /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/.test(host);
    const origin = local ? "http://" + host : publicOrigin;
    // Express listens on loopback. Only a local TLS proxy may assert forwarded HTTPS.
    const secure =
      req.secure || (loopback && req.get("x-forwarded-proto") === "https");
    if (
      !origin ||
      (!local && (!secure || origin !== "https://" + host)) ||
      (req.headers.origin !== undefined && req.headers.origin !== origin) ||
      req.get("sec-fetch-site") === "cross-site" ||
      (req.headers["x-forwarded-proto"] !== undefined && !secure)
    ) {
      res.sendStatus(403);
      return;
    }
    if (req.method !== "POST") {
      res.set("Allow", "POST").sendStatus(405);
      return;
    }
    if (req.originalUrl.includes("?")) {
      res.sendStatus(400);
      return;
    }
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(
      req.get("authorization") ?? "",
    )?.[1];
    delete req.headers.authorization;
    delete req.headers.cookie;
    const unauthorized = () =>
      res.set("WWW-Authenticate", 'Bearer realm="twiggy"').sendStatus(401);
    if (!token) {
      unauthorized();
      return;
    }
    if (!req.is("application/json") || req.headers["content-encoding"]) {
      res.sendStatus(415);
      return;
    }
    try {
      limit("mcp:" + req.ip, 120);
      const identity = await shop.execute(token, { action: "preferences" });
      if (!("preferences" in identity) || !identity.preferences)
        throw Error("Missing preferences");
      const { preferences, version } = identity;
      const handler = createMcpHandler(
        () =>
          toolsFor(
            catalogue,
            preferences,
            version,
            (cmd) => shop.execute(token, cmd),
            () => !!blocked?.(token),
          ),
        {
          legacy: "stateless",
          responseMode: "json",
          maxRequestBodySize,
          logger: {},
          maxSubscriptions: 0,
        },
      );
      try {
        await toNodeHandler(
          {
            fetch: async (request, options) => {
              const response = await handler.fetch(request, options);
              response.headers.set("Cache-Control", "no-store, no-transform");
              return response;
            },
          },
          { maxRequestBodySize },
        )(req, res);
      } finally {
        await handler.close();
      }
    } catch (err) {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (err instanceof CommerceError && err.status === 401) unauthorized();
      else if (err instanceof CommerceError && err.status === 429)
        res.sendStatus(429);
      else res.sendStatus(503);
    }
  };
}
