// „Ustalanie cen” (Asortyment → Sprzedaż hurtowa / produkty): lista produktów z obecną ceną i statusem kalkulacji
// (brak kalkulacji / zgodne / rozjazd Selly vs kalkulacja / poniżej progu / do przeliczenia) oraz wejście do widoku „Ceny” produktu.
// Lista: core/listView.js (dane z kopii panelu — price:list, bez zapytań do Selly). #/ustalanie-cen/<id> = ten sam komponent co zakładka „Ceny”
// karty produktu (modules/cenyWidok.js), ładowany dopiero po wejściu w produkt.
import { el, statusPill, syncedLabel } from '../core/ui.js?v=742c154';
import { listView } from '../core/listView.js?v=742c154';
import { api } from '../core/client.js?v=742c154';
import { go } from '../core/router.js?v=742c154';
import { PRICE as P, PRICE_SELLY as PS } from '../lib/priceCore.js?v=742c154';

const zl = gr => (gr == null ? '—' : P.formatMoney(BigInt(gr), 'pl'));
const TONE = { none: 'neutral', stale: 'warn', below: 'bad', match: 'ok', diff: 'warn' };
const S = { root: null, listBox: null, detailBox: null, lv: null, view: null, listHash: '#/ustalanie-cen', month: '' };
const href = id => '#/ustalanie-cen/' + encodeURIComponent(id);

function buildList() {
  const monthNote = el('span', { id: 'ucMonth' });
  S.lv = listView({
    id: 'uc', route: '/ustalanie-cen', title: 'Ustalanie cen', noun: ['produkt', 'produkty', 'produktów'],
    intro: [el('p', { class: 'intro' }, 'Produkty z ceną, którą mają teraz w Selly, i statusem kalkulacji. Otwórz produkt, żeby w kalkulatorze cen policzyć ceny dla rodzajów klientów i zapisać je w Selly. ', monthNote)],
    columns: [
      { key: 'name', label: 'Produkt', sort: true, tip: 'Nazwa produktu — otwiera kalkulację cen', locked: true,
        cell: r => el('td', null, el('a', { href: href(r.id), class: 'cell-name', title: 'Otwórz ceny produktu' }, r.name || 'Produkt ' + r.id), Number(r.visible) ? null : el('span', { class: 'muted small', title: 'Produkt ukryty w sklepie' }, ' · ukryty'),
          Number(r.hasVariants) ? el('span', { class: 'muted small tip', title: 'Produkt ma warianty z własnymi cenami — kalkulator zmienia tylko ceny produktu' }, ' · warianty') : null) },
      { key: 'code', label: 'Kod', sort: true, tip: 'Kod producenta' },
      { key: 'price', label: 'Cena w Selly', sort: true, num: true, tip: 'Cena sklepowa brutto, którą produkt ma teraz w Selly (z kopii panelu)', cell: r => zl(r.priceGr) },
      { key: 'target', label: 'Cena z kalkulacji', num: true, tip: 'Cena sklepowa brutto z zapisanej kalkulacji dla bieżącego typu miesiąca (puste = brak kalkulacji albo cena sklepowa nie jest mapowana)', cell: r => zl(r.targetGr) },
      { key: 'levels', label: 'Poziomy 1 / 2 / 3', tip: 'Ceny poziomów cenowych 1–3 (klienci hurtowi), które produkt ma teraz w Selly', def: true, cell: r => [r.l1Gr, r.l2Gr, r.l3Gr].map(g => (g ? zl(g) : '—')).join(' / ') },
      { key: 'status', label: 'Status', tip: 'Porównanie cen w Selly z zapisaną kalkulacją dla bieżącego typu miesiąca: brak kalkulacji / zgodne / rozjazd / poniżej progu / do przeliczenia',
        cell: r => { const s = PS.STATUS[r.status] || PS.STATUS.none; return el('td', null, statusPill(s[0], TONE[r.status] || 'neutral', s[1])); } },
      { key: 'profile', label: 'Konfiguracja', def: false, tip: 'Z której konfiguracji ustawień kalkulatora policzono kalkulację produktu (puste = produkt nie ma kalkulacji)',
        cell: r => (r.profileName ? String(r.profileName) : '—') },
      { key: 'calcMs', label: 'Kalkulacja z', sort: true, firstDir: 'desc', tip: 'Kiedy ostatnio zapisano kalkulację tego produktu', cell: r => (r.calcMs ? syncedLabel(r.calcMs) : '—') },
    ],
    defaultSort: { key: 'name', dir: 'asc' }, search: { placeholder: 'Szukaj: nazwa, kod, EAN, ID' },
    filters: [
      { key: 'calc', label: 'Kalkulacja', tip: 'Produkty z zapisaną kalkulacją cen albo bez niej', options: [['yes', 'jest'], ['no', 'brak']] },
      { key: 'visible', label: 'Widoczność', tip: 'Produkty widoczne albo ukryte w sklepie', options: [['1', 'widoczne'], ['0', 'ukryte']] },
      { key: 'profile', label: 'Konfiguracja', section: 'Zaawansowane', fold: true, tip: 'Produkty z kalkulacją policzoną wg wybranej konfiguracji ustawień kalkulatora', options: [] },
    ],
    columnsStore: 'osa.uc.cols',
    load: async st => {
      const d = await api('price:list', { q: st.q, page: st.page, pageSize: st.size, sort: st.sort, dir: st.dir, ...st.filters });
      S.month = d.monthLabel || '';
      const profs = Array.isArray(d.profiles) ? d.profiles : [];   // stary backend: brak pola → filtr zostaje pusty
      if (S.lv && profs.length > 1) S.lv.setOptions('profile', profs.map(p => [String(p.id), String(p.name) + (p.isDefault ? ' (domyślna)' : '')]));
      monthNote.replaceChildren('Bieżący typ miesiąca wg kalendarza: ', el('strong', null, S.month), '.');
      return d;
    },
    open: r => go('/ustalanie-cen/' + encodeURIComponent(r.id)),
    empty: 'Brak produktów w kopii panelu.', emptyFiltered: 'Żaden produkt nie pasuje do filtrów.',
    headActions: [el('a', { href: '#/hurt', class: 'btn-secondary', title: 'Grupy rabatowe: rabaty ilościowe i rabaty poziomów hurtowych (w Selly: Asortyment → Sprzedaż hurtowa)' }, 'Grupy rabatowe'),
      el('a', { href: '#/zmiana-cen', class: 'btn-secondary', title: 'Masowa zmiana cen wielu produktów naraz (o procent / kwotę)' }, 'Masowa zmiana cen')],
  });
  S.listBox = el('div', null, S.lv.node);
  S.root.prepend(S.listBox);
}

