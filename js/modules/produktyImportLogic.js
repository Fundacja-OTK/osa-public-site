// Import produktów z pliku CSV / Excel (#/produkty/import) — czysta logika (bez DOM i bez sieci; działa w przeglądarce i w Node).
// Plik czyta wyłącznie przeglądarka; do serwera trafiają: klucze dopasowania (bulk:select csv — odczyt kopii panelu, bez Selly), a po potwierdzeniu
// tylko zmienione, sprawdzone pola (bulk:preview / bulk:start z op.kind = 'csv'). Serwer i tak sprawdza wszystko od nowa (lib/csvImport.js w Workerze).
// Parser CSV, kodowanie i nagłówki: wspólne z importem wpłat (wplatyCsv.js); Excel: lib/xlsxRead.js. Kolumny = CSV_SPEC z Workera (pilnuje test).
// Zasada bezpieczeństwa: pusta komórka = „bez zmian” (domyślnie), nieznane kolumny są pomijane (nie wysyłane), wartości tylko jako tekst / liczba.
import { decodeBytes, detectSeparator, parseCsv, normHeader } from './wplatyCsv.js?v=56c844f7';

export const MAX_ROWS = 1000;                 // = CSV_MAX_ROWS w Workerze; większy plik — podziel
export const MAX_BYTES = 5 * 1024 * 1024;
export const PREVIEW_CHUNK = 1000;            // bulk:preview / bulk:select przyjmują do 1000 wierszy naraz

const H = s => normHeader(s).replace(/\([^)]*\)/g, ' ').replace(/[–—\-_:.*]/g, ' ').replace(/\s+/g, ' ').trim();
// Jednostki dopuszczalne w nawiasach nagłówka (np. eksport panelu: „Cena (zł)”, „Waga (kg)”); inne = kolumna odrzucona z powodem (nie zgadujemy przeliczenia)
const UNITS = { money: ['zl', 'pln', 'brutto', 'zl brutto', 'brutto zl', 'pln brutto', 'brutto pln'], weight: ['kg'], dim: ['cm'] };
const unitKind = c => (c.type === 'money' ? 'money' : c.key === 'weight' ? 'weight' : ['length', 'width', 'height'].includes(c.key) ? 'dim' : '');
const UNIT_HINT = { money: 'panel przyjmuje ceny brutto w zł', weight: 'panel przyjmuje wagę w kg', dim: 'panel przyjmuje wymiary w cm' };
/** Powód odrzucenia nagłówka dla kolumny c (np. „Cena (netto)”, „Waga (g)”, „Cena netto”) albo ''. */
export function unitProblem(header, c) {
  const n = normHeader(header);
  const kind = unitKind(c);
  const parens = [...n.matchAll(/\(([^)]*)\)/g)].map(m => m[1].replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const bad = parens.find(u => !(kind && UNITS[kind].includes(u)));
  if (bad !== undefined) return 'nieznana jednostka „' + bad + '”' + (kind ? ' — ' + UNIT_HINT[kind] : '');
  if (kind === 'money' && /\bnetto\b|\beur\b|\busd\b/.test(n)) return 'cena netto albo w innej walucie — ' + UNIT_HINT.money;
  return '';
}

/** Kolumny klucza (po czym rozpoznajemy produkt). by = parametr bulk:select. */
export const KEYS = [
  { by: 'id', label: 'ID produktu', names: ['id', 'id produktu', 'product id', 'nr produktu', 'numer produktu', 'identyfikator'], tip: 'Numer produktu w Selly (kolumna „ID” w eksporcie z panelu) — najpewniejszy sposób dopasowania' },
  { by: 'code', label: 'Kod producenta', names: ['kod', 'kod producenta', 'product code', 'kod produktu', 'code'], tip: 'Kod producenta z karty produktu (wielkość liter bez znaczenia)' },
  { by: 'symbol', label: 'Symbol', names: ['symbol', 'product symbol', 'sku'], tip: 'Symbol produktu z karty produktu' },
  { by: 'ean', label: 'EAN', names: ['ean', 'kod ean', 'kod kreskowy', 'gtin', 'ean13'], tip: 'Kod kreskowy EAN (8–14 cyfr)' },
];
export const KEY = Object.fromEntries(KEYS.map(k => [k.by, k]));
const KEY_FIELD = { code: 'product_code', symbol: 'product_symbol', ean: 'ean' };   // kolumna klucza nie jest jednocześnie zmieniana

