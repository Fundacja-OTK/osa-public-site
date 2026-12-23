// Moduł „Pomoc” (#/pomoc, #/pomoc/<strona>): krótkie instrukcje dla osób nietechnicznych z polem szukania. Treść: pomocTresci.js (statyczne dane).
// Skróty klawiszowe są generowane z rejestru (core/shortcuts.js), nie przepisane. Cała treść przez el() (textContent), linki tylko #/….
import { el, norm } from '../core/ui.js?v=4924194c';
import { shortcuts, GOTO } from '../core/shortcuts.js?v=4924194c';
import { itemById } from '../core/nav.js?v=4924194c';
import { PAGES } from './pomocTresci.js?v=4924194c';

const S = { root: null, q: '' };
const safeHref = h => (typeof h === 'string' && /^#\/[\w/-]*$/.test(h) ? h : '#/pomoc');
const hay = p => norm([p.title, p.lead, p.words, p.steps.join(' ')].join(' '));
const matches = (p, q) => norm(q).split(/\s+/).filter(Boolean).every(w => hay(p).includes(w));

/** Skróty z rejestru: globalne + skróty ekranów już otwartych w tej sesji (reszta pojawia się po wejściu na ekran lub w oknie „?”). */
function shortcutBlock() {
  const rows = (title, list) => (list.length ? el('div', { class: 'hlp-sec' }, el('h4', null, title),
    el('dl', null, list.map(e => [el('dt', null, el('kbd', null, String(e.label))), el('dd', null, e.desc)]))) : null);
  const goto = Object.entries(GOTO).map(([k, id]) => ({ label: 'G, potem ' + k.toUpperCase(), desc: 'Przejdź: ' + ((itemById(id) || {}).title || id) }));
  const screens = [...new Set(Object.values(GOTO))].map(id => rows('Na ekranie: ' + ((itemById(id) || {}).title || id), shortcuts.list(id))).filter(Boolean);
  return el('div', { id: 'helpShortcuts' }, rows('Wszędzie', shortcuts.list('global')), rows('Przejścia (G, potem litera)', goto), screens,
    el('p', { class: 'muted small' }, 'Skróty ekranu uzupełniają się po wejściu na dany ekran. Nie działają podczas pisania w polach.'));
}

function page(p) {
  return el('article', { class: 'card help-page', id: 'help-' + p.id },
    el('h2', null, p.title), el('p', null, p.lead),
    el('ol', null, p.steps.map(s => el('li', null, s))),
    p.note ? el('p', { class: 'notice' }, p.note) : null,
    p.shortcuts ? shortcutBlock() : null,
    el('p', { class: 'help-links' }, el('strong', null, 'Przejdź do: '),
      p.links.map((l, i) => [i ? ' ' : '', el('a', { href: safeHref(l[1]), class: 'btn-secondary', title: 'Otwiera ekran: ' + l[0] }, l[0])])),
    el('p', { class: 'small' }, el('a', { href: '#/pomoc', class: 'btn-quiet' }, '← Wszystkie strony pomocy')));
}

function index(q) {
  const list = q ? PAGES.filter(p => matches(p, q)) : PAGES;
  return list.length
    ? el('div', { class: 'help-list', id: 'helpList' }, list.map(p => el('a', { class: 'card help-item', href: '#/pomoc/' + p.id, title: 'Otwórz: ' + p.title },
      el('strong', null, p.title), el('span', { class: 'muted small' }, ' ' + p.lead.split('. ')[0] + '.'))))
    : el('p', { class: 'empty', id: 'helpEmpty' }, 'Nic nie znaleziono dla „' + q + '”. Spróbuj prostszego słowa (np. „faktura”, „cena”, „alarm”).');
}

function render(part) {
  const p = PAGES.find(x => x.id === part);
  if (p) { S.root.replaceChildren(page(p)); return; }
  const body = el('div', { id: 'helpBody' });
  const input = el('input', { type: 'search', id: 'helpSearch', placeholder: 'Szukaj w pomocy, np. faktura, cena, alarm', 'aria-label': 'Szukaj w pomocy', value: S.q, autocomplete: 'off' });
  input.addEventListener('input', () => { S.q = input.value; body.replaceChildren(index(S.q)); });
  body.append(index(S.q));
  S.root.replaceChildren(el('h2', null, 'Pomoc'), el('p', { class: 'muted' }, 'Krótkie instrukcje do najczęstszych zadań. Wybierz temat albo wpisz, czego szukasz.'), input, body);
}

export default {
  id: 'pomoc', title: 'Pomoc', routes: ['', ...PAGES.map(p => p.id)],
  mount(host, params) { S.root = host; render((params && params.parts && params.parts[0]) || ''); },
  unmount() { S.root = null; },
};
