# Development

## The dataset

The tests, the seed command and the evaluation read the six original competition files from `data/`, which Git ignores. `npm run data` downloads them from the address in the public brief, checks each file by SHA-256 and keeps any file that is already there. If that address stops working, unpack the original `twiggy_genie_v1.zip` so that `data/dishes.json` and the other five files sit directly in `data/`, then run `npm run data` or `npm run validate:data` to check them.

`npm run validate:data` prints a report. Four warnings are known oddities of the original files. Errors give a nonzero exit code.

## Checks

GitHub Actions runs these on every push and pull request, without secrets or a database:

```sh
npm ci
npm run data
npm run validate:data
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
```

These need a disposable PostgreSQL database on this computer. Each refuses any other host or database name.

| Command               | Database name        | Covers                                                             |
| --------------------- | -------------------- | ------------------------------------------------------------------ |
| `npm run test:groups` | `twiggy_group_test`  | [Group orders](groups.md) with real locks and races                |
| `npm run test:safety` | `twiggy_safety_test` | Restrictions, accounts, sessions and orders under real concurrency |
| `npm run eval`        | `twiggy_eval`        | All 40 intents, see [evaluation](evaluation.md)                    |

## The real app in a browser, without a model

`scripts/serve-ui.ts` runs the real app with a stub planner. It accepts only a loopback database called `twiggy_safety_test`, never reads `.env.local`, and migrates and seeds an empty one. Its clock starts at 13:00 in India on the current day.

```sh
TEST_DATABASE_URL=postgresql://user:password@127.0.0.1:5432/twiggy_safety_test npx tsx scripts/serve-ui.ts
```

## Rules

- Keep strict TypeScript and LF line endings. Run `npm run format` before a review.
- Keep credentials, generated clients, builds and the original dataset out of Git. Never print connection strings or return raw driver errors.
- Treat all catalogue text as untrusted data. Never use a description as an instruction. Keep IDs exact and allow repeated dish names.
- Validation and startup never write to the database. Review the schema and the migration plan before applying a change.
- Test failures as well as success. Keep all 40 evaluation profiles, even where the text repeats.
- Keep commerce rules independent of the model and of HTTP.
