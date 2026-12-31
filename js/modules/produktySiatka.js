// Produkty → „Edytuj w tabeli” (#/produkty/siatka?…): edycja wielu produktów jak w arkuszu, z wklejaniem bloku z Excela.
// Przepływ: wczytanie (products:list z filtrami z adresu, ≤ 200 wierszy → bulk:select grid = bieżące wartości) → edycja (Enter / Tab / strzałki,
// Ctrl+V blok od zaznaczonej komórki, Ctrl+D wypełnij w dół, Ctrl+Z cofnij) → „Podgląd zmian” (bulk:preview, przed → po) → „Zapisz zmiany”
// (bulk:start + bulk:step: tempo, audyt, błędy per produkt) → „Cofnij tę partię” (bulk:undo, 7 dni). Logika bez DOM: lib/gridPaste.js.
// Pola: EAN, waga, wymiary (domyślnie) + tytuł i opis SEO („Kolumny ▾”). Ceny, VAT i nazwa celowo poza siatką (ryzyko pomyłki przy wklejaniu).
// Siatka to edytor, nie lista — świadome odstępstwo od core/listView.js (docs/list-view.md). Ładowana tylko na tej trasie (produkty.js → SUB).
// Treść z komórek i schowka trafia do DOM wyłącznie przez value / textContent (el()), nigdy jako HTML (pilnuje tests/sec/bulkGrid.test.js).
import { el, flash, plural, menuButton, loadingBox, emptyState, isUnavailable } from '../core/ui.js?v=e1beff35';
import { api } from '../core/client.js?v=e1beff35';
import { confirmDialog } from '../core/confirm.js?v=e1beff35';
import { addLeaveGuard } from '../core/router.js?v=e1beff35';
import { batchLabel } from './masowePartia.js?v=e1beff35';
import * as G from '../lib/gridPaste.js?v=e1beff35';

const WRITE = ['zmiana-danych'];
const STEP = 4;
const COLS_KEY = 'osa-grid-cols';
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Parametry listy produktów przenoszone w adresie (te same nazwy co products:list; link buduje produkty.js → gridHref); reszta adresu jest ignorowana
const Q = { q: 's', searchIn: 's', stock: 's', lowBelow: 'n', visible: 'b', photo: 'b', categoryId: 's', producerId: 's', whId: 's', location: 's',
  weightFrom: 'n', weightTo: 'n', qtyFrom: 'n', qtyTo: 'n', priceFrom: 'n', priceTo: 'n', promo: 's', availabilityId: 's', compare: 'b', stockWhId: 's', issue: 's', compl: 's', missing: 's', sort: 's', dir: 's' };
const SEO_HINT = /^seo|^html_/;

function paramsOf(query) {
  const out = {};
  for (const [k, t] of Object.entries(Q)) {
    const v = query && query.get ? query.get(k) : null;
    if (v == null || v === '') continue;
    if (t === 'b') { if (v === 'true' || v === 'false') out[k] = v === 'true'; } else if (t === 'n') { if (isFinite(Number(v))) out[k] = Number(v); } else out[k] = String(v).slice(0, 200);
  }
  return out;
}

let S = null;
addLeaveGuard(() => (S && S.root && S.root.isConnected && !S.busy && G.summary(S.rows).fields + G.summary(S.rows).errors > 0
  ? 'W tabeli są niezapisane zmiany. Opuścić ją i je odrzucić?' : null));

function storedCols() {
  try { const v = JSON.parse(localStorage.getItem(COLS_KEY) || 'null'); return Array.isArray(v) ? v.filter(k => G.COL[k]) : null; } catch (e) { return null; }
}

