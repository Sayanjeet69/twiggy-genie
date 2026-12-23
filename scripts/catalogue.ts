import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { restaurant, dish } from "./dataset.js";
import type { Prisma, PrismaClient } from "../database/generated/client.js";

export class CatalogueError extends Error {}
export function readSource() {
  const read = (name: string): unknown =>
    JSON.parse(readFileSync("data/" + name + ".json", "utf8"));
  return { restaurants: read("restaurants"), dishes: read("dishes") };
}
const schema = z.object({
  restaurants: z.array(restaurant).length(120),
  dishes: z.array(dish).length(3000),
});
export function parseCatalogue(raw: unknown) {
  const result = schema.safeParse(raw);
  if (!result.success)
    throw new CatalogueError(
      "Invalid source at " + result.error.issues[0].path.join("."),
    );
  const { restaurants, dishes } = result.data;
  const counts = new Map(restaurants.map((r) => [r.id, 0]));
  if (counts.size !== 120 || new Set(dishes.map((d) => d.id)).size !== 3000)
    throw new CatalogueError("Duplicate catalogue ID");
  for (const r of restaurants) {
    if (
      +r.lat.toFixed(5) !== r.lat ||
      +r.lng.toFixed(5) !== r.lng ||
      +r.rating.toFixed(1) !== r.rating
    )
      throw new CatalogueError("Unsupported precision for " + r.id);
  }
  for (const d of dishes) {
    const count = counts.get(d.restaurant_id);
    if (count === undefined)
      throw new CatalogueError("Unknown restaurant for " + d.id);
    counts.set(d.restaurant_id, count + 1);
    if (
      +d.rating.toFixed(1) !== d.rating ||
      d.price > 2147483647 ||
      d.prep_minutes > 32767 ||
      (d.jain_friendly && d.veg_type !== "veg")
    )
      throw new CatalogueError("Invalid database values for " + d.id);
  }
  for (const [id, count] of counts)
    if (count !== 25) throw new CatalogueError("Expected 25 dishes at " + id);
  return result.data;
}
export function missing<T extends { id: string }>(
  source: T[],
  stored: { id: string }[],
) {
  const expected = new Map(source.map((row) => [row.id, row]));
  for (const row of stored) {
    if (!isDeepStrictEqual(expected.get(row.id), row))
      throw new CatalogueError(
        "Unexpected, duplicate or conflicting record in database for " + row.id,
      );
    expected.delete(row.id);
  }
  return [...expected.values()];
}
async function readStored(tx: Prisma.TransactionClient) {
  const restaurants = await tx.restaurant.findMany({ take: 121 });
  const dishes = await tx.dish.findMany({ take: 3001 });
  return {
    restaurants: restaurants.map((r) => ({
      ...r,
      lat: Number(r.lat),
      lng: Number(r.lng),
      rating: Number(r.rating),
    })),
    dishes: dishes.map((d) => ({ ...d, rating: Number(d.rating) })),
  };
}
export async function runCatalogue(
  db: PrismaClient,
  raw: unknown,
  mode: "seed" | "verify",
) {
  const source = parseCatalogue(raw);
  return db.$transaction(
    async (tx) => {
      const current = await readStored(tx);
      const restaurants = missing(source.restaurants, current.restaurants);
      const dishes = missing(source.dishes, current.dishes);
      if (mode === "verify" && (restaurants.length || dishes.length))
        throw new CatalogueError(
          "Missing records. Restaurants " +
            restaurants.length +
            ", dishes " +
            dishes.length,
        );
      if (restaurants.length)
        await tx.restaurant.createMany({ data: restaurants });
      if (dishes.length) await tx.dish.createMany({ data: dishes });
      const stored =
        restaurants.length || dishes.length ? await readStored(tx) : current;
      if (
        missing(source.restaurants, stored.restaurants).length ||
        missing(source.dishes, stored.dishes).length
      )
        throw new CatalogueError("Incomplete catalogue after import");
      return {
        restaurants: stored.restaurants.length,
        dishes: stored.dishes.length,
        closed: stored.restaurants.filter((r) => !r.is_open).length,
        insertedRestaurants: restaurants.length,
        insertedDishes: dishes.length,
      };
    },
    { isolationLevel: "RepeatableRead", maxWait: 15000, timeout: 90000 },
  );
}
