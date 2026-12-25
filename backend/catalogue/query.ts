import { z } from "zod";
import { Allergen, Diet } from "../../database/generated/enums.js";

// Rounded midpoints of the six original restaurant coordinate ranges.
export const centres = {
  Bengaluru: [12.971, 77.588],
  Mumbai: [19.071, 72.88],
  Delhi: [28.618, 77.208],
  Hyderabad: [17.391, 78.487],
  Pune: [18.521, 73.866],
  Chennai: [13.081, 80.282],
} as const;
export const city = z
  .string()
  .trim()
  .transform((s, ctx) => {
    const found = (Object.keys(centres) as (keyof typeof centres)[]).find(
      (c) => c.toLowerCase() === s.toLowerCase(),
    );
    if (!found) {
      ctx.addIssue({ code: "custom", message: "Unsupported city" });
      return z.NEVER;
    }
    return found;
  });
const integer = (min: number, max: number) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(z.int().min(min).max(max));
const coordinate = (limit: number) =>
  z
    .string()
    .max(30)
    .regex(/^-?\d+(\.\d+)?$/)
    .transform(Number)
    .pipe(z.number().min(-limit).max(limit));
const text = z.string().trim().min(1).max(100).toLowerCase();
const page = {
  page: integer(1, 3000).default(1),
  limit: integer(1, 50).default(25),
};
const rating = z
  .string()
  .regex(/^\d(?:\.\d{1,2})?$/)
  .transform(Number)
  .pipe(z.number().max(5))
  .optional();
const location = { city: city.optional(), cuisine: text.optional() };
export const restaurantQuery = z.strictObject({
  ...page,
  ...location,
  minRestaurantRating: rating,
  name: text.optional(),
  available: z
    .enum(["true", "false"])
    .transform((s) => s === "true")
    .optional(),
});
export const restaurantId = z.string().regex(/^R\d{3}$/);
export const dishDiet = z.enum([
  ...Object.values(Diet),
  "jain",
  "eggetarian",
] as const);
const filters = {
  minRestaurantRating: rating,
  minDishRating: rating,
  ...page,
  q: text.optional(),
  diet: dishDiet.optional(),
  excludeAllergens: z
    .string()
    .max(150)
    .transform((s) => s.split(",").map((x) => x.trim()))
    .pipe(z.array(z.enum(Allergen)))
    .default([]),
  maxPrice: integer(0, 10000000).optional(),
  maxTotal: integer(0, 10000000).optional(),
  quantity: integer(1, 100).default(1),
  minSpice: integer(0, 5).default(0),
  maxSpice: integer(0, 5).default(5),
  lat: coordinate(90).optional(),
  lng: coordinate(180).optional(),
  maxEta: integer(0, 1440).optional(),
};
export const menuQuery = z
  .strictObject(filters)
  .refine((x) => x.minSpice <= x.maxSpice, { path: ["maxSpice"] })
  .refine((x) => (x.lat === undefined) === (x.lng === undefined), {
    path: ["lng"],
  });
export const searchQuery = menuQuery.safeExtend({
  ...location,
  restaurant: text.optional(),
});
// A saved budget ranks and labels results. It is never accepted from a caller.
export type Search = z.infer<typeof searchQuery> & { budget?: number };
export type Listing = z.infer<typeof restaurantQuery>;
