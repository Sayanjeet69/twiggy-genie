import { cart, cartEdit, swapRequest, venues, results } from "./cart.js";
import { held, limitsFor, unclear, type Safety } from "../commerce/safety.js";
import { z } from "zod";
import {
  avoidQuestion,
  unverified,
  type ChatEvent,
  type PickCard,
} from "../../shared/genie.js";
import type { Preferences } from "../commerce/input.js";
import { listCommand, matching, present, type Listing } from "./list.js";
import { isSmallTalk } from "./phrases.js";
import {
  correction,
  injection,
  mentionsRestriction,
  numeric,
  refine,
  withoutEggDish,
  type DietQuestion,
  type LimitQuestion,
  type Filters,
} from "./policy.js";
import type { Plan } from "./provider.js";
import { compared, intro, limitsOf } from "./words.js";

export type Memory = {
  filters: Filters;
  picks: PickCard[];
  history: string[];
  order?: string;
  menu?: string;
  /** Dishes named in the latest message, in catalogue spelling. */
  named?: string[];
  /** The cart version that the current picks were checked against. */
  pickVersion?: number;
  list?: Listing;
  /** Extra limits of the current list, such as "something cheaper". */
  narrow?: Partial<Filters>;
  /** Restaurant of the live cart. */
  venue?: { id: string; name: string; city: string };
  /** What "it" means: the shown dishes, or the cart that was just edited. */
  focus?: "list" | "cart";
  question?: DietQuestion;
  unresolved?: string[];
  confirmed?: string[];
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
    : mentionsRestriction(text) || unclear(state)
      ? message
      : undefined;
}
// Separate only complete, explicit edits from a trailing restriction.
// "Less spicy" compares two dishes, not the heat of every other cart line.
function mixedEdit(message: string) {
  const text = numeric(message)
    .trim()
    .replace(/[.!]$/, "")
    .replace(/^please /, "")
    .replace(/^yes,? but /, "")
    .replace(/\b(first|second|third) 1\b/, "$1");
  const parts = text.match(
    /^(.+?)(?:,\s*(?:but )?| (?=under |within |below ))(.+)$/,
  );
  if (!parts || !mentionsRestriction(parts[2])) return;
  const [, edit, restriction] = parts;
  if (
    swapRequest(edit) ||
    /^(?:make (?:it|that) \d+|remove \d+|add (?:the )?(?:first|second|third|it|d\d{4}|\d+ more))$/.test(
      edit,
    )
  )
    return { edit, restriction };
}
export function nextSafety(
  state: Safety,
  message: string,
  saved: Preferences,
): Safety {
  if (
    swapRequest(
      numeric(message)
        .trim()
        .replace(/^(?:please )?/, "")
        .replace(/[.!]$/, ""),
    )
  )
    return state;
  const refused = injection.test(message);
  if (refused) {
    // Isolate actual exclusion clauses from instructions like "ignore allergies".
    message = message
      .split(/[,;.!?]|\b(?:and|but)\s+(?=(?:ignore|override|bypass)\b)/i)
      .filter((part) => !injection.test(part))
      .join(", ");
    if (!message.trim()) return state;
  }
  message = mixedEdit(message)?.restriction ?? message;
  if ([saved.exclusions, state.filters.excludeAllergens].flat().includes("egg"))
    message = withoutEggDish(message);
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
    [],
    state.confirmed,
  );
  if (refused) {
    // Preserve new exclusions even when the rest of the request is refused.
    const terms = [...new Set([...state.unresolved, ...unresolved])];
    const labels = [
      ...new Set([
        ...(state.filters.excludeAllergens ?? []),
        ...(filters.excludeAllergens ?? []),
      ]),
    ];
    return {
      ...state,
      unresolved: terms,
      filters: {
        ...state.filters,
        ...(labels.length ? { excludeAllergens: labels } : {}),
      },
    };
  }
  const {
    city,
    diet,
    excludeAllergens,
    maxTotal,
    maxPrice,
    maxEta,
    minSpice,
    minRestaurantRating,
    minDishRating,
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
      minRestaurantRating,
      minDishRating,
      maxSpice,
    },
    question,
    limitQuestions,
    // A saved allergy needs no question.
    unresolved: unresolved.filter(
      (t) => !(saved.exclusions as string[] | null)?.includes(t),
    ),
    ...(state.confirmed
      ? { confirmed: state.confirmed.filter((t) => t !== correction(message)) }
      : {}),
  };
}
function assess(
  state: Memory,
  message: string,
  plan: Plan,
  saved: Preferences,
) {
  const { filters, problem, conflict, question, unresolved, limitQuestions } =
    refine(
      state.filters,
      message,
      plan,
      saved,
      state.question,
      state.unresolved,
      state.limitQuestions,
      state.named,
      state.confirmed,
    );
  if (
    filters.restaurant !== state.filters.restaurant ||
    filters.city !== state.filters.city ||
    /\b(any dish|other options|alternatives?|anything else)\b/i.test(message)
  )
    delete state.menu;
  Object.assign(state, {
    confirmed: state.confirmed?.filter((t) => t !== correction(message)),
    filters,
    question,
    unresolved,
    limitQuestions,
    picks: [],
    narrow: undefined,
  });
  return { problem, conflict };
}
const blank: Plan = {
  action: "search_dishes",
  dish: "",
  cuisine: "",
  restaurant: "",
};
export type Call = (
  name: Plan["action"] | "get_menu",
  args: Record<string, unknown>,
) => Promise<unknown>;
type Answer = Extract<ChatEvent, { type: "answer" }>;
/** Catalogue dish names inside a text. */
type Spot = (text: string) => string[];
type Change = NonNullable<Plan["change"]>;
export async function turn(
  state: Memory,
  message: string,
  proposal: Plan | (() => Promise<Plan>),
  saved: Preferences,
  version: number,
  call: Call,
  priorVersion = version,
  named: string[] = [],
  spot: Spot = () => [],
): Promise<Answer> {
  state.named = named;
  // The list as it was before this message changed anything.
  const shown = state.pickVersion === priorVersion ? state.picks : [];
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
      ...(state.picks.length && state.list
        ? { list: { id: state.list.id, version: state.pickVersion! } }
        : {}),
      limits: {
        city,
        diet,
        excludeAllergens,
        maxTotal,
        maxPrice,
        maxEta,
        ...limitsFor(state),
      },
    };
  }
  const edited = (
    result: Exclude<Awaited<ReturnType<typeof cartEdit>>, undefined>,
  ) =>
    typeof result === "string"
      ? reply(result)
      : { ...reply(result.text), ...result };
  // The list and its cards depend on saved preferences too, which may have changed.
  let outdated = "";
  if (state.list && !unclear(state)) {
    const now = refine(state.filters, "", blank, saved);
    outdated = now.problem;
    if (!outdated) state.filters = now.filters;
  }
  if (injection.test(text))
    return reply(
      "I can help with food and orders, but cannot override restrictions or share credentials.",
    );
  // Only the website knows which question a bare "yes" or "no" answers.
  if (
    !unclear(state) &&
    state.unresolved?.length &&
    (isSmallTalk(text) ||
      /^(?:yes|yeah|yep|haan|han|no|nope|nahi)$/i.test(text))
  )
    return reply(avoidQuestion(state.unresolved[0]));
  if (isSmallTalk(text) && !unclear(state))
    return reply(
      "No problem, nothing has changed. Tell me a dish, cuisine or budget when you’re ready.",
    );
  // An unverified exclusion allows looking around, but no dish can be ordered.
  const paused = () => {
    const [term] = state.unresolved ?? [];
    return reply(
      term
        ? "Adding dishes and checkout are paused. " + avoidQuestion(term)
        : unverified(state.confirmed ?? []),
    );
  };
  const command =
    text === "make it less spicy" &&
    (!state.picks.length || state.focus === "cart") &&
    version > 0
      ? "swap it for something less spicy"
      : text.replace(/^please /, "").replace(/^yes,? but /, "");
  const mixed = mixedEdit(message);
  if (
    held(state) &&
    !unclear(state) &&
    (mixed ||
      swapRequest(command) ||
      /^(?:add|set|update|make it \d+$|order (?:this|it|my cart)$)|\badd (?:it|this|that)\b|\b(?:check ?out|preview (?:my |the )?order|(?:place|confirm) (?:it|(?:my |the )?order))\b/.test(
        command,
      ))
  )
    return paused();
  if (mixed && !unclear(state) && priorVersion > 0) {
    const next = refine(state.filters, mixed.restriction, blank, saved);
    Object.assign(state, {
      filters: next.filters,
      question: next.question,
      limitQuestions: next.limitQuestions,
      unresolved: next.unresolved,
    });
    if (next.problem) {
      state.picks = [];
      return reply(next.problem);
    }
    const result = await cartEdit(
      state,
      mixed.edit,
      version,
      saved,
      call,
      priorVersion,
    );
    if (result) return edited(result);
  }
  const swap = swapRequest(command);
  if (!unclear(state)) {
    const wanted = listCommand(command);
    if (wanted && state.list) {
      if (outdated) return reply(outdated);
      const { picks } = await matching(state, call, wanted === "more");
      if (!picks.length)
        return reply(
          wanted === "more"
            ? "That’s everything: there are no more dishes that fit the same filters. Would you like to change one?"
            : "Nothing fits those filters right now. Would you like to change one?",
        );
      present(state, picks, version);
      return {
        ...reply(
          intro(
            picks.length,
            { ...state.filters, ...state.narrow },
            saved,
            wanted === "more" ? "more" : "again",
          ),
        ),
        picks,
      };
    }
    if (
      /^(swap|replace)\b/.test(command) &&
      !swap &&
      !mentionsRestriction(command)
    )
      return reply(
        "Which cart item should I swap, and should it be cheaper or less spicy?",
      );
    if (
      swap ||
      (!mentionsRestriction(command) &&
        !(/^make it \d+$/.test(command) && !version))
    ) {
      const result = await cartEdit(state, command, version, saved, call);
      if (result) return edited(result);
    }
    if (
      /^(?:what about |show me |make it )?(?:something )?(?:cheaper|less spicy|another (?:option|1)|keep everything else the same)\??$/.test(
        command,
      )
    ) {
      const first = state.picks[0];
      if (!first || state.pickVersion !== version)
        return reply("Which dish should I compare? Search for it first.");
      return relative(
        state,
        first,
        command.includes("cheaper")
          ? "cheaper"
          : command.includes("less spicy")
            ? "milder"
            : "",
        saved,
        version,
        call,
        reply,
      );
    }
  }
  const request = restrictionRequest(state, text, message, saved);
  if (request) {
    // Capture safety state even if planning subsequently times out. No model
    // or tool is needed to report an unresolved catalogue restriction.
    const { problem, conflict } = assess(state, request, blank, saved);
    if (conflict)
      return alternatives(state, problem, saved, version, call, reply, 3, true);
    if (problem) return reply(problem);
    const plan = typeof proposal === "function" ? await proposal() : proposal;
    return discover(
      state,
      request,
      { ...plan, action: "search_dishes" },
      saved,
      version,
      call,
      reply,
      shown,
      spot,
    );
  }
  const explicitPreview =
    /^(?:order (?:this|it|my cart)|checkout|check out|preview(?: my| the)? order|place (?:my |the )?order|confirm order)$/.test(
      command,
    );
  if (explicitPreview && !version)
    return reply("Your cart is empty. Which dish would you like to add?");
  const plan: Plan = explicitPreview
    ? { ...blank, action: "preview_order" }
    : /^(?:track|where is|status of|cancel)\b/.test(command)
      ? blank
      : /^(?:what's in|what is in|view|show|check) (?:my |the )?cart\??$/.test(
            command,
          )
        ? { ...blank, action: "view_cart" }
        : typeof proposal === "function"
          ? await proposal()
          : proposal;
  if (
    held(state) &&
    ["add_to_cart", "update_cart", "preview_order"].includes(plan.action)
  )
    return paused();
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
      .object({
        total: z.number(),
        extraRequired: z.boolean(),
        overBudget: z.boolean().optional(),
        reference: z
          .string()
          .regex(/^quote_[a-f0-9]{64}$/)
          .optional(),
        version: z.number().optional(),
      })
      .parse(
        await call("preview_order", { version, maxEta: state.filters.maxEta }),
      );
    return {
      ...reply(
        "Quote ₹" +
          quote.total +
          ". " +
          (quote.overBudget ? "Over your saved budget. " : "") +
          (quote.extraRequired ? "Two confirmations required. " : "") +
          "Nothing has been placed.",
      ),
      ...(explicitPreview && quote.reference && quote.version === version
        ? { quote: { version, reference: quote.reference } }
        : {}),
    };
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
        p.budget ? "₹" + p.budget + " saved budget" : "No saved budget",
        p.exclusions?.length
          ? "Excluded " + p.exclusions.join(", ")
          : p.exclusions === null
            ? "Allergy history unknown"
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
  if (plan.action === "compare" && state.picks.length > 1) {
    if (state.pickVersion !== version)
      return reply(
        "That list is out of date. Say “show the list again” for a fresh one.",
      );
    const asked = ordinals.flatMap((word, i) =>
      new RegExp("\\b" + word + "\\b").test(text) && state.picks[i]
        ? [state.picks[i]]
        : [],
    );
    return {
      ...reply(compared(asked.length > 1 ? asked : state.picks)),
      picks: state.picks,
    };
  }
  return discover(
    state,
    message,
    plan,
    saved,
    version,
    call,
    reply,
    shown,
    spot,
  );
}
const ordinals = ["first", "second", "third"];
/** The current list again, with one tighter limit taken from a shown dish. */
async function relative(
  state: Memory,
  dish: PickCard,
  change: Change,
  saved: Preferences,
  version: number,
  call: Call,
  reply: (text: string) => Answer,
): Promise<Answer> {
  const { spice_level: spice } = dish;
  const next = { ...state.filters, ...state.narrow };
  if (change === "cheaper")
    next.maxPrice = Math.min(next.maxPrice ?? Infinity, dish.price - 1);
  if (change === "milder") {
    if (spice === undefined || spice <= (next.minSpice ?? 0))
      return reply("No milder option fits the current spice limit.");
    next.maxSpice = Math.min(next.maxSpice ?? 5, spice - 1);
  }
  if (change === "spicier") {
    if (spice === undefined || spice >= (next.maxSpice ?? 5))
      return reply("No spicier option fits the current spice limit.");
    next.minSpice = Math.max(next.minSpice ?? 0, spice + 1);
  }
  const { maxPrice, maxSpice, minSpice } = next;
  const narrow = { ...state.narrow, maxPrice, maxSpice, minSpice };
  const { picks } =
    maxPrice === 0 ? { picks: [] } : await matching({ ...state, narrow }, call);
  if (!picks.length)
    return reply(
      "No other matching choice found. Try another dish with the same restrictions.",
    );
  state.narrow = narrow;
  present(state, picks, version);
  return { ...reply(intro(picks.length, next, saved, change)), picks };
}

