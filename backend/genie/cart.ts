import { z } from "zod";
import { matching, present } from "./list.js";
import type { Memory, Call } from "./turn.js";
import type { Change, PickCard } from "../../shared/genie.js";
import type { Preferences } from "../commerce/input.js";
const venue = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string().optional(),
  available: z.boolean(),
});
export const venues = z.object({ items: z.array(venue), total: z.number() });
const estimate = z.object({ kind: z.string(), minutes: z.number().nullable() });
export const results = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      veg_type: z.string().optional(),
      spice_level: z.number().optional(),
      price: z.number(),
      quantity: z.number(),
      total: z.number(),
      allergens: z.array(z.string()),
      restaurant: venue,
      explanation: z.array(z.string()),
      rating: z.number().optional(),
      eta: estimate.optional(),
    }),
  ),
  /** What this user ordered at least twice, most often first. */
  inferred: z.object({ dishes: z.array(z.string()) }).optional(),
  allergyNotice: z.string(),
  total: z.number().default(0),
});
export const cart = z.object({
  version: z.number(),
  restaurantId: z.string().nullish(),
  subtotal: z.number(),
  warnings: z.array(z.string()).default([]),
  items: z.array(
    z.object({
      veg_type: z.string().optional(),
      spice_level: z.number().optional(),
      dishId: z.string(),
      quantity: z.number(),
      unitPrice: z.number(),
      name: z.string(),
    }),
  ),
});

const swapPattern =
  /^(?:please )?(?:swap|replace) (?:the )?([a-z0-9 -]+?) (?:for|with) (?:something |a |an )?(less spicy|milder|cheaper)(?: (?:one|option|dish|1))?$/;
export function swapRequest(text: string) {
  const m = text.match(swapPattern);
  if (
    !m ||
    /\b(no|without|avoid|allergic|except|under|and|or|not)\b/.test(m[1])
  )
    return;
  return { target: m[1], reason: m[2] === "cheaper" ? "cheaper" : "milder" };
}
function target<T extends { name: string }>(
  items: T[],
  key: string,
  id: (x: T) => string,
) {
  const index = ["first", "second", "third"].indexOf(key);
  if (index >= 0) return items[index];
  if (["it", "that", "this", ""].includes(key))
    return items.length === 1 ? items[0] : undefined;
  const hits = items.filter(
    (x) =>
      id(x).toLowerCase() === key ||
      (
        " " +
        x.name
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .join(" ") +
        " "
      ).includes(" " + key + " "),
  );
  return hits.length === 1 ? hits[0] : undefined;
}
/** "Mysore Masala Dosa (Special)" is a dosa. */
const kindOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/\s*\(.*?\)/g, "")
    .trim()
    .split(" ")
    .at(-1)!;
export async function cartEdit(
  state: Memory,
  text: string,
  version: number,
  saved: Preferences,
  call: Call,
  priorVersion = version,
  /** Swap only for the same kind of dish, and name it in `missing` if there is none. */
  alike = false,
): Promise<
  | string
  | {
      text: string;
      picks?: PickCard[];
      change?: Change;
      missing?: Pick<PickCard, "price" | "spice_level">;
      /** Nothing better was found, or a limit stood in the way. */
      unchanged?: boolean;
    }
  | undefined
