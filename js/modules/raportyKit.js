// Wspólne drobiazgi ekranu „Raporty sprzedaży” (raporty.js = powłoka i widok „Okres”, raportyLata.js = widok „Lata”): formaty liczb i dat,
// różnica między okresem bieżącym a porównawczym, wykresy SVG w kolorach motywu.
import { el, money } from '../core/ui.js?v=56c844f7';

const SVG = 'http://www.w3.org/2000/svg';
export const svg = (tag, attrs, ...kids) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) n.setAttribute(k, v);
  for (const c of kids) if (c != null) n.append(c);
  return n;
};
export const zl = v => money(v) + ' zł';
export const zl0 = v => Math.round(Number(v) || 0).toLocaleString('pl-PL') + ' zł';
export const int = v => Math.round(Number(v) || 0).toLocaleString('pl-PL');
export const qty = v => (Number(v) || 0).toLocaleString('pl-PL', { maximumFractionDigits: 2 });
export const pct1 = v => String(Math.round(v * 10) / 10).replace('.', ',');
export const MONTHS = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
export const MONTHS_LONG = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];

// ─── Daty (yyyy-MM-dd, południe UTC — bez przesunięć strefy) ────────────────
export { isoOf, addDays, daysBetween, addYears, validIso } from './raportyDaty.js?v=56c844f7';
import { isoOf, addDays, daysBetween, addYears, validIso } from './raportyDaty.js?v=56c844f7';
const pad = n => String(n).padStart(2, '0');
const parse = s => new Date(s + 'T12:00:00Z');
export const ddmm = d => d.slice(8, 10) + '.' + d.slice(5, 7);
export const dmy = d => d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4);
const dm = d => Number(d.slice(8, 10)) + '.' + Number(d.slice(5, 7));
/** Zakres po ludzku: „1.10–31.10.2026”, „5.11.2026”, „1.12.2025–31.01.2026”. */
export function rangeText(a, b) {
  if (!a || !b) return '—';
  if (a === b) return dm(a) + '.' + a.slice(0, 4);
  return a.slice(0, 4) === b.slice(0, 4) ? dm(a) + '–' + dm(b) + '.' + a.slice(0, 4) : dm(a) + '.' + a.slice(0, 4) + '–' + dm(b) + '.' + b.slice(0, 4);
}
export const daysText = n => n + ' ' + (n === 1 ? 'dzień' : 'dni');

// ─── Różnica bieżący ↔ porównanie ───────────────────────────────────────────
/**
 * Pokazuje zmianę: strzałka, znak, kwota i procent. Styl neutralny, gdy porównanie jest wyłączone, brak danych albo baza = 0.
 * o: { fmt (formatuje kwotę/liczbę), cmp (czy porównanie włączone), curLabel, prevLabel, neutral (kolor bez oceny wzrost = dobrze) }
 */
