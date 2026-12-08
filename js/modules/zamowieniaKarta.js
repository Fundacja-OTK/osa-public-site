// Karta zamówienia z edycją (moduł Zamówienia): sekcje edytowalne, pozycje z edycją inline, dodawanie produktu, podsumowanie płatności, faktury.
// Backend: orders:update / orders:updateItem / orders:addItem / orders:invoices / orders:invoiceUpdate / orders:get, products:list (wyszukiwarka produktów).
import { gateWrite, el, flash, money, dateStr, fullName, dl, sellyLink, store, debounce, dateInput, copyToClipboard, toggleSwitch, thumb, plural } from '../core/ui.js?v=20641ff';
// poniższe moduły są już wczytane przez listę zamówień / powłokę (bez dodatkowych plików na starcie karty)
import { photoSrc } from '../core/photo.js?v=20641ff';
import { neighborRecord } from '../core/shortcuts.js?v=20641ff';
import { payState, payNoteOf, orderSteps } from '../lib/payState.js?v=20641ff';
import { deliveryTag, paymentTag } from '../lib/orderCells.js?v=20641ff';
import { sameValue } from '../core/dirty.js?v=20641ff';
import { askConfirm } from '../core/confirm.js?v=20641ff';
import { api, ctx, canWriteSection } from '../core/client.js?v=20641ff';
import { invoiceEditor, invNumber, invValue, invStatusPill, isOverdue, issueUrl, printButton } from './zamowieniaFakturyKit.js?v=20641ff';
// pola z formularza Selly i usuwanie pozycji: moduł ładowany dopiero przy użyciu (budżet zapytań strony — tests/e2e/perf)
const kartaSelly = () => import('./zamowieniaKartaSelly.js?v=20641ff');
function itemDeleteButton(C, p) {
  if (!(ctx.boot && ctx.boot.isAdmin) || p.product_order_id == null) return null;
  const btn = gw(el('button', { type: 'button', class: 'secondary danger small-btn', id: 'ordItemDel-' + p.product_order_id,
    title: 'Usuwa tę pozycję z zamówienia w Selly (tylko administrator panelu; formularzem Selly, po potwierdzeniu). API Selly nie pozwala usuwać pozycji.' }, 'Usuń…'));
  btn.addEventListener('click', () => kartaSelly().then(m => m.deleteItem(C, p, money, btn)).catch(e => flash('', 'Nie udało się: ' + (e.message || 'błąd'), 'error')));
  return btn;
}
function sellyFieldsCard(C) {
  const body = el('div', { class: 'ord-sf-body' });
  const host = el('details', { class: 'card ord-selly-fields', id: 'ordSellyFields' },
    el('summary', { title: 'Pola karty zamówienia, których API Selly nie zapisuje — panel zmienia je formularzem Selly na Twojej sesji (tylko zmienione pola, po podglądzie i potwierdzeniu)' },
      'Opiekun, data sprzedaży, paczka i inne pola z Selly'), body);
  let started = false;
  host.addEventListener('toggle', () => {
    if (!host.open || started) return;
    started = true;
    kartaSelly().then(m => m.mountSellyFields(C, body)).catch(e => { started = false; body.replaceChildren(el('div', { class: 'notice warn' }, 'Nie udało się wczytać: ' + (e.message || 'błąd'))); });
  });
  return { host };
}
const gw = e => gateWrite(e, 'zamowienia');   // bez prawa zmian w sekcji: wyszarzone z podpowiedzią (core/ui.js)

const EDIT_KEY = 'osa-ord-edit';
const r2 = n => Math.round(n * 100) / 100;
const num = v => Number(String(v == null ? '' : v).trim().replace(',', '.'));
const isMoney = v => String(v).trim() !== '' && isFinite(num(v)) && num(v) >= 0;
const fmtIn = n => String(r2(n)).replace('.', ',');
const str = v => (v == null ? '' : String(v));
const dayOf = d => (d ? String(d).slice(0, 10) : '');
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// ─── Wyszukiwarka produktów (karta: dodawanie pozycji; lista: filtr „Produkt”) ──

/** { node, clear() }; onPick(wiersz z products:list: id, name, code, price, qty, hasVariants). */
export function productPicker({ id, onPick, placeholder, tip }) {
  let seq = 0;
  const list = el('div', { class: 'ord-pick-list', hidden: true, role: 'listbox', 'aria-label': 'Wyniki wyszukiwania produktów' });
  const input = el('input', { type: 'search', id, placeholder: placeholder || 'Szukaj produktu: nazwa, kod, EAN…', 'aria-label': 'Szukaj produktu', autocomplete: 'off',
    title: tip || 'Wpisz co najmniej 2 znaki: nazwę, kod lub EAN produktu', oninput: debounce(() => search(), 250) });
  async function search() {
    const q = input.value.trim(), my = ++seq;
    if (q.length < 2) { list.hidden = true; list.replaceChildren(); return; }
    list.hidden = false; list.replaceChildren(el('div', { class: 'muted small ord-pick-msg' }, 'Szukam…'));
    try {
      const r = await api('products:list', { q, pageSize: 10 });
      if (my !== seq) return;
      const rows = r.rows || [];
      list.replaceChildren(...(rows.length ? rows.map(p => el('button', { type: 'button', role: 'option', class: 'ord-pick-item', 'data-pid': p.id,
        title: 'Wybierz: ' + p.name + (p.code ? ' (' + p.code + ')' : ''), onclick: () => { list.hidden = true; input.value = ''; onPick(p); } },
      el('strong', null, p.name || ('Produkt ' + p.id)), el('span', { class: 'muted small' }, [p.code, p.price != null && p.price !== '' ? money(p.price) + ' zł' : '', p.qty != null ? 'stan: ' + p.qty : ''].filter(Boolean).join(' · ')))) :
        [el('div', { class: 'muted small ord-pick-msg' }, 'Brak produktów pasujących do „' + q + '”.')]));
    } catch (e) { if (my === seq) list.replaceChildren(el('div', { class: 'notice error ord-pick-msg' }, 'Nie udało się wyszukać produktów: ' + (e.message || 'błąd'))); }
  }
  return { node: el('div', { class: 'ord-pick' }, input, list), input, clear: () => { input.value = ''; list.hidden = true; list.replaceChildren(); } };
}

// ─── Sumy ───────────────────────────────────────────────────────────────────

export function orderTotals(o) {
  const items = (o.products || []).reduce((a, p) => a + (isFinite(Number(p.price_total)) && p.price_total !== '' && p.price_total != null ? Number(p.price_total) : (Number(p.price_with_tax) || 0) * (Number(p.quantity) || 0)), 0);
  const delivery = Number(o.delivery_price) || 0, payment = Number(o.payment_price) || 0, discount = Number(o.discount_price) || 0, paid = Number(o.paid_price) || 0;
  const total = r2(items + delivery + payment - discount);
  return { items: r2(items), delivery, payment, discount, total, paid, diff: r2(total - paid) };
}

// ─── Pola formularza ────────────────────────────────────────────────────────

const CHECKS = {
  email: v => (v && !EMAIL.test(v) ? { err: true, msg: 'To nie wygląda na poprawny adres e-mail (np. jan@domena.pl).' } : null),
  money: v => (!isMoney(v) && String(v).trim() !== '' ? { err: true, msg: 'Podaj kwotę jako liczbę nieujemną, np. 12,50.' } : null),
  postcode: v => (v && !/^\d{2}-\d{3}$/.test(v) ? { err: false, msg: 'Kod pocztowy zwykle ma format 00-000 (możesz zapisać mimo to).' } : null),
  nip: v => { const d = String(v || '').replace(/^PL/i, '').replace(/\D/g, ''); return v && d.length !== 10 ? { err: false, msg: 'NIP zwykle ma 10 cyfr (możesz zapisać mimo to).' } : null; },
};

function buildControl(C, f, o) {
  const raw = f.get ? f.get(o) : o[f.k];
  let orig = f.type === 'flag' ? (Number(raw) ? '1' : '0') : f.type === 'date' ? dayOf(raw) : f.type === 'number' ? (raw == null || raw === '' ? '' : fmtIn(Number(raw))) : str(raw);
  const id = 'ordF-' + f.k;
  let ctl;
  if (f.type === 'select') {
    const opts = (f.options(C) || []).map(x => ({ value: String(x.id), label: x.name }));
    if (orig && !opts.some(x => x.value === orig)) opts.push({ value: orig, label: '#' + orig + ' (obecna)' });
    ctl = el('select', { id }, el('option', { value: '' }, '— nie wybrano —'), opts.map(x => el('option', { value: x.value }, x.label)));
    ctl.value = orig;
  } else if (f.type === 'flag') {
    ctl = el('input', { type: 'checkbox', id, checked: orig === '1' });
  } else if (f.type === 'textarea') {
    ctl = el('textarea', { id, rows: '3', class: f.cls || null }, orig);
  } else {
    ctl = f.type === 'date' ? dateInput({ id, value: orig, label: f.label, title: f.tip }) : el('input', { type: 'text', id, inputmode: f.type === 'number' ? 'decimal' : null, autocomplete: 'off', value: orig, list: f.list || null });
  }
  const val = () => (f.type === 'flag' ? (ctl.checked ? '1' : '0') : f.type === 'select' || f.type === 'date' ? ctl.value : ctl.value.trim());
  const changed = () => {
    const v = val();
    if (f.type === 'number') { const a = v === '' ? '' : r2(num(v)), b = orig === '' ? '' : r2(num(orig)); return a !== b && !(a === '' && b === ''); }
    if (f.type === 'select') return v !== '' && v !== orig;
    if (f.type === 'flag' || f.type === 'date') return v !== orig;
    return !sameValue('text', v, orig);   // CRLF z Selly vs LF w polu, spacje na końcach — to nie zmiana
  };
  const send = () => { const v = val(); return f.type === 'number' ? (v === '' ? 0 : r2(num(v))) : f.type === 'flag' ? (v === '1' ? 1 : 0) : f.type === 'select' ? (f.text ? v : Number(v)) : v; };
  return { ctl, val, changed, send, orig, f };
}

// ─── Podgląd zmian przed zapisem ────────────────────────────────────────────

const EMPTY = '(puste)';
/** Wartość pola w czytelnej postaci (podgląd zmian): etykieta opcji, tak/nie, kwota w zł. */
function showVal(c, v) {
  const f = c.f;
  if (f.type === 'flag') return v === '1' ? 'tak' : 'nie';
  if (v === '' || v == null) return EMPTY;
  if (f.type === 'select') { const o = [...c.ctl.options].find(x => x.value === v); return o ? o.textContent : v; }
  if (f.type === 'number') return money(num(v)) + ' zł';
  return String(v);
}

/**
 * Podgląd zmian: lista „co: było → będzie” + „Zatwierdź i zapisz w Selly” / „Wróć do edycji”.
 * rows: [[etykieta, było, będzie]]; onConfirm() — błąd (wyjątek) zostaje w podglądzie, można ponowić albo wrócić.
 */
export function previewBox(key, rows, { onConfirm, onBack, note }) {
  const err = el('div', { class: 'notice error', role: 'alert', hidden: true });
  const back = el('button', { type: 'button', class: 'secondary', id: 'ordBackEdit-' + key, title: 'Wraca do formularza — nic nie zostało zapisane', 'data-kbd': 'Esc', onclick: () => onBack() }, 'Wróć do edycji');
  const ok = gw(el('button', { type: 'button', class: 'primary', id: 'ordConfirm-' + key, title: 'Zapisuje w Selly dokładnie zmiany z listy powyżej', 'data-kbd': 'Ctrl S' }, 'Zatwierdź i zapisz w Selly'));
  ok.addEventListener('click', async () => {
    const label = ok.textContent;
    ok.disabled = back.disabled = true; ok.textContent = 'Zapisuję…'; err.hidden = true;
    try { await onConfirm(); } catch (e) {
      err.textContent = 'Nie udało się zapisać: ' + (e.message || 'błąd') + '. Nic nie zostało utracone — spróbuj ponownie albo wróć do edycji.';
      err.hidden = false; ok.disabled = back.disabled = false; ok.textContent = label;
    }
  });
  const box = el('div', { class: 'ord-preview', id: 'ordPreview-' + key, role: 'region', 'aria-label': 'Podgląd zmian przed zapisem' },
    el('div', { class: 'ord-preview-h' }, 'Sprawdź zmiany przed zapisem (' + rows.length + ')'),
    el('ul', { class: 'ord-diff' }, rows.map(([label, was, will]) => el('li', null, el('span', { class: 'ord-diff-l' }, label), ' ',
      el('span', { class: 'ord-diff-old', title: 'Obecna wartość w Selly' }, String(was)), el('span', { class: 'ord-diff-arr', 'aria-label': 'zmieni się na' }, ' → '),
      el('strong', { class: 'ord-diff-new', title: 'Nowa wartość po zapisie' }, String(will))))),
    note || null, err, el('div', { class: 'ord-actions' }, back, ok));
  // Esc w podglądzie = „Wróć do edycji” (nic nie zostało zapisane)
  box.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !back.disabled) { ev.preventDefault(); ev.stopPropagation(); onBack(); } });
  // Podgląd na środek ekranu (formularz znika, strona się przesuwa; przyklejony nagłówek nie może go zasłonić) i fokus na „Zatwierdź”
  setTimeout(() => { try { box.scrollIntoView({ block: 'center' }); ok.focus({ preventScroll: true }); } catch (e) { /* bez przewijania */ } }, 0);
  return box;
}

