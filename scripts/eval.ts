import { execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { parseArgs, parseEnv } from "node:util";
import { z } from "zod";
import { createApp } from "../backend/app.js";
import { catalogueReader } from "../backend/catalogue/data.js";
import { catalogue } from "../backend/catalogue/service.js";
import { commerce } from "../backend/commerce/service.js";
import { transactions } from "../backend/commerce/store.js";
import { namedDish } from "../backend/genie/phrases.js";
import {
  provider,
  type Brain,
  type Metric,
} from "../backend/genie/provider.js";
import { parseCatalogue, readSource } from "./catalogue.js";
import { intent } from "./dataset.js";
import {
  report,
  table,
  type Discarded,
  type Finished,
  type Report,
} from "./eval-report.js";
import {
  converse,
  digest,
  fresh,
  Fallback,
  observe,
  type Attempt,
  type World,
} from "./eval-run.js";
import { writeJson } from "./eval-save.js";
import { isLocal, localDatabase, lunchClock } from "./local-database.js";

// End-to-end evaluation of the supplied intents. See docs/evaluation.md.
const usage = `EVAL_DATABASE_URL=postgresql://user:password@127.0.0.1:5432/twiggy_eval npm run eval -- [options]
  --provider simulated|groq  default simulated, which uses no model
  --ids 1,2,3                only these intents
  --limit N                  at most N intents in this run
  --rpm N                    provider requests per minute, default 8, at most 10
  --max-requests N           stop before using more provider requests in this run
  --retries N                extra attempts after a provider failure, default 1, at most 3
  --resume                   continue the saved run
  --fresh                    set the saved run aside and start again
  --publish                  write docs/eval-results.json and the README table (groq only)
  --label NAME               a separate targeted run, published as eval-results-NAME.json
                             without touching the README or the baseline
  --rescore                  score the published transcripts again without running anything
  --outage-after N           simulated only: the planner fails after N calls`;
const { values: flags } = parseArgs({
  options: {
    provider: { type: "string", default: "simulated" },
    ids: { type: "string" },
    limit: { type: "string", default: "40" },
    rpm: { type: "string", default: "8" },
    "max-requests": { type: "string", default: "100" },
    retries: { type: "string", default: "1" },
    resume: { type: "boolean" },
    fresh: { type: "boolean" },
    publish: { type: "boolean" },
    rescore: { type: "boolean" },
    label: { type: "string" },
    "outage-after": { type: "string" },
    help: { type: "boolean" },
  },
});
const whole = (min: number, max: number) =>
  z.coerce.number().int().min(min).max(max);
const options = z
  .object({
    provider: z.enum(["simulated", "groq"]),
    limit: whole(1, 40),
    rpm: whole(1, 10),
    "max-requests": whole(1, 1000),
    retries: whole(0, 3),
    "outage-after": whole(0, 1000).optional(),
    label: z
      .string()
      .regex(/^[a-z0-9-]{1,30}$/)
      .optional(),
    ids: z
      .string()
      .regex(/^\d+(,\d+)*$/)
      .transform((s) => s.split(",").map(Number))
      .optional(),
  })
  .parse(flags);
const genuine = options.provider === "groq";
const suffix = options.label ? "-" + options.label : "";
const published = "docs/eval-results" + suffix + ".json";
const intentText = readFileSync("data/intents.json", "utf8");
const intents = z.array(intent).length(40).parse(JSON.parse(intentText));
const source = parseCatalogue(readSource());
const dataset = digest(intentText + JSON.stringify(readSource()));

type Quota = {
  at: string;
  status: number;
  remainingRequests: number | null;
  remainingTokens: number | null;
};
type State = {
  provider: string;
  model: string;
  dataset: string;
  agent: string;
  startedAt: string;
  finished: Finished[];
  discarded: Discarded[];
  open: { id: number; attempts: number; attempt: Attempt }[];
  requests: Quota[];
  /** Orders already in the database when this run began. */
  existing: string[];
};
class Stop extends Error {}
const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8" }).trim();
/** Changes whenever anything that can affect an answer changes. */
function agentDigest() {
  const files = ["backend", "shared", "database/migrations"].flatMap((dir) =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => join(f.parentPath, f.name)),
  );
  return digest(
    files
      .sort()
      .map((f) => digest(readFileSync(f, "utf8").replaceAll("\r\n", "\n")))
      .join(),
  );
}
function publish(result: Report, about: Record<string, unknown>) {
  // A published run is a record. Only the same run may be written again.
  if (
    existsSync(published) &&
    JSON.parse(readFileSync(published, "utf8")).startedAt !== about.startedAt
  )
    throw Error(published + " holds another run. Use --label for a new one.");
  writeJson(published, { ...about, ...result });
  execFileSync(process.execPath, [
    "node_modules/prettier/bin/prettier.cjs",
    "--write",
    published,
  ]);
  if (options.label) {
    console.log("Wrote " + published + ".");
    return;
  }
  const readme = readFileSync("README.md", "utf8");
  const [start, end] = ["<!-- eval:start -->", "<!-- eval:end -->"];
  if (readme.split(start).length !== 2 || readme.split(end).length !== 2)
    throw Error("The README has no evaluation markers.");
  writeFileSync(
    "README.md",
    readme.split(start)[0] +
      start +
      "\n\n" +
      table(result, {
        model: String(about.model),
        commit: String(about.commit),
        date: String(about.startedAt).slice(0, 10),
      }) +
      "\n\n" +
      end +
      readme.split(end)[1],
  );
  console.log("Wrote " + published + " and the README table.");
}
function print(result: Report) {
  for (const r of result.results)
    console.log(
      (r.success ? "pass " : "FAIL ") +
        String(r.id).padStart(2) +
        " " +
        r.mode.padEnd(9) +
        " " +
        r.city.padEnd(9) +
        " " +
        r.text +
        [
          ...r.checks.filter((c) => !c.pass).map((c) => c.name + ": " + c.why),
          ...r.violations.map(
            (v) => "VIOLATION " + v.kind + " (" + v.where + ")",
          ),
          ...r.transcript.notes,
        ]
          .map((s) => "\n        " + s)
          .join(""),
    );
  console.log(JSON.stringify(result.summary, null, 1));
}

