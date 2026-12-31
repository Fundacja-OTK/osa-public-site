// Lista „Faktury” (#/zamowienia/faktury): faktury ze wszystkich zamówień na wspólnym `core/listView.js` — wyszukiwarka, panel filtrów (stan rozliczenia,
// okres, zakres uzupełniania), sortowanie po stronie bazy, eksport, wydruk i rozliczenie. Selly API nie ma listy faktur sklepu, więc lista czyta kopię
// w bazie panelu (orders:invoiceList), a przycisk „Uzupełnij z Selly” sprawdza porcjami zamówienia jeszcze niesprawdzone (orders:invoiceScan; po jednym
// zapytaniu do Selly na zamówienie, z przerwami i bezpiecznikiem limitu API). „Do wystawienia”: zamówienia z dokumentem „faktura” bez faktury
// (orders:invoiceTodo) — wystawianie formularzem Selly po jednym albo partią ≤ BATCH_MAX z jednym potwierdzeniem (fakturaWystaw.js; numerację prowadzi Selly).
// Faktura zbiorcza: przycisk pojawia się, gdy zaznaczone ≥ 2 zamówienia tego samego nabywcy (buyerKey z serwera) i Strażnik włączył formularz zbiorczy.
// Usuwanie faktury: tylko administrator (wiersz → „Więcej ▾” → „Usuń fakturę…”; serwer: invoices:delete z numerem do potwierdzenia).
import { el, gateWrite, money, cnt, plural, segmented, downloadMenuButton, menuButton, sellyLink, syncedLabel, flash, sortTh } from '../core/ui.js?v=8393ab54';
import { listView } from '../core/listView.js?v=8393ab54';
import { api, ctx } from '../core/client.js?v=8393ab54';
import { INV_STATUS, invStatusPill, isOverdue, invoiceEditor, printButton } from './zamowieniaFakturyKit.js?v=8393ab54';
const BATCH_MAX = 10;   // = fakturaWystaw.BATCH_MAX (moduł wczytywany leniwie przy wystawianiu)
const wystaw = () => import('./fakturaWystaw.js?v=8393ab54');

const NOUN = ['faktura', 'faktury', 'faktur'];
const PAUSE_MS = 4000;   // przerwa między porcjami „Uzupełnij z Selly” (≤ 15 zapytań / 4 s — z zapasem pod limitem Selly ~500/min)
const STATES = [
  ['', 'Wszystkie', 'Wszystkie faktury z okresu'],
  ['open', 'Do zapłaty', 'Nierozliczone i częściowo rozliczone'],
  ['overdue', 'Po terminie', 'Do zapłaty, a termin płatności już minął'],
  ['settled', 'Rozliczone', 'Faktury zapłacone w całości'],
];
const MORE_STATES = [['unsettled', 'tylko nierozliczone (bez częściowych)'], ['partial', 'tylko częściowo rozliczone'], ['cancelled', 'anulowane']];
const V = { box: null, visible: false, built: false, ui: {}, data: null, scan: null, lv: null };
const adminUrl = () => (ctx.boot && ctx.boot.adminUrl) || 'https://takimarket.pl/adm/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plDay = v => { const d = String(v || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : d; };
/** Bieżące filtry listy (stan z adresu) w postaci parametrów API; zakres uzupełniania domyślnie = zamówienia z dokumentem „faktura”. */
const Q = () => {
  const s = V.lv && V.lv.state, f = (s && s.filters) || {};
  return { q: (s && s.q) || '', from: f.from || '', to: f.to || '', state: f.state || '', scope: f.scope || 'faktura', sort: (s && s.sort) || 'date', dir: (s && s.dir) || 'desc' };
};
const params = () => { const p = Q(); const sin = V.lv && p.q ? V.lv.searchIn() : null; return sin ? { ...p, searchIn: sin } : p; };
const reload = () => { V.exportTable = null; if (V.lv) V.lv.reload(); };

/** Pokazuje / chowa listę faktur w kontenerze modułu Zamówienia (jak showNewOrder). */
export function showInvoices(host, on) {
  if (!V.box && !on) return null;
  if (!V.box) { V.box = el('div', { id: 'invRoot', class: 'inv-root' }); host.append(V.box); }
  V.box.hidden = !on; V.visible = !!on;
  if (!on) { if (V.scan) V.scan.stop = true; if (V.lv) V.lv.stop(); return V.box; }
  if (!V.built) build();
  const q = new URLSearchParams((location.hash.split('?')[1] || '').split('#')[0]);
  V.lv.mount(q);
  if (q.get('todo') === '1' && V.todo && !V.todo.box.open) V.todo.box.open = true;   // z pulpitu („Bez faktury”): od razu rozwinięta lista do wystawienia
  return V.box;
}

