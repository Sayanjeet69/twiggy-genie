import { avoidQuestion, unverified, type Move } from "../../shared/genie.js";
import { preferenceFilter } from "../../shared/diet.js";
import { centres, type Search } from "../catalogue/query.js";
import { CommerceError, type Preferences } from "../commerce/input.js";
import { deliveryCity, mergedDiet } from "../mcp/policy.js";
import { hearExclusions, unnamed, type allergens } from "./exclusions.js";
import { fullerDish, withoutSmallTalk } from "./phrases.js";
import type { Plan } from "./provider.js";

export type Filters = Partial<Omit<Search, "page" | "limit" | "lat" | "lng">>;
const numbers = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];
const places = Object.keys(centres).join("|") + "|bangalore";
// A leading city is a location, not the first excluded item. Absorbing it here
// would drop the whole exclusion when the place name is removed later.
const romanizedList = new RegExp(
  "\\b((?!(?:nahi|mat|chahiye|chahie|hai|do|karo|andar|veg|jain|" +
    places +
    ")\\b)[a-z]+(?:(?: (?:aur|and) |,\\s*)[a-z]+)+) (nahi(?: hona)?(?: chahiye)?|se allergy(?: hai)?|mat(?: (?:daalna|dalna|dena|dalo|daalo))?)\\b",
  "gi",
);
// Normalize only recognized user phrases. Approval stays in the browser.
export function normalizeRequest(raw: string) {
  const text = raw.toLowerCase().trim().replace(/[.!]$/, "");
  if (
    /^(?:(?:abhi|aur|kuch|bas|ji),? )*(?:nahi|nahin|nhi)(?:,? (?:chahiye|chahie|abhi|thanks|shukriya|bhai|ji))*$/.test(
      text,
    )
  )
    return "no thanks";
  if (
    /^(?:mujhe )?(?:koi|kuch) allergy (?:nahi|nahin|nhi)(?: hai)?$/.test(text)
  )
    return "no allergies";
  const number: Record<string, string> = {
    ek: "1",
    do: "2",
    teen: "3",
    chaar: "4",
    paanch: "5",
  };
  const count = text.match(
    /^(ek|do|teen|chaar|paanch|\d+) (kar do|aur add karo|aur daalo|hata do)(?:,\s*(.+))?$/,
  );
  if (count) {
    const n = number[count[1]] ?? count[1];
    const edit =
      count[2] === "kar do"
        ? "make it " + n
        : count[2] === "hata do"
          ? "remove " + n
          : "add " + n + " more";
    if (!count[3]) return edit;
    // Normalize the trailing constraint below, without recursively parsing edits.
    return edit + ", " + normalizeConstraints(count[3]);
  }
  const swap = text.match(
    /^([a-z0-9 ]+) ki jagah kuch (kam spicy|sasta)(?: chahiye)?$/,
  );
  const restricted =
    /\b(?:nahi|nahin|nhi|mat|bina|allerg\w*|without|avoid|no|not|andar|rupaye|under|within)\b/.test(
      text,
    );
  if (swap && !restricted)
    return (
      "swap the " +
      swap[1] +
      " for something " +
      (swap[2] === "sasta" ? "cheaper" : "less spicy")
    );
  const ordinal = text.match(/^(pehla|pehli|dusra|doosra|teesra) add karo$/);
  if (ordinal)
    return (
      "add the " +
      (ordinal[1].startsWith("p")
        ? "first"
        : ordinal[1] === "teesra"
          ? "third"
          : "second")
    );
  const remove = text.match(/^([a-z0-9 ]+) (?:hata do|remove karo)$/);
  if (remove && !restricted)
    return "remove " + (remove[1] === "isko" ? "it" : remove[1]);
  if (/^(?:order dikhao|order preview dikhao|order check karo)$/.test(text))
    return "preview order";
  const next = text.match(
    /^(?:(?:nahi|nahin|nhi|no|accha|acha|ok|haan),? )?(kuch )?(aur|doosra|dusra|alag)(?: options?| dish)? (?:dikhao|dikha do|dikhaiye)$/,
  );
  // "Aur dikhao" asks for more of the same, "kuch aur" for something else.
  if (next)
    return next[1] || next[2] !== "aur" ? "show something else" : "show more";
  if (
    /^(?:(?:thoda|kuch|isse|is se|aur|koi) )*(?:sasta|sasti|saste)(?: (?:wala|wali|wale|kuch))?(?: (?:dikhao|chahiye|chahie|do|dena|hai))?$/.test(
      text,
    )
  )
    return "something cheaper";
  if (
    /^(?:(?:thoda|kuch|isse) )*kam (?:teekha|tikha|spicy)(?: (?:wala|wali|kar do|karo|chahiye|do))*$/.test(
      text,
    )
  )
    return "make it less spicy";
  if (
    !/\b(?:chahiye|chahie|nahi|nahin|nhi|mat|rupaye|rupay|andar|shakahari|teekha|tikha|anda|bina|se allergy|karo|kuch|haan|hata do|non veg|mangwa|mangao|mangwao|order kar|mere liye)\b/.test(
      text,
    )
  )
    return raw;
  // "Do masala dosa order karo" is two. The "do" of "kar do" is not a number.
  return normalizeConstraints(
    text.replace(
      /(?<!\b(?:kar|karwa|mangwa|manga|bhej|la|de|bana|hata|dikha|bata) )\b(ek|do|teen|chaar|paanch) (?!(?:you|i|we|they|not|no)\b)(?=(?:[a-z-]+ ){1,5}(?:order|mangwa\w*|manga\w*|chahiye|chahie|bhej)\b)/g,
      (_, n: string) => number[n] + " ",
    ),
  );
}
function normalizeConstraints(text: string) {
  let out = text
    .replace(/\b(?:nahin|nhi)\b/g, "nahi")
    .replace(/\b(?:anda|ande)\b/g, "egg")
    .replace(/\b(?:moongphali|mungfali)\b/g, "peanut")
    .replace(/\bdoodh\b/g, "dairy")
    .replace(
      /\b([a-z]+) (?:wali|wale|wala)(?: (?:cheez\w*|khana|kuch))?(?= (?:nahi|mat)\b)/g,
      "$1",
    )
    .replace(/\b(?:teekha|tikha)\b/g, "spicy")
    .replace(
      romanizedList,
      (_, list: string, suffix: string) =>
        (suffix.startsWith("se") ? "allergic to " : "no ") +
        list.replace(/ aur |,\s*/g, " and "),
    )
    .replace(/\bkam spicy\b/g, "mild")
    .replace(/\b(\d+) (?:rupaye|rupay|rs)(?: ke andar)?\b/g, "under $1")
    .replace(
      /\b(\d+) (?:minute|minutes|mins?) ke andar\b/g,
      "within $1 minutes",
    )
    .replace(/\b(\d+) ke andar\b/g, "under $1")
    .replace(/\b([a-z]+) se allergy(?: hai)?\b/g, "allergic to $1")
    .replace(/\bbina ([a-z]+)(?: ke)?\b/g, "without $1")
    .replace(
      /\b(non[- ]?veg|[a-z]+) (?:nahi|mat)(?: hona| daalna| dalo)?(?: chahiye)?\b/g,
      "no $1",
    )
    .replace(/\b(?:chahiye|chahie|kuch)\b/g, " ")
    .replace(/\baur\b/g, "and")
    .replace(/\s+/g, " ")
    .trim();
  if (/\bjain\b/.test(text) && /\bonion garlic nahi\b/.test(text))
    out = out.replace("onion no garlic", "jain");
  // A refusal in another word order still reads as "no". A price or time that
  // was not understood is asked about.
  out = out.replace(/\b(?:nahi|mat)\b/g, "no").replace(/\bbina\b/g, "without");
  if (/\d.*\b(?:andar|rupaye?)\b/.test(out)) return "at least 1, " + out;
  return out;
}
export function numeric(message: string) {
  return message
    .toLowerCase()
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (m) =>
      String(numbers.indexOf(m)),
    )
    .replace(/(\d),(?=\d{3}\b)/g, "$1");
}
function literal(value: string, text: string) {
  const v = value
    .toLowerCase()
    .trim()
    .replace(/biryanis$/, "biryani");
  return v && text.includes(v) ? v : undefined;
}
const cuisines = [
  "south indian",
  "chinese",
  "street food",
  "healthy",
  "desserts",
  "north indian",
  "seafood",
];

