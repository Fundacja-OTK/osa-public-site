// Widok „Ceneo”: produkty widoczne w sklepie — które trafiają do plików dla porównywarek cen (pole „Eksportuj do porównywarek cen”)
// i którym brakuje danych potrzebnych Ceneo. Dane z kopii w D1 (ceneo:overview, bez zapytań do Selly).
// Zmiana flagi dla zaznaczonych produktów: ta sama masowa zmiana danych co w „Masowa zmiana danych” (bulk:* — podgląd, potwierdzenie, audyt, cofanie).
import { el, money, plural, isUnavailable, flash, progressToast } from '../core/ui.js?v=9e08d673';
import { listView } from '../core/listView.js?v=9e08d673';
import { confirmDialog } from '../core/confirm.js?v=9e08d673';
import { api, ctx } from '../core/client.js?v=9e08d673';
import { denyReason } from '../lib/panelAuth.js?v=9e08d673';
import { batchLabel, runBatch, activeBatch, isActive } from './masowePartia.js?v=9e08d673';

const CAP = 200;   // produktów na jedno wywołanie z tego widoku (większe zmiany: Masowa zmiana danych)
const VIEWS = [['feed', 'w feedzie Ceneo'], ['notfeed', 'poza feedem'], ['missing', 'w feedzie, z brakami danych']];
const noun = n => plural(n, 'produkt', 'produkty', 'produktów');

// ─── Partia zapisu: stan prawdziwy także po przerwaniu ───
// Wstrzymana albo zerwana partia blokuje wszystkie inne masowe zmiany, więc zostaje na ekranie z „Wznów / Zatrzymaj” (także po ponownym otwarciu widoku).
const B = { batch: null, running: false, err: '' };
const box = el('div', { id: 'cnBatch' });
const left = b => (b.pending != null ? b.pending : Math.max(0, (b.total || 0) - (b.ok || 0) - (b.errors || 0)));
function paintBatch() {
  const b = B.batch;
  if (!b || B.running || !(isActive(b) || B.err)) { box.replaceChildren(); return; }
  const undo = b.mode === 'undo';
  box.replaceChildren(el('div', { class: 'notice warn', role: 'alert' },
    el('p', { id: 'cnBatchText' }, el('strong', null, batchLabel(b, false) + ': '), undo ? 'cofnięto ' + (b.undone || 0) + ', zostało ' + left(b) + '.' : 'zapisano ' + b.ok + ' z ' + b.total + (b.errors ? ', błędy: ' + b.errors : '') + ', zostało ' + left(b) + '.',
      b.label ? el('span', { class: 'muted' }, ' (' + b.label + ')') : null),
    b.note ? el('p', { id: 'cnBatchNote' }, b.note) : null, B.err ? el('p', { id: 'cnBatchErr' }, B.err) : null,
    isActive(b) ? el('p', { class: 'muted small' }, 'Dopóki ta partia czeka, nie można zacząć innej masowej zmiany.') : null,
    el('div', { class: 'bm-row' },
      isActive(b) ? el('button', { type: 'button', class: 'secondary', write: 'zmiana-danych', id: 'cnResume', title: 'Zapisuj dalej od miejsca, w którym przerwano', onclick: resume }, 'Wznów') : null,
      isActive(b) ? el('button', { type: 'button', class: 'secondary', write: 'zmiana-danych', id: 'cnStop', title: 'Zakończ partię: niezapisane produkty zostają bez zmian, zapisane możesz cofnąć w „Masowa zmiana danych”', onclick: stop }, 'Zatrzymaj') : null,
      el('a', { class: 'btn-secondary', href: '#/zmiana-danych', title: 'Szczegóły partii, błędy i cofanie' }, 'Szczegóły i cofanie'))));
}
async function runToEnd(id, perMin) {
  if (B.running) return;
  B.running = true; B.err = ''; paintBatch();
  const pt = progressToast('Zapisuję…');
  const r = await runBatch(id, { n: 4, perMin, alive: () => true, onBatch: (b, res) => { B.batch = b; pt.set(res.busy ? 'Czekam — ta partia zapisuje się w innej karcie…' : b.mode === 'undo' ? 'Cofam… zostało ' + left(b) : 'Zapisuję… ' + (b.ok + b.errors) + ' z ' + b.total); } });
  B.running = false;
  if (r.batch) B.batch = r.batch;
  const b = B.batch;
  if (r.error && (!b || isActive(b))) B.err = 'Połączenie przerwane: ' + r.error;
  if (!b || isActive(b)) pt.done('Nie dokończono — ' + (b ? 'zapisano ' + b.ok + ' z ' + b.total : 'nie znamy wyniku') + '.');
  else if (b.status === 'stopped') pt.done('Zatrzymano — zapisano ' + b.ok + ' z ' + b.total + '.');
  else if (b.mode === 'undo') pt.done('Zmiany cofnięte.');
  else pt.done(b.errors ? 'Zakończono: zapisano ' + b.ok + ' z ' + b.total + ', błędy: ' + b.errors + ' (szczegóły w „Masowa zmiana danych”).' : 'Gotowe — zmieniono ' + b.ok + ' ' + noun(b.ok) + '.');
  paintBatch();
  lv.reload();
}
async function resume() {
  const b = B.batch;
  try {
    const r = b.status === 'paused' ? await api('bulk:resume', { batchId: b.id }) : { batch: b };
    B.batch = r.batch; runToEnd(b.id);
  } catch (e) { B.err = e.message || 'Nie udało się wznowić.'; paintBatch(); }
}
async function stop() {
  try { const r = await api('bulk:stop', { batchId: B.batch.id }); B.batch = r.batch; B.err = ''; flash('', 'Zatrzymano — zapisano ' + r.batch.ok + ' z ' + r.batch.total + '.'); paintBatch(); lv.reload(); }
  catch (e) { B.err = e.message || 'Nie udało się zatrzymać.'; paintBatch(); }
}
/** Partia czekająca od wcześniej (zamknięta karta, inny ekran) — tylko gdy użytkownik ma dostęp do masowych zmian. */
async function findWaiting() {
  const b = ctx.boot;
  if (B.running || (b && denyReason({ perms: b.perms || [], write: b.write || [], admin: !!b.isAdmin }, 'bulk:list', {}))) return;
  const a = await activeBatch();
  if (B.running) return;
  if (a || !B.err) { B.batch = a; B.err = ''; }
  paintBatch();
}

