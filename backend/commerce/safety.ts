import { z } from "zod";
import { Allergen, Diet } from "../../database/generated/enums.js";
import { city, type Search } from "../catalogue/query.js";
import { CommerceError } from "./input.js";
import { mergedDiet } from "../mcp/policy.js";

// Only these fields cross the conversation/commerce boundary.
const cap = z.int().nonnegative().optional();
export const safetySchema = z.strictObject({
  filters: z
    .strictObject({
      city: city.optional(),
      diet: z.enum([...Object.values(Diet), "jain"] as const).optional(),
      excludeAllergens: z.array(z.enum(Allergen)).max(7).optional(),
      maxTotal: cap,
      maxPrice: cap,
      maxEta: cap,
      minSpice: cap,
      maxSpice: cap,
    })
    .default({}),
  unresolved: z.array(z.string().min(1)).max(65).default([]),
  question: z.enum(["meat", "choice", "nonvegExcluded"]).optional(),
  limitQuestions: z
    .array(z.enum(["budget", "spice", "eta"]))
    .max(3)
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
  if (f.diet === "egg") {
    if (q.diet && q.diet !== "egg")
      throw new CommerceError(422, "Diet conflicts with active restrictions.");
    q.diet = "egg";
  } else q.diet = mergedDiet(f.diet ?? null, q.diet);
  q.excludeAllergens = [
    ...new Set([...q.excludeAllergens, ...(f.excludeAllergens ?? [])]),
  ];
  for (const key of ["maxTotal", "maxPrice", "maxEta", "maxSpice"] as const) {
    if (f[key] !== undefined) q[key] = Math.min(q[key] ?? Infinity, f[key]);
  }
  q.minSpice = Math.max(q.minSpice, f.minSpice ?? 0);
  return q;
}
