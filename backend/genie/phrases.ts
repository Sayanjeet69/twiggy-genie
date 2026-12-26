import { words, type Vocabulary } from "../catalogue/names.js";

// Everyday negatives such as "no thanks" are not exclusions. Only these complete
// phrases are ignored, and only before a clear boundary. Anything else that follows
// "no", "not" or "without" still reaches the exclusion parser.
const modifiers = "(?:particular |specific |special |real )?";
const phrase = [
  "no " +
    modifiers +
    "(?:thanks?|thank you|thx|problems?|rush|hurry|worries|worry|need|idea|clue|preferences?|issues?|matter|doubt|more|cuisine|dish)",
  "nothing (?:else|more|now|yet|much|fancy|special|specific|particular|in particular)",
  "not (?:right now|now|yet|today|tonight|really|sure|hungry|interested|necessary|needed|important|bad|at all|at the moment|this time|for now|(?:this|that|it)(?: (?:one|1))?|a (?:problem|big deal))",
  "(?:don't|do not) (?:want|need|have) (?:anything(?: else)?|any more|anymore|that|this|it|to order(?: (?:now|yet|anything))?|(?:a |any )?" +
    modifiers +
    "preferences?)",
  // Only about what is on screen. A named food after these words is still an exclusion.
  "not (?:really )?(?:feeling|in the mood for) (?:this|that|it|these|those|(?:any|either) of (?:these|those))",
  "without (?:any )?(?:rush|hurry|problems?|issues?)",
].join("|");
const trailing = "(?: (?:at all|for now|right now|yet|please|thanks))*";
// Words that can start an ordinary next clause without punctuation. Food and diet
// words are left out on purpose: "no more nonveg" is an exclusion.
const next =
  "(?:then|please|show|find|get|give|make|add|remove|i|i'm|i'll|i'd|let|let's|what|which|how|can|could|(?:if|whether) (?:i'm|i am|im) (?:allergic|intolerant|sensitive))\\b";
const joined =
  "(?:and|but|just|or) (?:(?:" +
  next +
  ")|(?:no|not|nothing|without|avoid|allerg\\w*)\\b)";
const stop = "$|[,;:.!?)]";
const boundary = "(?=\\s*(?:" + stop + "|" + next + "|" + joined + "))";
// "Nothing else, peanuts" may still be a list. Leave it to the exclusion parser.
const label =
  "(?:peanuts?|groundnuts?|(?:tree )?nuts?|gluten|wheat|soya?|dairy|milk|lactose|shellfish)";
const notList =
  "(?!\\s*[,;:]?\\s*(?:(?:and|or|but|just|only|maybe|except) )*" +
  label +
  "\\s*(?:$|[,;.!?]|and\\b|or\\b))";
const talk = new RegExp(
  "\\b(?:(?:" +
    phrase +
    ")" +
    trailing +
    boundary +
    // Only these are clear without punctuation, as in "no rush veg dosa".
    "|no (?:rush|hurry|worries)(?=\\s+(?:veg|jain|spicy|mild|something)\\b)" +
    "|nothing(?=\\s*(?:" +
    stop +
    ")))" +
    notList,
  "g",
);
const hedged = /\b(?:maybe|might|perhaps|possibly|i think)\b/;
// A plain "no allergies" adds nothing, and saved allergies stay. With any
// qualifier or a bare extra term it could name one, so it is left to pause.
const noAllergies =
  /\b(?:no|not have|don't have)(?: any)?(?: (?:known|food|dietary|other|special|more))* (?:allerg(?:y|ies)|intolerances?|restrictions?|requirements?)\b(?=\s*(?:$|[,;.!?]|and (?:no|i|i'm|show|find)\b))(?!\s*[,;.!?]\s*[a-z-]+\s*(?:$|[,;.!?]|and\b|or\b))/g;
const qualified =
  /\b(?:but|except|excluding|only|just|other than|apart|besides|though|however|unless|maybe|might|perhaps|possibly|i think)\b/;