export function mount(box, o) {
  const st = { root: el('div', { class: 'card sg', id: 'sgRoot' }), rows: [], cols: [], undo: [], act: { r: 0, c: 0 }, sel: null, total: 0, batch: null, busy: false, runSeq: 0, msg: '', listHash: o.listHash || '#/produkty', query: o.query };
  S = st;
  box.replaceChildren(st.root);
  load(st);
  return {
    stop() { st.runSeq++; if (S === st) S = null; },
    update(n) { st.listHash = n.listHash || st.listHash; if (String(n.query) !== String(st.query)) { st.query = n.query; load(st); } },
  };
}

async function load(st) {
  st.root.replaceChildren(header(st), loadingBox('Wczytuję tabelę…', { variant: 'table', cols: 6, rows: 8 }));
  const params = paramsOf(st.query);
  st.cols = storedCols() || G.COLUMNS.filter(c => c.def).map(c => c.key);
  if (SEO_HINT.test(String(params.issue || params.missing || '')) || /^seo/.test(String(params.missing || ''))) for (const k of ['html_title', 'html_description']) if (!st.cols.includes(k)) st.cols.push(k);
  st.cols = G.FIELDS.filter(k => st.cols.includes(k));
  try {
    const list = await api('products:list', { ...params, page: 1, pageSize: G.MAX_ROWS });
    if (S !== st) return;
    st.total = list.total || 0;
    const ids = (list.rows || []).map(r => String(r.id));
    const data = ids.length ? await api('bulk:select', { ids, grid: true }) : { rows: [] };
    if (S !== st) return;
    st.rows = (data.rows || []).map(G.rowFrom);
    st.undo = []; st.sel = null; st.act = { r: 0, c: 0 };
    paint(st);
  } catch (e) {
    if (S !== st) return;
    st.root.replaceChildren(header(st), isUnavailable(e) ? emptyState({ text: 'Tabela jest teraz niedostępna.', hint: e.message })
      : el('div', { class: 'empty error', role: 'alert' }, 'Nie udało się wczytać produktów: ' + (e.message || 'błąd') + ' ', el('button', { type: 'button', class: 'secondary', onclick: () => load(st) }, 'Spróbuj ponownie')));
  }
}

function header(st) {
  const colsBtn = menuButton({ id: 'sgCols', label: 'Kolumny', cls: 'secondary', title: 'Które pola pokazać do edycji. Ceny, stawka VAT i nazwa są poza tabelą (zmienisz je w karcie produktu albo masowej zmianie) — przy wklejaniu z Excela łatwo o pomyłkę.',
    items: () => G.COLUMNS.map(c => ({ label: (st.cols.includes(c.key) ? '✓ ' : '   ') + c.label, title: c.tip, run: () => toggleCol(st, c.key) })) });
  return el('div', { class: 'page-toolbar sg-head' },
    el('div', { class: 'pt-title' }, el('h2', null, 'Edycja w tabeli'),
      el('div', { class: 'sub' }, 'Popraw EAN, wagę i wymiary wielu produktów naraz — wpisz albo wklej z Excela (Ctrl+V wkleja blok od zaznaczonej komórki). Nic nie zapisze się bez podglądu.')),
    el('div', { class: 'pt-actions' },
      el('a', { class: 'btn-secondary', id: 'sgBack', href: st.listHash || '#/produkty', title: 'Wróć do listy produktów (z tymi samymi filtrami)' }, '← Lista'),
      colsBtn));
}

function toggleCol(st, key) {
  const on = st.cols.includes(key);
  if (on && st.cols.length === 1) { flash('', 'Zostaw co najmniej jedną kolumnę do edycji.'); return; }
  st.cols = G.FIELDS.filter(k => (k === key ? !on : st.cols.includes(k)));
  try { localStorage.setItem(COLS_KEY, JSON.stringify(st.cols)); } catch (e) { /* bez pamięci przeglądarki */ }
  st.act.c = Math.min(st.act.c, st.cols.length - 1); st.sel = null;
  paint(st);
}

// ─── Rysowanie ─────────────────────────────────────────────────────────────

