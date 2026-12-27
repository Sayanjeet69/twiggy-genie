import { cart, cartEdit, swapRequest, venues, results } from "./cart.js";
import { held, limitsFor, unclear, type Safety } from "../commerce/safety.js";
import { z } from "zod";
import {
  avoidQuestion,
  unverified,
  type ChatEvent,
  type Guess,
  type Move,
  type PickCard,
} from "../../shared/genie.js";
import type { Preferences } from "../commerce/input.js";
import {
  listCommand,
  matching,
  present,
  sameDish,
  varied,
  type Listing,
} from "./list.js";
import { isSmallTalk } from "./phrases.js";
import { deliveryCity } from "../mcp/policy.js";
import {
  cityIn,
  correction,
  injection,
  mentionsRestriction,
  numeric,
  refine,
  switchQuestion,
  withoutEggDish,
  type DietQuestion,
  type LimitQuestion,
  type Filters,
} from "./policy.js";
import type { Plan } from "./provider.js";
import { isSide, related } from "./related.js";
import { suits } from "../catalogue/context.js";
import type { Gap, Leaders } from "../catalogue/service.js";
import type { Weather } from "../catalogue/weather.js";
import type { WeatherRequest } from "./weather.js";
import { foodRequest, grounded, settles, type Request } from "./request.js";
import {
  adding,
  aspectOf,
  cancelling,
  comparison,
  delegated,
  leavesChoice,
  nothingAsked,
  orderIntent,
  sweet,
  tracking,
  unknownDish,
  usual,
  type Ordering,
} from "./intent.js";
import {
  absence,
  arrival,
  chosen,
  compared,
  intro,
  limitsOf,
  measure,
  standout,
} from "./words.js";