/** Sekcja formularza: podgląd z przyciskiem „Edytuj” albo od razu pola (tryb „Domyślnie w trybie edycji”). cfg: { id, title, sub, fields, view(o), extraView(o), attention } */
function section(C, cfg) {
  const host = el('div', { class: 'card ord-sec' + (cfg.attention ? ' ord-sec-attn' : ''), id: 'ordSec-' + cfg.id });
  let editing = C.editDefault, ctls = [], errBox = null, saveBtn = null, flag = null;
  const sec = { host, dirty: () => editing && ctls.some(c => c.changed()), render, setEditing };

  const checkOne = c => {
    const chk = c.f.check ? CHECKS[c.f.check](c.val()) : null;
    if (c.warn) { c.warn.textContent = chk ? chk.msg : ''; c.warn.className = 'ord-warn' + (chk && chk.err ? ' err' : ''); c.warn.hidden = !chk; }
    return chk;
  };
  const refreshState = () => {
    const n = ctls.filter(c => c.changed()).length, blocked = ctls.some(c => { const k = checkOne(c); return k && k.err; });
    if (saveBtn) { saveBtn.disabled = !n || blocked; saveBtn.title = !n ? 'Nie ma zmian do zapisania' : blocked ? 'Popraw zaznaczone pola, aby zapisać' : 'Pokaże podgląd zmienionych pól (' + n + ') — zapis w Selly dopiero po zatwierdzeniu'; }
    if (flag) flag.hidden = !n;
    const asShip = ctls.find(c => c.f.k === 'invoice_as_ship');
    if (asShip) for (const c of ctls) if (/^invoice_(company|nip|first|last|post|city|addr)/.test(c.f.k)) { c.ctl.disabled = asShip.ctl.checked; c.ctl.title = asShip.ctl.checked ? 'Wyłączone: dane do faktury są takie same jak adres wysyłki' : ''; }
  };
  // Fokus po przełączeniu: „Edytuj” → pierwsze pole formularza; „Anuluj” / zapis → z powrotem na „Edytuj” tej sekcji
  const focusAfter = () => setTimeout(() => {
    const t = editing ? (ctls[0] && ctls[0].ctl) : host.querySelector('#ordEdit-' + cfg.id);
    if (t && t.isConnected && !t.disabled) t.focus({ preventScroll: true });
  }, 0);
  function setEditing(on) { editing = on; render(); focusAfter(); }

  // Zapis po potwierdzeniu w podglądzie; błąd → wyjątek (zostaje w podglądzie z możliwością ponowienia)
  async function save(changed) {
    const fields = {};
    for (const c of changed) fields[c.f.k] = c.send();
    await api('orders:update', { id: C.id, fields });
    flash('', 'Zapisano w Selly: ' + cfg.title.toLowerCase() + ' (' + changed.length + ' ' + (changed.length === 1 ? 'pole' : 'pól') + ')');
    editing = C.editDefault;
    try { await C.refresh(); } catch (e) { /* zapis się udał; dane odświeży ponowne otwarcie karty */ }
    sec.render(); focusAfter();
  }

  function render() {
    const o = C.o;
    const head = (actions) => el('div', { class: 'card-head ord-sec-head' }, el('div', null, el('h2', null, cfg.title), cfg.sub ? el('div', { class: 'sub' }, cfg.sub) : null), actions);
    host.classList.toggle('ord-sheet', editing && !C.editDefault);   // telefon: edycja sekcji w pełnoekranowym arkuszu (CSS ≤ 640 px)
    if (!editing) {
      ctls = [];
      host.classList.toggle('ord-sec-empty', !!(cfg.isEmpty && cfg.isEmpty(o)));
      host.replaceChildren(head(gw(el('button', { type: 'button', class: 'secondary', id: 'ordEdit-' + cfg.id, title: 'Edytuj: ' + cfg.title.toLowerCase() + ' (przed zapisem w Selly pokażemy podgląd zmian)', onclick: () => setEditing(true) }, 'Edytuj'))),
        cfg.view(o), cfg.extraView ? cfg.extraView(o) : null);
      return;
    }
    host.classList.remove('ord-sec-empty');
    ctls = cfg.fields.map(f => buildControl(C, f, o));
    errBox = el('div', { class: 'notice error', role: 'alert', hidden: true });
    flag = el('span', { class: 'ord-dirty tip', hidden: true, title: 'W tej sekcji są niezapisane zmiany' }, '● niezapisane zmiany');
    saveBtn = gw(el('button', { type: 'button', class: 'primary', id: 'ordSave-' + cfg.id, 'data-kbd': 'Enter / Ctrl S', onclick: () => showPreview() }, 'Zapisz…'));
    const cancel = el('button', { type: 'button', class: 'secondary', id: 'ordCancel-' + cfg.id, title: 'Odrzuć zmiany w tej sekcji', 'data-kbd': C.editDefault ? null : 'Esc', onclick: () => setEditing(false) }, 'Anuluj');
    const pv = el('div', { hidden: true });
    let form = null, actions = null;
    function showPreview() {
      const changed = ctls.filter(c => c.changed());
      if (!changed.length || ctls.some(c => { const k = checkOne(c); return k && k.err; })) { refreshState(); return; }
      errBox.hidden = true; form.hidden = actions.hidden = true; pv.hidden = false;
      pv.replaceChildren(previewBox(cfg.id, changed.map(c => [c.f.label, showVal(c, c.orig), showVal(c, c.val())]), {
        onConfirm: () => save(changed),
        onBack: () => { pv.hidden = true; pv.replaceChildren(); form.hidden = actions.hidden = false; refreshState(); if (!saveBtn.disabled) saveBtn.focus({ preventScroll: true }); },
      }));
    }
    form = el('div', { class: 'ord-form' }, ctls.map(c => {
      c.warn = el('div', { class: 'ord-warn', hidden: true, role: 'status' });
      const lab = el('span', { class: 'ord-f-l' + (c.f.tip ? ' tip' : '') }, c.f.label);
      const wrap = el('label', { class: 'ord-f' + (c.f.wide ? ' wide' : '') + (c.f.type === 'flag' ? ' flag' : ''), title: c.f.tip || null }, c.f.type === 'flag' ? [c.ctl, lab] : [lab, c.ctl]);
      c.ctl.addEventListener('input', refreshState); c.ctl.addEventListener('change', refreshState);
      return el('div', { class: 'ord-fw' + (c.f.wide ? ' wide' : '') }, wrap, c.f.after ? c.f.after(c, C) : null, c.warn);
    }));
    actions = el('div', { class: 'ord-actions' }, cancel, saveBtn);
    // Klawiatura jak w formularzu: Enter w polu = „Zapisz…” (podgląd zmian, nic jeszcze nie trafia do Selly); Esc = „Anuluj” (gdy są zmiany — pytamy „Odrzucić zmiany?”)
    form.addEventListener('keydown', async ev => {
      const t = ev.target;
      if (ev.defaultPrevented) return;
      if (ev.key === 'Enter' && ctls.some(c => c.ctl === t) && t.matches('input:not([type=checkbox]):not([type=radio])') && !ev.isComposing) { ev.preventDefault(); if (!saveBtn.disabled) showPreview(); }
      else if (ev.key === 'Escape' && !C.editDefault) {
        ev.preventDefault();
        if (!ctls.some(c => c.changed()) || await askConfirm('Odrzucić zmiany?\n\nZmienione pola w sekcji „' + cfg.title + '” nie zostaną zapisane.', { title: 'Odrzucić zmiany?', confirmLabel: 'Odrzuć' })) setEditing(false);
      }
    });
    host.replaceChildren(head(flag), errBox, form, actions, pv);
    refreshState();
  }
  render();
  return sec;
}

// ─── Pozycje ────────────────────────────────────────────────────────────────

