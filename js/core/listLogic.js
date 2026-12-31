


export const isEmptyVal = v => v == null || (typeof v === 'string' && v.trim() === '');
const str = v => (v == null ? '' : String(v));
export const normText = s => str(s).toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '');





export function sumScope(d) {
  const what = 'Suma wartości (po rabatach i kuponach, z dostawą i dopłatą za płatność) ';
  if (!d || !d.window) return { label: 'Razem dla bieżących filtrów (wszystkie strony): ', tip: what + 'wszystkich zamówień pasujących do bieżących filtrów i wyszukiwania, ze wszystkich stron — nie tylko widocznej strony' };
  const since = d.window.slice(8, 10) + '.' + d.window.slice(5, 7) + '.' + d.window.slice(0, 4);
  return { label: 'Razem od ' + since + (d.partial ? ' (tylko pobrane zamówienia)' : '') + ', serwer zapasowy: ',
    tip: what + 'zamówień złożonych od ' + since + ' i pasujących do filtrów. Serwer zapasowy nie widzi starszych zamówień' + (d.partial ? ', a w tym okresie było ich więcej, niż może pobrać — suma jest ZANIŻONA' : '') + '.' };
}

 
export const sortKeyOf = c => (c.sort === true ? c.key : typeof c.sort === 'string' ? c.sort : '');
 
export const firstDir = c => c.firstDir || (c.num ? 'desc' : 'asc');
 
export function nextSort(col, cur) {
  const key = sortKeyOf(col) || col.key;
  if (cur && cur.sort === key) return { sort: key, dir: cur.dir === 'asc' ? 'desc' : 'asc' };
  return { sort: key, dir: firstDir(col) };
}

const toNum = v => (typeof v === 'number' ? v : Number(str(v).replace(/\s/g, '').replace(',', '.')));
let coll = null;
const collator = () => coll || (coll = new Intl.Collator('pl', { sensitivity: 'base', numeric: true }));





export function sortRows(rows, o) {
  const get = typeof o.value === 'function' ? o.value : r => r[o.value];
  const m = o.dir === 'desc' ? -1 : 1;
  return rows.map((r, i) => ({ r, i, v: get(r) })).sort((x, y) => {
    const ex = isEmptyVal(x.v), ey = isEmptyVal(y.v);
    if (ex || ey) return ex && ey ? x.i - y.i : ex ? 1 : -1;
    let c = o.num ? toNum(x.v) - toNum(y.v) : NaN;
    if (Number.isNaN(c)) c = collator().compare(str(x.v), str(y.v));
    return c * m || x.i - y.i;
  }).map(x => x.r);
}





export function localSortOf(cols, key) {
  if (!key) return null;
  for (const c of cols || []) {
    if (sortKeyOf(c) === key) return { value: c.value || c.key, num: !!c.num };
    const x = (c.sorts || []).find(s => s.sort === key);
    if (x) return { value: x.value || x.sort, num: !!x.num };
  }
  return null;
}
 
export const textOf = v => str(typeof v === 'function' ? v() : v);

 
export const headSelects = (sel, ids) => !selectionInfo(sel, ids).all;




export const keepOnReturn = (shown, { key, now, mark, maxAgeMs }) => !!shown && shown.key === key && shown.mark === mark && now >= shown.at && now - shown.at < maxAgeMs;
 
export const chunkLimit = (limit, chunk, sameView) => (sameView && limit > 0 ? limit : chunk);

export const pageCount = (total, size) => Math.max(1, Math.ceil((Number(total) || 0) / (Number(size) || 1)));
export const clampPage = (page, total, size) => Math.min(Math.max(1, parseInt(page, 10) || 1), pageCount(total, size));
export const pageSlice = (rows, page, size) => rows.slice((page - 1) * size, page * size);








const memOf = (spec, k) => str(spec.mem && spec.mem[k]);
 
const hidesQ = (spec, q) => !!q && (typeof spec.memQ === 'function' ? !!spec.memQ(q) : !!spec.memQ);

