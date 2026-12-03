// „Wysyłka SpeedMail” → zakładka Paczki zleceń (sekcja 7 specyfikacji): każda przekazana paczka jest zapisana (Zlecenia_SM) —
// plik .xlsx w stałym układzie kolumn do pobrania w każdej chwili, statusy w Selly („Złożone SpeedMail” → „Przyjęte SpeedMail”) z ponowieniem,
// anulowanie zlecenia (towar wraca na stan) i świadome ponowne przekazanie (z powodem — blokada duplikatów); raport wysyłek SpeedMail (speedmailImport.js).
// Lista paczek i zamówienia otwartej paczki to listy z core/listView.js (sortowanie, karty na telefonie); otwarta paczka = ?paczka=N w adresie.
import { el, cnt, flash } from '../core/ui.js?v=4ad3f2a';
import { listView } from '../core/listView.js?v=4ad3f2a';
import { askConfirm } from '../core/confirm.js?v=4ad3f2a';
import { api } from '../core/client.js?v=4ad3f2a';
import { go } from '../core/router.js?v=4ad3f2a';
import { S, WRITE, STATUS_WRITE, dmy, notice, statusName, needText, freshBar, loadError, skeleton, timeOf, save, reload, runStatus, jobBusy, downloadBatch, copyBatch } from './speedmailKit.js?v=4ad3f2a';
import { shipCard } from './speedmailImport.js?v=4ad3f2a';

const details = new Map();   // nr paczki → { t, v } | { err } | { loading }
const lvs = {};              // listy przeżywają przerysowania zakładki: nowa dopiero po nowych danych

const noOf = () => { const no = parseInt(S.query.get('paczka'), 10); return no > 0 ? no : 0; };
// Otwarta paczka żyje w adresie obok stanu list (obie listy zakładki dzielą adres, klucze kolumn drugiej mają prefiks „o_”)
const EXTRA = { read: get => ({ no: parseInt(get('paczka'), 10) || 0 }), write: (st, p) => { if (st.no) p.set('paczka', String(st.no)); }, clear: {}, active: () => 0 };
function hrefWith(no) {
  const sp = new URLSearchParams(S.query.toString());
  if (no) sp.set('paczka', String(no)); else sp.delete('paczka');
  const s = sp.toString();
  return '#/speedmail/paczki' + (s ? '?' + s : '');
}
function cached(name, dep, make) {
  const c = lvs[name];
  if (c && c.dep === dep) return c.lv;
  if (c) c.lv.stop();
  const lv = make();
  lvs[name] = { dep, lv };
  return lv;
}

async function fetchBatch(no, force) {
  const cur = details.get(no);
  if (cur && (cur.loading || (!force && cur.v))) return;
  details.set(no, { ...(cur || {}), loading: true, err: '' });
  try { details.set(no, { t: Date.now(), v: await api('sm:get', { no }) }); } catch (e) { details.set(no, { ...(cur || {}), loading: false, err: (e && e.message) || 'Nie udało się pobrać paczki.' }); }
  S.rerender();
}