function itemsCard(C) {
  const host = el('div', { class: 'card', id: 'ordItemsCard' });
  let editing = C.editDefault, rows = [], addOpen = false, show = { disc: true, cmt: true, wh: true };
  const discOf = p => { const b = Number(p.pricetax_without_discount) || 0, pr = Number(p.price_with_tax) || 0; return b > pr ? r2((1 - pr / b) * 100) : 0; };
  const sec = { host, dirty: () => editing && rows.some(r => r.fields()), render, setEditing: on => { editing = on; render(); } };
  const vatName = id => { const v = (C.meta.vat || []).find(x => String(x.id) === String(id)); return v ? v.name : (id == null || id === '' ? '—' : '#' + id); };

  function mkRow(p, idx) {
    const price0 = Number(p.price_with_tax) || 0, qty0 = Number(p.quantity) || 0;
    const hasBase = p.pricetax_without_discount != null && p.pricetax_without_discount !== '' && Number(p.pricetax_without_discount) > 0;
    const row = { p, base: hasBase ? Number(p.pricetax_without_discount) : price0, qty0, price0 };
    const disc0 = row.base > price0 ? r2((1 - price0 / row.base) * 100) : 0;
    row.disc0 = disc0;
    const pid = p.product_order_id;
    const tag = k => 'ordItem' + k + '-' + pid;
    row.qty = el('input', { type: 'text', inputmode: 'numeric', class: 'ord-in qty', id: tag('Qty'), value: String(qty0), 'aria-label': 'Nowa ilość: ' + (p.name || ''), title: 'Nowa ilość sztuk (liczba całkowita większa od 0)' });
    row.disc = el('input', { type: 'text', inputmode: 'decimal', class: 'ord-in disc', id: tag('Disc'), value: disc0 ? fmtIn(disc0) : '0', 'aria-label': 'Rabat %: ' + (p.name || ''), title: 'Rabat w procentach od ceny przed rabatem (' + money(row.base) + ' zł). Zmiana rabatu od razu przelicza cenę.' });
    row.price = el('input', { type: 'text', inputmode: 'decimal', class: 'ord-in price', id: tag('Price'), value: fmtIn(price0), 'aria-label': 'Cena brutto: ' + (p.name || ''), title: 'Cena jednostkowa brutto po rabacie. Zmiana ceny od razu przelicza rabat.' });
    row.vat = el('select', { class: 'ord-in vat', id: tag('Vat'), 'aria-label': 'Stawka VAT: ' + (p.name || ''), title: 'Stawka VAT pozycji' },
      el('option', { value: '' }, p.vat_rate_id == null || p.vat_rate_id === '' ? '—' : vatName(p.vat_rate_id)), (C.meta.vat || []).filter(v => String(v.id) !== String(p.vat_rate_id)).map(v => el('option', { value: String(v.id) }, v.name)));
    row.vat.value = '';
    if (p.vat_rate_id != null && p.vat_rate_id !== '') { row.vat.firstChild.value = String(p.vat_rate_id); row.vat.value = String(p.vat_rate_id); }
    row.comment = el('input', { type: 'text', class: 'ord-in cmt', id: tag('Cmt'), value: str(p.personel_comment), 'aria-label': 'Komentarz: ' + (p.name || ''), title: 'Wewnętrzny komentarz do pozycji (niewidoczny dla klienta)' });
    row.nv = el('td', { class: 'n nw ord-nv', 'data-label': 'Nowa wartość (zł)' });
    row.err = el('div', { class: 'ord-warn err', hidden: true });
    const calc = () => { const q = parseInt(row.qty.value, 10), pr = num(row.price.value); row.nv.textContent = q > 0 && isMoney(row.price.value) ? money(q * pr) : '—'; };
    row.disc.addEventListener('input', () => { const d = num(row.disc.value); if (row.disc.value.trim() !== '' && isFinite(d) && d >= 0 && d <= 100) { row.price.value = fmtIn(row.base * (1 - d / 100)); } after(); });
    row.price.addEventListener('input', () => {
      if (isMoney(row.price.value)) { const pr = num(row.price.value); if (pr > row.base) row.base = pr; row.disc.value = row.base > 0 ? fmtIn((1 - pr / row.base) * 100) : '0'; } after();
    });
    for (const x of [row.qty, row.vat, row.comment]) { x.addEventListener('input', after); x.addEventListener('change', after); }
    function after() { calc(); row.tr.classList.toggle('chg', !!row.fields()); updateFoot(); sec.onChange && sec.onChange(); }
    row.fields = () => {
      const f = {}, q = parseInt(row.qty.value, 10), pr = num(row.price.value);
      if (String(q) === row.qty.value.trim() && q > 0 && q !== qty0) f.quantity = q;
      if (isMoney(row.price.value) && r2(pr) !== r2(price0)) { f.price_with_tax = r2(pr); if (!hasBase || r2(row.base) !== r2(Number(p.pricetax_without_discount))) f.pricetax_without_discount = r2(row.base); }
      if (row.vat.value !== '' && row.vat.value !== String(p.vat_rate_id == null ? '' : p.vat_rate_id)) f.vat_rate_id = Number(row.vat.value);
      if (row.comment.value.trim() !== str(p.personel_comment)) f.personel_comment = row.comment.value.trim();
      return Object.keys(f).length ? f : null;
    };
    row.invalid = () => {
      const q = parseInt(row.qty.value, 10);
      if (!(String(q) === row.qty.value.trim() && q > 0)) return 'Ilość musi być liczbą całkowitą większą od 0 (usunięcie pozycji — w panelu Selly).';
      if (!isMoney(row.price.value)) return 'Cena musi być liczbą nieujemną, np. 12,50.';
      const d = num(row.disc.value); if (!isFinite(d) || d < 0 || d > 100) return 'Rabat musi być między 0 a 100%.';
      return '';
    };
    // zdjęcie z kopii panelu (wiersz listy zamówień — C.photos, dochodzi po chwili); brak zdjęć w całym zamówieniu = bez pustych kwadratów
    const ph = editing ? null : el('span', { class: 'ord-it-ph' });
    row.photo = () => { if (ph) ph.replaceChildren(thumb(C.photos.get(String(p.product_id)) || '', p.name, 44)); };
    row.photo();
    const sub = [p.producer_code || p.symbol, textFeat(p.variant_features)].filter(Boolean).join(' · ');
    const nm = el('div', { class: 'ord-it-name' }, ph, el('div', { class: 'ord-it-txt' }, el('div', { class: 'cell-name' }, p.name || '—'),
      sub ? el('div', { class: 'cell-sub' }, sub) : null, row.err,
      editing ? null : itemDeleteButton(C, p)));   // usunięcie pozycji formularzem Selly — tylko administrator panelu (zamowieniaKartaSelly.js)
    row.tr = el('tr', { 'data-pid': pid },
      el('td', { class: 'n ord-it-nr' }, String(idx + 1)), el('td', { class: 'ord-it-prod' }, nm), el('td', { class: 'n', 'data-label': 'Ilość' }, str(p.quantity)),
      editing ? el('td', { 'data-label': 'Nowa ilość' }, row.qty) : null,
      editing ? el('td', { 'data-label': 'Rabat %' }, row.disc) : show.disc ? el('td', { class: 'n', 'data-label': 'Rabat' }, disc0 ? fmtIn(disc0) + '%' : '') : null,
      editing ? el('td', { 'data-label': 'Cena brutto (zł)' }, row.price) : el('td', { class: 'n nw', 'data-label': 'Cena brutto (zł)' }, money(p.price_with_tax)),
      editing ? el('td', { 'data-label': 'VAT' }, row.vat) : el('td', { 'data-label': 'VAT' }, vatName(p.vat_rate_id)),
      el('td', { class: 'n nw ord-it-val', 'data-label': 'Wartość (zł)' }, money(p.price_total)),
      editing ? row.nv : null,
      editing ? el('td', { 'data-label': 'Komentarz' }, row.comment) : show.cmt ? el('td', { 'data-label': 'Komentarz' }, str(p.personel_comment)) : null,
      show.wh ? el('td', { 'data-label': 'Magazyn wg Selly' }, (p.warehouses || []).map(w => (w.name || w.warehouse_id) + ' × ' + w.quantity).join(', ')) : null);
    calc();
    return row;
  }
  const textFeat = v => (v == null ? '' : typeof v === 'object' ? (Array.isArray(v) ? v.map(textFeat).filter(Boolean).join(', ') : Object.values(v).map(textFeat).filter(Boolean).join(', ')) : String(v));

  let foot = null;
  function updateFoot() {
    if (!foot) return;
    const saved = orderTotals(C.o).items;
    const nu = rows.reduce((a, r) => { const q = parseInt(r.qty.value, 10), pr = num(r.price.value); return a + (q > 0 && isMoney(r.price.value) ? q * pr : (Number(r.p.price_total) || 0)); }, 0);
    const changed = editing && rows.some(r => r.fields());
    const tail = (show.cmt ? 1 : 0) + (show.wh ? 1 : 0);
    foot.replaceChildren(el('td', { colspan: String(editing ? 7 : 5 + (show.disc ? 1 : 0)), class: 'n ord-it-sumlbl' }, el('strong', null, 'Razem pozycje')), el('td', { class: 'n nw' }, el('strong', { id: 'ordItemsSum' }, money(saved))),
      editing ? el('td', { class: 'n nw', title: 'Suma pozycji po wprowadzonych (jeszcze niezapisanych) zmianach' }, changed ? el('strong', { id: 'ordItemsNew' }, money(r2(nu))) : '') : null, tail ? el('td', { colspan: String(tail), class: 'ord-it-tail' }) : null);
  }

  // Opis zmian pozycji do podglądu: [etykieta, było, będzie]
  function diffRows(r) {
    const f = r.fields() || {}, nm = r.p.name || ('Pozycja ' + r.p.product_order_id), out = [];
    if ('quantity' in f) out.push([nm + ' — ilość', String(r.qty0), String(f.quantity)]);
    if ('price_with_tax' in f) {
      const d = num(r.disc.value);
      if (isFinite(d) && r2(d) !== r2(r.disc0)) out.push([nm + ' — rabat', fmtIn(r.disc0) + '%', fmtIn(d) + '%']);
      out.push([nm + ' — cena brutto', money(r.price0) + ' zł', money(f.price_with_tax) + ' zł']);
    }
    if ('vat_rate_id' in f) out.push([nm + ' — VAT', vatName(r.p.vat_rate_id), vatName(f.vat_rate_id)]);
    if ('personel_comment' in f) out.push([nm + ' — komentarz', str(r.p.personel_comment) || EMPTY, f.personel_comment || EMPTY]);
    return out;
  }
  const lockInputs = on => {
    for (const r of rows) for (const x of [r.qty, r.disc, r.price, r.vat, r.comment]) x.disabled = on;
    for (const x of host.querySelectorAll('#ordBulkItems input, #ordBulkItems select, #ordBulkItems button')) x.disabled = on;
  };

  // „Zapisz zmiany w pozycjach…” → walidacja → podgląd (pola zablokowane) → zatwierdzenie → zapis
  function preview(actions, pv, box) {
    const todo = rows.filter(r => r.fields());
    let bad = 0;
    for (const r of todo) { const m = r.invalid(); r.err.hidden = !m; r.err.textContent = m; if (m) bad++; }
    if (bad) { flash('', 'Popraw zaznaczone pozycje, aby zapisać'); return; }
    if (!todo.length) return;
    box.hidden = true; lockInputs(true); actions.hidden = true; pv.hidden = false;
    pv.replaceChildren(previewBox('items', todo.flatMap(diffRows), {
      note: todo.length > 1 ? el('p', { class: 'muted small' }, 'Selly zapisuje pozycje po jednej (' + todo.length + ' zapisy). Jeśli któraś się nie zapisze, pokażemy którą.') : null,
      onBack: () => { pv.hidden = true; pv.replaceChildren(); actions.hidden = false; lockInputs(false); },
      onConfirm: () => runSave(todo),
    }));
  }

  async function runSave(todo) {
    const fails = []; let done = 0;
    for (const r of todo) {
      try { await api('orders:updateItem', { id: C.id, productOrderId: String(r.p.product_order_id), fields: r.fields() }); done++; } catch (e) { fails.push((r.p.name || r.p.product_order_id) + ' — ' + (e.message || 'błąd')); }
    }
    if (!done) throw new Error(fails.join('; '));   // nic się nie zapisało → błąd zostaje w podglądzie
    flash('', 'Pozycje: zapisano ' + done + ' z ' + todo.length + (fails.length ? ', błędy: ' + fails.length : ''));
    try { await C.refresh(); } catch (e) { /* karta zostaje; dane odświeży ponowne otwarcie */ }
    editing = C.editDefault; render();
    if (fails.length) { const b = host.querySelector('#ordItemsMsg'); if (b) { b.hidden = false; b.replaceChildren(el('strong', null, 'Nie zapisano ' + fails.length + ' z ' + todo.length + ' pozycji:'), el('ul', null, fails.map(f => el('li', null, f)))); } }
  }

  // „Zmień wszystkie pozycje naraz” (jak „Ustaw rabat na produkty” i „Zmień VAT” w Selly) — wypełnia pola, zapis jak zwykle (podgląd → zatwierdzenie)
  function bulkTools() {
    const disc = el('input', { type: 'text', inputmode: 'decimal', id: 'ordBulkDisc', class: 'ord-in disc', placeholder: '%', 'aria-label': 'Rabat % dla wszystkich pozycji' });
    const vat = el('select', { id: 'ordBulkVat', class: 'ord-in vat', 'aria-label': 'Stawka VAT dla wszystkich pozycji' }, el('option', { value: '' }, '— wybierz —'), (C.meta.vat || []).map(v => el('option', { value: String(v.id) }, v.name)));
    const fire = (x, ev) => x.dispatchEvent(new Event(ev, { bubbles: true }));
    return el('details', { class: 'ord-bulk-items', id: 'ordBulkItems' },
      el('summary', { title: 'Ustaw ten sam rabat albo tę samą stawkę VAT we wszystkich pozycjach naraz. Pola wypełnią się od razu, a zapis — jak zwykle, po podglądzie zmian.' }, 'Zmień wszystkie pozycje naraz ▾'),
      el('div', { class: 'ord-add-row' },
        el('label', { class: 'ord-f' }, el('span', { class: 'ord-f-l tip', title: 'Rabat w procentach liczony od ceny przed rabatem każdej pozycji' }, 'Rabat % na wszystkie'), disc),
        el('button', { type: 'button', class: 'secondary small-btn', id: 'ordBulkDiscApply', title: 'Wpisuje ten rabat we wszystkich pozycjach i przelicza ich ceny', onclick: () => {
          const d = num(disc.value);
          if (disc.value.trim() === '' || !isFinite(d) || d < 0 || d > 100) { flash('', 'Rabat musi być liczbą od 0 do 100'); return; }
          for (const r of rows) { r.disc.value = fmtIn(d); fire(r.disc, 'input'); }
        } }, 'Przelicz'),
        el('label', { class: 'ord-f' }, el('span', { class: 'ord-f-l' }, 'VAT na wszystkie'), vat),
        el('button', { type: 'button', class: 'secondary small-btn', id: 'ordBulkVatApply', title: 'Ustawia wybraną stawkę VAT we wszystkich pozycjach (kwoty netto przeliczy Selly)', onclick: () => {
          if (!vat.value) { flash('', 'Wybierz stawkę VAT'); return; }
          for (const r of rows) { if (![...r.vat.options].some(o => o.value === vat.value)) r.vat.append(el('option', { value: vat.value }, vatName(vat.value))); r.vat.value = vat.value; fire(r.vat, 'change'); }
        } }, 'Ustaw')));
  }

  function addPanel() {
    const box = el('div', { class: 'ord-add', id: 'ordAddBox' });
    const picked = el('div', { class: 'ord-add-form', hidden: true });
    let prod = null;
    const picker = productPicker({ id: 'ordAddSearch', onPick: p => {
      prod = p; picked.hidden = false;
      qty.value = '1'; price.value = p.price != null && p.price !== '' ? fmtIn(Number(p.price)) : ''; cmt.value = ''; vat.value = '';
      title.textContent = p.name + (p.code ? ' (' + p.code + ')' : '');
      varNote.hidden = !Number(p.hasVariants);
      err.hidden = true; qty.focus();
    } });
    const title = el('strong', { id: 'ordAddName' });
    const varNote = el('div', { class: 'notice warn', hidden: true }, 'Ten produkt ma warianty. Panel dodaje pozycję bez wyboru wariantu — jeśli Selly go wymaga, dodaj tę pozycję w panelu Selly.');
    const qty = el('input', { type: 'text', inputmode: 'numeric', id: 'ordAddQty', class: 'ord-in qty', value: '1', 'aria-label': 'Ilość' });
    const price = el('input', { type: 'text', inputmode: 'decimal', id: 'ordAddPrice', class: 'ord-in price', 'aria-label': 'Cena brutto', title: 'Cena brutto za sztukę — domyślnie cena produktu; puste = cena z Selly' });
    const vat = el('select', { id: 'ordAddVat', class: 'ord-in vat', 'aria-label': 'Stawka VAT', title: 'Puste = stawka domyślna produktu w Selly' }, el('option', { value: '' }, 'domyślna'), (C.meta.vat || []).map(v => el('option', { value: String(v.id) }, v.name)));
    const cmt = el('input', { type: 'text', id: 'ordAddCmt', class: 'ord-in cmt', placeholder: 'Komentarz (opcjonalnie)', 'aria-label': 'Komentarz do pozycji' });
    const err = el('div', { class: 'notice error', role: 'alert', hidden: true });
    const submit = gw(el('button', { type: 'button', class: 'primary', id: 'ordAddSubmit', onclick: async () => {
      const q = parseInt(qty.value, 10);
      if (!(String(q) === qty.value.trim() && q > 0)) { err.textContent = 'Ilość musi być liczbą całkowitą większą od 0.'; err.hidden = false; return; }
      if (price.value.trim() !== '' && !isMoney(price.value)) { err.textContent = 'Cena musi być liczbą nieujemną.'; err.hidden = false; return; }
      const fields = { product_id: Number(prod.id), quantity: q };
      if (price.value.trim() !== '') fields.price_with_tax = r2(num(price.value));
      if (vat.value) fields.vat_rate_id = Number(vat.value);
      if (cmt.value.trim()) fields.personel_comment = cmt.value.trim();
      submit.disabled = true; err.hidden = true;
      try { await api('orders:addItem', { id: C.id, fields }); flash('', 'Dodano produkt do zamówienia'); addOpen = false; await C.refresh(); render(); }
      catch (e) { err.textContent = 'Nie udało się dodać produktu: ' + (e.message || 'błąd'); err.hidden = false; submit.disabled = false; }
    } }, 'Dodaj do zamówienia'));
    picked.append(title, varNote, el('div', { class: 'ord-add-row' },
      el('label', { class: 'ord-f' }, el('span', { class: 'ord-f-l' }, 'Ilość'), qty), el('label', { class: 'ord-f' }, el('span', { class: 'ord-f-l tip', title: 'Domyślnie cena produktu z katalogu' }, 'Cena brutto (zł)'), price),
      el('label', { class: 'ord-f' }, el('span', { class: 'ord-f-l' }, 'Stawka VAT'), vat), el('label', { class: 'ord-f grow' }, el('span', { class: 'ord-f-l' }, 'Komentarz'), cmt)), err, el('div', { class: 'ord-actions' }, submit));
    box.append(el('div', { class: 'ord-f-l' }, 'Dodaj produkt do zamówienia'), picker.node, picked);
    return box;
  }

  function render() {
    const prods = C.o.products || [];
    // podgląd: kolumny „Rabat”, „Komentarz”, „Magazyn” tylko, gdy którakolwiek pozycja ma w nich dane; edycja — zawsze wszystkie
    host.classList.toggle('ord-sheet', editing && !C.editDefault);
    show = editing ? { disc: true, cmt: true, wh: true } : { disc: prods.some(p => discOf(p) > 0), cmt: prods.some(p => str(p.personel_comment)), wh: prods.some(p => (p.warehouses || []).length) };
    rows = prods.map(mkRow);
    const addBtn = gw(el('button', { type: 'button', class: 'secondary', id: 'ordAddToggle', disabled: sec.dirty(), title: 'Wyszukaj produkt i dodaj go jako nową pozycję zamówienia', onclick: () => { addOpen = !addOpen; render(); } }, addOpen ? 'Zwiń dodawanie' : 'Dodaj produkt'));
    const msg = el('div', { class: 'notice warn', id: 'ordItemsMsg', hidden: true });
    const pv = el('div', { hidden: true });
    let actions = null;
    const saveBtn = gw(el('button', { type: 'button', class: 'primary', id: 'ordSave-items', disabled: true, onclick: () => preview(actions, pv, msg) }, 'Zapisz zmiany w pozycjach…'));
    const dirtyFlag = el('span', { class: 'ord-dirty tip', hidden: true, title: 'W pozycjach są niezapisane zmiany' }, '● niezapisane zmiany');
    sec.onChange = () => {
      const n = rows.filter(r => r.fields()).length;
      saveBtn.disabled = !n; dirtyFlag.hidden = !n; addBtn.disabled = !!n;
      saveBtn.title = n ? 'Pokaże podgląd zmian w pozycjach (' + n + ') — zapis w Selly dopiero po zatwierdzeniu' : 'Nie ma zmian do zapisania';
      addBtn.title = n ? 'Najpierw zapisz lub anuluj zmiany w pozycjach' : 'Wyszukaj produkt i dodaj go jako nową pozycję zamówienia';
    };
    const th = (label, tip, cls, tipped) => el('th', { class: cls || null }, el('span', { title: tip, class: tipped ? 'tip' : null }, label));
    const head = el('tr', null, th('Nr', 'Numer pozycji w zamówieniu', 'n'), th('Produkt', 'Nazwa produktu, kod i wariant'),
      th('Ilość', 'Zamówiona liczba sztuk (zapisana w Selly)', 'n', true), editing ? th('Nowa ilość', 'Wpisz nową ilość — zapisze się po kliknięciu „Zapisz zmiany w pozycjach”', null, true) : null,
      editing || show.disc ? th('Rabat %', editing ? 'Rabat od ceny przed rabatem. Zmiana rabatu od razu przelicza cenę, a zmiana ceny — rabat.' : 'Rabat od ceny przed rabatem', editing ? null : 'n', true) : null,
      th('Cena brutto (zł)', 'Cena jednostkowa brutto po rabacie', editing ? null : 'n'), th('VAT', 'Stawka VAT pozycji'),
      th('Wartość (zł)', 'Zapisana wartość pozycji: cena razy ilość', 'n', true), editing ? th('Nowa wartość (zł)', 'Wartość po wprowadzonych zmianach (liczona na żywo, jeszcze niezapisana)', 'n', true) : null,
      show.cmt ? th('Komentarz', 'Wewnętrzny komentarz do pozycji') : null, show.wh ? th('Magazyn wg Selly', 'Z którego magazynu Selly pobiera towar (według przypisania w Selly, nie według ruchów z panelu)', null, true) : null);
    foot = el('tr');
    const body = el('tbody', null, rows.map(r => r.tr));
    updateFoot();
    host.replaceChildren(
      el('div', { class: 'card-head ord-sec-head' }, el('div', null, el('h2', null, 'Pozycje (' + prods.length + ')'),
        editing ? el('div', { class: 'sub' }, 'Zmień ilość, rabat, cenę, VAT lub komentarz — wartości przeliczają się na żywo. ',
          ctx.boot && ctx.boot.isAdmin ? el('span', { class: 'muted' }, 'Usunięcie pozycji: przycisk „Usuń…” przy pozycji (poza trybem edycji).')
            : sellyLink('Usunięcie pozycji — w panelu Selly ↗', C.sellyUrl, 'API Selly nie pozwala usuwać pozycji zamówienia, a z panelu usuwa je tylko administrator — otwiera to zamówienie w panelu Selly w nowej karcie')) : null),
      el('div', { class: 'ord-head-actions' }, dirtyFlag, addBtn, editing ? null : gw(el('button', { type: 'button', class: 'secondary', id: 'ordEdit-items', title: 'Edytuj pozycje: ilość, cenę, rabat, VAT, komentarz', disabled: !prods.length, onclick: () => sec.setEditing(true) }, 'Edytuj pozycje')))),
      addOpen ? addPanel() : null, editing && prods.length > 1 ? bulkTools() : null, msg,
      prods.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'ordItems', class: editing ? 'ord-it-edit' : 'ord-it-view' + ([...C.photos.values()].some(Boolean) ? '' : ' no-ph') }, el('thead', null, head), body, el('tfoot', null, foot))) : el('div', { class: 'empty' }, 'Zamówienie nie ma pozycji.'),
      editing && prods.length ? (actions = el('div', { class: 'ord-actions' }, saveBtn, el('button', { type: 'button', class: 'secondary', id: 'ordCancel-items', title: 'Odrzuć niezapisane zmiany w pozycjach', onclick: () => sec.setEditing(false) }, 'Anuluj'))) : null, pv);
    sec.onChange();
  }
  render();
  // zdjęcia pozycji dochodzą z wiersza listy (kopia panelu) — podmiana w miejscu, bez przerysowania tabeli (edycja nie traci fokusu)
  C.onRow.push(() => { for (const r of rows) r.photo(); const t = host.querySelector('#ordItems.ord-it-view'); if (t) t.classList.toggle('no-ph', ![...C.photos.values()].some(Boolean)); });
  return sec;
}

// ─── Podsumowanie płatności ─────────────────────────────────────────────────

