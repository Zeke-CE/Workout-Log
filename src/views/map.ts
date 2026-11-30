import { GROUP_FINE, MUSCLES } from '../data/bank';
import { refresh } from '../db';
import { $, h, say } from '../lib/dom';
import { dayNum, fmt, monday, msgOf, shortDate, today } from '../lib/util';
import { BY, reindex } from '../ops';
import { closeSheet, openSheet, sheetCancel } from '../sheet';
import { S } from '../state';
import { said } from './picker';
import { MAP, segment, view } from './trends';

// ---------- Muscle map (a Trends dashboard card) ----------
// Finer muscle lists from RepDB, drawn with body-muscles. Neither is stored in this repository: each browser downloads RepDB's
// file from RepDB's own repository at a fixed commit (license term 1 allows in-app use; term 3 forbids redistributing it as a
// dataset) and keeps only names, equipment and muscle lists in localStorage, so the 2.6 MB file downloads once per device.
// The same lists drive the exercise picker, Build's volume per muscle and the Train cards' muscle tags.
const REPDB_SHA = '66c4298af8d99b9dc397dad6699e508fb871d249', REPDB_OLD = 'workoutlog.repdb.' + REPDB_SHA.slice(0, 7), REPDB_KEY = REPDB_OLD + '.2';
const REPDB_URLS = [
  ...(/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? ['backend/RepDB_Exercise_Dataset.json'] : []), // local, git-ignored copy
  `https://raw.githubusercontent.com/RepDB/exercise-dataset/${REPDB_SHA}/exercises.json`];
