// Edycja produktów w siatce (#/produkty/siatka) — czysta logika bez DOM (testy: tests/unit/gridPaste.test.js):
// kolumny i ich walidacja, parsowanie schowka z Excela / Arkuszy Google (TSV z cudzysłowami), wklejanie bloku od zaznaczonej komórki,
// „Wypełnij w dół”, lista zmian do zapisu (bulk:preview / bulk:start z op.kind = 'grid').
// Kolumny = GRID_FIELDS z panel/worker/src/lib/bulkMath.js (serwer rozstrzyga; zgodności pilnuje test). Bez cen, VAT i nazwy (decyzja v1).

export const MAX_ROWS = 200;

/** Kolumny edytowalne. def = widoczna domyślnie; num = liczba (przecinek albo kropka); max = najdłuższy tekst. */
export const COLUMNS = [
  { key: 'ean', label: 'EAN', type: 'ean', def: true, max: 14, tip: 'Kod kreskowy EAN: same cyfry (8–14). Puste pole = usuń kod. Excel potrafi zamienić długi numer na zapis „5,9E+12” — taki kod zostanie odrzucony.' },
  { key: 'weight', label: 'Waga (kg)', type: 'num', def: true, tip: 'Waga paczki w kilogramach, np. 0,35 — z niej przewoźnicy liczą koszt wysyłki' },
  { key: 'length', label: 'Dł. (cm)', type: 'num', def: true, tip: 'Długość paczki w centymetrach' },
  { key: 'width', label: 'Szer. (cm)', type: 'num', def: true, tip: 'Szerokość paczki w centymetrach' },
  { key: 'height', label: 'Wys. (cm)', type: 'num', def: true, tip: 'Wysokość paczki w centymetrach' },
  { key: 'html_title', label: 'Tytuł SEO', type: 'text', def: false, max: 255, soft: 70, tip: 'Tytuł strony produktu w wynikach wyszukiwania (Google pokazuje ok. 60–70 znaków). Puste = Selly użyje nazwy.' },
  { key: 'html_description', label: 'Opis SEO', type: 'text', def: false, max: 500, soft: 160, tip: 'Krótki opis pod tytułem w wynikach wyszukiwania (Google pokazuje ok. 150–160 znaków)' },
];
export const COL = Object.fromEntries(COLUMNS.map(c => [c.key, c]));
export const FIELDS = COLUMNS.map(c => c.key);

/**
 * Tekst schowka → tablica wierszy komórek. Excel / Arkusze: komórki rozdziela tabulator, wiersze CRLF albo LF; komórka z tabulatorem,
 * nową linią albo cudzysłowem jest w cudzysłowie ("" = cudzysłów). Ostatni pusty wiersz (końcowy Enter) odpada.
 */
export function parseClipboard(text) {
  const s = String(text == null ? '' : text);
  const rows = [];
  let row = [], cell = '', i = 0, quoted = false, atStart = true;
  while (i < s.length) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i += 2; continue; } quoted = false; i++; continue; }
      cell += ch; i++; continue;
    }
    if (ch === '"' && atStart) { quoted = true; atStart = false; i++; continue; }
    if (ch === '\t') { row.push(cell); cell = ''; atStart = true; i++; continue; }
    if (ch === '\r' || ch === '\n') {
      row.push(cell); rows.push(row); row = []; cell = ''; atStart = true;
      i += ch === '\r' && s[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    cell += ch; atStart = false; i++;
  }
  if (cell !== '' || row.length || quoted) { row.push(cell); rows.push(row); }
  return rows;
}

/** Liczba z komórki: „1,5”, „1.5”, „1 250,5” (spacje tysięcy, także twarde) → 1.5 / 1250.5; puste → ''; zły zapis → NaN. */
export function parseNum(raw) {
  const s = String(raw == null ? '' : raw).replace(/[\s  ]/g, '');
  if (s === '') return '';
  if (!/^\d+([.,]\d+)?$/.test(s)) return NaN;
  return Number(s.replace(',', '.'));
}

/**
 * Wartość komórki po normalizacji + błąd (komunikat do tooltipu). → { value, error }.
 * value: liczba albo '' (num — puste = brak zmiany niemożliwe, więc błąd), tekst (ean, text).
 */
export function normalizeCell(key, raw) {
  const c = COL[key];
  if (!c) return { value: '', error: 'Tego pola nie można zmieniać w tabeli.' };
  if (c.type === 'num') {
    const n = parseNum(raw);
    if (n === '') return { value: '', error: 'Wpisz liczbę (0 = brak).' };
    if (Number.isNaN(n)) return { value: String(raw), error: 'To nie jest liczba — użyj cyfr, np. 0,35.' };
    if (n > 100000) return { value: n, error: 'Za duża wartość (maks. 100000).' };
    return { value: Math.round(n * 1000) / 1000, error: '' };
  }
  const s = String(raw == null ? '' : raw).replace(/\r?\n/g, ' ').trim();
  if (c.type === 'ean') {
    const d = s.replace(/[\s ]/g, '');
    if (/^\d+([.,]\d+)?e\+?\d+$/i.test(d)) return { value: s, error: 'Excel zapisał kod w notacji naukowej (np. 5,9E+12) i zgubił cyfry. Ustaw w Excelu format kolumny „Tekst” i skopiuj jeszcze raz.' };
    if (d && !/^\d{8,14}$/.test(d)) return { value: s, error: 'EAN to same cyfry (8–14).' };
    return { value: d, error: '' };
  }
  if (s.length > c.max) return { value: s, error: 'Za długi tekst: ' + s.length + ' znaków (maks. ' + c.max + ').' };
  return { value: s, error: '' };
}

