// Moduł „Magazyny”. Źródłem prawdy o stanach jest Selly: „Stany” pokazują stany Selly w każdym magazynie (kopia Workera odświeżana w tle —
// oglądanie nie odpytuje Selly), „Zmień stan” zapisuje w Selly (products:setStock / products:stockAdd — ta sama ścieżka co karta produktu,
// z podglądem „było → będzie” na stanie odczytanym na żywo: mag:sellyLive). Magazyn SpeedMail prowadzi moduł „Wysyłka SpeedMail” (#/speedmail).
// Ewidencja fizyczna panelu (mag:init / mag:moves: porównanie z Selly, inwentaryzacja, do rozliczenia, ruchy, historia) jest OPCJONALNA
// — osobna sekcja #/magazyny/ewidencja; nie zmienia stanów w Selly.
// Trasy: #/magazyny/stany, #/magazyny/zmiana[?p=<id>], #/magazyny/ewidencja, #/magazyny/spis[?d=RRRR-MM-DD] (spis z natury — administrator), #/magazyny/{porownanie,inwentaryzacja,rozliczenie,ruch,historia,start};
// dawne #/magazyny/speedmail → #/speedmail.
import { $, el, loadingBox, plural, store, flash, norm, dateInput, filterSection } from '../core/ui.js?v=5199cdb5';
import { api, ctx } from '../core/client.js?v=5199cdb5';
import { listView } from '../core/listView.js?v=5199cdb5';
import { go } from '../core/router.js?v=5199cdb5';

export const TEMPLATE = `<div id="modMag"><nav class="viewnav wh-views" aria-label="Widok magazynów" id="magnav"></nav><div id="magBody"></div></div>`;

export const mag = {
  data: null, loading: false, view: 'stany', err: '',
  hideEmpty: false, query: null, lvs: {},   // lvs: listy widoków Stany / Porównanie / Historia (core/listView.js); query: parametry adresu bieżącej trasy
  sel: new Map(),                      // „Do rozliczenia”: klucz pozycji → { on, wh }
  form: { type: 'przyjecie', product: '', qty: '', from: '', to: '', note: '' },
  inv: { wh: '', counts: {}, paste: '', unmatched: [], startDate: '' },
  ss: null, ssErr: '',                 // stany wg Selly per magazyn (mag:sellyStock; null = niedostępne)
  showSellyWh: false,                  // porównanie: pokaż pod stanem z ewidencji stan wg Selly
  pv: null, pvErr: '', pvLoading: false, pvConfirm: false, pvOp: '',   // ewidencja: wszystkie magazyny wg Selly (#/magazyny/start)
  rf: null,                            // uzupełnianie stanów z Selly: { running, stop, checked, remaining, msg }
  chg: { type: 'przyjecie', product: '', qty: '', from: '', to: '', plan: null, err: '', busy: false, result: null },   // „Zmień stan” (zapis w Selly)
};
export const MAG_VIEWS = [
  ['stany', 'Stany', 'Ile sztuk każdego produktu jest w każdym magazynie wg Selly'],
  ['zmiana', 'Zmień stan', 'Przyjęcie, przesunięcie między magazynami albo poprawka stanu — zapis od razu w Selly, z podglądem „było → będzie”'],
  ['ewidencja', 'Ewidencja fizyczna (opcjonalnie)', 'Dla chętnych: własne liczenie towaru w panelu i porównanie z Selly. Nie zmienia stanów w Selly'],
  ['spis', 'Spis z natury', 'Stan na wybrany dzień (np. 31 grudnia) z ewidencji panelu, wyceniony kosztem zakupu — CSV i arkusz do podpisu komisji. Tylko administrator'],
];
const ADMIN_VIEWS = new Set(['spis']);   // zakładki tylko dla administratora (serwer i tak odmawia: mag:stocktake → ADMIN)
const isAdmin = () => !!(ctx.boot && ctx.boot.isAdmin);
// Wspólny pasek zakładek Magazynów i Wysyłki SpeedMail (nav.viewnav.wh-views — CSS: speedmail.css). Link do innego ekranu nie udaje zakładki:
// stoi osobno, na końcu paska (.wh-aside).
export const SM_LINK = ['#/speedmail', 'Wysyłka SpeedMail →', 'Osobny ekran: przekazywanie zamówień do SpeedMail i stan towaru w SpeedMail'];
export const LEDGER_VIEWS = [
  ['porownanie', 'Porównanie z Selly', 'Stan z ewidencji panelu (policzony i zapisany w panelu) obok stanu w Selly, z różnicą'],
  ['inwentaryzacja', 'Inwentaryzacja', 'Policz towar w magazynie i wpisz, ile faktycznie jest — panel sam wyliczy korekty w ewidencji'],
  ['rozliczenie', 'Do rozliczenia', 'Wysłane zamówienia, z których w ewidencji jeszcze nie zapisano wydania towaru'],
  ['ruch', 'Ruch w ewidencji', 'Przyjęcie, przesunięcie albo korekta zapisane tylko w ewidencji panelu (Selly bez zmian)'],
  ['historia', 'Historia', 'Ostatnie ruchy w ewidencji (przyjęcia, przesunięcia, wydania, korekty)'],
];
export const LEDGER_KEYS = new Set([...LEDGER_VIEWS.map(v => v[0]), 'start']);
export const MOVE_NAMES = { przyjecie: 'Przyjęcie', przesuniecie: 'Przesunięcie', wydanie: 'Wydanie', korekta: 'Korekta' };
export const MOVE_TIPS = {
  przyjecie: 'Towar dotarł do magazynu (np. dostawa, produkcja) — stan wybranego magazynu rośnie',
  przesuniecie: 'Towar przenosisz z jednego magazynu do drugiego — razem nic się nie zmienia',
  korekta: 'Ręczna poprawka stanu jednego magazynu (np. zgubiony lub znaleziony towar): + dodaje, − odejmuje',
};

