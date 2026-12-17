import { REMOTE } from './config';
import { BANK, type Exercise, BUILTIN, GROUP_FINE } from './data/bank';
import { sync } from './db';
import { dayNum, monday, numYmd, plan, today } from './lib/util';
import { S, clearExamples, commit } from './state';
import { FEED_OPS, applyFeedOp } from './views/feed';
import { RD, REPDB_ALIAS, norm } from './views/map';

export let ALL: Exercise[] = BANK, BY = new Map<string, any>(); // ALL = the picker list: exercises added to the database, then RepDB's (or BANK until it loads). BY = name lookup, also covering BANK names in the history. Both rebuilt by reindex()
// ---------- Changes: every edit to the data is one of these, on this device and in the database alike ----------

const byDate = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0); // sort is stable, so set order within a day is kept
export const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** [primary, secondary] RepDB muscles for an exercise that only has muscle-group tags. */
export function groupFine({ primary, secondary }) {
  const spread = gs => [...new Set(gs.flatMap(g => GROUP_FINE[g] || []))], p = spread(primary);
  return [p, spread(secondary).filter(m => !p.includes(m))];
}

const fineFor = name => { const r = RD.idx && (RD.idx.byId[REPDB_ALIAS[name.toLowerCase()]] || RD.idx.byNorm[norm(name)]); return r ? r.fine : null; };
/** A built-in name can't be added as your own exercise, unless RepDB has loaded and has no match for it (then it can't be searched). */
export const locked = name => BUILTIN.has(name.toLowerCase()) && (!RD.idx || !!fineFor(name));

export function reindex() {
  const rep = RD.idx, lc = e => e.name.toLowerCase();
  const mine = S.exercises.filter(e => !locked(e.name)).map(e => ({ ...e, custom: true, fine: e.fine || fineFor(e.name) || groupFine(e) })), taken = new Set(mine.map(lc));
  ALL = mine.concat(rep ? rep.list.filter(e => !taken.has(lc(e))) : BANK);
  BY = new Map(BANK.map(e => [lc(e), { ...e, fine: fineFor(e.name) }] as [string, any]).concat(ALL.map(e => [lc(e), e] as [string, any])));
}

/**
 * { t: 'lifts' | 'bw', rows }            add rows; exact repeats are skipped, so sending one twice is harmless
 * { t: 'workouts', workouts }            replace the list of saved workouts
 * { t: 'exercise', ex } / { t: 'delExercise', name }   add, change or remove an exercise that is not built in
 * { t: 'delDay', date }                  remove that day's sets and body weight (and its Feed posts)
 * { t: 'editSession', date, workout, rows }  replace that session's sets with rows (all of the same date and workout); body weight and posts stay
 * Feed (see applyFeedOp): { t: 'post', id, date, workout, caption, rpe, notes_on, stats, at } / { t: 'delPost', id }
 *   { t: 'react', id, on } / { t: 'comment', id, post, text, at } / { t: 'delComment', id }
 * Training partners (database only): { t: 'partner', handle, on } add or accept (on) / withdraw, decline or remove (off)
 *   { t: 'share', id, to, workout, note, at } send a saved workout to a partner / { t: 'unshare', id } withdraw it, or take it out of your inbox
 * With a database, Feed changes are not kept in S: the Feed tab shows the loaded posts with the queued changes laid over them.
 * Returns the number of rows added for 'lifts', 'bw' and 'editSession'.
 */
