import type { Filters } from "./policy.js";

// What may stand in for a dish that is missing or not allowed: the same type of dish
// first, then the same main ingredient, then the same kitchen. Never just anything.

const ingredients =
  /\b(?:paneer|chicken|mutton|prawn|fish|crab|egg|mushroom|aloo|dal)\b/;
/** Last words that say nothing about the type of dish. */
const plain = /^(?:masala|special|large|regular|dish|food|item)$/;
/** Served with a meal, so never offered in place of one. */
export const isSide = (name: string) =>
  /^(?:(?:jeera|lemon|plain|steamed|curd) rice|roti|naan|raita|papad)\b/i.test(
    name,
  );
/** "Fried rice" and "biryani", but not the "rice" of a side dish. */
export function typeOf(dish: string) {
  const said = dish
    .toLowerCase()
    .replace(/[^a-z ]+/g, " ")
    .trim()
    .split(/\s+/);
  const last = said.at(-1)!.replace(/([^s])s$/, "$1");
  if (last === "rice" || last === "pav") return said.slice(-2).join(" ");
  return plain.test(last) ? "" : last;
}
/** The cuisine that sells most dishes of this type or with this ingredient. */
function kitchen(terms: string[], cuisines: Record<string, string>) {
  for (const term of terms) {
    const counts = new Map<string, number>();
    for (const [name, cuisine] of Object.entries(cuisines))
      if (cuisine && (" " + name + " ").includes(" " + term + " "))
        counts.set(cuisine, (counts.get(cuisine) ?? 0) + 1);
    const [best] = [...counts].sort(([, a], [, b]) => b - a);
    if (best) return best[0];
  }
}
type Attempt = { filters: Filters; keep: (name: string) => boolean };

/** Searches for related dishes, closest first. Every limit in `limits` stays. */
export function related(
  { q, cuisine, ...limits }: Filters,
  cuisines: Record<string, string>,
  /** The dish itself may be sold elsewhere, because only the place was wrong. */
  elsewhere: boolean,
): Attempt[] {
  const any = () => true;
  const attempts: Attempt[] = [];
  if (q && elsewhere) attempts.push({ filters: { ...limits, q }, keep: any });
  const type = q ? typeOf(q) : "";
  const main = q?.match(ingredients)?.[0] ?? "";
  for (const term of new Set([type, main]))
    if (term && term !== q)
      attempts.push({
        filters: { ...limits, q: term },
        keep: (name) =>
          !isSide(name) &&
          // "Chicken" must be a word of the name, and "pav" not another dish.
          (" " + name.toLowerCase() + " ").includes(" " + term + " "),
      });
  const home = cuisine ?? (q && kitchen([q, type, main], cuisines));
  // Only a place was named, so other places may help.
  if (!q && elsewhere)
    attempts.push({ filters: { ...limits, cuisine }, keep: any });
  if (home && q)
    attempts.push({
      filters: { ...limits, cuisine: home },
      keep: (name) => !isSide(name),
    });
  return attempts;
}
