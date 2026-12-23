// Import wpłat → „Do zwrotu klientowi” (#/wplaty/zwroty) i sekcja „Zwroty na wyciągu” w Imporcie wpłat. Wczytywany dopiero na tej trasie
// albo gdy wczytany wyciąg ma obciążenia (import() w wplaty.js).
// Decyzja właściciela: zwrot jest tylko ODHACZANY w panelu (Worker: payments:refundMark / refundUndo, tabela pay_refunds) — pole „zapłacono”
// w Selly się nie zmienia. Kolejka (payments:refundQueue): nadpłaty i zamówienia anulowane z „zapłacono” > 0, minus zwroty już odhaczone.
// Do serwera idą tylko numery zamówień, kwoty (gr), data obciążenia i skrót pozycji wyciągu (SHA-256, bez treści) — wyciąg zostaje w przeglądarce.
// Zwroty towaru i korekty faktur nie są jeszcze w tej liście (v1) — tylko link do „Zwroty i reklamacje”.
import { el, money, plural, pageToolbar, flash, isUnavailable } from '../core/ui.js?v=52f6e084';
import { confirmDialog } from '../core/confirm.js?v=52f6e084';
import { listView } from '../core/listView.js?v=52f6e084';
import { api, ctx } from '../core/client.js?v=52f6e084';
import { matchRefunds } from './wplatyMatch.js?v=52f6e084';
import { lineHashes } from './wplatyLedger.js?v=52f6e084';

const zlGr = g => money((Number(g) || 0) / 100) + ' zł';
const SELLY_FALLBACK = 'https://takimarket.pl/adm/';
const sellyOrder = id => ((ctx.boot && ctx.boot.adminUrl) || SELLY_FALLBACK) + '?a=zamowienia.view&id=' + encodeURIComponent(id);
const DAYS = 730, BATCH = 50;
const REASON = {
  over: { label: 'nadpłata', tone: 'warn', tip: 'Klient zapłacił więcej, niż wynosi kwota do zapłaty (wartość z dostawą + dopłata za płatność − rabat). Do zwrotu = nadpłata.' },
  cancelled: { label: 'anulowane', tone: 'neutral', tip: 'Zamówienie ma status anulowany (lub odrzucony), a w Selly jest „zapłacono” > 0. Do zwrotu = cała kwota zapłacona.' },
};
const opId = () => 'rf-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const who = r => [r.firstName, r.lastName].filter(Boolean).join(' ') || r.company || [r.shipFirstName, r.shipLastName].filter(Boolean).join(' ') || '—';
const reasonPill = r => { const x = REASON[r.reason] || { label: r.reason, tone: 'neutral', tip: '' }; return el('span', { class: 'ord-st ' + x.tone + ' tip', title: x.tip }, x.label); };

/** Pominięte pozycje: „seen” — obciążenie odhaczone wcześniej; „over” — w międzyczasie ktoś odhaczył zwrot i kwota przekroczyłaby pozostałą. */
function skippedText(list) {
  const seen = list.filter(x => x.reason !== 'over').length, over = list.length - seen;
  return (seen ? ', pominięto ' + seen + ' (to obciążenie już odhaczono wcześniej)' : '')
    + (over ? ', pominięto ' + over + ' (kwota przekroczyłaby pozostałą do zwrotu — ktoś odhaczył zwrot w międzyczasie; odśwież listę)' : '');
}
/** Zapis porcjami (≤ 50) z osobnym opId na porcję; zwraca { done, skipped, failed }. */
async function chunks(action, list, key, build) {
  const done = [], skipped = [], failed = [];
  for (let i = 0; i < list.length; i += BATCH) {
    const part = list.slice(i, i + BATCH);
    try { const r = await api(action, { [key]: part.map(build), opId: opId() }); done.push(...(r.done || [])); skipped.push(...(r.skipped || [])); }
    catch (e) { failed.push({ n: part.length, error: e.message }); }
  }
  return { done, skipped, failed };
}
const failText = f => f.map(x => x.error).filter(Boolean).slice(0, 2).join('; ');

// ─── Ekran „Do zwrotu klientowi” ────────────────────────────────────────
const Q = { lv: null, cache: null, last: null, busy: false };

