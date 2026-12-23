// „Wysyłka SpeedMail” → zakładka Zamówienia: lista wszystkich otwartych zamówień z podpowiedzią „SpeedMail / pakujemy sami” i powodem
// (reguły 1–5 specyfikacji) na wspólnej liście core/listView.js (pasek, wyszukiwarka, panel filtrów, „Kolumny ▾”, szerokości kolumn, sortowanie,
// stany pusto / błąd, karty na telefonie, skróty). Własne zostają: zakładki decyzji, filtry wielokrotnego wyboru z licznikami, zaznaczanie
// CAŁEJ listy pasującej do filtrów (bez stron — decyzja właściciela), plan przeliczany z zaznaczeniem, pasek zaznaczenia ze stanem SpeedMail,
// ręczna zmiana decyzji w obie strony, przekazanie paczki zleceń (sm:batch) + status w Selly, „zostają u nas” (sm:keep + status „Złożone OTK”).
import { payMatches, PAY_FILTERS } from '../lib/payState.js?v=ecf6eeb6';
import { registerListKeys } from '../core/shortcuts.js?v=ecf6eeb6';
import { el, cnt, multiSelect, filterSection, dateRange, store, matchSearch } from '../core/ui.js?v=ecf6eeb6';
import { listView } from '../core/listView.js?v=ecf6eeb6';
import { commentsOf, viewControls, applyPrefs, normView } from '../lib/orderCells.js?v=ecf6eeb6';
import { PN } from '../lib/paymentNote.js?v=ecf6eeb6';
import { S, SM, plan, planSel, nf, notice, statusName, prodOf, liveCtl } from './speedmailKit.js?v=ecf6eeb6';
import { bindU, dueOf, collator, VIEW_KEY, shortInfo, selBar, colDefs, selCell, changeCell, dialog, batchDone } from './speedmailZamRows.js?v=ecf6eeb6';

// Filtry modułu w adresie (poza q / sort / dir, które prowadzi lista) — te same nazwy co dotąd, stare linki i zakładki działają dalej
const FKEYS = ['dec', 'reason', 'status', 'delivery', 'pay', 'from', 'to', 'product', 'stock', 'pre', 'cmc', 'cmi', 'zl', 'nr'];
// Bez stronicowania: cała lista pasująca do filtrów to jeden zbiór roboczy. Wiersze rysujemy porcjami (kolejne przy przewijaniu),
// żeby przerysowanie po kliknięciu pola wyboru było szybkie także przy ~3000 zamówień.
const CHUNK = 300;
const NOUN = ['zamówienie', 'zamówienia', 'zamówień'];
const DEC_ORDER = { sm: 0, my: 1, sent: 2 }, STOCK_ORDER = { ok: 0, brak: 1, '': 2 };
const SEG_DEC = ['sm', 'my', 'sent'];   // decyzje widoczne jako zakładki nad listą (nie liczą się do „Filtry (N)”)
/** Nr zlecenia (paczki): tylko cyfry, oddzielone przecinkami lub spacjami; krótki wzorzec, najwyżej 40 znaków. */
const nrSet = t => new Set(/^[0-9][0-9 ,]*$/.test(String(t || '').slice(0, 40)) ? String(t).slice(0, 40).split(/[ ,]+/).filter(Boolean).map(n => String(parseInt(n, 10))) : []);
const set = csv => new Set(String(csv || '').split(',').filter(Boolean));
const activeFilters = st => FKEYS.filter(k => st[k]).length;
const panelFilters = st => FKEYS.filter(k => st[k] && !(k === 'dec' && SEG_DEC.includes(st[k]))).length;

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

// ─── Stałe elementy widoku (filtry, zakładki decyzji, lista) ────────────────
let u = null;
let M = null;   // model bieżącego widoku: { v, st, all, shown, visible, selRows, selSm, selMy, short, work }
const setQ = (patch, replace) => u.lv.set(patch, replace ? { replace: true } : undefined);