export const nf = n => (n == null || n === '' ? '—' : String(Math.round(n * 1000) / 1000).replace('.', ','));
export const whName = id => { const w = mag.data && mag.data.warehouses.find(x => x.id === id); return w ? w.name : (id || ''); };
export const prodLabel = p => p.name + (p.code ? ' · ' + p.code : '');
export const isPartial = () => !(mag.data && mag.data.startMs);
export const magDate = ms => (ms ? new Date(ms).toLocaleDateString('pl-PL') : '—');
export const magKey = it => it.orderId + '|' + it.productOrderId;
export const magTime = ms => (ms ? new Date(ms).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const isSm = w => /speed\s*mail/i.test(norm(w && w.name));
export const LEDGER_TIP = 'Ewidencja fizyczna to Twoje własne liczenie towaru w panelu: pokazuje, gdzie to, co faktycznie leży na półce, nie zgadza się z Selly. Stanów w Selly nie zmienia.';
export const SM_TIP = 'Stan magazynu SpeedMail w Selly nie mówi, co faktycznie leży w SpeedMail (Selly nie wie, kto pakuje) — towar w SpeedMail śledzi moduł „Wysyłka SpeedMail”.';
export const STALE_TIP = 'Stan z wcześniejszego sprawdzenia — produkt zmienił się albo był zamówiony później. Odświeży się sam w tle (albo „Uzupełnij z Selly”).';
export const UNKNOWN_TIP = 'Selly jeszcze nie sprawdzone dla tego produktu — panel uzupełnia stany magazynów w tle, kilka produktów na minutę.';

/** Stany wg Selly produktu: undefined = funkcja niedostępna (np. serwer zapasowy), null = jeszcze nie sprawdzony, { wh, ms, stale }. */
export const sellyOf = p => (mag.ss && mag.ss.stock ? mag.ss.stock[p.id] || null : undefined);
export const sellyWhQty = (s, wid) => (s && s.wh && s.wh[wid] != null ? Number(s.wh[wid]) : 0);

export async function magLoadSelly() {
  try {
    const r = await api('mag:sellyStock', {});
    mag.ss = r && r.stock ? r : null; mag.ssErr = '';
  } catch (e) { mag.ss = null; mag.ssErr = e.message || 'błąd'; }
}

export async function magLoad(extra) {
  mag.loading = true; mag.err = '';
  magRender();
  try {
    const ids = store('osa-mag-shipped');
    const p = Object.assign({}, extra);
    if (Array.isArray(ids)) p.shippedStatusIds = ids;
    const sel = magLoadSelly();   // równolegle; błąd nie blokuje widoku
    mag.data = Object.assign({ warehouses: [], products: [], pending: [], moves: [], statuses: [] }, await api('mag:init', p));   // brakujące listy = puste
    await sel;
    const keys = new Set(mag.data.pending.map(magKey));
    for (const k of [...mag.sel.keys()]) if (!keys.has(k)) mag.sel.delete(k);
    if (!mag.inv.wh && mag.data.warehouses.length) mag.inv.wh = (mag.data.warehouses.find(w => w.isDefault) || mag.data.warehouses[0]).id;
  } catch (e) { mag.err = e.message || 'Nie udało się pobrać danych magazynów.'; }
  mag.loading = false;
  magRender();
}

/** Zapis ruchów ewidencji → toast, odświeżenie danych. Zwraca true przy sukcesie; błąd (np. walidacji backendu) pokazuje w msgBox. */
export async function magSave(moves, msgBox, btn, startMs) {
  msgBox.replaceChildren();
  if (btn) btn.disabled = true;
  try {
    const params = { moves };
    if (startMs != null) params.startMs = startMs;
    const r = await api('mag:moves', params);
    flash('', 'Zapisano w ewidencji: ' + r.saved + (r.skipped ? ' (pominięto ' + r.skipped + ' — już rozliczone)' : ''));
    await magLoad();
    return true;
  } catch (e) {
    msgBox.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, e.message));
    if (btn) btn.disabled = false;
    return false;
  }
}

