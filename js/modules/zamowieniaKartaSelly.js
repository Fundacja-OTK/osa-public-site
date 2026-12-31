// Karta zamówienia — to, czego REST API Selly nie zapisuje (P5): opiekun, data sprzedaży, zwrot transakcji, numer paczki i waga, dodatkowe koszty netto, komentarz zdarzenia (bez e-maila),
// załączniki (podgląd + dodawanie: orders:fileAdd), paragon (rodzaj dokumentu, numer, data), ceny zakupu pozycji w magazynach,
// notatka grupowa (z grupami) i zaplanowana zmiana statusu oraz usuwanie pozycji (tylko administrator panelu). Zapis formularzem karty zamówienia
// w Selly na sesji zalogowanego użytkownika (Worker: orders:cardForm / orders:cardSave / orders:itemDelete; ekran `zamowienie-karta`).
// Przebieg: dane z Selly dopiero po rozwinięciu sekcji (jedna strona Selly) → zmiany („było → będzie” nad przyciskiem) → „Zapisz” (jedno kliknięcie, Enter albo Ctrl+S)
// → zapis z kluczem opId → weryfikacja. Okno tylko przy cenie zakupu poza normą (0 zł albo zmiana ≥ 5×). Zapis bez potwierdzenia panel sprawdza sam (ponowny odczyt karty).
// Zmiana tych samych pól w Selly w międzyczasie = nic nie zapisano, karta pokazuje aktualne wartości, a wpisane zostają. Treść z Selly wyłącznie przez el() / textContent.
import { gateWrite, el, flash, sellyLink } from '../core/ui.js?v=56c844f7';
import { confirmDialog } from '../core/confirm.js?v=56c844f7';
import { guardForm } from '../core/dirty.js?v=56c844f7';
import { lookTwice } from '../core/settle.js?v=56c844f7';
import { changesLanded } from './sellySprawdz.js?v=56c844f7';
import { dateInput } from '../core/datepicker.js?v=56c844f7';
import { api } from '../core/client.js?v=56c844f7';
import { newOpId } from '../core/api.js?v=56c844f7';
import { fileAddBox } from './sprawyDodaj.js?v=56c844f7';

const gw = e => gateWrite(e, 'zamowienia');
const GROUP = /^notatki_grupy\[\d+\]$/;
const ZAKUP = /^zpm_cena_zakupu(\d+)\[(\d+)\]$/;   // cena zakupu netto pozycji <numer pozycji> w magazynie (wiersz magazynu na karcie Selly)
// [etykieta, podpowiedź] — nazwy pól formularza Selly (docs/selly-screens/zamowienia.view.rekord.md)
const LABELS = {
  opiekun_id: ['Opiekun zamówienia', 'Pracownik odpowiedzialny za to zamówienie (lista kont administratorów z Selly)'],
  data_sprzedazy: ['Data sprzedaży', 'Data sprzedaży zapisana w zamówieniu (trafia m.in. na dokument sprzedaży)'],
  zwrot_transakcji: ['Zwrot transakcji (zł)', 'Kwota zwrócona klientowi, zapisana w zamówieniu w Selly'],
  paczka: ['Numer paczki', 'Numer paczki z karty zamówienia w Selly (inne pole niż „Nr przesyłki” zapisywany przez API)'],
  przesylka_waga: ['Waga przesyłki (kg)', 'Waga paczki zapisana w zamówieniu w Selly'],
  zamowienie_dodatkowe_koszty_netto: ['Dodatkowe koszty netto (zł)', 'Dodatkowe koszty zamówienia netto (pole karty zamówienia w Selly)'],
  notatki_grupowe: ['Notatka grupowa', 'Notatka widoczna tylko dla zaznaczonych niżej grup administratorów Selly'],
  cron_zamowienie_status_id: ['Nowy status', 'Status, który Selly ustawi samo we wskazanym dniu i godzinie. „- wybierz -” = bez zaplanowanej zmiany. Bez e-maila do klienta.'],
  cron_data: ['Dzień zmiany', 'Dzień, w którym Selly zmieni status zamówienia'],
  cron_godzina: ['Godzina zmiany', 'Godzina (0–23), o której Selly zmieni status'],
  dokument: ['Dokument sprzedaży', 'Jaki dokument klient chce dostać: paragon albo faktura (pole karty zamówienia w Selly). Sama zmiana niczego nie wystawia — fakturę i paragon wystawisz w sekcji „Faktury i paragon”.'],
  paragon_numer: ['Numer paragonu', 'Numer paragonu zapisany w zamówieniu (np. paragon z kasy fiskalnej wpisany ręcznie). Zmiana nie wystawia paragonu.'],
  paragon_data_wystawienia: ['Data paragonu', 'Data wystawienia paragonu zapisana w zamówieniu'],
  komentarz: ['Komentarz do historii zdarzeń', 'Wpis w historii zdarzeń zamówienia w Selly (np. ustalenia z klientem). Bez e-maila do klienta. Po zapisie pole w Selly jest znowu puste — wpis zobaczysz w „Historii zdarzeń”.'],
};
const MAIN = ['opiekun_id', 'data_sprzedazy', 'paczka', 'przesylka_waga', 'zwrot_transakcji', 'zamowienie_dodatkowe_koszty_netto'];
const CRON = ['cron_zamowienie_status_id', 'cron_data', 'cron_godzina'];
const RECEIPT = ['dokument', 'paragon_numer', 'paragon_data_wystawienia'];
const labelOf = f => (LABELS[f.name] || [GROUP.test(f.name) ? 'Widoczna dla grupy: ' + (f.label || f.name) : (f.label || f.name)])[0];
const errText = r => (r && r.error) || 'nieznany błąd';