function batchList(e) {
  return cached('batches', e, () => listView({
    id: 'smBatch', route: '/speedmail/paczki', noun: ['paczka', 'paczki', 'paczek'], search: false, sizes: [100, 200], defaultSize: 100, fresh: false, keys: { screen: 'speedmail' },
    title: 'Przekazane paczki zleceń', extra: EXTRA,
    intro: [el('p', { class: 'muted small', style: 'margin:var(--s1) 0 0' }, 'Każde zamówienie może być tylko w jednej paczce — panel nie pozwoli przekazać go drugi raz przez pomyłkę.')],
    columns: [
      { key: 'no', label: 'Paczka', sort: true, num: true, cls: 'nw', value: b => b.no, tip: 'Numer kolejny paczki zleceń w sezonie — jest też w nazwie pliku',
        cell: b => [el('a', { href: hrefWith(b.no), title: 'Pokaż zamówienia paczki ' + b.ref + ' — statusy, anulowanie zlecenia' }, 'nr ' + b.no),
          b.resent ? el('span', { class: 'ord-st warn', title: 'Paczka zawiera zamówienia przekazane ponownie (świadomie, z powodem): ' + b.resent }, 'ponownie') : null,
          b.short ? el('span', { class: 'ord-st warn', title: 'Zamówienia przekazane mimo braku towaru w SpeedMail (ręczna decyzja): ' + b.short }, 'mimo braku') : null] },
      { key: 'day', label: 'Data', sort: true, firstDir: 'desc', cls: 'nw', value: b => b.day, tip: 'Dzień przekazania paczki do SpeedMail', cell: b => el('span', { title: 'Zapisano o ' + timeOf(b.ms) }, dmy(b.day)) },
      { key: 'orders', label: 'Zamówień', sort: true, num: true, value: b => b.orders, tip: 'Ile zamówień jest w paczce (jedno zamówienie = jeden wiersz pliku)', cell: b => String(b.orders) },
      { key: 'cancelled', label: 'Anulowane', sort: true, num: true, value: b => b.cancelled, tip: 'Ile zleceń z tej paczki anulowano po przekazaniu (towar wrócił na stan; w pliku ich nie ma)', cell: b => (b.cancelled ? String(b.cancelled) : '') },
      { key: 'author', label: 'Kto', sort: true, value: b => b.author, tip: 'Kto przekazał paczkę', cell: b => b.author },
      { key: 'file', label: 'Plik', cls: 'nw', tip: 'Plik dla SpeedMail',
        cell: b => el('button', { type: 'button', class: 'ghost small', title: 'Pobierz tabelę zleceń tej paczki (.xlsx) — ilości w opakowaniach SpeedMail, stały układ kolumn', onclick: () => downloadBatch(b.no) }, 'Pobierz .xlsx') },
    ],
    defaultSort: { key: 'no', dir: 'desc' }, rowId: b => b.no, rowAttrs: b => ({ 'data-no': String(b.no) }), rowClass: b => (noOf() === b.no ? 'sel' : ''),
    local: {}, load: () => ({ rows: S.list ? S.list.v.batches : [] }),
    empty: 'Nie przekazano jeszcze żadnej paczki.', emptyHint: 'Wybierz zamówienia w zakładce Zamówienia i przekaż je do SpeedMail.',
    emptyAction: () => el('a', { href: '#/speedmail/zamowienia?dec=sm', class: 'btn-secondary' }, 'Wybierz zamówienia do SpeedMail →'),
  }));
}

export function viewBatches() {
  const no = noOf(), e = S.list, box = el('div', { id: 'smBatches' });
  const err = loadError('list', 'paczki zleceń');
  if (err) box.append(err);
  if (S.dlg && (S.dlg.kind === 'cancel' || S.dlg.kind === 'resend')) box.append(dialog());
  if (no) box.append(detail(no));
  if (!e) { if (!err) box.append(skeleton(5)); box.append(shipCard()); return box; }
  const lv = batchList(e);
  box.append(el('div', { class: 'toolbar', style: 'margin-top:0' }, el('span', { class: 'spacer' }), freshBar('list')), lv.node);
  lv.mount(S.query);
  box.append(shipCard());
  return box;
}

