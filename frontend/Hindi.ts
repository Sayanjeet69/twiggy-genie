/** Deliberately bounded draft conversion. Unconsumed text may contain a
 * restriction: reject the entire message instead of guessing or stripping it. */
/** The catalogue's own dishes with one Hindi name each. */
export const dishNames: Record<string, string> = {
  "मैसूर मसाला डोसा": "mysore masala dosa",
  "चेट्टीनाड चिकन": "chettinad chicken",
  "रवा उपमा": "rava upma",
  "इडली सांभर": "idli sambar",
  "मेदु वड़ा": "medu vada",
  "लेमन राइस": "lemon rice",
  "वेज मंचूरियन": "veg manchurian",
  "कुंग पाओ चिकन": "kung pao chicken",
  "चिली पनीर": "chilli paneer",
  "शेजवान फ्राइड राइस": "schezwan fried rice",
  "एग फ्राइड राइस": "egg fried rice",
  "वेज हक्का नूडल्स": "veg hakka noodles",
  "पनीर बिरयानी": "paneer biryani",
  "एग बिरयानी": "egg biryani",
  "वेज दम बिरयानी": "veg dum biryani",
  "मटन बिरयानी": "mutton biryani",
  "हैदराबादी चिकन बिरयानी": "hyderabadi chicken biryani",
  "वड़ा पाव": "vada pav",
  "पानी पुरी": "pani puri",
  दाबेली: "dabeli",
  "भेल पुरी": "bhel puri",
  "चिकन काठी रोल": "chicken kathi roll",
  "स्प्राउट्स चाट": "sprouts chaat",
  "पनीर टिक्का सलाद": "paneer tikka salad",
  "मिलेट खिचड़ी": "millet khichdi",
  "ग्रिल्ड चिकन बाउल": "grilled chicken bowl",
  "किनोआ सलाद": "quinoa salad",
  रसमलाई: "rasmalai",
  "फ्रूट कस्टर्ड": "fruit custard",
  "मूंगफली की चिक्की": "peanut chikki",
  "गुलाब जामुन": "gulab jamun",
  "चॉकलेट ब्राउनी": "chocolate brownie",
  "जीरा राइस": "jeera rice",
  "दाल मखनी": "dal makhani",
  "आलू पराठा": "aloo paratha",
  "रोगन जोश": "rogan josh",
  "बटर चिकन": "butter chicken",
  "पनीर बटर मसाला": "paneer butter masala",
  "कड़ाही पनीर": "kadai paneer",
  "वेज थाली": "veg thali",
  "फिश फ्राई": "fish fry",
  "केकड़ा मसाला": "crab masala",
  "झींगा करी": "prawn curry",
  "मसाला डोसा": "masala dosa",
  "पाव भाजी": "pav bhaji",
  "छोले भटूरे": "chole bhature",
};
const foods: Record<string, string> = {
  ...dishNames,
  डोसे: "dosa",
  दोसा: "dosa",
  दोसे: "dosa",
  "इडली सांबर": "idli sambar",
  "मेदू वड़ा": "medu vada",
  "वडा पाव": "vada pav",
  "कढ़ाई पनीर": "kadai paneer",
  "कड़ाई पनीर": "kadai paneer",
  "अंडा बिरयानी": "egg biryani",
  "अंडा फ्राइड राइस": "egg fried rice",
  गोलगप्पे: "pani puri",
  पानीपुरी: "pani puri",
  भेलपुरी: "bhel puri",
  "जीरा चावल": "jeera rice",
  "दाल मक्खनी": "dal makhani",
  "आलू परांठा": "aloo paratha",
  "मछली फ्राई": "fish fry",
  चिकन: "chicken",
  "कुछ भी": "anything",
  "कुछ अच्छा": "something nice",
  "मसाला दोसा": "masala dosa",
  डोसा: "dosa",
  "मसाला डोसे": "masala dosa",
  इडली: "idli",
  वड़ा: "vada",
  समोसा: "samosa",
  बिरयानी: "biryani",
  "चिकन बिरयानी": "chicken biryani",
  पनीर: "paneer",
  दाल: "dal",
  खिचड़ी: "khichdi",
  पिज्जा: "pizza",
  पिज़्ज़ा: "pizza",
  चाय: "chai",
  खाना: "food",
  कुछ: "something",
  मिठाई: "dessert",
  रोटी: "roti",
  पराठा: "paratha",
  बर्गर: "burger",
  "राजमा चावल": "rajma chawal",
};
const cities: Record<string, string> = {
  दिल्ली: "Delhi",
  मुंबई: "Mumbai",
  पुणे: "Pune",
  चेन्नई: "Chennai",
  हैदराबाद: "Hyderabad",
  बेंगलुरु: "Bengaluru",
  बैंगलोर: "Bengaluru",
};
const allergies: Record<string, string> = {
  मूंगफली: "peanut",
  मूँगफली: "peanut",
  पीनट: "peanut",
  "मूंगफली के दाने": "peanut",
  "मूँगफली के दाने": "peanut",
  "मूंगफली के तेल": "peanut",
  मेवे: "tree nuts",
  अखरोट: "tree nuts",
  पिस्ता: "tree nuts",
  "ट्री नट्स": "tree nuts",
  गेहूँ: "gluten",
  गेहूं: "gluten",
  शेलफिश: "shellfish",
  शेलफ़िश: "shellfish",
  केकड़ा: "shellfish",
  सोयाबीन: "soy",
  सोय: "soy",
  सॉय: "soy",
  "शेल फिश": "shellfish",
  अंडों: "egg",
  दही: "dairy",
  peanut: "peanut",
  peanuts: "peanut",
  milk: "dairy",
  dairy: "dairy",
  egg: "egg",
  eggs: "egg",
  soy: "soy",
  shellfish: "shellfish",
  gluten: "gluten",
  "tree nuts": "tree nuts",
  दूध: "dairy",
  डेयरी: "dairy",
  सोया: "soy",
  ग्लूटेन: "gluten",
  अंडा: "egg",
  अंडे: "egg",
  अण्डा: "egg",
  अण्डे: "egg",
  झींगा: "shellfish",
  काजू: "tree nuts",
  बादाम: "tree nuts",
};
const commands: Record<string, string> = {
  "मेरा कार्ट दिखाओ": "view my cart",
  "कार्ट दिखाओ": "view my cart",
  "मेरा ऑर्डर कहाँ है": "where is my order?",
  "मेरा ऑर्डर कहां है": "where is my order?",
  "कार्ट दिखाइए": "view my cart",
  "कार्ट में क्या है": "view my cart",
  "मेरा ऑर्डर दिखाओ": "where is my order?",
  "ऑर्डर ट्रैक करो": "where is my order?",
  "ऑर्डर कहाँ है": "where is my order?",
  "सस्ता दिखाओ": "show something cheaper",
  "और सस्ता": "show something cheaper",
  "और बताओ": "show more",
  "इसे हटाओ": "remove it",
  "इसे जोड़ो": "add it",
  "मुझे भूख लगी है": "I am hungry",
  "भूख लगी है": "I am hungry",
  बारिश: "it is raining",
  "बारिश हो रही है": "it is raining",
  गर्मी: "it is hot outside",
  "गर्मी है": "it is hot outside",
  ठंड: "it is cold outside",
  "ठंड है": "it is cold outside",
  "और दिखाओ": "show more",
  "कम तीखा": "less spicy",
  "कुछ सस्ता दिखाओ": "show something cheaper",
  "कुछ और दिखाओ": "show something else",
  "कुछ और दिखा दो": "show something else",
  "कुछ और दिखाइए": "show something else",
};
for (const [place, forms] of Object.entries({
  first: ["पहला", "पहली"],
  second: ["दूसरा", "दूसरी"],
  third: ["तीसरा", "तीसरी"],
}))
  for (const form of forms)
    for (const which of ["", form.endsWith("ा") ? " वाला" : " वाली"])
      for (const verb of ["जोड़ो", "जोड़ दो"])
        commands[form + which + " " + verb] = "add the " + place + " one";