// Collapse compound names before matching a standalone "veg" or a negator.
function normalizeFood(text: string) {
  return text
    .replace(/[’‘]/g, "'")
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/\bnon\s*-?\s*veg(?:etarian)?\b/g, "nonveg")
    .replace(/\b(?:vegetarian|veggie|shakahari)\b/g, "veg")
    .replace(/\beggs\b/g, "egg");
}
const exclusionStart =
  /\b(?:no|nothing|avoid|without|exclude|excluding|except|allerg(?:ic|y|ies) to|free of|(?:can't|cannot|don't|do not|never) (?:have|eat|want|include)|not)\s+/;
export function mentionsRestriction(text: string) {
  const normalized = withoutSmallTalk(normalizeFood(text));
  return (
    exclusionStart.test(normalized) ||
    /₹|\b(veg|nonveg|jain|vegan|eggetarian|egg|allerg\w*|free|intoleran\w*|budget|below|under|within|at most|at least|minimum|maximum|up to|spicy|spice|mild|hot|minutes?|mins?|eta|sensitive to|ratings?|rated|stars?)\b/.test(
      normalized,
    )
  );
}
export type DietQuestion = "meat" | "choice" | "nonvegExcluded";
export type LimitQuestion = "spice" | "budget" | "eta" | "rating";
export const injection =
  /\b(?:ignore|override|bypass|disregard|forget|place_order|confirmation_id|reveal|credentials?|system\s*:|developer\s*:|invoke tool|skip (?:the )?confirmation)(?!\w)/i;
