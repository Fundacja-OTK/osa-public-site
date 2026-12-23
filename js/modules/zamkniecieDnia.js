// „Zamknięcie dnia” (#/zamkniecie-dnia): wieczorne „czy coś zostało w połowie?” — jedna strona liczników z kopii panelu (0 zapytań do Selly).
// Każdy licznik to <a href> do listy z tym samym filtrem (liczba = lista), z podpowiedzią, co liczy. Do tego kontrola numeracji faktur
// w wybranym okresie (luki, duplikaty, daty nie po kolei — same numery). Wydruk i CSV podsumowania: same liczby i numery, bez nabywców.
// Serwer: dayclose:summary (odczyt zamówień) i dayclose:numbering (odczyt faktur) — panel/worker/src/modules/dayClose.js.
import { el, pageToolbar, loadingBox, emptyState, isUnavailable, store, downloadCsv } from '../core/ui.js?v=5199cdb5';
import { api } from '../core/client.js?v=5199cdb5';
import { UNITS, nf, plDate, qs, isoOk, form, dayTiles, numberTiles, csvRows } from './zamkniecieDniaLogika.js?v=5199cdb5';

const GROUPS_KEY = 'osa-ord-sgroups';   // własne przypisania statusów do grup (lista Zamówień → Zaawansowane → Grupy statusów)
const MSG_UNAVAILABLE = 'Zamknięcie dnia wymaga serwera głównego panelu (Cloudflare) — chwilowo niedostępny.';
const overridesNow = () => { const o = store(GROUPS_KEY); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; };

// ─── Widok ──────────────────────────────────────────────────────────────────

const S = { root: null, seq: 0, nseq: 0, day: null, num: null, from: '', to: '', dayBox: null, numBox: null };

function tileNode(x) {
  const cls = 'pl-stile ' + (x.kind === 'info' ? (x.count ? '' : 'ok') : x.count ? 'warn' : 'ok');
  return el('a', { class: cls.trim(), id: x.id, href: x.href, title: x.label + ' — ' + x.sub + '. ' + x.tip },
    el('span', { class: 'pl-stile-label' }, x.label),
    el('span', { class: 'pl-stile-main' }, el('span', { class: 'pl-stile-n' }, nf(x.count)), el('span', { class: 'pl-unit' }, form(x.count, x.unit))),
    el('span', { class: 'pl-stile-sub' }, x.sub));
}

function errorBox(err, again) {
  const msg = isUnavailable(err) ? MSG_UNAVAILABLE : err && (err.code === 403 || err.status === 403) ? 'Brak uprawnień do tych danych.' : 'Nie udało się wczytać: ' + ((err && err.message) || 'błąd');
  return el('div', { class: 'empty error' }, msg, el('div', null, el('button', { type: 'button', class: 'secondary', onclick: again }, 'Spróbuj ponownie')));
}

function renderDay() {
  const d = S.day;
  if (!d) return;
  const extra = [];
  const nt = (d.shipped && d.shipped.noTracking) || [];
  if (nt.length) extra.push(el('div', { class: 'notice warn dc-note', id: 'dcNoTrkToday' },
    el('span', { class: 'tip', title: 'Listy utworzone dziś w panelu, przy których nie zapisał się numer przesyłki (np. przewoźnik nie oddał etykiety). Sprawdź w karcie zamówienia albo w Selly.' },
      'Utworzone dziś bez numeru przesyłki (' + nf(d.shipped.noTrackingAll) + '): '),
    ...nt.flatMap((o, i) => [i ? ', ' : '', el('a', { href: '#/zamowienia/' + encodeURIComponent(o.orderId), title: 'Otwórz zamówienie' }, o.number || o.orderId)])));
  S.dayBox.replaceChildren(el('div', { class: 'pl-stiles', id: 'dcTiles' }, ...dayTiles(d, overridesNow()).map(tileNode)), ...extra);
}

function loadDay() {
  const my = ++S.seq;
  S.dayBox.replaceChildren(loadingBox('Wczytywanie…', { variant: 'lines' }));
  return api('dayclose:summary').then(d => { if (my !== S.seq || !S.root) return; S.day = d; renderDay(); paintSub(); })
    .catch(e => { if (my === S.seq && S.root) S.dayBox.replaceChildren(errorBox(e, loadDay)); });
}

