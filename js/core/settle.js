// Niepewny wynik zapisu: panel najpierw SAM sprawdza, co się stało, dopiero potem ewentualnie pyta człowieka (docs/failover.md „Niepewny wynik zapisu”).
// Wczytywane tylko w razie potrzeby (core/client.js). Dwa przypadki:
//   • serwer panelu nie odpowiedział (limit czasu, zerwane połączenie): to samo pytanie z TYM SAMYM opId idzie do TEGO SAMEGO serwera — wykonane oddaje zapamiętany
//     wynik, trwające czeka, nieotrzymane wykona się raz; nigdy nie powstaje drugi zapis;
//   • serwer odpowiedział „nie wiadomo” → on już sprawdzał w Selly (Worker lib/settle.js) — tu nie ma czego powtarzać, błąd idzie do modułu.
import { flash } from './ui.js?v=56c844f7';

export const ASK_MS = [2000, 5000, 10000];
export const MSG_CHECKING = 'Brak potwierdzenia zapisu — sprawdzam, czy się zapisało…';
const wait = ms => new Promise(r => setTimeout(r, ms));
const stillRunning = x => !!x && (x.code === 'timeout' || x.code === 'pending' || /właśnie wykonywana|już w toku|już wysyłan/.test(String(x.message || x.error || '')));

/** e: błąd z core/api.js; again(url): ta sama akcja z tym samym opId do serwera url. → wynik zapisu albo wyjątek. */
export async function settle(e, again, { sleep = wait, say = flash } = {}) {
  if (!e || e.code !== 'timeout' || !e.server) throw e;
  say('', MSG_CHECKING);
  for (const ms of ASK_MS) {
    await sleep(ms);
    let d;
    try { d = await again(e.server); } catch (x) { if (x && x.uncertain && stillRunning(x)) continue; throw x; }
    if (d && d.ok === false && stillRunning(d)) continue;
    return d;
  }
  throw e;
}

/** Zapis przerwany po limicie czasu: Selly może go jeszcze kończyć, więc „nie ma” niczego nie dowodzi. */
export const slowWrite = e => !!e && (e.code === 'timeout' || /przekroczon\S* (limit )?czas/i.test(String(e.message || '')));
/**
 * Dodanie pozycji (do zamówienia, do paczki) bez potwierdzenia: before / after = wiersze sprzed dodania i pobrane teraz z Selly, items: wysłane pozycje, id i qty: nazwy pól.
 * → true (są nowe wiersze z tymi produktami i ilościami) | false (tych produktów nie ma wcale) | null (nie wiadomo: produkt był tam już wcześniej — Selly mogło
 * powiększyć jego ilość — albo zgadza się tylko część).
 */
export function rowsAdded(before, after, items, { id, qty }) {
  const pid = x => String(x.product_id), had = new Set((before || []).map(x => String(x[id])));
  if (!items.length || items.some(i => (before || []).some(x => pid(x) === pid(i)))) return null;
  const own = items.map(i => (after || []).filter(x => pid(x) === pid(i)));
  if (own.every(r => !r.length)) return false;
  return own.every((r, k) => r.length === 1 && !had.has(String(r[0][id])) && Number(r[0][qty]) === Number(items[k][qty])) ? true : null;
}

/**
 * Sprawdzanie w Selly z podwójnym odczytem: look() → true (jest) | false (nie ma) | null (nie da się stwierdzić). „Nie ma” dopiero po drugim odczycie — zapis może jeszcze trwać.
 * → 'saved' | 'missing' | 'unknown'.
 */
export async function lookTwice(look, { sleep = wait, waits = [1200, 3500] } = {}) {
  let seen = null;
  for (const ms of waits) {
    await sleep(ms);
    try { seen = await look(); } catch (x) { seen = null; }
    if (seen !== false) break;
  }
  return seen === true ? 'saved' : seen === false ? 'missing' : 'unknown';
}