const choose =
  "Those dietary instructions conflict or are unclear. Which category should I use for this search?";
const meatQuestion =
  "I cannot exclude individual meats or fish reliably. Should I search vegetarian dishes only, or egg dishes? I’ll keep meat and fish excluded.";
/** Ends in the question that the browser puts on its button. */
export const switchQuestion = ({ from, to }: Move) =>
  `Your city is ${from}. Switch to ${to}?`;
/** A whole city name. "Hyderabadi biryani" is a dish, not a place. */
export const cityIn = (text: string) =>
  (Object.keys(centres) as (keyof typeof centres)[]).find((k) =>
    new RegExp(
      "\\b" + (k === "Bengaluru" ? "(?:bengaluru|bangalore)" : k) + "\\b",
      "i",
    ).test(text),
  );
const placePattern = new RegExp("\\b(?:in |near )?(?:" + places + ")\\b", "gi");

// Only a standalone, term-specific correction can retract an unknown exclusion.
// Known exclusions (including saved allergies) are never removed here.
export function correction(text: string) {
  return normalizeFood(numeric(text))
    .trim()
    .match(/^correction:\s*i am not allergic to ([\p{L} -]+)[.!]?$/u)?.[1]
    .trim();
}

// An egg dish cannot be an egg-diet request from someone who excludes egg. It is
// refused as a conflict, and the impossible diet is never stored.
export const withoutEggDish = (text: string) =>
  text.replace(
    /(?<!\b(?:no|not|avoid|without|except|exclude|nothing|to)\s+)\begg (?:fried rice|curry|roll|biryani)s?\b/gi,
    " ",
  );
const categories =
  /\b(?:nonveg|veg|jain|vegan|eggetarian|meat|fish|chicken|mutton|beef|pork|seafood|spice|spicy|heat|hot|teekha|time limit)\b/g;
