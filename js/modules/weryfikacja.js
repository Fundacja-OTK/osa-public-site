// Moduł „Centrum weryfikacji” (#/weryfikacja, tylko administrator): które zapisy panelu sprawdzono na prawdziwym Selly, a które nie.
// Na górze „Sezon — sprawdź najpierw” (wpisy season + pasek postępu wysokiego ryzyka) i numery rekordów testowych (klient, zamówienie, kupon).
// Lista z rejestru shared/verifyRegistry.js (verify:list) pogrupowana wg modułu, stan z D1: niesprawdzone / sprawdzone (kto, kiedy) / niezgodne.
// Karta wpisu (#/weryfikacja/<id>): sprawdzenie automatyczne na rekordzie testowym (verify:preview → potwierdzenie → verify:run: zapis próbny,
// odczyt kontrolny, przywrócenie — serwer wymusza rekord testowy, limit, opId) albo instrukcja ręczna i „Oznacz jako sprawdzone” (verify:mark).
// „Samosprawdzenie codzienne”: wyniki sond odczytu z crona (05:30, ≤ 15 zapytań do Selly) i wyłącznik (verify:config { autoDaily }).
// Treść z serwera wyłącznie przez el() (textContent); linki tylko do własnych widoków (#/…).
import { el, flash, loadingBox, dateStr, statusPill, pageToolbar, sortTh } from '../core/ui.js?v=8393ab54';
import { sortRows } from '../core/listLogic.js?v=8393ab54';
import { api, ctx } from '../core/client.js?v=8393ab54';
import { go } from '../core/router.js?v=8393ab54';
import { listView } from '../core/listView.js?v=8393ab54';
import { confirmDialog } from '../core/confirm.js?v=8393ab54';
import { nextSteps, sortLearn, learnHint, LEARN_STATE } from './weryfikacjaLogic.js?v=8393ab54';

