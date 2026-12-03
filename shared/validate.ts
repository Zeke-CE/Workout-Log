// Checks every change before the database stores it. First ported from the clean* validators in backend/Code.gs (now archived)
// with the same rules and messages; tests/unit/validate.test.ts pins the results. Pure functions, so they run in the browser,
// in Node (tests) and in Deno (Supabase Edge Functions); imports carry their .ts extension for Deno.
import { EQUIP, FINE, HANDLE, ID, MAX, MECHANICS, MUSCLES, RIRS, RIR_RE, SUB, TECHNIQUES } from './constants.ts';
import type { FineMuscle, Muscle } from './constants.ts';
import type { BwRow, ExerciseInput, LiftRow, Post, PostStats, Shared, StraightRow, TechPlan, Workout } from './types.ts';

/** A rejected change. `userMessage` is written for the person using the app. code: 'invalid' | 'auth' | 'server'. */
export class ValidationError extends Error {
  userMessage: string;
  code: string;
  constructor(message: string, code = 'invalid') {
    super(message);
    this.userMessage = message;
    this.code = code;
  }
}
export const fail = (message: string, code?: string) => new ValidationError(message, code);

const has = <T>(list: readonly T[], v: unknown): v is T => list.indexOf(v as T) >= 0;
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object';
const unique = <T>(v: T[]) => v.filter((m, i) => v.indexOf(m) === i);

