// Karta zwrotu / reklamacji — dodawanie pozycji zwrotu i załącznika (Worker: modules/returnsCards.js; plik przechodzi przez wspólną walidację lib/imageUpload.js).
// Zawsze: podgląd (dryRun — serwer sprawdza kartę w Selly i plik, nic nie wysyła) → okno potwierdzenia → zapis z opId. E-mail do klienta z panelu nie wychodzi.
// Treść z Selly i od użytkownika wyłącznie przez el() / textContent.
import { el, flash, money } from '../core/ui.js?v=3d33f7ae';
import { confirmDialog } from '../core/confirm.js?v=3d33f7ae';
import { api } from '../core/client.js?v=3d33f7ae';
import { fileToBase64 } from './produktKartaPliki.js?v=3d33f7ae';
import { dryRunWithButton } from './przyciskSelly.js?v=3d33f7ae';

export const ATTACH_MAX_MB = 6;
const ACCEPT = '.pdf,.zip,.docx,.xlsx,.pptx,.jpg,.jpeg,.png,.webp,.gif,application/pdf,application/zip,image/jpeg,image/png,image/webp,image/gif';
const str = v => (v == null ? '' : String(v));
const sizeText = n => (n >= 1048576 ? money(n / 1048576) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' kB');
const newOpId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

/** Podgląd → potwierdzenie → zapis. Zwraca wynik serwera albo null (anulowano / błąd — komunikat w msg). */
async function flow(action, params, msg, o) {
  let pre;
  try { pre = await dryRunWithButton(action, params); }
  catch (e) { msg.textContent = (e && e.message) || 'Odrzucone.'; return null; }
  if (!pre) { msg.textContent = 'Nic nie wysłano — przycisk Selly nie został zatwierdzony.'; return null; }
  const opId = newOpId();
  let out = null;
  const ok = await confirmDialog({ id: o.dialogId, title: o.title, confirmLabel: 'Zapisz w Selly', focus: 'ok', write: o.write || null,
    body: el('div', null, el('p', null, o.what), o.items(pre), el('p', { class: 'muted small' }, o.note)),
    onConfirm: async ({ close, fail }) => {
      try { out = await api(action, { ...params, opId }); close(); }
      catch (e) { fail((e && e.message) || 'Zapis nie powiódł się.'); }
    } });
  return ok ? out : null;
}

/** „Dodaj pozycję” (zwrot): nazwa produktu + ilość. positions = ile pozycji widać na karcie (serwer odmówi, gdy karta zmieniła się w Selly). */
export function itemAddBox({ P, screen, id, positions, write, done }) {
  const name = el('input', { type: 'text', id: P + 'AddName', maxlength: 200, placeholder: 'Nazwa produktu', 'aria-label': 'Nazwa produktu', write: write || null, title: 'Nazwa pozycji tak, jak ma się pokazać na zwrocie (1–200 znaków)' });
  const qty = el('input', { type: 'text', id: P + 'AddQty', inputmode: 'numeric', value: '1', size: 4, 'aria-label': 'Ilość sztuk', write: write || null, title: 'Liczba sztuk (1–99999)' });
  const msg = el('div', { class: 'muted small', role: 'status', id: P + 'AddMsg' });
  const btn = el('button', { type: 'button', class: 'secondary', id: P + 'AddBtn', write: write || null, title: 'Sprawdzi kartę w Selly, pokaże nową pozycję i po potwierdzeniu ją doda (klient nie dostaje e-maila)', onclick: async () => {
    msg.textContent = '';
    const n = name.value.trim(), q = qty.value.trim();
    if (!n) { msg.textContent = 'Wpisz nazwę produktu.'; name.focus(); return; }
    if (!/^\d{1,5}$/.test(q) || Number(q) < 1) { msg.textContent = 'Ilość: liczba całkowita od 1.'; qty.focus(); return; }
    btn.disabled = true;
    try {
      const out = await flow('returns:itemAdd', { screen, id, name: n, qty: q, positions }, msg, { dialogId: P + 'AddConfirm', title: 'Dodać pozycję do zwrotu?', write,
        what: 'Do Selly trafi nowa pozycja zwrotu:',
        items: pre => el('ul', null, el('li', null, 'Pozycja ' + str(pre.row) + ': ', el('strong', null, str(pre.name))), el('li', null, 'Ilość: ' + str(pre.qty))),
        note: 'Selly zapisuje przy tym cały formularz zwrotu — panel odsyła pozostałe dane bez zmian. E-mail, etykieta i formularz zwrotu do klienta nie są wysyłane. Usunąć pozycję może później tylko administrator.' });
      if (out) { name.value = ''; qty.value = '1'; flash('', out.verified ? 'Pozycja dodana w Selly i sprawdzona' : 'Selly przyjęło zapis, ale nie widać jeszcze nowej pozycji — sprawdź kartę w Selly'); done(); }
    } finally { btn.disabled = false; }
  } }, 'Dodaj pozycję…');
  return el('div', { class: 'cs-add', id: P + 'AddBox' }, el('h4', { class: 'tip', title: 'Dopisuje do zwrotu kolejny produkt (istniejące pozycje zmienisz w „Zmień dane → Zmień pozycje”)' }, 'Dodaj pozycję'),
    el('div', { class: 'pk-upload' }, name, qty, btn), msg);
}

