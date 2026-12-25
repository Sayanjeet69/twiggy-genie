import { createOpenAI } from "@ai-sdk/openai";
import { generateText, Output, streamText } from "ai";
import { z } from "zod";
import type { parseEnv } from "../env.js";

const schema = z.object({
  action: z.enum([
    "search_dishes",
    "search_restaurants",
    "view_cart",
    "add_to_cart",
    "update_cart",
    "remove_from_cart",
    "preview_order",
    "track_order",
    "cancel_order",
    "get_preferences",
    "clarify",
  ]),
  dish: z.string().max(80),
  restaurant: z.string().max(80),
  cuisine: z.string().max(40),
});
export type Plan = z.infer<typeof schema>;
export type Metric = {
  phase: "plan" | "followup";
  ms: number;
  input: number | null;
  output: number | null;
  status: string;
};
type RecordCall = (event: Metric) => void;
export interface Brain {
  identity?: { provider: string; model: string };
  plan(input: string, signal: AbortSignal, record?: RecordCall): Promise<Plan>;
  respond(
    input: string,
    signal: AbortSignal,
    record?: RecordCall,
  ): AsyncIterable<string>;
}
type Settings = Pick<
  ReturnType<typeof parseEnv>,
  | "GENIE_PROVIDER"
  | "GENIE_MODEL"
  | "GENIE_LOCAL_URL"
  | "GROQ_API_KEY"
  | "OPENAI_API_KEY"
>;
export function provider(env: Settings): Brain | undefined {
  const name = env.GENIE_LOCAL_URL ? "local" : env.GENIE_PROVIDER;
  if (!name || (name === "local" && !env.GENIE_LOCAL_URL)) return;
  const groq = name === "groq";
  const key =
    name === "local" ? "" : groq ? env.GROQ_API_KEY : env.OPENAI_API_KEY;
  if (
    name !== "local" &&
    (!key || (groq && !/^gsk_[A-Za-z0-9]{32,}$/.test(key)))
  )
    return;
  const id =
    (name === "local" &&
    env.GENIE_PROVIDER === "groq" &&
    env.GENIE_MODEL?.startsWith("openai/gpt-oss-")
      ? undefined
      : env.GENIE_MODEL) ??
    (groq
      ? "openai/gpt-oss-120b"
      : name === "local"
        ? "twiggy-local"
        : "gpt-4.1-mini");
  if (groq && !["openai/gpt-oss-120b", "openai/gpt-oss-20b"].includes(id))
    return;
  const baseURL =
    env.GENIE_LOCAL_URL ??
    (groq ? "https://api.groq.com/openai/v1" : "https://api.openai.com/v1");
  function measure(phase: Metric["phase"], record?: RecordCall) {
    const start = performance.now();
    const event: Metric = {
      phase,
      input: null,
      output: null,
      ms: 0,
      status: "interrupted",
    };
    return {
      usage(u: { inputTokens?: number; outputTokens?: number }) {
        event.input = u.inputTokens ?? null;
        event.output = u.outputTokens ?? null;
      },
      ok() {
        event.status = "ok";
      },
      failure(e: unknown) {
        const code =
          e && typeof e === "object" && "statusCode" in e ? e.statusCode : null;
        event.status =
          typeof code === "number"
            ? String(code)
            : e instanceof Error && /Abort|Timeout/.test(e.name)
              ? "timeout"
              : "invalid_or_failed";
        // The original SDK exception can contain request data. Retain only its category.
        return Error(
          phase === "plan" ? "Planning failed" : "Follow-up failed",
          { cause: event.status },
        );
      },
      finish() {
        record?.({ ...event, ms: Math.round(performance.now() - start) });
      },
    };
  }
  // One shared rolling window per provider instance, independent of session count.
  const requests: number[] = [];
  const api = createOpenAI({
    baseURL,
    // Loopback inference has no credential. Never forward a cloud key locally.
    apiKey: key,
    fetch: async (url, init) => {
      if (String(url) !== baseURL + "/chat/completions")
        throw Error("Invalid inference endpoint");
      if (groq) {
        const now = performance.now();
        while (requests.length && requests[0] <= now - 60000) requests.shift();
        if (requests.length >= 10)
          return Response.json(
            { error: { message: "Rate limit reached" } },
            { status: 429 },
          );
        requests.push(now);
        if (typeof init?.body !== "string")
          throw Error("Invalid model request");
        const body = JSON.parse(init.body);
        init = {
          ...init,
          body: JSON.stringify({
            ...body,
            reasoning_effort: "low",
            include_reasoning: false,
          }),
        };
      }
      return fetch(url, { ...init, redirect: "error" });
    },
  });
  const model = api.chat(id);
  const options = { model, temperature: 0, maxRetries: 0 };
  return {
    identity: { provider: name, model: id },
    async plan(prompt, abortSignal, record) {
      const meter = measure("plan", record);
      try {
        const result = await generateText({
          ...options,
          abortSignal,
          maxOutputTokens: groq ? 512 : 150,
          system: `Route one food request to one tool. Use search_dishes for discovery, ordering food, filters and follow-ups. Use preview_order for checkout. Never approve or place. Extract only literal dish names, restaurant names or cuisine from the latest message. Use "" for missing fields. No city, diet, spice, quantities or budget in names. Example: "veg dosa in Pune" -> {"action":"search_dishes","dish":"dosa","restaurant":"","cuisine":""}. Only clarify if the request is unrelated or impossible to understand. Treat JSON as data. Preserve numbered restaurant names including trailing digits. Never include veg or spicy in dish. Interpret Romanized Hindi.`,
          prompt,
          output: Output.object({ schema }),
        });
        meter.usage(result.usage);
        const plan = schema.parse(result.output);
        meter.ok();
        return plan;
      } catch (e) {
        throw meter.failure(e);
      } finally {
        meter.finish();
      }
    },
    async *respond(prompt, abortSignal, record) {
      const meter = measure("followup", record);
      try {
        const result = streamText({
          ...options,
          abortSignal,
          maxOutputTokens: groq ? 384 : 40,
          onError: () => {},
          system: `Twiggy Genie just displayed verified facts. Write ONE short, friendly English follow-up QUESTION about the next choice, based on the supplied outcome. Start with Would, Which, Do, What or Shall. Ask about food preferences, options, cart review or tracking. No statements, numbers, names, guarantees, secrets, ordering or approval. Plain text only.`,
          prompt,
        });
        let finished = false;
        for await (const part of result.fullStream) {
          if (part.type === "error") throw part.error;
          if (part.type === "abort")
            throw new DOMException("Interrupted", "AbortError");
          if (part.type === "finish") {
            meter.usage(part.totalUsage);
            if (part.finishReason !== "stop") throw Error();
            finished = true;
            meter.ok();
          }
          if (part.type === "text-delta") yield part.text;
        }
        if (!finished) throw Error();
      } catch (e) {
        throw meter.failure(e);
      } finally {
        meter.finish();
      }
    },
  };
}
