// Moduł „Dropshipping”: paczki dropshipping i produkty w paczkach (Selly REST API /api/dropshipping/packages…).
// Lista paczek (filtr dat utworzenia, status, sortowanie, strony) → karta paczki (edycja danych, zmiana statusu, produkty: dodawanie,
// zmiana ilości i magazynu, usuwanie) → nowa paczka (#/dropshipping/nowa). Backend: dropshipping:* (Worker, token READWRITE do zapisów).
import { el, emptyState, cnt, isUnavailable, loadingBox, pageToolbar, flash, dateStr, norm, statusPill, field, dateInput } from '../core/ui.js?v=e1beff35';
import { confirmDialog as coreConfirm } from '../core/confirm.js?v=e1beff35';
import { listView } from '../core/listView.js?v=e1beff35';
import { sortRows } from '../core/listLogic.js?v=e1beff35';
import { allowRepeat, api } from '../core/client.js?v=e1beff35';
import { lookTwice, rowsAdded, slowWrite } from '../core/settle.js?v=e1beff35';
import { go, placeMark } from '../core/router.js?v=e1beff35';
import { guardForm } from '../core/dirty.js?v=e1beff35';
import { matchSearch, SEARCH_TIP } from '../core/ui.js?v=e1beff35';
import { registerListKeys } from '../core/shortcuts.js?v=e1beff35';
import { uncertainWrite, statusNeedsConfirm, allPackages, cardHas } from './dropshippingLogic.js?v=e1beff35';

const STATUS = {
  '-1': { label: 'skasowana', tone: 'bad', tip: 'Paczka skasowana / ignorowana — nie jest brana pod uwagę.' },
  '0': { label: 'wstępna', tone: 'warn', tip: 'Paczka wstępna — jeszcze nie zatwierdzona ani wysłana; można ją swobodnie zmieniać.' },
  '1': { label: 'zatwierdzona / wysłana', tone: 'ok', tip: 'Paczka zatwierdzona i wysłana do dostawcy.' },
};
const pill = id => { const s = STATUS[String(id)]; return statusPill(s ? s.label : 'status ' + id, s ? s.tone : 'neutral', s ? s.tip : 'Nieznany status paczki'); };
const opId = () => 'ds-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const MSG_UNAVAILABLE = 'Dropshipping wymaga backendu Cloudflare — chwilowo niedostępny, użyj panelu Selly.';

const S = { root: null, seq: 0, route: '', card: null, err: '', note: '' };
const $ = id => document.getElementById(id);
const fail = (e, what) => { flash(null, (what || 'Nie udało się') + ': ' + (e && e.message ? e.message : e)); };

function errorBox(e) {
  return el('div', { class: 'card' }, el('div', { class: 'empty error', id: 'dsError' }, isUnavailable(e) ? MSG_UNAVAILABLE : 'Nie udało się wczytać: ' + (e.message || e), ' ',
    el('button', { type: 'button', class: 'secondary', onclick: () => mountRoute() }, 'Spróbuj ponownie')));
}

