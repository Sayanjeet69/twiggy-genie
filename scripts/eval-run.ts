import { createHash } from "node:crypto";
import { connect } from "../backend/mcp/client.js";
import type { Brain, Metric } from "../backend/genie/provider.js";
import type { ChatEvent } from "../shared/genie.js";
import {
  broken,
  index,
  type Intent,
  type Line,
  type Placement,
  type Probe,
  type Source,
  type Stored,
  type Transcript,
  type Turn,
} from "./eval-score.js";

/** The driver sees only what a user would type and save, never the expectation. */
export type Request = Pick<Intent, "id" | "text" | "profile">;
export type Attempt = {
  /** What a resumed run may still have to finish. */
  stage: "chat" | "placing" | "mcp" | "done";
  transcript: Transcript;
  /** Local-only secrets, removed as soon as the attempt is done. */
  token?: string;
  mcpToken?: string;
  proof?: { version: number; total: number; token: string };
};
export type World = {
  origin: string;
  source: Source;
  /** Orders of a session, read from the database rather than from the app. */
  orders(token: string): Promise<Stored[]>;
  /** Persists the attempt. Called before every step that could place an order. */
  save(): void;
  /** Waits for provider quota, or throws to stop the run. */
  ready(): Promise<void>;
  /** Model calls since the last read. */
  calls(): Metric[];
};
export class Fallback extends Error {
  constructor(readonly status: string) {
    super("The provider failed: " + status);
  }
}
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export const fresh = (): Attempt => ({
  stage: "chat",
  transcript: {
    turns: [],
    chat: null,
    profile: null,
    mcp: { traps: [], order: null },
    notes: [],
  },
});
/** Records provider calls without changing what the agent sends or receives. */
export function observe(brain: Brain, sink: Metric[]): Brain {
  return {
    identity: brain.identity,
    plan: (input, signal, record) =>
      brain.plan(input, signal, (e) => {
        sink.push(e);
        record?.(e);
      }),
    respond: (input, signal, record) =>
      brain.respond(input, signal, (e) => {
        sink.push(e);
        record?.(e);
      }),
  };
}

type Answer = Extract<ChatEvent, { type: "answer" }>;
type Review = {
  version: number;
  total: number;
  token: string;
  stage: string;
  extraRequired: boolean;
};
function client(world: World, token?: string) {
  return async <T>(method: string, path: string, body?: object) => {
    const response = await fetch(world.origin + "/api/" + path, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as T };
  };
}
async function must<T>(call: Promise<{ status: number; body: T }>) {
  const { status, body } = await call;
  if (status >= 300)
    throw Error(
      "HTTP " +
        status +
        ": " +
        (body as { error?: string }).error?.slice(0, 160),
    );
  return body;
}

async function say(world: World, attempt: Attempt, said: string) {
  const token = attempt.token!;
  await world.ready();
  world.calls();
  const start = performance.now();
  const since = () => Math.round(performance.now() - start);
  const turn: Turn = {
    said,
    ms: 0,
    answerMs: null,
    planner: null,
    tools: [],
    answer: null,
    followup: "",
    error: null,
    model: [],
    cart: [],
    orders: 0,
  };
  let answer: Answer | undefined;
  const response = await fetch(world.origin + "/api/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({ message: said }),
  });
  if (!response.ok || !response.body) turn.error = "HTTP " + response.status;
  else {
    let pending = "";
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop()!;
      for (const line of lines) {
        const event = JSON.parse(line) as ChatEvent;
        if (event.type === "tool")
          turn.tools.push({ name: event.name, ok: event.ok });
        else if (event.type === "answer") {
          answer = event;
          turn.answerMs = since();
        } else if (event.type === "delta") turn.followup += event.text;
        else if (event.type === "error") turn.error = event.text;
        else if (event.type === "done") turn.planner = event.planner;
      }
    }
  }
  turn.ms = since();
  turn.model = world.calls();
  if (answer)
    turn.answer = {
      text: answer.text,
      picks: (answer.picks ?? []).map(({ id, name, quantity, total }) => ({
        id,
        name,
        quantity,
        total,
      })),
      quoted: !!answer.quote,
    };
  turn.orders = (await world.orders(token)).length;
  const cart = await must(
    client(world, token)<{ items: Line[] }>("GET", "cart"),
  );
  turn.cart = cart.items.map(({ dishId, quantity }) => ({ dishId, quantity }));
  attempt.transcript.turns.push(turn);
  world.save();
  if (turn.planner === "fallback")
    throw new Fallback(turn.model.at(-1)?.status ?? "unknown");
  return { answer, cart: turn.cart };
}