/** A real calendar date written yyyy-mm-dd. */
export function isDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export const whole = (n: unknown, lo: number, hi: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi;

/** Trimmed text of at most `max` characters; `required` also refuses an empty one. */
export function label(v: unknown, what: string, max: number, required?: boolean): string {
  if (typeof v !== 'string') throw fail(what + ' is missing.');
  const s = v.trim();
  if (required && !s) throw fail(what + ' is missing.');
  if (s.length > max) throw fail(what + ' is longer than ' + max + ' characters.');
  return s;
}

/** A set: 7 values, 11 with a technique sub-set, 12 with reps in reserve (technique values blank on a straight set). */
export function cleanLift(r: unknown): LiftRow {
  if (!Array.isArray(r) || [7, 11, 12].indexOf(r.length) < 0) throw fail('A set row does not have 7, 11 or 12 values.');
  if (!isDate(r[0])) throw fail('"' + r[0] + '" is not a yyyy-mm-dd date.');
  if (!whole(r[3], 1, 99)) throw fail('Set "' + r[3] + '" is not a whole number, 1 or more.');
  if (!whole(r[4], 1, 9999)) throw fail('Reps "' + r[4] + '" is not a whole number, 1 or more.');
  if (typeof r[5] !== 'number' || !(r[5] >= 0) || r[5] > 99999) throw fail('Weight "' + r[5] + '" is not a number, 0 or more.');
  const row: StraightRow = [r[0], label(r[1], 'Workout name', MAX.name), label(r[2], 'Exercise', MAX.name, true), r[3], r[4], r[5], label(r[6], 'Notes', MAX.notes)];
  if (r.length === 7) return row;
  if (r.length === 12) {
    const m = RIR_RE.exec(r[11]);
    if (!m || (m[3] && RIRS.indexOf(m[1] as typeof RIRS[number]) >= RIRS.indexOf(m[3] as typeof RIRS[number]))) {
      throw fail('Reps in reserve "' + r[11] + '" is not F, 0 to 10, or a range such as 1-2.');
    }
    if (r[7] === '' && r[8] === '' && r[9] === '' && r[10] === '') return [...row, '', '', '', '', r[11]];
  }
  const blankOr = (v: unknown, lo: number, hi: number): v is number | '' => v === '' || (typeof v === 'number' && v >= lo && v <= hi);
  if (!has(TECHNIQUES, r[8]) || typeof r[7] !== 'string' || !SUB.test(r[7])) throw fail('Technique "' + r[8] + '" at "' + r[7] + '" is not a sub-set this log knows.');
  if (!blankOr(r[9], 0, 3600)) throw fail('Rest "' + r[9] + '" is not a number of seconds.');
  if (!blankOr(r[10], 0.01, 1)) throw fail('Range of motion "' + r[10] + '" is not a share of the range, up to 1.');
  return r.length === 12 ? [...row, r[7], r[8], r[9], r[10], r[11]] : [...row, r[7], r[8], r[9], r[10]];
}

/** A saved workout's planned sub-sets for an exercise's last set: up to 3 levels deep and 9 per level. */
export function cleanTech(list: unknown, depth: number): TechPlan[] {
  if (!Array.isArray(list) || list.length > 9 || (depth > 3 && list.length)) throw fail('A planned technique is not valid.');
  return list.map(n => {
    if (!isObj(n) || !has(TECHNIQUES, n.t)) throw fail('A planned technique is not one this log knows.');
    return { t: n.t, kids: cleanTech(n.kids || [], depth + 1) };
  });
}

export function cleanBw(r: unknown): BwRow {
  if (!Array.isArray(r) || r.length !== 2) throw fail('A body-weight row does not have 2 values.');
  if (!isDate(r[0])) throw fail('"' + r[0] + '" is not a yyyy-mm-dd date.');
  if (typeof r[1] !== 'number' || !(r[1] > 0) || r[1] > 9999) throw fail('Body weight "' + r[1] + '" is not a positive number.');
  return [r[0], r[1]];
}

export function cleanRows<T>(rows: unknown, clean: (r: unknown) => T): T[] {
  if (!Array.isArray(rows) || rows.length > MAX.rows) throw fail('Too many rows in one change.');
  return rows.map(clean);
}

/** The whole list of saved workouts (a 'workouts' op replaces it). */
export function cleanWorkouts(ws: unknown): Workout[] {
  if (!Array.isArray(ws) || ws.length > MAX.workouts) throw fail('Too many workouts.');
  const seen: Record<string, boolean> = {};
  return ws.map(w => {
    const name = label(isObj(w) ? w.name : undefined, 'Workout name', MAX.name, true);
    if (seen[name.toLowerCase()]) throw fail('Two workouts are named "' + name + '".');
    seen[name.toLowerCase()] = true;
    if (!Array.isArray(w.items) || !w.items.length || w.items.length > MAX.items) throw fail('"' + name + '" needs 1 to ' + MAX.items + ' exercises.');
    return {
      name,
      items: w.items.map((it: unknown) => {
        if (!isObj(it) || !whole(it.sets, 1, MAX.sets)) throw fail('"' + name + '" has an exercise without 1 to ' + MAX.sets + ' sets.');
        return { ex: label(it.ex, 'Exercise', MAX.name, true), sets: it.sets, tech: cleanTech(it.tech || [], 1) };
      }),
    };
  });
}

/** An exercise someone added: muscle groups from MUSCLES, optional exact muscles from FINE. */
export function cleanExercise(x: unknown): ExerciseInput {
  const name = label(isObj(x) ? x.name : undefined, 'Exercise name', MAX.name, true).replace(/\s+/g, ' ');
  const ex = x as Record<string, any>;
  const muscles = (v: unknown, what: string): Muscle[] => {
    if (!Array.isArray(v) || v.some(m => !has(MUSCLES, m))) throw fail(what + ' muscles for "' + name + '" are not from the muscle list.');
    return unique(v as Muscle[]);
  };
  const primary = muscles(ex.primary, 'Primary');
  if (!primary.length) throw fail('"' + name + '" needs at least one primary muscle.');
  if (!has(EQUIP, ex.equipment)) throw fail('Equipment for "' + name + '" is not from the equipment list.');
  if (!has(MECHANICS, ex.mechanic)) throw fail('Mechanic for "' + name + '" must be compound, isolation or blank.');
  const out: ExerciseInput = { name, primary, secondary: muscles(ex.secondary, 'Secondary').filter(m => primary.indexOf(m) < 0), equipment: ex.equipment, mechanic: ex.mechanic };
  if (ex.fine == null) return out; // an older client, or an import without exact muscles
  const f = ex.fine;
  const ok = Array.isArray(f) && f.length === 2 && f.every(v => Array.isArray(v) && v.length <= FINE.length && v.every(m => has(FINE, m)));
  if (!ok || !f[0].length) throw fail('The exact muscles for "' + name + '" must be from the muscle list, with at least one primary.');
  const pf = unique(f[0] as FineMuscle[]);
  out.fine = [pf, unique(f[1] as FineMuscle[]).filter(m => pf.indexOf(m) < 0)];
  return out;
}

/** A post's stats, as the page computed them: tiles, up to 4 highlight sentences and up to 6 [muscle group, sets]. */
export function cleanStats(s: unknown): PostStats {
  const upTo = (v: unknown, hi: number): v is number => typeof v === 'number' && isFinite(v) && v >= 0 && v <= hi;
  if (!isObj(s) || !whole(s.sets, 0, 9999) || !whole(s.sub, 0, 9999) || !upTo(s.load, 1e9) || !whole(s.bests, 0, 99)
    || !Array.isArray(s.hi) || s.hi.length > 4 || !Array.isArray(s.mus) || s.mus.length > 6) throw fail('The post\'s stats are not valid.');
  return {
    sets: s.sets, sub: s.sub, load: Math.round(s.load), bests: s.bests,
    hi: s.hi.map((t: unknown) => label(t, 'A highlight', 160, true)),
    mus: s.mus.map((m: unknown): [Muscle, number] => {
      if (!Array.isArray(m) || !has(MUSCLES, m[0]) || !upTo(m[1], 999)) throw fail('The post\'s muscle counts are not valid.');
      return [m[0], Math.round(m[1] * 2) / 2];
    }),
  };
}

/** A 'post' op: one shared session. */
export function cleanPost(op: Record<string, any>): Post {
  if (!ID.test(String(op.id))) throw fail('A post id is not valid.');
  if (!isDate(op.date)) throw fail('"' + op.date + '" is not a yyyy-mm-dd date.');
  const rpe = op.rpe === '' || op.rpe == null ? '' : op.rpe;
  if (rpe !== '' && !whole(rpe, 1, 10)) throw fail('Effort must be a whole number from 1 to 10.');
  return {
    id: op.id, date: op.date, workout: label(op.workout, 'Workout name', MAX.name),
    caption: label(op.caption == null ? '' : op.caption, 'Caption', MAX.caption),
    rpe, notes_on: op.notes_on === true, stats: cleanStats(op.stats),
  };
}

/** A profile name to look someone up by. */
export function cleanHandle(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!HANDLE.test(s)) throw fail('"' + String(v ?? '').slice(0, 40) + '" is not a profile name: 1 to 24 letters, numbers, spaces, _ or -.');
  return s;
}

/** A 'share' op: one saved workout sent to a training partner, with an optional note. */
export function cleanShare(op: Record<string, any>): Omit<Shared, 'at' | 'from'> & { to: string } {
  if (!ID.test(String(op.id))) throw fail('A sent workout id is not valid.');
  return { id: op.id, to: cleanHandle(op.to), workout: cleanWorkouts([op.workout])[0], note: label(op.note == null ? '' : op.note, 'Note', MAX.caption) };
}
