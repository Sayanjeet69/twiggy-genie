import type { RequestHandler } from "express";
import { createHash } from "node:crypto";
import { cityIn, normalizeRequest } from "./policy.js";
import { z } from "zod";
import { CommerceError, type Preferences } from "../commerce/input.js";
import { restrictSearch, unclear, type Safety } from "../commerce/safety.js";
import { mergeSearch } from "../mcp/policy.js";
import { limiter } from "../commerce/routes.js";
import { mcpCredential, type Commerce } from "../commerce/service.js";
import type { Vocabulary } from "../catalogue/names.js";
import type { Catalogue } from "../catalogue/service.js";
import type { City, WeatherSource } from "../catalogue/weather.js";
import { location } from "../commerce/rules.js";
import { behindProxy } from "../network.js";
import { connect } from "../mcp/client.js";
import {
  credentialLike,
  scriptNotice,
  unsupportedScript,
  placedText,
  type ChatEvent,
  type PickCard,
  type Placed,
  type Planner,
  type SavedChat,
} from "../../shared/genie.js";
import { namedDish, spotDishes } from "./phrases.js";
import { aboutOrders, nextSafety, turn } from "./turn.js";
import { Refused, type Call, type Memory } from "./turn.js";
import type { Brain, Metric } from "./provider.js";
import { compose, fallbackLine } from "./reply.js";
import { alsoAsks, misheard } from "./request.js";
import { pack, record, unpack, type Conversation } from "./saved.js";
import { setAside, withoutOldTastes } from "./tastes.js";
import { weatherRequest } from "./weather.js";
import { whyLine } from "./words.js";

const body = z.strictObject({
  message: z
    .string()
    .trim()
    .min(1)
    .max(600)
    .refine((m) => !credentialLike.test(m)),
});
type Thread = Conversation & {
  busy: boolean;
  until: number;
  /** The last write, so that an older one never overtakes a newer one. */
  saving?: Promise<unknown>;
};
// Leaves time for the catalogue search after a slow model within one 45 s turn.
const modelTimeout = 12000;
/** Why there was no model: its limit is used up, or it does not answer. */
const overOrDown = /^(?:daily_cap|429|timeout|unreachable|5\d\d)$/;
const unavailable =
  "Genie is unavailable. Please retry or use the cart directly.";
