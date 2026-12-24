import { useState } from "react";
import { api, ApiError, type Cart, type Order, type Review } from "./api.js";
import { Bag } from "./Art.js";
import type { Limits } from "../shared/genie.js";
import { dietMatches } from "../shared/diet.js";

// Additional UI guard for chat-only preferences. Persistent policy and prices
// are still checked inside each server-side checkout transaction.
export function conflicts(review: Review, limits: Limits) {
  return (
    review.total > (limits.maxTotal ?? Infinity) ||
    (limits.city !== undefined && review.restaurant.city !== limits.city) ||
    (limits.maxEta !== undefined && review.maxEta !== limits.maxEta) ||
    review.items.some(
      (i) =>
        i.unitPrice > (limits.maxPrice ?? Infinity) ||
        !dietMatches(i, limits.diet) ||
        i.allergens.some((a) => limits.excludeAllergens?.includes(a)),
    )
  );
}
export function Checkout({
  cart,
  restaurant,
  order,
  saveOrder,
  run,
  refresh,
  limits,
  busy,
}: {
  cart: Cart;
  restaurant: string;
  order?: Order;
  saveOrder: (order: Order) => void;
  run: (job: () => Promise<void>) => void;
  refresh: () => Promise<void>;
  limits: Limits;
  busy: boolean;
}) {
  const [review, setReview] = useState<Review>();
  const [retry, setRetry] = useState(false);
  const current = review?.version === cart.version ? review : undefined;
  const blocked =
    limits.blocked || (!!current && !retry && conflicts(current, limits));
  const { version } = cart;
  const items = current?.items ?? cart.items;
  const step = current?.stage;
  const total = current?.total ?? cart.subtotal;
  function change(id: string, quantity: number) {
    run(async () => {
      await api(
        "cart/items/" + id,
        { version, ...(quantity ? { quantity } : {}) },
        quantity ? "PUT" : "DELETE",
      );
      await refresh();
    });
  }
  function checkout() {
    if (blocked) return;
    run(async () => {
      try {
        if (!current) {
          setReview(
            await api<Review>("checkout/preview", {
              version,
              maxEta: limits.maxEta,
            }),
          );
          return;
        }
        const proof = { version, total, token: current.token };
        if (step === "REVIEW")
          setReview(
            await api<Review>("checkout/confirm", { ...proof, approve: true }),
          );
        else if (step === "EXTRA")
          setReview(
            await api<Review>("checkout/confirm-high", {
              ...proof,
              approveAbove2000: true,
            }),
          );
        else if (step === "READY") {
          const placed = await api<Order>("orders", proof);
          saveOrder(placed);
          setReview(undefined);
          setRetry(false);
          await refresh();
        }
      } catch (error) {
        if (
          step === "READY" &&
          (!(error instanceof ApiError) || error.status >= 500)
        ) {
          setRetry(true);
          throw new ApiError(
            503,
            "Placement response unavailable. Retry the same request to recover the order.",
          );
        }
        setReview(undefined);
        setRetry(false);
        if (error instanceof ApiError && error.status === 409) await refresh();
        throw error;
      }
    });
  }
  return (
    <aside id="cart" aria-label="Shopping cart">
      <div className="split">
        <h2>{current ? "Review checkout" : "Your cart"}</h2>
        <button
          className="link"
          disabled={busy || retry}
          onClick={() =>
            run(async () => {
              setReview(undefined);
              await refresh();
            })
          }
        >
          Refresh
        </button>
      </div>
      {items.length === 0 && !order && (
        <div className="empty">
          <Bag />
          <strong>Your bag is empty</strong>
          <p>
            Add a dish from Genie’s picks
            <br />
            to start your order.
          </p>
        </div>
      )}
      {items.length > 0 && (
        <>
          <h3>
            {current
              ? current.restaurant.name + " · " + current.restaurant.city
              : restaurant}
          </h3>
          {items.map((i) => (
            <div key={i.dishId} className="line">
              <div className="split">
                <strong>{i.name}</strong>
                <strong>₹{i.quantity * i.unitPrice}</strong>
              </div>
              <small>
                {i.dishId} · {i.quantity} × ₹{i.unitPrice} {i.veg_type}
              </small>
              {i.allergens && (
                <small>
                  Listed allergens · {i.allergens.join(", ") || "None listed"}
                </small>
              )}
              {!current && (
                <div className="split">
                  <div className="step">
                    <button
                      disabled={busy || limits.blocked || i.quantity === 1}
                      aria-label={"Decrease " + i.name}
                      onClick={() => change(i.dishId, i.quantity - 1)}
                    >
                      −
                    </button>
                    {i.quantity}
                    <button
                      disabled={busy || limits.blocked || i.quantity >= 100}
                      aria-label={"Increase " + i.name}
                      onClick={() => change(i.dishId, i.quantity + 1)}
                    >
                      +
                    </button>
                  </div>
                  <button
                    className="link"
                    disabled={busy}
                    onClick={() => change(i.dishId, 0)}
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
          ))}
          {current && (
            <div className="review">
              <p>
                Deliver to {current.delivery?.line} {current.delivery?.city}{" "}
                {current.delivery?.postalCode}
              </p>
              <strong>
                Simulated ETA ·{" "}
                {current.eta.minutes === null
                  ? "Unknown"
                  : current.eta.minutes + " min"}
              </strong>
              <ul>
                {current.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
              {current.extraRequired && (
                <p>Above ₹2,000 · Two confirmations required</p>
              )}
              <strong role="status">
                {step === "REVIEW"
                  ? "Check items and prices"
                  : step === "EXTRA"
                    ? "Confirm the high total separately"
                    : "Approved · Ready to place"}
              </strong>
              <small>
                Approval expires at{" "}
                {new Date(current.expiresAt).toLocaleTimeString()}
              </small>
            </div>
          )}
          <div className="split total">
            <strong>{current ? "Total" : "Subtotal"}</strong>
            <strong>₹{total}</strong>
          </div>
          {limits.blocked ? (
            <p role="status">
              Checkout paused. Resolve the restriction in chat before
              continuing.
            </p>
          ) : (
            blocked && (
              <p role="status">
                Review conflicts with your chat filters. Check diet, allergens,
                prices and location, then edit the cart or refresh.
              </p>
            )
          )}
          <button
            key={step ?? "start"}
            className="primary"
            disabled={busy || blocked}
            onClick={checkout}
          >
            {!current
              ? "Review checkout"
              : step === "REVIEW"
                ? "Confirm items · ₹" + total
                : step === "EXTRA"
                  ? "Confirm above ₹2,000 · ₹" + total
                  : retry
                    ? "Retry same placement"
                    : "Place order · ₹" + total}
          </button>
          {current && !retry && (
            <button
              className="link back"
              disabled={busy}
              onClick={() => setReview(undefined)}
            >
              Back to cart
            </button>
          )}
        </>
      )}
      {order && (
        <section className="receipt" aria-live="polite">
          <span className="eyebrow">Latest order · ₹{order.total}</span>
          <h3>{order.status.replaceAll("_", " ")}</h3>
          <small>Order ID · {order.id}</small>
          {order.items.map((i) => (
            <p key={i.dishId}>
              {i.quantity} × {i.name}
            </p>
          ))}
          <div className="split">
            <button
              className="link"
              disabled={busy}
              onClick={() =>
                run(async () =>
                  saveOrder(await api<Order>("orders/" + order.id)),
                )
              }
            >
              Track order
            </button>
            {order.status === "PLACED" && (
              <button
                disabled={busy}
                className="link"
                onClick={() =>
                  run(async () =>
                    saveOrder(
                      await api<Order>("orders/" + order.id + "/cancel", {}),
                    ),
                  )
                }
              >
                Cancel order
              </button>
            )}
          </div>
        </section>
      )}
      <footer>Simulated orders · No payment taken</footer>
    </aside>
  );
}
