// Przesyłki — kolejka „Do nadania” jednego przewoźnika: stan w adresie (filtry, strony, sortowanie), kolumny tabeli / kart, akcje wiersza,
// pasek zaznaczonych i panel filtrów. Dane: shipping:queue (kopia zamówień panelu — bez zapytań do Selly).
import { el, norm, money, dateStr, fullName, cnt, sellyLink, filterSection, toggleSwitch, multiSelect, dateRange, statusPill, orderStatusTone, matchSearch } from '../core/ui.js?v=e1beff35';
import { ctx, api } from '../core/client.js?v=e1beff35';
import { S, KIND, MSG_UNVERIFIED, adminUrl, manualOf, manKinds, shipReady, courierName, statuses, statusName, deadlineFor, lockerOf, LOCKER_RE, screenOf, sellyScreenUrl, TRACK_URL, isDownloaded } from './przesylkiStan.js?v=e1beff35';
import { startCreate, startStatus, downloadLabels } from './przesylkiWynik.js?v=e1beff35';
import { startManual, startInspect } from './przesylkiReczne.js?v=e1beff35';
import { rowPay, rowStatus, isCancelled } from './przesylkiKontrola.js?v=e1beff35';

// ─── Stan widoku ↔ adres: #/przesylki/<kurier>?status=3,5&q=..&page=2&size=50&sort=total&dir=desc ──
// Filtry, strona i sortowanie żyją w adresie (link do widoku działa, „Wstecz” wraca do poprzedniego).

export const SIZES = [10, 25, 50, 100], DEF_SIZE = 25;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const numStr = s => (s !== '' && Number.isFinite(Number(s)) ? s : '');
const csvIds = s => String(s || '').split(',').map(x => x.trim()).filter(x => /^\d{1,12}$/.test(x)).slice(0, 50).join(',');
export const activeFilters = Q => ['status', 'from', 'to', 'vmin', 'vmax', 'deliv', 'locker', 'warn', 'dl', 'all'].filter(k => Q[k]).length + (Q.label !== 'none' ? 1 : 0);

/** Filtry kolejki poza wyszukiwarką, sortowaniem i stronami (wspólny listView: `extra`) — walidacja wartości z adresu. */
export const EXTRA = {
  read: get => {
    const g = k => String(get(k) || '').slice(0, 300);
    return {
      status: csvIds(g('status')), from: DAY.test(g('from')) ? g('from') : '', to: DAY.test(g('to')) ? g('to') : '',
      vmin: numStr(g('vmin')), vmax: numStr(g('vmax')), deliv: csvIds(g('deliv')),
      label: ['with', 'all'].includes(g('label')) ? g('label') : 'none', locker: ['bad', 'missing'].includes(g('locker')) ? g('locker') : '',
      dl: g('dl') === 'risk' ? 'risk' : '',   // „Zagrożone terminem” (ryzyko / nie zdąży przed 6 I)
      // „Wszystkie statusy” (także anulowane, nieopłacone, zrealizowane); link do jednego zamówienia (karta → utwórz / sprawdź budowę) też nie zawęża
      all: g('all') === '1' || /^\d{1,12}$/.test(g('create')) || /^\d{1,12}$/.test(g('inspect')) ? '1' : '',
      warn: g('warn') === 'only' ? 'only' : '',   // „Z ostrzeżeniami” (Sprawdź przed nadaniem)
      scope: ['all', 'mapped'].includes(g('scope')) ? g('scope') : '',   // '' = domyślnie (serwer: „wszystkie”, gdy nic nie przypisano)
      inspect: /^\d{1,12}$/.test(g('inspect')) ? g('inspect') : '',     // jednorazowo: „Sprawdź budowę formularza” z karty zamówienia
    };
  },
  write: (Q, p) => { for (const k of ['status', 'from', 'to', 'vmin', 'vmax', 'deliv', 'locker', 'warn', 'dl', 'all', 'scope']) if (Q[k]) p.set(k, Q[k]); if (Q.label && Q.label !== 'none') p.set('label', Q.label); },
  clear: { status: '', from: '', to: '', vmin: '', vmax: '', deliv: '', locker: '', warn: '', dl: '', all: '', label: 'none' },
  active: activeFilters,
};
/** Gotowe widoki kolejki („Widoki ▾”): [nazwa, parametry adresu, opis]. Kolejka domyślnie = zakres kafla „Do nadania” na Pulpicie, najstarsze pierwsze. */
export const SHIP_VIEWS = [
  ['Do wysyłki dziś', '', 'Zamówienia bez etykiety w statusach gotowych do nadania, od najstarszego — jak kafel „Do nadania” na Pulpicie (widok domyślny)'],
  ['Najnowsze najpierw', 'sort=date&dir=desc', 'Zamówienia do nadania od najnowszego'],
  ['Bez etykiety — wszystkie statusy', 'all=1', 'Każde zamówienie bez numeru przesyłki, także anulowane, nieopłacone i zrealizowane'],
  ['Nadane (z etykietą)', 'label=with', 'Zamówienia, dla których etykieta już jest wygenerowana'],
  ['Wszystkie (z etykietą i bez)', 'label=all', 'Cała kolejka, niezależnie od tego, czy etykieta już jest'],
];
/** Zakładki przewoźników niosą filtry wspólne (status, daty, etykieta, „wszystkie statusy”, rozmiar strony) — reszta dotyczy jednego przewoźnika. */
export const tabQs = () => {
  const Q = S.Q, p = new URLSearchParams();
  if (!Q) return '';
  for (const k of ['status', 'from', 'to', 'all']) if (Q[k]) p.set(k, Q[k]);
  if (Q.label && Q.label !== 'none') p.set('label', Q.label);
  if (Q.size && Q.size !== DEF_SIZE) p.set('size', String(Q.size));
  const s = p.toString();
  return s ? '?' + s : '';
};