export const prodCell = p => [el('div', { class: 'cell-name' }, p.name), p.code ? el('div', { class: 'muted small' }, p.code) : null];

// ── Stany (wg Selly) ─────────────────────────────────────────
export const unknownCell = () => el('span', { class: 'muted tip', title: UNKNOWN_TIP }, '?');
/** Komórka stanu wg Selly w magazynie: ? = nieznany, ≈ = starsze dane, ujemny wyróżniony. */
export function sellyCell(s, wid) {
  if (s === undefined) return el('span', { class: 'muted' }, '—');
  if (!s) return unknownCell();
  const x = sellyWhQty(s, wid);
  if (x < 0) return el('span', { class: 'diffbad tip', title: 'Stan ujemny w Selly' }, nf(x));
  return s.stale ? el('span', { class: 'tip', title: STALE_TIP }, '≈ ' + nf(x)) : nf(x);
}

/** Lista widoku (Stany / Porównanie / Historia) przeżywa przerysowania widoku: nowa dopiero po nowych danych (mag.data / mag.ss). */
export function magLv(view, make) {
  const c = mag.lvs[view];
  if (c && c.data === mag.data && c.ss === mag.ss) return c.lv;
  const lv = make();
  mag.lvs[view] = { data: mag.data, ss: mag.ss, lv };
  return lv;
}
export const PRODUCTS_NOUN = ['produkt', 'produkty', 'produktów'];
export const PRODUCT_SEARCH = { fields: [{ key: 'name', label: 'nazwa', tip: 'Nazwa produktu', value: p => p.name }, { key: 'code', label: 'kod', tip: 'Kod producenta produktu', value: p => p.code }], placeholder: 'Szukaj po nazwie lub kodzie…', label: 'Szukaj produktu', tip: 'Szuka w nazwie i kodzie produktu' };
export const SIZES = [50, 100, 200, 500];

export function magCoverage() {
  const ss = mag.ss;
  if (!ss || !ss.stock) return el('div', { class: 'notice warn', id: 'magSellyCov' }, 'Stany magazynów wg Selly są chwilowo niedostępne' + (mag.ssErr ? ' (' + mag.ssErr + ')' : '') + '. Widać tylko stan łączny z Selly.');
  const left = ss.total - ss.known;
  const mins = left > 0 ? Math.ceil(left / Math.max(1, ss.perMin || 5)) : 0;
  return el('div', { id: 'magSellyCov', style: 'margin-top:8px' },
    el('div', { class: 'small' },
      el('span', { class: 'tip', title: 'Selly podaje stany magazynów osobno dla każdego produktu, więc panel sprawdza je w tle i trzyma kopię — oglądanie tej strony nie obciąża Selly' },
        'Stany magazynów znane dla ' + ss.known + ' z ' + ss.total + ' ' + plural(ss.total, 'produktu', 'produktów', 'produktów')),
      left ? ' · reszta uzupełni się sama w ok. ' + (mins < 60 ? mins + ' min' : Math.ceil(mins / 60) + ' godz.') : '',
      ss.stale ? [' · ', el('span', { class: 'tip', title: STALE_TIP }, plural(ss.stale, 'jeden ze starszymi danymi (≈)', ss.stale + ' ze starszymi danymi (≈)', ss.stale + ' ze starszymi danymi (≈)'))] : '',
      ss.oldestMs ? el('span', { class: 'muted' }, ' · dane z ' + (magTime(ss.oldestMs) === magTime(ss.newestMs) ? magTime(ss.newestMs) : magTime(ss.oldestMs) + ' – ' + magTime(ss.newestMs))) : ''),
    left ? el('progress', { max: String(ss.total), value: String(ss.known), 'aria-label': 'Sprawdzone stany magazynów' }) : null,
    left + ss.stale ? magRefreshBox(left + ss.stale, async () => { await magLoadSelly(); magRender(); }) : null);
}

