// Magazyny → „Spis z natury” (#/magazyny/spis[?d=RRRR-MM-DD]) — tylko administrator (wartość zapasu = finanse; serwer: mag:stocktake → ADMIN).
// Stan produkt × magazyn na koniec dnia z ewidencji panelu (rejestr ruchów) × koszt zakupu z BIEŻĄCEJ karty produktu, sumy netto / brutto
// wg magazynu (własny / SpeedMail) i stawki VAT, różnica względem bieżącego stanu Selly (kopia panelu), eksport CSV i arkusz A4 do podpisu.
// Tylko odczyt, bez zapytań do Selly. Ładowany leniwie tylko na tej trasie (magazyny.js → LOADERS.Spis).
import { el, money, plural, downloadCsv, loadingBox } from '../core/ui.js?v=4924194c';
import { api } from '../core/client.js?v=4924194c';
import { listView } from '../core/listView.js?v=4924194c';
import { go } from '../core/router.js?v=4924194c';
import { dateInput, isoToPl, localToday } from '../core/datepicker.js?v=4924194c';
import { mag, magRender, nf, PRODUCTS_NOUN, SIZES, SM_TIP } from './magazyny.js?v=4924194c';

const COST_TIP = 'Koszt zakupu netto za sztukę wg BIEŻĄCEJ karty produktu (cena zakupu w Selly) — panel nie zna historii cen zakupu, więc spis na dawny dzień jest wyceniany dzisiejszą ceną';
const KIND = { own: 'własny', sm: 'SpeedMail' };
const REASON = {
  'not-ended': d => 'Dzień ' + isoToPl(d.date) + ' jeszcze się nie skończył — pokazuję BIEŻĄCY stan z ewidencji panelu (na dziś). Spis na koniec dnia zrób po jego zakończeniu albo wydrukuj arkusz w dniu spisu.',
  'before-start': d => 'Ewidencja panelu zaczyna się ' + isoToPl(d.startDate) + ', czyli po wybranym dniu — stanu na ' + isoToPl(d.date) + ' nie da się odtworzyć. Pokazuję BIEŻĄCY stan z ewidencji.',
  'no-ledger': () => 'Ewidencja fizyczna panelu nie jest prowadzona, więc stanu na dzień nie da się odtworzyć. Pokazuję BIEŻĄCE stany wg Selly (kopia panelu) — bez kolumny różnic.',
};
const S = { date: '', data: null, err: '', loading: '', lv: null, lvData: null };

/** Domyślny dzień spisu: 31.12 bieżącego roku (w styczniu — poprzedniego, bo wtedy robi się spis za miniony rok). */
export function defaultDate(today = localToday()) {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  return (m === 1 ? y - 1 : y) + '-12-31';
}
const isIso = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

async function load(date) {
  S.loading = date; S.err = '';
  try { S.data = await api('mag:stocktake', { date }); S.date = date; }
  catch (e) { S.err = e.message || 'Nie udało się przygotować spisu.'; S.data = null; S.date = date; }
  S.loading = '';
  if (mag.view === 'spis') magRender();
}

const pln = v => (v == null ? '—' : money(v) + ' zł');
const whLabel = (d, id) => { const w = d.warehouses.find(x => x.id === id); return w ? w.name : id; };
const asOf = d => (d.mode === 'date' ? 'na koniec dnia ' + isoToPl(d.date) : d.mode === 'selly' ? 'wg Selly (stan bieżący)' : 'stan bieżący z ewidencji');