// ─── Lista paczek (wspólny komponent core/listView.js) ───────────────────────
// Selly zwraca strony paczek (po stronie API jest tylko filtr dat utworzenia). Przy szukaniu albo filtrze statusu panel pobiera wszystkie strony
// (do 10 × 100) i filtruje całość; sortowanie działa na tym, co widać.
const PAGE = 50, FETCH = 100, MAX_PAGES = 10, KEEP_MS = 120000;
const SORT = { id: p => Number(p.id), name: p => norm(p.package_name), status: p => Number(p.status_id), sent: p => p.sent_date || '', created: p => p.created_at || '' };
let cache = null;   // odpowiedzi z API (klucz → obietnica): zmiana szukania / statusu / sortowania nie pobiera ich ponownie
function cached(key, fetch) {
  if (!cache || Date.now() - cache.ms > KEEP_MS) cache = { ms: Date.now(), map: new Map() };
  const m = cache.map;
  if (!m.has(key)) m.set(key, fetch().catch(e => { m.delete(key); throw e; }));
  return m.get(key);
}
const listPage = (st, page, limit) => api('dropshipping:list', { page, limit, from: st.filters.from || undefined, to: st.filters.to || undefined });
const matches = (p, st) => (!st.filters.status || String(p.status_id) === st.filters.status) && (!st.q || matchSearch([p.package_name, p.package_description, p.id], String(st.q)));
const lv = listView({
  id: 'ds', route: '/dropshipping', storeKey: 'dropshipping', noun: ['paczka', 'paczki', 'paczek'], loadingText: 'Wczytuję paczki…',
  columns: [
    { key: 'id', label: 'ID', sort: true, num: true, tip: 'Numer paczki w Selly', cell: p => String(p.id) },
    { key: 'name', label: 'Nazwa', sort: true, tip: 'Nazwa paczki dropshipping', cell: p => el('a', { href: '#/dropshipping/' + p.id, class: 'cell-name' }, p.package_name || '(bez nazwy)') },
    { key: 'status', label: 'Status', sort: true, tip: 'Wstępna → zatwierdzona / wysłana; skasowana = ignorowana', cell: p => pill(p.status_id) },
    { key: 'sent', label: 'Data wysyłki', sort: true, firstDir: 'desc', tip: 'Data, kiedy paczka została (lub ma zostać) wysłana do dostawcy', cell: p => (p.sent_date ? dateStr(p.sent_date).slice(0, 10) : '—') },
    { key: 'created', label: 'Utworzona', sort: true, firstDir: 'desc', tip: 'Kiedy paczkę utworzono', cell: p => dateStr(p.created_at) || '—' },
    { key: 'desc', label: 'Opis', tip: 'Opis paczki (pierwsze znaki)', cell: p => el('td', { class: 'ds-desc', title: p.package_description || null }, (p.package_description || '').slice(0, 80)) },
  ],
  defaultSort: { key: 'created', dir: 'desc' }, sizes: [PAGE], defaultSize: PAGE,
  search: { placeholder: 'Szukaj: nazwa, opis, numer', label: 'Szukaj paczki', tip: 'Szuka po nazwie, opisie i numerze we wszystkich paczkach z wybranego okresu (nie tylko na bieżącej stronie)' },
  filters: [
    { key: 'status', label: 'Status', tip: 'Pokaż tylko paczki w wybranym statusie (ze wszystkich stron wybranego okresu)', options: Object.entries(STATUS).map(([k, s]) => [k, s.label]), all: 'wszystkie' },
    { key: 'from', label: 'Utworzona od', type: 'date', id: 'dsFrom', tip: 'Pokaż paczki utworzone od tego dnia' },
    { key: 'to', label: 'Utworzona do', type: 'date', id: 'dsTo', tip: 'Pokaż paczki utworzone do tego dnia (włącznie)' },
  ],
  load: async st => {
    const period = (st.filters.from || '') + '|' + (st.filters.to || '');
    if (st.q || st.filters.status) {
      const all = await cached('all|' + period, () => allPackages(page => listPage(st, page, FETCH), { limit: FETCH, maxPages: MAX_PAGES }));
      if (all.truncated) flash(null, 'Szukanie objęło pierwsze ' + all.rows.length + ' paczek — zawęź daty „Utworzona od / do”.');
      const rows = all.rows.filter(p => matches(p, st));
      return { rows, total: rows.length, pageSize: Math.max(PAGE, rows.length) };
    }
    return cached(st.page + '|' + period, async () => {
      const r = await listPage(st, st.page, PAGE), rows = r.rows || [], meta = r.meta || {};
      return { rows, total: Math.max(Number(meta.total_count) || 0, rows.length), pageSize: PAGE };
    });
  },
  view: rows => {
    const st = lv.state, key = SORT[st.sort];
    const out = rows.filter(p => matches(p, st));
    return key ? sortRows(out, { value: key, dir: st.dir }) : out;
  },
  open: p => go('dropshipping/' + p.id),
  empty: 'Brak paczek w wybranym okresie.', emptyFiltered: 'Żadna paczka nie pasuje do filtra.',
  errorBox: (e, retry) => el('div', { class: 'empty error', id: 'dsError' }, isUnavailable(e) ? MSG_UNAVAILABLE : 'Nie udało się wczytać: ' + (e.message || e), ' ',
    el('button', { type: 'button', class: 'secondary', onclick: () => { cache = null; retry(); } }, 'Spróbuj ponownie')),
});

// ─── Karta paczki ───────────────────────────────────────────────────────
// Niezapisane na karcie: dane paczki, ilość / magazyn w wierszach i produkty wybrane do dodania. Zapis jednej części odświeża kartę — pozostałe wpisane wartości zostają.
let D = { form: () => ({}), rows: () => ({}), picked: new Map() };
const draftNow = () => ({ form: D.form(), rows: D.rows(), picked: D.picked });
const draftDirty = () => { const d = draftNow(); return Object.keys(d.form).length + Object.keys(d.rows).length + d.picked.size > 0; };
const dropDraft = () => { D = { form: () => ({}), rows: () => ({}), picked: new Map() }; };

