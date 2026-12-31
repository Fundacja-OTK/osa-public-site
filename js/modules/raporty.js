// Raporty sprzedaży (zastępują ekran Selly „Raporty sprzedaży” i „Analizę OSA” z rozszerzenia). Dane z D1 (akcje reports:sales / reports:years / reports:product).
// Dwa widoki: „Okres” (okres kontra poprzedni okres albo ten sam okres rok temu) i „Lata” (kilka lat obok siebie: wykres rok do roku, mapa miesięcy, produkty).
// Cały stan raportu siedzi w adresie (#/raporty?od=…&do=…&cmp=…): link można wysłać dalej, a „wstecz / dalej” w przeglądarce działa.
// Rodzaj raportu wybiera się zakładkami (linki) nad paskiem; panel „Ustawienia” pyta o okres i porównanie, a resztę chowa w „Więcej opcji” (docs/ui-system.md → „Wzorzec ustawień raportu”).
// Na górze pasek „co oglądasz”: jedno krótkie zdanie (okres · porównanie · statusy) + „Szczegóły ▾” z pełnymi elementami; każdy fragment otwiera swoje ustawienie.
// Zmiana ustawienia nie czyści ekranu: stare wyniki zostają przyciemnione do nadejścia nowych, a wykres „Okresu” jest aktualizowany w tym samym elemencie.
import { freshStamp } from '../core/liveRefresh.js?v=56c844f7';
import { el, isUnavailable, loadingBox, syncedLabel, sortTh, downloadMenuButton, menuButton, dateRange, pageToolbar, isoDate, sellyLink, filterLayout, filterSection, columnMenu, segmented, toggleSwitch } from '../core/ui.js?v=56c844f7';
import { api, ctx } from '../core/client.js?v=56c844f7';
import { go } from '../core/router.js?v=56c844f7';
import { wojLabel } from '../core/osa.js?v=56c844f7';
import { shortcuts } from '../core/shortcuts.js?v=56c844f7';
import { svg, zl, zl0, int, qty, ddmm, dmy, addDays, addYears, daysBetween, validIso, rangeText, daysText, deltaEl, pctText, pctFmt, niceMax, tile, MONTHS_LONG, zoomButton, pcsLabel, PCS_TIP, multBadge, ordersHref, periodsBatched } from './raportyKit.js?v=56c844f7';
import { STATUS_NOTE } from './raportyKit.js?v=56c844f7';
import { validMd, daysInMonth, windowOf, windowText, comparePeriod, autoGroupOf } from './raportyDaty.js?v=56c844f7';
import { variantsBox } from './raportyWarianty.js?v=56c844f7';
import { seasonStartOf } from './raportyWariantyLogika.js?v=56c844f7';
import { zyskRender } from './raportyZysk.js?v=56c844f7';
import { costShown, costValue, costDefs, costBar, costTip, costLegend } from './chartCost.js?v=56c844f7';
import { lataPeriods, lataRequest, lataRender, lataSummary, MONTHS_GEN } from './raportyLata.js?v=56c844f7';
import { rodzinyFetch, rodzinyRender } from './raportyRodziny.js?v=56c844f7';
import { zestawFetch, zestawRender, parseSet } from './raportyZestaw.js?v=56c844f7';

/** Domyślne wartości ustawień — w adresie zapisujemy tylko to, co się od nich różni. */
const DEF = { v: 'okres', od: '', do: '', cmp: 'prev', gr: 'auto', st: '', tab: 'series', met: 'value', yf: '', yt: '', per: 'year', ss: '9', ytd: '1', lm: 'value', cm: 'monthly', dim: 'payments', dm: 'qty', q: '', so: '', item: '', fam: '', set: '', fm: '', sum: '', wf: '', wt: '', szt: '', zp: '' };
const OK = { szt: ['1'], v: ['okres', 'lata', 'zysk', 'rodziny', 'zestaw'], fm: ['qty', 'value', 'orders', 'avg'], sum: ['0', '1'], cmp: ['prev', 'year', 'off'], gr: ['auto', 'day', 'week', 'month'], met: ['value', 'orders', 'avg'], per: ['year', 'season', 'window'], ytd: ['1', '0'], lm: ['value', 'orders', 'avg', 'units', 'ship'], cm: ['monthly', 'cumulative'], dim: ['payments', 'deliveries', 'statuses', 'categories', 'producers'], dm: ['qty', 'value', 'orders'] };
/** Ustawienia, których zmiana wymaga ponownego policzenia raportu (reszta to tylko widok: zakładka, sortowanie, szukanie). */
const isYears = v => v === 'lata' || v === 'rodziny' || v === 'zestaw';
const dataKeys = Q => { const y = ['v', 'yf', 'yt', 'per', 'ss', 'ytd', 'gr', 'st', 'szt'].concat(Q.per === 'window' ? ['wf', 'wt', 'od', 'do'] : []); return Q.v === 'lata' ? y : Q.v === 'rodziny' ? y.concat('fam') : Q.v === 'zestaw' ? y.concat('set') : Q.v === 'zysk' ? ['v', 'od', 'do', 'cmp', 'gr', 'st'] : ['v', 'od', 'do', 'cmp', 'gr', 'st', 'szt']; };
/** Grupy ustawień pokazywane w pasku i w podświetleniu „co się zmieniło”. */
const GROUP_OF = { v: 'view', od: 'range', do: 'range', yf: 'range', yt: 'range', per: 'range', ss: 'range', ytd: 'cmp', fam: 'view', set: 'view', cmp: 'cmp', st: 'status', gr: 'group', wf: 'range', wt: 'range', szt: 'pcs' };
const GROUP_NAME = { view: 'widok', range: 'okres', cmp: 'porównanie', status: 'statusy', group: 'oś czasu', pcs: 'sztuki' };

const S = { root: null, built: false, alive: false, Q: { ...DEF }, E: null, dataKey: '', data: null, seq: 0, timer: 0, shown: null, changed: new Set(), statuses: null, ui: {}, progress: '', varOpen: new Set(), stock: null };

const GROUPS = [['auto', 'Auto', 'Automatycznie: dni dla krótkich okresów (do 2 miesięcy), tygodnie dla średnich, miesiące dla długich'], ['day', 'Dni', 'Jedna pozycja na dzień'], ['week', 'Tygodnie', 'Tygodnie ISO od poniedziałku (z numerami tygodni w widoku „Lata” i porównaniach)'], ['month', 'Miesiące', 'Miesiące kalendarzowe']];
const GROUP_WORD = { day: 'dni', week: 'tygodnie', month: 'miesiące' };
const METRICS = [['value', 'Wartość', 'Suma wartości zamówień po rabatach i kuponach (z dostawą, brutto)'], ['orders', 'Zamówienia', 'Liczba zamówień'], ['avg', 'Średni koszyk', 'Wartość zamówień podzielona przez ich liczbę']];
const CMP_OPTS = [['prev', 'Poprzedni okres', 'Okres bezpośrednio przed wybranym: tyle samo dni, a dla pełnych miesięcy na osi miesięcznej tyle samo pełnych miesięcy (np. cały listopad dla grudnia)'], ['year', 'Ten sam okres rok temu', 'Te same dni kalendarzowe rok wcześniej'], ['off', 'Bez porównania', 'Tylko wybrany okres']];

// ─── Stan ↔ adres ───────────────────────────────────────────────────────────

function readQ(query) {
  const Q = { ...DEF };
  for (const k of Object.keys(DEF)) {
    const v = (query && query.get(k)) || '';
    if (!v) continue;
    const ok = OK[k] ? OK[k].includes(v) : (k === 'od' || k === 'do') ? validIso(v) : (k === 'yf' || k === 'yt') ? /^\d{4}$/.test(v) : k === 'ss' ? /^(1[0-2]|[1-9])$/.test(v) : (k === 'wf' || k === 'wt') ? validMd(v) : k === 'zp' ? /^\d{1,2}$/.test(v) : k === 'so' ? /^\w+:(asc|desc)$/.test(v) : true;
    if (ok) Q[k] = v;
  }
  return Q;
}
const qsOf = Q => { const p = new URLSearchParams(); for (const k of Object.keys(DEF)) if (Q[k] !== DEF[k]) p.set(k, Q[k]); const s = p.toString(); return s ? '?' + s : ''; };
/** Zmiana ustawienia = nowy adres (cofnięcie przeglądarki wraca do poprzedniego widoku); replace — bez wpisu w historii (zakładki, sortowanie). */
function setQ(patch, replace) {
  const n = { ...S.Q, ...patch };
  const h = '/raporty' + qsOf(n);
  if (location.hash === '#' + h) { S.Q = n; sync(); } else go(h, replace ? { replace: true } : undefined);
}
const isDefault = Q => Object.keys(DEF).every(k => Q[k] === DEF[k]);

/** Ustawienia po uwzględnieniu domyślnych (zakres = ostatnie 30 dni, lata = 3 ostatnie). */
function effective(Q) {
  const today = isoDate(new Date());
  let to = validIso(Q.do) ? Q.do : today, from = validIso(Q.od) ? Q.od : addDays(to, -29);
  if (from > to) [from, to] = [to, from];
  const days = daysBetween(from, to), ids = Q.st ? Q.st.split(',').filter(Boolean) : [];
  const now = new Date(), E = { v: Q.v, from, to, days, today, ids, defaultRange: !Q.od && !Q.do, cmp: Q.cmp, group: Q.gr, pcs: Q.szt === '1' && Q.v !== 'zysk', nowTime: [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, '0')).join(':') };
  if (!isYears(Q.v)) {
    const pr = comparePeriod(from, to, Q.gr, Q.cmp === 'year');
    Object.assign(E, { prevFrom: pr.from, prevTo: pr.to });
  } else {
    const cy = Number(today.slice(0, 4));
    E.yt = Number(Q.yt) || cy; E.yf = Number(Q.yf) || E.yt - 2;
    if (E.yf > E.yt) [E.yf, E.yt] = [E.yt, E.yf];
    if (E.yt - E.yf > 11) E.yf = E.yt - 11;
    Object.assign(E, { per: Q.per, ss: Number(Q.ss), ytd: Q.ytd === '1', wf: Q.wf, wt: Q.wt, winFrom: Q.od, winTo: Q.do });
    E.win = windowOf(E); E.winText = windowText(E.win).text;   // „te same dni”: tylko dzień i miesiąc (B2)
    E.periods = lataPeriods(E);
  }
  return E;
}
const autoGroup = autoGroupOf;

// ─── Pasek „co oglądasz” ────────────────────────────────────────────────────

function statusPhrase() {
  const st = S.statuses, ids = S.E.ids;
  const DEFS = 'wszystkie statusy poza anulowanymi';
  if (!st) return ids.length ? { text: 'wybrane statusy (' + ids.length + ')', short: 'wybrane statusy (' + ids.length + ')', tip: 'Liczone są zamówienia w ' + ids.length + ' wybranych statusach.' } : { text: 'wszystkie poza anulowanymi', short: DEFS, tip: 'Liczone są zamówienia we wszystkich statusach poza anulowanymi.' };
  const sel = st.filter(s => s.selected), nc = st.filter(s => !s.cancelled), n = ' (' + sel.length + ' z ' + st.length + ')';
  if (sel.length === nc.length && sel.every(s => !s.cancelled)) return { text: 'wszystkie poza anulowanymi' + n, short: DEFS, tip: 'Liczone są zamówienia we wszystkich statusach poza anulowanymi: ' + sel.map(s => s.name).join(', ') + '.' };
  if (sel.length === st.length) return { text: 'wszystkie, także anulowane' + n, short: 'wszystkie statusy, także anulowane', tip: 'Liczone są zamówienia we wszystkich statusach, także anulowanych.' };
  if (sel.length <= 3) return { text: 'tylko: ' + sel.map(s => s.name).join(', ') + n, short: 'tylko statusy: ' + sel.map(s => s.name).join(', '), tip: 'Liczone statusy: ' + sel.map(s => s.name).join(', ') + '.' };
  return { text: 'wybrane statusy' + n, short: 'wybrane statusy' + n, tip: 'Liczone statusy (' + sel.length + '): ' + sel.map(s => s.name).join(', ') + '.' };
}

