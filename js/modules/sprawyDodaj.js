// Karta zwrotu / reklamacji / zamówienia — dodawanie pozycji zwrotu i załącznika (Worker: modules/returnsCards.js, orderFiles.js; plik przechodzi przez wspólną walidację lib/imageUpload.js).
// Bez okien: pozycja = jedno kliknięcie albo Enter, plik = przeciągnij albo wybierz i gotowe. Serwer sprawdza kartę w Selly, plik i przycisk zapisu przed wysłaniem, a potem czyta
// kartę (sam mówi „dodano” / „nie zapisało się”). Podgląd zostaje tylko dla administratora, gdy Selly pokazuje nieznany przycisk (przyciskSelly.js). E-mail do klienta nie wychodzi.
// Treść z Selly i od użytkownika wyłącznie przez el() / textContent.
import { el, flash } from '../core/ui.js?v=e1beff35';
import { fileToBase64 } from './produktKartaPliki.js?v=e1beff35';
import { sendDirect, unsureLine } from './przyciskSelly.js?v=e1beff35';

export const ATTACH_MAX_MB = 6;
const ACCEPT = '.pdf,.zip,.docx,.xlsx,.pptx,.jpg,.jpeg,.png,.webp,.gif,application/pdf,application/zip,image/jpeg,image/png,image/webp,image/gif';
const errOf = e => String((e && e.message) || 'Selly nie odpowiedziało.');

/** „Dodaj pozycję” (zwrot): nazwa produktu + ilość, Enter dodaje. positions = ile pozycji widać na karcie (serwer odmówi, gdy karta zmieniła się w Selly). */
export function itemAddBox({ P, screen, id, positions, write, done }) {
  const enter = ev => { if (ev.key === 'Enter') { ev.preventDefault(); if (!btn.disabled) btn.click(); } };
  const name = el('input', { type: 'text', id: P + 'AddName', maxlength: 200, placeholder: 'Nazwa produktu', 'aria-label': 'Nazwa produktu', write: write || null, title: 'Nazwa pozycji tak, jak ma się pokazać na zwrocie (1–200 znaków)', onkeydown: enter });
  const qty = el('input', { type: 'text', id: P + 'AddQty', inputmode: 'numeric', value: '1', size: 4, 'aria-label': 'Ilość sztuk', write: write || null, title: 'Liczba sztuk (1–99999)', onkeydown: enter });
  const msg = el('div', { class: 'muted small', role: 'status', id: P + 'AddMsg' });
  const add = async () => {
    msg.textContent = '';
    const n = name.value.trim(), q = qty.value.trim(), action = 'returns:itemAdd';
    if (!n) { msg.textContent = 'Wpisz nazwę produktu.'; name.focus(); return; }
    if (!/^\d{1,5}$/.test(q) || Number(q) < 1) { msg.textContent = 'Ilość: liczba całkowita od 1.'; qty.focus(); return; }
    btn.disabled = true; msg.textContent = 'Dodaję w Selly…';
    try {
      const out = await sendDirect(action, { screen, id, name: n, qty: q, positions });
      if (!out) { msg.textContent = 'Nic nie wysłano — przycisk Selly nie został zatwierdzony.'; return; }
      name.value = ''; qty.value = '1'; msg.textContent = '';
      flash('', out.verified ? 'Dodano: ' + n + ' × ' + q : 'Selly przyjęło zapis, ale nie widać jeszcze nowej pozycji — sprawdź kartę w Selly'); done();
    } catch (e) { if (e && e.uncertain) msg.replaceChildren(...unsureLine(action, e, add)); else msg.textContent = errOf(e); } finally { btn.disabled = false; }
  };
  const btn = el('button', { type: 'button', class: 'secondary', id: P + 'AddBtn', write: write || null, title: 'Dodaje pozycję do zwrotu w Selly (klient nie dostaje e-maila; usunąć pozycję może administrator)', onclick: add }, 'Dodaj pozycję');
  return el('div', { class: 'cs-add', id: P + 'AddBox' }, el('h4', { class: 'tip', title: 'Dopisuje do zwrotu kolejny produkt (istniejące pozycje zmienisz w „Zmień dane → Zmień pozycje”)' }, 'Dodaj pozycję'),
    el('div', { class: 'pk-upload' }, name, qty, btn), msg);
}

