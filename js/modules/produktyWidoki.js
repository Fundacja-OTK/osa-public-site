// Produkty → „Kończy się” (#/produkty/konczy-sie) i gotowe widoki listy związane ze stanem („Widoki ▾” w produkty.js).
// Dane: products:runway (Worker: stan ÷ średnia dzienna sprzedaż z 7 / 14 dni, kopia D1, bez zapytań do Selly; reguła w worker/modules/productsRunway.js).
// Adres: ?dni=7|14&prog=<dni zapasu, od których ostrzegamy>&sort=&dir= (tylko wartości różne od domyślnych).
// Umowa modułu widoku (produkty.js): export function mount(box, { query, listHash, unavailable }) → { stop(), update?(o) }.
import { el, pageToolbar, loadingBox, emptyState, downloadMenuButton, isUnavailable, syncedLabel, cnt } from '../core/ui.js?v=4924194c';
import { cachedRead } from '../core/cache.js?v=4924194c';

export const WIDOKI_PRESETS = [
  ['Mało na stanie (1–5 szt.)', 'sod=1&sdo=5', 'Produkty, których stan wynosi od 1 do 5 sztuk — zaraz się skończą'],
  ['Brak na stanie', 'seg=zero', 'Produkty ze stanem zero (lub ujemnym)'],
  ['Po kodzie producenta', 'sort=code', 'Wszystkie produkty w kolejności kodów producenta (puste kody na końcu)'],
  ['Po producencie', 'sort=producer', 'Produkty pogrupowane wg producenta (numer producenta; filtr „Producent” w panelu filtrów wybiera jednego)'],
];

const PATH = '/produkty/konczy-sie';
const WARN_DEFAULT = 5, DAYS = [7, 14];
const DEF_SORT = { sort: 'runway', dir: 'asc' };
const SORT_TIP = { runway: 'Sortuj po liczbie dni, na które starczy stanu', sold: 'Sortuj po sprzedaży z wybranego okresu', qty: 'Sortuj po stanie', name: 'Sortuj po nazwie' };
const fmt = v => (v == null || v === '' ? '—' : String(v).replace('.', ','));
const daysText = v => (v === 0 ? 'brak towaru' : fmt(v) + ' dni');
const th = (label, tip, key, st, onSort, cls) => el('th', { class: cls || null, 'aria-sort': st.sort === key ? (st.dir === 'desc' ? 'descending' : 'ascending') : null },
  key ? el('button', { type: 'button', class: 'th-sort', 'data-sort': key, title: tip, onclick: () => onSort(key) }, label, (st.sort === key ? (st.dir === 'desc' ? ' ↓' : ' ↑') : '')) : el('span', { title: tip, class: 'tip' }, label));

function parse(query) {
  const g = k => (query && query.get ? query.get(k) : null) || '';
  const days = DAYS.includes(parseInt(g('dni'), 10)) ? parseInt(g('dni'), 10) : 7;
  const warn = Math.min(365, Math.max(1, parseFloat(String(g('prog')).replace(',', '.')) || WARN_DEFAULT));
  const sort = ['runway', 'sold', 'qty', 'name'].includes(g('sort')) ? g('sort') : DEF_SORT.sort;
  return { days, warn, sort, dir: g('dir') === 'desc' ? 'desc' : g('dir') === 'asc' ? 'asc' : (sort === 'name' || sort === 'runway' ? 'asc' : 'desc') };
}
function href(st) {
  const p = new URLSearchParams();
  if (st.days !== 7) p.set('dni', String(st.days));
  if (st.warn !== WARN_DEFAULT) p.set('prog', String(st.warn));
  if (st.sort !== DEF_SORT.sort) p.set('sort', st.sort);
  if (st.sort !== DEF_SORT.sort || st.dir !== DEF_SORT.dir) p.set('dir', st.dir);
  const q = p.toString();
  return PATH + (q ? '?' + q : '');
}
/** Sortowanie po stronie przeglądarki (≤ 500 wierszy z Workera): tekst rosnąco, liczby malejąco; puste i bez sprzedaży na końcu. */
export function sortRows(rows, sort, dir) {
  const val = r => (sort === 'name' ? String(r.name || '') : Number(r[sort]));
  const mul = dir === 'desc' ? -1 : 1;
  return rows.slice().sort((a, b) => {
    const x = val(a), y = val(b), xe = x === '' || Number.isNaN(x), ye = y === '' || Number.isNaN(y);
    if (xe || ye) return xe === ye ? 0 : xe ? 1 : -1;
    return (typeof x === 'string' ? x.localeCompare(y, 'pl') : x - y) * mul;
  });
}

