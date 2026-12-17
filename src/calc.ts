import { count, dayNum, monday, today } from './lib/util';
import { BY } from './ops';
import { S } from './state';

// ---------- Shared calculations ----------

/**
 * Per exercise (lowercased name): pr = heaviest weight (lowest for "Assisted" lifts), most reps at that weight,
 * latest date with both; last = the sets of the most recent session; fresh = every first set (the one done fresh), for
 * freshGap. Technique sub-sets are left out. Returns a lookup function.
 */
export function stats(before?: string) { // before: only days before this one (editing a logged session compares it with what came earlier)
  const best = {}, last = {}, fresh = {};
  S.lifts.forEach(([date, , exercise, set, reps, weight, notes, , tech, , , rir]) => {
    const k = exercise.trim().toLowerCase();
    if (tech || (before && date >= before)) return;
    if (set === 1) (fresh[k] || (fresh[k] = [])).push({ weight, reps, date });
    if (!last[k] || date > last[k].date) last[k] = { date, sets: [] };
    if (last[k].date === date) last[k].sets[set - 1] = { weight, reps, notes: String(notes || ''), rir: rir || '' };
    const b = best[k];
    const heavier = b && (k.includes('assisted') ? weight < b.weight : weight > b.weight);
    const sameWeightBetter = b && weight === b.weight && (reps > b.reps || (reps === b.reps && date >= b.date));
    if (!b || heavier || sameWeightBetter) best[k] = { weight, reps, date };
  });
  return name => { const k = name.trim().toLowerCase(); return best[k] ? { pr: best[k], last: last[k], fresh: fresh[k] || [] } : null; };
}

/** Epley's one-rep-max estimate, and its inverse: the most whole reps that estimate allows at a weight. */
const e1rm = (w, reps) => w * (1 + reps / 30);
const repsAt = (max, w) => Math.max(0, Math.floor(30 * (max / w - 1) + 1e-9));

/**
 * How far a set's reps fell short of the most reps you have done at that weight as a first set (fresh). `fresh` = first
 * sets from history, plus today's first set when this is a later set. With no first set at that exact weight, the best
 * first set's Epley 1RM (sets of 12 reps or fewer when there are any) gives an estimate. Assisted and body-weight-only
 * lifts are only compared at an exact weight. Returns null when nothing compares.
 * { max, gap, est: { from: { weight, reps, date }, orm } | null, ref: { weight, reps, date } }
 */
export function freshGap(fresh, weight, reps, exercise) {
  if (typeof weight !== 'number' || typeof reps !== 'number' || reps < 1 || !fresh.length) return null;
  const exact = fresh.filter(f => f.weight === weight).sort((a, b) => b.reps - a.reps || (a.date < b.date ? 1 : -1))[0];
  if (exact) return { max: exact.reps, gap: exact.reps - reps, est: null, ref: exact };
  if (weight <= 0 || /assisted/i.test(exercise)) return null;
  const heavy = fresh.filter(f => f.weight > 0 && f.reps <= 12), pool = heavy.length ? heavy : fresh.filter(f => f.weight > 0);
  if (!pool.length) return null;
  const from = pool.reduce((b, f) => (e1rm(f.weight, f.reps) > e1rm(b.weight, b.reps) ? f : b)), orm = e1rm(from.weight, from.reps);
  const max = repsAt(orm, weight);
  return { max, gap: max - reps, est: { from, orm }, ref: from };
}

/**
 * Fractional sets per muscle for a list of {ex, sets, tech}: +1 per set to each primary muscle, +0.5 to each secondary.
 * t = the planned technique sub-sets, weighted the same way but kept apart.
 */
export function volume(items, fine) { // fine = count RepDB muscles instead of muscle groups
  const tot: Record<string, any> = {}, unknown = [], get = m => tot[m] || (tot[m] = { p: 0, s: 0, t: 0 });
  items.forEach(({ ex, sets, tech }) => {
    const e = BY.get(ex.toLowerCase()), mus = e && (fine ? e.fine : [e.primary, e.secondary]), n = count(tech);
    if (!mus) return unknown.push(ex);
    mus[0].forEach(m => { get(m).p += sets; get(m).t += n; });
    mus[1].forEach(m => { get(m).s += sets * 0.5; get(m).t += n * 0.5; });
  });
  return { tot, unknown };
}

/** Weekly (Mon–Sun) series per muscle for the last `weeks` weeks, ending with the current week. */
export function trendData(weeks) {
  const start = monday(dayNum(today())) - 7 * (weeks - 1);
  const zeros = () => Array(weeks).fill(0), blanks = () => Array(weeks).fill(null);
  const M: Record<string, any> = {}, get = m => M[m] || (M[m] = { setsP: zeros(), setsS: zeros(), setsT: zeros(), loadP: zeros(), loadS: zeros(), lifts: {}, strength: blanks() });
  const unknown = new Set(), X: Record<string, any> = {}; // X = per lift, by lowercase name: straight sets, load (sub-sets included), best estimated 1RM
  S.lifts.forEach(([date, , exercise, , reps, weight, , , tech, , rom]) => {
    const i = (monday(dayNum(date)) - start) / 7, sets = tech ? 'setsT' : 'setsP', load = weight * reps * (rom || 1);
    if (i < 0 || i >= weeks) return;
    // Estimated 1RM (Epley); only straight sets of 10 reps or fewer, and not assisted or zero-weight lifts.
    const oneRm = !tech && reps <= 10 && weight > 0 && !/assisted/i.test(exercise) ? (reps === 1 ? weight : weight * (1 + reps / 30)) : 0;
    const k = exercise.trim().toLowerCase(), x = X[k] || (X[k] = { name: exercise.trim(), sets: zeros(), load: zeros(), strength: blanks() });
    if (!tech) x.sets[i] += 1;
    x.load[i] += load;
    if (oneRm) x.strength[i] = Math.max(x.strength[i] || 0, oneRm);
    const e = BY.get(k);
    if (!e) return unknown.add(exercise);
    e.primary.forEach(m => {
      const g = get(m);
      g[sets][i] += 1;
      g.loadP[i] += load;
      if (oneRm) { const a = g.lifts[e.name] || (g.lifts[e.name] = blanks()); a[i] = Math.max(a[i] || 0, oneRm); }
    });
    e.secondary.forEach(m => { const g = get(m); g[tech ? 'setsT' : 'setsS'][i] += 0.5; g.loadS[i] += load * 0.5; });
  });
  // Strength index: each lift relative to its own first week in range (= 100), averaged over the lifts trained that week.
  Object.values(M).forEach(g => {
    const series = Object.values(g.lifts) as any[];
    for (let i = 0; i < weeks; i++) {
      const r = series.filter(a => a[i] != null).map(a => a[i] / a.find(v => v != null) * 100);
      if (r.length) g.strength[i] = r.reduce((x, y) => x + y, 0) / r.length;
    }
  });
  const sum = {}, n = {};
  S.bw.forEach(([date, wt]) => {
    const i = (monday(dayNum(date)) - start) / 7;
    if (i >= 0 && i < weeks) { sum[i] = (sum[i] || 0) + wt; n[i] = (n[i] || 0) + 1; }
  });
  return { start, M, X, unknown: [...unknown].sort(), body: blanks().map((_, i) => (n[i] ? sum[i] / n[i] : null)) };
}
