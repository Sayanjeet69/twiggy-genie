import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fork, type ChildProcess } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { Client } from "pg";
import { PrismaClient } from "../database/generated/client.js";
import { createApp } from "../backend/app.js";
import { catalogueReader } from "../backend/catalogue/data.js";
import { catalogue } from "../backend/catalogue/service.js";
import { commerce } from "../backend/commerce/service.js";
import { transactions } from "../backend/commerce/store.js";
import { nextSafety } from "../backend/genie/turn.js";
import { connect } from "../backend/mcp/client.js";
import { parseCatalogue, readSource } from "./catalogue.js";

// Never load .env.local. Only a fresh disposable loopback database is accepted.
const connectionString = process.env.TEST_DATABASE_URL;
if (
  !connectionString ||
  !/^postgresql:\/\/[a-z0-9_]+:[A-Za-z0-9_-]+@127\.0\.0\.1:\d+\/twiggy_safety_test$/.test(
    connectionString,
  )
)
  throw Error("Provide a disposable local twiggy_safety_test database.");
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const now = () => new Date("2026-12-23T13:00:00+05:30");
const run = transactions(db);
const shop = commerce(run, now);
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

if (process.send) {
  const server = createApp(
    async () => 1,
    catalogue(catalogueReader(db), now),
    shop,
    undefined,
    {
      async plan() {
        return {
          action: "search_dishes",
          dish: "",
          restaurant: "",
          cuisine: "",
        };
      },
      async *respond() {
        yield "Anything else?";
      },
    },
  ).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  process.send(address.port);
  process.on("disconnect", () => process.exit());
} else {
  const sql = new Client({ connectionString });
  let child: ChildProcess | undefined;
  let base = "";
  async function restart() {
    if (child) {
      const done = once(child, "exit");
      child.kill();
      await done;
    }
    child = fork(new URL(import.meta.url), [], {
      execArgv: ["--import", "tsx"],
    });
    const [port] = await once(child, "message", {
      signal: AbortSignal.timeout(15000),
    });
    base = "http://127.0.0.1:" + port;
  }
  async function api(
    path: string,
    token: string,
    body: object = {},
    status = 200,
    method = "POST",
  ) {
    const response = await fetch(base + "/api/" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
    });
    assert.equal(
      response.status,
      status,
      path + " returned " + response.status,
    );
    if (path === "chat") return { text: await response.text() };
    return response.json();
  }
  const add = { version: 0, dishId: "D0001", quantity: 6 };
  const proof = (r: { version: number; total: number; token: string }) => ({
    version: r.version,
    total: r.total,
    token: r.token,
  });
  const hold = "Allergic to soy and sesame";
  const correct = "Correction: I am not allergic to sesame";
  const issue = async (t: string) =>
    (await api("sessions/current/mcp", t)).token as string;
  const denyMcp = async (t: string) => {
    const r = await fetch(base + "/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + t,
      },
      body: "{}",
    });
    assert.equal(r.status, 401);
  };
  try {
    await sql.connect();
    assert.equal(
      (
        await sql.query(
          "SELECT count(*) FROM pg_tables WHERE schemaname='public'",
        )
      ).rows[0].count,
      "0",
    );
    const migrate = (name: string) =>
      sql.query(
        readFileSync("database/migrations/" + name + "/migration.sql", "utf8"),
      );
    await migrate("20261223160000_initial_catalogue");
    await migrate("20261223164000_secure_commerce");
    const legacy = randomBytes(32).toString("base64url"),
      id = randomUUID();
    await sql.query('INSERT INTO "User"(id) VALUES ($1)', [id]);
    await sql.query('INSERT INTO "Cart"("userId") VALUES ($1)', [id]);
    await sql.query(
      'INSERT INTO "AuthSession"("userId","tokenHash","expiresAt") VALUES ($1,$2,$3)',
      [id, hash(legacy), new Date(+now() + 60000)],
    );
    await migrate("20261224010000_durable_safety");
    assert.deepEqual(
      (await db.user.findUniqueOrThrow({ where: { id } })).safety,
      {},
    );
    const source = parseCatalogue(readSource());
    const dish = source.dishes.find((d) => d.id === "D0001")!;
    await db.restaurant.create({
      data: source.restaurants.find((r) => r.id === dish.restaurant_id)!,
    });
    await db.dish.create({ data: dish });
    await db.dish.create({
      data: source.dishes.find((d) => d.id === "D0002")!,
    });
    await restart();
    await api("sessions/current/renew", legacy, {}, 401);
    await denyMcp(legacy);
    const { token: a } = await shop.create();
    const m = await issue(a);
    assert(m !== a);
    await denyMcp(a);
    for (const path of [
      "sessions/current/mcp",
      "sessions/current/renew",
      "chat",
      "checkout/preview",
      "checkout/confirm",
      "checkout/confirm-high",
      "orders",
    ]) {
      const p = { version: 1, token: "x".repeat(43), total: 2058 };
      await api(
        path,
        m,
        path === "chat"
          ? { message: "veg" }
          : path.startsWith("sessions")
            ? {}
            : path.endsWith("preview")
              ? { version: 1 }
              : path.endsWith("confirm")
                ? { ...p, approve: true }
                : path.endsWith("high")
                  ? { ...p, approveAbove2000: true }
                  : p,
        401,
      );
    }
    await api("sessions/current", m, {}, 401, "DELETE");
    await api("sessions", m, {}, 403);
    const client = await connect(new URL(base + "/mcp"), m);
    const tool = async (
      name: string,
      args: Record<string, unknown>,
      blocked = false,
    ) => {
      const result = await client.callTool({ name, arguments: args });
      assert.equal(!!result.isError, blocked, name);
      assert(!JSON.stringify(result).includes(m));
    };
    await tool("add_to_cart", add);
    await tool("preview_order", { version: 1 });
    assert.equal(await db.checkoutConfirmation.count(), 0);
    await api("chat", a, { message: hold });
    await tool(
      "update_cart",
      { version: 2, dishId: add.dishId, quantity: 1 },
      true,
    );
    await client.close();
    await restart();
    await api("checkout/preview", a, { version: 2 }, 409);
    const renewed = await api("sessions/current/renew", a);
    await denyMcp(m);
    await api("sessions/current/mcp", a, {}, 401);
    const t = renewed.token;
    assert(
      (await api("chat", t, { message: "other options" })).text.includes(
        "sesame",
      ),
    );
    await api("cart/items", t, { ...add, version: 3 }, 409);
    await api("cart/items/D0001", t, { version: 3 }, 200, "DELETE");
    await api("chat", t, { message: correct });
    const safety = (await shop.mcpContext(await issue(t))).safety;
    assert.deepEqual(safety.unresolved, []);
    assert.deepEqual(safety.filters.excludeAllergens, ["soy"]);
    const revoked = await issue(t);
    await api("sessions/current", t, {}, 200, "DELETE");
    await denyMcp(revoked);
    await api("sessions/current/renew", t, {}, 401);
    const { token: expired } = await shop.create(),
      expiredMcp = await issue(expired);
    await db.authSession.update({
      where: { tokenHash: hash(expired) },
      data: { expiresAt: now() },
    });
    await denyMcp(expiredMcp);
    await api("sessions/current/renew", expired, {}, 401);
    console.log(
      "Migration with legacy session, credential separation, real API process restart, renewal, removal, correction, revocation and expiry passed.",
    );
    async function prepare(stage: string) {
      const { token } = await shop.create();
      await api("cart/items", token, add);
      let r = await api("checkout/preview", token, { version: 1 });
      if (stage !== "REVIEW")
        r = await api("checkout/confirm", token, {
          ...proof(r),
          approve: true,
        });
      if (stage === "READY")
        r = await api("checkout/confirm-high", token, {
          ...proof(r),
          approveAbove2000: true,
        });
      assert.equal(r.stage, stage);
      return { token, proof: proof(r) };
    }
    const other = await prepare("READY");
    const { token: veg } = await shop.create();
    await api("chat", veg, { message: "Avoid non-veg" });
    const scoped = await issue(veg);
    const vegetarian = await connect(new URL(base + "/mcp"), scoped);
    const dishes = await vegetarian.callTool({
      name: "search_dishes",
      arguments: {},
    });
    assert(
      !dishes.isError &&
        JSON.stringify(dishes.structuredContent).includes("D0001") &&
        !JSON.stringify(dishes.structuredContent).includes("D0002"),
    );
    const chicken = { ...add, version: 1, dishId: "D0002" };
    assert(
      (await vegetarian.callTool({ name: "add_to_cart", arguments: chicken }))
        .isError,
    );
    await vegetarian.close();
    await api("cart/items", veg, chicken, 422);
    await api("cart/items", veg, { ...add, version: 1 });
    await assert.rejects(
      shop.execute(scoped, { action: "preview", version: 2 }, "mcp"),
      { status: 403 },
    );
    for (const stage of ["REVIEW", "EXTRA", "READY"]) {
      const { token, proof: p } = await prepare(stage);
      const path =
        stage === "REVIEW"
          ? "checkout/confirm"
          : stage === "EXTRA"
            ? "checkout/confirm-high"
            : "orders";
      const data =
        stage === "REVIEW"
          ? { ...p, approve: true }
          : stage === "EXTRA"
            ? { ...p, approveAbove2000: true }
            : p;
      await api(path, await issue(token), data, 401);
      await api(path, other.token, data, 409);
      await api("chat", token, { message: "avoid sesame" });
      await api(path, token, data, 409);
      await api("chat", token, { message: correct });
      await api(path, token, data, 409);
      await api("chat", token, { message: "under 100" });
      await api("checkout/preview", token, { version: 4 }, 422);
    }
    assert.equal(await db.order.count(), 0);
    const cmd = { action: "place", ...other.proof };
    const rollback = commerce(
      (fn) =>
        run(async (tx) => {
          await fn(tx);
          throw Error("forced rollback");
        }),
      now,
    );
    await assert.rejects(rollback.execute(other.token, cmd), /forced rollback/);
    assert.equal(await db.order.count(), 0);
    await assert.rejects(
      rollback.beginTurn(other.token, (s, p) => nextSafety(s, hold, p)),
      /forced rollback/,
    );
    assert.deepEqual(
      (await shop.mcpContext(await issue(other.token))).safety.unresolved,
      [],
    );
    const race = await prepare("READY");
    // Pause a real restriction transaction after both writes, before commit.
    const barrier = new EventEmitter();
    const paused = commerce(
      (fn) =>
        run(async (tx) => {
          const result = await fn(tx);
          barrier.emit("locked");
          await once(barrier, "release");
          return result;
        }),
      now,
    );
    const edit = paused.beginTurn(race.token, (s, p) =>
      nextSafety(s, "mild food", p),
    );
    await Promise.race([once(barrier, "locked"), edit]);
    const placing = api("orders", race.token, race.proof, 409);
    let waited = false;
    try {
      for (let i = 0; i < 100 && !waited; i++) {
        waited = !!(
          await sql.query(
            "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FOR UPDATE OF c,s,u%'",
          )
        ).rowCount;
        if (!waited) await delay(30);
      }
    } finally {
      barrier.emit("release");
    }
    await Promise.all([edit, placing]);
    assert(waited, "Independent placement connection did not wait for lock");
    assert.equal(await db.order.count(), 0);
    await api("checkout/preview", race.token, { version: 2 }, 422);
    const order = await api("orders", other.token, other.proof);
    assert.equal(order.total, 2058);
    assert.equal(await db.order.count(), 1);
    console.log(
      "REVIEW, EXTRA, READY invalidation, independent connection lock wait, rollback, isolation and trusted high-value placement passed.",
    );
  } finally {
    child?.kill();
    await db.$disconnect();
    await sql.end();
  }
}
