// Karta zamówienia — działania „po sprzedaży” w menu „Więcej ▾”: zgłoszenie reklamacji / zwrotu i wydruki Selly.
// • „Zgłoś reklamację…” = link do natywnego dodawania (#/reklamacje/nowa) z numerem zamówienia w adresie — formularz wypełnia pole „Zamówienie”, numer klienta i pozycję (wybór z zamówienia)
//   (sprawyKarta.js, allowlista PREFILL). Zapis dopiero tam: podgląd → potwierdzenie, bez e-maila do klienta.
// • „Utwórz zwrot…” — okno z formularzem nowego zwrotu z Selly (zamowieniaZwrot.js → Worker returns:create; trasa przycisku „Utwórz zwrot” poznawana podglądem
//   administratora); gdy panel nie umie (jeszcze) — wyjaśnienie i link ↗. Obok zawsze „Zgłoś zwrot w Selly ↗” (przycisk „Utwórz zwrot” na karcie Selly).
// • Wydruki z panelu (bez Selly): „Drukuj zamówienie”, „Drukuj etykietę adresową” (zamowieniaKartaDruk.js, z danych karty, zawsze jasne) — do magazynu: „Lista kompletacyjna”.
//   Dodatkowo wydruki Selly: zamowieniaWydruki.js (znane trasy → link do dokumentu Selly); nieznane → link ↗ do karty w Selly z wyjaśnieniem.
// Uprawnienie: zgłoszenia tylko z prawem zmian w sekcji „Zwroty” (decyzja właściciela) — bez prawa pozycja jest wyłączona z wyjaśnieniem.
// Ukrycie w przeglądarce to nie ochrona: zapis rozstrzyga serwer (native:create / native:save reklamacji i zwrotów wymagają prawa zmian w „Zwrotach” — shared/panelAuth.js).
import { el } from '../core/ui.js?v=56c844f7';
import { canWriteSection, api } from '../core/client.js?v=56c844f7';
import { PRINT_DOCS, adminBase, printHref, loadPrintDocs } from './zamowieniaWydruki.js?v=56c844f7';
import { DOCS as PANEL_DOCS, printOrderDoc } from './zamowieniaKartaDruk.js?v=56c844f7';

const SECTION = 'zwroty';
const NO_RIGHT = 'Wyłączone: zgłaszanie zwrotów i reklamacji wymaga prawa zmian w sekcji „Zwroty” (nadaje administrator panelu)';

/** Numer zamówienia z karty (pusty, gdy nieznany). */
export const orderNo = o => String((o && (o.order_number || o.number)) || '').trim();

/** Link natywnego dodawania reklamacji z numerem zamówienia (parametr `zamowienie_numer` — nazwa pola formularza Selly). */
export function complaintHref(nr) {
  return '#/reklamacje/nowa' + (nr ? '?zamowienie_numer=' + encodeURIComponent(nr) : '');
}

/**
 * Pozycje menu „Więcej ▾” (C: kontekst karty; item(tag, attrs, label, desc) — fabryka pozycji z zamowieniaKarta.js; docs — tabela wydruków z printDocs()).
 * → tablica węzłów (nagłówek grupy + pozycje).
 */
/** Tabela wydruków: trasy odkryte przez Strażnika (orders:printRoutes) + zapas. */
export const printDocs = () => loadPrintDocs(api);

export function afterSaleItems(C, item, docs = PRINT_DOCS) {
  const nr = orderNo(C.o), can = canWriteSection(SECTION), safe = /^https:\/\//.test(String(C.sellyUrl || ''));
  const off = (id, label, desc) => item('button', { type: 'button', id, disabled: true, title: NO_RIGHT }, label, desc);
  const out = [el('div', { class: 'menu-head tip', role: 'presentation', title: 'Zgłoszenie reklamacji lub zwrotu do tego zamówienia i wydruki z Selly' }, 'Zwrot, reklamacja, wydruki')];
  out.push(can
    ? item('a', { href: complaintHref(nr), id: 'ordComplaint',
      title: 'Otwiera formularz nowej reklamacji w panelu' + (nr ? ' z wpisanym numerem zamówienia ' + nr + ', numerem klienta i wyborem pozycji' : '') + '. Przed zapisem pokażemy podsumowanie; e-mail do klienta nie wychodzi.' },
    'Zgłoś reklamację…', 'nowa reklamacja do tego zamówienia')
    : off('ordComplaint', 'Zgłoś reklamację…', 'wymaga prawa zmian w „Zwrotach”'));
  out.push(can
    ? item('button', { type: 'button', id: 'ordReturnCreate', title: 'Otwiera formularz nowego zwrotu z Selly dla tego zamówienia (pozycje, kwota, status). Przed zapisem pokażemy podsumowanie; e-mail, etykieta i formularz zwrotu do klienta nie wychodzą.',
      onclick: () => import('./zamowieniaZwrot.js?v=56c844f7').then(m => m.openReturnCreate(C)) }, 'Utwórz zwrot…', 'nowy zwrot do tego zamówienia')
    : off('ordReturnCreate', 'Utwórz zwrot…', 'wymaga prawa zmian w „Zwrotach”'));
  // wydruki z panelu — dostępne dla każdego, kto widzi kartę (tylko odczyt danych zamówienia)
  for (const [k, d] of Object.entries(PANEL_DOCS)) out.push(item('button', { type: 'button', id: 'ordDocPrint_' + k, title: d.tip, onclick: () => printOrderDoc(C.o, k) }, d.label, d.desc));
  if (safe) {
    out.push(can
      ? item('a', { href: C.sellyUrl, target: '_blank', rel: 'noopener', id: 'ordReturnSelly',
        title: 'Otwiera to zamówienie w Selly (nowa karta) — kliknij tam „Utwórz zwrot” (gdy panel nie może utworzyć zwrotu sam)' },
      'Zgłoś zwrot w Selly ↗', 'przycisk „Utwórz zwrot” na karcie Selly')
      : off('ordReturnSelly', 'Zgłoś zwrot w Selly ↗', 'wymaga prawa zmian w „Zwrotach”'));
    const base = adminBase(C.sellyUrl), id = String((C.o && (C.o.order_id || C.o.id)) || C.id || '');
    const links = docs.map(d => ({ d, href: printHref(base, d, id) })).filter(x => x.href);
    for (const { d, href } of links) out.push(item('a', { href, target: '_blank', rel: 'noopener', id: 'ordPrint_' + d.key, title: 'Otwiera w Selly (nowa karta): ' + d.desc + ' tego zamówienia (wersja Selly)' }, d.label + ' w Selly ↗', d.desc));
    if (links.length < docs.length) out.push(item('a', { href: C.sellyUrl, target: '_blank', rel: 'noopener', id: 'ordPrintSelly',
      title: 'Wydruki Selly: „Drukuj zamówienie”, „Drukuj list przewozowy”, „Drukuj do magazynu” — przyciski na karcie zamówienia w Selly (nowa karta). Bezpośrednie linki pojawią się, gdy Strażnik odkryje adresy wydruków (jeszcze nieznane)' },
    'Wydruki w Selly ↗', 'zamówienie, list przewozowy, do magazynu'));
  }
  return out;
}
