



export const NO_VARIANT = '— bez wariantu —';
const NO_VALUE = '— brak —';

 
export function parseFeatures(text) {
  const s = String(text == null ? '' : text).trim();
  if (!s) return null;
  const out = [];
  for (const raw of s.split(/[;,|\n]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const i = part.indexOf(':'), name = i > 0 ? part.slice(0, i).trim() : '', value = i > 0 ? part.slice(i + 1).trim() : '';
    if (name && value && name.length <= 40) out.push({ name, value });
    else if (out.length && i < 0) out[out.length - 1].value += ', ' + part;
    else return null;
  }
  return out.length ? out : null;
}

 
export function variantDims(rows) {
  const seen = [];
  for (const r of rows || []) for (const f of parseFeatures(r.variant) || []) if (!seen.includes(f.name)) seen.push(f.name);
  return seen;
}





export function groupVariants(rows, dim) {
  const m = new Map();
  for (const r of rows || []) {
    let label;
    if (!dim) label = String(r.variant || '').trim() || NO_VARIANT;
    else { const f = (parseFeatures(r.variant) || []).find(x => x.name === dim); label = f ? f.value : NO_VALUE; }
    const e = m.get(label) || { label, qty: 0, value: 0, orders: 0 };
    e.qty += Number(r.qty) || 0; e.value += Number(r.value) || 0; e.orders += Number(r.orders) || 0;
    m.set(label, e);
  }
  const r2 = v => Math.round(v * 100) / 100;
  return [...m.values()].map(e => ({ ...e, qty: r2(e.qty), value: r2(e.value) })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'pl'));
}

 
export function variantsMatch(sum, product) {
  if (!product) return true;
  const near = (a, b, t) => Math.abs((Number(a) || 0) - (Number(b) || 0)) <= t;
  return near(sum.qty, product.qty, 0.011) && near(sum.value, product.value, 0.011) && near(sum.orders, product.orders, 0);
}

 
export function seasonStartOf(from, ss) {
  const m = String(Number(ss) || 9).padStart(2, '0'), y = Number(from.slice(0, 4)), a = y + '-' + m + '-01';
  return a <= from ? a : (y - 1) + '-' + m + '-01';
}
//osa:hbe92c9903f76