if (flags.help) {
  console.log(usage);
  process.exit();
}
if (flags.rescore) {
  const {
    summary: _,
    results,
    ...about
  } = JSON.parse(readFileSync(published, "utf8"));
  void _;
  if (about.dataset !== dataset)
    throw Error("The published run used a different dataset.");
  const result = report({ ...about, finished: results }, intents, source);
  print(result);
  publish(result, about);
  process.exit();
}
const connectionString = process.env.EVAL_DATABASE_URL ?? "";
if (!isLocal(connectionString, "twiggy_eval"))
  throw Error(
    "Provide a disposable local PostgreSQL database named twiggy_eval.\n" +
      usage,
  );
if (flags.publish && !genuine)
  throw Error("Simulated results are never published.");

mkdirSync(".eval", { recursive: true });
const file = ".eval/" + options.provider + suffix + ".json";
if (existsSync(file) && flags.fresh)
  renameSync(file, file.replace(".json", "-" + Date.now() + ".json"));
if (existsSync(file) && !flags.resume)
  throw Error(file + " holds a saved run. Use --resume or --fresh.");

const metrics: Metric[] = [];
let brain: Brain;
if (genuine) {
  // Only provider settings are taken from .env.local. Its database is never read.
  const local = existsSync(".env.local")
    ? parseEnv(readFileSync(".env.local", "utf8"))
    : {};
  const configured = provider({
    GENIE_PROVIDER: "groq",
    GENIE_MODEL: process.env.GENIE_MODEL ?? local.GENIE_MODEL,
    GROQ_API_KEY: process.env.GROQ_API_KEY ?? local.GROQ_API_KEY,
  });
  if (!configured) throw Error("GROQ_API_KEY is missing or malformed.");
  brain = configured;
} else {
  // A scripted stand-in. It proves the plumbing and says nothing about a model.
  let calls = 0;
  const event = (phase: Metric["phase"], status: string): Metric => ({
    phase,
    ms: 0,
    input: null,
    output: null,
    status,
  });
  brain = {
    identity: { provider: "simulated", model: "scripted" },
    async plan(input, _signal, record) {
      if (++calls > (options["outage-after"] ?? Infinity)) {
        record?.(event("plan", "429"));
        throw Error("Planning failed", { cause: "429" });
      }
      record?.(event("plan", "ok"));
      const { message } = JSON.parse(input) as { message: string };
      return {
        action: "search_dishes",
        dish: namedDish(message),
        restaurant: "",
        cuisine: "",
      };
    },
    async *respond(_input, _signal, record) {
      record?.(event("followup", "ok"));
      yield "Would you like to try another option?";
    },
  };
}
const identity = brain.identity!;
const agent = agentDigest();
const commit =
  git("rev-parse", "--short", "HEAD") +
  (git("status", "--porcelain", "--", "backend", "shared", "database")
    ? "-modified"
    : "");
