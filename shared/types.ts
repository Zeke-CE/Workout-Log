// The data shapes the page and the database exchange. Rows are positional arrays (see LIFT_COLS in src/constants.ts).
import type { Equipment, FineMuscle, Mechanic, Muscle, Technique } from './constants.ts';

/** [date, workout, exercise, set, reps, weight, notes] */
export type StraightRow = [string, string, string, number, number, number, string];
/** A sub-set: plus [sub, technique, rest_s ('' or seconds), rom ('' or share of the range)]. */
export type SubRow = [...StraightRow, string, Technique, number | '', number | ''];
/** With reps in reserve: the 4 technique values (blank on a straight set), then rir. */
export type RirRow = [...StraightRow, string, Technique | '', number | '', number | '', string];
export type LiftRow = StraightRow | SubRow | RirRow;

/** [date, body weight] */
export type BwRow = [string, number];

/** A planned sub-set on a saved workout: its technique and the sub-sets nested under it. */
export type TechPlan = { t: Technique; kids: TechPlan[] };
export type WorkoutItem = { ex: string; sets: number; tech: TechPlan[] };
export type Workout = { name: string; items: WorkoutItem[] };

/** An exercise someone added. fine = [primary, secondary] exact muscles, when known. */
export type ExerciseInput = { name: string; primary: Muscle[]; secondary: Muscle[]; equipment: Equipment; mechanic: Mechanic; fine?: [FineMuscle[], FineMuscle[]] };

/** A Feed post's summary, computed by the page when it posts. */
export type PostStats = { sets: number; sub: number; load: number; bests: number; hi: string[]; mus: [Muscle, number][] };
export type Post = { id: string; date: string; workout: string; caption: string; rpe: number | ''; notes_on: boolean; stats: PostStats };

/** A training partner. both = partners; out = you asked and they have not accepted; in = they asked you. */
export type Partner = { handle: string; state: 'both' | 'out' | 'in' };
/** A saved workout sent from one partner to another, waiting in the recipient's inbox until accepted or dismissed. */
export type Shared = { id: string; from?: string; to?: string; workout: Workout; note: string; at: string };

/** Every change to the data is one of these (see applyOp in src/ops.ts and the apply table in supabase/functions/sync). */
export type Op =
  | { t: 'lifts'; rows: LiftRow[] }
  | { t: 'bw'; rows: BwRow[] }
  | { t: 'workouts'; workouts: Workout[] }
  | { t: 'exercise'; ex: ExerciseInput }
  | { t: 'delExercise'; name: string }
  | { t: 'delDay'; date: string }
  | { t: 'editSession'; date: string; workout: string; rows: LiftRow[] }
  | ({ t: 'post'; at?: string } & Post)
  | { t: 'delPost'; id: string }
  | { t: 'react'; id: string; on: boolean }
  | { t: 'comment'; id: string; post: string; text: string; at?: string }
  | { t: 'delComment'; id: string }
  | { t: 'partner'; handle: string; on: boolean }
  | { t: 'share'; id: string; to: string; workout: Workout; note: string; at?: string }
  | { t: 'unshare'; id: string };
