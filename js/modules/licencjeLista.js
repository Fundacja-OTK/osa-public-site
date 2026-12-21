// Raport licencji — widok „Przedłużenia licencji” (#/licencje): kafelki, wyszukiwarka, tabela osób (telefon: karty), duplikaty, eksport.
import { $, el, plural, debounce, norm, copyMenuButton, downloadMenuButton, sortMark } from '../core/ui.js?v=5d26c85d';
import { matchSearch, SEARCH_TIP } from '../core/ui.js?v=5d26c85d';
import { state, people, packsActive, wojText, panelOrderUrl, orderLinksCell, srcText, srcTag, placeNote, LIC_WORD, licPills, contactLines, WOJ, asCards } from './licencjeWspolne.js?v=5d26c85d';

// ─── Widok: przedłużenia licencji ──────────────────────────────────────────

function visibleRows() {
  const r = state.report;
  const q = String(state.query || '').trim();
  let rows = listSource(r).filter(row =>
    state.list === 'all' || state.list === 'first' || (state.list === 'bought') === row.licenses[2]);
  if (state.woj) rows = rows.filter(row => (row.woj || '') === state.woj);
  if (q) rows = rows.filter(row => matchSearch([row.email, row.firstName, row.lastName, row.phone, wojText(row), row.town, (row.emails || []).join(' ')], q));
  const { key, dir } = state.sort;
  const val = row => key === 'name' ? norm(row.lastName + ' ' + row.firstName + ' ' + row.email)
    : key === 'date' ? row.purchaseDate || '9999'
    : key === 'woj' ? (wojText(row) ? norm(wojText(row)) : '~')
    : key === 'lic' ? row.licenses.filter(Boolean).length
    : norm(row[key]);
  return rows.slice().sort((a, b) => (val(a) < val(b) ? -dir : val(a) > val(b) ? dir : 0));
}

/** Zakres lat „wcześniejszych” dla kafelka pierwszej licencji, np. „2022–2025” (wg najwcześniejszego roku w danych). */
const listSource = r => state.list === 'first' ? (r.firstRows || []) : state.list === 'all' ? r.rows.concat(r.extraRows || []) : r.rows;

