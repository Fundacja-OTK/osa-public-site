// Produkty → „Import z pliku” (#/produkty/import): zmiana wielu produktów z pliku CSV albo Excel (np. eksport z panelu po poprawkach w arkuszu).
// Przepływ (codzienny: wybór pliku + „Zapisz zmiany”): plik (czytany tylko w przeglądarce) → rozpoznanie kolumn (klucz: ID / kod / symbol / EAN; zaawansowane: przypisanie kolumn, separator,
// czyszczenie pustymi) → sprawdzenie, od razu gdy kolumny są pewne, inaczej „Sprawdź plik” (bulk:select csv = dopasowanie do kopii panelu, bez Selly;
// bulk:preview = ostrzeżenia serwera) → JEDEN podgląd na ekranie: przed → po, błędy, braki, uwagi, automat cen → „Zapisz zmiany” (bulk:start; okno tylko przy
// podejrzanych wartościach albo dużej partii) + bulk:step ( tempo ≤ limit, budżet Selly, opId, audyt,
// kontrola „przed” przy zapisie) → raport z „Ponów nieudane” i „Cofnij tę partię” (7 dni). Logika bez DOM: produktyImportLogic.js.
// Prawa: „Masowa zmiana danych” (zmiana-danych), kolumny cen dodatkowo „Masowa zmiana cen” — rozstrzyga serwer (modules/bulk.js).
// Treść z pliku trafia do DOM wyłącznie przez textContent (el()), nigdy jako HTML (pilnuje tests/sec/bulkCsv.test.js).
import { el, flash, plural, canWrite, downloadCsv } from '../core/ui.js?v=8393ab54';
import { api } from '../core/client.js?v=8393ab54';
import { confirmDialog } from '../core/confirm.js?v=8393ab54';
import { batchLabel, autoChoice, askBatch } from './masowePartia.js?v=8393ab54';
import { addLeaveGuard } from '../core/router.js?v=8393ab54';
import { readXlsx, isZip } from '../lib/xlsxRead.js?v=8393ab54';
import * as L from './produktyImportLogic.js?v=8393ab54';

const WRITE = ['zmiana-danych'];
const STEP = 4;
const SHOW = 300;   // wierszy podglądu na ekranie (reszta: filtr albo plik)
const sleep = ms => new Promise(r => setTimeout(r, ms));
const STATUS = { change: 'do zmiany', same: 'bez zmian', error: 'błąd w pliku', missing: 'nie znaleziono', ambiguous: 'niejednoznaczny' };
const STATUS_TIP = { change: 'Te produkty zmienimy po kliknięciu „Zapisz zmiany”', same: 'Wartości w pliku są takie same jak w sklepie — nic do zapisania',
  error: 'Wiersz ma nieprawidłową wartość — popraw plik; ten wiersz pominiemy w całości', missing: 'W sklepie nie ma produktu o tym kluczu — wiersz pominiemy',
  ambiguous: 'Ten klucz ma kilka produktów — nie zgadujemy; użyj kolumny ID' };

let S = null;
addLeaveGuard(() => (S && S.root && S.root.isConnected && S.busy ? 'Trwa zapisywanie zmian z pliku. Opuścić ekran? (zapis się zatrzyma — wznowisz go z listy partii w „Masowa zmiana danych”)' : null));

export function mount(box, o) {
  const st = { root: el('div', { class: 'card pi', id: 'piRoot' }), listHash: o.listHash || '#/produkty', file: null, bytes: null, parsed: null, m: null,
    opts: { separator: '', clearEmpty: false }, rows: null, pv: null, auto: 'keep', filter: 'change', only: null, batch: null, busy: false, runSeq: 0, problems: null, err: '' };
  S = st;
  box.replaceChildren(st.root);
  paint(st);
  return { stop() { st.runSeq++; if (S === st) S = null; } };
}

const $ = (st, id) => st.root.querySelector('#' + id);

