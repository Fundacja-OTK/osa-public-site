// Raport licencji — widok „Przedłużenia licencji” (#/licencje) na wspólnej liście (core/listView.js, docs/list-view.md):
// kafelki (cztery listy), wyszukiwarka, filtr województwa, sortowanie nagłówkiem, strony, telefon: karty, duplikaty, kopiowanie i eksport.
// Dane: jedna odpowiedź „report” (state.report) — szukanie, filtr, sortowanie i strony po stronie przeglądarki (`local`).
// Stan w adresie: ?lista=kupili|nowi|wszyscy&woj=…&q=…&sort=…&dir=…&page=…&size=… (domyślne wartości pomijane).
import { $, el, plural, copyMenuButton, downloadMenuButton } from '../core/ui.js?v=e1beff35';
import { listView } from '../core/listView.js?v=e1beff35';
import { state, people, packsActive, wojText, panelOrderUrl, orderLinksCell, srcText, srcTag, placeNote, LIC_WORD, countNotes, orszakow, licPills, contactLines, WOJ, WOJ_LABEL, rowKeys, nil } from './licencjeWspolne.js?v=e1beff35';

// ─── Listy (kafelki) i ich nazwy w adresie ─────────────────────────────────
const LISTS = { notBought: '', bought: 'kupili', first: 'nowi', all: 'wszyscy' };
const listOf = v => Object.keys(LISTS).find(k => LISTS[k] === v) || 'notBought';
const source = (r, list) => (list === 'first' ? (r.firstRows || []) : list === 'all' ? r.rows.concat(r.extraRows || []) : r.rows);
const tabRows = (r, list) => source(r, list).filter(row => list === 'all' || list === 'first' || (list === 'bought' ? row.licenses[2] : !row.licenses[2] && !row.via));
// zbiór liczony raz dla raportu i listy (filtr pyta o niego przy każdym wierszu)
let wojMemo = {};
const wojPresent = (r, list) => (wojMemo.r === r && wojMemo.list === list ? wojMemo : (wojMemo = { r, list, set: new Set(source(r, list).map(row => row.woj || '')) })).set;
const searchFields = row => [row.email, row.firstName, row.lastName, row.phone, wojText(row), row.town, (row.emails || []).join(' ')];
// Sortowania: nazwisko / e-mail (dwa przyciski w nagłówku „Osoba”), województwo, liczba licencji, data zakupu; puste zawsze na końcu
const SORT = {
  name: r => [r.lastName, r.firstName, r.email].filter(Boolean).join(' '),
  email: r => r.email || '',
  woj: r => wojText(r),
  lic: r => r.licenses.filter(Boolean).length,
  date: r => r.purchaseDate || '',
};
const rowId = rowKeys('p');

/** Filtr województwa (tylko województwo obecne na bieżącej liście — inne nic nie ukrywają); szukanie, sortowanie i strony robi lista (`local`). */
function wojMatch(row, st) {
  const woj = st.woj && wojPresent(state.report, st.lista).has(st.woj) ? st.woj : '';
  return !woj || (row.woj || '') === woj;
}
/** Wiersze bieżącej listy po filtrze, wyszukiwaniu i sortowaniu — wszystkie strony (eksport i kopiowanie biorą całość). */
const visible = () => (state.report && lv.state ? lv.allRows() : []);
const totalOf = (r, list) => (list === 'first' ? r.counts.newcomers : list === 'all' ? (r.counts.everyone != null ? r.counts.everyone : r.counts.base) : list === 'bought' ? r.counts.bought : r.counts.notBought);

// ─── Komórki ───────────────────────────────────────────────────────────────
function wojCell(r) {
  const t = wojText(r);
  if (!t) return nil('Brak województwa w danych orszaku');
  return el('span', { title: r.town ? 'Orszak: ' + r.town : null }, t, srcTag(r),
    r.town ? el('div', { class: 'cell-sub' }, r.town) : null,
    r.org || r.kind ? el('div', { class: 'cell-sub', title: 'Podmiot i rodzaj podmiotu z zamówienia licencji' }, [r.org, r.kind].filter(Boolean).join(' · ')) : null);
}
/** Reguły łączenia zakupów w jeden orszak między latami (shared/licences.js: licIdentity → wiersz.match). */
const MATCH_LABEL = { a: 'to samo konto w sklepie', e: 'ten sam e-mail', ep: 'e-mail i telefon + ten sam kod pocztowy', en: 'e-mail oraz imię i nazwisko + ten sam kod pocztowy',
  pn: 'telefon oraz imię i nazwisko + ten sam kod pocztowy', o: 'ten sam podmiot (np. parafia) + ten sam kod pocztowy' };
