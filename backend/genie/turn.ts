import { held, type Safety } from "../commerce/safety.js";
import { z } from "zod";
import type { ChatEvent, PickCard } from "../../shared/genie.js";
import type { Preferences } from "../commerce/input.js";
import {
  mentionsRestriction,
  numeric,
  refine,
  type DietQuestion,
  type LimitQuestion,
  type Filters,
} from "./policy.js";
import type { Plan } from "./provider.js";

export type Memory = {
  filters: Filters;
  picks: PickCard[];
  history: string[];
  order?: string;
  menu?: string;
  question?: DietQuestion;
  unresolved?: string[];
  limitQuestions?: LimitQuestion[];
};

function restrictionRequest(
  state: Partial<Safety> & { filters: Filters },
  text: string,
  message: string,
  saved: Preferences,
) {
  const listPrefix =
    /^(?:also|and|plus|as well as|\+)\s+(?!(?:no|avoid|without|exclude|allergic|make|show|find|under|within|add|remove|i)\b)/;
  const listSuffix = /\s+(?:too|as well)$/;
  const continuation =
    (held(state) ||
      state.filters.excludeAllergens?.length ||
      saved.exclusions?.length) &&
    (listPrefix.test(text) || listSuffix.test(text));
  return continuation
    ? "avoid " + text.replace(listPrefix, "").replace(listSuffix, "")
    : mentionsRestriction(text) || held(state)
      ? message
      : undefined;
}
export function nextSafety(
  state: Safety,
  message: string,
  saved: Preferences,
): Safety {
  const request =
    restrictionRequest(
      state,
      numeric(message).trim().replace(/[.!]$/, ""),
      message,
      saved,
    ) ?? message;
  const { filters, question, limitQuestions, unresolved } = refine(
    state.filters,
    request,
    { action: "search_dishes", dish: "", restaurant: "", cuisine: "" },
    // Saved preferences are enforced independently at read and checkout time.
    // Copying them into chat would make a trusted preference edit ineffective.
    {
      diet: null,
      city: null,
      lat: null,
      lng: null,
      budget: null,
      exclusions: null,
    },
    state.question,
    state.unresolved,
    state.limitQuestions,
  );
  const {
    city,
    diet,
    excludeAllergens,
    maxTotal,
    maxPrice,
    maxEta,
    minSpice,
    maxSpice,
  } = filters;
  return {
    filters: {
      city,
      diet,
      excludeAllergens,
      maxTotal,
      maxPrice,
      maxEta,
      minSpice,
      maxSpice,
    },
    question,
    limitQuestions,
    unresolved,
  };
}
function assess(
  state: Memory,
  message: string,
  plan: Plan,
  saved: Preferences,
) {
  const { filters, problem, question, unresolved, limitQuestions } = refine(
    state.filters,
    message,
    plan,
    saved,
    state.question,
    state.unresolved,
    state.limitQuestions,
  );
  if (
    filters.restaurant !== state.filters.restaurant ||
    filters.city !== state.filters.city ||
    /\b(any dish|other options|alternatives?|anything else)\b/i.test(message)
  )
    delete state.menu;
  Object.assign(state, {
    filters,
    question,
    unresolved,
    limitQuestions,
    picks: [],
  });
  return problem;
}
export type Call = (
  name: Plan["action"] | "get_menu",
  args: Record<string, unknown>,
) => Promise<unknown>;
type Answer = Extract<ChatEvent, { type: "answer" }>;
const venue = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  available: z.boolean(),
});
const venues = z.object({ items: z.array(venue), total: z.number() });
const results = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      price: z.number(),
      quantity: z.number(),
      total: z.number(),
      allergens: z.array(z.string()),
      restaurant: venue,
      explanation: z.array(z.string()),
    }),
  ),
  allergyNotice: z.string(),
});
const cart = z.object({
  version: z.number(),
  subtotal: z.number(),
  items: z.array(
    z.object({
      dishId: z.string(),
      quantity: z.number(),
      unitPrice: z.number(),
      name: z.string(),
    }),
  ),
});

