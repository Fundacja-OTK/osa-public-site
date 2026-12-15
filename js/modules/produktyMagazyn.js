// Produkty → „Tryb magazynowy” (#/produkty/tryb-magazynowy): praca z telefonem / tabletem / laptopem przy regale.
// Szybkie wyszukiwanie (nazwa, kod, EAN, ID; skan kamerą przez BarcodeDetector, jeśli przeglądarka go ma), duże pola do poprawy lokalizacji,
// wagi, wymiarów, EAN i stanu, „Zapisz i następny” jednym ruchem. Zapisy idą przez kolejkę (core/saveQueue.js): odporną na słaby zasięg,
// z ponawianiem tym samym opId i wyraźnym stanem „Nie zapisano”. Wpisane wartości są w szkicu (sessionStorage) — przeładowanie ich nie gubi.
// Tryby: „Szukaj / skanuj” (?q=), „Regał” (?tryb=regal&lok=H), „Braki” (?tryb=braki&brak=loc|weight|dims|ean); bieżący produkt: &id=.
// Backend: products:list (q / location / missing, sort 'loc'), products:update (pola + opId), products:setStock (stan w jednym magazynie + opId).
import { el, flash, thumb, loadingBox, emptyState, segmented, toggleSwitch, isUnavailable } from '../core/ui.js?v=51d44ce4';
import { api, canWriteSection } from '../core/client.js?v=51d44ce4';
import { dirtyTracker, normValue } from '../core/dirty.js?v=51d44ce4';
import { addLeaveGuard } from '../core/router.js?v=51d44ce4';
import { registerListKeys } from '../core/shortcuts.js?v=51d44ce4';
import { createSaveQueue } from '../core/saveQueue.js?v=51d44ce4';

const HASH = '#/produkty/tryb-magazynowy';
const QKEY = 'osa-pwm-queue', DKEY = 'osa-pwm-draft:', RKEY = 'osa-pwm-recent';
const PAGE = 200;
const MODES = [
  ['szukaj', 'Szukaj / skanuj', 'Znajdź produkt po nazwie, kodzie, EAN albo ID — wpisz, zeskanuj kamerą albo użyj czytnika kodów'],
  ['regal', 'Regał', 'Produkty z jednego regału (początek lokalizacji, np. H) — po kolei, posortowane po lokalizacji'],
  ['braki', 'Braki', 'Produkty, którym brakuje lokalizacji, wagi, wymiarów albo EAN — do uzupełnienia po kolei'],
];
const MISSING = [['loc', 'Lokalizacji', 'Produkty bez lokalizacji w magazynie'], ['weight', 'Wagi', 'Produkty bez wagi (lub z wagą 0)'],
  ['dims', 'Wymiarów', 'Produkty bez kompletu wymiarów (długość, szerokość, wysokość)'], ['ean', 'EAN', 'Produkty bez kodu EAN']];
/** Pola zapisywane przez products:update. num = liczba (przecinek i kropka), api = nazwa pola w Selly, row = nazwa w wierszu listy. */
const FIELDS = [
  { k: 'loc', api: 'warehouse_localisation', row: 'location', label: 'Lokalizacja', tip: 'Miejsce składowania w magazynie, np. regał i półka (H-3-2)' },
  { k: 'weight', api: 'weight', row: 'weight', label: 'Waga (kg)', num: true, tip: 'Waga produktu w kilogramach — z niej liczony jest koszt dostawy' },
  { k: 'length', api: 'length', row: 'length', label: 'Długość (cm)', num: true, tip: 'Długość produktu w centymetrach' },
  { k: 'width', api: 'width', row: 'width', label: 'Szerokość (cm)', num: true, tip: 'Szerokość produktu w centymetrach' },
  { k: 'height', api: 'height', row: 'height', label: 'Wysokość (cm)', num: true, tip: 'Wysokość produktu w centymetrach' },
  { k: 'ean', api: 'ean', row: 'ean', label: 'EAN', tip: 'Kod kreskowy produktu — zwykle 8 lub 13 cyfr' },
];
const BY_API = Object.fromEntries(FIELDS.map(f => [f.api, f]));
const NO_CAMERA = 'Ta przeglądarka nie skanuje kodów — wpisz kod ręcznie albo użyj czytnika';

// ─── Pamięć przeglądarki (zawsze w try — tryb prywatny / zablokowane dane) ──────────────────────────
const ssGet = k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } };
const ssSet = (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* bez szkicu */ } };
const ssDel = k => { try { sessionStorage.removeItem(k); } catch (e) { /* ok */ } };
const readJson = (k, d) => { try { const v = JSON.parse(ssGet(k) || ''); return v == null ? d : v; } catch (e) { return d; } };

// ─── Kolejka zapisu (jedna na kartę przeglądarki; działa dalej po zejściu z ekranu) ────────────────────
let Q = null, LIVE = null;
const onQ = new Set(), onSaved = new Set();
function queue() {
  if (!Q) Q = createSaveQueue({ key: QKEY,
    send: async it => { const r = await api(it.action, it.params); for (const f of onSaved) { try { f(it); } catch (e) { /* widok zamknięty */ } } return r; },
    onChange: q => { for (const f of onQ) { try { f(q); } catch (e) { /* widok zamknięty */ } } } });
  return Q;
}
// Wyjście z ekranu / strony: pytamy tylko o to, co mogłoby przepaść (niezapisane pola; zapisy, które nie poszły z powodu braku zasięgu)
addLeaveGuard(hash => {
  if (!LIVE || String(hash || '').startsWith(HASH)) return null;
  const d = LIVE.dirtyCount(), n = Q ? Q.pending().filter(i => i.state === 'retry').length : 0;
  if (!d && !n) return null;
  return (d ? 'Masz niezapisane zmiany w polach produktu (zostaną w szkicu do końca sesji). ' : '') +
    (n ? 'Zapisy czekające na zasięg (' + n + ') są bezpieczne w kolejce — wyślą się po powrocie zasięgu, a po zamknięciu strony — po ponownym otwarciu Trybu magazynowego.' : '');
});
if (typeof window !== 'undefined') window.addEventListener('beforeunload', ev => {
  if ((LIVE && LIVE.dirtyCount()) || (Q && Q.pending().length)) { ev.preventDefault(); ev.returnValue = ''; }
});