// ─── Kolejka: dane ──────────────────────────────────────────────────────────

// Pola „Szukaj w ▾” kolejki (klucze = allowlista SHIP_SEARCH w worker/modules/shipping.js); null = wszystkie
export const SHIP_SEARCH_IN = [
  { key: 'number', label: 'numer zamówienia', tip: 'Numer zamówienia' },
  { key: 'name', label: 'odbiorca', tip: 'Imię, nazwisko i firma odbiorcy' },
  { key: 'city', label: 'miasto i kod', tip: 'Miasto i kod pocztowy z adresu wysyłki' },
  { key: 'locker', label: 'paczkomat', tip: 'Paczkomat / punkt odbioru' },
  { key: 'tracking', label: 'nr przesyłki', tip: 'Numer listu przewozowego' },
  { key: 'delivery', label: 'sposób dostawy', tip: 'Nazwa sposobu dostawy' },
];
const COUNT_CHECKED = new Set();
export function queueParams(Q, key, searchIn) {
  const p = { courier: key, page: Q.page, pageSize: Q.size, sort: Q.sort, dir: Q.dir, label: Q.label };
  if (!Q.all) p.ready = true;   // zakres kafla „Do nadania” (serwer: shipReadyScope); wybrany status / daty mają pierwszeństwo
  if (Q.scope) p.scope = Q.scope;
  if (Q.q) p.q = Q.q;
  if (Q.q && searchIn) p.searchIn = searchIn;
  if (Q.status) p.statusIds = Q.status.split(',');
  if (Q.from) p.dateFrom = Q.from;
  if (Q.to) p.dateTo = Q.to;
  if (Q.vmin) p.valueMin = Number(Q.vmin);
  if (Q.vmax) p.valueMax = Number(Q.vmax);
  if (Q.deliv) p.deliveryIds = Q.deliv.split(',');
  if (Q.locker) p.locker = Q.locker;
  if (Q.warn) p.warn = Q.warn;
  if (!COUNT_CHECKED.has(key)) { COUNT_CHECKED.add(key); p.checkCounts = true; }   // raz na przewoźnika w sesji: liczniki zakładek vs świeży odczyt kopii D1
  return p;
}

const SORT_VAL = {
  number: r => Number(r.id), date: r => r.date, age: r => r.date, client: r => norm(fullName(r.lastName, r.firstName) || r.company), city: r => r.city, locker: r => lockerOf(r),
  status: r => statusName(r.statusId), total: r => (r.total == null || r.total === '' ? null : Number(r.total)), tracking: r => r.tracking, delivery: r => r.delivery,
};
const SHIP_OF = { number: r => [r.number], name: r => [r.firstName, r.lastName, r.company], city: r => [r.city, r.postcode], locker: r => [r.locker], tracking: r => [r.tracking], delivery: r => [r.delivery] };
const shipSearchText = (r, keys) => (keys && keys.length ? keys.filter(k => SHIP_OF[k]) : Object.keys(SHIP_OF)).flatMap(k => SHIP_OF[k](r));
/** Zapasowy backend zwraca całą kolejkę bez `total` — wtedy filtrujemy, sortujemy i dzielimy na strony tutaj (te same reguły co Worker). */
export function localPage(all, Q, searchIn) {
  const st = Q.status ? Q.status.split(',') : [], dv = Q.deliv ? Q.deliv.split(',') : [], q = String(Q.q || '').trim();
  const rows = all.filter(r => (!st.length || st.includes(String(r.statusId))) && (!dv.length || dv.includes(String(r.deliveryId)))
    && (Q.label === 'all' || (Q.label === 'with' ? !!r.tracking : !r.tracking))
    && (!Q.from || String(r.date).slice(0, 10) >= Q.from) && (!Q.to || String(r.date).slice(0, 10) <= Q.to)
    && (!Q.vmin || Number(r.total) >= Number(Q.vmin)) && (!Q.vmax || Number(r.total) <= Number(Q.vmax))
    && (Q.locker !== 'bad' || (lockerOf(r) && !LOCKER_RE.test(lockerOf(r)))) && (Q.locker !== 'missing' || !lockerOf(r))
    && (!Q.warn || activeWarns(r).length)
    && (!q || matchSearch(shipSearchText(r, searchIn), q)));
  const f = SORT_VAL[Q.sort] || SORT_VAL.date, k = (Q.dir === 'asc' ? 1 : -1) * (Q.sort === 'age' ? -1 : 1);
  rows.sort((a, b) => {
    const x = f(a), y = f(b), ex = x == null || x === '', ey = y == null || y === '';
    if (ex || ey) return ex && ey ? 0 : ex ? 1 : -1;
    return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'pl', { numeric: true })) * k;
  });
  return { rows: rows.slice((Q.page - 1) * Q.size, Q.page * Q.size), total: rows.length, waiting: all.filter(r => !r.tracking).length };
}