export function mount(box, o) {
  let st = parse(o.query), data = null, stopped = false, seq = 0;
  const root = el('div');
  box.replaceChildren(root);

  function load() {
    const my = ++seq;
    root.replaceChildren(el('div', { class: 'card' }, loadingBox('Liczę, na ile dni starczy towaru…', { variant: 'table' })));
    cachedRead('products:runway', { days: st.days }, { ttl: 2 * 60e3, personal: false, onUpdate: d => { if (!stopped && my === seq) { data = d; paint(); } } })
      .then(d => { if (stopped || my !== seq) return; data = d; paint(); },
        e => { if (stopped || my !== seq) return; root.replaceChildren(isUnavailable(e) ? o.unavailable() : el('div', { class: 'card' }, el('div', { class: 'empty error', role: 'alert' }, 'Nie udało się policzyć zapasu. ',
          el('button', { type: 'button', class: 'secondary', id: 'rwRetry', onclick: load }, 'Spróbuj ponownie')))); });
  }
  const setState = p => { st = { ...st, ...p }; history.replaceState(null, '', '#' + href(st)); o.query = new URLSearchParams(href(st).split('?')[1] || ''); if (p.days) load(); else paint(); };
  const onSort = key => setState({ sort: key, dir: st.sort === key ? (st.dir === 'asc' ? 'desc' : 'asc') : (key === 'name' || key === 'runway' ? 'asc' : 'desc') });

  function table() {
    const rows = sortRows(data.rows, st.sort, st.dir);
    return { sheet: 'Kończy się', file: 'produkty-konczy-sie', note: 'Starczy na = stan ÷ średnia dzienna sprzedaż z ostatnich ' + st.days + ' dni',
      columns: [{ header: 'ID', width: 8 }, { header: 'Produkt', width: 44 }, { header: 'Kod', width: 16 }, { header: 'Stan', width: 8 }, { header: 'Sprzedano (' + st.days + ' dni)', width: 14 },
        { header: 'Średnio dziennie', width: 14 }, { header: 'Starczy na (dni)', width: 14 }],
      rows: rows.map(r => [Number(r.id), r.name, r.code || '', r.qty, r.sold, r.perDay, r.runway]) };
  }

  function paint() {
    if (!data) return;
    const rows = sortRows(data.rows, st.sort, st.dir);
    const low = rows.filter(r => r.runway <= st.warn).length;
    const dl = downloadMenuButton('rwDl', table, 'rwToast', !rows.length, { cls: 'secondary', title: 'Pobierz tę listę (z bieżącym okresem i sortowaniem) jako plik' });
    const dayBtns = el('div', { class: 'tabs', role: 'group', 'aria-label': 'Okres sprzedaży' }, DAYS.map(d =>
      el('button', { type: 'button', class: 'tab', id: 'rwDays' + d, 'aria-pressed': String(st.days === d), title: 'Tempo sprzedaży liczone z ostatnich ' + d + ' dni (łącznie z dzisiejszym)', onclick: () => st.days !== d && setState({ days: d }) }, d + ' dni')));
    const warnIn = el('input', { type: 'number', id: 'rwWarn', min: '1', max: '365', step: '1', value: String(st.warn), 'aria-label': 'Ostrzegaj, gdy starczy na mniej niż tyle dni', class: 'qty-in',
      onchange: ev => { const n = Math.min(365, Math.max(1, parseFloat(ev.target.value) || WARN_DEFAULT)); setState({ warn: n }); } });
    const body = !rows.length ? emptyState({ text: 'Brak produktów ze sprzedażą w tym okresie.', hint: 'Lista obejmuje tylko produkty, które sprzedały się w ostatnich ' + st.days + ' dniach (bez zamówień anulowanych).', id: 'rwEmpty' })
      : el('div', { class: 'table-wrap' }, el('table', { class: 'rich pl-table', id: 'rwTable' },
        el('thead', null, el('tr', null,
          th('Produkt', 'Nazwa, numer ID i kod producenta (kliknij nazwę, żeby otworzyć kartę produktu)', 'name', st, onSort),
          th('Stan', 'Stan produktu wg Selly (suma ze wszystkich magazynów)', 'qty', st, onSort, 'num'),
          th('Sprzedano', 'Sztuki sprzedane w ostatnich ' + st.days + ' dniach (bez zamówień anulowanych i odrzuconych)', 'sold', st, onSort, 'num'),
          th('Dziennie', 'Średnia dzienna sprzedaż = sprzedano ÷ ' + st.days, null, st, onSort, 'num'),
          th('Starczy na', 'Stan ÷ średnia dzienna sprzedaż. Przy stanie zero: brak towaru. Produkty bez sprzedaży w okresie nie są pokazywane.', 'runway', st, onSort, 'num'))),
        el('tbody', null, rows.map(r => el('tr', { 'data-id': r.id },
          el('td', null, el('a', { href: '#/produkty/' + encodeURIComponent(r.id), title: 'Otwiera kartę produktu' }, r.name || ('Produkt #' + r.id)),
            el('div', { class: 'muted small' }, '#' + r.id + (r.code ? ' · ' + r.code : '') + (r.visible ? '' : ' · ukryty'))),
          el('td', { class: 'num' }, fmt(r.qty)), el('td', { class: 'num' }, fmt(r.sold)), el('td', { class: 'num' }, fmt(r.perDay)),
          el('td', { class: 'num' }, el('strong', { class: r.runway <= st.warn ? 'tag bad' : null }, daysText(r.runway))))))));
    root.replaceChildren(el('div', { class: 'card' },
      pageToolbar({ title: 'Kończy się', sub: 'Na ile dni starczy towaru przy dotychczasowej sprzedaży — najpilniejsze na górze. Liczone z kopii panelu, bez zapytań do Selly.', actions: [dl] }),
      el('div', { class: 'toolbar' }, dayBtns,
        el('label', { class: 'tip', title: 'Wiersze, którym starczy na mniej dni niż ta liczba, są wyróżnione' }, 'Ostrzegaj poniżej ', warnIn, ' dni')),
      el('p', { class: 'muted small', id: 'rwInfo' }, cnt(data.total, 'produkt', 'produkty', 'produktów') + ' ze sprzedażą w ostatnich ' + st.days + ' dniach · do ostrzeżenia: ' + low
        + ' · kopia produktów z: ' + syncedLabel(data.syncedMs) + (data.capped ? ' · pokazano pierwsze ' + data.rows.length : '')),
      body));
  }
  load();
  return { stop() { stopped = true; }, update(n) { o = n; const next = parse(n.query); if (next.days !== st.days) { st = next; load(); } else { st = next; paint(); } } };
}
