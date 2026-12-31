// Definicje uniwersalnych zasobów Selly (ekran js/modules/zasob.js): lista → karta → dodawanie / edycja / usuwanie.
// Pola i nazwy pochodzą ze specyfikacji Selly REST API (OpenAPI 1.11, https://www.selly.pl/rest-api/); pole, którego spec nie potwierdza,
// jest pominięte albo tylko do odczytu. Backend ma własną białą listę pól (worker/src/modules/resources.js) — test pilnuje zgodności.
//
// Zasób: { id, a (trasa Selly), idField, one/many/addLabel (PL), canCreate/canEdit/canDelete, tree?, searchHint, columns, sections,
//          filters?, noGet?, items?, defaultSort }
// Kolumna: { key, label, tip, num?, type?: 'bool'|'date'|'enum'|'ref', sort? (domyślnie true), options?, ref? }
// Pole formularza: { key, label, type: text|textarea|html|number|money|bool|select|date|ref|rows, options?, ref?, required?, help?, readOnly?, wide? }

const LEVELS = ['cena detal', 'cena hurtowa 1', 'cena hurtowa 2', 'cena hurtowa 3', 'cena ewidencyjna'];
const YESNO = [[1, 'tak'], [0, 'nie']];
// Pola zablokowane do sprawdzenia na prawdziwym Selly (docs/verification.md) — w karcie tylko do odczytu, backend też je odrzuca
const COMMISSION_LOCK = 'Zapis rabatów wg poziomów cen jest zablokowany: nie sprawdziliśmy na prawdziwym Selly, który numer 1–5 to który poziom ceny. Ustaw je w panelu Selly („Producenci — rabaty”).';
const VAT_LOCK = 'Zapis stawki VAT zestawu jest zablokowany: nie sprawdziliśmy, czy API Selly przyjmuje tu procent (jak w produkcie), czy numer stawki. Stawkę ustaw w panelu Selly.';
const flag = (key, label, help, extra) => ({ key, label, type: 'bool', help, ...extra });
const VISIBLE = [['sklep', 'sklep'], ['partner', 'partner'], ['18lat', '18 lat'], ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => ['s' + n, 'sklep dodatkowy ' + n])];