/** left(): co z wpisanych wartości zostaje po odświeżeniu (po zapisie jednej części karty); bez niego karta wczytuje się od zera. */
async function loadCard(id, left) {
  // odświeżenie po zapisie, gdy użytkownik jest już na innym ekranie albo w innej paczce: nic nie rysujemy
  if (left && location.hash.split('?')[0] !== '#/dropshipping/' + id) { if (S.note) flash('', S.note, 'error'); S.note = ''; S.landed = null; return; }
  const my = ++S.seq;
  if (!left) { dropDraft(); $('dsBody').replaceChildren(el('div', { class: 'card' }, loadingBox('Wczytuję paczkę…'))); }
  let note = S.note, ok = false; const landed = S.landed; S.note = ''; S.landed = null;
  const showNote = () => { const old = $('dsNote'); if (old) old.remove(); if (note) $('dsBody').prepend(noteBox(note, ok)); };
  try { const r = await api('dropshipping:get', { id }); if (my !== S.seq) return; 
    if (landed && note) {   // zapis bez odpowiedzi: karta pobrana przed chwilą z Selly rozstrzyga
      const is = landed.is(r);
      if (is === true) { note = 'Zapisało się — sprawdziliśmy to w Selly.'; ok = true; }
      if (is === false) { allowRepeat(landed.action); note = 'Nie zapisało się — sprawdziliśmy to w Selly. Wpisane wartości zostały, zapisz jeszcze raz.'; left = d => d; }
    }
    const keep = left ? left(draftNow()) : null;
    // karta odświeżona po zapisie: otwarte „Dodaj produkty” i wpisane tam szukanie zostają (z fokusem)
    const box = left && $('dsAdd'), q = $('dsSearch'), add = box ? { open: box.open, q: q ? q.value : '', focus: document.activeElement === q } : null;
    S.card = r; paintCard(keep); showNote();
    const box2 = $('dsAdd'), q2 = $('dsSearch');
    if (add && box2 && q2) { box2.open = box2.open || add.open; if (add.q) { q2.value = add.q; q2.dispatchEvent(new Event('input')); } if (add.focus) q2.focus({ preventScroll: true }); } }
  catch (e) {
    if (my !== S.seq) return;
    if (!left || !draftDirty()) { $('dsBody').replaceChildren(errorBox(e)); showNote(); return; }
    fail(e, 'Karta nie odświeżyła się'); showNote();   // wpisane wartości zostają na ekranie
    const b = $('dsSave'); if (b) b.disabled = false;
  }
}
const noteBox = (text, ok) => el('div', { class: 'notice ' + (ok ? 'ok' : 'warn'), id: 'dsNote', role: ok ? 'status' : 'alert' }, text);
/** Błąd zapisu na karcie: gdy nie wiadomo, czy Selly go wykonało, pobieramy kartę od nowa i sami mówimy, czy się zapisało (landed: { action, is(karta) }). Wpisane wartości zostają (left). */
function writeFailed(e, what, id, maybe, landed, left = d => d) {
  cache = null;
  if (!uncertainWrite(e)) { fail(e, what); return false; }
  S.landed = landed || null;
  S.note = maybe + ' Poniżej stan pobrany teraz z Selly — sprawdź go, zanim powtórzysz; jeśli zmiany nie widać, odczekaj chwilę i odśwież stronę.';
  loadCard(id, left);
  return true;
}