function totalsCard(C) {
  const host = el('div', { class: 'card', id: 'ordTotals' });
  function render() {
    const t = orderTotals(C.o), tip = (label, text) => el('span', { class: 'tip', title: text }, label);
    let verdict;
    if (Math.abs(t.diff) < 0.005) verdict = el('strong', { class: 'ord-ok', id: 'ordPayState' }, 'Opłacone w całości');
    else if (t.diff > 0) verdict = el('strong', { class: 'ord-under', id: 'ordPayState', title: 'Wartość zamówienia jest większa niż kwota zapłacona' }, 'Niedopłata: ' + money(t.diff) + ' zł');
    else verdict = el('strong', { class: 'ord-over', id: 'ordPayState', title: 'Zapłacono więcej niż wartość zamówienia' }, 'Nadpłata: ' + money(-t.diff) + ' zł');
    host.replaceChildren(el('div', { class: 'card-head' }, el('h2', null, 'Podsumowanie płatności'), el('div', { class: 'sub' }, 'Liczone z zapisanych danych zamówienia (po zapisie zmian odświeża się samo).')),
      dl([[tip('Pozycje (zł)', 'Suma wartości wszystkich pozycji'), money(t.items)], [tip('Dostawa (zł)', 'Koszt dostawy'), money(t.delivery)],
        t.payment ? [tip('Koszt płatności (zł)', 'Dopłata za wybrany sposób płatności (np. pobranie)'), money(t.payment)] : null,
        [tip('Rabat (zł)', 'Rabat na całe zamówienie — odejmowany od sumy'), t.discount ? '− ' + money(t.discount) : money(0)],
        [tip('Razem do zapłaty (zł)', 'Pozycje + dostawa + koszt płatności − rabat'), el('strong', { id: 'ordTotalSum' }, money(t.total))], [tip('Zapłacono (zł)', 'Kwota, którą Selly uznaje za zapłaconą'), el('span', { id: 'ordPaidSum' }, money(t.paid))], ['Stan', verdict],
        parentTotalsRow(C)]));
  }
  render();
  C.onSplit.push(render);
  return { host, render, dirty: () => false, setEditing: () => {} };
}

// ─── Faktury ────────────────────────────────────────────────────────────────

// Rodzaje dokumentów włączone w panelu (invoices:forms; Strażnik Selly) — wspólne dla kart, odświeżane co minutę; brak prawa / błąd = {} (tylko faktura VAT)
let kindsCache = null;
const invoiceKinds = () => {
  if (!kindsCache || Date.now() - kindsCache.ms > 60e3) kindsCache = { ms: Date.now(), p: api('invoices:forms', {}).then(r => (r && r.kinds) || {}).catch(() => ({})) };
  return kindsCache.p;
};
function invoicesCard(C) {
  const host = el('div', { class: 'card', id: 'ordInvoices' });
  const pick = (inv, keys) => { for (const k of keys) if (inv[k] != null && inv[k] !== '') return inv[k]; return ''; };
  // Wystawianie: formularz Selly „Utworzenie faktury do zamówienia” na sesji użytkownika (fakturaWystaw.js → invoices:issue) — numer i dane
  // sprzedawcy nadaje Selly (nie REST API, które wymagałoby wpisania numeru ręcznie). Korekta i usunięcie: w Selly (administrator).
  // Paragon, faktura wFirma i korekta (tylko administrator): przyciski tylko, gdy Strażnik Selly odnalazł i sprawdził formularz (invoices:forms);
  // inaczej jeden link „… — zrób to w Selly ↗” z powodem w podpowiedzi.
  const admin = String(C.sellyUrl || '').split('?')[0];
  const issueHost = el('div', { id: 'ordInvIssueHost' });
  const openIssue = (kind, invoiceId) => async () => { if (issueHost.firstChild) return; const { issuePanel } = await import('./fakturaWystaw.js?v=20641ff');   // leniwie: karta bez dodatkowego pliku na starcie
    if (!issueHost.firstChild) issueHost.replaceChildren(issuePanel({ orderId: C.id, kind, invoiceId, onDone: () => load(), onClose: () => issueHost.replaceChildren() })); };
  const issueBtn = gateWrite(el('button', { type: 'button', class: 'secondary', id: 'ordInvIssue',
    title: 'Pokazuje podgląd faktury VAT przygotowanej przez Selly dla tego zamówienia (numer, nabywca, pozycje, VAT) i pozwala ją wystawić po potwierdzeniu',
    onclick: openIssue('vat') }, 'Wystaw fakturę…'), 'faktury');
  const kindBtn = (kind, id, label, tip) => gateWrite(el('button', { type: 'button', class: 'secondary', id, title: tip, onclick: openIssue(kind) }, label), 'faktury');
  const isAdmin = !!(ctx.boot && ctx.boot.isAdmin);
  let kinds = {};
  const on = k => !!(kinds[k] && kinds[k].enabled);
  const fallback = only => {
    const off = only.filter(k => kinds[k] && !kinds[k].enabled && !(kinds[k].adminOnly && !isAdmin));
    if (!off.length || !/^https:\/\//.test(String(C.sellyUrl || ''))) return null;
    const names = off.map(k => kinds[k].title).join(', ');
    return sellyLink(names + ' — zrób to w Selly ↗', C.sellyUrl, names + ': ' + (kinds[off[0]].reason || 'niedostępne w panelu') + ' Otwiera to zamówienie w Selly (nowa karta).');
  };
  const linksFor = hasActive => el('div', { class: 'ord-actions' },
    hasActive ? null : issueBtn,
    !hasActive && on('receipt') ? kindBtn('receipt', 'ordInvReceipt', 'Wystaw paragon…', 'Podgląd paragonu przygotowanego przez Selly (pozycje, kwoty) i wystawienie po potwierdzeniu') : null,
    !hasActive && on('wfirma') ? kindBtn('wfirma', 'ordInvWfirma', 'Faktura wFirma…', 'Podgląd faktury, którą Selly wystawi przez integrację z wFirma, i wystawienie po potwierdzeniu') : null,
    fallback(hasActive ? ['correction'] : ['receipt', 'wfirma']),
    hasActive && isAdmin ? sellyLink('Korekta / usunięcie w Selly ↗', issueUrl(admin, C.id), 'Tylko administrator: korekta i usunięcie faktury są w panelu Selly (numeracja korekt). Otwiera fakturę tego zamówienia w nowej karcie.') : null,
    hasActive ? null : sellyLink('Wystaw w Selly ↗', issueUrl(admin, C.id), 'Otwiera w nowej karcie ekran Selly „Utworzenie faktury do zamówienia” — gdy trzeba zmienić pozycje, kwoty albo dane nabywcy przed wystawieniem'),
    el('a', { href: '#/zamowienia/faktury', class: 'btn-link', id: 'ordInvAll', title: 'Lista faktur ze wszystkich zamówień: filtry, rozliczenia, eksport' }, 'Wszystkie faktury →'));
  let links = linksFor(false);
  const refresh = el('button', { type: 'button', class: 'small-btn secondary', id: 'ordInvRefresh', title: 'Pobiera faktury tego zamówienia z Selly jeszcze raz (np. po wystawieniu faktury w Selly)', onclick: () => load() }, '↻ Odśwież');
  const head = el('div', { class: 'card-head' }, el('h2', null, 'Faktury i paragon'), el('div', { class: 'sub' }, 'Dokumenty sprzedaży tego zamówienia z Selly: wystawienie faktury VAT, wydruk i rozliczenie.'), refresh);
  const o = C.o || {};
  const receipt = o.receipt_number ? dl([[el('span', { class: 'tip', title: 'Numer paragonu zapisany w zamówieniu w Selly' }, 'Paragon'), el('span', { id: 'ordReceipt' }, String(o.receipt_number) + (o.receipt_date ? ' (' + dayOf(o.receipt_date) + ')' : ''))]]) : null;
  const editHost = el('div', { id: 'ordInvEditHost' });
  const splitInv = el('div', { id: 'ordSplitInvHost' });   // zamówienie wydzielone: faktura z komentarza „** ” albo zamówienia źródłowego
  C.onSplit.push(() => splitInv.replaceChildren(splitInvoiceBox(C) || ''));
  async function load() {
    host.replaceChildren(head, receipt, splitInv, el('p', { class: 'muted small' }, 'Pobieram faktury…'));
    editHost.replaceChildren();
    try {
      const [r, k] = await Promise.all([api('orders:invoices', { id: C.id }), invoiceKinds()]);
      kinds = k;
      const list = r.invoices || [];
      links = linksFor(list.some(i => Number(i.status_id) !== 4));
      C.inv = { active: list.some(i => Number(i.status_id) !== 4), count: list.length };
      for (const fn of C.onInv) { try { fn(); } catch (e) { /* nagłówek nie psuje sekcji faktur */ } }
      const cols = [['Numer', 'Numer faktury (prefiks + numer + sufiks)'], ['Data', 'Data wystawienia'], ['Wartość (zł)', 'Wartość faktury (brutto)'],
        ['Zapłacono (zł)', 'Kwota zapłacona za fakturę (pole „Zapłacono za fakturę” w Selly)'], ['Termin', 'Termin płatności z faktury'], ['Status', 'Stan rozliczenia faktury w Selly'], ['Działania', 'Działania']];
      const openEdit = inv => editHost.replaceChildren(invoiceEditor({ orderId: C.id, inv, key: 'c' + inv.invoice_id,
        onSaved: () => load(), onClose: () => editHost.replaceChildren() }));
      host.replaceChildren(head, receipt, splitInv, list.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'ordInvTable' }, el('thead', null, el('tr', null, cols.map(([h, t], i) => el('th', { class: [2, 3].includes(i) ? 'n' : null }, el('span', { title: t, class: t !== h ? 'tip' : null }, h))))),
        el('tbody', null, list.map(inv => { const v = invValue(inv) ?? pick(inv, ['price', 'total', 'value']);
          return el('tr', { 'data-inv': String(inv.invoice_id) }, el('td', { class: 'nw' }, invNumber(inv)),
            el('td', { class: 'nw' }, dateStr(pick(inv, ['created_at', 'date', 'issue_date', 'invoice_date', 'created']))), el('td', { class: 'n nw' }, v === '' || v == null ? '' : money(v)),
            el('td', { class: 'n nw' }, inv.paid == null || inv.paid === '' ? '' : money(inv.paid)),
            el('td', { class: 'nw' + (isOverdue(inv.status_id, inv.payment_deadline) ? ' inv-late' : ''), title: isOverdue(inv.status_id, inv.payment_deadline) ? 'Termin płatności minął, a faktura nie jest rozliczona' : null }, dayOf(inv.payment_deadline)),
            el('td', null, invStatusPill(inv.status_id)),
            el('td', { class: 'nw inv-acts' }, printButton('ordInvPrint-' + inv.invoice_id, async () => inv, { orderNumber: o.order_number }),
              Number(inv.status_id) === 4 ? null : gw(el('button', { type: 'button', class: 'small-btn secondary', id: 'ordInvEdit-' + inv.invoice_id,
                title: 'Zmień status rozliczenia, kwotę zapłaconą, termin lub formę płatności i uwagi (numer i pozycje bez zmian)', onclick: () => openEdit(inv) }, 'Rozliczenie')),
              Number(inv.status_id) === 4 || !on('correction') ? null : gateWrite(el('button', { type: 'button', class: 'small-btn secondary', id: 'ordInvCorr-' + inv.invoice_id,
                title: 'Tylko administrator: korekta „in minus” tej faktury (mniejsza ilość albo kwota pozycji) formularzem Selly — z podglądem zmian na każdej pozycji',
                onclick: openIssue('correction', String(inv.invoice_id)) }, 'Korekta…'), 'faktury'))); })))) :
        el('div', { class: 'empty' }, 'Do tego zamówienia nie wystawiono faktur.'), editHost, links, issueHost);
    } catch (e) { host.replaceChildren(head, receipt, splitInv, el('div', { class: 'notice warn', role: 'status' }, 'Nie udało się pobrać faktur z Selly: ' + (e.message || 'błąd')), links); }
  }
  load();
  return { host };
}

// ─── Co zostaje w Selly (brak zapisu w REST API, spec. 1.11) ─────────────────

const SELLY_ONLY = [
  ['Usuwanie pozycji z zamówienia (poza administratorem panelu)', 'API pozwala pozycje dodawać i zmieniać, ale nie usuwać. Administrator panelu usuwa pozycję przyciskiem „Usuń…” przy pozycji (formularzem Selly).'],
  ['Usuwanie faktury; paragon, korekta i faktura wFirma — dopóki Strażnik Selly ich nie włączy', 'Numerację prowadzi Selly. Fakturę VAT wystawisz w sekcji „Faktury i paragon” (formularzem Selly); paragon, fakturę wFirma i korektę (administrator) — tamże, gdy Strażnik Selly odnajdzie i sprawdzi ich formularze w Selly.'],
  ['Paragon (numer i data), komentarz do zdarzenia', 'Numerację paragonów prowadzi Selly; komentarz zdarzenia może wysłać e-mail do klienta. Opiekuna, datę sprzedaży, paczkę i wagę, notatkę grupową i zaplanowaną zmianę statusu zmienisz w sekcji „Opiekun, data sprzedaży, paczka i inne pola z Selly”.'],
  ['Załączniki i SMS do klienta', 'Brak takich operacji w API; panel nie wysyła wiadomości do klienta.'],
  ['Ceny zakupu pozycji w magazynach', 'Brak zapisu w API zamówień.'],
  ['Wydruki (zamówienie, list przewozowy, do magazynu), utworzenie reklamacji lub zwrotu', 'Funkcje panelu Selly bez odpowiednika w API.'],
];
function sellyOnlyCard(C) {
  return el('details', { class: 'card ord-selly-only', id: 'ordSellyOnly' },
    el('summary', { title: 'Lista rzeczy z karty zamówienia Selly, których panel OSA nie zmienia, bo API Selly na to nie pozwala' }, 'Czego tu nie zmienisz (tylko w panelu Selly) ▾'),
    el('ul', null, SELLY_ONLY.map(([what, why]) => el('li', null, el('strong', null, what), ' — ', el('span', { class: 'muted' }, why)))),
    sellyLink('Otwórz to zamówienie w panelu Selly ↗', C.sellyUrl, 'Otwiera to zamówienie w panelu administracyjnym Selly w nowej karcie'));
}

// ─── Karta ──────────────────────────────────────────────────────────────────

// Bloki adresu i kontaktu (dane osobowe z Selly — tylko el() / textContent, nic nie logujemy)
const ADDR_KEYS = ['first_name', 'last_name', 'company', 'address', 'postcode', 'city', 'country'];
const clean = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
/** Części adresu (prefiks ship / invoice): puste pola pomijane, bez pustych linii. */
export function addrParts(o, p) {
  const g = k => clean(o[p + '_' + k]);
  return { name: fullName(g('first_name'), g('last_name')), company: g('company'), nip: g('nip'), street: g('address'), city: fullName(g('postcode'), g('city')), country: g('country') };
}
/** Czy dane do faktury pokrywają się z adresem wysyłki (flaga Selly albo te same pola adresu — wielkość liter i spacje bez znaczenia). */
export function invoiceSameAsShip(o) {
  if (Number(o.invoice_as_ship)) return true;
  const n = (p, k) => clean(o[p + '_' + k]).toLowerCase();
  if (!ADDR_KEYS.some(k => n('invoice', k))) return false;
  return ADDR_KEYS.every(k => n('invoice', k) === n('ship', k));
}
/** Adres jako tekst do schowka: linie bez pustych. */
export const addrText = a => [a.name, a.company, a.nip ? 'NIP ' + a.nip : '', a.street, a.city, a.country].filter(Boolean).join('\n');
const copyBtn = (text, what, id) => el('button', { type: 'button', class: 'ghost small-btn ord-copy', id: id || null, title: 'Kopiuj ' + what + ' do schowka', 'aria-label': 'Kopiuj ' + what,
  onclick: () => copyToClipboard(String(text), null, 'Skopiowano: ' + what) }, '⧉');
