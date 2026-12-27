import {
  hindiSpeech,
  partly,
  requestHindi,
  understood,
  type Partly,
} from "./Hindi.js";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
  type ActiveLimits,
} from "./api.js";
import {
  avoidQuestion,
  credentialLike,
  guessOf,
  nameOf,
  scriptNotice,
  unsupportedScript,
  unverified,
  type Change,
  type Guess,
  type ListRef,
  type PickCard,
  type SavedChat,
  type WeatherNote,
} from "../shared/genie.js";
import { Checkout, useCheckout, affirmative } from "./Checkout.js";
import { Friends, GroupPane } from "./Group.js";
import { invited, useGroup } from "./useGroup.js";
import { Account } from "./Account.js";
import { Discover } from "./Discover.js";
import { Receipt, Orders, terminal } from "./Orders.js";
import {
  chatLimits,
  NewChat,
  RestrictionPrompt,
  Restrictions,
  type Limit,
  type RestrictionAnswer,
} from "./Limits.js";
import {
  CityPrompt,
  DoubtPrompt,
  GuessPrompt,
  Picks,
  SwitchPrompt,
} from "./Picks.js";
import { Weather, weatherIdea } from "./Weather.js";
import { longest, Microphone, useVoice, VoiceBar } from "./Voice.js";
import { Icon, Mark } from "./Art.js";
import { ThemeSwitch } from "./ThemeSwitch.js";
import { Welcome, welcome, type Hello } from "./Welcome.js";
import { Cloche } from "./Cloche.js";

type Turn = {
  id: number;
  message: string;
  answer: string;
  tools: string[];
  picks?: PickCard[];
  list?: string;
  question: string;
  weather?: WeatherNote;
  spoken?: string;
  failed?: boolean;
  /** Answered without the AI, which is over its limit or down. */
  simple?: boolean;
};
const ideas = [
  "Veg dosa in Bengaluru",
  "Jain lunch in Mumbai",
  "Spicy food under ₹300 in Delhi",
];
const pages = ["Genie", "Discover", "Orders", "Cart"] as const;
const expiredNotice =
  "Session changed or expired. Check your profile before ordering.";
const notUnderstood = "Genie did not understand the whole message.";
/** Hindi words that English dictation still gets right. */
const hinglish =
  /\b(?:kuch|khila\w*|khana|bhai|bhaiya|yaar|jisme|mujhe|chahiye|dikhao|nahi|nahin|accha|teekha)\b/i;
const aloud = (text: string, picks: PickCard[] = []) =>
  [
    text,
    ...picks.map(
      (p) =>
        p.name +
        ", " +
        p.total +
        " rupees. Listed allergens: " +
        (p.allergens.join(", ") || "none"),
    ),
  ].join(". ");
