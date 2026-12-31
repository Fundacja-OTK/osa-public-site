// Treści (CMS) — natywne ekrany Selly z jednego pliku: strony, aktualności, menu, bloki HTML, formularze online, przekierowania SEO, gwarancje, opisy zaawansowane.
// Lista + karta rekordu na sesji zalogowanego użytkownika (docs/selly-embed.md, docs/auth.md); zapis tylko z allowlisty pól (extension/lib/sellyNative.js, blok „treści (CMS)”).
// Treść HTML stron, bloków i nowych aktualności: edytor kodu + podgląd oczyszczony (tresciEdytor.js); do Selly idzie dokładnie wpisany tekst.
// Aktualności: dodawanie, edycja i „Wycofaj dziś” (karta „uczona” przez administratora). Formularze online i odpowiedzi z formularza rejestracji — tylko podgląd
// (dane klientów: serwer wymaga dostępu do sekcji „Klienci”). Kategorie i tagi bloga: dodawanie, edycja (karta = formularz Selly z numerem wpisu), usuwanie — administrator. Komentarze bloga: zatwierdź / odrzuć przyciskami, które Selly pokazuje w wierszu (native:act), usuwanie — administrator.
// Treść użytkowników (komentarze, odpowiedzi) trafia do strony wyłącznie jako tekst (el / textContent w sellyNative.js).
import { createNative } from './sellyNative.js?v=e1beff35';

