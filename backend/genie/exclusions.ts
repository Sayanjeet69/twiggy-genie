import type { Search } from "../catalogue/query.js";

type Allergen = Search["excludeAllergens"][number];
export const allergens: Record<Allergen, RegExp> = {
  peanut: /\b(peanuts?|groundnuts?|moongfali|nuts?)\b/g,
  tree_nut:
    /\b(tree[ _-]?nuts?|nuts?|almonds?|cashews?|walnuts?|pistachios?|hazelnuts?|pecans?|kaju|badam|pista|akhrot)\b/g,
  gluten: /\b(gluten|wheat|maida|atta)\b/g,
  egg: /\b(eggs?|anda|ande)\b/g,
  soy: /\b(soy|soya|soybeans?|tofu)\b/g,
  dairy: /\b(dairy|milk|lactose|cheese|paneer|butter|doodh|dahi|curd|ghee)\b/g,
  shellfish: /\b(shellfish|prawns?|shrimps?|crabs?|lobsters?|jhinga)\b/g,
};
const names = Object.keys(allergens) as Allergen[];
export const isAllergen = (term: string): term is Allergen =>
  names.includes(term as Allergen);
const labelsOf = (text: string) =>
  names.filter((name) => text.search(allergens[name]) >= 0);

/** Something to avoid was announced without a name. */
export const unnamed = "an unnamed ingredient";

