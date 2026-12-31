// Klienci — dodatki karty przez natywne ekrany Selly (P6; shared/native/klienci.js, sesja Selly zalogowanego użytkownika):
// status i data notatki (`klient-notatka`), rabaty wg producentów (`klient-rabaty-prod`, zmiana procentu istniejącego rabatu),
// producenci zablokowani (`klient-producenci`, zmiana listy), ekrany „Notatki klientów” (`klienci-notatki`) i „Uprawnienia subkont”
// (`subkonta-uprawnienia`). Każdy zapis: tylko zmienione pola z allowlisty → podgląd (dryRun) → potwierdzenie → zapis → weryfikacja.
// Rabaty: dodawanie (podgląd → potwierdzenie) i usuwanie (tylko administrator, tylko przycisk pokazany przez Selly). Treść z Selly tylko przez el() / textContent.
import { el, flash, sellyLink } from '../core/ui.js?v=56c844f7';
import { confirmDialog } from '../core/confirm.js?v=56c844f7';
import { sellyCall, createNative, restoreForm, AGAIN_CONFLICT, AGAIN_UNSURE, unsureNote, saveOrAsk, SAVE_TIP, changeList, isUnsure, unsureBody } from './sellyNative.js?v=56c844f7';
import { guardForm } from '../core/dirty.js?v=56c844f7';
import { ctx, api } from '../core/client.js?v=56c844f7';
import { lazyFold } from './klienciExtra.js?v=56c844f7';
import { nativeMargin } from './klienciForm.js?v=56c844f7';

const shown = f => f.type === 'select' || f.type === 'radio' ? (((f.options || []).find(o => o.value === f.value) || {}).text || f.value) : f.value;

function control(f, prefix, label, tip) {
  const common = { 'data-field': f.name, id: prefix + f.name.replace(/[^\w-]/g, '_'), title: tip || label, 'aria-label': label };
  if (f.type === 'checkbox') return el('input', { ...common, type: 'checkbox', 'data-on': f.onValue || '1', checked: f.value !== '' || null });
  if (f.type === 'select' || f.type === 'radio') return el('select', common, [f.value === '' ? el('option', { value: '' }, '— nie ustawiono —') : null,
    (f.options || []).map(o => el('option', { value: o.value, selected: o.value === f.value || null }, o.text || o.value))]);
  return el('input', { ...common, type: f.type === 'date' ? 'date' : 'text', value: f.value, maxlength: '200', inputmode: /procent|rabat|wartosc|dni/.test(f.name) ? 'decimal' : null });
}

/** Zmienione pola formularza (tylko różne od stanu z Selly). */
function collect(form, orig) {
  const ch = {};
  for (const i of form.querySelectorAll('[data-field]')) { const v = i.type === 'checkbox' ? (i.checked ? i.dataset.on : '') : i.value; if (v !== orig[i.dataset.field]) ch[i.dataset.field] = v; }
  return ch;
}

/**
 * Edycja kilku pól karty natywnej: { screen, id, prefix, labels, tips, title (okna potwierdzenia), onDone } → węzeł formularza.
 * fields = pola edytowalne z odczytu (view:'record'); zapis tylko zmienionych, `expect` = stan z chwili odczytu (konflikt, gdy ktoś zmienił w Selly).
 * Konflikt / niepotwierdzony zapis: formularz wczytuje aktualne wartości, a wpisane zostają (again → restoreForm). fieldPrefix: przedrostek id pól (domyślnie prefix).
 */
