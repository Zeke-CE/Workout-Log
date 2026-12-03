import { beforeEach, describe, expect, it } from 'vitest';
import { freshGap, stats, trendData, volume } from '../../src/calc';
import { numYmd, monday, dayNum, today } from '../../src/lib/util';
import { act, applyOp, reindex } from '../../src/ops';
import { S, blank, setS } from '../../src/state';

const BENCH = 'Barbell Bench Press - Medium Grip';
const row = (date: string, set: number, reps: number, weight: number, ex = BENCH) => [date, 'Push', ex, set, reps, weight, ''];

beforeEach(() => {
  localStorage.clear();
  setS(blank());
  reindex();
});

describe('applyOp', () => {
  it('adds lift rows sorted by date and skips exact repeats', () => {
    expect(applyOp({ t: 'lifts', rows: [row('2026-11-02', 1, 8, 100), row('2026-11-01', 1, 8, 95)] })).toBe(2);
    expect(applyOp({ t: 'lifts', rows: [row('2026-11-02', 1, 8, 100)] })).toBe(0);
    expect(S.lifts.map(r => r[0])).toEqual(['2026-11-01', '2026-11-02']);
  });
  it('replaces workouts and keeps only the technique plan of each item', () => {
    applyOp({ t: 'workouts', workouts: [{ name: 'Push', items: [{ ex: BENCH, sets: 3, tech: [{ t: 'drop', kids: [], w: 5 }] }] }] });
    expect(S.workouts).toEqual([{ name: 'Push', items: [{ ex: BENCH, sets: 3, tech: [{ t: 'drop', kids: [] }] }] }]);
  });
  it('adds, replaces (case-insensitively) and removes an exercise', () => {
    const ex = { name: 'Cable Thing', primary: ['chest'], secondary: [], equipment: 'cable', mechanic: '' };
    applyOp({ t: 'exercise', ex });
    applyOp({ t: 'exercise', ex: { ...ex, name: 'cable thing', primary: ['lats'] } });
    expect(S.exercises).toHaveLength(1);
    expect(S.exercises[0]).toMatchObject({ name: 'cable thing', primary: ['lats'], mine: true });
    applyOp({ t: 'delExercise', name: 'CABLE THING' });
    expect(S.exercises).toEqual([]);
  });
  it('removes one day of lifts and body weight', () => {
    applyOp({ t: 'lifts', rows: [row('2026-11-01', 1, 8, 95), row('2026-11-02', 1, 8, 100)] });
    applyOp({ t: 'bw', rows: [['2026-11-01', 180], ['2026-11-02', 181]] });
    applyOp({ t: 'delDay', date: '2026-11-01' });
    expect(S.lifts.map(r => r[0])).toEqual(['2026-11-02']);
    expect(S.bw).toEqual([['2026-11-02', 181]]);
  });
  it('adds, accepts and removes training partners, and with them the workouts sent between you', () => {
    const w = { name: 'Push', items: [{ ex: BENCH, sets: 3, tech: [] }] };
    S.partners = [{ handle: 'Sam', state: 'in' }];
    S.inbox = [{ id: 'in000001', from: 'Sam', workout: w, note: '', at: '2026-12-01T00:00:00.000Z' }];
    applyOp({ t: 'partner', handle: 'sam', on: true });
    applyOp({ t: 'partner', handle: 'Alex', on: true });
    applyOp({ t: 'partner', handle: 'alex', on: true });
    expect(S.partners).toEqual([{ handle: 'Sam', state: 'both' }, { handle: 'Alex', state: 'out' }]);
    applyOp({ t: 'share', id: 'out00001', to: 'Sam', workout: w, note: 'hi', at: '2026-12-02T00:00:00.000Z' });
    applyOp({ t: 'share', id: 'out00001', to: 'Sam', workout: w, note: 'hi', at: '2026-12-02T00:00:00.000Z' }); // a retry
    expect(S.sent).toEqual([{ id: 'out00001', to: 'Sam', workout: w, note: 'hi', at: '2026-12-02T00:00:00.000Z' }]);
    applyOp({ t: 'partner', handle: 'SAM', on: false });
    expect(S.partners).toEqual([{ handle: 'Alex', state: 'out' }]);
    expect([S.inbox, S.sent]).toEqual([[], []]);
  });
  it('takes a sent workout out of the inbox or the sent list', () => {
    const w = { name: 'Push', items: [{ ex: BENCH, sets: 3, tech: [] }] };
    S.inbox = [{ id: 'aaaaaaaa', from: 'Sam', workout: w, note: '', at: '' }];
    S.sent = [{ id: 'bbbbbbbb', to: 'Sam', workout: w, note: '', at: '' }];
    applyOp({ t: 'unshare', id: 'aaaaaaaa' });
    applyOp({ t: 'unshare', id: 'bbbbbbbb' });
    expect([S.inbox, S.sent]).toEqual([[], []]);
  });
});

