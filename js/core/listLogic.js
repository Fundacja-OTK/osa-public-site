// Czysta logika wspólnej listy (core/listView.js): stan ↔ adres, sortowanie, stronicowanie, zaznaczenie.
// Bez DOM i bez importów (matchQuery dostaje dopasowywacz z ui.js) — testy: tests/unit/listView.test.js. Opis API: docs/list-view.md.

export const isEmptyVal = v => v == null || (typeof v === 'string' && v.trim() === '');
const str = v => (v == null ? '' : String(v));
export const normText = s => str(s).toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Klucz sortowania kolumny: `sort: true` = klucz kolumny, napis = własny klucz, brak = kolumna bez sortowania. */
export const sortKeyOf = c => (c.sort === true ? c.key : typeof c.sort === 'string' ? c.sort : '');
/** Pierwszy kierunek po kliknięciu nowej kolumny (CLAUDE.md): liczby malejąco, tekst rosnąco; `firstDir` nadpisuje (np. daty). */
export const firstDir = c => c.firstDir || (c.num ? 'desc' : 'asc');
/** Klik w nagłówek: ta sama kolumna → odwrócenie kolejności, inna → jej pierwszy kierunek. */
export function nextSort(col, cur) {
  const key = sortKeyOf(col) || col.key;
  if (cur && cur.sort === key) return { sort: key, dir: cur.dir === 'asc' ? 'desc' : 'asc' };
  return { sort: key, dir: firstDir(col) };
}

const toNum = v => (typeof v === 'number' ? v : Number(str(v).replace(/\s/g, '').replace(',', '.')));
let coll = null;
const collator = () => coll || (coll = new Intl.Collator('pl', { sensitivity: 'base', numeric: true }));

/**
 * Sortowanie (zwraca kopię, stabilne): puste wartości ZAWSZE na końcu (w obu kierunkach), liczby liczbowo,
 * tekst po polsku bez rozróżniania wielkości liter. o: { value: klucz | r => wartość, num, dir }.
 */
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

export const pageCount = (total, size) => Math.max(1, Math.ceil((Number(total) || 0) / (Number(size) || 1)));
export const clampPage = (page, total, size) => Math.min(Math.max(1, parseInt(page, 10) || 1), pageCount(total, size));
export const pageSlice = (rows, page, size) => rows.slice((page - 1) * size, page * size);

// ─── Stan ↔ adres ──────────────────────────────────────────────────────────────
// spec: { sorts: [{ key, num?, firstDir? }], defaultSort: { key, dir } | null, filters: [{ key, param? }], filterPrefix: '',
//         sizes: [25, 50, …], defaultSize, extra?: { read(get) → obj, write(state, URLSearchParams), clear: obj, active(state) → liczba } }
// Stan: { q, page, size, sort, dir, filters: { klucz: napis }, …pola z extra.read }
// Dane osobowe poza adresem: spec.memQ (fraza wyszukiwania) i filtry z `mem: true` żyją tylko w spec.mem (pamięć karty przeglądarki) —
// nie trafiają do adresu, historii przeglądarki, „Wróć do listy” ani zapisanych widoków. Wartość przyniesiona linkiem (np. #/lista?q=…) jest
// przyjmowana raz — listView zapamiętuje ją i od razu usuwa z adresu (inLink + history.replaceState).
const memOf = (spec, k) => str(spec.mem && spec.mem[k]);

const paramOf = (spec, f) => f.param || (spec.filterPrefix || '') + f.key;
export const defaultSizeOf = spec => spec.defaultSize || (spec.sizes && spec.sizes[0]) || 50;

/** Stan z adresu. get(k) → napis z zapytania; storedSize — zapamiętany wybór „Na stronie” (gdy adres go nie podaje). */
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

/** Stan → „?q=…&f_x=…&page=2&size=100&sort=…&dir=…” (tylko wartości różne od domyślnych; '' gdy nic). */
export function writeState(st, spec) {
  const p = new URLSearchParams();
  if (st.q && !spec.memQ) p.set('q', st.q);
  if (spec.extra) spec.extra.write(st, p);
  for (const f of spec.filters || []) { if (f.mem) continue; const v = st.filters && st.filters[f.key]; if (!isEmptyVal(v)) p.set(paramOf(spec, f), str(v)); }
  if (st.page > 1) p.set('page', String(st.page));
  if (st.size && st.size !== defaultSizeOf(spec)) p.set('size', String(st.size));
  const ds = spec.defaultSort;
  if (st.sort && (!ds || st.sort !== ds.key || st.dir !== ds.dir)) { p.set('sort', st.sort); p.set('dir', st.dir); }
  const s = p.toString();
  return s ? '?' + s : '';
}

/** Czy adres niesie wartości trzymane w pamięci (link z ?q= / filtrem `mem`) — wtedy trzeba je zapamiętać i usunąć z adresu. */
export function inLink(get, spec) {
  return !!((spec.memQ && str(get('q'))) || (spec.filters || []).some(f => f.mem && str(get(paramOf(spec, f)))));
}
/** Zapamiętuje w spec.mem wartości trzymane poza adresem (spec.memQ, filtry `mem`) — wołać przed zapisem stanu do adresu. */
export function keepMem(st, spec) {
  if (!spec.mem) return;
  if (spec.memQ) spec.mem.q = str(st.q);
  for (const f of spec.filters || []) if (f.mem) spec.mem[f.key] = isEmptyVal(st.filters && st.filters[f.key]) ? '' : str(st.filters[f.key]);
}

