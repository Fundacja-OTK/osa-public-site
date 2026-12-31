// Moduł „Klienci”: lista z wyszukiwarką (#/klienci?q=..&page=..) i szczegóły (#/klienci/<id>).
// Dane i zapisy: backend Cloudflare (akcje clients:list, clients:get, clients:update — notatka klienta).
// Grupy (ekran, zmiana na karcie, masowo z listy) i limit zamówień: klienciGrupy.js; import CSV (#/klienci/import): klienciImport.js.
import { el, flash, store, menuButton, downloadXlsx, downloadCsv, tableMatrix, dateStr, fullName, isUnavailable, loadingBox, sellyLink, dl, fetchAllRows, copyToClipboard, money } from '../core/ui.js?v=56c844f7';
import { freshStamp } from '../core/liveRefresh.js?v=56c844f7';
import { showWhenDirty } from '../core/dirty.js?v=56c844f7';
import { listView } from '../core/listView.js?v=56c844f7';
import { api, ctx } from '../core/client.js?v=56c844f7';
import { go, addLeaveGuard, placeMark } from '../core/router.js?v=56c844f7';
import { importRetry } from '../core/preload.js?v=56c844f7';
import { noteVisit } from '../core/recents.js?v=56c844f7';
import { listHashOf, backLabel } from '../core/recents.js?v=56c844f7';
import { registerListKeys } from '../core/shortcuts.js?v=56c844f7';
import { clientForm, saveWithMargin } from './klienciForm.js?v=56c844f7';
import { mountBlockToggle } from './klienciBlokada.js?v=56c844f7';
import { askConfirm } from '../core/confirm.js?v=56c844f7';
import { addressesFold, pricesFold, affiliateFold, relatedBlock, sellyOnlyBlock } from './klienciExtra.js?v=56c844f7';
import { renderGroups, leaveGroups, cardGroup, limitFold, bulkGroupDialog, sellyGroups, mergeGroups, groupName } from './klienciGrupy.js?v=56c844f7';
import { noteStatusFold, clientPaymentsFold, producerDiscountsFold, blockedProducersFold, subaccountsFold, erpInvoicesFold, renderNotes, renderSubPerms, renderReadView, leaveNative, READ_VIEW_IDS } from './klienciNatywne.js?v=56c844f7';
import { OSA_CLEAR, readOsa, writeOsa, osaParams, osaActive, osaBar, osaBadges, osaExport, osaDetailPairs, applyBadgePrefs } from '../core/osa.js?v=56c844f7';

const SELLY_FALLBACK = 'https://takimarket.pl/adm/';
// Filtry z Selly (lista klientów): nazwy jak w parametrach akcji clients:list
const FILTERS = ['registered', 'nip', 'level', 'group', 'sp', 'country', 'type', 'newsletter', 'blocked', 'lapsed'];
const SIZES = [25, 50, 100, 200];
// Gotowe widoki „Widoki ▾”: [nazwa, parametry adresu, opis] (bez wyszukiwanej frazy — to dane osób)
// Sezon 1.07–30.06 (jak w licencjach); etykieta „2026/27” liczona z daty — nazwy widoków zależą od bieżącego sezonu
const seasonYearNow = (d = new Date()) => d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear();
const seasonLbl = y => (y - 1) + '/' + String(y).slice(2);
const CUR_SEASON = seasonLbl(seasonYearNow()), PREV_SEASON = seasonLbl(seasonYearNow() - 1);
const CLI_VIEWS = [
  ['Najnowsi klienci', '', 'Wszyscy klienci, od ostatnio zarejestrowanych (widok domyślny)'],
  ['Firmy (z NIP)', 'nip=yes', 'Klienci z wpisanym NIP — zwykle firmy kupujące na fakturę'],
  ['Firmy bez poziomu cen', 'nip=yes&level=0&group=none', 'Konta z NIP na cenniku detalicznym (poziom 0, bez rabatu) i bez grupy — firmy do przeglądu: nadaj im poziom cen i grupę hurtową'],
  ['Nie kupili w sezonie ' + CUR_SEASON, 'lapsed=yes', 'Mają ostatnie zamówienie w poprzednim sezonie (' + PREV_SEASON + ', od 1.07 do 30.06), a w bieżącym (od 1.07) jeszcze żadnego — do kontaktu. Liczone z kopii zamówień panelu'],
  ['Zarejestrowani', 'registered=yes', 'Klienci z kontem (loginem) w sklepie'],
  ['Goście (bez konta)', 'registered=no', 'Dane z zamówień bez zakładania konta'],
  ['Zapisani na newsletter', 'newsletter=yes', 'Klienci, którzy zgodzili się na newsletter'],
  ['Z blokadą zamówień', 'blocked=yes', 'Klienci, którym wyłączono składanie zamówień w sklepie'],
];
// Eksport czyta z bazy panelu (nie z Selly — nie zużywa limitu API); górna granica tylko jako bezpiecznik
const EXPORT_MAX = 50000;
const MSG_UNAVAILABLE = 'Moduł Klienci wymaga backendu Cloudflare — chwilowo niedostępny, użyj panelu Selly.';

const S = { groupOpts: null, facets: null, meta: null, root: null, lv: null, ui: {}, detailBox: null, listHash: listHashOf('klienci') || '#/klienci', routeSeq: 0, route: null };

const adminUrl = () => (ctx.boot && ctx.boot.adminUrl) || SELLY_FALLBACK;
const sellyClientUrl = id => adminUrl() + '?a=klienci.view&id=' + encodeURIComponent(id);
const isOn = v => v === true || v === 1 || v === '1' || v === 'true';
const dayStr = d => (d ? String(d).slice(0, 10) : '');
// Układ zależny od ekranu (CSS robi resztę): telefon ≤ 640 px; tablet poziomo z dotykiem = lista + podgląd karty obok
const mq = q => typeof matchMedia === 'function' && matchMedia(q).matches;
const isPhone = () => mq('(max-width: 640px)');
const canSplit = () => mq('(pointer: coarse) and (min-width: 1000px) and (orientation: landscape)');
const isListHash = h => /^#\/klienci(\?|$)/.test(h || '');
/** Poziom cen słowami: indywidualny rabat ma pierwszeństwo (tak liczy sklep); detaliczny = '' przy short (domyślny, bez szumu). */
const levelLabel = (lv, disc, short) => (Number(disc) > 0 ? 'rabat ' + String(disc).replace('.', ',') + '%'
  : lv == null || lv === '' ? '' : Number(lv) === 0 ? (short ? '' : 'detaliczny') : 'rabaty — poziom ' + lv);

function unavailableBox(extra) {
  return el('div', { class: 'card' }, el('div', { class: 'empty error' },
    el('p', null, el('strong', null, extra || MSG_UNAVAILABLE)),
    el('p', null, sellyLink('Otwórz klientów w panelu Selly ↗', adminUrl() + '?a=klienci', 'Otwiera listę klientów w panelu administracyjnym Selly w nowej karcie')),
    el('p', null, el('button', { type: 'button', class: 'secondary', onclick: () => mountRoute() }, 'Spróbuj ponownie'))));
}

// ─── Lista (wspólny komponent core/listView.js) ─────────────────────────────

/** Parametry clients:list ze stanu listy (filtry z Selly płasko, jak w akcji). */
// Pola „Szukaj w ▾” (klucze = allowlista CLIENT_SEARCH w worker/modules/catalog.js); null = wszystkie
const CLI_SEARCH_IN = [
  { key: 'name', label: 'nazwa', tip: 'Imię i nazwisko klienta' },
  { key: 'email', label: 'e-mail', tip: 'Adres e-mail' },
  { key: 'phone', label: 'telefon', tip: 'Numer telefonu' },
  { key: 'company', label: 'firma', tip: 'Nazwa firmy z danych do faktury' },
  { key: 'city', label: 'miasto', tip: 'Miasto z adresu wysyłki' },
  { key: 'nip', label: 'NIP', tip: 'NIP z danych do faktury' },
  { key: 'notes', label: 'notatka', tip: 'Notatka klienta' },
  { key: 'id', label: 'numer ID', tip: 'Numer ID klienta w Selly' },
];
const listParams = (st, extra) => Object.assign({ sort: st.sort, dir: st.dir, pageSize: st.size, page: st.page }, st.q ? { q: st.q } : {}, st.q && S.lv && S.lv.searchIn() ? { searchIn: S.lv.searchIn() } : {}, osaParams(st),
  Object.fromEntries(FILTERS.filter(k => st.filters[k]).map(k => [k, st.filters[k]])), extra);

