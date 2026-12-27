# Twiggy Genie

India AI Open Round 2 · Mission 08B

Backend features are frozen. Changes are limited to verified defects, inference integration, frontend or evaluation requirements, and deployment compatibility. Time-of-day suggestions remain enabled. [Weather-aware suggestions](docs/weather.md) are off unless `TWIGGY_WEATHER=open-meteo` is set. Voice is planned for the functional frontend. [Group ordering](docs/08A.1.md) is deferred until mandatory functionality, genuine evaluations and submission readiness are secured.

See the [requirements audit and backend contracts](docs/08A.md) for verification status, preference memory, live tracking, Hinglish and optional weather. [Live Groq smoke checks](docs/08B.md) passed locally. See the [evaluation results](#evaluation-results).

> Twiggy production has all five migrations through `20261224060000_accounts_delivery`. Public hosting remains pending.

Use Node 22.14.0 and npm 11.5.2. Run commands from the repository root.

1. Keep the six original competition files in the ignored `data/` directory. Tests use these local fixtures.
2. Keep the existing `.env.local`. For a fresh checkout, copy `.env.example` to `.env.local` and supply Neon URLs for the same database. The runtime uses the pooled endpoint. Prisma CLI uses the direct endpoint.
3. Run `npm ci` with dev dependencies. Installation generates the Prisma client locally and does not migrate the database.
4. Choose a [Genie provider](docs/genie.md) for chat. Run `npm run dev:api` and `npm run dev:web` in separate terminals. Open the URL printed by Vite. The API listens on loopback port 3000 unless PORT is set.

Run `npm run validate:data` for a read-only report. Errors produce a nonzero exit. Warnings preserve known source anomalies.

Run `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` and `npm run build`. Then `npm start` serves the built website, the API and `/mcp` from one process. See [Hosting](docs/hosting.md) for public deployment.

See [architecture](docs/architecture.md) and [development rules](docs/development.md).

## Test accounts

Point both database URLs at the same isolated development database with all five migrations and the catalogue. Open Sign in / Profile and register the current guest with a unique synthetic email such as tester-<suffix>@example.test and a privately generated password of 16 or more characters. Keep credentials out of Git and chat. Open My account to edit preferences, save and select an address, filter dishes by rating and load orders. Log out and sign in again to check persistence. No shared test password is supplied. See [browser contracts](docs/commerce.md).

## Ask Genie

Try “Veg dosa in Bengaluru” or “Chicken biryani for two in Mumbai” to go straight to a review, or browse with “Show me veg dosa in Bengaluru”, “make it two, no peanuts” and “add the first one”. Orders are simulated. Try “make it two”, “add one more”, “remove one” or “swap it for something cheaper”. Say “Order this” to review the cart, then “Yes” to approve and place it. Above ₹2,000, or over your usual budget, confirm again in a separate message. The browser handles approvals. Manual checkout remains available. Reloading restores the current browser session for up to 24 hours. See the [agent guide](docs/genie.md) for the evaluation commands and session limits.

## Evaluation results

All 40 supplied intents run end to end through real chat, MCP and checkout on a local PostgreSQL database. An intent succeeds only if every expectation holds, no constraint is violated and any order it starts is completed. Latency is local, not production. See the [scoring rules and limits](docs/evaluation.md).

<!-- eval:start -->

| Measure                      | Result                                                    |
| ---------------------------- | --------------------------------------------------------- |
| Run                          | 2026-12-25, `openai/gpt-oss-120b`, agent commit `cb8c966` |
| Task success                 | **34 of 40** sample intents                               |
| Original expectations met    | 40 of 40                                                  |
| Failed intents               | 8, 12, 19, 26, 33, 40                                     |
| Success by planner           | model 34/35, rules 0/5, fallback 0/0                      |
| Constraint violations        | 0                                                         |
| Average Genie tool calls     | 4.2 per intent                                            |
| First reply, local p50 / p95 | 891 ms / 1474 ms                                          |
| Model turns, local p50 / p95 | 996 ms / 1660 ms                                          |
| All turns, local p50 / p95   | 198 ms / 1265 ms                                          |
| Model calls                  | 68 (0 failed)                                             |
| Tokens                       | 21879 in, 3848 out                                        |
| Estimated cost               | $0.0100 in total, $0.00025 per intent                     |

<!-- eval:end -->

These are the first genuine results, kept as the baseline with the agent unchanged. "Original expectations met" counts only the dataset's own checks. Task success also requires a relevant first dish and a completed order. The six failures have two causes, described in [baseline findings](docs/evaluation.md#baseline-findings). Both were corrected later, and a [targeted rerun](docs/evaluation.md#targeted-rerun-after-corrections) of the eight affected or inconsistent intents passed 8 of 8. That is not a new full-run score.

## Authenticated MCP

Express also serves Streamable HTTP at `/mcp`. See the [MCP connection guide](docs/mcp.md) for the tested TypeScript client, 13 tools, HTTPS proxy settings and checkout boundaries. Run `npm run test:mcp` for the opt-in rollback-only Neon test.

## Evaluator access

Send JSON to `POST /api/eval/token` without an Authorization header. Each successful request creates a fresh user and empty cart.

```json
{ "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500 }
```

HTTP 200 returns only the MCP bearer.

```json
{ "token": "<scoped-mcp-bearer>" }
```

Use `Authorization: Bearer <scoped-mcp-bearer>` on every Streamable HTTP request to `/mcp`. The token expires after 24 hours. Keep it outside prompts, tool arguments and logs. Per-process limits per IP per minute are 60 evaluator identities, 120 shared commerce writes and 720 MCP requests. The demo session creation limit is separate.

Supply a diet and a supported city. The budget is an optional whole-rupee amount from 1 to 10,000,000, and may be omitted or null. Unrecognized fields are ignored. Omitted or null allergens mean unknown. An empty array means explicitly none. Saved `veg` allows vegetarian dishes, `jain` requires Jain-eligible vegetarian dishes, `eggetarian` allows vegetarian and egg dishes, and `nonveg` imposes no additional restriction. Explicit dish filters `egg` and `nonveg` still select those classifications only. Allergens and active restrictions always apply. The budget is a default preference: dishes over it are allowed with a warning and need one extra approval at checkout. Pass `maxTotal` or `maxPrice` for a hard limit.

Use `search_restaurants`, then `get_menu` with the restaurant's `id` as `restaurantId`. Call `add_to_cart` with `dishId`. Quantity defaults to 1 and the cart `version` is optional. `restaurant_id`, `dish_id`, `order_id` and `confirmationId` are accepted as aliases. Check `view_cart`, then call `preview_order` with `{}`. Review the items and total. Submit `place_order` with `{"confirmation_id":"<id-from-preview>"}`. If the preview says `extraRequired: true`, the total is over the profile budget, above INR 2,000 or both. The first `place_order` call then places nothing and says so. Ask the user, then call `place_order` again with the same `confirmation_id` and `"approveExtra":true`. One extra approval covers both reasons. Pass the returned `id` as `orderId` to `track_order` or, while PLACED, `cancel_order`.

The ID expires within five minutes and can create one order. A new authorizing preview, cart or policy change, credential rotation or changed checkout snapshot invalidates it. A credential cannot prove human presence. Genie uses a read-only preview and separate trusted UI approvals. See the [MCP guide](docs/mcp.md) for schemas and limitations.

## Demo checkout

See the [commerce API and security model](docs/commerce.md) for the authenticated cart, preference, confirmation and order flow. React resumes a session or creates a guest. Run `npm run test:commerce` for the opt-in Neon rollback test. Keep real credentials out of examples, chat, logs and Git.

## Read-only discovery

Try these GET requests through Vite or the local API.

```text
/api/restaurants?city=bengaluru&cuisine=South%20Indian&name=chaat&available=true
/api/restaurants/R001/menu?diet=jain&excludeAllergens=peanut,soy
/api/dishes/search?city=Bengaluru&diet=veg&excludeAllergens=peanut&quantity=2&maxTotal=700&lat=12.97&lng=77.59&maxEta=60&limit=2
```

All routes accept page (1–3000, default 1) and limit (1–50, default 25). Responses have items, total matching records, page, limit and a nullable message. Menu responses also contain the restaurant, even for empty menus. Closed menus are for browsing only.

- Restaurants accept city, cuisine, name and available (true or false). City and cuisine are case-insensitive exact matches. Names use case-insensitive substring matching.
- Menu and dish search accept q (dish name substring), diet (veg, egg, eggetarian, nonveg or jain), excludeAllergens (comma-separated peanut, tree_nut, dairy, soy, gluten, egg or shellfish), minSpice and maxSpice (0–5), maxPrice and maxTotal (0–10,000,000 whole rupees), quantity (1–100, default 1), lat and lng together, and maxEta (0–1440 minutes). Bounds are inclusive. Item total is unit price times quantity before any fees.
- Dish search additionally accepts city, cuisine and restaurant (name substring). It only returns available venues. Omitted dietary and allergen filters impose no restrictions. Supply every applicable restriction explicitly.
- No matches return HTTP 200 with an empty array and a reason. Invalid, repeated or unknown parameters return 400. Unknown well-formed restaurant IDs return 404. Database failures return 503.

## Catalogue operations

All five migrations are deployed to Twiggy. Startup never seeds or migrates. For another authorized empty Twiggy environment, confirm both URLs point to its intended project, branch and database. Inspect public objects, migration history and the checked-in SQL. Stop on unexpected objects, destructive SQL or drift. For an initial installation, `npx prisma migrate diff --from-config-datasource --to-empty --exit-code` must report no differences. Use the direct connection through Prisma config.

1. Run `npx prisma validate` and `npm run validate:data`.
2. Run `npm run test:constraints` for a live, rollback-only check of the initial migration using temporary objects. This requires a direct connection and is separate from offline tests.
3. Only after review, run `npx prisma migrate deploy`, then `npx prisma migrate status` and `npx prisma migrate diff --from-config-datasource --to-schema database/schema.prisma --exit-code`. Review SQL checks separately because Prisma cannot model them all.
4. Run `npm run db:seed`. It reads only restaurants.json and dishes.json, validates both, inserts missing records in one transaction and verifies them before commit. Conflicts abort the import. Investigate differences without resetting or overwriting data.
5. Repeat `npm run db:seed` and expect both inserted counts to be zero. Run `npm run db:verify` for an independent comparison that never inserts records.

Run one importer at a time. The original files are required even for verification. Keep all source anomalies documented in [architecture](docs/architecture.md) intact.
