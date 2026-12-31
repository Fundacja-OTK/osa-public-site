// Wspólny wybór i wgranie obrazka do Selly (logo producenta; gotowe także dla zdjęć produktów).
// Przeglądarka robi tylko wstępne sprawdzenie (rozmiar, magiczne bajty) dla szybkiej podpowiedzi — rozstrzyga serwer (panel/worker/src/lib/imageUpload.js).
// Podgląd przed wysłaniem: adres blob: (dozwolony w CSP img-src), zwalniany po zamknięciu; plik nie trafia do pamięci przeglądarki na stałe.
import { el, flash } from './ui.js?v=8393ab54';
import { confirmDialog } from './confirm.js?v=8393ab54';

export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const LABEL = { png: 'PNG', jpeg: 'JPG', webp: 'WebP', gif: 'GIF' };

/** Typ obrazka z pierwszych bajtów (Uint8Array) albo null. Czysta funkcja — ta sama reguła co na serwerze (bez sprawdzania struktury). */
export function sniffType(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  const s = String.fromCharCode(...b.subarray(0, 12));
  if (s.slice(0, 4) === 'RIFF' && s.slice(8, 12) === 'WEBP') return 'webp';
  if (s.slice(0, 6) === 'GIF87a' || s.slice(0, 6) === 'GIF89a') return 'gif';
  return null;
}

const toBase64 = f => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => bad(new Error('Nie udało się odczytać pliku.')); r.readAsDataURL(f); });
const head = f => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(new Uint8Array(r.result)); r.onerror = () => bad(new Error('Nie udało się odczytać pliku.')); r.readAsArrayBuffer(f.slice(0, 16)); });
const kb = n => (n >= 1048576 ? (Math.round(n / 104857.6) / 10) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' kB');
const httpsOnly = u => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');

/**
 * Karta wgrywania obrazka.
 * o: { id (prefiks id elementów), write (sekcja prawa zmian), title, sub, currentUrl, alt, types ['png','jpeg','webp'], canEdit,
 *      confirmTitle, confirmText, actionLabel, upload: async base64 → { url?, verified?, note? }, onDone?(result) }
 */
