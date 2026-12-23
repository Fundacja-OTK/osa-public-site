// Reklamacje (Selly ?a=reklamacje) — lista (core/listView.js) i karta (sprawyKarta.js) na sesji Selly użytkownika (sprawy.js, docs/selly-embed.md):
// status, pracownik, RMA, uwagi, komentarz i list od reklamującego do historii, załączniki (pobranie), dodawanie i usuwanie (administrator).
// Zdarzenia wszystkich reklamacji (podgląd) i słownik statusów — eksporty `zdarzenia`, `statusy`.
import { createNative } from './sellyNative.js?v=5199cdb5';
import { createSettings } from './sellyNativeSettings.js?v=5199cdb5';
import { createCases } from './sprawy.js?v=5199cdb5';

const LINKS = [
  { href: '#/reklamacje', label: 'Reklamacje', tip: 'Lista reklamacji' },
  { href: '#/reklamacje-zdarzenia', label: 'Zdarzenia', tip: 'Historia zdarzeń wszystkich reklamacji (kto, kiedy, co zmienił; czy wysłano list)' },
  { href: '#/reklamacje-statusy', label: 'Statusy', tip: 'Słownik statusów reklamacji z Selly: nazwy, kolory, szablony listów' },
];
const others = id => LINKS.filter(l => l.href !== '#/' + id);

