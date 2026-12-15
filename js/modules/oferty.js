// Oferty (Selly ?a=offersAdm) — natywny ekran: serwer główny czyta i zapisuje Selly sesją zalogowanego użytkownika (docs/selly-embed.md, docs/auth.md).
// Lista, karta (status, opiekun, notatki, nazwa, ilość / rabat / cena / VAT istniejących pozycji), tworzenie oferty (szkic, bez e-maila) i WYSYŁKA DO KLIENTA
// jako osobna akcja z potwierdzeniem „niebezpiecznym” (domyślnie nic nie jest wysyłane). Dodawanie nowej pozycji: ofertyPozycje.js (Worker offers:itemAdd —
// trasa „uczona” z wyszukiwarki karty Selly; do nauczenia przez administratora — w Selly).
import { createNative } from './sellyNative.js?v=d4332d9d';
import { el } from '../core/ui.js?v=d4332d9d';

const ITEM = /^(ilosc|discountProcentage|cena|stawka_vat_id)(\d{1,9})$/;
const ITEM_NAMES = { ilosc: 'Ilość', discountProcentage: 'Rabat %', cena: 'Cena', stawka_vat_id: 'Stawka VAT' };

export default createNative({
  id: 'oferty', title: 'Oferty', screen: 'oferty', a: 'offersAdm', recordRoute: 'offersAdm.view', noun: 'oferty',
  recordTitle: id => 'Oferta nr ' + id,
  // „Dodaj pozycję” — moduł ładowany dopiero na karcie (wyszukiwarka produktów z karty zamówienia)
  recordExtra: o => { const host = el('div', { id: 'ofAddHost' }); import('./ofertyPozycje.js?v=d4332d9d').then(m => host.replaceChildren(m.offerAddBox(o))).catch(() => {}); return host; },
  create: { label: '+ Utwórz ofertę', title: 'Nowa oferta', tip: 'Otwiera pusty formularz oferty z Selly (dane klienta); oferta powstaje jako szkic, a e-mail do klienta NIE jest wysyłany' },
  send: {
    title: 'Wyślij ofertę do klienta…', confirmTitle: 'Wysłać ofertę do klienta?',
    tip: 'Wysyłka oferty do klienta — osobna akcja, domyślnie nic nie jest wysyłane',
    note: 'Zwykły zapis i tworzenie oferty niczego nie wysyłają. Tutaj świadomie wysyłasz wiadomość do klienta — zaznacz, co ma wyjść; przed wysyłką zobaczysz adres klienta.',
    options: [
      { key: 'mail', label: 'e-mail do klienta', fields: ['wyslij_mail'], tip: 'Selly wyśle klientowi wiadomość e-mail dotyczącą tej oferty (zaznacza „e-mail” w formularzu Selly)' },
      { key: 'pdf', label: 'ofertę w PDF', fields: ['wyslij_oferte'], tip: 'Selly dołączy / wyśle klientowi ofertę w PDF (zaznacza „ofertę w PDF” w formularzu Selly)' },
    ],
  },
  labels: {
    nazwa_oferty: 'Nazwa oferty', status_id: 'Status oferty', opiekun_id: 'Opiekun oferty', notatki_adn: 'Notatki wewnętrzne', notatki_klienta: 'Notatki dla klienta',
    reason_reject_id: 'Powód odrzucenia', reason_reject_text: 'Opis powodu odrzucenia', email: 'E-mail klienta', telefon: 'Telefon klienta', imie: 'Imię', nazwisko: 'Nazwisko', firma: 'Firma',
    adres: 'Adres', kod_pocztowy: 'Kod pocztowy', miasto: 'Miejscowość', nip: 'NIP',
  },
  labelOf: f => { const m = ITEM.exec(f.name); return m ? ITEM_NAMES[m[1]] + ' — pozycja ' + m[2] : null; },
  fieldTips: {
    email: 'Adres, na który Selly wyśle ofertę, gdy świadomie użyjesz „Wyślij ofertę do klienta”. Tworzenie oferty niczego nie wysyła.',
    status_id: 'Zmiana statusu może w Selly uruchomić powiadomienie klienta',
    nazwa_oferty: 'Nazwa widoczna na ofercie',
  },
  advanced: [ITEM, 'firma', 'adres', 'kod_pocztowy', 'miasto', 'nip', 'reason_reject_id', 'reason_reject_text'],
  advancedTitle: 'Pozycje oferty, dane firmy i powód odrzucenia',
  headerTips: {
    'Nr i status': 'Numer oferty i jej aktualny status (szkic, oczekuje na akceptację, zaakceptowana, odrzucona…)',
    'Produkty': 'Pozycje zawarte w ofercie',
    'Wartość': 'Wartość oferty (brutto) wg Selly',
  },
});