function packageForm(pk, isNew, typed) {
  const f0 = { package_name: pk.package_name || '', package_description: pk.package_description || '', sent_date: pk.sent_date ? String(pk.sent_date).slice(0, 10) : '', status_id: String(pk.status_id == null ? '0' : pk.status_id) };
  const f = { ...f0, ...(typed || {}) };
  D.form = () => Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== f0[k]));
  const save = async () => {
    if (!f.package_name.trim()) { flash(null, 'Podaj nazwę paczki.'); return; }
    const b = $('dsSave'); b.disabled = true;
    try {
      const fields = isNew ? { ...f } : Object.fromEntries(Object.entries(f).filter(([k, v]) => String(v) !== String(k === 'sent_date' ? (pk.sent_date ? String(pk.sent_date).slice(0, 10) : '') : pk[k] == null ? '' : pk[k])));
      const rows = isNew ? {} : D.rows();   // zmienione ilości i magazyny zapisuje ten sam przycisk
      const wrong = Object.values(rows).some(x => !(Number(x.qty) >= 1)); if (wrong) { flash(null, 'Ilość musi być co najmniej 1.'); b.disabled = false; return; }
      if (!isNew && !Object.keys(fields).length && !Object.keys(rows).length) { flash(null, 'Nic nie zmieniono.'); b.disabled = false; return; }
      const before = isNew ? undefined : String(pk.status_id);
      if (statusNeedsConfirm(before, fields.status_id)) {
        const to = STATUS[fields.status_id];
        const yes = await coreConfirm({ id: 'dsStatusConfirm', title: isNew ? 'Utworzyć paczkę w statusie „' + to.label + '”?' : 'Zmienić status paczki?', focus: 'cancel', danger: fields.status_id === '-1',
          body: 'Paczka „' + f.package_name.trim() + '”\nStatus: ' + (isNew ? '' : 'było „' + ((STATUS[before] || {}).label || before) + '” → będzie ') + '„' + to.label + '”.\n' + to.tip, confirmLabel: 'Zapisz w Selly' });
        if (!yes) { b.disabled = false; return; }
      }
      if (!isNew) {
        const left = { form: { ...fields }, rows: { ...rows } };
        try {
          if (Object.keys(fields).length) { await api('dropshipping:save', { id: pk.id, fields, opId: opId() }); left.form = {}; }
          for (const [rid, x] of Object.entries(rows)) { await api('dropshipping:productSave', { packageId: pk.id, id: rid, fields: { quantity_ordered: Number(x.qty), warehouse_id: Number(x.wh) }, opId: opId() }); delete left.rows[rid]; }
        } catch (e) {
          const keepLeft = d => ({ ...d, form: left.form, rows: left.rows });
          if (!uncertainWrite(e) && (Object.keys(left.rows).length < Object.keys(rows).length || Object.keys(left.form).length < Object.keys(fields).length)) { S.note = 'Zapisano część zmian. Reszty nie: ' + ((e && e.message) || 'błąd'); cache = null; loadCard(pk.id, keepLeft); return; }
          if (!writeFailed(e, 'Nie zapisano', pk.id, 'Nie dostaliśmy odpowiedzi — zmiany mogły się zapisać.', { action: 'dropshipping:save', is: c => cardHas(c, left) }, keepLeft)) b.disabled = false;
          return;
        }
        cache = null; flash(null, 'Zapisano zmiany.');
        loadCard(pk.id, d => ({ ...d, form: {}, rows: {} })); return;
      }
      const here = placeMark(b), r = await api('dropshipping:save', { fields, opId: opId() });
      cache = null; flash(null, 'Paczka utworzona.');
      if (!here()) return;
      dropDraft();
      const nid = r.package && r.package.id; go(nid ? 'dropshipping/' + nid : 'dropshipping');
    } catch (e) {
      cache = null;
      if (!uncertainWrite(e)) { b.disabled = false; fail(e, 'Nie zapisano'); return; }
      // przycisk zostaje wyłączony, dopóki panel nie sprawdzi listy: drugie kliknięcie mogłoby utworzyć drugą paczkę
      const say = (...t) => { const old = $('dsNote'); if (old) old.remove(); const n = noteBox(''); n.replaceChildren(...t); $('dsForm').prepend(n); };
      const again = () => { allowRepeat('dropshipping:save'); b.disabled = false; };
      say('Nie dostaliśmy odpowiedzi — sprawdzam, czy paczka powstała…');
      const day = new Date(Date.now() - 864e5).toISOString().slice(0, 10), nm = f.package_name.trim(); let hit = null;
      const st = await lookTwice(async () => { const l = await api('dropshipping:list', { from: day, limit: 100 }); hit = (l.rows || []).filter(x => String(x.package_name || '').trim() === nm).pop(); return hit || slowWrite(e) || (l.rows || []).length >= 100 ? null : false; });
      if (!b.isConnected) return;
      if (st === 'missing') { again(); say('Paczka nie powstała — sprawdziliśmy to w Selly. Kliknij „Utwórz paczkę” jeszcze raz.'); return; }
      if (hit) {   // nazwa nie jest dowodem: taka paczka mogła być już wcześniej
        say('Nie wiadomo, czy paczka powstała. W Selly jest paczka o tej nazwie: ', el('a', { href: '#/dropshipping/' + hit.id, onclick: dropDraft, title: 'Otwiera tę paczkę — sprawdź datę utworzenia' }, 'nr ' + hit.id + (hit.created_at ? ' z ' + dateStr(hit.created_at) : '')), '. ',
          el('button', { type: 'button', class: 'secondary small', title: 'To inna, wcześniejsza paczka — odblokuje „Utwórz paczkę”', onclick: again }, 'To inna paczka — odblokuj „Utwórz paczkę”')); return;
      }
      say('Nie wiadomo, czy paczka powstała, a Selly teraz nie odpowiada. Zajrzyj na ', el('a', { href: '#/dropshipping', target: '_blank', rel: 'noopener' }, 'listę paczek ↗'), '. ', el('button', { type: 'button', class: 'secondary small', onclick: again }, 'Nie ma jej — odblokuj „Utwórz paczkę”'));
    }
  };
  return el('div', { class: 'ds-form', id: 'dsForm' },
    field('Nazwa paczki', el('input', { type: 'text', id: 'dsName', value: f.package_name, maxlength: '200', oninput: ev => { f.package_name = ev.target.value; } }), 'Nazwa, pod którą paczka jest widoczna w Selly (wymagana)'),
    field('Status', el('select', { id: 'dsStatus', onchange: ev => { f.status_id = ev.target.value; } }, Object.entries(STATUS).map(([k, s]) => el('option', { value: k, selected: k === f.status_id, title: s.tip }, s.label))),
      'Wstępna = w przygotowaniu; zatwierdzona / wysłana = gotowa; skasowana = ignorowana'),
    field('Data wysyłki', dateInput({ id: 'dsSent', value: f.sent_date, label: 'Data wysyłki', title: 'Kiedy paczka została lub zostanie wysłana do dostawcy (może być pusta)', onChange: v => { f.sent_date = v; } }), 'Kiedy paczka została lub zostanie wysłana do dostawcy (może być pusta)'),
    field('Opis', el('textarea', { id: 'dsDesc', rows: '3', maxlength: '2000', oninput: ev => { f.package_description = ev.target.value; } }, f.package_description), 'Notatka do paczki — widoczna w Selly (maks. 2000 znaków)'),
    el('div', { class: 'ord-actions' }, el('a', { class: 'btn-secondary', id: 'dsCancel', href: '#/dropshipping' }, isNew ? 'Anuluj' : 'Wróć do listy'),
      el('button', { type: 'button', class: 'primary', write: 'dropshipping', id: 'dsSave', onclick: save }, isNew ? 'Utwórz paczkę' : 'Zapisz zmiany')));
}