const list = (text: string) => new Set(text.trim().split(/\s+/));
// Ordinary words, by word class. None of them can be eaten, so none can be an
// exclusion. A word that is missing here is asked about, never dropped.
const ordinary = list(`
  a an the this that these those some any every each all both either neither none no not nor never such same other another
  i me my mine myself we us our ours you your yours yourself u he him his she her hers it its they them their theirs who whom whose which what whatever whichever
  one ones anyone someone everyone nobody anybody somebody everybody anything something everything nothing else thing things stuff kind kinds sort type types bit lot lots few many much more most less least enough plenty couple
  in on at to of for from by with without within into onto out off over under up down about around between through during before after until since near inside outside along across against per via top
  and or but if then than so because as while when where why how whether though although however unless otherwise also too plus instead anyway besides
  is am are was were be been being do does did done doing have has had having can could will would shall should may might must need ought gonna wanna gotta got get gets getting
  aren isn wasn weren don doesn didn haven hasn hadn couldn won wouldn shan shouldn mustn needn ain dont doesnt didnt cant cannot wont isnt arent wasnt havent hasnt wouldnt couldnt shouldnt mustnt im ive id ill its thats whats lets theres
  um uh umm uhh hmm hm er erm ah oh ohh eh huh mm like well okay ok yeah yep yes yup nah nope hey hi hello please pls plz thanks thank sorry actually basically literally really honestly seriously obviously probably maybe perhaps possibly definitely certainly surely totally absolutely exactly simply just only even still yet already again ever always usually often sometimes rarely once twice now today tonight tomorrow yesterday later soon currently lately recently very quite rather pretty fairly almost nearly somewhat whatsoever course sadly unfortunately luckily hopefully personally generally frankly especially particularly strictly completely entirely together apart away back here there anywhere somewhere everywhere nowhere forward ago
  know mean guess think thought believe feel feels felt feeling say says said saying tell tells told ask asks asked see sees saw seen look looks looking seem seems want wants wanted love loves hate hates prefer wish hope care mind try tries tried let make makes making made give gives giving given gave take takes taking taken took put puts putting come comes coming came go goes going gone went keep keeps keeping kept leave show shows find found pick choose chose decide suggest recommend order orders bring send add remove change check call called calling use using used work works start stop finish wait hurry happen matter depend help eat eats eating eaten ate drink drinks drinking drank consume consumes contain contains containing include includes including serve serves avoid avoids avoiding skip exclude excludes excluding except allow allowed handle tolerate stand digest touch enjoy taste tastes smell break breaks breaking react reacts reacting agree disagree bother bothers cause causes trigger triggers upset upsets hurt hurts itch itches swell swells swelling live lives buy pay spend cost hold sit sits remember forget listen understand repeat place browse surprise starve starving steer clear cut ensure sure stay stays sleep crave craving
  good great nice fine best better bad badly worse worst awful terrible horrible weird strange wrong right correct true happy sad tired hungry thirsty sick ill unwell allergic intolerant sensitive safe unsafe dangerous serious severe deadly mild big bigger large small smaller little tiny huge long short quick quickly fast slow slowly early late new old different similar similarly easy hard simple cheap cheaper expensive pricey costly heavy heavier light lighter full half whole extra far close closer available possible impossible important urgent first second third last next previous main same special particular certain picky fussy fancy boring interesting famous popular filling oily greasy crispy crunchy hungry open closed busy ready free able high low strong
  idea ideas clue problem problems issue issues trouble reason reasons rush worry worries chance way ways choice choices option options preference preferences question questions answer answers point time times minute minutes min mins hour hours day days night week weekend morning afternoon evening moment while money cash price prices budget rupees rs rupee discount offer deal delivery address restaurant restaurants place places cart menu list search city area home house office work lunch dinner breakfast brunch meal meals food foods dish dishes item items portion portions plate plates serving servings people person persons guest guests kid kids child children baby son daughter wife husband partner spouse mother mom mum mummy father dad papa brother sister friend friends family boss colleague roommate doctor doctors dr someone reaction reactions allergy allergies allergen allergens intolerance intolerances ingredient ingredients trace traces cross contact contamination rash hives throat stomach tummy skin health medical condition life mood fan case part side whatsoever name names word words genie twiggy app bro dude man guys sir madam
  heartburn doubt household wild button press pays favourite favorite double overthink involved honest end ends ended ending hospital kill kills die dies dead beat beats meeting meetings rid year years month months birthday party event guest movie school college gym train traffic rain raining weather road street door gate bell phone number account profile card payment pin code detail details info information mistake error plan plans planning story truth joke fun luck god damn wow cool perfect awesome amazing lovely lazy bored excited worried afraid scared careful aware fond keen strict religious personal medical normal usual regular actual total general body head life world country town village
  read write written sent hear hears heard talk talks talking speak speaks speaking listening showed showing turn turned move moved run running walk walking drive driving travel travelling sleep sleeping woke wake watch watching play playing study studying learn meet met join joined opened closes closed lose lost win won pass passed fail failed cancel cancelled finished begin began started starting stopped quit follow followed brought carry carried held throw threw catch caught broke broken fix fixed save saved share shared sharing send reach reached return returned visit visited grow grew born raised diagnosed told liked loved hated ordered added removed used tasted smelled served included contained avoided noticed realised realized discovered found suffer suffers suffering struggle manage managed cope survive swear promise appreciate apologise bear risk risks risky
  based related friendly banned forbidden limits regardless
  arrive arrives arriving arrived deliver delivers delivering delivered eligible cheapest
  peeta peeti peete peena piya milega milegi milta milti dekho dekhte dekhna dekh sakta sakti sakte pada padta rakho hatao nikalo wapas zaroorat zaroor tabiyat kharab bimar pet jata jati jaata hoti
  two three four five six seven eight nine ten zero
  mujhe mujhko mai main mein mera meri mere hum hume humko hamein hamare aap aapko tum tumhe tu wo woh ye yeh us uss is iss inn unn ko ka ki ke se ne par pe tak wala wali wale hai hain ho hu hoon hun tha thi the hoga hogi hona hota hoti hote kar karo karna karte karta karti kya kyu kyun kaise kab kahan kaun kitna kitne kuch kuchh koi sab sabhi bas bhi hi na naa nahi nahin nhi mat bina aur ya lekin magar par agar toh phir fir abhi aaj kal yaar yar bhai bhaiya ji haan han acha accha achha accha thik theek bahut bohot zyada jyada thoda thodi kam bilkul sirf matlab samajh samjha aa aaya aata raha rahi rahe lag laga lagi lagta lagti chahiye chahie chaiye chahta chahti dena dedo dijiye dikhao dikha dikhana batao bata bolo bol lao mangao manga daalna dalna daalo dalo khana khane khao khau khaun khata khati khate khaya khaenge khayenge pasand pata chal chalega chalegi chalta chalo bhook bhookh lagi cheez cheezein cheeze wahi yahi andar bahar jaldi pehle baad liye saath sath waise shayad pareshani dikkat problem
`);
/** True for a word that cannot name an ingredient. */
function plain(word: string) {
  const base = word
    .replace(/n't$/, "n")
    .replace(/'(?:s|re|ll|ve|d|m|all|em)?$/, "");
  if (!base || /^[\d'_-]+$/.test(base) || ordinary.has(base)) return true;
  // Other forms of the same word, except those that are food.
  if (/ss$|^(?:stuffing|leaves)$/.test(base)) return false;
  const stem = /^(.{3,}?)(?:s|es|ed|ing|ly)$/.exec(base)?.[1];
  return !!stem && (ordinary.has(stem) || ordinary.has(stem + "e"));
}
export { plain as isOrdinary };
// Common real ingredients, for mentions without a clear "no" or "avoid".
const ingredient =
  /^(?:sesame|til|mustard|sarson|rai|onions?|pyaa?z|kanda|garlic|leh?sun|lahsun|ginger|adrak|coriander|dhaniya|cilantro|mushrooms?|coconuts?|nariyal|tomato(?:es)?|tamatar|potato(?:es)?|aloo|brinjals?|eggplants?|baingan|kiwis?|bananas?|mango(?:es)?|strawberr(?:y|ies)|pineapples?|corn|maize|msg|ajinomoto|capsicums?|cabbage|cauliflower|gobi|spinach|palak|chickpeas?|chana|lentils?|dal|peas|matar|jackfruit|kathal|honey|gelatin|jaggery|sugar|yeast|oats|celery|lupin|sulphites?|sulfites?|cinnamon|cumin|jeera|hing|asafoetida|fenugreek|methi|cardamom|elaichi|cloves?|saffron|cocoa|chocolate|coffee|alcohol|vinegar|lemons?|limes?|oranges?|papaya|grapes?|apples?|avocados?|cucumbers?|carrots?|beetroots?|okra|bhindi|tamarind|imli|mint|pudina|raisins?|mayo|mayonnaise|chill?i(?:es)?|mirchi|pepper|buckwheat|barley|rye|beans?|rajma)$/;
const plate =
  /\b(?:dosas?|idlis?|vadas?|biryanis?|curry|curries|pizzas?|burgers?|rolls?|thalis?|masala|tikka|noodles|rice|sandwich(?:es)?|soups?|samosas?|naans?|rotis?|kebabs?|chikki|chaat|pulao|parathas?|wraps?|momos?|pasta|fries|salads?|platter|bowls?|chicken|katli|barfi|halwa|kheer|lassi|ladd?oo|cakes?|ice cream|bhurji|omelettes?|makhani|korma|kofta|bharta|manchurian|pakoras?|bhajji|toast|cutlets?|pav|uttapam|pongal|combo|satay|sushi|ramen|tacos?|burritos?|fry|gravy|stew|sabzi)\b/;

const not =
  "(?:not|never|cannot|no longer|[a-z]+n't|cant|dont|doesnt|shouldnt|wont|isnt|arent|didnt|wouldnt|couldnt|mustnt)";
const deny = new RegExp(
  "\\b(?:" +
    not +
    "(?: (?!you\\b|sure\\b|know\\b)[a-z']+){0,3}? (?:have|has|having|eat|eats|eating|contain|contains|containing|includes?|including|wants?|likes?|put|add|serve|use|give|take|tolerate|stand|digest|handle|consume|touch|enjoy|got|do|feed|bring|send|any|feel(?:ing)? like|feeling|mood for|fan of|keen on|big on|into|care for|fond of)" +
    "|(?:give|gave|giving|given) up|get(?:ting)? rid of|(?:i'm|i am|we're|he's|she's|went|gone|come) off|avoid(?:s|ing)?|exclud(?:e|es|ing)|except(?: for)?|(?:other|rather) than|apart from|aside from|besides|without|free (?:of|from)|minus|skip(?: the)?|hold the|leave out|leaving out|leave (?=.* out\\b)|take (?=.* out\\b)|(?:stay|keep|stays|staying) away from|steer clear of|cut out|remove all|hates?|dislikes?|none of|zero|nothing|no(?! longer))(?![a-z'])",
);
const soldOut = /\byou (?:don't|do not|dont) (?:have|got|serve)\b/;
const allergic =
  /\b(?:allerg(?:ic|y|ies) (?:to|from|with)|(?:intolerant|sensitive|sensitivity|intolerance) to|react(?:s|ed|ing)?(?: [a-z]+){0,2} to|reactions? to)\b/;
const allergySuffix = /[- ](?:allerg(?:y|ies|ic)|intoleran(?:t|ces?))\b/;
const illness =
  /\b(?:rash|hives|sick|ill|unwell|swell\w*|itch\w*|vomit\w*|throw up|anaphyla\w*|heartburn|(?:bad|upset|sore) (?:stomach|tummy)|(?:stomach|tummy) (?:ache|pains?|cramps?|upset)|asthma|bloat\w*|die if|never again|hospital|breathe|epipen|throat (?:\w+ )?(?:clos|tight|swell|itch)\w*|kills? me|hurts? (?:me|my)|upsets? (?:me|my))\b/;
const trouble = new RegExp(
  "\\b(?:" +
    not +
    "(?: [a-z]+){0,2} (?:agree|get along|sit well|suit|(?:okay|ok|allowed|safe|an option|good for))|last thing (?:i|we) (?:need|want)|avoid(?: (?:it|them|that|those|these))?$|(?:is|are) (?:out|a no|banned|forbidden|off limits|not allowed)|(?:problems?|issues?|trouble|dikkat|pareshani)\\b(?! (?:with|in) (?:my|the|your) (?:order|cart|delivery)))\\b",
);
const welcome = new RegExp(
  "\\b(?:" +
    not +
    "(?: (?:really|actually|even|at all))? (?:allergic|mind|wait|forget|bother\\w*|intolerant|sensitive|live without|get enough|resist|without)|without (?:a )?doubt|nothing (?:beats|like|better than)|(?:no|not a|not an|not any)(?: big| real)? (?:problems?|issues?|trouble|worries)|(?:no|(?:don't|do not|dont) have(?: any| an| a)?)(?: [a-z]+)? (?:allerg(?:y|ies)|intolerances?))\\b",
);
const wanted =
  /\b(?:love|loves|like|likes|adore|crave|craving|want|wants|show|find|get|give|bring|order|add|with|extra|more|prefer|enjoy|having|suggest|need|pasand|fine|ok|okay|good|great|delicious|tasty|yummy|remove|replace|swap)\b/;
const doubtful =
  /\b(?:rid|up|off|out|away|used to|stop\w*|quit|less|fewer|kill|die|died|risk\w*|careful|worried|scared|afraid|instead of|rather than|never)\b/;
const refusal = new RegExp(
  "^(?:(?:so|and|just|really|absolutely) )*(?:(?:i|we|he|she) (?:(?:really|just|simply) )*)?" +
    not +
    "$",
);
const begins =
  /^(?:(?:so|then|and|ok|okay|please|just|well|otherwise|because|since) )*(?:i|i'm|i'd|i'll|im|we|we're|you|he|she|it|it's|they|that|that's|this|there|show|find|make|get|give|suggest|recommend|bring|order|add|keep|want|need|only|strictly|instead|anything|something|surprise|otherwise|(?:veg|jain|nonveg) (?:only|lunch|dinner|food)|(?:mild|less spicy|light))\b/;
const negative = new RegExp("\\b(?:no|without|nothing|" + not + ")(?![a-z'])");
const stop =
  /\b(?:in|on|for|from|at|because|when|if|since|so|as|that|which|who|please|with|containing|i|i'm|i'd|we|you|it|they|my|otherwise|but|show|find|give|get)\b/;

/** "No allergies, just sesame" and "not allergic to soy but to kiwi". */
const exception = new RegExp(
  "(\\b(?:no|not|any|isn't|aren't)\\b[^.!?]*?\\ballerg(?:y|ies|ic)\\b[^.!?]*?),? (?:but|except|just|only|besides|other than|apart from)(?: (?:just|only|for|to))? (?!(?:i|i'm|we|show|find|want|give|get|make|please|no|not)\\b|[^.!?]*" +
    plate.source +
    ")",
  "g",
);

/** Runs of words that may name an ingredient. */
function terms(text: string, skip: RegExp) {
  let rest = text;
  for (const name of names) rest = rest.replace(allergens[name], " , ");
  return rest
    .replace(skip, " , ")
    .split(/ /)
    .map((w) => (plain(w) ? "," : w))
    .join(" ")
    .split(",")
    .map((run) => run.trim())
    .filter(Boolean);
}
export const isFragment = (term: string) =>
  term !== unnamed &&
  !term.startsWith("[") &&
  term.split(/[^\p{L}\p{N}']+/u).every(plain);

export type Heard = {
  exclude: Set<Allergen>;
  ask: Set<Allergen>;
  unknown: Set<string>;
};
/**
 * What the user needs to avoid. `text` is lower case. Words in `skip` have a
 * meaning of their own elsewhere, such as meat and heat.
 */
export function hearExclusions(text: string, skip: RegExp): Heard {
  const exclude = new Set<Allergen>();
  const ask = new Set<Allergen>();
  const unknown = new Set<string>();
  const none = /(?!)/g;
  const input = text
    .replace(/[’‘]/g, "'")
    .replace(/\bpea nuts?\b/g, "peanut")
    .replace(/\btree[ -]nuts?\b/g, "tree_nut")
    .replace(/\b(peanut|almond|cashew) (?:butter|milk)\b/g, "$1")
    .replace(/\b(soya?|coconut|oat) milk\b/g, "$1")
    .replace(/\b0 (?=[a-z])/g, "zero ")
    .replace(exception, "$1 but allergic to ")
    .replace(/\b(any|every|no)(thing|one)? but\b/g, "$1$2 except")
    .replace(/\b(?:but|however|although)\b/g, " .. ");
  // What "them" can stand for.
  let mentioned: Allergen[] = [];
  let noun = "";
  let open: "" | "deny" | "allergy" = "";
  let found = false;
  let announced = false;
  let asked = false;
  const count = () => exclude.size + ask.size + unknown.size;
  function take(part: string, allergy: boolean) {
    const known = labelsOf(part);
    known.forEach((a) => exclude.add(a));
    const others = allergy ? terms(part, none) : leading(part);
    others.forEach((t) => unknown.add(t));
    return known.length + others.length > 0;
  }
  /** The first name in a phrase. Later words only count when they are food. */
  function leading(part: string) {
    const runs = terms(part, skip);
    const known = names
      .map((name) => part.search(allergens[name]))
      .filter((at) => at >= 0);
    const late =
      known.length > 0 &&
      part
        .slice(Math.min(...known), part.indexOf(runs[0]))
        .split(" ")
        .some(plain);
    return runs.filter(
      (run, i) =>
        (!i && !late) || run.split(" ").some((w) => ingredient.test(w)),
    );
  }
  for (const [, sentence, end] of input.matchAll(/([^.!?]+)([.!?]*)/g)) {
    const chunks = [
      ...sentence.matchAll(
        /(^|[,;:|/+&•…()"]|\s[-–—]+\s|\b(?:and|or|nor|plus|as well as)\b)((?:(?![,;:|/+&•…()"]|\s[-–—]+\s|\b(?:and|or|nor|plus|as well as)\b).)*)/g,
      ),
    ]
      .map(([, sep, words]) => ({
        joined: /[a-z&/+]/.test(sep),
        text: words
          .replace(/[^\p{L}\p{N}'_ -]+/gu, " ")
          .replace(/\s+/g, " ")
          .trim(),
      }))
      .filter((c) => c.text);
    const whole = chunks.map((c) => c.text).join(" , ");
    const unwell =
      !welcome.test(whole) && (illness.test(whole) || trouble.test(whole));
    // "Both are allergic, one to nuts and one to eggs."
    const allergies = /\ballergic\b/.test(whole) && !welcome.test(whole);
    let doubted = false;
    let excused = false;
    chunks.forEach((chunk, i) => {
      const said = chunk.text;
      const known = labelsOf(said);
      const isWelcome =
        welcome.test(said) || (excused && chunk.joined && !negative.test(said));
      const allergy = allergic.exec(said);
      const denial = soldOut.test(said) ? null : deny.exec(said);
      const suffix = allergySuffix.exec(said);
      const free = /\b([a-z_]+)[- ]free\b/.exec(said);
      if (/allerg|intoleran/.test(said) && !isWelcome) announced = true;
      if (isWelcome) {
        open = "";
        excused = known.length > 0 || terms(said, none).length > 0;
        doubted ||= !excused;
        mentioned = [...mentioned, ...known];
        return;
      }
      excused = false;
      const trigger =
        allergy && (!denial || allergy.index > denial.index) ? allergy : denial;
      let settled = false;
      if (
        mentioned.length &&
        !chunk.joined &&
        (refusal.test(said) ||
          (asked && /^(?:no|nope|nah|never|no way|no chance)$/.test(said)))
      ) {
        // "Peanuts. I can't."
        mentioned.forEach((a) => exclude.add(a));
        settled = true;
      } else if (trigger && !(suffix && !allergy)) {
        open = allergy ? "allergy" : "deny";
        found = false;
        const object = said.slice(trigger.index + trigger[0].length).trim();
        settled = use(object);
        const before = said.slice(0, trigger.index);
        if (settled && labelsOf(before).length)
          classify(before, allergies, false, whole);
      } else if (suffix || (free && !plain(free[1]))) {
        // "Peanut and sesame allergies": the marker applies to the whole list.
        const at = suffix ? suffix.index : free!.index + free![1].length;
        const names = [said.slice(0, at)];
        for (let j = i; j > 0; j--) {
          const prior = chunks[j - 1].text;
          if (!(chunks[j].joined || names.length > 1)) break;
          if (begins.test(prior) || deny.test(prior)) break;
          names.push(prior.replace(/[- ]free\b/g, " "));
        }
        for (const part of names) settled = take(part, true) || settled;
        open = "";
        known.filter((a) => !exclude.has(a)).forEach((a) => ask.add(a));
      } else if (open && !continues(said, chunk.joined)) {
        open = "";
      } else if (open) {
        settled = use(said);
        if (!settled && found) open = "";
      }
      if (!settled && !unwell)
        classify(said, allergies, i > 0 && doubted, whole);
      if (negative.test(said) || /allerg/.test(said)) doubted = true;
      mentioned = [...mentioned, ...known];
      noun = terms(said, skip).at(-1) ?? noun;
    });
    if (unwell) {
      open = "";
      labelsOf(whole).forEach((a) => exclude.add(a));
      const others = terms(whole, skip).filter((t) => !plate.test(t));
      const real = others.filter((t) =>
        t.split(" ").some((w) => ingredient.test(w)),
      );
      if (real.length || labelsOf(whole).length)
        real.forEach((t) => unknown.add(t));
      else if (illness.test(whole)) others.forEach((t) => unknown.add(t));
    }
    // Dictation may stop right before the name: "does not have. Mustard."
    asked = end.includes("?");
    if (found || asked) open = "";
  }
  if (announced && !count()) unknown.add(unnamed);
  exclude.forEach((a) => ask.delete(a));
  return { exclude, ask, unknown };

  function continues(said: string, joined: boolean) {
    if (begins.test(said) && !/^i mean\b|^you know\b|^it's called\b/.test(said))
      return false;
    if (!found) return true;
    // A dish after the list is the request itself: "no peanuts, masala dosa".
    return joined || !(plate.test(said) && /\s/.test(said));
  }
  /** Reads what follows "no", "allergic to" and so on. */
  function use(object: string) {
    const allergy = open === "allergy";
    let head = object;
    let rest = "";
    // Before a name, words such as "in" or "that" only lead up to it.
    for (const m of object.matchAll(new RegExp(stop.source, "g"))) {
      const part = object.slice(0, m.index);
      const ends = /^(?:because|when|if|since|otherwise|but)$/.test(m[0]);
      if (!ends && !labelsOf(part).length && !terms(part, none).length)
        continue;
      head = part;
      rest = object.slice(m.index);
      break;
    }
    if (take(head, allergy)) {
      found = true;
      if (/^(?:with|containing|please)\b/.test(rest)) {
        labelsOf(rest).forEach((a) => {
          if (!plate.test(rest)) exclude.add(a);
          else ask.add(a);
        });
        for (const t of terms(rest, skip))
          if (ingredient.test(t)) unknown.add(t);
      } else if (rest) classify(rest, false);
      return true;
    }
    if (
      /^(?:to )?(?:eat |have )?(?:them|those|these|it|that|this)\b/.test(object)
    ) {
      const last = [...new Set(mentioned)];
      if (last.length || (noun && !plate.test(noun))) {
        last.forEach((a) => exclude.add(a));
        if (!last.length) unknown.add(noun);
        found = true;
        open = "";
        return true;
      }
    }
    // Only an unfinished phrase can continue: "does not have, you know, …".
    if (
      object &&
      !/\b(?:any|with|of|to|the|like|containing|having|have|got|has|contains?|is|that|that's|that's got|which|a|an|um|uh|er|in|no)$/.test(
        object,
      ) &&
      !/^(?:(?:you|i) (?:know|mean|guess)|what's it called|um|uh|er|like|well|maybe|please)\b/.test(
        object,
      )
    )
      if (!terms(object, none).length && object.split(" ").length > 1)
        open = "";
    return terms(object, none).length > 0;
  }
  /** A mention outside any exclusion. Unclear intent is a question. */
  function classify(
    said: string,
    allergies: boolean,
    doubted = false,
    whole = said,
  ) {
    const list = said.split(" ");
    const denied = negative.test(said.replace(/\bnever (?:tried|had)\b/g, ""));
    list.forEach((word, i) => {
      // A dish name around it, as in "paneer butter masala".
      let [from, to] = [i, i + 1];
      while (from && !plain(list[from - 1])) from--;
      while (to < list.length && !plain(list[to])) to++;
      const near =
        plate.test(list.slice(from, to).join(" ")) ||
        /^(?:dish(?:es)?|food|items?|options?|only)$/.test(list[to] ?? "");
      const labels = labelsOf(word);
      if (!labels.length) {
        if (
          ingredient.test(word) &&
          !near &&
          !wanted.test(said) &&
          (denied || doubted)
        )
          unknown.add(word);
        return;
      }
      const alone =
        /^(?:paneer|cheese|butter|prawns?|shrimps?|crabs?|eggs?|curd|dahi|tofu|lobsters?)$/.test(
          word,
        ) && list.every((w) => w === word || /^(?:some|the|please)$/.test(w));
      if (
        (near && !denied) ||
        (wanted.test(said) && !denied && !doubtful.test(said)) ||
        (alone && !doubted && !negative.test(whole))
      )
        return;
      labels.forEach((a) => (allergies ? exclude : ask).add(a));
    });
  }
}
