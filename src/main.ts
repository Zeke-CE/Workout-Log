// Entry point: styles, fonts, then the wiring that starts the app.
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './styles.css';
import { startSupabase } from './auth';
import { REMOTE } from './config';
import { BW_COLS, LIFT_COLS, RIR_COL, TECH_COLS } from './constants';
import { exportCsv, importCsv } from './csv';
import { enter, profileSheet, refresh, settleLegacy, submitGate, sync } from './db';
import { $, say } from './lib/dom';
import { msgOf } from './lib/util';
import { ALL } from './ops';
import { closeSheet, sheetCancel } from './sheet';
import { D, S, clearExamples, commit, draftKey, keepDraft, saveDraft, session, setD, setSession } from './state';
import { mountBuildPicker, resetBuild, saveBuilt } from './views/build';
import { justSaved, loadFeed, shareSheet } from './views/feed';
import { drawHistory, hist } from './views/history';
import { loadRepdb } from './views/map';
import { addPartner } from './views/partners';
import { exerciseForm } from './views/picker';
import { addToSession, cancelEdit, drawTrain, pickWorkout, saveSession } from './views/train';
import { drawTrends, getDash, plotBuilder, setDash, view } from './views/trends';
import { setView } from './views/nav';

// ---------- Wiring ----------


window.addEventListener('error', ev => say('warn', `App error: ${ev.message}`, 'err'));
window.addEventListener('unhandledrejection', ev => say('warn', `App error: ${msgOf(ev.reason)}`, 'err'));

['Trends', 'Train', 'Build', 'History', 'Feed', 'Partners'].forEach(v => $('tab' + v).addEventListener('click', () => setView(v)));
$('sheetX').addEventListener('click', () => { const cancel = sheetCancel; closeSheet(); if (cancel) cancel(); });
$('demoClear').addEventListener('click', () => {
  try {
    commit(clearExamples);
    refresh();
  } catch (err) {
    say('warn', `Could not clear the examples: ${msgOf(err)}`, 'err');
  }
});
$('who').addEventListener('click', profileSheet);
$('gform').addEventListener('submit', submitGate);
$('legacyYes').addEventListener('click', () => settleLegacy(true));
$('legacyNo').addEventListener('click', () => settleLegacy(false));
$('tworkout').addEventListener('change', pickWorkout);
$('tname').addEventListener('input', ev => { D.workout = ev.target.value; saveDraft(); });
$('tdate').addEventListener('change', ev => { D.date = ev.target.value; saveDraft(); drawTrain(); });
$('tbody').addEventListener('input', ev => { D.body = ev.target.value; saveDraft(); });
$('tadd').addEventListener('click', addToSession);
$('tsave').addEventListener('click', saveSession);
$('tcancel').addEventListener('click', cancelEdit);
$('tshare').addEventListener('click', () => justSaved && shareSheet(justSaved.date, justSaved.workout));
$('pform').addEventListener('submit', addPartner);
$('fmore').addEventListener('click', () => loadFeed(true));
$('bsave').addEventListener('click', saveBuilt);
$('bcancel').addEventListener('click', () => { say('bstatus', ''); resetBuild(); });
$('hpast').addEventListener('click', () => { setView('Train'); $('tdate').focus(); });
$('hmore').addEventListener('click', () => { hist.shown += 40; drawHistory(); });
$('hnew').addEventListener('click', () => exerciseForm({}));
$('expLifts').addEventListener('click', () => exportCsv('lifts.csv', LIFT_COLS.concat(TECH_COLS, RIR_COL), S.lifts.map(r => r.concat('', '', '', '', '').slice(0, 12))));
$('expBw').addEventListener('click', () => exportCsv('body_weight.csv', BW_COLS, S.bw));
$('expEx').addEventListener('click', () => exportCsv('exercises.csv', ['Exercise', 'Primary', 'Secondary', 'Equipment', 'Mechanic', 'Primary_muscles', 'Secondary_muscles'],
  ALL.filter(e => e.custom).map(e => [e.name, e.primary.join(', '), e.secondary.join(', '), e.equipment === 'none listed' ? '' : e.equipment, e.mechanic || '', e.fine[0].join(', '), e.fine[1].join(', ')])));
$('imp').addEventListener('change', async ev => {
  const notes = [];
  let failed = false;
  try {
    const files = await Promise.all([...ev.target.files].map(async f => ({ name: f.name, text: await f.text() })));
    // Exercises first and Workouts last, so muscle tags and set counts are in place when the later tabs need them.
    const rank = t => (/^﻿?"?exercise"?,"?primary/i.test(t) ? 0 : /^﻿?"?(date|\d{4}-\d\d-\d\d)/i.test(t) ? 1 : 2);
    files.sort((a, b) => rank(a.text) - rank(b.text));
    for (const f of files) {
      try {
        notes.push(`${f.name}: ${await importCsv(f.text)}`);
      } catch (err) {
        failed = true;
        notes.push(`${f.name}: import failed. ${msgOf(err)}`);
      }
    }
  } catch (err) {
    failed = true;
    notes.push(`Import failed: ${msgOf(err)}`);
  }
  say('dstatus', notes.join(' '), failed ? 'err' : 'ok');
  refresh();
  ev.target.value = '';
});
$('mapX').addEventListener('click', () => setDash(getDash().filter(x => x !== 'map')));
$('addPlot').addEventListener('click', () => plotBuilder(-1));
$('mapPrev').addEventListener('click', () => { view.back = Math.min(view.weeks - 1, view.back + 1); drawTrends(); });
$('mapNext').addEventListener('click', () => { view.back = Math.max(0, view.back - 1); drawTrends(); });
mountBuildPicker();
window.addEventListener('online', sync);
document.addEventListener('visibilitychange', () => { if (document.hidden) keepDraft(); else sync(); });
window.addEventListener('pagehide', keepDraft); // a phone may throw the page away while it is in the background
// Another tab of the app changed the workout in progress: take its copy, so typing here doesn't write an older one over it.
window.addEventListener('storage', ev => {
  if (!D || !ev.newValue || (REMOTE && !session) || ev.key !== draftKey()) return;
  try {
    const o = JSON.parse(ev.newValue);
    if (!o || !Array.isArray(o.items)) return;
    setD(o);
    refresh(); // leaves the Train tab alone while one of its fields has focus
  } catch (err) { /* unreadable: keep this tab's copy */ }
});
// Ask the browser not to clear this site's storage when space runs low (the draft and the offline copy live there).
navigator.storage?.persist?.().catch(() => {});

// The old GitHub Pages address still serves the app, so nothing queued offline there is lost; it points people to failmr.com.
$('moved').hidden = !location.hostname.endsWith('github.io');
// With a database, read the sign-in (and any link from an email in the address) before opening.
(async () => {
  if (REMOTE) setSession(await startSupabase());
  enter();
})();
loadRepdb();
