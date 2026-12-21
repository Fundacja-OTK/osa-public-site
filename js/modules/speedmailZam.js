// „Wysyłka SpeedMail” → zakładka Zamówienia: tabela wszystkich otwartych zamówień z podpowiedzią „SpeedMail / pakujemy sami” i powodem
// (reguły 1–5 specyfikacji). Sortowanie po każdej kolumnie, filtry i wyszukiwanie zapisane w adresie, zaznaczanie zbiorcze, ręczna zmiana
// decyzji w obie strony, przekazanie paczki zleceń (sm:batch) + status w Selly, „zostają u nas” (sm:keep + status „Złożone OTK”).
import { payState, payMatches, PAY_FILTERS } from '../lib/payState.js?v=57c66959';
import { registerListKeys } from '../core/shortcuts.js?v=57c66959';
import { el, cnt, norm, sortTh, multiSelect, filterLayout, filterSection, dateRange, statusPill, menuButton, store, columnMenu, colWidths } from '../core/ui.js?v=57c66959';
import { itemsCell, commentsCell, commentColumns, commentsOf, deliveryTag, paymentTag, viewControls, applyPrefs, normView } from '../lib/orderCells.js?v=57c66959';
import { PN } from '../lib/paymentNote.js?v=57c66959';
import { askConfirm } from '../core/confirm.js?v=57c66959';
import { go } from '../core/router.js?v=57c66959';
import { matchSearch, SEARCH_TIP } from '../core/ui.js?v=57c66959';
import { S, SM, WRITE, STATUS_WRITE, plan, planSel, nf, dmy, notice, statusName, prodOf, needText, liveCtl, save, reload, runStatus, jobBusy, downloadBatch, zlPill, ZL_OPTS } from './speedmailKit.js?v=57c66959';
import { bindU, DEC, dueOf, collator, VIEW_KEY, shortInfo, selBar, colDefs, rowEl, dialog, batchDone } from './speedmailZamRows.js?v=57c66959';

const KEYS = ['dec', 'reason', 'status', 'delivery', 'pay', 'from', 'to', 'product', 'stock', 'pre', 'cmc', 'cmi', 'zl', 'nr', 'q'];
const SORTS = ['num', 'date', 'status', 'delivery', 'items', 'stock', 'dec', 'reason', 'client'];
// Bez stronicowania: cała lista pasująca do filtrów to jeden zbiór roboczy. Wiersze rysujemy porcjami (kolejne przy przewijaniu),
// żeby przerysowanie po kliknięciu pola wyboru było szybkie także przy ~3000 zamówień.
const CHUNK = 300;
const DEC_ORDER = { sm: 0, my: 1, sent: 2 }, STOCK_ORDER = { ok: 0, brak: 1, '': 2 };
/** Nr zlecenia (paczki): tylko cyfry, oddzielone przecinkami lub spacjami; krótki wzorzec, najwyżej 40 znaków. */
const nrSet = t => new Set(/^[0-9][0-9 ,]*$/.test(String(t || '').slice(0, 40)) ? String(t).slice(0, 40).split(/[ ,]+/).filter(Boolean).map(n => String(parseInt(n, 10))) : []);
const set = csv => new Set(String(csv || '').split(',').filter(Boolean));

function readQ(q) {
  const g = k => q.get(k) || '', sort = SORTS.includes(g('sort')) ? g('sort') : 'date';
  return { ...Object.fromEntries(KEYS.map(k => [k, g(k)])), sort, dir: g('dir') === 'desc' ? 'desc' : 'asc' };
}
function qsOf(Q) {
  const p = new URLSearchParams();
  for (const k of KEYS) if (Q[k]) p.set(k, Q[k]);
  if (Q.sort !== 'date' || Q.dir !== 'asc') { p.set('sort', Q.sort); p.set('dir', Q.dir); }
  const s = p.toString();
  return s ? '?' + s : '';
}
/** Zmiana filtrów / sortowania = nowy adres (da się go skopiować, dodać do zakładek, cofnąć). */
function setQ(patch, replace) {
  const Q = { ...readQ(S.query), ...patch };
  go('/speedmail/zamowienia' + qsOf(Q), replace ? { replace: true } : undefined);
}
const activeFilters = Q => KEYS.filter(k => Q[k]).length;

/**
 * Wiersze widoku z wierszy decyzji (przy zaznaczeniu: plan, w którym zaznaczone dostają towar pierwsze). `b` = decyzja, powód i towar
 * BEZ uwzględnienia zaznaczenia (zwykła kolejność od najstarszych) — według niej działają filtry, zakładki i przyciski „Zaznacz …”, żeby
 * samo zaznaczanie nie przesuwało zamówień między filtrami (inaczej zaznaczone znikało z widoku, a pasek liczył niewidoczne).
 */