/** Widok trasy #/magazyny/spis (wywoływany przez magRender). */
export function magSpis() {
  const q = mag.query && mag.query.get('d');
  const date = isIso(q) ? q : defaultDate();
  if ((S.date !== date || (!S.data && !S.err)) && S.loading !== date) load(date);
  const dateIn = dateInput({ id: 'stkDate', value: date, label: 'Dzień spisu', required: true, title: 'Dzień, na którego koniec liczony jest stan (domyślnie 31 grudnia)',
    onChange: v => { if (isIso(v)) go('/magazyny/spis?d=' + v, { replace: true }); } });
  const head = el('div', { class: 'card', id: 'magSpis' },
    el('h2', null, 'Spis z natury'),
    el('p', { class: 'muted small' }, 'Stan towaru na koniec wybranego dnia z ewidencji panelu, wyceniony kosztem zakupu — do remanentu rocznego. Pobierz CSV albo wydrukuj arkusz dla komisji. Tylko odczyt: nic nie zmienia ani w panelu, ani w Selly.'),
    el('div', { class: 'toolbar' }, el('label', { for: 'stkDate' }, 'Dzień spisu '), dateIn));
  if (S.loading || (!S.data && !S.err)) return el('div', null, head, el('div', { class: 'card' }, loadingBox('Liczę stan na wybrany dzień…', { variant: 'table' })));
  if (S.err) return el('div', null, head, el('div', { class: 'card' }, el('div', { class: 'empty error', id: 'stkErr' }, 'Nie udało się przygotować spisu: ' + S.err,
    el('div', null, el('button', { type: 'button', class: 'secondary', onclick: () => load(date) }, 'Spróbuj ponownie')))));
  const d = S.data;
  head.append(d.mode === 'date'
    ? el('div', { class: 'notice info', id: 'stkMode' }, 'Stan na koniec dnia ' + isoToPl(d.date) + ' odtworzony z ewidencji panelu (wszystkie ruchy do 23:59 tego dnia).')
    : el('div', { class: 'notice warn', id: 'stkMode' }, (REASON[d.reason] || REASON['not-ended'])(d)));
  return el('div', null, head, summary(d), list(d));
}

function tile(label, value, tip, id) {
  return el('div', { class: 'tab static', id, title: tip }, el('span', { class: 'tip' }, label), el('strong', null, value));
}

function summary(d) {
  const t = d.totals, miss = t.total.noCost, neg = t.total.negative;
  return el('div', { class: 'card', id: 'stkSum' },
    el('div', { class: 'tabs' },
      tile('Wartość netto', pln(t.total.net), 'Suma: ilość × koszt zakupu netto, tylko pozycje z dodatnim stanem i znanym kosztem', 'stkNet'),
      tile('Wartość brutto', pln(t.total.gross), 'Wartość netto powiększona o VAT według stawki produktu (brak stawki = 23%)', 'stkGross'),
      tile('Magazyny własne (netto)', pln(t.byKind.own.net), 'Wartość netto towaru we wszystkich magazynach poza SpeedMail', 'stkOwn'),
      tile('SpeedMail (netto)', pln(t.byKind.sm.net), 'Wartość netto towaru w magazynie SpeedMail wg ewidencji panelu.\n\n' + SM_TIP, 'stkSm')),
    miss || neg ? el('div', { class: 'notice warn', id: 'stkWarn' },
      miss ? plural(miss, 'Jedna pozycja nie ma', miss + ' pozycje nie mają', miss + ' pozycji nie ma') + ' kosztu zakupu na karcie produktu — nie są wliczone do wartości (filtr „Bez kosztu”). ' : '',
      neg ? plural(neg, 'Jedna pozycja ma', neg + ' pozycje mają', neg + ' pozycji ma') + ' stan ujemny — to błąd ewidencji, nie jest wyceniany (filtr „Stan ujemny”).' : '') : null,
    el('div', { class: 'stk-grid' }, sumTable('Wg magazynu', 'stkByWh', ['Magazyn', 'Rodzaj', 'Pozycji', 'Sztuk', 'Netto', 'Brutto'],
      t.byWh.map(w => [w.name, KIND[w.kind], w.rows, nf(w.qty), pln(w.net), pln(w.gross)]),
      ['Nazwa magazynu w Selly', 'Własny albo SpeedMail (rozpoznany po nazwie magazynu)', 'Ile wierszy produkt × magazyn', 'Suma dodatnich stanów', 'Wartość netto (koszt zakupu)', 'Wartość z VAT']),
    sumTable('Wg stawki VAT', 'stkByVat', ['Stawka', 'Netto', 'VAT', 'Brutto'], t.byVat.map(v => [v.vat + '%', pln(v.net), pln(v.tax), pln(v.gross)]),
      ['Stawka VAT produktu z karty w Selly (brak = 23%)', 'Wartość netto pozycji z tą stawką', 'Kwota podatku', 'Netto + VAT'])));
}

