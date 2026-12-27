import { useEffect, useState, type ReactNode } from "react";
import { api, ApiError, type Profile } from "./api.js";
import { Icon } from "./Art.js";
import { about, Checks, extraReason } from "./Checkout.js";
import type { GroupController } from "./useGroup.js";
import type { GroupPerson, GroupView } from "../shared/group.js";

const clock = (at: string | Date | null) =>
  at &&
  new Date(at).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => [...w][0])
    .join("")
    .toUpperCase();
const labels = {
  OPEN: "Open",
  REVIEW: "In review",
  PLACED: "Placed",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

/** The way into a group order, at the top of the personal cart. */
export function Friends({
  control,
  busy,
}: {
  control: GroupController;
  busy: boolean;
}) {
  return (
    <div className="friends">
      {control.groups.map((g) => (
        <button
          key={g.id}
          className="friendsLink"
          disabled={busy}
          onClick={() => control.open(g.id)}
        >
          <Icon name="user" />
          <span>
            {g.name}
            <small>Group order · {labels[g.status]}</small>
          </span>
          <Icon name="arrow" />
        </button>
      ))}
      <button className="friendsLink" disabled={busy} onClick={control.start}>
        <Icon name="user" />
        <span>
          Order with friends
          <small>One restaurant, one delivery, everyone picks</small>
        </span>
        <Icon name="arrow" />
      </button>
    </div>
  );
}

function Shell({
  control,
  title,
  children,
}: {
  control: GroupController;
  title: string;
  children: ReactNode;
}) {
  return (
    <aside
      ref={control.panel}
      tabIndex={-1}
      id="cart"
      className="group"
      aria-label="Group order"
    >
      <div className="split">
        <h2>{title}</h2>
        <button className="link" onClick={control.close}>
          My cart
        </button>
      </div>
      {children}
    </aside>
  );
}
function NameField({ profile }: { profile: Profile }) {
  return (
    <label>
      Your name in this group
      <input
        name="displayName"
        required
        maxLength={40}
        autoComplete="nickname"
        defaultValue={profile.displayName?.slice(0, 40) ?? ""}
      />
    </label>
  );
}
const field = (e: { currentTarget: HTMLFormElement }, name: string) =>
  String(new FormData(e.currentTarget).get(name) ?? "").trim();

export function GroupPane({
  control,
  profile,
  busy,
  signIn,
  setCity,
  track,
}: {
  control: GroupController;
  profile: Profile;
  busy: boolean;
  signIn: () => void;
  setCity: () => void;
  track: () => void;
}) {
  const { pane, group, invitation, gone } = control;
  if (gone)
    return (
      <Shell control={control} title="Group order">
        <div className="empty" role="status">
          <strong>Nothing to show</strong>
          <p>{gone}</p>
          <button className="pill" onClick={control.close}>
            Back to my cart
          </button>
        </div>
      </Shell>
    );
  if (!profile.email)
    return (
      <Shell control={control} title="Order with friends">
        <p className="lead">
          {pane === "join"
            ? "You have been invited to a group order. Sign in or create an account to see it. Your invitation stays here."
            : "Sign in or create an account to order together. Everyone uses their own account, so everyone’s allergies are respected."}
        </p>
        <button className="primary" disabled={busy} onClick={signIn}>
          Sign in or create account
        </button>
      </Shell>
    );
  if (pane === "join")
    return (
      <Shell control={control} title="You’re invited">
        {!invitation ? (
          <p className="lead" role="status">
            Checking the invitation…
          </p>
        ) : (
          <form
            className="groupForm"
            onSubmit={(e) => {
              e.preventDefault();
              control.join(field(e, "displayName"));
            }}
          >
            <p className="lead">
              <strong>{invitation.organizer}</strong> invites you to{" "}
              <strong>{invitation.name}</strong>.
            </p>
            <small>
              {invitation.members === 1
                ? "1 person"
                : invitation.members + " people"}{" "}
              · {invitation.restaurant ?? "Restaurant not chosen yet"} ·
              Delivered in {invitation.city}
            </small>
            <NameField profile={profile} />
            <p className="review">
              Your saved diet and allergies will apply to the whole order.
              Others only see that a dish doesn’t fit the group, not whose limit
              it is or why. In a small group they might guess.
            </p>
            <button className="primary" disabled={busy}>
              Join group order
            </button>
            <button type="button" className="link back" onClick={control.close}>
              Not now
            </button>
          </form>
        )}
      </Shell>
    );
  if (pane === "new" || !group)
    return (
      <Shell control={control} title="Order with friends">
        {profile.preferences.city ? (
          <form
            className="groupForm"
            onSubmit={(e) => {
              e.preventDefault();
              control.create(field(e, "name"), field(e, "displayName"));
            }}
          >
            <p className="lead">
              Friends join with a link and add their own dishes. You review,
              approve and place one order to your address in{" "}
              {profile.preferences.city}.
            </p>
            <label>
              Name of the group order
              <input
                name="name"
                required
                maxLength={60}
                placeholder="Friday lunch"
                autoComplete="off"
              />
            </label>
            <NameField profile={profile} />
            <button className="primary" disabled={busy}>
              Start group order
            </button>
          </form>
        ) : (
          <>
            <p className="lead">
              Choose your delivery city first. The whole group orders to it.
            </p>
            <button className="primary" disabled={busy} onClick={setCity}>
              Set city
            </button>
          </>
        )}
      </Shell>
    );
  return <Board control={control} group={group} busy={busy} track={track} />;
}

function Invite({
  control,
  group,
  busy,
}: {
  control: GroupController;
  group: GroupView;
  busy: boolean;
}) {
  const { link } = control;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const shown = link && group.inviteActive;
  return (
    <section className="invite" aria-label="Invitation">
      {shown ? (
        <>
          <div className="linkRow">
            <input
              readOnly
              value={link}
              aria-label="Invitation link"
              onFocus={(e) => e.currentTarget.select()}
            />
            <button
              className="pill"
              onClick={(e) => {
                const input = e.currentTarget.previousElementSibling;
                navigator.clipboard.writeText(link).then(
                  () => setCopied(true),
                  // Without clipboard access the link is selected to copy by hand.
                  () => input instanceof HTMLInputElement && input.focus(),
                );
              }}
            >
              {copied && <Icon name="check" />}
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
          <span className="sr-only" role="status">
            {copied ? "Invitation link copied." : ""}
          </span>
          <small>
            Anyone with this link and an account can join until{" "}
            {clock(group.inviteExpiresAt)}. They cannot place the order.
          </small>
        </>
      ) : (
        <small>
          {group.inviteActive
            ? "Your invitation link works until " +
              clock(group.inviteExpiresAt) +
              ". It is shown only once. A new link turns the old one off."
            : "Nobody new can join. Make a new link to invite someone."}
        </small>
      )}
      <div className="linkRow">
        <button
          className="link"
          disabled={busy}
          onClick={() => control.invite(true)}
        >
          New link
        </button>
        {group.inviteActive && (
          <button
            className="link"
            disabled={busy}
            onClick={() => control.invite(false)}
          >
            Turn off link
          </button>
        )}
      </div>
    </section>
  );
}

function Person({
  person,
  group,
  control,
  busy,
}: {
  person: GroupPerson;
  group: GroupView;
  control: GroupController;
  busy: boolean;
}) {
  const open = group.status === "OPEN";
  const host = group.organizer && open;
  return (
    <section className="person" aria-label={person.name}>
      <div className="split">
        <span className="who">
          <span className="initials" aria-hidden="true">
            {initials(person.name)}
          </span>
          <span>
            <strong>{person.name}</strong>
            <small>
              {[person.organizer && "Organizer", person.you && "You"]
                .filter(Boolean)
                .join(" · ") || "Friend"}
            </small>
          </span>
        </span>
        <strong>₹{person.subtotal}</strong>
      </div>
      {!person.items.length && <small className="none">No dishes yet</small>}
      {person.items.map((i) => (
        <div className="dish" key={i.dishId}>
          <div className="split">
            <span>
              {i.quantity} × {i.name}
            </span>
            <span>₹{i.quantity * i.unitPrice}</span>
          </div>
          <small>Listed allergens · {i.allergens.join(", ") || "None"}</small>
          {!i.fits && (
            <p className="hint">
              Doesn’t meet the group’s dietary requirements.
            </p>
          )}
          {open && (person.you || host) && (
            <div className="split">
              {person.you ? (
                <div className="step">
                  <button
                    disabled={busy || i.quantity === 1}
                    aria-label={"Decrease " + i.name}
                    onClick={() =>
                      control.put(i.dishId, i.quantity - 1, i.quantity)
                    }
                  >
                    −
                  </button>
                  {i.quantity}
                  <button
                    disabled={busy || i.quantity >= 100 || !i.fits}
                    aria-label={"Increase " + i.name}
                    onClick={() =>
                      control.put(i.dishId, i.quantity + 1, i.quantity)
                    }
                  >
                    +
                  </button>
                </div>
              ) : (
                <span />
              )}
              <button
                className="link"
                disabled={busy}
                aria-label={"Remove " + i.name + " of " + person.name}
                onClick={() =>
                  person.you
                    ? control.put(i.dishId, 0, i.quantity)
                    : control.change("removeItem", {
                        member: person.id,
                        dishId: i.dishId,
                      })
                }
              >
                Remove
              </button>
            </div>
          )}
        </div>
      ))}
      {host && !person.you && (
        <button
          className="link"
          disabled={busy}
          onClick={() => {
            if (
              window.confirm(
                "Remove " +
                  person.name +
                  " and their dishes? They cannot join this group again.",
              )
            )
              control.change("remove", { member: person.id });
          }}
        >
          Remove {person.name} from the group
        </button>
      )}
    </section>
  );
}

type Found = {
  items: {
    id: string;
    name: string;
    price: number;
    veg_type: string;
    allergens: string[];
    restaurant: { name: string };
  }[];
  message?: string | null;
};
function Menu({
  group,
  control,
  busy,
}: {
  group: GroupView;
  control: GroupController;
  busy: boolean;
}) {
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  const [found, setFound] = useState<Found>();
  const [problem, setProblem] = useState("");
  const mine = group.members.find((m) => m.you)?.items ?? [];
  const venue = group.restaurant?.id;
  const people = group.members.length;
  useEffect(() => {
    const stop = new AbortController();
    api<Found>(
      "groups/" +
        group.id +
        "/menu?limit=8" +
        (asked ? "&q=" + encodeURIComponent(asked) : ""),
      undefined,
      "GET",
      stop.signal,
    ).then(
      (r) => {
        if (stop.signal.aborted) return;
        setProblem("");
        setFound(r);
      },
      (e) => {
        if (stop.signal.aborted) return;
        setFound(undefined);
        setProblem(
          e instanceof ApiError ? e.message : "Dishes unavailable. Try again.",
        );
      },
    );
    return () => stop.abort();
    // A new person can bring new limits, so the dishes are asked for again.
  }, [asked, venue, people, group.id]);
  return (
    <section className="groupMenu" aria-label="Add dishes">
      <h3>Dishes everyone can share</h3>
      <form
        className="searchrow"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setAsked(query.trim());
        }}
      >
        <label>
          <Icon name="search" />
          <input
            value={query}
            maxLength={100}
            onInput={(e) => setQuery(e.currentTarget.value)}
            placeholder={
              group.restaurant ? "Search this menu" : "Search in " + group.city
            }
            aria-label="Search dishes for the group"
          />
        </label>
        <button className="pill">Search</button>
      </form>
      {problem && <p className="hint">{problem}</p>}
      {found && !found.items.length && (
        <p className="none" role="status">
          No dish found that suits the whole group.
        </p>
      )}
      {found?.items.map((d) => {
        const own = mine.find((i) => i.dishId === d.id)?.quantity ?? 0;
        return (
          <div className="offer" key={d.id}>
            <span>
              {d.name}
              <small>
                ₹{d.price} · {d.veg_type}
                {!group.restaurant && " · " + d.restaurant.name}
              </small>
              <small>
                Listed allergens · {d.allergens.join(", ") || "None"}
              </small>
            </span>
            <button
              className="pill"
              disabled={busy || own >= 100}
              aria-label={"Add " + d.name}
              onClick={() => control.put(d.id, own + 1, own)}
            >
              {own ? "Add · " + own : "Add"}
            </button>
          </div>
        );
      })}
    </section>
  );
}

