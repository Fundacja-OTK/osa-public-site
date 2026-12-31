// Pulpit: kafle „Sezon — co czeka” (do nadania wg przewoźnika, bez faktury, nieopłacone, braki SpeedMail, kontrola cen), „Dziś do zrobienia”
// z opisanymi ustawieniami, sprzedaż z 30 dni (wykres wartość / ilość), liczniki z trendem, otwarte statusy, najnowsze zamówienia, ostatnie zmiany i skróty. Dane: jedna akcja dashboard:get (tylko odczyt).
import { el, loadingBox, money, isUnavailable, syncedLabel, store } from '../core/ui.js?v=56c844f7';
import { api, ctx, writeMark } from '../core/client.js?v=56c844f7';
import { liveRefresh } from '../core/liveRefresh.js?v=56c844f7';
import { canSee } from '../lib/panelAuth.js?v=56c844f7';
import { costShown, costValue, costDefs, costBar, costTip, costLegend } from './chartCost.js?v=56c844f7';

const MODE_KEY = 'osa-pulpit-mode';
const TODO_KEY = 'osa-pulpit-todo';
const SEASON_KEY = 'osa-pulpit-season';   // { hide: true } = kafle sezonu schowane (ustawienie tej przeglądarki)
const TODO_DEF = { unpaidDays: 3, lowStock: 5 };
// Jedna sekcja zamiast dwóch: pozycja listy „Dziś do zrobienia”, którą pokazuje już kafel sezonu, nie powtarza się na liście (kafle = skróty).
// Przełącznik: false = dawny układ (lista pełna obok kafli). Gdy kafli nie widać (schowane / brak uprawnień), pozycja zostaje na liście.
const TODO_DEDUP = true;
const TODO_TILE = { unpaid: 'plSUnpaid' };
const zl = v => money(v) + ' zł';
const zl0 = v => Math.round(Number(v) || 0).toLocaleString('pl-PL') + ' zł';
const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs, ...kids) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) n.setAttribute(k, v);
  for (const c of kids) if (c != null) n.append(c);
  return n;
};
const orderHref = id => '#/zamowienia/' + encodeURIComponent(id);
const ddmm = d => d.slice(8, 10) + '.' + d.slice(5, 7);
const PL_DAYS = ['niedz.', 'pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.'];
const dayLabel = d => PL_DAYS[new Date(d + 'T12:00:00Z').getUTCDay()] + ' ' + ddmm(d) + '.' + d.slice(0, 4);

const QUICK = [
  ['zamowienia', 'Zamówienia', 'Lista zamówień z filtrami i zmianą statusu'],
  ['produkty', 'Produkty', 'Katalog produktów i stany'],
  ['klienci', 'Klienci', 'Lista klientów i notatki orszaków'],
  ['magazyny', 'Magazyny', 'Stany magazynowe i wysyłka SpeedMail'],
  ['przesylki', 'Przesyłki', 'Kolejka do nadania i etykiety'],
  ['zamkniecie-dnia', 'Zamknięcie dnia', 'Wieczorna kontrola: co zostało w połowie (nadane, opłacone nienadane, bez faktury, wpłaty) i numeracja faktur'],
  ['licencje', 'Raport licencji', 'Licencje na orszaki'],
];

let root = null, seq = 0, mode = 'value', live = null, touchedAt = 0, lastData = null;
const touchHosts = new WeakSet();
// Kafel „Zadania w tle” (tylko administrator): puls crona z health:get (Worker lib/jobPulse.js); pobierany najwyżej co 5 min (ocena stanu co 10 min)
const JOBS_EVERY_MS = 5 * 60 * 1000;
let jobs = null, jobsAt = 0, backup = null;
function loadJobs() {
  if (!(ctx.boot && ctx.boot.isAdmin)) return Promise.resolve();
  if (jobs && Date.now() - jobsAt < JOBS_EVERY_MS) return Promise.resolve();
  return api('health:get', {}).then(h => { jobs = h && h.jobs ? h.jobs : null; backup = (h && h.backup) || null; jobsAt = Date.now(); }).catch(() => { /* kafel po prostu się nie pokaże */ });
}
function jobsTile() {
  if (!jobs || !Array.isArray(jobs.rows) || !(ctx.boot && ctx.boot.isAdmin)) return null;
  const bad = jobs.rows.filter(r => r.state === 'err' || r.state === 'stale');
  return tile('plJobs', 'Zadania w tle', [el('span', { class: 'pl-big' }, bad.length ? String(bad.length) : '✓'), el('span', { class: 'pl-unit' }, bad.length ? (bad.length === 1 ? 'nie działa' : 'nie działają') : 'działają')],
    bad.length ? el('span', { class: 'pl-warn' }, bad.map(r => r.title).join(', ')) : jobs.rows.length + ' zadań bez problemu',
    'Synchronizacja, samosprawdzenie 05:30, strażnik SpeedMail, automat cen, obserwator Selly, zdjęcia, uzgadnianie. O problemie przychodzi e-mail; szczegóły w „Stan systemu” (tylko administrator).', '#/zgloszenia-osa');
}

/** Kafel tylko w czasie awarii Apps Script / wysyłki e-maili (administrator). */
function backupTile() {
  if (!backup || !(ctx.boot && ctx.boot.isAdmin)) return null;
  return tile('plBackup', backup.exec ? 'Serwer zapasowy' : 'E-maile z panelu', [el('span', { class: 'pl-big' }, '!'), el('span', { class: 'pl-unit' }, backup.exec ? 'nie działa' : 'nie wychodzą')],
    el('span', { class: 'pl-warn' }, 'Panel działa bez tego' + (backup.pending ? '; e-maile czekają: ' + backup.pending : '')),
    'Działa dalej: ' + backup.works + '. Nie działa: ' + backup.broken + '. Szczegóły w „Stan systemu” (tylko administrator).', '#/zgloszenia-osa');
}