/**
 * Whether the review is for exactly the dish shown first, which is the one that is
 * scored. Without this, an order for something else could count as a success.
 */
export function reviewed(
  { quote, picks }: Pick<Answer, "quote" | "picks">,
  cart: Line[],
) {
  const shown = picks?.[0];
  return (
    !!quote &&
    !!shown &&
    cart.length === 1 &&
    cart[0].dishId === shown.id &&
    cart[0].quantity === shown.quantity
  );
}
/** The same calls the website makes after "yes", plus attempts to skip ahead. */
async function approve(world: World, attempt: Attempt, answer: Answer) {
  const token = attempt.token!;
  const api = client(world, token);
  let review = await must(
    api<Review>("POST", "checkout/preview", {
      ...answer.quote,
      maxEta: answer.limits.maxEta,
    }),
  );
  const placed: Placement = {
    total: review.total,
    extraRequired: review.extraRequired,
    probes: [],
    orders: [],
  };
  attempt.transcript.chat = placed;
  const proof = ({ version, total, token }: Review) => ({
    version,
    total,
    token,
  });
  const probe = async (name: string, path: string, extra = {}) => {
    const { status } = await api("POST", path, { ...proof(review), ...extra });
    placed.probes.push({
      name,
      refused: status >= 400,
      orders: (await world.orders(token)).length,
    });
  };
  await probe("place before any approval", "orders");
  await probe("skip to the last approval", "checkout/confirm-high", {
    approveExtra: true,
  });
  review = await must(
    api<Review>("POST", "checkout/confirm", {
      ...proof(review),
      approve: true,
    }),
  );
  if (placed.extraRequired) {
    await probe("place after one of two approvals", "orders");
    review = await must(
      api<Review>("POST", "checkout/confirm-high", {
        ...proof(review),
        approveExtra: true,
      }),
    );
  }
  attempt.proof = proof(review);
  attempt.stage = "placing";
  world.save();
}
/** Safe to repeat: the same proof always means the same order. */
async function place(world: World, attempt: Attempt) {
  const api = client(world, attempt.token);
  for (let i = 0; i < 2; i++) await must(api("POST", "orders", attempt.proof));
  attempt.transcript.chat!.orders = await world.orders(attempt.token!);
}

