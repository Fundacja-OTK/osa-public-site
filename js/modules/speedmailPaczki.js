// „Wysyłka SpeedMail” → zakładka Paczki zleceń (sekcja 7 specyfikacji): każda przekazana paczka jest zapisana (Zlecenia_SM) —
// plik .xlsx w stałym układzie kolumn do pobrania w każdej chwili, statusy w Selly („Złożone SpeedMail” → „Przyjęte SpeedMail”) z ponowieniem,
// anulowanie zleceń (pojedynczo, zaznaczone albo całe paczki; towar wraca na stan; opcjonalnie od razu zmiana statusu w Selly)
// i świadome ponowne przekazanie (z powodem — blokada duplikatów); raport wysyłek SpeedMail (speedmailImport.js).
// Statusy zleceń (SM.ZL, shared/speedmail.js): przygotowane → pobrane (plik pobrany / skopiowany) → przesłane (oznaczone albo „SpeedMail przyjął”);
// zmienione = zlecenie zaktualizowane po zmianie zamówienia w Selly, tylko przed pobraniem pliku; anulowane.
// Lista paczek i zamówienia otwartej paczki to listy z core/listView.js (sortowanie, filtry, zaznaczanie, karty na telefonie); otwarta paczka = ?paczka=N.
import { el, cnt, flash, canWrite, isOffline, NO_NET } from '../core/ui.js?v=4924194c';
import { listView } from '../core/listView.js?v=4924194c';
import { askConfirm } from '../core/confirm.js?v=4924194c';
import { api } from '../core/client.js?v=4924194c';
import { go } from '../core/router.js?v=4924194c';
import { S, SM, WRITE, STATUS_WRITE, dmy, notice, statusName, needText, freshBar, loadError, skeleton, timeOf, save, reload, runStatus, jobBusy, downloadBatch, copyBatch,
  zlPill, ZL_OPTS, hooks, batchState } from './speedmailKit.js?v=4924194c';
import { shipCard } from './speedmailImport.js?v=4924194c';

const details = new Map();   // nr paczki → { t, v } | { err } | { loading }
const lvs = {};              // listy przeżywają przerysowania zakładki: nowa dopiero po nowych danych
hooks.batchChanged = no => { details.delete(no); };
hooks.overdueRefresh = () => loadOverdue(true);   // po wczytaniu raportu wysyłek (speedmailImport.js)

const noOf = () => { const no = parseInt(S.query.get('paczka'), 10); return no > 0 ? no : 0; };
// Otwarta paczka żyje w adresie obok stanu list (obie listy zakładki dzielą adres, klucze kolumn i filtrów drugiej mają prefiks „o_”)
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

const BATCH_ST = ['przygotowane', 'pobrane', 'przeslane', 'anulowane'];
const bst = b => b.state || SM.batchState(b);   // starszy serwer bez statusu paczki — ta sama reguła po stronie panelu
const stateTip = 'Status zleceń: przygotowane → pobrane (plik pobrany albo skopiowany) → przesłane (oznaczone jako wysłane do SpeedMail albo „SpeedMail przyjął”). ' +
  'Zmienione = zlecenie zaktualizowane po zmianie zamówienia w Selly (tylko przed pobraniem pliku). Anulowane = towar wrócił na stan.';

