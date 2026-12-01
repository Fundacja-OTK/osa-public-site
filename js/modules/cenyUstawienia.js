// „Ceny” → Ustawienia kalkulatora cen: edycja wspólnej konfiguracji zespołu (koszty, pakiety, rodzaje klientów z polami cen w Selly,
// typy miesięcy, wyprzedaż, kalendarz, import / eksport pliku). Cała logika zmian jest w editState (bez DOM — testy jednostkowe);
// settingsPanel to tylko widok. Walidacja na żywo: PRICE.validateConfig + PRICE_SELLY.checkMapping; serwer sprawdza to samo przy zapisie
// (price:configSave z wersją i opId — dwie osoby nie nadpiszą sobie zmian).
import { PRICE, PRICE_SELLY } from '../lib/priceCore.js?v=3169baf';
import { editState, MAX_FILE, SECTION } from './cenyUstawieniaLogika.js?v=3169baf';
import { el, flash, saveBlob } from '../core/ui.js?v=3169baf';
import { confirmDialog } from '../core/confirm.js?v=3169baf';
import { api } from '../core/client.js?v=3169baf';

export { editState };
const clone = x => JSON.parse(JSON.stringify(x));

// ───────────────────────────── widok ─────────────────────────────

const tip = (text, title) => el('span', { class: 'tip', title }, text);
const th = (text, title) => el('th', { scope: 'col', title: title || text }, text && title && title !== text ? el('span', { class: 'tip', title }, text) : text);
const opId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op' + Math.random().toString(36).slice(2) + Date.now().toString(36));

