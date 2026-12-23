// Karta produktu — nagłówek „w jednym spojrzeniu”: miniatura, nazwa (edycja w miejscu), identyfikatory, kafelki ceny / stanu / widoczności / kategorii
// i stan automatu cen; „Co nie gra” i odpowiednik z poprzedniego roku (counterpartStatus) oraz opcje tworzenia (bez wysyłki / cena później).
// Reguły i progi: lib/productCheck.js (ładowany po pokazaniu karty — nie wydłuża startu); odpowiednik: products:counterpart (odczyt z kopii panelu).
// Przeniesione z produktKarta.js bez zmian zachowania (k = stan karty); jeden plik = jedno żądanie przy otwarciu karty (budżet perf).
import { el, money, flash, cnt } from '../core/ui.js?v=1ab7f940';
import { api } from '../core/client.js?v=1ab7f940';

const isUrl = v => typeof v === 'string' && /^https?:\/\//i.test(v);
const isOn = v => v === true || v === 1 || v === '1' || v === 'true';
const str = v => (v == null ? '' : String(v));
const num = v => (v == null || v === '' || isNaN(Number(v)) ? '—' : String(Number(v)));
const LV_LABEL = { wazne: 'ważne', uwaga: 'uwaga', info: 'informacja' };
const newOp = () => 'pn-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
export const UNITS = [[1, 'szt.'], [2, 'g'], [3, 'kg'], [4, 'mb'], [5, 'm²'], [6, 'm³'], [7, 'opak.']];
// Automat cen w nagłówku: stan z price:list (kopia panelu). Krótkie etykiety — pełne opisy stanów: modules/cenyAuto.js AUTO_STATE (zakładka Ceny).
const AUTO_SHORT = { none: ['bez kalkulacji', 'neutral', 'Ceny tego produktu nie były zapisane z kalkulatora — automat nie ma czego przełączać'], off: ['wyłączony', 'neutral', 'Ceny w Selly zmieniasz sam'],
  on: ['włączony', 'ok', 'Panel sam zmieni ceny w Selly, gdy zacznie się kolejny okres wg kalendarza'], manual: ['wstrzymany', 'warn', 'Ktoś zmienił cenę bezpośrednio w Selly — panel jej nie nadpisze'],
  error: ['błąd zapisu', 'bad', 'Ostatni zapis cen do Selly się nie udał — panel ponowi następnej nocy'], hold: ['wstrzymany', 'warn', 'Automat czeka na decyzję'], review: ['do zatwierdzenia', 'warn', 'Ustawienia kalkulatora zmieniły się po zapisie cen — zatwierdź nowe ceny'] };

