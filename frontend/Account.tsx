import { useState } from "react";
import { api, type Profile, type Address, type Order } from "./api.js";
const cities = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];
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
type Dish = {
  id: string;
  name: string;
  price: number;
  rating: number;
  restaurant: { rating: number; name: string };
  allergens: string[];
};
export function Account({
  profile,
  busy,
  run,
  switched,
  updated,
  showOrder,
}: {
  profile: Profile;
  busy: boolean;
  run: (f: () => Promise<void>) => void;
  switched: () => void;
  updated: () => Promise<void>;
  showOrder: (o: Order) => void;
}) {
  const { email, preferences: p, addresses, version } = profile;
  const [edit, setEdit] = useState<Address>();
  const [orders, setOrders] = useState<Order[]>();
  const [results, setResults] = useState<Dish[]>();
  const active = addresses.find((a) => a.active);
  function save(path: string, body: object = {}, method = "POST") {
    run(async () => {
      await api(path, { ...body, version }, method);
      await updated();
    });
  }
  return (
    <fieldset disabled={busy} className="account">
      <h2>{email ?? "Guest"}</h2>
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
        <summary>Profile and preferences</summary>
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
              (p.budget !== null &&
                (next.budget === null || next.budget > p.budget));
            if (
              removed &&
              !window.confirm(
                "Confirm your changes to saved diet, budget or allergen exclusions?",
              )
            )
              return;
            save(
              "preferences",
              {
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
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label>
            Budget (INR)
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
              {a}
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
              Location from {active.label}, {active.city}
            </p>
          ) : (
            locationFields(p)
          )}
          <button className="primary">Save profile</button>
        </form>
      </details>
      <details>
        <summary>Delivery addresses ({addresses.length})</summary>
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
                    const change = p.city && p.city !== a.city;
                    if (
                      change &&
                      !window.confirm(
                        "Change your saved city to " + a.city + "?",
                      )
                    )
                      return;
                    save(
                      "addresses/" + a.id + "/select",
                      change ? { confirmCityChange: true } : {},
                    );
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
      <details>
        <summary>Find dishes by rating</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const query = new URLSearchParams();
            for (const [k, v] of data) if (v) query.set(k, String(v));
            run(async () => {
              setResults(undefined);
              setResults(
                (await api<{ items: Dish[] }>("discover?" + query)).items,
              );
            });
          }}
        >
          <label>
            Dish
            <input name="q" maxLength={100} />
          </label>
          {["Restaurant", "Dish"].map((k) => (
            <label key={k}>
              Minimum {k.toLowerCase()} rating
              <input
                type="number"
                step=".01"
                min="0"
                max="5"
                name={"min" + k + "Rating"}
              />
            </label>
          ))}
          <button className="primary">Search dishes</button>
        </form>
        {results?.length === 0 && <p>No matching dishes.</p>}
        {results?.map((d) => (
          <article key={d.id}>
            {d.name} ({d.rating}/5) from {d.restaurant.name} (
            {d.restaurant.rating}/5), INR {d.price}. Listed allergens:{" "}
            {d.allergens.join(", ") || "None listed"}{" "}
            <button
              onClick={() => save("cart/items", { dishId: d.id, quantity: 1 })}
            >
              Add to cart
            </button>
          </article>
        ))}
      </details>
      <details>
        <summary>Order history</summary>
        <button
          onClick={() =>
            run(async () =>
              setOrders((await api<{ orders: Order[] }>("orders")).orders),
            )
          }
        >
          Load recent orders
        </button>
        {orders?.length === 0 && <p>No orders yet.</p>}
        {orders?.map((o) => (
          <article key={o.id}>
            <button onClick={() => showOrder(o)}>
              {o.status.replaceAll("_", " ")} - INR {o.total}
            </button>{" "}
            {o.items.map((i) => i.name).join(", ")} {o.delivery?.line}{" "}
            {o.delivery?.city}
          </article>
        ))}
      </details>
    </fieldset>
  );
}