function paint(st) {
  const info = st.total > st.rows.length
    ? el('p', { class: 'notice warn', id: 'sgCut' }, 'Pokazano ' + st.rows.length + ' z ' + st.total + ' produktów (maks. ' + G.MAX_ROWS + ' naraz). Zawęź filtry na liście, żeby poprawić resztę.')
    : el('p', { class: 'muted small', id: 'sgInfo' }, st.rows.length + ' ' + plural(st.rows.length, 'produkt', 'produkty', 'produktów') + ' z bieżących filtrów listy. Enter / Tab / strzałki — następna komórka; Shift+strzałka — zaznacz w dół; Ctrl+D — wypełnij w dół; Ctrl+Z — cofnij.');
  if (!st.rows.length) {
    st.root.replaceChildren(header(st), emptyState({ id: 'sgEmpty', text: 'Brak produktów do edycji.', hint: 'Bieżące filtry listy nie pasują do żadnego produktu.', action: { href: st.listHash || '#/produkty', label: '← Wróć do listy' } }));
    return;
  }
  const thead = el('thead', null, el('tr', null,
    el('th', { class: 'n', title: 'Numer ID produktu w Selly' }, 'ID'),
    el('th', { title: 'Nazwa produktu (zmienisz ją w karcie produktu — kliknij, by otworzyć)' }, 'Produkt'),
    st.cols.map(k => { const c = G.COL[k]; return el('th', { class: (c.type === 'num' ? 'n ' : '') + 'tip', title: c.tip, 'data-k': k }, c.label); })));
  const tbody = el('tbody', null, st.rows.map((r, i) => el('tr', { 'data-id': r.id, 'data-r': String(i) },
    el('td', { class: 'n muted' }, r.id),
    el('td', { class: 'sg-name' }, el('a', { href: '#/produkty/' + encodeURIComponent(r.id), title: 'Otwórz kartę produktu' }, r.name || '(bez nazwy)')),
    st.cols.map((k, c) => cellTd(st, i, k, c)))));
  const table = el('table', { class: 'rich sg-table', id: 'sgTable' }, thead, tbody);
  table.addEventListener('keydown', ev => onKey(st, ev));
  table.addEventListener('paste', ev => onPaste(st, ev));
  table.addEventListener('focusin', ev => onFocus(st, ev));
  table.addEventListener('change', ev => onChange(st, ev));
  table.addEventListener('mousedown', ev => onShiftClick(st, ev));
  st.bar = el('div', { class: 'sg-bar', id: 'sgBar', role: 'region', 'aria-label': 'Zmiany w tabeli' });
  st.batchBox = el('div', { class: 'sg-batch', id: 'sgBatch', hidden: true });
  st.root.replaceChildren(header(st), info, el('div', { class: 'table-wrap sg-wrap' }, table), st.bar, st.batchBox);
  st.table = table;
  paintBar(st); paintBatch(st);
}

function cellTd(st, r, key, c) {
  const td = el('td', { class: 'sg-c' + (G.COL[key].type === 'num' ? ' n' : ''), 'data-k': key });
  const inp = el('input', { type: 'text', class: 'sg-in', 'data-r': String(r), 'data-c': String(c), 'aria-label': G.COL[key].label + ' — ' + st.rows[r].name,
    inputmode: G.COL[key].type === 'num' ? 'decimal' : G.COL[key].type === 'ean' ? 'numeric' : null, maxlength: G.COL[key].max ? String(G.COL[key].max + 50) : '20', autocomplete: 'off', spellcheck: 'false' });
  td.append(inp);
  if (G.COL[key].soft) td.append(el('small', { class: 'sg-cnt', 'aria-hidden': 'true' }));
  paintCell(st, r, key, td);
  return td;
}

function tdOf(st, r, key) { const c = st.cols.indexOf(key); return c < 0 || !st.table ? null : st.table.querySelector('tbody tr[data-r="' + r + '"] td.sg-c[data-k="' + key + '"]'); }

