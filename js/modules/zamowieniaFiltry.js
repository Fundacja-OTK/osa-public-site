// Zamówienia — interfejs filtrów złożonych: „Zapisane filtry” (zestawy na koncie + gotowe zestawy), linia aktywnych filtrów z usuwalnymi
// plakietkami, grupy statusów, płatność, przesyłka, wartość. Logika (bez DOM) jest w zamFiltry.js. Moduł dostaje od zamowienia.js uchwyty `h`.
//
// UX „Zapisane filtry” (pakiety filtrów):
//  • Jedno menu „Zapisane filtry ▾” obok „Filtry”: na górze „Moje zestawy” (klik = zastosuj; włączony zestaw jest zaznaczony, ponowny klik wyłącza),
//    pod nimi „Zapisz obecne filtry…”, „Zaktualizuj «X»” (tylko gdy po zastosowaniu zestawu zmieniono filtry), „Zarządzaj zestawami…”, niżej „Gotowe zestawy”.
//  • Aktywne filtry zawsze widać nad tabelą jako plakietki z „×” (usuwa jeden warunek); obok: „Zapisz filtry…” albo nazwa włączonego zestawu.
//  • Zapis: pole nazwy pod linią filtrów (Enter = zapisz, Esc = anuluj); taka sama nazwa → pytanie „Zastąp go”; błąd serwera zostaje przy polu.
//  • Zarządzanie: ramka nad tabelą — zmiana nazwy w polu, „Pokaż”, „Zastąp obecnymi”, „Link”, „Usuń” (z potwierdzeniem).
//  • Stany: wczytywanie / błąd z ponowieniem / brak zestawów (podpowiedź, co zrobić) / limit 30. Telefon: linia filtrów przewija się w poziomie,
//    wiersze zarządzania układają się w kolumnę, cele dotyku 44 px (css/zamowienie-nowe.css).
//  • Zestawy są na koncie (D1, orders:presets) — te same na każdym urządzeniu; stare „widoki” z pamięci przeglądarki przenoszą się same.
import { el, store, flash, menuButton, copyToClipboard } from '../core/ui.js?v=9e08d673';
import { api } from '../core/client.js?v=9e08d673';
import { askConfirm } from '../core/confirm.js?v=9e08d673';
import { productPicker } from './zamowieniaKarta.js?v=9e08d673';
import { PAY_STATES, PAY_FORMS, COMMENT_STATES, TRACK_STATES, OLDER_OPTIONS, STATUS_GROUPS, groupStatuses, toggleOption, toggleMany, csvHas, csvList, clausesOf, sentenceOf, anyFilter,
  presetsOf, presetActive, olderToDate, cleanViews, viewQs, FKEYS, EMPTY_F, EMPTY_P, sameQs, presetFor, legacyQs, addProduct, removeProduct, MAX_PRODUCTS } from './zamFiltry.js?v=9e08d673';

const VIEWS_KEY = 'osa-ord-views', GROUPS_KEY = 'osa-ord-sgroups';
const loadViews = () => cleanViews(store(VIEWS_KEY));
const saveViews = v => store(VIEWS_KEY, v);
const loadOverrides = () => { const o = store(GROUPS_KEY); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; };

