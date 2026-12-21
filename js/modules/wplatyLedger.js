// Import wpłat — dziennik importów (czysta logika, bez DOM i sieci).
// Skrót pozycji wyciągu liczony w przeglądarce: SHA-256 z „data|grosze|tytuł|nadawca|nr powtórzenia w pliku” (tytuł i nadawca znormalizowane:
// małe litery, bez polskich znaków, bez odstępów), 32 znaki hex. Do serwera idzie tylko skrót — Worker przechowuje jego HMAC (pay_ledger).
// Suma kontrolna: wpływy w pliku = do oznaczenia + zaksięgowane wcześniej + do decyzji + bez dopasowania + już oznaczone (szt. i grosze).
import { norm } from './wplatyMatch.js?v=57c66959';

const gr = v => Math.round(Number(v) * 100);
const squash = s => norm(s).replace(/\s+/g, '');

/** Klucz pozycji bez numeru powtórzenia (tekst przed skrótem; nie opuszcza przeglądarki). */
export const lineBase = tx => [String(tx.date || '').trim(), gr(tx.amount), squash(tx.title), squash(tx.party)].join('|');

/** Teksty do skrótu: identyczne pozycje w jednym pliku dostają kolejne numery powtórzenia (0, 1, …), więc różne skróty. */
export function lineKeys(txs) {
  const n = new Map();
  return txs.map(tx => { const b = lineBase(tx), k = n.get(b) || 0; n.set(b, k + 1); return b + '|' + k; });
}

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
/** Skróty pozycji (kolejność jak txs), 32 znaki hex każdy. */
export async function lineHashes(txs, subtle = globalThis.crypto && globalThis.crypto.subtle) {
  if (!subtle) throw new Error('Przeglądarka nie obsługuje skrótów (crypto.subtle).');
  const te = new TextEncoder();
  return Promise.all(lineKeys(txs).map(async k => hex(await subtle.digest('SHA-256', te.encode(k))).slice(0, 32)));
}

/** Dzień z ms jako „12.12” (do pigułki „zaksięgowano 12.12”). */
export function shortDay(ms) {
  const d = new Date(ms);
  return isNaN(d) ? '' : String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0');
}

/**
 * Suma kontrolna importu. txs = wpływy z pliku, rows = wiersze przeglądu ({ tx, level, status, seen }), isChecked(r) = zaznaczony do oznaczenia.
 * Zwraca { file: {n, gr}, parts: { checked, seen, open, none, done }: {n, gr}, ok } — ok = sumy części równe plikowi (szt. i grosze).
 * Kategorie są rozłączne: już oznaczone > zaznaczone > zaksięgowane wcześniej > bez dopasowania > do decyzji.
 */
export function controlSum(txs, rows, isChecked) {
  const z = () => ({ n: 0, gr: 0 });
  const file = z(), parts = { checked: z(), seen: z(), open: z(), none: z(), done: z() };
  for (const t of txs || []) { file.n++; file.gr += gr(t.amount); }
  for (const r of rows || []) {
    const k = r.status === 'ok' ? 'done' : isChecked(r) ? 'checked' : r.seen ? 'seen' : r.level === 'none' && !r.sel ? 'none' : 'open';
    parts[k].n++; parts[k].gr += gr(r.tx.amount);
  }
  const sum = Object.values(parts).reduce((a, p) => ({ n: a.n + p.n, gr: a.gr + p.gr }), z());
  return { file, parts, sum, ok: sum.n === file.n && sum.gr === file.gr };
}
