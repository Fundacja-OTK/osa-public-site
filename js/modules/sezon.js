// „Sezon” (#/sezon, tylko administrator): (A) lista kontrolna przed sezonem — pozycje sprawdzane same ze stanów panelu + pozycje ręczne do odhaczenia;
// (B) zamknięcie sezonu — liczby sezonu z kopii panelu (zamówienia, przychód brutto, licencje, zwroty), wydruk / CSV i migawka w archiwum panelu
// (nic nie jest kasowane). 0 zapytań do Selly. Serwer: panel/worker/src/modules/season.js (season:get, season:summary, season:mark, season:close).
import { el, pageToolbar, loadingBox, emptyState, isUnavailable, downloadCsv, flash } from '../core/ui.js?v=56c844f7';
import { api } from '../core/client.js?v=56c844f7';
import { confirmDialog } from '../core/confirm.js?v=56c844f7';
import { autoItem, MANUAL, summaryRows, grossNote, csvRows, progress, seasonLabel, seasonChoices, currentSeason, plTime, plDate, nf, zl } from './sezonLogika.js?v=56c844f7';

const MSG_UNAVAILABLE = 'Ekran Sezon wymaga serwera głównego panelu (Cloudflare) — chwilowo niedostępny.';
const MARK = { ok: '✓', warn: '!', bad: '✗', info: 'i' };
const MARK_TIP = { ok: 'Gotowe', warn: 'Do sprawdzenia', bad: 'Problem — wymaga działania', info: 'Informacja' };

const S = { root: null, seq: 0, sseq: 0, season: 0, data: null, sum: null, listBox: null, sumBox: null };
const browserExt = () => String((document.documentElement && document.documentElement.getAttribute('data-osa-ext')) || '').slice(0, 20);

function errorBox(err, again) {
  const msg = isUnavailable(err) ? MSG_UNAVAILABLE : err && (err.code === 403 || err.status === 403) ? 'Tylko administrator panelu.' : 'Nie udało się wczytać: ' + ((err && err.message) || 'błąd');
  return el('div', { class: 'empty error' }, msg, el('div', null, el('button', { type: 'button', class: 'secondary', onclick: again }, 'Spróbuj ponownie')));
}
const snapOf = () => (S.data && S.data.archive || []).find(x => x.season === S.season) || null;

// ─── (A) Lista przed sezonem ────────────────────────────────────────────────

function autoRow(a) {
  const x = autoItem(a, browserExt());
  return el('li', { class: 'sz-row sz-' + x.state, id: 'szAuto-' + x.id },
    el('span', { class: 'sz-mark', title: MARK_TIP[x.state] || '', 'aria-label': MARK_TIP[x.state] || '' }, MARK[x.state] || '·'),
    el('span', { class: 'sz-body' },
      x.href ? el('a', { href: x.href, class: 'sz-label tip', title: x.tip + ' Kliknij, by przejść do ekranu.' }, x.label) : el('span', { class: 'sz-label tip', title: x.tip }, x.label),
      el('span', { class: 'sz-text muted' }, x.text)));
}

function manualRow(m) {
  const [label, tip] = MANUAL[m.id] || [m.id, ''];
  const box = el('input', { type: 'checkbox', id: 'szMan-' + m.id, checked: m.done, title: 'Odhacz, gdy zrobione (zapis dla całego panelu)' });
  box.addEventListener('change', () => mark(m, box));
  return el('li', { class: 'sz-row sz-man' + (m.done ? ' sz-ok' : '') },
    box,
    el('span', { class: 'sz-body' },
      el('label', { for: 'szMan-' + m.id, class: 'sz-label tip', title: tip }, label),
      el('span', { class: 'sz-text muted', id: 'szManBy-' + m.id }, m.done ? 'odhaczone ' + plTime(m.ms) + (m.by ? ' — ' + m.by : '') : '')));
}