const DUP_BY = { e: 'ten sam e-mail', p: 'ten sam telefon', n: 'to samo imię i nazwisko (ten sam rejon pocztowy)' };
/** Znacznik „połączono”: zakupy z różnych lat z innymi danymi kontaktowymi uznane za ten sam orszak — w tooltipie, po czym. */
function matchTag(r) {
  if (!r.match && !(r.emails && r.emails.length > 1)) return null;
  const why = (r.match || []).map(m => MATCH_LABEL[m] || m);
  const tip = 'Zakupy z różnych lat połączone w jeden orszak — dopasowano po: ' + (why.length ? why.join('; ') : MATCH_LABEL.e) +
    (r.emails && r.emails.length > 1 ? '.\nE-maile tego orszaku (' + r.emails.length + '): ' + r.emails.join(', ') : '') + '.\nKontakt z najnowszego zamówienia.';
  return el('span', { class: 'tag tip', title: tip }, 'połączono');
}
/** Orszak z poprzednich lat, który przedłużył zamówieniem policzonym w innym orszaku (dwa dawne konta → jeden nowy zakup): tylko na liście „wszyscy”. */
const viaTag = r => (r.via ? el('a', { class: 'tag tip', href: panelOrderUrl(r.via.id), title: 'Połączone z zamówieniem nr ' + r.via.number + ' (licencja ' + years()[2] + ', te same dane — np. podmiot i kod pocztowy). Zamówienie jest już policzone przy innym koncie, ' +
  'dlatego tego orszaku nie ma ani w „przedłużyło”, ani w „nie przedłużyło”.' }, 'połączone z nr ' + r.via.number) : null);
const years = () => (state.report ? state.report.years : [0, 0, 0]);
const pk = () => { const [y2, y1, y] = years(); return packsActive([y2, y1, y]); };
// Etykiety i podpowiedzi kolumn „Licencje” i „Zakup” zależą od roku i pakietów — funkcje (lista liczy je przy każdym rysowaniu)
const COLS = [
  { key: 'name', label: 'Osoba', tip: 'Osoba z najnowszego zamówienia orszaku. Zakupy z różnych lat to ten sam orszak, gdy zgadza się konto w sklepie, e-mail, dwie z trzech danych (e-mail, telefon, imię i nazwisko) z tym samym kodem pocztowym albo podmiot z kodem pocztowym — wtedy znacznik „połączono” (najedź).',
    sorts: [{ label: 'nazwisko', sort: 'name', value: SORT.name, tip: 'Sortuj wg nazwiska i imienia' }, { label: 'e-mail', sort: 'email', value: SORT.email, tip: 'Sortuj wg adresu e-mail' }],
    cell: r => el('div', null,
      el('div', { class: 'cell-name' }, [r.lastName, r.firstName].filter(Boolean).join(' ') || el('span', { class: 'muted' }, '—'), ' ', matchTag(r), ' ', viaTag(r)),
      contactLines(r.email, r.phone)) },
  { key: 'woj', label: 'Województwo', sort: true, value: SORT.woj,
    tip: 'Województwo z komentarza zamówienia licencji (a bez niego — wg kodu pocztowego); pod spodem miejscowość, podmiot i rodzaj podmiotu. Znacznik „kom.” / „adres” — skąd dane (najedź).', cell: wojCell },
  { key: 'lic', label: () => (pk() ? 'Licencja lub pakiet' : 'Licencje'), sort: true, firstDir: 'desc', value: SORT.lic,
    tip: () => { const [y2, y1, y] = years(); return (pk() ? 'Licencja lub pakiet startowy ' : 'Licencje ') + y2 + ', ' + y1 + ' i ' + y + ': ✓ kupiona, — brak' +
      (pk() ? '; „pakiet” = pakiet startowy (najedź, by zobaczyć składniki)' : '') + '. Sortowanie wg liczby kupionych.'; }, cell: r => licPills(r.licenses, years(), r.packs) },
  { key: 'date', label: () => 'Zakup ' + years()[2], sort: true, firstDir: 'desc', value: SORT.date,
    tip: () => 'Data zakupu licencji ' + years()[2] + ', numer zamówienia (otwiera kartę w panelu, obok „↗ Selly”) i jego status', cell: r => (r.purchaseDate || r.orders
    ? el('div', null, el('div', { class: 'nw' }, r.purchaseDate || ''),
      el('div', { class: 'cell-sub' }, orderLinksCell(r)),
      r.status ? el('div', { class: 'cell-sub', title: 'Status zamówienia' }, r.status) : null)
    : nil('Bez zakupu licencji na ten rok')) },
];
// ─── Kafelki, filtr województwa, licznik ───────────────────────────────────
const tabsBox = el('div', { class: 'tabs lic-tabs', id: 'licTabs', role: 'group', 'aria-label': 'Która lista' });
const sumBox = el('p', { class: 'muted small lic-sum', id: 'licSum' });
const count = el('span', { class: 'muted count', id: 'count', role: 'status' });
const wojSel = el('select', { 'aria-label': 'Województwo', id: 'licWoj', title: 'Pokaż tylko osoby z wybranego województwa (do wyboru są województwa obecne na bieżącej liście)',
  onchange: () => lv.set({ woj: wojSel.value }) });