const BM_SRC = 'https://cdn.jsdelivr.net/npm/body-muscles@1.0.0/dist/umd/body-muscles.umd.min.js';
const BM_SRI = 'sha384-TiJRzXzqcxvNgiBKWWkxSCFrWUGxw0O83AYli/tNrFXIl2xxMX4P3PyqtIjUQDgj'; // hash of the npm 1.0.0 file
// RepDB muscle → [body-map regions (drawn on both sides), app muscle group, why the placement is approximate, or null].
// Placement follows OpenStax Anatomy & Physiology 2e, ch. 11. The map refuses to draw if RepDB uses a muscle missing here.
export const XWALK: Record<string, any> = {
  abductors: [['gluteus-medius'], 'abductors', 'drawn on gluteus medius, the main hip abductor'],
  adductors: [['adductors'], 'adductors', null],
  neck: [['neck'], 'neck', null], // not a RepDB muscle: only used by exercises you added
  anterior_deltoid: [['shoulder-front'], 'shoulders', null],
  biceps_brachii: [['biceps'], 'biceps', null],
  brachialis: [['biceps'], 'biceps', 'lies under the biceps'],
  brachioradialis: [['forearm'], 'forearms', 'drawn on the front forearm'],
  erector_spinae: [['lower-back-erectors'], 'lower back', null],
  forearm_extensors: [['forearm-extensors'], 'forearms', null],
  forearm_flexors: [['forearm-flexors'], 'forearms', null],
  forearms: [['forearm', 'forearm-flexors', 'forearm-extensors'], 'forearms', null],
  gastrocnemius: [['calves-gastroc-lateral', 'calves-gastroc-medial'], 'calves', null],
  gluteus_maximus: [['gluteus-maximus'], 'glutes', null],
  gluteus_medius: [['gluteus-medius'], 'glutes', null],
  hamstrings: [['hamstrings-lateral', 'hamstrings-medial'], 'hamstrings', null],
  hip_flexors: [['hip-flexor'], 'quadriceps', null],
  infraspinatus_teres_minor: [['deltoid-rear'], 'shoulders', 'no rotator-cuff region; drawn on the rear delt beside it'],
  lateral_deltoid: [['shoulder-side'], 'shoulders', null],
  latissimus_dorsi: [['lats-upper', 'lats-mid', 'lats-lower'], 'lats', null],
  obliques: [['obliques'], 'abdominals', null],
  pectoralis_major: [['chest-upper', 'chest-lower'], 'chest', null],
  posterior_deltoid: [['deltoid-rear'], 'shoulders', null],
  quadratus_lumborum: [['lower-back-ql'], 'lower back', null],
  quadriceps: [['quads'], 'quadriceps', null],
  rectus_abdominis: [['abs-upper', 'abs-lower'], 'abdominals', null],
  rhomboids: [['traps-mid'], 'middle back', 'lie under the middle trapezius'],
  serratus_anterior: [['serratus-anterior'], 'chest', null],
  soleus: [['calves-soleus'], 'calves', null],
  supraspinatus: [['traps-upper'], 'shoulders', 'no rotator-cuff region; lies under the upper trapezius'],
  tibialis_anterior: [['tibialis-anterior'], 'calves', null],
  transverse_abdominis: [['abs-upper', 'abs-lower'], 'abdominals', 'deep muscle; drawn on the abs over it'],
  trapezius: [['traps-upper', 'traps-mid', 'traps-lower'], 'traps', null],
  triceps_brachii: [['triceps-long', 'triceps-lateral'], 'triceps', null],
};
// Your exercise name (lowercase) → RepDB id, for names with no exact RepDB match. Filled in by hand from the exercises
// logged so far. "nearest" = RepDB has no such exercise, so the closest one by equipment and movement is used.
export const REPDB_ALIAS = {
  'ab crunch machine': 'machine-seated-crunch',
  'assisted dip': 'assisted-dips',
  'assisted pull-up': 'assisted-pull-ups',
  'butterfly': 'pec-deck',
  'cable bar overhead triceps extension': 'cable-overhead-tricep-extension',
  'cable hammer curls - rope attachment': 'cable-hammer-curl',
  'chest supported t-bar row': 'chest-supported-machine-row', // nearest: no chest-supported T-bar row
  'flat bench lying leg raise': 'lying-leg-raise',
  'leg extensions': 'leg-extension',
  'leverage high row': 'chest-supported-machine-row', // nearest: no high row
  'leverage shrug': 'plate-loaded-shrug',
  'machine shoulder (military) press': 'machine-shoulder-press',
  'pendulum squat': 'hack-squat', // nearest: no pendulum squat
  'pullover machine': 'db-pullover', // nearest: no machine pullover
  'reverse machine flyes': 'machine-reverse-fly',
  'row machine (high handle)': 'chest-supported-machine-row', // nearest: grip height not distinguished
  'row machine (low handle)': 'chest-supported-machine-row', // nearest: grip height not distinguished
  'standing calf raises': 'standing-calf-raise',
  'triceps pushdown': 'tricep-pushdown',
  'wide-grip chest press machine': 'chest-press-machine',
};
export const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
export const RD = { idx: null, err: '', note: '', busy: false, chart: null, mapOk: false, mapErr: '', mapBusy: false, pick: null, onMap: null };
const unmapped = (rows: any[]) => [...new Set(rows.flatMap(r => r[3].concat(r[4])))].filter(m => !XWALK[m]).sort();

/** RepDB file → rows of [id, name, equipment, primary muscles, secondary muscles]. Missing muscle lists count as none and are logged. */
function repdbRows(data) {
  const list = data && data.exercises, gaps = { primary_muscles: [], secondary_muscles: [] };
  if (!Array.isArray(list) || !list.length) throw new Error('The RepDB file has no exercise list.');
  const rows = list.map((e, i) => {
    if (!e || typeof e.id !== 'string' || typeof e.name_en !== 'string') throw new Error(`RepDB record ${i} has no id or English name.`);
    const get = k => (Array.isArray(e[k]) ? e[k] : (gaps[k].push(e.id), []));
    const equipment = typeof e.equipment === 'string' ? e.equipment.replace(/_/g, ' ') : e.is_bodyweight === true ? 'body only' : 'none listed';
    return [e.id, e.name_en, equipment, get('primary_muscles'), get('secondary_muscles')];
  });
  Object.entries(gaps).forEach(([k, ids]) => ids.length && console.warn(`RepDB: ${ids.length} exercises have no ${k}, counted as none: ${ids.join(', ')}`));
  return rows;
}