// ─── Pomocnicze ────────────────────────────────────────────────────────────────────────────────
const str = v => (v == null ? '' : String(v).trim());
const n0 = v => (Number(v) ? String(Number(v)) : '');     // 0 / brak w Selly = „nie ustawiono”
const num = s => Number(String(s).trim().replace(/\s+/g, '').replace(',', '.'));
const okNum = s => { const t = String(s).trim(); if (t === '') return true; const n = num(t); return isFinite(n) && n >= 0; };
const isEan = s => /^\d{8,14}$/.test(s);
const baseOf = (f, r) => (f.k === 'loc' ? str(r.location) : f.k === 'ean' ? str(r.ean) : n0(r[f.row]));
const stockBaseOf = r => (r.stockWh == null || r.stockWh === '' ? '' : String(Number(r.stockWh)));
const pid = r => String(r.id);
const scanSupported = () => typeof window !== 'undefined' && 'BarcodeDetector' in window && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
/** Wiersz z naniesionymi zapisami czekającymi w kolejce (żeby karta i lista od razu pokazywały nowe wartości, a odrzucone wracały do starych). */
function applyItem(row, it) {
  if (!it || it.id !== pid(row)) return row;
  if (it.action === 'products:update') for (const [a, v] of Object.entries((it.params && it.params.fields) || {})) { const f = BY_API[a]; if (f) row[f.row] = v; }
  else if (it.action === 'products:setStock' && it.params) row.stockWh = it.params.qty;
  return row;
}
const effRow = r => queue().pending().reduce((row, it) => applyItem(row, it), { ...r });