/** „Uzupełnij z Selly”: porcje mag:sellyRefresh po kolei (z przerwami, gdy minuta Selly jest zajęta); można przerwać i wznowić. */
export function magRefreshBox(needed, onDone) {
  const status = el('span', { class: 'muted small', id: 'magRefreshStatus', role: 'status' });
  const btn = el('button', { type: 'button', class: 'secondary', id: 'magRefreshGo',
    title: 'Sprawdza teraz w Selly stany produktów nieznanych i ze starszymi danymi: jedno zapytanie na produkt, porcjami i z przerwami, żeby nie zużyć limitu Selly. Można przerwać i wznowić później.' });
  const paint = () => {
    const rf = mag.rf;
    if (rf && rf.running) { btn.textContent = 'Zatrzymaj'; status.textContent = rf.msg || ('Sprawdzam w Selly… sprawdzono ' + rf.checked + (rf.remaining != null ? ', zostało ' + rf.remaining : '')); }
    else { btn.textContent = 'Uzupełnij z Selly (' + needed + ')'; status.textContent = (rf && rf.msg) || ''; }
  };
  btn.addEventListener('click', () => {
    if (mag.rf && mag.rf.running) { mag.rf.stop = true; mag.rf.msg = 'Zatrzymuję…'; paint(); return; }
    magRunRefresh(onDone);
  });
  paint();
  mag.rfPaint = paint;
  return el('div', { class: 'toolbar', id: 'magRefresh' }, btn, status);
}

export async function magRunRefresh(onDone) {
  const rf = mag.rf = { running: true, stop: false, checked: 0, remaining: null, msg: '' };
  const paint = () => mag.rfPaint && mag.rfPaint();
  const pause = async s => { for (let t = 0; t < s * 2 && !rf.stop; t++) await new Promise(r => setTimeout(r, 500)); };
  let last = Infinity;
  paint();
  try {
    while (!rf.stop) {
      const r = await api('mag:sellyRefresh', { limit: 15 });
      if (r.paused) { rf.remaining = r.remaining; rf.msg = 'Selly ma teraz dużo zapytań — czekam ' + r.waitS + ' s i wznawiam sam…'; paint(); await pause(r.waitS); rf.msg = ''; continue; }
      rf.checked += r.checked || 0; rf.remaining = r.remaining; paint();
      if (!r.remaining || r.remaining >= last || !r.checked) break;
      last = r.remaining;
    }
    rf.msg = rf.stop ? 'Przerwano po sprawdzeniu ' + rf.checked + ' — możesz wznowić w każdej chwili.'
      : rf.remaining ? 'Sprawdzono ' + rf.checked + '; ' + rf.remaining + ' nie udało się teraz sprawdzić — panel spróbuje sam w tle.' : 'Gotowe — sprawdzono ' + rf.checked + '.';
  } catch (e) { rf.msg = 'Nie udało się: ' + (e.message || 'błąd'); }
  rf.running = false;
  await onDone();
  paint();
}

// ── Do rozliczenia ─────────────────────────────────────────────────────────
/** Magazyny wg Selly przeliczone na id naszych magazynów (backend może podać id albo nazwę). */


// Drugorzędne widoki (zmiana stanu, ewidencja) ładowane leniwie — jak w Raporcie licencji.
const VIEW_MOD = { spis: 'Spis', zmiana: 'Zmiana', porownanie: 'Ewidencja', rozliczenie: 'Ewidencja', ruch: 'Ewidencja', inwentaryzacja: 'Inwent', start: 'Inwent', historia: 'Inwent' };
const VIEW_FN = { spis: 'magSpis', zmiana: 'magZmiana', porownanie: 'magPorownanie', rozliczenie: 'magRozliczenie', ruch: 'magRuch', inwentaryzacja: 'magInwent', start: 'magStart', historia: 'magHistoria' };
const mods = {}, modPs = {};
const LOADERS = { Spis: () => import('./magazynySpis.js?v=5199cdb5'), Zmiana: () => import('./magazynyZmiana.js?v=5199cdb5'), Ewidencja: () => import('./magazynyEwidencja.js?v=5199cdb5'), Inwent: () => import('./magazynyInwent.js?v=5199cdb5') };
const loadMod = name => modPs[name] || (modPs[name] = LOADERS[name]().then(m => (mods[name] = m)).catch(e => { modPs[name] = null; throw e; }));

