import type { ActiveLimits, Profile } from "./api.js";

const diet: Record<string, string> = {
  veg: "Vegetarian",
  nonveg: "Non-veg",
  jain: "Jain",
  eggetarian: "Eggetarian",
  egg: "Egg",
};
function list(items: (string | undefined | false | null)[]) {
  return items.filter(Boolean).join(" · ");
}
function excluded(items: string[] | null | undefined) {
  return items?.length
    ? "No " + items.map((a) => a.replaceAll("_", " ")).join(", ")
    : undefined;
}
export function saved(profile: Profile) {
  const p = profile.preferences;
  return list([
    p.city,
    p.diet === "nonveg" ? "Non-veg allowed" : p.diet && diet[p.diet],
    excluded(p.exclusions) ?? (p.exclusions ? "No known allergies" : undefined),
    p.budget ? "₹" + p.budget + " usual budget" : undefined,
  ]);
}
export function active(f: ActiveLimits) {
  return list([
    f.city,
    f.diet && diet[f.diet],
    excluded(f.excludeAllergens),
    f.maxTotal != null && "₹" + f.maxTotal + " total",
    f.maxPrice != null && "₹" + f.maxPrice + " each",
    f.maxEta != null && f.maxEta + " min max",
    f.minSpice != null && "Spice ≥ " + f.minSpice,
    f.maxSpice != null && "Spice ≤ " + f.maxSpice,
    f.minDishRating != null && "Dish ★ ≥ " + f.minDishRating,
    f.minRestaurantRating != null && "Restaurant ★ ≥ " + f.minRestaurantRating,
  ]);
}
export function Restrictions({
  profile,
  limits,
}: {
  profile: Profile;
  limits: ActiveLimits;
}) {
  const settings = saved(profile);
  const chat = active(limits);
  return (
    <div className="limits">
      <div>
        <b>Saved</b> {settings || "No saved preferences"}
        {profile.preferences.exclusions === null && " · Allergies unspecified"}
      </div>
      <div>
        <b>Chat limits</b> {chat || "None"}
        {limits.blocked && (
          <strong>
            {" "}
            · Checkout paused. Clarify the pending restriction in Genie.
          </strong>
        )}
      </div>
    </div>
  );
}
