# Demo commerce API

All paths below start with `/api`. Send JSON objects with `Content-Type: application/json`. For trusted API clients use the session credential in `Authorization: Bearer <session-token>` on every call except identity creation. Keep credentials out of URLs and logs. Checkout tokens belong only in JSON request bodies and protected responses. Examples use placeholders.

## Browser accounts and delivery

Send `X-Twiggy: browser` on same-origin requests without Authorization. A supplied Origin must match, and Fetch Metadata must indicate same origin if present. No cross-origin access is enabled. The UI echoes the non-authorizing X-Twiggy-Context response header in memory to detect account switches.

- `POST /auth/guest` with `{}` resumes a valid cookie or creates a guest. `POST /auth/register` (201) and `POST /auth/login` (200) take `{email,password}` and return `{ok:true}` with a new cookie. Registration converts only the authenticated guest, preserving cart, orders and restrictions. With no cookie it creates an empty account. Login switches owners without merging, revokes the previous browser session and replaces the destination session. Only one session per owner is active.
- `GET /auth/me` returns email (null for guests), displayName, preferences, addresses, version and expiresAt. `POST /auth/logout` takes `{}`, revokes both audiences and clears the cookie. Registered users can sign back in. Guests lose access on logout or expiry.
- The 24-hour HttpOnly, SameSite=Strict, Path=/ cookie uses twiggy over local HTTP and Secure __Host-twiggy in production. Set MCP_PUBLIC_ORIGIN to the exact HTTPS origin, preserve Host and overwrite X-Forwarded-Proto at the trusted proxy ([Hosting](hosting.md)). Redact cookies, addresses and request bodies from logs. A reload restores the owner and cart. Conversation display and pending UI approvals are transient.
- Emails are trimmed, lowercased and unique. Passwords require at least 12 characters after trimming, at most 128 UTF-16 units and 256 bytes. The original input is hashed with asynchronous scrypt (N=65536, r=8, p=2, 16 random salt bytes, 64 output bytes). Login compares in constant time and performs dummy work for unknown email. Two hashes can run per process. The main scrypt allocation is about 64 MiB per operation (128 x N x r), approximately 128 MiB for two, with maxmem set to 96 MiB per call. This excludes Node, Prisma, request buffers and other process overhead. Before a public launch, measure peak resident memory and latency under mixed traffic within the actual host limit. Budget for each worker, reduce concurrency if necessary, retain the hash strength and enforce shared limits at the trusted proxy. Per minute the IP limits are six registrations and twelve logins, with six attempts per email per action. Duplicate registration returns 409 and can reveal account existence. No email verification or password reset is provided.
- `PUT /preferences` accepts optional displayName. Use confirmRemoval only after explicit approval for weaker diet, budget or allergen constraints. Chat restrictions still apply.
- `GET /addresses` returns addresses and version. Create with `POST /addresses` or replace with `PUT /addresses/:id` using `{version,address}`. Supply label, line, city, optional six-digit postalCode and optional paired lat/lng. Each owner can save ten addresses. Use `DELETE /addresses/:id` or `POST /addresses/:id/select` with `{version}`. To switch cities select a separate address with confirmCityChange set to true. Resolve conflicting chat restrictions first.
- Selection sets the authoritative city and coordinates. Deleting the selection clears coordinates and retains city. A street is optional. Without coordinates the ETA is approximate, from the city centre. Address writes advance cart version. The REST preview binds the selected address to checkout. `GET /orders` lists up to 50 recent orders with original delivery snapshots. Street details stay out of MCP responses.
- Use `GET /discover` for account-aware dish search. Public catalogue routes operate on explicit filters. They need no session and share a limit of 120 reads per minute for each client address. Genie, `/mcp` and `/discover` do not use that allowance. See [rating filters](mcp.md).

## Identity and preferences

- `POST /sessions` with `{}` creates a fresh demo identity and one empty cart. HTTP 201 returns `{"token":"<session-token>","expiresAt":"<ISO timestamp>","version":0}`. The session expires after 24 hours.
- `POST /sessions/current/mcp` with `{}` and a trusted bearer returns the scoped MCP token and expiry. The server derives it via HMAC-SHA256 with the random trusted secret as key and a fixed MCP audience label. Reissuing returns the same token. Both audiences use separate digest columns.
- `POST /sessions/current/renew` with `{}` before expiry rotates both credentials, starts a new 24-hour lifetime, preserves the owner and increments the cart version. Use the returned trusted token to obtain the replacement MCP bearer.
- `DELETE /sessions/current` revokes both credentials. Anonymous sessions cannot be recovered.
- `GET /preferences` returns `{version, preferences}`. Every preference starts at null. An empty exclusions array explicitly declares no exclusions. Null means unknown.
- `PUT /preferences` replaces all settings. Include the current cart version. Example request for a new user:

```json
{
  "version": 0,
  "preferences": {
    "diet": "veg",
    "exclusions": ["peanut"],
    "city": "Bengaluru",
    "lat": 13.04221,
    "lng": 77.61355,
    "budget": 3000
  }
}
```

