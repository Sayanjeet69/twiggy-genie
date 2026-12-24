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
export const evaluatorProfile = z.strictObject({
  diet: preferenceDiet,
  allergens: prefs.shape.exclusions.optional(),
  city,
  budget: prefs.shape.budget.unwrap(),
});
export type EvaluatorProfile = z.infer<typeof evaluatorProfile>;
export type Preferences = z.infer<typeof prefs>;
export const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("logout") }),
  z.strictObject({ action: z.literal("preferences") }),
  z.strictObject({
    action: z.literal("save"),
    version,
    preferences: prefs,
    confirmRemoval: z.literal(true).optional(),
  }),
  z.strictObject({ action: z.literal("cart") }),
  z.strictObject({ action: z.literal("add"), dishId, quantity, version }),
  z.strictObject({ action: z.literal("update"), dishId, quantity, version }),
  z.strictObject({ action: z.literal("remove"), dishId, version }),
  z.strictObject({ action: z.literal("clear"), version }),
  z.strictObject({
    action: z.literal("preview"),
    version,
    maxEta,
    reference: z
      .string()
      .regex(/^quote_[a-f0-9]{64}$/)
      .optional(),
  }),
  z.strictObject({ action: z.literal("mcpPreview"), version, maxEta }),
  z.strictObject({
    action: z.literal("mcpPlace"),
    confirmation_id: secret,
    approveAbove2000: z.boolean().optional(),
  }),
  z.strictObject({ action: z.literal("inspect"), version, maxEta }),
  z.strictObject({
    action: z.literal("confirm"),
    ...approval,
    approve: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("extra"),
    ...approval,
    approveAbove2000: z.literal(true),
  }),
  z.strictObject({ action: z.literal("place"), ...approval }),
  z.strictObject({ action: z.literal("track"), orderId }),
  z.strictObject({ action: z.literal("cancel"), orderId }),
]);
export type Command = z.infer<typeof command>;