// Komentarze zamówienia jako zwykły tekst (bez HTML) i informacja o płatności z nich — liczone raz na obiekt zamówienia (dane sm:init),
// nie przy każdym przerysowaniu (zaznaczanie przerysowuje listę ~3000 zamówień)
const cmMemo = new WeakMap();
function cmOf(o) {
  let m = cmMemo.get(o);
  if (!m) {
    const list = commentsOf(o), by = k => (list.find(c => c.key === k) || {}).text || '';
    m = { client: !!by('client'), internal: !!(by('internal') || by('groups')),
      pay: PN.detect([{ text: by('internal'), source: 'notatka wewnętrzna' }, { text: by('groups'), source: 'notatka dla grup' }, { text: by('client'), source: 'komentarz klienta' }]) };
    cmMemo.set(o, m);
  }
  return m;
}
const custText = o => (o.cust ? [o.cust.name || o.cust.company, o.cust.name && o.cust.company ? o.cust.company : '', o.cust.city].filter(Boolean).join(' · ') : '');
function rowsOf(p, base) {
  const v = S.d.v, b0 = new Map(base.rows.map(r => [String(r.o.orderId), { result: r.result, code: r.code, stock: r.stock, reason: r.reason }]));
  return p.rows.map(r => {
    const id = String(r.o.orderId), sent = v.sent[id], prev = sent && sent.cancelled ? sent.no : 0;
    // status zlecenia: czynne przekazanie — jego status; zlecenie anulowane (zamówienie wróciło na listę) — „anulowane”
    const zl = sent ? (sent.cancelled ? 'anulowane' : sent.state || 'przygotowane') : '';
    return { r, id, num: r.o.orderNumber, day: String(r.o.date || '').slice(0, 10), statusId: r.o.statusId, status: statusName(r.o.statusId), delivery: r.o.delivery || '—',
      items: r.o.items.filter(i => i.qty > 0).map(i => i.name + ' × ' + nf(i.qty)).join(', '), result: r.result, code: r.code, reason: r.reason, stock: r.stock, presale: r.presale, prev, zl, no: sent ? sent.no : 0,
      cm: cmOf(r.o), client: custText(r.o),
      b: b0.get(id) || { result: r.result, code: r.code, stock: r.stock, reason: r.reason } };
  });
}
function match(x, Q, f) {
  if (f.dec.size && !(f.dec.has(x.b.result) || (f.dec.has('unsent') && x.b.result !== 'sent'))) return false;
  if (f.reason.size && !f.reason.has(x.b.code)) return false;
  if (f.status.size && !f.status.has(String(x.statusId))) return false;
  if (f.delivery.size && !f.delivery.has(x.delivery)) return false;
  if (Q.from && x.day < Q.from) return false;
  if (Q.to && x.day > Q.to) return false;
  // „Produkt” = rzeczywiste pozycje zamówienia (r.lines z SM.explode), nie składniki zestawów: licencja nie „zawiera” koron ani gazet
  if (f.product.size && !(x.r.lines || []).some(k => f.product.has(k))) return false;
  if (Q.stock && x.b.stock !== Q.stock) return false;
  if (Q.pre && (Q.pre === '1') !== !!x.presale) return false;
  if (f.pay.size && !payMatches(f.pay, x.r.o.paid, dueOf(x.r.o))) return false;
  if (Q.cmc && (Q.cmc === '1') !== x.cm.client) return false;
  if (Q.cmi && (Q.cmi === '1') !== x.cm.internal) return false;
  if (f.zl.size && !f.zl.has(x.zl)) return false;
  if (f.nr.size && !f.nr.has(String(x.no))) return false;
  if (f.q && !matchSearch([x.num], f.q)) return false;
  return true;
}
// Kto pakuje / towar / powód — wg decyzji bez zaznaczenia (x.b), żeby zaznaczanie nie przestawiało wierszy między stronami
const SORT_VAL = { client: x => x.client, num: x => x.num, date: x => x.r.o.date, status: x => x.status, delivery: x => x.delivery, items: x => x.items, stock: x => STOCK_ORDER[x.b.stock], dec: x => DEC_ORDER[x.b.result], reason: x => x.b.reason };
function sortRows(rows, Q) {
  const val = SORT_VAL[Q.sort], sign = Q.dir === 'desc' ? -1 : 1;
  return rows.slice().sort((a, b) => {
    const va = val(a), vb = val(b), ea = va === '' || va == null, eb = vb === '' || vb == null;
    if (ea !== eb) return ea ? 1 : -1;   // puste wartości zawsze na końcu
    const c = typeof va === 'number' ? va - vb : collator.compare(String(va), String(vb));
    return (c || collator.compare(a.r.o.date, b.r.o.date) || collator.compare(a.id, b.id)) * (c ? sign : 1);
  });
}

