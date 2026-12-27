import type { Guess } from "../../shared/genie.js";
import { allergens, isOrdinary } from "./exclusions.js";
import { clauses, clean } from "./intent.js";
import { namedDish, withoutSmallTalk } from "./phrases.js";

// "Chicken biryani for two" asks for food without an order verb. Most sentences that
// mention food do not, so this accepts only what it can read completely. One word it
// does not know, such as "yesterday" or "likes", and the message is not a request.

export type Request = {
  /** The user's own words for a dish that no known name covers. */
  unknown?: string;
  /** Nothing to choose by: "something nice" or "lunch". */
  vague: boolean;
  /** Only "something" with a taste or limit. It may also narrow a shown list. */
  loose: boolean;
};

const set = (words: string) => new Set(words.trim().split(/\s+/));
const joining = set(
  "a an the some 1 of for in to with please pls plz thanks thank you now today tonight asap jaldi order me us ka ke ki liye",
);
const amounts = set(
  "plate plates portion portions serving servings people person persons couple full half large small medium big",
);
const company = set(
  "my our office team family kids children wife husband partner son daughter mom mum mother dad father parents friend friends brother sister guests everyone myself",
);
const praise = set("good nice great tasty yummy delicious decent proper");
const tastes = set(
  "spicy hot teekha mild light filling comforting hearty warm crispy cheap",
);
const diets = set("non veg vegetarian veggie nonveg jain vegan eggetarian");
const meals = set(
  "food foods meal meals dish lunch dinner breakfast brunch snack snacks khana",
);
const anything = set("something anything");
/** These describe the user or the order, so they never stand next to a dish. */
const statement = set(
  "i i'm im am we we're are have be is it keep make only strictly pure and too also hungry starving free allergy allergies allergic budget nothing",
);
const refused = set(
  "too much very expensive costly pricey oily heavy sweet spice cheese onion onions garlic meat",
);
const places = set("bengaluru bangalore mumbai delhi hyderabad pune chennai");

const cuisine =
  /\b(?:south indian|north indian|street food|chinese|seafood|healthy|desserts?|something sweet|sweets|sweet (?:dish|treat)(?:es|s)?|meetha|mithai)\b/g;
const limit =
  /\b(?:under|below|within|at most|up to|(?:less|not more|no more) than|budget(?: of| is)?|max(?:imum)?(?: of)?)\s*(?:₹|rs\.?)?\s*\d+(?:\s*(?:rupees|rs|bucks|minutes?|mins?)\b)?|₹\s*\d+|\b\d+\s*(?:rupees|rs|bucks|minutes?|mins?)\b/g;
const scope = /\s*\b(?:each|in total|total|max|altogether)\b/g;
/** The start of "I want …". What follows is judged like any other request. */
const want =
  /^(?:(?:i|we) (?:(?:really|just|only|definitely) )*(?:want|need)|(?:i|we)(?:'ll| will) (?:just )?(?:have|take|get)|(?:i|we)(?:'d| would) (?:really )?like|(?:please )?give (?:me|us)|mujhe|mujhko|hume|humko)\b\s*/;
/** Words before "I want …" that take it back or put it in someone else's mouth. */
const doubtful =
  /\b(?:if|when|whenever|unless|said|says?|told|tells?|asked|wrote|think(?:ing)?|maybe|might|perhaps|sometimes|usually|always|never|imagine|suppose|pretend|later|tomorrow|used to|sure|wish|would)\b/;
