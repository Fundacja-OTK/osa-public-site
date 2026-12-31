// Karta zamówienia — wspólne pola formularza i podgląd zmian, sekcje kontaktu, adresów, dostawy i płatności, faktury, przesyłka (część zamowieniaKarta.js).
import { gateWrite, el, flash, money, dateStr, fullName, dl, sellyLink, dateInput, copyToClipboard, changeList } from '../core/ui.js?v=56c844f7';
import { sameValue } from '../core/dirty.js?v=56c844f7';
import { askConfirm } from '../core/confirm.js?v=56c844f7';
import { api, ctx } from '../core/client.js?v=56c844f7';
import { invoiceEditor, invNumber, invValue, invStatusPill, isOverdue, issueUrl, printButton } from './zamowieniaFakturyKit.js?v=56c844f7';
import { loadSplit } from './zamowieniaKarta.js?v=56c844f7';
import { kartaSelly, orderTotals } from './zamowieniaKartaPozycje.js?v=56c844f7';

export function sellyFieldsCard(C) {
  const body = el('div', { class: 'ord-sf-body' });
  const host = el('details', { class: 'card ord-selly-fields', id: 'ordSellyFields' },
    el('summary', { title: 'Pola karty zamówienia, których API Selly nie zapisuje — panel zmienia je formularzem Selly na Twojej sesji (tylko zmienione pola). Możesz też upuścić tu plik — trafi do załączników: opiekun, data sprzedaży, paczka i waga, paragon, ceny zakupu pozycji, załączniki, notatka grupowa, zaplanowana zmiana statusu' },
      'Opiekun, data sprzedaży, paczka i inne pola z Selly'), body);
  let started = false, form = null, files = [];
  // plik upuszczony gdziekolwiek na sekcji (także zwiniętej) od razu trafia do załączników
  host.addEventListener('dragover', ev => { if ([...((ev.dataTransfer && ev.dataTransfer.types) || [])].includes('Files')) { ev.preventDefault(); host.classList.add('over'); } });
  host.addEventListener('dragleave', ev => { if (!host.contains(ev.relatedTarget)) host.classList.remove('over'); });
  host.addEventListener('drop', ev => {
    host.classList.remove('over');
    const list = [...((ev.dataTransfer && ev.dataTransfer.files) || [])]; if (!list.length || ev.defaultPrevented) return;
    ev.preventDefault(); host.open = true;
    if (form) form.take(list); else files.push(...list);
  });
  host.addEventListener('toggle', () => {
    if (!host.open || started) return;
    started = true;
    kartaSelly().then(m => { form = m.mountSellyFields(C, body); if (files.length) { form.take(files); files = []; } }).catch(e => { started = false; body.replaceChildren(el('div', { class: 'notice warn' }, 'Nie udało się wczytać: ' + (e.message || 'błąd'))); });
  });
  return { host };
}

export const gw = e => gateWrite(e, 'zamowienia');   // bez prawa zmian w sekcji: wyszarzone z podpowiedzią (core/ui.js)

export const EDIT_KEY = 'osa-ord-edit';
export const r2 = n => Math.round(n * 100) / 100;
export const num = v => Number(String(v == null ? '' : v).trim().replace(',', '.'));
export const isMoney = v => String(v).trim() !== '' && isFinite(num(v)) && num(v) >= 0;
export const fmtIn = n => String(r2(n)).replace('.', ',');
export const str = v => (v == null ? '' : String(v));
export const dayOf = d => (d ? String(d).slice(0, 10) : '');
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// ─── Pola formularza ────────────────────────────────────────────────────────

const CHECKS = {
  email: v => (v && !EMAIL.test(v) ? { err: true, msg: 'To nie wygląda na poprawny adres e-mail (np. jan@domena.pl).' } : null),
  money: v => (!isMoney(v) && String(v).trim() !== '' ? { err: true, msg: 'Podaj kwotę jako liczbę nieujemną, np. 12,50.' } : null),
  postcode: v => (v && !/^\d{2}-\d{3}$/.test(v) ? { err: false, msg: 'Kod pocztowy zwykle ma format 00-000 (możesz zapisać mimo to).' } : null),
  nip: v => { const d = String(v || '').replace(/^PL/i, '').replace(/\D/g, ''); return v && d.length !== 10 ? { err: false, msg: 'NIP zwykle ma 10 cyfr (możesz zapisać mimo to).' } : null; },
};

