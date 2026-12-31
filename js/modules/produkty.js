// Moduł „Produkty”: lista z filtrami (#/produkty?q=..&seg=..&page=..), szczegóły (#/produkty/<id>), „Co nie gra” i tryb magazynowy (osobne moduły).
// Dane i zapisy: backend Cloudflare (akcje products:list, products:get, products:update, products:setStock).
import { el, flash, menuButton, downloadXlsx, downloadCsv, tableMatrix, money, cnt, isUnavailable, sellyLink, syncedLabel, fetchAllRows, field, filterSection, saveBar, inlineInput, thumb, placePop, loadingBox, store } from '../core/ui.js?v=56c844f7';
import { dirtyTracker } from '../core/dirty.js?v=56c844f7';
import { listView } from '../core/listView.js?v=56c844f7';
import { api, ctx } from '../core/client.js?v=56c844f7';
import { cachedRead } from '../core/cache.js?v=56c844f7';
import { go, addLeaveGuard } from '../core/router.js?v=56c844f7';
import { renderProductCard, closeProductCard, productCardDirty } from './produktKarta.js?v=56c844f7';
import { warehousesScreen } from './produktMagazyny.js?v=56c844f7';
import { WIDOKI_PRESETS, SELLY_FACETS, sellyFilters, sellyParams, liveFilterNotice } from './produktyFiltry.js?v=56c844f7';
import { registerListKeys } from '../core/shortcuts.js?v=56c844f7';
import { listHashOf } from '../core/recents.js?v=56c844f7';

// Wskaźnik kompletności produktu (0–100%; dawniej produktKompletnosc.js): pasek + liczba. Wynik liczy Worker wg shared/productCheck.js (score) — tu tylko wygląd.
/** Poziom do koloru: 100 = ok, od 80 = uwaga, poniżej = słabo. */
const scoreLevel = n => (n >= 100 ? 'ok' : n >= 80 ? 'warn' : 'bad');

