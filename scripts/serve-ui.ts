import { once } from "node:events";
import { createServer } from "vite";
import { createApp } from "../backend/app.js";
import { catalogueReader } from "../backend/catalogue/data.js";
import { catalogue } from "../backend/catalogue/service.js";
import { commerce } from "../backend/commerce/service.js";
import { transactions } from "../backend/commerce/store.js";
import { localDatabase, lunchClock } from "./local-database.js";

// Manual browser checks: real app and commerce, stub planner, disposable database.
// Never loads .env.local. Usage: TEST_DATABASE_URL=... tsx scripts/serve-ui.ts [port]
const connectionString = process.env.TEST_DATABASE_URL ?? "";
if (
  !/^postgresql:\/\/[a-z0-9_]+:[A-Za-z0-9_-]+@127\.0\.0\.1:\d+\/twiggy_safety_test$/.test(
    connectionString,
  )
)
  throw Error("Provide a disposable local twiggy_safety_test database.");
const now = lunchClock();
const db = await localDatabase(connectionString);
const api = createApp(
  async () => 1,
  catalogue(catalogueReader(db), now),
  commerce(transactions(db), now),
  undefined,
  {
    async plan(input) {
      const { message } = JSON.parse(input) as { message: string };
      return {
        action: "search_dishes",
        dish: /dosa/i.test(message) ? "dosa" : "",
        restaurant: "",
        cuisine: "",
      };
    },
    async *respond() {
      yield "Would you like to try another option?";
    },
  },
).listen(0, "127.0.0.1");
await once(api, "listening");
const address = api.address();
if (!address || typeof address === "string") throw Error("No API address.");
process.env.PORT = String(address.port);
const web = await createServer({
  server: {
    host: "127.0.0.1",
    port: Number(process.argv[2] ?? 5478),
    strictPort: true,
  },
  logLevel: "silent",
});
await web.listen();
console.log("Fixture ready", web.resolvedUrls?.local[0], now().toISOString());
