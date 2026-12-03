import { HANDLE, MAX } from '../../shared/constants.ts';
import { REMOTE } from '../config';
import { FORMULA_START } from '../constants';
import { refresh } from '../db';
import { $, h, say } from '../lib/dom';
import { count, msgOf, newId, plan } from '../lib/util';
import { act, same } from '../ops';
import { ask, closeSheet, openSheet } from '../sheet';
import { S, session } from '../state';

// ---------- Partners: training partners, and saved workouts sent between them ----------

const when = iso => { const d = new Date(iso); return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
const setsText = w => `${w.items.length} exercise${w.items.length === 1 ? '' : 's'} · ${w.items.reduce((n, x) => n + x.sets, 0)} sets`;
const copy = w => ({ name: w.name, items: w.items.map(x => ({ ex: x.ex, sets: x.sets, tech: plan(x.tech) })) });

/** Workouts waiting in the inbox plus partner requests to answer. */
export function drawPartnerBadge() {
  const n = REMOTE && session ? S.inbox.length + S.partners.filter(p => p.state === 'in').length : 0;
  $('partnerBadge').hidden = !n;
  $('partnerBadge').textContent = n > 9 ? '9+' : String(n);
  $('tabPartners').setAttribute('aria-label', n ? `Partners, ${n} waiting` : 'Partners');
}

export function drawPartners() {
  drawPartnerBadge();
  $('pform').hidden = !REMOTE;
  if (!REMOTE) {
    $('pintro').textContent = 'Training partners need an account. On failmr.com, partners add each other by profile name and send each other saved workouts.';
    ['pinbox', 'plist', 'psent'].forEach(id => $(id).replaceChildren());
    return;
  }
  if (!session) return;
  $('pintro').textContent = `Your profile name is ${session.profile}. Add a partner by their profile name; once they add you back, you can send each other saved workouts.`;
  const btn = (text, label, onclick, cls?) => h('button', { type: 'button', class: cls, 'aria-label': label, onclick }, text);
  const by = state => S.partners.filter(p => p.state === state);

  $('pinbox').replaceChildren(...(S.inbox.length ? [h('h2', {}, 'Inbox'), ...S.inbox.map(x => h('article', { class: 'card' },
    h('h3', { style: 'text-transform:none;overflow-wrap:anywhere' }, x.workout.name),
    h('p', { class: 'hint' }, `From ${x.from} · ${when(x.at)} · ${setsText(x.workout)}`),
    x.note && h('p', { class: 'caption' }, x.note),
    h('ol', { class: 'plan' }, x.workout.items.map(it => h('li', {}, `${it.ex} · ${it.sets} set${it.sets === 1 ? '' : 's'}` +
      (count(it.tech) ? ` + ${count(it.tech)} technique` : '')))),
    h('div', { class: 'row' },
      btn('Dismiss', `Dismiss ${x.workout.name} from ${x.from}`, () => dismiss(x)),
      btn('Add to my workouts', `Add ${x.workout.name} from ${x.from} to my workouts`, () => acceptSheet(x), 'btn'))))] : []));

  const li = (p, line, ...acts) => h('li', { class: 'card' }, h('div', { class: 'between' },
    h('div', {}, h('h3', { style: 'text-transform:none;overflow-wrap:anywhere' }, p.handle), line && h('p', { class: 'hint' }, line)),
    h('div', { class: 'acts' }, ...acts)));
  const rows = [
    ...by('in').map(p => li(p, 'Wants to be your training partner.',
      btn('Decline', `Decline ${p.handle}`, () => setPartner(p.handle, false, `Declined ${p.handle}.`)),
      btn('Accept', `Accept ${p.handle}`, () => setPartner(p.handle, true, `You and ${p.handle} are training partners now.`)))),
    ...by('both').map(p => li(p, '',
      btn('Send a workout', `Send a workout to ${p.handle}`, () => sendSheet(p.handle)),
      btn('Remove', `Remove ${p.handle}`, () => removePartner(p.handle), 'danger'))),
    ...by('out').map(p => li(p, 'Asked. They become your partner when they add you back.',
      btn('Cancel', `Cancel the request to ${p.handle}`, () => setPartner(p.handle, false, `Cancelled the request to ${p.handle}.`)))),
  ];
  $('plist').replaceChildren(...(rows.length ? rows : [h('li', { class: 'hint' }, 'No training partners yet.')]));

  $('psent').replaceChildren(...(S.sent.length ? [h('h2', {}, 'Sent, not yet opened'), h('ul', { class: 'list' }, S.sent.map(x =>
    li({ handle: x.workout.name }, `To ${x.to} · ${when(x.at)}`, btn('Withdraw', `Withdraw ${x.workout.name} sent to ${x.to}`, () => withdraw(x)))))] : []));
}

function run(fn, done) {
  try {
    fn();
    refresh();
    say('pstatus', done, 'ok');
  } catch (err) {
    say('pstatus', `Not done: ${msgOf(err)}`, 'err');
  }
}

const setPartner = (handle, on, done) => run(() => act({ t: 'partner', handle, on }), done);

export function addPartner(ev) {
  ev.preventDefault();
  const handle = $('phandle').value.trim().replace(/\s+/g, ' ');
  if (!HANDLE.test(handle)) return say('pstatus', 'Enter a profile name: 1 to 24 letters, numbers, spaces, _ or -.', 'err');
  if (same(handle, session.profile)) return say('pstatus', 'That is your own profile name.', 'err');
  const was = S.partners.find(p => same(p.handle, handle));
  if (was && was.state !== 'in') return say('pstatus', was.state === 'both' ? `${was.handle} is already your training partner.` : `You already asked ${was.handle}.`, 'err');
  if (S.partners.length >= MAX.partners) return say('pstatus', `You can have up to ${MAX.partners} training partners and requests.`, 'err');
  $('phandle').value = '';
  run(() => act({ t: 'partner', handle: was ? was.handle : handle, on: true }), was
    ? `You and ${was.handle} are training partners now.`
    : `Asked ${handle}. They become your partner when they add you back. If no one has that profile name, you will see a message.`);
}

async function removePartner(handle) {
  if (!await ask(`Remove ${handle} as a training partner? Workouts you have sent each other that are still waiting are removed too.`, 'Remove')) return;
  setPartner(handle, false, `Removed ${handle}.`);
}

async function dismiss(x) {
  if (!await ask(`Dismiss "${x.workout.name}" from ${x.from}? It will not be added to your workouts.`, 'Dismiss')) return;
  run(() => act({ t: 'unshare', id: x.id }), `Dismissed "${x.workout.name}".`);
}

async function withdraw(x) {
  if (!await ask(`Withdraw "${x.workout.name}" from ${x.to}'s inbox?`, 'Withdraw')) return;
  run(() => act({ t: 'unshare', id: x.id }), `Withdrew "${x.workout.name}".`);
}

/** Copies a received workout into your saved workouts, under a name you choose (it must not match one you have). */
function acceptSheet(x) {
  const taken = n => S.workouts.some(w => same(w.name, n));
  const name = taken(x.workout.name) ? `${x.workout.name} (${x.from})`.slice(0, MAX.name) : x.workout.name;
  const box = h('input', { type: 'text', autocomplete: 'off', maxLength: MAX.name, value: name, 'aria-label': 'Workout name' });
  const status = h('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const no = msg => { status.textContent = msg; status.className = 'status err'; };
  openSheet(`Add ${x.workout.name}`, [
    h('p', { class: 'hint' }, `From ${x.from}. It becomes one of your saved workouts, which you can change on the Build tab.`),
    h('label', {}, 'Save as ', box),
    status,
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: closeSheet }, 'Cancel'),
      h('button', { type: 'button', class: 'btn', style: 'min-height:44px', onclick: () => {
        const n = box.value.trim();
        if (!n) return no('Enter a workout name.');
        if (FORMULA_START.test(n)) return no('The workout name can\'t start with = + - or @.');
        if (taken(n)) return no(`You already have a workout named "${n}". Pick another name.`);
        if (S.workouts.length >= MAX.workouts) return no(`You have ${MAX.workouts} saved workouts, the most there can be. Delete one on the Build tab first.`);
        closeSheet();
        run(() => act({ t: 'workouts', workouts: S.workouts.concat({ ...copy(x.workout), name: n }) }, { t: 'unshare', id: x.id }),
          `Added "${n}" to your workouts. Pick it on the Train tab.`);
      } }, 'Add to my workouts')),
  ]);
  box.focus();
}