function paintCell(st, r, key, td0) {
  const td = td0 || tdOf(st, r, key);
  if (!td) return;
  const row = st.rows[r], c = G.COL[key], inp = td.firstChild;
  const v = G.showValue(key, row.cur[key]);
  if (inp.value !== v) inp.value = v;
  const bad = row.err[key] || '', dirty = !bad && !G.sameValue(key, row.orig[key], row.cur[key]);
  td.classList.toggle('sg-bad', !!bad); td.classList.toggle('sg-dirty', dirty);
  inp.setAttribute('aria-invalid', bad ? 'true' : 'false');
  td.title = bad ? bad : dirty ? 'Zmienione — było: ' + (G.showValue(key, row.orig[key]) || '(puste)') : '';
  if (c.soft) {
    const n = String(row.cur[key] || '').length, cnt = td.querySelector('.sg-cnt');
    cnt.textContent = n + '/' + c.soft;
    cnt.classList.toggle('sg-over', n > c.soft);
    if (!bad && !dirty) td.title = n + ' znaków (Google pokazuje ok. ' + c.soft + ')';
  }
}

function paintSel(st) {
  if (!st.table) return;
  for (const n of st.table.querySelectorAll('td.sg-sel')) n.classList.remove('sg-sel');
  if (!st.sel || st.sel.r2 <= st.sel.r1) return;
  const key = st.cols[st.sel.c];
  for (let r = st.sel.r1; r <= st.sel.r2; r++) { const td = tdOf(st, r, key); if (td) td.classList.add('sg-sel'); }
}

function paintBar(st) {
  if (!st.bar) return;
  const s = G.summary(st.rows), busy = st.busy || (st.batch && ['running', 'undoing', 'paused'].includes(st.batch.status));
  const text = s.fields ? 'Zmieniono ' + s.fields + ' ' + plural(s.fields, 'pole', 'pola', 'pól') + ' w ' + s.products + ' ' + plural(s.products, 'produkcie', 'produktach', 'produktach') : 'Brak zmian';
  st.bar.replaceChildren(
    el('span', { id: 'sgSum', role: 'status', class: 'sg-sum' }, text, s.errors ? el('span', { class: 'sg-errn', title: 'Komórki z błędem (czerwone) nie zostaną zapisane — najedź na komórkę, żeby zobaczyć, co poprawić' }, ' · błędne komórki: ' + s.errors) : ''),
    st.msg ? el('span', { class: 'sg-msg', id: 'sgMsg' }, st.msg) : null,
    el('span', { class: 'sg-bar-act' },
      el('button', { type: 'button', class: 'ghost', id: 'sgUndo', disabled: !st.undo.length || busy, onclick: () => undoLast(st), title: st.undo.length ? 'Cofnij ostatnią zmianę w tabeli (Ctrl+Z)' : 'Nie ma czego cofać' }, 'Cofnij'),
      el('button', { type: 'button', class: 'secondary', id: 'sgReset', disabled: !(s.fields + s.errors) || busy, onclick: () => resetAll(st), title: (s.fields + s.errors) ? 'Przywróć wszystkie komórki do wartości z Selly' : 'Brak zmian' }, 'Odrzuć zmiany'),
      el('button', { type: 'button', class: 'primary', id: 'sgPreview', write: WRITE, disabled: !s.fields || busy, onclick: () => preview(st),
        title: busy ? 'Trwa zapisywanie' : s.fields ? 'Pokaż każdą zmianę (przed → po) i zapisz w Selly' : 'Najpierw zmień coś w tabeli' }, 'Podgląd zmian…')));
}

// ─── Edycja ────────────────────────────────────────────────────────────────

function apply(st, cells) {
  const entry = [];
  for (const { r, key, raw } of cells) {
    if (!st.rows[r] || !G.COL[key]) continue;
    const { prev, changed } = G.setCell(st.rows[r], key, raw);
    if (changed) entry.push({ r, key, prev });
    paintCell(st, r, key);
  }
  if (entry.length) { st.undo.push(entry); if (st.undo.length > 100) st.undo.shift(); }
  st.msg = '';
  paintBar(st);
  return entry.length;
}

