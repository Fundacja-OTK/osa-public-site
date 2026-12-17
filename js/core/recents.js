// „Ostatnie”: ostatnio otwarte miejsca (ekrany i konkretne rekordy), najnowsze pierwsze, w localStorage tej przeglądarki.
// Przechowujemy tylko to, co i tak widać w panelu: nazwę ekranu, numer zamówienia, nazwę klienta / produktu (bez e-maili i telefonów).

export const RECENT_KEY = 'osa-recent';
export const RECENT_MAX = 8;
export const RECENT_DAYS = 7;   // starsze wpisy wypadają same — lista nie rośnie w nieskończoność
export const TYPES = {
  screen: { icon: 'sliders', name: 'Ekran' },
  order: { route: 'zamowienia', icon: 'bag', name: 'Zamówienie' },
  client: { route: 'klienci', icon: 'user', name: 'Klient' },
  product: { route: 'produkty', icon: 'box', name: 'Produkt' },
};

const keyOf = e => e.t + ':' + e.id;
/** Adres (hash) wpisu. */
export function hashOf(e) {
  if (e.t === 'screen') return '#/' + (e.path || e.id);
  return '#/' + TYPES[e.t].route + '/' + encodeURIComponent(e.id);
}

const REC_TYPE = { zamowienia: 'order', klienci: 'client', produkty: 'product' };
/** Tytuł karty rekordu do nagłówka strony (okruszki „Zamówienia › Zamówienie 101/2026”): z „Ostatnich”, gdy karta już się wczytała; '' gdy to nie karta rekordu. */
export function recordTitle(modId, parts, list) {
  const t = REC_TYPE[modId], id = parts && parts[0];
  if (!t || !id) return '';
  const e = (list || []).find(x => x && x.t === t && String(x.id) === String(id));
  if (!e || !e.label) return '';
  return t === 'order' ? 'Zamówienie ' + e.label : e.label;
}

/**
 * Tytuł karty przeglądarki: ekran + rekord. Klient: tylko „Klient nr N” (nazwisko nie trafia do historii przeglądarki,
 * której wylogowanie nie czyści). `screenTitle` — tytuł ekranu, gdy to nie karta rekordu. Do 80 znaków.
 */
export function tabTitle(modId, parts, list, screenTitle) {
  const id = parts && parts[0];
  const own = modId === 'klienci' ? (id && /^\d{1,12}$/.test(String(id)) ? 'Klient nr ' + id : '') : recordTitle(modId, parts, list);
  const base = own || String(screenTitle || '').trim();
  const t = base ? base + ' — Panel OSA' : 'Panel OSA';
  return t.length > 80 ? t.slice(0, 79) + '…' : t;
}

/** Nowa lista po wejściu w `entry` { t, id, label, path? } — bez duplikatów, najnowszy pierwszy, max `max`. */
export function addRecent(list, entry, max, now) {
  if (!entry || !TYPES[entry.t] || entry.id == null || entry.id === '') return list || [];
  const e = { t: entry.t, id: String(entry.id), label: String(entry.label || entry.id).slice(0, 80), ts: now || Date.now() };
  if (entry.path) e.path = String(entry.path);
  return [e, ...(list || []).filter(x => keyOf(x) !== keyOf(e))].slice(0, max || RECENT_MAX);
}

/** Tylko poprawne i świeże (≤ RECENT_DAYS dni; wpisy bez czasu — z dawnej wersji — liczą się jako świeże raz). */
export const fresh = (l, now) => (Array.isArray(l) ? l.filter(e => e && TYPES[e.t] && e.id != null && (!e.ts || (now || Date.now()) - e.ts <= RECENT_DAYS * 864e5)).slice(0, RECENT_MAX) : []);
const sane = l => fresh(l);

function ls() { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch (e) { return null; } }

export function loadRecents(storage) {
  try { const s = storage || ls(); return s ? sane(JSON.parse(s.getItem(RECENT_KEY) || '[]')) : []; } catch (e) { return []; }
}
export function saveRecents(list, storage) { try { const s = storage || ls(); if (s) s.setItem(RECENT_KEY, JSON.stringify(list)); } catch (e) { /* brak zapisu — lista tylko na tę sesję */ } }

function changed() { try { if (typeof window !== 'undefined') window.dispatchEvent(new Event('osa-recents')); } catch (e) { /* bez okna */ } }

/** Zapisuje wejście (ekran albo rekord) i powiadamia menu boczne. */
export function noteVisit(entry, storage) { saveRecents(addRecent(loadRecents(storage), entry), storage); changed(); }
export function clearRecents(storage) { saveRecents([], storage); changed(); }

export const RECENT_OWNER_KEY = 'osa-recent-who';
/**
 * „Ostatnie” należą do jednego loginu: lista zawiera nazwy klientów i numery zamówień, więc po zalogowaniu INNEGO konta w tej samej przeglądarce
 * (wspólny komputer, konto bez dostępu do Klientów) jest czyszczona. Wołane po starcie panelu z loginem z serwera. → true, gdy wyczyszczono.
 */
