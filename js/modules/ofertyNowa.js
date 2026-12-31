// „+ Utwórz ofertę” (#/oferty): Selly zaczyna od wyboru klienta (offersAdm.add), a kolejnego kroku panel nie zna. Panel pomaga znaleźć klienta w swojej kopii
// i odsyła do Selly. Danych klienta nie dopisujemy do adresu (historia przeglądarki) — e-mail do wyszukiwarki Selly kopiuje się przyciskiem.
import { el, debounce, copyToClipboard } from '../core/ui.js?v=56c844f7';
import { api } from '../core/client.js?v=56c844f7';
import { sellyUrl } from './_placeholder.js?v=56c844f7';

export function newOffer({ back }) {
  let seq = 0;
  const list = el('div', { class: 'ord-pick-list', id: 'ofNewList', hidden: true, role: 'listbox', 'aria-label': 'Znalezieni klienci' });
  const chosen = el('div', { id: 'ofNewChosen', role: 'status' });
  const input = el('input', { type: 'search', id: 'ofNewClient', autocomplete: 'off', placeholder: 'Nazwisko, firma, e-mail albo telefon', oninput: debounce(search, 250) });
  function pick(c) {
    list.hidden = true; input.value = '';
    chosen.replaceChildren(el('p', null, 'Klient: ', el('strong', null, c.name || c.company || 'nr ' + c.id), c.email ? ' (' + c.email + ')' : ''),
      el('div', { class: 'nat-actions' }, c.email ? el('button', { type: 'button', class: 'secondary', id: 'ofNewCopy', title: 'Wklej ten adres w wyszukiwarce klienta w Selly', onclick: () => copyToClipboard(c.email, '', 'Skopiowano e-mail') }, 'Kopiuj e-mail') : null,
        el('a', { href: '#/klienci/' + encodeURIComponent(c.id), class: 'btn-secondary' }, 'Karta klienta')));
  }
  async function search() {
    const q = input.value.trim(), my = ++seq;
    if (q.length < 2) { list.hidden = true; list.replaceChildren(); return; }
    const say = (cls, t) => { list.hidden = false; list.replaceChildren(el('div', { class: cls + ' ord-pick-msg' }, t)); };
    say('muted small', 'Szukam…');
    try {
      const rows = ((await api('clients:list', { q, pageSize: 10 })) || {}).rows || [];
      if (my !== seq) return;
      if (!rows.length) { say('muted small', 'Panel nie zna takiego klienta. Możesz go poszukać w Selly.'); return; }
      list.replaceChildren(...rows.map(c => el('button', { type: 'button', role: 'option', class: 'ord-pick-item', 'data-cid': c.id, onclick: () => pick(c) },
        el('strong', null, c.name || c.email || 'Klient ' + c.id), el('span', { class: 'muted small' }, [c.email, c.company, c.city].filter(Boolean).join(' · ')))));
    } catch (e) { if (my === seq) say('notice error', 'Nie udało się wyszukać klientów: ' + ((e && e.message) || 'błąd')); }
  }
  return el('div', { class: 'card', id: 'ofNew' }, el('h3', null, 'Nowa oferta'),
    el('p', null, 'Ofertę zakłada się w Selly, zaczynając od klienta. Panel nie umie jeszcze zrobić tego za Ciebie. Gdy zapiszesz ofertę w Selly, znajdziesz ją tu na liście i dodasz do niej pozycje.'),
    el('label', { for: 'ofNewClient' }, 'Klient'), el('div', { class: 'ord-pick' }, input, list), chosen,
    el('div', { class: 'nat-actions' }, el('button', { type: 'button', class: 'secondary', id: 'ofNewBack', title: 'Wczytuje listę ofert z Selly od nowa' , onclick: back }, '← Wróć do listy'),
      el('a', { href: sellyUrl('', '?a=offersAdm.add'), target: '_blank', rel: 'noopener', class: 'btn-primary', id: 'ofNewSelly', title: 'Otwiera w Selly wybór klienta do nowej oferty, w nowej karcie' }, 'Utwórz ofertę w Selly ↗')));
}
