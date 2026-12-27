import type { ReactNode } from "react";
import { Bag } from "./Art.js";
import type { Order } from "./api.js";

export function terminal(order: Order) {
  return order.status === "CANCELLED" || order.status === "DELIVERED";
}
function time(order: Order) {
  return (
    new Date(order.placedAt).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }) + " IST"
  );
}
const stages = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];
export function Receipt({
  order,
  busy,
  paused,
  update,
}: {
  order: Order;
  busy: boolean;
  paused: boolean;
  update: (cancel: boolean) => void;
}) {
  const step = stages.indexOf(order.status);
  return (
    <section className="receipt" aria-label="Order details">
      <div className="split">
        <span className="eyebrow">Simulated order</span>
        <strong>₹{order.total}</strong>
      </div>
      <h3 role="status">{order.status.replaceAll("_", " ")}</h3>
      {step >= 0 && (
        <div className="progress" aria-hidden="true">
          {stages.map((s, i) => (
            <span key={s} className={i <= step ? "reached" : ""} />
          ))}
        </div>
      )}
      <small>
        {time(order)} · {order.restaurantId}
      </small>
      <small>Order ID · {order.id}</small>
      {order.items.map((i) => (
        <p key={i.dishId} className="split">
          <span>
            {i.quantity} × {i.name}
          </span>
          <b>₹{i.quantity * i.unitPrice}</b>
        </p>
      ))}
      {order.delivery && (
        <small>
          Delivery ·{" "}
          {[order.delivery.line, order.delivery.city, order.delivery.postalCode]
            .filter(Boolean)
            .join(", ")}
        </small>
      )}
      <small>
        ETA at checkout ·{" "}
        {order.etaMinutes == null
          ? "Unknown"
          : order.etaMinutes +
            " min (simulated" +
            (order.delivery && order.delivery.lat == null
              ? ", from the city centre)"
              : ")")}
      </small>
      {!terminal(order) && (
        <>
          <small className={paused ? "closed" : "open"}>
            {paused
              ? "Live updates paused. Use Track order to refresh."
              : "Live updates enabled"}
          </small>
          <div className="split">
            <button
              className="link"
              disabled={busy}
              onClick={() => update(false)}
            >
              Track order
            </button>
            {order.status === "PLACED" && (
              <button
                disabled={busy}
                className="link"
                onClick={() => update(true)}
              >
                Cancel order
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
export function Orders({
  recent,
  selected,
  details,
  busy,
  refresh,
  select,
}: {
  recent?: Order[];
  selected?: Order;
  details: ReactNode;
  busy: boolean;
  refresh: () => void;
  select: (o: Order) => void;
}) {
  return (
    <section className="panel orders" aria-label="Recent orders">
      <div className="split">
        <h1>Orders</h1>
        <button className="pill" disabled={busy} onClick={refresh}>
          Refresh history
        </button>
      </div>
      <p>Up to 50 recent simulated orders. No payments or real deliveries.</p>
      {!recent && (
        <p role="status">
          {busy ? "Loading orders…" : "History unavailable. Try refreshing."}
        </p>
      )}
      {recent?.length === 0 && (
        <div className="empty">
          <Bag />
          No orders yet. Your first order will appear here.
        </div>
      )}
      {recent?.map((o) => (
        <article key={o.id}>
          <button
            className="split summary"
            aria-expanded={selected?.id === o.id}
            disabled={busy}
            onClick={() => select(o)}
          >
            <span>
              <small>{time(o)}</small>
              {o.items.map((i) => i.name).join(", ")}
            </span>
            <span>
              ₹{o.total}
              <small>{o.status.replaceAll("_", " ")}</small>
            </span>
          </button>
          {selected?.id === o.id && details}
        </article>
      ))}
    </section>
  );
}
