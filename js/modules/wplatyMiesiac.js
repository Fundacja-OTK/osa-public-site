// Import wpłat → „Uzgodnienie miesiąca” (#/wplaty/miesiac?m=rrrr-mm). Tylko odczyt: akcja payments:monthClose (Worker, kopia D1) zwraca
// trzy sumy (A wpływy z importu, B zamówienia z miesiąca, C faktury z miesiąca), różnice per zamówienie (ID, numer, kwota, powód) i pokrycie danych.
// Bez nazwisk i rachunków — tylko numery zamówień / faktur i kwoty. Logika powodów: panel/worker/src/lib/monthClose.js.
import { el, money, plural, pageToolbar, downloadCsv, isUnavailable } from '../core/ui.js?v=4924194c';
import { listView } from '../core/listView.js?v=4924194c';
import { api } from '../core/client.js?v=4924194c';
import { tile, MONTHS_LONG } from './raportyKit.js?v=4924194c';

const zlGr = g => money((Number(g) || 0) / 100) + ' zł';
const pad = n => String(n).padStart(2, '0');
/** Poprzedni miesiąc (domyślny wybór — bieżący jest jeszcze niepełny). */
export function prevMonth(d = new Date()) { const y = d.getFullYear(), m = d.getMonth(); return m === 0 ? (y - 1) + '-12' : y + '-' + pad(m); }
const validMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
const monthLabel = m => MONTHS_LONG[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(0, 4);
/** Ostatnie 24 miesiące (z bieżącym) do listy wyboru. */
function monthOptions() {
  const d = new Date(), out = [];
  for (let i = 0; i < 24; i++) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push(x.getFullYear() + '-' + pad(x.getMonth() + 1)); }
  return out;
}
/** Kolejne dni → zakresy „12–13.12, 15.12”. */
export function dayRanges(days) {
  const out = [];
  let a = null, b = null;
  const fmt = (x, y) => (x === y ? Number(x.slice(8)) + '.' + x.slice(5, 7) : Number(x.slice(8)) + '–' + Number(y.slice(8)) + '.' + x.slice(5, 7));
  for (const d of days || []) {
    if (b && Number(d.slice(8)) === Number(b.slice(8)) + 1) { b = d; continue; }
    if (a) out.push(fmt(a, b));
    a = b = d;
  }
  if (a) out.push(fmt(a, b));
  return out.join(', ');
}

export const REASON_TIPS = {
  no_invoice: 'Zamówienie z dokumentem „faktura” jest opłacone (wpłata z importu albo „zapłacono” > 0), a w Selly nie ma do niego żadnej faktury — sprawdzone przy bieżącej wersji zamówienia. Kwota = zapłacono.',
  invoice_unpaid: 'Faktura wystawiona w tym miesiącu, a zamówienie ma „zapłacono” = 0. Przy pobraniu to normalne do czasu odbioru przesyłki. Kwota = wartość faktur (na minus).',
  invoice_mismatch: 'Suma faktur zamówienia (bez anulowanych) różni się od „zapłacono” o więcej niż 1 gr. Kwota = zapłacono − faktury. Korekty faktur mogą dawać tu pozorne różnice.',
  over: 'Zapłacono więcej, niż wynosi kwota do zapłaty (wartość z dostawą + dopłata za płatność − rabat). Kwota = nadpłata.',
  outside_import: 'Zamówienie z tego miesiąca ma „zapłacono” > 0, ale import wpłat zaksięgował mniej albo nic: opłacone ręcznie, przez bramkę płatności lub przy odbiorze. Informacyjnie — nie liczy się do „Do wyjaśnienia”.',
};

const S = { cache: null, lv: null, seq: 0 };

