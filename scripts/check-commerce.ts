import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../backend/app.js";
import { loadLocal } from "../backend/local.js";
import { parseEnv } from "../backend/env.js";
import { createDatabase } from "../database/client.js";
import { commerce } from "../backend/commerce/service.js";
import type { Run, Tx } from "../backend/commerce/store.js";

const rollback = new Error("rollback fixture");
let step = "connect";
async function scenario(tx: Tx) {
  let clock = Date.parse("2026-12-23T13:00:00+05:30");
  let fail = false;
  // One isolated connection. Queue overlapping HTTP calls like the production cart lock.
  let tail = Promise.resolve();
  const run: Run = (fn) => {
    const job = tail.then(async () => {
      await tx.$executeRawUnsafe("SAVEPOINT api_call");
      try {
        const result = await fn(tx);
        if (fail) throw new Error("forced rollback");
        return result;
      } catch (err) {
        await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT api_call");
        if (!fail && !(err instanceof Error && "status" in err))
          console.error(
            "Unexpected transaction error",
            err instanceof Error && "code" in err ? err.code : "internal",
          );
        throw err;
      }
    });
    tail = job.then(
      () => undefined,
      () => undefined,
    );
    return job;
  };
  const app = createApp(
    async () => 1,
    undefined,
    commerce(run, () => new Date(clock)),
  );
  async function call(
    method: "post" | "put" | "get" | "delete",
    path: string,
    auth = "",
    body?: object,
    status = 200,
  ) {
    step = method + " " + path;
    const req = request(app)[method]("/api/" + path);
    if (auth) req.set("Authorization", "Bearer " + auth);
    if (body) req.send(body);
    const res = await req;
    if (res.status !== status)
      throw new Error(
        "HTTP " +
          res.status +
          " expected " +
          status +
          " " +
          String(res.body.error).slice(0, 80),
      );
    return res.body;
  }
  const a = (await call("post", "sessions", "", {}, 201)).token;
  const b = (await call("post", "sessions", "", {}, 201)).token;
  assert.equal(
    (await call("get", "preferences", b)).preferences.exclusions,
    null,
  );
  await call("get", "cart", "", undefined, 401);
  await call("get", "cart", "A".repeat(43), undefined, 401);
  const p = {
    diet: "veg",
    exclusions: ["peanut"],
    city: "Bengaluru",
    lat: 13.04221,
    lng: 77.61355,
    budget: 3000,
  };
  await call("put", "preferences", a, { version: 0, preferences: p });
  assert.deepEqual((await call("get", "preferences", a)).preferences, p);
  await call(
    "put",
    "preferences",
    a,
    { version: 1, preferences: { ...p, exclusions: [] } },
    403,
  );
  await call(
    "post",
    "cart/items",
    a,
    { version: 1, dishId: "D0002", quantity: 1 },
    422,
  );
  const add = { version: 1, dishId: "D0001", quantity: 6 };
  const race = await Promise.all(
    [1, 2].map(() =>
      request(app)
        .post("/api/cart/items")
        .set("Authorization", "Bearer " + a)
        .send(add),
    ),
  );
  assert.deepEqual(race.map((x) => x.status).sort(), [200, 409]);
  assert.equal((await call("get", "cart", b)).items.length, 0);
  await call(
    "post",
    "cart/items",
    a,
    { version: 2, dishId: "D0026", quantity: 1 },
    409,
  );
  const preview = await call("post", "checkout/preview", a, {
    version: 2,
    maxEta: 20,
  });
  assert.equal(preview.total, 2058);
  assert.equal(preview.eta.minutes, 10);
  assert.equal(preview.extraRequired, true);
  const proof = { version: 2, total: 2058, token: preview.token };
  await call("post", "orders", a, proof, 409);
  await call("post", "checkout/confirm", b, { ...proof, approve: true }, 409);
  await call(
    "post",
    "checkout/confirm",
    a,
    { ...proof, token: "X".repeat(43), approve: true },
    409,
  );
  const extra = await call("post", "checkout/confirm", a, {
    ...proof,
    approve: true,
  });
  assert.equal(extra.stage, "EXTRA");
  await call("post", "orders", a, { ...proof, token: extra.token }, 409);
  const approved = await call("post", "checkout/confirm-high", a, {
    ...proof,
    token: extra.token,
    approveAbove2000: true,
  });
  assert.equal(approved.stage, "READY");
  const place = { ...proof, token: approved.token };
  await call("post", "orders", b, place, 409);
  await call("post", "orders", a, { ...place, total: 1 }, 409);
  fail = true;
  await call("post", "orders", a, place, 503);
  fail = false;
  assert.equal((await call("get", "cart", a)).subtotal, 2058);
  const [one, two] = await Promise.all(
    [1, 2].map(() => call("post", "orders", a, place)),
  );
  assert.equal(one.id, two.id);
  assert(!("tokenHash" in one || "userId" in one || "token" in one));
  assert.equal(one.items[0].unitPrice, 343);
  assert.equal((await call("get", "cart", a)).items.length, 0);
  const path = "orders/" + one.id;
  await call("get", path, b, undefined, 404);
  await call("post", path + "/cancel", b, {}, 404);
  assert.equal((await call("get", path, a)).status, "PLACED");
  assert.equal(
    (await call("post", path + "/cancel", a, {})).status,
    "CANCELLED",
  );
  await call("post", path + "/cancel", a, {}, 409);
  console.log(
    "High-value flow, isolation, rollback, overlapping retries and cancellation passed.",
  );
  const cart = await call("post", "cart/items", a, {
    ...add,
    version: 3,
    quantity: 1,
  });
  const review = await call("post", "checkout/preview", a, {
    version: cart.version,
  });
  const confirm = {
    version: 4,
    total: 343,
    token: review.token,
    approve: true,
  };
  await call("put", "cart/items/D0001", a, { version: 4, quantity: 2 });
  await call("post", "checkout/confirm", a, confirm, 409);
  const latest = await call("post", "checkout/preview", a, { version: 5 });
  clock += 300000;
  await call(
    "post",
    "checkout/confirm",
    a,
    { version: 5, total: 686, token: latest.token, approve: true },
    409,
  );
  const fresh = await call("post", "checkout/preview", a, { version: 5 });
  const ready = await call("post", "checkout/confirm", a, {
    version: 5,
    total: 686,
    token: fresh.token,
    approve: true,
  });
  const second = await call("post", "orders", a, {
    version: 5,
    total: 686,
    token: ready.token,
  });
  clock += 120000;
  await call("post", "orders/" + second.id + "/cancel", a, {}, 409);
  clock += 1800000;
  assert.equal(
    (await call("get", "orders/" + second.id, a)).status,
    "DELIVERED",
  );
  await call("post", "cart/items", b, { ...add, version: 0, quantity: 1 });
  const change = await call("post", "checkout/preview", b, { version: 1 });
  await call("put", "preferences", b, { version: 1, preferences: p });
  await call(
    "post",
    "checkout/confirm",
    b,
    { ...confirm, version: 1, token: change.token },
    409,
  );
  const removed = await call("delete", "cart/items/D0001", b, { version: 2 });
  assert.equal(removed.items.length, 0);
  await call("post", "cart/items", b, { ...add, version: 3, quantity: 1 });
  assert.equal(
    (await call("delete", "cart", b, { version: 4 })).items.length,
    0,
  );
  await call("put", "preferences", b, {
    version: 5,
    preferences: { ...p, exclusions: [] },
    confirmRemoval: true,
  });
  await call("delete", "sessions/current", a);
  await call("get", "cart", a, undefined, 401);
  clock += 86400000;
  await call("get", "cart", b, undefined, 401);
  console.log(
    "Standard checkout, stale and expired approvals, tracking, revocation and expiry passed.",
  );
}
async function check() {
  loadLocal();
  const env = parseEnv(process.env);
  const url = new URL(env.DATABASE_URL_UNPOOLED);
  if (url.pathname !== "/twiggy") throw Error("Wrong target");
  const db = createDatabase(url.href);
  try {
    await db.$transaction(
      async (tx) => {
        await scenario(tx);
        throw rollback;
      },
      { timeout: 600000, maxWait: 15000 },
    );
    throw Error("Unexpected commit");
  } catch (e) {
    if (e !== rollback) throw e;
    console.log("Outer transaction rolled back.");
  } finally {
    await db.$disconnect();
  }
}
check().catch((e) => {
  console.error(
    "Integration failed at",
    step,
    e.message?.startsWith("HTTP ") ? e.message : (e.code ?? "assertion"),
  );
  process.exitCode = 1;
});