/** Jedno pole → { f, node, val(), changed() }. */
function control(f) {
  const id = 'ordSF-' + f.name.replace(/[^\w-]/g, '_');
  const [label, tip] = LABELS[f.name] || [labelOf(f), ''];
  let ctl;
  if (f.type === 'select' || f.type === 'radio') {   // radio (dokument: paragon / faktura) — jako lista wyboru
    ctl = el('select', { id }, (f.options || []).map(o => el('option', { value: o.value }, o.text || o.value)));
    ctl.value = f.value;
  } else if (f.type === 'checkbox') {
    ctl = el('input', { type: 'checkbox', id, checked: !!f.checked });
  } else if (f.type === 'textarea') {
    ctl = el('textarea', { id, rows: '3' }, f.value || '');
  } else if (f.type === 'date') {
    ctl = dateInput({ id, value: f.value || '', label, title: tip || null });
  } else {
    ctl = el('input', { type: 'text', id, autocomplete: 'off', value: f.value || '', inputmode: /waga|koszty|zwrot|zakupu/.test(f.name) ? 'decimal' : null, 'aria-label': ZAKUP.test(f.name) ? label : null });
  }
  const val = () => (f.type === 'checkbox' ? (ctl.checked ? (f.onValue || '1') : '') : ['select', 'radio', 'date'].includes(f.type) ? ctl.value : String(ctl.value).trim());
  const node = f.type === 'checkbox'
    ? el('label', { class: 'ord-f flag osa-chk', title: tip || 'Notatka grupowa będzie widoczna dla tej grupy administratorów Selly' }, ctl, ' ', label)
    : el('label', { class: 'ord-f' + (f.type === 'textarea' ? ' grow' : '') }, el('span', { class: 'ord-f-l' + (tip ? ' tip' : ''), title: tip || null }, label), ctl);
  const set = v => { if (f.type === 'checkbox') ctl.checked = v !== ''; else ctl.value = v; };
  const text = v => (f.options ? (f.options.find(o => o.value === v) || {}).text || v : f.type === 'checkbox' ? (v ? 'tak' : 'nie') : v) || '(puste)';
  return { f, ctl, node, val, set, text, changed: () => val() !== (f.value || '') };
}