function batchList(e) {
  return cached('batches', e, () => listView({
    id: 'smBatch', route: '/speedmail/paczki', noun: ['paczka', 'paczki', 'paczek'], search: false, sizes: [100, 200], defaultSize: 100, fresh: false, keys: { screen: 'speedmail' },
    title: 'Przekazane paczki zleceń', extra: EXTRA,
    intro: [el('p', { class: 'muted small', style: 'margin:var(--s1) 0 0' }, 'Każde zamówienie może być tylko w jednej paczce — panel nie pozwoli przekazać go drugi raz przez pomyłkę. Zaznacz paczki, aby anulować ich zlecenia naraz.')],
    filters: [{ key: 'st', label: 'Status zleceń', tip: stateTip, options: BATCH_ST.map(k => [k, SM.ZL[k].label]) }],
    columns: [
      { key: 'no', label: 'Paczka', sort: true, num: true, cls: 'nw', value: b => b.no, tip: 'Numer kolejny paczki zleceń w sezonie — jest też w nazwie pliku',
        cell: b => [el('a', { href: hrefWith(b.no), title: 'Pokaż zamówienia paczki ' + b.ref + ' — statusy, anulowanie zleceń' }, 'nr ' + b.no),
          b.resent ? el('span', { class: 'ord-st warn', title: 'Paczka zawiera zamówienia przekazane ponownie (świadomie, z powodem): ' + b.resent }, 'ponownie') : null,
          b.short ? el('span', { class: 'ord-st warn', title: 'Zamówienia przekazane mimo braku towaru w SpeedMail (ręczna decyzja): ' + b.short }, 'mimo braku') : null] },
      { key: 'day', label: 'Data', sort: true, firstDir: 'desc', cls: 'nw', value: b => b.day, tip: 'Dzień przekazania paczki do SpeedMail', cell: b => el('span', { title: 'Zapisano o ' + timeOf(b.ms) }, dmy(b.day)) },
      { key: 'st', label: 'Status', sort: true, value: b => BATCH_ST.indexOf(bst(b)), tip: stateTip,
        cell: b => [zlPill(bst(b), b.sentMs ? 'Przesłano: ' + dmy(new Date(b.sentMs).toISOString()) : b.fileMs ? 'Plik pobrano: ' + timeOf(b.fileMs) + ' ' + dmy(new Date(b.fileMs).toISOString()) : ''),
          b.changed ? el('span', { class: 'ord-st warn', title: 'Zleceń zaktualizowanych po zmianie zamówienia w Selly: ' + b.changed }, 'zmienione ' + b.changed) : null] },
      { key: 'orders', label: 'Zamówień', sort: true, num: true, value: b => b.orders, tip: 'Ile zamówień jest w paczce (jedno zamówienie = jeden wiersz pliku)', cell: b => String(b.orders) },
      { key: 'cancelled', label: 'Anulowane', sort: true, num: true, value: b => b.cancelled, tip: 'Ile zleceń z tej paczki anulowano po przekazaniu (towar wrócił na stan; w pliku ich nie ma)', cell: b => (b.cancelled ? String(b.cancelled) : '') },
      { key: 'author', label: 'Kto', sort: true, value: b => b.author, tip: 'Kto przekazał paczkę', cell: b => b.author },
      { key: 'file', label: 'Plik', cls: 'nw', tip: 'Plik dla SpeedMail',
        cell: b => el('button', { type: 'button', class: 'ghost small', title: 'Pobierz tabelę zleceń tej paczki (.xlsx) — ilości w opakowaniach SpeedMail, stały układ kolumn. Pierwsze pobranie zmienia status zleceń na „pobrane”.', onclick: () => downloadBatch(b.no) }, 'Pobierz .xlsx') },
    ],
    defaultSort: { key: 'no', dir: 'desc' }, rowId: b => b.no, rowAttrs: b => ({ 'data-no': String(b.no), 'data-zl': bst(b) }), rowClass: b => (noOf() === b.no ? 'sel' : ''),
    local: { match: (b, st) => !st.filters.st || bst(b) === st.filters.st }, load: () => ({ rows: S.list ? S.list.v.batches : [] }),
    select: {
      noun: ['paczka', 'paczki', 'paczek'], label: b => 'paczka nr ' + b.no,
      disabled: b => (bst(b) === 'anulowane' ? 'Wszystkie zlecenia tej paczki są już anulowane' : ''),
      actions: rows => {
        const live = rows.filter(b => bst(b) !== 'anulowane'), n = live.reduce((s, b) => s + Math.max(0, b.orders - b.cancelled), 0);
        const tooMany = live.length > SM.LIMITS.cancelBatches || n > SM.LIMITS.orders;
        return [el('button', { type: 'button', class: 'secondary danger', id: 'smBatchCancelSel', write: WRITE, disabled: !live.length || tooMany || jobBusy(),
          title: tooMany ? 'Naraz najwyżej ' + SM.LIMITS.cancelBatches + ' paczek i ' + SM.LIMITS.orders + ' zleceń — zaznacz mniej' : 'Anuluje wszystkie czynne zlecenia zaznaczonych paczek (' + n + '): towar wraca na stan SpeedMail. Możesz od razu zmienić status zamówień w Selly.',
          onclick: () => openCancel({ batchNos: live.map(b => b.no), count: n, what: cnt(live.length, 'paczki', 'paczek', 'paczek') + ' nr ' + live.map(b => b.no).join(', ') }) },
        'Anuluj zlecenia (' + n + ')…')];
      },
    },
    empty: 'Nie przekazano jeszcze żadnej paczki.', emptyHint: 'Wybierz zamówienia w zakładce Zamówienia i przekaż je do SpeedMail.',
    emptyAction: () => el('a', { href: '#/speedmail/zamowienia?dec=sm', class: 'btn-secondary' }, 'Wybierz zamówienia do SpeedMail →'),
  }));
}