const numbers = new Map(
  "एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस"
    .split(" ")
    .map((word, i) => [word, i + 1]),
);
for (const [key, n] of Object.entries({
  पांच: 5,
  छः: 6,
  छे: 6,
  पन्द्रह: 15,
  "डेढ़ सौ": 150,
  "ढाई सौ": 250,
  सौ: 100,
  हजार: 1000,
  हज़ार: 1000,
  "एक हजार": 1000,
  "एक हज़ार": 1000,
}))
  numbers.set(key.normalize(), n);
for (const [key, n] of numbers) if (n < 10) numbers.set(key + " सौ", n * 100);
const norm = (s: string) => s.normalize().toLowerCase();
const dictionary = (obj: Record<string, string>) =>
  new Map(Object.entries(obj).map(([k, v]) => [norm(k), v]));
const allergen = dictionary(allergies);
const menu = dictionary(foods);
for (const name of Object.values(foods)) {
  menu.set(name, name);
  if (!name.endsWith("s")) menu.set(name + "s", name);
  if (name.endsWith("y")) menu.set(name.slice(0, -1) + "ies", name);
}
for (const [key, v] of [...menu]) {
  if (key.endsWith("ा") && v !== "food" && v !== "something nice")
    menu.set(key.slice(0, -1) + "े", v);
  if (key.endsWith("ी")) menu.set(key.slice(0, -1) + "ियाँ", v);
}
const actions = dictionary({
  चाहिए: "order",
  "दे दो": "order",
  दीजिए: "order",
  दीजिये: "order",
  "मंगवा दो": "order",
  मंगाओ: "order",
  "ऑर्डर करो": "order",
  "ऑर्डर कर दो": "order",
  खिलाओ: "order",
  "खिला दे": "order",
  "खिला दो": "order",
  "खिला दीजिए": "order",
  "खाना है": "order",
  "खाने का मन है": "I feel like having",
  दिखाओ: "show",
  "दिखा दे": "show",
  "दिखा दो": "show",
  दिखाइए: "show",
  बताओ: "show",
  सुझाओ: "show",
  दिखाना: "show",
  जोड़ो: "add",
  "जोड़ दो": "add",
  डालो: "add",
  "डाल दो": "add",
  हटाओ: "remove",
  "हटा दो": "remove",
  show: "show",
  order: "order",
  add: "add",
  remove: "remove",
});
const cuisines = dictionary({
  "दक्षिण भारतीय": "south indian",
  "साउथ इंडियन": "south indian",
  "उत्तर भारतीय": "north indian",
  "नॉर्थ इंडियन": "north indian",
  चाइनीज़: "chinese",
  चाइनीज: "chinese",
  // On its own this word also means sugar.
  "चीनी खाना": "chinese",
  "स्ट्रीट फूड": "street food",
  हेल्दी: "healthy",
  डेज़र्ट: "desserts",
  सीफूड: "seafood",
  समुद्री: "seafood",
});
const attrs = dictionary({
  तीखा: "spicy",
  तीखी: "spicy",
  "कम तीखा": "mild",
  "कम तीखी": "mild",
  हल्का: "light",
  मीठा: "sweet",
  सस्ता: "cheap",
  सस्ती: "cheap",
  शाकाहारी: "vegetarian",
  वेज: "veg",
  वेजिटेरियन: "vegetarian",
  वेजीटेरियन: "vegetarian",
  जैन: "jain",
  मांसाहारी: "nonveg",
  "नॉन वेज": "nonveg",
  नॉनवेज: "nonveg",
  "नॉन वेजिटेरियन": "nonveg",
  "नॉन वेजीटेरियन": "nonveg",
  एगेटेरियन: "eggetarian",
  एगिटेरियन: "eggetarian",
  एग: "egg",
  veg: "veg",
  vegetarian: "vegetarian",
  jain: "jain",
  spicy: "spicy",
});
const locationNames = dictionary(cities);
for (const name of [...locationNames.values()])
  locationNames.set(name.toLowerCase(), name);
