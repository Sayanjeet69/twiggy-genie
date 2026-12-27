# Technical reference

The short overview is [ARCHITECTURE.md](../ARCHITECTURE.md). This page keeps the exact rules and numbers.

## Genie

The [Genie agent](genie.md) lives in the API process. A structured model plan passes through conversation policy and a bounded MCP client. The server streams validated tool facts and a model follow-up as newline-delimited JSON. React handles checkout with authenticated REST calls. Chat memory is temporary. PostgreSQL remains the authority for preferences, carts, confirmations and orders.

## MCP

The [MCP adapter](mcp.md) binds the official TypeScript SDK to the existing Express process. Each HTTP exchange validates the bearer against the database before SDK dispatch. The catalogue uses that request's preferences. Commerce calls independently authenticate inside their transactions. The inspect command computes a display reference from the checkout snapshot without writing an approval. Trusted REST checkout can compare it before issuing a fresh review credential.

## Commerce

The [commerce contract](commerce.md) documents security assumptions, requests and state transitions. Express maps requests to strict commands. The service resolves the authenticated owner inside a PostgreSQL transaction and reuses catalogue availability, diet and distance rules. PostgreSQL row locks serialize operations per identity while cart versions detect stale client state. Prices stay in integer rupees.

Migration `20261223164000_secure_commerce` adds User, AuthSession, Cart, CartItem, CheckoutConfirmation, Order and OrderItem. The user ID is also the permanent cart key. Each confirmation references its cart and uses the cart version as its second key. The same composite foreign key on Order prevents cross-owner confirmation references and duplicates. Restrictive foreign keys protect catalogue and order references. Session and cart-line children can cascade on parent deletion. No public deletion of identities or order history is implemented.

Group orders put the dishes of several people through the same checkout. See [group orders](groups.md).

## Discovery

Express parses strict Zod queries before calling the shared catalogue service. Prisma narrows reads by city or restaurant ID and omits descriptions. The service uses a single injected instant per request. Restaurant browsing sorts venues taking orders first, then those inside their listed hours, then rating descending and ID ascending. The source flag `is_open` alone decides whether a venue takes orders, as the dataset README requires. Listed hours are information: outside them (Asia/Kolkata), results, cart and checkout carry a notice, and such venues rank after those inside their hours. Opening is inclusive and closing exclusive. Overnight hours cover the evening and the following morning.

Coordinates must fall within 30 km of a supported city's rounded catalogue bounding-box midpoint (see backend/catalogue/query.ts). Coordinates alone select that city. A conflicting city or menu is rejected. This is a consistency check, not a municipal boundary or delivery guarantee. Haversine uses a 6,371 km Earth radius. Travel minutes round up from unrounded straight-line kilometres times 60 divided by DELIVERY_SPEED_KMH (1–60, default 15). The low speed approximates urban delays. Simulated ETA adds the supplied prep time once regardless of quantity. No routing or traffic data is used. With a known city but no coordinates, the ETA starts from that city's fixed midpoint and is marked `approximate`. The midpoint is never stored or returned as a delivery location, and saved coordinates always take precedence. With no city either, ETA is unknown and a requested maximum yields no matches.

Suggestions remember what a person ordered. A broad search without a dish, restaurant or cuisine reads their 20 newest orders that were not cancelled, keeps the delivered ones, and lifts what appears in at least two of them: first the dish, then the restaurant, then the cuisine. Dish names also get a small lift at breakfast, lunch, snack, dinner and late-night hours in India. Both only change the order of dishes that already passed every limit, and each card says why.

Live tracking is a stream of server-sent events at `/api/orders/:id/events`. It checks the session and the owner again on every read, ten seconds apart. Two streams per session and 32 per process are allowed, five minutes each.

Eligibility intersects all constraints before scoring. Diet matches the source category exactly, with Jain requiring both veg and the Jain flag. Any listed allergen overlap excludes the item. Data cannot establish cross-contact safety. Results sort first by saved budget, listed hours, order history and time-of-day suggestions, then by descending score rounded to four decimal places then ascending dish ID before pagination.

- Name match contributes 40 for exact, 25 for prefix, 10 for other substring and zero without a query.
- A positive spice minimum rewards the spice level. Otherwise a reduced maximum rewards five minus the level. An unrestricted range adds zero.
- Ratings contribute five times dish rating plus three times restaurant rating.
- Price adds 10 × max(0, 1 − unit price / reference). Reference is the lesser of the item cap (default ₹500 for scoring only) and total cap per unit when supplied.
- Known ETA adds max(0, 10 − minutes / 6). Approximate ETAs count the same way. Unknown ETA adds zero.

At this scale, ranking up to 3,000 dishes in memory keeps the rules testable and identical across endpoints. Larger catalogues would benefit from pushing more filters into SQL. Availability can change between page requests.

One npm package contains the React website and the Express API. In development Vite serves the website and proxies API traffic. In production Express serves the built files. `shared/` holds the types and small rules that both sides use. The browser never imports database or environment code.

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
