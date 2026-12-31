// Karta produktu → zakładka „Warianty”: edycja w wierszu (z polami zaawansowanymi), dodawanie, usuwanie i kolejność wariantów (▲ ▼ → pozycje przez API),
// sekcja „Sposób wyświetlania wariantów” (ekran Selly produkt-warianty-ust, wczytywana po rozwinięciu — produktZakladki.mountSellySection),
// sekcja „Zdjęcie wariantu” (z galerii produktu albo z dysku — produktKartaPliki.variantPhotoSection, wczytywana po rozwinięciu).
// API Selly: PUT/POST/DELETE /api/products/{id}/variants[/{variant_id}] (akcje products:variantUpdate / variantAdd / variantDelete).
// Wartości wariantu (np. Kolor: czerwony) pochodzą z „Warianty i opcje” (res:options / res:get 'atrybuty' — słownik dostępny dla każdego).
// Zapis wiersza i przesunięcie: jedno kliknięcie (Enter w polu), „było → będzie” i wynik w wierszu; okno tylko przy ryzyku wskazanym przez serwer (cena poza normą,
// stawka VAT, stan spada do 0). Nowy wariant, usunięcie i zmiana kolejności wielu naraz: podgląd i potwierdzenie.
import { el, flash, money, filterSection, changeList } from '../core/ui.js?v=56c844f7';
import { api } from '../core/client.js?v=56c844f7';
import { cachedRead } from '../core/cache.js?v=56c844f7';
import { previewModal, saveWithRisk, changedInSelly } from './produktPodglad.js?v=56c844f7';
import { rowKeys } from './produktMagazyny.js?v=56c844f7';

/** Pola cen z wpisanym 0 zł: ostrzeżenie w oknie podglądu + zgoda dla serwera (bez drugiego okna). keys: które pola sprawdzić. */
const ZERO_KEYS = ['price', 'price_discount_group_1', 'price_discount_group_2', 'price_discount_group_3'];
export function zeroAsk(fields, keys = ZERO_KEYS) {
  const zero = keys.filter(k => k in fields && String(fields[k]).trim() !== '' && Math.round(Number(String(fields[k]).replace(',', '.')) * 100) === 0);
  return { ok: zero.length ? { confirmZero: zero } : {}, warn: !zero.length ? null : zero.includes('price') ? 'Cena 0 zł: klienci mogą kupić ten wariant za darmo.' : 'Cena hurtowa 0 zł: klienci z tym poziomem stracą swoją cenę hurtową tego wariantu.' };
}

const str = v => (v == null ? '' : String(v));
const isOn = v => v === true || v === 1 || v === '1' || v === 'true';
const th = (label, tip, cls) => el('th', { class: cls || null }, el('span', { title: tip || label, class: tip && tip !== label ? 'tip' : null }, label));

// Pola wiersza (widoczne od razu) i zaawansowane (rozwijane) — klucze jak VARIANT_FIELDS w shared/failover.js
const MAIN = [['code', 'Kod', 'text'], ['ean', 'EAN', 'text'], ['price', 'Cena (zł)', 'money'], ['quantity', 'Stan', 'int'], ['position', 'Pozycja', 'int']];
const MORE = [
  ['price_discount_group_1', 'Cena hurtowa – poziom 1 (zł)', 'money', 'Cena wariantu dla klientów z poziomem cenowym 1 (hurt). Puste lub 0 = bez osobnej ceny.'],
  ['price_discount_group_2', 'Cena hurtowa – poziom 2 (zł)', 'money', 'Cena wariantu dla klientów z poziomem cenowym 2'],
  ['price_discount_group_3', 'Cena hurtowa – poziom 3 (zł)', 'money', 'Cena wariantu dla klientów z poziomem cenowym 3'],
  ['vat', 'Stawka VAT (%)', 'vat', 'Stawka VAT wariantu (np. 23, 8, 5, 0)'],
  ['delivery_time', 'Czas dostawy', 'text', 'Tekst o czasie dostawy tego wariantu, np. „3 dni”'],
  ['warehouse_localisation', 'Lokalizacja w magazynie', 'text', 'Miejsce składowania wariantu, np. regał i półka'],
];
const LABEL = Object.fromEntries([...MAIN, ...MORE].map(x => [x[0], x[1]]).concat([['default', 'Domyślny'], ['is_promotion', 'Promocja']]));

