import { readFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { Client } from "pg";
import { PrismaClient } from "../database/generated/client.js";
import { readSource, runCatalogue } from "./catalogue.js";

/** Accepts only a loopback database with the expected disposable name. */
export function isLocal(connectionString: string, name: string) {
  const url =
    /^postgresql:\/\/[a-z0-9_]+:[A-Za-z0-9_-]+@127\.0\.0\.1:\d+\/([a-z_]+)$/;
  return url.exec(connectionString)?.[1] === name;
}
/**
 * Starts at 13:00 IST on the current day and advances in real time. Restaurants are
 * open and day-long cookies stay valid in the browser whenever this is run.
 */
export function lunchClock() {
  const day = 86400000,
    ist = 5.5 * 3600000,
    started = Date.now();
  const offset =
    Math.floor((started + ist) / day) * day + 13 * 3600000 - ist - started;
  return () => new Date(Date.now() + offset);
}
/** Migrates and seeds an empty database, then proves it equals the original files. */
export async function localDatabase(connectionString: string) {
  const sql = new Client({ connectionString });
  await sql.connect();
  const { rows } = await sql.query(
    "SELECT 1 FROM pg_tables WHERE schemaname='public' LIMIT 1",
  );
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  if (!rows.length)
    for (const name of [
      "20261223160000_initial_catalogue",
      "20261223164000_secure_commerce",
      "20261224010000_durable_safety",
      "20261224050000_eggetarian_preference",
      "20261224060000_accounts_delivery",
      "20261227080000_group_orders",
      "20261227180000_saved_chat",
    ])
      await sql.query(
        readFileSync("database/migrations/" + name + "/migration.sql", "utf8"),
      );
  await sql.end();
  await runCatalogue(db, readSource(), "seed");
  return db;
}