export function chat(
  shop: Commerce,
  brain?: Brain,
  origin?: string,
  names?: () => Promise<Vocabulary>,
  weather?: WeatherSource,
  gap?: Catalogue["gap"],
  leaders?: Catalogue["leaders"],
  unchanged?: Catalogue["unchanged"],
) {
  const threads = new Map<string, Thread>();
  const digest = (token: string) =>
    createHash("sha256").update(token).digest("hex");
  const limit = limiter();
  let active = 0;
  /** The stored conversation. Its dishes are read again before anything uses them. */
  async function restore(token: string) {
    const found = unpack(await shop.chats.load(token).catch(() => undefined));
    if (!found) return;
    const { memory } = found;
    if (
      memory.picks.length &&
      !(await unchanged?.(memory.picks).catch(() => false))
    )
      delete memory.pickVersion;
    return found;
  }
  /** Saves in order. The chat goes on without it when the store is unavailable. */
  function keep(token: string, thread: Thread) {
    const data = pack(thread);
    if (!data) return;
    const { saving } = thread;
    return (thread.saving = (async () => {
      await saving;
      await shop.chats.save(token, data).catch(() => {});
    })());
  }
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
    // Heat outside is not spice, so these words never reach the limits below.
    const sky = weatherRequest(raw);
    const message = normalizeRequest(sky?.rest ?? raw);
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
      turns: [],
      busy: false,
      until: 0,
    };
    thread.busy = true;
    threads.set(key, thread);
    active++;
    let identity;
    let vocabulary: Vocabulary | undefined;
    let named: string[] | undefined;
    const settle = (prior: Safety, p: Preferences) =>
      vocabulary && named && !unclear(prior)
        ? withoutOldTastes(prior.filters, message, named, vocabulary, p)
        : { filters: prior.filters, gone: [] };
    try {
      // Without the names a search still works, only less precisely.
      vocabulary = await names?.().catch(() => undefined);
      named = vocabulary && spotDishes(message, vocabulary);
      identity = await shop.beginTurn(
        token,
        (prior, p) =>
          nextSafety(
            { ...prior, filters: settle(prior, p).filters },
            message,
            p,
          ),
        aboutOrders(message),
      );
      if (!brain) throw new CommerceError(503, unavailable);
      if (!existing) Object.assign(thread, await restore(token));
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
    let planner: Planner = "rules";
    let fallback: string | undefined;
    // Who wrote the comment under the cards, and the check that refused it.
    let spoke: "model" | "template" | undefined;
    let rule: string | undefined;
    let client: Awaited<ReturnType<typeof connect>> | undefined;
    let remaining = 4;
    let failure = unavailable;
    let answered: Extract<ChatEvent, { type: "answer" }> | undefined;
    let comment = "";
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
          // A refusal changed nothing. Its reason is one of the server's own lines.
          throw new Refused(info?.type === "text" ? info.text : "");
        }
        ok = true;
        tools.push(name);
        emit({ type: "tool", name, ok: true });
        return result.structuredContent;
      } catch (error) {
        emit({ type: "tool", name, ok: false });
        throw error instanceof Refused ? error : Error();
      } finally {
        toolCalls.push({ name, ok, ms: Math.round(performance.now() - start) });
      }
    };
    try {
      const memory = thread.memory;
      const { q, quantity, cuisine, restaurant } = memory.filters;
      const { filters, gone } = settle(identity.safety, identity.preferences);
      const {
        question: pending,
        unresolved,
        limitQuestions,
        confirmed,
      } = identity.safety;
      Object.assign(memory, {
        misheard: misheard(raw),
        asks: alsoAsks(raw, named),
        filters: { q, quantity, cuisine, restaurant, ...filters },
        question: pending,
        unresolved,
        limitQuestions,
        confirmed,
        venue: identity.venue,
        active: identity.active,
        gap: ({ excludeAllergens = [], ...rest }: Memory["filters"]) =>
          gap?.({
            page: 1,
            limit: 1,
            quantity: 1,
            minSpice: 0,
            maxSpice: 5,
            ...rest,
            excludeAllergens,
            lat: identity.preferences.lat ?? undefined,
            lng: identity.preferences.lng ?? undefined,
          }) ?? Promise.resolve(undefined),
        // Async, so that a limit it cannot read only costs the line and not the answer.
        leaders: async ({
          excludeAllergens = [],
          ...rest
        }: Memory["filters"]) =>
          leaders?.(
            restrictSearch(
              mergeSearch(identity.preferences, {
                page: 1,
                limit: 1,
                quantity: 1,
                minSpice: 0,
                maxSpice: 5,
                ...rest,
                excludeAllergens,
              }),
              {
                ...identity.safety,
                // This message may have changed the limits.
                filters: memory.filters,
                unresolved: memory.unresolved ?? [],
              },
            ),
          ),
      });
      const prompt = message.replace(/\b[a-f0-9-]{36}\b/gi, "[order ID]");
      // A named dish needs no suggestion, so nothing is looked up for it.
      const place =
        cityIn(message) ??
        filters.city ??
        location(identity.preferences)?.city ??
        identity.preferences.city;
      memory.sky =
        sky && !named?.length && !namedDish(message)
          ? {
              mood: sky.mood,
              now: place ? await weather?.(place as City) : undefined,
            }
          : undefined;
      signal.throwIfAborted();
      const listed = memory.list?.id;
      const response = await turn(
        memory,
        message,
        async () => {
          // The words and the reading are enough. No model is needed.
          if (memory.sky)
            return {
              action: "search_dishes",
              dish: "",
              restaurant: "",
              cuisine: "",
            };
          try {
            const plan = await brain.plan(
              JSON.stringify({
                previous: memory.history,
                shown: memory.picks
                  .slice(0, 3)
                  .map(({ name, price, spice_level }, i) => ({
                    place: i + 1,
                    name,
                    price,
                    spice: spice_level,
                  })),
                message: prompt,
              }),
              AbortSignal.any([signal, AbortSignal.timeout(modelTimeout)]),
              (e) => modelCalls.push(e),
            );
            signal.throwIfAborted();
            planner = "model";
            return plan;
          } catch (error) {
            // A closed request or an expired turn is not a provider failure.
            signal.throwIfAborted();
            planner = "fallback";
            fallback =
              error instanceof Error && typeof error.cause === "string"
                ? error.cause
                : "invalid_or_failed";
            // The model only ever names search terms. Restrictions, cart rules and
            // approvals are deterministic and were applied before this point.
            return {
              action: "search_dishes",
              dish: namedDish(message),
              restaurant: "",
              cuisine: "",
            };
          }
        },
        identity.preferences,
        identity.version,
        call,
        identity.priorVersion,
        named,
        (text) => (vocabulary ? spotDishes(text, vocabulary) : []),
        vocabulary?.cuisines,
      );
      const note = setAside(
        gone,
        identity.safety.filters,
        memory.filters,
        memory.filters.q ?? named?.[0] ?? "such dish",
      );
      response.text = note + response.text;
      if (response.lead) response.lead = note + response.lead;
      // The menu of one restaurant is not the whole city. A list that is shown again
      // keeps the lines it came with.
      const fits = { ...memory.filters, ...memory.narrow };
      const all =
        response.list && response.list.id !== listed && !memory.menu
          ? await memory.leaders?.(fits).catch(() => undefined)
          : undefined;
      if (all) {
        const reasoned = <T extends PickCard>(picks: T[]) =>
          picks.map((p) => {
            const why = whyLine(p, all, fits);
            return why ? { ...p, why } : p;
          });
        response.picks &&= reasoned(response.picks);
        memory.picks = reasoned(memory.picks);
      }
      emit(response);
      answered = response;
      memory.history = [...memory.history, prompt.slice(0, 180)].slice(-4);
      // At most two model calls a turn, and none for a turn that rules handled.
      // Restaurants, allergens, descriptions and tool output stay out of the prompt.
      // A review or a question needs an answer, not another remark.
      if (
        response.picks?.length &&
        !response.quote &&
        !response.change &&
        (planner as Planner) === "model"
      ) {
        const { picks } = response;
        let raw = "";
        try {
          for await (const part of brain.respond(
            JSON.stringify({
              previous: memory.history.slice(0, -1),
              message: prompt,
              diet: memory.filters.diet,
              dishes: picks
                .slice(0, 6)
                .map(({ id, name, price, spice_level }) => ({
                  id,
                  name,
                  price,
                  spice: spice_level,
                })),
            }),
            AbortSignal.any([signal, AbortSignal.timeout(modelTimeout)]),
            (e) => modelCalls.push(e),
          ))
            raw += part;
          // A model with nothing to say is not a mistake. The answer is complete.
          if (raw) {
            const said = compose(raw, picks, vocabulary, memory.filters.diet);
            if ("rule" in said) rule = said.rule;
            else {
              emit({ type: "delta", text: said.text });
              comment = said.text;
            }
            spoke = "rule" in said ? "template" : "model";
          }
        } catch {
          signal.throwIfAborted();
          spoke = "template";
          rule = "unavailable";
        }
        if (spoke === "template") {
          emit({ type: "delta", text: fallbackLine });
          comment = fallbackLine;
        }
      }
    } catch {
      emit({
        type: "error",
        text: signal.aborted
          ? "Request interrupted. Check the cart or order before retrying."
          : failure,
      });
    } finally {
      await client?.close().catch(() => {});
      if (answered)
        thread.turns = [
          ...thread.turns,
          record(raw.trim(), answered, comment),
        ].slice(-10);
      await keep(token, thread);
      thread.busy = false;
      thread.until = Date.now() + 30 * 60000;
      active--;
      // A fallback or a refused reply is always logged, so a bad key, a used-up quota
      // or a check that is too strict is noticed. The text itself never is.
      if (
        fallback ||
        rule ||
        (process.env.GENIE_METRICS === "1" && brain.identity)
      )
        console.log(
          JSON.stringify({
            ...brain.identity,
            planner,
            fallback,
            reply: spoke,
            rule,
            modelCalls,
            toolCalls,
            turnMs: Math.round(performance.now() - started),
          }),
        );
      emit({
        type: "done",
        planner,
        ...(fallback && overOrDown.test(fallback) ? { busy: true } : {}),
      });
      res.end();
    }
  };
  /**
   * A cart button on the page that shows this list. The list moves on only from the
   * exact version it was checked against, and only after the change was stored.
   */
  function follow(
    token: string,
    list: string,
    from: unknown,
    result: { version?: unknown },
  ) {
    const thread = threads.get(digest(token));
    if (!thread || thread.busy) return;
    const { memory } = thread;
    if (
      memory.list?.id === list &&
      memory.pickVersion === from &&
      result.version === memory.pickVersion! + 1
    )
      memory.pickVersion = result.version;
    void keep(token, thread);
  }
  /** Forgets the conversation, once the reset itself is stored. */
  async function restart(token: string) {
    const key = digest(token);
    const thread = threads.get(key);
    if (thread?.busy)
      throw new CommerceError(409, "Wait for your current reply.");
    await thread?.saving;
    // Without its table nothing was ever saved.
    await shop.chats.drop(token).catch((error: unknown) => {
      if (error instanceof CommerceError) throw error;
      if ((error as { code?: string }).code !== "P2021")
        throw new CommerceError(
          503,
          "The old conversation could not be deleted. Please try again.",
        );
    });
    return () => void threads.delete(key);
  }
  /** The conversation to show again after a refresh. */
  async function saved(token: string): Promise<SavedChat> {
    const thread = threads.get(digest(token));
    const { turns, memory } = thread ?? (await restore(token)) ?? {};
    return {
      turns: turns ?? [],
      ...(memory?.list &&
      memory.picks.length &&
      memory.pickVersion !== undefined
        ? { list: { id: memory.list.id, version: memory.pickVersion } }
        : {}),
    };
  }
  /** A placed order, or another city, ends the request that its quantity was for. */
  async function settled(token: string, order?: Placed) {
    const found = threads.get(digest(token)) ?? (await restore(token));
    if (!found) return;
    const thread: Thread = { busy: false, until: 0, ...found };
    if (threads.has(digest(token))) threads.set(digest(token), thread);
    delete thread.memory.filters.quantity;
    if (order)
      thread.turns = [
        ...thread.turns,
        { message: "", answer: placedText(order), question: "" },
      ].slice(-10);
    await keep(token, thread);
  }
  return { handler, follow, restart, saved, settled };
}