/** Krótka forma grupowania do zdania — tylko gdy wybrane ręcznie (automatyczne nie zaśmieca zdania). */
const groupShort = gr => (gr === 'auto' ? undefined : 'po ' + { day: 'dniach', week: 'tygodniach', month: 'miesiącach' }[gr]);
/** Nazwa gotowego zakresu, gdy daty dokładnie mu odpowiadają („ostatnie 30 dni”), inaczej pusto. */
function presetName(from, to) { const p = quick(Number(S.Q.ss)).map(q => q.slice(1)).concat(presets()).find(([, a, b]) => a === from && b === to); return p ? (p[0].charAt(0).toLowerCase() + p[0].slice(1)).replace(/ \((od .+)\)$/, ' $1') : ''; }
const rangeShort = E => { const pn = presetName(E.from, E.to); return pn ? pn + ' (' + rangeText(E.from, E.to) + ')' : rangeText(E.from, E.to) + ' (' + daysText(E.days) + ')'; };

/**
 * Elementy paska: [{ k (grupa ustawień), text (szczegóły), short (zdanie skrócone; brak = tylko w szczegółach), tip, sw (znacznik koloru: cur | cmp) }].
 * Zdanie skrócone odpowiada na pytanie „co, z czym, które zamówienia”; dokładne daty porównania, ucięcie miesiąca i oś są pod „Szczegóły ▾”.
 */
function summaryParts() {
  const E = S.E, d = S.data && S.data.kind === E.v ? S.data : null, sp = statusPhrase();
  if (E.v === 'lata' || (E.v === 'rodziny' && d && d.mode === 'years')) { const parts = [...lataSummary(E, d && d.group ? d : null, sp, GROUP_WORD), ...pcsPart(E, d)]; return E.v === 'rodziny' ? [{ k: 'view', text: 'Rodzina: ' + d.family.name, short: 'Rodzina: ' + d.family.name, tip: 'Rodzina produktów oglądana rok do roku. Kliknij, aby zmienić widok.' }, ...parts] : parts; }
  if (E.v === 'rodziny') return [{ k: 'view', text: 'Rodziny produktów', short: 'Rodziny produktów — wybierz rodzinę z listy', tip: 'Wybierz rodzinę, aby zobaczyć ją rok do roku.' }, { k: 'status', text: 'statusy: ' + sp.text, short: sp.short, tip: sp.tip }];
  if (E.v === 'zestaw') { const n = parseSet(S.Q.set).length; return [
    { k: 'view', text: 'Zestaw: ' + n + ' elem.', short: n ? 'Zestaw: ' + n + ' elem.' : 'Zestaw — dodaj produkty', tip: 'Liczba produktów / rodzin / kategorii w porównaniu. Zestaw jest zapisany w adresie.' },
    ...lataSummary(E, d && d.group ? d : null, sp, GROUP_WORD), ...pcsPart(E, d)]; }
  const g = d ? d.range.group : E.group === 'auto' ? autoGroup(E.days) : E.group;
  const cmpTip = E.cmp === 'off' ? 'Porównanie jest wyłączone — pokazujemy tylko wybrany okres. Włączysz je w ustawieniach („Porównać z?”).' : 'Okres porównawczy — z nim zestawiane są wszystkie liczby i wykres (' + (E.cmp === 'year' ? 'te same dni rok wcześniej' : 'bezpośrednio przed wybranym okresem: tyle samo dni, a dla pełnych miesięcy na osi miesięcznej tyle samo pełnych miesięcy') + '). Na wykresie to linia przerywana.';
  return [
    { k: 'range', sw: 'cur', text: (E.v === 'zysk' ? 'Zysk i marża ' : 'Sprzedaż ') + rangeText(E.from, E.to) + ' (' + daysText(E.days) + ')', short: (E.v === 'zysk' ? 'Zysk i marża: ' : 'Sprzedaż: ') + rangeShort(E), tip: 'Okres bieżący — to, co pokazuje raport (słupki w kolorze brązowym). Kliknij, aby zmienić daty.' },
    { k: 'cmp', sw: E.cmp === 'off' ? null : 'cmp', text: E.cmp === 'off' ? 'bez porównania' : 'porównanie z ' + rangeText(E.prevFrom, E.prevTo) + (E.cmp === 'year' ? ' (rok temu)' : ' (poprzedni okres)'), short: E.cmp === 'off' ? 'bez porównania' : E.cmp === 'year' ? 'porównanie z tym samym okresem rok temu' : 'porównanie z poprzednim okresem', tip: cmpTip },
    { k: 'status', text: 'statusy: ' + sp.text, short: sp.short, tip: sp.tip + ' Kliknij, aby zmienić.' },
    { k: 'group', text: 'oś czasu: ' + GROUP_WORD[g] + (E.group === 'auto' ? ' (auto)' : ''), short: groupShort(E.group), tip: 'Na jakie przedziały dzielimy czas na wykresie i w tabeli „Sprzedaż w czasie”' + (E.group === 'auto' ? ' — wybrane automatycznie na podstawie długości zakresu.' : '.') },
    ...pcsPart(E, d),
  ];
}
/** Fragment paska o przeliczaniu na sztuki — tylko gdy włączone (domyślne ustawienie nie zaśmieca zdania). */
function pcsPart(E, d) {
  if (!E.pcs) return [];
  const n = d ? (d.packs != null ? d.packs : Array.isArray(d.periods) ? Math.max(0, ...d.periods.map(p => p.packs || 0)) : null) : null;
  return [{ k: 'pcs', text: 'sztuki: przeliczone z opakowań' + (n != null && !d.family && !d.items ? ' (' + n + ' prod. z mnożnikiem)' : ''), short: 'sztuki przeliczone z opakowań', tip: 'Liczby sztuk są przeliczone: sprzedane opakowania × liczba sztuk w opakowaniu.' + PCS_TIP + ' Wartości w zł się nie zmieniają. Kliknij, aby wyłączyć.' }];
}
const sentence = () => summaryParts().map(p => p.text).join(' · ');
const SUM_KEY = 'osa-rp-sum-open';
const sumOpen = () => { try { return localStorage.getItem(SUM_KEY) === '1'; } catch (e) { return false; } };
function setSumOpen(open) { try { localStorage.setItem(SUM_KEY, open ? '1' : '0'); } catch (e) { /* bez pamięci — tylko na tę wizytę */ } renderSummary(); }

/**
 * Pasek „co oglądasz”: domyślnie jedno krótkie zdanie (każdy fragment otwiera swoje ustawienie) i „Szczegóły ▾”,
 * które rozwijają pełne elementy z datami (stan rozwinięcia zapamiętany w przeglądarce). Podczas przeliczania — „Przeliczam…”.
 */
function renderSummary() {
  const box = S.ui.summary;
  if (!box) return;
  const parts = summaryParts(), open = sumOpen(), chg = k => S.changed.has(k);
  const line = [];
  parts.filter(p => p.short).forEach((p, i) => { if (i) line.push(el('span', { class: 'rp-dot', 'aria-hidden': 'true' }, '·'));
    line.push(el('button', { type: 'button', class: 'rp-sumpart' + (chg(p.k) ? ' chg' : ''), 'data-k': p.k, title: p.tip + (chg(p.k) ? ' (zmienione przed chwilą)' : ''), onclick: () => focusSetting(p.k) }, p.short)); });
  const more = el('button', { type: 'button', class: 'ghost small rp-summore', id: 'rpSumMore', 'aria-expanded': String(open), 'aria-controls': 'rpSumDetails',
    title: open ? 'Zwiń szczegóły (skrót S)' : 'Pokaż szczegóły: dokładne daty okresu bieżącego i porównania, liczbę statusów, oś czasu (skrót S)', onclick: () => setSumOpen(!open) }, open ? 'Szczegóły ▴' : 'Szczegóły ▾');
  const details = el('div', { class: 'rp-sumdetails', id: 'rpSumDetails', hidden: !open },
    ...parts.map(p => el('button', { type: 'button', class: 'rp-chip tip' + (chg(p.k) ? ' chg' : ''), 'data-k': p.k, title: p.tip + (chg(p.k) ? ' (zmienione przed chwilą)' : ''), onclick: () => focusSetting(p.k) },
      p.sw ? el('i', { class: 'rp-sw ' + p.sw, 'aria-hidden': 'true' }) : null, p.text)));
  box.replaceChildren(el('div', { class: 'rp-sumline', id: 'rpSumLine' }, el('span', { class: 'rp-sum-title muted' }, 'Co oglądasz'), el('span', { class: 'rp-sumtext' }, ...line),
    S.changed.size ? el('span', { class: 'rp-changed', role: 'status' }, 'Zmieniono: ' + [...S.changed].map(k => GROUP_NAME[k]).join(', ')) : null,
    !S.data ? el('span', { class: 'rp-busy muted', id: 'rpBusy', role: 'status' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), S.progress || 'Przeliczam…') : null, more), details);
  S.root.querySelectorAll('[data-sec]').forEach(f => f.classList.toggle('chg', S.changed.has(f.dataset.sec)));
  groupNote();
}

/** Podpowiedź pod „Oś czasu”: przy „Automatycznie” mówi, co teraz wybrano. */
function groupNote() {
  const E = S.E, d = S.data && S.data.kind === E.v ? S.data : null, n = S.ui.groupNote;
  if (!n) return;
  const eff = E.group !== 'auto' ? E.group : d && (d.group || (d.range && d.range.group)) ? (d.group || d.range.group) : isYears(E.v) ? 'month' : autoGroup(E.days);
  n.textContent = E.group === 'auto' ? 'Teraz: ' + GROUP_WORD[eff] + ' (dobrane do długości okresu).' : 'Wybrano ręcznie: ' + GROUP_WORD[eff] + '.';
}

