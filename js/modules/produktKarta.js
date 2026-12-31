// Karta produktu (#/produkty/<id>) i dodawanie produktu (#/produkty/nowy): nagłówek „w jednym spojrzeniu” (zdjęcie, cena, stan, widoczność, „Co nie gra”),
// 6 sekcji z podzakładkami (GROUPS), pasek zapisu ze strażnikiem wyjścia, walidacja pól. Telefon: lista sekcji → sekcja na cały ekran z „← Sekcje”.
// Zapis: products:update (pola) + products:setMeta / setFeatures / setCategories; zdjęcia, warianty i stany magazynowe zapisują się od razu (osobne przyciski).
import { el, flash, field, money, dateStr, cnt, loadingBox, sellyLink, dl, syncedLabel, menuButton, saveBar, filterSection, isUnavailable, canWrite } from '../core/ui.js?v=56c844f7';
import { askConfirm } from '../core/confirm.js?v=56c844f7';
import { allowRepeat, api, ctx, READONLY_TIP } from '../core/client.js?v=56c844f7';
import { newOpId } from '../core/api.js?v=56c844f7';
import { cachedRead } from '../core/cache.js?v=56c844f7';
import { go, addLeaveGuard } from '../core/router.js?v=56c844f7';
import { sanitizeHtml } from '../lib/htmlSanitize.js?v=56c844f7';
import { noteVisit } from '../core/recents.js?v=56c844f7';
import { isTyping, addKeyTip } from '../core/shortcuts.js?v=56c844f7';
import { shownValue, autoPriceHint, saveWithRisk } from './produktPodglad.js?v=56c844f7';
import { variantsPanel } from './produktWarianty.js?v=56c844f7';
import { sameValue, formsDirty } from '../core/dirty.js?v=56c844f7';
import { stockPanel, deleteProductDialog } from './produktMagazyny.js?v=56c844f7';
import { cardHead, counterpartStatus, UNITS } from './produktKartaNaglowek.js?v=56c844f7';
import { sellyIdQuery } from './_placeholder.js?v=56c844f7';

const SELLY_FALLBACK = 'https://takimarket.pl/adm/';
const adminUrl = () => (ctx.boot && ctx.boot.adminUrl) || SELLY_FALLBACK;
// Formularz produktu Selly przyjmuje numer w parametrze produkt= (z id= wraca do listy); pozostałe zakładki — id= (docs/verification.md).
const sellyRoute = (route, id) => adminUrl() + '?a=' + route + (id ? sellyIdQuery(route, id) : '');
const isUrl = v => typeof v === 'string' && /^https?:\/\//i.test(v);
const isOn = v => v === true || v === 1 || v === '1' || v === 'true';
const str = v => (v == null ? '' : String(v));
const fid = key => 'prodF_' + key.replace(/promo/g, 'prm').replace(/ads_/g, 'cmp_');   // identyfikatory odporne na blokery reklam
const n0 = v => (Number(v) ? String(Number(v)) : '');           // 0 w danych Selly = „nie ustawiono”
const num = v => (v == null || v === '' || isNaN(Number(v)) ? '—' : String(Number(v)));
const textVal = v => (v == null ? '' : typeof v === 'object' ? (Array.isArray(v) ? v.map(textVal).filter(Boolean).join(', ') : Object.entries(v).map(([k, x]) => k + ': ' + textVal(x)).join(', ')) : String(v));
const th = (label, tip, cls) => el('th', { class: cls || null }, el('span', { title: tip || label }, label));
const MOVE = { przyjecie: 'Przyjęcie', przesuniecie: 'Przesunięcie', wydanie: 'Wydanie', korekta: 'Korekta' };
const PROMOS = [['hit', 'Hit dnia', 'Produkt w sekcji „hit dnia” w sklepie'], ['glowna', 'Promocja na głównej', 'Produkt w promocjach na stronie głównej sklepu'],
  ['wyprzedaz', 'Wyprzedaż', 'Oznaczenie „wyprzedaż”'], ['cena', 'Najlepsza cena', 'Oznaczenie „najlepsza cena”']];
const TABS_NEW = ['podstawowe', 'ceny', 'magazyn', 'opisy', 'seo', 'wysylka'];   // pozostałe zakładki zapisują się osobnymi ekranami Selly — wymagają istniejącego produktu
// Pola wymagane przy tworzeniu (ta sama lista co walidacja serwera — shared/productCheck.js REQUIRED_NEW); grupa: który wyjątek z nich zwalnia
const REQ_NEW = { name: '', category_id: '', price: 'later', vat_rate: '', weight: 'ship', length: 'ship', width: 'ship', height: 'ship', warehouse_id: 'ship' };
const ISSUE_TAB = { weight: 'wysylka', dims: 'wysylka', diffWeight: 'wysylka', diffDims: 'wysylka', loc: 'magazyn', negStock: 'magazyn', hiddenStock: 'podstawowe', ean: 'podstawowe', cat: 'podstawowe', prd: 'podstawowe',
  price: 'ceny', vat: 'ceny', purchase: 'ceny', diffVat: 'ceny', desc: 'opisy', photo: 'zdjecia' };
const TABS = [['podstawowe', 'Podstawowe'], ['ceny', 'Ceny'], ['magazyn', 'Magazyn'], ['opisy', 'Opisy'], ['seo', 'SEO'], ['wysylka', 'Wymiary i wysyłka'],
  ['zdjecia', 'Zdjęcia'], ['warianty', 'Warianty'], ['atrybuty', 'Atrybuty'], ['powiazane', 'Powiązane'], ['sprzedaz', 'Opcje sprzedaży'], ['gpsr', 'GPSR'],
  ['platnosci', 'Płatności i dostawa'], ['konfigurator', 'Konfigurator wymiarów'], ['dodatkowe', 'Dodatkowe'], ['historia', 'Historia']];
// Sekcje karty: 16 zakładek w 6 grupach (nawigacja sekcji + podzakładki). Stare adresy „?tab=<zakładka>” działają dalej; „?tab=<sekcja>” otwiera jej pierwszą zakładkę.
const GROUPS = [
  ['podstawowe', 'Podstawowe', 'Nazwa, kody, kategoria, producent, dostępność i wyróżnienia', ['podstawowe']],
  ['ceny-sprzedaz', 'Ceny i sprzedaż', 'Ceny i kalkulator, opcje sprzedaży, formy płatności i dostawy', ['ceny', 'sprzedaz', 'platnosci']],
  ['magazyn-wysylka', 'Magazyn i wysyłka', 'Stany w magazynach, lokalizacja, waga i wymiary paczki', ['magazyn', 'wysylka']],
  ['tresci', 'Treści i zdjęcia', 'Opisy, zdjęcia i ustawienia dla wyszukiwarek (SEO)', ['opisy', 'zdjecia', 'seo']],
  ['warianty-atrybuty', 'Warianty i atrybuty', 'Warianty, atrybuty (cechy), kategorie dodatkowe i produkty powiązane', ['warianty', 'atrybuty', 'powiazane']],
  ['zaawansowane', 'Zaawansowane', 'GPSR, konfigurator wymiarów, ustawienia dodatkowe i historia zmian', ['gpsr', 'konfigurator', 'dodatkowe', 'historia']],
];
const TAB_GROUP = Object.fromEntries(GROUPS.flatMap(g => g[3].map(t => [t, g[0]])));
const TAB_ALIAS = Object.assign({ wymiary: 'wysylka', opis: 'opisy', atrybut: 'atrybuty' }, Object.fromEntries(GROUPS.map(g => [g[0], g[3][0]])));   // sekcja / dawna nazwa → zakładka
// „Co nie gra” → jedna akcja: [etykieta przycisku, pole (klucz rejestru albo selektor w zakładce)]
const FIX = { weight: ['Uzupełnij wagę', 'weight'], dims: ['Uzupełnij wymiary', 'length'], diffWeight: ['Sprawdź wagę', 'weight'], diffDims: ['Sprawdź wymiary', 'length'], loc: ['Podaj lokalizację', 'warehouse_localisation'],
  negStock: ['Popraw stan', '#prodStock'], hiddenStock: ['Sprawdź widoczność', 'visible'], ean: ['Uzupełnij EAN', 'ean'], cat: ['Wybierz kategorię', 'category_id'], prd: ['Wybierz producenta', 'producer_id'],
  price: ['Ustaw cenę', 'price'], vat: ['Ustaw stawkę VAT', 'vat_rate'], purchase: ['Podaj cenę zakupu', 'price_purchase'], diffVat: ['Sprawdź stawkę VAT', 'vat_rate'], desc: ['Dodaj opis', 'content_html'], photo: ['Dodaj zdjęcie', '#prodPhotoFile'] };
const isPhone = () => typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
const SELLY_TABS = new Set(['sprzedaz', 'platnosci', 'konfigurator', 'dodatkowe', 'historia']);   // zakładki z ekranów Selly (produktZakladki.js), ładowane po otwarciu
const LAZY_TABS = new Set(['opisy', 'wysylka', 'zdjecia', 'atrybuty', 'powiazane']);   // te zakładki potrzebują danych „na żądanie” (products:extra)

// ─── Strażnik wyjścia (jak w karcie zamówienia) ──────────────────────────────
let cur = null;                       // { dirty() } aktualnie otwartej karty
addLeaveGuard(() => (cur && cur.dirty() ? 'W karcie produktu są niezapisane zmiany (' + cur.changed().join(', ') + '). Opuścić ją i je odrzucić?' : null));
if (typeof window !== 'undefined') window.addEventListener('beforeunload', ev => { if (cur && cur.dirty()) { ev.preventDefault(); ev.returnValue = ''; } });
// Skrót S (albo Ctrl+S) zapisuje kartę — poza polami tekstowymi; Esc wraca do listy (skróty listy: core/listKeys.js, przycisk #prodBack)
if (typeof document !== 'undefined') document.addEventListener('keydown', ev => {
  if (!cur || !cur.save || ev.defaultPrevented || ev.altKey || document.querySelector('.cf-overlay')) return;
  const k = String(ev.key).toLowerCase();
  const ctrl = (ev.ctrlKey || ev.metaKey) && k === 's';
  const plain = k === 's' && !ev.ctrlKey && !ev.metaKey && !isTyping(ev.target) && !document.querySelector('.pal-overlay');
  if (ctrl || plain) { ev.preventDefault(); cur.save(); return; }
  if (k === 'd' && cur.dup && !ev.ctrlKey && !ev.metaKey && !isTyping(ev.target) && !document.querySelector('.pal-overlay')) { ev.preventDefault(); cur.dup(); return; }   // Duplikuj jest w „Więcej ▾” — skrót działa bez otwierania menu
  // [ ] — poprzedni / następny produkt z listy (odsyłacze w pasku karty; strażnik wyjścia pyta o niezapisane zmiany)
  if ((ev.key === '[' || ev.key === ']') && !ev.ctrlKey && !ev.metaKey && !isTyping(ev.target)) { const a = document.getElementById(ev.key === '[' ? 'prodPrev' : 'prodNext'); if (a && a.isConnected) { ev.preventDefault(); a.click(); } }
});
export function closeProductCard() { cur = null; renderProductCard.seq = (renderProductCard.seq || 0) + 1; }   // zapis i odczyt w toku: odpowiedź nie dotyczy już widocznego ekranu
/** Czy otwarta karta ma niezapisane zmiany (podgląd obok listy pyta przed pokazaniem innego produktu). */
export const productCardDirty = () => !!(cur && (cur.dirty() || formsDirty()));   // formsDirty: zakładki zapisywane osobno (produktZakladki.js, gpsr.js)

/** Ceny, za które kupują klienci (te same pola pisze automat cen okresów). */
const ZERO_PRICE = ['price', 'discount_price_level_1', 'discount_price_level_2', 'discount_price_level_3'];
let dictsP = null;
// słowniki kategorii i producentów (Worker odświeża je co 6 h): od razu z pamięci (także po przeładowaniu), odświeżane w tle — następna karta ma świeże
const getDicts = () => { if (!dictsP) dictsP = cachedRead('products:dicts', {}, { ttl: 10 * 60e3, personal: false, onUpdate: d => { dictsP = Promise.resolve(d); } }).catch(e => { dictsP = null; throw e; }); return dictsP; };
window.addEventListener('osa:names-changed', () => { dictsP = null; });   // nowa / zmieniona kategoria lub producent (modules/zasob.js)
let lastTab = { id: '', tab: 'podstawowe' };
let lastOpen = { id: '', open: false };   // telefon: czy sekcja była otwarta na cały ekran (po zapisie karta rysuje się od nowa — zostajemy w sekcji)

