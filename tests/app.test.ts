import { expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../backend/app.js";
import { parseEnv } from "../backend/env.js";
const direct = "postgresql://user:secret@ep-example.invalid/db?sslmode=require";
const env = {
  DATABASE_URL_UNPOOLED: direct,
  DATABASE_URL: direct.replace("example", "example-pooler"),
};
it("defaults the API port", () => expect(parseEnv(env).PORT).toBe(3000));
it.each([
  { PORT: "0" },
  { DATABASE_URL: direct },
  { DATABASE_URL_UNPOOLED: undefined },
  { DATABASE_URL_UNPOOLED: env.DATABASE_URL },
  { DATABASE_URL: env.DATABASE_URL.replace("require", "disable") },
])("rejects invalid settings without secrets", (bad) => {
  expect(() => parseEnv({ ...env, ...bad })).toThrow(
    /^Invalid configuration for (PORT|DATABASE_URL(_UNPOOLED)?)$/,
  );
});
it("keeps liveness independent of database failures", async () => {
  const probe = vi.fn().mockRejectedValue(new Error("secret"));
  const app = createApp(probe);
  await request(app).get("/api/health").expect(200, { status: "ok" });
  expect(probe).not.toHaveBeenCalled();
  await request(app).get("/api/ready").expect(503, { status: "unavailable" });
});
it("checks readiness", async () => {
  const probe = vi.fn().mockResolvedValue(1);
  await request(createApp(probe))
    .get("/api/ready")
    .expect(200, { status: "ready" });
  expect(probe).toHaveBeenCalledOnce();
});
