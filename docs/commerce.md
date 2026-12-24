# Demo commerce API

All paths below start with `/api`. Send JSON objects with `Content-Type: application/json`. Use the session credential in `Authorization: Bearer <session-token>` on every call except identity creation. Keep credentials out of URLs and logs. Checkout tokens belong only in JSON request bodies and protected responses. Examples use placeholders.

## Identity and preferences

- `POST /sessions` with `{}` creates a fresh demo identity and one empty cart. HTTP 201 returns `{"token":"<session-token>","expiresAt":"<ISO timestamp>","version":0}`. The session expires after 24 hours.
- `POST /sessions/current/mcp` with `{}` and a trusted bearer returns the scoped MCP token and expiry. The server derives it via HMAC-SHA256 with the random trusted secret as key and a fixed MCP audience label. Reissuing returns the same token. Both audiences use separate digest columns.
- `POST /sessions/current/renew` with `{}` before expiry rotates both credentials, starts a new 24-hour lifetime, preserves the owner and increments the cart version. Use the returned trusted token to obtain the replacement MCP bearer.
- `DELETE /sessions/current` revokes both credentials. There is no password, account recovery or way to resume a revoked identity.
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

Each mutation returns the new cart. Quantities are 1–100 per dish. A cart is limited to one restaurant. Empty carts have zero subtotal and cannot be checked out. Amounts are integer INR. No fees, taxes or payments are simulated. The cart view alone is not permission to place an order.

## Checkout

For a read-only [MCP handoff](mcp.md), send the display reference as `reference` with the version and any applicable maxEta to the REST preview endpoint. A changed snapshot returns 409 before approval issuance if still eligible, or an eligibility error otherwise.

This example continues immediately after adding six D0001 items while R001 is available. Use actual returned prices, version, tokens and requirements. Each successful approval replaces the previous token. A new preview replaces the outstanding checkout for that cart version.

1. `POST /checkout/preview` with `{"version":2,"maxEta":20}`. The optional maximum is 1–1440 minutes and requires saved coordinates. The response includes the current items, labels, quantities, unit prices, line totals, restaurant, preferences, simulated or unknown ETA, warnings, version, total, stage, expiry and token. Show the user the complete preview before asking for approval.
2. `POST /checkout/confirm` with `{"version":2,"total":2058,"token":"<review-token>","approve":true}` after explicit approval. For up to ₹2,000 this returns READY. Above ₹2,000 it returns EXTRA.
3. Only for EXTRA, display the high total again and obtain a second distinct decision. `POST /checkout/confirm-high` with `{"version":2,"total":2058,"token":"<extra-token>","approveAbove2000":true}` returns READY. Never automatically advance through approval requests.
4. `POST /orders` with `{"version":2,"total":2058,"token":"<ready-token>"}`. Only READY can create an order. Retry an uncertain placement with the exact same body and authenticated identity to retrieve the same order. The server returns the latest simulated status. If an approval response was lost before placement, get a fresh preview.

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

The estimate uses the slowest item preparation time once, assuming parallel preparation, plus simulated travel. It is unknown without coordinates. Cross-contact and unlisted ingredients cannot be assessed from the source labels.

## Tracking and cancellation

`GET /orders/:orderId` returns the current order. `POST /orders/:orderId/cancel` with `{}` can cancel only while PLACED. No GPS, restaurant dispatch, payment or refund occurs. The independent demonstration timeline uses elapsed time from placement. Before two minutes the status is PLACED, from two minutes PREPARING, from 15 minutes OUT_FOR_DELIVERY and from 30 minutes DELIVERED. CANCELLED and DELIVERED are terminal. Time is evaluated on access. Tracking persists forward transitions without a background job.

## HTTP failures

Expect JSON with an error message. HTTP 400 indicates invalid fields or JSON, 401 an invalid session, 403 a blocked origin, transport or unconfirmed allergy removal, 404 missing resources including another user's order, 409 stale state or an invalid transition, 413 oversized input, 415 unsupported encoding or media type, 422 failed eligibility, 429 a rate limit and 503 an internal failure. No commerce query strings are accepted. Use the server's returned version instead of predicting the next write.

