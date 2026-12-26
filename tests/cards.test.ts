import { describe, expect, it } from "vitest";
import type { PickCard } from "../shared/genie.js";
import { line, open, world } from "./browser.js";

const listId = "3b394b72-e0f5-4c44-8a28-0ecda702a842";
const card = (n: number, venue = "R001", name = "Dish " + n): PickCard => ({
  id: "D000" + n,
  name,
  restaurant: { id: venue, name: "Venue " + venue, city: "Bengaluru" },
  price: 100 * n,
  quantity: 1,
  total: 100 * n,
  allergens: n === 2 ? ["dairy"] : [],
  explanation: [],
});
/** A page with a shown list and a versioned cart like the server's. */
async function shown(
  picks = [card(1), card(2), card(3, "R002")],
  items = [] as (typeof line)[],
) {
  const w = world();
  const cart = { version: 1, restaurantId: "R001" as string | null, items };
  const view = () => ({
    ...cart,
    restaurantId: cart.items.length ? cart.restaurantId : null,
    items: cart.items.map((i) => ({ ...i })),
    subtotal: 0,
  });
  w.on["GET cart"] = view;
  Object.defineProperty(w.profile, "version", { get: () => cart.version });
  const sent = () => JSON.parse(w.calls.at(-1)!.body || "{}");
  const change = (edit: (body: ReturnType<typeof sent>) => void) => () => {
    const body = sent();
    if (body.version !== cart.version)
      return Response.json({ error: "Stale cart version." }, { status: 409 });
    edit(body);
    cart.version++;
    return view();
  };
  w.on["POST cart/items"] = change((b) => {
    const pick = picks.find((p) => p.id === b.dishId)!;
    if (b.switchRestaurant) cart.items = [];
    cart.restaurantId = pick.restaurant.id;
    cart.items.push({
      ...line,
      dishId: pick.id,
      name: pick.name,
      unitPrice: pick.price,
      quantity: b.quantity,
    });
  });
  for (const p of picks) {
    w.on["PUT cart/items/" + p.id] = change((b) => {
      cart.items.find((i) => i.dishId === p.id)!.quantity = b.quantity;
    });
    w.on["DELETE cart/items/" + p.id] = change(() => {
      cart.items = cart.items.filter((i) => i.dishId !== p.id);
    });
  }
  w.on["GET restaurants/R002/menu?limit=1"] = () => ({
    restaurant: { name: "Venue R002", city: "Bengaluru" },
  });
  let answer: object = {
    type: "answer",
    text: "Here you go.",
    picks,
    list: { id: listId, version: 1 },
    limits: {},
  };
  w.on["POST chat"] = () =>
    new Response(
      [answer, { type: "done", planner: "rules" }]
        .map((e) => JSON.stringify(e) + "\n")
        .join(""),
    );
  const ui = await open(w, "Send message");
  await ui.say("dosa");
  await ui.see(() => ui.document.querySelectorAll(".pick").length);
  const pick = (n: number) => ui.document.querySelectorAll(".pick")[n - 1];
  const press = async (n: number, name: string) => {
    const find = () =>
      Array.from(pick(n).querySelectorAll("button")).find(
        (b) =>
          !b.disabled &&
          (b.getAttribute("aria-label") ?? b.textContent)!.startsWith(name),
      );
    await ui.see(find);
    find()!.click();
  };
  const reply = (next: object) => {
    answer = { type: "answer", text: "Done.", limits: {}, ...next };
  };
  return { ...ui, cart, pick, press, reply };
}

