// Copies the Google Sheet's data (exported as CSV, one file per tab) into Supabase, each old profile into the account of
// an email address. Run it in a terminal with Node 22; the service-role key comes only from the environment:
//
//   export SUPABASE_URL=https://fqvyfzsdomsyqujarser.supabase.co
//   read -s SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
//   node scripts/sheet-import.ts --dir ~/failmr-sheet-export --map ~/failmr-import-map.json --dry-run
//   node scripts/sheet-import.ts --dir ~/failmr-sheet-export --map ~/failmr-import-map.json
//   node scripts/sheet-import.ts --dir ~/failmr-sheet-export --map ~/failmr-import-map.json --verify
//   node scripts/sheet-import.ts --set-email old@example.com new@example.com
//
// The map file: { "OldProfile": ["email", "another email"] }. The first email gets everything; any other email gets a copy
// of the training data only (lifts, body weight, saved workouts), since post ids and exercise names are unique database-wide.
// A missing account is created (confirmed, random password, the old profile name as its handle); the person then sets a
// password with "Forgot password?".
//
// Rows are read with Code.gs's own readers (liftFromSheet, bwFromSheet, ...), so each person gets exactly the rows the old
// site showed them. Every write is safe to repeat: lifts and body weight are keyed by row_key (as the sync function does),
// workouts are added only to an account with none, and exercises, posts, reactions and comments by their keys.
// It prints counts only, never rows. Keep the CSV files and the map outside the repo.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { randomBytes } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { parseCsv } from '../shared/csv.ts';
import { bwRecord, liftRecord } from '../shared/rows.ts';
import type { BwRow, LiftRow } from '../shared/types.ts';

// ---------- Reading the Sheet ----------

const CODE_GS = join(import.meta.dirname, '../backend/Code.gs');
const READERS = ['liftFromSheet', 'bwFromSheet', 'exerciseFromSheet', 'postFromSheet', 'techFromSheet', 'str', 'num', 'key', 'whole', 'MAX', 'label', 'ID'];
/** Code.gs's readers. Code.gs only declares things at its top level, and str() needs Apps Script only for Date cells, which CSV never has. */
const gs: Record<string, any> = vm.runInNewContext(readFileSync(CODE_GS, 'utf8') + `\n;({ ${READERS.join(', ')} })`, {});

export const TABS = ['Lifts', 'Body_Weight', 'Workouts', 'Exercises', 'Posts', 'Reactions', 'Comments'] as const;
type Tab = (typeof TABS)[number];
export type Sheet = Record<Tab, string[][]> & { datesFixed: number };

/** Date cells that Sheets shows as M/D/YYYY (a cell that lost its text format) become yyyy-mm-dd, as getValues + str() would. */
const DATE_COL: Partial<Record<Tab, number>> = { Lifts: 1, Body_Weight: 1, Posts: 2 };
const US_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

/** Reads each tab's CSV from `dir` ("<name> - Lifts.csv" as Sheets names it, or "Lifts.csv"), without its header row. A missing tab is empty. */
export function readSheet(dir: string): Sheet {
  const files = readdirSync(dir).filter(f => f.toLowerCase().endsWith('.csv'));
  const sheet = { datesFixed: 0 } as Sheet;
  for (const tab of TABS) {
    const file = files.find(f => f === `${tab}.csv` || f.endsWith(` - ${tab}.csv`));
    const rows = file ? parseCsv(readFileSync(join(dir, file), 'utf8').replace(/^﻿/, '')).slice(1) : [];
    const col = DATE_COL[tab];
    if (col !== undefined) for (const r of rows) {
      const m = US_DATE.exec((r[col] ?? '').trim());
      if (m) { r[col] = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; sheet.datesFixed++; }
    }
    sheet[tab] = rows.filter(r => r.some(c => c.trim() !== ''));
  }
  return sheet;
}

const keyOf = (v: unknown): string => gs.key(v);

export type ProfileData = {
  lifts: LiftRow[]; bw: BwRow[]; liftsRaw: number; bwRaw: number;
  workouts: { name: string; items: { ex: string; sets: number; tech: unknown[] }[] }[]; workoutRows: number;
};