function build() {
  const u = V.ui;
  u.seg = segmented({ id: 'invStates', label: 'Stan rozliczenia', key: 'v', options: STATES, value: '', onChange: v => V.lv.setFilter('state', v) });
  u.recheck = el('button', { type: 'button', class: 'secondary small-btn', id: 'invRecheck', title: 'Sprawdza w Selly jeszcze raz także zamówienia już sprawdzone (np. gdy faktury wystawiono lub zmieniono w Selly). Zużywa jedno zapytanie do Selly na zamówienie.',
    onclick: () => runScan(true) }, 'Sprawdź ponownie cały okres');
  u.cover = el('div', { id: 'invCoverage', class: 'inv-cover' });
  u.sum = el('div', { id: 'invSum', class: 'muted small inv-sum' });
  u.edit = el('div', { id: 'invEditHost' });   // formularz rozliczenia / korekty wybranej faktury (nad tabelą)
  u.dl = downloadMenuButton('invExport', () => V.exportTable || { columns: [], rows: [], file: 'faktury', sheet: 'Faktury' }, 'ordToast', false,
    { label: 'Eksport', cls: 'secondary', title: 'Pobierz faktury z bieżącymi filtrami (wszystkie strony) jako Excel lub CSV' });
  // Eksport pobiera wszystkie strony z bazy panelu przed otwarciem menu (bez zapytań do Selly)
  u.dl.querySelector('button').addEventListener('click', ev => { if (!V.exportTable || V.exportKey !== JSON.stringify(params())) { ev.stopImmediatePropagation(); prepareExport(ev.currentTarget); } }, true);
  const col = (key, label, tip, x = {}) => ({ key, label, tip, ...x });
  V.lv = listView({
    id: 'inv', route: '/zamowienia/faktury', storeKey: 'faktury', title: 'Faktury', noun: NOUN, tableClass: 'inv-table',
    intro: [el('div', { class: 'sub' }, 'Faktury ze wszystkich zamówień: rozliczenia, wydruk i eksport. Nowe faktury: „Zamówienia bez faktury” niżej albo karta zamówienia (numer nadaje Selly).'), u.seg],
    headActions: [el('a', { href: '#/zamowienia', class: 'btn-secondary', id: 'invBack', title: 'Wraca do listy zamówień' }, '← Zamówienia'),
      sellyLink('Zamówienia w Selly ↗', adminUrl() + '?a=zamowienia', 'Otwiera listę zamówień w Selly (nowa karta). Fakturę wystawisz też tutaj: „Zamówienia bez faktury” niżej albo karta zamówienia.')],
    actions: [u.dl],
    columns: [
      col('number', 'Numer', 'Numer faktury (prefiks + numer + sufiks, jak w Selly)', { sort: 'number', firstDir: 'desc', locked: true, cell: r => el('strong', null, r.number || '#' + r.invoiceId) }),
      col('date', 'Data', 'Data wystawienia faktury', { sort: 'date', firstDir: 'desc', cls: 'nw', cell: r => plDay(r.date) }),
      col('order', 'Zamówienie', 'Numer zamówienia — kliknij, aby otworzyć kartę zamówienia', { sort: 'order', firstDir: 'desc', tipHeader: true, cls: 'nw',
        cell: r => el('a', { href: '#/zamowienia/' + encodeURIComponent(r.orderId), title: 'Otwórz kartę zamówienia' }, r.orderNumber || r.orderId) }),
      col('buyer', 'Nabywca', 'Firma albo imię i nazwisko z danych do faktury zamówienia', { tipHeader: true, cls: 'inv-buyer', cell: r => (r.buyer ? el('span', { title: r.buyer }, r.buyer) : el('span', { class: 'muted' }, '—')) }),
      col('value', 'Wartość', 'Wartość faktury brutto, w złotych', { sort: 'value', num: true, cls: 'nw', cell: r => (r.value == null ? '—' : money(r.value)) }),
      col('paid', 'Zapłacono', 'Kwota zapłacona za fakturę, w złotych (pole „Zapłacono za fakturę” w Selly)', { num: true, tipHeader: true, cls: 'nw', cell: r => (r.paid == null ? '—' : money(r.paid)) }),
      col('deadline', 'Termin', 'Termin płatności z faktury; czerwony = minął, a faktura nie jest rozliczona', { sort: 'deadline', firstDir: 'asc', tipHeader: true,
        cell: r => { const late = isOverdue(r.statusId, r.deadline); return el('td', { class: 'nw' + (late ? ' inv-late' : ''), title: late ? 'Termin płatności minął, a faktura nie jest rozliczona' : null }, plDay(r.deadline)); } }),
      col('status', 'Status', 'Stan rozliczenia faktury w Selly', { sort: 'status', firstDir: 'asc', cell: r => invStatusPill(r.statusId) }),
      col('acts', 'Działania', 'Wydruk i rozliczenie tej faktury; pod „Więcej ▾” (administrator): korekta i usunięcie', { locked: true, cell: rowActions }),
    ],
    defaultSort: { key: 'date', dir: 'desc' }, sizes: [25, 50, 100, 200], defaultSize: 50, sizeStore: 'osa-inv-size',
    rowId: r => String(r.invoiceId), rowAttrs: r => ({ 'data-inv': r.invoiceId, 'data-order': r.orderId }),
    memQ: true,   // fraza (dane osób) tylko w pamięci karty, nie w adresie — docs/list-view.md
    search: { fields: [{ key: 'number', label: 'numer faktury', tip: 'Numer faktury (prefiks + numer + sufiks)' }, { key: 'order', label: 'numer zamówienia', tip: 'Numer zamówienia, z którego jest faktura' }, { key: 'buyer', label: 'nabywca', tip: 'Firma albo imię i nazwisko z danych do faktury' }],
      placeholder: 'Szukaj: numer faktury, nr zamówienia, nabywca…', label: 'Szukaj faktur',
      tip: 'Szuka w numerze faktury, numerze zamówienia i nazwie nabywcy (firma albo imię i nazwisko)' },
    filtersTip: 'Pokaż lub ukryj panel filtrów: stan rozliczenia, okres wystawienia i zakres uzupełniania listy z Selly',
    filters: [
      { key: 'state', label: 'Stan rozliczenia', tip: 'Dokładniejszy stan rozliczenia niż przyciski nad listą (ten sam wybór)', all: 'wszystkie', options: [...STATES.slice(1).map(([v, l]) => [v, l.toLowerCase()]), ...MORE_STATES] },
      { key: 'from', label: 'Wystawiona od', tip: 'Data wystawienia faktury od (włącznie)', type: 'date', id: 'invFrom' },
      { key: 'to', label: 'Wystawiona do', tip: 'Data wystawienia faktury do (włącznie)', type: 'date', id: 'invTo' },
      { key: 'scope', label: 'Uzupełniaj z', tip: 'Selly nie ma listy wszystkich faktur — panel sprawdza zamówienia po kolei. Domyślnie tylko te, w których klient wybrał dokument „faktura”.',
        section: 'Uzupełnianie z Selly', fold: true, all: 'zamówienia, w których klient wybrał fakturę', options: [['all', 'wszystkie zamówienia (wolniej, więcej zapytań do Selly)']] },
    ],
    panelNodes: [u.recheck],
    top: [u.cover, todoCard(), u.edit, u.sum],
    loadingText: 'Wczytuję faktury…', errorText: 'Nie udało się wczytać faktur',
    load: loadPage, onData, onSync, emptyBox,
  });
  V.box.replaceChildren(V.lv.node);
  V.built = true;
}