// ─── Stałe elementy widoku (filtry zostają otwarte przy przerysowaniu) ───────
let u = null;
function build() {
  u = {}; bindU(u);
  u.search = el('input', { type: 'search', id: 'smQ', placeholder: 'Szukaj numeru zamówienia…', 'aria-label': 'Szukaj numeru zamówienia', title: 'Fragment numeru zamówienia.\n\n' + SEARCH_TIP });
  u.search.addEventListener('input', () => setQ({ q: u.search.value.trim() }, true));
  const ms = (id, all, short, noun, tip, field) => multiSelect({ id, all, short, noun, tip, none: false, onChange: csv => setQ({ [field]: csv }) });
  u.reason = ms('smFReason', 'Każdy powód', 'Powód', 'powody decyzji', 'Pokaż tylko zamówienia z wybranym powodem decyzji (np. forma dostawy, brak towaru w SpeedMail)', 'reason');
  u.status = ms('smFStatus', 'Każdy status', 'Status', 'statusy zamówień', 'Status zamówienia w Selly', 'status');
  u.delivery = ms('smFDelivery', 'Każda dostawa', 'Dostawa', 'formy dostawy', 'Forma dostawy wybrana w zamówieniu', 'delivery');
  u.pay = ms('smFPay', 'Każda płatność', 'Płatność', 'stany płatności', 'Stan płatności: wpłacono wobec wartości zamówienia (tolerancja 1 gr). Można wybrać kilka naraz.', 'pay');
  u.product = ms('smFProduct', 'Każdy produkt', 'Produkt', 'produkty SpeedMail', 'Zamówienia, które mają wybrany produkt jako POZYCJĘ zamówienia (wg ID produktu w Selly). Licencja to osobna pozycja — korony, śpiewniki i gazety z licencji nie są liczone jako zamówione korony. Pakiet jednego produktu (np. 150 koron) liczy się jako ten produkt.', 'product');
  u.zl = ms('smFZl', 'Każdy status zlecenia', 'Zlecenie', 'statusy zleceń', 'Status zlecenia SpeedMail: przygotowane, zmienione, pobrane (plik pobrany), przesłane (wysłane do SpeedMail), anulowane. Zamówienia jeszcze nie przekazane nie mają statusu zlecenia.', 'zl');
  const pick = (id, label, tip, field, opts) => {
    const s = el('select', { id, 'aria-label': label, title: tip }, opts.map(([v, t]) => el('option', { value: v }, t)));
    s.addEventListener('change', () => setQ({ [field]: s.value }));
    return s;
  };
  u.dec = pick('smFDec', 'Decyzja', 'Kto pakuje zamówienie wg podpowiedzi (albo ręcznego oznaczenia). „Nieprzekazane” = jeszcze nie w żadnej paczce zleceń SpeedMail (do SpeedMail i pakowane u nas); „Już przekazane” = zapisane w paczce', 'dec', [['', 'Każda decyzja'], ['sm', 'Do SpeedMail'], ['my', 'Pakujemy sami'], ['sent', 'Już przekazane'], ['unsent', 'Nieprzekazane']]);
  u.stock = pick('smFStock', 'Towar w SpeedMail', 'Czy SpeedMail ma towar na całe zamówienie (po odjęciu wcześniejszych zamówień)', 'stock', [['', 'Bez znaczenia'], ['ok', 'Towar jest'], ['brak', 'Towaru brakuje']]);
  u.pre = pick('smFPre', 'Przedsprzedaż', 'Zamówienia z produktami z przedsprzedaży (korony, śpiewniki OTK, naklejki, identyfikatory) — SpeedMail wysyła je od dnia startu przedsprzedaży', 'pre', [['', 'Bez znaczenia'], ['1', 'Z przedsprzedażą'], ['0', 'Bez przedsprzedaży']]);
  u.nr = el('input', { type: 'search', id: 'smFNr', maxlength: '40', inputmode: 'numeric', placeholder: 'np. 12 albo 12, 15', 'aria-label': 'Nr zlecenia', title: 'Numer zlecenia = numer paczki zleceń, w której zamówienie przekazano do SpeedMail (jest też w nazwie pliku). Można wpisać kilka numerów po przecinku. Zamówienia nieprzekazane nie mają numeru; przy anulowanym zleceniu pokazujemy numer anulowanej paczki.' });
  u.nr.addEventListener('input', () => setQ({ nr: u.nr.value.trim().slice(0, 40) }, true));
  u.cmc = pick('smFCmc', 'Komentarz klienta', 'Czy klient wpisał komentarz przy składaniu zamówienia', 'cmc', [['', 'Bez znaczenia'], ['1', 'Jest komentarz klienta'], ['0', 'Bez komentarza klienta']]);
  u.cmi = pick('smFCmi', 'Notatka wewnętrzna', 'Czy obsługa dopisała notatkę wewnętrzną (albo notatkę dla grup administratorów) — klient ich nie widzi', 'cmi', [['', 'Bez znaczenia'], ['1', 'Jest notatka wewnętrzna'], ['0', 'Bez notatki wewnętrznej']]);
  u.cmSec = filterSection('Komentarze', el('div', { class: 'sm-fcm' }, u.cmc, u.cmi), { tip: 'Komentarz klienta i notatka wewnętrzna (uwagi do zamówienia dla obsługi)' });
  u.range = dateRange({ idFrom: 'smFFrom', idTo: 'smFTo', labelFrom: 'Od dnia', labelTo: 'Do dnia', titleFrom: 'Zamówienia złożone od tego dnia (włącznie)', titleTo: 'Zamówienia złożone do tego dnia (włącznie)',
    onChange: ({ from, to }) => setQ({ from, to }) });
  u.filtersBtn = el('button', { type: 'button', class: 'secondary fbtn', id: 'smFiltersBtn', 'aria-controls': 'smFilters', title: 'Pokaż albo ukryj filtry: decyzja, powód, status, dostawa, płatność, data, produkt, towar w SpeedMail, przedsprzedaż, komentarze, status zlecenia',
    onclick: () => { u.layout.setOpen(!u.layout.isOpen()); syncFiltersBtn(activeFilters(readQ(S.query))); } });   // sam panel i etykieta — bez przeliczania planu i przerysowania tabeli (3000 zamówień = setki ms)
  u.clear = el('button', { type: 'button', class: 'ghost small', id: 'smFClear', title: 'Usuń wszystkie filtry i wyszukiwanie', onclick: () => setQ(Object.fromEntries(KEYS.map(k => [k, ''])) ) }, 'Wyczyść filtry');
  u.segs = el('div', { class: 'toolbar sm-segs', id: 'smSegs', role: 'group', 'aria-label': 'Decyzja' });
  u.results = el('div', { id: 'smResults' });
  // Kolumny ▾ (jak w Zamówieniach): wybór kolumn, widok produktów; szerokości kolumn zapamiętane w przeglądarce
  u.view = normView(store(VIEW_KEY));
  u.cols = columnMenu({ id: 'smCols', storeKey: 'osa-sm-cols', cols: colDefs().map(c => ({ key: c.key, label: c.label, tip: c.tip, def: c.def, locked: c.locked, unavailable: c.unavailable })),
    extra: [viewControls({ id: 'smCols', view: () => u.view, set: patch => { u.view = { ...u.view, ...patch }; store(VIEW_KEY, u.view); S.rerender(); } })], onChange: () => S.rerender() });
  u.widths = colWidths('osa-colw-speedmail');
  u.layout = filterLayout({ key: 'speedmail', panelId: 'smFilters', mainNodes: [u.segs, el('div', { class: 'toolbar' }, u.search, u.filtersBtn, u.cols.node, u.clear), u.results],
    panelNodes: [
      filterSection('Decyzja', u.dec), filterSection('Powód decyzji', u.reason.node, { tip: 'Która reguła zdecydowała' }), filterSection('Towar w SpeedMail', u.stock),
      filterSection('Status w Selly', u.status.node), filterSection('Forma dostawy', u.delivery.node), filterSection('Płatność', u.pay.node, { tip: 'Opłacone, nieopłacone, niedopłata, nadpłata — wg kwoty wpłaconej w Selly' }), filterSection('Data zamówienia', u.range.node),
      filterSection('Produkt', u.product.node, { tip: 'Pozycje zamówienia (nie składniki licencji ani zestawów kilku produktów)' }), filterSection('Przedsprzedaż', u.pre), u.cmSec,
      filterSection('Nr zlecenia', u.nr, { tip: 'Numer paczki zleceń SpeedMail, w której jest zamówienie' }),
      filterSection('Status zlecenia', u.zl.node, { tip: 'Dla zamówień przekazanych do SpeedMail: przygotowane → pobrane → przesłane; zmienione (zaktualizowane przed pobraniem pliku); anulowane' })] });
  u.root = el('div', { id: 'smOrders' });
}

