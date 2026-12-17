import { REMOTE } from './config';
import { DKEY, KEY, KEY6 } from './constants';
import { $, say } from './lib/dom';
import { msgOf, today, used } from './lib/util';
import { addExamples, reindex, seed } from './ops';
import type { Partner, Shared } from '../shared/types.ts';

// ---------- Storage ----------

/** This device's copy of the data. synced = when the database last confirmed it. */
export type Store = { lifts: any[]; bw: any[]; workouts: any[]; exercises: any[]; posts: any[]; partners: Partner[]; inbox: Shared[]; sent: Shared[]; outbox: any[]; demo: boolean; synced?: number };
// posts: Feed posts, kept here only without a database. partners, inbox (workouts sent to you), sent: only with a database.
export const blank = (): Store => ({ lifts: [], bw: [], workouts: [], exercises: [], posts: [], partners: [], inbox: [], sent: [], outbox: [], demo: false });
export let S = blank();     // lifts rows follow LIFT_COLS, bw rows follow BW_COLS; exercises = the added ones; outbox = changes the database has not confirmed
export let D = null;        // the workout being logged (or, with D.edit, a logged session being changed), kept across reloads
let canStore = true; // false = never write (storage blocked, or saved data unreadable and left untouched)
export let session = null;  // { profile, uid } once signed in to the database
// ES modules can't assign another module's variables, so the modules that replace these use the setters.
export const setS = v => { S = v; };
export const setD = v => { D = v; };
export const setSession = v => { session = v; };

export const dataKey = () => (REMOTE ? `${KEY6}.data.${session.profile.toLowerCase()}` : KEY);
export const draftKey = () => (REMOTE ? `${KEY6}.draft.${session.profile.toLowerCase()}` : DKEY);

export function load() {
  S = blank();
  canStore = true;
  let text, draft;
  try {
    text = localStorage.getItem(dataKey());
    draft = localStorage.getItem(draftKey());
  } catch (err) {
    canStore = false;
    say('warn', REMOTE
      ? `This browser is blocking storage (${msgOf(err)}). Saving to the database still works, but this device keeps no copy for when you are offline.`
      : `This browser is blocking storage (${msgOf(err)}). You can look around, but nothing will be saved.`, 'err');
  }
  if (text == null) {
    if (!REMOTE) seed();
  } else {
    try {
      const o = JSON.parse(text);
      if (!o || ![o.lifts, o.bw, o.workouts].every(Array.isArray)) throw new Error('unexpected shape');
      S = { ...blank(), ...o };
      if (S.demo) addExamples();
    } catch (err) {
      canStore = false;
      say('warn', REMOTE
        ? `This device's copy of your data could not be read (${msgOf(err)}). It has been left untouched. Saving to the database still works, but this device keeps no offline copy until that is fixed.`
        : `Your saved data could not be read (${msgOf(err)}). It has been left untouched, and nothing new will be saved until that is fixed.`, 'err');
    }
  }
  D = newDraft();
  if (draft) {
    try {
      const o = JSON.parse(draft);
      if (!o || !Array.isArray(o.items)) throw new Error('unexpected shape');
      // Kept even with nothing typed yet (a workout picked is worth keeping); an untouched one moves to today.
      D = typed(o) || o.edit ? o : { ...o, date: today() };
    } catch (err) {
      say('warn', `Your in-progress workout could not be restored (${msgOf(err)}).`, 'err');
    }
  }
  reindex();
}

/** Example lifts and body weights are regenerated on load and never written to storage. */
export function persist() {
  if (!canStore) {
    if (REMOTE) return; // the database is the real store; this device just keeps no offline copy
    throw new Error('Storage is unavailable, so this was not saved.');
  }
  localStorage.setItem(dataKey(), JSON.stringify(S.demo ? { ...S, lifts: [], bw: [] } : S));
}

/** Applies a change and stores it; if storing fails the change is undone and the error is thrown. */
export function commit(change) {
  const before = JSON.stringify(S);
  try {
    change();
    persist();
  } catch (err) {
    S = JSON.parse(before);
    reindex();
    throw err;
  }
}

export function clearExamples() {
  if (!S.demo) return;
  S.demo = false;
  S.lifts = [];
  S.bw = [];
}

export const newDraft = () => ({ date: today(), workout: '', oneOff: false, body: '', items: [] });
export const typed = d => !!d.body || d.items.some(it => it.notes || it.sets.some(s => s.n || s.rir || used(s)));
export function saveDraft() {
  $('tshare').hidden = true; // the offer to share is for the session just saved, until the next one is started
  keepDraft();
}
/** Writes the draft to this device. Also called when the page is hidden, so a phone closing the tab loses nothing. */
export function keepDraft() {
  if (!D || !canStore || (REMOTE && !session)) return;
  try {
    localStorage.setItem(draftKey(), JSON.stringify(D));
  } catch (err) {
    say('tstatus', `Your in-progress entries could not be kept (${msgOf(err)}). Save the workout before leaving this screen.`, 'err');
  }
}