/** Picks one of your saved workouts to send, with an optional note. */
function sendSheet(handle) {
  if (!S.workouts.length) return say('pstatus', 'You have no saved workouts to send yet. Make one on the Build tab.', 'err');
  if (S.sent.filter(x => same(x.to, handle)).length >= MAX.pending) {
    return say('pstatus', `${handle} already has ${MAX.pending} workouts from you waiting. Withdraw one first.`, 'err');
  }
  const pick = h('select', { 'aria-label': 'Workout to send' }, S.workouts.map(w => new Option(w.name, w.name)));
  const note = h('textarea', { rows: 3, maxLength: MAX.caption, placeholder: 'Note (optional)', 'aria-label': 'Note' });
  openSheet(`Send a workout to ${handle}`, [
    h('p', { class: 'hint' }, 'They see it in their inbox and can add a copy to their own workouts. Your workout stays as it is.'),
    h('label', {}, 'Workout ', pick),
    note,
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: closeSheet }, 'Cancel'),
      h('button', { type: 'button', class: 'btn', style: 'min-height:44px', onclick: () => {
        const w = S.workouts.find(x => x.name === pick.value);
        closeSheet();
        run(() => act({ t: 'share', id: newId(), to: handle, workout: copy(w), note: note.value.trim(), at: new Date().toISOString() }),
          `Sent "${w.name}" to ${handle}.`);
      } }, 'Send')),
  ]);
}
