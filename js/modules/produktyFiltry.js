// Filtry listy produktów oparte na polach z kopii Selly (cena, wyróżnienia, dostępność, porównywarki, stan w magazynie).
// Filtruje serwer (worker/modules/catalog.js → sellyFieldsWhere); tu tylko definicje kontrolek i nazwy parametrów.
import { el } from '../core/ui.js?v=8393ab54';

const WYR = [['nowosc', 'Nowość'], ['hit', 'Hit dnia'], ['glowna', 'Promocja na głównej'], ['wyprzedaz', 'Wyprzedaż'], ['cena', 'Promocyjna cena'], ['kategoria', 'Promocja w kategorii']];
const num = v => { const s = String(v == null ? '' : v).trim().replace(',', '.'); return s !== '' && isFinite(Number(s)) ? Number(s) : null; };

/** Gotowe widoki listy („Widoki ▾” w produkty.js). */
export const WIDOKI_PRESETS = [
  ['Mało na stanie (1–5 szt.)', 'sod=1&sdo=5', 'Produkty, których stan wynosi od 1 do 5 sztuk — zaraz się skończą'],
  ['Brak na stanie', 'seg=zero', 'Produkty ze stanem zero (lub ujemnym)'],
  ['Po kodzie producenta', 'sort=code', 'Wszystkie produkty w kolejności kodów producenta (puste kody na końcu)'],
  ['Po producencie', 'sort=producer', 'Produkty pogrupowane wg producenta (numer producenta; filtr „Producent” w panelu filtrów wybiera jednego)'],
];

/** Listy wyboru z products:facets: klucz filtra → [pole odpowiedzi, nazwa zastępcza]. */
export const SELLY_FACETS = { dost: ['availabilities', 'Dostępność'], sw: ['stockWarehouses', 'Magazyn'] };

/** facetsOf(key) — ta sama funkcja, której używają pozostałe listy wyboru. */
export function sellyFilters(facetsOf) {
  const txt = (key, id, label, tip, placeholder) => ({ key, id, label, tip, placeholder, section: 'Sprzedaż', type: 'text' });
  return [
    txt('cod', 'prodCod', 'Cena od (zł)', 'Tylko produkty z ceną brutto co najmniej taką', 'np. 10'),
    txt('cdo', 'prodCdo', 'Cena do (zł)', 'Tylko produkty z ceną brutto najwyżej taką', 'np. 50'),
    { key: 'wyr', id: 'prodWyr', label: 'Wyróżnienie', section: 'Sprzedaż', all: 'Dowolnie', options: WYR, tip: 'Produkty oznaczone w sklepie jako nowość, hit dnia, promocja itd. (pola z karty produktu)' },
    { key: 'dost', id: 'prodDost', label: 'Dostępność', section: 'Sprzedaż', type: 'select', all: 'Dowolna', options: () => facetsOf('dost'), tip: 'Komunikat o dostępności ustawiony przy produkcie' },
    { key: 'por', id: 'prodPor', label: 'Porównywarki cen', section: 'Sprzedaż', fold: true, all: 'Dowolnie', options: [['on', 'eksportowane'], ['off', 'nieeksportowane']],
      tip: 'Czy produkt jest włączony do eksportu do porównywarek (np. Ceneo). Jeśli obie opcje dają pustą listę, sklep nie przekazuje tej informacji w kopii produktów.' },
    { key: 'sw', id: 'prodSw', label: 'Na stanie w magazynie', section: 'Magazyn', type: 'select', all: 'Dowolny', options: () => facetsOf('sw'),
      tip: 'Produkty, które mają w wybranym magazynie więcej niż 0 sztuk. Filtr „Magazyn” wybiera po magazynie domyślnym. Stany magazynów odświeżają się w tle, więc mogą być nieco nieaktualne.' },
  ];
}

/** Stan filtrów listy → parametry products:list. */
export function sellyParams(f, p) {
  for (const [k, name] of [['cod', 'priceFrom'], ['cdo', 'priceTo']]) { const n = num(f[k]); if (n !== null) p[name] = n; }
  if (f.wyr) p.promo = f.wyr;
  if (f.dost) p.availabilityId = f.dost;
  if (f.por) p.compare = f.por === 'on';
  if (f.sw) p.stockWhId = f.sw;
}

// Parametry, których awaryjny odczyt na żywo z Selly (shared/failover.js) nie stosuje — trzeba o tym powiedzieć
const NOT_LIVE = ['priceFrom', 'priceTo', 'promo', 'availabilityId', 'compare', 'stockWhId', 'weightFrom', 'weightTo', 'qtyFrom', 'qtyTo', 'missing', 'issue', 'compl'];
export function liveFilterNotice(d, params) {
  if (!d || !d.degraded || !NOT_LIVE.some(k => params[k] !== undefined && params[k] !== '')) return null;
  return el('div', { class: 'notice warn', id: 'prodLiveFilters', role: 'status' }, 'Tryb zapasowy: część wybranych filtrów (cena, wyróżnienia, dostępność, waga, stan, braki) nie działa — lista może zawierać więcej produktów, niż powinna.');
}
