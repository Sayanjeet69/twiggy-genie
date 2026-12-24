import type { RequestHandler } from "express";
import { CommerceError, orderId } from "./input.js";
import type { Commerce } from "./service.js";
import { digest } from "./auth.js";

export function tracking(
  shop: Commerce,
  interval = 10000,
  shutdown?: AbortSignal,
): RequestHandler {
  const sessions = new Map<string, number>();
  const streams = new Set<() => void>();
  shutdown?.addEventListener(
    "abort",
    () => {
      for (const end of streams) end();
    },
    { once: true },
  );
  return async (req, res) => {
    const token: string = res.locals.browser;
    if (!token) throw new CommerceError(401, "Browser session required.");
    const id = orderId.parse(req.params.id);
    const key = digest(token);
    if (shutdown?.aborted)
      throw new CommerceError(503, "Tracking unavailable.");
    if (streams.size >= 32 || (sessions.get(key) ?? 0) >= 2)
      throw new CommerceError(429, "Tracking capacity reached.");
    sessions.set(key, (sessions.get(key) ?? 0) + 1);
    let last = "",
      closed = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      clearTimeout(deadline);
      streams.delete(end);
      const left = sessions.get(key)! - 1;
      if (left) sessions.set(key, left);
      else sessions.delete(key);
    }
    function end() {
      close();
      res.end();
    }
    streams.add(end);
    const deadline = setTimeout(end, 300000);
    res.once("close", close);
    async function tick() {
      try {
        const result = await shop.execute(token, {
          action: "track",
          orderId: id,
        });
        if (closed) return;
        if (!("status" in result)) throw Error();
        if (!last)
          res.set({
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-store, no-transform",
            "X-Accel-Buffering": "no",
          });
        const { status } = result;
        const ok = res.write(
          last === status
            ? ": heartbeat\n\n"
            : "event: order\ndata: " + JSON.stringify({ id, status }) + "\n\n",
        );
        last = status;
        if (!ok || status === "CANCELLED" || status === "DELIVERED") {
          end();
          return;
        }
        timer = setTimeout(() => void tick(), interval);
      } catch (e) {
        if (closed) return;
        close();
        if (!res.headersSent) throw e;
        res.end();
      }
    }
    await tick();
  };
}
