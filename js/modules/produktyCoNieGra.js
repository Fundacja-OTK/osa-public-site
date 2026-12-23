// Produkty → „Co nie gra” (#/produkty/co-nie-gra): braki danych i różnice względem odpowiednika z poprzedniego roku.
// Dane: products:issues (Worker liczy wg shared/productCheck.js — słownik w lib/productCheck.js), bez parametrów; filtry działają w przeglądarce.
// Widok = wspólna lista (core/listView.js, tryb `local`): jeden wiersz na uwagę, sortowanie, strony, karty na telefonie. Nad tabelą pasek
// „Rodzaje uwag” (plakietki-linki z licznikami) — wybór rodzaju zawęża listę i pokazuje jego skróty („Otwórz na liście”, „Popraw w tabeli”…).
// Stan widoku w adresie: ?q=&lv=wazne,uwaga&all=1&cmp=1&g=<rodzaj uwagi>&sort=&dir=&page=&size= (tylko wartości różne od domyślnych).
// Pasek zakładek (Lista / Co nie gra / Tryb magazynowy) rysuje produkty.js.
import { el, toggleSwitch, downloadMenuButton, isUnavailable, syncedLabel, matchSearch } from '../core/ui.js?v=52f6e084';
import { cachedRead } from '../core/cache.js?v=52f6e084';
import { listView } from '../core/listView.js?v=52f6e084';
import { PC } from '../lib/productCheck.js?v=52f6e084';

const PATH = '/produkty/co-nie-gra';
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

const unitOf = k => { const u = (PC.ISSUES[k] || {}).unit; return u ? ' ' + u : ''; };
const isCmp = it => !!it.ref || String(it.k).indexOf('diff') === 0;
const plural = (n, a, b, c) => (n === 1 ? a : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? b : c);
const inSale = r => r.v === 1 || Number(r.q) > 0;
const pctText = p => String(p).replace('.', ',') + '%';
const KEYS = Object.keys(PC.ISSUES);
const nUwag = n => n + ' ' + plural(n, 'uwaga', 'uwagi', 'uwag');

/** Odpowiedź products:issues → jeden wiersz na uwagę, w kolejności słownika (rodzaj), w rodzaju od najważniejszych. */
function flatten(d) {
  const out = [];
  for (const r of (d && d.rows) || []) for (const it of r.is || []) {
    if (!PC.ISSUES[it.k]) continue;
    out.push({ id: r.id + '-' + it.k, r, it, k: it.k, name: r.name || '', q: r.q, loc: r.loc || '', kind: PC.ISSUES[it.k].label,
      rank: PC.LEVELS.length - PC.LEVELS.indexOf(it.lv), refName: (r.ref && r.ref.name) || '' });
  }
  return out.sort((a, b) => KEYS.indexOf(a.k) - KEYS.indexOf(b.k) || b.rank - a.rank);
}
// filtry bez poziomu ważności i rodzaju (z nich liczą się liczniki kafelków), potem pełny filtr listy
const baseMatch = (x, st) => (st.all || inSale(x.r)) && (!st.cmp || isCmp(x.it)) && (!st.q || matchSearch([x.name, String(x.r.id)], st.q));
const fullMatch = (x, st) => st.lv.includes(x.it.lv) && (!st.g || x.k === st.g);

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
const fixHref = x => '#/produkty/' + encodeURIComponent(x.r.id) + '?tab=' + (FIX_TAB[x.k] || 'podstawowe');

