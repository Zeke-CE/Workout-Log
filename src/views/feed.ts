import { REMOTE } from '../config';
import { KEY6, WEEK_REF } from '../constants';
import { MUSCLES } from '../data/bank';
import { api, net, reSignIn } from '../db';
import { $, h, say } from '../lib/dom';
import { big, dayNum, fmt, monday, msgOf, numYmd, shortDate, today } from '../lib/util';
import { BY, act, same } from '../ops';
import { ask, closeSheet, openSheet } from '../sheet';
import { S, session } from '../state';
import { longDate, setList } from './history';
import { setView } from './nav';

// ---------- Feed: shared sessions, with reactions and comments ----------

export const FEED_OPS = new Set(['post', 'delPost', 'react', 'comment', 'delComment']);
const MAX_CAPTION = 280, MAX_COMMENT = 500;
// Session RPE words, from Foster et al. 2001's scale (sources under "Why the Feed works this way").
const EFFORT = ['', 'very easy', 'easy', 'moderate', 'somewhat hard', 'hard', 'hard', 'very hard', 'very hard', 'very hard', 'maximal'];
/**
 * With a database: posts = the last loaded page(s), newest first; applied = Feed changes the database has accepted since that load,
 * still laid over the posts until the next load. Loaded only while the Feed tab is open; never stored on the device.
 */
export const F = { posts: [], applied: [], loaded: false, busy: false, again: false, err: '', more: false, week: null, filter: 'all', drafts: {}, open: {} };
export let justSaved = null; // { date, workout } of the session just saved on Train, for its Share button
export const setJustSaved = v => { justSaved = v; };

export function resetFeed() {
  Object.assign(F, { posts: [], applied: [], loaded: false, busy: false, again: false, err: '', more: false, week: null, drafts: {}, open: {} });
  net.fresh = 0;
  justSaved = null;
  $('tshare').hidden = true;
  drawBadge();
}

