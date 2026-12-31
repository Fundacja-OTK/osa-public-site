// Raport dla zarządu (#/raporty/zarzad?m=RRRR-MM albo ?s=RRRR) — jedna strona A4 do druku / PDF, tylko administrator.
// Wszystkie liczby liczy serwer (akcja reports:board, panel/worker/src/modules/reportsBoard.js) z kopii panelu i oddaje WYŁĄCZNIE agregaty:
// sprzedaż brutto, zamówienia, średni koszyk rok do roku, licencje wg cyklu odnowienia, województwa (grupy < 5 klientów w „inne”), top 5 produktów.
// Ładowany dopiero na tej trasie (modules/raporty.js → mountBoard). Umowa: mount(box, { query }) → { stop(), update(o) }.
import { el, pageToolbar, loadingBox, isUnavailable, segmented } from '../core/ui.js?v=1a727c00';
import { api } from '../core/client.js?v=1a727c00';
import { go } from '../core/router.js?v=1a727c00';
import { wojLabel } from '../core/osa.js?v=1a727c00';
import { zl, int, qty, deltaEl, rangeText, MONTHS_LONG, STATUS_NOTE } from './raportyKit.js?v=1a727c00';

const pad = n => String(n).padStart(2, '0');
const todayIso = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const seasonOf = iso => (Number(iso.slice(5, 7)) >= 7 ? Number(iso.slice(0, 4)) + 1 : Number(iso.slice(0, 4)));
const seasonText = y => (y - 1) + '/' + String(y).slice(2);
const monthText = key => MONTHS_LONG[Number(key.slice(5, 7)) - 1] + ' ' + key.slice(0, 4);
/** Domyślnie ostatni pełny miesiąc. */
function lastMonth() { const t = todayIso(), y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)); return m === 1 ? (y - 1) + '-12' : y + '-' + pad(m - 1); }
function monthOptions() {
  const t = todayIso(); let y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  const out = [];
  for (let i = 0; i < 36; i++) { out.push(y + '-' + pad(m)); if (--m < 1) { m = 12; y--; } }
  return out;
}
/** Okres z adresu (allowlista: m albo s); zły wpis = domyślny miesiąc. */
export function readPeriod(q) {
  const m = q && q.get ? q.get('m') : null, s = q && q.get ? q.get('s') : null;
  if (s && /^\d{4}$/.test(s) && Number(s) <= seasonOf(todayIso()) && Number(s) >= 2000) return { kind: 'season', key: s };
  if (m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) && m <= todayIso().slice(0, 7) && m >= '2000-01') return { kind: 'month', key: m };
  return { kind: 'month', key: lastMonth() };
}
const hrefOf = p => '#/raporty/zarzad?' + (p.kind === 'season' ? 's=' : 'm=') + p.key;
const pct = (v, all) => (all > 0 ? (Math.round(v / all * 1000) / 10).toString().replace('.', ',') + '%' : '—');
const stamp = ms => { if (!ms) return '—'; const d = new Date(ms); return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };

// ─── Arkusz (jedna strona A4) ───────────────────────────────────────────────

function kpi(k, label, tip, main, extra) {
  return el('div', { class: 'bd-kpi', 'data-k': k }, el('div', { class: 'bd-kpi-label tip', title: tip }, label), el('div', { class: 'bd-kpi-n' }, main), ...(extra || []).filter(Boolean));
}
function th(label, tip, num) { return el('th', { class: (num ? 'n' : '') + (tip !== label ? ' tip' : ''), scope: 'col', title: tip }, label); }

function salesBlock(d) {
  const P = d.period, cur = d.sales.cur, prev = d.sales.prev, cl = rangeText(P.from, P.to), pl = rangeText(P.prevFrom, P.prevTo);
  const prevLine = (v, fmt) => (prev ? el('div', { class: 'bd-prev' }, 'rok wcześniej: ' + fmt(v)) : null);
  const dl = (a, b, fmt) => deltaEl(a, b, { fmt, cmp: true, curLabel: cl, prevLabel: pl });
  const base = ' Liczone zamówienia: wszystkie poza anulowanymi i odrzuconymi (jak domyślnie w „Raportach sprzedaży”). ' + STATUS_NOTE + ' Porównanie: te same dni rok wcześniej (' + pl + ').';
  return el('section', { class: 'bd-sec', id: 'bdSales' }, el('h3', null, 'Sprzedaż'),
    el('div', { class: 'bd-kpis' },
      kpi('value', 'Sprzedaż brutto', 'Suma wartości zamówień brutto po rabatach i kuponach (z VAT i kosztem dostawy) złożonych w okresie ' + cl + '.' + base, zl(cur.value), [prevLine(prev && prev.value, zl), dl(cur.value, prev && prev.value, zl)]),
      kpi('orders', 'Zamówienia', 'Liczba zamówień złożonych w okresie ' + cl + '.' + base, int(cur.orders), [prevLine(prev && prev.orders, int), dl(cur.orders, prev && prev.orders, int)]),
      kpi('avg', 'Średni koszyk', 'Sprzedaż brutto podzielona przez liczbę zamówień.' + base, zl(cur.avg), [prevLine(prev && prev.avg, zl), dl(cur.avg, prev && prev.avg, zl)])));
}

