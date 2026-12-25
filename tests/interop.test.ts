import { createHash } from "node:crypto";
import { once } from "node:events";
import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createApp } from "../backend/app.js";
import { catalogue } from "../backend/catalogue/service.js";
import { CommerceError } from "../backend/commerce/input.js";
import { commerce } from "../backend/commerce/service.js";
import type { Tx } from "../backend/commerce/store.js";
import { connect } from "../backend/mcp/client.js";

const token = "a".repeat(43);
const id = "3f0c1d8e-5b1a-4c56-9b0e-0d4f6a1b2c3d";
const proof = "p".repeat(43);
const now = () => new Date("2026-12-23T13:00:00+05:30");
const tx = {
  $queryRaw: async (_sql: unknown, key: string) =>
    key === createHash("sha256").update(token).digest("hex")
      ? [
          {
            userId: "one",
            version: 7,
            expiresAt: new Date(+now() + 600000),
            safety: {},
            diet: null,
            exclusions: null,
            budget: null,
            city: null,
            lat: null,
            lng: null,
          },
        ]
      : [],
} as unknown as Tx;
// Records what each tool sends to the service. Output is not under test here.
const execute = vi.fn(async (...sent: unknown[]) => {
  expect(sent[0]).toBe(token);
  throw new CommerceError(418, "reached");
});
const menus = vi.fn(async () => []);
const app = createApp(async () => 1, catalogue(menus, now), {
  ...commerce((fn) => fn(tx), now),
  execute,
} as unknown as ReturnType<typeof commerce>).listen(0, "127.0.0.1");
let client: Client;
beforeAll(async () => {
  if (!app.listening) await once(app, "listening");
  const address = app.address();
  if (!address || typeof address === "string") throw Error();
  client = await connect(
    new URL("http://127.0.0.1:" + address.port + "/mcp"),
    token,
  );
});
afterAll(async () => {
  await client.close();
  app.close();
});
beforeEach(() => void vi.clearAllMocks());
async function call(name: string, args: object) {
  const result = await client.callTool({
    name,
    arguments: args as Record<string, unknown>,
  });
  const [text] = result.content;
  return {
    error: result.isError,
    text: text?.type === "text" ? text.text : "",
    sent: execute.mock.calls.at(-1)?.[1],
  };
}

