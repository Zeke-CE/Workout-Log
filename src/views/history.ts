import { REMOTE } from '../config';
import { rirText } from '../constants';
import { refresh } from '../db';
import { $, h, say } from '../lib/dom';
import { dayNum, msgOf } from '../lib/util';
import { ALL, BY, act } from '../ops';
import { ask } from '../sheet';
import { D, S, saveDraft, setD, typed } from '../state';
import { draftFromRows } from '../draft';
import { shareSheet } from './feed';
import { setView } from './nav';
import { drawTrain } from './train';
import { chips, exerciseForm, unknownBox } from './picker';

// ---------- History ----------

export const hist = { shown: 20 };
export const longDate = s => new Date(dayNum(s) * 864e5).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function drawHistory() {
  $('hwhere').textContent = REMOTE
    ? 'Your data lives in the shared database (a Google Sheet). This device keeps a copy so the app still opens offline; exports are for your own analysis.'
    : 'Everything is stored in this browser on this phone only. Export now and then so you have a copy.';
  const days = new Map(), day = d => days.get(d) || days.set(d, { sets: [], body: [] }).get(d);
  if (!S.demo) {
    S.lifts.forEach(r => day(r[0]).sets.push(r));
    S.bw.forEach(r => day(r[0]).body.push(r[1]));
  }
  const dates = [...days.keys()].sort().reverse();
  $('hdays').replaceChildren(...dates.slice(0, hist.shown).map(d => dayCard(d, days.get(d))));
  if (!dates.length) $('hdays').append(h('li', { class: 'hint' }, S.demo ? 'Only example data so far. Your own days will be listed here.' : 'Nothing logged yet.'));
  $('hmore').hidden = dates.length <= hist.shown;
  $('hmore').textContent = `Show older days (${dates.length - hist.shown} more)`;
  const unknown = S.demo ? [] : [...new Set(S.lifts.map(r => r[2].trim()).filter(n => !BY.has(n.toLowerCase())))].sort();
  $('hunknown').replaceChildren(...(unknown.length ? [unknownBox(unknown)] : []));
  const added = ALL.filter(e => e.custom);
  $('hcustom').replaceChildren(...added.map(e => h('li', { class: 'card' },
    h('div', { class: 'between' },
      h('div', {}, h('h3', { style: 'text-transform:none' }, e.name),
        h('p', { class: 'hint' }, [e.equipment, e.mechanic, !e.mine && 'added by someone else'].filter(Boolean).join(' · '))),
      e.mine && h('div', { class: 'acts' },
        h('button', { type: 'button', 'aria-label': `Edit ${e.name}`, onclick: () => exerciseForm({ ...e, lock: true }) }, 'Edit'),
        h('button', { type: 'button', class: 'danger', 'aria-label': `Delete ${e.name}`, onclick: () => removeExercise(e.name) }, 'Delete'))),
    chips(e))));
  if (!added.length) $('hcustom').append(h('li', { class: 'hint' }, 'None yet. Anything added here shows up in every exercise search and in the muscle charts.'));
}

/** One line per exercise: its sets as weight × reps, sub-sets nested with ↳. Notes only when `notes` is true. */
export function setList(rows, notes) {
  const byEx = new Map();
  // A set's note is shown once; a sub-set row repeats its set's note, and older rows repeat one note on every set.
  const shown = new Map();
  const note = r => { const n = notes ? String(r[6] || '').trim() : '', dup = shown.get(r[2]) === n; shown.set(r[2], n); return n && !dup ? ` (${n})` : ''; };
  const rir = r => (r[11] ? ` @ ${r[11] === 'F' ? 'failure' : `${rirText(r[11])} RIR`}` : '');
  rows.forEach(r => (byEx.get(r[2]) || byEx.set(r[2], []).get(r[2])).push(!r[8] ? `${r[5]} × ${r[4]}${rir(r)}${note(r)}`
    : `${'↳'.repeat(r[7].split('.').length)} ${r[8]} ${r[5]} × ${r[4]}${r[10] ? ` at ${r[10] * 100}% range` : ''}${r[9] === '' ? '' : ` after ${r[9]} s`}`));
  return h('ul', {}, [...byEx].map(([ex, sets]) => h('li', {}, `${ex}: ${sets.join(', ')}`)));
}

function dayCard(date, d) {
  const names = [...new Set(d.sets.map(r => r[1]).filter(Boolean))], sessions = [...new Set(d.sets.map(r => r[1]))];
  const main = d.sets.filter(r => !r[8]).length, tech = d.sets.length - main;
  const facts = [names.join(', '), main && `${main} set${main > 1 ? 's' : ''}`, tech && `${tech} technique`, d.body.length && `body weight ${d.body.join(', ')}`];
  const share = w => h('button', { type: 'button', 'aria-label': `Share ${w || 'this session'} from ${date} on the Feed`, onclick: () => shareSheet(date, w) },
    sessions.length > 1 ? `Share ${w || 'session'}` : 'Share');
  const edit = w => h('button', { type: 'button', 'aria-label': `Edit ${w || 'this session'} from ${date}`, onclick: () => editSession(date, w) },
    sessions.length > 1 ? `Edit ${w || 'session'}` : 'Edit');
  return h('li', { class: 'card' },
    h('div', { class: 'between' },
      h('div', {}, h('h3', { style: 'text-transform:none' }, longDate(date)), h('p', { class: 'hint' }, facts.filter(Boolean).join(' · '))),
      h('div', { class: 'acts' },
        sessions.length === 1 && edit(sessions[0]),
        sessions.length === 1 && share(sessions[0]),
        h('button', { type: 'button', class: 'danger', 'aria-label': `Delete ${date}`, onclick: () => removeDay(date) }, 'Delete'))),
    sessions.length > 1 && h('div', { class: 'wrap' }, sessions.flatMap(w => [edit(w), share(w)])),
    d.sets.length > 0 && h('details', {}, h('summary', {}, 'Sets (weight × reps, notes)'), setList(d.sets, true)));
}

/** Opens a logged session on the Train tab to change it. Saving there replaces its sets. */
async function editSession(date, workout) {
  const same = D.edit && D.edit.date === date && D.edit.workout === workout;
  if (!same && typed(D) && !await ask(D.edit
    ? `You are already editing ${D.edit.workout || 'a session'} from ${longDate(D.edit.date)}. Throw those changes away and edit this one instead?`
    : 'You have a workout in progress on the Train tab that is not saved. Throw it away and edit this session instead?', 'Throw away and edit')) return;
  if (!same) {
    setD(draftFromRows(date, workout, S.lifts));
    saveDraft();
  }
  say('tstatus', '');
  setView('Train');
  drawTrain();
}

async function removeDay(date) {
  if (!await ask(`Delete everything logged on ${date}: its sets, its body weight and any Feed post that shares it? This can't be undone.`, 'Delete')) return;
  try {
    act({ t: 'delDay', date });
    refresh();
    say('hstatus', `Deleted ${date}.`, 'ok');
  } catch (err) {
    say('hstatus', `Not deleted: ${msgOf(err)}`, 'err');
  }
}

async function removeExercise(name) {
  if (!await ask(`Remove “${name}” from the exercise database? Sets logged with it are kept, but the muscle charts stop counting them.`, 'Remove')) return;
  try {
    act({ t: 'delExercise', name });
    refresh();
    say('hstatus', `Removed “${name}”.`, 'ok');
  } catch (err) {
    say('hstatus', `Not removed: ${msgOf(err)}`, 'err');
  }
}
