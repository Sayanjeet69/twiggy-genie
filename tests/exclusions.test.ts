import { describe, expect, it } from "vitest";
import { normalizeRequest } from "../backend/genie/policy.js";
import { nextSafety } from "../backend/genie/turn.js";
import type { Safety } from "../backend/commerce/safety.js";
import {
  allergenWords,
  avoiding,
  corpus,
  fresh,
  lateFrames,
  lastFrames,
  unseen,
  wanting,
  type Case,
} from "./exclusions.corpus.js";
import { nobody } from "./shop.js";

const labels = "peanut tree_nut gluten egg soy dairy shellfish".split(" ");
export const start: Safety = {
  filters: {},
  unresolved: [],
  limitQuestions: [],
};
const hear = (say: string, from = start) =>
  nextSafety(from, normalizeRequest(say), nobody);
function heard(say: string) {
  const { filters, unresolved } = hear(say);
  return {
    known: [...(filters.excludeAllergens ?? [])].sort(),
    ask: unresolved.filter((t) => labels.includes(t)).sort(),
    unknown: unresolved.filter((t) => !labels.includes(t)).sort(),
  };
}
const wanted = ({ known = [], ask = [], unknown = [] }: Case) => ({
  known: [...known].sort(),
  ask: [...ask].sort(),
  unknown: [...unknown].sort(),
});

describe("understanding exclusions", () => {
  it.each([...corpus, ...unseen, ...fresh])("$say", (c) => {
    expect(heard(c.say)).toEqual(wanted(c));
    expect(hear(c.say).question).toBeUndefined();
  });
  it.each([
    ["written first", corpus],
    ["written after the parser", unseen],
    ["written after its correction", fresh],
  ])(
    "misses no known allergen, and counts every other mistake · %s",
    (_, corpus) => {
      const count = {
        knownMissed: 0,
        knownFalse: 0,
        unknownMissed: 0,
        unknownFalse: 0,
      };
      const extra = (a: string[], b: string[]) =>
        a.filter((x) => !b.includes(x)).length;
      for (const c of corpus) {
        const [is, want] = [heard(c.say), wanted(c)];
        // Asking about an allergen catches it. Asking without a reason is a false alarm.
        count.knownMissed += extra(
          [...want.known, ...want.ask],
          [...is.known, ...is.ask],
        );
        count.knownFalse += extra(
          [...is.known, ...is.ask],
          [...want.known, ...want.ask],
        );
        count.unknownMissed += extra(want.unknown, is.unknown);
        count.unknownFalse += extra(is.unknown, want.unknown);
      }
      expect({ sentences: corpus.length, ...count }).toEqual({
        sentences: corpus.length,
        knownMissed: 0,
        knownFalse: 0,
        unknownMissed: 0,
        unknownFalse: 0,
      });
    },
  );
  const words = Object.entries(allergenWords);
  it.each([...avoiding, ...lateFrames, ...lastFrames])(
    "never misses X in: %s",
    (frame) => {
      for (const [word, label] of words) {
        const { known, ask } = heard(frame.replace("X", word));
        expect([...known, ...ask], word).toContain(label);
      }
    },
  );
  it.each(wanting)("hears no exclusion of X in: %s", (frame) => {
    for (const [word] of words)
      expect(heard(frame.replace("X", word)), word).toEqual(
        wanted({ say: "" }),
      );
  });
});
