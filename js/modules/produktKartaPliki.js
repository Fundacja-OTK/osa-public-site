// Karta produktu — wgrywanie: plik do pobrania (zakładka „Dodatkowe → Pliki do pobrania”) i zdjęcie wariantu (zakładka „Warianty”: z galerii produktu albo z dysku).
// Serwer (Worker, modules/productFiles.js + lib/imageUpload.js) rozpoznaje typ z zawartości, nadaje nazwę i pilnuje limitów — tu tylko wygoda:
// wstępna kontrola rozmiaru, podgląd (dryRun: nazwa i typ z serwera, nic nie idzie do Selly) → potwierdzenie → wgranie → wynik odczytu kontrolnego.
import { el, flash, money } from '../core/ui.js?v=52f6e084';
import { confirmDialog } from '../core/confirm.js?v=52f6e084';
import { api } from '../core/client.js?v=52f6e084';
import { previewModal } from './produktPodglad.js?v=52f6e084';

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

const vidOf = v => str(v.variant_id != null ? v.variant_id : v.id);
const isHttps = u => typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(u);
const choiceName = c => (c.label ? c.label : 'zdjęcie nr ' + c.value);

/**
 * Sekcja „Zdjęcie wariantu” (zakładka „Warianty”): wybór wariantu, potem
 *  • zdjęcie z galerii produktu — opcje z formularza wariantu w Selly (products:variantPhotoChoices, odczyt na sesji Selly, wczytywany dopiero po otwarciu
 *    sekcji: o.load()), zapis wybranego numeru (products:variantPhoto { photoNr }) z podglądem było → będzie;
 *  • nowe zdjęcie z dysku (JPG / PNG / WebP / GIF) — podgląd z serwera → potwierdzenie → wgranie.
 * Brak wariantów = null. Zwraca { node, load }.
 */