/** Karta adresu: mała etykieta, imię i nazwisko / firma wyraźnie, ulica / kod i miasto / kraj w osobnych liniach, „Kopiuj adres”. */
function addrCard(o, p, label, id) {
  const a = addrParts(o, p), head = a.name || a.company, lines = [a.street, a.city, a.country].filter(Boolean);
  if (!head && !lines.length && !a.nip) return el('p', { class: 'muted', id: id || null }, 'Brak danych adresowych.');
  return el('div', { class: 'ord-addr', id: id || null },
    el('div', { class: 'ord-addr-top' }, el('div', { class: 'ord-eyebrow' }, label), copyBtn(addrText(a), 'adres', id ? id + 'Copy' : null)),
    head ? el('div', { class: 'ord-addr-name' }, head) : null,
    a.name && a.company ? el('div', { class: 'ord-addr-co' }, a.company) : null,
    a.nip ? el('div', { class: 'ord-addr-meta' }, 'NIP ', el('span', { class: 'ord-code' }, a.nip)) : null,
    lines.map(l => el('div', { class: 'ord-addr-line' }, l)));
}
/** Wiersz kontaktu: etykieta, link (mailto: / tel:) i drugorzędny przycisk kopiowania. */
const contactRow = (label, value, href, what, id) => el('div', { class: 'ord-crow' }, el('div', { class: 'ord-eyebrow' }, label),
  el('div', { class: 'ord-cval' }, href ? el('a', { href, id: id || null, title: (href.startsWith('tel:') ? 'Zadzwoń: ' : 'Napisz e-mail: ') + value }, value) : el('span', { id: id || null }, value),
    copyBtn(value, what, id ? id + 'Copy' : null)));
/** Punkt odbioru (paczkomat InPost / punkt Poczty Polskiej) — wyróżniony blok z kodem i kopiowaniem. */
function pickupBox(o, id) {
  const pts = [['Paczkomat InPost', clean(o.inpost_parcel_locker)], ['Punkt odbioru Poczty Polskiej', clean(o.poczta_polska_pickup_point)]].filter(x => x[1]);
  if (!pts.length) return null;
  return el('div', { class: 'ord-pickup', id: id || null, title: 'Klient wybrał odbiór w punkcie — przesyłka trafia tam, nie pod adres wysyłki' },
    pts.map(([k, v]) => el('div', { class: 'ord-crow' }, el('div', { class: 'ord-eyebrow' }, k), el('div', { class: 'ord-cval' }, el('span', { class: 'ord-pickup-code' }, v), copyBtn(v, 'kod punktu')))));
}
// Spec. API: invoice_type ∈ paragon | faktura
const DOC_TYPES = [{ id: 'paragon', name: 'Paragon' }, { id: 'faktura', name: 'Faktura' }];
const docName = v => { const d = DOC_TYPES.find(x => x.id === String(v)); return d ? d.name : String(v); };
const addrFields = (p, who) => [
  { k: p + '_first_name', label: 'Imię', tip: 'Imię ' + who }, { k: p + '_last_name', label: 'Nazwisko', tip: 'Nazwisko ' + who },
  { k: p + '_company', label: 'Firma', tip: 'Nazwa firmy (jeśli zamówienie na firmę)', wide: true }, { k: p + '_nip', label: 'NIP', tip: 'NIP firmy', check: 'nip' },
  { k: p + '_address', label: 'Ulica i numer', wide: true }, { k: p + '_postcode', label: 'Kod pocztowy', tip: 'Format 00-000', check: 'postcode' }, { k: p + '_city', label: 'Miejscowość' },
];

// ─── Nagłówek karty: najważniejsze w jednym spojrzeniu, oznaczenia, „Następny krok”, „Więcej ▾”, sąsiednie zamówienia ─────────

/** „dzisiaj” / „wczoraj” / „N dni temu” z daty zamówienia (dni kalendarzowe przeglądarki); nieznana albo przyszła data → ''. */
export function daysAgo(date, now) {
  const d = new Date(String(date || '').slice(0, 10) + 'T00:00:00'), n = now ? new Date(now) : new Date();
  if (isNaN(d)) return '';
  const k = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - d) / 864e5);
  return k < 0 ? '' : k === 0 ? 'dzisiaj' : k === 1 ? 'wczoraj' : k + ' ' + plural(k, 'dzień', 'dni', 'dni') + ' temu';
}
// Przewoźnik z przypisań sposobów dostawy w Przesyłkach (Worker dołącza go do orders:get jako exact.carrier) — bez zgadywania z nazwy.
/** Adres kolejki przewoźnika z tym zamówieniem w wyszukiwarce i oknem tworzenia (create=<id>, otwiera je Przesyłki po wczytaniu); brak przypisania → ekran Przesyłki. */
export function shipQueueHref(o, exact) {
  const c = exact && exact.carrier, nr = clean(o.order_number || o.number), id = /^\d{1,12}$/.test(String(o.order_id || '')) ? String(o.order_id) : '';
  return '#/przesylki' + (c && c.key ? '/' + encodeURIComponent(c.key) + (nr ? '?scope=all&q=' + encodeURIComponent(nr) + (id ? '&create=' + id : '') : '') : '');
}
// Furgonetka (wycena → oferta → utworzenie): okno boczne w karcie zamówienia, bez wychodzenia z karty; moduł ładowany dopiero po kliknięciu (bez kosztu wczytania karty)
const TWO_STEP = { furgonetka: 'Furgonetka.pl' };   // klucz przewoźnika → nazwa w oknie
/** Okno boczne z przepływem Furgonetki (modules/przesylkiFurgo.js) dla zamówienia karty; Esc / „Zamknij” zamyka, po utworzeniu karta odświeża dane. */
async function openShipDrawer(C, opener) {
  const old = document.getElementById('ordShipDrawer'); if (old) old.remove();
  const c = C.exact.carrier, box = el('div', { class: 'card ord-dialog', id: 'shipManDlg' });
  const shade = el('div', { class: 'ord-drawer-shade', id: 'ordShipDrawer' },
    el('aside', { class: 'ord-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Utwórz list przewozowy — ' + TWO_STEP[c.key] }, box));
  let created = false;
  const close = () => {
    document.removeEventListener('keydown', onKey, true); shade.remove();
    if (opener && opener.isConnected) opener.focus();
    if (created) { try { C.refresh(); } catch (e) { /* dane odświeży ponowne otwarcie karty */ } }
  };
  const onKey = ev => { if (ev.key === 'Escape' && !document.querySelector('.cf-overlay')) { ev.preventDefault(); close(); } };
  document.addEventListener('keydown', onKey, true);
  shade.addEventListener('mousedown', ev => { if (ev.target === shade) close(); });
  document.body.append(shade);
  box.append(el('p', { class: 'muted' }, 'Wczytuję…'));
  let mod;
  try { mod = await import('./przesylkiFurgo.js?v=20641ff'); } catch (e) { box.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, 'Nie udało się wczytać okna przesyłki — odśwież panel.')); return; }
  const nr = clean(C.o.order_number || C.o.number), safe = /^https:\/\//.test(String(C.sellyUrl || ''));
  mod.furgoFlow(box, { carrier: c.key, name: TWO_STEP[c.key], orderId: C.id, orderNo: nr || C.id,
    sellyHref: safe ? C.sellyUrl : '', onCreated: () => { created = true; }, onClose: close });
  const f = box.querySelector('button, input, select'); if (f) f.focus({ preventScroll: true });
}
/** Czy znamy przewoźnika tego zamówienia: true / false (sposób dostawy nieprzypisany) / null (brak danych). */
export const carrierKnown = exact => (exact && exact.carrier ? !!exact.carrier.key : null);
/** ‹ Poprzednie / Następne › — sąsiednie zamówienia listy, z której otwarto kartę (kolejność i filtry listy; te same adresy co skróty [ i ]). Bez listy → null. */
export function neighborLinks(id) {
  const cur = '#/zamowienia/' + encodeURIComponent(id), hrefs = [neighborRecord(cur, -1), neighborRecord(cur, 1)];
  if (!hrefs[0] && !hrefs[1]) return null;
  const mk = (h, label, nid, kbd, what, edge) => (h
    ? el('a', { href: h, class: 'btn-secondary ord-nb', id: nid, 'data-kbd': kbd, title: what + ' zamówienie z listy (w kolejności i z filtrami listy, z której otwarto kartę)' }, label)
    : el('span', { class: 'btn-secondary ord-nb is-off', id: nid, 'aria-disabled': 'true', title: 'To ' + edge + ' zamówienie na tej stronie listy' }, label));
  return el('span', { class: 'ord-nbs', role: 'group', 'aria-label': 'Sąsiednie zamówienia z listy' },
    mk(hrefs[0], '‹ Poprzednie', 'ordPrevRec', '[', 'Poprzednie', 'pierwsze'), mk(hrefs[1], 'Następne ›', 'ordNextRec', ']', 'Następne', 'ostatnie'));
}