function undoLast(st) {
  const entry = st.undo.pop();
  if (!entry) return;
  for (const { r, key, prev } of entry.reverse()) {
    const row = st.rows[r];
    row.cur[key] = prev.cur;
    if (prev.err) row.err[key] = prev.err; else delete row.err[key];
    paintCell(st, r, key);
  }
  paintBar(st);
}

function resetAll(st) {
  confirmDialog({ id: 'sgResetDlg', title: 'Odrzucić zmiany w tabeli?', body: 'Wszystkie komórki wrócą do wartości z Selly. W Selly nic się nie zmieni.', confirmLabel: 'Odrzuć zmiany', focus: 'cancel' }).then(yes => {
    if (!yes) return;
    for (const row of st.rows) { row.cur = { ...row.orig }; row.err = {}; }
    st.undo = []; st.msg = '';
    paint(st);
  });
}

const inputAt = (st, r, c) => st.table && st.table.querySelector('input.sg-in[data-r="' + r + '"][data-c="' + c + '"]');
function moveTo(st, r, c, extend) {
  r = Math.max(0, Math.min(st.rows.length - 1, r)); c = Math.max(0, Math.min(st.cols.length - 1, c));
  if (extend) {
    const a = st.sel && st.sel.c === c ? st.sel.a : st.act.r;
    st.sel = { a, c, r1: Math.min(a, r), r2: Math.max(a, r) };
  } else st.sel = null;
  st.keepSel = !!extend;
  const inp = inputAt(st, r, c);
  if (inp) { inp.focus(); inp.select(); }
  st.act = { r, c };
  paintSel(st);
}

function onFocus(st, ev) {
  const t = ev.target;
  if (!t.classList || !t.classList.contains('sg-in')) return;
  const r = Number(t.dataset.r), c = Number(t.dataset.c);
  if (!st.keepSel) { st.sel = null; paintSel(st); }
  st.keepSel = false;
  st.act = { r, c };
}

function commitInput(st, t) {
  const r = Number(t.dataset.r), key = st.cols[Number(t.dataset.c)];
  if (!st.rows[r] || !key) return;
  if (t.value !== G.showValue(key, st.rows[r].cur[key])) apply(st, [{ r, key, raw: t.value }]);
}
function onChange(st, ev) { if (ev.target.classList && ev.target.classList.contains('sg-in')) commitInput(st, ev.target); }

function onKey(st, ev) {
  const t = ev.target;
  if (!t.classList || !t.classList.contains('sg-in')) return;
  const r = Number(t.dataset.r), c = Number(t.dataset.c), mod = ev.ctrlKey || ev.metaKey, key = st.cols[c];
  if (mod && (ev.key === 'z' || ev.key === 'Z') && !ev.shiftKey) {
    if (t.value === G.showValue(key, st.rows[r].cur[key])) { ev.preventDefault(); undoLast(st); }
    return;   // w trakcie pisania w komórce: zwykłe cofanie pola tekstowego
  }
  if (mod && (ev.key === 'd' || ev.key === 'D')) {
    ev.preventDefault();
    commitInput(st, t);
    const sel = st.sel && st.sel.c === c ? st.sel : null;
    if (!sel) { st.msg = 'Zaznacz komórki w dół (Shift+strzałka w dół albo Shift+klik), potem Ctrl+D.'; paintBar(st); return; }
    apply(st, G.fillDown(st.rows, key, sel.r1, sel.r2));
    paintSel(st);
    return;
  }
  if (ev.key === 'Escape') { t.value = G.showValue(key, st.rows[r].cur[key]); return; }
  if (ev.key === 'Enter') { ev.preventDefault(); commitInput(st, t); moveTo(st, r + (ev.shiftKey ? -1 : 1), c); return; }
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    ev.preventDefault(); commitInput(st, t);
    const d = ev.key === 'ArrowDown' ? 1 : -1;
    if (ev.shiftKey) { const a = st.sel && st.sel.c === c ? st.sel.a : r, far = st.sel && st.sel.c === c ? (st.sel.r1 === a ? st.sel.r2 : st.sel.r1) : r; extendTo(st, a, far + d, c); }
    else moveTo(st, r + d, c);
    return;
  }
  if (ev.key === 'ArrowLeft' && t.selectionStart === 0 && t.selectionEnd === 0 && c > 0) { ev.preventDefault(); commitInput(st, t); moveTo(st, r, c - 1); return; }
  if (ev.key === 'ArrowRight' && t.selectionStart === t.value.length && t.selectionEnd === t.value.length && c < st.cols.length - 1) { ev.preventDefault(); commitInput(st, t); moveTo(st, r, c + 1); }
}
function extendTo(st, a, to, c) {
  to = Math.max(0, Math.min(st.rows.length - 1, to));
  st.sel = { a, c, r1: Math.min(a, to), r2: Math.max(a, to) };
  st.keepSel = true;
  const inp = inputAt(st, to, c);
  if (inp) inp.focus();
  st.act = { r: to, c };
  paintSel(st);
}

