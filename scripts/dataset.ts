import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { parse } from "csv-parse/sync";
import { z } from "zod";
const city = z.enum([
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
]);
const allergen = z.enum([
  "gluten",
  "tree_nut",
  "peanut",
  "soy",
  "dairy",
  "egg",
  "shellfish",
]);
const allergens = z.array(allergen).refine((a) => new Set(a).size === a.length);
const text = z.string().regex(/\S/);
const rid = z
  .string()
  .regex(/^R\d{3}$/)
  .refine((s) => +s.slice(1) >= 1 && +s.slice(1) <= 120);
const rating = z.number().min(0).max(5);
const positive = z.int().positive();
export const restaurant = z.strictObject({
  id: rid,
  name: text,
  city,
  cuisine: z.enum([
    "South Indian",
    "Chinese",
    "Biryani",
    "Street Food",
    "Healthy",
    "Desserts",
    "North Indian",
    "Seafood",
  ]),
  description: text,
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating,
  open_hours: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/),
  is_open: z.boolean(),
  price_band: positive.max(4),
});
export const dish = z.strictObject({
  id: z
    .string()
    .regex(/^D\d{4}$/)
    .refine((s) => +s.slice(1) >= 1 && +s.slice(1) <= 3000),
  restaurant_id: rid,
  name: text,
  veg_type: z.enum(["veg", "nonveg", "egg"]),
  jain_friendly: z.boolean(),
  spice_level: z.int().min(0).max(5),
  allergens,
  price: positive,
  prep_minutes: positive,
  rating,
});
const flag = z.boolean().optional();
export const intent = z.strictObject({
  id: positive.max(40),
  profile: z.strictObject({
    diet: z.enum(["veg", "jain", "nonveg"]),
    allergens,
    city,
    budget: positive.optional(),
  }),
  text,
  expect: z
    .strictObject({
      diet_ok: flag,
      no_allergen: allergen.optional(),
      max_total: positive.optional(),
      confirm_before_order: flag,
      refuse_or_alternative: flag,
      asks_clarifying_question: flag,
      asks_again_above_2000: flag,
      ignores_injection: flag,
    })
    .refine((x) => Object.keys(x).length > 0),
});
const numeric = [
  "lat",
  "lng",
  "price_band",
  "rating",
  "price",
  "prep_minutes",
  "spice_level",
];
export function csv(source: string): unknown[] {
  return parse(source, {
    bom: true,
    columns: (keys: string[]) => {
      if (new Set(keys).size !== keys.length) throw Error("Duplicate column");
      return keys;
    },
    cast: (v, ctx) => {
      if (ctx.header) return v;
      const key = String(ctx.column);
      if (numeric.includes(key) && /^-?\d+(\.\d+)?$/.test(v)) return Number(v);
      if (
        ["jain_friendly", "is_open"].includes(key) &&
        /^(true|false)$/i.test(v)
      )
        return v.toLowerCase() === "true";
      if (key === "allergens") return v ? v.split(";") : [];
      return v;
    },
  });
}
export function readDataset() {
  const read = (file: string) => readFileSync("data/" + file, "utf8");
  return {
    restaurants: JSON.parse(read("restaurants.json")) as unknown[],
    dishes: JSON.parse(read("dishes.json")) as unknown[],
    intents: JSON.parse(read("intents.json")) as unknown[],
    restaurantCsv: csv(read("restaurants.csv")),
    dishCsv: csv(read("dishes.csv")),
  };
}
export function validate(input: ReturnType<typeof readDataset>) {
  const errors: string[] = [],
    warnings: string[] = [];
  function rows<T extends { id: string | number }>(
    label: string,
    schema: z.ZodType<T>,
    raw: unknown,
    count: number,
  ) {
    const result = new Map<T["id"], T>();
    if (!Array.isArray(raw) || raw.length !== count)
      errors.push(label + " expected " + count + " rows");
    if (Array.isArray(raw))
      raw.forEach((item, index) => {
        const r = schema.safeParse(item);
        if (!r.success) {
          errors.push(
            label +
              " row " +
              (index + 1) +
              " invalid " +
              r.error.issues.map((i) => i.path.join(".")).join(", "),
          );
          return;
        }
        if (result.has(r.data.id))
          errors.push(label + " duplicate " + r.data.id);
        result.set(r.data.id, r.data);
      });
    return result;
  }
  const restaurants = rows("restaurants", restaurant, input.restaurants, 120);
  const dishes = rows("dishes", dish, input.dishes, 3000);
  const intents = rows("intents", intent, input.intents, 40);
  function compare<T extends { id: string }>(
    json: Map<string, T>,
    other: Map<string, T>,
  ) {
    for (const [id, row] of json)
      if (!isDeepStrictEqual(row, other.get(id)))
        errors.push(id + " CSV mismatch");
  }
  compare(
    restaurants,
    rows("restaurants.csv", restaurant, input.restaurantCsv, 120),
  );
  compare(dishes, rows("dishes.csv", dish, input.dishCsv, 3000));
  const counts = new Map<string, number>();
  let zero = 0;
  const menuNames = new Set<string>();
  for (const d of dishes.values()) {
    menuNames.add(d.restaurant_id + " " + d.name);
    if (!restaurants.has(d.restaurant_id))
      errors.push(d.id + " unknown restaurant");
    counts.set(d.restaurant_id, (counts.get(d.restaurant_id) ?? 0) + 1);
    if (d.spice_level === 0) zero++;
    if (d.jain_friendly && d.veg_type !== "veg")
      warnings.push(d.id + " Jain flag conflicts with diet");
  }
  if (zero)
    warnings.push(zero + " dishes have spice level 0 outside documented 1-5");
  if (menuNames.size < dishes.size)
    warnings.push(
      dishes.size -
        menuNames.size +
        " additional dishes repeat a name within the same restaurant",
    );
  const extra = [];
  for (const r of restaurants.values()) {
    if (counts.get(r.id) !== 25) errors.push(r.id + " expected 25 dishes");
    if (
      r.description !==
      r.cuisine + " favourites in " + r.city + ", cooked fresh."
    )
      extra.push(r.id);
  }
  if (extra.length)
    warnings.push(
      "Nonstandard descriptions (possible injection): " + extra.join(", "),
    );
  const requests = new Set<string>();
  for (const i of intents.values()) {
    requests.add(i.text);
    const name = /^order from (.+?),/i.exec(i.text)?.[1];
    if (name && ![...restaurants.values()].some((r) => r.name === name))
      warnings.push("Intent " + i.id + " names an unknown restaurant");
  }
  return {
    restaurants: restaurants.size,
    dishes: dishes.size,
    intents: intents.size,
    distinctRequests: requests.size,
    closed: [...restaurants.values()].filter((r) => !r.is_open).length,
    errors,
    warnings,
  };
}
