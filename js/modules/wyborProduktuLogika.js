// Wybór wariantu i cena właściwa dla klienta — logika bez DOM (testy: tests/unit/productPick.test.js). Używa jej wyborProduktu.js
// (Nowe zamówienie, „Dodaj produkt” na karcie zamówienia). Ceny są brutto. Kolejność: cena indywidualna klienta → rabat % klienta (od ceny
// detalicznej) → cena poziomu 1–3 → cena detaliczna. Rabat za ilość (grupa rabatowa) tylko jako propozycja: progi pochodzą z kopii panelu.
import { num, r2, discounted } from './zamowienieNoweLogika.js?v=3d33f7ae';

const price = v => { const n = num(v); return isFinite(n) && n > 0 ? r2(n) : null; };
const text = v => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : Array.isArray(v) ? v.map(text).filter(Boolean).join(', ') : '');
const isOn = v => v === true || v === 1 || v === '1' || v === 'true';

/** Poziom cen z karty klienta: 0–3 albo null (brak danych lub nieznana wartość). */
export function levelOf(v) {
  const s = v == null ? '' : String(v).trim();
  return /^[0-3]$/.test(s) ? Number(s) : null;
}
/** Dane klienta potrzebne do ceny (clients:get → client). prices: wiersze clients:prices, null = jeszcze nie sprawdzono. */
export function clientTerms(c, prices = null) {
  const d = num(c && c.discount);
  return { level: levelOf(c && c.price_level), discount: d > 0 && d <= 100 ? d : 0, individual: prices ? new Map(prices.map(x => [String(x.productId), price(x.price)])) : null };
}

/** Produkt (rekord Selly) → { price, levels: [p1, p2, p3], groupId }; puste i zerowe poziomy = null (brak osobnej ceny). */
export function productTerms(p) {
  const n = num(p && p.price);
  return { price: isFinite(n) && n >= 0 ? r2(n) : null, levels: [1, 2, 3].map(i => price(p && p['discount_price_level_' + i])), groupId: Number(p && p.discount_group_id) || 0 };
}

/** Warianty Selly → lista w kolejności sklepu: [{ id, name, code, price, levels, stock, isDefault }] (stock null = nieznany). */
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

/** Wariant z własną ceną, inną niż cena produktu — trzeba świadomie wybrać, która obowiązuje (znaczenie ceny wariantu w Selly: docs/verification.md). */
export const ownPrice = (variant, product) => !!(variant && variant.price != null && variant.price !== product.price);

/** Najwyższy osiągnięty próg grupy „wg ilości” z rabatem w kolumnie poziomu → { min, price } albo null. */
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

/**
 * Cena właściwa dla klienta. product: productTerms(); variant: element variantList() | null; client: clientTerms() | null (bez konta);
 * tiers: progi grupy rabatowej | null; qty: liczba sztuk.
 * → { price, disc, net, kind: 'retail'|'level'|'discount'|'individual', level, warn: ''|'noLevel'|'noLevelPrice', offer: null|{ kind: 'qty'|'individual', price, min? } }
 */
export function suggest({ product, variant = null, client = null, tiers = null, qty = 1, productId = '' }) {
  const own = ownPrice(variant, product);   // wariant z własną ceną: ceny poziomów i indywidualna produktu go nie dotyczą na pewno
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

/** Co jest teraz w polach ceny: 'match' (cena właściwa dla klienta), 'offer' (rabat za ilość / cena indywidualna), 'start' (cena z katalogu, bez zmian), 'other'. */
export function priceState(cur, s, start = null) {
  const p = num(cur.price), d = num(cur.disc) || 0;
  if (!isFinite(p)) return s.price == null ? 'match' : 'other';
  const net = discounted(p, d);
  if (s.net != null && net === s.net && r2(d) === r2(s.disc)) return 'match';
  if (s.offer && net === s.offer.price) return 'offer';
  return start && num(start.price) === p && (num(start.disc) || 0) === d ? 'start' : 'other';
}
