import { it, expect } from "vitest";
import { nextSafety } from "../backend/genie/turn.js";
import {
  held,
  safetySchema,
  restrictSearch,
} from "../backend/commerce/safety.js";
import { searchQuery } from "../backend/catalogue/query.js";
import { mergeSearch } from "../backend/mcp/policy.js";
import { commerce, mcpCredential } from "../backend/commerce/service.js";
import type { Tx } from "../backend/commerce/store.js";
import { createHash, randomBytes } from "node:crypto";

const profile = {
  diet: null,
  exclusions: null,
  budget: null,
  city: null,
  lat: null,
  lng: null,
};
function replay(...messages: string[]) {
  // Simulate loss of all chat memory between turns.
  return messages.reduce(
    (s, m) =>
      safetySchema.parse(JSON.parse(JSON.stringify(nextSafety(s, m, profile)))),
    safetySchema.parse({}),
  );
}
it.each([
  "avoid non-veg",
  "no non-vegetarian food",
  "only veg",
  "vegetarian but no eggs",
])("keeps %s through serialization and later permission", (message) => {
  const state = replay("I want nonveg", message, "I don't mind nonveg");
  expect(state.filters.diet).toBe("veg");
  expect(() =>
    restrictSearch(searchQuery.parse({ diet: "nonveg" }), state),
  ).toThrow(/diet/i);
});
it.each([
  "allergic to soy and sesame",
  "avoid sesame and soy",
  "no soy, no sesame",
])("corrects only one unresolved term after %s", (message) => {
  const initial = [message, "also mustard"];
  expect(held(replay(...initial))).toBe(true);
  const state = replay(...initial, "Correction: I am not allergic to sesame");
  expect(state.unresolved).toEqual(["mustard"]);
  expect(held(state)).toBe(true);
  expect(state.filters.excludeAllergens).toContain("soy");
});
it.each([
  "no meat or fish",
  "mild and spicy",
  "minimum 300",
  "at least 20 minutes",
  "only veg and nonveg",
])("persists clarification for %s", (message) => {
  expect(held(replay(message, "other options"))).toBe(true);
});
it("does not store messages, picks, cuisine or search terms", () => {
  const state = replay("Find dosa from Lotus in Bengaluru, no peanuts");
  expect(state.filters).toEqual({
    city: "Bengaluru",
    excludeAllergens: ["peanut"],
  });
  expect(JSON.stringify(state)).not.toMatch(/dosa|lotus|picks|history/i);
  expect(() => safetySchema.parse({ filters: { diet: "unknown" } })).toThrow();
});
it("intersects saved, conversation and caller constraints", () => {
  const state = replay("Jain, no soy", "mild under 300", "within 40 minutes");
  const q = restrictSearch(
    mergeSearch(
      { ...profile, diet: "veg", exclusions: ["dairy"], budget: 500 },
      searchQuery.parse({
        excludeAllergens: "peanut",
        maxTotal: "900",
        maxEta: "80",
      }),
    ),
    state,
  );
  expect(q).toMatchObject({
    diet: "jain",
    maxTotal: 300,
    maxSpice: 2,
    maxEta: 40,
  });
  expect(q.excludeAllergens.sort()).toEqual(["dairy", "peanut", "soy"]);
});
const trusted = randomBytes(32).toString("base64url");
const scoped = mcpCredential(trusted);
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const shop = commerce((fn) =>
  fn({
    $queryRaw: async (_query: unknown, key: string, mcp: boolean) =>
      key === hash(mcp ? scoped : trusted)
        ? [
            {
              ...profile,
              safety: {},
              userId: "owner",
              version: 0,
              expiresAt: new Date(Date.now() + 60000),
            },
          ]
        : [],
  } as unknown as Tx),
);
it("accepts credentials only in their own audience", async () => {
  expect(scoped).not.toBe(trusted);
  expect((await shop.session(trusted, "mcp")).token).toBe(scoped);
  await expect(shop.mcpContext(trusted)).rejects.toMatchObject({ status: 401 });
  await expect(shop.mcpContext(scoped)).resolves.toMatchObject({ version: 0 });
  for (const action of ["mcp", "renew"] as const)
    await expect(shop.session(scoped, action)).rejects.toMatchObject({
      status: 401,
    });
});
const proof = { token: "a".repeat(43), version: 0, total: 3000 };
it.each([
  { action: "logout" },
  { action: "preview", version: 0 },
  { action: "confirm", ...proof, approve: true },
  { action: "extra", ...proof, approveAbove2000: true },
  { action: "place", ...proof },
])("denies $action even through a misrouted MCP command", async (command) => {
  await expect(shop.execute(scoped, command, "mcp")).rejects.toMatchObject({
    status: 403,
  });
  await expect(shop.execute(scoped, command)).rejects.toMatchObject({
    status: 401,
  });
});

it("intersects eggetarian chat with egg-only and vegetarian searches across restarts", () => {
  const state = replay("eggetarian", "more options");
  expect(state.filters.diet).toBe("eggetarian");
  for (const diet of ["egg", "veg", "jain"])
    expect(restrictSearch(searchQuery.parse({ diet }), state).diet).toBe(diet);
  expect(() =>
    restrictSearch(searchQuery.parse({ diet: "nonveg" }), state),
  ).toThrow();
  expect(replay("veg", "eggetarian").filters.diet).toBe("veg");
  expect(replay("eggetarian", "avoid nonveg").filters.diet).toBe("veg");
});