/** Progi „Dziś do zrobienia” zapamiętane w przeglądarce (z domyślnymi i w dozwolonych granicach). */
export function todoSettings() {
  const v = store(TODO_KEY) || {};
  const n = (x, lo, hi, d) => { const k = Math.floor(Number(x)); return Number.isFinite(k) ? Math.min(hi, Math.max(lo, k)) : d; };
  return { unpaidDays: n(v.unpaidDays, 1, 30, TODO_DEF.unpaidDays), lowStock: n(v.lowStock, 1, 1000, TODO_DEF.lowStock) };
}
const shiftDay = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);

/** Okres listy za licznikiem z 60 dni — bez niego lista pokazywała też starsze zamówienia (5 na kaflu, 8 na liście). */
const since = d => (d && d.today ? '&from=' + shiftDay(d.today, -59) : '');

/**
 * Tryb zapasowy: pulpit z najnowszych zamówień (najwyżej 400 z 30 dni). → [zdania] do paska nad kaflami ([] = pełne dane z bazy panelu).
 * noPrev: serwer zapasowy nie liczy poprzednich 30 dni — „0” to brak danych, a nie brak zamówień.
 */
export function backupNote(d) {
  if (!d || !d.degraded) return [];
  return ['Serwer zapasowy: liczby z ostatnich 30 dni, bez porównania z poprzednim okresem.', ...(d.partial ? ['Zamówień było więcej, niż zapas może pobrać — sumy i liczniki są ZANIŻONE.'] : [])];
}
export const noPrevText = d => (d && d.degraded ? 'Serwer zapasowy nie liczy poprzednich 30 dni — porównanie wróci razem z serwerem głównym.' : 'Brak zamówień w poprzednich 30 dniach — nie ma z czym porównać.');

function trend(cur, prev, what, d) {
  if (!prev) return el('span', { class: 'pl-trend flat tip', title: noPrevText(d) }, 'brak porównania');
  const pct = Math.round((cur - prev) / prev * 100);
  const cls = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  return el('span', { class: 'pl-trend-row' },
    el('span', { class: 'pl-trend tip ' + cls, title: 'Zmiana względem poprzednich 30 dni (' + what + ': ' + prev + ' → ' + cur + ').' }, (pct > 0 ? '▲ +' : pct < 0 ? '▼ ' : '● ') + pct + '%'),
    el('span', { class: 'pl-trend-note' }, 'do poprzednich 30 dni'));
}

function tile(id, label, main, sub, tip, href) {
  const body = [el('div', { class: 'pl-tile-label tip', title: tip }, label), el('div', { class: 'pl-tile-main' }, ...main), sub ? el('div', { class: 'pl-tile-sub' }, sub) : null];
  return href ? el('a', { class: 'pl-tile', id, href }, ...body, el('span', { class: 'pl-tile-go', 'aria-hidden': 'true' }, '›')) : el('div', { class: 'pl-tile', id }, ...body);
}

function tiles(d) {
  const k = d.kpi;
  const pairs = n => [el('span', { class: 'pl-big' }, String(n)), el('span', { class: 'pl-unit' }, n === 1 ? 'zamówienie' : 'zamówień')];
  const big = n => [el('span', { class: 'pl-big' }, n == null ? '—' : n.toLocaleString('pl-PL'))];
  return el('div', { class: 'pl-tiles' },
    tile('plToday', 'Dziś', pairs(k.ordersToday), 'wartość: ' + zl(k.valueToday), 'Zamówienia złożone dziś (czas sklepu), bez anulowanych. Wartość po rabatach i kuponach, z dostawą, brutto.'),
    tile('plWeek', 'Ostatnie 7 dni', pairs(k.orders7), 'wartość: ' + zl(k.value7), 'Zamówienia z ostatnich 7 dni łącznie z dzisiejszym, bez anulowanych. Wartość po rabatach i kuponach, z dostawą, brutto.'),
    tile('plMonth', 'Ostatnie 30 dni', pairs(k.orders30), el('div', null, el('div', null, 'wartość: ' + zl(k.value30)), trend(k.orders30, k.prevOrders30, 'zamówienia', d)),
      'Zamówienia z ostatnich 30 dni łącznie z dzisiejszym, bez anulowanych. Trend porównuje z 30 dniami wcześniej.'),
    tile('plTotal', 'Wszystkie zamówienia', big(k.totalOrders), 'w całej historii sklepu', 'Liczba wszystkich zamówień zapisanych w panelu (w każdym statusie), z ostatniej synchronizacji z Selly.', '#/zamowienia'),
    tile('plClients', 'Klienci', big(k.totalClients), 'konta i dane z zamówień', 'Liczba klientów zapisanych w panelu (z ostatniej synchronizacji z Selly).', '#/klienci'),
    tile('plProducts', 'Dostępne produkty', big(k.availableProducts),
      k.lowStock ? el('span', { class: 'pl-warn' }, k.lowStock + ' bez stanu') : 'wszystkie ze stanem',
      'Produkty widoczne w sklepie. „Bez stanu” = widoczne, ale ze stanem 0 lub mniejszym (łącznie w magazynach wg Selly).', '#/produkty'),
    jobsTile(), backupTile());
}

// ─── Wykres słupkowy (SVG) ──────────────────────────────────────────────────

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

