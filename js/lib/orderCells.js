// Wspólne komórki wierszy zamówień — lista Zamówienia (modules/zamowienia.js) i Wysyłka SpeedMail → Zamówienia (modules/speedmailZam.js)
// wyglądają tak samo: produkty (zdjęcia w 3 rozmiarach, symbol, cena, wartość, rabat), komentarze w kolorach rodzaju,
// wyróżnione formy dostawy i płatności. Treść z Selly tylko przez el() / textContent. Czysta logika i komórki w jednym pliku (mniej plików do wczytania list).
import { el, money, cnt, thumb, store } from '../core/ui.js?v=5199cdb5';


// ─── Czysta logika (bez DOM; testy: tests/unit/orderView.test.js) ───
const num = v => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const r2 = v => Math.round(v * 100) / 100;

/**
 * Pozycje z wiersza listy: itemsJson (n nazwa, q ilość, ph zdjęcie, s symbol, pr cena jedn. brutto, b cena przed rabatem, v wartość)
 * albo — starszy backend — tekst „nazwa × ilość • …”.
 */
export function parseItems(r) {
  try {
    const a = JSON.parse((r && r.itemsJson) || '');
    if (Array.isArray(a) && a.length) return a.map(x => ({ n: x.n, q: num(x.q), ph: x.ph, s: x.s || '', pr: num(x.pr), b: num(x.b), v: num(x.v) }));
  } catch (e) { /* brak danych strukturalnych */ }
  return String((r && r.productsText) || '').split(' • ').filter(Boolean).map(t => { const m = t.match(/^(.*) × (\d+)$/); return m ? { n: m[1], q: Number(m[2]) } : { n: t, q: null }; });
}
/** Cena jednostkowa brutto: z pozycji albo wartość / ilość. */
export function unitPrice(x) {
  if (x.pr != null) return x.pr;
  return x.v != null && x.q ? r2(x.v / x.q) : null;
}
/** Wartość pozycji brutto: z pozycji albo cena × ilość. */
export function lineValue(x) {
  if (x.v != null) return x.v;
  const p = unitPrice(x);
  return p != null && x.q != null ? r2(p * x.q) : null;
}
/** Rabat w % (0–100, jedno miejsce po przecinku) z ceny przed rabatem; null = brak rabatu / brak danych. */
export function discountPct(x) {
  const p = unitPrice(x);
  if (x.b == null || !(x.b > 0) || p == null || p >= x.b) return null;
  return Math.round((1 - p / x.b) * 1000) / 10;
}

// Poziomy cen klienta jak w Selly (klient detaliczny / hurtowy poziom 1–3). Nazwy można zmienić w ustawieniach listy (sklep).
export const PRICE_LEVELS = ['Klient detaliczny', 'Klient hurtowy – poziom 1', 'Klient hurtowy – poziom 2', 'Klient hurtowy – poziom 3'];
/** Nazwy poziomów: własne sklepu (niepuste) → nazwy z Selly (ekran producenci.marze, `selly`) → domyślne. */
export function levelNames(custom, selly) {
  const c = Array.isArray(custom) ? custom : [], s = Array.isArray(selly) ? selly : [];
  const pick = (a, i) => (typeof a[i] === 'string' && a[i].trim() ? a[i].trim().slice(0, 60) : '');
  return PRICE_LEVELS.map((d, i) => pick(c, i) || pick(s, i) || d);
}
/** Nazwa poziomu cen klienta (0–3) albo '' (brak klienta / nieznany poziom). */
export function priceLevelName(level, custom, selly) {
  if (level === '' || level == null) return '';
  const n = Number(level);
  return Number.isInteger(n) && n >= 0 && n < PRICE_LEVELS.length ? levelNames(custom, selly)[n] : '';
}

// Opcje widoku listy (Kolumny ▾ → „Widok”): rozmiar zdjęć i dodatki w kolumnie „Zamówione produkty”. Zapis w localStorage modułu.
export const PHOTO_SIZES = { off: 0, s: 48, m: 72, l: 112 };   // px; te same wartości w css/zamowienie-nowe.css (.ord-items.ph-s|m|l)
export const VIEW_DEFAULTS = { photo: 's', symbol: false, price: false, value: false, disc: false };
/** Opcje z pamięci przeglądarki → poprawny obiekt (nieznane / błędne wartości = domyślne). `thumbsOff` — stare ustawienie „bez zdjęć”. */
export function normView(v, thumbsOff) {
  const o = v && typeof v === 'object' ? v : {};
  const out = { ...VIEW_DEFAULTS, photo: thumbsOff ? 'off' : VIEW_DEFAULTS.photo };
  if (Object.hasOwn(PHOTO_SIZES, o.photo)) out.photo = o.photo;
  for (const k of ['symbol', 'price', 'value', 'disc']) if (typeof o[k] === 'boolean') out[k] = o[k];
  return out;
}