function licBlock(d) {
  const head = el('h3', null, 'Licencje');
  if (d.licError) return el('section', { class: 'bd-sec', id: 'bdLic' }, head, el('div', { class: 'notice warn' }, 'Liczby licencji są chwilowo niedostępne — spróbuj odświeżyć za kilka minut.'));
  if (!d.licences) return el('section', { class: 'bd-sec', id: 'bdLic' }, head, el('div', { class: 'notice' }, 'Brak konfiguracji licencji (liczonych statusów) — liczby licencji pominięte.'));
  const c = d.licences.cur, p = d.licences.prev, Y = c.season, P = d.period;
  head.textContent = 'Licencje na sezon ' + seasonText(Y);
  const rule = ' Liczone orszaki (kilka kont jednego orszaku = jeden orszak; kilka orszaków kupionych z jednego konta = kilka orszaków, jak w „Przedłużeniach”), z licencją albo kompletnym pakietem startowym — ta sama reguła co kafle „Stan odnowień” na stronie Licencji.';
  const prevLine = v => el('div', { class: 'bd-prev' }, 'rok wcześniej: ' + int(v));
  const dl = (a, b) => deltaEl(a, b, { fmt: int, cmp: true, curLabel: rangeText(P.from, P.to), prevLabel: rangeText(P.prevFrom, P.prevTo) });
  return el('section', { class: 'bd-sec', id: 'bdLic' }, head,
    el('div', { class: 'bd-kpis' },
      kpi('sold', 'Kupione w okresie', 'Orszaki, które w okresie ' + rangeText(P.from, P.to) + ' po raz pierwszy kupiły licencję na sezon ' + seasonText(Y) + '.' + rule, int(c.sold),
        [el('div', { class: 'bd-split' }, el('span', { class: 'tip', title: 'Miały licencję także w poprzednim sezonie (' + seasonText(Y - 1) + ')' }, 'odnowienia ' + int(c.renewed)), ' · ',
          el('span', { class: 'tip', title: 'Pierwsza licencja w historii' }, 'nowe ' + int(c.fresh)), ' · ',
          el('span', { class: 'tip', title: 'Wracają po przerwie: miały licencję wcześniej, ale nie w sezonie ' + seasonText(Y - 1) }, 'powroty ' + int(c.back))),
        prevLine(p.sold), dl(c.sold, p.sold)]),
      kpi('active', 'Z licencją na sezon', 'Orszaki z licencją na sezon ' + seasonText(Y) + ' na dzień ' + rangeText(c.asOf, c.asOf) + ' (zakupy po tym dniu nie są liczone).' + rule, int(c.active),
        [prevLine(p.active), dl(c.active, p.active)]),
      kpi('renew', 'Odnowiły', 'Ile orszaków z licencją na sezon ' + seasonText(Y - 1) + ' kupiło już licencję na ' + seasonText(Y) + ' (stan na ' + rangeText(c.asOf, c.asOf) + '). Uwaga: „Przedłużenia” na stronie Licencji liczą bazę szerzej — orszaki z licencją z jednego z DWÓCH poprzednich sezonów.' + rule,
        int(c.renewedAll) + ' z ' + int(c.prevSeason), [el('div', { class: 'bd-prev tip', title: 'Orszaki z licencją ' + seasonText(Y - 1) + ', które jeszcze nie kupiły ' + seasonText(Y) }, 'jeszcze nie odnowiły: ' + int(c.pending)),
          el('div', { class: 'bd-prev' }, 'rok wcześniej: ' + int(p.renewedAll) + ' z ' + int(p.prevSeason))])));
}