/** One profile's training data, as the old site's sync() gave it to the page. */
export function profileData(sheet: Sheet, profile: string): ProfileData {
  const me = profile.toLowerCase(), mine = (r: string[]) => keyOf(r[0]) === me;
  const liftsIn = sheet.Lifts.filter(mine), bwIn = sheet.Body_Weight.filter(mine);
  const workouts: ProfileData['workouts'] = [];
  const items = sheet.Workouts.filter(mine)
    .map(r => ({ name: gs.str(r[1]), pos: gs.num(r[2]), ex: gs.str(r[3]), sets: gs.num(r[4]), tech: gs.techFromSheet(r[5]) }))
    .filter(r => r.name && r.ex && gs.whole(r.sets, 1, gs.MAX.sets));
  for (const r of items) {
    let w = workouts.find(x => x.name.toLowerCase() === r.name.toLowerCase());
    if (!w) workouts.push(w = { name: r.name, items: [] });
    (w.items as any[]).push(r);
  }
  for (const w of workouts) w.items = (w.items as any[]).sort((a, b) => (a.pos || 0) - (b.pos || 0)).map(r => ({ ex: r.ex, sets: r.sets, tech: r.tech }));
  return {
    lifts: liftsIn.map(r => gs.liftFromSheet(r)).filter(Boolean), liftsRaw: liftsIn.length,
    bw: bwIn.map(r => gs.bwFromSheet(r)).filter(Boolean), bwRaw: bwIn.length,
    workouts, workoutRows: sheet.Workouts.filter(mine).length,
  };
}

/** Profile names with rows in any tab, and how many (for "not in the map" warnings). */
export function sheetProfiles(sheet: Sheet) {
  const seen = new Map<string, { name: string; rows: number }>();
  const add = (name: unknown) => {
    const n = gs.str(name), k = n.toLowerCase();
    if (!k) return;
    const e = seen.get(k) ?? { name: n, rows: 0 };
    e.rows++;
    seen.set(k, e);
  };
  sheet.Lifts.forEach(r => add(r[0])); sheet.Body_Weight.forEach(r => add(r[0])); sheet.Workouts.forEach(r => add(r[0]));
  sheet.Posts.forEach(r => add(r[1])); sheet.Reactions.forEach(r => add(r[1])); sheet.Comments.forEach(r => add(r[2]));
  sheet.Exercises.forEach(r => add(r[5]));
  return [...seen.values()];
}

// ---------- Accounts ----------

export type Admin = SupabaseClient;
export const adminClient = (url: string, key: string): Admin =>
  createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function usersByEmail(db: Admin) {
  const out = new Map<string, string>();
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    for (const u of data.users) if (u.email) out.set(u.email.toLowerCase(), u.id);
    if (data.users.length < 1000) return out;
  }
}

/** The account for this email, made (confirmed, with the old profile name as its handle) if there is none. null on a dry run. */
async function ensureUser(db: Admin, known: Map<string, string>, email: string, handle: string, dry: boolean, log: (s: string) => void) {
  const id = known.get(email.toLowerCase());
  if (id) return id;
  if (dry) { log(`  would create the account ${email} (profile name "${handle}")`); return null; }
  const { data, error } = await db.auth.admin.createUser({
    email, password: randomBytes(24).toString('base64url'), email_confirm: true, user_metadata: { handle },
  });
  if (error) throw new Error(`Could not create the account for ${email}: ${error.message}`);
  known.set(email.toLowerCase(), data.user.id);
  log(`  created the account ${email} (profile name "${handle}")`);
  return data.user.id;
}

// ---------- Writing ----------

function must<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

/** Every value of `col` in `table` where `eq` matches, past the 1000-row page limit. */
async function column(db: Admin, table: string, col: string, eq?: [string, string]) {
  const out: string[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db.from(table).select(col).order(col).range(from, from + 999);
    if (eq) q = q.eq(eq[0], eq[1]);
    const page = must(await q, `reading ${table}`) as unknown as Record<string, string>[];
    out.push(...page.map(r => r[col]));
    if (page.length < 1000) return out;
  }
}

