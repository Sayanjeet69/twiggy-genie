/** Deliberately bounded draft conversion. Unconsumed text may contain a
 * restriction: reject the entire message instead of guessing or stripping it. */
const foods: Record<string, string> = {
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
  "मसाला डोसे": "masala dosa",
  चिकन: "chicken",

  "कुछ भी": "anything",
  "कुछ अच्छा": "something nice",
  "मसाला दोसा": "masala dosa",
  डोसा: "dosa",
  "मसाला डोसा": "masala dosa",
  इडली: "idli",
  वड़ा: "vada",
  समोसा: "samosa",
  बिरयानी: "biryani",
  "चिकन बिरयानी": "chicken biryani",
  पनीर: "paneer",
  "पाव भाजी": "pav bhaji",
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
  "छोले भटूरे": "chole bhature",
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
  "दूसरा जोड़ो": "add the second one",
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
};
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
  "खाना है": "order",
  "खाने का मन है": "I feel like having",
  दिखाओ: "show",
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
  चीनी: "chinese",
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
  जैन: "jain",
  मांसाहारी: "nonveg",
  "नॉन वेज": "nonveg",
  नॉनवेज: "nonveg",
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
  "नहीं चाहिए",
  "मत",
  "ना",
  "नहीं",
].map(norm);

export function requestHindi(
  raw: string,
  unknown?: (word: string) => void,
): string | undefined {
  if (!/[\u0900-\u097f]/u.test(raw)) return;
  const input = norm(raw).replace(/[०-९]/g, (c) =>
    String(c.charCodeAt(0) - 2406),
  );
  const fail = (word: string) => {
    unknown?.(word);
    return undefined;
  };
  if (/\d[.,]\d/.test(input)) return fail(input);
  const question = input.includes("?");
  const s = input
    .replace(/[,।.!?]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  const exact = command.get(s);
  if (exact && (!question || /^(show|view|where)/.test(exact))) return exact;
  const words = s.split(" ");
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
  function exclusion() {
    const start = i;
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
    time = 0,
    budget = 0,
    cart = false;
  const description: string[] = [];
  while (i < words.length) {
    const word = words[i];
    if (exclusion()) continue;
    if (word === "बिना") return fail(words[i + 1] ?? word);
    if (eat("कृपया", "प्लीज", "प्लीज़", "मुझे", "मेरे लिए", "please")) continue;
    if (eat("कार्ट में", "कार्ट से")) {
      if (cart) return fail(word);
      cart = true;
      continue;
    }
    if (eat("थोड़ा")) {
      if (words[i] !== "कम") return fail(word);
      continue;
    }
    if (word === "कुछ" && attrs.has(words[i + 1])) {
      i++;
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
      if (qty || n > 20) return fail(word);
      qty = n;
      continue;
    }
    if (rupee) return fail(word);
    const food = match(menu);
    if (food) {
      if (dish) return fail(word);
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
  if (question && action !== "show") return fail("?");
  if (cart && action !== "add" && action !== "remove") return fail("कार्ट");
  const exclude = [...excluded].join(" and ");
  if (
    !dish &&
    !action &&
    !qty &&
    !city &&
    !budget &&
    !time &&
    !description.length &&
    !cuisine &&
    exclude
  )
    return (declaration ? "I am allergic to " : "without ") + exclude;
  if (!dish && (taste || diet || cuisine)) dish = "food";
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
    action === "add" ? "to cart" : "",
    city && "in " + city,
    time ? "within " + time + " minutes" : "",
    budget ? "under " + budget : "",
    exclude && "without " + exclude,
  ]
    .filter(Boolean)
    .join(" ");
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
// Only translate known server wording. Keep unfamiliar warnings verbatim.
export function hindiReply(text: string) {
  return text
    .replace("Your cart is empty.", "आपका कार्ट खाली है।")
    .replace("Which dish would you like to add?", "आप क्या जोड़ना चाहेंगे?")
    .replace("Cart updated.", "कार्ट अपडेट हुआ।")
    .replace("You now have", "अब आपके कार्ट में है")
    .replace("Subtotal", "कुल राशि")
    .replace("Nothing has been placed.", "ऑर्डर नहीं हुआ है।")
    .replace("Which city", "कौन सा शहर")
    .replace(/₹(\d+)/g, "$1 रुपये");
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
          p.name +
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
