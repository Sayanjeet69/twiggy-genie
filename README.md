# Twiggy Genie

India AI Open Round 2 · Milestone 01

Use Node 22.14.0 and npm 11.5.2. Run commands from the repository root.

1. Keep the six original competition files in the ignored `data/` directory. Tests use these local fixtures.
2. Keep the existing `.env.local`. For a fresh checkout, copy `.env.example` to `.env.local` and supply Neon URLs for the same database. The runtime uses the pooled endpoint. Prisma CLI uses the direct endpoint.
3. Run `npm ci` with dev dependencies. Installation generates the Prisma client locally and does not migrate the database.
4. Run `npm run dev:api` and `npm run dev:web` in separate terminals. Open the URL printed by Vite. The API listens on loopback port 3000 unless PORT is set.

Run `npm run validate:data` for a read-only report. Errors produce a nonzero exit. Warnings preserve known source anomalies.

Run `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` and `npm run build`. Then `npm start` runs the compiled API. Serve `dist/web` separately with a same-origin proxy for `/api`.

See [architecture](docs/architecture.md) and [development rules](docs/development.md).