function sumTable(caption, id, heads, rows, tips) {
  return el('table', { class: 'stk-sum', id },
    el('caption', null, caption),
    el('thead', null, el('tr', null, heads.map((h, i) => el('th', { class: i > 1 || (heads.length === 4 && i) ? 'n' : null, title: tips[i] }, h)))),
    el('tbody', null, rows.map(r => el('tr', null, r.map((c, i) => el('td', { class: i > 1 || (heads.length === 4 && i) ? 'n' : null }, String(c)))))));
}

const diffCell = r => (r.diff == null ? el('span', { class: 'muted tip', title: 'Brak porównania: stan produktu w Selly nie był jeszcze sprawdzony albo spis jest wg Selly' }, '—')
  : r.diff === 0 ? '0' : el('span', { class: 'diffbad' }, (r.diff > 0 ? '+' : '') + nf(r.diff)));

function list(d) {
  if (S.lv && S.lvData === d) { S.lv.mount(mag.query); return S.lv.node; }
  const filt = (r, st) => {
    const f = st.filters;
    if (f.wh && r.wh !== f.wh) return false;
    if (f.kind && r.kind !== f.kind) return false;
    if (f.show === 'diff' && !r.diff) return false;
    if (f.show === 'nocost' && !(r.qty > 0 && r.net == null)) return false;
    if (f.show === 'neg' && !(r.qty < 0)) return false;
    return true;
  };
  const lv = listView({
    id: 'stk', route: '/magazyny/spis', noun: PRODUCTS_NOUN, sizes: SIZES, defaultSize: 100, sizeStore: 'osa-stk-size', fresh: false,
    extra: { read: g => ({ d: g('d') || '' }), write: (st, u) => { if (st.d) u.set('d', st.d); }, clear: {}, active: () => 0 },   // dzień spisu zostaje w adresie przy filtrach i sortowaniu
    title: 'Pozycje spisu (' + asOf(d) + ')',
    search: { placeholder: 'Szukaj po nazwie lub kodzie…', label: 'Szukaj produktu', tip: 'Szuka w nazwie i kodzie produktu' },
    local: { searchFields: r => [r.name, r.code], match: filt },
    filters: [
      { key: 'wh', label: 'Magazyn', tip: 'Tylko pozycje z wybranego magazynu', options: d.warehouses.map(w => [w.id, w.name]) },
      { key: 'kind', label: 'Rodzaj magazynu', tip: 'Własne magazyny albo SpeedMail', options: [['own', 'własne'], ['sm', 'SpeedMail']] },
      { key: 'show', label: 'Pokaż', tip: 'Zawęża listę do pozycji wymagających uwagi', options: [['diff', 'różnica z Selly'], ['nocost', 'bez kosztu zakupu'], ['neg', 'stan ujemny']] },
    ],
    columns: [
      { key: 'name', label: 'Produkt', sort: true, tip: 'Nazwa produktu i jego kod', value: r => r.name, cell: r => [el('div', { class: 'cell-name' }, r.name || ('#' + r.id)), r.code ? el('div', { class: 'muted small' }, r.code) : null] },
      { key: 'wh', label: 'Magazyn', sort: true, tip: 'Magazyn (własny albo SpeedMail)', value: r => whLabel(d, r.wh), cell: r => whLabel(d, r.wh) + (r.kind === 'sm' ? ' *' : '') },
      { key: 'qty', label: 'Stan', sort: true, num: true, tip: 'Ilość ' + asOf(d), value: r => r.qty, cell: r => (r.qty < 0 ? el('span', { class: 'diffbad tip', title: 'Stan ujemny — błąd ewidencji, niewyceniany' }, nf(r.qty)) : nf(r.qty)) },
      { key: 'selly', label: 'Selly teraz', sort: true, num: true, tip: 'BIEŻĄCY stan w tym magazynie wg Selly (kopia panelu z ostatniego sprawdzenia) — przy spisie na dawny dzień różnica obejmuje też późniejsze ruchy', value: r => r.selly, cell: r => (r.selly == null ? '—' : nf(r.selly)) },
      { key: 'diff', label: 'Różnica', sort: true, num: true, tip: 'Stan w spisie minus bieżący stan Selly (+ = w spisie więcej)', value: r => r.diff, cell: diffCell },
      { key: 'cost', label: 'Koszt zakupu', sort: true, num: true, tip: COST_TIP, value: r => r.cost, cell: r => (r.cost == null ? el('span', { class: 'muted tip', title: 'Brak ceny zakupu na karcie produktu — pozycja niewyceniona' }, '—') : money(r.cost)) },
      { key: 'vat', label: 'VAT', sort: true, num: true, tip: 'Stawka VAT produktu z karty w Selly; „23%*” = stawki brak, przyjęto 23%', value: r => r.vat, cell: r => (r.vatGuess ? el('span', { class: 'tip', title: 'Brak stawki VAT na karcie produktu — przyjęto 23%' }, r.vat + '%*') : r.vat + '%') },
      { key: 'net', label: 'Wartość netto', sort: true, num: true, tip: 'Stan × koszt zakupu netto (tylko dodatni stan ze znanym kosztem)', value: r => r.net, cell: r => (r.net == null ? '—' : money(r.net)) },
      { key: 'gross', label: 'Wartość brutto', sort: true, num: true, tip: 'Wartość netto + VAT wg stawki produktu', value: r => r.gross, cell: r => (r.gross == null ? '—' : money(r.gross)) },
    ],
    defaultSort: { key: 'name', dir: 'asc' }, load: () => ({ rows: d.rows }),
    hideCol: c => d.mode === 'selly' && (c.key === 'selly' || c.key === 'diff'),
    empty: d.mode === 'date' ? 'Na koniec tego dnia ewidencja nie ma żadnego towaru.' : 'Brak towaru do spisu.',
    emptyFiltered: 'Żadna pozycja nie pasuje do wyszukiwania lub filtrów.',
    actions: [
      el('button', { type: 'button', class: 'secondary', id: 'stkCsv', title: 'Pobiera wszystkie pozycje spisu (bez względu na filtry) z sumami jako CSV dla Excela', onclick: () => csv(d) }, 'Pobierz CSV'),
      el('button', { type: 'button', class: 'secondary', id: 'stkPrintBtn', title: 'Arkusz spisu A4 (wszystkie pozycje, sumy i miejsce na podpisy komisji) — drukuj albo zapisz jako PDF', onclick: () => print(d) }, 'Drukuj arkusz'),
    ],
  });
  lv.mount(mag.query);
  S.lv = lv; S.lvData = d;
  return lv.node;
}

