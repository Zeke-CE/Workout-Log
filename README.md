# Workout Log

Workout Log is a mobile-first web app built with Vite and TypeScript. It can
run entirely in one browser, or use a Google Sheet through the Apps Script web
app in [`backend/Code.gs`](backend/Code.gs).

Live at <https://failmr.com>. Exercise data by [RepDB](https://repdb.co).

## Development

Needs Node 20 or newer (`.node-version` pins 22).

```sh
npm install
npm run dev        # http://localhost:5173, hot reload
npm run check      # typecheck + unit tests + end-to-end test
npm run build      # production build in dist/
```

The dev server talks to the live Apps Script `API_URL` in
[`src/config.ts`](src/config.ts). To work in browser-only mode instead, create
`.env.local` with an empty value:

```sh
echo 'VITE_API_URL=' > .env.local
```

Where things live:

| Path | What it holds |
| --- | --- |
| `index.html` | The page markup only. |
| `src/main.ts` | Entry point: fonts, styles and the event wiring. |
| `src/styles.css` | All styles. |
| `src/config.ts`, `src/constants.ts`, `src/data/bank.ts` | Settings, shared constants and the built-in exercise list. |
| `src/state.ts`, `src/ops.ts` | The data (`S`, `D`), local storage, and every data change (`applyOp`, `act`). |
| `src/db.ts` | Talking to the database: sign-in, `sync`, `refresh`. |
| `src/calc.ts`, `src/csv.ts` | Calculations (bests, volume, trends) and CSV import/export. |
| `src/views/*.ts` | One file per tab (`train`, `build`, `history`, `trends`, `feed`), plus the muscle `map`, exercise `picker`, sub-set `tech` rows and tab switching (`nav`). |
| `src/lib/` | Small DOM and date/number helpers. |
| `tests/unit/` | Vitest unit tests. |
| `tests/e2e/` | Playwright end-to-end tests (browser-only mode). |

## Supabase backend (in progress)

The replacement for the Apps Script backend lives in `supabase/`. The live site
still uses Apps Script until existing profiles are moved over. A build with
`VITE_BACKEND=supabase` uses Supabase instead: sign-in with email and password,
email confirmation, forgot password, and Delete my account (in the profile
menu). `src/auth.ts` holds that sign-in; `src/config.ts` picks the backend.

To run the page against the local stack, put this in `.env.local` (keys from
`npx supabase status`), then `npm run dev`. Emails (confirmation, reset) land in
the local inbox at http://127.0.0.1:54324.

```sh
VITE_BACKEND=supabase
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_KEY=<ANON_KEY from npx supabase status>
```

| Path | What it holds |
| --- | --- |
| `supabase/migrations/` | The schema: tables, row-level security, and the Feed's cross-person reads (`feed_sets`, `feed_week`). |
| `supabase/functions/sync/` | Applies queued changes, then returns the person's data (same contract as `sync()` in `Code.gs`). |
| `supabase/functions/feed/` | The Feed page of posts (same contract as `feed()` in `Code.gs`). |
| `supabase/functions/_lib/` | Helpers the functions share. Validation comes from `shared/validate.ts`. |
| `tests/db/` | Tests against a local stack: results match the page's `applyOp`, retries store once, row-level security holds. |

Local development needs Docker Desktop running:

```sh
npx supabase start            # local Postgres, Auth and API in Docker; Studio at http://127.0.0.1:54323
npx supabase functions serve  # serves supabase/functions with reload (leave it running)
npm run test:db               # the database tests
npm run test:e2e:supabase     # sign-up, email confirmation, reset, delete account, in Chrome
npx supabase db reset         # rebuild the local database from the migrations
npx supabase stop             # shut it down
```