function confirmDialog({ id, title, text, ok, onOk }) {
  return coreConfirm({ id, title, body: text, confirmLabel: ok, danger: true, focus: 'cancel' }).then(yes => { if (yes) onOk(); });
}

function paintCard(keep) {
  const C = S.card, pk = C.package, typed = keep || { form: {}, rows: {}, picked: new Map() };
  if (!pk) { $('dsBody').replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Nie znaleziono paczki.'))); return; }
  const whName = id => ((C.warehouses || []).find(w => String(w.id) === String(id)) || {}).name || (id ? 'magazyn ' + id : '—');
  const editable = String(pk.status_id) !== '-1';
  const rowCtl = [];
  D.picked = typed.picked;
  D.rows = () => Object.fromEntries(rowCtl.filter(x => x.qty.value !== x.qty0 || x.wh.value !== x.wh0).map(x => [x.id, { qty: x.qty.value, wh: x.wh.value }]));
  const prodRows = C.products.map(p => {
    const qty = el('input', { type: 'number', min: '1', max: '100000', class: 'ds-qty', value: String(p.quantity_ordered), 'aria-label': 'Ilość zamówiona', title: 'Ilość zamówiona u dostawcy. Po zmianie: Enter zapisuje wiersz, „Zapisz zmiany” — wszystko naraz.' });
    const wh = el('select', { class: 'ds-wh', 'aria-label': 'Magazyn', title: 'Magazyn, do którego trafi towar z paczki' }, el('option', { value: '0' }, '— brak —'), (C.warehouses || []).map(w => el('option', { value: String(w.id), selected: String(w.id) === String(p.warehouse_id) }, w.name)));
    rowCtl.push({ id: String(p.id), qty, wh, qty0: qty.value, wh0: wh.value });
    const was = typed.rows[p.id]; if (was) { qty.value = was.qty; if ([...wh.options].some(o => o.value === was.wh)) wh.value = was.wh; }
    const sv = el('button', { type: 'button', class: 'secondary small-btn', write: 'dropshipping', hidden: true, title: 'Zapisuje tylko ten wiersz. Wszystkie zmiany naraz: „Zapisz zmiany” u góry (Ctrl+S)', onclick: async () => {
      try { await api('dropshipping:productSave', { packageId: pk.id, id: p.id, fields: { quantity_ordered: Number(qty.value), warehouse_id: Number(wh.value) }, opId: opId() }); flash(null, 'Zapisano pozycję.'); loadCard(pk.id, dropRow(p.id)); } catch (e) { const mine = { [p.id]: { qty: qty.value, wh: wh.value } }; writeFailed(e, 'Nie zapisano', pk.id, 'Nie dostaliśmy odpowiedzi — pozycja mogła się zapisać.', { action: 'dropshipping:productSave', is: c => cardHas(c, { rows: mine }) }); } } }, 'Zapisz');
    const upd = () => { sv.hidden = qty.value === String(p.quantity_ordered) && wh.value === wh0; };
    const wh0 = rowCtl[rowCtl.length - 1].wh0; qty.addEventListener('input', upd); wh.addEventListener('change', upd); upd();
    qty.addEventListener('keydown', ev => { if (ev.key === 'Enter' && !sv.hidden) { ev.preventDefault(); sv.click(); } });
    const del = el('button', { type: 'button', class: 'secondary danger small-btn', write: 'dropshipping', title: 'Usuń produkt z tej paczki (produkt w sklepie zostaje)', onclick: () => confirmDialog({ id: 'dsDelProd', title: 'Usunąć „' + (p.name || 'produkt ' + p.product_id) + '” z paczki?', text: 'Zniknie tylko z tej paczki. Sam produkt w sklepie zostaje.', ok: 'Usuń z paczki',
      onOk: async () => { try { await api('dropshipping:productDelete', { packageId: pk.id, id: p.id, opId: opId() }); flash(null, 'Usunięto z paczki.'); loadCard(pk.id, dropRow(p.id)); } catch (e) { writeFailed(e, 'Nie usunięto', pk.id, 'Nie dostaliśmy odpowiedzi — produkt mógł zostać usunięty z paczki.', { action: 'dropshipping:productDelete', is: c => !(c.products || []).some(x => String(x.id) === String(p.id)) }); } } }) }, 'Usuń');
    return el('tr', { 'data-pid': String(p.id) }, el('td', null, p.name ? el('a', { href: '#/produkty/' + p.product_id, title: 'Otwórz kartę produktu' }, p.name) : el('span', { class: 'muted', title: 'Produktu nie ma jeszcze w kopii panelu (pojawi się po najbliższej synchronizacji z Selly)' }, 'produkt ' + p.product_id)),
      el('td', { 'data-label': 'Kod' }, p.code || '—'), el('td', { 'data-label': 'Ilość' }, qty), el('td', { 'data-label': 'Magazyn' }, wh), el('td', { class: 'ds-act' }, sv, ' ', del));
  });
  $('dsBody').replaceChildren(
    el('section', { class: 'card', id: 'dsCard' }, el('h2', null, pk.package_name || 'Paczka ' + pk.id, ' ', pill(pk.status_id)),
      el('p', { class: 'muted' }, 'Paczka nr ' + pk.id + (pk.created_at ? ' · utworzona ' + dateStr(pk.created_at) : '') + (pk.sent_date ? ' · wysyłka ' + String(pk.sent_date).slice(0, 10) : '')),
      packageForm(pk, false, typed.form),
      el('details', { class: 'bm-opts', id: 'dsDanger' }, el('summary', { title: 'Operacje, których nie da się cofnąć' }, 'Więcej opcji'),
        el('p', { class: 'muted wp-hint' }, 'Usunięcie paczki kasuje ją w Selly razem z listą produktów. Jeśli paczka ma tylko przestać się liczyć, zmień jej status na „skasowana”.'),
        el('button', { type: 'button', class: 'secondary danger', write: 'dropshipping', id: 'dsDelete', title: 'Trwale usuwa paczkę w Selly', onclick: () => confirmDialog({ id: 'dsDelDlg', title: 'Usunąć paczkę „' + (pk.package_name || pk.id) + '”?', text: 'Zostanie trwale usunięta w Selly (razem z ' + cnt(C.total, 'produktem', 'produktami', 'produktami') + '). Tego nie da się cofnąć.', ok: 'Usuń paczkę',
          onOk: async () => { const here = placeMark($('dsCard')); try { await api('dropshipping:delete', { id: pk.id, opId: opId() }); cache = null; flash(null, 'Paczka usunięta.'); if (here()) { dropDraft(); go('dropshipping'); } } catch (e) { writeFailed(e, 'Nie usunięto', pk.id, 'Nie dostaliśmy odpowiedzi — paczka mogła zostać usunięta.'); } } }) }, 'Usuń paczkę'))),
    el('section', { class: 'card', id: 'dsProducts' }, el('h2', null, 'Produkty w paczce ', el('span', { class: 'muted', title: 'Liczba pozycji w tej paczce' }, '(' + C.total + ')')),
      C.truncated ? el('p', { class: 'muted' }, 'Pokazano pierwsze 400 pozycji.') : null,
      prodRows.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'dsProdTable', class: 'lv-table lv-cards' }, el('thead', null, el('tr', null,
        el('th', null, el('span', { title: 'Nazwa produktu z kopii panelu (dane z Selly)' }, 'Produkt')), el('th', null, el('span', { title: 'Kod producenta' }, 'Kod')),
        el('th', null, el('span', { class: 'tip', title: 'Ile sztuk zamówiono u dostawcy w tej paczce' }, 'Ilość')), el('th', null, el('span', { class: 'tip', title: 'Magazyn, do którego trafi towar' }, 'Magazyn')), el('th', { title: 'Zapis zmian w wierszu i usunięcie produktu z paczki' }, 'Akcje'))),
        el('tbody', null, ...prodRows))) : emptyState({ id: 'dsNoProducts', text: 'Ta paczka nie ma jeszcze produktów.', hint: editable ? 'Dodaj je wyszukiwarką poniżej.' : '' }),
      editable ? addProducts(pk, C) : el('p', { class: 'muted' }, 'Paczka jest skasowana — zmień jej status, aby dodawać produkty.')));
}

