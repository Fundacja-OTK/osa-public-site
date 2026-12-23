// „Statusy przesyłek FedEx” (#/statusy-przesylek; docs/statusy-przesylek-dodatek.md §11): numery FedEx krajowego (13 cyfr) z zamówień w kopii panelu
// albo z pliku (.xlsx / CSV / tekst — czytany w przeglądarce, nigdzie nie wysyłany poza numerami), stan zapisany w D1 (shipTrack:list).
// „Sprawdź statusy”: rozszerzenie OSA w Chrome pyta FedEx (serwery FedEx blokuje) — partie po 25, w rozszerzeniu równoległość 5 + odstęp —
// wynik idzie do Workera (shipTrack:save, ≤ 50, opId). Ponownie sprawdzane są tylko niedoręczone.
// „Dodaj do furgonetka.pl” (tylko administrator, potwierdzenie): rozszerzenie otwiera kartę „Śledzone” na pierwszym planie i dodaje numery po jednym;
// rozszerzenie najpierw pokazuje własne okno z listą numerów (fgStart) — bez zgody w nim nic nie doda; wynik (adres szczegółów) zapisuje shipTrack:fgMark.
// „Sprawdź ponownie” (tylko administrator, potwierdzenie): shipTrack:reset zeruje stan zaznaczonych (także „doręczona”), ≤ 50 naraz. Treść z FedEx / furgonetki wyłącznie przez el() / textContent.
import { el, flash, cnt, statusPill } from '../core/ui.js?v=1ab7f940';
import { listView } from '../core/listView.js?v=1ab7f940';
import { api, ctx } from '../core/client.js?v=1ab7f940';
import { confirmDialog } from '../core/confirm.js?v=1ab7f940';
import { readXlsx, isZip } from '../lib/xlsxRead.js?v=1ab7f940';
import { EXT_BATCH, SAVE_BATCH, FG_MAX, RESET_MAX, FG_URL_RE, MSG_NO_EXT, fedexPage, extractNumbers, cleanResult, batches, rowState, STATE_FILTER, needsCheck, fgName, hasTrackExt, extCall } from './statusyPrzesylekLogic.js?v=1ab7f940';

const NOUN = ['przesyłka', 'przesyłki', 'przesyłek'];
const DAYS = [[30, '30 dni'], [60, '60 dni'], [120, '120 dni'], [365, 'rok']];
const S = { days: 60, file: null, run: null, rows: [], ui: {} };
const isAdmin = () => !!(ctx.boot && ctx.boot.isAdmin);
const when = ms => (ms ? new Date(ms).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : '');
const newOpId = () => 'trk-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

// ─── Pasek: okres, plik, postęp ─────────────────────────────────────────────

function daysSelect() {
  const s = el('select', { id: 'trkDays', 'aria-label': 'Okres zamówień', title: 'Z jakiego okresu brać zamówienia z numerem FedEx (data złożenia zamówienia)' },
    DAYS.map(([v, t]) => el('option', { value: String(v) }, 'Zamówienia z ' + t)));
  s.value = String(S.days);
  s.addEventListener('change', () => { S.days = Number(s.value) || 60; lv.reload(); });
  return s;
}

function fileButton() {
  const input = el('input', { type: 'file', id: 'trkFile', accept: '.xlsx,.csv,.txt,.tsv', hidden: true });
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0];
    input.value = '';
    if (!f) return;
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      const src = isZip(buf) ? (await readXlsx(buf, { maxRows: 20000 })).rows : new TextDecoder().decode(buf);
      const { numbers, truncated } = extractNumbers(src);
      if (!numbers.length) { flash(null, 'Nie znaleziono numerów FedEx (13 cyfr) w pliku „' + f.name + '”.', 'error'); return; }
      S.file = { name: f.name.slice(0, 80), numbers, truncated };
      lv.reload();
    } catch (e) { flash(null, 'Nie udało się odczytać pliku: ' + (e && e.message ? e.message : 'nieznany błąd'), 'error'); }
  });
  return [input, el('button', { type: 'button', class: 'secondary', id: 'trkFileBtn', 'data-more': '1', onclick: () => input.click(),
    title: 'Wczytaj numery przesyłek z pliku od firmy nadającej (.xlsx, CSV albo tekst): panel bierze z niego tylko 13-cyfrowe numery FedEx i pokazuje ich statusy. Plik nie jest nigdzie wysyłany.' }, 'Wczytaj z pliku…')];
}