const COLS = [
  { key: 'name', label: 'Nazwa', sort: true, locked: true, tip: 'Imię i nazwisko klienta oraz firma. Znaczniki #tag pochodzą z notatki klienta w Selly.', tipHeader: false, cell: r => el('td', null,
    el('a', { href: '#/klienci/' + encodeURIComponent(r.id), class: 'cell-name', onclick: noteListHash }, r.name || r.email || ('Klient ' + r.id)),
    r.company ? el('div', { class: 'cell-sub' }, r.company) : null,
    rowSummary(r),
    r.clientType === 'SUBACCOUNT_CLIENT' ? el('span', { class: 'tag', title: 'Subkonto — konto podrzędne innego klienta' }, 'subkonto') : null,
    isOn(r.blocked) ? el('span', { class: 'tag tip cli-blk', title: 'Klient ma blokadę składania zamówień w sklepie (zdejmiesz ją na karcie klienta)' }, 'zablokowany') : null,
    osaBadges(r, patch => S.lv.set(patch), false, S.facets)) },
  { key: 'id', label: 'ID', sort: true, def: false, num: true, cls: 'nw', tip: 'Numer klienta w Selly', tipHeader: false },
  { key: 'email', label: 'E-mail', sort: true, tip: 'Adres e-mail klienta (login w sklepie)', tipHeader: false },
  { key: 'phone', label: 'Telefon', cls: 'nw', tip: 'Numer telefonu klienta', tipHeader: false },
  { key: 'city', label: 'Miasto', sort: true, tip: 'Miasto z adresu wysyłki klienta', tipHeader: false },
  { key: 'nip', label: 'NIP', def: false, cls: 'nw', tip: 'NIP z danych do faktury', tipHeader: false },
  { key: 'group', label: 'Grupa', def: false, tip: 'Grupa klienta (nazwa z Selly albo nazwa własna panelu; grupy: Więcej ▾ → Grupy klientów)', tipHeader: false, cell: r => groupLabel(r) },
  { key: 'country', label: 'Państwo', def: false, tip: 'Państwo z adresu klienta', tipHeader: false },
  { key: 'login', label: 'Ostatnie logowanie', sort: true, firstDir: 'desc', def: false, cls: 'nw', tip: 'Kiedy klient ostatnio zalogował się do sklepu', tipHeader: false, cell: r => dayStr(r.lastLogin) },
  { key: 'level', label: 'Poziom cen', def: false, tip: 'Cennik klienta: detaliczny, poziom rabatów 1–3 albo indywidualny rabat procentowy', cell: r => levelLabel(r.level, r.discount) },
  { key: 'lastOrder', label: 'Ostatnie zamówienie', sort: true, firstDir: 'desc', cls: 'nw', tip: 'Data najnowszego zamówienia klienta w kopii zamówień panelu', cell: r => dayStr(r.lastOrder) },
  { key: 'prevValue', label: 'Wartość ' + PREV_SEASON, sort: true, num: true, cls: 'nw', tip: 'Suma wartości zamówień klienta z poprzedniego sezonu (' + PREV_SEASON + ', 1.07–30.06), bez zamówień anulowanych i odrzuconych (jak raporty sprzedaży). Kolumna tylko w widoku „Nie kupili w sezonie ' + CUR_SEASON + '”', cell: r => (r.prevValue == null ? '—' : money(r.prevValue) + ' zł') },
  { key: 'orders', label: 'Zamówień', sort: true, num: true, tip: 'Liczba zamówień klienta w kopii zamówień panelu (dopasowanie po koncie klienta lub e-mailu)', cell: r => String(r.orders == null ? 0 : r.orders) },
  { key: 'created', label: 'Utworzony', sort: true, firstDir: 'desc', cls: 'nw', tip: 'Data założenia konta klienta w sklepie', tipHeader: false, cell: r => dayStr(r.created) },
];
/** Skrót wiersza (karta listy na telefonie i lista w podglądzie na tablecie; na komputerze ukryty — dane są w kolumnach):
 *  miejscowość · grupa albo poziom cen · liczba zamówień · ostatnie zamówienie. */
function rowSummary(r) {
  const n = Number(r.orders) || 0, grp = groupLabel(r) || levelLabel(r.level, r.discount, true);
  const parts = [r.city ? ['cli-city', r.city, 'Miejscowość z adresu wysyłki'] : null, grp ? ['cli-grp', grp, groupLabel(r) ? 'Grupa klienta' : 'Poziom cen klienta'] : null,
    [n ? 'cli-ord' : 'cli-ord none', n ? n + ' zam.' : 'bez zamówień', 'Liczba zamówień w kopii zamówień panelu'],
    r.lastOrder ? ['cli-last', 'ost. ' + dayStr(r.lastOrder), 'Data ostatniego zamówienia'] : null].filter(Boolean);
  return el('div', { class: 'cli-sum' }, parts.map(([c, t, tip]) => el('span', { class: c, title: tip }, t)));
}
/** Adres listy do „← Wróć do listy” — tylko z widoku listy (w podglądzie obok karty adres to już karta). */
function noteListHash() { if (isListHash(location.hash)) S.listHash = location.hash; }

// Szybkie filtry dotykiem (chipy nad listą): te same parametry co panel „Filtry”, łączone (i); „Wszyscy” zdejmuje tylko je
const QUICK = [
  ['blocked', 'yes', 'Zablokowani', 'Klienci z blokadą składania zamówień w sklepie'],
  ['nip', 'yes', 'Z NIP', 'Klienci z NIP w danych do faktury (firmy, szkoły, parafie)'],
  ['level', 'custom', 'Z rabatem', 'Klienci z indywidualnym rabatem procentowym'],
  ['group', 'none', 'Bez grupy', 'Klienci nieprzypisani do żadnej grupy'],
  ['type', 'SUBACCOUNT_CLIENT', 'Subkonta', 'Tylko subkonta (konta podrzędne innych klientów)'],
];
function quickChips() {
  const btn = (key, val, label, tip) => el('button', { type: 'button', class: 'chip', 'data-k': key || '', 'aria-pressed': 'false', title: tip, onclick: () => {
    const f = { ...S.lv.state.filters };
    if (!key) for (const [k] of QUICK) f[k] = ''; else f[key] = f[key] === val ? '' : val;
    S.quickTap = true;
    S.lv.set({ filters: f });
  } }, label);
  const node = el('div', { class: 'cli-quick', id: 'cliQuick', role: 'group', 'aria-label': 'Szybkie filtry' },
    btn('', '', 'Wszyscy', 'Bez szybkich filtrów (pozostałe filtry i wyszukiwanie zostają)'), QUICK.map(q => btn(...q)));
  node.sync = st => {
    const f = st.filters || {};
    for (const b of node.children) {
      const k = b.dataset.k, q = QUICK.find(x => x[0] === k);
      b.setAttribute('aria-pressed', String(k ? !!q && f[k] === q[1] : !QUICK.some(x => f[x[0]])));
    }
  };
  return node;
}