// ─── Kolory komentarzy ───
// Kolory komentarzy zamówienia (lista Zamówienia, Wysyłka SpeedMail, karta zamówienia): każdy rodzaj ma własny kolor,
// żeby się nie zlewały. Domyślne kolory = tokeny CSS (--cm-client / --cm-internal / --cm-groups, czytelne w jasnym i ciemnym motywie).
// Ustawienie sklepu (administrator, D1 — orders:prefsSave, w orders:meta jako `prefs.colors`) i własne tej przeglądarki (localStorage)
// nadpisują je zmiennymi --cm-*-u na <html>. Tekst zawsze w kolorze tekstu motywu — kolor = pasek po lewej i lekkie tło.
// Bez zależności (testowalne w Node): applyCommentColors dostaje element z `style.setProperty`.

export const COMMENT_TYPES = [
  { key: 'client', label: 'Komentarz klienta', short: 'Klient', icon: '💬', tip: 'Komentarz wpisany przez klienta przy składaniu zamówienia' },
  { key: 'internal', label: 'Notatka wewnętrzna', short: 'Wewn.', icon: '📝', tip: 'Uwagi do zamówienia dla obsługi sklepu — klient ich nie widzi' },
  { key: 'groups', label: 'Notatki dla grup administratorów', short: 'Grupy', icon: '👥', tip: 'Notatki widoczne dla wybranych grup administratorów Selly' },
];
export const COMMENT_KEYS = COMMENT_TYPES.map(t => t.key);
/** Wartości startowe próbnika (odpowiadają tokenom jasnego motywu). */
export const DEFAULT_COLORS = { client: '#2f6f9f', internal: '#b06a00', groups: '#7b4fa3' };
export const USER_COLORS_KEY = 'osa-cm-colors';
const HEX = /^#[0-9a-f]{6}$/i;

/** Tylko znane rodzaje i kolory #rrggbb (małe litery); reszta pominięta. */
export function normColors(obj) {
  const out = {};
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) for (const k of COMMENT_KEYS) if (typeof obj[k] === 'string' && HEX.test(obj[k].trim())) out[k] = obj[k].trim().toLowerCase();
  return out;
}
/** Kolory obowiązujące: domyślne motywu ← sklepu ← własne użytkownika (puste = motyw). */
export function effectiveColors(shop, user) {
  return { ...normColors(shop), ...normColors(user) };
}
/** Ustawia (albo usuwa) zmienne --cm-<rodzaj>-u na elemencie (zwykle document.documentElement) — CSSOM, zgodne z CSP. */
export function applyCommentColors(colors, root) {
  const r = root || (typeof document !== 'undefined' ? document.documentElement : null);
  if (!r || !r.style) return;
  const c = normColors(colors);
  for (const k of COMMENT_KEYS) { if (c[k]) r.style.setProperty('--cm-' + k + '-u', c[k]); else r.style.removeProperty('--cm-' + k + '-u'); }
}
/** Komentarze zamówienia z wiersza listy / zamówienia Selly → [{ key, text }] w stałej kolejności, bez pustych. */
function groupLabel(r) {
  const ids = String((r && (r.groupNoteIds || r.id_group_notes)) || '').split(/[,;\s]+/).filter(Boolean);
  if (!ids.length) return null;
  const names = Array.isArray(r.groupNoteNames) ? r.groupNoteNames : [];
  const named = ids.map((id, i) => names[i] || '').filter(Boolean);
  return { text: named.length ? named.join(', ') : 'grupy: ' + ids.join(', '), tip: 'Notatka widoczna dla grup administratorów: ' + (named.length ? named.join(', ') + ' (numery ' + ids.join(', ') + ')' : 'numery grup w Selly ' + ids.join(', ')) };
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’',
  laquo: '«', raquo: '»', bull: '•', middot: '·', deg: '°', euro: '€', copy: '©', reg: '®', times: '×', shy: '',
  aogon: 'ą', Aogon: 'Ą', cacute: 'ć', Cacute: 'Ć', eogon: 'ę', Eogon: 'Ę', lstrok: 'ł', Lstrok: 'Ł', nacute: 'ń', Nacute: 'Ń',
  oacute: 'ó', Oacute: 'Ó', sacute: 'ś', Sacute: 'Ś', zacute: 'ź', Zacute: 'Ź', zdot: 'ż', Zdot: 'Ż' };
