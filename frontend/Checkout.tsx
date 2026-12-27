import { useState, useEffect, useRef, type ReactNode } from "react";
import { api, ApiError, type Cart, type Order, type Review } from "./api.js";
import { Bag, Icon } from "./Art.js";
import { placedText, type Limits } from "../shared/genie.js";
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
// Assumed city-centre estimates must not look like real delivery times.
export function about(eta: { kind?: string }) {
  return eta.kind === "approximate"
    ? " (approximate, from the city centre)"
    : "";
}
export function extraReason(r: Review) {
  if (!r.overBudget) return "Above ₹2,000";
  return r.total > 2000
    ? "Above ₹2,000 and over your saved budget"
    : "Over your saved budget";
}
export function affirmative(message: string) {
  return /^(?:yes(?:,? (?:place the order|i confirm))?|confirm the order|go ahead|place it|haan,? order confirm karo)[.!]?$/i.test(
    message.trim().replace(/[ \t]+/g, " "),
  );
}
/** What the server checked for this exact review. A tick is only for a passed check. */
export function Checks({ checks }: Pick<Review, "checks">) {
  if (!checks?.length) return null;
  return (
    <ul className="checks" aria-label="Safety checks">
      {checks.map(({ ok, text }) => (
        <li key={text} className={ok ? "passed" : ""}>
          <Icon name={ok ? "check" : "info"} />
          <span>
            {ok && <span className="sr-only">Checked: </span>}
            {text}
          </span>
        </li>
      ))}
    </ul>
  );
}
/** The review card beside it lists prices, allergens, limits and warnings. */
export function reviewText(r: Review) {
  return [
    r.items.map((i) => i.quantity + " × " + i.name).join(", ") +
      " from " +
      r.restaurant.name +
      ".",
    "Total ₹" +
      r.total +
      ", ETA " +
      (r.eta.minutes === null
        ? "unknown"
        : r.eta.minutes + " min" + about(r.eta)) +
      ".",
    r.extraRequired ? "Two separate confirmations required." : "",
    "Allergens and your limits are in the review. Place this order? Reply Yes to confirm.",
  ]
    .filter(Boolean)
    .join(" ");
}
// Only browser input can advance the in-memory REST review. Never pass a proof to chat.
export function useCheckout(
  cart: Cart | undefined,
  limits: Limits,
  saveOrder: (order: Order) => void,
  refresh: () => Promise<void>,
  sameSession: () => boolean,
) {
  const [review, setReview] = useState<Review>();
  const [retry, setRetry] = useState(false);
  const current =
    retry || review?.version === cart?.version ? review : undefined;
  const blocked =
    !retry && (limits.blocked || !!(current && conflicts(current, limits)));
  function clear() {
    setReview(undefined);
    setRetry(false);
  }
  async function advance(
    conversation: boolean,
    quote?: { reference: string; version: number },
    policy = limits,
  ) {
    if (!cart || !sameSession()) return "";
    if (conversation && !quote && (!current || retry || blocked))
      return retry
        ? "Check order history or use Retry same placement."
        : "No active review. Say “Order this” to review your cart.";
    let active = quote ? undefined : current;
    try {
      if (!active) {
        const preview = await api<Review>("checkout/preview", {
          version: quote?.version ?? cart.version,
          maxEta: policy.maxEta,
          reference: quote?.reference,
        });
        if (policy.blocked || conflicts(preview, policy))
          throw new ApiError(409, "Review conflicts with your restrictions.");
        setReview(preview);
        return reviewText(preview);
      }
      const proof = (r: Review) => ({
        version: r.version,
        total: r.total,
        token: r.token,
      });
      if (active.stage !== "READY") {
        active =
          active.stage === "REVIEW"
            ? await api<Review>("checkout/confirm", {
                ...proof(active),
                approve: true,
              })
            : await api<Review>("checkout/confirm-high", {
                ...proof(active),
                approveExtra: true,
              });
        if (!sameSession()) return "";
        setReview(active);
        if (active.stage === "EXTRA")
          return (
            "Your order totals ₹" +
            active.total +
            ". " +
            extraReason(active) +
            ". Please confirm again in a separate message."
          );
        if (!conversation) return "";
      }
      if (active.stage !== "READY")
        throw new ApiError(409, "Please review the cart again.");
      const placed = await api<Order>("orders", proof(active));
      clear();
      saveOrder(placed);
      active = undefined;
      await refresh();
      return placedText(placed);
    } catch (error) {
      if (
        active?.stage === "READY" &&
        (!(error instanceof ApiError) || error.status >= 500)
      ) {
        setRetry(true);
        throw new ApiError(
          503,
          "Placement response unavailable. Retry the same request to recover the order.",
        );
      }
      clear();
      if (error instanceof ApiError && error.status === 409) await refresh();
      throw error;
    }
  }
  return { current, retry, clear, advance, blocked, held: limits.blocked };
}
export function Checkout({
  cart,
  restaurant,
  receipt,
  browse,
  run,
  refresh,
  change,
  controller,
  busy,
  friends,
}: {
  cart: Cart;
  restaurant: string;
  receipt: ReactNode;
  browse: () => void;
  run: (job: () => Promise<void>) => void;
  refresh: () => Promise<void>;
  change: (dishId: string, quantity: number) => void;
  controller: ReturnType<typeof useCheckout>;
  busy: boolean;
  friends: ReactNode;
}) {
  const { current, blocked, retry, clear, advance } = controller;
  const { version } = cart;
  const items = current?.items ?? cart.items;
  const step = current?.stage;
  const total = current?.total ?? cart.subtotal;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [step, cart.version, retry]);
  return (
    <aside ref={panel} tabIndex={-1} id="cart" aria-label="Shopping cart">
      <div className="split">
        <h2>{current ? "Review checkout" : "Your cart"}</h2>
        <button
          className="link"
          disabled={busy || retry}
          onClick={() =>
            run(async () => {
              clear();
              await refresh();
            })
          }
        >
          Refresh
        </button>
      </div>
      {!current && friends}
      {items.length === 0 && !receipt && (
        <div className="empty">
          <Bag />
          <strong>Your bag is empty</strong>
          <p>
            Add a dish from Genie’s picks
            <br />
            to start your order.
          </p>
          <button className="pill" onClick={browse}>
            Browse restaurants
          </button>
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
                      disabled={busy || controller.held || i.quantity === 1}
                      aria-label={"Decrease " + i.name}
                      onClick={() => change(i.dishId, i.quantity - 1)}
                    >
                      −
                    </button>
                    {i.quantity}
                    <button
                      disabled={busy || controller.held || i.quantity >= 100}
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
              <Checks checks={current.checks} />
              <p>
                Deliver to {current.delivery?.line} {current.delivery?.city}{" "}
                {current.delivery?.postalCode}
              </p>
              <strong>
                Simulated ETA ·{" "}
                {current.eta.minutes === null
                  ? "Unknown"
                  : current.eta.minutes + " min" + about(current.eta)}
              </strong>
              <ul>
                {current.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
              {current.extraRequired && (
                <p>{extraReason(current)} · Two confirmations required</p>
              )}
              <strong role="status">
                {step === "REVIEW"
                  ? "Check items and prices"
                  : step === "EXTRA"
                    ? "Confirm the total separately"
                    : "Approved · Ready to place"}
              </strong>
              <small>
                Approval expires at{" "}
                {new Date(current.expiresAt).toLocaleTimeString()}
              </small>
            </div>
          )}
          {!current &&
            cart.warnings?.map((w) => (
              <p key={w} className="hint">
                {w}
              </p>
            ))}
          {!current && (
            <button
              className="link"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Remove every dish from this cart?"))
                  run(async () => {
                    await api("cart", { version }, "DELETE");
                    await refresh();
                  });
              }}
            >
              Clear cart
            </button>
          )}
          <div className="split total">
            <strong>{current ? "Total" : "Subtotal"}</strong>
            <strong>₹{total}</strong>
          </div>
          {retry ? (
            <p className="hint">
              Placement status unknown. Check Orders or retry this same
              placement to recover it.
            </p>
          ) : controller.held ? (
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
            onClick={() =>
              run(async () => {
                await advance(false);
              })
            }
          >
            {!current
              ? "Review checkout"
              : step === "REVIEW"
                ? "Confirm items · ₹" + total
                : step === "EXTRA"
                  ? (total > 2000
                      ? "Confirm above ₹2,000 · ₹"
                      : "Confirm over budget · ₹") + total
                  : retry
                    ? "Retry same placement"
                    : "Place order · ₹" + total}
          </button>
          {current && !retry && (
            <button
              className="link back"
              disabled={busy}
              onClick={() => clear()}
            >
              Back to cart
            </button>
          )}
        </>
      )}
      {receipt}
      <footer>Simulated orders · No payment taken</footer>
    </aside>
  );
}