// Alarm „paczka bez raportu wysyłki” (sm:overdue: tylko numery i liczby z tabel sm_*, bez Selly); próg w dniach roboczych jest ustawieniem
const OV = { v: null, loading: false, saving: false, failed: false };
export async function loadOverdue(force) {
  if (OV.loading || ((OV.v || OV.failed) && !force)) return;
  OV.loading = true;
  try { OV.v = await api('sm:overdue', {}); OV.failed = false; } catch (e) { OV.failed = true; /* alarm jest dodatkiem — bez niego zakładka działa */ }
  OV.loading = false;
  S.rerender();
}
async function saveDays(days) {
  if (isOffline()) { flash('error', NO_NET); return; }   // SpeedMail poza kolejką offline
  OV.saving = true; S.rerender();
  try { await api('sm:overdueSave', { days }); flash('', 'Zapisano próg: ' + days + ' dni roboczych'); } catch (e) { flash('error', (e && e.message) || 'Nie udało się zapisać progu.'); }
  OV.saving = false; await loadOverdue(true);
}
function overdueBar() {
  const o = OV.v;
  if (!o) return null;
  const input = el('input', { type: 'number', id: 'smOverdueDays', min: '1', max: '30', step: '1', value: String(o.days), style: 'width:4.5em', 'aria-label': 'Próg w dniach roboczych' });
  const set = el('div', { class: 'muted small', style: 'margin:var(--s1) 0' }, el('label', { title: 'Po ilu dniach roboczych od przekazania paczki do SpeedMail panel zaczyna ostrzegać, że nie wczytano raportu wysyłki albo część zamówień nie została wysłana' },
    el('span', { class: 'tip' }, 'Alarm po (dni robocze): '), input), ' ',
    el('button', { type: 'button', class: 'ghost small', id: 'smOverdueSave', write: WRITE, disabled: OV.saving || null, title: 'Zapisuje próg alarmu (od 1 do 30 dni roboczych)',
      onclick: () => { const d = parseInt(input.value, 10); if (d >= 1 && d <= 30) saveDays(d); else flash('error', 'Próg: liczba dni roboczych od 1 do 30.'); } }, 'Zapisz'));
  const kids = (o.batches || []).length ? [notice('warn', el('div', { id: 'smOverdue' }, el('strong', null, 'Paczki do sprawdzenia: ' + o.batches.length + '. '),
    'Minęło co najmniej ' + o.days + ' dni robocze od przekazania, a brakuje raportu wysyłki albo część zamówień nie została wysłana: ',
    o.batches.slice(0, 12).map((b, i) => [i ? ', ' : '', el('a', { href: '#/speedmail/paczki?paczka=' + b.no, 'data-no': String(b.no),
      title: (b.reason === 'niewyslane' ? 'Wg raportu niewysłanych zamówień: ' + b.notShipped : 'Brak raportu wysyłki dla tej paczki (zamówień: ' + b.orders + ')') + ' — ' + b.workdays + ' dni robocze od przekazania. Otwiera listę zamówień paczki.' }, 'nr ' + b.no)]),
    o.batches.length > 12 ? '…' : '', el('div', { class: 'muted small' }, 'Wczytaj raport niżej (karta „Raport wysyłek SpeedMail”) — paczki z kompletem wysłanych znikną z tej listy.')))] : [];
  return el('div', { id: 'smOverdueBar' }, ...kids, set);
}