/** Zmiana stanu: każda zmiana poza samą stroną wraca na stronę 1; `filters` w patch zastępuje cały obiekt filtrów. */
export function patchState(st, patch) {
  const n = { ...st, ...patch, filters: patch.filters ? { ...patch.filters } : { ...(st.filters || {}) } };
  if (!('page' in patch)) n.page = 1;
  return n;
}
/** Stan „bez wyszukiwania i filtrów” (sortowanie i rozmiar strony zostają). */
export const clearedState = (st, spec) => patchState(st, { q: '', filters: {}, ...((spec.extra && spec.extra.clear) || {}) });
/** Liczba aktywnych filtrów z panelu (bez wyszukiwania). */
export const activeFilters = st => Object.values(st.filters || {}).filter(v => !isEmptyVal(v)).length;
/** Czy lista jest zawężona (wyszukiwanie, filtry albo filtry modułu z extra.active). */
export const isFiltered = (st, spec) => !!st.q || activeFilters(st) > 0 || !!(spec.extra && spec.extra.active && spec.extra.active(st));

// ─── Zaznaczenie (Map / Set id → wiersz; przetrwa zmianę strony) ─────────────────

/** Usuwa z zaznaczenia id spoza `ids` (np. po zawężeniu listy wczytanej w całości). Zwraca liczbę usuniętych. */
export function pruneSelection(sel, ids) {
  const keep = new Set([...ids].map(String));
  let n = 0;
  for (const k of [...sel.keys()]) if (!keep.has(String(k))) { sel.delete(k); n++; }
  return n;
}
/** Podsumowanie dla paska i pola „zaznacz stronę”: n, ile na tej stronie, ile z innych stron, all / some (stan pola). */
export function selectionInfo(sel, pageIds) {
  const ids = [...pageIds].map(String);
  const onPage = ids.filter(id => sel.has(id)).length;
  return { n: sel.size, onPage, off: sel.size - onPage, all: ids.length > 0 && onPage === ids.length, some: onPage > 0 && onPage < ids.length };
}

/** Wyszukiwanie po stronie przeglądarki (lista wczytana w całości): składnia z shared/searchSyntax.js (blok w ui.js; matchSearch podaje wołający) (`*`, `.`, `+`, cudzysłów; frazę ze spacją pasuje w całości). */
export function matchQuery(row, q, fields, matchSearch) {
  const vals = typeof fields === 'function' ? fields(row) : fields.map(f => row[f]);
  return matchSearch(vals.map(str), q);
}

/** Indeksy wierszy między dwoma kliknięciami włącznie (Shift + klik w pole wyboru), rosnąco. */
export function rangeBetween(a, b) {
  const lo = Math.min(a, b), hi = Math.max(a, b), out = [];
  for (let i = lo; i <= hi; i++) out.push(i);
  return out;
}

/** Kontrolka paska trafiająca pod „Więcej ▾” na węższym ekranie: oznaczona `data-more` albo menu „Eksport” (id `…Export`). */
export const isMoreAction = (id, label, flag) => flag === '1' || (flag !== '0' && (/Export$/.test(str(id)) || /^\s*Eksport\b/.test(str(label))));
/** „Więcej ▾” ma sens dopiero od dwóch schowanych kontrolek (jedna zostaje w pasku). */
export const useMore = n => n >= 2;

// ─── Zapisane widoki listy (listViewsMenu w core/listView.js): logika bez DOM ──────────────
export const VIEWS_MAX = 20, VIEW_NAME_MAX = 40;
/** Parametry adresu do porównania: bez numeru i rozmiaru strony, (opcjonalnie) bez `q`, w stałej kolejności. */
export const normQs = (qs, dropQ) => String(qs || '').replace(/^[?#]+/, '').split('&').filter(x => x && !/^(page|size)=/.test(x) && !(dropQ && /^q=/.test(x))).sort().join('&');
/** Parametry bieżącego widoku z adresu listy (`#/trasa?…`) — w kolejności adresu. */
export function qsOfHref(href, dropQ) {
  const h = String(href || ''), i = h.indexOf('?');
  return i < 0 ? '' : h.slice(i + 1).split('&').filter(x => x && !/^(page|size)=/.test(x) && !(dropQ && /^q=/.test(x))).join('&');
}
/** Odczyt zapisu z localStorage: zepsuty JSON / obce kształty → [] ; maks. 20; bez `#` w adresie; z `dropQ` wycina stare `q`. */
export function parseViews(raw, dropQ) {
  let v; try { v = JSON.parse(raw || '[]'); } catch (e) { return []; }
  if (!Array.isArray(v)) return [];
  return v.filter(x => x && typeof x.name === 'string' && x.name.trim() && typeof x.qs === 'string' && !x.qs.includes('#'))
    .map(x => ({ name: x.name.slice(0, VIEW_NAME_MAX), qs: dropQ ? qsOfHref('?' + x.qs, true) : x.qs })).slice(0, VIEWS_MAX);
}
/** Dopisanie widoku na początek; ta sama nazwa = nadpisanie; limit 20 (najstarsze odpadają). */
export function upsertView(list, name, qs) {
  const nm = String(name || '').trim().slice(0, VIEW_NAME_MAX);
  if (!nm) return list;
  return [{ name: nm, qs }].concat(list.filter(v => v.name !== nm)).slice(0, VIEWS_MAX);
}
