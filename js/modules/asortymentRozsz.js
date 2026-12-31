// Asortyment — rozszerzenia: grupy cech, słowniki cech (natywne listy), widok „Kategoria: dodatki” (promowani producenci, tagi, cechy produktów w kategorii).
// Natywne ekrany Selly: shared/native/asortyment.js. Zapis: tylko zmienione pola → podgląd (dryRun) → potwierdzenie → zapis → weryfikacja; uprawnienia rozstrzyga serwer.
// Kolejność kategorii (przeciąganie) i wgranie logo producenta zostają w Selly (API: brak pozycji; wysyłka plików niedostępna w bezpiecznym silniku).
import { el, sellyLink, flash, loadingBox } from '../core/ui.js?v=e1beff35';
import { confirmDialog } from '../core/confirm.js?v=e1beff35';
import { api, ctx } from '../core/client.js?v=e1beff35';
import { go } from '../core/router.js?v=e1beff35';
import { guardForm } from '../core/dirty.js?v=e1beff35';
import { createNative, sellyCall, restoreForm, AGAIN_CONFLICT, AGAIN_UNSURE, unsureNote, saveOrAsk, changeList, SAVE_TIP } from './sellyNative.js?v=e1beff35';

const str = v => (v == null ? '' : String(v));
const sUrl = (route, kid) => ((ctx.boot && ctx.boot.adminUrl) || 'https://takimarket.pl/adm/') + '?a=' + route + '&kid=' + encodeURIComponent(kid);

