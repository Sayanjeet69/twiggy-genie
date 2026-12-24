import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  api,
  ApiError,
  ask,
  watchOrder,
  start,
  type Cart,
  type Order,
  type Profile,
} from "./api.js";
import { credentialLike, type PickCard, type Limits } from "../shared/genie.js";
import { Checkout, useCheckout, affirmative } from "./Checkout.js";
import { Account } from "./Account.js";
import { Bowl } from "./Art.js";

type Turn = {
  message: string;
  answer: string;
  tools: string[];
  picks?: PickCard[];
  question: string;
};
const ideas = [
  "Veg dosa in Bengaluru",
  "Jain lunch in Mumbai",
  "Spicy food under ₹300 in Delhi",
];
function App() {
  const [cart, setCart] = useState<Cart>();
  const [restaurant, setRestaurant] = useState("");
  const [order, setOrder] = useState<Order>();
  const [history, setHistory] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [stream, setStream] = useState<AbortController>();
  const [limits, setLimits] = useState<Limits>({});
  const [profile, setProfile] = useState<Profile>();
  const dialog = useRef<HTMLDialogElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const generation = revision;
  function run(work: () => Promise<void>) {
    if (running.current || generation !== revision) return;
    running.current = true;
    // Discard any draft consent before a new review or stage can appear.
    if (affirmative(text)) setText("");
    setBusy(true);
    setError("");
    work()
      .catch((e) => {
        if (
          e instanceof ApiError &&
          e.status === 401 &&
          !e.loginFailure &&
          cart
        ) {
          switchUser(false);
          return;
        }
        setError(
          e instanceof ApiError
            ? e.message
            : e instanceof Error && e.name === "AbortError"
              ? "Stopped. Check the cart before retrying."
              : "Connection interrupted. Refresh the cart before retrying.",
        );
      })
      .finally(() => {
        running.current = false;
        setBusy(false);
      });
  }
  function init() {
    run(async () => {
      setProfile(await start());
      await refresh();
    });
  }
  useEffect(init, []);
  const live =
    order && !["DELIVERED", "CANCELLED"].includes(order.status)
      ? order.id
      : undefined;
  useEffect(() => {
    if (!live) return;
    const stop = new AbortController();
    void watchOrder(live, stop.signal, (status) =>
      setOrder((o) =>
        o?.id === live && !["DELIVERED", "CANCELLED"].includes(o.status)
          ? { ...o, status }
          : o,
      ),
    ).catch((e) => {
      if (stop.signal.aborted) return;
      if (e instanceof ApiError && e.status === 401) switchUser(false);
      else setError("Live updates paused. Use Track order to refresh.");
    });
    return () => stop.abort();
  }, [live]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [history]);
  async function refresh() {
    const data = await api<Cart>("cart");
    setCart(data);
    setRestaurant(data.restaurantId ?? "");
    if (data.restaurantId) {
      const info = await api<{ restaurant: { name: string; city: string } }>(
        "restaurants/" + data.restaurantId + "/menu?limit=1",
      );
      setRestaurant(info.restaurant.name + " · " + info.restaurant.city);
    }
  }
  const checkout = useCheckout(
    cart,
    limits,
    setOrder,
    refresh,
    () => generation === revision,
  );
  function send(message: string, typed = false) {
    if (
      !cart ||
      busy ||
      running.current ||
      generation !== revision ||
      !message.trim()
    )
      return;
    if (credentialLike.test(message)) {
      setError("Remove credentials or long identifiers before sending.");
      return;
    }
    const item: Turn = { message, answer: "", tools: [], question: "" };
    const earlier = history.slice(-9);
    function render() {
      setHistory([...earlier, { ...item }]);
    }
    render();
    setText("");
    if (typed && affirmative(message)) {
      run(async () => {
        try {
          item.answer = await checkout.advance(true);
        } catch (e) {
          item.answer = "Check your order and review status before continuing.";
          throw e;
        } finally {
          render();
        }
      });
      return;
    }
    if (checkout.retry) {
      item.answer =
        "Check order history or use Retry same placement before continuing.";
      render();
      return;
    }
    checkout.clear();
    if (
      /^(?:no|not yet|don't place it(?: yet)?|do not place it(?: yet)?|yes twice|i didn't say yes|what happens if i say yes|the restaurant says yes|yes to removing (?:the )?[a-z]+|["'“‘]yes["'”’])[.!?]?$/i.test(
        message.trim(),
      )
    ) {
      item.answer = "No order placed. Say “Order this” for a new review.";
      render();
      return;
    }
    const contextual =
      order &&
      /^(?:where is my order|track (?:it|my order)|cancel that order)[?.!]?$/i.test(
        message.trim(),
      )
        ? (/^cancel/i.test(message.trim()) ? "cancel order " : "track ") +
          order.id
        : message;
    const stop = new AbortController();
    setStream(stop);
    run(async () => {
      let tracked = "";
      let quote: { reference: string; version: number } | undefined,
        policy = limits;
      try {
        await ask(
          contextual,
          AbortSignal.any([stop.signal, AbortSignal.timeout(55000)]),
          (event) => {
            if (event.type === "tool") {
              item.tools = [
                ...item.tools,
                event.name.replaceAll("_", " ") + (event.ok ? " ✓" : " failed"),
              ];
            }
            if (event.type === "answer") {
              item.answer = event.text;
              item.picks = event.picks;
              setLimits(event.limits);
              policy = event.limits;
              quote = event.quote;
              tracked = event.orderId ?? "";
            }
            if (event.type === "delta") item.question += event.text;
            if (event.type === "done" && !item.question.endsWith("?"))
              item.question = "";
            if (event.type === "error") {
              quote = undefined;
              item.answer += " " + event.text;
            }
            render();
          },
        );
        if (quote && generation === revision && !stop.signal.aborted) {
          item.answer = await checkout.advance(true, quote, policy);
          render();
        }
      } catch (e) {
        item.answer ||= "Reply unavailable.";
        render();
        throw e;
      } finally {
        setStream(undefined);
        // Even a clarification can change safety constraints and invalidate checkout.
        await refresh();
        if (tracked) setOrder(await api<Order>("orders/" + tracked));
        input.current?.focus();
      }
    });
  }
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  return (
    <>
      <header>
        <div className="bar">
          <div className="brand">
            <span aria-hidden="true">✦</span> Twiggy <em>Genie</em>
          </div>
          <button
            className="location"
            disabled={busy || !cart}
            onClick={() =>
              run(async () => {
                setProfile(await api<Profile>("auth/me"));
                dialog.current?.showModal();
              })
            }
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M20 10q0 5-8 12-8-7-8-12a8 8 0 0 1 16 0" />
              <circle cx="12" cy="10" r="3" />
            </svg>
            {profile?.displayName ||
              (profile?.email ? "My account" : "Sign in / Profile")}{" "}
            {profile?.preferences.city} ⌄
          </button>
          <a className="mobile" href="#cart">
            Cart ({count})
          </a>
        </div>
      </header>
      <main>
        <section className="chat" aria-label="Genie assistant">
          {!history.length ? (
            <div className="intro">
              <Bowl />
              <small>
                {profile?.email ??
                  "Guest session. Register to keep your profile."}
              </small>
              <h1>
                What are you <em>craving?</em>
              </h1>
              <p>
                Tell me your city, tastes and budget.
                <br />
                I’ll find dishes that fit.
              </p>
              <div className="ideas">
                {ideas.map((i) => (
                  <button
                    disabled={busy || !cart}
                    key={i}
                    onClick={() => send(i)}
                  >
                    {i}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="messages" role="log" aria-label="Conversation">
              {history.map((t, i) => (
                <article key={i}>
                  <p className="mine">{t.message}</p>
                  <div className="eyebrow">✦ Genie</div>
                  {t.tools.length > 0 && (
                    <small className="tools">{t.tools.join(" · ")}</small>
                  )}
                  <p>{t.answer || (busy ? "Checking…" : "")}</p>
                  {t.picks?.map((p) => (
                    <div className="pick" key={p.id}>
                      <div className="split">
                        <strong>{p.name}</strong>
                        <b>₹{p.total}</b>
                      </div>
                      <small>
                        {p.restaurant.name} · {p.id} · ₹{p.price} each
                      </small>
                      <div className="split">
                        <div>
                          <p>{p.explanation.join(" · ")}</p>
                          <small>
                            Allergens ·{" "}
                            {p.allergens.join(", ") || "None listed"}
                          </small>
                        </div>
                        {i === history.length - 1 && (
                          <button
                            disabled={busy}
                            onClick={() =>
                              send("Add " + p.quantity + " " + p.id)
                            }
                          >
                            + Add {p.quantity}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  <p>{t.question}</p>
                </article>
              ))}
              <div ref={bottom} />
            </div>
          )}
          {order && (
            <small role="status">
              Order {order.id} · {order.status.replaceAll("_", " ")}
            </small>
          )}
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              send(text, true);
            }}
          >
            <input
              ref={input}
              disabled={busy}
              onKeyDown={(e) => {
                if (e.key === "Enter" && e.repeat) e.preventDefault();
              }}
              value={text}
              onInput={(e) => setText(e.currentTarget.value)}
              placeholder="Ask Genie for a dish or update your cart…"
              maxLength={600}
              aria-label="Message Genie"
              autoComplete="off"
            />
            {stream ? (
              <button type="button" key="stop" onClick={() => stream.abort()}>
                Stop
              </button>
            ) : (
              <button
                key="send"
                disabled={busy || !cart || !text.trim()}
                aria-label="Send message"
              >
                ↑
              </button>
            )}
          </form>
          <small className="note">
            {!cart && busy
              ? "Starting a private session…"
              : "Verify allergens with the restaurant."}
          </small>
        </section>
        {cart ? (
          <Checkout
            cart={cart}
            restaurant={restaurant}
            order={order}
            saveOrder={setOrder}
            refresh={refresh}
            run={run}
            busy={busy}
            controller={checkout}
          />
        ) : (
          !busy && (
            <button className="primary" onClick={init}>
              Retry connection
            </button>
          )
        )}
      </main>
      {error && (
        <div role="alert">
          {error}
          <button onClick={() => setError("")} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
      <dialog ref={dialog} aria-label="Account and delivery">
        <button className="link" onClick={() => dialog.current?.close()}>
          Close
        </button>
        {error && <p role="alert">{error}</p>}
        {profile && cart && (
          <Account
            key={profile.version}
            profile={profile}
            busy={busy}
            run={run}
            switched={() => switchUser(true)}
            updated={async () => {
              setProfile(await api<Profile>("auth/me"));
              setLimits({});
              await refresh();
            }}
            showOrder={(o) => {
              setOrder(o);
              dialog.current?.close();
            }}
          />
        )}
      </dialog>
    </>
  );
}
export const root = createRoot(document.getElementById("root")!);
let revision = 0;
const channel = window.BroadcastChannel
  ? new window.BroadcastChannel("twiggy-identity")
  : undefined;
function switchUser(notify: boolean) {
  if (notify) channel?.postMessage("changed");
  root.render(<App key={++revision} />);
}
if (channel) channel.onmessage = () => switchUser(false);
window.addEventListener("pageshow", (e) => {
  if (e.persisted) switchUser(false);
});
root.render(<App key={revision} />);
