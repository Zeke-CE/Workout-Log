import { FORMULA_START, SHOW_MAX } from '../constants';
import { EQUIP, MUSCLES } from '../data/bank';
import { refresh } from '../db';
import { h } from '../lib/dom';
import { msgOf } from '../lib/util';
import { ALL, BY, act, groupFine, same } from '../ops';
import { closeSheet, openSheet } from '../sheet';
import { S } from '../state';
import { RD, XWALK, musclePick } from './map';

// ---------- Exercise picker (Build screen; Swap and Add on the Train screen) ----------

export const said = m => m.replace(/_/g, ' '); // RepDB muscle ids use underscores
export const chips = (e, words?) => { const [p, s] = e.fine || [e.primary, e.secondary]; return h('span', { class: 'chips' },
  p.map(m => h('span', {}, h('i', { class: 'dot' }), words ? `${said(m)} · primary` : said(m))),
  s.map(m => h('span', {}, h('i', { class: 'dot s' }), words ? `${said(m)} · secondary` : said(m)))); };
export const credit = () => h('a', { href: 'https://repdb.co', target: '_blank', rel: 'nofollow noopener' }, 'Exercise data by RepDB (repdb.co)');

export function picker(id, onPick, muscle?) {
  const q = h('input', { id: id + 'q', type: 'search', autocomplete: 'off', 'aria-label': 'Search exercises' });
  const m = h('select', { id: id + 'm', 'aria-label': 'Primary muscle' }), eq = h('select', { id: id + 'e', 'aria-label': 'Equipment' });
  const note = h('p', { class: 'hint' }), count = h('p', { class: 'hint' }), list = h('ul', { class: 'list' });
  let shape = null;
  const fill = (sel, first, values, text, keep) => {
    sel.replaceChildren(new Option(first, ''), ...values.map(x => new Option(text(x), x)));
    sel.value = keep;
    if (sel.selectedIndex < 0) sel.value = '';
  };
  const draw = () => {
    const fine = !!RD.idx;
    if (shape !== ALL) { // the list changed (RepDB loaded, or an exercise was added), so rebuild the filters
      fill(m, 'All muscles', fine ? Object.keys(XWALK).sort() : MUSCLES, said, shape ? m.value : muscle || '');
      fill(eq, 'All equipment', [...new Set(ALL.map(e => e.equipment))].sort(), x => x, eq.value);
      shape = ALL;
    }
    onMap.hidden = !fine; // the map's muscles are RepDB's
    note.replaceChildren(fine ? credit() : RD.err ? `The RepDB exercise list could not load (${RD.err}). Showing the older built-in list; reload the page to try again.`
      : 'Loading the RepDB exercise list. Showing the older built-in list until it arrives.');
    const typedName = q.value.trim().replace(/\s+/g, ' '), text = typedName.toLowerCase(), mm = m.value;
    const hits = ALL.filter(e => (!text || e.name.toLowerCase().includes(text)) && (!eq.value || e.equipment === eq.value) &&
      (!mm || (!fine ? e.primary.includes(mm) : e.fine ? e.fine[0].includes(mm) : e.primary.includes(XWALK[mm][1]))));
    q.placeholder = `Search ${ALL.length} exercises`;
    count.textContent = hits.length > SHOW_MAX
      ? `Showing ${SHOW_MAX} of ${hits.length}. Narrow the search to see the rest.`
      : `${hits.length} match(es). Tap to choose.`;
    list.replaceChildren(...hits.slice(0, SHOW_MAX).map(e => h('li', {},
      h('button', { type: 'button', class: 'pick', onclick: () => onPick(e) }, e.name, chips(e), h('span', { class: 'hint' }, e.custom ? `${e.equipment} · added` : e.equipment)))),
      h('li', {}, h('button', { type: 'button', class: 'pick', onclick: async () => {
        const made = await exerciseForm({ name: BY.has(text) ? '' : typedName });
        if (made) onPick(made);
      } }, text && !BY.has(text) ? `Add “${typedName}” as a new exercise` : 'Add an exercise that is not listed',
      h('span', { class: 'hint' }, 'You say which muscles it trains, and it joins the exercise database.'))));
  };
  const onMap = h('button', { type: 'button', onclick: async () => {
    const got = await musclePick(m.value);
    if (got) { m.value = got; draw(); }
  } }, 'Pick a muscle on the body map');
  [q, m, eq].forEach(x => x.addEventListener('input', draw));
  draw();
  return Object.assign(h('div', { class: 'stack' }, q, h('div', { class: 'row' }, m, eq), onMap, note, count, list), { redraw: draw });
}