for (const c of [...cuisines.values()]) cuisines.set(c, c);
const variants = dictionary({
  रेगुलर: "regular",
  कॉम्बो: "combo",
  स्पेशल: "special",
  लार्ज: "large",
  कोस्टल: "coastal",
});
for (const v of [...variants.values()]) variants.set("(" + v + ")", v);
const command = dictionary(commands);
const commandValues = new Set(command.values());
const negatives = [
  "से एलर्जी है",
  "की एलर्जी है",
  "से एलर्जी",
  "से परहेज़ है",
  "से परहेज है",
  "से परहेज़",
  "से परहेज",
  "के अलावा",
  "छोड़कर",
  "मत देना",
  "ना देना",
  "मत दो",
  "ना दो",
  "नहीं चाहिए",
  "मत",
  "ना",
  "नहीं",
].map(norm);
/** "In which there is": only an absence after the ingredients makes it clear. */
const which = ["जिसमें", "जिसमे", "जिस में", "जिस मे"].map(norm);
const absent = ["नहीं", "ना", "न"]
  .flatMap((no) =>
    ["है", "हैं", "हो", "हों", "होना चाहिए", "होनी चाहिए", "होने चाहिए"].map(
      (be) => no + " " + be,
    ),
  )
  .map(norm);
/** What "na ho" sounds like. It only counts straight after jisme and an allergen. */
const misheardAbsence = norm("नाव");
/** These ask for nothing that can be checked, and forbid nothing. */
const fillers = new Set(
  "ऐसा ऐसे ऐसी भाई भैया भइया यार बढ़िया अच्छा अच्छे अच्छी ज़रा जरा प्लीज प्लीज़ please"
    .split(" ")
    .map(norm),
);
/** Diets that a person can state about themselves. The others name a dish. */
const own = ["veg", "vegetarian", "jain", "eggetarian"];
/** "2 food" or "give me food" cannot be told apart, so दो needs a real dish. */
const general =
  /^(?:food|something|something nice|anything|dessert|chicken|paneer)$/;
/** Only after these does a closing ना mean "please". */
const requests = new Set(
  "दो दे दिखाओ दिखाइए बताओ सुझाओ जोड़ो मंगाओ खिलाओ करो डालो दीजिए दीजिये"
    .split(" ")
    .map(norm),
);
/** With any of these in the message, ना may be the word that forbids something. */
const guarded = new Set(
  [
    ...[...allergen.keys()].flatMap((k) => k.split(" ")),
    ...negatives.flatMap((k) => k.split(" ")),
    ..."न बिना एग सिवाय सिवा मना खाता खाती".split(" "),
  ]
    .map(norm)
    // These only join the words above.
    .filter((w) => !["के", "की", "से", "है", "दो", "देना", "चाहिए"].includes(w)),
);
const known = new Set(
  [
    ...[allergen, menu, actions, cuisines, attrs, locationNames, variants]
      .concat(command as never, numbers as never)
      .flatMap((table) => [...table.keys()]),
    ...negatives,
    ...which,
    ...absent,
    ...fillers,
    "बिना के और या कृपया प्लीज प्लीज़ मुझे मेरे लिए please कार्ट में से थोड़ा कम ₹ रुपये रुपए रुपया",
    "मिनट minutes अंदर तक कर दो भाई आज प्लेट लोगों मैं हूँ हूं क्या मिलेगा मिलेगी मिलेंगे ना",
  ]
    .flatMap((phrase) => phrase.split(" "))
    .map(norm),
);

