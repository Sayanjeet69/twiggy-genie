import { isIP } from "node:net";
import type { Request } from "express";

export type TrustedProxy = "railway";
const loopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];

/**
 * What the socket, and only an explicitly configured proxy, prove about a request.
 *
 * Railway documents X-Real-IP as the client address and overwrites it at the edge,
 * but fixes neither a hop count nor proxy address ranges. So Express's
 * `trust proxy` stays off, X-Forwarded-For is never read, and a request without
 * exactly one valid X-Real-IP is treated as not having come through the edge.
 */
export function peer(req: Request) {
  const local = loopback.includes(req.socket.remoteAddress ?? "");
  const https = req.get("x-forwarded-proto") === "https";
  const client = req.get("x-real-ip") ?? "";
  const edge =
    !local && behindProxy(req) && https && isIP(client) ? client : undefined;
  return {
    local,
    // A TLS proxy on this machine may also assert forwarded HTTPS.
    secure: req.secure || (local && https) || !!edge,
    ip: edge ?? req.ip,
  };
}
export const behindProxy = (req: Request) =>
  req.app.get("trusted proxy") === "railway";