function tiles(d) {
  const A = d.A, B = d.B, C = d.C;
  return el('div', { class: 'rp-tiles wpm-tiles', id: 'wpmTiles' },
    tile('a', 'Wpływy z importu', 'Suma wpłat zaksięgowanych importem wyciągu (dziennik importów) z datą operacji w tym miesiącu, minus zwroty; bez cofniętych. Wpłaty spoza importu (bramka, pobranie, ręcznie) się tu nie liczą. Oś czasu: data operacji w banku.',
      zlGr(A.netGr), [el('div', { class: 'muted' }, A.n + ' ' + plural(A.n, 'wpis', 'wpisy', 'wpisów') + (A.outGr ? ' · zwroty ' + zlGr(A.outGr) : ''))]),
    tile('b', 'Zamówienia z miesiąca — zapłacono', 'Zamówienia złożone w tym miesiącu (bez anulowanych): ile zapłacono i ile było do zapłaty — stan na dziś. Selly nie podaje daty wpłaty, więc zamówienie z tego miesiąca opłacone w następnym liczy się tu do tego miesiąca, a w „Wpływach z importu” — do następnego.',
      zlGr(B.paidGr), [el('div', { class: 'muted' }, 'do zapłaty ' + zlGr(B.dueGr) + ' · ' + B.n + ' ' + plural(B.n, 'zamówienie', 'zamówienia', 'zamówień')),
        el('div', { class: 'muted tip', title: 'Zamówienia z numerem paragonu w Selly. Kwoty paragonów panel nie zna — tylko ich liczbę.' }, 'z paragonem: ' + B.receipts)]),
    tile('c', 'Faktury z miesiąca', 'Faktury wystawione w tym miesiącu, bez anulowanych — z kopii faktur w panelu (uzupełniana w Zamówienia → Faktury). Wartość brutto; pod spodem kwota zapłacona za te faktury.',
      zlGr(C.valueGr), [el('div', { class: 'muted' }, 'zapłacono ' + zlGr(C.paidGr) + ' · ' + C.n + ' ' + plural(C.n, 'faktura', 'faktury', 'faktur'))]));
}

function verdictNode(d) {
  const v = d.verdict;
  const info = v.info ? el('span', { class: 'muted tip', title: REASON_TIPS.outside_import }, ' Do tego ' + v.info + ' ' + plural(v.info, 'zamówienie opłacone', 'zamówienia opłacone', 'zamówień opłaconych') + ' poza importem (informacyjnie).') : null;
  if (v.ok) return el('div', { class: 'notice ok', id: 'wpmVerdict', 'data-ok': '1', title: 'Żadne zamówienie nie ma różnicy między wpłatą, fakturą i kwotą zapłaconą (tolerancja 1 gr).' }, el('b', null, 'Zgadza się.'), info);
  return el('div', { class: 'notice warn', id: 'wpmVerdict', 'data-ok': '0', title: 'Liczba różnic do sprawdzenia i suma ich kwot (wartości bezwzględne). Lista poniżej.' },
    el('b', null, 'Do wyjaśnienia: ' + v.n + ' ' + plural(v.n, 'pozycja', 'pozycje', 'pozycji') + ', ' + zlGr(v.gr) + '.'), info);
}

