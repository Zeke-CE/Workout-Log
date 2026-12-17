import { beforeEach, describe, expect, it } from 'vitest';
import { DKEY } from '../../src/constants';
import { draftFromRows, draftRows } from '../../src/draft';
import { today } from '../../src/lib/util';
import { applyOp, reindex } from '../../src/ops';
import { D, S, blank, load, setS } from '../../src/state';

const BENCH = 'Barbell Bench Press - Medium Grip', DIPS = 'Dips', d = '2026-11-02';

// One session with straight sets, RIR, notes, a drop set with a partial under it, myo reps and a set skipped on the day.
const session = [
  [d, 'Push', BENCH, 1, 8, 100, 'paused', '', '', '', '', '1-2'],
  [d, 'Push', BENCH, 2, 7, 100, ''],
  [d, 'Push', BENCH, 2, 5, 80, '', '1', 'drop', '', ''],
  [d, 'Push', BENCH, 2, 3, 80, '', '1.1', 'partial', '', 0.25],
  [d, 'Push', BENCH, 2, 4, 100, '', '2', 'myo', 20, ''],
  [d, 'Push', DIPS, 1, 12, 0, '', '', '', '', '', 'F'],
  [d, 'Push', DIPS, 3, 10, 0, ''],
];

beforeEach(() => {
  localStorage.clear();
  setS(blank());
  reindex();
});

describe('draftFromRows and draftRows', () => {
  it('give back the same rows when nothing is changed', () => {
    const draft = draftFromRows(d, 'Push', session);
    expect(draft.edit).toEqual({ date: d, workout: 'Push' });
    expect(draft.items.map(it => [it.ex, it.sets.length])).toEqual([[BENCH, 2], [DIPS, 3]]);
    expect(draftRows(draft, d, 'Push')).toEqual({ out: session, errors: [] });
  });

  it('only takes rows of that date and workout', () => {
    const others = [[d, 'Pull', 'Row', 1, 8, 100, ''], ['2026-11-03', 'Push', BENCH, 1, 8, 105, '']];
    expect(draftRows(draftFromRows(d, 'Push', [...others, ...session]), d, 'Push').out).toEqual(session);
  });

  it('keeps a session logged twice as extra sets', () => {
    const twice = [[d, 'Push', BENCH, 1, 8, 100, ''], [d, 'Push', BENCH, 1, 6, 110, '']];
    const draft = draftFromRows(d, 'Push', twice);
    expect(draft.items[0].sets.map(s => [s.w, s.r])).toEqual([['100', '8'], ['110', '6']]);
  });

  it('saves a changed weight', () => {
    const draft = draftFromRows(d, 'Push', session);
    draft.items[0].sets[1].w = '105';
    expect(draftRows(draft, d, 'Push').out[1]).toEqual([d, 'Push', BENCH, 2, 7, 105, '']);
  });
});

describe('editSession', () => {
  it('replaces only that date and workout', () => {
    const pull = [d, 'Pull', 'Row', 1, 8, 100, ''], later = ['2026-11-03', 'Push', BENCH, 1, 8, 105, ''];
    applyOp({ t: 'lifts', rows: [pull, later, ...session] });
    applyOp({ t: 'bw', rows: [[d, 180]] });
    expect(applyOp({ t: 'editSession', date: d, workout: 'Push', rows: [[d, 'Push', BENCH, 1, 9, 100, '']] })).toBe(1);
    expect(S.lifts).toEqual([pull, [d, 'Push', BENCH, 1, 9, 100, ''], later]);
    expect(S.bw).toEqual([[d, 180]]);
  });
});

describe('load', () => {
  it('keeps a picked workout with nothing typed yet, moved to today', () => {
    const draft = { date: '2026-01-01', workout: 'Push', oneOff: false, body: '', items: [{ ex: BENCH, notes: '', sets: [{ w: '', r: '', kids: [] }] }] };
    localStorage.setItem(DKEY, JSON.stringify(draft));
    load();
    expect(D).toEqual({ ...draft, date: today() });
  });

  it('keeps an edit on its own date', () => {
    const draft = draftFromRows(d, 'Push', session);
    localStorage.setItem(DKEY, JSON.stringify(draft));
    load();
    expect(D).toEqual(draft);
  });
});