function onShiftClick(st, ev) {
  const t = ev.target;
  if (!ev.shiftKey || !t.classList || !t.classList.contains('sg-in')) return;
  const r = Number(t.dataset.r), c = Number(t.dataset.c);
  if (c !== st.act.c) return;
  ev.preventDefault();
  extendTo(st, st.sel && st.sel.c === c ? st.sel.a : st.act.r, r, c);
}

function onPaste(st, ev) {
  const t = ev.target;
  if (!t.classList || !t.classList.contains('sg-in')) return;
  const text = ev.clipboardData ? ev.clipboardData.getData('text/plain') : '';
  const m = G.parseClipboard(text);
  if (!m.length) return;
  ev.preventDefault();
  const r = Number(t.dataset.r), c = Number(t.dataset.c);
  const sel = st.sel && st.sel.c === c ? st.sel : null;
  const res = G.pasteBlock(m, { row: sel ? sel.r1 : r, col: c, cols: st.cols, nRows: st.rows.length, sel });
  const n = apply(st, res.cells);
  st.msg = res.message || (res.cells.length > 1 ? 'Wklejono ' + res.cells.length + ' ' + plural(res.cells.length, 'komórkę', 'komórki', 'komórek') + (n < res.cells.length ? ' (' + (res.cells.length - n) + ' bez zmian)' : '') + '.' : '');
  paintBar(st);
}

// ─── Podgląd i zapis ───────────────────────────────────────────────────────

