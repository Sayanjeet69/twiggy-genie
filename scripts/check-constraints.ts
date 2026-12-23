import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Client } from "pg";
import { loadLocal } from "../backend/local.js";
import { parseEnv } from "../backend/env.js";

async function check() {
  loadLocal();
  const url = new URL(parseEnv(process.env).DATABASE_URL_UNPOOLED);
  url.searchParams.set("sslmode", "verify-full");
  const client = new Client({ connectionString: url.href });
  const sql = readFileSync(
    "database/migrations/20261223160000_initial_catalogue/migration.sql",
    "utf8",
  );
  const statements = sql
    .replace(/--.*$/gm, "")
    .split(";")
    .map((s) => s.trim())
    .filter(
      (s) =>
        s &&
        !["BEGIN", "COMMIT", 'CREATE SCHEMA IF NOT EXISTS "public"'].includes(
          s,
        ),
    );
  assert.equal(statements.length, 7);
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("CREATE TEMP TABLE fixture (id int)");
    await client.query("SET LOCAL search_path = pg_temp");
    for (const s of statements) {
      assert.match(
        s,
        /^(CREATE (TYPE|TABLE|INDEX)|ALTER TABLE "Dish" ADD CONSTRAINT) /,
      );
      await client.query(s.replace(/^CREATE TABLE/, "CREATE TEMP TABLE"));
    }
    await client.query(
      `INSERT INTO "Restaurant" VALUES ('R001','A','Delhi','Chinese','test',12,77,4,'18:00-02:00',true,1)`,
    );
    const insert = `INSERT INTO "Dish" VALUES ($1,$2,'test',$3,$4,$5,$6,$7,10,4)`;
    const valid = ["D0001", "R001", "egg", false, 0, ["egg"], 20];
    await client.query(insert, valid);
    async function reject(index: number, value: unknown, code: string) {
      const params: unknown[] = [...valid];
      params[0] = "D0002";
      params[index] = value;
      await client.query("SAVEPOINT attempt");
      await assert.rejects(client.query(insert, params), { code });
      await client.query("ROLLBACK TO SAVEPOINT attempt");
    }
    await reject(0, "D0001", "23505");
    await reject(1, "R999", "23503");
    await reject(2, "unknown", "22P02");
    await reject(3, true, "23514");
    await reject(4, 6, "23514");
    await reject(5, ["unknown"], "22P02");
    await reject(5, null, "23502");
    await reject(6, 0, "23514");
    assert.equal(
      (await client.query('SELECT count(*) FROM "Dish"')).rows[0].count,
      "1",
    );
  } finally {
    try {
      await client.query("ROLLBACK");
    } finally {
      await client.end();
    }
  }
  console.log("Temporary catalogue passed 8 rejection checks and rolled back.");
}
check().catch((e) => {
  console.error("Constraint check failed", e.code ?? "connection or assertion");
  process.exitCode = 1;
});
