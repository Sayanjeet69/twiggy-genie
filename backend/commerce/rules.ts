import type {
  Allergen,
  Diet,
  OrderStatus,
} from "../../database/generated/enums.js";
import {
  customer,
  distanceKm,
  estimate,
  hoursNotice,
  origin,
} from "../catalogue/delivery.js";
import { preferenceFilter, dietMatches } from "../../shared/diet.js";
import { dietNames, nameOf } from "../../shared/genie.js";
import { CommerceError, type Preferences } from "./input.js";

import type { Safety } from "./safety.js";
export type Line = {
  dishRating?: number;
  restaurantRating?: number;
  spice_level: number;
  dishId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  veg_type: Diet;
  jain_friendly: boolean;
  allergens: Allergen[];
  prep_minutes: number;
  restaurantId: string;
  restaurantName: string;
  city: string;
  lat: number;
  lng: number;
  is_open: boolean;
  open_hours: string;
};
export function location(p: Preferences) {
  return customer({
    city: p.city ?? undefined,
    lat: p.lat ?? undefined,
    lng: p.lng ?? undefined,
  });
}
export function subtotal(items: Pick<Line, "unitPrice" | "quantity">[]) {
  let total = 0;
  for (const i of items) {
    if (
      !Number.isInteger(i.quantity) ||
      i.quantity < 1 ||
      i.quantity > 100 ||
      !Number.isInteger(i.unitPrice) ||
      i.unitPrice <= 0
    )
      throw new CommerceError(422, "Invalid price or quantity.");
    total += i.unitPrice * i.quantity;
    if (total > 2147483647)
      throw new CommerceError(422, "Subtotal exceeds supported amount.");
  }
  return total;
}
// The saved budget is a default preference. Going over it needs a warning and one
// extra approval. Limits stated in chat are hard and are checked separately.
export function budgetWarning(total: number, budget: number | null) {
  return budget !== null && total > budget
    ? "Total is ₹" +
        (total - budget) +
        " over your saved budget of ₹" +
        budget +
        ". Checkout needs one extra approval."
    : undefined;
}
export function cartWarnings(
  lines: Pick<Line, "is_open" | "open_hours" | "restaurantName">[],
  total: number,
  budget: number | null,
  at: Date,
) {
  const r = lines[0];
  const hours = r && hoursNotice(r.is_open, r.open_hours, at);
  return [
    budgetWarning(total, budget),
    hours &&
      r.restaurantName +
        " is taking orders but is outside its listed hours (" +
        r.open_hours +
        " IST).",
  ].filter((w) => w !== undefined);
}
/** Every diet and allergen that a quote is checked against, each named once. */
function appliedLimits(p: Preferences, f: Safety["filters"]) {
  // A saved "nonveg" restricts nothing.
  const diets = [preferenceFilter(p.diet), f.diet].filter((d) => !!d);
  const avoided = [...(p.exclusions ?? []), ...(f.excludeAllergens ?? [])];
  const once = (names: string[]) => [...new Set(names)];
  return {
    diets: once(diets.map((d) => dietNames[d])),
    avoided: once(avoided.map(nameOf)),
  };
}
/**
 * The diet and allergy limits that this review was checked against, from the profile
 * and from the chat. An empty list of allergies was declared. Null was never asked.
 */
function limitLines(p: Preferences, f: Safety["filters"]) {
  const { diets, avoided } = appliedLimits(p, f);
  return [
    diets.length
      ? "Diet applied: " + diets.join(", ") + "."
      : p.diet
        ? ""
        : "No dietary preference specified.",
    avoided.length
      ? "Allergens avoided: " + avoided.join(", ") + "."
      : p.exclusions
        ? "No known allergies, as you told Twiggy."
        : "Allergy information not provided.",
  ].filter(Boolean);
}
export type SafetyCheck = { ok: boolean; text: string };
/**
 * The checks behind a quote, for the review in the browser. The quote exists only
 * when each of them passed. What nobody told Twiggy is listed without a tick, and a
 * group learns only that its members' restrictions were checked.
 */