// Filtry z Selly; pierwsza opcja („wszyscy”, „bez ograniczeń”) = brak filtra
const fsel = (key, label, tip, options) => ({ key, label, tip, options, id: 'cliF_' + key, all: false });
const FILTER_DEFS = [
  fsel('registered', 'Rejestracja', 'Klient zarejestrowany ma konto z loginem w sklepie; niezarejestrowany to dane z zamówienia gościa', [['', 'wszyscy'], ['yes', 'zarejestrowani'], ['no', 'niezarejestrowani']]),
  fsel('nip', 'NIP', 'Czy klient ma wpisany NIP w danych do faktury', [['', 'bez ograniczeń'], ['yes', 'z NIP'], ['no', 'bez NIP']]),
  fsel('level', 'Poziom cen', 'Który cennik stosuje sklep wobec klienta; „z indywidualnym rabatem” = rabat procentowy większy od zera', [['', 'wszystkie'], ['0', 'detaliczny'], ['1', 'rabaty — poziom 1'], ['2', 'rabaty — poziom 2'], ['3', 'rabaty — poziom 3'], ['custom', 'z indywidualnym rabatem']]),
  fsel('group', 'Grupa', 'Grupa klientów w Selly (liczba w nawiasie = klientów w grupie)', [['', 'wszystkie']]),
  fsel('sp', 'Opiekun', 'Pracownik przypisany do klienta w Selly (liczba w nawiasie = klientów). Nazwiska pochodzą z listy opiekunów na karcie zamówienia w Selly; „nr …” to numer bez dopasowanego nazwiska.', [['', 'wszyscy'], ['0', 'bez opiekuna']]),
  fsel('country', 'Państwo', 'Państwo z adresu klienta', [['', 'wszystkie']]),
  fsel('type', 'Rodzaj konta', 'Konto podstawowe albo subkonto (podrzędne konto firmy)', [['', 'wszystkie'], ['CLIENT', 'konta podstawowe'], ['SUBACCOUNT_CLIENT', 'subkonta']]),
  fsel('blocked', 'Blokada zamówień', 'Klienci z włączoną blokadą składania zamówień w sklepie (pole „Zablokowane składanie zamówień przez klienta” w Selly; blokadę ustawisz na karcie klienta)', [['', 'bez ograniczeń'], ['yes', 'zablokowani'], ['no', 'bez blokady']]),
  fsel('lapsed', 'Sezon', 'Klienci z ostatnim zamówieniem w poprzednim sezonie (' + PREV_SEASON + ', 1.07–30.06) i bez zamówień w bieżącym (' + CUR_SEASON + ', od 1.07); liczone z kopii zamówień', [['', 'bez ograniczeń'], ['yes', 'nie kupili w sezonie ' + CUR_SEASON]]),
  fsel('newsletter', 'Newsletter', 'Czy klient zapisał się na newsletter', [['', 'bez ograniczeń'], ['yes', 'zapisani'], ['no', 'niezapisani']]),
];
const groupOpts = () => mergeGroups((S.meta && S.meta.groups) || [], S.groupOpts || []);
const handlerOf = id => (((S.meta && S.meta.handlers) || []).find(h => String(h.id) === String(id)) || {}).name || '';
/** „nazwisko (nr X)”, a bez dopasowania sam numer — numer zawsze widać, bo to on jest zapisany u klienta. */
const handlerLabel = (id, name) => (name ? name + ' (nr ' + id + ')' : 'nr ' + id);
/** Opiekun na karcie (odświeża się po wczytaniu słowników). */
function handlerText(id) {
  const node = el('span');
  const paint = () => { const name = handlerOf(id); node.textContent = handlerLabel(id, name); node.title = name ? 'Nazwisko z listy opiekunów na karcie zamówienia w Selly, dopasowane po numerze pracownika (zgodność numerów niesprawdzona). U klienta zapisany jest numer.' : 'Numer pracownika zapisany u klienta — nie ma do niego nazwiska na liście opiekunów z karty zamówienia.'; };
  paint();
  loadMeta();   // wejście prosto na kartę: słowników jeszcze nikt nie pobrał
  if (S.metaP) S.metaP.then(paint);
  return node;
}
const groupLabel = r => (r.groupId && String(r.groupId) !== '0' ? groupName(groupOpts(), r.groupId) : '');
/** Nazwy grup z Selly (natywna lista, raz na 5 min) — do kolumny „Grupa” i menu „Przypisz do grupy”. Błąd = zostają numery / nazwy własne. */
function loadGroupOpts() {
  if (S.groupOptsLoading || S.groupOpts) return;
  S.groupOptsLoading = true;
  sellyGroups().then(r => { S.groupOpts = r.ok ? r.groups : []; if (S.lv && S.lv.data && !S.lv.node.hidden) S.lv.render(); }).finally(() => { S.groupOptsLoading = false; });
}
function syncFacets() {
  const f = S.meta || {};
  S.lv.setOptions('group', [['', 'wszystkie'], ['none', 'bez grupy'], ...(f.groups || []).map(g => [String(g.id), (g.name || 'Grupa nr ' + g.id) + ' (' + g.count + ')'])]);
  S.lv.setOptions('sp', [['', 'wszyscy'], ['0', 'bez opiekuna'], ...(f.handlers || []).filter(h => h.n > 0).map(h => [String(h.id), handlerLabel(h.id, h.name) + ' (' + h.n + ')'])]);
  S.lv.setOptions('country', [['', 'wszystkie'], ...(f.countries || []).map(c => [c.name, c.name + ' (' + c.n + ')'])]);
}
function loadMeta() {
  if (S.facets || S.facetsLoading) return;
  S.facetsLoading = true;
  S.metaP = api('clients:meta').then(m => { S.meta = m || {}; S.facets = (m && m.facets) || {}; syncFacets(); S.ui.osa.sync(); }).catch(() => {}).then(() => { S.facetsLoading = false; });
}

/** Pasek zaznaczenia: przypisanie do grupy (podgląd → potwierdzenie → zapis po kolei, klienciGrupy.js). */
function bulkActions(rows) {
  const u = S.ui;
  const picked = () => rows.map(r => ({ id: String(r.id), name: r.name || r.email || 'Klient ' + r.id, groupId: r.groupId }));
  const start = (id, name) => bulkGroupDialog(u.dlg, picked(), { id, name }, { groups: groupOpts(), onDone: ids => { for (const x of ids) S.lv.selection.delete(x); S.lv.reload(); } });
  return [
    el('a', { href: '#/klienci/grupy', class: 'btn-secondary', title: 'Brakuje grupy? Utwórz ją na ekranie „Grupy klientów”' }, 'Nowa grupa…'),
    menuButton({ id: 'cliGroupMenu', label: 'Przypisz do grupy', cls: 'primary', write: 'klienci', title: 'Ustaw grupę wszystkim zaznaczonym klientom (najpierw pokażemy podgląd zmiany do potwierdzenia)',
      items: () => [...groupOpts().map(g => ({ label: g.name, count: g.count || null, title: 'Przypisz zaznaczonych klientów do grupy „' + g.name + '”', run: () => start(g.id, g.name) })),
        { label: 'Usuń z grupy (bez grupy)', title: 'Zaznaczeni klienci nie będą należeć do żadnej grupy', run: () => start('0', 'bez grupy') }] })];
}

