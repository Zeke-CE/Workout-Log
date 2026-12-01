# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Failmr (https://failmr.com), a mobile-first workout log being moved toward a commercial product. The frontend is Vite + TypeScript with plain DOM code (no framework). Production runs on Supabase (email and password sign-in, Postgres, Edge Functions). The old Apps Script + Google Sheet backend is kept as an archive and as a build mode (see Status below).

- `index.html`: markup only. `src/main.ts` is the entry (fonts, `styles.css`, event wiring, startup).
- `src/`: the app, split by the old section markers. `config.ts` (`API_URL`, `REMOTE`), `constants.ts`, `data/bank.ts` (`BANK`, `MUSCLES`, `EQUIP`), `state.ts` (`S`, `D`, `session`, storage), `ops.ts` (`applyOp`, `act`, `reindex`, `ALL`/`BY`), `db.ts` (`api`, `sync`, `refresh`, sign-in), `calc.ts`, `csv.ts`, `sheet.ts`, `lib/dom.ts` (`$`, `h`, `say`), `lib/util.ts`, and `views/` (one file per tab plus `map`, `picker`, `tech`, `nav` with `setView`).
- `shared/`: code the page and the server both use, checked strictly (`shared/tsconfig.json`). `constants.ts` (`MUSCLES`, `FINE`, `EQUIP`, `MECHANICS`, `TECHNIQUES`, `SUB`, `RIRS`/`RIR_RE`, `FORMULA_START`, `MAX`, `ID`), `types.ts` (row shapes, `Op`), `validate.ts` (TS port of the `clean*` validators in `Code.gs`, same rules and messages). Imports inside `shared/` use `.ts` extensions so Deno (Supabase Edge Functions) can load them.
- `src/config.ts` picks the backend at build time: `VITE_BACKEND=supabase` → Supabase (`src/auth.ts`: email/password sign-in, confirmation and reset links, `callFunction`, delete account; data kept under `workoutlog.v7.*`), otherwise Apps Script (`workoutlog.v6.*`). Production builds Supabase mode through the committed `.env.production`; `VITE_BACKEND=apps-script` builds the old mode (the browser-only e2e build sets it).
- `supabase/`: the Supabase backend that will replace `Code.gs`. `migrations/` (schema, RLS, and explicit table grants: hosted projects grant `authenticated` nothing by default, so every new table needs its grants in a migration; `20261201020000_grants.sql` revokes first so the local stack matches and `tests/db` catches a missing one), `functions/sync`, `functions/feed` and `functions/account` (Deno Edge Functions, same request/response contract as `Code.gs`, validating with `shared/validate.ts`), `functions/_lib/server.ts` (auth, replies, table row ↔ page row). Local stack: `npx supabase start`, `npx supabase functions serve`, `npm run test:db`, `npm run test:e2e:supabase` (reads emails from Mailpit) (Docker must be running; Docker's CLI is at `~/.docker/bin`). Hosted project ref `fqvyfzsdomsyqujarser`.
- `scripts/sheet-import.ts`: copies the Google Sheet (CSV export, one file per tab) into Supabase, old profile name → account email. It reads rows with `Code.gs`'s own `*FromSheet` readers (loaded in a `vm` sandbox) and builds `row_key` with `shared/rows.ts` (as the `sync` function does), so a rerun adds nothing. `--dry-run`, `--verify` (counts per person and table, row_keys compared), `--set-email`. Prints counts only. The service-role key comes from the environment; the CSVs and the map stay outside the repo. Tested by `tests/db/import.test.ts` with an invented export in `tests/db/fixtures/sheet`.
- `backend/Code.gs`: a Google Apps Script web app bound to a Google Sheet, which serves as the database. `backend/appsscript.json` is its manifest (V8 runtime).

Hosting: Cloudflare Workers static assets (`wrangler.jsonc`, serves `dist/`) at https://failmr.com, built by Cloudflare on every push (branches get preview URLs). The old GitHub Pages URL is still deployed by CI with a "moved" notice (`#moved`, shown on `github.io` hosts). Never set a custom domain in GitHub Pages settings.

`README.md` has the deployment steps, the intensity-technique (sub-set) feature and its research citations, and the Sheet schema. Read it before changing either of those.

## Status and next steps

The migration plan is `~/.claude/plans/brainstorm-changing-backend-to-jazzy-stearns-of-6621d596-eced-42a5-a48e-ca703b370e02.md`. Done and merged:

1. Vite + TypeScript split, tests, CI, Cloudflare hosting at failmr.com (PRs #1, #2). The last single-file version is tagged `v1-single-file`.
2. `shared/` constants, types and validators, with the `Code.gs` parity test (#3).
3. Supabase schema, RLS, `sync`/`feed` Edge Functions, `tests/db` (#5).
4. Supabase Auth sign-in behind `VITE_BACKEND=supabase`, `account` function, `tests/e2e-supabase` (#6).
5. Sheet moved to Supabase and production switched (2026-12-01, #10, #11, #12). `scripts/sheet-import.ts` copied the three profiles with data into accounts made by the admin API (they set a password with "Forgot password?"); `--verify` showed nothing missing in any table. One profile with 2 rows was left out on purpose. The test account is `ZekeTest` (the owner's `+test` address) and holds a copy of the owner's training data. failmr.com builds Supabase mode from `.env.production`.

Hosted project (deployed 2026-11-30, PRs #7, #8): all three migrations pushed, `sync`/`feed`/`account` deployed, Auth URLs and email settings set, custom SMTP through Resend (`no-reply@failmr.com`, domain verified in Cloudflare DNS; the API key lives only in Supabase's SMTP settings). The user tested it end to end against the hosted project with `VITE_BACKEND=supabase npm run dev`: sign up, confirmation email, sign in, logging, reload, password reset all work. This folder is linked (`supabase/.temp/project-ref`). Deploy with `npx supabase db push --remote --yes` and `npx supabase functions deploy --remote --yes`: preview first with `db push --remote --dry-run`, and ask the user before each hosted change (the CLI and Claude Code's auto mode both refuse it otherwise). Security Advisor: `20261201030000_advisor.sql` revokes `rls_auto_enable()` (Supabase's, made when "Enable RLS on new tables automatically" was turned on) from anon/authenticated; the security-definer warnings on `handle_available`, `feed_sets`, `feed_week` and `move_replies` are expected (each says why in a `comment on function`).

Still to do for phase 5: a few days after the switch, re-export the Sheet and run `--verify` (an old open tab could still have written to it; rerun the import if anything is missing), then archive the Apps Script deployment (Manage deployments → Archive) and keep the Sheet as a read-only archive.

Next phases: 6 = launch hardening (CSP in `public/_headers`, rate limits, Sentry, nightly `pg_dump`, privacy policy/terms with a "not medical advice" line, Feed report/block, Supabase Pro, then turn on leaked password protection, which is Pro-only). 7 = incremental sync, PWA, kg/lb, Stripe (`profiles.plan`).

Open product questions: Feed scope for strangers (followers/groups and moderation).

RepDB (free tier, commercial in-app use with attribution) is fine as used: each browser fetches it from RepDB's GitHub at a pinned commit, and the footer credits it. Never serve RepDB data from our backend or a public endpoint (license term 3).

## Commands

Node 22 (`.node-version`). On this machine it is keg-only: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH` first.

```sh
npm run dev        # Vite dev server; uses the live API_URL unless .env.local has `VITE_API_URL=` (browser-only mode)
npm run check      # tsc + Vitest (tests/unit) + Playwright (tests/e2e, browser-only build)
npm run build      # dist/
cp backend/Code.gs /tmp/workout-log-Code.js && node --check /tmp/workout-log-Code.js   # backend syntax check
npm run test:db              # Supabase: needs Docker + `npx supabase start` + `npx supabase functions serve`
npm run test:e2e:supabase    # sign-in flow in Chrome against the local stack
```

### Environment notes (this machine)

- Docker Desktop's CLI is at `~/.docker/bin`; add it to `PATH` along with Node 22.
- Run Supabase CLI commands with `</dev/null`: without a terminal some of them (`migration new`, `stop`) wait for input forever. Write migration files by hand as `supabase/migrations/<yyyymmddhhmmss>_<name>.sql`.
- `supabase login` and `supabase link` need a real terminal (already done on this machine): ask the user to run them in the Terminal app, not with `!`.
- The Supabase CLI is an npm dev dependency (Homebrew can't install it: the Command Line Tools are older than macOS 26).
- Claude in Chrome doesn't work here; use Playwright with the installed Chrome (`channel: 'chrome'`).
- Cloudflare build settings: production deploy command `npx wrangler deploy`. Branch previews (`npx wrangler versions upload`) still fail on PRs; the cause isn't known yet (needs the build log from the dashboard). They don't block merging.
- Open every PR against `main`. A PR based on another PR's branch is closed by GitHub when that branch is merged and deleted.

`SpreadsheetApp`, `LockService`, `CacheService` and `PropertiesService` exist only inside Apps Script, so a backend change needs a real deployment test (the checklist is in README §5).

### Module rules

- ES modules can't assign another module's `let`. `S`, `D` and `session` are replaced through `setS`/`setD`/`setSession` (`state.ts`), and `justSaved` through `setJustSaved` (`views/feed.ts`). Mutating fields (`S.lifts = ...`) is fine anywhere.
- Modules import each other in cycles. That only works because module top levels just declare things: code that runs at startup goes in `main.ts` (for example `mountBuildPicker()`), never at the top level of another module.
- TypeScript is loose for now (`strict: false`, `$` returns `any`). Tighten file by file.

## Architecture

### Three modes, chosen at build time

`VITE_BACKEND=supabase` (set for production builds in `.env.production`) selects Supabase (`src/auth.ts`; sign-in by email and password; the Edge Functions via `callFunction`; device copies under `workoutlog.v7.*`). Otherwise `API_URL` in `src/config.ts` (overridable with `VITE_API_URL`) sets `REMOTE`. When it is empty, data lives in localStorage under `workoutlog.v5`, and first run seeds demo workouts and example history (`seed()`/`addExamples()`, marked `S.demo`; the example rows are never persisted). When it is set, the user signs in to a profile, and a per-profile copy is cached under `workoutlog.v6.*` as an offline copy. The committed `API_URL` is the live production `/exec` deployment.

### Every data change is an "op"

Frontend state is the global `S` (`lifts`, `bw`, `workouts`, `exercises`, `outbox`). The Train tab draft is `D`, and the Build tab state is `B`. All edits go through `act(...ops)`, which applies them with `applyOp`, persists them atomically with `commit` (rolled back on failure), pushes them to `S.outbox` in remote mode, and calls `sync()`.

Op types (`t`): `lifts`, `bw`, `workouts`, `exercise`, `delExercise`, `delDay`, and the Feed ops `post`, `delPost`, `react`, `comment`, `delComment`. **They are implemented three times**: `applyOp` in `src/ops.ts`, the `apply` table inside `sync()` in `Code.gs`, and the `apply` table in `supabase/functions/sync/index.ts`. A new op or a semantic change has to be made in all three. `tests/db/sync.test.ts` checks that the Supabase function ends in the same state as `applyOp`.

`sync()` sends at most 100 queued ops in a single POST. The server applies them and returns the profile's full data set. The client replaces `S` with that data and replays any ops queued during the request. Lift and body-weight rows are deduplicated by exact `JSON.stringify` match on both sides, so retries are idempotent. An op that fails validation comes back in `rejected` and is dropped. It does not block the rest of the queue.

### Data shapes are positional arrays

Lift rows are arrays: `LIFT_COLS = [date, workout, exercise, set, reps, weight, notes]`. A sub-set row appends `TECH_COLS = [sub, technique, rest_s, rom]` (11 values in total). A set with reps in reserve appends `rir` as a 12th value (`F`, `0`–`10` or a range like `1-2`), with the technique values blank on a straight set. A straight set without RIR stays 7 long. `liftRow()` in `src/constants.ts` and `cleanLift` in `Code.gs` build this one canonical shape, and the dedup check relies on it. In the Sheet, each row carries a leading `profile` column (`TABS` in `Code.gs` defines the headers). Changing a column order or length affects the dedup check, the CSV import/export (`toCsv`/`importCsv`), and `cleanLift`/`liftFromSheet` on the server. A workout's planned sub-sets are stored as JSON in the `techniques` column of `Workouts`.

### Backend specifics

- `doPost` dispatches on `req.action`, one of `signup`, `login` or `sync`. Auth uses a signed token (`tokenFor`/`whoIs`) whose secret is kept in Script Properties. Profiles store a salt and a passcode hash.
- `setup()` is safe to rerun. It creates or repairs headers and keeps existing rows, so new columns are added by extending `TABS` and running `setup`.
- All input passes through the `clean*`/`label` validators, which enforce the limits in `MAX`. Strings that start with `= + - @` are escaped (`FORMULA_START`) to prevent formula injection. The frontend applies the same check when it exports CSV.
- Apps Script can't import, so `Code.gs` keeps its own copies of the `shared/` constants and validators. `tests/unit/parity.test.ts` runs `Code.gs` in a sandbox and fails if any constant or any validator result/message differs, so change both together. It also checks that `XWALK` keys (`src/views/map.ts`) equal `FINE` and `TECH` keys equal `TECHNIQUES`. `FINE` is the list of exact muscles an added exercise stores (`ex.fine = [primary, secondary]`, the `Primary_muscles`/`Secondary_muscles` columns). Its muscle groups (`primary`/`secondary`) are derived from them by the form.

### Constraints

- POST requests to Apps Script are deliberately sent **without** `Content-Type: application/json`. That keeps them CORS-simple, since Apps Script cannot answer a preflight request. Do not add the header.
- Deploy the backend before the frontend: paste `Code.gs`, run `setup`, then use Manage deployments → Edit → New version to keep the same `/exec` URL. After that, deploy the frontend. An older backend rejects newer op shapes.
- `BANK` is the built-in exercise list, stored as compact tuples that index into `MUSCLES`/`EQUIP`. Custom exercises from the Sheet are merged over it by `reindex()`.
- Once RepDB loads, the picker lists RepDB's exercises instead of `BANK`. A `BANK` name is matched to RepDB through `fineFor` (a `REPDB_ALIAS` entry or an exact normalized name). `locked(name)` decides whether a built-in name can be added as the user's own exercise: it can't before RepDB loads, or when RepDB matches it. An unmatched one can be added, and the saved version replaces the built-in entry. `reindex`, `exerciseForm` and `importExercises` all follow this rule. To link a history name to RepDB without the user adding it, add it to `REPDB_ALIAS`.
- Feed (`vFeed`): posts are shared with every profile in the Sheet. They are not part of `S` in remote mode: `doPost`'s `feed` action reads them only while the tab is open (`loadFeed`), and `feedPosts()` lays `F.applied` (accepted since that load) and `S.outbox` over them with `applyFeedOp`, which mirrors the Feed ops in `Code.gs`. In browser-only mode they live in `S.posts`. A post's `stats` is a snapshot from `postStats()`, validated by `cleanStats` on the server. `delDay` also removes that day's posts and their reactions and comments.
- The frontend views are tabs (`vTrain`, `vBuild`, `vHistory`, `vTrends`, `vFeed`), each with a `draw*()` function in `src/views/`. `refresh()` redraws them all but skips the Train tab while one of its inputs has focus.
- Trends is a dashboard of plot specs (`cleanSpec`, `plotCard`, `plotBuilder`) plus the body map (`'map'`). The list is a view setting kept in localStorage under `workoutlog.dash[.profile]`, never sent to the Sheet. Weekly series per muscle group (`t.M`) and per lift (`t.X`) come from `trendData()`.
- User-facing copy is written in plain, direct sentences. Training guide numbers (`SESSION_REF = 11`, `WEEK_REF = 10`) and their sources appear in the app under Trends → "Where the numbers come from".
