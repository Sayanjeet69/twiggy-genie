import { weatherProvider } from "./catalogue/context.js";
import { createApp } from "./app.js";
import { provider } from "./genie/provider.js";
import { commerce } from "./commerce/service.js";
import { transactions } from "./commerce/store.js";
import { catalogue } from "./catalogue/service.js";
import { catalogueReader } from "./catalogue/data.js";
import { loadLocal } from "./local.js";
import { parseEnv } from "./env.js";
import { createDatabase } from "../database/client.js";
loadLocal();
const env = parseEnv(process.env);
const db = createDatabase(env.DATABASE_URL);
const shutdown = new AbortController();
const app = createApp(
  () => db.$queryRaw`SELECT 1`,
  catalogue(
    catalogueReader(db),
    undefined,
    env.DELIVERY_SPEED_KMH,
    process.env.TWIGGY_WEATHER === "open-meteo" ? weatherProvider() : undefined,
  ),
  commerce(transactions(db), undefined, env.DELIVERY_SPEED_KMH),
  env.MCP_PUBLIC_ORIGIN,
  provider(env),
  shutdown.signal,
);
const server = app.listen(env.PORT, "127.0.0.1", () =>
  console.log("API listening on port", env.PORT),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    shutdown.abort();
    server.close(() => void db.$disconnect());
  });