/** Wypełnia sekcję „Opiekun, data sprzedaży, paczka…” (host w zamowieniaKarta.js, moduł ładowany dopiero po rozwinięciu). C: kontekst karty (id, sellyUrl). */
export function mountSellyFields(C, body) {
  let ctls = [], attach = null, waiting = null, saving = false, loadSeq = 0, noteWait = null;   // waiting: pliki upuszczone na sekcję, zanim się wczytała
  const typed = () => Object.fromEntries(ctls.filter(c => c.changed()).map(c => [c.f.name, c.val()]));
  load();
  return { take: files => { if (attach) attach.take(files); else waiting = files; } };

  /**
   * keep: wpisane i niezapisane wartości wracają na świeżą kartę — zbierane dopiero po odpowiedzi (nie w chwili pytania: w międzyczasie mógł skończyć się zapis
   * i zapisana już zmiana wracała jako niezapisana); note: komunikat { cls, text }. Dwa odczyty naraz (zapis i dodany załącznik): liczy się ostatni.
   */
  async function load(keep, note) {
    const my = ++loadSeq;
    if (note) noteWait = note;
    if (!keep) body.replaceChildren(el('p', { class: 'muted' }, 'Wczytuję z Selly…'));
    let r;
    try { r = await api('orders:cardForm', { orderId: C.id }); } catch (e) { r = { ok: false, error: e.message }; }
    if (my !== loadSeq) return;
    note = noteWait; noteWait = null;
    if (!r || r.ok === false || !r.data) {
      if (keep) { say('error', (note ? note.text + ' ' : '') + 'Nie udało się odświeżyć pól z Selly: ' + errText(r) + ' Wpisane zmiany zostały.'); return; }
      body.replaceChildren(el('div', { class: 'notice warn', id: 'ordSFErr' }, 'Nie udało się wczytać pól z Selly: ' + errText(r) + ' '),
        el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', onclick: () => load() }, 'Spróbuj ponownie'),
          sellyLink('Zmień w Selly ↗', C.sellyUrl, 'Otwiera to zamówienie w panelu Selly w nowej karcie')));
      return;
    }
    const mine = keep ? typed() : {};
    render(r.data);
    for (const c of ctls) if (Object.hasOwn(mine, c.f.name)) { c.set(mine[c.f.name]); c.ctl.dispatchEvent(new Event('input')); }
    if (note) say(note.cls, note.text);
    if (waiting && attach) { const w = waiting; waiting = null; attach.take(w); }
  }
  function say(cls, text) { const m = body.querySelector('#ordSFMsg'); if (m) { m.className = 'notice ' + cls; m.hidden = false; m.textContent = text; m.scrollIntoView({ block: 'nearest' }); } }

  function render(d) {
    // ceny zakupu: nazwa pozycji z karty (C.o.products, product_order_id) zamiast etykiety z HTML-a Selly
    const prodName = pid => { const p = ((C.o && C.o.products) || []).find(x => String(x.product_order_id) === pid); return p ? String(p.name || '') : ''; };
    for (const f of d.fields || []) { const m = ZAKUP.exec(f.name); if (m) f.label = 'Cena zakupu: ' + (prodName(m[1]) || 'pozycja ' + m[1]); }
    const by = Object.fromEntries((d.fields || []).map(f => [f.name, f]));
    ctls = (d.fields || []).map(control);
    const pick = names => ctls.filter(c => names.includes(c.f.name));
    const groups = ctls.filter(c => GROUP.test(c.f.name));
    const save = gw(el('button', { type: 'button', class: 'primary', id: 'ordSFSave', disabled: true, 'data-kbd': 'Ctrl S', onclick: () => saveNow() }, 'Zapisz zmiany'));
    const diff = el('ul', { class: 'ord-sf-diff small', id: 'ordSFDiff', 'aria-label': 'Co się zmieni' });
    const upd = () => {
      const ch = ctls.filter(c => c.changed()), n = ch.length;
      save.disabled = saving || !n || !d.canSave; save.textContent = n > 1 ? 'Zapisz zmiany (' + n + ')' : 'Zapisz zmiany';
      save.title = !d.canSave ? 'Selly nie pozwala zapisać tego formularza z panelu — zmień w Selly' : n ? 'Zapisuje w Selly zmiany z listy obok (klient nie dostaje wiadomości)' : 'Nie ma zmian do zapisania';
      diff.replaceChildren(...ch.map(c => el('li', null, el('span', { class: 'ord-diff-l' }, labelOf(c.f) + ': '), el('span', { class: 'ord-diff-old' }, c.text(c.f.value || '')), ' → ', el('strong', null, c.text(c.val())))));
    };
    for (const c of ctls) {
      c.ctl.addEventListener('input', upd); c.ctl.addEventListener('change', upd);
      if (c.f.type !== 'textarea') c.ctl.addEventListener('keydown', ev => { if (ev.key === 'Enter' && !save.disabled) { ev.preventDefault(); saveNow(); } });
    }
    const cron = pick(CRON), comment = pick(['komentarz']), receipt = pick(RECEIPT), zakup = ctls.filter(c => ZAKUP.test(c.f.name));
    const perItem = {}; for (const c of zakup) { const pid = ZAKUP.exec(c.f.name)[1]; perItem[pid] = (perItem[pid] || 0) + 1; }
    const multi = Object.values(perItem).some(n => n > 1);   // kolumna „Magazyn” tylko, gdy coś w niej jest
    const zakupRow = c => { const [, pid, wh] = ZAKUP.exec(c.f.name); c.ctl.classList.add('ord-in');
      return el('tr', { 'data-zakup': pid }, el('td', null, prodName(pid) || 'Pozycja ' + pid), multi ? el('td', { class: 'muted small', title: 'Numer wiersza magazynu w Selly (przy pozycji z kilku magazynów każdy ma własną cenę)' }, perItem[pid] > 1 ? 'magazyn #' + wh : '') : null, el('td', { class: 'n' }, c.ctl)); };
    const files = Array.isArray(d.files) ? d.files.filter(x => /^https:\/\//.test(String(x.href || ''))) : [];
    body.replaceChildren(
      el('p', { class: 'muted small' }, 'Zapisujemy tylko zmienione pola. Klient nie dostaje żadnej wiadomości.'),
      el('div', { class: 'ord-grid' }, pick(MAIN).map(c => c.node)),
      by.notatki_grupowe ? el('div', { class: 'ord-sf-notes ord-cm ord-cm-groups', title: 'Notatka grupowa — widoczna dla wybranych grup administratorów Selly' }, pick(['notatki_grupowe']).map(c => c.node),
        groups.length ? el('div', { class: 'ord-add-row', title: 'Grupy administratorów Selly, które zobaczą notatkę grupową' }, groups.map(c => c.node)) : null) : null,
      comment.length ? el('div', { class: 'ord-sf-notes ord-cm ord-cm-event', id: 'ordSFComment', title: 'Komentarz trafi do historii zdarzeń zamówienia w Selly — klient go nie dostaje e-mailem' }, comment.map(c => c.node)) : null,
      receipt.length ? el('div', { class: 'ord-sf-receipt', id: 'ordSFReceipt' }, el('div', { class: 'ord-eyebrow tip', title: 'Pola paragonu z karty zamówienia w Selly: rodzaj dokumentu, numer i data. Zapis tylko zmienia te pola — paragon wystawisz w sekcji „Faktury i paragon”.' }, 'Paragon i dokument sprzedaży'),
        el('div', { class: 'ord-grid' }, receipt.map(c => c.node))) : null,
      zakup.length ? el('details', { class: 'ord-bulk-items', id: 'ordSFZakup', open: zakup.length <= 6 || null },
        el('summary', { title: 'Ceny zakupu netto pozycji w magazynach (dane wewnętrzne — klient ich nie widzi; liczą się do marży w raportach Selly)' }, 'Ceny zakupu pozycji (' + zakup.length + ')'),
        el('div', { class: 'table-wrap' }, el('table', { class: 'ord-zakup' }, el('thead', null, el('tr', null, el('th', { title: 'Produkt' }, 'Produkt'),
          multi ? el('th', { class: 'tip', title: 'Wiersz magazynu z karty Selly — widoczny, gdy pozycja ma ceny w kilku magazynach' }, 'Magazyn') : null, el('th', { class: 'n tip', title: 'Cena zakupu netto za sztukę (zł), zapisana przy tej pozycji zamówienia w Selly' }, 'Cena zakupu netto (zł)'))),
        el('tbody', null, zakup.map(zakupRow))))) : null,
      el('div', { class: 'ord-sf-files', id: 'ordSFFiles' }, el('div', { class: 'ord-eyebrow tip', title: 'Załączniki pokazane na karcie zamówienia w Selly — podgląd i pobranie (otwierają się w nowej karcie) oraz dodawanie pliku. Usunąć załącznik można w Selly.' }, 'Załączniki'),
        files.length ? el('ul', { class: 'ord-files' }, files.map(x => el('li', null, el('a', { href: x.href, target: '_blank', rel: 'noopener noreferrer', title: 'Otwiera załącznik z Selly w nowej karcie' }, String(x.text || 'plik') + ' ↗'))))
          : el('p', { class: 'muted small' }, 'Brak załączników na karcie w Selly.'),
        attach = fileAddBox({ P: 'ordSF', head: false, write: 'zamowienia', action: 'orders:fileAdd', params: { orderId: C.id, confirm: true }, done: () => load(true) })),
      cron.length ? el('details', { class: 'ord-bulk-items', id: 'ordSFCron' },
        el('summary', { title: 'Selly samo zmieni status zamówienia we wskazanym dniu i godzinie (bez e-maila do klienta)' }, 'Zaplanowana zmiana statusu'),
        el('div', { class: 'ord-grid' }, cron.map(c => c.node))) : null,
      !ctls.length ? el('p', { class: 'muted' }, 'Selly nie pokazało żadnego z tych pól do zmiany (brak uprawnień w Selly albo inny układ formularza).') : null,
      el('div', { class: 'notice', id: 'ordSFMsg', role: 'status', hidden: true }),
      ctls.length ? el('div', { class: 'ord-sf-save' }, diff, el('div', { class: 'ord-actions' }, sellyLink('Otwórz w Selly ↗', C.sellyUrl, 'Otwiera to zamówienie w panelu Selly w nowej karcie'), save)) : sellyLink('Otwórz w Selly ↗', C.sellyUrl, 'Otwiera to zamówienie w panelu Selly w nowej karcie'));
    guardForm(body, () => ctls.some(c => c.changed()));
    upd();
  }

  /** Cena zakupu poza normą (0 zł albo co najmniej 5 razy inna niż była) — jedyny przypadek z oknem. */
  function oddPrices(ch) {
    return ch.filter(c => ZAKUP.test(c.f.name)).map(c => ({ c, was: Number(String(c.f.value || '').replace(',', '.')), now: Number(c.val().replace(',', '.')) }))
      .filter(x => x.now === 0 || (x.was > 0 && (x.now >= 5 * x.was || x.now * 5 <= x.was)));
  }

  async function saveNow() {
    const ch = ctls.filter(c => c.changed()), btn = body.querySelector('#ordSFSave');
    if (!ch.length || !btn || btn.disabled || saving) return;
    const changes = Object.fromEntries(ch.map(c => [c.f.name, c.val()])), expect = Object.fromEntries(ch.map(c => [c.f.name, c.f.value || '']));
    const odd = oddPrices(ch);
    if (odd.length && !await confirmDialog({ id: 'ordSFConfirm', title: 'Nietypowa cena zakupu — zapisać?', write: 'zamowienia', confirmLabel: ch.length > 1 ? 'Zapisz ' + ch.length + ' zmiany' : 'Zapisz tę cenę',
      body: 'Sprawdź, czy to nie pomyłka w przecinku. Cena zakupu liczy się do marży w raportach.', items: odd.map(x => el('span', null, el('strong', null, labelOf(x.c.f) + ': '), x.c.text(x.c.f.value || ''), ' → ', el('strong', null, x.c.val() + ' zł'))) })) return;
    saving = true;   // pole zmienione w trakcie zapisu nie odblokowuje „Zapisz” — drugi zapis wysłałby te same zmiany (np. komentarz) jeszcze raz
    btn.disabled = true; say('', 'Zapisuję w Selly…');
    let r;
    try { r = await api('orders:cardSave', { orderId: C.id, changes, expect, confirm: true, opId: newOpId() }); } catch (e) { r = { ok: false, uncertain: !!(e && e.uncertain), error: e.message }; }
    if (!r || (r.ok === false && (r.uncertain || r.unknown || r.code === 'pending'))) r = await check(changes, expect, r);
    saving = false;
    const bad = r.ok && r.data && r.data.verified === false ? (r.data.mismatches || []) : [];
    if (!r.ok) {
      if (r.code === 'conflict') { await load(true, { cls: 'warn', text: 'Nic nie zapisano: te pola zmieniły się w Selly po otwarciu karty. Pokazujemy aktualne wartości, a Twoje wpisy zostały — porównaj „było → będzie” i zapisz jeszcze raz.' }); return; }
      say('error', (r.uncertain || r.unknown ? '' : 'Nie zapisano: ') + errText(r)); btn.disabled = false; return;
    }
    for (const c of ctls) if (Object.hasOwn(changes, c.f.name) && !bad.includes(c.f.name)) c.f.value = changes[c.f.name];   // zapisane = nowy punkt odniesienia; „niezapisane” zostaje tylko to, czego Selly nie potwierdziło albo co dopisano w trakcie
    if (!bad.length) flash('', 'Zapisano w Selly');
    await load(true, bad.length ? { cls: 'warn', text: 'Selly nie przyjęło: ' + bad.map(n => labelOf((ctls.find(c => c.f.name === n) || { f: { name: n } }).f)).join(', ') + '. Wpisane wartości zostały — popraw je albo zmień w Selly.' } : null);
  }
  /** Zapis bez potwierdzenia: panel czyta kartę (a dla samego komentarza historię zdarzeń) i sam rozstrzyga. */
  async function check(changes, expect, r) {
    say('', 'Selly nie potwierdziło zapisu — sprawdzam, czy się zapisało…');
    const s = await lookTwice(async () => {
      const f = await api('orders:cardForm', { orderId: C.id });
      const v = f && f.ok !== false && f.data ? changesLanded(f.data.fields, changes, expect) : null;
      if (v !== null || !changes.komentarz) return v;
      const o = await api('orders:get', { id: C.id, live: false }), norm = t => String(t || '').replace(/\s+/g, ' ').trim();
      return Array.isArray(o.events) ? o.events.some(e => Object.values(e || {}).some(x => typeof x === 'string' && norm(x).includes(norm(changes.komentarz)))) : null;
    });
    if (s === 'saved') return { ok: true, data: { verified: true } };
    if (s === 'missing') return { ok: false, error: 'zmiany nie ma w Selly (sprawdziliśmy). Wpisane wartości zostały — kliknij „Zapisz zmiany” jeszcze raz.' };
    return { ok: false, uncertain: true, error: 'Nie wiadomo, czy się zapisało, a Selly teraz nie odpowiada. Wpisane wartości zostały — zajrzyj na kartę w Selly, zanim zapiszesz jeszcze raz.' };
  }
}

