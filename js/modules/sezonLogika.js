// „Sezon” — czysta logika widoku (bez DOM): opisy pozycji listy przed sezonem, stan rozszerzenia, wiersze podsumowania / CSV.
// Serwer: panel/worker/src/modules/season.js (season:get, season:summary, season:mark, season:close). Testy: tests/unit/sezon.test.js.

/** Wersja rozszerzenia OSA w repo (extension/manifest.json) — test jednostkowy pilnuje zgodności; podbij razem z manifestem. */
export const EXT_VERSION = '0.3.2';

const pad = n => String(n).padStart(2, '0');
export const nf = n => Number(n || 0).toLocaleString('pl-PL');
export const zl = v => Number(v || 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const plDate = iso => (iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '');
/** Chwila (ms) → „dd.mm.rrrr gg:mm” w czasie sklepu. */
export function plTime(ms) {
  if (!ms) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return p.day + '.' + p.month + '.' + p.year + ' ' + p.hour + ':' + p.minute;
}
/** Sezon S = orszaki 6 stycznia roku S, sprzedaż od 1 września S−1 (jak serwer). */
export const currentSeason = today => (Number(today.slice(5, 7)) >= 9 ? Number(today.slice(0, 4)) + 1 : Number(today.slice(0, 4)));
export const seasonLabel = s => 'Sezon ' + s + ' (IX ' + (s - 1) + ' – VIII ' + s + ')';
/** Sezony do wyboru: następny, bieżący i 4 wcześniejsze. */
export const seasonChoices = today => { const c = currentSeason(today); return [c + 1, c, c - 1, c - 2, c - 3, c - 4]; };

/** Porównanie wersji „1.2.3”: < 0, 0, > 0. */
export function cmpVer(a, b) {
  const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
  return 0;
}

const TEST_NAMES = { product: 'produkt 9002', order: 'zamówienie 261/2022', coupon: 'kupon TEST3', client: 'klient „Test Test”' };

/**
 * Pozycja automatyczna z serwera → { id, state, label, text, tip, href }. browserExt — wersja rozszerzenia w tej przeglądarce
 * (atrybut data-osa-ext strony; '' = brak). state: ok | warn | bad.
 */
export function autoItem(a, browserExt) {
  const x = { id: a.id, state: a.state };
  switch (a.id) {
    case 'sync': return { ...x, label: 'Kopia danych w panelu aktualna', href: '#/straznik-selly',
      text: a.ms ? 'ostatnia synchronizacja z Selly: ' + plTime(a.ms) : 'brak udanej synchronizacji',
      tip: 'Panel trzyma kopię zamówień z Selly i odświeża ją co kilka minut. Starsza niż 15 minut = synchronizacja stoi (sprawdź alarmy i Strażnika Selly).' };
    case 'priceSwitch': return { ...x, label: 'Przełączanie cen okresów włączone', href: '#/ustalanie-cen',
      text: a.state === 'ok' ? 'panel sam przełączy ceny w dniu startu okresu' : (a.why || 'wyłączone'),
      tip: 'Automat panelu, który w dniu startu okresu (Przedszczyt, Szczyt, Wyprzedaż…) wpisuje w Selly ceny z planu. Tylko odczyt stanu — zmiana w Ustalaniu cen.' };
    case 'priceCalendar': return { ...x, label: 'Kalendarz okresów cen ustawiony', href: '#/ustalanie-cen',
      text: !a.n ? 'żaden produkt nie ma zatwierdzonego planu okresów („Zapisz ceny w Selly” w Ustalaniu cen)'
        : nf(a.n) + ' produktów z planem okresów' + (a.nextMs ? ', najbliższa zmiana ' + plTime(a.nextMs).slice(0, 10) : ', brak zmiany okresu w ciągu roku') + (a.broken ? ', uszkodzone plany: ' + nf(a.broken) : ''),
      tip: 'Produkty z włączonymi zmianami cen wg kalendarza i datą najbliższej zmiany okresu (z zatwierdzonych planów; bez zapytań do Selly).' };
    case 'pickup': return { ...x, label: 'Godziny odbioru kuriera ustawione', href: '#/przesylki',
      text: a.n ? 'ustawione dla ' + nf(a.n) + ' przewoźników' : 'nie ustawiono (Przesyłki → ustawienia → godzina odbioru)',
      tip: 'Godzina, o której kurier odbiera paczki — panel liczy z niej, ile czasu zostało na nadanie (zegar w Przesyłkach i na Pulpicie).' };
    case 'orderChecks': return { ...x, label: '„Sprawdź przed nadaniem” — reguły włączone', href: '#/przesylki',
      text: 'włączone ' + nf(a.n) + ' z ' + nf(a.of) + (a.off ? ' — wyłączone: ' + nf(a.off) : ''),
      tip: 'Ostrzeżenia przed nadaniem (dubel, kod pocztowy, telefon, paczkomat, licencja bez danych…). W szczycie najlepiej mieć włączone wszystkie.' };
    case 'alerts': return { ...x, label: 'Alarmy działają', href: '#/zgloszenia-osa',
      text: !a.ms ? 'ocena stanu jeszcze się nie odbyła' : a.mailFail ? 'ostatni e-mail z alarmem nie wyszedł (ocena: ' + plTime(a.ms) + ')'
        : 'ocena stanu ' + plTime(a.ms) + (a.issues ? ', otwarte problemy: ' + nf(a.issues) : ', bez problemów'),
      tip: 'Serwer co 10 minut ocenia stan panelu (synchronizacja, baza, błędy) i wysyła e-mail przy problemie. Starsza ocena niż 2 h = cron albo alarmy nie działają.' };
    case 'testRecords': {
      const f = a.found || {}, miss = Object.keys(TEST_NAMES).filter(k => !f[k]).map(k => TEST_NAMES[k]);
      return { ...x, label: 'Rekordy testowe znalezione', href: '#/weryfikacja',
        text: miss.length ? 'brak w kopii panelu: ' + miss.join(', ') + (!f.coupon && !a.couponsKnown ? ' (lista kuponów jeszcze nie pobrana — otwórz raport voucherów)' : '') : 'wszystkie 4 są w kopii panelu',
        tip: 'Rekordy, na których Centrum weryfikacji sprawdza zapisy panelu bez ryzyka dla prawdziwych klientów: produkt 9002, zamówienie 261/2022, kupon TEST3, klient „Test Test”.' };
    }
    case 'extension': {
      const st = !browserExt ? 'warn' : cmpVer(browserExt, EXT_VERSION) >= 0 ? 'ok' : 'bad';
      return { ...x, state: st, label: 'Rozszerzenie OSA w aktualnej wersji', href: '#/selly-zmiany',
        text: (browserExt ? 'w tej przeglądarce v' + browserExt : 'nie wykryto w tej przeglądarce') + ', aktualna v' + EXT_VERSION + (a.version ? '; ostatnio zgłoszone v' + a.version + (a.ms ? ' (' + plTime(a.ms).slice(0, 10) + ')' : '') : ''),
        tip: 'Rozszerzenie wykrywa zmiany w Selly i obsługuje statusy przesyłek. Starsza wersja = zaktualizuj je na komputerach, na których się pakuje.' };
    }
    default: return { ...x, label: a.id, text: '', tip: '', href: '' };
  }
}

/** Pozycje ręczne (id = MANUAL_IDS serwera): nazwa i podpowiedź. */
export const MANUAL = {
  stock: ['Stany magazynowe sprawdzone', 'Spis z natury albo porównanie stanów w Magazynach z rzeczywistością przed pierwszym szczytem'],
  products: ['Produkty nowego rocznika w sklepie', 'Nowe produkty (śpiewniki, licencje na nowy rok) dodane, widoczne i z poprawnymi cenami'],
  coupons: ['Kupony sezonowe ustawione', 'Daty ważności i kwoty kuponów na ten sezon (i wyłączone stare)'],
  couriers: ['Przewoźnicy i SpeedMail potwierdzeni', 'Umowy, odbiory i dosyłki do SpeedMail na szczyt potwierdzone'],
  packaging: ['Materiały do pakowania zamówione', 'Kartony, koperty, taśma i etykiety na cały szczyt'],
  people: ['Grafik pakowania na szczyt', 'Kto pakuje i w które dni w okresie największej liczby zamówień'],
  payments: ['Płatności online przetestowane', 'Zamówienie testowe opłacone każdą bramką płatności dostępną w sklepie'],
  texts: ['Teksty sklepu zaktualizowane', 'Terminy wysyłki przed 6 stycznia, regulamin, strona główna, komunikaty w koszyku'],
  contacts: ['Kontakty na szczyt spisane', 'Telefony do przewoźników, SpeedMail, drukarni i wsparcia Selly w jednym miejscu'],
};

/** Skąd kwota w migawce sprzed 23.12.2026 (bez odjętych rabatów): przeliczona albo zostawiona „po staremu”. */
export function grossNote(s) {
  if (s && s.basis === 'old') return 'Liczone po staremu: migawka nie ma odjętych rabatów i kuponów, a kopia panelu zmieniła się od jej zapisania, więc nie da się jej przeliczyć. Nie porównuj jej wprost z nowymi liczbami. ';
  if (s && s.basis === 'recalc') return 'Przeliczone po nowemu: w migawce zapisano ' + zl(s.grossSaved) + ' zł bez odjętych rabatów i kuponów. ';
  return '';
}

/** Liczby sezonu → wiersze [etykieta, wartość, podpowiedź]. snap — migawka z archiwum (opcjonalnie: druga kolumna). */
export function summaryRows(s) {
  if (!s) return [];
  return [
    ['Zamówienia', nf(s.orders), 'Zamówienia złożone w okresie sezonu, bez anulowanych i odrzuconych (jak raporty sprzedaży). To sezon sprzedaży: od 1 września; raport dla zarządu i lista klientów liczą sezon licencji od 1 lipca, dlatego mają inne liczby'],
    ['Przychód brutto', zl(s.gross) + ' zł' + (s.basis === 'old' ? ' (liczone po staremu)' : ''), grossNote(s) + 'Suma wartości tych zamówień (brutto, po rabatach i kuponach, z dostawą) z kopii panelu. Zwroty i nieopłacone są wliczone.'],
    ['Anulowane', nf(s.cancelled), 'Zamówienia w statusach „anulowane” / „odrzucone” — poza liczbami powyżej'],
    ['Licencje', nf(s.licences) + ' szt.', 'Sztuki pozycji z kodem produktu licencyjnego (lista produktów licencji w raporcie licencji), bez anulowanych zamówień. To sztuki, a nie orszaki — liczbę orszaków pokazuje raport licencji'],
    ['Licencje na rok ' + s.season, nf(s.licencesYear) + ' szt.', 'Z tego licencje przypisane do roku ' + s.season + ' (orszaki 6 stycznia ' + s.season + ')'],
    ['Zamówienia w statusach „zwrot”', nf(s.returnOrders), 'Zamówienia sezonu, które są teraz w statusie z „zwrot” w nazwie'],
    ['Zwroty pieniędzy', nf(s.refunds) + ' (' + zl((s.refundsGr || 0) / 100) + ' zł)', 'Zwroty odhaczone w Wpłatach („Do zwrotu klientowi”) w okresie sezonu, bez cofniętych'],
  ];
}

/** CSV: same liczby (bez danych klientów). live — liczby bieżące, snap — migawka sezonu (albo null). */
export function csvRows(live, snap) {
  const base = live || snap;
  if (!base) return [];
  const L = summaryRows(live), Sn = summaryRows(snap);
  const head = ['Pozycja', ...(live ? ['Teraz (z kopii panelu)'] : []), ...(snap ? ['Migawka ' + plTime(snap.ms)] : [])];
  const rows = (L.length ? L : Sn).map((r, i) => [r[0], ...(live ? [L[i][1]] : []), ...(snap ? [Sn[i][1]] : [])]);
  return [[seasonLabel(base.season)], ['Okres', plDate(base.from) + ' – ' + plDate(base.until || base.to)], head, ...rows];
}

/** Postęp listy: ile pozycji gotowych (auto: ok; ręczne: odhaczone) z ilu. */
export function progress(auto, manual) {
  const done = auto.filter(a => a.state === 'ok').length + manual.filter(m => m.done).length;
  return { done, all: auto.length + manual.length };
}