async function setExport(rows, on, l) {
  const ids = rows.map(r => r.id);
  if (!ids.length) return;
  if (ids.length > CAP) { flash(null, 'Za dużo produktów naraz (maks. ' + CAP + ') — zawęź zaznaczenie albo użyj „Masowa zmiana danych”.'); return; }
  const op = { kind: 'field', field: 'ads_compare_export', value: on };
  let pv;
  try { pv = await api('bulk:preview', { ids, op }); } catch (e) { flash(null, 'Nie udało się policzyć podglądu: ' + (e.message || e)); return; }
  const n = pv.counts.changed;
  if (!n) { flash(null, 'Nic do zmiany — wszystkie zaznaczone produkty mają już to ustawienie.'); return; }
  const yes = await confirmDialog({ id: 'cnConfirm', title: (on ? 'Włączysz' : 'Wyłączysz') + ' eksport do porównywarek dla ' + n + ' ' + noun(n),
    body: el('div', null, el('p', null, 'Zmiana zostanie zapisana w Selly (' + (pv.counts.unchanged ? pv.counts.unchanged + ' z zaznaczonych ma już to ustawienie i zostanie pominięte; ' : '') + 'zapisujemy po kolei). Zmienia tylko pole produktu — plik dla Ceneo generuje Selly.'),
      el('p', { class: 'muted' }, 'Poprzednie wartości zapamiętamy — zmianę cofniesz w „Masowa zmiana danych” (historia partii).')),
    confirmLabel: (on ? 'Włącz' : 'Wyłącz') + ' dla ' + n + ' ' + noun(n), focus: 'cancel', write: 'zmiana-danych' });
  if (!yes) return;
  let r;
  try { r = await api('bulk:start', { ids, op, expect: n, sig: pv.sig, label: 'Ceneo: eksport do porównywarek' }); }
  catch (e) {
    // inna partia w toku (409) albo partia powstała, a odpowiedź nie dotarła — pokaż ją, zamiast samego „nie zapisano”
    flash(null, 'Nie rozpoczęto zapisu: ' + (e.message || e), 'error');
    await findWaiting();
    return;
  }
  B.batch = r.batch;
  l.clearSelection();
  await runToEnd(r.batch.id, r.perMin);
}