/** Przycisk „Filtry”: etykieta, stan rozwinięcia i wyróżnienie przy aktywnych filtrach (bez przerysowania listy). */
function syncFiltersBtn(n) {
  u.filtersBtn.textContent = (u.layout.isOpen() ? 'Ukryj filtry' : 'Filtry') + (n ? ' (' + n + ')' : '');
  u.filtersBtn.setAttribute('aria-expanded', String(u.layout.isOpen()));
  u.filtersBtn.classList.toggle('on', n > 0);
}

/** Nazwa pozycji do filtra „Produkt”: produkt SpeedMail albo zestaw kilku produktów ('b:<ID>' — np. licencja). */
function lineName(k) {
  if (!k.startsWith('b:')) return (prodOf(k) || { name: k }).name;
  const b = (S.d.v.cfg.bundles || []).find(x => String(x.id) === k.slice(2));
  return (b ? b.name : 'Zestaw ' + k.slice(2)) + ' (zestaw)';
}
const countBy = (rows, f) => { const m = new Map(); for (const x of rows) { const k = f(x); m.set(k, (m.get(k) || 0) + 1); } return m; };
const opts = (m, labelOf) => [...m].map(([key, n]) => ({ key: String(key), label: labelOf(key), n })).sort((a, b) => collator.compare(a.label, b.label));

