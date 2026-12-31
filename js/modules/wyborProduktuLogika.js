


import { num, r2, discounted } from './zamowienieNoweLogika.js?v=h83581641635c';

const price = v => { const n = num(v); return isFinite(n) && n > 0 ? r2(n) : null; };
const text = v => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : Array.isArray(v) ? v.map(text).filter(Boolean).join(', ') : '');
const isOn = v => v === true || v === 1 || v === '1' || v === 'true';

 
export function levelOf(v) {
  const s = v == null ? '' : String(v).trim();
  return /^[0-3]$/.test(s) ? Number(s) : null;
}
 
export function clientTerms(c, prices = null) {
  const d = num(c && c.discount);
  return { level: levelOf(c && c.price_level), discount: d > 0 && d <= 100 ? d : 0, individual: prices ? new Map(prices.map(x => [String(x.productId), price(x.price)])) : null };
}

 
export function productTerms(p) {
  const n = num(p && p.price);
  return { price: isFinite(n) && n >= 0 ? r2(n) : null, levels: [1, 2, 3].map(i => price(p && p['discount_price_level_' + i])), groupId: Number(p && p.discount_group_id) || 0 };
}

 
export function variantList(rows) {
  const pos = v => { const n = num(v.position); return isFinite(n) ? n : Infinity; };
  const idOf = v => String(v.variant_id != null ? v.variant_id : v.id != null ? v.id : '');
  return (Array.isArray(rows) ? rows : []).filter(v => v && Number(idOf(v)) > 0).sort((a, b) => (pos(a) === pos(b) ? Number(idOf(a)) - Number(idOf(b)) : pos(a) - pos(b))).map(v => {
    const feats = (Array.isArray(v.features) ? v.features : []).map(f => { const val = text(f && f.value), nm = text(f && f.name); return val ? (nm ? nm + ': ' : '') + val : ''; }).filter(Boolean).join(', ');
    const q = num(v.quantity), code = text(v.code);
    return { id: idOf(v), name: feats || text(v.name) || text(v.variant_name) || (code ? 'Kod ' + code : 'Wariant ' + idOf(v)), code,
      price: price(v.price), levels: [1, 2, 3].map(i => price(v['price_discount_group_' + i])), stock: isFinite(q) ? q : null, isDefault: isOn(v.default) };
  });
}

 
export const ownPrice = (variant, product) => !!(variant && variant.price != null && variant.price !== product.price);

 
export function tierOffer(tiers, level, base, qty) {
  if (base == null || !(qty > 0)) return null;
  const col = level > 0 ? 'discount_price_level_' + level : 'price';
  let best = null;
  for (const t of tiers || []) {
    const min = Number(t.min), c = t.cells && t.cells[col], v = num(c && c.val);
    if (!(min >= 1) || min > qty || !(v > 0) || (best && best.min >= min)) continue;
    const p = c.typ === 'kwota' ? r2(base - v) : c.typ === 'procent' && v < 100 ? discounted(base, v) : null;
    if (p > 0) best = { min, price: p };
  }
  return best;
}






export function suggest({ product, variant = null, client = null, tiers = null, qty = 1, productId = '' }) {
  const own = ownPrice(variant, product);
  const retail = variant && variant.price != null ? variant.price : product.price;
  const level = client ? client.level : 0;
  const indiv = (client && client.individual && client.individual.get(String(productId))) || null;
  const out = (kind, p, disc = 0, extra = {}) => ({ price: p, disc, net: p == null ? null : discounted(p, disc), kind, level, warn: '', offer: null, ...extra });
  if (indiv != null && !own) return out('individual', indiv);
  const offerI = indiv != null ? { kind: 'individual', price: indiv } : null;
  if (client && client.discount > 0) return out('discount', retail, client.discount, { offer: offerI });
  const lp = level > 0 ? (variant && variant.levels[level - 1]) || (own ? null : product.levels[level - 1]) : null;
  const base = lp != null ? lp : retail, t = tierOffer(tiers, level, base, qty);
  return out(lp != null ? 'level' : 'retail', base, 0, { warn: client && level == null ? 'noLevel' : level > 0 && lp == null ? 'noLevelPrice' : '', offer: offerI || (t ? { kind: 'qty', ...t } : null) });
}

 
export function priceState(cur, s, start = null) {
  const p = num(cur.price), d = num(cur.disc) || 0;
  if (!isFinite(p)) return s.price == null ? 'match' : 'other';
  const net = discounted(p, d);
  if (s.net != null && net === s.net && r2(d) === r2(s.disc)) return 'match';
  if (s.offer && net === s.offer.price) return 'offer';
  return start && num(start.price) === p && (num(start.disc) || 0) === d ? 'start' : 'other';
}
//osa:he1c955ca20d5