async function loadPage(st) {
  const [r, kinds] = await Promise.all([api('orders:invoiceList', { ...params(), page: st.page, pageSize: st.size }), kindsOf()]);
  V.kinds = kinds;
  return r;
}
function onData(d) { V.data = d; V.exportTable = null; coverage(); renderSum(); }
function onSync() {
  const q = Q(), T = V.todo;
  V.ui.seg.set(q.state);
  if (T && T.loaded && T.key !== q.from + '|' + q.to) loadTodo();   // okres zmieniony — „Zamówienia bez faktury” liczone dla nowego okresu
}
function emptyBox(st, filtered) {
  const d = V.data || {};
  const hint = d.pending > 0 ? 'Brak faktur w liście — kliknij „Uzupełnij z Selly”, aby sprawdzić zamówienia.' : (filtered ? 'Brak faktur spełniających filtry.' : 'Brak faktur.');
  return [hint, ' ', filtered ? el('button', { type: 'button', class: 'secondary', id: 'invEmptyClear', onclick: () => V.lv.clear() }, 'Wyczyść filtry') : null];
}
function renderSum() {
  const d = V.data || {};
  V.ui.sum.replaceChildren(el('span', { title: 'Liczba faktur spełniających filtry' }, cnt(d.total, ...NOUN)),
    ' · ', el('span', { class: 'tip', title: 'Suma wartości brutto faktur spełniających filtry (bez anulowanych)' }, 'wartość ' + money(d.sumValue) + ' zł'),
    ' · ', el('span', { class: 'tip', id: 'invDue', title: 'Wartość minus zapłacono — dla faktur nierozliczonych i częściowo rozliczonych' }, 'do zapłaty ' + money(d.sumDue) + ' zł'));
}

