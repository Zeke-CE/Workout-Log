import { callFunction, deleteAccount, drawSupabaseGate, signOutSupabase, submitSupabaseGate } from './auth';
import { API_URL, REMOTE, SUPABASE } from './config';
import { KEY, LKEY, SKEY } from './constants';
import { $, h, say } from './lib/dom';
import { msgOf } from './lib/util';
import { act, applyOp, reindex } from './ops';
import { ask, closeSheet, openSheet } from './sheet';
import { D, S, blank, dataKey, draftKey, load, persist, session, setS, setSession, typed } from './state';
import { B, buildPicker, drawBuild } from './views/build';
import { F, FEED_OPS, drawBadge, drawFeed, feedSeen, loadFeed, resetFeed, typingIn } from './views/feed';
import { drawHistory, hist } from './views/history';
import { drawTrain } from './views/train';
import { drawTrends } from './views/trends';
import { setView } from './views/nav';

// ---------- The database: profiles and syncing ----------

export async function api(body) {
  if (SUPABASE) {
    const { action, token, ...rest } = body; // the Supabase functions read who you are from the sign-in, not a token in the body
    return callFunction(action, rest);
  }
  let res, o;
  try {
    // Sent as plain text on purpose: that keeps it a "simple" request, and Apps Script cannot answer a CORS preflight.
    res = await fetch(API_URL, { method: 'POST', body: JSON.stringify(body) });
  } catch (err) {
    throw Object.assign(new Error(`Could not reach the database (${msgOf(err)}).`), { code: 'offline' });
  }
  try {
    o = await res.json();
  } catch (err) {
    throw Object.assign(new Error(`The database sent a reply that could not be read (HTTP ${res.status}).`), { code: 'server' });
  }
  if (!o || !o.ok) throw Object.assign(new Error((o && o.error) || 'The database sent an empty reply.'), { code: (o && o.code) || 'server' });
  return o;
}

export const net = { busy: false, again: false, err: '', fresh: 0 }; // fresh = posts by others newer than the Feed last shown here

/** Uploads the queued changes, then replaces this device's copy with what the database holds. One request at a time. */
export async function sync() {
  if (!REMOTE || !session) return;
  if (net.busy) { net.again = true; return; }
  net.busy = true;
  net.again = false;
  drawSync();
  const who = session, sent = Math.min(S.outbox.length, 100);
  try {
    const ops = S.outbox.slice(0, sent);
    const res = await api({ action: 'sync', token: who.token, ops, seen: feedSeen() });
    if (session !== who) return; // signed out while the request was in the air
    // Feed changes the database now has: keep showing them until the Feed is next loaded.
    const out = new Set(res.rejected.map(r => r.i)), posted = ops.filter((op, i) => !out.has(i) && (FEED_OPS.has(op.t) || op.t === 'delDay'));
    F.applied.push(...posted);
    if (typeof res.fresh === 'number') net.fresh = res.fresh;
    const later = S.outbox.slice(sent); // changes made while the request was in the air: put them back on top
    setS({ ...blank(), lifts: res.lifts, bw: res.bw, workouts: res.workouts, exercises: res.exercises, synced: Date.now() });
    reindex();
    later.forEach(op => { applyOp(op); S.outbox.push(op); });
    net.err = '';
    net.again = net.again || later.length > 0;
    try {
      persist();
    } catch (err) {
      net.err = `Saved to the database, but this device could not keep its copy (${msgOf(err)}).`;
    }
    if (res.rejected.length) say('warn', `The database did not accept ${res.rejected.length} change(s), so they were dropped: ${res.rejected.map(r => r.why).join(' ')}`, 'err');
    refresh();
    if (!$('vFeed').hidden && (posted.length || net.fresh)) loadFeed();
  } catch (err) {
    if (session !== who) return;
    if (err.code === 'auth') { reSignIn(); return; }
    net.err = msgOf(err);
  } finally {
    net.busy = false;
    drawSync();
    if (net.again && session) sync();
  }
}

function drawSync() {
  const n = session ? S.outbox.length : 0, waiting = n ? `${n} change(s) waiting to upload. ` : '';
  $('sync').textContent = !REMOTE || !session ? ''
    : net.busy ? `${waiting}Syncing with the database…`
    : net.err ? `${waiting}${net.err} It will try again when you reopen the page or come back online; tap your name to retry now.`
    : n ? waiting
    : S.synced ? `Saved to the database. Last synced ${new Date(S.synced).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` : '';
}

