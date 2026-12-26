import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../backend/app.js";
import { bindHost, parseEnv } from "../backend/env.js";
import { catalogue } from "../backend/catalogue/service.js";
import { commerce, mcpCredential } from "../backend/commerce/service.js";
import type { Tx } from "../backend/commerce/store.js";
import type { Brain } from "../backend/genie/provider.js";

const origin = "https://twiggy.example";
const now = () => new Date("2026-12-23T13:00:00+05:30");
const token = "a".repeat(43);
const keys = [token, mcpCredential(token)].map((t) =>
  createHash("sha256").update(t).digest("hex"),
);
const tx = {
  order: { findMany: async () => [] },
  cart: { update: async () => {} },
  user: { create: async () => ({ id: "fresh" }), update: async () => {} },
  $queryRaw: async (_sql: unknown, id: string) =>
    keys.includes(id)
      ? [
          {
            userId: "one",
            version: 0,
            expiresAt: new Date(+now() + 600000),
            safety: {},
            diet: null,
            exclusions: null,
            budget: null,
            city: "Pune",
            lat: null,
            lng: null,
          },
        ]
      : [],
} as unknown as Tx;
const shop = commerce((fn) => fn(tx), now);
const menu = catalogue(async () => [], now);
const brain: Brain = {
  plan: async () => ({
    action: "search_dishes",
    dish: "",
    restaurant: "",
    cuisine: "",
  }),
  async *respond() {},
};
const web = mkdtempSync(join(tmpdir(), "twiggy-web-"));
mkdirSync(join(web, "assets"));
writeFileSync(join(web, "index.html"), "<!doctype html><title>shell</title>");
writeFileSync(join(web, "assets", "app-abc123.js"), "export {};");
writeFileSync(join(web, ".secret"), "hidden");
afterAll(() => rmSync(web, { recursive: true }));

function site(proxy?: "railway", publicOrigin: string | undefined = origin) {
  return createApp(async () => 1, menu, shop, publicOrigin, brain, undefined, {
    proxy,
    web,
  });
}
// The real request pipeline with only the socket peer replaced.
const from =
  (app: ReturnType<typeof createApp>, address: string) =>
  (req: IncomingMessage, res: ServerResponse) => {
    Object.defineProperty(req.socket, "remoteAddress", {
      value: address,
      configurable: true,
    });
    app(req, res);
  };
const edge = "100.64.0.7";
const forwarded = (ip: string) => ({
  Host: "twiggy.example",
  "X-Forwarded-Proto": "https",
  "X-Real-IP": ip,
});

const direct = "postgresql://user:secret@ep-example.invalid/db?sslmode=require";
const env = {
  DATABASE_URL_UNPOOLED: direct,
  DATABASE_URL: direct.replace("example", "example-pooler"),
};
it("binds to loopback unless a public origin is configured", () => {
  expect(bindHost(parseEnv(env))).toBe("127.0.0.1");
  expect(bindHost(parseEnv({ ...env, MCP_PUBLIC_ORIGIN: origin }))).toBe(
    "0.0.0.0",
  );
});
it("accepts only a known proxy, and only with a public origin", () => {
  expect(
    parseEnv({ ...env, MCP_PUBLIC_ORIGIN: origin, TRUSTED_PROXY: "railway" })
      .TRUSTED_PROXY,
  ).toBe("railway");
  for (const bad of [
    { TRUSTED_PROXY: "railway" },
    { TRUSTED_PROXY: "1", MCP_PUBLIC_ORIGIN: origin },
    { TRUSTED_PROXY: "true", MCP_PUBLIC_ORIGIN: origin },
  ])
    expect(() => parseEnv({ ...env, ...bad })).toThrow(
      /^Invalid configuration for TRUSTED_PROXY$/,
    );
});

