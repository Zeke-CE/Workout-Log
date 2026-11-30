import { TECH } from '../constants';
import { h } from '../lib/dom';
import { closeSheet, openSheet } from '../sheet';

// ---------- Intensity-technique sub-sets (Train and Build) ----------

export function addTech(list, what, changed) {
  openSheet(`Add to ${what}`, Object.keys(TECH).map(t => h('button', { type: 'button', class: 'pick',
    onclick: () => { list.push({ t, kids: [] }); closeSheet(); changed(); } }, TECH[t][1], h('span', { class: 'hint' }, TECH[t][2]))));
}

/**
 * One row per sub-set, each followed by the sub-sets nested under it, a step further in. Sub-sets of the same row are
 * done one after another (chained). `fields` supplies a row's inputs on the Train tab; a saved workout has none.
 */
export function techRows(list, depth, what, changed, fields?) {
  return list.flatMap((n, k) => {
    const name = `${what} › ${TECH[n.t][1].toLowerCase()} ${k + 1}`, kids = n.kids || (n.kids = []);
    return [h('div', { class: 'sub', style: `margin-left:${depth * 12}px` },
      h('span', {}, `↳ ${TECH[n.t][0]}`), fields && fields(n, name),
      h('button', { type: 'button', class: 'mini', 'aria-label': `Add a technique under ${name}`, disabled: depth >= 2 || kids.length >= 9,
        onclick: () => addTech(kids, name, changed) }, '+'),
      h('button', { type: 'button', class: 'mini', 'aria-label': `Remove ${name}`, onclick: () => { list.splice(k, 1); changed(); } }, '✕')),
    ...techRows(kids, depth + 1, name, changed, fields)];
  });
}