/** score: liczba 0–100, null / undefined = nieznana (np. lista uwag ucięta albo wynik jeszcze niepoliczony). */
function scoreMeter(score) {
  if (score == null || !isFinite(Number(score))) return el('span', { class: 'muted', title: 'Kompletność nieznana — wynik „Co nie gra” nie obejmuje tego produktu (lista uwag została ucięta).' }, '—');
  const n = Math.max(0, Math.min(100, Math.round(Number(score))));
  return el('span', { class: 'kmp kmp-' + scoreLevel(n), 'data-score': String(n), title: 'Kompletność ' + n + '%' + (n < 100 ? ' — czegoś brakuje albo coś nie gra; szczegóły w widoku „Co nie gra” i na karcie produktu.' : ' — niczego nie brakuje.') },
    el('span', { class: 'kmp-bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + n + '%' })), el('b', null, n + '%'));
}

const SELLY_FALLBACK = 'https://takimarket.pl/adm/';
const SEGS = ['', 'zero', 'low', 'hidden', 'incomplete'];
const INCOMPLETE_TIP = 'Brakuje którejś z podstawowych rzeczy: zdjęcia głównego, opisu, kategorii, ceny (większej od 0) lub kodu EAN. Dokładniejszy wybór braków: filtr „Czego brakuje” w panelu filtrów.';
const MISSING_OPTS = [['weight', 'wagi'], ['dims', 'wymiarów'], ['loc', 'lokalizacji'], ['vat', 'stawki VAT'], ['purchase', 'ceny zakupu'], ['photo', 'zdjęcia'], ['desc', 'opisu'], ['short', 'opisu skróconego'], ['addname', 'dopisku do nazwy'], ['promo', 'tekstu promocyjnego'],
  ['delivery', 'terminu wysyłki'], ['seotitle', 'tytułu SEO'], ['seodesc', 'opisu SEO'], ['seokeys', 'słów kluczowych'], ['ean', 'kodu EAN'], ['code', 'kodu producenta'],
  ['symbol', 'symbolu'], ['price', 'ceny'], ['category', 'kategorii'], ['producer', 'producenta']].map(([v, t]) => [v, 'brak ' + t]);
const SIZES = [25, 50, 100, 200];
// Eksport czyta z bazy panelu (nie z Selly — nie zużywa limitu API); górna granica tylko jako bezpiecznik
const EXPORT_MAX = 50000;
const LOW_DEFAULT = 5;
const MSG_UNAVAILABLE = 'Moduł Produkty wymaga backendu Cloudflare — chwilowo niedostępny, użyj panelu Selly.';

const S = { root: null, listBox: null, detailBox: null, lv: null, ui: {}, edits: new Map(), touched: new Set(), ctx: new Map(), facets: null, facetsP: null, listHash: listHashOf('produkty') || '#/produkty', routeSeq: 0, route: null, nav: null, sub: null, subId: '' };

// Widok „lista + podgląd” (opt-in, szeroki ekran / tablet poziomo): przycisk w pasku listy; core/splitView.js wczytywany dopiero po włączeniu
// (domyślna lista i telefon go nie pobierają). Podgląd = ta sama karta co #/produkty/<id> (produktKarta.js z { preview }), wybór w adresie ?sel=<id>.
const SPLIT = { key: 'osa-split-produkty', mq: '(min-width: 1100px), (min-width: 1000px) and (orientation: landscape) and (pointer: coarse)', ctl: null, p: null, btn: null };
function splitLoad() {
  return SPLIT.p || (SPLIT.p = import('../core/splitView.js?v=56c844f7').then(m => (SPLIT.ctl = m.splitView({
    key: SPLIT.key, route: '/produkty', table: 'prodTable', root: S.root, listBox: S.listBox, detailBox: S.detailBox, btn: SPLIT.btn, noun: 'karta produktu',
    render: (id, box) => renderProductCard(box, id, { listHash: S.listHash, unavailable: unavailableBox, tab: '', step: '', preview: true }),
    clear: () => { renderProductCard.seq = (renderProductCard.seq || 0) + 1; closeProductCard(); },   // stara odpowiedź karty nie narysuje się; bez strażnika zmian
    dirty: productCardDirty,
    confirmLeave: () => import('../core/confirm.js?v=56c844f7').then(m => m.askConfirm('W podglądzie produktu są niezapisane zmiany — odrzucić je i pokazać inny produkt?', { title: 'Niezapisane zmiany', confirmLabel: 'Odrzuć zmiany' })),
    onUrl: h => { S.listHash = h; } }))).catch(e => { SPLIT.p = null; flash('', 'Nie udało się włączyć podglądu — odśwież stronę. ' + ((e && e.message) || ''), 'error'); throw e; }));
}
/** Wejście na listę: podgląd tylko, gdy włączony i ekran szeroki (inaczej bez wczytywania pliku). */
function splitSync() {
  if (SPLIT.ctl) { SPLIT.ctl.sync(); return; }
  if (store(SPLIT.key) && typeof matchMedia === 'function' && matchMedia(SPLIT.mq).matches) splitLoad().then(c => { if (!S.route.id) c.sync(); }, () => {});
}

const adminUrl = () => (ctx.boot && ctx.boot.adminUrl) || SELLY_FALLBACK;
const sellyProductUrl = id => adminUrl() + '?a=produkty.zmienProdukt&produkt=' + encodeURIComponent(id);
const isUrl = v => typeof v === 'string' && /^https?:\/\//i.test(v);
const isOn = v => v === true || v === 1 || v === '1' || v === 'true';
const num = v => (v == null || v === '' || isNaN(Number(v)) ? '—' : String(Number(v)));

function unavailableBox(extra) {
  return el('div', { class: 'card' }, el('div', { class: 'empty error' },
    el('p', null, el('strong', null, extra || MSG_UNAVAILABLE)),
    el('p', null, sellyLink('Otwórz produkty w panelu Selly ↗', adminUrl() + '?a=produkty', 'Otwiera listę produktów w panelu administracyjnym Selly w nowej karcie')),
    el('p', null, el('button', { type: 'button', class: 'secondary', onclick: () => mountRoute() }, 'Spróbuj ponownie'))));
}

// ─── Stan filtrów ↔ adres (core/listView.js; adres: ?q=&seg=&cat=&prd=&wh=&vis=&zdj=&lok=&wod=&wdo=&sod=&sdo=&brak=&uw=&low=&page=&sort=&dir=) ──────

// Segmenty i próg niskiego stanu to własne parametry adresu (extra); reszta filtrów to zwykłe filtry listy
const EXTRA = {
  read: get => ({ seg: SEGS.includes(get('seg')) ? get('seg') : '', low: Math.max(1, parseInt(get('low'), 10) || LOW_DEFAULT) }),
  write: (st, p) => { if (st.seg) p.set('seg', st.seg); if (st.low !== LOW_DEFAULT) p.set('low', String(st.low)); },
  clear: { seg: '' },
  active: st => (st.seg ? 1 : 0),
};
const numOf = v => { const s = String(v == null ? '' : v).trim().replace(',', '.'); return s !== '' && isFinite(Number(s)) ? Number(s) : null; };
// Pola „Szukaj w ▾” (klucze = allowlista PRODUCT_SEARCH w worker/modules/catalog.js); null = wszystkie
const PROD_SEARCH_IN = [
  { key: 'name', label: 'nazwa', tip: 'Nazwa produktu' },
  { key: 'code', label: 'kod', tip: 'Kod producenta' },
  { key: 'symbol', label: 'symbol', tip: 'Symbol produktu' },
  { key: 'ean', label: 'EAN', tip: 'Kod EAN' },
  { key: 'id', label: 'numer ID', tip: 'Numer ID produktu w Selly' },
];
function listParams(st, extra) {
  const f = st.filters || {};
  const p = { sort: st.sort, dir: st.dir, pageSize: st.size, page: st.page };
  if (st.q) p.q = st.q;
  if (st.q && S.lv && S.lv.searchIn()) p.searchIn = S.lv.searchIn();
  if (st.seg === 'zero') p.stock = 'zero';
  if (st.seg === 'low') { p.stock = 'low'; p.lowBelow = st.low; }
  if (st.seg === 'hidden' || f.vis === 'off') p.visible = false;
  else if (f.vis === 'on') p.visible = true;
  if (f.zdj) p.photo = f.zdj === 'on';
  if (f.cat) p.categoryId = f.cat;
  if (f.prd) p.producerId = f.prd;
  if (f.wh) p.whId = f.wh;
  if (f.lok) p.location = f.lok;
  for (const [k, name] of [['wod', 'weightFrom'], ['wdo', 'weightTo'], ['sod', 'qtyFrom'], ['sdo', 'qtyTo']]) { const n = numOf(f[k]); if (n !== null) p[name] = n; }
  if (f.uw) p.issue = f.uw;
  p.score = true;   // wskaźnik kompletności wierszy tej strony (z wyniku „Co nie gra”, bez przeliczania w zapytaniu)
  if (f.kompl) p.compl = f.kompl;
  sellyParams(f, p);
  if (st.seg === 'incomplete') p.missing = 'any';
  else if (f.brak) p.missing = f.brak;
  return Object.assign(p, extra);
}

// ─── Zapisane widoki (gotowe + własne w tej przeglądarce) ───────────────────

const VIEWS = { storeKey: 'osa-prod-views', example: 'np. Regał H', presets: [
  ['Regał po regale', 'sort=loc', 'Wszystkie produkty w kolejności lokalizacji magazynowej (puste na końcu) — wygodne przy przechodzeniu przez magazyn'],
  ['Na stanie bez lokalizacji', 'sod=1&brak=loc', 'Produkty, które są na stanie, a nie mają wpisanego regału / półki'],
  ['Bez wagi', 'brak=weight', 'Produkty z pustą wagą (waga 0)'],
  ['Bez wymiarów', 'brak=dims', 'Produkty bez długości, szerokości albo wysokości'],
  ['Najcięższe', 'sort=weight&dir=desc', 'Od najcięższego; produkty bez wagi na końcu'],
  ['Waga inna niż u odpowiednika', 'uw=diffWeight', 'Produkty, których waga różni się od wagi tego samego produktu z poprzedniego roku'],
  ['Odpowiednik ma dane, a produkt nie', 'uw=ref', 'Braki, które ten sam produkt z poprzedniego roku ma uzupełnione (np. waga, EAN, lokalizacja)'],
].concat(WIDOKI_PRESETS) };

// ─── Edycja w tabeli (zmiany zbierane i zapisywane naraz) ────────────────────
// Stan „zmienione” liczy core/dirty.js (dirtyTracker): pasek zapisu pojawia się tylko przy rzeczywistej różnicy względem zapisanej wartości.

// Tylko wiersze, w których ktoś coś wpisał (S.touched): odczyt wszystkich pól tabeli przy każdym przejściu między ekranami kosztował więcej niż samo przejście
const touchedRows = () => [...S.touched].map(id => S.edits.get(id)).filter(Boolean);
const dirtyRows = () => touchedRows().filter(e => e.t.isDirty());
const dirtyCount = () => dirtyRows().length;
function refreshDirty() {
  const rows = dirtyRows();
  for (const e of touchedRows()) { const tr = e.el.closest('tr'); if (tr) tr.classList.toggle('dirty-row', e.t.isDirty()); e.paint(); }
  if (!S.ui.bar) return;
  S.ui.bar.set(rows.length);
  S.ui.bar.diff(rows.flatMap(e => Object.entries(e.t.values()).map(([k, v]) => ({ label: e.label + ', ' + (EDIT_LABEL[k] || k), before: showEdit(k, e.t.base(k)), after: showEdit(k, v) }))));
  const auto = rows.filter(e => e.priceAuto && 'price' in e.t.values()).length;
  if (auto !== S.autoNote) { S.autoNote = auto; if (!auto) S.ui.bar.note(null); else import('./produktPodglad.js?v=56c844f7').then(m => { if (S.autoNote === auto) S.ui.bar.note(m.autoPriceHint(auto)); }); }
}
// Niezapisane zmiany w tabeli: przejście gdziekolwiek indziej (zmiana filtra, strony, karta produktu) wymaga potwierdzenia
addLeaveGuard(() => (dirtyCount() ? 'Masz niezapisane zmiany w tabeli produktów. Odrzucić je i przejść dalej?' : null));
function undoAll() {
  for (const e of touchedRows()) e.t.reset();
  S.ui.bar.say(''); refreshDirty();
}
const NUM_FIELDS = { price: 'cena', weight: 'waga' };
async function saveAll() {
  const rows = dirtyRows();
  const bad = [];
  for (const e of rows) {
    const f = e.t.values();
    for (const [k, what] of Object.entries(NUM_FIELDS)) if (k in f && !(numOf(f[k]) !== null && numOf(f[k]) >= 0) && !(k === 'weight' && String(f[k]).trim() === '')) bad.push(e.label + ': ' + what + ' musi być liczbą nie mniejszą niż 0');
    if ('name' in f && !String(f.name).trim()) bad.push(e.label + ': nazwa nie może być pusta');
  }
  if (bad.length) { S.ui.bar.say(bad[0]); return; }
  // „Było → będzie” widać pod polem i w pasku. Ryzykowne ceny (0 zł, poniżej minimum, zmiana ≥ 5×) serwer odsyła: reszta wierszy zapisuje się od razu, a o nie pytamy raz, w jednym oknie
  S.ui.bar.busy(true); S.ui.bar.say('Zapisuję…');
  let ok = 0, skipped = 0; const fail = [];
  const send = async (list, consent) => {
    const risky = [];
    for (const e of list) {
      const v = e.t.values(), sent = { ...v };
      for (const k of Object.keys(NUM_FIELDS)) if (k in v) v[k] = numOf(v[k]) || 0;
      if ('warehouse_localisation' in v) v.warehouse_localisation = String(v.warehouse_localisation).trim();
      try {
        await api('products:update', { id: e.id, fields: v, ...(consent ? consent.get(e) : {}) }); ok++;
        const now = e.t.values();
        e.t.rebase(Object.keys(sent).filter(k => now[k] === sent[k]));   // zapisane = nowy punkt odniesienia (wartość zmieniona w trakcie zapisu zostaje „niezapisana”)
      } catch (err) {
        const items = !consent && err && err.detail && err.detail.kind === 'priceRisk' ? err.detail.items : null;
        if (items) risky.push({ e, items }); else fail.push(e.label + ': ' + (err.message || 'błąd'));
      }
    }
    return risky;
  };
  const risky = await send(rows);
  if (risky.length) {
    const { askRisk, riskParams } = await import('./produktPodglad.js?v=56c844f7');
    if (await askRisk(risky.map(x => ({ name: x.e.label, items: x.items, was: { price: x.e.t.base('price') } })))) await send(risky.map(x => x.e), new Map(risky.map(x => [x.e, riskParams(x.items)])));
    else skipped = risky.length;
  }
  S.ui.bar.busy(false);
  if (ok || fail.length) flash('', 'Zapisano w Selly: ' + cnt(ok, 'produkt', 'produkty', 'produktów') + (skipped ? ' · do poprawienia: ' + skipped : '') + (fail.length ? ' · błędy: ' + fail.length : ''));
  if (skipped && !fail.length) { S.ui.bar.say('Nie zapisano ceny: ' + risky.map(x => x.e.label).slice(0, 3).join(', ') + (skipped > 3 ? ' i ' + (skipped - 3) + ' więcej' : '') + '. Popraw ją i zapisz ponownie.'); refreshDirty(); risky[0].e.el.closest('tr').querySelector('input[data-f=price]').focus(); return; }
  if (fail.length) {
    // Nieudane wiersze zostają w tabeli z wpisanymi wartościami (bez przeładowania listy) — popraw albo kliknij „Zapisz zmiany” jeszcze raz
    S.ui.bar.say('Nie zapisano: ' + fail.join('; ') + '. Wpisane wartości zostały w tabeli — popraw je albo zapisz ponownie.');
    refreshDirty();
    return;
  }
  S.ui.bar.say('');
  S.edits.clear();
  await reloadList();
}
const EDIT_LABEL = { name: 'nazwa', price: 'cena', warehouse_localisation: 'lokalizacja', weight: 'waga', visible: 'widoczny' };
const showEdit = (k, v) => (k === 'visible' ? (v ? 'tak' : 'nie') : k === 'price' && numOf(v) !== null ? money(numOf(v)) + ' zł' : k === 'weight' && String(v).trim() !== '' ? v + ' kg' : v);

// ─── Lista ──────────────────────────────────────────────────────────────────

const facetOpts = (F, key, noun) => ((F && F[key]) || []).map(x => [String(x.id), (x.name || noun + ' #' + x.id) + (x.n == null ? '' : ' (' + x.n + ')')]);
const FACET_KEYS = { cat: ['categories', 'Kategoria'], prd: ['producers', 'Producent'], wh: ['warehouses', 'Magazyn'], ...SELLY_FACETS };
// słownik filtrów (bez danych osobowych): z pamięci karty / sessionStorage od razu, odświeżany w tle (liczniki mogą się zmienić)
function facetsOf(key) {
  if (!S.facetsP) {
    S.facetsP = cachedRead('products:facets', {}, { ttl: 2 * 60e3, personal: false, onUpdate: f => { S.facets = f; for (const k of Object.keys(FACET_KEYS)) S.lv.setOptions(k, facetOpts(f, FACET_KEYS[k][0], FACET_KEYS[k][1])); } })
      .then(f => { S.facets = f; return f; }, () => null);
  }
  return S.facetsP.then(F => facetOpts(F, FACET_KEYS[key][0], FACET_KEYS[key][1]));
}

// nowa / zmieniona kategoria lub producent (modules/zasob.js): filtry listy dostają świeży słownik
window.addEventListener('osa:names-changed', () => {
  S.facetsP = null;
  if (S.lv) for (const k of Object.keys(FACET_KEYS)) facetsOf(k).then(o => S.lv.setOptions(k, o));
});

function segChips() {
  const st = S.lv && S.lv.state;
  if (!st) return;
  const seg = (id, key, label, tip) => el('button', { type: 'button', class: 'chip', id, 'aria-pressed': String(st.seg === key), title: tip, onclick: () => S.lv.set({ seg: key }) }, label);
  S.ui.segs.replaceChildren(
    seg('prodSegAll', '', 'Wszystkie', 'Wszystkie produkty, bez względu na stan i widoczność'),
    seg('prodSegZero', 'zero', 'Brak na stanie', 'Produkty ze stanem 0 (lub mniejszym) w Selly'),
    seg('prodSegLow', 'low', 'Niski stan (1–' + st.low + ')', 'Produkty, których stan w Selly jest większy od 0 i nie większy niż ' + st.low + ' szt. Próg zmienisz w panelu filtrów (Niski stan).'),
    seg('prodSegHidden', 'hidden', 'Ukryte', 'Produkty niewidoczne w sklepie'),
    seg('prodSegIncomplete', 'incomplete', 'Niekompletne', INCOMPLETE_TIP));
}

const ISSUE_OPTS = [['any', 'cokolwiek nie gra'], ['ref', 'odpowiednik ma dane, a produkt nie'], ['diff', 'dane inne niż u odpowiednika'], ['diffWeight', 'waga inna niż u odpowiednika'],
  ['diffDims', 'wymiary inne niż u odpowiednika'], ['diffVat', 'VAT inny niż u odpowiednika'], ['negStock', 'stan ujemny'], ['hiddenStock', 'ukryty, a jest na stanie'],
  ['seoTitle', 'brak tytułu SEO'], ['seoDesc', 'brak opisu SEO'], ['seoTitleLong', 'tytuł SEO za długi'], ['seoDescLong', 'opis SEO za długi'], ['seoDupTitle', 'tytuł SEO powtórzony'], ['seoDupUrl', 'adres powtórzony'], ['seoOldYear', 'stary rok w tytule lub adresie']];

function buildList() {
  const u = S.ui;
  u.segs = el('div', { class: 'ord-segs', role: 'group', 'aria-label': 'Które produkty pokazać' });
  u.info = el('div', { class: 'muted small ord-info' });
  u.low = el('input', { type: 'number', id: 'prodLow', min: '1', step: '1', 'aria-label': 'Próg niskiego stanu', value: String(LOW_DEFAULT),
    onchange: () => S.lv.set({ low: Math.max(1, parseInt(u.low.value, 10) || LOW_DEFAULT) }) });
  u.bar = saveBar({ id: 'prodBar', write: 'produkty', noun: ['produkt', 'produkty', 'produktów'], onSave: saveAll, onUndo: undoAll });
  const exportBtn = menuButton({ id: 'prodExport', label: 'Eksport', cls: 'secondary', title: 'Pobierz cały wynik filtra do pliku Excel lub CSV', items: () => {
    const tot = Math.min(S.lv.data ? S.lv.data.total : 0, EXPORT_MAX);
    const tip = 'Wszystkie produkty pasujące do bieżących filtrów, nie tylko ta strona';
    return [{ label: 'Cały wynik filtra — Excel (.xlsx)', count: tot, title: tip, run: () => exportAll('xlsx') }, { label: 'Cały wynik filtra — CSV (.csv)', count: tot, title: tip, run: () => exportAll('csv') }];
  } });
  // „Edytuj w tabeli”: siatka z bieżącymi filtrami (modules/produktySiatka.js, ładowany dopiero po wejściu); adres odświeżany przed kliknięciem
  const gridLink = el('a', { class: 'btn-secondary', id: 'prodGrid', href: '#/produkty/siatka',
    title: 'Edycja EAN, wagi, wymiarów i pól SEO wielu produktów naraz, jak w arkuszu — z wklejaniem z Excela, podglądem zmian i cofaniem. Bierze do 200 produktów z bieżących filtrów.' }, 'Edytuj w tabeli');
  for (const ev of ['pointerdown', 'focus', 'mouseenter']) gridLink.addEventListener(ev, () => { if (S.lv) gridLink.href = gridHref(listParams(S.lv.state)); });
  const importLink = el('a', { class: 'btn-secondary', id: 'prodImport', href: '#/produkty/import',
    title: 'Zmień wiele produktów z pliku CSV lub Excel (np. eksport z tej listy po poprawkach w arkuszu): ceny, nazwy, widoczność, EAN, wagi, grupy rabatowe — z podglądem zmian i cofaniem' }, 'Import z pliku');
  // „Widok: lista / lista + podgląd” — widoczny tylko na szerokim ekranie i tablecie poziomo (CSS .split-btn); tekst i podpowiedź ustawia core/splitView.js
  SPLIT.btn = el('button', { type: 'button', class: 'secondary split-btn', id: 'prodSplitBtn', 'aria-pressed': store(SPLIT.key) ? 'true' : 'false',
    title: 'Przełącz widok: sama lista albo lista i obok podgląd wybranego produktu (szeroki ekran, tablet poziomo). Wybór jest zapamiętywany.',
    onclick: () => splitLoad().then(c => c.toggle(), () => {}) }, store(SPLIT.key) ? 'Widok: lista + podgląd' : 'Widok: lista');
  const ID = { cat: 'prodCat', prd: 'prodPrd', wh: 'prodWh', lok: 'prodLok', vis: 'prodVis', zdj: 'prodZdj' };   // identyfikatory jak przed migracją
  const sel = (key, label, tip, all) => ({ key, id: ID[key], label, tip, all, section: 'Widok', type: 'select', options: () => facetsOf(key) });
  const numF = (key, id, label, tip, ph) => ({ key, id, label, tip, section: 'Magazyn', type: 'text', placeholder: ph });
  const lv = S.lv = listView({
    id: 'prod', route: '/produkty', title: 'Produkty', noun: ['produkt', 'produkty', 'produktów'], tableClass: 'rich pl-table',
    intro: [el('p', { class: 'muted small' }, 'Lista produktów ze sklepu (kopia odświeżana w tle). Cenę, lokalizację, wagę i widoczność poprawisz bezpośrednio w tabeli i zapiszesz wszystko naraz.')],
    headActions: [el('a', { class: 'btn-secondary', id: 'prodWhSettings', href: '#/produkty/magazyny', title: 'Magazyny Selly z ustawieniami: domyślny, sprzedaż mimo braku, ukrywanie przy braku, czas dostawy' }, 'Ustawienia magazynów'),
      el('a', { class: 'btn-primary', id: 'prodAdd', href: '#/produkty/nowy',
        title: 'Otwiera formularz nowego produktu (powstaje jako ukryty, dopóki go nie włączysz). Pełny formularz Selly jest dostępny z jego poziomu.' }, '+ Dodaj produkt')],
    search: { fields: PROD_SEARCH_IN, placeholder: 'Szukaj: nazwa, kod, symbol, EAN, ID', label: 'Szukaj produktów', tip: 'Szuka w nazwie, kodzie producenta, symbolu, kodzie EAN i numerze ID produktu' },
    filtersTip: 'Pokaż lub ukryj panel filtrów (kategoria, producent, magazyn, lokalizacja, waga, stan, braki, porównanie z odpowiednikiem). Wybór jest zapamiętywany.',
    views: VIEWS, actions: [gridLink, importLink, exportBtn, SPLIT.btn], info: u.info, top: [u.segs], storeKey: 'produkty', columnsStore: 'osa-prod-cols2',
    sizes: SIZES, defaultSize: 50, sizeStore: 'osa-prod-size', extra: EXTRA,
    defaultSort: { key: 'name', dir: 'asc' },
    columns: [
      { key: 'prod', label: 'Produkt', locked: true, tip: 'Zdjęcie, nazwa (do poprawienia w tabeli), numer ID, kod, symbol i EAN produktu', tipHeader: true, sorts: [
        { label: 'Nazwa', sort: 'name', tip: 'Sortuj po nazwie produktu' }, { label: 'ID', sort: 'id', num: true, tip: 'Sortuj po numerze ID produktu' }, { label: 'Kod', sort: 'code', tip: 'Sortuj po kodzie producenta' },
        { label: 'EAN', sort: 'ean', tip: 'Sortuj po kodzie EAN (puste na końcu)' }], cell: r => ctxOf(r).prod },
      { key: 'price', label: 'Cena', sort: 'price', num: true, tip: 'Cena brutto w złotych (do poprawienia w tabeli); pod spodem cena poprzednia, jeśli jest ustawiona', cell: r => ctxOf(r).price },
      { key: 'qty', label: 'Stan', sort: 'qty', num: true, tip: 'Stan wg Selly (suma ze wszystkich magazynów). Czerwony: brak; żółty: niski (do progu z panelu filtrów). Najedź, żeby zobaczyć stany w magazynach.', cell: r => ctxOf(r).qty },
      { key: 'loc', label: 'Lokalizacja', sort: 'loc', tip: 'Lokalizacja magazynowa (regał, półka) — do poprawienia w tabeli. Sortowanie: puste lokalizacje są zawsze na końcu.', cell: r => ctxOf(r).loc },
      { key: 'ship', label: 'Waga i wymiary', tip: 'Waga w kilogramach (do poprawienia w tabeli) i wymiary paczki w centymetrach: długość × szerokość × wysokość. Wymiary zmienisz w karcie produktu albo w trybie magazynowym.', tipHeader: true, sorts: [
        { label: 'Waga', sort: 'weight', num: true, tip: 'Sortuj po wadze (produkty bez wagi na końcu)' }, { label: 'Objętość', sort: 'volume', num: true, tip: 'Sortuj po objętości paczki: długość × szerokość × wysokość (bez wymiarów na końcu)' }], cell: r => ctxOf(r).ship },
      { key: 'score', label: 'Kompletność', sort: 'score', num: true, tip: 'Ile potrzebnych danych produkt ma uzupełnione: zdjęcie, opis, waga, wymiary, EAN, VAT… 100% = nic nie brakuje. Wynik liczony z widoku „Co nie gra” (odświeżany co 10 minut, więc po zapisie zmienia się z opóźnieniem). Sortowanie: od najmniej kompletnych.', cell: r => scoreMeter(r.score) },
      { key: 'vis', label: 'W sklepie', tip: 'Czy klienci widzą produkt w sklepie — przełącznik do zmiany w tabeli. Hit dnia, promocje i eksport do porównywarek zmienisz w karcie produktu (Podstawowe → Wyróżnienia).', cell: r => ctxOf(r).vis },
      { key: 'act', label: 'Działanie', tip: 'Skróty: szczegóły produktu, podgląd w sklepie, zamówienia z tym produktem, otwarcie w Selly', tipHeader: true, cell: r => ctxOf(r).act },
    ],
    filters: [
      sel('cat', 'Kategoria', 'Tylko produkty z wybranej kategorii głównej. Przy nazwie widać liczbę produktów.', 'Wszystkie kategorie'),
      sel('prd', 'Producent', 'Tylko produkty wybranego producenta. Przy nazwie widać liczbę produktów.', 'Wszyscy producenci'),
      sel('wh', 'Magazyn', 'Tylko produkty, których magazynem domyślnym jest wybrany magazyn', 'Wszystkie magazyny'),
      { key: 'lok', id: ID.lok, label: 'Lokalizacja zaczyna się od', section: 'Magazyn', type: 'text', placeholder: 'np. H albo H-2',
        tip: 'Tylko produkty, których lokalizacja magazynowa (regał, półka) zaczyna się od wpisanego tekstu, np. „H” pokaże cały regał H, a „H-2” jego drugą półkę' },
      numF('wod', 'prodWod', 'Waga od (kg)', 'Tylko produkty o wadze co najmniej takiej (produkty bez wagi są pomijane)', 'np. 0,5'),
      numF('wdo', 'prodWdo', 'Waga do (kg)', 'Tylko produkty o wadze najwyżej takiej (produkty bez wagi są pomijane)', 'np. 2'),
      numF('sod', 'prodSod', 'Stan od (szt.)', 'Tylko produkty ze stanem co najmniej takim (suma magazynów wg Selly)', 'np. 1'),
      numF('sdo', 'prodSdo', 'Stan do (szt.)', 'Tylko produkty ze stanem najwyżej takim', 'np. 10'),
      { key: 'brak', id: 'prodBrak', label: 'Czego brakuje', section: 'Status produktu', all: 'Dowolnie', options: MISSING_OPTS,
        tip: 'Produkty bez wybranej rzeczy (waga, wymiary, lokalizacja, zdjęcie, opis, kod EAN, VAT, pola SEO…) — liczone na kopii produktów. Gdy włączone jest „Niekompletne”, ten wybór jest pomijany.' },
      { key: 'uw', id: 'prodUw', label: 'Co nie gra', section: 'Status produktu', all: 'Dowolnie', options: ISSUE_OPTS,
        tip: 'Produkty z wybraną uwagą z widoku „Co nie gra” — także porównanie z odpowiednikiem, czyli tym samym produktem z poprzedniego roku (np. „Korona OTK 2025” dla „Korona OTK 2026”). Wynik odświeża się co 10 minut.' },
      { key: 'kompl', id: 'prodKompl', label: 'Kompletność', section: 'Status produktu', all: 'Dowolna', options: [['below', 'poniżej 100%']],
        tip: 'Tylko produkty, którym czegoś brakuje albo coś nie gra (wskaźnik poniżej 100%). Wynik liczony z widoku „Co nie gra”, odświeżany co 10 minut.' },
      { key: 'vis', id: ID.vis, label: 'Widoczność', section: 'Status produktu', fold: true, tip: 'Czy produkt jest widoczny dla klientów w sklepie', all: 'Wszystkie', options: [['on', 'Wyświetlane w sklepie'], ['off', 'Ukryte']] },
      { key: 'zdj', id: ID.zdj, label: 'Zdjęcie', section: 'Status produktu', fold: true, tip: 'Produkty, które mają (lub nie mają) zdjęcia głównego w sklepie — przydatne do uzupełniania braków', all: 'Wszystkie', options: [['on', 'ze zdjęciem'], ['off', 'bez zdjęcia']] },
      ...sellyFilters(facetsOf),
    ],
    panelNodes: [filterSection('Niski stan', field('Niski stan: do (szt.)', u.low, 'Segment „Niski stan” pokazuje produkty, których stan w Selly jest większy od 0 i nie większy niż ta wartość'), { fold: true, tip: 'Ustawienia zaawansowane' })],
    keepOnReturn: () => !dirtyCount(),   // po odrzuceniu niezapisanych zmian tabela musi wrócić do wartości z serwera
    load: st => api('products:list', listParams(st)),
    view: rows => { S.edits.clear(); S.touched.clear(); S.ctx.clear(); queueMicrotask(refreshDirty); return rows; },   // nowy zestaw wierszy = bez niezapisanych zmian (pasek chowa się po wyrenderowaniu)
    onSync: () => { u.low.value = String(lv.state.low); segChips(); },
    onData: d => {
      u.info.replaceChildren(el('span', { class: 'tip', title: 'Lista pochodzi z kopii produktów synchronizowanej z Selly w tle — najświeższe zmiany mogą pojawić się z opóźnieniem.' }, 'dane z: ' + syncedLabel(d.syncedMs)));
      rememberOrder(d);
    },
    above: d => (d.loading ? el('div', { class: 'notice warn', id: 'prodLoading', role: 'status' }, 'Trwa pierwsze pobieranie produktów ze sklepu — lista może być niepełna. Odśwież stronę za chwilę.') : liveFilterNotice(d, listParams(lv.state))),
    empty: 'Brak produktów w kopii panelu — pojawią się po najbliższej synchronizacji z Selly.', emptyFiltered: 'Brak produktów pasujących do wybranych filtrów.',
    loadingText: 'Pobieram produkty…',
    errorBox: (e, retry) => el('div', { class: 'empty error', role: 'alert' }, isUnavailable(e) ? MSG_UNAVAILABLE : (e.message || 'Nie udało się pobrać produktów.'), ' ',
      sellyLink('Panel Selly ↗', adminUrl() + '?a=produkty', 'Otwiera listę produktów w panelu Selly w nowej karcie'), el('div', null, el('button', { type: 'button', class: 'secondary', id: 'prodRetry', onclick: retry }, 'Spróbuj ponownie'))),
  });
  lv.u.results.after(u.bar.node);   // pasek niezapisanych zmian pod tabelą (lista bez zaznaczania nie ma własnego paska)
  S.listBox = lv.node;
  S.root.append(S.listBox);
}
const reloadList = () => S.lv.reload();

// Kolejność produktów z ostatnio wczytanej strony listy (same ID, bez danych): karta produktu może iść „do następnego z listy”
const ORDER_KEY = 'osa-prod-order';
function rememberOrder(d) {
  try { sessionStorage.setItem(ORDER_KEY, JSON.stringify({ ids: (d.rows || []).map(r => String(r.id)), hash: location.hash || '#/produkty' })); } catch (e) { /* bez pamięci strony: brak „następnego” */ }
}
/** { ids, hash } z ostatniej strony listy (albo null). */
export function listOrder() { try { const o = JSON.parse(sessionStorage.getItem(ORDER_KEY) || 'null'); return o && Array.isArray(o.ids) ? o : null; } catch (e) { return null; } }

const STOCK_NOTE = 'Stany w poszczególnych magazynach odświeżają się w tle (co kilka dni, szybciej po zmianach), więc mogą być nieco nieaktualne; dokładne wartości są w szczegółach produktu.';
function stockTip(r) {
  let t = 'Stan wg Selly (suma ze wszystkich magazynów). Stan w poszczególnych magazynach zmienisz w szczegółach produktu.';
  if (r.stockWh && Object.keys(r.stockWh).length) t += '\n' + Object.entries(r.stockWh).map(([id, q]) => whName(id) + ': ' + num(q)).join('\n');
  return t + '\n' + STOCK_NOTE;
}
const dec = v => String(Math.round(Number(v) * 1000) / 1000).replace('.', ',');

function ctxOf(r) {
  let c = S.ctx.get(r.id); if (!c) S.ctx.set(r.id, c = buildCtx(r)); return c;
}
function buildCtx(r) {
  const low = S.lv.state.low, qty = Number(r.qty), stCls = qty <= 0 ? 'stk-zero' : qty <= low ? 'stk-low' : '';
  const label = (r.name || ('Produkt ' + r.id)).slice(0, 40);
  const t = dirtyTracker(), touch = () => { S.touched.add(r.id); refreshDirty(); };
  const inl = (key, kind, o) => {
    const i = inlineInput(Object.assign({}, o, { attrs: Object.assign({ 'data-f': key }, o.attrs) }));
    t.add(key, { read: () => i.value, write: v => { i.value = v; }, kind, label: o.label });
    i.isDirty = () => t.isChanged(key);
    i.addEventListener('input', touch);
    return i;
  };
  const inName = inl('name', 'text', { value: r.name || '', cls: 'name', label: 'Nazwa produktu ' + r.id, tip: (r.name ? r.name + ' — ' : '') + 'nazwa produktu w sklepie; popraw i zapisz paskiem na dole', attrs: { maxlength: '500' } });
  const inPrice = inl('price', 'num', { value: r.price == null ? '' : String(r.price), type: 'number', cls: 'num', label: 'Cena brutto produktu ' + r.id, tip: 'Cena brutto w złotych — popraw i zapisz paskiem na dole', attrs: { min: '0', step: '0.01', inputmode: 'decimal' } });
  const inLoc = inl('warehouse_localisation', 'text', { value: r.location || '', cls: 'loc', label: 'Lokalizacja magazynowa produktu ' + r.id, tip: 'Lokalizacja magazynowa (np. regał, półka) — popraw i zapisz paskiem na dole', attrs: { maxlength: '500', placeholder: 'brak' } });
  const w0 = Number(r.weight) > 0 ? String(Number(r.weight)) : '';
  const inWeight = inl('weight', 'num', { value: w0, type: 'number', cls: 'num pl-w', label: 'Waga produktu ' + r.id + ' w kilogramach', tip: 'Waga w kilogramach — popraw i zapisz paskiem na dole', attrs: { min: '0', step: '0.001', inputmode: 'decimal', placeholder: 'brak' } });
  const visOrig = !!Number(r.visible);
  // Widoczność: jeden wskaźnik — przełącznik z opisem stanu („widoczny” / „ukryty”); przy niezapisanej zmianie opis pokazuje stan docelowy
  const visText = el('span', { class: 'sw-text' });
  const inVis = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Widoczny w sklepie: produkt ' + r.id, checked: visOrig, 'data-f': 'visible', onchange: touch });
  const visNode = el('label', { class: 'switch pl-vis' }, inVis, el('span', { class: 'sw-track', 'aria-hidden': 'true' }), visText);
  t.add('visible', { read: () => inVis.checked, write: v => { inVis.checked = !!v; }, kind: 'check', label: 'Widoczność' });
  // pod ceną: cena przed obniżką, a przy niezapisanej zmianie — cena sprzed edycji
  const prev = Number(r.prevPrice) ? 'było ' + money(r.prevPrice) : '', wasPrice = el('div', { class: 'cell-sub pl-prev', title: 'Cena przed obniżką (zmienisz ją w karcie produktu → Ceny); w trakcie edycji: cena przed zmianą' }, prev);
  const paint = () => {
    inName.title = (inName.value ? inName.value + ' — ' : '') + 'nazwa produktu w sklepie; popraw i zapisz paskiem na dole';
    for (const i of [inName, inPrice, inLoc, inWeight]) i.classList.toggle('dirty', i.isDirty());
    wasPrice.textContent = t.isChanged('price') ? 'było ' + (numOf(t.base('price')) === null ? '—' : money(numOf(t.base('price')))) : prev;
    wasPrice.hidden = !wasPrice.textContent;
    visText.textContent = inVis.checked ? 'widoczny' : 'ukryty';
    visNode.classList.toggle('off', !inVis.checked); visNode.classList.toggle('dirty', t.isChanged('visible'));
    visNode.title = (inVis.checked ? 'Klienci widzą produkt w sklepie.' : 'Produkt jest ukryty — klienci go nie widzą.') + (t.isChanged('visible') ? ' Zmiana niezapisana — zapisz paskiem na dole.' : ' Przełącz, aby zmienić (zapis paskiem na dole).');
  };
  const detailHref = '#/produkty/' + encodeURIComponent(r.id);
  const keepList = () => { S.listHash = location.hash; };
  const dims = [r.length, r.width, r.height].map(Number), hasDims = dims.every(x => x > 0);
  const codes = [['kod', r.code, 'Kod producenta'], ['symbol', r.symbol, 'Symbol produktu'], ['EAN', r.ean, 'Kod kreskowy EAN']].filter(x => x[1] != null && x[1] !== '');
  const tr = el('tr', { 'data-id': r.id },
    el('td', null, el('div', { class: 'prow' },
      el('a', { href: detailHref, class: 'pl-thumb', title: 'Otwórz szczegóły produktu', tabindex: '-1', 'aria-hidden': 'true', onclick: keepList }, thumb(r.photo, r.name, 48)),
      el('div', { class: 'grow' }, inName,
        el('div', { class: 'cell-sub pl-codes' },
          el('a', { href: detailHref, class: 'big-id', title: 'Otwórz szczegóły produktu (stany w magazynach, warianty, ruchy)', onclick: keepList }, r.id),
          codes.map(([k, v, tip]) => el('span', { title: tip }, k + ': ' + v)),
          r.hasVariants ? el('span', { class: 'tag', title: 'Produkt ma warianty (np. rozmiary) — stany są w szczegółach' }, 'warianty') : null,
          r.isKit ? el('span', { class: 'tag', title: 'Zestaw złożony z kilku produktów' }, 'zestaw') : null)))),
    el('td', { class: 'n' }, inPrice, wasPrice),
    el('td', { class: 'n' }, el('span', { class: 'pl-qtyw' }, el('span', { class: 'pl-qty tip ' + stCls, title: stockTip(r) }, num(r.qty)), el('span', { class: 'cell-sub' }, ' szt.'))),
    el('td', null, inLoc),
    el('td', null, el('div', { class: 'pl-ship' }, el('label', { class: 'pl-wl', title: 'Waga w kilogramach' }, inWeight, el('span', { class: 'cell-sub' }, 'kg')),
      hasDims ? el('span', { class: 'cell-sub pl-dims', title: 'Wymiary paczki: długość × szerokość × wysokość (cm)' }, dims.map(dec).join(' × ') + ' cm')
        : el('a', { href: detailHref + '?tab=wysylka', class: 'tag pl-miss', title: 'Produkt nie ma kompletu wymiarów paczki — kliknij, żeby uzupełnić w karcie (Wymiary i wysyłka)', onclick: keepList }, 'brak wymiarów'))),
    el('td', null, visNode),
    el('td', null, actionsCell([
      { label: 'edytuj produkt', href: detailHref, icon: '✎', tip: 'Szczegóły produktu: stany w magazynach, warianty, ruchy magazynowe', onclick: () => openProduct(r.id) },
      /^https?:\/\//i.test(r.uri || '') ? { label: 'podgląd w sklepie', href: r.uri, icon: '👁', ext: true, tip: 'Strona produktu w sklepie (nowa karta)' } : null,
      { label: ['zamówienia produktu ', el('span', { class: 'muted' }, '(' + (r.ordersCount || 0) + ')')], href: '#/zamowienia?product=' + encodeURIComponent(r.id) + '&pname=' + encodeURIComponent(r.name || ''), icon: '🧾', tip: 'Zamówienia zawierające ten produkt: ' + (r.ordersCount || 0) },
      { label: 'w panelu Selly', href: sellyProductUrl(r.id), icon: '↗', ext: true, tip: 'Otwiera produkt w panelu Selly (np. Allegro, wysyłanie plików)' }])));
  paint();
  S.edits.set(r.id, { id: r.id, el: inName, label, t, paint, priceAuto: !!r.priceAuto });
  const k = tr.cells; return { prod: k[0], price: k[1], qty: k[2], loc: k[3], ship: k[4], vis: k[5], act: k[6] };
}
/** Komórka „Działanie”: pierwszy skrót (szczegóły) jako ikona-link, reszta w menu „⋯” — same linki (środkowy przycisk, Ctrl+klik działają). */
function actionsCell(items) {
  const [main, ...rest] = items.filter(Boolean);
  const link = (a, cls) => el('a', { href: a.href || '#', class: cls, title: a.tip || null, target: a.ext ? '_blank' : null, rel: a.ext ? 'noopener' : null,
    onclick: a.onclick ? ev => { ev.preventDefault(); a.onclick(ev); } : null }, cls === 'pl-act-main' ? [el('span', { 'aria-hidden': 'true' }, a.icon), ' ', el('span', { class: 'pl-act-txt' }, 'szczegóły')] : [el('span', { class: 'ra-ico', 'aria-hidden': 'true' }, a.icon), a.label]);
  const btn = el('button', { type: 'button', class: 'secondary small icon pl-more-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Więcej działań', title: 'Więcej działań: podgląd w sklepie, zamówienia z tym produktem, otwarcie w Selly' }, '⋯');
  const pop = el('div', { class: 'menu-pop pl-more-pop', role: 'menu', hidden: true }, rest.map(a => { const l = link(a, 'menu-item'); l.setAttribute('role', 'menuitem'); return l; }));
  let unplace = () => {};
  const close = refocus => {
    if (pop.hidden) return;
    pop.hidden = true; unplace(); unplace = () => {}; btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', onDoc, true); document.removeEventListener('keydown', onKey, true);
    if (refocus) btn.focus();
  };
  const onDoc = ev => { if (!wrap.isConnected || !wrap.contains(ev.target)) close(false); };
  const onKey = ev => { if (ev.key === 'Escape') { ev.stopPropagation(); close(true); } };
  const wrap = el('span', { class: 'menu pl-more' }, btn, pop);
  btn.addEventListener('click', () => {
    if (!pop.hidden) return close(true);
    pop.hidden = false; btn.setAttribute('aria-expanded', 'true');
    unplace = placePop(btn, pop, () => close(false));
    document.addEventListener('mousedown', onDoc, true); document.addEventListener('keydown', onKey, true);
  });
  pop.addEventListener('click', () => close(false));
  return el('div', { class: 'pl-actc' }, link(main, 'pl-act-main'), rest.length ? wrap : null);
}
function openProduct(id) { S.listHash = location.hash; go('/produkty/' + encodeURIComponent(id)); }

// ─── Eksport ────────────────────────────────────────────────────────────────

const whName = id => { const w = S.facets && S.facets.warehouses && S.facets.warehouses.find(x => String(x.id) === String(id)); return w ? (w.name || 'Magazyn #' + id) : (id ? 'Magazyn #' + id : ''); };

async function exportAll(kind) {
  try {
    let whs = [];
    const { rows, total } = await fetchAllRows(async page => { const d = await api('products:list', listParams(S.lv.state, { page, pageSize: 200 })); if (d.warehouses) whs = d.warehouses; return d; }, EXPORT_MAX, 'produkty');
    const dateOf = ms => (ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : '');
    const t = {
      file: 'produkty', sheet: 'Produkty',
      columns: [{ header: 'ID', type: 'text' }, { header: 'Nazwa', type: 'text' }, { header: 'Kod', type: 'text' }, { header: 'Symbol', type: 'text' }, { header: 'EAN', type: 'text' },
        { header: 'Kategoria', type: 'text' }, { header: 'Producent', type: 'text' }, { header: 'Cena (zł)', type: 'number' }, { header: 'Stan (suma)', type: 'number' },
        { header: 'Magazyn domyślny', type: 'text' }, { header: 'Lokalizacja magazynowa', type: 'text' }, { header: 'Waga (kg)', type: 'number' }, { header: 'Długość (cm)', type: 'number' }, { header: 'Szerokość (cm)', type: 'number' }, { header: 'Wysokość (cm)', type: 'number' }, { header: 'Dostępność', type: 'text' }, { header: 'Widoczny', type: 'center' },
        ...whs.map(w => ({ header: 'Stan: ' + (w.name || 'Magazyn #' + w.id), type: 'number' })), { header: 'Stany magazynów z (odświeżane w tle)', type: 'text' }],
      rows: rows.map(r => [r.id, r.name || '', r.code || '', r.symbol || '', r.ean || '', r.categoryName || r.categoryId || '', r.producerName || r.producerId || '', r.price == null ? '' : Number(r.price), r.qty == null ? '' : Number(r.qty),
        whName(r.whId), r.location || '', ...[r.weight, r.length, r.width, r.height].map(v => (Number(v) > 0 ? Number(v) : '')), r.availability || '', Number(r.visible) ? 'tak' : 'nie',
        ...whs.map(w => (r.stockWh && r.stockWh[w.id] != null ? Number(r.stockWh[w.id]) : '')), dateOf(r.stockMs)]),
    };
    if (kind === 'xlsx') downloadXlsx(t, ''); else downloadCsv(tableMatrix(t), t.file, '');
    if (total > EXPORT_MAX) flash('', 'Plik zawiera pierwsze ' + EXPORT_MAX + ' z ' + total + ' produktów — zawęź filtry, aby dostać resztę');
  } catch (e) { flash('', 'Nie udało się pobrać produktów: ' + (e.message || 'błąd')); }
}

// ─── Szczegóły i widoki pomocnicze ──────────────────────────────────────────

// Karta produktu i dodawanie (#/produkty/<id>, #/produkty/nowy): panel/app/js/modules/produktKarta.js
// Ustawienia magazynów Selly (#/produkty/magazyny): panel/app/js/modules/produktMagazyny.js
// „Co nie gra” (#/produkty/co-nie-gra) i tryb magazynowy (#/produkty/tryb-magazynowy): ładowane dopiero po wejściu (osobne moduły).
// Umowa modułu widoku: export function mount(box, { query: URLSearchParams, listHash, unavailable }) → { stop(), update?(o) }.
const SUB = {
  'co-nie-gra': () => import('./produktyCoNieGra.js?v=56c844f7'),
  'tryb-magazynowy': () => import('./produktyMagazyn.js?v=56c844f7'),
  'konczy-sie': () => import('./produktyWidoki.js?v=56c844f7'),
  siatka: () => import('./produktySiatka.js?v=56c844f7'),   // „Edytuj w tabeli” (#/produkty/siatka?<parametry products:list>)
  import: () => import('./produktyImport.js?v=56c844f7'),   // „Import z pliku” (#/produkty/import): zmiany wielu produktów z CSV / Excela
};
// Parametry products:list przenoszone do siatki (ta sama allowlista czyta produktySiatka.js → Q)
const GRID_Q = ['q', 'searchIn', 'stock', 'lowBelow', 'visible', 'photo', 'categoryId', 'producerId', 'whId', 'location', 'weightFrom', 'weightTo', 'qtyFrom', 'qtyTo', 'priceFrom', 'priceTo', 'promo', 'availabilityId', 'compare', 'stockWhId', 'issue', 'compl', 'missing', 'sort', 'dir'];
function gridHref(params) {
  const p = new URLSearchParams();
  for (const k of GRID_Q) { const v = params && params[k]; if (v !== undefined && v !== null && v !== '') p.set(k, Array.isArray(v) ? v.join(',') : String(v)); }
  const q = p.toString();
  return '#/produkty/siatka' + (q ? '?' + q : '');
}
const NAV = [['', 'Lista', 'prodNavList', 'Lista produktów z filtrami, sortowaniem i edycją w tabeli'],
  ['konczy-sie', 'Kończy się', 'prodNavRunway', 'Na ile dni starczy towaru przy dotychczasowej sprzedaży (z 7 lub 14 dni) — najpilniejsze na górze, z eksportem'],
  ['co-nie-gra', 'Co nie gra', 'prodNavIssues', 'Dane do poprawienia: braki (waga, wymiary, lokalizacja, EAN, zdjęcie…) i różnice względem tego samego produktu z poprzedniego roku'],
  ['tryb-magazynowy', 'Tryb magazynowy', 'prodNavWm', 'Praca z telefonem lub tabletem w magazynie: szybkie wyszukiwanie i skanowanie EAN, duże pola, poprawianie lokalizacji, wagi, wymiarów i stanu produkt po produkcie']];
function paintNav(id) {
  const show = !id || !!SUB[id];
  S.nav.hidden = !show;
  if (!show) return;
  S.nav.replaceChildren(...NAV.map(([key, label, nid, tip]) => el('a', { href: key ? '#/produkty/' + key : (S.listHash || '#/produkty'), id: nid, title: tip, 'aria-current': key === (id || '') ? 'page' : null }, label)));
}
function stopSub() { if (S.sub && S.sub.stop) { try { S.sub.stop(); } catch (e) { /* ekran już zdjęty */ } } S.sub = null; S.subId = ''; }
function renderSub(id) {
  const seq = ++S.routeSeq, o = { query: (S.route.query && S.route.query.get ? S.route.query : new URLSearchParams()), listHash: S.listHash, unavailable: unavailableBox };
  closeProductCard();
  if (S.subId === id && S.sub && S.sub.update) { S.sub.update(o); return; }   // ten sam ekran, inne parametry adresu: bez przebudowy
  stopSub();
  S.detailBox.replaceChildren(el('div', { class: 'card' }, loadingBox('Wczytuję…')));
  SUB[id]().then(m => { if (seq !== S.routeSeq) return; S.subId = id; S.sub = m.mount(S.detailBox, o) || null; },
    () => { if (seq === S.routeSeq) S.detailBox.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error', role: 'alert' }, 'Nie udało się wczytać tego widoku — sprawdź połączenie. ',
      el('button', { type: 'button', class: 'secondary', onclick: () => renderSub(id) }, 'Spróbuj ponownie')))); });
}
function renderDetail(id) {
  if (SUB[id]) return renderSub(id);
  stopSub();
  if (id === 'magazyny') { closeProductCard(); return warehousesScreen(S.detailBox, { listHash: S.listHash, unavailable: unavailableBox }); }
  return renderProductCard(S.detailBox, id, { listHash: S.listHash, unavailable: unavailableBox, tab: (S.route.query && S.route.query.get && S.route.query.get('tab')) || '',
    step: (S.route.query && S.route.query.get && S.route.query.get('krok')) || '', order: listOrder() });
}