// ─── Kolejka: tabela ────────────────────────────────────────────────────────

const ageDays = d => { const t = Date.parse(String(d || '').replace(' ', 'T')); return Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 864e5)) : null; };
const ageText = n => (n == null ? '—' : n === 0 ? 'dziś' : cnt(n, 'dzień', 'dni', 'dni'));
const short = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

// ─── „Sprawdź przed nadaniem”: ostrzeżenia z kopii zamówień (Worker, lib/orderChecks.js) — tylko informacja, nadania nie blokują ───
/** Aktywne (niepominięte) ostrzeżenia wiersza kolejki. */
export const activeWarns = r => (Array.isArray(r && r.warns) ? r.warns.filter(w => w && !w.skipped) : []);
/** Znacznik ⚠ w wierszu: liczba ostrzeżeń, w podpowiedzi ich treść (kody reguł bez danych osobowych). */
export function warnMark(r) {
  const w = activeWarns(r);
  if (!w.length) return null;
  return el('div', { class: 'cell-sub ship-warn tip', 'data-warn': w.map(x => x.code).join(','),
    title: 'Sprawdź przed nadaniem (nie blokuje nadania):\n' + w.map(x => '• ' + x.text).join('\n') + '\nPominąć ostrzeżenie możesz w karcie zamówienia.' },
    '⚠ ' + (w.length === 1 ? w[0].text : cnt(w.length, 'ostrzeżenie', 'ostrzeżenia', 'ostrzeżeń')));
}

/** Znacznik terminu („zdąży przed 6 I” / „ryzyko” / „nie zdąży”) przy zamówieniu bez etykiety; poza oknem listopad–6.01 i dla nadanych — brak. */
export function deadlineMarkNode(key, r) {
  if (r.tracking) return null;
  const d = deadlineFor(key);
  return d ? el('div', { class: 'cell-sub ship-dl tip ' + d.level, 'data-dl': d.level, title: d.tip }, (d.level === 'ok' ? '✓ ' : '⚠ ') + d.text) : null;
}

/** Ustawienia Przesyłek → „Sprawdź przed nadaniem”: które reguły są włączone (domyślnie wszystkie). rules: [{ code, label, tip, on }] z shipping:meta. */
export function checksCard(rules, onSaved) {
  const res = el('span', { class: 'muted small', id: 'shipChkRes', role: 'status' });
  const boxes = (rules || []).map(r => el('input', { type: 'checkbox', value: r.code, checked: r.on || null, id: 'shipChk-' + r.code }));
  const save = el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipChkSave', title: 'Zapisuje, które sprawdzenia panel wykonuje przed nadaniem — wspólne dla wszystkich użytkowników', onclick: async () => {
    save.disabled = true; res.textContent = 'Zapisuję…';
    try {
      const r = await api('shipping:checksSet', { off: boxes.filter(b => !b.checked).map(b => b.value) });
      res.textContent = 'Zapisano.'; if (onSaved) onSaved(r && r.rules);
    } catch (e) { res.textContent = 'Nie udało się zapisać: ' + (e.message || 'błąd') + ' — spróbuj ponownie.'; }
    save.disabled = false;
  } }, 'Zapisz sprawdzenia');
  return el('div', { class: 'card', id: 'shipChkCard' },
    el('div', { class: 'card-head' }, el('h2', null, 'Sprawdź przed nadaniem'),
      el('div', { class: 'sub' }, 'Panel ostrzega znakiem ⚠ w kolejce i w karcie zamówienia o możliwych pomyłkach. To tylko podpowiedź — nadania nie blokuje. Wyłącz sprawdzenie, które daje fałszywe alarmy.')),
    boxes.length ? el('div', { class: 'ship-chk-list', id: 'shipChkList' }, (rules || []).map((r, i) => el('label', { class: 'ship-chk tip', title: r.tip, for: 'shipChk-' + r.code }, boxes[i], ' ', r.label)))
      : el('p', { class: 'muted' }, 'Lista sprawdzeń jest niedostępna (serwer zapasowy).'),
    boxes.length ? el('div', { class: 'ord-actions' }, save, res) : null);
}

