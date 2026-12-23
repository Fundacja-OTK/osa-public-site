// Dropshipping — czysta logika bez DOM (testy: tests/unit/dropshippingLogic.test.js).

/**
 * Czy po błędzie zapisu nie wiadomo, czy Selly go wykonało: brak odpowiedzi (sieć, limit czasu, zepsuta odpowiedź), „operacja właśnie trwa” (409)
 * albo błąd serwera / Selly 5xx. Odmowa i błąd walidacji (4xx, 501/503 = nie wykonano) → false.
 */
export function uncertainWrite(e) {
  const c = e && e.code;
  if (c == null || c === 'timeout' || c === 409) return true;
  return typeof c === 'number' && c >= 500 && c !== 501 && c !== 503;
}

/** Zmiana statusu, którą trzeba potwierdzić: na „zatwierdzona / wysłana” (1) albo „skasowana” (-1). before = undefined dla nowej paczki. */
export const statusNeedsConfirm = (before, after) => after !== undefined && String(after) !== String(before) && (String(after) === '1' || String(after) === '-1');

/** Wszystkie strony paczek (szukanie / filtr statusu — API Selly filtruje tylko po dacie): fetchPage(page) → { rows, meta }. */
export async function allPackages(fetchPage, { limit = 100, maxPages = 10 } = {}) {
  const rows = [];
  for (let page = 1; page <= maxPages; page++) {
    const r = await fetchPage(page), got = r.rows || [], pages = Number((r.meta || {}).page_count) || 0;
    rows.push(...got);
    if (pages ? page >= pages : got.length < limit) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}
