



import { norm } from './wplatyMatch.js?v=h15881ba58ae8';

const gr = v => Math.round(Number(v) * 100);
const squash = s => norm(s).replace(/\s+/g, '');

 
export const lineBase = tx => [String(tx.date || '').trim(), gr(tx.amount), squash(tx.title), squash(tx.party)].join('|');

 
export function lineKeys(txs) {
  const n = new Map();
  return txs.map(tx => { const b = lineBase(tx), k = n.get(b) || 0; n.set(b, k + 1); return b + '|' + k; });
}

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
 
export async function lineHashes(txs, subtle = globalThis.crypto && globalThis.crypto.subtle) {
  if (!subtle) throw new Error('Przeglądarka nie obsługuje skrótów (crypto.subtle).');
  const te = new TextEncoder();
  return Promise.all(lineKeys(txs).map(async k => hex(await subtle.digest('SHA-256', te.encode(k))).slice(0, 32)));
}

 
export function shortDay(ms) {
  const d = new Date(ms);
  return isNaN(d) ? '' : String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0');
}






export function controlSum(txs, rows, isChecked) {
  const z = () => ({ n: 0, gr: 0 });
  const file = z(), parts = { checked: z(), seen: z(), open: z(), none: z(), done: z() };
  for (const t of txs || []) { file.n++; file.gr += gr(t.amount); }
  for (const r of rows || []) {
    const k = r.status === 'ok' ? 'done' : isChecked(r) ? 'checked' : r.seen ? 'seen' : r.level === 'none' && !r.sel ? 'none' : 'open';
    parts[k].n++; parts[k].gr += gr(r.tx.amount);
  }
  const sum = Object.values(parts).reduce((a, p) => ({ n: a.n + p.n, gr: a.gr + p.gr }), z());
  return { file, parts, sum, ok: sum.n === file.n && sum.gr === file.gr };
}
//osa:hd7fd7a6ba859
