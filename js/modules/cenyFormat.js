
import { PRICE as P, PRICE_SELLY as PS } from '../lib/priceCore.js?v=h10dc10ad1137';
import { T, BREAKDOWN } from './cenyTeksty.js?v=h89ddbd718c59';
import { el } from '../core/ui.js?v=hcbe944f0c1e4';

export const R = P.R;
export const NB = ' ';
export const zl = gr => P.formatMoney(BigInt(gr), 'pl') + NB + 'zł';
export const num = gr => P.formatMoney(BigInt(gr), 'pl');
export const zlRat = r => P.formatMoneyRat(r, 'pl') + NB + 'zł';
export const pct = r => P.formatPercent(r, 'pl') + NB + '%';
export const bpPct = bp => pct(R.fromBp(bp));
 
export const amountOff = gr => (gr === 0n ? num(0n) : (gr > 0n ? '−' : '+') + num(gr > 0n ? gr : -gr));
export const moneyOff = gr => amountOff(gr) + NB + 'zł';
export const pctOff = f => (f.n === 0n ? pct(f) : (f.n > 0n ? '−' : '+') + pct(f.n > 0n ? f : R.rat(-f.n, f.d)));
 
export const scrubMoney = (next, from) => zl(next) + ' (' + amountOff(from - next) + ')';
 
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
 
export function stepHeader(step, title, subtitle, right, id) {
  return el('div', { class: 'cw-step', id: id || null },
    el('span', { class: 'cw-dot', 'aria-hidden': 'true' }, String(step)),
    el('div', { class: 'cw-step-t' }, el('h3', null, title), subtitle ? el('p', null, subtitle) : null),
    right ? el('div', { class: 'cw-step-r' }, right) : null);
}
export const badge = (text, tone, title, id) => el('span', { class: 'cw-badge' + (tone ? ' cw-b-' + tone : ''), title: title || null, id: id || null }, text);








export const MARKS = [
  ['ok', '✓ w Selly', 'W Selly jest już dokładnie ta cena — nic nie trzeba robić.'],
  ['plan', '✓ ustawi panel 01.12', 'Cena innego okresu: panel sam wpisze ją do Selly w dniu startu tego okresu (data w znaczku), z planu zatwierdzonego przy „Zapisz ceny w Selly”. Nic nie trzeba robić.'],
  ['selly', 'Selly zmieni 01.12', 'Cena innego okresu: w tym dniu zmieni ją samo Selly („Automatyzacje zmian cen”). Wynik może różnić się od kalkulacji o 1–3 grosze. Nic nie trzeba robić.'],
  ['diff', 'różni się: 30,00 zł', 'W Selly (albo w zapisanym planie okresu) jest inna cena niż w kalkulacji — pokazana kwota to ta z Selly / planu. „Zapisz ceny w Selly” ją poprawi.'],
  ['none', 'brak w Selly', 'W Selly nie ma tej ceny albo nic nie ustawi jej w tym okresie (powód po najechaniu). Zwykle wystarczy „Zapisz ceny w Selly”.'],
  ['wait', 'nie sprawdzono', 'Panel jeszcze sprawdza Selly albo nie udało się tego odczytać — powód po najechaniu na znaczek. Odśwież widok, żeby spróbować ponownie.'],
];
const MARK_CLS = { ok: 'cw-same', plan: 'cw-same', selly: 'cw-same', diff: 'cw-diff', none: 'cw-unk', wait: 'cw-unk' };
 
export function sellyMark(sy, fieldLabel) {
  const kind = sy.kind || (sy.same ? 'ok' : sy.cur ? 'diff' : 'none');
  const when = sy.when ? ' ' + sy.when : '';
  const text = kind === 'ok' ? '✓ w Selly' : kind === 'plan' ? '✓ ustawi panel' + when : kind === 'selly' ? 'Selly zmieni' + (when || ' samo')
    : kind === 'diff' ? 'różni się: ' + (sy.text || (sy.cur ? zl(sy.cur) : 'brak ceny')) : kind === 'none' ? sy.text || 'brak w Selly' : sy.text || 'nie sprawdzono';
  const L = fieldLabel || 'cena';
  const tip = sy.tip || (kind === 'ok' ? 'W Selly jest już ta cena (' + L + ').'
    : L + ' w Selly teraz: ' + (sy.cur ? zl(sy.cur) : 'brak') + ' — po zapisie: ' + zl(sy.target) + (sy.cur ? ' (' + delta(sy.target - sy.cur) + ')' : '') + (sy.basis ? ', ' + sy.basis : '') + '. „Zapisz ceny w Selly” to ustawi.');
  return { kind, text, tip };
}
 
export function markNode(sy, fieldLabel) {
  const m = sellyMark(sy, fieldLabel);
  return el('span', { class: 'cw-now cw-k-' + m.kind + ' ' + MARK_CLS[m.kind] + ' tip', 'data-kind': m.kind, title: m.tip }, m.text);
}
 
export function marksLegend() {
  return el('dl', { class: 'cw-marks', id: 'cwMarks' }, MARKS.map(([kind, ex, tip]) => [
    el('dt', null, el('span', { class: 'cw-now cw-k-' + kind + ' ' + MARK_CLS[kind], 'data-kind': kind, title: tip }, ex)), el('dd', null, tip)]));
}

export const STATUS_TIP = {
  anchor: 'Najgłębszy rabat (kotwica): ta kombinacja ma dokładnie cenę minimalną i wyznacza cały cennik',
  sale: 'Cena wyprzedażowa — liczona od minimum wyprzedaży, nie od ceny minimalnej',
  override: 'Cena zmieniona ręcznie (edytowana)',
  error: 'Cena poniżej minimum — zysk mniejszy niż minimalny',
  ok: 'Cena wyliczona, powyżej minimum',
};
//osa:he10228fe793c
