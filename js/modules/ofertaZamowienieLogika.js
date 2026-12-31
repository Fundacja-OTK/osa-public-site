// Oferta → pozycje nowego zamówienia, bez DOM (testy: tests/unit/ofertaZamowienie.test.js). Dane: karta oferty z native:read (pola ilosc<n>, discountProcentage<n>,
// cena<n>, stawka_vat_id<n>, wartosc<n>). Nie zgadujemy: cena trafia do formularza tylko wtedy, gdy daje wartość pozycji pokazaną przez Selly.
import { num, r2, discounted } from './zamowienieNoweLogika.js?v=9e08d673';

const str = v => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();
const near = (a, b) => Math.abs(a - b) < 0.006;
export const nameKey = v => str(v).toLowerCase();

/** Cena i rabat pozycji: { price, disc } potwierdzone wartością z oferty albo { why } (powód, cena do wpisania ręcznie). */
export function linePrice({ qty, price, disc, value, about = '' }) {
  const q = num(qty), c = num(price), d = str(disc) === '' ? 0 : num(disc), v = num(str(value).replace(/\s*zł$/i, ''));
  if (!(c >= 0)) return { why: 'oferta nie podaje ceny' };
  if (/^\s*netto/i.test(about)) return { why: 'Selly podaje tę cenę netto' };
  if (!(d >= 0 && d <= 100)) return { why: 'nieczytelny rabat' };
  if (!(q > 0) || !(v >= 0)) return { why: 'nie da się sprawdzić wartości pozycji' };
  if (c === 0 && v === 0) return { price: 0, disc: 0 };
  const whole = near(r2(c * q), v), cut = near(r2(c * (1 - d / 100) * q), v) || near(r2(discounted(c, d) * q), v);
  if (!d) return whole ? { price: c, disc: 0 } : { why: 'cena × ilość nie daje wartości z oferty' };
  if (cut && !whole) return { price: c, disc: d };        // cena przed rabatem
  if (whole && !cut) return { price: c, disc: 0 };        // cena już po rabacie
  return { why: 'nie wiadomo, czy cena zawiera rabat' };
}

/** Pozycje oferty w kolejności Selly: [{ n, name, productId, qty, raw, price, disc, why, value, vat }]. */
export function offerLines(d) {
  const by = new Map(((d && d.fields) || []).map(f => [f.name, f])), val = n => str((by.get(n) || {}).value), refs = (d && d.rowRefs) || {};
  return [...by.keys()].map(k => (/^ilosc(\d{1,9})$/.exec(k) || [])[1]).filter(Boolean).map(n => {
    const qf = by.get('ilosc' + n), vf = by.get('stawka_vat_id' + n), qty = val('ilosc' + n), q = num(qty), label = str(qf.label);
    const p = linePrice({ qty, price: val('cena' + n), disc: val('discountProcentage' + n), value: val('wartosc' + n), about: str((vf || {}).label) });
    const vat = vf && (vf.options || []).find(o => o.selected);
    return { n, name: label === 'ilosc' + n ? '' : label, productId: /^\d{1,12}$/.test(refs[n] || '') ? refs[n] : '', qty: Number.isInteger(q) ? String(q) : qty, raw: val('cena' + n),
      price: p.why ? null : p.price, disc: p.why ? 0 : p.disc, why: p.why || '', value: num(val('wartosc' + n).replace(/\s*zł$/i, '')), vat: vat ? str(vat.text) : '' };
  });
}

/** Produkt panelu dla pozycji: po numerze z linku Selly, inaczej jedyny o identycznej nazwie; inaczej null. */
export function matchProduct(line, rows) {
  if (line.productId) return rows.find(p => String(p.id) === line.productId) || null;
  const same = line.name ? rows.filter(p => nameKey(p.name) === nameKey(line.name)) : [];
  return same.length === 1 ? same[0] : null;
}

/** Stawka VAT oferty („23 %”) → numer stawki ze słownika zamówień; brak albo kilka pasujących → ''. */
export function vatId(text, list) {
  const pct = /^(\d{1,2}(?:[.,]\d+)?)\s*%$/.exec(str(text)); if (!pct) return '';
  const hit = (list || []).filter(v => { const m = /^(\d{1,2}(?:[.,]\d+)?)\s*%$/.exec(str(v.name)); return !!m && num(m[1]) === num(pct[1]); });
  return hit.length === 1 ? String(hit[0].id) : '';
}

/** Słowa nazwy bez znaków składni wyszukiwarki (cudzysłowy, minus, | itd.). */
export const searchWords = name => str(name).replace(/[^\p{L}\p{N}.,/ ]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
