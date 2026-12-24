import { centres } from "./query.js";
import { z } from "zod";
export type City = keyof typeof centres;
export type Conditions = "hot" | "cool" | "rain" | undefined;
export function weatherProvider(request = fetch, clock = Date.now) {
  const cache = new Map<City, { until: number; value: Promise<Conditions> }>();
  async function read(city: City): Promise<Conditions> {
    const [latitude, longitude] = centres[city];
    try {
      const response = await request(
        "https://api.open-meteo.com/v1/forecast?latitude=" +
          latitude +
          "&longitude=" +
          longitude +
          "&current=temperature_2m,precipitation&timeformat=unixtime",
        { signal: AbortSignal.timeout(1200), redirect: "error" },
      );
      if (!response.ok) return;
      const c = z
        .object({
          current: z.object({
            time: z.number(),
            temperature_2m: z.number().min(-100).max(70),
            precipitation: z.number().nonnegative(),
          }),
        })
        .parse(await response.json()).current;
      if (Math.abs(clock() - c.time * 1000) > 3600000) return;
      return c.precipitation > 0
        ? "rain"
        : c.temperature_2m >= 32
          ? "hot"
          : c.temperature_2m <= 18
            ? "cool"
            : undefined;
    } catch {
      return;
    }
  }
  return (city: City) => {
    const t = clock(),
      prior = cache.get(city);
    if (prior && prior.until > t) return prior.value;
    const value = read(city);
    cache.set(city, { until: t + 900000, value });
    return value;
  };
}
export function favorites(
  rows: {
    restaurantId: string;
    restaurant: { cuisine: string };
    items: { dishId: string }[];
  }[],
) {
  const top = (ids: string[]) => {
    const counts = new Map<string, number>();
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
    return [...counts]
      .filter(([, n]) => n >= 2)
      .sort(([a, n], [b, m]) => m - n || a.localeCompare(b))
      .slice(0, 3)
      .map(([id]) => id);
  };
  return {
    dishes: top(rows.flatMap((r) => r.items.map((i) => i.dishId))),
    restaurants: top(rows.map((r) => r.restaurantId)),
    cuisines: top(rows.map((r) => r.restaurant.cuisine)),
  };
}
export type Favorites = ReturnType<typeof favorites>;
export function contextReasons(
  name: string,
  hour: number,
  weather: Conditions,
) {
  const reasons: string[] = [];
  const meal =
    hour < 5 || hour >= 23
      ? (["Late night", /roll|noodles|sandwich/i] as const)
      : hour < 11
        ? (["Breakfast", /dosa|idli|poha|upma|paratha/i] as const)
        : hour < 16
          ? (["Lunch", /rice|thali|biryani/i] as const)
          : hour < 19
            ? (["Evening snack", /chaat|samosa|vada|pakora/i] as const)
            : (["Dinner", /roti|naan|curry|thali/i] as const);
  if (meal[1].test(name)) reasons.push(meal[0] + " suggestion");
  if (
    weather &&
    (weather === "hot"
      ? /lassi|kulfi|ice cream|juice/i
      : /soup|chai|rasam|pakora/i
    ).test(name)
  )
    reasons.push("Weather suggestion (" + weather + ") · Open-Meteo");
  return reasons;
}
