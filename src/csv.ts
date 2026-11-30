import { stats } from './calc';
import { BW_COLS, FORMULA_START, LIFT_COLS, MAX_SETS, MECHANICS, RIR_COL, SUB, TECH, TECH_COLS, liftRow, okRir } from './constants';
import { EQUIP, MUSCLES } from './data/bank';
import { h, say } from './lib/dom';
import { isDate, msgOf, toNum } from './lib/util';
import { BY, act, locked, same } from './ops';
import { ask, openSheet } from './sheet';
import { S } from './state';
import { XWALK } from './views/map';

// ---------- CSV in and out ----------

export function toCsv(header, rows) {
  const cell = v => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [header, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** RFC 4180 parser: quoted fields, doubled quotes, commas and line breaks inside quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (quoted) throw new Error('a quoted field is never closed');
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/**
 * Reads one tab saved as CSV: Lifts (7 columns, 11 with technique sub-sets, 12 with reps in reserve), Body_Weight (2), Exercises (header starts Exercise, Primary) or
 * Workouts (one column per workout). Any bad row stops that file; exact repeats are skipped. Returns a message.
 */
export function importCsv(text) {
  const rows = parseCsv(text.replace(/^﻿/, '')).map((r, i) => ({ r: r.map(c => c.trim()), line: i + 1 })).filter(x => x.r.some(Boolean));
  if (!rows.length) throw new Error('The file has no data rows.');
  const head = rows[0].r.map(c => c.toLowerCase());
  if (head[0] === 'exercise' && head[1] === 'primary') return importExercises(rows.slice(1));
  if (head[0] !== 'date' && !rows.some(x => isDate(x.r[0]))) return importWorkouts(rows);
  if (!isDate(rows[0].r[0])) rows.shift(); // header row
  if (!rows.length) throw new Error('The file has no data rows.');
  const width = rows[0].r.length, lifts = [0, TECH_COLS.length, TECH_COLS.length + 1].includes(width - LIFT_COLS.length);
  if (!lifts && width !== BW_COLS.length) {
    throw new Error(`Expected ${LIFT_COLS.length} columns (${LIFT_COLS.join(', ')}), those plus ${TECH_COLS.join(', ')} (and ${RIR_COL}), or ${BW_COLS.length} (${BW_COLS.join(', ')}), but found ${width}.`);
  }
  const errors = [], parsed = [];
  rows.forEach(({ r, line }) => {
    const bad = why => errors.push(`line ${line}: ${why}`);
    if (r.length !== width) return bad(`${r.length} columns instead of ${width}`);
    if (!isDate(r[0])) return bad(`"${r[0]}" is not a yyyy-mm-dd date`);
    if (!lifts) {
      const wt = toNum(r[1]);
      return typeof wt === 'number' && wt > 0 ? parsed.push([r[0], wt]) : bad(`weight "${r[1]}" is not a positive number`);
    }
    const set = toNum(r[3]), reps = toNum(r[4]), wt = toNum(r[5]);
    if (!r[2]) return bad('no exercise');
    if (!Number.isInteger(set) || set < 1) return bad(`set "${r[3]}" is not a whole number, 1 or more`);
    if (!Number.isInteger(reps) || reps < 1) return bad(`reps "${r[4]}" is not a whole number, 1 or more`);
    if (typeof wt !== 'number' || wt < 0) return bad(`weight "${r[5]}" is not a number, 0 or more`);
    const rest = toNum(r[9]), rom = toNum(r[10]), rir = (r[11] || '').toUpperCase().replace(/\s+/g, '').replace('–', '-');
    if (rir && !okRir(rir)) return bad(`rir "${r[11]}" is not F, 0 to 10, or a range such as 1-2`);
    if (!r[8]) return parsed.push(liftRow([r[0], r[1], r[2], set, reps, wt, r[6]], null, rir));
    if (!TECH[r[8]] || !SUB.test(r[7])) return bad(`technique "${r[8]}" or sub "${r[7]}" is not one this app writes`);
    if (typeof rest === 'string' && rest || typeof rom === 'string' && rom) return bad(`rest_s "${r[9]}" or rom "${r[10]}" is not a number`);
    parsed.push(liftRow([r[0], r[1], r[2], set, reps, wt, r[6]], [r[7], r[8], rest, rom], rir));
  });
  if (errors.length) {
    throw new Error(`Nothing imported. ${errors.length} row(s) need fixing: ${errors.slice(0, 5).join('; ')}${errors.length > 5 ? '; …' : ''}`);
  }
  const [added] = act({ t: lifts ? 'lifts' : 'bw', rows: parsed });
  const unknown = lifts ? [...new Set(parsed.map(r => r[2]).filter(n => !BY.has(n.toLowerCase())))].sort() : [];
  return `Imported ${added} ${lifts ? 'set' : 'body-weight'} row(s); ${parsed.length - added} were already here and skipped.` +
    (unknown.length ? ` Not in the exercise database yet, so not counted in muscle charts until you add them (buttons below): ${unknown.join(', ')}.` : '');
}

function importExercises(rows) {
  const errors = [], ops = [], split = v => v.toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
  let skipped = 0;
  rows.forEach(({ r, line }) => {
    const [name = '', pri = '', sec = '', equip = '', mech = '', priFine = '', secFine = ''] = r, bad = why => errors.push(`line ${line}: ${why}`);
    const had = S.exercises.find(e => same(e.name, name));
    if (!name || locked(name) || (had && !had.mine)) return skipped++;
    const primary = split(pri), secondary = split(sec).filter(m => !primary.includes(m)), equipment = equip.toLowerCase() || 'none listed';
    const pf = split(priFine), sf = split(secFine).filter(m => !pf.includes(m)); // the exact muscles; blank in a file exported before they existed
    const odd = primary.concat(secondary).filter(m => !MUSCLES.includes(m)).concat(pf.concat(sf).filter(m => !Object.hasOwn(XWALK, m)));
    if (FORMULA_START.test(name) || name.length > 80) return bad(`"${name}" is not a usable exercise name`);
    if (!primary.length) return bad(`"${name}" has no primary muscle`);
    if (odd.length) return bad(`"${odd.join(', ')}" is not in the muscle list`);
    if (!EQUIP.includes(equipment)) return bad(`equipment "${equip}" is not in the equipment list`);
    if (!MECHANICS.includes(mech.toLowerCase())) return bad(`mechanic "${mech}" must be compound, isolation or blank`);
    if (sf.length && !pf.length) return bad(`"${name}" lists exact secondary muscles but no exact primary muscle`);
    ops.push({ t: 'exercise', ex: { name, primary, secondary, equipment, mechanic: mech.toLowerCase(), ...(pf.length ? { fine: [pf, sf] } : {}) } });
  });
  if (errors.length) {
    throw new Error(`Nothing imported. ${errors.length} row(s) need fixing: ${errors.slice(0, 5).join('; ')}${errors.length > 5 ? '; …' : ''}`);
  }
  if (ops.length) act(...ops);
  return `Added ${ops.length} exercise(s) to the exercise database; ${skipped} row(s) were skipped because they are built in or were added by someone else.`;
}

/** A Workouts tab has no dates: row 1 holds the workout names and each column lists that workout's exercises. */
async function importWorkouts(rows) {
  const st = stats(), found = [];
  rows[0].r.forEach((name, c) => {
    const items = rows.slice(1).map(x => x.r[c]).filter(Boolean).map(ex => {
      const past = st(ex);
      return { ex, sets: past ? Math.min(MAX_SETS, Math.max(1, past.last.sets.length)) : 3 };
    });
    if (name && items.length && !found.some(w => same(w.name, name))) found.push({ name, items });
  });
  if (!found.length || found.some(w => FORMULA_START.test(w.name) || w.name.length > 80 || w.items.some(x => x.ex.length > 80))) {
    throw new Error('This file is not a Lifts, Body_Weight, Exercises or Workouts tab. Dates must be yyyy-mm-dd.');
  }
  const ok = await ask(`This looks like a Workouts tab with ${found.length} workout(s): ${found.map(w => w.name).join(', ')}. Import them? A saved workout with one of these names is replaced.`, 'Import');
  if (!ok) return 'Workouts were not imported.';
  act({ t: 'workouts', workouts: S.workouts.filter(w => !found.some(f => same(f.name, w.name))).concat(found) });
  return `Imported ${found.length} workout(s). Sets per exercise match your last logged session of each (3 where there is none); change them on the Build tab.`;
}

/** Hands the viewer a file. Returns a message for the status line. */
async function saveFile(filename, text) {
  if (window.claude && typeof window.claude.use === 'function') { // inside Claude's viewer, where plain download links are blocked
    const downloads = await window.claude.use('downloads');
    if (downloads) {
      try {
        await downloads.save({ filename, data: text });
        return `Saved ${filename}.`;
      } catch (err) {
        if (err && err.code === 'declined') return `${filename} was not saved because the save was declined.`;
        return copySheet(filename, text, `Saving a file failed here (${(err && err.code) || msgOf(err)}).`);
      }
    }
    return copySheet(filename, text, 'Saving a file is not available in this view.');
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return `Download of ${filename} started. On iPhone it lands in the Files app, under Downloads.`;
}
function copySheet(filename, text, why) {
  const area = h('textarea', { id: 'copyArea', readOnly: true, rows: 8, value: text, 'aria-label': filename });
  const note = h('p', { class: 'hint' }, `${why} Copy the text and paste it into a file named ${filename}.`);
  openSheet(filename, [note, area, h('button', { type: 'button', class: 'btn', onclick: async () => {
    try {
      await navigator.clipboard.writeText(text);
      note.textContent = 'Copied.';
    } catch (err) {
      area.select();
      note.textContent = `Automatic copy is blocked here (${msgOf(err)}). The text is selected: copy it by hand.`;
    }
  } }, 'Copy')]);
  return `${why} The CSV is shown so you can copy it.`;
}

export async function exportCsv(name, header, rows) {
  try {
    if (S.demo || !rows.length) return say('estatus', S.demo ? 'Nothing to export yet: only example data is here.' : `Nothing to export yet: ${name} would be empty.`, 'err');
    say('estatus', `Preparing ${name}…`);
    say('estatus', await saveFile(name, toCsv(header, rows)), 'ok');
  } catch (err) {
    say('estatus', `Export failed: ${msgOf(err)}`, 'err');
  }
}