function confirmMark(rows) {
  const items = rows.filter(r => r.leftGr > 0);
  if (!items.length || Q.busy) return;
  const sum = items.reduce((a, r) => a + r.leftGr, 0), n = items.length;
  confirmDialog({ id: 'rfConfirm', title: 'Odhaczyć zwrot w ' + n + ' ' + plural(n, 'zamówieniu', 'zamówieniach', 'zamówieniach') + '?', confirmLabel: 'Oznacz jako zwrócone', focus: 'cancel',
    body: el('div', null, el('p', null, 'Suma zwrotów: ', el('b', null, zlGr(sum)), '.'),
      el('p', { id: 'rfConfirmNote' }, 'Zwrot zostanie odhaczony tylko w panelu — kwota „zapłacono” w Selly się nie zmienia. Możesz to cofnąć.'),
      el('p', { class: 'muted' }, 'Najpierw przelej pieniądze klientowi w banku; tu tylko zaznaczasz, że to zrobione.')) })
    .then(async yes => {
      if (!yes) return;
      Q.busy = true;
      const r = await chunks('payments:refundMark', items, 'items', x => ({ orderId: x.id, gr: x.leftGr }));
      Q.busy = false; Q.last = r; Q.cache = null;
      if (r.done.length) flash(null, 'Odhaczono ' + r.done.length + ' ' + plural(r.done.length, 'zwrot', 'zwroty', 'zwrotów') + '.');
      if (r.failed.length) flash(null, 'Nie udało się odhaczyć części zwrotów: ' + failText(r.failed), 'error');
      Q.lv.clearSelection(); Q.lv.reload();
    });
}
function confirmUndo(ids, label) {
  if (!ids.length || Q.busy) return;
  confirmDialog({ id: 'rfUndoDlg', title: 'Cofnąć odhaczenie ' + label + '?', confirmLabel: 'Cofnij', danger: true, focus: 'cancel',
    body: el('p', null, 'Zamówienie wróci na listę „do zwrotu”. W Selly nic się nie zmienia.') })
    .then(async yes => {
      if (!yes) return;
      Q.busy = true;
      const r = await chunks('payments:refundUndo', ids, 'ids', x => x);
      Q.busy = false; Q.last = null; Q.cache = null;
      flash(null, r.failed.length ? 'Nie udało się cofnąć: ' + failText(r.failed) : 'Cofnięto ' + r.done.length + ' ' + plural(r.done.length, 'zwrot', 'zwroty', 'zwrotów') + '.', r.failed.length ? 'error' : undefined);
      Q.lv.reload();
    });
}
function lastNotice() {
  const r = Q.last; if (!r || !r.done.length) return null;
  return el('p', { class: 'notice ok', id: 'rfLast', role: 'status' }, 'Odhaczono ' + r.done.length + ' ' + plural(r.done.length, 'zwrot', 'zwroty', 'zwrotów') + ' (' + zlGr(r.done.reduce((a, d) => a + d.gr, 0)) + '). ',
    el('button', { type: 'button', class: 'ghost', write: 'wplaty', id: 'rfLastUndo', title: 'Cofa odhaczenie zwrotów z ostatniej operacji (tylko znacznik w panelu)', onclick: () => confirmUndo(r.done.map(d => d.refundId), 'ostatnich zwrotów') }, 'Cofnij'));
}

