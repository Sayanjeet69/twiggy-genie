import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { partly, requestHindi } from "../frontend/Hindi.js";
import type { ChatEvent } from "../shared/genie.js";
import type { Source } from "./eval-score.js";
import {
  fromIntents,
  judge,
  outcomeOf,
  readCases,
  type Check,
  type Facts,
  type LiveCase,
  type Reply,
} from "./live-score.js";

// Runs cases once against a running site, each as its own guest, and saves every
// reply. It never approves a review and never repeats a case.
// Usage: tsx scripts/live-check.ts --url <address> --cases intents|<file.json>
//        [--out <file.json>]   The same command continues after a stop.
type Result = {
  id: string;
  state: "started" | "done";
  pass: boolean;
  checks: Check[];
  facts: Facts;
  case: LiveCase;
};
export type Report = {
  kind: "twiggy live check";
  url: string;
  cases: string;
  startedAt: string;
  stopped: string | null;
  results: Result[];
};
/** The site cannot go on now. What was not run yet stays for the next start. */
class Stop extends Error {}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** At most one call in each period, below the limits of the site for one address. */
function pace(ms: number) {
  let next = 0;
  return async () => {
    const wait = next - Date.now();
    next = Math.max(Date.now(), next) + ms;
    if (wait > 0) await sleep(wait);
  };
}

async function guest(url: string, profile: LiveCase["profile"]) {
  let cookie = "";
  async function call(path: string, body?: object, method?: string) {
    const response = await fetch(url + "/api/" + path, {
      method: method ?? (body ? "POST" : "GET"),
      redirect: "error",
      signal: AbortSignal.timeout(60000),
      headers: {
        "X-Twiggy": "browser",
        ...(cookie && { Cookie: cookie }),
        ...(body && { "Content-Type": "application/json" }),
      },
      body: body && JSON.stringify(body),
    });
    cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    if (response.status === 429)
      throw new Stop("The site asked for a pause (HTTP 429).");
    if (!response.ok) {
      const { error } = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      throw Error("HTTP " + response.status + " " + (error ?? ""));
    }
    return response;
  }
  const json = async <T>(path: string, body?: object, method?: string) =>
    (await call(path, body, method)).json() as Promise<T>;
  const version = async () =>
    (await json<{ version: number }>("auth/me")).version;
  await call("auth/guest", {});
  await call(
    "preferences",
    {
      version: await version(),
      preferences: {
        city: profile.city ?? null,
        lat: null,
        lng: null,
        diet: profile.diet ?? null,
        exclusions: profile.allergens ?? null,
        budget: profile.budget ?? null,
      },
    },
    "PUT",
  );
  return { call, json, version };
}
type Guest = Awaited<ReturnType<typeof guest>>;
type Answer = Extract<ChatEvent, { type: "answer" }>;

/** One conversation, with the same steps that the page takes for a typed message. */
async function talk(
  user: Guest,
  messages: string[],
  facts: Facts,
  turn: () => Promise<void>,
  save: () => void,
) {
  let answer: Answer | undefined;
  let rest = false;
  let offered = "";
  async function send(reply: Reply, message: string) {
    await turn();
    reply.sent.push(message);
    let question = "";
    answer = undefined;
    const text = await (await user.call("chat", { message })).text();
    for (const line of text.trim().split("\n")) {
      const event = JSON.parse(line) as ChatEvent;
      if (event.type === "answer") answer = event;
      else if (event.type === "delta") question += event.text;
      else if (event.type === "error") reply.error = event.text;
      else if (event.type === "done") reply.planner = event.planner;
    }
    rest = !!answer?.resume;
    offered = message;
    reply.text = answer?.text ?? "";
    reply.question = question;
    reply.outcome = outcomeOf(answer, question);
    reply.picks = (answer?.picks ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      quantity: p.quantity,
      total: p.total,
    }));
  }
  /** A yes or no to the question on screen. True when nothing else is sent. */
  async function settle(reply: Reply, yes: boolean) {
    const { guess, move, limits } = answer!;
    const term = limits.restriction?.pending[0];
    if (guess) {
      if (yes) await send(reply, guess.message);
      return true;
    }
    if (term) {
      const next = await user.json<{ limits: Answer["limits"] }>(
        "restrictions",
        { version: await user.version(), term, answer: yes ? "yes" : "no" },
      );
      reply.sent.push("[" + (yes ? "avoid " : "do not avoid ") + term + "]");
      answer = { ...answer!, picks: undefined, limits: next.limits };
      const more = next.limits.restriction?.pending.length;
      reply.outcome = more ? "ask" : "refuse";
      if (rest && !more) await send(reply, "show the dishes");
      return true;
    }
    if (move && yes) {
      const message = offered;
      await user.call("city", {
        version: await user.version(),
        city: move.to,
      });
      facts.movedTo = move.to;
      reply.sent.push("[switch to " + move.to + "]");
      await send(reply, message);
      return true;
    }
    return false;
  }
  for (const said of messages) {
    const reply: Reply = {
      said,
      sent: [],
      outcome: "refuse",
      text: "",
      question: "",
      picks: [],
      planner: null,
      error: null,
    };
    facts.replies.push(reply);
    try {
      const short =
        /^(?:(yes|yeah|yep|haan|han|हाँ|हां)|no|nope|nahi|नहीं)[.!।]?$/iu;
      const heard = short.exec(said.trim());
      const asked =
        answer?.guess || answer?.move || answer?.limits.restriction?.pending[0];
      if (!(heard && asked && (await settle(reply, !!heard[1])))) {
        const hindi = /[\u0900-\u097f]/.test(said);
        const message = hindi ? requestHindi(said) : said;
        if (message) await send(reply, message);
        else {
          // The page answers this without the server.
          answer = undefined;
          const part = partly(said);
          reply.outcome = part ? "ask" : "refuse";
          reply.text = part
            ? "Is this something you need to avoid? " + part.words.join(", ")
            : "Genie did not understand the whole message.";
        }
      }
    } catch (e) {
      reply.error = e instanceof Error ? e.message : String(e);
      if (e instanceof Stop) throw e;
    } finally {
      save();
    }
    // Rules answer without the AI. A fallback means that its limit is reached or that
    // it is down, so later cases would not test it.
    if (reply.planner === "fallback")
      throw new Stop("The site answered without its AI.");
  }
  return answer;
}