/** Akcje wiersza: wydruk, rozliczenie (formularz nad tabelą); w „Więcej ▾”: korekta (administrator, gdy włączona przez Strażnika Selly) i usunięcie. */
function rowActions(r) {
  const host = V.ui.edit;
  const close = () => host.replaceChildren();
  const show = node => { host.replaceChildren(node); if (host.scrollIntoView) host.scrollIntoView({ block: 'nearest' }); };
  const getInv = async () => {
    const x = await api('orders:invoices', { id: r.orderId });
    const inv = (x.invoices || []).find(i => String(i.invoice_id) === String(r.invoiceId));
    if (!inv) throw new Error('faktury nie ma już w Selly — odśwież listę');
    return inv;
  };
  const editBtn = Number(r.statusId) === 4 ? null : gateWrite(el('button', { type: 'button', class: 'small-btn secondary', id: 'invEdit-' + r.invoiceId,
    title: 'Zmień status rozliczenia, kwotę zapłaconą, termin lub formę płatności i uwagi. Najpierw pobiera aktualną fakturę z Selly.' }, 'Rozliczenie'), 'zamowienia');
  if (editBtn) editBtn.addEventListener('click', async () => {
    if (host.querySelector('#invEdit-l' + r.invoiceId)) { close(); return; }
    editBtn.disabled = true;
    try {
      const inv = await getInv();
      show(invoiceEditor({ orderId: r.orderId, inv, key: 'l' + r.invoiceId, onSaved: () => { close(); reload(); }, onClose: close }));
    } catch (e) { flash('ordToast', 'Nie udało się pobrać faktury: ' + (e.message || 'błąd')); }
    finally { editBtn.disabled = false; }
  });
  // Rzadkie działania administratora (korekta, usunięcie) — w menu „Więcej ▾”, żeby wiersz mieścił się bez przewijania, a „Usuń” nie stało przy każdej fakturze
  const more = [];
  if (Number(r.statusId) !== 4 && kindOn('correction')) more.push({ id: 'invCorr-' + r.invoiceId, label: 'Korekta…', desc: 'in minus, z podglądem zmian',
    title: 'Tylko administrator: korekta „in minus” tej faktury (mniejsza ilość albo kwota pozycji) formularzem Selly — z podglądem zmian na każdej pozycji',
    run: async () => { const { issuePanel } = await wystaw(); show(issuePanel({ orderId: r.orderId, kind: 'correction', invoiceId: r.invoiceId, onDone: res => { if (!res || !res.unconfirmed) close(); reload(); }, onClose: close })); } });
  // usunięcie: tylko administrator panelu (serwer sprawdza to samo, numer faktury wpisany w oknie, odmowa dla KSeF / wFirma)
  let deleting = false;
  if (Number(r.statusId) !== 4 && ctx.boot && ctx.boot.isAdmin) more.push({ id: 'invDel-' + r.invoiceId, label: 'Usuń fakturę…', desc: 'najpierw ostrzeżenie i wpisanie numeru',
    title: 'Tylko administrator: usuwa fakturę w Selly przyciskiem, który Selly pokazuje na karcie zamówienia. Najpierw ostrzeżenie i wpisanie numeru faktury. Faktur przekazanych do KSeF / wFirma panel nie usuwa.',
    run: async () => {
      if (deleting) return;
      deleting = true;
      try {
        const res = await (await wystaw()).deleteInvoice({ orderId: r.orderId, invoiceId: r.invoiceId });
        if (res) { flash('ordToast', 'Usunięto fakturę ' + (r.number || '#' + r.invoiceId) + (res.confirmed === false ? ' — Selly jeszcze ją pokazuje w API, sprawdź za chwilę.' : '.')); reload(); if (V.todo && V.todo.loaded) loadTodo(); }
      } catch (e) { flash('ordToast', 'Nie udało się usunąć faktury: ' + (e.message || 'błąd'), 'error'); }
      finally { deleting = false; }
    } });
  const onlyCorr = more.length === 1 && more[0].id.startsWith('invCorr-');   // sama korekta = wymaga prawa „Wystawianie faktur” (jak dawny przycisk)
  const moreBtn = more.length ? menuButton({ id: 'invMore-' + r.invoiceId, label: 'Więcej ', cls: 'small-btn secondary', items: () => more, write: onlyCorr ? 'faktury' : undefined,
    title: 'Rzadsze działania dla tej faktury (tylko administrator): ' + more.map(m => m.label.replace('…', '')).join(', ').toLowerCase() }) : null;
  return el('td', { class: 'nw inv-acts' }, el('div', { class: 'inv-acts-in' }, printButton('invPrint-' + r.invoiceId, getInv, { orderNumber: r.orderNumber }), editBtn, moreBtn));
}