export function render() {
  const r = state.report;
  const wrap = $('resultList');
  wrap.style.opacity = 1;
  const [y2, y1, y] = r.years;
  const c = r.counts;

  const tab = (view, n, label, title) => el('button', {
    class: 'tab', type: 'button', 'aria-pressed': String(state.list === view), title,
    onclick: () => { state.list = view; render(); },
  }, el('b', null, String(n)), el('span', null, label));

  const tabs = el('div', { class: 'tabs' },
    tab('notBought', c.notBought, 'nie przedłużyło jeszcze na ' + y + ' (mieli ' + (packsActive([y2, y1, y]) ? 'licencję lub pakiet ' : 'licencję ') + y2 + ' lub ' + y1 + ')', 'Mieli licencję' + (packsActive([y2, y1, y]) ? ' lub pakiet startowy ' : ' ') + y2 + ' lub ' + y1 + ', a licencji ' + y + ' jeszcze nie kupili — do przypomnienia'),
    tab('bought', c.bought, 'przedłużyło na ' + y + ' (mieli ' + (packsActive([y2, y1, y]) ? 'licencję lub pakiet ' : 'licencję ') + y2 + ' lub ' + y1 + ')', 'Mieli licencję' + (packsActive([y2, y1, y]) ? ' lub pakiet startowy ' : ' ') + y2 + ' lub ' + y1 + ' i kupili już licencję ' + y + ' — bez nowych (ci są w kafelku „nowych w ' + y + '”)'),
    tab('first', c.newcomers, 'nowych w ' + y + ' (bez licencji ' + y2 + ' i ' + y1 + ')', 'Kupili licencję ' + y + ', a nie mieli licencji' + (packsActive([y2, y1, y]) ? ' ani pakietu startowego ' : ' ') + y2 + ' ani ' + y1 + ' — nowi względem listy przedłużeń (wcześniejsze lata nie są sprawdzane). Orszaki (zakupy z różnych lat łączone po koncie, e-mailu, danych kontaktowych i kodzie pocztowym); wliczeni też w „wszyscy”.'),
    tab('all', c.everyone, 'wszyscy z licencją ' + (packsActive([y2, y1, y]) ? 'lub pakietem ' : '') + y2 + ', ' + y1 + ' lub ' + y, 'Wszyscy: orszaki z licencją' + (packsActive([y2, y1, y]) ? ' lub pakietem startowym ' : ' ') + y2 + ', ' + y1 + ' lub ' + y + ' — czyli lista przedłużeń (' + y2 + ' lub ' + y1 + ') oraz osoby z licencją tylko w ' + y + '. Liczby „nie kupiło” i „kupiło już” dotyczą tylko osób z ' + y2 + ' lub ' + y1 + '.'));

  if (c.base === 0 && state.list !== 'first' && state.list !== 'all') {
    const missing = r.years.slice(0, 2).filter((_, i) => !r.names[i].length);
    wrap.replaceChildren(tabs, el('div', { class: 'empty' },
      r.sync.lines === 0
        ? 'Brak danych o licencjach — sklep nie został jeszcze zsynchronizowany. Spróbuj ponownie za kilka minut.'
        : missing.length
          ? 'Żaden produkt nie liczy się jako licencja ' + missing.join(' ani ') + '. Sprawdź listę produktów w ustawieniach zaawansowanych.'
          : 'Nikt nie kupił licencji ' + y2 + ' ani ' + y1 + ' (w zaznaczonych statusach zamówień).'));
    return;
  }

  const rows = visibleRows();
  const search = el('input', { type: 'search', placeholder: 'Szukaj: nazwisko, e-mail, telefon, województwo…', 'aria-label': 'Szukaj na liście', title: SEARCH_TIP });
  search.value = state.query;
  search.addEventListener('input', debounce(() => { state.query = search.value; renderTable(); }, 150));
  const wojSel = el('select', { 'aria-label': 'Województwo' });
  const present = new Set(listSource(r).map(row => row.woj || ''));
  wojSel.append(new Option('Wszystkie województwa', ''));
  for (const [k, label] of WOJ) if (present.has(k)) wojSel.append(new Option(label, k));
  if (state.woj && !present.has(state.woj)) state.woj = '';
  wojSel.value = state.woj || '';
  wojSel.addEventListener('change', () => { state.woj = wojSel.value; renderTable(); });

  const sortSel = el('select', { 'aria-label': 'Sortuj według', id: 'sortSel' });
  for (const [k, label] of SORT_LABELS) sortSel.append(new Option('Sortuj: ' + label(r.years[2]), k));
  sortSel.value = state.sort.key;
  sortSel.addEventListener('change', () => { state.sort = { key: sortSel.value, dir: 1 }; renderTable(); });
  const dirBtn = el('button', { type: 'button', class: 'ghost icon', id: 'sortDir', 'aria-label': 'Zmień kierunek sortowania', title: 'Zmień kierunek sortowania',
    onclick: () => { state.sort = { key: state.sort.key, dir: -state.sort.dir }; renderTable(); } });

  const copyMenu = copyMenuButton('copyMenu', () => {
    const rows = visibleRows();
    return { emails: rows.map(r => r.email), phones: rows.map(r => r.phone), table: listTable(rows) };
  }, 'toast');
  const dlMenu = downloadMenuButton('dlMenu', () => listTable(visibleRows()), 'toast');
  state.menus = [copyMenu, dlMenu];

  const toolbar = el('div', { class: 'toolbar' },
    search, wojSel, sortSel, dirBtn,
    el('span', { class: 'muted count', id: 'count' }),
    el('span', { class: 'spacer' }),
    copyMenu, dlMenu);

  const notes = [];
  notes.push((placeNote() ? 'Miejscowość, województwo i rodzaj podmiotu — z notatki klienta w Selly (znacznik „notatka”), a gdy notatka nie ma pola — z adresu zamówienia (znacznik „adres”); podmiot — z komentarza zamówienia. Notatki bywają nieaktualne — zmienisz to w ustawieniach zaawansowanych („Źródło danych orszaku”).' : 'Miejscowość, województwo, podmiot i rodzaj podmiotu — z komentarza do licencji w zamówieniu, potem z komentarza klienta (znacznik „kom.”), a gdy komentarze pola nie podają — z adresu zamówienia (znacznik „adres”; województwo wg kodu pocztowego), z najnowszego zamówienia, które je ma. Notatka klienta w Selly — tylko tagi. Licencje bez tych danych — w widoku orszaków, „Dane do poprawienia w Selly”.'));
  if (c.skippedNoEmail) notes.push('Pominięto ' + c.skippedNoEmail + ' ' + plural(c.skippedNoEmail, 'zakup', 'zakupy', 'zakupów') + ' bez adresu e-mail.');
  notes.push('Dane: ' + (r.sync.dataUntil ? 'stan sklepu z ' + r.sync.dataUntil : 'w trakcie pobierania') + '.');

  wrap.replaceChildren(tabs, toolbar,
    el('div', { class: 'table-wrap' }, el('table', { id: 'table' })),
    state.list === 'notBought' || state.list === 'all' ? dupesBox(r) : null,
    el('p', { class: 'muted small', style: 'margin-top:8px' }, notes.join(' ')));
  renderTable(rows);
}

