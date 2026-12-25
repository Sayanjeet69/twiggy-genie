import { readFileSync } from "node:fs";
import request from "supertest";
import { expect, it } from "vitest";
import { createApp } from "../backend/app.js";
import { commerce } from "../backend/commerce/service.js";
import type { Tx } from "../backend/commerce/store.js";

type Profile = Record<string, unknown>;
const intents: { id: number; profile: Profile }[] = JSON.parse(
  readFileSync("data/intents.json", "utf8"),
);
// Real route, validation and identity code. Only the database row is captured.
async function issue(body: unknown) {
  const rows: Profile[] = [];
  const app = createApp(
    async () => 1,
    undefined,
    commerce((fn) =>
      fn({
        user: {
          create: async ({ data }: { data: Profile }) => {
            rows.push(data);
            return { id: "fresh" };
          },
        },
      } as unknown as Tx),
    ),
  );
  const res = await request(app)
    .post("/api/eval/token")
    .send(body as object);
  return { res, rows };
}
const base = { diet: "veg", allergens: ["peanut"], city: "Bengaluru" };

it("covers all 40 supplied profiles, with and without a budget", () => {
  expect(intents).toHaveLength(40);
  expect(new Set(intents.map((i) => "budget" in i.profile)).size).toBe(2);
});
it.each(intents)("issues a token for intent $id", async ({ profile }) => {
  const { res, rows } = await issue(profile);
  expect(res.status).toBe(200);
  expect(Object.keys(res.body)).toEqual(["token"]);
  expect(res.body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    diet: profile.diet,
    city: profile.city,
    exclusions: profile.allergens,
    allergiesDeclared: true,
  });
  expect(rows[0].budget ?? null).toBe(profile.budget ?? null);
});
it.each([{}, { budget: null }])(
  "accepts a missing budget %j",
  async (patch) => {
    const { res, rows } = await issue({ ...base, ...patch });
    expect(res.status).toBe(200);
    expect(rows[0].budget ?? null).toBeNull();
  },
);
it("ignores extra fields and never stores identity or permission values", async () => {
  const extra = {
    name: "Asha",
    spice_preference: "high",
    id: "other-user",
    userId: "other-user",
    email: "admin@example.test",
    passwordHash: "x",
    role: "admin",
    admin: true,
    token: "t".repeat(43),
    tokenHash: "t",
    session: { create: { tokenHash: "t" } },
    expiresAt: "2099-01-01T00:00:00Z",
    safety: { filters: {} },
    allergiesDeclared: false,
    exclusions: [],
    addresses: [{ line: "Forged" }],
    version: 99,
  };
  const { res, rows } = await issue({ ...base, ...extra });
  expect(res.status).toBe(200);
  expect(res.body.token).not.toBe(extra.token);
  const { session, ...stored } = rows[0] as { session: { create: Profile } };
  expect(stored).toEqual({
    diet: "veg",
    city: "Bengaluru",
    budget: undefined,
    exclusions: ["peanut"],
    allergiesDeclared: true,
    cart: { create: {} },
  });
  expect(session.create.tokenHash).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(rows)).not.toMatch(/admin|other-user|Forged|2099/);
});
it.each([
  { diet: "egg" },
  { diet: "vegan" },
  { diet: undefined },
  { diet: null },
  { diet: ["veg"] },
  { city: "Atlantis" },
  { city: undefined },
  { city: null },
  { allergens: ["sesame"] },
  { allergens: "peanut" },
  { allergens: ["egg", "egg"] },
  { budget: 0 },
  { budget: -1 },
  { budget: 1.5 },
  { budget: "500" },
  { budget: 10000001 },
])("still rejects invalid recognized field %j", async (patch) => {
  const { res, rows } = await issue({ ...base, ...patch, note: "extra" });
  expect(res.status).toBe(400);
  expect(rows).toHaveLength(0);
});
it.each([[[]], [[base]], [{}]])("rejects a malformed profile %j", async (b) => {
  const { res, rows } = await issue(b);
  expect(res.status).toBe(400);
  expect(rows).toHaveLength(0);
});