/** Stands for a word that nobody knows, so that nothing can join across it. */
const gap = "⊠";
const numeric = /^₹?\d+$/;
/** Word lists where a filler stood right after दो. */
const split = new WeakSet<string[]>();
/** The words of a message, without fillers and without a polite ना. */
function wordsOf(input: string) {
  const words: string[] = [];
  let apart = false;
  for (const w of input
    .replace(/[,।.!?]+/g, " ")
    // "Non-veg" is written with or without its hyphen.
    .replace(/(?<=[\p{L}\p{M}])-(?=\p{L})/gu, " ")
    .trim()
    .split(/\s+/)) {
    // "Something nice" is a request. Any other "nice" is only friendly.
    if (fillers.has(w) && !(w === "अच्छा" && words.at(-1) === "कुछ")) {
      // "Two, brother, dosa" can be a number or "give".
      apart ||= words.at(-1) === "दो";
      if (apart) split.add(words);
      continue;
    }
    words.push(w);
  }
  // "Show me, will you": ना is polite only when it cannot forbid anything.
  for (let k = words.length - 1; k > 1; k--) {
    if (words[k] !== "ना" || !requests.has(words[k - 1])) continue;
    const others = words.filter((_, j) => j !== k);
    if (whichAt(words, k + 1) || !others.some((w) => guarded.has(w)))
      words.splice(k, 1);
  }
  return words;
}
const whichAt = (words: string[], at: number) =>
  which.some((w) =>
    (words.slice(at, at + 2).join(" ") + " ").startsWith(w + " "),
  );