type Page = (typeof pages)[number];
const icon = {
  Genie: "genie",
  Discover: "discover",
  Orders: "orders",
  Cart: "cart",
} as const;
function App({ sessionExpired = false }: { sessionExpired?: boolean }) {
  const [cart, setCart] = useState<Cart>();
  const [restaurant, setRestaurant] = useState("");
  const [order, setOrder] = useState<Order>();
  const [history, setHistory] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [stream, setStream] = useState<AbortController>();
  const [profile, setProfile] = useState<Profile>();
  const [limits, setLimits] = useState<ActiveLimits>({});
  const [view, setView] = useState<Page>(invited() ? "Cart" : "Genie");
  // An invitation opens its group directly.
  const [greeting, setGreeting] = useState(() => !invited() && welcome.due());
  const [orders, setOrders] = useState<Order[]>();
  const [trackingPaused, setTrackingPaused] = useState(false);
  const [trackingRevision, setTrackingRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const [dictated, setDictated] = useState(false);
  const voice = useVoice((t) => {
    setText(t);
    setDictated(!!t);
  });
  const [list, setList] = useState<ListRef>();
  const [asked, setAsked] = useState<Change>();
  // A city that the last message named, and that message, to run it there.
  const [offer, setOffer] = useState<{ to: string; message: string }>();
  const again = useRef<{ message: string; shown?: string }>(undefined);
  const [guess, setGuess] = useState<Guess>();
  // A Hindi draft with words that nobody knows. It ends when the draft changes.
  const [doubt, setDoubt] = useState<{ text: string; part: Partly }>();
  // A message whose rest waits until its ingredient question is answered.
  const rest = useRef("");
  const [weather, setWeather] = useState<WeatherNote>();
  // The question is about this exact cart. After any change it no longer applies.
  const change = asked?.version === cart?.version ? asked : undefined;
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const openCity = useRef(false);
  const returnToInput = useRef(false);
  const thread = useRef<HTMLDivElement>(null);
  const voicePanel = useRef<HTMLDivElement>(null);
  const sequence = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const generation = revision;
  const same = () => generation === revision;
  const checkout = useCheckout(cart, limits, saveOrder, refresh, same);
  const group = useGroup(
    !!profile?.email,
    run,
    busy,
    async (placed) => {
      saveOrder(placed);
      await refresh();
    },
    () => setView("Cart"),
  );
  const live = order && !terminal(order) ? order.id : undefined;
  function expired() {
    if (same()) switchUser(false, true);
  }
  function run(work: () => Promise<void>) {
    if (running.current || !same()) return;
    running.current = true;
    // A cart button must not end a recording. Only playback stops here.
    voice.silence();
    // Discard any draft consent before a new review or stage can appear.
    if (affirmative(text)) {
      setText("");
      setDictated(false);
    }
    setBusy(true);
    setError("");
    setNotice("");
    work()
      .catch(async (e) => {
        if (
          e instanceof ApiError &&
          e.status === 401 &&
          !e.loginFailure &&
          cart
        ) {
          expired();
          return;
        }
        if (
          e instanceof ApiError &&
          e.status === 409 &&
          cart &&
          !checkout.retry
        ) {
          checkout.clear();
          try {
            await refresh();
          } catch (reason) {
            if (reason instanceof ApiError && reason.status === 401) {
              expired();
              return;
            }
            setError("Your cart changed. Refresh it before continuing.");
            return;
          }
        }
        setError(
          e instanceof ApiError
            ? e.message
            : e instanceof Error && e.name === "AbortError"
              ? "Stopped. Check the cart before retrying."
              : "Connection interrupted. Check the cart and orders before retrying.",
        );
      })
      .finally(() => {
        running.current = false;
        setBusy(false);
      });
  }
  function init() {
    run(async () => {
      const direct = invited();
      const next = await start(() => {
        const due = welcome.begin();
        setGreeting(due && !direct && !sessionExpired);
      });
      if (!same()) return;
      await refresh(next);
      if (sessionExpired) setNotice(expiredNotice);
      await loadChat();
      await loadOrders(true);
    });
  }
  useEffect(init, []);
  useEffect(() => () => stream?.abort(), [stream]);
  // Only an idea for the welcome page. Without a reading it simply is not there.
  const home = profile?.preferences.city;
  useEffect(() => {
    setWeather(undefined);
    if (!home) return;
    const stop = new AbortController();
    api<{ weather: WeatherNote | null }>(
      "weather",
      undefined,
      "GET",
      stop.signal,
    ).then(
      (r) => !stop.signal.aborted && setWeather(r.weather ?? undefined),
      () => {},
    );
    return () => stop.abort();
  }, [home]);
  useEffect(() => {
    if (!live) return;
    const stop = new AbortController();
    setTrackingPaused(false);
    void watchOrder(live, stop.signal, (status) => {
      const update = (o: Order) =>
        o.id === live && !terminal(o) ? { ...o, status } : o;
      setOrder((o) => o && update(o));
      setOrders((rows) => rows?.map(update));
    }).catch((e) => {
      if (stop.signal.aborted) return;
      if (e instanceof ApiError && e.status === 401) expired();
      else setTrackingPaused(true);
    });
    return () => stop.abort();
  }, [live, trackingRevision]);
  // Follow a short stream, but leave tall replies at the first result. Respect
  // readers who have scrolled back, even while tool events are arriving.
  const turnId = history.at(-1)?.id;
  useLayoutEffect(() => {
    const log = thread.current;
    const last = log?.lastElementChild;
    if (!log || !(last instanceof HTMLElement)) return;
    let target = 0;
    let reading = false;
    const align = () => {
      if (reading) return;
      log.scrollTop =
        change || offer || guess ? log.scrollHeight : last.offsetTop;
      target = log.scrollTop;
    };
    const scrolled = () => {
      if (Math.abs(target - log.scrollTop) > 2) reading = true;
    };
    align();
    const observer = new window.ResizeObserver(align);
    observer.observe(log);
    observer.observe(last);
    log.addEventListener("scroll", scrolled);
    return () => {
      observer.disconnect();
      log.removeEventListener("scroll", scrolled);
    };
  }, [turnId, view, change, offer, guess]);
  useLayoutEffect(() => {
    if (voice.recording || dictated || voice.notice)
      voicePanel.current?.scrollIntoView({ block: "nearest" });
  }, [voice.recording, dictated, voice.notice]);
  // These fields are disabled until the corresponding refresh finishes.
  useLayoutEffect(() => {
    if (busy) return;
    if (returnToInput.current && document.activeElement === document.body)
      input.current?.focus({ preventScroll: true });
    returnToInput.current = false;
    if (!openCity.current) return;
    openCity.current = false;
    const prefs = dialog.current?.querySelector("details");
    if (dialog.current?.open && prefs) {
      prefs.open = true;
      const city = prefs.querySelector<HTMLElement>('select[name="city"]');
      (city ?? prefs.querySelector("summary"))?.focus();
    }
  }, [busy]);
  useEffect(() => {
    const resume = () => {
      if (
        document.hidden ||
        !cart ||
        dialog.current?.open ||
        running.current ||
        voice.recording
      )
        return;
      run(async () => {
        if (!checkout.retry) await refresh();
        await loadOrders(true);
        setTrackingRevision((n) => n + 1);
      });
    };
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  });
  /** The conversation from before a refresh. The page works without it. */
  async function loadChat() {
    const saved = await api<SavedChat>("chat/saved").catch(() => undefined);
    if (!saved?.turns?.length || !same()) return;
    setHistory(
      saved.turns.map(({ resume: _, ...t }) => {
        void _;
        return {
          ...t,
          id: ++sequence.current,
          tools: [],
          spoken: aloud(t.answer, t.picks),
        };
      }),
    );
    setList(saved.list);
    const last = saved.turns.at(-1)!;
    if (last.resume) rest.current = last.message;
  }
  async function loadOrders(restore = false) {
    const rows = (await api<{ orders: Order[] }>("orders")).orders;
    setOrders(rows);
    const prior = rows.find((o) => o.id === order?.id);
    const active = rows.find((o) => !terminal(o));
    setOrder(
      restore && (!prior || terminal(prior))
        ? (active ?? prior)
        : (prior ?? active ?? rows[0]),
    );
  }
  function saveOrder(o: Order) {
    setOrder(o);
    setOrders((rows) =>
      [o, ...(rows ?? []).filter((r) => r.id !== o.id)].slice(0, 50),
    );
    setTrackingPaused(false);
  }
  function updateOrder(cancel: boolean) {
    if (!order) return;
    run(async () => {
      const path = "orders/" + order.id;
      try {
        const next = await api<Order>(
          path + (cancel ? "/cancel" : ""),
          cancel ? {} : undefined,
        );
        const merged = { ...order, ...next };
        setOrder(merged);
        setOrders((rows) => rows?.map((o) => (o.id === order.id ? merged : o)));
        setTrackingRevision((n) => n + 1);
      } catch (e) {
        if (cancel && e instanceof ApiError && e.status === 409)
          await loadOrders();
        throw e;
      }
    });
  }
  function sync(next: Profile) {
    setProfile(next);
    setLimits(next.limits);
  }
  async function refresh(loaded?: Profile) {
    if (!same()) return;
    const data = await api<Cart>("cart");
    if (!same()) return;
    const latest =
      loaded ??
      (profile?.version === data.version
        ? profile
        : await api<Profile>("auth/me"));
    sync(latest);
    setCart(data);
    if (data.restaurantId !== cart?.restaurantId || !restaurant) {
      setRestaurant(data.restaurantId ?? "");
      if (data.restaurantId) {
        const info = await api<{ restaurant: { name: string; city: string } }>(
          "restaurants/" + data.restaurantId + "/menu?limit=1",
        );
        setRestaurant(info.restaurant.name + " · " + info.restaurant.city);
      }
    }
  }
  function navigate(next: Page) {
    voice.interrupt();
    setView(next);
    setNotice("");
    if (next === "Orders" && cart) run(() => loadOrders());
    if (next === "Cart") {
      window.requestAnimationFrame(() =>
        document.getElementById("cart")?.focus(),
      );
    }
  }
  function account(city = false) {
    voice.interrupt();
    const trigger = document.activeElement;
    opener.current = trigger instanceof HTMLElement ? trigger : null;
    run(async () => {
      const next = await api<Profile>("auth/me");
      if (next.version !== cart?.version && !checkout.retry)
        await refresh(next);
      else sync(next);
      if (same()) {
        openCity.current = city;
        dialog.current?.showModal();
      }
    });
  }
  /** Every cart edit on this page, so that the shown list can follow it. */
  async function edit(path: string, body: object, method?: string) {
    const from = cart!.version;
    const next = await api<Cart>(
      path,
      { version: from, ...body },
      method,
      undefined,
      list?.id,
    );
    // One unbroken step from the version the list was checked against. A list that
    // was already stale, or a change made elsewhere, never becomes current here.
    setList((l) =>
      l?.version === from && next.version === from + 1
        ? { ...l, version: next.version }
        : l,
    );
    await refresh();
    return next;
  }
  function add(dishId: string) {
    if (!cart || checkout.retry) return;
    run(async () => {
      checkout.clear();
      await edit("cart/items", { dishId, quantity: 1 });
      setNotice(
        group.pane
          ? "Added to your own cart, not to the group order."
          : "Added to cart.",
      );
    });
  }
  function setQuantity(dishId: string, quantity: number) {
    if (!cart || checkout.retry) return;
    run(async () => {
      checkout.clear();
      await edit(
        "cart/items/" + dishId,
        quantity ? { quantity } : {},
        quantity ? "PUT" : "DELETE",
      );
    });
  }
  function addPick(p: PickCard) {
    if (!cart || checkout.retry) return;
    if (cart.restaurantId && cart.restaurantId !== p.restaurant.id) {
      checkout.clear();
      setAsked({
        dishId: p.id,
        name: p.name,
        quantity: p.quantity,
        version: cart.version,
        from: restaurant || "another restaurant",
        to: p.restaurant.name,
      });
      return;
    }
    run(async () => {
      checkout.clear();
      const next = await edit("cart/items", {
        dishId: p.id,
        quantity: p.quantity,
      });
      const price = next.items.find((i) => i.dishId === p.id)?.unitPrice;
      if (price !== undefined && price !== p.price)
        setNotice(p.name + " now costs ₹" + price + ".");
    });
  }
  function decide(yes: boolean, said?: string) {
    if (!change || (yes && running.current)) return;
    const { dishId, name, quantity, to } = change;
    setAsked(undefined);
    const say = (answer: string) => {
      if (said) {
        const id = ++sequence.current;
        setHistory((h) => [
          ...h.slice(-9),
          { id, message: said, answer, tools: [], question: "" },
        ]);
      } else setNotice(answer);
    };
    if (!yes) {
      say("Your cart is exactly as it was.");
      return;
    }
    run(async () => {
      await edit("cart/items", { dishId, quantity, switchRestaurant: true });
      say("New cart from " + to + ": " + quantity + " × " + name + ".");
    });
  }
  /** Answers one exact question about this cart version. Never an approval. */
  function settle(term: string, answer: RestrictionAnswer, said?: string) {
    if (!cart || checkout.retry) return;
    const { version } = cart;
    run(async () => {
      checkout.clear();
      const { limits: next } = await api<Pick<Profile, "limits">>(
        "restrictions",
        {
          version,
          term,
          answer,
          ...(answer === "remove" && { confirmRemoval: true }),
        },
      );
      const meant = guessOf(term);
      const result =
        answer === "no"
          ? meant
            ? "OK, not " + meant + "."
            : "OK, " + nameOf(term) + " is not restricted."
          : answer === "remove"
            ? "The " + nameOf(term) + " restriction is removed."
            : next.restriction?.confirmed.includes(term)
              ? unverified([term])
              : "OK, I will leave out " + nameOf(meant ?? term) + ".";
      const more = next.restriction?.pending[0];
      const text = result + (more ? " " + avoidQuestion(more) : "");
      const waiting = more ? "" : rest.current;
      if (said || waiting) say(said ?? (answer === "yes" ? "Yes" : "No"), text);
      else setNotice(text);
      if (waiting) {
        rest.current = "";
        again.current = { message: "show the dishes", shown: waiting };
      }
      await refresh();
    });
  }
  function removeLimit({ limit, label, allergen, warning }: Limit) {
    if (!cart || checkout.retry) return;
    if (
      warning &&
      !window.confirm(`Remove “${label}” from this chat? ${warning}`)
    )
      return;
    const { version } = cart;
    run(async () => {
      checkout.clear();
      await api("limits/remove", {
        version,
        limit,
        allergen,
        ...(warning && { confirmRemoval: true }),
      });
      setNotice("Removed “" + label + "” from this chat.");
      await refresh();
    });
  }
  function greeted() {
    welcome.done();
    setGreeting(false);
  }
  function introduce({ displayName, preferences }: Hello) {
    if (!cart || !profile) return;
    const told = [displayName, ...Object.values(preferences)];
    if (told.every((x) => x === null)) return greeted();
    const { version } = cart;
    run(async () => {
      await api(
        "preferences",
        {
          version,
          preferences: { ...profile.preferences, ...preferences },
          displayName,
        },
        "PUT",
      );
      await refresh();
      greeted();
    });
  }
  function newChat(choice: object) {
    if (!cart || checkout.retry) return;
    const { version } = cart;
    voice.interrupt();
    run(async () => {
      await api("chat/new", { version, ...choice });
      checkout.clear();
      setHistory([]);
      setText("");
      setDictated(false);
      setList(undefined);
      setAsked(undefined);
      setOffer(undefined);
      setGuess(undefined);
      rest.current = "";
      await refresh();
    });
  }
  function moveTo(emptyCart: boolean) {
    if (!cart || !offer || checkout.retry) return;
    const { version } = cart;
    run(async () => {
      checkout.clear();
      await api("city", {
        version,
        city: offer.to,
        ...(emptyCart && { emptyCart }),
      });
      setOffer(undefined);
      await refresh();
      again.current = { message: offer.message };
    });
  }
  useEffect(() => {
    if (busy || !again.current) return;
    const { message, shown } = again.current;
    again.current = undefined;
    send(message, false, shown);
  }, [busy]);
  /** Only the corrected request is sent. It can never approve anything. */
  function confirmGuess(yes: boolean, said = yes ? "Yes" : "No") {
    if (!guess || busy) return;
    setGuess(undefined);
    if (yes) send(guess.message, false, said);
    else say(said, "OK, nothing has changed. Please say it another way.");
  }
  function say(message: string, answer: string) {
    const id = ++sequence.current;
    setHistory((h) => [
      ...h.slice(-9),
      { id, message, answer, tools: [], question: "" },
    ]);
  }
  /** `shown` stands in the chat for a message that Genie completes itself. */
  function send(message: string, typed = false, shown = message) {
    if (
      !cart ||
      busy ||
      running.current ||
      generation !== revision ||
      !message.trim() ||
      (typed && message.length > longest)
    )
      return;
    const original = shown;
    setDoubt(undefined);
    let unknown = "";
    if (typed && /[\u0900-\u097f]/.test(message))
      message =
        requestHindi(message, (word) => {
          unknown = word;
        }) ?? message;
    const heard =
      typed && guess
        ? /^(yes|yeah|yep|haan|han)[.!]?$|^(?:no|nope|nahi)[.!]?$/i.exec(
            message.trim(),
          )
        : null;
    if (heard) {
      setText("");
      setDictated(false);
      confirmGuess(!!heard[1], original);
      return;
    }
    const yes = /^(?:yes|yes,? switch(?: it)?|switch(?: it)?)[.!]?$/i.test(
      message.trim(),
    );
    const open = checkout.retry ? undefined : limits.restriction?.pending[0];
    const reply =
      typed && open
        ? /^(yes|yeah|yep|yup|haan|han|ji haan|yes,? (?:please|i do))[.!]?$|^(?:no|nope|nah|nahi|no,? (?:thanks|i don['’]t))[.!]?$/i.exec(
            message.trim(),
          )
        : null;
    if (open && reply) {
      if (dictated) {
        setError(
          "Voice drafts cannot answer an allergy question. Use the buttons or type your reply.",
        );
        return;
      }
      setText("");
      settle(open, reply[1] ? "yes" : "no", message);
      return;
    }
    if (typed && dictated && (affirmative(message) || (change && yes))) {
      setError(
        "Voice drafts cannot approve checkout. Use the cart buttons or clear the draft and type your reply.",
      );
      return;
    }
    if (
      credentialLike.test(message) ||
      /\b(?:password|api[_ -]?key|access[_ -]?token)\s*[:=]/i.test(message)
    ) {
      setError("Remove credentials or long identifiers before sending.");
      return;
    }
    if (unsupportedScript.test(message)) {
      if (
        /^(हाँ|हां|ठीक है|कन्फ़र्म|कन्फर्म|पक्का)[।.! ]*$/u.test(
          message.trim().normalize(),
        )
      ) {
        setError(
          "No order was placed. To confirm, use the button in the review.",
        );
        return;
      }
      // The text may hold a new restriction, so an open review is no longer valid.
      if (!checkout.retry) checkout.clear();
      const part = typed ? partly(original) : undefined;
      if (part && !checkout.retry) setDoubt({ text: original, part });
      setError(
        /[\u0900-\u097f]/.test(original)
          ? notUnderstood +
              (unknown ? " Check “" + unknown.slice(0, 32) + "”." : "") +
              " Nothing was changed. To confirm an order, use the button in the review." +
              (voice.hindi ? "" : " Try English or Romanized Hindi.")
          : scriptNotice,
      );
      return;
    }
    if (
      change &&
      typed &&
      (yes ||
        /^(?:no|nope|no,? thanks|(?:no,? )?keep (?:it|my cart|the cart))[.!]?$/i.test(
          message.trim(),
        ))
    ) {
      setText("");
      setDictated(false);
      decide(yes, message);
      return;
    }
    setAsked(undefined);
    setOffer(undefined);
    setGuess(undefined);
    rest.current = "";
    const item: Turn = {
      id: ++sequence.current,
      message: original,
      answer: "",
      tools: [],
      question: "",
    };
    const earlier = history.slice(-9);
    function render() {
      setHistory([...earlier, { ...item }]);
    }
    render();
    // A list button is not the draft, so the draft stays.
    if (typed) {
      setText("");
      setDictated(false);
    }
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
              // Only the browser's own review may ask for approval.
              item.answer = event.quote
                ? (event.lead ?? "Your cart is ready to review.")
                : event.text;
              item.picks = event.picks;
              item.weather = event.weather;
              item.list = event.list?.id;
              setList(event.list);
              setAsked(event.change);
              setGuess(event.guess);
              if (event.resume) rest.current = original;
              setOffer(
                event.move && { to: event.move.to, message: contextual },
              );
              // Speak only the server's verified answer, never streamed model prose.
              if (!event.quote) item.spoken = aloud(event.text, event.picks);
              setLimits(event.limits);
              policy = event.limits;
              quote = event.quote;
              tracked = event.orderId ?? "";
            }
            if (event.type === "delta") item.question += event.text;
            if (event.type === "done") {
              if (!item.question.endsWith("?")) item.question = "";
              item.simple = !!event.busy;
            }
            if (event.type === "error") {
              quote = undefined;
              item.failed = true;
              item.answer += " " + event.text;
            }
            render();
          },
        );
        if (quote && generation === revision && !stop.signal.aborted) {
          item.answer += " " + (await checkout.advance(true, quote, policy));
          render();
        }
      } catch (e) {
        item.failed = true;
        item.answer ||= "Reply unavailable.";
        render();
        throw e;
      } finally {
        setStream(undefined);
        // Even a clarification can change safety constraints and invalidate checkout.
        await refresh();
        if (tracked && same()) setOrder(await api<Order>("orders/" + tracked));
        returnToInput.current = window.matchMedia("(pointer: fine)").matches;
      }
    });
  }
  const plain = requestHindi(text);
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  const receipt = order ? (
    <Receipt
      order={order}
      busy={busy}
      paused={trackingPaused}
      update={updateOrder}
    />
  ) : null;
  const place = profile?.preferences.city ?? limits.city;
  const cartCity = cart?.items.length
    ? restaurant.split(" · ").at(-1)
    : undefined;
  const label =
    profile?.displayName ||
    (profile?.email ? "My account" : "Sign in / Profile");
  // Mild weather suggests nothing, so it is not mentioned.
  const idea =
    weather?.city === place && weather?.condition !== "mild"
      ? weather
      : undefined;
  const suggestions = place
    ? [
        "Veg dosa in " + place,
        "Something spicy under ₹300",
        (idea && weatherIdea(idea)) || "Find a quick lunch",
      ]
    : ideas;
  const loaded = !!cart && !!profile;
  // Only a guest without any saved answer is greeted.
  const greet =
    loaded &&
    greeting &&
    !group.pane &&
    !profile.email &&
    !profile.displayName &&
    Object.values(profile.preferences).every((x) => x === null);
  const ready = loaded && !greet;
  const latest = history.findLastIndex((t) => t.picks?.length);
  const caution = notice === expiredNotice || limits.blocked;
  const pane = view === "Cart" ? "Genie" : view;
  return (
    <>
      <header>
        <div className="bar">
          <div className="identity">
            <div className="brand">
              <Mark />
              <span>
                Twiggy <em>Genie</em>
              </span>
            </div>
            <button
              className="city-link"
              disabled={busy || !ready}
              onClick={() => account(true)}
              aria-label={place ? "Delivery city, " + place : "Set city"}
              aria-haspopup="dialog"
            >
              <Icon name="pin" />
              <span>{place || "Set city"}</span>
              <Icon name="down" />
            </button>
          </div>
          <nav aria-label="Main">
            {pages.map((p) => (
              <button
                key={p}
                className={"nav" + p}
                aria-current={view === p ? "page" : undefined}
                disabled={!ready || !!stream || (busy && p === "Orders")}
                onClick={() => navigate(p)}
              >
                <Icon name={icon[p]} />
                {p}
                {p === "Cart" && (
                  <b key={count} data-filled={count > 0}>
                    {count}
                  </b>
                )}
              </button>
            ))}
          </nav>
          <div className="utilities">
            <ThemeSwitch />
            <button
              className="account-link"
              aria-haspopup="dialog"
              aria-label={label}
              title={label}
              disabled={busy || !ready}
              onClick={() => account()}
            >
              <Icon name="user" />
              <span>{label}</span>
            </button>
          </div>
        </div>
      </header>
      {error && (
        <div className="banner" role="alert">
          <Icon name="warning" />
          <span>{error}</span>
          <button onClick={() => setError("")} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
      {notice && (
        <div
          className={"banner " + (caution ? "caution" : "success")}
          role="status"
        >
          <Icon name={caution ? "info" : "check"} />
          <span>{notice}</span>
          {notice === "Added to cart." && (
            <button className="link" onClick={() => navigate("Cart")}>
              View cart
            </button>
          )}
          <button onClick={() => setNotice("")} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
      {greet ? (
        <Welcome busy={busy} save={introduce} skip={greeted} />
      ) : !loaded ? (
        <main className="startup">
          <section>
            <Mark />
            <h1>{busy ? "Starting your session…" : "Couldn’t start Twiggy"}</h1>
            {!busy && (
              <>
                <p>Check your connection and that the API is running.</p>
                <button className="primary" onClick={init}>
                  Retry connection
                </button>
              </>
            )}
          </section>
        </main>
      ) : (
        <main
          data-view={view}
          className={
            view === "Genie" &&
            !count &&
            !order &&
            !checkout.current &&
            !group.pane
              ? "solo"
              : undefined
          }
        >
          <div className="workspace">
            <div className="flow">
              <Restrictions
                profile={profile}
                limits={limits}
                session={
                  pane === "Genie" && !history.length
                    ? (profile.email ??
                      "Guest session. Register to keep your profile.")
                    : undefined
                }
                busy={busy || checkout.retry}
                remove={removeLimit}
              >
                {pane === "Genie" &&
                  (!!history.length ||
                    !!chatLimits(limits).length ||
                    !!count) && (
                    <NewChat
                      busy={busy || checkout.retry || voice.recording}
                      begin={newChat}
                    />
                  )}
              </Restrictions>
              {limits.restriction && (
                <RestrictionPrompt
                  key={cart.version}
                  restriction={limits.restriction}
                  busy={busy || checkout.retry}
                  settle={settle}
                />
              )}
              {pane === "Discover" ? (
                <Discover
                  key={JSON.stringify([profile.preferences, limits])}
                  profile={profile}
                  cart={cart}
                  busy={busy}
                  locked={checkout.retry || !!limits.blocked}
                  onAdd={add}
                  onExpired={expired}
                  openCart={() => {
                    group.close();
                    navigate("Cart");
                  }}
                  openProfile={() => account()}
                />
              ) : pane === "Orders" ? (
                <Orders
                  recent={orders}
                  selected={order}
                  details={receipt}
                  busy={busy}
                  refresh={() => run(() => loadOrders())}
                  select={setOrder}
                />
              ) : (
                <section className="chat" aria-label="Genie assistant">
                  {!history.length ? (
                    <div className="welcome">
                      <div className="intro">
                        <div className="greeting">
                          <div className="eyebrow">Your food concierge</div>
                          <h1>
                            What are you <em>craving?</em>
                          </h1>
                          <p>
                            Tell me{" "}
                            {place ? "your tastes" : "your city, tastes"} and
                            budget. I’ll find dishes that fit and help you
                            order.
                          </p>
                        </div>
                        <Cloche />
                      </div>
                      {idea && <Weather now={idea} />}
                      <div className="suggestions">
                        {suggestions.map((i, index) => (
                          <button
                            disabled={busy || voice.recording}
                            key={i}
                            onClick={() => send(i)}
                          >
                            <Icon
                              name={
                                index === 0
                                  ? "plate"
                                  : /spicy/i.test(i)
                                    ? "spice"
                                    : "leaf"
                              }
                            />
                            {i}
                            <Icon name="northeast" />
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div
                      className="messages"
                      ref={thread}
                      role="log"
                      tabIndex={0}
                      aria-label="Conversation"
                    >
                      <h1 className="sr-only">Conversation with Genie</h1>
                      {history.map((t, i) => (
                        <article key={t.id}>
                          {t.message && <p className="mine">{t.message}</p>}
                          <h2 className="speaker">
                            <Mark /> Genie
                            {t.tools.length > 0 && (
                              <small className="tools">
                                {t.tools.join(" · ")}
                              </small>
                            )}
                          </h2>
                          <p className={t.failed ? "reply-error" : "reply"}>
                            {t.failed && <Icon name="warning" />}
                            {t.answer || (busy ? "Checking…" : "")}
                            {!t.answer && busy && (
                              <span className="typing" aria-hidden="true" />
                            )}
                          </p>
                          {t.simple && (
                            <small className="simple" role="status">
                              Simple mode: AI is busy. Search and safety checks
                              still work.
                            </small>
                          )}
                          {t.weather && <Weather now={t.weather} />}
                          {!!t.picks?.length && (
                            <Picks
                              picks={t.picks}
                              live={!!list && t.list === list.id}
                              current={i === latest}
                              list={list}
                              cart={cart}
                              busy={
                                busy ||
                                checkout.retry ||
                                (!!limits.blocked && !limits.restriction)
                              }
                              locked={
                                busy || checkout.retry || !!limits.blocked
                              }
                              add={addPick}
                              change={setQuantity}
                              ask={send}
                            />
                          )}
                          {t.question && (
                            <p className="follow-up">{t.question}</p>
                          )}
                          {voice.canSpeak && t.spoken && !busy && (
                            <button
                              className="listen"
                              disabled={voice.recording}
                              onClick={() => {
                                // All of a reply in one language, never both.
                                const hindi =
                                  voice.hindi && hindiSpeech(t.answer, t.picks);
                                voice.speak(hindi || t.spoken!, !!hindi);
                              }}
                            >
                              <Icon name="sound" /> Listen to response
                            </button>
                          )}
                        </article>
                      ))}
                      {change && (
                        <SwitchPrompt
                          change={change}
                          busy={busy}
                          decide={decide}
                        />
                      )}
                      {guess && (
                        <GuessPrompt
                          meant={guess.meant}
                          busy={busy || checkout.retry}
                          answer={confirmGuess}
                        />
                      )}
                      {offer && (
                        <CityPrompt
                          key={offer.message}
                          to={offer.to}
                          cartCity={cartCity}
                          busy={busy || checkout.retry}
                          move={moveTo}
                        />
                      )}
                    </div>
                  )}
                  {order && (
                    <button
                      className="tracking"
                      disabled={busy}
                      onClick={() => navigate("Orders")}
                    >
                      <span role="status">
                        Simulated order · {order.status.replaceAll("_", " ")}
                        {trackingPaused &&
                          !terminal(order) &&
                          " · Updates paused"}
                      </span>
                      <Icon name="arrow" />
                    </button>
                  )}
                  {checkout.current && (
                    <button
                      className="checkoutLink"
                      onClick={() => {
                        group.close();
                        navigate("Cart");
                      }}
                    >
                      {checkout.retry ? "Recover placement" : "Review cart"} · ₹
                      {checkout.current.total} <Icon name="arrow" />
                    </button>
                  )}
                  <div className="dock" ref={voicePanel}>
                    <VoiceBar voice={voice} text={text} />
                    {dictated && !voice.hindi && hinglish.test(text) && (
                      <small role="status">
                        Speaking Hindi?{" "}
                        <button
                          type="button"
                          className="link"
                          disabled={busy || voice.recording}
                          onClick={() => {
                            // The words were heard as English, so they are said again.
                            setText("");
                            setDictated(false);
                            voice.toggleHindi();
                          }}
                        >
                          Switch to Hindi mode
                        </button>
                      </small>
                    )}
                    {dictated && (
                      <small role="status">
                        Voice draft · Edit before sending. Use checkout buttons
                        for approval.
                      </small>
                    )}
                  </div>
                </section>
              )}
            </div>
            {pane === "Genie" && (
              <div className="entry">
                <form
                  className="composer"
                  aria-label="Genie composer"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!voice.recording) send(text, true);
                  }}
                >
                  <Icon name="genie" />
                  <input
                    ref={input}
                    disabled={busy || voice.recording}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        (e.repeat || e.nativeEvent.isComposing)
                      )
                        e.preventDefault();
                    }}
                    value={text}
                    onInput={(e) => {
                      setText(e.currentTarget.value);
                      if (!e.currentTarget.value) setDictated(false);
                    }}
                    placeholder="Ask Genie…"
                    enterKeyHint="send"
                    maxLength={longest}
                    aria-label="Message Genie"
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="language"
                    aria-label="English / Hindi"
                    aria-pressed={voice.hindi}
                    disabled={busy || voice.recording}
                    onClick={voice.toggleHindi}
                  >
                    <span className="sr-only">Hindi</span>
                    <span aria-hidden="true">
                      {voice.hindi ? "Hindi" : "EN"} /{" "}
                      {voice.hindi ? "EN" : "Hindi"}
                    </span>
                  </button>
                  <Microphone voice={voice} text={text} busy={busy} />
                  {stream ? (
                    <button
                      type="button"
                      className="send"
                      key="stop"
                      aria-label="Stop reply"
                      title="Stop reply"
                      onClick={() => stream.abort()}
                    >
                      <Icon name="stop" /> Stop
                    </button>
                  ) : (
                    <button
                      key="send"
                      className="send"
                      disabled={
                        busy ||
                        voice.recording ||
                        !text.trim() ||
                        text.length > longest
                      }
                      aria-label="Send message"
                    >
                      <Icon name="send" />
                    </button>
                  )}
                </form>
                {doubt?.text === text && (
                  <DoubtPrompt
                    key={text}
                    part={doubt.part}
                    busy={busy || voice.recording || checkout.retry}
                    resume={(message) => {
                      setText("");
                      setDictated(false);
                      send(message, false, doubt.text);
                    }}
                  />
                )}
                {error.startsWith(notUnderstood) && (
                  <button
                    type="button"
                    className="example"
                    disabled={busy || voice.recording}
                    onClick={() => {
                      setText("dosa dikhao");
                      setError("");
                      input.current?.focus();
                    }}
                  >
                    dosa dikhao
                  </button>
                )}
                {plain && (
                  <small role="status">
                    Genie understood: {understood(plain)}
                  </small>
                )}
                {voice.hindi && (
                  <small>
                    Type or speak in Hindi. Check the text before you send it.
                    To confirm an order, use the buttons.
                  </small>
                )}
                <small className="note">
                  {voice.supported
                    ? (voice.hindi ? "Hindi" : "English") +
                      " dictation may be processed online. "
                    : "Dictation unavailable in this browser. Type instead. "}
                  {!voice.canSpeak && "Speech playback unsupported. "}
                  Don’t share private details. Verify allergens with the
                  restaurant.
                </small>
              </div>
            )}
          </div>
          {group.pane ? (
            <GroupPane
              control={group}
              profile={profile}
              busy={busy}
              signIn={() => account()}
              setCity={() => account(true)}
              track={() => navigate("Orders")}
            />
          ) : (
            <Checkout
              friends={
                <Friends control={group} busy={busy || checkout.retry} />
              }
              cart={cart}
              restaurant={restaurant}
              receipt={pane === "Orders" ? null : receipt}
              browse={() => navigate("Discover")}
              refresh={refresh}
              change={setQuantity}
              run={run}
              busy={busy}
              controller={checkout}
            />
          )}
        </main>
      )}
      <dialog
        ref={dialog}
        aria-label="Account and delivery"
        onClose={() => {
          setError("");
          opener.current?.focus();
        }}
      >
        <div className="split">
          <span className="eyebrow">Account & delivery</span>
          <button className="link" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {profile && cart && (
          <Account
            key={profile.version}
            profile={profile}
            cartCity={cartCity}
            busy={busy}
            run={run}
            switched={() => switchUser(true)}
            updated={async () => {
              if (!checkout.retry) checkout.clear();
              await refresh(await api<Profile>("auth/me"));
              setNotice("Account updated.");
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
function switchUser(notify: boolean, expired = false) {
  if (notify) channel?.postMessage("changed");
  root.render(<App key={++revision} sessionExpired={expired} />);
}
if (channel) channel.onmessage = () => switchUser(false);
window.addEventListener("pageshow", (e) => {
  if (e.persisted) switchUser(false);
});
root.render(<App key={revision} />);