/** Przenosi do ustawienia stojącego za fragmentem paska / skrótem: otwiera panel i „Więcej opcji”, gdy trzeba, i ustawia tam fokus. */
function focusSetting(k) {
  const u = S.ui;
  if (k !== 'view' && !u.layout.isOpen()) toggleSettings(true);
  const shown = n => { for (let p = n; p && p !== S.root; p = p.parentElement) if (p.hidden) return false; return true; };
  const sec = [...S.root.querySelectorAll('[data-sec="' + k + '"]')].find(shown);
  if (!sec) return;
  for (let d = sec.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  sec.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const f = sec.matches('input,select,button') ? sec : sec.querySelector('[aria-current], [aria-pressed=true]') || [...sec.querySelectorAll('input,select,button,a')].find(shown);
  if (f) f.focus({ preventScroll: true });
  sec.classList.add('flash'); setTimeout(() => sec.classList.remove('flash'), 1600);
}

// ─── Okres: kafelki, wykres, tabele ─────────────────────────────────────────

function legendNode(d, id) {
  const r = d.range;
  return el('div', { class: 'rp-legend', id, role: 'group', 'aria-label': 'Oznaczenia kolorów' },
    el('span', { class: 'tip', title: 'Okres bieżący — to, co wybrano w ustawieniach. Na wykresie: słupki.' }, el('i', { class: 'rp-sw cur' }), el('b', null, 'bieżący '), rangeText(r.from, r.to)),
    r.compare ? el('span', { class: 'tip', title: 'Okres porównawczy — z nim zestawiana jest każda liczba. Na wykresie: linia przerywana.' }, el('i', { class: 'rp-sw cmp' }), el('b', null, 'porównanie '), rangeText(r.prevFrom, r.prevTo))
      : el('span', { class: 'muted tip', title: 'Porównanie jest wyłączone w ustawieniach.' }, 'porównanie wyłączone'));
}

function tiles(d) {
  const c = d.summary.cur, p = d.summary.prev, r = d.range, cmp = r.compare;
  const prevLine = (txt, tip) => el('div', { class: 'rp-prevline tip', title: tip }, el('i', { class: 'rp-sw cmp' }), 'porównanie: ' + txt);
  const t = (k, label, tip, main, pv, fmt, cur) => tile(k, label, tip, main, [cmp && pv != null ? prevLine(fmt(pv), 'Wartość w okresie porównawczym ' + rangeText(r.prevFrom, r.prevTo)) : null,
    deltaEl(cur, pv, { fmt, cmp, curLabel: rangeText(r.from, r.to), prevLabel: cmp ? rangeText(r.prevFrom, r.prevTo) : '' })]);
  const ss = statusPhrase().tip;
  return el('div', { class: 'rp-tiles', id: 'rpKpi' },
    t('value', 'Sprzedaż', 'Suma wartości zamówień w okresie bieżącym po rabatach i kuponach (pozycje + dostawa + dopłata za płatność − rabaty, brutto).' + (c.discounts > 0 ? ' Odjęte rabaty i kupony: ' + zl(c.discounts) + '.' : '') + (c.surcharges > 0 ? ' Doliczone dopłaty za płatność: ' + zl(c.surcharges) + '.' : '') + ' ' + STATUS_NOTE + ' ' + ss, zl0(c.value), p && p.value, zl0, c.value),
    t('orders', 'Zamówienia', 'Liczba zamówień złożonych w okresie bieżącym. ' + ss, int(c.orders), p && p.orders, int, c.orders),
    t('avg', 'Średni koszyk', 'Wartość sprzedaży podzielona przez liczbę zamówień.', zl(c.avg), p && p.avg, zl, c.avg),
    t('customers', 'Klienci', 'Liczba różnych klientów (adresów e-mail), którzy złożyli zamówienia w okresie bieżącym. Dla okresu porównawczego tej liczby nie liczymy (oszczędza odczyty bazy).', int(c.customers), null, int, c.customers),
    t('units', d.pcs ? 'Sztuki (przeliczone)' : 'Sprzedane sztuki', 'Suma ilości produktów we wszystkich liczonych zamówieniach okresu bieżącego. Dla okresu porównawczego tej liczby nie liczymy.' + (d.pcs ? PCS_TIP : ''), qty(c.units), null, qty, c.units));
}

function bucketLabel(key, group) {
  if (!key) return '—';
  if (group === 'month') return key.slice(5, 7) + '.' + key.slice(0, 4);
  if (group === 'week') return ddmm(key) + '–' + ddmm(addDays(key, 6));
  return ddmm(key);
}

/** Przedział porównania wiersza: pełny miesiąc = nazwa miesiąca, w pozostałych przypadkach dokładne daty (np. 15.8–31.8), bo przedział porównania nie musi pokrywać się z kalendarzem. */
export function prevBucketLabel(s, group) {
  if (group === 'day' || !s.prevFrom) return bucketLabel(s.prevKey, group);
  if (group === 'month' && s.prevFrom.endsWith('-01') && addDays(s.prevTo, 1).endsWith('-01') && s.prevFrom.slice(0, 7) === s.prevTo.slice(0, 7)) return bucketLabel(s.prevFrom.slice(0, 7), group);
  return s.prevFrom === s.prevTo ? ddmm(s.prevFrom) : ddmm(s.prevFrom) + '–' + ddmm(s.prevTo);
}

function chart(d, metric, wrap) {
  const W = 760, H = 260, L = 58, R = 10, T = 10, B = 30, iw = W - L - R, ih = H - T - B;
  const valOf = (s, prev) => (metric === 'orders' ? (prev ? s.prevOrders : s.orders) : metric === 'avg' ? (prev ? (s.prevOrders ? s.prevValue / s.prevOrders : 0) : s.avg) : (prev ? s.prevValue : s.value));
  const cmp = d.range.compare, g = d.range.group;
  const vals = d.series.map(s => valOf(s)), pv = d.series.map(s => valOf(s, true));
  const withCost = metric === 'value' && costShown() && d.series.some(s => s.cost);   // słupek kosztu zakupu w słupku wartości (chartCost.js)
  const max = niceMax(Math.max(...vals, ...(cmp ? pv : []), ...(withCost ? d.series.map(s => costValue(s.cost)) : []), 0));
  const fmt = metric === 'orders' ? v => String(Math.round(v)) : zl0;
  const label = METRICS.find(m => m[0] === metric)[1];
  const s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'rp-svg', role: 'img', 'aria-label': 'Wykres: ' + label + ' w okresie bieżącym ' + rangeText(d.range.from, d.range.to) + (cmp ? ', z porównaniem do ' + rangeText(d.range.prevFrom, d.range.prevTo) : '') + '. Te same dane są w tabeli „Sprzedaż w czasie”.' });
  for (let i = 0; i <= 4; i++) {
    const y = T + ih - ih * i / 4;
    s.append(svg('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'rp-grid' }), svg('text', { x: L - 6, y: y + 4, class: 'rp-axis', 'text-anchor': 'end' }, fmt(max * i / 4)));
  }
  const n = d.series.length, bw = iw / n, tip = el('div', { class: 'rp-tip', hidden: true }), hatch = withCost ? costDefs(svg) : null;
  if (hatch) s.append(hatch.defs);
  wrap.replaceChildren(s, tip);
  const every = Math.max(1, Math.ceil(n / 12)), pts = [];
  d.series.forEach((x, i) => {
    const v = vals[i], h = max ? ih * v / max : 0, bx = L + i * bw;
    const gEl = svg('g', { class: 'rp-barg', 'data-key': x.key });
    gEl.append(svg('rect', { x: bx, y: T, width: bw, height: ih, class: 'rp-hit' }),
      svg('rect', { x: bx + bw * 0.14, y: T + ih - h, width: Math.max(bw * 0.72, 1), height: Math.max(h, v > 0 ? 1.5 : 0), rx: Math.min(3, bw * 0.2), class: 'rp-bar' + (v ? '' : ' zero') }),
      withCost ? costBar(svg, { x: bx + bw * 0.14, w: Math.max(bw * 0.72, 1), base: T + ih, k: max ? ih / max : 0, barH: h, top: T, cost: x.cost, hatch: hatch.fill }) : null);
    const show = () => {
      tip.replaceChildren(el('strong', null, 'bieżący: ' + bucketLabel(x.key, g) + (g === 'day' ? '.' + x.key.slice(0, 4) : '')),
        el('div', null, int(x.orders) + ' zam. · ' + zl(x.value)), ...(withCost ? costTip(x.cost, { value: x.value, withShipping: true }) : []), el('div', null, 'średni koszyk: ' + zl(x.avg)),
        cmp ? el('div', { class: 'rp-tip-cmp' }, 'porównanie (' + prevBucketLabel(x, g) + '): ' + int(x.prevOrders) + ' zam. · ' + zl(x.prevValue)) : null);
      tip.hidden = false;
      tip.style.left = Math.min(Math.max((bx + bw / 2) / W * 100, 14), 86) + '%';
    };
    gEl.addEventListener('mouseenter', show); gEl.addEventListener('focus', show);
    gEl.addEventListener('mouseleave', () => { tip.hidden = true; });
    s.append(gEl);
    pts.push([bx + bw / 2, T + ih - (max ? ih * pv[i] / max : 0)]);
    if (i % every === 0) s.append(svg('text', { x: bx + bw / 2, y: H - 9, class: 'rp-axis', 'text-anchor': 'middle' }, bucketLabel(x.key, g)));
  });
  if (cmp && n > 1) s.append(svg('polyline', { points: pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' '), class: 'rp-prev' }));
  if (cmp && n <= 45) for (const p of pts) s.append(svg('circle', { cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: 2.6, class: 'rp-prev-dot' }));
  return wrap;
}

/** Karta wykresu — jeden węzeł na cały pobyt na ekranie: nowe dane podmieniają tylko jej zawartość (wykres #rpChart zostaje tym samym elementem). */
function chartCard(d) {
  const u = S.ui;
  if (!u.chartCard) { u.chartWrap = el('div', { class: 'rp-chart-wrap', id: 'rpChart' }); u.chartCard = el('section', { class: 'card rp-card', id: 'rpChartCard' }); u.chartBody = el('div', { id: 'rpChartBody' }, u.chartWrap); }
  const segs = el('div', { class: 'rp-segs', role: 'group', 'aria-label': 'Co pokazać na wykresie' });
  for (const [k, label, tip] of METRICS) segs.append(el('button', { type: 'button', class: 'rp-seg', 'data-metric': k, 'aria-pressed': String(S.Q.met === k), title: tip, onclick: () => setQ({ met: k }, true) }, label));
  const legend = legendNode(d, null);
  chart(d, S.Q.met, u.chartWrap);
  u.chartCard.replaceChildren(el('div', { class: 'rp-head' }, el('h2', null, 'Sprzedaż w czasie'), segs, el('span', { class: 'rp-grow' }), zoomButton(u.chartWrap, 'Sprzedaż w czasie — ' + rangeText(d.range.from, d.range.to), legend)), legend, u.chartBody);
  const cl = S.Q.met === 'value' ? costLegend(d.series.map(x => x.cost), () => chartCard(d), 'rpCostLegend') : null;
  if (cl) legend.append(cl);
  return u.chartCard;
}

