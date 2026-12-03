# Workout Log

Workout Log is a mobile-first web app built with Vite and TypeScript. It runs
on Supabase (Postgres, Auth and Edge Functions), or entirely in one browser
with no database.

Live at <https://failmr.com>. Exercise data by [RepDB](https://repdb.co).

## Development

Needs Node 20 or newer (`.node-version` pins 22).

```sh
npm install
npm run dev        # http://localhost:5173, hot reload
npm run check      # typecheck + unit tests + end-to-end test
npm run build      # production build in dist/
```

The dev server talks to the hosted Supabase project (the production data) set
in [`src/config.ts`](src/config.ts). To work in browser-only mode instead:

```sh
echo 'VITE_BACKEND=local' > .env.local
```

To use the local Supabase stack, see [Supabase backend](#supabase-backend).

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

## Supabase backend

The backend lives in `supabase/`, and every build uses it unless
`VITE_BACKEND=local`: sign-in with email and password, email confirmation,
forgot password, and Delete my account (in the profile menu). `src/auth.ts`
holds that sign-in; `src/config.ts` picks the mode.

To run the page against the local stack, put this in `.env.local` (keys from
`npx supabase status`), then `npm run dev`. Emails (confirmation, reset) land in
the local inbox at http://127.0.0.1:54324.

```sh
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_KEY=<ANON_KEY from npx supabase status>
```

| Path | What it holds |
| --- | --- |
| `supabase/migrations/` | The schema: tables, row-level security, and the Feed's cross-person reads (`feed_sets`, `feed_week`). |
| `supabase/functions/sync/` | Applies queued changes, then returns the person's data. |
| `supabase/functions/feed/` | The Feed page of posts. |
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
who is signed in can see every post, applaud it and comment on it.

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

Put `VITE_BACKEND=local` in `.env.local` and run `npm run dev`. In
browser-only mode there is no sign-in, and data is stored in that browser's
local storage (the first run shows example data). Use the History tab to
export CSV backups. The unit and end-to-end tests run in this mode.

## Data and security notes

- Sign-in is Supabase Auth (email and password). Row-level security on every
  table lets a person read and change only their own rows; the Feed's
  cross-person reads go through `feed_sets` and `feed_week`, which leave out
  body weight and unshared notes.
- The Edge Functions run as the signed-in person, so row-level security
  applies inside them too. The service-role key is used only by the `account`
  function (to delete the signed-in person's sign-in) and by
  `scripts/sheet-import.ts` (from the environment). It never reaches the page.
- Every change passes the validators in `shared/validate.ts` (dates, numbers,
  names, notes, workout sizes, exercise metadata) before it is stored.
- CSV export puts a `'` in front of a text cell that starts with `=`, `+`, `-`
  or `@`, so a spreadsheet shows it as text instead of running it as a
  formula. Importing the file takes the `'` off again.

## The old Apps Script backend

Until 2026-12-01 the app ran on a Google Sheet through the Apps Script web app
in [`backend/Code.gs`](backend/Code.gs). It is archived: see
[`backend/README.md`](backend/README.md) for why it is kept and how it was set up.
The column lists in the sections above describe that Sheet; the Supabase tables
are defined in `supabase/migrations/`.

## Validation

```sh
npm run check
```

That runs the TypeScript check (strict for `shared/`), the Vitest unit tests
(`tests/unit/`, including `validate.test.ts`, a snapshot of what the
validators accept and the messages they give) and the Playwright end-to-end
test (`tests/e2e/`, browser-only mode against a production build). GitHub
Actions runs the same on every push and pull request, plus the Supabase tests
(`npm run test:db`, `npm run test:e2e:supabase`) against a local stack.