export function nativeEditor(fields, opts, again) {
  const { screen, id, prefix, fieldPrefix = prefix, labels = {}, tips = {}, title, onDone, warn } = opts;
  const orig = Object.fromEntries(fields.map(f => [f.name, f.value]));
  const lab = f => labels[f.name] || f.label || f.name;
  const form = el('div', { class: 'kf-grid', id: prefix + 'Form' }, fields.map(f => el('label', { class: 'nat-field' },
    el('span', { class: 'nat-lbl tip', title: tips[f.name] || lab(f) }, lab(f)), control(f, fieldPrefix, lab(f), tips[f.name]))));
  const wrap = el('div');
  const msg = el('div', { role: 'status', id: prefix + 'Msg' });
  const save = el('button', { type: 'button', class: 'primary', write: 'klienci', id: prefix + 'Save', disabled: true, title: SAVE_TIP }, 'Zapisz w Selly');
  const isDirty = () => Object.keys(collect(form, orig)).length > 0;
  const chgs = changeList(prefix + 'Chgs'), shown = (n, v) => { const f = fields.find(x => x.name === n) || {}; return f.type === 'checkbox' ? (v ? 'tak' : 'nie') : ((f.options || []).find(o => o.value === v) || {}).text || v; };
  const sync = () => { const ch = collect(form, orig); save.disabled = !Object.keys(ch).length; chgs.set(Object.keys(ch).map(n => ({ label: labels[n] || n, before: shown(n, orig[n]), after: shown(n, ch[n]) }))); };
  const redo = async (mine, text) => {
    const r = await sellyCall({ op: 'read', screen, view: 'record', id });
    if (!wrap.isConnected) return;
    const fresh = r.ok && r.data.canSave ? (r.data.fields || []).filter(f => f.editable) : [];
    if (!fresh.length) { msg.replaceChildren(el('div', { class: 'notice error' }, (text === AGAIN_CONFLICT ? 'Nic nie zapisano: dane zmieniły się w Selly' : text) + ' Nie udało się pobrać aktualnych' + (r.ok ? '' : ': ' + (r.error || 'błąd')) + '. Wpisane wartości zostały — spróbuj ponownie za chwilę.')); return; }
    const next = nativeEditor(fresh, opts, { mine, seen: orig, text });
    wrap.replaceWith(next);
    const n = next.querySelector('.nat-again'); if (n) n.focus();
  };
  form.addEventListener('input', sync); form.addEventListener('change', sync);
  save.addEventListener('click', async () => {
    const changes = collect(form, orig), expect = Object.fromEntries(Object.keys(changes).map(k => [k, orig[k]]));
    save.disabled = true;
    const pre = await sellyCall({ op: 'save', screen, id, changes, expect, dryRun: true });
    save.disabled = false;
    if (!pre.ok && pre.code === 'conflict') { await redo(collect(form, orig), AGAIN_CONFLICT); return; }
    if (!pre.ok) { msg.replaceChildren(el('div', { class: 'notice error' }, pre.error || 'Nie udało się przygotować zapisu')); return; }
    if (!pre.data.diff.length) { msg.replaceChildren(el('div', { class: 'notice' }, 'Bez zmian — wartości są już takie w Selly.')); return; }
    const table = el('table', { id: prefix + 'Diff' }, el('thead', null, el('tr', null, el('th', { title: 'Pole w Selly' }, 'Pole'), el('th', { title: 'Wartość teraz w Selly' }, 'Było'), el('th', { title: 'Wartość po zapisie' }, 'Będzie'))),
      el('tbody', null, pre.data.diff.map(d => el('tr', null, el('td', null, labels[d.name] || d.label || d.name), el('td', { class: 'nat-before' }, d.beforeText || '—'), el('td', null, el('strong', null, d.afterText || '—'))))));
    const margin = nativeMargin(pre.data);   // rabat wg producenta: ostrzeżenie o marży z serwera (ekran zawsze pyta — nie ma go w QUICK)
    save.disabled = true;
    try { await saveOrAsk(pre, go => { confirmDialog({ id: prefix + 'Confirm', title, body: el('div', null, table, margin.node, (pre.data.warn || warn) ? el('p', { class: 'muted' }, pre.data.warn || warn) : null),
      confirmLabel: 'Zapisz w Selly', focus: 'cancel', onConfirm: ({ close }) => go(close) }); }, async (extra, close) => {
        const res = await sellyCall({ op: 'save', screen, id, changes, expect, ...extra, ...margin.param });
        close();
        if (!res.ok && res.code === 'conflict') { await redo(collect(form, orig), AGAIN_CONFLICT); return; }
        if (!res.ok) { msg.replaceChildren(el('div', { class: 'notice error' }, 'Zapis nie powiódł się: ' + (res.error || 'błąd') + unsureNote(res))); return; }
        flash('', res.data.verified ? 'Zapisano w Selly i sprawdzono' : 'Selly przyjęło zapis, ale nie potwierdziło wszystkich pól — sprawdź w Selly');
        const bad = res.data.verified ? [] : res.data.mismatches || [];
        if (bad.length) { await redo(Object.fromEntries(Object.entries(changes).filter(([n]) => bad.includes(n))), AGAIN_UNSURE); return; }
        if (onDone) onDone();
      }); } finally { sync(); }
  });
  wrap.append(form, msg, chgs.node, el('div', { class: 'ord-actions' }, save));
  guardForm(wrap, isDirty);
  if (again) { wrap.prepend(restoreForm(again, fields, form, lab)); sync(); }
  return wrap;
}

// ─── Status i data notatki ──────────────────────────────────────────────────

const NOTE_LABELS = { notatki_status: 'Status notatki', notatki_data: 'Data notatki' };
const NOTE_TIPS = { notatki_status: 'Otwarte = sprawa do załatwienia; zamknięte = załatwione. Lista „Notatki klientów” filtruje po tym statusie.', notatki_data: 'Data notatki w Selly (np. kiedy wróci sprawa)' };

export function noteStatusFold(id, sellyUrl) {
  return lazyFold('cliNoteStFold', 'Status notatki', 'Otwarta / zamknięta i data — z Selly (treść notatki edytujesz wyżej)', async (body, reload) => {
    const link = sellyLink('Notatka w Selly ↗', sellyUrl + '?a=klienci.edit&id=' + encodeURIComponent(id), 'Otwiera kartę klienta w Selly — sekcja notatki');
    const r = await sellyCall({ op: 'read', screen: 'klient-notatka', view: 'record', id });
    if (!r.ok) { body.replaceChildren(el('div', { class: 'notice warn', id: 'cliNoteStErr' }, r.error || 'Nie udało się odczytać notatki z Selly'), link); return; }
    const fields = (r.data.fields || []).filter(f => f.editable);
    if (!r.data.canSave || !fields.length) { body.replaceChildren(el('p', { class: 'muted', id: 'cliNoteStNone' }, 'Formularz klienta w Selly nie ma pól statusu notatki w oczekiwanym układzie — zmień to w Selly. '), link); return; }
    const now = fields.map(f => (NOTE_LABELS[f.name] || f.label) + ': ' + (shown(f) || '—')).join(' · ');
    body.replaceChildren(el('p', { class: 'muted small', id: 'cliNoteStNow' }, 'Teraz w Selly: ' + now),
      nativeEditor(fields, { screen: 'klient-notatka', id, prefix: 'cliNoteSt', labels: NOTE_LABELS, tips: NOTE_TIPS, title: 'Zapisać status notatki w Selly?', onDone: reload }),
      el('div', { class: 'ord-actions' }, link, el('a', { href: '#/klienci/notatki', class: 'btn-secondary', title: 'Wszyscy klienci z notatkami — filtr otwarte / zamknięte' }, 'Notatki wszystkich klientów')));
  });
}

// ─── Płatności przypisane do klienta i EORI ───────────────────────────────────

