// Raport licencji → „Vouchery wg województw” (#/licencje/vouchery; wymaganie L4, docs/requirements/raporty-2026-12-01.md).
// Dane: akcja vouchers:report (lista kuponów Selly z kopii ≤ 15 min + użycia kuponów z kopii zamówień). Które kupony są voucherami sezonu,
// wskazuje administrator (vouchers:configSave, domyślnie żaden). Podsumowanie i rozbicie liczone w przeglądarce (lib/voucherStats.js),
// więc filtry (okres, statusy, kupon, województwo) działają bez nowych zapytań. Kody kuponów to dane sklepu — widzi je każdy z dostępem do raportu.
import { el, plural, flash, money, downloadMenuButton } from '../core/ui.js?v=8393ab54';
import { api } from '../core/client.js?v=8393ab54';
import { listView } from '../core/listView.js?v=8393ab54';
import { wojLabel } from '../core/osa.js?v=8393ab54';
import { filterRows, voucherStats } from '../lib/voucherStats.js?v=8393ab54';

const ROUTE = '/licencje/vouchery';
const S = { data: null, refresh: false, open: false, saving: false };
const zl = v => money(v) + ' zł';
// Selly zapisuje jedną kwotę rabatu na zamówienie — bez podziału na kupony i rabat grupy
const AMOUNT_NOTE = ' Selly podaje jedną kwotę rabatu na zamówienie. Kupon kwotowy liczymy jego kwotą, a kupon procentowy — resztą rabatu („~” = może zawierać też rabat grupy klientów, „?” = nie da się ustalić, liczone jako 0).';
const n0 = v => (v === null || v === undefined ? '—' : Number(v).toLocaleString('pl-PL'));
const wojName = k => (k ? wojLabel(k) || k : 'bez kodu pocztowego');
const when = ms => (ms ? new Date(ms).toLocaleString('pl-PL', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'nigdy');
const couponOf = id => ((S.data && S.data.coupons) || []).find(c => c.id === id) || { id, code: '#' + id, opis: '' };
const couponName = c => (c.code || '#' + c.id) + (c.opis ? ' — ' + c.opis : '');
const selectedCoupons = () => ((S.data && S.data.coupons) || []).filter(c => c.selected);
const filtersOf = st => ({ status: st.filters.status === 'all' ? 'all' : 'counted', from: st.filters.from || '', to: st.filters.to || '', coupons: st.filters.coupon ? [st.filters.coupon] : [] });
const hrefWith = (st, patch) => lv.hrefOf({ ...st, page: 1, filters: Object.fromEntries(Object.entries({ ...st.filters, ...patch }).filter(([, v]) => v)) });

// ─── Ustawienia: które kupony są voucherami ───
function settingsBox() {
  const d = S.data || {}, list = d.coupons || [], edit = !!d.editable;
  const checks = new Map();
  const rows = list.map(c => {
    const cb = el('input', { type: 'checkbox', checked: !!c.selected, disabled: !edit, value: c.id,
      title: edit ? 'Zaznacz, jeśli kody tego kuponu to vouchery sezonu' : 'Wybór kuponów zmienia administrator panelu' });
    checks.set(c.id, cb);
    return el('label', { class: 'vou-opt', title: [c.rabat && 'Rabat: ' + c.rabat, c.valid && 'Ważność: ' + c.valid].filter(Boolean).join('\n') || null }, cb,
      el('span', null, el('b', null, c.code || '#' + c.id), c.opis ? ' — ' + c.opis : '',
        el('span', { class: 'muted small' }, ' · kodów: ' + n0(c.total) + (c.avail !== null && c.avail !== undefined ? ' (dostępnych ' + n0(c.avail) + ')' : '') +
          ' · użyty w ' + c.orders + ' ' + plural(c.orders, 'zamówieniu', 'zamówieniach', 'zamówieniach'))));
  });
  const save = edit ? el('button', { type: 'button', class: 'primary', id: 'vouSave', disabled: !list.length || S.saving,
    title: 'Zapisz wybór — dotyczy wszystkich użytkowników raportu', onclick: async () => {
      S.saving = true; save.disabled = true;
      try {
        await api('vouchers:configSave', { coupons: [...checks].filter(([, cb]) => cb.checked).map(([id]) => id) });
        flash('vouToast', 'Zapisano wybór kuponów'); S.open = false; lv.reload({ manual: true });
      } catch (e) { flash('vouToast', 'Nie udało się zapisać: ' + ((e && e.message) || 'błąd'), 'error'); }
      finally { S.saving = false; if (save.isConnected) save.disabled = false; }
    } }, 'Zapisz wybór') : null;
  const refresh = el('button', { type: 'button', class: 'secondary', id: 'vouRefresh', title: 'Pobierz listę kuponów z Selly teraz (najwyżej raz na minutę; zwykle co 15 minut samo)',
    onclick: () => { S.refresh = true; lv.reload({ manual: true }); } }, '↻ Odśwież listę z Selly');
  return el('div', { class: 'opts-box', id: 'vouSettings' },
    el('p', { class: 'muted small' }, edit ? 'Zaznacz kupony Selly, których kody są voucherami tego sezonu. Raport liczy tylko je. ' : 'Kupony liczone jako vouchery wskazuje administrator panelu. ',
      'Lista kuponów z Selly: ' + when(d.couponsMs) + (d.couponsPartial ? ' (pierwsze 300 kuponów)' : '') + '.'),
    d.couponsErr ? el('div', { class: 'notice warn', role: 'status' }, 'Nie udało się pobrać listy kuponów z Selly: ' + d.couponsErr + (list.length ? ' — pokazuję ostatnią kopię.' : '.')) : null,
    list.length ? el('div', { class: 'statuses vou-opts' }, rows) : el('p', { class: 'muted' }, 'Brak kuponów do wyboru.'),
    el('div', { class: 'ord-actions' }, refresh, save));
}
const settingsToggle = el('button', { type: 'button', class: 'secondary', id: 'vouOptsBtn', 'aria-expanded': 'false', 'aria-controls': 'vouSettings',
  title: 'Które kupony Selly są voucherami sezonu (lista kuponów z Selly)', onclick: () => { S.open = !S.open; lv.render(); } }, '⚙ Kupony-vouchery ▾');

// ─── Podsumowanie (nad listą użyć) ───
function tile(id, label, tip, value) {
  return el('div', { class: 'tab static', id, title: tip }, el('b', null, value), el('span', { class: 'tip' }, label));
}
function summary(st) {
  const d = S.data, sel = selectedCoupons(), f = filtersOf(st);
  const rows = filterRows(d.rows || [], f), woj = st.filters.woj;
  const t = voucherStats(d.coupons || [], rows, { ...f, allRows: d.rows || [] }), inWoj = woj ? voucherStats(d.coupons || [], rows.filter(r => (r.woj || '-') === woj), f) : null;
  const shown = inWoj || t;
  const chips = sel.length > 1 ? el('div', { class: 'nd-opts', role: 'group', 'aria-label': 'Kupon' },
    [['', 'Wszystkie vouchery', 'Wszystkie kupony wskazane jako vouchery']].concat(sel.map(c => [c.id, c.code || '#' + c.id, couponName(c)])).map(([id, label, tip]) =>
      el('a', { class: 'chip', href: hrefWith(st, { coupon: id }), 'aria-current': (st.filters.coupon || '') === id ? 'page' : null, title: tip }, label))) : null;
  const wojTable = el('table', { class: 'fix-table', id: 'vouWoj' },
    el('thead', null, el('tr', null,
      el('th', { title: 'Województwo z kodu pocztowego zamówienia (adres dostawy, a bez niego faktury). Kliknij, aby pokazać tylko użycia z tego województwa.' }, 'Województwo'),
      el('th', { class: 'num', title: 'Ile różnych kodów voucherów wykorzystano w zamówieniach z tego województwa' }, 'Wykorzystane kody'),
      el('th', { class: 'num', title: 'Liczba zamówień z voucherem' }, 'Zamówienia'),
      el('th', { class: 'num', title: 'Suma rabatu z voucherów.' + AMOUNT_NOTE }, 'Kwota wykorzystana'))),
    el('tbody', null, t.byWoj.length ? t.byWoj.map(w => el('tr', { class: woj && woj === (w.key || '-') ? 'fx-hl' : null },
      el('td', null, el('a', { href: hrefWith(st, { woj: woj === (w.key || '-') ? '' : w.key || '-' }), title: woj === (w.key || '-') ? 'Pokaż wszystkie województwa' : 'Pokaż tylko użycia z tego województwa' }, wojName(w.key))),
      el('td', { class: 'num' }, n0(w.used)), el('td', { class: 'num' }, n0(w.orders)), el('td', { class: 'num nw' }, zl(w.amount))))
      : el('tr', null, el('td', { colspan: 4, class: 'muted' }, 'Brak wykorzystanych voucherów przy tych filtrach.'))));
  const perCoupon = sel.length > 1 ? el('details', { class: 'fold', id: 'vouCoupons' }, el('summary', { title: 'Wydane, wykorzystane i niewykorzystane kody każdego kuponu osobno' }, 'Według kuponów'),
    el('div', { class: 'table-wrap' }, el('table', { class: 'fix-table' },
      el('thead', null, el('tr', null, el('th', { title: 'Kupon Selly (kod lub prefiks kodów) i opis' }, 'Kupon'),
        el('th', { class: 'num', title: 'Liczba kodów kuponu w Selly („wszystkie”)' }, 'Wydane'),
        el('th', { class: 'num', title: 'Różne kody tego kuponu w zamówieniach (przy wybranych filtrach)' }, 'Wykorzystane'),
        el('th', { class: 'num', title: 'Wykorzystane według Selly: wszystkie − dostępne (bez filtrów okresu i statusu)' }, 'Wg Selly'),
        el('th', { class: 'num', title: 'Wydane minus użyte kiedykolwiek w liczonych zamówieniach (niezależnie od filtrów okresu i statusu)' }, 'Niewykorzystane'),
        el('th', { class: 'num', title: 'Suma rabatu z kodów tego kuponu.' + AMOUNT_NOTE }, 'Kwota'))),
      el('tbody', null, t.byCoupon.map(c => el('tr', null, el('td', null, el('b', null, c.code || '#' + c.id), c.opis ? el('div', { class: 'cell-sub' }, c.opis) : null),
        el('td', { class: 'num' }, n0(c.issued)), el('td', { class: 'num' }, n0(c.used)), el('td', { class: 'num' }, n0(c.usedSelly)), el('td', { class: 'num' }, n0(c.unused)), el('td', { class: 'num nw' }, zl(c.amount)))))))) : null;
  const vague = rows.filter(r => r.amt === '?' && sel.some(c => c.id === r.coupon)).length;
  const scope = (f.status === 'all' ? 'wszystkie statusy' : 'statusy liczone jak w raporcie licencji') + (f.from || f.to ? ', okres ' + (f.from || '…') + ' – ' + (f.to || '…') : '');
  return [
    el('div', { class: 'tabs', id: 'vouTiles' },
      tile('vouIssued', 'wydane kody', 'Liczba kodów wybranych kuponów w Selly („Liczba kuponów — wszystkie”). Selly nie zapisuje województwa przy kodzie — wydane liczymy tylko łącznie.' +
        (t.issued === null ? ' Przy co najmniej jednym kuponie Selly nie podaje liczby kodów.' : ''), n0(t.issued)),
      tile('vouUsed', 'wykorzystane' + (woj ? ' (' + wojName(woj === '-' ? '' : woj) + ')' : ''), 'Różne kody voucherów użyte w zamówieniach z kopii panelu (' + scope + ')', n0(shown.used)),
      tile('vouUnused', 'niewykorzystane', 'Wydane kody minus kody użyte kiedykolwiek w liczonych zamówieniach — stan na dziś. Filtry okresu, statusu i województwa nie zmieniają tej liczby.', n0(t.unused)),
      tile('vouAmount', 'kwota wykorzystana' + (woj ? ' (' + wojName(woj === '-' ? '' : woj) + ')' : ''), 'Suma rabatu z voucherów.' + AMOUNT_NOTE + (vague ? ' Użyć bez ustalonej kwoty: ' + vague + '.' : ''), zl(shown.amount)),
      tile('vouOrders', plural(shown.orders, 'zamówienie', 'zamówienia', 'zamówień'), 'Zamówienia, w których użyto vouchera', n0(shown.orders))),
    chips,
    el('div', { class: 'table-wrap' }, wojTable),
    perCoupon,
    el('h3', { class: 'vou-sub', title: 'Każde użycie vouchera: kod, klient, zamówienie i data' }, 'Szczegóły użyć'),
  ];
}

function notices() {
  const d = S.data || {}, out = [], sel = selectedCoupons();
  if (d.couponsErr && !S.open) out.push(el('div', { class: 'notice warn', role: 'status', id: 'vouErr' }, 'Lista kuponów z Selly: ' + d.couponsErr + '.'));
  if (!sel.length) out.push(el('div', { class: 'notice info', role: 'status', id: 'vouNone' }, 'Nie wskazano jeszcze, które kupony Selly są voucherami. ',
    d.editable ? el('button', { type: 'button', class: 'link', onclick: () => { S.open = true; lv.render(); } }, 'Wybierz kupony') : 'Poproś administratora panelu o wybór kuponów.'));
  if ((d.missing || []).length) out.push(el('div', { class: 'notice warn', role: 'status' }, 'Część wybranych kuponów zniknęła z listy Selly (usunięte?): ' + d.missing.length + '.'));
  if (d.unknown) out.push(el('div', { class: 'notice', role: 'status', title: 'Kod z opisu rabatu zamówienia nie pasuje do żadnego kuponu z listy Selly (np. kupon usunięty albo kody bez wspólnego prefiksu)' },
    el('span', { class: 'tip' }, d.unknown + ' ' + plural(d.unknown, 'zamówienie ma', 'zamówienia mają', 'zamówień ma') + ' kod kuponu spoza listy kuponów Selly — nie są liczone.')));
  return out;
}

// ─── Lista użyć ───
const lv = listView({
  id: 'vou', route: ROUTE, title: 'Vouchery wg województw', noun: ['użycie', 'użycia', 'użyć'], storeKey: 'vou',
  intro: ['Ile kodów voucherów (kuponów Selly wskazanych jako vouchery sezonu) wydano, ile wykorzystano w zamówieniach i w których województwach. Województwo — z kodu pocztowego zamówienia.'],
  headActions: [settingsToggle],
  columns: [
    { key: 'd', label: 'Data użycia', sort: true, tip: 'Data zamówienia, w którym użyto vouchera', cls: 'nw', cell: r => String(r.d || '').slice(0, 16) },
    { key: 'code', label: 'Kod', sort: true, tip: 'Kod vouchera z opisu rabatu zamówienia', cls: 'nw', cell: r => el('code', null, r.code) },
    { key: 'coupon', label: 'Kupon', sort: true, tip: 'Kupon Selly, do którego należy kod (kod lub prefiks kuponu)', value: r => couponOf(r.coupon).code || '',
      cell: r => el('span', { title: couponName(couponOf(r.coupon)) }, couponOf(r.coupon).code || '#' + r.coupon) },
    { key: 'name', label: 'Klient', sort: true, tip: 'Kupujący — link otwiera kartę klienta w panelu OSA; „bez konta” = zakup jako gość', value: r => r.name || '',
      cell: r => (r.c ? el('a', { href: '#/klienci/' + encodeURIComponent(r.c), title: 'Otwórz kartę klienta w panelu OSA' }, r.name || 'klient ' + r.c)
        : el('span', { title: 'Zakup bez konta klienta w sklepie (gość)' }, r.name || 'gość', el('span', { class: 'muted small' }, ' (bez konta)'))) },
    { key: 'num', label: 'Zamówienie', sort: true, tip: 'Numer zamówienia — link otwiera zamówienie w panelu OSA', cls: 'nw',
      cell: r => el('a', { href: '#/zamowienia/' + encodeURIComponent(r.oid), class: 'order-link', title: 'Otwórz zamówienie w panelu OSA' }, r.num || r.oid) },
    { key: 'woj', label: 'Województwo', sort: true, tip: 'Z kodu pocztowego zamówienia (adres dostawy, a bez niego faktury)', value: r => (r.woj ? wojName(r.woj) : ''),
      cell: r => (r.woj ? wojName(r.woj) : el('span', { class: 'muted', title: 'Zamówienie bez kodu pocztowego' }, '—')) },
    { key: 'amount', label: 'Kwota', sort: true, num: true, tip: 'Rabat z tego vouchera.' + AMOUNT_NOTE, cls: 'num nw', cell: r => (r.amt === '?' ? el('span', { class: 'tip', title: 'Kilka kuponów w zamówieniu bez znanej kwoty — nie da się ustalić, ile rabatu przypada na ten kod' }, '?') : (r.amt === '~' ? '~ ' : '') + zl(r.amount)) },
    { key: 'st', label: 'Status', sort: true, tip: 'Status zamówienia; „nieliczony” = status pomijany w raporcie licencji (np. anulowane)',
      cell: r => el('span', null, r.st, r.counted ? null : el('span', { class: 'tag', style: 'margin-left:6px', title: 'Status nieliczony (jak w ustawieniach raportu licencji) — użycie nie wchodzi do sum przy domyślnym filtrze' }, 'nieliczony')) },
  ],
  defaultSort: { key: 'd', dir: 'desc' }, memQ: true, search: { placeholder: 'Szukaj kodu, klienta lub zamówienia' },
  local: {
    searchFields: ['code', 'name', 'num'],
    match: (r, st) => filterRows([r], filtersOf(st)).length === 1 && (!st.filters.woj || (r.woj || '-') === st.filters.woj),
  },
  filters: [
    { key: 'from', label: 'Od dnia', type: 'date', tip: 'Użycia od tego dnia (data zamówienia)', section: 'Okres' },
    { key: 'to', label: 'Do dnia', type: 'date', tip: 'Użycia do tego dnia włącznie', section: 'Okres' },
    { key: 'coupon', label: 'Kupon', all: 'wszystkie vouchery', tip: 'Tylko kody jednego kuponu', options: [] },
    { key: 'woj', label: 'Województwo', all: 'wszystkie', tip: 'Tylko użycia z wybranego województwa (z kodu pocztowego zamówienia)', options: [] },
    { key: 'status', label: 'Statusy zamówień', all: 'liczone (jak w raporcie licencji)', fold: true, section: 'Zaawansowane',
      tip: 'Domyślnie tylko statusy liczone w raporcie licencji (bez anulowanych, zwrotów, nieopłaconych). „Wszystkie” dolicza też te zamówienia.', options: [['all', 'wszystkie, także anulowane']] },
  ],
  load: async () => {
    const refresh = S.refresh; S.refresh = false;
    const d = await api('vouchers:report', refresh ? { refresh: true } : {});
    S.data = d;
    lv.setOptions('coupon', selectedCoupons().map(c => [c.id, couponName(c).slice(0, 80)]));
    lv.setOptions('woj', [...new Set((d.rows || []).map(r => r.woj || '-'))].sort().map(k => [k, k === '-' ? 'bez kodu pocztowego' : wojName(k)]));
    if (refresh) flash('vouToast', d.couponsErr ? 'Lista kuponów: ' + d.couponsErr : 'Lista kuponów z Selly: ' + when(d.couponsMs));
    return { rows: d.rows || [], total: (d.rows || []).length };
  },
  above: (d, st) => [S.open ? settingsBox() : null, ...notices(), ...(selectedCoupons().length ? summary(st) : [])],
  onSync: () => { settingsToggle.setAttribute('aria-expanded', String(S.open)); },
  actions: [downloadMenuButton('vouDl', () => exportTable(), 'vouToast', false, { cls: 'secondary', title: 'Pobierz widoczne użycia voucherów (po filtrach) jako plik' })],
  empty: 'Brak użyć wybranych voucherów.', emptyHint: 'Kody wybranych kuponów nie pojawiły się jeszcze w zamówieniach (albo nie wybrano kuponów — „⚙ Kupony-vouchery”).',
  emptyFiltered: 'Żadne użycie nie spełnia filtrów.',
  fresh: false,
});

/** Eksport: widoczne użycia (po wyszukiwaniu i filtrach, wszystkie strony). */
function exportTable() {
  const st = lv.state, rows = (S.data && S.data.rows || []).filter(r => filterRows([r], filtersOf(st)).length && (!st.filters.woj || (r.woj || '-') === st.filters.woj));
  const base = location.href.split('#')[0];
  return { file: 'vouchery-wojewodztwa', sheet: 'Vouchery', columns: [
    { header: 'Data użycia', type: 'date' }, { header: 'Kod', type: 'text' }, { header: 'Kupon', type: 'text' }, { header: 'Klient', type: 'text' },
    { header: 'Zamówienie', type: 'link' }, { header: 'Województwo', type: 'text' }, { header: 'Kwota', type: 'number' }, { header: 'Status', type: 'text' }],
  rows: rows.map(r => [String(r.d || '').slice(0, 16), r.code, couponOf(r.coupon).code || '', r.name || '', { text: r.num || r.oid, url: base + '#/zamowienia/' + encodeURIComponent(r.oid) },
    r.woj ? wojName(r.woj) : '', r.amount, r.st + (r.counted ? '' : ' (nieliczony)')]) };
}

let toast = null;
const nav = () => el('nav', { class: 'viewnav', 'aria-label': 'Widok raportu' }, el('a', { href: '#/licencje' }, 'Przedłużenia licencji'),
  el('a', { href: '#/licencje/orszaki' }, 'Orszaki wg województw'), el('a', { href: '#' + ROUTE, 'aria-current': 'page' }, 'Vouchery wg województw'));
export function mountVouchers(host, params) {
  if (!lv.node.isConnected) host.append(nav(), lv.node, toast || (toast = el('span', { class: 'toast', id: 'vouToast', role: 'status' })));
  lv.mount(params && params.query);
}
export function stopVouchers() { lv.stop(); }
