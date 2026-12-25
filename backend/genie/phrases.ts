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
export function namedDish(message: string) {
  const text = withoutSmallTalk(message.toLowerCase().replace(/[’‘]/g, "'"));
  // Words after an exclusion may belong to it, so they are never a request.
  const wanted = text.split(excluding)[0];
  return (wanted.match(dish) ?? []).reduce(
    (best, name) => (name.length > best.length ? name : best),
    "",
  );
}