const payName = f => (/\S/.test(f.label || '') && f.label !== f.name ? 'Przypisana płatność: ' + f.label : 'Przypisana płatność nr ' + f.name.replace(/\D/g, ''));
export function clientPaymentsFold(id, sellyUrl) {
  return lazyFold('cliPayFold', 'Płatności i EORI', 'Płatności przypisane do klienta (np. odroczone) i numer EORI — z Selly', async (body, reload) => {
    const link = sellyLink('Płatności w Selly ↗', sellyUrl + '?a=klienci.edit&id=' + encodeURIComponent(id), 'Otwiera kartę klienta w Selly');
    const r = await sellyCall({ op: 'read', screen: 'klient-platnosci', view: 'record', id });
    if (!r.ok) { body.replaceChildren(el('div', { class: 'notice warn', id: 'cliPayErr' }, r.error || 'Nie udało się odczytać płatności klienta z Selly'), link); return; }
    const fields = (r.data.fields || []).filter(f => f.editable).sort((a, b) => (a.name === 'eori') - (b.name === 'eori'));
    if (!r.data.canSave || !fields.length) { body.replaceChildren(el('p', { class: 'muted', id: 'cliPayNone' }, 'Formularz klienta w Selly nie ma tych pól w oczekiwanym układzie. Zmień je w Selly. '), link); return; }
    const labels = Object.fromEntries(fields.map(f => [f.name, f.name === 'eori' ? 'Numer EORI' : payName(f)]));
    const tips = Object.fromEntries(fields.map(f => [f.name, f.name === 'eori' ? 'Numer firmy do odpraw celnych, np. PL123456789000000. Puste = brak' : 'To samo pole co na karcie klienta w Selly. Zaznaczona płatność jest przypisana do tego klienta']));
    body.replaceChildren(nativeEditor(fields, { screen: 'klient-platnosci', id, prefix: 'cliPay', labels, tips, title: 'Zapisać płatności klienta w Selly?', onDone: reload }), el('div', { class: 'ord-actions' }, link));
  });
}

// ─── Rabaty wg producentów ──────────────────────────────────────────────────

