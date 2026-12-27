import type { Weather } from "../catalogue/weather.js";

// "Something for this heat" is about the weather, not about spice. These phrases are
// taken out before any limit is read. Only the words below are ever removed, and a
// clause with a negative word is left whole, so no exclusion can be lost.

export type Mood = Exclude<Weather["condition"], "mild">;
/** What the user said the weather is, or "live" when they ask about it. */
export type WeatherRequest = { mood: Mood | "live"; rest: string };

const suited =
  "(?:(?:suitable|good|nice|perfect|right|best|that (?:suits|fits|matches)|suited|to suit|to match)(?: for| to)? )?";
const lead =
  "(?:(?:for|in|during|on|with|by|according to|based on|given|to suit|to match) )?";
const which = "(?:this|the|today's|todays|current|such|a|an|my|our)";
const time =
  "(?:day|days|morning|afternoon|evening|night|weather|season|outside|here|today|tonight)";
const its =
  "(?:(?:since |because |as |when )?(?:it's|its|it is|the weather is) (?:(?:so|very|really|quite|too|a bit) )?)";
const outdoors =
  "(?: (?:outside|out|out there|out here|here|today|tonight|now|right now|weather))+";
const phrases: [WeatherRequest["mood"], string][] = [
  [
    "rain",
    `${its}(?:raining|rainy|pouring|drizzling|wet)(?:${outdoors})?` +
      `|${suited}${lead}(?:${which} )?(?:rainy|wet|stormy|monsoon) ${time}` +
      `|${suited}(?:for|in|during) (?:${which} )?(?:rain|rains|monsoon|drizzle)` +
      "|(?:baarish|barish|baarisho|barsaat)(?: (?:mein|me|main|ke liye|ho rahi hai|hai))?",
  ],
  [
    "hot",
    `${its}(?:hot|sunny|boiling|sweltering|humid|warm)${outdoors}` +
      `|${suited}${lead}(?:${which} )?(?:hot|sunny|humid|warm|summer) ${time}` +
      `|${suited}(?:for|in|during|to beat) (?:${which} )?(?:heat|summer)` +
      "|garmi(?: (?:mein|me|main|ke liye|hai|ho rahi hai))?" +
      "|(?:thanda|thandi)(?: (?:sa|si))?|(?:cooling|refreshing)",
  ],
  [
    "cool",
    `${its}(?:cold|chilly|freezing|cool)(?:${outdoors})?` +
      `|${suited}${lead}(?:${which} )?(?:cold|chilly|cool|winter|foggy) ${time}` +
      `|${suited}(?:for|in|during) (?:${which} )?(?:cold|winter|chill|fog)` +
      "|(?:sardi|thand)(?: (?:mein|me|main|ke liye|hai|ho rahi hai))?" +
      "|(?:garam|warm|warming)(?: (?:sa|si))?",
  ],
  [
    "live",
    `${suited}${lead}(?:${which} )?(?:current |live )?weather(?: (?:today|outside|now|right now|here))?` +
      "|(?:aaj ke |is |iss )?(?:mausam)(?: (?:ke hisaab se|ke hisab se|ke liye|mein|me))?",
  ],
];
const patterns = phrases.map(
  ([mood, text]) => [mood, new RegExp("\\b(?:" + text + ")\\b", "g")] as const,
);
/** "Right now" asks for the moment as a whole and has no words to take out. */
const moment =
  /^(?:what(?:'s| is) (?:good|nice|best)|what (?:should|can|do) (?:i|we)|what to) (?:to )?(?:eat|have|order)(?: right)? now\??$/;
const negative =
  /\b(?:no|not|nothing|never|without|avoid|except|don't|dont|doesn't|isn't|can't|cannot|won't|allerg\w*|nahi|nahin|nhi|mat|bina)\b/;

export function weatherRequest(raw: string): WeatherRequest | undefined {
  const text = raw.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");
  if (moment.test(text.trim())) return { mood: "live", rest: text.trim() };
  let mood: WeatherRequest["mood"] | undefined;
  // A comma or full stop ends a clause. Everything else stays with its negative.
  const rest = text
    .split(/([,;.!?]+)/)
    .map((clause) => {
      if (negative.test(clause)) return clause;
      for (const [name, pattern] of patterns)
        clause = clause.replace(pattern, () => {
          mood ??= name;
          return " ";
        });
      return clause;
    })
    .join("");
  if (!mood) return;
  return {
    mood,
    rest:
      rest
        .replace(/\s+/g, " ")
        .replace(/^[\s,;.!?]+/, "")
        .trim() || "suggest something",
  };
}
