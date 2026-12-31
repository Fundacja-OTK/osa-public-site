// Uniwersalny ekran zasobu Selly: lista (#/<id>) → karta (#/<id>/<ID>) → dodawanie (#/<id>/nowy), edycja, usuwanie.
// Definicje: core/resources.js; dane na żywo z Selly przez backend (akcje res:*). Używany dla pozycji menu z kind 'resource'.
import { el, emptyState, flash, loadingBox, sellyLink, money, dateStr, isUnavailable, downloadCsv } from '../core/ui.js?v=e1beff35';
import { askConfirm, confirmDialog } from '../core/confirm.js?v=e1beff35';
import { listView } from '../core/listView.js?v=e1beff35';
import { api, ctx } from '../core/client.js?v=e1beff35';
import { cachedRead, invalidate, cacheKey } from '../core/cache.js?v=e1beff35';
import { go, addLeaveGuard, placeMark } from '../core/router.js?v=e1beff35';
import { guardForm } from '../core/dirty.js?v=e1beff35';
import { RESOURCES } from '../core/resources.js?v=e1beff35';
import { registerListKeys } from '../core/shortcuts.js?v=e1beff35';
import { valuesBox, imageBox, setComponentsCard, reviewToggle, marginsCard, logoCard } from './zasobExtra.js?v=e1beff35';

const SELLY_FALLBACK = 'https://takimarket.pl/adm/';
const MSG_UNAVAILABLE = 'Ten ekran wymaga backendu Cloudflare — chwilowo niedostępny, użyj panelu Selly.';
const PAGE = 50, PAGE_TREE = 200;
const NAMES_EVENT = 'osa:names-changed';
/** Po zapisie / usunięciu rekordu: czyści pamięć list wyboru; dla kategorii i producentów także słowniki innych ekranów (lista i karta produktu, formularze). */
function dictChanged(res) {
  invalidate(cacheKey('res:options', { res }));
  if (res !== 'kategorie' && res !== 'producenci') return;
  invalidate('products:facets|'); invalidate('products:dicts|');
  window.dispatchEvent(new CustomEvent(NAMES_EVENT, { detail: res }));
}
const adminUrl = () => (ctx.boot && ctx.boot.adminUrl) || SELLY_FALLBACK;
const isOn = v => v === true || v === 1 || v === '1' || v === 'true';
const allFields = def => def.sections.flatMap(s => s.fields);
const labelOf = (opts, v) => { const o = (opts || []).find(x => String(x[0]) === String(v)); return o ? o[1] : (v == null ? '' : String(v)); };