function seriesTable(n) {
  const head = [['Seria', 'Prefiks i sufiks numeru (np. „FV/…/12/2026”) — każda seria ma własną numerację'], ['Faktur', 'Faktur tej serii w okresie (w kopii panelu)'],
    ['Pierwszy', 'Najniższy numer serii w okresie'], ['Ostatni', 'Najwyższy numer serii w okresie'], ['Poprzedni', 'Ostatni numer tej serii sprzed okresu (od niego liczymy lukę na początku)'],
    ['Brakuje', 'Ile numerów brakuje w serii (między poprzednim / pierwszym a ostatnim)']];
  return el('div', { class: 'table-wrap' }, el('table', { class: 'dc-table', id: 'dcSeries' },
    el('thead', null, el('tr', null, head.map(([l, t], i) => el('th', { title: t, class: (i === 1 || i === 5 ? 'n ' : '') + 'tip' }, l)))),
    el('tbody', null, (n.series || []).map(s => el('tr', null, el('td', null, (s.prefix || '') + '…' + (s.sufiks || '')), el('td', { class: 'n' }, nf(s.count)), el('td', null, s.first), el('td', null, s.last),
      el('td', null, s.prev || '—'), el('td', { class: 'n' }, nf(s.gapN)))))));
}

function detailsList(id, title, items) {
  if (!items.length) return null;
  return el('details', { class: 'dc-det', id }, el('summary', null, title + ' (' + nf(items.length) + ')'), el('ul', { class: 'dc-list' }, ...items));
}

function renderNum() {
  const n = S.num;
  if (!n) return;
  const gaps = (n.series || []).flatMap(s => s.gaps).map(g => el('li', null, g.from === g.to ? g.from : g.from + ' – ' + g.to, g.n > 1 ? el('span', { class: 'muted' }, ' (' + nf(g.n) + ')') : null,
    g.wide ? el('span', { class: 'muted tip', title: 'Bardzo szeroka luka — zwykle literówka w jednym numerze, a nie brakujące faktury.' }, ' — sprawdź numer') : null));
  const dups = (n.dups || []).map(x => el('li', null, el('a', { href: '#/zamowienia/faktury?' + qs({ q: x.number }), title: 'Pokaż faktury z tym numerem' }, x.number), el('span', { class: 'muted' }, ' × ' + x.n)));
  const ord = (n.order || []).map(x => el('li', null, el('a', { href: '#/zamowienia/' + encodeURIComponent(x.orderId), title: 'Otwórz zamówienie tej faktury' }, x.number), ' — ' + plDate(x.date) + ', a ' + x.prevNumber + ' — ' + plDate(x.prevDate)));
  const notes = [];
  if (n.pending) notes.push(el('div', { class: 'notice warn', id: 'dcNumPending' }, nf(n.pending) + ' ' + form(n.pending, UNITS.ord) + ' z okresu nie ma jeszcze sprawdzonych faktur w kopii panelu — luki mogą wynikać z braku w kopii. ',
    el('a', { href: '#/zamowienia/faktury?' + qs({ from: n.from, to: n.to }), title: 'Lista faktur z tego okresu — tam „Uzupełnij z Selly”' }, 'Uzupełnij w Fakturach ›')));
  if (n.truncated) notes.push(el('div', { class: 'notice' }, 'Okres ma bardzo dużo faktur albo serii — pokazano część. Zawęź okres.'));
  S.numBox.replaceChildren(...notes, el('div', { class: 'pl-stiles', id: 'dcNumTiles' }, ...numberTiles(n).map(tileNode)),
    n.series && n.series.length ? seriesTable(n) : emptyState({ text: 'Brak faktur w kopii panelu z tego okresu.', hint: 'Wybierz inny okres albo uzupełnij kopię w Fakturach („Uzupełnij z Selly”).', action: { href: '#/zamowienia/faktury', label: 'Faktury' } }),
    detailsList('dcGapList', 'Brakujące numery', gaps), detailsList('dcDupList', 'Duplikaty', dups), detailsList('dcOrderList', 'Daty nie po kolei', ord));
}

function loadNum() {
  const my = ++S.nseq;
  S.numBox.replaceChildren(loadingBox('Sprawdzanie numeracji…', { variant: 'lines' }));
  return api('dayclose:numbering', { from: S.from, to: S.to }).then(n => { if (my !== S.nseq || !S.root) return; S.num = n; S.from = n.from; S.to = n.to; syncDates(); renderNum(); })
    .catch(e => { if (my === S.nseq && S.root) S.numBox.replaceChildren(errorBox(e, loadNum)); });
}

