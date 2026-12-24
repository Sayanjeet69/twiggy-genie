import { afterEach, expect, it, vi } from "vitest";
import { provider } from "../backend/genie/provider.js";
import { parseEnv } from "../backend/env.js";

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