function build() {
  u = { limit: CHUNK, dropped: 0 }; bindU(u);
  u.toggle = (id, on) => { if (on) S.sel.add(id); else S.sel.delete(id); u.dropped = 0; refresh(); };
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
  u.panelNodes = [
    filterSection('Decyzja', u.dec), filterSection('Powód decyzji', u.reason.node, { tip: 'Która reguła zdecydowała' }), filterSection('Towar w SpeedMail', u.stock),
    filterSection('Status w Selly', u.status.node), filterSection('Forma dostawy', u.delivery.node), filterSection('Płatność', u.pay.node, { tip: 'Opłacone, nieopłacone, niedopłata, nadpłata — wg kwoty wpłaconej w Selly' }), filterSection('Data zamówienia', u.range.node),
    filterSection('Produkt', u.product.node, { tip: 'Pozycje zamówienia (nie składniki licencji ani zestawów kilku produktów)' }), filterSection('Przedsprzedaż', u.pre), u.cmSec,
    filterSection('Nr zlecenia', u.nr, { tip: 'Numer paczki zleceń SpeedMail, w której jest zamówienie' }),
    filterSection('Status zlecenia', u.zl.node, { tip: 'Dla zamówień przekazanych do SpeedMail: przygotowane → pobrane → przesłane; zmienione (zaktualizowane przed pobraniem pliku); anulowane' })];
  u.segs = el('div', { class: 'toolbar sm-segs', id: 'smSegs', role: 'group', 'aria-label': 'Decyzja' });
  u.picks = el('div', { class: 'toolbar sm-picks', id: 'smPicks' });
  u.headBox = el('div', { id: 'smHead' });
  u.hint = el('p', { class: 'muted small' }, 'Panel sam nie rozpozna wysyłki pilnej ani prośby klienta o innego kuriera niż FedEx — takie zamówienia oznacz ręcznie: „Zmień” → „pakujemy sami”.');
  u.bar = el('div', { hidden: true });   // pasek zaznaczenia stoi bezpośrednio pod listą (sticky w obrębie całej zakładki)
  u.modalBox = el('div', { id: 'smModalBox' });
  u.view = normView(store(VIEW_KEY));   // „Kolumny ▾ → Widok produktów” (jak w Zamówieniach)
  u.root = el('div', { id: 'smOrders' });
}

/** Kolumny listy: pole wyboru, kolumny zamówienia (speedmailZamRows.js) i „Zmień”. */
function columns(v) {
  return [
    { key: 'sel', label: 'Zaznaczenie', locked: true, tip: 'Pola wyboru zamówień (zawsze widoczne). Pole w nagłówku zaznacza wszystkie zamówienia pasujące do filtrów.', cell: x => selCell(x) },
    ...colDefs(v),
    { key: 'chg', label: 'Zmień', locked: true, tipHeader: true, tip: 'Ręczna zmiana decyzji dla jednego zamówienia (z powodem, który zostaje w tabeli)', cell: x => el('td', { class: 'nw' }, changeCell(x)) },
  ];
}
/** Od czego zależą opisy i dostępność kolumn — zmiana (np. formy dostawy w Ustawieniach) buduje listę od nowa; zaznaczenie i filtry zostają. */
const colSig = v => [v.notesOk === false ? 0 : 1, (v.cfg.couriers || []).join('|')].join('#');