/** Walidacja jednej wartości: '' = OK. */
export function checkVariantValue(kind, v, label) {
  const s = String(v == null ? '' : v).trim();
  if (kind === 'money' || kind === 'int' || kind === 'vat') {
    if (s === '') return kind === 'money' && /^Cena \(/.test(label) ? label + ': podaj cenę (może być 0).' : '';
    const n = Number(s.replace(',', '.'));
    if (!isFinite(n) || n < 0) return label + ': podaj liczbę nie mniejszą niż 0.';
    if ((kind === 'int' || kind === 'vat') && !Number.isInteger(n)) return label + ': podaj liczbę całkowitą.';
    if (kind === 'vat' && n > 100) return label + ': najwyżej 100.';
  }
  if (kind === 'text' && s.length > 255) return label + ': za długi tekst (maks. 255 znaków).';
  return '';
}
const variantName = (v, textVal) => {
  const f = Array.isArray(v.features) ? v.features.map(x => (x && x.name ? x.name + ': ' : '') + str(x && x.value)).filter(Boolean).join(', ') : '';
  return f || textVal(v.name || v.variant_name) || 'Wariant ' + str(v.variant_id != null ? v.variant_id : v.id);
};
const showVal = (k, v) => (k === 'default' || k === 'is_promotion' ? (v ? 'tak' : 'nie') : /price/.test(k) && v !== '' && v != null && isFinite(Number(v)) ? money(v) + ' zł' : v);

function input(kind, value, label, extra) {
  return el('input', Object.assign({ type: kind === 'text' ? 'text' : 'number', value: str(value), 'aria-label': label, maxlength: kind === 'text' ? '255' : null,
    min: kind === 'text' ? null : '0', step: kind === 'money' ? '0.01' : kind === 'text' ? null : '1', max: kind === 'vat' ? '100' : null, list: kind === 'vat' ? 'prodVatListV' : null }, extra || {}));
}

export function variantsPanel(host, o) {
  const { id, variants, variantsError, reload, sellyRoute, textVal } = o;
  const vs = Array.isArray(variants) ? variants : [];
  const addHost = el('div', { id: 'prodVarAddHost' });
  const addBtn = el('button', { type: 'button', class: 'secondary', write: 'produkty', id: 'prodVarAdd', title: 'Dodaje nowy wariant (np. inny kolor lub rozmiar) — wybierzesz wartości z „Warianty i opcje”, zobaczysz podgląd przed zapisem',
    onclick: () => { addBtn.hidden = true; addVariantForm(addHost, { ...o, existing: vs, onClose: () => { addHost.replaceChildren(); addBtn.hidden = false; } }); } }, '+ Dodaj wariant');
  host.append(el('datalist', { id: 'prodVatListV' }, ['0', '5', '8', '23'].map(v => el('option', { value: v }))));
  if (variantsError) host.append(el('div', { class: 'notice warn', role: 'status' }, 'Nie udało się pobrać wariantów z Selly (' + textVal(variantsError) + ').'));
  else if (!vs.length) host.append(el('div', { class: 'empty' }, 'Produkt nie ma wariantów. Dodaj pierwszy, jeśli sprzedajesz go np. w kilku kolorach lub rozmiarach.'));
  else {
    const body = el('tbody', null);
    const order = sortedVariants(vs);
    for (const v of order) for (const tr of variantRows(v, { ...o, order })) body.append(tr);
    host.append(el('div', { class: 'table-wrap' }, el('table', { id: 'prodVariants', class: 'pk-vtable pk-cards' }, el('thead', null, el('tr', null,
      th('Wariant', 'Cechy wariantu (np. kolor, rozmiar) — z „Warianty i opcje”'), th('Kod', 'Kod producenta wariantu'), th('EAN', 'Kod EAN wariantu'), th('Cena (zł)', 'Cena brutto wariantu', 'n'),
      th('Stan', 'Stan wariantu w Selly (szt.) — korekta liczby w Selly, bez ruchu w module Magazyny', 'n'), th('Poz.', 'Pozycja na liście wariantów (mniejsza = wyżej)', 'n'),
      th('Domyślny', 'Wariant wybrany domyślnie na stronie produktu'), th('Promocja', 'Wariant oznaczony jako promowany na karcie produktu'), th('Akcje', 'Więcej pól, zapis i usuwanie wariantu'))), body)));
  }
  if (!variantsError) host.append(el('div', { class: 'pk-actions pk-vadd' }, addBtn), addHost);
  if (!variantsError && vs.length) {   // sposób wyświetlania wariantów — ekran Selly, ładowany dopiero po rozwinięciu (bez kosztu przy otwarciu karty)
    const body = el('div', { class: 'pz-body' });
    const det = el('details', { class: 'pz-sec', id: 'prodVarShow' }, el('summary', { title: 'Jak klient wybiera wariant na stronie produktu — ustawienie Selly' }, 'Sposób wyświetlania wariantów'), body);
    det.addEventListener('toggle', () => { if (det.open && !det.dataset.loaded) { det.dataset.loaded = '1'; import('./produktZakladki.js?v=56c844f7').then(m => m.mountSellySection(body, id, 'warianty-ust')); } });
    host.append(det);
  }
  if (!variantsError && vs.length) {   // zdjęcie wariantu: z galerii produktu albo z dysku — moduł i opcje z Selly wczytywane dopiero po rozwinięciu
    const body = el('div', { class: 'pz-body' });
    const det = el('details', { class: 'pz-sec', id: 'prodVarPhotoSec' }, el('summary', { title: 'Zdjęcie pokazywane po wybraniu wariantu na stronie produktu — wybór z galerii produktu albo nowe z dysku' }, 'Zdjęcie wariantu'), body);
    let photo = null;
    det.addEventListener('toggle', () => {
      if (!det.open) return;
      if (photo) { photo.load(); return; }
      import('./produktKartaPliki.js?v=56c844f7').then(m => { if (photo) return; photo = m.variantPhotoSection({ id, variants: vs }); if (photo) { body.append(photo.node); photo.load(); } });
    });
    host.append(det);
  }
  host.append(el('div', { class: 'pk-note' }, 'Zmiany wiersza zapisujesz jego przyciskiem „Zapisz” albo klawiszem Enter; kolejność — strzałkami ▲ ▼. Blokady importu i blokady form dostawy wariantu — w Selly: ',
    el('a', { href: sellyRoute('produkty.produktWarianty', id), target: '_blank', rel: 'noopener', class: 'btn-link', title: 'Otwiera warianty tego produktu w Selly' }, 'Warianty w Selly ↗')));
}

const vidOf = v => str(v.variant_id != null ? v.variant_id : v.id);
/** Warianty w kolejności sklepu: pozycja rosnąco (puste na końcu), potem numer. */
export function sortedVariants(vs) {
  const pos = v => (v.position === '' || v.position == null || !isFinite(Number(v.position)) ? Infinity : Number(v.position));
  return vs.slice().sort((a, b) => pos(a) - pos(b) || Number(vidOf(a)) - Number(vidOf(b)));
}
/** Nowe pozycje po przesunięciu wariantu vid o d (−1 w górę, +1 w dół): numeracja 1..n; zwraca tylko zmienione { vid, from, to } (puste = bez zmian). */
export function reorderPlan(order, vid, d) {
  const ids = order.map(vidOf), i = ids.indexOf(String(vid)), j = i + d;
  if (i < 0 || j < 0 || j >= ids.length) return [];
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return ids.map((id, k) => ({ vid: id, from: str(order.find(v => vidOf(v) === id).position), to: String(k + 1) })).filter(x => x.from !== x.to);
}
/** Wynik przy wierszu wariantu (także po odświeżeniu karty) i fokus tam, skąd poszedł zapis. */
function tell(vid, text, bad, focus) {
  const row = document.querySelector('#prodVariants tr[data-variant="' + vid + '"]'), n = row && row.querySelector('[data-done]');
  if (!n) { if (text) flash('', text, bad ? 'error' : undefined); return; }
  n.textContent = text; n.className = bad ? 'pk-err' : 'muted small'; n.hidden = !text;
  const f = focus && document.querySelector('#prodVariants ' + focus); if (f) f.focus({ preventScroll: true });
}
const CHANGED = 'Nic nie zapisano: te dane zmieniły się w Selly po otwarciu karty. Pokazujemy aktualne';
/** Zapis pól wariantu jednym kliknięciem: expect = wartości z ekranu; ryzyko wskazane przez serwer = jedno okno. null = użytkownik wrócił do poprawiania. */
const quickVariant = (id, vid, fields, expect, name) => saveWithRisk(ok => api('products:variantUpdate', { id, variantId: vid, fields, quick: true, expect, ...ok }), { was: expect, name });
/** Czy w innym wierszu (wariantu, magazynu) coś jeszcze wpisano — wtedy nie wczytujemy karty od nowa. */
const othersTyped = () => !!document.querySelector('#prodVariants tr.dirty-row, #prodStock tr.dirty-row');

function moveBtns(vid, name, o) {
  const { id, order, reload, textVal } = o;
  const k = order.findIndex(v => vidOf(v) === vid);
  let busy = false;
  const mv = d => {
    const plan = reorderPlan(order, vid, d);
    if (!plan.length) return;
    const nm = x => variantName(order.find(v => vidOf(v) === x), textVal), btn = d < 0 ? '[data-vup="' + vid + '"]' : '[data-vdown="' + vid + '"]';
    const send = async () => { let n = 0; try { for (const x of plan) { await quickVariant(id, x.vid, { position: x.to }, { position: x.from }); n++; } } catch (e) { e.saved = n; throw e; } };
    if (plan.length <= 2) {   // zwykła zamiana sąsiadów — od razu; odwracalna drugą strzałką
      if (busy) return;
      busy = true; tell(vid, 'Zapisuję kolejność…');
      send().then(() => reload(false, () => tell(vid, '✓ Zapisano kolejność', false, btn)),
        e => { const t = changedInSelly(e) ? CHANGED + '.' : 'Zapisano ' + e.saved + ' z ' + plan.length + ' pozycji. ' + (e.message || 'błąd'); return e.saved || changedInSelly(e) ? reload(false, () => tell(vid, t, true, btn)) : tell(vid, t, true); }).finally(() => { busy = false; });
      return;
    }
    previewModal({ id: 'prodVarOrder', title: 'Zmienić kolejność wariantów?', write: 'produkty', okLabel: 'Zapisz kolejność',
      intro: 'Wariant „' + name + '” przesunie się ' + (d < 0 ? 'wyżej' : 'niżej') + '. Panel zapisze nowe pozycje wariantów (1, 2, 3…) w Selly.',
      rows: plan.map(x => ({ label: 'Pozycja: ' + nm(x.vid), before: x.from || '(brak)', after: x.to })),
      note: 'Zapis pozycja po pozycji — przy błędzie część wariantów może mieć już nową pozycję (zobaczysz to po odświeżeniu).',
      onOk: async (close, fail) => {
        try { await send(); close(); reload(false, () => tell(vid, '✓ Zapisano kolejność', false, btn)); }
        catch (e) { fail('Zapisano ' + e.saved + ' z ' + plan.length + ' pozycji. Błąd: ' + (e.message || 'błąd')); if (e.saved) reload(); }
      } });
  };
  return el('span', { class: 'pk-vmove' },
    el('button', { type: 'button', class: 'ghost small', write: 'produkty', 'data-vup': vid, disabled: k <= 0 ? true : null, 'aria-label': 'Przesuń wariant ' + name + ' wyżej', title: k <= 0 ? 'Ten wariant jest już pierwszy' : 'Przesuń wyżej na liście wariantów (zapis od razu)', onclick: () => mv(-1) }, '▲'),
    el('button', { type: 'button', class: 'ghost small', write: 'produkty', 'data-vdown': vid, disabled: k >= order.length - 1 ? true : null, 'aria-label': 'Przesuń wariant ' + name + ' niżej', title: k >= order.length - 1 ? 'Ten wariant jest już ostatni' : 'Przesuń niżej na liście wariantów (zapis od razu)', onclick: () => mv(1) }, '▼'));
}

function variantRows(v, o) {
  const { id, reload, textVal } = o;
  const vid = str(v.variant_id != null ? v.variant_id : v.id);
  const name = variantName(v, textVal);
  const orig = {};
  for (const [k] of [...MAIN, ...MORE]) orig[k] = str(v[k]);
  orig.default = isOn(v.default); orig.is_promotion = isOn(v.is_promotion);
  const ins = {};
  for (const [k, label, kind] of MAIN) ins[k] = input(kind, orig[k], label + ' — wariant ' + vid, { class: 'pk-vin ' + (kind === 'text' ? 'w' : 'n'), 'data-k': k });
  const more = {};
  for (const [k, label, kind, tip] of MORE) more[k] = input(kind, orig[k], label + ' — wariant ' + vid, { 'data-k': k, id: 'prodV' + vid + '_' + k, title: tip });
  const def = el('input', { type: 'checkbox', checked: orig.default, 'aria-label': 'Wariant domyślny ' + vid, 'data-k': 'default' });
  const promo = el('input', { type: 'checkbox', checked: orig.is_promotion, 'aria-label': 'Promocja ' + vid, 'data-k': 'is_promotion' });
  const rowsOf = f => Object.keys(f).map(k => ({ label: LABEL[k] || k, before: showVal(k, orig[k]), after: showVal(k, f[k]) }));
  const kindOf = k => ([...MAIN, ...MORE].find(x => x[0] === k) || [])[2];
  const changes = () => {
    const f = {};
    for (const k of Object.keys(ins)) if (ins[k].value !== orig[k]) f[k] = ins[k].value;
    for (const k of Object.keys(more)) if (more[k].value !== orig[k]) f[k] = more[k].value;
    if (def.checked !== orig.default) f.default = def.checked;
    if (promo.checked !== orig.is_promotion) f.is_promotion = promo.checked;
    return f;
  };
  const err = el('div', { class: 'muted small', role: 'status', 'data-done': vid, hidden: true }), chgs = changeList('prodVarChgs' + vid);
  const say = (text, bad) => { err.textContent = text; err.className = bad ? 'pk-err' : 'muted small'; err.hidden = !text; };
  /** Pole wiersza po nazwie — wpisana wartość wraca do niego po konflikcie. */
  const put = f => { const box = [document.querySelector('#prodVariants tr[data-variant="' + vid + '"]'), document.getElementById('prodVMore' + vid)];
    for (const [k, v] of Object.entries(f)) for (const b of box) { const i = b && b.querySelector('[data-k="' + k + '"]'); if (i) { if (i.type === 'checkbox') i.checked = v; else i.value = v; if (b === box[1] && b.hidden) document.querySelector('[data-vmore="' + vid + '"]').click(); i.dispatchEvent(new Event('input', { bubbles: true })); } } };
  let saving = false;
  const save = el('button', { type: 'button', class: 'secondary small', write: 'produkty', 'data-variant': vid, disabled: true, title: 'Od razu zapisuje zmiany tego wariantu w Selly (Enter w polu też). Zapytamy tylko przy cenie poza normą, zmianie VAT albo gdy stan spadnie do 0.', onclick: async () => {
    if (saving) return;   // pisanie w trakcie zapisu odblokowuje przycisk — ten sam zapis nie wychodzi drugi raz
    const f = changes();
    const bad = Object.keys(f).map(k => (k === 'default' || k === 'is_promotion' ? '' : checkVariantValue(kindOf(k), f[k], LABEL[k]))).find(Boolean);
    say(bad || '', true);
    if (bad) { if (moreRow.hidden && MORE.some(m => m[1] === bad.split(':')[0])) toggleMore(); return; }
    const a = document.activeElement, k0 = a && a.dataset && (tr.contains(a) || moreRow.contains(a)) ? a.dataset.k : '', at = k0 && k0 in more ? '' : k0 ? 'tr[data-variant="' + vid + '"] [data-k="' + k0 + '"]' : 'button[data-variant="' + vid + '"]';
    const back = k0 && k0 in more ? () => { const b = document.querySelector('[data-vmore="' + vid + '"]'), i = document.getElementById('prodV' + vid + '_' + k0); if (i && !i.offsetParent && b) b.click(); if (i) i.focus({ preventScroll: true }); } : () => {};
    saving = save.disabled = true; say('Zapisuję w Selly…');
    try {
      const r = await quickVariant(id, vid, f, Object.fromEntries(Object.keys(f).map(k => [k, orig[k]])), name);
      if (!r) { say('Nic nie zapisano.'); return; }
      const text = '✓ Zapisano: ' + rowsOf(f).map(x => x.label + ' ' + (x.before === '' ? 'puste' : x.before) + ' → ' + (x.after === '' ? 'puste' : x.after)).join(', ');
      Object.assign(orig, f); chg();
      if (othersTyped() || !tr.isConnected) tell(vid, text); else await reload(false, () => { tell(vid, text, false, at); back(); });
    } catch (e) {
      if (!changedInSelly(e)) { tell(vid, 'Nie udało się zapisać: ' + (e.message || 'błąd'), true); return; }
      if (!tr.isConnected) { flash('', 'Wariant „' + name + '”: nic nie zapisano, bo dane zmieniły się w Selly.', 'error'); return; }
      await reload(false, () => { put(f); tell(vid, CHANGED + ', a Twoje wartości zostały w polach — porównaj i zapisz ponownie.', true, at); back(); });
    } finally { saving = false; chg(); }
  } }, 'Zapisz');
  const del = el('button', { type: 'button', class: 'secondary small danger', write: 'produkty', 'data-vdel': vid, title: 'Usuwa ten wariant z Selly (zapytamy o potwierdzenie)', 'aria-label': 'Usuń wariant ' + name, onclick: () =>
    previewModal({ id: 'prodVarDel', title: 'Usunąć wariant „' + name + '”?', danger: true, write: 'produkty', okLabel: 'Usuń wariant',
      intro: 'Wariant zniknie ze sklepu razem ze swoim stanem (' + (orig.quantity || '0') + ' szt.) i ceną. Tej operacji nie da się cofnąć.',
      note: 'Zamówienia, w których ten wariant już jest, zostają bez zmian.',
      onOk: async (close, fail) => {
        try { await api('products:variantDelete', { id, variantId: vid }); close(); flash('', 'Wariant usunięty'); reload(); }
        catch (e) { fail('Nie udało się usunąć wariantu: ' + (e.message || 'błąd')); }
      } }) }, 'Usuń');
  const moreBtn = el('button', { type: 'button', class: 'secondary small', 'aria-expanded': 'false', 'aria-controls': 'prodVMore' + vid, 'data-vmore': vid, title: 'Pokazuje ceny hurtowe, VAT, czas dostawy i lokalizację wariantu', onclick: () => toggleMore() }, 'Więcej ▾');
  const moreRow = el('tr', { class: 'pk-vmore', id: 'prodVMore' + vid, hidden: true }, el('td', { colspan: '9' },
    el('div', { class: 'pk-grid' }, MORE.map(([k, label, , tip]) => el('label', { class: 'pk-f', title: tip }, el('span', { class: 'pk-l tip' }, label), more[k])))));
  function toggleMore() { moreRow.hidden = !moreRow.hidden; moreBtn.setAttribute('aria-expanded', String(!moreRow.hidden)); moreBtn.textContent = moreRow.hidden ? 'Więcej ▾' : 'Mniej ▴'; }
  const chg = () => { const f = changes(), d = Object.keys(f).length > 0; chgs.set(rowsOf(f)); save.disabled = !d; tr.classList.toggle('dirty-row', d); moreRow.classList.toggle('dirty-row', d); };
  const tr = el('tr', { 'data-variant': vid }, el('td', { class: 'pk-ct' }, name, chgs.node, err), el('td', { 'data-label': 'Kod' }, ins.code), el('td', { 'data-label': 'EAN' }, ins.ean), el('td', { class: 'n', 'data-label': 'Cena (zł)' }, ins.price), el('td', { class: 'n', 'data-label': 'Stan' }, ins.quantity),
    el('td', { class: 'n nw', 'data-label': 'Pozycja' }, ins.position, moveBtns(vid, name, o)), el('td', { 'data-label': 'Domyślny' }, def), el('td', { 'data-label': 'Promocja' }, promo), el('td', { class: 'nw pk-vact' }, moreBtn, save, del));
  const undo = () => { for (const [k, i] of Object.entries({ ...ins, ...more })) i.value = orig[k]; def.checked = orig.default; promo.checked = orig.is_promotion; say(''); chg(); };
  for (const n of [tr, moreRow]) { n.addEventListener('input', () => { say(''); chg(); }); n.addEventListener('change', chg); }
  for (const i of [...Object.values(ins), ...Object.values(more), def, promo]) i.addEventListener('keydown', rowKeys(save, undo, () => tr.classList.contains('dirty-row')));
  return [tr, moreRow];
}

// ─── Dodawanie wariantu ──────────────────────────────────────────────────────────────────────────
let groupsP = null;
const itemsCache = new Map();
const groups = () => { if (!groupsP) groupsP = cachedRead('res:options', { res: 'atrybuty' }, { ttl: 10 * 60e3, personal: false, onUpdate: r => { groupsP = Promise.resolve(r.options || []); } }).then(r => r.options || [], e => { groupsP = null; throw e; }); return groupsP; };
const itemsOf = gid => { if (!itemsCache.has(gid)) itemsCache.set(gid, api('res:get', { res: 'atrybuty', id: gid }).then(r => (r.items || []).slice().sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0)), e => { itemsCache.delete(gid); throw e; })); return itemsCache.get(gid); };