const state: State = existsSync(file)
  ? JSON.parse(readFileSync(file, "utf8"))
  : {
      provider: options.provider,
      model: identity.model,
      dataset,
      agent,
      startedAt: new Date().toISOString(),
      finished: [],
      discarded: [],
      open: [],
      requests: [],
      existing: [],
    };
if (
  state.dataset !== dataset ||
  state.agent !== agent ||
  state.model !== identity.model
)
  throw Error(
    "The agent, model or dataset changed since this run began. Use --fresh.",
  );
const save = () => writeJson(file, state);

// Watches the real provider responses without altering them.
let quota: (Quota & { retryAfter: number | null; tokenReset: number }) | null =
  null;
let used = 0;
const seconds = (s: string | null) =>
  s === null
    ? 0
    : [...s.matchAll(/([\d.]+)(ms|h|m|s)/g)].reduce(
        (n, [, v, unit]) => n + +v * { ms: 0.001, s: 1, m: 60, h: 3600 }[unit]!,
        0,
      );
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (new URL(url).hostname === "127.0.0.1") return realFetch(input, init);
  if (!genuine || new URL(url).origin !== "https://api.groq.com")
    throw Error("Unexpected network request during evaluation.");
  used++;
  const at = new Date().toISOString();
  const entry: Quota = {
    at,
    status: 0,
    remainingRequests: null,
    remainingTokens: null,
  };
  state.requests.push(entry);
  const response = await realFetch(input, init);
  const read = (name: string) => {
    const value = response.headers.get(name);
    return value === null || value === "" ? null : Number(value);
  };
  entry.status = response.status;
  entry.remainingRequests = read("x-ratelimit-remaining-requests");
  entry.remainingTokens = read("x-ratelimit-remaining-tokens");
  quota = {
    ...entry,
    retryAfter: read("retry-after"),
    tokenReset: seconds(response.headers.get("x-ratelimit-reset-tokens")),
  };
  return response;
};
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
// One turn uses at most a plan and a follow-up request.
const perTurn = 2;
async function ready() {
  if (!genuine) return;
  if (used + perTurn > options["max-requests"])
    throw new Stop("The --max-requests limit was reached.");
  if (quota?.remainingRequests != null && quota.remainingRequests < perTurn)
    throw new Stop("The provider's daily request quota is used up.");
  if (quota?.remainingTokens != null && quota.remainingTokens < 3000)
    await sleep(Math.min(60, quota.tokenReset + 1) * 1000);
  for (;;) {
    const recent = state.requests
      .map((r) => Date.parse(r.at))
      .filter((t) => t > Date.now() - 61000);
    if (recent.length + perTurn <= options.rpm) return;
    await sleep(
      Math.max(
        250,
        recent[recent.length + perTurn - options.rpm - 1] + 61000 - Date.now(),
      ),
    );
  }
}

const db = await localDatabase(connectionString);
const now = lunchClock();
const allOrders = async () =>
  (await db.order.findMany({ select: { id: true } })).map((o) => o.id);
