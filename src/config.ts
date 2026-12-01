// Which database the page uses, chosen at build time:
//   VITE_BACKEND=supabase  → the Supabase project (sign-in with email and password)
//   otherwise              → the Apps Script web app over the Google Sheet (profile name and passcode)
//   VITE_API_URL=          → (empty, Apps Script mode only) browser-only mode: data stays in this browser
// Set them in .env.local for development, or in the build environment.
export const BACKEND: 'supabase' | 'apps-script' = import.meta.env.VITE_BACKEND === 'supabase' ? 'supabase' : 'apps-script';
export const SUPABASE = BACKEND === 'supabase';

const PROD_API_URL = 'https://script.google.com/macros/s/AKfycbxM-1M4mATyiitr0nvEes4RuE1CLCid-hcoC7Icwq6bUXpsRTeYuXBiqhIwW8S3kCh_qg/exec';
export const API_URL: string = SUPABASE ? '' : import.meta.env.VITE_API_URL ?? PROD_API_URL;

// The Supabase project. Both values are public by design (row-level security protects the data); the local stack's
// values go in .env.local (`npx supabase status`).
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || 'https://fqvyfzsdomsyqujarser.supabase.co';
export const SUPABASE_KEY: string = import.meta.env.VITE_SUPABASE_KEY || 'sb_publishable_2unV_YHpbs0Ek4kMgT5-Pg_vHsl2mfI';

/** true = there is a database to sign in to and sync with. */
export const REMOTE = SUPABASE || !!API_URL;