const notes = el('p', { class: 'muted small lic-notes' });
const dupesHost = el('div');
// adres innej listy: filtr województwa zostaje tylko wtedy, gdy to województwo jest też na tamtej liście
const hrefOfList = (st, list) => lv.hrefOf({ ...st, page: 1, lista: list, woj: st.woj && wojPresent(state.report, list).has(st.woj) ? st.woj : '' });

function renderTabs(st) {
  const r = state.report, c = r.counts, [y2, y1, y] = r.years, pk = packsActive([y2, y1, y]);
  // etykieta = główna część + dopowiedzenie w nawiasie (na telefonie ukryte — jest w opisie nad listą i w podpowiedzi)
  const tab = (view, n, label, more, title) => el('a', { class: 'tab', href: hrefOfList(st, view), 'aria-current': st.lista === view ? 'true' : null, 'data-list': view, title },
    el('b', null, String(n)), el('span', null, label, more ? el('span', { class: 'tab-more' }, ' ' + more) : null));
  tabsBox.replaceChildren(
    tab('notBought', c.notBought, 'nie przedłużyło jeszcze na ' + y, '(mieli ' + (pk ? 'licencję lub pakiet ' : 'licencję ') + y2 + ' lub ' + y1 + ')', 'Mieli licencję' + (pk ? ' lub pakiet startowy ' : ' ') + y2 + ' lub ' + y1 + ', a licencji ' + y + ' jeszcze nie kupili — do przypomnienia' + (r.linked ? '. Bez ' + r.linked + ' ' + plural(r.linked, 'orszaku, który przedłużył', 'orszaków, które przedłużyły', 'orszaków, które przedłużyły') + ' z innego konta (na liście „wszyscy” ze znacznikiem „połączone z nr …”)' : '')),
    tab('bought', c.bought, 'przedłużyło na ' + y, '(mieli ' + (pk ? 'licencję lub pakiet ' : 'licencję ') + y2 + ' lub ' + y1 + ')', 'Mieli licencję' + (pk ? ' lub pakiet startowy ' : ' ') + y2 + ' lub ' + y1 + ' i kupili już licencję ' + y + ' — bez nowych (ci są w kafelku „nowych w ' + y + '”). Kto miał tylko ' + y2 + ', w „Stanie odnowień” i w raporcie dla zarządu jest jako „wrócił po przerwie”, a nie „odnowił”'),
    tab('first', c.newcomers, 'nowych w ' + y, '(bez licencji ' + y2 + ' i ' + y1 + ')', 'Kupili licencję ' + y + ', a nie mieli licencji' + (pk ? ' ani pakietu startowego ' : ' ') + y2 + ' ani ' + y1 + ' — nowi względem listy przedłużeń (wcześniejsze lata nie są sprawdzane). Orszaki (zakupy z różnych lat łączone po koncie, e-mailu, danych kontaktowych i kodzie pocztowym); wliczeni też w „wszyscy”.'),
    tab('all', c.everyone, 'wszyscy z licencją ' + (pk ? 'lub pakietem ' : '') + y2 + ', ' + y1 + ' lub ' + y, '', 'Wszyscy: orszaki z licencją' + (pk ? ' lub pakietem startowym ' : ' ') + y2 + ', ' + y1 + ' lub ' + y + ' — czyli lista przedłużeń (' + y2 + ' lub ' + y1 + ') oraz osoby z licencją tylko w ' + y + '. Liczby „nie kupiło” i „kupiło już” dotyczą tylko osób z ' + y2 + ' lub ' + y1 + '.'));
}
/** Suma pod kafelkami — ta sama liczba co kolumna roku w „Orszakach wg województw”. */
function renderSum() {
  const r = state.report, c = r.counts, y = r.years[2];
  sumBox.replaceChildren('Z licencją ' + y + ': ' + c.bought + ' + ' + c.newcomers + ' = ', el('b', null, orszakow(c.bought + c.newcomers)), ...countNotes(y, r.repeats, r.outside));
}
function renderWoj(st) {
  const present = wojPresent(state.report, st.lista);
  wojSel.replaceChildren(new Option('Wszystkie województwa', ''), ...WOJ.filter(([k]) => present.has(k)).map(([k, label]) => new Option(label, k)));
  wojSel.value = present.has(st.woj) ? st.woj : '';
}
function renderNotes() {
  const r = state.report, c = r.counts, out = [];
  out.push(placeNote() ? 'Miejscowość, województwo i rodzaj podmiotu — z notatki klienta w Selly (znacznik „notatka”), a gdy notatka nie ma pola — z adresu zamówienia (znacznik „adres”); podmiot — z komentarza zamówienia. Notatki bywają nieaktualne — zmienisz to w ustawieniach zaawansowanych („Źródło danych orszaku”).' : 'Miejscowość, województwo, podmiot i rodzaj podmiotu — z komentarza do licencji w zamówieniu, potem z komentarza klienta (znacznik „kom.”), a gdy komentarze pola nie podają — z adresu zamówienia (znacznik „adres”; województwo wg kodu pocztowego), z najnowszego zamówienia, które je ma. Notatka klienta w Selly — tylko tagi. Licencje bez tych danych — w widoku orszaków, „Dane do poprawienia w Selly”.');
  if (c.skippedNoEmail) out.push('Pominięto ' + c.skippedNoEmail + ' ' + plural(c.skippedNoEmail, 'zakup', 'zakupy', 'zakupów') + ' bez adresu e-mail.');
  out.push('Dane: ' + (r.sync.dataUntil ? 'stan sklepu z ' + r.sync.dataUntil : 'w trakcie pobierania') + '.');
  notes.textContent = out.join(' ');
}