/**
 * „Usuń…” przy pozycji (przycisk w zamowieniaKarta.js, tylko administrator panelu; serwer też to sprawdza): sprawdzenie w Selly, czy jest link usuwania
 * tej pozycji (dryRun), okno potwierdzenia (danger „Usuń”) → usunięcie z opId → odświeżenie karty. Brak linku w Selly = komunikat, nic nie wysyłamy.
 */
export async function deleteItem(C, p, money, btn) {
  const itemId = String(p.product_order_id);
  btn.disabled = true;
  let pre;
  try { pre = await api('orders:itemDelete', { orderId: C.id, itemId, dryRun: true }); } catch (e) { pre = { ok: false, error: e.message }; }
  btn.disabled = false;
  if (!pre || pre.ok === false) { flash('', 'Nie można usunąć pozycji z panelu: ' + errText(pre), 'error'); return; }
  let opId = newOpId();
  confirmDialog({ id: 'ordItemDelConfirm', title: 'Usunąć pozycję z zamówienia?', danger: true, confirmLabel: 'Usuń', focus: 'cancel', write: 'zamowienia',
    body: (pre.data && pre.data.warn) || 'Tego nie da się cofnąć z panelu.',
    items: [el('span', null, el('strong', null, p.name || ('Pozycja ' + itemId))), 'Ilość: ' + String(p.quantity == null ? '—' : p.quantity) + ', wartość: ' + money(p.price_total) + ' zł'],
    onConfirm: async ({ fail }) => {
      const r = await api('orders:itemDelete', { orderId: C.id, itemId, confirm: true, opId });
      if (r && (r.uncertain || r.unknown)) {   // panel sam sprawdza, czy pozycja jest jeszcze w zamówieniu
        const s = await lookTwice(async () => { const o = await api('orders:get', { id: C.id, events: false, fresh: true }); return o.liveError || !o.order ? null : !(o.order.products || []).some(x => String(x.product_order_id) === itemId); });
        if (s === 'missing') { opId = newOpId(); fail('Pozycja nadal jest w zamówieniu — kliknij „Usuń” jeszcze raz.'); return; }
        if (s !== 'saved') { fail(errText(r)); return; }
      } else if (!r || r.ok === false) { fail('Nie usunięto: ' + errText(r)); return; }
      flash('', 'Usunięto pozycję z zamówienia w Selly');
      try { await C.refresh(); } catch (e) { /* karta odświeży się przy ponownym otwarciu */ }
    } });
}