const num = v => (v == null ? '' : String(v).replace('.', ','));

function csv(d) {
  const rows = [['Spis z natury ' + asOf(d)], [],
    ['Lp.', 'ID produktu', 'Produkt', 'Kod', 'Magazyn', 'Rodzaj', 'Stan', 'Selly teraz', 'Różnica', 'Koszt zakupu netto', 'VAT %', 'Wartość netto', 'Wartość brutto']];
  d.rows.forEach((r, i) => rows.push([i + 1, r.id, r.name, r.code, whLabel(d, r.wh), KIND[r.kind], num(r.qty), num(r.selly), num(r.diff), num(r.cost), r.vat + (r.vatGuess ? '*' : ''), num(r.net), num(r.gross)]));
  const t = d.totals;
  rows.push([], ['Razem', '', '', '', '', '', num(t.total.qty), '', '', '', '', num(t.total.net), num(t.total.gross)]);
  for (const w of t.byWh) rows.push(['Magazyn: ' + w.name, '', '', '', '', KIND[w.kind], num(w.qty), '', '', '', '', num(w.net), num(w.gross)]);
  for (const v of t.byVat) rows.push(['VAT ' + v.vat + '%', '', '', '', '', '', '', '', '', '', num(v.tax), num(v.net), num(v.gross)]);
  rows.push([], ['Koszt zakupu wg bieżącej karty produktu. * = brak stawki VAT na karcie, przyjęto 23%. Pozycje bez kosztu i ze stanem ujemnym nie są wyceniane.']);
  downloadCsv(rows, 'spis-z-natury-' + d.date);
}

