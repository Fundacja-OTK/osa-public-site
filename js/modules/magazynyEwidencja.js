// Moduł „Magazyny” — porównanie, do rozliczenia i ruch ewidencji. Część podzielona z magazyny.js (zachowanie bez zmian).
import { $, el, store, norm, filterSection } from '../core/ui.js?v=8393ab54';
import { api } from '../core/client.js?v=8393ab54';
import { listView } from '../core/listView.js?v=8393ab54';
import { go } from '../core/router.js?v=8393ab54';
import { findProduct, mag, MOVE_NAMES, MOVE_TIPS, nf, prodLabel, magDate, magKey, LEDGER_TIP, sellyOf, sellyWhQty, magLoad, magSave, prodCell, unknownCell, sellyCell, magLv, PRODUCTS_NOUN, PRODUCT_SEARCH, SIZES } from './magazyny.js?v=8393ab54';

export function magPorownanie() {
  const d = mag.data, hasSs = !!(mag.ss && mag.ss.stock);
  const tot = p => d.warehouses.reduce((s, w) => s + (p.phys[w.id] || 0), 0);
  const diff = p => (p.selly == null ? null : tot(p) - p.selly);
  const sw = el('input', { type: 'checkbox', id: 'magShowSellyWh', disabled: !hasSs || null, checked: mag.showSellyWh, onchange: ev => { mag.showSellyWh = ev.target.checked; lv.render(); } });
  const lv = magLv('porownanie', () => listView({
    id: 'magCmp', route: '/magazyny/porownanie', noun: PRODUCTS_NOUN, search: PRODUCT_SEARCH, sizes: SIZES, defaultSize: 100, sizeStore: 'osa-mag-size',
    columns: [
      { key: 'name', label: 'Produkt', sort: true, tip: 'Nazwa produktu i jego kod', value: p => p.name, cell: prodCell },
      ...d.warehouses.map(w => ({ key: 'wh:' + w.id, label: w.name, sort: true, num: true,
        tip: 'Ile sztuk jest w magazynie „' + w.name + '” wg ewidencji panelu (policzone i ruchy od ' + magDate(d.startMs) + '); po włączeniu „Pokaż stan wg Selly” pod spodem — stan wg Selly',
        value: p => (p.phys[w.id] || 0), cell: p => {
          const ph = nf(p.phys[w.id] || 0);
          if (!mag.showSellyWh || !hasSs) return ph;
          const s = sellyOf(p), x = s ? sellyWhQty(s, w.id) : null;
          return [el('div', null, ph), el('div', { class: 'small ' + (x != null && x !== (p.phys[w.id] || 0) ? 'diffbad' : 'muted') }, 'Selly: ', s ? sellyCell(s, w.id) : unknownCell())];
        } })),
      { key: 'tot', label: 'Razem w ewidencji', sort: true, num: true, tip: 'Suma ze wszystkich magazynów wg ewidencji panelu', value: tot, cell: p => el('strong', null, nf(tot(p))) },
      { key: 'selly', label: 'Selly', sort: true, num: true, tip: 'Stan produktu wg Selly (łącznie, wszystkie magazyny)', value: p => p.selly, cell: p => nf(p.selly) },
      { key: 'diff', label: 'Różnica', sort: true, num: true, tip: 'Ewidencja − Selly. Różna od zera = to, co policzono w panelu, nie zgadza się z Selly', value: diff,
        cell: p => { const x = diff(p); return x == null ? '—' : el('span', { class: x !== 0 ? 'diffbad' : 'muted', title: x !== 0 ? (x > 0 ? 'W ewidencji jest więcej niż w Selly' : 'W ewidencji jest mniej niż w Selly') : null }, (x > 0 ? '+' : '') + nf(x)); } },
    ],
    defaultSort: { key: 'name', dir: 'asc' }, local: { searchFields: p => [p.name, p.code], match: (p, st) => !st.filters.diff || (diff(p) != null && diff(p) !== 0) },
    filters: [{ key: 'diff', label: 'Zgodność z Selly', tip: 'Pokaż tylko produkty, w których ewidencja różni się od Selly', all: 'wszystkie', options: [['1', 'tylko z różnicą']] }],
    load: () => ({ rows: mag.data.products }),
    empty: 'Brak produktów.', emptyFiltered: 'Brak wyników — przy filtrze „tylko z różnicą” oznacza to, że ewidencja zgadza się z Selly.',
    intro: [el('div', { class: 'muted small' }, 'Ewidencja panelu od ' + magDate(d.startMs) + ' (Twoje liczenie i ruchy) obok stanu w Selly. ', el('span', { class: 'tip', title: LEDGER_TIP }, 'Po co?'))],
    panelNodes: [filterSection('Widok', el('label', { title: hasSs ? 'W każdej komórce magazynu dopisuje stan wg Selly — różnice są wyróżnione' : 'Stany wg Selly w magazynach są chwilowo niedostępne' }, sw, 'Pokaż stan wg Selly w każdym magazynie'))],
  }));
  sw.checked = mag.showSellyWh;
  lv.mount(mag.query);
  return lv.node;
}

