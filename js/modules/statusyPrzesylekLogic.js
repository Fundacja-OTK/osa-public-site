



export const NUM_RE = /^\d{13}$/;
export const EXT_BATCH = 25;
export const SAVE_BATCH = 50;
export const FILE_MAX = 1000;
export const FG_MAX = 20;
export const RESET_MAX = 50;
export const FG_URL_RE = /^https:\/\/furgonetka\.pl\/konto\/sledzone\/[A-Za-z0-9_-]{1,80}\/?$/;
export const MSG_NO_EXT = 'Sprawdzanie statusów działa przez rozszerzenie OSA w Chrome (FedEx nie odpowiada serwerom). Zainstaluj lub zaktualizuj rozszerzenie i odśwież stronę.';
export const fedexPage = n => 'https://www.fedex.com/pl-pl/online/domestic-tracking.html#/preview?packages=' + n + '&trackingKey=' + n;

 
export function extractNumbers(input, max = FILE_MAX) {
  const cells = Array.isArray(input) ? input.flat(2) : String(input || '').split(/[\s;,\t]+/);
  const out = [], seen = new Set();
  let more = false;
  for (const c of cells) {
    const s = String(c == null ? '' : c).replace(/[\s'"]/g, '');
    if (!NUM_RE.test(s) || seen.has(s)) continue;
    if (out.length >= max) { more = true; break; }
    seen.add(s); out.push(s);
  }
  return { numbers: out, truncated: more };
}

 
export function cleanResult(r) {
  if (!r || typeof r !== 'object' || r.error || !NUM_RE.test(String(r.n || ''))) return null;
  const t = (v, n) => String(v == null ? '' : v).slice(0, n);
  const ms = v => (Number.isInteger(v) && v > 0 ? v : null);
  const code = t(r.code, 12);
  return { n: String(r.n), found: r.found === true, delivered: r.found === true && r.delivered === true, status: t(r.status, 40), code: /^[A-Z0-9._-]*$/i.test(code) ? code : '',
    event: t(r.event, 160), eventMs: ms(r.eventMs), shipMs: ms(r.shipMs), delivMs: ms(r.delivMs) };
}

 
export const batches = (list, n) => { const out = []; for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; };

 
export function rowState(r) {
  if (!r.checked) return { key: 'unchecked', label: 'nie sprawdzono', tone: 'neutral', tip: 'Statusu jeszcze nie pobrano — użyj „Sprawdź statusy”' };
  if (r.found === false) return { key: 'missing', label: 'brak w FedEx', tone: 'bad', tip: 'FedEx krajowy nie zna tego numeru (błędny numer, inny przewoźnik albo przesyłka jeszcze nie zarejestrowana)' };
  if (r.delivered) return { key: 'delivered', label: r.status || 'DORĘCZONA', tone: 'ok', tip: 'Doręczona — panel nie sprawdza jej ponownie' };
  return { key: 'pending', label: r.status || 'w drodze', tone: 'warn', tip: 'Status w FedEx: ' + (r.status || '—') + ' — niedoręczona, sprawdzana przy kolejnym „Sprawdź statusy”' };
}
export const STATE_FILTER = [['pending', 'niedoręczone'], ['unchecked', 'nie sprawdzone'], ['missing', 'brak w FedEx'], ['delivered', 'doręczone']];
 
export const needsCheck = r => !r.delivered;

 
export const fgName = r => ((r.orderNumber ? 'Zam. ' + r.orderNumber + ' · ' : '') + 'FedEx ' + r.n).slice(0, 100);

let seq = 0;
 
export const hasTrackExt = (doc = globalThis.document) => !!doc && doc.documentElement.getAttribute('data-osa-track') === '1';





export function extCall(req, timeoutMs = 120000, win = globalThis.window) {
  return new Promise(resolve => {
    if (!hasTrackExt(win.document)) { resolve({ ok: false, code: 'no_ext', error: MSG_NO_EXT }); return; }
    const id = 'trk-' + Date.now().toString(36) + '-' + (++seq);
    const origin = win.location.origin;
    const done = res => { clearTimeout(timer); win.removeEventListener('message', onMsg); resolve(res); };
    function onMsg(ev) {
      if (ev.source !== win || ev.origin !== origin) return;
      const d = ev.data;
      if (!d || d.osa !== 'trk-res' || d.id !== id) return;
      done(d.res && typeof d.res === 'object' ? d.res : { ok: false, code: 'ext', error: 'Nieprawidłowa odpowiedź rozszerzenia' });
    }
    const timer = setTimeout(() => done({ ok: false, code: 'timeout', error: 'Rozszerzenie nie odpowiedziało na czas — spróbuj ponownie.' }), timeoutMs);
    win.addEventListener('message', onMsg);
    win.postMessage({ osa: 'trk-req', id, req }, origin);
  });
}
//osa:hb5fe39a206b5