const lv = listView({
  id: 'cn', route: '/ceneo', title: 'Ceneo — produkty w feedzie', noun: ['produkt', 'produkty', 'produktów'], loadingText: 'Wczytuję produkty…',
  columns: [
    { key: 'name', sort: true, label: 'Produkt', tip: 'Nazwa produktu (tylko produkty widoczne w sklepie)', cell: r => el('a', { href: '#/produkty/' + r.id, class: 'cell-name' }, r.name || '(bez nazwy)') },
    { key: 'code', sort: true, label: 'Kod', tip: 'Kod producenta', cell: r => r.code || '—' },
    { key: 'ean', sort: true, label: 'EAN', tip: 'Kod EAN — Ceneo łączy oferty po EAN, bez niego produkt trudniej dopasować', cell: r => r.ean || '—' },
    { key: 'price', sort: true, label: 'Cena', num: true, tip: 'Cena brutto w sklepie (zł)', cell: r => money(r.price) },
    { key: 'feed', sort: true, firstDir: 'desc', label: 'Feed Ceneo', tip: 'Czy produkt ma włączone „Eksportuj do porównywarek cen” (trafia do plików dla Ceneo i innych porównywarek)', cell: r => (r.feed ? 'tak' : 'nie') },
    { key: 'problems', sort: true, firstDir: 'desc', label: 'Braki', tip: 'Czego brakuje produktowi do dobrego wpisu w Ceneo (EAN, cena, zdjęcie, producent, kategoria). Sortowanie: wg liczby braków, produkty bez braków na końcu', cell: r => (r.problems.length ? el('span', { class: 'bm-warn' }, r.problems.join(', ')) : '—') },
  ],
  defaultSort: { key: 'name', dir: 'asc' },
  search: { placeholder: 'Szukaj: nazwa, kod lub EAN', label: 'Szukaj', tip: 'Szuka w nazwie, kodzie producenta i EAN' },
  filters: [{ key: 'view', label: 'Pokaż', tip: 'Wszystkie widoczne produkty albo wybrana grupa', options: VIEWS, all: 'wszystkie widoczne' }],
  load: async st => {
    const r = await api('ceneo:overview', { view: st.filters.view || 'all', q: st.q || '', page: st.page, sort: st.sort, dir: st.dir });
    paintTiles(r.counts);
    return { rows: r.rows, total: r.total, pageSize: r.pageSize };
  },
  select: { noun: ['produkt', 'produkty', 'produktów'], actions: (rows, l) => [
    el('button', { type: 'button', class: 'secondary', write: 'zmiana-danych', id: 'cnOn', title: 'Włącz „Eksportuj do porównywarek cen” dla zaznaczonych (do ' + CAP + ' naraz; najpierw podgląd i potwierdzenie)', onclick: () => setExport(rows, true, l) }, 'Włącz eksport do Ceneo'),
    el('button', { type: 'button', class: 'secondary', write: 'zmiana-danych', id: 'cnOff', title: 'Wyłącz eksport do porównywarek dla zaznaczonych (do ' + CAP + ' naraz; najpierw podgląd i potwierdzenie)', onclick: () => setExport(rows, false, l) }, 'Wyłącz eksport')] },
  actions: [el('a', { class: 'btn-secondary', href: '#/zmiana-danych', title: 'Masowa zmiana danych — większe zmiany, filtry i historia' }, 'Masowa zmiana danych'),
    el('a', { class: 'btn-secondary', href: '#/ceneo-opinie', title: 'Ustawienia integracji z Ceneo (ankieta po zakupie)' }, 'Ustawienia Ceneo')],
  top: [el('div', { id: 'cnTiles', class: 'bm-row' }), box],
  empty: 'Brak produktów w tej grupie.', emptyFiltered: 'Żaden produkt nie pasuje do filtra.',
  errorBox: (e, retry) => el('div', { class: 'empty error', id: 'cnError' }, isUnavailable(e) ? 'Widok Ceneo wymaga backendu Cloudflare — chwilowo niedostępny.' : 'Nie udało się wczytać: ' + (e.message || e), ' ',
    el('button', { type: 'button', class: 'secondary', onclick: retry }, 'Spróbuj ponownie')),
});

function paintTiles(c) {
  const box = document.getElementById('cnTiles');
  if (!box || !c) return;
  const t = (label, n, tip) => el('span', { class: 'chip tip', title: tip }, label + ' ', el('b', null, String(n)));
  box.replaceChildren(t('Widoczne', c.visible, 'Produkty widoczne w sklepie'), t('W feedzie', c.inFeed, 'Widoczne produkty z włączonym „Eksportuj do porównywarek cen”'),
    t('Poza feedem', c.notInFeed, 'Widoczne produkty bez eksportu do porównywarek'), t('Z brakami', c.missing, 'Produkty w feedzie, którym brakuje EAN, ceny, zdjęcia, producenta lub kategorii'),
    t('Bez EAN', c.noEan, 'Produkty w feedzie bez kodu EAN'), t('Bez zdjęcia', c.noPhoto, 'Produkty w feedzie bez zdjęcia (wg kopii zdjęć; produkty jeszcze niesprawdzone nie są liczone)'));
}

export default {
  id: 'ceneo', title: 'Ceneo',
  mount(host, params) { if (!lv.node.isConnected) host.append(lv.node); lv.mount(params && params.query); findWaiting(); },
  unmount() { lv.stop(); },
};