/** Expects lower-case text with straight apostrophes. */
export function withoutSmallTalk(text: string) {
  const plain = qualified.test(text) ? text : text.replace(noAllergies, " ");
  return hedged.test(plain) ? plain : plain.replace(talk, " ");
}
/** The whole message is an everyday negative, so there is nothing to act on. */
export function isSmallTalk(text: string) {
  const clean = text.toLowerCase().replace(/[’‘]/g, "'").trim();
  if (/^(?:no|nope|nah)[.!]*$/.test(clean)) return true;
  const rest = withoutSmallTalk(clean);
  return (
    rest !== clean &&
    !rest
      .replace(
        /\b(?:i'm|i've|i|im|am|have|it's|that's|there's|ok|okay|thanks|thank you|thx|for now|all good|sorry)\b/g,
        " ",
      )
      .replace(/[\s,;:.!?]+/g, "")
  );
}

const verbWords =
  "(?:order(?:ing)?|buy(?:ing)?|get me|place|placing|add(?:ing)?|checkout|mangwa\\w*)";
const linking =
  "(?:(?:ready|going|planning|looking|trying|want(?:ing)?|need|about|to|please|just|actually|place|an|the|my|any|you|me|have|ever) )";
/** "Don't order anything", "not ready to order yet" and "no order karo". */
export const declined = new RegExp(
  "\\b(?:don't|dont|do not|no|not|never|won't|stop)\\s+" +
    linking +
    "{0,4}" +
    verbWords +
    "\\b[^,.;!?]*",
  "g",
);

// Used only when no model can name the dish. A longer name wins.
const dishes = [
  "(?:hyderabadi )?(?:chicken |mutton |paneer |egg |dum )?biryani",
  "(?:mysore )?(?:masala )?dosa",
  "(?:egg |schezwan |veg )?fried rice",
  "(?:jeera |lemon )rice",
  "paneer (?:butter masala|tikka(?: salad)?)",
  "(?:kadai |chilli )?paneer",
  "(?:butter |chettinad |kung pao |grilled )?chicken(?: (?:kathi roll|bowl|curry|tikka))?",
  "(?:prawn|egg|fish|crab|mutton) (?:curry|masala|fry|roll)",
  "kathi roll",
  "idli(?: sambar)?",
  "medu vada",
  "vada pav",
  "pav bhaji",
  "(?:bhel|pani) puri",
  "(?:aloo )?paratha",
  "chole bhature",
  "dal makhani",
  "rogan josh",
  "(?:hakka )?noodles",
  "manchurian",
  "(?:quinoa )?salad",
  "(?:sprouts )?chaat",
  "(?:rava )?upma",
  "(?:millet )?khichdi",
  "gulab jamun",
  "rasmalai",
  "(?:fruit )?custard",
  "(?:chocolate )?brownie",
  "(?:peanut )?chikki",
  "dabeli",
  "thali",
  "pizza",
  "burger",
  "pasta",
  "momo",
  "prawn",
  "fish",
  "mutton",
].join("|");
const dish = new RegExp("\\b(?:" + dishes + ")(?=s?\\b)", "g");
const excluding =
  /\b(?:no|not|nothing|avoid|without|exclud\w*|except|allerg\w*|intoleran\w*|don't|do not|can't|cannot|never|other than|instead of)\b/;
// "Not ready to order yet, just looking at dosas" still names a dish.
const plainText = (message: string) =>
  withoutSmallTalk(
    message.toLowerCase().replace(/[’‘]/g, "'").replace(declined, " "),
  );
export function namedDish(message: string) {
  const text = plainText(message);
  // Words after an exclusion may belong to it, so they are never a request.
  const wanted = text.split(excluding)[0];
  return (wanted.match(dish) ?? []).reduce(
    (best, name) => (name.length > best.length ? name : best),
    "",
  );
}

const singular = (word: string) =>
  /[^s]s$/.test(word) && word.length > 3 ? word.slice(0, -1) : word;
const spaced = (name: string) =>
  " " + words(name).map(singular).join(" ") + " ";
/**
 * Catalogue dish names, or parts of them, that the message asks for. Longest first
 * at each position. A single word counts only if it ends a dish name, like "biryani".
 */
export function spotDishes(message: string, { dishes, venues }: Vocabulary) {
  const text = plainText(message)
    // As above, nothing after an exclusion is a request.
    .split(excluding)[0]
    .replace(
      new RegExp("\\b(?:" + (venues.join("|") || "(?!)") + ")\\b", "g"),
      ",",
    )
    .replace(/\b(?:from|at|menu of)\s[^,;.?!]+/g, ",")
    // Heat is a separate filter and may stand between the words of a name.
    .replace(/\b(?:less |extra |very )?(?:spicy|mild|hot|teekha)\b/g, " ");
  const names = dishes.map((name) => ({
    raw: name.split(" "),
    key: spaced(name),
  }));
  const found = new Set<string>();
  for (const part of text.split(/[,;.?!&/]|\b(?:and|or|with)\b|\d+/)) {
    const said = words(part).map(singular);
    // Names side by side are one dish, such as a "chicken fried rice" that nobody
    // sells. It must not turn into some other fried rice.
    let joined: string[] = [];
    const finish = () => {
      if (joined.length) found.add(joined.join(" "));
      joined = [];
    };
    let i = 0;
    while (i < said.length) {
      let size = said.length - i;
      for (; size > 0; size--) {
        const run = " " + said.slice(i, i + size).join(" ") + " ";
        const name = names.find(({ key }) =>
          size > 1 ? key.includes(run) : key.endsWith(run),
        );
        if (!name) continue;
        const before = name.key.slice(0, name.key.indexOf(run)).split(" ");
        const from = size > 1 ? before.length - 1 : name.raw.length - 1;
        joined.push(...name.raw.slice(from, from + size));
        break;
      }
      if (!size) finish();
      i += Math.max(1, size);
    }
    finish();
  }
  return [...found];
}
/** Restores the words a planned dish lost. Never guesses between several dishes. */
export function fullerDish(planned: string, named: readonly string[]) {
  if (!planned)
    return named.reduce(
      (best, name) => (words(name).length > words(best).length ? name : best),
      "",
    );
  const key = spaced(planned);
  const same = named.find((name) => spaced(name) === key);
  if (same) return same;
  const fuller = named.filter((name) => spaced(name).includes(key));
  return fuller.length === 1 ? fuller[0] : planned;
}