/** Lista wyboru z wyszukiwarką (dla setek kategorii). Zwraca { node, select }. */
function bigSelect(items, value, label, emptyLabel) {
  const select = el('select', { 'aria-label': label });
  const fill = q => {
    const keep = select.value || value;
    const qq = q.trim().toLowerCase();
    const list = items.filter(x => !qq || x.name.toLowerCase().includes(qq) || String(x.id) === qq || String(x.id) === String(keep));
    select.replaceChildren(el('option', { value: '' }, emptyLabel), ...list.map(x => el('option', { value: String(x.id), selected: String(x.id) === String(keep) }, x.name)),
      ...(keep && !items.some(x => String(x.id) === String(keep)) ? [el('option', { value: String(keep), selected: true }, '#' + keep)] : []));
    select.value = String(keep || '');
  };
  fill('');
  const search = items.length > 12 ? el('input', { type: 'search', placeholder: 'Szukaj na liście…', 'aria-label': label + ' — szukaj', title: 'Wpisz fragment nazwy, żeby zawęzić listę poniżej', oninput: () => fill(search.value) }) : null;
  return { node: el('div', { class: 'pk-big' }, search, select), select };
}

export async function renderProductCard(box, id, o) {
  const creating = id === 'nowy';
  const my = (renderProductCard.seq = (renderProductCard.seq || 0) + 1);
  const live = () => my === renderProductCard.seq;
  cur = null;
  box.replaceChildren(el('div', { class: 'card' }, loadingBox(creating ? 'Przygotowuję formularz…' : 'Pobieram produkt…')));
  let r = { product: {}, editable: [], warehouses: [], availabilities: [], moves: [], sales: {} }, dicts = { categories: [], producers: [] };
  try {
    const [g, d, w] = await Promise.all([creating ? null : api('products:get', { id }), getDicts().catch(() => null),
      creating ? cachedRead('products:warehouses', {}, { ttl: 10 * 60e3, personal: false }).catch(() => null) : null]);
    if (g) r = g;
    if (w && Array.isArray(w.warehouses)) r.warehouses = w.warehouses.map(x => ({ id: String(x.id), name: x.name, def: !!Number(x.default) }));
    if (d) dicts = d;
  } catch (e) {
    if (!live()) return;
    box.replaceChildren(isUnavailable(e) ? o.unavailable() : el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Nie udało się pobrać produktu: ' + (e.message || 'błąd'),
      el('div', null, el('a', { href: o.listHash, class: 'btn-link' }, '← Wróć do listy'), ' ', el('button', { type: 'button', class: 'secondary', onclick: () => renderProductCard(box, id, o) }, 'Spróbuj ponownie')))));
    return;
  }
  if (!live()) return;
  const p = r.product || {};
  const stockList = Array.isArray(r.stock) ? r.stock : [];
  const whName = wid => { const w = (r.warehouses || []).find(x => String(x.id) === String(wid)); return w ? w.name : (wid ? 'Magazyn ' + wid : '—'); };
  /** late: pola dopisane w trakcie zapisu (wracają jako niezapisane). after: wynik zapisu przy polu (woła się po narysowaniu karty od nowa albo od razu, gdy karta zostaje). Karta od nowa z Selly. Z niezapisanymi zmianami (np. nazwa wpisana przed zmianą stanu magazynu) nie odświeżamy sami — komunikat z przyciskiem. */
  const reload = async (force, after, late) => {
    if (!live()) return;
    if (productCardDirty()) {
      if (!force) {
        msgBox.replaceChildren(el('div', { class: 'notice info', role: 'status', id: 'prodStale' }, 'Zapisano w Selly. Karta nie odświeżyła się, bo masz w niej inne niezapisane zmiany — zapisz je albo ',
          el('button', { type: 'button', class: 'secondary small', title: 'Wczytuje kartę z Selly od nowa (niezapisane zmiany znikną)', onclick: () => reload(true) }, 'odśwież kartę')));
        if (after) after();
        return;
      }
      if (!await askConfirm('W karcie produktu są niezapisane zmiany. Odświeżyć ją i je porzucić?', { title: 'Porzucić zmiany?', confirmLabel: 'Porzuć zmiany' }) || !live()) return;
    }
    const drawing = renderProductCard(box, id, { ...o, late }), my2 = renderProductCard.seq;
    await drawing;
    if (after && my2 === renderProductCard.seq) after();   // otwarto już inną kartę: wynik nie trafia do jej pól
  };
  const tabs = creating ? TABS.filter(t => TABS_NEW.includes(t[0])) : TABS;

  // ── Rejestr pól: każde ma isDirty / reset / validate / tab ────────────────────────────
  const reg = new Map();
  const bar = saveBar({ id: 'prodCardBar', write: 'produkty', noun: ['pole', 'pola', 'pól'], onSave: () => save(), onUndo: () => undo() });
  addKeyTip(bar.node.querySelector('#prodCardBarSave'), 'S');
  const tabBtns = new Map(), navBtns = new Map();
  const visState = el('span', { class: 'sw-text pk-vis-state', id: 'prodVisState' });
  const dirtyKeys = () => [...reg.values()].filter(e => e.isDirty()).map(e => e.key);
  const refresh = () => {
    const d = dirtyKeys();
    bar.set(creating ? 0 : d.length);
    if (!creating) {
      bar.diff(d.length ? changeRows() : []);
      const byHand = r.priceAuto && ZERO_PRICE.some(k => d.includes(k));   // cena sklepowa i poziomy 1–3 to pola planu okresów — ręczna zmiana zatrzymuje automat dla tego produktu
      bar.note(byHand ? autoPriceHint(0) : null);
      for (const e of reg.values()) if (e.was) e.was.textContent = e.isDirty() ? 'było ' + (!Number(e.initial) ? 'puste' : / \(zł\)$/.test(e.label || '') ? money(e.initial) + ' zł' : e.initial) : '';
    }
    if (creating) bar.node.hidden = true;
    const per = new Map();
    for (const k of d) { const t = reg.get(k).tab; per.set(t, (per.get(t) || 0) + 1); }
    for (const [t, b] of tabBtns) { const n = per.get(t) || 0; b.classList.toggle('dirty', n > 0); b.querySelector('.pk-dot').hidden = n === 0; b.querySelector('.pk-dot').title = n ? 'Zmienione pola w tej zakładce: ' + n : ''; }
    for (const [g, a] of navBtns) { const n = GROUPS.find(x => x[0] === g)[3].reduce((sum, t) => sum + (per.get(t) || 0), 0), dot = a.querySelector('.pk-gdot'); if (dot) { dot.hidden = n === 0; dot.title = n ? 'Zmienione pola w tej sekcji: ' + n : ''; } }
    for (const e of reg.values()) if (e.wrap) e.wrap.classList.toggle('pk-changed', !creating && e.isDirty());
    const nm = reg.get('name'), ttl = !creating && document.getElementById('prodTitle');
    if (nm && ttl && root.contains(ttl)) { const v = String(nm.input.value).trim() || p.name || 'Produkt ' + id; if (ttl.textContent !== v) ttl.textContent = v; ttl.classList.toggle('pk-changed', nm.isDirty()); }
    const vis = reg.get('visible');
    if (vis && vis.inHead) { const on = vis.input.checked; visState.textContent = (on ? 'Widoczny w sklepie' : 'Ukryty w sklepie') + (vis.isDirty() ? ' — po zapisie' : ''); vis.wrap.classList.toggle('on', on); }
  };
  cur = { dirty: () => !creating && dirtyKeys().length > 0, changed: () => dirtyKeys().map(k => reg.get(k).label || k), save: () => save() };
  if (!creating && !o.preview) noteVisit({ t: 'product', id, label: p.name || ('Produkt ' + id) });   // podgląd obok listy (o.preview) nie trafia do „Ostatnio otwarte”
  const wrapField = (e, label, control, tip, hint) => {
    e.label = e.label || label;
    e.err = el('div', { class: 'pk-err', role: 'alert', hidden: true });
    const req = creating && Object.hasOwn(REQ_NEW, e.key) ? el('span', { class: 'pk-req ' + REQ_NEW[e.key], title: 'Pole wymagane przy tworzeniu produktu', 'aria-label': 'wymagane' }, ' *') : null;
    e.wrap = el('label', { class: 'pk-f', title: tip || null }, el('span', { class: tip ? 'pk-l tip' : 'pk-l' }, label, req), control, hint || e.was ? el('span', { class: 'pk-hint' }, hint || null, e.was ? el('span', { class: 'pk-was' }) : null) : null, e.err);
    if (e.was) e.was = e.wrap.querySelector('.pk-was');
    return e.wrap;
  };
  // Pole „zmienione” = użytkownik go dotknął (input/change) ORAZ wartość różni się (po normalizacji, core/dirty.js) od punktu odniesienia
  // odczytanego z kontrolki tuż po zbudowaniu — nie od surowej wartości z danych (przeglądarka ją normalizuje: CRLF, „10.00”, brak opcji…).
  const add = (key, tab, e) => {
    e.key = key; e.tab = tab;
    if (e.read) {
      const kind = e.cmp || e.kind;
      e.base = e.read(); e.touched = false;
      e.isDirty = () => e.touched && !sameValue(kind, e.read(), e.base);
      const r0 = e.reset; e.reset = () => { r0(); e.touched = false; };
      const touch = () => { e.touched = true; };
      e.input.addEventListener('input', touch); e.input.addEventListener('change', touch);
    }
    reg.set(key, e); return e;
  };
  /** Pole tekstowe / liczbowe / lista: kind 'text' | 'num' | 'int' | 'select' | 'area' */
  const inp = (key, tab, label, { tip, hint, kind = 'text', init, attrs, check, max, list, ro, wide, w }) => {
    const initial = init != null ? String(init) : str(p[key]);
    const tag = kind === 'area' ? 'textarea' : 'input';
    const c = el(tag, Object.assign({ id: fid(key), 'aria-label': label, value: kind === 'area' ? null : initial, maxlength: max ? String(max) : null,
      type: kind === 'num' || kind === 'int' ? 'number' : kind === 'area' ? null : 'text', min: kind === 'num' || kind === 'int' ? '0' : null, step: kind === 'num' ? '0.01' : kind === 'int' ? '1' : null,
      list: list || null, disabled: ro ? true : null }, attrs || {}));
    if (kind === 'area') c.value = initial;
    const e = add(key, tab, { kind, input: c, initial, read: () => c.value, reset: () => { c.value = initial; e.show(''); },
      value: () => c.value, validate: () => { const v = c.value.trim(); if (check) return check(v); return ''; }, show: m => { e.err.textContent = m; e.err.hidden = !m; c.setAttribute('aria-invalid', m ? 'true' : 'false'); } });
    c.addEventListener('input', () => { refresh(); if (e.err.textContent) e.show(e.validate()); });
    e.was = !creating && tab === 'ceny' && kind === 'num';   // „było X” pod zmienionym polem ceny
    const node = wrapField(e, label, c, tip, hint);
    node.classList.add(wide || (kind === 'area' && !w) ? 'pk-wide' : 'pk-w-' + (w || (kind === 'num' || kind === 'int' ? 's' : 'm')));   // xs 110 · s 160 · m 280 · l 440 px (css/produkt.css)
    return node;
  };
  const numCheck = (label, { max = 1e9, int = false } = {}) => v => { if (v === '') return ''; const n = Number(v.replace(',', '.')); if (!isFinite(n) || n < 0) return label + ': podaj liczbę nie mniejszą niż 0.'; if (n > max) return label + ': wartość za duża.'; if (int && !Number.isInteger(n)) return label + ': podaj liczbę całkowitą.'; return ''; };
  const chk = (key, tab, label, tip, init) => {
    const initial = init != null ? !!init : isOn(p[key]);
    const c = el('input', { type: 'checkbox', id: fid(key), checked: initial, 'aria-label': label });
    const e = add(key, tab, { kind: 'check', label, input: c, initial, read: () => c.checked, reset: () => { c.checked = initial; }, value: () => c.checked, validate: () => '' });
    c.addEventListener('change', refresh);
    e.wrap = el('label', { class: 'pk-chk', title: tip || null }, c, el('span', { class: tip ? 'tip' : null }, label));
    return e.wrap;
  };
  const sel = (key, tab, label, options, { tip, init, emptyLabel, w }) => {
    const initial = init != null ? String(init) : str(p[key]);
    const opts = options.slice();
    const unknown = initial && !opts.some(x => String(x[0]) === initial);
    if (unknown) opts.push([initial, '#' + initial]);   // wartość spoza listy: zostaje bez zmian (nie liczy się jako zmiana)
    const c = el('select', { id: fid(key), 'aria-label': label, title: unknown ? 'Wartość nr ' + initial + ' nie występuje na liście — zostaje bez zmian, dopóki nie wybierzesz innej' : null }, emptyLabel != null ? el('option', { value: '' }, emptyLabel) : null, opts.map(x => el('option', { value: String(x[0]), selected: String(x[0]) === initial }, x[1])));
    c.value = initial;
    const e = add(key, tab, { kind: 'select', input: c, initial, read: () => c.value, reset: () => { c.value = initial; }, value: () => c.value, validate: () => '' });
    c.addEventListener('change', refresh);
    const node = wrapField(e, label, c, tip);
    node.classList.add('pk-w-' + (w || 'm'));
    return node;
  };
  const big = (key, tab, label, items, { tip, emptyLabel, required }) => {
    const initial = str(p[key]) === '0' ? '' : str(p[key]);
    const b = bigSelect(items, initial, label, emptyLabel);
    b.select.id = 'prodF_' + key;
    const e = add(key, tab, { kind: 'select', input: b.select, initial, read: () => b.select.value, reset: () => { b.select.value = initial; e.show(''); }, value: () => b.select.value,
      validate: () => (required && !b.select.value ? label + ': wybierz z listy.' : ''), show: m => { e.err.textContent = m; e.err.hidden = !m; } });
    b.select.addEventListener('change', () => { refresh(); if (e.err.textContent) e.show(e.validate()); });
    const node = wrapField(e, label, b.node, tip);
    node.classList.add('pk-w-l');
    return node;
  };
  /** Grupa pól z nagłówkiem (opis grupy tylko w podpowiedzi) i grupa „rzadkie” — zwinięta. */
  const grp = (title, tip, ...kids) => el('section', { class: 'pk-grp' }, el('h3', { class: tip ? 'tip' : null, title: tip || null }, title), el('div', { class: 'pk-row' }, ...kids));
  const rare = (title, tip, ...kids) => filterSection(title, el('div', { class: 'pk-row' }, ...kids), { fold: true, tip });
  const tabHref = t => '#/produkty/' + encodeURIComponent(id) + '?tab=' + t;
  const tabClick = t => ev => { if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button) return; ev.preventDefault(); goTab(t); };   // zwykły klik = bez przeładowania karty; Ctrl / środkowy = nowa karta

  // ── Podstawowe ─────────────────────────────────────────────────────────────────────────────────
  const promoNow = new Set(str(p.promotion).split(',').map(x => x.trim()).filter(Boolean));
  const promoChecks = PROMOS.map(([k, label, tip]) => chk('flag:' + k, 'podstawowe', label, tip, promoNow.has(k)));
  const slugFromName = () => { const n = reg.get('name'); return n ? String(n.input.value).toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') : ''; };
  const availOpts = (r.availabilities || []).map(a => [a.id, a.name || 'Dostępność nr ' + a.id]);
  const panels = {};
  // Widoczność: w istniejącym produkcie przełącznik w nagłówku karty (to samo pole rejestru — zapis paskiem, z podglądem); przy tworzeniu pole formularza
  let visSwitch = null;
  if (!creating) {
    const initial = isOn(p.visible);
    const c = el('input', { type: 'checkbox', role: 'switch', id: fid('visible'), checked: initial, 'aria-label': 'Widoczny w sklepie' });
    const e = add('visible', 'podstawowe', { kind: 'check', label: 'Widoczny w sklepie', input: c, initial, inHead: true, read: () => c.checked, reset: () => { c.checked = initial; }, value: () => c.checked, validate: () => '' });
    c.addEventListener('change', refresh);
    e.wrap = visSwitch = el('label', { class: 'switch pk-vis', title: 'Włączony: klienci widzą produkt w sklepie. Zmiana zapisuje się razem z innymi polami — przyciskiem „Zapisz zmiany” (z podglądem).' }, c, el('span', { class: 'sw-track', 'aria-hidden': 'true' }), visState);
  }
  panels.podstawowe = el('div', { class: 'pk-form' },
    grp('Nazwa i kody', null,
      inp('name', 'podstawowe', 'Nazwa produktu', { tip: 'Nazwa widoczna w sklepie. Nie może być pusta.', max: 500, check: v => (v ? '' : 'Podaj nazwę produktu.'), wide: true }),
      inp('product_symbol', 'podstawowe', 'Symbol', { tip: 'Wewnętrzny symbol produktu (np. do magazynu i faktur)', max: 100 }),
      inp('product_code', 'podstawowe', 'Kod producenta', { tip: 'Kod produktu nadany przez producenta (używany też w raportach licencji)', max: 100 }),
      inp('ean', 'podstawowe', 'Kod EAN', { tip: 'Kod kreskowy produktu — zwykle 8 lub 13 cyfr', max: 100, check: v => (v && !/^\d{8,14}$/.test(v) ? 'EAN to zwykle 8–14 cyfr — sprawdź, czy kod jest poprawny.' : '') })),
    grp('Kategoria i producent', null,
      big('category_id', 'podstawowe', 'Kategoria główna', dicts.categories || [], { tip: 'Główna kategoria produktu w sklepie (pełna ścieżka). Kategorie dodatkowe dodasz w zakładce „Powiązane”.', emptyLabel: '— wybierz kategorię —', required: creating }),
      big('producer_id', 'podstawowe', 'Producent', dicts.producers || [], { tip: 'Producent produktu (lista z Selly). Nowego producenta dodasz w menu „Producenci”.', emptyLabel: '— bez producenta —' })),
    grp('W sklepie', 'Co klient widzi przy produkcie: dostępność' + (creating ? ', widoczność' : '') + ' i wyróżnienia' + (creating ? '' : '. Widoczność przełączasz w nagłówku karty.'),
      availOpts.length ? sel('availability_id', 'podstawowe', 'Dostępność', availOpts, { tip: 'Komunikat o dostępności w sklepie. Lista pochodzi z produktów w sklepie — nowe rodzaje dodasz w „Statusy dostępności — lista”.', emptyLabel: '— bez zmiany / brak —' })
        : inp('availability_id', 'podstawowe', 'Dostępność (nr w Selly)', { tip: 'Numer dostępności z Selly. Bieżąca: ' + (p.availability || 'brak danych'), kind: 'int', check: numCheck('Dostępność', { int: true }) }),
      creating ? el('div', { class: 'pk-f pk-w-m' }, el('span', { class: 'pk-l' }, 'Widoczność'), chk('visible', 'podstawowe', 'Widoczny w sklepie', 'Nowy produkt jest domyślnie ukryty — włącz, gdy uzupełnisz dane i zdjęcia.', false)) : null,
      el('div', { class: 'pk-f pk-wide' }, el('span', { class: 'pk-l tip', title: 'Oznaczenia wyróżniające produkt w sklepie' + (creating ? '. Bestseller, przedsprzedaż i negocjację ceny ustawisz po dodaniu produktu — w „Opcjach sprzedaży” jego karty.' : '') }, 'Wyróżnienia'),
        el('div', { class: 'pk-chks' }, chk('promotion_new', 'podstawowe', 'Nowość', 'Oznaczenie „nowość”'), ...promoChecks,
          chk('promotion_category', 'podstawowe', 'Promocja w kategorii', 'Produkt wyróżniony na liście swojej kategorii', Number(p.promotion_category) > 0),
          creating ? null : el('button', { type: 'button', class: 'linkbtn', id: 'prodGoSprzedaz', title: 'Bestseller, przedsprzedaż i negocjacja ceny są w „Opcjach sprzedaży” (pola formularza Selly, których panel nie pokazuje) — przechodzi tam', onclick: () => goTab('sprzedaz') }, 'więcej wyróżnień ›')))),
    rare('Rzadziej używane', 'Dopisek do nazwy, kod dostawcy, notatka wewnętrzna, tekst i ikona promocji, kolejność w kategorii, porównywarki cen',
      inp('product_name_additional', 'podstawowe', 'Dopisek do nazwy', { tip: 'Krótki tekst dopisany do nazwy (np. wariant lub rozmiar)', max: 500, w: 'l' }),
      inp('provider_code', 'podstawowe', 'Kod dostawcy', { tip: 'Kod produktu u dostawcy / w hurtowni', max: 100 }),
      inp('order_in_category', 'podstawowe', 'Kolejność w kategorii', { tip: 'Im mniejsza liczba, tym wyżej na liście kategorii', kind: 'num', check: numCheck('Kolejność') }),
      inp('promotion_text', 'podstawowe', 'Tekst promocyjny', { tip: 'Krótki napis przy produkcie, np. „-20% do niedzieli”', max: 500, w: 'l' }),
      inp('promotion_icon', 'podstawowe', 'Ikona promocji', { tip: 'Nazwa ikony promocji z szablonu sklepu', max: 100 }),
      inp('ads_compare', 'podstawowe', 'Porównywarki (lista)', { tip: 'Lista porównywarek, do których eksportujemy produkt', max: 500, w: 'l' }),
      chk('ads_compare_export', 'podstawowe', 'Eksportuj do porównywarek cen', 'Czy produkt trafia do plików dla porównywarek cen (np. Ceneo)'),
      inp('note', 'podstawowe', 'Notatka wewnętrzna', { tip: 'Notatka widoczna tylko w panelu — nie w sklepie', kind: 'area', max: 2000, attrs: { rows: '2' } })));

  // ── Ceny ───────────────────────────────────────────────────────────────────────────────────────
  const netHint = el('span', { class: 'pk-net', id: 'prodNet' });
  const updNet = () => {
    const pr = Number(String(reg.get('price').input.value).replace(',', '.')), vat = Number(reg.get('vat_rate').input.value);
    netHint.textContent = isFinite(pr) && reg.get('price').input.value !== '' && isFinite(vat) && reg.get('vat_rate').input.value !== '' ? 'netto ≈ ' + money(pr / (1 + vat / 100)) + ' zł' : '';
  };
  // Widok „Ceny”: wszystko, co dotyczy ceny produktu, w jednym miejscu. Na górze „Kto ile płaci” z kalkulatorem (modules/cenyWidok.js, ładowany
  // po otwarciu zakładki), niżej pola cen z API (z podpisem, gdzie są w Selly), na końcu odsyłacze do cen w innych zakładkach.
  const priceHost = creating ? null : el('div', { id: 'prodPriceView' });
  const priceStale = el('div', { id: 'prodPriceStale' });
  const inSelly = (where, tip) => el('span', { class: 'cw-where tip', title: tip }, 'w Selly: ' + where);
  const elsewhere = [
    ['warianty', 'Ceny wariantów', 'zakładka „Warianty”', 'Własna cena wariantu i ceny hurtowe poziomów 1–3 dla wariantu', 'produkty.produktWarianty'],
    ['sprzedaz', 'Cena specjalna, ceny prezentu, negocjacja ceny', 'formularz produktu → Opcje promocji / Opcje sprzedaży', 'Zmienisz je tutaj, w zakładce „Opcje sprzedaży” tej karty'],
    ['dodatkowe', 'Ceny indywidualne klientów', 'produkt → Ceny indywidualne', 'Osobna cena tego produktu dla wybranego klienta', 'produkty.indywidualneCeny'],
    ['historia', 'Historia ceny', 'produkt → Historia ceny', 'Zmiany ceny w czasie (m.in. najniższa cena z 30 dni)', 'produkty.historiaCeny'],
    ['konfigurator', 'Ceny wg wymiarów', 'produkt → Wymiary', 'Cena liczona z wymiarów podanych przez klienta', 'produkty.produktWymiary'],
  ];
  const cenyGrid = el('div', { class: 'pk-row' },
    inp('price', 'ceny', 'Cena brutto (zł)', { tip: 'Cena produktu w sklepie, w złotych brutto', kind: 'num', check: v => (v === '' ? (creating && optLater.checked ? '' : 'Podaj cenę.') : numCheck('Cena')(v)), hint: netHint }),
    inp('vat_rate', 'ceny', 'Stawka VAT (%)', { tip: 'Stawka VAT jako liczba (np. 23, 8, 5, 0). Służy do pokazania ceny netto obok.', kind: 'int', init: p.vat_rate == null ? '' : p.vat_rate, check: numCheck('VAT', { max: 100, int: true }), list: 'prodVatList', attrs: { max: '100' } }),
    el('datalist', { id: 'prodVatList' }, ['0', '5', '8', '23'].map(v => el('option', { value: v }))),
    inp('previous_price', 'ceny', 'Cena poprzednia (zł)', { tip: 'Cena przed obniżką — sklep pokaże ją przekreśloną', kind: 'num', init: n0(p.previous_price), check: numCheck('Cena poprzednia') }),
    inp('discount_group_id', 'ceny', 'Grupa rabatowa (nr w Selly)', { tip: 'Numer grupy rabatowej, z której sklep nalicza temu produktowi rabaty ilościowe (progi „od X szt.”). Listę grup i ich numery znajdziesz w „Sprzedaż hurtowa”. 0 albo puste = bez grupy.', kind: 'int', init: n0(p.discount_group_id), check: numCheck('Grupa rabatowa', { int: true }) }),
    filterSection('Poziomy cenowe (hurt) i pozostałe ceny', el('div', { class: 'pk-row' },
      ...[1, 2, 3].map(i => inp('discount_price_level_' + i, 'ceny', 'Cena – poziom ' + i + ' (zł)', { tip: 'Cena dla klientów z przypisanym poziomem cenowym ' + i + ' (np. hurtownicy). Puste = bez osobnej ceny; wyczyszczenie ceny, która jest w Selly, wymaga potwierdzenia przy zapisie.', kind: 'num', init: n0(p['discount_price_level_' + i]), check: numCheck('Poziom ' + i) })),
      inp('price_purchase', 'ceny', 'Cena zakupu (zł)', { tip: 'Ile kosztuje Cię produkt — do liczenia marży', kind: 'num', init: n0(p.price_purchase), check: numCheck('Cena zakupu') }),
      inp('price_accounting', 'ceny', 'Cena ewidencyjna (zł)', { tip: 'Cena do ewidencji księgowej', kind: 'num', init: n0(p.price_accounting), check: numCheck('Cena ewidencyjna') }),
      inp('fixed_standard_price', 'ceny', 'Cena standardowa stała (zł)', { tip: 'Stała cena standardowa produktu', kind: 'num', init: n0(p.fixed_standard_price), check: numCheck('Cena standardowa') }),
      inp('min_margin', 'ceny', 'Marża minimalna (%)', { tip: 'Najniższa dopuszczalna marża', kind: 'num', init: n0(p.min_margin), check: numCheck('Marża') })), { fold: true, tip: 'Ceny poziomów hurtowych 1–3, cena zakupu, ewidencyjna, standardowa i marża minimalna' }));
  cenyGrid.addEventListener('input', updNet);
  const stepBar = !creating && o.step === 'ceny' ? el('div', { class: 'notice info pk-stepbar', id: 'prodStepBar', role: 'status' },
    el('span', null, el('strong', null, 'Produkt utworzony (ukryty w sklepie). Krok 2 z 3: ceny. '), 'Policz ceny kalkulatorem poniżej i zapisz je w produkcie — albo zostaw cenę wpisaną przy tworzeniu.'),
    el('button', { type: 'button', class: 'secondary small', id: 'prodStepNext', title: 'Krok 3: zdjęcia, potem warianty, stany w magazynach i włączenie widoczności', onclick: () => goTab('zdjecia') }, 'Dalej: zdjęcia i stany ›')) : null;
  panels.ceny = el('div', { class: 'pk-ceny' },
    stepBar,
    creating ? el('div', { class: 'notice info', id: 'prodCalcSoon' }, el('strong', null, 'Kalkulator cen = krok 2. '), 'Otworzy się zaraz po utworzeniu produktu: policzy ceny z kosztu zakupu (pole „Cena zakupu” niżej) i zapisze je w nowym produkcie. Tu wpisz cenę ręcznie albo zaznacz na górze „Cenę ustalę kalkulatorem”.') : null,
    priceHost,
    el('section', { class: 'pk-sec', id: 'prodCenyPola' },
      el('h3', { title: creating ? null : 'Te same ceny możesz wpisać ręcznie — zapisuje je „Zapisz zmiany” na dole karty. Kalkulator powyżej zapisuje cenę sklepową i ceny poziomów od razu.' }, creating ? 'Ceny' : 'Ceny i VAT — pola produktu ', creating ? null : inSelly('Pola obowiązkowe, Opcje promocji, Sprzedaż hurtowa', 'W formularzu produktu Selly te pola są rozrzucone po sekcjach „Pola obowiązkowe” (cena, VAT), „Opcje promocji” (cena poprzednia) i „Sprzedaż hurtowa” (grupa rabatowa, ceny poziomów, cena ewidencyjna, marża minimalna). Tutaj są razem.')),
      priceStale, cenyGrid),
    creating ? null : el('section', { class: 'pk-sec', id: 'prodCenyGdzie' },
      el('h3', { class: 'tip', title: 'Selly trzyma te ceny w osobnych zakładkach / ekranach — tu są odsyłacze do nich w tej karcie' }, 'Pozostałe ceny tego produktu'),
      el('ul', { class: 'pk-links' }, elsewhere.map(([tab, label, where, tip, route]) => el('li', null,
        el('a', { href: tabHref(tab), 'data-gotab': tab, title: tip + ' — przechodzi do zakładki tej karty', onclick: tabClick(tab) }, label), ' ', inSelly(where, 'Gdzie to jest w panelu Selly' + (route ? ' (ekran: ' + route + ')' : '')))),
        el('li', null, el('a', { href: '#/hurt', title: 'Grupy rabatowe: rabaty ilościowe (progi „od X szt.”) i rabaty poziomów hurtowych — wspólne dla wielu produktów' }, 'Rabaty ilościowe i grupy rabatowe'), ' ', inSelly('Asortyment → Sprzedaż hurtowa', 'Gdzie to jest w panelu Selly (ekran: rabaty.grupyRabatowe)')),
        el('li', null, el('a', { href: '#/ustalanie-cen', title: 'Lista produktów z obecną ceną i statusem kalkulacji (zgodne / rozjazd / poniżej progu)' }, 'Ustalanie cen — wszystkie produkty'), ' ', el('span', { class: 'cw-where' }, 'tylko w panelu OSA')))));

  // ── Magazyn ────────────────────────────────────────────────────────────────────────────────────
  const stockCard = creating ? null : stockPanel({ id, stock: r.stock, stockError: r.stockError, warehouses: r.warehouses, whName, reload, textVal });
  const sales = r.sales || {}, moves = r.moves || [];
  panels.magazyn = el('div', null, stockCard,
    el('div', { class: 'pk-sec' }, el('h3', null, 'Lokalizacja i jednostki'), el('div', { class: 'pk-row' },
      inp('warehouse_localisation', 'magazyn', 'Lokalizacja w magazynie', { tip: 'Opis miejsca składowania, np. regał i półka', max: 500 }),
      sel('warehouse_id', 'magazyn', 'Magazyn domyślny', (r.warehouses || []).map(w => [w.id, w.name]), { tip: 'Magazyn, z którego Selly domyślnie pobiera produkt', emptyLabel: creating ? '— wybierz magazyn —' : '— bez zmiany —',
        init: creating ? String(((r.warehouses || []).find(w => w.def) || (r.warehouses || []).length === 1 && r.warehouses[0] || { id: '' }).id) : undefined }),
      sel('unit_of_measure', 'magazyn', 'Jednostka miary', UNITS, { tip: 'W czym liczymy ilość produktu (szt., kg, mb…)', emptyLabel: '—', w: 's' }),
      filterSection('Opcje ilości', el('div', { class: 'pk-row' },
        inp('quantity_minimum', 'magazyn', 'Minimalna ilość w zamówieniu', { tip: 'Najmniejsza liczba, jaką klient może zamówić', kind: 'num', init: n0(p.quantity_minimum), check: numCheck('Minimalna ilość') }),
        inp('quantity_increase', 'magazyn', 'Przyrost ilości', { tip: 'Co ile sztuk klient może zwiększać ilość (np. 6 = po 6 szt.)', kind: 'num', init: n0(p.quantity_increase), check: numCheck('Przyrost') }),
        inp('quantity_precision', 'magazyn', 'Miejsca po przecinku (0–3)', { tip: 'Ile miejsc po przecinku ma ilość: 0 = tylko całe sztuki', kind: 'int', check: numCheck('Dokładność', { max: 3, int: true }) })), { fold: true, tip: 'Minimalna ilość w zamówieniu, przyrost ilości i dokładność (miejsca po przecinku)' }))),
    creating ? null : el('div', { class: 'pk-sec' }, el('h3', null, 'Sprzedaż'),
      dl([['Zamówień z tym produktem', String(sales.orders || 0), 'Liczba różnych zamówień w kopii zamówień panelu, w których jest ten produkt (także anulowanych)'], ['Sprzedanych sztuk', String(sales.qty || 0), 'Suma sztuk z tych zamówień — z całej historii, razem z anulowanymi; raporty sprzedaży i „Kończy się” liczą bez anulowanych, więc mają mniej']])),
    creating ? null : el('div', { class: 'pk-sec' }, el('h3', null, 'Ostatnie ruchy magazynowe ', el('span', { class: 'sub' }, '(moduł Magazyny)')),
      moves.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'prodMoves' }, el('thead', null, el('tr', null, th('Czas', 'Kiedy zapisano ruch'), th('Rodzaj', 'Przyjęcie, przesunięcie, wydanie lub korekta'), th('Ilość', 'Liczba sztuk', 'n'), th('Z', 'Magazyn źródłowy'), th('Do', 'Magazyn docelowy'), th('Zamówienie', 'Numer zamówienia, którego dotyczył ruch'), th('Autor', 'Kto zapisał ruch'), th('Notatka', 'Notatka do ruchu'))),
        el('tbody', null, moves.map(m => el('tr', null, el('td', { class: 'nw' }, m.ms ? dateStr(new Date(m.ms).toISOString()) : ''), el('td', null, MOVE[m.type] || m.type || ''), el('td', { class: 'n' }, num(m.qty)),
          el('td', null, m.fromWh ? whName(m.fromWh) : ''), el('td', null, m.toWh ? whName(m.toWh) : ''), el('td', null, m.orderNumber || ''), el('td', null, m.author || ''), el('td', null, m.note || '')))))) : el('div', { class: 'empty' }, 'Brak ruchów magazynowych w panelu.')));

  // ── Opisy (HTML ze sprawdzaniem + podgląd) ─────────────────────────────────────────────────────
  function htmlEditor(key, label, tip, rows) {
    const initial = str(p[key]);
    const ta = el('textarea', { id: fid(key), rows: String(rows), class: 'pk-code', 'aria-label': label, spellcheck: 'false' });
    ta.value = initial;
    const prev = el('div', { class: 'pk-preview', id: 'prodPrev_' + key, 'aria-label': 'Podgląd: ' + label });
    const warn = el('div', { class: 'notice warn', hidden: true, role: 'status' }, 'Część treści (np. skrypty, ramki, atrybuty zdarzeń) jest niedozwolona i zostanie usunięta przy zapisie — podgląd pokazuje wynik po oczyszczeniu.');
    const render = () => { const clean = sanitizeHtml(ta.value); prev.innerHTML = clean || ''; if (!clean) prev.replaceChildren(el('span', { class: 'muted small' }, 'Podgląd pojawi się tutaj.')); warn.hidden = clean.replace(/\s+/g, '') === ta.value.replace(/\s+/g, '') || !ta.value.trim(); };
    const wrapSel = (open, close) => { const s = ta.selectionStart, e2 = ta.selectionEnd, v = ta.value; ta.value = v.slice(0, s) + open + v.slice(s, e2) + close + v.slice(e2); ta.focus(); ta.selectionStart = s + open.length; ta.selectionEnd = e2 + open.length; ta.dispatchEvent(new Event('input')); };
    const tb = (t, tipText, a, b) => el('button', { type: 'button', class: 'secondary small', title: tipText, onclick: () => wrapSel(a, b) }, t);
    const bar2 = el('div', { class: 'pk-tb', role: 'toolbar', 'aria-label': 'Formatowanie: ' + label },
      tb('B', 'Pogrubienie zaznaczonego tekstu', '<strong>', '</strong>'), tb('I', 'Kursywa', '<em>', '</em>'), tb('Nagłówek', 'Nagłówek (h3)', '<h3>', '</h3>'), tb('Akapit', 'Akapit', '<p>', '</p>'),
      tb('• Lista', 'Lista punktowana — każdy punkt w osobnym <li>', '<ul>\n<li>', '</li>\n</ul>'), tb('Link', 'Odnośnik: wstawia adres https://', '<a href="https://">', '</a>'), tb('↵', 'Nowa linia', '', '<br>'));
    const e = add(key, 'opisy', { kind: 'html', label, input: ta, initial, read: () => ta.value, reset: () => { ta.value = initial; render(); e.show(''); }, value: () => ta.value,
      validate: () => (ta.value.length > (key === 'content_html' ? 200000 : 20000) ? label + ': za długi tekst.' : ''), show: m => { e.err.textContent = m; e.err.hidden = !m; } });
    ta.addEventListener('input', () => { render(); refresh(); });
    render();
    e.err = el('div', { class: 'pk-err', role: 'alert', hidden: true });
    e.wrap = el('div', { class: 'pk-f pk-wide', title: tip }, el('span', { class: 'pk-l tip' }, label), bar2, ta, warn, el('div', { class: 'pk-prevhead' }, 'Podgląd'), prev, e.err);
    return e.wrap;
  }
  const extraState = { loaded: false, loading: false, error: '', data: null };
  const metaInit = () => { const m = (extraState.data && extraState.data.meta) || []; const f = k => m.find(x => x && x.meta_key === k); return { free: f('free_delivery') ? isOn(f('free_delivery').meta_value) : false, over: f('produkt_opis_nadpisz_sekcjami') ? isOn(f('produkt_opis_nadpisz_sekcjami').meta_value) : false, rel: f('produkt_powiazany') ? str(f('produkt_powiazany').meta_value) : '' }; };
  const metaOverHost = el('div', { class: 'pk-f pk-wide', id: 'prodMetaOver' }), metaFreeHost = el('div', { class: 'pk-f', id: 'prodMetaFree' });
  panels.opisy = el('div', { class: 'pk-row' },
    htmlEditor('content_html_short', 'Opis skrócony', 'Krótki opis widoczny przy produkcie na liście i w karcie', 5),
    htmlEditor('content_html', 'Opis pełny', 'Pełny opis produktu na stronie sklepu. Wolno: akapity, nagłówki, listy, tabele, linki, obrazy. Skrypty i ramki są usuwane.', 14),
    inp('video_description', 'opisy', 'Filmy (adresy lub kod osadzenia)', { tip: 'Pole „filmy” z Selly — adresy filmów do wyświetlenia przy produkcie', kind: 'area', max: 2000, attrs: { rows: '2' }, wide: true }),
    metaOverHost);

  // ── SEO ────────────────────────────────────────────────────────────────────────────────────────
  const seoPrev = el('div', { class: 'pk-serp', id: 'prodSerp', 'aria-label': 'Podgląd wyniku w wyszukiwarce' });
  const upSerp = () => {
    const t = (reg.get('html_title').input.value || reg.get('name').input.value || 'Tytuł strony'), d = reg.get('html_description').input.value || 'Opis strony — wpisz opis SEO, aby kontrolować, co pokaże wyszukiwarka.';
    const slug = reg.get('product_rewrite').input.value;
    let base = isUrl(p.uri) ? p.uri : adminUrl().replace(/adm\/?$/, '');
    if (slug && isUrl(p.uri)) base = p.uri.replace(/[^/]*$/, '') + slug;
    seoPrev.replaceChildren(el('div', { class: 'pk-serp-t' }, t.slice(0, 70)), el('div', { class: 'pk-serp-u' }, base), el('div', { class: 'pk-serp-d' }, d.slice(0, 170)));
  };
  const counter = (key, ideal) => { const e = () => reg.get(key); return el('span', { class: 'pk-count', id: 'prodCnt_' + key }, ''); };
  panels.seo = el('div', { class: 'pk-row' },
    inp('html_title', 'seo', 'Tytuł strony (SEO)', { tip: 'Tytuł w wynikach wyszukiwarki i na karcie przeglądarki. Zalecane do ok. 60 znaków; puste = nazwa produktu.', max: 255, hint: counter('html_title'), w: 'l' }),
    inp('html_description', 'seo', 'Opis strony (SEO)', { tip: 'Opis pod tytułem w wynikach wyszukiwarki. Zalecane do ok. 160 znaków.', kind: 'area', max: 500, attrs: { rows: '3' }, hint: counter('html_description') }),
    inp('html_keywords', 'seo', 'Słowa kluczowe', { tip: 'Słowa kluczowe oddzielone przecinkami (dziś mają małe znaczenie dla wyszukiwarek)', max: 500, w: 'l' }),
    inp('product_rewrite', 'seo', 'Adres produktu (końcówka URL)', { tip: 'Końcówka adresu strony produktu: małe litery bez polskich znaków, cyfry i myślniki. Zmiana adresu zmienia link do produktu!', max: 255, w: 'l',
      check: v => (v && !/^[A-Za-z0-9][A-Za-z0-9._\-/]*$/.test(v) ? 'Adres: tylko litery bez polskich znaków, cyfry, „-”, „_”, „.” i „/”.' : ''),
      hint: el('button', { type: 'button', class: 'linkbtn', title: 'Wstawia adres utworzony z nazwy produktu', onclick: () => { const e = reg.get('product_rewrite'); e.input.value = slugFromName(); e.input.dispatchEvent(new Event('input')); } }, 'Utwórz z nazwy') }),
    el('div', { class: 'pk-f pk-wide' }, el('span', { class: 'pk-l tip', title: 'Orientacyjny wygląd wyniku w wyszukiwarce' }, 'Podgląd w wyszukiwarce'), seoPrev));
  panels.seo.addEventListener('input', () => {
    upSerp();
    for (const [k, ideal] of [['html_title', 60], ['html_description', 160]]) { const c = document.getElementById('prodCnt_' + k), n = reg.get(k).input.value.length; if (c) { c.textContent = n + ' / ' + ideal + ' znaków'; c.classList.toggle('over', n > ideal); } }
  });

  // ── Wymiary i wysyłka ──────────────────────────────────────────────────────────────────────────
  panels.wysylka = el('div', { class: 'pk-form' },
    grp('Waga i wymiary paczki', 'Z wagi i wymiarów przewoźnicy i SpeedMail liczą koszt dostawy oraz dobór paczki',
      inp('weight', 'wysylka', 'Waga (kg)', { tip: 'Waga produktu — używana do wyliczenia kosztu dostawy', kind: 'num', init: n0(p.weight), check: numCheck('Waga'), w: 'xs' }),
      inp('length', 'wysylka', 'Długość (cm)', { tip: 'Wymiar produktu w centymetrach', kind: 'num', init: n0(p.length), check: numCheck('Długość'), w: 'xs' }),
      inp('width', 'wysylka', 'Szerokość (cm)', { tip: 'Wymiar produktu w centymetrach', kind: 'num', init: n0(p.width), check: numCheck('Szerokość'), w: 'xs' }),
      inp('height', 'wysylka', 'Wysokość (cm)', { tip: 'Wymiar produktu w centymetrach', kind: 'num', init: n0(p.height), check: numCheck('Wysokość'), w: 'xs' }),
      chk('overall_dimensions', 'wysylka', 'Produkt gabarytowy', 'Zaznacz, jeśli paczka jest ponadgabarytowa (inne stawki przewoźników)')),
    grp('Dostawa', null,
      inp('delivery', 'wysylka', 'Czas dostawy (tekst)', { tip: 'Tekst o czasie realizacji pokazywany przy produkcie, np. „2–3 dni robocze”', max: 255 }),
      metaFreeHost),
    el('div', { class: 'pk-note' }, 'Formy dostawy dla tego produktu: ', el('a', { href: tabHref('platnosci'), title: 'Które formy płatności i dostawy są dostępne dla tego produktu i ile kosztują', onclick: tabClick('platnosci') }, '„Płatności i dostawa”'),
      creating ? ' (po utworzeniu produktu)' : null, '. Cennik dostaw — moduł Przesyłki.'));

  // ── Dane „na żądanie”: meta, zdjęcia, atrybuty, powiązane ──────────────────────────────────────
  let photos = [], feats = [], cats = [], catsInitial = [];
  const photosHost = el('div', { id: 'prodPhotos' }), featHost = el('div', { id: 'prodFeats' }), relHost = el('div', { id: 'prodRelated' });
  const lazyNote = t => el('div', { class: 'notice warn', role: 'status' }, t);

  // zakładka Zdjęcia: galeria i dodawanie (js/modules/produktKartaZdjecia.js)
  // ładowana dopiero przy pierwszym rysowaniu zdjęć (po products:extra) — bez dodatkowego żądania przy otwarciu karty
  const photosView = () => import('./produktKartaZdjecia.js?v=56c844f7').then(m => { if (live()) m.photosPanel(photosHost, { id, product: p, photos, variants: r.variants, reload: () => loadExtra(true), sellyRoute }); });

  function featuresView() {
    const rows = feats.map((f, i) => {
      const nm = el('input', { type: 'text', value: f.name, maxlength: '200', 'aria-label': 'Nazwa atrybutu ' + (i + 1), placeholder: 'np. Kolor', oninput: () => { f.name = nm.value; refresh(); } });
      const vl = el('input', { type: 'text', value: f.values, maxlength: '2000', 'aria-label': 'Wartości atrybutu ' + (i + 1), placeholder: 'wartości po przecinku, np. czerwony, biały', title: 'Jedna lub kilka wartości oddzielonych przecinkami', oninput: () => { f.values = vl.value; refresh(); } });
      return el('div', { class: 'pk-feat' }, nm, vl, el('button', { type: 'button', class: 'secondary small', title: 'Usuń ten atrybut (zmiana zapisze się po kliknięciu „Zapisz zmiany”)', 'aria-label': 'Usuń atrybut ' + (i + 1), onclick: () => { feats.splice(i, 1); featuresView(); refresh(); } }, '✕'));
    });
    featHost.replaceChildren(el('div', { class: 'pk-note' }, 'Atrybuty (cechy) opisują produkt w sklepie, np. Kolor, Materiał. ', el('strong', null, 'Zapis zastępuje całą listę atrybutów produktu'), ' — dlatego widzisz tu wszystkie.'),
      rows.length ? el('div', null, rows) : el('div', { class: 'empty' }, 'Produkt nie ma atrybutów.'),
      el('button', { type: 'button', class: 'secondary', id: 'prodFeatAdd', title: 'Dodaje pusty wiersz atrybutu', onclick: () => { feats.push({ name: '', values: '' }); featuresView(); refresh(); } }, '+ Dodaj atrybut'),
      el('div', { class: 'pk-note' }, 'Grupy wariantów i opcji: ', el('a', { href: '#/atrybuty-grupy', class: 'btn-link', title: 'Grupy atrybutów (warianty i opcje) w panelu' }, 'Grupy atrybutów'),
        ' · przypisanie atrybutów-wariantów do tego produktu — w Selly: ', sellyLink('Atrybuty produktu ↗', sellyRoute('produkty.produktAtrybuty', id), 'Otwiera atrybuty tego produktu w Selly')));
  }

  function relatedView() {
    const d = extraState.data || {};
    const chips = cats.map(c => el('span', { class: 'pk-chip' }, c.name || '#' + c.id, el('button', { type: 'button', class: 'linkbtn', title: 'Usuń kategorię dodatkową (zapis po kliknięciu „Zapisz zmiany”)', 'aria-label': 'Usuń kategorię ' + (c.name || c.id), onclick: () => { cats = cats.filter(x => String(x.id) !== String(c.id)); relatedView(); refresh(); } }, '✕')));
    const addable = (dicts.categories || []).filter(x => !cats.some(c => String(c.id) === String(x.id)) && String(x.id) !== str(p.category_id));
    const bs = bigSelect(addable, '', 'Dodaj kategorię dodatkową', '— wybierz kategorię —');
    bs.select.id = 'prodCatAdd';
    bs.select.addEventListener('change', () => { const v = bs.select.value; if (!v) return; const it = (dicts.categories || []).find(x => String(x.id) === v); cats.push({ id: v, name: it ? it.name : '#' + v }); relatedView(); refresh(); });
    const same = (d.sameBinding || []);
    relHost.replaceChildren(
      el('div', { class: 'pk-sec' }, el('h3', null, 'Kategorie dodatkowe'), el('div', { class: 'pk-chips', id: 'prodCats' }, chips.length ? chips : el('span', { class: 'muted small' }, 'Brak kategorii dodatkowych.')), bs.node),
      el('div', { class: 'pk-sec' }, el('h3', null, 'Produkty powiązane'),
        el('div', { class: 'pk-grid' }, panelsRel.binding, panelsRel.rel),
        (d.relatedNamed || []).length ? el('div', { class: 'pk-chips' }, 'Wskazane produkty: ', d.relatedNamed.map(x => el('a', { class: 'pk-chip', href: '#/produkty/' + encodeURIComponent(x.id), title: 'Otwiera kartę produktu' }, x.name || '#' + x.id))) : null,
        same.length ? el('div', null, el('div', { class: 'muted small' }, 'Inne produkty z tym samym kodem powiązania (' + same.length + '):'), el('ul', { class: 'pk-chips', id: 'prodSame' }, same.map(x => el('li', null, el('a', { class: 'pk-chip', href: '#/produkty/' + encodeURIComponent(x.id), title: 'Otwiera kartę produktu' }, x.name || '#' + x.id, x.code ? ' · ' + x.code : ''))))) : null),
      (d.shops || []).length ? el('div', { class: 'pk-sec' }, el('h3', null, 'Sklepy'), el('div', { class: 'pk-chips' }, d.shops.map(s => el('span', { class: 'pk-chip', title: 'Sklep, w którym produkt jest dostępny (multisklep) — zmiana w Selly' }, s.shop_name || '#' + s.shop_id)))) : null,
      el('div', { class: 'pk-note' }, 'Produkty polecane w koszyku, tagi, subskrypcje i pliki do pobrania — zakładka „Dodatkowe”; wygląd bloku powiązanych i produkt kanoniczny — „Opcje sprzedaży”.'));
  }
  const panelsRel = {
    binding: inp('binding_code', 'powiazane', 'Kod powiązania', { tip: 'Produkty z tym samym kodem są łączone w sklepie (np. ten sam model w różnych kolorach)', max: 100 }),
    rel: null,
  };
  panels.zdjecia = el('div', null, photosHost);
  panels.warianty = el('div', null);
  panels.atrybuty = el('div', null, featHost);
  panels.powiazane = el('div', null, relHost);
  panels.gpsr = el('div', { id: 'prodGpsr' });
  const sellyTabLoaded = new Set();
  let priceLoaded = false;
  for (const k of SELLY_TABS) panels[k] = el('div', { id: 'prodSelly_' + k });
  let gpsrLoaded = false;

  // meta: opis blokowy, darmowa dostawa, produkty powiązane (wskazane ręcznie) — rejestrowane po wczytaniu extra
  function mountMeta() {
    const m = metaInit();
    const mk = (key, mkey, label, tip, initial, host, tab) => {
      const c = el('input', { type: 'checkbox', id: fid(key), checked: initial, 'aria-label': label });
      const e = add(key, tab, { kind: 'meta', cmp: 'check', label, shown: 'check', input: c, initial, meta: mkey, read: () => c.checked, reset: () => { c.checked = initial; }, value: () => c.checked, validate: () => '' });
      c.addEventListener('change', refresh);
      e.wrap = el('label', { class: 'pk-chk', title: tip }, c, el('span', { class: 'tip' }, label));
      host.replaceChildren(e.wrap);
    };
    mk('meta:free_delivery', 'free_delivery', 'Darmowa dostawa', 'Produkt z darmową dostawą (nie dolicza kosztu wysyłki)', m.free, metaFreeHost, 'wysylka');
    mk('meta:over', 'produkt_opis_nadpisz_sekcjami', 'Opis blokowy zastępuje opis HTML', 'Gdy w Selly zbudowano opis z bloków, pokazuje go zamiast opisu HTML na stronie produktu', m.over, metaOverHost, 'opisy');
    const relInit = m.rel;
    const ri = el('input', { type: 'text', id: fid('meta:rel'), value: relInit, maxlength: '2000', 'aria-label': 'Produkty powiązane (ID)' });
    const e = add('meta:rel', 'powiazane', { kind: 'meta', input: ri, initial: relInit, meta: 'produkt_powiazany', cmp: 'text', read: () => ri.value, reset: () => { ri.value = relInit; e.show(''); }, value: () => ri.value,
      validate: () => (ri.value.trim() && !/^[\d\s,;]+$/.test(ri.value.trim()) ? 'Produkty powiązane: podaj numery ID produktów oddzielone przecinkami.' : ''), show: m2 => { e.err.textContent = m2; e.err.hidden = !m2; } });
    ri.addEventListener('input', () => { refresh(); if (e.err.textContent) e.show(e.validate()); });
    panelsRel.rel = wrapField(e, 'Produkty powiązane (numery ID)', ri, 'Numery ID produktów wyświetlanych jako powiązane, oddzielone przecinkami (ID widać na liście produktów)');
    // atrybuty i kategorie dodatkowe jako pola „własne”
    const d = extraState.data || {};
    feats = (d.features || []).map(f => ({ name: str(f.name), values: (Array.isArray(f.values) ? f.values : [f.values]).filter(v => v != null).map(String).join(', ') }));
    const fInit = JSON.stringify(feats);
    const featText = list => list.filter(f => f.name.trim()).map(f => f.name + ': ' + f.values).join('; ') || '(brak)';
    add('features', 'atrybuty', { kind: 'custom', label: 'Atrybuty', describe: () => ({ before: featText(JSON.parse(fInit)), after: featText(feats) }), isDirty: () => JSON.stringify(feats) !== fInit, reset: () => { feats = JSON.parse(fInit); featuresView(); }, validate: () => (feats.some(f => !f.name.trim() && f.values.trim()) ? 'Atrybut z wartościami musi mieć nazwę.' : '') });
    cats = (d.multiCat || []).map(c => ({ id: String(c.id), name: c.name || '' }));
    const named = c => { const it = (dicts.categories || []).find(x => String(x.id) === String(c.id)); return { id: c.id, name: it ? it.name : c.name }; };
    cats = cats.map(named);
    catsInitial = cats.map(c => c.id).sort();
    const catText = ids => ids.map(i => named({ id: i, name: '#' + i }).name).join(', ') || '(brak)';
    add('multicat', 'powiazane', { kind: 'custom', label: 'Kategorie dodatkowe', describe: () => ({ before: catText(catsInitial), after: catText(cats.map(c => c.id)) }), isDirty: () => JSON.stringify(cats.map(c => c.id).sort()) !== JSON.stringify(catsInitial), reset: () => { cats = catsInitial.map(i => named({ id: i, name: '' })); relatedView(); }, validate: () => '' });
    photos = d.photos || [];
    photosView(); featuresView(); relatedView(); refresh();
  }

  async function loadExtra(force) {
    if (creating || extraState.loading || (extraState.loaded && !force)) return;
    extraState.loading = true;
    try {
      extraState.data = await api('products:extra', { id });
      if (!live()) return;
      if (!extraState.loaded) mountMeta(); else { photos = extraState.data.photos || []; photosView(); }
      extraState.loaded = true;
    } catch (e) {
      extraState.error = e.message || 'błąd';
      for (const h of [photosHost, featHost, relHost]) h.replaceChildren(lazyNote('Nie udało się pobrać tych danych z Selly: ' + extraState.error + '. '), el('button', { type: 'button', class: 'secondary', onclick: () => { extraState.error = ''; extraState.loading = false; loadExtra(true); } }, 'Spróbuj ponownie'));
    } finally { extraState.loading = false; }
  }
  for (const h of [photosHost, featHost, relHost]) h.replaceChildren(loadingBox('Pobieram dane z Selly…'));

  // ── Warianty: edycja w wierszu, dodawanie, usuwanie (js/modules/produktWarianty.js) ─────────────
  if (!creating) variantsPanel(panels.warianty, { id, product: p, variants: r.variants, variantsError: r.variantsError, reload, sellyRoute, textVal });

  // ── Zapis ──────────────────────────────────────────────────────────────────────────────────────
  const msgBox = el('div', { id: 'prodSaveMsg', role: 'status' });
  const goTab = t => {
    if (!tabBtns.has(t)) return;
    const was = root.classList.contains('pk-open');
    activate(t); openSection(true);
    if (!was && !creating && isPhone()) main.scrollIntoView({ block: 'start' });   // telefon: sekcja otwiera się od góry
  };
  /** Pokazuje i podświetla kontrolkę: rozwija zwinięte grupy, przewija, ustawia fokus (klasa pk-flash gaśnie sama). */
  function flashNode(node) {
    for (let d = node.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    const wrap = node.closest('.pk-f, .pk-chk, .switch') || node;
    wrap.classList.remove('pk-flash'); void wrap.offsetWidth; wrap.classList.add('pk-flash');
    setTimeout(() => wrap.classList.remove('pk-flash'), 2600);
    if (node.scrollIntoView) node.scrollIntoView({ block: 'center' });
    if (node.focus) node.focus({ preventScroll: true });
  }
  /** „popraw” z „Co nie gra”: otwiera właściwą zakładkę i podświetla pole (dane „na żądanie” — czeka, aż się pojawią). */
  function fix(k) {
    const target = (FIX[k] || [])[1], e = target ? reg.get(target) : null;
    if (e && e.inHead) { openSection(false); flashNode(e.input); return; }
    const tab = e ? e.tab : ISSUE_TAB[k];
    if (!tabBtns.has(tab)) return;
    goTab(tab);
    let tries = 15;
    const run = () => {
      if (!live()) return;
      const node = e ? e.input : target ? panels[tab].querySelector(target) : null;
      if (node && node.isConnected) flashNode(node); else if (target && tries-- > 0) setTimeout(run, 200);
    };
    run();
  }
  function validate() {
    const errs = [];
    for (const e of reg.values()) { if (!e.show) continue; if (!creating && !e.isDirty() && e.kind !== 'html') continue; const m = e.validate(); e.show(m); if (m && !/^EAN to zwykle/.test(m)) errs.push({ tab: e.tab, key: e.key, msg: m }); }
    if (creating) for (const k of ['name', 'category_id']) { const e = reg.get(k), m = e.validate(); e.show(m); if (m && !errs.some(x => x.key === k)) errs.push({ tab: 'podstawowe', key: k, msg: m }); }
    // pola wymagane (ta sama lista sprawdzana jest na serwerze — tu tylko szybsza, czytelniejsza odpowiedź przy polu)
    if (creating && RS.PC) for (const m of RS.PC.missingRequired(curFields(), newOpts())) { const e = reg.get(m.key); if (!e || errs.some(x => x.key === m.key)) continue; if (e.show) e.show(m.msg); errs.push({ tab: e.tab, key: m.key, msg: m.msg }); }
    return errs;
  }
  function productFields(onlyDirty) {
    const out = {};
    for (const e of reg.values()) {
      if (e.kind === 'custom' || e.kind === 'meta' || e.key.startsWith('flag:') || e.key === 'promotion_category') continue;
      if (onlyDirty && !e.isDirty()) continue;
      const v = e.value();
      if (e.kind === 'check') out[e.key] = !!v;
      else if (e.kind === 'num' || e.kind === 'int') { if (v === '' && !onlyDirty) continue; out[e.key] = v === '' ? 0 : Number(String(v).replace(',', '.')); }
      else if (e.kind === 'select') { if (v === '' && !onlyDirty) continue; out[e.key] = ['category_id', 'producer_id', 'availability_id', 'unit_of_measure', 'warehouse_id'].includes(e.key) ? Number(v) || 0 : v; }
      else { if (v === '' && !onlyDirty) continue; out[e.key] = v; }
    }
    const pk = [...PROMOS.map(x => 'flag:' + x[0])];
    if (pk.some(k => reg.get(k).isDirty()) || (!onlyDirty && pk.some(k => reg.get(k).value()))) out.promotion = PROMOS.filter(x => reg.get('flag:' + x[0]).value()).map(x => x[0]).join(',');
    const pc = reg.get('promotion_category');
    if (pc.isDirty() || (!onlyDirty && pc.value())) out.promotion_category = pc.value() ? (Number(p.promotion_category) > 0 ? Number(p.promotion_category) : 1) : 0;
    return out;
  }
  /** Lista zmian do podglądu: pole, było, będzie (opisy HTML — długość; atrybuty i kategorie — lista). */
  function changeRows() {
    const rows = [];
    for (const e of reg.values()) {
      if (!e.isDirty()) continue;
      if (e.describe) { rows.push({ label: e.label || e.key, ...e.describe() }); continue; }
      const kind = e.shown || e.kind;
      if (e.kind === 'num' && / \(zł\)$/.test(e.label || '')) { const m = v => (v === '' || v == null ? '' : money(v) + ' zł'); rows.push({ label: e.label.replace(' (zł)', ''), before: m(e.initial), after: m(String(e.value()).replace(',', '.')) }); continue; }
      rows.push({ label: e.label || e.key, before: shownValue(kind, e.initial, e.input), after: shownValue(kind, e.value(), e.input) });
    }
    return rows;
  }
  let saving = false;   // Ctrl+S / S wołają save() wprost, z pominięciem wyłączonego przycisku — zapis w toku nie wychodzi drugi raz
  async function save() {
    if (saving) return;
    saving = true;
    try { await saveNow(); } finally { saving = false; }
  }
  async function saveNow() {
    const errs = validate();
    if (errs.length) { goTab(errs[0].tab); const bad = reg.get(errs[0].key); if (bad && bad.input) flashNode(bad.input); msgBox.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, errs[0].msg + (errs.length > 1 ? ' (i ' + (errs.length - 1) + ' inne)' : ''))); bar.say(errs[0].msg); return; }
    const dirty = new Set(dirtyKeys());
    if (!creating && !dirty.size) { msgBox.replaceChildren(el('div', { class: 'muted small' }, 'Nic nie zmieniono.')); return; }
    if (creating) { await doSave(dirty); return; }
    // po zapisie karta wczytuje się od nowa — zakładki zapisywane osobno (płatności, GPSR, tagi…) straciłyby wpisane zmiany
    if (formsDirty(root) && !await askConfirm('W zakładce zapisywanej osobnym przyciskiem (np. płatności i dostawa, GPSR, tagi) masz niezapisane zmiany. Zapis karty odświeży ekran i one znikną.\n\nNajpierw zapisz je w tamtej zakładce.', { id: 'prodTabsDirty', title: 'Niezapisane zmiany w innej zakładce', confirmLabel: 'Porzuć je i zapisz kartę', focus: 'cancel' })) return;
    await doSave(dirty);   // „było → będzie” widać w pasku zapisu; okno tylko przy ryzykownej cenie (decyduje serwer)
  }
  async function doSave(dirty) {
    bar.busy(true); msgBox.replaceChildren(el('div', { class: 'muted small' }, 'Zapisuję…'));
    const failed = []; let done = 0;
    const sent = new Map([...reg.values()].filter(e => e.input && e.read).map(e => [e, e.read()]));   // stan wysłany — wpisane w trakcie zapisu ma zostać po odświeżeniu karty
    try {
      if (creating) {
        const nf = productFields(false);
        if (optLater.checked && nf.price == null) nf.price = 0;
        const res = await saveWithRisk(ok => api('products:create', { fields: nf, ...newOpts(), ...ok, opId: createKey }));
        if (!res) { bar.busy(false); msgBox.replaceChildren(); refresh(); goTab('ceny'); return; }
        flash('', 'Produkt dodany w Selly (ukryty, dopóki go nie włączysz)');
        if (!live()) return;
        cur = null;
        if (res && res.id) go('/produkty/' + encodeURIComponent(res.id) + '?tab=ceny&krok=ceny'); else go('/produkty');   // krok 2: kalkulator cen na nowym produkcie
        return;
      }
      const f = productFields(true);
      if (Object.keys(f).length) {
        try {
          const res = await saveWithRisk(ok => api('products:update', { id, fields: f, ...ok }), { was: Object.fromEntries(ZERO_PRICE.map(k => [k, Number(p[k]) || null])) });
          if (!res) { bar.busy(false); msgBox.replaceChildren(); refresh(); goTab('ceny'); return; }   // „Wróć i popraw”: nic nie wysłano, zmiany zostają w polach
          done += res.saved ? res.saved.length : Object.keys(f).length;
        } catch (e) { failed.push(e.message || 'błąd zapisu pól'); }
      }
      const metas = [...reg.values()].filter(e => e.kind === 'meta' && e.isDirty());
      if (metas.length) { try { await api('products:setMeta', { id, items: metas.map(e => ({ key: e.meta, value: e.input.type === 'checkbox' ? e.input.checked : e.input.value })) }); done += metas.length; } catch (e) { failed.push('Ustawienia dodatkowe: ' + (e.message || 'błąd')); } }
      if (dirty.has('features')) { try { await api('products:setFeatures', { id, features: feats.map(x => ({ name: x.name, values: x.values.split(',').map(s => s.trim()).filter(Boolean) })).filter(x => x.name.trim()) }); done++; } catch (e) { failed.push('Atrybuty: ' + (e.message || 'błąd')); } }
      if (dirty.has('multicat')) {
        const now = cats.map(c => c.id), was = catsInitial;
        try { await api('products:setCategories', { id, add: now.filter(x => !was.includes(x)), remove: was.filter(x => !now.includes(x)) }); done++; } catch (e) { failed.push('Kategorie dodatkowe: ' + (e.message || 'błąd')); }
      }
    } catch (e) {
      if (creating && e && e.uncertain) {
        bar.busy(false); bar.say('Produkt mógł powstać — sprawdź listę');
        msgBox.replaceChildren(el('div', { class: 'notice error', role: 'alert', id: 'prodUnsure' }, el('p', null, e.message, ' ', el('a', { href: '#/produkty', target: '_blank', rel: 'noopener' }, 'Lista produktów ↗')),
          el('button', { type: 'button', class: 'secondary', id: 'prodCheckedRetry', title: 'Od razu dodaje produkt jeszcze raz. Najpierw zajrzyj na listę produktów — inaczej może powstać drugi taki sam', onclick: () => { allowRepeat('products:create'); createKey = newOpId(); doSave(dirty); } }, 'Nie ma go na liście — dodaj jeszcze raz')));
        refresh(); return;
      }
      failed.push(e.message || 'błąd');
    }
    bar.busy(false);
    if (failed.length && !live()) { flash('', 'Produkt ' + (p.name || id) + ' — nie wszystko się zapisało: ' + failed.join('; '), 'error'); return; }
    if (failed.length) { msgBox.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, 'Nie wszystko się zapisało: ' + failed.join('; '))); bar.say('Nie zapisano: ' + failed[0]); refresh(); return; }
    flash('', 'Zapisano w Selly: ' + cnt(done, 'zmiana', 'zmiany', 'zmian'));
    if (!live()) return;   // otwarta jest już inna karta: jej ochrona niezapisanych zmian zostaje
    const late = [...sent].filter(([e, v]) => e.read() !== v).map(([e]) => [e.key, e.read()]);
    cur = null;
    reload(false, null, late);
  }
  function undo() { for (const e of reg.values()) e.reset(); updNet(); upSerp(); msgBox.replaceChildren(); bar.say(''); refresh(); }


  // ── Odpowiednik z poprzedniego roku i „Co nie gra” (js/modules/produktKartaNaglowek.js) ─────────────
  const { createOp, RS, optVirtual, optLater, newOpts, curFields, refBox, schedRef, lookupRef } = counterpartStatus({ creating, id, p, reg, refresh, updNet, live, tabBtns, navBtns, fix,
    getBody: () => body, ISSUE_TAB, FIX, TAB_GROUP });
  let createKey = createOp;   // nowy klucz dopiero, gdy użytkownik sprawdził, że produkt nie powstał

  // ── Sekcje (nawigacja) i podzakładki ───────────────────────────────────────────────────────────
  // 6 sekcji (GROUPS): komputer — lewa kolumna, tablet — rząd u góry, telefon — lista sekcji, a po wyborze sekcja na cały ekran z „← Sekcje”.
  // Zakładki (#prodTab_<k>, panele #prodPanel_<k>) zostają — widać tylko te z bieżącej sekcji; sekcja z jedną zakładką nie pokazuje rzędu zakładek.
  const tabLabel = Object.fromEntries(TABS);
  const groups = GROUPS.map(([key, label, tip, list]) => ({ key, label, tip, list, on: list.filter(t => tabs.some(x => x[0] === t)) }));
  const groupLast = new Map();   // ostatnio otwarta zakładka sekcji
  const root = el('div', { class: 'pk-root' + (creating ? ' pk-creating' : '') });
  const tabList = el('div', { class: 'pk-tabs', role: 'tablist', 'aria-label': 'Zakładki sekcji' });
  const tabPanels = el('div', { class: 'pk-panels' });
  const secTitle = el('strong', { class: 'pk-sectitle', id: 'prodSecTitle' });
  const main = el('div', { class: 'pk-main', id: 'prodMain' });
  const openSection = on => { root.classList.toggle('pk-open', !!on); lastOpen = { id, open: !!on }; };
  const activate = t => {
    lastTab = { id, tab: t };
    // bieżąca zakładka w adresie (bez przeładowania i bez wpisu w historii) — odświeżenie strony otwiera tę samą zakładkę
    if (!creating && id) {
      try {
        const [path, q = ''] = location.hash.slice(1).split('?'), sp = new URLSearchParams(q);
        // zakładka domyślna (Podstawowe) = czysty adres #/produkty/<id> — ładniejszy link, bez zmiany adresu przy samym otwarciu karty
        const want = t === 'podstawowe' ? null : t;
        if (sp.get('tab') !== want && /^\/produkty\//.test(path)) { if (want) sp.set('tab', want); else sp.delete('tab'); sp.delete('krok'); const q2 = sp.toString(); history.replaceState(history.state, '', '#' + path + (q2 ? '?' + q2 : '')); }
      } catch (e) { /* adres bez zmian */ }
    }
    const g = groups.find(x => x.key === TAB_GROUP[t]);
    groupLast.set(g.key, t);
    for (const [k, b] of tabBtns) { const on = k === t; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; b.classList.toggle('on', on); panels[k].hidden = !on; }
    for (const b of tabList.children) b.hidden = b.dataset.group !== g.key;
    tabList.hidden = g.list.length < 2;
    for (const [k, a] of navBtns) { if (k === g.key) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }
    secTitle.textContent = g.label;
    if (LAZY_TABS.has(t)) loadExtra(false);
    if (t === 'ceny' && priceHost && !priceLoaded) {
      priceLoaded = true;
      import('./cenyWidok.js?v=56c844f7').then(m => m.mountPriceView(priceHost, id, { onSellySaved: res => {
        // ceny w Selly zmienione kalkulatorem: pola poniżej pokazują stare wartości — odświeżamy kartę (gdy nie ma w niej niezapisanych zmian)
        if (res && res.allSaved && !productCardDirty()) { reload(); return; }
        priceStale.replaceChildren(el('div', { class: 'notice info' }, 'Kalkulator zmienił ceny w Selly — pola poniżej pokazują wartości sprzed zapisu. ',
          el('button', { type: 'button', class: 'secondary small', onclick: () => reload(true) }, 'Odśwież kartę')));
      } })).catch(() => { priceLoaded = false; priceHost.replaceChildren(el('div', { class: 'notice error' }, 'Nie udało się wczytać widoku cen — przejdź na inną zakładkę i wróć, żeby spróbować ponownie.')); });
    }
    if (SELLY_TABS.has(t) && !sellyTabLoaded.has(t)) { sellyTabLoaded.add(t); import('./produktZakladki.js?v=56c844f7').then(m => m.mountProductTab(panels[t], id, t)); }
    if (t === 'gpsr' && !gpsrLoaded) { gpsrLoaded = true; import('./gpsr.js?v=56c844f7').then(m => m.mountProductGpsr(panels.gpsr, id)); }
  };
  for (const g of groups) for (const k of g.list) {
    if (!g.on.includes(k)) {   // przy tworzeniu: zakładki zapisywane osobnymi ekranami Selly — widoczne, wyłączone
      tabList.append(el('button', { type: 'button', role: 'tab', class: 'pk-tab', id: 'prodTab_' + k, 'data-group': g.key, disabled: true, 'aria-disabled': 'true',
        title: '„' + tabLabel[k] + '” zapisuje się osobnym ekranem Selly — będzie dostępne zaraz po utworzeniu produktu (krok 3)' }, tabLabel[k]));
      continue;
    }
    const b = el('button', { type: 'button', role: 'tab', id: 'prodTab_' + k, 'data-tab': k, 'data-group': g.key, 'aria-selected': 'false', 'aria-controls': 'prodPanel_' + k, class: 'pk-tab', onclick: () => goTab(k),
      onkeydown: ev => { const ks = g.on, n = ev.key === 'ArrowRight' ? ks[(ks.indexOf(k) + 1) % ks.length] : ev.key === 'ArrowLeft' ? ks[(ks.indexOf(k) + ks.length - 1) % ks.length] : null; if (n && n !== k) { ev.preventDefault(); activate(n); tabBtns.get(n).focus(); } } },
      tabLabel[k], el('span', { class: 'pk-dot', hidden: true, 'aria-label': 'zmienione' }, '●'));
    tabBtns.set(k, b); tabList.append(b);
    panels[k].id = 'prodPanel_' + k; panels[k].setAttribute('role', 'tabpanel'); panels[k].setAttribute('aria-labelledby', 'prodTab_' + k); panels[k].classList.add('pk-panel'); panels[k].hidden = true;
    tabPanels.append(panels[k]);
  }
  const nav = el('nav', { class: 'pk-nav', id: 'prodSecNav', 'aria-label': 'Sekcje karty produktu' });
  for (const g of groups) {
    const inner = () => [el('span', { class: 'pk-navi-t' }, g.label, el('span', { class: 'pk-gdot', hidden: true, 'aria-label': 'zmienione' }, '●'), el('span', { class: 'pk-navi-n', hidden: true })),
      el('span', { class: 'pk-navi-s' }, g.list.length > 1 ? g.list.map(t => tabLabel[t]).join(' · ') : g.tip)];
    if (!g.on.length) { nav.append(el('span', { class: 'pk-navi off', 'aria-disabled': 'true', title: '„' + g.label + '” — dostępne zaraz po utworzeniu produktu (krok 3)' }, ...inner())); continue; }
    const a = el('a', { class: 'pk-navi', id: 'prodGrp_' + g.key, href: tabHref(g.on[0]), title: g.tip, 'data-group': g.key,
      onclick: ev => { if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button) return; ev.preventDefault(); goTab(groupLast.get(g.key) || g.on[0]); } }, ...inner());
    navBtns.set(g.key, a); nav.append(a);
  }
  const backBar = el('div', { class: 'pk-backbar' },
    el('button', { type: 'button', class: 'secondary', id: 'prodSecBack', title: 'Wraca do nagłówka produktu i listy sekcji (niezapisane zmiany zostają)', onclick: () => { const g = TAB_GROUP[lastTab.tab]; openSection(false); root.scrollIntoView({ block: 'start' }); const a = navBtns.get(g); if (a) a.focus({ preventScroll: true }); } }, '← Sekcje'),
    creating || !isUrl(p.main_photo) ? null : el('img', { class: 'pk-backthumb', src: p.main_photo, alt: '', loading: 'lazy', onerror: ev => { ev.target.hidden = true; } }),
    el('span', { class: 'pk-backtxt' }, secTitle, creating ? null : el('span', { class: 'pk-backname', id: 'prodSecName', title: (p.name || 'Produkt ' + id) + ' · ID ' + id }, p.name || 'Produkt ' + id)));

  // ── Akcje: jedna główna kontekstowa („Co nie gra”), reszta w „Więcej ▾” ─────────────────────────
  const canW = canWrite('produkty'), isAdmin = !!(ctx.boot && ctx.boot.isAdmin);
  const dupHost = el('div', { id: 'prodDupHost' });
  function duplicateDialog() {
    const nm = el('input', { type: 'text', id: 'prodDupName', value: (p.name || '') + ' (kopia)', maxlength: '500', 'aria-label': 'Nazwa kopii' });
    const go2 = el('button', { type: 'button', class: 'primary', write: 'produkty', id: 'prodDupGo', onclick: async () => {
      if (!nm.value.trim()) { flash('', 'Podaj nazwę kopii'); return; }
      go2.disabled = true;
      try { const res = await api('products:duplicate', { id, name: nm.value.trim() }); flash('', 'Utworzono kopię (ukrytą)' + (res && res.notCopied && res.notCopied.length ? ' — nie skopiowano: ' + res.notCopied.join(', ') : '')); if (!live()) return; cur = null; go('/produkty/' + encodeURIComponent(res.id)); }
      catch (e) {
        if (e && e.uncertain) {   // Worker nie mógł sprawdzić w Selly: przycisk zostaje wyłączony, kopię robi dopiero świadome „jeszcze raz”
          const box = el('div', { class: 'notice error', role: 'alert', id: 'prodDupUnsure' }, el('p', null, e.message, ' ', el('a', { href: '#/produkty', target: '_blank', rel: 'noopener' }, 'Lista produktów ↗')),
            el('button', { type: 'button', class: 'secondary', onclick: () => { allowRepeat('products:duplicate'); box.remove(); go2.disabled = false; go2.click(); } }, 'Nie ma jej na liście — utwórz jeszcze raz'));
          go2.parentElement.before(box); return;
        }
        go2.disabled = false; flash('', 'Nie udało się zduplikować: ' + (e.message || 'błąd'));
      }
    } }, 'Utwórz kopię');
    openSection(false);   // telefon: okno jest w nagłówku karty
    dupHost.replaceChildren(el('div', { class: 'card ord-dialog', role: 'dialog', 'aria-label': 'Duplikowanie produktu' }, el('h3', null, 'Zduplikować produkt?'),
      el('p', { class: 'muted small' }, 'Skopiujemy dane, opisy, ceny, kategorie i atrybuty. Nie skopiujemy: zdjęć i plików, wariantów, stanów i lokalizacji w magazynie, EAN i symbolu, opcji sprzedaży (np. przedsprzedaż, prezent), darmowej dostawy, płatności i dostawy, GPSR, tagów ani cen indywidualnych klientów — uzupełnij je w kopii. Kopia jest ukryta w sklepie, dopóki jej nie włączysz.'),
      field('Nazwa kopii', nm), el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', onclick: () => dupHost.replaceChildren() }, 'Anuluj'), go2)));
    nm.focus(); nm.select();
  }
  if (cur && !creating && canW) cur.dup = duplicateDialog;
  const moreMenu = creating ? null : menuButton({ id: 'prodMore', label: 'Więcej', cls: 'secondary', title: 'Rzadsze akcje: duplikowanie, strona produktu w sklepie, funkcje produktu w Selly' + (isAdmin ? ', usuwanie' : ''), items: () => [
    { label: 'Duplikuj…', id: 'prodDup', disabled: !canW, title: canW ? 'Tworzy ukrytą kopię tego produktu (bez zdjęć, wariantów i stanów) — skrót D' : READONLY_TIP, run: duplicateDialog },
    isUrl(p.uri) ? { label: 'Zobacz w sklepie ↗', id: 'prodShop', title: 'Otwiera stronę produktu w sklepie (nowa karta)', run: () => window.open(p.uri, '_blank', 'noopener') } : null,
    { heading: 'W Selly (nowa karta)' },
    ...[['Pełny formularz produktu', 'produkty.zmienProdukt'], ['Warianty: blokady dostaw i importu', 'produkty.produktWarianty'], ['Pliki do pobrania (katalogi)', 'menadzer.produktPliki'],
      ['Pliki i katalogi GPSR', 'produkty.bezpieczenstwoProduktu']].map(([label, route]) => ({ label: label + ' ↗', title: 'Otwiera w Selly: ' + label, run: () => window.open(sellyRoute(route, id), '_blank', 'noopener') })),
    isAdmin ? { heading: 'Administrator' } : null,
    isAdmin ? { label: 'Usuń produkt…', id: 'prodDelete', disabled: !canW, title: canW ? 'Usuwa produkt z Selly na stałe (zapytamy o potwierdzenie). Zamiast usuwać możesz go ukryć — przełącznik „Widoczny w sklepie”.' : READONLY_TIP,
      run: () => deleteProductDialog({ id, name: p.name, onDone: () => { if (!live()) return; cur = null; go(o.listHash.replace(/^#/, '') || '/produkty'); } }) } : null].filter(Boolean) });

  // ── Nagłówek „w jednym spojrzeniu” ──────────────────────────────────────────────────────────────
  const topBar = el('div', { class: 'ord-detail-top pk-top' },
    o.preview ? el('a', { href: '#/produkty/' + encodeURIComponent(id), class: 'btn-secondary', id: 'prodFull', title: 'Otwiera pełną kartę tego produktu (na liście: Enter; środkowy przycisk myszy albo Ctrl+klik — w nowej karcie)' }, 'Otwórz pełną kartę')
      : el('a', { href: o.listHash, class: 'btn-link', id: 'prodBack', title: 'Wróć do listy z zachowanymi filtrami, wyszukiwaniem i stroną' }, '← Wróć do listy'),
    ...(() => {   // ‹ › po produktach z ostatnio oglądanej strony listy (same ID z pamięci karty przeglądarki)
      const ids = (!creating && !o.preview && o.order && o.order.ids) || [], i = ids.indexOf(String(id));
      if (i < 0 || ids.length < 2) return [];
      const lnk = (to, label, nid, tip, kbd) => (to ? el('a', { href: '#/produkty/' + encodeURIComponent(to), class: 'btn-link', id: nid, title: tip, 'data-kbd': kbd }, label) : el('span', { class: 'btn-link pk-nav-off', 'data-arrow': kbd === '[' ? '‹' : '›', 'aria-disabled': 'true', title: 'To ' + (kbd === '[' ? 'pierwszy' : 'ostatni') + ' produkt na tej stronie listy' }, label));
      return [lnk(ids[i - 1], '‹ Poprzedni', 'prodPrev', 'Poprzedni produkt z listy', '['), lnk(ids[i + 1], 'Następny ›', 'prodNext', 'Następny produkt z listy', ']')];
    })(),
    el('span', { class: 'spacer' }),
    creating ? null : el('span', { class: 'muted small tip pk-synced', title: 'Dane z kopii produktów synchronizowanej z Selly w tle; stany w magazynach i warianty — z Selly na żywo' }, 'dane z: ' + syncedLabel(r.syncedMs)),
    creating ? sellyLink('Pełny formularz w Selly ↗', sellyRoute('produkty.nowyProdukt', ''), 'Otwiera dodawanie produktu w Selly (np. dla opcji, których tu nie ma)') : el('span', { class: 'pk-actions' }, moreMenu));
  const { hero, facts, loadAuto } = cardHead({ creating, id, p, r, dicts, reg, stockList, whName, tabHref, tabClick, fix, visSwitch, refBox, live });

  const head = el('div', { class: 'card pk-head' }, topBar, dupHost,
    creating ? el('div', { class: 'card-head' }, el('h2', { id: 'prodTitle' }, 'Nowy produkt'), el('div', { class: 'sub' }, 'Uzupełnij dane i zapisz. Produkt powstanie jako ukryty; zdjęcia, warianty i stany dodasz w jego karcie.')) : hero,
    facts, creating ? null : refBox);

  const newTop = creating ? el('div', { class: 'pk-new', id: 'prodNewTop' },
    el('ol', { class: 'pk-steps', 'aria-label': 'Kroki dodawania produktu' }, el('li', { class: 'on', 'aria-current': 'step' }, 'Dane produktu'), el('li', { title: 'Po utworzeniu: kalkulator policzy ceny z kosztu zakupu i zapisze je w produkcie' }, 'Ceny (kalkulator)'), el('li', { title: 'Po utworzeniu: zdjęcia, warianty, atrybuty, stany w magazynach, włączenie widoczności' }, 'Zdjęcia, warianty, stany')),
    el('p', { class: 'pk-hint' }, 'Pola z gwiazdką (*) są wymagane: bez nich sprzedaż albo wysyłka nie działają poprawnie. Są w sekcjach Podstawowe, Ceny i sprzedaż oraz Magazyn i wysyłka.'),
    el('div', { class: 'pk-chks' },
      el('label', { class: 'pk-chk', title: 'Zaznacz dla produktu, którego się nie wysyła (licencja, usługa, plik). Waga, wymiary i magazyn przestają być wymagane.' }, optVirtual, el('span', { class: 'tip' }, 'Produkt bez wysyłki (licencja, usługa)')),
      el('label', { class: 'pk-chk', title: 'Zaznacz, jeśli cenę policzysz kalkulatorem w następnym kroku. Cena przestaje być wymagana, a produkt zostaje ukryty do czasu jej ustalenia.' }, optLater, el('span', { class: 'tip' }, 'Cenę ustalę kalkulatorem w następnym kroku')))) : null;
  main.append(backBar, tabList, msgBox, tabPanels,
    creating ? el('div', { class: 'ord-actions' }, el('a', { href: o.listHash, class: 'btn-link' }, 'Anuluj'), el('button', { type: 'button', class: 'primary', write: 'produkty', id: 'prodCreate', 'data-save-key': '1', title: 'Tworzy produkt w Selly (ukryty w sklepie, dopóki go nie włączysz) i otwiera krok 2: kalkulator cen', onclick: () => save() }, 'Utwórz produkt i przejdź do cen ›')) : '');
  const body = el('div', { class: 'card pk-card' }, newTop, creating ? refBox : null, el('div', { class: 'pk-layout' }, nav, main));
  root.append(head, body, bar.node);
  const asked = TAB_ALIAS[o.tab] || o.tab;   // zakładka z adresu (#/produkty/<id>?tab=ceny) — stare nazwy zakładek i nazwy sekcji
  const wantTab = asked && tabs.some(t => t[0] === asked) ? asked : '';
  const startTab = wantTab || (lastTab.id === id && tabs.some(t => t[0] === lastTab.tab) ? lastTab.tab : 'podstawowe');
  if (creating || wantTab || (lastOpen.id === id && lastOpen.open)) root.classList.add('pk-open');   // telefon: od razu sekcja (adres wskazał zakładkę / powrót po zapisie)
  box.replaceChildren(root);
  upSerp(); updNet(); panels.seo.dispatchEvent(new Event('input'));
  activate(startTab);
  for (const [k, v] of o.late || []) {   // dopisane, gdy poprzedni zapis jeszcze trwał
    const e = reg.get(k);
    if (!e || !e.input) continue;
    if (e.input.type === 'checkbox') e.input.checked = v; else e.input.value = v;
    e.input.dispatchEvent(new Event('input', { bubbles: true })); e.input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  refresh();
  tabPanels.addEventListener('input', schedRef); tabPanels.addEventListener('change', schedRef);
  if (visSwitch) visSwitch.addEventListener('change', schedRef);
  // Dodatki (odpowiednik i „Co nie gra”, stan automatu cen) startują dopiero po narysowaniu karty — nie konkurują z pierwszą treścią
  const afterPaint = fn => { const run = () => { if (live()) fn(); }; if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(run, 0)); else setTimeout(run, 30); };
  if (creating) import('../lib/productCheck.js?v=56c844f7').then(m => { RS.PC = m.PC; }, () => {}); else afterPaint(() => { lookupRef(); loadAuto(); });
  if (!creating && !dirtyKeys().length) bar.node.hidden = true;
}