/**
 * Kolumny, które import może zmienić (klucz = pole produktu Selly). type: str | ean | num | money | flag | int; price = kolumna cen (prawo „Masowa zmiana cen”);
 * basic = widoczne w prostym widoku mapowania (reszta w „Więcej kolumn”). names = nagłówki rozpoznawane automatycznie (po H()).
 */
export const COLUMNS = [
  { key: 'name', label: 'Nazwa', type: 'str', max: 500, min: 1, basic: 1, names: ['nazwa', 'nazwa produktu', 'name', 'product name', 'tytul'], tip: 'Nazwa produktu w sklepie' },
  { key: 'price', label: 'Cena', type: 'money', min: 0.01, price: 1, basic: 1, names: ['cena', 'cena brutto', 'cena detaliczna', 'price', 'cena sprzedazy', 'cena netto', 'cena brutto pln', 'cena brutto zl'], tip: 'Cena detaliczna brutto, np. 12,50' },
  { key: 'previous_price', label: 'Cena poprzednia', type: 'money', price: 1, names: ['cena poprzednia', 'stara cena', 'cena przed obnizka', 'previous price', 'cena przekreslona'], tip: 'Cena przekreślona (przed obniżką); 0 = brak' },
  { key: 'price_purchase', label: 'Cena zakupu', type: 'money', price: 1, names: ['cena zakupu', 'price purchase', 'koszt zakupu'], tip: 'Cena zakupu (do liczenia marży); klient jej nie widzi' },
  { key: 'discount_price_level_1', label: 'Cena – poziom 1', type: 'money', price: 1, names: ['cena poziom 1', 'cena hurtowa 1', 'discount price level 1', 'poziom 1'], tip: 'Cena dla klientów hurtowych poziomu 1; 0 = liczona z rabatu' },
  { key: 'discount_price_level_2', label: 'Cena – poziom 2', type: 'money', price: 1, names: ['cena poziom 2', 'cena hurtowa 2', 'discount price level 2', 'poziom 2'], tip: 'Cena dla klientów hurtowych poziomu 2' },
  { key: 'discount_price_level_3', label: 'Cena – poziom 3', type: 'money', price: 1, names: ['cena poziom 3', 'cena hurtowa 3', 'discount price level 3', 'poziom 3'], tip: 'Cena dla klientów hurtowych poziomu 3' },
  { key: 'discount_group_id', label: 'Grupa rabatowa (numer)', type: 'int', price: 1, names: ['grupa rabatowa', 'id grupy rabatowej', 'nr grupy rabatowej', 'discount group id', 'grupa rabatowa id'], tip: 'Numer grupy rabatowej z ekranu „Grupy rabatowe” (kolumna ID); 0 = bez grupy. Tak przypiszesz wiele produktów do grup jednym plikiem.' },
  { key: 'visible', label: 'Widoczny', type: 'flag', basic: 1, names: ['widoczny', 'widocznosc', 'visible', 'aktywny', 'widoczny w sklepie'], tip: 'Czy produkt jest widoczny w sklepie: tak / nie (albo 1 / 0)' },
  { key: 'product_code', label: 'Kod producenta', type: 'str', max: 100, noAuto: 1, names: ['kod', 'kod producenta', 'product code', 'kod produktu', 'code'], tip: 'Kod producenta (gdy produkty rozpoznajesz po innej kolumnie). Nie wybieramy go sami: eksport z panelu ma kody wielkimi literami.' },
  { key: 'product_symbol', label: 'Symbol', type: 'str', max: 100, names: ['symbol', 'product symbol', 'sku'], tip: 'Symbol produktu' },
  { key: 'ean', label: 'EAN', type: 'ean', basic: 1, names: ['ean', 'kod ean', 'kod kreskowy', 'gtin', 'ean13'], tip: 'Kod kreskowy: same cyfry (8–14). Excel potrafi zamienić długi numer na „5,9E+12” — taki kod odrzucimy.' },
  { key: 'warehouse_localisation', label: 'Lokalizacja w magazynie', type: 'str', max: 100, basic: 1, names: ['lokalizacja', 'lokalizacja magazynowa', 'lokalizacja w magazynie', 'warehouse localisation', 'polka', 'miejsce'], tip: 'Miejsce na półce, np. A-03' },
  { key: 'weight', label: 'Waga (kg)', type: 'num', basic: 1, names: ['waga', 'weight', 'waga kg', 'waga paczki'], tip: 'Waga paczki w kilogramach, np. 0,35' },
  { key: 'length', label: 'Długość (cm)', type: 'num', basic: 1, names: ['dlugosc', 'length'], tip: 'Długość paczki w centymetrach' },
  { key: 'width', label: 'Szerokość (cm)', type: 'num', basic: 1, names: ['szerokosc', 'width'], tip: 'Szerokość paczki w centymetrach' },
  { key: 'height', label: 'Wysokość (cm)', type: 'num', basic: 1, names: ['wysokosc', 'height'], tip: 'Wysokość paczki w centymetrach' },
  { key: 'html_title', label: 'Tytuł SEO', type: 'str', max: 255, names: ['tytul seo', 'html title', 'meta title', 'seo title'], tip: 'Tytuł strony produktu w wynikach wyszukiwania' },
  { key: 'html_description', label: 'Opis SEO', type: 'str', max: 500, names: ['opis seo', 'html description', 'meta description', 'seo description'], tip: 'Krótki opis w wynikach wyszukiwania' },
];
export const COL = Object.fromEntries(COLUMNS.map(c => [c.key, c]));
export const FIELDS = COLUMNS.map(c => c.key);
export const PRICE_FIELDS = COLUMNS.filter(c => c.price).map(c => c.key);
const NUMERIC = t => t === 'num' || t === 'money' || t === 'flag' || t === 'int';

