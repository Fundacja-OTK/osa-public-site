// Oferty (Selly ?a=offersAdm) — natywny ekran: serwer główny czyta i zapisuje Selly sesją zalogowanego użytkownika (docs/selly-embed.md, docs/auth.md).
// Lista, karta (status, opiekun, notatki, nazwa, dane klienta bez e-maila, ilość / rabat / cena / VAT istniejących pozycji), „Utwórz ofertę” (wybór klienta i link do Selly: ofertyNowa.js),
// „Utwórz zamówienie” (link #/zamowienia/nowe?oferta=<nr>: ofertaZamowienie.js) i WYSYŁKA DO KLIENTA
// jako osobna akcja z potwierdzeniem „niebezpiecznym” (domyślnie nic nie jest wysyłane). Dodawanie nowej pozycji: ofertyPozycje.js (Worker offers:itemAdd —
// trasa „uczona” z wyszukiwarki karty Selly; do nauczenia przez administratora — w Selly).
import { createNative } from './sellyNative.js?v=e1beff35';
import { el } from '../core/ui.js?v=e1beff35';

const ITEM = /^(ilosc|discountProcentage|cena|stawka_vat_id)(\d{1,9})$/;
const ITEM_NAMES = { ilosc: 'Ilość', discountProcentage: 'Rabat %', cena: 'Cena', stawka_vat_id: 'Stawka VAT' };

const CLIENT = ['firma', 'imie', 'nazwisko', 'adres', 'kod_pocztowy', 'miasto', 'nip', 'telefon'], INVOICE = ['f_firma', 'f_imie', 'f_nazwisko', 'f_adres', 'f_kod_pocztowy', 'f_miasto'];
/** Kto jest klientem oferty — widoczne od razu; pola do poprawienia są w zwiniętej części formularza. */
function clientLine(d) {
  const v = n => String((d.fields.find(f => f.name === n) || {}).value || '').trim();
  const who = [v('firma'), [v('imie'), v('nazwisko')].filter(Boolean).join(' '), [v('kod_pocztowy'), v('miasto')].filter(Boolean).join(' '), v('telefon')].filter(Boolean);
  return who.length ? el('p', { id: 'ofClient', class: 'tip', title: 'Dane klienta zapisane w tej ofercie. Poprawisz je niżej, w „Pozycje oferty, dane klienta i powód odrzucenia”.' }, 'Klient: ' + who.join(' · ')) : null;
}

export default createNative({
  id: 'oferty', title: 'Oferty', screen: 'oferty', a: 'offersAdm', recordRoute: 'offersAdm.view', noun: 'oferty',
  recordTitle: id => 'Oferta nr ' + id,
  // „Dodaj pozycję” — moduł ładowany dopiero na karcie (wyszukiwarka produktów z karty zamówienia)
  recordExtra: o => { const host = el('div', { id: 'ofAddHost' }); import('./ofertyPozycje.js?v=e1beff35').then(m => host.replaceChildren(m.offerAddBox(o))).catch(() => {}); return host; },
  // Selly nie otwiera pustego formularza oferty (wraca do listy) — wejście przez wybór klienta
  create: { label: '+ Utwórz ofertę', title: 'Nowa oferta', tip: 'Wybierz klienta, a potem utwórz ofertę w Selly', open: ({ host, back }) => import('./ofertyNowa.js?v=e1beff35').then(m => host.replaceChildren(m.newOffer({ back }))) },
  recordInfo: ({ d }) => el('div', { class: 'nat-actions', id: 'ofOrder' }, clientLine(d), !d.fields.some(f => /^ilosc\d+$/.test(f.name)) ? null
    : el('a', { href: '#/zamowienia/nowe?oferta=' + encodeURIComponent(d.id), class: 'btn-secondary', id: 'ofToOrder', write: 'zamowienia', title: 'Otwiera formularz nowego zamówienia z pozycjami i cenami zapisanymi w tej ofercie. Zamówienie powstanie dopiero po Twoim potwierdzeniu.' }, 'Utwórz zamówienie')),
  send: {
    title: 'Wyślij ofertę do klienta…', confirmTitle: 'Wysłać ofertę do klienta?',
    tip: 'Wysyłka oferty do klienta — osobna akcja, domyślnie nic nie jest wysyłane',
    note: 'Zwykły zapis oferty niczego nie wysyła. Tutaj świadomie wysyłasz wiadomość do klienta — zaznacz, co ma wyjść; przed wysyłką zobaczysz adres klienta.',
    options: [
      { key: 'mail', label: 'e-mail do klienta', fields: ['wyslij_mail'], tip: 'Selly wyśle klientowi wiadomość e-mail dotyczącą tej oferty (zaznacza „e-mail” w formularzu Selly)' },
      { key: 'pdf', label: 'ofertę w PDF', fields: ['wyslij_oferte'], tip: 'Selly dołączy / wyśle klientowi ofertę w PDF (zaznacza „ofertę w PDF” w formularzu Selly)' },
    ],
  },
  labels: {
    nazwa_oferty: 'Nazwa oferty', status_id: 'Status oferty', opiekun_id: 'Opiekun oferty', notatki_adn: 'Notatki wewnętrzne', notatki_klienta: 'Notatki dla klienta',
    reason_reject_id: 'Powód odrzucenia', reason_reject_text: 'Opis powodu odrzucenia', email: 'E-mail klienta', telefon: 'Telefon klienta', imie: 'Imię', nazwisko: 'Nazwisko', firma: 'Firma',
    adres: 'Adres', kod_pocztowy: 'Kod pocztowy', miasto: 'Miejscowość', nip: 'NIP',
    f_firma: 'Faktura: firma', f_imie: 'Faktura: imię', f_nazwisko: 'Faktura: nazwisko', f_adres: 'Faktura: adres', f_kod_pocztowy: 'Faktura: kod pocztowy', f_miasto: 'Faktura: miejscowość',
  },
  labelOf: f => { const m = ITEM.exec(f.name); return m ? ITEM_NAMES[m[1]] + ' — pozycja ' + m[2] : null; },
  fieldTips: {
    email: 'Adres, na który Selly wyśle ofertę, gdy świadomie użyjesz „Wyślij ofertę do klienta”. Zapis oferty niczego nie wysyła.',
    status_id: 'Zmiana statusu może w Selly uruchomić powiadomienie klienta',
    nazwa_oferty: 'Nazwa widoczna na ofercie',
  },
  advanced: [ITEM, ...CLIENT, ...INVOICE, 'reason_reject_id', 'reason_reject_text'],
  advancedTitle: 'Pozycje oferty, dane klienta i powód odrzucenia',
  headerTips: {
    'Nr i status': 'Numer oferty i jej aktualny status (szkic, oczekuje na akceptację, zaakceptowana, odrzucona…)',
    'Produkty': 'Pozycje zawarte w ofercie',
    'Wartość': 'Wartość oferty (brutto) wg Selly',
  },
});
