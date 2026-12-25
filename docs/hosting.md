# Hosting

Twiggy runs as **one always-on Node process** that serves the website, `/api` and `/mcp` from one origin. Chat threads, rate limits and tracking streams live in process memory, so do not use serverless functions, app sleeping or more than one replica.

## Settings

| Variable                               | Needed | Meaning                                                                                                                                     |
| -------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                         | yes    | Pooled Neon URL                                                                                                                             |
| `DATABASE_URL_UNPOOLED`                | yes    | Direct Neon URL                                                                                                                             |
| `MCP_PUBLIC_ORIGIN`                    | yes    | Exact `https://` origin, no trailing slash. Setting it binds the server to `0.0.0.0`, turns on Secure cookies and fixes the Host and Origin |
| `TRUSTED_PROXY`                        | yes    | `railway`. Rejected without `MCP_PUBLIC_ORIGIN`                                                                                             |
| `NODE_ENV`                             | yes    | `production` (Railpack sets it)                                                                                                             |
| `RAILPACK_NO_SPA`                      | yes    | `1`, so the Vite build is not published as a static site instead of the server                                                              |
| `GENIE_PROVIDER`, `GROQ_API_KEY`       | chat   | Hosted model                                                                                                                                |
| `GENIE_MODEL`, `GENIE_METRICS`         | no     | Model override, per-turn metrics in the log                                                                                                 |
| `DELIVERY_SPEED_KMH`, `TWIGGY_WEATHER` | no     | ETA speed, live weather                                                                                                                     |
| `PORT`                                 | no     | Provided by the host                                                                                                                        |

Without `MCP_PUBLIC_ORIGIN` the server listens on `127.0.0.1` only, as in development.

## Build and start

- Install with dev dependencies. `prisma`, `typescript` and `vite` are dev dependencies used by `postinstall` and the build. Do not set `RAILPACK_PRUNE_DEPS`.
- Build: `npm run build`. Start: `node dist/server/backend/index.js`, from the repository root.
- Node 22 is pinned in `package.json`.
- Health check path: `/api/ready`. It answers 200 only when the database responds. `/api/health` checks the process alone.
- Railway's `railway.json` is deprecated, so these are dashboard settings and no such file is committed.

## Trusted proxy

`TRUSTED_PROXY=railway` accepts a request from another machine only when it has `X-Forwarded-Proto: https` and exactly one valid `X-Real-IP`. That address is the rate-limit key. Host and Origin must still match `MCP_PUBLIC_ORIGIN`. `X-Forwarded-For` and `X-Forwarded-Host` are ignored and Express `trust proxy` stays off.

Railway [documents](https://docs.railway.com/networking/public-networking/specs-and-limits) `X-Real-IP` as the client address and `X-Forwarded-Proto` as always `https`. Railway staff [state](https://station.railway.com/questions/security-critical-questions-on-edge-prox-8fddd775) that the edge overwrites the value and may add another internal hop, and publish no proxy address ranges. A fixed hop count would therefore be a guess.

Genie calls `/mcp` over loopback inside the process when this mode is on. It does not leave through the public address.

### Assumptions to check on the live host

1. The edge replaces an `X-Real-IP` sent by the caller. Sending a different value on each request must still reach the limit.
2. The edge passes the public `Host` through unchanged. If not, every browser write returns 403.
3. Streams are not buffered. Chat events and tracking updates must appear one at a time.
4. Nothing bypasses the edge. Do not enable a TCP proxy for this service. Another service in the same Railway project could reach it over private networking and send its own headers, so keep the project to this one service.

Railway closes a request after 5 minutes without data. Tracking sends a heartbeat every 10 seconds and a chat turn is limited to 45 seconds.

### Another host

There is no generic "trust everything" switch. Without `TRUSTED_PROXY`, forwarded HTTPS is accepted only from a proxy on the same machine, and that proxy's clients share one rate limit. Support for another platform needs its documented client-address header added in `backend/network.ts` with tests.