/** o = { config, mapping, version, isDefault, onSaved({ config, mapping, version }) } → div.cu-root. */
export function settingsPanel(o) {
  let cur = editState(o.config, o.mapping);
  const root = el('div', { class: 'cu-root' });
  let fields = [];   // { path, input, err, warn?: true } — odświeżane przy każdej zmianie
  let currentOp = null;   // { key, id } — to samo opId przy ponowieniu tego samego zapisu

  const body = el('div', { class: 'cu-body' });
  const summary = el('div', { class: 'cu-summary', 'aria-live': 'polite' });
  const saveBtn = el('button', { type: 'button', class: 'primary', id: 'cuSave', write: 'produkty', onclick: () => save() }, 'Zapisz ustawienia');
  const undoBtn = el('button', { type: 'button', class: 'secondary', id: 'cuUndo', onclick: () => { if (cur.dirty()) fresh(); } }, 'Odrzuć zmiany');
  const bar = el('div', { class: 'cu-bar' }, el('span', { class: 'cu-bar-note', id: 'cuDirty' }), undoBtn, saveBtn);
  const fileMsg = el('div', { class: 'cu-filemsg', 'aria-live': 'polite' });
  root.append(
    o.isDefault ? el('div', { class: 'notice info' }, 'To ustawienia domyślne — nikt ich jeszcze nie zapisał.') : null,
    bar, summary, body);

  function fresh() {   // odrzucenie: wracamy do wartości z serwera
    cur = editState(o.config, o.mapping);
    fileMsg.replaceChildren();
    build(); refresh();
  }

  // ---- kontrolki ----
  const register = (path, input, err) => { fields.push({ path, input, err }); };
  const errBox = () => el('div', { class: 'cu-err', role: 'alert' });

  /** Pole liczbowe: format(config) → tekst; parsowanie przy każdym wpisaniu (przecinek i kropka). */
  function numField({ path, kind, get, to, unit, label, tipText, width }) {
    const s = cur;
    const bad = s.bad[path];
    const input = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', class: 'cu-in' + (width ? ' ' + width : ''),
      value: bad ? bad.text : get(), 'aria-label': label, title: tipText || null, 'data-path': path,
      onkeydown: ev => { if (ev.key === 'Enter') ev.preventDefault(); } });
    input.addEventListener('input', () => { s.setField(path, kind, input.value, to); refresh(); });
    input.addEventListener('blur', () => { if (!s.bad[path]) input.value = get(); });
    const err = errBox();
    register(path, input, err);
    return el('span', { class: 'cu-fld' }, el('span', { class: 'cu-inwrap' }, input, unit ? el('span', { class: 'cu-unit' }, unit) : null), err);
  }
  const pct = (path, label, getBp, tipText) => numField({ path, kind: 'percent', label, tipText, unit: '%', get: () => PRICE.formatBpInput(getBp()) });
  const money = (path, label, getGr, tipText) => numField({ path, kind: 'money', label, tipText, unit: 'zł', get: () => PRICE.formatMoneyInput(getGr()) });

  const multMode = () => cur.config.ui.discountInput === 'multiplier';
  function discountField(path, getBp, label) {
    if (multMode()) {
      return numField({ path, kind: 'multiplier', label: label + ' (mnożnik)', unit: '×', width: 'n',
        tipText: 'Mnożnik ceny: 0,95 = rabat 5%. Nie większy niż 1.',
        get: () => PRICE.formatMultiplierInput(10000 - getBp()),
        to: v => (v > 10000 ? 'Mnożnik nie może być większy niż 1.' : 10000 - v) });
    }
    return numField({ path, kind: 'percent', label: label + ' (%)', unit: '%', width: 'n', get: () => PRICE.formatBpInput(getBp()) });
  }

  function textField(path, label, get, set) {
    const input = el('input', { type: 'text', class: 'cu-in cu-name', value: get(), maxlength: '60', autocomplete: 'off', 'aria-label': label, 'data-path': path,
      onkeydown: ev => { if (ev.key === 'Enter') ev.preventDefault(); } });
    input.addEventListener('input', () => { set(input.value); refresh(); });
    const err = errBox();
    register(path, input, err);
    return el('span', { class: 'cu-fld' }, input, err);
  }

  const rowBtn = (text, title, fn, disabled) => el('button', { type: 'button', class: 'ghost cu-rowbtn', title, 'aria-label': title, disabled: disabled || null, onclick: fn }, text);
  const mutate = fn => () => { fn(); build(); refresh(); };

  function listTable(kind, headers, rows) {
    return el('div', { class: 'cu-scroll' }, el('table', { class: 'cu-tbl', 'data-kind': kind },
      el('thead', null, el('tr', null, headers)), el('tbody', null, rows)));
  }

  // ---- sekcje ----
  function sectionCosts() {
    const c = () => cur.config;
    return el('section', { class: 'cu-sec card', id: 'cuSecCosts' },
      el('h3', null, SECTION.costs),
      el('div', { class: 'cu-grid' },
        field('Koszty obsługi %', 'Narzut od kosztu zakupu, liczony za sztukę.', pct('handling.percentBp', 'Koszty obsługi %', () => c().handling.percentBp)),
        field('Koszty obsługi, kwota', 'Kwota doliczana raz za całe zamówienie (całą kupioną liczbę sztuk), nie za sztukę.', money('handling.fixedGr', 'Koszty obsługi, kwota za zamówienie', () => c().handling.fixedGr)),
        field('Minimalny zysk %', 'Najmniejszy zysk od kosztu zakupu, za sztukę. Cena minimalna nie zejdzie poniżej kosztu + tego zysku.', pct('minProfit.percentBp', 'Minimalny zysk %', () => c().minProfit.percentBp)),
        field('Minimalny zysk, zł/szt.', 'Kwota za sztukę, dodawana do zysku w procentach.', money('minProfit.fixedGr', 'Minimalny zysk, zł za sztukę', () => c().minProfit.fixedGr)),
        field('Opłaty od ceny sprzedaży %', 'Prowizje liczone od ceny brutto (platforma, płatności). Są odejmowane przy liczeniu ceny minimalnej.', pct('fees.percentBp', 'Opłaty od ceny sprzedaży %', () => c().fees.percentBp))),
      el('p', { class: 'muted small' }, 'VAT w kalkulacji pochodzi z produktu w Selly. Poniższa stawka jest używana tylko wtedy, gdy produkt nie ma swojej stawki.'),
      el('div', { class: 'cu-grid' },
        field('VAT domyślny, gdy produkt nie ma stawki', 'Stosowany tylko dla produktów, które w Selly nie mają ustawionej stawki VAT.', pct('vatBp', 'VAT domyślny', () => c().vatBp))));
  }
  const field = (text, tipText, control) => el('label', { class: 'cu-lab' }, el('span', { class: 'cu-labtxt' }, tipText ? tip(text, tipText) : text), control);

  function sectionPackages() {
    const s = cur, rows = s.config.packages.map((p, i) => el('tr', null,
      el('td', null, numField({ path: `packages.${i}.qty`, kind: 'int', label: 'Od liczby sztuk, pakiet ' + (i + 1), width: 'n', get: () => String(s.config.packages[i].qty) })),
      el('td', null, discountField(`packages.${i}.discountBp`, () => s.config.packages[i].discountBp, 'Rabat, pakiet ' + (i + 1))),
      el('td', { class: 'cu-act' }, rowBtn('✕', 'Usuń pakiet', mutate(() => s.removePackage(i))))));
    return el('section', { class: 'cu-sec card', id: 'cuSecPackages' },
      el('h3', null, SECTION.packages),
      el('p', { class: 'muted small' }, 'Im więcej sztuk w jednym zamówieniu, tym większy rabat. Rabaty pakietów rosną razem z liczbą sztuk.'),
      listTable('packages', [th('Od liczby sztuk', 'Od ilu sztuk w zamówieniu obowiązuje rabat tego pakietu.'), th(discountHead(), 'Rabat tego pakietu liczony od ceny podstawowej.'), th('', 'Akcje')], rows),
      el('button', { type: 'button', class: 'secondary', id: 'cuAddPackage', onclick: mutate(() => s.addPackage()) }, '+ Dodaj pakiet'));
  }
  const discountHead = () => (multMode() ? 'Mnożnik' : 'Rabat');

  function labelledSection(kind, title, hint, addText, addId, withMapping) {
    const s = cur, items = s.config[kind];
    const move = kind === 'customers' ? (i, d) => s.moveCustomer(i, d) : (i, d) => s.moveMonth(i, d);
    const rows = items.map((it, i) => {
      const cells = [
        el('td', null, textField(`${kind}.${i}.label`, 'Nazwa (PL)', () => s.config[kind][i].label.pl, v => s.set(`${kind}.${i}.label`, v))),
        el('td', null, discountField(`${kind}.${i}.discountBp`, () => s.config[kind][i].discountBp, 'Rabat, ' + it.label.pl)),
      ];
      if (withMapping) cells.push(el('td', null, mappingSelect(it.id, it.label.pl)));
      cells.push(el('td', { class: 'cu-act' },
        rowBtn('↑', 'Przesuń w górę', mutate(() => move(i, -1)), i === 0),
        rowBtn('↓', 'Przesuń w dół', mutate(() => move(i, 1)), i === items.length - 1),
        rowBtn('✕', kind === 'months' ? 'Usuń typ miesiąca (miesiące kalendarza przejdą na pierwszy pozostały typ)' : 'Usuń rodzaj klienta wraz z jego przypisaniem do pola w Selly', mutate(() => (kind === 'customers' ? s.removeCustomer(i) : s.removeMonth(i))))));
      return el('tr', null, cells);
    });
    const heads = [th('Nazwa', 'Nazwa wyświetlana w kalkulatorze.'), th(discountHead(), 'Rabat liczony od ceny podstawowej.')];
    if (withMapping) heads.push(th('Pole ceny w Selly', 'W które pole produktu w Selly zapisać cenę tego rodzaju klienta. „— nie zapisuj —” = cena jest liczona, ale nie trafia do Selly.'));
    heads.push(th('', 'Akcje'));
    return [el('h3', null, title), el('p', { class: 'muted small' }, hint), listTable(kind, heads, rows),
      el('button', { type: 'button', class: 'secondary', id: addId, onclick: mutate(() => (kind === 'customers' ? s.addCustomer() : s.addMonth())) }, addText)];
  }

  function mappingSelect(id, name) {
    const s = cur, sel = el('select', { class: 'cu-sel', 'aria-label': 'Pole ceny w Selly: ' + name, 'data-cust': id },
      el('option', { value: '' }, '— nie zapisuj —'),
      PRICE_SELLY.FIELDS.map(f => el('option', { value: f }, PRICE_SELLY.FIELD_LABEL[f])));
    sel.value = s.mapping.customers[id] || '';
    sel.addEventListener('change', () => { s.set('mapping.customers.' + id, sel.value); refresh(); });
    return sel;
  }

  function sectionCustomers() {
    return el('section', { class: 'cu-sec card', id: 'cuSecCustomers' },
      labelledSection('customers', SECTION.customers, 'Od najmniejszego do największego rabatu. Każdy rodzaj klienta może mieć swoje pole ceny w Selly (cena sklepowa albo cena poziomu) — każde pole najwyżej raz.', '+ Dodaj rodzaj klienta', 'cuAddCustomer', true));
  }

  function sectionMonths() {
    const s = cur;
    const saleHint = multMode() ? '× koszt jednostkowy (1 = sprzedaż po koszcie), netto; VAT doliczany' : '% kosztu (100% = sprzedaż po koszcie), netto; VAT doliczany';
    const sale = multMode()
      ? numField({ path: 'sale.factorBp', kind: 'multiplier', label: 'Minimum wyprzedaży (mnożnik kosztu)', unit: '×', width: 'n', get: () => PRICE.formatMultiplierInput(s.config.sale.factorBp) })
      : numField({ path: 'sale.factorBp', kind: 'percent', label: 'Minimum wyprzedaży (% kosztu)', unit: '%', width: 'n', get: () => PRICE.formatBpInput(s.config.sale.factorBp) });
    return el('section', { class: 'cu-sec card', id: 'cuSecMonths' },
      labelledSection('months', SECTION.months.split(' i ')[0], 'Własne nazwy i rabaty, np. szczyt letni i zimowy. Wyprzedaż jest ustawiana osobno, niżej.', '+ Dodaj typ miesiąca', 'cuAddMonth', false),
      el('h4', null, 'Wyprzedaż'),
      field('Minimum wyprzedaży', saleHint, sale),
      el('p', { class: 'muted small' }, saleHint + '.'));
  }

  function sectionAdvanced() {
    const s = cur, c = s.config;
    const names = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
    const calendar = names.map((n, i) => {
      const sel = el('select', { class: 'cu-sel', 'aria-label': 'Typ miesiąca: ' + n, 'data-path': 'calendar.' + i },
        c.months.map(m => el('option', { value: m.id }, m.label.pl)), el('option', { value: PRICE.SALE }, 'Wyprzedaż'));
      sel.value = c.calendar[i];
      if (sel.value !== c.calendar[i]) sel.value = '';
      sel.addEventListener('change', () => { s.set('calendar.' + i, sel.value); refresh(); });
      const err = errBox();
      register('calendar.' + i, sel, err);
      return el('label', { class: 'cu-cal' }, el('span', null, n), sel, err);
    });
    const segment = (label, opts, value, onChange) => {
      const g = el('div', { class: 'seg', role: 'group', 'aria-label': label }, opts.map(([v, l, t]) => el('button', { type: 'button', title: t, 'data-v': v, 'aria-pressed': String(v === value),
        onclick: () => { if (v !== value) onChange(v); } }, l)));
      return g;
    };
    const fileIn = el('input', { type: 'file', accept: '.json,application/json', class: 'cu-file', 'aria-label': 'Plik ustawień do wczytania', onchange: () => importFile(fileIn) });
    return el('details', { class: 'cu-sec card cu-fold', id: 'cuSecAdvanced', open: s.sections().includes(SECTION.advanced) || null },
      el('summary', { title: 'Kalendarz miesięcy, sposób liczenia rabatów, ceny poziomów w Selly, import i eksport pliku.' }, SECTION.advanced),
      el('h4', null, 'Kalendarz'),
      el('p', { class: 'muted small' }, 'Który typ miesiąca obowiązuje w danym miesiącu kalendarzowym — służy do wybrania bieżącego miesiąca.'),
      el('div', { class: 'cu-calgrid' }, calendar),
      el('h4', null, 'Rabaty'),
      el('div', { class: 'cu-row' },
        el('span', { class: 'cu-rl' }, tip('Rodzaj rabatów', 'Rabaty pakietów i klientów jako procenty albo jako stałe kwoty w zł (netto za sztukę).')),
        segment('Rodzaj rabatów', [['percent', '% procentowe', 'Rabat to procent od ceny.'], ['amount', 'kwotowe (zł)', 'Rabat to stała kwota w zł netto za sztukę, wspólna dla wszystkich typów miesięcy, także wyprzedaży.']], c.discountMode,
          v => { s.set('discountMode', v); build(); refresh(); })),
      c.discountMode === 'amount' ? el('p', { class: 'muted small' }, 'Cena = cena miesiąca − kwota rabatu. Kwoty powstają z rabatów procentowych liczonych od ceny detalicznej szczytu — dokładne wartości ustawisz w kalkulatorze.') : null,
      el('div', { class: 'cu-row' },
        el('span', { class: 'cu-rl' }, tip('Sposób wpisywania rabatów', 'Zmienia tylko format pól rabatów i minimum wyprzedaży — ceny wychodzą te same.')),
        segment('Sposób wpisywania rabatów', [['percent', '% rabatu', '5 oznacza rabat 5%.'], ['multiplier', '× mnożnik', '0,95 oznacza rabat 5%.']], c.ui.discountInput,
          v => { s.set('ui.discountInput', v); build(); refresh(); })),
      el('h4', null, 'Selly'),
      el('div', { class: 'cu-row' },
        el('span', { class: 'cu-rl' }, tip('Ceny poziomów w Selly są', 'Czy ceny poziomów 1–3 w Selly są brutto, czy netto. Zmień tylko, jeśli sprawdzono to w Selly — błędne ustawienie zaniży lub zawyży zapisywane ceny o VAT.')),
        segment('Ceny poziomów w Selly są', [['gross', 'brutto', null], ['net', 'netto', null]], s.mapping.levelBasis,
          v => { s.set('mapping.levelBasis', v); build(); refresh(); })),
      el('h4', null, 'Plik i ustawienia domyślne'),
      el('div', { class: 'cu-row cu-files' },
        el('button', { type: 'button', class: 'secondary', id: 'cuExport', title: 'Pobiera obecne ustawienia (także niezapisane) do pliku JSON — kopia zapasowa albo przeniesienie.', onclick: exportFile }, 'Eksportuj do pliku'),
        el('label', { class: 'cu-importlab', title: 'Wczytuje ustawienia z pliku JSON (do 200 KB) do kopii roboczej. Niczego nie zapisuje, dopóki nie klikniesz „Zapisz ustawienia”.' }, 'Importuj z pliku: ', fileIn),
        el('button', { type: 'button', class: 'secondary', id: 'cuReset', title: 'Wstawia ustawienia fabryczne do kopii roboczej. Niczego nie zapisuje, dopóki nie klikniesz „Zapisz ustawienia”.', onclick: () => { cur.reset(); fileMsg.replaceChildren(); build(); refresh(); } }, 'Przywróć ustawienia domyślne')),
      fileMsg);
  }

  function exportFile() {
    const s = cur;
    saveBlob(new Blob([PRICE.serializeConfig(s.config)], { type: 'application/json' }), 'kalkulator-cen-ustawienia.json', 'Pobrano plik ustawień');
  }
  function importFile(input) {
    const f = input.files && input.files[0];
    input.value = '';
    if (!f) return;
    const show = (cls, text) => fileMsg.replaceChildren(el('div', { class: 'notice ' + cls }, text));
    if (f.size > MAX_FILE) { show('error', 'Plik jest za duży (najwyżej 60 KB) — nic nie zostało zmienione.'); return; }
    f.text().then(text => {
      const r = cur.loadFile(text);
      if (!r.ok) { show('error', r.error); return; }
      build(); refresh();
      show('ok', r.migratedFrom ? 'Wczytano plik i przekonwertowano go ze starszej wersji (' + r.migratedFrom + '). Sprawdź przypisania pól Selly i zapisz.' : 'Wczytano plik do kopii roboczej. Sprawdź ustawienia i zapisz.');
    }, () => show('error', 'Nie udało się odczytać pliku — nic nie zostało zmienione.'));
  }

  // ---- budowa i odświeżanie ----
  function build() {
    fields = [];
    const keepOpen = body.querySelector('#cuSecAdvanced');
    const wasOpen = keepOpen ? keepOpen.open : null;
    body.replaceChildren(sectionCosts(), sectionPackages(), sectionCustomers(), sectionMonths(), sectionAdvanced());
    if (wasOpen) body.querySelector('#cuSecAdvanced').open = true;
  }
  function refresh() {
    const s = cur, iss = s.issues(), dirty = s.dirty();
    for (const f of fields) {
      const e = iss.byPath[f.path], w = iss.warnByPath[f.path];
      f.input.setAttribute('aria-invalid', e ? 'true' : 'false');
      f.input.classList.toggle('cu-bad', !!e);
      f.err.textContent = e || '';
      f.err.className = 'cu-err' + (!e && w ? ' warn' : '');
      if (!e && w) f.err.textContent = w;
    }
    summary.replaceChildren(
      iss.errors.length ? el('div', { class: 'notice error', id: 'cuErrors' }, el('strong', null, 'Popraw przed zapisem:'), el('ul', null, iss.errors.map(t => el('li', null, t)))) : null,
      iss.warnings.length ? el('div', { class: 'notice warn', id: 'cuWarns' }, el('strong', null, 'Uwaga:'), el('ul', null, iss.warnings.map(t => el('li', null, t)))) : null);
    bar.querySelector('#cuDirty').textContent = dirty ? 'Masz niezapisane zmiany: ' + s.sections().join(', ') + '.' : 'Brak zmian.';
    undoBtn.disabled = !dirty;
    saveBtn.disabled = !dirty || iss.errors.length > 0;
    saveBtn.title = !dirty ? 'Nie ma zmian do zapisania.' : iss.errors.length ? 'Najpierw popraw błędy wymienione powyżej.' : 'Zapisuje ustawienia wspólne dla całego zespołu.';
  }

  // ---- zapis ----
  async function save() {
    const s = cur;
    if (!s.dirty() || s.blocked()) return;
    const config = clone(s.config), mapping = PRICE_SELLY.checkMapping(s.mapping, config).mapping;
    const key = JSON.stringify([config, mapping, o.version]);
    if (!currentOp || currentOp.key !== key) currentOp = { key, id: opId() };
    const op = currentOp;
    await confirmDialog({
      id: 'cuConfirm', title: 'Zapisać ustawienia kalkulatora?', confirmLabel: 'Zapisz', write: 'produkty',
      body: 'Ustawienia są wspólne dla całego zespołu. Zmiana wpływa na ceny wyliczane dla wszystkich produktów; zapisane kalkulacje trzeba będzie przeliczyć.',
      items: s.sections(),
      onConfirm: async () => {
        const res = await api('price:configSave', { config, mapping, version: o.version, opId: op.id });
        currentOp = null;
        flash('', 'Zapisano ustawienia kalkulatora');
        const warns = (res && Array.isArray(res.warnings)) ? res.warnings.map(w => String(w)).slice(0, 10) : [];
        o.config = config; o.mapping = mapping; o.version = res && res.version != null ? res.version : o.version; o.isDefault = false;
        const ns = editState(config, mapping);
        cur = ns; build(); refresh();
        if (warns.length) summary.append(el('div', { class: 'notice warn', id: 'cuSaveWarns' }, el('strong', null, 'Ostrzeżenia po zapisie:'), el('ul', null, warns.map(t => el('li', null, t)))));
        if (typeof o.onSaved === 'function') o.onSaved({ config, mapping, version: o.version });
      },
    });
  }

  build(); refresh();
  return root;
}
