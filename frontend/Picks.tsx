import { useState } from "react";
import {
  allergyNotice,
  type Change,
  type ListRef,
  type PickCard,
} from "../shared/genie.js";
import type { Cart } from "./api.js";
import { Icon } from "./Art.js";

// Dish cards of one reply. Quantities always come from the live cart.
export function Picks({
  picks,
  live,
  current,
  list,
  cart,
  busy,
  locked,
  add,
  change,
  ask,
}: {
  picks: PickCard[];
  /** These cards belong to the list Genie is using now. */
  live: boolean;
  /** This is the latest reply with cards, so it carries the list buttons. */
  current: boolean;
  list?: ListRef;
  cart: Cart;
  busy: boolean;
  /** No cart change is possible, but looking around is. */
  locked: boolean;
  add: (pick: PickCard) => void;
  change: (dishId: string, quantity: number) => void;
  ask: (message: string) => void;
}) {
  const fresh = live && list?.version === cart.version;
  return (
    <>
      <small className="allergy-note">
        <Icon name="warning" />
        {allergyNotice}
      </small>
      <div className="recommendations">
        {picks.map((p) => {
          const count = cart.items.find((i) => i.dishId === p.id)?.quantity;
          return (
            <div className="pick" key={p.id}>
              <div className="dish">
                <h3>{p.name}</h3>
                <small>
                  {p.restaurant.name} · {p.id} · ₹{p.price} each
                </small>
                <p>{p.explanation.join(" · ")}</p>
                <small className="allergens">
                  Allergens · {p.allergens.join(", ") || "None listed"}
                </small>
              </div>
              <div className="price">
                <b>₹{p.total}</b>
                {live &&
                  (count ? (
                    <div className="step">
                      <button
                        disabled={locked || !fresh}
                        aria-label={
                          (count === 1 ? "Remove " : "Decrease ") + p.name
                        }
                        onClick={() => change(p.id, count - 1)}
                      >
                        −
                      </button>
                      <span role="status">{count}</span>
                      <button
                        disabled={locked || !fresh || count >= 100}
                        aria-label={"Increase " + p.name}
                        onClick={() => change(p.id, count + 1)}
                      >
                        +
                      </button>
                    </div>
                  ) : (
                    <button
                      className="add-pick"
                      aria-label={
                        "+ Add " +
                        p.quantity +
                        " " +
                        p.name +
                        " from " +
                        p.restaurant.name
                      }
                      disabled={locked || !fresh}
                      onClick={() => add(p)}
                    >
                      + Add {p.quantity}
                    </button>
                  ))}
              </div>
            </div>
          );
        })}
      </div>
      {current && live && fresh && (
        <button
          className="pill"
          disabled={busy}
          onClick={() => ask("show more")}
        >
          Show more
        </button>
      )}
      {current && !fresh && (
        <p className="hint">
          This list is out of date because your cart or preferences changed.{" "}
          <button
            className="link"
            disabled={busy}
            onClick={() => ask("show the list again")}
          >
            Show the list again
          </button>
        </p>
      )}
    </>
  );
}
export function SwitchPrompt({
  change,
  busy,
  decide,
}: {
  change: Change;
  busy: boolean;
  decide: (yes: boolean) => void;
}) {
  return (
    <div className="hint" role="group" aria-label="Switch restaurant">
      <strong>
        <Icon name="info" /> Switch restaurant?
      </strong>
      <p>
        Your cart is from {change.from}. Adding {change.quantity} ×{" "}
        {change.name} from {change.to} replaces everything in it.
      </p>
      <div className="ideas">
        <button disabled={busy} onClick={() => decide(true)}>
          Yes, switch to {change.to}
        </button>
        <button disabled={busy} onClick={() => decide(false)}>
          Keep my cart
        </button>
      </div>
    </div>
  );
}
/** A misheard word. Yes sends the request again with the word that was meant. */
export function GuessPrompt({
  meant,
  busy,
  answer,
}: {
  meant: string;
  busy: boolean;
  answer: (yes: boolean) => void;
}) {
  return (
    <div className="hint" role="group" aria-label="Misheard word">
      <strong>
        <Icon name="info" /> Did you mean {meant}?
      </strong>
      <div className="ideas">
        <button disabled={busy} onClick={() => answer(true)}>
          Yes
        </button>
        <button disabled={busy} onClick={() => answer(false)}>
          No
        </button>
      </div>
    </div>
  );
}
/** The only way from the chat to another city. A cart from the old one asks first. */
export function CityPrompt({
  to,
  cartCity,
  busy,
  move,
}: {
  to: string;
  cartCity?: string;
  busy: boolean;
  move: (emptyCart: boolean) => void;
}) {
  const [asking, setAsking] = useState(false);
  const blocked = !!cartCity && cartCity !== to;
  return (
    <div className="hint" role="group" aria-label="Switch city">
      {asking && blocked ? (
        <>
          <p>
            Your cart has food from {cartCity}. It cannot be delivered in {to}.
          </p>
          <div className="ideas">
            <button disabled={busy} onClick={() => move(true)}>
              Empty cart and switch
            </button>
            <button disabled={busy} onClick={() => setAsking(false)}>
              Keep my cart
            </button>
          </div>
        </>
      ) : (
        <div className="ideas">
          <button
            disabled={busy}
            onClick={() => (blocked ? setAsking(true) : move(false))}
          >
            Switch to {to}?
          </button>
        </div>
      )}
    </div>
  );
}