/**
 * Załączniki: przeciągnij plik na pole albo wybierz z dysku — wysyła się od razu, kilka naraz po kolei; wynik każdego pliku pod polem. Gdy Selly nie ma pola załączników, serwer odmawia przed wysłaniem.
 * Domyślnie zwrot / reklamacja (returns:fileAdd { screen, id }); karta zamówienia: action 'orders:fileAdd' + params { orderId, confirm: true }.
 * params może być funkcją (np. wybrany rodzaj pliku); done(wyniki) dostaje linie „plik — wynik”, noun: 'Załącznik' | 'Plik'.
 * Węzeł ma metodę take(pliki) — dla przeciągnięcia na całą sekcję.
 */
export function fileAddBox({ P, screen, id, write, done, action = 'returns:fileAdd', params = null, head = true, noun = ['Załącznik dodany', 'Załączniki dodane'], tip = 'Wybrane pliki od razu trafią do załączników w Selly (klient nie dostaje e-maila)', note = 'Klient nie dostaje e-maila.' }) {
  const fileIn = el('input', { type: 'file', id: P + 'AttFile', accept: ACCEPT, multiple: true, hidden: true, 'aria-label': 'Wybierz plik załącznika', onchange: () => { const fs = [...fileIn.files]; fileIn.value = ''; take(fs); } });
  const btn = el('button', { type: 'button', class: 'secondary', id: P + 'AttBtn', write: write || null, title: tip, onclick: () => fileIn.click() }, 'Wybierz plik');
  const msg = el('ul', { class: 'att-list small', role: 'status', id: P + 'AttMsg' });
  let queue = Promise.resolve();
  async function one(f, line) {
    const say = (cls, ...t) => { line.className = cls; line.replaceChildren(el('strong', null, f.name), ' — ', ...t); };
    if (f.size > ATTACH_MAX_MB * 1048576) { say('bad', 'za duży (limit ' + ATTACH_MAX_MB + ' MB), dodaj go w Selly.'); return false; }
    say('', 'wysyłam…');
    try {
      const out = await sendDirect(action, { ...(typeof params === 'function' ? params() : params || { screen, id }), name: f.name, base64: await fileToBase64(f) });
      if (!out) { say('bad', 'nic nie wysłano, przycisk Selly nie został zatwierdzony.'); return false; }
      say(out.verified ? 'ok' : '', out.verified ? 'dodany ✓' : 'Selly przyjęło plik, ale nie widać go jeszcze na karcie.');
      return true;
    } catch (e) { if (e && e.uncertain) say('bad', ...unsureLine(action, e, () => take([f]))); else say('bad', errOf(e)); return false; }
  }
  /** Pliki wychodzą po kolei (Selly zapisuje przy każdym cały formularz karty); po ostatnim karta wczytuje się raz. */
  function take(files) {
    if (!files.length || btn.disabled || btn.classList.contains('write-locked')) return queue;
    const lines = files.map(f => { const li = el('li', null, el('strong', null, f.name), ' — czeka'); msg.append(li); return li; });
    queue = queue.then(async () => {
      let any = false; const bad = [];
      for (const [i, f] of files.entries()) { if (await one(f, lines[i])) any = true; else bad.push(lines[i].textContent); }
      if (any && bad.length) { flash('', 'Nie dodano: ' + bad.join('; ').slice(0, 280), 'error'); done(lines); return; }   // karta wczyta się od nowa — powód zostaje w komunikacie
      if (any) { flash('', noun[files.length === 1 ? 0 : 1] + ' w Selly'); done(lines); }
    });
    return queue;
  }
  const over = on => box.classList.toggle('over', on);
  const box = el('div', { class: 'att-drop', id: P + 'AttDrop', title: 'Upuść tu pliki z dysku — od razu trafią do Selly' }, btn, el('span', { class: 'muted small att-hint' }, 'albo przeciągnij go tutaj'), fileIn);
  const node = el('div', { class: 'cs-add', id: P + 'AttBox' }, !head ? null : el('h4', { class: 'tip', title: 'Typ pliku panel rozpoznaje z zawartości (nie z rozszerzenia). PDF ze skryptami, archiwa z programami i dokumenty z makrami są odrzucane.' }, 'Dodaj załącznik'),
    box, msg, el('p', { class: 'muted small' }, 'PDF, ZIP, Word, Excel, PowerPoint lub obrazek, do ' + ATTACH_MAX_MB + ' MB. ' + note));
  box.addEventListener('dragover', ev => { ev.preventDefault(); over(true); });
  box.addEventListener('dragleave', () => over(false));
  box.addEventListener('drop', ev => { ev.preventDefault(); ev.stopPropagation(); over(false); take([...((ev.dataTransfer && ev.dataTransfer.files) || [])]); });
  node.take = take;
  return node;
}
