import { freshGap, stats } from '../calc';
import { FORMULA_START, MAX_SETS, ONE_OFF, RIRS, ROMS, rirText } from '../constants';
import { refresh } from '../db';
import { $, h, say } from '../lib/dom';
import { dayNum, isDate, msgOf, plan, shortDate, toNum, today, used } from '../lib/util';
import { draftRows } from '../draft';
import { BY, act } from '../ops';
import { ask, closeSheet, openSheet } from '../sheet';
import { D, S, newDraft, saveDraft, setD } from '../state';
import { setJustSaved } from './feed';
import { hist, longDate } from './history';
import { setView } from './nav';
import { chips, exerciseForm, picker } from './picker';
import { addTech, techRows } from './tech';

// ---------- Train ----------

export function drawTrain() {
  const names = S.workouts.map(w => w.name);
  if (D.workout && !D.oneOff && !names.includes(D.workout)) names.push(D.workout); // edited or deleted since this workout was started
  $('tworkout').replaceChildren(new Option(names.length ? 'Pick a workout' : 'No workouts yet: make one on the Build tab, or log a one-off', ''),
    ...names.map(n => new Option(n, n)), new Option('One-off session (no saved workout)', ONE_OFF));
  $('tworkout').value = D.oneOff ? ONE_OFF : D.workout;
  $('tnameWrap').hidden = !D.oneOff;
  $('tname').value = D.oneOff ? D.workout : '';
  $('tdate').value = D.date;
  $('tbody').value = D.body;
  // Editing a logged session: its date and workout stay put, and body weight belongs to the day, not the session.
  const edit = D.edit;
  $('tedit').hidden = !edit;
  if (edit) $('teditText').textContent = `Editing ${longDate(edit.date)} · ${edit.workout || 'session'}. Saving replaces this session's sets; nothing new is logged.`;
  $('tdate').disabled = $('tworkout').disabled = $('tname').disabled = !!edit;
  $('tbodyWrap').hidden = !!edit;
  $('tsave').textContent = edit ? 'Save changes' : 'Save workout';
  $('tpast').textContent = !edit && isDate(D.date) && D.date < today() ? `Logging a past day: ${longDate(D.date)}.` : '';
  const st = stats(edit ? edit.date : undefined);
  $('tex').replaceChildren(...D.items.map((it, i) => exerciseCard(it, i, st(it.ex))));
  $('tadd').hidden = !D.oneOff && !D.workout;
  $('tsave').hidden = !D.items.length && !edit;
}

/** Leaves edit mode without changing the logged session. */
export async function cancelEdit() {
  if (!D.edit) return;
  if (!await ask('Stop editing? Changes you made here are thrown away; the logged session stays as it was.', 'Stop editing')) return;
  setD(newDraft());
  saveDraft();
  say('tstatus', '');
  drawTrain();
}