const me = () => (REMOTE ? (session ? session.profile : '') : 'You');
const mineP = p => same(p.profile, me());
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const dayRows = (date, workout) => S.lifts.filter(r => r[0] === date && r[1] === workout);
export const typingIn = id => { const a = document.activeElement; return !!a && $(id).contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName); };
const ago = iso => {
  const d = new Date(iso), mins = (Date.now() - d.getTime()) / 6e4;
  if (isNaN(d.getTime())) return '';
  return mins < 1 ? 'just now' : mins < 60 ? `${Math.floor(mins)} min ago` : mins < 1440 ? `${Math.floor(mins / 60)} h ago`
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

const seenKey = () => `${KEY6}.feedseen.${session.profile.toLowerCase()}`;
export function feedSeen() {
  try {
    return (session && localStorage.getItem(seenKey())) || '';
  } catch (err) {
    return '';
  }
}
/** The newest post by someone else that has been shown, so the tab badge only counts posts after it. */
function markSeen() {
  const newest = F.posts.filter(p => !mineP(p)).reduce((t, p) => (p.created > t ? p.created : t), '');
  try {
    if (newest > feedSeen()) localStorage.setItem(seenKey(), newest);
  } catch (err) { /* storage is blocked: the badge just counts from the start */ }
  net.fresh = 0;
  drawBadge();
}
export function drawBadge() {
  const n = REMOTE && session && $('vFeed').hidden ? net.fresh : 0;
  $('feedBadge').hidden = !n;
  $('feedBadge').textContent = n > 9 ? '9+' : String(n);
  $('tabFeed').setAttribute('aria-label', n ? `Feed, ${n} new post${n > 1 ? 's' : ''}` : 'Feed');
}

/** One Feed change applied to a list of posts, returning a new list. The database's `sync` does the same (Code.gs). */
export function applyFeedOp(list, op) {
  const edit = (id, fn) => list.map(p => (p.id === id ? fn(p) : p));
  if (op.t === 'post') {
    const old = list.find(p => p.id === op.id) || list.find(p => mineP(p) && p.date === op.date && p.workout === op.workout), keep = old && old.id === op.id;
    const p = { id: op.id, profile: me(), date: op.date, workout: op.workout, created: keep ? old.created : op.at, caption: op.caption, rpe: op.rpe,
      notes_on: op.notes_on, stats: op.stats, reactions: keep ? old.reactions : [], comments: keep ? old.comments : [] };
    return keep ? list.map(q => (q === old ? p : q)) : [p, ...list.filter(q => q !== old)];
  }
  if (op.t === 'delPost') return list.filter(p => !(p.id === op.id && mineP(p)));
  if (op.t === 'delDay') return list.filter(p => !(mineP(p) && p.date === op.date));
  if (op.t === 'react') return edit(op.id, p => ({ ...p, reactions: p.reactions.filter(n => !same(n, me())).concat(op.on ? [me()] : []) }));
  if (op.t === 'comment') return edit(op.post, p => (p.comments.some(c => c.id === op.id) ? p
    : { ...p, comments: p.comments.concat({ id: op.id, profile: me(), created: op.at, text: op.text }) }));
  if (op.t === 'delComment') return list.map(p => (p.comments.some(c => c.id === op.id) ? { ...p, comments: p.comments.filter(c => c.id !== op.id) } : p));
  return list;
}

/** What the Feed tab shows: loaded posts with this device's accepted and queued changes on top (or this browser's own posts). */
function feedPosts() {
  if (!REMOTE) return S.demo ? examplePosts() : S.posts;
  return F.applied.concat(S.outbox).reduce((list, op) => (FEED_OPS.has(op.t) || op.t === 'delDay' ? applyFeedOp(list, op) : list), F.posts);
}

/** Two posts made from the example history, so the empty demo shows what a post looks like. Never stored. */
function examplePosts() {
  const days = [...new Map(S.lifts.map(r => [JSON.stringify([r[0], r[1]]), [r[0], r[1]]])).values()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 2);
  return days.map(([date, workout], i) => ({ id: `ex${i}`, example: true, profile: 'Example', date, workout, created: date,
    caption: i ? '' : 'An example post. Yours will look like this once you share a session.', rpe: 7 - i, notes_on: false,
    stats: postStats(date, workout), reactions: [], comments: [], sets: dayRows(date, workout) }));
}

/**
 * The stats a post carries, from this profile's history up to that day: tiles, up to 4 highlights, and sets per muscle group.
 * Every highlight compares the session with your own earlier sessions. Bests and estimated maxes use straight sets only, as stats() does.
 */
function postStats(date, workout) {
  const day = dayRows(date, workout), straight = day.filter(r => !r[8]), earlier = S.lifts.filter(r => r[0] < date && !r[8]);
  const assisted = name => /assisted/i.test(name);
  const better = (a, b, name) => !b || (assisted(name) ? a.weight < b.weight : a.weight > b.weight) || (a.weight === b.weight && a.reps > b.reps);
  const top = (rows, name) => rows.reduce((b, r) => { const c = { weight: r[5], reps: r[4] }; return better(c, b, name) ? c : b; }, null);
  const est = r => (r[4] <= 10 && r[5] > 0 && !assisted(r[2]) ? (r[4] === 1 ? r[5] : r[5] * (1 + r[4] / 30)) : 0); // Epley, as trendData()
  const hi = []; // [rank, sentence]
  let bests = 0;
  [...new Set(straight.map(r => r[2].trim()))].forEach(name => {
    const now = straight.filter(r => same(r[2], name)), before = earlier.filter(r => same(r[2], name));
    if (!before.length) return hi.push([3, `First time doing ${name}.`]);
    const t = top(now, name);
    if (better(t, top(before, name), name)) {
      bests++;
      return hi.push([1, `New best on ${name}: ${t.weight} × ${t.reps}.`]);
    }
    const e1 = Math.max(0, ...now.map(est)), e0 = Math.max(0, ...before.map(est));
    if (e0 && e1 > e0) return hi.push([2, `New estimated max on ${name}: about ${Math.round(e1)} lb.`]);
    const last = before.reduce((d, r) => (r[0] > d ? r[0] : d), ''), lt = top(before.filter(r => r[0] === last), name), on = shortDate(dayNum(last));
    if (!better(t, lt, name)) return;
    const dw = fmt(Math.abs(t.weight - lt.weight)), dr = t.reps - lt.reps;
    hi.push([5, t.weight !== lt.weight ? `${name}: top set ${dw} lb ${assisted(name) ? 'less assistance' : 'heavier'} than on ${on}.`
      : `${name}: ${dr} more rep${dr > 1 ? 's' : ''} at ${t.weight} lb than on ${on}.`]);
  });
  // Sets per muscle group, 1 for a primary muscle and ½ for a secondary one, as on Trends.
  const tally = rows => {
    const t: Record<string, number> = {};
    rows.forEach(r => {
      const e = BY.get(r[2].trim().toLowerCase());
      if (!e) return;
      e.primary.forEach(m => { t[m] = (t[m] || 0) + 1; });
      e.secondary.forEach(m => { t[m] = (t[m] || 0) + 0.5; });
    });
    return t;
  };
  const mine = tally(straight), mon = monday(dayNum(date));
  const before = tally(S.lifts.filter(r => !r[8] && monday(dayNum(r[0])) === mon && (r[0] < date || (r[0] === date && r[1] !== workout))));
  Object.entries(mine).filter(([m, n]) => (before[m] || 0) < WEEK_REF && (before[m] || 0) + n >= WEEK_REF).slice(0, 2)
    .forEach(([m, n]) => hi.push([4, `${m[0].toUpperCase() + m.slice(1)} reached ${WEEK_REF} sets this week (${fmt((before[m] || 0) + n)}).`]));
  // Streak in weeks: one week off does not end it, two in a row do.
  const trained = new Set(S.lifts.filter(r => r[0] <= date).map(r => monday(dayNum(r[0]))));
  let n = 0, span = 0, gap = 0;
  for (let w = mon; gap < 2 && span < 104; w -= 7, span++) {
    if (trained.has(w)) { n++; gap = 0; } else gap++;
  }
  span -= gap;
  if (n >= 3) hi.push([6, n === span ? `${n} weeks in a row with training.` : `Trained ${n} of the last ${span} weeks.`]);
  return {
    sets: straight.length, sub: day.length - straight.length, bests,
    load: Math.round(day.reduce((t, r) => t + r[5] * r[4] * (r[10] || 1), 0)),
    hi: hi.sort((a, b) => a[0] - b[0]).slice(0, 4).map(x => x[1].slice(0, 160)),
    mus: Object.entries(mine).filter(([m]) => MUSCLES.includes(m)).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([m, v]) => [m, Math.round(v * 2) / 2]),
  };
}

