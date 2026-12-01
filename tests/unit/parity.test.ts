// backend/Code.gs (Apps Script) can't import shared/, so it keeps its own copies of the constants and validators.
// This runs Code.gs in a sandbox and checks that the copies match: same constants, and the same result (or the same
// error message) for every input below. When it fails, change both places the same way.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import * as C from '../../shared/constants';
import * as V from '../../shared/validate';
import { XWALK } from '../../src/views/map';
import { RIRS, SUB, TECH } from '../../src/constants';

const NAMES = ['MUSCLES', 'FINE', 'EQUIP', 'MECHANICS', 'TECHNIQUES', 'SUB', 'RIRS', 'RIR_RE', 'FORMULA_START', 'MAX', 'ID',
  'cleanLift', 'cleanTech', 'cleanBw', 'cleanRows', 'cleanWorkouts', 'cleanExercise', 'cleanStats', 'cleanPost', 'label', 'isDate'];
// Code.gs only declares things at its top level, so evaluating it needs none of the Apps Script services.
const gs = vm.runInNewContext(readFileSync('backend/Code.gs', 'utf8') + `\n;({ ${NAMES.join(', ')} })`, {});

/** The result, or the user-facing message of the error it threw. */
const run = (fn: (...a: any[]) => unknown, ...args: any[]) => {
  try {
    return { ok: JSON.parse(JSON.stringify(fn(...args))) };
  } catch (err: any) {
    if (!err.userMessage) throw err;
    return { error: err.userMessage };
  }
};
const same = (name: string, inputs: any[][]) => {
  for (const args of inputs) expect(run((V as any)[name], ...args), `${name}(${JSON.stringify(args)})`).toEqual(run(gs[name], ...args));
};

describe('constants match Code.gs', () => {
  for (const k of ['MUSCLES', 'FINE', 'EQUIP', 'MECHANICS', 'TECHNIQUES', 'MAX'] as const) {
    it(k, () => expect(JSON.parse(JSON.stringify(C[k]))).toEqual(JSON.parse(JSON.stringify(gs[k])))); // JSON: the sandbox has its own Array
  }
  for (const k of ['SUB', 'RIR_RE', 'FORMULA_START', 'ID'] as const) it(k, () => expect(C[k].source).toBe(gs[k].source));
  it('RIRS', () => expect([...C.RIRS]).toEqual([...gs.RIRS]));
});

describe('the page uses the same values', () => {
  it('XWALK keys are the exact muscles (FINE)', () => expect(Object.keys(XWALK).sort()).toEqual([...C.FINE].sort()));
  it('TECH keys are the techniques', () => expect(Object.keys(TECH).sort()).toEqual([...C.TECHNIQUES].sort()));
  it('RIRS and SUB come from shared/', () => { expect(RIRS).toBe(C.RIRS); expect(SUB).toBe(C.SUB); });
});