/** Redraws everything after the data changed, without pulling a field out from under someone typing on the Train tab. */
export function refresh() {
  if (!D) return; // nothing loaded yet: the sign-in screen is showing (the exercise list can finish loading then)
  if (B.editing != null && !S.workouts[B.editing]) B.editing = null;
  const a = document.activeElement;
  if (!(a && $('vTrain').contains(a) && /^(INPUT|SELECT)$/.test(a.tagName))) drawTrain();
  drawBuild();
  buildPicker.redraw();
  drawHistory();
  drawSync();
  drawBadge();
  if (!$('vTrends').hidden) drawTrends();
  if (!$('vFeed').hidden && !typingIn('vFeed')) drawFeed();
}

/** Shows the sign-in screen, or loads the signed-in profile (or this browser's own data when there is no database). */
export function enter() {
  ['warn', 'tstatus', 'bstatus', 'dstatus', 'hstatus', 'estatus', 'gstatus', 'fstatus', 'fload'].forEach(id => say(id, ''));
  $('who').hidden = !session;
  $('who').textContent = session ? session.profile : '';
  if (session) $('who').setAttribute('aria-label', `Profile ${session.profile}: sync and sign out`);
  if (REMOTE && !session) {
    drawGate();
    drawSync();
    drawLegacy();
    return setView('Gate');
  }
  load();
  resetFeed();
  B.editing = null;
  B.items = [];
  $('bname').value = '';
  hist.shown = 20;
  refresh();
  drawLegacy();
  setView('Trends');
  sync();
}

const gate = { mode: 'login', busy: false };
function drawGate() {
  if (SUPABASE) return drawSupabaseGate();
  const fresh = gate.mode === 'signup';
  $('gmode').replaceChildren(...[['Sign in', 'login'], ['New profile', 'signup']].map(([text, mode]) => h('button', {
    type: 'button', 'aria-pressed': String(gate.mode === mode),
    onclick: () => { gate.mode = mode; say('gstatus', ''); drawGate(); },
  }, text)));
  $('gjoinWrap').hidden = !fresh;
  $('gpass').autocomplete = fresh ? 'new-password' : 'current-password';
  $('ghint').textContent = fresh
    ? 'Each profile has its own workouts, sets and body weight, kept apart from everyone else’s. The join code comes from the person who runs this log. A forgotten passcode can only be reset by that person, so pick one you will remember.'
    : 'Sign in to your profile. Your data lives in the shared database, so it follows you to any phone or computer.';
  $('ggo').textContent = gate.busy ? 'One moment…' : fresh ? 'Make profile' : 'Sign in';
  $('ggo').disabled = gate.busy;
}

/** Signed in: remember who (so the app opens offline next time) and open it. */
function signedIn(s) {
  setSession(s);
  try {
    localStorage.setItem(SKEY, JSON.stringify(session));
  } catch (err) { /* storage is blocked: signed in until the page closes; load() explains */ }
  enter();
}

export async function submitGate(ev) {
  if (SUPABASE) return submitSupabaseGate(ev, signedIn);
  ev.preventDefault();
  if (gate.busy) return;
  const profile = $('gname').value.trim(), passcode = $('gpass').value;
  if (!profile || !passcode) return say('gstatus', 'Enter a profile name and a passcode.', 'err');
  gate.busy = true;
  drawGate();
  say('gstatus', '');
  try {
    const res = await api({ action: gate.mode, profile, passcode, join: $('gjoin').value.trim() });
    setSession({ profile: res.profile, token: res.token });
    try {
      localStorage.setItem(SKEY, JSON.stringify(session));
    } catch (err) { /* storage is blocked: signed in until the page closes; load() explains */ }
    $('gpass').value = '';
    $('gjoin').value = '';
    gate.busy = false;
    enter();
  } catch (err) {
    gate.busy = false;
    drawGate();
    say('gstatus', msgOf(err), 'err');
  }
}

export function readSession() {
  try {
    const o = JSON.parse(localStorage.getItem(SKEY));
    return o && typeof o.profile === 'string' && typeof o.token === 'string' ? o : null;
  } catch (err) {
    return null; // blocked or unreadable: ask to sign in
  }
}