export function producerDiscountsFold(id, sellyUrl) {
  return lazyFold('cliProdDiscFold', 'Rabaty wg producentów', 'Rabat procentowy klienta dla produktów wybranych producentów — z Selly', async (body, reload) => {
    const link = sellyLink('Rabaty w Selly ↗', sellyUrl + '?a=klienci.discounts&id=' + encodeURIComponent(id), 'Ten sam ekran w panelu Selly');
    const admin = !!(ctx.boot && ctx.boot.isAdmin);
    const r = await sellyCall({ op: 'read', screen: 'klient-rabaty-prod', view: 'list', query: { id: String(id) } });
    if (!r.ok) { body.replaceChildren(el('div', { class: 'notice warn', id: 'cliProdDiscErr' }, r.error || 'Nie udało się odczytać rabatów z Selly'), link); return; }
    const d = r.data, edit = el('div', { id: 'cliProdDiscEdit' });
    /** Dodanie rabatu: pusty formularz z Selly (dla tego klienta) → wybór producenta i procentu → podgląd → potwierdzenie → zapis. */
    const addNew = async () => {
      edit.replaceChildren(el('p', { class: 'muted small' }, 'Pobieram formularz z Selly…'));
      const nw = await sellyCall({ op: 'read', screen: 'klient-rabaty-prod', view: 'new', query: { id: String(id) } });
      const fs = nw.ok && nw.data.canSave ? (nw.data.fields || []).filter(f => f.editable) : [];
      const prodF = fs.find(f => f.name === 'producent_id'), pctF = fs.find(f => f.name === 'rabat_procent');
      if (!prodF || !pctF) { edit.replaceChildren(el('div', { class: 'notice warn', id: 'cliProdDiscNewErr' }, (nw.ok ? 'Selly nie podało formularza rabatu w oczekiwanym układzie.' : nw.error) + ' Dodaj rabat w Selly.')); return; }
      const prod = el('select', { id: 'cliProdDiscNewProd', 'aria-label': 'Producent', title: 'Producent, którego produkty obejmie rabat. „Dowolny producent” = rabat na wszystkie produkty.' },
        el('option', { value: '' }, '— wybierz producenta —'), (prodF.options || []).filter(o => o.value !== '').map(o => el('option', { value: o.value }, o.text || o.value)));
      const pct = el('input', { type: 'text', id: 'cliProdDiscNewPct', inputmode: 'decimal', maxlength: '10', placeholder: 'np. 10', 'aria-label': 'Rabat (%)', title: 'Rabat procentowy, np. 10' });
      const msg = el('div', { role: 'status', id: 'cliProdDiscNewMsg' });
      const go = el('button', { type: 'button', class: 'primary', write: 'klienci', id: 'cliProdDiscNewSave', title: 'Najpierw wybierz producenta i wpisz rabat — przed zapisem pokażemy dokładnie, co trafi do Selly' }, 'Dodaj w Selly…');
      go.addEventListener('click', async () => {
        const values = { producent_id: prod.value, rabat_procent: pct.value.trim() };
        if (!values.producent_id || !values.rabat_procent) { msg.replaceChildren(el('div', { class: 'notice error' }, 'Wybierz producenta i wpisz rabat.')); return; }
        go.disabled = true;
        const pre = await sellyCall({ op: 'create', screen: 'klient-rabaty-prod', values, query: { id: String(id) }, dryRun: true });
        go.disabled = false;
        if (!pre.ok) { msg.replaceChildren(el('div', { class: 'notice error' }, pre.error || 'Nie udało się przygotować zapisu')); return; }
        const table = el('table', { id: 'cliProdDiscNewDiff' }, el('thead', null, el('tr', null, el('th', { title: 'Pole w Selly' }, 'Pole'), el('th', { title: 'Wartość, która trafi do Selly' }, 'Wartość'))),
          el('tbody', null, pre.data.diff.map(x => el('tr', null, el('td', null, x.name === 'producent_id' ? 'Producent' : 'Rabat (%)'), el('td', null, el('strong', null, x.afterText || '—'))))));
        const margin = nativeMargin(pre.data);
        confirmDialog({ id: 'cliProdDiscNewConfirm', title: 'Dodać rabat w Selly?', body: el('div', null, table, margin.node, pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null), confirmLabel: 'Dodaj w Selly', focus: 'cancel',
          onConfirm: ({ close }) => run(close) });
        async function run(close) {
            const res = await sellyCall({ op: 'create', screen: 'klient-rabaty-prod', values, query: { id: String(id) }, ...margin.param }, { known: new Set((d.rows || []).map(x => String(x.id || x.delId || ''))) });
            if (close) close();
            if (isUnsure(res)) { msg.replaceChildren(el('div', { class: 'notice error' }, unsureBody('create', res, () => run(), sellyUrl + '?a=klienci.discounts&id=' + encodeURIComponent(id)))); return; }
            if (!res.ok || (res.data && res.data.failed)) { msg.replaceChildren(el('div', { class: 'notice error' }, 'Dodawanie nie powiodło się: ' + ((res && res.error) || 'Selly zgłosiło błąd — sprawdź w Selly'))); return; }
            flash('', 'Rabat dodany w Selly'); reload();
        }
      });
      edit.replaceChildren(el('div', { class: 'opts-box kf-inline' }, el('strong', null, 'Nowy rabat wg producenta'),
        el('div', { class: 'kf-grid' }, el('label', { class: 'nat-field' }, el('span', { class: 'nat-lbl' }, 'Producent'), prod), el('label', { class: 'nat-field' }, el('span', { class: 'nat-lbl' }, 'Rabat (%)'), pct)), msg,
        el('div', { class: 'ord-actions' }, go, el('button', { type: 'button', class: 'ghost', onclick: () => edit.replaceChildren() }, 'Anuluj'))));
    };
    /** Usunięcie rabatu (tylko administrator): podgląd (czy Selly pokazuje przycisk) → okno „Usuń” → native:delete z numerem klienta. */
    const removeRow = async row => {
      const pre = await sellyCall({ op: 'delete', screen: 'klient-rabaty-prod', id: row.delId, parent: String(id), dryRun: true });
      if (!pre.ok) { flash('', pre.error || 'Nie udało się przygotować usunięcia'); return; }
      confirmDialog({ id: 'cliProdDiscDelConfirm', title: 'Usunąć rabat?', danger: true, confirmLabel: 'Usuń', focus: 'cancel',
        body: el('div', null, el('p', null, 'Usunąć rabat klienta dla: ' + ((row.cells[0] || {}).text || 'producenta') + ' (' + ((row.cells[1] || {}).text || '') + ')?'), pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null, el('p', null, el('strong', null, 'Tego nie można cofnąć.'))),
        onConfirm: async ({ close }) => {
          const res = await sellyCall({ op: 'delete', screen: 'klient-rabaty-prod', id: row.delId, parent: String(id) });
          close();
          if (!res.ok) { flash('', 'Usuwanie nie powiodło się: ' + (res.error || 'błąd')); return; }
          flash('', 'Rabat usunięty w Selly'); reload();
        } });
    };
    const open = async row => {
      edit.replaceChildren(el('p', { class: 'muted small' }, 'Pobieram rabat z Selly…'));
      const rec = await sellyCall({ op: 'read', screen: 'klient-rabaty-prod', view: 'record', id: row.id });
      const fields = rec.ok ? (rec.data.fields || []).filter(f => f.editable) : [];
      if (!rec.ok || !rec.data.canSave || !fields.length) { edit.replaceChildren(el('div', { class: 'notice warn' }, (rec.ok ? 'Selly nie podało formularza rabatu w oczekiwanym układzie.' : rec.error) + ' Zmień rabat w Selly.')); return; }
      const prod = (rec.data.fields || []).find(f => f.name === 'producent_id');
      edit.replaceChildren(el('div', { class: 'opts-box kf-inline' }, el('strong', null, 'Zmień rabat: ' + (prod ? shown(prod) : (row.cells[0] || {}).text || '')),
        nativeEditor(fields, { screen: 'klient-rabaty-prod', id: row.id, prefix: 'cliProdDisc', labels: { rabat_procent: 'Rabat (%)' },
          tips: { rabat_procent: 'Rabat procentowy dla produktów tego producenta, np. 10 (producent rabatu się nie zmienia)' }, title: 'Zapisać rabat w Selly?', onDone: reload }),
        el('button', { type: 'button', class: 'ghost', onclick: () => edit.replaceChildren() }, 'Anuluj')));
    };
    const rows = d.rows || [];
    const table = rows.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'cliProdDiscTable' },
      el('thead', null, el('tr', null, d.headers.slice(0, 2).map(h => el('th', { title: h === 'Producent' ? 'Producent, którego produkty obejmuje rabat' : h === 'Rabat procentowy' ? 'Rabat klienta na produkty tego producenta' : h }, h)),
        el('th', { title: 'Działania' }, 'Działania'))),
      el('tbody', null, rows.map(row => el('tr', { 'data-id': row.id || null }, row.cells.slice(0, 2).map(c => el('td', null, c.text)),
        el('td', { class: 'nw' }, row.id ? el('button', { type: 'button', class: 'secondary', write: 'klienci', title: 'Zmień procent rabatu (przed zapisem pokażemy podgląd)', onclick: () => open(row) }, 'Zmień')
          : el('span', { class: 'muted small tip', title: 'Selly nie podało odnośnika do edycji tego rabatu — zmień go w Selly' }, '—'),
          admin && row.delId ? [' ', el('button', { type: 'button', class: 'ghost danger', 'data-del': row.delId, title: 'Usuwa ten rabat z Selly (tylko administrator, po potwierdzeniu)', onclick: () => removeRow(row) }, 'Usuń')] : null))))))
      : el('div', { class: 'empty', id: 'cliProdDiscEmpty' }, 'Klient nie ma rabatów wg producentów.');
    body.replaceChildren(table, edit, el('div', { class: 'ord-actions' },
      el('button', { type: 'button', class: 'secondary', write: 'klienci', id: 'cliProdDiscAdd', title: 'Dodaje rabat dla kolejnego producenta (przed zapisem pokażemy podsumowanie)', onclick: addNew }, 'Dodaj rabat'), link), d.warn ? el('p', { class: 'muted small' }, d.warn) : null);
  });
}

