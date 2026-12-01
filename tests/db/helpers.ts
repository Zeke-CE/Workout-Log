// Talks to the local Supabase stack (`npx supabase start` + `npx supabase functions serve`).
import { execSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const status = JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
export const API: string = status.API_URL;
const ANON: string = status.ANON_KEY, SERVICE: string = status.SERVICE_ROLE_KEY;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
export const admin = createClient(API, SERVICE, opts);
export const anon = createClient(API, ANON, opts);

export type User = { id: string; handle: string; token: string; db: SupabaseClient };
let n = 0;
/** A new signed-in person with a unique handle. */
export async function newUser(prefix = 'u'): Promise<User> {
  const handle = `${prefix}${Date.now().toString(36)}${n++}`.slice(0, 24), email = `${handle}@test.local`, password = 'test-pass-123';
  const made = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { handle } });
  if (made.error) throw made.error;
  const client = createClient(API, ANON, opts);
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return { id: data.user.id, handle, token: data.session.access_token, db: client };
}

/** Calls an Edge Function the way the page will. */
export async function call(fn: 'sync' | 'feed' | 'account', who: User | null, body: Record<string, unknown>) {
  const res = await fetch(`${API}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: `Bearer ${who.token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, ...(await res.json()) };
}