function makeList(v) {
  u.cols = columns(v);
  return listView({
    id: 'sm', route: '/speedmail/zamowienia', storeKey: 'speedmail', noun: NOUN, columns: u.cols,
    columnsStore: 'osa-sm-cols', columnsId: 'smCols',
    columnsExtra: [viewControls({ id: 'smCols', view: () => u.view, set: patch => { u.view = { ...u.view, ...patch }; store(VIEW_KEY, u.view); u.lv.render(); } })],
    defaultSort: { key: 'date', dir: 'asc' }, sizes: [CHUNK], defaultSize: CHUNK, fresh: false, keys: { screen: 'speedmail' }, tableClass: 'sm-table rich',
    search: { placeholder: 'Szukaj numeru zamówienia…', label: 'Szukaj numeru zamówienia', tip: 'Fragment numeru zamówienia.' },
    filtersTip: 'Pokaż albo ukryj filtry: decyzja, powód, status, dostawa, płatność, data, produkt, towar w SpeedMail, przedsprzedaż, komentarze, status zlecenia',
    extra: { read: g => Object.fromEntries(FKEYS.map(k => [k, g(k)])), write: (st, p) => { for (const k of FKEYS) if (st[k]) p.set(k, st[k]); },
      clear: Object.fromEntries(FKEYS.map(k => [k, ''])), active: activeFilters, panel: panelFilters },
    panelNodes: u.panelNodes, top: [u.segs],
    // `above` to jedyne miejsce wywoływane przy KAŻDYM rysowaniu listy — po nim (mikrozadanie) dopinamy pole w nagłówku i wiersz „Pokaż kolejne”
    above: () => { queueMicrotask(afterRender); return [u.picks]; },
    load: st => { compute(st); paintFilters(); paintSel(); return { rows: M.visible, total: M.shown.length, pageSize: Math.max(1, M.shown.length) }; },
    view: () => M.visible,
    rowId: x => x.id,
    rowAttrs: x => ({ 'data-dec': x.result, 'data-code': x.code, 'data-short': u.shortIds && u.shortIds.has(x.id) ? '1' : null }),
    rowClass: x => [S.flashIds && S.flashIds.has(x.id) ? 'live-chg' : '', u.shortIds && u.shortIds.has(x.id) ? 'sm-row-short' : ''].filter(Boolean).join(' '),
    empty: 'Brak otwartych zamówień w wybranych statusach.', emptyHint: 'Statusy, z których panel bierze zamówienia, ustawisz w zakładce Ustawienia.',
    emptyFiltered: 'Żadne zamówienie nie pasuje do filtrów.',
  });
}

/** Nazwa pozycji do filtra „Produkt”: produkt SpeedMail albo zestaw kilku produktów ('b:<ID>' — np. licencja). */
function lineName(k) {
  if (!k.startsWith('b:')) return (prodOf(k) || { name: k }).name;
  const b = (S.d.v.cfg.bundles || []).find(x => String(x.id) === k.slice(2));
  return (b ? b.name : 'Zestaw ' + k.slice(2)) + ' (zestaw)';
}
const countBy = (rows, f) => { const m = new Map(); for (const x of rows) { const k = f(x); m.set(k, (m.get(k) || 0) + 1); } return m; };
const opts = (m, labelOf) => [...m].map(([key, n]) => ({ key: String(key), label: labelOf(key), n })).sort((a, b) => collator.compare(a.label, b.label));

/**
 * Model widoku dla stanu listy (filtry, sortowanie z adresu) i bieżącego zaznaczenia. Zbiór roboczy = zamówienia pasujące do filtrów (cała
 * lista, bez stron); zaznaczenie jest zawsze jego podzbiorem: po zmianie filtrów, odświeżeniu albo przekazaniu reszta jest odznaczana
 * (z krótką notką) — liczba w pasku = zaznaczone pola wyboru.
 */
