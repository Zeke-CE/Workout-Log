# Apps Script backend (archived)

Failmr ran on this Google Apps Script web app, with a Google Sheet as the database, until
2026-12-01. Production now runs on Supabase (`supabase/`), and the page no longer has an Apps
Script mode. [`Code.gs`](Code.gs) is kept unchanged for two reasons:

- `scripts/sheet-import.ts` reads the Sheet's CSV export with `Code.gs`'s own `*FromSheet`
  readers, so a re-import gets exactly the rows the old backend served.
- It is the record of how the old backend behaved. `tests/unit/validate.test.ts` pins the
  validator results that `shared/validate.ts` and `Code.gs` agreed on at the switch.

Don't change `Code.gs`. The page's last Apps Script version is in git history before the
`retire-apps-script` change; `v1-single-file` is the last single-file version.

The steps below are how it was deployed, kept for reference.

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
   [`backend/Code.gs`](Code.gs).
4. If importing the project with clasp, also use
   [`backend/appsscript.json`](appsscript.json).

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

1. Paste the new [`backend/Code.gs`](Code.gs) into the Apps Script
   editor.
2. Run `setup` once. It adds the `sub`, `technique`, `rest_s` and `rom`
   headers to `Lifts` and `techniques` to `Workouts`. Existing rows are kept.
3. **Deploy → Manage deployments → Edit**, choose **New version**, deploy.
4. Deploy the new frontend.

### Updating a deployment for RIR

Do this before deploying the new frontend. An older backend rejects any
set saved with an RIR rating.

1. Paste the new [`backend/Code.gs`](Code.gs) into the Apps Script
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

1. Paste the new [`backend/Code.gs`](Code.gs) into the Apps Script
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
