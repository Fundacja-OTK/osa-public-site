// Karta zamówienia — wydruki w panelu (bez Selly): „Drukuj zamówienie” (potwierdzenie: dane, pozycje, sumy) i „Drukuj etykietę adresową”
// (odbiorca dużą czcionką, dostawa, punkt odbioru, numer zamówienia). „Do magazynu” = Lista kompletacyjna (#/zamowienia/kompletacja, osobny ekran z drukiem).
// Dane: zamówienie już wczytane na karcie (C.o) — bez zapytań do Selly i bez zapisu. Treść wyłącznie przez el() / textContent.
// Druk w tej samej karcie: kopia dokumentu w <body>, reszta ukryta przez @media print (css/zamowienie-nowe.css → body.ord-printing). Wydruk ZAWSZE
// czarno na białym, także w ciemnym motywie (kolory wydruku zdefiniowane w #ordPrint, nie ze zmiennych motywu).
import { el, money, dateStr, fullName } from '../core/ui.js?v=e1beff35';
import { orderDue } from '../lib/payState.js?v=e1beff35';

const txt = v => (v == null ? '' : String(v).trim());
const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };
const r2 = n => Math.round(n * 100) / 100;
const featText = v => (v == null ? '' : typeof v === 'object' ? (Array.isArray(v) ? v.map(featText).filter(Boolean).join(', ') : Object.values(v).map(featText).filter(Boolean).join(', ')) : String(v));

/** Adres z pól zamówienia (prefiks ship / invoice) → linie bez pustych. */
export function addrLines(o, p) {
  const g = k => txt(o[p + '_' + k]);
  return [fullName(g('first_name'), g('last_name')), g('company'), g('nip') ? 'NIP ' + g('nip') : '', g('address'), fullName(g('postcode'), g('city')), g('country')].filter(Boolean);
}
const sameAddr = (o, a, b) => Number(o.invoice_as_ship) === 1 || (a.length > 0 && a.join('|').toLowerCase() === b.join('|').toLowerCase());
/** Punkt odbioru (paczkomat / punkt Poczty Polskiej) albo ''. */
export const pickupPoint = o => (txt(o.inpost_parcel_locker) ? 'Paczkomat InPost ' + txt(o.inpost_parcel_locker) : txt(o.poczta_polska_pickup_point) ? 'Punkt odbioru Poczty Polskiej ' + txt(o.poczta_polska_pickup_point) : '');

/** Pozycje do wydruku: nazwa (+ wariant), kod, ilość, cena brutto, wartość brutto. */
export function printRows(o) {
  return (o.products || []).map((p, i) => {
    const qty = num(p.quantity), price = num(p.price_with_tax);
    const total = p.price_total != null && p.price_total !== '' && isFinite(Number(p.price_total)) ? num(p.price_total) : r2(price * qty);
    const feat = featText(p.variant_features);
    return { lp: i + 1, name: txt(p.name) + (feat ? ' (' + feat + ')' : ''), code: txt(p.producer_code || p.symbol), qty, price, total };
  });
}
/** Sumy jak na karcie: produkty + dostawa + płatność − rabat; zapłacono. */
export function printTotals(o, rows) {
  const items = r2(rows.reduce((a, r) => a + r.total, 0)), delivery = num(o.delivery_price), payment = num(o.payment_price), discount = num(o.discount_price);
  return { items, delivery, payment, discount, total: orderDue(items + delivery, payment, discount), paid: num(o.paid_price) };
}

const nrOf = o => txt(o.order_number || o.order_id);
const party = (title, lines, extra) => el('div', { class: 'op-party' }, el('h2', null, title), lines.length ? lines.map(l => el('div', null, l)) : el('div', null, '—'), extra || null);