function topNode() {
  S.ui.top = el('div', { id: 'trkTop' });
  renderTop();
  return S.ui.top;
}
function renderTop() {
  const t = S.ui.top;
  if (!t) return;
  const parts = [];
  if (!hasTrackExt()) parts.push(el('div', { class: 'notice warn', id: 'trkNoExt' }, MSG_NO_EXT));
  if (S.file) parts.push(el('div', { class: 'notice info', id: 'trkFileNote' }, 'Numery z pliku „' + S.file.name + '”: ' + cnt(S.file.numbers.length, 'numer', 'numery', 'numerów') +
    (S.file.truncated ? ' (tylko pierwsze — limit pliku)' : '') + '. ', el('button', { type: 'button', class: 'link', id: 'trkFileClear', onclick: () => { S.file = null; lv.reload(); } }, 'Wróć do numerów z zamówień')));
  if (S.run) parts.push(el('div', { class: 'notice', id: 'trkProgress', role: 'status' }, S.run.text, ' ',
    S.run.active ? el('button', { type: 'button', class: 'secondary small', id: 'trkStop', onclick: () => { S.run.stop = true; S.run.text = 'Zatrzymuję po bieżącej partii…'; renderTop(); } }, 'Zatrzymaj') : null));
  t.replaceChildren(...parts);
}

// ─── Sprawdzanie statusów (rozszerzenie → Worker) ───────────────────────────

async function check(rows) {
  if (S.run && S.run.active) return;
  if (!hasTrackExt()) { flash(null, MSG_NO_EXT, 'error'); return; }
  const todo = rows.filter(needsCheck).map(r => r.n);
  if (!todo.length) { flash(null, 'Nie ma niedoręczonych przesyłek do sprawdzenia.'); return; }
  const run = S.run = { active: true, stop: false, done: 0, delivered: 0, failed: 0, text: '' };
  const say = () => { run.text = 'Sprawdzono ' + run.done + ' z ' + todo.length + (run.delivered ? ' · doręczone: ' + run.delivered : '') + (run.failed ? ' · bez odpowiedzi: ' + run.failed : '') + '…'; renderTop(); };
  say();
  let err = '';
  for (const part of batches(todo, EXT_BATCH)) {
    if (run.stop) break;
    const res = await extCall({ op: 'fedex', numbers: part }, 180000);
    if (!res.ok) { err = res.error || 'Rozszerzenie nie odpowiada'; break; }
    const results = (res.data && Array.isArray(res.data.results)) ? res.data.results : [];
    const items = results.map(cleanResult).filter(Boolean);
    run.failed += part.length - items.length;
    for (const chunk of batches(items, SAVE_BATCH)) {
      try { await api('shipTrack:save', { opId: newOpId(), items: chunk }); }
      catch (e) { err = 'Nie zapisano wyników: ' + e.message; break; }
      const by = new Map(chunk.map(x => [x.n, x]));
      for (const r of S.rows) { const x = by.get(r.n); if (x) Object.assign(r, x, { checked: true, checkedMs: Date.now(), checks: (r.checks || 0) + 1 }); }
    }
    run.done += part.length; run.delivered += items.filter(x => x.delivered).length;
    if (err) break;
    if (res.data && res.data.blocked) { err = 'FedEx odrzucił zapytania (zbyt wiele naraz albo blokada) — przerwano. Spróbuj ponownie później.'; break; }
    say(); lv.render();
  }
  run.active = false;
  run.text = (err ? err + ' ' : run.stop ? 'Zatrzymano. ' : 'Gotowe. ') + 'Sprawdzono ' + run.done + ' z ' + todo.length + ', doręczone: ' + run.delivered + (run.failed ? ', bez odpowiedzi FedEx: ' + run.failed + ' (zostaną sprawdzone następnym razem)' : '') + '.';
  renderTop(); lv.render();
  if (err) flash(null, err, 'error');
}