describe("dish cards", () => {
  it("carry the allergen notice and every listed allergen", async () => {
    const ui = await shown([card(1), card(2)]);
    expect(ui.text()).toContain("Cross-contact is unknown");
    expect(ui.text()).toContain("Allergens · dairy");
    expect(ui.text()).toContain("Allergens · None listed");
  });
  it("adds, counts and removes with the versioned cart API and keeps the list", async () => {
    const ui = await shown();
    expect(ui.pick(1).textContent).toContain("Add");
    await ui.press(1, "+ Add");
    await ui.see(() => ui.pick(1).querySelector('[role="status"]'));
    expect(ui.pick(1).querySelector('[role="status"]')!.textContent).toBe("1");
    expect(ui.document.querySelectorAll(".pick")).toHaveLength(3);
    await ui.press(1, "Increase");
    await ui.see(() => ui.cart.items[0]?.quantity === 2);
    await ui.press(1, "Decrease");
    await ui.see(() => ui.cart.items[0]?.quantity === 1);
    await ui.press(1, "Remove");
    await ui.see(() => !ui.cart.items.length);
    await ui.see(() => ui.pick(1).textContent!.includes("+ Add"));
    const writes = ui.calls.filter((c) => c.path.startsWith("cart/items"));
    expect(writes.map((c) => [c.method, JSON.parse(c.body).version])).toEqual([
      ["POST", 1],
      ["PUT", 2],
      ["PUT", 3],
      ["DELETE", 4],
    ]);
    expect(writes.every((c) => c.list === listId)).toBe(true);
    // Buttons never go through chat.
    expect(ui.sent("chat")).toHaveLength(1);
  });
  it("browses on, without adding, while an exclusion is unverified", async () => {
    const ui = await shown([card(1)]);
    const limits = {
      blocked: true,
      restriction: { pending: [], confirmed: ["kiwi"] },
    };
    // The server raises the version whenever a restriction changes.
    ui.profile.limits = limits;
    ui.cart.version = 2;
    ui.reply({ picks: [card(1)], list: { id: listId, version: 2 }, limits });
    await ui.say("dosa again");
    await ui.see(() => ui.button("Remove this restriction"));
    await ui.see(() => ui.button("Show more"));
    expect(ui.button("+ Add")).toBeUndefined();
  });
  it("follows changes made in the cart panel", async () => {
    const ui = await shown(
      [card(1)],
      [{ ...line, dishId: "D0001", quantity: 2 }],
    );
    const count = () =>
      ui.pick(1).querySelector('[role="status"]')?.textContent;
    await ui.see(() => count() === "2");
    const panel = ui.document.querySelector("aside")!;
    Array.from(panel.querySelectorAll("button"))
      .find((b) => b.textContent === "+")!
      .click();
    await ui.see(() => count() === "3");
    await ui.press(1, "Increase");
    await ui.see(() => count() === "4");
  });
  it("stops adding from the list after an outside change until it is shown again", async () => {
    const ui = await shown();
    ui.cart.version = 5;
    await ui.click("Refresh");
    await ui.see(() => ui.text().includes("out of date"));
    expect(
      Array.from(ui.pick(1).querySelectorAll("button")).filter(
        (b) => !b.disabled,
      ),
    ).toHaveLength(0);
    ui.reply({ picks: [card(1)], list: { id: "new", version: 5 } });
    await ui.click("Show the list again");
    await ui.see(() => ui.document.querySelectorAll(".pick").length === 4);
    expect(ui.sent("chat").at(-1)!.body).toContain("show the list again");
    await ui.see(() => !ui.text().includes("out of date"));
    expect(ui.pick(4).textContent).toContain("+ Add");
  });
  it("does not revive a stale list with a later change on the page", async () => {
    const ui = await shown(
      [card(1), card(2)],
      [{ ...line, dishId: "D0001", quantity: 1 }],
    );
    ui.cart.version = 5;
    await ui.click("Refresh");
    await ui.see(() => ui.text().includes("out of date"));
    const panel = ui.document.querySelector("aside")!;
    Array.from(panel.querySelectorAll("button"))
      .find((b) => b.textContent === "+")!
      .click();
    await ui.see(() => ui.cart.version === 6);
    await ui.see(() => ui.button("Review checkout"));
    expect(ui.text()).toContain("out of date");
  });
  it("offers more dishes", async () => {
    const ui = await shown();
    ui.reply({ picks: [card(4)], list: { id: listId, version: 1 } });
    await ui.click("Show more");
    await ui.see(() => ui.document.querySelectorAll(".pick").length === 4);
    // Earlier cards of the same list still work.
    expect(ui.pick(1).textContent).toContain("+ Add");
  });
});

describe("switching restaurants", () => {
  const start = async () => {
    const ui = await shown(undefined, [
      { ...line, dishId: "D0001", name: "Dish 1", quantity: 2 },
    ]);
    await ui.press(3, "+ Add");
    await ui.see(() => ui.button("Yes, switch"));
    expect(ui.text()).toContain("Venue R002");
    expect(ui.cart.version).toBe(1);
    return ui;
  };
  const before = [expect.objectContaining({ dishId: "D0001", quantity: 2 })];
  it("keeps the cart when declined by button or message", async () => {
    const ui = await start();
    await ui.click("Keep my cart");
    await ui.see(() => !ui.button("Yes, switch"));
    expect(ui.cart).toMatchObject({ version: 1, items: before });
    await ui.press(3, "+ Add");
    await ui.see(() => ui.button("Yes, switch"));
    await ui.say("No");
    await ui.see(() => ui.text().includes("exactly as it was"));
    expect(ui.cart).toMatchObject({ version: 1, items: before });
    expect(ui.sent("cart/items")).toHaveLength(0);
    expect(ui.sent("chat")).toHaveLength(1);
  });
  it.each(["button", "message"])("switches after a yes by %s", async (how) => {
    const ui = await start();
    if (how === "button") await ui.click("Yes, switch");
    else await ui.say("Yes");
    await ui.see(() => ui.cart.items[0]?.dishId === "D0003");
    expect(JSON.parse(ui.sent("cart/items")[0].body)).toEqual({
      version: 1,
      dishId: "D0003",
      quantity: 1,
      switchRestaurant: true,
    });
  });
  it("forgets the question when anything else is said or the cart moves", async () => {
    const ui = await start();
    ui.reply({});
    await ui.say("something else");
    await ui.see(() => !ui.button("Yes, switch"));
    await ui.say("Yes");
    await ui.see(() => ui.text().includes("No active review"));
    expect(ui.sent("cart/items")).toHaveLength(0);
  });
  it("shows the question when it comes from chat", async () => {
    const ui = await shown(undefined, [
      { ...line, dishId: "D0001", quantity: 1 },
    ]);
    ui.reply({
      text: "Would you like to switch?",
      list: { id: listId, version: 1 },
      change: {
        dishId: "D0003",
        name: "Dish 3",
        quantity: 2,
        version: 1,
        from: "Venue R001",
        to: "Venue R002",
      },
    });
    await ui.say("add the third one");
    await ui.click("Yes, switch");
    await ui.see(() => ui.cart.items[0]?.quantity === 2);
    expect(ui.cart.items).toHaveLength(1);
  });
});
