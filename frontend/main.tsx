import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  api,
  ApiError,
  ask,
  start,
  type Cart,
  type Order,
  type Preferences,
} from "./api.js";
import { credentialLike, type PickCard, type Limits } from "../shared/genie.js";
import { Checkout } from "./Checkout.js";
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
  const [city, setCity] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    work()
      .catch((e) =>
        setError(
          e instanceof ApiError
            ? e.message
            : e instanceof Error && e.name === "AbortError"
              ? "Stopped. Check the cart before retrying."
              : "Connection interrupted. Refresh the cart before retrying.",
        ),
      )
      .finally(() => setBusy(false));
  }
  function init() {
    run(async () => setCart(await start()));
  }
  useEffect(init, []);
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
  function send(message: string) {
    if (!cart || busy || !message.trim()) return;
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
    const stop = new AbortController();
    setStream(stop);
    run(async () => {
      let tracked = "";
      try {
        await ask(
          message,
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
              tracked = event.orderId ?? "";
            }
            if (event.type === "delta") item.question += event.text;
            if (event.type === "done" && !item.question.endsWith("?"))
              item.question = "";
            if (event.type === "error") {
              item.answer += " " + event.text;
            }
            render();
          },
        );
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
            onClick={() => dialog.current?.showModal()}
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
            {city || "Location"} ⌄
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
                New demo identity. Restate allergies and restrictions after
                reloading.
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
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
          >
            <input
              ref={input}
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
              : "Reloading starts a new session. Verify allergens with the restaurant."}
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
            limits={limits}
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
      <dialog ref={dialog} aria-label="Delivery location">
        <h2>Delivery location</h2>
        <p>
          Optional coordinates let Genie estimate delivery time. Use a point
          within your city.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            dialog.current?.close();
            run(async () => {
              const { preferences, version } = await api<{
                preferences: Preferences;
                version: number;
              }>("preferences");
              const selected = String(fields.get("city"));
              const location = {
                city: selected || null,
                lat: fields.get("lat") ? Number(fields.get("lat")) : null,
                lng: fields.get("lng") ? Number(fields.get("lng")) : null,
              };
              await api(
                "preferences",
                { version, preferences: { ...preferences, ...location } },
                "PUT",
              );
              setCity(selected);
              await refresh();
            });
          }}
        >
          <label>
            City
            <select name="city" required defaultValue="">
              <option value="" disabled>
                Select a city
              </option>
              {[
                "Bengaluru",
                "Chennai",
                "Delhi",
                "Hyderabad",
                "Mumbai",
                "Pune",
              ].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Latitude
            <input
              name="lat"
              type="number"
              step="any"
              min="-90"
              max="90"
              placeholder="12.971"
            />
          </label>
          <label>
            Longitude
            <input
              name="lng"
              type="number"
              step="any"
              min="-180"
              max="180"
              placeholder="77.588"
            />
          </label>
          <button className="primary">Save location</button>
          <button
            type="button"
            className="back link"
            onClick={() => dialog.current?.close()}
          >
            Close
          </button>
        </form>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
