import { useState } from "react";
import { cities } from "./Account.js";
import { Mark } from "./Art.js";
import type { Preferences } from "./api.js";

const allergens = [
  ["peanut", "Peanut"],
  ["tree_nut", "Tree nuts"],
  ["dairy", "Dairy"],
  ["egg", "Egg"],
  ["gluten", "Gluten"],
  ["soy", "Soy"],
  ["shellfish", "Shellfish"],
];
const key = "twiggy.welcome";
/** Whether this browser still has to greet a new guest. */
export const welcome = {
  begin() {
    try {
      window.localStorage.setItem(
        key,
        window.localStorage.getItem(key) ?? "due",
      );
      return welcome.due();
    } catch {
      return true;
    }
  },
  due() {
    try {
      return window.localStorage.getItem(key) === "due";
    } catch {
      return false;
    }
  },
  done() {
    try {
      window.localStorage.setItem(key, "done");
    } catch {
      // Without storage it only counts for this page.
    }
  },
};
export type Hello = {
  displayName: string | null;
  preferences: Pick<Preferences, "city" | "diet" | "budget" | "exclusions">;
};
/** Every answer is optional. Allergies stay unknown until the guest answers. */
export function Welcome({
  busy,
  save,
  skip,
}: {
  busy: boolean;
  save: (hello: Hello) => void;
  skip: () => void;
}) {
  const [avoid, setAvoid] = useState<string[]>();
  const toggle = (a: string) =>
    setAvoid((old = []) => {
      const next = old.includes(a) ? old.filter((x) => x !== a) : [...old, a];
      // Nothing pressed is no answer. Only "None" says that there are none.
      return next.length ? next : undefined;
    });
  return (
    <main className="startup hello">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const said = (name: string) => String(data.get(name) ?? "").trim();
          save({
            displayName: said("name") || null,
            preferences: {
              city: said("city") || null,
              diet: said("diet") || null,
              budget: said("budget") ? Number(said("budget")) : null,
              exclusions: avoid ?? null,
            },
          });
        }}
      >
        <Mark />
        <h1>Welcome to Twiggy</h1>
        <p>
          Tell Genie the basics, or skip this. You can change it in your profile
          at any time.
        </p>
        <fieldset disabled={busy} className="account">
          <label>
            Name (optional)
            <input name="name" maxLength={80} autoComplete="given-name" />
          </label>
          <label>
            City
            <select name="city" defaultValue="">
              <option value="">Choose city</option>
              {cities.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Diet
            <select name="diet" defaultValue="">
              <option value="">Not said</option>
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">All diets (non-veg allowed)</option>
            </select>
          </label>
          <div role="group" aria-labelledby="hello-allergies">
            <p id="hello-allergies">Allergies</p>
            <div className="segments">
              {allergens.map(([a, label]) => (
                <button
                  key={a}
                  type="button"
                  aria-pressed={!!avoid?.includes(a)}
                  onClick={() => toggle(a)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={avoid?.length === 0}
                onClick={() =>
                  setAvoid((old) => (old?.length === 0 ? undefined : []))
                }
              >
                None
              </button>
            </div>
          </div>
          <label>
            Usual budget in ₹ (optional)
            <input name="budget" type="number" min="1" max="10000000" />
          </label>
          <button className="primary">Start ordering</button>
          <button type="button" className="link" onClick={skip}>
            Skip
          </button>
        </fieldset>
      </form>
    </main>
  );
}
