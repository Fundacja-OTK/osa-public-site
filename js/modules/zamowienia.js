// Moduł „Zamówienia”: lista z filtrami i akcjami masowymi (#/zamowienia?status=..&page=..), szczegóły (#/zamowienia/<id>) i lista faktur (#/zamowienia/faktury).
// Lista = wspólny komponent core/listView.js (tabela, sortowanie, strony, zaznaczenie z dolnym paskiem, stan w adresie, świeżość).
// Dane i zapisy: backend Cloudflare (akcje orders:meta, orders:list, orders:get, orders:setStatus).
import { payState, payExport } from '../lib/payState.js?v=56c844f7';
import { PN } from '../lib/paymentNote.js?v=56c844f7';
import { itemsCell, commentsCell, commentColumns, deliveryTag, paymentTag, viewControls, normView, priceLevelName } from '../lib/orderCells.js?v=56c844f7';
import { applyPrefs, photoZoom } from '../lib/orderCells.js?v=56c844f7';
import { photoSrc } from '../core/photo.js?v=56c844f7';
import { gateWrite, el, plural, store, flash, menuButton, downloadXlsx, downloadCsv, tableMatrix, copyToClipboard, money, dateStr, fullName, cnt, isUnavailable, loadingBox, sellyLink, dl, fetchAllRows, multiSelect, dateRange, orderStatusTone, emptyState } from '../core/ui.js?v=56c844f7';
import { askConfirm } from '../core/confirm.js?v=56c844f7';
import { setStatusInChunks } from '../lib/statusBatch.js?v=56c844f7';
import { api, ctx } from '../core/client.js?v=56c844f7';
import { go, addLeaveGuard } from '../core/router.js?v=56c844f7';
import { noteVisit } from '../core/recents.js?v=56c844f7';
import { listHashOf, backLabel } from '../core/recents.js?v=56c844f7';
import { registerListKeys, noteRow } from '../core/shortcuts.js?v=56c844f7';
import { changedIds } from '../core/liveRefresh.js?v=56c844f7';
import { cachedRead, invalidate } from '../core/cache.js?v=56c844f7';
import { listView } from '../core/listView.js?v=56c844f7';
import { parseOrderQuery, yearNote } from '../core/recents.js?v=56c844f7';
import * as LL from '../core/listLogic.js?v=56c844f7';
import { buildOrderCard, neighborLinks, daysAgo } from './zamowieniaKarta.js?v=56c844f7';
import { loadPrintDocs, printBatch } from './zamowieniaWydruki.js?v=56c844f7';
import { createFilterUi, productFilter } from './zamowieniaFiltry.js?v=56c844f7';
import { FKEYS, EMPTY_F, EMPTY_P, readFilters, writeFilters, readProducts, writeProducts, productParams, filterParams, effectiveDateTo, clausesOf, anyFilter } from './zamFiltry.js?v=56c844f7';
import { readOsa, writeOsa, osaParams, osaActive, osaBar, osaBadges, osaExport, licenseExport, osaDetailPairs, applyBadgePrefs, OSA_CLEAR } from '../core/osa.js?v=56c844f7';

const SELLY_FALLBACK = 'https://takimarket.pl/adm/';
const PRINT_MAX = 20;   // „Drukuj kilka”: najwięcej kart przeglądarki naraz (printBatch też tnie do 20)
const SIZES = [25, 50, 100, 200];
const SIZE_STORE = 'osa-ord-size';
// Pola wyszukiwarki (klucze = allowlista SEARCH_FIELDS w worker/modules/orders.js); wybór w „Szukaj w ▾” idzie do serwera jako searchIn
const SEARCH_IN = [
  { key: 'number', label: 'numer zamówienia', tip: 'Numer zamówienia (np. 1308/2026). Sam numer w polu wyszukiwania pokazuje dokładnie to zamówienie.' },
  { key: 'email', label: 'e-mail', tip: 'Adres e-mail kupującego' },
  { key: 'phone', label: 'telefon', tip: 'Numer telefonu z zamówienia' },
  { key: 'name', label: 'imię, nazwisko, firma', tip: 'Imię i nazwisko z faktury i z adresu wysyłki oraz nazwa firmy' },
  { key: 'city', label: 'miasto', tip: 'Miasto z adresu wysyłki' },
  { key: 'tracking', label: 'nr przesyłki', tip: 'Numer listu przewozowego' },
  { key: 'comments', label: 'komentarze i uwagi', tip: 'Komentarz klienta, uwaga wewnętrzna i notatki dla grup administratorów' },
  { key: 'nip', label: 'NIP', tip: 'NIP z danych do faktury i wysyłki (myślniki i spacje bez znaczenia). Razem z innymi polami — pełne 10 cyfr; gdy wybierzesz sam NIP — wystarczy 5. Wpisany NIP nie trafia do adresu strony.' },
];
/** Wybór „Szukaj w ▾” — z listy, a przed jej zbudowaniem (pierwsze zapytanie równoległe z orders:meta) z pamięci przeglądarki (ten sam klucz co listView). */
function searchInNow() {
  if (S.lv) return S.lv.searchIn();
  const saved = store('osa-sin-zamowienia') || {};
  const on = SEARCH_IN.filter(f => (saved[f.key] != null ? !!saved[f.key] : f.def !== false)).map(f => f.key);
  return on.length && on.length < SEARCH_IN.length ? on : null;
}
const NOUN = ['zamówienie', 'zamówienia', 'zamówień'];
const EXTRA_CLEAR = { payment: '', delivery: '', handler: '', ...EMPTY_P, rfrom: '', rto: '' };
const CLEAR_ALL = () => ({ q: '', from: '', to: '', ...EXTRA_CLEAR, ...EMPTY_F, ...OSA_CLEAR });
// Eksport czyta z bazy panelu (nie z Selly — nie zużywa limitu API); górna granica tylko jako bezpiecznik
const EXPORT_MAX = 50000;
const MSG_UNAVAILABLE = 'Moduł Zamówienia wymaga backendu Cloudflare — chwilowo niedostępny, użyj panelu Selly.';

const S = {
  root: null, metaBox: null, listBox: null, detailBox: null, ui: {}, lv: null,
  meta: null, metaErr: null, metaLoading: false,
  loading: false, pre: null,
  listHash: listHashOf('zamowienia') || '#/zamowienia',  // ostatni adres listy (powrót ze szczegółów)
  routeSeq: 0, prevSeq: 0, guard: null,   // prevSeq: podgląd obok listy (widok „lista + podgląd”) — osobny licznik, żeby odświeżenie listy nie porzucało karty
  touchedAt: 0, metaAt: 0, flashIds: null,   // świeżość: ostatnia interakcja z listą, ostatnie liczniki, wiersze do podświetlenia
};
const META_BG_MS = 5 * 60 * 1000;   // liczniki statusów w tle najwyżej co 5 min (skan tabeli); kliknięcie „Odśwież” — zawsze
window.addEventListener('beforeunload', ev => { if (S.guard && S.guard()) { ev.preventDefault(); ev.returnValue = ''; } });
// Ta sama ochrona przy przejściu w panelu (menu modułów, linki, Wstecz)
addLeaveGuard(() => (S.guard && S.guard() ? 'W karcie zamówienia są niezapisane zmiany. Opuścić ją i je odrzucić?' : null));