function regionsBlock(d) {
  const rows = d.regions || [], all = rows.reduce((s, r) => s + r.value, 0);
  const name = r => (r.key === '_other' ? 'Inne (' + int(r.groups) + ' ' + (r.groups === 1 ? 'grupa' : 'grupy') + ' < ' + d.minGroup + ' klientów)' : r.key ? wojLabel(r.key) : 'Nie ustalono');
  return el('section', { class: 'bd-sec', id: 'bdRegions' }, el('h3', { class: 'tip', title: 'Województwo klienta z notatki orszaku, a gdy jej brak — z kodu pocztowego dostawy. Województwa z mniej niż ' + d.minGroup + ' klientami są połączone w „Inne”, żeby z raportu nie dało się rozpoznać pojedynczych klientów.' }, 'Zasięg wg województw'),
    rows.length ? el('table', { class: 'bd-table', id: 'bdRegionsTable' },
      el('thead', null, el('tr', null, th('Województwo', 'Województwo'), th('Klienci', 'Liczba różnych klientów (adresów e-mail) z zamówieniami w okresie', true),
        th('Zamówienia', 'Zamówienia', true), th('Sprzedaż brutto', 'Sprzedaż brutto', true), th('Udział', 'Udział w sprzedaży brutto okresu', true))),
      el('tbody', null, rows.map(r => el('tr', { class: r.key === '_other' ? 'bd-other' : null },
        el('td', null, r.small ? el('span', { class: 'tip', title: 'Nawet po połączeniu mniej niż ' + d.minGroup + ' klientów' }, name(r)) : name(r)),
        el('td', { class: 'n' }, r.small ? '< ' + d.minGroup : int(r.customers)), el('td', { class: 'n' }, int(r.orders)), el('td', { class: 'n' }, zl(r.value)), el('td', { class: 'n' }, pct(r.value, all))))))
      : el('div', { class: 'empty' }, 'Brak zamówień w okresie.'));
}

function topBlock(d) {
  const rows = d.top || [], all = (d.sales.cur && d.sales.cur.value) || 0;
  return el('section', { class: 'bd-sec', id: 'bdTop' }, el('h3', { class: 'tip', title: 'Produkty z katalogu o największej sprzedaży brutto w okresie; pomijamy pozycje spoza katalogu i produkty z mniej niż ' + d.minGroup + ' zamówieniami.' }, 'Top 5 produktów'),
    rows.length ? el('table', { class: 'bd-table', id: 'bdTopTable' },
      el('thead', null, el('tr', null, th('Produkt', 'Produkt'), th('Sztuki', 'Sprzedane jednostki (opakowania, jak w Selly)', true), th('Sprzedaż brutto', 'Wartość pozycji brutto', true), th('Udział', 'Udział w sprzedaży brutto okresu (z dostawą)', true))),
      el('tbody', null, rows.map(r => el('tr', null, el('td', null, r.name), el('td', { class: 'n' }, qty(r.qty)), el('td', { class: 'n' }, zl(r.value)), el('td', { class: 'n' }, pct(r.value, all))))))
      : el('div', { class: 'empty' }, 'Żaden produkt nie miał w okresie co najmniej ' + d.minGroup + ' zamówień.'));
}

function sheet(d) {
  const P = d.period;
  const title = P.kind === 'season' ? 'Sezon ' + seasonText(P.season) : P.label.charAt(0).toUpperCase() + P.label.slice(1);
  return el('article', { class: 'bd-sheet', id: 'bdSheet', 'aria-label': 'Raport dla zarządu' },
    el('header', { class: 'bd-head' }, el('h2', null, 'Raport dla zarządu — ' + title),
      el('div', { class: 'bd-meta' }, 'Okres ' + rangeText(P.from, P.to) + (P.partial ? ' (do dziś — okres jeszcze trwa)' : '') + ' · porównanie z ' + rangeText(P.prevFrom, P.prevTo) +
        ' · kwoty brutto · dane z kopii panelu z ' + stamp(d.syncedMs))),
    salesBlock(d), licBlock(d),
    el('div', { class: 'bd-cols' }, regionsBlock(d), topBlock(d)),
    el('footer', { class: 'bd-foot' }, 'Raport zawiera wyłącznie liczby zbiorcze, bez danych osobowych. Grupy mniejsze niż ' + d.minGroup + ' klientów są łączone. ' +
      'Sezon licencji trwa od 1 lipca do 30 czerwca. Wygenerowano ' + stamp(d.computedMs) + ' w panelu OSA.'));
}

