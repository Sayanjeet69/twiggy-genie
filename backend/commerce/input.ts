import { z } from "zod";
import { Allergen } from "../../database/generated/enums.js";
import { city } from "../catalogue/query.js";

export class CommerceError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export const secret = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const version = z.int().min(0).max(2147483646);
export const dishId = z.string().regex(/^D\d{4}$/);
export const swap = z.strictObject({
  dishId,
  reason: z.enum(["cheaper", "milder"]),
  price: z.int().positive(),
});
const replacement = swap.optional();
// Only MCP may omit it. The service then uses the version it holds under lock.
const mcpVersion = version.optional();
export const quantity = z.int().min(1).max(100);
export const orderId = z.uuid();
export const maxEta = z.int().min(1).max(1440).optional();
const approval = {
  version,
  token: secret,
  total: z.int().positive().max(2147483647),
};
export const preferenceDiet = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export const prefs = z
  .strictObject({
    diet: preferenceDiet.nullable(),
    exclusions: z
      .array(z.enum(Allergen))
      .max(7)
      .refine((a) => new Set(a).size === a.length)
      .nullable(),
    city: city.nullable(),
    lat: z.number().min(-90).max(90).nullable(),
    lng: z.number().min(-180).max(180).nullable(),
    budget: z.int().min(1).max(10000000).nullable(),
  })
  .refine((p) => (p.lat === null) === (p.lng === null));
// Unknown fields are dropped, so they cannot reach the user or session record.
export const evaluatorProfile = z.object({
  diet: preferenceDiet,
  allergens: prefs.shape.exclusions.optional(),
  city,
  budget: prefs.shape.budget.optional(),
});
export type EvaluatorProfile = z.infer<typeof evaluatorProfile>;
export type Preferences = z.infer<typeof prefs>;
const label = z.string().trim().min(1).max(40);
export const address = z
  .strictObject({
    label,
    line: z.string().trim().min(3).max(200),
    city,
    postalCode: z
      .string()
      .regex(/^[1-9][0-9]{5}$/)
      .nullable()
      .default(null),
    lat: prefs.shape.lat.default(null),
    lng: prefs.shape.lng.default(null),
  })
  .refine((a) => (a.lat === null) === (a.lng === null));
export const addressBook = z
  .array(address.safeExtend({ id: z.uuid(), active: z.boolean() }))
  .max(10)
  .default([]);
export type Address = z.infer<typeof addressBook>[number];
export const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("me") }),
  z.strictObject({ action: z.literal("history") }),
  z.strictObject({ action: z.literal("addresses") }),
  z.strictObject({ action: z.literal("addAddress"), version, address }),
  z.strictObject({
    action: z.literal("editAddress"),
    version,
    id: z.uuid(),
    address,
  }),
  z.strictObject({ action: z.literal("deleteAddress"), version, id: z.uuid() }),
  z.strictObject({
    action: z.literal("selectAddress"),
    version,
    id: z.uuid(),
    confirmCityChange: z.literal(true).optional(),
    emptyCart: z.literal(true).optional(),
  }),
  // The user's own tap in the browser. A chat message only offers it.
  z.strictObject({
    action: z.literal("switchCity"),
    version,
    city,
    emptyCart: z.literal(true).optional(),
  }),
  z.strictObject({
    action: z.literal("newChat"),
    version,
    forget: z.literal(true).optional(),
    emptyCart: z.literal(true).optional(),
  }),
  z.strictObject({
    action: z.literal("dropLimit"),
    version,
    limit: z.enum([
      "city",
      "diet",
      "excludeAllergens",
      "maxTotal",
      "maxPrice",
      "maxEta",
      "minSpice",
      "maxSpice",
      "minDishRating",
      "minRestaurantRating",
    ]),
    allergen: z.enum(Allergen).optional(),
    confirmRemoval: z.literal(true).optional(),
  }),
  z.strictObject({ action: z.literal("logout") }),
  z.strictObject({ action: z.literal("preferences") }),
  z.strictObject({
    action: z.literal("save"),
    version,
    preferences: prefs,
    displayName: z.string().trim().min(1).max(80).nullable().optional(),
    confirmRemoval: z.literal(true).optional(),
    emptyCart: z.literal(true).optional(),
  }),
  z.strictObject({ action: z.literal("cart") }),
  z.strictObject({
    action: z.literal("add"),
    dishId,
    quantity,
    version: mcpVersion,
    switchRestaurant: z.literal(true).optional(),
  }),
  z.strictObject({
    action: z.literal("update"),
    dishId,
    quantity,
    version: mcpVersion,
    replacement,
  }),
  z.strictObject({ action: z.literal("remove"), dishId, version: mcpVersion }),
  z.strictObject({ action: z.literal("clear"), version }),
  z
    .strictObject({
      action: z.literal("restriction"),
      version,
      term: z.string().min(1).max(4000),
      answer: z.enum(["yes", "no", "remove"]),
      confirmRemoval: z.literal(true).optional(),
    })
    .refine((c) => c.answer !== "remove" || c.confirmRemoval),
  z.strictObject({
    action: z.literal("preview"),
    version,
    maxEta,
    reference: z
      .string()
      .regex(/^quote_[a-f0-9]{64}$/)
      .optional(),
  }),
  z.strictObject({
    action: z.literal("mcpPreview"),
    version: mcpVersion,
    maxEta,
  }),
  z
    .strictObject({
      action: z.literal("mcpPlace"),
      confirmation_id: secret,
      approveExtra: z.boolean().optional(),
      approveAbove2000: z.boolean().optional(),
    })
    .refine(
      (c) =>
        c.approveExtra === undefined ||
        c.approveAbove2000 === undefined ||
        c.approveExtra === c.approveAbove2000,
    ),
  z.strictObject({ action: z.literal("inspect"), version: mcpVersion, maxEta }),
  z.strictObject({
    action: z.literal("confirm"),
    ...approval,
    approve: z.literal(true),
  }),
  z
    .strictObject({
      action: z.literal("extra"),
      ...approval,
      approveExtra: z.literal(true).optional(),
      approveAbove2000: z.literal(true).optional(),
    })
    .refine((c) => c.approveExtra || c.approveAbove2000),
  z.strictObject({ action: z.literal("place"), ...approval }),
  z.strictObject({ action: z.literal("track"), orderId }),
  z.strictObject({ action: z.literal("cancel"), orderId }),
]);
export type Command = z.infer<typeof command>;
