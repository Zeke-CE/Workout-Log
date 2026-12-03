import { beforeEach, describe, expect, it } from 'vitest';
import { importCsv, parseCsv, toCsv } from '../../src/csv';
import { LIFT_COLS, RIR_COL, TECH_COLS } from '../../src/constants';
import { reindex } from '../../src/ops';
import { S, blank, setS } from '../../src/state';

beforeEach(() => {
  localStorage.clear();
  setS(blank());
  reindex();
});

describe('parseCsv / toCsv', () => {
  it('handles quotes, doubled quotes, commas and line breaks inside quotes', () => {
    expect(parseCsv('a,"b,c","say ""hi""","x\ny"\r\n1,2,3,4')).toEqual([['a', 'b,c', 'say "hi"', 'x\ny'], ['1', '2', '3', '4']]);
  });
  it('round-trips', () => {
    const rows = [['2026-11-01', 'Push, heavy', 'Bench', 1, 8, 100, 'felt "good"']];
    expect(parseCsv(toCsv(['a', 'b', 'c', 'd', 'e', 'f', 'g'], rows))).toEqual([['a', 'b', 'c', 'd', 'e', 'f', 'g'], rows[0].map(String)]);
  });
});

describe('lifts CSV export → import', () => {
  it('restores the same rows: straight, with RIR, and a drop-set sub-set', async () => {
    const lifts = [
      ['2026-11-01', 'Push', 'Barbell Bench Press - Medium Grip', 1, 8, 100, 'note'],
      ['2026-11-01', 'Push', 'Barbell Bench Press - Medium Grip', 2, 7, 100, '', '', '', '', '', '1-2'],
      ['2026-11-01', 'Push', 'Barbell Bench Press - Medium Grip', 2, 5, 80, '', '1', 'drop', '', ''],
    ];
    // The same padding the Export button uses (main.ts).
    const csv = toCsv(LIFT_COLS.concat(TECH_COLS, RIR_COL), lifts.map(r => r.concat('', '', '', '', '').slice(0, 12)));
    await importCsv(csv);
    expect(S.lifts).toEqual(lifts);
  });
  it('writes notes that look like formulas as text, and reads them back unchanged', async () => {
    const lifts = [
      ['2026-11-01', 'Push', 'Bench', 1, 8, 100, '=HYPERLINK("http://x","y")'],
      ['2026-11-01', 'Push', 'Bench', 2, 8, 100, '+1 rep next time'],
      ['2026-11-01', 'Push', 'Bench', 3, 8, 100, "'quoted"],
    ];
    const csv = toCsv(LIFT_COLS, lifts);
    const cells = parseCsv(csv).slice(1).map(r => r[6]);
    expect(cells).toEqual(["'=HYPERLINK(\"http://x\",\"y\")", "'+1 rep next time", "'quoted"]);
    await importCsv(csv);
    expect(S.lifts).toEqual(lifts);
  });
});