/** Wartości równe w sensie zapisu (liczby z tolerancją 0,0005). */
export const sameValue = (key, a, b) => (COL[key] && COL[key].type === 'num'
  ? a !== '' && b !== '' && Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.0005
  : String(a == null ? '' : a) === String(b == null ? '' : b));

/** Tekst komórki do pokazania (liczby z przecinkiem). */
export const showValue = (key, v) => (COL[key] && COL[key].type === 'num' && typeof v === 'number' ? String(v).replace('.', ',') : String(v == null ? '' : v));

/**
 * Wklejenie bloku od komórki (row, col) w dół i w prawo. cols = klucze widocznych kolumn edytowalnych (kolejność ekranu), nRows = liczba wierszy siatki.
 * → { cells: [{ r, key, raw }], cutRows, cutCols, message } — nadmiar wierszy / kolumn obcinany z komunikatem.
 * Jedna komórka w schowku i zaznaczony zakres (sel: { r1, r2 }) = ta sama wartość do każdego wiersza zakresu (jak w Excelu).
 */
export function pasteBlock(matrix, { row, col, cols, nRows, sel }) {
  const out = { cells: [], cutRows: 0, cutCols: 0, message: '' };
  if (!matrix.length) return out;
  const one = matrix.length === 1 && matrix[0].length === 1;
  if (one && sel && sel.r2 > sel.r1) {
    for (let r = sel.r1; r <= sel.r2 && r < nRows; r++) out.cells.push({ r, key: cols[col], raw: matrix[0][0] });
    return out;
  }
  const width = Math.max(...matrix.map(r => r.length));
  const fitRows = Math.min(matrix.length, nRows - row), fitCols = Math.min(width, cols.length - col);
  out.cutRows = matrix.length - fitRows; out.cutCols = width - fitCols;
  for (let i = 0; i < fitRows; i++) for (let j = 0; j < fitCols; j++) {
    if (j >= matrix[i].length) continue;
    out.cells.push({ r: row + i, key: cols[col + j], raw: matrix[i][j] });
  }
  const parts = [];
  if (out.cutRows) parts.push(out.cutRows + ' ' + (out.cutRows === 1 ? 'wiersz' : out.cutRows < 5 ? 'wiersze' : 'wierszy') + ' poza tabelą');
  if (out.cutCols) parts.push(out.cutCols + ' ' + (out.cutCols === 1 ? 'kolumna' : out.cutCols < 5 ? 'kolumny' : 'kolumn') + ' poza edytowalnymi polami');
  if (parts.length) out.message = 'Pominięto: ' + parts.join(', ') + '. Wklejono od zaznaczonej komórki w dół i w prawo.';
  return out;
}

/** „Wypełnij w dół” (Ctrl+D): wartość pierwszego wiersza zaznaczenia do pozostałych. → [{ r, key, raw }]. */
export function fillDown(rows, key, r1, r2) {
  const out = [];
  if (!(r2 > r1) || !rows[r1]) return out;
  const v = rows[r1].cur[key];
  for (let r = r1 + 1; r <= r2 && r < rows.length; r++) out.push({ r, key, raw: showValue(key, v) });
  return out;
}

/**
 * Wiersz siatki: { id, name, orig: { pole: wartość z serwera }, cur: { pole: wartość bieżąca }, err: { pole: komunikat } }.
 * Ustawia komórkę z tekstu (wklejenie / wpisanie). → { prev, changed } (prev do Ctrl+Z).
 */
export function setCell(row, key, raw) {
  const prev = { cur: row.cur[key], err: row.err[key] || '' };
  const n = normalizeCell(key, raw);
  row.cur[key] = n.value;
  if (n.error) row.err[key] = n.error; else delete row.err[key];
  return { prev, changed: !sameValue(key, prev.cur, n.value) || prev.err !== (n.error || '') };
}

export const isDirty = (row, key) => !!row.err[key] || !sameValue(key, row.orig[key], row.cur[key]);

/** Podsumowanie: liczba zmienionych pól, produktów i błędnych komórek. */
export function summary(rows) {
  let fields = 0, products = 0, errors = 0;
  for (const r of rows) {
    let n = 0;
    for (const k of FIELDS) { if (r.err[k]) errors++; else if (!sameValue(k, r.orig[k], r.cur[k])) n++; }
    fields += n; if (n) products++;
  }
  return { fields, products, errors };
}

/** Zmiany do wysłania (op.rows dla bulk:preview / bulk:start): tylko zmienione, poprawne pola; base = wartość, którą siatka wczytała. */
export function changesOf(rows) {
  const out = [];
  for (const r of rows) {
    const fields = {}, base = {};
    for (const k of FIELDS) if (!r.err[k] && !sameValue(k, r.orig[k], r.cur[k])) { fields[k] = r.cur[k]; base[k] = r.orig[k]; }
    if (Object.keys(fields).length) out.push({ id: r.id, fields, base });
  }
  return out;
}

/** Wiersz siatki z odpowiedzi bulk:select (grid: true). */
export function rowFrom(p) {
  const orig = {};
  for (const c of COLUMNS) orig[c.key] = c.type === 'num' ? Math.round((Number(p[c.key]) || 0) * 1000) / 1000 : String(p[c.key] == null ? '' : p[c.key]);
  return { id: String(p.id), name: String(p.name || ''), code: String(p.code || ''), orig, cur: { ...orig }, err: {} };
}
