import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Order, type Review } from "./api.js";
import type {
  GroupInvitation,
  GroupSummary,
  GroupView,
} from "../shared/group.js";

// The secret of an opened invitation link lives only in this variable. It leaves
// the address bar at once and survives signing in, but never a reload.
let pending: string | undefined;
function takeInvite() {
  const found = /^#join=([A-Za-z0-9_-]{43})$/.exec(window.location.hash)?.[1];
  if (!found) return;
  pending = found;
  window.history.replaceState(
    null,
    "",
    window.location.pathname + window.location.search,
  );
}
takeInvite();
export const invited = () => !!pending;

// Remembers which group was open, never how to join it.
const memory = {
  get: () => window.sessionStorage.getItem("twiggy-group") ?? undefined,
  set: (id?: string) =>
    id
      ? window.sessionStorage.setItem("twiggy-group", id)
      : window.sessionStorage.removeItem("twiggy-group"),
};
const ended = (g?: GroupView) =>
  g?.status === "CANCELLED" ||
  g?.status === "EXPIRED" ||
  g?.order?.status === "DELIVERED" ||
  g?.order?.status === "CANCELLED";

/** The group that this browser shows. Undefined means the personal cart. */
export type Pane = "new" | "join" | "group";
export function useGroup(
  registered: boolean,
  run: (work: () => Promise<void>) => void,
  busy: boolean,
  placed: (order: Order) => Promise<void>,
  opened: () => void,
) {
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [pane, setPane] = useState<Pane | undefined>(
    invited() ? "join" : undefined,
  );
  const [group, setGroup] = useState<GroupView>();
  const [invitation, setInvitation] = useState<GroupInvitation>();
  const [link, setLink] = useState("");
  const [review, setReview] = useState<Review>();
  const [retry, setRetry] = useState(false);
  const [gone, setGone] = useState("");
  const [paused, setPaused] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const latest = useRef({ group, busy });
  latest.current = { group, busy };
  const id = pane === "group" ? group?.id : undefined;

  /** An answer that was overtaken by a newer change is dropped. */
  function accept(next: GroupView) {
    const old = latest.current.group;
    if (old?.id === next.id && old.revision > next.revision) return;
    latest.current.group = next;
    setGroup(next);
    if (next.status !== "REVIEW") {
      setReview(undefined);
      setRetry(false);
    }
  }
  async function reload() {
    setGroups((await api<{ groups: GroupSummary[] }>("groups")).groups);
  }
  function close() {
    pending = undefined;
    memory.set();
    setPane(undefined);
    setGroup(undefined);
    setInvitation(undefined);
    setReview(undefined);
    setRetry(false);
    setLink("");
    setGone("");
  }
  function show(next: GroupView) {
    memory.set(next.id);
    setGone("");
    setReview(undefined);
    setGroup(next);
    setPane("group");
  }
  function lost(e: unknown) {
    if (!(e instanceof ApiError && e.status === 404)) return false;
    memory.set();
    setGone("You are no longer part of this group order.");
    setReview(undefined);
    return true;
  }
  /** After any refused change, show what the group looks like now. */
  function work(job: () => Promise<void>) {
    run(async () => {
      try {
        await job();
      } catch (e) {
        const now = latest.current.group;
        if (now && e instanceof ApiError && e.status !== 401)
          await api<GroupView>("groups/" + now.id).then(accept, lost);
        throw e;
      }
    });
  }
  const act = (action: string, body: object = {}) =>
    api<GroupView & { invite?: string }>("groups/" + group!.id + "/" + action, {
      revision: group!.revision,
      ...body,
    });

  // Membership is stored on the server, so a refresh only has to ask for it.
  useEffect(() => {
    if (!registered) return;
    let stopped = false;
    const last = memory.get();
    void (async () => {
      await reload();
      if (pending) {
        const found = await api<GroupInvitation>("groups/invitation", {
          invite: pending,
        });
        if (stopped) return;
        if (found.id) {
          pending = undefined;
          show(await api<GroupView>("groups/" + found.id));
        } else setInvitation(found);
      } else if (last) {
        const found = await api<GroupView>("groups/" + last);
        if (!stopped) show(found);
      }
    })().catch((e) => {
      if (stopped) return;
      memory.set();
      if (pending) {
        pending = undefined;
        setGone(
          e instanceof ApiError ? e.message : "This invitation did not load.",
        );
      }
    });
    return () => {
      stopped = true;
    };
  }, [registered]);
  // A link pasted into an open tab does not reload the page.
  useEffect(() => {
    const changed = () => {
      takeInvite();
      if (!pending) return;
      setGroup(undefined);
      setGone("");
      setInvitation(undefined);
      setPane("join");
      opened();
      if (registered)
        run(async () => {
          try {
            const found = await api<GroupInvitation>("groups/invitation", {
              invite: pending,
            });
            if (found.id) {
              pending = undefined;
              show(await api<GroupView>("groups/" + found.id));
            } else setInvitation(found);
          } catch (e) {
            pending = undefined;
            setGone(
              e instanceof ApiError
                ? e.message
                : "This invitation did not load.",
            );
          }
        });
    };
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  });
  // Polls only while the group is really on screen, and slows down when nothing
  // changes, when the order is on its way, and when the server does not answer.
  useEffect(() => {
    if (!id || gone) return;
    const stop = new AbortController();
    let timer = 0,
      quiet = 0,
      failures = 0;
    const visible = () =>
      !document.hidden && panel.current?.offsetParent != null;
    const wait = () => {
      window.clearTimeout(timer);
      if (stop.signal.aborted || ended(latest.current.group)) return;
      const pace =
        latest.current.group?.status === "PLACED" || quiet > 12 ? 15000 : 5000;
      timer = window.setTimeout(
        poll,
        Math.min(60000, pace * 2 ** Math.min(failures, 4)),
      );
    };
    const poll = async () => {
      if (!visible() || latest.current.busy) return wait();
      try {
        const next = await api<GroupView>(
          "groups/" + id,
          undefined,
          "GET",
          AbortSignal.any([stop.signal, AbortSignal.timeout(10000)]),
        );
        if (stop.signal.aborted) return;
        quiet =
          next.revision === latest.current.group?.revision ? quiet + 1 : 0;
        failures = 0;
        setPaused(false);
        accept(next);
      } catch (e) {
        if (stop.signal.aborted || lost(e)) return;
        failures++;
        setPaused(true);
      }
      wait();
    };
    const back = () => {
      if (document.hidden) return;
      window.clearTimeout(timer);
      quiet = 0;
      void poll();
    };
    wait();
    document.addEventListener("visibilitychange", back);
    return () => {
      stop.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [id, gone]);
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [pane, review?.stage]);

  const proof = (r: Review) => ({
    version: r.version,
    total: r.total,
    token: r.token,
  });
  async function finish(order: Order) {
    setReview(undefined);
    setRetry(false);
    accept(await api<GroupView>("groups/" + group!.id));
    await reload();
    await placed(order);
  }
  /** One button press moves the approval one step. Chat and voice never do. */
  function advance() {
    if (!group) return;
    const path = "groups/" + group.id + "/checkout";
    work(async () => {
      if (!review) {
        const locked = group.status === "OPEN" ? await act("review") : group;
        accept(locked);
        setReview(
          await api<Review>(path, {
            action: "preview",
            revision: locked.revision,
          }),
        );
        return;
      }
      try {
        if (review.stage !== "READY") {
          setReview(
            await api<Review>(
              path,
              review.stage === "REVIEW"
                ? { action: "confirm", ...proof(review), approve: true }
                : { action: "extra", ...proof(review), approveExtra: true },
            ),
          );
          return;
        }
        const order = await api<Order>(path, {
          action: "place",
          ...proof(review),
        });
        await finish(order);
      } catch (e) {
        // The same proof can only find or create one order, so it may be repeated.
        if (
          review.stage === "READY" &&
          (!(e instanceof ApiError) || e.status >= 500)
        ) {
          // Often only the answer was lost. Then the group already has its order.
          const now = await api<GroupView>("groups/" + group.id).catch(
            () => undefined,
          );
          if (now?.order?.id) {
            await finish(await api<Order>("orders/" + now.order.id));
            return;
          }
          setRetry(true);
          throw new ApiError(
            503,
            "Placement response unavailable. Retry the same request to recover the order.",
          );
        }
        setReview(undefined);
        setRetry(false);
        throw e;
      }
    });
  }
  return {
    groups,
    pane,
    group,
    invitation,
    link,
    review,
    retry,
    gone,
    paused,
    panel,
    close,
    advance,
    start: () => {
      setGone("");
      setPane("new");
    },
    open: (next: string) =>
      run(async () => show(await api<GroupView>("groups/" + next))),
    create: (name: string, displayName: string) =>
      run(async () => {
        const { invite, ...next } = await api<GroupView & { invite: string }>(
          "groups",
          { name, displayName },
        );
        setLink(linkFor(invite));
        show(next);
        await reload();
      }),
    join: (displayName: string) =>
      run(async () => {
        const next = await api<GroupView>("groups/join", {
          invite: pending,
          displayName,
        });
        pending = undefined;
        show(next);
        await reload();
      }),
    put: (dishId: string, quantity: number, seen: number) =>
      work(async () =>
        accept(
          await api<GroupView>(
            "groups/" + group!.id + "/items/" + dishId,
            { quantity, seen },
            "PUT",
          ),
        ),
      ),
    invite: (replace: boolean) =>
      work(async () => {
        const { invite, ...next } = await act("invite", { replace });
        setLink(invite ? linkFor(invite) : "");
        accept(next);
      }),
    change: (action: string, body?: object) =>
      work(async () => {
        accept(await act(action, body));
        if (action === "cancel") await reload();
      }),
    leave: () =>
      work(async () => {
        await act("leave");
        close();
        await reload();
      }),
  };
}
const linkFor = (invite: string) => window.location.origin + "/#join=" + invite;
export type GroupController = ReturnType<typeof useGroup>;