function buildList() {
  const u = S.ui;
  u.exportBtn = menuButton({ id: 'cliExport', label: 'Eksport', cls: 'secondary', title: 'Pobierz cały wynik wyszukiwania do pliku Excel lub CSV', items: () => {
    const tot = Math.min(S.lv.data ? S.lv.data.total : 0, EXPORT_MAX);
    const tip = 'Wszyscy klienci pasujący do wyszukiwania, nie tylko ta strona';
    return [{ label: 'Cały wynik — Excel (.xlsx)', count: tot, title: tip, run: () => exportAll('xlsx') }, { label: 'Cały wynik — CSV (.csv)', count: tot, title: tip, run: () => exportAll('csv') }];
  } });
  u.moreBtn = menuButton({ id: 'cliMore', label: 'Więcej', cls: 'secondary', title: 'Grupy klientów, import z pliku CSV i funkcje dostępne tylko w panelu Selly', items: () => [
    { label: 'Grupy klientów', title: 'Grupy z Selly: nazwy, liczba klientów, dodawanie nowej grupy', run: () => go('/klienci/grupy') },
    { label: 'Notatki klientów', title: 'Klienci z wpisaną notatką — filtr otwarte / zamknięte (z Selly)', run: () => go('/klienci/notatki') },
    { label: 'Uprawnienia subkont', title: 'Co mogą subkonta na poziomie pełnym, średnim i niskim (z Selly, zmiana po potwierdzeniu)', run: () => go('/klienci/subkonta-uprawnienia') },
    { label: 'Adresy klientów', title: 'Adresy zapisane w Selly (podgląd; zmiana adresu — na karcie klienta)', run: () => go('/klienci/adresy') },
    { label: 'Faktury ERP', title: 'Faktury ERP klientów: filtr po numerze, datach i płatności (tylko podgląd)', run: () => go('/klienci/faktury-erp') },
    { label: 'Ceny produktów klientów', title: 'Indywidualne ceny produktów dla klientów (podgląd; zmiana ceny — na karcie klienta)', run: () => go('/klienci/ceny-produktow') },
    { label: 'Importuj klientów z pliku CSV', title: 'Plik czytany w przeglądarce → sprawdzenie bez zapisu (błędy, duplikaty) → dodanie po potwierdzeniu', run: () => go('/klienci/import') },
    { label: 'Import CSV w Selly ↗', title: 'Oryginalny import Selly (inny układ pliku, bez podglądu przed zapisem)', run: () => window.open(adminUrl() + '?a=klienci', '_blank', 'noopener') },
    { label: 'Eksport CSV w Selly ↗', title: 'Oryginalny eksport Selly (z polami, których panel nie pokazuje)', run: () => window.open(adminUrl() + '?a=klienci', '_blank', 'noopener') }] });
  u.addBtn = el('a', { write: 'klienci', href: '#/klienci/nowy', class: 'btn-primary', id: 'cliAdd', title: 'Dodaj nowego klienta (konto w sklepie)' }, '+ Dodaj klienta');
  u.osa = osaBar({ prefix: 'cliOsa', withLicense: false, tagMode: true, getQ: () => S.lv.state, apply: patch => S.lv.set(patch), facets: () => S.facets });
  // Pasek OSA zwijany: domyślnie jedna linia z podsumowaniem; wybór pamiętany w tej przeglądarce (localStorage w try/catch w store())
  const OSA_OPEN_KEY = 'osa-cli-osabar';
  const osaOpen = () => store(OSA_OPEN_KEY) === true;
  u.osaBtn = el('button', { type: 'button', class: 'ghost cli-osa-toggle', id: 'cliOsaToggle', 'aria-controls': 'cliOsaBar' });
  u.osaBar = u.osa.node;
  const osaSummary = () => {
    const Q = S.lv ? S.lv.state : {}, n = k => (Q[k] ? String(Q[k]).split(',').filter(Boolean).length : 0);
    const parts = [['województwa', n('woj')], ['rodzaje', n('kind')], ['tytuły', n('title')], ['tagi', n('tag')]].filter(x => x[1]).map(x => x[0] + ' ' + x[1]);
    if (Q.lic) parts.push('z licencją');
    if (Q.nodata && parts.length) parts.push('także bez danych');
    return parts.length ? 'aktywne: ' + parts.join(', ') : 'bez filtrów';
  };
  u.osaRender = () => {
    const open = osaOpen();
    u.osaBar.hidden = !open;
    u.osaBtn.replaceChildren(el('span', null, open ? '★ Orszak ▴' : '★ Orszak ▾'), el('span', { class: 'muted small' }, ' · ' + osaSummary()));
    u.osaBtn.setAttribute('aria-expanded', String(open));
    u.osaBtn.title = open ? 'Zwiń filtry orszaku (województwo, rodzaj podmiotu, tytuł, tagi z notatki klienta)' : 'Rozwiń filtry orszaku: województwo, rodzaj podmiotu, tytuł i tagi z notatki klienta. Aktywne filtry działają także po zwinięciu.';
  };
  u.osaBtn.onclick = () => { store(OSA_OPEN_KEY, !osaOpen()); u.osaRender(); };
  u.osaWrap = el('div', { class: 'cli-osa-wrap', id: 'cliOsaWrap' }, u.osaBtn, u.osaBar);
  u.osaRender();
  u.dlg = el('div', { id: 'cliDlg' });
  u.quick = quickChips();
  // Telefon: wyszukiwarka pod kciukiem — przycisk u dołu ekranu, gdy pole szukania zniknęło przy przewijaniu (CSS pokazuje go tylko ≤ 640 px)
  u.find = el('button', { type: 'button', class: 'secondary cli-find', id: 'cliFind', hidden: true, title: 'Wróć do pola wyszukiwania klientów', 'aria-label': 'Szukaj klientów',
    onclick: () => { const q = document.getElementById('cliSearch'); if (!q) return; q.scrollIntoView({ block: 'center' }); q.focus({ preventScroll: true }); } }, '⌕ Szukaj');
  // Telefon / tablet w pionie: filtry jako arkusz od dołu — „Gotowe” zamyka (na komputerze ukryte, panel jest obok listy)
  u.fpDone = el('button', { type: 'button', class: 'secondary cli-fp-done', id: 'cliFpDone', title: 'Zamknij filtry i pokaż listę (wybrane filtry zostają)',
    onclick: () => { S.fpUser = false; S.lv.openFilters(false); const b = document.getElementById('cliFiltersBtn'); if (b) b.focus({ preventScroll: true }); } }, 'Gotowe — pokaż klientów');
  const sellyList = () => sellyLink('Panel Selly ↗', adminUrl() + '?a=klienci', 'Otwiera listę klientów w panelu Selly w nowej karcie');
  S.lv = listView({
    id: 'cli', route: '/klienci', title: 'Klienci', storeKey: 'klienci',
    memQ: true,   // fraza (nazwiska, e-maile, telefony, NIP) tylko w pamięci karty — nie w adresie / historii przeglądarki
    intro: [el('div', { class: 'sub' }, 'Klienci sklepu (kopia odświeżana w tle). Kliknij klienta, aby zobaczyć dane, zamówienia i notatkę.')],
    hideCol: c => c.key === 'prevValue' && !(S.lv && S.lv.state.filters && S.lv.state.filters.lapsed),
    columns: COLS, columnsStore: 'osa-cli-cols', defaultSort: { key: 'created', dir: 'desc' }, sizes: SIZES, defaultSize: 50, sizeStore: 'osa-cli-size',
    search: { fields: CLI_SEARCH_IN, placeholder: 'Szukaj: nazwisko, e-mail, telefon, firma, miasto, NIP, notatka', label: 'Szukaj klientów', tip: 'Szuka w nazwie, e-mailu, telefonie, firmie, mieście wysyłki, NIP, notatce klienta i numerze ID' },
    filters: FILTER_DEFS, filtersTip: 'Dodatkowe filtry: rejestracja, NIP, poziom cen, grupa, kraj, rodzaj konta, blokada zamówień, newsletter',
    views: { storeKey: 'osa-cli-views', dropQ: true, example: 'np. Firmy z NIP', presets: CLI_VIEWS },
    extra: { read: readOsa, write: writeOsa, clear: OSA_CLEAR, active: osaActive },
    headActions: [u.addBtn], actions: [u.exportBtn, u.moreBtn], top: [u.quick, u.osaWrap, u.dlg, u.find], panelNodes: [u.fpDone],
    noun: ['klient', 'klienci', 'klientów'], loadingText: 'Pobieram klientów…', errorText: 'Nie udało się pobrać klientów',
    emptyFiltered: 'Brak klientów pasujących do wyszukiwania i filtrów.', empty: 'Brak klientów.',
    errorBox: (e, retry) => (isUnavailable(e) ? el('div', { class: 'empty error' }, MSG_UNAVAILABLE, ' ', sellyList(),
      el('div', null, el('button', { type: 'button', class: 'secondary', id: 'cliRetry', onclick: retry }, 'Spróbuj ponownie'))) : null),
    errorExtra: sellyList,
    keepOnReturn: true, load: st => api('clients:list', listParams(st)),
    onSync: st => {
      u.osa.sync(); u.osaRender(); if (S.meta) syncFacets(); u.quick.sync(st);
      // na wąskim ekranie aktywny filtr nie otwiera sam panelu (zasłaniałby listę) — licznik „Filtry (N)” i chipy pokazują, co działa
      if (mq('(max-width: 979px)') && !S.fpUser) S.lv.openFilters(false);
      S.quickTap = false;
    },
    rowClass: r => (S.split && String(r.id) === String(S.route && S.route.id) ? 'cli-cur' : ''),
    fresh: { source: 'kopii klientów' },
    above: d => (d.loading ? el('div', { class: 'notice warn', id: 'cliLoading', role: 'status' }, 'Trwa pierwsze pobieranie klientów ze sklepu — lista może być niepełna. Odśwież stronę za chwilę.') : null),
    open: r => openClient(r.id),
    select: { noun: ['klienta', 'klientów', 'klientów'], label: r => 'klienta ' + (r.name || r.id), actions: bulkActions, onClear: () => u.dlg.replaceChildren() },
  });
  S.lv.node.classList.add('ord-list', 'cli-list');
  S.root.append(S.lv.node);
  const fb = document.getElementById('cliFiltersBtn') || S.lv.node.querySelector('#cliFiltersBtn');
  if (fb) fb.addEventListener('click', () => { S.fpUser = fb.getAttribute('aria-expanded') === 'true'; });
  const q = S.lv.node.querySelector('#cliSearch');
  if (q && typeof IntersectionObserver === 'function') new IntersectionObserver(es => { for (const e of es) u.find.hidden = e.isIntersecting || !q.offsetParent; }).observe(q);
}
function openClient(id) { noteListHash(); go('/klienci/' + encodeURIComponent(id)); }

