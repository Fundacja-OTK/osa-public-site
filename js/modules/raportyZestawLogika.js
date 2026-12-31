
import { isoWeekOf, weekLabel } from './raportyDaty.js?v=h241b59e38eb3';

export const MAX_SET = 12;
const MONTHS = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];

 
export function parseSet(s) {
  const seen = new Set(), out = [];
  for (const t of String(s || '').split(',')) {
    const m = /^([pcr])([\w.-]{1,40})$/.exec(t.trim());
    if (m && !seen.has(t.trim())) { seen.add(t.trim()); out.push({ k: m[1], id: m[2], key: t.trim() }); }
  }
  return out.slice(0, MAX_SET);
}
export const setKeys = items => items.map(x => x.key).join(',');

 
export function axisLabels(group, axis) {
  if (group === 'month') return { short: k => MONTHS[Number(axis[k].slice(5, 7)) - 1], full: k => MONTHS[Number(axis[k].slice(5, 7)) - 1] + ' ' + axis[k].slice(0, 4) };
  if (group === 'week') return { short: k => 't' + isoWeekOf(axis[k]).w, full: k => { const w = isoWeekOf(axis[k]); return weekLabel(w.y, w.w); } };
  return { short: k => axis[k].slice(8, 10) + '.' + axis[k].slice(5, 7), full: k => axis[k].slice(8, 10) + '.' + axis[k].slice(5, 7) + '.' + axis[k].slice(0, 4) };
}




 
export const BUCKET_IDX = { qty: 0, value: 1, orders: 2 };
 
export const roleOf = (i, n) => (i === n - 1 ? 'bieżący' : i === n - 2 ? 'porównanie' : 'wcześniejszy');
 
export function periodStyle(i, n) {
  if (i === n - 1) return { color: 'var(--accent)', w: 3, dash: '' };
  if (i === n - 2) return { color: 'var(--tone-2)', w: 2.5, dash: '7 4' };
  return { color: 'var(--tone-' + (3 + (n - 3 - i) % 4) + ')', w: 1.6, dash: '' };
}
 
export const changePct = (cur, prev) => (prev ? (cur - prev) / prev * 100 : null);
 
export function pickPeriod(zp, n) {
  if (!n) return -1;
  if (zp === '' || zp == null || !/^\d+$/.test(String(zp))) return n - 1;
  const i = Number(zp);
  return i >= 0 && i < n ? i : n - 1;
}
 
export const seriesVal = (s, m) => (s && s[m]) || 0;






export function zestawMatrix(d, m) {
  const P = d.periods || [], n = P.length, last = n - 1, prev = n - 2;
  const rows = (d.items || []).map((item, j) => {
    const vs = P.map(p => seriesVal(p.series[j], m)), cur = n ? vs[last] : 0, before = n > 1 ? vs[prev] : null;
    return { item, j, vs, sum: vs.reduce((a, b) => a + b, 0), cur, before, chg: n > 1 ? changePct(cur, before) : null, share: 0 };
  });

  const totals = P.map((p, i) => (m === 'orders' && p.orders != null ? p.orders : rows.reduce((a, r) => a + r.vs[i], 0))), curTotal = n ? totals[last] : 0;
  for (const r of rows) r.share = curTotal ? r.cur / curTotal : 0;
  return { rows, totals, sumAll: totals.reduce((a, b) => a + b, 0), cur: curTotal, before: n > 1 ? totals[prev] : null, chg: n > 1 ? changePct(curTotal, totals[prev]) : null };
}
 
export const anySales = d => (d.periods || []).some(p => p.series.some(s => s && s.orders > 0));

 
export function bucketValues(s, m, last, nb) {
  const i = BUCKET_IDX[m], out = [];
  for (let k = 0; k < nb; k++) out.push(k > last || !s.buckets[k] ? null : s.buckets[k][i]);
  return out;
}
 
export function sumBucketValues(p, m, nb) {
  if (m === 'orders' && p.orderBuckets) return Array.from({ length: nb }, (_, k) => (k > p.last ? null : p.orderBuckets[k] || 0));
  const i = BUCKET_IDX[m], out = [];
  for (let k = 0; k < nb; k++) out.push(k > p.last ? null : p.series.reduce((a, s) => a + ((s.buckets[k] && s.buckets[k][i]) || 0), 0));
  return out;
}
 
export const bucketCount = (periods) => Math.max(0, ...periods.map(p => Math.max(0, ...p.series.map(s => s.buckets.length))));
 
export function sortValue(r, col) {
  if (col === 'name') return r.item.name.toLowerCase();
  if (col === 'sum') return r.sum;
  if (col === 'chg') return r.chg;
  if (col === 'share') return r.share;
  return /^p\d+$/.test(col) ? r.vs[Number(col.slice(1))] : null;
}
//osa:hf0dc5d1d4a4a
