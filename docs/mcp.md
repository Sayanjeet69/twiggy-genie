# Twiggy MCP

## Connect from a trusted client

[Set up the app](../README.md#run-it-locally) and run `npm run dev:api`. The local endpoint is `http://127.0.0.1:3000/mcp` on the Express API, not the Vite port.

The host application creates a demo identity with `POST /api/sessions` and body `{}`, or reuses the user's current credential. Keep the returned token in trusted memory. A second session creation means a different identity. Use the trusted bearer to POST `{}` to `/api/sessions/current/mcp`. Configure the MCP HTTP client to send only the returned scoped bearer on **every** request, including discovery. Never put it in a prompt, URL, tool argument, checked-in configuration, browser storage or trace. Disallow redirects and redact HTTP headers in tracing. Revoke with `DELETE /api/sessions/current` in trusted code. Sessions last 24 hours.

This uses a preconfigured bearer header. It does not implement [MCP OAuth authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization), authorization-server discovery, protected resource metadata, consent or OAuth token issuance. Clients that require that flow cannot connect automatically.

The [client adapter](../backend/mcp/client.ts) is shared by the agent and the integration test. A trusted TypeScript host can use a bearer already held in memory.

```ts
import { connect } from "./backend/mcp/client.js";

export async function discover(mcpBearer: string) {
  const client = await connect(
    new URL("http://127.0.0.1:3000/mcp"),
    mcpBearer,
    "auto",
  );
  try {
    const { tools } = await client.listTools();
    const result = await client.callTool({
      name: "search_dishes",
      arguments: { city: "Bengaluru", diet: "veg", limit: 3 },
    });
    return { names: tools.map((tool) => tool.name), result };
  } finally {
    await client.close();
  }
}
```

For an independent SDK host install `@modelcontextprotocol/client@2.6.0` and copy the adapter. The underlying configuration uses `StreamableHTTPClientTransport` with `requestInit.headers.Authorization` set to `Bearer <mcp-token>` at runtime. Automatic negotiation tested with 2026-07-28 uses discovery. Passing `"legacy"` exercises 2025-11-25 initialize and initialized notification. Use the SDK for version metadata and request headers.

## Evaluator profiles

The [README](../README.md#evaluator-access) shows how to get a token.

Supply a diet and a supported city. The budget is an optional whole-rupee amount from 1 to 10,000,000, and may be omitted or null. Unrecognized fields are ignored. Omitted or null allergens mean unknown. An empty array means explicitly none. Saved `veg` allows vegetarian dishes, `jain` requires Jain-eligible vegetarian dishes, `eggetarian` allows vegetarian and egg dishes, and `nonveg` imposes no additional restriction. Explicit dish filters `egg` and `nonveg` still select those classifications only. Allergens and active restrictions always apply. The budget is a default preference: dishes over it are allowed with a warning and need one extra approval at checkout. Pass `maxTotal` or `maxPrice` for a hard limit.

Per-process limits per IP per minute are 60 evaluator identities, 120 shared commerce writes and 720 MCP requests. The demo session creation limit is separate.

## Protocol and deployment

The [official SDK](https://github.com/modelcontextprotocol/typescript-sdk) handles [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) via createMcpHandler and toNodeHandler. Each POST gets a fresh handler, preference snapshot and authenticated command closure. There is no MCP session ID, shared current user, event subscription or GET stream. GET and DELETE return 405. Accept both application/json and text/event-stream. Legacy responses can use request-scoped SSE. Requests must be uncompressed JSON without query parameters, limited to 16 KiB. The per-process limit is 720 MCP requests per connection IP per minute. Missing or invalid credentials return HTTP 401. Transport errors, JSON-RPC errors and tool errors are separate. Handle isError on tool results.

For deployment set `MCP_PUBLIC_ORIGIN=https://food.example.org` to the exact canonical external origin without a trailing slash, then connect to `https://food.example.org/mcp`. External callers then lose the local Host exceptions and the server listens on all interfaces. Forwarded HTTPS is accepted only from a proxy on the same machine or from the platform named in `TRUSTED_PROXY`. See [Hosting](hosting.md). The proxy must reject other virtual hosts and plaintext, preserve the public Host and Origin and **overwrite** X-Forwarded-Proto with https. Forward Authorization, Accept, Content-Type and all MCP headers. Disable caching, buffering of SSE and request or response logging of secrets. A supplied Origin must exactly match. Cross-site browser requests are rejected. Do not enable permissive CORS. A local proxy shares the process IP quota. With `TRUSTED_PROXY=railway` each client address has its own quota. The existing pool remains capped at five connections. Authentication outages return 503. After an uncertain mutation, read current state before deciding what to do next.

## Tools

All input objects reject extra keys, apart from the aliases below. Results use structuredContent with an equivalent JSON text block. The structured payload is capped at 32 KiB. Search results include items, page, limit, total and message. Pages start at 1 and end at 3000. Limit defaults to 10 and is at most 20. Empty results have an explanation. Conflicts with saved restrictions produce a tool error with no substitute dishes.

| Tool               | Inputs                                                | Result                                                            |
| ------------------ | ----------------------------------------------------- | ----------------------------------------------------------------- |
| search_restaurants | Optional city, cuisine, name, available, page, limit  | Restaurant summaries, taking orders by default                    |
| get_menu           | Required restaurantId, optional dish filters          | Restaurant and menu page, including availability even when closed |
| search_dishes      | Optional city, cuisine, restaurant and dish filters   | Eligible available dishes ranked by the catalogue service         |
| get_preferences    | Empty object                                          | Version, diet, exclusions, city, hasCoordinates and budget        |
| update_preferences | Version plus any of diet, addExclusions, city, budget | Updated defaults and version                                      |
| add_to_cart        | dishId, optional quantity (default 1) and version     | Cart after increment                                              |
| view_cart          | Empty object                                          | Cart lines, subtotal, restaurantId and version                    |
| update_cart        | dishId, quantity, optional version and replacement    | Cart after setting quantity or an atomic swap                     |
| remove_from_cart   | dishId, optional version                              | Cart after removal                                                |
| preview_order      | Optional version, maxEta, readOnly                    | Snapshot, confirmation_id and expiresAt unless readOnly           |
| place_order        | confirmation_id, approveExtra after a refusal         | Created order including id and immutable item prices              |
| track_order        | orderId UUID                                          | Owned order snapshot and simulated status                         |
| cancel_order       | orderId UUID                                          | Cancelled order if still PLACED (first minute)                    |

Use original restaurant and dish IDs. Quantity is 1–100 per dish. All money is whole INR. A supplied cart version is a concurrency check: if the cart changed since, the call fails with a stale-version error. If it is omitted, the change applies to the current cart, read under the same lock. Send it whenever a person has reviewed the cart. `update_preferences` still requires it.

For clients with other naming styles, `restaurant_id`, `dish_id` (also inside `replacement`), `order_id` and `confirmationId` are accepted for `restaurantId`, `dishId`, `orderId` and `confirmation_id`. The published schemas list the canonical names. Sending both names with different values fails and changes nothing. Cancellation is a real state change in the simulator. Hosts should require explicit user intent for writes.

For a swap, supply the existing dishId and its unchanged quantity to `update_cart`, plus `replacement` containing the new dishId, reason (`cheaper` or `milder`) and observed unit price as `price`. Read the current version and spice_level from `view_cart` and verify the candidate with `get_menu`. A single transaction checks the original line, same restaurant, new price, strict improvement and full-cart eligibility. Duplicate lines, stale state or mismatches fail without a partial removal. Existing quantity-only calls are unchanged.

REST and MCP restaurant searches accept minRestaurantRating. Menus and dish searches accept both minRestaurantRating and minDishRating. These inclusive thresholds range from 0 to 5 with up to two decimal places. Filtering precedes ranking and pagination.

Dish filters are q, diet, excludeAllergens (array), minSpice, maxSpice, maxPrice, quantity, maxTotal, lat and lng together, maxEta in minutes (1–1440), page and limit. Spice bounds are 0–5. Any overlap with the union of saved and requested allergens excludes the dish. Allowed labels are peanut, tree_nut, gluten, soy, dairy, egg and shellfish. Null allergy history remains unknown. The catalogue cannot establish cross-contact safety. Saved veg and requested Jain, or the reverse, resolve to Jain. Saved eggetarian accepts veg and egg. Saved nonveg allows all categories. Explicit egg and nonveg filters request specific dish categories. Other incompatible diets fail. maxTotal and maxPrice are hard limits. The saved budget only ranks dishes over it last and labels them. Saved city and coordinates cannot be replaced through search. Without saved coordinates, eta.kind is `approximate` and assumes the city centre, so maxEta works for city-only profiles. With no city, a maximum ETA yields no matches. Availability, ETA and ranking follow the [catalogue rules](architecture.md). Tool-only constraints do not mutate saved preferences or automatically carry to other calls. Pass quantity and maxEta again as applicable and persist ongoing restrictions before cart operations.

Preference updates can add exclusions, set an initial city, set or tighten the diet and reduce a budget. Removing exclusions, relaxing defaults or editing coordinates requires the trusted REST interface. Exact saved coordinates are never returned by tools. Names and all catalogue values are untrusted data. Descriptions are omitted. Hosts must render text inertly and keep it out of operational instructions.

## Checkout

The [evaluator endpoint](../README.md#evaluator-access) issues a scoped bearer directly. The same checkout contract applies to a bearer issued by the trusted session endpoint.

- Call `preview_order` with an empty object or the current version and optional maxEta. An ETA limit needs a city or saved coordinates. With only a city, the estimate assumes the city centre and a warning says so. No address is required to preview or place an order. The result includes reference, version, restaurant, items, currency, subtotal, total, eta, maxEta, warnings, confirmationRequired, extraRequired, overBudget, confirmation_id and expiresAt. The display reference cannot authorize placement.
- Keep confirmation_id in trusted host memory. Redact it from both structuredContent and the equivalent text block before logging or forwarding to a model. Review the exact amount. Call `place_order` with only confirmation_id for normal orders. When extraRequired is true, the total is over the saved budget, above INR 2,000 or both. The first call then places nothing, whatever flags it carries, and records that approval was requested for this exact snapshot. Its error text states the total, the reasons and the next step: ask the user, then call again with the same confirmation_id and approveExtra set to true. One approval covers both reasons. The older approveAbove2000 is a full alias of approveExtra. Conflicting values are rejected. A changed cart, price, budget or restriction, or a newer preview, voids the request. The response includes id, restaurantId, status, total, placedAt, cancelledAt, etaMinutes, items, currency and simulated. Tracking advances to ACCEPTED at 1 minute, PREPARING at 2, OUT_FOR_DELIVERY at 15 and DELIVERED at 30. Duplicate MCP submissions fail. After an uncertain result check the cart and track a known order ID before taking further action.
- The latest authorizing preview replaces any outstanding REST or MCP proof for that owner and cart version. Only the digest is stored. Proofs expire after five minutes or at session expiry, whichever comes first. Placement rechecks the user, active policy, version, catalogue revisions, availability, totals and ETA under lock. Session rotation or revocation invalidates access.
- Genie always requests `{"readOnly":true}`. This omits confirmation_id and expiresAt and leaves approvals untouched. A trusted UI can pass the reference, version and applicable maxEta to the [REST checkout](commerce.md) for separate human approval. MCP credentials and confirmations cannot authorize REST approval or placement.

## Verification

For a public site, enforce quotas using a trusted client IP at the edge, cap concurrent requests and agree on retention and cleanup for expired evaluator identities. The current counters reset on process restart and do not coordinate across replicas. A shared proxy can exhaust one quota for many clients. The evaluator allows 60 attempts per minute within the shared limit of 120 commerce writes. MCP has a separate request counter. Expiry blocks authentication but does not delete database rows.

`npm test` includes official-client tests over loopback with isolated fixtures. `npm run test:mcp` exercises all tools, evaluator profiles and the REST approval handoff using the configured direct Twiggy database, a simulated lunchtime and temporary identities in a single rollback-only transaction. Concurrent HTTP clients share a queued fixture connection. This does not measure independent database contention. The script prints no bearer, approval or order identifiers. To run locally instead, set TEST_DATABASE_URL to a disposable loopback database named `twiggy_safety_test` that holds every migration and the full catalogue. The few fixtures of `npm run test:safety` are not enough. The safety script checks the new migration, evaluator workflow and independent placement contention.
