/** Deliberately bounded draft conversion. Unconsumed text may contain a
 * restriction: reject the entire message instead of guessing or stripping it. */
const foods: Record<string, string> = {
  डोसा: "dosa",
  "मसाला डोसा": "masala dosa",
  इडली: "idli",
  वड़ा: "vada",
  समोसा: "samosa",
  बिरयानी: "biryani",
  "चिकन बिरयानी": "chicken biryani",
  "पनीर बिरयानी": "paneer biryani",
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
  "और दिखाओ": "show more",
  "कम तीखा": "less spicy",
  "कुछ सस्ता दिखाओ": "show something cheaper",
};
export function requestHindi(raw: string): string | undefined {
  let s = raw
    .normalize()
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
    .replace(/[,।.!]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  if (!/[\u0900-\u097f]/.test(s)) return;
  if (!/^[\u0900-\u097f0-9₹ ]+$/u.test(s)) return;
  if (commands[s]) return commands[s];
  const allergy = /^(?:मुझे )?(.+) से एलर्जी है$/.exec(s);
  if (allergy) {
    const terms = allergy[1].split(" और ").map((word) => allergies[word]);
    if (terms.some((term) => !term)) return;
    return "I am allergic to " + terms.join(" and ");
  }
  const avoid = /^(?:मुझे )?([^ ]+) नहीं चाहिए$/.exec(s);
  if (avoid && allergies[avoid[1]]) return "without " + allergies[avoid[1]];
  const filters: string[] = [];
  function take(re: RegExp, convert: (key: string) => string | undefined) {
    const m = re.exec(s);
    if (!m) return;
    const result = convert(m[1]);
    if (!result) return;
    filters.push(result);
    s = s.replace(re, " ").trim().replace(/\s+/g, " ");
  }
  take(
    /(?:^| )((?!मिनट )[^ ]+) में(?= |$)/,
    (k) => cities[k] && "in " + cities[k],
  );
  take(
    /(?:^| )([1-9][0-9]{0,2}) मिनट (?:में|के अंदर)(?= |$)/,
    (k) => "within " + k + " minutes",
  );
  take(
    /(?:^| )₹?([1-9][0-9]{0,4}|तीन सौ|पाँच सौ)(?: (?:रुपये|रुपए))? (?:के अंदर|से कम|तक)(?= |$)/,
    (k) => "under " + (k === "तीन सौ" ? 300 : k === "पाँच सौ" ? 500 : k),
  );
  take(
    /(?:^| )बिना ([^ ]+)(?: के)?(?= |$)/,
    (k) => allergies[k] && "without " + allergies[k],
  );
  take(
    /(?:^| )([^ ]+) के बिना(?= |$)/,
    (k) => allergies[k] && "without " + allergies[k],
  );
  take(/(?:^| )([^ ]+) नहीं$/, (k) => allergies[k] && "without " + allergies[k]);
  if (!s && filters.length === 1 && filters[0].startsWith("without "))
    return filters[0];
  const browse = /(?:^| )(दिखाओ|दिखाइए|बताओ|सुझाओ)$/.test(s);
  const order = /(?:^| )(चाहिए|ऑर्डर करो|ऑर्डर कर दो|मंगाओ)$/.test(s);
  s = s
    .replace(/^मुझे /, "")
    .replace(/^कुछ (?=तीखा |शाकाहारी |वेज )/, "")
    .replace(/ (दिखाओ|दिखाइए|बताओ|सुझाओ|चाहिए|ऑर्डर करो|ऑर्डर कर दो|मंगाओ)$/, "");
  const qty: Record<string, string> = {
    एक: "1",
    दो: "2",
    तीन: "3",
    चार: "4",
    पाँच: "5",
  };
  const attrs: Record<string, string> = {
    तीखा: "spicy",
    "कम तीखा": "mild",
    शाकाहारी: "vegetarian",
    वेज: "veg",
    जैन: "jain",
  };
  const parts: string[] = [];
  const q = /^(एक|दो|तीन|चार|पाँच|[1-9]) /.exec(s);
  if (q) {
    parts.push(qty[q[1]] || q[1]);
    s = s.slice(q[0].length);
  }
  for (let i = 0; i < 2; i++) {
    const a = /^(तीखा|कम तीखा|शाकाहारी|वेज|जैन) /.exec(s);
    if (!a) break;
    parts.push(attrs[a[1]]);
    s = s.slice(a[0].length);
  }
  const dish = Object.entries(foods).find(
    ([name]) => name.normalize() === s,
  )?.[1];
  if (!dish) return;
  return [browse ? "show" : order ? "order" : "", ...parts, dish, ...filters]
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