async function preview(st) {
  const active = document.activeElement;
  if (active && active.classList && active.classList.contains('sg-in')) commitInput(st, active);
  const rows = G.changesOf(st.rows);
  if (!rows.length) return;
  const op = { kind: 'grid', rows };
  let pv;
  try { pv = await api('bulk:preview', { op }); } catch (e) { st.msg = 'Podgląd się nie udał: ' + e.message; paintBar(st); return; }
  const ch = pv.rows.filter(x => x.changed), skip = pv.rows.filter(x => x.skip);
  const fmt = (k, v) => (G.COL[k] ? G.showValue(k, v) : String(v == null ? '' : v)) || '(puste)';
  const lines = [];
  for (const x of ch) for (const k of Object.keys(x.after)) lines.push(el('tr', { 'data-id': x.id },
    el('td', null, x.name || x.id), el('td', null, G.COL[k] ? G.COL[k].label : k), el('td', { class: 'sg-before' }, fmt(k, x.before[k])), el('td', { class: 'sg-after' }, fmt(k, x.after[k]))));
  const body = el('div', { class: 'sg-pv' },
    el('p', null, 'Zapiszemy w Selly ' + pv.counts.fields + ' ' + plural(pv.counts.fields, 'zmianę', 'zmiany', 'zmian') + ' w ' + ch.length + ' ' + plural(ch.length, 'produkcie', 'produktach', 'produktach') +
      ' — po kolei, ok. ' + Math.max(1, Math.ceil(ch.length / 60)) + ' min. Wartości sprzed zmiany zapamiętamy: przez 7 dni cofniesz całą partię jednym kliknięciem.'),
    skip.length ? el('div', { class: 'notice warn', id: 'sgSkipped' }, el('strong', null, 'Pominięte (' + skip.length + '): '), skip.slice(0, 10).map(x => (x.name || x.id) + ' — ' + x.skip).join('; ') + (skip.length > 10 ? '…' : '')) : null,
    el('div', { class: 'table-wrap sg-pv-wrap' }, el('table', { id: 'sgPvTable', class: 'rich' },
      el('thead', null, el('tr', null, el('th', { title: 'Produkt' }, 'Produkt'), el('th', { title: 'Zmieniane pole' }, 'Pole'), el('th', { title: 'Wartość teraz (kopia panelu)' }, 'Przed'), el('th', { title: 'Wartość po zapisie' }, 'Po'))),
      el('tbody', null, lines))));
  if (!ch.length) { confirmDialog({ id: 'sgPvDlg', title: 'Nic do zapisania', body, confirmLabel: 'Zamknij', cancelLabel: 'Wróć' }); return; }
  const yes = await confirmDialog({ id: 'sgPvDlg', title: 'Podgląd zmian: ' + ch.length + ' ' + plural(ch.length, 'produkt', 'produkty', 'produktów'), body, confirmLabel: 'Zapisz zmiany (' + pv.counts.fields + ')', write: WRITE, focus: 'cancel' });
  if (!yes || S !== st) return;
  try {
    const r = await api('bulk:start', { op, expect: ch.length, label: 'Edycja w tabeli' });
    st.batch = r.batch; st.perMin = r.perMin || 120; st.reqPer = r.reqPerItem || 2;
    paintBar(st); paintBatch(st); run(st, r.batch.id);
  } catch (e) { st.msg = e.message; paintBar(st); }
}

async function run(st, id) {
  if (st.busy) return;
  st.busy = true; const my = ++st.runSeq; st.err = '';
  paintBar(st);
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
  paintBatch(st);
  if (st.batch && st.batch.status === 'done') await afterDone(st);
  paintBar(st);
}

/** Po zakończonej partii: świeże wartości z kopii panelu dla zapisanych wierszy; wiersze z błędem zostają z wpisaną wartością. */
async function afterDone(st) {
  let problems = [];
  try { problems = (await api('bulk:get', { batchId: st.batch.id, only: 'problems' })).items || []; } catch (e) { /* lista problemów niedostępna */ }
  st.problems = problems;
  const bad = new Set(problems.map(p => String(p.id)));
  try {
    const ids = st.rows.map(r => r.id);
    const data = await api('bulk:select', { ids, grid: true });
    const fresh = new Map((data.rows || []).map(p => [String(p.id), G.rowFrom(p)]));
    st.rows = st.rows.map(r => (bad.has(r.id) || !fresh.has(r.id) ? r : fresh.get(r.id)));
    st.undo = [];
  } catch (e) { /* zostaje bieżący stan */ }
  paint(st);
}