/**
 * „Możliwe duplikaty do sprawdzenia”: orszak bez licencji w roku i orszak z licencją w roku, które mają wspólną tylko jedną daną
 * (telefon, e-mail albo imię i nazwisko) — za mało, by połączyć automatycznie. Zwinięte; do ręcznego sprawdzenia.
 */
function dupesBox(r) {
  const list = r.dupes || [];
  if (!list.length) return null;
  const y = r.years[2];
  const who = x => el('div', null, el('div', { class: 'cell-name' }, [x.lastName, x.firstName].filter(Boolean).join(' ') || '—'),
    contactLines(x.email, x.phone), x.org || x.town ? el('div', { class: 'cell-sub' }, [x.org, x.town].filter(Boolean).join(', ')) : null);
  const heads = [['Bez licencji ' + y, 'Orszak z licencją w poprzednich latach, bez licencji ' + y],
    ['Z licencją ' + y, 'Orszak, który kupił licencję ' + y + ' — może to ten sam orszak z nowymi danymi'], ['Wspólne', 'Która dana kontaktowa się zgadza']];
  const cell = (i, ...kids) => el('td', { 'data-label': heads[i][0] }, kids);
  const body = el('tbody', null, list.map(d => el('tr', null,
    cell(0, who(d.a)),
    cell(1, who(d.b), d.b.orders ? el('div', { class: 'cell-sub' }, 'zam. ' + d.b.orders) : null),
    cell(2, d.by.map(k => DUP_BY[k] || k).join(', ')))));
  const more = (r.dupesTotal || list.length) > list.length ? ' (pokazano ' + list.length + ' z ' + (r.dupesTotal || list.length) + ')' : '';
  return el('details', { class: 'fold lic-dupes', id: 'licDupes' },
    el('summary', { title: 'Pary orszaków, które mogą być tym samym orszakiem: jeden nie ma jeszcze licencji ' + y + ', drugi ją kupił, a wspólna jest tylko jedna dana kontaktowa. Sprawdź ręcznie — może orszak zmienił e-mail lub telefon.' },
      'Możliwe duplikaty do sprawdzenia (' + (r.dupesTotal || list.length) + ')' + more),
    el('div', { class: 'table-wrap' }, el('table', { class: 'lv-table lv-cards lic-cards' },
      el('thead', null, el('tr', null, heads.map(([t, tip]) => el('th', null, el('span', { class: 'tip', title: tip }, t))))), body)));
}