/** Rows → { list (picker entries, by name), byId, byNorm }. Muscle groups for the Trends charts come from XWALK. */
function repdbBuild(rows) {
  const miss = unmapped(rows);
  if (miss.length) throw new Error(`RepDB muscles with no place on the map: ${miss.join(', ')}. Add them to XWALK.`);
  const bad = Object.entries(XWALK).filter(([, [, group]]) => !MUSCLES.includes(group)).map(([m, [, group]]) => `${m} → ${group}`);
  if (bad.length) throw new Error(`XWALK muscle groups that do not exist: ${bad.join(', ')}.`);
  const lost = MUSCLES.filter(g => !(GROUP_FINE[g] || []).length || GROUP_FINE[g].some(m => !XWALK[m]));
  if (lost.length) throw new Error(`GROUP_FINE muscle groups with no muscle in XWALK: ${lost.join(', ')}.`);
  const byId = {}, byNorm = {}, groups = ms => [...new Set(ms.map(m => XWALK[m][1]))];
  const list = rows.map(([id, name, equipment, p, s]) => {
    const primary = groups(p), e = { name, primary, secondary: groups(s).filter(g => !primary.includes(g)), equipment, fine: [p, s], repdb: id };
    const n = norm(name);
    byId[id] = e;
    byNorm[n] = n in byNorm ? null : e; // null: two RepDB exercises share the name, so neither is picked
    return e;
  }).sort((x, y) => x.name.localeCompare(y.name));
  const dup = Object.keys(byNorm).filter(n => byNorm[n] === null);
  if (dup.length) console.warn(`RepDB: names shared by more than one exercise, left unmatched: ${dup.join(', ')}`);
  return { list, byId, byNorm };
}

async function repdbData() {
  try {
    localStorage.removeItem(REPDB_OLD); // the earlier cache, which had no names or equipment
    const saved = JSON.parse(localStorage.getItem(REPDB_KEY));
    if (Array.isArray(saved) && saved.length) return saved;
  } catch (err) { console.warn('RepDB: no saved copy could be read, downloading.', err); }
  const errs = [];
  for (const url of REPDB_URLS) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = repdbRows(await res.json());
      try { localStorage.setItem(REPDB_KEY, JSON.stringify(rows)); } catch (err) {
        RD.note = `The RepDB lists could not be saved in this browser (${msgOf(err)}), so they download again next time.`;
        console.warn(RD.note);
      }
      return rows;
    } catch (err) {
      errs.push(`${url}: ${msgOf(err)}`);
      console.warn('RepDB: download failed.', url, err);
    }
  }
  throw new Error(`The RepDB exercise data could not be downloaded. ${errs.join(' · ')}`);
}

/** Loads RepDB once per page (from this browser's copy when there is one), then redraws everything with it. */
export function loadRepdb() {
  if (RD.busy || RD.idx || RD.err) return;
  RD.busy = true;
  repdbData().then(rows => { RD.idx = repdbBuild(rows); })
    .catch(err => { RD.err = msgOf(err); console.error('RepDB:', err); })
    .finally(() => {
      RD.busy = false;
      reindex();
      if ($('vGate').hidden) refresh(); // on the sign-in screen nothing is drawn yet; signing in redraws
    });
}

const loadScript = (src, integrity) => new Promise((ok, fail) => document.head.append(h('script', {
  src, integrity, crossOrigin: 'anonymous', onload: ok,
  onerror: () => fail(new Error(`The body map could not be loaded from ${new URL(src).host}.`)) })));

function loadMap() {
  if (RD.mapBusy || RD.mapOk || RD.mapErr) return;
  RD.mapBusy = true;
  (window.BodyMuscles ? Promise.resolve() : loadScript(BM_SRC, BM_SRI)).then(() => {
    const have = new Set([...BodyMuscles.FRONT_MUSCLES, ...BodyMuscles.BACK_MUSCLES].map(m => m.id));
    const bad = Object.entries(XWALK).flatMap(([m, [regions]]) => regions.filter(r => !have.has(r + '-left') || !have.has(r + '-right')).map(r => `${m} → ${r}`));
    if (bad.length) throw new Error(`Muscle map regions that do not exist: ${bad.join(', ')}.`);
    RD.mapOk = true;
  }).catch(err => { RD.mapErr = msgOf(err); console.error('Muscle map:', err); })
    .finally(() => { RD.mapBusy = false; if (!$('vTrends').hidden && !MAP.hidden) drawMap(); if (RD.onMap) RD.onMap(); });
}