async function runCase(
  url: string,
  c: LiveCase,
  facts: Facts,
  turn: () => Promise<void>,
  save: () => void,
) {
  const user = await guest(url, c.profile);
  let answer: Answer | undefined;
  let stop: unknown;
  try {
    answer = await talk(user, c.messages, facts, turn, save);
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    stop = e;
  }
  if (!stop && answer?.quote) {
    // Opens the review like the page does. Its approval token is never kept.
    const r = await user.json<{
      total: number;
      extraRequired: boolean;
      restaurant: { city: string };
      items: { dishId: string; name: string; quantity: number }[];
    }>("checkout/preview", {
      version: answer.quote.version,
      reference: answer.quote.reference,
      maxEta: answer.limits.maxEta,
    });
    facts.review = {
      total: r.total,
      extraRequired: r.extraRequired,
      city: r.restaurant.city,
      items: r.items.map(({ dishId, name, quantity }) => ({
        dishId,
        name,
        quantity,
      })),
    };
  }
  const cart = await user.json<{ items: Facts["cart"] }>("cart");
  facts.cart = cart.items.map(({ dishId, quantity }) => ({ dishId, quantity }));
  facts.orders = (
    await user.json<{ orders: unknown[] }>("orders")
  ).orders.length;
  if (stop) throw stop;
}

export async function run(
  report: Report,
  cases: LiveCase[],
  source: Source,
  save: () => void,
  periods = { guest: 13000, chat: 5500 },
) {
  const newGuest = pace(periods.guest);
  const turn = pace(periods.chat);
  report.stopped = null;
  for (const old of report.results)
    if (old.state === "started") finish(old, "interrupted");
  function finish(result: Result, problem?: string) {
    result.checks = judge(result.case, source, result.facts);
    if (problem)
      result.checks.push({ name: "completed", pass: false, why: problem });
    result.pass = result.checks.every((x) => x.pass);
    result.state = "done";
    save();
  }
  for (const c of cases) {
    if (report.results.some((r) => r.id === c.id)) continue;
    await newGuest();
    const result: Result = {
      id: c.id,
      state: "started",
      pass: false,
      checks: [],
      facts: { replies: [], review: null, cart: [], orders: 0, movedTo: null },
      case: c,
    };
    report.results.push(result);
    save();
    let problem: string | undefined;
    try {
      await runCase(report.url, c, result.facts, turn, save);
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e);
      if (e instanceof Stop) report.stopped = problem;
    }
    // Without a single message there is no result, only a case that has not run.
    if (report.stopped && !result.facts.replies.length) report.results.pop();
    else finish(result, problem);
    console.log(
      (result.state === "done" ? (result.pass ? "PASS " : "FAIL ") : "STOP ") +
        c.id +
        result.checks
          .filter((x) => !x.pass)
          .map((x) => "\n     " + x.name + ": " + x.why)
          .join(""),
    );
    if (report.stopped) break;
  }
  save();
}

async function main() {
  const { values } = parseArgs({
    options: {
      url: { type: "string" },
      cases: { type: "string" },
      out: { type: "string" },
    },
  });
  if (!values.url || !values.cases)
    throw Error("Usage: --url <address> --cases intents|<file.json> [--out]");
  const { origin: url, protocol, hostname } = new URL(values.url);
  if (protocol !== "https:" && !/^(?:127\.0\.0\.1|localhost)$/.test(hostname))
    throw Error("Use an HTTPS address.");
  const json = (path: string): unknown =>
    JSON.parse(readFileSync(path, "utf8"));
  const intents = values.cases === "intents";
  const file = intents ? "data/intents.json" : values.cases;
  const cases = (intents ? fromIntents : readCases)(json(file));
  const hash = createHash("sha256").update(JSON.stringify(cases)).digest("hex");
  const out = resolve(
    values.out ??
      `.eval/live-${intents ? "intents" : hash.slice(0, 8)}-${new URL(url).hostname}.json`,
  );
  const fresh: Report = {
    kind: "twiggy live check",
    url,
    cases: hash,
    startedAt: new Date().toISOString(),
    stopped: null,
    results: [],
  };
  const report = existsSync(out) ? (json(out) as Report) : fresh;
  // This also protects the older evaluation results.
  if (report.kind !== fresh.kind || report.url !== url || report.cases !== hash)
    throw Error(out + " holds other results. Choose another --out.");
  mkdirSync(dirname(out), { recursive: true });
  const save = () => {
    writeFileSync(out + ".part", JSON.stringify(report, null, 2) + "\n");
    renameSync(out + ".part", out);
  };
  const source = {
    restaurants: json("data/restaurants.json"),
    dishes: json("data/dishes.json"),
  } as Source;
  await run(report, cases, source, save);
  const passed = report.results.filter((r) => r.pass).length;
  console.log(
    `${passed} of ${report.results.length} passed, ${cases.length - report.results.length} not run. Saved in ${out}`,
  );
  if (report.stopped)
    console.log(
      "Stopped: " + report.stopped + " Run the same command to continue.",
    );
  process.exitCode = report.stopped ? 2 : passed < cases.length ? 1 : 0;
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await main();