async function exportAll(kind) {
  try {
    const { rows, total } = await fetchAllRows(page => api('clients:list', listParams(S.lv.state, { page, pageSize: 200 })), EXPORT_MAX, 'klientów');
    const t = {
      file: 'klienci', sheet: 'Klienci',
      columns: [{ header: 'ID', type: 'text' }, { header: 'Nazwa', type: 'text' }, { header: 'Firma', type: 'text' }, { header: 'NIP', type: 'text' }, { header: 'E-mail', type: 'text' }, { header: 'Telefon', type: 'text' },
        { header: 'Miasto', type: 'text' }, { header: 'Państwo', type: 'text' }, { header: 'Grupa', type: 'text' }, { header: 'Zamówień', type: 'number' }, { header: 'Utworzony', type: 'text' }, { header: 'Ostatnie logowanie', type: 'text' },
        { header: 'Notatka', type: 'text' },
        { header: 'Województwo', type: 'text' }, { header: 'Rodzaj podmiotu', type: 'text' }, { header: 'Tytuł orszaku', type: 'text' }, { header: 'Tagi', type: 'text' }],
      rows: rows.map(r => [r.id, r.name || '', r.company || '', r.nip || '', r.email || '', r.phone || '', r.city || '', r.country || '', groupLabel(r), Number(r.orders) || 0, dayStr(r.created), dayStr(r.lastLogin),
        r.notes || '', osaExport(r).woj, osaExport(r).kind, osaExport(r).title, osaExport(r).tags]),
    };
    if (kind === 'xlsx') downloadXlsx(t, ''); else downloadCsv(tableMatrix(t), t.file, '');
    if (total > EXPORT_MAX) flash('', 'Plik zawiera pierwsze ' + EXPORT_MAX + ' z ' + total + ' klientów — zawęź wyszukiwanie, aby dostać resztę');
  } catch (e) { flash('', 'Nie udało się pobrać klientów: ' + (e.message || 'błąd')); }
}

// ─── Szczegóły ──────────────────────────────────────────────────────────────

function addressBlock(o, p) {
  const g = k => o[p + '_' + k] || '';
  const lines = [fullName(g('first_name'), g('last_name')), g('company'), g('nip') ? 'NIP: ' + g('nip') : '', g('address'), fullName(g('postcode'), g('city'))].filter(Boolean);
  return lines.length ? el('div', null, lines.map(l => el('div', null, l))) : el('span', { class: 'muted' }, 'brak danych');
}

/** Sekcja karty zwijana nagłówkiem (telefon: domyślnie zwinięte poza najważniejszymi — `openPhone`). */
function secFold(id, title, sub, body, openPhone, extraCls) {
  return el('details', { class: 'card fold cli-sec' + (extraCls ? ' ' + extraCls : ''), id, open: openPhone || !isPhone() ? true : null },
    el('summary', { title: sub || title }, el('h2', null, title), sub ? el('span', { class: 'muted small' }, sub) : null), body);
}
/** Sekcje „z Selly” (ładowane na żądanie) w jednej grupie zwijanej. Odwracalne: GROUP_SELLY = false wraca do osobnych sekcji jedna pod drugą. */
const GROUP_SELLY = true;
function sellyGroup(folds) {
  if (!GROUP_SELLY) return folds;
  return el('details', { class: 'card fold cli-sec cli-selly-group', id: 'cliSellyGroup' },
    el('summary', { title: 'Dodatkowe dane klienta pobierane z Selly dopiero po rozwinięciu danej sekcji: adresy, ceny, rabaty, producenci, status notatki, limit, program partnerski, faktury ERP' },
      el('h2', null, 'Więcej z Selly (' + folds.length + ')'), el('span', { class: 'muted small' }, 'Adresy dodatkowe, ceny, rabaty, producenci, limit zamówień i inne — pobierane po rozwinięciu')),
    el('div', { class: 'kf-fold-body cli-selly-body' }, folds));
}
/** Kontakt w nagłówku karty: link (tel: / mailto:) + „kopiuj” (44 px przy dotyku). */
function contactItem(kind, value, href) {
  const what = kind === 'tel' ? 'numer telefonu' : 'adres e-mail';
  return el('span', { class: 'cli-ct cli-ct-' + kind },
    el('a', { href, class: 'cli-ct-link', id: kind === 'tel' ? 'cliTel' : 'cliMail', title: kind === 'tel' ? 'Zadzwoń do klienta' : 'Napisz e-mail do klienta' },
      el('span', { class: 'cli-ct-ico', 'aria-hidden': 'true' }, kind === 'tel' ? '☎' : '✉'), value),
    el('button', { type: 'button', class: 'ghost cli-copy', id: kind === 'tel' ? 'cliTelCopy' : 'cliMailCopy', title: 'Kopiuj ' + what, 'aria-label': 'Kopiuj ' + what,
      onclick: () => copyToClipboard(value, null, 'Skopiowano ' + what) }, '⧉'));
}
const telHref = p => 'tel:' + String(p).replace(/[^\d+]/g, '');
const normNote = v => String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim();