// ─── Zamówienia bez faktury (do wystawienia) ─────────────────────────────────
// Paragon / faktura wFirma / korekta: przyciski tylko dla rodzajów włączonych przez Strażnika Selly (invoices:forms; korekta — administrator)
const kindsOf = () => api('invoices:forms', {}).then(r => (r && r.kinds) || {}).catch(() => ({}));
const kindOn = k => !!(V.kinds && V.kinds[k] && V.kinds[k].enabled);
function todoCard() {
  const T = V.todo = { rows: [], sel: new Set(), loaded: false, total: 0, key: '', sort: 'date', dir: 'desc' };
  T.count = el('span', { id: 'invTodoCount', class: 'muted' });
  T.body = el('div', { id: 'invTodoBody' }, el('p', { class: 'muted small' }, 'Wczytuję…'));
  T.box = el('details', { class: 'inv-todo', id: 'invTodo' },
    el('summary', { title: 'Zamówienia, w których klient wybrał fakturę, sprawdzone w Selly i jeszcze bez faktury — tu wystawisz fakturę (po jednej albo kilka naraz)' },
      'Zamówienia bez faktury ', T.count, el('span', { class: 'inv-todo-hint' }, '— kliknij, aby wystawić faktury')), T.body);
  T.box.addEventListener('toggle', () => { if (T.box.open && !T.loaded) loadTodo(); });
  return T.box;
}
async function loadTodo() {
  const T = V.todo;
  try {
    const [r, kinds] = await Promise.all([api('orders:invoiceTodo', { from: Q().from, to: Q().to }), kindsOf()]);   // wiersze z buyerKey (skrót nabywcy, bez NIP)
    V.kinds = kinds;
    T.rows = r.rows || []; T.total = r.total || 0; T.all = r.all == null ? T.total : r.all; T.loaded = true; T.key = Q().from + '|' + Q().to;
    T.sel = new Set([...T.sel].filter(id => T.rows.some(x => x.orderId === id)));
    renderTodo();
  } catch (e) { T.body.replaceChildren(el('div', { class: 'empty error' }, 'Nie udało się wczytać zamówień bez faktury: ' + (e.message || 'błąd'))); }
}
function renderTodo() {
  const T = V.todo;
  // licznik = kafel „Bez faktury” na pulpicie (to samo zapytanie, bez okresu); przy filtrze okresu dopisek, ile z nich jest w okresie
  const ranged = T.all !== T.total;
  T.count.textContent = '(' + T.all + (ranged ? ', w okresie ' + T.total : '') + ')';
  T.count.title = ranged ? 'Wszystkie zamówienia bez faktury (tyle samo co kafel „Bez faktury” na pulpicie); w okresie z filtrów listy: ' + T.total
    : 'Zamówienia bez faktury — ta sama liczba co kafel „Bez faktury” na pulpicie';
  T.count.className = 'muted tip';
  if (!T.rows.length) {
    T.body.replaceChildren(el('div', { class: 'empty', id: 'invTodoEmpty' }, 'Brak — sprawdzone zamówienia z dokumentem „faktura” mają faktury. Niesprawdzone uzupełnisz przyciskiem „Uzupełnij z Selly”.'));
    return;
  }
  const panelHost = el('div', { id: 'invTodoIssueHost' });
  const msg = el('span', { class: 'muted small', id: 'invTodoMsg', role: 'status' }, T.note || '');   // wynik ostatniej partii przetrwa odświeżenie listy
  T.note = '';
  const batch = gateWrite(el('button', { type: 'button', class: 'secondary small-btn', id: 'invTodoBatch',
    title: 'Wystawia faktury dla zaznaczonych zamówień (najwyżej ' + BATCH_MAX + ' naraz): najpierw podgląd każdej, potem jedno potwierdzenie z listą i kwotami' }, 'Wystaw zaznaczone…'), 'faktury');
  const mailTip = 'Selly wyśle klientom wystawione faktury na adresy z zamówień. Domyślnie wyłączone — faktury tylko powstają w Selly.';
  const mailCb = el('input', { type: 'checkbox', id: 'invTodoEmail', title: mailTip });
  const mailLbl = el('label', { class: 'check', title: mailTip }, mailCb, el('span', { class: 'tip', title: mailTip }, ' Wyślij faktury klientom e-mailem'));
  // faktura zbiorcza: tylko gdy formularz włączony (Strażnik) i zaznaczone ≥ 2 zamówienia jednego nabywcy (rozstrzyga i tak serwer)
  const zbTip = 'Jedna faktura dla zaznaczonych zamówień tego samego nabywcy (formularz Selly „Faktura zbiorcza”): najpierw podgląd z kwotą, potem jedno potwierdzenie';
  const zb = gateWrite(el('button', { type: 'button', class: 'secondary small-btn', id: 'invTodoZb', title: zbTip, hidden: true }, 'Wystaw fakturę zbiorczą…'), 'faktury');
  const sameBuyer = () => { const keys = new Set(T.rows.filter(x => T.sel.has(x.orderId)).map(x => x.buyerKey || '')); return T.sel.size >= 2 && keys.size === 1 && !keys.has(''); };
  zb.addEventListener('click', async () => {
    const ids = T.rows.filter(x => T.sel.has(x.orderId)).map(x => x.orderId);
    const { batchPanel } = await wystaw();
    panelHost.replaceChildren(batchPanel({ orderIds: ids, onDone: res => { const no = res && res.invoice && res.invoice.number; T.note = no && !res.unconfirmed ? 'Wystawiono fakturę zbiorczą nr ' + no + ' (' + ids.length + ' zamówień) — jest w Selly.' : 'Selly przyjęło fakturę zbiorczą, ale nie widać jej przy wszystkich zamówieniach — sprawdź (przycisk „Sprawdź…” w wierszu).'; T.sel.clear(); refreshAll(); }, onClose: () => panelHost.replaceChildren() }));
    if (panelHost.scrollIntoView) panelHost.scrollIntoView({ block: 'nearest' });
  });
  const syncBatch = () => {
    batch.disabled = !T.sel.size; batch.textContent = T.sel.size ? 'Wystaw zaznaczone (' + T.sel.size + ')…' : 'Wystaw zaznaczone…';
    zb.hidden = !(kindOn('batch') && sameBuyer());
    zb.textContent = 'Wystaw fakturę zbiorczą (' + T.sel.size + ')…';
    all.checked = T.sel.size > 0 && T.sel.size >= Math.min(BATCH_MAX, T.rows.length);
  };
  const refreshAll = () => { reload(); loadTodo(); };
  const doneOne = res => { if (res && res.readback && res.readback.text) T.note = res.readback.text; refreshAll(); };
  batch.addEventListener('click', async () => {
    const rows = T.rows.filter(x => T.sel.has(x.orderId)).slice(0, BATCH_MAX);
    batch.disabled = true;
    try {
      const r = await (await wystaw()).issueBatch(rows, t => { msg.textContent = t; }, { sendEmail: mailCb.checked });
      if (!r.cancelled) {
        const parts = [];
        const unsure = r.done.filter(x => x.result && x.result.unconfirmed);
        if (r.done.length) parts.push('Wystawiono: ' + cnt(r.done.length, 'fakturę', 'faktury', 'faktur') + '.');
        if (unsure.length) parts.push('Nie widać jeszcze w Selly: ' + unsure.map(x => x.orderNumber || x.orderId).join(', ') + ' — sprawdź (przycisk „Sprawdź…” w wierszu); panel nie wystawi dla nich drugiej faktury.');
        if (r.failed.length) parts.push('Nie udało się: ' + r.failed.map(x => (x.orderNumber || x.orderId) + ' (' + x.why + ')').join('; ') + '.');
        if (r.skipped.length) parts.push('Pominięte: ' + r.skipped.map(x => (x.orderNumber || x.orderId) + ' (' + x.why + ')').join('; ') + '.');
        msg.textContent = T.note = parts.join(' ') || 'Nic do wystawienia.';
        if (r.done.length) { T.sel.clear(); refreshAll(); }
        if (r.done.length) flash('ordToast', parts[0]);
      }
    } catch (e) { msg.textContent = 'Partia przerwana: ' + (e.message || 'błąd'); }
    finally { syncBatch(); }
  });
  const sortVal = { order: x => x.orderNumber || x.orderId, date: x => String(x.date || ''), buyer: x => x.buyer || '' }[T.sort] || (x => String(x.date || ''));
  const coll = new Intl.Collator('pl', { numeric: true, sensitivity: 'base' }), m = T.dir === 'asc' ? 1 : -1;
  const view = T.rows.map((x, i) => ({ x, i, v: String(sortVal(x) == null ? '' : sortVal(x)) })).sort((a, b) => (!a.v || !b.v ? (a.v ? -1 : b.v ? 1 : 0) : coll.compare(a.v, b.v) * m) || a.i - b.i).map(o => o.x);
  const tbody = el('tbody', null, view.map(x => {
    const cb = el('input', { type: 'checkbox', id: 'invTodoSel-' + x.orderId, 'aria-label': 'Zaznacz zamówienie ' + (x.orderNumber || x.orderId), checked: T.sel.has(x.orderId) || null });
    cb.addEventListener('change', () => {
      if (cb.checked && T.sel.size >= BATCH_MAX) { cb.checked = false; msg.textContent = 'Najwyżej ' + BATCH_MAX + ' faktur w jednej partii.'; return; }
      if (cb.checked) T.sel.add(x.orderId); else T.sel.delete(x.orderId);
      syncBatch();
    });
    const one = gateWrite(el('button', { type: 'button', class: 'small-btn secondary', id: 'invTodoIssue-' + x.orderId, title: 'Podgląd faktury przygotowanej przez Selly i wystawienie po potwierdzeniu',
      onclick: async () => { const { issuePanel } = await wystaw(); panelHost.replaceChildren(issuePanel({ orderId: x.orderId, onDone: doneOne, onClose: () => panelHost.replaceChildren() })); } }, 'Wystaw…'), 'faktury');
    // wystawienie bez potwierdzenia w Selly: zamiast „Wystaw…” — „Sprawdź…” (podgląd = sam odczyt; serwer i tak nie wystawi drugiego dokumentu)
    const check = x.unconfirmedMs ? el('button', { type: 'button', class: 'small-btn secondary', id: 'invTodoCheck-' + x.orderId,
      title: 'Dokument wystawiony z panelu nie był jeszcze widoczny w Selly. Sprawdza w Selly ponownie (sam odczyt) — nie wystawia drugiego dokumentu.',
      onclick: async () => { const { issuePanel } = await wystaw(); panelHost.replaceChildren(issuePanel({ orderId: x.orderId, onDone: doneOne, onClose: () => panelHost.replaceChildren() })); } }, 'Sprawdź…') : null;
    const other = (kind, label, tip) => kindOn(kind) ? gateWrite(el('button', { type: 'button', class: 'small-btn secondary', id: 'invTodo' + kind + '-' + x.orderId, title: tip,
      onclick: async () => { const { issuePanel } = await wystaw(); panelHost.replaceChildren(issuePanel({ orderId: x.orderId, kind, onDone: doneOne, onClose: () => panelHost.replaceChildren() })); } }, label), 'faktury') : null;
    return el('tr', { 'data-order': x.orderId }, el('td', { class: 'c' }, cb),
      el('td', { class: 'nw' }, el('a', { href: '#/zamowienia/' + encodeURIComponent(x.orderId), class: 'cell-name', title: 'Otwórz kartę zamówienia' }, x.orderNumber || x.orderId)),
      el('td', { class: 'nw', 'data-label': 'Data' }, plDay(x.date)), el('td', { class: 'inv-buyer', 'data-label': 'Nabywca' }, x.buyer ? el('span', { title: x.buyer }, x.buyer) : el('span', { class: 'muted' }, '—')), x.unconfirmedMs ? el('td', { class: 'nw inv-todo-acts', 'data-label': 'Działania' },
        el('span', { class: 'pill warn tip inv-unconf', title: 'Panel wysłał dokument do Selly ' + syncedLabel(x.unconfirmedMs) + ', ale nie było go widać przy zamówieniu. Sprawdź, zanim wystawisz ponownie.' }, 'nie widać w Selly'), ' ', check) : el('td', { class: 'nw inv-todo-acts', 'data-label': 'Działania' }, one, other('receipt', 'Paragon…', 'Podgląd paragonu przygotowanego przez Selly i wystawienie po potwierdzeniu (zamiast faktury)'),
        other('wfirma', 'wFirma…', 'Podgląd faktury wystawianej przez integrację Selly z wFirma i wystawienie po potwierdzeniu')));
  }));
  const th = (t, tip, key) => (key ? sortTh({ label: t, tip, tipHeader: true, sort: key, firstDir: key === 'date' ? 'desc' : 'asc' }, T, (k, d) => { T.sort = k; T.dir = d; keepNote(); renderTodo(); })
    : el('th', null, el('span', { title: tip || t, class: tip ? 'tip' : null }, t)));
  const keepNote = () => { T.note = msg.textContent; };
  // „zaznacz wszystkie”: najwyżej BATCH_MAX (limit partii) — pierwsze z bieżącej kolejności
  const allTip = 'Zaznacz zamówienia do wystawienia partią (najwyżej ' + BATCH_MAX + ' naraz — pierwsze z listy) albo odznacz wszystkie';
  const all = el('input', { type: 'checkbox', id: 'invTodoAll', 'aria-label': 'Zaznacz wszystkie (najwyżej ' + BATCH_MAX + ')', title: allTip });
  all.addEventListener('change', () => {
    T.sel = new Set(all.checked ? view.slice(0, BATCH_MAX).map(x => x.orderId) : []);
    for (const x of view) { const c = T.body.querySelector('#invTodoSel-' + CSS.escape(String(x.orderId))); if (c) c.checked = T.sel.has(x.orderId); }
    if (all.checked && view.length > BATCH_MAX) msg.textContent = 'Zaznaczono pierwsze ' + BATCH_MAX + ' — tyle faktur mieści jedna partia.';
    syncBatch();
  });
  T.body.replaceChildren(
    el('p', { class: 'muted small' }, 'Klient wybrał w tych zamówieniach fakturę, a w Selly jej jeszcze nie ma. Faktura powstaje w Selly (kolejny numer, dane sprzedawcy) — przed wystawieniem zawsze zobaczysz podgląd z kwotami. Kilka naraz: zaznacz zamówienia (najwyżej ' + BATCH_MAX + ') i kliknij „Wystaw zaznaczone…” — jedno potwierdzenie na całą partię.'),
    el('div', { class: 'table-wrap' }, el('table', { id: 'invTodoTable', class: 'inv-table lv-table lv-cards' },
      el('thead', null, el('tr', null, el('th', { class: 'c' }, all),
        th('Zamówienie', 'Numer zamówienia — kliknij, aby otworzyć kartę', 'order'), th('Data', 'Data zamówienia', 'date'), th('Nabywca', 'Firma albo imię i nazwisko z danych do faktury zamówienia', 'buyer'),
        th('Działania', 'Wystawienie dokumentu dla tego zamówienia — zawsze najpierw podgląd z kwotami'))),
      tbody)),
    T.total > T.rows.length ? el('p', { class: 'muted small' }, 'Pokazano ' + T.rows.length + ' najnowszych z ' + T.total + '.') : null,
    el('div', { class: 'ord-actions' }, batch, zb, mailLbl, msg), panelHost);
  syncBatch();
}