export const screens = {
  'grupy-cech': createNative({
    id: 'grupy-cech', title: 'Grupy cech', screen: 'grupy-cech', a: 'grupyCech', recordRoute: 'grupyCech.edit', idParam: 'grupaCech', noun: 'grupy',
    recordTitle: id => 'Grupa cech nr ' + id,
    create: { title: 'Nowa grupa cech', label: 'Dodaj grupę cech', tip: 'Dodaje grupę, w której układasz wzorce cech produktów' },
    labels: { nazwa: 'Nazwa grupy', opis: 'Opis' }, fieldTips: { nazwa: 'Nazwa pokazywana przy wzorcach cech tej grupy', opis: 'Opis wewnętrzny (opcjonalny)' },
    headerTips: { 'ID': 'Numer grupy w Selly', 'Nazwa': 'Nazwa grupy cech', 'Liczba wzorców': 'Ile wzorców cech należy do grupy', 'Działanie': 'Dostępne działania w Selly (usuwanie grupy tylko tam)' },
    links: [{ href: '#/opisy', label: 'Wzorce cech', tip: 'Wzorce cech produktów (opisy zaawansowane)' }, { href: '#/slowniki', label: 'Słowniki cech', tip: 'Słowniki wartości cech' }],
  }),
  'atrybuty-grupy': createNative({
    id: 'atrybuty-grupy', title: 'Grupy atrybutów (warianty i opcje)', screen: 'atrybuty-grupy', a: 'produkty.atrybutyGrupy', recordRoute: null, noun: 'grupy atrybutów',
    create: { title: 'Nowa grupa atrybutów', label: 'Dodaj grupę atrybutów', tip: 'Dodaje grupę atrybutów (np. Kolor, Rozmiar) — zapytamy tylko przy ryzyku' },
    headerTips: { 'Id': 'Numer grupy w Selly', 'Grupa atrybutów': 'Nazwa grupy', 'Pozycja': 'Kolejność grupy', 'Wyświetlanie atrybutów': 'Jak klient wybiera atrybut (lista rozwijalna / pole wyboru)',
      'Liczba atrybutów': 'Ile atrybutów ma grupa', 'Stosowana jako filtr': 'Czy grupa jest filtrem w sklepie', 'Działanie': 'Edycja, kolejność i usuwanie grup — w Selly' },
    links: [{ href: '#/atrybuty-nazwy', label: 'Nazwy atrybutów', tip: 'Zmiana nazw atrybutów (z podglądem zmian)' }],
  }),
  slowniki: createNative({
    id: 'slowniki', title: 'Słowniki cech', screen: 'slowniki', a: 'slowniki', recordRoute: 'slowniki.edit', idParam: 'slownik', noun: 'słownika',
    recordTitle: id => 'Słownik nr ' + id,
    create: { title: 'Nowy słownik', label: 'Dodaj słownik', tip: 'Dodaje słownik wartości cech (np. Materiał, Kolor) — zapytamy tylko przy ryzyku' },
    labels: { nazwa: 'Nazwa słownika', opis: 'Opis', filtr_pozycja: 'Pozycja w filtrze', filtr_karta: 'Linkowanie na kartach produktów', is_range_filter: 'Filtr typu zakres', czy_wyszukiwarka_produktow: 'Używaj w wyszukiwarce produktów' },
    labelOf: f => { const m = /^wartosci\[(\d+)\]\[(wartosc|opis)\]$/.exec(f.name); return m ? (m[2] === 'wartosc' ? 'Wartość' : 'Opis wartości') + (m[1] === '0' ? ' (nowa)' : ' nr ' + m[1]) : null; },
    fieldTips: { filtr_pozycja: 'Kolejność tego słownika wśród filtrów w kategoriach', filtr_karta: 'Czy wartości na karcie produktu są linkami do filtrowania', is_range_filter: 'Filtr jako zakres od–do zamiast listy wyboru', czy_wyszukiwarka_produktow: 'Czy wartości słownika są przeszukiwane w wyszukiwarce' },
    headerTips: { 'ID': 'Numer słownika', 'Nazwa': 'Nazwa słownika', 'Liczba wartości': 'Ile wartości ma słownik', 'Filtr w kategoriach': 'Czy słownik jest filtrem w kategoriach sklepu', 'Filtr typu zakres': 'Filtr zakresowy (od–do)', 'Linkowanie na kartach produktów': 'Czy wartości linkują do filtrów z karty produktu', 'Filtr w zamówieniach i ofertach': 'Czy słownik jest filtrem w zamówieniach i ofertach', 'Pozycja': 'Kolejność wśród słowników', 'Działanie': 'Dostępne działania w Selly' },
    links: [{ href: '#/grupy-cech', label: 'Grupy cech', tip: 'Grupy porządkujące wzorce cech' }],
  }),
  'statusy-dostepnosci': createNative({
    id: 'statusy-dostepnosci', title: 'Statusy dostępności', screen: 'statusy-dostepnosci', a: 'configuration.productsAvailability', recordRoute: 'configuration.productsAvailabilityEdit', noun: 'statusu',
    recordTitle: id => 'Status dostępności nr ' + id,
    remove: { title: 'Usunąć status dostępności?', tip: 'Usuwa status z Selly (tylko administrator, po potwierdzeniu). Produkty z tym statusem stracą go.', effect: true, body: id => 'Status nr ' + id + ' zniknie z Selly, a produkty, które go mają, zostaną bez statusu dostępności. Tego nie da się cofnąć z panelu.' },
    create: { title: 'Nowy status dostępności', label: 'Dodaj status', tip: 'Dodaje status dostępności (np. „Wysyłka w 3 dni”) — zapytamy tylko przy ryzyku' },
    labels: { dostepnosc: 'Nazwa statusu', liczba_dni: 'Liczba dni (czas wysyłki)', ilosc_min: 'Od ilości (status automatyczny)', filtr: 'Widoczny w filtrze sklepu' },
    fieldTips: { dostepnosc: 'Tekst widoczny dla klienta przy produkcie', liczba_dni: 'Ile dni zajmuje wysyłka produktu z tym statusem (liczba całkowita)',
      ilosc_min: 'Od jakiej ilości w magazynie Selly sam nadaje ten status (statusy automatyczne)', filtr: 'Czy klient może filtrować produkty po tym statusie' },
    headerTips: { 'Status dostępności': 'Nazwa statusu widoczna dla klienta', 'Liczba dni': 'Czas wysyłki w dniach', 'Automatyczny': 'Czy Selly nadaje status sam wg ilości w magazynie',
      'Ilość': 'Od jakiej ilości status jest nadawany automatycznie', 'Filtr': 'Czy status jest w filtrze sklepu', 'Działanie': 'Edycja i usuwanie (administrator) w panelu',
      'Sklep': 'Sklep', 'Sposób wyświetlania filtra': 'Jak filtr dostępności wygląda w sklepie' },
    links: [{ href: '#/dostepnosc', label: 'Filtr dostępności', tip: 'Które statusy są w filtrze sklepu i jak filtr się wyświetla' }],
  }),
  'kategorie-tagi': createNative({
    id: 'kategorie-tagi', title: 'Tagi w kategoriach', screen: 'kategorie-tagi', a: 'kategorie.kategorieTagi', recordRoute: null, noun: 'tagu',
    headerTips: { 'Id': 'Numer kategorii w Selly', 'Kategoria': 'Kategoria, do której przypisano wybrany tag', 'Działanie': 'Dostępne działania w Selly' },
    links: [{ href: '#/kategorie-ust', label: 'Kategoria: dodatki', tip: 'Tagi przypisane do wybranej kategorii — z zapisem' },
      { href: '#/tagi-ed', label: 'Tagi', tip: 'Tagi: SEO, opisy, dodawanie' }],
  }),
  'tagi-ed': createNative({
    id: 'tagi-ed', title: 'Tagi — SEO i opisy', screen: 'tagi-ed', a: 'tags', recordRoute: 'tags.edit', noun: 'tagu', urlText: ['t'],
    recordTitle: id => 'Tag nr ' + id,
    create: { title: 'Nowe tagi', label: 'Dodaj tagi', tip: 'Dodaje jeden lub wiele tagów naraz (każdy w osobnej linii) — zapytamy tylko przy ryzyku' },
    headerTips: { 'Nazwa': 'Nazwa tagu i adres w sklepie', 'Rozmiar': 'Rozmiar tagu w chmurze tagów', 'Liczba produktów': 'Ile produktów ma ten tag', 'Liczba kategorii': 'Ile kategorii ma ten tag', 'Działanie': 'Dostępne działania w Selly (usuwanie tagu tylko tam)' },
    links: [{ href: '#/tagi', label: 'Tagi (lista)', tip: 'Zwykła lista tagów' }],
  }),
  'producenci-ed': createNative({
    id: 'producenci-ed', title: 'Producenci — strona i dostawa', screen: 'producenci-ed', a: 'producenci', recordRoute: 'producenci.producent', noun: 'producenta', urlText: ['n'],
    recordTitle: id => 'Producent nr ' + id,
    create: { title: 'Nowy producent', label: 'Dodaj producenta', tip: 'Dodaje producenta (logo wgrasz potem na karcie w „Producenci”) — zapytamy tylko przy ryzyku' },
    headerTips: { 'Producent': 'Nazwa producenta i adres w sklepie', 'Ilość produktów': 'Wszystkie / wyświetlane produkty tego producenta', 'Działanie': 'Dostępne działania w Selly (usuwanie tylko tam)' },
    links: [{ href: '#/producenci', label: 'Producenci (lista)', tip: 'Zwykła lista producentów' }, { href: '#/producenci-prowizje', label: 'Prowizje', tip: 'Prowizje producentów w programie partnerskim' }],
  }),
};