export function applyOp(op) {
  if (FEED_OPS.has(op.t)) {
    if (!REMOTE) S.posts = applyFeedOp(S.posts, op);
    return;
  }
  if (op.t === 'editSession') {
    S.lifts = S.lifts.filter(r => !(r[0] === op.date && r[1] === op.workout));
    return applyOp({ t: 'lifts', rows: op.rows });
  }
  if (op.t === 'lifts' || op.t === 'bw') {
    const target = op.t === 'lifts' ? S.lifts : S.bw, seen = new Set(target.map(r => JSON.stringify(r)));
    let added = 0;
    op.rows.forEach(r => {
      const k = JSON.stringify(r);
      if (seen.has(k)) return;
      seen.add(k);
      target.push(r);
      added++;
    });
    target.sort(byDate);
    return added;
  }
  if (op.t === 'partner') {
    const was = S.partners.find(p => same(p.handle, op.handle));
    // The database knows whether the name exists and whether they asked first; the next sync brings its answer.
    if (!op.on) S.partners = S.partners.filter(p => p !== was);
    else if (!was) S.partners = S.partners.concat({ handle: op.handle.trim(), state: 'out' });
    else if (was.state === 'in') S.partners = S.partners.map(p => (p === was ? { ...p, state: 'both' } : p));
    if (!op.on) {
      S.inbox = S.inbox.filter(x => !same(x.from, op.handle));
      S.sent = S.sent.filter(x => !same(x.to, op.handle));
    }
    return;
  }
  if (op.t === 'share') {
    if (!S.sent.some(x => x.id === op.id)) S.sent = S.sent.concat({ id: op.id, to: op.to, workout: op.workout, note: op.note, at: op.at || new Date().toISOString() });
    return;
  }
  if (op.t === 'unshare') {
    S.inbox = S.inbox.filter(x => x.id !== op.id);
    S.sent = S.sent.filter(x => x.id !== op.id);
    return;
  }
  if (op.t === 'workouts') S.workouts = op.workouts.map(w => ({ name: w.name, items: w.items.map(x => ({ ex: x.ex, sets: x.sets, tech: plan(x.tech) })) }));
  if (op.t === 'exercise') S.exercises = S.exercises.filter(e => !same(e.name, op.ex.name)).concat({ ...op.ex, mine: true });
  if (op.t === 'delExercise') S.exercises = S.exercises.filter(e => !same(e.name, op.name));
  if (op.t === 'delDay') {
    S.lifts = S.lifts.filter(r => r[0] !== op.date);
    S.bw = S.bw.filter(r => r[0] !== op.date);
    if (!REMOTE) S.posts = applyFeedOp(S.posts, op);
  }
  reindex();
}

/** Makes the changes on this device, all or none, and queues them for the database when there is one. */
export function act(...ops) {
  let out;
  commit(() => {
    if (ops.some(op => op.t === 'lifts' || op.t === 'bw' || op.t === 'editSession')) clearExamples();
    out = ops.map(applyOp);
    if (REMOTE) S.outbox.push(...ops);
  });
  sync();
  return out;
}

/** First run: three starter workouts plus marked example history so the charts show something. */
export function seed() {
  const w = (name, ...ex) => ({ name, items: ex.map(x => ({ ex: x, sets: 3 })) });
  S.workouts = [
    w('Push', 'Barbell Bench Press - Medium Grip', 'Dumbbell Shoulder Press', 'Incline Dumbbell Press', 'Triceps Pushdown'),
    w('Pull', 'Bent Over Barbell Row', 'Wide-Grip Lat Pulldown', 'Face Pull', 'Barbell Curl'),
    w('Legs', 'Barbell Squat', 'Romanian Deadlift', 'Leg Extensions', 'Standing Calf Raises'),
  ];
  S.demo = true;
  addExamples();
}
export function addExamples() {
  const start = [135, 40, 45, 50, 115, 100, 40, 60, 185, 155, 90, 120], now = dayNum(today());
  S.lifts = [];
  S.bw = [];
  for (let wk = 9; wk >= 0; wk--) {
    const mon = monday(now) - 7 * wk, step = 9 - wk;
    S.workouts.slice(0, 3).forEach((w, wi) => {
      const day = mon + wi * 2;
      if (day > now) return;
      w.items.forEach((it, xi) => {
        const weight = start[(wi * 4 + xi) % start.length] + 5 * Math.floor(step / 3), reps = 6 + (step % 3);
        for (let s = 1; s <= it.sets; s++) S.lifts.push([numYmd(day), w.name, it.ex, s, reps - Number(s > 1), weight, '']);
      });
    });
    if (mon <= now) S.bw.push([numYmd(mon), 181 - step * 0.4]);
  }
}