const swap = { reason: "cheaper", price: 100 };
it.each([
  [
    "add_to_cart",
    { dishId: "D0001" },
    { action: "add", dishId: "D0001", quantity: 1 },
  ],
  [
    "add_to_cart",
    { dish_id: "D0001", quantity: 3 },
    { action: "add", dishId: "D0001", quantity: 3 },
  ],
  [
    "add_to_cart",
    { version: 7, dishId: "D0001", quantity: 2 },
    { action: "add", version: 7, dishId: "D0001", quantity: 2 },
  ],
  [
    "update_cart",
    { dish_id: "D0001", quantity: 2 },
    { action: "update", dishId: "D0001", quantity: 2 },
  ],
  [
    "update_cart",
    {
      dish_id: "D0001",
      quantity: 2,
      replacement: { dish_id: "D0002", ...swap },
    },
    {
      action: "update",
      dishId: "D0001",
      quantity: 2,
      replacement: { dishId: "D0002", ...swap },
    },
  ],
  [
    "remove_from_cart",
    { dish_id: "D0001" },
    { action: "remove", dishId: "D0001" },
  ],
  ["preview_order", {}, { action: "mcpPreview" }],
  ["preview_order", { version: 7 }, { action: "mcpPreview", version: 7 }],
  [
    "place_order",
    { confirmationId: proof },
    { action: "mcpPlace", confirmation_id: proof },
  ],
  [
    "place_order",
    { confirmation_id: proof, approveExtra: true },
    { action: "mcpPlace", confirmation_id: proof, approveExtra: true },
  ],
  [
    "place_order",
    { confirmationId: proof, approveAbove2000: true },
    { action: "mcpPlace", confirmation_id: proof, approveExtra: true },
  ],
  ["track_order", { order_id: id }, { action: "track", orderId: id }],
  ["cancel_order", { order_id: id }, { action: "cancel", orderId: id }],
  // Both names with one value are not a conflict.
  [
    "track_order",
    { order_id: id, orderId: id },
    { action: "track", orderId: id },
  ],
])("%s accepts %j", async (name, args, sent) => {
  const result = await call(name, args);
  expect(result.text).toBe("reached");
  // Omitted versions stay omitted, so the service resolves them under its lock.
  expect(JSON.parse(JSON.stringify(result.sent))).toEqual(sent);
});
it("accepts restaurant_id for a menu", async () => {
  expect((await call("get_menu", { restaurant_id: "R001" })).text).toBe(
    "Restaurant not found.",
  );
  expect(menus.mock.calls[0]).toContainEqual({ id: "R001" });
});
it.each([
  ["add_to_cart", { dishId: "D0001", dish_id: "D0002" }, "dish_id"],
  ["remove_from_cart", { dishId: "D0001", dish_id: "D0002" }, "dish_id"],
  [
    "get_menu",
    { restaurantId: "R001", restaurant_id: "R002" },
    "restaurant_id",
  ],
  ["cancel_order", { orderId: id, order_id: id.replace("3", "4") }, "order_id"],
  [
    "place_order",
    { confirmation_id: proof, confirmationId: "q".repeat(43) },
    "confirmationId",
  ],
  [
    "place_order",
    { confirmation_id: proof, approveExtra: false, approveAbove2000: true },
    "approveAbove2000",
  ],
  [
    "place_order",
    { confirmation_id: proof, approveExtra: true, approveAbove2000: false },
    "approveAbove2000",
  ],
])("%s rejects conflicting names %j", async (name, args, alias) => {
  const result = await call(name, args);
  expect(result.error).toBe(true);
  expect(result.text).toMatch(/conflicting values/i);
  expect(result.text).toContain(alias);
  expect(execute).not.toHaveBeenCalled();
  expect(menus).not.toHaveBeenCalled();
});
it.each([
  ["add_to_cart", {}],
  ["add_to_cart", { dish_id: "D1" }],
  ["add_to_cart", { dishId: "D0001", dishID: "D0001" }],
  ["add_to_cart", { dishId: "D0001", quantity: 0 }],
  ["add_to_cart", { dishId: "D0001", version: -1 }],
  ["add_to_cart", { dishId: "D0001", version: null }],
  // An absolute quantity is never guessed.
  ["update_cart", { dishId: "D0001" }],
  ["update_preferences", { diet: "veg" }],
  ["search_dishes", { dish_id: "D0001" }],
])("%s still rejects %j", async (name, args) => {
  expect((await call(name, args)).error).toBe(true);
  expect(execute).not.toHaveBeenCalled();
});
it("publishes the canonical contract and the exact approval step", async () => {
  const { tools } = await client.listTools();
  const schema = (name: string) =>
    tools.find((t) => t.name === name)!.inputSchema;
  expect(schema("add_to_cart").required).toEqual(["dishId"]);
  expect(schema("update_cart").required?.sort()).toEqual([
    "dishId",
    "quantity",
  ]);
  expect(schema("remove_from_cart").required).toEqual(["dishId"]);
  expect(schema("place_order").required).toEqual(["confirmation_id"]);
  expect(Object.keys(schema("place_order").properties!)).toContain(
    "approveAbove2000",
  );
  for (const tool of tools) {
    expect(tool.inputSchema.type, tool.name).toBe("object");
    expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
    // Some hosts reject these at the top level.
    for (const key of ["anyOf", "oneOf", "allOf"])
      expect(tool.inputSchema, tool.name).not.toHaveProperty(key);
  }
  expect(tools.find((t) => t.name === "place_order")!.description).toMatch(
    /first call places nothing.*same confirmation_id and approveExtra: true/,
  );
});
