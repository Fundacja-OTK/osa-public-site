


import { el } from '../core/ui.js?v=hcbe944f0c1e4';

export const SELLY_ADMIN = 'https://takimarket.pl/adm/';

export function sellyUrl(base, query) {
  const b = base || SELLY_ADMIN;
  return query ? b + query : b;
}

 
export function createPlaceholder(def) {
  let box = null;
  return {
    id: def.id,
    title: def.title,
    placeholder: true,
    routes: [],
    mount(root) {
      const base = def.adminUrl ? def.adminUrl() : SELLY_ADMIN;
      const url = sellyUrl(base, def.sellyQuery);
      const selly = def.kind === 'selly';
      box = el('div', { class: 'card placeholder' }, el('div', { class: 'empty' },
        el('div', { class: 'ph-tag ' + (selly ? 'ph-selly' : 'ph-soon') }, selly ? 'Tylko w panelu Selly' : 'W planie'),
        el('p', null, el('strong', null, def.title)),
        el('p', { class: 'muted' }, selly
          ? 'Selly nie udostępnia tej części przez API, więc zostaje w panelu Selly.'
          : (def.tip ? def.tip + '. ' : '') + 'Ten ekran panelu OSA jeszcze nie powstał — na razie użyj panelu Selly.'),
        el('a', { href: url, target: '_blank', rel: 'noopener', class: 'btn-secondary', title: 'Otwiera odpowiednią stronę panelu administracyjnego Selly w nowej karcie (zaloguj się tam, jeśli Selly o to poprosi)' }, 'Otwórz w panelu Selly ↗')));
      root.replaceChildren(box);
    },
    unmount() { box = null; },
  };
}



const BOTH = new Set(['produkty.produktOpcje', 'produkty.produktWymiary', 'produkty.produktZdarzenia', 'produkty.produktTagi', 'produkty.produktWarianty', 'menadzer.produktPliki']);

 
export function sellyIdQuery(route, id) {
  const v = encodeURIComponent(id);
  return route === 'produkty.zmienProdukt' ? '&produkt=' + v : '&id=' + v + (BOTH.has(route) ? '&produkt=' + v : '');
}
//osa:h29166fd5948e