const refusal =
  /\b(?:no|not|nah|nope|don't|dont|never)[,.! ]*$|\bhm+\b|\bno,? (?:thanks?|thank you|thx)\b|\bnot (?:right now|now|today|tonight|yet|hungry|interested|sure|really|anymore)\b|\bnothing (?:now|yet|today)\b/;
const negative =
  /\b(?:no|not|without|avoid|except|minus|nothing|allergic|intolerant|sensitive|can't|cannot|don't|never)\b/;
/** Real words, but nothing that a kitchen sells. */
const notFood =
  /^(?:refund|support|receipt|invoice|password|reservation|booking|human|agent|hello|test|help)s?$/;
/** Sounds of dictated speech. "Like" counts only after "I want", never in "I like". */
const hesitation =
  /,\s*(?:u+m+|u+h+|erm|you know)\s*,|\b(?:u+m+|u+h+|erm)\b,?|(?<!\bdo )\byou know\b,?|\b(want|need|have|get) like\b/g;
const pointed =
  /^(?:the )?(?:(?:first|second|third|cheapest|mildest|spiciest|fastest|quickest)(?: (?:1|dish|option))?|d\d{4}|(?:that|this)(?: (?:1|dish))?)$/;

const tokens = (text: string) =>
  text.split(/[^a-z0-9']+/).filter((w) => w && w !== "'");
const isLabel = (word: string) =>
  Object.values(allergens).some((label) => word.search(label) >= 0);
const single = (word: string) =>
  /[^s]s$/.test(word) && word.length > 3 ? word.slice(0, -1) : word;

function reader(message: string, known: readonly string[]) {
  const dishes = new Set(
    [...known, namedDish(message)].flatMap(tokens).map(single),
  );
  const isDish = (word: string) => dishes.has(single(word));
  /** Whether a clause only states limits, a diet, an allergy or who it is for. */
  function plain(clause: string) {
    const [before, ...after] = clause.split(negative);
    return (
      tokens(before).every(
        (w) =>
          joining.has(w) ||
          amounts.has(w) ||
          company.has(w) ||
          statement.has(w) ||
          diets.has(w) ||
          tastes.has(w) ||
          meals.has(w) ||
          places.has(w) ||
          (w !== "egg" && !isDish(w) && isLabel(w)) ||
          /^\d+$/.test(w),
      ) &&
      tokens(after.join(" ")).every(
        (w) =>
          joining.has(w) ||
          statement.has(w) ||
          diets.has(w) ||
          tastes.has(w) ||
          refused.has(w) ||
          isLabel(w) ||
          /^(?:eat|have|take|to|or|any)$/.test(w),
      )
    );
  }
  /** What a clause asks for, or nothing when any part of it is unclear. */
  function asks(clause: string, wanting: boolean) {
    // "From" and "at" name a restaurant, which has its own check.
    const [said] = clause.split(/\b(?:from|at)\s/);
    const cut = said.search(negative);
    const head = cut < 0 ? said : said.slice(0, cut);
    if (cut >= 0 && !plain(said.slice(cut))) return;
    const kitchen = head.search(cuisine) >= 0;
    const words = tokens(head.replace(cuisine, " "));
    if (!wanting && praise.has(words[0])) return;
    const strange: string[] = [];
    for (const w of words)
      if (
        !isDish(w) &&
        !joining.has(w) &&
        !amounts.has(w) &&
        !company.has(w) &&
        !praise.has(w) &&
        !tastes.has(w) &&
        !diets.has(w) &&
        !meals.has(w) &&
        !anything.has(w) &&
        !places.has(w) &&
        !/^\d+$|^(?:cuisine|style|egg)$/.test(w)
      )
        strange.push(w);
    const dish = words.some(isDish);
    if (strange.some((w) => isOrdinary(w) || notFood.test(w))) return;
    let unknown: string | undefined;
    if (strange.length) {
      // An unknown word is a dish only in the place where a dish is named.
      const place = tokens(
        head.replace(cuisine, " ").split(/\b(?:for|in|with|to)\b/)[0],
      );
      if (
        !strange.every((w) => place.includes(w)) ||
        !(wanting || /^(?:an?|\d+)\b|\bfor \d|\bplease\b/.test(head))
      )
        return;
      const from = place.findIndex((w) => strange.includes(w) || isDish(w));
      unknown = place
        .slice(from)
        .filter((w) => !/^(?:please|pls|plz|now|today|tonight)$/.test(w))
        .join(" ");
    }
    const meal = words.some((w) => meals.has(w));
    if (
      !dish &&
      !unknown &&
      !kitchen &&
      !meal &&
      !words.some((w) => anything.has(w))
    )
      return;
    return { unknown, named: dish || kitchen || !!unknown, meal };
  }
  return { plain, asks };
}
const basis = (text: string) =>
  text.search(limit) >= 0 ||
  tokens(text).some((w) => tastes.has(w) || diets.has(w) || isLabel(w));

/**
 * Reads a request that names food but has no order verb. `waiting` means that Genie
 * just asked what to order, so a dish on its own is an answer.
 */
export function foodRequest(
  message: string,
  known: readonly string[] = [],
  waiting = false,
): Request | undefined {
  const raw = clean(message).replace(hesitation, "$1 ");
  if (raw.includes("?") || refusal.test(raw)) return;
  const said = withoutSmallTalk(raw);
  const text = said
    .replace(limit, " , ")
    .replace(scope, " ")
    .replace(/-/g, " ");
  const { plain, asks } = reader(raw, known);
  const found: NonNullable<ReturnType<typeof asks>>[] = [];
  let wanted = false;
  let earlier = "";
  for (const clause of clauses(text)) {
    const start = want.exec(clause);
    const rest = start ? clause.slice(start[0].length) : clause;
    if (start && pointed.test(rest.trim()))
      return { vague: false, loose: false };
    const request = asks(rest, !!start || waiting);
    if (request) {
      // Something before "I want" may be a story, but not a condition or a quote.
      if (start && doubtful.test(earlier)) return;
      if (earlier && !start && !wanted) return;
      wanted ||= !!start;
      found.push(request);
    } else if (!plain(clause)) {
      // Whatever follows the request may take it back.
      if (found.length) return;
      earlier += " " + clause;
    }
  }
  if (!found.length) return;
  const named = found.some((f) => f.named);
  return {
    unknown: found.find((f) => f.unknown)?.unknown,
    vague: !named && !basis(said),
    loose: !named && !found.some((f) => f.meal),
  };
}

/** A complete reply to "what would you like to order?" that is not a dish. */
export function settles(message: string, known: readonly string[] = []) {
  const raw = clean(message);
  if (raw.includes("?") || refusal.test(raw)) return false;
  if (/\bbudget to\b|\b(?:no time limit|any ?time|remove eta)\b/.test(raw))
    return true;
  if (pointed.test(raw.replace(/^(?:please )?(?:add|take|get(?: me)?) /, "")))
    return true;
  const said = withoutSmallTalk(raw).replace(limit, " , ").replace(/-/g, " ");
  const parts = clauses(said.replace(scope, " "));
  return (
    parts.every(reader(raw, known).plain) &&
    (basis(raw) || tokens(raw).some((w) => places.has(w)))
  );
}
const requesting =
  /\b(?:kuch|khila\w*|khana|chahiye|chahie|dikhao|something|food|meal|breakfast|lunch|dinner|show|order|find)\b/;
/**
 * English dictation writes Hinglish as the nearest English words. The likely request
 * is only offered, because a wrong guess would change what the user asked for.
 */
export function misheard(raw: string): Guess | undefined {
  const text = raw.toLowerCase();
  if (!requesting.test(text)) return;
  const diet =
    /(?<!\b(?:minimum|my|the|a|no|not|without|avoid|bina) )\b(non[- ]?)?wage[ds]?\b/;
  const healthy =
    /\b(kuch|something) haldi\b(?! (?:nahi|nahin|nhi|na|mat|free|wala|wali)\b)/;
  const heard = diet.exec(text);
  if (!heard && !healthy.test(text)) return;
  return {
    meant: heard ? (heard[1] ? "non-veg" : "veg") : "healthy",
    message: text
      .replace(diet, (_, non) => (non ? "non veg" : "veg"))
      .replace(healthy, "$1 healthy")
      .replace(/\bkhiladi\b/, "khila de")
      .replace(/\bshells?\b/g, "shellfish")
      .replace(/\bsoye\b/g, "soya"),
  };
}
/** Whether a message with an unclear ingredient asks for food as well. */
export const alsoAsks = (raw: string, known: readonly string[] = []) =>
  known.length > 0 || requesting.test(raw.toLowerCase());
/** Whether an order says anything to choose a dish by. */
export const grounded = (message: string) => {
  const text = clean(message);
  return (
    basis(text) ||
    text.search(cuisine) >= 0 ||
    tokens(text).some((w) => meals.has(w) && !/^(?:food|meal|dish)/.test(w))
  );
};
