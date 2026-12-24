import { preferenceFilter } from "../../shared/diet.js";
import { CommerceError, type Preferences } from "../commerce/input.js";
import { customer } from "../catalogue/delivery.js";
import type { Search } from "../catalogue/query.js";

export function mergedDiet(
  saved: Search["diet"] | null,
  requested: Search["diet"],
) {
  if (!saved) return requested;
  if (!requested || saved === requested) return saved;
  if (saved === "eggetarian" && requested !== "nonveg") return requested;
  if (requested === "eggetarian" && saved !== "nonveg") return saved;
  if (
    (saved === "jain" && requested === "veg") ||
    (saved === "veg" && requested === "jain")
  )
    return "jain";
  throw new CommerceError(
    422,
    "No matches. Requested diet conflicts with saved diet.",
  );
}
export function canTightenDiet(
  saved: Preferences["diet"],
  next: Preferences["diet"],
) {
  if (!saved || saved === next) return true;
  if (!next || next === "nonveg") return false;
  return mergedDiet(preferenceFilter(saved) ?? null, next) === next;
}
export function deliveryCity(saved: Preferences, city?: Search["city"]) {
  const place =
    saved.city ??
    customer({ lat: saved.lat ?? undefined, lng: saved.lng ?? undefined })
      ?.city;
  if (city && place && place !== city)
    throw new CommerceError(
      422,
      "No matches. City conflicts with saved location.",
    );
  return city ?? (place as Search["city"]);
}
export function mergeSearch(saved: Preferences, q: Search): Search {
  if (
    saved.lat !== null &&
    q.lat !== undefined &&
    (q.lat !== saved.lat || q.lng !== saved.lng)
  )
    throw new CommerceError(
      422,
      "Use saved coordinates or update them in the trusted client.",
    );
  return {
    ...q,
    city: deliveryCity(saved, q.city),
    lat: saved.lat ?? q.lat,
    lng: saved.lng ?? q.lng,
    diet: mergedDiet(preferenceFilter(saved.diet) ?? null, q.diet),
    excludeAllergens: [
      ...new Set([...(saved.exclusions ?? []), ...q.excludeAllergens]),
    ],
    maxTotal:
      saved.budget === null
        ? q.maxTotal
        : Math.min(saved.budget, q.maxTotal ?? Infinity),
  };
}
export function displayPreferences(p: Preferences, version: number) {
  return {
    version,
    diet: p.diet,
    exclusions: p.exclusions,
    city: p.city,
    hasCoordinates: p.lat !== null,
    budget: p.budget,
  };
}