export function bindRecents(login, storage) {
  const who = String(login || '').trim().toLowerCase();
  if (!who) return false;
  try {
    const s = storage || ls(); if (!s) return false;
    const prev = s.getItem(RECENT_OWNER_KEY);
    if (prev === who) return false;
    const had = !!s.getItem(RECENT_KEY) && s.getItem(RECENT_KEY) !== '[]';
    // wpisy bez właściciela (sprzed tej zmiany) też znikają — nie wiadomo, czyje są
    s.setItem(RECENT_KEY, '[]'); s.setItem(RECENT_OWNER_KEY, who);
    if (had) changed();
    return had;
  } catch (e) { return false; }
}
/** Wylogowanie: lista znika z przeglądarki razem z sesją. */
export function forgetRecents(storage) {
  try { const s = storage || ls(); if (s) { s.removeItem(RECENT_KEY); s.removeItem(RECENT_OWNER_KEY); } } catch (e) { /* brak magazynu */ }
}

// Numer zamówienia w wyszukiwarce (lustro panel/worker/src/lib/orderNumber.js): „1021”, „1021/2026”, „#1021”.
export function parseOrderQuery(q) {
  const m = /^#?\s*(\d{1,9})\s*(?:\/\s*(\d{4}))?$/.exec(String(q == null ? '' : q).trim());
  return m ? { num: String(Number(m[1])), year: m[2] ? Number(m[2]) : null } : null;
}

/** Komunikat po przejściu do zamówienia z poprzedniego roku (numeracja w bieżącym roku jeszcze tam nie doszła); '' gdy nie dotyczy. */
export function yearNote(res) {
  return res && res.found && res.fallback ? res.number + ' — w tym roku jeszcze nie ma nr ' + res.num : '';
}

// ─── Powrót do listy (dawniej core/listBack.js; tu, żeby nie dokładać pliku przy otwarciu ekranu) ───
// „← Wróć do listy” pamiętające listę: ostatni adres listy modułu w sessionStorage (per karta, ginie z kartą i przy wylogowaniu).
// Czysta logika bez DOM; adres sprawdzany przy odczycie (musi zaczynać się od #/<moduł>), więc obcy wpis nie przekieruje nigdzie indziej.
export const LISTBACK_KEY = 'osa-listback';
const ss = () => { try { return typeof sessionStorage !== 'undefined' ? sessionStorage : null; } catch (e) { return null; } };
const okHash = (modId, h) => typeof h === 'string' && /^[a-z0-9-]+$/.test(modId || '') && h.length <= 600 && (h === '#/' + modId || h.startsWith('#/' + modId + '?'));
function readAll(s) { try { const o = JSON.parse(s.getItem(LISTBACK_KEY) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }

/** Zapamiętuje adres listy modułu (tylko adres samej listy, nie karty rekordu). */
export function rememberList(modId, hash, storage) {
  if (!okHash(modId, hash)) return;
  try { const s = storage || ss(); if (!s) return; const o = readAll(s); if (o[modId] === hash) return; o[modId] = hash; s.setItem(LISTBACK_KEY, JSON.stringify(o)); } catch (e) { /* brak magazynu */ }
}
/** Ostatni adres listy modułu albo '' (brak / obcy / zepsuty wpis). */
export function listHashOf(modId, storage) {
  try { const s = storage || ss(); if (!s) return ''; const h = readAll(s)[modId]; return okHash(modId, h) ? h : ''; } catch (e) { return ''; }
}
export function forgetLists(storage) { try { const s = storage || ss(); if (s) s.removeItem(LISTBACK_KEY); } catch (e) { /* brak magazynu */ } }

const NOT_FILTER = new Set(['page', 'size', 'sort', 'dir']);
/** Liczba ustawionych filtrów w adresie listy (wyszukiwanie liczy się; strona, rozmiar i sortowanie — nie) i numer strony (1 = brak). */
export function listInfo(hash) {
  const qs = String(hash || '').split('?')[1] || '';
  let filters = 0, page = 1;
  for (const [k, v] of new URLSearchParams(qs)) { if (k === 'page') page = Math.max(1, parseInt(v, 10) || 1); else if (!NOT_FILTER.has(k) && String(v).trim() !== '') filters++; }
  return { filters, page };
}
const filtr = n => n === 1 ? '1 filtr' : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? n + ' filtry' : n + ' filtrów');
/** „Zamówienia · 2 filtry · str. 2”; sam tytuł, gdy lista domyślna. */
export function backLabel(title, hash, filterCount) {
  const i = listInfo(hash), n = typeof filterCount === 'number' ? filterCount : i.filters;
  return [title, ...(n > 0 ? [filtr(n)] : []), ...(i.page > 1 ? ['str. ' + i.page] : [])].join(' · ');
}
