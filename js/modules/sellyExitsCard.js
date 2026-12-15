// Karta administratora „Czego wciąż szukasz w Selly”: najczęściej otwierane ekrany Selly z linków „↗” (client:exits:list, 30 dni).
import { el, loadingBox, copyToClipboard } from '../core/ui.js?v=04f4f2a3';
import { api } from '../core/client.js?v=04f4f2a3';
import { ITEMS } from '../core/nav.js?v=04f4f2a3';

/** Przyjazna nazwa ekranu Selly: pozycja menu o tej trasie, inaczej ekran nadrzędny (przed kropką) albo sama trasa. */
export function screenName(route) {
  const hit = ITEMS.find(i => i.a === route) || ITEMS.find(i => i.a === String(route).split('.')[0]);
  return hit ? hit.title : '';
}

// Rodzaj trasy bez wpisu w rejestrze (liczony w Workerze, shared/routeKind.js); etykiety i podpowiedzi po polsku.
const KIND_LABEL = { api: 'moduł API', decision: '↗ decyzja', candidate: 'kandydat' };
const KIND_TIP = {
  api: 'Trasę obsługuje już moduł API panelu OSA — ten ekran zwykle nie jest potrzebny w Selly.',
  decision: 'Świadoma decyzja: ten ekran zostaje w Selly (np. usuwanie, konfiguracja wrażliwa).',
  candidate: 'Brak wpisu w rejestrze ekranów — kandydat do wbudowania w panelu OSA.',
};

const PRIVACY ='Zliczamy tylko nazwę ekranu Selly i ekran panelu, z którego kliknięto — bez danych użytkownika, numerów rekordów i adresów.';

export function sellyExitsCard() {
  const body = el('div', { class: 'small muted' }, 'Rozwiń, żeby zobaczyć.');
  let loaded = false;
  const load = async () => {
    body.replaceChildren(loadingBox('Pobieram statystykę…'));
    try {
      const d = await api('client:exits:list', { days: 30 });
      const items = d.items || [];
      if (!items.length) { body.replaceChildren(el('div', { class: 'empty' }, 'Brak danych — statystyka zbiera się od wdrożenia tej funkcji.')); return; }
      const tips = ['Ekran Selly (nazwa z menu, gdy znana), jego trasa i rodzaj (plakietka)', 'Ile razy otwarto go z panelu OSA w ostatnich 30 dniach', 'Z jakich ekranów panelu OSA najczęściej kliknięto (ekran: liczba)'];
      const cands = items.filter(r => r.kind === 'candidate');
      const copyBtn = el('button', { type: 'button', class: 'secondary', id: 'exitsCopy', disabled: !cands.length,
        title: cands.length ? 'Kopiuje trasy kandydatów i liczby wyjść (po jednej trasie w wierszu)' : 'Brak kandydatów w tym zestawieniu — nie ma czego kopiować',
        onclick: () => copyToClipboard(cands.map(r => r.route + '\t' + r.n).join('\n'), null, 'Skopiowano listę kandydatów') }, 'Kopiuj listę kandydatów');
      body.replaceChildren(copyBtn, el('div', { class: 'table-wrap' }, el('table', { id: 'exitsTable' },
        el('thead', null, el('tr', null, ['Ekran Selly', 'Wyjść', 'Najczęściej z'].map((h, i) => el('th', { title: tips[i] }, h)))),
        el('tbody', null, items.map(r => el('tr', null,
          el('td', null, screenName(r.route) || r.route, screenName(r.route) ? el('span', { class: 'small muted' }, ' · ' + r.route) : null,
            ' ', el('span', { class: 'tag', title: KIND_TIP[r.kind] || '' }, KIND_LABEL[r.kind] || r.label || '')),
          el('td', { class: 'num' }, String(r.n)),
          el('td', { class: 'small muted' }, (r.from || []).map(f => f.panel + ' (' + f.n + ')').join(', '))))))));
    } catch (e) { body.replaceChildren(el('div', { class: 'empty error' }, 'Nie udało się pobrać statystyki: ' + (e.message || 'błąd'))); }
  };
  return el('details', { class: 'card', id: 'exitsCard', ontoggle: ev => { if (ev.target.open && !loaded) { loaded = true; load(); } } },
    el('summary', { title: PRIVACY }, el('h2', { class: 'tip', style: 'display:inline', title: PRIVACY }, 'Czego wciąż szukasz w Selly'),
      el('span', { class: 'small muted' }, ' — najczęściej otwierane ekrany Selly (30 dni)')),
    body);
}