// ── Kategoria: dodatki ──────────────────────────────────────────────────────────────────────────────────────────────
const LOOK = 'Wygląd listy produktów', HOME = 'Menu i strona główna', SEO = 'Wyszukiwarki i wiek', PAY = 'Płatności', SHIP = 'Dostawa';
// pole → [sekcja, podpowiedź]; płatności i dostawy: po nazwie pola
const CAT_INFO = {
  produkty_sortowanie: [LOOK, 'W jakiej kolejności klient widzi produkty, zanim sam wybierze sortowanie'], lista_tpl: [LOOK, 'Liczba kolumn i wielkość zdjęć na liście produktów'],
  lista_tpl_podkategorie: [LOOK, 'Jednorazowo nadpisze układ listy we wszystkich podkategoriach tej kategorii'], podkategorie_wyswietlanie: [LOOK, 'Czy na stronie kategorii pokazać jej podkategorie'],
  opis_wyswietlanie: [LOOK, 'Miejsce opisu wpisanego na karcie kategorii'], tekst_promocyjny: [LOOK, 'Krótki tekst wyróżniający kategorię'], produkt_tytul_pozycja: [LOOK, 'Czy „Tytuł produktów” z karty kategorii stoi przed nazwą produktu, czy za nią'],
  menu_parametr1: [HOME, 'Dodaje w menu kategorii pozycję „Bestsellery”'], menu_parametr2: [HOME, 'Dodaje w menu kategorii pozycję „Nowości”'], glowna_pozycja: [HOME, 'Numer miejsca kategorii na stronie głównej (jak w Selly)'],
  produkty_promowane_glowna: [HOME, 'Produkty promowane w tej kategorii pojawią się też na stronie głównej sklepu'],
  html_keywords: [SEO, 'Słowa kluczowe strony kategorii (meta keywords)'], meta_noindex: [SEO, 'Wyszukiwarki, np. Google, nie pokażą strony tej kategorii'], wyswietlana_18lat: [SEO, 'Klient musi potwierdzić ukończenie 18 lat, zanim zobaczy kategorię'],
  produkt_waga: [SHIP, 'Waga przyjmowana do kosztu dostawy produktów z tej kategorii'], produkt_gabaryt: [SHIP, 'Produkty z tej kategorii liczone jak gabaryt'], transport_zero_kwota: [SHIP, 'Od jakiej wartości zamówienia dostawa jest darmowa (zł)'],
};
const catInfo = f => CAT_INFO[f.name] || (/^platnosc\d+$/.test(f.name) ? [PAY, 'Czy klient może tak zapłacić za produkty z tej kategorii'] : [SHIP, 'Czy klient może wybrać tę dostawę dla produktów z tej kategorii']);
const PARTS = [
  { screen: 'kategoria-ustawienia', route: 'kategorie.edycja', title: 'Wygląd, dostawa i płatności', save: 'Zapisz ustawienia kategorii', confirm: 'Zapisać ustawienia kategorii?', folded: true,
    tip: 'Kolejność produktów, układ listy, menu, strona główna, dozwolone płatności i dostawy. Nazwę, opisy i adres zmienisz na karcie kategorii', types: ['checkbox', 'select', 'radio', 'text', 'textarea'],
    sections: [LOOK, HOME, SEO, SHIP, PAY], info: catInfo, label: f => (f.label && f.label !== f.name ? f.label : (f.name.startsWith('platnosc') ? 'Płatność nr ' : 'Dostawa nr ') + f.name.replace(/\D/g, '')) },
  { screen: 'kategoria-promowani', route: 'kategorie.promowaniProducenci', title: 'Promowani producenci', save: 'Zapisz promowanych producentów', confirm: 'Zapisać promowanych producentów kategorii?',
    tip: 'Producenci wyróżniani w tej kategorii w sklepie', label: f => (f.name === 'zapisz_w_podkategoriach' ? 'Zapisz te ustawienia także w podkategoriach' : (f.label && f.label !== f.name ? f.label : 'Producent nr ' + f.name.replace(/\D/g, ''))) },
  { screen: 'kategoria-tagi', route: 'kategorie.kategoriaTagi', title: 'Tagi kategorii', save: 'Zapisz tagi kategorii', confirm: 'Zapisać tagi kategorii?',
    tip: 'Tagi przypisane do tej kategorii', label: f => (f.label && f.label !== f.name ? f.label : 'Tag nr ' + f.name.replace(/\D/g, '')) },
  { screen: 'kategoria-cechy', route: 'kategorie.edycjaCechProduktow', title: 'Cechy produktów w kategorii', ro: true,
    tip: 'Które cechy (grupa / słownik / filtr / alias) są używane w tej kategorii — podgląd; edycja w Selly' },
];

