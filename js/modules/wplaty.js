// Moduł „Import wpłat bankowych” (dodatek OSA; Selly ma tylko masową zmianę opłacenia). Przebieg:
// 1) wybierasz plik CSV z wyciągiem (czytany i parsowany TYLKO w tej przeglądarce — nic nie jest wysyłane ani logowane),
// 2) panel dopasowuje wpłaty do nieopłaconych zamówień (numer w tytule, kwota, nazwisko/e-mail; punktacja i powody),
// 3) przeglądasz tabelę (pewne / prawdopodobne / brak) i zaznaczasz, co oznaczyć jako opłacone,
// 4) zapis przez Worker (payments:apply — do serwera idą wyłącznie numery zamówień i kwoty „zapłacono”), podsumowanie i „Cofnij”.
// Dziennik importów (wplatyLedger.js): po wczytaniu pliku panel liczy skróty pozycji (SHA-256, bez treści) i pyta Worker (payments:seen), które
// zaksięgowano wcześniej — te są odznaczone i oznaczone pigułką „zaksięgowano dd.mm”. Suma kontrolna: wpływy w pliku = suma kategorii wierszy.
import { el, emptyState, money, cnt, plural, isUnavailable, loadingBox, pageToolbar, flash, store, norm } from '../core/ui.js?v=56c844f7';
import { confirmDialog } from '../core/confirm.js?v=56c844f7';
import { listView } from '../core/listView.js?v=56c844f7';
import { sortRows } from '../core/listLogic.js?v=56c844f7';
import { api } from '../core/client.js?v=56c844f7';
import { BANKS, FORMATS, parseStatement, skipReasons } from './wplatyUniversal.js?v=56c844f7';
import { loadMapping, saveMapping } from './wplatyCsv.js?v=56c844f7';
import { payState } from '../lib/payState.js?v=56c844f7';
import { dalejPanel } from './wplatyDalej.js?v=56c844f7';
import { matchTransactions, RULES, cleanSettings, defaultSettings, newPaid, scorePair, dueFull, dueLeft } from './wplatyMatch.js?v=56c844f7';
import { lineHashes, controlSum, shortDay } from './wplatyLedger.js?v=56c844f7';

const zl = v => money(v) + ' zł';
const SKEY = 'osa-wplaty-rules', DKEY = 'osa-wplaty-days';
const LEVEL = {
  sure: { label: 'pewne', tone: 'ok', tip: 'Numer zamówienia (lub e-mail) i kwota się zgadzają, a żadne inne zamówienie nie pasuje równie dobrze. Zaznaczone domyślnie.' },
  probable: { label: 'prawdopodobne', tone: 'warn', tip: 'Coś się zgadza, ale nie wszystko (np. brak numeru, inna kwota albo kilka podobnych zamówień). Sprawdź i zaznacz sam.' },
  none: { label: 'brak dopasowania', tone: 'neutral', tip: 'Nie znaleziono zamówienia, które pasuje do tej wpłaty. Możesz wskazać zamówienie ręcznie (numer w ostatniej kolumnie).' },
};
const S = { root: null, seq: 0, orders: null, truncated: false, days: 120, parsed: null, file: null, opts: { decimal: 'auto', separator: '', headerRow: null, mapping: null }, rules: cleanSettings(store(SKEY)),
  rows: [], statuses: new Map(), query: null, running: false, result: null, undone: false, ledger: 'idle', lseq: 0 };
const MAX_SEEN = 3000;
const $ = id => document.getElementById(id);
const byNumber = () => { const m = new Map(); for (const o of S.orders || []) m.set(norm(o.number), o); return m; };
const statusName = o => S.statuses.get(String(o.statusId)) || '';
const orderLabel = o => (o.cancelled ? '⚠ ANULOWANE · ' : '') + o.number + ' · ' + ([o.firstName, o.lastName].filter(Boolean).join(' ') || o.company || o.email || '—') + ' · do zapłaty ' + zl(dueLeft(o)) + (statusName(o) ? ' · ' + statusName(o) : '');
/** Skąd kwota do zapłaty, gdy zamówienie ma dopłatę za płatność albo rabat kwotowy ('' = zwykłe zamówienie). */
const dueNote = o => (Number(o.payPrice) || Number(o.discount) ? 'do zapłaty = produkty i dostawa ' + zl(o.total) + (Number(o.payPrice) ? ' + dopłata za płatność ' + zl(o.payPrice) : '') + (Number(o.discount) ? ' − rabat ' + zl(o.discount) : '')
  + (Number(o.paid) ? ' − już zapłacone ' + zl(o.paid) : '') : '');
/** Stan zamówienia po zapisaniu kwoty paid: 'over' = nadpłata, 'partial' = niedopłata (te same reguły co lista zamówień). */
const stateAfter = (o, paid) => payState(paid, dueFull(o)).state;

// ─── Pomocnicze ─────────────────────────────────────────────────────────
function hint(text) { return el('p', { class: 'muted wp-hint' }, text); }
function field(label, control, tip) { return el('label', { class: 'field-inline wp-f', title: tip || null }, tip ? el('span', { class: 'tip' }, label) : label, control); }
function dialog({ id, title, body, ok, okClass, onOk }) {
  return confirmDialog({ id, title, body, confirmLabel: ok, danger: /danger/.test(okClass || ''), focus: 'cancel' }).then(yes => { if (yes) onOk(); });
}