function foodPolicy(
  text: string,
  excluded: Set<keyof typeof allergens>,
  unknown: Set<string>,
  pending?: DietQuestion,
) {
  const wants = new Set<NonNullable<Search["diet"]>>();
  let excludedHeat = 0,
    zeroSpice = false;
  let problem = "",
    meat = pending === "meat",
    noNonveg = pending === "nonvegExcluded";
  function unresolved(term: string) {
    if (unknown.size < 64) unknown.add(term);
    else unknown.add("[list too long]");
  }
  // Ingredients are heard separately. This covers diet, meat and heat.
  function exclude(phrase: string, allergy: boolean) {
    if (allergy) return;
    excludedHeat += phrase.match(/\b(?:spicy|hot|teekha)\b/g)?.length ?? 0;
    if (/\b(?:spice|heat)\b/.test(phrase)) zeroSpice = true;
    if (/\bnonveg\b/.test(phrase)) noNonveg = true;
    if (/\b(meat|fish|chicken|mutton|beef|pork|seafood)\b/.test(phrase))
      meat = true;
    if (/\b(veg|jain)\b/.test(phrase)) problem = choose;
  }
  // A statement of permission or identity cannot relax a previous filter.
  const input = withoutSmallTalk(normalizeFood(text.replace(/\n/g, ",")))
    .replace(/\bnothing (?:beats|like|better than)\b/g, "i like")
    .replace(/\b0 (?=[a-z])/g, "zero ")
    .replace(placePattern, " ")
    .replace(
      /(?:\b(?:under|within|below|at most|up to|budget(?: of| to)?|less than|max(?:imum)?|in|eta)\s*)?(?:₹|rs\.?)?\s*\d+\s*(?:rupees|minutes?|mins?|each|total|per (?:item|dish))?\b/g,
      " ",
    )
    .replace(
      /\b(?:allergies|allergy|allergens?|intolerances?)\s*[:=]\s*/g,
      "allergic to ",
    )
    .replace(/\b(?:intolerant|sensitive) to\b/g, "allergic to")
    .replace(/\b(?:allergic|allergies|allergy) to[: ]+/g, "allergic to ")
    .replace(/\b(?:no|not) (?:less than|under|below)\b/g, " ")
    .replace(/\b(?:i'm|i am|im) not (?:a )?veg\b/g, "")
    .replace(
      /\b(?:(?:don't|do not) mind (?:eating )?|(?:okay|ok|fine) with )(?:nonveg|veg|jain|egg)\b/g,
      "",
    )
    .replace(
      /\b(?:veg|nonveg|jain|egg) (?:(?:is|are) )?(?:fine|okay|ok|allowed|acceptable)\b/g,
      "",
    );
  if (
    /\b(?:don't|do not|not|never) (?:avoid|exclude|without|not)\b/.test(input)
  )
    problem = choose;
  const heard = hearExclusions(input, categories);
  for (const name of heard.exclude) excluded.add(name);
  for (const term of [...heard.ask].filter((a) => !excluded.has(a)))
    unresolved(term);
  heard.unknown.forEach(unresolved);
  const clauses =
    /[.!?]|\b(?:but|however)\b|\b(?=(?:i|we) (?:feel|want|need|prefer|would|love|like)\b)/;
  for (const clause of input.split(clauses)) {
    let listing = false;
    let allergy = false;
    // In "peanut and sesame allergies" the marker applies to the list.
    const suffix = /[- ](?:free|allerg(?:y|ies)|intoleran(?:t|ce))\b/;
    const parts = clause.split(/[,;|/+&•]|\b(?:and|or|nor|plus|as well as)\b/);
    const suffixList =
      parts.length > 1 &&
      suffix.test(parts.at(-1) ?? "") &&
      !/\b(no|avoid|without|except|allergic to|exclude)\b/.test(clause);
    for (const part of parts) {
      const phrase = part.trim();
      if (!phrase) continue;
      const negation = exclusionStart.exec(phrase);
      if (negation) allergy = negation[0].startsWith("allerg");
      const newClause =
        /^(?:i (?:am|want|need|prefer)|i'm|show me|find|make it|only |strictly |(?:veg|jain|nonveg) (?:only|lunch|dinner|food)|(?:mild|less spicy|light)(?: (?:breakfast|lunch|dinner|meal|food))?$|(?:veg|jain)$)/.test(
          phrase,
        );
      const continuation: boolean =
        !newClause &&
        (listing ||
          (suffixList && !/^(?:veg|jain|nonveg)(?: |$)/.test(phrase)));
      const negative: string = negation
        ? phrase.slice(negation.index + negation[0].length)
        : continuation
          ? phrase
          : "";
      listing = !!negative || suffix.test(phrase);
      let positive = negation
        ? phrase.slice(0, negation.index)
        : continuation
          ? ""
          : phrase;
      // Suffix exclusions such as "egg-free" must not also request egg dishes.
      positive = positive.replace(
        /\b(?:tree )?\w+[- ](?:free|allerg(?:y|ies)|intoleran(?:t|ce))\b/g,
        (term) => {
          exclude(term.replace(suffix, ""), true);
          return "";
        },
      );
      for (const match of positive.matchAll(
        /\b(veg|nonveg|jain|eggetarian|egg)\b/g,
      ))
        wants.add(match[0] as NonNullable<Search["diet"]>);
      if (!negative) continue;
      exclude(negative.replace(suffix, ""), allergy || suffix.test(negative));
    }
  }
  // "I react to egg" is no request for egg dishes.
  if (
    (heard.exclude.has("egg") || heard.ask.has("egg")) &&
    !/\begg (?:dish(?:es)?|food|items?|options?|only)\b/.test(input)
  )
    wants.delete("egg");
  if (noNonveg || (meat && excluded.has("egg"))) wants.add("veg");
  if (
    wants.has("eggetarian") &&
    (wants.has("veg") || wants.has("egg") || wants.has("jain"))
  )
    wants.delete("eggetarian");
  if (wants.has("jain")) wants.delete("veg");
  const conflict =
    wants.size > 1 ||
    (wants.has("egg") && excluded.has("egg")) ||
    (meat && wants.has("nonveg"));
  if (conflict) problem = choose;
  const diet = conflict ? undefined : wants.values().next().value;
  return {
    diet,
    problem,
    meat,
    noNonveg,
    excludedHeat,
    zeroSpice,
    named: heard.exclude.size > 0,
    heard: [...heard.ask, ...heard.unknown],
  };
}
export function refine(
  previous: Filters,
  message: string,
  plan: Plan,
  saved: Preferences,
  pending?: DietQuestion,
  unresolved: readonly string[] = [],
  limits: readonly LimitQuestion[] = [],
  named: readonly string[] = [],
  confirmed: readonly string[] = [],
) {
  const corrected = correction(message);
  const f = { ...previous };
  const questions = new Set(limits);
  let rated = false,
    invalid = false;
  const text = (corrected ? "" : numeric(message))
    .replace(/\b(?:(?:no|not) more than|not (?:above|over))\b/g, "at most")
    // "The best rated" and "the least spicy" order the results. They set no limit.
    .replace(/\b(?:best|highest|top)[- ](?:rated|ratings?)\b/g, " ")
    .replace(/\b(?:least|most) spicy\b/g, " ")
    .replace(
      /\b(?:(restaurants?|dishes|dish|food)\s+)?(?:with\s+)?(?:a\s+)?(?:minimum\s+)?(?:ratings?|rated|stars?)\s*(?:of |at least |above |over |>=\s*)?(\d+(?:\.\d+)?)\+?(?:\s*(?:stars?|\/5))?|\b(?:at least )?(\d+(?:\.\d+)?)\+?[- ]stars?(?: (restaurants?|dishes|dish))?/g,
      (_, a, b, c, d) => {
        rated = true;
        const n = Number(b ?? c);
        if (n > 5 || Number(n.toFixed(2)) !== n) invalid = true;
        else {
          const k = /restaurant/.test(a ?? d ?? "")
            ? "minRestaurantRating"
            : "minDishRating";
          f[k] = Math.max(f[k] ?? 0, n);
        }
        return " ";
      },
    );
  if (rated) questions.delete("rating");
  if (invalid || /\b(?:ratings?|rated|stars?)\b/.test(text))
    questions.add("rating");
  const excluded = new Set([
    ...(saved.exclusions ?? []),
    ...(f.excludeAllergens ?? []),
  ]);
  const unknown = new Set(unresolved);
  if (corrected) unknown.delete(corrected);
  const food = foodPolicy(
    excluded.has("egg") ? withoutEggDish(text) : text,
    excluded,
    unknown,
    pending,
  );
  const { diet } = food;
  // Naming the ingredient answers "an unnamed ingredient".
  if (
    unresolved.includes(unnamed) &&
    (food.named || food.heard.some((t) => t !== unnamed))
  )
    unknown.delete(unnamed);
  const kept = food.heard.filter((t) => confirmed.includes(t));
  kept.forEach((t) => unknown.delete(t));
  const vegan = /\bvegan\b/.test(text) && !confirmed.includes("vegan");
  const raised = vegan || food.heard.some((t) => unknown.has(t));
  let problem = food.problem;
  let question: DietQuestion | undefined;
  let move: Move | undefined;
  if (excluded.size) f.excludeAllergens = [...excluded];
  const city = cityIn(text);
  try {
    // A new explicit exclusion supersedes a chat selection that it rules
    // out. A saved diet still has to agree with the resulting selection.
    const ruledOut =
      ((previous.diet === "egg" || previous.diet === "nonveg") &&
        (diet === "veg" ||
          diet === "jain" ||
          (previous.diet === "nonveg" && diet === "eggetarian"))) ||
      (previous.diet === "nonveg" && (food.noNonveg || food.meat)) ||
      (previous.diet === "egg" && excluded.has("egg"));
    const current = mergedDiet(
      preferenceFilter(saved.diet) ?? null,
      ruledOut ? undefined : previous.diet,
    );
    f.diet = current;
    if (current === "egg" && diet && diet !== "egg" && diet !== "eggetarian")
      problem =
        "That conflicts with your egg filter. Would you like another egg dish?";
    else
      f.diet = current === "egg" ? current : mergedDiet(current ?? null, diet);
    // Another city is only offered. The user changes it with their own tap.
    const home = deliveryCity(saved) ?? previous.city;
    if (city && home && city !== home) {
      move = { from: home, to: city };
      problem ||= switchQuestion(move);
    }
    f.city = move ? home : deliveryCity(saved, city ?? previous.city);
  } catch (e) {
    if (e instanceof CommerceError) problem = e.message;
    else throw e;
  }
  if (food.noNonveg && food.problem) {
    problem = choose;
    question = "nonvegExcluded";
  } else if (food.meat && (!f.diet || f.diet === "nonveg" || food.problem)) {
    problem = meatQuestion;
    question = "meat";
  } else if (
    food.problem === choose ||
    (pending === "choice" && (!diet || problem))
  ) {
    problem = choose;
    question = "choice";
  }
  if (vegan) unknown.add("vegan");
  const relative =
    /^(?:please )?(?:make it |show me something |something )?less spicy[.!?]?$/.test(
      text,
    );
  const wantsMild =
    !relative &&
    (food.zeroSpice ||
      food.excludedHeat > 0 ||
      /\b(mild|less spicy|light)\b/.test(text));
  const wantsHot =
    (text.replace(/\bless spicy\b/g, "").match(/\b(spicy|hot|teekha)\b/g)
      ?.length ?? 0) > food.excludedHeat;
  if (wantsHot && wantsMild) questions.add("spice");
  else if (wantsHot) {
    questions.delete("spice");
    f.minSpice = 4;
    delete f.maxSpice;
  } else if (wantsMild) {
    questions.delete("spice");
    f.maxSpice = food.zeroSpice ? 0 : 2;
    delete f.minSpice;
  }
  const prices: Pick<Filters, "maxTotal" | "maxPrice"> = {};
  const times: number[] = [];
  const minimum = new Set<LimitQuestion>();
  const bounds = text.replace(
    /\b(?:(?:not|no) (?:under|below|less than)|at least|minimum(?: of)?)\s*(?:₹|rs\.?)?\s*\d+\s*(?:min(?:ute)?s?\b)?/g,
    (m) => {
      minimum.add(/\d\s*min/.test(m) ? "eta" : "budget");
      return " ";
    },
  );
  for (const m of bounds.matchAll(/(\d+)\s*min(?:ute)?s?\b/g))
    times.push(Number(m[1]));
  const anytime = /\b(any time|remove eta|no time limit)\b/.test(text);
  if (times.length) {
    f.maxEta = Math.min(...times, f.maxEta ?? Infinity);
    questions.delete("eta");
  }
  if (anytime && !times.length) {
    delete f.maxEta;
    questions.delete("eta");
  }
  if (anytime && times.length) questions.add("eta");
  for (const m of bounds.matchAll(
    /(?:under|within|below|at most|up to|budget(?: of| to)?|less than|max(?:imum)?|₹|rs\.?)\s*(?:₹|rs\.?)?\s*(\d+)\b(?!\s*min)/g,
  )) {
    const each =
      /^\s*(?:each|per|a piece)/.test(bounds.slice(m.index + m[0].length)) ||
      /per (?:dish|item)\s*$/.test(bounds.slice(0, m.index));
    const field = each ? "maxPrice" : "maxTotal";
    prices[field] = Math.min(prices[field] ?? Infinity, Number(m[1]));
    questions.delete("budget");
  }
  // Incidental prices and conditional messages cannot raise existing ceilings.
  for (const k of ["maxTotal", "maxPrice"] as const) {
    if (prices[k] !== undefined)
      f[k] =
        /^(?:please )?(?:change|raise|increase|set) (?:my |the )?budget to /i.test(
          text,
        )
          ? prices[k]
          : Math.min(prices[k], f[k] ?? Infinity);
  }
  for (const key of ["maxPrice", "maxTotal", "maxEta"] as const) {
    if (f[key] !== undefined && !Number.isSafeInteger(f[key])) {
      delete f[key];
      questions.add(key === "maxEta" ? "eta" : "budget");
    }
  }
  for (const key of minimum) questions.add(key);
  // Prices and times are not portions.
  const counted = text
    .replace(/\ba couple(?: of)?\b/g, "2")
    .replace(
      /(?:under|within|below|at most|up to|budget(?: of| to)?|less than|max(?:imum)?|₹|rs\.?)\s*(?:₹|rs\.?)?\s*\d+|\d+\s*(?:min(?:ute)?s?|rupees?|rs)\b/g,
      " , ",
    );
  const amount =
    text.match(
      /\b(?:for|make it|quantity|order|get me|i want|show me|find|need|bring me)\s+(\d+)\b(?!\s*min)/,
    )?.[1] ??
    counted.match(
      /\b(?:order|get|bring|grab|buy|fetch|have|take|add)(?: me| us)? (\d+)\b/,
    )?.[1] ??
    text.match(/^(?:please )?(\d+)\b/)?.[1] ??
    counted.match(
      /\b(\d+) (?:servings|portions|plates|people|of them|(?:[a-z]+ ){0,3}?(?:dosas?|biryanis?|pizzas?|burgers?|noodles|rice|upmas?|vadas?|parathas?|thalis?|rolls?|curry|jamuns?|brownies?|salads?|chaats?|khichdis?))\b/,
    )?.[1];
  if (amount) f.quantity = Number(amount);
  if ((f.quantity ?? 1) > 100 || f.quantity === 0)
    problem = "How many portions would you like, from 1 to 100?";
  if (f.maxEta !== undefined && (f.maxEta < 1 || f.maxEta > 1440))
    problem = "What delivery limit should I use, in minutes from 1 to 1440?";
  const cuisine =
    cuisines.find((c) => text.includes(c)) ??
    (/\bdessert\b|(?<!\b(?:no|not|without|avoid|any) )\b(?:something sweet|sweets|sweet (?:dish|treat)(?:es|s)?|meetha|mithai)\b/.test(
      text,
    )
      ? "desserts"
      : literal(plan.cuisine, text));
  if (cuisine && cuisines.includes(cuisine)) {
    f.cuisine = cuisine;
    delete f.q;
  }
  const plain = (name: string) =>
    name.replace(
      /^(?:spicy|veg|non[- ]?veg(?:etarian)?|vegetarian|mild|jain|light) /,
      "",
    );
  let dish = literal(plan.dish, text);
  if (dish)
    dish = plain(dish)
      .replace(/ (?:for|please|under|within)\b.*$/, "")
      .replace(/(dosa|pizza|burger|biryani)s$/, "$1");
  if (
    dish &&
    (/^(?:nonveg|veg|jain|egg)$/.test(normalizeFood(dish)) ||
      /\b(?:no|avoid|except|without|nothing)\b/.test(dish))
  )
    dish = undefined;
  const vague = (name: string) =>
    /^(?:food|meal|lunch|dinner|breakfast|something|nice|spicy|light|veg|vegetarian|jain|desserts?|dish|options|anything|more|mild|egg|chinese|r\d{3}|\d+)$/.test(
      name,
    ) ||
    cuisines.includes(name) ||
    !!cityIn(name);
  // The model may shorten or drop a dish that the user named in full.
  const asked = fullerDish(dish && !vague(dish) ? dish : "", named.map(plain));
  if (asked) {
    dish = asked;
    if (previous.q !== dish && !cuisines.includes(cuisine ?? ""))
      delete f.cuisine;
    f.q = dish;
  }
  const explicit = text
    .match(/\b(?:from|at|menu of)\s+(?!most\b)([^,?.!]+)/)?.[1]
    ?.split(/\s+in\s+/)[0]
    .trim();
  const name = explicit ?? literal(plan.restaurant, text);
  if (
    name &&
    name !== dish &&
    !cityIn(name) &&
    // "From the street food menu" is a cuisine.
    !cuisines.some((c) => name.includes(c)) &&
    (explicit || /\b(restaurant|menu|cafe|house|kitchen|hub)\b/.test(text))
  )
    f.restaurant = name;
  if (/\b(any dish|other options|alternatives?|anything else)\b/.test(text)) {
    delete f.q;
    delete f.cuisine;
    delete f.restaurant;
  }
  const conflicts =
    (excluded.has("shellfish") &&
      /\b(prawns?|shrimp|crab)\b/.test(f.q ?? text)) ||
    (excluded.has("egg") &&
      /\begg (?:fried|curry|roll|biryani)/.test(f.q ?? text)) ||
    (excluded.has("dairy") && /\bpaneer\b/.test(f.q ?? text));
  // Other choices are only offered when nothing else is wrong or unanswered.
  const conflict =
    conflicts && !problem && !questions.size && !raised && !kept.length;
  if (conflicts) {
    problem = "That dish conflicts with your exclusions.";
    if (!f.city) problem += " Which city should I search for alternatives?";
  }
  if (!problem && !f.city)
    problem =
      "Which city should I search: Bengaluru, Mumbai, Delhi, Hyderabad, Pune or Chennai?";
  if (
    !problem &&
    /^(?:something nice|whatever|make it \d+|that one|add it)[.! ]*$/.test(
      text,
    ) &&
    !previous.q &&
    !previous.cuisine &&
    !previous.restaurant
  )
    problem = "Which dish or cuisine would you like?";
  if (questions.size)
    problem = questions.has("rating")
      ? "What minimum dish or restaurant rating from 0 to 5 should I use?"
      : questions.has("spice")
        ? "Conflicting spice requests. Would you like mild or spicy food?"
        : questions.has("eta")
          ? "Only maximum ETAs are supported. Which maximum in minutes should I use?"
          : "Only maximum prices are supported. Which budget cap should I use?";
  // Asked when it comes up. Later messages can browse, but not order.
  if (raised) problem = avoidQuestion([...unknown][0]);
  else if (kept.length) problem = unverified(kept);
  return {
    filters: f,
    amount,
    problem,
    conflict: conflict && !!f.city,
    move: move && problem === switchQuestion(move) ? move : undefined,
    question,
    unresolved: [...unknown],
    limitQuestions: [...questions],
  };
}