function ordersList(no, d) {
  const { orders } = d.v;
  return cached('orders', d, () => listView({
    id: 'smBatchOrders', route: '/speedmail/paczki', noun: ['zamówienie', 'zamówienia', 'zamówień'], search: false, sizes: [200], defaultSize: 200, fresh: false, keys: false, extra: EXTRA,
    columns: [
      { key: 'o_num', label: 'Zamówienie', sort: true, cls: 'nw', value: o => o.orderNumber, tip: 'Numer zamówienia — link do karty zamówienia',
        cell: o => el('a', { href: '#/zamowienia/' + encodeURIComponent(o.orderId), title: 'Otwórz kartę zamówienia ' + o.orderNumber }, o.orderNumber) },
      { key: 'o_date', label: 'Data', sort: true, cls: 'nw', value: o => o.date, tip: 'Data złożenia zamówienia', cell: o => dmy(o.date) },
      { key: 'o_status', label: 'Status w Selly', sort: true, value: o => (o.statusId ? statusName(o.statusId) : ''), tip: 'Obecny status zamówienia w Selly', cell: o => (o.statusId ? statusName(o.statusId) : '—') },
      { key: 'o_need', label: 'Produkty SpeedMail', sort: true, value: o => needText(o.need), tip: 'Zamówienie przeliczone na produkty SpeedMail (zestawy rozbite), w sztukach', cell: o => needText(o.need) },
      { key: 'o_note', label: 'Uwagi', sort: true, value: o => o.note || '', tip: 'Czy zamówienie przekazano ręcznie, mimo braku towaru albo ponownie',
        cell: o => [o.cancelled ? 'zlecenie anulowane' : '', o.manual ? 'decyzja ręczna' : '', o.short ? 'mimo braku towaru' : '', o.note ? 'ponownie: ' + o.note : ''].filter(Boolean).join(' · ') },
      { key: 'o_act', label: 'Zlecenie', cls: 'nw', tip: 'Anulowanie zlecenia zwraca towar na stan; ponowne przekazanie tworzy nową paczkę',
        cell: o => (o.cancelled
          ? el('button', { type: 'button', class: 'ghost small', write: WRITE, title: 'Przekaż to zamówienie do SpeedMail jeszcze raz (nowa paczka) — wymaga podania powodu', onclick: () => { S.dlg = { kind: 'resend', orderId: o.orderId, num: o.orderNumber, no }; S.rerender(); } }, 'Przekaż ponownie…')
          : el('button', { type: 'button', class: 'ghost small', write: WRITE, title: 'Zamówienie wycofane po przekazaniu: towar wraca na stan SpeedMail (korekta „anulowanie zlecenia”), zamówienie znika z pliku', onclick: () => { S.dlg = { kind: 'cancel', orderId: o.orderId, num: o.orderNumber, no }; S.rerender(); } }, 'Anuluj zlecenie…')) },
    ],
    defaultSort: { key: 'o_date', dir: 'asc' }, rowId: o => o.orderId, rowAttrs: o => ({ 'data-id': o.orderId }), rowClass: o => (o.cancelled ? 'muted' : ''),
    local: {}, load: () => ({ rows: orders }), empty: 'Paczka nie zawiera zamówień.',
  }));
}

function detail(no) {
  const d = details.get(no);
  if (!d || (!d.v && !d.loading && !d.err)) { fetchBatch(no); return skeleton(4); }
  if (!d.v) return d.err ? notice('error', d.err, ' ', el('button', { type: 'button', class: 'secondary', onclick: () => fetchBatch(no, true) }, 'Spróbuj ponownie')) : skeleton(4);
  const { batch, orders } = d.v, use = S.d.v.use;
  const act = orders.filter(o => !o.cancelled);
  const toSm = use.sm ? act.filter(o => use.open.includes(o.statusId)) : [];
  const toAcc = use.acc ? act.filter(o => o.statusId && o.statusId !== use.acc && (o.statusId === use.sm || use.open.includes(o.statusId))) : [];
  const numOf = new Map(orders.map(o => [o.orderId, o.orderNumber]));
  const setSt = async (list, target, title, question) => {
    if (!await askConfirm(question)) return;
    runStatus({ ids: list.map(o => o.orderId), target, title, numOf, then: () => fetchBatch(no, true) });
  };
  const lv = ordersList(no, d);
  const card = el('div', { class: 'card', id: 'smBatch' },
    el('div', { class: 'toolbar', style: 'margin-top:0' }, el('h3', { style: 'margin:0' }, 'Paczka zleceń nr ' + batch.no),
      el('span', { class: 'muted small' }, batch.ref + ' · ' + dmy(batch.day) + ' · ' + batch.author), el('span', { class: 'spacer' }),
      d.loading ? el('span', { class: 'muted small', role: 'status' }, el('span', { class: 'spinner' }), ' odświeżam…') : null,
      el('button', { type: 'button', class: 'ghost small', title: 'Pobierz ponownie statusy zamówień tej paczki', onclick: () => fetchBatch(no, true) }, '↻ Odśwież'),
      el('a', { href: hrefWith(0), class: 'btn-secondary', title: 'Zamknij szczegóły paczki' }, 'Zamknij')),
    d.err ? notice('error', d.err) : null,
    el('div', { class: 'ord-actions' },
      el('button', { type: 'button', class: 'secondary', title: 'Kopiuje tę samą tabelę do schowka (do wklejenia w Excelu)', onclick: () => copyBatch(no) }, 'Kopiuj tabelę'),
      toSm.length ? el('button', { type: 'button', class: 'secondary', id: 'smBatchSm', write: STATUS_WRITE, disabled: jobBusy(), title: 'Te zamówienia są w paczce, ale w Selly mają jeszcze poprzedni status (zmiana się nie udała albo została przerwana)',
        onclick: () => setSt(toSm, use.sm, 'Paczka nr ' + no, 'Zmienić w Selly status ' + cnt(toSm.length, 'zamówienia', 'zamówień', 'zamówień') + ' na „' + statusName(use.sm) + '”?') }, 'Dokończ: ustaw „' + statusName(use.sm) + '” (' + toSm.length + ')') : null,
      use.acc ? el('button', { type: 'button', class: 'secondary', id: 'smBatchAcc', write: STATUS_WRITE, disabled: !toAcc.length || jobBusy(),
        title: toAcc.length ? 'Gdy SpeedMail potwierdzi przyjęcie zleceń: zmienia w Selly status zamówień tej paczki na „' + statusName(use.acc) + '”' : 'Wszystkie zamówienia paczki mają już ten status (albo inny, późniejszy)',
        onclick: () => setSt(toAcc, use.acc, 'Paczka nr ' + no + ' — SpeedMail przyjął', 'SpeedMail przyjął paczkę? Zmienić w Selly status ' + cnt(toAcc.length, 'zamówienia', 'zamówień', 'zamówień') + ' na „' + statusName(use.acc) + '”?') },
      'SpeedMail przyjął → „' + statusName(use.acc) + '”' + (toAcc.length ? ' (' + toAcc.length + ')' : '')) : null,
      el('button', { type: 'button', class: 'primary', id: 'smBatchFile', title: 'Tabela zleceń: jeden wiersz = jedno zamówienie, produkty w kolumnach, ilości w opakowaniach SpeedMail. Zawsze ten sam układ kolumn.', onclick: () => downloadBatch(no) }, 'Pobierz plik dla SpeedMail (.xlsx)')),
    lv.node);
  lv.mount(S.query);
  return card;
}