async function renderDetail(id) {
  const my = ++S.routeSeq, box = S.detailBox;
  box.replaceChildren(el('div', { class: 'card' }, loadingBox('Pobieram klienta…')));
  let r;
  try { r = await api('clients:get', { id }); } catch (e) {
    if (my !== S.routeSeq) return;
    box.replaceChildren(isUnavailable(e) ? unavailableBox() : el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Nie udało się pobrać klienta: ' + (e.message || 'błąd'),
      el('div', null, el('a', { href: S.listHash, class: 'btn-secondary' }, '← Wróć do listy'), ' ', el('button', { type: 'button', class: 'secondary', onclick: () => renderDetail(id) }, 'Spróbuj ponownie')))));
    return;
  }
  if (my !== S.routeSeq) return;
  const c = r.client || {};
  const name = fullName(c.first_name, c.last_name) || c.invoice_company || c.email || ('Klient ' + id);
  noteVisit({ t: 'client', id, label: fullName(c.first_name, c.last_name) || c.invoice_company || ('Klient ' + id) });   // bez e-maila w „Ostatnich”
  const stName = sid => { const s = (r.statuses || []).find(x => String(x.id) === String(sid)); return s ? s.name : (sid == null || sid === '' ? '—' : 'Status ' + sid); };

  // Notatka z edycją
  const noteHost = el('div', { id: 'cliNoteBox' });
  const showNote = () => noteHost.replaceChildren(
    c.notes ? el('p', { class: 'cli-note-text', id: 'cliNoteText' }, c.notes) : el('p', { class: 'muted', id: 'cliNoteText' }, 'Brak notatki.'),
    el('button', { type: 'button', class: 'secondary', write: 'klienci', id: 'cliNoteEdit', title: 'Edytuj notatkę klienta (zapisze się w Selly)', onclick: () => editNote() }, 'Edytuj notatkę'),
    c.notes && ctx.boot && ctx.boot.isAdmin ? [' ', el('button', { type: 'button', class: 'danger', id: 'cliNoteDel', title: 'Usuwa treść notatki klienta w Selly (tylko administrator panelu; nie da się cofnąć)', onclick: deleteNote }, 'Usuń notatkę')] : null);
  async function deleteNote() {
    if (!await askConfirm('Usunąć notatkę tego klienta w Selly? Treści nie da się przywrócić z panelu.', { title: 'Usunąć notatkę?', confirmLabel: 'Usuń', danger: true })) return;
    const here = placeMark(noteHost);
    try { await api('clients:noteDelete', { id, confirm: true }); flash('', 'Notatka usunięta w Selly'); if (here()) { S.note = null; renderDetail(id); } }
    catch (e) { flash('', e.message || 'Nie udało się usunąć notatki'); }
  }
  function editNote(draft) {
    const ta = el('textarea', { id: 'cliNoteInput', rows: '5', maxlength: '5000', 'aria-label': 'Notatka klienta' });
    ta.value = draft ? draft.text : c.notes || '';
    const moved = draft && normNote(draft.base) !== normNote(c.notes);   // ktoś zmienił notatkę, zanim zapisaliśmy swoją
    const msg = el('div', { role: 'status' });
    const save = el('button', { type: 'button', class: 'primary', write: 'klienci', id: 'cliNoteSave', title: 'Zapisuje notatkę w Selly', onclick: async () => {
      save.disabled = true;
      const here = placeMark(noteHost);   // w trakcie zapisu można otworzyć innego klienta — jego karty i notatki nie ruszamy
      try { await api('clients:update', { id, notes: ta.value }); flash('', 'Notatka zapisana w Selly'); if (here()) { S.note = null; renderDetail(id); } }
      catch (e) { save.disabled = false; if (!here()) flash('', 'Notatka klienta ' + id + ' nie zapisała się: ' + (e.message || 'błąd'), 'error'); msg.replaceChildren(el('div', { class: 'notice error' }, 'Nie udało się zapisać: ' + (e.message || 'błąd'))); }
    } }, 'Zapisz');
    // „Zapisz” tylko przy rzeczywistej zmianie treści (CRLF = LF, spacje na brzegach bez znaczenia); „Anuluj” zawsze
    const sync = () => { const d = normNote(ta.value) !== normNote(c.notes); S.note = d ? { id, text: ta.value, base: c.notes || '' } : null; showWhenDirty(save, d, ta); };
    ta.addEventListener('input', sync);
    noteHost.replaceChildren(ta, msg, el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', id: 'cliNoteCancel', onclick: () => { S.note = null; showNote(); } }, 'Anuluj'), save));
    if (moved) msg.replaceChildren(el('div', { class: 'notice warn', id: 'cliNoteMoved' }, 'Notatka zmieniła się w międzyczasie. Teraz: „' + (c.notes || '(pusta)') + '”. Zapis zastąpi ją Twoją wersją — dopisz, czego brakuje.'));
    sync();
    if (!draft) ta.focus();
  }
  showNote();
  if (S.note && S.note.id === id) editNote(S.note);

  // Zamówienia: najnowsze pierwsze; na telefonie wiersz = karta i najpierw 5, reszta po „Pokaż wszystkie”
  const orders = r.orders || [];
  const paid = orders.reduce((s, o) => s + (Number(o.paid) || 0), 0);
  const cut = isPhone() && orders.length > 5;
  const ordRow = (o, i) => el('tr', { class: cut && i >= 5 ? 'cli-more-row' : null, hidden: cut && i >= 5 ? true : null },
    el('td', { class: 'nw', 'data-label': 'Numer' }, el('a', { href: '#/zamowienia/' + encodeURIComponent(o.id), class: 'cell-name' }, o.number || 'ID ' + o.id)), el('td', { class: 'nw', 'data-label': 'Data' }, dateStr(o.date)),
    el('td', { 'data-label': 'Status' }, stName(o.statusId)), el('td', { class: 'n nw', 'data-label': 'Zapłacono (zł)' }, o.paid != null && o.paid !== '' && !isNaN(Number(o.paid)) ? money(o.paid) : '—'));
  const ordTable = orders.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'cliOrders', class: 'cli-orders' }, el('thead', null, el('tr', null,
    el('th', null, el('span', { title: 'Numer zamówienia — kliknij, aby zobaczyć szczegóły' }, 'Numer')), el('th', null, el('span', { title: 'Data złożenia zamówienia' }, 'Data')),
    el('th', null, el('span', { title: 'Aktualny status zamówienia w Selly' }, 'Status')), el('th', { class: 'n' }, el('span', { title: 'Kwota uznana w Selly za zapłaconą, w złotych' }, 'Zapłacono (zł)')))),
    el('tbody', null, orders.map(ordRow)))) : el('div', { class: 'empty' }, r.ordersNote || 'Klient nie ma zamówień.');
  const moreOrd = cut ? el('button', { type: 'button', class: 'secondary', id: 'cliOrdersAll', onclick: ev => { for (const t of box.querySelectorAll('#cliOrders .cli-more-row')) t.hidden = false; ev.currentTarget.remove(); } }, 'Pokaż wszystkie (' + orders.length + ')') : null;
  const ordersCard = secFold('cliOrdersSec', 'Zamówienia klienta (' + orders.length + ')', 'Dopasowane po koncie klienta lub e-mailu; najnowsze pierwsze (do 200).', el('div', null, orders.length && r.ordersNote ? el('p', { class: 'muted small', id: 'cliOrdersNote' }, r.ordersNote) : null, ordTable, moreOrd), orders.length > 0 || !!r.ordersNote);

  const osaCard = el('div', { id: 'cliOsaCard' }), relHost = el('div'), blockHost = el('span', { id: 'cliBlockHost', class: 'cli-block' });
  mountBlockToggle(blockHost, id, () => sellyLink('Blokada zamówień w Selly ↗', sellyClientUrl(id), 'Otwiera kartę klienta w Selly — tam ustawisz blokadę składania zamówień'));
  fillOsa(osaCard, id, my);
  const fresh = freshStamp({ id: 'cliCard', source: 'kopii klientów', onRefresh: () => renderDetail(id) });
  fresh.set(r.syncedMs);
  const level = levelLabel(c.price_level, c.discount);
  const city = c.ship_city || c.invoice_city || '';
  const editHref = '#/klienci/' + encodeURIComponent(id) + '/edytuj';
  const fact = (label, value, tip, cls) => el('div', { class: 'cli-fact' + (cls ? ' ' + cls : '') },
    el('span', { class: 'cli-fact-l' + (tip ? ' tip' : ''), title: tip || null }, label), el('span', { class: 'cli-fact-v' }, value));
  const last = orders[0];
  const hero = el('div', { class: 'card cli-hero' },
    el('div', { class: 'ord-detail-top cli-top' },
      el('a', { href: S.listHash, class: 'btn-secondary', id: 'cliBack', title: S.split ? 'Zamknij podgląd klienta (lista zostaje)' : 'Wróć do listy z zachowanym wyszukiwaniem i stroną' }, S.split ? '× Zamknij podgląd' : '← ' + backLabel('Klienci', S.listHash)),
      el('span', { class: 'spacer' }), fresh.node),
    el('div', { class: 'cli-id' },
      el('h2', { id: 'cliTitle' }, name),
      el('div', { class: 'sub' }, [c.invoice_company && c.invoice_company !== name ? c.invoice_company : '', city, 'ID ' + id].filter(Boolean).join(' · ')),
      el('div', { class: 'cli-marks' },
        isOn(c.block) ? el('span', { class: 'tag tip cli-blk', title: 'Klient ma blokadę składania zamówień w sklepie (stan z kopii; aktualny pokazuje przełącznik niżej)' }, 'zablokowany') : null,
        c.client_type === 'SUBACCOUNT_CLIENT' ? el('span', { class: 'tag tip', title: 'Subkonto — konto podrzędne innego klienta (konto główne: sekcja „Subkonta”)' }, 'subkonto') : null,
        Number(c.discount) > 0 || Number(c.price_level) > 0 ? el('span', { class: 'tag tip', title: 'Cennik stosowany wobec klienta' }, level) : null)),
    c.email || c.phone ? el('div', { class: 'cli-contact' }, c.phone ? contactItem('tel', String(c.phone), telHref(c.phone)) : null, c.email ? contactItem('mail', String(c.email), 'mailto:' + c.email) : null) : null,
    el('div', { class: 'cli-facts' },
      fact('Zamówień', String(orders.length), 'Zamówienia dopasowane po koncie klienta lub e-mailu (kopia panelu, do 200)'),
      fact('Ostatnie', last ? el('a', { href: '#/zamowienia/' + encodeURIComponent(last.id), title: 'Otwórz najnowsze zamówienie' }, dayStr(last.date)) : '—', 'Data najnowszego zamówienia klienta'),
      fact('Zapłacono', orders.length ? money(paid) + ' zł' : '—', 'Suma kwot uznanych w Selly za zapłacone we wszystkich zamówieniach z listy'),
      fact('Grupa', cardGroup(id, c.group_id, { meta: (S.meta && S.meta.groups) || [], onSaved: () => { S.groupOpts = null; if (my === S.routeSeq) renderDetail(id); } }), 'Grupa klienta w Selly — „Zmień” przypisuje klienta do innej grupy (zapis w Selly). Nowe grupy: Więcej ▾ → Grupy klientów', 'wide')),
    el('div', { class: 'ord-actions cli-acts' },
      blockHost, el('span', { class: 'spacer' }),
      sellyLink('Otwórz w panelu Selly ↗', sellyClientUrl(id), 'Otwiera kartę klienta w panelu administracyjnym Selly'),
      el('a', { write: 'klienci', href: editHref, class: 'btn-primary', id: 'cliEdit', title: 'Edytuj dane klienta (zapis do Selly)' }, 'Edytuj dane')));
  // Telefon: najczęstsze akcje przyklejone u dołu (zadzwoń / napisz / edytuj — jedyna główna; nagłówkowe „Edytuj dane” chowa CSS)
  const dock = el('div', { class: 'cli-dock', id: 'cliDock' },
    c.phone ? el('a', { href: telHref(c.phone), class: 'btn-secondary', title: 'Zadzwoń do klienta' }, '☎ Zadzwoń') : null,
    c.email ? el('a', { href: 'mailto:' + c.email, class: 'btn-secondary', title: 'Napisz e-mail do klienta' }, '✉ Napisz') : null,
    el('a', { write: 'klienci', href: editHref, class: 'btn-primary', id: 'cliDockEdit', title: 'Edytuj dane klienta (zapis do Selly)' }, 'Edytuj dane'));
  const account = dl([
    ['Poziom cen', level, 'Cennik stosowany wobec klienta'],
    ['Indywidualny rabat', Number(c.discount) > 0 ? String(c.discount).replace('.', ',') + '%' : '', 'Rabat procentowy klienta na zamówienia'],
    ['Konto utworzone', dateStr(c.created_at)], ['Ostatnie logowanie', dateStr(c.last_login_at)],
    ['Newsletter', c.newsletter != null && c.newsletter !== '' ? (isOn(c.newsletter) ? 'tak' : 'nie') : '', 'Czy klient zapisał się na newsletter'],
    ['Opiekun', Number(c.salesperson_id) > 0 ? handlerText(c.salesperson_id) : '', 'Pracownik opiekujący się klientem w Selly'],
    ['Rodzaj konta', c.client_type === 'SUBACCOUNT_CLIENT' ? 'subkonto' : '', 'Subkonto należy do konta głównego'],
    ['Zgody', [isOn(c.marketing_agree) ? 'marketingowa' : '', isOn(c.vat_ue) ? 'VAT UE' : ''].filter(Boolean).join(', '), 'Zgoda marketingowa i status klienta VAT UE']]);
  box.replaceChildren(hero,
    secFold('cliNoteSec', 'Notatka', 'Opis orszaku i uwagi — widoczne w panelu, zapis trafia do Selly', noteHost, true),
    ordersCard,
    el('div', { class: 'ord-grid' },
      account.children.length ? secFold('cliAccountSec', 'Konto i cennik', 'Poziom cen, rabat, daty, zgody', account)
        : secFold('cliAccountSec', 'Konto i cennik', 'Poziom cen, rabat, daty, zgody', el('p', { class: 'muted' }, 'Brak zapisanych danych konta (cennik, rabat, zgody) — w kopii panelu nie ma tu nic do pokazania.'), false, 'ord-sec-empty'),
      secFold('cliAddrSec', 'Adresy', 'Dane do faktury i adres wysyłki', dl([['Dane do faktury', addressBlock(c, 'invoice')], ['Adres wysyłki', addressBlock(c, 'ship')]]), true)),
    osaCard, relHost, sellyGroup([addressesFold(id, adminUrl()), pricesFold(id, adminUrl()), producerDiscountsFold(id, adminUrl()), blockedProducersFold(id, adminUrl()),
      noteStatusFold(id, adminUrl()), limitFold(id, adminUrl()), clientPaymentsFold(id, adminUrl()), affiliateFold(id), subaccountsFold(id, adminUrl()), erpInvoicesFold(id, adminUrl()), sellyOnlyBlock(id, adminUrl())]),
    dock);
  fillExtra(id, my, relHost);
}

