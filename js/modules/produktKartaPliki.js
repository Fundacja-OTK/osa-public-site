// Karta produktu — wgrywanie: plik do pobrania (zakładka „Dodatkowe → Pliki do pobrania”) i zdjęcie wariantu (zakładka „Zdjęcia”).
// Serwer (Worker, modules/productFiles.js + lib/imageUpload.js) rozpoznaje typ z zawartości, nadaje nazwę i pilnuje limitów — tu tylko wygoda:
// wstępna kontrola rozmiaru, podgląd (dryRun: nazwa i typ z serwera, nic nie idzie do Selly) → potwierdzenie → wgranie → wynik odczytu kontrolnego.
import { el, flash, money } from '../core/ui.js?v=da35fdbf';
import { confirmDialog } from '../core/confirm.js?v=da35fdbf';
import { api } from '../core/client.js?v=da35fdbf';

export const FILE_MAX_MB = 6, PHOTO_MAX_MB = 5;
const FILE_ACCEPT = '.pdf,.zip,.docx,.xlsx,.pptx,.jpg,.jpeg,.png,.webp,.gif,application/pdf,application/zip,image/jpeg,image/png,image/webp,image/gif';
const KINDS = [
  ['sold', 'Po zakupie (dla kupującego)', 'Plik dostaje klient, który kupił i opłacił produkt (np. plik do druku, instrukcja)'],
  ['desc', 'W opisie produktu (dla wszystkich)', 'Plik jest dostępny w opisie produktu dla każdego odwiedzającego (np. karta katalogowa)'],
];
const str = v => (v == null ? '' : String(v));
const sizeText = n => (n >= 1048576 ? money(n / 1048576) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' kB');

export const fileToBase64 = f => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => bad(new Error('Nie udało się odczytać pliku')); r.readAsDataURL(f); });

/**
 * Podgląd → potwierdzenie → wgranie. action: products:fileAdd | products:variantPhoto; params bez pliku; what: tekst „gdzie” do okna.
 * Zwraca wynik serwera albo null (anulowano / błąd — komunikat w msg).
 */
async function sendWithConfirm(action, params, f, msg, o) {
  const base64 = await fileToBase64(f);
  let pre;
  try { pre = await api(action, { ...params, name: f.name, base64, dryRun: true }); }
  catch (e) { msg.textContent = (e && e.message) || 'Plik odrzucony.'; return null; }
  let out = null;
  const ok = await confirmDialog({ id: o.dialogId, title: o.title, confirmLabel: 'Wyślij do Selly', focus: 'ok', write: 'produkty',
    body: el('div', null,
      el('p', null, o.what),
      el('ul', null,
        el('li', null, 'Nazwa w Selly: ', el('strong', null, str(pre.name))),
        el('li', null, 'Rodzaj: ' + str(pre.label || pre.type) + ' · ' + sizeText(Number(pre.size) || 0) + (pre.width ? ' · ' + pre.width + '×' + pre.height + ' px' : ''))),
      o.note ? el('p', { class: 'muted small' }, o.note) : null),
    onConfirm: async ({ close, fail }) => {
      try { out = await api(action, { ...params, name: f.name, base64 }); close(); }
      catch (e) { fail((e && e.message) || 'Wysyłanie nie powiodło się.'); }
    } });
  return ok ? out : null;
}

/** Pole „Dodaj plik do pobrania”: rodzaj (po zakupie / w opisie), plik, „Wyślij plik…”. reload() po udanym wgraniu. */
export function fileUploadBox({ id, reload }) {
  const fileIn = el('input', { type: 'file', id: 'pzFileIn', accept: FILE_ACCEPT, 'aria-label': 'Wybierz plik do pobrania', write: 'produkty' });
  const kind = el('select', { id: 'pzFileKind', 'aria-label': 'Gdzie ma być dostępny plik', write: 'produkty', title: 'Kto dostaje plik: kupujący po opłaceniu zamówienia albo każdy w opisie produktu' },
    KINDS.map(([v, label, tip]) => el('option', { value: v, title: tip }, label)));
  const msg = el('div', { class: 'muted small', role: 'status', id: 'pzFileUpMsg' });
  const btn = el('button', { type: 'button', class: 'secondary', id: 'pzFileUp', write: 'produkty', title: 'Sprawdzi plik, pokaże nazwę, pod jaką trafi do Selly, i po potwierdzeniu go wyśle', onclick: async () => {
    const f = fileIn.files && fileIn.files[0];
    msg.textContent = '';
    if (!f) { msg.textContent = 'Najpierw wybierz plik.'; return; }
    if (f.size > FILE_MAX_MB * 1048576) { msg.textContent = 'Plik jest większy niż ' + FILE_MAX_MB + ' MB — większe pliki dodasz w Selly.'; return; }
    btn.disabled = true;
    try {
      const k = KINDS.find(x => x[0] === kind.value) || KINDS[0];
      const out = await sendWithConfirm('products:fileAdd', { id, kind: k[0] }, f, msg, { dialogId: 'pzFileUpConfirm', title: 'Wysłać plik do Selly?',
        what: 'Plik trafi do listy „' + k[1] + '”. ' + k[2] + '.', note: 'Usunąć plik może później tylko administrator panelu.' });
      if (out) { fileIn.value = ''; flash('', out.verified ? 'Plik dodany w Selly i sprawdzony' : 'Selly przyjęło plik, ale nie widać go jeszcze na liście — sprawdź w Selly'); reload(); }
    } finally { btn.disabled = false; }
  } }, 'Wyślij plik…');
  return el('div', { class: 'pk-sec', id: 'pzFileUpBox' }, el('h3', null, 'Dodaj plik'),
    el('div', { class: 'pk-upload' }, kind, fileIn, btn), msg,
    el('p', { class: 'muted small tip', title: 'Typ pliku panel rozpoznaje z zawartości (nie z rozszerzenia). PDF ze skryptami, archiwa z programami i dokumenty z makrami są odrzucane.' },
      'PDF, ZIP, Word, Excel, PowerPoint lub obrazek, do ' + FILE_MAX_MB + ' MB. Nazwa w Selly: litery bez polskich znaków, cyfry i myślniki.'));
}