/** Fabryka modułu dla jednego zasobu. */
export function createResource(id) {
  const def = RESOURCES[id];
  if (!def) throw new Error('Nieznany zasób: ' + id);
  const S = { root: null, seq: 0, rows: new Map(), opts: new Map(), lists: {}, dirty: false, collapsed: new Set(), kids: new Set(), refOpts: {}, lv: null };
  // Opinie: produkt opinii z wiersza albo z filtra „Produkt (ID)” (gdy to jeden numer) — potrzebny do moderacji
  const parentOf = row => {
    if (!def.parent || !row) return null;
    if (row.product_id != null && row.product_id !== '') return row.product_id;
    const f = String((S.lv && S.lv.state && S.lv.state.filters.product_ids) || '').trim();
    return /^\d{1,12}$/.test(f) ? f : null;
  };

  window.addEventListener(NAMES_EVENT, e => {   // inny ekran zmienił słownik — listy wyboru pobierzemy od nowa
    S.opts.delete(e.detail);
    for (const f of def.filters || []) if (f.ref === e.detail && S.lv) options(f.ref).then(o => S.lv.setOptions(f.key, o.map(x => [x.value, x.label]))).catch(() => {});
  });

  const listHref = () => (S.lv && S.lv.state ? S.lv.hrefOf() : '#/' + id);
  const sellyUrl = () => adminUrl() + '?a=' + def.a;

  function unavailable(retry) {
    return el('div', { class: 'card' }, el('div', { class: 'empty error' },
      el('p', null, el('strong', null, MSG_UNAVAILABLE)),
      el('p', null, sellyLink('Otwórz w panelu Selly ↗', sellyUrl(), 'Otwiera odpowiednią stronę panelu administracyjnego Selly w nowej karcie')),
      el('p', null, el('button', { type: 'button', class: 'secondary', onclick: retry }, 'Spróbuj ponownie'))));
  }
  const failBox = (e, retry, what) => isUnavailable(e) ? unavailable(retry) : el('div', { class: 'card' }, el('div', { class: 'empty error' },
    'Nie udało się pobrać ' + what + ': ' + ((e && e.message) || 'błąd'), el('div', null, el('button', { type: 'button', class: 'secondary', onclick: retry }, 'Spróbuj ponownie'))));

  // ─── Słowniki (listy wyboru) ───────────────────────────────────────────────
  async function options(ref) {
    // słowniki z Selly (każde pobranie = zapytania do Selly): od razu z pamięci (core/cache.js; sessionStorage tylko dla słowników z PERSIST),
    // odświeżane w tle po przeładowaniu i po 10 min — kolejne użycie dostaje świeże
    if (!S.opts.has(ref)) S.opts.set(ref, cachedRead('res:options', { res: ref }, { ttl: 10 * 60e3, personal: false, onUpdate: r => { S.lists[ref] = r.options || []; S.opts.set(ref, Promise.resolve(S.lists[ref])); } }).then(r => { S.lists[ref] = r.options || []; return S.lists[ref]; }, e => { S.opts.delete(ref); throw e; }));
    return S.opts.get(ref);
  }

  // ─── Wartości w komórkach ──────────────────────────────────────────────────
  function cell(col, r, refOpts) {
    const v = r[col.key];
    const fieldOpts = () => { const f = allFields(def).find(x => x.key === col.key); return (col.options && col.options.length ? col.options : f && f.options) || []; };
    if (col.type === 'order') {
      const t = v == null ? '' : String(v);
      return el('td', { class: 'nw' }, r.order_id ? el('a', { href: '#/zamowienia/' + encodeURIComponent(r.order_id), class: 'cell-name', title: 'Otwórz zamówienie ' + t + ' w panelu' }, t || String(r.order_id)) : t);
    }
    if (col.type === 'toggle') {
      const td0 = el("td", { class: "nw" });
      td0.append(reviewToggle(r, parentOf(r), () => S.lv.reload()));
      return td0;
    }
    if (col.type === 'bool') return el('td', { class: 'nw' }, isOn(v) ? el('span', { class: 'tag ok' }, 'tak') : el('span', { class: 'muted' }, 'nie'));
    if (col.type === 'enum') return el('td', null, labelOf(fieldOpts(), v));
    if (col.type === 'ref') { const o = (refOpts[col.ref] || []).find(x => String(x.value) === String(v)); return el('td', null, o ? o.label : (v == null || v === '' ? '' : String(v))); }
    if (col.type === 'money') return el('td', { class: 'n nw' }, v == null || v === '' ? '—' : money(v));
    if (col.type === 'date') return el('td', { class: 'nw' }, dateStr(v));
    if (col.type === 'stars') return el('td', { class: 'nw', title: v + ' / 5' }, v ? '★'.repeat(Math.min(5, Number(v))) + '☆'.repeat(5 - Math.min(5, Number(v))) : '');
    if (col.type === 'excerpt') { const t = String(v || ''); return el('td', { title: t.length > 80 ? t : null }, t.length > 80 ? t.slice(0, 80) + '…' : t); }
    if (col.tree) {
      const d = r._depth || 0;
      return el('td', null, el('span', { class: 'zs-indent', style: 'padding-left:' + d * 20 + 'px' }, d ? el('span', { class: 'muted', 'aria-hidden': 'true' }, '└ ') : null,
        el('a', { href: '#/' + id + '/' + encodeURIComponent(r[def.idField]), class: 'cell-name' }, r[col.key] == null || r[col.key] === '' ? '(bez nazwy)' : String(r[col.key]))));
    }
    return el('td', { class: col.num ? 'n nw' : null }, v == null ? '' : String(v));
  }

  // ─── Lista (wspólny komponent core/listView.js) ────────────────────────────
  const treeMode = st => !!def.tree && !st.q && !st.sort;
  const rid = r => String(r[def.idField]);
  const nameLink = (r, text) => el('a', { href: '#/' + id + '/' + encodeURIComponent(rid(r)), class: 'cell-name' }, text || '(bez nazwy)');
  const foldBtn = (r, td) => {
    if (!S.kids.has(rid(r))) return td;
    const open = !S.collapsed.has(rid(r));
    (td.querySelector('.zs-indent') || td).prepend(el('button', { type: 'button', class: 'zs-fold', 'aria-expanded': String(open), title: open ? 'Zwiń podkategorie' : 'Rozwiń podkategorie',
      onclick: ev => { ev.stopPropagation(); if (open) S.collapsed.add(rid(r)); else S.collapsed.delete(rid(r)); S.lv.render(); } }, open ? '▾' : '▸'));
    return td;
  };
  const columns = () => def.columns.map((c, i) => ({ key: c.key, label: c.label, tip: c.tip, num: c.num, firstDir: c.firstDir, sort: c.sort === false ? false : true,
    cell: r => {
      const td = cell(c, r, S.refOpts);
      if (i === 0 && !c.tree) td.replaceChildren(nameLink(r, td.textContent));
      return i === 0 ? foldBtn(r, td) : td;
    } }));
  /** Drzewo (kategorie bez szukania i sortowania): ukrywa gałęzie zwinięte; zapamiętuje, które wiersze mają podkategorie. */
  function treeView(rows) {
    S.kids = new Set();
    if (!treeMode(S.lv.state)) return rows;
    const out = [];
    let skipBelow = null;
    rows.forEach((r, i) => {
      const depth = r._depth || 0;
      if (rows[i + 1] && (rows[i + 1]._depth || 0) > depth) S.kids.add(rid(r));
      if (skipBelow != null && depth > skipBelow) return;
      skipBelow = S.collapsed.has(rid(r)) && S.kids.has(rid(r)) ? depth : null;
      out.push(r);
    });
    return out;
  }
  function notices(d) {
    const foldAll = S.kids.size ? el('div', { class: 'toolbar zs-fold-bar' },
      el('button', { type: 'button', class: 'secondary', id: 'zsFoldAll', title: 'Zwija wszystkie kategorie do najwyższego poziomu', onclick: () => { for (const r of d.rows) S.collapsed.add(rid(r)); S.lv.render(); } }, 'Zwiń wszystko'),
      el('button', { type: 'button', class: 'secondary', id: 'zsUnfoldAll', title: 'Rozwija całe drzewo kategorii', onclick: () => { S.collapsed.clear(); S.lv.render(); } }, 'Rozwiń wszystko')) : null;
    return [d.truncated ? el('div', { class: 'notice warn' }, 'Lista jest bardzo długa — pokazuję pierwsze 1000 pozycji. Użyj wyszukiwania, aby znaleźć resztę.') : null,
      d.pageOnlySearch ? el('div', { class: 'notice warn', id: 'zsPageOnly', title: 'API Selly nie ma wyszukiwania w tej sekcji' }, 'Selly nie ma wyszukiwania w tej sekcji — przeszukana została tylko bieżąca strona listy.') : null,
      foldAll];
  }
  async function loadRows(st) {
    const d = await api('res:list', { res: id, page: st.page, pageSize: st.size, q: st.q, sort: st.sort, dir: st.dir, filters: st.filters });
    const refOpts = {};
    for (const c of def.columns) if (c.type === 'ref') refOpts[c.ref] = await options(c.ref).catch(() => []);
    S.refOpts = refOpts;
    return d;
  }
  /** Zaznaczone → CSV z widocznymi kolumnami (dane z wczytanych stron listy, bez zapytań do Selly). */
  function selectedCsv(rows) {
    const cols = def.columns;
    const text = (c, r) => cell(c, r, S.refOpts).textContent.trim();
    downloadCsv([cols.map(c => c.label), ...rows.map(r => cols.map(c => text(c, r)))], id, '');
  }
  function buildList() {
    const add = def.canCreate ? el('a', { href: '#/' + id + '/nowy', write: id, id: 'zsAdd', class: 'zs-add', title: 'Otwiera pusty formularz — nowy rekord zapisze się w Selly' }, '+ ' + def.addLabel) : null;
    S.lv = listView({
      id: 'zs', route: '/' + id, title: def.many, titleId: 'zsTitle', headActions: [add], storeKey: 'zasob-' + id,
      intro: def.readOnlyNote ? [el('div', { class: 'sub muted zs-note' }, def.readOnlyNote)] : [],
      columns: columns(), defaultSort: def.defaultSort || null,
      sizes: def.tree ? [50, 100, 200] : [25, 50], defaultSize: def.tree ? PAGE_TREE : PAGE,
      memQ: !!def.memQ,   // zasoby z danymi osób (core/resources.js): fraza poza adresem
      search: { placeholder: def.searchHint, label: def.searchHint, tip: def.searchTip || def.searchHint },
      filters: (def.filters || []).map(f => ({ key: f.key, label: f.label, tip: f.tip || f.label, type: f.type === 'date' || f.type === 'text' ? f.type : 'select', id: 'zsF-' + f.key,
        options: f.type === 'ref' ? () => options(f.ref).then(o => o.map(x => [x.value, x.label])) : f.options })),
      filterPrefix: 'f_', filtersTip: 'Dodatkowe filtry listy',
      rowId: rid, noun: ['pozycja', 'pozycje', 'pozycji'], loadingText: 'Pobieram ' + def.many.toLowerCase() + ' z Selly…',
      empty: 'Brak pozycji.', emptyAction: () => (def.canCreate ? el('a', { write: id, href: '#/' + id + '/nowy' }, def.addLabel) : null),
      errorBox: (e, retry) => failBox(e, retry, def.many.toLowerCase()),
      load: loadRows, view: treeView, above: notices,
      onData: d => { S.rows = new Map(d.rows.map(r => [rid(r), r])); },
      open: r => go('/' + id + '/' + encodeURIComponent(rid(r))),
      select: { noun: ['pozycję', 'pozycje', 'pozycji'], label: r => String(r[def.titleField] || rid(r)),
        actions: rows => [el('button', { type: 'button', class: 'secondary', id: 'zsSelCsv', title: 'Pobiera zaznaczone pozycje (ze wszystkich stron) do pliku CSV z kolumnami jak w tabeli', onclick: () => selectedCsv(rows) }, 'Pobierz zaznaczone (CSV)')] },
    });
    S.listBox.replaceChildren(S.lv.node);
  }

  // ─── Karta / formularz ─────────────────────────────────────────────────────
  function setDirty(v) { S.dirty = v; }
  addLeaveGuard(() => (S.dirty ? 'Masz niezapisane zmiany. Wyjść bez zapisywania?' : null));   // formularz karty; wiersze wartości pilnuje guardForm (itemsCard)

  /** To samo pole może już być na stronie (filtr listy, karta innego ekranu w ukryciu) — dotknięcie etykiety ma trafić w pole obok niej, nie w tamto. */
  const ownLabel = ev => {
    const own = ev.currentTarget.parentElement.querySelector('#' + CSS.escape(ev.currentTarget.htmlFor));
    if (!own || ev.currentTarget.control === own) return;
    ev.preventDefault(); if (own.type === 'checkbox') own.click(); else own.focus();
  };
  function fieldControl(f, value, ctl) {
    // zwraca { node, get() } — get() daje wartość „surową” (string / 0|1) do porównania z oryginałem
    const idAttr = 'zsF-' + f.key;
    const common = { id: idAttr, name: f.key, title: f.help || f.label, 'aria-label': f.label };
    if (f.type === 'bool') {
      const cb = el('input', { type: 'checkbox', ...common, checked: isOn(value) ? true : null, disabled: f.readOnly ? true : null });
      cb.addEventListener('change', ctl.changed);
      return { node: cb, get: () => (cb.checked ? 1 : 0), norm: v => (isOn(v) ? 1 : 0) };
    }
    if (f.type === 'select' || f.type === 'ref') {
      const sel = el('select', { ...common, disabled: f.readOnly ? true : null });
      const fill = opts => {
        sel.replaceChildren();
        if (f.type === 'ref' && f.rootLabel) sel.append(el('option', { value: '0' }, f.rootLabel));
        else if (!f.required) sel.append(el('option', { value: '' }, '— wybierz —'));
        for (const [v, l] of opts) sel.append(el('option', { value: String(v) }, l));
        if (value != null && value !== '' && ![...sel.options].some(o => o.value === String(value))) sel.append(el('option', { value: String(value) }, String(value) + ' (wartość z Selly)'));
        sel.value = value == null || value === '' ? (f.rootLabel ? '0' : '') : String(value);
        ctl.refreshed();
      };
      if (f.type === 'ref') {
        fill([]);
        options(f.ref).then(o => {
          const banned = f.tree && ctl.itemId != null ? descendants(o, ctl.itemId) : new Set();
          fill(o.filter(x => !banned.has(String(x.value))).map(x => [x.value, (f.tree || f.indent ? '  '.repeat(x.depth || 0) : '') + x.label]));
        }).catch(() => { ctl.refreshed(); });
      } else fill(f.options || []);
      sel.addEventListener('change', ctl.changed);
      return { node: sel, get: () => sel.value, norm: v => (v == null || v === '' ? (f.rootLabel ? '0' : '') : String(v)), el: sel };
    }
    if (f.type === 'image') return { node: imageBox(value), get: () => null, norm: () => null };
    if (f.type === 'rows') {
      const rows = Array.isArray(value) ? value : [];
      const t = el('table', { id: idAttr, class: 'zs-rows' }, el('thead', null, el('tr', null, f.columns.map(c => el('th', { class: c.num ? 'n' : null }, el('span', { title: c.tip || c.label }, c.label))))),
        el('tbody', null, rows.length ? rows.map(r => el('tr', null, f.columns.map(c => el('td', { class: c.num ? 'n nw' : null }, c.type === 'money' ? money(r[c.key]) : (r[c.key] == null ? '' : String(r[c.key])))))) :
          el('tr', null, emptyState({ text: 'Brak pozycji.', tag: 'td', colspan: f.columns.length }))));
      return { node: el('div', { class: 'table-wrap' }, t), get: () => null, norm: () => null };
    }
    const multi = f.type === 'textarea' || f.type === 'html';
    const num = f.type === 'number' || f.type === 'money';
    const inp = multi ? el('textarea', { ...common, rows: f.type === 'html' ? '9' : '4', class: f.type === 'html' ? 'zs-html' : null, readonly: f.readOnly ? true : null })
      : el('input', { ...common, type: num ? 'number' : 'text', step: num ? 'any' : null, readonly: f.readOnly ? true : null, placeholder: f.key === 'next_date' ? 'RRRR-MM-DD' : null });
    inp.value = value == null ? '' : String(value);
    inp.addEventListener('input', ctl.changed);
    return { node: inp, get: () => inp.value, norm: v => (v == null ? '' : String(v)) };
  }

  function descendants(opts, rootId) {
    const out = new Set([String(rootId)]);
    let grew = true;
    while (grew) { grew = false; for (const o of opts) if (!out.has(String(o.value)) && out.has(String(o.parent))) { out.add(String(o.value)); grew = true; } }
    return out;
  }

  /** typed: Map klucz pola → { value, was } — wpisane i niezapisane sprzed odświeżenia karty; wracają na formularz jako niezapisane zmiany. */
  function buildForm(box, item, meta, typed = new Map()) {
    const create = item == null;
    const fields = allFields(def);
    const ctls = new Map(), orig = new Map();
    const msg = el('div', { id: 'zsMsg', role: 'status' });
    const save = el('button', { type: 'button', class: 'primary', write: id, id: 'zsSave', title: create ? 'Dodaje rekord w Selly' : 'Zapisuje zmiany w Selly', disabled: true }, create ? 'Dodaj' : 'Zapisz zmiany');
    const wasBox = new Map();
    const showVal = (f, v) => (v == null || v === '' ? 'puste' : f.type === 'money' ? money(v) + ' zł' : f.type === 'select' ? labelOf(f.options, v) : String(v));
    let saving = false;   // zapis w toku: wpisywanie nie odblokowuje „Zapisz”, a dopisane wartości zostają po odświeżeniu karty
    const free = () => { saving = false; save.disabled = false; };
    const markDirty = () => {
      let any = false;
      for (const f of fields) {
        const c = ctls.get(f.key); if (!c || f.readOnly || f.type === 'rows' || f.type === 'image') continue;
        if (String(c.get()) !== String(c.norm(orig.get(f.key)))) { any = true; break; }
      }
      for (const k of create ? [] : def.showWas || []) {   // „było X” pod zmienioną kwotą — podgląd w miejscu edycji zamiast okna
        const n = wasBox.get(k), f = fields.find(x => x.key === k), c = ctls.get(k);
        if (!n || !c) continue;
        n.hidden = String(c.get()) === String(c.norm(orig.get(k))); n.textContent = n.hidden ? '' : 'było ' + showVal(f, orig.get(k));
      }
      setDirty(any);
      save.disabled = saving || !(def.canEdit && (create ? true : any));
      save.title = save.disabled && !create ? 'Brak zmian do zapisania' : (create ? 'Dodaje rekord w Selly' : 'Zapisuje zmiany w Selly');
    };
    /** Wpisane i niezapisane pola formularza (do przeniesienia przy odświeżeniu karty). */
    S.formTyped = () => new Map(fields.filter(f => ctls.has(f.key) && !f.readOnly && f.type !== 'rows' && f.type !== 'image' && String(ctls.get(f.key).get()) !== String(ctls.get(f.key).norm(orig.get(f.key))))
      .map(f => [f.key, { value: ctls.get(f.key).get(), was: orig.get(f.key) }]));
    const ctl = { changed: markDirty, refreshed: markDirty, itemId: create ? null : item[def.idField] };
    const pid = def.parent && !create ? parentOf(item) : null;
    const editable = create ? def.canCreate : (def.canEdit && (!def.parent || !!pid));

    const moved = [];   // pola wpisane przez użytkownika, które w międzyczasie zmieniły się też w Selly
    const secs = def.sections.map(s => {
      const grid = el('div', { class: 'zs-grid' });
      for (const f0 of s.fields) {
        const lock = def.locked && def.locked[f0.key];
        const f = lock ? { ...f0, readOnly: true, help: lock } : (editable ? f0 : { ...f0, readOnly: true });
        const raw = create ? (f.type === 'bool' && (f.key === 'display' || f.key === 'visible') ? 1 : (f.key === 'parent_id' && S.newParent ? S.newParent : null)) : item[f.key];
        const t = f.readOnly ? null : typed.get(f.key), c = fieldControl(f, t ? t.value : raw, ctl);
        if (t && String(c.norm(raw)) !== String(c.norm(t.was))) moved.push('„' + f.label + '”');
        ctls.set(f.key, c); orig.set(f.key, raw);
        if (f.readOnly && f.type !== 'rows' && f.type !== 'bool' && f.type !== 'image') {
          const ro = c.node.tagName === 'SELECT' ? c.node : c.node;
          if (ro.tagName === 'INPUT' || ro.tagName === 'TEXTAREA') ro.setAttribute('readonly', '');
        }
        grid.append(el('div', { class: 'zs-field' + (f.wide || f.type === 'rows' || f.type === 'html' || f.type === 'textarea' ? ' wide' : '') + (f.readOnly ? ' ro' : '') },
          el('label', { for: 'zsF-' + f.key, onclick: ownLabel, class: 'zs-label' + (f.help ? ' tip' : ''), title: f.help ? f.help + (f.readOnly && f.type !== 'rows' ? ' (tylko do odczytu)' : '') : (f.readOnly ? 'Tylko do odczytu' : null) },
            f.label, f.required ? el('span', { class: 'req', title: 'Pole wymagane', 'aria-hidden': 'true' }, ' *') : null), c.node,
          !create && !f.readOnly && (def.showWas || []).includes(f.key) ? el('div', { class: 'zs-was', id: 'zsWas-' + f.key, hidden: true }) : null,
          f.help && (!f.readOnly || lock) ? el('div', { class: 'zs-help muted' }, f.help) : null));
      }
      if (s.advanced) return el('details', { class: 'card zs-sec', 'data-sec': s.title }, el('summary', { title: 'Rzadziej potrzebne ustawienia — kliknij, aby rozwinąć' }, s.title + ' (zaawansowane)'), grid);
      return el('div', { class: 'card zs-sec', 'data-sec': s.title }, el('div', { class: 'card-head' }, el('h2', null, s.title)), grid);
    });
    for (const k of def.showWas || []) { const n = secs.map(x => x.querySelector('#zsWas-' + k)).find(Boolean); if (n) wasBox.set(k, n); }
    markDirty();
    if (moved.length) msg.replaceChildren(el('div', { class: 'notice warn', role: 'alert', id: 'zsMoved' }, 'W Selly zmieniły się w międzyczasie: ' + moved.join(', ') + '. W formularzu została Twoja wartość — sprawdź ją przed zapisem.'));

    save.addEventListener('click', async () => {
      msg.replaceChildren();
      const changed = {};
      const fail = t => { msg.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, t)); };
      for (const f of fields) {
        const c = ctls.get(f.key); if (!c || f.readOnly || f.type === 'rows' || f.type === 'image') continue;
        const v = c.get();
        if (!create && String(v) === String(c.norm(orig.get(f.key)))) continue;
        if (v === '' && create) continue;
        // puste ≠ 0: nie wiemy, jak Selly API czyści liczbę / datę / wybór (docs/verification.md), więc nie zgadujemy
        if (v === '' && ['number', 'money', 'date', 'select', 'ref'].includes(f.type)) {
          fail('Pola „' + f.label + '” nie da się wyczyścić z panelu (puste to dla Selly może być co innego niż 0 — tego nie sprawdziliśmy). Wpisz nową wartość albo wyczyść pole w panelu Selly.');
          ctls.get(f.key).node.focus(); return;
        }
        if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(String(v))) { fail('Pole „' + f.label + '”: wpisz datę jako RRRR-MM-DD.'); return; }
        changed[f.key] = v;
      }
      for (const f of fields) {
        if (!f.required || f.readOnly) continue;
        const cur = f.key in changed ? changed[f.key] : (create ? '' : orig.get(f.key));
        if (!String(cur == null ? '' : cur).trim()) { fail('Pole „' + f.label + '” jest wymagane.'); ctls.get(f.key).node.focus(); return; }
      }
      if (!Object.keys(changed).length) { msg.replaceChildren(el('div', { class: 'notice info', role: 'status' }, 'Brak zmian do zapisania.')); return; }
      saving = save.disabled = true;
      const here = placeMark(msg);
      if (!create && !(await jumpOk(changed) && form.isConnected)) { free(); return; }
      try {
        const send = ok => api('res:save', { res: id, id: create ? undefined : item[def.idField], fields: changed, productId: pid || undefined, ...ok });
        let r;
        try { r = await send({}); } catch (e) {   // cena zestawu: 0 zł, poniżej minimum albo zmiana ≥ 5× — serwer odmawia i podaje powody
          if (!e || !e.detail || e.detail.kind !== 'priceRisk') throw e;
          const { askRisk, riskParams } = await import('./produktPodglad.js?v=e1beff35');
          if (!await askRisk([{ items: e.detail.items, was: { price: item.price } }], { write: id }) || !form.isConnected) { free(); return; }
          r = await send(riskParams(e.detail.items));
        }
        dictChanged(id);
        flash('', create ? 'Dodano w Selly: ' + def.one : 'Zapisano w Selly');
        if (!here()) return;   // zapisane, ale użytkownik jest już gdzie indziej
        const late = create ? null : new Map([...S.formTyped()].filter(([k, x]) => !(k in changed) || String(x.value) !== String(changed[k])).map(([k, x]) => [k, k in changed ? { ...x, was: changed[k] } : x]));
        setDirty(false);
        if (create) go(r.id ? '/' + id + '/' + encodeURIComponent(r.id) : '/' + id);
        else renderCard(String(item[def.idField]), null, { form: late, rows: rowsTyped(), done: changed }).then(() => { if (form.isConnected) { saving = false; markDirty(); } });   // odczyt się nie udał: formularz zostaje czynny
      } catch (e) {
        free();
        msg.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, 'Nie udało się zapisać: ' + ((e && e.message) || 'błąd')));
      }
    });

    /** Kwoty z def.jumpCheck: 0 albo zmiana ≥ 5× (najczęściej zły przecinek) → jedno pytanie; zwykła zmiana bez okna. */
    async function jumpOk(changed) {
      const odd = fields.filter(f => (def.jumpCheck || []).includes(f.key) && f.key in changed).filter(f => { const was = Number(orig.get(f.key)) || 0, now = Number(changed[f.key]) || 0; return was > 0 && (now <= 0 || now >= was * 5 || was >= now * 5); });
      return !odd.length || confirmDialog({ id: 'zsJump', write: id, title: 'Na pewno taka kwota?', cancelLabel: 'Wróć i popraw', confirmLabel: 'Zapisz mimo to',
        body: 'Nowa wartość bardzo różni się od obecnej. Sprawdź, czy przecinek jest w dobrym miejscu.', items: odd.map(f => f.label + ': ' + showVal(f, orig.get(f.key)) + ' → ' + showVal(f, changed[f.key])) });
    }

    const cancel = el('a', { href: listHref(), id: 'zsCancel', class: 'btn-link zs-cancel', title: 'Wraca do listy bez zapisywania' }, 'Anuluj');
    let del = null;
    if (!create && def.canDelete && meta && meta.canDelete && (!def.parent || pid)) {
      del = el('button', { type: 'button', class: 'secondary danger', write: id, id: 'zsDelete', title: 'Usuwa rekord z Selly — tego nie da się cofnąć',
        onclick: async () => {
          const name = String(item[def.titleField] || item[def.idField]);
          const u = meta && meta.usage ? meta.usage : null;
          const used = u && ((u.products || 0) > 0 || u.children);
          const usedTxt = used ? 'UWAGA: ' + (u.products ? 'przypisanych produktów: ' + u.products + (u.productsExact ? '' : ' lub więcej') + '. ' : '') + (u.children ? 'Ma podkategorie. ' : '') + '\n\n' : '';
          if (!await askConfirm('Usunąć „' + name + '” z Selly?\n\n' + usedTxt + (def.deleteWarn ? def.deleteWarn + '\n\n' : '') + 'Tego nie można cofnąć.', { title: 'Usunąć z Selly?', confirmLabel: 'Usuń', danger: true })) return;
          del.disabled = true;
          const here = placeMark(del);
          try { await api('res:delete', { res: id, id: item[def.idField], force: used ? true : undefined, productId: pid || undefined }); dictChanged(id); flash('', 'Usunięto z Selly'); if (here()) { setDirty(false); go('/' + id); } }
          catch (e) { del.disabled = false; msg.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, 'Nie udało się usunąć: ' + ((e && e.message) || 'błąd'))); }
        } }, 'Usuń');
    }
    const actions = editable ? el('div', { class: 'zs-actions' }, save, cancel, el('span', { class: 'spacer' }), del) : el('div', { class: 'zs-actions' }, el('a', { href: listHref(), class: 'btn-link', id: 'zsCancel' }, '← Wróć do listy'));
    const form = el('form', { id: 'zsForm', novalidate: true, onsubmit: ev => ev.preventDefault() }, ...secs, msg, actions);
    return form;
  }

  function itemsCard(gid, items, meta) {
    const cfg = def.items;
    const host = el('div', { class: 'card zs-sec', id: 'zsItems' });
    let ctl = [];   // wiersze na ekranie: { key, nm, pos, nm0, pos0 } — zapis jednego nie kasuje wpisanych w pozostałych
    const typed = skip => new Map(ctl.filter(x => x.key !== skip && (x.nm.value !== x.nm0 || x.pos.value !== x.pos0)).map(x => [x.key, x]));
    let many = '', manyMsg = '';   // lista „kilka naraz”: tekst i komunikat przetrwają odświeżenie wartości
    guardForm(host, () => typed().size > 0 || !!many.trim());
    const draw = (rows, keep = new Map()) => {
      ctl = [];
      const tbody = el('tbody');
      const mkRow = (r) => {
        const nm = el('input', { type: 'text', value: r ? r.name || '' : '', 'aria-label': 'Nazwa wartości', title: 'Nazwa wartości (np. „XL”, „czerwony”)' });
        const pos = el('input', { type: 'number', value: r && r.position != null ? String(r.position) : '', 'aria-label': 'Kolejność', title: 'Pozycja wartości — mniejsza liczba = wyżej', class: 'zs-pos' });
        const key = r ? String(r[cfg.idField]) : 'new', was = keep.get(key);
        ctl.push({ key, nm, pos, nm0: nm.value, pos0: pos.value });
        const rm = el('span', { class: 'zs-item-msg muted', role: 'status' });
        const btn = el('button', { type: 'button', class: 'secondary', write: id, title: r ? 'Zapisuje zmiany tej wartości w Selly' : 'Dodaje wartość do grupy w Selly' }, r ? 'Zapisz' : 'Dodaj');
        btn.addEventListener('click', async () => {
          if (!nm.value.trim()) { rm.textContent = 'Wpisz nazwę.'; return; }
          const fields = { name: nm.value.trim() };
          if (pos.value !== '') fields.position = Number(pos.value);
          btn.disabled = true;
          try { await api('res:itemSave', { res: id, id: gid, itemId: r ? r[cfg.idField] : undefined, fields }); flash('', r ? 'Zapisano wartość' : 'Dodano wartość'); reloadItems(key); }
          catch (e) { btn.disabled = false; rm.textContent = 'Błąd: ' + ((e && e.message) || ''); }
        });
        const del = r && meta && meta.canDelete ? el('button', { type: 'button', class: 'secondary danger', write: id, title: 'Usuwa wartość z grupy w Selly — tego nie da się cofnąć',
          onclick: async () => {
            if (!await askConfirm('Usunąć wartość „' + (r.name || r[cfg.idField]) + '” z Selly? Tego nie można cofnąć.', { title: 'Usunąć wartość?', confirmLabel: 'Usuń', danger: true })) return;
            try { await api('res:itemDelete', { res: id, id: gid, itemId: r[cfg.idField] }); flash('', 'Usunięto wartość'); reloadItems(key); }
            catch (e) { rm.textContent = 'Błąd: ' + ((e && e.message) || ''); }
          } }, 'Usuń') : null;
        if (was) {   // wpisane przed odświeżeniem listy; pola, których użytkownik nie ruszał, biorą nową wartość z Selly
          const moved = [was.nm.value !== was.nm0 && was.nm0 !== nm.value ? 'nazwa: „' + nm.value + '”' : '', was.pos.value !== was.pos0 && was.pos0 !== pos.value ? 'kolejność: ' + (pos.value || '(brak)') : ''].filter(Boolean);
          if (was.nm.value !== was.nm0) nm.value = was.nm.value;
          if (was.pos.value !== was.pos0) pos.value = was.pos.value;
          if (moved.length) rm.textContent = 'W Selly zmieniono w międzyczasie — ' + moved.join(', ') + '.';
        }
        return el('tr', { 'data-item': key }, el('td', null, nm), el('td', { class: 'n' }, pos), el('td', { class: 'nw' }, btn, ' ', del, ' ', rm));
      };
      for (const r of rows) tbody.append(mkRow(r));
      tbody.append(mkRow(null));
      host.replaceChildren(el('div', { class: 'card-head' }, el('h2', null, cfg.title + ' (' + rows.length + ')'), el('div', { class: 'sub' }, 'Wartości, z których klient wybiera wariant lub opcję produktu. Zmiany zapisują się od razu w Selly (każdy wiersz osobno).')),
        el('div', { class: 'table-wrap' }, el('table', { id: 'zsItemsTable' }, el('thead', null, el('tr', null, cfg.columns.map(c => el('th', { class: c.num ? 'n' : null }, el('span', { title: c.tip }, c.label))), el('th', null, el('span', { title: 'Zapisz, dodaj albo usuń wartość' }, 'Akcje')))), tbody)));
      const pos = rows.map(r => Number(r.position)).filter(n => Number.isInteger(n) && n >= 0);
      host.append(valuesBox({ write: id, names: rows.map(r => r.name), last: pos.length ? Math.max(...pos) : null, text: many, msg: manyMsg, keep: t => { many = t; manyMsg = ''; },
        save: fields => api('res:itemSave', { res: id, id: gid, fields }), done: msg => { manyMsg = msg || ''; reloadItems(null); } }));
    };
    /** Po zapisie / usunięciu wiersza `done`: lista od nowa z Selly, wpisane w innych wierszach zostaje. */
    const reloadItems = async done => {
      try {
        const r = await api('res:get', { res: id, id: gid }), rows = r.items || [], keep = typed(done);
        draw(rows, keep);
        const gone = [...keep].filter(([k]) => k !== 'new' && !rows.some(x => String(x[cfg.idField]) === k)).map(([, x]) => '„' + x.nm.value + '”');
        if (gone.length) host.append(el('div', { class: 'notice warn', role: 'alert' }, 'Tych wartości nie ma już w Selly, więc wpisane zmiany przepadły: ' + gone.join(', ')));
      } catch (e) {
        // wiersze zostają na ekranie (z wpisanymi wartościami); zapisany wiersz przestaje być „zmianą”, a pusty wiersz dodawania się czyści
        for (const x of ctl) if (x.key === done) { if (done === 'new') x.nm.value = x.pos.value = ''; x.nm0 = x.nm.value; x.pos0 = x.pos.value; }
        for (const b of host.querySelectorAll('tr[data-item="' + CSS.escape(done) + '"] button')) b.disabled = false;
        const old = host.querySelector('.zs-items-err'); if (old) old.remove();
        host.append(el('div', { class: 'notice error zs-items-err', role: 'alert' }, 'Zapisano, ale nie udało się odświeżyć listy wartości: ' + ((e && e.message) || '')));
      }
    };
    draw(items);
    return host;
  }

  // Ostrzeżenie o użyciu (kategorie, producenci) i skrót „dodaj podkategorię”
  function usageBox(meta, item) {
    const u = meta && meta.usage;
    const kids = def.tree ? childCount(item[def.idField]) : null;
    const parts = [];
    if (u && u.products != null) parts.push(el('span', { id: 'zsUsageProducts', title: 'Tyle produktów jest przypisanych do tej pozycji w Selly' }, 'Produktów: ' + u.products + (u.productsExact ? '' : '+')));
    if (kids != null) parts.push(el('span', { id: 'zsUsageKids', title: 'Liczba bezpośrednich podkategorii' }, 'Podkategorii: ' + kids));
    const sub = def.addSub ? el('a', { href: '#/' + id + '/nowy?parent=' + encodeURIComponent(item[def.idField]), write: id, id: 'zsAddSub', class: 'btn-link', title: 'Otwiera pusty formularz z tą kategorią jako nadrzędną' }, '+ Dodaj podkategorię') : null;
    if (!parts.length && !sub) return null;
    return el('div', { class: 'zs-usage' }, ...parts, sub);
  }
  function childCount(pid) {
    const o = S.lists[id];
    return o ? o.filter(x => String(x.parent) === String(pid)).length : null;
  }
  /** Linki do innych widoków panelu (def.panelLinks: [{ href(item) → '#/…', label, tip }]) — np. edycja kosztów formy dostawy na sesji Selly. */
  function panelLinks(item) {
    const links = (def.panelLinks || []).map(l => ({ ...l, url: l.href(item) })).filter(l => /^#\/[\w/-]+$/.test(l.url));
    return links.length ? el('div', { class: 'zs-links', id: 'zsPanelLinks' }, links.map(l => el('a', { href: l.url, class: 'btn-secondary', title: l.tip }, l.label))) : null;
  }
  function cardLinks(item) {
    const links = (def.cardLinks || []).filter(l => item[l.key] && String(item[l.key]) !== '0');
    if (!links.length) return null;
    return el('div', { class: 'zs-links' }, links.map(l => el('a', { href: '#/zamowienia/' + encodeURIComponent(item[l.key]), class: 'btn-link', title: l.tip }, l.label)));
  }
  // Szybkie akcje karty (np. „Anuluj subskrypcję”): jedno kliknięcie = zapis wskazanych pól w Selly
  function quickActions(item) {
    const acts = (def.quickActions || []).filter(a => !a.when || a.when(item));
    if (!acts.length) return null;
    const msg = el('span', { class: 'zs-item-msg muted', role: 'status' });
    return el('div', { class: 'zs-links' }, acts.map(a => el('button', { type: 'button', class: 'secondary' + (a.danger ? ' danger' : ''), write: id, id: 'zsQuick-' + a.id, title: a.tip, onclick: async ev => {
      const b = ev.currentTarget;   // przed await — po nim zdarzenie nie ma już currentTarget
      if (a.confirm && !await askConfirm(a.confirm)) return;
      b.disabled = true;
      const here = placeMark(b);
      try { await api('res:save', { res: id, id: item[def.idField], fields: a.fields }); flash('', 'Zapisano w Selly');
        if (here()) renderCard(String(item[def.idField]), null, keepNow(Object.keys(a.fields))); }
      catch (e) { b.disabled = false; msg.textContent = 'Błąd: ' + ((e && e.message) || ''); }
    } }, a.label)), msg);
  }

  // ─── Wpisane i niezapisane na karcie (formularz, wiersze wartości / składników) — zapis jednej części odświeża kartę, reszta zostaje ───
  /** Zmienione kontrolki wierszy w #zsItems: [{ row, i, value }] (i = numer kontrolki w wierszu). */
  function rowsTyped(host = S.cardBox && S.cardBox.querySelector('#zsItems')) {
    return !host ? [] : [...host.querySelectorAll('tr[data-item]')].flatMap(tr => [...tr.querySelectorAll('input')].map((c, i) => ({ row: tr.dataset.item, i, value: c.type === 'checkbox' ? c.checked : c.value, was: c.type === 'checkbox' ? c.defaultChecked : c.defaultValue })))
      .filter(x => x.value !== x.was);
  }
  function putRows(host, rows) {
    for (const x of rows) {
      const tr = [...host.querySelectorAll('tr[data-item]')].find(t => t.dataset.item === x.row), c = tr && tr.querySelectorAll('input')[x.i];
      if (c) { if (c.type === 'checkbox') c.checked = x.value; else c.value = x.value; }
    }
  }
  const keepNow = (without = []) => { const form = S.formTyped ? S.formTyped() : new Map(); for (const k of without) form.delete(k); return { form, rows: rowsTyped(), without }; };

  /** Wpisane, gdy karta się odświeżała, też zostaje. done: pola właśnie zapisane { nazwa: wartość }; without: pola nadpisane szybką akcją. */
  function keepLate(keep) {
    for (const [k, x] of S.formTyped ? S.formTyped() : []) {
      if ((keep.without || []).includes(k)) continue;
      const saved = keep.done && k in keep.done;
      if (saved && String(keep.done[k]) === String(x.value)) continue;
      keep.form.set(k, saved ? { ...x, was: keep.done[k] } : x);
    }
    return { form: keep.form, rows: rowsTyped() };
  }

  /** keep: { form, rows } — co z wpisanych wartości zostaje po odświeżeniu; przy nieudanym odczycie karta zostaje bez zmian. */
  async function renderCard(itemId, query, keep) {
    if (keep && !keep.form.size && !keep.rows.length) keep = null;
    S.newParent = itemId === 'nowy' && query && /^\d{1,12}$/.test(query.get('parent') || '') ? query.get('parent') : null;
    const my = ++S.seq, box = S.cardBox;
    if (!keep) { setDirty(false); S.formTyped = null; }
    const create = itemId === 'nowy';
    if (!keep) box.replaceChildren(el('div', { class: 'card' }, loadingBox('Pobieram z Selly…')));
    let item = null, meta = { canDelete: false }, items = null;
    if (!create) {
      if (def.noGet) {
        item = S.rows.get(String(itemId)) || null;
        if (!item) { box.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty' }, 'Tej pozycji nie ma w ostatnio wczytanej liście. ', el('a', { href: listHref() }, '← Wróć do listy'), ' i wybierz ją ponownie.'))); return; }
      } else {
        try { const r = await api('res:get', { res: id, id: itemId }); item = r.item; meta = r; items = r.items; S.cardData = r; }
        catch (e) {
          if (my !== S.seq) return;
          if (keep) { flash('', 'Zapisano, ale karta nie odświeżyła się: ' + ((e && e.message) || 'błąd') + '. Wpisane wartości zostały.'); return; }
          box.replaceChildren(failBox(e, () => renderCard(itemId), 'rekordu'), el('p', null, el('a', { href: listHref(), class: 'btn-link' }, '← Wróć do listy')));
          return;
        }
      }
    } else if (!def.canCreate) { go('/' + id, { replace: true }); return; }
    if (def.tree) await options(id).catch(() => []);
    if (my !== S.seq) return;
    if (keep) keep = keepLate(keep);
    const title = create ? def.newTitle : String(item[def.titleField] == null || item[def.titleField] === '' ? def.one + ' ' + itemId : item[def.titleField]);
    box.replaceChildren(
      el('div', { class: 'card' },
        el('div', { class: 'ord-detail-top' }, el('a', { href: listHref(), class: 'btn-link', id: 'zsBack', title: 'Wraca do listy z zachowanym wyszukiwaniem' }, '← Wróć do listy'), el('span', { class: 'spacer' }),
          sellyLink('Edytuj w Selly ↗', sellyUrl(), 'Otwiera odpowiednią sekcję panelu administracyjnego Selly w nowej karcie — tam zmienisz to, czego nie da się tu (np. ' + (def.parent ? 'edycja opinii bez numeru produktu' : def.readOnlyNote ? 'pozycje, statusy, usuwanie' : 'pliki i obrazki') + ')')),
        el('div', { class: 'card-head' }, el('h2', { id: 'zsCardTitle' }, title), create ? null : el('div', { class: 'sub' }, 'ID ' + itemId)),
        !create && def.editNote ? el('div', { class: 'sub muted zs-note' }, def.editNote) : null,
        create && def.createNote ? el('div', { class: 'sub muted zs-note', id: 'zsCreateNote' }, def.createNote) : null,
        def.readOnlyNote && (!def.canEdit || def.parent) ? el('div', { class: 'sub muted zs-note' }, def.readOnlyNote) : null,
        !create ? usageBox(meta, item) : null, !create ? cardLinks(item) : null, !create ? panelLinks(item) : null, !create ? quickActions(item) : null),
      buildForm(box, create ? null : item, meta, keep ? keep.form : undefined));
    if (def.items && !create) box.append(def.setCard ? setComponentsCard(itemId, S.cardData || { items: items || [], item }, () => renderCard(itemId, null, keepNow())) : itemsCard(itemId, items || [], meta));
    const rowsBox = box.querySelector('#zsItems');
    if (rowsBox && keep) putRows(rowsBox, keep.rows);
    if (rowsBox && def.setCard) guardForm(rowsBox, () => rowsTyped(rowsBox).length > 0);
    if (def.logo && !create) box.append(logoCard(id, itemId, item.image_url, def.canEdit));
    if (def.margins && !create) box.append(marginsCard(id, itemId, def.canEdit));
    if (id === 'kategorie' && !create) box.append(el('div', { class: 'zs-links' }, el('a', { href: '#/kategorie-ust?kid=' + encodeURIComponent(itemId), id: 'zsCatExtra', class: 'btn-secondary', title: 'Kolejność i układ listy, dostawa, płatności, promowani producenci, tagi i cechy tej kategorii' }, 'Więcej ustawień kategorii')));
  }

  // ─── Trasa ─────────────────────────────────────────────────────────────────
  return {
    id, title: def.many, routes: ['', '<id>', 'nowy'],
    mount(host, params) {
      if (!S.root) {
        S.root = host;
        S.listBox = el('div'); S.cardBox = el('div');
        host.replaceChildren(S.listBox, S.cardBox);
      }
      const part = (params && params.parts && params.parts[0]) || '';
      S.listBox.hidden = !!part; S.cardBox.hidden = !part;
      if (part) { renderCard(part, params && params.query); return; }
      setDirty(false);
      if (!S.lv) buildList();
      registerListKeys({ screen: 'zasob', table: 'zsTable', search: 'zsSearch', filters: 'zsFiltersBtn', back: 'zsBack', select: true, extra: [{ keys: ['n'], label: 'N', desc: 'Dodaj nowy rekord', id: 'zsAdd' }] });
      S.lv.mount(params && params.query);
    },
    unmount() { S.seq++; if (S.lv) S.lv.stop(); setDirty(false); },
  };
}