const dropRow = id => d => ({ ...d, rows: Object.fromEntries(Object.entries(d.rows).filter(([k]) => k !== String(id))) });

/** Wyszukiwarka produktów (baza panelu) + lista do dodania + zapis jednym zapytaniem. */
function addProducts(pk, C) {
  const picked = D.picked;   // product_id → { id, name, code, qty, wh }
  const defWh = (C.warehouses || []).length ? String(C.warehouses[0].id) : '0';
  const results = el('div', { id: 'dsResults', class: 'ds-results' }), queue = el('div', { id: 'dsQueue', class: 'ds-queue' });
  const paintQueue = () => {
    queue.replaceChildren(...[...picked.values()].map(x => el('div', { class: 'ds-q', 'data-id': x.id }, el('span', { class: 'ds-q-name' }, x.name || 'produkt ' + x.id),
      el('input', { type: 'number', min: '1', max: '100000', value: String(x.qty), class: 'ds-qty', 'aria-label': 'Ilość', title: 'Ile sztuk dodać do paczki', oninput: ev => { x.qty = Number(ev.target.value); } }),
      el('select', { class: 'ds-wh', 'aria-label': 'Magazyn', title: 'Magazyn, do którego trafi towar', onchange: ev => { x.wh = ev.target.value; } }, el('option', { value: '0' }, '— brak —'), (C.warehouses || []).map(w => el('option', { value: String(w.id), selected: String(w.id) === x.wh }, w.name))),
      el('button', { type: 'button', class: 'secondary small-btn', title: 'Usuń z listy do dodania', 'aria-label': 'Usuń z listy do dodania: ' + (x.name || 'produkt ' + x.id), onclick: () => { picked.delete(x.id); paintQueue(); } }, '✕'))));
    const b = $('dsAddBtn'); if (b) { b.disabled = !picked.size; b.textContent = picked.size ? 'Dodaj do paczki (' + picked.size + ')' : 'Dodaj do paczki'; }
  };
  let findSeq = 0;
  const search = async q => {
    const my = ++findSeq;
    if (q.trim().length < 2) { results.replaceChildren(); return; }
    try {
      const r = await api('products:list', { q: q.trim(), pageSize: 10 });
      if (my !== findSeq) return;   // wynik wcześniejszego szukania
      results.replaceChildren(...(r.rows || []).map(p => el('button', { type: 'button', class: 'secondary ds-res', 'data-id': String(p.id), title: 'Dodaj do listy produktów do paczki', onclick: () => { if (!picked.has(String(p.id))) picked.set(String(p.id), { id: String(p.id), name: p.name, code: p.code, qty: 1, wh: defWh }); paintQueue(); } }, p.name + (p.code ? ' · ' + p.code : ''))),
        (r.rows || []).length ? null : el('span', { class: 'muted' }, 'Nic nie znaleziono.'));
    } catch (e) { if (my === findSeq) results.replaceChildren(el('span', { class: 'empty error' }, e.message)); }
  };
  let t = 0;
  const added = (c, items, e) => { const is = rowsAdded(C.products, c.products, items, { id: 'id', qty: 'quantity_ordered' }); return is === false && (C.truncated || c.truncated || slowWrite(e)) ? null : is; };
  const input = el('input', { type: 'search', id: 'dsSearch', placeholder: 'szukaj produktu: nazwa, kod, EAN', 'aria-label': 'Szukaj produktu do dodania', title: 'Wpisz co najmniej 2 znaki — szukamy w bazie produktów panelu',
    oninput: ev => { clearTimeout(t); t = setTimeout(() => search(ev.target.value), 300); } });
  const add = el('button', { type: 'button', class: 'primary', write: 'dropshipping', id: 'dsAddBtn', disabled: true, onclick: async () => {
    const items = [...picked.values()].map(x => ({ product_id: Number(x.id), quantity_ordered: Number(x.qty), warehouse_id: Number(x.wh) }));
    if (items.some(x => !(x.quantity_ordered >= 1))) { flash(null, 'Ilość musi być co najmniej 1.'); return; }
    add.disabled = true;
    try { await api('dropshipping:productsAdd', { packageId: pk.id, items, opId: opId() }); flash(null, 'Dodano ' + cnt(items.length, 'produkt', 'produkty', 'produktów') + ' do paczki.'); loadCard(pk.id, d => ({ ...d, picked: new Map() })); } catch (e) {
      if (!writeFailed(e, 'Nie dodano', pk.id, 'Nie dostaliśmy odpowiedzi — produkty mogły się dodać do paczki.', { action: 'dropshipping:productsAdd', is: c => added(c, items, e) }, d => ({ ...d, picked: new Map() }))) add.disabled = false;
    }
  } }, 'Dodaj do paczki');
  if (picked.size) queueMicrotask(paintQueue);   // lista przeniesiona po odświeżeniu karty (przycisk musi być już na stronie)
  return el('details', { class: 'bm-opts', id: 'dsAdd', open: !C.products.length || picked.size > 0 }, el('summary', { title: 'Dodaj produkty do tej paczki' }, 'Dodaj produkty do paczki'), el('div', { class: 'ds-add' }, input, results, queue, add));
}