export function findProduct(text) {
  const t = norm(text.trim()); if (!t) return null;
  const ps = mag.data.products;
  return ps.find(p => norm(prodLabel(p)) === t) || ps.find(p => p.code && norm(p.code) === t) || ps.find(p => norm(p.name) === t) || null;
}

export function magRender() {
  const root = $('magBody'), nav = $('magnav');
  if (!root) return;
  const inLedger = LEDGER_KEYS.has(mag.view) || mag.view === 'ewidencja';
  nav.replaceChildren(...MAG_VIEWS.filter(([k]) => !ADMIN_VIEWS.has(k) || isAdmin()).map(([k, label, tip]) => el('a', { href: '#/magazyny/' + k,
    'aria-current': mag.view === k || (k === 'ewidencja' && inLedger) ? 'page' : null, title: tip }, label)),
  el('a', { class: 'wh-aside', href: SM_LINK[0], title: SM_LINK[2] }, SM_LINK[1]));
  if (mag.loading && !mag.data) { root.replaceChildren(el('div', { class: 'card' }, loadingBox('Pobieram stany magazynów…', { variant: 'table' }))); return; }
  if (!mag.data) {
    root.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error' }, el('div', { class: 'mg-err-text' }, 'Nie udało się otworzyć magazynów: ' + mag.err), el('div', { class: 'mg-err-hint' }, 'Stany w Selly są bezpieczne — to tylko podgląd. Spróbuj ponownie za chwilę.'), el('div', { class: 'mg-err-act' }, el('button', { type: 'button', class: 'secondary', onclick: () => magLoad() }, 'Spróbuj ponownie')))));
    return;
  }
  const need = VIEW_MOD[mag.view];
  if (need && !mods[need]) {   // moduł widoku jeszcze nie załadowany: ładuj i przerysuj (raz)
    root.replaceChildren(el('div', { class: 'card' }, loadingBox('Ładuję widok…', { variant: 'table' })));
    loadMod(need).then(() => magRender(), e => root.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Nie udało się załadować widoku: ' + (e.message || 'błąd')))));
    return;
  }
  const v = need ? mods[need][VIEW_FN[mag.view]] : { stany: magStany, ewidencja: magEwidencja }[mag.view];
  const parts = [];
  if (mag.err) parts.push(el('div', { class: 'notice error' }, mag.err));
  if (inLedger) parts.push(magLedgerNav());
  if (isPartial() && ['porownanie', 'rozliczenie', 'historia'].includes(mag.view)) parts.push(magLedgerOff());
  else parts.push(v());
  root.replaceChildren(...parts);
}

/** Podnawigacja ewidencji fizycznej (linki). */
function magLedgerNav() {
  return el('nav', { class: 'viewnav wh-views wh-sub', id: 'magLedgerNav', 'aria-label': 'Ewidencja fizyczna' }, LEDGER_VIEWS.map(([k, label, tip]) => {
    const cnt = k === 'rozliczenie' && !isPartial() ? ' (' + mag.data.pending.length + ')' : '';
    return el('a', { href: '#/magazyny/' + k, 'aria-current': mag.view === k ? 'page' : null, title: tip + (cnt ? '\n\nLiczba w nawiasie = pozycje zamówień czekające na rozliczenie' : '') }, label + cnt);
  }));
}

/** Ewidencja fizyczna nie jest prowadzona — jak ją zacząć (opcjonalnie). */
function magLedgerOff() {
  return el('div', { class: 'card', id: 'magLedgerOff' }, el('div', { class: 'empty' },
    el('p', null, el('strong', null, 'Ewidencja fizyczna nie jest prowadzona')),
    el('p', null, 'To opcja dla chętnych — stany magazynów są w Selly (zakładka „Stany”). Jeśli chcesz porównywać z Selly to, co policzysz na półkach, zacznij od inwentaryzacji.'),
    magLedgerLinks()));
}
function magLedgerLinks() {
  return el('div', { class: 'row' },
    el('a', { class: 'btn-secondary', href: '#/magazyny/inwentaryzacja', id: 'magManualLink', title: 'Policz towar w magazynie i wpisz ilości (formularz można wypełnić stanami z Selly i poprawić różnice)' }, 'Policz towar (inwentaryzacja)'),
    el('a', { class: 'btn-secondary', href: '#/magazyny/start', id: 'magAllFromSelly', title: 'Wypełnia liczenie wszystkich magazynów naraz stanami z Selly (z podglądem) — gdy wiesz, że na półkach jest tyle, ile w Selly' }, 'Wszystkie magazyny wg Selly…'));
}

function magEwidencja() {
  const d = mag.data;
  return el('div', { class: 'card', id: 'magEwidencja' },
    el('h2', null, 'Ewidencja fizyczna (opcjonalnie)'),
    el('p', null, LEDGER_TIP),
    el('p', { class: 'muted small' }, 'Stany, które widzi sklep, są zawsze w Selly — zmieniaj je w zakładce „Zmień stan”. Towar w SpeedMail śledzi ', el('a', { href: '#/speedmail' }, 'Wysyłka SpeedMail'), '.'),
    isPartial() ? magLedgerLinks()
      : [el('p', null, 'Ewidencja prowadzona od ' + magDate(d.startMs) + '. Do rozliczenia: ' + d.pending.length + ' ' + plural(d.pending.length, 'pozycja', 'pozycje', 'pozycji') + '.'),
        el('div', { class: 'row' }, el('a', { class: 'btn-secondary', href: '#/magazyny/porownanie' }, 'Porównanie z Selly'), el('a', { class: 'btn-secondary', href: '#/magazyny/inwentaryzacja' }, 'Inwentaryzacja'))]);
}



function magStany() {
  const d = mag.data, sm = d.warehouses.find(isSm);
  const whEmpty = w => !d.products.some(p => sellyWhQty(sellyOf(p), w.id) !== 0);
  const hide = el('input', { type: 'checkbox', id: 'magHideEmpty', checked: mag.hideEmpty, onchange: ev => { mag.hideEmpty = ev.target.checked; lv.render(); } });
  const lv = magLv('stany', () => listView({
    id: 'magSt', route: '/magazyny/stany', noun: PRODUCTS_NOUN, search: PRODUCT_SEARCH, sizes: SIZES, defaultSize: 100, sizeStore: 'osa-mag-size',
    columns: [
      { key: 'name', label: 'Produkt', sort: true, tip: 'Nazwa produktu i jego kod', value: p => p.name, cell: prodCell },
      ...d.warehouses.map(w => ({ key: 'wh:' + w.id, wh: w, label: w.name + (isSm(w) ? ' *' : ''), sort: true, num: true,
        tip: 'Ile sztuk jest w magazynie „' + w.name + '” wg Selly (z ostatniego sprawdzenia). ? = jeszcze nie sprawdzone, ≈ = starsze dane' + (isSm(w) ? '\n\n* ' + SM_TIP : ''),
        value: p => { const s = sellyOf(p); return s ? sellyWhQty(s, w.id) : null; }, cell: p => sellyCell(sellyOf(p), w.id) })),
      { key: 'selly', label: 'Razem', sort: true, num: true, tip: 'Stan produktu wg Selly łącznie (wszystkie magazyny) — z listy produktów, aktualizowany na bieżąco', value: p => p.selly, cell: p => el('strong', null, nf(p.selly)) },
      { key: 'act', label: '', tip: 'Zmień stan tego produktu w Selly',
        cell: p => el('a', { href: '#/magazyny/zmiana?p=' + encodeURIComponent(p.id), class: 'btn-quiet small', title: 'Przyjęcie, przesunięcie albo poprawka stanu „' + p.name + '” — zapis w Selly z podglądem' }, 'Zmień') },
    ],
    defaultSort: { key: 'name', dir: 'asc' }, local: { searchFields: p => [p.name, p.code] }, load: () => ({ rows: mag.data.products }),
    hideCol: c => !!(mag.hideEmpty && c.wh && whEmpty(c.wh)),
    empty: 'Brak produktów w kopii panelu — pojawią się po najbliższej synchronizacji z Selly.', emptyFiltered: 'Żaden produkt nie pasuje do wyszukiwania — zmień lub wyczyść wyszukiwanie.',
    actions: [el('a', { class: 'btn-secondary', href: '#/magazyny/zmiana', title: 'Przyjęcie, przesunięcie między magazynami albo poprawka stanu — zapis w Selly z podglądem' }, 'Zmień stan'),
      el('button', { type: 'button', class: 'secondary', title: 'Pobierz ponownie kopię stanów z panelu (bez obciążania Selly)', onclick: () => magLoad() }, '↻ Odśwież')],
    above: () => [d.stockError ? el('div', { class: 'notice warn' }, 'Nie udało się pobrać stanów z Selly: ' + d.stockError) : null, magCoverage()],
    panelNodes: [filterSection('Ustawienia zaawansowane', el('label', { title: 'Chowa kolumny magazynów, w których wszystkie produkty mają stan 0 (kolumna „Razem” nadal liczy wszystkie magazyny)' }, hide, 'Ukryj magazyny, w których wszędzie jest 0'), { fold: true })],
  }));
  hide.checked = mag.hideEmpty;
  lv.mount(mag.query);
  // Objaśnienie znaków w komórkach — widoczne bez najeżdżania (telefon, osoby nietechniczne); szczegóły zostają w podpowiedziach
  const legend = el('p', { class: 'muted small mg-legend', id: 'magLegend' }, el('span', null, 'Znaki w tabeli:'),
    el('span', { class: 'tip', title: UNKNOWN_TIP }, el('b', null, '?'), ' — stan jeszcze niesprawdzony w Selly'),
    el('span', { class: 'tip', title: STALE_TIP }, el('b', null, '≈'), ' — starsze dane, odświeżą się same'),
    el('span', { class: 'tip', title: 'Selly pokazuje stan poniżej zera — sprzedano więcej, niż było na stanie. Popraw go przyciskiem „Zmień”.' }, el('b', { class: 'diffbad' }, '−1'), ' — stan ujemny, do poprawienia'));
  return el('div', null, lv.node, legend,
    sm ? el('p', { class: 'muted small', id: 'magSmNote' }, '* ' + sm.name + ': stan w Selly nie mówi, co faktycznie leży w SpeedMail — to śledzi ', el('a', { href: '#/speedmail' }, 'Wysyłka SpeedMail'), '.') : null);
}

// ── Porównanie ewidencji fizycznej z Selly ───────────────────────────────

let root = null;
const VIEW_KEYS = new Set([...MAG_VIEWS.map(v => v[0]).filter(k => k !== 'wysylka'), ...LEDGER_KEYS]);   // start = ewidencja: wszystkie magazyny wg Selly (bez zakładki)


export default {
  id: 'magazyny',
  title: 'Magazyny',
  routes: [...VIEW_KEYS],
  mount(el, params) {
    if (!root) { root = el; el.innerHTML = TEMPLATE; }
    const v = params && params.view;
    if (v === 'speedmail' || v === 'wysylka') { go('/speedmail', { replace: true }); return; }   // dawny adres wysyłki SpeedMail
    if (!VIEW_KEYS.has(v)) { go('/magazyny/' + mag.view, { replace: true }); return; } // brak/nieznany podwidok → ostatni
    if (v === 'start' && mag.view !== 'start') { mag.pv = null; mag.pvErr = ''; mag.pvConfirm = false; }   // świeży podgląd przy każdym wejściu
    if (v === 'zmiana' && params.query && params.query.get('p')) { mag.chgPid = params.query.get('p'); mag.chg.plan = null; mag.chg.result = null; mag.chg.err = ''; }   // „Zmień” przy produkcie
    mag.view = v; mag.query = (params && params.query) || null;
    if (!mag.data && !mag.loading) magLoad(); else magRender();
    // Zapisy „Zmień stan” czekające w kolejce (np. po zamknięciu strony bez zasięgu): wznowienie przy każdym wejściu do Magazynów.
    // Plik widoku ładowany tylko wtedy, gdy kolejka coś zawiera — zwykłe otwarcie ekranu nie dokłada żądań.
    if (!mods.Zmiana) { let raw = ''; try { raw = localStorage.getItem('osa-mag-queue') || ''; } catch (e) { /* bez magazynu */ }
      if (raw.length > 2) loadMod('Zmiana').then(m => m.magQueue(), () => {}); }
  },
  unmount() { /* stan i DOM zostają — kontener jest tylko ukrywany */ },
};
