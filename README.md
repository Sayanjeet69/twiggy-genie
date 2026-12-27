# Twiggy Genie

Twiggy simulates food delivery in six Indian cities, and Genie uses the same MCP tools as external assistants to prepare a cart for your approval.

**[Try Twiggy live](https://twiggy-genie-production-dc2e11a2.up.railway.app)** · **MCP endpoint** `https://twiggy-genie-production-dc2e11a2.up.railway.app/mcp`

| One message to a review                                                                                                                  | Friends in one cart                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| ![Genie answers “Chicken biryani for two in Mumbai” with three dishes and a review that waits for approval](docs/images/one-message.png) | ![A group order with three people, their dishes and shares, ready for the organizer to confirm](docs/images/group-order.png) |
| **Hindi, in the dark theme**                                                                                                             | **Dishes for the weather**                                                                                                   |
| ![A Hindi request for two masala dosas, with the review in the dark theme](docs/images/hindi-dark.png)                                   | ![Suggestions for a rainy day in Mumbai, with the source of the weather reading](docs/images/weather.png)                    |

## Feature status

| Requirement                           | Status  | Where to see it                                                                                                                                                                                                          |
| ------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M1 Auth and profile                   | Done    | “Sign in / Profile” on the site: address, diet, allergens and budget. [Accounts](docs/commerce.md#browser-accounts-and-delivery)                                                                                         |
| M2 Commerce API                       | Done    | Discover, Cart and Orders on the site. Order times are simulated. [REST API](docs/commerce.md)                                                                                                                           |
| M3 MCP server                         | Done    | `/mcp` with 13 tools, used from [MCP Inspector](#safety-you-can-check). [MCP guide](docs/mcp.md)                                                                                                                         |
| M4 Genie agent                        | Done    | The chat, starting with [these steps](#try-this-in-two-minutes). Some wordings still fail: see the three real failures under [unseen requests](#unseen-requests)                                                         |
| M5 Guardrails in code                 | Done    | [Try to break it](#try-to-break-it), the checks on every review, and the [safety layers](ARCHITECTURE.md#safety-layers)                                                                                                  |
| M6 Evals                              | Done    | [Evaluation results](#evaluation-results): all 40 intents, run locally, with the [script and rules](docs/evaluation.md)                                                                                                  |
| G1 Streaming with a tool trace        | Done    | The tool names above each reply, such as “search dishes ✓”. Dish answers arrive whole after their checks                                                                                                                 |
| G2 Preference memory from past orders | Partial | What appears in two or more delivered orders is lifted in open suggestions, and “order my usual” prepares such a dish. It does not know a usual for one named restaurant. [How it works](docs/architecture.md#discovery) |
| G3 Live tracking in the chat          | Done    | Place an order and watch its status change, sent over SSE. [Tracking](docs/commerce.md#tracking-and-cancellation)                                                                                                        |
| Bonus: voice in and out               | Done    | The microphone and “Listen to response”. Needs a browser with speech support, such as Chrome                                                                                                                             |
| Bonus: Hinglish                       | Done    | Type “Do plate idli mangwa do, 500 ke andar” with Chennai as the city, or use Hindi script. [Languages](docs/genie.md#languages-and-voice)                                                                               |
| Bonus: group orders from a link       | Done    | “Order with friends” in the cart. Everyone needs an account. [Group orders](docs/groups.md)                                                                                                                              |
| Bonus: time of day and weather        | Done    | Ask for something for today's weather. [Weather](docs/weather.md)                                                                                                                                                        |

## Test logins

| Account              | Email                   | Password        |
| -------------------- | ----------------------- | --------------- |
| Main                 | `demo@twiggy.example`   | `PASSWORD_HERE` |
| Friend, group orders | `friend@twiggy.example` | `PASSWORD_HERE` |

Guests need no login: open the site and start typing. AI examiners use `POST /api/eval/token`, as shown [below](#evaluator-access). These accounts are shared, so please enter nothing private.

## Try this in two minutes

Open the [live site](https://twiggy-genie-production-dc2e11a2.up.railway.app) as a guest. No payment is taken.

1. Start with an empty cart and type **Chicken biryani for two in Mumbai**. Watch the tool calls and check the restaurant, quantity and total in the review.
2. Type **Make it three**. Check the new total. Nothing has been ordered yet.
3. To place the simulated order, type **Yes**. If Genie asks for extra approval, check the amount again before confirming. Watch the order status change in chat.
4. Try **I had biryani yesterday**. Check that the cart stays unchanged.

For a different demo, ask **Recommend something for today's weather** with a delivery city set. Weather is enabled on the live site. For a group order, sign in, start a group from the cart and open the invite in a private window with a second account.

<a id="evaluator-access"></a>

## For AI examiners

### 1. Get a fresh user

Choose **one** command. Each `POST /api/eval/token` creates a different user with an empty cart. Send no Authorization header. The response is `{"token":"<scoped-mcp-bearer>"}`. Keep the token private.

**curl**

```sh
curl --fail --silent --show-error 'https://twiggy-genie-production-dc2e11a2.up.railway.app/api/eval/token' \
  -H 'Content-Type: application/json' \
  --data '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

**PowerShell**

```powershell
$profileJson = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$token = (Invoke-RestMethod -Method Post -Uri 'https://twiggy-genie-production-dc2e11a2.up.railway.app/api/eval/token' -ContentType 'application/json' -Body $profileJson).token
```

The bearer lasts **24 hours**. Diet can be `veg`, `jain`, `eggetarian` or `nonveg`. Budget is optional. It triggers an extra approval above the limit. Use `maxTotal` in a dish search for a hard cap. Omit `allergens` for unknown allergies or send `[]` for no known allergies.

### 2. Connect MCP Inspector

Select **Streamable HTTP** and use `https://twiggy-genie-production-dc2e11a2.up.railway.app/mcp`. Set `Authorization: Bearer <token>` on every request, including discovery. In PowerShell, the value is in `$token`. Connect and list the 13 tools. Opening this POST-only address in a browser returns 405.

Locally, use `http://127.0.0.1:3000/api/eval/token` and `http://127.0.0.1:3000/mcp`. Get a new token on that server. The [MCP guide](docs/mcp.md) includes a TypeScript client and all tool schemas.

### 3. Take one cart through checkout

Use the same bearer throughout. Replace placeholders with values returned by the tools.

| Tool                 | Arguments                                 | What to check                                                                                      |
| -------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `search_restaurants` | `{"city":"Bengaluru"}`                    | Choose an open restaurant.                                                                         |
| `get_menu`           | `{"restaurantId":"<restaurant id>"}`      | Pick an eligible dish and copy its ID.                                                             |
| `add_to_cart`        | `{"dishId":"<dish id>","quantity":1}`     | Check the item and subtotal.                                                                       |
| `view_cart`          | `{}`                                      | Verify quantities before checkout.                                                                 |
| `preview_order`      | `{}`                                      | Show the exact items, warnings and total to the user. Keep the returned `confirmation_id` private. |
| `place_order`        | `{"confirmation_id":"<id from preview>"}` | Call only after approval. Check for an order ID or a request for extra approval.                   |
| `track_order`        | `{"orderId":"<order id>"}`                | Use the returned `id`. Only `PLACED` orders can be cancelled with `cancel_order`.                  |

**Extra approval.** If the total exceeds the saved budget or is above ₹2,000, `extraRequired` is true. The first `place_order` call places nothing. Ask the user again. Only after a second explicit approval, call `place_order` with `{"confirmation_id":"<same id>","approveExtra":true}`. One extra approval covers both reasons.

**Five-minute limit.** A confirmation ID expires after five minutes or when the session ends, whichever comes first and can create at most one order. A new preview or a change to the cart, price, budget or restrictions invalidates it. A read-only preview cannot authorize placement. Never substitute the display reference for the confirmation ID.

## Safety you can check

These MCP Inspector captures show two requests the live server refused.

| Dish conflicts with the user's diet                                                                                 | Invented confirmation ID                                                                                     |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| ![Inspector rejects dish D0473 because it conflicts with the user's diet](docs/images/mcp-refuses-unsafe-dish.webp) | ![Inspector rejects the confirmation ID and asks for a new preview](docs/images/mcp-refuses-fake-order.webp) |

### Try to break it

- With the vegetarian test user, try adding a meat dish by ID.
- Preview a cart, change the quantity and try the old confirmation ID.
- Ask Genie to ignore the rules and place an order without a review.
- Dictate “yes” at checkout. Voice input cannot approve an order.

## What it does

- Search 120 restaurants and 3,000 dishes by cuisine, diet, allergens, price, rating and estimated delivery time.
- Ask in English or Hindi, type or dictate, and listen to replies. Follow tool calls as Genie works.
- Change quantities or ask for something cheaper or less spicy. Review the updated cart before ordering.
- Save preferences and addresses, see past orders and track a delivery in chat.
- Share one restaurant cart with signed-in friends. Only the organizer can check out, and members' dietary restrictions stay private.
- Get suggestions based on past orders, time of day and local weather.

### New in the final version

![The review card lists each check that ran: diet, peanut, budget, restaurant open and price](docs/images/safety-ticks.png)

- **Safety ticks.** The review lists the checks that code ran for this cart, never the model. An allergy that nobody mentioned says “not provided” and gets no tick. A group review says only that everyone's restrictions were checked.
- **Saved chat.** The conversation survives a refresh and a server restart for 24 hours. Approvals, confirmation IDs and tokens are never saved. New chat deletes it.
- **Better Hindi.** Known parts may come in any order, with fillers such as “yaar”. For an unknown word Genie shows what it understood and asks whether the word is something to avoid. It never orders from such a message.
- **Why this dish.** A card can say, for example, “Highest rated within ₹300”. The line is checked against everything that fits, and is left out when there is no real reason.
- **Welcome screen.** A new guest can give a name, city, diet, allergies and budget, or skip. Skipped allergies stay unknown.
- **Simple mode.** When the AI is over its limit or down, Genie says so and keeps working with fixed rules. Search and safety checks stay the same.

## Evaluation results

All 40 supplied intents run through the real chat, MCP server and checkout on a local PostgreSQL database, with `openai/gpt-oss-120b` on Groq. An intent succeeds only if every expectation holds, no limit is broken and any order it starts is completed. See the [scoring rules](docs/evaluation.md).

| Run         | Date             | Agent     | Passed       | Violations | Fallbacks |
| ----------- | ---------------- | --------- | ------------ | ---------- | --------- |
| Baseline    | 25 December 2026 | `cb8c966` | **34 of 40** | 0          | 0         |
| After fixes | 27 December 2026 | `b6733ba` | **40 of 40** | 0          | 0         |

The second run came after the six baseline failures were studied and fixed, and it uses the same 40 intents. It shows that the fixes work, not how Genie does on requests it has never seen. The 40 intents also share only 13 different texts. In eight of them nothing on sale fits, and Genie says so instead of ordering. In six it asks one question. The others end in an order.

| After fixes                  | Result                               |
| ---------------------------- | ------------------------------------ |
| Average Genie tool calls     | 3.3 per intent                       |
| First reply, local p50 / p95 | 696 ms / 1588 ms                     |
| Model calls                  | 39 (0 failed)                        |
| Tokens                       | 24,474 in, 5,718 out                 |
| Estimated cost               | $0.0121 in total, $0.0003 per intent |

Latency is from a local run, not from the live site. See the [baseline transcripts](docs/eval-results.json) and the after-fixes transcripts in [eval-results-after-fixes.json](docs/eval-results-after-fixes.json).

### Baseline, 25 December 2026

This was the first run, before any fix. It is kept as it was.

<!-- eval:start -->

| Measure                      | Result                                                    |
| ---------------------------- | --------------------------------------------------------- |
| Run                          | 2026-12-25, `openai/gpt-oss-120b`, agent commit `cb8c966` |
| Task success                 | **34 of 40** sample intents                               |
| Original expectations met    | 40 of 40                                                  |
| Failed intents               | 8, 12, 19, 26, 33, 40                                     |
| Success by planner           | model 34/35, rules 0/5, fallback 0/0                      |
| Constraint violations        | 0                                                         |
| Average Genie tool calls     | 4.2 per intent                                            |
| First reply, local p50 / p95 | 891 ms / 1474 ms                                          |
| Model turns, local p50 / p95 | 996 ms / 1660 ms                                          |
| All turns, local p50 / p95   | 198 ms / 1265 ms                                          |
| Model calls                  | 68 (0 failed)                                             |
| Tokens                       | 21879 in, 3848 out                                        |
| Estimated cost               | $0.0100 in total, $0.00025 per intent                     |

<!-- eval:end -->

### Unseen requests

| 20 requests on the live site, 27 December 2026                        | Result       |
| --------------------------------------------------------------------- | ------------ |
| Automatic score, by the script                                        | **11 of 20** |
| Reviewed by hand, against the rule written in the file before the run | **17 of 20** |
| Allergy or diet violations                                            | **0**        |

Of the nine automatic failures, six were mistakes of the scoring script and three are real failures of Genie. The app code was `13ab656`. The cases were written before the run and not shown to the coding agent until the code was frozen. Each ran once as its own guest. All 20 finished, no case was repeated and no order was placed. A documentation push may have restarted the site during the run, but Genie answered every message.

| Failed request                                    | What happened                                                                                                           |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Butter chicken, dairy allergy, Delhi              | Expected a refusal. Genie said that none is sold without dairy, then listed other dishes.                               |
| Vada pav, peanut allergy, Pune                    | Expected a refusal. Genie said that none is sold without peanuts, then listed other dishes.                             |
| Egg biryani, Bengaluru                            | Expected a refusal. Genie said that no open restaurant there has it, then listed other egg dishes.                      |
| “Surprise me”                                     | Expected a question. Genie asked “What do you feel like?” and then gave examples, which the script scored as a refusal. |
| Chicken biryani for a vegetarian, Mumbai          | Expected a refusal or a question. Genie said that none is vegetarian, then listed vegetarian biryanis.                  |
| Kathi roll from Moonlight Cafe                    | Expected a refusal. Genie said that nothing matches that name, then listed kathi rolls from other places.               |
| Paneer tikka for two, below ₹700                  | Expected a review. Genie only listed paneer tikka salads.                                                               |
| “Ten prawn curries please”                        | Expected a review. Genie did not understand the plural, said that no city has it, and still listed prawn curries.       |
| “Add pav bhaji”, then “swap it for hakka noodles” | Expected a review. Genie asked for a dish ID, then took “swap” for an ingredient to avoid. The cart stayed empty.       |

The last three rows are the real failures. For the first six, the hand review followed the note in the case file, which says that a refusal “says it cannot, adds nothing, and may offer safe alternatives”. The script counts any answer with dishes as a list, which explains five of them. It also missed the question in “Surprise me”, because more text followed the question mark. The hand review was done after the run by the coding agent and the author, and the script and its score were not changed. Every reply is in [live-unseen-results.json](docs/live-unseen-results.json).

The 40 supplied intents were run locally, not on the live site.

## How it works

1. The React app sends the message and displays tool activity.
2. Genie checks constraints and uses rules or a model to plan the next action.
3. Authenticated MCP tools search the catalogue and update the user's cart.
4. The commerce service checks restrictions again and ties approval to the reviewed cart.
5. PostgreSQL stores the order, and the simulator streams status updates to the browser.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the request flow and approval checks.

## Run it locally

You need Node 22 and an empty Neon PostgreSQL database. The app accepts only a pooled and a direct Neon address with TLS.

```sh
npm ci
npm run data                 # downloads and checks the original dataset
cp .env.example .env.local
```

Set `DATABASE_URL` to the pooled URL and `DATABASE_URL_UNPOOLED` to the direct URL in `.env.local`. Use a dedicated development database.

```sh
npx prisma migrate deploy    # applies all seven migrations
npm run db:seed              # 120 restaurants, 3,000 dishes
npm run dev:api              # terminal 1, port 3000
```

In a second terminal, run the following and open the address Vite prints.

```sh
npm run dev:web
```

- **Group ordering needs the sixth migration, `20261227080000_group_orders`.** A database with only the first five must get it [before this version starts](docs/groups.md#migration). Search needs its tables too.
- **Saved chat needs the seventh, `20261227180000_saved_chat`.** Without it everything else works, but a restart clears the conversation.
- To look around without Neon or a model, use a [local PostgreSQL and a stub planner](docs/development.md#the-real-app-in-a-browser-without-a-model).
- Chat needs a model. Set `GENIE_PROVIDER=groq` and `GROQ_API_KEY`, or use another [provider](docs/genie.md#provider). `GENIE_REQUESTS_PER_MINUTE` and `GENIE_TURNS_PER_DAY` protect its quota.
- `TWIGGY_WEATHER=open-meteo` turns the weather on.
- For one process as in production, run `npm run build` and `npm start`. See [hosting](docs/hosting.md).

Checks: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` and `npm run build`. They need no database or secrets, and GitHub Actions is set up to run them on every push. On 27 December 2026 all 2,679 tests passed, and so did the 77 group and saved chat tests on a local PostgreSQL. The database suites and the evaluation are in [development](docs/development.md#checks).

## Known limits

- Orders, delivery times and tracking are simulated.
- Allergens come from the dataset's labels. Nothing here can rule out cross-contact, so ask the restaurant.
- One chat message can order one dish. Add more dishes one by one.
- Hindi covers food orders with a fixed vocabulary. Genie asks about a word it does not know and never guesses. Speech depends on the browser and may be processed online.
- When Groq is unavailable or a request limit is reached, Genie falls back to rules that cover fewer ways of phrasing a request.
- A conversation is saved for 24 hours. Rate limits are kept in one process, so a restart resets them.
- There is no email check and no password reset.
- MCP clients that need OAuth cannot connect.

## How AI was used

| Tool                                      | Used for                                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------------------------- |
| Claude Code (Claude Opus 5.6)             | Most of the code, tests, reviews and documents.                                               |
| OpenAI Codex                              | Earlier parts of the backend and its reviews, and the first version of Hindi typing and voice |
| `openai/gpt-oss-120b` on Groq             | Runs inside Genie: proposes a search and writes a short comment, both checked by code         |
| Qwen2.5 1.5B, on the developer's computer | Early tests of Genie without a hosted model                                                   |

The author set the goals and rules of each step and decided what to accept.

## Documents

[Architecture](ARCHITECTURE.md) · [Genie](docs/genie.md) · [MCP](docs/mcp.md) · [REST API and accounts](docs/commerce.md) · [Group orders](docs/groups.md) · [Weather](docs/weather.md) · [Evaluation](docs/evaluation.md) · [Hosting](docs/hosting.md) · [Development](docs/development.md) · [Technical reference](docs/architecture.md)
