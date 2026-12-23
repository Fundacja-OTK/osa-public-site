// Karta produktu — zakładka „Zdjęcia”: galeria (opis, kolejność, główne, blokada w aukcjach, usuwanie), dodawanie z dysku / z adresu
// (zdjęcie wariantu — zakładka „Warianty”, produktKartaPliki.variantPhotoSection).
// Zdjęcia zapisują się od razu (nie przez pasek zapisu karty). Przeniesione z produktKarta.js bez zmian zachowania.
import { el, flash, sellyLink } from '../core/ui.js?v=5199cdb5';
import { askConfirm } from '../core/confirm.js?v=5199cdb5';
import { api } from '../core/client.js?v=5199cdb5';
import { fileToBase64 } from './produktKartaPliki.js?v=5199cdb5';

const isUrl = v => typeof v === 'string' && /^https?:\/\//i.test(v);
const isOn = v => v === true || v === 1 || v === '1' || v === 'true';
const str = v => (v == null ? '' : String(v));

/** o: { id, product (p — photo_nr zmieniany w miejscu), photos, variants, reload: () => loadExtra(true), sellyRoute } */
export function photosPanel(host, o) {
  const { id, product: p, photos, reload, sellyRoute } = o;
  const list = photos.slice().sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0));
  const mainIdx = Math.max(0, (Number(p.photo_nr) || 1) - 1);
  const act = async (fn, okMsg) => { try { await fn(); if (okMsg) flash('', okMsg); await reload(); } catch (e) { flash('', 'Nie udało się: ' + (e.message || 'błąd')); } };
  const move = (i, d) => act(async () => {
    const j = i + d; if (j < 0 || j >= list.length) return;
    await api('products:photoUpdate', { id, photoId: list[i].photo_id, fields: { position: j + 1 } });
    await api('products:photoUpdate', { id, photoId: list[j].photo_id, fields: { position: i + 1 } });
  });
  const cards = list.map((ph, i) => {
    const dsc = el('input', { type: 'text', value: str(ph.description), maxlength: '255', 'aria-label': 'Opis zdjęcia ' + (i + 1), placeholder: 'Opis (tekst alternatywny)', title: 'Opis zdjęcia — tekst alternatywny dla wyszukiwarek i czytników ekranu' });
    const saveDsc = el('button', { type: 'button', class: 'secondary small', write: 'produkty', hidden: true, title: 'Zapisuje opis tego zdjęcia w Selly', onclick: () => act(() => api('products:photoUpdate', { id, photoId: ph.photo_id, fields: { description: dsc.value } }), 'Opis zapisany') }, 'Zapisz opis');
    dsc.addEventListener('input', () => { saveDsc.hidden = dsc.value === str(ph.description); });
    return el('li', { class: 'pk-photo' + (i === mainIdx ? ' main' : ''), 'data-photo': String(ph.photo_id) },
      isUrl(ph.image_url) ? el('img', { src: ph.image_url, alt: ph.description || 'Zdjęcie ' + (i + 1), loading: 'lazy' }) : el('div', { class: 'pk-noimg' }, 'brak podglądu'),
      i === mainIdx ? el('span', { class: 'pk-badge', title: 'To zdjęcie jest główne — pokazuje się na listach produktów' }, 'Główne') : null,
      dsc, saveDsc,
      el('label', { class: 'pk-chk small', title: 'Zdjęcie nie trafi do galerii aukcji (np. Allegro) — zapis od razu' }, el('input', { type: 'checkbox', write: 'produkty', 'data-gallery': String(ph.photo_id), checked: isOn(ph.action_gallery) ? true : null,
        onchange: ev => act(() => api('products:photoUpdate', { id, photoId: ph.photo_id, fields: { action_gallery: ev.target.checked } }), ev.target.checked ? 'Zdjęcie zablokowane w aukcjach' : 'Zdjęcie odblokowane w aukcjach') }), el('span', { class: 'tip' }, 'Blokuj w aukcjach')),
      el('div', { class: 'pk-photo-act' },
        el('button', { type: 'button', class: 'secondary small', write: 'produkty', disabled: i === 0, title: i === 0 ? 'To zdjęcie jest już pierwsze' : 'Przesuń zdjęcie wcześniej w galerii', 'aria-label': 'Przesuń zdjęcie ' + (i + 1) + ' wcześniej', onclick: () => move(i, -1) }, '◀'),
        el('button', { type: 'button', class: 'secondary small', write: 'produkty', disabled: i === list.length - 1, title: i === list.length - 1 ? 'To zdjęcie jest ostatnie' : 'Przesuń zdjęcie później w galerii', 'aria-label': 'Przesuń zdjęcie ' + (i + 1) + ' później', onclick: () => move(i, 1) }, '▶'),
        el('button', { type: 'button', class: 'secondary small pk-ph-main', 'aria-label': 'Ustaw zdjęcie ' + (i + 1) + ' jako główne', write: 'produkty', disabled: i === mainIdx, title: i === mainIdx ? 'To zdjęcie jest już główne' : 'Ustaw jako zdjęcie główne produktu', onclick: () => act(async () => { await api('products:update', { id, fields: { photo_nr: i + 1 } }); p.photo_nr = i + 1; }, 'Zdjęcie główne zmienione') }, '★ Główne'),
        el('button', { type: 'button', class: 'secondary small danger', write: 'produkty', title: 'Usuwa to zdjęcie z produktu w Selly (zapytamy o potwierdzenie)', onclick: async () => { if (await askConfirm('Usunąć to zdjęcie z produktu w Selly?', { title: 'Usunąć zdjęcie?', confirmLabel: 'Usuń', danger: true })) act(() => api('products:photoDelete', { id, photoId: ph.photo_id }), 'Zdjęcie usunięte'); } }, 'Usuń')));
  });
  const fileIn = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', multiple: true, id: 'prodPhotoFile', 'aria-label': 'Wybierz zdjęcia z dysku' });
  const urlIn = el('input', { type: 'url', id: 'prodPhotoUrl', placeholder: 'https://… adres zdjęcia', 'aria-label': 'Adres zdjęcia w internecie', title: 'Selly pobierze zdjęcie z podanego adresu' });
  const msg = el('div', { class: 'muted small', role: 'status', id: 'prodPhotoMsg' });
  const upBtn = el('button', { type: 'button', class: 'primary', write: 'produkty', id: 'prodPhotoUp', title: 'Wysyła wybrane pliki do Selly (JPG, PNG, WebP lub GIF, do 5 MB każdy)', onclick: async () => {
    const files = [...fileIn.files];
    if (!files.length) { msg.textContent = 'Najpierw wybierz plik.'; return; }
    upBtn.disabled = true;
    let okN = 0;
    for (const f of files) {
      if (f.size > 5 * 1024 * 1024) { msg.textContent = f.name + ': plik większy niż 5 MB.'; continue; }
      try { msg.textContent = 'Wysyłam ' + f.name + '…'; await api('products:photoAdd', { id, name: f.name, mime: f.type, base64: await fileToBase64(f) }); okN++; } catch (e) { msg.textContent = f.name + ': ' + (e.message || 'błąd'); }
    }
    upBtn.disabled = false; fileIn.value = '';
    if (okN) { flash('', 'Dodano zdjęć: ' + okN); await reload(); }
  } }, 'Wyślij zdjęcia');
  const urlBtn = el('button', { type: 'button', class: 'secondary', write: 'produkty', id: 'prodPhotoUrlBtn', title: 'Dodaje zdjęcie z podanego adresu', onclick: async () => {
    if (!/^https?:\/\//i.test(urlIn.value.trim())) { msg.textContent = 'Podaj adres zaczynający się od http:// lub https://'; return; }
    urlBtn.disabled = true;
    try { await api('products:photoAdd', { id, url: urlIn.value.trim() }); urlIn.value = ''; flash('', 'Zdjęcie dodane'); await reload(); } catch (e) { msg.textContent = e.message || 'błąd'; }
    urlBtn.disabled = false;
  } }, 'Dodaj z adresu');
  host.replaceChildren(
    list.length ? el('ul', { class: 'pk-photos' }, cards) : el('div', { class: 'empty' }, 'Produkt nie ma jeszcze zdjęć.'),
    el('div', { class: 'pk-sec' }, el('h3', null, 'Dodaj zdjęcia'), el('div', { class: 'pk-upload' }, fileIn, upBtn), el('div', { class: 'pk-upload' }, urlIn, urlBtn), msg),
    (o.variants || []).length ? el('div', { class: 'pk-note', id: 'prodVarPhotoHint' }, 'Zdjęcie wariantu (z tej galerii albo z dysku) ustawisz w zakładce ',
      el('a', { href: '#/produkty/' + encodeURIComponent(id) + '?tab=warianty', class: 'btn-link', title: 'Przechodzi do zakładki „Warianty” → „Zdjęcie wariantu”' }, 'Warianty → Zdjęcie wariantu'), '.') : null,
    el('div', { class: 'pk-note' }, 'Zdjęcia zapisują się od razu (nie przez pasek zapisu). Kolejność: strzałki ◀ ▶. Rodzaj zdjęcia dla opisów AI i planowane blokady — w Selly: ',
      sellyLink('Zdjęcia w Selly ↗', sellyRoute('produkty.zmienProdukt', id), 'Otwiera produkt w Selly')));
}
