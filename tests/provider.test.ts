import { afterEach, expect, it, vi } from "vitest";
import { provider } from "../backend/genie/provider.js";
import { parseEnv } from "../backend/env.js";
import { openShop } from "./shop.js";

const key = "gsk_" + "x".repeat(52);
const direct = "postgresql://user:secret@ep-example.invalid/db?sslmode=require";
const env = parseEnv({
  DATABASE_URL: direct.replace("example", "example-pooler"),
  DATABASE_URL_UNPOOLED: direct,
  GENIE_PROVIDER: "groq",
  GROQ_API_KEY: key,
});
const signal = () => AbortSignal.timeout(2000);
afterEach(() => vi.unstubAllGlobals());
it("requires a selected cloud provider, key and allowed model", () => {
  expect(provider({ ...env, GENIE_PROVIDER: undefined })).toBeUndefined();
  expect(provider({ ...env, GROQ_API_KEY: undefined })).toBeUndefined();
  expect(provider({ ...env, GENIE_MODEL: "other" })).toBeUndefined();
});
it("keeps both cloud credentials off the local wire", async () => {
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe("http://127.0.0.1:38821/v1/chat/completions");
    expect(init.redirect).toBe("error");
    return Response.json({}, { status: 401 });
  });
  vi.stubGlobal("fetch", fetcher);
  const local = provider({
    ...env,
    GENIE_LOCAL_URL: "http://127.0.0.1:38821/v1",
    OPENAI_API_KEY: "cloud-sentinel",
  })!;
  await expect(local.plan("fixture", signal())).rejects.toThrow(
    "Planning failed",
  );
  expect(fetcher).toHaveBeenCalledOnce();
  const [url, init] = fetcher.mock.calls[0];
  expect(url).toBe("http://127.0.0.1:38821/v1/chat/completions");
  expect(init.redirect).toBe("error");
  expect(new Headers(init.headers).get("authorization") ?? "").not.toMatch(
    /cloud-sentinel|gsk_/,
  );
});
it("bounds shared calls and does not retry a timeout", async () => {
  const fetcher = vi.fn(async () => {
    throw new DOMException("timeout", "TimeoutError");
  });
  vi.stubGlobal("fetch", fetcher);
  const brain = provider(env)!;
  const report = vi.fn();
  for (let i = 0; i < 11; i++)
    await expect(brain.plan("fixture", signal(), report)).rejects.toThrow(
      "Planning failed",
    );
  expect(fetcher).toHaveBeenCalledTimes(10);
  expect(report).toHaveBeenLastCalledWith(
    expect.objectContaining({ status: "429" }),
  );
});
it.each([401, 429, 503])(
  "fails closed without retries on HTTP %i",
  async (status) => {
    const fetcher = vi.fn(async () =>
      Response.json(
        { error: { message: "private provider error" } },
        { status },
      ),
    );
    vi.stubGlobal("fetch", fetcher);
    const report = vi.fn();
    await expect(
      provider(env)!.plan("fixture", signal(), report),
    ).rejects.toThrow("Planning failed");
    expect(fetcher).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({
        status: String(status),
        input: null,
        output: null,
      }),
    );
  },
);
it("rejects invalid plans even on a successful provider response", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: {
            role: "assistant",
            content: JSON.stringify({
              action: "place_order",
              dish: "",
              restaurant: "",
              cuisine: "",
            }),
          },
        },
      ],
      usage: { prompt_tokens: 12, completion_tokens: 11 },
    }),
  );
  await expect(provider(env)!.plan("fixture", signal())).rejects.toThrow(
    "Planning failed",
  );
});
it("does not emit private provider errors or reasoning from an interrupted stream", async () => {
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(
        'data: {"choices":[{"index":0,"delta":{"reasoning":"private"}}]}\\n\\ndata: {"error":{"message":"private"}}\\n\\n',
        { headers: { "Content-Type": "text/event-stream" } },
      ),
  );
  const parts: string[] = [];
  await expect(
    (async () => {
      for await (const p of provider(env)!.respond("fixture", signal()))
        parts.push(p);
    })(),
  ).rejects.toThrow("Follow-up failed");
  expect(parts).toEqual([]);
});
const settings = {
  DATABASE_URL: direct.replace("example", "example-pooler"),
  DATABASE_URL_UNPOOLED: direct,
  GENIE_PROVIDER: "groq",
  GROQ_API_KEY: key,
};
const plan = { action: "search_dishes", dish: "dosa" };
/** A provider that answers every request with one valid plan or an empty comment. */
function answering() {
  const full = {
    ...{ restaurant: "", cuisine: "", ideas: "", like: "", change: "" },
    ...{ other: false, order: false },
    ...plan,
  };
  const real = globalThis.fetch;
  const fetcher = vi.fn(async (body: string) =>
    Response.json({
      id: "x",
      created: 1,
      model: "openai/gpt-oss-120b",
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: {
            role: "assistant",
            content: body.includes("Twiggy Genie")
              ? '{"sentences":[]}'
              : JSON.stringify(full),
          },
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
  );
  // The shop talks to its own MCP server through fetch as well.
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) =>
    /groq|openai/.test(String(url))
      ? fetcher(String(init?.body))
      : real(url, init),
  );
  return fetcher;
}
it("allows ten requests a minute and any number a day unless told otherwise", () => {
  expect(env.GENIE_REQUESTS_PER_MINUTE).toBe(10);
  expect(env.GENIE_TURNS_PER_DAY).toBeUndefined();
  // A name that was left blank in the file is not a cap of zero.
  const blank = parseEnv({
    ...settings,
    GENIE_REQUESTS_PER_MINUTE: "",
    GENIE_TURNS_PER_DAY: "",
  });
  expect(blank.GENIE_REQUESTS_PER_MINUTE).toBe(10);
  expect(blank.GENIE_TURNS_PER_DAY).toBeUndefined();
});
it.each(["0", "-1", "1.5", "many"])("rejects a limit of %s", (value) => {
  for (const name of ["GENIE_REQUESTS_PER_MINUTE", "GENIE_TURNS_PER_DAY"])
    expect(() => parseEnv({ ...settings, [name]: value })).toThrow(name);
});
it.each(["groq", "openai"])(
  "keeps to the set minute limit for %s",
  async (p) => {
    const fetcher = answering();
    const brain = provider(
      parseEnv({
        ...settings,
        GENIE_PROVIDER: p,
        OPENAI_API_KEY: "fixture",
        GENIE_REQUESTS_PER_MINUTE: "3",
      }),
    )!;
    const report = vi.fn();
    for (let i = 0; i < 3; i++)
      await expect(brain.plan("x", signal())).resolves.toMatchObject(plan);
    await expect(brain.plan("x", signal(), report)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(report).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "429" }),
    );
  },
);
it("stops asking the model after the day's turns and starts again the next day", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    // Shortly before midnight in India.
    vi.setSystemTime(new Date("2026-12-27T18:00:00Z"));
    const fetcher = answering();
    const brain = provider(
      parseEnv({ ...settings, GENIE_TURNS_PER_DAY: "2" }),
    )!;
    const report = vi.fn();
    for (let i = 0; i < 2; i++) await brain.plan("x", signal());
    // The comment under the cards belongs to a turn that was already counted.
    for await (const _ of brain.respond("x", signal())) void _;
    await expect(brain.plan("x", signal(), report)).rejects.toMatchObject({
      cause: "daily_cap",
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({ status: "daily_cap" }),
    );
    vi.setSystemTime(new Date("2026-12-27T18:31:00Z"));
    await expect(brain.plan("x", signal())).resolves.toMatchObject(plan);
  } finally {
    vi.useRealTimers();
  }
});
it("answers from the catalogue once the day's turns are used", async () => {
  answering();
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const app = openShop(
    provider(parseEnv({ ...settings, GENIE_TURNS_PER_DAY: "1" }))!,
  );
  try {
    const { token } = app.guest({ city: "Mumbai", diet: "veg" });
    expect((await app.chat(token, "masala dosa")).planner).toBe("model");
    const reply = await app.chat(token, "show me a rava upma");
    expect(reply.planner).toBe("fallback");
    expect(reply.errors).toEqual([]);
    expect(reply.picks.length).toBeGreaterThan(0);
    for (const p of reply.picks) expect(p.name).toMatch(/rava upma/i);
  } finally {
    log.mockRestore();
    app.close();
  }
});
