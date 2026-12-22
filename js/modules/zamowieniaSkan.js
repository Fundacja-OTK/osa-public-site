// Kompletacja ze skanerem — czysta logika (bez DOM, sieci i pamięci przeglądarki): dopasowanie kodu do pozycji listy,
// liczniki zebranych sztuk, podsumowanie kontroli paczki i format zapisu stanu (wyłącznie klucze pozycji i liczby).
// Używane przez zamowieniaZbieranie.js (#/zamowienia/kompletacja?…&view=zbieranie | kontrola); testy: tests/unit/pickScan.test.js.
import { sameEan } from '../core/scan.js?v=cf034dfe';

export const PICK_PREFIX = 'osa.pick.';
export const PICK_TTL = 48 * 3600 * 1000;   // zapamiętany postęp starszy niż 48 h jest kasowany przy wejściu
const MAX_N = 9999, MAX_KEYS = 2000;

const up = v => String(v == null ? '' : v).trim().toUpperCase();
const num = v => { const n = Math.floor(Number(v)); return isFinite(n) && n > 0 ? Math.min(n, MAX_N) : 0; };

/** Pozycje pasujące do kodu: najpierw EAN (sameEan — zera wiodące bez znaczenia), gdy żaden — kod producenta / symbol (bez wielkości liter). */
export function matchRows(rows, code) {
  const c = up(code);
  if (!c) return [];
  const byEan = rows.filter(r => r.ean && sameEan(r.ean, c));
  return byEan.length ? byEan : rows.filter(r => r.code && up(r.code) === c);
}

/**
 * Skan kodu na liście: rows = wynik aggregate() (key, qty, ean, code), saved = { [key]: zebrano }.
 * Zwraca { status, key?, keys?, counts } (nowy obiekt counts — `saved` bez zmian):
 *  'hit'     — +1 w pasującej, niekompletnej pozycji;
 *  'choose'  — kilka niekompletnych pozycji z tym kodem (np. warianty z jednym EAN) — wybiera użytkownik: ponów z opts.key;
 *  'over'    — wszystkie pasujące już kompletne: przy zbieraniu bez zmian (ostrzeżenie), w kontroli paczki (opts.allowOver) licznik rośnie = nadmiar;
 *  'unknown' — kodu nie ma na liście, nic się nie zmienia.
 */
export function pickState(rows, saved, code, opts) {
  const o = opts || {};
  const counts = Object.assign({}, saved || {});
  let m = matchRows(rows, code);
  if (o.key != null) m = m.filter(r => r.key === o.key);
  if (!m.length) return { status: 'unknown', counts };
  const open = m.filter(r => (counts[r.key] || 0) < r.qty);
  if (open.length > 1) return { status: 'choose', keys: open.map(r => r.key), counts };
  if (open.length === 1) { const k = open[0].key; counts[k] = (counts[k] || 0) + 1; return { status: 'hit', key: k, counts }; }
  const k = m[0].key;
  if (o.allowOver) counts[k] = Math.min(MAX_N, (counts[k] || 0) + 1);
  return { status: 'over', key: k, counts };
}

/** Podsumowanie: pozycje kompletne, sztuki zebrane (bez nadmiaru), brakujące sztuki, nadmiar (w tym obce kody `foreign`), ok = wszystko się zgadza. */
export function packSummary(rows, counts, foreign) {
  const c = counts || {};
  let done = 0, pcs = 0, total = 0, missing = 0, extra = num(foreign);
  for (const r of rows) {
    const n = c[r.key] || 0;
    total += r.qty; pcs += Math.min(n, r.qty);
    if (n >= r.qty) done++;
    missing += Math.max(0, r.qty - n); extra += Math.max(0, n - r.qty);
  }
  return { done, positions: rows.length, pcs, total, missing, extra, ok: rows.length > 0 && !missing && !extra };
}

/** Zapis stanu (JSON): { t: znacznik czasu, c: { klucz: liczba }, f?: obce kody } — '' gdy nic do zapamiętania. */
export function packSaved(counts, now, foreign) {
  const c = {};
  for (const [k, v] of Object.entries(counts || {}).slice(0, MAX_KEYS)) { const n = num(v); if (n) c[k] = n; }
  const f = num(foreign);
  if (!Object.keys(c).length && !f) return '';
  return JSON.stringify(f ? { t: now, c, f } : { t: now, c });
}

/** Odczyt zapisu: tylko klucze obecnych pozycji, liczby całkowite; stary format (tablica kluczy odhaczonych) = całość; po 48 h — pusto. */
export function readSaved(raw, rows, now) {
  const out = { counts: {}, foreign: 0 };
  let v; try { v = JSON.parse(raw || 'null'); } catch (e) { return out; }
  const byKey = new Map(rows.map(r => [r.key, r]));
  if (Array.isArray(v)) { for (const k of v.slice(0, MAX_KEYS)) if (typeof k === 'string' && byKey.has(k)) out.counts[k] = byKey.get(k).qty; return out; }
  if (!v || typeof v !== 'object' || isStale(raw, now)) return out;
  for (const [k, n] of Object.entries(v.c && typeof v.c === 'object' ? v.c : {}).slice(0, MAX_KEYS)) if (byKey.has(k) && num(n)) out.counts[k] = num(n);
  out.foreign = num(v.f);
  return out;
}

/** Czy zapis jest przeterminowany (> 48 h) albo uszkodzony — do sprzątania przy wejściu. Stary format (tablica) zostaje. */
export function isStale(raw, now) {
  let v; try { v = JSON.parse(raw || 'null'); } catch (e) { return true; }
  if (Array.isArray(v)) return false;
  return !v || typeof v !== 'object' || !(Number(v.t) > 0) || now - Number(v.t) > PICK_TTL;
}
