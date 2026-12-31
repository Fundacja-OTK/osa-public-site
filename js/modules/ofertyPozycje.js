// Karta oferty — „Dodaj pozycję” (Worker offers:itemAdd, modules/learnedAdds.js): produkt z wyszukiwarki panelu → podgląd (serwer szuka go wyszukiwarką karty
// oferty w Selly i znajduje przycisk dodania TEGO produktu) → potwierdzenie → zapis z opId. Funkcję „uczy” pierwszy podgląd administratora panelu; do tego czasu
// i po zmianie w Selly serwer odmawia z wyjaśnieniem (wtedy: Selly ↗). Klient nie dostaje e-maila. Treść z Selly i od użytkownika wyłącznie przez el().
import { el, flash } from '../core/ui.js?v=1a727c00';
import { confirmDialog } from '../core/confirm.js?v=1a727c00';
import { api } from '../core/client.js?v=1a727c00';
import { dryRunWithButton } from './przyciskSelly.js?v=1a727c00';
import { productPicker } from './zamowieniaKartaPozycje.js?v=1a727c00';

const str = v => (v == null ? '' : String(v));
const newOpId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

/** Blok „Dodaj pozycję” pod kartą oferty (cfg.recordExtra w sellyNative.js). */
export function offerAddBox({ id, admin, reload }) {
  let picked = null;
  const chosen = el('span', { class: 'muted', id: 'ofAddChosen' }, 'nie wybrano produktu');
  const picker = productPicker({ id: 'ofAddSearch', placeholder: 'Szukaj produktu do oferty: nazwa, kod, EAN…', onPick: p => { picked = p; chosen.textContent = str(p.name) + ' (nr ' + str(p.id) + ')'; msg.textContent = ''; } });
  const qty = el('input', { type: 'text', id: 'ofAddQty', inputmode: 'numeric', value: '1', size: 4, 'aria-label': 'Ilość sztuk', title: 'Liczba sztuk (1–99999). Gdy Selly dodaje produkt bez pola ilości, dodasz 1 szt. i zmienisz ilość w pozycjach oferty.' });
  const relearn = admin ? el('label', { class: 'nat-check', title: 'Tylko administrator: gdy Selly zmieniło przycisk dodawania, podgląd nauczy panel nowego (po sprawdzeniu, że to wciąż dodanie tego produktu do tej oferty)' },
    el('input', { type: 'checkbox', id: 'ofAddRelearn' }), ' naucz ponownie') : null;
  const msg = el('div', { class: 'muted small', role: 'status', id: 'ofAddMsg' });
  const btn = el('button', { type: 'button', class: 'secondary', id: 'ofAddBtn', title: 'Sprawdzi w Selly (wyszukiwarka karty oferty), czy da się dodać ten produkt, pokaże podgląd i po potwierdzeniu go doda. Klient nie dostaje e-maila.', onclick: go }, 'Dodaj pozycję…');
  async function go() {
    msg.textContent = '';
    const q = qty.value.trim();
    if (!picked) { msg.textContent = 'Najpierw wybierz produkt.'; picker.input.focus(); return; }
    if (!/^\d{1,5}$/.test(q) || Number(q) < 1) { msg.textContent = 'Ilość: liczba całkowita od 1.'; qty.focus(); return; }
    const params = { screen: 'oferty', id: String(id), productId: String(picked.id), qty: q };
    btn.disabled = true;
    try {
      let pre;
      try { pre = await dryRunWithButton('offers:itemAdd', { ...params, ...(relearn && relearn.querySelector('input').checked ? { relearn: true } : {}) }); }
      catch (e) { msg.textContent = ((e && e.message) || 'Odrzucone.') + ' Pozycję możesz dodać w Selly (przycisk „↗ Selly” u góry).'; return; }
      if (!pre) { msg.textContent = 'Nic nie wysłano — przycisk Selly nie został zatwierdzony.'; return; }
      if (!pre.qtyField && q !== '1') { msg.textContent = 'Selly dodaje ten produkt bez pola ilości — ustaw ilość 1, a po dodaniu zmień ją w pozycjach oferty.'; qty.focus(); return; }
      const opId = newOpId();
      let out = null;
      const ok = await confirmDialog({ id: 'ofAddConfirm', title: 'Dodać pozycję do oferty?', confirmLabel: 'Dodaj w Selly', focus: 'ok',
        body: el('div', null,
          pre.justLearned ? el('p', { class: 'notice' }, 'Panel właśnie nauczył się dodawania pozycji w Selly (podgląd administratora) — od teraz działa także dla innych.') : null,
          el('p', null, 'Selly doda do oferty nr ' + str(id) + ':'),
          el('ul', null, el('li', null, el('strong', null, str(pre.product && pre.product.name) || 'produkt nr ' + str(picked.id))), el('li', null, 'Ilość: ' + (pre.qtyField ? q : '1 (zmienisz ją w pozycjach oferty)')),
            el('li', null, 'Pozycji teraz: ' + str(pre.positions))),
          el('p', { class: 'muted small' }, 'Cenę, rabat i VAT nowej pozycji ustala Selly — sprawdź je po dodaniu. E-mail do klienta nie jest wysyłany.')),
        onConfirm: async ({ close, fail }) => {
          try { out = await api('offers:itemAdd', { ...params, opId }); close(); }
          catch (e) { fail((e && e.message) || 'Dodanie nie powiodło się.'); }
        } });
      if (ok && out) { flash('', out.verified ? 'Pozycja dodana w Selly i sprawdzona' : 'Selly przyjęło dodanie, ale nie widać jeszcze nowej pozycji — sprawdź ofertę w Selly'); picked = null; picker.clear(); reload(); }
    } finally { btn.disabled = false; }
  }
  return el('details', { class: 'card nat-opts', id: 'ofAdd' },
    el('summary', { class: 'tip', title: 'Dopisuje do oferty kolejny produkt tak, jak przycisk „Dodaj” w wyszukiwarce karty oferty w Selly' }, 'Dodaj pozycję'),
    el('div', { class: 'pk-upload' }, picker.node, chosen, qty, relearn, btn), msg);
}
