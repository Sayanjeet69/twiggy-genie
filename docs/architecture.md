# Architecture

One npm package contains a React status page and an Express API. Vite compiles Tailwind and proxies local API traffic. Only the status type crosses the browser boundary through `shared/`. The browser never imports database or environment code.

The backend entry point loads local settings without replacing process variables, validates them with Zod and constructs one Prisma client. The app factory takes a readiness callback so tests need no network credentials.

- GET `/api/health` returns 200 with status `ok` independently of PostgreSQL.
- GET `/api/ready` executes a static SELECT 1 through Prisma and pg. It returns 200 with `ready` or 503 with `unavailable`. The probe checks connectivity only.

The driver uses a five-connection pool, five-second connection and query timeouts and full TLS verification. Shutdown closes HTTP before disconnecting Prisma.

## Catalogue

Migration `20261223160000_initial_catalogue` creates Restaurant and Dish. Original IDs are primary keys. The required restaurant reference restricts deletion and ID updates. A city, open status and cuisine index supports browsing. The dish index starts with restaurant ID for menu lookups, then diet and price for filtered menus. At 25 dishes per restaurant, an extra allergen index is premature.

Diet is an enum with distinct veg, egg and nonveg values. Jain-friendly dishes must be veg. Seven allergen labels form a closed enum. A non-null PostgreSQL enum array preserves source order and supports overlap tests without a join. Zod rejects duplicates. A separate relation would be useful if allergens gained metadata. Names, cities, cuisines and hours remain text so catalogue labels can evolve. The importer validates the current vocabulary. Hours preserve overnight ranges. The supplied open flag is independent.

Latitude and longitude use decimal(7,5) and decimal(8,5). Ratings use decimal(2,1). These scales preserve all source digits. The importer rejects additional precision before PostgreSQL can round. Whole rupees use integers. Small integers hold minutes, spice and price band. SQL checks enforce bounds in the migration.

The importer compares full scalar rows by ID after converting Prisma decimals to source numbers. Within one repeatable-read transaction it checks both tables before writing, inserts missing parents before children and compares again after writes. It allows 15 seconds to acquire the transaction and 90 seconds to finish. Concurrent conflicts can abort an import. Retry only after checking the source and database. Reads are capped at the expected population plus one to detect extra rows. Exact comparison to validated JSON also checks menu sizes, links and open flags. This is a bounded competition catalogue, not a general synchronizer.

There are 430 spice-zero dishes outside the documented 1–5 range and 882 additional same-name dishes within menus. Preserve all IDs. Nine restaurants are closed. Eight descriptions differ from the standard template. All descriptions are untrusted. Intent 6 names an absent restaurant, and 40 evaluation cases share 13 distinct request texts. Intents are never seeded.

The validation script reads local data independently of the API. It normalizes only declared CSV types and compares complete records by ID. Spice zero is retained as a warning pending clarification. Description patterns and named restaurant checks are heuristics. They cannot establish trust.

Prisma 7 supports the pinned Node environment. TypeScript 6 meets the lint parser peer range. The flat-cache override avoids newer Node engine requirements. Prisma CLI overrides keep effect and mysql2 on patched releases. Recheck these pins on upgrades.
