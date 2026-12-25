import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import type { Run, Tx } from "../backend/commerce/store.js";
import { createApp } from "../backend/app.js";
import { catalogue } from "../backend/catalogue/service.js";
import { catalogueReader } from "../backend/catalogue/data.js";
import { commerce } from "../backend/commerce/service.js";
import { connect } from "../backend/mcp/client.js";
import { verifyUI } from "./check-ui.js";

// The safety suite supplies real transactions. The rollback suite supplies savepoints.
export async function verifyAccounts(db: Tx, run: Run, includeUI = false) {
  const start = Date.parse("2026-12-23T13:00:00+05:30");
  let seconds = 0;
  const now = () => new Date(start + seconds * 1000);
  const shop = commerce(run, now);
  const server = createApp(
    async () => 1,
    catalogue(catalogueReader(db), now),
    shop,
    undefined,
    {
      async plan() {
        return {
          action: "search_dishes",
          dish: "dosa",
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
  const origin = "http://127.0.0.1:" + address.port;
  function browser(initial = "") {
    let cookie = initial;
    async function request(
      path: string,
      body?: object,
      status = 200,
      method = body ? "POST" : "GET",
      auth?: string,
    ) {
      const res = await fetch(origin + "/api/" + path, {
        method,
        headers: {
          "X-Twiggy": "browser",
          Origin: origin,
          "Content-Type": "application/json",
          ...(cookie && { Cookie: cookie }),
          ...(auth && { Authorization: "Bearer " + auth }),
        },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, status, path + " status " + res.status);
      const set = res.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      const text = await res.text();
      assert(!/passwordHash|tokenHash|mcpTokenHash|snapshotHash/i.test(text));
      return path === "chat" ? text : JSON.parse(text);
    }
    return { request, cookie: () => cookie };
  }
  try {
    const password = randomBytes(24).toString("hex");
    const auth = { email: "  Alice@Example.test ", password };
    const guest = browser();
    await guest.request("auth/guest", {}, 201);
    const original = browser(guest.cookie());
    const m = (await guest.request("sessions/current/mcp", {})).token;
    await guest.request("auth/me", undefined, 401, "GET", m);
    await guest.request("auth/register", auth, 403, "POST", m);
    await guest.request("auth/login", auth, 403, "POST", m);
    await guest.request("chat", { message: "No peanuts" });
    const prefs = {
      diet: "veg",
      city: "Bengaluru",
      budget: 500,
      lat: null,
      lng: null,
      exclusions: ["soy"],
    };
    await guest.request(
      "preferences",
      { version: 1, preferences: prefs, displayName: "Alice" },
      200,
      "PUT",
    );
    await guest.request("cart/items", {
      version: 2,
      dishId: "D0001",
      quantity: 1,
    });
    const prior = await guest.request("checkout/preview", { version: 3 });
    await guest.request("auth/register", auth, 201);
    assert(guest.cookie() !== original.cookie());
    await original.request("auth/me", undefined, 401);
    await assert.rejects(shop.mcpContext(m), { status: 401 });
    const account = await db.user.findUniqueOrThrow({
      where: { email: "alice@example.test" },
    });
    assert(account.passwordHash && !account.passwordHash.includes(password));
    const restored = browser(guest.cookie());
    const req = restored.request;
    const me = await req("auth/me");
    assert.equal(me.email, "alice@example.test");
    assert.deepEqual(me.preferences, prefs);
    assert(me.limits.excludeAllergens.includes("peanut") && !me.limits.blocked);
    const menu = await req("discover?menuId=R001");
    assert.equal(menu.restaurant.id, "R001");
    assert(menu.items.length > 0);
    for (const d of menu.items) {
      assert.equal(d.restaurant.id, "R001");
      assert.equal(d.veg_type, "veg");
      assert(!d.allergens.includes("peanut") && !d.allergens.includes("soy"));
    }
    await req("discover?menuId=bad", undefined, 400);
    assert.equal(me.version, 4);
    assert.equal((await req("cart")).subtotal, 343);
    const proof = (q: { version: number; total: number; token: string }) => ({
      version: q.version,
      total: q.total,
      token: q.token,
    });
    await req("checkout/confirm", { ...proof(prior), approve: true }, 409);
    await req("cart/items", { version: 4, dishId: "D0010", quantity: 1 }, 422);
    for (const change of [
      { exclusions: [] },
      { diet: "nonveg" },
      { budget: 1000 },
    ])
      await req(
        "preferences",
        { version: 4, preferences: { ...prefs, ...change } },
        403,
        "PUT",
      );
    const home = {
      label: "Home",
      line: "12 Example Road",
      city: "Bengaluru",
      postalCode: "560001",
      lat: 12.97,
      lng: 77.59,
    };
    for (const invalid of [
      { city: "Missing" },
      { lat: null },
      { lat: 28.62, lng: 77.21 },
      { postalCode: "invalid" },
    ])
      await req(
        "addresses",
        { version: 4, address: { ...home, ...invalid } },
        invalid.lat === 28.62 ? 422 : 400,
      );
    const added = await req("addresses", { version: 4, address: home }, 201);
    const path = "addresses/" + added.addresses[0].id;
    await req(path + "/select", { version: 4 }, 409);
    const old = await req("checkout/preview", { version: 5 });
    assert.equal(old.eta.kind, "approximate");
    assert.equal(old.delivery.lat, null);
    await req(path + "/select", { version: 5 });
    await req("checkout/confirm", { ...proof(old), approve: true }, 409);
    await req("preferences", { version: 6, preferences: prefs }, 409, "PUT");
    const quote = await req("checkout/preview", { version: 6 });
    assert.equal(quote.delivery.line, home.line);
    assert(quote.eta.minutes > 0);
    const eligible = await req(
      "discover?restaurant=chaat+hub+1&minDishRating=1&minRestaurantRating=1",
    );
    assert(eligible.items.some((d: { id: string }) => d.id === "D0001"));
    assert(!eligible.items.some((d: { id: string }) => d.id === "D0010"));
    const dup = await browser().request(
      "auth/register",
      { ...auth, email: me.email },
      409,
    );
    assert(!JSON.stringify(dup).includes(me.email));
    const bob = { email: "bob@example.test", password };
    const race = await Promise.all(
      [bob, { ...bob, email: "BOB@example.test" }].map(async (body) => {
        const res = await fetch(origin + "/api/auth/register", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Twiggy": "browser",
            Origin: origin,
          },
          body: JSON.stringify(body),
        });
        return res.status;
      }),
    );
    assert.deepEqual(race.sort(), [201, 409]);
    assert(
      (await db.user.findUniqueOrThrow({ where: { email: bob.email } }))
        .passwordHash !== account.passwordHash,
    );
    const second = browser();
    await second.request("auth/login", bob);
    const v = (await second.request("cart")).version;
    assert.equal((await second.request("cart")).subtotal, 0);
    assert.equal((await second.request("addresses")).addresses.length, 0);
    await second.request(path + "/select", { version: v }, 404);
    await second.request(path, { version: v }, 404, "DELETE");
    await second.request(path, { version: v, address: home }, 404, "PUT");
    await second.request(
      "checkout/confirm",
      { ...proof(quote), approve: true },
      409,
    );
    const ready = await req("checkout/confirm", {
      ...proof(quote),
      approve: true,
    });
    const placed = await req("orders", proof(ready));
    const target = "orders/" + placed.id;
    await second.request(target, undefined, 404);
    await req(
      path,
      { version: 7, address: { ...home, line: "Another Road" } },
      200,
      "PUT",
    );
    const stale = browser(restored.cookie());
    await req("auth/logout", {});
    await stale.request("auth/me", undefined, 401);
    const wrong = await req(
      "auth/login",
      { ...auth, password: password + "x" },
      401,
    );
    assert.deepEqual(
      await req("auth/login", { ...auth, email: "missing@example.test" }, 401),
      wrong,
    );
    await req("auth/login", auth);
    assert.equal((await req("addresses")).addresses[0].line, "Another Road");
    assert.equal((await req("orders")).orders[0].delivery.line, home.line);
    assert.equal((await req("auth/me")).displayName, "Alice");
    assert.equal((await req("cart")).subtotal, 0);
    assert.equal(
      (await req("discover?q=dosa")).items.some(
        (d: { id: string }) => d.id === "D0010",
      ),
      false,
    );
    const next = (await req("auth/me")).version;
    await req(path, { version: next }, 200, "DELETE");
    assert.equal((await req("auth/me")).preferences.lat, null);
    assert.equal((await req("orders")).orders[0].delivery.line, home.line);
    const scoped = (await req("sessions/current/mcp", {})).token;
    const client = await connect(new URL(origin + "/mcp"), scoped);
    try {
      for (const [offset, status] of [
        [0, "PLACED"],
        [59, "PLACED"],
        [60, "ACCEPTED"],
        [120, "PREPARING"],
        [900, "OUT_FOR_DELIVERY"],
        [1800, "DELIVERED"],
      ] as const) {
        seconds = offset;
        assert.equal((await req(target)).status, status);
        const result = await client.callTool({
          name: "track_order",
          arguments: { orderId: placed.id },
        });
        assert.equal(
          (result.structuredContent as { status: string }).status,
          status,
        );
        assert(!JSON.stringify(result).includes(home.line));
        if (offset === 60) {
          await req(target + "/cancel", {}, 409);
          assert(
            (
              await client.callTool({
                name: "cancel_order",
                arguments: { orderId: placed.id },
              })
            ).isError,
          );
        }
      }
    } finally {
      await client.close();
    }
    if (includeUI) {
      const stream = (owner: string, id: string) =>
        fetch(origin + "/api/" + id + "/events", {
          headers: { Cookie: owner, Origin: origin, "X-Twiggy": "browser" },
          signal: AbortSignal.timeout(4000),
        });
      assert.equal((await stream(second.cookie(), target)).status, 404);
      const terminal = await stream(restored.cookie(), target);
      assert.match(
        terminal.headers.get("content-type") ?? "",
        /text\/event-stream/,
      );
      assert.deepEqual(JSON.parse((await terminal.text()).split("data: ")[1]), {
        id: placed.id,
        status: "DELIVERED",
      });
      async function repeat() {
        const version = (await req("cart")).version;
        await req("cart/items", { version, dishId: "D0001", quantity: 1 });
        const review = await req("checkout/preview", { version: version + 1 });
        const confirmed = await req("checkout/confirm", {
          ...proof(review),
          approve: true,
        });
        return req("orders", proof(confirmed));
      }
      const cancelled = await repeat();
      await req("orders/" + cancelled.id + "/cancel", {});
      assert.deepEqual((await req("discover")).inferred.dishes, []);
      await repeat();
      seconds += 1800;
      assert.deepEqual((await req("discover")).inferred.dishes, ["D0001"]);
      assert.deepEqual((await second.request("discover")).inferred.dishes, []);
      console.log(
        "SSE ownership and terminal status, delivered preference memory, cancellation and isolation passed.",
      );
    }
    const previous = browser(restored.cookie());
    await req("auth/login", bob);
    await previous.request("auth/me", undefined, 401);
    await second.request("auth/me", undefined, 401);
    assert.equal((await req("orders")).orders.length, 0);
    seconds += 86400;
    await req("auth/me", undefined, 401);
    console.log(
      "Accounts, normalized registration race, cookies, conversion, isolation, addresses, immutable snapshots and REST/MCP lifecycle passed.",
    );
    seconds = 0;
    if (includeUI) {
      const before = await db.order.count();
      await verifyUI(origin, true);
      assert.equal(await db.order.count(), before + 3);
    }
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
