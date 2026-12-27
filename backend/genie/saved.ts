import { z } from "zod";
import type { ChatEvent, SavedTurn } from "../../shared/genie.js";
import type { Memory } from "./turn.js";

// What a conversation needs to go on after a restart. Limits, the cart and the
// restaurant are read again for each message, so they are not kept here. Neither is
// anything about a review: the user asks for a new one.
const card = z.looseObject({
  id: z.string(),
  name: z.string(),
  price: z.number(),
  quantity: z.number(),
  allergens: z.array(z.string()),
  explanation: z.array(z.string()),
  restaurant: z.looseObject({ id: z.string(), city: z.string() }),
});
const schema = z.object({
  v: z.literal(1),
  turns: z
    .array(
      z.looseObject({
        message: z.string(),
        answer: z.string(),
        picks: z.array(card).optional(),
      }),
    )
    .max(10),
  memory: z.looseObject({
    filters: z.record(z.string(), z.unknown()),
    picks: z.array(card),
    history: z.array(z.string()),
  }),
});
export type Conversation = { memory: Memory; turns: SavedTurn[] };
/** Looks like a session token, a confirmation or the reference of a quote. */
const secret = /[A-Za-z0-9_-]{43}/;

export function pack({ memory, turns }: Conversation): object | undefined {
  const { q, quantity, cuisine, restaurant } = memory.filters;
  const { picks, history, order, menu, narrow, list, pickVersion } = memory;
  const { focus, pending, wanted, missed, widen, asked } = memory;
  const data = {
    v: 1,
    turns: turns.slice(-10),
    memory: {
      filters: { q, quantity, cuisine, restaurant },
      picks,
      history,
      order,
      menu,
      narrow,
      list,
      pickVersion,
      focus,
      pending,
      wanted,
      missed,
      widen,
      asked,
    },
  };
  return secret.test(JSON.stringify(data)) ? undefined : data;
}
export function unpack(data: unknown): Conversation | undefined {
  const found = schema.safeParse(data);
  return found.success ? (found.data as unknown as Conversation) : undefined;
}
/** One finished exchange. A review, a switch or a city offer has to be asked again. */
export function record(
  message: string,
  answer: Extract<ChatEvent, { type: "answer" }>,
  question: string,
): SavedTurn {
  const { picks, list, weather, resume } = answer;
  return {
    message,
    answer: answer.quote
      ? (answer.lead ?? "Your cart was ready to review.") +
        " Say “order this” for a new review."
      : answer.text,
    question: question.endsWith("?") ? question : "",
    ...(picks && { picks }),
    ...(list && { list: list.id }),
    ...(weather && { weather }),
    ...(resume && { resume }),
  };
}