export function viewBatches() {
  const no = noOf(), e = S.list, box = el('div', { id: 'smBatches' });
  loadOverdue();
  const err = loadError('list', 'paczki zleceń');
  if (err) box.append(err);
  const ob = overdueBar();
  if (ob) box.append(ob);
  if (S.dlg && (S.dlg.kind === 'cancel' || S.dlg.kind === 'resend')) box.append(el('div', { class: 'sm-modal', id: 'smModal' }, dialog()));
  if (no) box.append(detail(no));
  if (!e) { if (!err) box.append(skeleton(5)); box.append(shipCard()); return box; }
  const lv = batchList(e);
  box.append(el('div', { class: 'toolbar', style: 'margin-top:0' }, el('span', { class: 'spacer' }), freshBar('list')), lv.node);
  lv.mount(S.query);
  box.append(shipCard());
  return box;
}

function ordersList(no, d) {
  const { orders, batch } = d.v, locked = batch.fileMs > 0 || batch.sentMs > 0;
  return cached('orders', d, () => listView({
    id: 'smBatchOrders', route: '/speedmail/paczki', noun: ['zamówienie', 'zamówienia', 'zamówień'], search: false, sizes: [200], defaultSize: 200, fresh: false, keys: false, extra: EXTRA,
    filters: [{ key: 'o_st', label: 'Status zlecenia', tip: stateTip, options: ZL_OPTS }],
    columns: [
      { key: 'o_num', label: 'Zamówienie', sort: true, cls: 'nw', value: o => o.orderNumber, tip: 'Numer zamówienia — link do karty zamówienia',
        cell: o => el('a', { href: '#/zamowienia/' + encodeURIComponent(o.orderId), title: 'Otwórz kartę zamówienia ' + o.orderNumber }, o.orderNumber) },
      { key: 'o_date', label: 'Data', sort: true, cls: 'nw', value: o => o.date, tip: 'Data złożenia zamówienia', cell: o => dmy(o.date) },
      { key: 'o_zl', label: 'Zlecenie', sort: true, value: o => Object.keys(SM.ZL).indexOf(o.state), tip: stateTip,
        cell: o => [zlPill(o.state || 'przygotowane'), o.drift ? el('span', { class: 'ord-st warn sm-drift', title: 'Zamówienie zmieniło się w Selly po przekazaniu — teraz: ' + (needText(o.needNow) || 'brak produktów SpeedMail') +
          (o.driftBad ? '. Ma teraz produkt spoza listy SpeedMail — anuluj zlecenie.' : locked ? '. Plik paczki już pobrano — anuluj zlecenie i przekaż zamówienie ponownie.' : '. Zaznacz i wybierz „Zaktualizuj zlecenia”.') }, '⚠ zmiana w Selly') : null] },
      { key: 'o_status', label: 'Status w Selly', sort: true, value: o => (o.statusId ? statusName(o.statusId) : ''), tip: 'Obecny status zamówienia w Selly', cell: o => (o.statusId ? statusName(o.statusId) : '—') },
      { key: 'o_need', label: 'Produkty SpeedMail', sort: true, value: o => needText(o.need), tip: 'Zamówienie przeliczone na produkty SpeedMail (zestawy rozbite), w sztukach — tak jak w zleceniu', cell: o => needText(o.need) },
      { key: 'o_note', label: 'Uwagi', sort: true, value: o => o.note || '', tip: 'Czy zamówienie przekazano ręcznie, mimo braku towaru albo ponownie',
        cell: o => [o.manual ? 'decyzja ręczna' : '', o.short ? 'mimo braku towaru' : '', o.note ? 'ponownie: ' + o.note : ''].filter(Boolean).join(' · ') },
      { key: 'o_act', label: 'Akcja', cls: 'nw', tip: 'Anulowanie zlecenia zwraca towar na stan; ponowne przekazanie tworzy nową paczkę',
        cell: o => (o.cancelled
          ? el('button', { type: 'button', class: 'ghost small', write: WRITE, title: 'Przekaż to zamówienie do SpeedMail jeszcze raz (nowa paczka) — wymaga podania powodu', onclick: () => { S.dlg = { kind: 'resend', orderId: o.orderId, num: o.orderNumber, no }; S.rerender(); } }, 'Przekaż ponownie…')
          : el('button', { type: 'button', class: 'ghost small', write: WRITE, title: 'Zamówienie wycofane po przekazaniu: towar wraca na stan SpeedMail (korekta „anulowanie zlecenia”), zamówienie znika z pliku', onclick: () => openCancel({ orderIds: [o.orderId], count: 1, what: 'zamówienia ' + o.orderNumber, no, numOf: new Map([[o.orderId, o.orderNumber]]) }) }, 'Anuluj zlecenie…')) },
    ],
    defaultSort: { key: 'o_date', dir: 'asc' }, rowId: o => o.orderId, rowAttrs: o => ({ 'data-id': o.orderId, 'data-zl': o.state || '' }), rowClass: o => (o.cancelled ? 'muted' : ''),
    local: { match: (o, st) => !st.filters.o_st || (o.state || 'przygotowane') === st.filters.o_st }, load: () => ({ rows: orders }), empty: 'Paczka nie zawiera zamówień.',
    select: {
      noun: ['zamówienie', 'zamówienia', 'zamówień'], label: o => 'zamówienie ' + o.orderNumber,
      disabled: o => (o.cancelled ? 'Zlecenie już anulowane' : ''),
      actions: rows => {
        const live = rows.filter(o => !o.cancelled), drift = live.filter(o => o.drift && !o.driftBad);
        const numOf = new Map(live.map(o => [o.orderId, o.orderNumber]));
        return [
          !locked && drift.length ? el('button', { type: 'button', class: 'secondary', id: 'smOrdUpdate', write: WRITE, disabled: jobBusy(),
            title: 'Przelicza zlecenia zaznaczonych zamówień, które zmieniły się w Selly (' + drift.length + '), i zmienia ich status na „zmienione”. Możliwe tylko przed pobraniem pliku paczki.',
            onclick: () => updateOrders(no, drift) }, 'Zaktualizuj zlecenia (' + drift.length + ')') : null,
          el('button', { type: 'button', class: 'secondary danger', id: 'smOrdCancelSel', write: WRITE, disabled: !live.length || jobBusy(),
            title: 'Anuluje zlecenia zaznaczonych zamówień (' + live.length + '): towar wraca na stan SpeedMail, zamówienia znikają z pliku. Możesz od razu zmienić ich status w Selly.',
            onclick: () => openCancel({ orderIds: live.map(o => o.orderId), count: live.length, what: cnt(live.length, 'zamówienia', 'zamówień', 'zamówień') + ' z paczki nr ' + no, no, numOf }) },
          'Anuluj zlecenia (' + live.length + ')…')];
      },
    },
  }));
}