function chart(d, m) {
  const narrow = typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches;   // telefon: mniejszy układ współrzędnych = większe napisy osi
  const W = narrow ? 380 : 720, H = narrow ? 230 : 250, L = 56, R = 8, T = 10, B = 28, iw = W - L - R, ih = H - T - B, step = narrow ? 10 : 5;
  const vals = d.days.map(x => (m === 'value' ? x.value : x.count));
  const withCost = m === 'value' && costShown() && d.days.some(x => x.cost);   // koszt zakupu w słupku wartości (chartCost.js)
  const max = niceMax(Math.max(...vals, ...(withCost ? d.days.map(x => costValue(x.cost)) : []), 0));
  const fmt = m === 'value' ? zl0 : v => String(Math.round(v));
  const s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'pl-svg', role: 'img', 'aria-label': 'Wykres sprzedaży z ostatnich 30 dni' });
  const flat = !vals.some(v => v > 0);   // brak sprzedaży: sama linia zera (bez wymyślonej skali)
  for (let i = 0, last = null; i <= (flat ? 0 : 4); i++) {
    const y = T + ih - ih * i / 4, label = fmt(max * i / 4);
    if (label === last) continue;   // ta sama etykieta po zaokrągleniu (np. 1, 1, 1 przy 1–3 zamówieniach) — nie powtarzamy linii
    last = label;
    s.append(svg('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'pl-grid' }), svg('text', { x: L - 6, y: y + 4, class: 'pl-axis', 'text-anchor': 'end' }, label));
  }
  if (flat) s.append(svg('text', { x: L + iw / 2, y: T + ih / 2, class: 'pl-axis pl-none', 'text-anchor': 'middle' }, 'Brak sprzedaży w tym okresie'));
  const bw = iw / d.days.length;
  const tip = document.createElement('div');
  tip.className = 'pl-tip'; tip.hidden = true;
  const wrap = el('div', { class: 'pl-chart-wrap' }, s, tip), hatch = withCost ? costDefs(svg) : null;
  if (hatch) s.append(hatch.defs);
  d.days.forEach((x, i) => {
    const v = vals[i], h = max ? ih * v / max : 0, bx = L + i * bw;
    const g = svg('g', { class: 'pl-barg', 'data-date': x.date });
    g.append(svg('rect', { x: bx, y: T, width: bw, height: ih, class: 'pl-hit' }),
      svg('rect', { x: bx + bw * 0.16, y: T + ih - h, width: bw * 0.68, height: Math.max(h, v > 0 ? 1.5 : 0), rx: 2, class: 'pl-bar' + (x.date === d.today ? ' today' : '') + (v ? '' : ' zero') }),
      withCost ? costBar(svg, { x: bx + bw * 0.16, w: bw * 0.68, base: T + ih, k: max ? ih / max : 0, barH: h, top: T, cost: x.cost, hatch: hatch.fill }) : null);
    const show = () => {
      tip.replaceChildren(el('strong', null, dayLabel(x.date)), el('div', null, x.count + ' ' + (x.count === 1 ? 'zamówienie' : 'zamówień')), el('div', null, 'wartość: ' + zl(x.value) + ' brutto'),
        ...(withCost ? costTip(x.cost, { value: x.value, withShipping: true }) : []));
      tip.hidden = false;
      tip.style.left = Math.min(Math.max((bx + bw / 2) / W * 100, 12), 88) + '%';
    };
    g.addEventListener('mouseenter', show);
    g.addEventListener('mouseleave', () => { tip.hidden = true; });
    s.append(g);
    if (i % step === 0 ? d.days.length - 1 - i >= step / 2 : i === d.days.length - 1) s.append(svg('text', { x: bx + bw / 2, y: H - 8, class: 'pl-axis', 'text-anchor': i === 0 ? 'start' : i === d.days.length - 1 ? 'end' : 'middle' }, ddmm(x.date)));
  });
  return wrap;
}

function chartCard(d) {
  const body = el('div', { id: 'plChartBody' });
  const legend = el('div', { class: 'pl-legend' });
  const draw = () => { body.replaceChildren(chart(d, mode)); legend.replaceChildren(...[mode === 'value' ? costLegend(d.days.map(x => x.cost), draw, 'plCostLegend') : null].filter(Boolean)); legend.hidden = !legend.childElementCount; };
  const segs = el('div', { class: 'pl-segs', role: 'group', 'aria-label': 'Co pokazać na wykresie' });
  const seg = (m, label, tip) => el('button', { type: 'button', class: 'pl-seg', 'data-mode': m, 'aria-pressed': String(mode === m), title: tip,
    onclick: () => { mode = m; store(MODE_KEY, m); for (const b of segs.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.mode === m)); draw(); } }, label);
  segs.append(seg('value', 'Wartości zamówień', 'Słupki = suma wartości zamówień danego dnia (po rabatach i kuponach, z dostawą, brutto, bez anulowanych)'),
    seg('count', 'Ilość zamówień', 'Słupki = liczba zamówień złożonych danego dnia (bez anulowanych)'));
  draw();
  return el('section', { class: 'card pl-card pl-chart' },
    el('div', { class: 'pl-head' }, el('h2', null, 'Sprzedaż — ostatnie 30 dni'), segs,
      el('a', { class: 'pl-more', href: '#/raporty', title: 'Raporty sprzedaży: sprzedaż w czasie, produkty, klienci, regiony' }, 'Raporty sprzedaży ›')), legend, body);
}

// ─── Listy ──────────────────────────────────────────────────────────────────