function compute(st) {
  const v = S.d.v, base = plan();
  const f = { dec: set(st.dec), reason: set(st.reason), status: set(st.status), delivery: set(st.delivery), product: set(st.product), zl: set(st.zl), nr: nrSet(st.nr), pay: new Set([...set(st.pay)].filter(k => PAY_FILTERS.some(p => p.key === k))), q: String(st.q || '').trim() };
  // Porcje wierszy: liczba narysowanych rośnie przy przewijaniu; nowe filtry / sortowanie zaczynają od pierwszej porcji
  const viewKey = JSON.stringify([st.q, st.sort, st.dir, FKEYS.map(k => st[k])]);
  if (u.viewKey !== viewKey) { u.viewKey = viewKey; u.limit = CHUNK; }
  // co da się zaznaczyć, zależy tylko od danych i filtrów (decyzje bez zaznaczenia) — liczone raz, nie przy każdym kliknięciu pola wyboru
  if (!u.pick || u.pick.of !== S.d || u.pick.key !== viewKey) u.pick = { of: S.d, key: viewKey, ids: new Set(rowsOf(base, base).filter(x => x.b.result !== 'sent' && match(x, st, f)).map(x => x.id)) };
  const pickable = u.pick.ids;
  let dropped = 0;
  for (const id of [...S.sel]) if (!pickable.has(id)) { S.sel.delete(id); dropped++; }
  if (dropped) u.dropped = (u.dropped || 0) + dropped;
  const all = rowsOf(planSel(S.sel), base);
  const shown = sortRows(all.filter(x => match(x, st, f)), st);
  const byId = new Map(all.map(x => [x.id, x]));
  const selRows = [...S.sel].map(id => byId.get(id)).filter(Boolean);
  const selSm = selRows.filter(x => x.result === 'sm'), selMy = selRows.filter(x => x.result === 'my');
  const work = [...new Set(shown.filter(x => x.b.result !== 'sent').map(x => x.id))];   // zbiór roboczy (do zaznaczenia): pasujące do filtrów, bez już przekazanych
  // Braki przy zaznaczeniu idącym do SpeedMail: zaznaczone, które się nie mieszczą (reguła 5 — zostają u nas; sm:batch ich nie przyjmie),
  // zaznaczone ręcznie „do SM” mimo braku (serwer przyjmie, stan zejdzie poniżej zera) i inne, którym zabraknie przez zaznaczenie
  const short = shortInfo(v, selRows, selSm, all);
  u.shortIds = short.ids;
  M = { v, st, all, shown, visible: shown.slice(0, u.limit), selRows, selSm, selMy, short, work };
}

const setSel = ids => { S.sel = new Set(ids); u.dropped = 0; refresh(); };
const clearSel = () => setSel([]);

/** Zmiana zaznaczenia albo liczby narysowanych wierszy: przeliczenie planu i przerysowanie samej listy (bez pobierania, przewinięcie i fokus zostają). */
function refresh() {
  const lv = u.lv;
  if (!lv || !lv.state || !S.d) return;
  const a = document.activeElement, fid = a && a.id && u.root.contains(a) ? a.id : '';
  compute(lv.state);
  if (lv.data) { lv.data.rows = M.visible; lv.data.total = M.shown.length; lv.data.pageSize = Math.max(1, M.shown.length); }
  lv.render();
  paintSel();
  if (fid) { const n = document.getElementById(fid); if (n && n !== document.activeElement) n.focus({ preventScroll: true }); }
}

