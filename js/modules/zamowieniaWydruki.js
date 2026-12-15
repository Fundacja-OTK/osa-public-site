// Wydruki zamówienia w Selly — budowanie linków (tylko GET, nic nie zapisuje).
// Trasy wydruków odkrywa Strażnik na karcie próbnego zamówienia (przyciski / linki „Drukuj …” → guard_routes, rodzaj 'print';
// akcja orders:printRoutes). Tabela niżej to zapas na czas, gdy Strażnik jeszcze ich nie zna (route: null = link do karty w Selly). Nie zgadujemy.
export const PRINT_DOCS = [
  { key: 'order', label: 'Drukuj zamówienie', desc: 'potwierdzenie zamówienia', route: null, idParam: null },
  { key: 'shipping', label: 'Drukuj list przewozowy', desc: 'list przewozowy', route: null, idParam: null },
  { key: 'warehouse', label: 'Drukuj do magazynu', desc: 'dokument do magazynu / kompletacji', route: null, idParam: null },
];
const ROUTE_OK = /^zamowienia\.[a-zA-Z][a-zA-Z0-9]{0,40}$/, PARAM_OK = /^[a-z][a-z_]{0,20}$/, ADM_OK = /^https:\/\/[^\s?#]+$/;

/** Adres administracyjny Selly z adresu karty zamówienia (bez zapytania). */
export const adminBase = sellyUrl => { const m = /^(https:\/\/[^\s?#]+)\?/.exec(String(sellyUrl || '')); return m ? m[1] : ''; };

/** Link do dokumentu albo '' (nieznana trasa, zły numer, zły adres). Numer = same cyfry; trasa i parametr z listy dozwolonych kształtów. */
export function printHref(base, doc, id) {
  const sid = String(id == null ? '' : id).trim();
  if (!doc || !doc.route || !doc.idParam || !/^\d{1,12}$/.test(sid)) return '';
  if (!ROUTE_OK.test(doc.route) || !PARAM_OK.test(doc.idParam) || !ADM_OK.test(String(base || ''))) return '';
  return base + '?a=' + doc.route + '&' + doc.idParam + '=' + sid;
}

/** Linki do wielu zamówień naraz (maks. 20; tylko znane trasy). → [{ id, href }] */
export function printBatch(base, doc, ids) {
  const out = [], seen = new Set();
  for (const id of ids || []) { const h = printHref(base, doc, id); if (h && !seen.has(h)) { seen.add(h); out.push({ id: String(id), href: h }); if (out.length >= 20) break; } }
  return out;
}

const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const LABEL_OK = s => typeof s === 'string' && s.length <= 60 && /^Drukuj/.test(s);

/**
 * Tabela wydruków z tras odkrytych przez Strażnika (orders:printRoutes → [{ route, idParam, label }]):
 * pozycja zapasowa o tej samej etykiecie dostaje trasę; nieznane etykiety dochodzą jako nowe pozycje. Kształty spoza allowlisty są pomijane.
 */
export function mergePrintRoutes(found) {
  const docs = PRINT_DOCS.map(d => ({ ...d })), list = Array.isArray(found) ? found.slice(0, 10) : [];
  for (const f of list) {
    if (!f || !ROUTE_OK.test(String(f.route || '')) || !PARAM_OK.test(String(f.idParam || '')) || !LABEL_OK(f.label)) continue;
    if (docs.some(d => d.route === f.route)) continue;
    const d = docs.find(x => !x.route && norm(x.label) === norm(f.label));
    if (d) { d.route = f.route; d.idParam = f.idParam; continue; }
    docs.push({ key: 'r_' + f.route.slice(11), label: f.label, desc: 'wydruk Selly', route: f.route, idParam: f.idParam });
  }
  return docs;
}

let loaded = null;
/** Tabela wydruków (raz na sesję strony): trasy od serwera albo — przy błędzie / braku — sama tabela zapasowa. apiFn = core/client.js api. */
export function loadPrintDocs(apiFn) {
  if (!loaded) loaded = Promise.resolve().then(() => apiFn('orders:printRoutes', {})).then(r => mergePrintRoutes(r && r.routes)).catch(() => { loaded = null; return PRINT_DOCS; });
  return loaded;
}
