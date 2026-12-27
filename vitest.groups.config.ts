import { defineConfig } from "vitest/config";
// Needs a disposable local PostgreSQL database. See docs/groups.md.
export default defineConfig({
  test: { include: ["tests/groups.db.ts"], testTimeout: 20000 },
});