export function safetyChecks(
  q: ReturnType<typeof quote>,
  f: Safety["filters"],
  group?: { unknown: boolean },
): SafetyCheck[] {
  const { preferences: p, total } = q;
  const { diets, avoided } = appliedLimits(p, f);
  const passed = (text: string) => ({ ok: true, text });
  const open = (text: string) => ({ ok: false, text });
  const own = [
    diets.length > 0 && passed("Diet: " + diets.join(", ")),
    avoided.length
      ? passed("No " + avoided.join(", ") + " by label")
      : !p.exclusions && open("Allergies: not provided"),
    q.overBudget
      ? open(`₹${total - p.budget!} over your saved budget of ₹${p.budget}`)
      : p.budget !== null && f.maxTotal === undefined
        ? passed("Within your saved budget of ₹" + p.budget)
        : false,
    f.maxTotal !== undefined && passed("Within your limit of ₹" + f.maxTotal),
  ];
  const shared = [
    passed("Everyone’s restrictions checked"),
    group?.unknown && open("Some allergies: not provided"),
  ];
  return [
    ...(group ? shared : own),
    passed(q.restaurant.name + " is taking orders"),
    passed("Price confirmed: ₹" + total),
  ].filter((c): c is SafetyCheck => !!c);
}
export function quote(
  lines: Line[],
  p: Preferences,
  at: Date,
  speed: number,
  maxEta: number | null,
  f: Safety["filters"] = {},
  /** A group order. Its limits belong to several people, so none is named. */
  shared = false,
) {
  const r = lines[0];
  if (!r) throw new CommerceError(409, "Cart is empty.");
  if (lines.some((l) => l.restaurantId !== r.restaurantId))
    throw new CommerceError(409, "Clear the cart before changing restaurants.");
  if (!r.is_open) throw new CommerceError(422, "Restaurant is unavailable.");
  const point = location(p);
  if ((p.city && p.city !== r.city) || (point && point.city !== r.city))
    throw new CommerceError(422, "Restaurant and delivery city differ.");
  for (const d of lines) {
    if (
      (f.city && f.city !== r.city) ||
      !dietMatches(d, f.diet) ||
      d.allergens.some((a) => f.excludeAllergens?.includes(a)) ||
      (d.dishRating ?? 0) < (f.minDishRating ?? 0) ||
      (d.restaurantRating ?? 0) < (f.minRestaurantRating ?? 0) ||
      d.unitPrice > (f.maxPrice ?? Infinity) ||
      d.spice_level < (f.minSpice ?? 0) ||
      d.spice_level > (f.maxSpice ?? 5)
    )
      throw new CommerceError(422, "Cart conflicts with active restrictions.");
    if (!dietMatches(d, preferenceFilter(p.diet)))
      throw new CommerceError(
        422,
        "Diet restriction conflicts with " + d.dishId,
      );
    if (d.allergens.some((a) => p.exclusions?.includes(a)))
      throw new CommerceError(
        422,
        "Allergen exclusion conflicts with " + d.dishId,
      );
  }
  const total = subtotal(lines);
  if (total > (f.maxTotal ?? Infinity))
    throw new CommerceError(
      422,
      "Subtotal exceeds the ₹" + f.maxTotal + " limit set in chat.",
    );
  const overBudget = !!budgetWarning(total, p.budget);
  const from = point
    ? { ...point, approximate: false }
    : origin({ city: p.city ?? f.city });
  const km = from ? distanceKm(r.lat, r.lng, from.lat, from.lng) : null;
  const eta = estimate(
    km,
    Math.max(...lines.map((d) => d.prep_minutes)),
    speed,
    from?.approximate,
  );
  if (f.maxEta !== undefined) maxEta = Math.min(maxEta ?? Infinity, f.maxEta);
  if (maxEta !== null && (eta.minutes === null || eta.minutes > maxEta))
    throw new CommerceError(
      422,
      eta.minutes === null
        ? "Set a delivery city or coordinates before requesting an ETA limit."
        : "Estimated time exceeds the limit.",
    );
  const warnings = [
    ...cartWarnings(lines, total, p.budget, at),
    "Allergens reflect catalogue labels only. Cross-contact is unknown.",
    "Total is the item subtotal only. No taxes or fees are simulated.",
  ];
  if (!shared) warnings.push(...limitLines(p, f));
  if (!from) warnings.push("No city or coordinates provided. ETA unknown.");
  else if (from.approximate)
    warnings.push(
      "Approximate ETA. It assumes the centre of " +
        from.city +
        ", not your address.",
    );
  else
    warnings.push(
      "Simulated travel and parallel preparation. No live traffic.",
    );
  return {
    restaurant: { id: r.restaurantId, name: r.restaurantName, city: r.city },
    items: lines.map(
      ({
        dishId,
        name,
        quantity,
        unitPrice,
        allergens,
        veg_type,
        jain_friendly,
      }) => ({
        dishId,
        name,
        quantity,
        unitPrice,
        allergens,
        veg_type,
        jain_friendly,
        lineTotal: quantity * unitPrice,
      }),
    ),
    currency: "INR",
    subtotal: total,
    total,
    eta,
    maxEta,
    preferences: p,
    warnings,
    confirmationRequired: true,
    overBudget,
    extraRequired: total > 2000 || overBudget,
  };
}
export function statusAt(
  status: OrderStatus,
  placedAt: Date,
  now: Date,
): OrderStatus {
  if (status === "CANCELLED" || status === "DELIVERED") return status;
  const minutes = (now.getTime() - placedAt.getTime()) / 60000;
  if (minutes >= 30) return "DELIVERED";
  if (minutes >= 15 || status === "OUT_FOR_DELIVERY") return "OUT_FOR_DELIVERY";
  if (minutes >= 2 || status === "PREPARING") return "PREPARING";
  if (minutes >= 1 || status === "ACCEPTED") return "ACCEPTED";
  return "PLACED";
}
