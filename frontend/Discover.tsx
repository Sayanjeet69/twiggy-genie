import { useEffect, useState, useRef } from "react";
import { api, ApiError, type Cart, type Profile } from "./api.js";
import { cities } from "./Account.js";
import { Icon } from "./Art.js";
import { about } from "./Checkout.js";

type Venue = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  open_hours: string;
  available: boolean;
  availability: string;
};
type Dish = {
  id: string;
  name: string;
  price: number;
  rating: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  restaurant: Venue;
  eta: { minutes: number | null; kind?: string };
  explanation: string[];
};
type Page<T> = {
  items: T[];
  page: number;
  limit: number;
  total: number;
  message: string | null;
  restaurant?: Venue;
};
type View = "Restaurants" | "Dishes";
const cuisines = [
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "North Indian",
  "Seafood",
  "South Indian",
  "Street Food",
];
const diets: Record<string, string> = {
  veg: "Vegetarian",
  nonveg: "Non-veg",
  egg: "Egg",
  jain: "Jain",
  eggetarian: "Eggetarian",
};
const initial = {
  term: "",
  cuisine: "",
  diet: "",
  maxPrice: "",
  minSpice: "",
  maxSpice: "",
  minRestaurantRating: "",
  minDishRating: "",
  maxEta: "",
  available: "",
};
type Filters = typeof initial;