/** Stan płatności pod kwotą (ta sama definicja co lista Zamówień); kłopotliwy — wyróżniony. */
function payNote(r) {
  const p = rowPay(r), bad = p.state === 'unpaid' || p.state === 'partial';
  return el('div', { class: 'cell-sub' }, el('span', { class: 'tip', 'data-pay': p.state, title: p.tip }, bad ? el('strong', null, p.label.toLowerCase()) : p.label.toLowerCase()));
}

/** Kolumny kolejki dla wspólnej listy (core/listView.js): komórki zwracają <td>, nagłówki mają tooltipy i sortowanie jak w adresie (`sort=`). */
export function columns(key) {
  const manual = !!manualOf(key), isIn = key === 'inpost';
  const cols = [
    { key: 'order', label: 'Zamówienie', sorts: [{ sort: 'number', label: 'Nr', tip: 'Sortuj po numerze zamówienia' }, { sort: 'date', label: 'Data', tip: 'Sortuj po dacie złożenia (najpierw najstarsze)', firstDir: 'asc' }],
      tip: 'Numer zamówienia (otwiera szczegóły w panelu), data złożenia i ile czeka (wyróżnione — 3 dni lub dłużej), zamówione produkty, uwaga ⚑ i komentarz klienta',
      cell: r => {
        const age = ageDays(r.date), notes = [r.attention ? '⚑ ' + r.attention : '', r.comment || ''].filter(Boolean).join(' · ');
        return el('td', { class: 'ship-no' }, el('a', { href: '#/zamowienia/' + encodeURIComponent(r.id), class: 'cell-name', title: 'Otwórz zamówienie ' + (r.number || r.id) }, r.number || r.id),
          el('div', { class: 'cell-sub nw' }, dateStr(r.date), age == null ? null : el('span', { class: 'ship-age' + (age >= 3 ? ' ship-old' : ''), title: 'Złożone ' + (age === 0 ? 'dziś' : ageText(age) + ' temu') + (age >= 3 ? ' — czeka długo' : '') }, ' · ' + ageText(age))),
          r.productsText ? el('div', { class: 'cell-sub ship-prods', title: r.productsText }, short(r.productsText, 60)) : null,
          warnMark(r), deadlineMarkNode(key, r),
          notes ? el('div', { class: 'cell-sub ship-notes' + (r.attention ? ' ship-attn' : ''), title: 'Uwaga do zamówienia (⚑) i komentarz klienta: ' + notes }, short(notes, 80)) : null);
      } },
    { key: 'client', label: 'Odbiorca', sort: true, tip: 'Dane do wysyłki z zamówienia: imię i nazwisko lub firma, ulica, kod pocztowy i miejscowość', tipHeader: true,
      cell: r => { const name = fullName(r.firstName, r.lastName); return el('td', { class: 'ship-addr' }, el('div', { class: 'cell-name' }, name || r.company || '—'), name && r.company ? el('div', { class: 'cell-sub' }, r.company) : null,
        r.street ? el('div', { class: 'cell-sub' }, r.street) : null, el('div', { class: 'cell-sub' }, [r.postcode, r.city].filter(Boolean).join(' '))); } },
    { key: 'delivery', label: 'Dostawa', sort: true, tip: 'Sposób dostawy wybrany przez klienta (od niego zależy przewoźnik — patrz „Ustawienia przewoźników”)', tipHeader: true,
      cell: r => el('td', null, el('div', null, r.delivery || '—'), !isIn && r.locker ? el('div', { class: 'cell-sub', title: 'Punkt odbioru wybrany w zamówieniu' }, 'punkt: ' + r.locker) : null) },
  ];
  if (isIn) cols.push({ key: 'locker', label: 'Paczkomat', sort: true, tipHeader: true,
    tip: 'Paczkomat odbiorcy wybrany w zamówieniu. Możesz go poprawić — przy tworzeniu listu nowy kod zapiszemy w zamówieniu w Selly (stamtąd czyta go integracja InPost). Nieprawidłowy kod jest podświetlony.',
    cell: r => el('td', null, el('input', { type: 'text', class: 'ship-locker' + (lockerOf(r) && !LOCKER_RE.test(lockerOf(r)) ? ' bad' : ''), 'data-id': r.id, value: lockerOf(r), placeholder: 'brak', 'aria-label': 'Paczkomat dla zamówienia ' + (r.number || r.id),
      title: 'Paczkomat odbiorcy (np. WAW01M), wybrany przez klienta w zamówieniu. Jeśli go poprawisz, przy tworzeniu listu zapiszemy nowy kod w zamówieniu w Selly. Czerwona ramka = nieprawidłowy kod.',
      oninput: ev => { const v = ev.target.value.trim(); S.lockers.set(String(r.id), v); ev.target.classList.toggle('bad', !!v && !LOCKER_RE.test(v)); } })) });
  cols.push(
    { key: 'total', label: 'Wartość', sort: true, num: true, tip: 'Wartość zamówienia po rabatach, z dostawą (zł) i stan płatności: opłacone, niedopłata, nieopłacone albo pobranie — jak na liście Zamówień', tipHeader: true,
      cell: r => el('td', { class: 'n nw' }, r.total == null || r.total === '' ? null : money(r.total), payNote(r)) },
    { key: 'status', label: 'Status', sort: true, tip: 'Aktualny status zamówienia w Selly (kolor wg rodzaju statusu)', tipHeader: true,
      cell: r => { const st = rowStatus(r); return el('td', null, statusPill(st, orderStatusTone(st), 'Status zamówienia: ' + st)); } },
    { key: 'tracking', label: 'Przesyłka', sort: true, tipHeader: true, tip: manual ? 'Numer przesyłki, jeśli została już utworzona w Selly. Puste = jeszcze nienadane.'
      : 'Stan listu przewozowego: brak, utworzony (numer przesyłki) albo etykieta już pobrana w tej przeglądarce', cell: r => el('td', null, shipState(key, r)) },
    { key: 'actions', label: 'Akcje', tipHeader: true, tip: manual ? 'Utworzenie przesyłki w panelu Selly i inne akcje dla zamówienia' : 'Utworzenie listu przewozowego, pobranie etykiety i inne akcje dla zamówienia',
      cell: r => el('td', { class: 'ship-act' }, rowActions(key, r)) });
  return cols;
}