/** Inserts the rows whose key isn't there yet. Returns how many that was. */
async function addNew(db: Admin, table: string, rows: Record<string, unknown>[], have: Set<string>, keyOfRow: (r: Record<string, unknown>) => string,
  onConflict: string, dry: boolean) {
  const fresh: Record<string, unknown>[] = [], seen = new Set(have);
  for (const r of rows) {
    const k = keyOfRow(r);
    if (seen.has(k)) continue;
    seen.add(k);
    fresh.push(r);
  }
  if (!dry) for (let i = 0; i < fresh.length; i += 1000) {
    must(await db.from(table).upsert(fresh.slice(i, i + 1000), { onConflict, ignoreDuplicates: true }), `writing ${table}`);
  }
  return fresh.length;
}

const created = (v: unknown) => {
  const s = gs.str(v), t = Date.parse(s);
  return s && !isNaN(t) ? { created_at: new Date(t).toISOString() } : {};
};

export type ImportMap = Record<string, string[]>;
export type Report = { lines: string[]; added: Record<string, number> };

/** Copies the mapped profiles into Supabase. With dry = true, only counts what it would add. */
export async function importSheet(db: Admin, sheet: Sheet, map: ImportMap, dry = false): Promise<Report> {
  const lines: string[] = [], log = (s: string) => lines.push(s), added: Record<string, number> = {};
  const bump = (k: string, n: number) => { added[k] = (added[k] ?? 0) + n; };
  const known = await usersByEmail(db);
  if (sheet.datesFixed) log(`${sheet.datesFixed} date cell(s) were M/D/YYYY and read as yyyy-mm-dd.`);

  const owner = new Map<string, string | null>(); // old profile (lower case) → the account that gets its Feed and exercises
  for (const [profile, emails] of Object.entries(map)) {
    log(`${profile}:`);
    const d = profileData(sheet, profile);
    for (const [i, email] of emails.entries()) {
      const uid = await ensureUser(db, known, email, profile, dry, log);
      if (i === 0) owner.set(profile.toLowerCase(), uid ?? `(new account for ${profile})`); // a dry run counts as if it existed
      const has = (table: string, col: string) => (uid ? column(db, table, col, ['user_id', uid]) : Promise.resolve([]));
      const asUid = uid ?? '00000000-0000-0000-0000-000000000000';
      const nL = await addNew(db, 'lifts', d.lifts.map(r => liftRecord(r, asUid)), new Set(await has('lifts', 'row_key')), r => r.row_key as string, 'user_id,row_key', dry);
      const nB = await addNew(db, 'body_weight', d.bw.map(r => bwRecord(r, asUid)), new Set(await has('body_weight', 'row_key')), r => r.row_key as string, 'user_id,row_key', dry);
      let nW = 0;
      if ((await has('workout_items', 'workout')).length === 0) {
        const rows = d.workouts.flatMap(w => w.items.map((it, j) => ({ user_id: asUid, workout: w.name, position: j + 1, exercise: it.ex, sets: it.sets, techniques: it.tech })));
        if (!dry && rows.length) must(await db.from('workout_items').insert(rows), 'writing workout_items');
        nW = rows.length;
      } else if (d.workouts.length) log(`  ${email}: already has saved workouts, so the old ones were not added`);
      log(`  ${email}${i ? ' (training data only)' : ''}: ${dry ? 'would add' : 'added'} ${nL} of ${d.lifts.length} lifts, ${nB} of ${d.bw.length} body weights, ${nW} workout items`
        + ` (the old site skipped ${d.liftsRaw - d.lifts.length} lift, ${d.bwRaw - d.bw.length} body-weight, ${d.workoutRows - d.workouts.reduce((n, w) => n + w.items.length, 0)} workout rows)`);
      bump('lifts', nL); bump('body_weight', nB); bump('workout_items', nW);
    }
  }
  const uidOf = (profile: unknown) => owner.get(keyOf(profile));

  // Exercises: all of them, as the old site showed them to everyone. added_by is the mapped account, else nobody.
  const exercises = sheet.Exercises.map(r => ({ r, x: gs.exerciseFromSheet(r, '') })).filter(e => e.x).map(({ r, x }) => ({
    name: x.name, primary_groups: x.primary, secondary_groups: x.secondary, equipment: x.equipment === 'none listed' ? '' : x.equipment,
    mechanic: x.mechanic, fine_primary: x.fine ? x.fine[0] : [], fine_secondary: x.fine ? x.fine[1] : [], added_by: uidOf(r[5]) ?? null,
  }));
  const nX = await addNew(db, 'exercises', exercises, new Set((await column(db, 'exercises', 'name')).map(n => n.toLowerCase())),
    r => String(r.name).toLowerCase(), 'name_key', dry);
  bump('exercises', nX);

  // Feed: posts by mapped profiles, and the reactions and comments of mapped profiles on them (or on posts already there).
  const posts = sheet.Posts.map(r => gs.postFromSheet(r)).filter((p: any) => p && uidOf(p.profile) !== undefined)
    .map((p: any) => ({ id: p.id, user_id: uidOf(p.profile), date: p.date, workout: p.workout, caption: p.caption, rpe: p.rpe === '' ? null : p.rpe,
      notes_on: p.notes_on, stats: p.stats, ...created(p.created) }));
  const postIds = new Set(await column(db, 'posts', 'id'));
  const nP = dry ? posts.filter(p => !postIds.has(p.id)).length : await addNew(db, 'posts', posts, postIds, r => r.id as string, 'id', false);
  const live = new Set([...postIds, ...posts.map(p => p.id)]);
  const reactions = sheet.Reactions.filter(r => live.has(gs.str(r[0])) && uidOf(r[1]))
    .map(r => ({ post_id: gs.str(r[0]), user_id: uidOf(r[1]), ...created(r[2]) }));
  const haveR = new Set((dry ? [] : (must(await db.from('reactions').select('post_id, user_id'), 'reading reactions') as any[])).map(r => `${r.post_id} ${r.user_id}`));
  const nR = await addNew(db, 'reactions', reactions, haveR, r => `${r.post_id} ${r.user_id}`, 'post_id,user_id', dry);
  const comments = sheet.Comments.filter(r => gs.ID.test(gs.str(r[0])) && live.has(gs.str(r[1])) && uidOf(r[2]) && gs.str(r[4]))
    .map(r => ({ id: gs.str(r[0]), post_id: gs.str(r[1]), user_id: uidOf(r[2]), text: gs.str(r[4]).slice(0, gs.MAX.comment), ...created(r[3]) }));
  const nC = await addNew(db, 'comments', comments, new Set(await column(db, 'comments', 'id')), r => r.id as string, 'id', dry);
  bump('posts', nP); bump('reactions', nR); bump('comments', nC);
  log(`Shared: ${dry ? 'would add' : 'added'} ${nX} of ${exercises.length} exercises, ${nP} of ${posts.length} posts, ${nR} of ${reactions.length} reactions, ${nC} of ${comments.length} comments`
    + ` (${sheet.Posts.length - posts.length} posts, ${sheet.Reactions.length - reactions.length} reactions and ${sheet.Comments.length - comments.length} comments are unreadable or by profiles not in the map)`);

  const missing = sheetProfiles(sheet).filter(p => !Object.keys(map).some(k => k.toLowerCase() === p.name.toLowerCase()));
  if (missing.length) log(`Not in the map (not copied): ${missing.map(p => `${p.name} (${p.rows} rows)`).join(', ')}`);
  return { lines, added };
}

