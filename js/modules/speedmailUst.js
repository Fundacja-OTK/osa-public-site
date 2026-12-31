// „Wysyłka SpeedMail” → zakładka Ustawienia (sekcje 2–4, 6–8 specyfikacji) wg wzorca ustawień raportu (docs/ui-system.md):
// na górze jedno zdanie „Obowiązuje:” (każdy fragment przenosi do swojego ustawienia), na pierwszym planie dwa pytania („Kiedy SpeedMail pakuje?”,
// „Przy jakiej dostawie?”) i lista produktów (zwinięta, podstawowe kolumny), reszta w jednym „Więcej opcji” z grupami wg intencji:
// Co trafia do SpeedMail (rozbicia zestawów, produkt z lokalizacją, statusy) · Alerty · Plik dla SpeedMail · Prognoza sprzedaży.
// Zmiana pola nie przerysowuje widoku — przerysowuje się tylko zmieniona część (dodanie / usunięcie produktu, rozbicia, wybór lat szczytów).
// Wspólne dla wszystkich (D1); zapis tylko administrator panelu (sm:configSave z wersją — dwie osoby nie nadpiszą sobie zmian). Walidacja: shared/speedmail.js.
// W „Prognoza sprzedaży”: propozycje szczytów sprzedaży z poprzednich sezonów (sm:history, SM.peaks) — „Użyj” wstawia punkty prognozy do szkicu.
import { el, dateInput, flash, toggleSwitch } from '../core/ui.js?v=56c844f7';
import { S, SM, nf, dmy, notice, statusName, fold, save, reload, jobBusy, loadError } from './speedmailKit.js?v=56c844f7';

let draft = null;   // { of: wersja, cfg: kopia robocza, info: '' }
let peakYears = null;   // lata wybrane do propozycji szczytów (null = wszystkie z danymi)
let allCols = false;    // lista produktów: wszystkie kolumny (domyślnie tylko podstawowe)
const clone = x => JSON.parse(JSON.stringify(x));
const dirty = () => !!draft && JSON.stringify(draft.cfg) !== JSON.stringify(S.d.v.cfg);
// Części ustawień → wycinek konfiguracji (znacznik „niezapisane” przy części; formy dostawy bez względu na kolejność)
const PARTS = {
  products: c => c.products, bundles: c => c.bundles, dates: c => c.dates, delivery: c => c.couriers.slice().sort(), location: c => c.locationWord,
  statuses: c => c.statuses, alerts: c => c.thresholds, file: c => c.file, pace: c => c.pace,
};
const MORE_PARTS = 'bundles,location,statuses,alerts,file,pace';
const partDirty = k => !!draft && JSON.stringify(PARTS[k](draft.cfg)) !== JSON.stringify(PARTS[k](S.d.v.cfg));
function markDirty() {
  const bar = document.getElementById('smSetBar');
  if (bar) bar.hidden = !dirty();
  for (const m of document.querySelectorAll('#smSettings [data-chg]')) {
    const n = m.dataset.chg.split(',').filter(partDirty).length;
    m.hidden = !n;
    if (m.dataset.count) m.textContent = '· niezapisane: ' + n;
  }
}
/** Znacznik „niezapisane” w nagłówku części (ukryty, dopóki część jest bez zmian). */
const chgMark = (keys, count) => el('span', { class: 'sm-chg', 'data-chg': keys, 'data-count': count ? '1' : null, hidden: true,
  title: count ? 'Tyle części w „Więcej opcji” ma niezapisane zmiany' : 'Ta część ma niezapisane zmiany — zapisz je przyciskiem „Zapisz ustawienia” na dole' }, '· niezapisane');
/** Zwijana część z opisem w nagłówku i znacznikiem niezapisanych zmian. */
function part(id, title, sum, keys, ...body) {
  const f = fold(id, [title, sum], ...body);
  f.querySelector('summary').append(chgMark(keys));
  return f;
}
/** Podmienia jedną część widoku (bez przerysowania całości) i odświeża znaczniki zmian. */
function swap(id, node) {
  const old = document.getElementById(id);
  if (old) old.replaceWith(node);
  markDirty();
  return node;
}
function setInfo(text) {
  draft.info = text;
  const box = document.getElementById('smSetInfo');
  if (box) box.replaceChildren(text ? notice('warn', text) : '');
}
const hint = text => el('p', { class: 'sm-hint' }, text);
const idsText = ids => ids.map(x => x.id + (Number(x.per) !== 1 ? '×' + nf(x.per).replace(/\s/g, '') : '')).join(', ');
const parseIds = t => String(t).split(/[,;\s]+/).filter(Boolean).map(x => { const m = /^(\d+)(?:[x×*]([\d.,]+))?$/i.exec(x); return m ? { id: m[1], per: m[2] ? m[2].replace(',', '.') : 1 } : { id: x, per: 1 }; });
const pointsText = pts => pts.map(p => p.day + ' = ' + nf(p.pct)).join('\n');
const parsePoints = t => String(t).split(/\n+/).map(x => x.trim()).filter(Boolean).map(x => { const m = /^(\d{4}-\d{2}-\d{2})\s*[=:;]\s*([\d.,]+)\s*%?$/.exec(x); return m ? { day: m[1], pct: m[2] } : { day: x, pct: '' }; });