/** A post. opt.preview = the copy shown while writing one (no buttons). */
function postCard(p, opt: any = {}) {
  const own = mineP(p), st = p.stats, social = REMOTE && !opt.preview && !p.example, manage = own && !opt.preview && !p.example;
  const rows = own && !p.example ? dayRows(p.date, p.workout) : p.sets || [];
  const who = REMOTE && own ? `${p.profile} (you)` : p.profile;
  const tile = (value, what, extra?) => h('div', { class: 'tile' }, h('span', { class: 'num' }, value), h('span', {}, what), extra ? h('span', {}, extra) : null);
  const kids = [
    h('div', { class: 'between' },
      h('div', {}, h('h3', {}, p.workout || 'Workout'),
        h('p', { class: 'hint' }, [who, longDate(p.date), p.rpe ? `effort ${p.rpe}/10, ${EFFORT[p.rpe]}` : ''].filter(Boolean).join(' · '))),
      manage ? h('div', { class: 'acts' },
        h('button', { type: 'button', 'aria-label': `Edit your post for ${p.date}`, onclick: () => shareSheet(p.date, p.workout) }, 'Edit'),
        h('button', { type: 'button', class: 'danger', 'aria-label': `Delete your post for ${p.date}`, onclick: () => removePost(p) }, 'Delete')) : null),
    p.caption ? h('p', { class: 'caption' }, p.caption) : null,
    h('div', { class: 'tiles' },
      tile(big(st.sets), st.sets === 1 ? 'set' : 'sets', st.sub ? `+ ${st.sub} sub-set${st.sub > 1 ? 's' : ''}` : ''),
      tile(big(st.load), 'lb lifted'),
      tile(String(st.bests), st.bests === 1 ? 'new best' : 'new bests')),
    st.hi.length ? h('ul', { class: 'hi' }, st.hi.map(t => h('li', {}, t))) : null,
    st.mus.length ? h('p', { class: 'hint' }, `Sets per muscle: ${st.mus.map(([m, v]) => `${m} ${fmt(v)}`).join(' · ')}`) : null,
    rows.length ? h('details', {}, h('summary', {}, p.notes_on ? 'Every set (weight × reps, notes)' : 'Every set (weight × reps)'), setList(rows, p.notes_on)) : null,
  ];
  if (social) {
    const n = p.reactions.length, clapped = p.reactions.some(x => same(x, me())), names = n ? h('span', { class: 'hint' }, `👏 ${p.reactions.join(', ')}`) : null;
    kids.push(own ? names : h('div', { class: 'wrap', style: 'align-items:center' },
      h('button', { type: 'button', class: 'clap', 'aria-pressed': String(clapped), 'aria-label': clapped ? 'Take back your applause' : `Applaud ${p.profile}'s session`,
        onclick: () => feedAct({ t: 'react', id: p.id, on: !clapped }) }, n ? `👏 ${n}` : '👏'), names));
    const cs = p.comments, shown = F.open[p.id] || cs.length <= 3 ? cs : cs.slice(-3);
    if (cs.length > shown.length) kids.push(h('button', { type: 'button', onclick: () => { F.open[p.id] = true; drawFeed(); } }, `Show all ${cs.length} comments`));
    if (shown.length) kids.push(h('ul', { class: 'comments' }, shown.map(c => h('li', {},
      h('span', {}, h('b', {}, c.profile), ` ${c.text} `, h('span', { class: 'hint' }, ago(c.created))),
      same(c.profile, me()) || own ? h('button', { type: 'button', class: 'mini danger', 'aria-label': `Delete ${c.profile}'s comment`, onclick: () => removeComment(c) }, '✕') : null))));
    const box = h('input', { type: 'text', maxLength: MAX_COMMENT, autocomplete: 'off', placeholder: 'Add a comment', 'aria-label': `Comment on ${p.profile}'s ${p.workout || 'session'}`,
      value: F.drafts[p.id] || '', oninput: ev => { F.drafts[p.id] = ev.target.value; },
      onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); sendComment(p); } } });
    kids.push(h('div', { class: 'say' }, box, h('button', { type: 'button', onclick: () => sendComment(p) }, 'Send')));
  }
  return h('article', { class: 'card post' }, kids);
}

