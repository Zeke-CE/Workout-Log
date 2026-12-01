// Values the database checks too come from shared/ (one copy for the page and the server).
import * as shared from '../shared/constants.ts';
import { SUPABASE } from './config';

export const MECHANICS = shared.MECHANICS as readonly string[];
export const KEY = 'workoutlog.v5', DKEY = KEY + '.draft'; // this browser's own data when there is no database
// Supabase mode keeps its own copies (v7), so an offline queue made for the Apps Script database is never sent to Supabase.
export const KEY6 = SUPABASE ? 'workoutlog.v7' : 'workoutlog.v6', SKEY = KEY6 + '.session', LKEY = KEY6 + '.legacy'; // with a database: one copy per profile, plus who is signed in
export const ONE_OFF = '+'; // workout names cannot start with +, so this never collides with one
export const SESSION_REF = 11, WEEK_REF = 10, SHOW_MAX = 30, MAX_SETS = 10;
export const FORMULA_START = shared.FORMULA_START; // a spreadsheet would read these as formulas when the CSV is opened
export const LIFT_COLS = ['date', 'workout', 'exercise', 'set', 'reps', 'weight', 'notes'], BW_COLS = ['date', 'weight'];
// A lifts row for an intensity-technique sub-set carries 4 more values. sub = its place under the set: '2' is the second
// sub-set, '2.1' the first one nested under that. A straight set stays 7 values long.
export const TECH_COLS = ['sub', 'technique', 'rest_s', 'rom'], SUB = shared.SUB;
// Reps in reserve, when one was picked: a 12th value after the 4 technique ones (blank on a straight set). 'F' = failed rep,
// '2' = 2 in reserve, '1-2' = a range, lower first. A set without one stays 7 (or 11) long. Code.gs keeps the same shape (cleanLift).
export const RIR_COL = 'rir', RIRS = shared.RIRS as readonly string[];
const RIR_RE = shared.RIR_RE;
export const okRir = v => { const m = RIR_RE.exec(v); return !!m && (!m[3] || RIRS.indexOf(m[1]) < RIRS.indexOf(m[3])); };
export const rirText = v => (v ? String(v).replace('-', '–') : '');
/** A lift row in its one canonical shape: 7 values, 11 with a technique, 12 with reps in reserve. */
export const liftRow = (base, tech, rir) => (rir ? base.concat(tech || ['', '', '', ''], [rir]) : tech ? base.concat(tech) : base);
// technique: [tag, name, how to do it]. Sources are listed under "Where the numbers come from".
export const TECH = {
  partial: ['Partial', 'Partial reps', 'At failure, keep going through part of the range, in the stretched part of the lift. Same weight.'],
  myo: ['Myo', 'Myo reps', 'Rest about 20 seconds, then a mini-set of a few reps. Repeat until you lose a rep. Same weight unless you enter one.'],
  'rest-pause': ['Rest-pause', 'Rest-pause', 'Rack the weight for a few breaths, then add the extra reps you can. Same weight.'],
  drop: ['Drop', 'Drop set', 'Cut the weight by about a fifth and go again straight away.'],
};
export const ROMS: [string, any][] = [['¼ range', 0.25], ['½ range', 0.5], ['¾ range', 0.75]];
