import type { ChatEvent, Limits } from "../shared/genie.js";
export type Line = {
  dishId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  allergens?: string[];
  veg_type?: string;
};
export type Cart = {
  version: number;
  restaurantId: string | null;
  items: Line[];
  subtotal: number;
  warnings?: string[];
};
export type Review = {
  delivery?: Partial<Address>;
  version: number;
  restaurant: { name: string; city: string };
  items: (Line & {
    veg_type: string;
    jain_friendly: boolean;
    allergens: string[];
  })[];
  total: number;
  token: string;
  stage: "REVIEW" | "EXTRA" | "READY";
  expiresAt: string;
  warnings: string[];
  checks?: { ok: boolean; text: string }[];
  extraRequired: boolean;
  overBudget?: boolean;
  eta: { minutes: number | null; kind?: string };
  maxEta: number | null;
};
export type Order = {
  placedAt: string;
  restaurantId: string;
  etaMinutes: number | null;
  id: string;
  total: number;
  status: string;
  delivery?: Partial<Address>;
  items: Line[];
};
export type Preferences = {
  city: string | null;
  lat: number | null;
  lng: number | null;
  exclusions: string[] | null;
  diet: string | null;
  budget: number | null;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly loginFailure = false,
  ) {
    super(message);
  }
}
export type Address = {
  id: string;
  active: boolean;
  label: string;
  line: string;
  postalCode: string | null;
  city: string;
  lat: number | null;
  lng: number | null;
};
export type ActiveLimits = Limits & {
  minSpice?: number;
  maxSpice?: number;
  minDishRating?: number;
  minRestaurantRating?: number;
};
export type Profile = {
  limits: ActiveLimits;
  email: string | null;
  displayName: string | null;
  preferences: Preferences;
  addresses: Address[];
  version: number;
};
// A non-authorizing context marker prevents a stale tab writing into a switched account.
let context: string | undefined;
async function send(
  path: string,
  body?: object,
  method = body ? "POST" : "GET",
  signal?: AbortSignal,
  list?: string,
) {
  const res = await fetch("/api/" + path, {
    method,
    signal: signal ?? AbortSignal.timeout(50000),
    redirect: "error",
    cache: "no-store",
    headers: {
      ...(body && { "Content-Type": "application/json" }),
      "X-Twiggy": "browser",
      ...(context && { "X-Twiggy-Context": context }),
      ...(list && { "X-Twiggy-List": list }),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const info = await res.json().catch(() => ({}));
    const message =
      res.status === 429
        ? "Too many requests. Wait a minute before trying again."
        : res.status === 503
          ? "Service unavailable. Check your cart and orders before retrying."
          : (info.error ?? "Request failed. Please retry.");
    throw new ApiError(
      res.status,
      message,
      path === "auth/login" &&
        (!context || res.headers.get("X-Twiggy-Context") === context),
    );
  }
  if (path.startsWith("auth/"))
    context = res.headers.get("X-Twiggy-Context") ?? undefined;
  return res;
}
export async function api<T>(
  path: string,
  body?: object,
  method?: string,
  signal?: AbortSignal,
  list?: string,
): Promise<T> {
  return (await send(path, body, method, signal, list)).json();
}
/** `created` runs when this visit made a new guest. */
export async function start(created?: () => void) {
  context = undefined;
  try {
    return await api<Profile>("auth/me");
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 401)) throw e;
    await api("auth/guest", {});
    created?.();
    return api<Profile>("auth/me");
  }
}
// Fetch supports the same browser CSRF and session-context headers as other requests.
export async function watchOrder(
  id: string,
  signal: AbortSignal,
  notify: (status: string) => void,
) {
  while (!signal.aborted) {
    const res = await send(
      "orders/" + id + "/events",
      undefined,
      "GET",
      signal,
    );
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const frames = buffer.split("\n\n");
        buffer = frames.pop()!;
        for (const frame of frames) {
          const line = frame.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const event = JSON.parse(line.slice(6));
          if (
            event.id !== id ||
            ![
              "PLACED",
              "ACCEPTED",
              "PREPARING",
              "OUT_FOR_DELIVERY",
              "CANCELLED",
              "DELIVERED",
            ].includes(event.status)
          )
            throw Error();
          if (!signal.aborted) notify(event.status);
          if (["DELIVERED", "CANCELLED"].includes(event.status)) return;
        }
      }
    } finally {
      await reader.cancel();
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}
export async function ask(
  message: string,
  signal: AbortSignal,
  receive: (event: ChatEvent) => void,
) {
  const response = await send("chat", { message }, "POST", signal);
  const reader = response
    .body!.pipeThrough(new TextDecoderStream())
    .getReader();
  let pending = "",
    complete = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const rows = (pending + value).split("\n");
    pending = rows.pop()!;
    for (const row of rows) {
      const event: ChatEvent = JSON.parse(row);
      if (event.type === "done") complete = true;
      receive(event);
    }
  }
  if (!complete) throw Error();
}