// ─── Ekran ──────────────────────────────────────────────────────────────────

/** Wydruk w tej samej karcie: kopia arkusza w <body>, reszta ukryta (css/raporty.css → body.bd-printing) — jedna strona bez menu panelu. */
function printSheet() {
  const src = document.getElementById('bdSheet');
  if (!src) return;
  const host = el('div', { id: 'bdPrintHost' }, src.cloneNode(true));
  host.firstChild.removeAttribute('id');
  document.body.append(host);
  document.body.classList.add('bd-printing');
  const done = () => { document.body.classList.remove('bd-printing'); host.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}

export function mount(box, o) {
  const S = { seq: 0, per: null, alive: true };
  const printBtn = el('button', { type: 'button', class: 'primary', id: 'bdPrint', disabled: true, title: 'Drukuj albo zapisz jako PDF (w oknie drukowania wybierz „Zapisz jako PDF”) — wychodzi jedna strona A4 bez menu panelu', onclick: printSheet }, 'Drukuj / PDF');
  const kind = segmented({ id: 'bdKind', label: 'Rodzaj okresu', options: [['month', 'Miesiąc', 'Raport za jeden miesiąc kalendarzowy'], ['season', 'Sezon', 'Raport za sezon licencji: od 1 lipca do 30 czerwca']], value: 'month',
    onChange: v => go(hrefOf(v === 'season' ? { kind: 'season', key: String(seasonOf(todayIso())) } : { kind: 'month', key: lastMonth() })) });
  const pick = el('select', { id: 'bdPick', 'aria-label': 'Okres raportu', title: 'Który miesiąc albo sezon', onchange: ev => go(hrefOf({ kind: S.per.kind, key: ev.target.value })) });
  const body = el('div', { id: 'bdBody' });
  box.replaceChildren(
    pageToolbar({ title: 'Raport dla zarządu', sub: 'Jedna strona do druku lub PDF: sprzedaż, licencje, zasięg i najlepsze produkty — same liczby zbiorcze, bez danych klientów.',
      actions: [el('a', { class: 'btn-secondary', href: '#/raporty', title: 'Wróć do raportów sprzedaży' }, '← Raporty'), printBtn] }),
    el('div', { class: 'bd-controls' }, kind, pick), body);

  function fillPick() {
    const t = todayIso();
    const opts = S.per.kind === 'season' ? Array.from({ length: 6 }, (_, i) => String(seasonOf(t) - i)).map(k => [k, 'Sezon ' + seasonText(Number(k))]) : monthOptions().map(k => [k, monthText(k)]);
    if (!opts.some(x => x[0] === S.per.key)) opts.push([S.per.key, S.per.kind === 'season' ? 'Sezon ' + seasonText(Number(S.per.key)) : monthText(S.per.key)]);
    pick.replaceChildren(...opts.map(([v, l]) => el('option', { value: v }, l)));
    pick.value = S.per.key;
  }
  function load() {
    const my = ++S.seq;
    printBtn.disabled = true;
    body.replaceChildren(loadingBox('Liczę raport…', { variant: 'card' }));
    api('reports:board', S.per.kind === 'season' ? { s: Number(S.per.key) } : { m: S.per.key }).then(d => {
      if (my !== S.seq || !S.alive) return;
      body.replaceChildren(sheet(d));
      printBtn.disabled = false;
    }, err => {
      if (my !== S.seq || !S.alive) return;
      const msg = isUnavailable(err) ? 'Raport dla zarządu wymaga serwera głównego panelu (Cloudflare) — chwilowo niedostępny.'
        : err && (err.code === 403 || err.status === 403) ? 'Raport dla zarządu jest dostępny tylko dla administratora panelu.' : 'Nie udało się policzyć raportu: ' + ((err && err.message) || 'błąd');
      body.replaceChildren(el('div', { class: 'empty error', role: 'alert' }, msg, el('div', null, el('button', { type: 'button', class: 'secondary', onclick: load }, 'Spróbuj ponownie'))));
    });
  }
  function update(x) {
    const per = readPeriod(x && x.query);
    if (S.per && S.per.kind === per.kind && S.per.key === per.key) return;
    S.per = per; kind.set(per.kind); fillPick(); load();
  }
  update(o);
  return { update, stop() { S.alive = false; S.seq++; } };
}