function Board({
  control,
  group,
  busy,
  track,
}: {
  control: GroupController;
  group: GroupView;
  busy: boolean;
  track: () => void;
}) {
  const { review, retry } = control;
  const { status, organizer } = group;
  const open = status === "OPEN";
  const host = group.members.find((m) => m.organizer)?.name;
  const me = group.members.find((m) => m.you);
  const total = review?.total ?? group.total;
  const eta = review?.eta.minutes ?? group.eta;
  return (
    <Shell control={control} title={review ? "Review group order" : group.name}>
      <div className="groupState" role="status">
        <span className={"state " + status}>{labels[status]}</span>
        <span>
          {group.members.length === 1
            ? "1 person"
            : group.members.length + " people"}
        </span>
        {control.paused && <span>Updates paused</span>}
      </div>
      <div className="split venue">
        <span>
          {group.restaurant?.name ?? "The first dish chooses the restaurant"}
          <small>
            One delivery to {organizer ? "you" : host} in {group.city}
          </small>
        </span>
        {organizer && open && group.restaurant && (
          <button
            className="link"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  "Start over with another restaurant? This removes everyone’s dishes.",
                )
              )
                control.change("restaurant", { clear: true });
            }}
          >
            Change
          </button>
        )}
      </div>
      {status === "REVIEW" && !organizer && (
        <p className="review">
          {host} is reviewing the order. Dishes can’t change right now.
        </p>
      )}
      {status === "CANCELLED" && (
        <p className="hint">
          {organizer ? "You" : host} cancelled this group order. Nothing was
          ordered.
        </p>
      )}
      {status === "EXPIRED" && (
        <p className="hint">
          This group order has expired. Nothing was ordered.
        </p>
      )}
      {group.order && (
        <p className="review">
          Simulated order · {group.order.status.replaceAll("_", " ")}
          {!organizer && ". " + host + " can track or cancel it."}
        </p>
      )}
      {organizer && open && (
        <Invite control={control} group={group} busy={busy} />
      )}
      {group.problems.map((p) => (
        <p className="hint" key={p} role="status">
          {p}
        </p>
      ))}
      {group.members.map((m) => (
        <Person
          key={m.id}
          person={m}
          group={group}
          control={control}
          busy={busy}
        />
      ))}
      {open && <Menu group={group} control={control} busy={busy} />}
      {review ? (
        <div className="review">
          <Checks checks={review.checks} />
          <p>
            Deliver to {review.delivery?.line} {review.delivery?.city}{" "}
            {review.delivery?.postalCode}
          </p>
          <ul>
            {review.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          {review.extraRequired && (
            <p>{extraReason(review)} · Two confirmations required</p>
          )}
          <strong role="status">
            {review.stage === "REVIEW"
              ? "Check everyone’s dishes and prices"
              : review.stage === "EXTRA"
                ? "Confirm the total separately"
                : "Approved · Ready to place"}
          </strong>
          <small>Approval expires at {clock(review.expiresAt)}</small>
        </div>
      ) : (
        group.warnings.length > 0 && (
          <ul className="notes">
            {group.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )
      )}
      {retry && (
        <p className="hint">
          Placement status unknown. Retry this same placement to recover it.
        </p>
      )}
      <div className="groupMore">
        {organizer && status === "REVIEW" && (
          <button
            className="link"
            disabled={busy || retry}
            onClick={() => control.change("reopen")}
          >
            Back to editing
          </button>
        )}
        {organizer && (open || status === "REVIEW") && (
          <button
            className="link"
            disabled={busy || retry}
            onClick={() => {
              if (window.confirm("Cancel this group order for everyone?"))
                control.change("cancel");
            }}
          >
            Cancel group order
          </button>
        )}
        {!organizer && open && (
          <button
            className="link"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  "Leave this group order? Your dishes in it are removed. Your own cart stays.",
                )
              )
                control.leave();
            }}
          >
            Leave group order
          </button>
        )}
      </div>
      <div className="groupFoot">
        <div className="split">
          <span>
            <strong>Group total</strong>
            <small>
              Your share ₹{me?.subtotal ?? 0}
              {eta !== null &&
                " · " +
                  (organizer ? "ETA " : "ETA about ") +
                  eta +
                  " min" +
                  (review ? about(review.eta) : "")}
            </small>
          </span>
          <strong className="sum">₹{total}</strong>
        </div>
        {organizer && (open || status === "REVIEW") && (
          <button
            key={review?.stage ?? status}
            className="primary"
            disabled={busy || !group.total || group.problems.length > 0}
            onClick={control.advance}
          >
            {!review
              ? open
                ? "Lock and review"
                : "Continue review"
              : review.stage === "REVIEW"
                ? "Confirm items · ₹" + total
                : review.stage === "EXTRA"
                  ? (total > 2000
                      ? "Confirm above ₹2,000 · ₹"
                      : "Confirm over budget · ₹") + total
                  : retry
                    ? "Retry same placement"
                    : "Place order · ₹" + total}
          </button>
        )}
        {organizer && group.order && (
          <button className="primary" onClick={track}>
            Track in Orders
          </button>
        )}
        {!organizer && open && (
          <small>Only {host} can review and place this order.</small>
        )}
        <small>Simulated orders · No payment taken</small>
      </div>
    </Shell>
  );
}