export function requestHindi(
  raw: string,
  unknown?: (word: string) => void,
): string | undefined {
  if (!/[\u0900-\u097f]/u.test(raw)) return;
  return convert(raw, unknown);
}
function convert(
  raw: string,
  unknown?: (word: string) => void,
): string | undefined {
  const input = norm(raw).replace(/[०-९]/g, (c) =>
    String(c.charCodeAt(0) - 2406),
  );
  let words: string[] = [];
  const fail = (word: string) => {
    // A word that nobody knows explains more than the place where reading stopped.
    unknown?.(words.find((w) => !known.has(w) && !numeric.test(w)) ?? word);
    return undefined;
  };
  if (/\d[.,]\d/.test(input)) return fail(input);
  const question = input.includes("?");
  words = wordsOf(input);
  const s = words.join(" ");
  if (!s) return fail(input.trim());
  const exact = command.get(s);
  if (exact && (!question || /^(show|view|where)/.test(exact))) return exact;
  let i = 0;
  function match<T>(table: Map<string, T>) {
    for (let len = Math.min(5, words.length - i); len; len--) {
      const v = table.get(words.slice(i, i + len).join(" "));
      if (v !== undefined) {
        i += len;
        return v;
      }
    }
  }
  function eat(...choices: string[]) {
    for (const phrase of choices) {
      const n = phrase.split(" ").length;
      if (words.slice(i, i + n).join(" ") === phrase) {
        i += n;
        return phrase;
      }
    }
  }
  // An exclusion consumes a complete known list and a marker, or consumes nothing.
  const excluded = new Set<string>();
  let declaration = false;
  /** Whether a dish, or a word that describes one, comes next. */
  function dishNext() {
    const at = i;
    const found = match(menu) ?? match(attrs) ?? match(cuisines);
    i = at;
    return found !== undefined;
  }
  function exclusion(): boolean | "unclear" {
    const start = i;
    if (eat(...which)) {
      const named: string[] = [];
      do {
        const a = match(allergen);
        if (!a) return "unclear";
        named.push(a);
      } while (eat("और", "या"));
      // Without the absence, the same words ask for the ingredient.
      if (!eat(...absent, misheardAbsence)) return "unclear";
      named.forEach((a) => excluded.add(a));
      return true;
    }
    const prefix = eat("बिना");
    const list: string[] = [];
    while (i < words.length) {
      const a = match(allergen);
      if (!a) break;
      list.push(a);
      if (eat("और", "या")) {
        const saved = i;
        if (!match(allergen)) {
          i = start;
          return false;
        }
        i = saved;
      }
    }
    if (!list.length) {
      i = start;
      return false;
    }
    const marker = prefix || eat("के बिना", ...negatives);
    if (!marker) {
      i = start;
      return false;
    }
    if (prefix) eat("के");
    // "No peanuts, two dosa" is only clear with its comma.
    if (marker === "नहीं" && words[i] === "दो" && !/नहीं\s*[,।.]/.test(input))
      return "unclear";
    // "Don't give peanuts, dosa" or "no peanuts, two dosa".
    if (/^(?:मत|ना) दो$/.test(marker) && dishNext()) return "unclear";
    // "सोया नहीं" on its own also means "did not sleep".
    if (words.length === i && start === 0 && /^सोया (?:नहीं|मत|ना)$/.test(s))
      return "unclear";
    if (marker.includes("एलर्जी")) declaration = true;
    for (const a of list) excluded.add(a);
    return true;
  }
  let dish = "",
    action = "",
    city = "",
    diet = "",
    taste = "",
    cuisine = "",
    qty = 0,
    people = 0,
    time = 0,
    budget = 0,
    cart = false,
    two = false,
    declared = "",
    asked = false,
    available = false;
  const description: string[] = [];
  /** Whether दो at this place can only be the verb: nothing after it is counted. */
  function gives() {
    const at = i++;
    const place = match(locationNames);
    const end =
      i === words.length ||
      (place !== undefined && eat("में") !== undefined) ||
      exclusionNext();
    i = at;
    return end;
  }
  function exclusionNext() {
    const at = i;
    const before = [...excluded];
    const said = declaration;
    const found = exclusion() === true;
    i = at;
    excluded.clear();
    before.forEach((a) => excluded.add(a));
    declaration = said;
    return found;
  }
  while (i < words.length) {
    const word = words[i];
    // An unknown word next to an exclusion may belong to it.
    const beside = words[i - 1] === gap && !whichAt(words, i);
    const refused = exclusion();
    if (refused === "unclear") return fail(word);
    if (refused) {
      if (beside || words[i] === gap) return fail(gap);
      continue;
    }
    if (eat(gap)) continue;
    if (i <= 1 && eat("आज")) continue;
    if (i === 0 && eat("क्या")) {
      asked = true;
      continue;
    }
    if (eat("मिलेगा", "मिलेगी", "मिलेंगे")) {
      if (action || !dish) return fail(word);
      action = "show";
      available = true;
      continue;
    }
    if (eat("मैं")) {
      const mine = match(attrs);
      if (!mine || !own.includes(mine) || diet || !eat("हूँ", "हूं"))
        return fail(word);
      declared = diet = mine;
      description.push(mine);
      continue;
    }
    if (word === "बिना") return fail(words[i + 1] ?? word);
    if (eat("कृपया", "मुझे", "मेरे लिए")) continue;
    if (eat("कार्ट में", "कार्ट से")) {
      if (cart) return fail(word);
      cart = true;
      continue;
    }
    if (eat("थोड़ा")) {
      if (words[i] !== "कम") return fail(word);
      continue;
    }
    if (word === "कुछ") {
      const at = ++i;
      const described = match(attrs) ?? match(cuisines);
      i = described ? at : at - 1;
      if (described) continue;
    }
    // "दो" gives at the end of a request and counts everywhere else.
    if (word === "दो" && dish && !action && gives()) {
      i++;
      action = "order";
      continue;
    }
    const verb = match(actions);
    if (verb) {
      if (action) return fail(word);
      action = verb;
      continue;
    }
    const place = match(locationNames);
    if (place) {
      if (city || !eat("में")) return fail(word);
      city = place;
      continue;
    }
    const rupee = eat("₹");
    const digit = /^₹?[1-9]\d{0,4}$/.test(words[i])
      ? Number(words[i++].replace("₹", ""))
      : undefined;
    const n = digit ?? match(numbers);
    if (n) {
      const money = rupee || word.startsWith("₹");
      if (!money && eat("मिनट", "minutes")) {
        if (time || !eat("में", "के अंदर")) return fail(word);
        time = n;
        continue;
      }
      const currency = eat("रुपये", "रुपए", "रुपया", "रुपए");
      const cap = eat("के अंदर", "से कम", "तक");
      if (cap || money || currency) {
        if (budget) return fail(word);
        budget = n;
        continue;
      }
      if (n <= 20 && eat("लोगों के लिए")) {
        if (people) return fail(word);
        people = n;
        continue;
      }
      if (qty || n > 20) return fail(word);
      qty = n;
      const plate = eat("प्लेट");
      if (plate && !dish && !dishNext()) return fail(plate);
      // Before its dish, दो has to stand right next to it.
      if (word === "दो" && !dish) {
        if (!plate && !dishNext() && words[i] !== "कर") return fail(word);
        if (split.has(words)) return fail(word);
        two = true;
      }
      continue;
    }
    if (rupee) return fail(word);
    const food = match(menu);
    if (food) {
      if (dish && !dish.startsWith("something")) return fail(word);
      const variant = match(variants);
      dish = food + (variant ? " (" + variant + ")" : "");
      if (variant === "coastal") {
        const size = match(variants);
        if (size && size !== "coastal") dish += " (" + size + ")";
        else if (size) return fail(word);
      }
      continue;
    }
    const attr = match(attrs);
    if (attr) {
      if (
        ["veg", "vegetarian", "jain", "nonveg", "egg", "eggetarian"].includes(
          attr,
        )
      ) {
        if (diet) return fail(word);
        diet = attr;
        // "Something in veg".
        eat("में");
      } else {
        if (taste) return fail(word);
        taste = attr;
      }
      description.push(attr);
      continue;
    }
    const style = match(cuisines);
    if (style) {
      if (cuisine) return fail(word);
      cuisine = style;
      continue;
    }
    if (
      qty &&
      eat("कर दो") &&
      i === words.length &&
      !dish &&
      !action &&
      !description.length &&
      !city &&
      !time &&
      !budget &&
      !excluded.size &&
      !cart &&
      !cuisine &&
      !question
    )
      return "make it " + qty;
    return fail(word);
  }
  if (asked !== (asked && available)) return fail("क्या");
  if (question && action !== "show") return fail("?");
  if (people && qty) return fail("लोगों");
  if (cart && action !== "add" && action !== "remove") return fail("कार्ट");
  const exclude = [...excluded].join(" and ");
  if (
    !dish &&
    !action &&
    !qty &&
    !people &&
    !city &&
    !budget &&
    !time &&
    description.length === (declared ? 1 : 0) &&
    !cuisine &&
    (exclude || declared)
  )
    return [
      declared && "I am " + declared,
      exclude && (declaration ? "I am allergic to " : "without ") + exclude,
    ]
      .filter(Boolean)
      .join(", ");
  if (two && (!dish || general.test(dish))) return fail("दो");
  if ((!dish || dish.startsWith("something")) && (taste || diet || cuisine))
    dish = "food";
  if (!dish) return fail(s);
  if (
    (diet === "vegetarian" ||
      diet === "veg" ||
      diet === "jain" ||
      diet === "eggetarian") &&
    /chicken|fish|crab|mutton|prawn|rogan josh/.test(dish)
  )
    return fail(dish);
  if (
    (diet === "vegetarian" || diet === "veg" || diet === "jain") &&
    /^egg /.test(dish)
  )
    return fail(dish);
  if (
    (excluded.has("peanut") && dish.includes("peanut")) ||
    (excluded.has("egg") && /^egg /.test(dish)) ||
    (excluded.has("shellfish") && /crab|prawn/.test(dish)) ||
    (excluded.has("dairy") && /paneer|butter/.test(dish))
  )
    return fail(dish);
  return [
    action,
    qty || "",
    ...description,
    cuisine,
    dish,
    people ? "for " + people : "",
    action === "add" ? "to cart" : "",
    city && "in " + city,
    time ? "within " + time + " minutes" : "",
    budget ? "under " + budget : "",
    exclude && "without " + exclude,
  ]
    .filter(Boolean)
    .join(" ");
}

