import { z } from "zod";
import { Allergen } from "../../database/generated/enums.js";
import { city, dishDiet, type Search } from "../catalogue/query.js";
import { guessOf } from "../../shared/genie.js";
import { isAllergen, isFragment } from "../genie/exclusions.js";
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
  // Unverifiable exclusions the user confirmed. Only an explicit removal ends one.
  confirmed: z.array(z.string().min(1)).max(65).optional(),
  question: z.enum(["meat", "choice", "nonvegExcluded"]).optional(),
  limitQuestions: z
    .array(z.enum(["budget", "spice", "eta", "rating"]))
    .max(4)
    .default([]),
});
export type Safety = z.infer<typeof safetySchema>;
/** The filters themselves are unclear, so not even a search is possible. */
export const unclear = (state: Partial<Safety>) =>
  !!(state.question || state.limitQuestions?.length);
/** Nothing may be added or ordered. */
export const held = (state: Partial<Safety>) =>
  unclear(state) || !!state.unresolved?.length || !!state.confirmed?.length;
export const limitsFor = (state: Partial<Safety>) => ({
  blocked: held(state),
  ...(state.unresolved?.length || state.confirmed?.length
    ? {
        restriction: {
          pending: state.unresolved ?? [],
          confirmed: state.confirmed ?? [],
        },
      }
    : {}),
});
/** Drops fragments that cannot name food. Safe to repeat. */
export function repaired(state: Safety): Safety {
  const unresolved = state.unresolved.filter((t) => !isFragment(t));
  return unresolved.length === state.unresolved.length
    ? state
    : { ...state, unresolved };
}
/** The answer to one exact question, or undefined when it is out of date. */
export function answered(
  state: Safety,
  term: string,
  answer: "yes" | "no" | "remove",
): Safety | undefined {
  const { unresolved, confirmed = [], filters } = state;
  const without = (terms: string[]) => terms.filter((t) => t !== term);
  if (answer === "remove")
    return confirmed.includes(term)
      ? { ...state, confirmed: without(confirmed) }
      : undefined;
  if (!unresolved.includes(term)) return;
  const next = { ...state, unresolved: without(unresolved) };
  const guess = guessOf(term);
  // A wrong guess says nothing about the word itself, so that is asked next.
  if (guess && answer === "no")
    return {
      ...next,
      unresolved: [...new Set([...next.unresolved, "“" + term + "”"])],
    };
  if (answer === "no") return next;
  const label = guess ?? term;
  if (isAllergen(label))
    return {
      ...next,
      filters: {
        ...filters,
        excludeAllergens: [
          ...new Set([...(filters.excludeAllergens ?? []), label]),
        ],
      },
    };
  return { ...next, confirmed: [...new Set([...confirmed, term])] };
}
export function restrictCity(
  requested: Search["city"],
  active: Search["city"],
) {
  if (active && requested && requested !== active)
    throw new CommerceError(422, "City conflicts with active restrictions.");
  return requested ?? active;
}
export function restrictSearch(q: Search, { filters: f, unresolved }: Safety) {
  q.city = restrictCity(q.city, f.city);
  q.diet = mergedDiet(f.diet ?? null, q.diet);
  q.excludeAllergens = [
    ...new Set([
      ...q.excludeAllergens,
      ...(f.excludeAllergens ?? []),
      // The safe reading applies until the user answers.
      ...unresolved.map((t) => guessOf(t) ?? t).filter(isAllergen),
    ]),
  ];
  for (const key of ["maxTotal", "maxPrice", "maxEta", "maxSpice"] as const) {
    if (f[key] !== undefined) q[key] = Math.min(q[key] ?? Infinity, f[key]);
  }
  for (const key of ["minDishRating", "minRestaurantRating"] as const)
    if (f[key] !== undefined) q[key] = Math.max(q[key] ?? 0, f[key]);
  q.minSpice = Math.max(q.minSpice, f.minSpice ?? 0);
  return q;
}