function availability(v: Venue) {
  return (
    <small className={v.available ? "open" : "closed"}>
      {!v.available
        ? "Not taking orders"
        : v.availability === "open"
          ? "Open now"
          : "Taking orders outside listed hours"}{" "}
      · {v.open_hours} IST
    </small>
  );
}
export function Discover({
  profile,
  cart,
  busy,
  locked,
  onAdd,
  onExpired,
  openCart,
  openProfile,
}: {
  profile: Profile;
  cart: Cart;
  busy: boolean;
  locked: boolean;
  onAdd: (id: string) => void;
  onExpired: () => void;
  openCart: () => void;
  openProfile: () => void;
}) {
  const [view, setView] = useState<View>("Restaurants");
  const savedCity = profile.preferences.city ?? profile.limits.city;
  const [city, setCity] = useState(savedCity ?? cities[0]);
  const [menu, setMenu] = useState<Venue>();
  const [filters, setFilters] = useState(initial);
  const [search, setSearch] = useState(initial);
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<Page<Venue | Dish>>();
  const [error, setError] = useState("");
  const [back, setBack] = useState({ page: 1, filters: initial });
  const top = useRef<HTMLDivElement>(null);
  const dishes = view === "Dishes" || !!menu;
  const wrongCity = !!savedCity && savedCity !== city;
  const qs = new URLSearchParams({ city, page: String(page), limit: "10" });
  if (menu) qs.set("menuId", menu.id);
  for (const [k, v] of Object.entries(search)) {
    if (!v.trim()) continue;
    if (k === "term") qs.set(dishes ? "q" : "name", v.trim());
    else if (
      (!menu && k === "cuisine") ||
      k === "minRestaurantRating" ||
      (dishes ? k !== "available" && k !== "cuisine" : k === "available")
    )
      qs.set(k, v);
  }
  const path = (dishes ? "discover?" : "restaurants?") + qs;
  // An unverified exclusion pauses adding. Unclear filters pause the search too.
  const unclear = !!profile.limits.blocked && !profile.limits.restriction;
  const paused = dishes && (wrongCity || unclear);
  useEffect(() => {
    const abort = new AbortController();
    setData(undefined);
    setError("");
    if (!paused)
      void api<Page<Venue | Dish>>(
        path,
        undefined,
        "GET",
        AbortSignal.any([abort.signal, AbortSignal.timeout(30000)]),
      )
        .then((r) => {
          if (!abort.signal.aborted) setData(r);
        })
        .catch((e) => {
          if (abort.signal.aborted) return;
          if (e instanceof ApiError && e.status === 401) onExpired();
          else
            setError(
              e instanceof ApiError
                ? e.message
                : "Could not load the catalogue. Check the connection.",
            );
        });
    return () => abort.abort();
  }, [path, retry, paused]);
  function apply(f: Filters, p = 1) {
    setPage(p);
    setFilters(f);
    setSearch(f);
    setRetry((n) => n + 1);
    if (top.current) top.current.scrollTop = 0;
  }
  function field(k: keyof Filters) {
    return {
      name: k,
      value: filters[k],
      onChange: (e: { target: { value: string } }) =>
        setFilters({ ...filters, [k]: e.target.value }),
    };
  }
  const venue = data?.restaurant ?? menu;
  return (
    <div className="panel discovery" ref={top}>
      {menu ? (
        <button
          className="link"
          onClick={() => {
            setMenu(undefined);
            apply(back.filters, back.page);
          }}
        >
          ← All restaurants
        </button>
      ) : (
        <div className="split">
          <h1>Discover</h1>
          <label className="city">
            <Icon name="pin" />
            <select
              aria-label="Browse city"
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                apply(initial);
              }}
            >
              {cities.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      {menu && venue ? (
        <>
          <h1>{venue.name}</h1>
          <p>
            {venue.cuisine} · {venue.city} · ★ {venue.rating}
          </p>
          {availability(venue)}
        </>
      ) : (
        <div className="segments">
          {(["Restaurants", "Dishes"] as const).map((v) => (
            <button
              key={v}
              aria-pressed={v === view}
              onClick={() => {
                setView(v);
                apply(initial);
              }}
            >
              {v}
            </button>
          ))}
        </div>
      )}
      <form
        className="find"
        onSubmit={(e) => {
          e.preventDefault();
          apply(filters);
        }}
      >
        <div className="searchrow">
          <label>
            <Icon name="search" />
            <input
              {...field("term")}
              aria-label={dishes ? "Dish name" : "Restaurant name"}
              placeholder={dishes ? "Search dishes" : "Search restaurants"}
              maxLength={100}
            />
          </label>
          <button className="primary">Search</button>
        </div>
        <details key={menu?.id ?? view}>
          <summary>
            <Icon name="filters" /> Filters{" "}
            {Object.values(search).slice(1).filter(Boolean).length || ""}
          </summary>
          <div className="fields">
            {!menu && (
              <label>
                Cuisine
                <select {...field("cuisine")}>
                  <option value="">All cuisines</option>
                  {cuisines.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            )}
            {!dishes && (
              <label>
                Availability
                <select {...field("available")}>
                  <option value="">All restaurants</option>
                  <option value="true">Taking orders</option>
                  <option value="false">Not taking orders</option>
                </select>
              </label>
            )}
            {dishes && (
              <>
                <label>
                  Diet
                  <select {...field("diet")}>
                    <option value="">My restrictions</option>
                    {Object.entries(diets).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Max price (₹)
                  <input
                    type="number"
                    min="1"
                    max="10000000"
                    {...field("maxPrice")}
                  />
                </label>
                {(["minSpice", "maxSpice"] as const).map((k) => (
                  <label key={k}>
                    {k === "minSpice" ? "Min" : "Max"} spice
                    <select {...field(k)}>
                      <option value="">Any</option>
                      {[0, 1, 2, 3, 4, 5].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                ))}
                <label>
                  Max ETA (min)
                  <input
                    type="number"
                    min="1"
                    max="1440"
                    {...field("maxEta")}
                  />
                </label>
              </>
            )}
            <label>
              Min restaurant rating
              <input
                type="number"
                min="0"
                max="5"
                step="0.01"
                {...field("minRestaurantRating")}
              />
            </label>
            {dishes && (
              <label>
                Min dish rating
                <input
                  type="number"
                  min="0"
                  max="5"
                  step="0.01"
                  {...field("minDishRating")}
                />
              </label>
            )}
          </div>
          <button className="pill">Apply filters</button>
        </details>
        <button type="button" className="link" onClick={() => apply(initial)}>
          Reset
        </button>
      </form>
      {wrongCity && (
        <p className="hint">
          Your current city is {savedCity}. Browse restaurants here or update
          your location and resolve any conflicting chat limits to see eligible
          dishes.{" "}
          <button className="link" onClick={openProfile} disabled={busy}>
            Profile
          </button>
        </p>
      )}
      {dishes && profile.preferences.lat === null && (
        <small>
          Approximate ETAs assume the centre of {city}. Add your coordinates in
          Profile for a closer estimate.
        </small>
      )}
      {dishes && (
        <small>
          Saved preferences and chat limits apply. Verify allergens and
          cross-contact with the restaurant.
        </small>
      )}
      {dishes && unclear && (
        <p className="hint">
          Resolve the pending restriction in Genie before searching dishes.
        </p>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          <button className="link" onClick={() => setRetry((n) => n + 1)}>
            Retry search
          </button>
        </p>
      )}
      {!paused && !data && !error && (
        <p role="status">Loading {dishes ? "dishes" : "restaurants"}…</p>
      )}
      {data && !paused && (
        <>
          <div role="status" className="resultCount">
            {data.message ??
              data.total +
                " " +
                (dishes ? "dishes" : "restaurants") +
                " · " +
                city}
          </div>
          <div className="catalogue">
            {data.items.map((row) => {
              if (!("restaurant" in row))
                return (
                  <article className="venue" key={row.id}>
                    <div className="split">
                      <span className="cuisine">{row.cuisine}</span>
                      <b>★ {row.rating}</b>
                    </div>
                    <h3>{row.name}</h3>
                    {availability(row)}
                    <button
                      className="menuLink"
                      onClick={() => {
                        setBack({ page, filters: search });
                        setMenu(row);
                        apply(initial);
                      }}
                      aria-label={"View menu for " + row.name}
                    >
                      View menu <Icon name="arrow" />
                    </button>
                  </article>
                );
              const mixed =
                cart.restaurantId && row.restaurant.id !== cart.restaurantId;
              const qty = cart.items.find((i) => i.dishId === row.id)?.quantity;
              const badges = row.explanation.filter(
                (t) =>
                  t.startsWith("Often ordered") ||
                  t.endsWith(" suggestion") ||
                  t.endsWith(" over your saved budget") ||
                  t.startsWith("Outside listed hours"),
              );
              return (
                <article key={row.id}>
                  <div className="split">
                    <span className={"foodType " + row.veg_type}>
                      {diets[row.veg_type] ?? row.veg_type}
                      {row.jain_friendly ? " · Jain-friendly" : ""}
                    </span>
                    <b>★ {row.rating}</b>
                  </div>
                  <h3>{row.name}</h3>
                  {!menu && (
                    <small>
                      {row.restaurant.name} · {row.restaurant.cuisine}
                    </small>
                  )}
                  <small>
                    Spice {row.spice_level}/5 ·{" "}
                    {row.eta.minutes === null
                      ? "ETA unknown"
                      : row.eta.minutes + " min simulated ETA" + about(row.eta)}
                  </small>
                  <small>
                    Allergens ·{" "}
                    {row.allergens
                      .map((a) => a.replaceAll("_", " "))
                      .join(", ") || "None listed"}
                  </small>
                  {badges.length > 0 && (
                    <small className="reason">{badges.join(" · ")}</small>
                  )}
                  <div className="split addLine">
                    <strong>₹{row.price}</strong>
                    {!row.restaurant.available ? (
                      <small>Unavailable</small>
                    ) : mixed ? (
                      <button className="link" onClick={openCart}>
                        Different restaurant · View cart
                      </button>
                    ) : (
                      <button
                        disabled={busy || locked || qty === 100}
                        className="pill"
                        onClick={() => onAdd(row.id)}
                        aria-label={"Add " + row.name + " to cart"}
                      >
                        {qty ? qty + " in cart · +1" : "+ Add"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          {data.total > data.limit && (
            <div className="split pages">
              <button
                className="pill"
                disabled={page <= 1}
                onClick={() => apply(search, page - 1)}
              >
                Previous
              </button>
              <small>
                Page {page} of {Math.ceil(data.total / data.limit)}
              </small>
              <button
                className="pill"
                disabled={page * data.limit >= data.total}
                onClick={() => apply(search, page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