/** Subkonta / konto główne i nazwa grupy z kopii (jedno lekkie zapytanie, bez Selly). */
async function fillExtra(id, my, relHost) {
  let x = null;
  try { x = await api('clients:extra', { id }); } catch (e) { return; }
  if (my !== S.routeSeq || !x) return;
  const b = relatedBlock(x);
  if (b) relHost.replaceChildren(b);
  const gb = document.getElementById('cliGroupBox');
  if (gb && gb.update && x.groups) gb.update(x.groups);
}

/** Sekcja „Orszak (z notatki)”: pola wyliczone z notatki (wiersz listy klientów, wyszukany po ID). */
async function fillOsa(host, id, my) {
  let row = S.lv && S.lv.data && (S.lv.data.rows || []).find(x => String(x.id) === String(id));
  if (!row) { try { const r = await api('clients:list', { q: String(id), pageSize: 10 }); row = r.rows.find(x => String(x.id) === String(id)) || null; } catch (e) { row = null; } }
  if (my !== S.routeSeq) return;
  const d = row ? dl(osaDetailPairs(row)) : null;
  const has = !!(d && d.children.length);
  host.replaceChildren(secFold('cliOsaSec', 'Orszak (z notatki)', 'Pola odczytane z notatki klienta',
    has ? d : el('p', { class: 'muted', id: 'cliOsaNone' }, 'Notatka klienta nie zawiera danych orszaku (województwo, rodzaj podmiotu, tytuł, tagi).'), has));
}

// ─── Formularz: dodawanie i edycja ──────────────────────────────────────────

function dropGuard() { S.leave = null; }
// S.leave(hash): formularz klienta; S.note: { id, text, base } — notatka w trakcie edycji (przetrwa odświeżenie karty, np. po zmianie grupy albo blokady)
addLeaveGuard(h => (S.leave && S.leave(h)) || (S.note ? 'Masz niezapisaną notatkę klienta. Opuścić bez zapisywania?' : null));