const paramOf = (spec, f) => f.param || (spec.filterPrefix || '') + f.key;
export const defaultSizeOf = spec => spec.defaultSize || (spec.sizes && spec.sizes[0]) || 50;

 
export function readState(get, spec, storedSize) {
  const g = k => str(get(k));
  const sorts = spec.sorts || [], ds = spec.defaultSort || null;
  const col = sorts.find(c => c.key === g('sort'));
  const sort = col ? col.key : ds ? ds.key : '';
  const dq = g('dir');
  const scol = sorts.find(c => c.key === sort);
  const dir = dq === 'asc' || dq === 'desc' ? dq : ds && sort === ds.key ? ds.dir : scol ? firstDir(scol) : 'asc';
  const filters = {};
  for (const f of spec.filters || []) { const v = f.mem ? (g(paramOf(spec, f)) || memOf(spec, f.key)) : g(paramOf(spec, f)); if (v !== '') filters[f.key] = v; }
  const sizes = spec.sizes || [], qs = parseInt(g('size'), 10);
  const size = sizes.includes(qs) ? qs : sizes.includes(storedSize) ? storedSize : defaultSizeOf(spec);
  return { q: spec.memQ ? (g('q') || memOf(spec, 'q')) : g('q'), page: Math.max(1, parseInt(g('page'), 10) || 1), size, sort, dir, filters, ...(spec.extra ? spec.extra.read(g) : {}) };
}

 
export function writeState(st, spec) {
  const p = new URLSearchParams();
  if (st.q && !hidesQ(spec, st.q)) p.set('q', st.q);
  if (spec.extra) spec.extra.write(st, p);
  for (const f of spec.filters || []) { if (f.mem) continue; const v = st.filters && st.filters[f.key]; if (!isEmptyVal(v)) p.set(paramOf(spec, f), str(v)); }
  if (st.page > 1) p.set('page', String(st.page));
  if (st.size && st.size !== defaultSizeOf(spec)) p.set('size', String(st.size));
  const ds = spec.defaultSort;
  if (st.sort && (!ds || st.sort !== ds.key || st.dir !== ds.dir)) { p.set('sort', st.sort); p.set('dir', st.dir); }
  const s = p.toString();
  return s ? '?' + s : '';
}

 
export function inLink(get, spec) {
  return !!(hidesQ(spec, str(get('q'))) || (spec.filters || []).some(f => f.mem && str(get(paramOf(spec, f)))));
}
 
export function dropMem(query, spec) {
  if (!query || !query.delete) return;
  if (spec.memQ) query.delete('q');
  for (const f of spec.filters || []) if (f.mem) query.delete(paramOf(spec, f));
}
 
export function keepMem(st, spec) {
  if (!spec.mem) return;
  if (spec.memQ) spec.mem.q = hidesQ(spec, str(st.q)) ? str(st.q) : '';
  for (const f of spec.filters || []) if (f.mem) spec.mem[f.key] = isEmptyVal(st.filters && st.filters[f.key]) ? '' : str(st.filters[f.key]);
}

 
export function patchState(st, patch) {
  const n = { ...st, ...patch, filters: patch.filters ? { ...patch.filters } : { ...(st.filters || {}) } };
  if (!('page' in patch)) n.page = 1;
  return n;
}
 
export const clearedState = (st, spec) => patchState(st, { q: '', filters: {}, ...((spec.extra && spec.extra.clear) || {}) });
 
export const activeFilters = st => Object.values(st.filters || {}).filter(v => !isEmptyVal(v)).length;
 
export const isFiltered = (st, spec) => !!st.q || activeFilters(st) > 0 || !!(spec.extra && spec.extra.active && spec.extra.active(st));



 
export function pruneSelection(sel, ids) {
  const keep = new Set([...ids].map(String));
  let n = 0;
  for (const k of [...sel.keys()]) if (!keep.has(String(k))) { sel.delete(k); n++; }
  return n;
}
 
export function selectionInfo(sel, pageIds) {
  const ids = [...pageIds].map(String);
  const onPage = ids.filter(id => sel.has(id)).length;
  return { n: sel.size, onPage, off: sel.size - onPage, all: ids.length > 0 && onPage === ids.length, some: onPage > 0 && onPage < ids.length };
}

 
export function matchQuery(row, q, fields, matchSearch) {
  const vals = typeof fields === 'function' ? fields(row) : fields.map(f => row[f]);
  return matchSearch(vals.map(str), q);
}


 
export const asList = v => [v].flat(Infinity).filter(x => x != null && x !== false && x !== '');
export const LIST_SLOTS = ['top', 'intro', 'below', 'actions', 'headActions', 'panelNodes'];
const kindOf = v => (v === null ? 'null' : v === undefined ? 'brak' : typeof v === 'function' ? 'funkcja' : Array.isArray(v) ? 'tablica' : typeof v === 'object' ? 'obiekt' : typeof v === 'string' ? 'tekst' : typeof v === 'number' ? 'liczba' : typeof v);





