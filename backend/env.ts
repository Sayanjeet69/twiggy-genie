import { z } from "zod";
const connection = (pooled: boolean) =>
  z.url({ protocol: /^postgres(ql)?$/ }).refine((value) => {
    const u = URL.parse(value);
    return (
      !!u &&
      !!u.username &&
      !!u.password &&
      u.pathname.length > 1 &&
      u.hostname.split(".")[0].endsWith("-pooler") === pooled &&
      ["require", "verify-full"].includes(u.searchParams.get("sslmode") ?? "")
    );
  });
// A name left blank in the file means the default, never a limit of zero.
const limit = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema);
const whole = z.coerce.number().int().min(1).max(1000000);
export function parseEnv(input: NodeJS.ProcessEnv) {
  const result = z
    .object({
      DATABASE_URL: connection(true),
      DATABASE_URL_UNPOOLED: connection(false),
      PORT: z.coerce.number().int().min(1).max(65535).default(3000),
      MCP_PUBLIC_ORIGIN: z
        .url({ protocol: /^https$/ })
        .refine((s) => URL.parse(s)?.origin === s)
        .optional(),
      // The hosting proxy whose client-address header is trusted.
      TRUSTED_PROXY: z.enum(["railway"]).optional(),
      DELIVERY_SPEED_KMH: z.coerce.number().min(1).max(60).default(15),
      GENIE_PROVIDER: z.enum(["groq", "openai", "local"]).optional(),
      GROQ_API_KEY: z.string().optional(),
      OPENAI_API_KEY: z.string().trim().min(1).optional(),
      GENIE_MODEL: z
        .string()
        .regex(/^[\w./:-]{1,100}$/)
        .optional(),
      GENIE_REQUESTS_PER_MINUTE: limit(whole.default(10)),
      GENIE_TURNS_PER_DAY: limit(whole.optional()),
      GENIE_LOCAL_URL: z
        .string()
        .regex(/^http:\/\/127\.0\.0\.1:\d{1,5}\/v1$/)
        .pipe(z.url())
        .optional(),
    })
    .refine((e) => !e.TRUSTED_PROXY || e.MCP_PUBLIC_ORIGIN, {
      path: ["TRUSTED_PROXY"],
    })
    .safeParse(input);
  if (!result.success)
    throw new Error(
      "Invalid configuration for " +
        result.error.issues.map((i) => i.path[0]).join(", "),
    );
  return result.data;
}
// Reachable from other machines only when a public origin is configured.
export const bindHost = (env: { MCP_PUBLIC_ORIGIN?: string }) =>
  env.MCP_PUBLIC_ORIGIN ? "0.0.0.0" : "127.0.0.1";
