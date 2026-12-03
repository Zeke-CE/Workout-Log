// Which database the page uses, chosen at build time:
//   (default)          → the Supabase project (sign-in with email and password)
//   VITE_BACKEND=local → browser-only mode: no database, data stays in this browser (tests, and trying the app offline)
// Set it in .env.local for development, or in the build environment.
const LOCAL = import.meta.env.VITE_BACKEND === 'local';

// The Supabase project. Both values are public by design (row-level security protects the data); the local stack's
// values go in .env.local (`npx supabase status`).
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || 'https://fqvyfzsdomsyqujarser.supabase.co';
export const SUPABASE_KEY: string = import.meta.env.VITE_SUPABASE_KEY || 'sb_publishable_2unV_YHpbs0Ek4kMgT5-Pg_vHsl2mfI';

/** true = there is a database to sign in to and sync with. */
export const REMOTE = !LOCAL;