export function deltaEl(cur, prev, o) {
  const fmt = o.fmt || int, who = (o.curLabel ? 'bieżący (' + o.curLabel + ')' : 'bieżący') + ' ' + fmt(cur) + ' · ' + (o.prevLabel ? 'porównanie (' + o.prevLabel + ')' : 'porównanie') + ' ' + (prev == null ? '—' : fmt(prev));
  if (o.cmp === false) return el('span', { class: 'rp-delta off tip', title: 'Porównanie jest wyłączone (ustawienie „Porównanie”). Wartości widać tylko dla okresu bieżącego.' }, 'bez porównania');
  if (prev == null) return el('span', { class: 'rp-delta off tip', title: 'Ta liczba jest liczona tylko dla okresu bieżącego — nie ma jej dla okresu porównawczego.' }, 'porównanie niedostępne');
  const diff = Math.round((cur - prev) * 100) / 100, sign = diff > 0 ? '+' : diff < 0 ? '−' : '';
  if (!prev) {
    return el('span', { class: 'rp-delta flat tip', title: 'W okresie porównawczym było 0, więc zmiany procentowej nie da się policzyć. ' + who }, '● ' + sign + fmt(Math.abs(diff)) + ' · brak % (porównanie = 0)');
  }
  const p = Math.round((cur - prev) / prev * 1000) / 10, cls = !diff ? 'flat' : o.neutral ? 'flat' : diff > 0 ? 'up' : 'down';
  return el('span', { class: 'rp-delta tip ' + cls, title: 'Zmiana bieżącego względem porównania: ' + who + '.' },
    (diff > 0 ? '▲ ' : diff < 0 ? '▼ ' : '● ') + (diff ? sign + fmt(Math.abs(diff)) + ' (' + (p > 0 ? '+' : p < 0 ? '−' : '') + pct1(Math.abs(p)) + '%)' : 'bez zmian'));
}
/** Sama zmiana procentowa (do tabel): „+12,5%” / „−3,0%” / „—”. */
export const pctText = (cur, prev) => (prev ? (cur - prev) / prev * 100 : null);
export const pctFmt = v => (v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + pct1(Math.abs(v)) + '%');

export function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

/** Kolor roku / okresu z palety motywu (zmienne CSS, więc działa w jasnym i ciemnym). */
export const periodColor = i => 'var(--tone-' + (i % 6 + 1) + ')';
/** Mała linia trendu (kolor = currentColor). */
export function sparkline(values) {
  const v = values.map(x => x || 0);
  if (v.length < 2) return null;
  const W = 84, H = 22, max = Math.max(...v), min = Math.min(0, ...v);
  const pts = v.map((val, i) => [((W - 4) * i) / (v.length - 1) + 2, H - 3 - ((H - 6) * (val - min)) / (max - min || 1)]);
  return svg('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'rp-spark', 'aria-hidden': 'true' },
    svg('polyline', { points: pts.map(p => p.join(',')).join(' ') }), svg('circle', { cx: pts[pts.length - 1][0], cy: pts[pts.length - 1][1], r: 2.5 }));
}

/** Wiersz-kafelek: etykieta (tooltip), duża liczba, linia „porównanie” i zmiana. */
export function tile(k, label, tip, main, extra) {
  return el('div', { class: 'rp-tile', 'data-k': k }, el('div', { class: 'rp-tile-label tip', title: tip }, label), el('div', { class: 'rp-big' }, main), ...(extra || []).filter(Boolean));
}

// ─── Powiększanie wykresu (S5) ──────────────────────────────────────────────
/**
 * Przycisk „Powiększ” przy wykresie: przenosi TEN SAM węzeł wykresu (podpowiedzi i przełączniki działają dalej) do okna na cały ekran
 * i po zamknięciu (Esc, „Zamknij”, klik w tło) odkłada go na miejsce. target = węzeł wykresu albo funkcja, która go zwraca; legend — węzeł legendy (kopiowany).
 */
export function zoomButton(target, title, legend) {
  const btn = el('button', { type: 'button', class: 'ghost small rp-zoombtn', title: 'Powiększ wykres na cały ekran (zamknięcie: Esc)', 'aria-label': 'Powiększ wykres: ' + title, onclick: () => {
    const node = typeof target === 'function' ? target() : target, lg = typeof legend === 'function' ? legend() : legend;
    if (!node || !node.isConnected || node.closest('dialog')) return;
    const mark = document.createComment('wykres'), close = el('button', { type: 'button', class: 'secondary', title: 'Zamknij powiększenie (Esc)' }, 'Zamknij');
    const dlg = el('dialog', { class: 'rp-zoom', 'aria-label': 'Powiększony wykres: ' + title }, el('div', { class: 'rp-zoom-head' }, el('h2', null, title), close), lg ? lg.cloneNode(true) : null, el('div', { class: 'rp-zoom-body' }));
    node.replaceWith(mark);
    dlg.lastChild.append(node);
    const done = () => { if (mark.isConnected) mark.replaceWith(node); dlg.remove();
      // raport przerysowany w międzyczasie: fokus na ten sam przycisk nowego wykresu
      const b = btn.isConnected ? btn : [...document.querySelectorAll('.rp-zoombtn')].find(x => x.getAttribute('aria-label') === btn.getAttribute('aria-label'));
      if (b) b.focus(); };
    close.onclick = () => dlg.close();
    dlg.addEventListener('close', done);
    dlg.addEventListener('click', ev => { if (ev.target === dlg) dlg.close(); });
    document.body.append(dlg);
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    close.focus();
  } }, '⤢ Powiększ');
  return btn;
}