// ---------- Checking ----------

export type Check = { profile: string; email: string; table: string; sheetRaw: number; sheet: number; db: number; missing: number; extra: number };

/** Per person and table: Sheet rows, rows the old site kept, rows in Postgres, and (by key) how many are missing or extra. */
export async function verify(db: Admin, sheet: Sheet, map: ImportMap): Promise<Check[]> {
  const known = await usersByEmail(db), out: Check[] = [];
  const diff = (want: string[], have: string[]) => {
    const w = new Set(want), h = new Set(have);
    return { missing: [...w].filter(k => !h.has(k)).length, extra: [...h].filter(k => !w.has(k)).length };
  };
  const mapped = new Set(Object.keys(map).map(k => k.toLowerCase()));
  const copiedPosts = new Set(sheet.Posts.map(r => gs.postFromSheet(r)).filter((p: any) => p && mapped.has(p.profile.toLowerCase())).map((p: any) => p.id as string));
  for (const [profile, emails] of Object.entries(map)) {
    const d = profileData(sheet, profile), me = profile.toLowerCase();
    for (const [i, email] of emails.entries()) {
      const uid = known.get(email.toLowerCase());
      const has = (table: string, col: string, by = 'user_id') => (uid ? column(db, table, col, [by, uid]) : Promise.resolve([] as string[]));
      const row = (table: string, sheetRaw: number, want: string[], have: string[]) =>
        out.push({ profile, email, table, sheetRaw, sheet: want.length, db: have.length, ...diff(want, have) });
      row('lifts', d.liftsRaw, d.lifts.map(r => JSON.stringify(r)), await has('lifts', 'row_key'));
      row('body_weight', d.bwRaw, d.bw.map(r => JSON.stringify(r)), await has('body_weight', 'row_key'));
      const items = d.workouts.flatMap(w => w.items.map((it, j) => `${w.name.toLowerCase()} ${j + 1}`));
      const haveItems = uid ? (must(await db.from('workout_items').select('workout, position').eq('user_id', uid), 'reading workout_items') as any[])
        .map(r => `${r.workout.toLowerCase()} ${r.position}`) : [];
      row('workout_items', d.workoutRows, items, haveItems);
      if (i > 0) continue;
      const posts = sheet.Posts.filter(r => keyOf(r[1]) === me);
      row('posts', posts.length, posts.map(r => gs.postFromSheet(r)).filter(Boolean).map((p: any) => p.id), await has('posts', 'id'));
      // Replies are copied only on posts that are copied (by a profile in the map).
      const reacts = sheet.Reactions.filter(r => keyOf(r[1]) === me);
      row('reactions', reacts.length, reacts.map(r => gs.str(r[0])).filter(id => copiedPosts.has(id)), await has('reactions', 'post_id'));
      const comments = sheet.Comments.filter(r => keyOf(r[2]) === me);
      row('comments', comments.length, comments.filter(r => gs.ID.test(gs.str(r[0])) && copiedPosts.has(gs.str(r[1])) && gs.str(r[4])).map(r => gs.str(r[0])),
        await has('comments', 'id'));
    }
  }
  const names = sheet.Exercises.map(r => gs.exerciseFromSheet(r, '')).filter(Boolean).map((x: any) => x.name.toLowerCase());
  const haveNames = (await column(db, 'exercises', 'name')).map(n => n.toLowerCase());
  out.push({ profile: '(everyone)', email: '', table: 'exercises', sheetRaw: sheet.Exercises.length, sheet: names.length, db: haveNames.length,
    missing: names.filter(n => !haveNames.includes(n)).length, extra: haveNames.filter(n => !names.includes(n)).length });
  return out;
}