The response echoes the preferences and the next version. Diet accepts veg, jain, eggetarian, nonveg or null. Saved nonveg permits all food categories. Eggetarian permits vegetarian and egg dishes. Exclusions use the seven catalogue labels. Coordinates must be paired and geographically consistent. Budget is 1–10,000,000 whole rupees or null. To remove an existing exclusion, deliberately include `"confirmRemoval":true` at the top level after showing the user which exclusions will be lost. Changes invalidate existing checkout tokens even if the cart contents stay the same.

Public discovery has explicit query filters and does not read identity defaults. The client should apply defaults to discovery. The server always enforces persisted restrictions at cart add/update and checkout. Checkout accepts only an optional additional maxEta limit at preview. To change other defaults, use the preferences endpoint. A cart can retain ineligible items after preferences change. Remove them before checkout.

## Cart

Use the latest version from the server for every write, including DELETE bodies. Concurrent edits with a stale version fail with 409. Refresh before trying again. Names are never item identifiers.

| Method and path          | Example JSON body                             | Effect                           |
| ------------------------ | --------------------------------------------- | -------------------------------- |
| GET /cart                | —                                             | Current cart, items and subtotal |
| POST /cart/items         | `{"version":1,"dishId":"D0001","quantity":6}` | Add to existing quantity         |
| PUT /cart/items/D0001    | `{"version":2,"quantity":1}`                  | Replace quantity                 |
| DELETE /cart/items/D0001 | `{"version":3}`                               | Remove one dish                  |
| DELETE /cart             | `{"version":4}`                               | Clear cart                       |

Each mutation returns the new cart. Quantities are 1–100 per dish. A cart is limited to one restaurant. Adding a dish from another restaurant fails with 409 unless the body carries `"switchRestaurant":true`, which replaces the cart in one transaction. Only the signed-in browser may send it, after the user says yes; MCP credentials get 403. Empty carts have zero subtotal and cannot be checked out. Amounts are integer INR. No fees, taxes or payments are simulated. The cart view alone is not permission to place an order.

## Checkout

For a read-only [MCP handoff](mcp.md), send the display reference as `reference` with the version and any applicable maxEta to the REST preview endpoint. A changed snapshot returns 409 before approval issuance if still eligible, or an eligibility error otherwise.

The saved budget is a default preference. Going over it adds a warning to the cart and review and needs the extra approval below. A limit stated in chat is hard and blocks the edit or checkout.

This example continues immediately after adding six D0001 items while R001 is available. Use actual returned prices, version, tokens and requirements. Each successful approval replaces the previous token. A new preview replaces the outstanding checkout for that cart version.

1. `POST /checkout/preview` with `{"version":2,"maxEta":20}`. The optional maximum is 1–1440 minutes and requires a city or saved coordinates. The response includes the current items, labels, quantities, unit prices, line totals, restaurant, preferences, simulated, approximate or unknown ETA, warnings, version, total, stage, expiry and token. Show the user the complete preview before asking for approval.
2. `POST /checkout/confirm` with `{"version":2,"total":2058,"token":"<review-token>","approve":true}` after explicit approval. This returns READY, or EXTRA when `extraRequired` is true because the total is above ₹2,000, over the saved budget (`overBudget`) or both.
3. Only for EXTRA, display the total and the reason again and obtain a second distinct decision. One decision covers both reasons. `POST /checkout/confirm-high` with `{"version":2,"total":2058,"token":"<extra-token>","approveExtra":true}` returns READY. The older `approveAbove2000` is accepted as the same approval. Never automatically advance through approval requests.
4. `POST /orders` with `{"version":2,"total":2058,"token":"<ready-token>"}`. Only READY can create an order. Retry an uncertain placement with the exact same body and authenticated identity to retrieve the same order. The server returns the latest simulated status. If an approval response was lost before placement, get a fresh preview.

The browser shares this flow between buttons and conversational checkout. A read-only MCP quote supplies a public reference to REST preview. A complete affirmative reply from the composer advances one approval stage. A READY result from a conversational approval places the order immediately. The browser keeps proofs in memory and sends them only to trusted REST endpoints. An intervening chat request clears the displayed approval context. Check history or retry the same placement proof after an uncertain response.

Example placement response with placeholder ID and time:

```json
{
  "id": "<order-uuid>",
  "restaurantId": "R001",
  "status": "PLACED",
  "total": 2058,
  "currency": "INR",
  "placedAt": "<ISO timestamp>",
  "cancelledAt": null,
  "etaMinutes": 10,
  "items": [
    {
      "dishId": "D0001",
      "name": "Mysore Masala Dosa",
      "quantity": 6,
      "unitPrice": 343
    }
  ],
  "simulated": true
}
```

The estimate uses the slowest item preparation time once, assuming parallel preparation, plus simulated travel. With only a city it assumes the city centre and is labelled approximate. It is unknown without either. The assumed point is never written to the delivery snapshot. Cross-contact and unlisted ingredients cannot be assessed from the source labels.

## Tracking and cancellation