function renderDetail(id) {
  if (!/^\d{1,12}$/.test(id)) { S.detailBox.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Niepoprawny identyfikator produktu. ', el('a', { href: S.listHash }, '← Wróć do listy')))); return; }
  const host = el('div');
  S.detailBox.replaceChildren(
    el('div', { class: 'card' }, el('div', { class: 'ord-detail-top' },
      el('a', { href: S.listHash, class: 'btn-link', id: 'ucBack', title: 'Wróć do listy z zachowanymi filtrami i stroną' }, '← Wróć do listy'), el('span', { class: 'spacer' }),
      el('a', { href: '#/produkty/' + encodeURIComponent(id) + '?tab=ceny', class: 'btn-secondary', id: 'ucCard', title: 'Pełna karta produktu, zakładka „Ceny”: te same ceny oraz pozostałe pola cen (VAT, cena poprzednia, zakupu…)' }, 'Karta produktu')),
      el('div', { class: 'card-head' }, el('h2', { id: 'ucTitle' }, 'Kalkulator cen produktu ' + id))),
    el('div', { class: 'card' }, host));
  import('./cenyWidok.js?v=742c154').then(m => {
    if (S.view) S.view.stop();
    S.view = m.mountPriceView(host, id, { standalone: true, onName: name => { const t = document.getElementById('ucTitle'); if (t && name) t.textContent = 'Kalkulator cen: ' + name; } });
  }).catch(() => host.replaceChildren(el('div', { class: 'notice error' }, 'Nie udało się wczytać widoku cen — odśwież stronę.')));
}

export default {
  id: 'ustalanie-cen',
  title: 'Ustalanie cen',
  routes: ['', '<id>'],
  mount(el0, params) {
    if (!S.root) { S.root = el0; S.detailBox = el('div'); S.detailBox.hidden = true; el0.append(S.detailBox); }
    const id = (params && params.parts && params.parts[0]) || '';
    if (!S.lv) buildList();
    S.listBox.hidden = !!id; S.detailBox.hidden = !id;
    if (id) { S.lv.stop(); renderDetail(id); return; }
    if (S.view) { S.view.stop(); S.view = null; }
    S.detailBox.replaceChildren();
    S.listHash = location.hash || '#/ustalanie-cen';
    S.lv.mount(params && params.query);
  },
  unmount() { if (S.lv) S.lv.stop(); if (S.view) { S.view.stop(); S.view = null; } },
};