async function renderForm(id) {
  const my = ++S.routeSeq, box = S.detailBox, creating = !id;
  box.replaceChildren(el('div', { class: 'card' }, loadingBox(creating ? 'Przygotowuję formularz…' : 'Pobieram klienta…')));
  let client = null, meta = S.meta;
  try {
    const [r, m] = await Promise.all([id ? api('clients:get', { id }) : null, meta ? meta : api('clients:meta').catch(() => ({}))]);
    client = r && r.client; meta = S.meta = m || {};
  } catch (e) {
    if (my !== S.routeSeq) return;
    box.replaceChildren(isUnavailable(e) ? unavailableBox() : el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Nie udało się pobrać klienta: ' + (e.message || 'błąd'),
      el('div', null, el('a', { href: S.listHash, class: 'btn-secondary' }, '← Wróć do listy'), ' ', el('button', { type: 'button', class: 'secondary', onclick: () => renderForm(id) }, 'Spróbuj ponownie')))));
    return;
  }
  if (my !== S.routeSeq) return;
  const name = client ? (fullName(client.first_name, client.last_name) || client.invoice_company || client.email || ('Klient ' + id)) : '';
  const form = clientForm({ client, groups: (meta && meta.groups) || [], handlers: (meta && meta.handlers) || [], creating, checkDiscount: pct => api('clients:discountCheck', { pct: String(pct) }) });
  const back = creating ? S.listHash : '#/klienci/' + encodeURIComponent(id);
  const msg = el('div', { role: 'alert', id: 'cliFormMsg' });
  let busy = false;
  const unlock = () => { busy = false; for (const b of box.querySelectorAll('.kf-save')) b.disabled = false; };
  const save = async () => {
    if (busy) return;
    msg.replaceChildren();
    if (!form.validate()) { msg.replaceChildren(el('div', { class: 'notice error' }, 'Popraw zaznaczone pola.')); return; }
    const changes = creating ? null : form.changed();
    if (!creating && !Object.keys(changes).length) { msg.replaceChildren(el('div', { class: 'notice info', role: 'status' }, 'Nie zmieniono żadnego pola — nie ma czego zapisywać.')); return; }
    busy = true; for (const b of box.querySelectorAll('.kf-save')) b.disabled = true;
    const here = placeMark(form.node);
    try {
      if (creating) {
        const fields = form.all(), password = form.password() || undefined;
        const r = await saveWithMargin(discountConfirm => api('clients:create', { fields, password, discountConfirm }), form.discountSeen());
        if (!r) { unlock(); return; }
        flash('', r.generatedPassword ? 'Klient dodany. Hasło jest losowe — klient ustawi własne przez „Zapomniałem hasła” w sklepie.' : 'Klient dodany w Selly');
        if (here()) { dropGuard(); go(r.id ? '/klienci/' + encodeURIComponent(r.id) : '/klienci'); }
      } else {
        // rabat zbyt wysoki dla części produktów: serwer odmawia i podaje ostrzeżenie, zapis dopiero po potwierdzeniu (klienciForm.js)
        if (!await saveWithMargin(discountConfirm => api('clients:save', { id, fields: changes, discountConfirm }), form.discountSeen())) { unlock(); return; }
        flash('', 'Zmiany zapisane w Selly');
        if (here()) { dropGuard(); go('/klienci/' + encodeURIComponent(id)); }
      }
    } catch (e) {
      unlock();
      if (!here()) flash('', 'Klient nie zapisał się: ' + (e.message || 'błąd'), 'error');
      const dup = /ID (\d+)/.exec(e.message || '');
      msg.replaceChildren(el('div', { class: 'notice error' }, (e.message || 'Nie udało się zapisać.') + ' ', dup && /już istnieje/.test(e.message) ? el('a', { href: '#/klienci/' + dup[1], class: 'btn-secondary' }, 'Otwórz istniejącego klienta') : null));
    }
  };
  // Pasek zapisu przyklejony u dołu; przy edycji widoczny tylko przy rzeczywistej zmianie (form.dirty — porównanie jak core/dirty.js), przy dodawaniu zawsze
  const backLink = el('a', { href: back, class: 'btn-secondary', id: 'cliBack', title: 'Wróć bez zapisywania', onclick: () => dropGuard() }, creating ? '← Wróć do listy' : '← Wróć do karty klienta');
  const bar = el('div', { class: 'save-bar cli-form-bar', id: 'cliFormBar', role: 'region', 'aria-label': 'Zapis klienta' }, msg,
    el('span', { class: 'cli-form-hint muted small' }, creating ? 'Nowe konto klienta w sklepie' : 'Zapiszą się tylko zmienione pola'), el('span', { class: 'spacer' }),
    el('a', { href: back, class: 'btn-secondary', id: 'cliFormCancel', title: 'Wróć bez zapisywania', onclick: () => dropGuard() }, 'Anuluj'),
    el('button', { type: 'button', class: 'primary kf-save', write: 'klienci', id: 'cliFormSave', 'data-save-key': '1', title: creating ? 'Tworzy konto klienta w Selly' : 'Zapisuje tylko zmienione pola w Selly', onclick: save }, creating ? 'Dodaj klienta' : 'Zapisz zmiany'));
  const syncBar = () => showWhenDirty(bar, creating || form.dirty() || !!msg.firstChild, backLink);
  form.node.addEventListener('input', syncBar); form.node.addEventListener('change', syncBar);
  new MutationObserver(syncBar).observe(msg, { childList: true });
  S.leave = h => (form.dirty() && !/^#\/klienci\/(nowy|\d+\/edytuj)/.test(h) ? 'Masz niezapisane zmiany klienta. Opuścić stronę bez zapisywania?' : null);
  // Telefon: formularz jako pełnoekranowy arkusz (.cli-form w klienci.css) z przyklejonym nagłówkiem i paskiem zapisu
  box.replaceChildren(el('div', { class: 'cli-form', id: 'cliForm' },
    el('div', { class: 'card cli-form-head' },
      el('div', { class: 'ord-detail-top' }, backLink, el('span', { class: 'spacer' }),
        creating ? null : sellyLink('Edytuj w Selly ↗', sellyClientUrl(id), 'Otwiera kartę klienta w panelu Selly (np. dla pól, których panel nie edytuje)')),
      el('div', { class: 'card-head' }, el('h2', { id: 'cliTitle' }, creating ? 'Dodaj klienta' : 'Edycja: ' + name),
        el('div', { class: 'sub' }, creating ? 'Pola z gwiazdką są wymagane. Reszta jest w zwijanych sekcjach.' : 'Zapisują się tylko zmienione pola. Zaawansowane ustawienia są w zwijanych sekcjach.'))),
    form.node, bar));
  syncBar();
  const first = box.querySelector('#cf_first_name'); if (first && creating) first.focus();
}

// ─── Trasa ──────────────────────────────────────────────────────────────────

const NATIVE_VIEWS = ['notatki', 'subkonta-uprawnienia', ...READ_VIEW_IDS];

function mountRoute() {
  const route = S.route;
  if (!S.lv) buildList();
  registerListKeys({ screen: 'klienci', table: 'cliTable', filters: 'cliFiltersBtn', export: 'cliExport', search: 'cliSearch', cols: 'cliCols', back: 'cliBack',
    extra: [{ keys: ['n'], label: 'N', desc: 'Dodaj klienta', id: 'cliAdd' }, { keys: ['e'], label: 'E', desc: 'Karta: edytuj dane klienta', id: 'cliEdit' }, { keys: ['t'], label: 'T', desc: 'Karta: edytuj notatkę', id: 'cliNoteEdit' }, { keys: ['b'], label: 'B', desc: 'Zablokuj lub odblokuj konto (na karcie)', id: 'cliBlockBtn' }] });
  // Tablet poziomo (dotyk): karta klienta jako podgląd obok listy, gdy lista jest już wczytana (klik w inny wiersz = inny klient)
  const isCard = !!route.id && !route.sub && !['nowy', 'grupy', 'import', 'notatki', 'subkonta-uprawnienia', ...READ_VIEW_IDS].includes(route.id);
  const wasSplit = S.split;
  S.split = isCard && canSplit() && !!S.lv.data;
  S.root.classList.toggle('cli-split', S.split);
  S.lv.node.hidden = !!route.id && !S.split; S.detailBox.hidden = !route.id;
  if (S.split || wasSplit) S.lv.render();
  dropGuard(); S.note = null;
  if (!NATIVE_VIEWS.includes(route.id)) leaveNative();
  if (route.id !== 'grupy') leaveGroups();
  const params = { parts: route.rest, query: route.query };   // ekrany natywne: dalsza część adresu (karta, filtry)
  if (route.id === 'notatki') { S.routeSeq++; renderNotes(S.detailBox, { back: S.listHash, params }); return; }
  if (route.id === 'subkonta-uprawnienia') { S.routeSeq++; renderSubPerms(S.detailBox, { back: S.listHash, params }); return; }
  if (READ_VIEW_IDS.includes(route.id)) { S.routeSeq++; renderReadView(S.detailBox, { back: S.listHash, id: route.id, params }); return; }
  if (route.id === 'grupy') { S.routeSeq++; renderGroups(S.detailBox, { sellyUrl: adminUrl(), back: S.listHash, query: route.query, rest: route.rest }); return; }
  if (route.id === 'import') {
    const my = ++S.routeSeq;
    const meta = S.meta ? Promise.resolve(S.meta) : api('clients:meta').then(m => (S.meta = m || {})).catch(() => ({}));
    S.detailBox.replaceChildren(el('div', { class: 'card' }, loadingBox('Wczytuję…')));
    // import z pliku (~60 KB kodu) wczytywany dopiero tutaj — lista i karta klienta go nie potrzebują
    Promise.all([importRetry(() => import('./klienciImport.js?v=56c844f7'), import.meta.url), meta])
      .then(([im, m]) => { if (my === S.routeSeq) im.renderImport(S.detailBox, { back: S.listHash, meta: m, isCurrent: () => my === S.routeSeq }); })
      .catch(() => { if (my === S.routeSeq) S.detailBox.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error', role: 'alert' }, 'Nie udało się wczytać importu — sprawdź połączenie. ',
        el('button', { type: 'button', class: 'secondary', onclick: () => mountRoute() }, 'Spróbuj ponownie')))); });
    return;
  }
  if (route.id === 'nowy' || (route.id && route.sub === 'edytuj')) { renderForm(route.id === 'nowy' ? '' : route.id); return; }
  if (route.id) { renderDetail(route.id); return; }
  S.routeSeq++;
  loadMeta(); loadGroupOpts();
  S.lv.mount(route.query);
  S.listHash = location.hash || '#/klienci';   // po mount: adres już bez frazy (?q= z linku)
}

export default {
  id: 'klienci',
  title: 'Klienci',
  routes: ['', '<id>', '<id>/edytuj', 'nowy', 'grupy', 'import', 'notatki', 'subkonta-uprawnienia', 'adresy', 'faktury-erp', 'ceny-produktow'],
  mount(el0, params) {
    applyBadgePrefs();
    if (!S.root) { S.root = el0; el0.classList.add('cli-root'); S.detailBox = el('div', { class: 'cli-detail', id: 'cliDetail' }); S.detailBox.hidden = true; el0.append(S.detailBox); }
    S.route = { id: (params && params.parts && params.parts[0]) || '', sub: (params && params.parts && params.parts[1]) || '', rest: ((params && params.parts) || []).slice(1), query: params && params.query };
    mountRoute();
  },
  unmount() { leaveNative(); leaveGroups(); if (S.lv) S.lv.stop(); S.routeSeq++; dropGuard(); S.note = null; },
};
