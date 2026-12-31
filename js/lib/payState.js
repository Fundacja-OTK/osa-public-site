



const f2 = n => (Math.round(n * 100) / 100).toFixed(2).replace('.', ',');

const gr = v => Math.round((Number(v) || 0) * 100);






export function orderDue(total, paymentPrice, discount) {
  return Math.max(0, gr(total) + gr(paymentPrice) - gr(discount)) / 100;
}

 
export function payState(paid, total) {
  const pg = gr(paid), tg = gr(total), dg = pg - tg, p = pg / 100, t = tg / 100, d = dg / 100;
  const sum = 'zapłacono ' + f2(p) + ' z ' + f2(t) + ' zł';
  if (pg > 0 && dg > 1) return { state: 'over', label: 'Nadpłata', cls: 'info', tip: 'Nadpłata: ' + sum + ', różnica +' + f2(d) + ' zł' };
  if (tg > 0 && dg >= -1) return { state: 'paid', label: 'Opłacone', cls: 'yes', tip: 'Opłacone: ' + sum };
  if (pg > 0) return { state: 'partial', label: 'Niedopłata', cls: 'warn', tip: 'Niedopłata: ' + sum + ', brakuje ' + f2(-d) + ' zł' };
  return { state: 'unpaid', label: 'Nieopłacone', cls: 'no', tip: 'Nieopłacone: ' + sum + ' (przy płatności przy odbiorze to normalne)' };
}





export const PAY_FILTERS = [
  { key: 'paid', label: 'Opłacone', tip: 'Wpłacono co najmniej całą wartość zamówienia (z tolerancją 1 gr); razem z nadpłatami. Zamówienia za 0 zł nie są zaliczane.' },
  { key: 'unpaid', label: 'Nieopłacone', tip: 'Nic nie wpłacono, a zamówienie ma wartość większą od zera.' },
  { key: 'partial', label: 'Niedopłata', tip: 'Wpłacono coś, ale mniej niż wartość zamówienia (brakuje więcej niż 1 gr).' },
  { key: 'over', label: 'Nadpłata', tip: 'Wpłacono więcej niż wartość zamówienia (o więcej niż 1 gr). To podzbiór „Opłacone”.' },
];
 
export function payMatches(keys, paid, total) {
  const ks = keys instanceof Set ? keys : new Set(keys || []);
  if (!ks.size) return true;
  const p = gr(paid), t = gr(total);
  return (ks.has('paid') && t > 0 && p >= t - 1) || (ks.has('unpaid') && t > 0 && p <= 0)
    || (ks.has('partial') && p > 0 && p < t - 1) || (ks.has('over') && p > t + 1);
}

 
export const isCod = payment => /pobran|przy odbiorze/i.test(String(payment || ''));




export function payInfo(paid, due, payment) {
  const ps = payState(paid, due);
  if (ps.state === 'unpaid' && gr(due) <= 0) return { state: 'none', label: 'Bez kwoty', cls: 'info', tip: 'Kwota do zapłaty to 0 zł — nie ma czego opłacać' };
  if ((ps.state === 'unpaid' || ps.state === 'partial') && isCod(payment)) {
    return { state: 'cod', label: 'Pobranie', cls: 'info', tip: 'Pobranie (' + payment + '): klient zapłaci przy odbiorze — zapłacono ' + f2(Number(paid) || 0) + ' z ' + f2(Number(due) || 0) + ' zł' };
  }
  return ps;
}
 
export function payExport(r) {
  const due = r.due != null ? r.due : r.total;
  return [due == null ? '' : payInfo(r.paid, due, r.payment).label, gr(r.paid) / 100, due == null ? '' : gr(due) / 100];
}


const COD_RE = /pobran|przy odbiorze|got[oó]wk/i;
const SELF_RE = /odbi[oó]r osobist|osobisty/i;






export function orderSteps(o, x) {
  const ps = payState(x.paid, x.total);
  const cod = COD_RE.test(String(o.payment_name || '')), cancelled = x.tone === 'bad', finished = x.tone === 'ok';
  const pay = ps.state === 'paid' || ps.state === 'over' ? { state: 'done', text: ps.label.toLowerCase(), tip: ps.tip }
    : !(Number(x.total) > 0) ? { state: 'na', text: 'bez kwoty', tip: 'Zamówienie ma wartość 0 zł — nie ma czego opłacać' }
      : cod ? { state: 'wait', text: 'przy odbiorze', tip: 'Płatność przy odbiorze (' + o.payment_name + ') — klient zapłaci przy doręczeniu. ' + ps.tip }
        : { state: 'todo', text: ps.label.toLowerCase(), tip: ps.tip };
  const trk = String(o.tracking_code || '').trim(), sm = /speedmail/i.test(String(x.statusName || '')), sent = x.tone === 'info' || finished;
  const ship = trk ? { state: 'done', text: 'nadana', tip: 'Zamówienie ma numer przesyłki: ' + trk }
    : SELF_RE.test(String(o.delivery_name || '')) ? { state: 'na', text: 'odbiór osobisty', tip: 'Klient odbiera zamówienie osobiście — bez listu przewozowego' }
      : sm ? { state: 'wait', text: 'SpeedMail', tip: 'Zamówienie przekazane do SpeedMail (status „' + x.statusName + '”) — przesyłkę nadaje magazyn zewnętrzny' }
        : sent ? { state: 'done', text: 'wysłane', tip: 'Status „' + x.statusName + '” oznacza wysłane zamówienie (bez numeru przesyłki w Selly)' }
          : { state: 'todo', text: 'bez listu przewozowego', tip: 'Zamówienie nie ma jeszcze numeru przesyłki' };
  const wantsInv = String(o.invoice_type || '') === 'faktura';
  const doc = x.inv && x.inv.active ? { state: 'done', text: 'faktura', tip: 'Do zamówienia wystawiono fakturę' }
    : o.receipt_number ? { state: 'done', text: 'paragon', tip: 'Do zamówienia wystawiono paragon' }
      : !wantsInv ? { state: 'na', text: o.invoice_type ? 'paragon' : 'nie wybrano', tip: o.invoice_type ? 'Klient wybrał paragon (fakturę mimo to wystawisz w sekcji „Faktury i paragon”)' : 'Klient nie wybrał dokumentu sprzedaży' }
        : !x.inv ? { state: 'wait', text: 'sprawdzam…', tip: 'Pobieram faktury zamówienia z Selly' }
          : { state: 'todo', text: 'brak faktury', tip: 'Klient chce fakturę, a do zamówienia żadnej nie wystawiono' };
  const steps = [{ key: 'pay', label: 'Płatność', ...pay }, { key: 'ship', label: 'Przesyłka', ...ship }, { key: 'doc', label: 'Dokument', ...doc }];
  const next = cancelled ? '' : pay.state === 'todo' ? 'pay' : ship.state === 'todo' ? 'ship' : doc.state === 'todo' ? 'invoice' : '';
  return { steps, next, closed: cancelled ? 'cancelled' : !next && finished ? 'done' : '' };
}
//osa:h7b888ba00e3f