// ─── Ekran ──────────────────────────────────────────────────────────────────────────────────────
export function mount(box, o0) {
  const q = queue();
  const ro = !canWriteSection('produkty');
  const S = { o: o0, mode: 'szukaj', q: '', lok: '', brak: 'loc', wantId: '', list: [], total: 0, idx: -1, cur: null, wh: [], state: 'idle', seq: 0, dead: false,
    tr: null, inputs: {}, stockChk: null, stockInp: null, stockBase: '', done: new Set(), scan: null, tick: 0, errMsg: '' };
  const $ = id => root.querySelector('#' + id);

  // ── Szkielet ──
  const modeSeg = segmented({ id: 'pwmMode', label: 'Co robisz', cls: 'pwm-seg', options: MODES.map(([v, l, t]) => [v, l, t, 'pwmMode-' + v]), value: S.mode, onChange: v => setMode(v) });
  const ctrl = el('div', { class: 'pwm-ctrl' });
  const video = el('video', { class: 'pwm-video', playsinline: '', muted: '', autoplay: '', 'aria-label': 'Podgląd z aparatu' });
  video.muted = true;
  const scanMsg = el('p', { class: 'pwm-scan-msg', role: 'status' }, 'Skieruj aparat na kod kreskowy.');
  const scanBox = el('div', { class: 'pwm-scan card', id: 'pwmScan', hidden: true }, video, scanMsg,
    el('button', { type: 'button', class: 'secondary pwm-btn', id: 'pwmScanClose', onclick: () => closeScan(), title: 'Wyłącza aparat i wraca do wpisywania' }, 'Zamknij skaner'));
  const cardBox = el('div', { class: 'pwm-card card', id: 'pwmCard' });
  const listSum = el('summary', { class: 'pwm-list-sum', id: 'pwmListSum', title: 'Lista produktów, po których przechodzisz przyciskami ‹ Poprzedni / Następny ›' });
  const listUl = el('div', { class: 'pwm-rows', id: 'pwmRows' });
  const listBox = el('details', { class: 'pwm-list card', id: 'pwmList', hidden: true }, listSum, listUl);
  const status = el('div', { class: 'pwm-status', id: 'pwmStatus', role: 'status', 'aria-live': 'polite' });
  const bPrev = el('button', { type: 'button', class: 'secondary pwm-btn', id: 'pwmPrev', 'data-kbd': '[', onclick: () => step(-1), title: 'Poprzedni produkt z listy (wpisane zmiany zostają w szkicu)' }, '‹ Poprzedni');
  const bSkip = el('button', { type: 'button', class: 'secondary pwm-btn', id: 'pwmSkip', 'data-kbd': ']', onclick: () => step(1), title: 'Następny produkt bez zapisywania (wpisane zmiany zostają w szkicu)' }, 'Pomiń ›');
  const bMain = el('button', { type: 'button', class: 'primary pwm-btn pwm-main', id: 'pwmNext', write: 'produkty', onclick: () => commit() }, 'Zapisz i następny ›');
  const bar = el('div', { class: 'pwm-bar', id: 'pwmBar' }, bPrev, bSkip, bMain);
  const root = el('div', { class: 'pwm', id: 'pwm' },
    el('div', { class: 'pwm-top' }, modeSeg, ctrl, scanBox),
    el('div', { class: 'pwm-grid' }, cardBox, listBox),
    el('div', { class: 'pwm-foot' }, status, bar));
  box.replaceChildren(root);
  if (ro) root.prepend(el('div', { class: 'notice info', id: 'pwmRo' }, 'Tylko podgląd: zmiany w produktach wymagają zgody administratora panelu. Możesz wyszukiwać i przeglądać produkty, ale nie zapiszesz zmian.'));

  // ── Adres ↔ stan ──
  function readQuery(qp) {
    const g = k => (qp && qp.get ? qp.get(k) || '' : '');
    const t = g('tryb');
    S.mode = t === 'regal' || t === 'braki' || t === 'szukaj' ? t : (g('brak') ? 'braki' : 'szukaj');
    S.q = g('q').slice(0, 200); S.lok = g('lok').slice(0, 100); S.brak = MISSING.some(m => m[0] === g('brak')) ? g('brak') : 'loc'; S.wantId = g('id').slice(0, 40);
  }
  function setUrl() {
    const p = new URLSearchParams();
    if (S.mode !== 'szukaj') p.set('tryb', S.mode);
    if (S.mode === 'szukaj' && S.q) p.set('q', S.q);
    if (S.mode === 'regal' && S.lok) p.set('lok', S.lok);
    if (S.mode === 'braki') p.set('brak', S.brak);
    if (S.cur) p.set('id', pid(S.cur));
    const h = HASH + (p.toString() ? '?' + p.toString() : '');
    if (location.hash !== h) { try { history.replaceState(history.state, '', h); } catch (e) { /* bez zapisu adresu */ } }
  }

  // ── Skróty (dołączone do skrótów listy produktów — ten sam ekran) ──
  function registerKeys(withMine) {
    registerListKeys({ screen: 'produkty', table: 'prodTable', filters: 'prodFiltersBtn', export: 'prodExport', cols: 'prodCols', search: 'prodSearch', back: 'prodBack',
      extra: [{ keys: ['d'], label: 'D', desc: 'Karta: duplikuj produkt', id: 'prodDup' }].concat(withMine ? [
        { keys: ['/'], label: '/', desc: 'Tryb magazynowy: przejdź do pola szukania', id: 'pwmQ', focus: true },
        { keys: [']'], label: ']', desc: 'Tryb magazynowy: następny produkt z listy (bez zapisu)', id: 'pwmSkip' },
        { keys: ['['], label: '[', desc: 'Tryb magazynowy: poprzedni produkt', id: 'pwmPrev' },
        { keys: ['ctrl+s'], label: 'Ctrl S', desc: 'Tryb magazynowy: zapisz i przejdź do następnego (Enter w polu robi to samo)', id: 'pwmNext' }] : []) });
  }

  // ── Sterowanie trybem ──
  function setMode(v) {
    if (S.mode === v && ctrl.firstChild) return;
    S.mode = v; S.seq++; S.list = []; S.cur = null; S.idx = -1; S.state = 'idle'; S.wantId = '';
    paintCtrl(); render(); setUrl();
    if (v === 'braki') load(); else if (v === 'regal' && S.lok) load(); else if (v === 'szukaj' && S.q) load();
  }
  function scanBtn(label, onclick, id, cls) {
    const ok = scanSupported();
    return el('button', { type: 'button', id, class: cls || 'secondary pwm-btn', disabled: !ok, title: ok ? 'Zeskanuj kod kreskowy aparatem' : NO_CAMERA, onclick }, label);
  }
  function paintCtrl() {
    modeSeg.set(S.mode);
    if (S.mode === 'szukaj') {
      const inp = el('input', { type: 'search', id: 'pwmQ', class: 'pwm-in pwm-q', inputmode: 'search', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search',
        placeholder: 'Nazwa, kod, EAN albo ID', 'aria-label': 'Szukaj produktu', value: S.q, maxlength: '200', title: 'Wpisz albo zeskanuj kod i naciśnij Enter. Czytnik kodów działa tak samo jak klawiatura.' });
      ctrl.replaceChildren(el('form', { class: 'pwm-search', onsubmit: ev => { ev.preventDefault(); search(inp.value); } }, inp,
        scanBtn('Skanuj', () => openScan(code => search(code)), 'pwmScanBtn')));
    } else if (S.mode === 'regal') {
      const inp = el('input', { type: 'text', id: 'pwmLok', class: 'pwm-in', autocomplete: 'off', autocapitalize: 'characters', enterkeyhint: 'go', placeholder: 'np. H albo H-3', 'aria-label': 'Regał / początek lokalizacji', value: S.lok, maxlength: '100',
        title: 'Pokaże produkty, których lokalizacja zaczyna się od tego tekstu' });
      ctrl.replaceChildren(el('form', { class: 'pwm-search', onsubmit: ev => { ev.preventDefault(); S.lok = inp.value.trim(); S.wantId = ''; setUrl(); load(); } },
        el('label', { class: 'pwm-lab' }, 'Regał / początek lokalizacji', inp),
        el('button', { type: 'submit', class: 'secondary pwm-btn', id: 'pwmLokGo', title: 'Pokaż produkty z tego regału, posortowane po lokalizacji' }, 'Pokaż')));
    } else {
      const sg = segmented({ id: 'pwmBrak', label: 'Czego brakuje', cls: 'pwm-seg wrap', options: MISSING.map(([v, l, t]) => [v, l, t, 'pwmBrak-' + v]), value: S.brak, onChange: v => { S.brak = v; sg.set(v); S.wantId = ''; setUrl(); load(); } });
      ctrl.replaceChildren(el('div', { class: 'pwm-lab' }, 'Czego brakuje?'), sg);
    }
  }

  // ── Wczytywanie ──
  function search(text) {
    const t = String(text || '').trim();
    if (!t) return;
    S.mode = 'szukaj'; S.q = t.slice(0, 200); S.wantId = ''; S.cur = null; S.idx = -1;
    const inp = $('pwmQ'); if (inp) inp.value = S.q;
    setUrl(); load();
  }
  async function load() {
    const my = ++S.seq;
    let params;
    if (S.mode === 'szukaj') {
      const t = S.q || S.wantId;
      if (!t) { S.state = 'idle'; S.list = []; S.cur = null; render(); return; }
      params = { q: t, sort: 'name', dir: 'asc', page: 1, pageSize: 50 };
    } else if (S.mode === 'regal') {
      if (!S.lok) { S.state = 'idle'; S.list = []; S.cur = null; render(); return; }
      params = { location: S.lok, sort: 'loc', dir: 'asc', page: 1, pageSize: PAGE };
    } else params = { missing: S.brak, sort: 'loc', dir: 'asc', page: 1, pageSize: PAGE };
    S.state = 'loading'; render();
    try {
      const res = await api('products:list', params);
      if (my !== S.seq || S.dead) return;
      S.list = (res && res.rows) || []; S.total = (res && res.total) || S.list.length; S.wh = (res && res.warehouses) || S.wh;
      let i = S.wantId ? S.list.findIndex(r => pid(r) === S.wantId) : -1;
      if (i < 0 && S.mode === 'szukaj') {
        const exact = S.list.map((r, k) => [r, k]).filter(([r]) => str(r.ean) && str(r.ean) === S.q);
        i = S.list.length === 1 ? 0 : exact.length === 1 ? exact[0][1] : -1;
      } else if (i < 0 && S.list.length) i = 0;
      S.wantId = ''; S.state = 'ready'; S.errMsg = '';
      S.idx = i; S.cur = i >= 0 ? S.list[i] : null;
      render(); setUrl();
    } catch (e) {
      if (my !== S.seq || S.dead) return;
      if (isUnavailable(e)) { box.replaceChildren(S.o.unavailable ? S.o.unavailable() : el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Widok chwilowo niedostępny.'))); return; }
      S.state = 'error'; S.errMsg = (e && e.message) || 'Nie udało się wczytać produktów'; render();
    }
  }

  // ── Rysowanie ──
  function render() { renderCard(); renderList(); paintBar(); paintStatus(); }
  function resetRef() { S.tr = null; S.inputs = {}; S.stockChk = null; S.stockInp = null; }
  function placeholder() {
    if (S.state === 'loading') return loadingBox('Szukam produktów…', { variant: 'form' });
    if (S.state === 'error') return el('div', { class: 'empty error', role: 'alert' }, 'Nie udało się wczytać produktów — ' + S.errMsg + '. ',
      el('button', { type: 'button', class: 'secondary pwm-btn', onclick: () => load() }, 'Spróbuj ponownie'));
    if (S.state === 'ready' && !S.list.length) {
      return emptyState({ text: S.mode === 'szukaj' ? 'Nie znaleziono produktu „' + S.q + '”' : S.mode === 'regal' ? 'Na regale „' + S.lok + '” nie ma produktów' : 'Nic do uzupełnienia — wszystkim produktom nie brakuje tej informacji ✓',
        hint: S.mode === 'szukaj' ? 'Sprawdź pisownię, wpisz sam fragment nazwy albo cały kod EAN (8–14 cyfr).' : S.mode === 'regal' ? 'Wpisz początek lokalizacji, np. H, a nie całą nazwę półki.' : 'Wybierz inny rodzaj braków powyżej.' });
    }
    if (S.state === 'ready' && S.idx >= S.list.length && S.list.length) return emptyState({ text: 'To już wszystko z tej listy ✓', hint: 'Wróć przyciskiem „‹ Poprzedni”, wybierz inną listę albo zeskanuj kolejny produkt.' });
    if (S.state === 'ready') return el('p', { class: 'pwm-hint' }, 'Wybierz produkt z listy.');
    return el('div', { class: 'empty' }, S.mode === 'szukaj' ? el('p', null, 'Wpisz albo zeskanuj kod, żeby znaleźć produkt.') : S.mode === 'regal' ? el('p', null, 'Wpisz regał (początek lokalizacji), np. H, i naciśnij „Pokaż”.') : el('p', null, 'Wybierz, czego brakuje.'));
  }
  function rowMark(r) {
    const id = pid(r), its = q.items().filter(i => i.id === id);
    if (its.some(i => i.state === 'rejected')) return ['!', 'warn', 'Zapis odrzucony — popraw go w pasku stanu zapisu'];
    if (its.length) return ['⏳', 'wait', 'Zapis czeka w kolejce'];
    if (S.done.has(id)) return ['✓', 'ok', 'Zapisane w tej sesji'];
    return null;
  }
  function renderList() {
    const many = S.list.length > 1;
    listBox.hidden = !many;
    if (!many) return;
    const wide = typeof matchMedia === 'function' && matchMedia('(min-width: 900px)').matches;
    listBox.open = wide || !S.cur;
    listSum.textContent = (S.mode === 'szukaj' ? 'Wyniki: ' : 'Do zrobienia: ') + (S.cur ? (S.idx + 1) + ' z ' + S.list.length : S.list.length) + (S.total > S.list.length ? ' (łącznie w Selly: ' + S.total + ')' : '');
    listUl.replaceChildren(...S.list.map((r0, i) => {
      const r = effRow(r0), m = rowMark(r0), cur = i === S.idx;
      return el('button', { type: 'button', class: 'pwm-row' + (cur ? ' cur' : ''), 'data-id': pid(r), 'aria-current': cur ? 'true' : null, onclick: () => openAt(i),
        title: 'Otwórz: ' + str(r.name) },
      thumb(r.photo, r.name, 40),
      el('span', { class: 'pwm-row-t' }, el('span', { class: 'pwm-row-n' }, str(r.name) || '(bez nazwy)'),
        el('span', { class: 'pwm-row-s' }, (str(r.location) || 'brak lokalizacji') + ' · stan ' + (r.stockWh == null ? (r.qty == null ? '—' : r.qty) : r.stockWh))),
      m ? el('span', { class: 'pwm-mark ' + m[1], title: m[2] }, m[0]) : null);
    }));
    const c = listUl.querySelector('.cur'); if (c && c.scrollIntoView) { try { c.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ok */ } }
  }
  function renderCard() {
    resetRef();
    const r0 = S.cur;
    if (!r0) { cardBox.replaceChildren(placeholder()); return; }
    const r = effRow(r0), tr = dirtyTracker(() => onDirty());
    S.tr = tr;
    const whId = r0.whId == null || r0.whId === '' ? '' : String(r0.whId);
    const whName = (S.wh.find(w => String(w.id) === whId) || {}).name || (whId ? 'magazyn ' + whId : '');
    const err = k => el('span', { class: 'pwm-err', id: 'pwmE-' + k, role: 'alert' });
    const mk = (f, extraCls) => {
      const base = baseOf(f, r);
      const inp = el('input', { type: 'text', id: 'pwmF-' + f.k, class: 'pwm-in' + (f.num ? ' num' : ''), value: base, inputmode: f.num ? 'decimal' : null, autocomplete: 'off', autocapitalize: f.k === 'loc' ? 'characters' : 'off',
        spellcheck: 'false', enterkeyhint: 'done', maxlength: f.num ? '14' : '500', readonly: ro ? true : null, 'aria-label': f.label, 'aria-describedby': 'pwmE-' + f.k });
      S.inputs[f.k] = inp;
      inp.addEventListener('input', () => { tr.notify(); });
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); commit(); } });
      tr.add(f.k, { read: () => inp.value, write: v => { inp.value = v; }, kind: f.num ? 'num' : 'text', label: f.label });
      return el('div', { class: 'pwm-f pwm-f-' + f.k + (extraCls ? ' ' + extraCls : ''), 'data-k': f.k }, el('label', { class: 'pwm-fl tip', for: 'pwmF-' + f.k, title: f.tip }, f.label), inp, err(f.k));
    };
    // Lokalizacja + podpowiedzi z ostatnio użytych
    const recent = readJson(RKEY, []).filter(x => x && x !== str(r.location)).slice(0, 6);
    const locF = mk(FIELDS[0]);
    if (recent.length) locF.append(el('span', { class: 'pwm-chips', role: 'group', 'aria-label': 'Ostatnio użyte lokalizacje' },
      recent.map(x => el('button', { type: 'button', class: 'pwm-chip', disabled: ro, title: 'Wpisz tę lokalizację: ' + x, onclick: () => { S.inputs.loc.value = x; S.inputs.loc.dispatchEvent(new Event('input')); } }, x))));
    // EAN + skan do pola
    const eanF = mk(FIELDS[5]);
    eanF.append(scanBtn('Skanuj do pola', () => openScan(code => { S.inputs.ean.value = code; S.inputs.ean.dispatchEvent(new Event('input')); S.inputs.ean.focus(); }), 'pwmScanEan', 'secondary pwm-btn pwm-scan-ean'));
    // Stan w magazynie domyślnym — tylko do odczytu, dopóki nie zaznaczysz „Zmieniam stan”
    S.stockBase = stockBaseOf(r);
    const stockInp = el('input', { type: 'text', id: 'pwmF-stock', class: 'pwm-in num', value: S.stockBase, inputmode: 'numeric', autocomplete: 'off', readonly: true, enterkeyhint: 'done', maxlength: '9', 'aria-label': 'Stan w magazynie domyślnym', 'aria-describedby': 'pwmE-stock',
      title: whId ? 'Stan w magazynie domyślnym. Żeby go zmienić, zaznacz „Zmieniam stan”.' : 'Ustaw magazyn domyślny w karcie produktu' });
    const chk = toggleSwitch({ id: 'pwmStockOn', label: 'Zmieniam stan', tip: whId ? 'Odblokowuje pole stanu. Bez tego stan się nie zmieni (zabezpieczenie przed przypadkową zmianą).' : 'Ustaw magazyn domyślny w karcie produktu', checked: false,
      onChange: on => { stockInp.readOnly = !on; if (on) stockInp.focus(); else stockInp.value = S.stockBase; tr.notify(); } });
    if (!whId || ro) { chk.input.disabled = true; chk.title = ro ? 'Tylko podgląd' : 'Ustaw magazyn domyślny w karcie produktu'; stockInp.title = chk.title; }
    S.stockChk = chk.input; S.stockInp = stockInp;
    stockInp.addEventListener('input', () => tr.notify());
    stockInp.addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); commit(); } });
    tr.add('stock', { read: () => (chk.input.checked ? stockInp.value : S.stockBase), write: v => { stockInp.value = v; }, kind: 'num', label: 'Stan' });
    const stockF = el('div', { class: 'pwm-f pwm-f-stock', 'data-k': 'stock' },
      el('label', { class: 'pwm-fl tip', for: 'pwmF-stock', title: 'Stan produktu w jego magazynie domyślnym (nie suma ze wszystkich magazynów)' }, 'Stan w magazynie' + (whName ? ': ' + whName : '')),
      el('div', { class: 'pwm-stock' }, stockInp, chk), err('stock'));
    const head = el('div', { class: 'pwm-head' }, thumb(r.photo, r.name, 72),
      el('div', { class: 'pwm-head-t' }, el('h2', { class: 'pwm-name', id: 'pwmName' }, str(r.name) || '(bez nazwy)'),
        el('div', { class: 'pwm-ids', title: 'Numer w Selly · kod produktu · kod EAN' }, ['#' + pid(r), str(r.code), str(r.ean)].filter(Boolean).join(' · ')),
        el('div', { class: 'pwm-qty', title: 'Stan łączny we wszystkich magazynach' }, 'Stan łączny: ' + (r.qty == null ? '—' : r.qty) + ' szt.'),
        el('a', { class: 'btn-secondary pwm-link', href: '#/produkty/' + encodeURIComponent(pid(r)), title: 'Otwiera pełną kartę produktu (wszystkie pola, zdjęcia, warianty)' }, 'Karta produktu')));
    const draftNote = el('div', { class: 'notice info pwm-draft', id: 'pwmDraft', hidden: true }, 'Przywrócono wpisane wcześniej wartości (szkic) — zapisz je albo cofnij zmiany.',
      el('button', { type: 'button', class: 'ghost pwm-btn', onclick: () => { tr.reset(); chk.input.checked = false; stockInp.readOnly = true; tr.notify(); } }, 'Cofnij zmiany'));
    cardBox.replaceChildren(head, draftNote, locF, mk(FIELDS[1]), el('div', { class: 'pwm-dims', role: 'group', 'aria-label': 'Wymiary w centymetrach' }, mk(FIELDS[2]), mk(FIELDS[3]), mk(FIELDS[4])), eanF, stockF);
    // Szkic z poprzedniej wizyty / przeładowania
    const d = readJson(DKEY + pid(r), null);
    if (d && typeof d === 'object') {
      let any = false;
      for (const f of FIELDS) if (d.v && typeof d.v[f.k] === 'string') { S.inputs[f.k].value = d.v[f.k]; any = true; }
      if (d.st && whId && !ro) { chk.input.checked = true; stockInp.readOnly = false; stockInp.value = String(d.st.val == null ? '' : d.st.val); any = true; }
      if (any && tr.count()) draftNote.hidden = false; else ssDel(DKEY + pid(r));
    }
    onDirty(true);
  }

  // ── Zmiany w polach ──
  function validate(show) {
    let first = null;
    const check = (k, ok, msg, warn) => {
      const w = cardBox.querySelector('[data-k="' + k + '"]'), e = cardBox.querySelector('#pwmE-' + k), inp = k === 'stock' ? S.stockInp : S.inputs[k];
      if (!w || !inp) return;
      w.classList.toggle('pwm-bad', !ok && !warn); w.classList.toggle('pwm-warnf', !!warn);
      inp.setAttribute('aria-invalid', !ok && !warn ? 'true' : 'false');
      if (e) e.textContent = ok ? '' : msg;
      if (!ok && !warn && !first) first = inp;
    };
    for (const f of FIELDS) {
      const v = S.inputs[f.k] ? S.inputs[f.k].value : '';
      if (f.num) check(f.k, okNum(v), 'Podaj liczbę nie mniejszą niż 0 (np. 1,5).');
      else if (f.k === 'ean') check('ean', !v.trim() || isEan(v.trim()), 'EAN to zwykle 8–14 cyfr — sprawdź, czy kod jest poprawny (zapis nie jest blokowany).', true);
    }
    if (S.stockChk && S.stockChk.checked) { const v = S.stockInp.value.trim(); check('stock', v !== '' && okNum(v), 'Podaj stan jako liczbę nie mniejszą niż 0.'); }
    else check('stock', true, '');
    return first;
  }
  function onDirty(initial) {
    const tr = S.tr; if (!tr || !S.cur) return;
    validate();
    for (const k of [...FIELDS.map(f => f.k), 'stock']) { const w = cardBox.querySelector('[data-k="' + k + '"]'); if (w) w.classList.toggle('pwm-changed', tr.isChanged(k)); }
    const id = pid(S.cur);
    if (!initial || tr.count()) {
      if (!tr.count()) ssDel(DKEY + id);
      else {
        const v = {}; for (const f of FIELDS) if (tr.isChanged(f.k)) v[f.k] = S.inputs[f.k].value;
        ssSet(DKEY + id, JSON.stringify({ v, st: tr.isChanged('stock') ? { on: true, val: S.stockInp.value } : null }));
      }
    }
    const dn = $('pwmDraft'); if (dn && !tr.count()) dn.hidden = true;
    paintBar();
  }
  const dirtyCount = () => (S.tr && S.cur ? S.tr.count() : 0);

  // ── Przejścia ──
  const hasNext = () => S.list.length > 1 && S.idx < S.list.length - 1;
  function openAt(i) {
    if (i < 0 || i >= S.list.length) return;
    S.idx = i; S.cur = S.list[i]; render(); setUrl();
    try { cardBox.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ok */ }
  }
  function step(d) {
    if (d > 0 && !hasNext()) return;
    const i = S.idx + d;
    if (i < 0) return;
    if (i >= S.list.length) { S.idx = S.list.length; S.cur = null; render(); setUrl(); return; }
    openAt(i);
  }
  function resetSearch(msg) {
    S.list = []; S.cur = null; S.idx = -1; S.q = ''; S.state = 'idle';
    paintCtrl(); render(); setUrl();
    if (msg) flash('', msg);
    const inp = $('pwmQ'); if (inp) inp.focus();
  }
  function commit() {
    const tr = S.tr, r = S.cur;
    if (!r || !tr || ro) return;
    const bad = validate();
    if (bad) { flash('', 'Nie zapisano — popraw zaznaczone pola.', 'error'); bad.focus(); return; }
    const ch = tr.changed(), id = pid(r), label = str(r.name) || '#' + id;
    if (ch.length) {
      const fields = {};
      for (const f of FIELDS) if (ch.includes(f.k)) { const v = S.inputs[f.k].value; fields[f.api] = f.num ? (v.trim() === '' ? '' : normValue('num', v)) : v.trim(); }
      try {
        if (Object.keys(fields).length) q.add({ id, label, action: 'products:update', params: { id, fields } });
        if (ch.includes('stock') && r.whId != null && r.whId !== '') q.add({ id, label, action: 'products:setStock', params: { id, whId: String(r.whId), qty: num(S.stockInp.value) } });
      } catch (e) { flash('', 'Nie zapisano — ' + e.message, 'error'); return; }
      if (fields.warehouse_localisation) { const rc = [fields.warehouse_localisation, ...readJson(RKEY, [])].filter((x, i, a) => x && a.indexOf(x) === i).slice(0, 6); ssSet(RKEY, JSON.stringify(rc)); }
      ssDel(DKEY + id); S.done.add(id);
      tr.rebase();
    }
    if (S.mode !== 'szukaj' || S.list.length > 1) { if (hasNext()) step(1); else { S.idx = S.list.length; S.cur = null; render(); setUrl(); if (ch.length) flash('', 'Dodano do zapisu: ' + label); } return; }
    resetSearch(ch.length ? 'Dodano do zapisu: ' + label : '');
  }

  // ── Pasek akcji i stan zapisu ──
  function paintBar() {
    const dirty = dirtyCount() > 0, nxt = hasNext(), has = !!S.cur;
    bPrev.disabled = !(S.idx > 0 || (S.idx >= S.list.length && S.list.length > 0));
    bSkip.disabled = !nxt;
    bMain.textContent = !has ? 'Zapisz' : dirty ? (nxt ? 'Zapisz i następny ›' : 'Zapisz') : nxt ? 'Następny ›' : 'Gotowe';
    bMain.disabled = !has;
    if (!bMain.classList.contains('write-locked')) bMain.title = !has ? 'Najpierw wybierz produkt' : dirty ? 'Dodaje zmiany do zapisu i od razu otwiera następny produkt (Enter w polu robi to samo)' : nxt ? 'Nic nie zmieniono — przechodzi do następnego produktu bez zapisu' : 'Nic nie zmieniono — kończy ten produkt (w szukaniu wraca do pola szukania)';
    bMain.dataset.dirty = dirty ? '1' : '0';
  }
  const failTxt = m => (/(fetch|połącz|network|sieć|sieci|load failed|timeout|czas)/i.test(m || '') || !m ? 'brak połączenia' : m);
  const retryText = (pend, retry) => 'Nie zapisano: ' + pend.length + ' — ' + failTxt(retry[0].error) + ', ponawiam za ' + Math.max(0, Math.round((Math.min(...retry.map(i => i.nextAt || 0)) - Date.now()) / 1000)) + ' s';
  function paintStatus() {
    const its = q.items(), rej = its.filter(i => i.state === 'rejected'), pend = its.filter(i => i.state !== 'rejected'), retry = pend.filter(i => i.state === 'retry');
    const lines = [];
    for (const it of rej) lines.push(el('div', { class: 'pwm-st err', 'data-q': it.qid },
      el('span', { class: 'pwm-st-t' }, 'Selly odrzuciło zapis: ' + it.label + ' — ' + (it.error || 'błąd')),
      el('span', { class: 'pwm-st-a' },
        el('button', { type: 'button', class: 'secondary pwm-btn pwm-fix', write: 'produkty', title: 'Otwiera produkt z wpisanymi wartościami, żebyś je poprawił i zapisał jeszcze raz', onclick: () => fix(it) }, 'Popraw'),
        el('button', { type: 'button', class: 'ghost pwm-btn', title: 'Usuwa ten zapis z kolejki — wartości w Selly zostaną bez zmian', onclick: () => q.drop(it.qid) }, 'Odrzuć'))));
    if (retry.length) {
      lines.push(el('div', { class: 'pwm-st warn' },
        el('span', { class: 'pwm-st-t', id: 'pwmRetryTxt' }, retryText(pend, retry)),
        el('span', { class: 'pwm-st-a' }, el('button', { type: 'button', class: 'secondary pwm-btn', id: 'pwmRetry', title: 'Próbuje wysłać zapisy od razu', onclick: () => q.retry() }, 'Ponów teraz'))));
    } else if (pend.length) lines.push(el('div', { class: 'pwm-st wait' }, el('span', { class: 'pwm-st-t' }, 'Zapisuję… (' + pend.length + ')')));
    else if (!rej.length) lines.push(el('div', { class: 'pwm-st ok' }, el('span', { class: 'pwm-st-t' }, 'Wszystko zapisane ✓')));
    const det = its.length ? el('details', { class: 'pwm-qlist', id: 'pwmQueue' }, el('summary', { title: 'Zapisy, które jeszcze nie dotarły do Selly' }, 'Kolejka zapisu (' + its.length + ')'),
      el('ul', null, its.map(i => el('li', null, i.label + ' — ' + (i.action === 'products:setStock' ? 'stan ' + i.params.qty : Object.keys(i.params.fields || {}).map(a => (BY_API[a] || { label: a }).label).join(', ')) + ' · ' +
        ({ pending: 'czeka', sending: 'wysyłam', retry: 'ponawiam', rejected: 'odrzucone' })[i.state])))) : null;
    const open = status.querySelector('#pwmQueue') && status.querySelector('#pwmQueue').open;
    status.className = 'pwm-status' + (rej.length ? ' err' : retry.length ? ' warn' : pend.length ? ' wait' : ' ok');
    status.replaceChildren(...lines, det);
    if (open && det) det.open = true;
    clearInterval(S.tick); S.tick = retry.length ? setInterval(() => { const n = $('pwmRetryTxt'), l = q.pending(), rt = l.filter(i => i.state === 'retry'); if (n && rt.length) n.textContent = retryText(l, rt); }, 1000) : 0;
  }
  function fix(it) {
    const v = {}; let st = null;
    if (it.action === 'products:update') for (const [a, val] of Object.entries((it.params && it.params.fields) || {})) { const f = BY_API[a]; if (f) v[f.k] = String(val); }
    else if (it.params) st = { on: true, val: String(it.params.qty) };
    ssSet(DKEY + it.id, JSON.stringify({ v, st }));
    q.drop(it.qid);
    const i = S.list.findIndex(r => pid(r) === it.id);
    if (i >= 0) { openAt(i); return; }
    S.mode = 'szukaj'; S.q = ''; S.wantId = it.id; S.list = []; S.cur = null; S.idx = -1; paintCtrl(); load();
  }

  // ── Skaner kodów (BarcodeDetector + kamera; strumień zawsze zatrzymywany) ──
  function closeScan() {
    const sc = S.scan; S.scan = null;
    if (sc) { clearInterval(sc.timer); if (sc.stream) for (const t of sc.stream.getTracks()) { try { t.stop(); } catch (e) { /* ok */ } } }
    try { video.pause(); } catch (e) { /* ok */ }
    try { video.srcObject = null; } catch (e) { /* ok */ }
    scanBox.hidden = true;
  }
  async function openScan(onCode) {
    if (!scanSupported()) { flash('', NO_CAMERA, 'error'); return; }
    closeScan();
    scanBox.hidden = false; scanMsg.textContent = 'Uruchamiam aparat…'; scanMsg.className = 'pwm-scan-msg';
    const sc = S.scan = { stream: null, timer: 0 };
    try {
      let det; try { det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'code_128'] }); } catch (e) { det = new window.BarcodeDetector(); }
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (S.scan !== sc || S.dead) { for (const t of stream.getTracks()) t.stop(); return; }
      sc.stream = stream; video.srcObject = stream;
      try { const pr = video.play(); if (pr && pr.catch) pr.catch(() => { /* automatyczne odtwarzanie zablokowane — podgląd i tak działa po dotknięciu */ }); } catch (e) { /* ok */ }
      scanMsg.textContent = 'Skieruj aparat na kod kreskowy.';
      let busy = false;
      sc.timer = setInterval(async () => {
        if (busy || S.scan !== sc) return;
        busy = true;
        try {
          const codes = await det.detect(video);
          const hit = codes && codes.find(c => c && c.rawValue);
          if (hit && S.scan === sc) {
            try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) { /* ok */ }
            closeScan(); onCode(String(hit.rawValue).trim());
          }
        } catch (e) { /* klatka bez obrazu — próbujemy dalej */ }
        busy = false;
      }, 250);
    } catch (e) {
      if (S.scan !== sc) return;
      closeScan(); scanBox.hidden = false; scanBox.classList.add('err');
      scanMsg.textContent = e && /NotAllowed|Permission|Security/i.test(e.name + ' ' + e.message) ? 'Brak zgody na użycie aparatu — zezwól na aparat w ustawieniach przeglądarki albo wpisz kod ręcznie.' :
        e && /NotFound|Overconstrained/i.test(e.name) ? 'Nie znaleziono aparatu w tym urządzeniu — wpisz kod ręcznie.' : 'Nie udało się uruchomić aparatu — wpisz kod ręcznie.';
      scanMsg.className = 'pwm-scan-msg err'; scanMsg.setAttribute('role', 'alert');
    }
  }

  // ── Podłączenie ──
  const qHandler = () => { if (!S.dead) { paintStatus(); renderList(); paintBar(); } };
  const savedHandler = it => {
    for (const r of S.list) applyItem(r, it);   // wiersz lokalny dostaje zapisane wartości („Poprzedni” pokazuje nowe)
    S.done.add(it.id);
    if (!S.dead) renderList();
  };
  onQ.add(qHandler); onSaved.add(savedHandler);
  const kd = ev => { if (ev.key === 'Escape' && S.scan) { closeScan(); } };
  document.addEventListener('keydown', kd);
  LIVE = { dirtyCount };
  readQuery(S.o && S.o.query);
  registerKeys(true);
  paintCtrl(); render();
  if (S.mode === 'braki' || S.wantId || (S.mode === 'regal' && S.lok) || (S.mode === 'szukaj' && S.q)) load();
  else if (S.mode === 'szukaj') { const inp = $('pwmQ'); if (inp && window.matchMedia && !matchMedia('(pointer: coarse)').matches) inp.focus(); }

  return {
    stop() {
      S.dead = true; S.seq++; closeScan(); clearInterval(S.tick);
      onQ.delete(qHandler); onSaved.delete(savedHandler); document.removeEventListener('keydown', kd);
      if (LIVE && LIVE.dirtyCount === dirtyCount) LIVE = null;
      registerKeys(false);
    },
    update(o) {
      S.o = o; closeScan(); readQuery(o && o.query); S.list = []; S.cur = null; S.idx = -1; S.state = 'idle'; S.seq++;
      registerKeys(true); paintCtrl(); render();
      if (S.mode === 'braki' || S.wantId || (S.mode === 'regal' && S.lok) || (S.mode === 'szukaj' && S.q)) load();
    },
  };
}