A schema change is a new file in `supabase/migrations/` (`npx supabase migration new <name>`).
The hosted project is `fqvyfzsdomsyqujarser` (https://fqvyfzsdomsyqujarser.supabase.co).

## Hosting

Any static host works: deploy the `dist/` folder from `npm run build`.

**Cloudflare** (the target host): Workers & Pages → Create → import this
GitHub repository, with project name `workout-log`, build command
`npm run build` and deploy command `npx wrangler deploy` (the defaults).
[`wrangler.jsonc`](wrangler.jsonc) tells it to serve the `dist/` folder, and
`public/_headers` sets the response headers. Every branch other than `main`
gets a preview URL. Add the custom domain under the project's Settings →
Domains & Routes.

**GitHub Pages** (the old URL, <https://zeke-ce.github.io/Workout-Log/>) is
still deployed by the `deploy-github-pages` job in `.github/workflows/ci.yml`,
so changes queued offline there can still sync. The app shows a "moved to
failmr.com" notice on that host. Once no one uses it, replace the job with a
redirect page or delete it. It needs Settings → Pages → Source set to
"GitHub Actions", because the page must now be built before it is served.

## Intensity techniques (sub-sets)

Any set can carry sub-sets that extend it past the point where the straight
set ended:

| Technique | What you log | How it is done |
| --- | --- | --- |
| Partial reps | reps, share of the range (¼, ½, ¾) | At failure, keep going through part of the range, in the stretched part of the lift. Same weight. |
| Myo reps | rest in seconds, weight, reps | Rest about 20 seconds, then a mini-set of a few reps; repeat. Weight left blank means the same weight. |
| Rest-pause | extra reps | Rack the weight for a few breaths, then add the reps you can. Same weight. |
| Drop set | weight, reps | Cut the weight by about a fifth and go again straight away. |

- **Chain:** tap **+** at the end of a set row again to add another sub-set
  after the last one (drop, then drop, then partials).
- **Nest:** tap **+** on a sub-set row to put a sub-set under it, one step
  further in. It takes its weight from the row it sits under, so partials
  nested under a drop are logged at the dropped weight. Up to 3 levels, 9 per
  level.
- **Build tab:** "Add a technique to the last set" plans sub-sets for an
  exercise. They appear on its last set when you train that workout.
- **Train tab:** add or remove sub-sets on any set on the day. A planned
  sub-set left blank is skipped and not saved.

### How they count

- Sub-sets are tallied on their own, in grey, with the same weighting as sets
  (1 for a primary muscle, ½ for a secondary one). They are **not** added to
  the set totals or compared with the 10-per-week and 11-per-session guide
  lines, because no study gives a conversion from a sub-set to a straight set.
- Their weight × reps does count toward **Load**. Partial reps are scaled by
  their share of the range.
- Bests, targets, the grey "last session" numbers and the **Strength** index
  use straight sets only.

### What the research says

- **Drop sets:** about the same muscle growth as straight sets, in a half to a
  third of the training time. Sødal et al. 2023, meta-analysis of 5 studies,
  *Sports Med Open* 9:66, <https://doi.org/10.1186/s40798-023-00620-5>.
- **Rest-pause:** matched straight sets for growth when total volume was
  equal, in 28 trained men over 8 weeks (Enes et al. 2021, *Appl Physiol Nutr
  Metab*, <https://pubmed.ncbi.nlm.nih.gov/34260860/>). An earlier 6-week
  study of 18 trained people found more thigh growth with rest-pause and no
  difference elsewhere (Prestes et al. 2019, *J Strength Cond Res* 33:S113,
  <https://pubmed.ncbi.nlm.nih.gov/28617715/>).
- **Myo reps:** a rest-pause variant (one set near failure, then mini-sets on
  short rests) from coaching practice. No trial of myo reps by name is cited
  here; the rest-pause studies above are the closest evidence.
- **Partial reps past failure:** calves grew 9.6% against 6.7% in 10 weeks
  when stretched-position partials were added after full-rep failure. One
  within-person study of 23 untrained men (Larsen et al. 2025, *Front
  Psychol* 16:1494323, <https://doi.org/10.3389/fpsyg.2025.1494323>).
- **Which part of the range:** full range is a sound default, and partials do
  best at long muscle lengths; the differences are small (Wolf et al. 2023,
  *Int J Strength Cond* 3(1), <https://doi.org/10.47206/ijsc.v3i1.182>).
- **Overview:** a systematic review of advanced techniques found too little
  evidence to give volume guidelines for them (Krzysztofik et al. 2019, *Int J
  Environ Res Public Health* 16:4897,
  <https://doi.org/10.3390/ijerph16244897>).

The study figures above come from the papers' abstracts. Sources for the rest
of the app's numbers are listed in the app under **Trends → Where the numbers
come from**.

### How they are stored

A sub-set is one more row in `Lifts` with the same `set` number as the set it
belongs to, and four extra columns filled in:

| Column | Meaning |
| --- | --- |
| `sub` | Place under the set: `2` is the second sub-set, `2.1` the first one nested under it. |
| `technique` | `partial`, `myo`, `rest-pause` or `drop`. Blank on a straight set. |
| `rest_s` | Myo-rep rest in seconds, if entered. |
| `rom` | Share of the range for partial reps: 0.25, 0.5 or 0.75. |

`weight_lb` always holds the weight actually used, including on rows that
took it from the row above. In pandas, `df[df.technique.isna()]` gives the
straight sets. A workout's planned sub-sets are kept as JSON in the
`techniques` column of `Workouts`. CSV files exported before these columns
existed still import.

## Reps in reserve (RIR)

On Train, each set has an **RIR** box between reps and the note. Tap it to pick
how many more good reps you had left: **Fail** (you tried a rep and could not
finish it), **0** (the last rep was complete but another was not possible),
**1**, **2**, and so on up to **10**. Tap two ratings for a range, such as
1–2. **What do these ratings mean?** in the picker explains the scale and the
research behind it (Zourdos et al. 2016; Halperin et al. 2022; Refalo et al.
2023, 2024; Robinson et al. 2024). Last session's rating shows in grey until
you pick one, as the other boxes do.

Under the rating, the box shows how far the set was from your **fresh max**
at that weight, meaning the most reps you have done at that weight as the
first set of the exercise (today's first set counts for the later sets). For
example, if your best first set of preacher curls at 100 lb is 5 reps and your
second set today is 2 reps, it reads "3 from max". With no first set at that
exact weight, the best first set (of 12 reps or fewer) gives an Epley one-rep
max, `weight × (1 + reps ÷ 30)`, which predicts the reps at the new weight; the
line is then marked ≈. Assisted lifts and weight 0 are compared only at an
exact weight. The comparison is worked out on the page and not stored.

The rating is stored in a `rir` column at the end of `Lifts`: `F`, `0` to `10`,
or a range such as `1-2` (lower first), blank when none was picked. Sub-set
rows have no rating.

## Feed

The Feed tab lists sessions that people chose to share, newest first. Everyone
with a profile in the same Sheet (everyone who joined with its join code) can
see every post, applaud it and comment on it.

- **Sharing:** after **Save workout** on Train, tap **Share this session on the
  Feed**, or tap **Share** on a day in History. A preview shows the post as it
  will look. A caption (280 characters), an effort rating (session RPE, 1–10)
  and set notes are optional; notes are left out unless you tick the box.
  Body weight is never shared. One post per date and workout: sharing it
  again updates the post and keeps its applause and comments.
- **What a post shows:** sets (with sub-sets apart), lb lifted, new bests, up
  to four highlights (new best, new estimated max, first time doing an
  exercise, a muscle group reaching 10 sets this week, more than last time,
  the streak in weeks) and sets per muscle group. All of them compare you with
  your own past, never with others. The stats are a snapshot taken when you
  post; the list of sets is read live from `Lifts`.
- **Applause and comments:** one 👏 per person per post. You can delete your
  own comments and any comment on your own posts. Deleting a post or the day
  in History deletes its applause and comments too.
- **Loading:** the Feed is read from the database only while the tab is
  open, 30 posts at a time. Each sync also reports how many posts by others
  are new, for the badge on the tab. Posts, applause and comments made
  offline are queued like any other change.
- **Without a database:** the Feed keeps your posts in this browser only, with
  no applause or comments. The demo shows two example posts.
- The sources behind these choices are in the app under **Feed → Why the
  Feed works this way**.

| Tab | Columns |
| --- | --- |
| `Posts` | `id`, `profile`, `date`, `workout`, `created` (ISO time), `caption`, `rpe`, `notes_on`, `stats` (JSON) |
| `Reactions` | `post_id`, `profile`, `created` |
| `Comments` | `id`, `post_id`, `profile`, `created`, `text` |

## Local/browser-only mode

Set `VITE_API_URL=` (empty) in `.env.local` and run `npm run dev`. In
browser-only mode, data is stored in that browser's local storage. Use the
History tab to export CSV backups.

## Google Sheets backend setup

The backend is an Apps Script project bound to the Google Sheet that stores
the data. The backend creates and maintains these tabs:

- `Profiles`
- `Exercises`
- `Workouts`
- `Lifts`
- `Body_Weight`
- `Config`

### 1. Create the Sheet and Apps Script project

1. Create a Google Sheet for the workout database.
2. Open **Extensions → Apps Script**.
3. Replace the default script with the contents of
   [`backend/Code.gs`](backend/Code.gs).
4. If importing the project with clasp, also use
   [`backend/appsscript.json`](backend/appsscript.json).

### 2. Initialize the database

1. In the Apps Script editor, select `setup` as the function.
2. Run it once.
3. Grant the requested permissions.
4. Confirm that the six tabs above exist.
5. Open the `Config` tab and copy the generated `join_code`. Share this code
   only with people allowed to create profiles.

Run `setup` again only when needed. It is designed to be safe to rerun: it
repairs headers and preserves existing rows, configuration, and the signing
secret.

### 3. Deploy the Apps Script web app

1. Select **Deploy → New deployment**.
2. Choose **Web app**.
3. Set **Execute as** to the account that owns the Sheet.
4. Set **Who has access** to the audience that should use the app. The
   frontend calls the web app from a separate static origin, so the endpoint
   must be reachable by users who are allowed to sign in.
5. Deploy and copy the URL ending in `/exec`.

Do not use the development `/dev` URL in the frontend. The `/dev` URL is
restricted to editors of the Apps Script project and is not the production
endpoint.

### 4. Connect the static frontend

In [`src/config.ts`](src/config.ts), set `PROD_API_URL` to the deployed
`/exec` URL (or set `VITE_API_URL` in the build environment):

```ts
const PROD_API_URL = 'https://script.google.com/macros/s/DEPLOYMENT_ID/exec';
```

Do not commit a URL containing credentials or other secrets. The deployment
URL itself is not a password; profile passcodes and the Apps Script signing
secret remain server-side.

The frontend deliberately sends POST requests without a JSON content type.
This keeps the request CORS-simple for Apps Script. Do not change it to
`Content-Type: application/json` unless the endpoint's cross-origin behavior
is re-tested.

### 5. Verify the deployment

Open the deployed static frontend and verify this sequence:

1. The sign-in screen appears instead of the local demo.
2. Create a profile using the `join_code`.
3. Build and save a workout.
4. Log at least one set and body-weight value.
5. Refresh the page and confirm the values remain.
6. Open the Sheet and confirm rows were added to `Profiles`, `Workouts`,
   `Lifts`, and `Body_Weight`.
7. Sign out, create or sign in to a second profile, and confirm the first
   profile's data is not visible.
8. Temporarily disconnect the network, make a change, reconnect, and confirm
   the sync status eventually reports that it was saved.

If a deployment is updated, use **Deploy → Manage deployments → Edit** and
create a new version. Keep the same deployment URL so the static frontend does
not need another configuration change.

### Updating a deployment for intensity techniques

Do this before deploying the new frontend. An older backend still saves
straight sets, but it rejects sub-set rows and drops the planned sub-sets of
saved workouts.

1. Paste the new [`backend/Code.gs`](backend/Code.gs) into the Apps Script
   editor.
2. Run `setup` once. It adds the `sub`, `technique`, `rest_s` and `rom`
   headers to `Lifts` and `techniques` to `Workouts`. Existing rows are kept.
3. **Deploy → Manage deployments → Edit**, choose **New version**, deploy.
4. Deploy the new frontend.

### Updating a deployment for RIR

Do this before deploying the new frontend. An older backend rejects any
set saved with an RIR rating.

1. Paste the new [`backend/Code.gs`](backend/Code.gs) into the Apps Script
   editor.
2. Run `setup` once. It adds the `rir` header to `Lifts`, kept as plain text.
   Existing rows are kept. (The new backend reads the 13th column, so it needs
   `setup` before it can sync.)
3. **Deploy → Manage deployments → Edit**, choose **New version**, deploy.
4. Deploy the new frontend.
5. Check: save a set with RIR 1–2, reload, and confirm the grey 1–2 shows on
   that set next session and `1-2` is in the `rir` cell.

### Updating a deployment for the Feed

Do this before deploying the new frontend. An older backend answers the
Feed tab with "Unknown request." and rejects posts, applause and comments.

1. Paste the new [`backend/Code.gs`](backend/Code.gs) into the Apps Script
   editor.
2. Run `setup` once. It adds the `Posts`, `Reactions` and `Comments` tabs.
   Existing tabs and rows are kept.
3. **Deploy → Manage deployments → Edit**, choose **New version**, deploy.
4. Deploy the new frontend.
5. Check with two profiles: share a session from one, then from the other
   open Feed, applaud and comment; back on the first, the Feed tab shows a
   badge and the comment.

## Data and security notes

- The Sheet contains profile salts and passcode hashes, not plain-text
  passcodes.
- The signing secret is stored in Apps Script Script Properties, not in the
  Sheet or frontend.
- The backend validates dates, numbers, names, notes, workout sizes, and
  exercise metadata.
- Values beginning with `=`, `+`, `-`, or `@` are protected from being
  interpreted as formulas when written to the Sheet.
- Keep the Sheet and Apps Script project access restricted to trusted
  administrators.
- Make regular copies or exports of the Sheet. The app's sync design avoids
  duplicate retries, but it does not replace Google Sheet backups.

## Validation

```sh
npm run check
```

That runs the TypeScript check (strict for `shared/`), the Vitest unit tests
(`tests/unit/`, including `parity.test.ts`, which fails if `backend/Code.gs`
and `shared/` disagree on a constant or a validation rule) and the
Playwright end-to-end test (`tests/e2e/`, browser-only mode against a
production build). GitHub Actions runs the same on every push and pull request,
plus a syntax check of the backend:

```sh
cp backend/Code.gs /tmp/workout-log-Code.js && node --check /tmp/workout-log-Code.js
```

The Apps Script backend still needs one real deployment test because
`SpreadsheetApp`, `LockService`, `CacheService`, and `PropertiesService` are
only available inside Apps Script.
