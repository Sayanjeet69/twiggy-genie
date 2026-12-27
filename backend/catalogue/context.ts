import { weatherService, type City, type Weather } from "./weather.js";
export type { City };
export type Conditions = Exclude<Weather["condition"], "mild"> | undefined;
/** The part of a reading that ranking uses. Mild weather changes nothing. */
export const conditionOf = (weather?: Weather): Conditions =>
  weather && weather.condition !== "mild" ? weather.condition : undefined;
export function weatherProvider(
  ...options: Parameters<typeof weatherService>
): (city: City) => Promise<Conditions> {
  const read = weatherService(...options);
  return async (city) => conditionOf(await read(city));
}
// Dishes of the original catalogue first, then common ones it may sell later. This
// is about what people like to eat in such weather. It claims no health benefit.
const suitable = {
  rain: /\b(?:pav bhaji|vada|dabeli|manchurian|chole bhature|khichdi|soup|chai|rasam|pakora)\b/i,
  cool: /\b(?:khichdi|dal makhani|idli sambar|curry|rogan josh|butter chicken|butter masala|kadai paneer|pav bhaji|gulab jamun|soup|chai|rasam|pakora)\b/i,
  hot: /\b(?:salad|sprouts chaat|bhel puri|pani puri|lemon rice|fruit custard|rasmalai|lassi|kulfi|ice cream|juice)\b/i,
};
/** Whether a dish suits this weather. Never true for mild or unknown weather. */
export const suits = (name: string, weather?: Weather["condition"]) =>
  !!weather && weather !== "mild" && suitable[weather].test(name);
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
  if (suits(name, weather))
    reasons.push("Weather suggestion (" + weather + ") · Open-Meteo");
  return reasons;
}