export function createFilterUi(h) {
  const U = {};
  let mode = 'in';           // klikanie w opcje: 'in' = pokaż, 'out' = wyklucz (NIE)
  let namingOpen = false, exactOpen = false, manageOpen = false, saving = false;
  // Zestawy z konta: list === null = jeszcze nie wczytane; state: idle | loading | ok | error
  const P = { list: null, max: 30, state: 'idle', err: '' };
  let lastId = '';   // ostatnio zastosowany / zapisany zestaw — po zmianie filtrów proponujemy „Zaktualizuj”

  const Q = () => h.Q();
  const metaOf = () => h.meta();
  const groups = () => groupStatuses((metaOf().statuses || []), loadOverrides());
  const nameOf = (list, id) => { const x = (list || []).find(y => String(y.id) === String(id)); return x ? x.name : String(id); };
  const ctx = () => ({ statusName: id => nameOf(metaOf().statuses, id), payName: id => nameOf(metaOf().payments, id), deliveryName: id => nameOf(metaOf().deliveries, id), productName: id => (h.productName ? h.productName(id) : ''), handlerName: id => (id === '__none' ? 'bez opiekuna / nieznany' : nameOf((metaOf().handlers || {}).options, id)),
    osaOn: h.osaOn(), osaClear: h.osaClear });
  const clauses = () => clausesOf(Q(), ctx());
  const qsNow = () => viewQs(h.qsOf(Q()));

  // ─── Plakietka opcji (pokaż / wyklucz) ─────────────────────────────────────
  function optChip({ id, label, n, tip, state, onpick }) {
    const out = state === 'out';
    const inp = el('input', { type: 'checkbox', id, checked: !!state, 'data-state': state || '',
      onclick: ev => onpick(ev.altKey ? (mode === 'out' ? 'in' : 'out') : mode) });
    return el('label', { class: 'fx-opt' + (out ? ' neg' : ''), 'data-state': state || '',
      title: (tip ? tip + '\n\n' : '') + 'Klik: ' + (mode === 'out' ? 'wyklucz' : 'pokaż') + ' · Alt+klik: ' + (mode === 'out' ? 'pokaż' : 'wyklucz') + (state ? ' · kliknij ponownie, aby wyłączyć' : '') },
    inp, el('span', { class: 'fx-lab' }, out ? 'bez ' : '', label), n == null ? null : el('span', { class: 'ord-n' }, String(n)));
  }
  const stateOf = (Fin, Fout, v) => (csvHas(Q()[Fin], v) ? 'in' : csvHas(Q()[Fout], v) ? 'out' : '');

  // ─── Zapisane filtry: zestawy z konta (orders:presets) ────────────────────
  const curPreset = () => (P.list ? presetFor(P.list, qsNow()) : null);
  const lastPreset = () => (P.list && lastId ? P.list.find(x => x.id === lastId) || null : null);
  const setList = r => { if (r && Array.isArray(r.presets)) { P.list = r.presets; P.max = Number(r.max) || P.max; P.state = 'ok'; P.err = ''; } };
  const repaint = () => { paintSummary(); paintManage(); };
  async function loadPresets(force) {
    if (P.state === 'loading' || (P.state === 'ok' && !force)) return;
    P.state = 'loading';
    try { setList(await api('orders:presets')); await importLocal(); }
    catch (e) { P.state = 'error'; P.err = (e && e.message) || 'błąd połączenia'; }
    repaint();
  }
  /** Stare „widoki” z pamięci tej przeglądarki → konto (raz; opId z id widoku, więc powtórka nie tworzy duplikatów). */
  async function importLocal() {
    const old = loadViews();
    if (!old.length) return;
    let moved = 0;
    const left = [];
    for (const v of old) {
      const qs = legacyQs(v.qs);
      if (!qs || P.list.some(x => x.name.toLowerCase() === v.name.toLowerCase())) continue;   // pusty albo już jest na koncie
      if (P.list.length >= P.max) { left.push(v); continue; }
      try { setList(await api('orders:presetSave', { name: v.name, qs, opId: ('lv-' + v.id.replace(/[^A-Za-z0-9_-]/g, '') + '-00000000').slice(0, 80) })); moved++; }
      catch (e) { if (!(e && (e.code === 400 || e.code === 409))) left.push(v); }   // odrzucony przez serwer (stary, nieznany filtr) — nie ponawiamy
    }
    saveViews(left);
    if (moved) flash('', 'Przeniesiono ' + moved + ' ' + (moved === 1 ? 'zapisany widok' : 'zapisane widoki') + ' z tej przeglądarki na Twoje konto — są w menu „Zapisane filtry”.');
  }

  const PRESET_DESC = { 'paid-todo': 'zapłacone, jeszcze bez numeru przesyłki', 'to-send': 'opłacone lub za pobraniem, bez numeru przesyłki', 'unpaid-old': 'do przypomnienia o płatności',
    partial: 'wpłacono mniej niż wartość', over: 'wpłacono więcej niż wartość', 'sent-no-tracking': 'status „Wysłane”, brak numeru' };
  const saveTip = (on, cur) => (P.state === 'error' ? 'Nie udało się wczytać Twoich zestawów — otwórz menu „Zapisane filtry” i spróbuj ponownie'
    : P.state !== 'ok' ? 'Wczytuję Twoje zestawy…'
      : !on ? 'Najpierw ustaw jakiś filtr (status, płatność, produkt, daty…), potem zapisz go jako zestaw'
        : cur ? 'Te filtry są już zapisane jako zestaw „' + cur.name + '”'
          : P.list.length >= P.max ? 'Masz już ' + P.max + ' zestawów (to limit) — usuń któryś w „Zarządzaj zestawami…”'
            : 'Zapisz bieżące filtry pod własną nazwą — zestaw pojawi się w tym menu, na każdym urządzeniu, na którym się zalogujesz');
  const canSave = (on, cur) => P.state === 'ok' && on && !cur && P.list.length < P.max;
  U.viewsMenu = menuButton({ id: 'ordViewsMenu', label: 'Zapisane filtry', cls: 'secondary',
    title: 'Twoje zapisane zestawy filtrów (na koncie — te same na każdym urządzeniu) i gotowe zestawy jednym kliknięciem. Tutaj też zapiszesz obecne filtry.',
    items: () => {
      const Qn = Q(), on = anyFilter(Qn, h.osaOn()), cur = curPreset(), last = lastPreset();
      if (P.state === 'idle') loadPresets();
      const it = [{ heading: 'Moje zestawy' + (P.list && P.list.length ? ' (' + P.list.length + ')' : '') }];
      if (P.state === 'error') it.push({ label: 'Nie udało się wczytać zestawów', desc: 'kliknij, aby spróbować ponownie', id: 'ordPresetRetry', title: 'Powód: ' + P.err,
        run: async () => { await loadPresets(true); flash('', P.state === 'ok' ? 'Wczytano Twoje zestawy filtrów.' : 'Nadal nie udało się wczytać zestawów: ' + P.err, P.state === 'ok' ? undefined : 'error'); } });
      else if (!P.list) it.push({ label: 'Wczytuję zestawy…', disabled: true, title: 'Pobieram Twoje zapisane zestawy filtrów', run: () => {} });
      else if (!P.list.length) it.push({ label: 'Nie masz jeszcze zestawów', desc: 'ustaw filtry i wybierz „Zapisz obecne filtry…”', disabled: true, title: 'Zestaw to zapamiętane filtry pod Twoją nazwą, np. „Do wysyłki”', run: () => {} });
      else for (const [i, x] of P.list.entries()) {
        const active = !!cur && cur.id === x.id, key = i < 9 ? ' (' + (i + 1) + ')' : '';   // klawisze 1–9 na liście włączają zestaw bez otwierania menu
        it.push({ label: x.name, id: 'ordPreset-' + x.id, active, desc: key ? 'klawisz ' + (i + 1) : '', title: (active ? 'Ten zestaw jest teraz włączony. Kliknij, aby go wyłączyć (wyczyści filtry).' : 'Pokaż zamówienia według zestawu „' + x.name + '”') + key, run: () => applySaved(x) });
      }
      it.push({ label: 'Zapisz obecne filtry…', id: 'ordSaveView', disabled: !canSave(on, cur), title: saveTip(on, cur), run: () => openNaming() });
      if (last && !cur && on) it.push({ label: 'Zaktualizuj „' + last.name + '”', desc: 'zastąp zapisane filtry obecnymi', id: 'ordPresetUpdate',
        title: 'Zestaw „' + last.name + '” zapamięta filtry ustawione teraz na liście (poprzednie zostaną zastąpione)', run: () => overwrite(last) });
      it.push({ label: 'Zarządzaj zestawami…', id: 'ordPresetManage', disabled: !(P.list && P.list.length), title: P.list && P.list.length ? 'Zmień nazwę, zastąp filtry, skopiuj link albo usuń zestaw' : 'Nie masz jeszcze żadnego zestawu', run: () => openManage() });
      it.push({ heading: 'Gotowe zestawy' });
      for (const x of presetsOf(groups())) it.push({ label: x.label, desc: PRESET_DESC[x.id] || '', id: 'ordPre-' + x.id, active: presetActive(x, Qn) && anyFilter(Qn, false),
        title: x.tip + '\n\nKliknij ponownie, aby wyłączyć.', run: () => applyPreset(x) });
      return it;
    } });
  function applyPreset(x) {
    if (presetActive(x, Q())) { h.setQ({ ...EMPTY_F }); return; }
    lastId = '';
    h.setQ({ ...EMPTY_F, ...EMPTY_P, ...x.build(), payment: '', delivery: '', handler: '', q: '', from: '', to: '' });
  }
  function applySaved(x) {
    const cur = curPreset();
    if (cur && cur.id === x.id) { lastId = ''; h.clearAll(); return; }
    lastId = x.id;
    h.goQs(x.qs);
  }
  function openNaming() {
    namingOpen = true; nameMsg('');
    paintSummary();
    U.nameInput.focus();
  }
  async function overwrite(x) {
    try {
      setList(await api('orders:presetSave', { id: x.id, qs: qsNow() }));
      lastId = x.id;
      flash('', 'Zestaw „' + x.name + '” zapamiętał obecne filtry.');
    } catch (e) { flash('', 'Nie udało się zaktualizować zestawu: ' + ((e && e.message) || 'błąd'), 'error'); }
    repaint();
  }

  // ─── Linia aktywnych filtrów: usuwalne plakietki + zapis zestawu (nad tabelą) ──────────────
  U.sentence = el('p', { class: 'fx-sentence', id: 'ordFsentence', role: 'status' });
  U.nameInput = el('input', { type: 'text', id: 'ordViewName', class: 'fx-name', maxlength: '60', placeholder: 'np. „Do wysyłki”', autocomplete: 'off',
    onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); saveCurrent(false); } else if (ev.key === 'Escape') { ev.stopPropagation(); namingOpen = false; paintSummary(); } },
    oninput: () => nameMsg('') });
  U.nameSave = el('button', { type: 'button', class: 'primary', id: 'ordViewSave', onclick: () => saveCurrent(false) }, 'Zapisz zestaw');
  U.nameMsg = el('div', { class: 'notice warn fx-namemsg', id: 'ordViewMsg', role: 'alert', hidden: true });
  U.nameRow = el('div', { class: 'fx-savebox', id: 'ordViewBox', hidden: true },
    el('label', { for: 'ordViewName', class: 'fx-savelab' }, 'Nazwa zestawu filtrów'),
    el('div', { class: 'fx-namerow' }, U.nameInput, U.nameSave,
      el('button', { type: 'button', class: 'ghost', id: 'ordViewCancel', onclick: () => { namingOpen = false; paintSummary(); } }, 'Anuluj')),
    U.nameMsg,
    el('p', { class: 'muted small' }, 'Zestaw zapisze się na Twoim koncie — znajdziesz go w menu „Zapisane filtry”, także na innym urządzeniu. Widzisz go tylko Ty.'));
  function nameMsg(text, ...extra) { U.nameMsg.hidden = !text; U.nameMsg.replaceChildren(text || '', ...extra); }
  async function saveCurrent(replace) {
    const name = U.nameInput.value.trim();
    if (!name) { nameMsg('Wpisz nazwę zestawu.'); U.nameInput.focus(); return; }
    if (saving || P.state !== 'ok') return;
    const dup = P.list.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (dup && !replace) {
      nameMsg('Masz już zestaw „' + dup.name + '”. ', el('button', { type: 'button', class: 'link', id: 'ordViewReplace', title: 'Zestaw „' + dup.name + '” zapamięta obecne filtry zamiast poprzednich', onclick: () => saveCurrent(true) }, 'Zastąp go'), ' albo wpisz inną nazwę.');
      return;
    }
    saving = true; U.nameSave.disabled = true;
    try {
      const r = await api('orders:presetSave', dup ? { id: dup.id, qs: qsNow() } : { name, qs: qsNow() });
      setList(r); lastId = (r.preset && r.preset.id) || '';
      namingOpen = false; U.nameInput.value = ''; nameMsg('');
      flash('', (dup ? 'Zaktualizowano zestaw „' : 'Zapisano zestaw „') + name + '” — znajdziesz go w menu „Zapisane filtry”.');
    } catch (e) { nameMsg('Nie udało się zapisać zestawu: ' + ((e && e.message) || 'błąd połączenia')); }
    saving = false; U.nameSave.disabled = false;
    repaint();
  }
  U.linkBtn = el('button', { type: 'button', class: 'link', id: 'ordCopyLink', title: 'Kopiuje adres z tymi filtrami — po otwarciu przez inną osobę (zalogowaną w panelu) zobaczy ten sam widok',
    onclick: () => copyToClipboard(h.linkFor(qsNow()), null, 'Skopiowano link do widoku', '') }, 'Kopiuj link');
  U.clearBtn = el('button', { type: 'button', class: 'link', id: 'ordFclear', title: 'Usuwa wszystkie filtry i wyszukiwanie', onclick: () => h.clearAll() }, 'Wyczyść');
  U.exactBtn = el('button', { type: 'button', class: 'link fx-exact', id: 'ordFexact', 'aria-expanded': 'false', title: 'Pokazuje pełny opis filtrów zwykłym zdaniem',
    onclick: () => { exactOpen = !exactOpen; paintSummary(); } }, 'Co dokładnie?');
  U.saveBtn = el('button', { type: 'button', class: 'link fx-savebtn', id: 'ordFsave', onclick: () => openNaming() }, 'Zapisz filtry…');
  U.updBtn = el('button', { type: 'button', class: 'link fx-savebtn', id: 'ordFupdate', hidden: true, onclick: () => { const x = lastPreset(); if (x) overwrite(x); } });
  U.presetTag = el('span', { class: 'fx-ptag', id: 'ordFpreset', hidden: true });
  U.chips = el('span', { class: 'fx-groupsline', id: 'ordFchips' });
  U.chipsLine = el('div', { class: 'fx-line' }, el('span', { class: 'muted' }, 'Filtry:'), U.chips, el('span', { class: 'fx-tools' }, U.presetTag, U.updBtn, U.saveBtn, U.exactBtn, U.clearBtn));
  U.exact = el('div', { class: 'fx-exactbox', hidden: true }, U.sentence, U.linkBtn);
  U.sum = el('div', { class: 'fx-sum', id: 'ordFsum', hidden: true }, U.chipsLine, U.exact, U.nameRow);
  // nazwa składnika zdania → sekcja panelu filtrów (klik w plakietkę otwiera ją)
  const SEC_OF = { 'płatność': 'pay', 'sposób płatności': 'pay', 'forma płatności': 'pay', status: 'status', dostawa: 'ship', 'przesyłka': 'ship', 'wartość': 'val', 'złożone': 'val', data: 'val', 'wymagana data': 'val',
    zawiera: 'prod', 'nie zawiera': 'prod', klient: 'cli', opiekun: 'cli', komentarze: 'cmt' };
  const CHIP_MAX = 3;   // więcej wartości jednego filtra = jedna plakietka „status: 5 wybranych”
  function chip(c, label, full, patch) {
    const key = SEC_OF[c.name];
    return el('span', { class: 'fx-chip' + (c.neg || c.out ? ' neg' : ''), 'data-chip': c.id },
      el('button', { type: 'button', class: 'fx-chip-t fx-g', 'data-clause': key || c.name, title: full + (key ? '\n\nKliknij, aby zmienić ten filtr w panelu filtrów.' : ''), onclick: () => { if (key) { h.openPanel(); focusSec(key); } } }, label),
      el('button', { type: 'button', class: 'fx-chip-x', title: 'Usuń ten filtr', 'aria-label': 'Usuń filtr — ' + full, onclick: () => h.setQ(patch) }, '×'));
  }
  function paintSummary() {
    const cl = clauses(), on = anyFilter(Q(), h.osaOn());
    U.sum.hidden = !on;
    if (!on) { exactOpen = false; namingOpen = false; return; }
    const sent = sentenceOf(cl);
    U.sentence.textContent = sent;
    U.chipsLine.title = sent;
    const nodes = [];
    for (const c of cl) {
      const pre = c.name + ': ' + (c.neg ? 'bez ' : '');
      if (c.items.length <= CHIP_MAX) for (const i of c.items) nodes.push(chip(c, pre + i.label, pre + i.label, i.patch));
      else nodes.push(chip(c, pre + c.items.length + ' wybrane', pre + c.items.map(i => i.label).join(', '), c.clear));
    }
    U.chips.replaceChildren(...nodes);
    // zestaw: włączony (nazwa) / zmieniony po zastosowaniu („Zaktualizuj”) / jeszcze nie zapisany („Zapisz filtry…”)
    const cur = curPreset(), last = lastPreset();
    U.presetTag.hidden = !cur;
    if (cur) { U.presetTag.textContent = 'Zestaw: ' + cur.name; U.presetTag.title = 'Te filtry to Twój zapisany zestaw „' + cur.name + '” (menu „Zapisane filtry”)'; }
    U.updBtn.hidden = !(last && !cur);
    if (!U.updBtn.hidden) { U.updBtn.textContent = 'Zaktualizuj „' + last.name + '”'; U.updBtn.title = 'Filtry różnią się od zapisanych w zestawie „' + last.name + '”. Kliknij, aby zestaw zapamiętał obecne.'; }
    U.saveBtn.hidden = !!cur || namingOpen;
    U.saveBtn.disabled = !canSave(on, cur);
    U.saveBtn.title = saveTip(on, cur);
    U.saveBtn.textContent = last && !cur ? 'Zapisz jako nowy…' : 'Zapisz filtry…';
    U.exact.hidden = !exactOpen;
    U.exactBtn.setAttribute('aria-expanded', String(exactOpen));
    U.nameRow.hidden = !namingOpen;
  }

  // ─── Zarządzanie zestawami (ramka nad tabelą; otwiera ją „Zarządzaj zestawami…”) ─────────────
  U.viewsList = el('div', { class: 'fx-views', id: 'ordFviews' });
  U.manageTitle = el('strong', { id: 'ordPresetTitle' });
  U.manage = el('section', { class: 'fx-manage', id: 'ordPresetBox', hidden: true, 'aria-labelledby': 'ordPresetTitle' },
    el('div', { class: 'fx-managehead' }, U.manageTitle,
      el('button', { type: 'button', class: 'ghost small', id: 'ordPresetClose', title: 'Zamknij zarządzanie zestawami', onclick: () => { manageOpen = false; paintManage(); U.viewsMenu.querySelector('button').focus(); } }, 'Zamknij')),
    el('p', { class: 'muted small' }, 'Nazwę zmienisz w polu (Enter zatwierdza). „Zastąp obecnymi” zapisuje w zestawie filtry ustawione teraz na liście.'),
    U.viewsList);
  function openManage() {
    manageOpen = true; paintManage();
    U.manage.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const f = U.viewsList.querySelector('input'); if (f) f.focus();
  }
  async function change(run, okText, errText) {
    try { setList(await run()); if (okText) flash('', okText); }
    catch (e) { flash('', errText + ': ' + ((e && e.message) || 'błąd połączenia'), 'error'); }
    repaint();
  }
  function paintManage() {
    U.manage.hidden = !manageOpen;
    if (!manageOpen) return;
    const list = P.list || [], on = anyFilter(Q(), h.osaOn()), cur = curPreset();
    U.manageTitle.textContent = 'Moje zestawy filtrów (' + list.length + ' z ' + P.max + ')';
    if (!list.length) { U.viewsList.replaceChildren(el('p', { class: 'muted small', id: 'ordPresetNone' }, 'Nie masz jeszcze zestawów. Ustaw filtry na liście i wybierz „Zapisz filtry…” nad tabelą.')); return; }
    U.viewsList.replaceChildren(...list.map(x => {
      const same = !!cur && cur.id === x.id;
      const name = el('input', { type: 'text', value: x.name, maxlength: '60', 'aria-label': 'Nazwa zestawu „' + x.name + '”', title: 'Zmień nazwę zestawu (zatwierdź Enterem lub kliknięciem poza polem)',
        onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); name.blur(); } },
        onchange: () => { const nm = name.value.trim(); if (!nm || nm === x.name) { name.value = x.name; return; } change(() => api('orders:presetSave', { id: x.id, name: nm }), 'Zmieniono nazwę zestawu na „' + nm + '”.', 'Nie udało się zmienić nazwy'); } });
      return el('div', { class: 'fx-view' + (same ? ' on' : ''), 'data-id': x.id },
        name,
        el('span', { class: 'fx-viewbtns' },
          el('button', { type: 'button', class: 'secondary small', 'data-act': 'show', title: same ? 'Ten zestaw jest teraz włączony' : 'Pokaż zamówienia według tego zestawu', disabled: same, onclick: () => applySaved(x) }, same ? 'Włączony' : 'Pokaż'),
          el('button', { type: 'button', class: 'ghost small', 'data-act': 'replace', disabled: !on || same,
            title: !on ? 'Najpierw ustaw na liście filtry, które zestaw ma zapamiętać' : same ? 'Zestaw ma już dokładnie te filtry' : 'Zestaw „' + x.name + '” zapamięta filtry ustawione teraz na liście (poprzednie zostaną zastąpione)',
            onclick: async () => { if (await askConfirm('Zastąpić filtry zapisane w zestawie „' + x.name + '” filtrami ustawionymi teraz na liście?', { title: 'Zastąpić zestaw?', confirmLabel: 'Zastąp', id: 'ordPresetCf' })) { lastId = x.id; change(() => api('orders:presetSave', { id: x.id, qs: qsNow() }), 'Zestaw „' + x.name + '” zapamiętał obecne filtry.', 'Nie udało się zastąpić zestawu'); } } }, 'Zastąp obecnymi'),
          el('button', { type: 'button', class: 'ghost small', 'data-act': 'link', title: 'Kopiuje link do listy z filtrami tego zestawu (dla innej osoby zalogowanej w panelu)', onclick: () => copyToClipboard(h.linkFor(x.qs), null, 'Skopiowano link do zestawu', '') }, 'Link'),
          el('button', { type: 'button', class: 'secondary danger small fx-del', 'data-act': 'delete', title: 'Usuń ten zestaw (same filtry na liście zostają)',
            onclick: async () => { if (await askConfirm('Usunąć zestaw „' + x.name + '”? Tej operacji nie można cofnąć. Zamówienia i bieżące filtry zostają bez zmian.', { title: 'Usunąć zestaw filtrów?', confirmLabel: 'Usuń zestaw', danger: true, id: 'ordPresetCf' })) { if (lastId === x.id) lastId = ''; change(() => api('orders:presetDelete', { id: x.id }), 'Usunięto zestaw „' + x.name + '”.', 'Nie udało się usunąć zestawu'); } } }, 'Usuń')));
    }));
  }

  // ─── Panel filtrów ─────────────────────────────────────────────────────────
  // Sekcje panelu zwijane: domyślnie otwarta tylko pierwsza („Klient i produkt”); sekcja z aktywnym filtrem otwiera się sama
  const secs = [];
  const sec = (title, tip, { key, open, active }, ...body) => {
    const dot = el('span', { class: 'fx-dot', hidden: true, title: 'W tej grupie jest aktywny filtr' }, '●');
    const d = el('details', { class: 'fp-sec fx-fold' }, el('summary', { class: tip ? 'tip' : null, title: tip || null }, title, dot), el('div', { class: 'fx-secbody' }, ...body));
    d.open = !!open; secs.push({ d, active, dot, key });
    return d;
  };
  U.modeNote = el('div', { class: 'notice warn fx-modenote', id: 'ordFmodeNote', hidden: true, role: 'status' }, 'Tryb wykluczania: kliknięcie opcji ją wyklucza (pokaże zamówienia bez niej). ',
    el('button', { type: 'button', class: 'link', onclick: () => setMode('in') }, 'Wróć do pokazywania'));
  U.statusBox = el('div', { class: 'fx-groups', id: 'ordFstatus' });
  U.payBox = el('div', { class: 'fx-row', id: 'ordFpay', role: 'group', 'aria-label': 'Stan płatności' });
  U.trkBox = el('div', { class: 'fx-row', id: 'ordFtrk', role: 'group', 'aria-label': 'Numer przesyłki' });
  U.formBox = el('div', { class: 'fx-row', id: 'ordFform', role: 'group', 'aria-label': 'Forma płatności' });
  U.cmtBox = el('div', { class: 'fx-row', id: 'ordFcmt', role: 'group', 'aria-label': 'Komentarze w zamówieniu' });
  U.min = el('input', { type: 'number', id: 'ordMin', min: '0', step: '0.01', inputMode: 'decimal', 'aria-label': 'Wartość od (zł)', title: 'Wartość zamówienia po rabatach, z dostawą — od (zł, włącznie)', class: 'fx-num', onchange: () => h.setQ({ min: U.min.value.trim() }) });
  U.max = el('input', { type: 'number', id: 'ordMax', min: '0', step: '0.01', inputMode: 'decimal', 'aria-label': 'Wartość do (zł)', title: 'Wartość zamówienia po rabatach, z dostawą — do (zł, włącznie)', class: 'fx-num', onchange: () => h.setQ({ max: U.max.value.trim() }) });
  U.older = el('select', { id: 'ordOlder', 'aria-label': 'Złożone co najmniej tyle dni temu', title: 'Tylko zamówienia złożone co najmniej tyle dni temu (liczone od dziś, więc widok „starsze niż 7 dni” zawsze jest aktualny)',
    onchange: () => h.setQ({ older: U.older.value }) }, el('option', { value: '' }, 'dowolnie dawno'), OLDER_OPTIONS.map(n => el('option', { value: String(n) }, n === 1 ? 'co najmniej 1 dzień temu' : 'co najmniej ' + n + ' dni temu')));
  U.olderNote = el('span', { class: 'muted small', id: 'ordOlderNote' });

  U.modeIn = el('button', { type: 'button', id: 'ordModeIn', class: 'chip', 'aria-pressed': 'true', title: 'Kliknięcie opcji filtra pokazuje zamówienia z tą opcją', onclick: () => setMode('in') }, 'Pokazuj');
  U.modeOut = el('button', { type: 'button', id: 'ordModeOut', class: 'chip', 'aria-pressed': 'false', title: 'Kliknięcie opcji filtra wyklucza ją: pokaże zamówienia BEZ tej opcji (NIE). Skrót: Alt+klik w dowolną opcję.', onclick: () => setMode('out') }, 'Wykluczaj (NIE)');
  U.groupEditor = el('div', { class: 'fx-geditor', id: 'ordFgroups' });
  U.adv = el('details', { class: 'fp-sec fold fx-extra', id: 'ordFmore' },
    el('summary', { title: 'Wykluczanie (NIE) i własne grupy statusów' }, 'Zaawansowane'),
    el('div', { class: 'fx-more' },
      el('div', { class: 'fx-morebox' }, el('strong', null, 'Klikanie w opcje'), el('p', { class: 'muted small' }, 'Domyślnie klik pokazuje zamówienia z opcją. W trybie „Wykluczaj” pokaże te bez niej (NIE). Szybciej: Alt+klik w dowolną opcję.'),
        el('div', { class: 'fx-row' }, U.modeIn, U.modeOut)),
      el('div', { class: 'fx-morebox' }, el('strong', null, 'Grupy statusów'), el('p', { class: 'muted small' }, 'Statusy są grupowane po nazwie. Jeśli któryś trafił do złej grupy, przypisz go ręcznie (zapamiętane w tej przeglądarce).'), U.groupEditor)));

  function focusSec(key) {
    const x = secs.find(y => y.key === key); if (!x) return;
    x.d.open = true; setTimeout(() => x.d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 0);
  }
  function setMode(m) {
    mode = m;
    U.modeIn.setAttribute('aria-pressed', String(m === 'in')); U.modeOut.setAttribute('aria-pressed', String(m === 'out'));
    U.modeNote.hidden = m !== 'out';
    paintPanel();
  }

  U.panelNodes = (extra) => [
    U.modeNote,
    ...extra.more.map(m => sec(extra.moreTitle, extra.moreTip, { key: 'cli', open: true, active: extra.moreActive }, m)),
    ...(extra.products ? [sec('Produkty w zamówieniu', 'Zamówienia, które zawierają wybrane produkty (dowolny z nich albo wszystkie naraz) i / lub nie zawierają wybranych produktów.',
      { key: 'prod', open: true, active: () => !!(Q().prod || Q().xprod) }, extra.products)] : []),
    sec('Status zamówienia', 'Statusy z Selly pogrupowane tematycznie. Kliknij nazwę grupy, aby wybrać wszystkie jej statusy naraz. Zaznaczone opcje w jednej grupie łączą się słowem LUB, a różne grupy — ORAZ.',
      { key: 'status', active: () => !!(Q().status || Q().xstatus) }, U.statusBox),
    sec('Płatność', 'Stan płatności — czy zamówienie jest opłacone (z kwoty wpłaconej w Selly, niezależnie od statusu) — oraz forma i sposób płatności. Można łączyć np. „opłacone” ze statusem „Złożone”.',
      { key: 'pay', active: () => !!(Q().pay || Q().xpay || Q().payment || Q().form) }, el('div', { class: 'muted small tip', title: 'Wyliczane z kwoty wpłaconej w Selly i kwoty do zapłaty (produkty + dostawa + dopłata za płatność − rabat na zamówienie)' }, 'Stan płatności'), U.payBox,
      el('div', { class: 'muted small tip', title: 'Jak klient płaci: przy odbiorze (pobranie) albo z góry. To nie jest stan płatności — zamówienie za pobraniem jest zwykle jeszcze nieopłacone.' }, 'Forma płatności'), U.formBox, extra.payMethod),
    sec('Komentarze', 'Czy w zamówieniu jest komentarz klienta, uwaga wewnętrzna albo notatka dla grup administratorów. Szukanie po treści komentarzy — w polu wyszukiwania (Szukaj w ▾ → komentarze).',
      { key: 'cmt', active: () => !!Q().cmt }, U.cmtBox),
    sec('Dostawa i przesyłka', 'Sposób dostawy oraz to, czy zamówienie ma już numer przesyłki.', { key: 'ship', active: () => !!(Q().trk || Q().delivery) }, extra.delivery, U.trkBox),
    sec('Wartość i data', 'Wartość zamówienia po rabatach, z dostawą oraz zakres dat złożenia i wymagana data realizacji.', { key: 'val', active: () => !!(Q().min || Q().max || Q().older || Q().from || Q().to || Q().rfrom || Q().rto) }, el('div', { class: 'fx-row' },
      el('label', { class: 'field-inline' }, 'Wartość od (zł)', U.min), el('label', { class: 'field-inline' }, 'do (zł)', U.max)),
      el('div', { class: 'fx-row' }, extra.range, el('label', { class: 'field-inline' }, 'Wiek zamówienia', U.older), U.olderNote),
      el('div', { class: 'fx-row', title: 'Termin „Wymagana data realizacji” z karty zamówienia (osobny od daty złożenia). Pomija zamówienia bez terminu.' }, extra.reqRange)),
    U.adv,
  ];

  function paintPanel() {
    const Qn = Q(), M = metaOf(), counts = new Map((M.counts || []).map(c => [String(c.id), Number(c.n) || 0]));
    // grupy statusów
    U.statusBox.replaceChildren(...groups().map(g => {
      const ids = g.statuses.map(s => String(s.id));
      const allIn = ids.every(i => csvHas(Qn.status, i)), allOut = ids.every(i => csvHas(Qn.xstatus, i));
      const total = ids.reduce((a, i) => a + (counts.get(i) || 0), 0);
      return el('div', { class: 'fx-group', 'data-group': g.key },
        el('button', { type: 'button', class: 'fx-gname tip' + (allOut ? ' neg' : ''), id: 'ordFg-' + g.key, 'aria-pressed': String(allIn || allOut),
          title: g.tip + '\n\nKlik: ' + (mode === 'out' ? 'wyklucz' : 'pokaż') + ' wszystkie statusy grupy naraz (' + total + ' zam.).', onclick: ev => h.setQ(toggleMany(Qn, 'status', 'xstatus', ids, ev.altKey ? (mode === 'out' ? 'in' : 'out') : mode)) },
          g.label, el('span', { class: 'ord-n' }, String(total))),
        el('div', { class: 'fx-row' }, g.statuses.map(s => optChip({ id: 'ordFs-' + s.id, label: s.name, n: counts.get(String(s.id)) || 0, tip: 'Status „' + s.name + '” (' + (counts.get(String(s.id)) || 0) + ' zam. łącznie, niezależnie od innych filtrów)',
          state: stateOf('status', 'xstatus', String(s.id)), onpick: m => h.setQ(toggleOption(Qn, 'status', 'xstatus', String(s.id), m)) }))));
    }));
    const oc = M.optionCounts || null;
    U.payBox.replaceChildren(...PAY_STATES.map(p => optChip({ id: 'ordFp-' + p.key, label: p.label, n: oc && oc.pay ? oc.pay[p.key] : null, tip: p.tip,
      state: stateOf('pay', 'xpay', p.key), onpick: m => h.setQ(toggleOption(Qn, 'pay', 'xpay', p.key, m)) })));
    const flip = (key, v) => h.setQ({ [key]: csvHas(Qn[key], v) ? csvList(Qn[key]).filter(x => x !== v).join(',') : csvList(Qn[key]).concat(v).join(',') });
    U.formBox.replaceChildren(...PAY_FORMS.map(p => optChip({ id: 'ordFf-' + p.key, label: p.label, n: oc && oc.form ? oc.form[p.key] : null, tip: p.tip,
      state: csvHas(Qn.form, p.key) ? 'in' : '', onpick: () => flip('form', p.key) })));
    U.cmtBox.replaceChildren(...COMMENT_STATES.map(p => optChip({ id: 'ordFc-' + p.key, label: p.label, n: oc && oc.cmt ? oc.cmt[p.key] : null, tip: p.tip,
      state: csvHas(Qn.cmt, p.key) ? 'in' : '', onpick: () => flip('cmt', p.key) })));
    U.trkBox.replaceChildren(...TRACK_STATES.map(p => optChip({ id: 'ordFt-' + p.key, label: p.label, n: oc && oc.trk ? oc.trk[p.key] : null, tip: p.tip,
      state: csvHas(Qn.trk, p.key) ? 'in' : '', onpick: () => h.setQ({ trk: csvHas(Qn.trk, p.key) ? csvList(Qn.trk).filter(x => x !== p.key).join(',') : csvList(Qn.trk).concat(p.key).join(',') }) })));
    U.min.value = Qn.min; U.max.value = Qn.max; U.older.value = Qn.older;
    U.olderNote.textContent = Qn.older ? '→ do dnia ' + olderToDate(Qn.older) : '';
    // edytor grup statusów
    const ov = loadOverrides();
    U.groupEditor.replaceChildren(...(M.statuses || []).map(s => {
      const cur = groupStatuses([s], ov)[0].key;
      const sel = el('select', { 'aria-label': 'Grupa statusu ' + s.name, title: 'Do której grupy należy status „' + s.name + '”', onchange: () => {
        const o = loadOverrides(); if (sel.value === 'auto') delete o[String(s.id)]; else o[String(s.id)] = sel.value; store(GROUPS_KEY, o); paintPanel();
      } }, el('option', { value: 'auto' }, 'automatycznie'), STATUS_GROUPS.map(g => el('option', { value: g.key, selected: ov[String(s.id)] === g.key }, g.label)));
      if (!ov[String(s.id)]) sel.value = 'auto';
      return el('label', { class: 'fx-grow' }, el('span', null, s.name), sel);
    }));
  }

  U.sync = () => {
    if (P.state === 'idle') loadPresets();   // raz na sesję listy: jedno małe zapytanie do D1 (bez Selly), nie blokuje listy
    paintSummary(); paintPanel(); paintManage();
    for (const x of secs) { const a = !!(x.active && x.active()); x.dot.hidden = !a; if (a && !x.seen) x.d.open = true; x.seen = a; }
  };
  U.mode = () => mode;
  U.presets = () => P.list;
  /** Skrót 1–9: włącz (albo wyłącz, gdy włączony) n-ty zapisany zestaw; false = brak takiego zestawu (lista jeszcze się wczytuje albo krótsza). */
  U.applyNth = i => { const x = P.list && P.list[i]; if (!x) { if (P.state === 'idle') loadPresets(); return false; } applySaved(x); return true; };
  U.FKEYS = FKEYS;
  return U;
}

