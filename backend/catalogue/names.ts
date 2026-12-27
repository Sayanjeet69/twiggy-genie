import type { Item } from "./data.js";

/** Dish names without size labels, and restaurant names without their number. */
export type Vocabulary = {
  dishes: string[];
  venues: string[];
  /** The cuisine that sells each dish, both in lower case. */
  cuisines?: Record<string, string>;
  /** Every dish by its plain name, with the facts that limits are about. */
  menu?: Facts[];
};
type Facts = Pick<
  Item,
  "name" | "veg_type" | "jain_friendly" | "spice_level" | "allergens"
> & { city: string };
export const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .match(/[a-z]+/g) ?? [];
export function vocabulary(
  rows: {
    name: string;
    city?: string;
    cuisine?: string;
    dishes: (Pick<Item, "name"> & Partial<Item>)[];
  }[],
): Vocabulary {
  const unique = (names: string[]) => [
    ...new Set(names.map((n) => words(n).join(" ")).filter(Boolean)),
  ];
  return {
    dishes: unique(rows.flatMap((r) => r.dishes.map((d) => d.name))),
    venues: unique(rows.map((r) => r.name)),
    cuisines: Object.fromEntries(
      rows.flatMap((r) =>
        r.dishes.map((d) => [
          words(d.name).join(" "),
          r.cuisine?.toLowerCase() ?? "",
        ]),
      ),
    ),
    menu: rows.flatMap((r) =>
      r.dishes.map((d) => ({
        name: words(d.name).join(" "),
        city: r.city ?? "",
        veg_type: d.veg_type ?? "veg",
        jain_friendly: !!d.jain_friendly,
        spice_level: d.spice_level ?? 0,
        allergens: d.allergens ?? [],
      })),
    ),
  };
}
