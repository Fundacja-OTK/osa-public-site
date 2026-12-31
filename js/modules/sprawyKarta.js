// Karta zwrotu / reklamacji (wzór: karta zamówienia): nagłówek z najważniejszym, „Następny krok” zależny od statusu, pozycje, edycja pól z podglądem zmian,
// dopisywanie zdarzeń (komentarz; w reklamacjach także list od reklamującego), historia zdarzeń (zwinięta), załączniki (tylko pobranie linkiem z Selly).
// Każdy zapis: podgląd serwera (dryRun) → zwykłe pola od razu, komentarz do historii (bez e-maila) też; status (Selly może wysłać e-mail), kwota, pozycje i list od klienta — jedno okno (saveOrAsk, lista QUICK
// w silniku) → native:save z opId (ponowienie nie zdubluje wpisu w historii). „Było → będzie” i wynik widać przy przycisku zapisu; usuwanie rekordu, pozycji i zdarzeń —
// tylko administrator, okno „niebezpieczne”, jedyny mechanizm native:delete (serwer i tak sprawdza uprawnienia i Strażnika Selly).
// Treść z Selly (dane klientów) wyłącznie przez el() / textContent.
import { el, flash, loadingBox, statusPill, changeList } from '../core/ui.js?v=e1beff35';
import { confirmDialog } from '../core/confirm.js?v=e1beff35';
import { api, ctx } from '../core/client.js?v=e1beff35';
import { go, addLeaveGuard } from '../core/router.js?v=e1beff35';
import { sellyCall, nativeErrTitle, saveOrAsk, SAVE_TIP } from './sellyNative.js?v=e1beff35';
import { sellyUrl } from './_placeholder.js?v=e1beff35';
import { caseTone, nextStep } from './sprawy.js?v=e1beff35';
import { itemAddBox, fileAddBox } from './sprawyDodaj.js?v=e1beff35';
import { sellyHasAll, HAS_ALL, sellyDrift, driftTable, putValues, lostNote, unsureNote, isUnsure, unsureBody } from './sellyNative.js?v=e1beff35';

let cur = null;   // { box, dirty() } — karta na ekranie (strażnik niezapisanych zmian)
addLeaveGuard(() => (cur && cur.box.isConnected && !cur.box.hidden && cur.dirty() ? 'Masz niezapisane zmiany na karcie. Opuścić bez zapisywania?' : null));
export function leave() { cur = null; }

const isAdmin = () => !!(ctx.boot && ctx.boot.isAdmin);
const newOpId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const shown = f => !f ? '' : f.type === 'select' || f.type === 'radio' ? (((f.options || []).find(o => o.value === f.value) || {}).text || '') : f.value;
const POS = /^produkt(_ilosc)?\[(\d{1,3})\]$/;
// Pola nowego wpisu, które wolno wypełnić z adresu (#/reklamacje/nowa?zamowienie_numer=…) — [nazwa pola Selly, dozwolony kształt]
const PREFILL = [['zamowienie_numer', /^[\w/.-]{1,40}$/]];

/**
 * Pokazuje kartę w `box`. cfg: konfiguracja sprawy (sprawy.js) + route, backHref(); part = numer albo 'nowa'; alive() = czy karta jest nadal aktualna.
 */