function buildQueue() {
  return listView({
    id: 'rf', route: '/wplaty/zwroty', title: 'Do zwrotu klientowi', noun: ['zamówienie', 'zamówienia', 'zamówień'], storeKey: 'rf', keys: false,
    intro: ['Nadpłaty i zamówienia anulowane z wpłatą — komu trzeba oddać pieniądze. Zwrot przelewasz w banku, a tu go odhaczasz (kwota „zapłacono” w Selly zostaje bez zmian). Zwroty z wyciągu odhaczysz też w Imporcie wpłat.'],
    columns: [
      { key: 'number', label: 'Zamówienie', tip: 'Numer zamówienia — otwiera kartę w panelu', sort: true, value: r => r.number || r.id,
        cell: r => el('a', { href: '#/zamowienia/' + encodeURIComponent(r.id), class: 'cell-name', title: 'Otwórz zamówienie w panelu OSA' }, r.number || r.id) },
      { key: 'client', label: 'Klient', tip: 'Imię i nazwisko (lub firma) z danych do faktury', sort: true, value: who, cell: who },
      { key: 'reason', label: 'Powód', tip: 'Dlaczego trzeba oddać pieniądze: nadpłata albo zamówienie anulowane z wpłatą (najedź na powód)', sort: true, value: r => r.reason, cell: reasonPill },
      { key: 'left', label: 'Do zwrotu', tip: 'Ile jeszcze trzeba oddać: kwota do zwrotu minus zwroty już odhaczone w panelu', sort: true, num: true, value: r => r.leftGr,
        cell: r => el('td', { class: 'n', title: 'Do zwrotu łącznie ' + zlGr(r.refundGr) + (r.refundedGr ? ', odhaczono ' + zlGr(r.refundedGr) : '') }, zlGr(r.leftGr)) },
      { key: 'done', label: 'Zwrócono', tip: 'Zwroty odhaczone w panelu (suma). „Cofnij” zdejmuje odhaczenie — w Selly nic się nie zmienia', sort: true, num: true, value: r => r.refundedGr,
        cell: r => el('td', { class: 'n' }, r.refundedGr ? zlGr(r.refundedGr) : '—', r.refunds && r.refunds.length ? [' ', el('button', { type: 'button', class: 'ghost rf-undo', write: 'wplaty', title: 'Cofnij odhaczenie zwrotu w tym zamówieniu', onclick: () => confirmUndo(r.refunds.map(x => x.refundId), 'zwrotu w ' + (r.number || r.id)) }, 'Cofnij')] : null) },
      { key: 'since', label: 'Od kiedy', tip: 'Data ostatniej zmiany zamówienia w Selly (np. anulowania lub wpłaty) — przybliża, od kiedy czeka zwrot', sort: true, value: r => r.modified || r.date || '', cell: r => String(r.modified || r.date || '').slice(0, 10) || '—' },
      { key: 'selly', label: 'Selly', tip: 'Otwórz zamówienie w panelu Selly (nowa karta)', cell: r => el('a', { class: 'btn-quiet', href: sellyOrder(r.id), target: '_blank', rel: 'noopener', title: 'Otwórz to zamówienie w panelu Selly (nowa karta)' }, '↗ Selly') },
    ],
    defaultSort: { key: 'since', dir: 'desc' }, search: { placeholder: 'Szukaj numeru zamówienia lub klienta' },
    local: { searchFields: r => [r.number, r.id, who(r)], match: (r, st) => (st.filters.stan === 'all' ? true : st.filters.stan === 'done' ? r.leftGr <= 0 : r.leftGr > 0) },
    filters: [{ key: 'stan', label: 'Stan', tip: 'Domyślnie tylko zamówienia, w których zostało coś do zwrotu', options: [['done', 'zwrócone (odhaczone)'], ['all', 'wszystkie']], all: 'do zwrotu' }],
    load: async () => {
      if (Q.cache) return Q.cache;
      const d = await api('payments:refundQueue', { days: DAYS });
      Q.cache = { ...d, rows: (d && d.rows) || [] };
      return Q.cache;
    },
    above: d => [lastNotice(), d && d.truncated ? el('p', { class: 'notice warn', id: 'rfTrunc' }, 'Pokazano najnowsze ' + d.rows.length + ' zamówień (limit).') : null,
      el('p', { class: 'muted', id: 'rfOther', title: 'Zwroty towaru i korekty faktur in minus nie są jeszcze liczone w tej liście' }, 'Zwroty towaru i korekty: ',
        el('a', { href: '#/zwroty', title: 'Zwroty i reklamacje z Selly' }, 'Zwroty i reklamacje'), ' · ', el('a', { href: '#/zamowienia/faktury', title: 'Lista faktur (korekty)' }, 'Faktury'), '.')].filter(Boolean),
    select: {
      noun: ['zamówienie', 'zamówienia', 'zamówień'], label: r => 'zamówienie ' + (r.number || r.id),
      disabled: r => (r.leftGr > 0 ? '' : 'Zwrot w tym zamówieniu jest już odhaczony w całości'),
      actions: rows => [el('button', { type: 'button', class: 'primary', write: 'wplaty', id: 'rfMark', disabled: Q.busy || !rows.some(r => r.leftGr > 0),
        title: 'Pokaże podsumowanie do potwierdzenia — odhacza zwrot tylko w panelu, „zapłacono” w Selly bez zmian', onclick: () => confirmMark(rows) }, 'Oznacz jako zwrócone (' + rows.filter(r => r.leftGr > 0).length + ')')],
    },
    empty: 'Nie ma nic do zwrotu.', emptyHint: 'Nadpłaty i anulowane zamówienia z wpłatą z ostatnich 2 lat pojawią się tutaj.', emptyFiltered: 'Brak zamówień pasujących do wyszukiwania i filtrów.',
    errorBox: (e, retry) => (isUnavailable(e) ? el('div', { class: 'empty error' }, 'Lista zwrotów wymaga backendu Cloudflare — chwilowo niedostępny. ', el('button', { type: 'button', class: 'secondary', onclick: retry }, 'Spróbuj ponownie')) : null),
    loadingText: 'Wczytuję zamówienia do zwrotu…',
  });
}

