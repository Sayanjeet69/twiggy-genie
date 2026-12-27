import type { Gap, Leaders } from "../catalogue/service.js";
import {
  dietNames as diets,
  nameOf,
  type PickCard,
} from "../../shared/genie.js";
import type { Preferences } from "../commerce/input.js";
import type { Aspect } from "./intent.js";
import type { Filters } from "./policy.js";

// The fixed sentences above the cards. They state only what the code has checked.
const list = (items: string[]) =>
  items.join(", ").replace(/, ([^,]+)$/, " and $1");

const either = (items: string[]) =>
  items.join(", ").replace(/, ([^,]+)$/, " or $1");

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
const proper = /\b(?:chinese|(?:north|south) indian|hyderabadi|mysore)\b/g;
/** Why nothing matched: one sentence with only what the catalogue read has proven. */
export function absence(label: string, quoted: boolean, gap: Gap, f: Filters) {
  const { city, here, cities, limits, elsewhere } = gap;
  if (here === "no" && !elsewhere && quoted)
    return `No open restaurant has “${label}” in ${city} or any other city.`;
  const many = /(?:noodles|desserts)$/.test(label);
  const name = label.replace(proper, (words) =>
    words.replace(/\b[a-z]/g, (c) => c.toUpperCase()),
  );
  const lead = `No open restaurant in ${city} has ${name}`;
  if (here === "open") {
    const without = (f.excludeAllergens ?? []).map(nameOf);
    const reasons = {
      diet: `that ${many ? "are" : "is"} ${f.diet ? diets[f.diet] : "as asked"}`,
      excludeAllergens: "without listed " + either(without),
      maxTotal: "within ₹" + f.maxTotal + " in total",
      maxPrice: "at ₹" + f.maxPrice + " or less each",
      maxEta: "within the " + f.maxEta + " minute ETA limit",
      minSpice: "with spice " + f.minSpice + " or more",
      maxSpice: "with spice " + f.maxSpice + " or less",
      minDishRating: "with a dish rating of " + f.minDishRating + " or more",
      minRestaurantRating:
        "with a restaurant rating of " + f.minRestaurantRating + " or more",
    };
    if (limits.length)
      return `${lead} ${either(limits.map((l) => reasons[l]))}.`;
    // Each limit alone leaves a choice. Only all of them together leave none.
    const together = (Object.keys(reasons) as (keyof typeof reasons)[])
      .filter((k) => f[k] !== undefined)
      .map((k) => reasons[k]);
    return `${lead} ${list(together)}.`;
  }
  return (
    lead +
    (here === "closed"
      ? ` right now, because the restaurants that have ${many ? "them" : "it"} are not taking orders`
      : "") +
    "." +
    (cities.length
      ? ` You can find ${many ? "them" : "it"} in ${list(cities)}.`
      : "")
  );
}
const openings = {
  "": "Here",
  more: "Here",
  other: "Here",
  again: "Here again",
  cheaper: "Good news, here",
  milder: "Going gentler, here",
  spicier: "Turning up the heat, here",
  wider: "Looking wider, here",
};
export function intro(
  count: number,
  filters: Filters,
  saved: Preferences,
  kind: keyof typeof openings = "",
) {
  const q = /^[a-z][a-z '-]{0,60}$/.test(filters.q ?? "") ? filters.q : "";
  const sort = [
    kind === "more" || kind === "other"
      ? kind
      : kind && !["again", "wider"].includes(kind)
        ? kind
        : "",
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
type Dish = Omit<PickCard, "restaurant"> & { restaurant: { name: string } };
/** Lower is better. A dish without the fact comes last. */
export const measure = (p: PickCard, aspect: Aspect) =>
  ({
    price: p.price,
    mild: p.spice_level ?? Infinity,
    hot: -(p.spice_level ?? -Infinity),
    eta: p.eta?.minutes ?? Infinity,
    rating: -(p.rating ?? -Infinity),
  })[aspect];
const facts: Record<Aspect, { all: string; best: string; of: string }> = {
  price: { all: "cost ₹#", best: "the cheapest at ₹#", of: "₹#" },
  mild: {
    all: "have spice # out of 5",
    best: "the mildest, with spice # out of 5",
    of: "spice # out of 5",
  },
  hot: {
    all: "have spice # out of 5",
    best: "the spiciest, with spice # out of 5",
    of: "spice # out of 5",
  },
  eta: {
    all: "take about # minutes",
    best: "the quickest, at about # minutes",
    of: "about # minutes",
  },
  rating: {
    all: "are rated # out of 5",
    best: "the best rated, at # out of 5",
    of: "rated # out of 5",
  },
};
/** Which shown dish leads on each point. Ties name every dish. */
export function compared(
  picks: PickCard[],
  aspects: Aspect[] = ["price", "mild"],
) {
  return aspects
    .flatMap((aspect) => {
      const values = picks.map((p) => Math.abs(measure(p, aspect)));
      if (values.some((v) => v === Infinity)) return [];
      const lead = Math.min(...picks.map((p) => measure(p, aspect)));
      const hits = picks.filter((p) => measure(p, aspect) === lead);
      const say = (text: string) => text.replace("#", String(Math.abs(lead)));
      return hits.length === picks.length
        ? "They all " + say(facts[aspect].all) + "."
        : list(hits.map((p) => p.name + " from " + p.restaurant.name)) +
            (hits.length > 1 ? " are " : " is ") +
            say(facts[aspect].best) +
            ".";
    })
    .join(" ");
}
/** The estimate, and where it starts when no address is known. */
export const arrival = (eta: PickCard["eta"]) =>
  eta?.minutes == null
    ? ""
    : "about " +
      eta.minutes +
      " minutes" +
      (eta.kind === "approximate"
        ? " (an estimate from the city centre, not your address)"
        : " (a simulated estimate)");
/** What sets this dish apart from everything that fits, or nothing. */
export function standout(
  pick: Pick<PickCard, "id" | "rating" | "eta" | "price">,
  all: Leaders,
  f: Filters,
) {
  // An alternative is not one of the dishes that were asked for.
  if (all.total < 2 || !all.ids.has(pick.id)) return;
  const leads = [
    ["highest rated", all.rating, pick.rating],
    ["fastest", all.minutes, pick.eta?.minutes],
    ["cheapest", all.price, pick.price],
  ] as const;
  const hit = leads.find(
    ([, lead, value]) => lead.value === value && lead.count < all.total,
  );
  if (!hit) return;
  const what =
    f.q ?? (f.cuisine && f.cuisine !== "desserts" ? f.cuisine + " dish" : "");
  const others =
    f.diet ||
    f.excludeAllergens?.length ||
    f.minSpice ||
    f.maxSpice !== undefined ||
    f.maxEta !== undefined ||
    f.minDishRating ||
    f.minRestaurantRating;
  const cap = f.maxTotal ?? f.maxPrice;
  return [
    hit[1].count > 1 && "joint",
    hit[0],
    f.cuisine === "desserts" && !f.q ? "dessert" : what,
    cap !== undefined
      ? "within ₹" + cap + (f.maxTotal === undefined ? " each" : "")
      : f.city && "in " + f.city,
    others && "that fits your limits",
  ]
    .filter(Boolean)
    .join(" ");
}
/** The same as one line for a card. */
export function whyLine(...about: Parameters<typeof standout>) {
  const line = standout(...about);
  return line && line[0].toUpperCase() + line.slice(1);
}
/** Why this dish was chosen, from facts that the search has checked. */
export function chosen(pick: Dish, filters: Filters, why = "") {
  const { diet, maxTotal, maxPrice, maxEta, minSpice, maxSpice } = filters;
  const capped = why.includes("within ₹");
  const reasons = [
    why,
    !capped && maxTotal != null && "it fits your ₹" + maxTotal + " limit",
    !capped && maxPrice != null && "it is within ₹" + maxPrice + " each",
    minSpice && "it has the heat you asked for",
    maxSpice != null && "it is as mild as you asked",
    maxEta != null && "it should arrive within " + maxEta + " minutes",
  ].filter((s): s is string => !!s);
  const about = [
    pick.rating !== undefined && "rated " + pick.rating + " out of 5",
    pick.spice_level !== undefined && "spice " + pick.spice_level + " out of 5",
    diet && diets[diet],
    filters.excludeAllergens?.length &&
      "with no listed " +
        filters.excludeAllergens.join(", ").replace(/, ([^,]+)$/, " or $1"),
  ].filter(Boolean);
  return (
    "I picked the " +
    pick.name +
    " because " +
    (reasons.length
      ? list(reasons.slice(0, 2))
      : "it ranks first for what you asked") +
    (about.length ? " (" + about.join(", ") + ")" : "") +
    "."
  );
}