/** Części poza tabelą niezależne od zaznaczenia (liczone wg decyzji bez zaznaczenia): wartości i liczniki filtrów, zakładki decyzji, komunikaty. */
function paintFilters() {
  const { v, st, all } = M;
  if (u.nr.value.trim() !== st.nr) u.nr.value = st.nr;
  u.dec.value = st.dec; u.stock.value = st.stock; u.pre.value = st.pre; u.cmc.value = st.cmc; u.cmi.value = st.cmi;
  u.cmSec.hidden = v.notesOk === false;
  if (u.range.from.value !== st.from) u.range.from.value = st.from;
  if (u.range.to.value !== st.to) u.range.to.value = st.to;
  u.reason.set(opts(countBy(all, x => x.b.code), k => SM.REASONS[k].label), st.reason);
  u.status.set(opts(countBy(all, x => String(x.statusId)), statusName), st.status);
  u.delivery.set(opts(countBy(all, x => x.delivery), k => k), st.delivery);
  u.pay.set(PAY_FILTERS.map(p => ({ key: p.key, label: p.label, n: all.filter(x => payMatches([p.key], x.r.o.paid, dueOf(x.r.o))).length, tip: p.tip })), st.pay);
  const prodN = new Map();
  for (const x of all) for (const k of x.r.lines || []) prodN.set(k, (prodN.get(k) || 0) + 1);
  u.product.set(opts(prodN, lineName), st.product);
  u.zl.set(opts(countBy(all.filter(x => x.zl), x => x.zl), k => (SM.ZL[k] || { label: k }).label), st.zl);
  if (!u.prefsOn && v.prefs) { u.prefsOn = true; applyPrefs(v.prefs); }

  const nDec = countBy(all, x => x.b.result);
  const seg = (key, label, tip) => el('button', { type: 'button', class: 'chip', id: 'smSeg' + (key || 'All'), 'aria-pressed': String(st.dec === key), title: tip, onclick: () => setQ({ dec: key }) },
    label, el('span', { class: 'ord-n' }, String(key ? nDec.get(key) || 0 : all.length)));
  u.segs.replaceChildren(
    seg('', 'Wszystkie', 'Wszystkie zamówienia w statusach: ' + (v.use.open.concat(v.use.sm ? [v.use.sm] : []).map(statusName).join(', ') || '—') + '. Statusy zmienisz w Ustawieniach.'),
    seg('sm', 'Do SpeedMail', 'Zamówienia, które wg reguł (albo ręcznego oznaczenia) pakuje SpeedMail i na które SpeedMail ma towar — w zwykłej kolejności (od najstarszych), bez uwzględniania zaznaczenia'),
    seg('my', 'Pakujemy sami', 'Zamówienia, które zostają u nas — powód w kolumnie „Dlaczego”. Decyzja w zwykłej kolejności (od najstarszych), bez uwzględniania zaznaczenia'),
    seg('sent', 'Już przekazane', 'Zamówienia zapisane w paczce zleceń, które nie zmieniły jeszcze statusu w Selly'),
    el('span', { class: 'spacer' }),
    S.loading.init ? el('span', { class: 'muted small', id: 'smFresh', role: 'status', title: 'Pokazuję ostatnią kopię, a w tle pobieram świeże dane' }, el('span', { class: 'spinner' }), ' odświeżam…') : null,
    liveCtl().node);
  u.headBox.replaceChildren(...head(v, all));
}

/** Części poza tabelą zależne od zaznaczenia: „Zaznacz: …”, pasek zaznaczenia, okno potwierdzenia. */
function paintSel() {
  const { v, all, shown, selRows, selSm, selMy, short, work } = M;
  // Gotowe zaznaczenia: ZASTĘPUJĄ zaznaczenie wszystkimi zamówieniami z listy o danej decyzji — wg decyzji BEZ zaznaczenia (x.b): zaznaczenie
  // daje zaznaczonym towar pierwsze i zmienia decyzje innych, więc wybór wg decyzji po zaznaczeniu zmieniałby się przy każdym kliknięciu.
  // Liczone z tego samego zbioru roboczego co pole w nagłówku (pasujące do filtrów, bez przekazanych, bez powtórzeń) — liczba przy przycisku = ile zaznaczy
  const inWork = new Set(work), pickOf = dec => [...new Set(shown.filter(x => x.b.result === dec && inWork.has(x.id)).map(x => x.id))];
  const smAll = pickOf('sm'), myAll = pickOf('my');
  u.picks.replaceChildren(
    el('span', { class: 'muted small tip', title: 'Gotowe zaznaczenia: zastępują bieżące zaznaczenie wszystkimi zamówieniami z listy (pasującymi do filtrów) o danej decyzji. Pojedyncze zamówienia zaznaczysz polami wyboru, całą listę — polem w nagłówku tabeli' }, 'Zaznacz:'),
    el('button', { type: 'button', class: 'secondary small', id: 'smPickSm', disabled: !smAll.length,
      title: smAll.length ? 'Zastępuje zaznaczenie: zaznacza wszystkie zamówienia z listy (' + smAll.length + '), które w zwykłej kolejności (od najstarszych, bez uwzględniania zaznaczenia) idą do SpeedMail' : 'Na liście nie ma zamówień „do SpeedMail”',
      onclick: () => setSel(smAll) }, 'wszystkie „do SpeedMail” (' + smAll.length + ')'),
    el('button', { type: 'button', class: 'secondary small', id: 'smPickMy', disabled: !myAll.length,
      title: myAll.length ? 'Zastępuje zaznaczenie: zaznacza wszystkie zamówienia z listy (' + myAll.length + '), które w zwykłej kolejności (od najstarszych, bez uwzględniania zaznaczenia) pakujemy sami. W pasku część z nich może wyjść „do SpeedMail”, bo zaznaczone dostają towar pierwsze' : 'Na liście nie ma zamówień „pakujemy sami”',
      onclick: () => setSel(myAll) }, 'wszystkie „pakujemy sami” (' + myAll.length + ')'),
    el('span', { class: 'spacer' }),
    u.dropped ? el('span', { class: 'muted small tip', id: 'smSelDropped', title: 'Zaznaczenie obejmuje tylko zamówienia pasujące do bieżących filtrów — po zmianie filtrów albo odświeżeniu danych ukryte i już przekazane są odznaczane' },
      'Odznaczono ' + cnt(u.dropped, 'zamówienie ukryte', 'zamówienia ukryte', 'zamówień ukrytych') + ' przez filtry lub odświeżenie.') : null,
    el('span', { class: 'muted small', id: 'smShown', title: 'Ile zamówień pasuje do filtrów / ile jest wszystkich' }, 'Pokazano ' + shown.length + ' z ' + all.length));

  const bar = selBar(v, selRows, selSm, selMy, short, clearSel);
  u.bar.replaceWith(bar); u.bar = bar;
  const box = modal(v);
  u.modalBox.replaceChildren(...(box ? [box] : []));
}