function paint(st) {
  st.root.replaceChildren(
    el('div', { class: 'ord-detail-top' }, el('a', { href: st.listHash, class: 'btn-link', id: 'piBack', title: 'Wróć do listy produktów' }, '← Lista produktów'), el('span', { class: 'spacer' }),
      el('button', { type: 'button', class: 'secondary', id: 'piTemplate', title: 'Pobiera przykładowy plik CSV z nazwami kolumn, które panel rozpoznaje automatycznie. Możesz też użyć eksportu z listy produktów.',
        onclick: () => downloadCsv(L.templateMatrix(), 'produkty-wzor-importu', '') }, 'Pobierz wzór pliku')),
    el('div', { class: 'card-head' }, el('h2', { id: 'piTitle' }, 'Import produktów z pliku'),
      el('div', { class: 'sub pi-intro' }, 'Zmień wiele produktów naraz z pliku CSV albo Excel — np. pobierz eksport z listy produktów, popraw ceny w arkuszu i wczytaj tutaj. Od razu pokażemy, co się zmieni. Nic nie zapisze się, dopóki nie klikniesz „Zapisz zmiany”.')),
    fileStep(st),
    el('div', { id: 'piMapHost' }), el('div', { id: 'piCheckHost' }), el('div', { id: 'piBatch', class: 'pi-batch', hidden: true }));
}

