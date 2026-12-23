import type {
  PrismaClient,
  Restaurant,
  Dish,
} from "../../database/generated/client.js";
export type Item = Omit<Dish, "rating"> & { rating: number };
export type Venue = Omit<
  Restaurant,
  "lat" | "lng" | "rating" | "description"
> & { lat: number; lng: number; rating: number; dishes: Item[] };
export type Load = (
  where: { city?: string; id?: string },
  includeMenu: boolean,
) => Promise<Venue[]>;
export function catalogueReader(db: PrismaClient): Load {
  return async (where, includeMenu) => {
    const rows = await db.restaurant.findMany({
      where,
      omit: { description: true },
      include: { dishes: includeMenu },
    });
    return rows.map((r) => ({
      ...r,
      lat: Number(r.lat),
      lng: Number(r.lng),
      rating: Number(r.rating),
      dishes: (r.dishes ?? []).map((d) => ({ ...d, rating: Number(d.rating) })),
    }));
  };
}
