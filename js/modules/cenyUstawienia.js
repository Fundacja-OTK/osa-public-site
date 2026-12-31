// „Ceny” → Ustawienia kalkulatora cen: edycja wybranej konfiguracji (profilu; zespół może mieć kilka nazwanych, np. „Domyślna”, „Śpiewniki”) — koszty, pakiety, rodzaje klientów z polami cen w Selly,
// typy miesięcy, wyprzedaż, kalendarz, import / eksport pliku). Cała logika zmian jest w editState (bez DOM — testy jednostkowe);
// settingsPanel to tylko widok. Walidacja na żywo: PRICE.validateConfig + PRICE_SELLY.checkMapping; serwer sprawdza to samo przy zapisie
// (price:configSave z wersją i opId — dwie osoby nie nadpiszą sobie zmian).
import { PRICE, PRICE_SELLY } from '../lib/priceCore.js?v=8393ab54';
import { scrubField } from './cenyScrub.js?v=8393ab54';
import { editState, MAX_FILE, SECTION, profileNameError, exportFileName, PROFILE_NAME_MAX } from './cenyUstawieniaLogika.js?v=8393ab54';
import { el, flash, saveBlob, syncedLabel } from '../core/ui.js?v=8393ab54';
import { showWhenDirty } from '../core/dirty.js?v=8393ab54';
import { confirmDialog } from '../core/confirm.js?v=8393ab54';
import { api, ctx } from '../core/client.js?v=8393ab54';
import { writeCheckSection } from './cenySprawdzenie.js?v=8393ab54';
import { compatBox } from './cenyZgodnosc.js?v=8393ab54';

export { editState };
const clone = x => JSON.parse(JSON.stringify(x));

// ───────────────────────────── widok ─────────────────────────────

const tip = (text, title) => el('span', { class: 'tip', title }, text);
const th = (text, title) => el('th', { scope: 'col', title: title || text }, text && title && title !== text ? el('span', { class: 'tip', title }, text) : text);
const opId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op' + Math.random().toString(36).slice(2) + Date.now().toString(36));

const plProducts = n => (n === 1 ? 'produkt' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'produkty' : 'produktów');
const BUILTIN_NAME = 'Domyślny';
const BUILTIN_TIP = 'Wbudowane ustawienia fabryczne kalkulatora — nie można ich zmienić ani usunąć. Gdy coś zmienisz i klikniesz „Zapisz”, zapytamy o nazwę i utworzymy z tego nową konfigurację; „Domyślny” zostanie bez zmian.';
const ADMIN_ONLY = 'Konfiguracjami może zarządzać tylko administrator panelu — Ty możesz je tylko oglądać.';