function coverageNodes(d) {
  const c = d.coverage, out = [];
  if (c.ledgerPartial) out.push(el('div', { class: 'notice info', id: 'wpmPartial', title: 'Dziennik importów zapisuje wpłaty od chwili jego uruchomienia. Wcześniejsze importy nie są w nim widoczne, więc „Wpływy z importu” i „opłacone poza importem” są dla tego miesiąca niepełne.' },
    c.ledgerSince ? 'Dziennik importów działa od ' + c.ledgerSince + ' — ten miesiąc jest uzgodniony tylko częściowo.' : 'Dziennik importów jest jeszcze pusty — wpływy z importu będą widoczne po pierwszym imporcie wyciągu.'));
  const inv = c.invoices;
  if (inv.need && inv.checked < inv.need) out.push(el('div', { class: 'notice', id: 'wpmInvCov', title: 'Selly nie udostępnia listy wszystkich faktur — panel sprawdza je per zamówienie. Zamówienie bez sprawdzenia nie jest liczone jako „bez faktury”.' },
    'Faktury sprawdzone dla ' + inv.checked + ' z ' + inv.need + ' ' + plural(inv.need, 'zamówienia', 'zamówień', 'zamówień') + ' z fakturą — uzupełnij w ',
    el('a', { href: '#/zamowienia/faktury', title: 'Lista faktur — przycisk „Uzupełnij z Selly” dociąga brakujące' }, 'Zamówienia → Faktury'), '.'));
  const miss = c.importDays.missing;
  if (miss.length && !c.ledgerPartial) out.push(el('div', { class: 'notice', id: 'wpmDays', title: 'Dni robocze (pn–pt, bez dzisiejszego), w których żadna wpłata z wyciągu nie została zaksięgowana importem. Święta nie są pomijane — dzień wolny od pracy banku może tu wystąpić.' },
    miss.length === c.importDays.considered ? 'Brak importu wpłat w tym miesiącu.' : 'Brak importu wpłat za ' + plural(miss.length, 'dzień', 'dni', 'dni') + ': ' + dayRanges(miss) + '.'));
  return out;
}

function exportCsv(d, rows) {
  const lines = [['Uzgodnienie miesiąca', d.month], ['Wpływy z importu (zł)', money(d.A.netGr / 100)], ['Zamówienia: zapłacono (zł)', money(d.B.paidGr / 100)],
    ['Zamówienia: do zapłaty (zł)', money(d.B.dueGr / 100)], ['Faktury: wartość (zł)', money(d.C.valueGr / 100)], ['Faktury: zapłacono (zł)', money(d.C.paidGr / 100)], [],
    ['Zamówienie', 'Data', 'Powód', 'Faktura', 'Kwota różnicy (zł)'],
    ...rows.map(r => [r.number || r.orderId, (r.date || '').slice(0, 10), (d.reasons[r.reason] || {}).label || r.reason, r.invoice || '', money(r.gr / 100)])];
  downloadCsv(lines, 'uzgodnienie-' + d.month);
}