/** Weekly fractional sets per RepDB muscle: 1 per set where it is primary, ½ where secondary (Pelland et al. 2024). Straight sets only. */
function muscleWeeks(lifts, weeks) {
  const start = monday(dayNum(today())) - 7 * (weeks - 1), M = {}, unmatched = new Set();
  const add = (m, k, i, v) => { (M[m] || (M[m] = { p: Array(weeks).fill(0), s: Array(weeks).fill(0) }))[k][i] += v; };
  lifts.forEach(([date, , exercise, , , , , , tech]) => {
    const i = (monday(dayNum(date)) - start) / 7;
    if (tech || i < 0 || i >= weeks) return;
    const e = BY.get(exercise.trim().toLowerCase()), f = e && e.fine;
    if (!f) return unmatched.add(exercise.trim());
    f[0].forEach(m => add(m, 'p', i, 1));
    f[1].forEach(m => add(m, 's', i, 0.5));
  });
  return { start, M, unmatched: [...unmatched].sort() };
}

export function drawMap() {
  segment('mapSide', [['Front', 'FRONT'], ['Back', 'BACK']], 'side');
  const err = RD.err || RD.mapErr, ready = !!(RD.idx && RD.mapOk && !err);
  ['mapSide', 'mapPrev', 'mapWeek', 'mapNext', 'mapBody', 'mapPick'].forEach(id => { $(id).hidden = !ready; });
  if (!ready) {
    say('mapStatus', err || 'Loading the muscle map…', err ? 'err' : '');
    $('mapList').replaceChildren(...(err ? [h('li', {}, h('button', { type: 'button', onclick: () => { RD.err = RD.mapErr = ''; drawMap(); } }, 'Try again'))] : []));
    if (!err) { loadRepdb(); loadMap(); }
    return;
  }
  view.back = Math.min(view.back, view.weeks - 1);
  const w = muscleWeeks(S.lifts, view.weeks), i = view.weeks - 1 - view.back, names = Object.keys(w.M), pick = RD.pick;
  const tot = (m, j) => (w.M[m] ? w.M[m].p[j] + w.M[m].s[j] : 0);
  const max = Math.max(0, ...names.flatMap(m => w.M[m].p.map((_, j) => tot(m, j)))); // busiest muscle-week in the range = 10
  const bodyState = {};
  names.forEach(m => {
    if (!tot(m, i)) return;
    const intensity = Math.max(1, Math.round(tot(m, i) / max * 10));
    XWALK[m][0].forEach(r => ['-left', '-right'].forEach(side => { // a region shared by two muscles shows the higher one
      if (!bodyState[r + side] || bodyState[r + side].intensity < intensity) bodyState[r + side] = { intensity, selected: false };
    }));
  });
  if (pick) ['-left', '-right'].forEach(side => { bodyState[pick.r + side] = { intensity: 0, ...bodyState[pick.r + side], selected: true }; });
  try {
    const opts = { view: view.side, bodyState, ariaLabel: 'Muscle map, sets this week. Tap a muscle for its sets.',
      onMuscleClick: (id, name) => { RD.pick = { r: id.replace(/-(left|right)$/, ''), name: name.replace(/^(Left|Right) /, '') }; drawMap(); } };
    if (RD.chart) RD.chart.update(opts); else RD.chart = new BodyMuscles.BodyChart($('mapBody'), opts);
  } catch (e) {
    RD.mapErr = `The body map could not be drawn: ${msgOf(e)}`;
    console.error('Muscle map:', e);
    return drawMap();
  }
  $('mapWeek').textContent = `Week of ${shortDate(w.start + 7 * i)}`;
  $('mapPrev').disabled = view.back >= view.weeks - 1;
  $('mapNext').disabled = view.back === 0;
  const here = pick ? Object.keys(XWALK).filter(m => XWALK[m][0].includes(pick.r)) : [];
  $('mapPick').replaceChildren(...(!pick ? ['Tap a muscle to see its sets this week.'] : [h('b', {}, pick.name), ': ',
    here.length ? here.map(m => `${said(m)} ${fmt(tot(m, i))} set(s)` + (tot(m, i) ? ` (${fmt(w.M[m].p[i])} primary, ${fmt(w.M[m].s[i])} secondary)` : '')).join(' · ')
      : 'no RepDB muscle is drawn here, so no sets are counted.']));
  const shown = names.filter(m => tot(m, i)).sort((a, b) => tot(b, i) - tot(a, i) || a.localeCompare(b));
  $('mapList').replaceChildren(...shown.map(m => h('li', { class: 'read' },
    h('span', {}, h('b', {}, `${said(m)} ${fmt(tot(m, i))}`)),
    h('span', {}, h('i', { class: 'dot' }), `${fmt(w.M[m].p[i])} primary`),
    h('span', {}, h('i', { class: 'dot s' }), `${fmt(w.M[m].s[i])} secondary`),
    h('span', {}, XWALK[m][2] ? `${XWALK[m][1]} · approx.: ${XWALK[m][2]}` : XWALK[m][1]))));
  say('mapStatus', [RD.note, !shown.length && 'No matched sets this week.',
    w.unmatched.length && `Left off the map because no RepDB exercise matches the name (this range): ${w.unmatched.join(', ')}.`].filter(Boolean).join(' '));
}

