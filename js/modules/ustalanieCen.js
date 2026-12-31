// „Ustalanie cen” (Asortyment → Sprzedaż hurtowa / produkty): lista produktów z obecną ceną i statusem kalkulacji
// (brak kalkulacji / zgodne / rozjazd Selly vs kalkulacja / poniżej progu / do przeliczenia) oraz wejście do widoku „Ceny” produktu.
// Lista: core/listView.js (dane z kopii panelu — price:list, bez zapytań do Selly). #/ustalanie-cen/<id> = ten sam komponent co zakładka „Ceny”
// karty produktu (modules/cenyWidok.js), ładowany dopiero po wejściu w produkt.
import { el, statusPill, syncedLabel } from '../core/ui.js?v=56c844f7';   // automat cen: cenyAuto.js (teksty stanów), dziennik — price:autoLog
import { listView } from '../core/listView.js?v=56c844f7';
import { api } from '../core/client.js?v=56c844f7';
import { go } from '../core/router.js?v=56c844f7';
import { PRICE as P, PRICE_SELLY as PS } from '../lib/priceCore.js?v=56c844f7';
import { autoKey, autoText, autoWhy, logReason, alertParts, plDate, bulkSwitchButton } from './cenyAuto.js?v=56c844f7';

const zl = gr => (gr == null ? '—' : P.formatMoney(BigInt(gr), 'pl'));
const TONE = { none: 'neutral', stale: 'warn', below: 'bad', match: 'ok', diff: 'warn' };
const S = { root: null, listBox: null, detailBox: null, lv: null, view: null, listHash: '#/ustalanie-cen', month: '', alertBox: null, logBox: null, logOpen: false };
const RESULT = { ok: ['zmieniono', 'ok'], manual: ['zmiana ręczna — wstrzymano', 'warn'], error: ['błąd', 'bad'], hold: ['wstrzymano', 'warn'], on: ['włączono', 'neutral'], off: ['wyłączono', 'neutral'],
  resume: ['wznowiono', 'neutral'], approve: ['zatwierdzono ceny', 'neutral'],
  // „Przełączanie cen okresów” (cena sklepowa + poziomy 1–3) przez panel na początku okresu (Worker: modules/priceHurt.js)
  'hurt-ok': ['ceny okresu ustawione', 'ok'], 'hurt-wait': ['ceny okresu: panel ponawia', 'warn'], 'hurt-error': ['ceny okresu: błąd', 'bad'], 'hurt-hold': ['ceny okresu: wstrzymano', 'warn'] };