const d = '2026-11-30', base = [d, 'Push', 'Bench', 1, 8, 100, ''];
describe('validators match Code.gs', () => {
  it('cleanLift', () => same('cleanLift', [
    [base], [[...base.slice(0, 6), '  a note  ']], [[d, ' Push ', ' Bench ', 2, 10, 0, '']],
    [[...base, '1', 'drop', '', '']], [[...base, '2.1', 'partial', '', 0.5]], [[...base, '1', 'myo', 20, '']],
    [[...base, '', '', '', '', '1-2']], [[...base, '', '', '', '', 'F']], [[...base, '1', 'drop', '', '', '0']],
    // at the limits
    [[d, 'Push', 'Bench', 99, 9999, 99999, '']], [[d, 'Push', 'Bench', 100, 8, 100, '']], [[d, 'Push', 'Bench', 1, 10000, 100, '']], [[d, 'Push', 'Bench', 1, 8, 100000, '']],
    [[...base, '9.9.9', 'myo', 3600, '']], [[...base, '1', 'myo', 3601, '']], [[...base, '1', 'partial', '', 0.01]], [[...base, '1', 'partial', '', 0]], [[...base, '1', 'partial', '', 1]],
    // refused
    [base.slice(0, 6)], [null], ['x'], [['2026-02-30', ...base.slice(1)]], [[d, 'Push', '', 1, 8, 100, '']],
    [[d, 'Push', 'Bench', 0, 8, 100, '']], [[d, 'Push', 'Bench', 1, 8.5, 100, '']], [[d, 'Push', 'Bench', 1, 8, -5, '']],
    [[d, 'Push', 'Bench', 1, 8, '100', '']], [[d, 'Push', 'x'.repeat(81), 1, 8, 100, '']], [[d, 'Push', 'Bench', 1, 8, 100, 'n'.repeat(501)]],
    [[...base, '1', 'superset', '', '']], [[...base, '1.1.1.1', 'drop', '', '']], [[...base, '1', 'myo', 4000, '']],
    [[...base, '1', 'partial', '', 1.5]], [[...base, '', '', '', '', '2-1']], [[...base, '', '', '', '', '11']], [[...base, 1, 'drop', '', '']],
  ]));
  it('cleanBw', () => same('cleanBw', [[[d, 180]], [[d, 180.4]], [[d, 9999]], [[d, 0.1]], [[d, 0]], [[d, '180']], [[d]], [['30/11/2026', 180]], [[d, 10000]]]));
  it('cleanTech', () => same('cleanTech', [
    [[], 1], [[{ t: 'drop', kids: [{ t: 'partial' }] }], 1], [[{ t: 'drop', extra: 1 }], 1],
    [[{ t: 'nope' }], 1], [Array(10).fill({ t: 'drop' }), 1], [[{ t: 'drop', kids: [{ t: 'drop', kids: [{ t: 'drop', kids: [{ t: 'drop' }] }] }] }], 1], ['x', 1],
  ]));
  it('cleanWorkouts', () => same('cleanWorkouts', [
    [[{ name: ' Push ', items: [{ ex: 'Bench', sets: 3 }, { ex: 'Fly', sets: 2, tech: [{ t: 'drop' }] }] }]],
    [[]], [[{ name: 'A', items: [{ ex: 'x', sets: 1 }] }, { name: 'a', items: [{ ex: 'y', sets: 1 }] }]],
    [[{ name: 'A', items: [] }]], [[{ name: 'A', items: [{ ex: 'x', sets: 11 }] }]], [[{ name: '', items: [{ ex: 'x', sets: 1 }] }]],
    [[null]], ['x'], [Array(61).fill({ name: 'A', items: [{ ex: 'x', sets: 1 }] })],
  ]));
  it('cleanExercise', () => same('cleanExercise', [
    [{ name: '  Cable   Fly ', primary: ['chest', 'chest'], secondary: ['chest', 'shoulders'], equipment: 'cable', mechanic: 'isolation' }],
    [{ name: 'Row', primary: ['lats'], secondary: [], equipment: 'cable', mechanic: '', fine: [['latissimus_dorsi', 'latissimus_dorsi'], ['latissimus_dorsi', 'rhomboids']] }],
    [{ name: 'Row', primary: [], secondary: [], equipment: 'cable', mechanic: '' }],
    [{ name: 'Row', primary: ['wings'], secondary: [], equipment: 'cable', mechanic: '' }],
    [{ name: 'Row', primary: ['lats'], secondary: [], equipment: 'rope', mechanic: '' }],
    [{ name: 'Row', primary: ['lats'], secondary: [], equipment: 'cable', mechanic: 'hybrid' }],
    [{ name: 'Row', primary: ['lats'], secondary: [], equipment: 'cable', mechanic: '', fine: [[], []] }],
    [{ name: 'Row', primary: ['lats'], secondary: [], equipment: 'cable', mechanic: '', fine: [['wing'], []] }],
    [null], [{ name: '', primary: ['lats'] }],
  ]));
  const stats = { sets: 12, sub: 2, load: 5400.4, bests: 1, hi: ['New best: Bench 100 × 8'], mus: [['chest', 6.3], ['triceps', 3]] };
  it('cleanStats', () => same('cleanStats', [
    [stats], [{ ...stats, hi: [] , mus: [] }], [null], [{ ...stats, sets: -1 }], [{ ...stats, load: Infinity }], [{ ...stats, hi: Array(5).fill('x') }],
    [{ ...stats, mus: [['wings', 1]] }], [{ ...stats, mus: [['chest', 1000]] }], [{ ...stats, hi: [''] }],
  ]));
  it('cleanPost', () => same('cleanPost', [
    [{ id: 'abc12345', date: d, workout: 'Push', caption: ' hi ', rpe: 8, notes_on: true, stats }],
    [{ id: 'abc12345', date: d, workout: 'Push', rpe: '', stats }], [{ id: 'abc12345', date: d, workout: 'Push', rpe: null, notes_on: 'yes', stats }],
    [{ id: 'ABC', date: d, workout: 'Push', stats }], [{ id: 'abc12345', date: 'today', workout: 'Push', stats }],
    [{ id: 'abc12345', date: d, workout: 'Push', rpe: 11, stats }], [{ id: 'abc12345', date: d, workout: 'Push', caption: 'c'.repeat(281), stats }],
  ]));
  it('cleanRows', () => {
    expect(run(V.cleanRows, [[d, 1]], V.cleanBw)).toEqual(run(gs.cleanRows, [[d, 1]], gs.cleanBw));
    expect(run(V.cleanRows, 'x', V.cleanBw)).toEqual(run(gs.cleanRows, 'x', gs.cleanBw));
  });
  it('isDate and label', () => {
    for (const s of ['2026-11-30', '2024-02-29', '2025-02-29', '2026-1-1', '', null, 20261130]) expect(V.isDate(s)).toBe(gs.isDate(s));
    same('label', [[' x ', 'Name', 5], ['', 'Name', 5, true], ['toolong', 'Name', 5], [3, 'Name', 5]]);
  });
});