/** Tabela eksportu listy przedłużeń (ten sam układ dla CSV, Excela i schowka) — wszystkie pasujące wiersze, nie tylko bieżąca strona. */
function listTable(rowsIn) {
  const r = state.report;
  const [y2, y1, y] = r.years;
  const yn = b => (b ? 'tak' : 'nie');
  const columns = [
    { header: 'Email', type: 'text' }, { header: 'Imię', type: 'text' }, { header: 'Nazwisko', type: 'text' }, { header: 'Telefon', type: 'text' },
    { header: 'client_id', type: 'text' }, { header: 'Województwo', type: 'text' }, { header: 'Miejscowość orszaku', type: 'text' }, { header: 'Podmiot', type: 'text' }, { header: 'Rodzaj podmiotu', type: 'text' }, { header: 'Źródło danych', type: 'text' },
    { header: LIC_WORD([y2]) + ' ' + y2, type: 'center' }, { header: LIC_WORD([y1]) + ' ' + y1, type: 'center' }, { header: LIC_WORD([y]) + ' ' + y, type: 'center' },
    { header: 'Data zakupu ' + y, type: 'date' }, { header: 'Zamówienie ' + y, type: 'link' }, { header: 'Kolejne zamówienia ' + y, type: 'text' },
    { header: 'Status ' + y, type: 'text' }, { header: 'Sztuk ' + y, type: 'number' },
  ];
  const rows = (rowsIn || visible()).map(row => {
    const links = row.orderLinks || [];
    const first = links[0];
    const order = first ? { text: first.number || first.id, url: location.href.split('#')[0] + panelOrderUrl(first.id) } : row.orders || '';   // plik: link do karty w panelu OSA
    return [row.email, row.firstName, row.lastName, row.phone, row.clientId,
      wojText(row), row.town || '', row.org || '', row.kind || '', srcText(row),
      yn(row.licenses[0]), yn(row.licenses[1]), yn(row.licenses[2]),
      row.purchaseDate, order, links.slice(1).map(o => o.number || o.id).join(', '), row.status, row.quantity || ''];
  });
  const name = { notBought: 'nie-kupili', bought: 'kupili', all: 'wszyscy', first: 'pierwsza-licencja' }[(lv.state || {}).lista || 'notBought'];
  return { file: 'licencje-otk-' + r.year + '-' + name, sheet: 'Przedłużenia ' + r.year, columns, rows };
}

// Kopiowanie i eksport biorą całą listę po filtrach (wszystkie strony). Eksport = akcja drugorzędna (docs/ui-system.md).
const copyMenu = copyMenuButton('copyMenu', () => {
  const rows = visible();
  return { emails: rows.map(r => r.email), phones: rows.map(r => r.phone), table: listTable(rows) };
}, 'toast');
const dlMenu = downloadMenuButton('dlMenu', () => listTable(visible()), 'toast', false, { cls: 'secondary', title: 'Pobierz całą listę po filtrach (wszystkie strony) jako plik' });