// ─── Subkonta klienta (odczyt listy z Selly + usuwanie: tylko administrator) ─

export function subaccountsFold(id, sellyUrl) {
  return lazyFold('cliSubFold', 'Subkonta (z Selly)', 'Lista subkont tego klienta w Selly; usuwanie — tylko administrator, po potwierdzeniu', async (body, reload) => {
    const link = sellyLink('Subkonta w Selly ↗', sellyUrl + '?a=klienci.subkonta&id=' + encodeURIComponent(id), 'Dodawanie subkont i pozostałe ustawienia — w panelu Selly');
    const admin = !!(ctx.boot && ctx.boot.isAdmin);
    const r = await sellyCall({ op: 'read', screen: 'klient-subkonta', view: 'list', query: { id: String(id) } });
    if (!r.ok) { body.replaceChildren(el('div', { class: 'notice warn', id: 'cliSubErr' }, r.error || 'Nie udało się odczytać subkont z Selly'), link); return; }
    const d = r.data, rows = d.rows || [];
    /** Usunięcie subkonta (tylko administrator): podgląd (czy Selly pokazuje przycisk) → okno „Usuń” → native:delete z numerem klienta → odczyt kontrolny po stronie silnika. */
    const removeRow = async row => {
      const pre = await sellyCall({ op: 'delete', screen: 'klient-subkonta', id: row.delId, parent: String(id), dryRun: true });
      if (!pre.ok) { flash('', pre.error || 'Nie udało się przygotować usunięcia'); return; }
      confirmDialog({ id: 'cliSubDelConfirm', title: 'Usunąć subkonto „' + ((row.cells.find(c => c && c.text && c.text !== row.delId) || {}).text || 'nr ' + row.delId) + '”?', danger: true, confirmLabel: 'Usuń', focus: 'cancel',
        body: (pre.data.warn || 'Ta osoba nie zaloguje się już na to subkonto; konto klienta i jego zamówienia zostają.') + (/cofnąć/.test(pre.data.warn || '') ? '' : ' Tego nie można cofnąć z panelu.'),
        onConfirm: async ({ close }) => {
          const res = await sellyCall({ op: 'delete', screen: 'klient-subkonta', id: row.delId, parent: String(id) });
          close();
          if (!res.ok) { flash('', 'Usuwanie nie powiodło się: ' + (res.error || 'błąd'), 'error'); return; }
          flash('', res.data && res.data.verified ? 'Subkonto usunięte w Selly' : 'Selly przyjęło usunięcie, ale nie potwierdziło — sprawdź w Selly'); reload();
        } });
    };
    const keep = (d.headers || []).map((h, i) => i).filter(i => !/^dzia[łl]ani/i.test(String(d.headers[i]))), heads = keep.map(i => d.headers[i]);   // kolumny po indeksie (nagłówek działań może być w środku)
    const table = rows.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'cliSubTable', class: 'lv-table lv-cards' },
      el('thead', null, el('tr', null, heads.map(h => el('th', { title: h }, h)), admin ? el('th', { title: 'Działania' }, 'Działania') : null)),
      el('tbody', null, rows.map(row => el('tr', { 'data-id': row.delId || null }, keep.map((i, k) => el('td', { 'data-label': heads[k] }, (row.cells[i] || {}).text || '')),
        admin ? el('td', { class: 'nw', 'data-label': 'Działania' }, row.delId ? el('button', { type: 'button', class: 'ghost danger', 'data-del': row.delId, title: 'Usuwa to subkonto z Selly (tylko administrator, po potwierdzeniu)', onclick: () => removeRow(row) }, 'Usuń')
          : el('span', { class: 'muted small tip', title: 'Selly nie pokazało przycisku usuwania dla tego subkonta' }, '—')) : null)))))
      : el('div', { class: 'empty', id: 'cliSubEmpty' }, 'Klient nie ma subkont w Selly.');
    body.replaceChildren(table, d.del && d.del.available === false && admin && rows.length ? el('p', { class: 'muted small', id: 'cliSubDelNone' }, d.del.none || 'Usuwanie subkont będzie dostępne po sprawdzeniu strony przez strażnika — do tego czasu usuń w Selly.') : null,
      el('div', { class: 'ord-actions' }, link));
  });
}

// ─── Producenci zablokowani ─────────────────────────────────────────────────