/** Definicje zakładek: kolumny (klucz, nagłówek, tooltip, typ) i wiersze z odpowiedzi serwera. */
function tabs(d) {
  const g = d.range.group, r = d.range, cmp = r.compare, cur = 'Okres bieżący (' + rangeText(r.from, r.to) + '). ', cm = cmp ? 'Okres porównawczy (' + rangeText(r.prevFrom, r.prevTo) + '). ' : '';
  const valueCol = { key: 'value', label: 'Wartość', num: true, tip: cur + 'Suma wartości zamówień po rabatach i kuponach (z dostawą, brutto)', fmt: zl, bar: true, type: 'number' };
  const ordersCol = { key: 'orders', label: 'Zamówienia', num: true, tip: cur + 'Liczba zamówień', fmt: int, type: 'number' };
  const avgCol = { key: 'avg', label: 'Średni koszyk', num: true, tip: cur + 'Wartość podzielona przez liczbę zamówień', fmt: zl, type: 'number' };
  const nameCol = (label, tip) => ({ key: 'name', label, tip: tip || label, text: true, type: 'text', locked: true });
  const prodCols = [{ key: 'qty', label: pcsLabel(d.pcs), num: true, tip: cur + 'Suma ilości sprzedanych sztuk.' + (d.pcs ? PCS_TIP : ''), fmt: qty, type: 'number' }, { key: 'orders', label: 'Zamówienia', num: true, tip: cur + 'W ilu zamówieniach wystąpił produkt', fmt: int, type: 'number' },
    { ...valueCol, tip: cur + 'Suma wartości pozycji produktu po rabatach i kuponach (rabat zamówienia podzielony proporcjonalnie na pozycje; bez dostawy)' }];
  // S8: liczba sztuk / zamówień produktu prowadzi do listy zamówień z tym produktem, w okresie i statusach raportu
  const toOrders = x => (x.id ? ordersHref(x.id, x.name, r.from, r.to, d.statuses) : null), ordTip = 'Pokaż zamówienia z tym produktem w okresie ' + rangeText(r.from, r.to) + ' (filtry raportu: okres i liczone statusy)';
  // S2: stan fizyczny na początek sezonu obejmującego początek okresu (kolumna domyślnie ukryta — „Kolumny”); dane dociągane dopiero po jej włączeniu
  const season = seasonStartOf(r.from, S.Q.ss), st = stockFor(d, season);
  const stockCol = { key: 'stock', label: 'Stan na początek sezonu (' + rangeText(season, season) + ')', menuLabel: 'Stan na początek sezonu', num: true, type: 'number', adv: true, lazy: () => ensureStock(d, season),
    tip: 'Ile sztuk było w magazynach ' + rangeText(season, season) + ' na początku dnia — stan fizyczny wg ewidencji magazynowej panelu (Magazyny → Historia), wszystkie magazyny razem. Sezon zaczyna się 1. dnia miesiąca ustawionego w „Więcej opcji” → „Sezon”.' + (d.pcs ? PCS_TIP : ''),
    cell: x => stockCell(st, x) };
  return {
    series: { label: 'Sprzedaż w czasie', tip: 'Wartość, liczba zamówień i średni koszyk w kolejnych ' + (g === 'month' ? 'miesiącach' : g === 'week' ? 'tygodniach' : 'dniach') + ' — z odpowiednikiem z okresu porównawczego',
      cols: [{ key: 'label', label: g === 'month' ? 'Miesiąc' : g === 'week' ? 'Tydzień (pon.–niedz.)' : 'Dzień', tip: 'Przedział okresu bieżącego', text: true, type: 'text', locked: true }, ordersCol, valueCol, { ...avgCol, adv: true },
        ...(cmp ? [{ key: 'prevLabel', label: 'Porównanie: przedział', tip: cm + 'Przedział, z którym zestawiono wiersz', text: true, type: 'text', adv: true },
          { key: 'prevOrders', label: 'Porównanie: zamówienia', num: true, tip: cm + 'Liczba zamówień w odpowiadającym przedziale', fmt: int, type: 'number', adv: true },
          { key: 'prevValue', label: 'Porównanie: wartość', num: true, tip: cm + 'Wartość w odpowiadającym przedziale', fmt: zl, type: 'number' },
          { key: 'diff', label: 'Zmiana (zł)', num: true, tip: 'Wartość bieżąca minus wartość z porównania, ze znakiem', fmt: v => (v > 0 ? '+' : v < 0 ? '−' : '') + zl(Math.abs(v)), type: 'number' },
          { key: 'delta', label: 'Zmiana (%)', num: true, tip: 'Zmiana wartości względem porównania. „—”, gdy w porównaniu było 0 (nie da się policzyć %)', fmt: pctFmt, type: 'number' }] : [])],
      rows: d.series.map(s => ({ ...s, label: bucketLabel(s.key, g), prevLabel: prevBucketLabel(s, g), diff: Math.round((s.value - s.prevValue) * 100) / 100, delta: pctText(s.value, s.prevValue) })), first: { sort: 'key', dir: 'asc' } },
    products: { label: 'Produkty', tip: 'Najlepiej sprzedające się produkty w okresie bieżącym' + (d.productsTotal > d.products.length ? ' (pokazano ' + d.products.length + ' z ' + d.productsTotal + ')' : ''),
      cols: [{ ...nameCol('Produkt', 'Nazwa produktu (link do karty produktu). Strzałka ▸ przy nazwie rozwija sprzedaż w rozbiciu na warianty i opcje.'), link: x => (x.id ? '#/produkty/' + encodeURIComponent(x.id) : null), cell: x => productCell(d, x) },
        { key: 'code', label: 'Kod', tip: 'Kod producenta', text: true, type: 'text', adv: true }, { ...prodCols[0], link: toOrders, linkTip: ordTip }, stockCol, { ...prodCols[1], link: toOrders, linkTip: ordTip }, prodCols[2]],
      rows: d.products.map(x => ({ ...x, stock: st && st.stock && x.id ? st.stock[x.id] : null })), expand: x => (S.varOpen.has(String(x.id)) ? variantsRow(d, x) : null) },
    categories: { label: 'Kategorie', tip: 'Sprzedaż wg kategorii produktu (kategoria główna z karty produktu)', cols: [nameCol('Kategoria'), { key: 'products', label: 'Produkty', num: true, tip: 'Ile różnych produktów z tej kategorii sprzedano', fmt: int, type: 'number', adv: true }, ...prodCols.slice(0, 1), valueCol], rows: d.categories },
    producers: { label: 'Producenci', tip: 'Sprzedaż wg producenta produktu', cols: [nameCol('Producent'), { key: 'products', label: 'Produkty', num: true, tip: 'Ile różnych produktów tego producenta sprzedano', fmt: int, type: 'number', adv: true }, ...prodCols.slice(0, 1), valueCol], rows: d.producers },
    statuses: { label: 'Statusy', tip: 'Wszystkie zamówienia okresu wg statusu — także te, których nie liczą kafelki (kolumna „Liczone”)',
      cols: [{ ...nameCol('Status'), link: x => '#/zamowienia?status=' + encodeURIComponent(x.id) + '&from=' + r.from + '&to=' + r.to, linkTip: 'Pokaż zamówienia w tym statusie z okresu raportu' }, { key: 'counted', label: 'Liczone', tip: 'Czy zamówienia w tym statusie wchodzą do sum (wg ustawienia „Co liczyć” w „Więcej opcji”)', text: true, fmt: v => (v ? 'tak' : 'nie'), type: 'text', locked: true }, ordersCol, valueCol], rows: d.byStatus },
    payments: { label: 'Formy płatności', tip: 'Liczone zamówienia wg formy płatności', cols: [nameCol('Forma płatności'), ordersCol, valueCol, { ...avgCol, adv: true }], rows: d.payments },
    deliveries: { label: 'Formy dostawy', tip: 'Liczone zamówienia wg formy dostawy', cols: [nameCol('Forma dostawy'), ordersCol, valueCol, { ...avgCol, adv: true }], rows: d.deliveries },
    woj: { label: 'Województwa', tip: 'Liczone zamówienia wg województwa klienta: z notatki klienta, a gdy jej brak — przybliżone z kodu pocztowego dostawy',
      cols: [nameCol('Województwo', 'Województwo klienta (notatka orszaku albo kod pocztowy dostawy)'), { key: 'approx', label: 'Z kodu poczt.', num: true, tip: 'Ile zamówień przypisano do województwa tylko na podstawie kodu pocztowego (bez notatki klienta)', fmt: int, type: 'number', adv: true }, ordersCol, valueCol],
      rows: d.woj.map(w => ({ ...w, name: w.key ? wojLabel(w.key) : '— nie ustalono —' })) },
  };
}

const colMenus = {};
function tableCard(d) {
  const T = tabs(d), tab = T[S.Q.tab] ? S.Q.tab : 'series', def = T[tab];
  const [qs, qd] = S.Q.so ? S.Q.so.split(':') : [], known = def.cols.some(c => c.key === qs), first = def.first || { sort: def.cols.find(c => c.bar) ? 'value' : def.cols[0].key, dir: 'desc' };
  const sort = known ? qs : first.sort, dir = known ? qd : first.dir;
  const optional = def.cols.filter(c => !c.locked);
  const mkey = tab + ':' + def.cols.map(c => c.key).join();
  const cm = optional.length ? (colMenus[mkey] = colMenus[mkey] || columnMenu({ id: 'rpCols', storeKey: 'osa-rp-cols-' + tab, cols: def.cols.map(c => ({ key: c.key, label: c.menuLabel || c.label, tip: c.tip, locked: !!c.locked, def: !c.adv })), onChange: () => setQ({}, true) })) : null;
  const cols = def.cols.filter(c => !cm || c.locked || cm.isOn(c.key));
  for (const c of cols) if (c.lazy) c.lazy();
  const rows = def.rows.slice().sort((a, b) => {
    const x = a[sort], y = b[sort], ex = x == null || x === '', ey = y == null || y === '';
    if (ex || ey) return ex === ey ? 0 : ex ? 1 : -1;   // puste zawsze na końcu
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'pl');
    return dir === 'asc' ? c : -c;
  });
  const max = Math.max(...def.rows.map(r => Number(r.value) || 0), 1);
  const head = el('tr', null, cols.map(c => sortTh({ label: c.label, sort: c.key, num: c.num, tip: c.tip, tipHeader: c.tip !== c.label, firstDir: c.num ? 'desc' : 'asc' }, { sort, dir }, (k, dd) => setQ({ so: k + ':' + dd }, true))));
  const tr = r => el('tr', { 'data-key': r.key || r.id || r.name }, cols.map(c => {
    if (c.cell) return el('td', { class: c.num ? 'n' : null, 'data-col': c.key }, c.cell(r));
    const v = r[c.key], txt = c.fmt ? c.fmt(v, r) : v == null ? '' : String(v), href = c.link && c.link(r), inner = href ? el('a', { href, title: c.linkTip || null }, txt) : txt;
    if (c.bar) return el('td', { class: 'n rp-vcell' }, el('span', { class: 'rp-vbar', style: 'width:' + Math.round((Number(v) || 0) / max * 100) + '%', 'aria-hidden': 'true' }), el('span', { class: 'rp-vnum' }, inner));
    const cls = (c.num ? 'n' : '') + (c.key === 'delta' || c.key === 'diff' ? (v > 0 ? ' rp-up' : v < 0 ? ' rp-down' : '') : '');
    return el('td', { class: cls || null }, inner);
  }));
  return el('section', { class: 'card rp-card', id: 'rpTables' },
    el('div', { class: 'rp-head' }, el('h2', null, def.label), el('span', { class: 'muted tip', title: def.tip }, def.rows.length + ' ' + (def.rows.length === 1 ? 'pozycja' : 'pozycji')),
      el('div', { class: 'rp-tabs', role: 'group', 'aria-label': 'Podział sprzedaży' }, Object.entries(T).map(([k, t]) => el('button', { type: 'button', class: 'chip', 'data-tab': k, 'aria-pressed': String(tab === k), title: t.tip, onclick: () => setQ({ tab: k, so: '' }, true) }, t.label))),
      el('span', { class: 'rp-grow' }), cm ? cm.node : null,
      downloadMenuButton('rpDl', () => exportTable(d, def, cols, rows, tab), null, !rows.length, { cls: 'secondary', label: 'Pobierz tabelę', title: 'Pobierz widoczną tabelę jako Excel albo CSV' })),
    rows.length ? el('div', { class: 'table-wrap rp-wrap' }, el('table', { id: 'rpTable', 'data-tab': tab }, el('thead', null, head), el('tbody', null, rows.flatMap(r => { const sub = def.expand && def.expand(r); return sub ? [tr(r), el('tr', { class: 'rp-subrow', 'data-sub': r.id }, el('td', { colspan: cols.length }, sub))] : [tr(r)]; }))))
      : el('div', { class: 'empty' }, 'Brak danych w okresie ' + rangeText(d.range.from, d.range.to) + ' dla tej tabeli (statusy: ' + statusPhrase().text + ').'));
}