const cp = n => (n > 0 && n <= 0x10FFFF && !(n >= 0xD800 && n <= 0xDFFF) ? String.fromCodePoint(n) : '');
/**
 * Komentarz z Selly bywa HTML-em (edytor w panelu Selly: <p>, <br>, &oacute;…) → zwykły tekst: znaczniki usunięte (treść <script>/<style> razem z nimi),
 * akapity i <br> = nowa linia, encje zdekodowane. Wynik trafia do textContent / title — nigdy do innerHTML (bezpieczne z założenia).
 */
export function htmlToText(s) {
  let t = String(s == null ? '' : s);
  if (!/[<&]/.test(t)) return t.trim();
  t = t.replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|pre)\s*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, h) => cp(parseInt(h, 16)))
    .replace(/&#(\d{1,7});/g, (_, d) => cp(Number(d)))
    .replace(/&([a-z]{2,8});/gi, (m, n) => (Object.prototype.hasOwnProperty.call(ENT, n) ? ENT[n] : Object.prototype.hasOwnProperty.call(ENT, n.toLowerCase()) ? ENT[n.toLowerCase()] : m));
  return t.replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
export function commentsOf(r) {
  const pick = (...ks) => { for (const k of ks) { const v = r && r[k]; if (typeof v === 'string' && v.trim()) { const t = htmlToText(v); if (t) return t; } } return ''; };
  return [
    { key: 'client', text: pick('comment', 'client_comment') },
    { key: 'internal', text: pick('attention', 'order_attention') },
    { key: 'groups', text: pick('groupNotes', 'group_notes'), groups: groupLabel(r) },
  ].filter(x => x.text);
}
export const typeOf = key => COMMENT_TYPES.find(t => t.key === key) || null;

// ─── Komórki (DOM) ───
/** Jeden komentarz: pasek i tło w kolorze rodzaju (lib/orderCells.js), ikona + krótka etykieta, tekst przycięty do 3 linii (całość w tooltipie). */
export function commentNote(key, text, opts, groups) {
  const t = typeOf(key);
  if (!t || !text) return null;
  return el('div', { class: 'cm cm-' + key + (opts && opts.full ? ' full' : ''), 'data-cm': key, title: t.label + ': ' + text },
    el('span', { class: 'cm-h' }, t.icon + ' ' + t.short + ':'), el('span', { class: 'cm-t' }, text),
    groups ? el('span', { class: 'tag tip', title: groups.tip }, groups.text) : null);
}
/** Komentarze jeden pod drugim (`keys` — tylko te rodzaje); `extra` = dodatkowe węzły (np. numer przesyłki). */
export function commentsCell(r, keys, extra) {
  const list = commentsOf(r).filter(c => !keys || keys.includes(c.key));
  return el('div', { class: 'ord-info-cell' }, list.map(c => commentNote(c.key, c.text, null, c.groups)), ...(extra || []));
}
/** Kolumny „po jednej na rodzaj” (wybierane w Kolumny ▾): definicje komórek dla listView. */
export const commentColumns = (opts) => COMMENT_TYPES.map(t => ({
  key: 'cm_' + t.key, label: t.label, def: false, tipHeader: true, tip: t.tip + (opts && opts.tipSuffix ? opts.tipSuffix(t.key) : ''),
  unavailable: opts && opts.unavailable ? opts.unavailable(t.key) : '',
  cell: r => commentsCell(r, [t.key]),
}));

/** Forma dostawy — plakietka z ikoną ciężarówki (ten sam wygląd na wszystkich listach). */
export function deliveryTag(name, price) {
  if (!name) return null;
  const p = Number(price) ? ' · ' + money(price) + ' zł' : '';
  return el('span', { class: 'ord-tag dlv', title: 'Forma dostawy: ' + name + (p ? ' (koszt ' + money(price) + ' zł)' : '') },
    el('span', { class: 'ord-tag-i', 'aria-hidden': 'true' }, '🚚'), name + p);
}
/** Forma płatności — plakietka z ikoną karty (inny kolor niż dostawa). */
export function paymentTag(name) {
  if (!name) return null;
  return el('span', { class: 'ord-tag pay', title: 'Forma płatności: ' + name },
    el('span', { class: 'ord-tag-i', 'aria-hidden': 'true' }, '💳'), name);
}

/**
 * Zamówione produkty: po trzech pozycjach reszta zwinięta („+ N więcej” rozwija WSZYSTKIE pozycje, „Zwiń” wraca do trzech).
 * o: { view (lib/orderCells.js normView), photo(x) → adres zdjęcia, onMore(r) — gdy wiersz nie ma reszty pozycji (np. otwórz kartę), title?,
 *      open?(r) → czy rozwinięte na starcie (np. „Rozwiń wszystkie” listy), onToggle?(r, open) — zapamiętanie wyboru przez moduł,
 *      zoom? — miniatury ze zdjęciem można powiększyć (photoZoom niżej: najechanie / dotknięcie) }
 */
export function itemsCell(r, o) {
  const v = o.view, items = r.items || parseItems(r), total = Number(r.itemCount) || items.length;
  const px = PHOTO_SIZES[v.photo] || 0;
  const pic = x => {
    const t = thumb(o.photo ? o.photo(x) : '', x.n, px); t.classList.add('thumb-s');   // rozmiar: .ord-items.ph-s|m|l
    if (o.zoom && t.tagName === 'IMG') {
      // title pusty: podpowiedź całej listy (tekst produktów) nie zasłania powiększenia
      t.classList.add('ph-zoom'); t.tabIndex = 0; t.title = ''; t.setAttribute('role', 'button'); t.setAttribute('aria-label', 'Powiększ zdjęcie: ' + (x.n || 'produkt')); t.dataset.zoomName = x.n || '';
    }
    return t;
  };
  const extras = x => {
    const out = [];
    if (v.symbol && x.s) out.push(el('span', { class: 'it-sym', title: 'Symbol produktu' }, x.s));
    const p = unitPrice(x), val = lineValue(x), d = discountPct(x);
    if (v.price && p != null) out.push(el('span', { class: 'it-pr', title: 'Cena sprzedaży za sztukę (brutto, po rabacie)' }, money(p) + ' zł/szt.'));
    if (v.value && val != null) out.push(el('span', { class: 'it-val', title: 'Wartość pozycji w koszyku (brutto): cena × ilość' }, '= ' + money(val) + ' zł'));
    if (v.disc && d != null) out.push(el('span', { class: 'it-disc', title: 'Rabat na pozycję: ' + money(x.b) + ' zł → ' + money(p) + ' zł za sztukę' }, '−' + String(d).replace('.', ',') + '%'));
    return out.length ? el('span', { class: 'it-x' }, out) : null;
  };
  const li = x => el('li', null, px ? pic(x) : null,
    el('span', { class: 'it-main' }, el('span', { class: 'nm' }, x.n), ' ', x.q != null ? el('span', { class: 'q' }, '× ' + x.q) : null, extras(x)));
  const hidden = Math.max(0, total - 3), inRow = items.length > 3;   // inRow: wiersz niesie pozycje ponad trzy (da się rozwinąć na miejscu)
  const missing = Math.max(0, total - items.length);                  // pozycje, których wiersz nie ma (starszy backend / bezpiecznik rozmiaru)
  let open = hidden > 0 && inRow && !!(o.open && o.open(r));
  const ul = el('ul', { class: 'ord-items ph-' + v.photo, title: o.title || r.productsText || null });
  const btn = (cls, text, title, fn) => el('li', { class: 'it-ctl' }, el('button', { type: 'button', class: cls, title, 'aria-expanded': inRow ? String(open) : null, onclick: ev => { ev.stopPropagation(); fn(); } }, text));
  const toggle = on => { open = on; paint(); if (o.onToggle) o.onToggle(r, on); };
  function paint() {
    const kids = (open ? items : items.slice(0, 3)).map(li);
    if (hidden > 0 && !open) {
      kids.push(btn('more', '+ ' + cnt(hidden, 'pozycja', 'pozycje', 'pozycji') + ' więcej', inRow ? 'Pokaż wszystkie pozycje tego zamówienia' : 'Pozostałe pozycje zobaczysz w szczegółach zamówienia',
        () => { if (inRow) toggle(true); else if (o.onMore) o.onMore(r); }));
    } else if (open) {
      if (missing > 0) kids.push(btn('more', '+ ' + cnt(missing, 'pozycja', 'pozycje', 'pozycji') + ' w szczegółach', 'To zamówienie ma bardzo dużo pozycji — pozostałe zobaczysz w szczegółach zamówienia', () => { if (o.onMore) o.onMore(r); }));
      kids.push(btn('more less', 'Zwiń', 'Pokaż tylko trzy pierwsze pozycje', () => toggle(false)));
    }
    ul.replaceChildren(...kids);
    ul.classList.toggle('is-open', open);
  }
  paint();
  return ul;
}

/** Kontrolki „Widok” do menu Kolumny ▾ (rozmiar zdjęć + dodatki przy produktach). o: { id, view(), set(patch) } → węzeł. */
export function viewControls(o) {
  const v = o.view();
  const size = el('select', { id: o.id + 'Photo', 'aria-label': 'Zdjęcia produktów', title: 'Rozmiar miniatur zdjęć przy produktach w kolumnie „Zamówione produkty”',
    onchange: () => o.set({ photo: size.value }) },
  [['off', 'bez zdjęć'], ['s', 'małe'], ['m', 'średnie'], ['l', 'duże']].map(([k, t]) => el('option', { value: k, selected: v.photo === k }, t)));
  const chk = (k, label, tip) => {
    const cb = el('input', { type: 'checkbox', id: o.id + 'V_' + k, checked: !!v[k], onchange: () => o.set({ [k]: cb.checked }) });
    return el('label', { class: 'menu-check', title: tip }, cb, el('span', null, label));
  };
  return el('div', { class: 'menu-sec', id: o.id + 'View' },
    el('div', { class: 'menu-h', title: 'Co pokazywać przy każdym produkcie w kolumnie „Zamówione produkty”' }, 'Widok produktów'),
    el('label', { class: 'menu-row', title: 'Rozmiar miniatur zdjęć przy produktach' }, el('span', null, 'Zdjęcia'), size),
    chk('symbol', 'Symbol produktu', 'Pokazuje symbol (kod) produktu przy nazwie'),
    chk('price', 'Cena za sztukę', 'Cena, po jakiej produkt został sprzedany (brutto, po rabacie)'),
    chk('value', 'Wartość pozycji', 'Wartość pozycji w koszyku (brutto): cena × ilość'),
    chk('disc', 'Rabat %', 'Procent rabatu na pozycję — gdy cena sprzedaży jest niższa od ceny przed rabatem'));
}

// Kolory komentarzy: ustawienia sklepu (orders:meta / sm:init → prefs) + własne tej przeglądarki → zmienne CSS na <html>
let shopPrefs = {};
export const shopPrefsNow = () => shopPrefs;
/** Po wczytaniu orders:meta albo sm:init (prefs) i po zmianie ustawień (bez argumentu = tylko ponowne nałożenie). */
export function applyPrefs(prefs) {
  if (prefs) shopPrefs = prefs;
  applyCommentColors(effectiveColors(shopPrefs.colors, store(USER_COLORS_KEY)));
}

// ─── Powiększenie miniatury produktu ───
// Powiększenie miniatury produktu (jak w Selly): najechanie myszą pokazuje większe zdjęcie obok miniatury, dotknięcie / klik / Enter
// przypina je (kolejne dotknięcie gdziekolwiek, Esc albo przewinięcie zamyka). Jedno okienko na całą stronę.
// Bez nowych żądań przy wejściu na ekran: duże zdjęcie to ten sam adres co miniatura (już w pamięci przeglądarki) i jest wstawiane
// dopiero w chwili pokazania. Bez innerHTML; adres tylko https / http (sprawdza go już thumb()).

const SEL = 'img.ph-zoom';
let pop = null, img = null, cap = null, note = null, anchor = null, pinned = false, timer = 0;
// odporność na przerysowanie listy (np. odświeżenie na żywo): ostatnia pozycja myszy, położenie miniatury przy pokazaniu,
// obserwator DOM aktywny tylko wtedy, gdy okienko jest widoczne
let px = -1, py = -1, shownAt = null, mo = null, tracking = false, orphan = 0, pending = null;
const track = ev => { if (ev.pointerType === 'mouse') { px = ev.clientX; py = ev.clientY; } };
const under = () => { if (px < 0) return null; const e = document.elementFromPoint(px, py); return e && e.closest ? e.closest(SEL) : null; };

// Miniatura, do której było przypięte okienko, zniknęła z DOM (lista przerysowana): przenieś okienko na jej nowy odpowiednik —
// najechanie: miniatura pod kursorem; przypięte: ta sama fotografia i nazwa najbliżej dawnego miejsca. Odświeżenie bywa dwuetapowe (najpierw
// pusta / ładująca się lista, potem wiersze), więc brak odpowiednika daje chwilę (1,5 s) na kolejne przerysowanie, dopiero potem zamyka.
function relink() {
  if (!anchor || anchor.isConnected) return;
  const src = anchor.getAttribute('src'), name = anchor.dataset.zoomName || '';
  let t = null;
  if (!pinned) t = under();
  else if (shownAt) {
    let best = Infinity;
    for (const c of document.querySelectorAll(SEL)) {
      if (c.getAttribute('src') !== src || (c.dataset.zoomName || '') !== name) continue;
      const r = c.getBoundingClientRect(), d = Math.abs(r.top - shownAt.top) + Math.abs(r.left - shownAt.left);
      if (d < best) { best = d; t = c; }
    }
  }
  if (t) show(t, pinned);
  else if (!orphan) orphan = setTimeout(hide, 1500);
}

function ensure() {
  if (pop) return;
  img = el('img', { alt: '', class: 'ph-pop-img', decoding: 'async' });
  note = el('div', { class: 'ph-pop-note muted small' }, 'Wczytuję zdjęcie…');
  cap = el('div', { class: 'ph-pop-cap' });
  pop = el('div', { class: 'ph-pop', id: 'phZoom', role: 'tooltip', hidden: true }, el('div', { class: 'ph-pop-box' }, img, note), cap);
  img.addEventListener('load', () => { note.hidden = true; img.hidden = false; place(); });
  img.addEventListener('error', () => { img.hidden = true; note.hidden = false; note.textContent = 'Nie udało się wczytać zdjęcia.'; });
  document.body.append(pop);
  // zamknięcie: Esc, przewinięcie / zmiana rozmiaru, klik poza miniaturą (przypięte)
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !pop.hidden) { ev.stopPropagation(); hide(); } }, true);
  // przewinięcie zamyka tylko wtedy, gdy miniatura naprawdę się przesunęła (zdarzenie „scroll” innego pojemnika albo spóźnione po przewinięciu do
  // miniatury przed najechaniem nie zamyka właśnie otwartego zdjęcia)
  window.addEventListener('scroll', () => { if (!pop.hidden && !orphan && moved()) hide(true); }, { capture: true, passive: true });
  window.addEventListener('resize', () => hide());
  document.addEventListener('pointerdown', ev => { if (!pop.hidden && pinned && !(ev.target.closest && (ev.target.closest(SEL) || ev.target.closest('#phZoom')))) hide(); }, true);
  // dotyk: przypięte okienko łapie dotknięcie i się zamyka (bez „przebicia” kliknięcia do wiersza pod spodem)
  pop.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); hide(); });
}