/** The database no longer accepts the saved sign-in. Unsent changes stay on this device until the profile signs in again. */
export function reSignIn() {
  const name = session.profile;
  try {
    localStorage.removeItem(SKEY);
  } catch (err) { /* storage is blocked, so nothing was stored */ }
  setSession(null);
  if (SUPABASE) signOutSupabase();
  enter();
  if ($('gname') && !SUPABASE) $('gname').value = name;
  say('gstatus', 'Please sign in again to keep syncing. Nothing on this device was lost.', 'err');
}

export function profileSheet() {
  const n = S.outbox.length;
  openSheet(session.profile, [
    h('p', {}, $('sync').textContent || 'Not synced yet.'),
    h('button', { type: 'button', onclick: () => { closeSheet(); sync(); } }, 'Sync now'),
    h('button', { type: 'button', class: 'danger', onclick: signOut }, SUPABASE ? 'Sign out' : 'Sign out or switch profile'),
    h('p', { class: 'hint' }, n
      ? `${n} change(s) have not reached the database yet. If you sign out now they stay on this device and upload the next time ${session.profile} signs in here.`
      : 'Signing out removes this profile’s copy from this device. Everything stays in the database.'),
    SUPABASE && h('details', {},
      h('summary', {}, 'Delete my account'),
      h('p', { class: 'hint' }, 'This permanently deletes your account, every workout, set and body weight, your saved workouts, and your Feed posts, applause and comments. Exercises you added stay for others to use. To keep a copy, export CSV files on the History tab first.'),
      h('button', { type: 'button', class: 'danger', onclick: removeAccount }, 'Delete my account')),
  ]);
}

function signOut() {
  closeSheet();
  try {
    if (!S.outbox.length) localStorage.removeItem(dataKey());
    if (!typed(D)) localStorage.removeItem(draftKey());
    localStorage.removeItem(SKEY);
  } catch (err) { /* storage is blocked, so nothing was stored */ }
  setSession(null);
  if (SUPABASE) signOutSupabase();
  net.err = '';
  enter();
}

async function removeAccount() {
  closeSheet();
  if (!await ask(`Delete the account ${session.profile} and everything in it? This cannot be undone.`, 'Delete everything')) return;
  try {
    await deleteAccount();
  } catch (err) {
    return say('warn', `The account was not deleted: ${msgOf(err)}`, 'err');
  }
  try {
    localStorage.removeItem(dataKey());
    localStorage.removeItem(draftKey());
    localStorage.removeItem(SKEY);
  } catch (err) { /* storage is blocked, so nothing was stored */ }
  setSession(null);
  net.err = '';
  enter();
  say('gstatus', 'Your account and everything in it are deleted.', 'ok');
}

/** What this browser saved before there was a database, if it is real data nobody has dealt with yet. */
function deviceData() {
  try {
    if (localStorage.getItem(LKEY)) return null;
    const o = JSON.parse(localStorage.getItem(KEY));
    return o && !o.demo && [o.lifts, o.bw, o.workouts].every(Array.isArray) && o.lifts.length + o.bw.length ? o : null;
  } catch (err) {
    return null; // blocked or unreadable: nothing to offer
  }
}
function drawLegacy() {
  const o = REMOTE && session ? deviceData() : null;
  $('legacy').hidden = !o;
  if (o) $('legacyText').textContent = `This device holds ${o.lifts.length} set(s) and ${o.bw.length} body-weight entr${o.bw.length === 1 ? 'y' : 'ies'} saved before profiles existed. Add them to ${session.profile}?`;
}
export function settleLegacy(add) {
  try {
    const o = deviceData();
    if (add && o) {
      const mine = new Set(S.workouts.map(w => w.name.toLowerCase()));
      act({ t: 'lifts', rows: o.lifts }, { t: 'bw', rows: o.bw },
        ...(o.exercises || []).map(e => ({ t: 'exercise', ex: { name: e.name, primary: e.primary, secondary: e.secondary, equipment: e.equipment, mechanic: e.mechanic || '', ...(e.fine ? { fine: e.fine } : {}) } })),
        { t: 'workouts', workouts: S.workouts.concat(o.workouts.filter(w => !mine.has(w.name.toLowerCase()))) });
    }
    localStorage.setItem(LKEY, 'done'); // the old data itself is left where it is
    refresh();
  } catch (err) {
    say('warn', `Could not settle the older data: ${msgOf(err)}`, 'err');
  }
  drawLegacy();
}