/** o = { config, mapping, version, isDefault, profileId, profiles: [{ id, name, isDefault, version, updatedMs, products }] | null, onSaved({ config, mapping, version }),
 *  onProfiles(idDoEdycji) — rodzic przeładuje widok na wskazanej konfiguracji } → div.cu-root. Bez profiles (stary backend) — jak dotąd, bez sekcji konfiguracji. */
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
  const profBox = el('div', { class: 'cu-profiles', id: 'cuProfiles' });
  const builtinNote = el('div', { class: 'notice info', id: 'cuBuiltinNote' });
  // kto przełącza okresy cen: Selly czy automat panelu (cenyZgodnosc.js) — status liczony na żywo z formularza + stan z serwera
  const compat = compatBox({ getConfig: () => cur.config, getMapping: () => cur.mapping, profileId: o.profileId, isAdmin: !!(ctx.boot && ctx.boot.isAdmin),
    onApply: config => { cur.applyCompat(config); build(); refresh(); },
    // kreator „Przełącz okresy na Selly” (krok 2): wstawia konfigurację zgodną i od razu ją zapisuje (okno kreatora było potwierdzeniem);
    // „Domyślny” (tylko do odczytu) → zwykłe „Zapisz jako nową konfigurację…”. → true, gdy zapisano
    isDirty: () => cur.dirty(),
    applyAndSave: async config => {
      cur.applyCompat(config); build(); refresh();
      if (cur.blocked()) throw new Error('Po zmianie formularz ma błędy — popraw je i zapisz ręcznie.');
      if (isBuiltin()) { await save(); return false; }
      const conf = clone(cur.config);
      await persist(conf, PRICE_SELLY.checkMapping(cur.mapping, conf).mapping, opId());
      return true;
    } });
  root.append(
    profBox,
    builtinNote, bar, summary, compat.node, body,
    writeCheckSection({ gate: o.gate || {} }));   // tylko administrator: „Sprawdzenie zapisu w Selly” (cenySprawdzenie.js)

  function fresh() {   // odrzucenie: wracamy do wartości z serwera
    cur = editState(o.config, o.mapping);
    fileMsg.replaceChildren();
    build(); refresh();
  }

  // ---- konfiguracje (profile) ----
  const profList = () => (Array.isArray(o.profiles) ? o.profiles : null);
  const curProfile = () => { const l = profList(); return l ? l.find(p => String(p.id) === String(o.profileId)) || null : null; };
  const isBuiltin = () => { const p = curProfile(); return !!(p && p.builtin); };
  const isAdmin = () => !!(ctx.boot && ctx.boot.isAdmin);
  const prodText = n => n + ' ' + plProducts(n);
  const failText = (e, what) => new Error((e && e.message ? e.message : what) + ' — spróbuj ponownie albo odśwież stronę.');

  /** Przełączenie edytowanej konfiguracji; niezapisane zmiany → najpierw pytanie o ich odrzucenie. */
  async function switchTo(id) {
    if (String(id) === String(o.profileId)) return;
    if (cur.dirty() && !(await confirmDialog({ id: 'cuSwitchDlg', title: 'Odrzucić niezapisane zmiany?', confirmLabel: 'Odrzuć i przełącz', danger: true,
      body: 'W tej konfiguracji masz niezapisane zmiany. Jeśli przełączysz się na inną, zostaną utracone.' }))) return;
    if (typeof o.onProfiles === 'function') o.onProfiles(String(id));
  }
  const done = (text, id) => { flash('', text); if (typeof o.onProfiles === 'function') o.onProfiles(String(id)); };

  /** Okno z polem nazwy (+ dodatkowe kontrolki); run(name) wykonuje akcję na serwerze, błędy pokazuje okno. */
  function nameDialog({ id, title, confirmLabel, initial, selfId, extra, hint, run }) {
    const input = el('input', { type: 'text', id: 'cuProfName', class: 'cu-in cu-name', maxlength: String(PROFILE_NAME_MAX), autocomplete: 'off', value: initial || '', 'aria-label': 'Nazwa konfiguracji' });
    const body = el('div', null, hint ? el('p', { class: 'muted small' }, hint) : null,
      el('label', { class: 'cu-lab' }, el('span', { class: 'cu-labtxt' }, 'Nazwa konfiguracji'), input), extra || null);
    return confirmDialog({ id, title, confirmLabel, write: 'produkty', body,
      onConfirm: async ({ fail }) => {
        const name = input.value.trim(), bad = profileNameError(name, profList(), selfId);
        if (bad) { fail(bad); return; }
        try { await run(name); } catch (e) { throw failText(e, 'Nie udało się zapisać zmiany'); }
      } });
  }
  const actionBtn = (text, title, fn, extra = {}) => el('button', { type: 'button', class: (extra.danger ? 'secondary danger' : 'ghost') + ' small', title,
    disabled: extra.disabled || null, 'data-act': extra.act || null, onclick: fn }, text);

  function createProfile(fromId) {
    const list = profList(), sel = el('select', { id: 'cuProfCopy', class: 'cu-sel', 'aria-label': 'Skopiuj ustawienia z' },
      list.map(p => el('option', { value: String(p.id) }, p.name)));
    sel.value = String(fromId != null ? fromId : o.profileId);
    const extra = el('label', { class: 'cu-lab' }, el('span', { class: 'cu-labtxt' }, tip('Skopiuj ustawienia z', 'Nowa konfiguracja zacznie od ustawień wybranej konfiguracji (ostatnio zapisanych, bez niezapisanych zmian). Potem możesz je dowolnie zmieniać.')), sel);
    nameDialog({ id: 'cuProfNewDlg', title: 'Nowa konfiguracja', confirmLabel: 'Utwórz', extra,
      hint: 'Osobna konfiguracja ustawień kalkulatora, np. dla gadżetów sezonowych albo śpiewników. Produkty wybierają, której używają.',
      run: async name => { const res = await api('price:profileCreate', { name, copyFrom: sel.value, opId: opId() }); done('Utworzono konfigurację „' + name + '”', res && res.id != null ? res.id : o.profileId); } });
  }
  function renameProfile(p) {
    nameDialog({ id: 'cuProfRenameDlg', title: 'Zmień nazwę konfiguracji', confirmLabel: 'Zmień nazwę', initial: p.name, selfId: p.id,
      run: async name => { await api('price:profileRename', { id: String(p.id), name, opId: opId() }); done('Zmieniono nazwę na „' + name + '”', o.profileId); } });
  }
  async function makeDefault(p) {
    await confirmDialog({ id: 'cuProfDefaultDlg', title: 'Ustawić jako domyślną?', confirmLabel: 'Ustaw jako domyślną', write: 'produkty',
      body: 'Konfiguracja „' + p.name + '” będzie używana dla nowych kalkulacji produktów. Istniejące kalkulacje zostają przy swoich konfiguracjach.',
      onConfirm: async () => {
        try { await api('price:profileDefault', { id: String(p.id), opId: opId() }); } catch (e) { throw failText(e, 'Nie udało się ustawić konfiguracji jako domyślnej'); }
        done('Konfiguracja „' + p.name + '” jest teraz domyślna', o.profileId);
      } });
  }
  function deleteProfile(p) {
    const others = profList().filter(x => String(x.id) !== String(p.id)), n = Number(p.products) || 0;
    const def = others.find(x => x.builtin) || others.find(x => x.isDefault) || others[0];
    const sel = n ? el('select', { id: 'cuProfMoveTo', class: 'cu-sel', 'aria-label': 'Przepnij produkty do konfiguracji' }, others.map(x => el('option', { value: String(x.id) }, x.name))) : null;
    if (sel && def) sel.value = String(def.id);
    const body = el('div', null,
      el('p', { class: 'cf-msg' }, 'Usunięcie konfiguracji „' + p.name + '” jest nieodwracalne.'),
      n ? el('p', { class: 'cf-msg' }, 'Używa jej ' + prodText(n) + '. Zostaną przepięte na wybraną niżej konfigurację (domyślnie „Domyślny”) i oznaczone „do przeliczenia” — trzeba będzie je przeliczyć w kalkulatorze.') : null,
      sel ? el('label', { class: 'cu-lab' }, el('span', { class: 'cu-labtxt' }, 'Przepnij produkty do'), sel) : null);
    confirmDialog({ id: 'cuProfDelDlg', title: 'Usunąć konfigurację?', confirmLabel: 'Usuń konfigurację', danger: true, write: 'produkty', body,
      onConfirm: async () => {
        const params = { id: String(p.id), confirm: true, opId: opId() };
        if (sel) params.moveTo = sel.value;
        try { await api('price:profileDelete', params); } catch (e) { throw failText(e, 'Nie udało się usunąć konfiguracji'); }
        done('Usunięto konfigurację „' + p.name + '”', String(p.id) === String(o.profileId) ? (sel ? sel.value : (def ? def.id : o.profileId)) : o.profileId);
      } });
  }

  function renderProfiles() {
    const list = profList();
    if (!list) { profBox.replaceChildren(); return; }
    const me = curProfile(), admin = isAdmin();
    builtinNote.style.display = (me && me.builtin) || (o.isDefault && !me) ? '' : 'none';
    builtinNote.replaceChildren(me && me.builtin ? el('span', { class: 'tip', title: BUILTIN_TIP }, 'Domyślny (tylko do odczytu): ') : null,
      me && me.builtin ? 'to ustawienia fabryczne. Możesz je zmieniać w formularzu, ale „Zapisz” utworzy z nich nową konfigurację (zapytamy o nazwę) — Domyślny się nie zmieni.' : 'To ustawienia domyślne — nikt ich jeszcze nie zapisał.');
    const n = me ? Number(me.products) || 0 : 0;
    const rows = list.map(p => {
      const mine = String(p.id) === String(o.profileId), pn = Number(p.products) || 0;
      const off = !admin;
      return el('tr', { 'data-profile': String(p.id), class: mine ? 'cu-prof-cur' : null },
        el('td', null, p.builtin ? el('strong', { class: 'tip', title: BUILTIN_TIP }, p.name + ' (tylko do odczytu)') : el('strong', null, p.name), mine ? el('span', { class: 'muted small tip', title: 'Tę konfigurację edytujesz w formularzu poniżej.' }, ' · edytowana') : null),
        el('td', null, p.isDefault ? el('span', { class: 'tip', title: 'Domyślna konfiguracja jest przypisywana nowym kalkulacjom produktów. Nie da się jej usunąć.' }, 'domyślna') : '—'),
        el('td', null, String(pn)),
        el('td', null, syncedLabel(p.updatedMs)),
        el('td', { class: 'cu-act' },
          actionBtn('Edytuj', mine ? 'Tę konfigurację już edytujesz.' : 'Przełącza formularz poniżej na tę konfigurację (oraz podgląd cen w kalkulatorze).', () => switchTo(p.id), { disabled: mine, act: 'edit' }),
          actionBtn('Zmień nazwę', off ? ADMIN_ONLY : p.builtin ? 'Wbudowanego profilu „Domyślny” nie można przemianować — skopiuj go, a kopię nazwij dowolnie.' : 'Zmienia nazwę konfiguracji; produkty zostają przy niej.', () => renameProfile(p), { disabled: off || !!p.builtin, act: 'rename' }),
          actionBtn('Ustaw jako domyślną', off ? ADMIN_ONLY : p.isDefault ? 'To już jest konfiguracja domyślna.' : 'Nowe kalkulacje produktów będą używać tej konfiguracji.', () => makeDefault(p), { disabled: off || !!p.isDefault, act: 'default' }),
          actionBtn('Kopiuj', off ? ADMIN_ONLY : 'Tworzy nową konfigurację z ustawieniami tej.', () => createProfile(p.id), { disabled: off, act: 'copy' }),
          actionBtn('Usuń', off ? ADMIN_ONLY : p.builtin ? 'Profilu „Domyślny” nie można usunąć — jest wbudowany.' : p.isDefault ? 'Konfiguracji domyślnej nie można usunąć — najpierw ustaw jako domyślną inną.' : list.length < 2 ? 'Nie można usunąć jedynej konfiguracji.' : 'Usuwa konfigurację' + (pn ? '; jej produkty zostaną przepięte na inną konfigurację (wybierzesz w oknie).' : '.'),
            () => deleteProfile(p), { danger: true, disabled: off || !!p.builtin || !!p.isDefault || list.length < 2, act: 'delete' })));
    });
    profBox.replaceChildren(
      el('p', { class: 'cu-profline', id: 'cuProfLine' }, 'Edytujesz konfigurację: ', el('strong', { id: 'cuProfCurName' }, me ? me.name : '—'),
        me && me.builtin ? el('span', { class: 'tip', id: 'cuBuiltinTag', title: BUILTIN_TIP }, ' (tylko do odczytu)') : null,
        me && me.isDefault ? el('span', { class: 'muted tip', title: 'Domyślna konfiguracja jest przypisywana nowym kalkulacjom produktów.' }, ' · domyślna dla nowych kalkulacji') : null,
        me ? el('span', { class: 'muted tip', title: 'Liczba produktów z zapisaną kalkulacją policzoną wg tej konfiguracji. Zapis ustawień zmienia ich ceny (po przeliczeniu).' }, ' · używa jej ' + prodText(n)) : null),
      el('details', { class: 'cu-fold', id: 'cuProfManage' },
        el('summary', { title: 'Tworzenie, zmiana nazwy, kopiowanie i usuwanie konfiguracji ustawień kalkulatora. Dla zaawansowanych.' }, 'Zarządzaj konfiguracjami'),
        admin ? null : el('p', { class: 'muted small tip', title: ADMIN_ONLY }, 'Tylko podgląd — konfiguracjami zarządza administrator panelu.'),
        el('div', { class: 'cu-scroll' }, el('table', { class: 'cu-tbl', 'data-kind': 'profiles' },
          el('thead', null, el('tr', null,
            th('Nazwa', 'Nazwa konfiguracji ustawień kalkulatora.'), th('Domyślna', 'Domyślna jest przypisywana nowym kalkulacjom produktów.'),
            th('Produkty', 'Ile produktów ma zapisaną kalkulację policzoną wg tej konfiguracji.'), th('Zmieniona', 'Kiedy ostatnio zapisano ustawienia tej konfiguracji.'), th('', 'Akcje'))),
          el('tbody', null, rows))),
        el('button', { type: 'button', class: 'secondary', id: 'cuProfNew', write: 'produkty', title: admin ? 'Tworzy nową konfigurację, domyślnie jako kopię bieżącej.' : ADMIN_ONLY, disabled: admin ? null : true, onclick: () => createProfile() }, '+ Nowa konfiguracja')));
  }

  // ---- kontrolki ----
  const register = (path, input, err) => { fields.push({ path, input, err }); };
  const errBox = () => el('div', { class: 'cu-err', role: 'alert' });

  /** Pole liczbowe: format(config) → tekst; parsowanie przy każdym wpisaniu (przecinek i kropka). */
  const SCRUB = {   // jak w oryginale (DecimalField w SettingsTab): od 0; dni wyprzedaży 1–31, progi pakietów od 2 sztuk
    percent: { parse: PRICE.parsePercentBp, format: v => PRICE.formatBpInput(v) },
    money: { parse: PRICE.parseMoney, format: v => PRICE.formatMoneyInput(v) },
    int: { parse: PRICE.parseInteger, format: v => v.toString() },
    multiplier: { parse: PRICE.parseMultiplierBp, format: v => PRICE.formatMultiplierInput(v) },
  };
  function numField({ path, kind, get, to, unit, label, tipText, width, min, max }) {
    const s = cur;
    const bad = s.bad[path];
    const input = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', class: 'cu-in' + (width ? ' ' + width : ''),
      value: bad ? bad.text : get(), 'aria-label': label, title: tipText || null, 'data-path': path,
      onkeydown: ev => { if (ev.key === 'Enter') ev.preventDefault(); } });
    input.addEventListener('input', () => { s.setField(path, kind, input.value, to); refresh(); });
    const sc = SCRUB[kind];
    scrubField(input, { parse: t => { const r = sc.parse(t); return r.ok ? r.value : null; }, format: sc.format, min: min === undefined ? 0n : min, max });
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
      el('td', null, numField({ path: `packages.${i}.qty`, kind: 'int', label: 'Od liczby sztuk, pakiet ' + (i + 1), width: 'n', min: 2n, get: () => String(s.config.packages[i].qty) })),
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
      if (withMapping) cells.push(el('td', null, mappingSelect(it.id, it.label.pl)), el('td', null, defaultOnBox(it.id, it.label.pl, i === 0)));
      cells.push(el('td', { class: 'cu-act' },
        rowBtn('↑', 'Przesuń w górę', mutate(() => move(i, -1)), i === 0),
        rowBtn('↓', 'Przesuń w dół', mutate(() => move(i, 1)), i === items.length - 1),
        rowBtn('✕', kind === 'months' ? 'Usuń rodzaj miesiąca (miesiące kalendarza przejdą na pierwszy pozostały rodzaj)' : 'Usuń rodzaj klienta wraz z jego przypisaniem do pola w Selly', mutate(() => (kind === 'customers' ? s.removeCustomer(i) : s.removeMonth(i))))));
      return el('tr', null, cells);
    });
    const heads = [th('Nazwa', 'Nazwa wyświetlana w kalkulatorze.'), th(discountHead(), 'Rabat liczony od ceny podstawowej.')];
    if (withMapping) heads.push(th('Pole ceny w Selly', 'W które pole produktu w Selly zapisać cenę tego rodzaju klienta. „— nie zapisuj —” = cena jest liczona, ale nie trafia do Selly.'));
    if (withMapping) heads.push(th('Domyślnie włączony', 'Czy ten rodzaj klienta jest domyślnie widoczny w kalkulacji produktu i zapisywany. Wyłączenie nie zmienia cen pozostałych (rodzaj zostaje w obliczeniach). W kalkulatorze każdy produkt może to zmienić przełącznikiem „Rodzaje klientów” przy cenniku.'));
    heads.push(th('', 'Akcje'));
    return [el('h3', null, title), el('p', { class: 'muted small' }, hint), listTable(kind, heads, rows),
      el('button', { type: 'button', class: 'secondary', id: addId, onclick: mutate(() => (kind === 'customers' ? s.addCustomer() : s.addMonth())) }, addText)];
  }

  /** „Domyślnie włączony”: pole wyboru rodzaju klienta (mapping.off = wyłączone domyślnie; produkt zmienia to przełącznikiem przy cenniku). */
  function defaultOnBox(id, name, first) {
    const s = cur, box = el('input', { type: 'checkbox', id: 'cuOn_' + id, 'aria-label': 'Domyślnie włączony: ' + name, checked: !(s.mapping.off || []).includes(id) ? true : null,
      title: first ? 'Pierwszy rodzaj (detaliczny) jest podstawą rabatów pozostałych — wyłączony nadal jest liczony, ale kalkulator nie zapisuje ceny sklepowej w Selly.' : 'Odznacz, żeby nowe kalkulacje domyślnie nie pokazywały i nie zapisywały tego rodzaju klienta. Ceny pozostałych się nie zmienią.' });
    box.addEventListener('change', () => { s.set('mapping.off.' + id, !box.checked); refresh(); });
    return box;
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
      labelledSection('months', SECTION.months.split(' i ')[0], 'Własne nazwy i rabaty, np. szczyt letni i zimowy. Wyprzedaż jest ustawiana osobno, niżej.', '+ Dodaj rodzaj miesiąca', 'cuAddMonth', false),
      el('h4', null, 'Wyprzedaż'),
      field('Minimum wyprzedaży', saleHint, sale),
      el('p', { class: 'muted small' }, saleHint + '.'),
      el('div', { id: 'cuSaleRows' }, saleRows()),
      el('p', { class: 'muted small', id: 'cuSaleFrom' }, PRICE_SELLY.saleStartText(s.config.calendar, s.mapping.saleDays) || 'W kalendarzu (Zaawansowane) nie ma miesiąca, w którym zaczyna się wyprzedaż.'));
  }
  const MONTH_NOM = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
  const MONTH_GEN = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
  /** Jeden wiersz na każde przejście na wyprzedaż w kalendarzu: dzień startu w miesiącu, w którym wyprzedaż się zaczyna. */
  function saleRows() {
    const s = cur, cal = s.config.calendar;
    return PRICE_SELLY.saleStarts(cal, {}).map(x => {
      const prev = cal[(x.m + 11) % 12], pm = s.config.months.find(m => m.id === prev), pname = pm ? pm.label.pl : String(prev);
      const path = 'mapping.saleDays.' + x.m;
      return field('Wyprzedaż po okresie „' + pname + '” (' + MONTH_NOM[(x.m + 11) % 12] + ') od dnia',
        'Dzień miesiąca, od którego zaczyna się wyprzedaż po okresie „' + pname + '” — w miesiącu: ' + MONTH_NOM[x.m] + '. Do dnia poprzedniego obowiązują jeszcze ceny tego okresu'
        + (x.m === 0 ? ' — np. 7: szczyt do 6 stycznia (Orszak Trzech Króli), wyprzedaż od 7 stycznia' : '') + '. 1 = od pierwszego dnia miesiąca. '
        + 'Według tej daty panel planuje zmiany cen w Selly i sprawdza, który okres obowiązuje.',
        el('span', { class: 'cu-salerow' },
          numField({ path, kind: 'int', label: 'Dzień startu wyprzedaży w miesiącu: ' + MONTH_NOM[x.m], width: 'n', min: 1n, max: 31n, get: () => String(s.saleDay(x.m)),
            to: v => (v < 1 || v > 31 ? 'Podaj dzień miesiąca od 1 do 31.' : v) }),
          el('span', { class: 'muted' }, ' ' + MONTH_GEN[x.m])));
    });
  }
  function rebuildSaleRows() {
    const box = body.querySelector('#cuSaleRows');
    if (!box) return;
    fields = fields.filter(f => !f.path.startsWith('mapping.saleDays.'));
    box.replaceChildren(...saleRows());
  }

  function sectionAdvanced() {
    const s = cur, c = s.config;
    const names = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
    const calendar = names.map((n, i) => {
      const sel = el('select', { class: 'cu-sel', 'aria-label': 'Rodzaj miesiąca: ' + n, 'data-path': 'calendar.' + i },
        c.months.map(m => el('option', { value: m.id }, m.label.pl)), el('option', { value: PRICE.SALE }, c.months.some(PRICE_SELLY.isRegularSale) ? 'Wyprzedaż od kosztu' : 'Wyprzedaż'));   // obok zwykłego „Wyprzedaż” — rozróżnialne
      sel.value = c.calendar[i];
      if (sel.value !== c.calendar[i]) sel.value = '';
      sel.addEventListener('change', () => { s.set('calendar.' + i, sel.value); rebuildSaleRows(); refresh(); });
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
      el('p', { class: 'muted small' }, 'Który rodzaj miesiąca obowiązuje w danym miesiącu kalendarzowym — służy do wybrania bieżącego miesiąca.'),
      el('div', { class: 'cu-calgrid' }, calendar),
      el('h4', null, 'Rabaty'),
      el('div', { class: 'cu-row' },
        el('span', { class: 'cu-rl' }, tip('Rabaty pakietów i klientów', 'Rabaty pakietów i klientów jako procenty albo jako stałe kwoty w zł (netto za sztukę).')),
        segment('Rabaty pakietów i klientów', [['percent', '% procentowe', 'Rabat to procent od ceny.'], ['amount', 'kwotowe (zł)', 'Rabat to stała kwota w zł netto za sztukę, wspólna dla wszystkich typów miesięcy, także wyprzedaży.']], c.discountMode,
          v => { s.set('discountMode', v); build(); refresh(); })),
      c.discountMode === 'amount' ? el('p', { class: 'muted small' }, 'Cena = cena miesiąca − kwota rabatu. Kwoty powstają z rabatów procentowych liczonych od ceny detalicznej szczytu — dokładne wartości ustawisz w kalkulatorze.') : null,
      el('div', { class: 'cu-row' },
        el('span', { class: 'cu-rl' }, tip('Podawaj rabaty jako', 'Zmienia tylko format pól rabatów i minimum wyprzedaży — ceny wychodzą te same.')),
        segment('Podawaj rabaty jako', [['percent', '% rabatu', '5 oznacza rabat 5%.'], ['multiplier', '× mnożnik', '0,95 oznacza rabat 5%.']], c.ui.discountInput,
          v => { s.set('ui.discountInput', v); build(); refresh(); })),
      el('h4', null, 'Selly'),
      el('div', { class: 'cu-row' },
        el('span', { class: 'cu-rl' }, tip('Ceny poziomów w Selly są', 'Czy ceny poziomów 1–3 w Selly są brutto, czy netto. Zmień tylko, jeśli sprawdzono to w Selly — błędne ustawienie zaniży lub zawyży zapisywane ceny o VAT.')),
        segment('Ceny poziomów w Selly są', [['gross', 'brutto', null], ['net', 'netto', null]], s.mapping.levelBasis,
          v => { s.set('mapping.levelBasis', v); build(); refresh(); })),
      el('h4', null, 'Plik i ustawienia fabryczne'),
      el('div', { class: 'cu-row cu-files' },
        el('button', { type: 'button', class: 'secondary', id: 'cuExport', title: 'Pobiera ustawienia tej konfiguracji (także niezapisane) do pliku JSON — kopia zapasowa albo przeniesienie.', onclick: exportFile }, 'Eksportuj do pliku'),
        el('label', { class: 'cu-importlab', title: 'Wczytuje ustawienia z pliku JSON (do 60 KB) do kopii roboczej tej konfiguracji. Niczego nie zapisuje, dopóki nie klikniesz „Zapisz ustawienia”.' }, 'Importuj z pliku: ', fileIn),
        isBuiltin() ? null : el('button', { type: 'button', class: 'secondary', id: 'cuReset', title: 'Wstawia ustawienia fabryczne („Domyślny”) do kopii roboczej tej konfiguracji. Niczego nie zapisuje, dopóki nie klikniesz „Zapisz ustawienia” — do tego czasu możesz to cofnąć przyciskiem „Odrzuć zmiany”.', onclick: resetToDefaults }, 'Przywróć ustawienia domyślne')),
      fileMsg);
  }

  async function resetToDefaults() {
    if (isBuiltin()) return;
    await confirmDialog({ id: 'cuResetDlg', title: 'Przywrócić ustawienia domyślne?', confirmLabel: 'Przywróć w formularzu',
      body: 'W formularzu zostaną wstawione ustawienia fabryczne („Domyślny”). Niczego jeszcze nie zapisujemy — możesz to cofnąć przyciskiem „Odrzuć zmiany”, a zapisać dopiero „Zapisz ustawienia”.',
      onConfirm: async () => { cur.reset(); fileMsg.replaceChildren(); build(); refresh(); } });
  }

  function exportFile() {
    const s = cur;
    saveBlob(new Blob([PRICE.serializeConfig(s.config)], { type: 'application/json' }), exportFileName(curProfile() && curProfile().name), 'Pobrano plik ustawień');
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
      show('ok', r.migratedFrom ? 'Wczytano plik i przekonwertowano go ze starszej wersji (' + r.migratedFrom + '). Sprawdź przypisania pól Selly i zapisz.' : 'Wczytano plik do kopii roboczej tej konfiguracji. Sprawdź ustawienia i zapisz.');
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
    const sf = body.querySelector('#cuSaleFrom');   // „Wyprzedaż od 7.01” nadąża za polem dnia i kalendarzem
    if (sf) sf.textContent = PRICE_SELLY.saleStartText(s.config.calendar, s.mapping.saleDays) || 'W kalendarzu (Zaawansowane) nie ma miesiąca, w którym zaczyna się wyprzedaż.';
    showWhenDirty(bar, dirty, undefined);
    compat.refresh();
    saveBtn.disabled = !dirty || iss.errors.length > 0;
    saveBtn.textContent = isBuiltin() ? 'Zapisz jako nową konfigurację…' : 'Zapisz ustawienia';
    saveBtn.title = !dirty ? 'Nie ma zmian do zapisania.' : iss.errors.length ? 'Najpierw popraw błędy wymienione powyżej.' : isBuiltin() ? 'Tworzy nową konfigurację z Twoich zmian (zapytamy o nazwę). „Domyślny” zostaje bez zmian.' : curProfile() ? 'Zapisuje ustawienia konfiguracji „' + curProfile().name + '”.' : 'Zapisuje ustawienia wspólne dla całego zespołu.';
  }

  // ---- zapis ----
  async function save() {
    const s = cur;
    if (!s.dirty() || s.blocked()) return;
    const config = clone(s.config), mapping = PRICE_SELLY.checkMapping(s.mapping, config).mapping;
    const key = JSON.stringify([config, mapping, o.version]);
    if (!currentOp || currentOp.key !== key) currentOp = { key, id: opId() };
    const op = currentOp;
    if (isBuiltin()) {   // „Domyślny” nie jest nadpisywany — zmiany trafiają do nowej konfiguracji, która od razu staje się edytowaną / wybraną
      nameDialog({ id: 'cuSaveAsDlg', title: 'Zapisz jako nową konfigurację', confirmLabel: 'Zapisz', initial: 'Moje ustawienia',
        hint: 'Konfiguracja „Domyślny” jest tylko do odczytu. Twoje zmiany zapiszemy jako nową konfigurację — podaj jej nazwę.',
        run: async name => {
          const res = await api('price:profileCreate', { name, copyFrom: String(o.profileId), config, mapping, opId: op.id });
          currentOp = null;
          done('Zapisano jako nową konfigurację „' + name + '”', res && res.id != null ? res.id : o.profileId);
        } });
      return;
    }
    await confirmDialog({
      id: 'cuConfirm', title: 'Zapisać ustawienia kalkulatora?', confirmLabel: 'Zapisz', write: 'produkty',
      body: curProfile()
        ? 'Zmiana dotyczy konfiguracji „' + curProfile().name + '” — używa jej ' + prodText(Number(curProfile().products) || 0) + '. Ich ceny będą liczone według nowych ustawień; zapisane kalkulacje trzeba będzie przeliczyć.'
        : 'Ustawienia są wspólne dla całego zespołu. Zmiana wpływa na ceny wyliczane dla wszystkich produktów; zapisane kalkulacje trzeba będzie przeliczyć.',
      items: s.sections(),
      onConfirm: async () => { await persist(config, mapping, op.id); currentOp = null; },
    });
  }
  /** Zapis na serwerze i odświeżenie formularza (po potwierdzeniu: okno „Zapisać ustawienia…” albo kreator „Przełącz okresy na Selly”). */
  async function persist(config, mapping, op) {
    const res = await api('price:configSave', { ...(o.profileId != null ? { profileId: String(o.profileId) } : {}), config, mapping, version: o.version, opId: op });
    flash('', 'Zapisano ustawienia kalkulatora');
    const warns = (res && Array.isArray(res.warnings)) ? res.warnings.map(w => String(w)).slice(0, 10) : [];
    o.config = config; o.mapping = mapping; o.version = res && res.version != null ? res.version : o.version; o.isDefault = false;
    const ns = editState(config, mapping);
    cur = ns; build(); refresh();
    Promise.resolve(compat.sync()).catch(() => {});   // tryb Selly włączony → uzgodnienie automatyzacji po zmianie ustawień (w tle; stan pokaże sekcja)
    if (warns.length) summary.append(el('div', { class: 'notice warn', id: 'cuSaveWarns' }, el('strong', null, 'Ostrzeżenia po zapisie:'), el('ul', null, warns.map(t => el('li', null, t)))));
    if (typeof o.onSaved === 'function') o.onSaved({ config, mapping, version: o.version });
  }

  renderProfiles(); build(); refresh();
  return root;
}