/** What a message says apart from the words that nobody knows. */
export type Partly = { words: string[]; english?: string; clear: boolean };
/** An unknown word that may itself forbid something. */
const forbids =
  /^(?:नही|नहि|नाही|नाव|नको|मना|सिवा.*|रहित|वर्जित|परहेज.*|एलर्ज.*|अलर्ज.*|खाता|खाती|खाते|फ्री|फ़्री|लेस|हटा.*|no|not|non|na|naav|nahi.*|mat|bina|without|avoid|except|free|less|minus|never|allerg.*|don.?t)$/u;
const joins = new Set(
  [...which, ...absent, ...negatives, misheardAbsence]
    .flatMap((w) => w.split(" "))
    .concat("बिना", "के", "और", "या")
    // These also count and ask.
    .filter((w) => !["दो", "देना", "चाहिए"].includes(w)),
);
/** Never a question next to an approval. The buttons are the only way to approve. */
const approving = /^(?:हाँ|हां|ठीक|कन्फ़र्म|कन्फर्म|पक्का|yes|ok|okay|confirm)$/u;
/** The same request, but never one that adds or orders. */
function showing(english: string) {
  if (/^(?:add|remove|make it|view|where)\b|\bto cart\b/.test(english)) return;
  if (commandValues.has(english) || /^(?:show|without|I am) /.test(english))
    return english;
  return "show " + english.replace(/^(?:order|I feel like having) /, "");
}
/**
 * When only some words are unknown: those words, what the rest means, and whether
 * the rest is safe to use without them. A negative or an allergy that is not
 * attached to an allergen that Genie knows makes it unsafe.
 */
export function partly(raw: string): Partly | undefined {
  if (!/[\u0900-\u097f]/u.test(raw) || requestHindi(raw)) return;
  const input = norm(raw).replace(/[०-९]/g, (c) =>
    String(c.charCodeAt(0) - 2406),
  );
  if (/\d[.,]\d/.test(input)) return;
  const all = wordsOf(input);
  const strange = (w: string) => !known.has(w) && !numeric.test(w);
  const words = [...new Set(all.filter(strange))];
  if (!words.length || words.some((w) => approving.test(w))) return;
  const read = (keep: string[]) => convert(keep.join(" "));
  const marked = all.map((w) => (strange(w) ? gap : w));
  const without = marked.filter((w) => w !== gap);
  const risky = all.some(
    (w, i) => guarded.has(w) || forbids.test(w) || whichAt(all, i),
  );
  // Commas separate "no peanuts" from "two dosa", so the marked text keeps them.
  let text = input;
  for (const w of words) text = text.replaceAll(w, gap);
  const safe = risky ? convert(text) : read(without);
  if (safe && !words.some((w) => forbids.test(w)))
    return { words, english: safe, clear: !!showing(safe) };
  // Only to show what was understood. It is never enough to go on.
  const near = marked.filter((w, i) => {
    if (w === gap) return false;
    if (w === "और" || w === "या")
      return marked[i - 1] !== gap && marked[i + 1] !== gap;
    return true;
  });
  let from = marked.indexOf(gap);
  let to = from + 1;
  while (from && joins.has(marked[from - 1])) from--;
  while (to < marked.length && (marked[to] === gap || joins.has(marked[to])))
    to++;
  return {
    words,
    english:
      safe ??
      read(near) ??
      read([...marked.slice(0, from), ...marked.slice(to)]),
    clear: false,
  };
}
/**
 * The message that follows the answers. It leaves out the allergens, and the other
 * words stop the order until the user settles them. Their mark keeps a word such as
 * "ko" from being read as ordinary English.
 */
