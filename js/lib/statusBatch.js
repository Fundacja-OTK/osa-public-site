// Zmiana statusu wielu zamówień w Selly porcjami (orders:setStatus: Worker, a gdy nie działa — Apps Script; ta sama logika shared/failover.js).
// Wspólne dla „Zamówień” (zmiana masowa) i kreatora SpeedMail. Bez DOM — testowane w Node (tests/unit/sharedAndFrontend.test.js).

/** Domyślna porcja = MAX_STATUS_BATCH backendu (orders:meta → maxStatusBatch); serwer i tak odrzuci większą. */
export const STATUS_BATCH = 20;
/** Porcja ze sprawdzeniem obecnego statusu: 3 zapytania na zamówienie zamiast 2 (limit zapytań Workera na jedno wywołanie). */
export const CHECKED_BATCH = 10;
const CHECK_MAX = 20;   // tyle odczytów po partii (limit zapytań Selly)

/**
 * ids: id zamówień; apiFn(action, params) → Promise. Porcje po `batch`, kolejno (bez równoległych zapisów — oszczędza limit Selly).
 * Zamówienie bez potwierdzenia w odpowiedzi = nieudane (nie zgadujemy). onProgress(zrobione, wszystkie) po każdej porcji.
 * Zamówienie usunięte w Selly (serwer: failed z gone: true — Selly 404, kopia panelu już je usunęła) trafia do `gone`, nie do błędów.
 * Bez pewnej odpowiedzi panel sam czyta zamówienie z Selly (najwyżej CHECK_MAX): status już zmieniony → done, stary → zwykłe „nieudane” (można ponowić).
 * uncertain: true zostaje tylko, gdy i tego nie da się sprawdzić (e-mail do klienta mógł wyjść) — „Ponów” takich nie wysyła.
 * from = statusy, z których wolno zmienić: serwer sprawdza obecny status w Selly (jeden odczyt więcej na zamówienie, stąd mniejsza porcja) i innych nie rusza → `kept`.
 * → { done: [id], failed: [{ id, error, uncertain? }], gone: [id], kept: [{ id, statusId }] }
 */
export async function setStatusInChunks(apiFn, ids, statusId, { batch, onProgress, from, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const list = [...new Set((ids || []).map(String).filter(Boolean))];
  const size = Math.max(1, Number(batch) || (from ? CHECKED_BATCH : STATUS_BATCH));
  const done = [], failed = [], gone = [], kept = [];
  for (let i = 0; i < list.length; i += size) {
    const chunk = list.slice(i, i + size);
    try {
      const r = (await apiFn('orders:setStatus', { ids: chunk, statusId: String(statusId), ...(from ? { from: from.map(String) } : {}) })) || {};
      const ok = new Set((r.done || []).map(String));
      const unsure = new Set((r.failed || []).filter(f => f && f.uncertain).map(f => String(f.id)));   // mogło się zmienić — nie do ponowienia jednym kliknięciem
      const bad = new Map((r.failed || []).map(f => [String(f.id), f.error || 'błąd']));
      const lost = new Set((r.failed || []).filter(f => f && f.gone).map(f => String(f.id)));
      const left = new Map((r.kept || []).map(k => [String(k.id), k]));
      for (const id of chunk) {
        if (ok.has(id)) done.push(id);
        else if (left.has(id)) kept.push({ id, statusId: String(left.get(id).statusId || '') });
        else if (lost.has(id)) gone.push(id);
        else failed.push({ id, error: bad.get(id) || 'brak potwierdzenia z serwera', ...(unsure.has(id) ? { uncertain: true } : {}) });
      }
    } catch (e) { for (const id of chunk) failed.push({ id, error: (e && e.message) || 'błąd połączenia', ...(e && e.uncertain ? { uncertain: true } : {}) }); }
    if (onProgress) onProgress(done.length + failed.length + gone.length + kept.length, list.length);
  }
  const open = failed.filter(f => f.uncertain).slice(0, CHECK_MAX);
  if (open.length) await sleep(1500);
  for (const f of open) {
    let o = null;
    try { const r = await apiFn('orders:get', { id: f.id, events: false, fresh: true }); o = r && !r.liveError ? r.order : null; } catch (e) { break; }   // Selly nie odpowiada — zostaje „niepewne”
    if (!o || o.status_id == null) continue;
    if (String(o.status_id) === String(statusId)) { failed.splice(failed.indexOf(f), 1); done.push(f.id); } else { delete f.uncertain; f.error = 'status się nie zmienił (sprawdziliśmy w Selly)'; }
  }
  return { done, failed, gone, kept };
}
