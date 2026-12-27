import { conditionOf } from "./catalogue/context.js";
import { weatherService } from "./catalogue/weather.js";
import { createApp } from "./app.js";
import { provider } from "./genie/provider.js";
import { commerce } from "./commerce/service.js";
import { transactions } from "./commerce/store.js";
import { catalogue } from "./catalogue/service.js";
import { catalogueReader } from "./catalogue/data.js";
import { loadLocal } from "./local.js";
import { resolve } from "node:path";
import { bindHost, parseEnv } from "./env.js";
import { createDatabase } from "../database/client.js";
loadLocal();
const env = parseEnv(process.env);
const db = createDatabase(env.DATABASE_URL);
const shutdown = new AbortController();
const weather =
  process.env.TWIGGY_WEATHER === "open-meteo" ? weatherService() : undefined;
const app = createApp(
  () => db.$queryRaw`SELECT 1`,
  catalogue(
    catalogueReader(db),
    undefined,
    env.DELIVERY_SPEED_KMH,
    weather && (async (city) => conditionOf(await weather(city))),
  ),
  commerce(transactions(db), undefined, env.DELIVERY_SPEED_KMH),
  env.MCP_PUBLIC_ORIGIN,
  provider(env),
  shutdown.signal,
  { proxy: env.TRUSTED_PROXY, web: resolve("dist/web"), weather },
);
const server = app.listen(env.PORT, bindHost(env), () =>
  console.log("API listening on port", env.PORT),
);
if (env.MCP_PUBLIC_ORIGIN && !env.TRUSTED_PROXY)
  console.warn(
    "TRUSTED_PROXY is not set. Only a proxy on this machine can forward HTTPS.",
  );
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    shutdown.abort();
    server.close(() => void db.$disconnect());
  });
