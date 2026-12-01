// Stan płatności zamówienia z kwot (wspólny dla listy Zamówień i listy SpeedMail; bez DOM — testowane w Node).
// Reguły jak w SQL panelu (PAY_SQL w worker/modules/orders.js): opłacone = zapłacono ≥ wartość − 1 gr; nadpłata = > wartość + 1 gr;
// niedopłata = między 0 a wartością − 1 gr; nieopłacone = zapłacono ≤ 0.

const f2 = n => (Math.round(n * 100) / 100).toFixed(2).replace('.', ',');

/** → { state: 'paid'|'over'|'partial'|'unpaid', label, cls: 'yes'|'warn'|'no'|'info', tip } */
export function payState(paid, total) {
  const p = Number(paid) || 0, t = Number(total) || 0, d = Math.round((p - t) * 100) / 100;
  const sum = 'zapłacono ' + f2(p) + ' z ' + f2(t) + ' zł';
  if (p > t + 0.01 && p > 0) return { state: 'over', label: 'Nadpłata', cls: 'info', tip: 'Nadpłata: ' + sum + ', różnica +' + f2(d) + ' zł' };
  if (t > 0 && p >= t - 0.01) return { state: 'paid', label: 'Opłacone', cls: 'yes', tip: 'Opłacone: ' + sum };
  if (p > 0) return { state: 'partial', label: 'Niedopłata', cls: 'warn', tip: 'Niedopłata: ' + sum + ', brakuje ' + f2(-d) + ' zł' };
  return { state: 'unpaid', label: 'Nieopłacone', cls: 'no', tip: 'Nieopłacone: ' + sum + ' (przy płatności przy odbiorze to normalne)' };
}

/**
 * Filtr statusu płatności — jedna klasyfikacja dla listy Zamówień (SQL: PAY_SQL w worker/modules/orders.js) i SpeedMail (po stronie przeglądarki).
 * Tolerancja 0,01 zł. „Opłacone” obejmuje też nadpłatę (nadpłata to jej podzbiór); zamówienia za 0 zł nie są ani opłacone, ani nieopłacone.
 */
export const PAY_FILTERS = [
  { key: 'paid', label: 'Opłacone', tip: 'Wpłacono co najmniej całą wartość zamówienia (z tolerancją 1 gr); razem z nadpłatami. Zamówienia za 0 zł nie są zaliczane.' },
  { key: 'unpaid', label: 'Nieopłacone', tip: 'Nic nie wpłacono, a zamówienie ma wartość większą od zera.' },
  { key: 'partial', label: 'Niedopłata', tip: 'Wpłacono coś, ale mniej niż wartość zamówienia (brakuje więcej niż 1 gr).' },
  { key: 'over', label: 'Nadpłata', tip: 'Wpłacono więcej niż wartość zamówienia (o więcej niż 1 gr). To podzbiór „Opłacone”.' },
];
/** Czy zamówienie (wpłacono / wartość) należy do któregokolwiek z wybranych stanów (puste = bez filtra). keys: Set albo tablica. */
export function payMatches(keys, paid, total) {
  const ks = keys instanceof Set ? keys : new Set(keys || []);
  if (!ks.size) return true;
  const p = Number(paid) || 0, t = Number(total) || 0;
  return (ks.has('paid') && t > 0 && p >= t - 0.01) || (ks.has('unpaid') && t > 0 && p <= 0.009)
    || (ks.has('partial') && p > 0.009 && p < t - 0.01) || (ks.has('over') && p > t + 0.01);
}