/**
 * Po każdym narysowaniu listy (core/listView.js nie ma na to zaczepu — patrz `above` w makeList): pole „zaznacz wszystkie pasujące” w nagłówku,
 * znacznik „◆ liczone z zaznaczeniem”, wiersz „Pokaż kolejne” (porcje) i id ramki tabeli (przewinięcie przeżywa przerysowanie zakładki).
 */
function afterRender() {
  const table = document.getElementById('smTable');
  if (!table || !M || table.dataset.smDone || !u.lv) return;
  table.dataset.smDone = '1';
  const wrap = table.parentElement, hr = table.tHead && table.tHead.rows[0], body = table.tBodies[0];
  const top = wrap ? wrap.scrollTop : 0;   // dopięcie nagłówka nie może przesunąć przewiniętej tabeli (kotwiczenie przewijania)
  if (wrap) { wrap.id = 'smTableWrap'; wrap.setAttribute('data-keep-scroll', '1'); }
  // bez stronicowania (cała lista to jeden zbiór roboczy) — pasek stron listy jest zbędny; licznik jest w „Pokazano N z M”
  const pg = u.lv.u.results.querySelector('.ord-pager'); if (pg) pg.remove();
  const { work, shown, visible } = M;
  if (hr && hr.cells.length) {
    // Pole w nagłówku = wszystkie zamówienia pasujące do filtrów (cała lista). Gdy wszystkie są zaznaczone, klik = „Wyczyść zaznaczenie” (to samo działanie)
    const nSel = work.filter(id => S.sel.has(id)).length;
    const allCb = el('input', { type: 'checkbox', id: 'smSelAll', 'aria-label': 'Zaznacz wszystkie zamówienia pasujące do filtrów',
      title: work.length ? 'Zaznacza wszystkie zamówienia pasujące do filtrów (' + work.length + ', cała lista), a gdy wszystkie są zaznaczone — czyści zaznaczenie' : 'Brak zamówień do zaznaczenia (już przekazanych nie da się zaznaczyć)' });
    allCb.checked = work.length > 0 && nSel === work.length;
    allCb.indeterminate = nSel > 0 && nSel < work.length;
    allCb.disabled = !work.length;
    allCb.addEventListener('change', () => (nSel === work.length ? clearSel() : setSel(work)));
    hr.cells[0].className = 'c';
    hr.cells[0].replaceChildren(allCb);
    // Znacznik zawsze w nagłówku (niewidoczny bez zaznaczenia) — zaznaczenie nie zmienia wysokości nagłówka ani układu tabeli
    const keys = u.cols.filter(c => u.lv.u.cols.isOn(c.key)).map(c => c.key), sel = S.sel.size > 0;
    const stockTh = hr.cells[keys.indexOf('stock')] || hr.cells[hr.cells.length - 1];
    stockTh.append(el('span', { class: 'sm-selnote tip' + (sel ? ' on' : ''), id: 'smSelNote', 'aria-hidden': sel ? null : 'true', title: 'Liczby i decyzje uwzględniają zaznaczone zamówienia: dostają one towar jako pierwsze (tak policzy go serwer przy przekazaniu), a pozostałe — z tego, co zostanie. Wyczyść zaznaczenie, aby wrócić do zwykłej kolejności (od najstarszych).' }, '◆'));
  }
  if (u.moreObs) { u.moreObs.disconnect(); u.moreObs = null; }
  const more = shown.length - visible.length;
  if (more > 0 && body && hr) {
    const grow = () => { u.limit += CHUNK; refresh(); };
    const moreRow = el('tr', { id: 'smMore' }, el('td', { colspan: String(hr.cells.length), class: 'muted small' }, 'Pokazano ' + visible.length + ' z ' + shown.length + ' — kolejne pojawią się przy przewijaniu. ',
      el('button', { type: 'button', class: 'link', id: 'smMoreBtn', title: 'Dorysuj kolejne zamówienia (zaznaczanie i liczby i tak obejmują całą listę)', onclick: grow }, 'Pokaż kolejne ' + Math.min(CHUNK, more))));
    body.append(moreRow);
    if (typeof IntersectionObserver !== 'undefined') {
      u.moreObs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && moreRow.isConnected) { u.moreObs.disconnect(); grow(); } }, { rootMargin: '600px 0px' });
      u.moreObs.observe(moreRow);
    }
  }
  if (wrap && wrap.scrollTop !== top) wrap.scrollTop = top;
  if (u.refocus) { const n = document.getElementById(u.refocus); u.refocus = ''; if (n && n !== document.activeElement) n.focus({ preventScroll: true }); }
}

