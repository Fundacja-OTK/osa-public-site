// Zwroty (Selly ?a=zwroty) — lista (core/listView.js) i karta (sprawyKarta.js) na sesji Selly użytkownika (sprawy.js): status, uwagi, kwota, pozycje,
// komentarz do historii (podgląd → potwierdzenie → zapis; e-mail, etykieta i formularz zwrotu nie są wysyłane), dodawanie pozycji i załączników, usuwanie (administrator).
// API Selly podaje zwroty tylko do odczytu (bez pozycji i nazw statusów) — dawny widok z API zostaje pod #/zwroty (bez pozycji menu).
// Zdarzenia wszystkich zwrotów (podgląd) i słownik statusów — eksporty `zdarzenia`, `statusy`.
import { createNative } from './sellyNative.js?v=ecf6eeb6';
import { createSettings } from './sellyNativeSettings.js?v=ecf6eeb6';
import { createCases } from './sprawy.js?v=ecf6eeb6';

const LINKS = [
  { href: '#/zwroty-obsluga', label: 'Zwroty', tip: 'Lista zwrotów' },
  { href: '#/zwroty-zdarzenia', label: 'Zdarzenia', tip: 'Historia zdarzeń wszystkich zwrotów (kto, kiedy, co zmienił; czy wysłano list)' },
  { href: '#/zwroty-statusy', label: 'Statusy', tip: 'Słownik statusów zwrotów z Selly: nazwy, kolory, szablony listów; usuwanie (administrator)' },
];
const others = id => LINKS.filter(l => l.href !== '#/' + id);

const money = v => (/^\d+([.,]\d+)?$/.test(String(v || '').trim()) ? Number(String(v).replace(',', '.')).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' zł' : v);