export function avoiding(
  { english = "" }: Partly,
  allergens: string[],
  others: string[] = [],
) {
  const base = showing(english) ?? "";
  const avoid = [...allergens, ...others.map((w) => latin(w) + "_")];
  if (!avoid.length) return base;
  const more = avoid.join(" and ");
  if (!base) return "without " + more;
  return (
    base + (/\bwithout |allergic to /.test(base) ? " and " : " without ") + more
  );
}
const consonants: Record<string, string> = Object.fromEntries(
  "क k|ख kh|ग g|घ gh|ङ n|च ch|छ chh|ज j|झ jh|ञ n|ट t|ठ th|ड d|ढ dh|ण n|त t|थ th|द d|ध dh|न n|प p|फ ph|ब b|भ bh|म m|य y|र r|ल l|ळ l|व v|श sh|ष sh|स s|ह h"
    .split("|")
    .map((x) => x.split(" ")),
);
const vowels: Record<string, string> = Object.fromEntries(
  "अ a|आ a|इ i|ई i|उ u|ऊ u|ऋ ri|ए e|ऐ ai|ओ o|औ au|ऑ o|ऍ e|ा a|ि i|ी i|ु u|ू u|ृ ri|े e|ै ai|ो o|ौ au|ॉ o|ॅ e"
    .split("|")
    .map((x) => x.split(" ")),
);
/** A Hindi word in Latin letters, close to how people type it. */
export function latin(word: string) {
  const parts: { c: string; v: string }[] = [];
  for (const ch of word.normalize("NFD")) {
    const last = parts.at(-1);
    if (consonants[ch]) parts.push({ c: consonants[ch], v: "?" });
    else if (/[ा-ौॅॉृ]/u.test(ch) && last) last.v = vowels[ch] ?? "";
    else if (vowels[ch]) parts.push({ c: "", v: vowels[ch] });
    else if (ch === "्" && last) last.v = "";
    else if (ch === "़" && last)
      last.c = { j: "z", ph: "f", d: "r", dh: "rh" }[last.c] ?? last.c;
    else if ((ch === "ं" || ch === "ँ") && last)
      last.v = (last.v === "?" ? "a" : last.v) + "n";
    else if (/[a-z0-9]/i.test(ch)) parts.push({ c: ch, v: "" });
  }
  return parts
    .map(({ c, v }, i) => {
      const next = parts[i + 1];
      const silent =
        i > 0 &&
        (!next || (!!parts[i - 1].v && !!next.c && !/^\??$/.test(next.v)));
      if (v === "?") parts[i].v = v = silent ? "" : "a";
      return (c === "v" && i && !parts[i - 1].v ? "w" : c) + v;
    })
    .join("");
}