const STATUS = {
  todo: ['niesprawdzone', 'neutral', 'Nikt jeszcze nie potwierdził, że ten zapis działa na prawdziwym Selly.'],
  ok: ['sprawdzone', 'ok', 'Zapis potwierdzony na prawdziwym Selly (kto i kiedy — w podpowiedzi).'],
  bad: ['niezgodne', 'bad', 'Sprawdzenie pokazało, że Selly zapisuje inaczej, niż zakłada panel — do poprawki.'],
};
const RISK_RANK = { wysokie: 3, 'średnie': 2, niskie: 1 };
const S = { data: null, lv: null, root: null, head: null, box: null, all: null, seq: 0, open: {} };   // open: sekcje rozwinięte przez użytkownika (do końca wizyty)
/** Telefon (≤ 640 px): tabela jako karty „etykieta – wartość” (wspólny wygląd .lv-cards); na większym ekranie zwykła tabela. */
function cards(table, labels) {
  table.classList.add('lv-table', 'lv-cards');
  for (const tr of table.querySelectorAll('tbody > tr')) if (tr.children.length === labels.length) [...tr.children].forEach((td, i) => { if (i) td.dataset.label = labels[i]; });
  return table;
}
const isAdmin = () => !!(ctx.boot && ctx.boot.isAdmin);
const opId = () => 'ver-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
const when = ms => (ms ? dateStr(new Date(Number(ms)).toISOString()) : '');
const safeHref = h => (typeof h === 'string' && /^#\/[\w/-]*$/.test(h) ? h : null);
const who = it => (it.status === 'todo' ? '' : (it.via === 'auto' ? 'sprawdzenie automatyczne' : 'oznaczenie ręczne') + (it.login ? ', ' + it.login : '') + (it.ms ? ', ' + when(it.ms) : ''));
const pill = it => statusPill(STATUS[it.status][0], STATUS[it.status][1], STATUS[it.status][2] + (who(it) ? '\n' + who(it) : '') + (it.note ? '\nWynik: ' + it.note : ''));

async function load(force) {
  if (!S.data || force) S.data = await api('verify:list', {});
  return S.data;
}

function list() {
  return listView({
    id: 'ver', route: '/weryfikacja', title: 'Wszystkie zapisy', noun: ['zapis', 'zapisy', 'zapisów'], cards: true,
    intro: ['Każdy zapis panelu, którego jeszcze nie potwierdzono na prawdziwym Selly. Otwórz wpis: część sprawdzisz jednym kliknięciem na rekordzie testowym, resztę według instrukcji.'],
    columns: [
      { key: 'title', label: 'Zapis', sort: true, tip: 'Co panel zapisuje w Selly — kliknij, żeby sprawdzić',
        cell: r => el('a', { href: '#/weryfikacja/' + encodeURIComponent(r.id), class: 'cell-name' }, r.title) },
      { key: 'module', label: 'Moduł', sort: true, tip: 'Część panelu, której dotyczy zapis' },
      { key: 'risk', label: 'Ryzyko', sort: true, num: true, tip: 'Co grozi, gdy zapis działa źle: wysokie = zła dana lub utracona praca, średnie = funkcja nie działa, niskie = kosmetyka',
        value: r => RISK_RANK[r.risk] || 0, cell: r => r.risk },
      { key: 'auto', label: 'Sposób', sort: true, tip: 'Automatycznie = panel sam zapisze próbnie na rekordzie testowym i przywróci; ręcznie = według instrukcji',
        value: r => (r.auto ? 'automatycznie' : 'ręcznie'), cell: r => (r.auto ? 'automatycznie' : 'ręcznie') },
      { key: 'status', label: 'Stan', sort: true, tip: 'Niesprawdzone / sprawdzone (kto i kiedy — najedź) / niezgodne', value: r => STATUS[r.status][0], cell: pill },
    ],
    defaultSort: { key: 'module', dir: 'asc' }, search: { placeholder: 'Szukaj zapisu' },
    local: { searchFields: ['title', 'module', 'how'], match: (r, st) => (!st.filters.stan || r.status === st.filters.stan) && (!st.filters.modul || r.module === st.filters.modul)
      && (!st.filters.sposob || (st.filters.sposob === 'a' ? !!r.auto : !r.auto)) && (!st.filters.sezon || !!r.season) },
    filters: [
      { key: 'stan', label: 'Stan', tip: 'Tylko zapisy w wybranym stanie', options: Object.keys(STATUS).map(k => [k, STATUS[k][0]]) },
      { key: 'modul', label: 'Moduł', tip: 'Tylko zapisy jednej części panelu', options: async () => [...new Set(((await load()).items || []).map(x => x.module))].map(m => [m, m]) },
      { key: 'sposob', label: 'Sposób', tip: 'Automatycznie (na rekordzie testowym) albo ręcznie (instrukcja)', options: [['a', 'automatycznie'], ['r', 'ręcznie']] },
      { key: 'sezon', label: 'Sezon', tip: 'Tylko zapisy z grupy „Sezon — sprawdź najpierw” (używane w szczycie sezonu)', options: [['1', 'tylko sezonowe']] },
    ],
    headActions: [el('a', { class: 'btn-secondary', href: '#/straznik-selly/zapisy', title: 'Sucha próba Strażnika: czy formularze Selly mają pola, których panel potrzebuje (bez zapisu)' }, 'Gotowość zapisów')],
    load: async (st, kind) => { const d = await load(!!(kind && (kind.manual || kind.background))); return { rows: d.items, total: d.items.length }; },
    open: r => go('/weryfikacja/' + encodeURIComponent(r.id)),
    empty: 'Rejestr jest pusty.',
  });
}

// ─── Góra ekranu: następne kroki; reszta zwinięta ──────────────────────────
/** Zwijana sekcja pamiętająca wybór użytkownika (przerysowanie nagłówka jej nie zamyka). */
function fold(id, attrs, summary, ...body) {
  const det = el('details', { ...attrs, id, open: S.open[id] ? true : null }, summary, ...body);
  det.addEventListener('toggle', () => { S.open[id] = det.open; });
  return det;
}
function openSection(id) {
  const det = document.getElementById(id);
  if (!det) return;
  det.open = true; S.open[id] = true;
  if (det.scrollIntoView) det.scrollIntoView({ block: 'start' });
  const sum = det.querySelector('summary'); if (sum) sum.focus({ preventScroll: true });
}
function nextCard(d) {
  const steps = nextSteps(d), c = d.counts || {}, total = (c.ok || 0) + (c.bad || 0) + (c.todo || 0);
  const item = s => el('li', { 'data-step': s.id },
    s.href ? el('a', { href: s.href }, s.text) : s.text,
    s.open ? [' ', el('button', { type: 'button', class: 'ghost', title: 'Rozwija tę część niżej na ekranie', onclick: () => openSection(s.open) }, s.href ? 'Pokaż listę' : 'Pokaż')] : null);
  return el('div', { class: 'card', id: 'verNext' }, el('h3', null, 'Co teraz zrobić'),
    steps.length ? el('ol', { id: 'verSteps3' }, steps.map(item)) : el('p', { id: 'verNothing' }, 'Nic pilnego. Wszystko sprawdzone.'),
    el('p', { class: 'small muted' }, el('span', { class: 'tip', title: 'Ile zapisów panelu potwierdzono na prawdziwym Selly' }, 'Sprawdzone: ' + (c.ok || 0) + ' z ' + total)));
}
function learnCard(d) {
  const rows = sortLearn(d.learn);
  if (!rows.length) return null;
  const n = s => rows.filter(r => r.state === s).length;
  const sum = 'Otwórz raz, żeby włączyć — ' + (n('wait') || n('paused') ? 'czeka: ' + n('wait') + (n('paused') ? ', wstrzymane: ' + n('paused') : '') : 'wszystko włączone');
  const table = cards(el('table', { id: 'verLearnTable' },
    el('thead', null, el('tr', null, [['Ekran', 'Ekran panelu — kliknij, żeby otworzyć'], ['Stan', 'włączony = można zapisywać; czeka = jeszcze nikt go nie otworzył; wstrzymany = zapis wyłączony'], ['Co zrobić', 'Co zrobić z tym ekranem']]
      .map(([h, tip]) => el('th', null, el('span', { class: 'tip', title: tip }, h))))),
    el('tbody', null, rows.map(r => el('tr', { 'data-screen': r.screen, 'data-state': r.state },
      el('td', null, safeHref(r.href) ? el('a', { href: r.href }, r.title) : r.title),
      el('td', null, statusPill(LEARN_STATE[r.state][0], LEARN_STATE[r.state][1], learnHint(r))),
      el('td', null, learnHint(r), r.why === 'changed' ? [' ', el('a', { href: '#/straznik-selly' }, 'Szczegóły')] : null))))), ['Ekran', 'Stan', 'Co zrobić']);
  return fold('verLearn', { class: 'card' }, el('summary', { title: 'Ekrany, które na początku tylko pokazują dane' }, el('strong', null, sum)),
    el('p', { class: 'small' }, 'Te ekrany na początku tylko pokazują dane. Gdy administrator otworzy taki ekran, panel sprawdzi formularz w Selly i sam włączy zapis. Samo otwarcie niczego w sklepie nie zmienia.'),
    el('div', { class: 'table-wrap' }, table));
}

// ─── Sezon — sprawdź najpierw ──────────────────────────────────────────────
function seasonCard(d) {
  const items = d.items || [], season = items.filter(x => x.season);
  const high = items.filter(x => x.risk === 'wysokie'), highOk = high.filter(x => x.status === 'ok').length;
  const bar = el('progress', { id: 'verHighBar', max: String(high.length || 1), value: String(highOk), 'aria-label': 'Sprawdzone zapisy wysokiego ryzyka',
    title: highOk + ' z ' + high.length + ' zapisów wysokiego ryzyka potwierdzono na prawdziwym Selly' });
  const order = it => (it.status === 'ok' ? 2 : it.status === 'bad' ? 0 : 1) * 10 - (RISK_RANK[it.risk] || 0);
  const left = season.filter(x => x.status !== 'ok').length;
  return fold('verSeason', { class: 'card' },
    el('summary', { title: 'Zapisy używane w szczycie sezonu (zamówienia, stany, kupony, faktury, przesyłki, wpłaty)' },
      el('strong', null, 'Sezon — sprawdź najpierw (' + season.length + ')' + (left ? ' — do sprawdzenia: ' + left : ' — wszystkie sprawdzone'))),
    el('p', { class: 'small' }, el('span', { class: 'tip', title: 'Wszystkie zapisy o ryzyku „wysokie” w całym rejestrze, nie tylko sezonowe' }, 'Wysokie ryzyko: '),
      el('strong', { id: 'verHighCount' }, highOk + ' z ' + high.length), ' sprawdzone'),
    bar, seasonList(season.slice().sort((a, b) => order(a) - order(b))));
}
function seasonList(items) {
  return el('ul', { class: 'small', id: 'verSeasonList' }, items.map(it => el('li', null,
    el('a', { href: '#/weryfikacja/' + encodeURIComponent(it.id), title: it.auto ? 'Sprawdzisz jednym kliknięciem na rekordzie testowym' : 'Sprawdzasz ręcznie według instrukcji (nieodwracalne albo z e-mailem do klienta)' }, it.title),
    ' ', pill(it), ' ', el('span', { class: 'muted' }, it.auto ? 'automatycznie' : 'ręcznie'))));
}

// ─── Rekordy testowe (nagłówek listy) ──────────────────────────────────────
const REC = {
  clientId: { id: 'verClient', label: 'Klient testowy (Test Test)', tip: 'Klient „Test Test” — panel znajduje go sam po nazwie; możesz też wpisać jego numer albo nazwę. Serwer sprawdza nazwę klienta przed każdym zapisem', done: ['Zapisano klienta testowego', 'Usunięto klienta testowego'] },
  orderId: { id: 'verOrder', label: 'Zamówienie testowe (261/2022)', tip: 'Zamówienie testowe — panel znajduje je sam po numerze 261/2022 w kopii zamówień; możesz wpisać numer w tej formie. Serwer sprawdza numer zamówienia przed każdym zapisem', done: ['Zapisano zamówienie testowe', 'Panel znów szuka zamówienia testowego sam'] },
  couponId: { id: 'verCoupon', label: 'Kupon testowy (TEST3)', tip: 'Kupon testowy — panel znajduje go sam na liście kuponów Selly po kodzie TEST3; możesz wpisać kod. Serwer sprawdza kod kuponu przed każdym zapisem', done: ['Zapisano kupon testowy', 'Usunięto kupon testowy'] },
};
function recField(key, value, extra) {
  const r = REC[key];
  const input = el('input', { type: 'text', id: r.id, value: value || '', maxlength: '40', size: '12', 'aria-label': r.label, title: r.tip });
  const save = el('button', { type: 'button', class: 'secondary', id: r.id + 'Save', title: 'Zapisuje rekord (serwer odrzuci taki, który nie jest testowy)' }, 'Zapisz');
  save.onclick = async () => {
    save.disabled = true;
    try { await api('verify:config', { [key]: input.value.trim(), opId: opId() }); flash('', r.done[input.value.trim() ? 0 : 1]); await load(true); renderHead(); const nb = document.getElementById(r.id + 'Save'); if (nb) nb.focus(); }   // karta rysuje się od nowa — fokus wraca do „Zapisz”
    catch (e) { flash('', 'Nie zapisano: ' + ((e && e.message) || 'błąd')); }
    finally { save.disabled = false; }
  };
  return el('div', { class: 'ord-filter-row' }, el('label', { class: 'field-inline tip', for: r.id, title: r.tip }, r.label + ': '), input, save, typeof extra === 'function' ? extra(input) : extra || null);
}
function testCard(d) {
  const t = d.test || {}, c = d.counts || {};
  // „Znaleziono: opis (nr X) — Użyj”: wpisuje numer w pole i zapisuje (serwer i tak sprawdza rekord)
  const found = (id, label, idAttr, key) => input => (id ? el('span', { class: 'small muted', id: idAttr }, ' Znaleziono: ' + label + ' (nr ' + id + ') — ',
    el('button', { type: 'button', class: 'ghost', 'aria-label': 'Użyj: ' + label + ' (nr ' + id + ')', title: 'Użyj tego rekordu (serwer sprawdzi go jeszcze raz)', onclick: () => { input.value = id; document.getElementById(REC[key].id + 'Save').click(); } }, 'Użyj')) : null);
  const cand = (t.candidates || []).length === 1 && !t.clientId ? found(t.candidates[0], 'klient Test Test', 'verCand', 'clientId')
    : (t.candidates || []).length && !t.clientId ? input => el('span', { class: 'small muted', id: 'verCand' }, ' W kopii panelu ta nazwa ma nr: ', ...t.candidates.map(id => el('button', { type: 'button', class: 'ghost', 'aria-label': 'Wpisz numer klienta ' + id, title: 'Wpisz ten numer', onclick: () => { input.value = id; } }, id))) : null;
  const missing = [!t.clientId && 'klient', !t.orderId && 'zamówienie', !t.couponId && 'kupon'].filter(Boolean);
  const orderHint = t.orderId && !t.orderSet ? found(t.orderId, 'zamówienie ' + (t.order || ''), 'verOrderFound', 'orderId') : null;
  const couponHint = t.couponFound && !t.couponId ? found(t.couponFound.id, t.couponFound.label, 'verCouponFound', 'couponId') : null;
  return fold('verRecs', { class: 'card' },
    el('summary', { title: 'Rekordy, na których panel zapisuje próbnie — serwer odmawia każdego innego' }, 'Rekordy testowe — klient, zamówienie, kupon' + (missing.length ? ' — brak: ' + missing.join(', ') : '')),
    el('p', { class: 'sub' },
      statusPill('sprawdzone: ' + (c.ok || 0), 'ok', STATUS.ok[2]), ' ', statusPill('niezgodne: ' + (c.bad || 0), 'bad', STATUS.bad[2]), ' ',
      statusPill('niesprawdzone: ' + (c.todo || 0), 'neutral', STATUS.todo[2])),
    el('p', { class: 'small' }, 'Sprawdzenia automatyczne działają tylko na tych rekordach: produkt ' + (t.product || '9002') + ' (musi być ukryty), zamówienie ' + (t.order || '') + ', kupon ' + (t.coupon || '') + ', klient „Test Test”.'),
    recField('clientId', t.clientId, cand), recField('orderId', t.orderSet ? t.orderId : '', orderHint), recField('couponId', t.couponId, couponHint));
}

// ─── Samosprawdzenie codzienne (sondy odczytu z crona, lib/verifyProbes.js) ─
function autoCard(d) {
  const a = d.auto;
  if (!a) return null;
  const checks = (a.checks || []).slice().sort((x, y) => (x.ok === y.ok ? (x.title < y.title ? -1 : 1) : x.ok ? 1 : -1));
  const bad = checks.filter(x => !x.ok);
  const sw = el('input', { type: 'checkbox', id: 'verAutoOn', checked: a.on ? true : null,
    title: 'Włączone: raz na dobę panel sam odczytuje po jednym rekordzie z Selly i porównuje nazwy pól z tym, czego używa (bez zapisu). Wyłączone: tylko ręczne sondy.' });
  sw.onchange = async () => {
    sw.disabled = true;
    try { await api('verify:config', { autoDaily: sw.checked, opId: opId() }); flash('', sw.checked ? 'Samosprawdzenie codzienne włączone' : 'Samosprawdzenie codzienne wyłączone'); await load(true); renderHead(); const nb = document.getElementById('verAutoOn'); if (nb) nb.focus(); }
    catch (e) { sw.checked = !sw.checked; flash('', 'Nie zapisano: ' + ((e && e.message) || 'błąd')); }
    finally { sw.disabled = false; }
  };
  const last = a.lastMs ? 'Ostatnio: ' + when(a.lastMs) + ' — zapytań ' + a.requests + ' z ' + a.cap + (a.aborted ? ', przerwano (' + a.aborted + ')' : '') + '.' : 'Jeszcze się nie uruchomiło.';
  return fold('verAutoDaily', { class: 'card' },
    el('summary', null, el('strong', { class: 'tip', title: 'Panel sam sprawdza codziennie, czy Selly zwraca pola, których używa (zamówienia, produkty, klienci, serwer zapasowy). Tylko odczyt — nic nie zapisuje. Niezgodność pojawia się też w „Stan systemu” i w mailu z alertem.' }, 'Samosprawdzenie codzienne')),
    el('p', null, el('label', { class: 'field-inline', for: 'verAutoOn' }, sw, ' Włączone — ', el('span', { class: 'tip', id: 'verAutoText', title: 'Limit zapytań na cały przebieg; przebieg czeka, gdy panel ma w tej minucie dużo pracy z Selly (niski priorytet).' }, a.text))),
    el('p', { class: 'small muted', id: 'verAutoLast' }, last),
    bad.length ? el('div', { class: 'notice warn', id: 'verAutoBad', role: 'status' }, el('strong', null, 'Niezgodne: ' + bad.length),
      ...bad.map(x => el('div', { class: 'small' }, x.title + ': ' + (x.bad.join(', ') || 'bez szczegółów') + (x.ms ? ' (' + when(x.ms) + ')' : '')))) : null,
    checks.length ? el('details', { id: 'verAutoList' }, el('summary', { title: 'Wynik każdej sondy z datą ostatniego sprawdzenia (część sond co drugi dzień, żeby zmieścić się w limicie)' }, 'Wszystkie sondy (' + checks.length + ')'),
      el('ul', { class: 'small' }, checks.map(x => el('li', null, statusPill(x.ok ? 'sprawdzone automatycznie' : 'niezgodne', x.ok ? 'ok' : 'bad', x.ok ? 'Selly zwróciło pola, których używa panel' : 'Brak pola, inny typ albo błąd odpowiedzi: ' + x.bad.join(', ')),
        ' ', x.title, x.ms ? el('span', { class: 'muted' }, ' · ' + when(x.ms)) : null, x.note ? el('span', { class: 'muted' }, ' · ' + x.note) : null)))) : null);
}

// ─── Czasy ekranów u użytkowników (perf:summary — próbka sesji, same liczby) ──
const PERF = { days: '7', sort: 'n', dir: 'desc', data: null, box: null };
const msTxt = v => (v == null ? '' : v >= 15000 ? '> 15 s' : v < 1000 ? v + ' ms' : (v / 1000).toFixed(1).replace('.', ',') + ' s');
const pair = (a, b) => (a == null ? '' : msTxt(a) + ' / ' + msTxt(b));
const PERF_COLS = [
  { sort: 'route', label: 'Ekran', tipHeader: true, tip: 'Trasa panelu bez numerów rekordów („:id” = karta rekordu, „inne” = trasa spoza listy ekranów)' },
  { sort: 'n', label: 'Pomiary', num: true, tipHeader: true, tip: 'Ile wejść na ekran zmierzono w próbce sesji (domyślnie co piąta sesja); w nawiasie pierwsze wejścia z wczytaniem strony' },
  { sort: 'f50', label: 'Rama', num: true, tipHeader: true, tip: 'Czas do pokazania ramy ekranu (kod wczytany, ekran zamontowany): mediana / 95. percentyl. Pierwsze wejście liczy się od otwarcia strony' },
  { sort: 'c50', label: 'Treść', num: true, tipHeader: true, tip: 'Czas do pokazania treści (koniec wywołań API ekranu): mediana / 95. percentyl — to czuje użytkownik' },
  { sort: 'apiAvg', label: 'API', num: true, tipHeader: true, tip: 'Średnia liczba wywołań API przed pokazaniem treści' },
  { sort: 'a50', label: 'Czas API', num: true, tipHeader: true, tip: 'Łączny czas wywołań API przed treścią (suma, także równoległych): mediana / 95. percentyl' },
  { sort: 'mobPct', label: 'Telefon', num: true, tipHeader: true, tip: 'Odsetek pomiarów z wąskiego ekranu (telefon)' },
  { sort: 'slowNetPct', label: 'Wolne łącze', num: true, tipHeader: true, tip: 'Odsetek pomiarów na łączu 3g lub wolniejszym (wg przeglądarki; Safari tego nie podaje)' },
];
function perfTable() {
  const d = PERF.data;
  if (!d) return el('p', { class: 'small muted' }, 'Wczytuję…');
  if (!d.rows.length) return el('p', { class: 'small muted', id: 'verPerfEmpty' }, 'Brak pomiarów z tego okresu. Pomiary zbiera co piąta sesja; serwer zapisuje je co około 10 minut.');
  const col = PERF_COLS.find(c => c.sort === PERF.sort) || PERF_COLS[1];
  const rows = sortRows(d.rows, { value: col.sort, num: !!col.num, dir: PERF.dir });
  const onSort = (sort, dir) => { PERF.sort = sort; PERF.dir = dir; renderPerf(); };
  return el('div', { class: 'table-wrap' }, cards(el('table', { class: 'ver-perf', id: 'verPerfTable' },
    el('thead', null, el('tr', null, PERF_COLS.map(c => sortTh(c, PERF, onSort)))),
    el('tbody', null, rows.map(r => el('tr', null, el('td', null, r.route), el('td', { class: 'n' }, String(r.n) + (r.cold ? ' (' + r.cold + ')' : '')),
      el('td', { class: 'n' }, pair(r.f50, r.f95)), el('td', { class: 'n' }, pair(r.c50, r.c95)), el('td', { class: 'n' }, String(r.apiAvg).replace('.', ',')),
      el('td', { class: 'n' }, pair(r.a50, r.a95)), el('td', { class: 'n' }, r.mobPct + '%'), el('td', { class: 'n' }, r.slowNetPct + '%'))))), PERF_COLS.map(c => c.label)));
}
function renderPerf() { if (PERF.box) PERF.box.replaceChildren(perfTable()); }
async function loadPerf() {
  PERF.data = null; renderPerf();
  try { PERF.data = await api('perf:summary', { days: Number(PERF.days) }); renderPerf(); }
  catch (e) { if (PERF.box) PERF.box.replaceChildren(el('div', { class: 'notice error' }, 'Nie udało się wczytać czasów ekranów: ' + ((e && e.message) || 'błąd'))); }
}
function perfCard() {
  PERF.box = el('div', { id: 'verPerfBox' });
  const days = el('select', { id: 'verPerfDays', title: 'Z ilu ostatnich dni liczyć (serwer trzyma 14 dni)' },
    [['1', 'dziś'], ['7', '7 dni'], ['14', '14 dni']].map(([v, t]) => el('option', { value: v, selected: v === PERF.days ? true : null }, t)));
  days.onchange = () => { PERF.days = days.value; loadPerf(); };
  const det = fold('verPerf', { class: 'card' },
    el('summary', { title: 'Jak szybko ekrany panelu otwierają się u prawdziwych użytkowników (co piąta sesja, bez danych osobowych: trasa bez numerów, czasy, liczba wywołań API)' },
      el('strong', null, 'Czasy ekranów u użytkowników')),
    el('p', { class: 'small' }, el('label', { class: 'field-inline', for: 'verPerfDays' }, 'Okres: ', days)), PERF.box);
  det.ontoggle = () => { if (det.open && !PERF.data) loadPerf(); };   // wczytanie dopiero po rozwinięciu (bez żądania przy otwarciu ekranu)
  if (PERF.data) renderPerf();
  return det;
}

function renderHead() { if (S.head && S.data) S.head.replaceChildren(...[nextCard(S.data), learnCard(S.data), seasonCard(S.data), autoCard(S.data), testCard(S.data), perfCard()].filter(Boolean)); }

// ─── Karta wpisu ────────────────────────────────────────────────────────────
function resultTable(fields, run) {
  const head = run ? ['Pole', 'Przed', 'Wartość próbna', 'Odczyt po zapisie', 'Po przywróceniu'] : ['Pole', 'Teraz', 'Wartość próbna'];
  const tips = run ? ['Zapisywane pole', 'Wartość przed sprawdzeniem', 'Co panel zapisał', 'Co Selly zwróciło po zapisie', 'Co Selly zwraca po przywróceniu']
    : ['Zapisywane pole', 'Wartość w Selly teraz', 'Co panel zapisze na chwilę (potem przywróci)'];
  const v = x => (x === '' || x == null ? '(puste)' : String(x));
  return el('div', { class: 'table-wrap' }, cards(el('table', { class: 'ver-res' }, el('thead', null, el('tr', null, head.map((h, i) => el('th', null, el('span', { class: 'tip', title: tips[i] }, h))))),
    el('tbody', null, fields.map(f => el('tr', null, el('td', null, f.label), el('td', null, v(f.before)), el('td', null, v(f.after)),
      run ? el('td', null, v(f.got), ' ', statusPill(f.applied ? 'zapisane' : 'NIE', f.applied ? 'ok' : 'bad', f.applied ? 'Selly zapisało wartość próbną' : 'Selly nie zapisało wartości próbnej (albo zapisało inaczej)')) : null,
      run ? el('td', null, v(f.now), ' ', statusPill(f.restored ? 'przywrócone' : 'NIE', f.restored ? 'ok' : 'bad', f.restored ? 'Wartość wróciła do stanu sprzed sprawdzenia' : 'Wartość NIE wróciła — popraw ją w Selly')) : null)))), head));
}

async function showItem(root, id) {
  const my = ++S.seq;
  root.replaceChildren(el('div', { class: 'card' }, loadingBox('Wczytuję…')));
  let d;
  try { d = await load(); } catch (e) { if (my === S.seq) root.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Nie udało się wczytać: ' + ((e && e.message) || 'błąd')))); return; }
  if (my !== S.seq) return;
  const it = (d.items || []).find(x => x.id === id);
  const back = el('a', { class: 'btn-secondary', href: '#/weryfikacja', id: 'verBack' }, '← Lista');
  if (!it) { root.replaceChildren(pageToolbar({ title: 'Centrum weryfikacji', actions: [back] }), el('div', { class: 'card' }, el('div', { class: 'empty' }, 'Nie ma takiego wpisu.'))); return; }
  const out = el('div', { id: 'verOut', 'aria-live': 'polite' });
  const show = (cls, lines, extra) => out.replaceChildren(el('div', { class: 'notice ' + cls }, lines.filter(Boolean).map((t, i) => (i ? el('div', { class: 'small' }, t) : el('strong', null, t)))), extra || null);
  const where = safeHref(it.where);
  const actions = [back, where ? el('a', { class: 'btn-secondary', href: where, id: 'verWhere', title: 'Widok panelu, w którym ten zapis się wykonuje' }, 'Otwórz w panelu') : null];

  const noteIn = el('input', { type: 'text', id: 'verNote', maxlength: '200', placeholder: 'Uwaga (opcjonalnie), np. zapis OK, Selly zaokrągla do 1 cm', 'aria-label': 'Uwaga (opcjonalnie)',
    title: 'Krótki wynik — bez danych klientów (e-maili, telefonów, numerów kont). Zapisze się razem z oznaczeniem, Twoim loginem i datą.' });
  let marking = false;   // oznaczenie w drodze — drugi klik nic nie wysyła
  const mark = async status => {
    if (marking) return; marking = true;
    try {
      await api('verify:mark', { id: it.id, status, note: status === 'todo' ? '' : noteIn.value, opId: opId() });
      flash('', status === 'ok' ? 'Oznaczono jako sprawdzone' : status === 'bad' ? 'Oznaczono jako niezgodne' : 'Cofnięto oznaczenie');
      await load(true); if (S.lv) S.lv.reload(); showItem(root, id);
    } catch (e) { flash('', 'Nie udało się zapisać oznaczenia: ' + ((e && e.message) || 'błąd'), 'error'); } finally { marking = false; }
  };

  let autoBox = null;
  if (it.auto) {
    const runBtn = el('button', { type: 'button', class: 'primary', id: 'verRun', title: 'Pokaże, co i gdzie zmieni; po potwierdzeniu zapisze próbnie na rekordzie testowym, odczyta i przywróci' }, 'Sprawdź');
    runBtn.onclick = async () => {
      runBtn.disabled = true;
      let pv;
      try { pv = await api('verify:preview', { id: it.id }); }
      catch (e) { show('error', ['Podgląd: ' + ((e && e.message) || 'błąd')]); return; }
      finally { runBtn.disabled = false; }
      if (pv.canRun === false) { show('warn', ['Nie da się sprawdzić automatycznie', pv.why, 'Sprawdź ręcznie według instrukcji poniżej.']); return; }
      confirmDialog({ id: 'verRunDlg', title: 'Sprawdzić zapis w Selly?', confirmLabel: 'Zapisz próbnie i przywróć', focus: 'cancel',
        body: el('div', null, el('p', null, 'Gdzie: ' + pv.target + '. Panel zapisze wartości próbne, odczyta je z Selly i od razu przywróci poprzednie.'),
          resultTable(pv.plan || [], false), pv.warn ? el('p', { class: 'notice warn' }, pv.warn) : null),
        onConfirm: async () => {
          const r = await api('verify:run', { id: it.id, confirm: true, opId: opId() });
          show(r.ok ? 'ok' : 'error', [r.ok ? 'Zgodne: Selly zapisało wartości próbne i wróciło do poprzednich.' : 'Niezgodne — szczegóły w tabeli.',
            r.writeErr ? 'Zapis: ' + r.writeErr : '', r.restoreErr ? 'Przywrócenie: ' + r.restoreErr : '',
            r.restoreOk === false ? 'UWAGA: nie wszystko wróciło do stanu sprzed sprawdzenia — popraw w Selly według kolumny „Przed”.' : ''], resultTable(r.fields || [], true));
          await load(true); if (S.lv) S.lv.reload();
          stateLine.replaceChildren(pill(r.ok ? { ...it, status: 'ok', via: 'auto', ms: r.ms, login: r.login, note: r.note } : { ...it, status: 'bad', via: 'auto', ms: r.ms, login: r.login, note: r.note }));
        } });
    };
    autoBox = el('div', { class: 'card', id: 'verAuto' }, el('h3', null, 'Sprawdzenie automatyczne'),
      el('p', { class: 'muted small' }, 'Zapis próbny tylko na rekordzie testowym (pilnuje serwer), odczyt kontrolny i przywrócenie poprzedniej wartości. Raz na minutę.'),
      el('ol', { class: 'small ver-steps', id: 'verSteps' }, el('li', null, 'Kliknij „Sprawdź” — panel pokaże, co i gdzie zmieni (jeszcze nic nie zapisuje).'),
        el('li', null, 'Potwierdź — panel zapisze wartości próbne, odczyta je z Selly i od razu przywróci poprzednie.'), el('li', null, 'Zobacz wynik: „zgodne” albo tabela z tym, co Selly zapisało inaczej.')),
      it.fields.length ? el('p', { class: 'small' }, 'Pola: ' + it.fields.join(', ')) : null,
      it.warn ? el('p', { class: 'notice warn' }, it.warn) : null,
      el('div', { class: 'ord-actions' }, runBtn), out);
  }
  const stateLine = el('span', { id: 'verState' }, pill(it));
  root.replaceChildren(
    pageToolbar({ title: it.title, sub: it.module + ' · ryzyko ' + it.risk, actions }),
    el('div', { class: 'card' }, el('p', null, 'Stan: ', stateLine, who(it) ? el('span', { class: 'small muted' }, ' ' + who(it)) : null),
      it.note ? el('p', { class: 'small muted' }, 'Wynik: ' + it.note) : null),
    autoBox,
    el('div', { class: 'card', id: 'verManual' }, el('h3', null, it.auto ? 'Albo ręcznie' : 'Jak sprawdzić'), el('p', null, it.how), noteIn,
      // wpis ręczny: „Oznacz jako sprawdzone” jest jedyną akcją główną (ostatnia); przy wpisie automatycznym główną jest „Sprawdź”
      el('div', { class: 'ord-actions' },
        it.status !== 'todo' ? el('button', { type: 'button', class: 'ghost', id: 'verMarkTodo', title: 'Wraca do „niesprawdzone”' }, 'Cofnij oznaczenie') : null,
        el('button', { type: 'button', class: 'secondary', id: 'verMarkBad', title: 'Selly zapisuje inaczej, niż zakłada panel — do poprawki' }, 'Oznacz jako niezgodne'),
        el('button', { type: 'button', class: !it.auto && it.status !== 'ok' ? 'primary' : 'secondary', id: 'verMarkOk', title: 'Potwierdzasz, że sprawdziłeś ten zapis w Selly i działa' }, 'Oznacz jako sprawdzone'))),
    it.auto ? null : out);
  root.querySelector('#verMarkOk').onclick = () => mark('ok');
  root.querySelector('#verMarkBad').onclick = () => mark('bad');
  const t = root.querySelector('#verMarkTodo'); if (t) t.onclick = () => mark('todo');
}

export default {
  id: 'weryfikacja', title: 'Centrum weryfikacji', routes: ['', '<id>'],
  mount(host, params) {
    if (!isAdmin()) { S.root = null; host.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Ten moduł jest dostępny tylko dla administratora panelu.'))); return; }
    const id = (params && params.parts && params.parts[0]) || '';
    if (id) { S.root = null; showItem(host, decodeURIComponent(id)); return; }
    if (!S.root || !S.root.isConnected) {
      S.root = host; S.head = el('div', { id: 'verHead' }); S.box = el('div');
      S.all = fold('verAll', {}, el('summary', { class: 'card', title: 'Pełny rejestr z wyszukiwarką i filtrami' }, el('strong', null, 'Wszystkie zapisy i ich stan')), S.box);
      host.replaceChildren(S.head, S.all);
    }
    if (params && params.query && String(params.query)) { S.all.open = true; S.open.verAll = true; }
    if (!S.lv) S.lv = list();
    if (!S.lv.node.isConnected) S.box.replaceChildren(S.lv.node);
    S.lv.mount(params && params.query);
    load().then(renderHead).catch(() => {});
  },
  unmount() { S.seq++; if (S.lv) S.lv.stop(); },
};
