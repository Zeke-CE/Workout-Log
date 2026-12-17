// The Train draft (D) and lift rows, both ways: saving a draft makes rows; editing a logged session makes a draft from them.
// No DOM here, so the round trip can be tested on its own.
import { TECH, liftRow, okRir } from './constants';
import { toNum, used } from './lib/util';

/** Lift rows for everything typed in a draft, or the sets that can't be saved (each as a readable line). */
export function draftRows(d, date, workout) {
  const out = [], errors = [];
  const bad = (w, reps) => typeof w !== 'number' || w < 0 || typeof reps !== 'number' || reps <= 0 || !Number.isInteger(reps);
  d.items.forEach(it => it.sets.forEach((s, j) => {
    // A set's own note; a draft started before per-set notes may still carry one note for the whole exercise.
    const w = toNum(s.w), reps = toNum(s.r), notes = (s.n || it.notes || '').trim();
    if (!used(s)) return;
    if (bad(w, reps)) return errors.push(`${it.ex} set ${j + 1}: weight "${w}", reps "${reps}"`);
    out.push(liftRow([date, workout, it.ex, j + 1, reps, w, notes], null, okRir(s.rir || '') ? s.rir : ''));
    // Sub-sets left blank were skipped on the day. A blank weight means the weight of the row above; only a drop needs its own.
    const walk = (kids, path, above, where) => (kids || []).forEach((n, k) => {
      const own = n.t === 'drop' || n.t === 'myo' ? toNum(n.w) : '', wt = own === '' && n.t !== 'drop' ? above : own;
      const r = toNum(n.r), rest = n.t === 'myo' ? toNum(n.rest) : '', at = `${where} › ${TECH[n.t][1].toLowerCase()} ${k + 1}`;
      if (!used(n)) return;
      if (bad(wt, r) || (rest !== '' && !(rest >= 0))) return errors.push(`${at}: ${n.t === 'myo' ? `rest "${rest}", ` : ''}weight "${wt}", reps "${r}"`);
      out.push([date, workout, it.ex, j + 1, r, wt, notes, path + (k + 1), n.t, rest, n.t === 'partial' ? n.rom || 0.5 : '']);
      walk(n.kids, `${path}${k + 1}.`, wt, at);
    });
    walk(s.kids, '', w, `${it.ex} set ${j + 1}`);
  }));
  return { out, errors };
}

const text = v => (v === '' || v == null ? '' : String(v));

/**
 * A draft holding one logged session (its rows for that date and workout), for editing on the Train tab.
 * Saving it unchanged gives back the same rows. A set number seen twice (the session was logged twice) becomes an extra set.
 */
export function draftFromRows(date, workout, rows) {
  const items = [], byEx = new Map(), at = new Map(); // at: exercise → set number → the set it was put in
  const item = ex => {
    if (!byEx.has(ex)) {
      byEx.set(ex, { ex, notes: '', sets: [] });
      items.push(byEx.get(ex));
      at.set(ex, new Map());
    }
    return byEx.get(ex);
  };
  const blankSet = () => ({ w: '', r: '', kids: [] });
  rows.filter(r => r[0] === date && r[1] === workout).forEach(r => {
    const it = item(r[2]), n = Number(r[3]), sets = at.get(r[2]);
    if (!r[7]) {
      const s = { w: text(r[5]), r: text(r[4]), kids: [], ...(r[6] ? { n: r[6] } : {}), ...(r[11] ? { rir: r[11] } : {}) };
      if (sets.has(n) || !(n >= 1)) it.sets.push(s); // a repeat of this set number: keep it as one more set
      else {
        while (it.sets.length < n - 1) it.sets.push(blankSet()); // a set left blank on the day
        if (it.sets.length === n - 1) it.sets.push(s); else it.sets[n - 1] = s;
      }
      sets.set(n, s);
      return;
    }
    // A sub-set: its path ('2.1') says where it hangs under the set.
    if (!sets.has(n)) { // a sub-set without its set: only from rows edited by hand
      sets.set(n, blankSet());
      it.sets.push(sets.get(n));
    }
    const parent = sets.get(n);
    const path = String(r[7]).split('.').map(Number);
    let list = parent.kids;
    path.slice(0, -1).forEach(k => { list = (list[k - 1] || (list[k - 1] = { t: r[8], kids: [] })).kids; });
    const t = r[8], kid = { t, r: text(r[4]), kids: [],
      ...(t === 'drop' || t === 'myo' ? { w: text(r[5]) } : {}), ...(t === 'myo' ? { rest: text(r[9]) } : {}), ...(t === 'partial' ? { rom: Number(r[10]) || 0.5 } : {}) };
    const k = path[path.length - 1] - 1, was = list[k];
    if (was && !was.r && !was.w) list[k] = { ...kid, kids: was.kids }; // a placeholder made for a deeper sub-set
    else if (was || !(k >= 0)) list.push(kid);
    else list[k] = kid;
  });
  items.forEach(it => it.sets.forEach(s => { s.kids = compact(s.kids); }));
  return { date, workout, oneOff: false, body: '', items, edit: { date, workout } };
}

const compact = list => list.filter(Boolean).map(n => ({ ...n, kids: compact(n.kids || []) }));