/** Małe menu „▾” w wierszu: linki (<a>, działa Ctrl+klik) i akcje. items: [{ label, href?, ext?, run?, tip, write? }] */
export function rowMenu(r, items) {
  const btn = el('button', { type: 'button', class: 'ghost small-btn ship-more', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Więcej akcji dla zamówienia ' + (r.number || r.id),
    title: 'Więcej akcji: zamówienie w panelu i w Selly, śledzenie, zmiana statusu' }, '▾');
  const pop = el('div', { class: 'menu-pop', role: 'menu', hidden: true }, items.filter(Boolean).map(it => (it.href
    ? el('a', { class: 'menu-item', role: 'menuitem', href: it.href, title: it.tip || null, target: it.ext ? '_blank' : null, rel: it.ext ? 'noopener' : null, onclick: () => close() }, it.label)
    : el('button', { type: 'button', class: 'menu-item', role: 'menuitem', title: it.tip || null, write: it.write || null, disabled: !!it.disabled, onclick: () => { close(); it.run(); } }, it.label))));
  const wrap = el('span', { class: 'menu ship-rowmenu' }, btn, pop);
  const onDoc = ev => { if (!wrap.contains(ev.target)) close(); };
  function close() { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('mousedown', onDoc, true); }
  btn.addEventListener('click', () => {
    if (!pop.hidden) { close(); return; }
    pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); document.addEventListener('mousedown', onDoc, true);
    const f = pop.querySelector('.menu-item'); if (f) f.focus();
  });
  wrap.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !pop.hidden) { ev.stopPropagation(); close(); btn.focus(); } });
  return wrap;
}

