// Values the page and the database must agree on. The page and the Supabase functions both import them from here.

/** Muscle groups: an exercise's Primary/Secondary columns, the Trends groups. */
export const MUSCLES = ['abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'chest', 'forearms', 'glutes', 'hamstrings', 'lats',
  'lower back', 'middle back', 'neck', 'quadriceps', 'shoulders', 'traps', 'triceps'] as const;

/** The exact (RepDB) muscles an added exercise can list. Must equal the keys of XWALK in src/views/map.ts. */
export const FINE = ['abductors', 'adductors', 'neck', 'anterior_deltoid', 'biceps_brachii', 'brachialis', 'brachioradialis', 'erector_spinae',
  'forearm_extensors', 'forearm_flexors', 'forearms', 'gastrocnemius', 'gluteus_maximus', 'gluteus_medius', 'hamstrings', 'hip_flexors',
  'infraspinatus_teres_minor', 'lateral_deltoid', 'latissimus_dorsi', 'obliques', 'pectoralis_major', 'posterior_deltoid', 'quadratus_lumborum',
  'quadriceps', 'rectus_abdominis', 'rhomboids', 'serratus_anterior', 'soleus', 'supraspinatus', 'tibialis_anterior', 'transverse_abdominis',
  'trapezius', 'triceps_brachii'] as const;

export const EQUIP = ['bands', 'barbell', 'body only', 'cable', 'dumbbell', 'e-z curl bar', 'exercise ball', 'foam roll', 'kettlebells', 'machine',
  'medicine ball', 'none listed', 'other'] as const;

export const MECHANICS = ['', 'compound', 'isolation'] as const;

/** Intensity techniques a sub-set can use. */
export const TECHNIQUES = ['partial', 'myo', 'rest-pause', 'drop'] as const;
/** A sub-set's place under its set: '2' = second sub-set, '2.1' = first one nested under it. Up to 3 levels, 9 per level. */
export const SUB = /^[1-9](\.[1-9]){0,2}$/;

/** Reps in reserve: F (failed rep), 0 to 10, or a range with the lower value first, such as 1-2. */
export const RIRS = ['F', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'] as const;
export const RIR_RE = /^(F|10|[0-9])(-(10|[0-9]))?$/;

/** Text a spreadsheet would run as a formula. The Sheet stores it behind an apostrophe; CSV export refuses it. */
export const FORMULA_START = /^[=+\-@]/;

/** Size limits the database enforces. */
export const MAX = { ops: 200, rows: 20000, name: 80, notes: 500, workouts: 60, items: 40, sets: 10, caption: 280, comment: 500, feed: 30,
  partners: 100, pending: 20 } as const; // pending = workouts one person has sent another that are not yet accepted or dismissed

/** A profile name (the handle people find each other by). Same rule as profiles.handle in the migrations. */
export const HANDLE = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,23}$/;

/** Post, comment and sent-workout ids, made by the page so a retried request never doubles anything. */
export const ID = /^[a-z0-9]{8,40}$/;

export type Muscle = typeof MUSCLES[number];
export type FineMuscle = typeof FINE[number];
export type Equipment = typeof EQUIP[number];
export type Mechanic = typeof MECHANICS[number];
export type Technique = typeof TECHNIQUES[number];
