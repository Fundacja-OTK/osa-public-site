// Karta oferty — „Dodaj pozycję” (Worker offers:itemAdd, modules/learnedAdds.js): produkt z wyszukiwarki panelu i ilość → „Dodaj” (serwer szuka go wyszukiwarką karty
// oferty w Selly i używa przycisku dodania TEGO produktu; potem czyta kartę). Bez okna: pozycję widać na karcie, a usunąć ją można. Funkcję „uczy” pierwszy podgląd administratora panelu; do tego czasu
// i po zmianie w Selly serwer odmawia z wyjaśnieniem (wtedy: Selly ↗). Klient nie dostaje e-maila. Treść z Selly i od użytkownika wyłącznie przez el().
// Ten sam blok dla karty subskrypcji (subskrypcje.js: Worker subs:itemAdd) — parametr `kind` (KINDS).
import { el, flash } from '../core/ui.js?v=56c844f7';
import { sendDirect, unsureLine } from './przyciskSelly.js?v=56c844f7';
import { productPicker } from './zamowieniaKartaPozycje.js?v=56c844f7';

const str = v => (v == null ? '' : String(v));

const KINDS = {
  offer: { action: 'offers:itemAdd', screen: 'oferty', p: 'ofAdd', gen: 'oferty', acc: 'do oferty', where: 'w pozycjach oferty', search: 'Szukaj produktu do oferty: nazwa, kod, EAN…' },
  sub: { action: 'subs:itemAdd', screen: 'subskrypcje-pozycje', p: 'subAdd', gen: 'subskrypcji', acc: 'do subskrypcji', where: 'w pozycjach subskrypcji', search: 'Szukaj produktu do subskrypcji: nazwa, kod, EAN…' },
};

/** Blok „Dodaj pozycję” pod kartą oferty / subskrypcji (cfg.recordExtra w sellyNative.js). kind: 'offer' | 'sub'. */
export function offerAddBox({ id, admin, reload }, kind = 'offer') {
  const K = KINDS[kind] || KINDS.offer, P = K.p;
  let picked = null;
  const chosen = el('span', { class: 'muted', id: P + 'Chosen' }, 'nie wybrano produktu');
  const picker = productPicker({ id: P + 'Search', placeholder: K.search, onPick: p => { picked = p; chosen.textContent = str(p.name) + ' (nr ' + str(p.id) + ')'; msg.textContent = ''; } });
  const qty = el('input', { type: 'text', id: P + 'Qty', inputmode: 'numeric', value: '1', size: 4, 'aria-label': 'Ilość sztuk', onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); if (!btn.disabled) go(); } }, title: 'Liczba sztuk (1–99999). Gdy Selly dodaje produkt bez pola ilości, dodasz 1 szt. i zmienisz ilość ' + K.where + '.' });
  const relearn = admin ? el('label', { class: 'nat-check', title: 'Tylko administrator: gdy Selly zmieniło przycisk dodawania, podgląd nauczy panel nowego (po sprawdzeniu, że to wciąż dodanie tego produktu ' + K.acc + ')' },
    el('input', { type: 'checkbox', id: P + 'Relearn' }), ' naucz ponownie') : null;
  const msg = el('div', { class: 'muted small', role: 'status', id: P + 'Msg' });
  const btn = el('button', { type: 'button', class: 'secondary', id: P + 'Btn', title: 'Dodaje wybrany produkt ' + K.acc + ' w Selly. Cenę, rabat i VAT ustala Selly — sprawdź je po dodaniu. Klient nie dostaje e-maila.', onclick: go }, 'Dodaj pozycję');
  async function go() {
    msg.textContent = '';
    const q = qty.value.trim();
    if (!picked) { msg.textContent = 'Najpierw wybierz produkt.'; picker.input.focus(); return; }
    if (!/^\d{1,5}$/.test(q) || Number(q) < 1) { msg.textContent = 'Ilość: liczba całkowita od 1.'; qty.focus(); return; }
    const params = { screen: K.screen, id: String(id), productId: String(picked.id), qty: q };
    btn.disabled = true; msg.textContent = 'Dodaję w Selly…';
    try {
      const out = await sendDirect(K.action, params, relearn && relearn.querySelector('input').checked ? { relearn: true } : null);
      if (!out) { msg.textContent = 'Nic nie wysłano — przycisk Selly nie został zatwierdzony.'; return; }
      flash('', out.verified ? 'Dodano ' + K.acc + ': ' + str(picked.name) + ' × ' + q : 'Selly przyjęło dodanie, ale nie widać jeszcze nowej pozycji — sprawdź kartę ' + K.gen + ' w Selly');
      picked = null; picker.clear(); msg.textContent = ''; reload();
    } catch (e) { if (e && e.uncertain) msg.replaceChildren(...unsureLine(K.action, e, go)); else msg.textContent = ((e && e.message) || 'Selly nie odpowiedziało.') + (/Spróbuj ponownie/.test(String(e && e.message)) ? '' : ' Pozycję możesz dodać w Selly (przycisk „↗ Selly” u góry).'); } finally { btn.disabled = false; }
  }
  return el('details', { class: 'card nat-opts', id: P },
    el('summary', { class: 'tip', title: 'Dopisuje ' + K.acc + ' kolejny produkt tak, jak przycisk „Dodaj” w wyszukiwarce karty ' + K.gen + ' w Selly' }, 'Dodaj pozycję'),
    el('div', { class: 'pk-upload' }, picker.node, chosen, qty, relearn, btn), msg);
}