/** Pole tekstowe / liczbowe związane z polem obiektu roboczego (bez przerysowania przy pisaniu). */
function inp(obj, field, o = {}) {
  const e = el('input', { type: 'text', inputmode: o.num ? 'decimal' : null, class: 'sm-in' + (o.num ? ' n' : '') + (o.wide ? ' wide' : ''), value: o.get ? o.get(obj[field]) : (obj[field] == null ? '' : String(obj[field]).replace('.', o.num ? ',' : '.')),
    'aria-label': o.label, title: o.tip || null, maxlength: String(o.max || 120), placeholder: o.ph || null, id: o.id || null });
  e.addEventListener('input', () => { obj[field] = o.set ? o.set(e.value) : e.value.trim(); markDirty(); });
  return e;
}
const check = (obj, field, label, tip, o = {}) => {
  const c = el('input', { type: 'checkbox', disabled: o.disabled || null });
  c.checked = !!obj[field];
  c.addEventListener('change', () => { obj[field] = c.checked; markDirty(); });
  return el('label', { class: 'sm-check', title: tip || null }, c, ' ', el('span', { class: tip && label ? 'tip' : null }, label));
};
const thh = (label, tip) => el('th', null, el('span', { class: tip && tip !== label ? 'tip' : null, title: tip || label }, label));
/** Pole z etykietą nad kontrolką i jednozdaniowym opisem pod nią. */
const field = (label, tip, control, text) => el('div', { class: 'sm-opt' }, el('label', { class: 'field-inline', title: tip }, el('span', { class: 'tip' }, label), control), text ? hint(text) : null);
const dateF = (obj, field0, label, tip, id, text) => field(label, tip, dateInput({ id, value: obj[field0], label, title: tip, onChange: val => { obj[field0] = val; markDirty(); } }), text);