/** Komórka nazwy produktu: strzałka rozwijająca warianty (tylko gdy produkt sprzedawał się z wariantem / opcją), link do karty, znaczek mnożnika. */
function productCell(d, x) {
  const id = String(x.id || ''), open = S.varOpen.has(id);
  const btn = x.id && x.hasVariants ? el('button', { type: 'button', class: 'ghost small rp-expand', 'data-expand': id, 'aria-expanded': String(open), title: open ? 'Zwiń warianty i opcje' : 'Pokaż sprzedaż w rozbiciu na warianty i opcje (np. rozmiar, kolor, lokalizacja)', 'aria-label': (open ? 'Zwiń' : 'Pokaż') + ' warianty produktu ' + x.name,
    onclick: () => {
      // tylko ten wiersz: bez przeliczania raportu i bez przerysowania tabeli
      const row = btn.closest('tr'), now = !S.varOpen.has(id);
      if (now) S.varOpen.add(id); else S.varOpen.delete(id);
      btn.setAttribute('aria-expanded', String(now)); btn.title = now ? 'Zwiń warianty i opcje' : 'Pokaż sprzedaż w rozbiciu na warianty i opcje (np. rozmiar, kolor, lokalizacja)';
      const next = row.nextElementSibling;
      if (next && next.classList.contains('rp-subrow')) next.remove();
      if (now) row.after(el('tr', { class: 'rp-subrow', 'data-sub': id }, el('td', { colspan: row.children.length }, variantsRow(d, x))));
    } }) : null;   // strzałkę rysuje CSS (::before wg aria-expanded) — tekst komórki to sama nazwa produktu
  return [btn, x.id ? el('a', { href: '#/produkty/' + encodeURIComponent(x.id) }, x.name) : x.name, multBadge(x)];
}
const variantsRow = (d, x) => variantsBox({ api, pid: String(x.id), name: x.name, from: d.range.from, to: d.range.to, statusIds: S.E.ids, pcs: d.pcs, product: x });

/** Stan na początek sezonu: pobierany raz na (data, lista produktów, przeliczanie) — dopiero gdy kolumna jest widoczna. */
const stockKey = (d, date) => date + '|' + (d.pcs ? 1 : 0) + '|' + d.products.map(x => x.id).filter(Boolean).join();
const stockFor = (d, date) => (S.stock && S.stock.key === stockKey(d, date) ? S.stock : null);
function ensureStock(d, date) {
  const key = stockKey(d, date), ids = d.products.map(x => String(x.id || '')).filter(Boolean);
  if ((S.stock && S.stock.key === key) || !ids.length) return;
  const mine = S.stock = { key, loading: true };
  api('reports:stockAt', { date, productIds: ids, ...(d.pcs ? { pcs: true } : {}) }).then(r => Object.assign(mine, r, { loading: false }), err => Object.assign(mine, { loading: false, error: err.message }))
    .then(() => { if (S.stock === mine && S.alive && S.data === d) renderBody(); });
}
function stockCell(st, x) {
  const na = (txt, tip) => el('span', { class: 'muted tip', title: tip }, txt);
  if (!st || st.loading) return na('…', 'Wczytywanie stanu z ewidencji magazynowej…');
  if (st.error) return na('błąd', 'Nie udało się wczytać stanu: ' + st.error);
  if (!st.available) return na('brak danych', st.reason === 'before-start' ? 'Ewidencja magazynowa panelu zaczyna się ' + rangeText(st.startDate, st.startDate) + ' — później niż początek sezonu (' + rangeText(st.date, st.date) + '), więc stanu z tego dnia nie ma. Nie zgadujemy go ze stanów Selly.'
    : st.reason === 'future' ? 'Początek sezonu jest w przyszłości.' : 'Ewidencja magazynowa panelu (Magazyny → Ewidencja) nie jest prowadzona — nie ma historii stanów.');
  const v = x.id ? st.stock[x.id] : null;
  return v == null ? na('—', 'Tego produktu nie było w ewidencji magazynowej przed ' + rangeText(st.date, st.date) + '.') : qty(v);
}

function exportTable(d, def, cols, rows, tab) {
  return { sheet: def.label, file: 'raport-sprzedazy-' + tab + '-' + d.range.from + '_' + d.range.to,
    columns: cols.map(c => ({ header: c.label, type: c.type === 'number' ? 'number' : 'text', width: c.text ? 28 : 14 })),
    rows: rows.map(r => cols.map(c => (c.type === 'number' ? (r[c.key] == null ? '' : Number(r[c.key]) || 0) : c.fmt && !c.cell ? c.fmt(r[c.key], r) : r[c.key] == null ? '' : r[c.key]))),
    note: 'Okres bieżący ' + dmy(d.range.from) + ' – ' + dmy(d.range.to) + (d.range.compare ? ' · porównanie ' + dmy(d.range.prevFrom) + ' – ' + dmy(d.range.prevTo) : ' · bez porównania') + ' · statusy: ' + statusPhrase().text + ' · dane z synchronizacji: ' + syncedLabel(d.syncedMs) };
}

function clientsCard(d) {
  const c = d.clients, tot = c.newOrders + c.returningOrders;
  const row = (id, label, tip, n, orders, value) => el('tr', { id }, el('th', { scope: 'row', class: 'tip', title: tip }, label), el('td', { class: 'n' }, int(n)), el('td', { class: 'n' }, int(orders)), el('td', { class: 'n' }, zl(value)),
    el('td', { class: 'n' }, tot ? Math.round(orders / tot * 100) + '%' : '—'));
  const th = (t, tip, n) => el('th', { class: n ? 'n' : null }, el('span', { class: 'tip', title: tip }, t));
  return el('section', { class: 'card rp-card', id: 'rpClients' }, el('div', { class: 'rp-head' }, el('h2', { class: 'tip', title: 'Powracający = klient, który miał zamówienie (poza anulowanymi) przed początkiem okresu bieżącego. Klient jest rozpoznawany po adresie e-mail. Liczone tylko dla okresu bieżącego.' }, 'Nowi i powracający klienci')),
    el('div', { class: 'table-wrap' }, el('table', { class: 'rp-small' }, el('thead', null, el('tr', null, th('Klienci', 'Grupa klientów w okresie bieżącym'), th('Osób', 'Ilu różnych klientów (adresów e-mail)', 1), th('Zamówień', 'Ile zamówień złożyła ta grupa', 1), th('Wartość', 'Suma wartości zamówień tej grupy', 1), th('Udział zamówień', 'Jaką część zamówień z adresem e-mail złożyła ta grupa', 1))),
      el('tbody', null, row('rpNew', 'Nowi', 'Pierwsze zamówienie w tym okresie', c.newCustomers, c.newOrders, c.newValue), row('rpRet', 'Powracający', 'Mieli zamówienie przed początkiem okresu', c.returning, c.returningOrders, c.returningValue)))),
    c.noEmailOrders ? el('p', { class: 'muted rp-note' }, c.noEmailOrders + ' zamówień bez adresu e-mail pominięto w tym podziale.') : null);
}

function emptyBox(what) {
  const widen = el('button', { type: 'button', class: 'secondary', id: 'rpWiden', title: 'Ustaw zakres na ostatnie 90 dni', onclick: () => { const t = isoDate(new Date()); pickRange('d90', addDays(t, -89), t); } }, 'Pokaż ostatnie 90 dni');
  return el('div', { class: 'card' }, el('div', { class: 'empty', id: 'rpEmpty' }, 'Brak zamówień w okresie ' + what + ' przy ustawieniu „statusy: ' + statusPhrase().text + '”.',
    el('p', { class: 'muted' }, 'Wybierz inny okres albo dołącz anulowane („Więcej opcji”) — w „Ustawieniach” (albo kliknij fragment paska „Co oglądasz”).'), el('div', null, widen)));
}

let fresh = null;
/** Wspólny znacznik świeżości (jeden na moduł; zegar zatrzymywany przy wyjściu). Raport jest zapamiętywany na 5 minut. */
function stamp(ms) {
  if (!fresh) fresh = freshStamp({ id: 'rp', source: 'kopii panelu (raport zapamiętywany na 5 minut)' });
  fresh.set(ms);
  return fresh.node;
}

function renderOkres(d) {
  const top = el('div', { class: 'rp-top muted' }, stamp(d.syncedMs));
  if (!d.summary.cur.orders) return [top, legendNode(d, 'rpLegend'), emptyBox(rangeText(d.range.from, d.range.to))];
  return [top, legendNode(d, 'rpLegend'), tiles(d), chartCard(d), tableCard(d), clientsCard(d)];
}

// ─── Ustawienia: zakładki rodzaju raportu + panel (na telefonie arkusz od dołu) ──────────────

const mk = (sec, label, tip, control) => el('label', { class: 'field-inline rp-field', 'data-sec': sec, title: tip }, label, control);
/** Pole z przełącznikiem segmentowym — etykieta nad nim, jak przy zwykłym polu. */
const mkGroup = (sec, label, tip, control) => el('div', { class: 'field-inline rp-field', 'data-sec': sec }, el('span', { class: 'rp-flabel tip', title: tip }, label), control);
/** Grupa w „Więcej opcji”: nagłówek z intencją („Co liczyć”) + kontrolki, każda z jednozdaniowym opisem (.rp-hint). */
const grp = (title, tip, ...nodes) => el('div', { class: 'rp-grp' }, el('h4', { class: 'rp-gh tip', title: tip }, title), ...nodes);
const hint = (text, id) => el('p', { class: 'rp-hint', id: id || null }, text);
const narrow = () => window.matchMedia('(max-width: 979px)').matches;
const MORE_KEY = 'osa-rp-more-open';