function buildList() {
  const sel = el('select', { id: 'wpmMonth', 'aria-label': 'Miesiąc', title: 'Miesiąc do uzgodnienia (domyślnie poprzedni — bieżący jest jeszcze niepełny)' },
    ...monthOptions().map(m => el('option', { value: m }, monthLabel(m))));
  sel.addEventListener('change', () => S.lv.set({ m: sel.value }));
  const exportBtn = el('button', { type: 'button', class: 'secondary', id: 'wpmExport', title: 'Pobierz sumy i listę różnic (wszystkie, bez filtrów) jako CSV — same numery i kwoty' }, 'Eksport CSV');
  exportBtn.addEventListener('click', () => { const d = S.lv.data; if (d && d.rows) exportCsv(d, d.rows); });
  const lv = listView({
    id: 'wpm', route: '/wplaty/miesiac', title: 'Różnice', noun: ['różnica', 'różnice', 'różnic'], storeKey: 'wpm', resize: false, keys: false,
    intro: ['Zamówienia, w których wpłata, faktura i kwota „zapłacono” się nie zgadzają. Każdy powód ma opis w podpowiedzi; „opłacone poza importem” jest informacyjne.'],
    columns: [
      { key: 'number', label: 'Zamówienie', tip: 'Numer zamówienia — otwiera kartę w panelu', sort: true, value: r => r.number || r.orderId,
        cell: r => el('a', { href: '#/zamowienia/' + encodeURIComponent(r.orderId), class: 'cell-name', title: 'Otwórz zamówienie w panelu OSA' }, r.number || r.orderId) },
      { key: 'date', label: 'Data', tip: 'Data złożenia zamówienia', sort: true, value: r => r.date || '', cell: r => (r.date || '').slice(0, 10) || '—' },
      { key: 'reason', label: 'Powód', tip: 'Dlaczego zamówienie jest na liście — najedź na powód, żeby zobaczyć, co dokładnie porównano', sort: true, value: r => r.reason,
        cell: r => el('span', { class: 'tip', title: REASON_TIPS[r.reason] || '' }, (S.lv.data.reasons[r.reason] || {}).label || r.reason) },
      { key: 'invoice', label: 'Faktura', tip: 'Numer faktury z tego miesiąca (przy powodach dotyczących faktur)', sort: true, value: r => r.invoice || '', cell: r => r.invoice || '—' },
      { key: 'gr', label: 'Kwota różnicy', tip: 'Kwota różnicy w zł; opis znaku w podpowiedzi powodu (np. faktura bez wpłaty = na minus)', sort: true, num: true, value: r => Math.abs(r.gr), cell: r => zlGr(r.gr) },
    ],
    defaultSort: null, search: { placeholder: 'Szukaj numeru zamówienia lub faktury' },
    local: { searchFields: r => [r.number, r.orderId, r.invoice], match: (r, st) => !st.filters.reason || r.reason === st.filters.reason },
    filters: [{ key: 'reason', label: 'Powód', tip: 'Pokaż tylko jeden rodzaj różnicy', options: Object.keys(REASON_TIPS).map(k => [k, k.replace('_', ' ')]) }],
    extra: { read: get => ({ m: validMonth(get('m')) ? get('m') : prevMonth() }), write: (st, u) => { if (st.m && st.m !== prevMonth()) u.set('m', st.m); }, clear: {}, active: () => 0 },
    load: async st => {
      if (S.cache && S.cache.m === st.m) return S.cache.d;
      const d = await api('payments:monthClose', { month: st.m });
      S.cache = { m: st.m, d };
      return d;
    },
    onSync: st => { sel.value = st.m; },
    onData: d => { if (S.lv && d.reasons) S.lv.setOptions('reason', Object.keys(d.reasons).map(k => [k, d.reasons[k].label + ' (' + (((d.byReason || {})[k] || {}).n || 0) + ')'])); },
    above: d => (d && d.A ? [verdictNode(d), tiles(d), ...coverageNodes(d), d.truncated ? el('div', { class: 'notice warn', id: 'wpmTrunc' }, 'Pokazano ' + d.rows.length + ' z ' + d.total + ' różnic (limit) — zacznij od największych kwot.') : null].filter(Boolean) : []),
    top: [el('label', { class: 'field-inline wpm-month', title: 'Miesiąc do uzgodnienia' }, 'Miesiąc', sel)],
    actions: [exportBtn],
    empty: 'Brak różnic w tym miesiącu.', emptyFiltered: 'Brak różnic pasujących do wyszukiwania i filtrów.',
    errorBox: (e, retry) => (isUnavailable(e) ? el('div', { class: 'empty error' }, 'Uzgodnienie miesiąca wymaga backendu Cloudflare — chwilowo niedostępny. ',
      el('button', { type: 'button', class: 'secondary', onclick: retry }, 'Spróbuj ponownie')) : null),
    loadingText: 'Liczę uzgodnienie miesiąca…',
  });
  return lv;
}

export function mountMonth(root, query) {
  S.seq++;
  if (!S.lv) S.lv = buildList();
  if (root.contains(S.lv.node)) { S.lv.mount(query); return; }   // zmiana filtrów / sortu / miesiąca w obrębie ekranu (dane miesiąca z pamięci)
  root.replaceChildren(pageToolbar({ title: 'Uzgodnienie miesiąca', sub: 'Wpływy z importu wyciągów, zamówienia i faktury z jednego miesiąca — co się nie zgadza. Tylko podgląd, nic nie zmienia w Selly.',
    actions: [el('a', { class: 'btn-secondary', id: 'wpmBack', href: '#/wplaty', title: 'Wróć do importu wyciągu' }, '← Import wpłat')] }), S.lv.node);
  S.lv.mount(query);
}
export function unmountMonth() { S.seq++; S.cache = null; if (S.lv) S.lv.stop(); }   // ponowne wejście na ekran = świeże dane
