import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { namedDish } from "../backend/genie/phrases.js";
import type { Brain } from "../backend/genie/provider.js";
import { mcpCredential } from "../backend/commerce/service.js";
import { openShop, rows } from "./shop.js";

// Everything a user has said or saved can be changed again, and only by them.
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
const { guest, chat, close, shop } = openShop(brain);
afterAll(close);
type User = ReturnType<typeof guest>["user"];
const filters = (user: User) =>
  (user.safety as { filters?: Record<string, unknown> }).filters ?? {};
const run = (token: string, user: User, command: object) =>
  shop.execute(token, { version: user.version, ...command });
const prefs = ({ diet, exclusions, budget, city, lat, lng }: User) => ({
  diet,
  exclusions,
  budget,
  city,
  lat,
  lng,
});
const save = (token: string, user: User, change: object, more: object = {}) =>
  run(token, user, {
    action: "save",
    preferences: { ...prefs(user), ...change },
    ...more,
  });
const dishIn = (city: string) =>
  [...rows.values()].find((r) => r.venue.city === city && r.venue.is_open)!.dish
    .id;
const home = (city: string) => ({
  id: "3b394b72-e0f5-4c44-8a28-0ecda702a842",
  label: "Home",
  line: "12 MG Road",
  city,
  postalCode: null,
  lat: null,
  lng: null,
  active: true,
});

describe("city", () => {
  it("saved in the profile also moves the chat", async () => {
    const { token, user } = guest({ city: null });
    await chat(token, "show me dosa in Pune");
    expect(filters(user).city).toBe("Pune");
    await save(token, user, { city: "Delhi" });
    expect(user.city).toBe("Delhi");
    expect(filters(user).city).toBe("Delhi");
    const { picks } = await chat(token, "show me biryani or paneer");
    for (const p of picks) expect(p.restaurant.city).toBe("Delhi");
  });
  it.each([{ city: "Pune" }, { city: null }] as const)(
    "named in chat is only offered, with saved %o",
    async (saved) => {
      const { token, user } = guest(saved);
      await chat(token, "show me dosa in Pune");
      const r = await chat(token, "show me paneer in Delhi, no soy");
      expect(r.text).toMatch(/Switch to Delhi\?$/);
      expect(r.move).toEqual({ from: "Pune", to: "Delhi" });
      expect(r.picks).toEqual([]);
      expect(r.tools).toEqual([]);
      expect(r.quote).toBeUndefined();
      expect(user.city).toBe(saved.city);
      expect(filters(user).city).toBe("Pune");
      // Everything else in the message still counts.
      expect(filters(user).excludeAllergens).toEqual(["soy"]);
      const yes = await chat(token, "yes");
      expect(user.city).toBe(saved.city);
      expect(filters(user).city).toBe("Pune");
      for (const p of yes.picks) expect(p.restaurant.city).toBe("Pune");
    },
  );
  it.each([{ city: "Pune" }, { city: null }] as const)(
    "moves with the tap, with saved %o",
    async (saved) => {
      const { token, user } = guest(saved);
      await chat(token, "show me dosa in Pune");
      await chat(token, "show me paneer in Delhi");
      await run(token, user, { action: "switchCity", city: "Delhi" });
      expect(user.city).toBe(saved.city && "Delhi");
      expect(filters(user).city).toBe("Delhi");
      const r = await chat(token, "show me paneer in Delhi");
      expect(r.move).toBeUndefined();
      expect(r.picks.length).toBeGreaterThan(0);
      for (const p of r.picks) expect(p.restaurant.city).toBe("Delhi");
    },
  );
  it.each(["switch", "save"])(
    "asks before a %s empties a cart from the old city",
    async (way) => {
      const { token, user } = guest({ city: "Pune" });
      user.cart.set(dishIn("Pune"), 2);
      const go = (more: object = {}) =>
        way === "switch"
          ? run(token, user, { action: "switchCity", city: "Delhi", ...more })
          : save(token, user, { city: "Delhi" }, more);
      await expect(go()).rejects.toThrow(
        "Your cart has food from Pune. Empty it to switch to Delhi.",
      );
      expect(user.cart.size).toBe(1);
      expect(user.city).toBe("Pune");
      await go({ emptyCart: true });
      expect(user.cart.size).toBe(0);
      expect(user.city).toBe("Delhi");
    },
  );
  it("keeps the cart when only other settings are saved", async () => {
    const { token, user } = guest({ city: "Pune" });
    user.cart.set(dishIn("Pune"), 2);
    await save(token, user, { budget: 500 }, { emptyCart: true });
    expect(user.cart.size).toBe(1);
  });
  it("gives the next step when an address is selected", async () => {
    const { token, user } = guest({ city: "Pune" });
    Object.assign(user, { addresses: [home("Pune")] });
    for (const go of [
      () => run(token, user, { action: "switchCity", city: "Delhi" }),
      () => save(token, user, { city: "Delhi" }),
    ])
      await expect(go()).rejects.toThrow(
        "Your selected address “Home” is in Pune. In your profile, select an address in Delhi, or remove this one first.",
      );
    expect(user.city).toBe("Pune");
  });
  it("follows an address that the user selects and confirms", async () => {
    const { token, user } = guest({ city: "Pune" });
    await chat(token, "show me dosa in Pune");
    const next = { ...home("Delhi"), active: false };
    Object.assign(user, { addresses: [next] });
    const select = { action: "selectAddress", id: next.id };
    await expect(run(token, user, select)).rejects.toThrow(/Confirm/);
    await run(token, user, { ...select, confirmCityChange: true });
    expect(user.city).toBe("Delhi");
    expect(filters(user).city).toBe("Delhi");
  });
  it("cannot be switched by an assistant", async () => {
    const { token, user } = guest({ city: "Pune" });
    await chat(token, "show me dosa in Pune");
    for (const command of [
      { action: "switchCity", city: "Delhi" },
      { action: "newChat" },
      { action: "dropLimit", limit: "city" },
      { action: "save", preferences: { ...prefs(user), city: "Delhi" } },
    ])
      await expect(
        shop.execute(
          mcpCredential(token),
          { version: user.version, ...command },
          "mcp",
        ),
      ).rejects.toThrow();
    expect(user.city).toBe("Pune");
    expect(filters(user).city).toBe("Pune");
  });
});