function mark(m, box) {
  const done = box.checked;
  box.disabled = true;
  api('season:mark', { season: S.season, id: m.id, done }).then(r => {
    m.done = r.done; m.ms = r.ms; m.by = r.by;
    renderList();
  }).catch(e => {
    box.checked = !done; box.disabled = false;
    flash('szFlash', 'Nie zapisano: ' + ((e && e.message) || 'błąd'), 'error');
  });
}

function renderList() {
  const d = S.data;
  if (!d) return;
  const auto = d.auto.map(a => ({ ...a, state: autoItem(a, browserExt()).state }));
  const p = progress(auto, d.manual);
  const head = document.getElementById('szProgress');
  if (head) head.textContent = nf(p.done) + ' z ' + nf(p.all) + ' gotowe';
  S.listBox.replaceChildren(
    el('h3', { class: 'sz-h tip', title: 'Panel sprawdza te pozycje sam ze swoich ustawień i stanów (bez zapytań do Selly). Kliknij nazwę, by przejść do ekranu, na którym się to ustawia.' }, 'Sprawdzane automatycznie'),
    el('ul', { class: 'sz-list', id: 'szAutoList' }, ...d.auto.map(autoRow)),
    el('h3', { class: 'sz-h tip', title: 'Tego panel nie widzi w danych — odhacz, gdy zrobione. Stan jest wspólny dla wszystkich administratorów i osobny dla każdego sezonu.' }, 'Do odhaczenia'),
    el('ul', { class: 'sz-list', id: 'szManList' }, ...d.manual.map(manualRow)));
}

function loadList() {
  const my = ++S.seq;
  S.listBox.replaceChildren(loadingBox('Sprawdzanie…', { variant: 'lines' }));
  return api('season:get', { season: S.season }).then(d => { if (my !== S.seq || !S.root) return; S.data = d; renderList(); renderSum(); })
    .catch(e => { if (my === S.seq && S.root) S.listBox.replaceChildren(errorBox(e, loadList)); });
}

// ─── (B) Zamknięcie sezonu ──────────────────────────────────────────────────

function sumTable(live, snap) {
  const L = summaryRows(live), Sn = summaryRows(snap), base = L.length ? L : Sn;
  return el('div', { class: 'table-wrap' }, el('table', { class: 'dc-table', id: 'szSumTable' },
    el('thead', null, el('tr', null,
      el('th', { title: 'Co liczymy' }, 'Pozycja'),
      live ? el('th', { class: 'n tip', title: 'Liczone teraz z kopii panelu (zmienia się po korektach zamówień)' }, 'Teraz') : null,
      snap ? el('th', { class: 'n tip', title: 'Liczby zamrożone w archiwum panelu ' + plTime(snap.ms) + (snap.by ? ' (' + snap.by + ')' : '') }, 'Migawka ' + plTime(snap.ms).slice(0, 10)) : null)),
    el('tbody', null, base.map((r, i) => el('tr', null,
      el('td', null, el('span', { class: 'tip', title: r[2] }, r[0])),
      live ? el('td', { class: 'n' }, L[i][1]) : null,
      snap ? el('td', { class: 'n', title: snap.basis && /^Przychód/.test(r[0]) ? grossNote(snap) : null }, Sn[i][1]) : null)))));
}

