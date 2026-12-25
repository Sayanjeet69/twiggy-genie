import type { RequestedDiet } from "./diet.js";
export const credentialLike =
  /[A-Za-z0-9_-]{43}|bearer\s|sk-|postgres(ql)?:\/\//i;
// Restrictions are only parsed in English and Romanized Hindi. Devanagari could
// carry an allergy that would be silently missed, so it is refused outright.
export const unsupportedScript = /\p{Script_Extensions=Devanagari}/u;
export const scriptNotice =
  "Devanagari text is not supported yet, so nothing was searched or changed. Please use English or Romanized Hindi, for example “moongfali nahi”.";
export type Limits = {
  blocked?: boolean;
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
};
export type ChatEvent =
  | { type: "tool"; name: string; ok: boolean }
  | {
      type: "answer";
      text: string;
      picks?: PickCard[];
      limits: Limits;
      orderId?: string;
      quote?: { reference: string; version: number };
    }
  | { type: "delta" | "error"; text: string }
  | { type: "done" };