// ─── Krok 1: plik ───────────────────────────────────────────────────────
function fileCard() {
  const input = el('input', { type: 'file', id: 'wpFile', accept: '.csv,.txt,.xml,.sta,.mt940,.940,text/csv,text/plain,text/xml,application/xml', 'aria-label': 'Plik wyciągu (camt.053 / MT940 / CSV)', title: 'Plik pobrany z bankowości internetowej (historia rachunku → eksport). Najlepiej camt.053 (XML) lub MT940, jeśli bank je oferuje; CSV też działa.',
    onchange: () => { if (input.files[0]) loadFile(input.files[0]); } });
  const drop = el('div', { class: 'wp-drop wp-hid', id: 'wpDrop', title: 'Upuść tu plik wyciągu albo kliknij „Wybierz plik”' }, el('div', null, 'Upuść plik wyciągu (camt.053, MT940 lub CSV) tutaj albo'), input,
    el('label', { class: 'btn-secondary wp-pick', id: 'wpPick', for: 'wpFile', title: 'Wybierz plik wyciągu z dysku' }, 'Wybierz plik'));
  ['dragover', 'dragenter'].forEach(t => drop.addEventListener(t, ev => { ev.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, ev => { ev.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', ev => { const f = ev.dataTransfer && ev.dataTransfer.files[0]; if (f) loadFile(f); });
  return el('section', { class: 'card bm-card', id: 'wpStep1' }, el('h2', null, el('span', { class: 'bm-num' }, '1'), 'Wczytaj wyciąg z banku'),
    el('p', { class: 'wp-privacy', id: 'wpPrivacy', title: 'Plik jest czytany i analizowany w pamięci tej karty przeglądarki. Do serwera trafiają dopiero numery zaznaczonych zamówień i kwoty zapłacone.' },
      '🔒 Wyciąg zostaje w Twojej przeglądarce — nie wysyłamy go na serwer ani nigdzie nie zapisujemy. Do Selly trafia tylko numer zamówienia i kwota zapłacona.'),
    drop, el('p', { class: 'muted wp-hint' }, 'Działa z każdym bankiem: formaty standardowe (camt.053 / camt.052 XML, MT940) oraz pliki CSV/TXT — kodowanie, separator, kolumny i zapis kwot rozpoznajemy sami. Gdy plik jest nietypowy, poprosimy o wskazanie kolumn (zapamiętamy to na przyszłość).'),
    el('details', { class: 'bm-opts', id: 'wpHelp' }, el('summary', { title: 'Jak pobrać wyciąg z bankowości internetowej' }, 'Jak pobrać wyciąg z banku?'),
      el('ol', { class: 'muted' },
        el('li', null, 'Zaloguj się do bankowości internetowej i wejdź w historię operacji (lub „Wyciągi”) rachunku, na który wpływają płatności.'),
        el('li', null, 'Ustaw zakres dat (np. ostatnie 2–4 tygodnie) i kliknij „Eksport” / „Pobierz” / „Zapisz jako”.'),
        el('li', null, 'Jeśli bank daje wybór, wybierz „camt.053” (XML) lub „MT940” — są najdokładniejsze. Inaczej wystarczy CSV (najlepiej z kolumnami: data, kwota, nadawca, tytuł).'),
        el('li', null, 'Wczytaj pobrany plik tutaj. Plik zostaje w tej przeglądarce — nie trafia na żaden serwer.'))),
    el('div', { id: 'wpFileInfo' }));
}

async function loadFile(file) {
  const my = ++S.seq;
  if (file.size > 8 * 1024 * 1024) { setInfo('Plik jest za duży (maks. 8 MB) — to raczej nie jest wyciąg bankowy.', true); return; }
  S.file = file; S.opts = { decimal: 'auto', separator: '', headerRow: null, mapping: null }; S.result = null; S.undone = false; S.remembered = false;
  try { S.bytes = new Uint8Array(await file.arrayBuffer()); } catch (e) { setInfo('Nie udało się odczytać pliku.', true); return; }
  if (my !== S.seq) return;
  reparse(); await ensureOrders(true);
}

function reparse() {
  const o = { decimal: S.opts.decimal };
  if (S.opts.separator) o.separator = S.opts.separator;
  if (S.opts.headerRow != null) o.headerRow = S.opts.headerRow;
  if (S.opts.mapping) o.mapping = S.opts.mapping;
  try {
    S.parsed = parseStatement(S.bytes, o);
    // układ kolumn już wskazany wcześniej (klucz = skrót nazw kolumn, bez danych) → użyj automatycznie
    if (S.parsed.needsMapping && !S.opts.mapping && S.parsed.format === 'csv' && S.parsed.signature) {
      const mem = loadMapping(S.parsed.signature, localStorage);
      if (mem && mem.mapping) { S.opts.mapping = mem.mapping; S.opts.headerRow = mem.headerRow; S.remembered = true; S.parsed = parseStatement(S.bytes, { ...o, mapping: mem.mapping, headerRow: mem.headerRow }); }
    }
  } catch (e) { S.parsed = null; setInfo('Nie udało się odczytać tego pliku (nieznany lub uszkodzony format).', true); return; }
  paintInfo();
  refunds();
  if (!S.parsed.needsMapping && S.parsed.txs.length) checkSeen(S.parsed); else S.ledger = 'idle';
  if (S.orders) rematch();
}

/** „Zwroty na wyciągu” (obciążenia dopasowane do listy „do zwrotu”): osobny plik, wczytywany tylko, gdy wyciąg ma obciążenia. */
function refunds() {
  const box = $('wpRefunds'), p = S.parsed;
  if (!p || p.needsMapping || !(p.debits || []).length) { if (box) box.replaceChildren(); if (S.refundsMod) S.refundsMod.paintImportRefunds(null, null); return; }
  import('./wplatyZwroty.js?v=56c844f7').then(m => { S.refundsMod = m; if (S.parsed === p) m.paintImportRefunds($('wpRefunds'), p, S.rules); }).catch(() => {});
}

/** Dziennik importów: skróty pozycji → payments:seen; wynik doklejany do wpłat (tx.h, tx.seen). Do serwera idą tylko skróty. */
async function checkSeen(parsed) {
  const my = ++S.lseq; S.ledger = 'pending';
  try {
    const hs = await lineHashes(parsed.txs);
    parsed.txs.forEach((t, i) => { t.h = hs[i]; t.seen = null; t.pending = null; });
    const found = new Map(), half = new Map();
    for (let i = 0; i < hs.length; i += MAX_SEEN) {
      const r = await api('payments:seen', { hashes: hs.slice(i, i + MAX_SEEN) });
      for (const x of r.rows || []) found.set(x.h, x);
      for (const x of r.pending || []) half.set(x.h, x);   // zapis zaczęty i niepotwierdzony
    }
    if (my !== S.lseq || S.parsed !== parsed) return;
    for (const t of parsed.txs) { t.seen = found.get(t.h) || null; t.pending = half.get(t.h) || null; }
    S.ledger = 'ok';
  } catch (e) {
    if (my !== S.lseq || S.parsed !== parsed) return;
    S.ledger = 'error';   // bez dziennika import działa jak dawniej (ostrzeżenie nad tabelą); twardą blokadą zostaje kontrola „from” w Selly
  }
  if (S.orders) { await addPending(my); if (my !== S.lseq || S.parsed !== parsed) return; rematch(); }
}

function setInfo(text, bad) { const b = $('wpFileInfo'); if (b) b.replaceChildren(el('p', { class: bad ? 'empty error' : 'muted', id: 'wpFileMsg' }, text)); }

function paintInfo() {
  const p = S.parsed, box = $('wpFileInfo');
  if (!box || !p) return;
  const parts = [];
  const csv = p.format === 'csv', nOps = p.total || (p.txs.length + p.skipped.debits);
  parts.push(el('p', { id: 'wpDetected' }, el('b', null, S.file.name), ' — Rozpoznano: ',
    el('span', { class: 'tip', title: csv ? 'Plik tekstowy z kolumnami. Bank rozpoznany po nazwach kolumn; „Inny bank” = kolumny dobrane automatycznie lub wskazane ręcznie.' : 'Format standardowy — nie wymaga wskazywania kolumn.' }, csv ? (p.needsMapping ? 'plik CSV/TXT (nieznany układ)' : 'CSV' + (p.bank && p.bank !== 'generic' ? ' — ' + BANKS[p.bank] : '')) : FORMATS[p.format]),
    ', kodowanie ' + p.encoding + (csv ? ', separator „' + (p.separator === '	' ? 'tabulator' : p.separator) + '”' : '') + '. ',
    p.needsMapping ? 'Nie jestem pewien, która kolumna jest którą — wskaż niżej.' : el('span', null, cnt(nOps, 'operacja', 'operacje', 'operacji') + ', ', el('b', null, cnt(p.txs.length, 'wpłata', 'wpłaty', 'wpłat') + ' (wpływy)'), '.'),
    S.remembered ? el('span', { class: 'muted', id: 'wpRemembered', title: 'Ten układ kolumn już wskazywałeś — użyto zapamiętanego mapowania (zapisanego tylko w tej przeglądarce).' }, ' Użyto zapamiętanego mapowania kolumn.') : ''));
  const why = p.needsMapping ? [] : skipReasons(p.skipped);
  if (why.length) parts.push(el('p', { class: 'muted', id: 'wpSkipped', title: 'Tylko wpływy trafiają do dopasowania. Reszta wiersza z pliku jest pomijana z podanego powodu.' }, 'Pominięto: ' + why.map(w => w.n + ' ' + w.text).join('; ') + '.'));
  if (p.needsMapping) parts.push(mappingForm(p));
  if (csv) parts.push(el('details', { class: 'bm-opts', id: 'wpFmt' }, el('summary', { title: 'Zmień rozpoznany separator, wiersz nagłówka lub zapis kwot — potrzebne tylko, gdy kwoty lub kolumny wyglądają źle' }, 'Format pliku (zaawansowane)'),
    el('div', { class: 'bm-row' },
      field('Separator', el('select', { id: 'wpSep', onchange: ev => { S.opts.separator = ev.target.value; S.opts.headerRow = null; S.opts.mapping = null; reparse(); } },
        [['', 'rozpoznaj automatycznie'], [';', 'średnik ;'], [',', 'przecinek ,'], ['\t', 'tabulator'], ['|', 'kreska |']].map(([v, l]) => el('option', { value: v, selected: v === S.opts.separator }, l))), 'Znak oddzielający kolumny w pliku'),
      field('Zapis kwot', el('select', { id: 'wpDec', onchange: ev => { S.opts.decimal = ev.target.value; reparse(); } },
        [['auto', 'rozpoznaj automatycznie'], ['comma', 'przecinek dziesiętny (12,50)'], ['dot', 'kropka dziesiętna (12.50)']].map(([v, l]) => el('option', { value: v, selected: v === S.opts.decimal }, l))), 'Jak w pliku zapisane są grosze. Zmień, jeśli kwoty wychodzą 100 razy za duże lub za małe.'),
      field('Wiersz nagłówka', el('input', { type: 'number', id: 'wpHdr', min: '1', value: String(p.headerRow + 1), class: 'wp-num', onchange: ev => { S.opts.headerRow = Math.max(0, (parseInt(ev.target.value, 10) || 1) - 1); S.opts.mapping = null; reparse(); } }), 'Numer wiersza z nazwami kolumn (od 1). Wiersze powyżej są pomijane.'))));
  box.replaceChildren(...parts);
}

function mappingForm(p) {
  const roles = [['date', 'Data', 'Data księgowania lub operacji'], ['amount', 'Kwota (wpływ dodatni)', 'Jedna kolumna z kwotą: wpływy dodatnie, wydatki ujemne'], ['credit', 'Wpływy (osobna kolumna)', 'Tylko gdy bank ma osobne kolumny uznań i obciążeń — wskaż kolumnę uznań'],
    ['debit', 'Wydatki (osobna kolumna)', 'Opcjonalnie: kolumna obciążeń, gdy jest osobno'], ['title', 'Tytuł / opis', 'Tytuł przelewu — tu szukamy numeru zamówienia'], ['party', 'Płatnik', 'Nazwa nadawcy (do porównania z klientem)'], ['account', 'Rachunek płatnika', 'Opcjonalnie: numer konta nadawcy']];
  const m = Object.assign({ date: -1, amount: -1, credit: -1, debit: -1, title: -1, party: -1, account: -1, desc: -1 }, p.suggest || {}, S.opts.mapping || {});
  const sels = roles.map(([k, label, tip]) => field(label, el('select', { id: 'wpMap-' + k, onchange: ev => { m[k] = Number(ev.target.value); } },
    el('option', { value: '-1' }, '— brak —'), p.headers.map((h, i) => el('option', { value: String(i), selected: m[k] === i }, (h || 'kolumna ' + (i + 1)).slice(0, 40)))), tip));
  const width = Math.max(p.headers.length, ...p.sample.map(r => r.length));
  const sample = el('div', { class: 'table-wrap', id: 'wpSample', title: 'Podgląd pierwszych wierszy po zamaskowaniu: imiona, nazwy i numery są ukryte (zostają pierwsze litery), daty i kwoty widać.' },
    el('table', null, el('thead', null, el('tr', null, Array.from({ length: width }, (_, i) => el('th', { title: p.headers[i] || 'kolumna ' + (i + 1) }, (p.headers[i] || 'kolumna ' + (i + 1)).slice(0, 30))))),
      el('tbody', null, p.sample.map(r => el('tr', null, Array.from({ length: width }, (_, i) => el('td', null, r[i] || '')))))));
  return el('div', { id: 'wpMapBox' }, p.blockReason ? el('p', { class: 'bm-warn', id: 'wpBlock', role: 'alert' }, p.blockReason) : null, el('p', { class: 'muted' }, 'Poniżej podgląd kilku wierszy (dane osobowe zamaskowane). Dopasowaliśmy kolumny na podstawie zawartości — sprawdź i popraw.'), sample,
    el('div', { class: 'bm-row', id: 'wpMapping' }, sels, el('button', { type: 'button', class: 'primary', id: 'wpMapOk', title: 'Wczytaj wpłaty według wskazanych kolumn i zapamiętaj ten układ w tej przeglądarce',
      onclick: () => {
        if (m.date < 0 || (m.amount < 0 && m.credit < 0)) { flash(null, 'Wskaż co najmniej kolumnę z datą i z kwotą.'); return; }
        S.opts.mapping = { ...m }; S.opts.headerRow = p.headerRow; saveMapping(p.signature, { headerRow: p.headerRow, mapping: S.opts.mapping }, localStorage); reparse();
      } }, 'Wczytaj wpłaty')));
}

// ─── Zamówienia do dopasowania ─────────────────────────────────────────
const cleanOrder = o => ({ ...o, total: Number(o.total) || 0, paid: Number(o.paid) || 0 });
/** Zamówienia spoza listy nieopłaconych (po numerze albo ID) — dołączane do wczytanych; zwraca te, które znaleziono. */
async function lookupOrders(q) {
  const r = await api('payments:candidates', q), rows = r.rows.map(cleanOrder);
  for (const o of rows) if (!S.orders.some(x => x.id === o.id)) S.orders.push(o);
  return rows.map(o => orderOf(o.id));
}
/** Zapis niepotwierdzony może dotyczyć zamówienia, które wygląda już na opłacone — bez niego nie byłoby czego zaznaczyć, żeby panel sprawdził tę wpłatę. */
async function addPending(my) {
  const txs = (S.parsed && S.parsed.txs) || [], ids = [...new Set(txs.filter(t => t.pending).map(t => String(t.pending.orderId)))].filter(id => !orderOf(id)).slice(0, 50);
  if (!ids.length || !S.orders) return;
  try { await lookupOrders({ ids }); } catch (e) { /* zostaje odsyłacz „sprawdź zamówienie” */ }
}
async function ensureOrders(force) {
  if (S.orders && !force) { rematch(); return; }
  const box = $('wpReview'); if (box) box.replaceChildren(loadingBox('Wczytuję nieopłacone zamówienia…'));
  const my = ++S.seq;
  try {
    const r = await api('payments:candidates', { days: S.days });
    if (my !== S.seq) return;
    S.orders = r.rows.map(cleanOrder); S.statuses = new Map((r.statuses || []).map(s => [String(s.id), s.name])); S.truncated = r.truncated; S.maxBatch = r.maxBatch || 12;
    await addPending(my);
    if (my !== S.seq) return;
    rematch();
  } catch (e) {
    if (my !== S.seq) return;
    S.root.querySelector('#wpReview').replaceChildren(el('div', { class: 'empty error', id: 'wpError' }, isUnavailable(e) ? 'Import wpłat wymaga backendu Cloudflare — chwilowo niedostępny, użyj masowej zmiany w panelu Selly.' : 'Nie udało się wczytać zamówień: ' + e.message,
      ' ', el('button', { type: 'button', class: 'secondary', onclick: () => ensureOrders(true) }, 'Spróbuj ponownie')));
  }
}

/** Wpłata z niepotwierdzonym zapisem wskazuje zamówienie, do którego była zapisywana (nie najlepiej punktowane) — inaczej serwer nie rozstrzygnie, czy zapis doszedł. */
function pinPending(r) {
  const o = r.tx.pending && !r.tx.seen && orderOf(String(r.tx.pending.orderId));
  if (!o || (r.best && r.best.order === o)) return;
  r.best = r.candidates.find(c => c.order === o) || scorePair(r.tx, o, S.rules);
  r.candidates = [r.best, ...r.candidates.filter(c => c.order !== o)]; r.level = 'probable';
}
function rematch() {
  if (!S.parsed || S.parsed.needsMapping || !S.orders || S.ledger === 'pending') { paintReview(); return; }
  const res = matchTransactions(S.parsed.txs, S.orders, S.rules);
  for (const r of res) pinPending(r);
  S.rows = res.map((r, i) => ({ i, tx: r.tx, cands: r.candidates, notes: r.notes, level: r.level, sel: r.level === 'none' ? '' : r.best.order.id, status: '', manual: false, seen: r.tx.seen || null, pending: r.tx.pending || null }));
  seedSelection();
  paintReview();
}

const orderOf = id => (S.orders || []).find(o => o.id === id);
const selScore = r => { const c = r.cands.find(x => x.order.id === r.sel); return c ? c : (r.sel ? scorePair(r.tx, orderOf(r.sel), S.rules) : null); };

// ─── Krok 3: tabela przeglądu (wspólny komponent core/listView.js) ────────
// Wiersze są w pamięci (S.rows); „zaznaczone” = zaznaczenie listy (lv.selection, klucz = numer wiersza). Filtr poziomu i sortowanie
// robi view() — bez stron (wszystko naraz), zaznaczenie przetrwa zmianę filtra.
const LEVEL_RANK = { sure: 0, probable: 1, none: 2 };
const rid = r => String(r.i);
const SORT = {
  level: r => LEVEL_RANK[r.level] * 1000 - ((selScore(r) || {}).score || 0), date: r => r.tx.date, amount: r => r.tx.amount, payer: r => norm(r.tx.party), title: r => norm(r.tx.title),
  order: r => { const o = r.sel && orderOf(r.sel); return o ? norm(o.number) : ''; }, score: r => (selScore(r) || {}).score || 0,
};
const NUM_SORT = new Set(['level', 'amount', 'score']);
const isChecked = r => lv.selection.has(rid(r)) && !!r.sel && r.status !== 'ok';
const setChecked = (r, on) => { if (on && r.sel && r.status !== 'ok') lv.selection.set(rid(r), r); else lv.selection.delete(rid(r)); };
function counts() { const c = { sure: 0, probable: 0, none: 0, checked: 0, sum: 0, done: 0 }; for (const r of S.rows) { c[r.level]++; if (r.status === 'ok') c.done++; else if (isChecked(r)) { c.checked++; c.sum += r.tx.amount; } } return c; }
function syncLevelOptions() { const c = counts(); lv.setOptions('level', [['sure', 'Pewne (' + c.sure + ')'], ['probable', 'Prawdopodobne (' + c.probable + ')'], ['none', 'Brak dopasowania (' + c.none + ')']]); }
const lv = listView({
  id: 'wp', route: '/wplaty', rowId: r => String(r.i), storeKey: 'wplaty', title: 'Przejrzyj dopasowania', titleId: 'wpStep3', noun: ['wpłata', 'wpłaty', 'wpłat'], loadingText: 'Wczytuję nieopłacone zamówienia…',
  columns: [
    { key: 'date', label: 'Data', sort: true, tip: 'Data księgowania wpłaty w banku', cell: r => r.tx.date },
    { key: 'amount', label: 'Kwota', sort: true, num: true, tip: 'Kwota wpłaty z wyciągu', cell: r => zl(r.tx.amount) },
    { key: 'payer', label: 'Płatnik', sort: true, tip: 'Nadawca przelewu wg wyciągu', cell: r => el('td', { title: r.tx.account || null }, r.tx.party || '—') },
    { key: 'title', label: 'Tytuł', sort: true, tip: 'Tytuł przelewu — tu szukamy numeru zamówienia', cell: r => el('td', { class: 'wp-title', title: r.tx.title }, r.tx.title || '—') },
    { key: 'order', label: 'Zamówienie', sort: true, tip: 'Dopasowane zamówienie. Możesz wybrać inne z listy pasujących zamówień albo „nie oznaczaj”.', cell: orderCell },
    { key: 'score', label: 'Wynik', sort: true, num: true, firstDir: 'desc', tipHeader: true, tip: 'Punktacja dopasowania 0–100 (najedź na wynik, aby zobaczyć powody). Zasady punktacji możesz zmienić w „Zasady dopasowania”.', cell: scoreCell },
  ],
  defaultSort: { key: 'level', dir: 'asc' }, sizes: [100000], defaultSize: 100000, search: false,
  filters: [{ key: 'level', label: 'Poziom dopasowania', tip: 'Pokaż tylko wpłaty o wybranym poziomie dopasowania. Zaznaczenie zostaje także dla ukrytych wierszy.', options: [], all: 'wszystkie' }],
  actions: [
    el('button', { type: 'button', class: 'secondary', id: 'wpSelSure', title: 'Zaznacz tylko wpłaty ocenione jako pewne (jak domyślnie)', onclick: () => { for (const r of S.rows) setChecked(r, r.level === 'sure'); lv.render(); } }, 'Zaznacz tylko pewne'),
  ],
  load: async () => ({ rows: S.rows, total: S.rows.length, pageSize: 100000 }),
  view: rows => {
    const st = lv.state, out = rows.filter(r => !st.filters.level || r.level === st.filters.level), key = SORT[st.sort];
    return key ? sortRows(out, { value: key, num: NUM_SORT.has(st.sort), dir: st.dir }) : out;
  },
  above: () => [S.truncated ? el('p', { class: 'muted' }, 'Uwaga: zamówień do dopasowania jest bardzo dużo — wzięto najnowsze 3000. Zawęź zakres dni w zasadach.') : null, seenNotice(), fileSumBar()],
  onData: () => syncLevelOptions(),
  rowClass: r => (r.status === 'ok' ? 'wp-done' : r.seen ? 'wp-seen-row' : ''), rowAttrs: r => ({ 'data-level': r.level, 'data-seen': r.seen ? '1' : null }), empty: 'Brak wpłat.', emptyFiltered: 'Żadna wpłata nie ma wybranego poziomu dopasowania.',
  select: {
    noun: ['wpłatę', 'wpłaty', 'wpłat'], label: r => 'wpłatę ' + (r.tx.party || r.tx.date),
    disabled: r => (r.status === 'ok' ? 'To zamówienie zostało już oznaczone jako opłacone' : !r.sel ? 'Najpierw wskaż zamówienie' : ''),
    actions: () => {
      const c = counts();
      return [el('span', { class: 'muted', id: 'wpCount', title: 'Suma zaznaczonych wpłat' }, 'razem ' + zl(c.sum) + (c.done ? ' · już oznaczono ' + c.done : '')),
        el('button', { type: 'button', class: 'primary', write: 'wplaty', id: 'wpApply', disabled: !c.checked || S.running, title: 'Pokaże podsumowanie do potwierdzenia — nic nie jest zapisywane od razu', onclick: confirmApply }, 'Oznacz jako opłacone (' + c.checked + ')')];
    },
  },
});
/** Wiersze przeliczone (nowy wyciąg / reguły / zamówienia): zaznaczenie startowe = „pewne”. */
function seedSelection() { lv.selection.clear(); for (const r of S.rows) setChecked(r, r.level === 'sure'); }
function paintReview() {
  const box = $('wpReview'); if (!box) return;
  if (!S.parsed) { box.replaceChildren(); return; }
  if (S.parsed.needsMapping) { box.replaceChildren(); return; }
  if (!S.orders) { box.replaceChildren(loadingBox('Wczytuję nieopłacone zamówienia…')); return; }
  if (S.ledger === 'pending') { box.replaceChildren(loadingBox('Sprawdzam, które wpłaty zaksięgowano wcześniej…')); return; }
  if (!S.rows.length) { box.replaceChildren(el('section', { class: 'card bm-card', id: 'wpStep3' }, emptyState({ id: 'wpEmpty', text: 'W pliku nie znaleziono żadnych wpływów.', hint: 'Są w nim same obciążenia albo wiersze nie do odczytania — sprawdź format pliku wyżej.' }))); return; }
  syncLevelOptions();
  if (lv.node.parentNode !== box) { box.replaceChildren(lv.node); lv.mount(S.query); } else lv.reload();
  paintResult();
}

function orderCell(r) {
  const o = r.sel ? orderOf(r.sel) : null, pick = r.sel ? selScore(r) : null;
  const sel = el('select', { class: 'wp-sel', 'aria-label': 'Zamówienie dla wpłaty', disabled: r.status === 'ok', title: 'Wybierz właściwe zamówienie spośród najlepiej pasujących',
    onchange: ev => { r.sel = ev.target.value; r.level = !r.sel ? 'none' : r.cands[0] && r.cands[0].order.id === r.sel && r.level !== 'none' ? r.level : 'probable'; setChecked(r, !!r.sel); lv.reload(); } },
    el('option', { value: '' }, '— nie oznaczaj —'), ...r.cands.map(c => el('option', { value: c.order.id, selected: c.order.id === r.sel }, orderLabel(c.order) + ' (' + c.score + ')')),
    r.sel && !r.cands.find(x => x.order.id === r.sel) && o ? el('option', { value: r.sel, selected: true }, orderLabel(o) + ' (ręcznie)') : null);
  const manual = !r.cands.length || r.level === 'none' ? el('input', { type: 'text', class: 'wp-manual', placeholder: 'numer zamówienia', 'aria-label': 'Wpisz numer zamówienia ręcznie', title: 'Wpisz numer zamówienia (np. 1234/2026) i naciśnij Enter, aby przypisać wpłatę ręcznie. Możesz wskazać także zamówienie już opłacone (drugi przelew klienta) — wpłata będzie wtedy nadpłatą.',
    onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); assignManual(r, ev.target); } } }) : null;
  const due = o ? dueNote(o) : '';
  return el('td', null, sel, manual, seenPill(r), due || r.notes.length || (pick && pick.reasons.some(x => x.warn)) ? el('div', { class: 'wp-note' }, due ? el('div', { class: 'wp-due' }, due) : null, ...r.notes.map(n => el('div', null, n)), ...(pick ? pick.reasons.filter(x => x.warn).map(x => el('div', { class: 'bm-warn' }, x.t)) : [])) : null);
}
/** Ręczne wskazanie zamówienia po numerze: najpierw wczytane nieopłacone, potem dowolne zamówienie z kopii panelu (także opłacone). */
async function assignManual(r, input) {
  const no = String(input.value || '').trim(); if (!no || input.disabled) return;
  let o = byNumber().get(norm(no));
  if (!o) {
    const rows = S.rows, my = S.seq; input.disabled = true;
    try { const list = await lookupOrders({ number: no }); if (S.seq !== my || S.rows !== rows) return; if (list.length > 1) { flash(null, 'Numer ' + no + ' ma kilka zamówień — wpisz pełny numer z rokiem.'); return; } o = list[0]; }
    catch (e) { flash(null, 'Nie udało się poszukać zamówienia: ' + ((e && e.message) || 'błąd'), 'error'); return; }
    finally { input.disabled = false; }
    if (!o) { flash(null, 'Nie ma zamówienia o numerze ' + no + '.'); return; }
  }
  r.sel = o.id; r.level = 'probable'; r.manual = true; r.notes.push('zamówienie wskazane ręcznie'); setChecked(r, true); lv.reload();
}
/** Pigułka „zaksięgowano dd.mm” + link do zamówienia, w którym zaksięgowano wpłatę wcześniejszym importem. */
function seenPill(r) {
  const w = r.seen; if (r.status === 'ok') return null;
  if (!w && r.pending) return el('div', { class: 'wp-seen' }, el('span', { class: 'ord-st warn tip', title: r.pending.forced ? 'Kwota „zapłacono” w Selly nie pasuje ani do stanu sprzed poprzedniej próby, ani po niej. Sprawdź zamówienie w Selly: jeśli tej wpłaty tam nie ma, zaznacz ją jeszcze raz — zostanie dopisana.'
    : 'Poprzedni zapis tej wpłaty został przerwany i nie wiadomo, czy doszedł do Selly. Zaznacz ją: panel najpierw sprawdzi kwotę w Selly i dopisze wpłatę tylko, jeśli jej tam nie ma.' }, 'zapis niepotwierdzony'),
    ' ', el('a', { href: '#/zamowienia/' + encodeURIComponent(r.pending.orderId), title: 'Otwórz zamówienie, do którego zapisywano tę wpłatę' }, 'sprawdź zamówienie'));
  if (!w) return null;
  const num = w.number || '#' + w.orderId, day = shortDay(w.ms);
  return el('div', { class: 'wp-seen' }, el('span', { class: 'ord-st neutral tip', title: 'Ta wpłata została już oznaczona w zamówieniu ' + num + ' przez import z ' + day + '. Zaznacz ręcznie tylko, jeśli to naprawdę druga taka sama wpłata.' }, 'zaksięgowano ' + day),
    ' ', el('a', { href: '#/zamowienia/' + encodeURIComponent(w.orderId), title: 'Otwórz zamówienie, w którym zaksięgowano tę wpłatę' }, num));
}
function seenNotice() {
  if (S.ledger === 'error') return el('p', { class: 'notice warn', id: 'wpLedgerErr', role: 'status', title: 'Dziennik importów (lista wpłat zaksięgowanych wcześniej) jest chwilowo niedostępny. Zapis nadal sprawdza, czy kwota „zapłacono” w Selly nie zmieniła się od wczytania.' },
    'Nie udało się sprawdzić, które wpłaty zaksięgowano wcześniej — przejrzyj zaznaczenie uważniej.');
  const n = S.rows.filter(r => r.seen).length;
  if (!n) return null;
  return el('p', { class: 'notice info', id: 'wpSeenNote', role: 'status', title: 'Rozpoznajemy je po skrócie daty, kwoty, tytułu i nadawcy (bez wysyłania treści wyciągu). Bank może zmienić opis między wyciągiem dziennym a miesięcznym — wtedy wpłata nie zostanie rozpoznana.' },
    n + ' z ' + S.rows.length + ' ' + plural(S.rows.length, 'wpłaty', 'wpłat', 'wpłat') + ' z tego pliku zaksięgowano wcześniej — odznaczyliśmy je.');
}
const zlGr = g => zl(g / 100);
const part = (label, p, tip) => el('span', { class: 'tip', title: tip }, label + ' ' + p.n + ' (' + zlGr(p.gr) + ')');
/** Suma kontrolna pliku (nad tabelą): wpływy w pliku = kategorie wierszy. Rozjazd = czerwony pasek (parser lub przegląd zgubił wiersz). */
function fileSumBar() {
  if (!S.parsed || !S.rows.length) return null;
  const c = controlSum(S.parsed.txs, S.rows, () => false), P = c.parts, bits = [];
  const matched = { n: P.open.n + P.checked.n, gr: P.open.gr + P.checked.gr };
  if (matched.n) bits.push(part('dopasowane', matched, 'Wpłaty z dopasowanym zamówieniem (pewne i prawdopodobne), jeszcze nie oznaczone.'));
  if (P.seen.n) bits.push(part('zaksięgowane wcześniej', P.seen, 'Wpłaty rozpoznane w dzienniku importów — odznaczone.'));
  if (P.none.n) bits.push(part('bez dopasowania', P.none, 'Wpłaty, do których nie znaleziono zamówienia.'));
  if (P.done.n) bits.push(part('oznaczone teraz', P.done, 'Wpłaty oznaczone w Selly w tej sesji.'));
  const head = el('span', { class: 'tip', title: 'Liczba i suma wszystkich wpływów odczytanych z pliku (obciążenia i pominięte wiersze nie wchodzą).' }, 'Wpływy w pliku: ' + c.file.n + ' (' + zlGr(c.file.gr) + ')');
  return el('p', { class: 'notice ' + (c.ok ? 'info' : 'error'), id: 'wpSumBar', role: c.ok ? null : 'alert', 'data-ok': c.ok ? '1' : '0' }, head, ' = ',
    ...bits.flatMap((b, i) => (i ? [' + ', b] : [b])), c.ok ? '' : el('b', null, ' — suma się nie zgadza (różnica ' + (c.file.n - c.sum.n) + ' szt., ' + zlGr(c.file.gr - c.sum.gr) + '). Nie zapisuj, zgłoś problem.'));
}

function scoreCell(r) {
  const pick = r.sel ? selScore(r) : null, lev = LEVEL[r.level];
  const why = pick ? pick.reasons.map(x => x.t + (x.pts ? ' (+' + x.pts + ')' : '')).join('\n') : 'brak dopasowania';
  const pill = el('span', { class: 'ord-st ' + lev.tone + ' tip', title: lev.label + ': ' + lev.tip + (pick ? '\n\nPowody:\n' + why : '') + (r.notes.length ? '\n\nUwagi:\n' + r.notes.join('\n') : '') }, pick ? String(pick.score) : '—');
  return el('td', { class: 'n' }, r.status === 'ok' ? el('span', { class: 'ord-st ok', title: 'Zamówienie zostało oznaczone jako opłacone w Selly' }, 'oznaczone') : pill);
}

// ─── Krok 2: zasady ─────────────────────────────────────────────────────
function rulesCard() {
  const save = () => { store(SKEY, S.rules); if (S.orders) rematch(); };
  const inputs = Object.entries(RULES).map(([k, r]) => field(r.label, el('input', { type: 'number', class: 'wp-num', id: 'wpRule-' + k, min: String(r.min), max: String(r.max), step: String(r.step || 1), value: String(S.rules[k]),
    onchange: ev => { S.rules = cleanSettings({ ...S.rules, [k]: ev.target.value }); ev.target.value = String(S.rules[k]); save(); } }), r.tip));
  return el('details', { class: 'card bm-card bm-opts', id: 'wpRules' }, el('summary', { title: 'Jak panel ocenia, czy wpłata pasuje do zamówienia. Domyślne ustawienia są dobre dla większości sklepów.' }, el('b', null, 'Zasady dopasowania'), ' (zaawansowane)'),
    el('p', { class: 'muted wp-hint' }, 'Każda wpłata dostaje punkty za zgodny numer zamówienia, kwotę, e-mail i nazwisko. Wynik od progu „pewne” jest zaznaczany sam, od progu „prawdopodobne” — pokazywany do Twojej decyzji. Zmiany działają od razu.'),
    el('div', { class: 'bm-row' }, field('Zamówienia z ostatnich dni', el('select', { id: 'wpDays', onchange: ev => { S.days = Number(ev.target.value); store(DKEY, S.days); ensureOrders(true); } },
      [30, 60, 120, 365, 730].map(n => el('option', { value: String(n), selected: n === S.days }, n + ' dni'))), 'Z ilu ostatnich dni szukamy nieopłaconych zamówień. Dłuższy okres = więcej zamówień do porównania, ale i więcej przypadkowych dopasowań.')),
    el('div', { class: 'bm-row' }, ...inputs),
    el('div', { class: 'bm-row' }, el('button', { type: 'button', class: 'secondary', id: 'wpRulesReset', title: 'Przywróć fabryczne wartości wszystkich reguł', onclick: () => { S.rules = defaultSettings(); store(SKEY, S.rules); S.root.querySelector('#wpRules').replaceWith(rulesCard()); if (S.orders) rematch(); } }, 'Przywróć domyślne')));
}

// ─── Zapis ──────────────────────────────────────────────────────────────
function plan() {
  const items = [], dup = new Set(), seen = new Set();
  for (const r of S.rows) {
    if (!isChecked(r)) continue;
    const o = orderOf(r.sel); if (!o) continue;
    const to = newPaid(o, r.tx.amount);
    if (seen.has(o.id)) dup.add(o.number); seen.add(o.id);
    items.push({ row: r, order: o, orderId: o.id, from: o.paid, to, due: dueFull(o), after: stateAfter(o, to),
      h: r.tx.h || undefined, txDate: /^\d{4}-\d{2}-\d{2}$/.test(r.tx.date || '') ? r.tx.date : undefined, txGr: Math.round(r.tx.amount * 100), again: r.seen || (r.pending && r.pending.forced) ? true : undefined, wasSeen: r.seen || null });
  }
  return { items, dup: [...dup] };
}
function confirmApply() {
  const { items, dup } = plan();
  if (dup.length) { flash(null, 'To samo zamówienie wybrano dla kilku wpłat: ' + dup.slice(0, 3).join(', ') + '. Zaznacz jedną, a po jej zapisaniu następną — kwoty się dodadzą.'); return; }
  if (!items.length) return;
  const cancelled = items.filter(x => x.order.cancelled).length;
  const over = items.filter(x => x.after === 'over' && !x.order.cancelled), overSum = over.reduce((a, x) => a + Math.round(x.to * 100) - Math.round(x.due * 100), 0) / 100;
  const partial = items.filter(x => x.after === 'partial').length, sum = items.reduce((a, x) => a + x.row.tx.amount, 0);
  const batches = Math.ceil(items.length / (S.maxBatch || 12));
  const again = items.filter(x => x.row.seen).length;
  const cs = controlSum(S.parsed ? S.parsed.txs : [], S.rows, isChecked), P = cs.parts;
  const rest = { n: P.seen.n + P.open.n + P.none.n + P.done.n, gr: P.seen.gr + P.open.gr + P.none.gr + P.done.gr };
  const csLine = el('p', { class: cs.ok ? 'muted' : 'bm-warn', id: 'wpConfirmSum', title: 'Suma kontrolna: wszystkie wpływy z pliku = zaznaczone do oznaczenia + pozostałe (zaksięgowane wcześniej, do decyzji, bez dopasowania, oznaczone wcześniej w tej sesji).' },
    'Suma kontrolna: wpływy w pliku ' + cs.file.n + ' (' + zlGr(cs.file.gr) + ') = zaznaczone ' + P.checked.n + ' (' + zlGr(P.checked.gr) + ') + pozostałe ' + rest.n + ' (' + zlGr(rest.gr) + ')'
    + (cs.ok ? ' ✓' : ' — NIE ZGADZA SIĘ, nie zapisuj.'));
  dialog({ id: 'wpConfirm', title: 'Oznaczysz ' + items.length + ' ' + plural(items.length, 'zamówienie', 'zamówienia', 'zamówień') + ' jako opłacone',
    body: el('div', null, el('p', null, 'Suma wpłat: ', el('b', null, zl(sum)), '. W Selly zmieni się kwota „zapłacono” (' + (batches > 1 ? 'zapis w ' + batches + ' porcjach' : 'jeden zapis') + ').'),
      partial ? el('p', { class: 'bm-warn' }, partial + ' z nich to wpłaty częściowe — zamówienie zostanie z niedopłatą.') : null,
      again ? el('p', { class: 'bm-warn', id: 'wpAgainWarn', title: 'Te wpłaty są w dzienniku importów jako już zaksięgowane. Zaznaczyłeś je ręcznie — zostaną zaksięgowane drugi raz.' }, again + ' ' + plural(again, 'wpłata była już księgowana', 'wpłaty były już księgowane', 'wpłat było już księgowanych') + ' — zostaną zaksięgowane ponownie. Kontynuuj tylko, jeśli to naprawdę kolejne takie same wpłaty.') : null,
      csLine,
      over.length ? el('p', { class: 'bm-warn', id: 'wpOverWarn', title: 'Zapiszemy dokładnie tyle, ile wpłynęło. Zamówienie będzie miało stan „Nadpłata” i pojawi się na liście „Do zwrotu klientowi”.' }, over.length + ' ' + plural(over.length, 'wpłata jest większa', 'wpłaty są większe', 'wpłat jest większych') + ' niż do zapłaty (razem o ' + zl(overSum) + ') — nadpłata trafi na listę „Do zwrotu klientowi”.') : null,
      cancelled ? el('p', { class: 'bm-warn', id: 'wpCancelWarn', title: 'Zaznaczyłeś je ręcznie — panel nigdy nie zaznacza anulowanych sam. Cała wpłata pojawi się na liście „Do zwrotu klientowi”.' }, cancelled + ' ' + plural(cancelled, 'zamówienie jest anulowane', 'zamówienia są anulowane', 'zamówień jest anulowanych') + ' — wpłata trafi na listę „Do zwrotu klientowi”.') : null,
      el('p', { class: 'muted' }, 'Do serwera trafią tylko numery zamówień i kwoty. Po zapisie możesz cofnąć zmianę przyciskiem „Cofnij oznaczenie” (przywraca poprzednią kwotę zapłaconą).')),
    ok: 'Oznacz ' + items.length, onOk: () => runApply(items) });
}
const opId = () => 'wp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
async function runChunks(items, action, onProgress) {
  const size = S.maxBatch || 12, done = [], skipped = [], failed = [], mismatch = [], ledger = { saved: 0, failed: 0 };
  for (let i = 0; i < items.length; i += size) {
    const part = items.slice(i, i + size), id = opId();
    let r;
    const wire = x => { const o = { orderId: x.orderId, from: x.from, to: x.to }; for (const k of ['due', 'h', 'txDate', 'txGr', 'again']) if (x[k] !== undefined && x[k] !== null) o[k] = x[k]; return o; };
    try { r = await api(action, { items: part.map(wire), opId: id }); }
    catch (e) { part.forEach(x => failed.push({ id: x.orderId, error: e.message })); onProgress(i + part.length); continue; }
    done.push(...r.done); skipped.push(...r.skipped); failed.push(...r.failed); mismatch.push(...(r.mismatch || []));
    if (r.ledger) { ledger.saved += r.ledger.saved || 0; ledger.failed += r.ledger.failed || 0; if (r.ledger.checkFailed) ledger.checkFailed = true; }
    onProgress(i + part.length);
  }
  return { done, skipped, failed, mismatch, ledger };
}
/** Wpłata pominięta przez serwer: odznaczamy ją (drugie kliknięcie nie może jej dopisać bez Twojej decyzji) i pokazujemy powód w wierszu. */
function afterSkip(x, k) {
  const { row, order } = x, tx = row.tx;
  if (k.reason === 'busy') return;   // nic się nie zmieniło — można ponowić za chwilę
  setChecked(row, false);
  if (k.paid != null && isFinite(Number(k.paid))) order.paid = Number(k.paid);
  if (k.reason === 'seen' || k.reason === 'recovered') { tx.seen = row.seen = { orderId: k.orderId || x.orderId, number: k.reason === 'seen' ? k.number : order.number, ms: k.ms || Date.now() }; tx.pending = row.pending = null; }
  else if (k.reason === 'unsure') tx.pending = row.pending = { orderId: k.orderId || x.orderId, forced: true };
  else if (k.paid != null) row.notes.push('w Selly jest teraz „zapłacono” ' + zl(k.paid) + ' — sprawdź, czy ktoś nie wpisał już tej wpłaty, zanim zaznaczysz ją ponownie');
}
/** Po zmianie kwot „zapłacono” (zapis, cofnięcie): punkty i ostrzeżenia pozostałych wierszy liczone od nowa, bez zmiany wyboru. */
function rescore() { for (const r of S.rows) if (r.status !== 'ok') r.cands = r.cands.map(c => scorePair(r.tx, c.order, S.rules)); }
async function runApply(items) {
  if (S.running) return;
  S.running = true; lv.render();
  const total = items.length;
  const prog = n => { const b = $('wpRunning'); if (b) b.textContent = `Zapisuję w Selly… ${n} z ${total}`; };
  const holder = $('wpResult'); holder.replaceChildren(el('section', { class: 'card bm-card' }, el('p', { id: 'wpRunning', role: 'status' }, `Zapisuję w Selly… 0 z ${total}`)));
  const r = await runChunks(items, 'payments:apply', prog);
  S.running = false;
  const doneIds = new Set(r.done.map(d => d.id));
  for (const x of items) if (doneIds.has(x.orderId)) { x.row.status = 'ok'; setChecked(x.row, false); x.row.tx.seen = { orderId: x.orderId, number: x.order.number, ms: Date.now() }; x.row.tx.pending = x.row.pending = null; }
  const byId = new Map(items.map(x => [x.orderId, x]));
  for (const k of r.skipped) if (byId.has(k.id)) afterSkip(byId.get(k.id), k);
  const gr = list => list.reduce((a, x) => a + Math.round(x.row.tx.amount * 100), 0);
  r.check = { planned: { n: items.length, gr: gr(items) }, confirmed: { n: items.filter(x => doneIds.has(x.orderId)).length, gr: gr(items.filter(x => doneIds.has(x.orderId))) } };
  for (const d of r.done) { const o = orderOf(d.id); if (o) o.paid = d.to; }
  S.result = { ...r, at: Date.now(), undone: null, items }; S.undone = false;
  rescore();
  paintReview();
  if (r.done.length) flash(null, 'Oznaczono ' + r.done.length + ' ' + plural(r.done.length, 'zamówienie', 'zamówienia', 'zamówień') + ' jako opłacone.');
}
function paintResult() {
  const box = $('wpResult'); if (!box || !S.result || S.running) return;
  const r = S.result, num = id => (orderOf(id) || (S.orders || []).find(o => o.id === id) || { number: '#' + id }).number;
  const REASON = { changed: 'kwota zapłacona została w międzyczasie zmieniona w Selly — nie ruszamy', already: 'w Selly jest już dokładnie taka kwota „zapłacono”, ale nie wiadomo, czy to ta wpłata — nic nie zapisano, sprawdź zamówienie', seen: 'ta wpłata jest już zaksięgowana (dziennik importów) — pominięto',
    recovered: 'poprzedni, przerwany zapis tej wpłaty jednak się udał — uzupełniono dziennik, kwoty nie dopisano drugi raz', busy: 'ta wpłata albo to zamówienie jest właśnie zapisywane w innej karcie lub przez inną osobę — spróbuj za 2 minuty',
    unsure: 'poprzedni zapis tej wpłaty został przerwany i nie wiadomo, czy się udał — sprawdź „zapłacono” w Selly' };
  const ck = r.check, lg = r.ledger || {};
  const lines = [...r.skipped.map(x => [num(x.id), 'pominięte: ' + (REASON[x.reason] || x.reason) + (x.reason === 'recovered' && x.paid != null ? ' (w Selly „zapłacono” ' + zl(x.paid) + ')' : '')]), ...r.failed.map(x => [num(x.id), 'błąd: ' + x.error])];
  const back = new Set(r.undone ? r.undone.done.map(d => d.id) : []);
  const nextOrders = r.done.filter(d => !back.has(d.id)).map(d => { const o = orderOf(d.id) || {}; return { id: d.id, number: o.number || d.id, statusId: o.statusId, order: o, to: d.to }; });
  // „Co dalej” (faktura, wysyłka, status „Opłacone”) tylko dla naprawdę opłaconych: bez anulowanych i bez wpłat częściowych
  const back2 = nextOrders.filter(o => o.order.cancelled || stateAfter(o.order, o.to) === 'over'), left = undoLeft(r);
  const next = dalejPanel(nextOrders.filter(o => !o.order.cancelled && stateAfter(o.order, o.to) !== 'partial'), { onStatus: (ids, sid) => { for (const id of ids) { const o = orderOf(id); if (o) o.statusId = sid; } } });
  box.replaceChildren(el('section', { class: 'card bm-card', id: 'wpSummary' }, el('h2', null, 'Podsumowanie'),
    el('p', { id: 'wpSummaryText' }, r.undone ? `Cofnięto ${r.undone.done.length} z ${r.done.length}.` : `Oznaczono ${r.done.length} ${plural(r.done.length, 'zamówienie', 'zamówienia', 'zamówień')} jako opłacone`
      + (r.skipped.length ? `, pominięto ${r.skipped.length}` : '') + (r.failed.length ? `, błędów: ${r.failed.length}` : '') + '.'),
    ck && !r.undone ? el('p', { class: 'notice ' + (ck.confirmed.n === ck.planned.n ? 'ok' : 'error'), id: 'wpCheckAfter', title: 'Suma kontrolna po zapisie: ile zaznaczonych wpłat Selly potwierdziło (odczyt kwoty „zapłacono” po zapisie).' },
      'Potwierdzone przez Selly: ' + ck.confirmed.n + ' z ' + ck.planned.n + ' (' + zlGr(ck.confirmed.gr) + ' z ' + zlGr(ck.planned.gr) + ').') : null,
    back2.length ? el('p', { class: 'notice info', id: 'wpToRefund', role: 'status' }, 'Do zwrotu klientowi (nadpłata albo zamówienie anulowane): ' + back2.slice(0, 5).map(o => o.number).join(', ') + (back2.length > 5 ? ' i ' + (back2.length - 5) + ' więcej' : '') + '. ', el('a', { href: '#/wplaty/zwroty', title: 'Lista zamówień, w których trzeba oddać klientowi pieniądze' }, 'Otwórz listę')) : null,
    lg.failed || lg.checkFailed ? el('p', { class: 'bm-warn', id: 'wpLedgerFail', title: 'Zapis w Selly się udał, ale wpis w dzienniku importów nie — przy kolejnym imporcie tego pliku te wpłaty nie zostaną rozpoznane jako zaksięgowane.' },
      lg.checkFailed ? 'Nie udało się sprawdzić dziennika importów przed zapisem.' : 'Zaksięgowano, ale nie zapisano w dzienniku importów: ' + lg.failed + '.') : null,
    (r.mismatch || []).length ? el('p', { class: 'bm-warn', id: 'wpMismatch', title: 'Kwota do zapłaty z tabeli różni się o > 1 gr od sumy odczytanej z zamówienia w Selly (pozycje + dostawa + dopłata za płatność − rabat).' },
      'W ' + r.mismatch.length + ' ' + plural(r.mismatch.length, 'zamówieniu', 'zamówieniach', 'zamówieniach') + ' kwota do zapłaty w Selly jest inna niż w tabeli: ' + r.mismatch.slice(0, 5).map(x => num(x.id) + ' (' + zl(x.panel) + ' → ' + zl(x.selly) + ')').join(', ') + (r.mismatch.length > 5 ? '…' : '') + '. Sprawdź, czy zamówienie jest naprawdę opłacone.') : null,
    lines.length ? el('div', { class: 'table-wrap bm-wrap' }, el('table', { id: 'wpProblems' }, el('thead', null, el('tr', null, el('th', null, 'Zamówienie'), el('th', null, 'Co się stało'))),
      el('tbody', null, ...lines.map(([a, b]) => el('tr', null, el('td', null, a), el('td', null, b)))))) : null,
    r.undone && (r.undone.skipped.length || r.undone.failed.length) ? el('p', { class: 'bm-warn', id: 'wpUndoWarn' }, `Nie cofnięto ${r.undone.skipped.length + r.undone.failed.length} (kwota zmieniona w międzyczasie albo błąd) — sprawdź w Selly.`) : null,
    left.length ? el('div', { class: 'bm-row' }, el('button', { type: 'button', class: 'secondary danger', write: 'wplaty', id: 'wpUndo', title: 'Przywraca poprzednią kwotę zapłaconą w tych zamówieniach (jeśli ktoś jej w międzyczasie nie zmienił). Status zamówienia sprawdź w Selly.', onclick: confirmUndo }, r.undone ? 'Cofnij pozostałe (' + left.length + ')' : 'Cofnij oznaczenie')) : null), next);
}
/** Co jeszcze można cofnąć: przed cofnięciem wszystko, potem tylko pozycje, w których cofnięcie się nie powiodło (błąd sieci / Selly). */
function undoLeft(r) { if (!r.undone) return r.done; const bad = new Set(r.undone.failed.map(d => d.id)); return r.done.filter(d => bad.has(d.id)); }
function confirmUndo() {
  const r = S.result, list = undoLeft(r), n = list.length;
  dialog({ id: 'wpUndoDlg', title: 'Cofnąć oznaczenie ' + n + ' ' + plural(n, 'zamówienia', 'zamówień', 'zamówień') + '?', okClass: 'danger',
    body: el('div', null, el('p', null, 'Przywrócimy kwotę zapłaconą sprzed importu. Zamówienia, w których ktoś zmienił kwotę po naszym zapisie, zostaną pominięte.'), el('p', { class: 'muted' }, 'Jeśli Selly automatycznie zmienił status zamówienia po opłaceniu, status trzeba przywrócić ręcznie.')),
    ok: 'Cofnij oznaczenie', onOk: async () => {
      S.running = true;
      const items = list.map(d => ({ orderId: d.id, from: d.to, to: d.from, h: d.h }));
      const u = await runChunks(items, 'payments:undo', () => {});
      S.running = false;
      const was = r.undone;
      r.undone = was ? { ...u, done: [...was.done, ...u.done], skipped: [...was.skipped, ...u.skipped] } : u;
      // tylko wiersze TEGO zapisu (to samo zamówienie mogło wcześniej dostać inną wpłatę); „already” = kwota sprzed importu już jest przywrócona
      const back = new Set([...u.done, ...u.skipped.filter(k => k.reason === 'already')].map(d => d.id)), txs = new Map(r.items.filter(x => back.has(x.orderId)).map(x => [x.row.tx, x.wasSeen]));
      // cofnięta powtórka: pierwsze księgowanie tej samej wpłaty nadal obowiązuje — wiersz wraca do „zaksięgowano”
      for (const [t, was] of txs) t.seen = was;
      for (const row of S.rows) if (txs.has(row.tx)) { row.status = ''; row.seen = txs.get(row.tx); setChecked(row, false); }
      for (const d of items) if (back.has(d.orderId)) { const o = orderOf(d.orderId); if (o) o.paid = d.to; }
      rescore();
      paintReview(); flash(null, 'Cofnięto ' + u.done.length + ' z ' + n + '.');
    } });
}

// ─── Historia importów (dziennik, zwijana) ──────────────────────────────
function historyCard() {
  const body = el('div', { id: 'wpHistBody' });
  const box = el('details', { class: 'card bm-card bm-opts', id: 'wpHistory' }, el('summary', { title: 'Wpłaty zaksięgowane importem w ostatnich 90 dniach: dzień, kto, ile wpłat i na jaką sumę (bez cofniętych). Z dziennika — bez treści wyciągów.' }, el('b', null, 'Historia importów')), body);
  box.addEventListener('toggle', async () => {
    if (!box.open) return;
    body.replaceChildren(loadingBox('Wczytuję historię importów…'));
    try {
      const r = await api('payments:history', { days: 90 });
      if (!r.rows.length) { body.replaceChildren(el('p', { class: 'muted', id: 'wpHistEmpty' }, 'Brak importów w ostatnich 90 dniach.')); return; }
      const th = (t, tip) => el('th', { title: tip || t }, tip ? el('span', { class: 'tip' }, t) : t);
      body.replaceChildren(el('div', { class: 'table-wrap bm-wrap' }, el('table', { id: 'wpHistTable' },
        el('thead', null, el('tr', null, th('Dzień'), th('Kto'), th('Wpłat', 'Liczba wpłat zaksięgowanych importem tego dnia przez tę osobę (z cofniętymi)'), th('Suma', 'Suma zaksięgowanych wpłat bez cofniętych'), th('Cofnięte', 'Ile z nich cofnięto przyciskiem „Cofnij oznaczenie”'))),
        el('tbody', null, ...r.rows.map(x => el('tr', null, el('td', null, x.day), el('td', null, x.who || '—'), el('td', { class: 'n' }, String(x.n)), el('td', { class: 'n' }, zlGr(x.gr)), el('td', { class: 'n' }, String(x.undone || 0))))))));
    } catch (e) { body.replaceChildren(el('p', { class: 'empty error' }, isUnavailable(e) ? 'Historia importów wymaga backendu Cloudflare — chwilowo niedostępny.' : 'Nie udało się wczytać historii: ' + e.message)); }
  });
  return box;
}

// ─── Moduł ──────────────────────────────────────────────────────────────
/** Wyjście z podstrony (#/wplaty/miesiac, #/wplaty/zwroty): zatrzymanie jej listy. */
function leaveSub() {
  const was = S.sub; if (!was) return;
  S.sub = null;
  if (was === 'miesiac') import('./wplatyMiesiac.js?v=56c844f7').then(m => { if (S.sub !== was) m.unmountMonth(); });
  else import('./wplatyZwroty.js?v=56c844f7').then(m => { if (S.sub !== was) m.unmountRefunds(); });
}
export default {
  id: 'wplaty',
  title: 'Import wpłat bankowych',
  routes: ['', 'miesiac', 'zwroty'],
  async mount(root, params) {
    S.query = params && params.query;
    const part = params && params.parts && params.parts[0];
    if (part !== S.sub) leaveSub();
    if (part === 'miesiac' || part === 'zwroty') {   // #/wplaty/miesiac — uzgodnienie miesiąca, #/wplaty/zwroty — do zwrotu klientowi (osobne pliki, wczytywane dopiero tu)
      S.root = null; S.sub = part; lv.stop();
      if (part === 'miesiac') { const m = await import('./wplatyMiesiac.js?v=56c844f7'); if (S.sub === part) m.mountMonth(root, S.query); }
      else { const m = await import('./wplatyZwroty.js?v=56c844f7'); if (S.sub === part) m.mountRefunds(root, S.query); }
      return;
    }
    if (S.root === root && root.firstChild) { if (S.rows.length && lv.node.isConnected) lv.mount(S.query); return; }
    S.root = root; S.days = Number(store(DKEY)) || 120;
    root.replaceChildren(pageToolbar({ title: 'Import wpłat bankowych', sub: 'Wczytaj wyciąg z banku (CSV) i oznacz zamówienia jako opłacone — dopasowanie po numerze, kwocie i nazwisku',
      actions: [el('a', { class: 'btn-secondary', id: 'wpRefundLink', href: '#/wplaty/zwroty', title: 'Nadpłaty i anulowane zamówienia z wpłatą — komu oddać pieniądze; odhaczanie zwrotów (bez zmiany „zapłacono” w Selly)' }, 'Do zwrotu klientowi'),
        el('a', { class: 'btn-secondary', id: 'wpMonthLink', href: '#/wplaty/miesiac', title: 'Porównaj wpływy z importu, zamówienia i faktury z jednego miesiąca — co się nie zgadza (tylko podgląd)' }, 'Uzgodnienie miesiąca')] }),
      fileCard(), rulesCard(), el('div', { id: 'wpReview' }), el('div', { id: 'wpResult' }), el('div', { id: 'wpRefunds' }), historyCard());
    if (S.parsed) { paintInfo(); paintReview(); refunds(); }
  },
  unmount() { S.seq++; lv.stop(); leaveSub(); },
};