// ─── Plik → tabela ──────────────────────────────────────────────────────────

/**
 * Tekst / bajty CSV → { encoding, separator, headers, rows, total, truncated }. Pierwszy niepusty wiersz = nagłówki (import zawsze ich wymaga:
 * bez nich nie wiadomo, która kolumna co znaczy). opts.separator — wymuś separator.
 */
export function parseProductsCsv(bytes, opts = {}) {
  const { text, encoding } = decodeBytes(bytes);
  const separator = opts.separator || detectSeparator(text);
  return fromMatrix(parseCsv(text, separator), { encoding, separator });
}
/** Macierz komórek (CSV albo arkusz Excela) → { headers, rows, total, truncated } (puste wiersze pominięte, nadmiar ponad MAX_ROWS ucięty). */
export function fromMatrix(matrix, extra = {}) {
  const all = (matrix || []).filter(r => Array.isArray(r) && r.some(c => String(c == null ? '' : c).trim() !== ''));
  if (!all.length) return { ...extra, headers: [], rows: [], total: 0, truncated: false };
  const headers = all[0].map(h => String(h == null ? '' : h).trim().slice(0, 100));
  const body = all.slice(1).map(r => headers.map((_, i) => String(r[i] == null ? '' : r[i])));
  return { ...extra, headers, rows: body.slice(0, MAX_ROWS), total: body.length, truncated: body.length > MAX_ROWS };
}

/**
 * Automatyczne mapowanie nagłówków → { by, keyCol, map: { indeksKolumny: poleProduktu } }. Klucz: pierwsza z kolumn ID → kod → symbol → EAN.
 * Kolumna klucza nie jest mapowana na pole (np. dopasowanie po kodzie nie zmienia kodu). Nieznane kolumny zostają pominięte.
 */
export function autoMap(headers) {
  const hs = headers.map(H);
  let by = '', keyCol = -1;
  for (const k of KEYS) { const i = hs.findIndex(h => k.names.includes(h)); if (i >= 0) { by = k.by; keyCol = i; break; } }
  const map = {}, used = new Set(), rejected = [];
  hs.forEach((h, i) => {
    if (i === keyCol) return;
    const c = COLUMNS.find(c => !c.noAuto && !used.has(c.key) && c.key !== KEY_FIELD[by] && c.names.includes(h));
    if (!c) return;
    const why = unitProblem(headers[i], c);
    if (why) { rejected.push({ i, header: String(headers[i]).slice(0, 60), key: c.key, reason: why }); return; }
    map[i] = c.key; used.add(c.key);
  });
  return { by, keyCol, map, rejected };
}