function rowActions(key, r) {
  const m = manualOf(key), name = courierName(key), scr = screenOf(key);
  const orderSelly = adminUrl() + '?a=zamowienia.view&id=' + encodeURIComponent(r.id);
  let main;
  if (m && r.tracking) {
    main = el('a', { class: 'btn-secondary small ship-selly', 'data-id': r.id, href: sellyScreenUrl(key, r) || orderSelly, target: '_blank', rel: 'noopener',
      title: 'Otwiera w nowej karcie ekran „Przesyłki ' + name + '” w panelu Selly wyszukany po numerze ' + (r.number || r.id) }, 'Zobacz w Selly ↗');
  } else if (m) {
    const off = isCancelled(r), ready = shipReady(key, 'create');
    main = el('button', { type: 'button', class: 'secondary small-btn ship-mk ship-man', write: 'przesylki', 'data-id': r.id, disabled: !ready || off,
      title: off ? 'Zamówienie jest anulowane lub odrzucone — przesyłki nie tworzymy. Jeśli paczka ma jechać, najpierw zmień status.' : ready ? KIND.create.tip : 'Utwórz przesyłkę: ' + MSG_UNVERIFIED, onclick: () => startManual([r], 'create') }, 'Utwórz przesyłkę');
  } else if (r.tracking) {
    main = el('button', { type: 'button', class: 'secondary small-btn ship-lbl', 'data-id': r.id, title: 'Pobierz etykietę PDF tej przesyłki (nr ' + r.tracking + ')',
      onclick: ev => downloadLabels([{ id: r.id, tracking: r.tracking }], ev.target) }, 'Pobierz etykietę');
  } else {
    const off = isCancelled(r);
    main = el('button', { type: 'button', class: 'secondary small-btn ship-mk', write: 'przesylki', 'data-id': r.id, disabled: off,
      title: off ? 'Zamówienie jest anulowane lub odrzucone — listu nie tworzymy. Jeśli paczka ma jechać, najpierw zmień status.' : 'Utworzy list przewozowy ' + name + ' dla tego zamówienia (najpierw pokażemy podsumowanie do potwierdzenia)', onclick: () => startCreate([r]) }, 'Utwórz przesyłkę');
  }
  const track = r.tracking && TRACK_URL[key] ? TRACK_URL[key] + encodeURIComponent(r.tracking) : '';
  return el('div', { class: 'ship-acts' }, main, rowMenu(r, [
    { label: 'Otwórz zamówienie', href: '#/zamowienia/' + encodeURIComponent(r.id), tip: 'Szczegóły zamówienia w panelu (Ctrl+klik — nowa karta)' },
    { label: 'Zamówienie w Selly ↗', href: orderSelly, ext: true, tip: 'Otwiera to zamówienie w panelu administracyjnym Selly w nowej karcie' },
    m && !r.tracking && manKinds(key).includes('buffer') ? { label: 'Prześlij do bufora', write: 'przesylki', disabled: !shipReady(key, 'buffer') || isCancelled(r),
      tip: shipReady(key, 'buffer') ? KIND.buffer.tip : 'Prześlij do bufora: ' + MSG_UNVERIFIED, run: () => startManual([r], 'buffer') } : null,
    m && m.inspect && ctx.boot && ctx.boot.isAdmin ? { label: 'Sprawdź budowę formularza (Selly)', tip: 'Tylko administrator: otwiera formularz „Utwórz przesyłkę” ' + name + ' z Selly na Twojej sesji (jak przycisk w Selly, nic nie zapisuje w Selly) i pokazuje samą budowę — pola, przyciski, zapis — bez danych zamówienia. Potem można ją zapisać i zatwierdzić dla panelu.',
      run: () => startInspect(r) } : null,
    m && !r.tracking && scr ? { label: 'Utwórz w Selly ↗', href: sellyScreenUrl(key, r), ext: true, tip: 'Otwiera w nowej karcie ekran „Przesyłki ' + name + '” w Selly wyszukany po numerze ' + (r.number || r.id) + ' — tam „Utwórz przesyłkę” lub „Prześlij do bufora”' } : null,
    !m && scr ? { label: 'Przesyłki ' + name + ' w Selly ↗', href: sellyScreenUrl(key, r), ext: true, tip: 'Ekran przesyłek ' + name + ' w Selly, wyszukany po numerze zamówienia' } : null,
    track ? { label: 'Śledź przesyłkę ↗', href: track, ext: true, tip: 'Strona śledzenia przesyłki u przewoźnika ' + name + ' (nowa karta)' } : null,
    { label: 'Zmień status…', write: ['przesylki', 'zamowienia'], tip: 'Zmień status tego zamówienia w Selly', run: () => startStatus([String(r.id)]) },
  ]));
}

function shipState(key, r) {
  const m = manualOf(key);
  if (!r.tracking) return el('span', { class: 'muted ship-none', title: m ? 'Przesyłka nie została jeszcze utworzona (brak numeru przesyłki w zamówieniu)' : 'List przewozowy jeszcze nie utworzony' }, m ? 'nienadana' : 'brak listu');
  const got = !m && isDownloaded(r.id);
  return [el('div', { class: 'nw ship-trk' }, r.tracking),
    el('div', { class: 'cell-sub' }, el('span', { class: 'ship-st' + (got ? ' ok' : ''), title: m ? 'Przesyłka utworzona (numer zapisany w zamówieniu w Selly)' : got ? 'Etykieta tej przesyłki była już pobrana w tej przeglądarce' : 'List utworzony — etykiety jeszcze nie pobierano w tej przeglądarce' },
      m ? 'utworzona w Selly' : got ? 'etykieta pobrana' : 'list utworzony'))];
}