/** Dokument „Zamówienie” (A4). */
export function orderSheet(o) {
  const ship = addrLines(o, 'ship'), inv = addrLines(o, 'invoice'), rows = printRows(o), t = printTotals(o, rows), point = pickupPoint(o);
  const contact = [txt(o.phone) ? 'tel. ' + txt(o.phone) : '', txt(o.email)].filter(Boolean);
  const sumRow = (label, v, strong) => v || strong ? el('tr', strong ? { class: 'op-total' } : null, el('td', null, label), el('td', { class: 'n' }, money(v) + ' zł')) : null;
  return el('article', { class: 'op-doc', 'data-doc': 'order' },
    el('header', { class: 'op-head' }, el('h1', null, 'Zamówienie nr ' + nrOf(o)),
      el('div', { class: 'op-meta' }, el('div', null, 'Data złożenia: ' + (dateStr(o.date) || '—')), el('div', null, 'Płatność: ' + (txt(o.payment_name) || '—')),
        el('div', null, 'Dostawa: ' + (txt(o.delivery_name) || '—')), point ? el('div', null, point) : null)),
    el('section', { class: 'op-parties' }, party('Dane do wysyłki', ship, contact.length ? el('div', { class: 'op-small' }, contact.join(' · ')) : null),
      party('Dane do faktury', sameAddr(o, inv, ship) && inv.length ? ['jak dane do wysyłki'] : inv)),
    el('table', { class: 'op-items' },
      el('thead', null, el('tr', null, el('th', { class: 'n' }, 'Lp.'), el('th', null, 'Produkt'), el('th', null, 'Kod'), el('th', { class: 'n' }, 'Ilość'), el('th', { class: 'n' }, 'Cena brutto'), el('th', { class: 'n' }, 'Wartość brutto'))),
      el('tbody', null, rows.length ? rows.map(r => el('tr', null, el('td', { class: 'n' }, String(r.lp)), el('td', null, r.name), el('td', null, r.code), el('td', { class: 'n' }, String(r.qty)),
        el('td', { class: 'n' }, money(r.price)), el('td', { class: 'n' }, money(r.total)))) : el('tr', null, el('td', { colspan: '6' }, 'Brak pozycji')))),
    el('table', { class: 'op-sum' }, el('tbody', null, sumRow('Produkty', t.items, true), sumRow('Dostawa', t.delivery), sumRow('Płatność', t.payment),
      t.discount ? sumRow('Rabat', -t.discount) : null, sumRow('Razem do zapłaty', t.total, true), sumRow('Zapłacono', t.paid))),
    txt(o.client_comment) ? el('section', { class: 'op-note' }, el('h2', null, 'Komentarz klienta'), el('p', null, txt(o.client_comment))) : null,
    el('footer', { class: 'op-foot' }, 'Wydruk z panelu OSA na podstawie danych zamówienia w Selly.'));
}

/** Dokument „Etykieta adresowa” (odbiorca dużą czcionką; mieści się na kartce A6 / naklejce — górny lewy róg A4). */
export function labelSheet(o) {
  const ship = addrLines(o, 'ship').filter(l => !/^NIP /.test(l)), point = pickupPoint(o);
  return el('article', { class: 'op-doc op-label', 'data-doc': 'label' },
    el('div', { class: 'op-small' }, 'Odbiorca'),
    el('div', { class: 'op-to' }, ship.length ? ship.map(l => el('div', null, l)) : el('div', null, 'brak adresu wysyłki')),
    txt(o.phone) ? el('div', { class: 'op-phone' }, 'tel. ' + txt(o.phone)) : null,
    point ? el('div', { class: 'op-point' }, point) : null,
    el('div', { class: 'op-label-foot' }, el('span', null, 'Zamówienie ' + nrOf(o)), el('span', null, txt(o.delivery_name))));
}

export const DOCS = {
  order: { label: 'Drukuj zamówienie', desc: 'dane, pozycje i sumy (A4)', build: o => orderSheet(o), file: o => 'Zamowienie ' + nrOf(o),
    tip: 'Drukuje zamówienie z panelu: dane do wysyłki i faktury, pozycje, sumy, komentarz klienta. W oknie drukowania możesz wybrać „Zapisz jako PDF”. Wydruk zawsze jasny (także w ciemnym motywie).' },
  label: { label: 'Drukuj etykietę adresową', desc: 'adres odbiorcy, dostawa, punkt odbioru', build: o => labelSheet(o), file: o => 'Etykieta ' + nrOf(o),
    tip: 'Drukuje kartkę adresową do naklejenia na paczkę: odbiorca dużą czcionką, telefon, sposób dostawy, paczkomat / punkt odbioru, numer zamówienia. To nie jest etykieta przewoźnika — tę daje „Nadaj przesyłkę”.' },
};

/** Drukuje dokument w tej samej karcie (bez okien i zewnętrznych zasobów). */
export function printOrderDoc(o, kind) {
  const d = DOCS[kind]; if (!d || !o) return;
  document.getElementById('ordPrint')?.remove();
  const host = el('div', { id: 'ordPrint' }, d.build(o));
  document.body.append(host);
  document.body.classList.add('ord-printing');
  const done = () => { document.body.classList.remove('ord-printing'); host.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  const prevTitle = document.title;
  document.title = d.file(o).replace(/[\\/:*?"<>|]+/g, '-');   // nazwa pliku przy „Zapisz jako PDF”
  try { window.print(); } finally { document.title = prevTitle; setTimeout(() => { if (document.body.classList.contains('ord-printing') && !matchMedia('print').matches) done(); }, 1000); }
}
