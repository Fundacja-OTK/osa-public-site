// #/ceny-auto — „Automatyzacje zmian cen” Selly (tylko podgląd): nazwa, okres, zmiana, liczba produktów, zajęte miejsca, czy założył panel.
// Dane: price:schedList (API JSON Selly na sesji użytkownika, pamięć 5 min). Zmiany — w Selly albo w kalkulatorze cen.
import { el, loadingBox, sellyLink } from '../core/ui.js?v=56c844f7';
import { api } from '../core/client.js?v=56c844f7';
import { sellyUrl } from './_placeholder.js?v=56c844f7';

const num = v => String(v).replace('.', ',');
/** Zmiana ceny słowami: „−10%”, „+5 zł”; nieznany rodzaj = sama liczba. */
export function changeText(r) {
  if (r.value == null) return '—';
  const sign = r.value < 0 ? '−' : r.value > 0 ? '+' : '';
  return sign + num(Math.abs(r.value)) + (r.kind === 'percent' ? '%' : r.kind === 'amount' ? ' zł' : '');
}
export function stateText(r, now) {
  if (r.enabled === false) return 'wyłączona';
  if (r.toMs != null && r.toMs <= now) return 'zakończona';
  if (r.fromMs != null && r.fromMs > now) return 'zaplanowana';
  return 'trwa';
}

let root = null, seq = 0;
const link = () => sellyLink('Automatyzacje w Selly ↗', sellyUrl('', '?a=promotionalPrices'), 'Otwiera „Automatyzacje zmian cen” w panelu Selly (nowa karta)');
const bar = sub => el('div', { class: 'page-toolbar' }, el('div', { class: 'pt-title' }, el('h2', null, 'Automatyzacje zmian cen'), sub ? el('span', { class: 'muted small' }, sub) : null), link());
const HEAD = [['Nazwa', 'Nazwa automatyzacji w Selly'], ['Źródło', '„panel OSA” = założył ją panel (nazwa zaczyna się od „OSA”), „własna” = utworzona w Selly'], ['Od', 'Początek działania'], ['Do', 'Koniec działania — potem wraca poprzednia cena'],
  ['Zmiana', 'O ile automatyzacja zmienia cenę sklepową'], ['Produkty', 'Liczba wskazanych produktów; „wg warunków” = wybór po kategorii, producencie itp.'], ['Stan', 'Trwa, zaplanowana, zakończona albo wyłączona']];

async function show() {
  const my = ++seq;
  root.replaceChildren(bar(''), loadingBox('Pobieram automatyzacje z Selly…'));
  let d;
  try { d = await api('price:schedList', {}); } catch (e) {
    if (my !== seq || !root) return;
    root.replaceChildren(bar(''), el('div', { class: 'card' }, el('div', { class: 'empty error', role: 'alert' },
      e.code === 403 ? 'Lista wymaga uprawnienia do produktów i dostępu do „Automatyzacji zmian cen” w Selly.' : (e.message || 'Nie udało się pobrać listy.'), ' ',
      el('button', { type: 'button', class: 'secondary', id: 'caRetry', onclick: show }, 'Spróbuj ponownie'))));
    return;
  }
  if (my !== seq || !root) return;
  const now = Date.now();
  const slots = 'zajęte miejsca: ' + d.used + (d.limit ? ' z ' + d.limit : '') + (d.total > d.items.length ? ' · pokazano ' + d.items.length + ' z ' + d.total : '');
  root.replaceChildren(bar(slots), d.items.length ? el('div', { class: 'card' }, el('div', { class: 'table-wrap' }, el('table', { class: 'lv-table lv-cards', id: 'caTable' },
    el('thead', null, el('tr', null, HEAD.map(([t, tip]) => el('th', { title: tip }, t)))),
    el('tbody', null, d.items.map(r => el('tr', null,
      [r.name, r.ours ? 'panel OSA' : 'własna', r.from || '—', r.to || 'bez końca', changeText(r), r.products == null ? 'wg warunków' : String(r.products), stateText(r, now)]
        .map((v, i) => el('td', { 'data-label': i ? HEAD[i][0] : null }, v))))))))
    : el('div', { class: 'card' }, el('p', { class: 'empty', id: 'caEmpty' }, 'W Selly nie ma żadnych automatyzacji zmian cen.')));
}

export const cenyHarmonogram = {
  id: 'ceny-auto', title: 'Automatyzacje zmian cen', routes: [],
  mount(host) { root = host; show(); },
  unmount() { root = null; seq++; },
};