/** Początek i koniec bieżącego sezonu: od 1. dnia miesiąca `ss` (ostatniego, który już był) do dziś. */
function seasonRange(ss) {
  const t = isoDate(new Date()), y = Number(t.slice(0, 4)), a = y + '-' + String(ss).padStart(2, '0') + '-01';
  return [a <= t ? a : (y - 1) + a.slice(4), t];
}
/** Gotowe okresy na pierwszym planie: [klucz, etykieta, od, do] — pokrywają większość pytań; reszta jest pod „Własny…”. */
function quick(ss) {
  const t = isoDate(new Date());
  return [['d30', 'Ostatnie 30 dni', addDays(t, -29), t], ['d90', 'Ostatnie 90 dni', addDays(t, -89), t], ['month', 'Ten miesiąc', t.slice(0, 8) + '01', t], ['year', 'Ten rok', t.slice(0, 4) + '-01-01', t],
    ['season', 'Ten sezon (od ' + MONTHS_GEN[ss - 1] + ')', ...seasonRange(ss)]];
}
/** Pozostałe gotowe zakresy (menu pod „Własny…”) — bez tych z pierwszego planu. */
function presets() {
  const t = isoDate(new Date()), pm = addDays(t.slice(0, 8) + '01', -1), qStart = d => d.slice(0, 5) + String(Math.floor((Number(d.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0') + '-01';
  const qs = qStart(t), pqe = addDays(qs, -1), py = String(Number(t.slice(0, 4)) - 1);
  return [['Dziś', t, t], ['Wczoraj', addDays(t, -1), addDays(t, -1)], ['Ostatnie 7 dni', addDays(t, -6), t], ['Poprzedni miesiąc', pm.slice(0, 8) + '01', pm], ['Ten kwartał', qs, t], ['Poprzedni kwartał', qStart(pqe), pqe],
    ['Poprzedni rok', py + '-01-01', py + '-12-31'], ['Ostatnie 12 miesięcy', addDays(addYears(t, -1), 1), t]];
}
/** Który gotowy okres jest teraz wybrany („custom” = własne daty albo zakres spoza pierwszego planu). */
function quickKey() {
  const u = S.ui, E = S.E, m = quick(Number(S.Q.ss)).filter(q => q[2] === E.from && q[3] === E.to);
  return u.custom || !m.length ? 'custom' : (m.find(q => q[0] === u.pick) || m[0])[0];
}
/** Wybór okresu: `key` = gotowy z pierwszego planu (chowa pola dat), null = zakres z menu / własny (pola dat zostają). */
function pickRange(key, from, to) { const u = S.ui; u.pick = key; u.custom = !key; clearTimeout(S.timer); setQ({ od: from, do: to }); if (!key) syncControls(); }
function openCustom() { const u = S.ui; u.custom = true; u.pick = null; syncControls(); const f = S.root.querySelector('#rpFrom'); if (f) f.focus(); }

const VIEWS = [['okres', 'Okres', 'Jeden okres zestawiony z poprzednim okresem albo z rokiem wcześniej: kafelki, wykres, tabele, klienci'],
  ['lata', 'Lata (rok do roku)', 'Kilka lat obok siebie: wykres miesięczny rok do roku, mapa miesięcy, kategorie, produkty z kartą szczegółów'],
  ['zysk', 'Zysk i marża', 'Wartość netto, koszty zakupu, zysk i marża okresu (z bieżących cen zakupu produktów), z porównaniem w punktach procentowych'],
  ['rodziny', 'Rodziny produktów', 'Ten sam produkt w kolejnych latach (np. „Śpiewnik OTK 2021 … 2026” — osobne produkty w Selly): sprzedaż rodziny rok do roku'],
  ['zestaw', 'Zestaw produktów', 'Dowolne produkty, rodziny, kategorie lub producenci obok siebie w wybranym zakresie dat']];
const PERIODS = [['year', 'Cały rok', 'Lata kalendarzowe: 1.01–31.12 każdego roku'], ['season', 'Sezon', 'Dwanaście miesięcy od wybranego miesiąca (np. sezon od września)'], ['window', 'Te same dni', 'Ten sam dzień i miesiąc początku i końca w każdym roku (np. 1 września – 1 grudnia). Domyślnie od początku sezonu do dzisiejszego dnia.']];

/**
 * Ustawienia raportu (wzorzec: docs/ui-system.md → „Wzorzec ustawień raportu”):
 *  • rodzaj raportu = zakładki-linki nad paskiem „Co oglądasz” (to nawigacja, nie ustawienie),
 *  • panel: dwa pytania zwykłym językiem — „Jaki okres?” (gotowe okresy + „Własny…”; w widokach rok do roku „Które lata?”) i „Porównać z?”,
 *  • jedno „Więcej opcji”: Co liczyć (anulowane, statusy, niepełny rok) · Jak pokazać (oś czasu) · Sezon (od miesiąca) — tylko to, co dotyczy bieżącego widoku.
 * Jedna z kilku opcji = przełącznik segmentowy, wł. / wył. = przełącznik, długie listy (rok, miesiąc) = lista rozwijana. Miara wykresu jest przy wykresie.
 */
function buildSettings() {
  const u = S.ui;
  u.viewNav = el('nav', { class: 'viewnav rp-views', id: 'rpViews', 'aria-label': 'Rodzaj raportu', 'data-sec': 'view' }, VIEWS.map(([k, l, t]) => el('a', { id: 'rpView-' + k, 'data-v': k, href: '#/raporty', title: t }, l)));
  u.range = dateRange({ idFrom: 'rpFrom', idTo: 'rpTo', from: '', to: '', labelFrom: 'Od dnia', labelTo: 'Do dnia', titleFrom: 'Pierwszy dzień okresu bieżącego', titleTo: 'Ostatni dzień okresu bieżącego (włącznie)',
    onChange: ({ from, to }) => { if (from && to) { clearTimeout(S.timer); S.timer = setTimeout(() => setQ({ od: from, do: to }), 250); } } });
  u.range.menu.remove();   // własne gotowe zakresy — z dokładnymi datami
  u.presets = menuButton({ id: 'rpFromPresets', label: 'Inne gotowe zakresy', cls: 'secondary small rp-presets', title: 'Pozostałe gotowe zakresy (dziś, 7 dni, kwartał, poprzedni rok…) — przy każdym widać dokładne daty', items: () => presets().map(([label, a, b]) => ({ label: label + ' · ' + rangeText(a, b), title: 'Ustaw zakres ' + rangeText(a, b), run: () => pickRange(null, a, b) })) });
  const cy = Number(isoDate(new Date()).slice(0, 4)), years = Array.from({ length: 11 }, (_, i) => cy - i);
  const sel = (id, opts, onch, title) => el('select', { id, 'aria-label': title, onchange: ev => onch(ev.target.value) }, opts.map(([v, l, t]) => el('option', { value: v, title: t || null }, l)));

  // 1. „Jaki okres?” / „Które lata?”
  u.quick = segmented({ id: 'rpQuick', label: 'Jaki okres?', cls: 'vert', key: 'range', options: [...quick(Number(DEF.ss)).map(([k, l]) => [k, l]), ['custom', 'Własny…', 'Podaj własne daty albo wybierz inny gotowy zakres (dziś, 7 dni, kwartał, poprzedni rok…)']], value: 'd30',
    onChange: k => { if (k === 'custom') return openCustom(); const q = quick(Number(S.Q.ss)).find(x => x[0] === k); pickRange(k, q[2], q[3]); } });
  u.rangeNote = hint('', 'rpRangeNote');
  u.quickBlock = el('div', { class: 'rp-stack', 'data-sec': 'range' }, u.quick, u.rangeNote);
  u.yf = sel('rpYf', years.map(y => [String(y), String(y)]), v => setQ({ yf: v }), 'Od roku'); u.yt = sel('rpYt', years.map(y => [String(y), String(y)]), v => setQ({ yt: v }), 'Do roku');
  u.per = segmented({ id: 'rpPer', label: 'Okres w każdym roku', cls: 'full', key: 'per', options: PERIODS, value: S.Q.per, onChange: v => setQ({ per: v }) });
  u.lataBlock = el('div', { class: 'rp-stack' },
    el('div', { class: 'rp-pair' }, mk('range', 'Od roku', 'Pierwszy rok porównania', u.yf), mk('range', 'Do roku', 'Ostatni rok — jest „bieżący”, a poprzedni to „porównanie”', u.yt)),
    mkGroup('range', 'Okres w każdym roku', 'Co zestawiać w każdym roku: cały rok kalendarzowy, sezon (12 miesięcy od wybranego miesiąca) albo te same dni (pola niżej)', u.per));
  u.customBox = el('div', { class: 'rp-stack rp-field', id: 'rpCustom', 'data-sec': 'range' }, u.range.node, u.presets);
  // „Te same dni”: tylko dzień i miesiąc — okno powtarza się w każdym roku (B2)
  const md = (id, label, tip) => {
    const dSel = el('select', { id: id + 'D', 'aria-label': label + ' — dzień', onchange: () => apply() }), mSel = el('select', { id: id + 'M', 'aria-label': label + ' — miesiąc', onchange: () => { fill(); apply(); } }, MONTHS_GEN.map((m, i) => el('option', { value: String(i + 1).padStart(2, '0') }, m)));
    const fill = () => { const keep = Number(dSel.value) || 1, max = daysInMonth(Number(mSel.value)); dSel.replaceChildren(...Array.from({ length: max }, (_, i) => el('option', { value: String(i + 1).padStart(2, '0') }, String(i + 1)))); dSel.value = String(Math.min(keep, max)).padStart(2, '0'); };
    const apply = () => { clearTimeout(S.timer); setQ({ wf: u.wf.get(), wt: u.wt.get(), od: '', do: '' }); };
    const node = el('div', { class: 'field-inline rp-field rp-md', 'data-sec': 'range' }, el('span', { class: 'rp-flabel tip', title: tip }, label), el('div', { class: 'rp-mdpair' }, dSel, mSel));
    return { node, get: () => mSel.value + '-' + dSel.value, set: v => { mSel.value = v.slice(0, 2); fill(); dSel.value = v.slice(3); } };
  };
  u.wf = md('rpWf', 'Pierwszy dzień', 'Pierwszy dzień okna — ten sam dzień i miesiąc w każdym roku');
  u.wt = md('rpWt', 'Ostatni dzień', 'Ostatni dzień okna (włącznie) — ten sam dzień i miesiąc w każdym roku. Gdy wypada wcześniej niż pierwszy, okno przechodzi przez Nowy Rok.');
  u.winNote = hint('', 'rpWinNote');
  u.winBox = el('div', { class: 'rp-stack', id: 'rpWindow' }, el('div', { class: 'rp-pair' }, u.wf.node, u.wt.node), u.winNote);
  u.seasonLink = el('button', { type: 'button', class: 'link rp-hint', id: 'rpSeasonLink', title: 'Przejdź do ustawienia pierwszego miesiąca sezonu („Więcej opcji” → „Sezon”)', onclick: () => focusSetting('season') });
  u.rangeSec = filterSection('Jaki okres?', el('div', { class: 'rp-stack' }, u.lataBlock, u.winBox, u.quickBlock, u.customBox, u.seasonLink));

  // 2. „Porównać z?”
  u.cmp = segmented({ id: 'rpCmp', label: 'Porównać z?', cls: 'vert', key: 'cmp', options: CMP_OPTS, value: S.Q.cmp, onChange: v => setQ({ cmp: v }) });
  u.cmpNote = hint('', 'rpCmpNote');
  u.cmpSec = filterSection('Porównać z?', el('div', { class: 'rp-stack', 'data-sec': 'cmp', id: 'rpCmpBlock' }, u.cmp, u.cmpNote), { tip: 'Z czym zestawić okres bieżący — każda liczba pokazuje zmianę względem porównania' });

  // 3. „Więcej opcji”
  u.cancelSw = toggleSwitch({ id: 'rpInclCancel', label: 'Wliczaj anulowane', tip: 'Włączone: do sum wchodzą też zamówienia w statusach anulowania. Domyślnie wyłączone.', onChange: on => toggleCancelled(on) });
  u.cancelSw.input.disabled = true; u.cancelSw.title = 'Dostępne po pierwszym policzeniu raportu (wtedy znamy listę statusów).';
  u.statusBox = el('div', { class: 'muted small', id: 'rpStatusBox' }, 'Lista statusów pojawi się po pierwszym policzeniu raportu.');
  u.statusCount = el('span', { class: 'sum' });
  u.statusFold = el('details', { class: 'fold rp-subfold', id: 'rpStatusFold' }, el('summary', { title: 'Zaznacz dokładnie, które statusy zamówień liczyć (np. tylko opłacone)' }, 'Wybierz statusy', u.statusCount), u.statusBox);
  u.ytdSw = toggleSwitch({ id: 'rpYtd', label: 'Porównuj do dzisiejszego dnia', tip: 'Włączone: bieżący okres liczony do dzisiejszego dnia, a wcześniejsze lata do tego samego dnia kalendarzowego — uczciwe porównanie niepełnego roku. Wyłączone: pełne okresy.', checked: S.Q.ytd === '1', onChange: on => setQ({ ytd: on ? '1' : '0' }) });
  u.ytd = u.ytdSw.input;
  u.ytdRow = el('div', { class: 'rp-opt', 'data-sec': 'cmp' }, u.ytdSw, hint('Wcześniejsze lata kończą się tego samego dnia co bieżący, niepełny rok.'));
  u.group = segmented({ id: 'rpGroup', label: 'Oś czasu', cls: 'full', key: 'gr', options: GROUPS, value: S.Q.gr, onChange: v => setQ({ gr: v }) });
  u.groupNote = hint('', 'rpGroupNote');
  u.ss = sel('rpSs', MONTHS_LONG.map((m, i) => [String(i + 1), m]), v => { const [a, b] = seasonRange(Number(v)); setQ(!isYears(S.Q.v) && quickKey() === 'season' ? { ss: v, od: a, do: b } : { ss: v }); }, 'Sezon od miesiąca');
  u.seasonGrp = grp('Sezon', 'Sezon = 12 miesięcy od wybranego miesiąca (np. od września do sierpnia)',
    el('div', { class: 'rp-opt' }, mk('season', 'Sezon od miesiąca', 'Pierwszy miesiąc sezonu — każdy sezon to 12 miesięcy od niego', u.ss), hint('Od tego miesiąca liczymy „Ten sezon” i sezony rok do roku.')));
  u.pcsSw = toggleSwitch({ id: 'rpPcs', label: 'Przeliczaj na sztuki', tip: 'Włączone: liczby sztuk = sprzedane opakowania × liczba sztuk w opakowaniu, odczytana z nazwy produktu („(50 szt.)” → 50; brak zapisu → 1) albo ustawiona ręcznie w rodzinie produktów. Przeliczone liczby są wszędzie podpisane „Sztuki (przeliczone)”. Wartości w zł się nie zmieniają. Domyślnie wyłączone.', checked: S.Q.szt === '1', onChange: on => setQ({ szt: on ? '1' : '' }) });
  u.pcsRow = el('div', { class: 'rp-opt', 'data-sec': 'pcs' }, u.pcsSw, hint('Opakowanie „(50 szt.)” liczy się jako 50 sztuk, a nie 1.'));
  u.moreCount = el('span', { class: 'sum', id: 'rpMoreCount' });
  u.more = filterSection('Więcej opcji', el('div', { class: 'rp-stack rp-more' },
    grp('Co liczyć', 'Które zamówienia wchodzą do sum. Domyślnie wszystkie statusy poza anulowanymi.',
      el('div', { class: 'rp-opt', 'data-sec': 'status', id: 'rpStatusSec' }, u.cancelSw, hint('Domyślnie liczymy wszystkie statusy poza anulowanymi.'), u.statusFold), u.ytdRow, u.pcsRow),
    grp('Jak pokazać', 'Podział osi czasu na wykresie i w tabeli. Miarę (wartość / zamówienia / średni koszyk) przełączasz przy samym wykresie.',
      el('div', { class: 'rp-opt' }, mkGroup('group', 'Oś czasu', 'Na jakie przedziały dzielić czas na wykresie i w tabeli „Sprzedaż w czasie”. „Auto” dobiera je do długości okresu: dni do 2 miesięcy, tygodnie do ok. roku, dalej miesiące. Skrót O.', u.group), u.groupNote)),
    u.seasonGrp), { fold: true, id: 'rpMore', open: (() => { try { return localStorage.getItem(MORE_KEY) === '1'; } catch (e) { return false; } })(), tip: 'Rzadziej zmieniane: które zamówienia liczyć, podział osi czasu, początek sezonu' });
  u.more.querySelector('summary').append(u.moreCount);
  u.more.addEventListener('toggle', () => { try { localStorage.setItem(MORE_KEY, u.more.open ? '1' : '0'); } catch (e) { /* bez pamięci */ } });

  u.reset = el('button', { type: 'button', class: 'secondary', id: 'rpReset', onclick: () => { clearTimeout(S.timer); u.custom = false; u.pick = null; u.statusBox.dataset.sig = ''; go('/raporty'); }, title: 'Wraca do ustawień domyślnych: ostatnie 30 dni, porównanie z poprzednim okresem, statusy bez anulowanych, wykres wartości' }, 'Resetuj ustawienia');
  u.done = el('button', { type: 'button', class: 'secondary small', id: 'rpSheetDone', title: 'Zamknij ustawienia i wróć do raportu', onclick: () => { toggleSettings(false); u.settingsBtn.focus(); } }, 'Gotowe');
  u.panelNodes = [el('div', { class: 'rp-sheet-head' }, el('strong', null, 'Ustawienia raportu'), u.done), u.rangeSec, u.cmpSec, u.more, el('div', { class: 'rp-reset' }, u.reset)];
}

/** Wybrane statusy (id) wg adresu; puste = domyślne (wszystkie poza anulowanymi). */
const selectedStatusIds = statuses => (S.E && S.E.ids.length ? S.E.ids : statuses.filter(s => !s.cancelled).map(s => s.id));
/** Zapis wyboru statusów do adresu — domyślny wybór = brak parametru. */
function setStatuses(ids, statuses) {
  const def = statuses.filter(s => !s.cancelled).map(s => s.id);
  setQ({ st: ids.length && ids.slice().sort().join() !== def.slice().sort().join() ? ids.join() : '' });
}
function toggleCancelled(on) {
  const st = S.statuses;
  if (!st) return;
  const canc = st.filter(s => s.cancelled).map(s => s.id), cur = selectedStatusIds(st).filter(id => !canc.includes(id));
  setStatuses(on ? cur.concat(canc) : cur, st);
}

/** Zaznaczenie statusów według adresu, nie ostatniej odpowiedzi — inaczej w trakcie przeliczania pasek i przełącznik pokazywały poprzedni wybór. */
const markStatuses = list => { const ids = selectedStatusIds(list).map(String); return list.map(s => ({ ...s, selected: ids.includes(String(s.id)) })); };
function statusPanel(statuses) {
  const box = S.ui.statusBox, sw = S.ui.cancelSw, canc = statuses.filter(s => s.cancelled), sel = statuses.filter(s => s.selected);
  sw.input.disabled = !canc.length;
  sw.input.checked = canc.length > 0 && canc.every(s => s.selected);
  sw.title = canc.length ? 'Włączone: do sum wchodzą też zamówienia w statusach anulowania (' + canc.map(s => s.name).join(', ') + '). Domyślnie wyłączone.' : 'W sklepie nie ma statusu anulowania — nie ma czego dołączać.';
  // bez zmian na liście: zaznaczenia, których jeszcze nie zastosowano, zostają (odpowiedź na wcześniejsze przeliczenie je kasowała)
  const sig = JSON.stringify(statuses.map(s => [s.id, s.name, s.cancelled, s.selected]));
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  const checks = statuses.map(s => { const cb = el('input', { type: 'checkbox', value: s.id, checked: s.selected }); return el('label', { class: 'menu-check', title: s.cancelled ? 'Status anulowania — domyślnie niezaznaczony' : null }, cb, el('span', null, s.name)); });
  const apply = () => setStatuses(checks.map(l => l.firstChild).filter(cb => cb.checked).map(cb => cb.value), statuses);
  S.ui.statusCount.textContent = '(liczone: ' + sel.length + ' z ' + statuses.length + ')';
  box.className = 'rp-stack';
  box.replaceChildren(el('div', { class: 'rp-checks' }, ...checks),
    el('div', { class: 'rp-opts-actions' }, el('button', { type: 'button', class: 'ghost small', onclick: () => setQ({ st: '' }), title: S.Q.st ? 'Wróć do ustawienia domyślnego: wszystkie statusy poza anulowanymi' : 'Już ustawione domyślnie: wszystkie statusy poza anulowanymi', disabled: !S.Q.st }, 'Domyślne'),
      el('button', { type: 'button', class: 'secondary small', id: 'rpApplyStatuses', onclick: apply, title: 'Przelicz raport dla zaznaczonych statusów' }, 'Zastosuj')));
}

/** Ustawia kontrolki według adresu (bez wywoływania zdarzeń) i pokazuje tylko te, które dotyczą bieżącego widoku. */
function syncControls() {
  const u = S.ui, Q = S.Q, E = S.E, lata = isYears(Q.v), ss = Number(Q.ss);
  for (const a of u.viewNav.children) { a.href = '#/raporty' + qsOf({ ...Q, v: a.dataset.v, tab: 'series', so: '', item: '' }); if (a.dataset.v === Q.v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  u.range.from.value = E.from; u.range.to.value = E.to;
  u.cmp.set(Q.cmp); u.group.set(Q.gr); u.per.set(Q.per);
  u.yf.value = String(E.yf || Number(E.today.slice(0, 4)) - 2); u.yt.value = String(E.yt || E.today.slice(0, 4)); u.ss.value = Q.ss; u.ytd.checked = Q.ytd === '1';
  // okres: gotowe okresy (zwykłe widoki) albo lata (rok do roku); pola dat tylko dla „Własny…” / „Te same dni”
  const qk = lata ? '' : quickKey(), seasonOn = lata ? Q.per === 'season' : qk === 'season';
  for (const [k, label, a, b] of quick(ss)) { const btn = u.quick.querySelector('[data-range="' + k + '"]'); btn.textContent = label; btn.title = rangeText(a, b) + ' (' + daysText(daysBetween(a, b)) + ')'; }
  u.quick.set(qk);
  u.rangeSec.querySelector('h3').textContent = lata ? 'Które lata?' : 'Jaki okres?';
  u.lataBlock.hidden = !lata; u.quickBlock.hidden = lata;
  u.customBox.hidden = lata || qk !== 'custom';
  u.winBox.hidden = !(lata && Q.per === 'window');
  if (lata) { u.wf.set(E.win.wf); u.wt.set(E.win.wt); const w = windowText(E.win); u.winNote.textContent = w.text + ' w każdym roku (' + daysText(w.days) + (w.wraps ? ', przez Nowy Rok' : '') + ')'; }
  u.rangeNote.hidden = qk === 'custom'; u.rangeNote.textContent = rangeText(E.from, E.to) + ' (' + daysText(E.days) + ')';
  u.seasonLink.hidden = !seasonOn; u.seasonLink.textContent = 'Sezon od: ' + MONTHS_LONG[ss - 1] + ' — zmień';
  // porównanie: tylko widoki jednego okresu (rok do roku porównuje lata, zestaw — produkty)
  u.cmpSec.hidden = lata;
  u.cmpNote.textContent = Q.cmp === 'off' ? 'Raport pokaże tylko wybrany okres.' : rangeText(E.prevFrom, E.prevTo) + ' (' + daysText(daysBetween(E.prevFrom, E.prevTo)) + ')';
  u.cmpNote.title = Q.cmp === 'off' ? '' : 'Dokładne daty okresu porównawczego — na wykresie linia przerywana';
  // więcej opcji: tylko to, co dotyczy widoku; licznik zmienionych, żeby zwinięte nie ukrywało ustawień innych niż domyślne
  u.ytdRow.hidden = !lata; u.seasonGrp.hidden = !seasonOn;
  u.pcsRow.hidden = Q.v === 'zysk'; u.pcsSw.input.checked = E.pcs;
  const n = (Q.st ? 1 : 0) + (Q.gr !== DEF.gr ? 1 : 0) + (seasonOn && Q.ss !== DEF.ss ? 1 : 0) + (lata && Q.ytd !== DEF.ytd ? 1 : 0) + (E.pcs ? 1 : 0);
  u.moreCount.textContent = n ? '· zmienione: ' + n : ''; u.moreCount.title = n ? 'Tyle ustawień w „Więcej opcji” różni się od domyślnych' : '';
  u.reset.disabled = isDefault(Q);
  if (S.statuses) statusPanel(S.statuses = markStatuses(S.statuses));
}

/** Pokazuje / chowa panel ustawień. Na wąskim ekranie panel jest arkuszem od dołu: zawsze startuje zamknięty i nie zapamiętuje stanu. */
function toggleSettings(force) {
  const u = S.ui, open = force != null ? force : !u.layout.isOpen();
  u.layout.setOpen(open, force == null && !narrow());
  u.settingsBtn.setAttribute('aria-expanded', String(open));
  u.settingsBtn.textContent = open ? 'Ustawienia ▴' : 'Ustawienia ▾';
  if (open && narrow()) u.done.focus({ preventScroll: true });
}

// ─── Ładowanie i odświeżanie ────────────────────────────────────────────────

/** Po zmianie ustawień: podświetl, co się zmieniło, i przelicz albo tylko przerysuj widok. */
function sync() {
  const prev = S.shown;
  S.E = effective(S.Q);
  S.changed = new Set();
  if (prev) {
    if (prev.v !== S.Q.v) S.changed.add('view');
    else for (const k of dataKeys(S.Q)) if (prev[k] !== S.Q[k] && GROUP_OF[k]) S.changed.add(GROUP_OF[k]);
  }
  S.shown = { ...S.Q };
  syncControls();
  const key = JSON.stringify(dataKeys(S.Q).map(k => S.Q[k]));
  if (key !== S.dataKey || !S.data) {
    S.dataKey = key; clearTimeout(S.loadTimer);
    if (S.bodyKind === S.Q.v) { S.seq++; S.data = null; S.ui.body.classList.add('rp-stale'); S.ui.body.setAttribute('aria-busy', 'true'); renderSummary(); S.loadTimer = setTimeout(load, 150); } else load();
  } else { renderSummary(); renderBody(); }
}

function load() {
  const my = ++S.seq, E = S.E;
  S.data = null;
  renderSummary();
  if (S.bodyKind !== E.v) { S.ui.body.replaceChildren(loadingBox('Liczenie raportu: ' + sentence() + '…')); S.bodyKind = ''; }   // inny widok — stare wyniki nic nie mówią
  // B1: widoki rok do roku pobierają okresy partiami (rok po roku) — pasek pokazuje postęp zamiast blokady przy wielu latach
  S.progress = '';
  const progress = (done, all) => { if (my !== S.seq || !S.alive) return; S.progress = 'Przeliczam… lata ' + done + ' z ' + all; renderSummary(); };
  const req = E.v === 'rodziny' ? rodzinyFetch(api, E, S.Q, lataRequest, progress) : E.v === 'zestaw' ? zestawFetch(api, E, S.Q, lataRequest, progress) : E.v === 'lata' ? periodsBatched(api, 'reports:years', lataRequest(E), progress)
    : api(E.v === 'zysk' ? 'reports:profit' : 'reports:sales', { from: E.from, to: E.to, group: E.group, compare: E.cmp !== 'off', compareTo: E.cmp === 'year' ? 'year' : 'prev', statusIds: E.ids, ...(E.pcs ? { pcs: true } : {}) });
  req.then(d => {
    if (my !== S.seq || !S.alive) return;
    S.progress = ''; S.varOpen = new Set(); S.stock = null;
    d.kind = E.v; S.data = d;
    if (d.statuses) statusPanel(S.statuses = markStatuses(d.statuses));
    renderSummary(); renderBody();
  }).catch(err => {
    if (my !== S.seq || !S.alive) return;
    const adm = (ctx.boot && ctx.boot.adminUrl) || 'https://takimarket.pl/adm/';
    S.bodyKind = ''; S.progress = ''; unstale();
    const tooLong = !isYears(E.v) && E.days > 1100, cy = Number(E.today.slice(0, 4));   // B1: jeden okres > ok. 3 lat — zamiast ślepej uliczki link do tych samych lat rok po roku
    S.ui.body.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error', id: 'rpError' },
      isUnavailable(err) ? 'Raporty sprzedaży potrzebują backendu Cloudflare — ten serwer ich nie obsługuje.' : 'Nie udało się policzyć raportu (' + sentence() + '): ' + err.message,
      tooLong ? el('p', null, el('a', { class: 'btn-secondary', id: 'rpToYears', href: '#/raporty' + qsOf({ ...DEF, v: 'lata', yf: String(Math.max(Number(E.from.slice(0, 4)), cy - 11)), yt: E.to.slice(0, 4), st: S.Q.st, szt: S.Q.szt }), title: 'Te same lata w widoku „Lata (rok do roku)” — każdy rok liczony osobno, bez limitu długości' }, 'Pokaż lata ' + E.from.slice(0, 4) + '–' + E.to.slice(0, 4) + ' rok do roku')) : null,
      el('p', null, sellyLink('Otwórz raporty w panelu Selly ↗', adm + '?a=statistics.orders', 'Raporty sprzedaży w panelu Selly (nowa karta)')),
      el('div', null, el('button', { type: 'button', class: 'secondary', onclick: load }, 'Spróbuj ponownie')))));
  });
}

/** Wpisane w treści raportu (nazwa zestawu, szukanie, edycja rodziny) i otwarte sekcje przeżywają narysowanie nowych danych — w tym samym widoku i tej samej rodzinie. */
function typedKeep() {
  const b = S.ui.body, ctx = [S.Q.v, S.Q.fam].join('|'), same = b.dataset.ctx === ctx, act = document.activeElement;
  b.dataset.ctx = ctx;
  if (!same) return () => {};
  const vals = [...b.querySelectorAll('input[id]')].filter(i => i.__typed && i.type !== 'checkbox' && i.value).map(i => [i.id, i.value]);
  const open = [...b.querySelectorAll('details[id]')].filter(d => d.open).map(d => d.id), focus = act && act.id && b.contains(act) ? { id: act.id, s: act.selectionStart, e: act.selectionEnd } : null;
  return () => {
    for (const id of open) { const d = document.getElementById(id); if (d) d.open = true; }
    for (const [id, v] of vals) {
      const i = document.getElementById(id);
      if (!i || i.value === v) continue;
      i.value = v; i.__typed = true;
      if (i.type === 'search') i.dispatchEvent(new Event('input', { bubbles: true }));   // wyniki szukania
    }
    const f = focus && document.getElementById(focus.id);
    if (f && document.activeElement !== f) { f.focus({ preventScroll: true }); try { if (focus.s != null) f.setSelectionRange(focus.s, focus.e); } catch (e) { /* pole bez zaznaczenia */ } }
  };
}
function unstale() { S.ui.body.classList.remove('rp-stale'); S.ui.body.removeAttribute('aria-busy'); }
function renderBody() {
  const d = S.data;
  if (!d) return;
  S.bodyKind = d.kind; unstale();
  const pcs = !!d.pcs, keep = typedKeep();
  S.ui.body.replaceChildren(...(d.kind === 'rodziny' ? rodzinyRender({ Q: S.Q, E: S.E, d, setQ, api, statusPhrase, sentence, reload: load, pcs }) : d.kind === 'zestaw' ? zestawRender({ Q: S.Q, E: S.E, d, setQ, api, statusPhrase, sentence, pcs }) : d.kind === 'lata' ? lataRender({ Q: S.Q, E: S.E, d, setQ, api, statusPhrase, sentence, pcs }) : d.kind === 'zysk' ? zyskRender({ Q: S.Q, d, setQ, statusPhrase, legend: legendNode(d, 'rpLegend') }) : renderOkres(d)));
  keep();
}

function build(el0) {
  const u = S.ui;
  buildSettings();
  u.summary = el('section', { class: 'rp-summary stick-bar', id: 'rpSummary', 'aria-label': 'Co oglądasz: okres, porównanie i liczone statusy' });
  u.body = el('div', { id: 'rpBody' });
  u.body.addEventListener('input', ev => { ev.target.__typed = true; });
  u.layout = filterLayout({ key: 'raporty', panelId: 'rpSettings', panelNodes: u.panelNodes, mainNodes: [u.body], defaultOpen: true });
  u.panelEl = u.layout.panel;
  u.panelEl.setAttribute('aria-label', 'Ustawienia raportu');
  u.panelEl.addEventListener('keydown', ev => { if (ev.key === 'Escape' && narrow() && !ev.defaultPrevented && !ev.target.closest('.menu-pop, .dp-pop')) { toggleSettings(false); u.settingsBtn.focus(); } });
  u.layout.node.append(el('div', { class: 'rp-backdrop', 'aria-hidden': 'true', onclick: () => toggleSettings(false) }));   // telefon: tło pod arkuszem ustawień
  u.settingsBtn = el('button', { type: 'button', class: 'secondary', id: 'rpSettingsBtn', 'aria-expanded': 'false', 'aria-controls': 'rpSettings', title: 'Pokaż lub ukryj ustawienia raportu: okres, porównanie i „Więcej opcji” (statusy, oś czasu)', onclick: () => toggleSettings() }, 'Ustawienia ▾');
  el0.replaceChildren(pageToolbar({ title: 'Raporty sprzedaży', sub: 'Ile sprzedaliśmy i jak to wypada na tle poprzedniego okresu — z zamówień w kopii panelu. Rodzaj raportu wybierasz poniżej, okres i porównanie — w „Ustawieniach”.', actions: [boardLink(), u.settingsBtn] }), u.viewNav, u.summary, u.layout.node);
  toggleSettings(narrow() ? false : u.layout.isOpen());
  S.built = true;
}

/** „Raport dla zarządu” (#/raporty/zarzad) — tylko administrator (serwer i tak odmawia reports:board innym); link = nawigacja (drugorzędny). */
const boardLink = () => (ctx.boot && ctx.boot.isAdmin ? el('a', { class: 'btn-secondary', id: 'rpBoardLink', href: '#/raporty/zarzad',
  title: 'Jedna strona A4 do druku lub PDF: sprzedaż brutto, zamówienia, średni koszyk rok do roku, licencje, województwa i top 5 produktów — same liczby, bez danych klientów (tylko administrator)' }, 'Raport dla zarządu') : null);

// Raport dla zarządu: osobny plik ładowany dopiero na #/raporty/zarzad (umowa: mount(box, { query }) → { stop(), update(o) })
const B = { view: null, seq: 0 };
function stopBoard() { B.seq++; if (B.view) { try { B.view.stop(); } catch (e) { /* widok już zdjęty */ } } B.view = null; }
function mountBoard(el0, params) {
  if (fresh) fresh.stop();
  S.seq++; S.alive = false; clearTimeout(S.timer); clearTimeout(S.loadTimer);
  S.built = false; S.root = null;   // powrót na #/raporty buduje ekran raportów od nowa
  const o = { query: (params && params.query) || new URLSearchParams() };
  if (B.view) { B.view.update(o); return undefined; }
  const my = ++B.seq;
  el0.replaceChildren(el('div', { class: 'card' }, loadingBox('Wczytuję raport dla zarządu…')));
  return import('./raportyZarzad.js?v=56c844f7').then(m => { if (my === B.seq) B.view = m.mount(el0, o); });
}

export default {
  id: 'raporty',
  title: 'Raporty sprzedaży',
  routes: [],
  mount(el0, params) {
    if (params && params.parts && params.parts[0] === 'zarzad') return mountBoard(el0, params);
    stopBoard();
    S.alive = true;
    if (!S.built || S.root !== el0) { S.root = el0; S.dataKey = ''; S.data = null; S.shown = null; S.bodyKind = ''; S.ui.chartCard = null; build(el0); }
    S.Q = readQ(params && params.query);
    const click = id => () => { const n = document.getElementById(id); if (!n || n.disabled) return false; n.click(); return true; };
    shortcuts.scope('raporty', [
      { keys: ['d'], label: 'D', desc: 'Przejdź do wyboru okresu (własne daty: pole „od dnia”)', run: () => { if (isYears(S.Q.v)) focusSetting('range'); else { if (!S.ui.layout.isOpen()) toggleSettings(true); openCustom(); } return true; } },
      { keys: ['c'], label: 'C', desc: 'Przejdź do ustawienia porównania', run: () => { focusSetting('cmp'); return true; } },
      { keys: ['f'], label: 'F', desc: 'Przejdź do wyboru liczonych statusów („Więcej opcji”)', run: () => { focusSetting('status'); return true; } },
      { keys: ['o'], label: 'O', desc: 'Przejdź do ustawienia osi czasu (dni / tygodnie / miesiące; „Więcej opcji”)', run: () => { focusSetting('group'); return true; } },
      { keys: ['s'], label: 'S', desc: 'Pokaż lub zwiń szczegóły paska „Co oglądasz”', run: () => { setSumOpen(!sumOpen()); return true; } },
      { keys: ['e'], label: 'E', desc: 'Otwórz menu pobierania tabeli', run: click('rpDl') },
    ]);
    sync();
  },
  unmount() { stopBoard(); if (fresh) fresh.stop(); S.seq++; S.alive = false; clearTimeout(S.timer); clearTimeout(S.loadTimer); },
};
