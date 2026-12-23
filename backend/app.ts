import express, { type Response } from "express";
import type { Status } from "../shared/status.js";
export function createApp(check: () => Promise<unknown>) {
  const app = express();
  app.disable("x-powered-by");
  app.get("/api/health", (_, res: Response<Status>) => {
    res.json({ status: "ok" });
  });
  app.get("/api/ready", async (_, res: Response<Status>) => {
    res.set("Cache-Control", "no-store");
    try {
      await check();
      res.json({ status: "ready" });
    } catch {
      res.status(503).json({ status: "unavailable" });
    }
  });
  return app;
}