export function viewOrders() {
  if (!u) build();
  const v = S.d.v, sig = colSig(v);
  if (!u.lv || u.sig !== sig) {
    if (u.lv) u.lv.stop();
    u.sig = sig; u.lv = makeList(v); u.nav = null;
    u.root.replaceChildren(u.headBox, u.lv.node, u.hint, u.bar, u.modalBox);
  }
  // fokus w liście (pole wyboru) przeżywa przerysowanie zakładki: lista rysuje się chwilę po przepięciu węzłów
  const a = document.activeElement;
  u.refocus = a && a.id && u.lv.u.results.contains(a) ? a.id : '';
  // Wejście / zmiana adresu = stan z adresu (mount); samo przerysowanie zakładki (nowe dane, zapis, okno) = przeliczenie bez ruszania panelu filtrów
  if (u.nav !== S.nav) {
    u.nav = S.nav;
    u.lv.mount(S.query);
    // skróty listy (wspólne rejestruje lista): X, Shift ↓ ↑, A = pasek akcji, W = przekaż
    registerListKeys({ screen: 'speedmail', select: true, bar: 'smBulk', extra: [{ keys: ['w'], label: 'W', desc: 'Przekaż zaznaczone do SpeedMail (otwiera potwierdzenie)', id: 'smSend' }] });
  } else u.lv.reload({ background: true });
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

/** Okno potwierdzenia (zmiana decyzji, przekazanie) i wynik przekazania — zwykłe okno modalne nad stroną, nie w pasku. */
function modal(v) {
  const box = S.dlg && (S.dlg.kind === 'mark' || S.dlg.kind === 'batch') ? dialog(v) : S.lastBatch ? batchDone() : null;
  if (!box) return null;
  box.setAttribute('aria-modal', 'true');
  return el('div', { class: 'sm-modal', id: 'smModal' }, box);
}