// ─── furgonetka.pl (administrator, jawne potwierdzenie, karta na pierwszym planie) ───

async function addToFurgo(rows) {
  if (!isAdmin()) return;
  if (!hasTrackExt()) { flash(null, MSG_NO_EXT, 'error'); return; }
  const list = rows.filter(r => !r.fgUrl).slice(0, FG_MAX);
  if (!list.length) { flash(null, 'Zaznaczone przesyłki są już dodane do furgonetka.pl.'); return; }
  const ok = await confirmDialog({
    id: 'trkFgConfirm', title: 'Dodać ' + cnt(list.length, 'przesyłkę', 'przesyłki', 'przesyłek') + ' do śledzenia w furgonetka.pl?', confirmLabel: 'Dodaj do furgonetka.pl', write: true,
    body: 'Rozszerzenie OSA otworzy kartę furgonetka.pl (Moje konto → Śledzone) na pierwszym planie i doda numery po kolei jako FedEx. ' +
      'Najpierw rozszerzenie pokaże własne okno z listą numerów — kliknij w nim „Zezwól”. ' +
      'Musisz być zalogowany w furgonetka.pl. Nie przełączaj kart, dopóki dodawanie trwa — furgonetka zapisuje formularz tylko w aktywnej karcie.' +
      (rows.filter(r => !r.fgUrl).length > FG_MAX ? '\n\nJednorazowo najwyżej ' + FG_MAX + ' — resztę dodasz kolejnym razem.' : ''),
    items: list.slice(0, 8).map(r => r.n + ' — ' + fgName(r)).concat(list.length > 8 ? ['… i ' + (list.length - 8) + ' więcej'] : []),
  });
  if (!ok) return;
  const run = S.run = { active: true, stop: false, text: 'Potwierdź dodanie w oknie rozszerzenia OSA…' };
  renderTop();
  const grant = await extCall({ op: 'fgStart', numbers: list.map(r => r.n) }, 150000);
  if (!grant.ok) {
    run.active = false; run.text = grant.error || 'Rozszerzenie nie odpowiada'; renderTop();
    flash(null, run.text, 'error');
    return;
  }
  let added = 0, failed = 0, err = '';
  for (const [i, r] of list.entries()) {
    if (run.stop) break;
    run.text = 'Dodaję do furgonetka.pl: ' + (i + 1) + ' z ' + list.length + ' — nie przełączaj kart…'; renderTop();
    const res = await extCall({ op: 'fgAdd', n: r.n, name: fgName(r) }, 90000);
    if (!res.ok) { err = res.error || 'Rozszerzenie nie odpowiada'; break; }
    const d = res.data || {};
    if (!d.added) { failed++; continue; }
    const url = FG_URL_RE.test(String(d.url || '')) ? d.url : '';
    try { await api('shipTrack:fgMark', { opId: newOpId(), n: r.n, url, state: d.state === 'exists' ? 'exists' : 'added' }); r.fgUrl = url || r.fgUrl || 'https://furgonetka.pl/konto/sledzone'; r.fgMs = Date.now(); added++; }
    catch (e) { err = 'Dodano w furgonetce, ale nie zapisano w panelu: ' + e.message; break; }
  }
  await extCall({ op: 'fgBack' }, 10000);
  run.active = false;
  run.text = (err ? err + ' ' : '') + 'Furgonetka.pl: dodano / już było ' + added + (failed ? ', nie udało się ' + failed + ' (szczegóły w karcie furgonetki)' : '') + '.';
  renderTop(); lv.render();
  if (err) flash(null, err, 'error');
}

// ─── Ponowne sprawdzenie (administrator): zerowanie stanu, także „doręczona” ───