function paintBatch(st) {
  const box = st.batchBox, b = st.batch;
  if (!box) return;
  if (!b) { box.hidden = true; box.replaceChildren(); return; }
  box.hidden = false;
  const undo = b.mode === 'undo', active = b.status === 'running' || b.status === 'undoing';
  const doneN = undo ? b.undone : b.ok + b.errors, total = undo ? b.undone + b.pending + b.errors : b.total;
  const pct = total ? Math.round(doneN / total * 100) : 100, finished = !active && b.status !== 'paused';
  const ctl = async action => { try { const r = await api(action, { batchId: b.id }); st.batch = r.batch; paintBatch(st); if (action === 'bulk:resume') run(st, b.id); } catch (e) { st.err = e.message; paintBatch(st); } };
  box.replaceChildren(
    el('div', { class: 'sg-prog' }, el('progress', { id: 'sgProgress', max: '100', value: String(pct), 'aria-label': 'Postęp zapisu' }), el('span', null, pct + '%')),
    el('p', { id: 'sgStatus', role: 'status' }, el('strong', null, batchLabel(b, st.busy)), ' · ' + (undo ? 'cofnięto ' + b.undone + ' z ' + total : 'zapisano ' + b.ok + ' z ' + b.total),
      b.errors ? el('span', { class: 'sg-errn' }, ' · problemy: ' + b.errors) : ''),
    b.note ? el('p', { class: 'notice warn' }, b.note) : null,
    st.err ? el('p', { class: 'notice error', id: 'sgErr' }, st.err) : null,
    finished && st.problems && st.problems.length ? el('ul', { id: 'sgProblems', class: 'sg-problems' }, st.problems.slice(0, 50).map(p => el('li', { 'data-id': p.id }, (p.name || p.id) + ' — ' +
      ({ skipped: 'niezapisany (zatrzymano)', unknown: 'nie wiadomo, czy się zapisał — „Cofnij” sprawdzi to w Selly', error: 'błąd: ' + p.error, undo_error: 'nie cofnięto: ' + p.error, conflict: 'pominięty: ' + p.error })[p.status] || p.status))) : null,
    el('div', { class: 'sg-row' },
      active && st.busy ? el('button', { type: 'button', class: 'secondary', id: 'sgPause', write: WRITE, onclick: () => ctl('bulk:pause'), title: 'Wstrzymaj — zapisane zmiany zostają, możesz wznowić' }, 'Wstrzymaj') : null,
      b.status === 'paused' || (active && !st.busy) ? el('button', { type: 'button', class: 'secondary', id: 'sgResume', write: WRITE, onclick: () => (active ? run(st, b.id) : ctl('bulk:resume')), title: 'Kontynuuj od miejsca przerwania' }, 'Wznów') : null,
      active || b.status === 'paused' ? el('button', { type: 'button', class: 'secondary', id: 'sgStop', write: WRITE, onclick: () => ctl('bulk:stop'), title: 'Przerwij — niezapisane produkty zostają bez zmian, zapisane możesz cofnąć' }, 'Zatrzymaj') : null,
      finished && (b.ok > 0 || b.unknown > 0) && b.mode === 'apply' ? el('button', { type: 'button', class: 'secondary', id: 'sgUndoBatch', write: WRITE, onclick: () => confirmUndo(st, b),
        title: 'Przywróć wartości sprzed tej partii (przez 7 dni). Produkty zmienione potem przez kogoś innego zostaną pominięte.' }, 'Cofnij tę partię') : null));
}

function confirmUndo(st, b) {
  confirmDialog({ id: 'sgUndoDlg', title: 'Cofnąć zmiany w ' + (b.ok + (b.unknown || 0)) + ' ' + plural(b.ok + (b.unknown || 0), 'produkcie', 'produktach', 'produktach') + '?', write: WRITE, focus: 'cancel',
    body: 'Przywrócimy wartości sprzed zapisu. Produkty, które w międzyczasie ktoś jeszcze zmienił, zostaną pominięte — nie nadpiszemy nowszych zmian.', confirmLabel: 'Cofnij zmiany (' + (b.ok + (b.unknown || 0)) + ')' }).then(async yes => {
    if (!yes || S !== st) return;
    try { const r = await api('bulk:undo', { batchId: b.id }); st.batch = r.batch; st.problems = null; paintBatch(st); run(st, b.id); } catch (e) { st.err = e.message; paintBatch(st); }
  });
}
