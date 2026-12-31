// Ekrany Selly (native:*): po zapisie bez pewnej odpowiedzi panel sam czyta kartę albo listę i mówi „zapisało się” / „nie zapisało się”. Tylko odczyty (native:read,
// podgląd usuwania). Pytanie do człowieka zostaje dla tego, czego odczytem nie da się rozstrzygnąć (wysłana wiadomość, lista na wielu stronach).
import { flash } from '../core/ui.js?v=e1beff35';
import { allowRepeat } from '../core/client.js?v=e1beff35';
import { lookTwice, MSG_CHECKING } from '../core/settle.js?v=e1beff35';

const nl = v => String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim();
const same = (a, b) => nl(a) === nl(b) || (/^-?\d+([.,]\d+)?$/.test(nl(a)) && /^-?\d+([.,]\d+)?$/.test(nl(b)) && Number(nl(a).replace(',', '.')) === Number(nl(b).replace(',', '.')));
/** Pole dopisujące wpis do historii (po zapisie znowu puste) — z samego formularza nie widać, czy trafiło do Selly. */
const EVENT = /^(komentarz|komentarz_mail|odpowiedz|wiadomosc|list_tresc)$/;

/** Zmiany pól: true = wszystkie są w Selly, false = żadnej nie ma, null = część albo nie da się porównać. */
export function changesLanded(fields, changes, expect) {
  const by = new Map((fields || []).map(f => [f.name, f.type === 'checkbox' && f.checked === false ? '' : f.value]));
  const keys = Object.keys(changes || {}).filter(k => !EVENT.test(k) && by.has(k) && !same(changes[k], (expect || {})[k]));
  if (!keys.length) return null;
  const n = keys.filter(k => same(by.get(k), changes[k])).length;
  return n === keys.length ? true : n === 0 && keys.every(k => same(by.get(k), (expect || {})[k])) ? false : null;
}
/** Nowy wiersz listy: true = jest (nowy numer i wpisana wartość), false = nie ma (cała lista na jednej stronie albo od najnowszych, bez nowych numerów), null = nie wiadomo. known: numery sprzed dodania. */
export function rowLanded(data, known, values) {
  const rows = (data && data.rows) || [];
  if (!known || rows.some(r => !r.id && !r.delId)) return null;
  const fresh = rows.filter(r => !known.has(String(r.id || r.delId))), vals = Object.values(values || {}).map(nl).filter(v => v.length > 1);
  if (fresh.some(r => { const t = r.cells.map(c => nl((c && c.text) || '')).join(' | ').toLowerCase(); return vals.some(v => t.includes(v.toLowerCase())); })) return true;
  if (fresh.length) return null;
  // kilka stron: „nie ma” tylko, gdy lista idzie od najnowszych (malejące numery) — nowy wpis musiałby być na jej początku
  const ids = rows.map(r => Number(r.id || r.delId));
  return (Number(data.pages) || 1) <= 1 || (ids.length > 1 && ids.every((v, i) => v > 0 && (!i || v < ids[i - 1]))) ? false : null;
}
export const rowIds = d => (d && Array.isArray(d.rows) ? new Set(d.rows.map(r => String(r.id || r.delId || ''))) : null);

/** read(req): zwykłe native:read / podgląd. req: nieudane żądanie, r: jego odpowiedź, o.known: numery wierszy sprzed dodania. → odpowiedź jak z serwera. */
export async function checkNative(read, req, r, o = {}) {
  const list = async () => { const x = await read({ op: 'read', screen: req.screen, view: 'list', query: req.query || {} }); return x && x.ok ? x.data : null; };
  const look = {
    save: async () => { const x = await read({ op: 'read', screen: req.screen, view: 'record', id: req.id, ...(req.query ? { query: req.query } : {}) }); return x && x.ok ? changesLanded(x.data.fields, req.changes, req.expect) : null; },
    delete: async () => { const x = await read({ ...req, op: 'delete', dryRun: true }); return x && x.ok ? false : x && x.code === 'not_found' ? true : null; },
    create: async () => { const d = await list(); return d ? rowLanded(d, o.known, req.values) : null; },
    bulk: async () => { const d = await list(); if (!d) return null; const left = d.rows.filter(x => (req.refs || []).includes(x.bulkRef)).length; return left === 0 ? true : left === req.refs.length ? false : null; },
  }[req.op];
  if (!look) return r;
  flash('', MSG_CHECKING);
  const s = await lookTwice(look, o);
  if (s === 'saved') return { ok: true, data: { changed: true, done: true, deleted: true, verified: true, settled: true, count: (req.refs || []).length, diff: [], notices: [], mismatches: [] } };
  if (s === 'unknown') return r;
  if (req.op === 'create' || req.op === 'bulk') allowRepeat('native:' + req.op);
  return { ok: false, code: 'not_saved', error: 'nic się nie zapisało (sprawdziliśmy to w Selly) — spróbuj ponownie.' };
}