/** Menu „Więcej ▾” w pasku karty: rzadsze działania (linki zostają linkami — Ctrl+klik, nowa karta) i narzędzie administratora. */
function cardMenu(C, card) {
  const item = (tag, attrs, label, desc) => el(tag, { class: 'menu-item', role: 'menuitem', ...attrs }, label, desc ? el('span', { class: 'menu-desc' }, desc) : null);
  const admin = !!(ctx.boot && ctx.boot.isAdmin), safe = /^https:\/\//.test(String(C.sellyUrl || ''));
  const pop = el('div', { class: 'menu-pop', role: 'menu', 'aria-label': 'Więcej działań' },
    item('a', { href: '#/zamowienia/kompletacja?ids=' + encodeURIComponent(C.id), id: 'ordPickOne', title: 'Widok do druku: produkty do zebrania z półek i kartka pakowania tego zamówienia' }, 'Lista kompletacyjna'),
    safe ? item('a', { href: C.sellyUrl, target: '_blank', rel: 'noopener', id: 'ordSellyOpen', title: 'Otwiera to zamówienie w panelu administracyjnym Selly (nowa karta)' }, 'Otwórz w panelu Selly ↗') : null,
    item('button', { type: 'button', id: 'ordLayoutBtn', title: 'Zmień kolejność sekcji karty (przeciąganie albo strzałki), zwiń te, których nie potrzebujesz, albo włącz otwieranie sekcji od razu do edycji — zapamiętane w tej przeglądarce',
      onclick: () => card.layout && card.layout() }, 'Dostosuj kartę…', 'kolejność i zwijanie sekcji, tryb edycji'),
    // administrator: budowa formularza przesyłki przewoźnika bez API (Przesyłki → „Sprawdź budowę formularza (Selly)”) — dostępna z każdego zamówienia
    admin ? el('div', { class: 'menu-head tip', role: 'presentation', title: 'Tylko administrator: otwiera formularz „Utwórz przesyłkę” przewoźnika z Selly dla tego zamówienia i pokazuje samą budowę (bez zapisu w Selly)' }, 'Sprawdź budowę formularza (Selly)') : null,
    admin ? el('div', { id: 'ordShipInspect' }, [['furgonetka', 'Furgonetka.pl'], ['poczta', 'Poczta Polska']].map(([k, n]) =>   // Suus nieużywany — schowany
      item('a', { href: '#/przesylki/' + k + '?scope=all&inspect=' + encodeURIComponent(C.id), title: 'Budowa formularza ' + n + ' dla tego zamówienia' }, n))) : null);
  const sum = el('summary', { class: 'btn-secondary', id: 'ordMoreBtn', 'aria-haspopup': 'menu', title: 'Rzadziej używane: lista kompletacyjna, panel Selly, dostosowanie karty' }, 'Więcej ', el('span', { class: 'caret', 'aria-hidden': 'true' }, '▾'));
  const det = el('details', { class: 'menu ord-more', id: 'ordMore' }, sum, pop);
  const close = focus => { det.open = false; if (focus) sum.focus(); };
  const onDoc = ev => { if (!det.isConnected || !det.contains(ev.target)) close(false); };
  det.addEventListener('toggle', () => { if (det.open) document.addEventListener('mousedown', onDoc, true); else document.removeEventListener('mousedown', onDoc, true); });
  pop.addEventListener('click', ev => { if (ev.target.closest('.menu-item')) close(false); });
  det.addEventListener('keydown', ev => {
    if (!det.open) return;
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(true); return; }
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    const l = [...pop.querySelectorAll('.menu-item')], i = l.indexOf(document.activeElement);
    ev.preventDefault(); l[(i + (ev.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length].focus();
  });
  return det;
}

/** Przewija do sekcji karty (rozwija, jeśli zwinięta). */
function jumpTo(key) {
  const t = document.querySelector('#ordTiles .ord-tile[data-tile="' + key + '"]');
  if (!t) return null;
  if (t.classList.contains('folded')) { const b = t.querySelector('.ord-fold'); if (b) b.click(); }
  try { t.scrollIntoView({ block: 'start' }); } catch (e) { /* bez przewijania */ }
  return t;
}

/**
 * Nagłówek: oznaczenia (uwaga wewnętrzna, komentarz klienta, SpeedMail, przedsprzedaż), cztery fakty (status, wartość i płatność, dostawa, klient)
 * i pasek „Następny krok” (lib/payState.js → orderSteps): etapy płatność → przesyłka → dokument oraz JEDNA akcja główna; pozostałe drugorzędne.
 * Jest „sekcją” karty (C.secs) — po każdym zapisie odświeża się razem z resztą.
 */
function heroCard(C) {
  const marks = el('div', { class: 'ord-marks', id: 'ordMarks' });
  const pay = el('div', { class: 'ord-fact', id: 'ordFactPay' }), ship = el('div', { class: 'ord-fact', id: 'ordFactShip' }), client = el('div', { class: 'ord-fact', id: 'ordFactClient' });
  const host = el('div', { class: 'ord-facts', id: 'ordFacts' },
    el('div', { class: 'ord-fact ord-detail-status', id: 'ordFactStatus' }, el('div', { class: 'ord-eyebrow' }, 'Status'), el('div', { class: 'ord-fact-row' }, C.status.nodes || C.status.name)), pay, ship, client);
  const next = el('div', { class: 'ord-next', id: 'ordStepBar', role: 'region', 'aria-label': 'Następny krok w obsłudze zamówienia' });
  // Telefon: gdy pasek „Następny krok” zniknie z ekranu przy przewijaniu, akcja główna zostaje przyklejona u dołu (jeden przycisk — to samo działanie)
  const dock = el('div', { class: 'ord-dock', id: 'ordDock', role: 'region', 'aria-label': 'Następny krok' });
  if (typeof IntersectionObserver === 'function') new IntersectionObserver(es => { for (const e of es) dock.classList.toggle('show', !e.isIntersecting); }).observe(next);
  let preview = false;
  const mark = (id, cls, text, tip) => el('span', { class: 'ord-mark ' + cls, id, title: tip }, text);

  function renderMarks() {
    const o = C.o, pre = !!(C.exact && C.exact.presale);
    marks.replaceChildren(...[
      o.order_attention ? mark('ordMarkAttn', cmClass('internal'), 'Uwaga wewnętrzna', 'Zamówienie ma uwagę wewnętrzną (klient jej nie widzi) — treść w sekcji „Uwagi”') : null,
      o.client_comment ? mark('ordMarkComment', cmClass('client'), 'Komentarz klienta', 'Klient dopisał komentarz przy składaniu zamówienia — treść w sekcji „Uwagi”') : null,
      /speedmail/i.test(C.status.name) ? el('a', { class: 'ord-mark sm', id: 'ordMarkSm', href: '#/speedmail', title: 'Status „' + C.status.name + '” — zamówienie przekazane do SpeedMail (magazyn zewnętrzny). Otwiera Wysyłkę SpeedMail.' }, 'SpeedMail') : null,
      pre ? mark('ordMarkPre', 'pre', 'Przedsprzedaż', 'Zamówienie ma produkt oznaczony jako przedsprzedaż w ustawieniach SpeedMail — towar może być wysyłany później niż zwykle') : null,
    ].filter(Boolean));
    marks.hidden = !marks.firstChild;
  }

  function renderFacts() {
    const o = C.o, t = orderTotals(o), ps = payState(t.paid, t.total);
    const pn = ps.state === 'unpaid' || ps.state === 'partial' ? payNoteOf(o.client_comment) : null;   // „po 1 stycznia” z komentarza klienta
    pay.replaceChildren(el('div', { class: 'ord-eyebrow' }, 'Wartość i płatność'),
      el('div', { class: 'ord-fact-row' },
        el('strong', { class: 'ord-fact-big tip', id: 'ordHeroTotal', title: 'Wartość zamówienia: pozycje + dostawa + koszt płatności − rabat (rozbicie w sekcji „Podsumowanie płatności”)' }, money(t.total) + ' zł'),
        t.total > 0 || t.paid > 0 ? el('span', { class: 'ord-ico ' + ps.cls, id: 'ordHeroPay', title: ps.tip }, ps.label) : null,
        pn ? el('span', { class: 'ord-ico info ord-paynote tip', id: 'ordHeroPayNote', title: pn.tip }, pn.label) : null),
      paymentTag(o.payment_name) || el('div', { class: 'muted small' }, 'Nie wybrano sposobu płatności'));
    const trk = clean(o.tracking_code), pt = clean(o.inpost_parcel_locker) || clean(o.poczta_polska_pickup_point), due = dayOf(o.required_completion_date);
    ship.replaceChildren(el('div', { class: 'ord-eyebrow' }, 'Dostawa'),
      deliveryTag(o.delivery_name, o.delivery_price) || el('div', { class: 'muted small' }, 'Nie wybrano sposobu dostawy'),
      trk ? el('div', { class: 'ord-cval small' }, el('span', { class: 'muted' }, 'Nr przesyłki'), el('span', { class: 'ord-code', id: 'ordHeroTracking' }, trk), copyBtn(trk, 'numer przesyłki', 'ordHeroTrackingCopy')) : null,
      pt ? el('div', { class: 'small tip', title: 'Klient wybrał odbiór w punkcie — przesyłka trafia tam, nie pod adres wysyłki' }, el('span', { class: 'muted' }, 'Punkt odbioru '), el('span', { class: 'ord-code' }, pt)) : null,
      due ? el('div', { class: 'small tip', title: 'Wymagana data realizacji zamówienia' }, 'Realizacja do ' + due) : null);
    const s = addrParts(o, 'ship'), i = addrParts(o, 'invoice'), name = s.name || i.name || s.company || i.company, co = s.name || i.name ? (s.company || i.company) : '';
    const mail = clean(o.email), tel = clean(o.phone), telHref = tel.replace(/[^\d+]/g, ''), cid = C.row && C.row.clientId;
    client.replaceChildren(el('div', { class: 'ord-eyebrow' }, 'Klient'),
      name ? el('div', { class: 'ord-fact-name' }, cid ? el('a', { href: '#/klienci/' + encodeURIComponent(cid), id: 'ordHeroClient', title: 'Otwiera kartę klienta przypisanego do zamówienia' }, name) : name) : el('div', { class: 'muted small' }, 'Brak danych klienta'),
      co || s.city || i.city ? el('div', { class: 'small muted' }, [co, s.city || i.city].filter(Boolean).join(' · ')) : null,
      mail || tel ? el('div', { class: 'small ord-fact-contact' }, mail ? el('a', { href: 'mailto:' + mail, title: 'Napisz e-mail: ' + mail }, mail) : null,
        tel && telHref ? el('a', { href: 'tel:' + telHref, title: 'Zadzwoń: ' + tel }, tel) : tel || null) : null);
  }

  function renderNext() {
    if (preview) return;
    const o = C.o, t = orderTotals(o), r = orderSteps(o, { total: t.total, paid: t.paid, tone: C.status.tone, statusName: C.status.name, inv: C.inv });
    const state = k => r.steps.find(x => x.key === k).state, cancelled = r.closed === 'cancelled';
    const SIGN = { done: '✓', todo: '●', wait: '…', na: '–' };
    const steps = el('ol', { class: 'ord-steps', id: 'ordSteps', 'aria-label': 'Etapy obsługi zamówienia' }, r.steps.map(x =>
      el('li', { class: 'ord-step ' + x.state + ((x.key === 'doc' ? 'invoice' : x.key) === r.next ? ' now' : ''), 'data-step': x.key, 'data-state': x.state, title: x.tip },
        el('span', { class: 'ord-step-i', 'aria-hidden': 'true' }, SIGN[x.state]), el('span', { class: 'ord-step-l' }, x.label + ': '), el('span', { class: 'ord-step-t' }, x.text))));
    const kind = k => (r.next === k ? 'primary' : 'secondary');
    const make = {
      pay: () => gw(el('button', { type: 'button', class: kind('pay'), id: 'ordMarkPaid', title: 'Ustawia kwotę zapłaconą = wartość zamówienia (' + money(t.total) + ' zł); przed zapisem pokażemy podgląd', onclick: () => {
        preview = true; next.classList.add('pv'); dock.replaceChildren();
        next.replaceChildren(previewBox('paid', [['Zapłacono', money(t.paid) + ' zł', money(t.total) + ' zł']], {
          onBack: () => { preview = false; renderNext(); const b = next.querySelector('#ordMarkPaid'); if (b) b.focus({ preventScroll: true }); },
          onConfirm: async () => {
            await api('orders:update', { id: C.id, fields: { paid_price: t.total } });
            flash('', 'Oznaczono jako opłacone: ' + money(t.total) + ' zł'); preview = false;
            try { await C.refresh(); } catch (e) { /* zapis się udał; dane odświeży ponowne otwarcie karty */ }
            renderNext();
          },
        }));
      } }, 'Oznacz jako opłacone (' + money(t.total) + ' zł)')),
      ship: () => {
        const known = carrierKnown(C.exact), cn = C.exact && C.exact.carrier ? C.exact.carrier.name : '', ck = known ? C.exact.carrier.key : '';
        // Furgonetka z prawem zmian w Przesyłkach: okno w karcie (wycena → oferta → jedno potwierdzenie z kosztem); bez prawa — link do kolejki (podgląd)
        if (known && Object.hasOwn(TWO_STEP, ck) && canWriteSection('przesylki')) {
          const b = el('button', { type: 'button', class: r.next === 'ship' ? 'primary' : 'secondary', id: 'ordShipGo', 'data-carrier': ck,
            title: 'Utworzy przesyłkę ' + cn + ' bez wychodzenia z karty: formularz z Selly, wycena (nic nie kosztuje), wybór oferty i jedno potwierdzenie z ceną (utworzenie jest płatne)',
            onclick: () => openShipDrawer(C, b) }, 'Utwórz list przewozowy…');
          return b;
        }
        const go = el('a', { href: shipQueueHref(o, C.exact), class: r.next === 'ship' ? 'btn-primary' : 'btn-secondary', id: 'ordShipGo',
          title: known ? 'Otwiera Przesyłki: kolejkę przewoźnika przypisanego do sposobu dostawy „' + cn + '” z tym zamówieniem i oknem tworzenia listu przewozowego (najpierw podsumowanie do potwierdzenia)' : 'Otwiera Przesyłki — przewoźnik nie jest przypisany do tego sposobu dostawy' }, 'Utwórz list przewozowy →');
        return known === false ? el('span', { class: 'ord-ship' }, go, el('a', { href: '#/przesylki', class: 'muted small', id: 'ordShipUnset', title: 'Sposób dostawy tego zamówienia nie ma przypisanego przewoźnika — przypisania ustawia się w Przesyłkach' }, 'przewoźnik nieprzypisany — ustaw w Przesyłkach')) : go;
      },
      invoice: () => gateWrite(el('button', { type: 'button', class: kind('invoice'), id: 'ordNextInvoice', title: 'Przechodzi do sekcji „Faktury i paragon” i otwiera podgląd faktury VAT przygotowanej przez Selly (wystawienie dopiero po potwierdzeniu)',
        onclick: () => { jumpTo('invoices'); const b = document.getElementById('ordInvIssue'); if (b && !b.disabled) b.click(); } }, 'Wystaw fakturę…'), 'faktury'),
    };
    const want = { pay: Math.abs(t.diff) >= 0.005, ship: !cancelled && state('ship') === 'todo', invoice: !cancelled && state('doc') === 'todo' };
    // drugorzędne najpierw, akcja główna (następny krok) ostatnia — po prawej
    const acts = ['pay', 'ship', 'invoice'].filter(k => want[k]).sort((a, b) => (a === r.next) - (b === r.next)).map(k => make[k]());
    const say = cancelled ? 'Zamówienie anulowane — nic więcej do zrobienia.' : r.closed === 'done' ? 'Zamówienie zrealizowane.'
      : r.next === 'pay' ? 'Następny krok: płatność' : r.next === 'ship' ? 'Następny krok: przesyłka' : r.next === 'invoice' ? 'Następny krok: faktura' : 'Żaden etap nie czeka teraz na Ciebie.';
    next.classList.remove('pv');
    next.classList.toggle('has-next', !!r.next);
    next.replaceChildren(el('div', { class: 'ord-next-info' }, el('div', { class: 'ord-next-say', id: 'ordNextSay', 'data-next': r.next || r.closed || 'none' }, say), steps),
      acts.length ? el('div', { class: 'ord-next-acts' }, acts) : null);
    // przyklejony odpowiednik akcji głównej (telefon): link zostaje linkiem, przycisk wywołuje ten sam przycisk paska (ten sam podgląd / uprawnienia)
    const main = r.next ? acts[acts.length - 1] : null;
    const real = main && (main.matches('button, a') ? main : main.querySelector('button, a'));
    dock.replaceChildren(...(!real ? [] : [real.tagName === 'A'
      ? el('a', { href: real.getAttribute('href'), class: 'btn-primary', id: 'ordDockGo', title: real.title }, real.textContent)
      : gateWrite(el('button', { type: 'button', class: 'primary', id: 'ordDockGo', title: real.title, onclick: () => { try { next.scrollIntoView({ block: 'center' }); } catch (e) { /* bez przewijania */ } real.click(); } }, real.textContent), r.next === 'invoice' ? 'faktury' : r.next === 'ship' ? 'przesylki' : 'zamowienia')]));
  }
  const render = () => { renderMarks(); renderFacts(); renderNext(); };
  C.onInv.push(renderNext);
  C.onRow.push(renderFacts);
  render();
  return { host, marks, next, dock, render, dirty: () => false, setEditing: () => {} };
}

/** deps: { id, order, meta, adminUrl, sellyUrl, status: { name, tone, nodes }, row: Promise<wiersz listy | null>, onSaved() } → { sections: węzły kart, dirty(), refresh(), toggle, secs } */
export function buildOrderCard(deps) {
  const C = { id: String(deps.id), o: deps.order, meta: deps.meta, sellyUrl: deps.sellyUrl, editDefault: !!store(EDIT_KEY), secs: [], onStatus: null, split: null, onSplit: [],
    status: deps.status || { name: '', tone: 'neutral', nodes: null }, exact: deps.exact || null, inv: null, onInv: [], row: null, photos: new Map(), onRow: [] };
  // wiersz listy zamówień (kopia panelu): identyfikator klienta do linku w nagłówku i zdjęcia pozycji — bez dodatkowych zapytań (ten sam wiersz co sekcja „Orszak”)
  if (deps.row) deps.row.then(r => {
    if (!r) return;
    C.row = r;
    try { for (const x of JSON.parse(r.itemsJson || '[]')) { const u = photoSrc(x.ph, deps.adminUrl); if (x.p != null && u) C.photos.set(String(x.p), u); } } catch (e) { /* starszy backend: bez zdjęć */ }
    for (const f of C.onRow) { try { f(); } catch (e) { /* jeden fragment nie psuje reszty */ } }
  }, () => {});
  C.dirty = () => C.secs.some(s => s.dirty());
  C.refresh = async () => {
    const r = await api('orders:get', { id: C.id, events: false });
    if (r && r.order) C.o = r.order;
    if (r && r.exact) C.exact = r.exact;
    for (const s of C.secs) { if (!s.dirty()) s.render(); }
    if (deps.onSaved) deps.onSaved(C.o);
  };
  const mk = f => { const s = f(C); C.secs.push(s); return s; };

  const notes = mk(c => section(c, {
    id: 'notes', title: 'Uwagi', sub: 'Uwagi do zamówienia (wewnętrzne) i komentarz klienta', attention: true, isEmpty: o => !o.order_attention && !o.client_comment,
    fields: [{ k: 'order_attention', label: 'Uwagi do zamówienia (wewnętrzne)', type: 'textarea', wide: true, cls: 'ord-attn-in', tip: 'Wewnętrzna uwaga dla obsługi — klient jej nie widzi' },
      { k: 'client_comment', label: 'Komentarz klienta', type: 'textarea', wide: true, tip: 'Komentarz wpisany przez klienta przy składaniu zamówienia' }],
    view: o => el('div', null,
      o.order_attention ? el('div', { class: 'notice ' + cmClass('internal'), id: 'ordAttention', title: 'Uwagi wewnętrzne — klient ich nie widzi' }, el('strong', null, 'Uwagi do zamówienia: '), o.order_attention) : null,
      o.client_comment ? el('div', { class: 'notice ' + cmClass('client'), id: 'ordClientComment', title: 'Komentarz wpisany przez klienta przy składaniu zamówienia' }, el('strong', null, 'Komentarz klienta: '), o.client_comment) : null,
      !o.order_attention && !o.client_comment ? el('p', { class: 'muted' }, 'Brak uwag i komentarza klienta.') : null),
  }));
  const contact = mk(c => section(c, {
    id: 'contact', title: 'Klient i kontakt',
    fields: [{ k: 'email', label: 'E-mail', check: 'email', tip: 'Adres e-mail klienta (na niego Selly wysyła powiadomienia)' }, { k: 'phone', label: 'Telefon' }],
    view: o => {
      const mail = clean(o.email), tel = clean(o.phone), telHref = tel.replace(/[^\d+]/g, '');
      if (!mail && !tel) return el('p', { class: 'muted' }, 'Brak danych kontaktowych.');
      return el('div', { class: 'ord-blocks' }, mail ? contactRow('E-mail', mail, 'mailto:' + mail, 'e-mail', 'ordEmail') : null,
        tel ? contactRow('Telefon', tel, telHref ? 'tel:' + telHref : '', 'telefon', 'ordPhone') : null);
    },
  }));
  const ship = mk(c => section(c, { id: 'ship', title: 'Adres wysyłki', fields: addrFields('ship', 'odbiorcy'),
    view: o => el('div', { class: 'ord-blocks' }, addrCard(o, 'ship', 'Odbiorca', 'ordShipAddr'), pickupBox(o, 'ordShipPickup')) }));
  const inv = mk(c => section(c, {
    id: 'invoice', title: 'Dane do faktury',
    fields: [{ k: 'invoice_as_ship', label: 'takie same jak adres wysyłki', type: 'flag', wide: true, tip: 'Po zaznaczeniu Selly użyje adresu wysyłki także na dokumencie sprzedaży' },
      { k: 'invoice_type', label: 'Dokument sprzedaży', type: 'select', text: true, wide: true, tip: 'Czy klient chce paragon, czy fakturę (Selly przyjmuje tylko te dwie wartości). Sam dokument wystawia się w panelu Selly.',
        options: () => DOC_TYPES },
      ...addrFields('invoice', 'nabywcy')],
    view: o => {
      const doc = o.invoice_type ? el('div', { class: 'ord-crow' }, el('div', { class: 'ord-eyebrow' }, 'Dokument sprzedaży'), el('div', null, el('span', { class: 'ord-doc', id: 'ordInvType' }, docName(o.invoice_type)))) : null;
      if (!invoiceSameAsShip(o)) return el('div', { class: 'ord-blocks' }, doc, addrCard(o, 'invoice', 'Nabywca', 'ordInvAddr'));
      // te same dane co wysyłka: jedno zdanie zamiast powtórzenia; NIP osobno (adres wysyłki go nie ma), pełne dane po rozwinięciu
      const flagged = !!Number(o.invoice_as_ship), nip = clean(o.invoice_nip);
      return el('div', { class: 'ord-blocks' }, doc,
        el('div', { class: 'ord-same', id: 'ordInvSame' },
          el('div', { class: 'ord-eyebrow' }, 'Nabywca'),
          el('p', { class: 'ord-same-text tip', title: flagged ? 'W zamówieniu zaznaczono „dane do faktury takie same jak adres wysyłki”' : 'Pola danych do faktury są identyczne z adresem wysyłki' }, '✓ Takie same jak adres wysyłki'),
          nip ? el('div', { class: 'ord-addr-meta' }, 'NIP ', el('span', { class: 'ord-code' }, nip)) : null,
          el('details', { class: 'ord-same-more' }, el('summary', { title: 'Pokaż pełne dane nabywcy' }, 'Pokaż dane'), addrCard(o, flagged ? 'ship' : 'invoice', 'Nabywca', 'ordInvAddr'))));
    },
  }));

  const delivery = mk(c => {
    const s = section(c, {
      id: 'delivery', title: 'Dostawa i płatność',
      fields: [
        { k: 'delivery_id', label: 'Sposób dostawy', type: 'select', options: cc => cc.meta.deliveries || [] },
        { k: 'delivery_price', label: 'Koszt dostawy (zł)', type: 'number', check: 'money' },
        { k: 'payment_id', label: 'Sposób płatności', type: 'select', options: cc => cc.meta.payments || [] },
        { k: 'payment_price', label: 'Koszt płatności (zł)', type: 'number', check: 'money', tip: 'Dopłata za wybrany sposób płatności (np. za pobranie) — doliczana do sumy zamówienia' },
        { k: 'paid_price', label: 'Zapłacono (zł)', type: 'number', check: 'money', tip: 'Kwota, którą Selly uznaje za zapłaconą',
          after: ctl => el('button', { type: 'button', class: 'ghost small-btn', id: 'ordMarkPaidEdit', title: 'Wstawia wartość zamówienia (pozycje + dostawa + koszt płatności − rabat) w pole „Zapłacono”; zapis po podglądzie i zatwierdzeniu',
            onclick: () => { ctl.ctl.value = fmtIn(orderTotals(c.o).total); ctl.ctl.dispatchEvent(new Event('input', { bubbles: true })); } }, 'Oznacz jako opłacone') },
        { k: 'discount_price', label: 'Rabat na zamówienie (zł)', type: 'number', check: 'money', tip: 'Kwota odejmowana od sumy zamówienia' },
        { k: 'discount_description', label: 'Opis rabatu' },
        { k: 'tracking_code', label: 'Nr przesyłki', tip: 'Numer listu przewozowego / śledzenia' }, { k: 'inpost_parcel_locker', label: 'Paczkomat', tip: 'Kod paczkomatu InPost' },
        { k: 'poczta_polska_pickup_point', label: 'Punkt odbioru Poczty Polskiej', tip: 'Kod punktu odbioru Poczty Polskiej (gdy klient wybrał odbiór w punkcie)' },
        { k: 'delivery_time', label: 'Termin dostawy', tip: 'Termin dostawy w formie tekstu, np. „2–3 dni robocze” (pole „Termin dostawy” w Selly)' },
        { k: 'required_completion_date', label: 'Wymagana data realizacji', type: 'date', tip: 'Termin, do którego zamówienie ma być zrealizowane. Puste pole = brak terminu.' }],
      view: o => {
        const has = v => v != null && v !== '', trk = clean(o.tracking_code);
        const group = (label, pairs) => { const d = dl(pairs); return d.children.length ? el('div', { class: 'ord-dgroup' }, el('div', { class: 'ord-eyebrow' }, label), d) : null; };
        const groups = [
          group('Dostawa', [['Sposób', o.delivery_name], ['Koszt (zł)', has(o.delivery_price) ? money(o.delivery_price) : '', 'Koszt dostawy'],
            ['Nr przesyłki', trk ? el('span', { class: 'ord-cval' }, el('span', { class: 'ord-code', id: 'ordTracking' }, trk), copyBtn(trk, 'numer przesyłki')) : '', 'Numer listu przewozowego / śledzenia'],
            ['Termin', o.delivery_time, 'Termin dostawy (tekst z Selly)'], ['Realizacja do', dayOf(o.required_completion_date), 'Wymagana data realizacji zamówienia']]),
          group('Płatność', [['Sposób', o.payment_name], ['Dopłata (zł)', Number(o.payment_price) ? money(o.payment_price) : '', 'Dopłata za wybrany sposób płatności'],
            ['Zapłacono (zł)', has(o.paid_price) ? money(o.paid_price) : '', 'Kwota, którą Selly uznaje za zapłaconą'], ['Rabat (zł)', Number(o.discount_price) ? money(o.discount_price) : ''], ['Opis rabatu', o.discount_description]]),
        ].filter(Boolean);
        // paczkomat / punkt odbioru — wyróżniony w „Adres wysyłki” (tam trafia przesyłka)
        return groups.length ? el('div', { class: 'ord-dgroups' }, groups) : el('p', { class: 'muted' }, 'Brak danych dostawy i płatności.');
      },
      // „Oznacz jako opłacone” (z podglądem) i narzędzie administratora „budowa formularza przesyłki” — w nagłówku karty: pasek „Następny krok” i „Więcej ▾”
    });
    return s;
  });
  const items = mk(itemsCard);
  const totals = mk(totalsCard);
  const prevRefresh = C.refresh;
  C.refresh = async () => { await prevRefresh(); totals.render(); };
  const invoices = invoicesCard(C);

  // przełącznik „Domyślnie w trybie edycji”
  const toggle = toggleSwitch({ id: 'ordEditDefault', label: 'Domyślnie w trybie edycji', checked: C.editDefault,
    tip: 'Po włączeniu wszystkie sekcje karty zamówienia od razu otwierają się do edycji (zapamiętane w tej przeglądarce). Domyślnie widzisz podgląd z przyciskami „Edytuj”.',
    onChange: async on => {
      if (C.dirty() && !await askConfirm('W karcie są niezapisane zmiany — przełączenie trybu je odrzuci. Kontynuować?', { title: 'Niezapisane zmiany', confirmLabel: 'Kontynuuj' })) { toggle.input.checked = !on; return; }
      C.editDefault = on; store(EDIT_KEY, C.editDefault);
      for (const s of C.secs) s.setEditing && s.setEditing(C.editDefault);
    } });
  const sellyFields = sellyFieldsCard(C);   // opiekun, data sprzedaży, paczka… — formularz Selly (API ich nie zapisuje)
  const splitHost = el('div', { id: 'ordSplit', class: 'ord-split' });
  C.onSplit.push(() => splitHost.replaceChildren(...splitLinks(C)));
  loadSplit(C);
  const hero = mk(heroCard);
  const card = { C, toggle, notes: notes.host, grid: [contact.host, ship.host, inv.host, delivery.host], items: items.host, totals: totals.host, invoices: invoices.host,
    sellyFields: sellyFields.host, sellyOnly: sellyOnlyCard(C), split: splitHost, facts: hero.host, marks: hero.marks, next: hero.next, dock: hero.dock, layout: null };
  card.menu = cardMenu(C, card);
  // Układ karty (kolejność i zwijanie sekcji, numer w nagłówku, historia zdarzeń): po wstawieniu węzłów przez zamowienia.js (ta sama ramka zadania)
  queueMicrotask(() => { try { arrangeDetail(card); } catch (e) { /* karta działa w układzie domyślnym */ } });
  return card;
}

// ─── Kolory komentarzy (różne rodzaje się nie zlewają) ─────────────────────
// Kolory rodzajów z lib/orderCells.js (tokeny --cm-client / --cm-internal / --cm-groups; „Ustawienia listy…” sklepu i użytkownika — applyPrefs w zamowienia.js);
// rodzaje: client (komentarz klienta), internal (uwagi wewnętrzne), groups (notatka grupowa), event (komentarz w historii zdarzeń — własny kolor karty).
export const cmClass = kind => 'ord-cm ord-cm-' + kind;

// ─── Zamówienia rozdzielone: źródło, wydzielone, faktura „** ”, kwota pierwotnego zamówienia ─────────

/** orders:split (kopia panelu, bez zapytań do Selly) → C.split; potem odświeża zależne fragmenty karty. Brak akcji (zapas Apps Script) = karta bez tych informacji. */
function loadSplit(C) {
  return api('orders:split', { id: C.id }).then(r => {
    C.split = r && (r.parent || (r.children || []).length || r.invoice) ? r : null;
    for (const f of C.onSplit) { try { f(); } catch (e) { /* jeden fragment nie psuje reszty */ } }
  }, () => {});
}
const orderLink = (x, id) => el('a', { href: x.id ? '#/zamowienia/' + encodeURIComponent(x.id) : '#/zamowienia?q=' + encodeURIComponent(x.number), id: id || null,
  title: x.id ? 'Otwiera zamówienie ' + x.number : 'Szuka zamówienia ' + x.number + ' na liście (nie ma go jeszcze w kopii panelu)' }, x.number);

/** „Wydzielone z zamówienia X” / „Wydzielono: Y, Z” (nagłówek karty). */
function splitLinks(C) {
  const s = C.split;
  if (!s) return [];
  const out = [];
  if (s.parent) out.push(el('span', { class: 'ord-split-item', id: 'ordSplitParent' },
    el('span', { class: 'tip', title: 'To zamówienie powstało przez wydzielenie części pozycji z innego zamówienia (informacja z historii zdarzeń Selly)' }, 'Wydzielone z zamówienia'), ' ', orderLink(s.parent, 'ordSplitParentLink')));
  if ((s.children || []).length) out.push(el('span', { class: 'ord-split-item', id: 'ordSplitChildren' },
    el('span', { class: 'tip', title: 'Z tego zamówienia wydzielono inne zamówienia (z historii zdarzeń Selly; panel zna je od otwarcia karty jednego z nich albo tego zamówienia)' }, 'Wydzielono:'), ' ',
    s.children.flatMap((c, i) => (i ? [', ', orderLink(c)] : [orderLink(c)]))));
  return out;
}

/** Wiersz podsumowania płatności: całe pierwotne zamówienie (zamówienie wydzielone widzi tylko kwotę swoich pozycji). */
function parentTotalsRow(C) {
  const p = C.split && C.split.parent;
  if (!p || p.total == null) return null;
  const paidAll = p.paid != null && p.paid >= p.total - 0.005;
  return [el('span', { class: 'tip', title: 'Zamówienie wydzielono z ' + p.number + '. Klient zwykle płaci za całe pierwotne zamówienie — tu jego wartość i kwota zapłacona (z kopii panelu).' }, 'Całe pierwotne zamówienie'),
    el('span', { id: 'ordParentSum' }, money(p.total) + ' zł, zapłacono ' + (p.paid == null ? '—' : money(p.paid) + ' zł') + (paidAll ? ' (opłacone w całości)' : '') + ' · ', orderLink(p))];
}

/** Faktura zamówienia wydzielonego: numer z komentarza „** ” albo faktura zamówienia źródłowego (z linkiem do zamówienia, które ją ma). */
function splitInvoiceBox(C) {
  const s = C.split;
  if (!s) return null;
  const p = s.parent, inv = s.invoice;
  if (inv) {
    const fromParent = inv.source === 'parent';
    const tipText = fromParent ? 'To zamówienie wydzielono z ' + (p ? p.number : 'innego zamówienia') + ' — faktura została wystawiona na całe pierwotne zamówienie.'
      : 'Numer faktury wpisany w komentarzu po „** ” (dwie gwiazdki i spacja) — zwykle faktura całego pierwotnego zamówienia.';
    return el('div', { class: 'notice info ord-split-inv', id: 'ordSplitInv' },
      el('strong', { class: 'tip', title: tipText }, fromParent ? 'Faktura zamówienia źródłowego: ' : 'Faktura (z komentarza „** ”): '), el('span', { id: 'ordSplitInvNo' }, inv.number), ' ',
      inv.orderId && inv.orderId !== C.id ? el('a', { href: '#/zamowienia/' + encodeURIComponent(inv.orderId), class: 'btn-quiet', id: 'ordSplitInvLink',
        title: 'Otwiera zamówienie, do którego wystawiono tę fakturę (sekcja „Faktury i paragon”: wydruk, rozliczenie)' }, 'Zobacz fakturę →')
        : !inv.orderId ? el('span', { class: 'muted small' }, '(panel nie zna jeszcze tej faktury — pojawi się po otwarciu faktur zamówienia, do którego ją wystawiono)') : null);
  }
  if (p && p.id && !p.invoicesKnown) {
    const btn = el('button', { type: 'button', class: 'secondary small-btn', id: 'ordSplitInvCheck', title: 'Pobiera z Selly faktury zamówienia źródłowego ' + p.number + ' (jedno zapytanie) i pokazuje tu jego fakturę',
      onclick: async () => { btn.disabled = true; try { await api('orders:invoices', { id: p.id }); await loadSplit(C); } catch (e) { btn.disabled = false; flash('', 'Nie udało się pobrać faktur zamówienia źródłowego: ' + (e.message || 'błąd') + ' — spróbuj ponownie', 'error'); } } },
      'Sprawdź fakturę zamówienia źródłowego');
    return el('div', { class: 'notice info ord-split-inv', id: 'ordSplitInv' }, 'Zamówienie wydzielone z ' + p.number + ' — faktura jest zwykle wystawiona na całe pierwotne zamówienie. ', btn);
  }
  return null;
}

// ─── Historia zdarzeń: opisy z HTML z Selly → bezpieczne węzły (bez innerHTML) ─────────

const RICH_TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'br', 'p', 'div', 'span', 'ul', 'ol', 'li', 'small', 'mark', 'code', 'sub', 'sup']);
const RICH_DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'svg', 'math', 'noscript', 'head', 'title', 'form', 'button', 'select', 'textarea', 'img', 'video', 'audio', 'canvas', 'link', 'meta']);
/** HTML (po htmlSanitize) → węzły: tylko proste formatowanie z listy i linki https (nowa karta); reszta znaczników znika (treść zostaje), skrypty i obrazy w całości.
 * sanitize = sanitizeHtml z lib/htmlSanitize.js (usuwa on*, skrypty — parser nie widzi już niczego wykonywalnego); węzły budujemy sami, bez innerHTML. */