function moved() {
  if (!anchor || !anchor.isConnected || !shownAt) return true;
  const r = anchor.getBoundingClientRect();
  return Math.abs(r.top - shownAt.top) > 2 || Math.abs(r.left - shownAt.left) > 2;
}

function place() {
  if (!anchor) { hide(); return; }
  if (!anchor.isConnected) { relink(); return; }
  const r = anchor.getBoundingClientRect();
  shownAt = { top: r.top, left: r.left };
  const vw = document.documentElement.clientWidth, vh = window.innerHeight, gap = 10;
  const w = pop.offsetWidth, h = pop.offsetHeight;
  // obok miniatury (prawa strona, a gdy brak miejsca — lewa); na wąskim ekranie pod / nad miniaturą, wyśrodkowane
  let left = r.right + gap, top = r.top + r.height / 2 - h / 2;
  if (left + w > vw - 8) left = r.left - gap - w;
  if (left < 8) { left = Math.max(8, Math.min(vw - w - 8, r.left + r.width / 2 - w / 2)); top = r.bottom + gap; if (top + h > vh - 8) top = r.top - gap - h; }
  top = Math.max(8, Math.min(vh - h - 8, top));
  pop.style.left = Math.round(left) + 'px'; pop.style.top = Math.round(top) + 'px';
}

