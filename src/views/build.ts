import { volume } from '../calc';
import { FORMULA_START, MAX_SETS, SESSION_REF } from '../constants';
import { $, h, say } from '../lib/dom';
import { count, fmt, msgOf, plan } from '../lib/util';
import { BY, act, same } from '../ops';
import { ask } from '../sheet';
import { S } from '../state';
import { RD } from './map';
import { chips, credit, picker, said } from './picker';
import { addTech, techRows } from './tech';
import { drawTrain } from './train';

// ---------- Build ----------

export const B = { editing: null, items: [] };

export function drawBuild() {
  $('bworkouts').replaceChildren(...S.workouts.map((w, i) => h('li', { class: 'card' },
    h('div', { class: 'between' },
      h('div', {}, h('h3', { style: 'text-transform:none' }, w.name),
        h('p', { class: 'hint' }, `${w.items.length} exercise(s) · ${w.items.reduce((n, x) => n + x.sets, 0)} sets` +
          (w.items.some(x => count(x.tech)) ? ` · ${w.items.reduce((n, x) => n + count(x.tech), 0)} technique` : ''))),
      h('div', { class: 'acts' },
        h('button', { type: 'button', 'aria-label': `Edit ${w.name}`, onclick: () => edit(i) }, 'Edit'),
        h('button', { type: 'button', class: 'danger', 'aria-label': `Delete ${w.name}`, onclick: () => removeWorkout(i) }, 'Delete'))))));
  if (!S.workouts.length) $('bworkouts').append(h('li', { class: 'hint' }, 'None yet. Build your first one below.'));
  $('btitle').textContent = B.editing == null ? 'New workout' : `Editing ${S.workouts[B.editing].name}`;
  $('bsave').textContent = B.editing == null ? 'Save workout' : 'Save changes';
  $('bcancel').hidden = B.editing == null;
  drawPicked();
}

export function drawPicked() {
  const redo = fn => () => { fn(); drawPicked(); };
  const mini = (text, label, disabled, fn) => h('button', { type: 'button', class: 'mini', 'aria-label': label, disabled, onclick: redo(fn) }, text);
  $('bpicked').replaceChildren(...B.items.map((it, i) => {
    const e = BY.get(it.ex.toLowerCase());
    return h('li', {}, h('strong', {}, `${i + 1}. ${it.ex}`), e && chips(e),
      h('div', { class: 'ctl' },
        h('div', { class: 'step' },
          mini('−', `One set fewer of ${it.ex}`, it.sets <= 1, () => it.sets--),
          h('output', {}, `${it.sets} set${it.sets > 1 ? 's' : ''}`),
          mini('+', `One more set of ${it.ex}`, it.sets >= MAX_SETS, () => it.sets++)),
        h('div', {},
          mini('↑', `Move ${it.ex} up`, i === 0, () => B.items.splice(i - 1, 2, it, B.items[i - 1])),
          mini('↓', `Move ${it.ex} down`, i === B.items.length - 1, () => B.items.splice(i, 2, B.items[i + 1], it)),
          mini('✕', `Remove ${it.ex}`, false, () => B.items.splice(i, 1)))),
      ...techRows(it.tech, 0, `the last set of ${it.ex}`, drawPicked),
      h('button', { type: 'button', disabled: it.tech.length >= 9, onclick: () => addTech(it.tech, `the last set of ${it.ex}`, drawPicked) }, 'Add a technique to the last set'));
  }));
  if (!B.items.length) $('bpicked').append(h('li', { class: 'hint', style: 'border:0;padding:0;background:none' }, 'Tap exercises below to add them.'));
  const fine = !!RD.idx, { tot, unknown } = volume(B.items, fine);
  const rows = Object.keys(tot).map(m => ({ m, ...tot[m] })).sort((a, b) => b.p + b.s - a.p - a.s || a.m.localeCompare(b.m));
  const max = Math.max(SESSION_REF, ...rows.map(r => r.p + r.s + r.t));
  $('bpreview').replaceChildren(
    h('p', { class: 'chips' }, h('span', {}, h('i', { class: 'dot' }), 'Primary · 1 per set'), h('span', {}, h('i', { class: 'dot s' }), 'Secondary · ½ per set'),
      rows.some(r => r.t) && h('span', {}, h('i', { class: 'dot t' }), 'Technique · shown after the +')),
    ...rows.map(r => h('div', { class: 'bar' }, h('span', {}, said(r.m)),
      h('span', { class: 'track', 'aria-hidden': 'true' },
        r.p > 0 && h('i', { style: `width:${r.p / max * 100}%` }), r.s > 0 && h('i', { class: 's', style: `width:${r.s / max * 100}%` }),
        r.t > 0 && h('i', { class: 't', style: `width:${r.t / max * 100}%` }),
        h('b', { style: `left:${SESSION_REF / max * 100}%` })),
      h('span', { class: 'val', title: `${fmt(r.p)} primary + ${fmt(r.s)} secondary` }, fmt(r.p + r.s) + (r.t ? ` + ${fmt(r.t)}` : '')))),
    h('p', { class: 'hint' }, rows.length ? `Line at ${SESSION_REF} sets per session is guidance, not a limit.` : 'Add exercises to see sets per muscle.'),
    fine ? h('p', { class: 'hint' }, credit()) : h('p', { class: 'status' + (RD.err ? ' err' : '') }, RD.err
      ? `Counted per muscle group because the RepDB muscle data could not load (${RD.err}). Reload the page to try again.`
      : 'Counted per muscle group until the RepDB muscle data loads.'),
    ...(unknown.length ? [h('p', { class: 'status err' }, fine
      ? `No RepDB exercise with this name, so not counted: ${unknown.join(', ')}`
      : `Not in the exercise list, so not counted: ${unknown.join(', ')}`)] : []));
}

