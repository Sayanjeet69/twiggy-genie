import {
  contextReasons,
  type Favorites,
  type City,
  type Conditions,
} from "./context.js";
import type { Item, Load, Venue } from "./data.js";
import {
  availability,
  customer,
  distanceKm,
  estimate,
  hoursNotice,
  LocationError,
  origin,
} from "./delivery.js";
import { vocabulary, type Vocabulary } from "./names.js";
import { centres, type Listing, type Search } from "./query.js";
import { dietMatches } from "../../shared/diet.js";
export { dietMatches };

const limitKeys = [
  "diet",
  "excludeAllergens",
  "maxTotal",
  "maxPrice",
  "maxEta",
  "minSpice",
  "maxSpice",
  "minDishRating",
  "minRestaurantRating",
] as const;
type Limit = (typeof limitKeys)[number];
export type Gap = {
  city: City;
  /** Sold in the city, sold only where no orders are taken now, or not at all. */
  here: "open" | "closed" | "no";
  /** Whether any other city has it on a menu. */
  elsewhere: boolean;
  /** Up to three other cities where it can be ordered within the user's diet. */
  cities: City[];
  /** Each of these alone leaves none in the city. */
  limits: Limit[];
};
type Lead = { value: number; count: number };
export type Leaders = {
  /** Every dish that the claims are about. */
  ids: ReadonlySet<string>;
  total: number;
  /** The dish that ranks first. */
  first: string;
  rating: Lead;
  minutes: Lead;
  price: Lead;
};
function summary(r: Venue, now: Date) {
  const state = availability(r.is_open, r.open_hours, now);
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    rating: r.rating,
    price_band: r.price_band,
    open_hours: r.open_hours,
    sourceOpen: r.is_open,
    available: r.is_open,
    availability: state,
  };
}
function matches(r: Venue, cuisine?: string, name?: string) {
  return (
    (!cuisine || r.cuisine.toLowerCase() === cuisine) &&
    (!name || r.name.toLowerCase().includes(name))
  );
}
function paginate<T>(rows: T[], { page, limit }: Listing, reason: string) {
  const items = rows.slice((page - 1) * limit, page * limit);
  return {
    items,
    page,
    limit,
    total: rows.length,
    message: items.length
      ? null
      : rows.length
        ? "No results on this page."
        : reason,
  };
}
function eligible(d: Item, q: Search) {
  return (
    d.rating >= (q.minDishRating ?? 0) &&
    dietMatches(d, q.diet) &&
    !q.excludeAllergens.some((a) => d.allergens.includes(a)) &&
    (!q.q || d.name.toLowerCase().includes(q.q)) &&
    d.price <= (q.maxPrice ?? Infinity) &&
    d.price * q.quantity <= (q.maxTotal ?? Infinity) &&
    d.spice_level >= q.minSpice &&
    d.spice_level <= q.maxSpice
  );
}
/** "(Large)" is a size. It counts as part of a name only when the user asks for one. */
const sizeLabel = /\s*\((?:regular|large|combo|special)\)/g;
function rank(d: Item, r: Venue, q: Search, minutes: number | null) {
  const full = d.name.toLowerCase();
  const name = q.q?.includes("(") ? full : full.replace(sizeLabel, "");
  const text = !q.q ? 0 : name === q.q ? 40 : name.startsWith(q.q) ? 25 : 10;
  const spice =
    q.minSpice > 0 ? d.spice_level : q.maxSpice < 5 ? 5 - d.spice_level : 0;
  const price =
    10 *
    Math.max(
      0,
      1 -
        d.price /
          Math.min(
            q.maxPrice ?? 500,
            Math.min(q.maxTotal ?? Infinity, q.budget ?? Infinity) / q.quantity,
          ),
    );
  const eta = minutes === null ? 0 : Math.max(0, 10 - minutes / 6);
  return Number(
    (text + spice + 5 * d.rating + 3 * r.rating + price + eta).toFixed(4),
  );
}
export function catalogue(
  load: Load,
  now = () => new Date(),
  speed = 15,
  weather?: (city: City) => Promise<Conditions>,
) {
  async function list(q: Listing) {
    const rows = await load({ city: q.city }, false);
    const time = now();
    const restaurants = rows
      .filter(
        (r) =>
          r.rating >= (q.minRestaurantRating ?? 0) &&
          matches(r, q.cuisine, q.name),
      )
      .map((r) => summary(r, time))
      .filter((r) => q.available === undefined || r.available === q.available)
      .sort(
        (a, b) =>
          Number(b.available) - Number(a.available) ||
          Number(b.availability === "open") -
            Number(a.availability === "open") ||
          b.rating - a.rating ||
          a.id.localeCompare(b.id),
      );
    return paginate(restaurants, q, "No restaurants match these filters.");
  }
  async function dishes(q: Search, id?: string, memory?: Favorites) {
    const point = customer(q);
    const from = origin(q);
    const missingLocation = q.maxEta !== undefined && !from;
    const rows = await load(
      id ? { id } : { city: q.city ?? point?.city },
      !missingLocation,
    );
    if (id && !rows.length) return null;
    const time = now();
    const restaurant = id ? summary(rows[0], time) : null;
    if (restaurant && point && restaurant.city !== point.city)
      throw new LocationError();
    const city = q.city ?? point?.city;
    const personalize = !!memory && !id && !q.q && !q.cuisine && !q.restaurant;
    const conditions =
      personalize && city
        ? await weather?.(city as City).catch(() => undefined)
        : undefined;
    const hour = new Date(+time + 330 * 60000).getUTCHours();
    const results = rows
      .flatMap((r) => {
        const venue = summary(r, time);
        if (
          r.rating < (q.minRestaurantRating ?? 0) ||
          missingLocation ||
          (!id && !venue.available) ||
          !matches(r, q.cuisine, q.restaurant)
        )
          return [];
        const km = from ? distanceKm(from.lat, from.lng, r.lat, r.lng) : null;
        return r.dishes.flatMap((d) => {
          if (!eligible(d, q)) return [];
          const eta = estimate(km, d.prep_minutes, speed, from?.approximate);
          if (
            q.maxEta !== undefined &&
            (eta.minutes === null || eta.minutes > q.maxEta)
          )
            return [];
          const total = d.price * q.quantity;
          const explanation = [
            q.diet === "jain" ? "Jain-friendly" : d.veg_type,
            "Spice " + d.spice_level + "/5",
            "₹" + total + " for " + q.quantity,
            "Dish rating " + d.rating + "/5",
          ];
          if (eta.minutes !== null)
            explanation.push(
              from?.approximate
                ? "Approximate ETA " +
                    eta.minutes +
                    " min from the centre of " +
                    from.city
                : "Simulated ETA " + eta.minutes + " min",
            );
          if (total > (q.budget ?? Infinity))
            explanation.push(
              "₹" + (total - q.budget!) + " over your saved budget",
            );
          const hours = hoursNotice(r.is_open, r.open_hours, time);
          if (hours) explanation.push(hours);
          if (!venue.available) explanation.push("Unavailable for orders");
          const reasons =
            personalize && city ? contextReasons(d.name, hour, conditions) : [];
          const preference = personalize
            ? memory.dishes.includes(d.id)
              ? 3
              : memory.restaurants.includes(r.id)
                ? 2
                : memory.cuisines.includes(r.cuisine)
                  ? 1
                  : 0
            : 0;
          if (preference)
            explanation.push(
              [
                "",
                "Often ordered cuisine",
                "Often ordered restaurant",
                "Often ordered dish",
              ][preference],
            );
          explanation.push(...reasons);
          return [
            {
              preference,
              context: reasons.length,
              ...d,
              restaurant: venue,
              quantity: q.quantity,
              total,
              eta,
              score: rank(d, r, q, eta.minutes),
              explanation,
            },
          ];
        });
      })
      .sort(
        (a, b) =>
          Number(a.total > (q.budget ?? Infinity)) -
            Number(b.total > (q.budget ?? Infinity)) ||
          Number(b.restaurant.availability === "open") -
            Number(a.restaurant.availability === "open") ||
          b.preference - a.preference ||
          b.context - a.context ||
          b.score - a.score ||
          a.id.localeCompare(b.id),
      );
    const reason = missingLocation
      ? "Supply a city, or both lat and lng, to check the maximum ETA."
      : restaurant
        ? "No menu items match all filters."
        : "No dishes at available restaurants meet all constraints.";
    return {
      ...paginate(results, q, reason),
      ...(personalize ? { inferred: memory } : {}),
      ...(restaurant ? { restaurant } : {}),
    };
  }
  /** Whether each shown dish can still be ordered at the price that was shown. */
  async function unchanged(
    picks: {
      id: string;
      price: number;
      allergens: string[];
      restaurant: { id: string; city: string };
    }[],
  ) {
    const rows = await load({ city: picks[0]?.restaurant.city }, true);
    return picks.every((p) => {
      const venue = rows.find((r) => r.id === p.restaurant.id);
      const dish = venue?.dishes.find((d) => d.id === p.id);
      return (
        venue?.is_open &&
        dish?.price === p.price &&
        dish.allergens.length === p.allergens.length &&
        dish.allergens.every((a) => p.allergens.includes(a))
      );
    });
  }
  /** The best of everything that a search finds, to check a claim about one dish. */
  async function leaders(q: Search): Promise<Leaders | undefined> {
    const found = await dishes({ ...q, page: 1, limit: 3000 });
    if (!found?.total) return;
    const { items } = found;
    const best = (values: number[], most: boolean) => {
      const value = most ? Math.max(...values) : Math.min(...values);
      return { value, count: values.filter((v) => v === value).length };
    };
    return {
      total: found.total,
      first: items[0].id,
      ids: new Set(items.map((d) => d.id)),
      rating: best(
        items.map((d) => d.rating),
        true,
      ),
      minutes: best(
        items.map((d) => d.eta.minutes ?? Infinity),
        false,
      ),
      price: best(
        items.map((d) => d.price),
        false,
      ),
    };
  }
  /**
   * Why a dish or cuisine has no match in the city, from a fresh read and the same
   * search rules. A limit is named only when it alone rules out every dish there.
   */
  async function gap(q: Search): Promise<Gap | undefined> {
    const city = (q.city ?? customer(q)?.city) as City | undefined;
    if (!city || (!q.q && !q.cuisine)) return;
    const rows = await load({}, true);
    const local = catalogue(
      async (where) => rows.filter((r) => !where.city || r.city === where.city),
      now,
      speed,
    );
    const { q: name, cuisine, quantity = 1, lat, lng } = q;
    const count = async (place: City, limits: Partial<Search>) =>
      (await local.dishes({
        page: 1,
        limit: 1,
        q: name,
        cuisine,
        city: place,
        quantity,
        excludeAllergens: [],
        minSpice: 0,
        maxSpice: 5,
        ...limits,
      }))!.total;
    const sold = rows.filter(
      (r) =>
        matches(r, cuisine) &&
        r.dishes.some((d) => !name || d.name.toLowerCase().includes(name)),
    );
    const open = (await count(city, {})) > 0;
    const limits: Limit[] = [];
    const cities: City[] = [];
    if (open) {
      for (const key of limitKeys)
        if (
          q[key] !== undefined &&
          !(await count(city, {
            [key]: q[key],
            // Only an estimate depends on where the user is.
            ...(key === "maxEta" ? { lat, lng } : {}),
          }))
        )
          limits.push(key);
    } else
      for (const place of Object.keys(centres).sort() as City[])
        // A city is no help when its dish breaks the user's diet or allergies.
        if (
          place !== city &&
          (await count(place, {
            diet: q.diet,
            excludeAllergens: q.excludeAllergens,
          }))
        )
          cities.push(place);
    return {
      city,
      here: open ? "open" : sold.some((r) => r.city === city) ? "closed" : "no",
      elsewhere: sold.some((r) => r.city !== city),
      cities: cities.slice(0, 3),
      limits,
    };
  }
  let known: { names: Promise<Vocabulary>; until: number } | undefined;
  /** Every catalogue name, read at most once in ten minutes. */
  function names() {
    if (!known || known.until <= Date.now()) {
      const current = {
        names: load({}, true).then(vocabulary),
        until: Date.now() + 600000,
      };
      known = current;
      current.names.catch(() => {
        if (known === current) known = undefined;
      });
    }
    return known.names;
  }
  return { list, dishes, names, gap, leaders, unchanged };
}
export type Catalogue = ReturnType<typeof catalogue>;