export function imageUploadCard(o) {
  const types = o.types || ['png', 'jpeg', 'webp'];
  const okList = types.map(t => LABEL[t]).join(', ');
  const accept = types.map(t => 'image/' + t).join(',');
  let objUrl = '', file = null, current = httpsOnly(o.currentUrl);
  const drop = () => { if (objUrl) URL.revokeObjectURL(objUrl); objUrl = ''; };

  const curBox = el('div', { class: 'iu-current', id: o.id + 'Current' });
  const showCurrent = () => curBox.replaceChildren(current
    ? el('img', { src: current, alt: o.alt || 'Aktualny obrazek', loading: 'lazy', referrerpolicy: 'no-referrer', title: 'Aktualny obrazek w Selly' })
    : el('div', { class: 'muted' }, 'Brak — jeszcze nie wgrano.'));
  showCurrent();

  const prev = el('div', { class: 'iu-preview', id: o.id + 'Preview', hidden: true });
  const msg = el('div', { role: 'status', id: o.id + 'Msg' });
  const input = el('input', { type: 'file', accept, id: o.id + 'File', disabled: !o.canEdit, 'aria-label': 'Wybierz plik obrazka z dysku',
    title: o.canEdit ? 'Dozwolone: ' + okList + ', do 5 MB. Obrazek zobaczysz przed wysłaniem.' : 'Brak uprawnień do zmian w tej sekcji' });
  const send = el('button', { type: 'button', class: 'primary', write: o.write, id: o.id + 'Send', disabled: true,
    title: 'Najpierw wybierz plik — podgląd zobaczysz przed wysłaniem' }, o.actionLabel || (current ? 'Podmień' : 'Wgraj'));

  const reset = () => { drop(); file = null; input.value = ''; prev.hidden = true; prev.replaceChildren(); send.disabled = true; };
  const err = t => msg.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, t));

  input.addEventListener('change', async () => {
    msg.replaceChildren(); drop(); file = null; send.disabled = true; prev.hidden = true;
    const f = input.files && input.files[0];
    if (!f) return;
    if (f.size > IMAGE_MAX_BYTES) { err('Plik jest większy niż 5 MB (' + kb(f.size) + '). Zmniejsz go i spróbuj ponownie.'); input.value = ''; return; }
    let t = null;
    try { t = sniffType(await head(f)); } catch (e) { /* serwer i tak sprawdzi */ }
    if (!t || !types.includes(t)) { err('To nie jest obsługiwany obrazek (dozwolone: ' + okList + '; SVG niedozwolone).'); input.value = ''; return; }
    file = f; objUrl = URL.createObjectURL(f);
    prev.replaceChildren(el('img', { src: objUrl, alt: 'Podgląd wybranego pliku' }), el('div', { class: 'muted small' }, 'Wybrany plik: ' + LABEL[t] + ', ' + kb(f.size) + ' — jeszcze nie wysłany.'));
    prev.hidden = false; send.disabled = !o.canEdit;
    send.title = current ? 'Zapyta przed zastąpieniem obecnego obrazka' : 'Wysyła wybrany obrazek do Selly';
  });

  /** Pierwszy obrazek: od razu, z blokadą przycisku; błąd przy karcie zamiast w oknie. */
  const sendNow = async c => {
    const t = send.textContent; let bad = false;
    send.disabled = true; send.textContent = 'Wysyłam…';
    await c.onConfirm({ fail: m => { bad = true; err(m); } });
    if (bad) send.textContent = t;
    return !bad;
  };
  send.addEventListener('click', async () => {
    if (!file) return;
    const f = file;
    // podgląd wybranego pliku jest już na ekranie; pytamy tylko przed zastąpieniem istniejącego obrazka (starego panel nie odzyska)
    const ask = current ? confirmDialog : sendNow;
    const ok = await ask({
      title: o.confirmTitle || 'Wgrać obrazek do Selly?', id: o.id + 'Confirm', confirmLabel: o.actionLabel || 'Wgraj', write: o.write,
      items: [o.confirmText || 'Obrazek zostanie wysłany do Selly i od razu widoczny w sklepie.',
        el('div', { class: 'iu-confirm' }, current ? el('figure', null, el('img', { src: current, alt: 'Obecny', referrerpolicy: 'no-referrer' }), el('figcaption', { class: 'muted small' }, 'Teraz')) : null,
          el('figure', null, el('img', { src: objUrl, alt: 'Nowy' }), el('figcaption', { class: 'muted small' }, 'Po zmianie (' + kb(f.size) + ')')))],
      onConfirm: async ({ fail }) => {
        try {
          const r = (await o.upload(await toBase64(f))) || {};
          if (r.url) current = httpsOnly(r.url) || current;
          showCurrent(); reset();
          if (r.verified === false) msg.replaceChildren(el('div', { class: 'notice warn' }, r.note || 'Selly przyjęło plik, ale nie potwierdziło zmiany — sprawdź w panelu Selly.'));
          else { msg.replaceChildren(); flash('', 'Zapisano w Selly'); }
          send.textContent = o.actionLabel || 'Podmień';
          if (o.onDone) o.onDone(r);
        } catch (e) { fail((e && e.message) || 'Nie udało się wysłać pliku.'); }
      },
    });
    if (!ok && file) send.disabled = false;
  });

  return el('div', { class: 'card zs-sec iu-card', id: o.id },
    el('div', { class: 'card-head' }, el('h2', null, o.title || 'Obrazek'), o.sub ? el('div', { class: 'sub' }, o.sub) : null),
    el('div', { class: 'iu-row' }, el('div', null, el('div', { class: 'zs-label' }, 'Teraz'), curBox), prev),
    el('div', { class: 'zs-actions' }, el('label', { class: 'field-inline tip', title: 'Dozwolone: ' + okList + ', do 5 MB, najwyżej 8000 px na bok. Plik sprawdza serwer; nazwę nadaje panel.' }, 'Plik ', input), send),
    msg);
}