// ─── Panel filtrów → „Produkty w zamówieniu” ───
// Zamówienia → panel filtrów → „Produkty w zamówieniu”: zamówienia ZAWIERAJĄCE wybrane produkty (dowolny z nich albo wszystkie naraz)
// i / lub NIEZAWIERAJĄCE wybranych produktów. Wybór z wyszukiwarki produktów (kopia produktów w panelu — bez zapytań do Selly).
// Prosty przypadek = jedno pole „Zawiera”; łączenie („wszystkie naraz”) pojawia się dopiero przy dwóch produktach, wykluczanie jest zwinięte.
/** h: { Q() → stan listy, setQ(patch), nameOf(id) → nazwa | '', remember(id, nazwa) }. Zwraca { node, sync() }. */
export function productFilter(h) {
  const pick = (key, p) => {
    h.remember(String(p.id), p.name || '');
    const patch = addProduct(h.Q(), key, p.id);
    if (patch === null) { flash('', 'W jednej liście może być najwyżej ' + MAX_PRODUCTS + ' produktów — usuń któryś, aby dodać kolejny.', 'error'); return; }
    if (Object.keys(patch).length) h.setQ(patch);
  };
  const chips = (key, ids) => ids.map(id => {
    const name = h.nameOf(id) || 'produkt #' + id;
    return el('span', { class: 'fx-chip' + (key === 'xprod' ? ' neg' : ''), 'data-pid': id },
      el('span', { class: 'fx-chip-t', title: name + ' (ID ' + id + ')' }, name),
      el('button', { type: 'button', class: 'fx-chip-x', title: 'Usuń produkt z filtra', 'aria-label': 'Usuń z filtra: ' + name, onclick: () => h.setQ(removeProduct(h.Q(), key, id)) }, '×'));
  });

  // produkty już wybrane (w „Zawiera” albo „Nie zawiera”) nie pojawiają się ponownie w wynikach wyszukiwania
  const chosen = () => { const Q = h.Q(); return new Set([...csvList(Q.prod), ...csvList(Q.xprod)].map(String)); };
  const inPick = productPicker({ id: 'ordProdSearch', placeholder: 'Szukaj produktu: nazwa, kod, EAN…',
    tip: 'Pokaż tylko zamówienia, w których jest wybrany produkt. Wpisz co najmniej 2 znaki nazwy, kodu lub EAN i wybierz produkt z listy. Możesz dodać kilka.', onPick: p => pick('prod', p), exclude: chosen });
  const outPick = productPicker({ id: 'ordXprodSearch', placeholder: 'Szukaj produktu do wykluczenia…',
    tip: 'Ukryj zamówienia, w których jest wybrany produkt. Wpisz co najmniej 2 znaki nazwy, kodu lub EAN i wybierz produkt z listy. Możesz dodać kilka.', onPick: p => pick('xprod', p), exclude: chosen });
  const inChips = el('div', { class: 'fx-chips fx-pchips', id: 'ordProdChips', role: 'group', 'aria-label': 'Zamówienie zawiera produkty' });
  const outChips = el('div', { class: 'fx-chips fx-pchips', id: 'ordXprodChips', role: 'group', 'aria-label': 'Zamówienie nie zawiera produktów' });
  const mode = (id, val, text, title) => el('button', { type: 'button', class: 'chip', id, 'aria-pressed': 'false', title, onclick: () => h.setQ({ pmode: val }) }, text);
  const modeAny = mode('ordProdModeAny', '', 'dowolny z nich', 'Zamówienie ma przynajmniej jeden z wybranych produktów (LUB)');
  const modeAll = mode('ordProdModeAll', 'all', 'wszystkie naraz', 'Zamówienie ma każdy z wybranych produktów jednocześnie (ORAZ)');
  const modeRow = el('div', { class: 'fx-row fx-pmode', id: 'ordProdMode', role: 'group', 'aria-label': 'Jak łączyć wybrane produkty', hidden: true },
    el('span', { class: 'muted small' }, 'Zamówienie ma mieć:'), modeAny, modeAll);
  const outCount = el('span', { class: 'fx-dot', hidden: true, title: 'Wykluczasz produkty' }, '●');
  const outBox = el('details', { class: 'fx-xprod', id: 'ordXprodBox' },
    el('summary', { class: 'tip', title: 'Ukryj zamówienia, w których jest któryś z wybranych produktów — np. „zawiera koronę, ale nie zawiera licencji”.' }, 'Nie zawiera (wyklucz produkty)', outCount),
    el('div', { class: 'fx-secbody' }, outPick.node, outChips));
  const node = el('div', { class: 'fx-prod', id: 'ordProdBox' },
    el('div', { class: 'muted small tip', title: 'Tylko zamówienia z wybranymi produktami. Liczą się pozycje zamówienia z kopii w panelu (te same co na liście).' }, 'Zawiera'),
    inPick.node, inChips, modeRow, outBox);

  let seenOut = false;
  function sync() {
    const Q = h.Q(), has = csvList(Q.prod), no = csvList(Q.xprod);
    inChips.replaceChildren(...chips('prod', has)); inChips.hidden = !has.length;
    outChips.replaceChildren(...chips('xprod', no)); outChips.hidden = !no.length;
    modeRow.hidden = has.length < 2;
    modeAny.setAttribute('aria-pressed', String(Q.pmode !== 'all')); modeAll.setAttribute('aria-pressed', String(Q.pmode === 'all'));
    outCount.hidden = !no.length;
    if (no.length && !seenOut) outBox.open = true;   // aktywne wykluczenie widać od razu (np. po otwarciu linku / zestawu)
    seenOut = !!no.length;
    for (const [pk, n, what] of [[inPick, has.length, 'zawiera'], [outPick, no.length, 'nie zawiera']]) {
      const full = n >= MAX_PRODUCTS;
      if (!pk.tip0) pk.tip0 = pk.input.title;
      pk.input.disabled = full;
      pk.input.title = full ? 'Lista „' + what + '” ma już ' + MAX_PRODUCTS + ' produktów (to limit) — usuń któryś, aby dodać kolejny.' : pk.tip0;
    }
  }
  return { node, sync };
}
