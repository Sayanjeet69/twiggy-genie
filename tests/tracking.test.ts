import request from "supertest";
import { commerceRoutes } from "../backend/commerce/routes.js";
import { commerce } from "../backend/commerce/service.js";
import type { Tx } from "../backend/commerce/store.js";
import express from "express";
import { it, expect } from "vitest";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { tracking } from "../backend/commerce/events.js";
import type { Commerce } from "../backend/commerce/service.js";

it("rejects bearer, query, cross-origin, stale context and expired browser streams", async () => {
  const tx = {
    $queryRaw: async () => [{ expiresAt: new Date(0) }],
  } as unknown as Tx;
  const app = express().use(commerceRoutes(commerce((fn) => fn(tx))));
  const url = "/orders/3b394b72-e0f5-4c44-8a28-0ecda702a842/events";
  const token = "a".repeat(43);
  const browser = () =>
    request(app)
      .get(url)
      .set("Cookie", "twiggy=" + token)
      .set("X-Twiggy", "browser");
  await request(app).get(url).expect(401);
  await request(app)
    .get(url)
    .set("Authorization", "Bearer " + token)
    .expect(401);
  await browser().query({ token: "invalid" }).expect(400);
  await browser().set("Origin", "https://example.org").expect(403);
  await browser().set("X-Twiggy-Context", "stale").expect(401);
  const expired = await browser().expect(401);
  expect(expired.body.error).toContain("expired");
  expect(expired.text).not.toContain(token);
});

it("caps active streams, recovers state on reconnect and stops on terminal status or revocation", async () => {
  let status = "PLACED",
    calls = 0;
  const shop = {
    async execute() {
      calls++;
      if (status === "revoked") throw Error();
      return { status };
    },
  } as unknown as Commerce;
  const shutdown = new AbortController();
  const app = express();
  app.get(
    "/:id",
    (req, res, next) => {
      res.locals.browser = req.get("x-session");
      next();
    },
    tracking(shop, 25, shutdown.signal),
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error();
    const read = (session = "private") =>
      fetch(
        "http://127.0.0.1:" +
          address.port +
          "/3b394b72-e0f5-4c44-8a28-0ecda702a842",
        {
          headers: { "x-session": session },
          signal: AbortSignal.timeout(3000),
        },
      );
    const a = await read(),
      b = await read();
    expect((await read()).status).toBe(429);
    await b.body!.cancel();
    await delay(70);
    status = "ACCEPTED";
    const c = await read();
    expect(c.status).toBe(200);
    status = "CANCELLED";
    const text = await a.text();
    expect(text).toContain("PLACED");
    expect(text).toContain(": heartbeat");
    expect(text).toContain("CANCELLED");
    expect(text).not.toContain("private");
    expect(await c.text()).toContain("ACCEPTED");
    status = "PREPARING";
    const d = await read();
    status = "revoked";
    expect(await d.text()).toContain("PREPARING");
    const before = calls;
    await delay(75);
    expect(calls).toBe(before);
    status = "OUT_FOR_DELIVERY";
    const streams = await Promise.all(
      Array.from({ length: 32 }, (_, i) => read(String(i))),
    );
    expect((await read("overflow")).status).toBe(429);
    shutdown.abort();
    for (const stream of streams)
      expect(await stream.text()).toContain("OUT_FOR_DELIVERY");
    expect((await read()).status).toBe(503);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
