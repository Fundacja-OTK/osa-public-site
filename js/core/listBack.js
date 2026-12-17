// „← Wróć do listy” pamiętające listę: ostatni adres listy modułu w sessionStorage (per karta, ginie z kartą i przy wylogowaniu).
// Czysta logika bez DOM; adres sprawdzany przy odczycie (musi zaczynać się od #/<moduł>), więc obcy wpis nie przekieruje nigdzie indziej.
export const LISTBACK_KEY = 'osa-listback';
const ss = () => { try { return typeof sessionStorage !== 'undefined' ? sessionStorage : null; } catch (e) { return null; } };
const okHash = (modId, h) => typeof h === 'string' && /^[a-z0-9-]+$/.test(modId || '') && h.length <= 600 && (h === '#/' + modId || h.startsWith('#/' + modId + '?'));
function readAll(s) { try { const o = JSON.parse(s.getItem(LISTBACK_KEY) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }

/** Zapamiętuje adres listy modułu (tylko adres samej listy, nie karty rekordu). */
export function rememberList(modId, hash, storage) {
  if (!okHash(modId, hash)) return;
  try { const s = storage || ss(); if (!s) return; const o = readAll(s); if (o[modId] === hash) return; o[modId] = hash; s.setItem(LISTBACK_KEY, JSON.stringify(o)); } catch (e) { /* brak magazynu */ }
}
/** Ostatni adres listy modułu albo '' (brak / obcy / zepsuty wpis). */
export function listHashOf(modId, storage) {
  try { const s = storage || ss(); if (!s) return ''; const h = readAll(s)[modId]; return okHash(modId, h) ? h : ''; } catch (e) { return ''; }
}
export function forgetLists(storage) { try { const s = storage || ss(); if (s) s.removeItem(LISTBACK_KEY); } catch (e) { /* brak magazynu */ } }

const NOT_FILTER = new Set(['page', 'size', 'sort', 'dir']);
/** Liczba ustawionych filtrów w adresie listy (wyszukiwanie liczy się; strona, rozmiar i sortowanie — nie) i numer strony (1 = brak). */
export function listInfo(hash) {
  const qs = String(hash || '').split('?')[1] || '';
  let filters = 0, page = 1;
  for (const [k, v] of new URLSearchParams(qs)) { if (k === 'page') page = Math.max(1, parseInt(v, 10) || 1); else if (!NOT_FILTER.has(k) && String(v).trim() !== '') filters++; }
  return { filters, page };
}
const filtr = n => n === 1 ? '1 filtr' : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? n + ' filtry' : n + ' filtrów');
/** „Zamówienia · 2 filtry · str. 2”; sam tytuł, gdy lista domyślna. */
export function backLabel(title, hash, filterCount) {
  const i = listInfo(hash), n = typeof filterCount === 'number' ? filterCount : i.filters;
  return [title, ...(n > 0 ? [filtr(n)] : []), ...(i.page > 1 ? ['str. ' + i.page] : [])].join(' · ');
}
