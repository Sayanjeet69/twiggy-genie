import { z } from "zod";
import { Allergen } from "../../database/generated/enums.js";
import { city, dishDiet, type Search } from "../catalogue/query.js";
import { CommerceError } from "./input.js";
import { mergedDiet } from "../mcp/policy.js";

// Only these fields cross the conversation/commerce boundary.
const cap = z.int().nonnegative().optional();
export const safetySchema = z.strictObject({
  filters: z
    .strictObject({
      city: city.optional(),
      diet: dishDiet.optional(),
      excludeAllergens: z.array(z.enum(Allergen)).max(7).optional(),
      maxTotal: cap,
      maxPrice: cap,
      maxEta: cap,
      minRestaurantRating: z.number().min(0).max(5).optional(),
      minDishRating: z.number().min(0).max(5).optional(),
      minSpice: cap,
      maxSpice: cap,
    })
    .default({}),
  unresolved: z.array(z.string().min(1)).max(65).default([]),
  question: z.enum(["meat", "choice", "nonvegExcluded"]).optional(),
  limitQuestions: z
    .array(z.enum(["budget", "spice", "eta", "rating"]))
    .max(4)
    .default([]),
});
export type Safety = z.infer<typeof safetySchema>;
export function held(state: Partial<Safety>) {
  return !!(
    state.question ||
    state.unresolved?.length ||
    state.limitQuestions?.length
  );
}
export function restrictCity(
  requested: Search["city"],
  active: Search["city"],
) {
  if (active && requested && requested !== active)
    throw new CommerceError(422, "City conflicts with active restrictions.");
  return requested ?? active;
}
export function restrictSearch(q: Search, { filters: f }: Safety) {
  q.city = restrictCity(q.city, f.city);
  q.diet = mergedDiet(f.diet ?? null, q.diet);
  q.excludeAllergens = [
    ...new Set([...q.excludeAllergens, ...(f.excludeAllergens ?? [])]),
  ];
  for (const key of ["maxTotal", "maxPrice", "maxEta", "maxSpice"] as const) {
    if (f[key] !== undefined) q[key] = Math.min(q[key] ?? Infinity, f[key]);
  }
  for (const key of ["minDishRating", "minRestaurantRating"] as const)
    if (f[key] !== undefined) q[key] = Math.max(q[key] ?? 0, f[key]);
  q.minSpice = Math.max(q.minSpice, f.minSpice ?? 0);
  return q;
}
