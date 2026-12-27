import { Fragment, useRef, useState, type ReactNode } from "react";
import { avoidQuestion, nameOf, type Restriction } from "../shared/genie.js";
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
/** One limit of the chat, which its × removes. */
export type Limit = {
  limit: string;
  label: string;
  allergen?: string;
  /** What removing it means. Only limits that protect the user have one. */
  warning?: string;
};
export function chatLimits(f: ActiveLimits): Limit[] {
  const one = (limit: string, label: unknown, warning?: string) =>
    label ? [{ limit, label: String(label), warning }] : [];
  const price = "Dishes may then cost more.";
  return [
    ...one("city", f.city),
    ...one(
      "diet",
      f.diet && diet[f.diet],
      "Dishes that break this diet may then appear.",
    ),
    ...(f.excludeAllergens ?? []).map((allergen) => ({
      limit: "excludeAllergens",
      label: "No " + allergen.replaceAll("_", " "),
      allergen,
      warning: "Dishes may then contain it.",
    })),
    ...one("maxTotal", f.maxTotal != null && `₹${f.maxTotal} total`, price),
    ...one("maxPrice", f.maxPrice != null && `₹${f.maxPrice} each`, price),
    ...one("maxEta", f.maxEta != null && f.maxEta + " min max"),
    ...one("minSpice", f.minSpice != null && "Spice ≥ " + f.minSpice),
    ...one("maxSpice", f.maxSpice != null && "Spice ≤ " + f.maxSpice),
    ...one(
      "minDishRating",
      f.minDishRating != null && "Dish ★ ≥ " + f.minDishRating,
    ),
    ...one(
      "minRestaurantRating",
      f.minRestaurantRating != null &&
        "Restaurant ★ ≥ " + f.minRestaurantRating,
    ),
  ];
}
export function Restrictions({
  profile,
  limits,
  session,
  busy,
  remove,
  children,
}: {
  profile: Profile;
  limits: ActiveLimits;
  session?: string;
  busy: boolean;
  remove: (limit: Limit) => void;
  children?: ReactNode;
}) {
  const settings = saved(profile);
  const chat = chatLimits(limits);
  return (
    <div className="limits">
      <div>
        <b>Saved</b> {settings || "No saved preferences"}
        {profile.preferences.exclusions === null && " · Allergies unspecified"}
      </div>
      <div>
        <b>Chat limits</b>{" "}
        {chat.length
          ? chat.map((l, i) => (
              <Fragment key={l.label}>
                {i > 0 && " · "}
                <span className="limit">
                  {l.label}
                  <button
                    className="drop"
                    disabled={busy}
                    aria-label={
                      "Remove " + (l.limit === "diet" ? "diet: " : "") + l.label
                    }
                    title={"Remove " + l.label}
                    onClick={() => remove(l)}
                  />
                </span>
              </Fragment>
            ))
          : "None"}
        {limits.blocked && !limits.restriction && (
          <strong>
            {" "}
            · Checkout paused. Clarify the pending restriction in Genie.
          </strong>
        )}
      </div>
      {session && <div className="session">{session}</div>}
      {children}
    </div>
  );
}

/** Starts again. Allergies, diet and the cart stay unless the user ticks a box. */
export function NewChat({
  busy,
  begin,
}: {
  busy: boolean;
  begin: (choice: { forget?: true; emptyCart?: true }) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className="link new-chat"
        disabled={busy}
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        New chat
      </button>
      <dialog ref={dialog} aria-label="New chat">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            e.currentTarget.reset();
            dialog.current?.close();
            begin({
              ...(data.has("forget") && { forget: true }),
              ...(data.has("emptyCart") && { emptyCart: true }),
            });
          }}
        >
          <h2>Start a new chat?</h2>
          <p>
            This clears the messages, and the city, taste, spice, budget and
            time from this chat. Your saved profile and orders stay.
          </p>
          <label>
            <input type="checkbox" name="forget" /> Also forget allergies and
            diet from this chat
          </label>
          <label>
            <input type="checkbox" name="emptyCart" /> Empty my cart
          </label>
          <div className="ideas">
            <button className="primary">Start new chat</button>
            <button type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </div>
        </form>
      </dialog>
    </>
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
          ? avoidQuestion(term) +
            " Tap Yes or No. Until then, adding dishes and checkout are paused."
          : kept
            ? "Remove the " +
              nameOf(kept) +
              " restriction? Dishes may then contain it."
            : "The catalogue cannot verify " +
              confirmed.map(nameOf).join(", ") +
              ", so ordering is paused. You can still browse. Ask the restaurant, or remove it here if you can eat it."}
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
