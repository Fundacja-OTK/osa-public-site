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

/** Tytuł karty rekordu, zanim przyjdą dane („Zamówienie”): okruszek i nagłówek są od razu na miejscu, więc treść nie podskakuje po wczytaniu. */
export const pendingTitle = (modId, parts) => (REC_TYPE[modId] && parts && /^\d{1,12}$/.test(String(parts[0] || '')) ? TYPES[REC_TYPE[modId]].name : '');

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

// ─── Fraza przekazana liście poza adresem (dane osób: NIP, e-mail) — tylko pamięć karty, odbiera ją listView przy wejściu na trasę ───
const handed = new Map();
export const handQ = (route, q) => { handed.set(route, String(q)); };
export const takeQ = route => { const q = handed.get(route) || ''; handed.delete(route); return q; };

// ─── Frazy list z danymi osób ───
// (w tym pliku, a nie osobnym: każdy ekran z listą i tak go wczytuje — bez dodatkowego żądania)
// Pamięć fraz list z danymi osób (listView: memQ, filtry `mem`) — KIEDY fraza wraca, skoro nie ma jej w adresie.
// Fraza należy do jednego wpisu historii przeglądarki. We wpisie (history.state.lvm) jest tylko losowy znacznik; sama fraza zostaje w pamięci karty,
// więc nie trafia do adresu, historii ani na dysk (F5 i zamknięcie karty ją kasują). Fraza wraca, gdy:
//   • ten sam wpis historii: Wstecz / Dalej w przeglądarce, ponowne pokazanie tego samego widoku;
//   • lista sama zmieniła swój adres (strona, sortowanie, filtr, zakładka w środku listy) — markOwn;
//   • powrót z karty rekordu tej listy linkiem „← Wróć do listy” (ten sam adres, a poprzedni ekran leży pod adresem listy).
// Każde inne wejście (kafel Pulpitu, menu, link, zakładka przeglądarki) zaczyna bez frazy — inaczej kafel „Nowe zamówienia (5)” pokazywałby pustą listę.
const SNAPS_MAX = 60;
const pathOf = h => String(h || '').split('?')[0];

/** env: { hash(), state(), setState(obj) } — wstrzykiwane w testach. */
export function createListMem(env) {
  const snaps = new Map(), last = new Map(), run = Math.random().toString(36).slice(2, 10);   // run: znaczniki sprzed F5 nie pasują do nowych
  let at = env.hash(), own = null, prev = '', menuTo = '', viaMenu = false, seq = 0;
  const filled = m => Object.values(m || {}).some(v => v);
  return {
    /** Lista zaraz sama przejdzie pod adres `hash` z frazami `mem` (bieżący wpis historii zachowuje swoje). */
    markOwn(key, hash, mem) { own = hash === env.hash() ? null : { key, hash, mem: { ...mem } }; },
    /** Kliknięto link menu bocznego (adres) albo inny ('') — menu to nowe wejście, nawet z karty rekordu. */
    clicked(hash) { menuTo = hash; },
    /**
     * Zmiana adresu. Bywa zgłoszona dopiero PO pokazaniu listy: nasłuchy na window Chrome wywołuje w kolejności rejestracji (także capture),
     * a router rejestruje się pierwszy — dlatego recall() sam rozpoznaje zmianę, o której jeszcze nie słyszał (at ≠ bieżący adres).
     */
    moved(from, to) { if (at !== to || from !== prev) { prev = from; viaMenu = !!menuTo && menuTo === to; } at = to; menuTo = ''; if (own && own.hash !== to) own = null; },
    /** Pamięć dla widoku listy `key` pokazywanego teraz: { q, … } albo {}. */
    recall(key) {
      const hash = env.hash(), o = own, st = env.state(), s = st && snaps.get(st.lvm), l = last.get(key);
      own = null;
      if (at !== hash) { prev = at; at = hash; viaMenu = !!menuTo && menuTo === hash; menuTo = ''; }
      if (o && o.key === key && o.hash === hash) return { ...o.mem };
      if (s && s.key === key) return { ...s.mem };
      if (l && l.hash === hash && !viaMenu && pathOf(prev).startsWith(pathOf(hash) + '/')) return { ...l.mem };
      return {};
    },
    /** Zapamiętuje frazy widoku `key` przy bieżącym wpisie historii. */
    remember(key, mem) {
      const hash = env.hash(), st = env.state() || {}, cur = snaps.get(st.lvm);
      own = null;
      last.set(key, { hash, mem: { ...mem } });
      if (cur && cur.key === key) { cur.mem = { ...mem }; return; }
      if (!filled(mem)) return;
      const token = run + (++seq);
      snaps.set(token, { key, mem: { ...mem } });
      if (snaps.size > SNAPS_MAX) snaps.delete(snaps.keys().next().value);
      env.setState({ ...st, lvm: token });
    },
  };
}

const web = typeof window !== 'undefined' && !!window.addEventListener && typeof history !== 'undefined' && typeof document !== 'undefined' && !!document.addEventListener;
export const listMem = createListMem(web
  ? { hash: () => location.hash, state: () => history.state, setState: s => { try { history.replaceState(s, '', location.href); } catch (e) { /* bez historii — fraza nie wróci */ } } }
  : { hash: () => '', state: () => null, setState: () => {} });
if (web) {
  document.addEventListener('click', ev => {
    const a = ev.target && ev.target.closest && ev.target.closest('a[href^="#"]');
    if (a) listMem.clicked(a.closest('#sidebar') ? a.getAttribute('href') : '');
  }, true);
  const h = u => { const i = String(u || '').indexOf('#'); return i < 0 ? '' : String(u).slice(i); };
  window.addEventListener('hashchange', ev => listMem.moved(h(ev.oldURL), h(ev.newURL)), true);
}
