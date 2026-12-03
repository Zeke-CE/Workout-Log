/** An id made on this device (posts, comments, sent workouts), so a retried request never doubles anything. Matches ID in shared/constants.ts. */
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
export const msgOf = err => (err && err.message ? err.message : String(err));
export const fmt = n => String(Math.round(n * 10) / 10);
export const big = n => Math.round(n).toLocaleString('en-US');
/** A sub-set tree as a saved workout keeps it: technique and nesting only, [{ t, kids }]. Also a deep copy. */
export const plan = list => (list || []).map(n => ({ t: n.t, kids: plan(n.kids) }));
export const count = list => (list || []).reduce((n, x) => n + 1 + count(x.kids), 0);
export const used = n => !!(n.w || n.r || (n.kids || []).some(used));

// Dates are local 'yyyy-mm-dd' strings everywhere, so there is no time-zone drift and they sort as text.
const pad = n => String(n).padStart(2, '0');
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const dayNum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; }; // days since 1970-01-01 (a Thursday)
export const numYmd = n => new Date(n * 864e5).toISOString().slice(0, 10);
export const monday = n => n - ((n + 3) % 7);
export const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && numYmd(dayNum(s)) === s;
export const shortDate = n => new Date(n * 864e5).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** '' stays ''; numeric text becomes a number; anything else stays text so validation reports it. */
export function toNum(v): any {
  const t = v == null ? '' : String(v).trim();
  if (t === '') return '';
  const n = Number(t);
  return Number.isFinite(n) ? n : t;
}