function exerciseCard(it, i, hist) {
  const e = BY.get(it.ex.toLowerCase());
  const again = fn => () => { fn(); saveDraft(); drawTrain(); };
  const grid = h('div', { class: 'sets' }, h('span', {}), h('span', {}, 'Weight'), h('span', {}, 'Reps'), h('span', {}, 'RIR'), h('span', {}, 'Note'), h('span', {}));
  const fields = (n, name) => {
    const box = (key, hint, mode) => h('input', { type: 'text', inputMode: mode, autocomplete: 'off', value: n[key] || '', placeholder: hint,
      'aria-label': `${name} ${hint}`, oninput: ev => { n[key] = ev.target.value; saveDraft(); } });
    return [n.t === 'myo' && box('rest', 'sec', 'numeric'), (n.t === 'myo' || n.t === 'drop') && box('w', 'lb', 'decimal'), box('r', 'reps', 'numeric'),
      n.t === 'partial' && h('select', { 'aria-label': `${name} range of motion`, onchange: ev => { n.rom = Number(ev.target.value); saveDraft(); } },
        ROMS.map(([text, v]) => new Option(text, v, false, v === (n.rom || 0.5))))];
  };
  it.sets.forEach((s, j) => {
    const prev = hist && hist.last.sets[j], kids = s.kids || (s.kids = []), what = `${it.ex} set ${j + 1}`;
    const rirBox = h('button', { type: 'button', id: `t${i}q${j}`, class: 'rirbox', onclick: () => rirSheet(s, what, prev ? prev.rir : '', () => compare(it, j, hist)) });
    const paint = () => {
      const cmp = compare(it, j, hist), was = prev ? prev.rir : '', shown = s.rir || was;
      rirBox.className = s.rir || !was ? 'rirbox' : 'rirbox was';
      rirBox.replaceChildren(h('span', {}, rirText(shown)), ...(cmp ? [h('small', {}, gapLine(cmp))] : []));
      rirBox.setAttribute('aria-label', `${what} reps in reserve: ${s.rir ? rirText(s.rir) : was ? `none yet; last time ${rirText(was)}` : 'none'}` +
        (cmp ? `. ${gapLine(cmp, true)}` : ''));
    };
    paint();
    const cell = (key, label, mode) => h('input', {
      id: `t${i}${key}${j}`, type: 'text', inputMode: mode, autocomplete: 'off', value: s[key],
      placeholder: prev ? String(key === 'w' ? prev.weight : prev.reps) : '', 'aria-label': `${it.ex} set ${j + 1} ${label}`,
      oninput: ev => { s[key] = ev.target.value; saveDraft(); paint(); if (j === 0) grid.dispatchEvent(new Event('first')); },
    });
    grid.addEventListener('first', () => { if (j) paint(); }); // today's first set is the fresh max the later sets compare with
    const was = prev ? prev.notes : '';
    grid.append(h('span', {}, String(j + 1)), cell('w', 'weight', 'decimal'), cell('r', 'reps', 'numeric'), rirBox,
      h('button', { type: 'button', id: `t${i}n${j}`, class: s.n ? 'notebox' : 'notebox was', onclick: () => noteSheet(s, what, was),
        'aria-label': `${what} note: ${s.n || (was ? `none yet; last time "${was}"` : 'none')}` }, s.n || was || ''),
      h('button', { type: 'button', class: 'mini', 'aria-label': `Add a technique to ${what}`, disabled: kids.length >= 9,
        onclick: () => addTech(kids, what, again(() => {})) }, '+'),
      ...techRows(kids, 1, what, again(() => {}), fields));
  });
  return h('article', { class: 'card' },
    h('div', { class: 'between' }, h('h3', { style: 'text-transform:none' }, it.ex),
      h('div', { class: 'acts' },
        h('button', { type: 'button', class: 'mini', 'aria-label': `Move ${it.ex} up`, disabled: i === 0, onclick: again(() => D.items.splice(i - 1, 2, it, D.items[i - 1])) }, '↑'),
        h('button', { type: 'button', class: 'mini', 'aria-label': `Move ${it.ex} down`, disabled: i === D.items.length - 1, onclick: again(() => D.items.splice(i, 2, D.items[i + 1], it)) }, '↓'),
        h('button', { type: 'button', 'aria-label': `Swap ${it.ex} for another exercise`, onclick: () => swap(it, e) }, 'Swap'),
        h('button', { type: 'button', class: 'mini', 'aria-label': `Remove ${it.ex} from this session`, onclick: () => dropItem(it) }, '✕'))),
    e ? chips(e, true) : h('button', { type: 'button', onclick: () => exerciseForm({ name: it.ex, lock: true }) }, 'Not in the exercise database yet: add its muscles'),
    hist
      ? h('p', { class: 'target' }, `Best ${hist.pr.weight} × ${hist.pr.reps} (${hist.pr.date}) · Target `, h('b', {}, `${hist.pr.weight} × ${hist.pr.reps + 1}`))
      : h('p', { class: 'hint' }, 'No history yet. Your first session sets the target.'),
    hist && h('p', { class: 'hint' }, `Grey = what you did last session (${hist.last.date}). Tap RIR or a note to set or change it.`),
    grid,
    h('div', { class: 'step' },
      h('button', { type: 'button', 'aria-label': `One set fewer of ${it.ex}`, disabled: it.sets.length <= 1, onclick: again(() => it.sets.pop()) }, '−'),
      h('output', {}, `${it.sets.length} set${it.sets.length > 1 ? 's' : ''}`),
      h('button', { type: 'button', 'aria-label': `One more set of ${it.ex}`, disabled: it.sets.length >= MAX_SETS, onclick: again(() => it.sets.push({ w: '', r: '', kids: [] })) }, '+'),
      h('span', { class: 'hint' }, 'today only')));
}

/** freshGap for set j of a Train card, from what is typed now. Today's first set counts as a fresh set for the later ones. */
function compare(it, j, hist) {
  const s = it.sets[j], first = it.sets[0], fresh = hist ? hist.fresh.slice() : [];
  const fw = toNum(first.w), fr = toNum(first.r);
  if (j > 0 && typeof fw === 'number' && Number.isInteger(fr) && fr > 0) fresh.push({ weight: fw, reps: fr, date: D.date, today: true });
  const reps = toNum(s.r);
  return Number.isInteger(reps) ? freshGap(fresh, toNum(s.w), reps, it.ex) : null;
}