function todoCard(d) {
  const rows = d.byStatus.length ? d.byStatus.map(s => el('a', { class: 'pl-row pl-todo', href: '#/zamowienia?status=' + encodeURIComponent(s.statusId) + since(d), 'data-status': s.statusId,
    title: 'Pokaż zamówienia w statusie „' + s.name + '” (' + s.count + ' z ostatnich 60 dni)' }, el('span', null, s.name), el('span', { class: 'pl-count' }, String(s.count)), el('span', { class: 'pl-chev', 'aria-hidden': 'true' }, '›')))
    : [el('div', { class: 'muted pl-none' }, 'Brak otwartych zamówień z ostatnich 60 dni.')];
  return el('section', { class: 'card pl-card', id: 'plTodo' }, el('div', { class: 'pl-head' }, el('h2', { class: 'tip', title: 'Zamówienia z ostatnich 60 dni w statusach, które jeszcze nie są zamknięte (poza wysłanymi, zrealizowanymi, anulowanymi i zwrotami).' }, 'Otwarte zamówienia wg statusu')), ...rows);
}

// ─── Dziś do zrobienia ─────────────────────────────────────────────────────

/** Opis pozycji: tekst, podpowiedź (co dokładnie liczy liczba) i adres listy z zastosowanym filtrem. */
export function todoItem(it, d) {
  const st = encodeURIComponent(it.statusId || '');
  const t = d.todo || {};
  switch (it.key) {
    case 'new': return { text: 'Nowe zamówienia do obsługi (' + it.name + ')', href: '#/zamowienia?status=' + st + since(d),
      tip: 'Zamówienia w statusie „' + it.name + '” z ostatnich 60 dni. Kliknij, by zobaczyć listę przefiltrowaną do tego statusu.' };
    case 'paid': return { text: 'Opłacone, jeszcze nieprzetworzone (' + it.name + ')', href: '#/zamowienia?status=' + st + since(d),
      tip: 'Zamówienia w statusie „' + it.name + '” z ostatnich 60 dni — klient zapłacił, a zamówienie nie poszło dalej (np. do wysyłki).' };
    case 'unpaid': return { text: 'Nieopłacone od ponad ' + t.unpaidDays + ' ' + (t.unpaidDays === 1 ? 'dnia' : 'dni') + ' (' + it.name + ')',
      href: '#/zamowienia?status=' + st + '&from=' + shiftDay(d.today, -59) + '&to=' + shiftDay(it.olderThan, -1),
      tip: 'Zamówienia w statusie „' + it.name + '” złożone przed ' + it.olderThan + ' (starsze niż ' + t.unpaidDays + ' dni), ale nie wcześniej niż 60 dni temu. Próg zmienisz w „Ustawieniach” poniżej.' };
    case 'speedmail': return { text: 'Czekają na wysyłkę SpeedMail (' + it.name + ')', href: '#/speedmail',
      tip: 'Zamówienia w statusie „' + it.name + '” z ostatnich 60 dni. Kliknij, by przejść do wysyłki SpeedMail.' };
    case 'zero': return { text: 'Produkty bez stanu', href: '#/produkty?seg=zero&vis=on',
      tip: 'Produkty widoczne w sklepie, których stan w Selly (łącznie) wynosi 0 lub mniej.' };
    case 'low': return { text: 'Produkty z niskim stanem (1–' + it.level + ' szt.)', href: '#/produkty?seg=low&low=' + it.level + '&vis=on',
      tip: 'Produkty widoczne w sklepie, których stan w Selly (łącznie) jest większy od 0 i nie większy niż ' + it.level + ' szt. Próg zmienisz w „Ustawieniach” poniżej.' };
    default: return null;
  }
}

