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
  /** The plain names of those dishes, without their sizes. */
  kinds: string[];
  pages: Record<string, number>;
};
/** "Dal Makhani (Large)" and "Dal Makhani" are one dish in two sizes. */
export const sameDish = (name: string) =>
  name.replace(/\s*\(.*$/, "").toLowerCase();
/** The first of each kind, then the others, in their own order. */
export function varied<T extends { name: string }>(
  picks: T[],
  count: number,
  shown: { name: string }[] = [],
) {
  const seen = new Set(shown.map((p) => sameDish(p.name)));
  const first = picks.filter((p) => {
    const kind = sameDish(p.name);
    return !seen.has(kind) && !!seen.add(kind);
  });
  return [...first, ...picks.filter((p) => !first.includes(p))].slice(0, count);
}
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
    kinds: [
      ...new Set([
        ...(old?.kinds ?? []),
        ...picks.map((p) => sameDish(p.name)),
      ]),
    ],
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
    if (!source || picks.length >= wanted) continue;
    let page = pages[source] ?? 1;
    const pool: typeof picks = [];
    const open: number[] = [];
    // One more page may be read only to find a third kind of dish.
    let extra = 1;
    // Zero marks a source that has nothing left.
    while (page !== 0) {
      const found = [...picks, ...pool];
      if (
        calls >= (found.length ? Math.min(tries, 3) : tries) ||
        new Set(found.map((p) => sameDish(p.name))).size >= wanted ||
        (found.length >= wanted && extra-- === 0)
      )
        break;
      calls++;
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
      for (const p of data.items)
        if (
          p.restaurant.available &&
          (!city || p.restaurant.city === city) &&
          // A menu cannot be filtered by cuisine, so check it here.
          (!cuisine ||
            (p.restaurant.cuisine?.toLowerCase() ?? cuisine) === cuisine) &&
          !skip.has(p.id) &&
          keep(p)
        ) {
          skip.add(p.id);
          pool.push(p);
          open.push(page);
        }
      page = page * depth < data.total ? page + 1 : 0;
    }
    const { size: asked } = state;
    if (asked) {
      const other = (p: { name: string }) =>
        Number(!p.name.toLowerCase().includes(asked));
      pool.sort((a, b) => other(a) - other(b));
    }
    const taken = varied(pool, wanted - picks.length, picks);
    // A dish that waits for the next list keeps its page open.
    pages[source] = open.find((_, i) => !taken.includes(pool[i])) ?? page;
    picks.push(...taken);
  }
  // Complete means that every match was read, so "the cheapest" is a fact.
  const complete = Object.values(pages).every((page) => page === 0);
  if (best)
    return {
      picks: varied(
        picks.sort((a, b) => measure(a, best) - measure(b, best)),
        size,
      ),
      notice,
      calls,
      complete,
    };
  if (known) known.pages = { ...known.pages, ...pages };
  return { picks, notice, calls, complete };
}

/** "Yes, I would like to try another option": dishes that were not shown yet. */
const otherDish = new RegExp(
  "^(?:(?:yes|yeah|yep|sure|ok|okay|no|nope|nah|haan|nahi|hmm|please)[,.]? )*" +
    "(?:(?:(?:i|we)(?:'d| would) (?:like|love|prefer)|(?:i|we) (?:want|need)|(?:can|could|may) (?:i|we|you)|let me|let's)(?: please)?(?: to)? )?" +
    "(?:(?:show|give|get|see|try|have|find|suggest|recommend|what about|how about)(?: me| us)? )?" +
    "(?:(?:another|a different|some other|any other|some different|the other|other|different) (?:1|1s|options?|dish(?:es)?|choices?|things?|ideas?)|(?:some|any)thing (?:else|different))" +
    "(?:,? (?:please|instead|then|now))*\\??$",
);
const polite = (text: string) =>
  text.replace(/^(?:ok(?:ay)?,? |please )+/, "").replace(/[,]? please$/, "");
/** Complete list commands only. Anything longer is an ordinary request. */
export function listCommand(text: string) {
  const t = polite(text);
  if (otherDish.test(t)) return "other" as const;
  if (
    /^(?:(?:show|give|see|get|load|find)(?: me| us)? )?(?:some |a few )?(?:more|next)(?: (?:options?|dishes|choices|results|1))?$/.test(
      t,
    ) ||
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