export const screens = {
  cms: createNative({
    id: 'cms', title: 'Strony informacyjne', screen: 'cms', a: 'cms', recordRoute: 'cms.page', noun: 'strony', urlText: ['n'],
    recordTitle: id => 'Strona nr ' + id,
    create: { title: 'Nowa strona', label: 'Dodaj stronę', tip: 'Dodaje stronę informacyjną w Selly. Zaznacz „Strona wyświetlana”, jeśli ma być od razu widoczna w sklepie.' },
    labels: { page: 'Nazwa strony', html_title: 'Tytuł (title)', page_h1: 'Nagłówek H1', page_htaccess: 'Adres (URL) strony', html_description: 'Opis dla wyszukiwarek (description)', html_keywords: 'Słowa kluczowe (keywords)',
      meta_noindex: 'Ukryj przed wyszukiwarkami (noindex)', template: 'Szablon', display: 'Strona wyświetlana', html_editor: 'Uruchamiaj edytor HTML przy edycji', for_logged_only: 'Dostępna dla', html_body: 'Treść strony' },
    fieldTips: { meta_noindex: 'Dodaje znacznik noindex — wyszukiwarki nie pokażą tej strony', display: 'Czy strona jest widoczna w sklepie', for_logged_only: 'Czy stronę widzą wszyscy, czy tylko zalogowani klienci', page_htaccess: 'Końcówka adresu strony w sklepie — zmiana zmienia link',
      html_editor: 'Tylko wygoda w Selly (edytor wizualny przy edycji w Selly) — nie zmienia wyglądu sklepu', template: 'Plik szablonu strony w Selly (puste = domyślny)' },
    advanced: ['html_title', 'page_h1', 'page_htaccess', 'html_description', 'html_keywords', 'meta_noindex', 'template', 'html_editor'],
    advancedTitle: 'SEO, adres i szablon strony',
    headerTips: { 'Id': 'Numer strony w Selly', 'Nazwa strony': 'Nazwa strony informacyjnej', 'Podgląd': 'Link do strony w sklepie', 'Wyświetlanie': 'Czy strona jest widoczna w sklepie', 'Zmodyfikowano': 'Data ostatniej zmiany', 'Działanie': 'Dostępne czynności w Selly' },
  }),
  aktualnosci: createNative({
    id: 'aktualnosci', title: 'Aktualności', screen: 'aktualnosci', a: 'news', recordRoute: 'news.update', idParam: 'news', noun: 'aktualności',
    // „Wycofaj” = data wycofania na dziś (ten sam zapis co edycja, z podsumowaniem do potwierdzenia); nic nie jest usuwane
    quick: d => {
      const f = n => d.fields.find(x => x.name === n && x.editable);
      const dd = f('wycofanieDzien'), mm = f('wycofanieMiesiac'), yy = f('wycofanieRok');
      if (!dd || !mm || !yy) return [];
      const t = new Date(), pick = (fld, n) => { const o = (fld.options || []).find(x => Number(x.value) === n); return o ? o.value : String(n); };
      const ch = { wycofanieDzien: pick(dd, t.getDate()), wycofanieMiesiac: pick(mm, t.getMonth() + 1), wycofanieRok: String(t.getFullYear()) };
      const bk = f('wycofanieBrak'); if (bk) ch.wycofanieBrak = '';
      return [{ key: 'withdraw', label: 'Wycofaj dziś', tip: 'Ustawia datę wycofania na dziś — aktualność przestaje być widoczna w sklepie (nic nie jest usuwane; datę możesz zmienić w edycji)', changes: ch }];
    },
    remove: { title: 'Usunąć aktualność?', tip: 'Usuwa ten wpis z Selly (tylko administrator, po potwierdzeniu)', body: id => 'Wpis nr ' + id + ' zniknie z Selly. Tego nie da się cofnąć z panelu.' },
    recordTitle: id => 'Aktualność ' + id,
    create: { title: 'Nowa aktualność', label: 'Dodaj aktualność', tip: 'Dodaje aktualność w Selly. Zdjęcie dodasz potem w Selly.' },
    labels: { tytul: 'Tytuł', skrot: 'Krótki opis (zajawka)', tresc: 'Treść aktualności', publikacjaDzien: 'Publikacja — dzień', publikacjaMiesiac: 'Publikacja — miesiąc', publikacjaRok: 'Publikacja — rok',
      wycofanieDzien: 'Wycofanie — dzień', wycofanieMiesiac: 'Wycofanie — miesiąc', wycofanieRok: 'Wycofanie — rok', wycofanieBrak: 'Bez daty wycofania' },
    labelOf: f => /^wyswietlanie_\d+$/.test(f.name) ? 'Pokaż w: ' + (f.label || 'sklep ' + f.name.slice(13)) : '',
    fieldTips: { skrot: 'Krótki tekst widoczny na liście aktualności', wycofanieBrak: 'Zaznaczone = aktualność nie zniknie sama (data wycofania jest pomijana)', publikacjaRok: 'Rok publikacji, np. 2026' },
    advanced: ['publikacjaDzien', 'publikacjaMiesiac', 'publikacjaRok', 'wycofanieDzien', 'wycofanieMiesiac', 'wycofanieRok', 'wycofanieBrak'],
    advancedTitle: 'Daty publikacji i wycofania (domyślne z Selly)',
    headerTips: { 'Id': 'Numer aktualności', 'Data publikacji': 'Od kiedy aktualność jest widoczna', 'Data wycofania': 'Do kiedy jest widoczna (puste = bez końca)', 'Status *': 'Widoczna albo wycofana', 'Autor': 'Kto dodał aktualność', 'Działanie': 'Dostępne czynności w Selly' },
  }),
  'menu-ed': createNative({
    id: 'menu-ed', title: 'Edytor menu', screen: 'menu-ed', a: 'menu.main', recordRoute: 'menu.record', noun: 'menu',
    remove: { title: 'Usunąć menu?', tip: 'Usuwa ten wpis z Selly (tylko administrator, po potwierdzeniu)', body: id => 'Menu nr ' + id + ' zniknie z Selly. Tego nie da się cofnąć z panelu.' },
    recordTitle: id => 'Menu nr ' + id,
    create: { title: 'Nowe menu', label: 'Dodaj menu', tip: 'Dodaje puste menu w Selly (po potwierdzeniu). Pozycje menu dodasz w Selly.' },
    labels: { name: 'Nazwa menu', tag: 'Zmienna w szablonach', status_id: 'Wyświetlanie', shop_id: 'Sklep' },
    fieldTips: { tag: 'Nazwa zmiennej, którą szablon sklepu zamienia na menu — zmiana może wyłączyć menu w szablonie', status_id: 'Włączone menu jest widoczne w sklepie' },
    headerTips: { 'Nazwa': 'Nazwa menu', 'Zmienna w szablonach': 'Nazwa zmiennej, którą szablon sklepu wstawia w tym miejscu', 'Wyświetlanie': 'Czy menu jest włączone' },
  }),
  bloki: createNative({
    id: 'bloki', title: 'Bloki HTML', screen: 'bloki', a: 'znaczniki', recordRoute: 'znaczniki.edycja', noun: 'bloku', urlText: ['t'],
    recordTitle: id => 'Blok nr ' + id,
    create: { title: 'Nowy blok HTML', label: 'Dodaj blok', tip: 'Dodaje blok HTML w Selly. W sklepie pojawi się dopiero, gdy szablon albo strona użyje jego znacznika.' },
    labels: { znacznik: 'Znacznik', sklep_id: 'Sklep', opis: 'Opis bloku', tresc: 'Treść bloku', status_aktywny: 'Blok widoczny na stronie', status_edytor: 'Uruchamiaj edytor HTML przy edycji' },
    fieldTips: { znacznik: 'Nazwa, którą szablon sklepu zamienia na treść bloku. Ustalasz ją tylko przy dodawaniu', status_aktywny: 'Gdy odznaczone, blok znika ze sklepu', status_edytor: 'Tylko wygoda w Selly — nie zmienia wyglądu sklepu' },
    advanced: ['status_edytor'],
    headerTips: { 'Znacznik': 'Nazwa znacznika, którą szablon sklepu zamienia na treść bloku', 'Opis': 'Do czego służy blok', 'Widoczny': 'Czy blok jest włączony w sklepie', 'Zmodyfikowano': 'Data ostatniej zmiany', 'Działanie': 'Dostępne czynności w Selly' },
  }),
  formularze: createNative({
    id: 'formularze', title: 'Formularze online', screen: 'formularze', a: 'form.lista', recordRoute: null, noun: 'zgłoszenia',
    recordTitle: id => 'Zgłoszenie ' + id,
    headerTips: { 'Id': 'Numer zgłoszenia', 'Datazgłoszenia': 'Kiedy klient wysłał formularz', 'Typ formularza': 'Który formularz sklepu został wypełniony', 'Imię i nazwisko': 'Kto wysłał formularz (widoczne tylko z dostępem do sekcji Klienci)', 'IP': 'Adres IP nadawcy', 'Nr zamówienia': 'Zamówienie, którego dotyczy zgłoszenie', 'Status': 'Etap obsługi zgłoszenia', 'Działanie': 'Dostępne czynności w Selly' },
  }),
  'rejestracja-odpowiedzi': createNative({
    id: 'rejestracja-odpowiedzi', title: 'Formularze rejestracji — odpowiedzi klientów', screen: 'rejestracja-odpowiedzi', a: 'registerform.answers', recordRoute: null, noun: 'odpowiedzi',
    recordTitle: id => 'Odpowiedź ' + id,
    links: [{ href: '#/rejestracja', label: 'Pytania formularza', tip: 'Lista pytań formularza rejestracji (edycja i dodawanie)' }],
    headerTips: { 'Klient': 'Kto odpowiedział (konto klienta w Selly)', 'Data odpowiedzi': 'Kiedy klient odpowiedział', 'Treść pytania': 'Pytanie z formularza rejestracji', 'Odpowiedź': 'Co klient wpisał lub wybrał' },
  }),
  rejestracja: createNative({
    id: 'rejestracja', title: 'Formularze rejestracji', screen: 'rejestracja', a: 'registerform', recordRoute: 'registerform.edit', noun: 'pytania',
    recordTitle: id => 'Pytanie nr ' + id,
    create: { title: 'Nowe pytanie', label: 'Dodaj pytanie', tip: 'Dodaje pytanie do formularza rejestracji klientów (po potwierdzeniu, od razu w sklepie).' },
    labels: { tresc: 'Treść pytania', rodzaj: 'Rodzaj pytania', status: 'Status', wymagane: 'Odpowiedź wymagana', waga: 'Waga (kolejność)' },
    fieldTips: { rodzaj: 'Pole tekstowe albo lista wyboru', wymagane: 'Czy klient musi odpowiedzieć, by się zarejestrować', waga: 'Mniejsza liczba = wyżej w formularzu' },
    headerTips: { 'Data utworzenia': 'Kiedy dodano pytanie', 'Treść pytania': 'Pytanie widoczne w formularzu rejestracji', 'Rodzaj pytania': 'Pole tekstowe albo lista wyboru', 'Status': 'Aktywne pytania są widoczne w sklepie', 'Działanie': 'Dostępne czynności w Selly' },
  }),
  'blog-kategorie': createNative({
    id: 'blog-kategorie', title: 'Blog — kategorie', screen: 'blog-kategorie', a: 'artykulyAdm.kategorie', recordRoute: 'artykulyAdm.kategoria', noun: 'kategorii',
    remove: { title: 'Usunąć kategorię bloga?', tip: 'Usuwa ten wpis z Selly (tylko administrator, po potwierdzeniu)', body: id => 'Kategoria nr ' + id + ' zniknie z Selly. Tego nie da się cofnąć z panelu.' },
    recordTitle: id => 'Kategoria ' + id,
    create: { title: 'Nowa kategoria bloga', label: 'Dodaj kategorię', tip: 'Dodaje kategorię bloga w Selly (po potwierdzeniu). Istniejącą kategorię zmienisz po kliknięciu jej wiersza.' },
    labels: { kategoria: 'Nazwa kategorii', parent_id: 'Kategoria nadrzędna', kategoria_htaccess: 'Adres (URL) kategorii', pozycja: 'Pozycja', html_title: 'Tytuł (title)', html_description: 'Opis dla wyszukiwarek (description)', html_keywords: 'Słowa kluczowe (keywords)', kategoria_opis: 'Opis kategorii' },
    labelOf: f => /^sklepy_wyswietlanie\d+$/.test(f.name) ? 'Pokaż w: ' + (f.label || 'sklep') : '',
    advanced: ['kategoria_htaccess', 'pozycja', 'html_title', 'html_description', 'html_keywords'], advancedTitle: 'Adres, pozycja i SEO',
    headerTips: { 'Id': 'Numer kategorii', 'Liczbawpisów': 'Ile wpisów ma kategoria', 'Działania': 'Dostępne czynności w Selly' },
    fieldTips: { kategoria_htaccess: 'Końcówka adresu kategorii w sklepie — zmiana zmienia link', pozycja: 'Kolejność kategorii (mniejsza liczba = wyżej)', parent_id: 'Kategoria, w której ta jest podkategorią' },
  }),
  'blog-tagi': createNative({
    id: 'blog-tagi', title: 'Blog — tagi', screen: 'blog-tagi', a: 'artykulyAdm.tagi', recordRoute: 'artykulyAdm.tag', noun: 'tagu',
    remove: { title: 'Usunąć tag bloga?', tip: 'Usuwa ten wpis z Selly (tylko administrator, po potwierdzeniu)', body: id => 'Tag nr ' + id + ' zniknie z Selly. Tego nie da się cofnąć z panelu.' },
    recordTitle: id => 'Tag ' + id,
    create: { title: 'Nowy tag bloga', label: 'Dodaj tag', tip: 'Dodaje tag bloga w Selly (po potwierdzeniu). Istniejący tag zmienisz po kliknięciu jego wiersza.' },
    labels: { tag: 'Nazwa tagu', tag_htaccess: 'Adres (URL) tagu', rozmiar: 'Rozmiar w chmurze tagów', html_description: 'Opis dla wyszukiwarek (description)', html_keywords: 'Słowa kluczowe (keywords)' },
    advanced: ['tag_htaccess', 'rozmiar', 'html_description', 'html_keywords'], advancedTitle: 'Adres, rozmiar i SEO',
    headerTips: { 'Id': 'Numer tagu', 'Rozmiar': 'Wielkość tagu w chmurze tagów', 'Liczbawpisów': 'Ile wpisów ma ten tag', 'Działania': 'Dostępne czynności w Selly' },
    fieldTips: { tag_htaccess: 'Końcówka adresu tagu w sklepie — zmiana zmienia link', rozmiar: 'Wielkość tagu w chmurze tagów (0 = najmniejszy)' },
  }),
  'blog-komentarze': createNative({
    id: 'blog-komentarze', title: 'Blog — komentarze', screen: 'blog-komentarze', a: 'artykulyAdm.komentarze', recordRoute: null, noun: 'komentarza',
    remove: { title: 'Usunąć komentarz?', tip: 'Usuwa ten wpis z Selly (tylko administrator, po potwierdzeniu)', body: id => 'Komentarz nr ' + id + ' zniknie z Selly. Tego nie da się cofnąć z panelu.' },
    recordTitle: id => 'Komentarz ' + id,
    moderate: { approve: { label: 'Zatwierdź', tip: 'Zatwierdza komentarz — będzie widoczny pod wpisem w sklepie' }, reject: { label: 'Odrzuć', tip: 'Odrzuca komentarz — zniknie ze sklepu (po potwierdzeniu)', title: 'Odrzucić komentarz?' } },
    headerTips: { 'Zatwierdzono': 'Czy komentarz jest widoczny pod wpisem', 'Działania': 'Czynności w Selly (zatwierdzanie i usuwanie — także przyciskami w panelu, gdy Selly je pokazuje)' },
  }),
  'przekierowania-grupy': createNative({
    id: 'przekierowania-grupy', title: 'Przekierowania — grupy', screen: 'przekierowania-grupy', a: 'redirection.group', recordRoute: null, noun: 'grupy',
    remove: { title: 'Usunąć grupę przekierowań?', tip: 'Usuwa ten wpis z Selly (tylko administrator, po potwierdzeniu)', body: id => 'Grupa nr ' + id + ' zniknie z Selly. Tego nie da się cofnąć z panelu.' },
    recordTitle: id => 'Grupa ' + id,
    create: { title: 'Nowa grupa przekierowań', label: 'Dodaj grupę', tip: 'Dodaje grupę przekierowań SEO (po potwierdzeniu). Usuwanie grup — w Selly.' },
    labels: { groupname: 'Nazwa grupy', ignore_query_string: 'Ignoruj ciągi zapytań' },
    fieldTips: { ignore_query_string: 'Tak = adresy różniące się tylko parametrami po znaku zapytania traktowane jak ten sam adres' },
    headerTips: { 'Nazwa grupy': 'Nazwa grupy przekierowań', 'Ilość przekierowań': 'Ile przekierowań należy do grupy', 'Ignoruj ciągi zapytań': 'Czy parametry po znaku zapytania są pomijane', 'Działanie': 'Dostępne czynności w Selly' },
  }),
  przekierowania: createNative({
    id: 'przekierowania', title: 'Przekierowania SEO', screen: 'przekierowania', a: 'redirection', recordRoute: 'redirection.edit', noun: 'przekierowania',
    remove: { title: 'Usunąć przekierowanie?', tip: 'Usuwa ten wpis z Selly (tylko administrator, po potwierdzeniu)', body: id => 'Przekierowanie nr ' + id + ' zniknie z Selly. Tego nie da się cofnąć z panelu.' },
    recordTitle: id => 'Przekierowanie nr ' + id,
    create: { title: 'Nowe przekierowanie', label: 'Dodaj przekierowanie', tip: 'Dodaje przekierowanie ze starego adresu na nowy (po potwierdzeniu, od razu w sklepie)' },
    labels: { match: 'Stary adres', match_action: 'Nowy adres', code: 'Kod przekierowania', group: 'Grupa', 'sklepy[]': 'Sklep podstawowy' },
    fieldTips: { code: '301 = stałe (zalecane dla SEO), 302/303 = tymczasowe', group: 'Grupa przekierowań w Selly', match: 'Adres, który ma być przekierowany' },
    headerTips: { 'Stary adres': 'Adres, który jest przekierowywany', 'Nowy adres': 'Adres docelowy', 'Kod przekierowania': '301 = stałe, 302/303 = tymczasowe', 'Ilość wywołań': 'Ile razy przekierowanie zadziałało', 'Data odpytania': 'Kiedy ostatnio ktoś wszedł na stary adres', 'Działanie': 'Dostępne czynności w Selly' },
  }),
  gwarancje: createNative({
    id: 'gwarancje', title: 'Gwarancje', screen: 'gwarancje', a: 'gwarancje', recordRoute: 'gwarancje.gwarancja', noun: 'gwarancji',
    recordTitle: id => 'Gwarancja nr ' + id,
    labels: { gwarancja: 'Nazwa', gwarancja_typ: 'Typ gwarancji', produkt_id: 'Przypisany produkt', okres_gwarancji: 'Okres gwarancji', stawka_procentowa: 'Stawka procentowa', minimalna_wartosc_produktu: 'Minimalna wartość produktu', maksymalna_wartosc_produktu: 'Maksymalna wartość produktu', rabat_procentowy: 'Rabat procentowy', zerowy_transport: 'Zerowanie kosztu dostawy' },
    fieldTips: { zerowy_transport: 'Opcjonalne zerowanie kosztu dostawy przy tej gwarancji', stawka_procentowa: 'Cena gwarancji jako procent wartości produktu', okres_gwarancji: 'Na jak długo (w miesiącach) wg Selly' },
    headerTips: { 'Id': 'Numer gwarancji', 'Typ': 'Rodzaj gwarancji', 'Okres gwarancji': 'Na jak długo jest gwarancja', 'Wartości produktu': 'Przedział wartości produktu, którego dotyczy', 'Cena gwarancji': 'Ile kosztuje gwarancja', 'Działanie': 'Dostępne czynności w Selly' },
  }),
  opisy: createNative({
    id: 'opisy', title: 'Opisy zaawansowane', screen: 'opisy', a: 'wzorceCech', recordRoute: 'wzorceCech.edit', idParam: 'wzorzecCechy', noun: 'wzorca',
    recordTitle: id => 'Wzorzec cechy nr ' + id,
    labels: { nazwa: 'Nazwa', opis: 'Opis', jednostka: 'Jednostka', grupa_cech_id: 'Grupa cech' },
    fieldTips: { jednostka: 'Jednostka podawana przy wartości cechy (np. cm, kg)', grupa_cech_id: 'W której grupie cech wzorzec jest pokazywany' },
    headerTips: {},
  }),
};