/** A converted request in plain words, to check before it is sent. */
export function understood(english: string) {
  if (commandValues.has(english)) return english;
  return english
    .replace(/^(?:order|show) /, "")
    .replace(/^(?!\d)([a-z ]+) food(?= |$)/, (_, words: string) => {
      const said = words.match(/south indian|north indian|street food|\S+/g)!;
      return "something " + said.join(" and ");
    })
    .replace(/\bnonveg\b/, "non-veg")
    .replace(/,? (without|within) /g, ", $1 ")
    .replace(/ under (\d+)/, ", under ₹$1");
}
const labels: Record<string, string> = {
  peanut: "मूंगफली",
  tree_nut: "मेवे",
  egg: "अंडा",
  dairy: "दूध",
  soy: "सोया",
  gluten: "ग्लूटेन",
  shellfish: "शेलफ़िश",
};
/** Every word for a dish that a message may use, generated plurals included. */
export const menuWords = () => [...menu];
const catalogueNames = new Map(
  Object.entries(dishNames).map(([hindi, name]) => [name, hindi]),
);
/** Kinds of dish that a list may be about, such as "3 dosa picks". */
const spokenNames = new Map([
  ...Object.entries({
    dosa: "डोसा",
    idli: "इडली",
    vada: "वड़ा",
    biryani: "बिरयानी",
    paneer: "पनीर",
    chicken: "चिकन",
    dal: "दाल",
    khichdi: "खिचड़ी",
    paratha: "पराठा",
  }),
  ...catalogueNames,
]);
const sizes = new Map(
  Object.entries({
    regular: "रेगुलर",
    combo: "कॉम्बो",
    special: "स्पेशल",
    large: "लार्ज",
    coastal: "कोस्टल",
  }),
);
/** The Hindi name of a dish with its size, or nothing when a part has none. */
export function hindiName(name: string) {
  const [plain, ...rest] = name.toLowerCase().split(/\s*\(/);
  const parts = [
    catalogueNames.get(plain.trim()),
    ...rest.map((size) => sizes.get(size.replace(/\)\s*$/, ""))),
  ];
  return parts.every((p) => p !== undefined) ? parts.join(" ") : undefined;
}
const spokenCities = new Map(
  Object.entries(cities).map(([hindi, city]) => [city, hindi]),
);
const kitchens = new Map(
  Object.entries({
    "south indian": "दक्षिण भारतीय खाना",
    "north indian": "उत्तर भारतीय खाना",
    chinese: "चाइनीज़ खाना",
    "street food": "स्ट्रीट फूड",
    healthy: "हेल्दी खाना",
    desserts: "मिठाई",
    seafood: "सीफूड",
    biryani: "बिरयानी",
  }),
);
type Words = [RegExp, (...parts: string[]) => string | undefined][];
const allergenList = (list: string) => {
  const names = list.split(/, | or /).map((x) => labels[x.replace(" ", "_")]);
  return names.every(Boolean) ? names.join(", ") : undefined;
};
const limits: Words = [
  [/^vegetarian$/, () => "शाकाहारी"],
  [/^Jain-friendly$/, () => "जैन"],
  [/^vegetarian or egg$/, () => "शाकाहारी या अंडा"],
  [/^non-vegetarian$/, () => "मांसाहारी"],
  [
    /^with no listed (.+)$/,
    (list) => {
      const names = allergenList(list);
      return names && "सूची में नहीं: " + names;
    },
  ],
  [/^spice (\d) or more$/, (n) => "तीखापन " + n + " या ज़्यादा"],
  [/^spice (\d) or less$/, (n) => "तीखापन " + n + " या कम"],
  [/^up to ₹(\d+) in total$/, (n) => "कुल " + n + " रुपये तक"],
  [/^up to ₹(\d+) each$/, (n) => "हर एक " + n + " रुपये तक"],
];
const sentences: Words = [
  [/^Your cart is empty$/, () => "आपका कार्ट खाली है"],
  [/^It is empty now$/, () => "अब कार्ट खाली है"],
  [/^Your cart is unchanged$/, () => "आपका कार्ट नहीं बदला"],
  [/^Which dish would you like to add\?$/, () => "आप क्या जोड़ना चाहेंगे?"],
  [/^Cart updated$/, () => "कार्ट अपडेट हुआ"],
  [/^Nothing has been placed$/, () => "ऑर्डर नहीं हुआ है"],
  [/^Subtotal ₹(\d+)$/, (n) => "कुल राशि " + n + " रुपये"],
  [
    /^You now have (.+)$/,
    (list) => {
      const items = list.split(/, (?=\d+ × )/).map((item) => {
        const [, count, name] = /^(\d+) × (.+)$/.exec(item) ?? [];
        const said = name && hindiName(name);
        return said && count + " " + said;
      });
      return items.every(Boolean)
        ? "अब आपके कार्ट में है " + items.join(", ")
        : undefined;
    },
  ],
  [
    /^Here(?: again)? (?:is|are) (\d+) (more )?(?:([a-z ]+) )?picks?(?: in ([A-Z][a-z]+))?(?:: (.+))?$/,
    (count, more, what, city, list) => {
      const dish = what && (spokenNames.get(what) ?? kitchens.get(what));
      const place = city && spokenCities.get(city);
      // Commas also separate the allergens of one limit.
      const said = list
        ?.split(/, (?=vegetarian|Jain|non-veg|with no|spice|up to|an est)/)
        .map((limit) => translate(limits, limit));
      if ((what && !dish) || (city && !place) || said?.some((x) => !x)) return;
      return [
        place && place + " में",
        dish && dish + " के",
        count,
        more && "और",
        "विकल्प" + (said ? ", " + said.join(", ") : ""),
      ]
        .filter(Boolean)
        .join(" ");
    },
  ],
];
function translate(words: Words, text: string) {
  for (const [pattern, say] of words) {
    const found = pattern.exec(text);
    if (found) return say(...found.slice(1));
  }
}
/**
 * The whole reply in Hindi, or nothing when any part of it has no Hindi words. The
 * caller then reads all of it in English, so that one reply never mixes the two.
 */
export function hindiSpeech(
  text: string,
  picks: Parameters<typeof hindiSummary>[0] = [],
) {
  const parts = text
    .trim()
    .split(/(?<=[.?!])\s+/)
    .map((part) => translate(sentences, part.replace(/\.$/, "")));
  if (!text.trim() || parts.some((p) => !p)) return;
  if (
    picks.some((p) => !hindiName(p.name) || p.allergens.some((a) => !labels[a]))
  )
    return;
  return (
    parts.map((p) => (p!.endsWith("?") ? p : p + "।")).join(" ") +
    (picks.length ? " " + hindiSummary(picks) : "")
  );
}
export function hindiSummary(
  picks: readonly {
    name: string;
    total: number;
    allergens: readonly string[];
  }[],
) {
  return (
    picks
      .map(
        (p) =>
          (hindiName(p.name) ?? p.name) +
          "। " +
          p.total +
          " रुपये। सूचीबद्ध एलर्जेन: " +
          (p.allergens.map((x) => labels[x] || x).join(", ") || "कोई दर्ज नहीं") +
          "।",
      )
      .join(" ") +
    " एलर्जी हो तो रेस्तराँ से पुष्टि करें। ऑर्डर की स्थिति और अंतिम राशि स्क्रीन पर जाँचें।"
  );
}