## Security model and operational limits

- This demo authenticates possession of a random 32-byte bearer secret. Only SHA-256 digests of session and checkout credentials persist. No role, user ID or trusted price comes from the client. Identity, cart and order ownership are resolved on the server. Order item snapshots have no edit endpoint.
- The API binds to loopback. Use HTTPS outside local development. A reverse proxy must terminate TLS, reject plaintext, overwrite forwarded protocol headers and avoid logging authorization, coordinates and bodies. Keep the UI same-origin. No ambient cookies or permissive CORS are configured. Cross-site Fetch Metadata requests are rejected. Store browser secrets only in memory, with session loss on reload. A compromised client, XSS or stolen bearer can act as the user. Explicit approval proves a credentialed protocol transition, not human presence.
- The MCP adapter maps callers to a database session. Keep session secrets and approval issuance in trusted client/server code. Do not expose raw tokens, approval endpoints or preference-weakening actions to model context. Text is never a checkout credential.
- Per-process, fixed one-minute IP buckets allow 5 identity attempts, 120 writes and 240 reads. The map is bounded and write bodies are capped at 8 KiB without decompression. Shared proxies can share quotas. Production requires proxy-aware distributed enforcement, retention policies for expired demo identities and stronger identity assurance.
- An authenticated transaction locks the session, user and cart rows before using their state. Cart edits, preference edits, safety changes and session renewal advance one monotonic version. Catalogue inputs are read in dish-ID order under shared locks. A digest binds the owner, version, current lines including PostgreSQL row revisions, preferences, exact totals, ETA and preview details. A changed snapshot requires a new preview. An approval lasts at most five minutes from preview and never outlives its session.
- Each approval transition rotates a random secret. Placement conditionally consumes READY and creates the order, copies item prices, clears the cart and increments its version in one transaction. The database permits one order per owner and version. A matching consumed token can retrieve that existing order only. There is no separate client idempotency key to lose. Concurrent lock timeouts can require an identical retry.
- Run `npm test` offline. Run `npm run test:commerce` against the migrated Twiggy database for the HTTP integration scenario. It uses a fixed Kolkata lunchtime, two fresh users, the direct connection and a deliberately rolled-back outer transaction. Individual requests use savepoints. Overlapping calls queue on that one connection, so this checks duplicate handling and version conflicts without measuring independent production connection contention. Run during a quiet period because shared locks persist until rollback.

## Durable safety rollout

The 07B.2 migration widens only `User_diet_check`. Prisma schema comparisons do not validate this SQL check. Verify its definition directly. If the transaction fails, inspect migration history and the constraint before retrying. After deployment, reverting to the three-value constraint requires resolving any saved eggetarian profiles first. Do not silently reclassify them. Prefer a forward fix. Restoring the pre-migration backup requires reconciling subsequent writes.

PostgreSQL stores only active filters, unknown exclusion terms and pending clarification categories on the user. Treat these as sensitive. Trusted chat updates them under the owner lock before inference. Saved restrictions are checked independently. The cart version invalidates REVIEW, EXTRA and READY even if a later correction restores the same filters. A transaction that wins the lock first takes effect first. A later restriction cannot recall a completed order. Removal and clearing remain available during holds.

Drain old API processes before applying the additive migration with explicit approval. Do not run mixed versions. Existing session rows lack an MCP digest and both endpoints reject them. Old process memory cannot be recovered. Users must start a fresh identity and restate prior constraints. A browser reload creates a different anonymous owner. There is no durable account linking across anonymous identities. For a free host, allow idle suspension and cold starts. Use the external database and no keep-alive traffic.

Run `npm run test:safety` with TEST_DATABASE_URL set only to a fresh disposable PostgreSQL database named `twiggy_safety_test` on 127.0.0.1 with explicit port and URL-safe test credentials. It applies the SQL, writes test fixtures there, restarts a child API with a stub planner and checks real lock contention. Discard that isolated cluster after use. It never reads the production environment file.