// Widok „lista + podgląd” (opt-in, szeroki ekran / tablet poziomo): przycisk w pasku listy; core/splitView.js wczytywany dopiero po włączeniu
// (domyślna lista i telefon go nie pobierają). Podgląd = ta sama karta co #/zamowienia/<id> (renderDetail z { preview }), wybór w adresie ?sel=<id>.
const SPLIT = { key: 'osa-split-zamowienia', mq: '(min-width: 1100px), (min-width: 1000px) and (orientation: landscape) and (pointer: coarse)', ctl: null, p: null, btn: null };
const splitActive = () => !!(SPLIT.ctl && SPLIT.ctl.active());
function splitLoad() {
  return SPLIT.p || (SPLIT.p = import('../core/splitView.js?v=56c844f7').then(m => (SPLIT.ctl = m.splitView({
    key: SPLIT.key, route: '/zamowienia', table: 'ordTable', root: S.root, listBox: S.listBox, detailBox: S.detailBox, btn: SPLIT.btn, noun: 'zamówienie',
    render: id => renderDetail(id, { preview: true }), clear: () => { S.prevSeq++; S.guard = null; },
    dirty: () => !!(S.guard && S.guard()), confirmLeave: () => askConfirm('W podglądzie zamówienia są niezapisane zmiany — odrzucić je i pokazać inne zamówienie?', { title: 'Niezapisane zmiany', confirmLabel: 'Odrzuć zmiany' }),
    onUrl: h => { S.listHash = h; } }))).catch(e => { SPLIT.p = null; flash('', 'Nie udało się włączyć podglądu — odśwież stronę. ' + ((e && e.message) || ''), 'error'); throw e; }));
}
/** Skróty Z / B: filtr produktów (zawiera / nie zawiera) — otwiera panel filtrów i zwinięte sekcje nad polem, ustawia fokus. */
function focusProd(out) {
  if (!S.lv || S.route.id) return false;
  const inp = () => document.getElementById(out ? 'ordXprodSearch' : 'ordProdSearch');
  if (!inp() || inp().disabled) return false;
  S.lv.openFilters(true, false);
  for (let d = inp().closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
  setTimeout(() => { const x = inp(); if (x) { x.focus(); x.scrollIntoView({ block: 'nearest' }); } }, 0);
  return true;
}
/** Wejście na listę: podgląd tylko, gdy włączony i ekran szeroki (inaczej bez wczytywania pliku). */
function splitSync() {
  if (SPLIT.ctl) { SPLIT.ctl.sync(); return; }
  if (store(SPLIT.key) && typeof matchMedia === 'function' && matchMedia(SPLIT.mq).matches) splitLoad().then(c => { if (!S.route.id) c.sync(); }, () => {});
}

// ─── Pomocnicze ─────────────────────────────────────────────────────────────

const adminUrl = () => (S.meta && S.meta.adminUrl) || (ctx.boot && ctx.boot.adminUrl) || SELLY_FALLBACK;
const statusName = id => { const s = S.meta && S.meta.statuses.find(x => String(x.id) === String(id)); return s ? s.name : (id == null || id === '' ? '—' : 'Status ' + id); };
const nameIn = (list, id) => { const x = (list || []).find(y => String(y.id) === String(id)); return x ? x.name : String(id); };
const sellyOrderUrl = id => adminUrl() + '?a=zamowienia.view&id=' + encodeURIComponent(id);

const statusTone = orderStatusTone;
const statusPill = (id, name) => { const nm = name || statusName(id); return el('span', { class: 'ord-st ' + statusTone(nm), title: 'Status zamówienia: ' + nm }, nm); };

function unavailableBox(extra) {
  return el('div', { class: 'card' }, el('div', { class: 'empty error' },
    el('p', null, el('strong', null, extra || MSG_UNAVAILABLE)),
    el('p', null, sellyLink('Otwórz zamówienia w panelu Selly ↗', adminUrl() + '?a=zamowienia', 'Otwiera listę zamówień w panelu administracyjnym Selly w nowej karcie')),
    el('p', null, el('button', { type: 'button', class: 'secondary', onclick: () => { S.meta = null; mountRoute(); } }, 'Spróbuj ponownie'))));
}

// ─── Stan listy ↔ adres (listLogic: q, page, size, sort, dir + parametry zamówień w `extra`) ──────────

// Nazwy produktów z filtra „produkty w zamówieniu” (id → nazwa): z wyszukiwarki, z odpowiedzi orders:list (filterProducts) i ze starych linków (pname)
const PNAMES = new Map();
const productName = id => PNAMES.get(String(id)) || '';
const PANEL_KEYS = ['payment', 'delivery', 'handler', 'prod', 'xprod', 'from', 'to', 'rfrom', 'rto', 'woj', 'kind', 'title', 'tag', 'lic', ...FKEYS];
const EXTRA = {
  read: g => ({ from: g('from'), to: g('to'), rfrom: g('rfrom'), rto: g('rto'), payment: g('payment'), delivery: g('delivery'), handler: g('handler'), ...readFilters(g), ...readOsa(g),
    ...(() => { if (g('product') && g('pname') && !PNAMES.has(g('product'))) PNAMES.set(g('product'), g('pname').slice(0, 200)); return readProducts(g); })() }),
  write: (Q, p) => {
    writeFilters(Q, p);
    if (Q.from) p.set('from', Q.from);
    if (Q.to) p.set('to', Q.to);
    if (Q.rfrom) p.set('rfrom', Q.rfrom);
    if (Q.rto) p.set('rto', Q.rto);
    if (Q.payment) p.set('payment', Q.payment);
    if (Q.delivery) p.set('delivery', Q.delivery);
    if (Q.handler) p.set('handler', Q.handler);
    writeProducts(Q, p);
    writeOsa(Q, p);
  },
  clear: CLEAR_ALL(),
  active: Q => (anyFilter(Q, osaActive(Q)) ? 1 : 0),
  panel: Q => PANEL_KEYS.filter(k => Q[k]).length,   // „Filtry (3)”: płatność, dostawa, produkt, daty, dane z notatek, filtry złożone
};
// Te same sortowania co kolumny listy (odczyt stanu przed zbudowaniem listy — wczytanie równoległe z orders:meta)
const SPEC = { sorts: [{ key: 'number' }, { key: 'date', firstDir: 'desc' }, { key: 'status' }, { key: 'total', num: true }],
  defaultSort: { key: 'date', dir: 'desc' }, filters: [], sizes: SIZES, defaultSize: 50, extra: EXTRA, memQ: true };
const stateOf = query => LL.readState(k => (query && query.get(k)) || '', SPEC, store(SIZE_STORE));
/** Zapytanie adresu dla stanu (bez rozmiaru strony — zapisane widoki i linki go nie niosą). */
const qsOf = Q => LL.writeState({ filters: {}, page: 1, sort: 'date', dir: 'desc', ...Q, size: 0 }, SPEC);
const listParams = (Q, extra) => {
  const p = { sort: Q.sort, dir: Q.dir, pageSize: Q.size || 50, page: Q.page };
  Object.assign(p, filterParams(Q));
  if (Q.q) p.q = Q.q;
  if (Q.q && S.broad === Q.q) p.broad = 1;
  const sin = Q.q ? searchInNow() : null;   // „Szukaj w ▾”: tylko wybrane pola (null = wszystkie)
  if (sin) p.searchIn = sin;   // „pokaż też zawierające”: szukanie wielopolowe zamiast samego numeru
  if (Q.from) p.dateFrom = Q.from;
  const to = effectiveDateTo(Q.to, Q.older);
  if (to) p.dateTo = to;
  if (Q.rfrom) p.requiredFrom = Q.rfrom;
  if (Q.rto) p.requiredTo = Q.rto;
  if (Q.payment) p.paymentId = Q.payment;
  if (Q.delivery) p.deliveryId = Q.delivery;
  if (Q.handler) p.handlerIds = Q.handler;
  Object.assign(p, productParams(Q));
  return Object.assign(p, osaParams(Q), extra);
};
const curQ = () => S.lv.state;
/** Zmiana filtrów: nowy adres (cofnięcie przeglądarki wraca do poprzedniego widoku); replace — bez wpisu w historii. */
const setQ = (patch, replace) => S.lv.set(patch, replace ? { replace: true } : undefined);

// ─── Meta ───────────────────────────────────────────────────────────────────

async function ensureMeta() {
  if (S.meta) return true;
  if (S.metaLoading) return false;
  S.metaLoading = true; S.metaErr = null;
  try { S.meta = await cachedRead('orders:meta', {}, { personal: true }); S.metaAt = Date.now(); applyPrefs(S.meta.prefs); } catch (e) { S.metaErr = e; }
  S.metaLoading = false;
  loadPrintDocs(api).then(d => { S.printDocs = d; }).catch(() => {});   // trasy wydruków („Drukuj kilka” w pasku zaznaczenia) — w tle, bez blokowania listy
  return !!S.meta;
}
const countOf = id => { const c = S.meta.counts.find(x => String(x.id) === String(id)); return c ? Number(c.n) || 0 : 0; };

// ─── Lista: kolumny i komórki ───────────────────────────────────────────────

// Wygląd wierszy: wspólne komórki z Wysyłką SpeedMail (lib/orderCells.js); opcje widoku (zdjęcia, symbol, ceny) w Kolumny ▾ → „Widok produktów”
const VIEW_KEY = 'osa-ord-view';
S.view = normView(store(VIEW_KEY), store('osa-ord-thumbs') === 0);
const prefs = () => (S.meta && S.meta.prefs) || {};
// Podgląd produktów w wierszu: „Rozwiń wszystkie” (zapamiętane w przeglądarce) + wyjątki ustawione ręcznie w wierszach (do zmiany przełącznika)
const EXPAND_KEY = 'osa-ord-expand';
S.expandAll = store(EXPAND_KEY) === 1;
S.openRows = new Map();   // id zamówienia → true / false (ręczne „+ N więcej” / „Zwiń”)
const itemsOpts = { get view() { return S.view; }, photo: x => photoSrc(x.ph, adminUrl()), onMore: r => openOrder(r.id), zoom: true,
  open: r => (S.openRows.has(String(r.id)) ? S.openRows.get(String(r.id)) : S.expandAll),
  onToggle: (r, on) => { S.openRows.set(String(r.id), on); } };
function expandBar(d) {
  if (!d || !(d.rows || []).some(r => Number(r.itemCount) > 3)) return [];   // nic do rozwinięcia na tej stronie
  const on = S.expandAll;
  return [el('div', { class: 'ord-expbar' }, el('button', { type: 'button', class: 'ghost small', id: 'ordExpandAll', 'aria-pressed': String(on),
    title: on ? 'Pokaż w każdym zamówieniu tylko trzy pierwsze produkty' : 'Pokaż wszystkie produkty w każdym zamówieniu na liście (bez klikania „+ N więcej” w wierszach). Wybór jest zapamiętywany.',
    onclick: () => { S.expandAll = !on; S.openRows.clear(); store(EXPAND_KEY, S.expandAll ? 1 : 0); S.lv.render(); } }, on ? '▴ Zwiń wszystkie produkty' : '▾ Rozwiń wszystkie produkty'))];
}
function paidBadge(r) {
  // `due` = kwota do zapłaty (z dopłatą za płatność i rabatem — jak karta zamówienia); starszy backend bez `due` → wartość z dostawą
  const ps = payState(r.paid, r.due != null ? r.due : r.total);
  const badge = el('span', { class: 'ord-ico ' + ps.cls, title: ps.tip }, ps.label);
  // termin płatności z komentarza klienta (np. „po 1 stycznia”) — tylko przy nieopłaconych / niedopłacie
  const note = ps.state === 'unpaid' || ps.state === 'partial' ? PN.detectOne(r.comment, 'komentarz klienta') : null;
  return note ? [badge, el('span', { class: 'ord-ico info ord-paynote tip', title: note.tip }, note.label)] : badge;
}
/** Telefon (wiersz = karta): klient i oznaczenia zawsze na karcie, także gdy kolumny „Klient” / „Informacje dodatkowe” są wyłączone.
 *  Na szerokim ekranie ukryte (CSS .ord-cx); gdy kolumna jest włączona, jej treść zastępuje ten skrót. */
function cardExtras(r) {
  const nm = fullName(r.firstName, r.lastName) || r.company || r.email || '';
  const mark = (cls, text, tip) => el('span', { class: 'ord-mark ' + cls, title: tip }, text);
  const marks = [r.attention ? mark('ord-cm ord-cm-internal', 'Uwaga', 'Uwaga wewnętrzna (klient jej nie widzi): ' + r.attention) : null,
    r.comment ? mark('ord-cm ord-cm-client', 'Komentarz', 'Komentarz klienta: ' + r.comment) : null,
    r.tracking ? mark('pre', '📦 ' + r.tracking, 'Numer przesyłki') : null].filter(Boolean);
  if (!nm && !marks.length) return null;
  return el('div', { class: 'ord-cx' }, nm ? el('div', { class: 'ord-cx-client' }, el('span', { class: 'cell-name' }, nm), r.city ? el('span', { class: 'cell-sub' }, ' · ' + r.city) : null) : null,
    marks.length ? el('div', { class: 'ord-cx-marks' }, marks) : null);
}
const COLS = [
  { key: 'nr', label: 'Zamówienie', locked: true, tipHeader: true,
    tip: 'Numer zamówienia, data złożenia, status w Selly oraz stan płatności (opłacone / nieopłacone / nadpłata / niedopłata). Sortowanie: kliknij Nr, Data lub Status (ponowny klik odwraca kolejność).',
    sorts: [{ label: 'Nr', sort: 'number', tip: 'Sortuj po numerze zamówienia' }, { label: 'Data', sort: 'date', firstDir: 'desc', tip: 'Sortuj po dacie i godzinie złożenia' }, { label: 'Status', sort: 'status', tip: 'Sortuj po statusie zamówienia' }],
    cell: r => el('div', { class: 'ord-cell-no' },
      el('a', { href: '#/zamowienia/' + encodeURIComponent(r.id), class: 'big-id ord-no', title: 'Otwórz zamówienie', onclick: () => { S.listHash = location.hash; } }, r.number || r.id),
      el('div', { class: 'ord-meta nw', title: 'Data i godzina złożenia zamówienia' }, dateStr(r.date)),
      statusPill(r.statusId), paidBadge(r), cardExtras(r)) },
  { key: 'client', label: 'Klient', def: false, cls: 'ord-c-client', tipHeader: true, tip: 'Nazwisko klienta (z faktury), firma i miasto. Najedź na nazwisko, aby zobaczyć e-mail i telefon. Plakietki: dane z notatki orszaku klienta.',
    cell: r => {
      const nm = fullName(r.firstName, r.lastName), contact = [r.email, r.phone].filter(Boolean).join('\n');
      return [el('div', { title: contact || null }, el('div', { class: 'cell-name' }, nm || r.company || r.email || '—'), r.company && nm ? el('div', { class: 'cell-sub' }, r.company) : null,
        r.city ? el('div', { class: 'cell-sub', title: 'Miasto z danych zamówienia' }, r.city) : null),
      osaBadges(r, patch => setQ(patch), true, S.meta && S.meta.facets)];
    } },
  { key: 'level', label: 'Poziom cen', def: false, tipHeader: true,
    tip: 'Poziom cen klienta z jego konta w Selly (detaliczny / hurtowy 1–3). Nazwy poziomów są pobierane z Selly (Rabaty producentów); własne nazwy ustawisz w „Kolumny ▾ → Ustawienia listy…” (administrator) i mają pierwszeństwo. Puste = zamówienie bez konta klienta.',
    cell: r => { const n = priceLevelName(r.priceLevel, prefs().levels, prefs().sellyLevels); return n ? el('span', { class: 'ord-lvl', title: 'Poziom cen klienta: ' + n + ' (poziom ' + r.priceLevel + ' w Selly)' }, n) : ''; } },
  { key: 'handler', label: 'Opiekun', def: false, tipHeader: true,
    tip: 'Opiekun zamówienia z karty w Selly (nie ma go w API — panel pobiera go w tle, od najnowszych zamówień). Puste = jeszcze nie pobrany albo brak opiekuna.',
    cell: r => (r.handlerName ? el('span', { class: 'ord-handler-name', title: 'Opiekun w Selly: ' + r.handlerName }, r.handlerName) : '') },
  { key: 'items', label: 'Zamówione produkty', cls: 'ord-prods', tipHeader: true, tip: 'Produkty z zamówienia z ilościami (jak w Selly). Po trzech pozycjach reszta jest zwinięta — „+ N więcej” pokazuje wszystkie, a „Rozwiń wszystkie produkty” nad tabelą rozwija każde zamówienie. Najedź na zdjęcie (na telefonie: dotknij), aby je powiększyć. Zdjęcia, symbol, cenę, wartość i rabat włączysz w „Kolumny ▾ → Widok produktów”.', cell: r => itemsCell(r, itemsOpts) },
  { key: 'total', label: 'Wartość', sort: true, num: true, locked: true, cls: 'ord-c-total', tipHeader: true, tip: 'Wartość zamówienia po rabatach i kuponach, z dostawą i dopłatą za płatność (kwota do zapłaty, jak na karcie zamówienia), w złotych; pod spodem forma dostawy (🚚, z kosztem) i forma płatności (💳).',
    cell: r => [el('div', { class: 'ord-sum nw' + (Number(r.discount) > 0 ? ' tip' : ''), title: Number(r.discount) > 0 ? 'Przed rabatem: ' + money(Number(r.total) + (Number(r.payPrice) || 0)) + ' zł, rabat i kupony: −' + money(r.discount) + ' zł' : null }, money(orderValue(r)) + ' zł'),
      el('div', { class: 'ord-tags' }, deliveryTag(r.delivery, r.deliveryPrice), paymentTag(r.payment))] },
  { key: 'info', label: 'Informacje dodatkowe', def: false, cls: 'ord-c-info', tipHeader: true,
    tip: 'Komentarz klienta, notatka wewnętrzna (uwagi do zamówienia) i numer przesyłki — jeden pod drugim, każdy rodzaj w swoim kolorze. Osobne kolumny dla każdego rodzaju włączysz w „Kolumny ▾”.',
    cell: r => commentsCell(r, null, [r.tracking ? el('div', { class: 'cell-sub', title: 'Numer przesyłki' }, '📦 ' + r.tracking) : null]) },
  ...commentColumns(),
];

// ─── Lista: budowa ──────────────────────────────────────────────────────────

function buildList() {
  const u = S.ui;
  u.range = dateRange({ idFrom: 'ordFrom', idTo: 'ordTo', labelFrom: 'Od dnia', labelTo: 'Do dnia', titleFrom: 'Zamówienia złożone od tego dnia (włącznie)', titleTo: 'Zamówienia złożone do tego dnia (włącznie)', onChange: r => setQ(r) });
  u.from = u.range.from; u.to = u.range.to;
  u.reqRange = dateRange({ idFrom: 'ordReqFrom', idTo: 'ordReqTo', labelFrom: 'Wymagana data od', labelTo: 'Wymagana data do', titleFrom: 'Zamówienia z wymaganą datą realizacji od tego dnia (włącznie); zamówienia bez wymaganej daty są pomijane', titleTo: 'Zamówienia z wymaganą datą realizacji do tego dnia (włącznie); zamówienia bez wymaganej daty są pomijane', onChange: r => setQ({ rfrom: r.from, rto: r.to }) });
  const mkMs = (id, all, short, noun, tip, field) => multiSelect({ id, all, short, noun, tip, none: false, onChange: csv => setQ({ [field]: csv }) });
  u.payment = mkMs('ordPayment', 'Wszystkie płatności', 'Płatność', 'Płatność', 'Tylko zamówienia z wybranymi sposobami płatności — można zaznaczyć kilka', 'payment');
  u.deliverySel = mkMs('ordDelivery', 'Wszystkie dostawy', 'Dostawa', 'Dostawa', 'Tylko zamówienia z wybranymi sposobami dostawy — można zaznaczyć kilka', 'delivery');
  u.handlerSel = multiSelect({ id: 'ordHandler', all: 'Wszyscy opiekunowie', short: 'Opiekun', noun: 'Opiekun', none: 'bez opiekuna / nieznany', onChange: csv => setQ({ handler: csv }),
    tip: 'Tylko zamówienia wybranych opiekunów (pole „Opiekun” na karcie w Selly). Selly nie podaje opiekuna w API — panel pobiera go w tle, więc część zamówień może go jeszcze nie mieć (wtedy trafia do „bez opiekuna / nieznany”).' });
  u.handlerCov = el('span', { class: 'muted small tip', id: 'ordHandlerCov', title: 'Ile zamówień ma już pobranego opiekuna z Selly (panel uzupełnia go w tle, od najnowszych).' });
  u.prodF = productFilter({ Q: curQ, setQ: patch => setQ(patch), nameOf: productName, remember: (id, name) => { if (name) PNAMES.set(String(id), name); } });
  u.fx = createFilterUi({ Q: curQ, meta: () => S.meta, setQ: patch => setQ(patch), osaOn: () => osaActive(curQ()), osaClear: OSA_CLEAR, qsOf, productName, clearAll: () => setQ(CLEAR_ALL()),
    openPanel: () => { if (!S.lv.u.layout.isOpen()) S.lv.openFilters(true); },
    goQs: qs => go('/zamowienia' + (qs ? '?' + qs : '')), linkFor: qs => location.href.split('#')[0] + '#/zamowienia' + (qs ? '?' + qs : '') });
  u.filtersInner = el('div', { class: 'opts-box ord-filters' });
  u.osa = osaBar({ prefix: 'ordOsa', withLicense: true, plain: true, getQ: curQ, apply: patch => setQ(patch), facets: () => S.meta && S.meta.facets });
  u.filtersInner.append(...u.fx.panelNodes({
    moreTitle: 'Klient', moreTip: 'Dane z notatek klientów (województwo, rodzaj podmiotu, tytuł, tagi, licencja) i opiekun zamówienia', moreActive: () => !!(curQ().handler || osaActive(curQ())), products: u.prodF.node,
    payMethod: el('div', { class: 'field-inline' }, 'Sposób płatności', u.payment.node), delivery: el('div', { class: 'field-inline' }, 'Sposób dostawy', u.deliverySel.node), range: u.range.node, reqRange: u.reqRange.node,
    more: [el('div', { class: 'fx-clients' }, u.osa.node, el('div', { class: 'field-inline ord-handler' }, 'Opiekun', u.handlerSel.node, u.handlerCov))],
  }));
  u.segs = el('div', { class: 'ord-segs', role: 'group', 'aria-label': 'Status zamówienia' });
  u.exportBtn = menuButton({ id: 'ordExport', label: 'Eksport', cls: 'secondary', title: 'Pobierz zamówienia z tabeli do pliku Excel lub CSV — zaznaczone albo cały wynik filtra', items: exportItems });
  u.info = el('div', { class: 'muted small ord-info' });
  u.foot = el('div', { class: 'ord-foot muted', id: 'ordFoot' });
  u.dlg = el('div', { id: 'ordDlg' });
  // „Widok: lista / lista + podgląd” — widoczny tylko na szerokim ekranie i tablecie poziomo (CSS .split-btn); tekst i podpowiedź ustawia core/splitView.js
  SPLIT.btn = el('button', { type: 'button', class: 'secondary split-btn', id: 'ordSplitBtn', 'aria-pressed': store(SPLIT.key) ? 'true' : 'false',
    title: 'Przełącz widok: sama lista albo lista i obok podgląd wybranego zamówienia (szeroki ekran, tablet poziomo). Wybór jest zapamiętywany.',
    onclick: () => splitLoad().then(c => c.toggle(), () => {}) }, store(SPLIT.key) ? 'Widok: lista + podgląd' : 'Widok: lista');
  S.lv = listView({
    id: 'ord', route: '/zamowienia', storeKey: 'zamowienia', title: 'Zamówienia', noun: NOUN, tableClass: 'rich', filterSheet: true,
    intro: [el('div', { class: 'sub' }, 'Lista zamówień ze sklepu — zmiany z Selly pojawiają się same (zwykle w ciągu minuty, od razu po „Odśwież”). Kliknij numer zamówienia, aby zobaczyć szczegóły.'), u.segs],
    headActions: [el('a', { class: 'btn-secondary', id: 'ordInvoicesLink', href: '#/zamowienia/faktury',
      title: 'Faktury ze wszystkich zamówień: filtry (okres, numer, rozliczone / do zapłaty), rozliczenia, wydruk i eksport' }, 'Faktury'),
    el('a', { class: 'btn-secondary', id: 'ordSpeedMail', href: '#/speedmail',
      title: 'Kreator wysyłki do magazynu SpeedMail: wybór zamówień, sprawdzenie stanu SM, podział, plik dla SpeedMail i zmiana statusów w Selly. Środkowy przycisk myszy albo Ctrl+klik otwiera w nowej karcie.' }, 'Wysyłka SpeedMail'),
    el('a', { class: 'btn-primary', id: 'ordAdd', href: '#/zamowienia/nowe', write: 'zamowienia',
      title: 'Dodaj zamówienie ręcznie: klient, produkty, dostawa i płatność (formularz w panelu)' }, '+ Nowe zamówienie')],
    columns: COLS, columnsStore: 'osa-ord-cols2', columnsId: 'ordColsBtn', columnsExtra: [
      viewControls({ id: 'ordCols', view: () => S.view, set: patch => { S.view = { ...S.view, ...patch }; store(VIEW_KEY, S.view); if (S.lv.data) S.lv.render(); } }),
      el('div', { class: 'menu-sec' }, el('button', { type: 'button', class: 'link', id: 'ordPrefsBtn', title: 'Kolory komentarzy (dla siebie albo — administrator — dla całego sklepu) i nazwy poziomów cen',
        onclick: () => import('./zamowieniaUst.js?v=56c844f7').then(m => m.openPrefs(S.ui.dlg, { prefs: () => S.meta && S.meta.prefs, statusNames: () => S.meta && S.meta.statusNames, onSaved: (pr, how) => {
          if (pr && S.meta) S.meta.prefs = pr;
          // inne nazwy statusów → świeże orders:meta (nazwy przychodzą z serwera) i bez starej kopii w pamięci odczytów
          if (how && how.namesChanged) { invalidate('orders:meta'); api('orders:meta').then(mm => { S.meta = mm; renderSegs(); if (S.lv.data) S.lv.render(); S.ui.fx.sync(); }).catch(() => {}); }
          if (S.lv.data) S.lv.render(); } })) }, 'Ustawienia listy…'))],   // okno wczytywane dopiero po kliknięciu   // v2: Klient i Informacje dodatkowe domyślnie wyłączone
    defaultSort: SPEC.defaultSort, sizes: SIZES, defaultSize: 50, sizeStore: SIZE_STORE, extra: EXTRA,
    memQ: true,   // fraza (dane osób) tylko w pamięci karty, nie w adresie — docs/list-view.md
    search: { placeholder: 'Szukaj: numer, e-mail, telefon, nazwisko, firma, miasto, NIP, nr przesyłki, komentarz', label: 'Szukaj zamówień',
      tip: 'Szuka w numerze zamówienia, e-mailu, telefonie, imieniu i nazwisku (faktura i wysyłka), firmie, mieście, NIP-ie (pełne 10 cyfr), numerze przesyłki i komentarzach (klienta, uwagach wewnętrznych, notatkach dla grup). Pola wybierzesz w „Szukaj w ▾”.',
      fields: SEARCH_IN },
    filtersTip: 'Pokaż lub ukryj panel filtrów po lewej: status, płatność, dostawa, produkty w zamówieniu (zawiera / nie zawiera), zakres dat, dane z notatek klientów. Wybór jest zapamiętywany.',
    actions: [u.fx.viewsMenu, u.exportBtn, SPLIT.btn], info: u.info, panelNodes: [u.filtersInner], top: [u.fx.sum, u.fx.manage, u.dlg], above: expandBar,
    keepOnReturn: true, loadingText: 'Pobieram zamówienia…', load: loadOrders, onData, onSync: syncList,
    rowClass: r => (S.flashIds && S.flashIds.has(String(r.id)) ? 'live-chg' : ''),
    open: r => { if (!splitActive()) openOrder(r.id); },   // widok „lista + podgląd”: klik w wiersz pokazuje kartę obok (core/splitView.js), numer zamówienia nadal otwiera pełną kartę
    emptyBox,
    errorBox: (e, retry) => el('div', { class: 'empty error' }, isUnavailable(e) ? MSG_UNAVAILABLE : (e.message || 'Nie udało się pobrać zamówień.'), ' ',
      sellyLink('Panel Selly ↗', adminUrl() + '?a=zamowienia', 'Otwiera listę zamówień w panelu Selly w nowej karcie'),
      el('div', null, el('button', { type: 'button', class: 'secondary', id: 'ordRetry', onclick: retry }, 'Spróbuj ponownie'))),
    // Świeżość listy: znacznik wersji co 30 s, powrót do karty, „Odśwież” (core/liveRefresh.js); zaznaczenie nie wstrzymuje odświeżania
    live: { pauseOnSelect: false, busy: listBusy },
    select: { noun: NOUN, label: r => 'zamówienie ' + (r.number || r.id), actions: bulkActions },
  });
  // Enter przy numerze zamówienia (jak w Selly) otwiera to zamówienie; bez roku: bieżący rok, a gdy go brak — najnowszy wcześniejszy
  if (S.lv.u.search) S.lv.u.search.addEventListener('keydown', async e => {
    if (e.key !== 'Enter' || e.isComposing) return;
    const v = S.lv.u.search.value.trim();
    const sin = searchInNow();
    if (!parseOrderQuery(v) || (sin && !sin.includes('number'))) return;
    e.preventDefault();
    try {
      const r = await api('orders:resolve', { q: v });
      if (!r.found) { flash('', 'Nie znaleziono zamówienia o numerze ' + v + '.', 'error'); return; }
      const note = yearNote(r);
      if (note) flash('', note);
      openOrder(r.id);
    } catch (err) { flash('', 'Nie udało się wyszukać zamówienia: ' + (err.message || 'błąd')); }
  });
  S.listBox = el('div', { class: 'ord-list' }, S.lv.node);
  photoZoom(S.listBox);   // miniatury produktów: najechanie / dotknięcie = większe zdjęcie (bez zapytań — ten sam adres co miniatura)
  S.root.append(S.listBox);
  // Stopka tabeli z sumą: rodzeństwo kontenera wyników listView (przeżywa jego przerysowania)
  const resBox = S.lv.node.querySelector('#ordResults');
  if (resBox) resBox.after(S.ui.foot);
  // Klik / klawisz w liście = użytkownik pracuje — odświeżenie w tle czeka chwilę (nie przestawia wierszy pod kursorem)
  for (const t of ['pointerdown', 'keydown']) S.listBox.addEventListener(t, () => { S.touchedAt = Date.now(); }, true);
}

/** Czy odświeżenie w tle ma poczekać: lista niewidoczna / wczytuje się, otwarte okno zmiany statusu lub menu, świeża interakcja. */
function listBusy() {
  const u = S.ui;
  return !S.listBox || S.listBox.hidden || S.loading || !S.lv.data || (u.dlg && u.dlg.childElementCount > 0)
    || !!S.listBox.querySelector('.menu-pop:not([hidden])') || Date.now() - S.touchedAt < 5000;
}

/** Kontrolki modułu po zmianie stanu listy (wyszukiwarkę, sortowanie i strony ustawia listView). */
function syncList(Q) {
  const u = S.ui;
  u.from.value = Q.from; u.to.value = Q.to; u.reqRange.from.value = Q.rfrom; u.reqRange.to.value = Q.rto;
  u.payment.set((S.meta.payments || []).map(x => ({ key: String(x.id), label: x.name })), Q.payment);
  u.deliverySel.set((S.meta.deliveries || []).map(x => ({ key: String(x.id), label: x.name })), Q.delivery);
  const hd = S.meta.handlers || {};
  u.handlerSel.set((hd.options || []).map(x => ({ key: String(x.id), label: x.name })), Q.handler);
  u.handlerCov.textContent = hd.total ? 'opiekun znany dla ' + hd.known + ' z ' + hd.total + ' zamówień' : '';
  u.prodF.sync();
  // filtr ustawiany w panelu (nie plakietką statusu) — panel otwieramy, żeby było go widać
  if ((Q.from || Q.to || Q.rfrom || Q.rto || Q.payment || Q.delivery || Q.handler || Q.prod || Q.xprod) && !S.lv.u.layout.isOpen() && !S.lv.sheetMode()) S.lv.openFilters(true);
  renderSegs();
  u.osa.sync();
  u.fx.sync();
}

function renderSegs() {
  const u = S.ui, Q = curQ(), M = S.meta;
  const withN = M.statuses.map(s => ({ ...s, n: countOf(s.id) }));
  const total = withN.reduce((a, s) => a + s.n, 0);
  const top = withN.filter(s => s.n > 0).sort((a, b) => b.n - a.n).slice(0, 5);
  if (Q.status && !Q.status.includes(',') && !top.some(s => String(s.id) === Q.status)) { const c = withN.find(s => String(s.id) === Q.status); if (c) top.push(c); }
  top.sort((a, b) => a.position - b.position);
  const rest = withN.filter(s => !top.includes(s) && s.n > 0);
  const chip = (label, n, active, tip, onclick, id) => el('button', { type: 'button', class: 'chip', 'aria-pressed': String(active), title: tip, id, onclick },
    label, el('span', { class: 'ord-n' }, String(n)));
  const parts = [chip('Wszystkie', total, !Q.status && !Q.xstatus, 'Wszystkie zamówienia, w każdym statusie: ' + total + ' (liczba z ostatniej synchronizacji, niezależna od wyszukiwania i dat)', () => setQ({ status: '', xstatus: '' }), 'ordSegAll')];
  for (const s of top) parts.push(chip(s.name, s.n, Q.status === String(s.id), 'Zamówienia w statusie „' + s.name + '”: ' + s.n + ' (liczba z ostatniej synchronizacji, niezależna od wyszukiwania i dat)', () => setQ({ status: String(s.id), xstatus: '' }), 'ordSeg' + s.id));
  if (rest.length) {
    parts.push(menuButton({ id: 'ordSegMore', label: 'Pozostałe statusy', cls: 'secondary', title: 'Pozostałe, rzadziej używane statusy z liczbą zamówień',
      items: () => rest.map(s => ({ label: s.name, count: s.n, title: 'Pokaż zamówienia w statusie „' + s.name + '”', run: () => setQ({ status: String(s.id), xstatus: '' }) })) }));
  }
  u.segs.replaceChildren(...parts);
}

// ─── Lista: dane ────────────────────────────────────────────────────────────

/** Strona listy dla listView. kind: { background } — odświeżenie w tle (bez migania), { manual } — przycisk „Odśwież”. */
async function loadOrders(Q, kind) {
  const quiet = !!(kind.background || kind.manual);
  // Liczniki statusów: po kliknięciu „Odśwież” zawsze, w tle najwyżej co META_BG_MS
  if (quiet && (kind.manual || Date.now() - S.metaAt >= META_BG_MS)) {
    S.metaAt = Date.now();
    api('orders:meta', kind.manual ? {} : { bg: 1 }).then(m => { if (m && m.statuses) { S.meta = m; if (S.listBox && !S.listBox.hidden) renderSegs(); } }).catch(() => {});
  }
  const prev = S.lv.data;
  S.loading = true;
  try {
    const pre = S.pre; S.pre = null;   // pierwsze wczytanie: zapytanie wysłane równolegle z orders:meta (mountRoute)
    const r = await (!quiet && pre && pre.k === 'list' ? pre.p : api('orders:list', listParams(Q, kind.background ? { bg: 1 } : undefined)));
    S.flashIds = quiet && prev && prev.page === r.page ? changedIds(prev.rows, r.rows) : null;
    return r;
  } finally { S.loading = false; }
}
function onData(d) {
  const sel = S.lv.selection;
  for (const row of d.rows || []) if (sel.has(String(row.id))) sel.set(String(row.id), row);   // zaznaczenie zostaje, z aktualnym statusem
  // nazwy produktów z filtra (serwer zna je z kopii produktów) → plakietki nad tabelą i w panelu
  let learned = false;
  for (const x of d.filterProducts || []) if (x && x.name && PNAMES.get(String(x.id)) !== x.name) { PNAMES.set(String(x.id), String(x.name)); learned = true; }
  if (learned) { S.ui.prodF.sync(); S.ui.fx.sync(); }
  S.ui.info.replaceChildren();
  S.ui.foot.replaceChildren(...(d.sumTotal != null ? [el('span', { class: 'tip', id: 'ordSum', title: LL.sumScope(d).tip }, LL.sumScope(d).label + money(d.sumTotal) + ' zł')] : []));
  const sin = searchInNow(), qn = curQ().q, exact = qn && S.broad !== qn && (!sin || sin.includes('number')) && parseOrderQuery(qn);
  if (exact) S.ui.info.prepend(el('span', { class: 'tip', id: 'ordExactNote', title: 'Wpisany numer pokazuje tylko zamówienia o takim numerze (z każdego roku). Enter otwiera zamówienie od razu.' }, 'Tylko numer ' + qn + ' · '),
    el('a', { href: '#', id: 'ordBroad', title: 'Szuka wpisanej wartości we wszystkich polach: numerze, e-mailu, telefonie, nazwisku, firmie, mieście i przesyłce',
      onclick: e => { e.preventDefault(); S.broad = qn; S.lv.reload({ manual: true }); } }, 'pokaż też zawierające „' + qn + '”'), ' · ');
  // Serwer zapasowy oddał najpierw same najnowsze (d.rest): suma i liczba dochodzą w tle, gdy lista jest już widoczna
  if (d.rest) { const lv = S.lv; setTimeout(() => { if (S.lv === lv && lv.data === d) lv.reload({ background: true }); }, 0); }
  queueMicrotask(() => { S.flashIds = null; });   // podświetlenie tylko w tym jednym renderze
}

/** Pusty wynik: podpowiedz kolejny krok — zwolnij któryś z filtrów (każdy przycisk usuwa jeden warunek) albo wyczyść wszystko. */
function emptyBox(Q) {
  if (!anyFilter(Q, osaActive(Q))) return 'Brak zamówień. Nowe zamówienia ze sklepu pojawią się tu same (panel sprawdza Selly co minutę).';
  const cl = clausesOf(Q, { statusName, productName, payName: id => nameIn(S.meta.payments, id), deliveryName: id => nameIn(S.meta.deliveries, id), handlerName: id => (id === '__none' ? 'bez opiekuna / nieznany' : nameIn((S.meta.handlers || {}).options, id)), osaOn: osaActive(Q), osaClear: OSA_CLEAR });
  return ['Brak zamówień pasujących do wybranych filtrów.', el('div', { class: 'fx-relax' }, el('span', { class: 'muted small' }, 'Spróbuj poluzować filtry:'),
    ...cl.map(c => el('button', { type: 'button', class: 'chip', title: 'Usuń ten warunek i pokaż więcej zamówień', onclick: () => setQ(c.clear) }, 'Usuń: ' + (c.id === 'prod' ? 'produkty (zawiera)' : c.id === 'xprod' ? 'produkty (nie zawiera)' : c.name))),
    el('button', { type: 'button', class: 'secondary', onclick: () => setQ(CLEAR_ALL()) }, 'Wyczyść filtry'))];
}

function openOrder(id) { S.listHash = location.hash; go('/zamowienia/' + encodeURIComponent(id)); }

// ─── Akcje masowe (wspólny dolny pasek zaznaczenia listView) ────────────────

function bulkActions(rows) {
  const u = S.ui, n = rows.length;
  return [
    el('button', { type: 'button', class: 'secondary', id: 'ordCopyNums', title: 'Kopiuje numery zaznaczonych zamówień, po jednym w wierszu',
      onclick: () => copyToClipboard(rows.map(r => r.number).join('\n'), null, 'Skopiowano ' + cnt(n, 'numer', 'numery', 'numerów'), '') }, 'Kopiuj numery'),
    el('button', { type: 'button', class: 'secondary', id: 'ordPickList', title: 'Otwiera widok do druku: zbiorcza lista produktów z zaznaczonych zamówień (do zbierania z półek) i kartki pakowania, po jednej na zamówienie (do 100 zamówień)',
      onclick: () => go('zamowienia/kompletacja?ids=' + rows.slice(0, 100).map(r => r.id).join(',')) }, 'Lista kompletacyjna'),
    ...printManyMenu(rows),
    menuButton({ id: 'ordStatusMenu', label: 'Zmień status', cls: 'primary', write: ['zamowienia', 'przesylki'], title: 'Ustaw wybrany status dla wszystkich zaznaczonych zamówień (przed zmianą pokażemy podsumowanie do potwierdzenia)',
      items: () => S.meta.statuses.map(s => ({ label: s.name, title: 'Ustaw status „' + s.name + '” dla zaznaczonych zamówień', run: () => startStatusChange(u.dlg, rows, String(s.id), onStatusDone) })) }),
  ];
}

/** [„Drukuj kilka ▾”] albo [] (trasy nieznane): wybrany wydruk Selly dla każdego zaznaczonego zamówienia (≤ PRINT_MAX, każde w nowej karcie). Tylko trasy znane (odkryte przez Strażnika). */
function printManyMenu(rows) {
  const docs = (S.printDocs || []).filter(d => d.route), n = rows.length, base = adminUrl();
  if (!docs.length) return [];   // Strażnik nie odkrył jeszcze adresów wydruków (przyciski „Drukuj …” karty) — wydruki tylko z karty w Selly
  const why = n > PRINT_MAX ? 'Wyłączone: zaznacz najwyżej ' + PRINT_MAX + ' zamówień — każde otwiera się w osobnej karcie przeglądarki' : '';
  return [menuButton({ id: 'ordPrintMany', label: 'Drukuj kilka', cls: 'secondary', disabled: !!why,
    title: why || 'Otwiera wybrany wydruk Selly dla każdego zaznaczonego zamówienia, każde w nowej karcie (najwyżej ' + PRINT_MAX + ')',
    items: () => docs.map(d => ({ id: 'ordPrintMany_' + d.key, label: d.label, desc: d.desc, title: 'Otwiera w Selly: ' + d.desc + ' — ' + cnt(n, 'zamówienie', 'zamówienia', 'zamówień') + ', każde w nowej karcie',
      run: () => {
        const links = printBatch(base, d, rows.map(r => r.id));
        let blocked = 0;
        // bez „noopener” w window.open (wtedy zwraca null i nie da się wykryć blokady) — opener odcinany ręcznie
        for (const x of links) { const w = window.open(x.href, '_blank'); if (w) w.opener = null; else blocked++; }
        if (blocked) flash('', 'Przeglądarka nie otworzyła ' + cnt(blocked, 'karty', 'kart', 'kart') + ' — zezwól tej stronie na wyskakujące okna i spróbuj ponownie.', 'error');
      } })) })];
}

function onStatusDone(doneIds) {
  for (const id of doneIds) S.lv.selection.delete(String(id));
  api('orders:meta').then(m => { S.meta = m; if (S.listBox && !S.listBox.hidden) renderSegs(); }).catch(() => {});
  S.lv.reload();
}

// ─── Zmiana statusu (1 lub wiele zamówień; porcje + postęp + ponowienie) ─────

/** orders: [{ id, number, statusId }]; host: element, w którym pokazujemy potwierdzenie, postęp i podsumowanie. */
function startStatusChange(host, orders, targetId, onDone) {
  const target = statusName(targetId);
  const todo = orders.filter(o => String(o.statusId) !== String(targetId));
  const skipped = orders.length - todo.length;
  if (!todo.length) { flash('', 'Wszystkie wybrane zamówienia mają już status „' + target + '”.'); return; }
  const numOf = new Map(orders.map(o => [String(o.id), o.number || o.id]));
  const byStatus = new Map();
  for (const o of todo) byStatus.set(String(o.statusId), (byStatus.get(String(o.statusId)) || 0) + 1);
  const from = [...byStatus].map(([id, n]) => statusName(id) + ' (' + n + ')').join(', ');
  const close = () => host.replaceChildren();
  const box = el('div', { class: 'card ord-dialog', role: 'dialog', 'aria-label': 'Zmiana statusu zamówień' });
  host.replaceChildren(box);
  const doneAll = [];

  const confirmStep = () => box.replaceChildren(
    el('h3', null, 'Zmienić status ' + cnt(todo.length, 'zamówienie', 'zamówienia', 'zamówień') + '?'),
    el('p', null, 'Z: ', el('strong', null, from), el('br'), 'Na: ', statusPill(targetId, target)),
    skipped ? el('p', { class: 'muted small' }, skipped + ' ' + plural(skipped, 'zamówienie ma', 'zamówienia mają', 'zamówień ma') + ' już ten status — pominięto.') : null,
    el('p', { class: 'muted small' }, 'Zmiana zostanie zapisana w Selly (może uruchomić powiadomienia dla klientów, jeśli tak skonfigurowano status).'),
    el('div', { class: 'ord-actions' },
      el('button', { type: 'button', class: 'secondary', id: 'ordCancel', onclick: close }, 'Anuluj'),
      gateWrite(el('button', { type: 'button', class: 'primary', id: 'ordConfirm', onclick: () => run(todo.map(o => String(o.id))) }, 'Zmień status na „' + target + '”'), ['zamowienia', 'przesylki'])));

  async function run(ids) {
    const batch = Math.max(1, Number(S.meta && S.meta.maxStatusBatch) || 50);
    const bar = el('progress', { max: String(ids.length), value: '0', id: 'ordProgress', 'aria-label': 'Postęp zmiany statusu' });
    const label = el('div', { class: 'muted small', role: 'status' }, 'Zapisuję: 0 z ' + ids.length);
    box.replaceChildren(el('h3', null, 'Zmieniam status na „' + target + '”…'), bar, label);
    const { done, failed, gone = [] } = await setStatusInChunks(api, ids, targetId, { batch, onProgress: (n, all) => { bar.value = n; label.textContent = 'Zapisuję: ' + n + ' z ' + all; } });
    doneAll.push(...done);
    goneAll.push(...gone);
    summary(failed);
    // usunięte w Selly: znikają z zaznaczenia i z listy (serwer usunął je już z kopii)
    if ((done.length || gone.length) && onDone) onDone([...done, ...gone]);
  }
  const goneAll = [];

  function summary(failed) {
    const again = failed.filter(f => !f.uncertain);   // „mogło się zmienić” najpierw do sprawdzenia: ponowienie mogłoby wysłać klientowi drugi e-mail
    box.replaceChildren(
      el('h3', null, failed.length ? 'Zmiana statusu zakończona z błędami' : 'Status zmieniony'),
      el('p', { id: 'ordSummary' }, 'Zmieniono: ', el('strong', null, String(doneAll.length)), ' · nieudane: ', el('strong', null, String(failed.length))),
      goneAll.length ? el('p', { class: 'notice info', id: 'ordGone', title: 'Selly nie ma już tych zamówień (usunięto je w panelu Selly). Panel usunął je też ze swojej listy — nie trzeba nic robić.' },
        'Usunięte w Selly (' + goneAll.length + '): ' + goneAll.slice(0, 10).map(id => numOf.get(id) || id).join(', ') + (goneAll.length > 10 ? '…' : '') + ' — zniknęły też z listy OSA.') : null,
      failed.length ? el('ul', { class: 'ord-fails' }, failed.slice(0, 20).map(f => el('li', null, el('strong', null, numOf.get(f.id) || f.id), ' — ' + f.error)),
        failed.length > 20 ? el('li', { class: 'muted' }, '… i ' + (failed.length - 20) + ' więcej') : null) : null,
      el('div', { class: 'ord-actions' },
        again.length ? el('button', { type: 'button', class: 'primary', id: 'ordRetry', title: 'Spróbuj ponownie tylko dla zamówień, którym nie udało się zmienić statusu (bez tych, które trzeba najpierw sprawdzić)', onclick: () => run(again.map(f => f.id)) }, 'Ponów nieudane (' + again.length + ')') : null,
        el('button', { type: 'button', class: 'secondary', id: 'ordClose', onclick: close }, 'Zamknij')));
  }
  confirmStep();
  box.scrollIntoView && box.scrollIntoView({ block: 'nearest' });
}

// ─── Eksport ────────────────────────────────────────────────────────────────

/** Wartość zamówienia po rabatach (kwota do zapłaty); starsza odpowiedź serwera bez pola due — wartość przed rabatem. */
function orderValue(r) { return r.due != null ? r.due : r.total; }

function exportTable(rows) {
  return {
    file: 'zamowienia', sheet: 'Zamówienia',
    columns: [
      { header: 'Numer', type: 'text' }, { header: 'Data', type: 'text' }, { header: 'Status', type: 'text' }, { header: 'Imię i nazwisko', type: 'text' }, { header: 'Firma', type: 'text' },
      { header: 'E-mail', type: 'text' }, { header: 'Telefon', type: 'text' }, { header: 'Miasto', type: 'text' }, { header: 'Dostawa', type: 'text' }, { header: 'Płatność', type: 'text' },
      { header: 'Stan płatności', type: 'text' }, { header: 'Zapłacono (zł)', type: 'number' }, { header: 'Kwota do zapłaty (zł)', type: 'number' }, { header: 'Nr przesyłki', type: 'text' }, { header: 'Wartość (zł)', type: 'number' }, { header: 'Pozycji', type: 'number' }, { header: 'Komentarz klienta', type: 'text' }, { header: 'Zamówione produkty', type: 'text' },
      { header: 'Województwo', type: 'text' }, { header: 'Rodzaj podmiotu', type: 'text' }, { header: 'Tytuł orszaku', type: 'text' }, { header: 'Tagi', type: 'text' }, { header: 'Licencja → woj.', type: 'text' },
    ],
    rows: rows.map(r => [r.number, dateStr(r.date), statusName(r.statusId), fullName(r.firstName, r.lastName), r.company || '', r.email || '', r.phone || '', r.city || '', r.delivery || '', r.payment || '',
      ...payExport(r), r.tracking || '', orderValue(r) == null ? '' : Number(orderValue(r)), r.itemCount == null ? '' : r.itemCount, r.comment || '', r.productsText || '',
      osaExport(r).woj, osaExport(r).kind, osaExport(r).title, osaExport(r).tags, licenseExport(r)]),
  };
}
const saveTable = (t, kind) => (kind === 'xlsx' ? downloadXlsx(t, '') : downloadCsv(tableMatrix(t), t.file, ''));

async function exportAll(kind) {
  try {
    const { rows: part, total } = await fetchAllRows(page => api('orders:list', listParams(curQ(), { page, pageSize: 200 })), EXPORT_MAX, 'zamówienia');
    saveTable(exportTable(part), kind);
    if (total > EXPORT_MAX) flash('', 'Plik zawiera pierwsze ' + EXPORT_MAX + ' z ' + total + ' zamówień — zawęź filtry, aby dostać resztę');
  } catch (e) { flash('', 'Nie udało się pobrać zamówień: ' + (e.message || 'błąd')); }
}

function exportItems() {
  const sel = S.lv.selectedRows(), total = S.lv.data ? S.lv.data.total || 0 : 0, tot = Math.min(total, EXPORT_MAX);
  const noSel = 'Najpierw zaznacz zamówienia w tabeli';
  return [
    { label: 'Zaznaczone — Excel (.xlsx)', count: sel.length, title: sel.length ? 'Arkusz z zaznaczonymi zamówieniami' : noSel, run: () => saveTable(exportTable(sel), 'xlsx') },
    { label: 'Zaznaczone — CSV (.csv)', count: sel.length, title: sel.length ? 'Plik tekstowy (separator „;”, UTF-8) z zaznaczonymi zamówieniami' : noSel, run: () => saveTable(exportTable(sel), 'csv') },
    { label: 'Cały wynik filtra — Excel (.xlsx)', count: tot, title: 'Wszystkie zamówienia pasujące do bieżących filtrów, nie tylko ta strona', run: () => exportAll('xlsx') },
    { label: 'Cały wynik filtra — CSV (.csv)', count: tot, title: 'Wszystkie zamówienia pasujące do bieżących filtrów, nie tylko ta strona', run: () => exportAll('csv') },
  ];
}

// ─── Szczegóły ──────────────────────────────────────────────────────────────

const textVal = v => (v == null ? '' : typeof v === 'object' ? (Array.isArray(v) ? v.map(textVal).filter(Boolean).join(', ') : Object.entries(v).map(([k, x]) => k + ': ' + textVal(x)).join(', ')) : String(v));

async function renderDetail(id, opts) {
  // opts.preview: podgląd obok listy (widok „lista + podgląd”) — ta sama karta i te same zapytania; zamiast „Wróć do listy” i ‹ › link do pełnej karty, bez wpisu w „Ostatnio otwarte”
  const pv = !!(opts && opts.preview), seqK = pv ? 'prevSeq' : 'routeSeq', my = ++S[seqK], alive = () => my === S[seqK], box = S.detailBox;
  // Szkielet w kształcie karty: nagłówek (z działającym „Wróć do listy”) i tabela pozycji — treść nie „wskakuje” w puste miejsce
  const backLink = () => pv ? el('a', { href: '#/zamowienia/' + encodeURIComponent(id), class: 'btn-secondary', id: 'ordFull', title: 'Otwiera pełną kartę tego zamówienia (na liście: Enter; środkowy przycisk myszy albo Ctrl+klik — w nowej karcie)' }, 'Otwórz pełną kartę')
    : el('a', { href: S.listHash, class: 'btn-link', id: 'ordBack', title: 'Wróć do listy z zachowanymi filtrami, wyszukiwaniem i stroną' }, '← ' + backLabel('Zamówienia', S.listHash));   // potwierdzenie przy niezapisanych zmianach — strażnik routera
  box.replaceChildren(
    el('div', { class: 'card ord-hero' }, el('div', { class: 'ord-detail-top' }, backLink()), loadingBox('Pobieram zamówienie…')),
    el('div', { class: 'card ord-skel', 'aria-hidden': 'true' }, loadingBox('Pozycje', { variant: 'table', cols: ['Produkt', 'Ilość', 'Cena brutto (zł)', 'Wartość (zł)'], rows: 3 })));
  let r;
  const pre = pv ? null : S.pre; if (!pv) S.pre = null;
  noteRow('ordTable', id);   // po powrocie (także po przejściu ‹ ›, nawet zanim karta się wczyta) lista podświetla ostatnio oglądane zamówienie
  try { r = await (pre && pre.k === 'get' && pre.id === String(id) ? pre.p : api('orders:get', { id })); } catch (e) {
    if (!alive()) return;
    if (e && e.code === 410) {
      // Usunięte w Selly (serwer potwierdził drugim sprawdzeniem i usunął z kopii): spokojny komunikat, powrót do listy, lista odświeża się sama
      if (S.lv) S.lv.reload({ background: true });
      box.replaceChildren(el('div', { class: 'card ord-hero' }, emptyState({ id: 'ordGone', role: 'status', text: e.message || 'To zamówienie zostało usunięte w Selly.',
        hint: 'Tak się dzieje, gdy ktoś usunie zamówienie bezpośrednio w Selly. Nic więcej nie trzeba robić — lista zamówień odświeża się sama.',
        action: [el('a', { href: S.listHash, class: 'btn-secondary', id: 'ordGoneBack', title: 'Wróć do listy z zachowanymi filtrami, wyszukiwaniem i stroną' }, '← Wróć do listy')] })));
      return;
    }
    box.replaceChildren(isUnavailable(e) ? unavailableBox() : el('div', { class: 'card ord-hero' }, emptyState({ cls: 'error', id: 'ordLoadError', role: 'alert', text: 'Nie udało się pobrać zamówienia: ' + (e.message || 'błąd'),
      hint: 'Spróbuj ponownie za chwilę. Jeśli zamówienie zostało usunięte albo adres jest błędny — wróć do listy.',
      action: [backLink(), el('button', { type: 'button', class: 'secondary', id: 'ordLoadRetry', title: 'Pobiera zamówienie jeszcze raz', onclick: () => renderDetail(id, opts) }, '↻ Spróbuj ponownie')] })));
    return;
  }
  if (!alive()) return;
  const o = r.order || {}, products = o.products || [];
  const number = o.number || o.order_number || ('#' + id);
  if (!pv) noteVisit({ t: 'order', id, label: String(number) });
  const dlg = el('div', { id: 'ordDetailDlg' });
  const reload = () => { api('orders:meta').then(m => { S.meta = m; }).catch(() => {}).then(() => { if (alive()) renderDetail(id, opts); }); if (pv && S.lv) S.lv.reload({ background: true }); };   // podgląd: wiersz listy od razu z nowym statusem
  let card = null;
  const stId = String(o.status_id != null ? o.status_id : '');
  const order1 = [{ id: String(id), number, statusId: stId }];
  const statusMenu = menuButton({ id: 'ordDetailStatus', label: 'Zmień status', cls: 'secondary small-btn', title: 'Ustaw inny status tego zamówienia (przed zmianą pokażemy potwierdzenie)',
    items: () => S.meta.statuses.map(s => ({ label: s.name, title: String(s.id) === stId ? 'Aktualny status' : 'Ustaw status „' + s.name + '”', run: async () => { if (card && card.C.dirty() && !await askConfirm('W karcie są niezapisane zmiany — zmiana statusu przeładuje kartę i je odrzuci. Kontynuować?', { title: 'Niezapisane zmiany', confirmLabel: 'Kontynuuj' })) return; startStatusChange(dlg, order1, String(s.id), () => { S.lv.selection.delete(String(id)); reload(); }); } })) });

  const moves = r.moves || [];
  const MOVE = { przyjecie: 'Przyjęcie', przesuniecie: 'Przesunięcie', wydanie: 'Wydanie', korekta: 'Korekta' };
  const movesCard = moves.length ? el('div', { class: 'card' }, el('div', { class: 'card-head' }, el('h2', null, 'Ruchy magazynowe ', el('span', { class: 'ord-count', title: 'Liczba ruchów magazynowych tego zamówienia' }, String(moves.length))), el('div', { class: 'sub' }, 'Wydania i inne ruchy zapisane w panelu OSA dla tego zamówienia.')),
    el('div', { class: 'table-wrap' }, el('table', { id: 'ordMoves' }, el('thead', null, el('tr', null, ['Czas', 'Rodzaj', 'Produkt', 'Ilość', 'Autor'].map(h => el('th', null, el('span', { title: h }, h))))),
      el('tbody', null, moves.map(m => el('tr', null, el('td', { class: 'nw' }, m.time || (m.ms ? dateStr(new Date(m.ms).toISOString()) : '')), el('td', null, MOVE[m.type] || m.type || ''),
        el('td', null, m.productName || m.productId || ''), el('td', { class: 'n' }, String(m.qty == null ? '' : m.qty)), el('td', null, m.author || '')))))) ) : null;

  const events = r.events;
  const evKey = (e, ks) => { for (const k of ks) if (e[k] != null && e[k] !== '') return e[k]; return ''; };
  const evType = e => textVal(evKey(e, ['event_type', 'name', 'type', 'title', 'event', 'status_name', 'action']));
  const evComments = (events || []).filter(e => /komentarz|notatk|uwag/i.test(evType(e))).length;
  const eventsCard = el('div', { class: 'card' }, el('div', { class: 'card-head' }, el('h2', null, 'Historia zdarzeń ',
    events && events.length ? el('span', { class: 'ord-count', id: 'ordEventsCount', title: 'Liczba zdarzeń w historii zamówienia (z Selly)' }, String(events.length)) : null,
    evComments ? el('span', { class: 'ord-count cm', id: 'ordEventsComments', title: 'W tym komentarze i notatki dopisane w historii zdarzeń' }, 'komentarze: ' + evComments) : null)),
    r.eventsError || events == null ? el('div', { class: 'notice warn', role: 'status' }, 'Nie udało się pobrać historii zdarzeń z Selly' + (r.eventsError ? ' (' + textVal(r.eventsError) + ')' : '') + '. Reszta danych zamówienia jest aktualna.')
      : events.length ? el('ul', { class: 'ord-events', id: 'ordEvents' }, events.map(e => el('li', null,
        el('span', { class: 'muted nw' }, dateStr(evKey(e, ['date', 'created', 'created_at', 'time', 'datetime']))), ' ',
        el('strong', null, evType(e)), ' ',
        el('span', null, textVal(evKey(e, ['description', 'text', 'comment', 'message', 'content']))), ' ',
        evKey(e, ['user', 'author', 'admin', 'user_name']) ? el('span', { class: 'muted' }, '· ' + textVal(evKey(e, ['user', 'author', 'admin', 'user_name']))) : null)))
        : el('div', { class: 'empty' }, 'Brak zdarzeń dla tego zamówienia.'));

  const stName = o.status_name || statusName(stId);
  // wiersz listy zamówień (kopia panelu) — raz dla sekcji „Orszak”, linku do klienta w nagłówku i zdjęć pozycji
  const rowP = findRow(number);
  card = buildOrderCard({ id, order: o, exact: r.exact, meta: S.meta, adminUrl: adminUrl(), sellyUrl: sellyOrderUrl(id), onSaved: () => {}, row: rowP,
    status: { name: stName, tone: statusTone(stName), nodes: [statusPill(stId, stName), statusMenu] } });
  S.guard = () => card.C.dirty();
  const osaHost = el('div', { id: 'ordOsaCard' });
  fillOsa(osaHost, rowP, alive);
  const ago = daysAgo(o.date);
  box.replaceChildren(
    el('div', { class: 'card ord-hero' },
      el('div', { class: 'ord-detail-top' },
        backLink(), pv ? null : neighborLinks(id),
        el('span', { class: 'spacer' }),
        freshLabel(r),
        el('button', { type: 'button', class: 'ghost live-btn', id: 'ordDetailRefresh', title: 'Pobierz to zamówienie z Selly jeszcze raz',
          onclick: async () => { if (card && card.C.dirty() && !await askConfirm('W karcie są niezapisane zmiany — odświeżenie je odrzuci. Kontynuować?', { title: 'Niezapisane zmiany', confirmLabel: 'Kontynuuj' })) return; renderDetail(id, opts); } }, '↻ Odśwież'),
        card.menu),
      el('div', { class: 'card-head ord-hero-head' }, el('h2', { id: 'ordTitle' }, 'Zamówienie ' + number),
        el('div', { class: 'sub', id: 'ordDate', title: 'Data złożenia zamówienia' }, dateStr(o.date) + (ago ? ' · ' + ago : '')), card.marks),
      card.facts,
      dlg),
    card.next,
    card.notes,
    el('div', { class: 'ord-grid' }, card.grid),
    card.items, card.totals, card.invoices, card.sellyFields, card.sellyOnly, card.sellyMeta,
    osaHost, movesCard, eventsCard, card.dock);
}

/** Wiersz listy zamówień dla numeru: z bieżącej strony listy albo jednym zapytaniem do kopii panelu (bez Selly). */
async function findRow(number) {
  const hit = S.lv && S.lv.data && (S.lv.data.rows || []).find(x => String(x.number) === String(number));
  if (hit) return hit;
  try { const r = await api('orders:list', { q: String(number), pageSize: 10 }); return r.rows.find(x => String(x.number) === String(number)) || null; } catch (e) { return null; }
}

/** „odświeżono teraz” (zamówienie pobrane z Selly przy otwarciu karty) albo „dane z HH:MM” (kopia panelu — z powodem). */
function freshLabel(r) {
  const hm = ms => new Date(ms).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  if (r.liveMs) {
    return el('span', { class: 'muted small tip', id: 'ordFresh', 'data-live': '1', title: 'Zamówienie pobrane z Selly przy otwarciu karty (' + new Date(r.liveMs).toLocaleTimeString('pl-PL') + ') — dane są aktualne.' + (r.changed ? ' Kopia w panelu została przy tym zaktualizowana.' : '') },
      Date.now() - r.liveMs < 60000 ? 'odświeżono teraz' : 'odświeżono o ' + hm(r.liveMs));
  }
  const when = r.syncedMs ? new Date(r.syncedMs).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : '—';
  return el('span', { class: 'muted small tip', id: 'ordFresh', 'data-live': '0', title: (r.liveError || 'Nie udało się teraz zapytać Selly.') + ' Pokazujemy kopię zamówienia z panelu (synchronizowaną z Selly co minutę).' },
    'dane z ' + when);
}

/** Sekcja „Orszak (z notatki)”: dane klienta przypisanego do zamówienia (wiersz z listy zamówień ma dołączone pola notatki). */
async function fillOsa(host, rowP, alive) {
  const row = await rowP;
  if (!alive()) return;
  const head = el('div', { class: 'card-head' }, el('h2', null, 'Orszak (z notatki)'), el('div', { class: 'sub' }, 'Dane z notatki klienta przypisanego do zamówienia'));
  if (!row || !row.clientId) { host.replaceChildren(el('div', { class: 'card' }, head, el('p', { class: 'muted', id: 'ordOsaNone' }, 'To zamówienie nie jest powiązane z klientem z notatką (np. zakup bez konta), więc nie ma danych orszaku.'))); return; }
  const pairs = osaDetailPairs(row);
  if (Number(row.hasLicense)) pairs.push(['Licencja → woj.', licenseExport(row), 'Zamówienie z licencją: województwo z notatki albo przybliżone z kodu pocztowego dostawy']);
  const dlEl = dl(pairs);
  host.replaceChildren(el('div', { class: 'card' }, head, dlEl.children.length ? dlEl : el('p', { class: 'muted', id: 'ordOsaNone' }, 'Klient nie ma w notatce danych orszaku.'),
    el('a', { href: '#/klienci/' + encodeURIComponent(row.clientId), class: 'btn-link', title: 'Otwiera kartę klienta przypisanego do zamówienia' }, 'Karta klienta →')));
}

// ─── Trasa ──────────────────────────────────────────────────────────────────

function show(which) {
  S.metaBox.hidden = which !== 'meta';
  if (S.listBox) S.listBox.hidden = which !== 'list';
  S.detailBox.hidden = which !== 'detail';
}

async function mountRoute() {
  const route = S.route, my = ++S.routeSeq;
  if (!S.meta) {
    show('meta');
    S.metaBox.replaceChildren(el('div', { class: 'card' }, loadingBox('Wczytuję zamówienia…')));
    // lista / karta startują równolegle z orders:meta (bez dodatkowej rundy); renderują się po obu odpowiedziach
    S.pre = null;
    if (route.id) S.pre = { k: 'get', id: String(route.id), p: api('orders:get', { id: route.id }) };
    else S.pre = { k: 'list', p: api('orders:list', listParams(stateOf(route.query))) };
    S.pre.p.catch(() => {});
    await ensureMeta();
    if (my !== S.routeSeq) return;
    if (!S.meta) {
      S.pre = null;
      S.metaBox.replaceChildren(S.metaErr && isUnavailable(S.metaErr) ? unavailableBox() : unavailableBox(S.metaErr ? 'Nie udało się otworzyć zamówień: ' + S.metaErr.message : MSG_UNAVAILABLE));
      return;
    }
  }
  if (!S.lv) buildList();
  registerListKeys({ screen: 'zamowienia', table: 'ordTable', filters: 'ordFiltersBtn', export: 'ordExport', cols: 'ordColsBtn', search: 'ordSearch', back: 'ordBack', select: true,
    // karta zamówienia — główne akcje z klawiatury (na liście te litery mają znaczenie listy: kontrolek karty wtedy nie widać)
    extra: [{ keys: ['e'], label: 'E', desc: 'Karta: edytuj pierwszą sekcję (Tab — kolejne pola; Ctrl S — zapisz z podglądem)', sel: '#ordTiles [id^="ordEdit-"]' },
      { keys: ['s'], label: 'S', desc: 'Karta: zmień status (↑ ↓ wybór, Enter zatwierdza, Esc zamyka)', id: 'ordDetailStatus' },
      { keys: ['i'], label: 'I', desc: 'Karta: wystaw fakturę', id: 'ordInvIssue' },
      { keys: ['o'], label: 'O', desc: 'Karta: oznacz jako opłacone (z podglądem)', id: 'ordMarkPaid' },
      { keys: ['p'], label: 'P', desc: 'Karta: utwórz list przewozowy (otwiera Przesyłki z tym zamówieniem)', id: 'ordShipGo' },
      { keys: ['c'], label: 'C', desc: 'Karta: kopiuj numer zamówienia', id: 'ordNumCopy' },
      { keys: ['r'], label: 'R', desc: 'Karta: odśwież dane zamówienia', id: 'ordDetailRefresh' },
      // lista: rozwijanie produktów, filtr produktów, zapisane filtry, widok „lista + podgląd” (podpowiedzi „(W)”, „(Z)”… dopisuje rejestr skrótów)
      { keys: ['w'], label: 'W', desc: 'Lista: rozwiń / zwiń wszystkie produkty w zamówieniach', id: 'ordExpandAll' },
      { keys: ['z'], label: 'Z', desc: 'Lista: filtr „zawiera produkt” — otwiera filtry i przechodzi do pola wyszukiwania produktu', id: 'ordProdSearch', run: () => focusProd(false) },
      { keys: ['b'], label: 'B', desc: 'Lista: filtr „nie zawiera produktu” (wykluczenie) — otwiera filtry i przechodzi do pola', id: 'ordXprodSearch', run: () => focusProd(true) },
      { keys: ['m'], label: 'M', desc: 'Lista: otwórz menu „Zapisane filtry”', id: 'ordViewsMenu' },
      { keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], label: '1–9', desc: 'Lista: włącz zapisany zestaw filtrów nr 1–9 (kolejność jak w „Zapisane filtry”; ponownie — wyłącz)', run: e => !S.route.id && !!S.ui.fx && S.ui.fx.applyNth(Number(e && e.key) - 1) },
      { keys: ['v'], label: 'V', desc: 'Lista: przełącz widok „lista / lista + podgląd” (szeroki ekran; w podglądzie ↑ ↓ zmienia zamówienie, Enter otwiera pełną kartę)', id: 'ordSplitBtn' }] });
  if (route.id || !(SPLIT.ctl && SPLIT.ctl.shown())) S.guard = null;   // podgląd obok listy zostaje przy zmianie filtrów — jego niezapisane zmiany nadal chronione
  if (route.id) { if (SPLIT.ctl) SPLIT.ctl.leave(); S.lv.stop(); show('detail'); renderDetail(route.id); return; }
  show('list');
  S.lv.mount(route.query);
  S.listHash = location.hash || '#/zamowienia';   // po mount: adres już bez frazy (?q= z linku)
  splitSync();   // widok „lista + podgląd” (opt-in): układ i karta z ?sel= — po wysłaniu zapytania listy
}