/** k: { creating, id, p, r, dicts, reg, stockList, whName, tabHref, tabClick, fix, visSwitch, refBox, live } → { hero, facts, loadAuto } */
export function cardHead(k) {
  const { creating, id, p, r, dicts, reg, stockList, whName, tabHref, tabClick, fix, visSwitch, refBox, live } = k;
  /** Neutralna ikona „brak zdjęcia” (obrazek w kolorze tekstu pomocniczego) — bez tekstu; opis w podpowiedzi odsyłacza. */
  function noPhotoIcon() {
    const NS = 'http://www.w3.org/2000/svg', mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
    const svg = mk('svg', { class: 'pk-thumb-none', viewBox: '0 0 24 24', width: '28', height: '28', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' });
    svg.append(mk('rect', { x: '3', y: '4.5', width: '18', height: '15', rx: '2' }), mk('circle', { cx: '8.5', cy: '9.5', r: '1.5' }), mk('path', { d: 'M21 15.5l-4.5-4.5L8 19.5' }));
    return svg;
  }
  /**
   * Nazwa produktu edytowana w nagłówku: klik w nazwę albo „✎” → pole; Enter / wyjście z pola = zmiana trafia do pola „Nazwa produktu”
   * (ten sam rejestr, zwykły pasek zapisu z podglądem); Esc = anuluj. Pusta nazwa nie jest przyjmowana.
   */
  function titleRow() {
    const nm = reg.get('name');
    const h = el('h2', { id: 'prodTitle', title: 'Kliknij, aby zmienić nazwę produktu' }, p.name || 'Produkt ' + id);
    const pen = el('button', { type: 'button', class: 'ghost small pk-title-edit', id: 'prodTitleEdit', 'aria-label': 'Zmień nazwę produktu', title: 'Zmień nazwę produktu (zapis paskiem „Zapisz zmiany”)' }, '✎');
    const input = el('input', { type: 'text', id: 'prodTitleInput', class: 'pk-title-in', maxlength: '500', 'aria-label': 'Nazwa produktu', hidden: true });
    const row = el('div', { class: 'pk-title-row' }, h, pen, input);
    let editing = false;
    const stop = (commit, refocus) => {
      if (!editing) return;
      editing = false;
      const v = input.value.trim();
      input.hidden = true; h.hidden = false; pen.hidden = false; row.classList.remove('editing');
      if (commit && v && v !== nm.input.value) { nm.input.value = v; nm.input.dispatchEvent(new Event('input', { bubbles: true })); }
      if (refocus) pen.focus();
    };
    const start = () => {
      if (editing) return;
      editing = true;
      input.value = nm.input.value; h.hidden = true; pen.hidden = true; input.hidden = false; row.classList.add('editing');
      input.focus(); input.select();
    };
    h.addEventListener('click', start); pen.addEventListener('click', start);
    input.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); stop(true, true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); stop(false, true); }   // Esc tylko anuluje edycję — nie wraca do listy
    });
    input.addEventListener('blur', () => stop(true, false));
    return row;
  }
  const factL = (label, tip) => el('span', { class: 'pk-fl tip', title: tip }, label);
  let hero = null, facts = null;
  const autoFact = el('div', { class: 'ord-fact', id: 'prodFactAuto' });
  if (!creating) {
    const ids = [['ID', id, 'Numer produktu w Selly'], ['Symbol', p.product_symbol, 'Wewnętrzny symbol produktu'], ['EAN', p.ean, 'Kod kreskowy produktu'], ['Kod producenta', p.product_code, 'Kod nadany przez producenta']].filter(x => str(x[1]) !== '');
    const marks = [isOn(p.has_variants) ? ['z wariantami', 'Produkt ma warianty — ich ceny i stany są w sekcji „Warianty i atrybuty”', 'warianty'] : null, isOn(p.kit) ? ['zestaw', 'Produkt jest zestawem innych produktów', ''] : null].filter(Boolean);
    hero = el('div', { class: 'pk-hero' },
      el('a', { class: 'pk-thumb', id: 'prodThumb', href: tabHref('zdjecia'), onclick: tabClick('zdjecia'), 'aria-label': isUrl(p.main_photo) ? 'Zdjęcie główne — otwórz zakładkę Zdjęcia' : 'Brak zdjęcia — otwórz zakładkę Zdjęcia', title: isUrl(p.main_photo) ? 'Zdjęcie główne — otwiera zakładkę „Zdjęcia”' : 'Brak zdjęcia — dodaj w Treści i zdjęcia → Zdjęcia' },
        isUrl(p.main_photo) ? el('img', { src: p.main_photo, alt: '', loading: 'lazy' }) : noPhotoIcon()),
      el('div', { class: 'card-head pk-hero-main' },
        titleRow(),
        el('div', { class: 'sub pk-ids' }, ids.map(([label, v, tip]) => el('span', { class: 'pk-id', title: tip }, label + ' ', el('strong', null, str(v)))),
          marks.map(([label, tip, tab]) => (tab ? el('a', { class: 'ord-mark pre', href: tabHref(tab), onclick: tabClick(tab), title: tip }, label) : el('span', { class: 'ord-mark pre', title: tip }, label))))));
    // cena: detal + poziomy skrótowo
    const priceN = Number(p.price) || 0, vatN = p.vat_rate == null || p.vat_rate === '' ? NaN : Number(p.vat_rate), prevN = Number(p.previous_price) || 0;
    const lv = [1, 2, 3].map(i => Number(p['discount_price_level_' + i]) || 0);
    const priceFact = el('div', { class: 'ord-fact', id: 'prodFactPrice' }, factL('Cena', 'Cena brutto zapisana w Selly (z kopii panelu). Zmienisz ją w sekcji „Ceny i sprzedaż” — ręcznie albo kalkulatorem.'),
      el('a', { class: 'ord-fact-big pk-fact-a' + (priceN > 0 ? '' : ' pk-bad'), href: tabHref('ceny'), onclick: tabClick('ceny'), title: 'Otwiera zakładkę „Ceny”' }, priceN > 0 ? money(priceN) + ' zł' : 'brak ceny'),
      priceN > 0 ? el('span', { class: 'muted small' }, isFinite(vatN) ? 'netto ' + money(priceN / (1 + vatN / 100)) + ' zł · VAT ' + vatN + '%' : 'brak stawki VAT', prevN > priceN ? [' · ', el('s', { title: 'Cena poprzednia (przed obniżką)' }, money(prevN))] : null) : null,
      lv.some(Boolean) ? el('span', { class: 'muted small tip', id: 'prodFactLevels', title: 'Ceny poziomów cenowych 1–3 (hurt), brutto; „—” = bez osobnej ceny' }, 'Poziomy: ' + lv.map(v => (v ? money(v) : '—')).join(' · ')) : null);
    // stan: łącznie + podział na magazyny (pełny w podpowiedzi)
    const whRows = stockList.map(x => [x.name || whName(x.warehouse_id != null ? x.warehouse_id : x.id), Number(x.quantity) || 0]);
    const qtyN = p.quantity != null && p.quantity !== '' ? Number(p.quantity) : whRows.length ? whRows.reduce((a, x) => a + x[1], 0) : null;
    const unit = (UNITS.find(u => String(u[0]) === str(p.unit_of_measure)) || [0, 'szt.'])[1];
    const whIn = whRows.filter(x => x[1]);
    const stockTip = (whRows.length ? 'Stan w magazynach (Selly, na żywo):\n' + whRows.map(([n, q]) => n + ': ' + num(q)).join('\n') : r.stockError ? 'Nie udało się pobrać podziału na magazyny z Selly.' : 'Suma stanów ze wszystkich magazynów wg Selly.')
      + '\nSzczegóły i korekty: sekcja „Magazyn i wysyłka”.';
    const stockFact = el('div', { class: 'ord-fact', id: 'prodFactStock' }, factL('Stan', 'Stan łącznie wg Selly; pod spodem podział na magazyny'),
      el('a', { class: 'ord-fact-big pk-fact-a' + (qtyN != null && qtyN < 0 ? ' pk-bad' : qtyN === 0 ? ' pk-zero' : ''), href: tabHref('magazyn'), onclick: tabClick('magazyn'), title: stockTip }, qtyN == null ? '—' : num(qtyN) + ' ' + unit),
      whIn.length ? el('span', { class: 'muted small tip', id: 'prodFactWh', title: stockTip }, whIn.slice(0, 2).map(([n, q]) => n + ' ' + num(q)).join(' · ') + (whIn.length > 2 ? ' · +' + (whIn.length - 2) : '')) : null,
      p.availability ? el('span', { class: 'muted small', title: 'Komunikat o dostępności pokazywany w sklepie' }, str(p.availability)) : null);
    // kategoria i producent
    const nameOf = (list, v) => { const it = (list || []).find(x => String(x.id) === str(v)); return it ? it.name : ''; };
    const catName = nameOf(dicts.categories, p.category_id), prdName = nameOf(dicts.producers, p.producer_id);
    const catFact = el('div', { class: 'ord-fact', id: 'prodFactCat' }, factL('Kategoria', 'Kategoria główna produktu w sklepie (pełna ścieżka) i producent'),
      el('button', { type: 'button', class: 'linkbtn pk-cat' + (catName ? '' : ' pk-bad'), title: (catName || 'Produkt nie ma kategorii głównej') + ' — przechodzi do pola „Kategoria główna”', onclick: () => fix('cat') }, catName || (Number(p.category_id) ? 'nr ' + p.category_id : 'brak kategorii')),
      prdName ? el('span', { class: 'muted small', title: 'Producent' }, prdName) : null);
    const visFact = el('div', { class: 'ord-fact', id: 'prodFactVis' }, factL('Widoczność', 'Czy klienci widzą produkt w sklepie'), visSwitch);
    autoFact.replaceChildren(factL('Automat cen', 'Automatyczne zmiany cen wg kalendarza okresów (szczyt, przedszczyt, wyprzedaż)'), el('span', { class: 'muted small', id: 'prodAutoState' }, 'sprawdzam…'));
    facts = el('div', { class: 'ord-facts pk-facts', id: 'prodFacts' }, priceFact, stockFact, visFact, catFact, autoFact);
    refBox.hidden = false; refBox.className = 'pk-ref pk-status';
    refBox.replaceChildren(el('div', { class: 'pk-ref-head' }, el('strong', null, 'Co nie gra'), el('span', { class: 'muted small' }, 'sprawdzam…')));
  }
  /** Stan automatu cen do nagłówka: jedno zapytanie do kopii panelu (price:list — bez Selly), po pokazaniu karty. Błąd / brak prawa = „—”. */
  async function loadAuto() {
    const set = (...kids) => autoFact.replaceChildren(autoFact.firstChild, ...kids);
    try {
      const d = await api('price:list', { q: String(id), pageSize: 10 });
      if (!live()) return;
      const row = ((d && d.rows) || []).find(x => String(x.id) === String(id));
      const a = (row && row.auto) || { state: 'none' }, key = a.review && a.state === 'on' ? 'review' : AUTO_SHORT[a.state] ? a.state : 'none', [label, tone, tip] = AUTO_SHORT[key];
      set(el('a', { class: 'pk-auto ' + tone, id: 'prodAutoState', href: tabHref('ceny'), onclick: tabClick('ceny'), title: tip + '. Szczegóły i przełącznik: zakładka „Ceny”.' }, label),
        key === 'on' && a.next && a.next.ms ? el('span', { class: 'muted small', title: 'Najbliższa zmiana okresu wg kalendarza' }, 'zmiana: ' + new Date(a.next.ms).toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' }) + (a.next.label ? ' → ' + a.next.label : '')) : null);
    } catch (e) { if (live()) set(el('span', { class: 'muted', id: 'prodAutoState', title: 'Nie udało się sprawdzić stanu automatu cen — zobacz zakładkę „Ceny”' }, '—')); }
  }
  return { hero, facts, loadAuto };
}

/** k: { creating, id, p, reg, refresh, updNet, live, tabBtns, navBtns, fix, getBody, ISSUE_TAB, FIX, TAB_GROUP } */
export function counterpartStatus(k) {
  const { creating, id, p, reg, refresh, updNet, live, tabBtns, navBtns, fix, getBody, FIX, TAB_GROUP } = k;
  // uwagi SEO poprawia się w zakładce „SEO” (mapa z karty nie zna nowych kluczy)
  const SEO_KEYS = ['seoTitle', 'seoDesc', 'seoTitleLong', 'seoDescLong', 'seoDupTitle', 'seoDupUrl', 'seoOldYear'];
  const ISSUE_TAB = { ...k.ISSUE_TAB, ...Object.fromEntries(SEO_KEYS.map(x => [x, 'seo'])) };
  const goSeo = () => { const b = tabBtns.get('seo'); if (b) b.click(); };
  const createOp = newOp();   // jeden klucz operacji na formularz: ponowione „Utwórz” nie założy drugiego produktu
  const RS = { PC: null, ref: null, cands: [], virtual: false, seq: 0, looked: false, timer: 0, open: false };
  const optVirtual = el('input', { type: 'checkbox', id: 'prodNewVirtual' }), optLater = el('input', { type: 'checkbox', id: 'prodNewLater' });
  const newOpts = () => ({ ...(optVirtual.checked ? { virtual: true } : {}), ...(optLater.checked ? { priceLater: true } : {}) });
  const valOf = k => { const e = reg.get(k); return e ? e.value() : ''; };
  const seoVal = k => (reg.get(k) ? valOf(k) : str(p[k]));   // pola SEO: z formularza, a gdy zakładka jeszcze nie powstała — z danych produktu
  const curFields = () => ({ html_title: seoVal('html_title'), html_description: seoVal('html_description'), product_rewrite: seoVal('product_rewrite'), name: valOf('name'), category_id: valOf('category_id'), producer_id: valOf('producer_id'), price: valOf('price'), vat_rate: valOf('vat_rate'), price_purchase: valOf('price_purchase'),
    weight: valOf('weight'), length: valOf('length'), width: valOf('width'), height: valOf('height'), warehouse_id: valOf('warehouse_id'), warehouse_localisation: valOf('warehouse_localisation'), ean: valOf('ean'),
    content_html: valOf('content_html'), photo: creating ? true : isUrl(p.main_photo) || Number(p.photo_nr) > 0, quantity: creating ? 0 : p.quantity, visible: !!valOf('visible'), virtual: creating ? optVirtual.checked : RS.virtual });
  const refBox = el('div', { class: 'pk-ref', id: 'prodRefBox', hidden: true });
  function copyFromRef() {
    const ref = RS.ref; let n = 0;
    if (!ref || !RS.PC) return;
    for (const k of RS.PC.COPY_FIELDS) {
      const e = reg.get(k), v = ref.fields[k];
      if (!e || v == null || v === '' || !e.input) continue;
      if (e.kind === 'check') { if (!isOn(v) || e.input.checked) continue; e.input.checked = true; e.input.dispatchEvent(new Event('change', { bubbles: true })); n++; continue; }
      if (String(e.input.value).trim() !== '' && !(Number(e.input.value) === 0 && (e.kind === 'num' || e.kind === 'int'))) continue;   // kopiujemy tylko do pustych pól
      const want = e.kind === 'num' || e.kind === 'int' ? (Number(String(v).replace(',', '.')) ? String(Number(String(v).replace(',', '.'))) : '') : String(v);
      if (!want) continue;
      e.input.value = want;
      if (String(e.input.value) !== want) { e.input.value = ''; continue; }   // lista bez takiej pozycji (np. kategoria usunięta): zostaje puste
      e.input.dispatchEvent(new Event(e.kind === 'select' ? 'change' : 'input', { bubbles: true })); e.touched = true; n++;
    }
    updNet(); refresh(); paintRef();
    flash('', n ? 'Skopiowano z odpowiednika: ' + cnt(n, 'pole', 'pola', 'pól') + ' (tylko puste pola; EAN, symbol i adres są własne dla produktu)' : 'Nie było czego kopiować — pola, które ma odpowiednik, są już wypełnione');
  }
  function paintRef() {
    const PC = RS.PC;
    if (!PC || !RS.looked) return;
    const ref = RS.ref, all = PC.check(PC.facts(curFields()), ref ? ref.facts : null);
    // przy tworzeniu braki zwykłe pokazują pola wymagane — tu tylko to, co wynika z porównania z odpowiednikiem
    // …a braki, które odpowiednik ma uzupełnione, zwijamy do jednej linii (na telefonie lista zasłaniałaby formularz); różnice pokazujemy zawsze
    const refHas = all.filter(i => i.ref !== undefined && i.k.indexOf('diff') !== 0);
    if (!creating) { paintStatus(PC, ref, all, refHas); return; }
    const issues = all.filter(i => i.k.indexOf('diff') === 0);
    const canCopy = !!ref && refHas.length > 0;
    refBox.hidden = !ref && !issues.length && !(creating && String(valOf('name')).trim().length >= 3);
    if (refBox.hidden) return;
    const pick = RS.cands.length > 1 ? el('select', { id: 'prodRefPick', 'aria-label': 'Inny odpowiednik', title: 'Inny produkt o tej samej nazwie bez roku — wybierz, z którym porównać', onchange: ev => lookupRef(ev.target.value) },
      RS.cands.map(c => el('option', { value: c.id, selected: !!ref && c.id === ref.id }, c.name))) : null;
    refBox.replaceChildren(
      el('div', { class: 'pk-ref-head' },
        el('strong', { class: 'tip', title: 'Odpowiednik = ten sam produkt z poprzedniego roku (ta sama nazwa bez roku, np. „Korona OTK 2025” dla „Korona OTK 2026”; rodziny produktów z Raportów sprzedaży). Służy do podpowiedzi i ostrzeżeń — niczego nie zmienia sam.' }, creating ? 'Odpowiednik z poprzedniego roku: ' : 'Co nie gra' + (ref ? ' · odpowiednik: ' : '')),
        ref ? el('a', { href: '#/produkty/' + encodeURIComponent(ref.id), id: 'prodRefLink', target: creating ? '_blank' : null, rel: creating ? 'noopener' : null, title: 'Otwiera kartę odpowiednika' + (creating ? ' w nowej karcie' : '') }, ref.name)
          : creating ? el('span', { class: 'muted', id: 'prodRefNone' }, 'nie znaleziono (szukamy tej samej nazwy z innym rokiem)') : null,
        pick, el('span', { class: 'spacer' }),
        canCopy || (creating && ref) ? el('button', { type: 'button', class: 'secondary small', id: 'prodRefCopy', title: 'Wpisuje do PUSTYCH pól formularza dane odpowiednika: kategorię, producenta, VAT, wagę, wymiary, magazyn, lokalizację, cenę zakupu, opisy. Nie kopiuje nazwy, EAN, symbolu ani ceny sprzedaży. Nic nie zapisuje — sprawdź i zapisz sam.', onclick: copyFromRef },
          creating ? 'Skopiuj dane z: ' + ref.name.slice(0, 40) : 'Skopiuj brakujące dane z odpowiednika') : null),
      creating && refHas.length ? el('details', { class: 'pk-refhas', id: 'prodRefHas' },
        el('summary', { title: 'Dane, które odpowiednik ma uzupełnione, a w tym formularzu są jeszcze puste — „Skopiuj dane” wpisze je do pustych pól' }, 'Odpowiednik ma dane, których tu jeszcze brak: ' + refHas.length),
        el('ul', { class: 'pk-issues' }, refHas.map(it => el('li', { 'data-k': it.k, 'data-lv': it.lv }, PC.describe(it, ''))))) : null,
      issues.length ? el('ul', { class: 'pk-issues', id: 'prodIssues' }, issues.map(it => el('li', { 'data-k': it.k, 'data-lv': it.lv },
        el('span', { class: 'pk-lv ' + it.lv, title: it.lv === 'wazne' ? 'Ważne: wpływa na sprzedaż albo wysyłkę' : it.lv === 'uwaga' ? 'Uwaga: warto poprawić' : 'Informacja' }, LV_LABEL[it.lv]),
        el('span', { title: (PC.ISSUES[it.k] || {}).tip || null }, PC.describe(it, ref ? ref.name : '')),
        tabBtns.has(ISSUE_TAB[it.k]) ? el('button', { type: 'button', class: 'linkbtn', title: 'Przechodzi do pola i je podświetla', onclick: () => fix(it.k) }, 'popraw') : null)))
        : ref && !(creating && refHas.length) ? el('div', { class: 'muted small', id: 'prodRefOk' }, creating ? 'Dane zgodne z odpowiednikiem — nic nie odbiega.' : 'Wszystko gra ✓') : null);
  }
  const LV_TIP = { wazne: 'Ważne: wpływa na sprzedaż albo wysyłkę', uwaga: 'Uwaga: warto poprawić', info: 'Informacja' };
  const LV_CNT = { wazne: ['ważna', 'ważne', 'ważnych'], uwaga: ['uwaga', 'uwagi', 'uwag'], info: ['informacja', 'informacje', 'informacji'] };
  const REF_TIP = 'Odpowiednik = ten sam produkt z poprzedniego roku (ta sama nazwa bez roku, np. „Korona OTK 2025” dla „Korona OTK 2026”; rodziny produktów z Raportów sprzedaży). Służy do podpowiedzi i ostrzeżeń — niczego nie zmienia sam.';
  /**
   * Stan „Co nie gra” w nagłówku karty: liczniki ważne / uwaga / informacja, pierwsza ważna uwaga jednym wierszem i jedna akcja główna („Uzupełnij wagę”).
   * Pełna lista (#prodIssues) i odpowiednik z poprzedniego roku rozwijają się na żądanie; liczniki uwag trafiają też na pozycje nawigacji sekcji.
   */
  function paintStatus(PC, ref, issues, refHas) {
    const order = ['wazne', 'uwaga', 'info'], by = lv => issues.filter(i => i.lv === lv);
    const top = by('wazne')[0] || null, sorted = order.flatMap(by);
    const hadFocus = refBox.contains(document.activeElement) && document.activeElement.id;
    const pick = RS.cands.length > 1 ? el('select', { id: 'prodRefPick', 'aria-label': 'Inny odpowiednik', title: 'Inny produkt o tej samej nazwie bez roku — wybierz, z którym porównać', onchange: ev => lookupRef(ev.target.value) },
      RS.cands.map(c => el('option', { value: c.id, selected: !!ref && c.id === ref.id }, c.name))) : null;
    const toggle = issues.length || ref ? el('button', { type: 'button', class: 'ghost small', id: 'prodIssuesToggle', 'aria-expanded': String(RS.open), 'aria-controls': 'prodIssuesWrap',
      title: 'Pokazuje / chowa pełną listę uwag i odpowiednik z poprzedniego roku', onclick: () => { RS.open = !RS.open; paintRef(); } },
      (RS.open ? 'Zwiń' : issues.length ? 'Wszystkie uwagi (' + issues.length + ')' : 'Odpowiednik') + (RS.open ? ' ▴' : ' ▾')) : null;
    refBox.hidden = false;
    refBox.className = 'pk-ref pk-status' + (top ? ' has-wazne' : issues.length ? '' : ' ok');
    refBox.replaceChildren(
      el('div', { class: 'pk-ref-head' },
        el('strong', { class: 'tip', title: 'Automatyczne sprawdzenie danych produktu: braki oraz różnice względem odpowiednika z poprzedniego roku. Samo niczego nie zmienia.' }, 'Co nie gra'),
        el('span', { class: 'pk-score tip', id: 'prodScore', title: 'Kompletność: ile potrzebnych danych produkt ma uzupełnione (zdjęcie, opis, waga, wymiary, EAN…). Liczona na bieżąco z formularza, więc zmienia się przed zapisem; bez porównania powtórzeń tytułów i adresów SEO między produktami (to widać w „Co nie gra” i na liście).' }, 'Kompletność ' + PC.score(issues) + '%'),
        issues.length ? el('span', { class: 'pk-cnts', id: 'prodIssueCounts' }, order.filter(lv => by(lv).length).map(lv => el('span', { class: 'pk-lv ' + lv, 'data-lv': lv, title: LV_TIP[lv] }, cnt(by(lv).length, ...LV_CNT[lv]))))
          : el('span', { class: 'pk-allok', id: 'prodRefOk' }, 'Wszystko gra ✓'),
        top ? el('span', { class: 'pk-first', id: 'prodIssueFirst', title: (PC.ISSUES[top.k] || {}).tip || null }, PC.describe(top, ref ? ref.name : '')) : null,
        el('span', { class: 'spacer' }), toggle,
        top && FIX[top.k] ? el('button', { type: 'button', class: 'primary', id: 'prodNextAct', title: 'Najważniejsza rzecz do poprawy: przechodzi do właściwego pola i je podświetla', onclick: () => fix(top.k) }, FIX[top.k][0]) : null),
      el('div', { class: 'pk-ref-more', id: 'prodIssuesWrap', hidden: !RS.open },
        ref || pick ? el('div', { class: 'pk-ref-row' }, el('span', { class: 'tip', title: REF_TIP }, 'Odpowiednik z poprzedniego roku:'),
          ref ? el('a', { href: '#/produkty/' + encodeURIComponent(ref.id), id: 'prodRefLink', title: 'Otwiera kartę odpowiednika' }, ref.name) : el('span', { class: 'muted' }, 'nie wybrano'), pick,
          ref && refHas.length ? el('button', { type: 'button', class: 'secondary small', id: 'prodRefCopy', title: 'Wpisuje do PUSTYCH pól formularza dane odpowiednika: kategorię, producenta, VAT, wagę, wymiary, magazyn, lokalizację, cenę zakupu, opisy. Nie kopiuje nazwy, EAN, symbolu ani ceny sprzedaży. Nic nie zapisuje — sprawdź i zapisz sam.', onclick: copyFromRef }, 'Skopiuj brakujące dane z odpowiednika') : null) : null,
        issues.length ? el('ul', { class: 'pk-issues', id: 'prodIssues' }, sorted.map(it => el('li', { 'data-k': it.k, 'data-lv': it.lv },
          el('span', { class: 'pk-lv ' + it.lv, title: LV_TIP[it.lv] }, LV_LABEL[it.lv]),
          el('span', { title: (PC.ISSUES[it.k] || {}).tip || null }, PC.describe(it, ref ? ref.name : '')),
          SEO_KEYS.includes(it.k) ? (tabBtns.has('seo') ? el('button', { type: 'button', class: 'linkbtn', title: 'Otwiera zakładkę „SEO” (tytuł, opis i adres strony)', onclick: goSeo }, 'popraw') : null)
            : FIX[it.k] && (tabBtns.has(ISSUE_TAB[it.k]) || it.k === 'hiddenStock') ? el('button', { type: 'button', class: 'linkbtn', title: 'Przechodzi do pola i je podświetla', onclick: () => fix(it.k) }, 'popraw') : null))) : null));
    if (hadFocus) { const again = document.getElementById(hadFocus); if (again) again.focus({ preventScroll: true }); }
    // liczniki uwag przy sekcjach nawigacji
    for (const [g, a] of navBtns) {
      const n = issues.filter(i => TAB_GROUP[ISSUE_TAB[i.k]] === g).length, worst = order.find(lv => issues.some(i => i.lv === lv && TAB_GROUP[ISSUE_TAB[i.k]] === g)), b = a.querySelector('.pk-navi-n');
      b.hidden = !n; b.textContent = n ? String(n) : ''; b.className = 'pk-navi-n' + (worst ? ' ' + worst : ''); b.title = n ? 'Uwagi „Co nie gra” w tej sekcji: ' + n : '';
    }
  }
  const schedRef = () => { clearTimeout(RS.timer); RS.timer = setTimeout(() => { if (live()) paintRef(); }, 150); };
  async function lookupRef(refId) {
    const seq = ++RS.seq, name = String(valOf('name')).trim();
    try {
      if (!RS.PC) RS.PC = (await import('../lib/productCheck.js?v=1ab7f940')).PC;
      let d = { ref: null, candidates: [] };
      if (!creating || name.length >= 3) d = await api('products:counterpart', { ...(creating ? { name } : { id }), ...(refId ? { refId } : {}) });
      if (seq !== RS.seq || !live()) return;
      RS.ref = d.ref || null; RS.cands = d.candidates || []; RS.virtual = !!d.virtual; RS.looked = true;
      paintRef();
    } catch (e) { if (seq === RS.seq && live()) { RS.looked = true; RS.ref = null; if (!RS.PC && !creating) refBox.hidden = true; paintRef(); } }   // podpowiedź jest dodatkiem: błąd nie blokuje formularza
  }
  let nameTimer = 0;
  if (creating) reg.get('name').input.addEventListener('input', () => { clearTimeout(nameTimer); nameTimer = setTimeout(() => { if (live()) lookupRef(); }, 500); });
  for (const b of [optVirtual, optLater]) b.addEventListener('change', () => { getBody().classList.toggle('pk-virtual', optVirtual.checked); getBody().classList.toggle('pk-later', optLater.checked); schedRef(); });
  return { createOp, RS, optVirtual, optLater, newOpts, curFields, refBox, schedRef, lookupRef };
}
