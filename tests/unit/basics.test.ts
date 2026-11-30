import { describe, expect, it } from 'vitest';
import { REMOTE } from '../../src/config';
import { liftRow, okRir } from '../../src/constants';
import { dayNum, isDate, monday, numYmd, toNum } from '../../src/lib/util';

describe('test setup', () => {
  it('runs in browser-only mode', () => expect(REMOTE).toBe(false));
});

describe('dates', () => {
  it('checks real yyyy-mm-dd dates only', () => {
    expect(isDate('2026-02-28')).toBe(true);
    expect(isDate('2026-02-30')).toBe(false);
    expect(isDate('2026-2-3')).toBe(false);
  });
  it('round-trips day numbers and finds the Monday', () => {
    expect(numYmd(dayNum('2026-11-30'))).toBe('2026-11-30');
    expect(numYmd(monday(dayNum('2026-12-03')))).toBe('2026-11-30'); // Thursday → Monday
    expect(numYmd(monday(dayNum('2026-11-30')))).toBe('2026-11-30');
  });
});

describe('toNum', () => {
  it('keeps blanks blank, reads numbers, leaves other text for validation', () => {
    expect(toNum('')).toBe('');
    expect(toNum(' 12.5 ')).toBe(12.5);
    expect(toNum('abc')).toBe('abc');
  });
});

describe('liftRow: the one canonical shape', () => {
  const base = ['2026-11-30', 'Push', 'Bench', 1, 8, 100, ''];
  it('is 7 long for a straight set', () => expect(liftRow(base, null, '')).toHaveLength(7));
  it('is 11 long with a technique', () => expect(liftRow(base, ['1', 'drop', '', ''], '')).toHaveLength(11));
  it('is 12 long with RIR, technique values blank on a straight set', () =>
    expect(liftRow(base, null, '2')).toEqual([...base, '', '', '', '', '2']));
});

describe('okRir', () => {
  it('accepts F, 0-10 and rising ranges', () => {
    ['F', '0', '10', '1-2', 'F-1'].forEach(v => expect(okRir(v)).toBe(true));
    ['11', '2-1', '-1', 'x', ''].forEach(v => expect(okRir(v)).toBe(false));
  });
});