// Limity tekstu jak na serwerze (shared/failover.js TEXT_MAX / TEXT_MAX_LONG; zgodności pilnuje test). Bez maxlength: przeglądarka po cichu obcięłaby wklejony tekst.
export const TEXT_MAX = 1000, TEXT_MAX_LONG = 5000;
const LONG_TEXT = new Set(['order_attention', 'client_comment']);
export function lengthCheck(key, v) {
  const max = LONG_TEXT.has(key) ? TEXT_MAX_LONG : TEXT_MAX, n = String(v || '').length;
  if (n > max) return { err: true, msg: 'Tekst jest za długi: ' + n + ' z ' + max + ' znaków. Skróć go o ' + (n - max) + ', aby zapisać.' };
  return n > max * 0.8 ? { err: false, msg: 'Znaków: ' + n + ' z ' + max + '.' } : null;
}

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

export const EMPTY = '(puste)';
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
 * Błąd uncertain (mogło się zapisać): panel sam woła onCheck() (dwa odczyty z Selly) → true = zmiana jest w Selly (widok zamyka się sam), false = nie ma, „Zatwierdź” znowu działa;
 * dopiero gdy odczyt się nie uda, zostaje przycisk „Sprawdź ponownie”.
 */
/**
 * Przycisk zapisu: „Zapisuję…”, błąd w err, a przy niepewnym wyniku panel sam sprawdza w Selly (onCheck). key: przyrostek id; back: przycisk powrotu / „Anuluj”;
 * retry: co kliknąć ponownie (do komunikatu); alive(): czy formularz jest jeszcze na ekranie.
 */
function saveRunner({ key, ok, back, err, onConfirm, onCheck, retry, alive }) {
  return async () => {
    const label = ok.textContent;
    ok.disabled = back.disabled = true; ok.textContent = 'Zapisuję…'; err.hidden = true;
    try { return await onConfirm(); } catch (e) {
      if (e && e.uncertain) {
        back.disabled = false; ok.textContent = label;
        if (!onCheck) { err.textContent = e.message || 'Zmiana mogła się zapisać.'; err.hidden = false; return; }
        const run = async () => {
          err.replaceChildren(el('p', { id: 'ordChecking-' + key }, 'Selly nie potwierdziło zapisu — sprawdzam, czy się zapisało…')); err.hidden = false;
          let failed = null;
          for (const ms of [1200, 3500]) {   // „nie ma” dopiero po drugim odczycie — zapis może jeszcze trwać
            await new Promise(r => setTimeout(r, ms));
            if (!alive()) return;
            try { failed = null; if (await onCheck()) return; } catch (x) { failed = x; break; }
          }
          if (!failed) { err.textContent = 'Nie zapisało się — sprawdziliśmy to w Selly. Wpisane zmiany zostały, zapisz jeszcze raz.'; ok.disabled = false; ok.focus({ preventScroll: true }); return; }
          err.replaceChildren(el('p', null, 'Nie wiadomo, czy się zapisało, a Selly teraz nie odpowiada (' + (failed.message || 'błąd') + ').'),
            el('button', { type: 'button', class: 'secondary', id: 'ordCheck-' + key, title: 'Wczytuje zamówienie z Selly i porównuje je ze zmianami z listy powyżej', onclick: run }, 'Sprawdź ponownie'));
        };
        await run();
        return;
      }
      err.textContent = 'Nie udało się zapisać: ' + (e.message || 'błąd') + '. Nic nie zostało utracone — ' + retry + '.';
      err.hidden = false; ok.disabled = back.disabled = false; ok.textContent = label;
    }
  };
}

