// Raporty sprzedaży — sprzedaż jednego produktu w rozbiciu na warianty i opcje (S1). Dociągane dopiero po rozwinięciu wiersza produktu
// (akcja reports:variants, jedno wąskie zapytanie), więc lista produktów nie kosztuje więcej. Domyślnie pełne warianty; gdy tekst wariantu ma
// nazwane cechy („Rozmiar: L, Kolor: czerwony”), „Rozbij według” pozwala zsumować po jednej z nich (np. tylko rozmiar albo tylko lokalizacja).
import { el, loadingBox } from '../core/ui.js?v=8393ab54';
import { zl, int, qty, rangeText, pcsLabel, PCS_TIP } from './raportyKit.js?v=8393ab54';
import { variantDims, groupVariants, variantsMatch } from './raportyWariantyLogika.js?v=8393ab54';

const DIM_KEY = 'osa-rp-var-dim';
const lastDim = () => { try { return localStorage.getItem(DIM_KEY) || ''; } catch (e) { return ''; } };
const saveDim = v => { try { localStorage.setItem(DIM_KEY, v); } catch (e) { /* bez pamięci */ } };

/**
 * Panel wariantów produktu. o: { api, pid, name, from, to, statusIds, pcs, product: { qty, value, orders } (wiersz produktu — do kontroli sumy) }.
 * Zwraca węzeł; dane wczytuje sam (stan ładowania i błąd z „Spróbuj ponownie” w środku).
 */
export function variantsBox(o) {
  const box = el('div', { class: 'rp-variants', 'data-pid': o.pid });
  const load = () => {
    box.replaceChildren(loadingBox('Wczytywanie wariantów…'));
    o.api('reports:variants', { pid: o.pid, from: o.from, to: o.to, statusIds: o.statusIds, ...(o.pcs ? { pcs: true } : {}) }).then(d => { if (box.isConnected) draw(d.periods[0]); })
      .catch(err => { if (box.isConnected) box.replaceChildren(el('p', { class: 'muted small', role: 'alert' }, 'Nie udało się wczytać wariantów: ' + err.message + ' ', el('button', { type: 'button', class: 'ghost small', onclick: load }, 'Spróbuj ponownie'))); });
  };
  const draw = p => {
    const dims = variantDims(p.rows), hasText = p.rows.some(r => r.variant);
    let dim = dims.includes(lastDim()) ? lastDim() : '';
    const body = el('div', { class: 'table-wrap' });
    const th = (t, tip, n) => el('th', { class: n ? 'n' : null }, el('span', { class: tip === t ? null : 'tip', title: tip }, t));
    const table = () => {
      const rows = groupVariants(p.rows, dim), max = Math.max(1, ...rows.map(r => r.value));
      body.replaceChildren(el('table', { class: 'rp-small rp-vartable' },
        el('thead', null, el('tr', null, th(dim || 'Wariant', dim ? 'Wartość cechy „' + dim + '” wybranej przy zamówieniu (pozostałe cechy zsumowane)' : 'Wariant / opcje produktu wybrane przy zamówieniu — tekst z pozycji zamówienia'),
          th(pcsLabel(o.pcs), 'Suma sprzedanych sztuk w tym wariancie.' + (o.pcs ? PCS_TIP : ''), 1), th('Zamówienia', 'W ilu zamówieniach wystąpił ten wariant', 1), th('Wartość', 'Suma wartości pozycji po rabatach i kuponach (brutto, bez dostawy)', 1), th('Udział', 'Jaką część wartości produktu daje ten wariant', 1))),
        el('tbody', null, rows.map(r => el('tr', { 'data-variant': r.label }, el('td', null, r.label), el('td', { class: 'n' }, qty(r.qty)), el('td', { class: 'n' }, int(r.orders)), el('td', { class: 'n' }, zl(r.value)),
          el('td', { class: 'n' }, p.value ? Math.round(r.value / p.value * 1000) / 10 + '%' : '—', el('span', { class: 'rp-share', 'aria-hidden': 'true' }, el('span', { style: 'width:' + (r.value / max * 100).toFixed(1) + '%' })))))),
        el('tfoot', null, el('tr', { class: 'rp-total' }, el('th', { scope: 'row' }, 'Razem'), el('td', { class: 'n' }, qty(p.qty)), el('td', { class: 'n' }, int(p.orders)), el('td', { class: 'n' }, zl(p.value)), el('td', { class: 'n' }, '100%')))));
    };
    if (!hasText) {
      box.replaceChildren(el('p', { class: 'muted small' }, 'W okresie ' + rangeText(o.from, o.to) + ' ten produkt sprzedawał się bez wariantów i opcji.'));
      return;
    }
    const ok = variantsMatch(p, o.product);
    const dimSel = dims.length ? el('label', { class: 'field-inline', title: 'Domyślnie każdy wariant osobno. Wybierz jedną cechę (np. rozmiar albo lokalizację), aby zsumować sprzedaż tylko według niej.' }, 'Rozbij według',
      el('select', { class: 'rp-vardim', 'aria-label': 'Rozbij warianty według', onchange: ev => { dim = ev.target.value; saveDim(dim); table(); } }, el('option', { value: '' }, 'Każdy wariant osobno'), dims.map(x => el('option', { value: x, selected: x === dim }, x)))) : null;
    table();
    box.replaceChildren(el('div', { class: 'rp-head' }, el('strong', null, 'Warianty i opcje'), el('span', { class: 'muted small' }, rangeText(o.from, o.to)), el('span', { class: 'rp-grow' }), dimSel), body,
      el('p', { class: 'muted small rp-varsum' + (ok ? '' : ' warn'), role: ok ? null : 'alert' }, ok ? 'Suma wariantów = wartość produktu ✓' : 'Uwaga: suma wariantów (' + qty(p.qty) + ' szt., ' + zl(p.value) + ') różni się od wiersza produktu (' + qty(o.product.qty) + ' szt., ' + zl(o.product.value) + ') — dane mogły się zmienić między pobraniami; odśwież raport.',
        p.total > p.rows.length ? ' Pokazano ' + p.rows.length + ' z ' + p.total + ' wariantów (największe wg wartości) — „Razem” obejmuje wszystkie.' : ''));
  };
  load();
  return box;
}