export default createCases({
  id: 'zwroty-obsluga', p: 'zw', title: 'Zwroty', noun: ['zwrot', 'zwroty', 'zwrotów'], a: 'zwroty', recordRoute: 'zwroty.edycja', statusLabel: 'Status zwrotu',
  intro: 'Zwroty zgłoszone w sklepie, na żywo z Selly. Kliknij numer, żeby zobaczyć pozycje, historię i następny krok. Status zmienisz z podglądem zmian — e-mail do klienta z panelu nie wychodzi.',
  numberLabel: 'Numer zwrotu', numberTip: 'Numer zwrotu i kod kreskowy z formularza — kliknij, aby otworzyć kartę w panelu',
  searchPlaceholder: 'Szukaj: numer, klient, produkt…',
  heads: [['date', /^Data/i], ['number', /^Numer zwrotu/i], ['client', /^Klient/i], ['products', /^Produkty/i], ['status', /^Status/i]],
  columns: ['number', 'date', 'client', 'products', 'status'],
  server: [
    { key: 'nr', param: 'zn', label: 'Numer zwrotu', tip: 'Szuka w Selly po numerze zwrotu (wszystkie strony)' },
    { key: 'kod', param: 'zk', label: 'Kod kreskowy', tip: 'Szuka w Selly po kodzie kreskowym z formularza zwrotu' },
    { key: 'nazwisko', param: 'nazwisko', label: 'Nazwisko klienta', tip: 'Szuka w Selly po nazwisku zgłaszającego', mem: true },
    { key: 'email', param: 'email', label: 'E-mail klienta', tip: 'Szuka w Selly po adresie e-mail zgłaszającego', mem: true },
  ],
  steps: [
    { when: /nowy/, text: 'Sprawdź zgłoszenie (pozycje, kwotę i zamówienie) i przyjmij zwrot — albo zmień status na „zwrot anulowany”, jeśli nie spełnia warunków.', to: /przyjet/ },
    { when: /przyjet/, text: 'Czekaj na paczkę. Po odebraniu sprawdź towar i oznacz zwrot jako zrealizowany.', to: /zrealiz/ },
    { when: /zrealiz/, text: 'Towar wrócił. Jeśli trzeba oddać pieniądze — ustaw „Zwrócić środki”.', to: /zwrocic/ },
    { when: /zwrocic/, text: 'Przelej kwotę zwrotu na konto z karty (Pozostałe dane), potem oznacz „Zwrócono pieniądze”.', to: /zwrocono/ },
    { when: /zwrocono/, text: 'Pieniądze oddane — zamknij zwrot.', to: /zakoncz/ },
    { when: /zakoncz|anul/, text: 'Zwrot zamknięty — nic więcej nie trzeba robić.' },
  ],
  links: [
    { href: '#/zwroty-zdarzenia', label: 'Zdarzenia', tip: 'Historia zdarzeń wszystkich zwrotów (kto, kiedy, co zmienił; czy wysłano list)' },
    { href: '#/zwroty-statusy', label: 'Statusy', tip: 'Słownik statusów zwrotów z Selly: nazwy, kolory, szablony listów; usuwanie (administrator)' },
  ],
  card: {
    title: id => 'Zwrot nr ' + id,
    removeTitle: 'Usunąć zwrot?',
    events: ['komentarz_mail'],
    files: true,
    // dodawanie pozycji i załączników (Worker returns:itemAdd / returns:fileAdd, sprawyDodaj.js); historia zdarzeń rozwinięta na karcie (osobny ekran „Zdarzenia” zostaje jako widok wszystkich zwrotów)
    addItem: true, attach: true, histOpen: true, write: 'zwroty',
    mailNote: 'etykieta i formularz zwrotu też nie',
    labels: { status_id: 'Status zwrotu', uwagi: 'Uwagi wewnętrzne', kwota_zwrotu: 'Kwota zwrotu' },
    tips: {
      status_id: 'Zmiana statusu może w Selly wysłać klientowi automatyczne powiadomienie (jeśli status ma szablon listu)',
      uwagi: 'Notatka widoczna tylko dla obsługi sklepu',
      kwota_zwrotu: 'Ile oddajemy klientowi (np. 129.99) — pole wysokiego ryzyka, zapis pokaże okno ostrzegawcze',
    },
    advanced: ['kwota_zwrotu'], advancedTitle: 'Kwota zwrotu',
    facts: (F, x) => [
      ['Zamówienie', x.orderA, 'Zamówienie, którego dotyczy zwrot — link otwiera je w panelu OSA'],
      ['Kwota zwrotu', money((F('kwota_zwrotu') || {}).value), 'Ile trzeba oddać klientowi'],
      ['Zgłaszający', x.clientA, 'Konto klienta w Selly'],
      ['Pozycje', x.posCount ? String(x.posCount) : null, 'Ile produktów obejmuje zwrot (szczegóły niżej)'],
    ],
    info: F => [['Numer konta do zwrotu', (F('numer_konta') || {}).value], ['ID zgłaszającego', (F('user_id') || {}).value]],
  },
});

export const zdarzenia = createNative({
  id: 'zwroty-zdarzenia', title: 'Zwroty — zdarzenia', screen: 'zwroty-zdarzenia', a: 'zwroty.zdarzenia', noun: 'zdarzenia',
  recordTitle: id => 'Zdarzenie ' + id, links: others('zwroty-zdarzenia'),
  headerTips: {
    'Data zdarzenia': 'Kiedy zdarzenie zostało zapisane w Selly',
    'Numer zwrotu': 'Zwrot, którego dotyczy zdarzenie',
    'Osoba': 'Kto wykonał czynność (pracownik albo klient)',
    'Opis': 'Co się wydarzyło: formularz zwrotu, korespondencja, zmiana danych, komentarz…',
    'Wysłano list': 'Czy Selly wysłało przy tym e-mail do klienta',
  },
});

export const statusy = createSettings({ id: 'zwroty-statusy', title: 'Statusy zwrotów', screen: 'zwroty-statusy', a: 'zwroty.statusy',
  intro: 'Statusy, przez które przechodzi zwrot, z kolorami i szablonami listów. Nazwy, kolory i szablony zmienisz tu; usunąć status może administrator.', rowRemove: { noun: 'status' }, links: others('zwroty-statusy') });
