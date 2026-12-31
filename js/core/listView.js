// Wspólny komponent listy (E4): tabela z sortowaniem, wyszukiwarka, panel filtrów (ui.filterLayout), „Na stronie” + „Strona X z Y”,
// zaznaczenie przetrwające zmianę strony z przyklejonym paskiem akcji, stan w adresie, stany ładowania / pusto / błąd,
// opcjonalnie świeżość (core/liveRefresh.js) i pamięć odczytów (core/cache.js). Logika bez DOM: core/listLogic.js.
// API i przykład: docs/list-view.md. Identyfikatory elementów = prefiks `id` + nazwa (np. cliTable, cliSelCount, zsPrev).
import { el, debounce, store, cnt, loadingBox, emptyState, sortTh, pager, field, filterLayout, filterSection, columnMenu, tapOpen, selOffNote, colWidths, matchSearch, SEARCH_TIP, placePop, reportHandled, errorDetails, flash, menuButton } from './ui.js?v=e1beff35';
import { go } from './router.js?v=e1beff35';
import { cachedRead } from './cache.js?v=e1beff35';
import { writeMark } from './client.js?v=e1beff35';
import { liveRefresh, freshStamp } from './liveRefresh.js?v=e1beff35';
import { shortcuts, registerListKeys, rememberRecords, noteRow, restoreRow } from './shortcuts.js?v=e1beff35';
import * as LL from './listLogic.js?v=e1beff35';
import { rememberList, takeQ, listMem } from './recents.js?v=e1beff35';

// data-label = nazwa kolumny: na telefonie (≤ 640 px) wiersz to karta „etykieta – wartość” (CSS .lv-cards), bez przewijania w poziomie
const td = (c, v) => {
  const t = v instanceof Node && v.tagName === 'TD' ? v : el('td', { class: [c.num ? 'n' : '', c.cls || ''].filter(Boolean).join(' ') || null }, v == null ? '' : v);
  const lbl = LL.textOf(c.label);
  if (lbl && !t.hasAttribute('data-label')) t.setAttribute('data-label', lbl);
  return t;
};
/** Dotknięcie obok pola wyboru, ale w jego komórce, zaznacza — zamiast nic nie robić albo otworzyć kartę wiersza. */
const tapCheck = e => { if (e.target !== e.currentTarget) return; e.stopPropagation(); const i = e.currentTarget.querySelector('input'); if (i && !i.disabled) i.click(); };

/** Opis listy (zwykły tekst bez kontrolek) — na telefonie zwinięty do jednej linii, dotknięcie rozwija (CSS .lv-desc). */
function introNode(n) {
  if (!(n instanceof Element) || n.querySelector('button, a, input, select, textarea, [tabindex]') || (n.textContent || '').trim().length < 60) return n;
  n.classList.add('lv-desc');
  n.addEventListener('click', ev => { if (ev.target.closest('.tip')) return; n.classList.toggle('open'); });
  return n;
}