export function viewOrders() {
  // skróty listy (jak na listach z core/listView.js): / F C, ↓ ↑ J K, X, Shift ↓ ↑, A = pasek akcji, W = przekaż
  setTimeout(() => registerListKeys({ screen: 'speedmail', table: 'smTable', search: 'smQ', filters: 'smFiltersBtn', cols: 'smCols', select: true, bar: 'smBulk',
    extra: [{ keys: ['w'], label: 'W', desc: 'Przekaż zaznaczone do SpeedMail (otwiera potwierdzenie)', id: 'smSend' }] }), 0);
  if (!u) build();
  const v = S.d.v, Q = readQ(S.query);
  const base = plan(), f = { dec: set(Q.dec), reason: set(Q.reason), status: set(Q.status), delivery: set(Q.delivery), product: set(Q.product), zl: set(Q.zl), nr: nrSet(Q.nr), pay: new Set([...set(Q.pay)].filter(k => PAY_FILTERS.some(p => p.key === k))), q: String(Q.q || '').trim() };
  // Zbiór roboczy = zamówienia pasujące do filtrów (cała lista, bez stron). Zaznaczenie jest zawsze jego podzbiorem: po zmianie filtrów,
  // odświeżeniu albo przekazaniu reszta jest odznaczana (z krótką notką) — liczba w pasku = zaznaczone pola wyboru.
  const pickable = new Set(rowsOf(base, base).filter(x => x.b.result !== 'sent' && match(x, Q, f)).map(x => x.id));
  let dropped = 0;
  for (const id of [...S.sel]) if (!pickable.has(id)) { S.sel.delete(id); dropped++; }
  if (dropped) u.dropped = (u.dropped || 0) + dropped;
  const all = rowsOf(planSel(S.sel), base);
  const shown = sortRows(all.filter(x => match(x, Q, f)), Q);

  // filtry: wartości z adresu + listy z liczbą zamówień
  if (u.search.value.trim() !== Q.q) u.search.value = Q.q;
  if (u.nr.value.trim() !== Q.nr) u.nr.value = Q.nr;
  u.dec.value = Q.dec; u.stock.value = Q.stock; u.pre.value = Q.pre; u.cmc.value = Q.cmc; u.cmi.value = Q.cmi;
  u.cmSec.hidden = v.notesOk === false;
  if (u.range.from.value !== Q.from) u.range.from.value = Q.from;
  if (u.range.to.value !== Q.to) u.range.to.value = Q.to;
  u.reason.set(opts(countBy(all, x => x.b.code), k => SM.REASONS[k].label), Q.reason);
  u.status.set(opts(countBy(all, x => String(x.statusId)), statusName), Q.status);
  u.delivery.set(opts(countBy(all, x => x.delivery), k => k), Q.delivery);
  u.pay.set(PAY_FILTERS.map(p => ({ key: p.key, label: p.label, n: all.filter(x => payMatches([p.key], x.r.o.paid, dueOf(x.r.o))).length, tip: p.tip })), Q.pay);
  const prodN = new Map();
  for (const x of all) for (const k of x.r.lines || []) prodN.set(k, (prodN.get(k) || 0) + 1);
  u.product.set(opts(prodN, lineName), Q.product);
  u.zl.set(opts(countBy(all.filter(x => x.zl), x => x.zl), k => (SM.ZL[k] || { label: k }).label), Q.zl);
  const nf2 = activeFilters(Q);
  syncFiltersBtn(nf2);
  if (!u.prefsOn && v.prefs) { u.prefsOn = true; applyPrefs(v.prefs); }
  u.clear.hidden = !nf2;

  const nDec = countBy(all, x => x.b.result);
  const seg = (key, label, tip) => el('button', { type: 'button', class: 'chip', id: 'smSeg' + (key || 'All'), 'aria-pressed': String(Q.dec === key), title: tip, onclick: () => setQ({ dec: key }) },
    label, el('span', { class: 'ord-n' }, String(key ? nDec.get(key) || 0 : all.length)));
  u.segs.replaceChildren(
    seg('', 'Wszystkie', 'Wszystkie zamówienia w statusach: ' + (v.use.open.concat(v.use.sm ? [v.use.sm] : []).map(statusName).join(', ') || '—') + '. Statusy zmienisz w Ustawieniach.'),
    seg('sm', 'Do SpeedMail', 'Zamówienia, które wg reguł (albo ręcznego oznaczenia) pakuje SpeedMail i na które SpeedMail ma towar — w zwykłej kolejności (od najstarszych), bez uwzględniania zaznaczenia'),
    seg('my', 'Pakujemy sami', 'Zamówienia, które zostają u nas — powód w kolumnie „Dlaczego”. Decyzja w zwykłej kolejności (od najstarszych), bez uwzględniania zaznaczenia'),
    seg('sent', 'Już przekazane', 'Zamówienia zapisane w paczce zleceń, które nie zmieniły jeszcze statusu w Selly'),
    el('span', { class: 'spacer' }),
    S.loading.init ? el('span', { class: 'muted small', id: 'smFresh', role: 'status', title: 'Pokazuję ostatnią kopię, a w tle pobieram świeże dane' }, el('span', { class: 'spinner' }), ' odświeżam…') : null,
    liveCtl().node);

  u.results.replaceChildren(...results(v, Q, all, shown));
  u.root.replaceChildren(...head(v, all), u.layout.node);
  return u.root;
}