// ─── Krok 1: plik ───────────────────────────────────────────────────────────
function fileStep(st) {
  const input = el('input', { type: 'file', id: 'piFile', accept: '.csv,.txt,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'aria-label': 'Plik z produktami',
    title: 'Plik CSV albo Excel (.xlsx) z wierszem nagłówków', onchange: () => { if (input.files[0]) loadFile(st, input.files[0]); } });
  const drop = el('div', { class: 'wp-drop', id: 'piDrop', title: 'Upuść tu plik albo kliknij „Wybierz plik”' }, el('div', null, 'Upuść plik CSV lub Excel tutaj albo'), input);
  ['dragover', 'dragenter'].forEach(t => drop.addEventListener(t, ev => { ev.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, ev => { ev.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', ev => { const f = ev.dataTransfer && ev.dataTransfer.files[0]; if (f) loadFile(st, f); });
  return el('div', null,
    el('p', { class: 'wp-privacy pi-intro', title: 'Plik jest czytany w pamięci tej karty przeglądarki. Do serwera panelu trafiają tylko klucze produktów (dopasowanie) i zmienione pola.' },
      'Plik zostaje w Twojej przeglądarce. Do sklepu trafią tylko zmienione pola, dopiero po „Zapisz zmiany”.'),
    drop,
    el('p', { class: 'muted small pi-intro' }, 'Pierwszy wiersz to nazwy kolumn. Produkty rozpoznajemy po kolumnie ID, kodzie producenta, symbolu albo EAN. Pusta komórka = bez zmian. Do ' + L.MAX_ROWS + ' wierszy w jednym imporcie.'),
    el('div', { id: 'piFileInfo', role: 'status' }));
}

async function loadFile(st, file) {
  const info = (text, bad) => $(st, 'piFileInfo').replaceChildren(el('p', { class: bad ? 'notice error' : 'muted' }, text));
  if (file.size > L.MAX_BYTES) { info('Plik jest za duży (maks. 5 MB). Podziel go na mniejsze części.', true); return; }
  st.file = file; st.opts = { separator: '', clearEmpty: false }; st.rows = null; st.only = null; st.batch = null; st.problems = null;
  try { st.bytes = new Uint8Array(await file.arrayBuffer()); } catch (e) { info('Nie udało się odczytać pliku.', true); return; }
  await parse(st);
}

async function parse(st) {
  try {
    if (isZip(st.bytes)) {
      const x = await readXlsx(st.bytes, { maxRows: L.MAX_ROWS + 50 });
      st.parsed = { ...L.fromMatrix(x.rows), encoding: 'Excel', separator: '' };
    } else st.parsed = L.parseProductsCsv(st.bytes, { separator: st.opts.separator });
  } catch (e) { $(st, 'piFileInfo').replaceChildren(el('p', { class: 'notice error' }, 'Nie udało się odczytać pliku — zapisz go jako CSV (UTF-8) albo .xlsx i spróbuj ponownie.')); return; }
  const p = st.parsed;
  if (S !== st) return;
  if (!p.headers.length || !p.rows.length) { $(st, 'piFileInfo').replaceChildren(el('p', { class: 'notice error' }, 'W pliku nie ma wierszy z danymi (pierwszy wiersz to nazwy kolumn).')); return; }
  st.m = L.autoMap(p.headers);
  st.root.classList.add('pi-loaded');   // po wczytaniu pliku objaśnienia znikają: podgląd i „Zapisz zmiany” mieszczą się na pierwszym ekranie
  $(st, 'piFileInfo').replaceChildren(el('p', { id: 'piDetected', title: p.encoding === 'Excel' ? 'Plik Excel' : 'Kodowanie ' + p.encoding + ', separator „' + (p.separator === '\t' ? 'tabulator' : p.separator) + '”' }, el('b', null, st.file.name), ' — ' + p.total + ' ' + plural(p.total, 'wiersz', 'wiersze', 'wierszy') + ' z danymi.'),
    p.truncated ? el('p', { class: 'notice warn', id: 'piTruncated' }, 'Plik ma ' + p.total + ' wierszy — wczytaliśmy pierwsze ' + L.MAX_ROWS + '. Resztę zaimportuj osobnym plikiem.') : null);
  paintMap(st);
  // kolumny rozpoznane bez wątpliwości → od razu podgląd (bez klikania „Sprawdź plik”); jednostki / odrzucone kolumny → najpierw decyzja człowieka
  const m = st.m, mapped = Object.entries(m.map).filter(([, k]) => k);
  if (m.by && m.keyCol >= 0 && mapped.length && !(m.rejected || []).length && !mapped.some(([i, k]) => L.unitProblem(p.headers[i], L.COL[k]))) await check(st);
}

// ─── Krok 2: kolumny ────────────────────────────────────────────────────────
function paintMap(st) {
  const p = st.parsed, m = st.m, host = $(st, 'piMapHost');
  const mapped = Object.entries(m.map).filter(([, k]) => k);
  const rejected = new Map((m.rejected || []).map(r => [r.i, r]));
  const ignored = p.headers.map((h, i) => [h, i]).filter(([, i]) => i !== m.keyCol && !m.map[i] && !rejected.has(i));
  // kolumna przypisana ręcznie mimo jednostki w nagłówku (np. „Cena (netto)”) — widoczne ostrzeżenie
  const unitWarn = mapped.map(([i, k]) => [i, L.unitProblem(p.headers[i], L.COL[k])]).filter(([, w]) => w);
  const keySel = el('select', { id: 'piKeyBy', 'aria-label': 'Po czym rozpoznać produkty', title: 'Kolumna, po której dopasujemy wiersz pliku do produktu w sklepie. Najpewniejsze jest ID (z eksportu panelu).',
    onchange: () => { const by = keySel.value; m.by = by; if (m.keyCol < 0) m.keyCol = 0; delete m.map[m.keyCol]; st.rows = null; paintMap(st); } },
  el('option', { value: '' }, '— wybierz —'), L.KEYS.map(k => el('option', { value: k.by, selected: m.by === k.by, title: k.tip }, k.label)));
  const colSel = el('select', { id: 'piKeyCol', 'aria-label': 'Kolumna klucza w pliku', title: 'Która kolumna pliku zawiera ten klucz',
    onchange: () => { m.keyCol = Number(colSel.value); delete m.map[m.keyCol]; st.rows = null; paintMap(st); } },
  el('option', { value: '-1' }, '— kolumna —'), p.headers.map((h, i) => el('option', { value: String(i), selected: i === m.keyCol }, h || 'kolumna ' + (i + 1))));
  const canPrice = canWrite(['zmiana-cen']);
  const priceCols = mapped.filter(([, k]) => L.COL[k].price);
  const mapRows = p.headers.map((h, i) => {
    if (i === m.keyCol) return null;
    const sel = el('select', { 'data-i': String(i), 'aria-label': 'Pole dla kolumny ' + (h || i + 1), title: 'Które pole produktu zmienia ta kolumna („— pomiń —” = kolumna nie jest importowana)',
      onchange: () => { if (sel.value) { for (const [j, k] of Object.entries(m.map)) if (k === sel.value) delete m.map[j]; m.map[i] = sel.value; } else delete m.map[i]; st.rows = null; paintMap(st); } },
    el('option', { value: '' }, '— pomiń —'), L.COLUMNS.map(c => el('option', { value: c.key, selected: m.map[i] === c.key, title: c.tip }, c.label + (c.price ? ' (cena)' : ''))));
    const sample = p.rows.slice(0, 3).map(r => String(r[i] || '').slice(0, 40)).filter(Boolean).join(' · ');
    return el('tr', null, el('td', null, h || 'kolumna ' + (i + 1)), el('td', null, sel), el('td', { class: 'muted small' }, sample));
  });
  const sep = el('select', { id: 'piSep', 'aria-label': 'Separator', title: 'Znak rozdzielający kolumny w pliku CSV (zwykle rozpoznajemy go sami)', disabled: p.encoding === 'Excel',
    onchange: () => { st.opts.separator = sep.value; parse(st); } },
  [['', 'rozpoznaj sam'], [';', 'średnik ;'], [',', 'przecinek ,'], ['\t', 'tabulator'], ['|', 'kreska |']].map(([v, t]) => el('option', { value: v, selected: st.opts.separator === v }, t)));
  const clear = el('input', { type: 'checkbox', id: 'piClear', checked: st.opts.clearEmpty, onchange: () => { st.opts.clearEmpty = clear.checked; if (st.rows) check(st); } });
  // klucz rozpoznany z nagłówków → wybór klucza schowany w „Zmień przypisanie kolumn”
  const sureKey = !!m.by && m.keyCol >= 0, keyBox = el('div', { class: 'pi-key' }, el('label', { for: 'piKeyBy' }, 'Rozpoznaj produkty po: '), keySel, ' ', el('label', { for: 'piKeyCol', class: 'muted' }, 'kolumna w pliku: '), colSel);
  host.replaceChildren(el('section', { class: 'pi-step', id: 'piMap' },
    el('h3', null, '1. Kolumny'),
    sureKey ? null : keyBox,
    el('p', { id: 'piMapped' }, sureKey ? ['Produkty rozpoznajemy po: ', el('b', null, (L.KEYS.find(k => k.by === m.by) || {}).label), '. '] : null, mapped.length ? [el('span', null, 'Zmienimy: '), el('b', null, mapped.map(([, k]) => L.COL[k].label).join(', ')), '.']
      : el('span', { class: 'notice warn' }, 'Nie rozpoznaliśmy kolumn do zmiany — przypisz je w „Przypisanie kolumn” poniżej.')),
    rejected.size ? el('p', { class: 'notice warn', id: 'piRejected', title: 'Nie zgadujemy przeliczeń netto → brutto ani jednostek. Przelicz w arkuszu albo przypisz kolumnę ręcznie w „Przypisanie kolumn”, jeśli wartości są już we właściwej jednostce.' },
      'Nie importujemy: ' + [...rejected.values()].map(r => '„' + r.header + '” (' + r.reason + ')').join('; ') + '.') : null,
    unitWarn.length ? el('p', { class: 'notice warn', id: 'piUnitWarn' }, 'Uwaga — sprawdź jednostki: ' + unitWarn.map(([i, w]) => '„' + p.headers[i] + '”: ' + w).join('; ') + '.') : null,
    ignored.length ? el('p', { class: 'muted small', id: 'piIgnored', title: 'Kolumny, których nie importujemy (np. kategoria, stan) — zostają bez zmian' }, 'Pominięte kolumny: ' + ignored.map(([h, i]) => h || 'kolumna ' + (i + 1)).join(', ') + '.') : null,
    priceCols.length && !canPrice ? el('p', { class: 'notice warn', id: 'piNoPrice' }, 'Plik zmienia ceny, a nie masz prawa „Masowa zmiana cen”. Ustaw kolumny cen na „— pomiń —” albo poproś administratora o to prawo.') : null,
    el('details', { class: 'pi-opts', id: 'piOpts' }, el('summary', { title: 'Ręczne przypisanie kolumn pliku do pól produktu, separator i czyszczenie pól' }, 'Zmień przypisanie kolumn'),
      sureKey ? keyBox : null,
      el('div', { class: 'table-wrap' }, el('table', { class: 'rich', id: 'piMapTable' },
        el('thead', null, el('tr', null, el('th', { title: 'Nazwa kolumny w pliku' }, 'Kolumna pliku'), el('th', { title: 'Które pole produktu zmienia ta kolumna' }, 'Pole produktu'), el('th', { title: 'Pierwsze wartości z pliku' }, 'Przykład'))),
        el('tbody', null, mapRows))),
      el('p', null, el('label', { for: 'piSep' }, 'Separator: '), sep),
      el('p', null, el('label', { title: 'Domyślnie pusta komórka = bez zmian. Po zaznaczeniu pusta komórka w kolumnie tekstowej (EAN, symbol, lokalizacja, SEO) usuwa wartość w sklepie. Nazwy i liczb to nie dotyczy.' },
        clear, ' Puste komórki czyszczą pola tekstowe'))),
    el('div', { class: 'pi-actions' }, el('button', { type: 'button', class: 'primary', id: 'piCheck', disabled: !m.by || m.keyCol < 0 || !mapped.length,
      title: !m.by || m.keyCol < 0 ? 'Najpierw wybierz, po czym rozpoznać produkty' : !mapped.length ? 'Przypisz co najmniej jedną kolumnę do zmiany' : 'Porównamy plik z produktami w sklepie — nic jeszcze nie zapisujemy',
      onclick: () => check(st) }, 'Sprawdź plik'))));
  if (!st.rows) $(st, 'piCheckHost').replaceChildren();
}

// ─── Krok 3: sprawdzenie i podgląd ─────────────────────────────────────────
async function check(st) {
  const host = $(st, 'piCheckHost');
  const { records, issues } = L.buildRecords(st.parsed, st.m, { ...st.opts, decimal: st.parsed.encoding === 'Excel' ? 'dot' : '' });   // Excel: liczby zawsze z kropką
  st.issues = issues;
  if (!records.length) { host.replaceChildren(el('p', { class: 'notice error', id: 'piNoRecords' }, issues.length ? issues[0].text : 'Brak wierszy do sprawdzenia.')); return; }
  host.replaceChildren(el('p', { class: 'muted', role: 'status' }, 'Sprawdzam ' + records.length + ' ' + plural(records.length, 'wiersz', 'wiersze', 'wierszy') + '…'));
  try {
    const match = await api('bulk:select', { csv: true, by: st.m.by, keys: records.map(r => r.key) });
    if (S !== st) return;
    st.rows = L.diffRecords(records, match);
    await serverPreview(st);
    if (S !== st) return;
    if (st.only) st.filter = 'change';
    const btn = $(st, 'piCheck'); if (btn) { btn.className = 'secondary'; btn.parentNode.hidden = true; }   // sprawdzone — wraca po zmianie kolumn (paintMap); jeden główny przycisk naraz: teraz „Zapisz zmiany”
    paintCheck(st);
    const sv = $(st, 'piSave'); if (sv && sv.getBoundingClientRect().bottom > innerHeight) sv.parentNode.scrollIntoView({ block: 'center' });
  } catch (e) { if (S === st) host.replaceChildren(el('p', { class: 'notice error', role: 'alert' }, 'Nie udało się sprawdzić pliku: ' + (e.message || 'błąd'))); }
}

/** Uwagi serwera do wierszy „do zmiany” (pominięcia, podejrzane wartości, automat cen) — ten sam podgląd na ekranie; odcisk (sig) trafia do bulk:start. */
async function serverPreview(st) {
  st.pv = null; st.auto = 'keep';
  const rows = L.opRows(st.rows, st.only);
  if (rows.length) st.pv = await api('bulk:preview', { op: { kind: 'csv', rows } });
}

function visibleRows(st) {
  const rows = st.only ? st.rows.filter(r => st.only.has(r.id)) : st.rows;
  if (st.filter === 'change') return rows.filter(r => r.status === 'change');
  if (st.filter === 'problems') return rows.filter(r => r.status === 'error' || r.status === 'missing' || r.status === 'ambiguous');
  return rows;
}

function paintCheck(st) {
  const host = $(st, 'piCheckHost');
  if (!st.rows) { host.replaceChildren(); return; }
  const base = st.only ? st.rows.filter(r => st.only.has(r.id)) : st.rows;
  const n = L.summarize(base), rows = visibleRows(st), pv = st.pv, info = new Map(((pv && pv.rows) || []).map(x => [String(x.id), x])), ready = pv ? pv.counts.changed : 0;
  const left = pv ? pv.rows.filter(x => x.skip) : [];
  const chip = (key, count) => el('li', { class: 'pi-n pi-' + key, title: STATUS_TIP[key] }, el('b', null, String(count)), ' ' + STATUS[key]);
  const filt = el('select', { id: 'piFilter', 'aria-label': 'Pokaż wiersze', title: 'Które wiersze podglądu pokazać', onchange: () => { st.filter = filt.value; paintCheck(st); } },
    [['change', 'Do zmiany'], ['problems', 'Problemy'], ['all', 'Wszystkie']].map(([v, t]) => el('option', { value: v, selected: st.filter === v }, t)));
  const fmt = (k, v) => L.showValue(k, v) || '(puste)';
  const body = rows.slice(0, SHOW).map(r => el('tr', { 'data-line': String(r.line), 'data-id': r.id || null, class: 'pi-row pi-' + r.status },
    el('td', { class: 'num' }, String(r.line)),
    el('td', null, r.id ? el('a', { href: '#/produkty/' + encodeURIComponent(r.id), title: 'Otwórz kartę produktu' }, r.name || r.id) : el('span', { class: 'muted' }, r.key)),
    el('td', null, r.status === 'change' ? el('ul', { class: 'pi-ch' }, r.changes.map(c => el('li', null, el('span', { class: 'muted' }, L.COL[c.key].label + ': '), el('s', { class: 'pi-before' }, fmt(c.key, c.before)), ' → ', el('b', { class: 'pi-after' }, fmt(c.key, c.after)))))
      : r.errors.length ? el('ul', { class: 'pi-ch' }, r.errors.map(([k, msg]) => el('li', { class: 'pi-err' }, L.COL[k].label + ': ' + msg))) : el('span', { class: 'muted' }, r.note || '—'),
    r.status === 'change' && r.hasVariants && r.changes.some(c => L.COL[c.key].price) ? el('div', { class: 'muted small' }, 'Produkt ma warianty — ich ceny zostają bez zmian.') : null,
    noteOf(info.get(String(r.id)))),
    info.get(String(r.id)) && info.get(String(r.id)).skip ? el('td', { title: 'Tego wiersza nie zapiszemy' }, 'pominięty') : el('td', { title: STATUS_TIP[r.status] }, STATUS[r.status])));
  const canSave = ready > 0 && !(n.prices && !canWrite(['zmiana-cen']));
  host.replaceChildren(el('section', { class: 'pi-step', id: 'piPreview' },
    el('h3', null, '2. Co się zmieni'),
    st.only ? el('p', { class: 'notice', id: 'piRetryInfo' }, 'Ponawiasz ' + st.only.size + ' ' + plural(st.only.size, 'produkt', 'produkty', 'produktów') + ', których nie udało się zapisać. Wartości „przed” są już świeże. ',
      el('button', { type: 'button', class: 'ghost', onclick: () => { st.only = null; serverPreview(st).then(() => { if (S === st) paintCheck(st); }, e => flash('', 'Nie udało się odświeżyć podglądu: ' + e.message)); } }, 'Pokaż cały plik')) : null,
    el('ul', { class: 'pi-sum', id: 'piSummary' }, chip('change', n.change), chip('same', n.same), n.error ? chip('error', n.error) : null, n.missing ? chip('missing', n.missing) : null, n.ambiguous ? chip('ambiguous', n.ambiguous) : null),
    st.issues && st.issues.length && !st.only ? el('details', { class: 'pi-issues', id: 'piIssues' }, el('summary', null, 'Pominięte wiersze pliku (' + st.issues.length + ') ▾'),
      el('ul', null, st.issues.slice(0, 50).map(i => el('li', null, 'Wiersz ' + i.line + ': ' + i.text)))) : null,
    left.length ? el('p', { class: 'notice warn', id: 'piPvSkipped' }, el('strong', null, 'Nie zapiszemy (' + left.length + '): '), left.slice(0, 10).map(x => (x.name || x.id) + ' — ' + x.skip).join('; ') + (left.length > 10 ? '…' : '')) : null,
    pv && pv.autoN ? autoChoice({ id: 'piPvAuto', canOff: canWrite('produkty'), n: pv.autoN, value: st.auto, onChange: v => { st.auto = v; } }) : null,
    // przycisk nad tabelą: widoczny bez przewijania także przy setkach wierszy
    el('div', { class: 'pi-actions' },
      el('button', { type: 'button', class: 'primary', id: 'piSave', write: WRITE, disabled: !canSave || st.busy,
        title: !ready ? 'Nic do zapisania' : !canSave ? 'Plik zmienia ceny — potrzebne prawo „Masowa zmiana cen”' : 'Zapisuje w Selly zmiany z tabeli poniżej; przez 7 dni możesz je cofnąć',
        onclick: () => save(st) }, 'Zapisz zmiany (' + ready + ')'),
      ready ? el('span', { class: 'muted small', id: 'piSaveHint' }, 'Ok. ' + Math.max(1, Math.ceil(ready / (pv.op && pv.op.prices ? 40 : 60))) + ' min' + (pv.op && pv.op.prices ? ', nowe ceny klienci zobaczą od razu' : '') + '. Przez 7 dni cofniesz całość jednym kliknięciem.') : null),
    el('div', { class: 'pi-bar' }, el('label', { for: 'piFilter' }, 'Pokaż: '), filt, el('span', { class: 'muted small' }, ' ' + rows.length + ' ' + plural(rows.length, 'wiersz', 'wiersze', 'wierszy') + (rows.length > SHOW ? ' (na ekranie pierwsze ' + SHOW + ')' : ''))),
    rows.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'rich', id: 'piTable' },
      el('thead', null, el('tr', null, el('th', { title: 'Numer wiersza w pliku (nagłówek = 1)' }, 'Wiersz'), el('th', { title: 'Produkt w sklepie (albo klucz z pliku, gdy nie znaleziono)' }, 'Produkt'),
        el('th', { title: 'Wartość teraz (przekreślona) → wartość z pliku' }, 'Zmiany'), el('th', { title: 'Co zrobimy z tym wierszem' }, 'Stan'))),
      el('tbody', null, body))) : el('p', { class: 'muted', id: 'piEmpty' }, st.filter === 'change' ? 'Nic do zmiany — wartości w pliku są takie same jak w sklepie.' : 'Brak wierszy.')));
}
/** Uwaga serwera pod zmianami wiersza: powód pominięcia albo podejrzana wartość (o wariantach i automacie mówią osobne zdania). */
function noteOf(x) {
  if (!x) return null;
  const t = x.skip ? 'Nie zapiszemy: ' + x.skip : oddText(x);
  return t ? el('div', { class: x.skip ? 'pi-err' : 'pi-odd' }, t) : null;
}
const oddText = x => String(x.warn || '').split('; ').filter(t => !/wariant|automatyczne ceny okresów/.test(t)).join('; ');

// ─── Krok 4: zapis partią ──────────────────────────────────────────────────
async function save(st) {
  const rows = L.opRows(st.rows, st.only);
  if (!rows.length) return;
  const op = { kind: 'csv', rows }, pv = st.pv;
  if (!pv || !pv.counts.changed) return;
  const ch = pv.rows.filter(x => x.changed), odd = ch.filter(x => x.risk);
  if (!await askBatch({ id: 'piPvDlg', n: ch.length, odd: odd.map(x => (x.name || x.id) + ' — ' + oddText(x)), write: WRITE }) || S !== st) return;
  try {
    const r = await api('bulk:start', { op, expect: ch.length, sig: pv.sig, ...(pv.counts.risky ? { riskOk: pv.counts.risky } : {}), ...(pv.autoN ? { auto: st.auto } : {}), label: (st.only ? 'Import z pliku — ponowienie: ' : 'Import z pliku: ') + String(st.file ? st.file.name : '').slice(0, 80) });
    st.batch = r.batch; st.perMin = r.perMin || 120; st.reqPer = r.reqPerItem || 2; st.problems = null; st.err = '';
    paintBatch(st); run(st, r.batch.id);
  } catch (e) { flash('', e.message, 'error'); if (e.code === 409 && S === st) check(st); }   // dane zmieniły się od podglądu → świeży podgląd na ekranie
}

async function run(st, id) {
  if (st.busy) return;
  st.busy = true; const my = ++st.runSeq; st.err = '';
  const btn = $(st, 'piSave'); if (btn) btn.disabled = true;
  try {
    while (S === st && my === st.runSeq) {
      const r = await api('bulk:step', { batchId: id, n: STEP });
      st.batch = r.batch; paintBatch(st);
      if (r.batch.status !== 'running' && r.batch.status !== 'undoing') break;
      const pace = r.wait || Math.round(r.processed * (st.reqPer || 2) * 60000 / (st.perMin || 120));
      if (pace) await sleep(pace);
    }
  } catch (e) { st.err = e.message; }
  st.busy = false;
  if (S !== st) return;
  if (st.batch && ['done', 'stopped', 'paused'].includes(st.batch.status)) {
    try { st.problems = (await api('bulk:get', { batchId: st.batch.id, only: 'problems' })).items || []; } catch (e) { st.problems = null; }
  }
  if (S === st) paintBatch(st);
}

const PROBLEM_TXT = p => ({ skipped: p.error || 'niezapisany (zatrzymano)', unknown: 'nie wiadomo, czy się zapisał — „Cofnij” sprawdzi to w Selly', error: 'błąd: ' + p.error, undo_error: 'nie cofnięto: ' + p.error, conflict: 'pominięty: ' + p.error })[p.status] || p.status;

function paintBatch(st) {
  const box = $(st, 'piBatch'), b = st.batch;
  if (!box) return;
  if (!b) { box.hidden = true; box.replaceChildren(); return; }
  box.hidden = false;
  const undo = b.mode === 'undo', active = b.status === 'running' || b.status === 'undoing';
  const doneN = undo ? b.undone : b.ok + b.errors, total = undo ? b.undone + b.pending + b.errors : b.total;
  const pct = total ? Math.round(doneN / total * 100) : 100, finished = !active && b.status !== 'paused';
  const ctl = async action => { try { const r = await api(action, { batchId: b.id }); st.batch = r.batch; paintBatch(st); if (action === 'bulk:resume') run(st, b.id); } catch (e) { st.err = e.message; paintBatch(st); } };
  const failed = (st.problems || []).filter(p => p.status === 'error' || p.status === 'conflict' || p.status === 'skipped').map(p => String(p.id));
  box.replaceChildren(el('section', { class: 'pi-step' },
    el('h3', null, '3. Zapis'),
    el('div', { class: 'sg-prog' }, el('progress', { id: 'piProgress', max: '100', value: String(pct), 'aria-label': 'Postęp zapisu' }), el('span', null, pct + '%')),
    el('p', { id: 'piStatus', role: 'status' }, el('strong', null, batchLabel(b, st.busy)), ' · ' + (undo ? 'cofnięto ' + b.undone + ' z ' + total : 'zapisano ' + b.ok + ' z ' + b.total),
      b.errors ? el('span', { class: 'pi-errn' }, ' · problemy: ' + b.errors) : ''),
    b.note ? el('p', { class: 'notice warn' }, b.note) : null,
    st.err ? el('p', { class: 'notice error', id: 'piErr' }, st.err) : null,
    finished && st.problems && st.problems.length ? el('ul', { id: 'piProblems', class: 'sg-problems' }, st.problems.slice(0, 50).map(p => el('li', { 'data-id': p.id }, (p.name || p.id) + ' — ' + PROBLEM_TXT(p)))) : null,
    finished && b.mode === 'apply' && !(st.problems && st.problems.length) && b.ok ? el('p', { class: 'notice ok', id: 'piDone' }, 'Zapisano wszystkie zmiany z pliku.') : null,
    el('div', { class: 'sg-row' },
      active && st.busy ? el('button', { type: 'button', class: 'secondary', id: 'piPause', write: WRITE, onclick: () => ctl('bulk:pause'), title: 'Wstrzymaj — zapisane zmiany zostają, możesz wznowić' }, 'Wstrzymaj') : null,
      b.status === 'paused' || (active && !st.busy) ? el('button', { type: 'button', class: 'secondary', id: 'piResume', write: WRITE, onclick: () => (active ? run(st, b.id) : ctl('bulk:resume')), title: 'Kontynuuj od miejsca przerwania' }, 'Wznów') : null,
      active || b.status === 'paused' ? el('button', { type: 'button', class: 'secondary', id: 'piStop', write: WRITE, onclick: () => ctl('bulk:stop'), title: 'Przerwij — niezapisane produkty zostają bez zmian, zapisane możesz cofnąć' }, 'Zatrzymaj') : null,
      finished && b.mode === 'apply' && failed.length && st.rows ? el('button', { type: 'button', class: 'secondary', id: 'piRetry', write: WRITE, onclick: () => retryFailed(st, failed),
        title: 'Sprawdzimy jeszcze raz tylko produkty, których nie udało się zapisać (ze świeżymi wartościami „przed”), i pokażemy podgląd przed zapisem' }, 'Ponów nieudane (' + failed.length + ')') : null,
      finished && (b.ok > 0 || b.unknown > 0) && b.mode === 'apply' ? el('button', { type: 'button', class: 'secondary', id: 'piUndo', write: WRITE, onclick: () => confirmUndo(st, b),
        title: 'Przywróć wartości sprzed tej partii (przez 7 dni). Produkty zmienione potem przez kogoś innego zostaną pominięte.' }, 'Cofnij tę partię') : null)));
}

async function retryFailed(st, ids) {
  st.only = new Set(ids);
  st.batch = null; st.problems = null; paintBatch(st);
  await check(st);
  const pv = $(st, 'piPreview');
  if (pv && pv.scrollIntoView) pv.scrollIntoView({ block: 'start' });
}

function confirmUndo(st, b) {
  confirmDialog({ id: 'piUndoDlg', title: 'Cofnąć zmiany w ' + (b.ok + (b.unknown || 0)) + ' ' + plural(b.ok + (b.unknown || 0), 'produkcie', 'produktach', 'produktach') + '?', write: WRITE, focus: 'cancel',
    body: 'Przywrócimy wartości sprzed importu. Produkty, które w międzyczasie ktoś jeszcze zmienił, zostaną pominięte — nie nadpiszemy nowszych zmian.', confirmLabel: 'Cofnij zmiany (' + (b.ok + (b.unknown || 0)) + ')' }).then(async yes => {
    if (!yes || S !== st) return;
    try { const r = await api('bulk:undo', { batchId: b.id }); st.batch = r.batch; st.problems = null; paintBatch(st); run(st, b.id); } catch (e) { st.err = e.message; paintBatch(st); }
  });
}
