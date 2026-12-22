// Produkty → „Co nie gra” (#/produkty/co-nie-gra): braki danych i różnice względem odpowiednika z poprzedniego roku.
// Dane: products:issues (Worker liczy wg shared/productCheck.js — słownik w lib/productCheck.js), bez parametrów; filtry działają w przeglądarce.
// Stan widoku w adresie: ?q=&lv=wazne,uwaga&all=1&cmp=1&g=<klucz otwartej grupy> (tylko wartości różne od domyślnych).
// Pasek zakładek (Lista / Co nie gra / Tryb magazynowy) rysuje produkty.js.
import { el, pageToolbar, loadingBox, emptyState, toggleSwitch, downloadMenuButton, isUnavailable, syncedLabel } from '../core/ui.js?v=da35fdbf';
import { cachedRead } from '../core/cache.js?v=da35fdbf';
import { go } from '../core/router.js?v=da35fdbf';
import { PC } from '../lib/productCheck.js?v=da35fdbf';

const PATH = '/produkty/co-nie-gra';
const PAGE = 100;
const LV_TIP = { wazne: 'uwagi, które najpewniej wymagają poprawy (np. brak wagi produktu w sprzedaży, różnica powyżej 25%)',
  uwaga: 'uwagi warte sprawdzenia (np. różnica 5–25% względem odpowiednika)', info: 'drobne uwagi i różnice do 5%' };
const LV_NAME = { wazne: 'Ważne', uwaga: 'Uwaga', info: 'Informacje' };
// zakładka karty produktu, w której poprawia się dany rodzaj uwagi
const FIX_TAB = { weight: 'wysylka', dims: 'wysylka', diffWeight: 'wysylka', diffDims: 'wysylka', loc: 'magazyn', negStock: 'magazyn', hiddenStock: 'magazyn',
  ean: 'podstawowe', cat: 'podstawowe', prd: 'podstawowe', price: 'ceny', vat: 'ceny', purchase: 'ceny', diffVat: 'ceny', desc: 'opisy', photo: 'zdjecia',
  seoTitle: 'seo', seoDesc: 'seo', seoTitleLong: 'seo', seoDescLong: 'seo', seoDupTitle: 'seo', seoDupUrl: 'seo', seoOldYear: 'seo' };
const LIST_UW = ['diffWeight', 'diffDims', 'diffVat', 'negStock', 'hiddenStock', 'seoTitle', 'seoDesc', 'seoTitleLong', 'seoDescLong', 'seoDupTitle', 'seoDupUrl', 'seoOldYear'];
const GRID_UW = ['diffWeight', 'diffDims', 'seoTitle', 'seoDesc', 'seoTitleLong', 'seoDescLong', 'seoDupTitle', 'seoOldYear'];
const GRID_BRAK = ['weight', 'dims', 'ean'];
const LIST_BRAK = { weight: 'weight', dims: 'dims', loc: 'loc', ean: 'ean', photo: 'photo', desc: 'desc', vat: 'vat', purchase: 'purchase', price: 'price', cat: 'category' };
const WM_BRAK = ['weight', 'dims', 'loc', 'ean'];
const RODZINY = '#/raporty?v=rodziny';

const norm = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');
const unitOf = k => { const u = (PC.ISSUES[k] || {}).unit; return u ? ' ' + u : ''; };
const isCmp = it => !!it.ref || String(it.k).indexOf('diff') === 0;
const plural = (n, a, b, c) => (n === 1 ? a : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? b : c);
const inSale = r => r.v === 1 || Number(r.q) > 0;
const pctText = p => String(p).replace('.', ',') + '%';

function parse(query) {
  const g = n => (query && query.get && query.get(n)) || '';
  const lv = g('lv').split(',').filter(x => PC.LEVELS.includes(x));
  return { q: g('q'), lv: lv.length ? PC.LEVELS.filter(x => lv.includes(x)) : PC.LEVELS.slice(), all: g('all') === '1', cmp: g('cmp') === '1', g: PC.ISSUES[g('g')] ? g('g') : '' };
}
function hashFor(st) {
  const p = new URLSearchParams();
  if (st.q) p.set('q', st.q);
  if (st.lv.length !== PC.LEVELS.length) p.set('lv', st.lv.join(','));
  if (st.all) p.set('all', '1');
  if (st.cmp) p.set('cmp', '1');
  if (st.g) p.set('g', st.g);
  const s = p.toString();
  return PATH + (s ? '?' + s : '');
}