/** The RIR box's second line ("3 from max"), or with `long` a sentence for screen readers. ≈ = estimated with Epley. */
function gapLine(c, long?) {
  const about = c.est ? '≈' : '';
  if (long) {
    const how = c.est ? 'an estimated ' : '';
    return c.gap > 0 ? `${c.gap} reps from ${how}fresh max of ${c.max}` : c.gap === 0 ? `matched ${how}fresh max of ${c.max}` : `${-c.gap} past ${how}fresh max of ${c.max}`;
  }
  return c.gap > 0 ? `${about}${c.gap} from max` : c.gap === 0 ? `${about}at max` : `${about}${-c.gap} past max`;
}

const dayText = f => (f.today ? 'today' : shortDate(dayNum(f.date)));

/** The "how far from your fresh max" paragraph in the RIR sheet. */
function gapPara(c, w, reps) {
  if (!c) {
    return h('p', { class: 'hint' }, typeof w === 'number' && Number.isInteger(reps)
      ? 'No first set of this exercise to compare with yet. Once you log one, this shows how far each set is from your fresh max at its weight.'
      : 'Enter this set\'s weight and reps to see how far it was from your best fresh set at that weight.');
  }
  const f = c.ref, said = c.gap > 0 ? ['This set was ', h('b', {}, `${c.gap} RIR`), ' from your']
    : c.gap === 0 ? ['This set ', h('b', {}, 'matched'), ' your'] : ['This set ', h('b', {}, `beat (by ${-c.gap})`), ' your'];
  return h('p', {}, ...said, c.est
    ? ` estimated fresh max at ${w} lb. You have no first set at ${w} lb, so it is worked out from your best first set, ${f.weight} × ${f.reps} (${dayText(f)}): ` +
      `a one-rep max of about ${Math.round(c.est.orm)} lb (Epley), which predicts ${c.max} rep${c.max === 1 ? '' : 's'} at ${w} lb. You did ${reps}.`
    : ` fresh max at ${w} lb: ${f.reps} rep${f.reps === 1 ? '' : 's'} as a first set (${dayText(f)}). You did ${reps}.`);
}

/**
 * The RIR picker: tap one rating, or two for a range. Last session's rating and the fresh-max comparison sit above it.
 * `sel` carries an unsaved choice back from the explainer.
 */
function rirSheet(s, what, was, cmpFn, sel?) {
  let pick = sel || (s.rir ? s.rir.split('-') : []);
  const grid = h('div', { class: 'rirpick', role: 'group', 'aria-label': 'Reps in reserve' });
  const readout = h('p', { class: 'hint', 'aria-live': 'polite' });
  const draw = () => {
    const [a, b] = pick.map(v => RIRS.indexOf(v));
    grid.replaceChildren(...RIRS.map((v, k) => h('button', { type: 'button', 'aria-pressed': String(pick.includes(v)),
      class: b !== undefined && k > a && k < b ? 'in' : '', 'aria-label': v === 'F' ? 'Failure' : `${v} in reserve`,
      onclick: () => {
        if (pick.length === 1 && pick[0] === v) pick = [];
        else if (pick.length === 1) pick = [pick[0], v].sort((x, y) => RIRS.indexOf(x) - RIRS.indexOf(y));
        else pick = [v];
        draw();
      } }, v === 'F' ? 'Fail' : v)));
    readout.textContent = pick.length === 2 ? `Range: ${rirText(pick.join('-'))} RIR. Tap any rating to start over.`
      : pick.length ? `${pick[0] === 'F' ? 'Failure' : `${pick[0]} RIR`}. Tap a second rating for a range.`
        : 'Tap one rating, or two for a range.';
  };
  draw();
  const w = toNum(s.w), reps = toNum(s.r);
  openSheet(`${what} RIR`, [
    gapPara(cmpFn(), w, reps),
    was && h('p', { class: 'hint' }, `Last time: ${rirText(was)}${was === 'F' ? ' (failure)' : ' RIR'}`),
    grid, readout,
    h('button', { type: 'button', onclick: () => rirInfo(() => rirSheet(s, what, was, cmpFn, pick)) }, 'ⓘ What do these ratings mean?'),
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: () => { pick = []; draw(); } }, 'Clear'),
      h('button', { type: 'button', class: 'btn', style: 'min-height:44px', onclick: () => {
        s.rir = pick.join('-');
        saveDraft();
        closeSheet();
        drawTrain();
      } }, 'Save RIR')),
  ]);
}

