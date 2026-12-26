# Streaming Genie

## Provider

Use one server-side configuration in the API process or ignored `.env.local`. Never use a Vite-prefixed key. No provider means chat returns HTTP 503. If a configured provider fails, the turn continues without it. See [When the model fails](#when-the-model-fails).

- For Groq set `GENIE_PROVIDER=groq`, `GENIE_MODEL=openai/gpt-oss-120b` and a server-only `GROQ_API_KEY`. Leave `GENIE_LOCAL_URL` unset for hosted use. See [live evidence and quotas](08B.md).
- For OpenAI Chat Completions set `GENIE_PROVIDER=openai` and `OPENAI_API_KEY`. The default model is `gpt-4.1-mini`. Set `GENIE_MODEL` to override it. A hosted provider receives the user's message and up to four abbreviated previous messages and the names, prices and spice levels of the shown dishes. Treat dietary requests as personal data. Never paste secrets.
- For a local OpenAI-compatible server set `GENIE_LOCAL_URL=http://127.0.0.1:38821/v1`. The default model alias is `twiggy-local`. This setting takes priority and suppresses the cloud key. The server must support JSON Schema output. Redirects are rejected.

The local verification used llama.cpp b13665 and Qwen2.5-1.5B-Instruct Q4_K_M. The Windows example assumes a verified runtime and model already present in ignored `build/genie-local`. They are not npm dependencies or Git assets. In a dedicated PowerShell terminal at the repository root run

```powershell
.\build\genie-local\runtime\llama-server.exe -m .\build\genie-local\model.gguf --host 127.0.0.1 --port 38821 -t 4 -c 4096 -np 1 --alias twiggy-local --no-webui --log-disable
```

In the API terminal run

```powershell
$env:GENIE_LOCAL_URL = "http://127.0.0.1:38821/v1"
npm run dev:api
```

Start `npm run dev:web` separately. Use the same environment setting for live tests. Searches cover every venue taking orders and label those outside their listed IST hours. The integration harness uses a fixed lunch hour for reproducibility.

## Conversation

POST `/api/chat` with the browser cookie and X-Twiggy header or a trusted session bearer and JSON containing only `message` (1–600 trimmed characters, 8 KB request cap). The client reads newline-delimited JSON events. Tool events report names and success flags. Answer events contain verified facts, optional picks, active limits and an optional tracked order ID. A delta event carries the checked comment under the cards. Error events omit internal details. Done ends a completed stream and names the planner: `model`, `fallback` or `rules`. A disconnect can interrupt the response after a write. Refresh before retrying a cart operation.

Explicit cart and checkout commands use deterministic routing. For discovery the Vercel AI SDK requests a structured plan. The policy validates literal search terms, carries constraints and asks for missing details. The official MCP client talks to the existing authenticated HTTP endpoint on the actual loopback port or the configured public origin. The client never builds a destination from incoming headers. The MCP layer merges saved preferences again on every call. Chat cannot edit saved preferences. Model-selected actions alone never authorize a write. Cart edits require explicit commands and an observed item. The browser resolves “where is my order?” and “cancel that order” to the currently displayed receipt ID. Otherwise cancellation needs an explicit order ID.

## How Genie talks

Code writes the line above the cards. It states the count, the dish, the city and every active limit, and it always states refusals, conflicts and paused searches itself. When the model planned the turn, a second call may add one or two sentences under the cards. A turn that rules handled, such as “make it two” or “show more”, uses no model at all.

The planner sees the last four requests and the shown list. Beyond a dish, restaurant or cuisine it may return four hints, and code decides what each one can do:

- **ideas** for a mood or craving: up to two dish names. One is used only if the catalogue has it under every current filter.
- **like** and **change**, as in “the second one but cheaper”: tightens the price or spice limit from that shown dish. It never loosens one.
- **other**, as in “something else”: drops the dish name and leaves out dishes already shown. Every other limit stays.
- **compare**: answers from the prices and spice levels of the shown cards.

The comment call receives the request, recent turns, the diet and the ID, name, price and spice level of up to six shown dishes. It never receives restaurants, descriptions, allergens, tool output or credentials. The model returns sentences that name a dish by ID and leave places such as `{price}` for code to fill in. `backend/genie/reply.ts` refuses the whole comment if any check fails: an unknown dish, a price, restaurant, quantity or availability that belongs to another dish, a false “cheapest” or “milder”, a stray number, any claim about allergens, safety, delivery or ratings, any mention of the cart, ordering or approval, or more than one question. A fixed line then takes its place and the log records `"reply":"template"` with the `rule`, never the text. Descriptions of taste, such as “comforting”, are the model's opinion and are not checked.

The allergen notice is shown with the cards instead of in every reply, and the review carries its own. Allergy conflicts, unverified allergens and checkout warnings still appear in the reply itself. Cross-contact is unknown.

## Ordering in one turn

“Chicken biryani for two” or “Order me a paneer biryani under ₹300” searches, adds the best match and ends at the review, all in one turn. Nothing is placed: the reply asks, and only the user's own typed “Yes” or tap in the browser approves it.

How Genie decides (`backend/genie/intent.ts` and `backend/genie/request.ts`, used by `turn.ts`):

| The message                                                                                           | Genie                                                                                                 |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Asks, browses or compares: “show me”, “options”, “which is cheapest?”                                 | Answers. The cart is never changed.                                                                   |
| Clearly orders: “order”, “get me”, “mangwa do”                                                        | Prepares a review, if the dish or an explicit “you choose” is there.                                  |
| Asks for food directly: “a dessert under 150”, “I want prawn curry”, “jain food, gluten free”         | The same. Other matches are shown as swaps.                                                           |
| Orders, but one thing is missing: a dish, the city, which of two                                      | Asks one short question. The answer continues the order. Saved preferences are never asked for again. |
| Too vague to choose by: “something nice”                                                              | Asks one question.                                                                                    |
| Talks about food: habits, past meals, other people, cravings, “maybe”, “tomorrow”, “what if”, “…, no” | Never changes the cart.                                                                               |
| Unclear, such as “sort me out with dinner”                                                            | Shows dishes with Add buttons and says how to order one.                                              |

A direct request counts only when code can read every word of it. One word that it does not know, such as “yesterday” or “loves”, and Genie shows dishes instead. That is why some odd but genuine requests need one more tap. The model never decides that something is an order: its `order` field is recorded in the schema and used for nothing.

One order holds one dish. “Two masala dosas and one medu vada” asks which to start with, because adding several dishes in one database transaction would need a new or changed MCP tool.

Diet, allergens, city, limits and opening hours filter first. The existing ranking then picks, or the cheapest, fastest, mildest, spiciest or best rated if asked. An open “dinner” or “lunch” never becomes a dessert. A named dish that is missing is never replaced: Genie says so and shows alternatives, and the user picks. If they change the limit instead, the search returns to the dish they named. Only “raise my budget to ₹400” or “no time limit” loosens a stated limit.

“For six” belongs to the shown list or to an order that waits for a detail. Once those portions are in the cart or ordered, the next request starts at one.

A cart that already has something is never cleared. The same restaurant needs “also” or “add”, or Genie asks. Another restaurant needs the switch button in the browser.

After a review, “make it two”, “something cheaper”, “less spicy”, “no dairy” or “keep it under ₹500” ends that review, checks the whole cart again and shows a new one. A swap prefers the same kind of dish and never moves from a vegetarian or egg dish to meat. If an edit fails, the cart stays as it was. If the add worked but the review failed, the reply says so and nothing is added again. “Order this” with a cart is always its review and never one more portion.

When a swap, “something cheaper” or more portions are not possible, Genie says so and shows a fresh review of the same cart. Exchanging a fresh review for a checkout cancels any earlier approval, on the server too.

The latest clear request about heat wins: “less spicy” ends an earlier “something spicy”. Diet, allergies, budget and delivery time are never loosened this way.

“Where is my order?” tracks the only active order, asks when there are several and says so when there is none. Asking whether an order can be cancelled cancels nothing.

## Examples

Use “Veg dosa for two in Bengaluru under ₹300 each”, “₹500 total”, “no dairy or peanuts”, “other options”, “why”, “add the first one”, “set D2118 to 3” or “remove D2118” with an actual displayed ID. Choose a restaurant by replying with its R-number. An ETA needs a city. Without saved coordinates it is approximate and assumes the city centre. All estimates are simulated. A budget without “each” applies to the total. A stated budget is a hard limit. The saved profile budget is a default: dishes over it rank last with a label, and ordering them needs one extra approval. Saved diet and allergens always apply. Safety constraints persist separately from profile preferences. Search terms and result cards are temporary.

The API permits 12 turns per session per minute, one active turn per session and eight process-wide. One turn permits two model calls (512 output tokens each on Groq, zero retries), up to four tool calls and a 45-second abort signal. MCP HTTP requests have a 12-second timeout. Session-digest keyed memory holds four 180-character messages, filters, the current picks, the IDs already shown and the last tracked order. At most 500 threads are retained. Idle entries expire after 30 minutes on subsequent requests. A cold start loses conversation context and displayed choices. User restrictions and pending clarifications reload from PostgreSQL before planning, even after session rotation. React retains ten turns in memory. Reloading restores the cookie session and cart while clearing visible chat turns.

## When the model fails

The model only proposes a search term, a restaurant or a cuisine. Restrictions, cart rules and approvals never depend on it. If planning returns 429 or another HTTP error, gives invalid output or takes longer than 12 seconds, the turn continues with a fixed parser. It reads the dish from a short word list and everything else from the same rules as before. It is less flexible with unusual wording. The comment is skipped. If only the comment fails, a fixed line replaces it. A closed browser request stops the turn and does not start a fallback.

Every fallback writes one log line with `"planner":"fallback"` and the reason (`429`, `timeout`, `401`, another HTTP code or `invalid_or_failed`), without any message text. With `GENIE_METRICS=1` every turn is logged with its planner. `rules` means that no model was needed. An evaluation must report model and fallback turns separately.

## When nothing matches

If no dish fits, or the requested dish contains an excluded allergen, nothing is added. The reply says why and shows up to three related dishes (`backend/genie/related.ts`), closest first: the same dish elsewhere if only the place was wrong, the same type of dish, the same main ingredient, then the same kitchen. Rice, breads and raita never stand in for a meal. Diet, allergens, city, prices, ETA, spice and ratings always stay.

If nothing related fits, Genie says so and offers “widen the search”, which looks at every meal under the same limits. Nothing is offered while a restriction is unresolved.

## Context and edits

Ask for a missing city, conflicting diet, unverified allergen or ambiguous item. Otherwise use an explicit item ID, ordinal or unique name. Additions check the current cart version and re-read the menu for the displayed dish, restaurant and price. “Make it two” sets a line quantity, “add two more” increments, “remove one” decrements and “remove it” deletes the line. An empty cart can still refine discovery by quantity. “Another option” and “show more” continue the same list. “Something cheaper” compares with the leading pick, or with the dish in the cart during a review. Try “restaurants rated at least 4.2, dish rating 4.5”.

“Swap the paneer for something less spicy” reads the cart, searches up to 20 eligible same-venue menu items within any stated limit, preferring one that keeps the cart inside the saved budget, and submits one atomic update. A cheaper swap works similarly. No suitable result leaves the cart intact. A failed or interrupted write requires a fresh cart check. Suspicious role and override instructions are refused. The planner has no authority to execute arbitrary tools.

A supported edit with a trailing constraint such as “add the second one, but no dairy” saves the restriction before editing. It compares the recommendation with the cart version before that change, then uses the new version and rechecks eligibility. An unknown allergen holds the edit. A swap under a budget checks the whole cart. Its relative spice request applies only to the replacement.

For hosting, budget for up to eight simultaneous agent turns per process, provider streams, MCP connections and database contention. The 45-second signal covers model and tool execution after session and policy loading. Configure proxy streaming timeouts accordingly. Rate limits and transient context are process-local. Multiple replicas need coordinated limits and session routing.

## Unverified exclusions

`backend/genie/exclusions.ts` reads what a message needs to avoid. It works on words and their place in the sentence, not on whole phrases:

- “Does not have”, “without”, “allergic to”, “makes me sick” and similar wording open an exclusion. Fillers, pauses and full stops from dictation do not close it before something is named.
- Ordinary words (verbs, pronouns, connectors, fillers) can never be an exclusion. Any other leftover word is asked about, never dropped.
- A positive mention (“I love peanuts”, “prawn curry”) adds nothing and removes nothing. A catalogue allergen with unclear intent (“what about peanuts?”) is asked about, and searches leave it out until the user answers.

`User.safety` stores open questions in `unresolved` and kept ones in `confirmed`. Genie asks about one at a time: “Do you need to avoid sesame?” The buttons and a typed yes or no call `POST /api/restrictions` with the exact term and the cart version. An answer to an old version, another term or another session is refused. A dictated answer is refused too. No clears that term only. Yes keeps it, or adds the exclusion when it is a catalogue allergen. A kept term ends only with “Remove this restriction” and one confirmation, or with a standalone correction such as `Correction: I am not allergic to sesame`. Every answer raises the cart version, so it ends an earlier checkout approval and cannot give a new one.

While a term is open or kept, search and menus work and a notice is shown. Adding, quantity edits, previews and orders are refused in chat, REST and MCP under the owner lock. Removing an item still works. Unclear diet, spice, price, time or rating limits also pause the search, because the filters themselves are unknown. No chat rule can establish ingredient or cross-contact safety. If an allergy is genuine, check directly with the restaurant.

Earlier versions stored fragments such as “have” or “in it”. Reading a session drops open terms made only of ordinary words and raises the cart version once. Real ingredients, uncertain words, kept terms and an over-long list stay.

## The dish list

A list has an ID and the cart version it was checked against. It stays usable while the cart changes in the same conversation or with the buttons on the same page. Card buttons call the versioned REST cart and send the list ID in `X-Twiggy-List`. The server moves the list to the next version only if the change was stored, started from the list's own version and named that list. Any other change, such as another tab, an MCP client, or a new diet, allergy or city, leaves it stale. A stale list cannot be added from and is never revived by a later edit. The header authorizes nothing.

- “Show the list again” and “I want to add something more” search again with the same filters.
- “Show more” reads the next page and leaves out every dish ID already shown under the same filters. It says so when nothing is left.
- Once the cart has a dish, matching dishes from that restaurant come first.

These commands use no model. Changing restaurants needs the user's own “yes” or button press in the browser. The browser then sends `switchRestaurant: true` with the cart version it asked about. The old cart is replaced and the new dish is checked in one transaction, so a refused dish leaves the old cart. MCP tools and chat cannot do this.

## Checkout boundary

React calls the existing REST preview, confirmation, extra confirmation (above ₹2,000 or over the saved budget) and placement endpoints. It compares the server's itemized review with current chat limits before enabling approval. PostgreSQL transactions enforce saved policy, ownership, expiry, exact snapshot, total and version. Each approval rotates the proof. “Order this” obtains a read-only quote, then the browser exchanges its non-authorizing reference for an itemized REST review. Only an exact affirmative composer submission (Yes, Yes I confirm, Yes place the order, Confirm the order, Go ahead or Place it, with limited punctuation) can advance a current review. Above ₹2,000 or over the saved budget a second separate reply is required. READY triggers placement in conversational mode. Other messages clear the review. The buttons use the same controller with a separate placement button. A lost response can be retried with the same proof. A stale checkout requires a fresh review. The UI displays the returned order ID and supports tracking and cancellation while PLACED.

External MCP checkout accepts a scoped confirmation ID. Genie forces `readOnly: true` on previews and rejects `place_order` in its tool adapter. Its planner has no placement action. The model receives neither authorization evidence nor raw tool output. Credentials cannot prove human presence. Broader load tests, public HTTPS verification and hosted-model evaluation remain pending.

## 07B.4 development log

Checkpoint review found that a draft affirmative could survive a manual review change and mixed edits could fall back to discovery. Codex added synchronous submission exclusion, clears pending affirmative drafts on new actions and checks session changes before continuing placement. The React suite races a button with duplicate submits and checks for a single approval stage.

Codex extended update_cart to prevent a failed substitution leaving a partially edited cart. Five existing “make it two” cases exposed an empty-cart routing error. A version-zero cart now uses discovery and an existing cart is checked before deciding whether to edit. The isolated React suite exercises manual and conversational placement with a simulated planner.

A bounded local Qwen2.5-1.5B-Instruct Q4_K_M run over the full isolated catalogue used “Find vegetarian Mysore Masala Dosa in Bengaluru” and “Make it two, no peanuts” (search_dishes twice). The second plan repeated the earlier dish name. Literal validation and conversation state retained the intended dish. “Add the second one.” used view_cart, get_menu and add_to_cart. “What is in my cart?” used view_cart and confirmed two D2114 for ₹544. A fresh session asked “Find dosa” and received a city question. “I'm allergic to sesame” paused recommendations without tools. These English examples mix model planning and deterministic routing. They establish no hosted accuracy rate.

## 07B.3 development log

Codex reused the existing owner lock and session rotation for guest registration and login. A bounded address book keeps selection atomic with cart version changes. The existing checkout digest now binds delivery snapshots. Rating filters run before pagination. Isolated tests use simulated planning and an injectable lifecycle clock.

## 07B.2 development log

Codex extended session creation for evaluator profiles, separated saved preferences from dish filters, reused transactional checkout for MCP and added SDK and PostgreSQL regression checks.

During checkpoint review Codex added a batch limit test and extended the rollback-only SDK checks. Local PostgreSQL 18 verification covered all four diets, rejected both missing and false high-value approval, and confirmed that a Genie quote leaves an existing MCP grant usable. Two concurrent attempts using one grant created one order.

## 07B development log

Codex reviewed durable restrictions and scoped authentication, corrected MCP restaurant search to respect the active chat city and added a regression test. The user corrected the Vite proxy to match only `/api` and its descendants so Vite serves `/api.ts` directly. HTTP checks confirmed routing. The user reported a narrow desktop layout, broken wrapping, misplaced retry controls, an undersized chat input and failed session initialization. Recheck session creation after migration and address layout in the frontend phase.

## Evaluation

- `npm run eval` plays all 40 supplied intents end to end against a local database, with a simulated planner or the real Groq model. See [Evaluation](evaluation.md) for the scoring rules.
- `npm run test:agent` runs the 40 intent rows with a mock planner, real HTTP MCP and the catalogue in memory, plus focused policy, commerce and transport checks. It measures invariants, not the model.
- `npm run test:mcp` exercises all 13 tools in a rollback-only transaction.
- `npm run test:genie` requires a real provider and verifies discovery, a filtered follow-up, a cart addition, a read-only quote and removal. It also verifies four blocked requests without inference or tool calls, then a live search after an explicit correction.
- `npm run test:ui` mounts the React application in Happy DOM and uses the configured model and real HTTP endpoints for discovery, a quantity edit, both approvals, a single placement, tracking and cancellation. It does not test browser layout.

The opt-in integration commands use the direct Twiggy database, one outer transaction and rollback. They never migrate or reseed. A hosted model can incur usage charges.