// #/zamowienia/kompletacja?ids=… → zamowieniaKompletacja.js, #/zamowienia/faktury → zamowieniaFaktury.js, #/zamowienia/nowe → zamowienieNowe.js
const SUBS = {
  kompletacja: { load: () => import('./zamowieniaKompletacja.js?v=56c844f7'), show: (m, host, on, q) => m.showPick(host, on, q) },
  faktury: { load: () => import('./zamowieniaFaktury.js?v=56c844f7'), show: (m, host, on) => m.showInvoices(host, on) },
  nowe: { load: () => import('./zamowienieNowe.js?v=56c844f7'), show: (m, host, on, q) => m.showNewOrder(host, on, q) },
};
const SUB_MODS = {};
S.subSeq = 0;
const loadSub = async k => SUB_MODS[k] || (SUB_MODS[k] = await SUBS[k].load());

export default {
  id: 'zamowienia',
  title: 'Zamówienia',
  routes: ['', '<id>'],
  mount(el0, params) {
    applyBadgePrefs();
    if (!S.root) {
      S.root = el0;
      S.metaBox = el('div'); S.detailBox = el('div'); S.metaBox.hidden = S.detailBox.hidden = true;
      el0.append(S.metaBox, S.detailBox);
    }
    S.route = { id: params && params.parts && params.parts[0] || '', query: params && params.query };
    // Podwidoki (kompletacja, faktury, nowe zamówienie) wczytywane dopiero przy wejściu na ich adres — lista ładuje mniej plików
    const key = SUBS[S.route.id] ? S.route.id : '', seq = ++S.subSeq;
    for (const k of Object.keys(SUB_MODS)) if (k !== key) SUBS[k].show(SUB_MODS[k], el0, false);
    if (key) {
      S.routeSeq++; S.guard = null; if (SPLIT.ctl) SPLIT.ctl.leave(); if (S.lv) S.lv.stop(); show('');
      loadSub(key).then(m => { if (seq === S.subSeq) SUBS[key].show(m, el0, true, params && params.query); }).catch(e => { if (seq === S.subSeq) flash('', 'Nie udało się wczytać widoku — odśwież stronę. ' + ((e && e.message) || ''), 'error'); });
      return;
    }
    mountRoute();
  },
  unmount() { if (SUB_MODS.nowe) SUBS.nowe.show(SUB_MODS.nowe, S.root, false); S.routeSeq++; S.subSeq++; S.guard = null; if (SPLIT.ctl) SPLIT.ctl.leave(); if (S.lv) S.lv.stop(); },
};
