// any: the page reads .value, .disabled and so on from many kinds of element.
export const $ = (id: string): any => document.getElementById(id);

// ---------- Small helpers ----------

export function h(tag: string, attrs?: Record<string, any>, ...kids): any {
  const e = document.createElement(tag);
  for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false));
  return e;
}
export function sv(tag, attrs) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}
export function say(id, msg, kind?) {
  $(id).textContent = msg;
  $(id).className = `status ${kind || ''}`;
}
