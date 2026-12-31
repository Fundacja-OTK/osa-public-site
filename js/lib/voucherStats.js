// Raport licencji → „Vouchery wg województw” (L4): liczenie w przeglądarce z wierszy akcji vouchers:report (filtry bez nowych zapytań).
// Czysta logika bez DOM — testy: tests/unit/vouchers.test.js.

const codeKey = r => r.coupon + '|' + String(r.code || '').toUpperCase();

/** Wiersze po filtrach: status ('counted' — tylko liczone statusy, 'all'), okres (daty yyyy-mm-dd włącznie), wybrane kupony (puste = wszystkie). */
export function filterRows(rows, f) {
  const cs = new Set(f.coupons || []);
  return (rows || []).filter(r => (f.status === 'all' || r.counted)
    && (!f.from || String(r.d).slice(0, 10) >= f.from) && (!f.to || String(r.d).slice(0, 10) <= f.to)
    && (!cs.size || cs.has(r.coupon)));
}

const sumOrNull = xs => (xs.some(x => x === null || x === undefined) ? null : xs.reduce((a, x) => a + x, 0));
const round2 = x => Math.round(x * 100) / 100;

/**
 * Podsumowanie dla kuponów-voucherów (coupons z selected; opts.coupons zawęża): wydane (suma „wszystkie” z Selly; nieznana przy którymkolwiek
 * kuponie = null), wykorzystane (różne kody w wierszach), niewykorzystane, zamówienia, kwota; rozbicie na kupony i województwa.
 * Niewykorzystane = wydane − kody użyte KIEDYKOLWIEK w liczonych zamówieniach (opts.allRows = wiersze bez filtrów): stan kodów nie zależy od okresu
 * ani statusów wybranych na ekranie. Bez allRows — z podanych wierszy.
 */
export function voucherStats(coupons, rows, opts = {}) {
  const only = new Set(opts.coupons || []);
  const scope = (coupons || []).filter(c => c.selected && (!only.size || only.has(c.id)));
  const ids = new Set(scope.map(c => c.id));
  const mine = (rows || []).filter(r => ids.has(r.coupon));
  const ever = opts.allRows ? opts.allRows.filter(r => r.counted && ids.has(r.coupon)) : mine;
  const left = (n, list) => (n === null ? null : Math.max(0, n - new Set(list.map(codeKey)).size));
  const agg = list => ({ used: new Set(list.map(codeKey)).size, orders: new Set(list.map(r => r.oid)).size, amount: round2(list.reduce((a, r) => a + (Number(r.amount) || 0), 0)) });
  const all = agg(mine), issued = sumOrNull(scope.map(c => (c.total === null || c.total === undefined ? null : Number(c.total))));
  const byCoupon = scope.map(c => {
    const a = agg(mine.filter(r => r.coupon === c.id)), total = c.total === null || c.total === undefined ? null : Number(c.total);
    return { id: c.id, code: c.code, opis: c.opis, issued: total, ...a, unused: left(total, ever.filter(r => r.coupon === c.id)),
      usedSelly: total === null || c.avail === null || c.avail === undefined ? null : Math.max(0, total - Number(c.avail)) };
  });
  const wk = new Map();
  for (const r of mine) { const k = r.woj || ''; if (!wk.has(k)) wk.set(k, []); wk.get(k).push(r); }
  const byWoj = [...wk.entries()].map(([key, list]) => ({ key, ...agg(list) }))
    .sort((a, b) => (a.key === '') - (b.key === '') || b.used - a.used || b.orders - a.orders || (a.key < b.key ? -1 : 1));
  return { issued, ...all, unused: left(issued, ever), byCoupon, byWoj };
}