/**
 * „Dodaj załącznik”: plik z dysku (PDF, ZIP, Word, Excel, PowerPoint, obrazek). Gdy Selly nie ma pola załączników na karcie, serwer odmawia już na podglądzie.
 * Domyślnie zwrot / reklamacja (returns:fileAdd { screen, id }).
 */
export function fileAddBox({ P, screen, id, write, done, action = 'returns:fileAdd', params = null }) {
  const fileIn = el('input', { type: 'file', id: P + 'AttFile', accept: ACCEPT, 'aria-label': 'Wybierz plik załącznika', write: write || null });
  const msg = el('div', { class: 'muted small', role: 'status', id: P + 'AttMsg' });
  const btn = el('button', { type: 'button', class: 'secondary', id: P + 'AttBtn', write: write || null, title: 'Sprawdzi plik i kartę w Selly, pokaże nazwę, pod jaką trafi do Selly, i po potwierdzeniu go wyśle', onclick: async () => {
    const f = fileIn.files && fileIn.files[0];
    msg.textContent = '';
    if (!f) { msg.textContent = 'Najpierw wybierz plik.'; return; }
    if (f.size > ATTACH_MAX_MB * 1048576) { msg.textContent = 'Plik jest większy niż ' + ATTACH_MAX_MB + ' MB — większe pliki dodasz w Selly.'; return; }
    btn.disabled = true;
    try {
      const base64 = await fileToBase64(f);
      const out = await flow(action, { ...(params || { screen, id }), name: f.name, base64 }, msg, { dialogId: P + 'AttConfirm', title: 'Wysłać załącznik do Selly?', write,
        what: 'Plik trafi do załączników tej karty w Selly:',
        items: pre => el('ul', null, el('li', null, 'Nazwa w Selly: ', el('strong', null, str(pre.name))), el('li', null, 'Rodzaj: ' + str(pre.label || pre.type) + ' · ' + sizeText(Number(pre.size) || 0))),
        note: 'Selly zapisuje przy tym cały formularz karty — panel odsyła pozostałe dane bez zmian. E-mail do klienta nie jest wysyłany.' });
      if (out) { fileIn.value = ''; flash('', out.verified ? 'Załącznik dodany w Selly i sprawdzony' : 'Selly przyjęło plik, ale nie widać go jeszcze na karcie — sprawdź w Selly'); done(); }
    } finally { btn.disabled = false; }
  } }, 'Wyślij plik…');
  return el('div', { class: 'cs-add', id: P + 'AttBox' }, el('h4', { class: 'tip', title: 'Typ pliku panel rozpoznaje z zawartości (nie z rozszerzenia). PDF ze skryptami, archiwa z programami i dokumenty z makrami są odrzucane.' }, 'Dodaj załącznik'),
    el('div', { class: 'pk-upload' }, fileIn, btn), msg,
    el('p', { class: 'muted small' }, 'PDF, ZIP, Word, Excel, PowerPoint lub obrazek, do ' + ATTACH_MAX_MB + ' MB. Nazwa w Selly: litery bez polskich znaków, cyfry i myślniki.'));
}
