# Architecture

One npm package contains a React status page and an Express API. Vite compiles Tailwind and proxies local API traffic. Only the status type crosses the browser boundary through `shared/`. The browser never imports database or environment code.

The backend entry point loads local settings without replacing process variables, validates them with Zod and constructs one Prisma client. The app factory takes a readiness callback so tests need no network credentials.

- GET `/api/health` returns 200 with status `ok` independently of PostgreSQL.
- GET `/api/ready` executes a static SELECT 1 through Prisma and pg. It returns 200 with `ready` or 503 with `unavailable`. The probe checks connectivity only.

The driver uses a five-connection pool, five-second connection and query timeouts and full TLS verification. Shutdown closes HTTP before disconnecting Prisma. The database schema declares only the provider and generator. No tables or migrations exist in this repository.

The validation script reads local data independently of the API. It normalizes only declared CSV types and compares complete records by ID. Spice zero is retained as a warning pending clarification. Description patterns and named restaurant checks are heuristics. They cannot establish trust.

Prisma 7 supports the pinned Node environment. TypeScript 6 meets the lint parser peer range. The flat-cache override avoids newer Node engine requirements. Prisma CLI overrides keep effect and mysql2 on patched releases. Recheck these pins on upgrades.