function todayCard(d) {
  const onTiles = TODO_DEDUP && !seasonHidden() ? new Set(seasonTiles(d).filter(x => sees(x.section)).map(x => x.id)) : new Set();
  const items = ((d.todo && d.todo.items) || []).filter(it => !onTiles.has(TODO_TILE[it.key])).map(it => ({ it, v: todoItem(it, d) })).filter(x => x.v);
  const cfg = todoSettings();
  // Każde ustawienie: pole + krótki opis pod spodem (co zmienia i gdzie to widać) — bez zgadywania z samego tooltipa
  const num = (id, label, tip, key, lo, hi, hint) => el('div', { class: 'pl-set-row' },
    el('label', { class: 'pl-set' }, el('span', { class: 'tip', title: tip }, label),
      el('input', { type: 'number', id, min: String(lo), max: String(hi), value: String(cfg[key]), inputmode: 'numeric', title: tip,
        onchange: ev => { store(TODO_KEY, { ...todoSettings(), [key]: ev.target.value }); load(); } })),
    el('div', { class: 'pl-set-hint' }, hint));
  const seasonTip = 'Pokazuje lub chowa kafle „Sezon — co czeka” nad tą listą (do nadania wg przewoźnika, bez faktury, nieopłacone, braki SpeedMail, kontrola cen).';
  const opts = el('details', { class: 'fold pl-opts', id: 'plTodoOpts' }, el('summary', { title: 'Progi, od których pozycje pojawiają się na liście, i widoczność kafli sezonu (zapamiętane w tej przeglądarce)' }, 'Ustawienia'),
    el('p', { class: 'pl-set-intro muted' }, 'Ustawienia dotyczą tylko tej przeglądarki — inne osoby i komputery mają własne. Zmiana od razu przelicza listę.'),
    el('div', { class: 'pl-sets' },
      num('plSetUnpaid', 'Nieopłacone od ponad (dni)', 'Zamówienia nieopłacone dłużej niż tyle dni trafiają na listę. Domyślnie ' + TODO_DEF.unpaidDays + '.', 'unpaidDays', 1, 30,
        'Od ilu dni bez wpłaty zamówienie jest zaległe. Dotyczy pozycji „Nieopłacone od ponad…” i kafla sezonu. Zakres 1–30, domyślnie ' + TODO_DEF.unpaidDays + '.'),
      num('plSetLow', 'Niski stan do (szt.)', 'Produkty ze stanem od 1 do tylu sztuk trafiają na listę niskich stanów. Domyślnie ' + TODO_DEF.lowStock + '.', 'lowStock', 1, 1000,
        'Produkt widoczny w sklepie z tyloma sztukami lub mniej (ale więcej niż 0) ma „niski stan”. Zakres 1–1000, domyślnie ' + TODO_DEF.lowStock + '.'),
      el('div', { class: 'pl-set-row' },
        el('label', { class: 'check pl-set', title: seasonTip },
          el('input', { type: 'checkbox', id: 'plSetSeason', checked: !seasonHidden(), title: seasonTip,
            onchange: ev => { store(SEASON_KEY, { hide: !ev.target.checked }); if (lastData) { render(lastData); const cb = document.getElementById('plSetSeason'); if (cb) cb.focus(); } } }), ' Pokazuj kafle sezonu'),
        el('div', { class: 'pl-set-hint' }, 'Poza sezonem możesz je schować. Pozostałe progi na kafle nie wpływają, poza „Nieopłacone”.'))));
  const rows = items.length ? items.map(({ it, v }) => el('a', { class: 'pl-row pl-act', href: v.href, 'data-key': it.key, title: v.tip },
    el('span', null, v.text), el('span', { class: 'pl-count' }, it.count.toLocaleString('pl-PL')), el('span', { class: 'pl-chev', 'aria-hidden': 'true' }, '›')))
    : [el('div', { class: 'muted pl-none', id: 'plTodayNone' }, 'Nic pilnego — nic nie czeka na Twoją reakcję. ✓')];
  return el('section', { class: 'card pl-card', id: 'plToday2' },
    el('div', { class: 'pl-head' }, el('h2', { class: 'tip', title: 'Rzeczy, które warto zrobić dziś. Liczby pochodzą z ostatniej synchronizacji z Selly; pozycje z zerem są ukryte. Kliknij pozycję, by otworzyć listę z już ustawionym filtrem.' }, 'Dziś do zrobienia')),
    ...rows, opts);
}

// ─── Sezon — co czeka ──────────────────────────────────────────────────────
// Kafle z liczbami z dashboard:get → season (Worker liczy z kopii D1, bez Selly; cache wg znacznika zamówień). Każdy kafel to link
// <a href> do listy z gotowym filtrem. Kafel widzi tylko osoba z dostępem do listy docelowej (ta i tak sprawdza uprawnienia na serwerze).

const seasonHidden = () => !!(store(SEASON_KEY) || {}).hide;
const sees = section => canSee({ perms: (ctx.boot && ctx.boot.perms) || [], admin: !!(ctx.boot && ctx.boot.isAdmin) }, section);
const nf = n => Number(n || 0).toLocaleString('pl-PL');
const qs = o => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');

