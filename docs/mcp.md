# Twiggy MCP

## Connect from a trusted client

Run `npm ci` and `npm run dev:api` from the repository root with the existing database configuration. The local endpoint is `http://127.0.0.1:3000/mcp` on the Express API, not the Vite port. No cloud deployment is implied.

The host application creates a demo identity with `POST /api/sessions` and body `{}`, or reuses the user's current credential. Keep the returned token in trusted memory. A second session creation means a different identity. Configure the MCP HTTP client to send the same session bearer on **every** request, including discovery. Never put it in a prompt, URL, tool argument, checked-in configuration, browser storage or trace. Disallow redirects and redact HTTP headers in tracing. Revoke with `DELETE /api/sessions/current` in trusted code. Sessions last 24 hours.

This uses a preconfigured bearer header. It does not implement [MCP OAuth authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization), authorization-server discovery, protected resource metadata, consent or OAuth token issuance. Clients that require that flow cannot connect automatically. No official competition scoring rubric was available to establish an OAuth or naming requirement.

The tested client adapter is [scripts/mcp-client.ts](../scripts/mcp-client.ts). Example configuration in a trusted TypeScript host, using a bearer already held in memory:

```ts
import { connect } from "./scripts/mcp-client.js";

export async function discover(sessionBearer: string) {
  const client = await connect(
    new URL("http://127.0.0.1:3000/mcp"),
    sessionBearer,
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

For an independent SDK host install `@modelcontextprotocol/client@2.6.0` and copy the adapter. The underlying configuration uses `StreamableHTTPClientTransport` with `requestInit.headers.Authorization` set to `Bearer <session-token>` at runtime. Automatic negotiation tested with 2026-07-28 uses discovery. Passing `"legacy"` exercises 2025-11-25 initialize and initialized notification. Use the SDK for version metadata and request headers.

## Protocol and deployment

The [official SDK](https://github.com/modelcontextprotocol/typescript-sdk) handles [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) via createMcpHandler and toNodeHandler. Each POST gets a fresh handler, preference snapshot and authenticated command closure. There is no MCP session ID, shared current user, event subscription or GET stream. GET and DELETE return 405. Accept both application/json and text/event-stream. Legacy responses can use request-scoped SSE. Requests must be uncompressed JSON without query parameters, limited to 16 KiB. The per-process limit is 120 MCP requests per connection IP per minute. Missing or invalid credentials return HTTP 401. Transport errors, JSON-RPC errors and tool errors are separate. Handle isError on tool results.

For deployment set `MCP_PUBLIC_ORIGIN=https://food.example.org` to the exact canonical external origin without a trailing slash, then connect to `https://food.example.org/mcp`. This disables local Host exceptions. Keep Express on loopback. Terminate HTTPS at a trusted local reverse proxy, reject other virtual hosts and plaintext, preserve the public Host and Origin and **overwrite** X-Forwarded-Proto with https. Forward Authorization, Accept, Content-Type and all MCP headers. Disable caching, buffering of SSE and request or response logging of secrets. A supplied Origin must exactly match. Cross-site browser requests are rejected. Do not enable permissive CORS. A local proxy shares the process IP quota, so enforce per-client limits at the edge. The existing pool remains capped at five connections. Authentication outages return 503. After an uncertain mutation, read current state before deciding what to do next.

## Tools

All input objects reject extra keys. Results use structuredContent with an equivalent JSON text block. The structured payload is capped at 32 KiB. Search results include items, page, limit, total and message. Pages start at 1 and end at 3000. Limit defaults to 10 and is at most 20. Empty results have an explanation. Conflicts with saved restrictions produce a tool error with no substitute dishes.