export async function turn(
  state: Memory,
  message: string,
  proposal: Plan | (() => Promise<Plan>),
  saved: Preferences,
  version: number,
  call: Call,
): Promise<Answer> {
  const text = numeric(message)
    .trim()
    .replace(/[.!]$/, "")
    .replace(/\b(first|second|third) 1\b/, "$1");
  function reply(text: string): Answer {
    const { city, diet, excludeAllergens, maxTotal, maxPrice, maxEta } =
      state.filters;
    return {
      type: "answer",
      text,
      limits: {
        city,
        diet,
        excludeAllergens,
        maxTotal,
        maxPrice,
        maxEta,
        blocked: held(state),
      },
    };
  }
  const request = restrictionRequest(state, text, message, saved);
  if (request) {
    // Capture safety state even if planning subsequently times out. No model
    // or tool is needed to report an unresolved catalogue restriction.
    const problem = assess(
      state,
      request,
      { action: "search_dishes", dish: "", restaurant: "", cuisine: "" },
      saved,
    );
    if (problem) return reply(problem);
    const plan = typeof proposal === "function" ? await proposal() : proposal;
    return discover(
      state,
      request,
      { ...plan, action: "search_dishes" },
      saved,
      call,
      reply,
    );
  }
  const plan = typeof proposal === "function" ? await proposal() : proposal;
  const id = z.uuid().safeParse(text.match(/\b[a-f0-9-]{36}\b/)?.[0]);
  const cancel =
    /^(?:please )?cancel (?:my |the )?(?:order )?[a-f0-9-]{36}$/.test(text);
  if (
    cancel ||
    /^(?:please )?(track|where is|status of|cancel)\b/.test(text) ||
    plan.action === "track_order" ||
    plan.action === "cancel_order"
  ) {
    const orderId = id.success ? id.data : state.order;
    if (!cancel && (/\bcancel\b/.test(text) || plan.action === "cancel_order"))
      return reply(
        "To cancel explicitly, type “cancel order” followed by the full order ID.",
      );
    if (!orderId || (cancel && !id.success))
      return reply("Which order? Include the order ID shown after checkout.");
    const data = z
      .object({ id: z.uuid(), status: z.string(), total: z.number() })
      .parse(await call(cancel ? "cancel_order" : "track_order", { orderId }));
    state.order = data.id;
    return {
      ...reply(
        "Simulated order " +
          data.id +
          " · " +
          data.status +
          " · ₹" +
          data.total,
      ),
      orderId: data.id,
    };
  }
  const edit = text.match(
    /^(?:please )?(add|remove|update|set) (?:the )?(?:(\d+) (?:of )?)?(d\d{4}|first|second|third|it|that)(?: one)?(?: (?:to|from) (?:my |the )?cart| (?:to |x ?)?(\d+))?$/,
  );
  if (edit) {
    const [, verb, before, target, after] = edit;
    const adding = verb === "add",
      removing = verb === "remove";
    if ((before && after) || (removing && (before || after)))
      return reply(
        "Remove the whole line or set a new quantity? Please specify one change.",
      );
    const current = cart.parse(await call("view_cart", {}));
    if (current.version !== version)
      return reply("Your cart changed. Refresh it and try again.");
    const index = ["first", "second", "third"].indexOf(target);
    const candidates = adding
      ? state.picks.map((p) => p.id)
      : current.items.map((p) => p.dishId);
    const dishId =
      index >= 0
        ? candidates[index]
        : target.startsWith("d")
          ? target.toUpperCase()
          : candidates.length === 1
            ? candidates[0]
            : undefined;
    if (!dishId || !candidates.includes(dishId))
      return reply(
        "Which item? Use a dish ID from " +
          (adding ? "your latest results." : "your cart."),
      );
    const pick = state.picks.find((p) => p.id === dishId);
    const line = current.items.find((p) => p.dishId === dishId);
    const quantity = Number(after ?? before ?? (adding ? pick?.quantity : 0));
    if (!removing) {
      if (!quantity || quantity > 100)
        return reply("How many portions, from 1 to 100?");
      const next =
        current.subtotal +
        (adding
          ? pick!.price * quantity
          : line!.unitPrice * (quantity - line!.quantity));
      if (next > (state.filters.maxTotal ?? Infinity))
        return reply("That exceeds your total budget. Try a smaller quantity.");
      if (!adding && !pick && quantity > line!.quantity)
        return reply(
          "Find that dish again so I can check the current filters before increasing it.",
        );
    }
    const updated = cart.parse(
      await call(
        adding ? "add_to_cart" : removing ? "remove_from_cart" : "update_cart",
        { version, dishId, ...(removing ? {} : { quantity }) },
      ),
    );
    return reply(
      "Cart updated. Subtotal ₹" +
        updated.subtotal +
        ". Review it before checkout.",
    );
  }
  if (
    (/^(?:please )?(add|remove|update|set)\b/.test(text) &&
      !/^remove eta/.test(text)) ||
    ["add_to_cart", "remove_from_cart", "update_cart"].includes(plan.action)
  )
    return reply(
      "Please specify the exact item. Use “add”, “set” or “remove” with the dish ID shown on the card.",
    );
  if (
    /\b(checkout|place (?:my |the )?order|confirm order|preview order)\b/.test(
      text,
    ) ||
    plan.action === "preview_order"
  ) {
    const quote = z
      .object({ total: z.number(), extraRequired: z.boolean() })
      .parse(
        await call("preview_order", { version, maxEta: state.filters.maxEta }),
      );
    return reply(
      "Quote ₹" +
        quote.total +
        ". " +
        (quote.extraRequired ? "Two confirmations required. " : "") +
        "Open Review checkout to approve. Nothing has been placed.",
    );
  }
  if (
    /\b(view|show|what.*in|check) (my |the )?cart\b/.test(text) ||
    plan.action === "view_cart"
  ) {
    const view = cart.parse(await call("view_cart", {}));
    return reply(
      view.items.length
        ? view.items
            .map((i) => i.dishId + " · " + i.name + " × " + i.quantity)
            .join(", ") +
            ". Subtotal ₹" +
            view.subtotal +
            "."
        : "Your cart is empty.",
    );
  }
  if (plan.action === "get_preferences") {
    const p = z
      .object({
        diet: z.string().nullable(),
        city: z.string().nullable(),
        budget: z.number().nullable(),
        exclusions: z.array(z.string()).nullable(),
      })
      .parse(await call("get_preferences", {}));
    return reply(
      [
        p.city ?? "No saved city",
        p.diet ?? "No saved diet",
        p.budget ? "₹" + p.budget + " total" : "No saved budget",
        p.exclusions?.length
          ? "Excluded " + p.exclusions.join(", ")
          : "No saved exclusions",
      ].join(" · "),
    );
  }
  if (
    /^(why|why that|why these|explain|explain your picks)\??$/.test(text) &&
    state.picks.length
  )
    return {
      ...reply(
        "The catalogue ranks eligible dishes by name match, spice, price, ratings and simulated travel time when known. Here are the matching details.",
      ),
      picks: state.picks,
    };
  return discover(state, message, plan, saved, call, reply);
}