// ─── „Przeliczaj na sztuki” (S3 / S4) ───────────────────────────────────────
/** Etykieta miary sztuk: przeliczone wartości zawsze nazwane wprost. */
export const pcsLabel = (on, plain) => (on ? 'Sztuki (przeliczone)' : plain || 'Sztuki');
/** Uczciwy opis zakresu sprzedaży (które statusy wchodzą do sum) — dopisywany do podpowiedzi kwot. */
export const STATUS_NOTE = 'Domyślnie pomijamy tylko zamówienia anulowane i odrzucone — zwroty i nieopłacone są wliczone.';
export const PCS_TIP = ' Przeliczone na sztuki: sprzedane opakowania × liczba sztuk w opakowaniu (z nazwy produktu, np. „(50 szt.)” → 50, albo ustawiona ręcznie w rodzinie produktów).';
/** Znaczek „×50” przy produkcie, którego ilość przeliczono (mult > 1). */
export const multBadge = r => (r && r.mult > 1 ? el('span', { class: 'rp-mult tip', title: 'Opakowanie = ' + r.mult + ' szt.' + (r.units != null ? ' Sprzedane opakowania: ' + qty(r.units) + ' → ' + qty(r.units * r.mult) + ' szt.' : '') }, '×' + r.mult) : null);

// ─── Lista zamówień z filtrami raportu (S8) ─────────────────────────────────
/** Adres listy zamówień zawierających produkt, w okresie i statusach raportu (statuses = lista z odpowiedzi raportu; wszystkie zaznaczone → bez filtra statusu). */
export function ordersHref(pid, name, from, to, statuses) {
  const p = new URLSearchParams({ product: String(pid) });
  if (name) p.set('pname', String(name).slice(0, 80));
  if (from) p.set('from', from);
  if (to) p.set('to', to);
  const sel = (statuses || []).filter(s => s.selected);
  if (statuses && sel.length && sel.length < statuses.length) p.set('status', sel.map(s => s.id).join(','));
  return '#/zamowienia?' + p;
}

// ─── Okresy partiami (B1) ───────────────────────────────────────────────────
/**
 * Raporty rok do roku pobierane partiami (domyślnie po 3 okresy na wywołanie) zamiast jednego dużego zapytania — dowolna liczba lat nie trafia
 * w limity jednego wywołania Workera, a każdy okres i tak ma własny cache po stronie serwera. Wyniki sklejane w kolejności okresów.
 * onProgress(zrobione, wszystkie) — do komunikatu „Liczę lata 3 z 7…”.
 */
export async function periodsBatched(api, action, params, onProgress, size = 3) {
  const P = params.periods || [];
  if (P.length <= size) return api(action, params);
  let first = null;
  const out = [];
  for (let i = 0; i < P.length; i += size) {
    // oś czasu „auto” ustala pierwsza partia — kolejne dostają ją jawnie, żeby wszystkie okresy miały te same przedziały
    const r = await api(action, { ...params, periods: P.slice(i, i + size), ...(first && first.group ? { group: first.group } : {}) });
    first = first || r;
    out.push(...r.periods);
    if (onProgress) onProgress(Math.min(i + size, P.length), P.length);
  }
  return { ...first, periods: out };
}
