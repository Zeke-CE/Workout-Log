import { $, h } from './lib/dom';

// ---------- Sheet: confirmations, swap picker, copy fallback ----------

export let sheetCancel = null;
export function openSheet(title, kids, onCancel?) {
  $('sheetTitle').textContent = title;
  $('sheetBody').replaceChildren(...kids);
  sheetCancel = onCancel || null;
  $('sheet').hidden = false;
}
export function closeSheet() {
  $('sheet').hidden = true;
  $('sheetBody').replaceChildren();
  sheetCancel = null;
}
/** In-page yes/no (the browser's confirm() is not shown inside every host). Resolves true or false. */
export function ask(question, yes) {
  return new Promise(res => openSheet('Please confirm', [
    h('p', {}, question),
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: () => { closeSheet(); res(false); } }, 'Cancel'),
      h('button', { type: 'button', class: 'btn', style: 'min-height:44px', onclick: () => { closeSheet(); res(true); } }, yes)),
  ], () => res(false)));
}