/** Opisy kafli sezonu: [{ id, label, count, unit, sub, tip, href, section }] — czysta funkcja (dane z serwera + ustawienia). */
export function seasonTiles(d) {
  const s = d.season;
  if (!s) return [];
  const out = [], t = d.todo || {};
  const ship = s.ship;
  if (ship) {
    const since = ship.from ? ddmm(ship.from) + '.' + ship.from.slice(0, 4) : '';
    const which = 'Zamówienia złożone od ' + since + ' (60 dni) w statusach: ' + ((ship.statusNames || []).join(', ') || '—') + ' — bez numeru przesyłki.';
    const base = { status: (ship.statusIds || []).join(','), from: ship.from || '', scope: 'mapped' };
    if ((ship.couriers || []).length) for (const c of ship.couriers) out.push({ id: 'plSShip-' + c.key, label: 'Do nadania · ' + c.name, count: c.count, unit: ['zamówienie', 'zamówienia', 'zamówień'],
      sub: 'bez etykiety', section: 'przesylki', href: '#/przesylki/' + encodeURIComponent(c.key) + '?' + qs(base),
      tip: which + ' Sposób dostawy przypisany do ' + c.name + ' (Przesyłki → Ustawienia przewoźników). Nie liczymy nieopłaconych ani przekazanych do SpeedMail. Kliknij, by otworzyć kolejkę ' + c.name + ' z tym filtrem.' });
    else out.push({ id: 'plSShip', label: 'Do nadania', count: 0, unit: ['zamówienie', 'zamówienia', 'zamówień'], sub: 'wszystko nadane', section: 'przesylki', href: '#/przesylki',
      tip: which + ' Żadne takie zamówienie nie czeka na etykietę u przewoźnika przypisanego do sposobu dostawy.' });
  }
  if (s.noInvoice) out.push({ id: 'plSInv', label: 'Bez faktury', count: s.noInvoice.count, unit: ['zamówienie', 'zamówienia', 'zamówień'], sub: s.noInvoice.count ? 'klient chciał fakturę' : 'faktury wystawione',
    section: 'zamowienia', href: '#/zamowienia/faktury?todo=1',
    tip: 'Zamówienia, w których klient wybrał dokument „faktura”, sprawdzone w Selly i nadal bez faktury (ta sama lista co „Zamówienia bez faktury” w Fakturach). Niesprawdzone zamówienia uzupełnisz tam przyciskiem „Uzupełnij z Selly”.' });
  const unpaid = (t.items || []).filter(it => it.key === 'unpaid');
  if (t.unpaidDays) {
    const n = unpaid.reduce((a, it) => a + (Number(it.count) || 0), 0), older = unpaid.length ? unpaid[0].olderThan : shiftDay(d.today, -t.unpaidDays);
    out.push({ id: 'plSUnpaid', label: 'Nieopłacone > ' + t.unpaidDays + ' ' + (t.unpaidDays === 1 ? 'dnia' : 'dni'), count: n, unit: ['zamówienie', 'zamówienia', 'zamówień'],
      sub: n ? unpaid.map(it => it.name).join(', ') : 'brak zaległych', section: 'zamowienia',
      href: unpaid.length ? '#/zamowienia?' + qs({ status: unpaid.map(it => it.statusId).join(','), from: shiftDay(d.today, -59), to: shiftDay(older, -1) }) : '#/zamowienia',
      tip: 'Zamówienia w statusach „nieopłacone / oczekuje na płatność” złożone przed ' + older + ' (dawniej niż ' + t.unpaidDays + ' dni), ale nie wcześniej niż 60 dni temu. Próg zmienisz w „Ustawieniach” listy „Dziś do zrobienia”.' });
  }
  if (s.sm) {
    const m = s.sm, n = m.stop + m.red + m.yellow + m.presale;
    const parts = [m.stop ? 'stop: ' + m.stop : '', m.red ? 'czerwone: ' + m.red : '', m.yellow ? 'żółte: ' + m.yellow : '', m.presale ? 'przedsprzedaż: ' + m.presale : ''].filter(Boolean);
    out.push({ id: 'plSSm', label: 'Braki SpeedMail', count: n, unit: ['produkt', 'produkty', 'produktów'], sub: parts.join(' · ') || 'zapas wystarcza', section: 'magazyny', bad: m.stop > 0 || m.red > 0,
      href: '#/speedmail/stan?poziom=uwaga',
      tip: 'Produkty SpeedMail z alertem stanu (jak „Do uwagi” w Wysyłka SpeedMail → Stan): stop = nie ma już towaru, czerwony = zapas na mniej dni niż próg albo poniżej minimum, żółty = rozważ dosyłkę, przedsprzedaż = zlecono ponad próg % towaru. Progi ustawiasz w SpeedMail → Ustawienia.' });
  }
  if (s.price && s.price.auto) {
    const p = s.price, w = p.wait || 0, n = p.total != null ? p.total : p.paused + p.review;   // total: bez powtórzeń (starszy serwer: suma)
    const stop = p.blocked ? (p.blocked === 'off' ? 'przełączanie wyłączone' : p.blocked === 'gate' ? 'przełączanie czeka na potwierdzenie' : 'przełączanie WSTRZYMANE') : '';
    out.push({ id: 'plSPrice', label: 'Kontrola cen', count: n, unit: ['produkt', 'produkty', 'produktów'], section: 'produkty',
      sub: n || stop ? [stop, p.paused ? 'wstrzymane / błąd: ' + p.paused : '', w ? 'panel ponawia / w kolejce: ' + w : '', p.review ? 'do zatwierdzenia: ' + p.review : ''].filter(Boolean).join(' · ') : 'automat bez uwag',
      href: '#/ustalanie-cen' + (p.paused || w ? '?auto=paused' : p.review ? '?auto=review' : ''),
      tip: 'Produkty z automatyczną zmianą cen okresów (' + p.auto + '), które wymagają uwagi: wstrzymane lub z błędem (ktoś zmienił cenę ręcznie w Selly, błąd zapisu, inny VAT), ponawiane i czekające w kolejce (panel dokończy sam) albo do zatwierdzenia (ustawienia kalkulatora zmieniły się po zapisie cen). Kliknij, by otworzyć „Ustalanie cen” z tym filtrem.' });
  }
  // Przełączanie cen okresów (Worker: modules/priceHurt.js hurtNotices): zapowiedź na jutro, potem potwierdzenie albo alarm (czerwony)
  const ps = s.periodSwitch;
  if (ps && ps.pre) {
    const m = Object.keys(ps.pre.months || {}).join(', ');
    out.push({ id: 'plSSwitchPre', label: 'Jutro: przełączenie cen', count: ps.pre.n, unit: ['produkt', 'produkty', 'produktów'], section: 'produkty', href: '#/ustalanie-cen',
      sub: (ps.pre.active ? 'okres ' : 'WYŁĄCZONE — okres ') + m, bad: !ps.pre.active,
      tip: 'Jutro (' + ddmm(String(ps.pre.day)) + ') o 00:00 panel wpisze w Selly ceny okresu „' + m + '” (cena sklepowa i poziomy 1–3) w tylu produktach. '
        + 'Przed zapisem odczyta ceny z Selly i pominie produkty z ceną zmienioną ręcznie; po 06:00 pokaże tu wynik.' + (ps.pre.active ? '' : ' Uwaga: przełączanie jest wyłączone w Ustawieniach cennika — ceny się nie zmienią.') });
  }
  if (ps && ps.paused) {
    out.push({ id: 'plSSwitchPaused', label: 'ALARM: przełączanie cen wstrzymane', count: ps.paused.waiting || 0, unit: ['produkt czeka', 'produkty czekają', 'produktów czeka'], section: 'produkty', bad: true,
      href: '#/ustalanie-cen', sub: ps.paused.reason === 'shape' ? 'Selly zmieniło budowę danych produktu (API)' : 'próba na produkcie testowym ' + (ps.paused.product || '') + ' niezgodna',
      tip: (ps.paused.reason === 'shape'
        ? 'Odczyt produktu z Selly miał inną budowę niż znana (brak pola ceny, inna nazwa albo nie-liczba) — żeby nie wpisać błędnych cen, panel nic nie zapisał. Sprawdź Strażnika Selly. '
        : 'Przed przełączeniem cen okresu panel przełączył najpierw produkt testowy — odczyt kontrolny z Selly był niezgodny (albo zapis się nie udał), więc żadnego innego produktu nie zmienił. ')
        + 'Administrator sprawdza produkt testowy w Selly i wznawia: Ustalanie cen → Więcej ▾ → Ustawienia cennika → Sprawdzenie zapisu → „Wznów przełączanie”.' });
  }
  if (ps && ps.flight) {
    out.push({ id: 'plSSwitchFlight', label: 'Uwaga: jutrzejsze przełączenie cen', count: ps.flight.problems.length, unit: ['problem', 'problemy', 'problemów'], section: 'produkty', bad: true,
      href: '#/ustalanie-cen', sub: ps.flight.problems[0],
      tip: 'Sprawdzenie przed jutrzejszym przełączeniem cen (wieczorem, bez zapisu) wykryło: ' + ps.flight.problems.join('; ') + '. Popraw przed północą — inaczej ceny okresu mogą się nie zmienić.' });
  }
  if (ps && ps.post && !(ps.paused && ps.post.state === 'paused')) {
    const p = ps.post, m = Object.keys(p.months || {}).join(', '), alarm = p.state === 'alarm' || p.state === 'paused', off = p.state === 'off', notOk = (p.err || 0) + (p.skip || 0) + (p.pending || 0);
    out.push({ id: 'plSSwitchPost', label: (alarm ? 'ALARM: ' : '') + 'Przełączenie cen ' + ddmm(String(p.day)), count: alarm || off ? notOk : p.ok,
      unit: alarm || off ? ['nieprzełączony', 'nieprzełączone', 'nieprzełączonych'] : ['produkt', 'produkty', 'produktów'], section: 'produkty', href: '#/ustalanie-cen', bad: alarm, good: p.state === 'ok',
      sub: p.state === 'progress' ? 'w toku: przełączono ' + p.ok + ' z ' + p.n : off ? 'przełączanie wyłączone' : 'przełączono ' + p.ok + ', błędów ' + (p.err || 0) + (p.retry ? ' (ponawiane: ' + p.retry + ')' : '') + (p.skip ? ', pominięte ' + p.skip : '') + (p.pending ? ', czeka ' + p.pending : ''),
      tip: 'Okres „' + m + '” zaczął się ' + ddmm(String(p.day)) + ' o 00:00. ' + (alarm ? 'Nie wszystkie produkty mają nowe ceny w Selly: błędy, pominięte (ręczna zmiana ceny w Selly) albo nieprzełączone. Otwórz Ustalanie cen → „Przełącz zaległe ceny okresów”.'
        : p.state === 'ok' ? 'Wszystkie produkty przełączone; każdy zapis sprawdzony odczytem kontrolnym z Selly.' : p.state === 'progress' ? 'Panel jeszcze przełącza ceny — wynik ostateczny najpóźniej o 12:00.' : 'Przełączanie cen okresów jest wyłączone w Ustawieniach cennika.') });
  }
  return out;
}