export type Memory = {
  filters: Filters;
  picks: PickCard[];
  history: string[];
  order?: string;
  menu?: string;
  /** Which cuisine sells each catalogue dish. */
  cuisines?: Record<string, string>;
  /** Reads why nothing in the city matched these filters. */
  gap?: (filters: Filters) => Promise<Gap | undefined>;
  /** Reads the best of everything that these filters allow. */
  leaders?: (filters: Filters) => Promise<Leaders | undefined>;
  /** The size that the latest message asks for, such as "(large)". */
  size?: string;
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
  /** An order waits for one missing detail, such as the city or a dish. */
  pending?: boolean;
  /** The dish or place of an order that nothing matched, in case a limit changes. */
  wanted?: Pick<Filters, "q" | "cuisine" | "restaurant">;
  /** The dish or cuisine in `filters` had no match, so only it is worth forgetting. */
  missed?: boolean;
  /** Nothing related fitted, so Genie offered to look at every other dish. */
  widen?: boolean;
  /** Another city that this message named, which only a tap can choose. */
  move?: Move;
  /** The user is at the review, so a changed cart gets a fresh one. */
  checkout?: boolean;
  /** The estimate in the latest review. */
  eta?: PickCard["eta"];
  /** The cart after an edit in this turn. */
  edited?: { version: number; empty: boolean };
  /** This message is about the weather: what the user said, and the live reading. */
  sky?: { mood: WeatherRequest["mood"]; now?: Weather };
  /** The latest message with a misheard word replaced, to offer to the user. */
  misheard?: Guess;
  /** The latest message asks for food, whatever else it says. */
  asks?: boolean;
  /** A request that waits for the answer about an ingredient. */
  asked?: { guess?: Guess; named: string[]; order: boolean; clear: boolean };
  /** This user's orders on their way, read only when they ask about one. */
  active?: { id: string; total: number; dishes: string }[];
};
/** The server refused a command and changed nothing. */
export class Refused extends Error {}
/** Whether the message needs the list of active orders. */
export const aboutOrders = (message: string) => {
  const text = numeric(message).trim();
  return tracking.test(text) || cancelling.test(text);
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
/**
 * The latest clear request about heat replaces the earlier one. "Less spicy" ends
 * "something spicy", and "spicier" ends "mild". No other limit changes.
 */
function latestSpice(filters: Filters, message: string): Filters {
  const text = numeric(message);
  if (/\b(?:not|no|don't|isn't|never|nothing)\b[^,.]*\bspic/.test(text))
    return filters;
  const { minSpice, maxSpice, ...rest } = filters;
  if (minSpice && /\b(?:less spicy|less heat|milder)\b/.test(text))
    return { ...rest, maxSpice };
  if (maxSpice !== undefined && /\b(?:spicier|more spicy|hotter)\b/.test(text))
    return { ...rest, minSpice };
  return filters;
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
    return { ...state, filters: latestSpice(state.filters, message) };
  // "Which has the best rating?" compares. It is not a new rating limit.
  if (comparison(message)) return state;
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
  state = { ...state, filters: latestSpice(state.filters, message) };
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
  // Naming a city never moves a user who already has one. See `switchCity`.
  const home = deliveryCity(saved);
  const city =
    home && cityIn(request) !== home ? state.filters.city : filters.city;
  const {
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
  const {
    filters,
    problem,
    conflict,
    move,
    question,
    unresolved,
    limitQuestions,
    amount,
  } = refine(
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
    move,
    question,
    unresolved,
    limitQuestions,
    picks: [],
    narrow: undefined,
  });
  return { problem, conflict, amount };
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
  cuisines: Record<string, string> = {},
): Promise<Answer> {
  state.named = named;
  state.cuisines = cuisines;
  state.size = named.length ? sizeIn(message) : undefined;
  delete state.move;
  const { asked, misheard: guess } = state;
  delete state.asked;
  const start = { ...state.filters };
  // The list as it was before this message changed anything.
  const shown = state.pickVersion === priorVersion ? state.picks : [];
  const text = numeric(message)
    .trim()
    .replace(/[.!]$/, "")
    .replace(/\b(first|second|third) 1\b/, "$1");
  function reply(text: string): Answer {
    const { city, diet, excludeAllergens, maxTotal, maxPrice, maxEta } =
      state.filters;
    // The rest of the message is kept until the user answers this question.
    const waits =
      state.asks && state.unresolved?.some((t) => text === avoidQuestion(t));
    if (waits)
      state.asked = {
        guess,
        named,
        order:
          orderIntent(message) === "yes" ||
          !!foodRequest(message, named, waiting),
        clear: named.length > 0 || grounded(message),
      };
    return {
      type: "answer",
      text,
      ...(waits ? { resume: true } : {}),
      ...(state.move && text === switchQuestion(state.move)
        ? { move: state.move }
        : {}),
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
  // An edit ends the earlier review. The user was about to order, so show a new one.
  const edited = async (
    result: Exclude<Awaited<ReturnType<typeof cartEdit>>, undefined>,
  ): Promise<Answer> => {
    // Nothing was changed, so the same cart comes back for a decision.
    if (typeof result === "object" && result.unchanged)
      return review(state, version, reply(result.text), call, true);
    const answer =
      typeof result === "string"
        ? reply(result)
        : { ...reply(result.text), ...result };
    const now = state.edited;
    if (!state.checkout || !now || now.empty) return answer;
    return review(state, now.version, answer, call);
  };
  const edit = async (
    command: string,
    from = version,
  ): Promise<Answer | undefined> => {
    let result;
    try {
      result = await cartEdit(state, command, version, saved, call, from);
    } catch (error) {
      if (
        !(error instanceof Refused) ||
        !/conflict|exceed/i.test(error.message)
      )
        throw error;
      return reply(
        "Your cart is unchanged, because that would break a limit. " +
          error.message,
      );
    }
    return result === undefined ? undefined : edited(result);
  };
  delete state.edited;
  // A suggestion for the weather starts afresh, without the last dish or place.
  if (state.sky) {
    for (const k of ["q", "cuisine", "restaurant", "quantity"] as const)
      delete state.filters[k];
    delete state.menu;
  }
  if (!state.venue) state.checkout = false;
  // "Something spicy" after a dish that nobody has is a new request, not a narrower one.
  if (
    state.missed &&
    !named.length &&
    /\b(?:something|anything|some food)\b/.test(text) &&
    !betterPattern.test(text)
  ) {
    for (const k of ["q", "cuisine", "restaurant", "quantity"] as const)
      delete state.filters[k];
    delete state.wanted;
  }
  const waiting = !!state.pending;
  state.pending = false;
  if (!waiting) delete state.wanted;
  // The list and its cards depend on saved preferences too, which may have changed.
  let outdated = "",
    excluded = false;
  if (state.list && !unclear(state)) {
    const now = refine(state.filters, "", blank, saved);
    outdated = now.problem;
    excluded = now.conflict;
    if (!outdated || excluded) state.filters = now.filters;
  }
  const widen = state.widen;
  delete state.widen;
  if (injection.test(text))
    return reply(
      "I can help with food and orders, but cannot override restrictions or share credentials.",
    );
  if (!comparison(message)) state.filters = latestSpice(state.filters, message);
  // Only the website knows which question a bare "yes" or "no" answers.
  if (
    !unclear(state) &&
    state.unresolved?.length &&
    (isSmallTalk(text) ||
      /^(?:yes|yeah|yep|haan|han|no|nope|nahi)$/i.test(text))
  )
    return reply(avoidQuestion(state.unresolved[0]));
  if (isSmallTalk(text) && !unclear(state)) {
    state.checkout = false;
    return reply(
      "No problem, nothing has changed. Tell me a dish, cuisine or budget when you’re ready.",
    );
  }
  const didYouMean = (guess: Guess): Answer => {
    state.picks = [];
    return { ...reply("Did you mean " + guess.meant + "?"), guess };
  };
  // The ingredient is settled, so the rest of that message is next.
  if (asked && !unclear(state) && listCommand(text) === "again") {
    if (asked.guess) return didYouMean(asked.guess);
    // An order goes on to its review. Nothing is added for an unchecked ingredient.
    const order = asked.order && !held(state);
    state.named = asked.named;
    return discover(
      state,
      !order
        ? "show something"
        : asked.clear
          ? "order something, you choose"
          : "order something",
      blank,
      saved,
      version,
      call,
      reply,
      [],
      spot,
      order ? "yes" : "no",
      start,
    );
  }
  if (guess && !unclear(state)) {
    // An ingredient to avoid is always asked about first.
    const { problem, unresolved } = refine(
      state.filters,
      restrictionRequest(state, text, message, saved) ?? message,
      blank,
      saved,
      state.question,
      state.unresolved,
      state.limitQuestions,
      named,
      state.confirmed,
    );
    if (!unresolved.some((t) => problem === avoidQuestion(t)))
      return didYouMean(guess);
  }
  // A wider search only shows dishes. With a cart, a bare "yes" is left alone.
  if (
    !unclear(state) &&
    (/^(?:(?:yes|yeah|ok|okay|sure|haan|please),? )*(?:please )?(?:widen|broaden|expand) (?:the |my )?search(?: please)?$/.test(
      text,
    ) ||
      (widen &&
        !state.venue &&
        /^(?:yes|yeah|yep|sure|ok|okay|haan|han)(?:,? please)?$/.test(text)))
  ) {
    for (const k of ["q", "cuisine", "restaurant"] as const)
      delete state.filters[k];
    delete state.menu;
    state.narrow = undefined;
    // Wider still means a meal, so a side dish is no answer.
    const { picks } = await matching(state, call, false, {
      keep: (p) => !isSide(p.name),
    });
    if (!picks.length)
      return reply(
        "Nothing fits your limits right now. Which limit would you like to change?",
      );
    present(state, picks, version);
    return {
      ...reply(intro(picks.length, state.filters, saved, "wider")),
      picks,
    };
  }
  // Talk about approving is not an approval. Only the review itself takes one.
  if (state.venue && !unclear(state) && aboutApproval.test(text)) {
    if (/^(?:please )?(?:do|never)/.test(text)) state.checkout = false;
    return reply(
      "Nothing has been placed, and your cart is unchanged. Only your own “Yes” to the review on screen approves an order. Say “order this” for a new review.",
    );
  }
  const wish = orderIntent(message);
  // "Chicken biryani for two" is a request as well. Only words that the code can read
  // completely count, and never while an exclusion is open.
  const food =
    // A wish for the weather browses. Only a clear order verb goes further.
    wish === "yes" || wish === "no" || state.sky || held(state)
      ? undefined
      : foodRequest(message, named, waiting);
  // With dishes on screen, "something mild" may only narrow them.
  const direct =
    food &&
    (food.vague ||
      !(food.loose && !waiting && state.list && state.picks.length))
      ? food
      : undefined;
  // The answer to a question about an order continues that order.
  const ordering: Ordering =
    direct ||
    (waiting &&
      wish !== "no" &&
      (delegated.test(text) || settles(message, named)) &&
      !/\?\s*$/.test(message))
      ? "yes"
      : wish;
  // "For six" belongs to the list on screen or to an order that still waits for a
  // detail. Once it is in the cart or ordered, the next request starts at one.
  if (ordering === "yes" && !waiting && (state.venue || !shown.length))
    delete state.filters.quantity;
  // An unverified exclusion allows looking around, but no dish can be ordered.
  const paused = () => {
    const [term] = state.unresolved ?? [];
    return reply(
      term
        ? "Adding dishes and checkout are paused. " + avoidQuestion(term)
        : unverified(state.confirmed ?? []),
    );
  };
  const choice =
    unclear(state) || named.length || state.sky
      ? undefined
      : leavesChoice(text);
  if (choice && (state.picks.length || !waiting)) {
    if (held(state)) return paused();
    const { quantity } = choice;
    if (!state.picks.length) {
      state.pending = true;
      if (quantity) state.filters.quantity = quantity;
      return reply(
        "What do you feel like? Name a dish, a cuisine or a taste, such as something spicy.",
      );
    }
    if (outdated) return reply(outdated);
    if (state.pickVersion !== version) return reply(outOfDate);
    const { maxTotal = Infinity } = { ...state.filters, ...state.narrow };
    // The list is in the order of the usual ranking, so the first that fits is best.
    const picks = state.picks
      .map((p) => {
        const count = quantity ?? p.quantity;
        return { ...p, quantity: count, total: p.price * count };
      })
      .filter((p) => p.total <= maxTotal);
    if (!picks.length)
      return reply(
        `None of these fits ₹${maxTotal} for ${quantity}. Your cart is unchanged. Would you like fewer, or another dish?`,
      );
    if (quantity) state.filters.quantity = quantity;
    const [pick] = picks;
    const why =
      (await reasonFor(state, pick)) || "it is the best match on this list";
    return prepare(
      state,
      picks,
      chosen(pick, state.filters, why),
      adding.test(text),
      version,
      call,
      reply,
    );
  }
  if (direct?.vague && !state.sky && !delegated.test(text)) {
    state.pending = true;
    return reply(
      "What would you like to order? Name a dish or a cuisine, or say “you choose”.",
    );
  }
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
      ordering === "yes" ||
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
    const answer = await edit(mixed.edit, priorVersion);
    if (answer) return answer;
  }
  if (!unclear(state) && comparison(message)) {
    if (!state.picks.length)
      return reply("Which dishes should I compare? Search for them first.");
    if (state.pickVersion !== version) return reply(outOfDate);
    const aspect = aspectOf(message);
    const two = mentioned(state.picks, text);
    return {
      ...reply(
        compared(
          two.length > 1 ? two : state.picks,
          aspect ? [aspect] : ["price", "mild", "eta", "rating"],
        ) || "The catalogue does not have that fact for these dishes.",
      ),
      picks: state.picks,
    };
  }
  // At the review, "something cheaper" means the dish in the cart.
  const better =
    state.checkout && state.focus === "cart" && !unclear(state)
      ? betterPattern.exec(command)?.[1]
      : undefined;
  if (better) {
    const reason = better === "cheaper" ? "cheaper" : "milder";
    const result = await cartEdit(
      state,
      "swap it for something " + reason,
      version,
      saved,
      call,
      version,
      true,
    );
    if (typeof result !== "object" || !result.missing)
      return edited(result ?? "Which cart item should I change?");
    // The cart's own restaurant has just been read.
    const answer = await relative(
      Object.assign(state, { venue: undefined }),
      result.missing,
      reason,
      saved,
      version,
      call,
      reply,
      1,
    );
    const both = {
      ...answer,
      text: result.text + " Your cart is unchanged. " + answer.text,
    };
    return answer.picks ? both : review(state, version, both, call, true);
  }
  if (state.focus === "cart" && !unclear(state) && soonerPattern.test(command))
    return sooner(state, saved, version, call, reply);
  // A dish that is already on screen: "order the second one", "add the cheapest".
  // With a cart, "order this" is always its review and never one more portion.
  const reviewing = !!state.venue && /^order (?:this|it)$/.test(command);
  if (ordering === "yes" && !unclear(state) && !named.length && !reviewing) {
    const hits = mentioned(state.picks, text);
    // "The cheapest one" chooses. "Something cheaper" asks to see more.
    const aspect =
      betterPattern.test(command) || soonerPattern.test(command)
        ? undefined
        : aspectOf(message);
    const pointing =
      /\b(?:that|this|it)(?: 1)?$|\b(?:that|this) (?:1|dish)\b/.test(command);
    const target =
      hits[0] ??
      (aspect && state.picks.length
        ? [...state.picks].sort(
            (a, b) => measure(a, aspect) - measure(b, aspect),
          )[0]
        : pointing && state.picks.length === 1
          ? state.picks[0]
          : undefined);
    if (target && !mentionsRestriction(text)) {
      state.checkout = true;
      const answer = await edit("add " + target.id.toLowerCase());
      if (answer) return answer;
    }
    if (
      pointing &&
      !target &&
      !delegated.test(text) &&
      state.picks.length &&
      !state.venue
    ) {
      state.pending = true;
      return reply(
        "Which one should I order: " +
          listed(
            state.picks.map((p) => p.name + " from " + p.restaurant.name),
          ) +
          "?",
      );
    }
  }
  const swap = swapRequest(command);
  if (!unclear(state)) {
    const wanted =
      listCommand(command) ??
      (state.checkout && otherPattern.test(command) ? "more" : undefined);
    if (wanted && state.list) {
      if (outdated && excluded)
        return alternatives(
          state,
          outdated,
          saved,
          version,
          call,
          reply,
          3,
          true,
        );
      if (outdated) return reply(outdated);
      if (wanted === "other") return others(state, saved, version, call, reply);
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
        !(/^make it \d+$/.test(command) && !version) &&
        // "Add a rava upma" is looked up, not matched with the shown dishes.
        !(ordering === "yes" && named.length))
    ) {
      const answer = await edit(command);
      if (answer) return answer;
    }
    if (
      /^(?:what about |show me |make it )?(?:something )?(?:cheaper|less spicy|keep everything else the same)\??$/.test(
        command,
      )
    ) {
      // "Less spicy" may have just replaced a limit, which moved the version.
      const [first] = shown;
      if (!first)
        return reply("Which dish should I compare? Search for it first.");
      state.pending = waiting;
      const answer = await relative(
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
        state.venue ? 3 : 4,
      );
      return answer.picks || !state.venue
        ? answer
        : review(state, version, answer, call, true);
    }
  }
  const request = restrictionRequest(state, text, message, saved);
  if (request) {
    // Capture safety state even if planning subsequently times out. No model
    // or tool is needed to report an unresolved catalogue restriction.
    const { problem, conflict } = assess(state, request, blank, saved);
    if (
      state.checkout &&
      ordering !== "yes" &&
      !named.length &&
      !looking.test(text) &&
      (conflict || !problem)
    )
      return recheck(state, problem, saved, version, call, reply);
    if (conflict)
      return alternatives(state, problem, saved, version, call, reply, 3, true);
    if (problem) {
      state.pending = ordering === "yes";
      return reply(problem);
    }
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
      ordering,
      start,
      direct,
      waiting,
    );
  }
  const explicitPreview =
    /^(?:order (?:this|it|my cart)|checkout|check out|preview(?: my| the)? order|place (?:my |the )?order|confirm order)$/.test(
      command,
    );
  if (explicitPreview && !version)
    return reply("Your cart is empty. Which dish would you like to add?");
  const cancel =
    /^(?:please )?cancel (?:my |the )?(?:order )?[a-f0-9-]{36}$/.test(text);
  const id = z.uuid().safeParse(text.match(/\b[a-f0-9-]{36}\b/)?.[0]);
  const { active } = state;
  const follow = async (orderId: string, cancel = false, note = "") => {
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
          data.total +
          (note &&
            (data.status === "PLACED"
              ? ". It can still be cancelled. " + note
              : ". It can no longer be cancelled, because that needs the status PLACED.")),
      ),
      orderId: data.id,
    };
  };
  // Asking about cancellation cancels nothing.
  if (cancelling.test(text) && !/^(?:please )?cancel\b/.test(text)) {
    const how =
      "To cancel explicitly, type “cancel order” followed by the full order ID.";
    return active?.length === 1
      ? follow(active[0].id, false, how)
      : reply(
          "An order can be cancelled only while its status is PLACED. Nothing has been cancelled. " +
            how,
        );
  }
  if (tracking.test(text) && !id.success && active) {
    if (active.length === 1) return follow(active[0].id);
    if (active.length)
      return reply(
        "Which order should I track: " +
          active
            .map((o) => o.dishes + " for ₹" + o.total + " (" + o.id + ")")
            .join(", or ") +
          "?",
      );
    if (!state.order)
      return reply(
        "You have no active order right now. To see an earlier one, say “track” with its order ID.",
      );
  }
  const newOrder =
    ordering === "yes" &&
    !explicitPreview &&
    (named.length > 0 ||
      !/\b(?:checkout|place (?:my |the )?order|confirm order|preview order)\b/.test(
        text,
      ));
  const planned: Plan = explicitPreview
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
  // The words decide that this is an order. The model only helps to read it.
  const plan = newOrder
    ? { ...planned, action: "search_dishes" as const }
    : planned;
  if (
    held(state) &&
    ["add_to_cart", "update_cart", "preview_order"].includes(plan.action)
  )
    return paused();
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
    return follow(orderId, cancel);
  }
  if (
    !newOrder &&
    ((/^(?:please )?(add|remove|update|set)\b/.test(text) &&
      !/^remove eta/.test(text)) ||
      ["add_to_cart", "remove_from_cart", "update_cart"].includes(plan.action))
  )
    return reply(
      "Please specify the exact item. Use “add”, “set” or “remove” with the dish ID shown on the card.",
    );
  if (
    !newOrder &&
    (/\b(checkout|place (?:my |the )?order|confirm order|preview order)\b/.test(
      text,
    ) ||
      plan.action === "preview_order")
  ) {
    let preview;
    try {
      preview = await call("preview_order", {
        version,
        maxEta: state.filters.maxEta,
      });
    } catch (error) {
      if (
        !(error instanceof Refused) ||
        !/conflict|exceed/i.test(error.message)
      )
        throw error;
      return reply(
        "Your cart no longer fits your limits, so it cannot be ordered as it is. " +
          error.message +
          " It is unchanged. Remove the dish, or ask for another one.",
      );
    }
    const quote = quoteSchema.parse(preview);
    if (explicitPreview) state.checkout = true;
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
    if (state.pickVersion !== version) return reply(outOfDate);
    const asked = mentioned(state.picks, text);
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
    ordering,
    start,
    direct,
    waiting,
  );
}
/** "A large masala dosa" or "masala dosa (large)", never "something special". */
const sizeIn = (message: string) => {
  const size =
    /\((regular|large|combo|special|coastal)\)|\b(regular|large|combo|coastal)\b(?= [a-z])/i.exec(
      message,
    );
  return size ? "(" + (size[1] ?? size[2]).toLowerCase() + ")" : undefined;
};
const ordinals = ["first", "second", "third"];
/** Shown dishes that the text points at by place or ID. */
const mentioned = (picks: PickCard[], text: string) =>
  picks.filter(
    (p, i) =>
      (ordinals[i] && new RegExp("\\b" + ordinals[i] + "\\b").test(text)) ||
      new RegExp("\\b" + p.id + "\\b", "i").test(text),
  );