/** Kombinacja wartości istniejących wariantów (feature_id), żeby ostrzec przed duplikatem. */
const comboOf = v => (Array.isArray(v.features) ? v.features.map(f => str(f && (f.feature_id != null ? f.feature_id : f.attribute_id))).filter(Boolean).sort().join(',') : '');

export function addVariantForm(host, o) {
  const { id, product, reload, existing } = o;
  const msg = el('div', { class: 'pk-err', role: 'alert', hidden: true });
  const pairsHost = el('div', { class: 'pk-vpairs', id: 'prodVarPairs' });
  const pairs = [];
  let groupList = [];
  function addPair() {
    const g = el('select', { 'aria-label': 'Grupa (np. Kolor)', 'data-vg': String(pairs.length) }, el('option', { value: '' }, '— grupa, np. Kolor —'), groupList.map(x => el('option', { value: str(x.value) }, x.label)));
    const v = el('select', { 'aria-label': 'Wartość', 'data-vv': String(pairs.length), disabled: true }, el('option', { value: '' }, '— najpierw wybierz grupę —'));
    const pair = { g, v };
    g.addEventListener('change', async () => {
      v.replaceChildren(el('option', { value: '' }, g.value ? 'Wczytuję wartości…' : '— najpierw wybierz grupę —')); v.disabled = true;
      if (!g.value) return;
      try {
        const items = await itemsOf(g.value);
        v.replaceChildren(el('option', { value: '' }, items.length ? '— wybierz wartość —' : 'Ta grupa nie ma wartości'), ...items.map(x => el('option', { value: str(x.attribute_id) }, str(x.name) || '#' + x.attribute_id)));
        v.disabled = !items.length;
      } catch (e) { v.replaceChildren(el('option', { value: '' }, 'Nie udało się wczytać wartości')); }
    });
    const rm = el('button', { type: 'button', class: 'secondary small', title: 'Usuń tę cechę z nowego wariantu', 'aria-label': 'Usuń cechę', onclick: () => { pairs.splice(pairs.indexOf(pair), 1); row.remove(); } }, '✕');
    const row = el('div', { class: 'pk-vpair' }, g, v, rm);
    pairs.push(pair); pairsHost.append(row);
  }
  const f = {};
  const mk = (k, label, kind, tip, val) => { f[k] = input(kind, val, label, { id: 'prodVarNew_' + k, title: tip }); return el('label', { class: 'pk-f', title: tip }, el('span', { class: 'pk-l tip' }, label), f[k]); };
  const def = el('input', { type: 'checkbox', id: 'prodVarNew_default', 'aria-label': 'Wariant domyślny' }), promo = el('input', { type: 'checkbox', id: 'prodVarNew_is_promotion', 'aria-label': 'Promocja' });
  const go = el('button', { type: 'button', class: 'primary', write: 'produkty', id: 'prodVarNewGo', title: 'Sprawdza dane i pokazuje podgląd nowego wariantu przed zapisem w Selly', onclick: () => submit() }, 'Dalej: podgląd');
  host.replaceChildren(el('div', { class: 'pk-sec card ord-dialog', role: 'group', 'aria-label': 'Nowy wariant' },
    el('h3', null, 'Nowy wariant'),
    el('p', { class: 'muted small' }, 'Wybierz cechy wariantu, np. Kolor: czerwony (i ewentualnie Rozmiar: L). Grupy i wartości ustawiasz w „Warianty i opcje”.'),
    pairsHost,
    el('button', { type: 'button', class: 'linkbtn', id: 'prodVarPairAdd', title: 'Dodaje kolejną cechę (np. rozmiar obok koloru)', onclick: addPair }, '+ kolejna cecha'),
    el('div', { class: 'pk-grid' },
      mk('price', 'Cena (zł)', 'money', 'Cena brutto wariantu. Domyślnie cena produktu.', str(product.price)),
      mk('quantity', 'Stan (szt.)', 'int', 'Stan wariantu w Selly', '0'),
      mk('code', 'Kod', 'text', 'Kod producenta wariantu (opcjonalnie)', ''),
      mk('ean', 'EAN', 'text', 'Kod kreskowy wariantu (opcjonalnie)', ''),
      el('div', { class: 'pk-f' }, el('span', { class: 'pk-l' }, 'Oznaczenia'), el('div', { class: 'pk-chks' },
        el('label', { class: 'pk-chk', title: 'Ten wariant będzie wybrany domyślnie na stronie produktu' }, def, el('span', { class: 'tip' }, 'Domyślny')),
        el('label', { class: 'pk-chk', title: 'Wariant oznaczony jako promowany na karcie produktu' }, promo, el('span', { class: 'tip' }, 'Promocja'))))),
    filterSection('Ceny hurtowe, VAT, dostawa', el('div', { class: 'pk-grid' }, MORE.map(([k, label, kind, tip]) => mk(k, label, kind, tip, k === 'vat' ? str(product.vat_rate) : ''))), { fold: true, tip: 'Opcje dodatkowe' }),
    msg,
    el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', id: 'prodVarNewCancel', onclick: () => o.onClose() }, 'Anuluj'), go)));
  groups().then(list => { groupList = list; addPair(); }, e => { msg.textContent = 'Nie udało się wczytać grup wariantów: ' + (e.message || 'błąd'); msg.hidden = false; });

  function submit() {
    const show = t => { msg.textContent = t; msg.hidden = !t; return !t; };
    const chosen = pairs.filter(x => x.g.value || x.v.value);
    if (!chosen.length || chosen.some(x => !x.v.value)) return show('Wybierz grupę i wartość dla każdej cechy (np. Kolor: czerwony).');
    const gids = chosen.map(x => x.g.value);
    if (new Set(gids).size !== gids.length) return show('Każda grupa może wystąpić tylko raz (np. jeden kolor na wariant).');
    const attrs = chosen.map(x => x.v.value);
    if (existing.some(v => comboOf(v) && comboOf(v) === attrs.slice().sort().join(','))) return show('Wariant z takimi cechami już istnieje.');
    const fields = {};
    const kinds = Object.fromEntries([...MAIN, ...MORE].map(x => [x[0], [x[2], x[1]]]));
    for (const k of Object.keys(f)) {
      const val = f[k].value.trim(), [kind, label] = kinds[k];
      const bad = checkVariantValue(kind, val, label); if (bad) return show(bad);
      if (val !== '') fields[k] = val;
    }
    if (def.checked) fields.default = true;
    if (promo.checked) fields.is_promotion = true;
    show('');
    const txt = s => s.options[s.selectedIndex] ? s.options[s.selectedIndex].textContent : '';
    const rows = chosen.map(x => ({ label: txt(x.g), before: '', after: txt(x.v) })).concat(Object.keys(fields).map(k => ({ label: LABEL[k] || k, before: '', after: showVal(k, fields[k]) })));
    const z = zeroAsk(fields, ['price']);
    previewModal({ id: 'prodVarNewPreview', title: 'Dodać wariant?', write: 'produkty', okLabel: z.warn ? 'Dodaj z ceną 0 zł' : 'Dodaj w Selly', danger: !!z.warn, warn: z.warn, rows,
      intro: 'Nowy wariant produktu „' + (product.name || id) + '”:', note: 'Zdjęcie wariantu ustawisz potem w sekcji „Zdjęcie wariantu” pod listą wariantów.',
      onOk: async (close, fail) => {
        try { await api('products:variantAdd', { id, attributes: attrs, fields, ...z.ok }); close(); flash('', 'Wariant dodany w Selly'); reload(); }
        catch (e) { fail('Nie udało się dodać wariantu: ' + (e.message || 'błąd')); }
      } });
    return true;
  }
}