it("lets forwarded HTTPS from the configured proxy reach /mcp", async () => {
  const app = from(site("railway"), edge);
  const send = () => request(app).post("/mcp").set(forwarded("203.0.113.5"));
  await send().send({}).expect(401);
  await send()
    .set("Authorization", "Bearer " + token)
    .set("Accept", "application/json, text/event-stream")
    .send({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
    .expect(200);
  await send().set("Host", "other.example").send({}).expect(403);
  await send().set("Origin", "https://other.example").send({}).expect(403);
  await send().set("Sec-Fetch-Site", "cross-site").send({}).expect(403);
  await send().set("X-Forwarded-Proto", "http").send({}).expect(403);
});
it("rejects forwarded headers from a peer that is not a configured proxy", async () => {
  const app = from(site(), edge);
  await request(app)
    .post("/mcp")
    .set(forwarded("203.0.113.5"))
    .send({})
    .expect(403);
  await request(app)
    .post("/api/sessions")
    .set(forwarded("203.0.113.5"))
    .send({})
    .expect(403);
});
it.each([
  ["no client address", undefined],
  ["a list", "203.0.113.5, 198.51.100.1"],
  ["text", "client"],
])("rejects proxy requests with %s", async (_, ip) => {
  const app = from(site("railway"), edge);
  for (const path of ["/mcp", "/api/sessions"]) {
    const call = request(app)
      .post(path)
      .set("Host", "twiggy.example")
      .set("X-Forwarded-Proto", "https")
      // A forwarded chain is never used as the client address.
      .set("X-Forwarded-For", "203.0.113.5");
    if (ip) call.set("X-Real-IP", ip);
    await call.send({}).expect(403);
  }
});
it("does not let a remote caller claim to be local", async () => {
  const app = from(site("railway"), edge);
  await request(app)
    .post("/mcp")
    .set({ ...forwarded("203.0.113.5"), Host: "localhost:3000" })
    .send({})
    .expect(403);
  await request(app)
    .post("/mcp")
    .set("Host", "localhost:3000")
    .send({})
    .expect(403);
});
it("keeps a separate rate limit for each client behind the proxy", async () => {
  const app = from(site("railway"), edge);
  const guest = (ip: string, chain = ip) =>
    request(app)
      .post("/api/auth/guest")
      .set(forwarded(ip))
      .set("X-Forwarded-For", chain)
      .set("X-Twiggy", "browser")
      .set("Origin", origin)
      .send({});
  for (let i = 0; i < 5; i++) await guest("203.0.113.5").expect(201);
  await guest("203.0.113.5").expect(429);
  // A spoofed chain does not buy a new allowance.
  await guest("203.0.113.5", "198.51.100." + 9).expect(429);
  await guest("203.0.113.6").expect(201);
  await guest("2001:db8::1").expect(201);
});
it("limits public catalogue reads per client without touching Genie or MCP", async () => {
  const server = createServer(from(site("railway"), edge)).listen(
    0,
    "127.0.0.1",
  );
  const local = site("railway").listen(0, "127.0.0.1");
  try {
    const paths = [
      "/api/restaurants",
      "/api/dishes/search",
      "/api/restaurants/R001/menu",
      "/api/dishes/search?unknown=1",
    ];
    const read = (path: string, ip = "203.0.113.5") =>
      request(server).get(path).set(forwarded(ip));
    // One shared allowance: missing venues and invalid searches count too.
    for (let i = 0; i < 120; i++)
      expect((await read(paths[i % 4])).status).not.toBe(429);
    for (const path of paths) {
      const refused = await read(path).expect(429);
      expect(refused.body.error).toMatch(/rate limit/i);
      expect(refused.headers["retry-after"]).toBe("60");
    }
    await read(paths[0]).set("X-Forwarded-For", "198.51.100.9").expect(429);
    await read(paths[0], "203.0.113.6").expect(200);
    await read("/api/health").expect(200);
    await read("/api/ready").expect(200);
    await read("/api/discover")
      .set("X-Twiggy", "browser")
      .set("Cookie", "__Host-twiggy=" + token)
      .expect(200);

    // The same process and address: Genie reaches the catalogue through /mcp.
    for (let i = 0; i < 121; i++) await request(local).get(paths[0]);
    await request(local).get(paths[0]).expect(429);
    const chat = await request(local)
      .post("/api/chat")
      .set("Authorization", "Bearer " + token)
      .send({ message: "Show me dosa" })
      .expect(200);
    expect(chat.text).toContain(
      '{"type":"tool","name":"search_dishes","ok":true}',
    );
  } finally {
    server.close();
    local.close();
  }
});
it("keeps browser cookies and same-origin checks behind the proxy", async () => {
  const app = from(site("railway"), edge);
  const guest = () =>
    request(app)
      .post("/api/auth/guest")
      .set(forwarded("203.0.113.9"))
      .set("X-Twiggy", "browser");
  const ok = await guest().set("Origin", origin).send({}).expect(201);
  expect(ok.headers["set-cookie"][0]).toMatch(/^__Host-twiggy=.*Secure/);
  await guest().set("Origin", "https://other.example").send({}).expect(403);
  await guest().set("Host", "other.example").send({}).expect(403);
});

it("runs chat tools inside the process behind the proxy", async () => {
  const server = site("railway").listen(0, "127.0.0.1");
  try {
    const response = await request(server)
      .post("/api/chat")
      .set("Authorization", "Bearer " + token)
      .send({ message: "Show me dosa" })
      .expect(200);
    const events = response.text
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(events[0]).toEqual({
      type: "tool",
      name: "search_dishes",
      ok: true,
    });
    expect(events.at(-1)).toEqual({ type: "done", planner: "model" });
    expect(response.headers["cache-control"]).toMatch(/no-transform/);
    expect(response.headers["x-accel-buffering"]).toBe("no");
  } finally {
    server.close();
  }
});

it("serves the built frontend with safe caching", async () => {
  const app = site("railway");
  const home = await request(app).get("/").expect(200);
  expect(home.text).toContain("shell");
  expect(home.headers["cache-control"]).toBe("no-store");
  expect(home.headers["x-content-type-options"]).toBe("nosniff");
  expect(home.headers["content-security-policy"]).toBe(
    "frame-ancestors 'none'",
  );
  const asset = await request(app).get("/assets/app-abc123.js").expect(200);
  expect(asset.headers["content-type"]).toMatch(/javascript/);
  expect(asset.headers["cache-control"]).toMatch(/immutable/);
  await request(app)
    .get("/orders/latest")
    .set("Accept", "text/html")
    .expect(200, /shell/);
});
it("never answers an API, MCP, asset or write request with the page", async () => {
  const app = site("railway");
  for (const path of [
    "/api",
    "/api/unknown",
    "/API/unknown",
    "/mcp/unknown",
    "/assets/missing.js",
    "/.secret",
    "/..%2f..%2fpackage.json",
  ]) {
    const response = await request(app).get(path).set("Accept", "text/html");
    expect(response.status, path).toBe(404);
    expect(response.text, path).not.toContain("shell");
    expect(response.text, path).not.toContain("hidden");
  }
  await request(app).get("/mcp").set({ Host: "localhost" }).expect(405);
  await request(app).post("/orders").send({}).expect(404);
  await request(app).get("/api/ready").expect(200, { status: "ready" });
});
it("starts without a built frontend", async () => {
  const app = createApp(async () => 1, menu, shop);
  await request(app).get("/").expect(404);
});