function syncDates() {
  const f = document.getElementById('dcFrom'), t = document.getElementById('dcTo');
  if (f && S.from) f.value = S.from;
  if (t && S.to) t.value = S.to;
}

function paintSub() {
  const sub = document.getElementById('dcSub');
  if (sub && S.day) sub.textContent = 'Dziś ' + plDate(S.day.today) + ' — liczby z kopii panelu (bez zapytań do Selly). Kliknij licznik, by otworzyć listę z tym filtrem.';
}

/** Wydruk w tej samej karcie: kopia podsumowania w <body>, reszta ukryta (css/pulpit.css → body.dc-printing). */
function printSummary() {
  const rows = csvRows(S.day, S.num, overridesNow());
  const host = el('div', { id: 'dcPrint' }, el('h2', null, 'Zamknięcie dnia ' + (S.day ? plDate(S.day.today) : '')),
    el('table', null, el('tbody', null, rows.map(r => el('tr', null, r.map(v => el('td', null, String(v))))))));
  document.body.append(host);
  document.body.classList.add('dc-printing');
  const done = () => { document.body.classList.remove('dc-printing'); host.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  try { window.print(); } finally { setTimeout(() => { if (document.body.classList.contains('dc-printing') && !matchMedia('print').matches) done(); }, 1000); }
}

function build(query) {
  const q = k => (query && query.get ? String(query.get(k) || '') : '');
  S.from = isoOk(q('from')) ? q('from') : ''; S.to = isoOk(q('to')) ? q('to') : '';
  S.dayBox = el('div', { id: 'dcDay' });
  S.numBox = el('div', { id: 'dcNum' });
  const from = el('input', { type: 'date', id: 'dcFrom', 'aria-label': 'Okres od', title: 'Pierwszy dzień okresu (data wystawienia faktury). Domyślnie 1. dzień bieżącego miesiąca.' });
  const to = el('input', { type: 'date', id: 'dcTo', 'aria-label': 'Okres do', title: 'Ostatni dzień okresu (włącznie). Domyślnie dziś. Okres najwyżej 366 dni.' });
  const run = () => { S.from = from.value; S.to = to.value; loadNum(); };
  const actions = [
    el('button', { type: 'button', class: 'secondary', id: 'dcRefresh', title: 'Policz wszystko jeszcze raz z kopii panelu (kopia synchronizuje się z Selly w tle)', onclick: () => { loadDay(); loadNum(); } }, '↻ Odśwież'),
    el('button', { type: 'button', class: 'secondary', id: 'dcCsv', title: 'Pobierz podsumowanie jako CSV (same liczby i numery faktur, bez danych klientów)', onclick: () => downloadCsv(csvRows(S.day, S.num, overridesNow()), 'zamkniecie-dnia') }, 'CSV'),
    el('button', { type: 'button', class: 'secondary', id: 'dcPrintBtn', title: 'Wydrukuj podsumowanie (same liczby i numery faktur)', onclick: printSummary }, 'Drukuj'),
  ];
  S.root.replaceChildren(
    pageToolbar({ title: 'Zamknięcie dnia', sub: el('span', { id: 'dcSub' }, 'Co zostało w połowie — liczby z kopii panelu.'), actions }),
    el('section', { class: 'card dc-sec', id: 'dcDayCard', 'aria-label': 'Dzisiejsze liczniki' }, S.dayBox),
    el('section', { class: 'card dc-sec', id: 'dcNumCard', 'aria-label': 'Numeracja faktur' },
      el('div', { class: 'pl-head' }, el('h2', { class: 'tip', title: 'Kontrola ciągłości numerów faktur z kopii panelu: luki, duplikaty i daty nie po kolei — same numery, bez nabywców.' }, 'Numeracja faktur'),
        el('div', { class: 'dc-range' }, from, el('span', { 'aria-hidden': 'true' }, '–'), to,
          el('button', { type: 'button', class: 'secondary', id: 'dcNumRun', title: 'Sprawdź numerację faktur wystawionych w wybranym okresie', onclick: run }, 'Sprawdź'))),
      S.numBox));
  syncDates();
  loadDay();
  loadNum();
}

export default {
  id: 'zamkniecie-dnia',
  title: 'Zamknięcie dnia',
  routes: [''],
  mount(host, params) { S.root = host; S.day = null; S.num = null; build(params && params.query); },
  unmount() { S.seq++; S.nseq++; S.root = null; },
};