// ─── Wartości komórek ───────────────────────────────────────────────────────

const clean = raw => String(raw == null ? '' : raw).replace(/[\s\u00a0\u202f]/g, '').replace(/(zł|pln|kg|cm)$/i, '');
/**
 * Liczba z komórki → liczba | '' (puste) | NaN (zły zapis) | AMBIGUOUS. decimal = zapis dziesiętny kolumny ('dot' | 'comma' | '' = nieznany).
 * Pewne: „12,5”, „0.125”, „0,350” (zero przed separatorem), „1.250,50”, „1,250.50”, „1.250.000”, „1 250,50”. Jeden separator i dokładnie trzy cyfry po nim
 * („1.250”, „1,125”) to ułamek albo tysiące — rozstrzyga zapis kolumny (decimal); bez niego AMBIGUOUS (błąd wiersza, nie zgadujemy).
 */
export const AMBIGUOUS = 'ambiguous';
export function parseNum(raw, decimal = '') {
  const s = clean(raw);
  if (s === '') return '';
  if (/^\d+$/.test(s)) return Number(s);
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));   // 1.250,50
  if (/^\d{1,3}(,\d{3})+\.\d+$/.test(s)) return Number(s.replace(/,/g, ''));                       // 1,250.50
  if (/^\d{1,3}([.,])\d{3}(\1\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''));             // 1.250.000
  const m = /^(\d+)([.,])(\d+)$/.exec(s);
  if (!m) return NaN;
  const [, int, sep, frac] = m, kind = sep === '.' ? 'dot' : 'comma';
  if (frac.length !== 3 || /^0+$/.test(int) || int.length > 3) return Number(int + '.' + frac);
  if (decimal === kind) return Number(int + '.' + frac);
  if (decimal) return Number(int + frac);   // kolumna używa drugiego znaku jako dziesiętnego → ten to tysiące
  return AMBIGUOUS;
}
/** Zapis dziesiętny kolumny z jej wartości: 'dot' / 'comma', gdy wartości jednoznacznie wskazują jeden; '' gdy brak wskazówki albo sprzeczne. */
export function columnDecimal(values) {
  let dot = false, comma = false;
  for (const v of values) {
    const s = clean(v);
    if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) comma = true;
    else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(s)) dot = true;
    else { const m = /^(\d+)([.,])(\d+)$/.exec(s); if (m && (m[3].length !== 3 || /^0+$/.test(m[1]) || m[1].length > 3)) { if (m[2] === '.') dot = true; else comma = true; } }
  }
  return dot && !comma ? 'dot' : comma && !dot ? 'comma' : '';
}
const FLAG = { tak: 1, t: 1, yes: 1, y: 1, true: 1, 1: 1, widoczny: 1, x: 1, nie: 0, n: 0, no: 0, false: 0, 0: 0, ukryty: 0, niewidoczny: 0 };