export function previewBox(key, rows, { onConfirm, onBack, onCheck, note }) {
  const err = el('div', { class: 'notice error', role: 'alert', hidden: true });
  const back = el('button', { type: 'button', class: 'secondary', id: 'ordBackEdit-' + key, title: 'Wraca do formularza — nic nie zostało zapisane', 'data-kbd': 'Esc', onclick: () => onBack() }, 'Wróć do edycji');
  const ok = gw(el('button', { type: 'button', class: 'primary', id: 'ordConfirm-' + key, title: 'Zapisuje w Selly dokładnie zmiany z listy powyżej', 'data-kbd': 'Ctrl S' }, 'Zatwierdź i zapisz w Selly'));
  ok.addEventListener('click', saveRunner({ key, ok, back, err, onConfirm, onCheck, retry: 'spróbuj ponownie albo wróć do edycji', alive: () => box.isConnected }));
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

/**
 * Zapis sekcji: jedno kliknięcie (Enter, Ctrl+S); „było → będzie” stoi nad przyciskiem, wynik przy nagłówku sekcji. Kwoty = jedno okno, decyduje serwer (quickGate w shared/failover.js);
 * wartość zmieniona w Selly po otwarciu karty = nic nie zapisano, karta pokazuje aktualną, a wpisane zostają.
 * Sekcja formularza: podgląd z przyciskiem „Edytuj” albo od razu pola (tryb „Domyślnie w trybie edycji”). cfg: { id, title, sub, fields, view(o), extraView(o), attention } */
export function section(C, cfg) {
  const host = el('div', { class: 'card ord-sec' + (cfg.attention ? ' ord-sec-attn' : ''), id: 'ordSec-' + cfg.id });
  let submitting = false, editing = C.editDefault, ctls = [], errBox = null, saveBtn = null, flag = null, chgs = null, saved = '';
  const sec = { host, dirty: () => editing && ctls.some(c => c.changed()), render, setEditing };

  const checkOne = c => {
    const text = !c.f.type || c.f.type === 'text' || c.f.type === 'textarea';
    const chk = (c.f.check ? CHECKS[c.f.check](c.val()) : null) || (text ? lengthCheck(c.f.k, c.val()) : null);
    if (c.warn) { c.warn.textContent = chk ? chk.msg : ''; c.warn.className = 'ord-warn' + (chk && chk.err ? ' err' : ''); c.warn.hidden = !chk; }
    return chk;
  };
  const refreshState = () => {
    const list = ctls.filter(c => c.changed()), n = list.length, blocked = ctls.some(c => { const k = checkOne(c); return k && k.err; });
    if (saveBtn) { saveBtn.disabled = !n || blocked; saveBtn.title = !n ? 'Nie ma zmian do zapisania' : blocked ? 'Popraw zaznaczone pola, aby zapisać' : 'Od razu zapisuje w Selly zmiany z listy obok (' + n + '). Zapytamy tylko przy zmianie kwoty.'; }
    if (chgs) chgs.set(list.map(c => ({ label: c.f.label, before: showVal(c, c.orig), after: showVal(c, c.val()) })));
    if (n && saved) { saved = ''; const m = host.querySelector('#ordSaved-' + cfg.id); if (m) m.remove(); }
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

  // Błąd → wyjątek (komunikat pod formularzem, wpisane wartości zostają)
  async function save(changed) {
    const fields = {}, expect = {};
    for (const c of changed) { fields[c.f.k] = c.send(); expect[c.f.k] = c.orig; }
    const sent = new Map(ctls.map(c => [c, c.val()]));   // wpisane w trakcie zapisu zostaje w formularzu jako niezapisane
    const { saveWithRisk, changedInSelly } = await import('./produktPodglad.js?v=56c844f7');
    try {
      if (!await saveWithRisk(ok => api('orders:update', { id: C.id, fields, quick: true, expect, ...ok }), { write: 'zamowienia', was: Object.fromEntries(changed.filter(c => c.f.type === 'number').map(c => [c.f.k, num(c.orig) || 0])) })) { showForm(); return; }
    } catch (e) {
      if (!changedInSelly(e)) throw e;
      await C.refresh(true); showForm(changed, changedInSelly(e));
      return;
    }
    flash('', 'Zapisano w Selly: ' + cfg.title.toLowerCase() + ' (' + changed.length + ' ' + (changed.length === 1 ? 'pole' : 'pól') + ')');
    saved = '✓ Zapisano w Selly';
    try { await C.refresh(); } catch (e) { /* zapis się udał; dane odświeży ponowne otwarcie karty */ }
    const late = ctls.filter(c => sent.has(c) && c.val() !== sent.get(c));
    editing = C.editDefault || late.length > 0;
    if (late.length) { showForm(late); return; }
    sec.render(); focusAfter();
  }

  // Po zapisie bez potwierdzenia: świeże zamówienie z Selly porównane z wysłanymi wartościami (wpisany tekst zostaje w formularzu, gdy zmiany nie ma)
  async function checkSaved(changed) {
    await C.refresh(true);
    const same = c => { const now = buildControl(C, c.f, C.o); return typeof c.send() === 'string' ? sameValue('text', now.val(), c.val()) : now.send() === c.send(); };
    if (!changed.every(same)) return false;
    flash('', 'Zmiana jest zapisana w Selly: ' + cfg.title.toLowerCase());
    editing = C.editDefault; sec.render(); focusAfter();
    return true;
  }

  /** Formularz od nowa z danymi karty i wpisanymi wartościami. drift: nazwy pól zmienionych w Selly → komunikat z aktualną wartością. */
  function showForm(changed = ctls.filter(c => c.changed()), drift) {
    const mine = changed.map(c => [c.f.k, c.val()]);
    render();
    for (const [k, v] of mine) { const c = ctls.find(x => x.f.k === k); if (!c) continue; if (c.f.type === 'flag') c.ctl.checked = v === '1'; else c.ctl.value = v; }
    refreshState();
    if (drift) {
      const now = ctls.filter(c => drift.includes(c.f.k)).map(c => c.f.label + ' (teraz: ' + showVal(c, c.orig) + ')').join(', ');
      errBox.textContent = 'Nic nie zapisano: po otwarciu karty w Selly zmieniło się: ' + (now || 'zamówienie') + '. Twoje wpisy zostały — porównaj i zapisz jeszcze raz.'; errBox.hidden = false;
    }
    if (!saveBtn.disabled) saveBtn.focus({ preventScroll: true });
  }

  function render() {
    const o = C.o;
    const head = (actions) => el('div', { class: 'card-head ord-sec-head' }, el('div', null, el('h2', null, cfg.title), cfg.sub ? el('div', { class: 'sub' }, cfg.sub) : null),
      saved ? el('span', { class: 'muted small', role: 'status', id: 'ordSaved-' + cfg.id }, saved) : null, actions);
    host.classList.toggle('ord-sheet', editing && !C.editDefault);   // telefon: edycja sekcji w pełnoekranowym arkuszu (CSS ≤ 640 px)
    if (editing) { const tile = host.closest('.ord-tile.folded'), fb = tile && tile.querySelector('.ord-fold'); if (fb) fb.click(); }   // edycja zwiniętej sekcji (telefon: domyślnie zwinięte) — rozwiń, inaczej arkusz bez formularza
    if (!editing) {
      ctls = []; chgs = null;
      host.classList.toggle('ord-sec-empty', !!(cfg.isEmpty && cfg.isEmpty(o)));
      host.replaceChildren(head(gw(el('button', { type: 'button', class: 'secondary', id: 'ordEdit-' + cfg.id, title: 'Edytuj: ' + cfg.title.toLowerCase(), onclick: () => { saved = ''; setEditing(true); } }, 'Edytuj'))),
        cfg.view(o), cfg.extraView ? cfg.extraView(o) : null);
      return;
    }
    host.classList.remove('ord-sec-empty');
    ctls = cfg.fields.map(f => buildControl(C, f, o));
    errBox = el('div', { class: 'notice error', role: 'alert', hidden: true });
    flag = el('span', { class: 'ord-dirty tip', hidden: true, title: 'W tej sekcji są niezapisane zmiany' }, '● niezapisane zmiany');
    saveBtn = gw(el('button', { type: 'button', class: 'primary', id: 'ordSave-' + cfg.id, 'data-kbd': 'Enter / Ctrl S', onclick: () => submit() }, 'Zapisz'));
    const cancel = el('button', { type: 'button', class: 'secondary', id: 'ordCancel-' + cfg.id, title: 'Odrzuć zmiany w tej sekcji', 'data-kbd': C.editDefault ? null : 'Esc', onclick: () => setEditing(false) }, 'Anuluj');
    chgs = changeList('ordChgs-' + cfg.id);
    let form = null, actions = null;
    async function submit() {
      if (submitting) return;   // pisanie w trakcie zapisu odblokowuje przycisk — zapis w toku nie wychodzi drugi raz
      const changed = ctls.filter(c => c.changed());
      if (!changed.length || ctls.some(c => { const k = checkOne(c); return k && k.err; })) { refreshState(); return; }
      submitting = true;
      try { await saveRunner({ key: cfg.id, ok: saveBtn, back: cancel, err: errBox, retry: 'popraw i zapisz ponownie', alive: () => form.isConnected, onConfirm: () => save(changed), onCheck: () => checkSaved(changed) })(); } finally { submitting = false; }
    }
    form = el('div', { class: 'ord-form' }, ctls.map(c => {
      c.warn = el('div', { class: 'ord-warn', hidden: true, role: 'status' });
      const lab = el('span', { class: 'ord-f-l' + (c.f.tip ? ' tip' : '') }, c.f.label);
      const wrap = el('label', { class: 'ord-f' + (c.f.wide ? ' wide' : '') + (c.f.type === 'flag' ? ' flag' : ''), title: c.f.tip || null }, c.f.type === 'flag' ? [c.ctl, lab] : [lab, c.ctl]);
      c.ctl.addEventListener('input', refreshState); c.ctl.addEventListener('change', refreshState);
      return el('div', { class: 'ord-fw' + (c.f.wide ? ' wide' : '') }, wrap, c.f.after ? c.f.after(c, C) : null, c.warn);
    }));
    actions = el('div', { class: 'ord-actions' }, cancel, saveBtn);
    // Klawiatura jak w formularzu: Enter w polu = „Zapisz”; Esc = „Anuluj” (gdy są zmiany — pytamy „Odrzucić zmiany?”)
    form.addEventListener('keydown', async ev => {
      const t = ev.target;
      if (ev.defaultPrevented) return;
      if (ev.key === 'Enter' && ctls.some(c => c.ctl === t) && t.matches('input:not([type=checkbox]):not([type=radio])') && !ev.isComposing) { ev.preventDefault(); if (!saveBtn.disabled) saveBtn.click(); }
      else if (ev.key === 'Escape' && !C.editDefault) {
        ev.preventDefault();
        if (!ctls.some(c => c.changed()) || await askConfirm('Odrzucić zmiany?\n\nZmienione pola w sekcji „' + cfg.title + '” nie zostaną zapisane.', { title: 'Odrzucić zmiany?', confirmLabel: 'Odrzuć' })) setEditing(false);
      }
    });
    host.replaceChildren(head(flag), form, chgs.node, errBox, actions);
    refreshState();
  }
  render();
  return sec;
}

// ─── Faktury ────────────────────────────────────────────────────────────────

// Rodzaje dokumentów włączone w panelu (invoices:forms; Strażnik Selly) — wspólne dla kart, odświeżane co minutę; brak prawa / błąd = {} (tylko faktura VAT)
let kindsCache = null;
const invoiceKinds = () => {
  if (!kindsCache || Date.now() - kindsCache.ms > 60e3) kindsCache = { ms: Date.now(), p: api('invoices:forms', {}).then(r => (r && r.kinds) || {}).catch(() => ({})) };
  return kindsCache.p;
};
export function invoicesCard(C) {
  const host = el('div', { class: 'card', id: 'ordInvoices' });
  const pick = (inv, keys) => { for (const k of keys) if (inv[k] != null && inv[k] !== '') return inv[k]; return ''; };
  // Wystawianie: formularz Selly „Utworzenie faktury do zamówienia” na sesji użytkownika (fakturaWystaw.js → invoices:issue) — numer i dane
  // sprzedawcy nadaje Selly (nie REST API, które wymagałoby wpisania numeru ręcznie). Korekta i usunięcie: tylko administrator (lista faktur → „Więcej ▾”).
  // Paragon, faktura wFirma i korekta (tylko administrator): przyciski tylko, gdy Strażnik Selly odnalazł i sprawdził formularz (invoices:forms);
  // inaczej jeden link „… — zrób to w Selly ↗” z powodem w podpowiedzi.
  const admin = String(C.sellyUrl || '').split('?')[0];
  const issueHost = el('div', { id: 'ordInvIssueHost' });
  const openIssue = (kind, invoiceId) => async () => { if (issueHost.firstChild) return; const { issuePanel } = await import('./fakturaWystaw.js?v=56c844f7');   // leniwie: karta bez dodatkowego pliku na starcie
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
    hasActive && isAdmin ? sellyLink('Faktura w Selly ↗', issueUrl(admin, C.id), 'Otwiera fakturę tego zamówienia w Selly (nowa karta). Usunąć ją możesz też w panelu: „Wszystkie faktury” → „Więcej ▾” (poza fakturami przekazanymi do KSeF / wFirma).') : null,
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
    host.replaceChildren(head, receipt, splitInv, el('p', { class: 'muted small' }, 'Pobieram faktury…'), issueHost);   // wynik wystawienia (readback) nie znika podczas ponownego wczytania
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
    } catch (e) { host.replaceChildren(head, receipt, splitInv, el('div', { class: 'notice warn', role: 'status' }, 'Nie udało się pobrać faktur z Selly: ' + (e.message || 'błąd')), links, issueHost); }   // issueHost zostaje: wynik wystawienia (np. „nie widać w Selly — Sprawdź ponownie”) znika dopiero po zamknięciu przez użytkownika
  }
  load();
  return { host };
}

// ─── Co zostaje w Selly (brak zapisu w REST API, spec. 1.11) ─────────────────

const SELLY_ONLY = [
  ['Usuwanie pozycji z zamówienia (poza administratorem panelu)', 'API pozwala pozycje dodawać i zmieniać, ale nie usuwać. Administrator panelu usuwa pozycję przyciskiem „Usuń…” przy pozycji (formularzem Selly).'],
  ['Usuwanie faktury (poza administratorem panelu); paragon, korekta i faktura wFirma — dopóki Strażnik Selly ich nie włączy', 'Numerację prowadzi Selly. Fakturę VAT wystawisz w sekcji „Faktury i paragon” (formularzem Selly); paragon, fakturę wFirma i korektę (administrator) — tamże, gdy Strażnik Selly odnajdzie i sprawdzi ich formularze w Selly. Fakturę usuwa administrator: „Wszystkie faktury” → „Więcej ▾” → „Usuń fakturę…”.'],
  ['Usuwanie załączników, SMS do klienta', 'Załączniki obejrzysz, pobierzesz i dodasz w sekcji „Opiekun, data sprzedaży, paczka i inne pola z Selly” (tam też paragon i ceny zakupu pozycji); usuniesz je w Selly. Panel nie wysyła wiadomości do klienta.'],
  ['Wydruki (zamówienie, list przewozowy, do magazynu)', 'Drukuje Selly — w panelu: „Więcej ▾” → linki do wydruków (otwierają dokument w Selly), gdy Strażnik Selly pozna ich adresy; do tego czasu „Wydruki w Selly ↗” (karta zamówienia w Selly). Zwrot i reklamację utworzysz w panelu: „Więcej ▾” → „Utwórz zwrot…” / „Zgłoś reklamację…”.'],
];
export function sellyOnlyCard(C) {
  return el('details', { class: 'card ord-selly-only', id: 'ordSellyOnly' },
    el('summary', { title: 'Lista rzeczy z karty zamówienia Selly, których panel OSA nie zmienia, bo API Selly na to nie pozwala' }, 'Czego tu nie zmienisz (tylko w panelu Selly) ▾'),
    el('ul', null, SELLY_ONLY.map(([what, why]) => el('li', null, el('strong', null, what), ' — ', el('span', { class: 'muted' }, why)))),
    sellyLink('Otwórz to zamówienie w panelu Selly ↗', C.sellyUrl, 'Otwiera to zamówienie w panelu administracyjnym Selly w nowej karcie'));
}

// ─── Karta ──────────────────────────────────────────────────────────────────

// Bloki adresu i kontaktu (dane osobowe z Selly — tylko el() / textContent, nic nie logujemy)
const ADDR_KEYS = ['first_name', 'last_name', 'company', 'address', 'postcode', 'city', 'country'];
export const clean = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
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
export const copyBtn = (text, what, id) => el('button', { type: 'button', class: 'ghost small-btn ord-copy', id: id || null, title: 'Kopiuj ' + what + ' do schowka', 'aria-label': 'Kopiuj ' + what,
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

// Przewoźnik z przypisań sposobów dostawy w Przesyłkach (Worker dołącza go do orders:get jako exact.carrier) — bez zgadywania z nazwy.
/** Adres kolejki przewoźnika z tym zamówieniem w wyszukiwarce i oknem tworzenia (create=<id>, otwiera je Przesyłki po wczytaniu); brak przypisania → ekran Przesyłki. */
export function shipQueueHref(o, exact) {
  const c = exact && exact.carrier, nr = clean(o.order_number || o.number), id = /^\d{1,12}$/.test(String(o.order_id || '')) ? String(o.order_id) : '';
  return '#/przesylki' + (c && c.key ? '/' + encodeURIComponent(c.key) + (nr ? '?scope=all&q=' + encodeURIComponent(nr) + (id ? '&create=' + id : '') : '') : '');
}
// Furgonetka (wycena → oferta → utworzenie): okno boczne w karcie zamówienia, bez wychodzenia z karty; moduł ładowany dopiero po kliknięciu (bez kosztu wczytania karty)
export const TWO_STEP = { furgonetka: 'Furgonetka.pl' };   // klucz przewoźnika → nazwa w oknie
/** Okno boczne z przepływem Furgonetki (modules/przesylkiFurgo.js) dla zamówienia karty; Esc / „Zamknij” zamyka, po utworzeniu karta odświeża dane. */
export async function openShipDrawer(C, opener) {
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
  try { mod = await import('./przesylkiFurgo.js?v=56c844f7'); } catch (e) { box.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, 'Nie udało się wczytać okna przesyłki — odśwież panel.')); return; }
  const nr = clean(C.o.order_number || C.o.number), safe = /^https:\/\//.test(String(C.sellyUrl || ''));
  mod.furgoFlow(box, { carrier: c.key, name: TWO_STEP[c.key], orderId: C.id, orderNo: nr || C.id,
    sellyHref: safe ? C.sellyUrl : '', onCreated: () => { created = true; }, onClose: close });
  const f = box.querySelector('button, input, select'); if (f) f.focus({ preventScroll: true });
}
/** Czy znamy przewoźnika tego zamówienia: true / false (sposób dostawy nieprzypisany) / null (brak danych). */
export const carrierKnown = exact => (exact && exact.carrier ? !!exact.carrier.key : null);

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

// ─── Sekcje „Klient i kontakt”, „Adres wysyłki”, „Dane do faktury”, „Dostawa i płatność” (buildOrderCard w zamowieniaKarta.js) ─────────

export const contactSection = c => section(c, {
  id: 'contact', title: 'Klient i kontakt',
  fields: [{ k: 'email', label: 'E-mail', check: 'email', tip: 'Adres e-mail klienta (na niego Selly wysyła powiadomienia)' }, { k: 'phone', label: 'Telefon' }],
  view: o => {
    const mail = clean(o.email), tel = clean(o.phone), telHref = tel.replace(/[^\d+]/g, '');
    if (!mail && !tel) return el('p', { class: 'muted' }, 'Brak danych kontaktowych.');
    return el('div', { class: 'ord-blocks' }, mail ? contactRow('E-mail', mail, 'mailto:' + mail, 'e-mail', 'ordEmail') : null,
      tel ? contactRow('Telefon', tel, telHref ? 'tel:' + telHref : '', 'telefon', 'ordPhone') : null);
  },
});
export const shipSection = c => section(c, { id: 'ship', title: 'Adres wysyłki', fields: addrFields('ship', 'odbiorcy'),
  view: o => el('div', { class: 'ord-blocks' }, addrCard(o, 'ship', 'Odbiorca', 'ordShipAddr'), pickupBox(o, 'ordShipPickup')) });
export const invoiceSection = c => section(c, {
  id: 'invoice', title: 'Dane do faktury',
  fields: [{ k: 'invoice_as_ship', label: 'takie same jak adres wysyłki', type: 'flag', wide: true, tip: 'Po zaznaczeniu Selly użyje adresu wysyłki także na dokumencie sprzedaży' },
    { k: 'invoice_type', label: 'Dokument sprzedaży', type: 'select', text: true, wide: true, tip: 'Czy klient chce paragon, czy fakturę (Selly przyjmuje tylko te dwie wartości). Sam dokument wystawisz niżej, w sekcji „Faktury i paragon”.',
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
});

/** Znacznik „zdąży przed 6 I” (orientacyjnie) dla zamówienia bez listu z przypisanym przewoźnikiem — tylko w oknie listopad–6.01; moduł logiki i ustawienia (shipping:meta, odczyt z kopii, bez Selly) dopiero wtedy. */
function deadlineNode(c, o) {
  const k = c.exact && c.exact.carrier && c.exact.carrier.key;
  if (!k || clean(o.tracking_code) || ![10, 11, 0].includes(new Date().getMonth())) return '';   // poza listopad–styczeń: bez wiersza i bez ładowania
  const span = el('span', { class: 'ship-dl tip', id: 'ordDeadline' });
  const hide = () => { const dd = span.parentElement; if (dd) { dd.hidden = true; if (dd.previousElementSibling) dd.previousElementSibling.hidden = true; } };
  import('./przesylkiZegar.js?v=56c844f7').then(async z => {
    const now = Date.now();
    const m = await api('shipping:meta'), d = m.deadline || {}, cc = (d.carriers && d.carriers[k]) || {};
    const r = z.deadlineMark(now, (m.pickup || {})[k], { target: d.target, min: cc.min, max: cc.max }, c.exact.carrier.name);
    if (!r) { hide(); return; }
    span.className = 'ship-dl tip ' + r.level; span.title = r.tip; span.textContent = (r.level === 'ok' ? '✓ ' : '⚠ ') + r.text;
  }).catch(hide);
  return span;
}

export const deliverySection = c => {
  const s = section(c, {
    id: 'delivery', title: 'Dostawa i płatność',
    fields: [
      { k: 'delivery_id', label: 'Sposób dostawy', type: 'select', options: cc => cc.meta.deliveries || [] },
      { k: 'delivery_price', label: 'Koszt dostawy (zł)', type: 'number', check: 'money' },
      { k: 'payment_id', label: 'Sposób płatności', type: 'select', options: cc => cc.meta.payments || [] },
      { k: 'payment_price', label: 'Koszt płatności (zł)', type: 'number', check: 'money', tip: 'Dopłata za wybrany sposób płatności (np. za pobranie) — doliczana do sumy zamówienia' },
      { k: 'paid_price', label: 'Zapłacono (zł)', type: 'number', check: 'money', tip: 'Kwota, którą Selly uznaje za zapłaconą',
        after: ctl => el('button', { type: 'button', class: 'ghost small-btn', id: 'ordMarkPaidEdit', title: 'Wstawia wartość zamówienia (pozycje + dostawa + koszt płatności − rabat) w pole „Zapłacono”; przed zapisem zapytamy o kwotę',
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
        group('Dostawa', [['Sposób', o.delivery_name],
          ['Nr przesyłki', trk ? el('span', { class: 'ord-cval' }, el('span', { class: 'ord-code', id: 'ordTracking' }, trk), copyBtn(trk, 'numer przesyłki')) : '', 'Numer listu przewozowego / śledzenia'],
          ['Termin', o.delivery_time, 'Termin dostawy (tekst z Selly)'], ['Zdąży?', deadlineNode(c, o), 'Orientacyjnie: czy paczka dotrze przed datą docelową (np. 6 I) — z dziś, odbioru kuriera i czasu doręczenia z ustawień Przesyłek'], ['Realizacja do', dayOf(o.required_completion_date), 'Wymagana data realizacji zamówienia']]),
        group('Płatność', [['Sposób', o.payment_name], ['Opis rabatu', o.discount_description]]),
      ].filter(Boolean);
      // kwoty (koszt dostawy, dopłata, zapłacono, rabat) — tylko w „Podsumowaniu płatności”
      // paczkomat / punkt odbioru — wyróżniony w „Adres wysyłki” (tam trafia przesyłka)
      return groups.length ? el('div', { class: 'ord-dgroups' }, groups) : el('p', { class: 'muted' }, 'Brak danych dostawy i płatności.');
    },
    // „Oznacz jako opłacone” (z podglądem) i narzędzie administratora „budowa formularza przesyłki” — w nagłówku karty: pasek „Następny krok” i „Więcej ▾”
  });
  return s;
};