export function richNodes(html, sanitize) {
  let doc;
  try { doc = new DOMParser().parseFromString('<body>' + sanitize(String(html == null ? '' : html)) + '</body>', 'text/html'); } catch (e) { return [document.createTextNode(String(html))]; }
  const walk = n => {
    if (n.nodeType === 3) return [document.createTextNode(n.nodeValue)];
    if (n.nodeType !== 1) return [];
    const tag = n.nodeName.toLowerCase(), kids = () => [...n.childNodes].flatMap(walk);
    if (RICH_DROP.has(tag)) return [];
    if (tag === 'a') {
      const href = String(n.getAttribute('href') || '').trim();
      return /^https:\/\/[^\s"'<>]+$/i.test(href) ? [el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, kids())] : kids();
    }
    return RICH_TAGS.has(tag) ? [el(tag, null, tag === 'br' ? null : kids())] : kids();
  };
  return [...doc.body.childNodes].flatMap(walk);
}
const looksHtml = s => /<\/?[a-z][^>]*>|&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i.test(s);
function enhanceEvents(root) {
  if (!root) return;
  const rich = [];
  for (const li of root.querySelectorAll('.ord-events li')) {
    for (const sp of li.querySelectorAll(':scope > span:not(.muted), :scope > strong')) if (looksHtml(sp.textContent)) rich.push(sp);
    const type = (li.querySelector(':scope > strong') || {}).textContent || '';
    if (/komentarz|notatk|uwag/i.test(type)) { li.classList.add(...cmClass('event').split(' ')); li.title = 'Komentarz w historii zdarzeń'; }
  }
  // moduł czyszczenia HTML ładowany tylko, gdy w historii jest HTML (budżet plików karty — tests/e2e/perf)
  if (rich.length) import('../lib/htmlSanitize.js?v=20641ff').then(m => { for (const sp of rich) sp.replaceChildren(...richNodes(sp.textContent, m.sanitizeHtml)); }).catch(() => {});
}

// ─── Układ karty: kolejność sekcji (przeciąganie + ↑ ↓), zwijanie, numer w nagłówku ─────────

const LAYOUT_KEY = 'osa-ord-layout';
// [klucz, nazwa, wąska (kafelek obok innych)] — kolejność = układ domyślny
// Hierarchia: uwagi (to, co trzeba wiedzieć przed pracą) → co jest w zamówieniu i ile kosztuje → dokąd i jak jedzie → kto zamawia → dokumenty → kontekst i historia → rzadkie
const TILES = [['notes', 'Uwagi'], ['items', 'Pozycje'], ['totals', 'Podsumowanie płatności'],
  ['delivery', 'Dostawa i płatność', 1], ['ship', 'Adres wysyłki', 1], ['contact', 'Klient i kontakt', 1], ['invoice', 'Dane do faktury', 1],
  ['invoices', 'Faktury i paragon'], ['osa', 'Orszak (z notatki)'], ['events', 'Historia zdarzeń'], ['moves', 'Ruchy magazynowe'],
  ['sellyFields', 'Pola z Selly (opiekun, paczka…)'], ['sellyOnly', 'Czego tu nie zmienisz']];
const DEF_ORDER = TILES.map(t => t[0]);
// Domyślnie zwinięte (do samego nagłówka z licznikiem): długie listy „do wglądu”; użytkownik rozwija jednym kliknięciem i wybór jest zapamiętany
const DEF_FOLDED = ['events', 'moves'];

/** Zapisana kolejność + sekcje, których w niej brak (nowe), na miejscu z układu domyślnego (za poprzednią obecną). */
export function mergeOrder(saved, present) {
  const out = (Array.isArray(saved) ? saved : []).filter((k, i, a) => present.includes(k) && a.indexOf(k) === i);
  const rank = k => { const i = DEF_ORDER.indexOf(k); return i < 0 ? DEF_ORDER.length + present.indexOf(k) : i; };
  for (const k of present.slice().sort((a, b) => rank(a) - rank(b))) {
    if (out.includes(k)) continue;
    const prev = out.filter(x => rank(x) < rank(k)).sort((a, b) => rank(b) - rank(a))[0];
    out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, k);
  }
  return out;
}