describe("diet saved in the profile", () => {
  it.each([
    ["veg", "jain", "jain"],
    ["veg", "nonveg", undefined],
    ["veg", null, undefined],
  ] as const)("moves the chat from %s to %s", async (old, next, now) => {
    const { token, user } = guest({ city: "Pune", diet: old });
    await chat(token, "show me vegetarian dosa");
    expect(filters(user).diet).toBe("veg");
    if (next !== "jain")
      await expect(save(token, user, { diet: next })).rejects.toThrow(
        /Confirm/,
      );
    await save(token, user, { diet: next }, { confirmRemoval: true });
    expect(filters(user).diet).toBe(now);
  });
  it("needs the confirmation for a diet that only the chat has", async () => {
    const { token, user } = guest({ city: "Pune" });
    await chat(token, "I am jain");
    await expect(save(token, user, { diet: "nonveg" })).rejects.toThrow(
      /Confirm/,
    );
    expect(filters(user).diet).toBe("jain");
    await save(token, user, { diet: "nonveg" }, { confirmRemoval: true });
    expect(filters(user).diet).toBeUndefined();
  });
  it("leaves the chat alone when the saved diet stays", async () => {
    const { token, user } = guest({ city: "Pune" });
    await chat(token, "I am vegetarian");
    await save(token, user, { budget: 500 });
    expect(filters(user).diet).toBe("veg");
  });
});

describe("new chat", () => {
  const talk = async () => {
    const made = guest({ city: null, budget: 700 });
    const { token } = made;
    await chat(token, "I am vegetarian, no peanuts");
    await chat(token, "show me spicy paneer in Pune under ₹600 in 90 minutes");
    return made;
  };
  it("clears what the chat added and keeps allergies and diet", async () => {
    const { token, user } = await talk();
    user.cart.set(dishIn("Pune"), 1);
    const saved = prefs(user);
    expect(filters(user)).toMatchObject({ city: "Pune", maxTotal: 600 });
    const { version } = user;
    await run(token, user, { action: "newChat" });
    expect(filters(user)).toEqual({
      diet: "veg",
      excludeAllergens: ["peanut"],
    });
    expect(prefs(user)).toEqual(saved);
    expect(user.cart.size).toBe(1);
    // A new version cancels every open review.
    expect(user.version).toBe(version + 1);
  });
  it("drops the non-veg taste", async () => {
    const { token, user } = guest({ city: "Pune" });
    await chat(token, "non veg, spicy");
    await run(token, user, { action: "newChat" });
    expect(filters(user)).toEqual({});
  });
  it("forgets allergies, diet and cart only when asked", async () => {
    const { token, user } = await talk();
    user.exclusions = ["dairy"];
    user.cart.set(dishIn("Pune"), 1);
    await run(token, user, { action: "newChat", forget: true });
    expect(filters(user)).toEqual({});
    expect(user.exclusions).toEqual(["dairy"]);
    expect(user.cart.size).toBe(1);
    await run(token, user, { action: "newChat", emptyCart: true });
    expect(user.cart.size).toBe(0);
  });
  it("keeps an open allergy question unless told to forget it", async () => {
    const { token, user } = guest({ city: "Pune" });
    await chat(token, "no kiwi");
    await run(token, user, { action: "newChat" });
    expect(user.safety).toMatchObject({ unresolved: ["kiwi"] });
    await run(token, user, { action: "newChat", forget: true });
    expect(user.safety).toMatchObject({ unresolved: [] });
  });
});

describe("a single chat limit", () => {
  it.each([
    ["excludeAllergens", { allergen: "dairy" }, ["soy"]],
    ["diet", {}, undefined],
    ["maxTotal", {}, undefined],
  ])("%s goes only after a confirmation", async (limit, more, left) => {
    const { token, user } = guest({ city: "Pune" });
    await chat(token, "I am vegetarian, no dairy, no soy, under ₹600");
    const command = { action: "dropLimit", limit, ...more };
    await expect(run(token, user, command)).rejects.toThrow(/Confirm/);
    expect(filters(user)).toMatchObject({ diet: "veg", maxTotal: 600 });
    await run(token, user, { ...command, confirmRemoval: true });
    expect(filters(user)[limit]).toEqual(left);
  });
  it("leaves the search of the next message", async () => {
    const { token, user } = guest({ city: "Pune" });
    await chat(token, "show me spicy paneer");
    expect(filters(user).minSpice).toBe(4);
    await run(token, user, { action: "dropLimit", limit: "minSpice" });
    expect(filters(user).minSpice).toBeUndefined();
    const r = await chat(token, "show me paneer");
    expect(r.limits).not.toHaveProperty("minSpice");
  });
});
