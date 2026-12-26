import type { PickCard } from "../../shared/genie.js";
import type { Preferences } from "../commerce/input.js";
import type { Filters } from "./policy.js";

// The fixed sentences above the cards. They state only what the code has checked.
const diets = {
  veg: "vegetarian",
  jain: "Jain-friendly",
  egg: "egg dishes",
  eggetarian: "vegetarian or egg",
  nonveg: "non-vegetarian",
};
const list = (items: string[]) =>
  items.join(", ").replace(/, ([^,]+)$/, " and $1");

/** Every active limit, as in ": vegetarian, up to ₹300 in total". */
export function limitsOf(filters: Filters, saved: Preferences) {
  const { diet, maxEta, maxSpice, minSpice, excludeAllergens } = filters;
  const limits = [
    diet && diets[diet],
    excludeAllergens?.length &&
      "with no listed " +
        excludeAllergens.join(", ").replace(/, ([^,]+)$/, " or $1"),
    minSpice && "spice " + minSpice + " or more",
    maxSpice != null && "spice " + maxSpice + " or less",
    filters.minRestaurantRating != null &&
      "restaurant rated " + filters.minRestaurantRating + " or more",
    filters.minDishRating != null &&
      "dish rated " + filters.minDishRating + " or more",
    filters.maxPrice != null && "up to ₹" + filters.maxPrice + " each",
    filters.maxTotal != null && "up to ₹" + filters.maxTotal + " in total",
    maxEta != null &&
      "an estimated " +
        maxEta +
        " minutes or less" +
        (saved.lat === null ? " from the city centre, not your address" : ""),
  ].filter((s): s is string => !!s);
  return limits.length ? ": " + limits.join(", ") : "";
}
const openings = {
  "": "Here",
  more: "Here",
  again: "Here again",
  cheaper: "Good news, here",
  milder: "Going gentler, here",
  spicier: "Turning up the heat, here",
};
export function intro(
  count: number,
  filters: Filters,
  saved: Preferences,
  kind: keyof typeof openings = "",
) {
  const q = /^[a-z][a-z '-]{0,60}$/.test(filters.q ?? "") ? filters.q : "";
  const sort = [
    kind === "more" ? "more" : kind && kind !== "again" ? kind : "",
    q || filters.cuisine,
    count === 1 ? "pick" : "picks",
  ];
  return (
    openings[kind] +
    (count === 1 ? " is " : " are ") +
    count +
    " " +
    sort.filter(Boolean).join(" ") +
    (filters.city ? " in " + filters.city : "") +
    limitsOf(filters, saved) +
    "."
  );
}
/** Which shown dish is cheapest and which is mildest. Ties name every dish. */
export function compared(picks: PickCard[]) {
  const say = (hits: PickCard[], all: string, one: string) =>
    hits.length === picks.length
      ? "They all " + all + "."
      : list(hits.map((p) => p.name + " from " + p.restaurant.name)) +
        (hits.length > 1 ? " are " : " is ") +
        one +
        ".";
  const price = Math.min(...picks.map((p) => p.price));
  const text = say(
    picks.filter((p) => p.price === price),
    "cost ₹" + price,
    "the cheapest at ₹" + price,
  );
  if (picks.some((p) => p.spice_level === undefined)) return text;
  const spice = Math.min(...picks.map((p) => p.spice_level!));
  return (
    text +
    " " +
    say(
      picks.filter((p) => p.spice_level === spice),
      "have spice " + spice + " out of 5",
      "the mildest, with spice " + spice + " out of 5",
    )
  );
}