// ─── Moduł ──────────────────────────────────────────────────────────────
function header() {
  const r = S.route;
  const actions = [];
  if (r) actions.push(el('a', { class: 'btn-secondary', id: 'dsBack', href: '#/dropshipping', title: 'Wróć do listy paczek' }, '← Lista paczek'));
  if (r !== 'nowa') actions.push(el('a', { class: 'btn-primary', write: 'dropshipping', id: 'dsNew', href: '#/dropshipping/nowa', title: 'Utwórz nową paczkę dropshipping w Selly' }, 'Nowa paczka'));
  return pageToolbar({ title: 'Dropshipping', sub: 'Paczki zamawiane u dostawców i produkty w paczkach — zmiany zapisują się w Selly', actions });
}
function mountRoute() {
  S.seq++; lv.stop();
  const r = S.route;
  dropDraft();
  S.root.replaceChildren(header(), el('div', { id: 'dsBody' }));
  guardForm($('dsBody'), draftDirty);
  // „Zapisz zmiany (N)”: przycisk mówi, ile zmian zapisze — także ilości i magazyny z tabeli niżej
  const count = () => { const b = $('dsSave'); if (!b || S.route === 'nowa' || b.disabled) return; const d = draftNow(), n = Object.keys(d.form).length + Object.keys(d.rows).length; b.textContent = n ? 'Zapisz zmiany (' + n + ')' : 'Zapisz zmiany'; };
  for (const t of ['input', 'change']) $('dsBody').addEventListener(t, () => queueMicrotask(count));
  registerListKeys({ screen: 'dropshipping', table: 'dsTable', back: 'dsBack', extra: [{ keys: ['n'], label: 'N', desc: 'Nowa paczka', id: 'dsNew' }] });
  if (r === 'nowa') { $('dsBody').replaceChildren(el('section', { class: 'card', id: 'dsCard' }, el('h2', null, 'Nowa paczka'), packageForm({ status_id: '0' }, true))); return; }
  if (/^\d+$/.test(r)) { loadCard(r); return; }
  $('dsBody').replaceChildren(lv.node);
  lv.mount(S.query);
}
export default {
  id: 'dropshipping',
  title: 'Dropshipping',
  routes: ['', '<id>', 'nowa'],
  mount(root, params) {
    S.root = root; S.route = (params && params.parts && params.parts[0]) || ''; S.query = params && params.query;
    mountRoute();
  },
  unmount() { S.seq++; lv.stop(); cache = null; S.note = ''; },
};