export function blockedProducersFold(id, sellyUrl) {
  return lazyFold('cliProdBlkFold', 'Producenci zablokowani', 'Producenci, których produktów klient nie widzi w sklepie — z Selly', async (body, reload) => {
    const link = sellyLink('Producenci w Selly ↗', sellyUrl + '?a=klienci.producenci&id=' + encodeURIComponent(id), 'Ten sam ekran w panelu Selly');
    const read = () => sellyCall({ op: 'read', screen: 'klient-producenci', view: 'record', id });
    /** again: { was, picked } — konflikt: zaznaczenia zmienione przez użytkownika nakładamy na aktualną listę z Selly. */
    const draw = (r, again) => {
    if (!r.ok) { body.replaceChildren(el('div', { class: 'notice warn', id: 'cliProdBlkErr' }, r.error || 'Nie udało się odczytać producentów z Selly'), link); return; }
    const pick = r.data.pick;
    if (!r.data.canSave || !pick) {   // układ formularza inny niż oczekiwany: tylko podgląd tekstowy + link
      const f = (r.data.fields || []).find(x => /^producenci_blokowani/.test(x.name));
      const names = f && f.value ? String(f.value).split(', ').filter(Boolean) : [];
      body.replaceChildren(names.length ? el('ul', { class: 'kf-list', id: 'cliProdBlkList' }, names.map(n => el('li', null, n)))
        : el('p', { class: 'muted', id: 'cliProdBlkNone' }, 'Selly nie podało listy w oczekiwanym układzie — sprawdź w Selly.'), el('p', { class: 'muted small' }, 'Zmianę zrób w Selly. '), link);
      return;
    }
    const field = pick.field, cur = pick.blocked.map(o => o.value);
    const all = pick.blocked.concat(pick.available).sort((x, y) => x.text.localeCompare(y.text, 'pl'));
    const on = v => (again && again.was.includes(v) !== again.picked.includes(v) ? again.picked.includes(v) : cur.includes(v));
    const redo = async () => {
      const mine = picked(), r2 = await read();
      if (!list.isConnected) return;
      if (!r2.ok || !r2.data.canSave || !r2.data.pick) { msg.replaceChildren(el('div', { class: 'notice error' }, 'Nic nie zapisano: lista zmieniła się w Selly, a aktualnej nie udało się pobrać' + (r2.ok ? '' : ': ' + (r2.error || 'błąd')) + '. Zaznaczenia zostały — spróbuj ponownie za chwilę.')); return; }
      draw(r2, { was: cur, picked: mine });
    };
    const boxes = all.map(o => el('label', { class: 'nat-check', title: 'Zaznaczony = klient nie widzi produktów tego producenta' },
      el('input', { type: 'checkbox', value: o.value, 'data-pid': o.value, checked: on(o.value) || null }), ' ' + o.text));
    const picked = () => boxes.map(b => b.querySelector('input')).filter(i => i.checked).map(i => i.value);
    const same = () => picked().sort((x, y) => x - y).join(',') === cur.slice().sort((x, y) => x - y).join(',');
    const msg = el('div', { role: 'status', id: 'cliProdBlkMsg' });
    const save = el('button', { type: 'button', class: 'primary', write: 'klienci', id: 'cliProdBlkSave', disabled: true, title: 'Najpierw zmień zaznaczenie — przed zapisem pokażemy, co się zmieni w Selly' }, 'Zapisz w Selly…');
    const list = el('div', { class: 'nat-checks', id: 'cliProdBlkChecks' }, boxes);
    list.addEventListener('change', () => { save.disabled = same(); });
    save.addEventListener('click', async () => {
      const changes = { [field]: picked().join(',') }, expect = { [field]: cur.join(',') };
      save.disabled = true;
      const pre = await sellyCall({ op: 'save', screen: 'klient-producenci', id, changes, expect, dryRun: true });
      save.disabled = false;
      if (!pre.ok && pre.code === 'conflict') { await redo(); return; }
      if (!pre.ok) { msg.replaceChildren(el('div', { class: 'notice error' }, pre.error || 'Nie udało się przygotować zapisu')); return; }
      if (!pre.data.diff.length) { msg.replaceChildren(el('div', { class: 'notice' }, 'Bez zmian — lista jest już taka w Selly.')); return; }
      const d = pre.data.diff[0];
      const table = el('table', { id: 'cliProdBlkDiff' }, el('thead', null, el('tr', null, el('th', { title: 'Zablokowani producenci' }, 'Zablokowani producenci'), el('th', { title: 'Lista teraz w Selly' }, 'Było'), el('th', { title: 'Lista po zapisie' }, 'Będzie'))),
        el('tbody', null, el('tr', null, el('td', null, 'Lista'), el('td', { class: 'nat-before' }, d.beforeText || '(brak)'), el('td', null, el('strong', null, d.afterText || '(brak — wszyscy odblokowani)')))));
      confirmDialog({ id: 'cliProdBlkConfirm', title: 'Zapisać zablokowanych producentów w Selly?', body: el('div', null, table, pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null), confirmLabel: 'Zapisz w Selly', focus: 'cancel',
        onConfirm: async ({ close }) => {
          const res = await sellyCall({ op: 'save', screen: 'klient-producenci', id, changes, expect });
          close();
          if (!res.ok && res.code === 'conflict') { await redo(); return; }
          if (!res.ok) { msg.replaceChildren(el('div', { class: 'notice error' }, 'Zapis nie powiódł się: ' + (res.error || 'błąd') + unsureNote(res))); return; }
          flash('', res.data.verified ? 'Zapisano w Selly i sprawdzono' : 'Selly przyjęło zapis, ale lista wygląda inaczej — sprawdź w Selly');
          reload();
        } });
    });
    body.replaceChildren(
      el('p', { class: 'muted small', id: 'cliProdBlkNow' }, pick.blocked.length ? 'Teraz zablokowani: ' + pick.blocked.map(o => o.text).join(', ') : 'Brak zablokowanych producentów — klient widzi produkty wszystkich producentów.'),
      all.length ? list : el('p', { class: 'muted' }, 'Selly nie podało listy producentów.'), msg, el('div', { class: 'ord-actions' }, save, link));
    save.disabled = same();
    guardForm(list, () => !same());
    if (again) {
      const nm = v => (all.find(o => o.value === v) || { text: 'producent nr ' + v }).text, add = cur.filter(v => !again.was.includes(v)).map(nm), del = again.was.filter(v => !cur.includes(v)).map(nm);
      const n = el('div', { class: 'notice warn nat-again', role: 'alert', tabindex: '-1' }, el('p', null, AGAIN_CONFLICT), add.length || del.length ? el('p', null, el('strong', null, 'W Selly w międzyczasie — '), [add.length ? 'zablokowano: ' + add.join(', ') : '', del.length ? 'odblokowano: ' + del.join(', ') : ''].filter(Boolean).join('; ') + '.') : null);
      body.prepend(n); n.focus();
    }
    };
    draw(await read());
  });
}

// ─── Faktury ERP klienta (tylko podgląd) ─────────────────────────────────────