export function listView(o0) {
  // Kontrakt konfiguracji (LL.listConfig): `top`, `intro`, `below`, `actions`, `headActions`, `panelNodes` = tablica albo pojedyncza wartość; błędna wartość
  // jest pomijana z komunikatem w konsoli, a brak rzeczy koniecznych (id, kolumny, dane) daje komunikat zamiast listy — nigdy pusty ekran
  const { o, problems, fatal } = LL.listConfig(o0, n => n instanceof Node);
  for (const m of problems) reportHandled(new Error(m));
  const p = o.id;
  const cols = o.columns;
  const spec = {
    // kolumna z kilkoma sortowaniami (`sorts: [{ label, sort, tip, num?, firstDir? }]`, np. „Nr i status”: Nr / Data / Status)
    sorts: cols.flatMap(c => [...(LL.sortKeyOf(c) ? [{ key: LL.sortKeyOf(c), num: !!c.num, firstDir: c.firstDir }] : []), ...(c.sorts || []).map(x => ({ key: x.sort, num: !!x.num, firstDir: x.firstDir }))]),
    defaultSort: o.defaultSort || null, filters: (o.filters || []).map(f => ({ key: f.key, param: f.param, mem: !!f.mem })), filterPrefix: o.filterPrefix || '',
    memQ: typeof o.memQ === 'function' ? o.memQ : !!o.memQ, mem: {},   // memQ / filtr `mem: true`: wartość tylko w pamięci karty, nie w adresie (dane osobowe — listLogic.keepMem)
    sizes: o.sizes || [25, 50, 100, 200], defaultSize: o.defaultSize || 50, extra: o.extra,
  };
  const S = { st: null, data: null, view: [], all: [], total: 0, err: null, seq: 0, sel: new Map(), built: false, filterOpts: {}, only: false, limit: 0 };   // only = widok „tylko zaznaczone”; all = wszystkie pasujące (bez stron); limit = narysowane wiersze listy bez stron
  // `embedded`: kilka list na jednej trasie (np. tabele w zwijanych grupach) — stan tylko w pamięci, bez adresu, bez „← Wróć do listy”, bez skrótów
  const emb = !!o.embedded;
  // `paging: false`: bez stron — cała lista pasująca do filtrów, rysowana porcjami (`chunk`, domyślnie 300; kolejne przy przewijaniu)
  const paged = o.paging !== false, chunk = o.chunk || 300;
  const allMode = !!(o.select && o.select.mode === 'all');   // pole w nagłówku = wszystkie pasujące (wszystkie strony), nie tylko ta strona
  const u = {};
  const rowId = r => String(o.rowId ? o.rowId(r) : r.id);
  const noSel = r => (o.select && o.select.disabled && o.select.disabled(r)) || '';   // powód, dla którego wiersza nie można zaznaczyć (albo '')
  const nFilters = () => LL.activeFilters(S.st) + (o.panelActive ? o.panelActive(S.st) : 0) + (spec.extra && spec.extra.panel ? spec.extra.panel(S.st) : 0);   // filtry w panelu: z `filters` + własne (`panelNodes`)
  const visibleCols = () => cols.filter(c => (!u.cols || u.cols.isOn(c.key)) && !(o.hideCol && o.hideCol(c)));

  // ─── Stan ↔ adres ────────────────────────────────────────────────────────
  const hasMem = !emb && (!!spec.memQ || spec.filters.some(f => f.mem)), memKey = p + '|' + o.route;   // kiedy fraza wraca: core/recents.js
  const noteMem = () => { if (hasMem) listMem.remember(memKey, spec.mem); };
  function set(patch, opts) {
    S.only = false;
    const n = LL.patchState(S.st, patch);
    LL.keepMem(n, spec);
    if (emb) { S.st = n; sync(); load(); return; }
    const h = o.route + LL.writeState(n, spec);
    if (location.hash === '#' + h) { S.st = n; noteMem(); sync(); load(); return; }
    if (hasMem) listMem.markOwn(memKey, '#' + h, spec.mem);
    go(h, opts && opts.replace ? { replace: true } : undefined);
  }
  const setFilter = (key, v) => { const f = { ...S.st.filters }; if (LL.isEmptyVal(v)) delete f[key]; else f[key] = String(v).trim(); if (JSON.stringify(f) !== JSON.stringify(S.st.filters)) set({ filters: f }); };
  const clear = () => set({ q: '', filters: {}, ...((spec.extra && spec.extra.clear) || {}) });

  // ─── Budowa ──────────────────────────────────────────────────────────────
  function filterControl(f) {
    const id = f.id || p + 'F_' + f.key;
    if (f.type === 'text' || f.type === 'date') {
      const inp = el('input', { type: f.type, id, 'aria-label': f.label, title: f.tip || f.label, placeholder: f.placeholder || null });
      inp.addEventListener(f.type === 'date' ? 'change' : 'input', f.type === 'date' ? () => setFilter(f.key, inp.value) : debounce(() => setFilter(f.key, inp.value), 450));
      return { f, input: inp, node: field(f.label, inp, f.tip || f.label) };
    }
    const sel = el('select', { id, 'aria-label': f.label, onchange: () => setFilter(f.key, sel.value) });
    const c = { f, input: sel, node: field(f.label, sel, f.tip || f.label) };
    fillSelect(c, typeof f.options === 'function' ? [] : f.options || []);
    if (typeof f.options === 'function') Promise.resolve(f.options()).then(opts => fillSelect(c, opts || [])).catch(() => {});
    return c;
  }
  function fillSelect(c, opts) {
    const head = c.f.all === false ? [] : [['', c.f.all || 'wszystkie']];
    c.input.replaceChildren(...[...head, ...opts].map(([v, t]) => el('option', { value: String(v) }, t)));
    S.filterOpts[c.f.key] = opts;
    if (S.st) c.input.value = S.st.filters[c.f.key] || '';
  }
  function build() {
    S.built = true;
    u.search = o.search === false ? null : el('input', { type: 'search', id: p + 'Search', placeholder: (o.search && o.search.placeholder) || 'Szukaj…',
      'aria-label': (o.search && o.search.label) || (o.search && o.search.placeholder) || 'Szukaj', title: ((o.search && o.search.tip) ? o.search.tip + '\n\n' : '') + SEARCH_TIP,
      oninput: debounce(() => { const v = u.search.value.trim(); if (v !== S.st.q) set({ q: v }, { replace: true }); }, 350) });
    // „Szukaj w ▾”: lista deklaruje pola wyszukiwania (search.fields), użytkownik wyłącza zbędne — wybór per lista w localStorage (domyślnie wszystkie z def !== false)
    const sf = o.search && Array.isArray(o.search.fields) && o.search.fields.length > 1 ? o.search.fields : null;
    // „Szukaj w” = ikona w polu wyszukiwania (bez osobnego przycisku w pasku); podpis dla czytników ekranu w aria-label, opis w title
    u.searchIn = sf && u.search ? columnMenu({ id: p + 'SearchIn', storeKey: 'osa-sin-' + (o.storeKey || p), label: [el('span', { class: 'lv-sin-i', 'aria-hidden': 'true' }, '⌕'), el('span', { class: 'lv-sin-l' }, 'Szukaj w')], cls: 'secondary lv-sin',
      title: 'Wybierz, w których polach szukać (wybór zapamiętany w tej przeglądarce, osobno dla każdej listy). Gdy nic nie zaznaczysz — szukamy we wszystkich.',
      cols: sf.map(x => ({ key: x.key, label: x.label, tip: x.tip, def: x.def })),
      onChange: () => { syncSearchIn(); if (S.st && S.st.q) load(); } }) : null;
    if (u.searchIn) u.searchIn.btn.setAttribute('aria-label', 'Szukaj w — wybór pól wyszukiwania');
    u.searchBox = u.searchIn ? el('span', { class: 'lv-search' }, u.search, u.searchIn.node) : u.search;
    u.filters = (o.filters || []).map(filterControl);
    u.clearBtn = el('button', { type: 'button', class: 'ghost', id: p + 'Clear', title: 'Usuń wyszukiwanie i wszystkie filtry', onclick: clear }, 'Wyczyść wyszukiwanie i filtry');
    const groups = [];
    for (const c of u.filters) { const t = c.f.section || 'Filtry'; let g = groups.find(x => x.t === t); if (!g) groups.push(g = { t, fold: !!c.f.fold, nodes: [] }); g.nodes.push(c.node); }
    const hasPanel = u.filters.length > 0 || (o.panelNodes && o.panelNodes.length);
    u.cols = o.columnsStore ? columnMenu({ id: o.columnsId || p + 'Cols', storeKey: o.columnsStore, cols: cols.map(c => ({ key: c.key, label: LL.textOf(c.label), tip: LL.textOf(c.tip), def: c.def, locked: c.locked, unavailable: c.unavailable })), extra: o.columnsExtra, onChange: () => render() }) : null;
    // szerokości kolumn (core/ui.js colWidths): uchwyt na krawędzi nagłówka, zapis per lista w tej przeglądarce; `resize: false` wyłącza
    u.widths = o.resize === false ? null : colWidths('osa-colw-' + (o.storeKey || p));
    // świeżość: listy z liveRefresh mają swoją kontrolkę; pozostałe — znacznik „↻ Odśwież · dane sprzed …”, gdy dane mają syncedMs (`fresh: false` wyłącza)
    u.fresh = !o.live && o.fresh !== false ? freshStamp({ id: p, source: (o.fresh && o.fresh.source) || 'kopii panelu', onRefresh: () => load({ manual: true }) }) : null;
    u.live = o.live ? liveRefresh({ id: p, ...o.live, reload: kind => load(kind),
      busy: () => (o.live.pauseOnSelect !== false && S.sel.size > 0) || !!(o.live.busy && o.live.busy()) }) : null;
    u.filtersBtn = hasPanel ? el('button', { type: 'button', class: 'secondary fbtn', id: p + 'FiltersBtn', 'aria-controls': p + 'Filters', 'aria-expanded': 'false',
      title: o.filtersTip || 'Pokaż lub ukryj panel filtrów', onclick: () => setPanel(!u.layout.isOpen()) }, 'Filtry') : null;
    u.results = el('div', { id: p + 'Results' });
    u.bar = o.select ? el('div', { class: 'save-bar lv-bar', id: p + 'Bulk', role: 'region', 'aria-label': 'Akcje dla zaznaczonych', hidden: true }) : null;
    // `views: { storeKey, presets, dropQ, id?, example? }` — „Widoki ▾” (gotowe + zapisane w tej przeglądarce); bez opcji brak przycisku
    u.views = o.views && !emb ? listViewsMenu({ id: o.views.id || p, route: o.route, hrefOf: () => hrefOf(S.st), ...o.views }) : [];
    u.toolbar = el('div', { class: 'toolbar lv-toolbar' }, u.searchBox, u.filtersBtn, u.cols && u.cols.node, ...u.views, ...(o.actions || []), el('span', { class: 'spacer' }), u.live && u.live.node, u.fresh && u.fresh.node, o.info || null);
    // lista osadzona bez wyszukiwarki, filtrów i akcji: pusty pasek nie zajmuje miejsca
    if (emb && !u.search && !u.filtersBtn && !u.cols && !(o.actions || []).length && !u.live && !u.fresh && !o.info) u.toolbar.hidden = true;
    buildMore();
    // `filterSheet`: na wąskim ekranie panel filtrów jest arkuszem nad listą (nagłówek z „×”, tło, „Pokaż wyniki”) — CSS .lv-sheet; na szerokim te węzły są ukryte
    u.sheetDone = o.filterSheet ? el('button', { type: 'button', class: 'primary', id: p + 'FiltersDone', title: 'Zamknij filtry i wróć do listy', onclick: () => { setPanel(false); if (u.filtersBtn) u.filtersBtn.focus({ preventScroll: true }); } }, 'Pokaż wyniki') : null;
    const sheetHead = o.filterSheet ? el('div', { class: 'fp-sheet-head' }, el('strong', null, 'Filtry'), el('button', { type: 'button', class: 'ghost', id: p + 'FiltersClose', 'aria-label': 'Zamknij filtry', title: 'Zamknij filtry', onclick: () => setPanel(false) }, '×')) : null;
    const panelNodes = [sheetHead, ...groups.map(g => filterSection(g.t, el('div', { class: 'fp-list' }, g.nodes), { fold: g.fold })), ...(o.panelNodes || []), u.clearBtn, u.sheetDone ? el('div', { class: 'fp-sheet-foot' }, u.sheetDone) : null].filter(Boolean);
    // `below`: węzły pod listą (pod stronami, nad paskiem zaznaczenia) — stałe węzły albo funkcja (d, st) → węzły przy każdym rysowaniu
    u.below = typeof o.below === 'function' ? el('div', { class: 'lv-below', id: p + 'Below' }) : null;
    u.layout = filterLayout({ key: o.storeKey || p, panelId: p + 'Filters', panelNodes: hasPanel ? panelNodes : [], mainNodes: [...o.top, u.results, ...(u.below ? [u.below] : o.below), u.bar] });
    if (!hasPanel) u.layout.setOpen(false, false);
    if (o.filterSheet && hasPanel) {
      u.layout.node.classList.add('lv-sheet');
      u.layout.node.append(el('div', { class: 'fp-backdrop', 'aria-hidden': 'true', onclick: () => setPanel(false) }));
      if (sheetNow()) u.layout.setOpen(false, false);   // arkusz nigdy nie otwiera się sam (zapamiętane „otwarte” dotyczy panelu bocznego)
    }
    const head = o.title ? el('div', { class: 'toolbar head lv-head' }, el('h2', { id: o.titleId || null }, o.title), ...(o.headActions || [])) : null;
    api.node = el('div', { class: emb ? 'lv lv-embed' : 'card lv' }, head, ...o.intro.map(introNode), u.toolbar, u.layout.node);
    // link w środku listy do tej samej listy (zakładka, kafel filtra) zmienia widok, nie zaczyna nowego — fraza zostaje
    if (hasMem) api.node.addEventListener('click', ev => {
      const a = ev.target.closest && ev.target.closest('a[href^="#"]'), h = a && a.getAttribute('href');
      if (h && h.split('?')[0] === '#' + o.route && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !ev.button) listMem.markOwn(memKey, h, spec.mem);
    }, true);
  }
  /**
   * „Więcej ▾” (ekran < 1100 px): „Kolumny ▾” i „Eksport ▾” (albo akcje z `data-more="1"`) przenoszą się do jednego menu, żeby pasek
   * nie łamał się na 2–3 linie. Na szerszym ekranie wracają na swoje miejsca. `more: false` wyłącza; `data-more="0"` zostawia akcję w pasku.
   */
  function buildMore() {
    if (o.more === false || typeof matchMedia !== 'function') return;
    const lbl = n => { const b = n.matches && n.matches('button') ? n : n.querySelector && n.querySelector(':scope > button'); return { id: b ? b.id : '', text: b ? b.textContent : n.textContent }; };
    const items = [u.cols && u.cols.node, ...(o.actions || []).filter(n => n instanceof Element && (() => { const x = lbl(n); return LL.isMoreAction(x.id, x.text, n.dataset ? n.dataset.more : undefined); })())].filter(Boolean);
    if (!LL.useMore(items.length)) return;
    const slots = items.map(n => { const c = document.createComment('lv-more'); n.before(c); return c; });
    const btn = el('button', { type: 'button', class: 'secondary lv-more-btn', id: p + 'LvMore', 'aria-haspopup': 'true', 'aria-expanded': 'false',
      title: 'Więcej opcji listy: ' + items.map(n => lbl(n).text.replace(/[▾\s]+$/, '').trim()).join(', ') + '. Na szerszym ekranie są bezpośrednio w pasku.' },
    // moduł ma już własne „Więcej ▾” (np. Klienci: grupy, import) — wtedy inna nazwa, żeby nie było dwóch takich samych przycisków
    (o.actions || []).some(n => n instanceof Element && /^\s*Więcej\b/.test(lbl(n).text)) ? 'Opcje listy' : 'Więcej', el('span', { class: 'caret', 'aria-hidden': 'true' }, '▾'));
    const pop = el('div', { class: 'menu-pop lv-more-pop', id: p + 'LvMorePop', hidden: true });
    const node = el('span', { class: 'menu lv-more', hidden: true }, btn, pop);
    let unplace = () => {};
    const onDoc = ev => { if (!node.contains(ev.target)) close(); };
    function close() { if (pop.hidden) return; pop.hidden = true; unplace(); unplace = () => {}; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('mousedown', onDoc, true); }
    btn.addEventListener('click', () => {
      if (!pop.hidden) { close(); return; }
      pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); document.addEventListener('mousedown', onDoc, true);
      unplace = placePop(btn, pop, close);
    });
    // Esc: najpierw zamyka otwarte podmenu (samo zatrzymuje zdarzenie), potem „Więcej”
    node.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !pop.hidden) { ev.stopPropagation(); close(); btn.focus(); } });
    slots[slots.length - 1].after(node);
    const mq = matchMedia('(max-width: 1099px)');
    const place = () => {
      close();
      if (mq.matches) pop.append(...items); else items.forEach((n, i) => slots[i].after(n));
      node.hidden = !mq.matches;
    };
    if (mq.addEventListener) mq.addEventListener('change', place); else if (mq.addListener) mq.addListener(place);
    place();
    u.more = { node, btn, pop, items, close };
  }
  /** Klucze pól wyszukiwania wybrane w „Szukaj w ▾” albo null = wszystkie domyślne (lista bez search.fields też null). */
  function searchIn() {
    if (!u.searchIn) return null;
    const sf = o.search.fields, on = sf.filter(x => u.searchIn.isOn(x.key)).map(x => x.key);
    const def = sf.filter(x => x.def !== false).map(x => x.key);
    return !on.length || (on.length === def.length && on.every(k => def.includes(k))) ? null : on;
  }
  function syncSearchIn() {
    if (!u.searchIn) return;
    const keys = searchIn(), names = keys ? o.search.fields.filter(x => keys.includes(x.key)).map(x => x.label) : null;
    u.searchIn.btn.classList.toggle('on', !!keys);
    u.searchIn.btn.title = (keys ? 'Szukam tylko w: ' + names.join(', ') + '.\n' : 'Szukam we wszystkich polach.\n') + 'Kliknij, aby wybrać pola (wybór zapamiętany w tej przeglądarce).';
  }
  /** Wąski ekran z `filterSheet`: panel filtrów jest arkuszem nad listą — otwiera go tylko użytkownik, stan nie jest zapamiętywany. */
  function sheetNow() { return !!o.filterSheet && typeof matchMedia === 'function' && matchMedia('(max-width: 979px)').matches; }
  /** Pokaż / ukryj panel filtrów: sama widoczność i etykieta przycisku — bez przerysowania listy i bez pobierania danych. */
  function setPanel(open, persist = true) { u.layout.setOpen(open, persist && !sheetNow()); if (open && sheetNow()) u.layout.panel.scrollTop = 0; syncFiltersBtn(); }
  function syncFiltersBtn() {
    if (!u.filtersBtn) return;
    const n = nFilters(), open = u.layout.isOpen();
    u.filtersBtn.textContent = 'Filtry' + (n ? ' (' + n + ')' : '') + (open ? ' ◂' : ' ▸');
    u.filtersBtn.setAttribute('aria-expanded', String(open));
    u.filtersBtn.classList.toggle('on', n > 0);
  }
  function sync() {
    if (u.search && u.search.value.trim() !== S.st.q) u.search.value = S.st.q;
    for (const c of u.filters) if (document.activeElement !== c.input) c.input.value = S.st.filters[c.f.key] || '';
    if (nFilters() > 0 && !u.layout.isOpen() && !sheetNow()) u.layout.setOpen(true, false);   // aktywny filtr zawsze widać (arkusz na wąskim ekranie — tylko licznik na przycisku)
    u.clearBtn.hidden = !LL.isFiltered(S.st, spec);
    syncFiltersBtn();
    if (o.onSync) o.onSync(S.st);
  }

  // ─── Dane ────────────────────────────────────────────────────────────────
  function fetchData(st, kind) {
    if (o.source) return cachedRead(o.source.action, o.source.params(st), { ttl: o.source.ttl, personal: o.source.personal, onUpdate: d => { try { S.data = d; prepare(); if (o.onData) o.onData(d, S.st); render(true); } catch (e) { renderFailed(e); } } });
    return o.load(st, kind || {});
  }
  /** Lista w całości (o.local): wyszukiwanie, filtry, sortowanie i strona po stronie przeglądarki; zaznaczenie przycinane do pasujących. */
  function prepare() {
    const d = S.data || { rows: [] }, st = S.st;
    if (!o.local) { S.view = S.all = d.rows || []; S.total = d.total; return; }
    // pola z „Szukaj w ▾” (search.fields[].value) mają pierwszeństwo przed local.searchFields
    const keys = searchIn(), sfv = u.searchIn && o.search.fields.every(x => typeof x.value === 'function') ? o.search.fields.filter(x => (keys ? keys.includes(x.key) : x.def !== false)) : null;
    const fieldsOf = sfv ? (x => sfv.map(fd => fd.value(x))) : (o.local.searchFields || (x => Object.values(x)));
    let rows = (d.rows || []).filter(r => LL.matchQuery(r, st.q, fieldsOf, matchSearch) && (!o.local.match || o.local.match(r, st)));
    if (o.select) LL.pruneSelection(S.sel, rows.map(rowId));
    // sortowanie: kolumna z `sort` albo jedno z `sorts` (kilka sortowań w jednym nagłówku) — z `value(r)` albo po polu
    const srt = LL.localSortOf(cols, st.sort);
    if (srt) rows = LL.sortRows(rows, { value: srt.value, num: srt.num, dir: st.dir });
    S.total = rows.length;
    S.all = rows;
    S.view = paged ? LL.pageSlice(rows, LL.clampPage(st.page, rows.length, st.size), st.size) : rows;
  }
  async function load(kind) {
    const my = ++S.seq, soft = !!(kind && kind.soft), mark = writeMark();   // soft = powrót na niezmienioną listę (mount → canKeep)
    if (soft) kind = undefined;
    S.err = null; S.renderErr = false;
    // pierwsze wczytanie: szkielet tabeli z prawdziwymi nagłówkami (na telefonie — karty), później stare dane przyciemnione
    if (!S.data) u.results.replaceChildren(loadingBox(o.loadingText || 'Wczytuję…', { variant: 'table', cols: visibleCols().map(c => LL.textOf(c.label)), check: !!o.select, rows: Math.min(8, S.st.size || 8), cards: o.cards !== false }));
    else if (!soft && !(kind && kind.background)) u.results.classList.add('fade');
    let d;
    try { d = await fetchData(S.st, kind); } catch (e) {
      if (my !== S.seq) return;
      S.err = e; u.results.classList.remove('fade');
      if (!S.data) { renderError(e); return; }
      render(); return;
    }
    if (my !== S.seq) return;
    if (soft && S.data && S.shown && sameData(S.data, d)) { S.data = d; keepRows(mark); return; }
    // w trakcie sprawdzania użytkownik zaczął zmieniać coś w tabeli (np. cenę): nie zabieramy mu wpisanej wartości, tylko mówimy, że są nowsze dane
    if (soft && !keepable()) { newerNotice(); return; }
    S.data = d || { rows: [] }; S.shown = null;
    u.results.classList.remove('fade');
    if (!o.local && paged && S.data.total != null) {
      const pages = LL.pageCount(S.data.total, S.data.pageSize || S.st.size);
      if (S.st.page > pages && S.data.total > 0) { set({ page: pages }, { replace: true }); return; }
    }
    // wyjątek przy przygotowaniu / rysowaniu (np. niepełna odpowiedź, błąd w komórce modułu) → komunikat w liście z „Spróbuj ponownie”,
    // zamiast globalnego paska z surowym „Cannot read properties…” i pustej karty
    try {
      prepare();
      if (u.live) u.live.loaded(S.data.stamp);
      if (u.fresh) u.fresh.set(S.data.syncedMs);
      if (o.onData) o.onData(S.data, S.st);
      // przejściowo: moduły wpisywały własne „dane z: …” do `info` — przy wspólnym znaczniku (pokazanym albo nie: bez czasu
      // synchronizacji moduł i tak pisze „dane z: —”) chowamy duplikat; zwalnia też miejsce przy strzałce zwijania paska
      if (u.fresh && o.info instanceof Element) o.info.hidden = /^\s*dane z:/i.test(o.info.textContent || '');
      const draw = () => render(true);
      if (soft || (kind && (kind.background || kind.manual))) keepScroll(draw); else draw();
      S.shown = { key: stateKey(), at: Date.now(), mark };
    } catch (e) { renderFailed(e); }
  }
  // ─── Powrót na listę (`keepOnReturn`) ───
  // Ten sam widok, dane sprzed chwili i żadnego zapisu w tej karcie od ich pobrania → wiersze zostają od razu (bez przyciemnienia), a serwer
  // sprawdzamy w tle: te same dane = nic się nie przerysowuje, inne = lista podmienia się w miejscu. Po zapisie — zwykłe wczytanie (przyciemnione).
  const KEEP_MS = 5 * 60 * 1000;
  const stateKey = () => LL.writeState(S.st, spec) + '|' + JSON.stringify(spec.mem);
  const keepable = () => (typeof o.keepOnReturn === 'function' ? !!o.keepOnReturn() : !!o.keepOnReturn);
  const canKeep = () => keepable() && LL.keepOnReturn(S.shown, { key: stateKey(), now: Date.now(), mark: writeMark(), maxAgeMs: KEEP_MS }) && !S.err && !S.only && !!u.results.querySelector('#' + p + 'Table');
  const sameData = (a, b) => { const f = d => JSON.stringify({ ...d, syncedMs: 0, stamp: 0 }); return !!b && f(a) === f(b); };
  /** Dane bez zmian: tabela zostaje, odświeżają się tylko znacznik świeżości, liczniki modułu (onData) i zapamiętany wiersz. */
  function keepRows(mark) {
    try {
      prepare();
      if (u.live) u.live.loaded(S.data.stamp);
      if (u.fresh) u.fresh.set(S.data.syncedMs);
      if (o.onData) o.onData(S.data, S.st);
      if (u.fresh && o.info instanceof Element) o.info.hidden = /^\s*dane z:/i.test(o.info.textContent || '');
      S.shown = { key: stateKey(), at: Date.now(), mark };
    } catch (e) { renderFailed(e); }
  }
  function newerNotice() {
    if (document.getElementById(p + 'Newer')) return;
    S.shown = null;
    u.results.prepend(el('div', { class: 'notice info', role: 'status', id: p + 'Newer' }, 'Na liście są nowsze dane. Zapisz albo cofnij swoje zmiany, a potem ',
      el('button', { type: 'button', class: 'link', onclick: () => load() }, 'wczytaj listę ponownie')));
  }
  /** Wyjątek przy rysowaniu: zgłoś (raport błędów, bez globalnego paska), porzuć dane i pokaż komunikat z ponowieniem. */
  function renderFailed(e) {
    reportHandled(e);
    S.data = null; S.err = e; S.renderErr = true; S.viewKey = null;
    u.results.classList.remove('fade');
    u.results.replaceChildren(el('div', { class: 'empty error', role: 'alert', id: p + 'RenderErr' },
      el('div', null, 'Nie udało się pokazać listy — dane przyszły w nieoczekiwanej postaci. Spróbuj ponownie; jeśli błąd wróci, odśwież stronę albo zgłoś go.'),
      el('div', null, retryBtn()), errorDetails((e && e.message) || String(e))));
    try { renderBar(); } catch { /* pasek zaznaczenia nie może zasłonić komunikatu */ }
  }
  /** Odświeżenie bez skoku: przewinięcie strony i poziome przewinięcie tabeli zostają. */
  function keepScroll(fn) {
    const y = window.scrollY, w = u.results.querySelector('.table-wrap'), x = w ? w.scrollLeft : 0;
    fn();
    const w2 = u.results.querySelector('.table-wrap');
    if (w2 && x) w2.scrollLeft = x;
    if (Math.abs(window.scrollY - y) > 1) window.scrollTo(window.scrollX, y);
  }
  function retryBtn() { return el('button', { type: 'button', class: 'secondary', id: p + 'Retry', onclick: () => load() }, 'Spróbuj ponownie'); }
  function renderError(e) {
    const custom = o.errorBox && o.errorBox(e, () => load());
    u.results.replaceChildren(custom || el('div', { class: 'empty error', role: 'alert' }, (o.errorText || 'Nie udało się wczytać listy') + ': ' + ((e && e.message) || 'błąd') + ' ',
      ...(o.errorExtra ? [o.errorExtra()] : []), el('div', null, retryBtn())));
    renderBar();
  }

  // ─── Widok ───────────────────────────────────────────────────────────────
  function headCell(c) {
    const key = LL.sortKeyOf(c);
    const label = LL.textOf(c.label), tip = LL.textOf(c.tip);
    const col = { label, tip: tip || label, num: c.num, firstDir: c.firstDir, sort: key || null, sorts: c.sorts, tipHeader: c.tipHeader != null ? c.tipHeader : !!tip && tip !== label };
    const th = sortTh(col, S.st, (sort, dir) => set({ sort, dir }));
    return u.widths ? u.widths.decorate(th, c.key, label) : th;
  }
  /** Rysowanie; poza load (np. lv.render(), zmiana kolumn, odświeżenie z pamięci) z tym samym zabezpieczeniem przed wyjątkiem. */
  function render(guarded) {
    if (guarded === true) { renderView(); return; }
    try { renderView(); } catch (e) { renderFailed(e); }
  }
  function renderView() {
    if (!S.data) { if (S.err && !S.renderErr) renderError(S.err); return; }   // po wyjątku rysowania zostaje jego komunikat
    // ten sam widok (strona, sort, filtry, tryb „tylko zaznaczone”) → zachowaj przewinięcie tabeli (pionowe i poziome) i strony;
    // inny widok (nowa strona, filtr) zaczyna od góry tabeli, jak dotąd
    const key = LL.writeState(S.st, spec) + '|' + S.only + '|' + JSON.stringify(spec.mem), oldWrap = u.results.querySelector('.table-wrap');
    const keep = key === S.viewKey && oldWrap ? { top: oldWrap.scrollTop, left: oldWrap.scrollLeft, y: window.scrollY } : null;
    S.limit = LL.chunkLimit(S.limit, chunk, key === S.viewKey);
    if (key !== S.viewKey) S.lastId = null;   // zakres Shift + klik liczy się w obrębie jednego widoku
    S.viewKey = key;
    // fokus klawiatury (pole wyboru, sortowanie, strony) wraca na ten sam element po przerysowaniu — inaczej spadał na początek strony
    const a = document.activeElement, fid = a && a.id && u.results.contains(a) ? a.id : '';
    renderNow();
    if (keep) {
      const w = u.results.querySelector('.table-wrap');
      if (w) { if (keep.top) w.scrollTop = keep.top; if (keep.left) w.scrollLeft = keep.left; }
      if (Math.abs(window.scrollY - keep.y) > 1) window.scrollTo(window.scrollX, keep.y);
    }
    if (fid && (!document.activeElement || document.activeElement === document.body)) { const n = document.getElementById(fid); if (n) n.focus({ preventScroll: true }); }
  }
  function renderNow() {
    const st = S.st, vc = visibleCols();
    if (S.only && !S.sel.size) S.only = false;
    const list = S.only ? [...S.sel.values()] : o.view ? o.view(S.view, S.data) : S.view;
    // lista bez stron: porcja wierszy (kolejne przy przewijaniu); zaznaczanie i liczby obejmują całą listę
    const rows = !paged && !S.only ? list.slice(0, S.limit) : list;
    const ids = rows.map(rowId);
    // pole w nagłówku: wiersze tej strony albo (`select.mode: 'all'`) wszystkie pasujące do filtrów, ze wszystkich stron
    const headRows = () => (allMode && !S.only ? S.all : rows).filter(r => !noSel(r));
    const nAll = allMode ? headRows().length : 0;
    const head = el('tr', null, o.select ? el('th', { class: 'c', onclick: tapCheck }, el('input', { type: 'checkbox', id: p + 'SelAll',
      'aria-label': allMode ? 'Zaznacz wszystkie pasujące do filtrów' : 'Zaznacz wszystkie na tej stronie', disabled: allMode && !nAll,
      title: allMode ? (nAll ? 'Zaznacza wszystkie pozycje pasujące do filtrów (' + nAll + ', ' + (paged ? 'ze wszystkich stron' : 'cała lista') + '), a gdy wszystkie są zaznaczone — czyści zaznaczenie' : 'Brak pozycji do zaznaczenia')
        : 'Zaznacz lub odznacz wszystkie pozycje na tej stronie (zaznaczenie z innych stron zostaje)',
      onchange: () => { const hr = headRows(), on = LL.headSelects(S.sel, hr.map(rowId)); for (const r of hr) { if (on) S.sel.set(rowId(r), r); else S.sel.delete(rowId(r)); } selChanged(); } })) : null, vc.map(headCell));
    const body = el('tbody');
    const rowNode = r => {
      const id = rowId(r);
      return el('tr', { ...(o.rowAttrs ? o.rowAttrs(r) : {}), class: [o.open ? 'pick' : '', S.sel.has(id) ? 'sel' : '', o.rowClass ? o.rowClass(r) : ''].filter(Boolean).join(' ') || null, 'data-id': id, 'data-nosel': noSel(r) ? '1' : null, onclick: o.open ? tapOpen(() => o.open(r)) : null },
        o.select ? el('td', { class: 'c', onclick: tapCheck }, el('input', { type: 'checkbox', id: p + 'Cb_' + id, 'aria-label': 'Zaznacz: ' + (o.select.label ? o.select.label(r) : id), checked: S.sel.has(id) && !noSel(r), disabled: !!noSel(r), title: noSel(r) || null,
          onchange: ev => { if (ev.target.checked) S.sel.set(id, r); else S.sel.delete(id); selChanged(); } })) : null,
        vc.map(c => td(c, c.cell ? c.cell(r, api) : r[c.key])));
    };
    for (const r of rows) body.append(rowNode(r));
    const span = vc.length + (o.select ? 1 : 0);
    if (!rows.length) body.append(el('tr', { class: 'lv-empty' }, emptyCell(st, span)));
    const more = rows.length < list.length ? moreRow(rows.length, list.length, span) : null;
    if (more) body.append(more);
    const foot = o.foot ? [].concat(o.foot(S.all, S.data, st) || []).filter(x => x != null) : [];
    u.results.replaceChildren(S.err ? el('div', { class: 'notice error', role: 'alert' }, 'Nie udało się odświeżyć — pokazuję poprzednie dane. ', retryBtn()) : null,
      ...(o.above ? [].concat(o.above(S.data, st) || []) : []),
      S.only ? el('div', { class: 'notice info', id: p + 'OnlySel', role: 'status' }, 'Pokazuję tylko zaznaczone (' + rows.length + ') — ze wszystkich stron. ',
        el('button', { type: 'button', class: 'link', onclick: () => { S.only = false; render(); } }, 'Wróć do listy')) : null,
      el('div', { class: 'table-wrap' }, el('table', { id: p + 'Table', class: 'lv-table' + (o.cards === false ? '' : ' lv-cards') + (o.tableClass ? ' ' + o.tableClass : '') }, el('thead', null, head), body,
        foot.length ? el('tfoot', null, el('tr', { id: p + 'Foot' }, el('td', { colspan: String(span) }, foot))) : null)),
      S.only || !paged ? null : pagerNode());
    if (u.below) u.below.replaceChildren(...[].concat(o.below(S.data, st) || []).filter(x => x != null));
    if (u.sheetDone) { const t = o.local ? S.total : S.data.total; u.sheetDone.textContent = 'Pokaż wyniki' + (t != null ? ' (' + t + ')' : ''); }
    // Shift + klik w pole wyboru = zakres od poprzednio klikniętego wiersza (stan jak klikniętego pola)
    if (o.select) body.addEventListener('click', ev => {
      const cb = ev.target.closest && ev.target.closest('td.c input[type=checkbox]'); if (!cb) return;
      // zapamiętane id, nie pozycja: lista może się przerysować po każdym zaznaczeniu (`select.onChange`)
      const i = ids.indexOf(cb.closest('tr').dataset.id), from = S.lastId == null ? -1 : ids.indexOf(S.lastId);
      S.lastId = ids[i];
      if (!ev.shiftKey || from < 0 || from === i) return;
      for (const k of LL.rangeBetween(from, i)) { const r = rows[k]; if (noSel(r)) continue; if (cb.checked) S.sel.set(ids[k], r); else S.sel.delete(ids[k]); }
      selChanged();
    });
    // klik w wiersz (np. numer zamówienia) zapamiętuje go — po powrocie z karty jest podświetlony i ↓ / ↑ idą od niego
    // (pole wyboru nie — samo zaznaczanie nie „otwiera” wiersza, a zapamiętany wiersz wymusza przeliczenie układu przy każdym przerysowaniu)
    body.addEventListener('click', ev => { const tr = ev.target.closest && ev.target.closest('tr[data-id]'); if (tr && !ev.target.closest('td.c')) noteRow(p + 'Table', tr.dataset.id); });
    S.draw = { body, rows, ids, list, span, rowNode };
    noteRecords(body);
    syncSel();
    if (!emb) restoreRow(p + 'Table');
    if (more) watchMore(more);
    // zaczep po każdym narysowaniu (np. dodatki w nagłówku tabeli, id ramki przewijania) — synchronicznie, przed następną klatką
    if (o.afterRender) o.afterRender(api, { table: u.results.querySelector('#' + p + 'Table'), rows, all: list });
  }
  /** Wiersz „Pokazano N z M — kolejne przy przewijaniu” + „Pokaż kolejne” (lista bez stron). */
  function moreRow(shown, total, span) {
    const next = Math.min(chunk, total - shown);
    return el('tr', { id: p + 'More', class: 'lv-more' }, el('td', { colspan: String(span), class: 'muted small' },
      'Pokazano ' + shown + ' z ' + total + ' — kolejne pojawią się przy przewijaniu. ',
      el('button', { type: 'button', class: 'link', id: p + 'MoreBtn', title: 'Dorysuj kolejne pozycje (zaznaczanie i liczby i tak obejmują całą listę)', onclick: growMore }, 'Pokaż kolejne ' + next)));
  }
  /** Kolejność rekordów dla „‹ ›” na karcie. */
  function noteRecords(body) {
    if (!emb) rememberRecords([...body.querySelectorAll('tr[data-id]')].map(tr => { const a = tr.querySelector('a[href^="#/"]'); return a ? a.getAttribute('href') : ''; }));
  }
  /** Kolejna porcja: dopisujemy tylko nowe wiersze — narysowane zostają (fokus, rozwinięcia, przewinięcie). */
  function growMore() {
    if (u.moreObs) { u.moreObs.disconnect(); u.moreObs = null; }
    const g = S.draw, old = document.getElementById(p + 'More');
    S.limit += chunk;
    if (!g || !old || old.parentNode !== g.body) { render(); return; }
    try {
      const hadFocus = old.contains(document.activeElement), from = g.rows.length, next = g.list.slice(from, S.limit);
      for (const r of next) { g.rows.push(r); g.ids.push(rowId(r)); }   // te same tablice, z których korzysta zaznaczanie (Shift + klik, pole w nagłówku)
      const more = g.rows.length < g.list.length ? moreRow(g.rows.length, g.list.length, g.span) : null;
      old.replaceWith(...next.map(g.rowNode), ...(more ? [more] : []));
      noteRecords(g.body);
      if (o.select) syncSel();
      if (more) { watchMore(more); if (hadFocus) more.querySelector('button').focus({ preventScroll: true }); }
    } catch (e) { renderFailed(e); }
  }
  function watchMore(row) {
    if (u.moreObs) { u.moreObs.disconnect(); u.moreObs = null; }
    if (typeof IntersectionObserver === 'undefined') return;
    // tabela z własnym przewijaniem: zapas liczony od jej ramki (rootMargin okna nie działa w przewijanym kontenerze) — kolejne wiersze są, zanim się do nich dojedzie
    const wrap = row.closest('.table-wrap'), own = wrap && wrap.scrollHeight > wrap.clientHeight + 1 && getComputedStyle(wrap).overflowY !== 'hidden';
    u.moreObs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && row.isConnected) growMore(); }, { root: own ? wrap : null, rootMargin: '600px 0px' });
    u.moreObs.observe(row);
  }
  /** Zmiana zaznaczenia przez użytkownika: `select.onChange(api)` (moduł może przeliczyć i przerysować listę — zwraca wtedy true), potem pola i pasek. */
  function selChanged() {
    if (o.select.onChange && o.select.onChange(api) === true) return;
    syncSel();
  }
  /** Pusta tabela: ∅ + co się stało + co dalej. Po filtrach — „Wyczyść filtry” jako link (adres listy bez filtrów; środkowy klik też działa). */
  function emptyCell(st, colspan) {
    const filtered = LL.isFiltered(st, spec);
    const base = { tag: 'td', colspan, id: p + 'Empty' };
    if (o.emptyBox) { const n = emptyState({ ...base, text: '' }); n.replaceChildren(...[].concat(o.emptyBox(st, filtered)).filter(x => x != null)); return n; }
    if (filtered) {
      const hint = o.emptyFilteredHint || 'Zmień wyszukiwaną frazę lub filtry albo wyczyść je, żeby zobaczyć całą listę.';
      // lista osadzona nie ma adresu — „Wyczyść filtry” to przycisk
      if (emb) return emptyState({ ...base, text: o.emptyFiltered || 'Brak wyników', hint,
        action: el('button', { type: 'button', class: 'secondary', id: p + 'EmptyClear', title: 'Usuń wyszukiwanie i wszystkie filtry tej listy', onclick: clear }, 'Wyczyść filtry') });
      const href = hrefOf(LL.patchState(st, { q: '', filters: {}, ...((spec.extra && spec.extra.clear) || {}) }));
      return emptyState({ ...base, text: o.emptyFiltered || 'Brak wyników', hint,
        action: { href, id: p + 'EmptyClear', label: 'Wyczyść filtry', tip: 'Usuń wyszukiwanie i wszystkie filtry tej listy',
          onclick: ev => { if (ev.button || ev.ctrlKey || ev.metaKey || ev.shiftKey) return; ev.preventDefault(); clear(); } } });
    }
    return emptyState({ ...base, text: o.empty || 'Jeszcze nic tu nie ma', hint: o.emptyHint || null, action: o.emptyAction ? o.emptyAction() : null });
  }
  function pagerNode() {
    const d = S.data, st = S.st, size = o.local ? st.size : (d.pageSize || st.size);
    const onSize = n => { if (o.sizeStore) store(o.sizeStore, n); set({ size: n }); };
    const sizes = spec.sizes.length > 1 ? spec.sizes : null;
    const total = o.local ? S.total : d.total;
    // lista osadzona mieszcząca się na jednej stronie — bez paska stron (zwarta tabela w środku innego widoku)
    if (emb && total != null && total <= size) return null;
    if (total != null) return pager({ prefix: p, page: LL.clampPage(st.page, total, size), pages: LL.pageCount(total, size), total, noun: o.noun || ['pozycja', 'pozycje', 'pozycji'], onPage: n => set({ page: n }), sizes, size: st.size, onSize });
    // Liczba wszystkich nieznana (API podaje tylko „jest następna strona”)
    const hasNext = !!d.hasNext, hasPrev = st.page > 1;
    return el('div', { class: 'ord-pager' },
      el('div', { class: 'pg-nav' },
        el('button', { type: 'button', class: 'secondary pg-btn', id: p + 'Prev', disabled: !hasPrev, 'aria-label': 'Poprzednia strona', title: hasPrev ? 'Poprzednia strona' : 'To pierwsza strona', onclick: () => set({ page: st.page - 1 }) }, '‹'),
        el('span', { class: 'muted', id: p + 'PageNo', title: 'Selly nie podaje liczby wszystkich pozycji w tej sekcji — tylko czy jest następna strona' }, 'Strona ' + st.page),
        el('button', { type: 'button', class: 'secondary pg-btn', id: p + 'Next', disabled: !hasNext, 'aria-label': 'Następna strona', title: hasNext ? 'Następna strona' : 'To ostatnia strona', onclick: () => set({ page: st.page + 1 }) }, '›')),
      el('span', { class: 'muted' }, cnt((d.rows || []).length, ...(o.noun || ['pozycja', 'pozycje', 'pozycji'])) + ' na stronie'),
      sizes ? el('label', { class: 'field-inline', title: 'Ile pozycji pokazać na jednej stronie' }, 'Na stronie',
        el('select', { id: p + 'PageSize', 'aria-label': 'Pozycji na stronie', onchange: ev => onSize(Number(ev.target.value)) }, sizes.map(n => el('option', { value: String(n), selected: n === st.size }, String(n))))) : null);
  }

  // ─── Zaznaczenie ─────────────────────────────────────────────────────────
  function syncSel() {
    if (!o.select) return;
    const trs = [...u.results.querySelectorAll('#' + p + 'Table > tbody > tr[data-id]:not([data-nosel])')];
    for (const tr of trs) {
      const on = S.sel.has(tr.dataset.id); tr.classList.toggle('sel', on);
      const cb = tr.querySelector('td.c input[type=checkbox]'); if (cb) cb.checked = on;
    }
    const all = u.results.querySelector('#' + p + 'SelAll');
    if (all) {
      const hid = allMode && !S.only ? S.all.filter(r => !noSel(r)).map(rowId) : trs.map(t => t.dataset.id);
      const i = LL.selectionInfo(S.sel, hid); all.checked = i.all; all.indeterminate = i.some;
    }
    renderBar();
  }
  function renderBar() {
    if (!u.bar) return;
    // `select.bar(rows, api)`: własny pasek zaznaczenia (element zastępuje pasek listy, także przy 0 zaznaczonych — moduł sam go chowa)
    if (o.select.bar) {
      const b = o.select.bar([...S.sel.values()], api);
      const nb = b instanceof Element ? b : el('div', { class: 'save-bar lv-bar', hidden: true });
      if (!nb.id) nb.id = p + 'Bulk';
      if (nb !== u.bar) { u.bar.replaceWith(nb); u.bar = nb; }
      return;
    }
    const n = S.sel.size;
    u.bar.hidden = n === 0;
    if (!n) { u.bar.replaceChildren(); return; }
    const pageIds = [...u.results.querySelectorAll('#' + p + 'Table > tbody > tr[data-id]:not([data-nosel])')].map(t => t.dataset.id);
    // dane doszły, gdy w pasku otwarte jest menu („Zmień status ▾”): przy tym samym zaznaczeniu pasek zostaje — menu nie znika spod kursora
    const picked = [...S.sel.values()];
    if (u.bar.querySelector('.menu-pop:not([hidden])') && u.barRows && JSON.stringify(u.barRows) === JSON.stringify(picked)) return;
    u.barRows = picked;
    const act = document.activeElement, fid = act && act.id && u.bar.contains(act) ? act.id : '';
    const i = LL.selectionInfo(S.sel, pageIds);
    const noun = o.select.noun || ['pozycję', 'pozycje', 'pozycji'];
    u.bar.replaceChildren(
      el('span', null, el('strong', { id: p + 'SelCount' }, 'Zaznaczono: ' + cnt(n, ...noun)),
        selOffNote({ prefix: p, off: i.off, only: S.only, onShow: () => { S.only = true; render(); }, onBack: () => { S.only = false; render(); },
          onUnselOff: () => { for (const k of [...S.sel.keys()]) if (!pageIds.includes(k)) S.sel.delete(k); selChanged(); } })),
      el('button', { type: 'button', class: 'ghost', id: p + 'SelClear', title: 'Odznacz wszystko (na wszystkich stronach)', onclick: () => { S.sel.clear(); if (o.select.onClear) o.select.onClear(); selChanged(); } }, 'Wyczyść zaznaczenie'),
      el('span', { class: 'spacer' }),
      ...[].concat(o.select.actions ? o.select.actions(picked, api) : []));
    if (fid) { const f = document.getElementById(fid); if (f && f !== document.activeElement) f.focus({ preventScroll: true }); }
  }

  const api = {
    node: null, spec, u,
    /** Wybrane pola wyszukiwania („Szukaj w ▾”) — tablica kluczy albo null (wszystkie domyślne); moduł przekazuje je serwerowi (np. searchIn). */
    searchIn: () => searchIn(),
    get state() { return S.st; },
    get data() { return S.data; },
    get rows() { return S.view; },
    /** Wszystkie wiersze pasujące do wyszukiwania i filtrów, posortowane — ze wszystkich stron (eksport, kopiowanie). */
    allRows: () => S.all.slice(),
    get total() { return S.total; },
    selection: S.sel,
    selectedRows: () => [...S.sel.values()],
    clearSelection() { S.sel.clear(); syncSel(); },
    /** Po zmianie `selection` z zewnątrz (np. usunięcie obsłużonych): odśwież pola wyboru i pasek. */
    syncSelection: () => syncSel(),
    /** Wejście na listę (z routera): stan z adresu, wczytanie danych. */
    mount(query) {
      if (!S.built) build();
      const qget = k => (query && query.get(k)) || '';
      // osadzona: stan w pamięci — pierwsze wejście = wartości domyślne (albo `query`), kolejne zostawiają sortowanie, stronę i filtry
      if (hasMem) spec.mem = listMem.recall(memKey);   // wejście z kafla, menu albo linku: bez frazy z poprzedniego szukania
      if (!emb || !S.st || query) S.st = LL.readState(qget, spec, o.sizeStore ? store(o.sizeStore) : undefined);
      if (!paged) S.st.page = 1;   // lista bez stron: stare ?page= nie ma znaczenia
      // fraza przekazana poza adresem (paleta Ctrl+K: NIP, e-mail — recents.handQ)
      const handed = emb ? '' : takeQ(o.route);
      if (handed) { S.st.q = handed; S.st.page = 1; LL.keepMem(S.st, spec); }
      // link z frazą / danymi osobowymi (memQ, filtr mem): wartość do pamięci karty, adres bez niej (zastąpiony wpis historii)
      if (!emb && LL.inLink(qget, spec)) {
        LL.keepMem(S.st, spec); LL.dropMem(query, spec);   // także z parametrów trasy: moduł pokazuje ten sam widok ponownie bez nowej nawigacji
        try { history.replaceState(history.state, '', '#' + o.route + LL.writeState(S.st, spec)); } catch (e) { /* bez historii */ }
      }
      noteMem();
      if (!emb && /^\/[a-z0-9-]+$/.test(o.route || '')) rememberList(o.route.slice(1), location.hash);   // „← Wróć do listy” po F5 i z karty rekordu
      sync();
      syncSearchIn();
      // skróty listy (F C / R N J K Enter X) — te same litery na każdej liście; moduł może dopisać swoje (registerListKeys), `keys: false` wyłącza
      // (lista osadzona — kilka na jednej trasie — domyślnie bez skrótów; `keys: { screen }` je włącza)
      if (o.keys !== false && (!emb || o.keys)) {
        const add = [...(o.headActions || []), ...(o.actions || [])].find(n => n && n.matches && n.matches('.primary, .btn-primary, .btn-primary-link, .zs-add') && /^\s*(\+|Dodaj|Now)/.test(n.textContent));
        registerListKeys({ auto: true, screen: (o.keys && o.keys.screen) || shortcuts.screen(), table: p + 'Table', filters: u.filtersBtn, cols: u.cols ? (o.columnsId || p + 'Cols') : null, search: u.search,
          select: !!o.select, refresh: u.live ? p + 'LiveBtn' : u.fresh ? p + 'FreshBtn' : null, add, addLabel: add ? add.textContent.replace(/^[\s+]+/, '').trim().toLowerCase() : '' });
      }
      if (u.live) u.live.start();
      if (!canKeep()) return load();
      u.results.classList.remove('fade');
      for (const tr of u.results.querySelectorAll('tr.live-chg')) tr.classList.remove('live-chg');   // „właśnie zmienione” dotyczyło poprzedniej wizyty
      if (!emb) { noteRecords(u.results); restoreRow(p + 'Table'); }
      return load({ soft: true });
    },
    stop() { S.seq++; if (u.live) u.live.stop(); if (u.fresh) u.fresh.stop(); if (u.moreObs) { u.moreObs.disconnect(); u.moreObs = null; } },
    reload: kind => load(kind),
    /** Otwarcie / zwinięcie panelu filtrów z kodu modułu (persist = zapamiętaj wybór). */
    openFilters(open, persist) { setPanel(open, !!persist); },
    /** Czy panel filtrów jest teraz arkuszem (wąski ekran + `filterSheet`) — moduł nie powinien go wtedy otwierać sam. */
    sheetMode: () => sheetNow(),
    /** Odświeżenie widoku bez pobierania (np. zwinięcie gałęzi drzewa, nowe nazwy w kolumnie). */
    render: () => { try { prepare(); render(true); } catch (e) { renderFailed(e); } },
    set, setFilter, clear,
    /** Opcje listy filtra (np. z meta po wczytaniu): [[wartość, etykieta]]. */
    setOptions(key, opts) { const c = u.filters && u.filters.find(x => x.f.key === key); if (c && JSON.stringify(S.filterOpts[key]) !== JSON.stringify(opts)) fillSelect(c, opts); },
    hrefOf: st => hrefOf(st || S.st),
  };
  function hrefOf(st) { return emb ? '' : '#' + o.route + LL.writeState(st, spec); }
  /** Listy nie da się zbudować: zgłoszenie (konsola, raport błędów) i komunikat w miejscu listy; metody nic nie robią, więc moduł i reszta ekranu działają. */
  function broken(e) {
    reportHandled(e);
    if (!S.st) S.st = LL.readState(() => '', { sorts: [], filters: [], sizes: [50], defaultSize: 50 });
    u.results = u.results || el('div');
    api.node = el('div', { class: 'card lv' }, el('div', { class: 'empty error', role: 'alert', id: (p || 'lv') + 'ConfigErr' },
      el('div', null, 'Nie udało się otworzyć tej listy — to błąd panelu, nie Twoich danych. Odśwież stronę, a jeśli błąd wróci, zgłoś go.'), errorDetails((e && e.message) || String(e))));
    for (const k of ['mount', 'reload']) api[k] = () => Promise.resolve();
    for (const k of ['stop', 'render', 'set', 'setFilter', 'clear', 'openFilters', 'setOptions', 'clearSelection', 'syncSelection']) api[k] = () => {};
    api.hrefOf = () => (o.route ? '#' + o.route : '');
  }
  if (fatal) broken(new Error(fatal));
  else try { build(); } catch (e) { broken(e); }
  return api;
}