export function showCaseCard(box, cfg, part, query, alive) {
  const P = cfg.p, C = cfg.card || {}, isNew = part === 'nowa';
  const toolbar = (title, extra) => el('div', { class: 'page-toolbar' },
    el('div', { class: 'pt-title' }, el('a', { href: cfg.backHref(), id: P + 'Back', class: 'btn-secondary', title: 'Wraca do listy (to samo miejsce i filtry)' }, '← Lista'), el('h2', { id: P + 'CardTitle' }, title)),
    el('div', { class: 'pt-actions' }, ...(extra || [])));
  const msgBox = el('div', { id: P + 'Msg', role: 'status' });
  const say = (text, ok) => { msgBox.replaceChildren(el('div', { class: 'card ' + (ok ? 'nat-ok' : 'nat-err') }, text)); msgBox.scrollIntoView({ block: 'nearest' }); };
  const held = new Map();   // zapisy bez pewnego wyniku (zmiana → opId): ponowienie idzie z tym samym opId, także po odświeżeniu karty innym zapisem (bez drugiego wpisu w historii)
  cur = { box, dirty: () => false };
  box.replaceChildren(toolbar(isNew ? (cfg.create && cfg.create.title) || 'Nowy wpis' : C.title(part)), loadingBox('Pobieram kartę z Selly…', { variant: 'card' }));
  sellyCall({ op: 'read', screen: cfg.id, view: isNew ? 'new' : 'record', id: isNew ? undefined : part }).then(r => {
    if (!alive()) return;
    if (!r.ok) {
      box.replaceChildren(toolbar(C.title(part)), el('div', { class: 'card nat-err', id: P + 'CardErr', role: 'alert' }, el('p', null, el('strong', null, nativeErrTitle(r.code, 'Nie udało się pobrać karty z Selly'))),
        el('p', { class: 'muted' }, r.error || 'Nieznany błąd'),
        el('div', { class: 'nat-actions' }, el('button', { type: 'button', class: 'secondary', onclick: () => showCaseCard(box, cfg, part, query, alive), title: 'Pobiera kartę ponownie' }, '↻ Odśwież'))));
      return;
    }
    if (isNew) paintNew(r.data); else paint(r.data);
  });

  // ─── Karta ────────────────────────────────────────────────────────────
  /** keep: { fields, notes, seen } — wpisane i niezapisane (pola, komentarz, list) sprzed odświeżenia karty; wracają na swoje miejsce. */
  function paint(d, message, keep) {
    const F = n => d.fields.find(f => f.name === n);
    const orig = Object.fromEntries(d.fields.map(f => [f.name, f.value]));
    const status = shown(F('status_id')), st = F('status_id');
    const events = C.events || [];
    const sellyCard = sellyUrl('', '?a=' + cfg.recordRoute + '&id=' + encodeURIComponent(part));
    const admin = isAdmin() && !d.readOnly;
    const canEdit = !!d.canSave;

    // nagłówek
    const del = admin ? el('button', { type: 'button', class: 'secondary danger', id: P + 'Delete', disabled: d.del && d.del.available === false || null,
      title: d.del && d.del.available === false ? d.del.none : 'Usuwa cały wpis z Selly razem z historią (tylko administrator; najpierw okno z ostrzeżeniem)', onclick: () => removeRecord() }, 'Usuń…') : null;
    const head = toolbar([C.title(part), ' ', status ? statusPill(status, caseTone(status), cfg.statusLabel + ': ' + status) : null], [
      el('a', { href: sellyCard, target: '_blank', rel: 'noopener', class: 'btn-secondary', title: 'Pełna karta w Selly w nowej karcie (wysyłka e-maila, wgrywanie załączników)' }, '↗ Selly'), del]);

    // najważniejsze dane
    const orderNr = (F('zamowienie_numer') || {}).value || '';
    const orderA = orderNr ? el('a', { href: '#/zamowienia?q=' + encodeURIComponent(orderNr), id: P + 'Order', title: 'Otwiera zamówienie w panelu OSA' }, orderNr) : null;
    if (orderNr) api('orders:resolve', { q: orderNr }).then(x => { if (x && x.found && /^\d{1,12}$/.test(String(x.id)) && orderA) orderA.href = '#/zamowienia/' + x.id; }).catch(() => {});
    const uid = (F('user_id') || {}).value || '';
    // „Id użytkownika” w Selly to konto (clients.user_id), a #/klienci/<id> to numer klienta (client_id) — różne numery, więc bez linku (mógłby otworzyć inną osobę)
    const clientA = /^\d{1,12}$/.test(uid) && uid !== '0' ? el('span', { id: P + 'Account', class: 'tip', title: 'Numer konta w sklepie („Id użytkownika” w Selly). To nie jest numer klienta w panelu — klienta otworzysz z listy albo z zamówienia.' }, 'konto nr ' + uid) : null;
    const posCount = d.fields.filter(f => /^produkt\[\d{1,3}\]$/.test(f.name)).length;
    const facts = C.facts(F, { orderA, clientA, shown, posCount }).filter(x => x && x[1] != null && x[1] !== '');
    const summary = el('div', { class: 'card cs-head', id: P + 'Head' }, el('dl', { class: 'ord-dl' }, facts.flatMap(([k, v, tip]) => [el('dt', { class: tip ? 'tip' : null, title: tip || null }, k), el('dd', null, v)])),
      d.warn ? el('p', { class: 'muted small' }, d.warn) : null);

    // następny krok
    const step = nextStep(cfg.steps, status);
    const target = step && step.to && st ? (st.options || []).find(o => step.to.test(normText(o.text))) : null;
    const next = step ? el('div', { class: 'card cs-next', id: P + 'StepBox' }, el('h3', null, 'Następny krok'), el('p', null, step.text),
      target && canEdit && st.editable ? el('div', { class: 'nat-actions' }, el('button', { type: 'button', class: 'primary', id: P + 'Step', title: 'Zmienia status na „' + target.text + '” — najpierw pokażemy podgląd (skrót: G)',
        onclick: () => saveFlow({ status_id: target.value }, 'Zmienić status?') }, 'Ustaw: ' + target.text + '…')) : null) : null;

    // pozycje (zwroty): z pól formularza produkt[n] / produkt_ilosc[n] albo z tabeli karty
    const tIdx = re => d.tables.findIndex(t => t.headers.some(h => re.test(h)));
    const posT = tIdx(/Nazwa produktu/i), evT = tIdx(/Opis zdarzenia/i);
    const rowDel = (t, r) => admin ? (d.rowDel || []).find(x => x.t === t && x.r === r) : null;
    const delBtn = (t, r, what, label) => { const x = rowDel(t, r); return x ? el('button', { type: 'button', class: 'secondary small danger', 'data-rowdel': x.id, title: 'Usuwa ' + what + ' z Selly (tylko administrator; najpierw okno z ostrzeżeniem)', onclick: () => removeRow(x.id, what, label) }, 'Usuń') : null; };
    const positions = posT >= 0 ? el('div', { class: 'card', id: P + 'Items' }, el('h3', null, 'Pozycje (' + d.tables[posT].rows.length + ')'),
      el('div', { class: 'table-wrap' }, el('table', { class: 'lv-cards cs-table' },
        el('thead', null, el('tr', null, d.tables[posT].headers.map(h => el('th', { title: h }, h)), admin && (d.rowDel || []).some(x => x.t === posT) ? el('th', { title: 'Usuwa pozycję w Selly (administrator)' }, '') : null)),
        el('tbody', null, d.tables[posT].rows.map((row, ri) => el('tr', null, row.map((c, ci) => el('td', { 'data-label': d.tables[posT].headers[ci] || '' }, c)),
          admin && (d.rowDel || []).some(x => x.t === posT) ? el('td', null, delBtn(posT, ri, 'pozycję', row[1] || row[0])) : null)))))) : null;

    // dodawanie pozycji (zwrot) i załącznika — Worker returns:itemAdd / returns:fileAdd (podgląd → potwierdzenie → zapis; bez e-maila do klienta)
    const refresh = () => { if (cfg.invalidate) cfg.invalidate(); reload(); };
    const addItem = C.addItem && canEdit ? itemAddBox({ P, screen: cfg.id, id: part, positions: d.fields.filter(f => /^produkt\[\d{1,3}\]$/.test(f.name)).length, write: C.write, done: refresh }) : null;
    if (addItem && positions) positions.append(addItem);
    const addItemCard = addItem && !positions ? el('div', { class: 'card', id: P + 'Items' }, el('h3', null, 'Pozycje'), addItem) : null;

    // edycja pól
    const editable = d.fields.filter(f => f.editable && !events.includes(f.name) && !(C.hide || []).includes(f.name));
    const posF = editable.filter(f => POS.test(f.name)), plain = editable.filter(f => !POS.test(f.name));
    const basic = plain.filter(f => !(C.advanced || []).includes(f.name)), adv = plain.filter(f => (C.advanced || []).includes(f.name));
    const lab = f => (C.labels && C.labels[f.name]) || posLabel(f.name) || f.label || f.name;
    const ctl = f => {
      const a = { 'data-field': f.name, id: P + 'C_' + f.name, title: (C.tips && C.tips[f.name]) || lab(f) };
      if (f.type === 'checkbox') return el('input', { ...a, type: 'checkbox', 'data-on': f.onValue || 'on', checked: f.value !== '' || null });
      if (f.type === 'select' || f.type === 'radio') return el('select', a, (f.options || []).map(o => el('option', { value: o.value, selected: o.value === f.value || null }, o.text)));
      if (f.type === 'textarea') return el('textarea', { ...a, rows: 3 }, f.value);
      return el('input', { ...a, type: 'text', value: f.value, inputmode: /ilosc|kwota/.test(f.name) ? 'decimal' : null });
    };
    const fieldEl = f => el('label', { class: 'nat-field' + (f.type === 'checkbox' ? ' nat-check' : '') },
      el('span', { class: 'nat-lbl' + (C.tips && C.tips[f.name] ? ' tip' : ''), title: (C.tips && C.tips[f.name]) || null }, lab(f) + (f.danger ? ' ⚠' : '')), ctl(f));
    const save = el('button', { type: 'button', class: 'primary', id: P + 'Save', disabled: true, title: 'Najpierw zmień któreś pole' }, 'Zapisz w Selly');
    const chgs = changeList(P + 'Chgs'), text = (f, v) => (f.type === 'checkbox' ? (v ? 'tak' : 'nie') : f.type === 'select' || f.type === 'radio' ? ((f.options || []).find(o => o.value === v) || {}).text || v : v);
    /** Wynik przy miejscu, z którego poszedł zapis (message.at), zamiast u góry karty. */
    const spot = at => el('div', { id: P + at + 'Msg', class: message && message.at === at ? (message.ok ? 'nat-ok' : 'nat-err') : null, role: 'status', hidden: !(message && message.at === at) }, message && message.at === at ? message.text : '');
    const collect = form => {
      const ch = {};
      for (const i of form.querySelectorAll('[data-field]')) { const v = i.type === 'checkbox' ? (i.checked ? i.dataset.on : '') : i.value; if (v !== orig[i.dataset.field]) ch[i.dataset.field] = v; }
      return ch;
    };
    const editForm = canEdit && editable.length ? el('div', { class: 'card', id: P + 'Edit' }, el('h3', null, 'Zmień dane'),
      el('p', { class: 'muted' }, 'Zapisujemy tylko zmienione pola. Zapytamy przy zmianie statusu, kwoty albo pozycji. E-mail do klienta z panelu nie wychodzi' + (C.mailNote ? ' (' + C.mailNote + ')' : '') + '.'),
      basic.length ? el('div', { class: 'nat-form' }, basic.map(fieldEl)) : null,
      adv.length ? el('details', { class: 'nat-opts', id: P + 'Adv' }, el('summary', { title: 'Pola zmieniane rzadziej — rozwiń, aby je edytować' }, C.advancedTitle || 'Więcej pól'), el('div', { class: 'nat-form' }, adv.map(fieldEl))) : null,
      posF.length ? el('details', { class: 'nat-opts', id: P + 'PosEdit' }, el('summary', { title: 'Nazwa i ilość istniejących pozycji zwrotu oraz kwota — zmiana kwoty pokaże okno ostrzegawcze' }, 'Zmień pozycje'),
        el('div', { class: 'nat-form cs-pos' }, posF.map(fieldEl))) : null,
      chgs.node, el('div', { class: 'nat-actions' }, save), spot('Edit')) : null;
    if (editForm) {
      const sync = () => { const ch = Object.entries(collect(editForm)); save.disabled = !ch.length; save.title = ch.length ? SAVE_TIP : 'Najpierw zmień któreś pole'; chgs.set(ch.map(([n, v]) => ({ label: lab(F(n)), before: text(F(n), orig[n]), after: text(F(n), v) }))); };
      editForm.addEventListener('input', sync); editForm.addEventListener('change', sync);
      save.addEventListener('click', () => saveFlow(collect(editForm), 'Zapisać zmiany w Selly?', 'Edit'));
      editForm.addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.isComposing && ev.target.matches('input[type="text"]')) { ev.preventDefault(); if (!save.disabled) save.click(); } });
    }

    // dopisywanie zdarzeń
    const evF = F('komentarz_mail');
    const evText = evF && evF.editable ? el('textarea', { id: P + 'Evt', rows: 2, maxlength: 2000, placeholder: 'np. Paczka odebrana, towar bez uszkodzeń', 'aria-label': 'Komentarz do historii',
      title: 'Wpis trafi do historii zdarzeń jako „komentarz bez wysyłania listu” — klient nie dostaje e-maila (skrót: M)' }) : null;
    const letter = C.letter && F(C.letter.check) && F(C.letter.check).editable ? C.letter : null;
    const evBox = evText || letter ? el('div', { class: 'card', id: P + 'Events' }, el('h3', null, 'Dopisz do historii'),
      evText ? [el('label', { class: 'nat-field' }, el('span', { class: 'nat-lbl tip', title: 'Notatka dla obsługi zapisana w historii zdarzeń w Selly; nic nie jest wysyłane do klienta' }, 'Komentarz (bez e-maila do klienta)'), evText),
        el('div', { class: 'nat-actions' }, el('button', { type: 'button', class: 'secondary', id: P + 'EvtAdd', title: 'Od razu dopisuje komentarz do historii w Selly — klient nie dostaje e-maila',
          onclick: () => { const v = evText.value.trim(); if (!v) { evText.focus(); return; } saveFlow({ komentarz_mail: v }, 'Dopisać komentarz do historii?', 'Evt'); } }, 'Dopisz komentarz')), spot('Evt')] : null,
      letter ? letterBox(F, letter) : null) : null;

    // historia (zwinięta), załączniki
    const evRows = evT >= 0 ? d.tables[evT].rows : [];
    const history = evT >= 0 ? el('details', { class: 'card nat-opts', id: P + 'Hist', open: C.histOpen || null }, el('summary', { id: P + 'HistSum', title: 'Pokaż lub ukryj historię zdarzeń (skrót: H)' }, 'Historia zdarzeń (' + evRows.length + ')'),
      el('div', { class: 'table-wrap' }, el('table', { class: 'lv-cards cs-table', id: P + 'HistTable' },
        el('thead', null, el('tr', null, d.tables[evT].headers.map(h => el('th', { title: h === 'Wysłano list' ? 'Czy Selly wysłało przy tym e-mail do klienta' : h, class: h === 'Wysłano list' ? 'tip' : null }, h)), admin && (d.rowDel || []).some(x => x.t === evT) ? el('th', { title: 'Usuwa wpis z historii w Selly (administrator)' }, '') : null)),
        el('tbody', null, evRows.slice().reverse().map((row, k) => { const ri = evRows.length - 1 - k; return el('tr', null, row.map((c, ci) => el('td', { 'data-label': d.tables[evT].headers[ci] || '' }, c)),
          admin && (d.rowDel || []).some(x => x.t === evT) ? el('td', null, delBtn(evT, ri, 'wpis z historii', row[2] || row[0])) : null); }))))) : null;
    const files = d.files || [];
    const att = C.files ? el('div', { class: 'card', id: P + 'Files' }, el('h3', null, 'Załączniki' + (files.length ? ' (' + files.length + ')' : '')),
      files.length ? el('ul', { class: 'cs-files' }, files.filter(f => /^https:\/\//.test(f.href)).map(f => el('li', null, el('a', { href: f.href, target: '_blank', rel: 'noopener noreferrer', title: 'Otwiera plik z Selly w nowej karcie (wymaga zalogowania do Selly w tej przeglądarce)' }, f.text + ' ↗'))))
        : el('p', { class: 'muted' }, 'Selly nie pokazuje załączników na tej karcie.'),
      C.attach && canEdit ? fileAddBox({ P, screen: cfg.id, id: part, write: C.write, done: refresh }) : null,
      C.upload && !C.attach ? el('p', { class: 'muted small' }, 'Dodawanie plików — w ', el('a', { href: sellyCard, target: '_blank', rel: 'noopener', title: 'Wgrywanie plików zostaje w Selly (panel ich nie wysyła)' }, 'pełnej karcie Selly ↗'), '.') : null) : null;

    const other = C.info ? C.info(F).filter(x => x && x[1]) : [];
    const infoBox = other.length ? el('details', { class: 'card nat-opts', id: P + 'Info' }, el('summary', { title: 'Pozostałe dane z karty Selly (tylko do odczytu)' }, 'Pozostałe dane'),
      el('dl', { class: 'ord-dl' }, other.flatMap(([k, v]) => [el('dt', null, k), el('dd', null, v)]))) : null;

    box.replaceChildren(head, msgBox, summary, next, positions || addItemCard, editForm, evBox, history, att, infoBox,
      !canEdit ? el('div', { class: 'card nat-err', id: P + 'NoSave' }, 'Formularz w Selly wygląda inaczej niż oczekiwano albo nie masz prawa zmian — edycja wyłączona. Użyj Selly.') : null);
    if (message && message.at && box.querySelector('#' + P + message.at + 'Msg')) {   // fokus wraca do pola, z którego poszedł zapis; karta zostaje w tym samym miejscu
      const f = message.focus && box.querySelector('[id="' + message.focus + '"]'); if (f) { const det = f.closest('details'); if (det) det.open = true; f.focus({ preventScroll: true }); }
      box.querySelector('#' + P + message.at + 'Msg').scrollIntoView({ block: 'nearest' });
    } else if (message) say(message.text, message.ok);
    const notes = () => [...box.querySelectorAll('#' + P + 'Evt, #' + P + 'LetDate, #' + P + 'LetBody')];
    /** Wpisane i jeszcze niezapisane: pola karty oraz treść komentarza / listu. */
    const typed = () => ({ fields: editForm ? collect(editForm) : {}, notes: Object.fromEntries(notes().filter(i => i.value.trim()).map(i => [i.id, i.value])), seen: orig });
    cur = { box, dirty: () => { const t = typed(); return Object.keys(t.fields).length + Object.keys(t.notes).length > 0; }, typed };
    if (keep) restore(keep);

    function restore(k) {
      if (k.conflict && sellyHasAll(d.fields, k.fields) && !Object.keys(k.notes).length) { say(HAS_ALL, true); return; }
      const lost = [], names = Object.keys(k.fields);
      // pozycje mają numery kolejne — po usunięciu wiersza pod tym numerem może być inna pozycja, więc jej wartości nie wstawiamy w ciemno
      const moved = names.filter(n => POS.test(n) && (!F(n) || F(n).value !== k.seen[n]));
      const ok = Object.fromEntries(names.filter(n => !moved.includes(n)).map(n => [n, k.fields[n]]));
      if (editForm) lost.push(...putValues(editForm, ok)); else lost.push(...Object.keys(ok));
      for (const [id, v] of Object.entries(k.notes)) { const i = box.querySelector('#' + id); if (i) { i.value = v; const det = i.closest('details'); if (det) det.open = true; } }
      const rows = sellyDrift(k.seen, d.fields, k.fields).filter(r => k.conflict || r.mine != null), gone = lost.concat(moved);
      if (!rows.length && !gone.length) return;
      const first = msgBox.firstElementChild;
      (first || msgBox).append(el('div', null, rows.length ? [el('p', null, 'W Selly zmieniło się w międzyczasie (Twoje zmiany zostały w formularzu — porównaj, zanim zapiszesz):'), driftTable(rows, lab)] : null, lostNote(gone, k.fields, n => lab2(n))));
    }

    // ─── zapis z podglądem ───
    let busy = false;
    async function saveFlow(changes, title, at) {   // at: gdzie pokazać wynik ('Edit' | 'Evt'; bez tego u góry karty)
      if (busy || !Object.keys(changes).length) return;
      busy = true;
      try { await saveNow(changes, title, at); } finally { busy = false; }
    }
    async function saveNow(changes, title, at) {
      const a = document.activeElement, focus = a && box.contains(a) ? a.id : '';
      const tell = (t, ok) => { const s = at && box.querySelector('#' + P + at + 'Msg'); if (!s) { say(t, ok); return; } s.className = ok ? 'nat-ok' : 'nat-err'; s.hidden = false; s.textContent = t; s.scrollIntoView({ block: 'nearest' }); };
      const print = JSON.stringify(changes);
      const expect = Object.fromEntries(Object.keys(changes).filter(k => Object.prototype.hasOwnProperty.call(orig, k)).map(k => [k, orig[k]]));
      const pre = await sellyCall({ op: 'save', screen: cfg.id, id: part, changes, expect, dryRun: true });
      if (!alive()) return;
      if (!pre.ok) { if (pre.code === 'conflict') conflict(); else tell(pre.error || 'Nie udało się przygotować zapisu.'); return; }
      if (!pre.data.diff.length) { tell('Bez zmian — wartości są już takie w Selly.', true); return; }
      let opId = held.get(print) || newOpId();
      let dlgFail = null;   // okno otwarte: błąd zostaje w oknie, bez okna — przy przycisku
      return saveOrAsk(pre, go => { confirmDialog({ id: P + 'Confirm', title, danger: !!pre.data.danger, confirmLabel: 'Zapisz w Selly', focus: 'cancel', write: C.write || null,
        body: el('div', null, el('p', null, 'Do Selly trafi:'), diffTable(pre.data.diff, lab2), pre.data.danger ? el('p', null, el('strong', null, 'Zmieniasz pole wysokiego ryzyka (kwota) — sprawdź wartość.')) : null,
          pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null),
        onConfirm: ({ close, fail }) => { dlgFail = fail; return go(close); } }); },
        async (extra, close) => {
          const r = await sellyCall({ op: 'save', screen: cfg.id, id: part, changes, expect, opId, ...extra });
          if (!r.ok && (isUnsure(r) || r.code === 'pending' || unsureNote(r))) held.set(print, opId); else held.delete(print);
          if (!r.ok && r.code === 'conflict') { close(); conflict(); return; }
          if (!r.ok) { if (r.code === 'not_saved') opId = newOpId(); (dlgFail || tell)((r.error || 'Zapis nie powiódł się.') + unsureNote(r)); return; }
          close();
          if (cfg.invalidate) cfg.invalidate();
          if (!alive()) return;
          const bad = r.data.verified === false ? r.data.mismatches || [] : [];
          return reload({ at, focus, ok: r.data.verified !== false, text: r.data.verified === false ? 'Selly przyjęło zapis, ale nie potwierdziło pól: ' + bad.map(lab2).join(', ') + '. Sprawdź kartę.' : 'Zapisano w Selly i sprawdzono.' }, () => {
            // zostaje na karcie to, czego ten zapis nie objął (np. komentarz przy zmianie statusu) albo czego Selly nie potwierdziło
            const t = typed(), saved = Object.values(changes);
            return { fields: Object.fromEntries(Object.entries(t.fields).filter(([n, v]) => bad.includes(n) || v !== changes[n])), notes: Object.fromEntries(Object.entries(t.notes).filter(([, v]) => !saved.includes(v.trim()))),
              seen: { ...orig, ...Object.fromEntries(Object.entries(changes).filter(([n]) => !bad.includes(n))) } };
          });
        });
    }
    /** Konflikt: nic nie zapisano; karta pokazuje aktualny stan z Selly i różnice, a wpisane wartości zostają (następny zapis znowu przez podgląd). */
    function conflict() { reload({ ok: false, text: 'Nic nie zapisano: karta zmieniła się w Selly po otwarciu. Pokazujemy aktualne dane.' }, () => ({ ...typed(), conflict: true })); }
    async function removeRecord() {
      const pre = await sellyCall({ op: 'delete', screen: cfg.id, id: part, dryRun: true });
      if (!alive()) return;
      if (!pre.ok) { say(pre.error || 'Nie udało się przygotować usunięcia.'); return; }
      confirmDialog({ id: P + 'DelConfirm', title: C.removeTitle || 'Usunąć wpis?', danger: true, confirmLabel: 'Usuń z Selly', focus: 'cancel',
        body: el('div', null, el('p', null, C.title(part) + ' zostanie usunięty z Selly.'), pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null, el('p', null, el('strong', null, 'Tego nie można cofnąć.'))),
        onConfirm: async ({ close, fail }) => {
          const r = await sellyCall({ op: 'delete', screen: cfg.id, id: part });
          if (!r.ok) { fail(r.error || 'Usuwanie nie powiodło się.'); return; }
          close(); cur = { box, dirty: () => false }; if (cfg.invalidate) cfg.invalidate(); go(cfg.route);
        } });
    }
    async function removeRow(itemId, what, label) {
      const pre = await sellyCall({ op: 'delete', screen: cfg.id, id: part, itemId, dryRun: true });
      if (!alive()) return;
      if (!pre.ok) { say(pre.error || 'Nie udało się przygotować usunięcia.'); return; }
      confirmDialog({ id: P + 'RowDelConfirm', title: 'Usunąć ' + what + '?', danger: true, confirmLabel: 'Usuń z Selly', focus: 'cancel',
        body: el('div', null, el('p', null, 'Usuniesz ' + what + ': ', el('strong', null, String(label || '').slice(0, 200)), '.'), pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null, el('p', null, el('strong', null, 'Tego nie można cofnąć.'))),
        onConfirm: async ({ close, fail }) => {
          const r = await sellyCall({ op: 'delete', screen: cfg.id, id: part, itemId });
          if (!r.ok) { fail(r.error || 'Usuwanie nie powiodło się.'); return; }
          close(); if (cfg.invalidate) cfg.invalidate(); reload({ ok: true, text: 'Usunięto w Selly i sprawdzono.' });
        } });
    }
    function letterBox(Fx, L) {
      const chk = Fx(L.check), date = Fx(L.date), body = Fx(L.body);
      const dateI = date && date.editable ? el('input', { type: 'text', id: P + 'LetDate', placeholder: 'np. 2026-12-01', title: 'Kiedy list wpłynął (tekst jak w Selly)', 'aria-label': 'Data otrzymania listu' }) : null;
      const bodyI = body && body.editable ? el('textarea', { id: P + 'LetBody', rows: 3, maxlength: 4000, title: 'Treść listu, który klient przysłał poza Selly — trafi do historii (nic nie jest wysyłane)', 'aria-label': 'Treść listu' }) : null;
      return el('details', { class: 'nat-opts', id: P + 'Letter' }, el('summary', { title: 'Wpisz do historii korespondencję, którą klient przysłał poza Selly (np. e-mail, list) — nic nie jest wysyłane' }, 'List od reklamującego'),
        el('div', { class: 'nat-form' }, dateI ? el('label', { class: 'nat-field' }, el('span', { class: 'nat-lbl' }, 'Data otrzymania'), dateI) : null,
          bodyI ? el('label', { class: 'nat-field' }, el('span', { class: 'nat-lbl' }, 'Treść listu'), bodyI) : null),
        el('div', { class: 'nat-actions' }, el('button', { type: 'button', class: 'secondary', id: P + 'LetAdd', title: 'Pokaże podgląd wpisu, potem dopisze go w Selly',
          onclick: () => { if (!bodyI || !bodyI.value.trim()) { if (bodyI) bodyI.focus(); return; } const ch = { [L.check]: chk.onValue || 'on', [L.body]: bodyI.value.trim() }; if (dateI && dateI.value.trim()) ch[L.date] = dateI.value.trim(); saveFlow(ch, 'Dopisać list do historii?'); } }, 'Dopisz list…')));
    }
    function lab2(name) { const f = F(name); return f ? lab(f) : name; }
  }
  /** Karta od nowa z Selly; wpisane i niezapisane wartości zostają (left() — co przenieść, domyślnie wszystko). Gdy odczyt się nie uda, karta zostaje bez zmian. */
  function reload(message, left) {
    return sellyCall({ op: 'read', screen: cfg.id, view: 'record', id: part }).then(r => {
      if (!alive()) return;
      if (!r.ok) { say((message ? message.text + ' ' : '') + (r.error || 'Nie udało się odświeżyć karty.')); return; }
      paint(r.data, message, left ? left() : cur && cur.typed ? cur.typed() : null);
    });
  }

  // ─── Nowy wpis (reklamacja): pusty formularz z Selly → podgląd → native:create z opId ───
  function paintNew(d) {
    const lab = f => (C.labels && C.labels[f.name]) || f.label || f.name;
    const fields = d.fields.filter(f => f.editable && !(C.events || []).includes(f.name));
    const req = d.required || [];
    const ctl = f => {
      const a = { 'data-field': f.name, id: P + 'N_' + f.name, title: (C.tips && C.tips[f.name]) || lab(f), required: req.includes(f.name) || null };
      if (f.type === 'select' || f.type === 'radio') return el('select', a, (f.options || []).map(o => el('option', { value: o.value, selected: o.value === f.value || null }, o.text)));
      if (f.type === 'textarea') return el('textarea', { ...a, rows: 3 }, f.value);
      if (f.type === 'checkbox') return null;
      return el('input', { ...a, type: 'text', value: f.value });
    };
    const form = el('div', { class: 'nat-form' }, fields.filter(f => f.type !== 'checkbox').map(f => el('label', { class: 'nat-field' }, el('span', { class: 'nat-lbl' }, lab(f) + (req.includes(f.name) ? ' *' : '')), ctl(f))));
    const orig = Object.fromEntries(fields.map(f => [f.name, f.value]));
    // wypełnienie z adresu (np. „Zgłoś reklamację…” z karty zamówienia): tylko pola z allowlisty, tylko puste pola tekstowe, wartość w bezpiecznym kształcie;
    // trafia do podglądu jak wpisana ręcznie (serwer i tak waliduje)
    for (const [name, re] of PREFILL) {
      const v = query && typeof query.get === 'function' ? String(query.get(name) || '').trim() : '';
      const i = v && re.test(v) ? form.querySelector('input[type="text"][data-field="' + name + '"]') : null;
      if (i && !i.value) i.value = v;
    }
    orderFill(form);
    const collect = () => { const v = {}; for (const i of form.querySelectorAll('[data-field]')) if (i.value !== orig[i.dataset.field]) v[i.dataset.field] = i.value; return v; };
    const add = el('button', { type: 'button', class: 'primary', id: P + 'Create', title: 'Od razu dodaje wpis w Selly (bez e-maila do klienta; Enter w polu też). Zapytamy tylko, gdy zmienisz status.', onclick: async () => {
      const values = collect(), miss = req.find(n => !String((form.querySelector('[data-field="' + n + '"]') || {}).value || '').trim());
      if (miss) { say('Uzupełnij pole: ' + lab(fields.find(f => f.name === miss) || { name: miss }) + '.'); form.querySelector('[data-field="' + miss + '"]').focus(); return; }
      add.disabled = true;
      try { await create(values); } finally { add.disabled = false; }
    } }, 'Dodaj w Selly');
    async function create(values) {
      let dlgFail = null;
      const pre = await sellyCall({ op: 'create', screen: cfg.id, values, dryRun: true });
      if (!alive()) return;
      if (!pre.ok) { say(pre.error || 'Nie udało się przygotować dodawania.'); return; }
      return saveOrAsk(pre, go => { confirmDialog({ id: P + 'CreateConfirm', title: (cfg.create && cfg.create.title ? cfg.create.title : 'Dodać') + ' — wysłać do Selly?', confirmLabel: 'Dodaj w Selly', focus: 'cancel', write: C.write || null,
        body: el('div', null, el('p', null, 'Do Selly trafi:'), diffTable(pre.data.diff, n => { const f = fields.find(x => x.name === n); return f ? lab(f) : n; }), pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null),
        onConfirm: ({ close, fail }) => { dlgFail = fail; return go(close); } }); }, run);
      async function run(extra, close) {
          const r = await sellyCall({ op: 'create', screen: cfg.id, values, opId: newOpId(), ...extra });
          if (isUnsure(r)) { close(); dlgFail = null; say(unsureBody('create', r, () => run(extra, () => {}), sellyUrl('', '?a=' + cfg.a))); return; }
          if (!r.ok || (r.data && r.data.failed)) { (dlgFail || say)((r.ok ? ((r.data.notices || []).find(n => n.kind === 'error') || {}).text : r.error) || 'Selly odrzuciło dane.'); return; }
          close(); cur = { box, dirty: () => false }; if (cfg.invalidate) cfg.invalidate(); flash('', 'Dodano w Selly' + (values.produkt ? ': ' + values.produkt : '')); go(cfg.route);
      }
    }
    form.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter' || ev.isComposing || !ev.target.matches('input[type="text"]')) return;
      ev.preventDefault();
      if (ev.target.dataset.field === PREFILL[0][0]) { ev.target.dispatchEvent(new Event('change', { bubbles: true })); return; }   // numer zamówienia: Enter wczytuje jego pozycje
      if (!add.disabled) add.click();
    });
    box.replaceChildren(toolbar((cfg.create && cfg.create.title) || 'Nowy wpis'), msgBox,
      el('div', { class: 'card', id: P + 'NewForm' }, el('p', { class: 'muted' }, 'Wypełnij pola (z gwiazdką — wymagane). E-mail do klienta nie wychodzi.'), form,
        el('div', { class: 'nat-actions' }, d.canSave ? add : el('span', { class: 'muted' }, 'Formularz w Selly wygląda inaczej niż oczekiwano — dodaj wpis w Selly.'))));
    cur = { box, dirty: () => Object.keys(collect()).length > 0 };
  }
}

