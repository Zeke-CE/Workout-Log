// Page rows as table rows. The sync function and scripts/sheet-import.ts both use these, so a row stored by either has
// the same row_key: the page's row as JSON, the exact-repeat check on both sides (unique per person in the tables).
import type { BwRow, LiftRow } from './types.ts';

/** A checked lift row as a `lifts` record. */
export function liftRecord(row: LiftRow, user_id: string) {
  const [date, workout, exercise, set_no, reps, weight, notes, sub = '', technique = '', rest_s = '', rom = '', rir = ''] = row as unknown[];
  const opt = <T>(v: T) => (v === '' ? null : v);
  return { user_id, date, workout, exercise, set_no, reps, weight, notes, sub: opt(sub), technique: opt(technique),
    rest_s: opt(rest_s), rom: opt(rom), rir: opt(rir), row_key: JSON.stringify(row) };
}

/** A checked body-weight row as a `body_weight` record. */
export function bwRecord(row: BwRow, user_id: string) {
  return { user_id, date: row[0], weight: row[1], row_key: JSON.stringify(row) };
}