async function resetRows(rows) {
  if (!isAdmin() || (S.run && S.run.active)) return;
  const list = rows.filter(r => r.checked).slice(0, RESET_MAX);
  if (!list.length) { flash(null, 'Zaznaczone przesyłki nie były jeszcze sprawdzane — nie ma czego zerować.'); return; }
  const ok = await confirmDialog({
    id: 'trkResetConfirm', title: 'Wyzerować stan ' + cnt(list.length, 'przesyłki', 'przesyłek', 'przesyłek') + '?', confirmLabel: 'Wyzeruj stan', write: true,
    body: 'Panel zapomni zapisany status FedEx (także „doręczona”) — przy następnym „Sprawdź statusy” numery zostaną pobrane od nowa. ' +
      'Przydatne, gdy przesyłkę błędnie uznano za doręczoną. Link do furgonetka.pl zostaje.' +
      (rows.filter(r => r.checked).length > RESET_MAX ? '\n\nJednorazowo najwyżej ' + RESET_MAX + '.' : ''),
    items: list.slice(0, 8).map(r => r.n + ' — ' + (r.status || rowState(r).label)).concat(list.length > 8 ? ['… i ' + (list.length - 8) + ' więcej'] : []),
  });
  if (!ok) return;
  try {
    const d = await api('shipTrack:reset', { opId: newOpId(), numbers: list.map(r => r.n) });
    flash(null, 'Wyzerowano stan: ' + cnt(d.reset || 0, 'przesyłka', 'przesyłki', 'przesyłek') + '. Kliknij „Sprawdź statusy”, żeby pobrać je od nowa.');
  } catch (e) { flash(null, 'Nie wyzerowano: ' + e.message, 'error'); }
  lv.reload();
}

// ─── Lista ──────────────────────────────────────────────────────────────────

