# Group orders

Several signed-in people fill one shared cart. One of them, the organizer, reviews, approves and places a single simulated order from one restaurant to their own address. Payments, splitting the bill, several addresses or restaurants, chat and voting are out of scope. Genie has no group controls, and there is no group MCP tool.

## Who may do what

| Action                                             | Organizer | Friend               | Anyone else |
| -------------------------------------------------- | --------- | -------------------- | ----------- |
| See dishes, names, shares and the total            | yes       | yes                  | 404         |
| Add, change or remove their own dishes             | yes       | yes                  | 404         |
| Remove a dish or a person                          | yes       | no                   | 404         |
| Make, replace or turn off the link                 | yes       | no                   | 404         |
| Start over with another restaurant                 | yes       | no                   | 404         |
| Review, return to editing, approve, place, cancel  | yes       | no                   | 404         |
| Leave                                              | no        | yes, before a review | 404         |
| Delivery address, order ID, exact time, own budget | yes       | no                   | no          |

Every route needs the browser cookie of a registered account. Bearer and MCP credentials get 401 and guests get 403, so no assistant can join, change or place a group order.

| Route                               | Purpose                                                                                                                          |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/groups`                   | The caller’s own groups                                                                                                          |
| `POST /api/groups`                  | `{name, displayName}`. Returns the invitation secret once                                                                        |
| `POST /api/groups/invitation`       | `{invite}`. What the page shows before joining. Changes nothing                                                                  |
| `POST /api/groups/join`             | `{invite, displayName}`                                                                                                          |
| `GET /api/groups/:id`               | The shared view                                                                                                                  |
| `GET /api/groups/:id/menu`          | Dishes that suit everyone. `q`, `page`, `limit`                                                                                  |
| `PUT /api/groups/:id/items/:dishId` | `{quantity, seen}`. Always the caller’s own line. Zero removes it                                                                |
| `POST /api/groups/:id/:action`      | `review`, `reopen`, `cancel`, `leave`, `restaurant`, `invite`, `remove`, `removeItem`. `review` and `restaurant` need `revision` |
| `POST /api/groups/:id/checkout`     | `{action}` is `preview`, `confirm`, `extra` or `place`                                                                           |

## Invitations

The secret is 256 random bits. The database holds only a digest. The link carries it in the URL fragment, which browsers do not send to a server. The page takes it out of the address bar at once and keeps it in memory only, so it survives signing in but not a reload. It is sent in a request body, and nothing logs it.

A link works for two hours. The organizer can turn it off or replace it, which ends the old one. A group holds 15 people and lives for 12 hours. An organizer has at most five open groups. Each session may try 20 links a minute. A removed person cannot come back, not even with a new link. Someone who left can.

The link only lets a signed-in person join. It never approves or places anything.

## Shared food safety

All food is treated as shared, so the diet and allergies of every active member apply to every dish. That includes limits set in chat and an allergy that Genie is still asking about.

- A dish that breaks any limit is refused with “This dish doesn’t meet the group’s dietary requirements.” Nobody learns whose limit it is or which one.
- When someone joins or changes their profile, food already in the cart stays. It is flagged, and review and checkout stop until it is gone.
- If anyone has a limit that Twiggy cannot check, nothing can be added or ordered. Taking food away always works.
- If anyone has not declared allergies, everyone sees that. It is never read as “no allergies”.
- A person’s own price, spice and rating limits apply to their own dishes only.
- The organizer’s city, budget and hard limits decide for the whole order. Friends see only that a limit of the organizer was reached.

## Checkout

There is no second checkout. `checkout()` in `backend/commerce/service.ts` takes an optional group cart that supplies the combined lines, the merged restrictions and the facts to bind. Prices, availability, warnings, stages, the five-minute limit, the second approval above ₹2,000 or the saved budget, and order creation are the same code as for a personal cart.

`OPEN → REVIEW → PLACED`, or `CANCELLED`. Expiry is computed from the time, so no job is needed. During a review nobody can change dishes. Returning to editing ends every approval.

An approval is bound to the group, its revision, each person’s dishes, each person’s restrictions, the restaurant, the prices, the total, the address and the organizer’s session. Its digest names the group, so a personal approval, another group’s approval and an MCP confirmation are all useless here, and the reverse. Any change to the organizer’s own cart also ends it, because both share one version counter.

The personal cart of every member stays as it is. Only the organizer’s order history shows the order. It does not count towards their favourites. Who chose what stays readable in the group, with the prices that were paid.

## Races

Each change runs in one transaction. It locks the group row, then the carts of all members in user ID order, then the organizer’s or friend’s own session, then the catalogue rows in dish order. Every change to a person’s restrictions already takes that person’s cart lock, so none can slip in between the check and the order. A deadlock rolls back completely and is tried again, three times at most. No network call happens inside a transaction.

`revision` rises with each change to food or people. A review needs the current one. For a person’s own dish, `seen` is the quantity on their screen, so a double click counts once and two friends can still add at the same moment.

## In the browser

The page asks again every five seconds while the group is on screen, and every 15 when nothing changes or the order is on its way. It stops in a hidden tab and when the group is closed, and waits up to a minute after failures. Fifteen people on one network use about 180 of the 240 reads a minute that one address may make. If the answer to a placement is lost, the page looks for the order first. Otherwise the same proof can be sent again and finds or creates only one order.

## Limits

- In a group of two or three, people can guess whose restriction hides a dish. The page says so before joining.
- Friends see the delivery time rounded up to ten minutes, which still hints at the distance.
- The rate limits are kept in memory, as everywhere in Twiggy, so they hold for one server process.
- A display name is chosen freely. The organizer is marked, but a friend could use someone else’s name.
- Contributions stay in the database after the order. Nothing deletes them yet.

## Migration

`20261227080000_group_orders` adds three tables, two types and their indexes. It changes no existing table, column or row. It waits at most five seconds for a lock.

**Apply it before the new code starts.** Discovery reads orders without a group and fails without the new tables. The old code ignores them, so the reverse order of steps is safe:

1. Check that the target is the intended project, branch and database. Take a restorable backup or a Neon branch.
2. Check that exactly the five earlier migrations are recorded, and that no table is named `GroupOrder`, `GroupMember` or `GroupContribution`.
3. Note the row counts of the existing tables. Run `npx prisma migrate deploy` over the direct connection.
4. Compare the counts and check the three empty tables. Then deploy the code.

To go back, deploy the earlier code and leave the tables. Do not drop them once a group exists, because they hold who chose what.

## Evidence

`npm run test:groups` runs `tests/groups.db.ts` against a real local PostgreSQL. It refuses any address other than a loopback database named `twiggy_group_test`, and never reads `.env.local`.

```sh
TEST_DATABASE_URL=postgresql://user:password@127.0.0.1:5432/twiggy_group_test npm run test:groups
```

On 27 December 2026 the 72 scenarios passed. Protections were also broken on purpose, one at a time, to see a test fail. The group row lock and the restrictions in the approval are each covered by a second protection, so breaking only one of those changes nothing. The migration ran on a local database with 80 accounts, 52 orders and the full catalogue, and every existing row stayed the same.

Four separate browser sessions, the organizer, two friends and a stranger, went through joining, a dietary conflict, review, both approvals, placement, a lost answer, going offline, removal and cancellation, on desktop and phone sizes in both themes. All of it was local and simulated. The code, tests and this page were written with an AI assistant and await human review.
