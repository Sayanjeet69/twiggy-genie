# Twiggy Genie

India AI Open Round 2 · Milestone 02

Use Node 22.14.0 and npm 11.5.2. Run commands from the repository root.

1. Keep the six original competition files in the ignored `data/` directory. Tests use these local fixtures.
2. Keep the existing `.env.local`. For a fresh checkout, copy `.env.example` to `.env.local` and supply Neon URLs for the same database. The runtime uses the pooled endpoint. Prisma CLI uses the direct endpoint.
3. Run `npm ci` with dev dependencies. Installation generates the Prisma client locally and does not migrate the database.
4. Run `npm run dev:api` and `npm run dev:web` in separate terminals. Open the URL printed by Vite. The API listens on loopback port 3000 unless PORT is set.

Run `npm run validate:data` for a read-only report. Errors produce a nonzero exit. Warnings preserve known source anomalies.

Run `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` and `npm run build`. Then `npm start` runs the compiled API. Serve `dist/web` separately with a same-origin proxy for `/api`.

See [architecture](docs/architecture.md) and [development rules](docs/development.md).

## Catalogue operations

The initial migration is already deployed to Twiggy. Startup never seeds or migrates. For another authorized empty Twiggy environment, confirm both URLs point to its intended project, branch and database. Inspect public objects, migration history and the checked-in SQL. Stop on unexpected objects, destructive SQL or drift. For an initial installation, `npx prisma migrate diff --from-config-datasource --to-empty --exit-code` must report no differences. Use the direct connection through Prisma config.

1. Run `npx prisma validate` and `npm run validate:data`.
2. Run `npm run test:constraints` for a live, rollback-only check of the initial migration using temporary objects. This requires a direct connection and is separate from offline tests.
3. Only after review, run `npx prisma migrate deploy`, then `npx prisma migrate status` and `npx prisma migrate diff --from-config-datasource --to-schema database/schema.prisma --exit-code`. Review SQL checks separately because Prisma cannot model them all.
4. Run `npm run db:seed`. It reads only restaurants.json and dishes.json, validates both, inserts missing records in one transaction and verifies them before commit. Conflicts abort the import. Investigate differences without resetting or overwriting data.
5. Repeat `npm run db:seed` and expect both inserted counts to be zero. Run `npm run db:verify` for an independent comparison that never inserts records.

Run one importer at a time. The original files are required even for verification. Keep all source anomalies documented in [architecture](docs/architecture.md) intact.