function numberHeader(card, header) {
  const C = card.C, title = header.querySelector('#ordTitle'), num = String(C.o.order_number || C.o.number || '');
  if (!title || !num) return;
  const copy = () => copyToClipboard(num, null, 'Skopiowano: ' + num);
  title.replaceChildren('Zamówienie ',
    el('a', { href: '#/zamowienia/' + encodeURIComponent(C.id), id: 'ordNumber', class: 'ord-num', title: 'Kliknij, aby skopiować numer zamówienia (Ctrl+klik albo środkowy przycisk — otwiera kartę w nowej karcie)',
      onclick: e => { if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; e.preventDefault(); copy(); } }, num),
    el('button', { type: 'button', class: 'ghost small-btn ord-num-copy', id: 'ordNumCopy', title: 'Kopiuj numer zamówienia', 'aria-label': 'Kopiuj numer zamówienia ' + num, onclick: copy }, '⧉'));
}

/** Przenosi sekcje karty (wstawione przez zamowienia.js) do siatki kafelków z zapamiętaną kolejnością i zwinięciem. */
export function arrangeDetail(card) {
  const box = card.notes.parentNode;
  if (!box || box.querySelector('#ordTiles')) return;
  const header = box.firstElementChild;
  if (!header || header === card.notes) return;
  numberHeader(card, header);
  const head = header.querySelector('.card-head');
  if (head) head.after(card.split);
  const known = new Map([[card.notes, 'notes'], [card.grid[0], 'contact'], [card.grid[1], 'ship'], [card.grid[2], 'invoice'], [card.grid[3], 'delivery'], [card.items, 'items'],
    [card.totals, 'totals'], [card.invoices, 'invoices'], [card.sellyFields, 'sellyFields'], [card.sellyOnly, 'sellyOnly']]);
  const found = [];
  for (const ch of [...box.children].slice(1)) {
    if (ch === card.next || ch === card.dock) continue;   // pasek „Następny krok” zostaje nad sekcjami, a jego przyklejony odpowiednik (telefon) — pod nimi; to nie kafelki
    if (ch.classList.contains('ord-grid') && card.grid.includes(ch.firstElementChild)) { for (const g of [...ch.children]) found.push([known.get(g) || 'x' + found.length, g]); continue; }
    const h2 = ch.querySelector('h2');
    const k = known.get(ch) || (ch.id === 'ordOsaCard' ? 'osa' : ch.querySelector('#ordMoves') ? 'moves'
      : ch.querySelector('.ord-events') || /Historia zdarzeń/.test(h2 ? h2.textContent : '') ? 'events' : 'x' + found.length);
    found.push([k, ch]);
  }
  const saved = store(LAYOUT_KEY) || {};
  const folded = new Set(Array.isArray(saved.folded) ? saved.folded.filter(k => typeof k === 'string') : DEF_FOLDED);
  const tiles = new Map();
  const container = el('div', { class: 'ord-tiles', id: 'ordTiles' });
  const save = () => store(LAYOUT_KEY, { v: 1, order: [...container.children].map(t => t.dataset.tile), folded: [...folded].filter(k => tiles.has(k)) });
  const labelOf = k => { const d = TILES.find(t => t[0] === k); return d ? d[1] : 'Sekcja'; };
  const syncButtons = () => {
    const list = [...container.children];
    list.forEach((t, i) => { t.querySelector('.ord-mv-up').disabled = i === 0; t.querySelector('.ord-mv-down').disabled = i === list.length - 1; });
  };
  const move = (k, dir, btn) => {
    const t = tiles.get(k), sib = dir < 0 ? t.previousElementSibling : t.nextElementSibling;
    if (!sib) return;
    if (dir < 0) sib.before(t); else sib.after(t);
    save(); syncButtons();
    const same = t.querySelector(btn.classList.contains('ord-mv-up') ? '.ord-mv-up' : '.ord-mv-down');
    (same.disabled ? t.querySelector(same.classList.contains('ord-mv-up') ? '.ord-mv-down' : '.ord-mv-up') : same).focus();
  };
  const setFold = (k, on) => {
    const t = tiles.get(k);
    if (!t) return;
    if (on) folded.add(k); else folded.delete(k);
    t.classList.toggle('folded', on);
    const b = t.querySelector('.ord-fold');
    if (b) { b.setAttribute('aria-expanded', String(!on)); b.title = (on ? 'Rozwiń' : 'Zwiń') + ' sekcję „' + labelOf(k) + '” (zapamiętane w tej przeglądarce)'; }
  };
  const decorate = t => {
    const k = t.dataset.tile;
    if (t.querySelector(':scope > details')) return;   // sekcje „▾” (pola z Selly, czego nie zmienisz) zwijają się same
    const h = [...t.querySelectorAll('h2')].find(x => !x.closest('.ord-tile-bar'));
    if (!h || h.querySelector('.ord-fold')) return;
    h.prepend(el('button', { type: 'button', class: 'ord-fold', 'data-fold': k, 'aria-expanded': String(!folded.has(k)),
      title: (folded.has(k) ? 'Rozwiń' : 'Zwiń') + ' sekcję „' + labelOf(k) + '” (zapamiętane w tej przeglądarce)', onclick: () => { setFold(k, !folded.has(k)); save(); } }, '▾'));
    // zwinięta sekcja: klik w cały nagłówek ją rozwija (mała strzałka to za mały cel)
    h.addEventListener('click', e => { if (folded.has(k) && !e.target.closest('button, a, input, select')) { setFold(k, false); save(); } });
  };
  for (const [k, node] of found) {
    const def = TILES.find(t => t[0] === k), label = labelOf(k);
    const up = el('button', { type: 'button', class: 'ghost small-btn ord-mv-up', 'aria-label': 'Przenieś sekcję „' + label + '” wyżej', title: 'Przenieś wyżej', onclick: e => move(k, -1, e.currentTarget) }, '↑');
    const down = el('button', { type: 'button', class: 'ghost small-btn ord-mv-down', 'aria-label': 'Przenieś sekcję „' + label + '” niżej', title: 'Przenieś niżej', onclick: e => move(k, 1, e.currentTarget) }, '↓');
    const bar = el('div', { class: 'ord-tile-bar', draggable: 'true', title: 'Przeciągnij, aby przenieść sekcję „' + label + '” (albo użyj strzałek ↑ ↓)' },
      el('span', { class: 'ord-grip', 'aria-hidden': 'true' }, '⠿'), el('span', { class: 'ord-tile-name' }, label), el('span', { class: 'spacer' }), up, down);
    const t = el('div', { class: 'ord-tile' + (def && def[2] ? '' : ' wide') + (folded.has(k) ? ' folded' : ''), 'data-tile': k }, bar, node);
    tiles.set(k, t);
    decorate(t);
    new MutationObserver(() => decorate(t)).observe(t, { childList: true, subtree: true });   // sekcje rysują się od nowa (edycja, zapis, wczytanie)
  }
  const order = mergeOrder(saved.order, [...tiles.keys()]);
  container.replaceChildren(...order.map(k => tiles.get(k)));
  const mine = n => (n && n.parentNode === box ? n : null);
  box.replaceChildren(...[header, mine(card.next), container, mine(card.dock)].filter(Boolean));
  syncButtons();
  enhanceEvents(tiles.get('events'));

  // Przeciąganie (tryb „Układ sekcji”): uchwyt = pasek nad sekcją
  let dragKey = null;
  const clearMarks = () => { for (const t of container.children) t.classList.remove('drop-before', 'drop-after', 'dragging'); };
  const isBefore = (t, e) => { const r = t.getBoundingClientRect(); return t.classList.contains('wide') ? e.clientY < r.top + r.height / 2 : e.clientX < r.left + r.width / 2; };
  container.addEventListener('dragstart', e => {
    const bar = e.target.closest && e.target.closest('.ord-tile-bar');
    if (!bar || !container.classList.contains('layout-on')) return;
    const t = bar.parentNode;
    dragKey = t.dataset.tile; t.classList.add('dragging');
    try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragKey); e.dataTransfer.setDragImage(t, 24, 16); } catch (x) { /* przeglądarka bez obrazu przeciągania */ }
  });
  container.addEventListener('dragover', e => {
    if (!dragKey) return;
    const t = e.target.closest && e.target.closest('.ord-tile');
    if (!t || t.dataset.tile === dragKey) return;
    e.preventDefault();
    const b = isBefore(t, e);
    for (const x of container.children) if (x !== t) x.classList.remove('drop-before', 'drop-after');
    t.classList.toggle('drop-before', b); t.classList.toggle('drop-after', !b);
  });
  container.addEventListener('drop', e => {
    if (!dragKey) return;
    e.preventDefault();
    const t = e.target.closest && e.target.closest('.ord-tile'), src = tiles.get(dragKey);
    if (t && src && t !== src) { if (isBefore(t, e)) t.before(src); else t.after(src); save(); syncButtons(); }
    dragKey = null; clearMarks();
  });
  container.addEventListener('dragend', () => { dragKey = null; clearMarks(); });

  // „Dostosuj kartę…” (menu „Więcej ▾”) → pasek dostosowania: układ sekcji, zwijanie, tryb edycji
  const allFold = on => { for (const k of tiles.keys()) if (!tiles.get(k).querySelector(':scope > details')) setFold(k, on); save(); };
  const layoutBar = el('div', { class: 'notice info ord-layout-bar', id: 'ordLayoutBar', hidden: true, role: 'region', 'aria-label': 'Układ sekcji karty' },
    el('span', null, 'Przeciągnij sekcję za pasek nad nią albo użyj strzałek ↑ ↓. Układ i zwinięte sekcje zapamiętujemy w tej przeglądarce dla wszystkich zamówień.'),
    card.toggle,
    el('span', { class: 'ord-layout-acts' },
      el('button', { type: 'button', class: 'ghost small-btn', id: 'ordFoldAll', title: 'Zwija wszystkie sekcje do samych nagłówków', onclick: () => allFold(true) }, 'Zwiń wszystkie'),
      el('button', { type: 'button', class: 'ghost small-btn', id: 'ordUnfoldAll', title: 'Rozwija wszystkie sekcje', onclick: () => allFold(false) }, 'Rozwiń wszystkie'),
      el('button', { type: 'button', class: 'secondary small-btn', id: 'ordLayoutReset', title: 'Przywraca domyślną kolejność sekcji; zwinięte zostają tylko „Historia zdarzeń” i „Ruchy magazynowe”', onclick: () => {
        container.replaceChildren(...mergeOrder([], [...tiles.keys()]).map(k => tiles.get(k)));
        for (const k of tiles.keys()) if (!tiles.get(k).querySelector(':scope > details')) setFold(k, DEF_FOLDED.includes(k));
        store(LAYOUT_KEY, null); syncButtons(); flash('', 'Przywrócono domyślny układ karty zamówienia');
      } }, 'Przywróć domyślny układ'),
      el('button', { type: 'button', class: 'secondary small-btn', id: 'ordLayoutDone', title: 'Kończy zmianę układu (zmiany są już zapisane)', onclick: () => setMode(false) }, 'Gotowe')));
  const moreBtn = () => header.querySelector('#ordMoreBtn');
  function setMode(on) {
    container.classList.toggle('layout-on', on); layoutBar.hidden = !on;
    if (on) { try { layoutBar.scrollIntoView({ block: 'nearest' }); } catch (e) { /* bez przewijania */ } const f = container.querySelector('.ord-mv-down:not(:disabled), .ord-mv-up:not(:disabled)'); if (f) f.focus({ preventScroll: true }); }
    else { const b = moreBtn(); if (b) b.focus({ preventScroll: true }); }
  }
  card.layout = () => setMode(!container.classList.contains('layout-on'));
  layoutBar.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); setMode(false); } });
  container.addEventListener('keydown', e => { if (e.key === 'Escape' && container.classList.contains('layout-on') && e.target.closest('.ord-tile-bar')) { e.preventDefault(); setMode(false); } });
  header.append(layoutBar);
}