const orderItemName = p => {
  const v = p.variant_features, feat = v == null || v === '' ? '' : typeof v === 'object' ? Object.values(v).filter(x => x != null && typeof x !== 'object' && x !== '').join(', ') : String(v);
  return (String(p.name || '').trim() + (feat ? ' (' + feat + ')' : '')).slice(0, 200);
};

/**
 * Nowa reklamacja z numerem zamówienia (np. „Zgłoś reklamację…” z karty): wybór pozycji zamówienia wypełnia „Produkt”, a numer klienta — „Id użytkownika”.
 * Dane z kopii panelu (orders:resolve → orders:get live:false — bez zapytań do Selly); nic nie trafia do adresu. Wpisanego ręcznie nie nadpisujemy;
 * brak prawa do zamówień / nieznany numer = formularz zostaje jak dotąd (pola do wpisania ręcznie).
 */
function orderFill(form) {
  const field = n => form.querySelector('[data-field="' + n + '"]');
  const nrI = field('zamowienie_numer'), prodI = field('produkt'), userI = field('user_id');
  if (!nrI || !prodI) return;
  const auto = new Map();   // pole → wartość wpisana przez nas (tylko ją wolno zastąpić / wyczyścić po zmianie numeru)
  const put = (i, v) => { if (i && (!i.value || i.value === auto.get(i))) { i.value = v; auto.set(i, v); } };
  let seq = 0, box = null;
  const load = async () => {
    const my = ++seq, nr = nrI.value.trim();
    if (box) { box.remove(); box = null; }
    put(prodI, ''); put(userI, '');
    if (!PREFILL[0][1].test(nr)) return;
    let o;
    try {
      const x = await api('orders:resolve', { q: nr });
      if (!x || !x.found) return;
      o = ((await api('orders:get', { id: String(x.id), live: false, events: false })) || {}).order;
    } catch (e) { return; }
    if (!o || my !== seq || !form.isConnected) return;
    const uid = String(o.user_id == null ? '' : o.user_id);
    if (/^[1-9]\d{0,11}$/.test(uid)) put(userI, uid);
    const names = [...new Set((o.products || []).map(orderItemName).filter(Boolean))];
    if (!names.length) return;
    if (names.length === 1) put(prodI, names[0]);
    const sel = el('select', { id: 'csOrderItem', title: 'Pozycje zamówienia ' + (o.order_number || nr) + ' — wybrana wypełnia pole „Produkt”', onchange: () => { if (sel.value !== '') { prodI.value = names[Number(sel.value)]; auto.set(prodI, prodI.value); } } },
      el('option', { value: '' }, '— wybierz pozycję —'), names.map((n, k) => el('option', { value: String(k), selected: n === prodI.value || null }, n)));
    box = el('label', { class: 'nat-field' }, el('span', { class: 'nat-lbl tip', title: 'Pozycje z zamówienia ' + (o.order_number || nr) + ' (z kopii panelu)' }, 'Pozycja z zamówienia'), sel);
    form.prepend(box);
  };
  nrI.addEventListener('change', load);
  if (nrI.value.trim()) load();
}

const normText = s => String(s || '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Pozycja zwrotu: produkt[n] / produkt_ilosc[n] → „Pozycja n — produkt / ilość”. */
export function posLabel(name) {
  const m = POS.exec(name || '');
  return m ? 'Pozycja ' + m[2] + ' — ' + (m[1] ? 'ilość' : 'produkt') : null;
}
function diffTable(diff, labelOf) {
  return el('table', { id: 'csDiff' }, el('thead', null, el('tr', null, el('th', null, 'Pole'), el('th', null, 'Było'), el('th', null, 'Będzie'))),
    el('tbody', null, diff.map(x => el('tr', { class: x.danger ? 'cs-danger' : null }, el('td', null, labelOf(x.name) || x.label), el('td', { class: 'nat-before' }, x.beforeText || x.before || '—'),
      el('td', null, el('strong', null, x.afterText || x.after || '—'))))));
}