function detail(no) {
  const d = details.get(no);
  if (!d || (!d.v && !d.loading && !d.err)) { fetchBatch(no); return skeleton(4); }
  if (!d.v) return d.err ? notice('error', d.err, ' ', el('button', { type: 'button', class: 'secondary', onclick: () => fetchBatch(no, true) }, 'Spróbuj ponownie')) : skeleton(4);
  const { batch, orders } = d.v, use = S.d.v.use;
  for (const o of orders) if (!o.state) o.state = SM.zlState(o, batch);   // starszy serwer bez statusu zleceń — ta sama reguła po stronie panelu
  const act = orders.filter(o => !o.cancelled), locked = batch.fileMs > 0 || batch.sentMs > 0;
  const toSm = use.sm ? act.filter(o => use.open.includes(o.statusId)) : [];
  const toAcc = use.acc ? act.filter(o => o.statusId && o.statusId !== use.acc && (o.statusId === use.sm || use.open.includes(o.statusId))) : [];
  const drift = act.filter(o => o.drift);
  const numOf = new Map(orders.map(o => [o.orderId, o.orderNumber]));
  const setSt = async (list, target, title, question, then) => {
    if (!await askConfirm(question)) return;
    runStatus({ ids: list.map(o => o.orderId), target, title, numOf, then: () => { if (then) then(); fetchBatch(no, true); } });
  };
  const state = batch.sentMs ? 'przeslane' : batch.fileMs ? 'pobrane' : act.length ? 'przygotowane' : 'anulowane';
  const lv = ordersList(no, d);
  const card = el('div', { class: 'card', id: 'smBatch' },
    el('div', { class: 'toolbar', style: 'margin-top:0' }, el('h3', { style: 'margin:0' }, 'Paczka zleceń nr ' + batch.no), zlPill(state),
      el('span', { class: 'muted small' }, batch.ref + ' · ' + dmy(batch.day) + ' · ' + batch.author), el('span', { class: 'spacer' }),
      d.loading ? el('span', { class: 'muted small', role: 'status' }, el('span', { class: 'spinner' }), ' odświeżam…') : null,
      el('button', { type: 'button', class: 'ghost small', title: 'Pobierz ponownie statusy zamówień tej paczki', onclick: () => fetchBatch(no, true) }, '↻ Odśwież'),
      el('a', { href: hrefWith(0), class: 'btn-secondary', title: 'Zamknij szczegóły paczki' }, 'Zamknij')),
    d.err ? notice('error', d.err) : null,
    drift.length ? notice('warn', cnt(drift.length, 'zamówienie zmieniło', 'zamówienia zmieniły', 'zamówień zmieniło') + ' się w Selly po przekazaniu (inne produkty lub ilości niż w zleceniu). ',
      locked ? 'Plik paczki już pobrano, więc zleceń nie można zmienić — anuluj je i przekaż zamówienia ponownie.' : 'Zaznacz je na liście i wybierz „Zaktualizuj zlecenia” (status „zmienione”) albo anuluj.') : null,
    el('div', { class: 'ord-actions' },
      el('button', { type: 'button', class: 'secondary', title: 'Kopiuje tę samą tabelę do schowka (do wklejenia w Excelu). Zmienia status zleceń na „pobrane”.', onclick: () => copyBatch(no) }, 'Kopiuj tabelę'),
      toSm.length ? el('button', { type: 'button', class: 'secondary', id: 'smBatchSm', write: STATUS_WRITE, disabled: jobBusy(), title: 'Te zamówienia są w paczce, ale w Selly mają jeszcze poprzedni status (zmiana się nie udała albo została przerwana)',
        onclick: () => setSt(toSm, use.sm, 'Paczka nr ' + no, 'Zmienić w Selly status ' + cnt(toSm.length, 'zamówienia', 'zamówień', 'zamówień') + ' na „' + statusName(use.sm) + '”?') }, 'Dokończ: ustaw „' + statusName(use.sm) + '” (' + toSm.length + ')') : null,
      use.acc ? el('button', { type: 'button', class: 'secondary', id: 'smBatchAcc', write: STATUS_WRITE, disabled: !toAcc.length || jobBusy(),
        title: toAcc.length ? 'Gdy SpeedMail potwierdzi przyjęcie zleceń: zmienia w Selly status zamówień tej paczki na „' + statusName(use.acc) + '” (i status zleceń na „przesłane”)' : 'Wszystkie zamówienia paczki mają już ten status (albo inny, późniejszy)',
        onclick: () => setSt(toAcc, use.acc, 'Paczka nr ' + no + ' — SpeedMail przyjął', 'SpeedMail przyjął paczkę? Zmienić w Selly status ' + cnt(toAcc.length, 'zamówienia', 'zamówień', 'zamówień') + ' na „' + statusName(use.acc) + '”?', () => batchState(no, 'przeslane', true)) },
      'SpeedMail przyjął → „' + statusName(use.acc) + '”' + (toAcc.length ? ' (' + toAcc.length + ')' : '')) : null,
      !batch.sentMs && act.length ? el('button', { type: 'button', class: 'secondary', id: 'smBatchSent', write: WRITE, disabled: jobBusy(),
        title: 'Zaznacz, że plik tej paczki wysłano do SpeedMail (status zleceń „przesłane”). Potem zlecenia można już tylko anulować.',
        onclick: async () => { if (await askConfirm('Oznaczyć paczkę nr ' + no + ' jako przesłaną do SpeedMail?')) { if (await batchState(no, 'przeslane')) flash('', 'Paczka nr ' + no + ': przesłane do SpeedMail'); } } }, 'Oznacz: przesłane do SpeedMail') : null,
      act.length ? el('button', { type: 'button', class: 'secondary danger', id: 'smBatchCancelAll', write: WRITE, disabled: jobBusy(),
        title: 'Anuluje wszystkie czynne zlecenia tej paczki (' + act.length + '): towar wraca na stan SpeedMail. Możesz od razu zmienić status zamówień w Selly.',
        onclick: () => openCancel({ batchNos: [no], count: act.length, what: 'całej paczki nr ' + no, no, numOf }) }, 'Anuluj całą paczkę…') : null,
      el('button', { type: 'button', class: 'primary', id: 'smBatchFile', title: 'Tabela zleceń: jeden wiersz = jedno zamówienie, produkty w kolumnach, ilości w opakowaniach SpeedMail. Zawsze ten sam układ kolumn. Pierwsze pobranie zmienia status zleceń na „pobrane”.', onclick: () => downloadBatch(no) }, 'Pobierz plik dla SpeedMail (.xlsx)')),
    lv.node);
  lv.mount(S.query);
  return card;
}

