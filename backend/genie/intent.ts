import { isOrdinary } from "./exclusions.js";
import { declined } from "./phrases.js";
import { numeric } from "./policy.js";

// What the user wants done, read from their own sentence. Only a clear request to
// order may change the cart. The model may settle an unclear one, but it can never
// turn a question, a "maybe" or a "don't" into an order.
export type Ordering = "yes" | "maybe" | "no" | "";

// Someone else's words are not a request.
const quoted = /["“”][^"“”]*["“”]/g;
const filler =
  /^(?:(?:please|pls|hey|hi|hello|genie|twiggy|ok|okay|well|yeah|yes|uh|um|uhh|umm|hmm|like|actually|just|now|right|alright|kindly|also|too|anyway|honestly|you know|i guess|for (?:dinner|lunch|breakfast)|tonight|today|bhai|yaar|ji|aur|abhi)\b\s*)+/;
const request =
  /(?:\b(?:can|could|would|will) (?:you|u)(?: (?:please|just|maybe|kindly|possibly))*|^(?:i(?:'d| would) like(?: you)? to|i (?:want|need)(?: you)? to|i wanna|let's|help me|go ahead and))\s+(?:please |just |go ahead and )*/;
const verb = new RegExp(
  "^(?:" +
    [
      "order(?!s\\b)(?! (?:status|history|id|number|total|details|summary|preview|kab|kahan|kidhar)\\b)",
      "(?:get|bring|grab|buy|fetch) (?:me|us)\\b",
      "(?:get|grab|buy|bring|fetch) (?=(?:an?|the|some|\\d+)\\b)",
      "(?:place|make|prepare|put in|start|create)(?: me| us)? (?:an?|my|the) order\\b",
      "(?:i'll|i will|we'll|we will|let me|let us) (?:have|take|get|go with)\\b(?! (?:to|back|eaten|had|been|finished|tried|ordered|a (?:look|think|break|moment|minute|seat))\\b)",
      "(?:i'll|i will) order\\b",
    ].join("|") +
    ")",
);
const add =
  /^add (?=(?:me )?(?:an?|\d+|another|some|the (?:cheapest|least|mildest|spiciest|fastest|quickest|best|top|highest))\b)/;
// After normalization "order mat karo" already reads "no order karo".
const hindi =
  /\b(?:order (?:kar(?:o|do|na hai|wa do|wao)?\b(?! (?:sakta|sakti|sakte|raha|rahi|rahe|ke|ne|di|diya|diye|li|liya|chuka|chuki|tha|thi)\b)(?: (?:do|dena|dijiye|lo|dein))?|laga do|de do)|(?:mangwa|manga|mangva)(?:o|do| do| dena| lo| dijiye)|(?:bhej|la) do)\b/;
const hedged =
  /\b(?:(?:i|we) (?:might|may|could)|maybe (?:i|we|later)|thinking (?:of|about)|before (?:i|we|you) order|if (?:i|we|you) (?:order|get|were)|should (?:i|we)|what if|never ?mind|on second thought|scratch that|forget it|changed my mind|(?:was|were) going to|(?:actually|oh),? no(?=,? (?:wait|thanks)|\s*(?:$|[.!]))|no,? wait|(?:can't|cannot|how to|what (?:i|we) can) order|just (?:looking|browsing|asking|curious|kidding)|(?:maybe|perhaps)[.! ]*$|in theory|hypothetically|no way|rain check|would (?:you|u) order (?!me\b|us\b|it\b)|only (?:looking|browsing))\b/;
/** A plan for another day. Orders are only for now, so it is not one. */
const another =
  /\b(?:tomorrow|later|kal|some ?day|another (?:day|time)|next (?:time|week|weekend|month)|(?:this|on|every) (?:weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/;
/** A last word that takes the request back: "a masala dosa, no". */
const retracted =
  /[,;.!]\s*(?:u+[mh]+,? )?(?:(?:no|nah|nope|cancel|stop|leave|skip|forget|scrap)(?: (?:that|this|it))?[,. !]*)+$/;
const reported = /\b(?:said|says|say|told|tells|wrote|asked|suggested)\b/;
const asking =
  /^(?:what|which|who|whose|how|why|when|where|is|are|do|does|did|kya|kaun|kitna|kitne)\b/;
// The noun, as in "my last order" or "in order of price", asks for nothing.
const soft =
  /\b(?:(?<!\b(?:in|my|the|last|that|this) )(?<!\b(?:wants?|cancel) (?:to )?)order(?! history)|get(?! (?:rid|back))|bring|buy|grab|send|give|deliver|arrange|sort (?:me|us)|hook|fix)\b/;
const browsing =
  /\b(?:options?|ideas?|suggestions?|recommendations?|list|menu|details|choices|results|info(?:rmation)?|pictures?|photos?|recipes?|reviews?|calories|prices?)\b/;

export const clean = (message: string) =>
  numeric(message)
    .replace(/[’‘]/g, "'")
    .replace(quoted, " ")
    .replace(/\s+/g, " ")
    .trim();
export function clauses(text: string) {
  return text
    .split(/[,;.!\n]+|\b(?:and then|and|then|but|so)\b|(?<=\?)/)
    .map((c) => c.trim().replace(filler, "").trim())
    .filter(Boolean);
}
/** The rest of the clause after a clear request, or nothing. */
function requested(clause: string) {
  if (asking.test(clause)) return;
  const asked = request.exec(clause);
  const rest = asked ? clause.slice(asked.index + asked[0].length) : clause;
  const hit = verb.exec(rest) ?? add.exec(rest);
  if (hit) return rest.slice(hit[0].length).trim();
  const spoken = hindi.exec(clause);
  return spoken
    ? (
        clause.slice(0, spoken.index) +
        clause.slice(spoken.index + spoken[0].length)
      ).trim()
    : undefined;
}
export function orderIntent(message: string): Ordering {
  const text = clean(message);
  if (
    text.search(declined) >= 0 ||
    hedged.test(text) ||
    another.test(text) ||
    retracted.test(text)
  )
    return "no";
  const parts = clauses(text);
  for (const [i, part] of parts.entries()) {
    const object = requested(part);
    // "Get me some options" browses. "Something from the lunch menu" does not.
    if (object === undefined || browsing.test(object.split(/\bfrom\b/)[0]))
      continue;
    // "He said, order me ten biryanis."
    if (i && reported.test(parts[i - 1])) return "no";
    return "yes";
  }
  return soft.test(text) &&
    !text.includes("?") &&
    !reported.test(text) &&
    !browsing.test(text) &&
    !parts.some((p) => asking.test(p))
    ? "maybe"
    : "";
}

const generic =
  /^(?:veg|nonveg|vegetarian|jain|vegan|egg|spicy|mild|hot|teekha|tasty|yummy|delicious|proper|decent|classic|signature|hearty|comforting|warm|healthy|snacks?|biggest|eligible|usual|rated|rating|spiciest|mildest|cheapest|fastest|quickest|kindly|ek|teen|char|paanch|order|cart|from|dinner|lunch|breakfast|liye|plate|plates|tonight|asap|\d+)$/;
/**
 * The dish as the user said it, when it has a word that no known name covers, such
 * as "mushroom biryani". It is searched in full, so another biryani is never
 * chosen in its place.
 */
export function unknownDish(message: string, known: readonly string[]) {
  const covered = new Set(known.flatMap((name) => name.split(" ")));
  const same = (word: string) =>
    covered.has(word) || covered.has(word.replace(/s$/, ""));
  for (const part of clauses(clean(message))) {
    const object = requested(part)
      ?.split(
        /\s*\b(?:under|below|within|for|from|in|with|without|that|which|who|to|at|by|please|if|or|since|because|as|no|not|allergic|arriving|delivered|on|up|keep|show|instead)\b|₹/,
      )[0]
      .trim();
    if (!object) continue;
    const words = object.split(/[^a-z0-9]+/).filter(Boolean);
    const unknown = words.filter(
      (w) => !same(w) && !generic.test(w) && !isOrdinary(w),
    );
    if (unknown.length)
      return words
        .slice(words.findIndex((w) => unknown.includes(w) || same(w)))
        .join(" ")
        .replace(/(dosa|biryani|pizza|burger)s$/, "$1");
  }
}

/** Nothing to choose by: no dish, taste, limit or permission to pick. */
export const nothingAsked = (message: string) =>
  clauses(clean(message)).every((part) =>
    (requested(part) ?? part)
      .split(/[^a-z0-9₹]+/)
      .every((w) =>
        /^(?:|something|anything|some|food|a|an|the|my|me|us|order|meal|to|eat|for|please|now|here|1|dish|stuff|i|want|need|would|like|you|can|could)$/.test(
          w,
        ),
      ),
  );
export const usual =
  /\b(?:(?:my|the|our) (?:usual|regular)(?: order| 1)?\b(?! (?:size|portion))|same as (?:always|last time|usual)|what i always (?:get|have|order))/;
export const sweet =
  /\b(?:desserts?|sweets?|sweet dish|meetha|mithai|something sweet|treat|ice cream|cake)\b/;
/** The user leaves the choice to Genie. */
export const delegated =
  /\b(?:you (?:choose|decide|pick|select)|your (?:choice|pick|call)|up to you|surprise me|whatever you|whichever you|tum (?:choose|decide))\b/;
const favourite =
  /\b(?:your (?:favou?rite|pick)|(?:tere|teri|tumhare|tumhari|tumhara|aapke|aapki|aapka|apne|apni) pasand)\b/;
const portionsFor =
  /\bfor (\d+)(?: (?:people|persons?|of us))?\b|\b(\d+) (?:logon|logo|log) ke liye\b/;
/** Words around "you choose" that ask for nothing else. */
const around = new Set(
  "ismein isme inmein inme is in mein me main se jo ka ki ke ho hai hi wo woh vo ye add kar karo de do dena order please pls bhai bhaiya yaar and so just then ok okay the 1 of these those them from this list it for us dish any choose karke to toh na chalo".split(
    " ",
  ),
);
/**
 * "You choose" and nothing else, with the number of portions if there is one. Any
 * other word may hold a wish or a limit, so then this is not the whole request.
 */
export function leavesChoice(text: string) {
  if (/\?\s*$/.test(text) || !(delegated.test(text) || favourite.test(text)))
    return;
  const count = portionsFor.exec(text);
  const rest = text
    .replace(portionsFor, " ")
    .replace(delegated, " ")
    .replace(favourite, " ")
    .split(/[^a-z0-9']+/)
    .filter((w) => w && !around.has(w));
  if (rest.length) return;
  const quantity = Number(count?.[1] ?? count?.[2]) || undefined;
  return { quantity };
}
/** An explicit addition to the cart, instead of a new order. */
export const adding =
  /\b(?:also|too|as well|add|another|along with|plus|extra|(?:with|to) (?:that|it|my (?:order|cart))|bhi|saath|aur)\b/;

export type Aspect = "price" | "mild" | "hot" | "eta" | "rating";
const aspects: [Aspect, RegExp][] = [
  [
    "eta",
    /\b(?:arrives? (?:first|sooner|soonest|faster|fastest|earliest)|fastest|quickest|soonest|quicker|faster)\b/,
  ],
  [
    "rating",
    /\b(?:(?:best|highest|better|higher|top)[- ](?:rated|ratings?|reviewed))\b/,
  ],
  ["mild", /\b(?:mildest|milder|least spicy|less spicy|least hot)\b/],
  ["hot", /\b(?:spiciest|spicier|hottest|most spicy|more spicy)\b/],
  [
    "price",
    /\b(?:cheapest|cheaper|least expensive|less expensive|lowest price|sabse sasta)\b/,
  ],
];
export const aspectOf = (message: string) =>
  aspects.find(([, words]) => words.test(clean(message)))?.[0];
/** "Which one is cheapest?" is about the shown dishes and sets no new limit. */
export function comparison(message: string) {
  const text = clean(message).replace(/[?.! ]+$/, "");
  return (
    /^(?:and |so |ok(?:ay)?,? )?(?:which|what|what's|whats|who|compare|how do|difference)\b/.test(
      text,
    ) &&
    (!!aspectOf(text) || /\b(?:difference|compare|better)\b/.test(text)) &&
    /\b(?:1|1s|these|those|them|they|first|second|third|both|2|it)\b|^which (?:is|has|would|will|arrives)\b/.test(
      text,
    ) &&
    !/\b(?:no|not|without|avoid|except|allerg\w*|intoleran\w*|under|below|within|at least|at most|\d{2,})\b/.test(
      text,
    )
  );
}
/** "Where is my order?" without an ID. */
export const tracking =
  /^(?:please )?(?:(?:where(?:'s| is)|track|status of|what(?:'s| is) (?:the )?status of|check) (?:my |the |that )?(?:order|food|delivery|it)\b|when (?:will|does) (?:my|the) (?:order|food|delivery)\b|(?:mera |mere )?order (?:kahan|kidhar|kab)\b|has my order\b|is my order (?:on|out|here|ready|coming)\b)/;
export const cancelling =
  /\b(?:can|could|may) (?:i|we)\b.*\bcancel\b|\bcancel(?:l?ing|l?ation|l?ed)?\b(?=.*\b(?:order|polic\w+|fees?|charge\w*|refund\w*|allowed|possible|it)\b)|\b(?:order|polic\w+|refund\w*)\b.*\bcancel/;