/** Przyklejony dolny pasek akcji masowych (jak „Zapisz” w Selly) — węzły po „Wyczyść zaznaczenie” (liczbę zaznaczonych, także z innych stron, pokazuje listView). */
export function barActions(key, sel) {
  const n = sel.length, m = manualOf(key), withT = sel.filter(r => r.tracking), noT = sel.filter(r => !r.tracking);
  return [
    el('button', { type: 'button', class: 'secondary', write: ['przesylki', 'zamowienia'], id: 'shipStatusSel', disabled: !n,
      title: n ? 'Zmień status zaznaczonych zamówień w Selly (np. na „Nadane” po oddaniu paczek)' : 'Najpierw zaznacz zamówienia w tabeli',
      onclick: () => startStatus([...S.sel.values()].map(r => String(r.id))) }, 'Zmień status (' + n + ')'),
    m ? (screenOf(key) ? sellyLink('Przesyłki ' + courierName(key) + ' w Selly ↗', sellyScreenUrl(key), 'Otwiera ekran przesyłek ' + courierName(key) + ' w panelu Selly w nowej karcie') : null)
      : el('button', { type: 'button', class: 'secondary', id: 'shipLabelsSel', disabled: !withT.length,
        title: withT.length ? 'Pobierz etykiety PDF zaznaczonych zamówień, które mają numer przesyłki (kilka — jeden PDF; gdy się nie da połączyć, archiwum ZIP)' : 'Żadne z zaznaczonych zamówień nie ma jeszcze listu przewozowego',
        onclick: ev => downloadLabels(withT.map(r => ({ id: r.id, tracking: r.tracking })), ev.target) }, 'Pobierz etykiety (' + withT.length + ')'),
    ...(m ? manKinds(key).slice().reverse().map(kind => {
      const ready = shipReady(key, kind), K = KIND[kind];
      return el('button', { type: 'button', class: kind === 'create' ? 'primary' : 'secondary', write: 'przesylki', id: K.id, disabled: !ready || !noT.length,
        title: !ready ? K.many + ': ' + MSG_UNVERIFIED : noT.length ? (kind === 'create' ? 'Utworzy przesyłki ' + courierName(key) + ' dla zaznaczonych zamówień bez numeru przesyłki'
          : 'Przekaże do bufora ' + courierName(key) + ' zaznaczone zamówienia bez numeru przesyłki') + ' — formularzem Selly, po kolei, z wynikiem dla każdego (najpierw potwierdzenie)'
          : n ? 'Zaznaczone zamówienia mają już numer przesyłki' : 'Najpierw zaznacz zamówienia w tabeli',
        onclick: () => startManual(null, kind) }, K.many + ' (' + noT.length + ')');
    }) : []),
    m ? null : el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipCreate', disabled: !noT.length,
      title: noT.length ? 'Utworzy listy przewozowe u przewoźnika dla zaznaczonych zamówień bez numeru przesyłki (najpierw poprosimy o potwierdzenie)'
        : n ? 'Zaznaczone zamówienia mają już numer przesyłki — list przewozowy istnieje' : 'Najpierw zaznacz zamówienia w tabeli',
      onclick: () => startCreate() }, 'Utwórz listy przewozowe (' + noT.length + ')'),
  ];
}

// ─── Kolejka: filtry ────────────────────────────────────────────────────────

/** Kontrolki filtrów jednego przewoźnika: węzły sekcji panelu + referencje do ustawiania wartości z adresu. */
export function buildFilters(key, set) {
  const f = {};
  f.status = multiSelect({ id: 'shipStatusF', all: 'Wszystkie statusy', short: 'Status', noun: 'Status', none: false, tip: 'Tylko zamówienia w wybranych statusach (np. „Opłacone”) — można zaznaczyć kilka. Wpływa też na liczby przy przewoźnikach.', onChange: csv => set({ status: csv }) });
  f.label = el('select', { id: 'shipLabelF', 'aria-label': 'Etykieta', title: 'Domyślnie widać tylko zamówienia bez etykiety (do nadania). „Z etykietą” — np. aby pobrać etykiety jeszcze raz.', onchange: ev => set({ label: ev.target.value }) },
    el('option', { value: 'none' }, 'bez etykiety (do nadania)'), el('option', { value: 'with' }, 'z etykietą (nadane)'), el('option', { value: 'all' }, 'wszystkie'));
  f.range = dateRange({ idFrom: 'shipFrom', idTo: 'shipTo', titleFrom: 'Zamówienia złożone od tego dnia (włącznie)', titleTo: 'Zamówienia złożone do tego dnia (włącznie)', onChange: r => { const Q = S.Q || {}; if (r.from !== Q.from || r.to !== Q.to) set(r); } });
  const num = (id, label, tip, k) => el('input', { type: 'number', id, min: '0', step: '0.01', inputmode: 'decimal', class: 'ship-num', 'aria-label': label, title: tip, placeholder: label,
    onchange: ev => set({ [k]: numStr(ev.target.value.trim()) }) });
  f.vmin = num('shipVmin', 'od zł', 'Wartość zamówienia co najmniej (zł, po rabatach, z dostawą)', 'vmin');
  f.vmax = num('shipVmax', 'do zł', 'Wartość zamówienia najwyżej (zł, po rabatach, z dostawą)', 'vmax');
  f.deliv = multiSelect({ id: 'shipDelivF', all: 'Wszystkie sposoby dostawy', short: 'Dostawa', noun: 'Sposób dostawy', none: false, tip: 'Tylko wybrane sposoby dostawy spośród przypisanych do tego przewoźnika', onChange: csv => set({ deliv: csv }) });
  f.locker = key === 'inpost' ? el('select', { id: 'shipLockerF', 'aria-label': 'Paczkomat', title: 'Znajdź zamówienia z błędnym kodem paczkomatu (np. literówka) albo bez paczkomatu — przed utworzeniem listów', onchange: ev => set({ locker: ev.target.value }) },
    el('option', { value: '' }, 'wszystkie'), el('option', { value: 'bad' }, 'nieprawidłowy kod paczkomatu'), el('option', { value: 'missing' }, 'bez paczkomatu')) : null;
  f.warn = el('select', { id: 'shipWarnF', 'aria-label': 'Ostrzeżenia', title: '„Z ostrzeżeniami” — tylko zamówienia ze znakiem ⚠: możliwy dubel, opłacone a pobranie, zły kod pocztowy / telefon, paczkomat bez punktu, licencja bez danych orszaku',
    onchange: ev => set({ warn: ev.target.value }) }, el('option', { value: '' }, 'wszystkie'), el('option', { value: 'only' }, 'z ostrzeżeniami ⚠'));
  f.dl = el('select', { id: 'shipDlF', 'aria-label': 'Termin', title: '„Zagrożone terminem” — tylko gdy dla tego przewoźnika wychodzi „ryzyko” lub „nie zdąży” (orientacyjnie, wg godzin odbioru i czasu doręczenia z ustawień). Poza okresem listopad–6 stycznia filtr nic nie znajdzie.',
    onchange: ev => set({ dl: ev.target.value }) }, el('option', { value: '' }, 'wszystkie'), el('option', { value: 'risk' }, 'zagrożone terminem ⚠'));
  f.all = toggleSwitch({ id: 'shipAllSt', label: 'Wszystkie statusy', onChange: on => set({ all: on ? '1' : '' }),
    tip: 'Wyłączone: tylko zamówienia gotowe do nadania — jak kafel „Do nadania” na Pulpicie. Włączone: także anulowane, nieopłacone, zrealizowane i przekazane do SpeedMail oraz starsze niż 60 dni. Status wybrany niżej ma pierwszeństwo.' });
  const nodes = [
    filterSection('Etykieta', f.label, { tip: 'Czy zamówienie ma już list przewozowy (numer przesyłki)' }),
    filterSection('Zakres', f.all, { tip: 'Które statusy trafiają do kolejki, gdy nie wybierzesz konkretnego statusu' }),
    filterSection('Status zamówienia', f.status.node),
    filterSection('Data zamówienia', f.range.node),
    filterSection('Wartość zamówienia', el('div', { class: 'ship-vrange' }, f.vmin, el('span', { class: 'muted' }, '–'), f.vmax), { tip: 'Zakres wartości zamówienia z dostawą, w złotych' }),
    filterSection('Sposób dostawy', f.deliv.node),
    f.locker ? filterSection('Paczkomat', f.locker, { tip: 'Sprawdzenie kodów paczkomatów odbiorców (InPost)' }) : null,
    deadlineFor(key) ? filterSection('Termin (6 I)', f.dl, { tip: 'Zamówienia, które mogą nie dotrzeć przed datą docelową (ustawienia: Ustawienia przewoźników → Termin doręczenia)' }) : null,
    filterSection('Sprawdź przed nadaniem', f.warn, { tip: 'Ostrzeżenia liczone z kopii zamówień panelu (bez zapytań do Selly); które sprawdzenia działają — w „Ustawieniach przewoźników”' }),
  ].filter(Boolean);
  return { f, nodes };
}