/**
 * Body map in the sheet for choosing a muscle to filter exercises by. Resolves with an XWALK muscle, or '' if closed.
 * When it covers another sheet (the Train tab's exercise picker), that sheet comes back afterwards.
 */
export function musclePick(current) {
  const back: any = $('sheet').hidden ? null : [$('sheetTitle').textContent, [...$('sheetBody').childNodes], sheetCancel];
  return new Promise(done => {
    let side = 'FRONT', chart = null, r = current ? XWALK[current][0][0] : '';
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Body side' }), body = h('div', { class: 'bm' });
    const status = h('p', { class: 'status', role: 'status' }), choices = h('div', { class: 'stack' });
    const at = id => Object.keys(XWALK).filter(m => XWALK[m][0].includes(id));
    const end = got => { RD.onMap = null; if (back) openSheet(...(back as [any, any, any])); done(got); };
    const choose = got => { closeSheet(); end(got); };
    const draw = () => {
      const err = RD.mapErr, ready = RD.mapOk && !err;
      [seg, body].forEach(x => { x.hidden = !ready; });
      status.textContent = err || (ready ? '' : 'Loading the body map…');
      status.className = `status ${err ? 'err' : ''}`;
      if (!ready) {
        choices.replaceChildren(...(err ? [h('button', { type: 'button', onclick: () => { RD.mapErr = ''; draw(); } }, 'Try again')] : []));
        return err || loadMap();
      }
      seg.replaceChildren(...[['Front', 'FRONT'], ['Back', 'BACK']].map(([label, v]) =>
        h('button', { type: 'button', 'aria-pressed': String(side === v), onclick: () => { side = v; draw(); } }, label)));
      const bodyState = {}, here = r ? at(r) : [];
      if (r) ['-left', '-right'].forEach(x => { bodyState[r + x] = { intensity: 0, selected: true }; });
      const opts = { view: side, bodyState, ariaLabel: 'Body map. Tap a muscle to list its exercises.',
        onMuscleClick: id => { r = id.replace(/-(left|right)$/, ''); if (at(r).length === 1) choose(at(r)[0]); else draw(); } };
      try {
        if (chart) chart.update(opts); else chart = new BodyMuscles.BodyChart(body, opts);
      } catch (e) {
        RD.mapErr = `The body map could not be drawn: ${msgOf(e)}`;
        console.error('Muscle map:', e);
        return draw();
      }
      choices.replaceChildren(...(!r ? [h('p', { class: 'hint' }, 'Tap a muscle to list the exercises that train it.')]
        : !here.length ? [h('p', { class: 'hint' }, 'No exercise data is drawn on that spot. Try a nearby muscle.')]
          : [h('p', { class: 'hint' }, 'More than one muscle is drawn there. Pick one:'),
            ...here.map(m => h('button', { type: 'button', 'aria-pressed': String(m === current), onclick: () => choose(m) },
              XWALK[m][2] ? `${said(m)} (${XWALK[m][2]})` : said(m)))]));
    };
    openSheet('Find exercises by muscle', [seg, body, status, choices], () => end(''));
    RD.onMap = draw;
    draw();
  });
}