export function mount(box, o0) {
  let o = o0 || {}, stopped = false, raw = null, lv = null;

  // ── kontrolki nad tabelą
  const tabs = el('div', { class: 'tabs pcg-tabs', role: 'group', 'aria-label': 'Ważność uwag' }, PC.LEVELS.map(lv =>
    el('button', { type: 'button', class: 'tab pcg-tab pcg-tab-' + lv, id: 'pcgTab-' + lv, 'data-lv': lv, 'aria-pressed': 'true', title: LV_NAME[lv] + ' — ' + LV_TIP[lv], onclick: () => toggleLv(lv) },
      el('span', null, LV_NAME[lv]), el('b', null, '0'))));
  const sale = toggleSwitch({ id: 'pcgSale', label: 'Tylko produkty w sprzedaży', checked: true,
    tip: 'Włączone: pokazuje produkty widoczne w sklepie albo ze stanem większym od zera. Wyłączone: także ukryte, bez stanu.', onChange: v => lv.set({ all: !v }, { replace: true }) });
  const cmp = toggleSwitch({ id: 'pcgCmp', label: 'Tylko porównanie z odpowiednikiem', checked: false,
    tip: 'Pokazuje tylko uwagi wynikające z odpowiednika z poprzedniego roku: różnice (waga, wymiary, VAT) oraz braki, które odpowiednik ma uzupełnione.', onChange: v => lv.set({ cmp: v }, { replace: true }) });
  const ready = el('div', { class: 'pcg-ready tip', id: 'pcgReady', hidden: true });
  const stats = el('li', { id: 'pcgStats' }, 'Liczba sprawdzonych produktów pojawi się po wczytaniu listy.');
  const how = el('details', { class: 'pcg-help', id: 'pcgHow' },
    el('summary', null, 'Jak to liczymy?'),
    el('ul', null,
      el('li', null, 'Odpowiednik to ten sam produkt z poprzedniego roku, np. „Korona OTK 2025” dla „Korona OTK 2026”. Bierzemy go z rodzin produktów z Raportów sprzedaży — rodziny poprawia administrator w ',
        el('a', { href: RODZINY, id: 'pcgFamLink' }, 'Raporty → Rodziny produktów'), '.'),
      el('li', null, 'Różnicę względem odpowiednika liczymy w % jego wartości: do 5% to informacja, 5–25% uwaga, powyżej 25% ważne. Brak, który odpowiednik ma uzupełniony, podnosi ważność o stopień.'),
      el('li', null, 'Licencje (produkty bez wysyłki) nie są sprawdzane pod kątem wagi, wymiarów ani lokalizacji.'),
      stats));
  const dl = downloadMenuButton('pcgDl', () => table(), 'pcgToast', false, { cls: 'secondary', title: 'Pobierz bieżący wynik (po filtrach, wszystkie strony) jako plik — jeden wiersz na uwagę' });

  const toggleLv = v => {
    const cur = lv.state.lv;
    let next = cur.includes(v) ? cur.filter(x => x !== v) : PC.LEVELS.filter(x => x === v || cur.includes(x));
    if (!next.length) next = PC.LEVELS.slice();
    lv.set({ lv: next }, { replace: true });
  };

  // ── po wczytaniu: kafelek gotowości i statystyki w „Jak to liczymy?”
  function onData(d) {
    raw = d.raw || {};
    const nProd = raw.products || 0, rd = raw.ready || null, ok = rd && rd.avg != null;
    stats.replaceChildren('Sprawdzono ' + nProd + ' ' + plural(nProd, 'produkt', 'produkty', 'produktów') + ', ' + (raw.withRef || 0) + ' z nich ma odpowiednik. ',
      el('span', { class: 'muted', title: 'Kiedy panel policzył uwagi i kiedy ostatnio synchronizował produkty z Selly' },
        'Policzono: ' + syncedLabel(raw.computedMs) + ' · kopia produktów z: ' + syncedLabel(raw.syncedMs) + '.'));
    ready.hidden = !ok;
    if (!ok) return;
    ready.dataset.avg = String(rd.avg);
    ready.title = 'Średnia kompletność (zdjęcie, opis, waga, wymiary, EAN, VAT, SEO…) ' + (rd.year ? 'widocznych produktów z rocznika ' + rd.year + ' (najnowszy rocznik widoczny w sklepie)' : 'widocznych produktów (w nazwach nie ma roku)')
      + ': ' + rd.n + ' ' + plural(rd.n, 'produkt', 'produkty', 'produktów') + '. Wynik odświeża się co 10 minut, więc po zapisie zmienia się z opóźnieniem.';
    ready.replaceChildren(el('b', null, 'Gotowość katalogu' + (rd.year ? ' ' + rd.year : '') + ': ' + rd.avg + '%'),
      el('small', null, 'średnia z ' + rd.n + ' ' + plural(rd.n, 'widocznego produktu', 'widocznych produktów', 'widocznych produktów') + (rd.year ? ' z rocznika ' + rd.year : '')));
  }
  function onSync(st) {
    sale.input.checked = !st.all; cmp.input.checked = st.cmp;
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(st.lv.includes(b.dataset.lv)));
  }

  // ── nad tabelą: liczniki ważności, pasek rodzajów uwag, skróty wybranego rodzaju
  function above(d, st) {
    const counts = { wazne: 0, uwaga: 0, info: 0 }, kinds = {};
    let all = 0;
    for (const x of d.rows || []) {
      if (!baseMatch(x, st)) continue;
      counts[x.it.lv] = (counts[x.it.lv] || 0) + 1;
      if (!st.lv.includes(x.it.lv)) continue;
      const g = kinds[x.k] = kinds[x.k] || { n: 0, wazne: 0, uwaga: 0, info: 0 };
      g.n++; g[x.it.lv]++; all++;
    }
    for (const b of tabs.children) {
      const l = b.dataset.lv, on = st.lv.includes(l), n = counts[l] || 0;
      b.lastChild.textContent = String(n);
      b.title = LV_NAME[l] + ': ' + nUwag(n) + ' — ' + LV_TIP[l] + '. Kliknij, aby ' + (on ? 'ukryć' : 'pokazać') + ' ten poziom.';
    }
    const out = [];
    if (raw && raw.capped) {
      const found = raw.found != null ? raw.found : (raw.rows || []).length;
      out.push(el('div', { class: 'notice info', id: 'pcgCapped' }, 'Pokazano pierwsze ' + (raw.rows || []).length + ' z ' + found + ' produktów z uwagami — zacznij od najważniejszych (lista jest posortowana od najważniejszych).'));
    }
    const keys = KEYS.filter(k => kinds[k]);
    if (!keys.length) return out;
    const hrefG = k => lv.hrefOf({ ...st, g: k, page: 1 });
    const chip = k => {
      const g = kinds[k], meta = PC.ISSUES[k], top = PC.LEVELS.find(l => g[l]);
      return el('a', { class: 'chip pcg-kind', id: 'pcgK-' + k, 'data-k': k, href: hrefG(k), 'aria-current': st.g === k ? 'page' : null,
        title: meta.tip + ' — ' + PC.LEVELS.filter(l => g[l]).map(l => LV_NAME[l].toLowerCase() + ': ' + g[l]).join(', ') + '. Kliknij, aby pokazać tylko ten rodzaj uwag.' },
      meta.label, ' ', el('b', { class: 'pcg-pill pcg-lv-' + top }, String(g.n)));
    };
    const seoAt = keys.findIndex(k => PC.ISSUES[k].group === 'seo');
    out.push(el('nav', { class: 'pcg-kinds', id: 'pcgKinds', 'aria-label': 'Rodzaje uwag' },
      el('a', { class: 'chip pcg-kind', id: 'pcgK-all', href: hrefG(''), 'aria-current': st.g ? null : 'page', title: 'Wszystkie rodzaje uwag razem (po bieżących filtrach)' }, 'Wszystkie ', el('b', { class: 'pcg-pill pcg-lv-info' }, String(all))),
      ...keys.flatMap((k, i) => (i === seoAt
        ? [el('span', { class: 'pcg-sec', id: 'pcgSeoHead' }, el('span', { class: 'tip', title: 'Tytuł, opis i adres strony produktu — to, co widać w wynikach wyszukiwarek. Poprawia się w zakładce „SEO” karty produktu.' }, 'Wyszukiwarki (SEO):')), chip(k)]
        : [chip(k)]))));
    if (st.g && PC.ISSUES[st.g]) {
      const meta = PC.ISSUES[st.g], g = kinds[st.g] || { n: 0 };
      out.push(el('div', { class: 'pcg-cur', id: 'pcgCur', 'data-k': st.g },
        el('strong', { class: 'pcg-gl tip', title: meta.tip }, meta.label),
        el('span', { class: 'pcg-gn', title: 'Liczba uwag tego rodzaju (po bieżących filtrach)' }, nUwag(g.n)),
        el('div', { class: 'pcg-tools' }, ...tools(st.g))));
    }
    return out;
  }

  // ── komórki
  const cellName = x => [el('a', { class: 'pcg-name', href: fixHref(x), title: x.r.name }, x.r.name || 'Produkt #' + x.r.id),
    el('div', { class: 'pcg-id' }, 'ID ' + x.r.id, x.r.v !== 1 ? el('span', { class: 'tag pcg-hid', title: 'Produkt jest ukryty w sklepie' }, 'ukryty') : null)];
  function cellIssue(x) {
    const it = x.it, u = unitOf(x.k);
    const vals = String(it.k).indexOf('diff') === 0 ? el('div', { class: 'pcg-cmp' },
      el('span', { class: 'pcg-val', title: 'Wartość w tym produkcie' }, el('small', null, 'Ten produkt'), el('b', null, it.cur + u)),
      el('span', { class: 'pcg-val', title: 'Wartość w odpowiedniku z poprzedniego roku' }, el('small', null, 'Odpowiednik'), el('b', null, it.ref + u)),
      it.pct != null ? el('span', { class: 'pcg-val', title: 'Różnica jako % wartości odpowiednika' }, el('small', null, 'Różnica'), el('b', null, pctText(it.pct))) : null) : null;
    return el('div', { class: 'pcg-issue' },
      el('span', { class: 'pcg-pill pcg-lv-' + it.lv, title: 'Ważność: ' + PC.LEVEL_LABEL[it.lv] + ' — ' + LV_TIP[it.lv] }, PC.LEVEL_LABEL[it.lv]), ' ',
      el('span', { class: 'pcg-desc' }, PC.describe(it, x.r.ref && x.r.ref.name)), vals);
  }
  const cellRef = x => (x.r.ref
    ? el('a', { class: 'pcg-ref', href: '#/produkty/' + encodeURIComponent(x.r.ref.id) + '?tab=' + (FIX_TAB[x.k] || 'podstawowe'), title: x.r.ref.name }, x.r.ref.name || 'Produkt #' + x.r.ref.id)
    : el('span', { class: 'muted', title: 'Nie znaleziono odpowiednika z poprzedniego roku' }, '—'));

  // ── plik: jeden wiersz na uwagę (po bieżących filtrach, wszystkie strony)
  function table() {
    const st = lv.state, rows = [];
    for (const x of ((lv.data && lv.data.rows) || []).filter(x => baseMatch(x, st) && fullMatch(x, st))) {
      const r = x.r, it = x.it, u = unitOf(x.k);
      rows.push([r.id, r.name, r.v === 1 ? 'Tak' : 'Nie', r.q == null ? '' : r.q, r.loc || '', PC.LEVEL_LABEL[it.lv], PC.describe(it, r.ref && r.ref.name),
        it.cur != null ? it.cur + u : '', it.ref != null ? it.ref + u : '', it.pct != null ? String(it.pct).replace('.', ',') : '', r.ref ? r.ref.id : '', r.ref ? r.ref.name : '']);
    }
    return { file: 'produkty-co-nie-gra', sheet: 'Co nie gra',
      columns: ['ID', 'Nazwa', 'Widoczny', 'Stan', 'Lokalizacja', 'Ważność', 'Co nie gra (opis)', 'Wartość', 'Wartość odpowiednika', 'Różnica %', 'Odpowiednik (ID)', 'Odpowiednik (nazwa)'].map(h => ({ header: h, type: 'text' })), rows };
  }

  lv = listView({
    id: 'pcg', route: PATH, title: 'Co nie gra w produktach', noun: ['uwaga', 'uwagi', 'uwag'], headActions: [dl],
    intro: [el('p', { class: 'muted pcg-sub' }, 'Braki i różnice w danych produktów (waga, wymiary, lokalizacja, EAN, zdjęcia…) oraz zmiany względem tego samego produktu z poprzedniego roku. Jeden wiersz to jedna uwaga.')],
    columns: [
      { key: 'name', label: 'Produkt', sort: true, tip: 'Nazwa produktu (link do miejsca na karcie, gdzie poprawia się uwagę) i ID w Selly', cell: cellName },
      { key: 'q', label: 'Stan', sort: true, num: true, tip: 'Stan magazynowy wg Selly', cell: x => String(x.q == null ? '—' : x.q) },
      { key: 'loc', label: 'Lokalizacja', sort: true, tip: 'Lokalizacja magazynowa (regał, półka)', cell: x => x.loc || '—' },
      { key: 'kind', label: 'Rodzaj uwagi', sort: true, tip: 'Czego dotyczy uwaga (np. brak wagi, inna waga niż u odpowiednika). Kolumna znika po wybraniu jednego rodzaju nad tabelą.',
        cell: x => el('span', { class: 'tip', title: PC.ISSUES[x.k].tip }, x.kind) },
      { key: 'rank', label: 'Co nie gra', sort: true, num: true, tip: 'Opis uwagi i jej ważność; przy różnicach obie wartości obok siebie. Sortowanie: od najważniejszych.', cell: cellIssue },
      { key: 'refName', label: 'Odpowiednik', sort: true, tip: 'Ten sam produkt z poprzedniego roku (rodzina produktów z Raportów sprzedaży)', cell: cellRef },
      { key: 'act', label: 'Akcja', tip: 'Przejście do miejsca na karcie produktu, gdzie poprawia się tę uwagę', cls: 'pcg-act',
        cell: x => el('a', { class: 'btn-secondary small', href: fixHref(x), title: 'Otwiera kartę produktu w miejscu, gdzie poprawia się tę uwagę' }, 'Popraw') },
    ],
    hideCol: c => c.key === 'kind' && !!(lv && lv.state && lv.state.g),
    defaultSort: null, defaultSize: 50, sizeStore: 'osa-pcg-size',
    search: { placeholder: 'Szukaj po nazwie lub ID', label: 'Szukaj produktu po nazwie lub ID', tip: 'Szuka w nazwie i ID produktu — w przeglądarce, bez pytania serwera.' },
    local: { match: (x, st) => baseMatch(x, st) && fullMatch(x, st), searchFields: x => [x.name, String(x.r.id)] },
    extra: {
      read: g => {
        const want = g('lv').split(',').filter(x => PC.LEVELS.includes(x));
        return { lv: want.length ? PC.LEVELS.filter(x => want.includes(x)) : PC.LEVELS.slice(), all: g('all') === '1', cmp: g('cmp') === '1', g: PC.ISSUES[g('g')] ? g('g') : '' };
      },
      write: (st, p) => { if (st.lv.length !== PC.LEVELS.length) p.set('lv', st.lv.join(',')); if (st.all) p.set('all', '1'); if (st.cmp) p.set('cmp', '1'); if (st.g) p.set('g', st.g); },
      clear: { lv: PC.LEVELS.slice(), all: false, cmp: false, g: '' },
      active: st => (st.lv.length !== PC.LEVELS.length ? 1 : 0) + (st.all ? 1 : 0) + (st.cmp ? 1 : 0) + (st.g ? 1 : 0),
    },
    top: [ready, how, tabs, el('div', { class: 'toolbar pcg-bar' }, sale, cmp)],
    above, onData, onSync,
    rowAttrs: x => ({ 'data-lv': x.it.lv, 'data-k': x.k, 'data-pid': x.r.id }),
    fresh: { source: 'kopii produktów w panelu (uwagi przelicza serwer)' },
    load: (st, kind) => cachedRead('products:issues', {}, kind && kind.manual ? { fresh: true, personal: false }
      : { ttl: 5 * 60e3, personal: false, onUpdate: () => { if (!stopped) lv.reload({ background: true }); } })
      .then(d => ({ rows: flatten(d), syncedMs: (d && (d.syncedMs || d.computedMs)) || Date.now(), raw: d || {} })),
    errorBox: (e, retry) => {
      if (isUnavailable(e)) return o.unavailable ? o.unavailable() : el('div', { class: 'empty error' }, 'Widok chwilowo niedostępny.');
      return el('div', { class: 'empty error', role: 'alert', id: 'pcgError' },
        el('p', null, el('strong', null, 'Nie udało się wczytać listy „Co nie gra”.')), el('p', null, 'Sprawdź połączenie i spróbuj ponownie.'),
        el('button', { type: 'button', class: 'secondary', id: 'pcgRetry', onclick: retry }, 'Spróbuj ponownie'));
    },
    empty: 'Wszystko gra ✓', emptyHint: 'Żaden produkt w sprzedaży nie ma uwag. Wyłącz „Tylko produkty w sprzedaży”, żeby sprawdzić też ukryte i bez stanu.',
    emptyFiltered: 'Żadna uwaga nie pasuje do wybranych filtrów.', emptyFilteredHint: 'Zmień poziom ważności, rodzaj uwagi, wyszukiwanie albo wyłącz przełączniki.',
    loadingText: 'Wczytuję listę „Co nie gra”…',
  });
  const root = el('div', { class: 'pcg' }, lv.node);
  box.replaceChildren(root);
  lv.mount(o.query);

  return {
    stop() { stopped = true; lv.stop(); },
    update(n) { o = n || o; lv.mount(o.query); },
  };
}