/** Przenosi do ustawienia: rozwija części, w których leży, przewija i daje fokus pierwszemu polu. */
function jump(id) {
  const t = document.getElementById(id);
  if (!t) return;
  for (let d = t.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
  if (t.tagName === 'DETAILS') t.open = true;
  t.scrollIntoView({ block: 'start', behavior: 'smooth' });
  const f = t.querySelector('input:not([disabled]), select:not([disabled]), textarea:not([disabled])');
  if (f) f.focus({ preventScroll: true });
}

// Kolumny listy produktów: [nagłówek, podpowiedź, podstawowa?, komórka]
const PROD_COLS = [
  ['Produkt', 'Nazwa produktu w panelu i w pliku dla SpeedMail', true, p => inp(p, 'name', { label: 'Nazwa produktu', wide: true })],
  ['ID w Selly', 'Numery produktów w Selly, po przecinku. Gdy jedna sztuka w sklepie to kilka sztuk towaru, dopisz mnożnik: 146×50. Puste = produkt tylko w SpeedMail (np. gazety).', true,
    p => inp(p, 'ids', { label: 'ID w Selly: ' + p.name, get: idsText, set: parseIds, ph: 'np. 8953, 8993' })],
  ['Jedn.', 'Jednostka, w której liczymy stan: szt., kg, kpl', false, p => inp(p, 'unit', { label: 'Jednostka: ' + p.name, max: 10 })],
  ['Opakowanie', 'Ile jednostek ma jedno opakowanie SpeedMail (wiązka 50, paczka 100…). W pliku dla SpeedMail ilości są w opakowaniach.', false, p => inp(p, 'pack', { label: 'Opakowanie: ' + p.name, num: true })],
  ['Nazwa opak.', 'Jak nazywa się opakowanie: wiązka, paczka, rolka', false, p => inp(p, 'packName', { label: 'Nazwa opakowania: ' + p.name, max: 30 })],
  ['Kolumna w pliku', 'Nagłówek kolumny tego produktu w tabeli zleceń dla SpeedMail', false, p => inp(p, 'col', { label: 'Kolumna w pliku: ' + p.name, wide: true })],
  ['Kolejność', 'Kolejność kolumny w pliku (rosnąco). Jeden stały układ na cały sezon.', false, p => inp(p, 'pos', { label: 'Kolejność: ' + p.name, num: true })],
  ['Wysłane', 'Ile wysłano do SpeedMail na start sezonu (stan początkowy). Dosyłki zapisuj w zakładce „Stan w SpeedMail”.', true,
    p => inp(p, 'sent', { label: 'Wysłane: ' + p.name, num: true, tip: 'Propozycja ze specyfikacji: wariant A ' + nf(p.propA) + ', wariant B ' + nf(p.propB) })],
  ['Minimum', 'Stałe minimum: poniżej tej ilości alert jest czerwony', true, p => inp(p, 'min', { label: 'Minimum: ' + p.name, num: true })],
  ['Typowe zam.', 'Ile zwykle jest w jednym zamówieniu — do alertu żółtego (stan mniejszy niż kilka typowych zamówień)', false, p => inp(p, 'typical', { label: 'Typowe zamówienie: ' + p.name, num: true })],
  ['Przedsprz.', 'Produkt z przedsprzedaży: SpeedMail wysyła go od dnia startu przedsprzedaży', false, p => check(p, 'presale', '', 'Produkt z przedsprzedaży')],
  ['Prognoza sezonu', 'Prognoza sprzedaży do końca sezonu — do zakładki „Tempo sprzedaży”', true, p => inp(p, 'forecast', { label: 'Prognoza sezonu: ' + p.name, num: true })],
];

/** Część „Jakie produkty?”: lista produktów SpeedMail (podstawowe kolumny; reszta po przełączniku), propozycje ze specyfikacji schowane. */
function secProducts(c, admin) {
  const wide = allCols || !admin, cols = PROD_COLS.filter(x => wide || x[2]);
  const prefill = (fieldName, variant, what) => el('button', { type: 'button', class: 'secondary small', title: 'Wstawia do kolumny „' + what + '” liczby z wariantu ' + variant + ' specyfikacji (plik v3). To tylko propozycja — sprawdź, popraw i zapisz. Bez zapisu nic się nie zmieni.',
    onclick: () => {
      for (const p of c.products) p[fieldName] = variant === 'A' ? p.propA : p.propB;
      setInfo('Wstawiono PROPOZYCJĘ ze specyfikacji (wariant ' + variant + ') do kolumny „' + what + '”. Sprawdź liczby z faktycznie skompletowanym towarem, popraw i kliknij „Zapisz ustawienia” — dopiero wtedy zaczną obowiązywać.');
      swap('smSetProducts', secProducts(c, admin));
    } }, 'Propozycja ' + variant);
  const removeProd = i => { const key = c.products[i].key; c.products.splice(i, 1); for (const b of c.bundles) b.parts = b.parts.filter(x => x.key !== key); swap('smSetProducts', secProducts(c, admin)); swap('smSetBundles', secBundles(c)); };
  const addProd = () => {
    c.products.push({ key: 'p' + Date.now().toString(36), name: '', unit: 'szt.', pack: 1, packName: '', col: '', pos: (Math.max(0, ...c.products.map(x => Number(x.pos) || 0)) + 10), ids: [], sent: 0, min: 0, typical: 1, presale: false, forecast: 0, propA: 0, propB: 0 });
    const n = swap('smSetProducts', secProducts(c, admin)), f = n.querySelector('tbody tr:last-child input');
    if (f) f.focus();
  };
  const names = c.products.map(p => p.name).filter(Boolean);
  return part('smSetProducts', 'Jakie produkty?', ' — ' + c.products.length + ' na liście SpeedMail' + (names.length ? ': ' + names.slice(0, 3).join(', ') + (names.length > 3 ? '…' : '') : ''), 'products',
    hint('Zamówienie idzie do SpeedMail tylko wtedy, gdy wszystkie jego produkty są na tej liście. Ilości w sztukach (OrszaKrówki w kg). „Wysłane” = ile towaru trafiło do SpeedMail na start sezonu.'),
    el('div', { class: 'sm-prodtools' },
      admin ? toggleSwitch({ id: 'smSetAllCols', label: 'Wszystkie kolumny', checked: allCols, tip: 'Włączone: także jednostka, opakowanie, kolumna i kolejność w pliku, typowe zamówienie i przedsprzedaż. Wyłączone: tylko kolumny zmieniane co sezon.',
        onChange: on => { allCols = on; swap('smSetProducts', secProducts(c, admin)); const s = document.getElementById('smSetAllCols'); if (s) s.focus(); } }) : el('span'),
      fold('smSetProdProp', ['Wstaw propozycję ze specyfikacji', ' — liczby wariantu A / B do „Wysłane” albo „Prognoza sezonu”'],
        el('div', { class: 'toolbar', style: 'margin-top:var(--s2)' },
          el('span', { class: 'tip', title: 'Liczby z tabeli w specyfikacji (kolumna „Do SM: A / B”). Wstawiane tylko na Twoje kliknięcie, jako propozycja do potwierdzenia.' }, 'Do „Wysłane”:'), prefill('sent', 'A', 'Wysłane'), prefill('sent', 'B', 'Wysłane'),
          el('span', { class: 'tip', title: 'Prognoza sezonu nie jest podana w specyfikacji osobno — jako punkt wyjścia można przyjąć ilości wariantu A / B i je poprawić.' }, 'do „Prognoza”:'), prefill('forecast', 'A', 'Prognoza sezonu'), prefill('forecast', 'B', 'Prognoza sezonu')))),
    el('div', { class: 'table-wrap' }, el('table', { id: 'smSetProdTable', class: 'sm-edit' },
      el('thead', null, el('tr', null, cols.map(([h, t]) => thh(h, t)), thh('Usuń', 'Usuń produkt z listy SpeedMail'))),
      el('tbody', null, c.products.map((p, i) => el('tr', { 'data-key': p.key }, cols.map(x => el('td', null, x[3](p))),
        el('td', null, el('button', { type: 'button', class: 'ghost small', title: 'Usuń produkt z listy SpeedMail (nie da się, gdy ma już zapisane zlecenia albo korekty)', 'aria-label': 'Usuń ' + p.name, onclick: () => removeProd(i) }, '✕'))))))),
    el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', id: 'smSetAddProd', onclick: addProd }, '+ Dodaj produkt')));
}

/** Rozbicia zestawów (zwijane w grupie „Co trafia do SpeedMail”). */
function secBundles(c) {
  const re = () => swap('smSetBundles', secBundles(c));
  const prodSel = p0 => { const s = el('select', { 'aria-label': 'Składnik' }, c.products.map(p => el('option', { value: p.key }, p.name || '(bez nazwy)'))); s.value = p0.key; s.addEventListener('change', () => { p0.key = s.value; markDirty(); }); return s; };
  return part('smSetBundles', 'Rozbicia zestawów', ' — ' + c.bundles.length + ': pozycja zamówienia zamieniana na produkty SpeedMail (np. licencja)', 'bundles',
    hint('Gdy Selly pokazuje zestaw jako jedną linię zamówienia, panel rozbija go na składniki wg tej listy. Gdy Selly sam rozbija zestaw w koszyku, składniki są zwykłymi pozycjami — oba przypadki działają.'),
    c.bundles.map((b, i) => el('div', { class: 'sm-bundle', 'data-id': String(b.id) },
      el('div', { class: 'toolbar', style: 'margin-top:0' }, el('label', { class: 'field-inline' }, 'ID w Selly', inp(b, 'id', { label: 'ID zestawu w Selly', max: 12 })), el('label', { class: 'field-inline' }, 'Nazwa', inp(b, 'name', { label: 'Nazwa zestawu', wide: true })),
        el('button', { type: 'button', class: 'ghost small', title: 'Usuń to rozbicie', onclick: () => { c.bundles.splice(i, 1); re(); } }, '✕ usuń')),
      el('ul', { class: 'sm-parts' }, b.parts.map((p0, k) => el('li', null, inp(p0, 'qty', { label: 'Ilość składnika', num: true }), ' × ', prodSel(p0),
        el('button', { type: 'button', class: 'ghost small', title: 'Usuń składnik', 'aria-label': 'Usuń składnik', onclick: () => { b.parts.splice(k, 1); re(); } }, '✕'))),
      el('li', null, el('button', { type: 'button', class: 'ghost small', title: c.products.length ? 'Dodaj składnik zestawu (produkt z listy SpeedMail)' : 'Najpierw dodaj produkty w „Jakie produkty?”', disabled: c.products.length ? null : true,
        onclick: () => { b.parts.push({ key: c.products[0].key, qty: 1 }); re(); } }, '+ składnik'))))),
    el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', onclick: () => { c.bundles.push({ id: '', name: '', parts: [] }); re(); } }, '+ Dodaj rozbicie')));
}

/** Prognoza sprzedaży (zwijana w „Więcej opcji”): daty sezonu, punkty prognozy, szczyty z poprzednich sezonów. */
function secPace(c, saved) {
  const pts = el('textarea', { id: 'smSetPoints', rows: '4', 'aria-label': 'Punkty prognozy', placeholder: '2026-11-16 = 15\n2026-12-01 = 45\n2026-12-15 = 85' });
  pts.value = pointsText(c.pace.points);
  pts.addEventListener('input', () => { c.pace.points = parsePoints(pts.value); markDirty(); });
  return part('smSetPace', 'Prognoza sprzedaży', ' — od ' + dmy(c.pace.from) + ' do ' + dmy(c.pace.to) + (c.pace.points.length ? ', ' + c.pace.points.length + ' punkty prognozy' : ', prognoza liniowa (założenie)'), 'pace',
    hint('Do zakładki „Tempo sprzedaży”: sprzedaż narastająco wobec prognozy.'),
    el('div', { class: 'sm-fields' },
      dateF(c.pace, 'from', 'Początek sprzedaży sezonu', 'Od tego dnia liczymy sprzedaż narastająco', 'smSetPaceFrom'),
      dateF(c.pace, 'to', 'Koniec sezonu', 'Dzień, w którym sprzedaż powinna osiągnąć 100% prognozy', 'smSetPaceTo'),
      field('Punkty prognozy (data = % prognozy sprzedany do tego dnia)', 'Jak sprzedaż rozkłada się w czasie. Jeden punkt w wierszu: data = procent prognozy sprzedany do tego dnia, np. „2026-12-01 = 40”. Bez punktów panel przyjmuje równą sprzedaż każdego dnia (prosta) — to uproszczenie.', pts,
        'Puste = równa sprzedaż każdego dnia. Gotową krzywą wstawisz z tabeli szczytów poniżej.')),
    peakBox(c, saved));
}

export function viewSettings() {
  const v = S.d.v, admin = !!v.isAdmin;
  if (!draft || (draft.of !== v.version && !draft.saved)) draft = { of: v.version, cfg: clone(v.cfg), info: '' };
  const c = draft.cfg, box = el('div', { id: 'smSettings' }), cur = v.cfg;

  // „Obowiązuje:” — zapisane ustawienia jednym zdaniem; fragment przenosi do swojego ustawienia
  const now = (label, tip, id) => el('button', { type: 'button', class: 'link', title: tip + ' — kliknij, aby przejść do tego ustawienia', onclick: () => jump(id) }, label);
  box.append(el('div', { class: 'card' },
    el('h3', { style: 'margin-top:0' }, 'Ustawienia SpeedMail'),
    el('p', { class: 'muted small', style: 'margin:0' }, 'Wspólne dla wszystkich użytkowników panelu. ' + (v.isDefault ? 'To ustawienia startowe ze specyfikacji — jeszcze nikt ich nie zapisał.' : 'Ostatnia zmiana: ' + (v.savedBy || '—') + ', ' + (v.savedMs ? new Date(v.savedMs).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : '—') + '.') +
      (admin ? '' : ' Zmienia je administrator panelu — tu widzisz je tylko do podglądu.')),
    el('div', { class: 'sm-now', id: 'smSetNow' }, el('span', { class: 'sm-now-l' }, 'Obowiązuje:'),
      now('SpeedMail pakuje od ' + dmy(cur.dates.smStart) + ' do ' + dmy(cur.dates.lastHandover), 'Terminy sezonu', 'smSetDates'), '·',
      now('przedsprzedaż od ' + dmy(cur.dates.presaleStart), 'Start wysyłki przedsprzedaży', 'smSetDates'), '·',
      now('dostawa: ' + (cur.couriers.length ? cur.couriers.length + ' ' + (cur.couriers.length === 1 ? 'forma' : cur.couriers.length < 5 ? 'formy' : 'form') : 'żadna'), 'Formy dostawy, przy których pakuje SpeedMail: ' + (cur.couriers.join(', ') || '—'), 'smSetDelivery'), '·',
      now('produkty: ' + cur.products.length, 'Lista produktów SpeedMail', 'smSetProducts')),
    el('div', { id: 'smSetInfo' }, draft.info ? notice('warn', draft.info) : '')));

  const body = el('fieldset', { class: 'sm-set', disabled: admin ? null : true, 'aria-label': 'Ustawienia SpeedMail' });
  box.append(el('div', { class: 'card' }, body));

  // 1. Pytanie: kiedy
  body.append(el('section', { class: 'sm-q', id: 'smSetDates' },
    el('h4', { class: 'sm-qh' }, 'Kiedy SpeedMail pakuje?', chgMark('dates')),
    el('div', { class: 'sm-fields' },
      dateF(c.dates, 'smStart', 'Od dnia (zamówienia bez przedsprzedaży)', 'Zamówienia bez przedsprzedaży złożone przed tym dniem pakujemy sami', 'smSetStart', 'Zamówienia złożone wcześniej pakujemy sami.'),
      dateF(c.dates, 'presaleStart', 'Start wysyłki przedsprzedaży', 'Zamówienia z przedsprzedażą SpeedMail wysyła od tego dnia (także złożone wcześniej); do tego dnia zlecenia czekają', 'smSetPresale', 'Do tego dnia zlecenia z przedsprzedażą czekają w SpeedMail.'),
      dateF(c.dates, 'lastHandover', 'Ostatni dzień przekazania do SpeedMail', 'Zamówienia złożone później — i wszystkie od następnego dnia — pakujemy sami', 'smSetLast', 'Od następnego dnia wszystkie zamówienia pakujemy sami.'))));

  // 2. Pytanie: przy jakiej dostawie
  const names = [...new Set(c.couriers.concat(v.deliveries))].sort((a, b) => a.localeCompare(b, 'pl'));
  body.append(el('section', { class: 'sm-q', id: 'smSetDelivery' },
    el('h4', { class: 'sm-qh' }, el('span', { class: 'tip', title: 'Pozostałe formy (paczkomaty, odbiór osobisty, Orlen Paczka, Kurier DPD / UPS / PALETA, Ceneo) zawsze pakujemy sami. „SpeedMail” to forma dostawy licencji — liczona jak kurier (założenie ze specyfikacji).' }, 'Przy jakiej dostawie?'), chgMark('delivery')),
    hint('Zaznacz formy dostawy, przy których zamówienie może pakować SpeedMail. Pozostałe zawsze pakujemy sami.'),
    el('div', { class: 'statuses', id: 'smSetCouriers' }, names.map(n => {
      const cb = el('input', { type: 'checkbox' }); cb.checked = c.couriers.includes(n);
      cb.addEventListener('change', () => { c.couriers = cb.checked ? c.couriers.concat([n]) : c.couriers.filter(x => x !== n); markDirty(); });
      return el('label', null, cb, ' ', n);
    }))));

  // 3. Produkty (zwinięte — długa tabela)
  body.append(secProducts(c, admin));

  // 4. Więcej opcji
  const stSel = (fieldName, label, tip) => { const s = el('select', { 'aria-label': label }, el('option', { value: '' }, '— dobierz po nazwie (' + (statusName(v.use[fieldName]) || 'brak') + ') —'), v.statuses.map(x => el('option', { value: x.id }, x.name))); s.value = c.statuses[fieldName] || '';
    s.addEventListener('change', () => { c.statuses[fieldName] = s.value; markDirty(); }); return field(label, tip, s); };
  const T = c.thresholds, numF = (fieldName, label, tip, text) => field(label, tip, inp(T, fieldName, { label, num: true }), text);
  const sw = (fieldName, label, tip) => toggleSwitch({ label, tip, checked: !!c.file[fieldName], onChange: on => { c.file[fieldName] = on; markDirty(); } });
  const addr = sw('address', 'Dane klienta do wysyłki', 'Kolumny: imię i nazwisko, firma, ulica i numer, kod pocztowy, miejscowość, kraj, telefon i e-mail — z adresu wysyłki zamówienia. To dane osobowe: włącz tylko, gdy SpeedMail ich potrzebuje. Plik z tymi kolumnami pobierze tylko osoba z dostępem do Zamówień.');
  const grp = (title, tip, ...nodes) => el('div', { class: 'sm-grp' }, el('h4', { class: 'sm-gh tip', title: tip }, title), ...nodes);
  const more = fold('smSetMore', ['Więcej opcji', ' — rozbicia zestawów, statusy, alerty, plik dla SpeedMail, prognoza'],
    el('div', { class: 'sm-grps' },
      grp('Co trafia do SpeedMail', 'Które zamówienia i pozycje panel uznaje za pakowane przez SpeedMail',
        secBundles(c),
        el('div', { id: 'smSetLocation' }, field('Słowo oznaczające produkt z lokalizacją', 'Produkt, w którego nazwie albo wariancie występuje to słowo, uznajemy za „produkt z lokalizacją” — takie zamówienie zawsze pakujemy sami. Puste = nie sprawdzaj.',
          inp(c, 'locationWord', { label: 'Słowo oznaczające produkt z lokalizacją', max: 40 }), 'Zamówienie z takim produktem zawsze pakujemy sami. Puste = nie sprawdzaj.')),
        part('smSetStatuses', 'Statusy w Selly', ' — zamówienia z: ' + (v.use.open.map(statusName).join(', ') || '—'), 'statuses',
          el('div', { class: 'sm-fields' },
            stSel('sm', 'Status po przekazaniu do SpeedMail', 'Ustawiany, gdy zapisujesz paczkę zleceń (domyślnie „Złożone SpeedMail”)'),
            stSel('acc', 'Status, gdy SpeedMail przyjął', 'Ustawiany przyciskiem w zakładce „Paczki zleceń” (domyślnie „Przyjęte SpeedMail”; w 2025 było „ZREALIZOWANO SpeedMail”)'),
            stSel('otk', 'Status dla zamówień pakowanych u nas', 'Ustawiany przyciskiem „Zostają u nas” (domyślnie „Złożone OTK”)')),
          el('p', { class: 'muted small', style: 'margin-top:var(--s3)' }, el('span', { class: 'tip', title: 'Zakładka „Zamówienia” pokazuje zamówienia w zaznaczonych statusach (oraz w statusie „po przekazaniu do SpeedMail”). Nic nie zaznaczone = statusy o nazwach Nowe / Złożone / Opłacone.' }, 'Z jakich statusów panel bierze zamówienia do decyzji:')),
          el('div', { class: 'statuses', id: 'smSetOpen' }, v.statuses.map(x => {
            const cb = el('input', { type: 'checkbox' }); cb.checked = c.statuses.open.includes(x.id);
            cb.addEventListener('change', () => { c.statuses.open = cb.checked ? c.statuses.open.concat([x.id]) : c.statuses.open.filter(y => y !== x.id); markDirty(); });
            return el('label', null, cb, ' ', x.name);
          })))),
      grp('Alerty', 'Kiedy zakładka „Stan w SpeedMail” pokazuje alert zielony, żółty i czerwony. Progi ze specyfikacji są założeniem do potwierdzenia.',
        el('div', { class: 'sm-fields', id: 'smSetAlerts' },
          numF('greenDays', 'Zielony: zapas na więcej niż (dni)', 'Dni zapasu = stan ÷ średnia dzienna zleconych z ostatnich 7 dni', 'Dni zapasu = stan ÷ średnia dzienna zleconych z ostatnich 7 dni.'),
          numF('redDays', 'Czerwony: zapas na mniej niż (dni)', 'Między czerwonym a zielonym progiem alert jest żółty', 'Między czerwonym a zielonym progiem alert jest żółty.'),
          numF('typicalFactor', 'Żółty: stan mniejszy niż tyle typowych zamówień', 'Np. 2 = alert żółty, gdy w SpeedMail zostało mniej niż 2 typowe zamówienia', 'Typowe zamówienie każdego produktu ustawiasz w „Jakie produkty?” (wszystkie kolumny).'),
          numF('presalePct', 'Przedsprzedaż: alert, gdy zlecone przekroczą (% towaru w SpeedMail)', 'Zlecenia z przedsprzedażą czekają w SpeedMail do startu wysyłki — alert, gdy zajmą prawie cały towar'),
          numF('pacePct', 'Tempo sprzedaży: sygnał przy różnicy ponad (%)', 'Sygnał „szybciej / wolniej niż prognoza” w zakładce „Tempo sprzedaży”'))),
      grp('Plik dla SpeedMail', 'Jeden wiersz = jedno zamówienie, produkty w kolumnach w stałej kolejności (z listy produktów), ilości w opakowaniach. Nazwa pliku: data i numer paczki.',
        el('div', { class: 'sm-switches', id: 'smSetFile' },
          sw('orderNo', 'Numer zamówienia', 'Kolumna z numerem zamówienia z Selly'), sw('date', 'Data zamówienia', 'Kolumna z datą złożenia zamówienia'),
          sw('batch', 'Numer paczki zleceń', 'Kolumna z numerem paczki (ten sam w każdym wierszu pliku)'), sw('total', 'Wiersz „Razem”', 'Ostatni wiersz z sumą opakowań każdego produktu'),
          addr, hint('Kolumny przed produktami. Produkty idą w kolejności z listy produktów.'))),
      grp('Prognoza sprzedaży', 'Do zakładki „Tempo sprzedaży”: daty sezonu i krzywa prognozy', secPace(c, v.cfg))));
  more.querySelector('summary').append(chgMark(MORE_PARTS, true));
  body.append(more);

  // 5. Narzędzia administratora
  if (admin) {
    box.append(el('div', { class: 'card sm-foldcard' }, fold('smSetTools', ['Narzędzia administratora', ' — przeliczenie sum stanu'],
      hint('Stan SpeedMail jest liczony na bieżąco z sum aktualizowanych przy każdym zapisie. Przeliczenie odbudowuje te sumy z rejestru zleceń i korekt — użyj, gdy liczby budzą wątpliwość.'),
      el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', id: 'smRecount', disabled: jobBusy(), onclick: async () => { const r = await save('sm:recount', {}, 'Przeliczono sumy stanu'); if (r) await reload('init'); } }, 'Przelicz sumy stanu')))));
  }

  // Pasek zapisu — przyklejony u dołu, widoczny tylko przy niezapisanych zmianach
  box.append(el('div', { class: 'sm-setbar', id: 'smSetBar', hidden: !dirty(), role: 'region', 'aria-label': 'Niezapisane zmiany' },
    el('strong', null, 'Masz niezapisane zmiany.'),
    el('button', { type: 'button', class: 'secondary', id: 'smSetUndo', title: 'Odrzuca wszystkie niezapisane zmiany i wraca do zapisanych ustawień', onclick: () => { draft = null; S.rerender(); } }, 'Cofnij zmiany'),
    el('button', { type: 'button', class: 'primary', id: 'smSetSave', disabled: !admin || jobBusy(), title: admin ? 'Zapisuje ustawienia dla wszystkich użytkowników' : 'Ustawienia zapisuje tylko administrator panelu', onclick: saveCfg }, 'Zapisz ustawienia')));
  // znaczniki „niezapisane” po wstawieniu do dokumentu
  setTimeout(markDirty, 0);
  return box;
}

const PEAK_TIP = 'Jak liczymy: dla każdego poprzedniego sezonu (te same daty, rok wcześniej) bierzemy liczbę zamówień z produktami SpeedMail na każdy dzień ' +
  '(statusy liczone jako zakup) i zamieniamy ją na udział w sprzedaży całego sezonu — żeby rok z większą sprzedażą nie zagłuszył pozostałych. Udziały uśredniamy ' +
  'i szukamy ' + SM.HIST.top + ' rozłącznych okresów po ' + SM.HIST.win + ' dni z największym średnim udziałem. Daty pokazujemy w tegorocznym kalendarzu (ten sam dzień i miesiąc). ' +
  'Dane z kopii zamówień w panelu — bez zapytań do Selly.';
const ddmm = d => dmy(d).slice(0, 5);

/** Propozycje szczytów sprzedaży z poprzednich sezonów + „Użyj” (punkty prognozy do szkicu ustawień). */
function peakBox(c, saved) {
  const e = S.hist, H = e && e.v && Array.isArray(e.v.seasons) ? e.v : null;
  const head = el('h4', { style: 'margin:var(--s4) 0 var(--s2)' }, el('span', { class: 'tip', title: PEAK_TIP }, 'Szczyty sprzedaży w poprzednich sezonach'));
  if (!H) {
    if (S.loading.hist) return el('div', { id: 'smSetPeaks' }, head, el('p', { class: 'muted small', role: 'status' }, el('span', { class: 'spinner' }), ' wczytuję sprzedaż z poprzednich sezonów…'));
    return el('div', { id: 'smSetPeaks' }, head, loadError('hist', 'sprzedaż z poprzednich sezonów') || el('p', { class: 'muted small' }, 'Brak danych z poprzednich sezonów.'));
  }
  const all = H.seasons.filter(x => x.total > 0).map(x => x.year);
  if (!all.length) return el('div', { id: 'smSetPeaks' }, head, el('p', { class: 'muted small', id: 'smSetPeaksNone' }, 'W kopii zamówień nie ma sprzedaży produktów SpeedMail w tych samych datach w poprzednich latach — nie ma z czego policzyć szczytów. Jeśli w poprzednich latach produkty miały w Selly inne ID, dopisz je w „Produkty SpeedMail”.'));
  const years = peakYears ? all.filter(y => peakYears.has(y)) : all;
  const pk = SM.peaks(H, years.length ? years : all);
  const same = H.from === c.pace.from && saved.pace.from === c.pace.from && saved.pace.to === c.pace.to;
  const why = same ? null : 'Najpierw zapisz zmienione daty sezonu — propozycje są liczone dla zapisanego zakresu dat';
  const use = (windows, what) => {
    c.pace.points = SM.peakPoints(c, pk, windows);
    const t = document.getElementById('smSetPoints');
    if (t) t.value = pointsText(c.pace.points);
    setInfo('Wstawiono PROPOZYCJĘ punktów prognozy (' + what + ', średnia z sezonów ' + pk.years.join(', ') + '). Sprawdź je w polu „Punkty prognozy” i kliknij „Zapisz ustawienia” — dopiero wtedy zaczną obowiązywać.');
    markDirty();
  };
  const useTip = 'Wstawia do „Punkty prognozy” procent sprzedaży narastająco ze średniej poprzednich sezonów: na dzień przed i na koniec tego szczytu oraz co 14 dni. Zastępuje obecne punkty; nic się nie zmieni bez „Zapisz ustawienia”.';
  const yearPick = fold('smSetPeakYears', ['Z których sezonów liczyć', ' — ' + (years.length && years.length < all.length ? years.join(', ') : 'wszystkie z danymi (' + all.join(', ') + ')')],
    el('p', { class: 'muted small' }, 'Odznacz sezon nietypowy (np. inny termin wydarzenia), żeby nie zniekształcał średniej. Wybór obowiązuje tylko na tym ekranie.'),
    el('div', { class: 'statuses', id: 'smSetPeakYearList' }, all.map(y => {
      const cb = el('input', { type: 'checkbox', value: String(y) });
      cb.checked = years.includes(y);
      cb.addEventListener('change', () => { const set = new Set(years); if (cb.checked) set.add(y); else set.delete(y); peakYears = set.size && set.size < all.length ? set : null; swap('smSetPeaks', peakBox(c, saved)); const f = document.querySelector('#smSetPeakYearList input[value="' + y + '"]'); if (f) f.focus(); });
      const s0 = H.seasons.find(x => x.year === y);
      return el('label', { title: 'Sezon ' + y + ': ' + dmy(s0.from) + '–' + dmy(s0.to) + ', ' + s0.total.toLocaleString('pl-PL') + ' zamówień z produktami SpeedMail' }, cb, ' ', String(y));
    })));
  return el('div', { id: 'smSetPeaks' }, head,
    el('p', { class: 'muted small', style: 'margin-top:0' }, 'Okresy, w których w poprzednich latach sprzedawało się najwięcej (najlepsze ' + SM.HIST.win + '-dniowe okresy, średnio z sezonów ' + pk.years.join(', ') + '). ',
      pk.core ? el('span', { class: 'tip', id: 'smSetPeakCore', title: 'Najkrótszy okres, w którym średnio przypadała połowa sprzedaży sezonu' }, 'Połowa sprzedaży przypadała zwykle na ' + ddmm(pk.core.from) + '–' + ddmm(pk.core.to) + '.') : null),
    el('div', { class: 'table-wrap' }, el('table', { id: 'smSetPeakTable' },
      el('thead', null, el('tr', null, thh('Okres', 'Daty w tegorocznym kalendarzu (ten sam dzień i miesiąc co w poprzednich latach)'),
        thh('Udział w sezonie', 'Średni udział tych dni w liczbie zamówień całego sezonu'), thh('Zamówień w latach', 'Liczba zamówień z produktami SpeedMail w tych samych datach w każdym z sezonów'), thh('Użyj'))),
      el('tbody', null, pk.top.map((w, i) => el('tr', { 'data-from': w.from },
        el('td', { class: 'nw' }, ddmm(w.from) + '–' + ddmm(w.to)), el('td', { class: 'n' }, nf(Math.round(w.share * 10) / 10) + '%'),
        el('td', null, w.perYear.map(x => x.year + ': ' + x.orders.toLocaleString('pl-PL')).join(' · ')),
        el('td', null, el('button', { type: 'button', class: 'secondary small', id: 'smSetPeakUse' + i, disabled: why ? true : null, title: why || useTip, onclick: () => use([w], 'szczyt ' + ddmm(w.from) + '–' + ddmm(w.to)) }, 'Użyj'))))))),
    el('p', { class: 'muted small', id: 'smSetPeakEach', title: 'Najlepszy ' + SM.HIST.win + '-dniowy okres osobno w każdym roku (daty z tamtego roku)' },
      'Najlepszy tydzień w każdym roku: ' + pk.each.slice().sort((a, b) => b.year - a.year).map(x => x.year + ' — ' + ddmm(x.from) + '–' + ddmm(x.to) + ' (' + x.orders.toLocaleString('pl-PL') + ' zam.)').join('; ') + '.'),
    el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', id: 'smSetPeakUseAll', disabled: why ? true : null,
      title: why || 'Wstawia do „Punkty prognozy” krzywą ze średniej poprzednich sezonów: punkty na granicach wszystkich szczytów z tabeli oraz co 14 dni. Zastępuje obecne punkty; nic się nie zmieni bez „Zapisz ustawienia”.',
      onclick: () => use(pk.top, 'wszystkie szczyty') }, 'Użyj krzywej z poprzednich sezonów')),
    yearPick);
}

async function saveCfg() {
  let cfg;
  try { cfg = SM.checkConfig(clone(draft.cfg)); } catch (e) { S.err = 'Nie zapisano: ' + e.message; S.rerender(); return; }
  const mine = draft, sent = JSON.stringify(mine.cfg);
  const r = await save('sm:configSave', { cfg, version: mine.of });
  if (!r) return;
  mine.saved = true;
  flash('', 'Zapisano ustawienia SpeedMail');
  await reload('init', 'hist');
  if (draft !== mine) return;
  // zmienione w trakcie zapisu i odświeżania zostaje jako niezapisane, na nowej wersji ustawień
  if (JSON.stringify(mine.cfg) === sent) draft = null; else { mine.saved = false; mine.of = S.d.v.version; }
  S.rerender();
}

/** Czy są niezapisane zmiany ustawień (ostrzeżenie przy wyjściu z zakładki). */
export const settingsDirty = () => !!S.d && dirty();