export function drawFeed() {
  const all = feedPosts(), list = F.filter === 'me' ? all.filter(mineP) : all, wk = REMOTE && F.week;
  $('fintro').textContent = REMOTE
    ? 'Sessions shared by everyone in this log, newest first. Share yours after saving it on Train, or from any day in History.'
    : 'This log has no shared database, so only you see these posts, in this browser. Share a session after saving it on Train, or from any day in History.';
  $('fweek').textContent = !wk ? '' : wk.trained
    ? `This week, ${wk.trained} of the ${wk.people} people in this log ${wk.trained === 1 ? 'has' : 'have'} trained, with ${wk.sessions} session${wk.sessions === 1 ? '' : 's'} logged.`
    : 'This week, nobody in this log has logged a session yet.';
  $('ffilter').hidden = !REMOTE;
  $('ffilter').replaceChildren(...[['Everyone', 'all'], ['Me', 'me']].map(([text, v]) => h('button', {
    type: 'button', 'aria-pressed': String(F.filter === v), onclick: () => { F.filter = v; drawFeed(); },
  }, text)));
  say('fload', !REMOTE ? '' : F.busy ? (F.loaded ? 'Checking for new posts…' : 'Loading the Feed…')
    : F.err ? `Could not load the Feed: ${F.err}${F.loaded ? ' Showing the posts loaded earlier.' : ''} Your own posts and comments upload when the database can be reached.` : '',
  F.err && !F.busy ? 'err' : '');
  $('fposts').replaceChildren(...list.map(p => h('li', {}, postCard(p))));
  if (!list.length && !(REMOTE && (F.busy || !F.loaded))) {
    $('fposts').append(h('li', { class: 'hint' }, F.filter === 'me' ? 'You have not shared a session yet.'
      : REMOTE ? 'Nobody has shared a session yet. Save a workout on Train and share it to be the first.' : 'Nothing shared yet.'));
  }
  $('fmore').hidden = !(REMOTE && F.more && !F.busy);
}

/** Reads the newest posts from the database (older = the next page down). Runs when the Feed tab is opened. */
export async function loadFeed(older?) {
  if (!REMOTE || !session) return;
  if (F.busy) { F.again = F.again || !older; return; }
  F.busy = true;
  F.err = '';
  drawFeed();
  const who = session, upto = F.applied.length, last = F.posts[F.posts.length - 1];
  try {
    const res = await api({ action: 'feed', token: who.token, week: numYmd(monday(dayNum(today()))), before: older && last ? last.created : '' });
    if (session !== who) return;
    if (older) {
      F.posts = F.posts.concat(res.posts.filter(p => !F.posts.some(q => q.id === p.id)));
    } else {
      F.posts = res.posts;
      F.applied = F.applied.slice(upto); // the rest were accepted after this request was sent, so they may not be in it
      F.week = res.week;
    }
    F.more = res.more;
    F.loaded = true;
    markSeen();
  } catch (err) {
    if (session !== who) return;
    if (err.code === 'auth') { reSignIn(); return; }
    F.err = msgOf(err);
  } finally {
    if (session === who) {
      F.busy = false;
      if (!$('vFeed').hidden && !typingIn('vFeed')) drawFeed();
      if (F.again) { F.again = false; loadFeed(); }
    }
  }
}