// ─── Trasa ──────────────────────────────────────────────────────────────────

function mountRoute() {
  const route = S.route;
  if (!S.lv) buildList();
  registerListKeys({ screen: 'produkty', table: 'prodTable', filters: 'prodFiltersBtn', export: 'prodExport', cols: 'prodCols', search: 'prodSearch', back: 'prodBack',
    extra: [{ keys: ['d'], label: 'D', desc: 'Karta: duplikuj produkt', id: 'prodDup' }] });
  if (route.id && SPLIT.ctl) SPLIT.ctl.leave();
  S.listBox.hidden = !!route.id; S.detailBox.hidden = !route.id;
  paintNav(route.id);
  if (route.id) { S.lv.stop(); renderDetail(route.id); return; }
  S.routeSeq++;
  stopSub();
  if (!(SPLIT.ctl && SPLIT.ctl.shown())) closeProductCard();   // podgląd obok listy zostaje przy zmianie filtrów (z ochroną niezapisanych zmian)
  S.listHash = location.hash || '#/produkty';
  S.lv.mount(route.query);
  splitSync();   // widok „lista + podgląd” (opt-in): układ i karta z ?sel=
}

export default {
  id: 'produkty',
  title: 'Produkty',
  routes: ['', '<id>'],
  mount(el0, params) {
    if (!S.root) { S.root = el0; S.nav = el('nav', { class: 'viewnav pl-nav', id: 'prodNav', 'aria-label': 'Widok produktów' }); S.detailBox = el('div'); S.detailBox.hidden = true; el0.append(S.nav, S.detailBox); }
    S.route = { id: (params && params.parts && params.parts[0]) || '', query: params && params.query };
    mountRoute();
  },
  unmount() { if (SPLIT.ctl) SPLIT.ctl.leave(); if (S.lv) S.lv.stop(); S.routeSeq++; stopSub(); closeProductCard(); },
};
