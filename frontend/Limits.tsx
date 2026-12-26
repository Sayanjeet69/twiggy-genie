import { useState } from "react";
import {
  avoidQuestion,
  nameOf,
  unverified,
  type Restriction,
} from "../shared/genie.js";
import type { ActiveLimits, Profile } from "./api.js";
import { Icon } from "./Art.js";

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
  session,
}: {
  profile: Profile;
  limits: ActiveLimits;
  session?: string;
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
        {limits.blocked && !limits.restriction && (
          <strong>
            {" "}
            · Checkout paused. Clarify the pending restriction in Genie.
          </strong>
        )}
      </div>
      {session && <div className="session">{session}</div>}
    </div>
  );
}

export type RestrictionAnswer = "yes" | "no" | "remove";
/** One question at a time, then a way out of what the catalogue cannot check. */
export function RestrictionPrompt({
  restriction: { pending, confirmed },
  busy,
  settle,
}: {
  restriction: Restriction;
  busy: boolean;
  settle: (term: string, answer: RestrictionAnswer) => void;
}) {
  const [removing, setRemoving] = useState<string>();
  const [term] = pending;
  const button = (label: string, act: () => void) => (
    <button key={label} disabled={busy} onClick={act}>
      {label}
    </button>
  );
  const kept = removing && confirmed.includes(removing) ? removing : undefined;
  return (
    <div
      className="hint restriction"
      role="group"
      aria-label="Unverified exclusion"
    >
      <strong>
        <Icon name="warning" /> Ingredient check
      </strong>
      <p role="status">
        {term
          ? avoidQuestion(term) + " Adding dishes and checkout are paused."
          : kept
            ? "Remove the " +
              nameOf(kept) +
              " restriction? Dishes may then contain it."
            : unverified(confirmed) + " You can still browse."}
      </p>
      <div className="ideas">
        {term
          ? [
              button("Yes", () => settle(term, "yes")),
              button("No", () => settle(term, "no")),
            ]
          : kept
            ? [
                button("Yes, remove it", () => settle(kept, "remove")),
                button("Keep it", () => setRemoving(undefined)),
              ]
            : confirmed.map((t) =>
                button(
                  "Remove this restriction" +
                    (confirmed.length > 1 ? ": " + nameOf(t) : ""),
                  () => setRemoving(t),
                ),
              )}
      </div>
    </div>
  );
}