// ─── „Widoki ▾” (dawniej core/listViews.js; tu, żeby lista nie ładowała osobnego pliku) ───
/**
 * o: { id (prefiks id: <id>Views, <id>ViewDlg, <id>ViewName, <id>ViewSave, <id>ViewAdd), route, storeKey, presets: [[nazwa, qs | () => qs, opis]],
 *      dropQ (nie zapamiętuj i nie porównuj wyszukiwanej frazy — listy z danymi osób), hrefOf() → adres listy z bieżącym stanem, example? }
 * → [przycisk, węzeł okna zapisu]
 */
export function listViewsMenu(o) {
  const p = o.id, drop = !!o.dropQ;
  const read = () => { try { return LL.parseViews(localStorage.getItem(o.storeKey), drop); } catch (e) { return []; } };
  const write = list => { try { localStorage.setItem(o.storeKey, JSON.stringify(list.slice(0, LL.VIEWS_MAX))); return true; } catch (e) { flash('', 'Nie udało się zapamiętać widoku — przeglądarka blokuje pamięć strony'); return false; } };
  const curQs = () => LL.qsOfHref(o.hrefOf(), drop);
  const open = qs => go(o.route + (qs ? '?' + qs : ''));
  const qsOf = q => (typeof q === 'function' ? q() : q);
  const host = el('span', { id: p + 'ViewDlg' });
  function saveDialog() {
    const qs = curQs();
    if (!qs) { flash('', 'Najpierw ustaw filtry albo sortowanie — wtedy będzie co zapamiętać'); return; }
    const nm = el('input', { type: 'text', id: p + 'ViewName', maxlength: String(LL.VIEW_NAME_MAX), 'aria-label': 'Nazwa widoku', placeholder: o.example || 'np. Mój widok' });
    const close = () => host.replaceChildren();
    const ok = () => {
      const name = nm.value.trim();
      if (!name) { nm.focus(); return; }
      if (write(LL.upsertView(read(), name, qs))) { close(); flash('', 'Zapamiętano widok „' + name.slice(0, LL.VIEW_NAME_MAX) + '” — znajdziesz go w „Widoki ▾”'); }
    };
    host.replaceChildren(el('div', { class: 'card ord-dialog', role: 'dialog', 'aria-label': 'Zapisz widok' }, el('h3', null, 'Zapisać bieżący widok?'),
      el('p', { class: 'muted small' }, (drop ? 'Zapamiętamy filtry i sortowanie (wyszukiwanej frazy nie zapisujemy — mogą w niej być dane osób). ' : 'Zapamiętamy wyszukiwanie, filtry i sortowanie. ') + 'Widok zostaje w tej przeglądarce (na tym urządzeniu).'),
      field('Nazwa widoku', nm), el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', onclick: close }, 'Anuluj'),
        el('button', { type: 'button', class: 'primary', id: p + 'ViewSave', onclick: ok }, 'Zapisz widok'))));
    nm.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); ok(); } });
    nm.focus();
  }
  const btn = menuButton({ id: p + 'Views', label: 'Widoki', cls: 'secondary', title: 'Gotowe i własne widoki listy: zapamiętane filtry i sortowanie' + (drop ? '' : ' oraz wyszukiwanie'), items: () => {
    const mine = read(), cur = LL.normQs(curQs(), drop);
    return [
      ...(mine.length ? [{ heading: 'Moje widoki' }, ...mine.map(v => ({ label: v.name, active: LL.normQs(v.qs, drop) === cur, title: 'Otwiera zapamiętany widok', run: () => open(v.qs) }))] : []),
      { heading: 'Gotowe widoki' },
      ...o.presets.map(([label, q, tip]) => ({ label, title: tip, active: LL.normQs(qsOf(q), drop) === cur, run: () => open(qsOf(q)) })),
      { heading: 'Zarządzanie' },
      { label: 'Zapisz bieżący widok…', id: p + 'ViewAdd', title: 'Zapamiętuje bieżące filtry i sortowanie pod własną nazwą', run: saveDialog },
      ...mine.map(v => ({ label: 'Usuń widok „' + v.name + '”', title: 'Usuwa zapamiętany widok z tej przeglądarki', run: () => { if (write(read().filter(x => x.name !== v.name))) flash('', 'Usunięto widok „' + v.name + '”'); } })),
    ];
  } });
  return [btn, host];
}
