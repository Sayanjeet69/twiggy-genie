import { useState } from "react";
import { api, type Profile, type Address } from "./api.js";
export const cities = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
];
function locationFields(
  location: Partial<Pick<Address, "lat" | "lng">> & { city?: string | null },
  required = false,
) {
  return (
    <>
      <label>
        City
        <select
          name="city"
          required={required}
          defaultValue={location.city ?? ""}
        >
          <option value="">Choose city</option>
          {cities.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      {(["lat", "lng"] as const).map((k) => (
        <label key={k}>
          {k === "lat" ? "Latitude" : "Longitude"} (optional)
          <input
            type="number"
            step="any"
            name={k}
            defaultValue={location[k] ?? ""}
          />
        </label>
      ))}
    </>
  );
}
function point(data: FormData) {
  return {
    city: data.get("city") || null,
    lat: data.get("lat") ? Number(data.get("lat")) : null,
    lng: data.get("lng") ? Number(data.get("lng")) : null,
  };
}
export function Account({
  profile,
  cartCity,
  busy,
  run,
  switched,
  updated,
}: {
  profile: Profile;
  /** Where the food in the cart comes from. */
  cartCity?: string;
  busy: boolean;
  run: (f: () => Promise<void>) => void;
  switched: () => void;
  updated: () => Promise<void>;
}) {
  const { email, preferences: p, addresses, version } = profile;
  const [edit, setEdit] = useState<Address>();
  const active = addresses.find((a) => a.active);
  /** A cart from another city is only emptied after the user agrees. */
  const leaving = (city: unknown) => !!cartCity && !!city && cartCity !== city;
  const leave = (city: unknown) =>
    `Your cart has food from ${cartCity}. Empty it and move to ${city}?`;
  const chat = profile.limits;
  function save(path: string, body: object = {}, method = "POST") {
    run(async () => {
      await api(path, { ...body, version }, method);
      await updated();
    });
  }
  return (
    <fieldset disabled={busy} className="account">
      <h2>{email ?? "Guest"}</h2>
      <small>
        Saved settings apply to every order. Chat restrictions also apply and
        persist separately.
      </small>
      {!email && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const action =
              (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                "value",
              ) === "register"
                ? "register"
                : "login";
            run(async () => {
              await api("auth/" + action, {
                email: data.get("email"),
                password: data.get("password"),
              });
              switched();
            });
          }}
        >
          <label>
            Email
            <input
              required
              type="email"
              autoComplete="username"
              name="email"
              maxLength={254}
            />
          </label>
          <label>
            Password (12-128 characters)
            <input
              required
              type="password"
              name="password"
              autoComplete="current-password"
              minLength={12}
              maxLength={128}
            />
          </label>
          <button value="login" className="primary">
            Sign in
          </button>
          <button value="register">Register this guest</button>
          <p>
            Registration keeps this cart and restrictions. Signing in replaces
            this guest session without transferring data.
          </p>
        </form>
      )}
      <button
        onClick={() =>
          run(async () => {
            await api("auth/logout", {});
            switched();
          })
        }
      >
        {email ? "Log out" : "End guest session"}
      </button>
      <details>
        <summary>Saved profile and preferences</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const selected = data.getAll("exclude");
            const exclusions =
              selected.length || data.has("declared") ? selected : null;
            const next = {
              ...p,
              ...(!active && point(data)),
              diet: data.get("diet") || null,
              budget: data.get("budget") ? Number(data.get("budget")) : null,
              exclusions,
            };
            const removed =
              p.exclusions?.some((a) => !selected.includes(a)) ||
              (p.diet && next.diet !== p.diet) ||
              (chat.diet && next.diet !== p.diet && next.diet !== chat.diet) ||
              (p.budget !== null &&
                (next.budget === null || next.budget > p.budget));
            if (
              removed &&
              !window.confirm(
                "Confirm your changes to saved diet, budget or allergen exclusions?",
              )
            )
              return;
            const moving = next.city !== p.city && leaving(next.city);
            if (moving && !window.confirm(leave(next.city))) return;
            save(
              "preferences",
              {
                ...(moving && { emptyCart: true }),
                preferences: next,
                displayName: data.get("displayName") || null,
                ...(removed && { confirmRemoval: true }),
              },
              "PUT",
            );
          }}
        >
          <label>
            Display name
            <input
              name="displayName"
              defaultValue={profile.displayName ?? ""}
              maxLength={80}
            />
          </label>
          <label>
            Diet
            <select name="diet" defaultValue={p.diet ?? ""}>
              <option value="">Unspecified</option>
              {["veg", "jain", "eggetarian", "nonveg"].map((d) => (
                <option key={d} value={d}>
                  {d === "nonveg"
                    ? "All diets (non-veg allowed)"
                    : d === "veg"
                      ? "Vegetarian"
                      : d === "jain"
                        ? "Jain"
                        : "Eggetarian"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Usual budget (INR). Going over it needs an extra approval.
            <input
              name="budget"
              type="number"
              min="1"
              max="10000000"
              defaultValue={p.budget ?? ""}
            />
          </label>
          <p>Exclude allergens</p>
          {[
            "peanut",
            "tree_nut",
            "dairy",
            "soy",
            "gluten",
            "egg",
            "shellfish",
          ].map((a) => (
            <label key={a}>
              <input
                type="checkbox"
                name="exclude"
                value={a}
                defaultChecked={p.exclusions?.includes(a)}
              />
              {a.replaceAll("_", " ")}
            </label>
          ))}
          <label>
            <input
              name="declared"
              type="checkbox"
              defaultChecked={p.exclusions?.length === 0}
            />
            No known allergies if none selected
          </label>
          {active ? (
            <p>
              Location from {active.label}, {active.city}. To change it, select
              another delivery address below.
            </p>
          ) : (
            locationFields(p)
          )}
          <button className="primary">Save profile</button>
        </form>
      </details>
      <details>
        <summary>Delivery addresses ({addresses.length})</summary>
        <small>
          Save an address and select it for checkout. Enter both coordinates for
          a closer ETA than the city centre gives.
        </small>
        {!addresses.length && <p>No saved addresses.</p>}
        {addresses.map((a) => (
          <article key={a.id}>
            <strong>
              {a.label}
              {a.active ? " (selected)" : ""}
            </strong>{" "}
            {a.line}, {a.city} {a.postalCode}
            <div>
              {!a.active && (
                <button
                  onClick={() => {
                    const change = [p.city, chat.city].some(
                      (city) => city && city !== a.city,
                    );
                    const moving = change && leaving(a.city);
                    if (
                      change &&
                      !window.confirm(
                        moving
                          ? leave(a.city)
                          : "Change your saved city to " + a.city + "?",
                      )
                    )
                      return;
                    save("addresses/" + a.id + "/select", {
                      ...(change && { confirmCityChange: true }),
                      ...(moving && { emptyCart: true }),
                    });
                  }}
                >
                  Select
                </button>
              )}
              <button onClick={() => setEdit(a)}>Edit</button>
              <button
                onClick={() => {
                  if (window.confirm("Remove this address?"))
                    save("addresses/" + a.id, {}, "DELETE");
                }}
              >
                Remove
              </button>
            </div>
          </article>
        ))}
        <form
          key={edit?.id ?? "create"}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const address = {
              ...point(data),
              label: data.get("label"),
              line: data.get("line"),
              postalCode: data.get("postalCode") || null,
            };
            save(
              edit ? "addresses/" + edit.id : "addresses",
              { address },
              edit ? "PUT" : "POST",
            );
          }}
        >
          <label>
            Label
            <input
              required
              maxLength={40}
              name="label"
              defaultValue={edit?.label}
            />
          </label>
          <label>
            Street address
            <input
              required
              minLength={3}
              maxLength={200}
              name="line"
              defaultValue={edit?.line}
            />
          </label>
          <label>
            PIN code (optional)
            <input
              name="postalCode"
              pattern="[1-9][0-9]{5}"
              defaultValue={edit?.postalCode ?? ""}
            />
          </label>
          {locationFields(edit ?? { city: p.city }, true)}
          <button className="primary">
            {edit ? "Update address" : "Save address"}
          </button>
          {edit && (
            <button type="button" onClick={() => setEdit(undefined)}>
              Discard edit
            </button>
          )}
        </form>
      </details>
    </fieldset>
  );
}