export function edit(i) {
  B.editing = i;
  B.items = S.workouts[i].items.map(x => ({ ...x, tech: plan(x.tech) }));
  $('bname').value = S.workouts[i].name;
  say('bstatus', '');
  say('bnote', '');
  drawBuild();
  $('btitle').scrollIntoView({ block: 'start' });
}
export function resetBuild() {
  B.editing = null;
  B.items = [];
  $('bname').value = '';
  say('bnote', '');
  drawBuild();
}

async function removeWorkout(i) {
  const name = S.workouts[i].name;
  if (!await ask(`Delete the workout "${name}"? Sets you already logged with it are kept.`, 'Delete')) return;
  try {
    act({ t: 'workouts', workouts: S.workouts.filter((_, j) => j !== i) });
    resetBuild();
    drawTrain();
    say('bstatus', `Deleted "${name}".`, 'ok');
  } catch (err) {
    say('bstatus', `Not deleted: ${msgOf(err)}`, 'err');
  }
}

export function saveBuilt() {
  const title = $('bname').value.trim();
  if (!title) return say('bstatus', 'Enter a workout name.', 'err');
  if (FORMULA_START.test(title)) return say('bstatus', 'The workout name can\'t start with = + - or @.', 'err');
  if (!B.items.length) return say('bstatus', 'Add at least one exercise.', 'err');
  if (S.workouts.some((w, i) => i !== B.editing && w.name.toLowerCase() === title.toLowerCase())) {
    return say('bstatus', `A workout named "${title}" already exists. Nothing saved.`, 'err');
  }
  try {
    const w = { name: title, items: B.items.map(x => ({ ex: x.ex, sets: x.sets, tech: plan(x.tech) })) };
    act({ t: 'workouts', workouts: B.editing == null ? S.workouts.concat(w) : S.workouts.map((x, i) => (i === B.editing ? w : x)) });
    resetBuild();
    drawTrain();
    say('bstatus', `Saved "${title}" with ${w.items.length} exercise(s).`, 'ok');
  } catch (err) {
    say('bstatus', `Not saved: ${msgOf(err)}`, 'err');
  }
}

/** The Build tab's exercise picker. Made once at startup by mountBuildPicker(). */
export let buildPicker = null;
export function mountBuildPicker() {
  buildPicker = picker('b', e => {
    const dup = B.items.some(x => same(x.ex, e.name));
    B.items.push({ ex: e.name, sets: 3, tech: [] });
    drawPicked();
    say('bnote', dup ? `${e.name} was already in this workout, so it is in it twice now. Tap ✕ on one above if you meant to add it once.`
      : `Added ${e.name} (3 sets) as exercise ${B.items.length}. It is listed above under In this workout.`, dup ? 'err' : 'ok');
  });
  $('bpicker').append(buildPicker);
}
