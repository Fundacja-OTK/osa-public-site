
import { el, money, debounce } from '../core/ui.js?v=hcbe944f0c1e4';
import { api } from '../core/client.js?v=h05b4f10cf3f5';

 
export function productPicker({ id, onPick, placeholder, tip, exclude }) {
  let seq = 0;
  const list = el('div', { class: 'ord-pick-list', hidden: true, role: 'listbox', 'aria-label': 'Wyniki wyszukiwania produktów' });
  const input = el('input', { type: 'search', id, placeholder: placeholder || 'Szukaj produktu: nazwa, kod, EAN…', 'aria-label': 'Szukaj produktu', autocomplete: 'off',
    title: tip || 'Wpisz co najmniej 2 znaki: nazwę, kod lub EAN produktu', oninput: debounce(() => search(), 250) });
  async function search() {
    const q = input.value.trim(), my = ++seq;
    if (q.length < 2) { list.hidden = true; list.replaceChildren(); return; }
    list.hidden = false; list.replaceChildren(el('div', { class: 'muted small ord-pick-msg' }, 'Szukam…'));
    try {
      const skip = exclude ? exclude() : null;
      const r = await api('products:list', { q, pageSize: skip && skip.size ? 10 + Math.min(skip.size, 20) : 10 });
      if (my !== seq) return;
      const rows = (r.rows || []).filter(p => !(skip && skip.has(String(p.id)))).slice(0, 10);
      list.replaceChildren(...(rows.length ? rows.map(p => el('button', { type: 'button', role: 'option', class: 'ord-pick-item', 'data-pid': p.id,
        title: 'Wybierz: ' + p.name + (p.code ? ' (' + p.code + ')' : ''), onclick: () => { list.hidden = true; input.value = ''; onPick(p); } },
      el('strong', null, p.name || ('Produkt ' + p.id)), el('span', { class: 'muted small' }, [p.code, p.price != null && p.price !== '' ? money(p.price) + ' zł' : '', p.qty != null ? 'stan: ' + p.qty : ''].filter(Boolean).join(' · ')))) :
        [el('div', { class: 'muted small ord-pick-msg' }, 'Brak produktów pasujących do „' + q + '”.')]));
    } catch (e) { if (my === seq) list.replaceChildren(el('div', { class: 'notice error ord-pick-msg' }, 'Nie udało się wyszukać produktów: ' + (e.message || 'błąd'))); }
  }
  return { node: el('div', { class: 'ord-pick' }, input, list), input, clear: () => { input.value = ''; list.hidden = true; list.replaceChildren(); } };
}
//osa:had538efa7e24
