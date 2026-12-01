// Helpers the Edge Functions share: CORS, replies, sign-in check and converting between table rows and the page's rows.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { ValidationError } from '../../../shared/validate.ts';
import type { LiftRow } from '../../../shared/types.ts';

// The page sends a bearer token (no cookies), so any origin may call; the token is what grants access.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const reply = (o: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/** Same reply shape as the Apps Script backend: { ok: true, ... } or { ok: false, error, code }. */
export function serve(handler: (req: Record<string, any>, db: SupabaseClient, me: string) => Promise<Record<string, unknown>>) {
  Deno.serve(async (request: Request) => {
    if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (request.method !== 'POST') return reply({ ok: false, error: 'Use POST.', code: 'invalid' }, 405);
    try {
      // A client that acts as the person signed in, so row-level security applies to everything it does.
      const auth = request.headers.get('Authorization') ?? '';
      const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
        global: { headers: { Authorization: auth } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await db.auth.getUser(auth.replace(/^Bearer /, ''));
      if (error || !data.user) throw new ValidationError('Please sign in again.', 'auth');
      let body: Record<string, any>;
      try {
        body = await request.json();
      } catch {
        throw new ValidationError('The request could not be read.');
      }
      return reply({ ...(await handler(body ?? {}, db, data.user.id)), ok: true });
    } catch (err) {
      if (err instanceof ValidationError) return reply({ ok: false, error: err.userMessage, code: err.code }, err.code === 'auth' ? 401 : 400);
      console.error(err);
      const why = err instanceof Error ? err.message : String(err);
      return reply({ ok: false, error: `The database hit a problem (${why}). Nothing was lost; it will retry.`, code: 'server' }, 500);
    }
  });
}

/** Throws on a database error, so it is reported as a server problem (and the page retries). */
export function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

/** Reads every row of a query, past PostgREST's 1000-row page limit. `query` must order its rows. */
export async function readAll<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [], size = 1000;
  for (let from = 0; ; from += size) {
    const page = must(await query(from, from + size - 1)) ?? [];
    out.push(...page);
    if (page.length < size) return out;
  }
}

export type LiftRecord = {
  date: string; workout: string; exercise: string; set_no: number; reps: number; weight: number | string; notes: string;
  sub: string | null; technique: string | null; rest_s: number | string | null; rom: number | string | null; rir: string | null;
};
export const LIFT_FIELDS = 'date, workout, exercise, set_no, reps, weight, notes, sub, technique, rest_s, rom, rir';

const n = (v: number | string) => Number(v);
const blankOr = (v: number | string | null) => (v === null ? '' : n(v));

/** A table row as the page's lift row: 7 values, 11 with a technique, 12 with reps in reserve (the shape cleanLift makes). */
export function liftRow(r: LiftRecord): LiftRow {
  const base = [r.date, r.workout, r.exercise, r.set_no, r.reps, n(r.weight), r.notes] as const;
  const tech = r.technique ? [r.sub ?? '', r.technique, blankOr(r.rest_s), blankOr(r.rom)] : null;
  if (r.rir) return [...base, ...(tech ?? ['', '', '', '']), r.rir] as LiftRow;
  return (tech ? [...base, ...tech] : [...base]) as LiftRow;
}

/** A checked page row as a table row. row_key is the row as JSON, the exact-repeat check both sides use. */
export function liftRecord(row: LiftRow, user_id: string) {
  const [date, workout, exercise, set_no, reps, weight, notes, sub = '', technique = '', rest_s = '', rom = '', rir = ''] = row as unknown[];
  const opt = <T>(v: T) => (v === '' ? null : v);
  return { user_id, date, workout, exercise, set_no, reps, weight, notes, sub: opt(sub), technique: opt(technique),
    rest_s: opt(rest_s), rom: opt(rom), rir: opt(rir), row_key: JSON.stringify(row) };
}

export const iso = (t: string) => new Date(t).toISOString();
export type { SupabaseClient };