/** How the RIR scale works and what the research says about it. `back` reopens the picker. */
function rirInfo(back) {
  const dt = (a, b) => [h('dt', {}, a), h('dd', {}, b)];
  openSheet('Reps in reserve (RIR)', [h('div', { class: 'stack ririnfo' },
    h('p', {}, 'RIR is how many more good reps you could have done when you ended the set. Rate it right after the last rep, while you can still feel it.'),
    h('dl', {},
      ...dt('Fail', 'You tried another rep and could not finish it.'),
      ...dt('0', 'The last rep was complete, but you could not have done another.'),
      ...dt('1', 'You could have tried another rep and would probably have made it.'),
      ...dt('2', 'You could definitely have done one more, and could have tried a second.'),
      ...dt('3 to 10', 'The same pattern: the number is how many more reps you had left. Above about 5, nobody can tell 6 from 8 reliably, so treat these as "easy".')),
    h('p', {}, h('b', {}, 'Not sure? Pick a range.'), ' Tap two ratings, such as 1 and 2, when the set could have been either.'),
    h('h3', {}, 'How accurate is it?'),
    h('p', {}, 'People tend to underestimate how many reps they have left, by about one rep on average. Ratings get more accurate the closer the set ends to failure, and with practice. ' +
      'Taking a set to failure now and then shows you what 0 really feels like.'),
    h('h3', {}, 'How close should sets get?'),
    h('ul', {},
      h('li', {}, 'Muscle growth goes up as sets end closer to failure, but stopping 1 or 2 reps short gives nearly the same growth as going all the way.'),
      h('li', {}, 'Strength gains depend much less on how close to failure you go.'),
      h('li', {}, 'Sets to failure cost more fatigue. Most working sets can end at 0 to 3 RIR; failure is safest on machines and isolation lifts.')),
    h('h3', {}, 'The "from max" line'),
    h('p', {}, 'Under the rating, the box shows how many reps this set fell short of your best fresh set at the same weight, meaning the most reps you have done ' +
      'at that weight as the first set of the exercise. It measures fatigue from earlier sets as well as effort, so a set can be at 0 RIR and still 3 from max.'),
    h('p', {}, 'With no first set at that exact weight, ≈ marks an estimate: your best first set (of 12 reps or fewer) gives a one-rep max by the Epley formula, ' +
      'weight × (1 + reps ÷ 30), and that predicts the reps at the new weight. Estimates are rougher the further the weight is from that set, and above about 12 reps.'),
    h('details', {}, h('summary', {}, 'Sources'), h('ul', {},
      h('li', {}, 'Zourdos et al. (2016), J Strength Cond Res 30(1): the RIR-based effort scale (RPE 10 = 0 RIR, 9 = 1 RIR).'),
      h('li', {}, 'Halperin et al. (2022), Sports Med 52(2): review of how well people predict reps to failure.'),
      h('li', {}, 'Refalo et al. (2023), Sports Med 53(3): meta-analysis of training to failure and muscle growth.'),
      h('li', {}, 'Robinson et al. (2024), Sports Med 54(9): dose-response of proximity to failure for growth and strength.'),
      h('li', {}, 'Refalo et al. (2024), J Sports Sci 42(1): failure vs 1 to 2 RIR in trained lifters, similar growth.'),
      h('li', {}, 'Epley (1985): the one-rep-max formula.')))),
  h('button', { type: 'button', class: 'btn', style: 'min-height:44px', onclick: back }, 'Back to the ratings')]);
}

/** A set's note in the sheet: last session's note in full above, today's note to type below. */
function noteSheet(s, what, was) {
  const area = h('textarea', { rows: 5, maxLength: 500, value: s.n || '', placeholder: 'Note for this set', 'aria-label': `${what} note` });
  openSheet(`${what} note`, [
    was && h('p', { class: 'hint', style: 'overflow-wrap:anywhere' }, `Last time: ${was}`),
    area,
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: closeSheet }, 'Cancel'),
      h('button', { type: 'button', class: 'btn', style: 'min-height:44px', onclick: () => {
        s.n = area.value.trim();
        saveDraft();
        closeSheet();
        drawTrain();
      } }, 'Save note')),
  ]);
  area.focus();
}

/** Swap for today only: same sets and sub-sets, the new exercise's own history and target. */
function swap(it, e) {
  openSheet(`Swap ${it.ex}`, [
    h('p', { class: 'hint' }, 'Today only. Your saved workout stays as it is.'),
    picker('sw', x => {
      it.ex = x.name;
      it.notes = '';
      it.sets = it.sets.map(s => ({ w: '', r: '', kids: plan(s.kids) }));
      saveDraft();
      closeSheet();
      drawTrain();
    }, e ? (e.fine && e.fine[0][0]) || e.primary[0] : ''),
  ]);
}