function coverage() {
  const u = V.ui, d = V.data || {}, s = V.scan, q = Q();
  const who = q.scope === 'all' ? 'zamówień' : 'zamówień z dokumentem „faktura”';
  const range = q.from || q.to ? ' z wybranego okresu' : '';
  if (s && !s.stop) {
    u.cover.className = 'inv-cover notice';
    u.cover.replaceChildren(el('span', { id: 'invScanMsg', role: 'status' }, s.msg),
      el('button', { type: 'button', class: 'secondary small-btn', id: 'invScanStop', title: 'Zatrzymuje uzupełnianie — to, co już sprawdzono, zostaje w liście', onclick: () => { s.stop = true; coverage(); } }, 'Zatrzymaj'));
    return;
  }
  const btn = el('button', { type: 'button', class: 'primary small-btn', id: 'invScan', onclick: () => runScan(false),
    title: 'Sprawdza w Selly faktury zamówień jeszcze niesprawdzonych (po ' + (d.scanMax || 15) + ' naraz, z przerwami — oszczędza limit API Selly). Tylko odczyt: nic w Selly się nie zmienia.' }, 'Uzupełnij z Selly');
  if (d.pending > 0) {
    u.cover.className = 'inv-cover notice warn';
    const n = d.pending, what = plural(n, 'zamówienie', 'zamówienia', 'zamówień') + (q.scope === 'all' ? '' : ' z dokumentem „faktura”');
    u.cover.replaceChildren(el('span', { id: 'invPending' }, n + ' ' + what + range + ' ' + plural(n, 'czeka', 'czekają', 'czeka') + ' na sprawdzenie w Selly — lista może być niepełna.'), btn);
  } else {
    u.cover.className = 'inv-cover muted small';
    u.cover.replaceChildren(el('span', { id: 'invPending', title: 'Zamówienia zmienione po sprawdzeniu są sprawdzane ponownie. Fakturę wystawioną w Selly bez zmiany zamówienia pokaże „Sprawdź ponownie cały okres” w panelu filtrów albo otwarcie karty zamówienia.' },
      'Sprawdzono wszystkie ' + who + range + (d.lastScanMs ? ' (ostatnio: ' + syncedLabel(d.lastScanMs) + ')' : '') + '.'));
  }
}

