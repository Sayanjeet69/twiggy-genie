import { randomUUID } from "node:crypto";
import { results } from "./cart.js";
import type { Aspect } from "./intent.js";
import { measure } from "./words.js";
import type { Call, Memory } from "./turn.js";

/** What has been shown under one set of filters, and how far each source was read. */
export type Listing = {
  id: string;
  key: string;
  shown: string[];
  pages: Record<string, number>;
};
const size = 3;
const depth = 20;
type Kitchen = { restaurant: { cuisine?: string } };
const key = ({ filters, narrow, menu }: Memory) =>
  JSON.stringify([
    Object.entries({ ...filters, ...narrow })
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)),
    menu,
  ]);

/** Makes these the current choices, checked against this cart version. */
export function present(
  state: Memory,
  picks: Memory["picks"],
  version: number,
) {
  const current = key(state);
  const old = state.list?.key === current ? state.list : undefined;
  state.list = {
    // Cards from before an outside change keep their old ID, so they stay stale.
    id: old && state.pickVersion === version ? old.id : randomUUID(),
    key: current,
    shown: [...new Set([...(old?.shown ?? []), ...picks.map((p) => p.id)])],
    pages: old?.pages ?? {},
  };
  state.picks = picks;
  state.pickVersion = version;
  state.focus = "list";
}

/**
 * The next matching dishes, from the cart's restaurant first. `more` continues after
 * everything already shown under the same filters. Prices and availability are
 * always read again. `without` leaves out dishes the user turned down.
 */
export async function matching(
  state: Memory,
  call: Call,
  more = false,
  {
    without = [],
    tries = 4,
    keep = () => true,
    best,
  }: {
    without?: string[];
    tries?: number;
    /** Leaves out choices that fit every limit but not the occasion. */
    keep?: (pick: Memory["picks"][number] & Kitchen) => boolean;
    /** Puts the best of all matches first, such as the cheapest. */
    best?: Aspect;
  } = {},
) {
  // The best can be on any page, so every page within the call limit is read first.
  const wanted = best ? Infinity : size;
  const { city, restaurant, cuisine, ...rest } = {
    ...state.filters,
    ...state.narrow,
  };
  const { menu, venue } = state;
  const known = state.list?.key === key(state) ? state.list : undefined;
  const pages = { ...(more ? known?.pages : undefined) };
  const skip = new Set([...(more ? (known?.shown ?? []) : []), ...without]);
  const home =
    menu ??
    (venue && !restaurant && (!city || venue.city === city)
      ? venue.id
      : undefined);
  const picks: Memory["picks"] = [];
  let notice = "";
  let calls = 0;
  for (const source of [home, menu ? undefined : "all"]) {
    if (!source) continue;
    // Zero marks a source that has nothing left.
    while (
      picks.length < wanted &&
      pages[source] !== 0 &&
      calls < (picks.length ? Math.min(tries, 3) : tries)
    ) {
      calls++;
      const page = pages[source] ?? 1;
      const at = { limit: depth, ...(page > 1 ? { page } : {}) };
      const data = results.parse(
        source === "all"
          ? await call("search_dishes", {
              ...rest,
              city,
              cuisine,
              restaurant,
              ...at,
            })
          : await call("get_menu", { ...rest, restaurantId: source, ...at }),
      );
      notice = data.allergyNotice;
      const usable = data.items.filter(
        (p) =>
          p.restaurant.available &&
          (!city || p.restaurant.city === city) &&
          // A menu cannot be filtered by cuisine, so check it here.
          (!cuisine ||
            (p.restaurant.cuisine?.toLowerCase() ?? cuisine) === cuisine) &&
          !skip.has(p.id) &&
          keep(p),
      );
      const taken = usable.slice(0, wanted - picks.length);
      for (const p of taken) skip.add(p.id);
      picks.push(...taken);
      if (usable.length === taken.length)
        pages[source] = page * depth < data.total ? page + 1 : 0;
    }
  }
  // Complete means that every match was read, so "the cheapest" is a fact.
  const complete = Object.values(pages).every((page) => page === 0);
  if (best)
    return {
      picks: picks
        .sort((a, b) => measure(a, best) - measure(b, best))
        .slice(0, size),
      notice,
      calls,
      complete,
    };
  if (known) known.pages = { ...known.pages, ...pages };
  return { picks, notice, calls, complete };
}

const polite = (text: string) =>
  text.replace(/^(?:ok(?:ay)?,? |please )+/, "").replace(/[,]? please$/, "");
/** Complete list commands only. Anything longer is an ordinary request. */
export function listCommand(text: string) {
  const t = polite(text);
  if (
    /^(?:(?:show|give|see|get|load|find)(?: me| us)? )?(?:some |a few )?(?:more|next)(?: (?:options?|dishes|choices|results|1))?$/.test(
      t,
    ) ||
    /^(?:show me |what about )?another (?:option|1)$/.test(t) ||
    /^(?:aur dikhao|aur options? dikhao)$/.test(t)
  )
    return "more" as const;
  if (
    /^(?:(?:show|bring|give|see|get)(?: me)?(?: back)? )(?:the |that |those |my |previous |last )*(?:list|dishes|options|results|choices)(?: back)?(?: again)?$/.test(
      t,
    ) ||
    /^show (?:me )?(?:it|them|those|that) again$/.test(t) ||
    /^(?:(?:i want to|i'd like to|i would like to|can i|let me|let's) )?add (?:something|some|anything)(?: more| else| other)$/.test(
      t,
    ) ||
    /^(?:i want |i'd like )?something more$/.test(t)
  )
    return "again" as const;
}
