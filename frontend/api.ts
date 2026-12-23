import type { ChatEvent } from "../shared/genie.js";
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
};
export type Review = {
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
  extraRequired: boolean;
  eta: { minutes: number | null };
  maxEta: number | null;
};
export type Order = {
  id: string;
  total: number;
  status: string;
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
  ) {
    super(message);
  }
}
let session: string | undefined;
async function send(
  path: string,
  body?: object,
  method = body ? "POST" : "GET",
  signal?: AbortSignal,
) {
  const res = await fetch("/api/" + path, {
    method,
    signal: signal ?? AbortSignal.timeout(50000),
    redirect: "error",
    cache: "no-store",
    headers: {
      ...(body && { "Content-Type": "application/json" }),
      ...(session && { Authorization: "Bearer " + session }),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const info = await res.json().catch(() => ({}));
    throw new ApiError(
      res.status,
      info.error ?? "Request failed. Please retry.",
    );
  }
  return res;
}
export async function api<T>(
  path: string,
  body?: object,
  method?: string,
): Promise<T> {
  return (await send(path, body, method)).json();
}
export async function start() {
  if (!session) session = (await api<{ token: string }>("sessions", {})).token;
  return api<Cart>("cart");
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
