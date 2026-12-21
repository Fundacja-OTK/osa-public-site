// „Co nowego”: krótki dziennik zmian dla użytkowników (panel/app/data/co-nowego.json — wpisy dodaje człowiek, najnowszy pierwszy).
// Ładowany leniwie (import() z shell.js po starcie), plik danych pobierany dopiero wtedy. Okienko po wdrożeniu pokazuje się raz
// na urządzeniu: znacznik = id najnowszego wpisu w localStorage; dostępne też z menu konta (zawsze, bez względu na znacznik).
import { el } from './ui.js?v=57c66959';

export const SEEN_KEY = 'osa.whatsnew.seen';
export const DATA_URL = 'data/co-nowego.json';

/** Tylko poprawne wpisy: id, tytuł i tekst jako napisy w limitach; trasa tylko własny hash (#/…). Nigdy HTML. */
export function cleanEntries(data) {
  const list = data && Array.isArray(data.entries) ? data.entries : [];
  return list.slice(0, 30).filter(e => e && typeof e.id === 'string' && typeof e.title === 'string' && typeof e.text === 'string')
    .map(e => ({ id: e.id.slice(0, 60), date: typeof e.date === 'string' ? e.date.slice(0, 10) : '', title: e.title.slice(0, 80), text: e.text.slice(0, 400),
      route: typeof e.route === 'string' && /^#\/[a-z0-9\-\/]*$/.test(e.route) ? e.route : '' }));
}

export async function loadEntries(fetchImpl) {
  try {
    const res = await (fetchImpl || ((...a) => fetch(...a)))(DATA_URL);
    if (!res.ok) return [];
    return cleanEntries(await res.json());
  } catch (e) { return []; }
}

const getSeen = () => { try { return localStorage.getItem(SEEN_KEY) || ''; } catch (e) { return ''; } };
const setSeen = id => { try { localStorage.setItem(SEEN_KEY, id); } catch (e) { /* brak miejsca — okienko wróci następnym razem */ } };

let overlay = null;
function close(returnFocus) {
  if (overlay) { overlay.remove(); overlay = null; }
  document.removeEventListener('keydown', onKey);
  if (returnFocus && returnFocus.focus) returnFocus.focus();
}
const onKey = e => { if (e.key === 'Escape') close(); };

/** Okno z listą wpisów; zamknięcie zapisuje znacznik „widziane” (najnowszy wpis). */
export function showWhatsNew(entries, opts) {
  if (overlay || !entries.length) return false;
  const back = opts && opts.focus;
  const done = () => { if (entries[0].id !== 'brak') setSeen(entries[0].id); close(back); };
  const list = el('div', { id: 'wnList' }, entries.map(e => el('div', { class: 'wn-item', 'data-id': e.id },
    el('div', { class: 'wn-head' }, el('strong', null, e.title), e.date ? el('span', { class: 'small muted nw' }, e.date) : null),
    el('div', { class: 'small' }, e.text),
    e.route ? el('a', { class: 'btn-quiet', href: e.route, title: 'Przejdź do tej funkcji', onclick: done }, 'Otwórz →') : null)));
  overlay = el('div', { class: 'fb-overlay', id: 'wnOverlay', onclick: ev => { if (ev.target === overlay) done(); } },
    el('div', { class: 'card fb-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Co nowego w panelu' },
      el('h3', null, 'Co nowego w panelu'), list,
      el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'primary', id: 'wnClose', onclick: done }, 'Zamknij'))));
  document.body.append(overlay);
  document.addEventListener('keydown', onKey);
  const b = overlay.querySelector('#wnClose'); if (b) b.focus();
  return true;
}

/** Po starcie: pokaż raz, jeśli najnowszy wpis nie był jeszcze widziany. */
export async function autoShow(fetchImpl) {
  const entries = await loadEntries(fetchImpl);
  if (entries.length && getSeen() !== entries[0].id) showWhatsNew(entries);
}

/** Z menu konta: zawsze, niezależnie od znacznika. */
export async function openFromMenu(focusEl, fetchImpl) {
  const entries = await loadEntries(fetchImpl);
  showWhatsNew(entries.length ? entries : [{ id: 'brak', date: '', title: 'Brak wpisów', text: 'Dziennik zmian jest chwilowo pusty albo niedostępny.', route: '' }], { focus: focusEl });
}