/** Komórka → { value, error } wg typu pola (komunikaty po polsku, bez echa długich treści). Puste: { empty: true }. */
export function normalizeCell(key, raw, { clearEmpty = false, decimal = '' } = {}) {
  const c = COL[key];
  if (!c) return { error: 'Tej kolumny nie można importować.' };
  const s = String(raw == null ? '' : raw).replace(/\r?\n/g, ' ').trim();
  if (s === '' && !(clearEmpty && (c.type === 'str' || c.type === 'ean') && !c.min)) return { empty: true };
  if (c.type === 'num' || c.type === 'money') {
    const n = parseNum(s, decimal);
    if (n === AMBIGUOUS) return { error: 'Zapis niejednoznaczny: „' + s.slice(0, 20) + '” to ułamek czy tysiące? Wpisz bez separatora tysięcy (np. 1250) albo z dwoma miejscami po przecinku (np. 1,25).' };
    if (Number.isNaN(n)) return { error: 'To nie jest liczba — użyj cyfr, np. 12,50.' };
    if (n > (c.type === 'money' ? 10000000 : 100000)) return { error: 'Za duża wartość.' };
    if (c.min && n < c.min) return { error: c.label + ' musi wynosić co najmniej ' + String(c.min).replace('.', ',') + '.' };
    return { value: c.type === 'money' ? Math.round(n * 100) / 100 : Math.round(n * 1000) / 1000 };
  }
  if (c.type === 'flag') {
    const f = FLAG[s.toLowerCase()];
    if (f === undefined) return { error: 'Wpisz „tak” albo „nie” (albo 1 / 0).' };
    return { value: f };
  }
  if (c.type === 'int') {
    if (!/^\d{1,9}$/.test(s)) return { error: 'Wpisz numer (same cyfry, 0 = brak).' };
    return { value: Number(s) };
  }
  if (c.type === 'ean') {
    const d = s.replace(/[\s\u00a0]/g, '');
    if (/^\d+([.,]\d+)?e\+?\d+$/i.test(d)) return { error: 'Excel zapisał kod w notacji naukowej (np. 5,9E+12) i zgubił cyfry. Ustaw w Excelu format kolumny „Tekst” i zapisz plik jeszcze raz.' };
    if (d && !/^\d{8,14}$/.test(d)) return { error: 'EAN to same cyfry (8–14).' };
    return { value: d };
  }
  if (s.length > c.max) return { error: 'Za długi tekst: ' + s.length + ' znaków (maks. ' + c.max + ').' };
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s)) return { error: 'Niedozwolone znaki sterujące.' };
  return { value: s };
}

/** Wartości równe w sensie zapisu (liczby z tolerancją). */
export function sameValue(key, a, b) {
  const c = COL[key];
  if (c && NUMERIC(c.type)) return Math.abs((Number(a) || 0) - (Number(b) || 0)) < (c.type === 'money' ? 0.005 : 0.0005);
  if (key === 'product_code') return String(a == null ? '' : a).toUpperCase() === String(b == null ? '' : b).toUpperCase();   // jak kopia panelu (kody wielkimi literami)
  return String(a == null ? '' : a) === String(b == null ? '' : b);
}
/** Tekst wartości do pokazania (liczby z przecinkiem, tak / nie). */
export function showValue(key, v) {
  const c = COL[key];
  if (v === undefined || v === null || v === '') return '';
  if (c && c.type === 'flag') return Number(v) ? 'tak' : 'nie';
  if (c && c.type === 'money') return (Number(v) || 0).toFixed(2).replace('.', ',');
  if (c && c.type === 'num') return String(v).replace('.', ',');
  return String(v);
}

// ─── Wiersze pliku → rekordy → zmiany ───────────────────────────────────────

/**
 * Wiersze pliku → rekordy { line, key, fields: { pole: wartość }, errors: { pole: komunikat } } + problemy pliku (brak klucza, powtórzony klucz).
 * line = numer wiersza w pliku (nagłówek = 1). opts.clearEmpty — pusta komórka tekstowa czyści pole (zaawansowane).
 */
export function buildRecords(parsed, { by, keyCol, map }, opts = {}) {
  const out = [], issues = [], seen = new Map();
  if (!by || keyCol < 0) return { records: out, issues: [{ line: 0, text: 'Wybierz kolumnę, po której rozpoznamy produkty (ID, kod, symbol albo EAN).' }] };
  const cols = Object.entries(map || {}).filter(([i, k]) => COL[k] && Number(i) !== Number(keyCol)).map(([i, k]) => [Number(i), k]);
  if (!cols.length) return { records: out, issues: [{ line: 0, text: 'Wybierz co najmniej jedną kolumnę do zmiany.' }] };
  // zapis dziesiętny każdej kolumny liczbowej z jej wartości (Excel: zawsze kropka — opts.decimal)
  // (kolumna bez wskazówki bierze zapis całego pliku — plik zapisuje jeden program w jednym formacie, np. eksport panelu: kropka)
  const dec = {}, numCols = cols.filter(([, k]) => COL[k].type === 'num' || COL[k].type === 'money');
  const fileDec = opts.decimal || columnDecimal(numCols.flatMap(([i]) => parsed.rows.map(r => r[i])));
  for (const [i] of numCols) dec[i] = opts.decimal || columnDecimal(parsed.rows.map(r => r[i])) || fileDec;
  parsed.rows.forEach((r, idx) => {
    const line = idx + 2;
    let key = String(r[keyCol] == null ? '' : r[keyCol]).trim();
    if (by === 'code') key = key.toUpperCase();
    if (by === 'ean') key = key.replace(/[\s\u00a0]/g, '');
    if (!key) { issues.push({ line, text: 'Brak wartości w kolumnie klucza (' + KEY[by].label + ') — wiersz pominięty.' }); return; }
    if (key.length > 100 || (by === 'id' && !/^\d{1,12}$/.test(key))) { issues.push({ line, text: 'Nieprawidłowy ' + KEY[by].label + ' — wiersz pominięty.' }); return; }
    if (seen.has(key)) { issues.push({ line, text: KEY[by].label + ' występuje już w wierszu ' + seen.get(key) + ' — ten wiersz pominięty.' }); return; }
    seen.set(key, line);
    const fields = {}, errors = {};
    for (const [i, k] of cols) {
      const n = normalizeCell(k, r[i], { clearEmpty: !!opts.clearEmpty, decimal: dec[i] || '' });
      if (n.empty) continue;
      if (n.error) errors[k] = n.error; else fields[k] = n.value;
    }
    out.push({ line, key, fields, errors });
  });
  return { records: out, issues };
}