export function mount(box, o0) {
  let o = o0 || {}, st = parse(o.query), data = null, stopped = false, sig = '', timer = 0, cur = null, ui = {};
  const limit = new Map();
  const root = el('div', { class: 'pcg' });
  box.replaceChildren(root);

  const setState = patch => { st = { ...st, ...patch }; go(hashFor(st), { replace: true }); };

  // ── dane
  function loadErr(e) {
    if (stopped) return;
    if (isUnavailable(e)) { box.replaceChildren(o.unavailable ? o.unavailable() : el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Widok chwilowo niedostępny.'))); return; }
    root.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error', role: 'alert', id: 'pcgError' },
      el('p', null, el('strong', null, 'Nie udało się wczytać listy „Co nie gra”.')), el('p', null, 'Sprawdź połączenie i spróbuj ponownie.'),
      el('button', { type: 'button', class: 'secondary', id: 'pcgRetry', onclick: () => load(false) }, 'Spróbuj ponownie'))));
  }
  function load(fresh) {
    root.replaceChildren(el('div', { class: 'card' }, loadingBox('Wczytuję listę „Co nie gra”…', { variant: 'table' })));
    const p = fresh ? cachedRead('products:issues', {}, { fresh: true, personal: false })
      : cachedRead('products:issues', {}, { ttl: 5 * 60e3, personal: false, onUpdate: d => { if (!stopped && data) { data = d; sig = ''; paint(); } } });
    p.then(d => { if (stopped) return; data = d; sig = ''; cur = null; build(); }, loadErr);
  }

  // ── szkielet (raz na dane): nagłówek, pasek filtrów, miejsce na wyniki
  function build() {
    const d = data, nProd = d.products || 0;
    ui = {};
    ui.dl = downloadMenuButton('pcgDl', () => table(), 'pcgToast', false, { cls: 'secondary', title: 'Pobierz bieżący wynik (po filtrach) jako plik — jeden wiersz na uwagę' });
    ui.refresh = el('button', { type: 'button', class: 'secondary', id: 'pcgRefresh', title: 'Pobierz listę od nowa z kopii panelu (przelicza uwagi)', onclick: () => load(true) }, '↻ Odśwież');
    const how = el('details', { class: 'pcg-help', id: 'pcgHow' },
      el('summary', null, 'Jak to liczymy?'),
      el('ul', null,
        el('li', null, 'Odpowiednik to ten sam produkt z poprzedniego roku, np. „Korona OTK 2025” dla „Korona OTK 2026”. Bierzemy go z rodzin produktów z Raportów sprzedaży — rodziny poprawia administrator w ',
          el('a', { href: RODZINY, id: 'pcgFamLink' }, 'Raporty → Rodziny produktów'), '.'),
        el('li', null, 'Różnicę względem odpowiednika liczymy w % jego wartości: do 5% to informacja, 5–25% uwaga, powyżej 25% ważne. Brak, który odpowiednik ma uzupełniony, podnosi ważność o stopień.'),
        el('li', null, 'Licencje (produkty bez wysyłki) nie są sprawdzane pod kątem wagi, wymiarów ani lokalizacji.'),
        el('li', { id: 'pcgStats' }, 'Sprawdzono ' + nProd + ' ' + plural(nProd, 'produkt', 'produkty', 'produktów') + ', ' + (d.withRef || 0) + ' z nich ma odpowiednik. ',
          el('span', { class: 'muted', title: 'Kiedy panel policzył uwagi i kiedy ostatnio synchronizował produkty z Selly' },
            'Policzono: ' + syncedLabel(d.computedMs) + ' · kopia produktów z: ' + syncedLabel(d.syncedMs) + '.'))));
    ui.tabs = el('div', { class: 'tabs pcg-tabs', role: 'group', 'aria-label': 'Ważność uwag' }, PC.LEVELS.map(lv =>
      el('button', { type: 'button', class: 'tab pcg-tab pcg-tab-' + lv, id: 'pcgTab-' + lv, 'data-lv': lv, 'aria-pressed': 'true', onclick: () => toggleLv(lv) },
        el('span', null, LV_NAME[lv]), el('b', null, '0'))));
    ui.search = el('input', { type: 'search', id: 'pcgSearch', class: 'pcg-search', placeholder: 'Szukaj po nazwie lub ID', 'aria-label': 'Szukaj produktu po nazwie lub ID', value: st.q, autocomplete: 'off',
      oninput: ev => { clearTimeout(timer); const v = ev.target.value; timer = setTimeout(() => { if (!stopped && v !== st.q) setState({ q: v }); }, 150); } });
    ui.sale = toggleSwitch({ id: 'pcgSale', label: 'Tylko produkty w sprzedaży', checked: !st.all,
      tip: 'Włączone: pokazuje produkty widoczne w sklepie albo ze stanem większym od zera. Wyłączone: także ukryte, bez stanu.', onChange: v => setState({ all: !v }) });
    ui.cmp = toggleSwitch({ id: 'pcgCmp', label: 'Tylko porównanie z odpowiednikiem', checked: st.cmp,
      tip: 'Pokazuje tylko uwagi wynikające z odpowiednika z poprzedniego roku: różnice (waga, wymiary, VAT) oraz braki, które odpowiednik ma uzupełnione.', onChange: v => setState({ cmp: v }) });
    ui.res = el('div', { id: 'pcgRes', class: 'pcg-res' });
    const found = d.found != null ? d.found : (d.rows || []).length;
    const rd = d.ready || null, rdOk = rd && rd.avg != null;
    ui.ready = rdOk ? el('div', { class: 'pcg-ready tip', id: 'pcgReady', 'data-avg': String(rd.avg),
      title: 'Średnia kompletność (zdjęcie, opis, waga, wymiary, EAN, VAT, SEO…) ' + (rd.year ? 'widocznych produktów z rocznika ' + rd.year + ' (najnowszy rocznik widoczny w sklepie)' : 'widocznych produktów (w nazwach nie ma roku)')
        + ': ' + rd.n + ' ' + plural(rd.n, 'produkt', 'produkty', 'produktów') + '. Wynik odświeża się co 10 minut, więc po zapisie zmienia się z opóźnieniem.' },
      el('b', null, 'Gotowość katalogu' + (rd.year ? ' ' + rd.year : '') + ': ' + rd.avg + '%'),
      el('small', null, 'średnia z ' + rd.n + ' ' + plural(rd.n, 'widocznego produktu', 'widocznych produktów', 'widocznych produktów') + (rd.year ? ' z rocznika ' + rd.year : ''))) : null;
    root.replaceChildren(el('div', { class: 'card' },
      pageToolbar({ title: 'Co nie gra w produktach',
        sub: 'Braki i różnice w danych produktów (waga, wymiary, lokalizacja, EAN, zdjęcia…) oraz zmiany względem tego samego produktu z poprzedniego roku.',
        actions: [ui.refresh, ui.dl] }),
      ui.ready, how,
      d.capped ? el('div', { class: 'notice info', id: 'pcgCapped' }, 'Pokazano pierwsze ' + (d.rows || []).length + ' z ' + found + ' produktów z uwagami — zacznij od najważniejszych (lista jest posortowana od najważniejszych).') : null,
      ui.tabs,
      el('div', { class: 'toolbar pcg-bar' }, ui.search, ui.sale, ui.cmp), ui.res));
    paint();
  }

  const toggleLv = lv => {
    let next = st.lv.includes(lv) ? st.lv.filter(x => x !== lv) : PC.LEVELS.filter(x => x === lv || st.lv.includes(x));
    if (!next.length) next = PC.LEVELS.slice();
    setState({ lv: next });
  };

  // ── obliczenia na bieżących filtrach
  function compute() {
    const nq = norm(st.q).trim(), counts = { wazne: 0, uwaga: 0, info: 0 }, groups = {};
    for (const r of data.rows || []) {
      if (!st.all && !inSale(r)) continue;
      if (nq && !norm(r.name).includes(nq) && !String(r.id).includes(nq)) continue;
      for (const it of r.is || []) {
        if (!PC.ISSUES[it.k]) continue;
        if (st.cmp && !isCmp(it)) continue;
        counts[it.lv] = (counts[it.lv] || 0) + 1;
        if (st.lv.includes(it.lv)) (groups[it.k] = groups[it.k] || []).push({ r, it });
      }
    }
    for (const k of Object.keys(groups)) groups[k].sort((a, b) => PC.LEVELS.indexOf(a.it.lv) - PC.LEVELS.indexOf(b.it.lv));
    return { counts, groups, keys: Object.keys(PC.ISSUES).filter(k => groups[k]) };
  }

  function paint() {
    if (stopped || !data || !ui.res) return;
    const s = [st.q, st.lv.join(), st.all, st.cmp].join('|');
    if (s === sig && cur) { syncOpen(); return; }   // te same filtry: tylko zmiana otwartej grupy (bez przebudowy i skoku przewijania)
    sig = s; limit.clear();
    cur = compute();
    if (document.activeElement !== ui.search && ui.search.value !== st.q) ui.search.value = st.q;
    ui.sale.input.checked = !st.all; ui.cmp.input.checked = st.cmp;
    for (const b of ui.tabs.children) {
      const lv = b.dataset.lv, on = st.lv.includes(lv), n = cur.counts[lv] || 0;
      b.setAttribute('aria-pressed', String(on));
      b.lastChild.textContent = String(n);
      b.title = LV_NAME[lv] + ': ' + n + ' ' + plural(n, 'uwaga', 'uwagi', 'uwag') + ' — ' + LV_TIP[lv] + '. Kliknij, aby ' + (on ? 'ukryć' : 'pokazać') + ' ten poziom.';
    }
    if (!(data.rows || []).length) { ui.res.replaceChildren(emptyState({ text: 'Wszystko gra ✓', hint: 'Żaden produkt nie ma uwag.' })); return; }
    if (!cur.keys.length) {
      ui.res.replaceChildren(emptyState({ text: 'Żaden produkt nie pasuje do wybranych filtrów.', hint: 'Zmień poziom ważności, wyszukiwanie albo wyłącz przełączniki.', action: { href: '#' + PATH, label: 'Wyczyść filtry' } }));
      return;
    }
    let seoHead = false;
    ui.res.replaceChildren(...cur.keys.flatMap(k => {
      const first = PC.ISSUES[k].group === 'seo' && !seoHead;
      if (first) seoHead = true;
      return first ? [el('h3', { class: 'pcg-sec', id: 'pcgSeoHead' }, el('span', { class: 'tip', title: 'Tytuł, opis i adres strony produktu — to, co widać w wynikach wyszukiwarek. Poprawia się w zakładce „SEO” karty produktu.' }, 'Wyszukiwarki (SEO)')), group(k)] : [group(k)];
    }));
    syncOpen();
  }
  function syncOpen() {
    for (const d of ui.res.querySelectorAll('details.pcg-grp')) {
      const want = d.dataset.k === st.g;
      if (d.open !== want) d.open = want;
      if (want) fill(d);
    }
  }

  // ── grupa
  function group(k) {
    const list = cur.groups[k], meta = PC.ISSUES[k], cnt = { wazne: 0, uwaga: 0, info: 0 };
    for (const e of list) cnt[e.it.lv]++;
    const d = el('details', { class: 'pcg-grp', id: 'pcgG-' + k, 'data-k': k },
      el('summary', null,
        el('span', { class: 'pcg-gl tip', title: meta.tip }, meta.label),
        el('span', { class: 'pcg-gn', title: 'Liczba produktów z tą uwagą (po bieżących filtrach)' }, list.length + ' ' + plural(list.length, 'produkt', 'produkty', 'produktów')),
        el('span', { class: 'pcg-gp' }, PC.LEVELS.filter(lv => cnt[lv]).map(lv =>
          el('span', { class: 'pcg-pill pcg-lv-' + lv, title: cnt[lv] + ' ' + plural(cnt[lv], 'uwaga', 'uwagi', 'uwag') + ' o ważności „' + PC.LEVEL_LABEL[lv] + '” — ' + LV_TIP[lv] }, String(cnt[lv]))))),
      el('div', { class: 'pcg-body' }));
    d.addEventListener('toggle', () => {
      if (stopped) return;
      if (d.open) { fill(d); if (st.g !== k) setState({ g: k }); } else if (st.g === k) setState({ g: '' });
    });
    return d;
  }
  function tools(k) {
    const out = [];
    if (LIST_UW.includes(k)) out.push(el('a', { class: 'btn-secondary small', href: '#/produkty?uw=' + k, title: 'Ta sama uwaga na liście produktów (z filtrami, sortowaniem i edycją w tabeli)' }, 'Otwórz na liście'));
    else if (LIST_BRAK[k]) out.push(el('a', { class: 'btn-secondary small', href: '#/produkty?brak=' + LIST_BRAK[k], title: 'Lista produktów z filtrem „brak” tej rzeczy (z edycją w tabeli)' }, 'Otwórz na liście'));
    // „Popraw w tabeli”: siatka (#/produkty/siatka) z produktami z tą uwagą — tylko uwagi o polach, które siatka edytuje (EAN, waga, wymiary, SEO)
    const grid = GRID_UW.includes(k) ? 'issue=' + k : GRID_BRAK.includes(k) ? 'missing=' + LIST_BRAK[k] : '';
    if (grid) out.push(el('a', { class: 'btn-secondary small', href: '#/produkty/siatka?' + grid, title: 'Edycja w tabeli: produkty z tą uwagą jeden pod drugim, z wklejaniem z Excela, podglądem zmian i cofaniem (do 200 naraz)' }, 'Popraw w tabeli'));
    if (WM_BRAK.includes(k)) out.push(el('a', { class: 'btn-secondary small', href: '#/produkty/tryb-magazynowy?brak=' + k, title: 'Tryb magazynowy: poprawianie produkt po produkcie telefonem lub tabletem w magazynie' }, 'Popraw w trybie magazynowym'));
    return out;
  }
  function fill(d) { renderBody(d.dataset.k, d.lastChild); }
  function renderBody(k, body) {
    const list = cur.groups[k];
    if (!list) return;
    if (!limit.has(k)) limit.set(k, PAGE);
    const n = Math.min(limit.get(k), list.length);
    if (body.dataset.n === String(n) && body.firstChild) return;   // już narysowane
    body.dataset.n = String(n);
    const th = (t, tip, cls) => el('th', { title: tip, scope: 'col', class: cls || null }, t);
    body.replaceChildren(
      el('div', { class: 'pcg-tools' }, ...tools(k)),
      el('div', { class: 'pcg-wrap' }, el('table', { class: 'pcg-table', 'data-k': k },
        el('thead', null, el('tr', null,
          th('Produkt', 'Nazwa produktu (link do jego karty) i ID w Selly'), th('Stan', 'Stan magazynowy wg Selly', 'n'), th('Lokalizacja', 'Lokalizacja magazynowa (regał, półka)'),
          th('Co nie gra', 'Opis uwagi i jej ważność; przy różnicach obie wartości obok siebie'), th('Odpowiednik', 'Ten sam produkt z poprzedniego roku (rodzina produktów z Raportów sprzedaży)'),
          th('Akcja', 'Przejście do miejsca na karcie produktu, gdzie poprawia się tę uwagę'))),
        el('tbody', null, list.slice(0, n).map(e => row(k, e))))),
      list.length > n ? el('div', { class: 'pcg-more' }, el('button', { type: 'button', class: 'secondary small', id: 'pcgMore-' + k,
        title: 'Wyświetla kolejne produkty tej grupy (po ' + PAGE + ' naraz)', onclick: () => { limit.set(k, n + PAGE); renderBody(k, body); } },
        'Pokaż kolejne ' + Math.min(PAGE, list.length - n) + ' (pozostało ' + (list.length - n) + ')')) : null);
  }
  function row(k, { r, it }) {
    const tab = FIX_TAB[k] || 'podstawowe', href = '#/produkty/' + encodeURIComponent(r.id) + '?tab=' + tab, u = unitOf(k);
    const vals = String(it.k).indexOf('diff') === 0 ? el('div', { class: 'pcg-cmp' },
      el('span', { class: 'pcg-val', title: 'Wartość w tym produkcie' }, el('small', null, 'Ten produkt'), el('b', null, it.cur + u)),
      el('span', { class: 'pcg-val', title: 'Wartość w odpowiedniku z poprzedniego roku' }, el('small', null, 'Odpowiednik'), el('b', null, it.ref + u)),
      it.pct != null ? el('span', { class: 'pcg-val', title: 'Różnica jako % wartości odpowiednika' }, el('small', null, 'Różnica'), el('b', null, pctText(it.pct))) : null) : null;
    return el('tr', { 'data-id': r.id, 'data-lv': it.lv },
      el('td', { 'data-label': 'Produkt' }, el('a', { class: 'pcg-name', href, title: r.name }, r.name || 'Produkt #' + r.id),
        el('div', { class: 'pcg-id' }, 'ID ' + r.id, r.v !== 1 ? el('span', { class: 'tag pcg-hid', title: 'Produkt jest ukryty w sklepie' }, 'ukryty') : null)),
      el('td', { class: 'n', 'data-label': 'Stan' }, String(r.q == null ? '—' : r.q)),
      el('td', { 'data-label': 'Lokalizacja' }, r.loc || '—'),
      el('td', { 'data-label': 'Co nie gra' },
        el('span', { class: 'pcg-pill pcg-lv-' + it.lv, title: 'Ważność: ' + PC.LEVEL_LABEL[it.lv] + ' — ' + LV_TIP[it.lv] }, PC.LEVEL_LABEL[it.lv]), ' ',
        el('span', { class: 'pcg-desc' }, PC.describe(it, r.ref && r.ref.name)), vals),
      el('td', { 'data-label': 'Odpowiednik' }, r.ref
        ? el('a', { class: 'pcg-ref', href: '#/produkty/' + encodeURIComponent(r.ref.id) + '?tab=' + tab, title: r.ref.name }, r.ref.name || 'Produkt #' + r.ref.id)
        : el('span', { class: 'muted', title: 'Nie znaleziono odpowiednika z poprzedniego roku' }, '—')),
      el('td', { class: 'pcg-act' }, el('a', { class: 'btn-secondary small', href, title: 'Otwiera kartę produktu w miejscu, gdzie poprawia się tę uwagę' }, 'Popraw')));
  }

  // ── plik: jeden wiersz na uwagę (po bieżących filtrach)
  function table() {
    const c = cur || compute(), rows = [];
    for (const k of c.keys) for (const { r, it } of c.groups[k]) {
      const u = unitOf(k);
      rows.push([r.id, r.name, r.v === 1 ? 'Tak' : 'Nie', r.q == null ? '' : r.q, r.loc || '', PC.LEVEL_LABEL[it.lv], PC.describe(it, r.ref && r.ref.name),
        it.cur != null ? it.cur + u : '', it.ref != null ? it.ref + u : '', it.pct != null ? String(it.pct).replace('.', ',') : '', r.ref ? r.ref.id : '', r.ref ? r.ref.name : '']);
    }
    return { file: 'produkty-co-nie-gra', sheet: 'Co nie gra',
      columns: ['ID', 'Nazwa', 'Widoczny', 'Stan', 'Lokalizacja', 'Ważność', 'Co nie gra (opis)', 'Wartość', 'Wartość odpowiednika', 'Różnica %', 'Odpowiednik (ID)', 'Odpowiednik (nazwa)'].map(h => ({ header: h, type: 'text' })), rows };
  }

  load(false);
  return {
    stop() { stopped = true; clearTimeout(timer); },
    update(n) { o = n || o; st = parse(o.query); paint(); },
  };
}
