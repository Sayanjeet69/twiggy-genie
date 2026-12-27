import type { RequestedDiet } from "./diet.js";
export const credentialLike =
  /[A-Za-z0-9_-]{43}|bearer\s|sk-|postgres(ql)?:\/\//i;
// Restrictions are only parsed in English and Romanized Hindi. Any other script
// could carry an allergy that would be silently missed, so it is refused outright.
// Letters, marks and digits must be Latin or shared by all scripts. Mathematical
// and full-width letters look Latin but the parser cannot read them either.
export const unsupportedScript =
  /(?![\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}])[\p{L}\p{M}\p{N}]|\p{Script_Extensions=Devanagari}|[\u{1D400}-\u{1D7FF}\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A]/u;
export const scriptNotice =
  "This script is not supported yet, so nothing was searched or changed. Please use English or Romanized Hindi, for example “moongfali nahi”.";
/** Shown with every list of dishes, not in each reply. The review has its own. */
export const allergyNotice =
  "Allergens come from catalogue labels only. Cross-contact is unknown, so check with the restaurant if you have an allergy.";
/** Exclusions the catalogue cannot verify: still to be answered, or kept. */
export type Restriction = { pending: string[]; confirmed: string[] };
const spoken: Record<string, string> = {
  peanut: "peanuts",
  tree_nut: "tree nuts",
};
/** How a diet is written for the user, in a list of limits and in a review. */
export const dietNames: Record<RequestedDiet, string> = {
  veg: "vegetarian",
  jain: "Jain-friendly",
  egg: "egg dishes",
  eggetarian: "vegetarian or egg",
  nonveg: "non-vegetarian",
};
export const nameOf = (term: string) => spoken[term] ?? term.replace(/_$/, "");
/** What dictation writes for an allergen. Only a guess, which the user confirms. */
const misheard = new Map([
  ["shells", "shellfish"],
  ["shell", "shellfish"],
  ["soye", "soy"],
]);
export const guessOf = (term: string) => misheard.get(term);
export const avoidQuestion = (term: string) => {
  const guess = guessOf(term);
  return guess
    ? "Did you mean " + guess + "?"
    : "Do you need to avoid " + nameOf(term) + "?";
};
export const unverified = (terms: string[]) =>
  "The catalogue cannot verify " +
  terms.map(nameOf).join(", ") +
  ", so I cannot add dishes or check out. Please ask the restaurant directly.";
export type Limits = {
  blocked?: boolean;
  restriction?: Restriction;
  diet?: RequestedDiet;
  excludeAllergens?: string[];
  maxTotal?: number;
  maxPrice?: number;
  maxEta?: number;
  city?: string;
};
export type PickCard = {
  id: string;
  name: string;
  restaurant: { id: string; name: string; city: string };
  spice_level?: number;
  price: number;
  quantity: number;
  total: number;
  allergens: string[];
  explanation: string[];
  /** What sets it apart from everything that fits, when something does. */
  why?: string;
  rating?: number;
  eta?: { kind: string; minutes: number | null };
};
/** A restaurant switch that is waiting for the user's own approval in the browser. */
export type Change = {
  dishId: string;
  name: string;
  quantity: number;
  version: number;
  from: string;
  to: string;
};
/** Another city that the user named. Only their tap in the browser changes it. */
export type Move = { from: string; to: string };
/** A misheard word, and the same request with the word that was probably meant. */
export type Guess = { meant: string; message: string };
/** A live reading for a supported city. Shown only with its source. */
export type WeatherNote = {
  city: string;
  temperature: number;
  condition: "rain" | "hot" | "cool" | "mild";
  label: string;
  observedAt: string;
  source: "Open-Meteo";
};
/** Names the shown dishes and the cart version that they were checked against. */
export type ListRef = { id: string; version: number };
export type Placed = {
  total: number;
  items: { name: string; quantity: number }[];
};
/** The long order ID stands in the order details. */
export const placedText = ({ items, total }: Placed) =>
  "Order placed: " +
  items.map((i) => i.quantity + " × " + i.name).join(", ") +
  ", ₹" +
  total +
  ". This is a simulated order. You can follow it in Orders.";
/** One exchange of a conversation that is shown again after a refresh. */
export type SavedTurn = {
  /** Empty when Genie spoke without a message, such as after an order. */
  message: string;
  answer: string;
  question: string;
  picks?: PickCard[];
  list?: string;
  weather?: WeatherNote;
  resume?: true;
};
export type SavedChat = { turns: SavedTurn[]; list?: ListRef };
export type ChatEvent =
  | { type: "tool"; name: string; ok: boolean }
  | {
      type: "answer";
      text: string;
      picks?: PickCard[];
      list?: ListRef;
      change?: Change;
      move?: Move;
      guess?: Guess;
      /** The rest of the message waits for the answer about an ingredient. */
      resume?: true;
      limits: Limits;
      orderId?: string;
      quote?: { reference: string; version: number };
      /** Only when the reply used this reading. */
      weather?: WeatherNote;
      /** What Genie just did, to stand above the browser's own review of the quote. */
      lead?: string;
    }
  | { type: "delta" | "error"; text: string }
  // Which planner handled the turn. Rules need no model. Fallback means it failed.
  // Busy means that the AI is over its limit or down, not that its answer was wrong.
  | { type: "done"; planner: Planner; busy?: true };
export type Planner = "model" | "fallback" | "rules";
