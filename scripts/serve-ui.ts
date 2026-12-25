import { once } from "node:events";
import { readFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { Client } from "pg";
import { createServer } from "vite";
import { createApp } from "../backend/app.js";
import { catalogueReader } from "../backend/catalogue/data.js";
import { catalogue } from "../backend/catalogue/service.js";
import { commerce } from "../backend/commerce/service.js";
import { transactions } from "../backend/commerce/store.js";
import { PrismaClient } from "../database/generated/client.js";
import { parseCatalogue, readSource } from "./catalogue.js";

// Manual browser checks: real app and commerce, stub planner, disposable database.
// Never loads .env.local. Usage: TEST_DATABASE_URL=... tsx scripts/serve-ui.ts [port]
const connectionString = process.env.TEST_DATABASE_URL ?? "";
if (
  !/^postgresql:\/\/[a-z0-9_]+:[A-Za-z0-9_-]+@127\.0\.0\.1:\d+\/twiggy_safety_test$/.test(
    connectionString,
  )
)
  throw Error("Provide a disposable local twiggy_safety_test database.");
// Start at 13:00 IST on the current day and advance in real time. Restaurants are
// open and day-long cookies stay valid in the browser whenever this is run.
const day = 86400000,
  ist = 5.5 * 3600000,
  started = Date.now();
const offset =
  Math.floor((started + ist) / day) * day + 13 * 3600000 - ist - started;
const now = () => new Date(Date.now() + offset);

const sql = new Client({ connectionString });
await sql.connect();
const { rows } = await sql.query(
  "SELECT 1 FROM pg_tables WHERE schemaname='public' LIMIT 1",
);
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
if (!rows.length) {
  for (const name of [
    "20261223160000_initial_catalogue",
    "20261223164000_secure_commerce",
    "20261224010000_durable_safety",
    "20261224050000_eggetarian_preference",
    "20261224060000_accounts_delivery",
  ])
    await sql.query(
      readFileSync("database/migrations/" + name + "/migration.sql", "utf8"),
    );
  const source = parseCatalogue(readSource());
  await db.restaurant.createMany({ data: source.restaurants });
  await db.dish.createMany({ data: source.dishes });
}
await sql.end();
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