/** A Feed change from a button on a post. Returns true when it was made. */
function feedAct(op) {
  try {
    act(op);
    say('fstatus', '');
    drawFeed();
    return true;
  } catch (err) {
    say('fstatus', `Not saved: ${msgOf(err)}`, 'err');
    return false;
  }
}
function sendComment(p) {
  const text = (F.drafts[p.id] || '').trim();
  if (!text) return;
  const draft = F.drafts[p.id];
  F.drafts[p.id] = '';
  if (!feedAct({ t: 'comment', id: newId(), post: p.id, text, at: new Date().toISOString() })) F.drafts[p.id] = draft;
}
async function removePost(p) {
  if (!await ask(`Delete your post for ${p.workout || 'this session'} on ${p.date}? Its reactions and comments go too. The workout itself stays in History.`, 'Delete post')) return;
  if (feedAct({ t: 'delPost', id: p.id })) say('fstatus', 'Post deleted.', 'ok');
}
async function removeComment(c) {
  if (!await ask(`Delete ${same(c.profile, me()) ? 'your' : `${c.profile}'s`} comment “${c.text.slice(0, 60)}${c.text.length > 60 ? '…' : ''}”?`, 'Delete')) return;
  feedAct({ t: 'delComment', id: c.id });
}

/** Writes or updates the post for one logged session (date + workout), with a live preview. */
export function shareSheet(date, workout) {
  const rows = dayRows(date, workout);
  if (!rows.length) return;
  const was = feedPosts().find(p => mineP(p) && !p.example && p.date === date && p.workout === workout);
  const stats = postStats(date, workout), hasNotes = rows.some(r => String(r[6] || '').trim());
  const d = { caption: was ? was.caption : '', rpe: was ? was.rpe : '', notes: !!(was && was.notes_on) };
  const preview = h('div'), left = h('p', { class: 'hint' }), word = h('p', { class: 'hint' }), msg = h('p', { class: 'status', role: 'status' });
  const effort = h('div', { class: 'seg rpe', role: 'group', 'aria-label': 'Effort, from 1 to 10' });
  const show = () => preview.replaceChildren(postCard({ id: '', profile: me(), date, workout, caption: d.caption.trim(), rpe: d.rpe, notes_on: d.notes, stats, reactions: [], comments: [] }, { preview: true }));
  const count = () => { left.textContent = `${MAX_CAPTION - d.caption.length} characters left.`; };
  const drawEffort = () => {
    effort.replaceChildren(...EFFORT.slice(1).map((_, i) => h('button', {
      type: 'button', 'aria-pressed': String(d.rpe === i + 1), 'aria-label': `${i + 1}, ${EFFORT[i + 1]}`,
      onclick: () => { d.rpe = d.rpe === i + 1 ? '' : i + 1; drawEffort(); show(); },
    }, String(i + 1))));
    word.textContent = d.rpe ? `${d.rpe}: ${EFFORT[d.rpe]}. Tap it again to clear.` : 'Optional. Rate the whole session: 1 is very easy, 10 is the hardest you could work.';
  };
  const cap = h('textarea', { rows: 3, maxLength: MAX_CAPTION, placeholder: 'Optional', oninput: ev => { d.caption = ev.target.value; count(); show(); } });
  cap.value = d.caption;
  const post = () => {
    try {
      act({ t: 'post', id: was ? was.id : newId(), date, workout, caption: d.caption.trim(), rpe: d.rpe, notes_on: d.notes, stats, at: new Date().toISOString() });
      closeSheet();
      $('tshare').hidden = true;
      F.filter = 'all';
      setView('Feed');
      say('fstatus', REMOTE ? `${was ? 'Updated' : 'Shared'}. Everyone in this log can see it.` : `${was ? 'Updated' : 'Shared'}.`, 'ok');
    } catch (err) {
      msg.textContent = `Not posted: ${msgOf(err)}`;
      msg.className = 'status err';
    }
  };
  count();
  drawEffort();
  show();
  openSheet(was ? 'Update your post' : 'Share this session', [
    preview,
    h('label', {}, 'Caption', cap), left,
    h('p', { class: 'lab' }, 'How hard was it?'), effort, word,
    hasNotes ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: d.notes, onchange: ev => { d.notes = ev.target.checked; show(); } }), 'Include my set notes') : null,
    h('p', { class: 'hint' }, REMOTE ? 'Everyone with a profile in this log can see this post, applaud it and comment. Body weight is never shared.'
      : 'There is no shared database here, so only you see this post, in this browser.'),
    was ? h('p', { class: 'hint' }, 'You already shared this session. Posting again updates that post and keeps its applause and comments.') : null,
    msg,
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: closeSheet }, 'Not now'),
      h('button', { type: 'button', class: 'btn', style: 'min-height:44px', onclick: post }, was ? 'Update post' : 'Post')),
  ].filter(Boolean));
}