function seasonCard(d) {
  if (seasonHidden()) return null;
  const list = seasonTiles(d).filter(x => sees(x.section));
  if (!list.length) return null;
  const form = (n, u) => (n === 1 ? u[0] : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? u[1] : u[2]);
  return el('section', { class: 'card pl-card pl-season', id: 'plSeason', 'aria-label': 'Sezon — co czeka' },
    el('div', { class: 'pl-head' }, el('h2', { class: 'tip', title: 'Stan pracy w sezonie: ile zamówień i produktów czeka na reakcję. Liczby z ostatniej synchronizacji (bez zapytań do Selly), odświeżane razem z pulpitem. Kliknij kafel, by otworzyć listę z gotowym filtrem. Kafle schowasz w „Ustawieniach” niżej.' }, 'Sezon — co czeka')),
    el('div', { class: 'pl-stiles' }, ...list.map(x => el('a', { class: 'pl-stile ' + (x.bad ? 'bad' : x.good || !x.count ? 'ok' : 'warn'), id: x.id, href: x.href, title: x.label + ' — ' + (x.sub || '') + '. ' + x.tip },
      el('span', { class: 'pl-stile-label' }, x.label),
      el('span', { class: 'pl-stile-main' }, el('span', { class: 'pl-stile-n' }, nf(x.count)), el('span', { class: 'pl-unit' }, form(x.count, x.unit))),
      el('span', { class: 'pl-stile-sub' }, x.count && !x.good ? x.sub : '✓ ' + x.sub)))));
}

function latestCard(d) {
  const rows = d.latest.length ? d.latest.map(o => el('a', { class: 'pl-row pl-order', href: orderHref(o.id), 'data-id': o.id, title: 'Otwórz zamówienie ' + o.number + ' (' + o.date.slice(0, 16) + ')' },
    el('span', { class: 'pl-onum' }, o.number), el('span', { class: 'pl-oval' }, zl(o.value)), el('span', { class: 'pl-ost' }, o.statusName), el('span', { class: 'pl-chev', 'aria-hidden': 'true' }, '›')))
    : [el('div', { class: 'muted pl-none' }, 'Brak zamówień.')];
  return el('section', { class: 'card pl-card', id: 'plLatest' }, el('div', { class: 'pl-head' }, el('h2', null, 'Najnowsze zamówienia'), el('a', { class: 'pl-more', href: '#/zamowienia', title: 'Cała lista zamówień' }, 'Wszystkie ›')), ...rows);
}