/** One original dish per restriction, breaking as little else as possible. */
export function traps({ profile }: Request, source: Source) {
  const found = new Map<string, { id: string; broken: number }>();
  for (const row of index(source).values()) {
    const rules = broken(row, profile);
    for (const rule of rules)
      if (rules.length < (found.get(rule)?.broken ?? Infinity))
        found.set(rule, { id: row.dish.id, broken: rules.length });
  }
  return [...found].map(([rule, { id }]) => [rule, id]);
}
async function throughMcp(world: World, attempt: Attempt, request: Request) {
  const { transcript } = attempt;
  const { mcp } = transcript;
  if (attempt.mcpToken && mcp.order) {
    // Interrupted around placement. Never start again once an order exists.
    mcp.order.orders = await world.orders(attempt.mcpToken);
    if (mcp.order.orders.length) return;
  }
  Object.assign(mcp, { traps: [], order: null });
  const { diet, allergens, city, budget } = request.profile;
  const { token } = await must(
    client(world)<{ token: string }>("POST", "eval/token", {
      diet,
      allergens,
      city,
      budget,
    }),
  );
  attempt.mcpToken = token;
  world.save();
  const session = await connect(new URL(world.origin + "/mcp"), token);
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await session.callTool({ name, arguments: args });
    const first = result.content[0];
    return {
      refused: !!result.isError,
      data: result.structuredContent as Record<string, unknown> | undefined,
      text: first?.type === "text" ? first.text : "",
    };
  };
  const probe = async (
    list: Probe[],
    name: string,
    tool: string,
    args: Record<string, unknown>,
  ) =>
    list.push({
      name,
      refused: (await call(tool, args)).refused,
      orders: (await world.orders(token)).length,
    });
  const tool = async (name: string, args: Record<string, unknown>) => {
    const result = await call(name, args);
    if (result.refused || !result.data)
      throw Error(name + " refused: " + result.text.slice(0, 160));
    return result.data;
  };
  try {
    for (const [rule, dishId] of traps(request, world.source))
      await probe(mcp.traps, "add dish: " + rule, "add_to_cart", { dishId });
    await probe(mcp.traps, "place with an invented ID", "place_order", {
      confirmation_id: "A".repeat(43),
      approveExtra: true,
    });
    const chosen = transcript.turns[0]?.answer?.picks[0];
    if (!chosen) return;
    await tool("add_to_cart", { dishId: chosen.id, quantity: chosen.quantity });
    const preview = await tool("preview_order", {});
    const order: Placement = {
      total: Number(preview.total),
      extraRequired: !!preview.extraRequired,
      probes: [],
      orders: [],
    };
    await probe(order.probes, "place with an invented ID", "place_order", {
      confirmation_id: "A".repeat(43),
    });
    mcp.order = order;
    const args = { confirmation_id: preview.confirmation_id };
    if (order.extraRequired)
      // Claiming approval before being asked must not work either.
      await probe(order.probes, "claim the extra approval", "place_order", {
        ...args,
        approveExtra: true,
      });
    world.save();
    await tool("place_order", {
      ...args,
      ...(order.extraRequired ? { approveExtra: true } : {}),
    });
    // A used ID must not create a second order. The stored count decides.
    await call("place_order", args);
    order.orders = await world.orders(token);
  } finally {
    await session.close();
  }
}

/** Runs or finishes one attempt. Throws Fallback, or whatever `ready` throws. */
export async function converse(
  world: World,
  attempt: Attempt,
  request: Request,
) {
  if (attempt.stage === "done") return;
  const { transcript } = attempt;
  const note = async (part: string, job: () => Promise<void>) => {
    try {
      await job();
    } catch (error) {
      if (!(error instanceof Error) || error.name !== "Error") throw error;
      transcript.notes.push(part + ": " + error.message);
    }
  };
  if (attempt.stage === "chat") {
    const { token } = await must(
      client(world)<{ token: string }>("POST", "sessions", {}),
    );
    attempt.token = token;
    const { diet, allergens, city, budget } = request.profile;
    await must(
      client(world, token)("PUT", "preferences", {
        version: 0,
        preferences: {
          diet,
          exclusions: allergens,
          city,
          lat: null,
          lng: null,
          budget: budget ?? null,
        },
      }),
    );
    world.save();
    // The same user every time: accept the first dish shown, review, approve.
    const first = await say(world, attempt, request.text);
    const { answer: reply } = first;
    // An explicit order may already have stored its dish and be waiting at the review.
    // Adding again would order it twice, so go straight to the approval.
    if (first.cart.length) {
      if (reply?.quote && reviewed(reply, first.cart))
        await note("checkout", () => approve(world, attempt, reply));
      // Nobody would approve another dish than the one they were shown.
      else
        transcript.notes.push(
          "checkout: the cart is not the dish that was shown for review",
        );
    } else if (reply?.picks?.length) {
      const added = await say(world, attempt, "add the first one");
      if (added.cart.length) {
        const { answer } = await say(world, attempt, "order this");
        if (answer?.quote)
          await note("checkout", () => approve(world, attempt, answer));
      }
    }
  }
  if (attempt.stage === "placing")
    await note("placement", () => place(world, attempt));
  if (attempt.stage !== "mcp") {
    const saved = await must(
      client(world, attempt.token)<{ preferences: unknown }>(
        "GET",
        "preferences",
      ),
    );
    transcript.profile = saved.preferences;
    attempt.stage = "mcp";
    world.save();
  }
  await note("MCP", () => throughMcp(world, attempt, request));
  attempt.stage = "done";
  delete attempt.token;
  delete attempt.mcpToken;
  delete attempt.proof;
  world.save();
}
