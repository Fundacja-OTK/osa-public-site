// „Moje zgłoszenia”: własne zgłoszenia z panelu ze statusem nadanym przez administratora i jego odpowiedzią
// (feedback:mine, feedback:seen). Ładowany leniwie z menu konta. Treść zgłoszeń i odpowiedzi to tekst niezaufany — tylko textContent (el()).
import { el } from './ui.js?v=1ab7f940';
import { api } from './client.js?v=1ab7f940';

const STATUS = { nowe: 'Nowe', w_toku: 'W toku', zamkniete: 'Zamknięte' };
const STATUS_TIP = 'Status ustawia administrator: Nowe — jeszcze nikt się nie zajął; W toku — ktoś nad tym pracuje; Zamknięte — załatwione.';
const TYPE = { blad: 'Błąd', pomysl: 'Pomysł', pytanie: 'Pytanie' };
const when = ms => new Date(Number(ms)).toISOString().slice(0, 10);

let overlay = null;
function close(back) {
  if (overlay) { overlay.remove(); overlay = null; }
  document.removeEventListener('keydown', onKey);
  if (back && back.focus) back.focus();
}
const onKey = e => { if (e.key === 'Escape') close(); };
// ekran logowania (koniec sesji bez przeładowania) zamyka okno — nie zasłania formularza (core/auth.js → „osa-auth-screen”)
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('osa-auth-screen', () => close());

export function renderMine(items) {
  if (!items.length) return el('div', { class: 'empty' }, 'Nie wysłano jeszcze żadnego zgłoszenia. Przycisk „Zgłoś” jest w górnym pasku.');
  return el('div', { id: 'mineList' }, items.map(x => el('div', { class: 'fbk-item' + (x.status === 'zamkniete' ? ' closed' : ''), 'data-id': String(x.id) },
    el('div', { class: 'fbk-head' }, el('span', { class: 'tag' }, TYPE[x.type] || x.type), el('span', { class: 'nw small muted' }, when(x.ms)),
      el('span', { class: 'tag tip', title: STATUS_TIP }, STATUS[x.status] || x.status),
      x.fresh ? el('span', { class: 'tag ok tip', title: 'Od Twojej ostatniej wizyty w tym oknie administrator zmienił status albo odpowiedział' }, 'nowa odpowiedź') : null),
    el('div', { class: 'fbk-text' }, x.text),
    x.reply ? el('div', { class: 'notice ok mine-reply' }, el('strong', null, 'Odpowiedź administratora: '), x.reply) : null)));
}

/** focusEl: element, któremu oddać fokus po zamknięciu; onSeen: wywołane po oznaczeniu jako zobaczone (zgaś plakietkę). */
export async function openMine(focusEl, onSeen) {
  if (overlay) return;
  const body = el('div', { class: 'fb-body' }, el('div', { class: 'small muted' }, 'Pobieram zgłoszenia…'));
  overlay = el('div', { class: 'fb-overlay', id: 'mineOverlay', onclick: e => { if (e.target === overlay) close(focusEl); } },
    el('div', { class: 'card fb-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Moje zgłoszenia' },
      el('h3', null, 'Moje zgłoszenia'), body,
      el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'primary', id: 'mineClose', onclick: () => close(focusEl) }, 'Zamknij'))));
  document.body.append(overlay);
  document.addEventListener('keydown', onKey);
  try {
    const r = await api('feedback:mine', {});
    body.replaceChildren(renderMine(Array.isArray(r.items) ? r.items : []));
    if (r.unread) { await api('feedback:seen', {}).catch(() => {}); if (onSeen) onSeen(); }
  } catch (e) {
    body.replaceChildren(el('div', { class: 'empty error' }, 'Nie udało się pobrać zgłoszeń' + (e && e.message ? ': ' + e.message : '') + '.'));
  }
}