function emptyBox(st, filtered) {
  const r = state.report, c = r.counts, [y2, y1] = r.years;
  if (c.base === 0 && st.lista !== 'first' && st.lista !== 'all') {
    const missing = r.years.slice(0, 2).filter((_, i) => !r.names[i].length);
    return [r.sync.lines === 0 ? 'Brak danych o licencjach — sklep nie został jeszcze zsynchronizowany. Spróbuj ponownie za kilka minut.'
      : missing.length ? 'Żaden produkt nie liczy się jako licencja ' + missing.join(' ani ') + '. Sprawdź listę produktów w ustawieniach zaawansowanych.'
        : 'Nikt nie kupił licencji ' + y2 + ' ani ' + y1 + ' (w zaznaczonych statusach zamówień).'];
  }
  const msg = st.q ? 'Nikt nie pasuje do wyszukiwania „' + st.q + '”.'
    : st.woj ? 'Na tej liście nie ma nikogo z wybranego województwa.'
      : st.lista === 'first' ? 'Nikt nie kupił licencji ' + r.year + ' po raz pierwszy.'
        : st.lista === 'notBought' ? 'Wszyscy z listy kupili już licencję ' + r.year + '. 🎉'
          : 'Nikt z listy nie kupił jeszcze licencji ' + r.year + '.';
  return [msg, filtered ? el('span', { class: 'es-act' }, el('a', { class: 'btn-secondary', id: 'licEmptyClear', href: lv.hrefOf({ ...st, q: '', woj: '', page: 1 }), title: 'Usuń wyszukiwanie i filtr województwa',
    onclick: ev => { if (ev.button || ev.ctrlKey || ev.metaKey || ev.shiftKey) return; ev.preventDefault(); lv.set({ q: '', woj: '' }); } }, 'Wyczyść filtry')) : null];
}

const lv = listView({
  id: 'lic', route: '/licencje', storeKey: 'lic', noun: ['osoba', 'osoby', 'osób'], rowId,
  columns: COLS, defaultSort: { key: 'name', dir: 'asc' },
  sizes: [100, 250, 500, 1000], defaultSize: 250, sizeStore: 'osa-lic-size',
  memQ: true,   // fraza (nazwiska, e-maile, telefony) tylko w pamięci karty — nie w adresie ani historii przeglądarki
  search: { placeholder: 'Szukaj: nazwisko, e-mail, telefon, województwo…', label: 'Szukaj na liście' },
  local: { searchFields, match: wojMatch },
  extra: {
    read: g => ({ lista: listOf(g('lista')), woj: WOJ_LABEL[g('woj')] ? g('woj') : '' }),
    write: (st, p) => { if (LISTS[st.lista]) p.set('lista', LISTS[st.lista]); if (st.woj) p.set('woj', st.woj); },
    clear: { woj: '' }, active: st => !!st.woj,
  },
  intro: [tabsBox, sumBox], actions: [wojSel, copyMenu, dlMenu], info: count,
  fresh: false, more: false, loadingText: 'Przygotowuję raport…',
  load: st => ({ rows: tabRows(state.report, st.lista) }),
  onData: (d, st) => {
    const r = state.report, n = lv.total;
    renderTabs(st); renderSum(); renderWoj(st); renderNotes();
    count.textContent = st.q || wojSel.value ? 'Znaleziono: ' + n + ' z ' + totalOf(r, st.lista) : people(n);
    copyMenu.setDisabled(n === 0); dlMenu.setDisabled(n === 0);
    dupesHost.replaceChildren(...[st.lista === 'notBought' || st.lista === 'all' ? dupesBox(r) : null].filter(Boolean));
    // „Przedłużenia licencji” w przełączniku widoków wraca do tej samej listy (kafelek, filtr, sortowanie)
    const nav = document.querySelector('#viewnav a[data-view="list"]');
    if (nav) nav.setAttribute('href', lv.hrefOf(st));
  },
  emptyBox,
  below: [dupesHost, notes],
});
lv.node.id = 'licList';

let query = null;
/** Parametry adresu (#/licencje?…) — z routera przy każdym wejściu i zmianie stanu listy. */
export function setQuery(q) {
  query = q || null;
  if (state.report && !state.stale.list && lv.node.isConnected) lv.mount(query);
}
/** Nowe dane raportu (pierwsze wczytanie, zmiana roku / ustawień, „Odśwież dane”) — lista liczy się od nowa, stan z adresu zostaje. */
export function render() {
  const wrap = $('resultList');
  wrap.style.opacity = 1;
  if (lv.node.parentNode !== wrap) wrap.replaceChildren(lv.node);
  lv.mount(query);
}
