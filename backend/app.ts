import express, { type Response, type ErrorRequestHandler } from "express";
import { LocationError } from "./catalogue/delivery.js";
import type { Catalogue } from "./catalogue/service.js";
import type { WeatherSource } from "./catalogue/weather.js";
import {
  menuQuery,
  restaurantId,
  restaurantQuery,
  searchQuery,
} from "./catalogue/query.js";
import { ZodError } from "zod";
import { parse } from "node:querystring";
import type { Status } from "../shared/status.js";
import type { Commerce } from "./commerce/service.js";
import { CommerceError } from "./commerce/input.js";
import { commerceRoutes, limiter } from "./commerce/routes.js";
import { mcpEndpoint } from "./mcp/http.js";
import { frontend } from "./frontend.js";
import { peer, type TrustedProxy } from "./network.js";
import { chat } from "./genie/chat.js";
import type { Brain } from "./genie/provider.js";
export function createApp(
  check: () => Promise<unknown>,
  service?: Catalogue,
  shop?: Commerce,
  publicOrigin?: string,
  brain?: Brain,
  shutdown?: AbortSignal,
  site: { proxy?: TrustedProxy; web?: string; weather?: WeatherSource } = {},
) {
  const app = express();
  app.disable("x-powered-by");
  app.set("json escape", true);
  app.set("trusted proxy", site.proxy);
  app.set("query parser", (input: string) =>
    parse(input, "&", "=", { maxKeys: 0 }),
  );
  app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/api/health", (_, res: Response<Status>) => {
    res.json({ status: "ok" });
  });
  app.get("/api/ready", async (_, res: Response<Status>) => {
    try {
      await check();
      res.json({ status: "ready" });
    } catch {
      res.status(503).json({ status: "unavailable" });
    }
  });
  if (service) {
    // Anonymous reads only. Genie and /mcp call the service, not these routes.
    const limit = limiter();
    app.get(
      ["/api/restaurants", "/api/restaurants/:id/menu", "/api/dishes/search"],
      (req, _res, next) => {
        limit("catalogue:" + peer(req).ip, 120);
        next();
      },
    );
    app.get("/api/restaurants", async (req, res) => {
      res.json(await service.list(restaurantQuery.parse(req.query)));
    });
    app.get("/api/restaurants/:id/menu", async (req, res) => {
      const data = await service.dishes(
        menuQuery.parse(req.query),
        restaurantId.parse(req.params.id),
      );
      if (!data) {
        res.status(404).json({ error: "Restaurant not found." });
        return;
      }
      res.json(data);
    });
    app.get("/api/dishes/search", async (req, res) => {
      res.json(await service.dishes(searchQuery.parse(req.query)));
    });
  }
  const genie =
    shop && service
      ? chat(
          shop,
          brain,
          publicOrigin,
          service.names,
          site.weather,
          service.gap,
          service.leaders,
          service.unchanged,
        )
      : undefined;
  if (shop)
    app.use(
      "/api",
      commerceRoutes(
        shop,
        genie,
        publicOrigin,
        service,
        shutdown,
        site.weather,
      ),
    );
  if (shop && service)
    app.all("/mcp", mcpEndpoint(shop, service, publicOrigin));
  if (site.web) app.use(frontend(site.web));
  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof CommerceError && error.status === 429)
      res.status(429).set("Retry-After", "60").json({ error: error.message });
    else if (error instanceof LocationError)
      res.status(400).json({
        error:
          "Coordinates must match the requested city and a supported delivery area.",
      });
    else if (error instanceof ZodError || error instanceof URIError)
      res.status(400).json({
        error: "Invalid catalogue parameters.",
        fields:
          error instanceof ZodError
            ? error.issues.map((i) => i.path.join(".") || "query")
            : [],
      });
    else res.status(503).json({ error: "Catalogue unavailable." });
  };
  app.use(handleError);
  return app;
}