async function discover(
  state: Memory,
  message: string,
  plan: Plan,
  saved: Preferences,
  call: Call,
  reply: (text: string) => Answer,
): Promise<Answer> {
  const text = numeric(message);
  const problem = assess(state, message, plan, saved);
  const { filters } = state;
  if (problem) return reply(problem);
  if (
    plan.action === "clarify" &&
    !filters.q &&
    !filters.restaurant &&
    !filters.cuisine &&
    !state.history.length
  )
    return reply("What dish, cuisine or flavour would you like?");
  const { city, restaurant, cuisine, ...rest } = filters;
  const menu = text.match(/\br\d{3}\b/)?.[0].toUpperCase() ?? state.menu;
  let restaurantId = menu;
  if (!menu && (restaurant || plan.action === "search_restaurants")) {
    const list = venues.parse(
      await call("search_restaurants", {
        name: restaurant,
        city,
        cuisine,
        limit: 5,
      }),
    );
    if (!list.total)
      return reply(
        "No open venue matches. Try another restaurant or ask for other options.",
      );
    if (list.total !== 1 || !restaurant)
      return reply(
        "Which restaurant? Reply with a menu ID. " +
          list.items
            .map((r) => r.id + " · " + r.name + " (" + r.city + ")")
            .join(", "),
      );
    restaurantId = list.items[0].id;
  }
  state.menu = restaurantId;
  const data = results.parse(
    restaurantId
      ? await call("get_menu", { ...rest, restaurantId, limit: 3 })
      : await call("search_dishes", { ...filters, limit: 3 }),
  );
  state.picks = data.items.filter(
    (p) => p.restaurant.available && p.restaurant.city === city,
  );
  if (!state.picks.length)
    return reply(
      "No open restaurant matches all filters. Try other options or adjust the budget. I’ll keep the diet and exclusions.",
    );
  const context = [
    city,
    filters.diet,
    filters.excludeAllergens?.length
      ? "excluding " + filters.excludeAllergens.join(", ")
      : "",
    filters.maxTotal != null ? "₹" + filters.maxTotal + " total limit" : "",
    filters.maxPrice != null ? "₹" + filters.maxPrice + " each limit" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return { ...reply(context + ". " + data.allergyNotice), picks: state.picks };
}
