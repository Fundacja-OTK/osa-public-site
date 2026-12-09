// Kalkulator cen: formatowanie kwot, procentów i tekstów (odpowiednik src/ui/format.ts oryginału). Bez DOM poza tipSpan / stepHeader.
import { PRICE as P, PRICE_SELLY as PS } from '../lib/priceCore.js?v=b232eb3';
import { T, BREAKDOWN } from './cenyTeksty.js?v=b232eb3';
import { el } from '../core/ui.js?v=b232eb3';

export const R = P.R;
export const NB = ' ';
export const zl = gr => P.formatMoney(BigInt(gr), 'pl') + NB + 'zł';
export const num = gr => P.formatMoney(BigInt(gr), 'pl');
export const zlRat = r => P.formatMoneyRat(r, 'pl') + NB + 'zł';
export const pct = r => P.formatPercent(r, 'pl') + NB + '%';
export const bpPct = bp => pct(R.fromBp(bp));
/** Rabat jako zmiana ceny ze znakiem: 237 gr taniej → „−2,37”, drożej → „+2,37”. */
export const amountOff = gr => (gr === 0n ? num(0n) : (gr > 0n ? '−' : '+') + num(gr > 0n ? gr : -gr));
export const moneyOff = gr => amountOff(gr) + NB + 'zł';
export const pctOff = f => (f.n === 0n ? pct(f) : (f.n > 0n ? '−' : '+') + pct(f.n > 0n ? f : R.rat(-f.n, f.d)));
/** „22,77 zł (+0,20)” — wartość ustawiana przeciąganiem i zmiana od początku. */
export const scrubMoney = (next, from) => zl(next) + ' (' + amountOff(from - next) + ')';
/** Różnica groszy (liczby) ze znakiem: „+0,05 zł”, „−2,24 zł”. */
export const delta = d => (d === 0 ? 'bez zmian' : (d > 0 ? '+' : '−') + zl(Math.abs(d)));

export function moneyPrecise(r) {
  const scaled = R.roundHalf(R.mul(r, R.rat(100)));
  return (R.eq(R.rat(scaled, 100), r) ? '' : '≈') + P.formatScaled(scaled, 4, { decimalSep: ',', groupSep: NB }) + NB + 'zł';
}
export function multText(m) {
  const scaled = R.roundHalf(R.mul(m, R.rat(10n ** 8n)));
  return (R.eq(R.rat(scaled, 10n ** 8n), m) ? '' : '≈') + '×' + P.formatScaled(scaled, 8, { decimalSep: ',', trim: true });
}
export function paramText(p) {
  if (typeof p === 'string' || typeof p === 'number') return String(p);
  if ('money' in p) return zl(p.money);
  if ('moneyRat' in p) return zlRat(p.moneyRat);
  if ('moneyPrecise' in p) return moneyPrecise(p.moneyPrecise);
  if ('pct' in p) return pct(p.pct);
  if ('mult' in p) return multText(p.mult);
  if ('text' in p) return p.text.pl;
  return p.key === 'months.sale' ? T.months.sale : String(p.key || '');
}
const fill = (text, params) => String(text).replace(/\{\{(\w+)\}\}/g, (_, k) => (params && params[k] !== undefined ? (typeof params[k] === 'object' ? paramText(params[k]) : String(params[k])) : ''));
/** Tekst z cenyTeksty.T po ścieżce („edit.clampedMin”) z parametrami {{nazwa}}. */
export function t(path, params) {
  let o = T;
  for (const k of path.split('.')) o = o && o[k];
  return typeof o === 'string' ? fill(o, params) : path;
}
export const stepLabel = s => fill(BREAKDOWN[s.key] || s.key, s.params);
export const parseError = r => t('parse.' + r.error);

export const monthLabel = (cfg, id) => (id === P.SALE ? T.months.sale : PS.monthLabel(cfg, id));
export const customerLabel = (cfg, id) => (cfg.customers.find(c => c.id === id) || { label: { pl: id } }).label.pl;
export const qtyLabel = (qty, implicit) => (implicit || qty === 1n ? T.matrix.single : t('matrix.units', { qty: String(qty) }));

export const tipSpan = (text, title) => el('span', { class: 'tip', title }, text);
/** Nagłówek kroku z numerem (StepHeader oryginału): 1 Produkt → 2 Wynik → 3 Cennik → … */
export function stepHeader(step, title, subtitle, right, id) {
  return el('div', { class: 'cw-step', id: id || null },
    el('span', { class: 'cw-dot', 'aria-hidden': 'true' }, String(step)),
    el('div', { class: 'cw-step-t' }, el('h3', null, title), subtitle ? el('p', null, subtitle) : null),
    right ? el('div', { class: 'cw-step-r' }, right) : null);
}
export const badge = (text, tone, title, id) => el('span', { class: 'cw-badge' + (tone ? ' cw-b-' + tone : ''), title: title || null, id: id || null }, text);
export const STATUS_TIP = {
  anchor: 'Najgłębszy rabat (kotwica): ta kombinacja ma dokładnie cenę minimalną i wyznacza cały cennik',
  sale: 'Cena wyprzedażowa — liczona od minimum wyprzedaży, nie od ceny minimalnej',
  override: 'Cena zmieniona ręcznie (edytowana)',
  error: 'Cena poniżej minimum — zysk mniejszy niż minimalny',
  ok: 'Cena wyliczona, powyżej minimum',
};