`GET /orders/:orderId` returns the current order. `POST /orders/:orderId/cancel` with `{}` can cancel only while PLACED. No GPS, restaurant dispatch, payment or refund occurs. The independent demonstration timeline uses elapsed time from placement. The first minute is PLACED, from one minute ACCEPTED, from two minutes PREPARING, from 15 minutes OUT_FOR_DELIVERY and from 30 minutes DELIVERED. CANCELLED and DELIVERED are terminal. Time is evaluated on access. Tracking persists forward transitions without a background job.

## HTTP failures

Expect JSON with an error message. HTTP 400 indicates invalid fields or JSON, 401 an invalid session, 403 a blocked origin, transport or unconfirmed allergy removal, 404 missing resources including another user's order, 409 stale state or an invalid transition, 413 oversized input, 415 unsupported encoding or media type, 422 failed eligibility, 429 a rate limit and 503 an internal failure. Only discovery accepts query strings here. Use the server's returned version instead of predicting the next write.

## Security model and operational limits

- This demo authenticates possession of a random 32-byte bearer secret. Only SHA-256 digests of session and checkout credentials persist. No role, user ID or trusted price comes from the client. Identity, cart and order ownership are resolved on the server. Order item snapshots have no edit endpoint.
- The API binds to loopback unless `MCP_PUBLIC_ORIGIN` is set. Use HTTPS outside local development. A reverse proxy must terminate TLS, reject plaintext, overwrite forwarded protocol headers and avoid logging authorization, coordinates and bodies. Keep the UI same-origin. Use the browser cookie protections above. A compromised client, XSS or stolen bearer can act as the user. Explicit approval proves a credentialed protocol transition, not human presence.
- The MCP adapter maps callers to a database session. Keep session secrets and approval issuance in trusted client/server code. Do not expose raw tokens, approval endpoints or preference-weakening actions to model context. Text is never a checkout credential.
- Per-process, fixed one-minute IP buckets allow 5 identity attempts, 120 writes and 240 reads. The map is bounded and write bodies are capped at 8 KiB without decompression. A proxy on the same machine shares one quota. `TRUSTED_PROXY=railway` counts each client address separately. Production requires proxy-aware distributed enforcement, retention policies for expired demo identities and stronger identity assurance.
- An authenticated transaction locks the session, user and cart rows before using their state. Cart edits, preference edits, safety changes and session renewal advance one monotonic version. Catalogue inputs are read in dish-ID order under shared locks. A digest binds the owner, version, current lines including PostgreSQL row revisions, preferences, exact totals, ETA and preview details. A changed snapshot requires a new preview. An approval lasts at most five minutes from preview and never outlives its session.
- Each approval transition rotates a random secret. Placement conditionally consumes READY and creates the order, copies item prices, clears the cart and increments its version in one transaction. The database permits one order per owner and version. A matching consumed token can retrieve that existing order only. There is no separate client idempotency key to lose. Concurrent lock timeouts can require an identical retry.
- Run `npm test` offline. Run `npm run test:mcp -- --accounts` for the opt-in account, address and lifecycle checks with a simulated planner and a rolled-back outer transaction. Use an authorized migrated database with the synthetic test emails unused. This serializes overlapping requests. The isolated safety suite exercises actual concurrent registration. Run `npm run test:commerce` against the migrated Twiggy database for the HTTP integration scenario. It uses a fixed Kolkata lunchtime, two fresh users, the direct connection and a deliberately rolled-back outer transaction. Individual requests use savepoints. Overlapping calls queue on that one connection, so this checks duplicate handling and version conflicts without measuring independent production connection contention. Run during a quiet period because shared locks persist until rollback.

## Durable safety rollout

The 07B.2 migration widens only `User_diet_check`. Prisma schema comparisons do not validate this SQL check. Verify its definition directly. If the transaction fails, inspect migration history and the constraint before retrying. After deployment, reverting to the three-value constraint requires resolving any saved eggetarian profiles first. Do not silently reclassify them. Prefer a forward fix. Restoring the pre-migration backup requires reconciling subsequent writes.

PostgreSQL stores only active filters, unknown exclusion terms and pending clarification categories on the user. Treat these as sensitive. Trusted chat updates them under the owner lock before inference. Saved restrictions are checked independently. The cart version invalidates REVIEW, EXTRA and READY even if a later correction restores the same filters. A transaction that wins the lock first takes effect first. A later restriction cannot recall a completed order. Removal and clearing remain available during holds.

The durable safety migration invalidated legacy sessions without scoped digests. The 07B.3 migration was applied after a verified backup and isolated restore. Drain older processes before future schema changes. The accounts_delivery migration leaves legacy credentials and delivery snapshots null and initializes empty address books. ACCEPTED is first used after commit. Older clients cannot read that enum value. Prefer a forward fix. Restoring a backup requires reconciling later writes, including new credentials, session revocations, addresses and orders. Keep backups private. Do not automatically remove the enum value or drop account data.

Run `npm run test:safety` with TEST_DATABASE_URL set only to a fresh disposable PostgreSQL database named `twiggy_safety_test` on 127.0.0.1 with explicit port and URL-safe test credentials. It applies the SQL, writes test fixtures there, restarts a child API with a stub planner and checks real lock contention, accounts, addresses, React restoration and order transitions. Discard that isolated cluster after use. It never reads the production environment file.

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