const SORT_LABELS = [
  ['name', () => 'nazwisko'], ['email', () => 'e-mail'], ['woj', () => 'województwo'], ['date', y => 'data zakupu ' + y], ['lic', () => 'liczba licencji'],
];
function wojCell(r) {
  const t = wojText(r);
  if (!t) return el('span', { class: 'muted' }, '—');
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
function columns() {
  const [y2, y1, y] = state.report.years;
  return [
    { key: 'name', label: 'Osoba', tip: 'Osoba z najnowszego zamówienia orszaku. Zakupy z różnych lat to ten sam orszak, gdy zgadza się konto w sklepie, e-mail, dwie z trzech danych (e-mail, telefon, imię i nazwisko) z tym samym kodem pocztowym albo podmiot z kodem pocztowym — wtedy znacznik „połączono” (najedź).', render: r => el('div', null,
      el('div', { class: 'cell-name' }, [r.lastName, r.firstName].filter(Boolean).join(' ') || el('span', { class: 'muted' }, '—'), ' ', matchTag(r)),
      contactLines(r.email, r.phone)) },
    { key: 'woj', label: 'Województwo', tip: 'Województwo z komentarza zamówienia licencji (a bez niego — wg kodu pocztowego); pod spodem miejscowość, podmiot i rodzaj podmiotu. Znacznik „kom.” / „adres” — skąd dane (najedź).', render: r => wojCell(r) },
    { key: 'lic', label: packsActive([y2, y1, y]) ? 'Licencja lub pakiet' : 'Licencje', tip: (packsActive([y2, y1, y]) ? 'Licencja lub pakiet startowy ' : 'Licencje ') + y2 + ', ' + y1 + ' i ' + y + ': ✓ kupiona, — brak' +
      (packsActive([y2, y1, y]) ? '; „pakiet” = pakiet startowy (najedź, by zobaczyć składniki)' : '') + '. Sortowanie wg liczby kupionych.', render: r => licPills(r.licenses, [y2, y1, y], r.packs) },
    { key: 'date', label: 'Zakup ' + y, tip: 'Data zakupu licencji ' + y + ', numer zamówienia (link do panelu Selly) i jego status', render: r => r.purchaseDate || r.orders
      ? el('div', null, el('div', { class: 'nw' }, r.purchaseDate || ''),
          el('div', { class: 'cell-sub' }, orderLinksCell(r)),
          r.status ? el('div', { class: 'cell-sub', title: 'Status zamówienia' }, r.status) : null)
      : el('span', { class: 'muted' }, '—') },
  ];
}

function renderTable(rows) {
  rows = rows || visibleRows();
  const table = $('table');
  if (!table) return;
  const r = state.report;
  const total = state.list === 'first' ? r.counts.newcomers : state.list === 'all' ? (r.counts.everyone != null ? r.counts.everyone : r.counts.base) : state.list === 'bought' ? r.counts.bought : r.counts.notBought;
  $('count').textContent = state.query ? 'Znaleziono: ' + rows.length + ' z ' + total : people(rows.length);
  for (const m of state.menus || []) m.setDisabled(rows.length === 0);
  if ($('sortSel')) $('sortSel').value = state.sort.key;
  if ($('sortDir')) $('sortDir').textContent = state.sort.dir > 0 ? '↑' : '↓';

  const cols = columns();
  const head = el('tr');
  for (const col of cols) {
    const tip = col.tip || col.label;
    if (!col.key) { head.append(el('th', null, el('span', { class: col.tip ? 'tip' : null, title: tip }, col.label))); continue; }
    const active = state.sort.key === col.key;
    head.append(el('th', { 'aria-sort': active ? (state.sort.dir > 0 ? 'ascending' : 'descending') : 'none' },
      el('button', { type: 'button', class: col.tip ? 'tip' : null, title: tip + '\n\n' + (active ? 'Kliknij, aby odwrócić kolejność' : 'Kliknij, aby posortować'), onclick: () => {
        state.sort = { key: col.key, dir: active ? -state.sort.dir : 1 };
        renderTable();
      } }, col.label, sortMark(active, state.sort.dir > 0))));
  }

  const body = el('tbody');
  if (!rows.length) {
    const msg = state.query ? 'Nikt nie pasuje do wyszukiwania „' + state.query + '”.'
        : state.list === 'first' ? 'Nikt nie kupił licencji ' + r.year + ' po raz pierwszy.'
      : state.list === 'notBought' ? 'Wszyscy z listy kupili już licencję ' + r.year + '. 🎉'
      : 'Nikt z listy nie kupił jeszcze licencji ' + r.year + '.';
    body.append(el('tr', null, el('td', { colspan: cols.length, class: 'empty' }, msg)));
  }
  for (const row of rows) {
    const tr = el('tr');
    for (const col of cols) tr.append(el('td', null, col.render(row)));
    body.append(tr);
  }
  table.replaceChildren(el('thead', null, head), body);
  asCards(table, cols.map(c => c.label));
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
  const th = (t, tip) => el('th', null, el('span', { class: tip ? 'tip' : null, title: tip || t }, t));
  const body = el('tbody', null, list.map(d => el('tr', null,
    el('td', null, who(d.a)),
    el('td', null, who(d.b), d.b.orders ? el('div', { class: 'cell-sub' }, 'zam. ' + d.b.orders) : null),
    el('td', null, d.by.map(k => DUP_BY[k] || k).join(', ')))));
  const more = (r.dupesTotal || list.length) > list.length ? ' (pokazano ' + list.length + ' z ' + (r.dupesTotal || list.length) + ')' : '';
  return el('details', { class: 'fold', style: 'margin-top:10px' },
    el('summary', { title: 'Pary orszaków, które mogą być tym samym orszakiem: jeden nie ma jeszcze licencji ' + y + ', drugi ją kupił, a wspólna jest tylko jedna dana kontaktowa. Sprawdź ręcznie — może orszak zmienił e-mail lub telefon.' },
      'Możliwe duplikaty do sprawdzenia (' + (r.dupesTotal || list.length) + ')' + more),
    el('div', { class: 'table-wrap' }, asCards(el('table', null,
      el('thead', null, el('tr', null, th('Bez licencji ' + y, 'Orszak z licencją w poprzednich latach, bez licencji ' + y),
        th('Z licencją ' + y, 'Orszak, który kupił licencję ' + y + ' — może to ten sam orszak z nowymi danymi'),
        th('Wspólne', 'Która dana kontaktowa się zgadza'))),
      body), ['Bez licencji ' + y, 'Z licencją ' + y, 'Wspólne'])));
}

/** Tabela eksportu listy przedłużeń (ten sam układ dla CSV, Excela i schowka). */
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
  const rows = (rowsIn || visibleRows()).map(row => {
    const links = row.orderLinks || [];
    const first = links[0];
    const order = first ? { text: first.number || first.id, url: location.href.split('#')[0] + panelOrderUrl(first.id) } : row.orders || '';   // plik: link do karty w panelu OSA
    return [row.email, row.firstName, row.lastName, row.phone, row.clientId,
      wojText(row), row.town || '', row.org || '', row.kind || '', srcText(row),
      yn(row.licenses[0]), yn(row.licenses[1]), yn(row.licenses[2]),
      row.purchaseDate, order, links.slice(1).map(o => o.number || o.id).join(', '), row.status, row.quantity || ''];
  });
  const name = { notBought: 'nie-kupili', bought: 'kupili', all: 'wszyscy', first: 'pierwsza-licencja' }[state.list];
  return { file: 'licencje-otk-' + r.year + '-' + name, sheet: 'Przedłużenia ' + r.year, columns, rows };
}