export default createCases({
  id: 'reklamacje', p: 'rk', title: 'Reklamacje', noun: ['reklamacja', 'reklamacje', 'reklamacji'], a: 'reklamacje', recordRoute: 'reklamacje.edycja', statusLabel: 'Status reklamacji',
  intro: 'Reklamacje na żywo z Selly. Kliknij numer, żeby zobaczyć kartę: następny krok, dane, historię i załączniki. Zmiany zapisujesz z podglądem — e-mail do klienta z panelu nie wychodzi.',
  numberLabel: 'Reklamacja', numberTip: 'Dane reklamacji z Selly (numer, RMA) — kliknij, aby otworzyć kartę w panelu',
  searchPlaceholder: 'Szukaj: numer, produkt, zamówienie, klient…',
  heads: [['date', /^Data/i], ['number', /^Dane reklamacji/i], ['product', /^Produkt/i], ['order', /^Zam/i], ['client', /^Klient/i], ['status', /^Status/i]],
  columns: ['number', 'date', 'product', 'order', 'client', 'status'],
  server: [
    { key: 'nr', param: 'rn', label: 'Numer reklamacji', tip: 'Szuka w Selly po numerze reklamacji (wszystkie strony)' },
    { key: 'zam', param: 'nz', label: 'Numer zamówienia', tip: 'Szuka w Selly po numerze zamówienia, np. 12/2026' },
    { key: 'sn', param: 'ns', label: 'Numer seryjny', tip: 'Szuka w Selly po numerze seryjnym produktu' },
    { key: 'nazwisko', param: 'nazwisko', label: 'Nazwisko klienta', tip: 'Szuka w Selly po nazwisku reklamującego', mem: true },
    { key: 'prac', param: 'pkid', label: 'Pracownik', tip: 'Tylko reklamacje przypisane do tego pracownika', select: true },
  ],
  steps: [
    { when: /nowa/, text: 'Sprawdź zgłoszenie i przyjmij reklamację — albo odrzuć ją, jeśli nie spełnia warunków.', to: /przyjet/ },
    { when: /przyjet/, text: 'Zacznij obsługę: przypisz pracownika, wpisz RMA serwisu i ustaw „w trakcie realizacji”.', to: /trakcie/ },
    { when: /trakcie/, text: 'Po naprawie lub wymianie wpisz opis naprawy i zakończ reklamację (albo „zwrócić pieniądze”).', to: /zakoncz/ },
    { when: /zwrocic/, text: 'Oddaj klientowi pieniądze, potem zakończ reklamację.', to: /zakoncz/ },
    { when: /zakoncz|odrzuc|anul/, text: 'Reklamacja zamknięta — nic więcej nie trzeba robić.' },
  ],
  links: [
    { href: '#/reklamacje-zdarzenia', label: 'Zdarzenia', tip: 'Historia zdarzeń wszystkich reklamacji (kto, kiedy, co zmienił; czy wysłano list)' },
    { href: '#/reklamacje-statusy', label: 'Statusy', tip: 'Słownik statusów reklamacji z Selly: nazwy, kolory, szablony listów' },
  ],
  create: { label: '+ Dodaj reklamację', title: 'Nowa reklamacja', tip: 'Otwiera pusty formularz reklamacji z Selly; przed wysłaniem pokażemy podsumowanie (bez e-maila do klienta)' },
  card: {
    title: id => 'Reklamacja nr ' + id,
    write: 'zwroty',   // zapis, dodawanie i załączniki — z prawem zmian w „Zwrotach” (serwer: writePerm w shared/native/sprzedaz.js)
    removeTitle: 'Usunąć reklamację?',
    events: ['komentarz_mail', 'list_od_reklamujacego', 'list_data_otrzymania', 'list_tresc'],
    letter: { check: 'list_od_reklamujacego', date: 'list_data_otrzymania', body: 'list_tresc' },
    files: true, upload: true, attach: true,
    labels: {
      user_id: 'ID klienta', produkt: 'Produkt', numer_seryjny: 'Numer seryjny', producent_id: 'Producent', zamowienie_numer: 'Numer zamówienia',
      status_id: 'Status reklamacji', odbior_id: 'Sposób odbioru po reklamacji', numer_rma: 'RMA serwisu', pracownik_id: 'Przypisany pracownik',
      wyposazenie: 'Wyposażenie', opis_naprawy: 'Opis naprawy', uwagi: 'Uwagi wewnętrzne', data_przypomnienia: 'Data przypomnienia',
    },
    tips: {
      user_id: 'Numer (ID) konta klienta w Selly — zostaw puste, jeśli reklamujący nie ma konta',
      zamowienie_numer: 'Numer zamówienia, którego dotyczy reklamacja (np. 12/2026)',
      status_id: 'Zmiana statusu może w Selly wysłać klientowi automatyczne powiadomienie (jeśli status ma szablon listu)',
      uwagi: 'Notatka widoczna tylko dla obsługi sklepu',
      numer_rma: 'Numer zgłoszenia w serwisie producenta',
      data_przypomnienia: 'Kiedy Selly ma przypomnieć o tej reklamacji',
    },
    advanced: ['wyposazenie', 'opis_naprawy', 'data_przypomnienia'], advancedTitle: 'Naprawa, wyposażenie, przypomnienie',
    facts: (F, x) => [
      ['Produkt', (F('produkt') || {}).value, 'Reklamowany produkt'],
      ['Zamówienie', x.orderA, 'Zamówienie, którego dotyczy reklamacja — link otwiera je w panelu OSA'],
      ['Klient', x.clientA, 'Konto reklamującego w Selly'],
      ['Pracownik', x.shown(F('pracownik_id')), 'Kto prowadzi reklamację'],
      ['RMA serwisu', (F('numer_rma') || {}).value, 'Numer zgłoszenia w serwisie'],
      ['Odbiór', x.shown(F('odbior_id')), 'Jak klient odbierze towar po reklamacji'],
    ],
    info: F => [['Numer seryjny', (F('numer_seryjny') || {}).value], ['Producent', ((F('producent_id') || {}).options || []).filter(o => o.value && o.value === (F('producent_id') || {}).value).map(o => o.text)[0]]],
  },
});

export const zdarzenia = createNative({
  id: 'reklamacje-zdarzenia', title: 'Reklamacje — zdarzenia', screen: 'reklamacje-zdarzenia', a: 'reklamacje.zdarzenia', noun: 'zdarzenia',
  recordTitle: id => 'Zdarzenie ' + id, links: others('reklamacje-zdarzenia'),
  headerTips: {
    'Data zdarzenia': 'Kiedy zdarzenie zostało zapisane w Selly',
    'Numer reklamacji': 'Reklamacja, której dotyczy zdarzenie',
    'Osoba': 'Kto wykonał czynność (pracownik albo klient)',
    'Opis': 'Co się wydarzyło: wpisanie, korespondencja, zmiana danych, komentarz…',
    'Wysłano list': 'Czy Selly wysłało przy tym e-mail do reklamującego',
  },
});

export const statusy = createSettings({ id: 'reklamacje-statusy', title: 'Statusy reklamacji', screen: 'reklamacje-statusy', a: 'reklamacje.statusy',
  intro: 'Statusy, przez które przechodzi reklamacja, z kolorami i szablonami listów. Nazwy, kolory i szablony zmienisz tu; usuwanie statusów — w Selly.', links: others('reklamacje-statusy') });