/**
 * Adds or edits an exercise that is not in the built-in list. `lock` fixes the name (editing, or naming one that is
 * already in the history). Resolves with the saved exercise, or null if the sheet is closed.
 */
export function exerciseForm({ name = '', primary = [], secondary = [], fine, equipment = 'machine', mechanic = '', lock = false }: any) {
  return new Promise(done => {
    const tags = {}, NEXT = { '': 'p', p: 's', s: '' }, WORD = { '': 'not used', p: 'primary', s: 'secondary' };
    const [fp, fs] = fine || groupFine({ primary, secondary }), group = m => XWALK[m][1], groups = ms => [...new Set(ms.map(group))];
    const FINE = Object.keys(XWALK).sort((a, b) => MUSCLES.indexOf(group(a)) - MUSCLES.indexOf(group(b)) || a.localeCompare(b)); // kept beside its muscle group
    fp.forEach(m => { tags[m] = 'p'; });
    fs.forEach(m => { tags[m] = 's'; });
    const nameIn = h('input', { id: 'xname', type: 'text', autocomplete: 'off', maxLength: 80, value: name, readOnly: lock });
    const buttons = FINE.map(m => {
      const dot = h('i', { class: 'dot' });
      return { m, dot, b: h('button', { type: 'button', onclick: () => { tags[m] = NEXT[tags[m] || '']; paint(); } }, dot, said(m)) };
    });
    const paint = () => buttons.forEach(({ m, dot, b }) => {
      dot.hidden = !tags[m];
      dot.className = tags[m] === 's' ? 'dot s' : 'dot';
      b.setAttribute('aria-pressed', String(!!tags[m]));
      b.setAttribute('aria-label', `${said(m)}: ${WORD[tags[m] || '']}`);
    });
    const eq = h('select', { id: 'xequip' }, EQUIP.map(x => new Option(x, x)));
    const mech = h('select', { id: 'xmech' }, new Option('not sure', ''), new Option('compound (several joints)', 'compound'), new Option('isolation (one joint)', 'isolation'));
    const status = h('p', { class: 'status', role: 'status' });
    const stop = why => { status.textContent = why; status.className = 'status err'; };
    eq.value = equipment;
    mech.value = mechanic;
    paint();
    const save = () => {
      const title = nameIn.value.trim().replace(/\s+/g, ' '), had = S.exercises.find(e => same(e.name, title));
      const pri = FINE.filter(m => tags[m] === 'p'), sec = FINE.filter(m => tags[m] === 's'), main = groups(pri);
      if (!title) return stop('Enter the exercise name.');
      if (FORMULA_START.test(title)) return stop('The name can\'t start with = + - or @.');
      const known = BY.get(title.toLowerCase());
      if (known && !known.custom && (known.fine || !RD.idx)) return stop(`“${title}” is already in the exercise list. Search for it instead.`);
      if (had && !had.mine) return stop(`“${title}” was already added by someone else, so it can't be changed from this profile.`);
      if (!pri.length) return stop('Tap at least one muscle once to mark it primary.');
      try {
        act({ t: 'exercise', ex: { name: title, primary: main, secondary: groups(sec).filter(g => !main.includes(g)), equipment: eq.value, mechanic: mech.value, fine: [pri, sec] } });
      } catch (err) {
        return stop(`Not saved: ${msgOf(err)}`);
      }
      closeSheet();
      refresh();
      done(BY.get(title.toLowerCase()));
    };
    openSheet(lock && primary.length ? 'Edit exercise' : 'New exercise', [
      h('label', {}, 'Exercise name', nameIn),
      h('p', { class: 'hint' }, 'Muscles: tap once for primary (each set counts 1), twice for secondary (each set counts ½), a third time to clear.'),
      h('div', { class: 'mus', role: 'group', 'aria-label': 'Muscles' }, buttons.map(x => x.b)),
      h('div', { class: 'row' }, h('label', {}, 'Equipment', eq), h('label', {}, 'Mechanic', mech)),
      status,
      h('button', { type: 'button', class: 'btn', onclick: save }, 'Save to the exercise database'),
    ], () => done(null));
  });
}

/** Exercises that are in the history but not in the database, each with a button to add it. */
export function unknownBox(names) {
  return h('div', { class: 'card' },
    h('p', {}, 'These exercises are in your history but not in the exercise database, so the muscle charts leave them out. Add each one and say which muscles it trains:'),
    names.slice(0, 12).map(n => h('button', { type: 'button', onclick: () => exerciseForm({ name: n, lock: true }) }, `Add “${n}”`)),
    names.length > 12 && h('p', { class: 'hint' }, `…and ${names.length - 12} more after these.`));
}
