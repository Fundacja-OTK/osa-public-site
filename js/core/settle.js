




import { flash } from './ui.js?v=hcbe944f0c1e4';

export const ASK_MS = [2000, 5000, 10000];
export const MSG_CHECKING = 'Brak potwierdzenia zapisu — sprawdzam, czy się zapisało…';
const wait = ms => new Promise(r => setTimeout(r, ms));
const stillRunning = x => !!x && (x.code === 'timeout' || x.code === 'pending' || /właśnie wykonywana|już w toku|już wysyłan/.test(String(x.message || x.error || '')));

 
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

 
export const slowWrite = e => !!e && (e.code === 'timeout' || /przekroczon\S* (limit )?czas/i.test(String(e.message || '')));





export function rowsAdded(before, after, items, { id, qty }) {
  const pid = x => String(x.product_id), had = new Set((before || []).map(x => String(x[id])));
  if (!items.length || items.some(i => (before || []).some(x => pid(x) === pid(i)))) return null;
  const own = items.map(i => (after || []).filter(x => pid(x) === pid(i)));
  if (own.every(r => !r.length)) return false;
  return own.every((r, k) => r.length === 1 && !had.has(String(r[0][id])) && Number(r[0][qty]) === Number(items[k][qty])) ? true : null;
}





export async function lookTwice(look, { sleep = wait, waits = [1200, 3500] } = {}) {
  let seen = null;
  for (const ms of waits) {
    await sleep(ms);
    try { seen = await look(); } catch (x) { seen = null; }
    if (seen !== false) break;
  }
  return seen === true ? 'saved' : seen === false ? 'missing' : 'unknown';
}
//osa:h5f45fdfb160c