export function mountRefunds(root, query) {
  if (!Q.lv) Q.lv = buildQueue();
  if (root.contains(Q.lv.node)) { Q.lv.mount(query); return; }
  Q.cache = null; Q.last = null;
  root.replaceChildren(pageToolbar({ title: 'Do zwrotu klientowi', sub: 'Nadpłaty i anulowane zamówienia z wpłatą. Odhaczenie zwrotu zmienia tylko znacznik w panelu — „zapłacono” w Selly zostaje.',
    actions: [el('a', { class: 'btn-secondary', id: 'rfBack', href: '#/wplaty', title: 'Wróć do importu wyciągu' }, '← Import wpłat')] }), Q.lv.node);
  Q.lv.mount(query);
}
export function unmountRefunds() { Q.cache = null; if (Q.lv) Q.lv.stop(); }

// ─── Import wpłat: „Zwroty na wyciągu” ─────────────────────────────────
// Obciążenia z wyciągu dopasowane do kolejki tą samą punktacją co wpłaty. Domyślnie zaznaczone tylko „pewne”. Lista bez stron i filtrów
// (kilka pozycji w sekcji ekranu Importu — listView zajmuje już adres tej trasy).
const W = { seq: 0, rows: [], result: null, busy: false, box: null };
const LEVEL = { sure: ['pewne', 'ok', 'Kwota zgadza się z kwotą do zwrotu, a w tytule jest numer zamówienia albo odbiorca to klient z zamówienia. Zaznaczone domyślnie.'],
  probable: ['prawdopodobne', 'warn', 'Coś się zgadza, ale nie wszystko (np. sama kwota — może to być opłata bankowa). Sprawdź i zaznacz sam.'] };

/** Sekcja w Imporcie wpłat; box = kontener #wpRefunds. Gdy wyciąg nie ma obciążeń pasujących do kolejki — nic nie pokazuje. */
export async function paintImportRefunds(box, parsed, rules) {
  const my = ++W.seq; W.box = box; W.rows = []; W.result = null;
  if (!box) return;
  box.replaceChildren();
  const debits = parsed && !parsed.needsMapping ? parsed.debits || [] : [];
  if (!debits.length) return;
  let queue;
  try { const d = await api('payments:refundQueue', { days: DAYS }); queue = (d && d.rows) || []; } catch (e) { return; }   // bez kolejki import wpłat działa jak dotąd
  if (my !== W.seq || !queue.length) return;
  let hs = [];
  try { hs = await lineHashes(debits); } catch (e) { hs = []; }
  if (my !== W.seq) return;
  const res = matchRefunds(debits, queue, rules).filter(r => r.level !== 'none' && r.best);
  W.rows = res.map((r, i) => ({ i, tx: r.tx, h: hs[debits.indexOf(r.tx)] || null, level: r.level, cands: r.candidates, notes: r.notes, sel: r.best.order.id, on: r.level === 'sure', status: '' }));
  render();
}

