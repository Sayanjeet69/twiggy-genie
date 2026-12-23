import { loadLocal } from "../backend/local.js";
import { parseEnv } from "../backend/env.js";
import { createDatabase } from "../database/client.js";
import { CatalogueError, readSource, runCatalogue } from "./catalogue.js";

async function main() {
  const mode = process.argv[2];
  if (mode !== "seed" && mode !== "verify")
    throw new CatalogueError("Choose seed or verify");
  loadLocal();
  const env = parseEnv(process.env);
  const pooled = new URL(env.DATABASE_URL);
  const direct = new URL(env.DATABASE_URL_UNPOOLED);
  if (
    pooled.hostname.replace("-pooler.", ".") !== direct.hostname ||
    pooled.pathname !== direct.pathname ||
    direct.pathname !== "/twiggy"
  )
    throw new CatalogueError("Expected matching Twiggy endpoints");
  const source = readSource();
  const db = createDatabase(env.DATABASE_URL);
  try {
    console.log(await runCatalogue(db, source, mode));
  } finally {
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(
    e instanceof CatalogueError
      ? e.message
      : "Catalogue operation failed. Check local JSON files, database settings and migration status.",
    /^P\d{4}$/.test(e.code) ? e.code : "",
  );
  process.exitCode = 1;
});