export const RESOURCES = {
  kategorie: {
    id: 'kategorie', a: 'kategorie', idField: 'category_id', one: 'kategoria', many: 'Kategorie', addLabel: 'Dodaj kategorię', newTitle: 'Nowa kategoria',
    canCreate: true, canEdit: true, canDelete: true, tree: true, usage: true, addSub: true, titleField: 'name', defaultSort: null,
    searchHint: 'Szukaj kategorii po nazwie lub adresie',
    readOnlyNote: 'Drzewo jest ułożone alfabetycznie. Kolejność kategorii w sklepie (przeciąganie) ustawisz tylko w panelu Selly — API Selly nie udostępnia pozycji kategorii. Kategorię przeniesiesz, zmieniając „Kategorię nadrzędną” na jej karcie.',
    deleteWarn: 'Produkty w tej kategorii i jej podkategorie mogą zostać bez kategorii.',
    columns: [
      { key: 'name', label: 'Nazwa', tip: 'Nazwa kategorii; wcięcie pokazuje, że to podkategoria (drzewo kategorii). Kliknij nagłówek, aby posortować płasko.', tree: true },
      { key: 'url_rewrite', label: 'Adres (URL)', tip: 'Końcówka adresu strony kategorii w sklepie' },
      { key: 'visible', label: 'Widoczność', tip: 'Gdzie kategoria jest widoczna (wartość „visible” z Selly: sklep, partner, 18 lat albo sklep dodatkowy)' },
      { key: 'category_id', label: 'ID', tip: 'Numer kategorii w Selly', num: true },
    ],
    sections: [
      { title: 'Podstawowe', fields: [
        { key: 'name', label: 'Nazwa', type: 'text', required: true, help: 'Nazwa kategorii widoczna w sklepie i w menu' },
        { key: 'parent_id', label: 'Kategoria nadrzędna', type: 'ref', ref: 'kategorie', rootLabel: '— główna (bez kategorii nadrzędnej) —', tree: true,
          help: 'Wybierz, pod którą kategorią ma się znaleźć ta kategoria. „Główna” = najwyższy poziom.' },
        { key: 'url_rewrite', label: 'Adres (URL)', type: 'text', help: 'Końcówka adresu strony kategorii (np. „kubki”). Puste = Selly utworzy sam z nazwy.' },
        { key: 'visible', label: 'Widoczność', type: 'select', options: VISIBLE, help: 'Dla kogo / w którym sklepie kategoria jest widoczna (wartość z Selly)' },
      ] },
      { title: 'Opisy', fields: [
        { key: 'description', label: 'Opis nad listą produktów', type: 'html', wide: true, help: 'Opis (HTML) wyświetlany nad produktami kategorii' },
        { key: 'description2', label: 'Opis pod listą produktów', type: 'html', wide: true, help: 'Opis (HTML) wyświetlany pod produktami kategorii' },
        { key: 'productTitle', label: 'Tytuł produktów', type: 'text', help: 'Nagłówek nad listą produktów w kategorii' },
      ] },
      { title: 'SEO', advanced: true, fields: [
        { key: 'metaTitle', label: 'Tytuł strony (meta title)', type: 'text', help: 'Tytuł w wynikach wyszukiwarek' },
        { key: 'metaDescription', label: 'Opis strony (meta description)', type: 'textarea', help: 'Krótki opis w wynikach wyszukiwarek' },
        { key: 'h1', label: 'Nagłówek H1', type: 'text', help: 'Główny nagłówek strony kategorii' },
      ] },
    ],
  },

  producenci: {
    id: 'producenci', a: 'producenci', idField: 'producer_id', one: 'producent', many: 'Producenci', addLabel: 'Dodaj producenta', newTitle: 'Nowy producent',
    canCreate: true, canEdit: true, canDelete: true, usage: true, margins: true, logo: true, titleField: 'name', defaultSort: { key: 'name', dir: 'asc' },
    searchHint: 'Szukaj producenta po nazwie',
    locked: Object.fromEntries([1, 2, 3, 4, 5].map(n => ['commission_' + n, COMMISSION_LOCK])),
    // pieniądze: pod zmienionym polem „było X” (bez okna); jumpCheck: 0 albo zmiana ≥ 5× → jedno okno
    jumpCheck: ['free_delivery_from'],
    showWas: ['free_delivery_from', 'commission_1', 'commission_2', 'commission_3', 'commission_4', 'commission_5'],
    editNote: 'Logo wgrasz lub podmienisz w karcie „Logo” poniżej (plik PNG, JPG lub WebP z dysku).',
    deleteWarn: 'Produkty tego producenta stracą przypisanie do producenta.',
    columns: [
      { key: 'name', label: 'Nazwa', tip: 'Nazwa producenta' },
      { key: 'show_on_home', label: 'Na stronie głównej', tip: 'Czy producent jest pokazywany na stronie głównej sklepu', type: 'bool' },
      { key: 'free_delivery_from', label: 'Darmowa dostawa od', tip: 'Wartość zamówienia, od której dostawa produktów tego producenta jest darmowa', num: true, type: 'money' },
      { key: 'url_rewrite', label: 'Adres (URL)', tip: 'Końcówka adresu strony producenta' },
      { key: 'producer_id', label: 'ID', tip: 'Numer producenta w Selly', num: true },
    ],
    sections: [
      { title: 'Podstawowe', fields: [
        { key: 'name', label: 'Nazwa', type: 'text', required: true, help: 'Nazwa producenta' },
        { key: 'image_url', label: 'Logo', type: 'image', readOnly: true, help: 'Aktualne logo producenta (adres obrazka). Nowe wgrasz w karcie „Logo” poniżej.' },
        flag('show_on_home', 'Pokaż na stronie głównej', 'Czy producent ma być pokazywany na stronie głównej sklepu'),
        { key: 'url_rewrite', label: 'Adres (URL)', type: 'text', help: 'Końcówka adresu strony producenta' },
        { key: 'promotion_text', label: 'Tekst promocyjny', type: 'text', help: 'Krótki tekst promocyjny przy produktach producenta' },
      ] },
      { title: 'Dostawa', fields: [
        { key: 'free_delivery_from', label: 'Darmowa dostawa od (zł)', type: 'money', help: 'Wartość zamówienia, od której dostawa jest darmowa' },
        { key: 'delivery_time_for_available_product', label: 'Czas dostawy — produkt dostępny (dni)', type: 'number', help: 'Liczba dni dostawy dla produktów dostępnych' },
        { key: 'delivery_time_for_unavailable_product', label: 'Czas dostawy — produkt niedostępny (dni)', type: 'number', help: 'Liczba dni dostawy dla produktów niedostępnych' },
      ] },
      { title: 'Opisy', fields: [
        { key: 'page_products_description', label: 'Opis nad produktami', type: 'html', wide: true, help: 'Opis (HTML) na stronie producenta, nad listą produktów' },
        { key: 'description_below_products', label: 'Opis pod produktami', type: 'html', wide: true, help: 'Opis (HTML) na stronie producenta, pod listą produktów' },
        { key: 'show_description_type', label: 'Sposób pokazywania opisu', type: 'select', options: [[0, '0'], [1, '1']], help: 'Wartość „show_description_type” z Selly (0 albo 1); znaczenie zależy od szablonu sklepu' },
      ] },
      { title: 'Marże wg poziomów cen', advanced: true, fields: [1, 2, 3, 4, 5].map(n => ({ key: 'commission_' + n, label: 'Rabat — poziom cen ' + n + ' (' + LEVELS[n - 1] + ')', type: 'number',
        help: 'Pole „commission_' + n + '” z Selly; w panelu Selly „Producenci — rabaty” odpowiada mu prawdopodobnie: ' + LEVELS[n - 1] + ' (niezweryfikowane).' })) },
      { title: 'SEO', advanced: true, fields: [
        { key: 'html_title', label: 'Tytuł strony', type: 'text', help: 'Tytuł strony producenta w wyszukiwarkach' },
        { key: 'html_title_add_shop_name', label: 'Dodaj nazwę sklepu do tytułu', type: 'text', help: 'Pole „html_title_add_shop_name” z Selly (wartość tekstowa)' },
        { key: 'html_description', label: 'Opis strony', type: 'textarea', help: 'Opis w wynikach wyszukiwarek' },
        { key: 'html_keywords', label: 'Słowa kluczowe', type: 'text', help: 'Słowa kluczowe strony' },
        { key: 'html_h1', label: 'Nagłówek H1', type: 'text', help: 'Główny nagłówek strony producenta' },
      ] },
    ],
  },

  tagi: {
    id: 'tagi', a: 'tags', idField: 'tag_id', one: 'tag', many: 'Tagi', addLabel: 'Dodaj tag', newTitle: 'Nowy tag',
    canCreate: true, canEdit: true, canDelete: true, titleField: 'name', defaultSort: { key: 'name', dir: 'asc' },
    searchHint: 'Szukaj tagu — nazwa zaczyna się od wpisanych liter',
    searchTip: 'Selly szuka tagów, których nazwa ZACZYNA SIĘ od wpisanego tekstu',
    deleteWarn: 'Tag zostanie odpięty od wszystkich produktów.',
    columns: [
      { key: 'name', label: 'Nazwa', tip: 'Nazwa tagu' },
      { key: 'slug', label: 'Adres (slug)', tip: 'Końcówka adresu strony tagu; tworzona z nazwy, jeśli nie podano' },
      { key: 'display', label: 'Widoczny', tip: 'Czy tag jest wyświetlany w sklepie', type: 'bool' },
      { key: 'meta_noindex', label: 'Bez indeksowania', tip: 'Czy strona tagu ma być ukryta przed wyszukiwarkami (noindex)', type: 'bool' },
      { key: 'tag_id', label: 'ID', tip: 'Numer tagu w Selly', num: true },
    ],
    sections: [
      { title: 'Podstawowe', fields: [
        { key: 'name', label: 'Nazwa', type: 'text', required: true, help: 'Nazwa tagu' },
        { key: 'slug', label: 'Adres (slug)', type: 'text', help: 'Końcówka adresu strony tagu. Puste = Selly utworzy z nazwy.' },
        flag('display', 'Widoczny w sklepie', 'Czy tag jest wyświetlany w sklepie'),
        flag('meta_noindex', 'Ukryj przed wyszukiwarkami (noindex)', 'Strona tagu nie będzie indeksowana przez wyszukiwarki'),
      ] },
      { title: 'Opisy', fields: [
        { key: 'description', label: 'Opis nad listą produktów', type: 'html', wide: true, help: 'Opis (HTML) nad listą produktów tagu' },
        { key: 'description2', label: 'Opis pod listą produktów', type: 'html', wide: true, help: 'Opis (HTML) pod listą produktów tagu' },
      ] },
      { title: 'SEO', advanced: true, fields: [
        { key: 'html_title', label: 'Tytuł strony', type: 'text', help: 'Tytuł strony tagu w wyszukiwarkach' },
        { key: 'html_description', label: 'Opis strony', type: 'textarea', help: 'Opis w wynikach wyszukiwarek' },
        { key: 'html_keywords', label: 'Słowa kluczowe', type: 'text', help: 'Słowa kluczowe strony' },
      ] },
    ],
  },

  atrybuty: {
    id: 'atrybuty', a: 'produkty.atrybutyGrupy', idField: 'attribute_id', one: 'grupa wariantów', many: 'Warianty i opcje', addLabel: 'Dodaj grupę', newTitle: 'Nowa grupa wariantów i opcji',
    canCreate: true, canEdit: true, canDelete: true, titleField: 'name', defaultSort: { key: 'position', dir: 'asc' },
    searchHint: 'Szukaj grupy po nazwie',
    deleteWarn: 'Razem z grupą znikną jej wartości, a produkty z tymi wariantami mogą przestać działać poprawnie.',
    columns: [
      { key: 'name', label: 'Nazwa grupy', tip: 'Nazwa grupy wariantów lub opcji (np. „Rozmiar”, „Kolor”)' },
      { key: 'position', label: 'Kolejność', tip: 'Pozycja grupy na liście — mniejsza liczba = wyżej', num: true, firstDir: 'asc' },
      { key: 'filter_enabled', label: 'Filtr w sklepie', tip: 'Czy i jak grupa jest filtrem w sklepie (pole „filter_enabled” z Selly)', type: 'enum',
        options: [[0, 'nie'], [1, 'tak — lista rozwijalna'], [2, 'tak — pole wyboru']] },
      { key: 'attribute_id', label: 'ID', tip: 'Numer grupy w Selly', num: true },
    ],
    sections: [
      { title: 'Grupa', fields: [
        { key: 'name', label: 'Nazwa grupy', type: 'text', required: true, help: 'Np. „Rozmiar”, „Kolor”' },
        { key: 'position', label: 'Kolejność', type: 'number', help: 'Pozycja grupy na liście — mniejsza liczba = wyżej' },
        { key: 'filter_enabled', label: 'Filtr w sklepie', type: 'select', options: [[0, 'nie'], [1, 'tak — wybór jednej wartości, lista rozwijalna'], [2, 'tak — pole wyboru']],
          help: 'Czy grupa jest filtrem w sklepie. Wg dokumentacji Selly wartość 2 oznacza pole wyboru (radio albo checkbox).' },
        { key: 'description', label: 'Opis', type: 'textarea', wide: true, help: 'Opis grupy' },
        flag('do_not_show_in_configuration', 'Nie pokazuj w konfiguratorze opcji', 'Grupa nie będzie widoczna w konfiguratorze opcji produktu'),
      ] },
    ],
    items: { title: 'Wartości w grupie', noun: 'wartość', addLabel: 'Dodaj wartość', idField: 'attribute_id',
      columns: [{ key: 'name', label: 'Nazwa', tip: 'Nazwa wartości (np. „XL”, „czerwony”)' }, { key: 'position', label: 'Kolejność', tip: 'Pozycja wartości — mniejsza liczba = wyżej', num: true }] },
  },

  zestawy: {
    id: 'zestawy', a: 'zestawy', idField: 'set_id', one: 'zestaw', many: 'Zestawy', addLabel: 'Dodaj zestaw', newTitle: 'Nowy zestaw', canCreate: true, canEdit: true, canDelete: false, titleField: 'name',
    defaultSort: null, searchHint: 'Szukaj zestawu na bieżącej stronie (nazwa, kod)', setCard: true,
    showWas: ['price_type', 'price', 'discount_type', 'discount_value', 'price_accounting', 'margin_minimal'],
    readOnlyNote: 'Zestaw to produkt złożony z innych produktów. Stan zestawu liczy Selly ze stanów składników. Zestawu nie da się usunąć przez API — usuń go w panelu Selly.',
    createNote: 'Najpierw zapisz zestaw — składniki (produkty, ilości) dodasz na jego karcie, zaraz po zapisaniu.',
    filters: [{ key: 'enable', label: 'Widoczność', type: 'select', options: [[1, 'tylko widoczne w sklepie'], [0, 'tylko ukryte']], tip: 'Pokaż tylko zestawy widoczne albo ukryte w sklepie' },
      { key: 'category', label: 'Kategoria', type: 'ref', ref: 'kategorie', tip: 'Pokaż tylko zestawy z wybranej kategorii' },
      { key: 'producer', label: 'Producent', type: 'ref', ref: 'producenci', tip: 'Pokaż tylko zestawy wybranego producenta' }],
    columns: [
      { key: 'name', label: 'Nazwa', tip: 'Nazwa zestawu' },
      { key: 'product_code', label: 'Kod', tip: 'Kod produktu (zestaw jest w Selly produktem)' },
      { key: 'price', label: 'Cena', tip: 'Cena zestawu (brutto), zł', num: true, type: 'money' },
      { key: 'quantity', label: 'Stan', tip: 'Ile zestawów można złożyć ze stanów składników — liczy Selly', num: true },
      { key: 'visible', label: 'Widoczny', tip: 'Czy zestaw jest widoczny w sklepie', type: 'bool' },
      { key: 'set_id', label: 'ID', tip: 'Numer zestawu w Selly', num: true },
    ],
    sections: [
      { title: 'Zestaw', fields: [
        { key: 'name', label: 'Nazwa', type: 'text', required: true, help: 'Nazwa zestawu widoczna w sklepie' },
        { key: 'product_code', label: 'Kod produktu', type: 'text', help: 'Własny kod zestawu (SKU)' },
        { key: 'price_type', label: 'Sposób liczenia ceny', type: 'select', options: [[0, 'stała cena zestawu'], [1, 'suma cen składników (z rabatem poniżej)']], help: 'Stała: cena z pola „Cena”. Suma: Selly liczy cenę ze składników i stosuje rabat.' },
        { key: 'price', label: 'Cena (zł)', type: 'money', help: 'Cena brutto zestawu — używana przy stałej cenie' },
        { key: 'discount_type', label: 'Rodzaj rabatu', type: 'select', options: [['procent', 'procent'], ['kwota', 'kwota (zł)']], help: 'Rabat od sumy cen składników (gdy cena liczona ze składników)' },
        { key: 'discount_value', label: 'Wartość rabatu', type: 'number', help: 'Procent albo kwota — zależnie od rodzaju rabatu' },
        { key: 'quantity', label: 'Stan (szt.)', type: 'number', readOnly: true, help: 'Ile zestawów można złożyć — liczy Selly ze stanów składników' },
        { key: 'visible', label: 'Widoczny w sklepie', type: 'bool', help: 'Czy zestaw jest widoczny w sklepie' },
        { key: 'kit', label: 'Zestaw ze składnikami (kit)', type: 'bool', help: 'Pole „kit” z Selly: zestaw jest sprzedawany jako komplet składników' },
        { key: 'category_id', label: 'Kategoria', type: 'ref', ref: 'kategorie', indent: true, help: 'Kategoria, w której jest zestaw' },
        { key: 'producer_id', label: 'Producent', type: 'ref', ref: 'producenci', help: 'Producent zestawu' },
      ] },
      { title: 'Opis i dodatkowe pola', advanced: true, fields: [
        { key: 'product_name_additional', label: 'Dodatek do nazwy', type: 'text', help: 'Tekst doklejany do nazwy zestawu' },
        { key: 'ean', label: 'EAN', type: 'text' }, { key: 'vat_rate', label: 'Stawka VAT (wartość z Selly)', type: 'number', help: 'Stawka VAT zestawu, tak jak podaje ją Selly' },
        { key: 'weight', label: 'Waga (kg)', type: 'number' }, { key: 'price_accounting', label: 'Cena księgowa (zł)', type: 'money', help: 'Cena do dokumentów księgowych' },
        { key: 'margin_minimal', label: 'Minimalna marża', type: 'number' }, { key: 'note', label: 'Notatka', type: 'text', help: 'Notatka wewnętrzna (niewidoczna w sklepie)' },
        { key: 'content_html_short', label: 'Krótki opis', type: 'html', wide: true }, { key: 'content_html', label: 'Opis', type: 'html', wide: true },
        { key: 'html_title', label: 'Tytuł strony (SEO)', type: 'text' }, { key: 'html_description', label: 'Opis strony (SEO)', type: 'textarea' }, { key: 'html_keywords', label: 'Słowa kluczowe (SEO)', type: 'text' },
      ] },
    ],
    items: { title: 'Składniki zestawu', idField: 'id' },
    locked: { vat_rate: VAT_LOCK },
    panelLinks: [{ href: item => '#/produkty/' + item.set_id, label: 'Karta produktu', tip: 'Zestaw jest w Selly produktem: tam dodasz zdjęcia i ustawisz poziomy cen' }],
  },

  zwroty: {
    id: 'zwroty', a: 'zwroty', idField: 'return_id', one: 'zwrot', many: 'Zwroty', addLabel: null, canCreate: false, canEdit: false, canDelete: false, noGet: true, titleField: 'return_number',
    defaultSort: null, searchHint: 'Wpisz numer zamówienia (np. 1/2026), aby znaleźć zwrot',
    searchTip: 'Selly szuka po dokładnym numerze zamówienia, np. 1/2026',
    orderLink: true,
    readOnlyNote: 'Zwroty są w panelu OSA do podglądu — API Selly udostępnia je tylko do odczytu (bez pozycji zwrotu i bez zmiany statusu). Pozycje zwrotu i status zmienisz w panelu Selly, a zamówienie otworzysz linkiem w tabeli.',
    filters: [{ key: 'order_id', label: 'ID zamówienia', type: 'text', tip: 'Numer (ID) zamówienia — pokaż tylko zwroty do tego zamówienia' }],
    columns: [
      { key: 'return_number', label: 'Numer zwrotu', tip: 'Numer zwrotu nadany w Selly' },
      { key: 'created_at', label: 'Data', tip: 'Data zgłoszenia zwrotu', type: 'date' },
      { key: 'order_number', label: 'Zamówienie', tip: 'Numer zamówienia, którego dotyczy zwrot — kliknij, aby otworzyć zamówienie', type: 'order' },
      { key: 'email', label: 'E-mail', tip: 'E-mail osoby zgłaszającej zwrot' },
      { key: 'status_id', label: 'Status', tip: 'Numer statusu zwrotu w Selly (API nie podaje nazw statusów zwrotów — nazwy zobaczysz w panelu Selly)', num: true },
    ],
    sections: [
      { title: 'Zwrot', fields: [
        { key: 'return_number', label: 'Numer zwrotu', type: 'text', readOnly: true }, { key: 'return_code', label: 'Kod zwrotu', type: 'text', readOnly: true },
        { key: 'created_at', label: 'Data zgłoszenia', type: 'text', readOnly: true }, { key: 'status_id', label: 'Status (numer)', type: 'text', readOnly: true },
        { key: 'order_number', label: 'Numer zamówienia', type: 'text', readOnly: true }, { key: 'order_id', label: 'ID zamówienia', type: 'text', readOnly: true },
        { key: 'buy_place', label: 'Miejsce zakupu', type: 'text', readOnly: true }, { key: 'buy_place_other', label: 'Miejsce zakupu (inne)', type: 'text', readOnly: true },
        { key: 'allegro_login', label: 'Login Allegro', type: 'text', readOnly: true }, { key: 'buy_at', label: 'Data zakupu', type: 'text', readOnly: true },
        { key: 'doc_number', label: 'Numer dokumentu', type: 'text', readOnly: true }, { key: 'iban', label: 'Rachunek do zwrotu', type: 'text', readOnly: true },
        { key: 'reason', label: 'Powód zwrotu', type: 'textarea', wide: true, readOnly: true }, { key: 'attenction', label: 'Uwagi', type: 'textarea', wide: true, readOnly: true,
          help: 'Pole „attenction” (tak w Selly) — uwagi do zwrotu' },
      ] },
      { title: 'Zgłaszający', fields: [
        { key: 'firstname', label: 'Imię', type: 'text', readOnly: true }, { key: 'lastname', label: 'Nazwisko', type: 'text', readOnly: true },
        { key: 'email', label: 'E-mail', type: 'text', readOnly: true }, { key: 'phone', label: 'Telefon', type: 'text', readOnly: true },
        { key: 'address', label: 'Adres', type: 'text', readOnly: true }, { key: 'postcode', label: 'Kod pocztowy', type: 'text', readOnly: true }, { key: 'city', label: 'Miasto', type: 'text', readOnly: true },
      ] },
    ],
  },

  statusy: {
    id: 'statusy', a: 'configuration.ordersStatuses', idField: 'status_id', one: 'status zamówienia', many: 'Statusy zamówień', addLabel: null, canCreate: false, canEdit: false, canDelete: false, noGet: true, titleField: 'name',
    defaultSort: { key: 'position', dir: 'asc' }, searchHint: 'Szukaj po nazwie',
    readOnlyNote: 'API Selly udostępnia statusy zamówień tylko do odczytu (nazwy i numery). Nazwy, kolory, kolejność, szablon e-mail i parametry zmienisz w „Statusy zamówień — konfiguracja” (na Twojej sesji Selly). Te same nazwy są używane w filtrach i listach wyboru w całym panelu.',
    panelLinks: [{ href: () => '#/statusy-konf', label: 'Zmień ustawienia statusów', tip: 'Nazwy, kolory, kolejność, szablon e-mail i parametry statusów — z podglądem zmian przed zapisem' }],
    columns: [
      { key: 'name', label: 'Nazwa', tip: 'Nazwa w Selly (słownik z API)' },
      { key: 'position', label: 'Pozycja', tip: 'Kolejność statusu na liście w Selly (mniejsza = wyżej)', num: true },
      { key: 'status_id', label: 'ID', tip: 'Numer w Selly — używany przez API, filtry i integracje', num: true },
    ],
    sections: [
      { title: 'Status zamówienia', fields: [
        { key: 'name', label: 'Nazwa', type: 'text', readOnly: true }, { key: 'status_id', label: 'ID', type: 'text', readOnly: true },
        { key: 'position', label: 'Pozycja', type: 'text', readOnly: true, help: 'Kolejność statusu w Selly' },
      ] },
    ],
  },

  dostawy: {
    id: 'dostawy', a: 'configuration.deliveries', idField: 'delivery_id', one: 'forma dostawy', many: 'Formy dostawy', addLabel: null, canCreate: false, canEdit: false, canDelete: false, noGet: true, titleField: 'name',
    defaultSort: { key: 'name', dir: 'asc' }, searchHint: 'Szukaj po nazwie',
    readOnlyNote: 'API Selly udostępnia formy dostawy tylko do odczytu (nazwy i numery). Koszty, progi darmowej dostawy, limity, płatności i kraje zmienisz w „Koszty i warunki” (na Twojej sesji Selly). Te same nazwy są używane w filtrach i listach wyboru w całym panelu.',
    panelLinks: [{ href: r => (/^\d{1,12}$/.test(String(r.delivery_id)) ? '#/dostawa/' + r.delivery_id : ''), label: 'Koszty i warunki', tip: 'Koszty, progi darmowej dostawy, limity wagi / wartości, płatności i kraje tej formy dostawy — z podglądem zmian przed zapisem' }],
    columns: [
      { key: 'name', label: 'Nazwa', tip: 'Nazwa w Selly (słownik z API)' },
      { key: 'delivery_id', label: 'ID', tip: 'Numer w Selly — używany przez API, filtry i integracje', num: true },
    ],
    sections: [
      { title: 'Forma dostawy', fields: [
        { key: 'name', label: 'Nazwa', type: 'text', readOnly: true }, { key: 'delivery_id', label: 'ID', type: 'text', readOnly: true },
      ] },
    ],
  },

  'platnosci-formy': {
    id: 'platnosci-formy', a: 'configuration.payments', idField: 'payment_id', one: 'forma płatności', many: 'Formy płatności', addLabel: null, canCreate: false, canEdit: false, canDelete: false, noGet: true, titleField: 'name',
    defaultSort: { key: 'name', dir: 'asc' }, searchHint: 'Szukaj po nazwie',
    readOnlyNote: 'API Selly udostępnia formy płatności tylko do odczytu (nazwy i numery). Dostępność płatności i dopłaty przy każdej formie dostawy zmienisz w „Formy dostawy” → forma → „Koszty i warunki”; pozostałe ustawienia płatności — w Selly („Edytuj w Selly ↗”).',
    panelLinks: [{ href: () => '#/dostawy', label: 'Płatności przy dostawach', tip: 'Lista form dostawy — w każdej ustawisz dostępne płatności i dopłaty' }],
    columns: [
      { key: 'name', label: 'Nazwa', tip: 'Nazwa w Selly (słownik z API)' },
      { key: 'payment_id', label: 'ID', tip: 'Numer w Selly — używany przez API, filtry i integracje', num: true },
    ],
    sections: [
      { title: 'Forma płatności', fields: [
        { key: 'name', label: 'Nazwa', type: 'text', readOnly: true }, { key: 'payment_id', label: 'ID', type: 'text', readOnly: true },
      ] },
    ],
  },

  subskrypcje: {
    id: 'subskrypcje', a: 'subskrypcje', idField: 'subscription_id', one: 'subskrypcja', many: 'Subskrypcje', addLabel: null, canCreate: false, canEdit: true, canDelete: false, titleField: 'number',
    defaultSort: null, memQ: true, searchHint: 'Szukaj na bieżącej stronie (numer, e-mail, nazwisko)',
    readOnlyNote: null,
    editNote: 'Zmiany zapisują się w Selly bez powiadamiania klienta. Pozycje (ilość, komentarz, dodawanie i usuwanie) oraz usunięcie całej subskrypcji: „Subskrypcje — pozycje” (karta z Selly). Nowa subskrypcja powstaje z zamówienia produktu-subskrypcji — Selly nie ma formularza dodawania.',
    filters: [{ key: 'status_id', label: 'Status', type: 'ref', ref: 'statusy', tip: 'Pokaż tylko subskrypcje o wybranym statusie zamówienia' },
      { key: 'modified_from', label: 'Zmieniona od', type: 'date', tip: 'Pokaż subskrypcje zmienione w Selly od tego dnia (włącznie)' },
      { key: 'modified_to', label: 'Zmieniona do', type: 'date', tip: 'Pokaż subskrypcje zmienione w Selly do tego dnia (włącznie)' }],
    quickActions: [{ id: 'cancel', label: 'Anuluj subskrypcję', fields: { status_id: 10 }, when: it => Number(it.status_id) !== 10, danger: true,
      confirm: 'Anulować tę subskrypcję? Przestanie tworzyć nowe zamówienia. Klient nie dostanie powiadomienia.', tip: 'Ustawia status „Anulowane” (10) — subskrypcja przestaje być wywoływana' }],
    cardLinks: [{ label: 'Ostatnie zamówienie ↗', key: 'last_order_id', tip: 'Otwiera ostatnie zamówienie utworzone przez tę subskrypcję' },
      { label: 'Zamówienie źródłowe ↗', key: 'parent_order_id', tip: 'Otwiera zamówienie, z którego powstała subskrypcja' }],
    columns: [
      { key: 'number', label: 'Numer', tip: 'Numer subskrypcji z panelu Selly, np. 12/2026' },
      { key: 'email', label: 'E-mail', tip: 'E-mail klienta subskrypcji' },
      { key: 'status_id', label: 'Status', tip: 'Status subskrypcji ze słownika statusów zamówień. Status „Anulowane” (10) zatrzymuje wywoływanie subskrypcji.', type: 'ref', ref: 'statusy' },
      { key: 'period', label: 'Okres', tip: 'Jak często subskrypcja tworzy zamówienie', type: 'enum', options: [] },
      { key: 'next_date', label: 'Następne wywołanie', tip: 'Dzień, w którym subskrypcja utworzy kolejne zamówienie (0000-00-00 = brak)' },
      { key: 'run_count', label: 'Zamówień', tip: 'Ile zamówień utworzyła już ta subskrypcja', num: true },
    ],
    sections: [
      { title: 'Subskrypcja', fields: [
        { key: 'number', label: 'Numer', type: 'text', readOnly: true }, { key: 'date', label: 'Utworzona', type: 'text', readOnly: true },
        { key: 'status_id', label: 'Status', type: 'ref', ref: 'statusy', help: 'Zmienia tylko status „Anulowane” (10) — subskrypcja przestaje być wywoływana. Pozostałe statusy są informacyjne.' },
        { key: 'period', label: 'Okres', type: 'select', options: [['1', 'co poniedziałek'], ['2', 'co wtorek'], ['3', 'co środę'], ['4', 'co czwartek'], ['5', 'co piątek'], ['14', 'co poniedziałek i czwartek'],
          ['P1M', 'co miesiąc'], ['P2M', 'co 2 miesiące'], ['P3M', 'co 3 miesiące'], ['P6M', 'co 6 miesięcy'], ['P12M', 'co 12 miesięcy']], help: 'Dozwolone tylko okresy wspólne dla wszystkich produktów subskrypcji' },
        { key: 'next_date', label: 'Następne wywołanie', type: 'date', help: 'Od jutra. Wartość 0000-00-00 oznacza brak zaplanowanego wywołania.' },
        { key: 'run_count', label: 'Utworzone zamówienia', type: 'text', readOnly: true }, { key: 'minimum_months', label: 'Minimalny czas (mies.)', type: 'text', readOnly: true },
        { key: 'parent_order_id', label: 'Zamówienie źródłowe (ID)', type: 'text', readOnly: true }, { key: 'last_order_id', label: 'Ostatnie zamówienie (ID)', type: 'text', readOnly: true },
      ] },
      { title: 'Płatność i dostawa', fields: [
        { key: 'payment_price', label: 'Koszt płatności (zł)', type: 'money', help: 'Najwyżej 2 miejsca po przecinku' },
        { key: 'delivery_id', label: 'Forma dostawy', type: 'ref', ref: 'dostawy', help: 'Forma dostawy przypisana do sklepu subskrypcji' },
        { key: 'delivery_price', label: 'Koszt dostawy (zł)', type: 'money', help: 'Najwyżej 2 miejsca po przecinku' },
        { key: 'invoice_type', label: 'Dokument', type: 'select', options: [['faktura', 'faktura'], ['paragon', 'paragon']] },
      ] },
      { title: 'Kontakt i uwagi', fields: [
        { key: 'email', label: 'E-mail', type: 'text' }, { key: 'phone', label: 'Telefon', type: 'text' },
        { key: 'order_attention', label: 'Uwagi dla personelu', type: 'textarea', wide: true },
      ] },
      { title: 'Adres wysyłki', fields: [
        { key: 'ship_company', label: 'Firma', type: 'text' }, { key: 'ship_nip', label: 'NIP', type: 'text', help: 'Zapisuje też NIP do faktury' },
        { key: 'ship_first_name', label: 'Imię', type: 'text' }, { key: 'ship_last_name', label: 'Nazwisko', type: 'text' },
        { key: 'ship_address', label: 'Ulica i numer', type: 'text' }, { key: 'ship_postcode', label: 'Kod pocztowy', type: 'text' }, { key: 'ship_city', label: 'Miasto', type: 'text' },
      ] },
      { title: 'Dane do faktury', fields: [
        { key: 'invoice_company', label: 'Firma', type: 'text' }, { key: 'invoice_first_name', label: 'Imię', type: 'text' }, { key: 'invoice_last_name', label: 'Nazwisko', type: 'text' },
        { key: 'invoice_address', label: 'Ulica i numer', type: 'text' }, { key: 'invoice_postcode', label: 'Kod pocztowy', type: 'text' }, { key: 'invoice_city', label: 'Miasto', type: 'text' },
      ] },
      { title: 'Pozycje subskrypcji', fields: [
        { key: 'products', label: 'Produkty', type: 'rows', wide: true, readOnly: true,
          columns: [{ key: 'name', label: 'Nazwa', tip: 'Nazwa produktu' }, { key: 'quantity', label: 'Ilość', tip: 'Ilość w jednym zamówieniu', num: true },
            { key: 'price_with_tax', label: 'Cena brutto', tip: 'Cena jednostkowa brutto po rabacie (zł)', num: true, type: 'money' }, { key: 'variant_features', label: 'Wariant', tip: 'Wybrany wariant produktu' }] },
      ] },
    ],
  },

  opinie: {
    id: 'opinie', a: 'opinie', idField: 'review_id', one: 'opinia', many: 'Opinie o produktach', addLabel: null, canCreate: false, canEdit: true, canDelete: true, noGet: true, titleField: 'signature',
    parent: true, defaultSort: { key: 'created_at', dir: 'desc' }, memQ: true, searchHint: 'Szukaj na bieżącej stronie (treść, podpis)',
    deleteWarn: 'Opinia zniknie z produktu.',
    readOnlyNote: 'Ukrywanie, pokazywanie, edycja i usuwanie opinii wymagają znajomości produktu, a Selly nie podaje go na liście. Wpisz więc w filtrze „Produkt (ID)” numer jednego produktu — wtedy opinie można moderować.',
    filters: [{ key: 'product_ids', label: 'Produkt (ID)', type: 'text', tip: 'Numer produktu (albo kilka po przecinku). Przy jednym numerze możesz moderować opinie tego produktu.' },
      { key: 'active', label: 'Widoczność', type: 'select', options: [[1, 'tylko wyświetlane'], [0, 'tylko ukryte']], tip: 'Pokaż tylko opinie wyświetlane albo ukryte w sklepie' },
      { key: 'rate', label: 'Ocena', type: 'select', options: [[5, '5 gwiazdek'], [4, '4 gwiazdki'], [3, '3 gwiazdki'], [2, '2 gwiazdki'], [1, '1 gwiazdka']], tip: 'Pokaż tylko opinie z wybraną oceną' },
      { key: 'ip', label: 'Adres IP', type: 'text', tip: 'Pokaż tylko opinie dodane z tego adresu IP' }],
    columns: [
      { key: 'created_at', label: 'Data', tip: 'Data dodania opinii', type: 'date' },
      { key: 'rate', label: 'Ocena', tip: 'Ocena w skali 1–5', type: 'stars', num: true },
      { key: 'text', label: 'Treść', tip: 'Treść opinii (skrót)', type: 'excerpt' },
      { key: 'signature', label: 'Podpis', tip: 'Podpis autora opinii' },
      { key: 'active', label: 'Wyświetlana', tip: 'Czy opinia jest widoczna w sklepie — przycisk ją ukrywa albo pokazuje (wymaga filtra „Produkt (ID)”)', type: 'toggle' },
    ],
    sections: [
      { title: 'Opinia', fields: [
        { key: 'created_at', label: 'Data dodania', type: 'text', readOnly: true }, { key: 'rate', label: 'Ocena (1–5)', type: 'select', options: [[5, '5'], [4, '4'], [3, '3'], [2, '2'], [1, '1']] },
        { key: 'signature', label: 'Podpis', type: 'text' }, { key: 'active', label: 'Wyświetlana w sklepie', type: 'bool', help: 'Odznacz, aby ukryć opinię w sklepie bez usuwania' },
        { key: 'ip', label: 'Adres IP autora', type: 'text', readOnly: true, help: 'Adres IP, z którego dodano opinię' },
        { key: 'text', label: 'Treść', type: 'textarea', wide: true },
      ] },
    ],
  },

  blog: {
    id: 'blog', a: 'artykulyAdm', idField: 'id', one: 'wpis', many: 'Blog', addLabel: 'Dodaj wpis', newTitle: 'Nowy wpis na blogu', canCreate: true, canEdit: true, canDelete: true, titleField: 'title',
    defaultSort: null, searchHint: 'Szukaj wpisu po tytule', searchTip: 'Selly szuka we wpisach po tytule',
    deleteWarn: 'Zostaną usunięte także wersje językowe wpisu, powiązania i zdjęcie.',
    columns: [
      { key: 'title', label: 'Tytuł', tip: 'Tytuł wpisu' },
      { key: 'active', label: 'Opublikowany', tip: 'Czy wpis jest widoczny na blogu', type: 'bool' },
      { key: 'pinned', label: 'Przypięty', tip: 'Czy wpis jest przypięty na stronie głównej', type: 'bool' },
      { key: 'published_at', label: 'Data publikacji', tip: 'Data publikacji wpisu', type: 'date' },
      { key: 'id', label: 'ID', tip: 'Numer wpisu w Selly', num: true },
    ],
    sections: [
      { title: 'Treść', fields: [
        { key: 'title', label: 'Tytuł', type: 'text', required: true, wide: true, help: 'Tytuł wpisu' },
        { key: 'excerpt', label: 'Zajawka', type: 'textarea', wide: true, help: 'Krótki skrót wpisu pokazywany na liście' },
        { key: 'content', label: 'Treść', type: 'html', wide: true, help: 'Treść wpisu (HTML)' },
        { key: 'image', label: 'Zdjęcie wyróżniające (adres)', type: 'text', readOnly: true, help: 'Zdjęcie zmienisz w panelu Selly (przesyłanie plików nie jest jeszcze w panelu OSA)' },
        { key: 'image_alt', label: 'Opis zdjęcia (alt)', type: 'text', help: 'Opis alternatywny zdjęcia wyróżniającego' },
      ] },
      { title: 'Publikacja', fields: [
        flag('active', 'Opublikowany', 'Czy wpis jest widoczny na blogu'),
        flag('pinned', 'Przypięty na stronie głównej', 'Wpis jest przypięty na stronie głównej sklepu'),
        flag('comments_enabled', 'Komentarze włączone', 'Czy czytelnicy mogą komentować wpis'),
        flag('logged_in_only', 'Tylko dla zalogowanych', 'Wpis widoczny tylko dla zalogowanych klientów'),
        { key: 'published_at', label: 'Data publikacji', type: 'text', readOnly: true }, { key: 'modified_at', label: 'Ostatnia zmiana', type: 'text', readOnly: true },
        { key: 'lang_id', label: 'Wersja językowa', type: 'text', readOnly: true }, { key: 'shops', label: 'Sklepy (ID)', type: 'text', readOnly: true, help: 'Lista identyfikatorów sklepów, w których wpis jest widoczny' },
      ] },
      { title: 'Adres i SEO', advanced: true, fields: [
        { key: 'slug', label: 'Adres (slug)', type: 'text', help: 'Końcówka adresu wpisu. Puste = Selly utworzy z tytułu.' },
        { key: 'html_title', label: 'Tytuł strony', type: 'text' }, { key: 'html_description', label: 'Opis strony', type: 'textarea' }, { key: 'html_keywords', label: 'Słowa kluczowe', type: 'text' },
      ] },
    ],
  },
};

/** Pola zapisywalne zasobu (bez readOnly i rows) — używane przy zapisie i w teście zgodności z backendem. */
export const writableKeys = def => def.sections.flatMap(s => s.fields).filter(f => !f.readOnly && f.type !== 'rows').map(f => f.key);
export { YESNO };