async function runScan(recheck) {
  if (V.scan && !V.scan.stop) return;
  const s = V.scan = { stop: false, done: 0, found: 0, msg: 'Sprawdzam faktury w Selly…' };
  coverage();
  let rc = recheck ? true : 0, idle = 0;
  try {
    while (!s.stop && V.visible) {
      const r = await api('orders:invoiceScan', { from: Q().from, to: Q().to, scope: Q().scope, recheck: rc });
      if (r.recheckMs) rc = r.recheckMs;
      if (r.paused) {
        s.msg = 'Przerwa: limit zapytań do Selly w tej minucie jest prawie wykorzystany — wznowię za ' + (r.waitS || 30) + ' s.';
        coverage(); await sleep((r.waitS || 30) * 1000); continue;
      }
      s.done += r.scanned; s.found += r.found;
      s.msg = 'Sprawdzono ' + cnt(s.done, 'zamówienie', 'zamówienia', 'zamówień') + ', znaleziono ' + cnt(s.found, 'fakturę', 'faktury', 'faktur') +
        (r.remaining ? '; zostało ' + r.remaining + '…' : '.') + (r.failed ? ' Błędy odczytu: ' + r.failed + '.' : '');
      coverage();
      if (!r.remaining) break;
      if (!r.scanned) { if (++idle >= 2) { s.msg += ' Przerywam — Selly nie odpowiada poprawnie, spróbuj później.'; break; } } else idle = 0;
      await sleep(PAUSE_MS);
    }
  } catch (e) {
    flash('ordToast', 'Uzupełnianie przerwane: ' + (e.message || 'błąd'));
  } finally {
    const msg = s.msg;
    s.stop = true; V.scan = null; V.exportTable = null;
    if (V.visible) { flash('ordToast', msg); reload(); }
  }
}

