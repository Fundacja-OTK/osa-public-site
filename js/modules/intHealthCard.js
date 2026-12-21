// Karta administratora „Integracje — stan”: wskaźniki skutków integracji liczone z kopii D1 (integr:health), bez zapytań do Selly.
import { el, loadingBox, dateStr } from '../core/ui.js?v=35e7cc37';
import { api } from '../core/client.js?v=35e7cc37';

const LEVEL = { ok: ['OK', 'ok', 'W porządku'], warn: ['uwaga', 'warn', 'Warto sprawdzić'], bad: ['problem', 'bad', 'Wymaga reakcji'], unknown: ['brak danych', '', 'Kopia panelu nie ma danych do oceny'] };

export function intHealthCard() {
  const body = el('div', { id: 'intHealthBody' }, loadingBox('Liczę…'));
  const load = async () => {
    body.replaceChildren(loadingBox('Liczę…'));
    try {
      const d = await api('integr:health', {});
      const rows = d.rows || [];
      const groups = [...new Set(rows.map(r => r.group))];
      body.replaceChildren(el('div', { class: 'table-wrap' }, el('table', { id: 'intHealthTable' },
        el('thead', null, el('tr', null, [['Integracja', 'Do której integracji należy wskaźnik'], ['Wskaźnik', 'Co dokładnie liczymy (najedź na nazwę, by zobaczyć opis)'], ['Stan', 'OK, uwaga albo problem'], ['Liczba', 'Ile zamówień / paczek / błędów, a dla banku — dni od importu'], ['Lista', 'Przejście do przefiltrowanej listy']].map(([h, t]) => el('th', { title: t }, h)))),
        el('tbody', null, groups.flatMap(g => rows.filter(r => r.group === g).map(r => {
          const [txt, cls, tip] = LEVEL[r.level] || LEVEL.unknown;
          return el('tr', { 'data-key': r.key, 'data-level': r.level },
            el('td', null, r.group),
            el('td', null, el('span', { class: r.hint ? 'tip' : '', title: r.hint || '' }, r.label)),
            el('td', null, el('span', { class: 'tag tip ' + cls, title: tip }, txt)),
            el('td', { class: 'num' }, r.level === 'unknown' ? '–' : String(r.count)),
            el('td', null, r.href ? el('a', { class: 'btn-quiet', href: r.href, title: 'Otwórz listę dotyczącą tego wskaźnika' }, 'Pokaż →') : null));
        }))))), el('div', { class: 'small muted' }, 'Liczone z kopii panelu (bez zapytań do Selly); sprawdzono ' + dateStr(new Date(d.checkedMs).toISOString()) + '.'));
    } catch (e) { body.replaceChildren(el('div', { class: 'empty error' }, 'Nie udało się policzyć: ' + (e.message || 'błąd'), ' ', el('button', { type: 'button', class: 'ghost', onclick: load }, 'Spróbuj ponownie'))); }
  };
  load();
  return el('div', { class: 'card', id: 'intHealthCard' }, el('div', { class: 'card-head' }, el('h2', null, 'Integracje — stan'),
    el('div', { class: 'sub' }, 'Czy integracje naprawdę działają — po skutkach: przesyłki, faktury, SpeedMail, bank. Bez zapytań do Selly.')), body);
}