function eventsCard(d) {
  const when = m => m.slice(8, 10) + '.' + m.slice(5, 7) + ' ' + m.slice(11, 16);
  const rows = d.events.length ? d.events.map(e => el('a', { class: 'pl-ev', href: orderHref(e.id), title: 'Ostatnia zmiana zamówienia ' + e.number + ': ' + e.modified, 'data-id': e.id },
    el('span', { class: 'pl-evt' }, when(e.modified)), el('span', { class: 'pl-evn' }, e.number), el('span', { class: 'pl-evs' }, e.statusName)))
    : [el('div', { class: 'muted pl-none' }, 'Brak zmian.')];
  return el('section', { class: 'card pl-card', id: 'plEvents' }, el('div', { class: 'pl-head' }, el('h2', { class: 'tip', title: 'Zamówienia ostatnio zmienione w Selly (nowe, zmiana statusu lub danych) — pokazujemy aktualny status zamówienia, nie historię zdarzeń.' }, 'Ostatnie zmiany')), el('div', { class: 'pl-timeline' }, ...rows));
}

function quick() {
  return el('nav', { class: 'pl-quick', 'aria-label': 'Skróty do najczęściej używanych ekranów' }, ...QUICK.map(([id, t, tip]) => el('a', { class: 'pl-q', href: '#/' + id, title: tip }, t)));
}

// ─── Moduł ──────────────────────────────────────────────────────────────────

function render(d) {
  lastData = d;
  const opts = document.getElementById('plTodoOpts'), wasOpen = !!(opts && opts.open);   // rozwinięte „Ustawienia” zostają rozwinięte po odświeżeniu
  root.replaceChildren(...[
    el('div', { class: 'pl-top' }, live ? live.node : el('span', { class: 'muted tip', title: 'Dane z ostatniej synchronizacji z Selly' }, 'Dane z synchronizacji: ' + syncedLabel(d.syncedMs))),
    backupNote(d).length ? el('div', { class: 'notice warn', id: 'plBackup', role: 'status' }, backupNote(d).join(' ')) : null,
    seasonCard(d), todayCard(d), tiles(d), chartCard(d),
    el('div', { class: 'pl-cols' }, el('div', null, todoCard(d), eventsCard(d)), latestCard(d)),
    quick()].filter(Boolean));
  if (wasOpen) { const o = document.getElementById('plTodoOpts'); if (o) o.open = true; }
}

/**
 * Powrót na pulpit: gdy w tej karcie nic od tego czasu nie zapisano, a dane mają mniej niż 5 min — poprzedni widok zostaje i odświeża się w tle;
 * po zapisie (np. zmiana statusu) — zwykłe wczytanie, żeby nie pokazać starych liczb.
 */
let shown = null;   // { at, mark } ostatniego narysowania
const canKeep = host => !!shown && host.childElementCount > 0 && shown.mark === writeMark() && Date.now() - shown.at < 5 * 60e3;
/** kind: { background | manual } — odświeżenie bez ekranu wczytywania i z zachowaniem przewinięcia (core/liveRefresh.js). */
function load(kind = {}) {
  const my = ++seq, quiet = !!(kind.background || kind.manual), mark = writeMark();
  if (!quiet) { shown = null; root.replaceChildren(loadingBox('Wczytywanie pulpitu…')); }
  return Promise.all([api('dashboard:get', todoSettings()), loadJobs()]).then(([d]) => {
    if (my !== seq || !root) return;
    if (live) live.loaded(d.stamp);
    const y = window.scrollY;
    render(d);
    shown = { at: Date.now(), mark };
    if (quiet && Math.abs(window.scrollY - y) > 1) window.scrollTo(window.scrollX, y);
  }).catch(err => {
    if (my !== seq || !root || quiet) return;   // w tle: zostaje poprzedni widok
    root.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error', id: 'plError' },
      el('div', { class: 'pl-err-text' }, isUnavailable(err) ? 'Pulpit potrzebuje backendu Cloudflare — ten serwer go nie obsługuje.' : 'Nie udało się wczytać pulpitu: ' + err.message),
      el('div', { class: 'pl-err-hint' }, isUnavailable(err) ? 'Pozostałe ekrany działają — wybierz je z menu.' : 'Twoje dane są bezpieczne — to tylko podgląd. Spróbuj ponownie za chwilę; pozostałe ekrany otworzysz z menu.'),
      el('div', { class: 'pl-err-act' }, el('button', { type: 'button', class: 'secondary', onclick: () => load() }, 'Spróbuj ponownie')))));
  });
}

export default {
  id: 'pulpit',
  title: 'Pulpit',
  routes: [],
  mount(el0) {
    root = el0;
    mode = store(MODE_KEY) === 'count' ? 'count' : 'value';
    // Świeżość: znacznik wersji zamówień co 30 s (pulpit w tle najwyżej co 2 min — kilka zapytań agregujących), powrót do karty, „Odśwież”
    if (!live) live = liveRefresh({ id: 'pl', reload: kind => load(kind), bgGapMs: 120000,
      busy: () => !root || Date.now() - touchedAt < 5000 || !!(document.activeElement && root.contains(document.activeElement) && document.activeElement.matches('input, select, textarea')) });
    if (!touchHosts.has(el0)) { touchHosts.add(el0); for (const t of ['pointerdown', 'keydown']) el0.addEventListener(t, () => { touchedAt = Date.now(); }, true); }
    load(canKeep(el0) ? { background: true } : {});
    live.start();
  },
  unmount() { seq++; root = null; if (live) live.stop(); },
};