export function variantPhotoSection({ id, variants }) {
  const vs = (Array.isArray(variants) ? variants : []).filter(v => v && /^\d{1,12}$/.test(vidOf(v)));
  if (!vs.length) return null;
  const pick = el('select', { id: 'prodVarPhotoPick', 'aria-label': 'Wariant', title: 'Wariant, któremu chcesz ustawić zdjęcie' },
    vs.map(v => el('option', { value: vidOf(v) }, variantLabel(v))));
  const pickedLabel = () => (pick.options[pick.selectedIndex] ? pick.options[pick.selectedIndex].textContent : '');

  // ── z galerii produktu ──
  const grid = el('div', { id: 'prodVarPhotoChoices', role: 'radiogroup', 'aria-label': 'Zdjęcia produktu do wyboru' });
  const selMsg = el('div', { class: 'muted small', role: 'status', id: 'prodVarPhotoSelMsg' });
  let choices = [], loadedFor = '', seq = 0;
  const current = () => choices.find(c => c.checked);
  const chosen = () => { const r = grid.querySelector('input[name=prodVarPhotoNr]:checked'); return r ? choices.find(c => c.value === r.value) : null; };
  const setBtn = el('button', { type: 'button', class: 'secondary', id: 'prodVarPhotoSet', write: 'produkty', disabled: true,
    title: 'Pokaże podgląd (było → będzie), a po potwierdzeniu ustawi wybrane zdjęcie produktu jako zdjęcie wariantu w Selly' }, 'Ustaw wybrane zdjęcie…');
  const syncBtn = () => {
    const c = chosen(), cur = current();
    setBtn.disabled = !c || (cur && cur.value === c.value);
    if (!setBtn.classList.contains('write-locked')) setBtn.title = !c ? 'Najpierw zaznacz zdjęcie' : cur && cur.value === c.value ? 'To zdjęcie wariant ma już teraz' : 'Pokaże podgląd (było → będzie), a po potwierdzeniu ustawi wybrane zdjęcie produktu jako zdjęcie wariantu w Selly';
    for (const li of grid.querySelectorAll('li')) li.classList.toggle('main', !!c && li.dataset.nr === c.value);
  };
  const paint = () => {
    if (!choices.length) { grid.replaceChildren(el('p', { class: 'muted', id: 'prodVarPhotoNone' }, 'Selly nie pokazuje przy tym wariancie zdjęć produktu do wyboru — najpierw dodaj zdjęcia produktu w zakładce „Zdjęcia” albo wyślij zdjęcie z dysku poniżej.')); syncBtn(); return; }
    grid.replaceChildren(el('ul', { class: 'pk-photos' }, choices.map(c => el('li', { class: 'pk-photo', 'data-nr': c.value },
      isHttps(c.img) ? el('img', { src: c.img, alt: 'Zdjęcie produktu ' + choiceName(c), loading: 'lazy', referrerpolicy: 'no-referrer' }) : el('div', { class: 'pk-noimg', title: 'Selly nie podało miniatury tej opcji' }, 'bez podglądu'),
      c.checked ? el('span', { class: 'pk-badge', title: 'To zdjęcie wariant ma teraz w Selly' }, 'Teraz') : null,
      el('label', { class: 'pk-chk', title: 'Zaznacz, aby ustawić to zdjęcie jako zdjęcie wariantu' },
        el('input', { type: 'radio', name: 'prodVarPhotoNr', value: c.value, checked: c.checked || null, write: 'produkty' }), ' ' + (c.label ? c.label : 'Zdjęcie nr ' + c.value))))));
    syncBtn();
  };
  grid.addEventListener('change', syncBtn);
  const load = async (force) => {
    const vid = pick.value;
    if (!force && loadedFor === vid) return;
    loadedFor = vid;
    const my = ++seq;
    choices = []; setBtn.disabled = true;
    grid.replaceChildren(el('p', { class: 'muted' }, 'Wczytuję zdjęcia z Selly…'));
    selMsg.textContent = '';
    try {
      const d = await api('products:variantPhotoChoices', { id, variantId: vid });
      if (my !== seq) return;
      choices = (d && Array.isArray(d.choices) ? d.choices : []).filter(c => c && /^\d{1,4}$/.test(str(c.value))).map(c => ({ value: str(c.value), label: str(c.label).slice(0, 80), img: str(c.img), checked: !!c.checked }));
      paint();
    } catch (e) {
      if (my !== seq) return;
      loadedFor = '';
      grid.replaceChildren(el('div', { class: 'notice warn', id: 'prodVarPhotoErr' }, 'Nie udało się wczytać zdjęć wariantu z Selly: ' + ((e && e.message) || 'błąd') + ' ',
        el('button', { type: 'button', class: 'ghost small', title: 'Spróbuj wczytać zdjęcia jeszcze raz', onclick: () => load(true) }, 'Spróbuj ponownie')));
    }
  };
  setBtn.addEventListener('click', () => {
    const c = chosen(), cur = current(), vid = pick.value, label = pickedLabel();
    if (!c) return;
    previewModal({ id: 'prodVarPhotoSetConfirm', title: 'Ustawić zdjęcie wariantu?', write: 'produkty', okLabel: 'Zapisz w Selly',
      intro: 'Wariant „' + label + '” pokaże w sklepie wybrane zdjęcie produktu.',
      rows: [{ label: 'Zdjęcie wariantu', before: cur ? choiceName(cur) : '(brak)', after: choiceName(c) }],
      note: 'Selly zapisuje przy tym cały formularz wariantu: panel odsyła cenę, stan i blokady dostaw takie, jakie są teraz w Selly (sprawdza je tuż przed wysłaniem i po nim).',
      onOk: async (close, fail) => {
        try {
          const out = await api('products:variantPhoto', { id, variantId: vid, photoNr: c.value });
          close();
          flash('', out && out.unchanged ? 'Wariant ma już to zdjęcie' : out && out.verified ? 'Zdjęcie wariantu zapisane w Selly i sprawdzone' : ((out && out.warn) || 'Selly przyjęło zmianę, ale nie potwierdziło jej — sprawdź wariant w Selly'));
          load(true);
        } catch (e) { fail('Nie udało się: ' + ((e && e.message) || 'błąd')); }
      } });
  });

  // ── z dysku ──
  const fileIn = el('input', { type: 'file', id: 'prodVarPhotoFile', accept: 'image/jpeg,image/png,image/webp,image/gif', 'aria-label': 'Zdjęcie wariantu z dysku', write: 'produkty' });
  const msg = el('div', { class: 'muted small', role: 'status', id: 'prodVarPhotoMsg' });
  const btn = el('button', { type: 'button', class: 'secondary', id: 'prodVarPhotoUp', write: 'produkty', title: 'Sprawdzi zdjęcie i po potwierdzeniu wyśle je do wybranego wariantu w Selly', onclick: async () => {
    const f = fileIn.files && fileIn.files[0];
    msg.textContent = '';
    if (!f) { msg.textContent = 'Najpierw wybierz zdjęcie.'; return; }
    if (f.size > PHOTO_MAX_MB * 1048576) { msg.textContent = 'Zdjęcie jest większe niż ' + PHOTO_MAX_MB + ' MB.'; return; }
    btn.disabled = true;
    try {
      const label = pickedLabel();
      const out = await sendWithConfirm('products:variantPhoto', { id, variantId: pick.value }, f, msg, { dialogId: 'prodVarPhotoConfirm', title: 'Ustawić zdjęcie wariantu?',
        what: 'Zdjęcie trafi do wariantu „' + label + '” w Selly i zastąpi jego dotychczasowe zdjęcie.', note: 'Selly zapisuje przy tym cały formularz wariantu: panel odsyła cenę, stan i blokady dostaw takie, jakie są teraz w Selly (sprawdza je tuż przed wysłaniem i po nim). Jeśli w tej samej chwili ktoś kupi ten wariant, sprawdź jego stan w Selly.' });
      if (out) { fileIn.value = ''; flash('', out.verified ? 'Zdjęcie wariantu zapisane w Selly i sprawdzone' : (out.warn || 'Selly przyjęło zdjęcie, ale nie potwierdziło zmiany — sprawdź wariant w Selly')); if (loadedFor) load(true); }
    } finally { btn.disabled = false; }
  } }, 'Wyślij zdjęcie wariantu…');

  pick.addEventListener('change', () => { if (loadedFor || seq) load(); });
  const node = el('div', { class: 'pk-sec', id: 'prodVarPhoto' },
    el('div', { class: 'pk-upload' }, el('label', { for: 'prodVarPhotoPick', class: 'muted small' }, 'Wariant:'), pick),
    el('h3', { class: 'tip', title: 'Zdjęcia, które produkt ma w galerii. Selly pokazuje wybrane zdjęcie po wybraniu wariantu na stronie produktu.' }, 'Zdjęcie z galerii produktu'),
    grid, el('div', { class: 'ord-actions' }, setBtn), selMsg,
    el('h3', { class: 'tip', title: 'Nowe zdjęcie trafia tylko do tego wariantu (nie do galerii produktu)' }, 'Nowe zdjęcie z dysku'),
    el('div', { class: 'pk-upload' }, fileIn, btn), msg);
  return { node, load };
}