const variantLabel = v => {
  const f = Array.isArray(v.features) ? v.features.map(x => (x && x.name ? x.name + ': ' : '') + str(x && x.value)).filter(Boolean).join(', ') : '';
  return f || str(v.name || v.variant_name) || 'Wariant ' + str(v.variant_id != null ? v.variant_id : v.id);
};

/** Sekcja „Zdjęcie wariantu”: wybór wariantu i pliku (JPG / PNG / WebP / GIF). Brak wariantów = brak sekcji. */
export function variantPhotoBox({ id, variants }) {
  const vs = (Array.isArray(variants) ? variants : []).filter(v => v && /^\d{1,12}$/.test(str(v.variant_id != null ? v.variant_id : v.id)));
  if (!vs.length) return null;
  const pick = el('select', { id: 'prodVarPhotoPick', 'aria-label': 'Wariant', write: 'produkty', title: 'Wariant, któremu chcesz ustawić zdjęcie' },
    vs.map(v => el('option', { value: str(v.variant_id != null ? v.variant_id : v.id) }, variantLabel(v))));
  const fileIn = el('input', { type: 'file', id: 'prodVarPhotoFile', accept: 'image/jpeg,image/png,image/webp,image/gif', 'aria-label': 'Zdjęcie wariantu z dysku', write: 'produkty' });
  const msg = el('div', { class: 'muted small', role: 'status', id: 'prodVarPhotoMsg' });
  const btn = el('button', { type: 'button', class: 'secondary', id: 'prodVarPhotoUp', write: 'produkty', title: 'Sprawdzi zdjęcie i po potwierdzeniu wyśle je do wybranego wariantu w Selly', onclick: async () => {
    const f = fileIn.files && fileIn.files[0];
    msg.textContent = '';
    if (!f) { msg.textContent = 'Najpierw wybierz zdjęcie.'; return; }
    if (f.size > PHOTO_MAX_MB * 1048576) { msg.textContent = 'Zdjęcie jest większe niż ' + PHOTO_MAX_MB + ' MB.'; return; }
    btn.disabled = true;
    try {
      const label = pick.options[pick.selectedIndex] ? pick.options[pick.selectedIndex].textContent : '';
      const out = await sendWithConfirm('products:variantPhoto', { id, variantId: pick.value }, f, msg, { dialogId: 'prodVarPhotoConfirm', title: 'Ustawić zdjęcie wariantu?',
        what: 'Zdjęcie trafi do wariantu „' + label + '” w Selly i zastąpi jego dotychczasowe zdjęcie.', note: 'Selly zapisuje przy tym cały formularz wariantu: panel odsyła cenę, stan i blokady dostaw takie, jakie są teraz w Selly (sprawdza je tuż przed wysłaniem i po nim). Jeśli w tej samej chwili ktoś kupi ten wariant, sprawdź jego stan w Selly.' });
      if (out) { fileIn.value = ''; flash('', out.verified ? 'Zdjęcie wariantu zapisane w Selly i sprawdzone' : (out.warn || 'Selly przyjęło zdjęcie, ale nie potwierdziło zmiany — sprawdź wariant w Selly')); }
    } finally { btn.disabled = false; }
  } }, 'Wyślij zdjęcie wariantu…');
  return el('div', { class: 'pk-sec', id: 'prodVarPhoto' }, el('h3', { class: 'tip', title: 'Zdjęcie pokazywane po wybraniu wariantu na stronie produktu' }, 'Zdjęcie wariantu'),
    el('div', { class: 'pk-upload' }, pick, fileIn, btn), msg);
}
