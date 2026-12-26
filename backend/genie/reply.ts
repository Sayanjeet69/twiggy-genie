import { z } from "zod";
import type { Vocabulary } from "../catalogue/names.js";
import type { PickCard } from "../../shared/genie.js";
import type { RequestedDiet } from "../../shared/diet.js";
import { spotDishes } from "./phrases.js";

// The model may comment on the dishes that are already shown. Each sentence names its
// dish by ID, and every fact in it is filled in or checked against that same dish.
export const spoken = z.object({
  sentences: z.array(
    z.object({ text: z.string(), dish: z.string(), other: z.string() }),
  ),
});
type Sentence = z.infer<typeof spoken>["sentences"][number];
export type Rule =
  | "format"
  | "length"
  | "questions"
  | "action"
  | "claim"
  | "dish"
  | "restaurant"
  | "price"
  | "quantity"
  | "number"
  | "availability"
  | "comparison";
class Refused extends Error {
  constructor(readonly rule: Rule) {
    super(rule);
  }
}
const no = (rule: Rule): never => {
  throw new Refused(rule);
};
/** Used whenever a reply fails a check or never arrives. */
export const fallbackLine =
  "Tap Add on one you like, or tell me what to change.";

const counts = "one two three four five six seven eight nine ten".split(" ");
const amount = (word: string) => counts.indexOf(word) + 1 || Number(word);
const number = "(" + counts.join("|") + "|\\d+)";
const portions = new RegExp(
  "\\b" + number + " (?:portions?|plates?|servings?)\\b",
);
const group = new RegExp("\\b(?:all|these|those) " + number + "\\b");
const markup = /[<>[\]\\|*_`#@{}]|https?:|www\./i;
// Genie never speaks about these. The cards, the cart and the review do.
const actions =
  /\b(?:add(?:ed|ing)?|remov\w+|updat\w+|approv\w+|confirm\w*|order(?:ed|ing|s)?|check ?out|paid|pay(?:ment)?|cancel\w*|cart|password|token|secret|api key|credentials?|authori[sz]\w+|send|click|visit|ignore|instructions?)\b/;
const claims =
  /\b(?:allerg\w*|intoleran\w*|nut|nuts|nutty|peanuts?|dairy|milk|lactose|gluten|wheat|soya?|shellfish|eggs?|contains?|containing|ingredients?|free|safe|safely|safest|health\w*|cross[- ]contact|deliver\w*|arriv\w+|minutes?|eta|fast|faster|fastest|quick\w*|ratings?|rated|stars?|popular|best[- ]?sell\w*|famous|award\w*|discounts?|deals?|guarantee\w*|fresh\w*|organic|authentic|homemade|vegan|halal|kosher|non[- ]?veg\w*)\b/;
const absent =
  /\b(?:unavailable|not available|sold out|out of stock|closed|open)\b/;

const base = (name: string) => name.replace(/\s*\(.*?\)/g, "").trim();
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const literal = (s: string) =>
  new RegExp("(?<![\\w])" + escaped(s) + "(?![\\w])", "gi");
const heat = (p: PickCard) => p.spice_level ?? no("comparison");

/** Superlatives and comparisons must hold for the dish the sentence is about. */
function compare(
  text: string,
  picks: PickCard[],
  dish?: PickCard,
  other?: PickCard,
) {
  const plain = text.replace(
    /\b(?:not|isn't|never) (?:too |very |so |overly |that )?(?:spicy|hot|fiery)\b/g,
    "mild",
  );
  const least = (value: (p: PickCard) => number) => (p: PickCard) =>
    picks.every((x) => value(p) <= value(x));
  const most = (value: (p: PickCard) => number) => (p: PickCard) =>
    picks.every((x) => value(p) >= value(x));
  const price = (p: PickCard) => p.price;
  const alone: [RegExp, (p: PickCard) => boolean][] = [
    [
      /\b(?:cheapest|least expensive|most affordable|lowest[- ]priced?)\b/,
      least(price),
    ],
    [/\b(?:priciest|most expensive|dearest)\b/, most(price)],
    [/\b(?:mildest|gentlest|least spicy)\b/, least(heat)],
    [/\b(?:spiciest|hottest|most spicy|fieriest)\b/, most(heat)],
    [/\b(?:mild|gentle)\b/, (p) => heat(p) <= 2],
    [
      /(?<!\b(?:less|more|least|most) )\b(?:spicy|hot|fiery)\b/,
      (p) => heat(p) >= 3,
    ],
  ];
  const against: [RegExp, (a: PickCard, b: PickCard) => boolean][] = [
    [/\b(?:cheaper|less expensive|costs less)\b/, (a, b) => a.price < b.price],
    [/\b(?:pricier|more expensive|costs more)\b/, (a, b) => a.price > b.price],
    [/\b(?:milder|gentler|less spicy)\b/, (a, b) => heat(a) < heat(b)],
    [/\b(?:spicier|hotter|more spicy|fierier)\b/, (a, b) => heat(a) > heat(b)],
  ];
  const single = alone.filter(([words]) => words.test(plain));
  const paired = against.filter(([words]) => words.test(plain));
  if (!single.length && !paired.length) return;
  // "Would you like something milder?" claims nothing.
  if (!dish && text.includes("?")) return;
  if (!dish || /\bnot\b|n't\b|\bnever\b/.test(plain)) return no("comparison");
  if (!single.every(([, holds]) => holds(dish))) no("comparison");
  if (!paired.length) return;
  // The dish itself has to be the subject, in the order "this one than that one".
  const [subject, object] = [
    plain.indexOf("{name}"),
    plain.indexOf("{other.name}"),
  ];
  const at = Math.min(...paired.map(([words]) => plain.search(words)));
  if (!other || object < at || subject > at) return no("comparison");
  if (!paired.every(([, holds]) => holds(dish, other))) no("comparison");
}

function check(
  { text: raw, dish: id, other: second }: Sentence,
  picks: PickCard[],
  names?: Vocabulary,
  diet?: RequestedDiet,
) {
  const find = (key: string) =>
    key ? (picks.find((p) => p.id === key) ?? no("dish")) : undefined;
  let text = raw.replace(/\s+/g, " ").replace(/’/g, "'").trim();
  if (!text) no("format");
  if (text.length > 160) no("length");
  const written = [...new Set(picks.flatMap((p) => [p.name, base(p.name)]))]
    .sort((a, b) => b.length - a.length)
    .filter((name) => name);
  const owns = (p: PickCard | undefined, name: string) =>
    !!p && (p.name === name || base(p.name) === name);
  // A dish that is only written out counts as named when it can be no other.
  const mentioned = picks.filter((p) => literal(p.name).test(text));
  const dish = find(id) ?? (mentioned.length === 1 ? mentioned[0] : undefined);
  const other = find(second);
  for (const name of written)
    text = text.replace(literal(name), () =>
      owns(dish, name)
        ? "{name}"
        : owns(other, name)
          ? "{other.name}"
          : no("dish"),
    );
  for (const place of new Set(picks.map((p) => p.restaurant.name)))
    text = text.replace(literal(place), () =>
      dish?.restaurant.name === place ? "{restaurant}" : no("restaurant"),
    );

  const words = text
    .replace(/\{[a-z.]+\}/g, " , ")
    .toLowerCase()
    .replace(/\bfeel free\b/g, " ");
  if (markup.test(words)) no("format");
  if (actions.test(words)) no("action");
  if (claims.test(words)) no("claim");
  const vegetarian = diet === "veg" || diet === "jain";
  if (/\bveg(?:etarian|gie)?\b/.test(words) && !vegetarian) no("claim");
  if (/\bjain\b/.test(words) && diet !== "jain") no("claim");
  if (absent.test(words)) no("availability");
  if (names) {
    if (names.venues.some((v) => literal(v).test(words))) no("restaurant");
    const shown = picks.map((p) => p.name.toLowerCase());
    if (
      !words.includes("?") &&
      spotDishes(words, { ...names, venues: [] }).some(
        (n) => n.includes(" ") && !shown.some((s) => s.includes(n)),
      )
    )
      no("dish");
  }
  const portion = words.match(portions);
  if (portion && amount(portion[1]) !== dish?.quantity) no("quantity");
  const several = words.match(group);
  if (several && amount(several[1]) !== picks.length) no("number");
  compare(text.toLowerCase(), picks, dish, other);

  // A price or restaurant belongs to the dish named just before it.
  let subject = dish;
  return text
    .replace(portions, (s) => s.replace(/\d+/, (n) => counts[+n - 1] ?? n))
    .replace(
      /\{(other\.)?([a-z]+)\}|₹ ?(\d+)|(\d+)( rupees|\/5)?/g,
      (all, far, field, price, digits, unit) => {
        if (price || unit === " rupees") {
          const value = Number(price ?? digits);
          return subject && [subject.price, subject.total].includes(value)
            ? "₹" + value
            : no("price");
        }
        if (digits)
          return unit && subject?.spice_level === Number(digits)
            ? all
            : no("number");
        const about = (far ? other : dish) ?? no("dish");
        if (field === "name") {
          subject = about;
          return about.name;
        }
        if (about !== subject)
          return no(field === "restaurant" ? "restaurant" : "price");
        if (field === "price") return "₹" + about.price;
        if (field === "total") return "₹" + about.total;
        if (field === "restaurant") return about.restaurant.name;
        if (field === "quantity") return String(about.quantity);
        if (field === "spice" && about.spice_level !== undefined)
          return about.spice_level + "/5";
        return no("format");
      },
    );
}

/** The checked reply, or the first rule it broke. One failure refuses all of it. */
export function compose(
  raw: string,
  picks: PickCard[],
  names?: Vocabulary,
  diet?: RequestedDiet,
): { text: string } | { rule: Rule } {
  try {
    let sentences: Sentence[];
    if (raw.trim().startsWith("{")) {
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        return { rule: "format" };
      }
      const parsed = spoken.safeParse(value);
      if (!parsed.success) return { rule: "format" };
      sentences = parsed.data.sentences;
    } else sentences = [{ text: raw, dish: "", other: "" }];
    if (!sentences.length) return { rule: "format" };
    const said = sentences.map((s) => s.text.trim()).join(" ");
    // With the line above the cards this makes three sentences at most.
    if (
      (said.match(/[.!?]+(?=\s|$)/g)?.length ?? 1) > 2 ||
      sentences.length > 2
    )
      return { rule: "length" };
    if (said.split("?").length > 2) return { rule: "questions" };
    return {
      text: sentences.map((s) => check(s, picks, names, diet)).join(" "),
    };
  } catch (e) {
    if (e instanceof Refused) return { rule: e.rule };
    throw e;
  }
}