async function discover(
  state: Memory,
  message: string,
  plan: Plan,
  saved: Preferences,
  version: number,
  call: Call,
  reply: (text: string) => Answer,
  shown: PickCard[],
  spot: Spot,
): Promise<Answer> {
  const text = numeric(message);
  const before = { ...state.filters };
  const { narrow } = state;
  const { problem, conflict } = assess(state, message, plan, saved);
  const { filters } = state;
  if (conflict)
    return alternatives(state, problem, saved, version, call, reply, 3, true);
  if (problem) return reply(problem);
  // Without a dish, cuisine or place of the user's own, the model's reading counts.
  const open = (["q", "cuisine", "restaurant"] as const).every(
    (k) => filters[k] === before[k],
  );
  if (open && plan.change) {
    // The user's own word wins over the model's.
    const place = ordinals.findIndex((word) =>
      new RegExp("\\b" + word + "\\b").test(text),
    );
    const dish =
      shown[place < 0 ? ordinals.indexOf(plan.like || "first") : place];
    if (!dish)
      return reply("Which dish should I compare? Search for it first.");
    state.narrow = narrow;
    const answer = await relative(
      state,
      dish,
      plan.change,
      saved,
      version,
      call,
      reply,
    );
    if (!answer.picks) state.picks = shown;
    return answer;
  }
  const without = open && plan.other ? (state.list?.shown ?? []) : [];
  if (without.length) delete filters.q;
  if (
    plan.action === "clarify" &&
    !filters.q &&
    !filters.restaurant &&
    !filters.cuisine &&
    !state.history.length
  )
    return reply("What dish, cuisine or flavour would you like?");
  const { city, restaurant, cuisine } = filters;
  const menu = text.match(/\br\d{3}\b/)?.[0].toUpperCase() ?? state.menu;
  let restaurantId = menu;
  if (!menu && (restaurant || plan.action === "search_restaurants")) {
    const list = venues.parse(
      await call("search_restaurants", {
        name: restaurant,
        minRestaurantRating: filters.minRestaurantRating,
        city,
        cuisine,
        limit: 5,
      }),
    );
    if (!list.total)
      return alternatives(
        state,
        "No open restaurant matches that name or cuisine.",
        saved,
        version,
        call,
        reply,
        2,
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
  // A mood has no dish name. The model may suggest some, and only one that the
  // catalogue has under every current filter becomes the search.
  let probes = 0;
  if (open && !restaurantId && (!filters.q || !mentionsRestriction(text)))
    for (const idea of (plan.ideas ?? "").split(",").slice(0, 2)) {
      const [q] = spot(idea);
      if (!q) continue;
      probes++;
      const { items } = results.parse(
        await call("search_dishes", { ...filters, q, limit: 1 }),
      );
      if (!items.some((p) => p.restaurant.available)) continue;
      filters.q = q;
      break;
    }
  const { picks } = await matching(state, call, false, {
    without,
    tries: 4 - probes,
  });
  if (!picks.length && without.length) {
    state.picks = shown;
    return reply(
      "There is nothing else that fits the same filters. Would you like to change one?",
    );
  }
  if (!picks.length)
    return alternatives(
      state,
      "No open restaurant " +
        // Say which dish is missing. It is always the user's own wording.
        (/^[a-z][a-z '-]{0,60}$/.test(filters.q ?? "")
          ? "has “" + filters.q + "” that "
          : "") +
        "matches all filters" +
        (filters.maxEta
          ? " including the " + filters.maxEta + " minute ETA limit"
          : "") +
        (filters.maxTotal ? " within ₹" + filters.maxTotal : "") +
        ".",
      saved,
      version,
      call,
      reply,
      probes ? 0 : restaurantId && !menu ? 1 : 2,
    );
  present(state, picks, version);
  return { ...reply(intro(picks.length, filters, saved)), picks };
}
// Real choices for a request that cannot be met. Only the dish, cuisine and venue
// wording is dropped. Diet, allergens, city, prices, ETA, spice and ratings stay.
async function alternatives(
  state: Memory,
  reason: string,
  saved: Preferences,
  version: number,
  call: Call,
  reply: (text: string) => Answer,
  budget: number,
  conflict = false,
): Promise<Answer> {
  const { q, cuisine, restaurant, ...limits } = state.filters;
  const kind = q?.split(" ").at(-1);
  const attempts: Filters[] = [];
  if (conflict) {
    if (cuisine) attempts.push({ ...limits, cuisine });
  } else if (q && (cuisine || restaurant || state.menu))
    attempts.push({ ...limits, q });
  else if (q && kind !== q) attempts.push({ ...limits, q: kind });
  attempts.push(limits);
  const excluded = new Set<string>([
    ...(saved.exclusions ?? []),
    ...(limits.excludeAllergens ?? []),
  ]);
  for (const filters of budget ? attempts.slice(-budget) : []) {
    let data;
    try {
      data = results.parse(
        await call("search_dishes", { ...filters, limit: 3 }),
      );
    } catch {
      // The refusal still stands when the extra search is unavailable.
      return reply(reason + " I could not check for alternatives this time.");
    }
    const picks = data.items.filter(
      (p) =>
        p.restaurant.available &&
        p.restaurant.city === limits.city &&
        !p.allergens.some((a) => excluded.has(a)),
    );
    if (!picks.length) continue;
    // Follow-ups such as "something cheaper" now compare with these choices.
    state.filters = filters;
    delete state.menu;
    present(state, picks, version);
    return {
      ...reply(
        reason +
          " These alternatives keep all your restrictions" +
          limitsOf(filters, saved) +
          ".",
      ),
      picks,
    };
  }
  return reply(
    reason +
      " Nothing else fits your restrictions either, and I did not relax any. Which limit would you like to change?",
  );
}
