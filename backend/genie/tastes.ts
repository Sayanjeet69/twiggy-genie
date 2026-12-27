import { dietMatches, preferenceFilter } from "../../shared/diet.js";
import type { Vocabulary } from "../catalogue/names.js";
import type { Preferences } from "../commerce/input.js";
import { swapRequest } from "./cart.js";
import { comparison } from "./intent.js";
import { cityIn, injection, type Filters } from "./policy.js";

// "Non-veg" and heat are tastes. A dish that the user names now says more about what
// they want, so a taste from an earlier message gives way when it rules that dish out.
// Every other diet, allergies, prices and times are limits and always stay.
const tastes = {
  nonveg: ["diet"],
  heat: ["minSpice", "maxSpice"],
} as const;
type Taste = keyof typeof tastes;

const edit = /^(?:please )?(?:remove|delete|cancel|swap|replace|track)\b/i;

/** The earlier tastes that no dish of this name can meet, or an empty list. */
function ruledOut(
  filters: Filters,
  message: string,
  named: readonly string[],
  { menu = [] }: Vocabulary,
  saved: Preferences,
): Taste[] {
  const held = [
    ...(filters.diet === "nonveg" ? (["nonveg"] as const) : []),
    ...(filters.minSpice || filters.maxSpice !== undefined
      ? (["heat"] as const)
      : []),
  ];
  if (
    !held.length ||
    !named.length ||
    edit.test(message) ||
    swapRequest(message.toLowerCase()) ||
    comparison(message) ||
    injection.test(message)
  )
    return [];
  const avoided = [
    ...(saved.exclusions ?? []),
    ...(filters.excludeAllergens ?? []),
  ];
  const allowed = menu.filter(
    (d) =>
      named.some((name) => d.name.includes(name)) &&
      dietMatches(d, preferenceFilter(saved.diet)) &&
      !d.allergens.some((a) => avoided.includes(a)),
  );
  const city = cityIn(message) ?? filters.city ?? saved.city;
  const near = allowed.filter((d) => !city || d.city === city);
  const dishes = near.length ? near : allowed;
  const meets = (kept: Taste[]) =>
    dishes.some(
      (d) =>
        (!kept.includes("nonveg") || d.veg_type === "nonveg") &&
        (!kept.includes("heat") ||
          (d.spice_level >= (filters.minSpice ?? 0) &&
            d.spice_level <= (filters.maxSpice ?? 5))),
    );
  if (!dishes.length || meets(held)) return [];
  // Give up one taste when that is enough.
  const one = held.find((t) => meets(held.filter((x) => x !== t)));
  return one ? [one] : held;
}

export function withoutOldTastes(
  filters: Filters,
  ...rest: [string, readonly string[], Vocabulary, Preferences]
) {
  const gone = ruledOut(filters, ...rest);
  const next = { ...filters };
  for (const taste of gone) for (const key of tastes[taste]) delete next[key];
  return { filters: next, gone };
}

/** Says what gave way. A taste that this message states again did not. */
export function setAside(
  gone: Taste[],
  before: Filters,
  now: Filters,
  dish: string,
) {
  const words = gone
    .filter((t) => tastes[t].every((key) => now[key] === undefined))
    .map((t) =>
      t === "nonveg" ? "“non-veg”" : before.minSpice ? "“spicy”" : "“mild”",
    );
  return words.length
    ? `I set aside ${words.join(" and ")} from before, because no ${dish} here fits ${words.length > 1 ? "them" : "it"}. `
    : "";
}
