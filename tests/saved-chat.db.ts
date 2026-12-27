import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { isLocal, localDatabase } from "../scripts/local-database.js";
import type { ChatEvent, SavedChat } from "../shared/genie.js";

// A real server process, killed in the middle of a conversation, on real PostgreSQL.
const url = process.env.TEST_DATABASE_URL ?? "";
if (!isLocal(url, "twiggy_group_test"))
  throw Error("Provide a disposable local twiggy_group_test database.");
const sql = new Client({ connectionString: url });
let server: ChildProcess | undefined;
let base = "";

async function start() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as { port: number };
  await new Promise((done) => probe.close(done));
  base = "http://127.0.0.1:" + port;
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "scripts/serve-ui.ts", String(port)],
    { env: { ...process.env, TEST_DATABASE_URL: url, VITEST: "" } },
  );
  server = child;
  await new Promise<void>((done, fail) => {
    child.stdout!.on("data", (d) => /ready/.test(String(d)) && done());
    child.once("exit", () => fail(Error("The server stopped.")));
  });
}
async function stop() {
  const child = server;
  server = undefined;
  if (!child || child.exitCode !== null) return;
  child.removeAllListeners("exit");
  child.kill();
  await once(child, "exit");
}
beforeAll(async () => {
  await (await localDatabase(url)).$disconnect();
  await sql.connect();
  await start();
}, 60000);
afterAll(async () => {
  await stop();
  await sql.end();
});

function person() {
  let cookie = "";
  async function site(path: string, body?: object, method?: string) {
    const r = await fetch(base + "/api/" + path, {
      method: method ?? (body ? "POST" : "GET"),
      headers: {
        "X-Twiggy": "browser",
        ...(cookie && { Cookie: cookie }),
        ...(body && { "Content-Type": "application/json" }),
      },
      body: body && JSON.stringify(body),
    });
    cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return r;
  }
  const json = async (path: string, body?: object, method?: string) =>
    (await site(path, body, method)).json();
  async function say(message: string) {
    const lines = (await (await site("chat", { message })).text()).trim();
    const events = lines.split("\n").map((l) => JSON.parse(l) as ChatEvent);
    const answer = events.find((e) => e.type === "answer");
    if (answer?.type !== "answer") throw Error(lines);
    return answer;
  }
  const saved = (): Promise<SavedChat> => json("chat/saved");
  return { site, json, say, saved, start: () => site("auth/guest", {}) };
}

it("goes on after a restart in the middle of a conversation", async () => {
  const me = person();
  const other = person();
  await me.start();
  await other.start();
  const list = await me.say("show me dosa for 2 in Bengaluru");
  expect(list.picks!.length).toBeGreaterThan(1);

  await stop();
  await start();

  const { turns, list: shown } = await me.saved();
  expect(turns).toHaveLength(1);
  expect(turns[0]).toMatchObject({
    message: "show me dosa for 2 in Bengaluru",
    answer: list.text,
  });
  expect(turns[0].picks!.map((p) => p.id)).toEqual(
    list.picks!.map((p) => p.id),
  );
  expect(shown).toEqual(list.list);
  expect((await other.saved()).turns).toEqual([]);

  await me.say("add the second one");
  const cart = await me.json("cart");
  expect(cart.items).toMatchObject([
    { dishId: list.picks![1].id, quantity: 2 },
  ]);
  expect((await me.saved()).turns).toHaveLength(2);
});

it("checks an old list again before it is used", async () => {
  const me = person();
  await me.start();
  const { picks } = await me.say("show me idli in Mumbai");
  await stop();
  // The server checks its catalogue when it starts, so the price changes after that.
  await start();
  const { id, price } = picks![1];
  await sql.query('UPDATE "Dish" SET price=$1 WHERE id=$2', [price + 5, id]);
  try {
    expect((await me.saved()).list).toBeUndefined();
    const r = await me.say("add the second one");
    expect(r.text).toMatch(/out of date|changed/i);
    expect((await me.json("cart")).items).toEqual([]);
  } finally {
    await sql.query('UPDATE "Dish" SET price=$1 WHERE id=$2', [price, id]);
  }
});

it("stores no approval, confirmation or token, and ends the quantity with the order", async () => {
  const me = person();
  await me.start();
  const first = await me.say("order a mysore masala dosa for 2 in Bengaluru");
  expect(first.quote).toBeDefined();
  const { version } = first.quote!;
  const review = await me.json("checkout/preview", {
    version,
    reference: first.quote!.reference,
  });
  const dump = async () =>
    JSON.stringify((await sql.query('SELECT data FROM "SavedChat"')).rows);
  const before = await dump();
  expect(before).toContain("mysore masala dosa");
  for (const secret of [review.token, first.quote!.reference])
    expect(before).not.toContain(secret);
  expect(before).not.toMatch(/quote_|confirmation|checkout|[A-Za-z0-9_-]{43}/);

  await stop();
  await start();
  const proof = (r: typeof review) => ({
    version: r.version,
    total: r.total,
    token: r.token,
  });
  // The chat cannot approve the review that it showed before the restart.
  await me.say("yes");
  expect((await me.json("orders")).orders).toEqual([]);
  const ready = await me.json("checkout/confirm", {
    ...proof(review),
    approve: true,
  });
  const order = await me.json("orders", proof(ready));
  expect(order.status).toBe("PLACED");
  const { turns } = await me.saved();
  expect(turns.at(-1)!.answer).toMatch(/^Order placed: 2 × Mysore Masala Dosa/);
  expect(await dump()).not.toMatch(/quote_|[A-Za-z0-9_-]{43}/);
  const next = await me.say("show me something nice");
  for (const p of next.picks ?? []) expect(p.quantity).toBe(1);
});

it("is deleted by New chat, and after 24 hours", async () => {
  const me = person();
  await me.start();
  await me.say("show me dosa in Pune");
  const { version } = await me.json("cart");
  expect((await me.site("chat/new", { version })).status).toBe(200);
  expect((await me.saved()).turns).toEqual([]);
  await stop();
  await start();
  expect((await me.saved()).turns).toEqual([]);

  await me.say("show me dosa in Pune");
  const old = person();
  await old.start();
  await old.say("show me idli in Delhi");
  await stop();
  await sql.query(
    `UPDATE "SavedChat" SET "expiresAt"="expiresAt"-interval '25 hours'`,
  );
  await start();
  expect((await me.saved()).turns).toEqual([]);
  await me.say("hello");
  const { rows } = await sql.query(
    'SELECT count(*)::int AS n FROM "SavedChat"',
  );
  expect(rows[0].n).toBe(1);
});

it("chats on without the table", async () => {
  await sql.query('ALTER TABLE "SavedChat" RENAME TO "Away"');
  try {
    const me = person();
    await me.start();
    const r = await me.say("show me dosa in Pune");
    expect(r.picks!.length).toBeGreaterThan(0);
    const { version } = await me.json("cart");
    expect((await me.site("chat/new", { version })).status).toBe(200);
  } finally {
    await sql.query('ALTER TABLE "Away" RENAME TO "SavedChat"');
  }
});