const orderOfRow = r => (r.cands.find(c => c.order.id === r.sel) || {}).order || null;
const rowGr = r => { const o = orderOfRow(r); return o ? Math.min(Math.round(r.tx.amount * 100), Number(o.leftGr) || 0) : 0; };
function render() {
  const box = W.box; if (!box || !W.rows.length) { if (box) box.replaceChildren(); return; }
  const open = box.firstChild && box.firstChild.open;
  const checked = W.rows.filter(r => r.on && r.sel && r.status !== 'ok');
  const sure = W.rows.filter(r => r.level === 'sure').length;
  const th = (t, tip) => el('th', { title: tip || t }, tip ? el('span', { class: 'tip' }, t) : t);
  const tr = r => {
    const lev = LEVEL[r.level] || LEVEL.probable, c = r.cands.find(x => x.order.id === r.sel);
    const why = c ? c.reasons.map(x => x.t + (x.pts ? ' (+' + x.pts + ')' : '')).join('\n') : '';
    return el('tr', { 'data-level': r.level, class: r.status === 'ok' ? 'wp-done' : null },
      el('td', { class: 'c' }, el('input', { type: 'checkbox', 'aria-label': 'Odhacz zwrot z tego obciążenia', checked: r.on && r.status !== 'ok', disabled: r.status === 'ok' || !r.sel || W.busy,
        title: r.status === 'ok' ? 'Zwrot już odhaczony' : !r.sel ? 'Najpierw wskaż zamówienie' : 'Zaznacz, aby odhaczyć zwrot', onchange: ev => { r.on = ev.target.checked; render(); } })),
      el('td', null, r.tx.date), el('td', { class: 'n' }, zlGr(Math.round(r.tx.amount * 100))),
      el('td', { title: r.tx.account || null }, r.tx.party || '—'), el('td', { class: 'wp-title', title: r.tx.title }, r.tx.title || '—'),
      el('td', null, el('select', { class: 'wp-sel', 'aria-label': 'Zamówienie dla zwrotu', disabled: r.status === 'ok', title: 'Zamówienie z listy „do zwrotu”, któremu zwrócono pieniądze',
        onchange: ev => { r.sel = ev.target.value; r.on = !!r.sel; if (r.level === 'sure' && r.cands[0] && r.cands[0].order.id !== r.sel) r.level = 'probable'; render(); } },
        el('option', { value: '' }, '— nie oznaczaj —'), ...r.cands.map(x => el('option', { value: x.order.id, selected: x.order.id === r.sel }, x.order.number + ' · ' + who(x.order) + ' · do zwrotu ' + zlGr(x.order.leftGr) + ' (' + x.score + ')'))),
        r.notes.length ? el('div', { class: 'wp-note' }, ...r.notes.map(n => el('div', null, n))) : null),
      el('td', { class: 'n' }, r.status === 'ok' ? el('span', { class: 'ord-st ok', title: 'Zwrot odhaczony w panelu' }, 'odhaczone')
        : el('span', { class: 'ord-st ' + lev[1] + ' tip', title: lev[0] + ': ' + lev[2] + (why ? '\n\nPowody:\n' + why : '') }, c ? String(c.score) : '—')));
  };
  const res = W.result;
  const details = el('details', { class: 'card bm-card bm-opts', id: 'wpRefundsBox', open: open || null },
    el('summary', { title: 'Obciążenia z wyciągu, które pasują do zamówień z listy „Do zwrotu klientowi” (nadpłaty i anulowane z wpłatą). Odhaczenie nie zmienia „zapłacono” w Selly.' },
      el('b', null, 'Zwroty na wyciągu (' + W.rows.length + ')'), sure ? ' · pewne: ' + sure : ''),
    el('p', { class: 'muted wp-hint' }, 'Wypłaty z rachunku dopasowane do zamówień, w których trzeba oddać pieniądze. Zaznaczone są tylko pewne. ',
      el('a', { href: '#/wplaty/zwroty', id: 'wpRefundsLink', title: 'Pełna lista zamówień do zwrotu' }, 'Cała lista „Do zwrotu klientowi”'), '.'),
    el('div', { class: 'table-wrap bm-wrap' }, el('table', { id: 'wpRefundsTable' },
      el('thead', null, el('tr', null, th('✓', 'Zaznacz obciążenia, które są zwrotem dla wskazanego zamówienia'), th('Data', 'Data księgowania obciążenia w banku'), th('Kwota', 'Kwota obciążenia (wypłaty) z wyciągu'),
        th('Odbiorca', 'Odbiorca przelewu wg wyciągu'), th('Tytuł', 'Tytuł przelewu'), th('Zamówienie', 'Zamówienie z listy „do zwrotu” — możesz wybrać inne z pasujących'), th('Wynik', 'Punktacja dopasowania 0–100 (najedź, aby zobaczyć powody)'))),
      el('tbody', null, ...W.rows.map(tr)))),
    el('div', { class: 'bm-row' },
      el('button', { type: 'button', class: 'primary', write: 'wplaty', id: 'wpRefundsMark', disabled: !checked.length || W.busy, title: 'Pokaże podsumowanie do potwierdzenia — odhacza zwrot tylko w panelu', onclick: () => confirmImport(checked) }, 'Oznacz zwrot (' + checked.length + ')'),
      res && res.done.length && !res.undone ? el('button', { type: 'button', class: 'secondary danger', write: 'wplaty', id: 'wpRefundsUndo', title: 'Cofa odhaczenie zwrotów z tej operacji (tylko znacznik w panelu)', onclick: undoImport }, 'Cofnij') : null),
    res ? el('p', { class: res.failed.length ? 'bm-warn' : 'muted', id: 'wpRefundsResult', role: 'status' }, res.undone ? 'Cofnięto ' + res.undone + '.'
      : 'Odhaczono ' + res.done.length + skippedText(res.skipped) + (res.failed.length ? ', błąd: ' + failText(res.failed) : '') + '.') : null);
  box.replaceChildren(details);
}