const ERP_TIPS = { Numer: 'Numer faktury w systemie ERP', 'Data wystawienia': 'Kiedy faktura została wystawiona', Odbiorca: 'Odbiorca na fakturze', 'Data płatności': 'Termin płatności faktury',
  Kwota: 'Kwota faktury', 'Zapłacono': 'Ile klient już zapłacił', 'Do zapłaty': 'Ile zostało do zapłaty', Pozycje: 'Pozycje faktury', 'Przesyłka': 'Przesyłka powiązana z fakturą' };

/** Faktury ERP jednego klienta: lista z Selly (`klienci-faktury-erp`, parametr id = klient). Faktury ERP zmienia system ERP — tu tylko podgląd. */
export function erpInvoicesFold(id, sellyUrl) {
  return lazyFold('cliErpFold', 'Faktury ERP', 'Faktury klienta z systemu ERP podpięte w Selly — tylko podgląd', async body => {
    const link = sellyLink('Faktury ERP w Selly ↗', sellyUrl + '?a=klienci.erpInvoices&id=' + encodeURIComponent(id), 'Ten sam ekran w panelu Selly (wydruk, szczegóły faktury)');
    const r = await sellyCall({ op: 'read', screen: 'klienci-faktury-erp', view: 'list', query: { id: String(id) } });
    if (!r.ok) { body.replaceChildren(el('div', { class: 'notice warn', id: 'cliErpErr' }, r.error || 'Nie udało się odczytać faktur ERP z Selly'), link); return; }
    const d = r.data, keep = (d.headers || []).map((h, i) => [h, i]).filter(([h]) => !/^dzia[łl]ani/i.test(String(h).trim()));
    const rows = d.rows || [];
    body.replaceChildren(rows.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'cliErpTable' },
      el('thead', null, el('tr', null, keep.map(([h]) => el('th', { title: ERP_TIPS[h] || h }, h)))),
      el('tbody', null, rows.map(row => el('tr', null, keep.map(([, i]) => el('td', null, (row.cells[i] || {}).text || '')))))))
      : el('div', { class: 'empty', id: 'cliErpEmpty' }, 'Klient nie ma faktur ERP w Selly.'),
    el('div', { class: 'ord-actions' }, link, el('a', { href: '#/klienci/faktury-erp', class: 'btn-secondary', title: 'Faktury ERP wszystkich klientów — filtr po numerze, datach i płatności' }, 'Wszystkie faktury ERP')),
    Number(d.pages) > 1 ? el('p', { class: 'muted small', id: 'cliErpMore' }, 'Pokazano pierwszą stronę (z ' + Number(d.pages) + ') — pozostałe faktury zobaczysz w Selly albo w „Wszystkie faktury ERP”.') : null);
  });
}

// ─── Ekrany: Notatki klientów, Uprawnienia subkont ──────────────────────────

const clientLink = href => {
  try { const u = new URL(href); const a = u.searchParams.get('a'), id = u.searchParams.get('id');
    return /^klienci\.(edit|view)$/.test(a || '') && /^\d{1,12}$/.test(id || '') ? { href: '#/klienci/' + id, tip: 'Otwiera kartę klienta w panelu OSA' } : null; } catch (e) { return null; }
};

/** Ekran natywny pod trasą #/klienci/<widok>[/<numer>]: jeden na sesję strony (lista i filtry w pamięci, jeden strażnik wyjścia), adresy jak w pozostałych ekranach natywnych. */
const made = new Map();
const once = (id, make) => { if (!made.has(id)) made.set(id, make()); return made.get(id); };
let onScreen = null;   // { native, host } — widok teraz na ekranie
export function leaveNative() { if (onScreen) onScreen.native.unmount(); onScreen = null; }
function subView(box, { back, view, params, baseQuery, keep }, title, sub, native) {
  const at = { base: 'klienci/' + view, baseQuery, keep };
  if (onScreen && onScreen.native === native && onScreen.title === title && box.contains(onScreen.host)) { native.mount(onScreen.host, params, at); return native; }
  leaveNative();
  const host = el('div', { id: 'cliNatHost' });
  box.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'ord-detail-top' }, el('a', { href: back, class: 'btn-secondary', id: 'cliNatBack' }, '← Wróć do listy klientów')),
    el('div', { class: 'card-head' }, el('h2', null, title), el('div', { class: 'sub' }, sub))), host);
  onScreen = { native, host, title };
  native.mount(host, params, at);
  return native;
}

export function renderNotes(box, { back, params }) {
  return subView(box, { back, params, view: 'notatki' }, 'Notatki klientów', 'Klienci z wpisaną notatką (z Selly, na Twojej sesji). Treść notatki zmienisz na karcie klienta, status — w sekcji „Status notatki”.',
    once('notatki', () => createNative({ id: 'klienci-notatki', title: 'Notatki klientów', screen: 'klienci-notatki', a: 'klienci.notatki', recordRoute: null, noun: 'notatki', cellLink: clientLink,
      headerTips: { 'Data Status': 'Data notatki i jej status (otwarte / zamknięte)', Notatki: 'Treść notatki klienta', 'Imię i nazwisko E-mail': 'Klient — kliknij, aby otworzyć kartę', 'Działania': 'Działania' },
      labels: { st: 'Status', s: 'Sortuj według', o: 'Kolejność' } })));
}