function head(v, all) {
  const out = [];
  const noStock = v.cfg.products.every(p => !p.sent) && !Object.keys(v.totals).length;
  if (noStock) out.push(notice('warn', 'Nie wpisano jeszcze, ile towaru wysłano do SpeedMail — panel uznaje, że SpeedMail nic nie ma, więc każde zamówienie zostaje u nas z powodu „brak towaru”. ',
    el('a', { href: '#/speedmail/ustawienia' }, 'Wpisz ilości w Ustawieniach →')));
  if (v.truncated) out.push(notice('warn', 'Zamówień w wybranych statusach jest bardzo dużo — pokazano najstarsze 3000. Zawęź w Ustawieniach statusy, z których wybierasz.'));
  if (!v.use.open.length && !all.length) out.push(notice('warn', 'Nie wybrano statusów, z których panel ma brać zamówienia. ', el('a', { href: '#/speedmail/ustawienia' }, 'Ustaw je w Ustawieniach →')));
  return out;
}

function results(v, Q, all, shown) {
  // Porcje wierszy: liczba narysowanych rośnie przy przewijaniu; nowe filtry / sortowanie zaczynają od pierwszej porcji
  const viewKey = qsOf(Q);
  if (u.viewKey !== viewKey) { u.viewKey = viewKey; u.limit = CHUNK; u.scrollReset = true; }
  const visible = shown.slice(0, u.limit);
  const resetNow = u.scrollReset; u.scrollReset = false;
  const byId = new Map(all.map(x => [x.id, x]));
  const selRows = [...S.sel].map(id => byId.get(id)).filter(Boolean);
  const selSm = selRows.filter(x => x.result === 'sm'), selMy = selRows.filter(x => x.result === 'my');
  const work = [...new Set(shown.filter(x => x.b.result !== 'sent').map(x => x.id))];   // zbiór roboczy (do zaznaczenia): pasujące do filtrów, bez już przekazanych
  const setSel = ids => { S.sel = new Set(ids); u.dropped = 0; S.rerender(); };
  const clearSel = () => setSel([]);

  // Pole w nagłówku = wszystkie zamówienia pasujące do filtrów (cała lista). Gdy wszystkie są zaznaczone, klik = „Wyczyść zaznaczenie” (to samo działanie)
  const nSel = work.filter(id => S.sel.has(id)).length;
  const allCb = el('input', { type: 'checkbox', id: 'smSelAll', 'aria-label': 'Zaznacz wszystkie zamówienia pasujące do filtrów',
    title: work.length ? 'Zaznacza wszystkie zamówienia pasujące do filtrów (' + work.length + ', cała lista), a gdy wszystkie są zaznaczone — czyści zaznaczenie' : 'Brak zamówień do zaznaczenia (już przekazanych nie da się zaznaczyć)' });
  allCb.checked = work.length > 0 && nSel === work.length;
  allCb.indeterminate = nSel > 0 && nSel < work.length;
  allCb.disabled = !work.length;
  allCb.addEventListener('change', () => (nSel === work.length ? clearSel() : setSel(work)));
  const cols = colDefs(v).filter(c => u.cols.isOn(c.key) && !c.unavailable);
  const sel = S.sel.size > 0;
  // Braki przy zaznaczeniu idącym do SpeedMail: zaznaczone, które się nie mieszczą (reguła 5 — zostają u nas; sm:batch ich nie przyjmie),
  // zaznaczone ręcznie „do SM” mimo braku (serwer przyjmie, stan zejdzie poniżej zera) i inne, którym zabraknie przez zaznaczenie
  const short = shortInfo(v, selRows, selSm, all);
  u.shortIds = short.ids;
  const ths = cols.map(c => u.widths.decorate(c.sort ? sortTh(c, Q, (sort, dir) => setQ({ sort, dir })) : el('th', null, el('span', { class: c.tipHeader ? 'tip' : null, title: c.tip }, c.label)), c.key, c.label));
  // Znacznik zawsze w nagłówku (niewidoczny bez zaznaczenia) — zaznaczenie nie zmienia wysokości nagłówka ani układu tabeli
  const stockTh = ths[cols.findIndex(c => c.key === 'stock')] || ths[ths.length - 1];
  stockTh.append(el('span', { class: 'sm-selnote tip' + (sel ? ' on' : ''), id: 'smSelNote', 'aria-hidden': sel ? null : 'true', title: 'Liczby i decyzje uwzględniają zaznaczone zamówienia: dostają one towar jako pierwsze (tak policzy go serwer przy przekazaniu), a pozostałe — z tego, co zostanie. Wyczyść zaznaczenie, aby wrócić do zwykłej kolejności (od najstarszych).' }, '◆'));
  const head = el('tr', null, el('th', null, allCb), ...ths, el('th', null, el('span', { class: 'tip', title: 'Ręczna zmiana decyzji dla jednego zamówienia (z powodem, który zostaje w tabeli)' }, 'Zmień')));
  const span = String(cols.length + 2);
  const more = shown.length - visible.length;
  const moreRow = more > 0 ? el('tr', { id: 'smMore' }, el('td', { colspan: span, class: 'muted small' }, 'Pokazano ' + visible.length + ' z ' + shown.length + ' — kolejne pojawią się przy przewijaniu. ',
    el('button', { type: 'button', class: 'link', id: 'smMoreBtn', title: 'Dorysuj kolejne zamówienia (zaznaczanie i liczby i tak obejmują całą listę)', onclick: () => { u.limit += CHUNK; S.rerender(); } }, 'Pokaż kolejne ' + Math.min(CHUNK, more)))) : null;
  const body = el('tbody', null, visible.length ? visible.map(x => rowEl(x, cols)) : el('tr', null, el('td', { colspan: span, class: 'empty' },
    all.length ? 'Żadne zamówienie nie pasuje do filtrów. ' : 'Brak otwartych zamówień w wybranych statusach.', all.length ? el('button', { type: 'button', class: 'link', onclick: () => setQ(Object.fromEntries(KEYS.map(k => [k, '']))) }, 'Wyczyść filtry') : null)), moreRow);
  if (u.moreObs) u.moreObs.disconnect();
  if (moreRow && typeof IntersectionObserver !== 'undefined') {
    u.moreObs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && moreRow.isConnected) { u.moreObs.disconnect(); u.limit += CHUNK; S.rerender(); } }, { rootMargin: '600px 0px' });
    u.moreObs.observe(moreRow);
  }

  // Gotowe zaznaczenia: ZASTĘPUJĄ zaznaczenie wszystkimi zamówieniami z listy o danej decyzji — wg decyzji BEZ zaznaczenia (x.b): zaznaczenie
  // daje zaznaczonym towar pierwsze i zmienia decyzje innych, więc wybór wg decyzji po zaznaczeniu zmieniałby się przy każdym kliknięciu
  // Liczone z tego samego zbioru roboczego co pole w nagłówku (pasujące do filtrów, bez przekazanych, bez powtórzeń) — liczba przy przycisku = ile zaznaczy
  const inWork = new Set(work), pickOf = dec => [...new Set(shown.filter(x => x.b.result === dec && inWork.has(x.id)).map(x => x.id))];
  const smAll = pickOf('sm'), myAll = pickOf('my');
  const dropNote = u.dropped ? el('span', { class: 'muted small tip', id: 'smSelDropped', title: 'Zaznaczenie obejmuje tylko zamówienia pasujące do bieżących filtrów — po zmianie filtrów albo odświeżeniu danych ukryte i już przekazane są odznaczane' },
    'Odznaczono ' + cnt(u.dropped, 'zamówienie ukryte', 'zamówienia ukryte', 'zamówień ukrytych') + ' przez filtry lub odświeżenie.') : null;
  const picks = el('div', { class: 'toolbar sm-picks', id: 'smPicks' },
    el('span', { class: 'muted small tip', title: 'Gotowe zaznaczenia: zastępują bieżące zaznaczenie wszystkimi zamówieniami z listy (pasującymi do filtrów) o danej decyzji. Pojedyncze zamówienia zaznaczysz polami wyboru, całą listę — polem w nagłówku tabeli' }, 'Zaznacz:'),
    el('button', { type: 'button', class: 'secondary small', id: 'smPickSm', disabled: !smAll.length,
      title: smAll.length ? 'Zastępuje zaznaczenie: zaznacza wszystkie zamówienia z listy (' + smAll.length + '), które w zwykłej kolejności (od najstarszych, bez uwzględniania zaznaczenia) idą do SpeedMail' : 'Na liście nie ma zamówień „do SpeedMail”',
      onclick: () => setSel(smAll) }, 'wszystkie „do SpeedMail” (' + smAll.length + ')'),
    el('button', { type: 'button', class: 'secondary small', id: 'smPickMy', disabled: !myAll.length,
      title: myAll.length ? 'Zastępuje zaznaczenie: zaznacza wszystkie zamówienia z listy (' + myAll.length + '), które w zwykłej kolejności (od najstarszych, bez uwzględniania zaznaczenia) pakujemy sami. W pasku część z nich może wyjść „do SpeedMail”, bo zaznaczone dostają towar pierwsze' : 'Na liście nie ma zamówień „pakujemy sami”',
      onclick: () => setSel(myAll) }, 'wszystkie „pakujemy sami” (' + myAll.length + ')'),
    el('span', { class: 'spacer' }), dropNote,
    el('span', { class: 'muted small', id: 'smShown', title: 'Ile zamówień pasuje do filtrów / ile jest wszystkich' }, 'Pokazano ' + shown.length + ' z ' + all.length));

  return [picks,
    // id + data-keep-scroll: przewinięcie tabeli przeżywa przerysowanie (zaznaczenie pola nie wraca na górę listy — speedmail.js draw);
    // nowe filtry / sortowanie (scrollReset) zaczynają od góry
    el('div', { class: 'table-wrap', id: 'smTableWrap', 'data-keep-scroll': resetNow ? null : '1' }, el('table', { id: 'smTable', class: 'sm-table rich sm-cards' }, el('thead', null, head), body)),
    el('p', { class: 'muted small' }, 'Panel sam nie rozpozna wysyłki pilnej ani prośby klienta o innego kuriera niż FedEx — takie zamówienia oznacz ręcznie: „Zmień” → „pakujemy sami”.'),
    selBar(v, selRows, selSm, selMy, short, clearSel), modal(v)];
}

/** Okno potwierdzenia (zmiana decyzji, przekazanie) i wynik przekazania — zwykłe okno modalne nad stroną, nie w pasku. */
function modal(v) {
  const box = S.dlg && (S.dlg.kind === 'mark' || S.dlg.kind === 'batch') ? dialog(v) : S.lastBatch ? batchDone() : null;
  if (!box) return null;
  box.setAttribute('aria-modal', 'true');
  return el('div', { class: 'sm-modal', id: 'smModal' }, box);
}