/** Add for this session only: as many sets as last time, or 3. */
export function addToSession() {
  openSheet('Add an exercise', [
    h('p', { class: 'hint' }, 'This session only. Your saved workout stays as it is.'),
    picker('ad', x => {
      const past = stats()(x.name), n = past ? Math.min(MAX_SETS, Math.max(1, past.last.sets.length)) : 3;
      D.items.push({ ex: x.name, notes: '', sets: Array.from({ length: n }, () => ({ w: '', r: '', kids: [] })) });
      saveDraft();
      closeSheet();
      drawTrain();
    }),
  ]);
}

async function dropItem(it) {
  if ((it.notes || it.sets.some(s => s.n || used(s))) && !await ask(`Remove ${it.ex} and what you typed for it?`, 'Remove')) return;
  D.items.splice(D.items.indexOf(it), 1);
  saveDraft();
  drawTrain();
}

export function pickWorkout() {
  const w = S.workouts.find(x => x.name === $('tworkout').value);
  D.oneOff = $('tworkout').value === ONE_OFF;
  D.workout = w ? w.name : '';
  D.items = w ? w.items.map(x => ({ ex: x.ex, notes: '', // the planned sub-sets go on the last set
    sets: Array.from({ length: x.sets }, (_, j) => ({ w: '', r: '', kids: j === x.sets - 1 ? plan(x.tech) : [] })) })) : [];
  say('tstatus', '');
  saveDraft();
  drawTrain();
}

/** Validates the whole entry first; saves all of it or none of it. */
export async function saveSession() {
  if (D.edit) return saveEdit();
  try {
    const date = D.date, body = toNum(D.body), workout = D.workout.trim();
    if (!isDate(date)) return say('tstatus', 'Date is missing or not a date.', 'err');
    if (!workout) return say('tstatus', D.oneOff ? 'Enter a session name.' : 'Pick a workout.', 'err');
    if (FORMULA_START.test(workout)) return say('tstatus', 'The session name can\'t start with = + - or @.', 'err');
    if (body !== '' && (typeof body !== 'number' || body <= 0)) return say('tstatus', 'Body weight must be a positive number.', 'err');
    const { out, errors } = draftRows(D, date, workout);
    if (errors.length) return say('tstatus', `Nothing saved. Fix (weight and reps must be numbers, reps whole): ${errors.join('; ')}`, 'err');
    if (!out.length && body === '') return say('tstatus', 'Nothing to save: no sets or body weight entered.', 'err');
    const mine = S.demo ? { lifts: [], bw: [] } : S;
    if ((out.length && mine.lifts.some(r => r[0] === date)) || (body !== '' && mine.bw.some(r => r[0] === date))) {
      if (!await ask(`You already logged ${date}. Add these too?`, 'Add anyway')) return say('tstatus', `Already logged ${date}. Not saved.`, 'err');
    }
    const [added] = act({ t: 'lifts', rows: out }, ...(body !== '' ? [{ t: 'bw', rows: [[date, body]] }] : []));
    setD(newDraft());
    saveDraft();
    refresh();
    say('tstatus', `Saved ${added} set(s) and sub-set(s)${body !== '' ? ' and body weight' : ''} for ${date}.` +
      (added < out.length ? ` ${out.length - added} were exact repeats of ones already logged and were skipped.` : ''), 'ok');
    if (out.length) {
      setJustSaved({ date, workout });
      $('tshare').hidden = false;
    }
  } catch (err) {
    say('tstatus', `Not saved: ${msgOf(err)}`, 'err');
  }
}

/** Saving in edit mode: the session's sets are replaced by what is here now. Nothing is added as a new session. */
async function saveEdit() {
  try {
    const { date, workout } = D.edit;
    const { out, errors } = draftRows(D, date, workout);
    if (errors.length) return say('tstatus', `Nothing changed. Fix (weight and reps must be numbers, reps whole): ${errors.join('; ')}`, 'err');
    if (!out.length && !await ask(`No sets are left, so this deletes ${workout || 'this session'} on ${longDate(date)}. Delete it?`, 'Delete session')) return;
    act({ t: 'editSession', date, workout, rows: out });
    setD(newDraft());
    saveDraft();
    refresh();
    setView('History');
    say('hstatus', out.length ? `Updated ${workout || 'the session'} on ${longDate(date)}.` : `Deleted ${workout || 'the session'} on ${longDate(date)}.`, 'ok');
  } catch (err) {
    say('tstatus', `Not changed: ${msgOf(err)}`, 'err');
  }
}