function dialog() {
  const d = S.dlg, cancel = d.kind === 'cancel', close = () => { S.dlg = null; S.rerender(); };
  const noteIn = el('input', { type: 'text', id: 'smDlgNote', maxlength: '200', style: 'width:100%', placeholder: cancel ? 'Powód (opcjonalnie), np. „klient zrezygnował”' : 'Powód ponownego przekazania', 'aria-label': 'Powód' });
  return el('div', { class: 'card ord-dialog', id: 'smDlg', role: 'dialog', 'aria-label': cancel ? 'Anulowanie zlecenia' : 'Ponowne przekazanie' },
    el('h3', null, (cancel ? 'Anulować zlecenie zamówienia ' : 'Przekazać ponownie zamówienie ') + d.num + '?'),
    el('p', { class: 'muted small' }, cancel ? 'Towar tego zamówienia wróci na stan SpeedMail, a zamówienie zniknie z pliku paczki nr ' + d.no + '. Statusu w Selly panel nie zmienia — ustaw go w karcie zamówienia.'
      : 'Powstanie nowa paczka zleceń z tym jednym zamówieniem, a stan SpeedMail zmniejszy się drugi raz. Rób to tylko, gdy SpeedMail na pewno nie realizuje wcześniejszego zlecenia.'),
    noteIn,
    el('div', { class: 'ord-actions' },
      el('button', { type: 'button', class: 'secondary', id: 'smDlgCancel', onclick: close }, 'Nie, zostaw'),
      el('button', { type: 'button', class: 'primary', id: 'smDlgOk', disabled: jobBusy(), onclick: async () => {
        const text = noteIn.value.trim();
        if (!cancel && !text) { noteIn.focus(); return; }
        const r = cancel ? await save('sm:cancel', { orderId: d.orderId, note: text }, 'Anulowano zlecenie — towar wrócił na stan') : await save('sm:batch', { orderIds: [d.orderId], resend: [d.orderId], resendNote: text });
        S.dlg = null;
        if (!r) { S.rerender(); return; }
        details.delete(d.no);
        await reload('init', 'list');
        if (!cancel) { flash('', 'Zapisano paczkę nr ' + r.no); go('/speedmail/paczki?paczka=' + r.no); }
      } }, cancel ? 'Anuluj zlecenie' : 'Przekaż ponownie')));
}

/** Po zapisaniu nowej paczki szczegóły są nieaktualne — pobierz je przy następnym otwarciu. */
export const forgetBatches = () => details.clear();
