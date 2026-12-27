# Architecture

Twiggy is one Node process that serves the website, a REST API, an MCP server and Genie, the chat agent. PostgreSQL holds everything that matters. Details are in the [reference](docs/architecture.md).

```mermaid
flowchart TD
  Browser[Website: chat, cart, group cart] -->|cookie, REST| API[Commerce API]
  Browser -->|message| Genie
  Assistant[Any MCP assistant] -->|scoped token| MCP[MCP server, 13 tools]
  Genie -->|same tools, over HTTP| MCP
  Genie -.->|request text, shown dishes| Model[Hosted model]
  MCP --> Rules[Commerce rules and transactions]
  API --> Rules
  Rules --> DB[(PostgreSQL)]
  API --> Weather[Weather, optional]
  Genie --> Weather
```

The model sits on the dotted line. It returns a small plan, and code decides what to do with it. It cannot call a tool or change a cart.

## Why the confirmation ID lives in code

An order needs proof that someone saw exactly this cart. A model can be talked into anything, so the proof is not a sentence in a prompt. It is a random 256-bit value that `preview_order` creates and `place_order` demands.

- The database keeps only its digest, tied to the owner, the dishes, the prices, the total, the address and the cart version. Any change voids it. It works once and ends after five minutes.
- Placement checks everything again in one transaction, under a lock: the user, diet, allergens, prices, open restaurant and total.
- Above ₹2,000, or over the saved budget, the first `place_order` places nothing. It takes a second, separate approval.
- Genie never holds the value. Its tool adapter forces a read-only preview and refuses `place_order`. Only the user's own “Yes” or tap in the browser starts the approval.

## How Genie decides to ask or act

Code reads each message first. Cart commands, limits, allergies and approvals never reach the model as decisions. When a message needs a search, the model may propose a dish, a restaurant or a cuisine. Code checks each word against the message and the catalogue, then searches.

| Message                                        | What happens                                                    |
| ---------------------------------------------- | --------------------------------------------------------------- |
| “Chicken biryani for two in Mumbai”            | Adds the best match and shows a review. Nothing is ordered yet. |
| “Show me dosa”, “which is cheapest?”           | Answers. The cart stays as it is.                               |
| “I had biryani yesterday”                      | Shows dishes. The cart stays as it is.                          |
| “Something nice”, a missing city, two readings | Asks one question.                                              |
| A dish that is not sold there, or is not safe  | Says so and offers related safe dishes. Never swaps silently.   |
| An allergy that the catalogue has no label for | Asks, and blocks ordering until the user settles it.            |

A direct request acts only if code understands every word. Otherwise Genie shows dishes with buttons. That costs an extra tap now and then, and avoids unwanted cart changes. If the model is slow, over its limit or down, a fixed parser takes over with the same rules.

Hindi is translated in the browser by a fixed grammar. An unknown word never reaches the cart, because it could be an allergy. Genie shows what it understood and asks whether the word is something to avoid. After “No” it only shows dishes. If a negative or allergy word is not clearly tied to a known allergen, “No” is not offered.

## Safety layers

Each layer works without the ones above it.

1. **Input.** Requests that tell Genie to ignore rules are refused. Restaurant descriptions are left out of tool results and never reach the model.
2. **Search.** Diet, allergens, city, price, time and open restaurants filter before ranking, so an unsafe dish is not a candidate.
3. **Model output.** The comment under the cards is dropped if it has a wrong price or dish, or any claim about allergens or safety.
4. **Cart.** Every add checks the saved restrictions again, whether it comes from chat, a button or an outside assistant.
5. **Checkout.** The checks and the proof described above. The review lists the checks that ran, from code and never from the model.
6. **Identity.** Each token belongs to one user. The browser and MCP tokens are different, and an MCP token cannot approve in the browser.

The labels come from the dataset. They cannot show cross-contact, and every review says so.

## Group orders

Friends join through a link and add their own dishes to one shared cart. The link only lets people in. Only the organizer reviews and places the order, through the same checkout as a personal cart.

Food is treated as shared, so everyone's diet and allergies apply to every dish. A refused dish gets one neutral sentence, and nobody learns whose limit it was. The proof also covers each person's dishes and restrictions, so any change ends it. MCP tokens and Genie cannot touch a group. See [group orders](docs/groups.md).

**Group ordering needs the sixth migration, `20261227080000_group_orders`.** Apply it before starting this version. Search reads the new tables too, so the app does not work without them.

## Saved chat

The seventh migration, `20261227180000_saved_chat`, adds one table with one row per user. It keeps the conversation for 24 hours, through a refresh and a restart. Approvals, confirmation IDs and tokens are never saved, and an old list is checked again before use. New chat deletes the row. If saving fails, or the table is missing, chat works as before without it.

## Data model

```mermaid
erDiagram
  User ||--o| AuthSession : "signs in with"
  User ||--o| SavedChat : "talks in"
  User ||--o| Cart : owns
  Cart ||--o{ CartItem : holds
  Cart ||--o{ CheckoutConfirmation : "is approved by"
  CheckoutConfirmation ||--o| Order : creates
  Order ||--o{ OrderItem : contains
  Restaurant ||--o{ Dish : sells
  Restaurant ||--o{ Order : receives
  Restaurant |o--o{ GroupOrder : serves
  Dish ||--o{ CartItem : "is in"
  Dish ||--o{ OrderItem : "is in"
  Dish ||--o{ GroupContribution : "is in"
  User ||--o{ GroupOrder : organizes
  User ||--o{ GroupMember : "joins as"
  GroupOrder ||--o{ GroupMember : has
  GroupMember ||--o{ GroupContribution : adds
  GroupOrder |o--o| Order : becomes
```

An order cannot exist without the confirmation that created it, and a confirmation creates one order at most. Order items copy the name and price, so a later menu change does not rewrite history. Diet, allergens, budget and saved addresses are fields of `User`. The full definition is in [schema.prisma](database/schema.prisma).

## Weather

The server reads the current weather for a city centre from Open-Meteo, at most every 15 minutes, and only when `TWIGGY_WEATHER=open-meteo` is set. It moves suitable dishes up among those that already passed every limit. It never adds to the cart or affects checkout. Without a reading, Genie uses the time of day and says that it cannot check the weather. See [weather](docs/weather.md).

## Trade-offs

| Choice                                             | What we gained                                                        | What we gave up                                                    |
| -------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Code decides, and the model only suggests a search | A model mistake cannot change a cart, break a limit or place an order | Some ordinary wordings need another try or an extra tap            |
| A single-use confirmation ID for each exact cart   | Nothing is ordered that the user did not review                       | Every change needs a new review, and an ID ends after five minutes |
| One always-on process                              | Simple hosting, with streams and rate limits in memory                | No scaling to several instances without shared storage             |
| A fixed Hindi grammar in the browser               | No model guesses at an allergy, and it needs no AI requests           | A limited vocabulary, with a question for unknown words            |
| One dish for each chat request                     | Each cart change is small, checked and easy to follow                 | A meal of several dishes takes several messages                    |

## Limits of this design

Rate limits, live streams and the working copy of each chat are kept in the process, so Twiggy runs as one always-on instance. More instances would need shared storage for them. Ranking 3,000 dishes in memory is fast here. A much larger catalogue would need more of that work in SQL.
