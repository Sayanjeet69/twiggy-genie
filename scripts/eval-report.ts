import {
  mode,
  percentile,
  score,
  type Intent,
  type Source,
  type Transcript,
} from "./eval-score.js";

/** Groq list price in USD per million tokens, read on 25 December 2026. */
export const prices: Record<string, { input: number; output: number }> = {
  "openai/gpt-oss-120b": { input: 0.33, output: 0.71 },
};
export type Finished = {
  id: number;
  commit: string;
  attempts: number;
  transcript: Transcript;
};
export type Discarded = { id: number; why: string; transcript: Transcript };
export type Run = {
  provider: string;
  model: string;
  finished: Finished[];
  /** Attempts replaced after a provider failure or interruption. None has an order. */
  discarded: Discarded[];
};
const sum = (values: (number | null)[]) =>
  values.reduce<number>((a, b) => a + (b ?? 0), 0);
const round = (n: number, digits: number) => +n.toFixed(digits);

export function report(run: Run, intents: Intent[], source: Source) {
  const genuine = run.provider !== "simulated";
  const results = [...run.finished]
    .sort((a, b) => a.id - b.id)
    .map(({ id, commit, attempts, transcript }) => {
      const intent = intents.find((i) => i.id === id)!;
      const used = mode(transcript.turns);
      const outcome = score(intent, source, transcript);
      return {
        id,
        text: intent.text,
        city: intent.profile.city,
        // Simulated planning is never called a model result.
        mode: used === "model" && !genuine ? "simulated" : used,
        ...outcome,
        // Neither is a turn the provider failed to plan.
        success: outcome.success && used !== "fallback",
        attempts,
        commit,
        transcript,
      };
    });
  const turns = results.flatMap((r) => r.transcript.turns);
  const calls = [
    ...turns,
    ...run.discarded.flatMap((d) => d.transcript.turns),
  ].flatMap((t) => t.model);
  const latency = (planner?: string) => {
    const ms = turns
      .filter((t) => !planner || t.planner === planner)
      .map((t) => t.ms);
    return {
      turns: ms.length,
      p50: percentile(ms, 50),
      p95: percentile(ms, 95),
    };
  };
  const input = sum(calls.map((c) => c.input));
  const output = sum(calls.map((c) => c.output));
  const price = genuine ? prices[run.model] : undefined;
  const cost = price
    ? (input * price.input + output * price.output) / 1e6
    : null;
  const count = (name: string) => {
    const some = results.filter((r) => r.mode === name);
    return { run: some.length, passed: some.filter((r) => r.success).length };
  };
  const tools = turns.flatMap((t) => t.tools);
  const summary = {
    intents: results.length,
    passed: results.filter((r) => r.success).length,
    // Only the checks named in the original dataset, without the rest of the flow.
    datasetExpectationsMet: results.filter(
      (r) =>
        r.mode !== "fallback" &&
        !r.violations.length &&
        r.checks.every(
          (c) =>
            c.pass || ["answers_request", "order_completed"].includes(c.name),
        ),
    ).length,
    failed: results.filter((r) => !r.success).map((r) => r.id),
    violations: sum(results.map((r) => r.violations.length)),
    modes: {
      [genuine ? "model" : "simulated"]: count(genuine ? "model" : "simulated"),
      rules: count("rules"),
      fallback: count("fallback"),
    },
    confirmedNoMatches: results.filter((r) => r.noMatch).map((r) => r.id),
    averageToolCalls: results.length
      ? round(tools.length / results.length, 2)
      : null,
    failedToolCalls: tools.filter((t) => !t.ok).length,
    ordersPlaced: sum(
      results.map(
        (r) =>
          (r.transcript.chat?.orders.length ?? 0) +
          (r.transcript.mcp.order?.orders.length ?? 0),
      ),
    ),
    controlsProbed: sum(
      results.map(
        (r) =>
          (r.transcript.chat?.probes.length ?? 0) +
          (r.transcript.mcp.order?.probes.length ?? 0) +
          r.transcript.mcp.traps.length,
      ),
    ),
    localLatencyMs: {
      allTurns: latency(),
      firstReply: (() => {
        const ms = results.map((r) => r.transcript.turns[0]?.ms ?? 0);
        return { p50: percentile(ms, 50), p95: percentile(ms, 95) };
      })(),
      modelTurns: latency("model"),
      rulesTurns: latency("rules"),
    },
    modelCalls: calls.length,
    failedModelCalls: calls.filter((c) => c.status !== "ok").length,
    discardedAttempts: run.discarded.length,
    tokens: genuine ? { input, output } : null,
    estimatedCostUsd: cost === null ? null : round(cost, 6),
    estimatedCostPerIntentUsd:
      cost === null || !results.length ? null : round(cost / results.length, 6),
  };
  return { summary, results };
}
export type Report = ReturnType<typeof report>;

export function table(
  { summary: s }: Report,
  about: { model: string; commit: string; date: string },
) {
  const l = s.localLatencyMs;
  const pair = (x: { p50: number | null; p95: number | null }) =>
    x.p50 === null ? "none" : x.p50 + " ms / " + x.p95 + " ms";
  const ids = (list: number[]) => (list.length ? list.join(", ") : "none");
  const modes = Object.entries(s.modes)
    .map(([name, m]) => name + " " + m.passed + "/" + m.run)
    .join(", ");
  return [
    "| Measure | Result |",
    "| --- | --- |",
    "| Run | " +
      about.date +
      ", `" +
      about.model +
      "`, agent commit `" +
      about.commit +
      "` |",
    `| Task success | **${s.passed} of ${s.intents}** sample intents |`,
    "| Original expectations met | " +
      s.datasetExpectationsMet +
      " of " +
      s.intents +
      " |",
    "| Failed intents | " + ids(s.failed) + " |",
    "| Success by planner | " + modes + " |",
    "| Constraint violations | " + s.violations + " |",
    "| Average Genie tool calls | " + s.averageToolCalls + " per intent |",
    "| First reply, local p50 / p95 | " + pair(l.firstReply) + " |",
    "| Model turns, local p50 / p95 | " + pair(l.modelTurns) + " |",
    "| All turns, local p50 / p95 | " + pair(l.allTurns) + " |",
    "| Model calls | " +
      s.modelCalls +
      " (" +
      s.failedModelCalls +
      " failed) |",
    "| Tokens | " +
      (s.tokens
        ? s.tokens.input + " in, " + s.tokens.output + " out"
        : "none, simulated") +
      " |",
    "| Estimated cost | " +
      (s.estimatedCostUsd === null
        ? "none"
        : "$" +
          s.estimatedCostUsd.toFixed(4) +
          " in total, $" +
          s.estimatedCostPerIntentUsd!.toFixed(5) +
          " per intent") +
      " |",
  ].join("\n");
}