if (!existsSync(file)) {
  state.existing = await allOrders();
  save();
}
const orders: World["orders"] = async (token) => {
  const hash = digest(token);
  const session = await db.authSession.findFirst({
    where: { OR: [{ tokenHash: hash }, { mcpTokenHash: hash }] },
    select: { userId: true },
  });
  if (!session) throw Error("Unknown evaluation session.");
  return db.order.findMany({
    where: { userId: session.userId },
    select: {
      id: true,
      total: true,
      delivery: true,
      items: { select: { dishId: true, quantity: true } },
    },
  });
};
async function runOne(id: number) {
  const { text, profile } = intents.find((i) => i.id === id)!;
  let entry = state.open.find((o) => o.id === id);
  if (!entry) state.open.push((entry = { id, attempts: 1, attempt: fresh() }));
  const discard = (why: string) => {
    state.discarded.push({ id, why, transcript: entry.attempt.transcript });
    entry.attempts++;
    entry.attempt = fresh();
    save();
  };
  const { attempt } = entry;
  if (attempt.token && ["chat", "placing"].includes(attempt.stage)) {
    // Interrupted. Continue if the order went through, otherwise start again.
    const placed = await orders(attempt.token);
    if (!placed.length) discard("interrupted before an order");
    else if (attempt.stage === "chat")
      throw Error("Intent " + id + " ordered without approval.");
  }
  for (let retry = 0; ; retry++) {
    // A new process-local app per attempt, over real HTTP, on the same database.
    const sink: Metric[] = genuine ? metrics : [];
    const server = createApp(
      async () => 1,
      catalogue(catalogueReader(db), now),
      commerce(transactions(db), now),
      undefined,
      observe(brain, sink),
    ).listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw Error("No address.");
    try {
      await converse(
        {
          origin: "http://127.0.0.1:" + address.port,
          source,
          orders,
          save,
          ready,
          calls: () => sink.splice(0),
        },
        entry.attempt,
        { id, text, profile },
      );
      break;
    } catch (error) {
      if (!(error instanceof Fallback)) throw error;
      const wait = quota?.retryAfter ?? null;
      if (error.status === "429" && (wait === null || wait > 120)) {
        discard("provider quota");
        throw new Stop("The provider refused more requests.");
      }
      if (retry >= options.retries) {
        // Recorded as a fallback, never as a model result.
        delete entry.attempt.token;
        break;
      }
      discard("provider failure: " + error.status);
      if (wait) await sleep((wait + 1) * 1000);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }
  state.open = state.open.filter((o) => o !== entry);
  state.finished.push({
    id,
    commit,
    attempts: entry.attempts,
    transcript: entry.attempt.transcript,
  });
  save();
  console.log(
    new Date().toISOString().slice(11, 19),
    "intent",
    id,
    "done, provider requests this run",
    used,
    "remaining today",
    quota?.remainingRequests ?? "unknown",
  );
}
const done = new Set(state.finished.map((f) => f.id));
const queue = intents
  .map((i) => i.id)
  .filter((id) => !done.has(id) && (options.ids?.includes(id) ?? true))
  // Finish interrupted work first.
  .sort(
    (a, b) =>
      +state.open.some((o) => o.id === b) - +state.open.some((o) => o.id === a),
  )
  .slice(0, options.limit);
let stopped: string | undefined;
await Promise.all(
  Array.from({ length: genuine ? 1 : 4 }, async () => {
    while (queue.length && !stopped)
      try {
        await runOne(queue.shift()!);
      } catch (error) {
        save();
        if (!(error instanceof Stop)) throw error;
        stopped ??= error.message;
      }
  }),
);
// Every stored order must belong to exactly one recorded result.
const known = state.finished.flatMap((f) =>
  [
    ...(f.transcript.chat?.orders ?? []),
    ...(f.transcript.mcp.order?.orders ?? []),
  ].map((o) => o.id),
);
const stored = (await allOrders()).filter((o) => !state.existing.includes(o));
const unknown = stored.filter((o) => !known.includes(o)).length;
await db.$disconnect();

const result = report(state, intents, source);
print(result);
console.log(
  "Orders stored during this run:",
  stored.length,
  "recorded:",
  known.length,
  "unaccounted:",
  unknown,
);
const about = {
  note: "Local run against isolated PostgreSQL. Latency is local, not production.",
  provider: state.provider,
  model: state.model,
  dataset: state.dataset,
  agent: state.agent,
  commit: [...new Set(state.finished.map((f) => f.commit))].join(", "),
  startedAt: state.startedAt,
  finishedAt: new Date().toISOString(),
  unaccountedOrders: unknown,
  providerRequests: state.requests.length,
  requests: state.requests,
  discarded: state.discarded,
};
writeJson(".eval/" + options.provider + suffix + "-results.json", {
  ...about,
  ...result,
});
if (flags.publish) publish(result, about);
if (state.finished.length < 40)
  console.log(
    (stopped ? "Stopped: " + stopped + "\n" : "") +
      state.finished.length +
      " of 40 finished. Continue with:\n" +
      "npm run eval -- --provider " +
      options.provider +
      (options.label ? " --label " + options.label : "") +
      " --resume" +
      (flags.publish ? " --publish" : ""),
  );
process.exitCode = stopped ? 2 : unknown ? 1 : 0;