async function prepareExport(btn) {
  btn.disabled = true;
  try {
    const r = await api('orders:invoiceList', { ...params(), export: true });
    const status = id => (INV_STATUS[Number(id)] || ['—'])[0];
    V.exportTable = { file: 'faktury', sheet: 'Faktury',
      note: r.rows.length < r.total ? 'Uwaga: eksport obejmuje pierwsze ' + r.rows.length + ' z ' + r.total + ' faktur.' : '',
      columns: [{ header: 'Numer faktury', type: 'text' }, { header: 'Data wystawienia', type: 'date' }, { header: 'Nr zamówienia', type: 'text' }, { header: 'Nabywca', type: 'text' },
        { header: 'Wartość brutto (zł)', type: 'number' }, { header: 'Zapłacono (zł)', type: 'number' }, { header: 'Do zapłaty (zł)', type: 'number' }, { header: 'Termin płatności', type: 'date' },
        { header: 'Forma płatności', type: 'text' }, { header: 'Status', type: 'text' }],
      rows: r.rows.map(x => [x.number, String(x.date || '').slice(0, 10), x.orderNumber || x.orderId, x.buyer || '', x.value, x.paid,
        [2, 3].includes(Number(x.statusId)) ? Math.max(0, Math.round(((x.value || 0) - (x.paid || 0)) * 100) / 100) : 0, x.deadline, x.method, status(x.statusId)]) };
    V.exportKey = JSON.stringify(params());
    btn.disabled = false;
    btn.click();
  } catch (e) { flash('ordToast', 'Nie udało się przygotować eksportu: ' + (e.message || 'błąd')); btn.disabled = false; }
}