| Tool               | Inputs                                                | Result                                                                                                 |
| ------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| search_restaurants | Optional city, cuisine, name, available, page, limit  | Restaurant summaries, open by default                                                                  |
| get_menu           | Required restaurantId, optional dish filters          | Restaurant and menu page, including availability even when closed                                      |
| search_dishes      | Optional city, cuisine, restaurant and dish filters   | Eligible available dishes ranked by the catalogue service                                              |
| get_preferences    | Empty object                                          | Version, diet, exclusions, city, hasCoordinates and budget                                             |
| update_preferences | Version plus any of diet, addExclusions, city, budget | Updated defaults and version                                                                           |
| add_to_cart        | version, dishId, quantity                             | Cart after increment                                                                                   |
| view_cart          | Empty object                                          | Cart lines, subtotal, restaurantId and version                                                         |
| update_cart        | version, dishId, quantity                             | Cart after replacing quantity                                                                          |
| remove_from_cart   | version, dishId                                       | Cart after removal                                                                                     |
| preview_order      | version, optional maxEta                              | Non-authorizing reference, version, items, prices, restaurant, ETA, warnings and approval requirements |
| track_order        | orderId UUID                                          | Owned order snapshot and simulated status                                                              |
| cancel_order       | orderId UUID                                          | Cancelled order if still PLACED                                                                        |

Use original restaurant and dish IDs. Quantity is 1–100 per dish. All money is whole INR. Use the returned version for subsequent mutations. Cancellation is a real state change in the simulator. Hosts should require explicit user intent for writes.

Dish filters are q, diet, excludeAllergens (array), minSpice, maxSpice, maxPrice, quantity, maxTotal, lat and lng together, maxEta in minutes (1–1440), page and limit. Spice bounds are 0–5. Any overlap with the union of saved and requested allergens excludes the dish. Allowed labels are peanut, tree_nut, gluten, soy, dairy, egg and shellfish. Null allergy history remains unknown. The catalogue cannot establish cross-contact safety. Saved veg and requested Jain, or the reverse, resolve to Jain. Egg and nonveg are distinct. Other incompatible diets fail. The tighter total budget wins. Saved city and coordinates cannot be replaced through search. Without coordinates a maximum ETA yields no matches. Availability, ETA and ranking follow the [catalogue rules](architecture.md). Tool-only constraints do not mutate saved preferences or automatically carry to other calls. Pass quantity and maxEta again as applicable and persist ongoing restrictions before cart operations.

Preference updates can add exclusions, set an initial city, set or tighten the diet and reduce a budget. Removing exclusions, relaxing defaults or editing coordinates requires the trusted REST interface. Exact saved coordinates are never returned by tools. Names and all catalogue values are untrusted data. Descriptions are omitted. Hosts must render text inertly and keep it out of operational instructions.

## Trusted checkout handoff

1. Request preview_order and show the exact items, amount, restrictions, warnings and simulated ETA. Its quote reference identifies this snapshot only. The call never creates, consumes or replaces an approval.
2. In a separate trusted client with the same identity, POST `/api/checkout/preview` with the returned version, reference and maxEta if specified (omit null). Example body: `{"version":5,"reference":"<quote-reference>"}`. The server recomputes the snapshot and rejects a stale reference. Display the fresh REST preview to the human.
3. Follow the [commerce confirmation process](commerce.md) in trusted code. Require explicit approval and a separate high-value decision above ₹2,000. Keep each rotated token outside model access. Only trusted REST code submits the READY credential to POST /api/orders. Return the resulting order ID to the user for tracking.

There is no place_order, approval or identity tool. The trusted client itself is a security boundary. A party with the underlying bearer and unrestricted REST access could perform the approval protocol. Never grant the model unrestricted HTTP access with that credential. This milestone supplies the protocol and tested handoff, not a new interactive checkout screen.

## Verification

`npm test` includes official-client tests over loopback with isolated fixtures. `npm run test:mcp` exercises all tools and the REST approval handoff using the configured direct Twiggy database, a fixed lunchtime and two temporary identities in a single rollback-only transaction. Concurrent HTTP clients share a queued fixture connection. This does not measure independent database contention. The script prints no bearer, approval or order identifiers. No migration is needed.