const msText = ms => new Date(ms).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Alert nad listą: przełączanie stoi w całym sklepie (blocked) albo produkty, których automat wymaga uwagi — z przyczynami (cenyAutoTeksty.js alertParts). */
function renderAlert(d) {
  const c = (d && d.counts) || {}, n = (c.manual || 0) + (c.error || 0) + (c.hold || 0) + (c.wait || 0), rv = c.review || 0;
  const stop = d && d.blocked && n + rv + (c.on || 0) ? el('div', { class: 'notice ' + (d.blocked === 'off' || d.blocked === 'gate' ? 'warn' : 'error'), id: 'ucAutoBlocked', role: 'status' },
    el('strong', null, 'Ceny okresów nie przełączają się w żadnym produkcie. '), String(d.blockedWhy || '')) : null;
  if (!n && !rv) { S.alertBox.replaceChildren(...(stop ? [stop] : [])); return; }
  S.alertBox.replaceChildren(...(stop ? [stop] : []), el('div', { class: 'notice ' + (c.error ? 'error' : 'warn'), id: 'ucAutoAlert', role: 'status' }, el('strong', null, 'Automat cen wymaga uwagi: '), alertParts(d).join('; ') + '. ',
    el('a', { href: '#/ustalanie-cen?auto=' + (n ? 'paused' : 'review'), title: 'Pokazuje tylko te produkty' }, 'Pokaż produkty'), ' · ',
    el('button', { type: 'button', class: 'linkbtn', title: 'Rozwija dziennik automatu pod listą', onclick: () => { S.logBox.open = true; S.logBox.scrollIntoView({ block: 'nearest' }); } }, 'Dziennik')));
}
/** Dziennik automatu (zwijana sekcja pod listą): ostatnie zmiany i błędy; kwoty z D1 tylko tu. */
function renderLog(d) {
  const body = S.logBox.querySelector('.uc-log-body');
  if (!d) { body.replaceChildren(el('p', { class: 'muted' }, 'Nie udało się wczytać dziennika — spróbuj ponownie.')); return; }
  const gate = d.gate && !d.gate.levelsVerified ? el('p', { class: 'notice info cw-small' }, 'Tryb sprawdzania zapisu cen: dopóki administrator nie potwierdzi zapisu na produkcie testowym (ID ' + d.gate.testProductId + '), automat nie zmienia cen innych produktów.') : null;
  const next = el('p', { class: 'muted small' }, d.nextMs ? 'Najbliższa zaplanowana zmiana: ' + plDate(d.nextMs) + ' (po północy)' + (d.blocked ? ' — nie nastąpi, dopóki przełączanie stoi.' : '.') : 'Brak zaplanowanych zmian.',
    ' Bez uwag: ' + (d.counts.on || 0) + ', wymaga uwagi: ' + ((d.counts.manual || 0) + (d.counts.error || 0) + (d.counts.hold || 0) + (d.counts.wait || 0)) + ', wyłączonych: ' + (d.counts.off || 0) + '.');
  const fieldsTxt = r => (r.prices ? Object.entries(r.prices).map(([f, v]) => (PS.FIELD_LABEL[f] || f).replace('Cena – ', '').replace('Cena sklepowa (detaliczna)', 'sklepowa') + ' ' + zl(v[0]) + ' → ' + zl(v[1])).join('; ') : r.fields ? r.fields + ' pól' : '');
  const rows = d.rows || [];
  body.replaceChildren(gate, next, !rows.length ? el('p', { class: 'muted' }, 'Automat nie zapisał jeszcze żadnych zmian.') :
    el('div', { class: 'cw-scroll' }, el('table', { class: 'tbl', id: 'ucLogT' },
      el('thead', null, el('tr', null, [['Kiedy', 'Kiedy (czas polski)'], ['Produkt', 'Produkt — otwiera kalkulator'], ['Okres', 'Okres, którego ceny automat ustawiał'], ['Wynik', 'Co się stało'], ['Zmiany', 'Ceny przed → po (brutto)']].map(([h, t]) => el('th', { title: t }, h)))),
      el('tbody', null, rows.map(r => { const res = RESULT[r.result] || [r.result, 'neutral'], why = r.result === 'approve' ? '' : logReason(r);
        return el('tr', null, el('td', null, msText(r.ms)), el('td', null, el('a', { href: href(r.id) }, r.name || 'Produkt ' + r.id)), el('td', null, r.month || '—'),
          el('td', null, statusPill(res[0], res[1], why || res[0]), why ? el('span', { class: 'muted small' }, ' ' + why) : null),
          el('td', { class: 'small' }, fieldsTxt(r))); })))));
}
async function loadAuto() {
  let d = null;
  try { d = await api('price:autoLog', { limit: 50 }); } catch (e) { d = null; }   // stary backend / błąd — bez alertu
  renderAlert(d);
  if (S.logOpen) renderLog(d);
}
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
      { key: 'autoNext', label: 'Automat cen', sort: true, tip: 'Czy ceny w Selly zmienią się same, gdy zacznie się kolejny okres kalendarza (np. Przedszczyt → Szczyt), kiedy najbliższa zmiana, a gdy automat stoi — dlaczego. Sortowanie: najbliższy termin najpierw',
        cell: r => { const a = r.auto || { state: 'none' }, k = autoKey(a), s = autoText(a), why = autoWhy(a);
          if (k === 'none') return el('td', { class: 'muted', title: s[1] }, '—');
          const when = a.nextMs && (k === 'on' || k === 'review') ? el('div', { class: 'muted small', title: 'Najbliższa zmiana cen w Selly (po północy, czas polski)' }, plDate(a.nextMs) + (a.nextLabel || a.nextMonth ? ' → ' + (a.nextLabel || a.nextMonth) : ''))
            : a.retryMs && k !== 'blocked' ? el('div', { class: 'muted small', title: 'Kiedy panel sam spróbuje ponownie (czas polski)' }, (k === 'wait' ? 'ponowi ' : 'sam sprawdzi ') + msText(a.retryMs)) : null;
          return el('td', null, statusPill(s[0], s[2], s[1]), why ? el('div', { class: 'muted small' }, why) : null, when); } },
      { key: 'profile', label: 'Konfiguracja', def: false, tip: 'Z której konfiguracji ustawień kalkulatora policzono kalkulację produktu (puste = produkt nie ma kalkulacji)',
        cell: r => (r.profileName ? String(r.profileName) : '—') },
      { key: 'calcMs', label: 'Kalkulacja z', sort: true, firstDir: 'desc', tip: 'Kiedy ostatnio zapisano kalkulację tego produktu', cell: r => (r.calcMs ? syncedLabel(r.calcMs) : '—') },
    ],
    defaultSort: { key: 'name', dir: 'asc' }, search: { placeholder: 'Szukaj: nazwa, kod, EAN, ID' },
    filters: [
      { key: 'calc', label: 'Kalkulacja', tip: 'Produkty z zapisaną kalkulacją cen albo bez niej', options: [['yes', 'jest'], ['no', 'brak']] },
      { key: 'auto', label: 'Automat cen', tip: 'Stan automatycznej zmiany cen wg kalendarza: działa bez uwag, wymaga uwagi (zmiana ręczna w Selly, błąd, wstrzymanie, ponawianie, kolejka), do zatwierdzenia (ustawienia kalkulatora zmieniły się po zapisie cen) albo wyłączony',
        options: [['on', 'włączony, bez uwag'], ['paused', 'wymaga uwagi (wstrzymany, błąd, ponawiany)'], ['review', 'do zatwierdzenia'], ['off', 'wyłączony'], ['none', 'bez zatwierdzonych cen']] },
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
      el('a', { href: '#/zmiana-cen', class: 'btn-secondary', title: 'Masowa zmiana cen wielu produktów naraz (o procent / kwotę)' }, 'Masowa zmiana cen'),
      bulkSwitchButton({ id: 'ucHurtBulk', onDone: () => S.lv && S.lv.reload && S.lv.reload() })],   // „Przełącz zaległe ceny okresów” (price:hurtNow)
  });
  S.alertBox = el('div', { id: 'ucAutoAlertBox' });
  S.logBox = el('details', { class: 'fp-sec fold', id: 'ucAutoLog', ontoggle: ev => { S.logOpen = ev.target.open; if (S.logOpen) loadAuto(); } },
    el('summary', { title: 'Ostatnie zmiany cen, które panel wprowadził sam wg kalendarza, oraz błędy i wstrzymania' }, 'Dziennik automatu cen'),
    el('div', { class: 'uc-log-body' }, el('p', { class: 'muted' }, 'Wczytywanie…')));
  S.listBox = el('div', null, S.alertBox, S.lv.node, el('div', { class: 'card' }, S.logBox));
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
  import('./cenyWidok.js?v=56c844f7').then(m => {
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
    loadAuto();
  },
  unmount() { if (S.lv) S.lv.stop(); if (S.view) { S.view.stop(); S.view = null; } },
};