> {
  const swap = swapRequest(text);
  const set = text.match(/^(?:actually,? )?make (?:it|that|this) (\d+)$/);
  const more = text.match(/^add (\d+) more$/);
  const less = text.match(/^remove (\d+)$/);
  const edit = text.match(
    /^(add|remove|set|update) (?:the )?(?:(\d+) (?:of )?)?(d\d{4}|first|second|third|it|that|this)(?: (?:to|from) (?:my |the )?cart| (?:to |x ?)?(\d+))?$/,
  );
  const named = text.match(
    /^(add|remove) (?:the )?([a-z][a-z -]{1,60}?)(?: (?:to|from) (?:my |the )?cart)?$/,
  );
  if (!swap && !set && !more && !less && !edit && !named) return;
  const [, verb, before, key, after] = edit ?? [];
  if ((before && after) || (verb === "remove" && (before || after)))
    return "Remove the whole line or set a new quantity?";
  const current = cart.parse(await call("view_cart", {}));
  if (current.version !== version)
    return "Your cart changed. Refresh it and try again.";
  if (set && !current.items.length) return;
  const adding = (verb ?? named?.[1]) === "add";
  const item = target(
    current.items,
    swap?.target ?? key ?? named?.[2] ?? "",
    (x) => x.dishId,
  );
  const pick = adding
    ? target(state.picks, key ?? named![2], (x) => x.id)
    : undefined;
  if (adding ? !pick : !item)
    return current.items.length > 1 && !adding
      ? "Which cart item? Use the dish ID from your cart."
      : "Which item? Use a dish ID from " +
          (adding ? "your latest results." : "your cart.");
  const budget = state.filters.maxTotal ?? Infinity;
  const result = (value: unknown, note = "") => {
    const view = cart.parse(value);
    // Only this verified step moves the list. One that was already stale stays stale.
    if (state.pickVersion === version && view.version === version + 1)
      state.pickVersion = view.version;
    state.focus = "cart";
    state.edited = { version: view.version, empty: !view.items.length };
    if (!view.items.length) state.venue = undefined;
    return (
      "Cart updated. " +
      (view.items.length
        ? "You now have " +
          view.items.map((i) => i.quantity + " × " + i.name).join(", ") +
          ". "
        : "It is empty now. ") +
      [note + "Subtotal ₹" + view.subtotal + ".", ...view.warnings].join(" ")
    );
  };
  if (swap && item) {
    const { restaurantId } = current;
    const unchanged = {
      text:
        "No eligible " +
        swap.reason +
        " replacement found at this restaurant. Your cart is unchanged.",
      unchanged: true,
    };
    if (!restaurantId || item.spice_level === undefined) return unchanged;
    const maxSpice = Math.min(
      state.filters.maxSpice ?? 5,
      swap.reason === "milder" ? item.spice_level - 1 : 5,
    );
    const maxPrice = Math.min(
      state.filters.maxPrice ?? 10000000,
      swap.reason === "cheaper" ? item.unitPrice - 1 : 10000000,
      Math.floor(
        (budget - current.subtotal + item.quantity * item.unitPrice) /
          item.quantity,
      ),
    );
    if (maxSpice < (state.filters.minSpice ?? 0) || maxPrice < 1)
      return unchanged;
    const menu = results.parse(
      await call("get_menu", {
        restaurantId,
        quantity: item.quantity,
        maxPrice,
        maxSpice,
        minSpice: state.filters.minSpice,
        limit: 20,
      }),
    );
    const eligible = menu.items.filter(
      (p) =>
        p.restaurant.id === restaurantId &&
        p.restaurant.available &&
        p.price <= maxPrice &&
        (p.spice_level ?? 6) <= maxSpice &&
        // Someone who chose a vegetarian or egg dish is never moved to meat.
        (item.veg_type === "nonveg" ||
          p.veg_type === "veg" ||
          p.veg_type === item.veg_type) &&
        !current.items.some((i) => i.dishId === p.id),
    );
    // Prefer the same kind of dish, then one that keeps the cart inside the saved budget.
    const kind = kindOf(item.name);
    const same = eligible.filter((p) => kindOf(p.name) === kind);
    if (alike && !same.length)
      return {
        text: `There is no ${swap.reason} ${kind} at this restaurant.`,
        missing: { price: item.unitPrice, spice_level: item.spice_level },
      };
    const others = current.subtotal - item.quantity * item.unitPrice;
    const choices = same.length ? same : eligible;
    const alt =
      choices.find(
        (p) => others + item.quantity * p.price <= (saved.budget ?? Infinity),
      ) ?? choices[0];
    if (!alt) return unchanged;
    return result(
      await call("update_cart", {
        version,
        dishId: item.dishId,
        quantity: item.quantity,
        replacement: { dishId: alt.id, reason: swap.reason, price: alt.price },
      }),
      swap.reason === "milder"
        ? `That is spice ${alt.spice_level} out of 5 instead of ${item.spice_level}. `
        : `That is ₹${alt.price} each instead of ₹${item.unitPrice}. `,
    );
  }
  const dishId = pick?.id ?? item!.dishId;
  const count = Number(
    (more ?? less ?? set)?.[1] ?? before ?? after ?? pick?.quantity ?? 0,
  );
  const remove = (verb ?? named?.[1]) === "remove";
  if (!remove && (!count || count > 100))
    return "How many portions, from 1 to 100?";
  const quantity = remove
    ? 0
    : more
      ? item!.quantity + count
      : less
        ? item!.quantity - count
        : count;
  if (quantity < 0 || quantity > 100)
    return "That quantity is outside the cart limits. How many portions should remain?";
  if (!quantity)
    return result(await call("remove_from_cart", { version, dishId }));
  const elsewhere =
    !!pick &&
    !!current.restaurantId &&
    current.restaurantId !== pick.restaurant.id;
  const total = pick
    ? (elsewhere ? 0 : current.subtotal) + quantity * pick.price
    : current.subtotal + (quantity - item!.quantity) * item!.unitPrice;
  if (total > budget) {
    const text =
      "That exceeds the ₹" + budget + " limit you set. Try a smaller quantity.";
    return state.checkout ? { text, unchanged: true } : text;
  }
  if (pick) {
    if (state.pickVersion !== priorVersion)
      return "That list is out of date. Say “show the list again” for a fresh one.";
    const menu = results.parse(
      await call("get_menu", {
        restaurantId: pick.restaurant.id,
        q: pick.name,
        quantity,
        limit: 20,
      }),
    );
    if (
      !menu.items.some(
        (p) =>
          p.id === pick.id &&
          p.name === pick.name &&
          p.price === pick.price &&
          p.restaurant.available &&
          p.restaurant.id === pick.restaurant.id,
      )
    )
      return "That choice changed or is unavailable. Search again.";
    if (elsewhere) {
      // Only the browser can approve this, in one step. Chat never clears a cart.
      const from = state.venue?.name ?? "another restaurant";
      const to = pick.restaurant.name;
      return {
        text: `Your cart is from ${from}, and ${pick.name} is from ${to}. Switching replaces everything in your cart. Would you like to switch?`,
        change: { dishId, name: pick.name, quantity, version, from, to },
      };
    }
  }
  const done = result(
    await call(adding ? "add_to_cart" : "update_cart", {
      dishId,
      version,
      quantity,
    }),
  );
  if (!pick) return done;
  const { id, name, city } = pick.restaurant;
  state.venue = { id, name, city };
  // After the first dish, choices from the same restaurant are the useful ones.
  // On the way to a review, the shown list already holds the other choices.
  if (
    current.items.length ||
    state.checkout ||
    state.pickVersion !== version + 1
  )
    return done;
  const near = await matching(
    { ...state, list: undefined, menu: id },
    call,
  ).catch(() => undefined);
  const first = (near?.picks ?? []).filter((p) => p.restaurant.id === id);
  present(
    state,
    [...first, ...state.picks.filter((p) => !first.some((x) => x.id === p.id))],
    version + 1,
  );
  state.focus = "cart";
  return { text: done, picks: state.picks };
}