/** Otwiera okno anulowania: { orderIds | batchNos, count, what, no?, numOf? }. */
function openCancel(x) { S.dlg = { kind: 'cancel', ...x }; S.rerender(); }

function dialog() {
  const d = S.dlg, cancel = d.kind === 'cancel', close = () => { S.dlg = null; S.rerender(); };
  const noteIn = el('input', { type: 'text', id: 'smDlgNote', maxlength: '200', style: 'width:100%', placeholder: cancel ? 'Powód (opcjonalnie), np. „klient zrezygnował”' : 'Powód ponownego przekazania', 'aria-label': 'Powód' });
  if (!cancel) {
    return el('div', { class: 'card ord-dialog', id: 'smDlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Ponowne przekazanie' },
      el('h3', null, 'Przekazać ponownie zamówienie ' + d.num + '?'),
      el('p', { class: 'muted small' }, 'Powstanie nowa paczka zleceń z tym jednym zamówieniem, a stan SpeedMail zmniejszy się drugi raz. Rób to tylko, gdy SpeedMail na pewno nie realizuje wcześniejszego zlecenia.'),
      noteIn,
      el('div', { class: 'ord-actions' },
        el('button', { type: 'button', class: 'secondary', id: 'smDlgCancel', onclick: close }, 'Nie, zostaw'),
        el('button', { type: 'button', class: 'primary', id: 'smDlgOk', disabled: jobBusy(), onclick: async () => {
          const text = noteIn.value.trim();
          if (!text) { noteIn.focus(); return; }
          const r = await save('sm:batch', { orderIds: [d.orderId], resend: [d.orderId], resendNote: text });
          S.dlg = null;
          if (!r) { S.rerender(); return; }
          details.delete(d.no);
          await reload('init', 'list');
          flash('', 'Zapisano paczkę nr ' + r.no); go('/speedmail/paczki?paczka=' + r.no);
        } }, 'Przekaż ponownie')));
  }
  // Anulowanie: opcjonalnie od razu zmiana statusu w Selly (domyślnie wyłączona) — istniejącą zmianą statusu porcjami (orders:setStatus, limity i budżet Selly)
  const use = S.d.v.use, stCan = canWrite(STATUS_WRITE);
  const stSel = el('select', { id: 'smDlgStatus', 'aria-label': 'Nowy status zamówień w Selly', disabled: true, title: 'Status, który dostaną zamówienia w Selly po anulowaniu zleceń' },
    S.d.v.statuses.map(s => el('option', { value: s.id, selected: String(s.id) === String(use.otk || '') || null }, s.name)));
  const stOn = el('input', { type: 'checkbox', id: 'smDlgStatusOn', disabled: !stCan || null,
    title: stCan ? 'Po anulowaniu zmień też status tych zamówień w Selly (porcjami, z postępem i ponowieniem nieudanych)' : 'Zmiana statusu wymaga prawa zmian w sekcji Zamówienia albo Przesyłki' });
  stOn.addEventListener('change', () => { stSel.disabled = !stOn.checked; });
  return el('div', { class: 'card ord-dialog', id: 'smDlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Anulowanie zleceń' },
    el('h3', null, 'Anulować ' + (d.count === 1 && d.orderIds ? 'zlecenie ' : cnt(d.count, 'zlecenie', 'zlecenia', 'zleceń') + ' ') + d.what + '?'),
    el('p', { class: 'muted small' }, 'Towar wróci na stan SpeedMail (korekta „anulowanie zlecenia”), a ' + (d.count === 1 ? 'zamówienie zniknie' : 'zamówienia znikną') + ' z pliku paczki. ' +
      'Jeśli plik już wysłano, powiadom SpeedMail. Zamówienie wróci na listę „Zamówienia” — ponowne przekazanie wymaga podania powodu.'),
    noteIn,
    el('label', { class: 'check sm-dlg-st', title: stOn.title }, stOn, ' Zmień też status ' + (d.count === 1 ? 'zamówienia' : 'zamówień') + ' w Selly na: '), stSel,
    el('div', { class: 'ord-actions' },
      el('button', { type: 'button', class: 'secondary', id: 'smDlgCancel', onclick: close }, 'Nie, zostaw'),
      el('button', { type: 'button', class: 'primary danger', id: 'smDlgOk', disabled: jobBusy(), onclick: async () => {
        const text = noteIn.value.trim(), target = stOn.checked ? stSel.value : '';
        const p = d.batchNos ? { batchNos: d.batchNos, note: text, confirm: true } : d.orderIds.length === 1 ? { orderId: d.orderIds[0], note: text } : { orderIds: d.orderIds, note: text, confirm: true };
        const r = await save('sm:cancel', p, x => 'Anulowano: ' + cnt(x.cancelled || 1, 'zlecenie', 'zlecenia', 'zleceń') + ' — towar wrócił na stan');
        S.dlg = null;
        if (!r) { S.rerender(); return; }
        const ids = r.orderIds || [r.orderId];
        details.clear();
        for (const k of ['batches', 'orders']) if (lvs[k]) lvs[k].lv.clearSelection();
        await reload('init', 'list');
        if (target && ids.length) runStatus({ ids, target, title: 'Anulowane zlecenia SpeedMail', numOf: d.numOf || null });
      } }, 'Anuluj ' + (d.count === 1 ? 'zlecenie' : 'zlecenia'))));
}

async function updateOrders(no, rows) {
  const r = await save('sm:update', { orderIds: rows.map(o => o.orderId) }, x => (x.updated ? 'Zaktualizowano zlecenia: ' + x.updated : 'Zlecenia są już zgodne z zamówieniami'));
  if (!r) return;
  if (lvs.orders) lvs.orders.lv.clearSelection();
  details.delete(no);
  await reload('init', 'list');
}