// Arkusz A4 w tej samej karcie: kopia dokumentu w <body>, reszta ukryta przez @media print (css/speedmail.css → body.stk-printing)
function sheet(d) {
  const t = d.totals;
  const th = (txt, n) => el('th', { class: n ? 'n' : null }, txt);
  return el('div', { class: 'stk-doc' },
    el('h1', null, 'Arkusz spisu z natury'),
    el('p', null, 'Stan ' + asOf(d) + '. Wycena: koszt zakupu netto wg bieżącej karty produktu. Wydrukowano: ' + new Date().toLocaleString('pl-PL') + '.'),
    d.mode !== 'date' ? el('p', null, el('strong', null, 'Uwaga: '), (REASON[d.reason] || REASON['not-ended'])(d)) : null,
    el('table', null,
      el('thead', null, el('tr', null, th('Lp.'), th('Produkt'), th('Magazyn'), th('Stan', 1), th('Stwierdzono', 1), th('Koszt netto', 1), th('VAT', 1), th('Wartość netto', 1), th('Wartość brutto', 1))),
      el('tbody', null, d.rows.map((r, i) => el('tr', null, el('td', { class: 'n' }, String(i + 1)), el('td', null, r.name + (r.code ? ' (' + r.code + ')' : '')), el('td', null, whLabel(d, r.wh)),
        el('td', { class: 'n' }, nf(r.qty)), el('td', { class: 'stk-blank' }, ''), el('td', { class: 'n' }, r.cost == null ? '—' : money(r.cost)),
        el('td', { class: 'n' }, r.vat + '%' + (r.vatGuess ? '*' : '')), el('td', { class: 'n' }, r.net == null ? '—' : money(r.net)), el('td', { class: 'n' }, r.gross == null ? '—' : money(r.gross)))))),
    el('table', { class: 'stk-tot' },
      el('tbody', null,
        t.byWh.map(w => el('tr', null, el('td', null, 'Magazyn ' + w.name + ' (' + KIND[w.kind] + ')'), el('td', { class: 'n' }, pln(w.net) + ' netto'), el('td', { class: 'n' }, pln(w.gross) + ' brutto'))),
        t.byVat.map(v => el('tr', null, el('td', null, 'Stawka VAT ' + v.vat + '%'), el('td', { class: 'n' }, pln(v.net) + ' netto'), el('td', { class: 'n' }, pln(v.gross) + ' brutto'))),
        el('tr', null, el('th', null, 'Razem'), el('th', { class: 'n' }, pln(t.total.net) + ' netto'), el('th', { class: 'n' }, pln(t.total.gross) + ' brutto')))),
    t.total.noCost || t.total.negative ? el('p', null, 'Niewycenione: ' + t.total.noCost + ' poz. bez kosztu zakupu, ' + t.total.negative + ' poz. ze stanem ujemnym.') : null,
    el('p', null, 'Spis zakończono na pozycji nr ' + d.rows.length + '. * = brak stawki VAT na karcie produktu, przyjęto 23%.'),
    el('div', { class: 'stk-sign' },
      ['Przewodniczący komisji', 'Członek komisji', 'Członek komisji', 'Osoba odpowiedzialna materialnie'].map(r => el('div', null, el('div', { class: 'stk-line' }), r + ' (imię, nazwisko, podpis)'))));
}

function print(d) {
  const host = el('div', { id: 'stkPrint' }, sheet(d));
  document.body.append(host);
  document.body.classList.add('stk-printing');
  const done = () => { document.body.classList.remove('stk-printing'); host.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  try { window.print(); } finally { setTimeout(() => { if (document.body.classList.contains('stk-printing') && !matchMedia('print').matches) done(); }, 1000); }
}
