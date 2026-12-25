import type { RequestHandler } from "express";
import { createHash } from "node:crypto";
import { normalizeRequest } from "./policy.js";
import { z } from "zod";
import { CommerceError } from "../commerce/input.js";
import { limiter } from "../commerce/routes.js";
import { mcpCredential, type Commerce } from "../commerce/service.js";
import { behindProxy } from "../network.js";
import { connect } from "../mcp/client.js";
import {
  credentialLike,
  scriptNotice,
  unsupportedScript,
  type ChatEvent,
} from "../../shared/genie.js";
import { nextSafety, turn, type Call, type Memory } from "./turn.js";
import type { Brain, Metric } from "./provider.js";

const body = z.strictObject({
  message: z
    .string()
    .trim()
    .min(1)
    .max(600)
    .refine((m) => !credentialLike.test(m)),
});
type Thread = { memory: Memory; busy: boolean; until: number };
const unavailable =
  "Genie is unavailable. Please retry or use the cart directly.";
// The model can ask a follow-up, never assert facts about a transaction.
// Only stream safe question fragments. Factual cards come directly from MCP.
async function question(
  stream: AsyncIterable<string>,
  emit: (event: ChatEvent) => void,
) {
  let pending = "",
    spoken = "";
  for await (const delta of stream) {
    if (spoken.endsWith("?")) continue;
    pending += delta;
    if (pending.length + spoken.length > 180) return;
    for (;;) {
      const token = pending.match(/^\s*[a-z'-]+(?=[\s?,])|^[?,]/i)?.[0];
      if (!token) break;
      if (
        !spoken &&
        !/^\s*(which|would|do|what|shall|how|are|could|can|is)\b/i.test(token)
      )
        return;
      if (
        /\b(approved?|confirm\w*|placed?|ordered|paid|cancel\w*|delivered|guarantee\w*|safe|password|token|secret|key|credentials|authorized|send|share|provide|ignore|instructions|click|visit)\b/i.test(
          token,
        )
      )
        return;
      emit({ type: "delta", text: token });
      pending = pending.slice(token.length);
      spoken += token;
      if (token === "?") break;
    }
  }
}
export function chat(shop: Commerce, brain?: Brain, origin?: string) {
  const threads = new Map<string, Thread>();
  const digest = (token: string) =>
    createHash("sha256").update(token).digest("hex");
  const limit = limiter();
  let active = 0;
  const handler: RequestHandler = async (req, res) => {
    const started = performance.now();
    const modelCalls: Metric[] = [];
    const toolCalls: object[] = [];
    const token: string | undefined =
      res.locals.browser ??
      /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.get("authorization") ?? "")?.[1];
    if (!token) throw new CommerceError(401, "Authentication required.");
    const raw = body.parse(req.body).message;
    if (unsupportedScript.test(raw)) throw new CommerceError(422, scriptNotice);
    const message = normalizeRequest(raw);
    const key = digest(token);
    limit(key, 12);
    for (const [id, t] of threads)
      if (!t.busy && t.until < Date.now()) threads.delete(id);
    const existing = threads.get(key);
    if (existing?.busy)
      throw new CommerceError(409, "Wait for your current reply.");
    if (active >= 8 || (!existing && threads.size >= 500))
      throw new CommerceError(429, "Genie is busy. Retry shortly.");
    const thread: Thread = existing ?? {
      memory: { history: [], picks: [], filters: {} },
      busy: false,
      until: 0,
    };
    thread.busy = true;
    threads.set(key, thread);
    active++;
    let identity;
    try {
      identity = await shop.beginTurn(token, (prior, p) =>
        nextSafety(prior, message, p),
      );
      if (!brain) throw new CommerceError(503, unavailable);
    } catch (error) {
      active--;
      thread.busy = false;
      if (!existing) threads.delete(key);
      throw error;
    }
    const stop = new AbortController();
    res.on("close", () => stop.abort());
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(45000)]);
    res.set({
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store, no-transform",
    });
    res.flushHeaders();
    function emit(event: ChatEvent) {
      if (!res.destroyed) res.write(JSON.stringify(event) + "\n");
    }
    let client: Awaited<ReturnType<typeof connect>> | undefined;
    let remaining = 3;
    let failure = unavailable;
    const tools: string[] = [];
    const call: Call = async (name: string, args) => {
      if (--remaining < 0 || name === "place_order") throw Error();
      if (name === "preview_order") args = { ...args, readOnly: true };
      const start = performance.now();
      let ok = false;
      failure =
        "Tool unavailable or request rejected. Refresh the cart and check the details before retrying.";
      try {
        signal.throwIfAborted();
        client ??= await connect(
          new URL(
            // On the host, stay inside this process instead of leaving through the edge.
            (origin && !behindProxy(req)
              ? origin
              : "http://127.0.0.1:" + req.socket.localPort) + "/mcp",
          ),
          mcpCredential(token),
          "auto",
          signal,
        );
        signal.throwIfAborted();
        const result = await client.callTool({ name, arguments: args });
        if (result.isError || !result.structuredContent) {
          const info = result.content[0];
          if (info?.type === "text" && /stale|expired|changed/i.test(info.text))
            failure =
              "Cart or checkout changed. Refresh your cart and request a new review.";
          throw Error();
        }
        ok = true;
        tools.push(name);
        emit({ type: "tool", name, ok: true });
        return result.structuredContent;
      } catch {
        emit({ type: "tool", name, ok: false });
        throw Error();
      } finally {
        toolCalls.push({ name, ok, ms: Math.round(performance.now() - start) });
      }
    };
    try {
      const memory = thread.memory;
      const { q, quantity, cuisine, restaurant } = memory.filters;
      const {
        filters,
        question: pending,
        unresolved,
        limitQuestions,
      } = identity.safety;
      Object.assign(memory, {
        filters: { q, quantity, cuisine, restaurant, ...filters },
        question: pending,
        unresolved,
        limitQuestions,
      });
      const prompt = message.replace(/\b[a-f0-9-]{36}\b/gi, "[order ID]");
      const response = await turn(
        memory,
        message,
        async () => {
          const plan = await brain.plan(
            JSON.stringify({ previous: memory.history, message: prompt }),
            signal,
            (e) => modelCalls.push(e),
          );
          signal.throwIfAborted();
          return plan;
        },
        identity.preferences,
        identity.version,
        call,
        identity.priorVersion,
      );
      emit(response);
      memory.history = [...memory.history, prompt.slice(0, 180)].slice(-2);
      // No names, descriptions, raw tool responses, IDs or credentials enter the second prompt.
      if (response.picks?.length && tools.length) {
        failure = "Follow-up unavailable. Check the verified details above.";
        await question(
          brain.respond(
            JSON.stringify({
              completed: tools,
              matches: response.picks?.length,
              hasOptions: !!response.picks?.length,
              diet: memory.filters.diet,
            }),
            signal,
            (e) => modelCalls.push(e),
          ),
          emit,
        );
      }
    } catch {
      emit({
        type: "error",
        text: signal.aborted
          ? "Request interrupted. Check the cart or order before retrying."
          : modelCalls.at(-1)?.status === "429"
            ? "Model request limit reached. Check any displayed results and wait before retrying."
            : failure,
      });
    } finally {
      await client?.close().catch(() => {});
      thread.busy = false;
      thread.until = Date.now() + 30 * 60000;
      active--;
      if (process.env.GENIE_METRICS === "1" && brain.identity)
        console.log(
          JSON.stringify({
            ...brain.identity,
            modelCalls,
            toolCalls,
            turnMs: Math.round(performance.now() - started),
          }),
        );
      emit({ type: "done" });
      res.end();
    }
  };
  return { handler };
}
