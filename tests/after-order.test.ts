import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { namedDish } from "../backend/genie/phrases.js";
import type { Brain } from "../backend/genie/provider.js";
import { open, orderId } from "./browser.js";
import { openShop, rows } from "./shop.js";

// Found on the live site: size labels, stale quantities and the order message.
const brain = {
  plan: vi.fn<Brain["plan"]>(),
  respond: vi.fn<Brain["respond"]>(),
};
beforeEach(() => {
  brain.plan.mockReset().mockImplementation(async (input) => ({
    action: "search_dishes",
    dish: namedDish(JSON.parse(input).message),
    restaurant: "",
    cuisine: "",
  }));
  brain.respond.mockReset().mockImplementation(async function* () {});
});
const { guest, chat, site, cart, shop, close } = openShop(brain);
afterAll(close);

describe("size labels", () => {
  it("do not decide which dosa is picked", async () => {
    const { token, user } = guest({ city: "Bengaluru" });
    const r = await chat(token, "Mysore masala dosa for two in Bengaluru");
    expect(r.picks[0].id).toBe("D2114");
    expect([...user.cart]).toEqual([["D2114", 2]]);
    expect(r.text).toContain(
      "because it is the highest rated mysore masala dosa in Bengaluru",
    );
  });
  it.each(["large mysore masala dosa", "mysore masala dosa (large)"])(
    "count when the user asks for one: %s",
    async (dish) => {
      const { token } = guest({ city: "Bengaluru" });
      const r = await chat(token, "order a " + dish);
      expect(r.picks[0].name).toBe("Mysore Masala Dosa (Large)");
    },
  );
  it("give a true reason in every city", async () => {
    for (const city of ["Mumbai", "Delhi", "Pune", "Chennai"] as const) {
      const { token } = guest({ city });
      const r = await chat(token, "order a dosa");
      if (!/because it is the (?:joint )?highest rated/.test(r.text)) continue;
      const best = Math.max(
        ...[...rows.values()]
          .filter(
            ({ dish, venue }) =>
              venue.city === city && venue.is_open && /dosa/i.test(dish.name),
          )
          .map(({ dish }) => dish.rating),
      );
      expect(r.picks[0].rating).toBe(best);
    }
  });
});

describe("quantity after an order", () => {
  const place = async (
    token: string,
    user: ReturnType<typeof guest>["user"],
  ) => {
    const real = shop.execute;
    const spy = vi
      .spyOn(shop, "execute")
      .mockImplementation(async (bearer, input, audience) => {
        if ((input as { action: string }).action !== "place")
          return real(bearer, input, audience);
        user.cart.clear();
        user.version++;
        return { id: orderId } as never;
      });
    await site(token, "post", "orders")
      .send({ version: 0, total: 1, token: "x".repeat(43) })
      .expect(200);
    spy.mockRestore();
  };
  it("ends with the order, also after a city switch", async () => {
    const { token, user } = guest({ city: "Bengaluru" });
    await chat(token, "Mysore masala dosa for two in Bengaluru");
    await place(token, user);
    const ask = "What's good for this weather in Mumbai?";
    const offered = await chat(token, ask);
    expect(offered.move?.to).toBe("Mumbai");
    await site(token, "post", "city")
      .send({ version: user.version, city: "Mumbai" })
      .expect(200);
    const r = await chat(token, ask);
    expect(r.picks.length).toBeGreaterThan(0);
    for (const p of r.picks) expect(p.quantity).toBe(1);
  });
  it.each(["show more", "something cheaper"])(
    "is not carried into “%s”",
    async (message) => {
      const { token, user } = guest({ city: "Mumbai" });
      await chat(token, "dosa for 2");
      await place(token, user);
      await chat(token, "show me dosa");
      const { picks } = await chat(token, message);
      for (const p of picks) expect(p.quantity).toBe(1);
    },
  );
  it("starts at one for a weather request without an order", async () => {
    const { token } = guest({ city: "Mumbai" });
    await chat(token, "dosa for 2");
    const { picks } = await chat(token, "What's good for this weather?");
    for (const p of picks) expect(p.quantity).toBe(1);
  });
  it("starts at one after a city switch, unless the request has its own", async () => {
    const { token, user } = guest({ city: "Bengaluru" });
    await chat(token, "show me dosa for 2");
    await site(token, "post", "city")
      .send({ version: user.version, city: "Mumbai" })
      .expect(200);
    const plain = await chat(token, "show me something in Mumbai");
    for (const p of plain.picks) expect(p.quantity).toBe(1);
    const own = await chat(token, "dosa for 3 in Mumbai");
    expect(own.picks[0].quantity).toBe(3);
  });
});
void cart;

describe("the order message", () => {
  it("names the dishes and the total, and leaves the ID to the details", async () => {
    const page = await open();
    await page.click("Review checkout");
    await page.see(() => page.button("Confirm items"));
    await page.say("yes");
    await page.see(() => page.text().includes("Order placed: 1 × Dosa, ₹343"));
    const log = page.document.querySelector('[role="log"]')!.textContent!;
    expect(log).not.toContain(orderId);
    expect(page.text()).toContain("Order ID · " + orderId);
  });
});