/**
 * Rekordy + wynik dopasowania (bulk:select csv: rows / missing / ambiguous) → wiersze podglądu:
 * { line, key, id, name, status: 'change' | 'same' | 'error' | 'missing' | 'ambiguous', changes: [{ key, before, after }], errors: [[pole, komunikat]] }.
 */
export function diffRecords(records, match) {
  const found = new Map((match.rows || []).map(r => [String(r.key), r]));
  const missing = new Set((match.missing || []).map(String));
  const amb = new Map((match.ambiguous || []).map(a => [String(a.key), a.ids || []]));
  return records.map(rec => {
    const base = { line: rec.line, key: rec.key, id: '', name: '', changes: [], errors: Object.entries(rec.errors) };
    if (amb.has(rec.key)) return { ...base, status: 'ambiguous', note: 'pasuje do kilku produktów (' + amb.get(rec.key).join(', ') + ') — użyj ID' };
    const p = found.get(rec.key);
    if (!p || missing.has(rec.key)) return { ...base, status: 'missing', note: 'nie ma takiego produktu w sklepie' };
    const changes = [];
    for (const [k, v] of Object.entries(rec.fields)) if (!sameValue(k, p.cur[k], v)) changes.push({ key: k, before: p.cur[k], after: v });
    const status = base.errors.length ? 'error' : changes.length ? 'change' : 'same';
    return { ...base, id: String(p.id), name: String(p.name || ''), hasVariants: p.hasVariants ? 1 : 0, changes, status, cur: p.cur };
  });
}

/** Podsumowanie podglądu: liczby wierszy wg stanu, zmienionych pól i czy są kolumny cen. */
export function summarize(rows) {
  const n = { change: 0, same: 0, error: 0, missing: 0, ambiguous: 0, fields: 0, prices: false };
  for (const r of rows) { n[r.status]++; if (r.status === 'change') { n.fields += r.changes.length; if (r.changes.some(c => COL[c.key].price)) n.prices = true; } }
  return n;
}

/** Zmiany do wysłania (op.rows dla bulk:preview / bulk:start): tylko wiersze „change”, base = wartość widziana w podglądzie. */
export function opRows(rows, only) {
  const out = [];
  for (const r of rows) {
    if (r.status !== 'change' || (only && !only.has(r.id))) continue;
    const fields = {}, base = {};
    for (const c of r.changes) { fields[c.key] = c.after; base[c.key] = c.before; }
    out.push({ id: r.id, fields, base });
  }
  return out;
}

/** Wzór pliku (nagłówki + jeden przykładowy wiersz) — do pobrania z ekranu. */
export function templateMatrix() {
  return [['ID', 'Nazwa', 'Cena', 'Widoczny', 'EAN', 'Waga (kg)', 'Lokalizacja w magazynie', 'Grupa rabatowa'], ['9002', 'Przykładowy produkt', '12,50', 'tak', '5901234567890', '0,35', 'A-03', '0']];
}