function archiveTable(list) {
  if (!list.length) return null;
  const head = [['Sezon', 'Sezon (rok orszaków 6 stycznia)'], ['Migawka', 'Kiedy zapisano liczby'], ['Zamówienia', 'Zamówienia bez anulowanych'], ['Przychód brutto', 'Suma wartości zamówień brutto. Po rabatach i kuponach; starsze migawki, których nie da się przeliczyć, mają opis „po staremu”.'],
    ['Licencje', 'Sztuki licencji'], ['Zwroty', 'Zamówienia w statusach „zwrot” / zwroty pieniędzy odhaczone']];
  return el('details', { class: 'dc-det', id: 'szArchive', open: list.length > 1 },
    el('summary', { title: 'Migawki liczb zapisane przy zamknięciu sezonów — do porównań rok do roku' }, 'Archiwum sezonów (' + nf(list.length) + ')'),
    el('div', { class: 'table-wrap' }, el('table', { class: 'dc-table' },
      el('thead', null, el('tr', null, head.map(([l, t], i) => el('th', { title: t, class: i >= 2 ? 'n' : '' }, l)))),
      el('tbody', null, list.map(x => el('tr', null, el('td', null, String(x.season)), el('td', null, plTime(x.ms)), el('td', { class: 'n' }, nf(x.orders)),
        el('td', { class: 'n' }, el('span', { class: x.basis ? 'tip' : null, title: grossNote(x) || null }, zl(x.gross) + ' zł' + (x.basis === 'old' ? ' (po staremu)' : ''))), el('td', { class: 'n' }, nf(x.licences)), el('td', { class: 'n' }, nf(x.returnOrders) + ' / ' + nf(x.refunds))))))));
}

function renderSum() {
  if (!S.sumBox) return;
  const snap = snapOf(), live = S.sum;
  if (!live && !snap) return;
  const range = live ? plDate(live.from) + ' – ' + plDate(live.until || live.to) + (live.until && live.until < live.to ? ' (do dziś)' : '') : '';
  const btn = el('button', { type: 'button', class: 'primary', id: 'szClose', disabled: !live || live.empty,
    title: !live || live.empty ? 'Sezon jeszcze się nie zaczął — nie ma czego zapisać' : 'Zapisz bieżące liczby sezonu w archiwum panelu (nic nie jest kasowane; raport na żywo dalej działa)', onclick: closeSeason },
  snap ? 'Zastąp migawkę…' : 'Zapisz migawkę sezonu');
  S.sumBox.replaceChildren(
    el('p', { class: 'muted', id: 'szSumRange' }, (range ? 'Okres sprzedaży ' + range + '. ' : '') + 'Liczby z kopii panelu, jak raporty sprzedaży (bez anulowanych). Po 6 stycznia zapisz migawkę — liczby zostaną zamrożone do porównań za rok.'),
    live && live.empty ? emptyState({ text: 'Ten sezon jeszcze się nie zaczął.', hint: 'Sprzedaż sezonu liczy się od 1 września ' + (S.season - 1) + '.' }) : sumTable(live, snap),
    el('div', { class: 'ord-actions' }, btn),
    archiveTable((S.data && S.data.archive) || []));
}

function loadSum() {
  const my = ++S.sseq;
  S.sumBox.replaceChildren(loadingBox('Liczenie…', { variant: 'lines' }));
  return api('season:summary', { season: S.season }).then(d => { if (my !== S.sseq || !S.root) return; S.sum = d; renderSum(); })
    .catch(e => { if (my === S.sseq && S.root) S.sumBox.replaceChildren(errorBox(e, loadSum)); });
}

async function closeSeason() {
  const snap = snapOf();
  // pierwsza migawka niczego nie zastępuje — bez pytania
  const ok = !snap || await confirmDialog({ id: 'szConfirm', title: 'Zastąpić migawkę sezonu ' + S.season + '?',
    body: 'Migawka z ' + plTime((snap || {}).ms) + ' zostanie zastąpiona bieżącymi liczbami. ' + 'Zapisuję tylko liczby (zamówienia, przychód, licencje, zwroty) w archiwum panelu. Żadne zamówienia ani inne dane nie są kasowane.',
    confirmLabel: 'Zastąp' });
  if (!ok) return;
  try {
    await api('season:close', { season: S.season, ...(snap ? { replace: true } : {}) });
    flash('szFlash', 'Zapisano migawkę sezonu ' + S.season, 'ok');
    loadList();
  } catch (e) { flash('szFlash', 'Nie zapisano: ' + ((e && e.message) || 'błąd'), 'error'); }
}

