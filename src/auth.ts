// Signing in with Supabase Auth (VITE_BACKEND=supabase): email and password, email confirmation, forgot password,
// and calling the Edge Functions as the signed-in person. The Apps Script sign-in (profile + passcode) stays in db.ts.
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import { SKEY } from './constants';
import { $, h, say } from './lib/dom';
import { msgOf } from './lib/util';

let client: SupabaseClient | null = null;
/** The Supabase client, loaded on first use so the Apps Script build doesn't carry it. */
export async function sb(): Promise<SupabaseClient> {
  if (!client) {
    const { createClient } = await import('@supabase/supabase-js');
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      // Implicit flow: a confirmation or reset link works even when it is opened on another device than the one that asked.
      auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'workoutlog.auth' },
    });
  }
  return client;
}

const fail = (message: string, code: string) => Object.assign(new Error(message), { code });

/** Calls an Edge Function (sync, feed, account) as the signed-in person. Same reply shape as the Apps Script backend. */
export async function callFunction(action: string, body: Record<string, unknown>) {
  const { data } = await (await sb()).auth.getSession(); // refreshes the token when it is about to expire
  if (!data.session) throw fail('Please sign in again.', 'auth');
  let res: Response, o: any;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/${action}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw fail(`Could not reach the database (${msgOf(err)}).`, 'offline');
  }
  try {
    o = await res.json();
  } catch {
    throw fail(`The database sent a reply that could not be read (HTTP ${res.status}).`, 'server');
  }
  if (res.status === 401) throw fail((o && o.error) || 'Please sign in again.', 'auth');
  if (!o || !o.ok) throw fail((o && o.error) || 'The database sent an empty reply.', (o && o.code) || 'server');
  return o;
}

type Who = { profile: string; token: string; uid: string };

/** Who is signed in, or null. Uses the copy saved at the last sign-in when it matches, so the app opens offline. */
async function whoIs(c: SupabaseClient): Promise<Who | null> {
  const { data } = await c.auth.getSession();
  if (!data.session) return null;
  const uid = data.session.user.id;
  try {
    const saved = JSON.parse(localStorage.getItem(SKEY) || 'null');
    if (saved && saved.uid === uid && typeof saved.profile === 'string') return { profile: saved.profile, token: '', uid };
  } catch { /* unreadable or blocked: ask the database */ }
  const { data: p, error } = await c.from('profiles').select('handle').eq('id', uid).single();
  if (error) throw new Error(error.message);
  return { profile: p.handle, token: '', uid };
}

// ---------- The sign-in screen ----------

type Mode = 'login' | 'signup' | 'forgot' | 'reset';
const gate = { mode: 'login' as Mode, busy: false, email: '', resend: false };

/**
 * At startup: who is signed in, if anyone. Also reads what a link from an email brought back in the address (a confirmed
 * account, a password reset, or an expired link). Returns { profile } or null, with the sign-in screen ready to draw.
 */
export async function startSupabase(): Promise<Who | null> {
  const hash = new URLSearchParams(location.hash.slice(1)), kind = hash.get('type'), err = hash.get('error_description');
  const c = await sb();
  await c.auth.getSession(); // finishes reading the link's tokens from the address
  if (location.href.includes('#')) history.replaceState(null, '', location.pathname + location.search);
  if (err) {
    gate.mode = /expired|invalid/i.test(err) ? 'forgot' : 'login';
    setTimeout(() => say('gstatus', `That link did not work (${err}). ${gate.mode === 'forgot' ? 'Ask for a new one below.' : 'Try signing in.'}`, 'err'));
    return null;
  }
  if (kind === 'recovery') {
    gate.mode = 'reset';
    return null;
  }
  try {
    return await whoIs(c);
  } catch (e) {
    setTimeout(() => say('gstatus', `Could not load your profile (${msgOf(e)}).`, 'err'));
    return null;
  }
}

const field = (label: string, attrs: Record<string, any>) => h('label', {}, label, h('input', { required: true, ...attrs }));