export function listConfig(o0, isNode) {

  const o = Object.defineProperties({}, Object.getOwnPropertyDescriptors(o0 || {})), put = (k, value) => Object.defineProperty(o, k, { value, writable: true, enumerable: true, configurable: true });
  const name = 'listView „' + (o.id || 'bez id') + '”: ', problems = [], missing = [];
  for (const k of LIST_SLOTS) {
    if (k === 'below' && typeof o[k] === 'function') continue;
    const all = asList(o[k]), bad = all.filter(x => !isNode(x) && typeof x !== 'string' && typeof x !== 'number');
    if (bad.length) problems.push(name + '`' + k + '` przyjmuje węzeł, tekst albo ich tablicę' + (k === 'below' ? ' lub funkcję' : '') + ', a jest: ' + [...new Set(bad.map(kindOf))].join(', ') + ' — pominięto');
    put(k, all.filter(x => !bad.includes(x)));
  }
  if (o.filters != null && !Array.isArray(o.filters)) { problems.push(name + '`filters` musi być tablicą, a jest: ' + kindOf(o.filters) + ' — pominięto'); put('filters', []); }
  const cols = Array.isArray(o.columns) ? o.columns : [], good = cols.filter(c => c && typeof c === 'object');
  if (good.length < cols.length) problems.push(name + '`columns` zawiera ' + (cols.length - good.length) + ' × coś innego niż opis kolumny — pominięto');
  if (!o.id || typeof o.id !== 'string') missing.push('`id` (tekst, prefiks identyfikatorów)');
  if (!good.length) missing.push('`columns` (niepusta tablica kolumn, a jest: ' + kindOf(o.columns) + ')');
  if (typeof o.load !== 'function' && !(o.source && typeof o.source.params === 'function')) missing.push('`load` (funkcja) albo `source` ({ action, params })');
  put('columns', good);
  return { o, problems, fatal: missing.length ? name + 'brak ' + missing.join('; ') : '' };
}

 
export function rangeBetween(a, b) {
  const lo = Math.min(a, b), hi = Math.max(a, b), out = [];
  for (let i = lo; i <= hi; i++) out.push(i);
  return out;
}

 
export const isMoreAction = (id, label, flag) => flag === '1' || (flag !== '0' && (/Export$/.test(str(id)) || /^\s*Eksport\b/.test(str(label))));
 
export const useMore = n => n >= 2;


export const VIEWS_MAX = 20, VIEW_NAME_MAX = 40;
 
export const normQs = (qs, dropQ) => String(qs || '').replace(/^[?#]+/, '').split('&').filter(x => x && !/^(page|size)=/.test(x) && !(dropQ && /^q=/.test(x))).sort().join('&');
 
export function qsOfHref(href, dropQ) {
  const h = String(href || ''), i = h.indexOf('?');
  return i < 0 ? '' : h.slice(i + 1).split('&').filter(x => x && !/^(page|size)=/.test(x) && !(dropQ && /^q=/.test(x))).join('&');
}
 
export function parseViews(raw, dropQ) {
  let v; try { v = JSON.parse(raw || '[]'); } catch (e) { return []; }
  if (!Array.isArray(v)) return [];
  return v.filter(x => x && typeof x.name === 'string' && x.name.trim() && typeof x.qs === 'string' && !x.qs.includes('#'))
    .map(x => ({ name: x.name.slice(0, VIEW_NAME_MAX), qs: dropQ ? qsOfHref('?' + x.qs, true) : x.qs })).slice(0, VIEWS_MAX);
}
 
export function upsertView(list, name, qs) {
  const nm = String(name || '').trim().slice(0, VIEW_NAME_MAX);
  if (!nm) return list;
  return [{ name: nm, qs }].concat(list.filter(v => v.name !== nm)).slice(0, VIEWS_MAX);
}
//osa:hb3f26b9b76c8
