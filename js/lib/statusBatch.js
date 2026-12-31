


 
export const STATUS_BATCH = 20;
 
export const CHECKED_BATCH = 10;
const CHECK_MAX = 20;










export async function setStatusInChunks(apiFn, ids, statusId, { batch, onProgress, from, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const list = [...new Set((ids || []).map(String).filter(Boolean))];
  const size = Math.max(1, Number(batch) || (from ? CHECKED_BATCH : STATUS_BATCH));
  const done = [], failed = [], gone = [], kept = [];
  for (let i = 0; i < list.length; i += size) {
    const chunk = list.slice(i, i + size);
    try {
      const r = (await apiFn('orders:setStatus', { ids: chunk, statusId: String(statusId), ...(from ? { from: from.map(String) } : {}) })) || {};
      const ok = new Set((r.done || []).map(String));
      const unsure = new Set((r.failed || []).filter(f => f && f.uncertain).map(f => String(f.id)));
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
    try { const r = await apiFn('orders:get', { id: f.id, events: false, fresh: true }); o = r && !r.liveError ? r.order : null; } catch (e) { break; }
    if (!o || o.status_id == null) continue;
    if (String(o.status_id) === String(statusId)) { failed.splice(failed.indexOf(f), 1); done.push(f.id); } else { delete f.uncertain; f.error = 'status się nie zmienił (sprawdziliśmy w Selly)'; }
  }
  return { done, failed, gone, kept };
}
//osa:haa40d5a7d028
