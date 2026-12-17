# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Failmr (https://failmr.com), a mobile-first workout log being moved toward a commercial product. The frontend is Vite + TypeScript with plain DOM code (no framework). Production runs on Supabase (email and password sign-in, Postgres, Edge Functions). The old Apps Script + Google Sheet backend (`backend/`) is archived: the page has no Apps Script mode any more (see Status below).

- `index.html`: markup only. `src/main.ts` is the entry (fonts, `styles.css`, event wiring, startup).
- `src/`: the app, split by the old section markers. `config.ts` (`REMOTE`, the Supabase URL and key), `constants.ts`, `data/bank.ts` (`BANK`, `MUSCLES`, `EQUIP`), `state.ts` (`S`, `D`, `session`, storage), `ops.ts` (`applyOp`, `act`, `reindex`, `ALL`/`BY`), `db.ts` (`api`, `sync`, `refresh`, sign-in), `calc.ts`, `csv.ts`, `sheet.ts`, `lib/dom.ts` (`$`, `h`, `say`), `lib/util.ts`, and `views/` (one file per tab plus `map`, `picker`, `tech`, `nav` with `setView`).
- `shared/`: code the page and the server both use, checked strictly (`shared/tsconfig.json`). `constants.ts` (`MUSCLES`, `FINE`, `EQUIP`, `MECHANICS`, `TECHNIQUES`, `SUB`, `RIRS`/`RIR_RE`, `FORMULA_START`, `MAX`, `ID`), `types.ts` (row shapes, `Op`), `validate.ts` (the validators, first ported from `Code.gs`'s `clean*`; `tests/unit/validate.test.ts` snapshots their results and messages). Imports inside `shared/` use `.ts` extensions so Deno (Supabase Edge Functions) can load them.
- `src/config.ts` picks the mode at build time: Supabase by default (`src/auth.ts`: email/password sign-in, confirmation and reset links, `callFunction`, delete account; data kept under `workoutlog.v7.*`), or browser-only with `VITE_BACKEND=local` (unit, db and e2e test builds set it).
- `supabase/`: the backend. `migrations/` (schema, RLS, and explicit table grants: hosted projects grant `authenticated` nothing by default, so every new table needs its grants in a migration; `20261201020000_grants.sql` revokes first so the local stack matches and `tests/db` catches a missing one), `functions/sync`, `functions/feed` and `functions/account` (Deno Edge Functions, validating with `shared/validate.ts`), `functions/_lib/server.ts` (auth, replies, table row ↔ page row). Local stack: `npx supabase start`, `npx supabase functions serve`, `npm run test:db`, `npm run test:e2e:supabase` (reads emails from Mailpit) (Docker must be running; Docker's CLI is at `~/.docker/bin`). Hosted project ref `fqvyfzsdomsyqujarser`.
- `scripts/sheet-import.ts`: copies the Google Sheet (CSV export, one file per tab) into Supabase, old profile name → account email. It reads rows with `Code.gs`'s own `*FromSheet` readers (loaded in a `vm` sandbox) and builds `row_key` with `shared/rows.ts` (as the `sync` function does), so a rerun adds nothing. `--dry-run`, `--verify` (counts per person and table, row_keys compared), `--set-email`. Prints counts only. The service-role key comes from the environment; the CSVs and the map stay outside the repo. Tested by `tests/db/import.test.ts` with an invented export in `tests/db/fixtures/sheet`.
- `backend/Code.gs`: the archived Apps Script backend (Google Sheet as the database). Don't change it: `scripts/sheet-import.ts` loads its readers. `backend/README.md` says why it is kept and has the old setup steps.

Hosting: Cloudflare Workers static assets (`wrangler.jsonc`, serves `dist/`) at https://failmr.com, built by Cloudflare on every push (branches get preview URLs). The old GitHub Pages URL is still deployed by CI with a "moved" notice (`#moved`, shown on `github.io` hosts). Never set a custom domain in GitHub Pages settings.

`README.md` has the deployment steps, the intensity-technique (sub-set) feature and its research citations, and the old Sheet columns (the Supabase tables are in `supabase/migrations/`). Read it before changing either of those.

## Status and next steps

The migration plan is `~/.claude/plans/brainstorm-changing-backend-to-jazzy-stearns-of-6621d596-eced-42a5-a48e-ca703b370e02.md`. Done and merged:

1. Vite + TypeScript split, tests, CI, Cloudflare hosting at failmr.com (PRs #1, #2). The last single-file version is tagged `v1-single-file`.
2. `shared/` constants, types and validators, with the `Code.gs` parity test (#3).
3. Supabase schema, RLS, `sync`/`feed` Edge Functions, `tests/db` (#5).
4. Supabase Auth sign-in behind `VITE_BACKEND=supabase`, `account` function, `tests/e2e-supabase` (#6).
5. Sheet moved to Supabase and production switched (2026-12-01, #10, #11, #12). `scripts/sheet-import.ts` copied the three profiles with data into accounts made by the admin API (they set a password with "Forgot password?"); `--verify` showed nothing missing in any table. One profile with 2 rows was left out on purpose. The test account is `ZekeTest` (the owner's `+test` address) and holds a copy of the owner's training data. failmr.com builds Supabase mode (the default since the Apps Script mode was retired).

Hosted project (deployed 2026-11-30, PRs #7, #8): all three migrations pushed, `sync`/`feed`/`account` deployed, Auth URLs and email settings set, custom SMTP through Resend (`no-reply@failmr.com`, domain verified in Cloudflare DNS; the API key lives only in Supabase's SMTP settings). The user tested it end to end against the hosted project with `VITE_BACKEND=supabase npm run dev`: sign up, confirmation email, sign in, logging, reload, password reset all work. This folder is linked (`supabase/.temp/project-ref`). Deploy with `npx supabase db push --remote --yes` and `npx supabase functions deploy --remote --yes`: preview first with `db push --remote --dry-run`, and ask the user before each hosted change (the CLI and Claude Code's auto mode both refuse it otherwise). Security Advisor: `20261201030000_advisor.sql` revokes `rls_auto_enable()` (Supabase's, made when "Enable RLS on new tables automatically" was turned on) from anon/authenticated; the security-definer warnings on `handle_available`, `feed_sets`, `feed_week` and `move_replies` are expected (each says why in a `comment on function`).

Retired the Apps Script mode from the page (`retire-apps-script`): `.env.production`, the parity test and the profile/passcode sign-in are gone. Phase 5 is closed (2026-12-03). A tab left open from before the switch kept saving to the Sheet (Dec 1–2: 69 sets, 3 body weights, 2 posts, 1 exercise, and a saved workout "Chest & Back B"). The import was rerun from a fresh export and `--verify` matched every table except that saved workout, which the import never copies into an account that has some (rebuilt by hand on the Build tab). The Apps Script deployment is archived, so an old tab now gets an error instead of writing to the Sheet, which stays as a read-only archive. `backend/` and `scripts/sheet-import.ts` (and `tests/db/import.test.ts`) can now be deleted.

Next phases: 6 = launch hardening (CSP in `public/_headers`, rate limits, Sentry, nightly `pg_dump`, privacy policy/terms with a "not medical advice" line, Feed report/block, Supabase Pro, then turn on leaked password protection, which is Pro-only). 7 = incremental sync, PWA, kg/lb, Stripe (`profiles.plan`).

Feed direction (decided 2026-12-01): the Feed is where people post and show off their training, and also compete and get motivated by others. It is also the surface where ads and brand content (sponsored posts, branded challenges) will land. Today's Feed was built the other way and will need changes:
- `index.html` "Why the Feed works this way" says every stat compares you only with your own past, "There is no leaderboard", and that posts go only to people who joined with the join code (no longer true: everyone signed in sees every post). Rewrite those lines and their sources when competitive features land. `README.md` → Feed says the same.
- Competitive features (leaderboards, challenges, comparing with others) need a fair basis: bodyweight-relative or class-based comparison, or effort/consistency (sets, streaks), rather than raw load alone. Decide before building one.
- Keeping body weight and photos out of posts was a deliberate choice (Tiggemann & Zaccardo 2015 in the explainer). Revisit it on purpose, not by accident.
- Ads and branding mean a post type the server marks as sponsored, labelled as such in the UI, and privacy policy/terms that cover advertising (phase 6). Health data (workouts, body weight) must not be used for ad targeting without explicit consent.
- Strangers seeing each other's posts makes Feed report/block and moderation (phase 6) launch blockers.

Open product questions: Feed audience (everyone, followers, or groups) and how competition is scored.

RepDB (free tier, commercial in-app use with attribution) is fine as used: each browser fetches it from RepDB's GitHub at a pinned commit, and the footer credits it. Never serve RepDB data from our backend or a public endpoint (license term 3).

## Commands

Node 22 (`.node-version`). On this machine it is keg-only: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH` first.

```sh
npm run dev        # Vite dev server; uses the hosted Supabase project (production data) unless .env.local sets `VITE_BACKEND=local` or the local stack's URL/key
npm run check      # tsc + Vitest (tests/unit) + Playwright (tests/e2e, browser-only build)
npm run build      # dist/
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

### Module rules

- ES modules can't assign another module's `let`. `S`, `D` and `session` are replaced through `setS`/`setD`/`setSession` (`state.ts`), and `justSaved` through `setJustSaved` (`views/feed.ts`). Mutating fields (`S.lifts = ...`) is fine anywhere.
- Modules import each other in cycles. That only works because module top levels just declare things: code that runs at startup goes in `main.ts` (for example `mountBuildPicker()`), never at the top level of another module.
- TypeScript is loose for now (`strict: false`, `$` returns `any`). Tighten file by file.

## Architecture

### Two modes, chosen at build time

By default (`REMOTE` true) the page uses Supabase (`src/auth.ts`; sign-in by email and password; the Edge Functions via `callFunction`), and a per-profile copy is cached under `workoutlog.v7.*` as an offline copy. With `VITE_BACKEND=local` there is no database: data lives in localStorage under `workoutlog.v5`, and first run seeds demo workouts and example history (`seed()`/`addExamples()`, marked `S.demo`; the example rows are never persisted). Copies under `workoutlog.v6.*` are from the retired Apps Script mode and are never read.

### Every data change is an "op"

Frontend state is the global `S` (`lifts`, `bw`, `workouts`, `exercises`, `outbox`). The Train tab draft is `D`, and the Build tab state is `B`. All edits go through `act(...ops)`, which applies them with `applyOp`, persists them atomically with `commit` (rolled back on failure), pushes them to `S.outbox` in remote mode, and calls `sync()`.

Op types (`t`): `lifts`, `bw`, `workouts`, `exercise`, `delExercise`, `delDay`, `editSession` (`{ date, workout, rows }`: replaces that session's lift rows; the History tab's Edit), and the Feed ops `post`, `delPost`, `react`, `comment`, `delComment`, and the training-partner ops `partner` (`{ handle, on }`: add or accept / withdraw, decline or remove), `share` (send a saved workout to a partner) and `unshare` (withdraw one, or take one out of your inbox). Accepting a sent workout is `workouts` + `unshare` in one `act`. **They are implemented twice**: `applyOp` in `src/ops.ts` and the `apply` table in `supabase/functions/sync/index.ts`. A new op or a semantic change has to be made in both. `tests/db/sync.test.ts` checks that the Supabase function ends in the same state as `applyOp`.

`sync()` sends at most 100 queued ops in a single POST. The server applies them and returns the profile's full data set. The client replaces `S` with that data and replays any ops queued during the request. Lift and body-weight rows are deduplicated by exact `JSON.stringify` match on both sides, so retries are idempotent. An op that fails validation comes back in `rejected` and is dropped. It does not block the rest of the queue.

### Data shapes are positional arrays

Lift rows are arrays: `LIFT_COLS = [date, workout, exercise, set, reps, weight, notes]`. A sub-set row appends `TECH_COLS = [sub, technique, rest_s, rom]` (11 values in total). A set with reps in reserve appends `rir` as a 12th value (`F`, `0`–`10` or a range like `1-2`), with the technique values blank on a straight set. A straight set without RIR stays 7 long. `liftRow()` in `src/constants.ts` and `cleanLift` in `shared/validate.ts` build this one canonical shape, and the dedup check relies on it. The server maps the array to table columns (`supabase/functions/_lib/server.ts`) and dedups on `row_key` (`shared/rows.ts`). Changing a column order or length affects the dedup check, the CSV import/export (`toCsv`/`importCsv`), `cleanLift`, and that mapping. A workout's planned sub-sets are stored as JSON in the `techniques` column of `workouts`.

### Backend specifics

- Each Edge Function runs as the signed-in person (the request's JWT, so RLS applies inside it too); `account` alone uses the service-role key, to delete the person's sign-in. Replies are `{ ok: true, ... }` or `{ ok: false, error, code }` (`_lib/server.ts`).
- All input passes through the validators in `shared/validate.ts`, which enforce the limits in `MAX`. `tests/unit/validate.test.ts` snapshots their results and messages; it also checks that `XWALK` keys (`src/views/map.ts`) equal `FINE` and `TECH` keys equal `TECHNIQUES`. `FINE` is the list of exact muscles an added exercise stores (`ex.fine = [primary, secondary]`). Its muscle groups (`primary`/`secondary`) are derived from them by the form.
- CSV export (`toCsv`) puts a `'` in front of a text cell that starts with `= + - @` (`FORMULA_START`), so a spreadsheet shows it as text instead of running it; `importCsv` takes it off again. The database stores values as typed.

### Constraints

- Deploy the backend before the frontend: push migrations and deploy functions (see Status), then merge the frontend. An older backend rejects newer op shapes.
- `BANK` is the built-in exercise list, stored as compact tuples that index into `MUSCLES`/`EQUIP`. Added exercises from the database are merged over it by `reindex()`.
- Once RepDB loads, the picker lists RepDB's exercises instead of `BANK`. A `BANK` name is matched to RepDB through `fineFor` (a `REPDB_ALIAS` entry or an exact normalized name). `locked(name)` decides whether a built-in name can be added as the user's own exercise: it can't before RepDB loads, or when RepDB matches it. An unmatched one can be added, and the saved version replaces the built-in entry. `reindex`, `exerciseForm` and `importExercises` all follow this rule. To link a history name to RepDB without the user adding it, add it to `REPDB_ALIAS`.
- Feed (`vFeed`): posts are shared with every signed-in person. They are not part of `S` in remote mode: the `feed` function reads them only while the tab is open (`loadFeed`), and `feedPosts()` lays `F.applied` (accepted since that load) and `S.outbox` over them with `applyFeedOp`, which mirrors the Feed ops in the `sync` function. In browser-only mode they live in `S.posts`. A post's `stats` is a snapshot from `postStats()`, validated by `cleanStats` on the server. `delDay` also removes that day's posts and their reactions and comments.
- The Train draft `D` is written to localStorage on every change, on page hide, and taken over from another tab (`storage` event). `load()` keeps every readable draft (an untouched one moves to today), and `enter()` opens on Train when it has exercises. `D.edit = { date, workout }` marks a logged session reopened from History (`draftFromRows` in `src/draft.ts`): date and workout are locked and saving sends `editSession`. `draftRows` builds the rows for both kinds of save; `tests/unit/draft.test.ts` checks the round trip.
- The frontend views are tabs (`vTrain`, `vBuild`, `vHistory`, `vTrends`, `vFeed`), each with a `draw*()` function in `src/views/`. `refresh()` redraws them all but skips the Train tab while one of its inputs has focus.
- Partners (`vPartners`, `src/views/partners.ts`, database mode only): a partnership is two `partners` rows (each person adds the other); only mutual partners can insert into `shared_workouts` (enforced by RLS and checked first in `sync` so it is a rejection, not a retry). `sync` returns `partners` (`both`/`out`/`in`), `inbox` and `sent`, kept in `S`. Removing a partner deletes the workouts still waiting between the two. Limits: `MAX.partners`, `MAX.pending` (per sender and recipient). No block/report yet (phase 6).
- Trends is a dashboard of plot specs (`cleanSpec`, `plotCard`, `plotBuilder`) plus the body map (`'map'`). The list is a view setting kept in localStorage under `workoutlog.dash[.profile]`, never sent to the database. Weekly series per muscle group (`t.M`) and per lift (`t.X`) come from `trendData()`.
- User-facing copy is written in plain, direct sentences. Training guide numbers (`SESSION_REF = 11`, `WEEK_REF = 10`) and their sources appear in the app under Trends → "Where the numbers come from".
