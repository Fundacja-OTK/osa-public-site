// Stan płatności zamówienia z kwot (wspólny dla listy Zamówień i listy SpeedMail; bez DOM — testowane w Node).
// Reguły jak w SQL panelu (PAY_SQL w worker/modules/orders.js): opłacone = zapłacono ≥ wartość − 1 gr; nadpłata = > wartość + 1 gr;
// niedopłata = między 0 a wartością − 1 gr; nieopłacone = zapłacono ≤ 0.

const f2 = n => (Math.round(n * 100) / 100).toFixed(2).replace('.', ',');
// Porównanie w groszach (zaokrąglone) — bez błędów liczb zmiennoprzecinkowych (np. 0,1 + 0,2, 99,995)
const gr = v => Math.round((Number(v) || 0) * 100);

/**
 * Kwota do zapłaty za zamówienie — jak suma w karcie zamówienia (orderTotals) i PAY_SQL Workera:
 * pozycje + dostawa (`total` z kopii) + dopłata za sposób płatności (np. pobranie) − rabat kwotowy na zamówienie (kupon, voucher); nie mniej niż 0.
 * Wcześniej lista porównywała wpłatę z samą wartością pozycji z dostawą — zamówienie z rabatem / kuponem wyglądało na „niedopłatę”, a z dopłatą za pobranie na „nadpłatę”.
 */
export function orderDue(total, paymentPrice, discount) {
  return Math.max(0, gr(total) + gr(paymentPrice) - gr(discount)) / 100;
}

/** → { state: 'paid'|'over'|'partial'|'unpaid', label, cls: 'yes'|'warn'|'no'|'info', tip }. total = kwota do zapłaty (orderDue). Tolerancja 1 gr. */
export function payState(paid, total) {
  const pg = gr(paid), tg = gr(total), dg = pg - tg, p = pg / 100, t = tg / 100, d = dg / 100;
  const sum = 'zapłacono ' + f2(p) + ' z ' + f2(t) + ' zł';
  if (pg > 0 && dg > 1) return { state: 'over', label: 'Nadpłata', cls: 'info', tip: 'Nadpłata: ' + sum + ', różnica +' + f2(d) + ' zł' };
  if (tg > 0 && dg >= -1) return { state: 'paid', label: 'Opłacone', cls: 'yes', tip: 'Opłacone: ' + sum };
  if (pg > 0) return { state: 'partial', label: 'Niedopłata', cls: 'warn', tip: 'Niedopłata: ' + sum + ', brakuje ' + f2(-d) + ' zł' };
  return { state: 'unpaid', label: 'Nieopłacone', cls: 'no', tip: 'Nieopłacone: ' + sum + ' (przy płatności przy odbiorze to normalne)' };
}

// ─── Termin płatności z komentarza klienta („zapłacę po 1 stycznia”) — ostrożnie: zdanie z mową o płatności I z terminem tuż obok ───
const MONTHS = 'stycz\\w*|lut\\w*|marc\\w*|marz\\w*|kwie\\w*|maj\\w*|czerw\\w*|lip\\w*|sierp\\w*|wrze[sś]\\w*|pa[zź]dziern\\w*|listopad\\w*|grud\\w*';
const PAY_WORD = /(zap[łl]a[ct]|p[łl]atn|p[łl]atno|op[łl]ac|przelew|przelej|wp[łl]at|uregul)/i;
const WHEN_RE = new RegExp('(?:^|[\\s(,;:])((?:najp[óo][źz]niej\\s+)?(?:po|do|od|przed|w|we|na)\\s+'
  + '(?:\\d{1,2}(?:\\.|\\s+)(?:\\d{1,2}(?:\\.\\d{2,4})?|(?:' + MONTHS + '))|(?:' + MONTHS + ')(?:\\s+\\d{4})?|(?:nowym|nowy)\\s+rok\\w*'
  + '|wyp[łl]a[ct]\\w*|pensj\\w*|feri\\w*|[śs]wi[eę]t\\w*|\\d{1,3}\\s+(?:dni|dniach|tygodni\\w*)))(?=$|[\\s.,;:!?)])', 'i');
const NEAR = 60;   // termin najwyżej tyle znaków od słowa o płatności
/**
 * Termin płatności podany w komentarzu klienta → { label, tip } | null. Tylko gdy w TYM SAMYM zdaniu, blisko słowa o płatności
 * (zapłacę, płatność, przelew, wpłata…), jest określenie czasu („po 1 stycznia”, „do 15.01”, „w lutym”, „po nowym roku”, „w ciągu 14 dni”).
 * Bez zgadywania: „dostawa po 1 stycznia” nie daje etykiety. Wynik tylko do textContent / title (nie HTML).
 */
export function payNoteOf(comment) {
  const text = String(comment == null ? '' : comment).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').slice(0, 1000);
  if (!text.trim()) return null;
  for (const raw of text.split(/[\n;!?]+|\.\s+(?=[A-ZĄĆĘŁŃÓŚŹŻ])/)) {
    const sent = raw.replace(/\s+/g, ' ').trim().replace(/w\s+ci[aą]gu\s+/gi, 'w ');
    const pm = sent.match(PAY_WORD);
    if (!pm) continue;
    const m = sent.match(WHEN_RE);
    if (!m) continue;
    const at = m.index + m[0].indexOf(m[1]);
    if (Math.abs(at - pm.index) > NEAR) continue;
    const label = m[1].replace(/\s+/g, ' ').trim().slice(0, 32);
    return { label, tip: 'Z komentarza klienta (wykryte automatycznie — sprawdź treść): „' + raw.replace(/\s+/g, ' ').trim().slice(0, 200) + '”' };
  }
  return null;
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
  const p = gr(paid), t = gr(total);
  return (ks.has('paid') && t > 0 && p >= t - 1) || (ks.has('unpaid') && t > 0 && p <= 0)
    || (ks.has('partial') && p > 0 && p < t - 1) || (ks.has('over') && p > t + 1);
}

// ─── Etapy obsługi zamówienia i „następny krok” (nagłówek karty zamówienia) ───
const COD_RE = /pobran|przy odbiorze|got[oó]wk/i;
const SELF_RE = /odbi[oó]r osobist|osobisty/i;
/**
 * Etapy: płatność → przesyłka → dokument sprzedaży, i jeden następny krok. Bez DOM; tylko pola zamówienia i to, co karta już wie.
 * o: zamówienie z Selly (payment_name, delivery_name, tracking_code, invoice_type, receipt_number);
 * x: { total, paid, tone (ton statusu: ok | warn | bad | acc | info | neutral), statusName, inv: null | { active: bool } (null = faktury jeszcze nie wczytane) }
 * → { steps: [{ key: 'pay'|'ship'|'doc', label, state: 'done'|'todo'|'wait'|'na', text, tip }], next: 'pay'|'ship'|'invoice'|'', closed: ''|'cancelled'|'done' }
 */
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