function show(t, pin) {
  ensure();
  clearTimeout(timer); pending = null; clearTimeout(orphan); orphan = 0;
  if (anchor && anchor !== t) anchor.removeAttribute('aria-describedby');
  anchor = t; pinned = !!pin;
  cap.textContent = t.dataset.zoomName || '';
  cap.hidden = !cap.textContent;
  const src = t.currentSrc || t.src;
  if (img.getAttribute('src') !== src) { img.hidden = true; note.hidden = false; note.textContent = 'Wczytuję zdjęcie…'; img.setAttribute('src', src); }
  pop.hidden = false; pop.classList.toggle('pinned', pinned);
  t.setAttribute('aria-describedby', 'phZoom');
  place();
  if (!mo && typeof MutationObserver === 'function') { mo = new MutationObserver(relink); mo.observe(document.body, { childList: true, subtree: true }); }
}

function hide(keepTimer) {
  if (!keepTimer) { clearTimeout(timer); pending = null; }
  clearTimeout(orphan); orphan = 0;
  if (!pop || pop.hidden) return;
  pop.hidden = true; pinned = false;
  if (mo) { mo.disconnect(); mo = null; }
  if (anchor) anchor.removeAttribute('aria-describedby');
  anchor = null; shownAt = null;
}

/** Włącza powiększanie miniatur `.ph-zoom` wewnątrz `root` (delegacja zdarzeń — działa także po przerysowaniu listy). Zwraca funkcję zamykającą okienko. */
export function photoZoom(root) {
  const hit = ev => (ev.target && ev.target.closest ? ev.target.closest(SEL) : null);
  // pozycja myszy na całej stronie (jeden słuchacz; samo przypisanie liczb) — kursor poza listą też się liczy
  if (!tracking) { tracking = true; document.addEventListener('pointermove', track, { capture: true, passive: true }); document.addEventListener('pointerover', track, { capture: true, passive: true }); }
  root.addEventListener('pointerover', ev => {
    if (ev.pointerType === 'mouse' && pinned && hit(ev) && !(anchor && anchor.isConnected)) hide();   // przypięcie do miniatury, której już nie ma, nie blokuje najechania
  });
  // najechanie = ruch myszy po miniaturze (pointermove), nie samo „pointerover”: Chrome zgłasza „over” także wtedy, gdy lista przesunie się
  // pod nieruchomym kursorem (rozwinięcie / zwinięcie wiersza, odświeżenie) — wtedy zdjęcie nie wyskakuje samo
  root.addEventListener('pointermove', ev => {
    const t = hit(ev);
    if (!t || ev.pointerType !== 'mouse' || pinned || pending === t || (anchor === t && pop && !pop.hidden)) return;
    // krótka zwłoka: przejazd kursorem po liście nie miga zdjęciami; potem miniatura, która JEST pod kursorem (lista mogła się w tym czasie
    // przerysować albo przewinąć — wtedy nowy odpowiednik albo nic)
    clearTimeout(timer); pending = t;
    timer = setTimeout(() => { pending = null; const c = under(); if (c && !pinned) show(c, false); }, 120);
  }, { passive: true });
  root.addEventListener('pointerout', ev => {
    const t = hit(ev);
    if (!t || ev.pointerType !== 'mouse' || pinned) return;
    clearTimeout(timer); pending = null; if (!anchor || anchor === t) hide();
  });
  // klik / dotknięcie miniatury: przypnij albo zamknij — i nie otwieraj zamówienia (klik wiersza)
  root.addEventListener('click', ev => {
    const t = hit(ev);
    if (!t) return;
    ev.preventDefault(); ev.stopPropagation();
    if (pop && !pop.hidden && pinned && anchor === t) hide(); else show(t, true);
  }, true);
  root.addEventListener('keydown', ev => {
    const t = hit(ev);
    if (!t || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    ev.preventDefault(); ev.stopPropagation();
    if (pop && !pop.hidden && anchor === t) hide(); else show(t, true);
  }, true);
  // opuszczenie fokusem zamyka; Chrome zgłasza „focusout” także przy usuwaniu miniatury z DOM (przerysowanie listy) — jeszcze przed usunięciem,
  // więc decyzja chwilę później: miniatura nadal na stronie = prawdziwe opuszczenie, zniknęła = relink() przenosi okienko
  root.addEventListener('focusout', ev => { const t = hit(ev); if (t && anchor === t) setTimeout(() => { if (anchor === t && t.isConnected && document.activeElement !== t) hide(); }, 0); });
  return hide;
}