/** Kontrolki ← adres (po każdej zmianie trasy / wczytaniu). */
export function syncControls(f, Q, key) {
  f.label.value = Q.label;
  f.status.set(statuses().map(s => ({ key: String(s.id), label: s.name })), Q.status);
  f.range.from.value = Q.from; f.range.to.value = Q.to;
  f.vmin.value = Q.vmin; f.vmax.value = Q.vmax;
  f.deliv.set(((S.meta && S.meta.deliveries) || []).filter(d => d.courier === key).map(d => ({ key: String(d.id), label: d.name })), Q.deliv);
  if (f.locker) f.locker.value = Q.locker;
  f.all.input.checked = !!Q.all;
  f.warn.value = Q.warn || '';
  if (f.dl) f.dl.value = Q.dl || '';
}

/** Pusta kolejka (bez filtrów): co się stało, co dalej i jedna akcja-link (listView: empty / emptyHint / emptyAction). */
export function emptyInfo(key) {
  const name = courierName(key), mapped = ((S.meta && S.meta.deliveries) || []).some(d => d.courier === key);
  if (!mapped) return { text: 'Żaden sposób dostawy nie jest przypisany do ' + name + ', więc kolejka jest pusta.', hint: 'Przypisz sposoby dostawy ze sklepu do przewoźnika — zamówienia z nimi trafią tutaj.',
    action: { href: '#/przesylki/ustawienia', id: 'shipNoMap', label: 'Ustawienia przewoźników', tip: 'Przypisz sposoby dostawy do przewoźników' } };
  return { text: 'Brak zamówień do nadania — żadne gotowe zamówienie nie czeka na list przewozowy.', hint: 'Nowe zamówienia z dostawą przypisaną do ' + name + ' pojawią się tu same. Zamówienia w innych statusach (np. nieopłacone) pokaże „Wszystkie statusy” w Filtrach.',
    action: { href: '#/przesylki/' + key + '?label=with', id: 'shipShowSent', label: 'Pokaż nadane', tip: 'Zamówienia z listem przewozowym — np. aby pobrać etykietę jeszcze raz' } };
}