// ---------- Command line ----------

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment first.');
  const db = adminClient(url, key);

  const setEmail = process.argv.indexOf('--set-email');
  if (setEmail > 0) {
    const [from, to] = process.argv.slice(setEmail + 1, setEmail + 3);
    const id = (await usersByEmail(db)).get(String(from).toLowerCase());
    if (!id || !to) throw new Error('Usage: --set-email <current email> <new email> (and the current email must have an account).');
    const { error } = await db.auth.admin.updateUserById(id, { email: to, email_confirm: true });
    if (error) throw error;
    console.log(`Changed the account's email from ${from} to ${to}.`);
    return;
  }

  const dir = arg('--dir'), mapFile = arg('--map');
  if (!dir || !mapFile) throw new Error('Usage: --dir <folder of CSV files> --map <map.json> [--dry-run | --verify]');
  const sheet = readSheet(dir), map: ImportMap = JSON.parse(readFileSync(mapFile, 'utf8'));
  console.log(`Sheet: ${TABS.map(t => `${sheet[t].length} ${t}`).join(', ')}`);

  if (process.argv.includes('--verify')) {
    const checks = await verify(db, sheet, map);
    console.table(checks.map(c => ({ profile: c.profile, email: c.email, table: c.table, 'Sheet rows': c.sheetRaw, 'old site kept': c.sheet,
      Postgres: c.db, 'missing in Postgres': c.missing, 'only in Postgres': c.extra })));
    const bad = checks.filter(c => c.missing);
    console.log(bad.length ? `${bad.length} table(s) are missing rows.` : 'Everything the old site kept is in Postgres.');
    process.exitCode = bad.length ? 1 : 0;
    return;
  }
  const dry = process.argv.includes('--dry-run');
  const { lines } = await importSheet(db, sheet, map, dry);
  console.log(lines.join('\n'));
  console.log(dry ? 'Dry run: nothing was written.' : 'Done. Run again with --verify to compare.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
}