const tableEl = t => el('div', { class: 'table-wrap' }, el('table', null, el('thead', null, el('tr', null, t.headers.map(h => el('th', null, el('span', { title: h }, h))))),
  el('tbody', null, t.rows.map(r => el('tr', null, r.map(c => el('td', null, c)))))));

async function mountPart(host, kid, P, again) {   // again: niezapisane zaznaczenia po konflikcie (restoreForm)
  if (!again) host.replaceChildren(loadingBox('Wczytuję z Selly…'));
  const r = await sellyCall({ op: 'read', screen: P.screen, view: 'record', id: kid });
  if (again && !(r && r.ok && r.data && r.data.canSave)) { flash('', 'Formularz zostaje bez zmian: ' + ((r && r.error) || 'nie udało się pobrać aktualnych danych z Selly') + ' — spróbuj ponownie za chwilę'); return; }
  const d = r && r.ok && r.data;
  const open = sellyLink('Otwórz w Selly ↗', sUrl(P.route, kid), 'Pełny ekran w Selly, w nowej karcie');
  if (!d) { host.replaceChildren(el('p', { class: 'muted' }, (r && r.error) || 'Nie udało się wczytać (brak uprawnień lub Selly nie odpowiada).'), open); return; }
  const fields = (d.fields || []).filter(f => f.editable && (P.types || ['checkbox']).includes(f.type));
  const tables = (d.tables || []).filter(t => t.rows.length);
  if (P.ro) {
    host.replaceChildren(...tables.map(tableEl), tables.length ? null : el('p', { class: 'muted', id: 'ku_empty_' + P.screen }, 'Brak przypisanych cech w tej kategorii.'),
      el('p', { class: 'muted small' }, 'Tylko podgląd — cechy kategorii zmienisz w Selly.'), open);
    return;
  }
  const can = !!d.canSave, ctl = new Map(), orig = {}, raw = {};   // raw: wartość dokładnie z Selly (przeglądarka zmienia np. końce linii)
  const val = c => (c.type === 'checkbox' ? (c.checked ? c.dataset.on : '') : c.value);
  const input = (f, id, dis) => {
    if (f.type === 'checkbox') return el('input', { type: 'checkbox', id, 'data-on': f.onValue || 'on', checked: str(f.value) !== '' ? true : null, disabled: dis });
    if (f.type === 'select' || f.type === 'radio') {   // Selly bez zaznaczonej opcji: pusta pozycja zamiast pierwszej z listy (inaczej panel pokazałby zmianę, której nikt nie zrobił)
      const opts = f.options || [], none = !opts.some(o => o.value === f.value);
      return el('select', { id, disabled: dis }, none ? el('option', { value: str(f.value), selected: true }, '— nie wybrano —') : null, opts.map(o => el('option', { value: o.value, selected: o.value === f.value ? true : null }, o.text)));
    }
    return f.type === 'textarea' ? el('textarea', { id, rows: 2, disabled: dis }, str(f.value)) : el('input', { type: 'text', id, value: str(f.value), maxlength: 500, disabled: dis });
  };
  const nodes = new Map(fields.map(f => {
    const c = input(f, 'ku_' + P.screen + '_' + f.name.replace(/\W/g, '_'), can ? null : true), tip = P.info && P.info(f)[1];
    ctl.set(f.name, c); orig[f.name] = val(c); raw[f.name] = f.type === 'checkbox' ? val(c) : str(f.value);
    return [f, el('label', { class: 'field' + (f.type === 'checkbox' ? ' check' : '') }, el('span', { class: tip ? 'tip' : null, title: tip || null }, P.label(f)), c)];
  }));
  const rows = [...nodes.values()];
  /** Wartość pola dla ludzi: tak / nie, tekst opcji, wpisany tekst. */
  const shown = (f, v) => (!f || f.type === 'checkbox' ? (v ? 'tak' : 'nie') : f.options ? (f.options.find(o => o.value === v) || { text: v }).text : v);
  let busy = false;   // zapis w drodze — drugi klik nic nie wysyła
  const save = async () => { if (busy) return; busy = true; try { await doSave(); } finally { busy = false; } };
  const doSave = async () => {
    const changes = {}, expect = {};
    for (const [n, c] of ctl) if (val(c) !== orig[n]) { changes[n] = val(c); expect[n] = raw[n]; }
    if (!Object.keys(changes).length) { flash('', 'Bez zmian — nic do zapisania'); return; }
    const pre = await sellyCall({ op: 'save', screen: P.screen, id: kid, changes, expect, dryRun: true });
    if (pre && pre.code === 'conflict') { mountPart(host, kid, P, { mine: changes, seen: { ...orig }, text: AGAIN_CONFLICT }); return; }
    if (!pre || !pre.ok) { flash('', (pre && pre.error) || 'Nie udało się przygotować zapisu'); return; }
    if (!pre.data.diff.length) { flash('', 'Bez zmian — wartości są już takie w Selly'); return; }
    const byName = n => fields.find(x => x.name === n), lbl = n => (byName(n) ? P.label(byName(n)) : n);
    const body = el('div', null, el('p', null, 'Do Selly zostanie zapisane:'),
      el('ul', null, pre.data.diff.map(x => el('li', null, el('strong', null, lbl(x.name) + ': '), (shown(byName(x.name), x.before) || '(puste)') + ' → ' + (shown(byName(x.name), x.after) || '(puste)')))),
      pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null);
    return saveOrAsk(pre, go => { confirmDialog({ id: 'kuConfirm', title: P.confirm, body, confirmLabel: 'Zapisz w Selly', focus: 'cancel', onConfirm: ({ close }) => go(close) }); }, async (extra, close) => {
      const w = await sellyCall({ op: 'save', screen: P.screen, id: kid, changes, expect, ...extra });
      close();
      if (!w || !w.ok) {
        if (w && w.code === 'conflict') mountPart(host, kid, P, { mine: changes, seen: { ...orig }, text: AGAIN_CONFLICT });
        else flash('', 'Zapis nie powiódł się: ' + ((w && w.error) || 'błąd') + unsureNote(w));
        return;
      }
      flash('', w.data.verified ? 'Zapisano w Selly i sprawdzono' : 'Selly przyjęło zapis, ale nie potwierdziło pól — sprawdź w Selly');
      const bad = w.data.verified ? [] : w.data.mismatches || [];
      mountPart(host, kid, P, bad.length ? { mine: Object.fromEntries(Object.entries(changes).filter(([n]) => bad.includes(n))), seen: { ...orig }, text: AGAIN_UNSURE } : undefined);
    });
  };
  const chgs = changeList('kuChgs_' + P.screen);
  const upd = () => chgs.set(can ? fields.filter(f => val(ctl.get(f.name)) !== orig[f.name]).map(f => ({ label: P.label(f), before: shown(f, orig[f.name]), after: shown(f, val(ctl.get(f.name))) })) : []);
  host.oninput = upd; host.onchange = upd;
  host.replaceChildren(el('p', { class: 'muted small tip', title: P.tip }, P.tip + '.'),
    rows.length && P.sections ? el('div', null, P.sections.map(s => { const g = fields.filter(f => P.info(f)[0] === s); return g.length ? el('fieldset', { class: 'pz-group' }, el('legend', null, s), g.map(f => nodes.get(f))) : null; }))
      : rows.length ? el('div', { class: 'ku-list' }, rows) : el('p', { class: 'muted' }, 'Selly nie zwróciło żadnych pozycji do wyboru.'),
    chgs.node,
    el('div', { class: 'ord-actions' },
      can && rows.length ? el('button', { type: 'button', class: 'primary', id: 'kuSave_' + P.screen, write: 'kategorie', title: SAVE_TIP, onclick: save }, P.save) : null, open),
    can ? null : el('p', { class: 'muted small' }, 'Tylko podgląd — zapis niedostępny. Zmienisz w Selly.'));
  guardForm(host, () => can && [...ctl].some(([n, c]) => val(c) !== orig[n]));
  if (again) { const m = restoreForm(again, fields, ctl, f => P.label(f)); upd(); host.prepend(m); m.focus(); }
}

