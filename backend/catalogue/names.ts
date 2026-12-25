/** Dish names without size labels, and restaurant names without their number. */
export type Vocabulary = { dishes: string[]; venues: string[] };
export const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .match(/[a-z]+/g) ?? [];
export function vocabulary(
  rows: { name: string; dishes: { name: string }[] }[],
): Vocabulary {
  const unique = (names: string[]) => [
    ...new Set(names.map((n) => words(n).join(" ")).filter(Boolean)),
  ];
  return {
    dishes: unique(rows.flatMap((r) => r.dishes.map((d) => d.name))),
    venues: unique(rows.map((r) => r.name)),
  };
}