export function drawSupabaseGate() {
  const m = gate.mode;
  $('gmode').hidden = m === 'reset';
  $('gmode').replaceChildren(...([['Sign in', 'login'], ['Create account', 'signup']] as const).map(([text, mode]) => h('button', {
    type: 'button', 'aria-pressed': String(m === mode || (m === 'forgot' && mode === 'login')),
    onclick: () => { gate.mode = mode; gate.resend = false; say('gstatus', ''); drawSupabaseGate(); },
  }, text)));
  // The email is the login, so it is the "username" password managers save (not the profile name).
  const email = field('Email', { id: 'gemail', type: 'email', autocomplete: 'username', autocapitalize: 'none', spellcheck: false, maxLength: 254, value: gate.email });
  const pass = (auto: string) => field(m === 'reset' ? 'New password' : 'Password',
    { id: 'gpass', type: 'password', autocomplete: auto, minLength: m === 'login' ? undefined : 8, maxLength: 72 });
  const kids = {
    login: [email, pass('current-password'),
      h('button', { type: 'button', class: 'linkish', onclick: () => { gate.mode = 'forgot'; say('gstatus', ''); drawSupabaseGate(); } }, 'Forgot your password?')],
    signup: [email, pass('new-password'),
      field('Profile name', { id: 'gname', type: 'text', autocomplete: 'nickname', autocapitalize: 'words', maxLength: 24, pattern: '[A-Za-z0-9][A-Za-z0-9 _\\-]{0,23}' }),
      h('p', { class: 'hint' }, 'Your profile name is shown on the Feed. Your email is never shown to anyone. Passwords need at least 8 characters.')],
    forgot: [email, h('p', { class: 'hint' }, 'We will email you a link to set a new password.')],
    reset: [pass('new-password'), h('p', { class: 'hint' }, 'Pick a new password of at least 8 characters.')],
  }[m];
  const go = { login: 'Sign in', signup: 'Create account', forgot: 'Email me a link', reset: 'Save new password' }[m];
  $('gform').replaceChildren(...kids,
    h('button', { id: 'ggo', class: 'btn', type: 'submit', disabled: gate.busy }, gate.busy ? 'One moment…' : go),
    ...(gate.resend ? [h('button', { type: 'button', onclick: resend }, 'Send the confirmation email again')] : []));
}

const value = (id: string) => ($(id) ? String($(id).value) : '');
/** Shows the form as working (or not) without redrawing it, so what was typed stays. */
const busy = (on: boolean) => {
  gate.busy = on;
  const go = $('ggo'), label = { login: 'Sign in', signup: 'Create account', forgot: 'Email me a link', reset: 'Save new password' }[gate.mode];
  if (go) { go.disabled = on; go.textContent = on ? 'One moment…' : label; }
};

/** Handles the sign-in form. `enter` opens the app once someone is signed in. */
export async function submitSupabaseGate(ev: Event, enter: (s: Who) => void) {
  ev.preventDefault();
  if (gate.busy) return;
  const m = gate.mode, email = value('gemail').trim(), password = value('gpass'), handle = value('gname').trim().replace(/\s+/g, ' ');
  gate.email = email;
  busy(true);
  say('gstatus', '');
  let note: [string, string] | null = null;
  try {
    const c = await sb(), here = location.origin + location.pathname;
    if (m === 'login') {
      const { error } = await c.auth.signInWithPassword({ email, password });
      if (error) {
        if (/not confirmed/i.test(error.message)) {
          gate.resend = true;
          drawSupabaseGate(); // adds the resend button
          throw new Error('Your email is not confirmed yet. Open the link in the email we sent, or send it again below.');
        }
        throw new Error(/invalid login/i.test(error.message) ? 'That email or password is not right.' : error.message);
      }
    } else if (m === 'signup') {
      if (!/^[A-Za-z0-9][A-Za-z0-9 _-]{0,23}$/.test(handle)) {
        throw new Error('Profile names are 1 to 24 letters, numbers, spaces, - or _, and start with a letter or number.');
      }
      const free = await c.rpc('handle_available', { handle });
      if (free.error) throw new Error(free.error.message);
      if (!free.data) throw new Error(`The profile name "${handle}" is taken. Pick another one.`);
      const { data, error } = await c.auth.signUp({ email, password, options: { data: { handle }, emailRedirectTo: here } });
      if (error) throw new Error(error.message);
      if (!data.session) {
        gate.mode = 'login';
        gate.resend = true;
        note = [`Almost done: we sent a confirmation link to ${email}. Open it on this phone or computer to finish, then sign in here.`, 'ok'];
      }
    } else if (m === 'forgot') {
      const { error } = await c.auth.resetPasswordForEmail(email, { redirectTo: here });
      if (error) throw new Error(error.message);
      gate.mode = 'login';
      note = [`If ${email} has an account, a link to set a new password is on its way. It works once, for an hour.`, 'ok'];
    } else {
      const { error } = await c.auth.updateUser({ password });
      if (error) throw new Error(error.message);
      note = ['Your new password is saved.', 'ok'];
    }
    const who = note && m !== 'reset' ? null : await whoIs(c);
    busy(false);
    if (who) {
      gate.mode = 'login'; // what the screen shows after signing out
      gate.resend = false;
      if (note) setTimeout(() => say('warn', note![0], note![1]));
      return enter(who);
    }
    drawSupabaseGate();
    if (note) say('gstatus', note[0], note[1]);
  } catch (err) {
    busy(false);
    say('gstatus', msgOf(err), 'err');
  }
}

async function resend() {
  const email = value('gemail').trim() || gate.email;
  const { error } = await (await sb()).auth.resend({ type: 'signup', email, options: { emailRedirectTo: location.origin + location.pathname } });
  say('gstatus', error ? `Could not send it: ${error.message}` : `Sent. Check ${email} (and its spam folder).`, error ? 'err' : 'ok');
}

export async function signOutSupabase() {
  await (await sb()).auth.signOut({ scope: 'local' }).catch(() => { /* already signed out, or offline: the local copy is gone either way */ });
}

/** Deletes the account and everything in it (the database removes all its rows). */
export async function deleteAccount() {
  await callFunction('account', { action: 'delete' });
  await signOutSupabase();
}