// ── Zmień stan (zapis w Selly) ────────────────────────────────────────────

export function sellyParts(it) {
  const ws = mag.data.warehouses;
  return (it.selly || []).map(s => { const w = ws.find(x => x.id === s.wh) || ws.find(x => norm(x.name) === norm(s.wh)); return { wh: w ? w.id : '', qty: s.qty, name: w ? w.name : String(s.wh) }; });
}
export function selFor(it) {
  const k = magKey(it);
  if (!mag.sel.has(k)) {
    const parts = sellyParts(it);
    mag.sel.set(k, { on: false, wh: parts.length > 1 && parts.every(p => p.wh) ? 'split' : (parts.length === 1 ? parts[0].wh : '') });
  }
  return mag.sel.get(k);
}

export function magRozliczenie() {
  const d = mag.data, msg = el('div');
  const ids = store('osa-mag-shipped'), set = new Set(Array.isArray(ids) ? ids : d.statuses.filter(s => s.shipped).map(s => s.id));
  const stBox = el('div', { class: 'statuses' }, d.statuses.map(s => {
    const c = el('input', { type: 'checkbox', value: s.id }); c.checked = set.has(s.id);
    c.addEventListener('change', () => { store('osa-mag-shipped', [...stBox.querySelectorAll('input:checked')].map(i => i.value)); magLoad(); });
    return el('label', null, c, s.name);
  }));
  const submit = async rows => {
    const moves = [];
    for (const it of rows) {
      const s = selFor(it);
      const base = { type: 'wydanie', productId: it.productId, productName: it.name, to: '', orderId: it.orderId, orderNumber: it.orderNumber, productOrderId: it.productOrderId, note: '' };
      if (s.wh === 'split') for (const p of sellyParts(it)) moves.push(Object.assign({}, base, { qty: p.qty, from: p.wh }));
      else if (!s.wh) { msg.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, 'Wybierz magazyn („Wydano z”) przy pozycji: ' + it.name + ' (zamówienie ' + it.orderNumber + ').')); return; }
      else moves.push(Object.assign({}, base, { qty: it.qty, from: s.wh }));
    }
    await magSave(moves, msg, null);
  };
  const lv = magLv('rozliczenie', () => listView({
    id: 'magRoz', route: '/magazyny/rozliczenie', noun: ['pozycja', 'pozycje', 'pozycji'], search: { fields: [{ key: 'order', label: 'numer zamówienia', tip: 'Numer zamówienia', value: it => it.orderNumber }, { key: 'name', label: 'nazwa produktu', tip: 'Nazwa produktu', value: it => it.name }, { key: 'code', label: 'kod produktu', tip: 'Kod producenta produktu', value: it => it.code }], placeholder: 'Szukaj zamówienia lub produktu…', label: 'Szukaj pozycji', tip: 'Szuka w numerze zamówienia, nazwie i kodzie produktu' },
    sizes: SIZES, defaultSize: 100, sizeStore: 'osa-mag-size', fresh: false,
    title: 'Do rozliczenia', intro: [el('div', { class: 'muted small' }, 'Wysłane zamówienia od ' + magDate(d.startMs) + ', z których nie zapisano jeszcze wydania towaru.')],
    columns: [
      { key: 'order', label: 'Zamówienie', sort: true, cls: 'nw', tip: 'Numer zamówienia i data jego złożenia', value: it => it.orderNumber, cell: it => [el('div', { class: 'cell-name' }, it.orderNumber), el('div', { class: 'muted small' }, it.date || '')] },
      { key: 'prod', label: 'Produkt', sort: true, tip: 'Produkt z zamówienia', value: it => it.name, cell: it => [prodCell(it), it.variant ? el('div', { class: 'muted small' }, it.variant) : null] },
      { key: 'qty', label: 'Ilość', sort: true, num: true, tip: 'Ile sztuk w zamówieniu', value: it => it.qty, cell: it => nf(it.qty) },
      { key: 'wh', label: 'Wydano z', tip: 'Z którego magazynu wyszedł towar. Domyślnie tak, jak w Selly; wybór jednego magazynu zapisuje całą ilość z niego',
        cell: it => {
          const s = selFor(it), parts = sellyParts(it);
          const sel = el('select', { 'aria-label': 'Wydano z — ' + it.name });
          if (parts.length > 1) sel.append(el('option', { value: 'split' }, 'wg Selly: ' + parts.map(p => p.qty + '×' + p.name).join(' + ')));
          if (!s.wh) sel.append(el('option', { value: '' }, '— wybierz magazyn —'));
          for (const w of d.warehouses) sel.append(el('option', { value: w.id }, w.name));
          sel.value = s.wh;
          sel.addEventListener('change', () => { s.wh = sel.value; });
          return sel;
        } },
    ],
    defaultSort: { key: 'order', dir: 'asc' }, local: { searchFields: it => [it.orderNumber, it.name, it.code] }, load: () => ({ rows: d.pending }), rowId: magKey,
    select: { noun: ['pozycja', 'pozycje', 'pozycji'], label: it => it.orderNumber + ' · ' + it.name,
      actions: rows => [el('button', { type: 'button', class: 'primary', id: 'magRozOk', write: 'magazyny', title: 'Zapisuje wydanie towaru z wybranych magazynów dla zaznaczonych pozycji', onclick: () => submit(rows) }, 'Zatwierdź zaznaczone (' + rows.length + ')')] },
    empty: 'Wszystko rozliczone.',
    top: [msg],
    panelNodes: [filterSection('Ustawienia zaawansowane', el('div', null, el('p', { class: 'muted small' }, 'Które statusy zamówień uznajemy za „wysłane”. Zmiana odświeża listę.'), stBox), { fold: true })],
  }));
  lv.mount(mag.query);
  return lv.node;
}