const READ_VIEWS = {
  adresy: { title: 'Adresy klientów', sub: 'Adresy zapisane w Selly (podgląd). Dodasz, zmienisz i usuniesz adres na karcie klienta → „Więcej z Selly” → „Adresy dodatkowe”.', screen: 'klienci-adresy', a: 'klienci.addresses', noun: 'adresów' },
  'faktury-erp': { title: 'Faktury ERP klientów', sub: 'Faktury z systemu ERP podpięte w Selly: filtr po numerze, datach, statusie płatności i zamówieniu (tylko podgląd — faktury ERP zmienia system ERP). Faktury jednego klienta: karta klienta → „Faktury ERP”.', screen: 'klienci-faktury-erp', a: 'klienci.erpInvoices', noun: 'faktur' },
  'ceny-produktow': { title: 'Ceny produktów dla klientów', sub: 'Indywidualne ceny klientów (netto / brutto) — filtr po kategorii lub producencie (podgląd). Cenę dodasz, zmienisz i usuniesz na karcie klienta → „Ceny indywidualne produktów”.', screen: 'klienci-ceny', a: 'klienci.produktyCeny', noun: 'cen' },
};
export const READ_VIEW_IDS = Object.keys(READ_VIEWS);
export function renderReadView(box, { back, id, params }) {
  const v = READ_VIEWS[id];
  if (!v) return null;
  // Ceny produktów: Selly pokazuje je tylko dla jednego klienta (klienci.produktyCeny?id=<klient>) — najpierw wybór klienta (numer w adresie widoku: ?klient=)
  let kl = '';
  if (id === 'ceny-produktow') {
    kl = (params && params.query && params.query.get('klient')) || '';
    if (!/^\d{1,12}$/.test(kl)) { leaveNative(); return clientChooser(box, back, v); }
  }
  return subView(box, { back, params, view: id, ...(kl ? { baseQuery: { id: kl }, keep: { klient: kl } } : {}) }, v.title + (kl ? ' — klient nr ' + kl : ''), v.sub,
    once(id, () => createNative({ id: v.screen, title: v.title, screen: v.screen, a: v.a, recordRoute: null, noun: v.noun, cellLink: clientLink,
      labels: { inv_num: 'Numer faktury', date_from: 'Od daty', date_to: 'Do daty', pay_status: 'Płatność', order_id: 'Zamówienie', s: 'Sortuj według', o: 'Kolejność', kid: 'Kategoria', ptid: 'Producent' } })));
}

const PERM_PART ={ allowed: 'dozwolone', scope: 'zakres danych' };
export function renderSubPerms(box, { back, params }) {
  return subView(box, { back, params, view: 'subkonta-uprawnienia' }, 'Uprawnienia subkont', 'Co mogą robić w sklepie subkonta na poziomie pełnym, średnim i niskim. Zmiana działa od razu dla wszystkich subkont z danym poziomem.',
    once('subkonta-uprawnienia', () => createNative({ id: 'subkonta-uprawnienia', title: 'Uprawnienia subkont', screen: 'subkonta-uprawnienia', a: 'subClientPermissions', recordRoute: 'subClientPermissions.edit', noun: 'poziomu uprawnień',
      recordTitle: () => 'Poziom uprawnień subkont', headerTips: { 'Poziom uprawnień': 'Poziom przypisywany subkontu na karcie klienta', Akcje: 'Działania' },
      labelOf: f => { const m = /^rules\[([^\]]+)\]\[(allowed|scope)\]$/.exec(f.name); return m ? m[1] + ' — ' + PERM_PART[m[2]] : ''; } })));
}

/** Wybór klienta przed listą cen (Selly nie ma widoku cen wszystkich klientów): wyszukiwanie w kopii panelu (clients:list) → link z ?klient=<numer>. */
function clientChooser(box, back, v) {
  const out = el('div', { id: 'cliCenyPick', class: 'stack' });
  const inp = el('input', { type: 'search', id: 'cliCenyQ', placeholder: 'Nazwisko, firma, e-mail albo numer klienta', 'aria-label': 'Szukaj klienta', autocomplete: 'off' });
  const go = num => { location.hash = '#/klienci/ceny-produktow?klient=' + encodeURIComponent(num); };
  let seq = 0, timer = null;
  const search = async () => {
    const q = inp.value.trim(), my = ++seq;
    if (/^\d{1,12}$/.test(q)) out.replaceChildren(el('a', { href: '#/klienci/ceny-produktow?klient=' + q, class: 'btn-secondary', id: 'cliCenyNum', title: 'Pokaż ceny klienta o tym numerze' }, 'Klient nr ' + q + ' →'));
    if (q.length < 2) { if (!/^\d/.test(q)) out.replaceChildren(); return; }
    let r; try { r = await api('clients:list', { q, pageSize: 10 }); } catch (e) { if (my === seq) out.replaceChildren(el('div', { class: 'notice warn' }, 'Nie udało się wyszukać klientów: ' + (e.message || 'błąd'))); return; }
    if (my !== seq) return;
    const rows = (r && r.rows) || [];
    const links = rows.map(c => el('a', { href: '#/klienci/ceny-produktow?klient=' + encodeURIComponent(c.id), class: 'btn-quiet', title: 'Ceny indywidualne tego klienta (z Selly)' },
      (c.name || c.company || ('Klient ' + c.id)) + (c.city ? ' · ' + c.city : '') + ' (nr ' + c.id + ')'));
    out.replaceChildren(...(/^\d{1,12}$/.test(q) ? [el('a', { href: '#/klienci/ceny-produktow?klient=' + q, class: 'btn-secondary', id: 'cliCenyNum' }, 'Klient nr ' + q + ' →')] : []),
      ...(links.length ? links : [el('p', { class: 'muted small' }, 'Brak klientów pasujących do „' + q + '”.')]));
  };
  inp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 250); });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && /^\d{1,12}$/.test(inp.value.trim())) go(inp.value.trim()); });
  box.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'ord-detail-top' }, el('a', { href: back, class: 'btn-secondary', id: 'cliNatBack' }, '← Wróć do listy klientów')),
    el('div', { class: 'card-head' }, el('h2', null, v.title), el('div', { class: 'sub' }, 'Selly pokazuje ceny indywidualne dla jednego klienta naraz — wybierz klienta.')),
    el('label', { for: 'cliCenyQ', class: 'muted small' }, 'Klient'), inp, out));
  setTimeout(() => inp.focus(), 0);
  return null;
}