describe('act', () => {
  it('stores the change in this browser and clears example data', () => {
    S.demo = true;
    S.lifts = [row('2026-01-01', 1, 1, 1)];
    act({ t: 'lifts', rows: [row('2026-11-02', 1, 8, 100)] });
    const saved = JSON.parse(localStorage.getItem('workoutlog.v5')!);
    expect(saved.demo).toBe(false);
    expect(saved.lifts).toEqual([row('2026-11-02', 1, 8, 100)]);
    expect(saved.outbox).toEqual([]); // nothing is queued without a database
  });
});

describe('stats and freshGap', () => {
  it('finds the best set, the last session and the first sets', () => {
    applyOp({ t: 'lifts', rows: [row('2026-11-01', 1, 8, 100), row('2026-11-01', 2, 6, 100), row('2026-11-05', 1, 5, 110), row('2026-11-05', 2, 4, 110)] });
    const s = stats()(BENCH)!;
    expect(s.pr).toEqual({ weight: 110, reps: 5, date: '2026-11-05' });
    expect(s.last.date).toBe('2026-11-05');
    expect(s.last.sets.map(x => x.reps)).toEqual([5, 4]);
    expect(s.fresh).toHaveLength(2);
  });
  it('compares with an exact first set, else estimates from the best Epley 1RM', () => {
    const fresh = [{ weight: 100, reps: 8, date: '2026-11-01' }];
    expect(freshGap(fresh, 100, 6, BENCH)).toMatchObject({ max: 8, gap: 2, est: null });
    const est = freshGap(fresh, 110, 5, BENCH)!; // 1RM ≈ 126.7 → 4 reps at 110 (Epley, rounded down)
    expect(est.max).toBe(Math.floor(30 * ((100 * (1 + 8 / 30)) / 110 - 1) + 1e-9));
    expect(est.est).not.toBeNull();
    expect(freshGap(fresh, 110, 5, 'Assisted Dip')).toBeNull();
  });
});

describe('volume and trendData', () => {
  it('counts 1 per set for a primary muscle and ½ for a secondary one', () => {
    const { tot, unknown } = volume([{ ex: BENCH, sets: 3, tech: [] }, { ex: 'Nope', sets: 2, tech: [] }], false);
    expect(tot.chest.p).toBe(3);
    expect(tot.triceps.s).toBe(1.5);
    expect(unknown).toEqual(['Nope']);
  });
  it('puts this week\'s sets in the last weekly bucket', () => {
    const mon = numYmd(monday(dayNum(today())));
    applyOp({ t: 'lifts', rows: [row(mon, 1, 8, 100), row(mon, 2, 8, 100)] });
    const t = trendData(4);
    expect(t.M.chest.setsP).toEqual([0, 0, 0, 2]);
    expect(t.X[BENCH.toLowerCase()].sets).toEqual([0, 0, 0, 2]);
  });
});