/** Wydruk w tej samej karcie (style wydruku Zamknięcia dnia: css/pulpit.css → body.dc-printing #dcPrint). */
function printSummary() {
  const rows = csvRows(S.sum, snapOf());
  if (!rows.length) return;
  const host = el('div', { id: 'dcPrint' }, el('h2', null, seasonLabel(S.season)),
    el('table', null, el('tbody', null, rows.slice(1).map(r => el('tr', null, r.map(v => el('td', null, String(v))))))));
  document.body.append(host);
  document.body.classList.add('dc-printing');
  const done = () => { document.body.classList.remove('dc-printing'); host.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  try { window.print(); } finally { setTimeout(() => { if (document.body.classList.contains('dc-printing') && !matchMedia('print').matches) done(); }, 1000); }
}

function build(query) {
  const today = new Date(Date.now() + 3600e3).toISOString().slice(0, 10);
  const choices = seasonChoices(today), q = Number(query && query.get ? query.get('s') : '');
  S.season = choices.includes(q) ? q : currentSeason(today);
  S.listBox = el('div', { id: 'szList' });
  S.sumBox = el('div', { id: 'szSum' });
  const sel = el('select', { id: 'szSeason', 'aria-label': 'Sezon', title: 'Sezon = orszaki 6 stycznia tego roku; sprzedaż od 1 września roku wcześniej do 31 sierpnia' },
    ...choices.map(s => el('option', { value: String(s), selected: s === S.season }, seasonLabel(s))));
  sel.addEventListener('change', () => { S.season = Number(sel.value); S.sum = null; loadList(); loadSum(); });
  const actions = [
    sel,
    el('button', { type: 'button', class: 'secondary', id: 'szRefresh', title: 'Sprawdź wszystko jeszcze raz (stany panelu i kopia zamówień — bez zapytań do Selly)', onclick: () => { loadList(); loadSum(); } }, '↻ Odśwież'),
    el('button', { type: 'button', class: 'secondary', id: 'szCsv', title: 'Pobierz liczby sezonu jako CSV (same liczby, bez danych klientów)', onclick: () => { const r = csvRows(S.sum, snapOf()); if (r.length) downloadCsv(r, 'sezon-' + S.season); } }, 'CSV'),
    el('button', { type: 'button', class: 'secondary', id: 'szPrint', title: 'Wydrukuj podsumowanie sezonu (same liczby)', onclick: printSummary }, 'Drukuj'),
  ];
  S.root.replaceChildren(
    pageToolbar({ title: 'Sezon', sub: 'Przygotowanie przed sezonem i podsumowanie po nim — z danych panelu, bez zapytań do Selly.', actions }),
    el('section', { class: 'card dc-sec', id: 'szListCard', 'aria-label': 'Lista przed sezonem' },
      el('div', { class: 'pl-head' }, el('h2', { class: 'tip', title: 'Co sprawdzić przed startem sezonu: część panel sprawdza sam, resztę odhaczasz ręcznie.' }, 'Przed sezonem'),
        el('span', { class: 'muted', id: 'szProgress' })),
      S.listBox),
    el('section', { class: 'card dc-sec', id: 'szSumCard', 'aria-label': 'Zamknięcie sezonu' },
      el('div', { class: 'pl-head' }, el('h2', { class: 'tip', title: 'Liczby sezonu do druku / CSV i migawka w archiwum panelu (po 6 stycznia). Nic nie jest kasowane.' }, 'Zamknięcie sezonu')),
      S.sumBox));
  loadList();
  loadSum();
}

export default {
  id: 'sezon',
  title: 'Sezon',
  routes: [''],
  mount(host, params) { S.root = host; S.data = null; S.sum = null; build(params && params.query); },
  unmount() { S.seq++; S.sseq++; S.root = null; },
};