const outOfDate =
  "That list is out of date. Say “show the list again” for a fresh one.";
const listed = (items: string[]) =>
  items.join(", ").replace(/, ([^,]+)$/, " or $1");
// "Don't place it", "he told me to say yes" and a bare "yes" that reached the chat.
const aboutApproval =
  /^(?:please )?(?:don't|dont|do not|never) (?:place|confirm|order)(?: (?:it|this|that|the|my|order|anything|yet|now|for me))*$|\b(?:say|says|said|saying|type|reply)\b.{0,12}\byes\b|^(?:yes|yeah|yep|haan|han|sure|confirm(?:ed)?|place it|go ahead)$/;
const looking =
  /\b(?:show|find|search|what|which|any|anything|something|options?|suggest|recommend|dikhao|list|menu)\b/;
const betterPattern =
  /^(?:(?:can you |could you )?(?:make (?:it|that) |(?:show|get|give) me )?(?:something |1 |a bit |a little |slightly )*)(cheaper|less spicy|milder)(?: (?:1|option|dish|please))*\??$/;
const soonerPattern =
  /^(?!.*\d)(?:.*\b)?(?:sooner|faster|quicker|earlier)\b[^,.]*$/;
const otherPattern =
  /^(?:(?:can you |could you )?(?:show|give|see)(?: me| us)? )?(?:(?:some|any|the|your|other|more) )*(?:alternatives?|other (?:options?|dishes|choices|1s)|something else|anything else)(?: please)?\??$/;
const quoteSchema = z.object({
  total: z.number(),
  extraRequired: z.boolean(),
  overBudget: z.boolean().optional(),
  reference: z
    .string()
    .regex(/^quote_[a-f0-9]{64}$/)
    .optional(),
  version: z.number().optional(),
  restaurant: z.object({ name: z.string() }).optional(),
  items: z
    .array(z.object({ name: z.string(), quantity: z.number() }))
    .optional(),
  eta: z
    .object({ kind: z.string(), minutes: z.number().nullable() })
    .optional(),
});
/**
 * Ends a turn at the review of the stored cart. It asks for approval and cannot give
 * one: the quote is read-only and only the browser can exchange it for a checkout.
 */
async function review(
  state: Memory,
  version: number,
  answer: Answer,
  call: Call,
  /** This turn changed nothing. */
  same = false,
): Promise<Answer> {
  let quote;
  try {
    quote = quoteSchema.parse(
      await call("preview_order", { version, maxEta: state.filters.maxEta }),
    );
  } catch {
    // The cart change is already stored, so it must not be repeated.
    return {
      ...answer,
      text:
        answer.text +
        (same
          ? " I could not prepare the review"
          : " That is in your cart, but I could not prepare the review") +
        ", and nothing has been placed. Say “order this” to try again.",
    };
  }
  const { total, items, restaurant, eta, reference } = quote;
  Object.assign(state, { checkout: true, eta });
  const known = answer.text.includes("₹" + total);
  // The cart's own warning already says this.
  const warned = answer.text.includes("needs one extra approval");
  const text = [
    answer.text,
    known || !items
      ? ""
      : items.map((i) => i.quantity + " × " + i.name).join(", ") +
        (restaurant ? " from " + restaurant.name : "") +
        ": ₹" +
        total +
        " in total" +
        (eta?.minutes == null ? "" : ", " + arrival(eta)) +
        ".",
    quote.overBudget && !warned ? "This is over your saved budget." : "",
    quote.extraRequired && !warned ? "It needs two confirmations." : "",
    "Nothing has been placed yet. Shall I place this order?",
  ];
  return {
    ...answer,
    text: text.filter(Boolean).join(" "),
    ...(reference && quote.version === version
      ? { lead: answer.text, quote: { version, reference } }
      : {}),
  };
}
/** Adds the chosen dish and stops at the review, or asks when a cart is in the way. */
async function prepare(
  state: Memory,
  picks: PickCard[],
  lead: string,
  /** The user said "also" or "add", so the dish joins what is in the cart. */
  join: boolean,
  version: number,
  call: Call,
  reply: (text: string) => Answer,
): Promise<Answer> {
  const [pick] = picks;
  const { id, name, quantity, restaurant } = pick;
  const { venue } = state;
  if (venue && venue.id !== restaurant.id) {
    present(state, picks, version);
    const [from, to] = [venue.name, restaurant.name];
    return {
      ...reply(
        `Your cart is from ${from}, and ${name} is from ${to}. Switching replaces everything in your cart. Would you like to switch?`,
      ),
      picks,
      change: { dishId: id, name, quantity, version, from, to },
    };
  }
  if (venue && !join) {
    const { items } = cart.parse(await call("view_cart", {}));
    present(state, [pick], version);
    return {
      ...reply(
        "Your cart already has " +
          items.map((i) => i.quantity + " × " + i.name).join(", ") +
          ". Should I add " +
          quantity +
          " × " +
          name +
          " to it? Say “add it”, or remove what you no longer want.",
      ),
      picks: [pick],
    };
  }
  let view;
  try {
    view = cart.parse(
      await call("add_to_cart", { version, dishId: id, quantity }),
    );
  } catch (error) {
    if (!(error instanceof Refused) || !/conflict|exceed/i.test(error.message))
      throw error;
    return reply(
      "I did not add " +
        name +
        ", because it would break a limit. Your cart is unchanged. " +
        error.message,
    );
  }
  state.venue = {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
  };
  present(state, picks, view.version);
  state.focus = "cart";
  const line = view.items.find((i) => i.dishId === id);
  // The price is read again with the add. A change is shown, never approved unseen.
  const moved =
    line?.unitPrice === pick.price
      ? ""
      : " Its price is now ₹" + line?.unitPrice + ".";
  return review(state, view.version, { ...reply(lead + moved), picks }, call);
}
/** New limits during a review: the stored cart either still fits or is left alone. */
async function recheck(
  state: Memory,
  problem: string,
  saved: Preferences,
  version: number,
  call: Call,
  reply: (text: string) => Answer,
): Promise<Answer> {
  let fits = true;
  try {
    await call("preview_order", { version, maxEta: state.filters.maxEta });
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    fits = false;
  }
  const limits = limitsOf(state.filters, saved);
  if (fits)
    return review(
      state,
      version,
      reply("Noted" + limits + ". Your cart still fits."),
      call,
    );
  const reason =
    "Your cart no longer fits that, so I left it unchanged and it cannot be ordered as it is. Remove the dish, or switch to another restaurant.";
  if (problem)
    return alternatives(state, reason, saved, version, call, reply, 2, true);
  const { picks } = await matching(state, call, false, { tries: 2 });
  if (!picks.length)
    return reply(
      reason +
        " Nothing similar fits either. Which limit would you like to change?",
    );
  present(state, picks, version);
  return {
    ...reply(reason + " " + intro(picks.length, state.filters, saved)),
    picks,
  };
}
/** "Can it arrive sooner?" compares with the estimate of the reviewed dish. */
async function sooner(
  state: Memory,
  saved: Preferences,
  version: number,
  call: Call,
  reply: (text: string) => Answer,
): Promise<Answer> {
  const eta = state.checkout
    ? state.eta
    : state.pickVersion === version
      ? state.picks[0]?.eta
      : undefined;
  const minutes = eta?.minutes;
  if (!minutes)
    return reply("Which dish should I compare? Search for it first.");
  const narrow = { ...state.narrow, maxEta: minutes - 1 };
  const { picks } =
    minutes > 1
      ? await matching({ ...state, narrow }, call, false, { tries: 3 })
      : { picks: [] as PickCard[] };
  if (!picks.length) {
    const answer = reply(
      "That is already the quickest that fits, at " +
        arrival(eta) +
        ". Your cart is unchanged.",
    );
    return state.venue ? review(state, version, answer, call, true) : answer;
  }
  state.narrow = narrow;
  present(state, picks, version);
  return {
    ...reply(
      "These have a shorter estimate than your " +
        minutes +
        " minutes, and your cart is unchanged. " +
        intro(picks.length, { ...state.filters, ...narrow }, saved),
    ),
    picks,
  };
}
/** The current list again, with one tighter limit taken from a shown dish. */
async function relative(
  state: Memory,
  dish: Pick<PickCard, "price" | "spice_level">,
  change: Change,
  saved: Preferences,
  version: number,
  call: Call,
  reply: (text: string) => Answer,
  tries = 4,
): Promise<Answer> {
  const { spice_level: spice } = dish;
  const next = { ...state.filters, ...state.narrow };
  if (change === "cheaper")
    next.maxPrice = Math.min(next.maxPrice ?? Infinity, dish.price - 1);
  // An earlier "spicier" on this list ends with "milder". A stated limit has already
  // been replaced by the time a clear request arrives here.
  if (change === "milder") {
    next.minSpice = state.filters.minSpice;
    if (spice === undefined || spice <= (next.minSpice ?? 0))
      return reply("No milder option fits the current spice limit.");
    next.maxSpice = Math.min(next.maxSpice ?? 5, spice - 1);
  }
  if (change === "spicier") {
    next.maxSpice = state.filters.maxSpice;
    if (spice === undefined || spice >= (next.maxSpice ?? 5))
      return reply("No spicier option fits the current spice limit.");
    next.minSpice = Math.max(next.minSpice ?? 0, spice + 1);
  }
  const { maxPrice, maxSpice, minSpice } = next;
  const narrow = { ...state.narrow, maxPrice, maxSpice, minSpice };
  const { picks } =
    maxPrice === 0
      ? { picks: [] }
      : await matching({ ...state, narrow }, call, false, { tries });
  if (!picks.length)
    return reply(
      "No other matching choice found. Try another dish with the same restrictions.",
    );
  state.narrow = narrow;
  present(state, picks, version);
  return { ...reply(intro(picks.length, next, saved, change)), picks };
}

/**
 * "Something else": dishes that were not shown, of another kind. First under the same
 * filters, then without the dish that was turned down. Every limit stays.
 */
async function others(
  state: Memory,
  saved: Preferences,
  version: number,
  call: Call,
  reply: (text: string) => Answer,
): Promise<Answer> {
  const { shown, kinds } = state.list!;
  // At a review only the ordered dish was turned down, not the ones listed with it.
  const unwanted = state.checkout ? kinds.slice(0, 1) : kinds;
  const { q, cuisine, restaurant, ...limits } = {
    ...state.filters,
    ...state.narrow,
  };
  const find = (search: Partial<Filters>, wider: boolean, tries: number) =>
    matching(
      {
        ...state,
        ...(wider ? { menu: undefined, venue: undefined } : {}),
        list: undefined,
        narrow: undefined,
        filters: { ...limits, ...search },
      },
      call,
      false,
      {
        without: shown,
        tries,
        keep: (p) =>
          !unwanted.includes(sameDish(p.name)) &&
          (!!search.q || !isSide(p.name)),
      },
    );
  let { picks, calls } = await find(
    { q, cuisine, restaurant },
    false,
    cuisine || restaurant ? 2 : 1,
  );
  if (!picks.length && (q || cuisine || restaurant || state.menu)) {
    // The dish itself was turned down. What replaces it is only Genie's suggestion.
    const near = related(
      { ...limits, q, cuisine },
      state.cuisines ?? {},
      false,
    ).map((a) => a.filters);
    let used: Partial<Filters> = {};
    const searches: Partial<Filters>[] = [
      { q: near.find((f) => f.q)?.q },
      { cuisine: near.find((f) => !f.q)?.cuisine },
    ].filter((f) => f.q || f.cuisine);
    for (const search of [...searches, {}]) {
      const last = !search.q && !search.cuisine;
      const more = await find(search, true, last ? 4 - calls : 1);
      calls += more.calls;
      const fresh = more.picks.filter((p) => !picks.some((x) => x.id === p.id));
      if (!fresh.length) continue;
      used = picks.length ? {} : search;
      picks = varied([...picks, ...fresh], 9);
      // At a review the closest kind is enough. Otherwise look for three kinds.
      if (
        state.checkout ||
        new Set(picks.map((p) => sameDish(p.name))).size >= 3
      )
        break;
    }
    picks = picks.slice(0, 3);
    if (picks.length) {
      for (const k of ["q", "cuisine", "restaurant"] as const)
        delete state.filters[k];
      delete state.menu;
      state.narrow = { ...state.narrow, q: undefined, cuisine: used.cuisine };
    }
  }
  // A wide request sorts many sizes of a few dishes first. Other kitchens have more.
  if (!state.checkout && !q && !cuisine && !restaurant && !state.menu) {
    const left = new Map<string, number>();
    for (const [name, home] of Object.entries(state.cuisines ?? {}))
      if (!unwanted.includes(sameDish(name)))
        left.set(home, (left.get(home) ?? 0) + 1);
    for (const [home] of [...left].sort((a, b) => b[1] - a[1])) {
      const known = new Set(picks.map((p) => sameDish(p.name)));
      if (known.size >= 3 || calls >= 4) break;
      const more = await find({ cuisine: home }, true, 1);
      calls += more.calls;
      const fresh = more.picks.filter((p) => !picks.some((x) => x.id === p.id));
      picks = varied([...picks, ...fresh], 9);
    }
    picks = picks.slice(0, 3);
  }
  if (picks.length) {
    present(state, picks, version);
    state.list!.shown = [...new Set([...shown, ...state.list!.shown])];
    state.list!.kinds = [...new Set([...kinds, ...state.list!.kinds])];
    const all = { ...state.filters, ...state.narrow };
    return { ...reply(intro(picks.length, all, saved, "other")), picks };
  }
  return reply(
    "I found no other dishes that fit your limits. Would you like to change one?",
  );
}

const moods = {
  rain: "a rainy day",
  hot: "hot weather",
  cool: "cool weather",
};
/**
 * Dishes that suit the weather. The ordinary search runs first, so every limit, the
 * user's tastes and the usual ranking still decide. The weather only chooses among
 * what fits, and the reply claims nothing that the reading does not say.
 */
async function forWeather(
  state: Memory,
  { mood, now }: NonNullable<Memory["sky"]>,
  order: boolean,
  call: Call,
) {
  const { filters, venue, cuisines = {} } = state;
  const stated = mood === "live" ? undefined : mood;
  const condition = stated ?? now?.condition;
  // A reading that says something else than the user is not brought up.
  const weather = now?.condition === condition ? now : undefined;
  const fits = (name: string) => suits(name, condition);
  const size = order ? 1 : 3;
  // An order still needs its add and its review within the same four calls.
  let left = order ? 2 : 4;
  const picks: PickCard[] = [];
  const search = async (args: object, menu = false) => {
    left--;
    const { items } = results.parse(
      await call(menu ? "get_menu" : "search_dishes", { ...filters, ...args }),
    );
    return items.filter(
      (p) =>
        p.restaurant.available &&
        (!filters.city || p.restaurant.city === filters.city) &&
        (!filters.cuisine ||
          p.restaurant.cuisine?.toLowerCase() === filters.cuisine) &&
        // A side or a dessert is no meal, unless it is what the weather asks for.
        (order ? p.restaurant.cuisine !== "Desserts" : true) &&
        (fits(p.name) || !isSide(p.name)),
    );
  };
  // Three different dishes are more help than one dish three times.
  const spare: PickCard[] = [];
  const take = (found: PickCard[]) => {
    spare.push(...found);
    for (const p of found)
      if (
        picks.length < size &&
        !picks.some((q) => sameDish(q.name) === sameDish(p.name))
      )
        picks.push(p);
  };
  // The cart's own restaurant first, because an order comes from one kitchen.
  const home =
    venue && (!filters.city || filters.city === venue.city)
      ? await search(
          {
            city: undefined,
            cuisine: undefined,
            restaurantId: venue.id,
            limit: 20,
          },
          true,
        )
      : [];
  take(home.filter((p) => fits(p.name)));
  const all = picks.length < size ? await search({ limit: 20 }) : [];
  take(all.filter((p) => fits(p.name)));
  if (all.length) {
    // One name from each kitchen in turn, so that the choices differ.
    const kitchens = new Map<string, string[]>();
    for (const [name, cuisine] of Object.entries(cuisines))
      if (fits(name) && (!filters.cuisine || filters.cuisine === cuisine))
        kitchens.set(cuisine, [...(kitchens.get(cuisine) ?? []), name]);
    const names = [...kitchens.values()];
    const turns = names.flatMap((_, i) => names.map((n) => n[i]));
    for (const q of turns) {
      if (picks.length >= size || left <= 0) break;
      if (q && !picks.some((p) => sameDish(p.name) === q))
        take((await search({ q, limit: 5 })).filter((p) => fits(p.name)));
    }
  }
  const found = picks.length > 0;
  if (!found) take([...home, ...all]);
  // Fewer kinds than places: the same dish from another restaurant is still a choice.
  for (const p of spare)
    if (picks.length < size && !picks.some((q) => q.id === p.id)) picks.push(p);
  const kind = condition && condition !== "mild" ? moods[condition] : "";
  const is = weather
    ? `It’s ${weather.temperature}°C in ${weather.city} (${weather.label.toLowerCase()})`
    : "";
  const lead = kind
    ? found
      ? (is ? is + ", so I" : "I") +
        " looked for dishes that suit " +
        kind +
        "."
      : (is ? is + ". " : "") +
        "Nothing typical for " +
        kind +
        " fits your limits, so I went by the time of day and your tastes."
    : is
      ? is + ", so I went by the time of day and your tastes."
      : "I can’t check the live weather right now, so I went by the time of day and your tastes.";
  return { picks, lead, note: weather ? { weather } : {} };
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
  ordering: Ordering,
  /** The filters before this message. */
  start: Filters,
  direct?: Request,
  /** Genie had asked what to order. */
  waiting = false,
): Promise<Answer> {
  const text = numeric(message);
  // Only the user's own words make an order. The model's opinion never changes a cart.
  const order = ordering === "yes";
  const join = !direct && adding.test(message);
  // "Up to ₹400 then" goes back to the dish that nothing matched.
  const { wanted } = state;
  delete state.wanted;
  const before = { ...start };
  if (
    wanted &&
    !state.named?.length &&
    !delegated.test(text) &&
    !nothingAsked(message)
  ) {
    Object.assign(state.filters, wanted);
    Object.assign(before, wanted);
  }
  const { narrow } = state;
  const { problem, conflict, amount } = assess(state, message, plan, saved);
  const { filters } = state;
  const sought = ["q", "cuisine", "restaurant"] as const;
  // Another dish does not inherit the number of portions of the last one. The answer
  // to "what would you like to order?" still belongs to the number given before it.
  const portions = () => {
    if (
      !amount &&
      sought.some((k) => filters[k] && filters[k] !== before[k]) &&
      !(waiting && sought.every((k) => !before[k]))
    )
      delete filters.quantity;
  };
  portions();
  if (conflict)
    return alternatives(state, problem, saved, version, call, reply, 3, true);
  if (problem) {
    state.pending = order;
    // The answer, such as a city, does not repeat the dish. Keep only a new one.
    const { q, cuisine, restaurant } = filters;
    if (
      order &&
      (state.named?.length ||
        q !== before.q ||
        cuisine !== before.cuisine ||
        restaurant !== before.restaurant)
    )
      state.wanted = { q, cuisine, restaurant };
    return reply(problem);
  }
  const regular = order && usual.test(text);
  let why = "";
  if (order) {
    if (held(state)) return reply(unverified(state.confirmed ?? []));
    const names = (state.named ?? []).filter(
      (n, _, all) => !all.some((o) => o !== n && o.includes(n)),
    );
    if (
      names.length &&
      /\band (?:an? |some )?(?:desserts?|sweets?)\b/.test(text)
    )
      names.push("a dessert");
    if (names.length > 1) {
      state.pending = true;
      return reply(
        "I prepare one dish at a time. Which should I start with: " +
          listed(names) +
          "?",
      );
    }
    const unknown = regular
      ? undefined
      : direct
        ? direct.unknown
        : unknownDish(message, names);
    if (unknown && !filters.cuisine) filters.q = unknown;
    portions();
    // "I'll take my time" has an order's first words and nothing else of one.
    if (
      !state.sky &&
      !names.length &&
      !unknown &&
      !grounded(message) &&
      !delegated.test(text) &&
      !aspectOf(message) &&
      !regular &&
      (["q", "cuisine", "restaurant"] as const).every(
        (k) => !filters[k] || filters[k] === before[k],
      ) &&
      !(wanted?.q ?? wanted?.cuisine ?? wanted?.restaurant) &&
      (!nothingAsked(message) ||
        (!filters.q && !filters.cuisine && !filters.restaurant && !state.menu))
    ) {
      state.pending = true;
      return reply(
        "What would you like to order? Name a dish or a cuisine, or say “you choose”.",
      );
    }
  }
  if (
    state.sky &&
    !filters.q &&
    !filters.restaurant &&
    !/\br\d{3}\b/.test(text)
  ) {
    const { picks, lead, note } = await forWeather(
      state,
      state.sky,
      order,
      call,
    );
    if (!picks.length) {
      state.pending = order;
      return reply(
        "Nothing fits all your limits right now. Which limit would you like to change?",
      );
    }
    if (order)
      return {
        ...(await prepare(
          state,
          picks,
          lead + " " + chosen(picks[0], filters, "it is the best match"),
          join,
          version,
          call,
          reply,
        )),
        ...note,
      };
    present(state, picks, version);
    return {
      ...reply(lead + " " + intro(picks.length, filters, saved)),
      picks,
      ...note,
    };
  }
  if (regular) {
    delete filters.q;
    delete filters.cuisine;
    delete filters.restaurant;
    delete state.menu;
    const { items, inferred } = results.parse(
      await call("search_dishes", { ...filters, limit: 20 }),
    );
    const ids = inferred?.dishes ?? [];
    const pick = ids
      .map((id) => items.find((p) => p.id === id && p.restaurant.available))
      .find((p) => !!p);
    if (!pick) {
      state.pending = true;
      return reply(
        ids.length
          ? "Your usual dish does not fit your current limits or city. Which dish would you like instead?"
          : "I don’t have enough past orders to know your usual. Which dish would you like?",
      );
    }
    return prepare(
      state,
      [pick],
      chosen(pick, filters, "you order it most often"),
      join,
      version,
      call,
      reply,
    );
  }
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
    // An unclear order gets dishes to choose from, not another question.
    ordering !== "maybe" &&
    !filters.q &&
    !filters.restaurant &&
    !filters.cuisine &&
    !state.history.length
  )
    return reply("What dish, cuisine or flavour would you like?");
  const { city, restaurant, cuisine } = filters;
  const menu = text.match(/\br\d{3}\b/)?.[0].toUpperCase() ?? state.menu;
  let restaurantId = menu;
  let used = 0;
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
    used++;
    if (!list.total) {
      state.pending = order;
      return alternatives(
        state,
        "No open restaurant matches that name or cuisine.",
        saved,
        version,
        call,
        reply,
        2,
      );
    }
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
    // An order still needs its add and its review within the same four calls.
    for (const idea of (plan.ideas ?? "").split(",").slice(0, order ? 1 : 2)) {
      const [q] = spot(idea);
      if (!q) continue;
      probes++;
      const { items } = results.parse(
        await call("search_dishes", { ...filters, q, limit: 1 }),
      );
      if (!items.some((p) => p.restaurant.available)) continue;
      // Genie's idea, not the user's words, so it lasts only as long as this list.
      state.narrow = { q };
      break;
    }
  const best = aspectOf(message);
  const meal =
    order &&
    !filters.q &&
    !state.narrow?.q &&
    !cuisine &&
    !restaurantId &&
    !sweet.test(text);
  const { picks, calls, complete } = await matching(state, call, false, {
    without,
    tries: 4 - probes - used - (order ? 2 : 0),
    best,
    // A dessert is no lunch or dinner unless the user asks for one.
    keep: (p) => !meal || p.restaurant.cuisine !== "Desserts",
  });
  if (!picks.length && without.length) {
    state.picks = shown;
    return reply(
      "There is nothing else that fits the same filters. Would you like to change one?",
    );
  }
  if (!picks.length) {
    // The next message may change the limit that stood in the way.
    state.pending = order;
    if (order) state.wanted = { q: filters.q, cuisine, restaurant };
    // Say which dish is missing. It is always the user's own wording.
    const dish = /^[a-z][a-z '-]{0,60}$/.test(filters.q ?? "")
      ? filters.q
      : !filters.q && cuisine
        ? cuisine +
          (/^(?:biryani|desserts)$|food$/.test(cuisine) ? "" : " food")
        : undefined;
    const gap = dish
      ? await state.gap?.(filters).catch(() => undefined)
      : undefined;
    const answer = await alternatives(
      state,
      dish && gap
        ? absence(dish, !!filters.q, gap, filters)
        : dish
          ? "No open restaurant has " + dish + " that fits all your limits."
          : "No open restaurant has a dish that fits all your limits.",
      saved,
      version,
      call,
      reply,
      Math.max(0, Math.min(3, 4 - used - calls - probes)),
    );
    // A higher limit does not help when the city has none, or another limit decides.
    if (
      gap &&
      (gap.here !== "open" ||
        (gap.limits.length &&
          !gap.limits.some((l) =>
            ["maxTotal", "maxPrice", "maxEta"].includes(l),
          )))
    )
      return answer;
    // Limits hold for every search, so what lies beyond them is not known here.
    if (
      answer.picks &&
      (filters.maxTotal ?? filters.maxPrice ?? filters.maxEta) !== undefined
    )
      answer.text += " Would you like one of these, or a higher limit?";
    // One question is enough: nothing similar fits within a limit that was stated.
    else if (
      (filters.maxTotal ?? filters.maxPrice ?? filters.maxEta) !== undefined
    )
      answer.text = answer.text.replace(
        "Shall I look at other dishes?",
        "Would you like other dishes, or a higher limit?",
      );
    // Only these explicit words loosen a limit that the user stated.
    if (filters.maxTotal ?? filters.maxPrice)
      answer.text += " To raise it, say “raise my budget to” and the amount.";
    else if (filters.maxEta) answer.text += " To drop it, say “no time limit”.";
    return answer;
  }
  if (order) {
    if (best && complete)
      why = {
        price: "it is the cheapest that fits",
        mild: "it is the mildest that fits",
        hot: "it is the spiciest that fits",
        eta: "it has the shortest estimate that fits",
        rating: "it has the best dish rating that fits",
      }[best];
    why ||= await reasonFor(state, picks[0]);
    return prepare(
      state,
      picks,
      chosen(picks[0], filters, why),
      join,
      version,
      call,
      reply,
    );
  }
  present(state, picks, version);
  delete state.missed;
  // It sounded like an order, so say how to make it one.
  const hint =
    ordering === "maybe"
      ? " Tap Add on the one you want, or say “order the first one”."
      : "";
  const all = { ...filters, ...state.narrow };
  return { ...reply(intro(picks.length, all, saved) + hint), picks };
}
/** Why this dish, from a fresh read of everything that fits. Never a guess. */
async function reasonFor(state: Memory, pick: PickCard) {
  const filters = { ...state.filters, ...state.narrow };
  // The menu of one restaurant is not the whole city.
  const all = state.menu
    ? undefined
    : await state.leaders?.(filters).catch(() => undefined);
  if (!all) return "";
  const lead = standout(pick, all, filters);
  if (lead) return "it is the " + lead;
  if (all.total === 1) return "it is the only dish that fits your request";
  return pick.id === all.first
    ? `it has the best mix of rating, price and delivery time of the ${all.total} dishes that fit`
    : "";
}
// Real choices for a request that cannot be met: only dishes that are related to it.
// Diet, allergens, city, prices, ETA, spice and ratings stay.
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
  const { restaurant, ...wanted } = state.filters;
  state.missed = true;
  const attempts = related(
    wanted,
    state.cuisines ?? {},
    !conflict && !!(restaurant || state.menu),
  );
  const excluded = new Set<string>([
    ...(saved.exclusions ?? []),
    ...(wanted.excludeAllergens ?? []),
  ]);
  for (const { filters, keep } of attempts.slice(0, budget)) {
    let data;
    try {
      data = results.parse(
        await call("search_dishes", { ...filters, limit: 20 }),
      );
    } catch {
      // The refusal still stands when the extra search is unavailable.
      return reply(reason + " I could not check for alternatives this time.");
    }
    const picks = varied(
      data.items.filter(
        (p) =>
          p.restaurant.available &&
          p.restaurant.city === filters.city &&
          keep(p.name) &&
          !p.allergens.some((a) => excluded.has(a)),
      ),
      3,
    );
    if (!picks.length) continue;
    // Follow-ups such as "something cheaper" now compare with these choices. What they
    // were searched by belongs to this list and never becomes the user's own limit.
    state.filters = { ...wanted };
    if (conflict) {
      delete state.filters.q;
      delete state.filters.cuisine;
    }
    state.narrow = { q: filters.q, cuisine: filters.cuisine };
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
  const { q, cuisine } = wanted;
  if (q || cuisine || restaurant || state.menu) {
    state.widen = true;
    return reply(
      reason +
        " Nothing similar fits either, and I did not relax any limit. Shall I look at other dishes? Say “widen the search”.",
    );
  }
  return reply(
    reason +
      " Nothing else fits your restrictions either, and I did not relax any. Which limit would you like to change?",
  );
}
