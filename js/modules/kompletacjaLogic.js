





export function payInfo(o) {
  const name = String(o.payment_name == null ? '' : o.payment_name).trim(), cod = /pobran|przy odbiorze/i.test(name);
  const n = v => Number(v) || 0;
  const items = (o.products || []).reduce((a, p) => a + (p.price_total !== '' && p.price_total != null && isFinite(Number(p.price_total)) ? Number(p.price_total) : n(p.price_with_tax) * n(p.quantity)), 0);
  const amount = Math.round((items + n(o.delivery_price) + n(o.payment_price) - n(o.discount_price) - n(o.paid_price)) * 100) / 100;
  return { name, cod, amount: Math.max(0, amount) };
}
//osa:h5256e0182894