function confirmImport(rows) {
  if (!rows.length || W.busy) return;
  const dup = rows.filter((r, i) => rows.findIndex(x => x.sel === r.sel) !== i);
  if (dup.length) { flash(null, 'To samo zamówienie wybrano dla kilku obciążeń: ' + dup.map(r => (orderOfRow(r) || {}).number).slice(0, 3).join(', ') + '. Zostaw jedno.'); return; }
  const n = rows.length, sum = rows.reduce((a, r) => a + rowGr(r), 0);
  confirmDialog({ id: 'wpRefundsConfirm', title: 'Oznaczyć zwrot w ' + n + ' ' + plural(n, 'zamówieniu', 'zamówieniach', 'zamówieniach') + '?', confirmLabel: 'Oznacz zwrot', focus: 'cancel',
    body: el('div', null, el('p', null, 'Suma zwrotów: ', el('b', null, zlGr(sum)), '.'),
      el('p', { id: 'wpRefundsNote' }, 'W ' + n + ' ' + plural(n, 'zamówieniu', 'zamówieniach', 'zamówieniach') + ' zwrot zostanie odhaczony w panelu. Kwota „zapłacono” w Selly się nie zmienia. Możesz to cofnąć.'),
      el('p', { class: 'muted' }, 'Do serwera trafią tylko numery zamówień, kwoty, data i skrót pozycji wyciągu (bez treści).')) })
    .then(async yes => {
      if (!yes) return;
      W.busy = true; render();
      const byOrder = new Map(rows.map(r => [r.sel, r]));
      const r = await chunks('payments:refundMark', rows, 'items', x => {
        const o = { orderId: x.sel, gr: rowGr(x) };
        if (x.h) o.h = x.h;
        if (/^\d{4}-\d{2}-\d{2}$/.test(x.tx.date || '')) o.txDate = x.tx.date;
        return o;
      });
      W.busy = false;
      for (const d of r.done) { const row = byOrder.get(d.orderId); if (row) { row.status = 'ok'; row.on = false; row.refundId = d.refundId; } }
      W.result = r;
      render();
      if (r.done.length) flash(null, 'Odhaczono ' + r.done.length + ' ' + plural(r.done.length, 'zwrot', 'zwroty', 'zwrotów') + '.');
    });
}
function undoImport() {
  const res = W.result; if (!res || W.busy) return;
  const ids = res.done.map(d => d.refundId);
  confirmDialog({ id: 'wpRefundsUndoDlg', title: 'Cofnąć odhaczenie ' + ids.length + ' ' + plural(ids.length, 'zwrotu', 'zwrotów', 'zwrotów') + '?', confirmLabel: 'Cofnij', danger: true, focus: 'cancel',
    body: el('p', null, 'Zamówienia wrócą na listę „do zwrotu”. W Selly nic się nie zmienia.') })
    .then(async yes => {
      if (!yes) return;
      W.busy = true; render();
      const u = await chunks('payments:refundUndo', ids, 'ids', x => x);
      W.busy = false;
      const back = new Set(u.done.map(d => d.refundId));
      for (const row of W.rows) if (row.refundId && back.has(row.refundId)) { row.status = ''; row.refundId = null; }
      res.undone = u.done.length;
      render();
      flash(null, 'Cofnięto ' + u.done.length + ' z ' + ids.length + '.');
    });
}