let seq = 0;
async function mountCat(host, params) {
  const my = ++seq;
  const kid = params && params.query ? params.query.get('kid') || '' : '';
  const head = el('div', { class: 'page-toolbar' }, el('div', { class: 'pt-title' }, el('h2', null, 'Kategoria: dodatki'),
    el('p', { class: 'muted' }, 'Wygląd, dostawa, płatności, promowani producenci, tagi i cechy wybranej kategorii — na żywo z Selly, z Twoimi uprawnieniami')),
    el('div', { class: 'pt-actions' }, el('a', { href: '#/kategorie-tagi', class: 'btn-secondary', id: 'kuTagCats', title: 'Odwrotnie: wybierz tag i zobacz jego kategorie' }, 'Tagi w kategoriach'),
      el('a', { href: '#/kategorie', class: 'btn-secondary', title: 'Drzewo kategorii i karty kategorii' }, 'Kategorie')));
  const sel = el('select', { id: 'kuCat', title: 'Wybierz kategorię' }, el('option', { value: '' }, '— wybierz kategorię —'));
  host.replaceChildren(head, el('label', { class: 'field' }, el('span', null, 'Kategoria'), sel));
  try {
    const o = await api('res:options', { res: 'kategorie' });
    if (my !== seq) return;
    for (const x of (o.options || [])) sel.append(el('option', { value: str(x.value), selected: str(x.value) === kid ? true : null }, '  '.repeat(Math.min(+x.depth || 0, 6)) + str(x.label)));
  } catch (e) { host.append(el('p', { class: 'muted' }, 'Nie udało się pobrać listy kategorii — podaj numer w adresie (?kid=…).')); }
  // lista wraca od razu do bieżącej kategorii: gdy użytkownik zrezygnuje z wyjścia (niezapisane zmiany), pokazuje tę, której formularz jest na ekranie
  sel.addEventListener('change', () => { const want = sel.value; sel.value = kid; go('/kategorie-ust' + (want ? '?kid=' + encodeURIComponent(want) : '')); });
  if (!/^\d{1,12}$/.test(kid)) { host.append(el('p', { class: 'muted' }, 'Wybierz kategorię, aby zobaczyć jej producentów, tagi i cechy.')); return; }
  host.append(...PARTS.map(P => {
    const body = el('div', { class: 'pz-body' });
    let loaded = false;
    const det = el('details', { class: 'pz-sec', id: 'kuSec_' + P.screen, open: P.ro || P.folded ? null : true }, el('summary', { title: P.tip }, P.title), body);
    const load = () => { if (!loaded) { loaded = true; mountPart(body, kid, P); } };
    det.addEventListener('toggle', () => { if (det.open) load(); });
    if (det.open) load();
    return det;
  }));
}
screens['kategorie-ust'] = { id: 'kategorie-ust', title: 'Kategoria: dodatki', mount: mountCat, unmount() { seq++; } };