const lv = listView({
  id: 'trk', route: '/statusy-przesylek', title: 'Statusy przesyłek FedEx', noun: NOUN,
  intro: ['Numery FedEx krajowego (13 cyfr) z zamówień albo z pliku. Statusy sprawdza rozszerzenie OSA w Twojej przeglądarce — doręczonych nie sprawdzamy ponownie.'],
  search: { placeholder: 'Szukaj numeru przesyłki lub zamówienia…', label: 'Szukaj', tip: 'Szuka w numerze przesyłki, numerze zamówienia i statusie' },
  columns: [
    { key: 'order', label: 'Zamówienie', sort: true, tip: 'Zamówienie z kopii panelu, przy którym jest ten numer przesyłki', value: r => r.orderNumber || '',
      cell: r => (r.orderId ? el('a', { href: '#/zamowienia/' + encodeURIComponent(r.orderId), class: 'cell-name' }, r.orderNumber || r.orderId)
        : el('span', { class: 'muted', title: 'Numer spoza zamówień w kopii panelu (np. z pliku)' }, '—')) },
    { key: 'date', label: 'Data zamówienia', sort: true, cls: 'nw', tip: 'Dzień złożenia zamówienia', value: r => r.date || '' },
    { key: 'n', label: 'Numer przesyłki', sort: true, cls: 'nw', tip: 'Numer FedEx krajowego — link otwiera stronę śledzenia FedEx w nowej karcie', value: r => r.n,
      cell: r => el('a', { href: fedexPage(r.n), target: '_blank', rel: 'noopener noreferrer', title: 'Śledzenie w FedEx (nowa karta)' }, r.n) },
    { key: 'status', label: 'Status', sort: true, tip: 'Status z FedEx przy ostatnim sprawdzeniu', value: r => rowState(r).label,
      cell: r => { const s = rowState(r); return statusPill(s.label, s.tone, s.tip); } },
    { key: 'event', label: 'Ostatnie zdarzenie', sort: true, tip: 'Najnowsze zdarzenie FedEx (opis i czas)', value: r => r.eventMs || 0,
      cell: r => (r.event ? [r.event, el('div', { class: 'muted small' }, when(r.eventMs))] : '') },
    { key: 'checked', label: 'Sprawdzono', sort: true, num: true, cls: 'nw', tip: 'Kiedy ostatnio pobrano status (i ile razy)', value: r => r.checkedMs || 0,
      cell: r => (r.checkedMs ? el('span', { title: 'Sprawdzeń: ' + (r.checks || 0) }, when(r.checkedMs)) : '') },
    { key: 'fg', label: 'Furgonetka', sort: true, tip: 'Czy numer dodano do śledzenia w furgonetka.pl (link do szczegółów)', value: r => (r.fgUrl ? 1 : 0),
      cell: r => (r.fgUrl ? el('a', { href: FG_URL_RE.test(r.fgUrl) ? r.fgUrl : 'https://furgonetka.pl/konto/sledzone', target: '_blank', rel: 'noopener noreferrer', title: 'Dodano ' + when(r.fgMs) + ' — otwiera furgonetka.pl' }, 'śledzona ↗') : '') },
  ],
  defaultSort: { key: 'date', dir: 'desc' }, rowId: r => r.n, fresh: false, sizes: [50, 100, 200], defaultSize: 100,
  filters: [{ key: 'stan', label: 'Stan', tip: 'Niedoręczone = sprawdzone w drodze, nie sprawdzone albo nieznane FedEx', all: 'Wszystkie', options: STATE_FILTER }],
  local: {
    searchFields: r => [r.n, r.orderNumber, r.status],
    match: (r, st) => { const f = st.filters.stan; if (!f) return true; const k = rowState(r).key; return f === 'pending' ? k !== 'delivered' : k === f; },
  },
  load: async () => {
    const d = await api('shipTrack:list', S.file ? { state: 'all', numbers: S.file.numbers } : { state: 'all', days: S.days });
    S.rows = d.rows || [];
    renderTop();
    return { rows: S.rows };
  },
  top: [topNode()],
  actions: [daysSelect(), ...fileButton(),
    el('button', { type: 'button', class: 'primary', id: 'trkCheck', write: 'przesylki', onclick: () => check(lv.selectedRows().length ? lv.selectedRows() : S.rows),
      title: 'Pobiera statusy z FedEx przez rozszerzenie OSA dla niedoręczonych przesyłek z listy (albo tylko zaznaczonych). Doręczonych nie sprawdza ponownie.' }, 'Sprawdź statusy')],
  select: {
    noun: NOUN,
    actions: rows => [
      el('button', { type: 'button', class: 'secondary', id: 'trkCheckSel', write: 'przesylki', onclick: () => check(rows), title: 'Sprawdza w FedEx tylko zaznaczone, niedoręczone przesyłki' }, 'Sprawdź zaznaczone'),
      isAdmin() ? el('button', { type: 'button', class: 'secondary', id: 'trkFurgo', onclick: () => addToFurgo(rows),
        title: 'Dodaje zaznaczone numery do śledzenia w furgonetka.pl jako FedEx (rozszerzenie OSA, karta furgonetki na pierwszym planie). Tylko administrator; najwyżej ' + FG_MAX + ' naraz.' }, 'Dodaj do furgonetka.pl…') : null,
      isAdmin() ? el('button', { type: 'button', class: 'ghost', id: 'trkReset', onclick: () => resetRows(rows),
        title: 'Zeruje zapisany status zaznaczonych przesyłek (także „doręczona”), żeby „Sprawdź statusy” pobrało je od nowa — np. gdy błędnie uznano je za doręczone. Tylko administrator; najwyżej ' + RESET_MAX + ' naraz.' }, 'Sprawdź ponownie…') : null,
    ].filter(Boolean),
  },
  empty: 'Brak zamówień z numerem FedEx krajowego w wybranym okresie.', emptyHint: 'Zmień okres albo wczytaj numery z pliku od firmy nadającej.',
  emptyFiltered: 'Żadna przesyłka nie pasuje do filtrów.',
});

export default {
  id: 'statusy-przesylek',
  title: 'Statusy przesyłek FedEx',
  mount(host, params) {
    if (!lv.node.isConnected) host.append(lv.node);
    lv.mount(params && params.query);
  },
  unmount() { if (S.run) S.run.stop = true; lv.stop(); },
};