// ── Nowy ruch ──────────────────────────────────────────────────────────────
export function whSelect(value, onchange, label) {
  const s = el('select', { 'aria-label': label }, el('option', { value: '' }, '— wybierz —'), mag.data.warehouses.map(w => el('option', { value: w.id }, w.name)));
  s.value = value; s.addEventListener('change', () => onchange(s.value));
  return s;
}
export function magRuch() {
  const f = mag.form, d = mag.data, box = el('div'), msg = el('div'), fields = el('div', { class: 'mag-form' });
  const dl = el('datalist', { id: 'magProducts' }, d.products.map(p => el('option', { value: prodLabel(p) })));
  const draw = () => {
    const field = (label, tip, input) => el('label', { class: 'field' }, el('span', { class: 'label' }, el('span', { class: tip ? 'tip' : null, title: tip || label }, label)), input);
    const prod = el('input', { type: 'text', list: 'magProducts', value: f.product, placeholder: 'Zacznij pisać nazwę lub kod…', autocomplete: 'off' });
    prod.addEventListener('input', () => { f.product = prod.value; });
    const qty = el('input', { type: 'number', step: 'any', value: f.qty, inputmode: 'decimal' });
    qty.addEventListener('input', () => { f.qty = qty.value; });
    const note = el('input', { type: 'text', value: f.note, maxlength: '200', placeholder: 'np. dostawa od producenta (opcjonalnie)' });
    note.addEventListener('input', () => { f.note = note.value; });
    const kinds = el('div', { class: 'seg wrap', role: 'group', 'aria-label': 'Rodzaj ruchu' }, ['przyjecie', 'przesuniecie', 'korekta'].map(k =>
      el('button', { type: 'button', 'aria-pressed': String(f.type === k), title: MOVE_TIPS[k], onclick: () => { f.type = k; draw(); } }, MOVE_NAMES[k])));
    fields.replaceChildren(
      field('Rodzaj ruchu', null, kinds), el('div', { class: 'muted small' }, MOVE_TIPS[f.type]),
      field('Produkt', 'Wybierz z listy podpowiedzi: „nazwa · kod”', prod),
      field(f.type === 'korekta' ? 'Zmiana ilości (+ dodaje, − odejmuje)' : 'Ilość', f.type === 'korekta' ? 'Np. -2 gdy brakuje dwóch sztuk, 3 gdy znalazły się trzy' : 'Ile sztuk (liczba większa od zera)', qty),
      f.type === 'przesuniecie' ? field('Z magazynu', 'Magazyn, z którego zabierasz towar', whSelect(f.from, v => { f.from = v; }, 'Z magazynu')) : null,
      field(f.type === 'korekta' ? 'Magazyn' : 'Do magazynu', f.type === 'korekta' ? 'Magazyn, którego stan poprawiasz' : 'Magazyn, do którego trafia towar', whSelect(f.to, v => { f.to = v; }, 'Magazyn docelowy')),
      field('Notatka', 'Zobaczysz ją w historii ewidencji (najwyżej 200 znaków)', note));
  };
  const go = el('button', { type: 'button', class: 'primary', id: 'magMoveSave', write: 'magazyny', title: 'Zapisuje ruch w ewidencji fizycznej panelu — stanów w Selly nie zmienia' }, 'Zapisz ruch');
  go.addEventListener('click', async () => {
    const err = t => msg.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, t));
    const p = findProduct(f.product), q = parseFloat(String(f.qty).replace(',', '.'));
    if (!p) return err('Wybierz produkt z listy podpowiedzi.');
    if (!isFinite(q) || q === 0) return err('Wpisz ilość (różną od zera).');
    if (f.type !== 'korekta' && q < 0) return err('Ilość musi być dodatnia.');
    if (f.type === 'przesuniecie' && !f.from) return err('Wybierz magazyn, z którego przesuwasz.');
    if (!f.to) return err('Wybierz magazyn' + (f.type === 'przesuniecie' ? ' docelowy.' : '.'));
    if (f.type === 'przesuniecie' && f.from === f.to) return err('Magazyn źródłowy i docelowy muszą być różne.');
    const ok = await magSave([{ type: f.type, productId: p.id, productName: p.name, qty: q, from: f.type === 'przesuniecie' ? f.from : '', to: f.to, orderId: '', productOrderId: '', note: f.note }], msg, go);
    if (ok) { f.product = ''; f.qty = ''; f.note = ''; }
  });
  draw();
  box.append(el('div', { class: 'card' }, el('h2', null, 'Ruch w ewidencji'), el('p', { class: 'muted small' }, 'Zapis tylko w ewidencji fizycznej panelu — Selly się nie zmienia. Żeby zmienić stan w Selly, użyj ', el('a', { href: '#/magazyny/zmiana' }, 'Zmień stan'), '.'), dl, fields, msg, el('div', { class: 'row' }, go)));
  return box;
}

// ── Inwentaryzacja ────────────────────────────────────────────────────────
