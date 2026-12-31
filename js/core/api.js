










export const D1_UNAVAILABLE = 'd1_unavailable';
export const DOWN_KEY = 'osa-be-down';
export const DOWN_MS = 5 * 60 * 1000;

export const MSG_NOT_CONFIGURED = 'Strona nie jest skonfigurowana (brak config.js). Administrator: wdróż panel skryptem scripts/deploy-panel.ps1.';

 
export function requestFor(b, token, action, params, signal) {
  if (b.kind === 'cloudflare') return { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8', Authorization: 'Bearer ' + token }, body: JSON.stringify({ action, params }), signal };
  return { method: 'POST', body: JSON.stringify({ gasToken: token, action, params }), signal };
}

export const MSG_NETWORK = 'Serwer panelu chwilowo nie odpowiada. Pracuj w Selly — zmiany zrobione w Selly pojawią się w panelu, gdy wróci.';
export const MSG_NO_INTERNET = 'Brak internetu. Sprawdź połączenie i spróbuj ponownie.';
export const MSG_NO_BACKUP = 'Ta funkcja jest teraz niedostępna, bo serwer zapasowy nie odpowiada. Zrób to w Selly albo spróbuj później.';
export const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
export const MSG_TIMEOUT_WRITE = 'Serwer nie odpowiedział na czas. Zmiana mogła się zapisać — odśwież widok i sprawdź, zanim spróbujesz ponownie.';
export const MSG_UNSURE_WRITE = 'Serwer nie potwierdził zapisu. Zmiana mogła się zapisać — odśwież widok i sprawdź, zanim spróbujesz ponownie.';
export const MSG_AFTER_CHECK = ' Jeśli zmiany na pewno nie ma, odśwież stronę (F5) i zapisz jeszcze raz.';
export const MSG_MAIN_ONLY = 'Serwer główny panelu jest chwilowo niedostępny, a ruchy magazynowe zapisują się tylko na nim. Nic nie zapisano — spróbuj za kilka minut.';

export const TIMEOUT_MS = { cloudflare: 20000, gas: 60000 };



const READ_RE = /^(init|whoami|report|orszaki|orszak|changes|licfix|refresh)$|:(list|get|meta|facets|queue|options|latest|history|init|orders|invoices|addresses|prices|affiliate|extra|groups|dicts|emailsExist|stamp|refresh|groupGet|schedGet|batchForm|summary|stocktake|board)$/;



let readList = null;
export const setReadList = fn => { readList = typeof fn === 'function' ? fn : null; };
export const READ_ACTION = { test: a => READ_RE.test(a) || (!!readList && !!readList(a)) };






export const WORKER_ONLY = /^(accounts:|orszak$|invoices:(issue|batchIssue)$|orders:(cardSave|itemDelete|fileAdd)$|subs:itemAdd$)/;
export const WRITE_RETRY_SAFE = /^(orders:(setStatus|update|updateItem)|products:(update|setStock)|clients:update)$/;

export const NO_REPEAT = ['orders:create', 'orders:addItem', 'clients:create', 'clients:affiliateAdd', 'clients:addressSave', 'products:create', 'products:duplicate', 'products:variantAdd', 'products:stockAdd',
  'products:photoAdd', 'products:fileAdd', 'shipping:create', 'res:save', 'res:itemSave', 'dropshipping:save', 'dropshipping:productsAdd', 'returns:create', 'returns:itemAdd', 'returns:fileAdd', 'offers:itemAdd', 'subs:itemAdd', 'orders:fileAdd', 'mag:moves', 'sm:move', 'products:warehouseSave', 'native:create', 'native:send', 'native:bulk'];
export const REPEAT_MS = 9 * 60 * 1000;


export const MAIN_FIRST = /^mag:(moves|packs|confirm)$/;

export const BREAKER_FAILS = 3, BREAKER_WINDOW_MS = 60 * 1000, BREAKER_OPEN_MS = 2 * 60 * 1000;
export const MSG_BAD_REPLY = 'Serwer raportu zwrócił nieoczekiwaną odpowiedź. Administrator: sprawdź wdrożenie backendu („Wykonuj jako: Ja”, „Kto ma dostęp: Każdy”).';



 
export const backAt = o => (o && o.limit && o.untilMs > 0 ? 'ok. ' + new Date(o.untilMs).toLocaleTimeString('pl-PL', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit' }) : '');
const pause = o => (backAt(o) ? 'Baza panelu ma przerwę (wyczerpany dzienny limit) i wróci sama ' + backAt(o) + '.' : 'Baza panelu chwilowo nie działa.');
 
export const servedText = (o, readOnly) => pause(o) + ' Dane pokazujemy prosto z Selly i możesz pracować dalej, tylko część ekranów (np. Raporty, SpeedMail) wróci po przerwie.'
  + (readOnly ? ' Logowanie było już w czasie przerwy, więc na razie możesz oglądać, ale nie zapisywać zmian.' : '');
 
export const dbDownText = o => (backAt(o) ? [pause(o), 'Do tego czasu pracuj w Selly — zmiany zrobione w Selly pojawią się w panelu, gdy wróci.']
  : [pause(o), 'Zwykle wraca najpóźniej w nocy. Pracuj w Selly — zmiany zrobione w Selly pojawią się w panelu, gdy wróci.']);
 
export const mainOnlyText = (o, isWrite) => pause(o) + (isWrite ? ' Tej zmiany nie da się teraz zapisać — nic nie zapisano.' : ' Ta część panelu wróci razem z nią.');
export const loginText = o => pause(o) + ' Logowanie w tym czasie też nie działa. ' + (backAt(o) ? 'Do tego czasu' : 'Zwykle wraca najpóźniej w nocy — do tego czasu') + ' pracuj w Selly.';
export const RELOGIN_TEXT = 'Baza panelu ma przerwę, a dostęp zapasowy się skończył. Zaloguj się, żeby pracować dalej.';

 
export function backendList(config) {
  const c = config || {};
  const list = Array.isArray(c.backends) && c.backends.length ? c.backends : (c.backendUrl ? [{ url: c.backendUrl }] : []);
  return list.filter(b => b && b.url).map(b => ({ url: b.url, kind: b.kind || 'gas' }));
}

export function backendLabel(b) {
  return b.kind === 'cloudflare' ? 'cloudflare' : 'apps script';
}

 
const VARYING_501 = /^refresh$/;

 
export function newOpId() {
  try { if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {  }
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

function memoryStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } };
}






export function createApi(o) {
  const config = o.config || {};
  const fetchImpl = o.fetchImpl || ((...a) => fetch(...a));
  const now = o.now || Date.now;
  let storage = o.storage;
  if (!storage) { try { storage = sessionStorage; } catch (e) { storage = null; } }
  if (!storage) storage = memoryStorage();
  const backends = backendList(config);
  let info = null;
  const listeners = [];
  const breaker = new Map();
  const unsupported = new Set();

  const readDown = () => {
    try { return JSON.parse(storage.getItem(DOWN_KEY) || '{}') || {}; } catch (e) { return {}; }
  };
  const markDown = url => {
    const br = breaker.get(url) || { fails: [], openUntil: 0 }, t = now();
    br.fails = br.fails.filter(x => t - x < BREAKER_WINDOW_MS).concat(t);
    if (br.fails.length >= BREAKER_FAILS) { br.openUntil = t + BREAKER_OPEN_MS; br.fails = []; }
    breaker.set(url, br);
    const d = readDown(); d[url] = now() + DOWN_MS;
    try { storage.setItem(DOWN_KEY, JSON.stringify(d)); } catch (e) {  }
  };
  const markUp = url => {
    breaker.delete(url);
    const d = readDown();
    if (!(url in d)) return;
    delete d[url];
    try { storage.setItem(DOWN_KEY, JSON.stringify(d)); } catch (e) {  }
  };
 
  const candidates = () => {
    const d = readDown(), t = now();
    const up = [], down = [], open = [];
    for (const b of backends) ((breaker.get(b.url) || {}).openUntil > t ? open : d[b.url] > t ? down : up).push(b);

    return up.concat(down, open);
  };





  const unsure = new Map();
  const printOf = (action, params) => {
    const s = action + JSON.stringify(params, (k, v) => (k === 'opId' ? undefined : v));
    let a = 5381, b = 52711;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31) ^ c; }
    return action + '|' + s.length + '|' + (a >>> 0).toString(36) + (b >>> 0).toString(36);
  };
  const isDry = params => !!params && (params.dryRun === true || params.dry === true);
 
 
  const unsureError = (msg, b) => Object.assign(new Error(msg || MSG_UNSURE_WRITE), { code: 'timeout', uncertain: true }, b ? { server: b.url } : {});
  function noteUnsure(action, params, b) {
    if (!NO_REPEAT.includes(action) || isDry(params)) return;
    const k = printOf(action, params), old = unsure.get(k);
    unsure.set(k, { opId: params.opId, url: b.url, until: old && old.opId === params.opId ? old.until : now() + REPEAT_MS });
  }
  const unsureBefore = (action, params) => {
    if (!unsure.size || !NO_REPEAT.includes(action) || isDry(params)) return null;
    return unsure.get(printOf(action, params)) || [...unsure.values()].find(v => v.opId === params.opId) || null;
  };
 
  const allowRepeat = action => { for (const k of [...unsure.keys()]) if (k.startsWith(action + '|')) unsure.delete(k); };
  const settledOp = op => { for (const [k, v] of [...unsure]) if (v === op || v.opId === op.opId) unsure.delete(k); };

  const failed = (b, action, message, code) => { try { if (o.onFailure) o.onFailure({ action, backend: backendLabel(b), message, code }); } catch (e) {  } };

  const downListeners = [];
 
  const down = (reason, outage) => {
    const r = isOffline() ? 'offline' : reason;
    downListeners.forEach(f => { try { f(r, outage); } catch (e) {  } });
    return r === 'offline' ? new Error(MSG_NO_INTERNET) : r === 'db' ? Object.assign(new Error(dbDownText(outage).join(' ')), { code: D1_UNAVAILABLE }) : new Error(MSG_NETWORK);
  };

 
  async function api(action, params, retried, only) {
    if (!backends.length) throw new Error(MSG_NOT_CONFIGURED);
    const isWrite = !READ_ACTION.test(action);
    if (isWrite && !(params && params.opId)) params = Object.assign({}, params, { opId: newOpId() });
    let lastErr = new Error(MSG_NETWORK), d1Down = false, outage = null, denied = false, onlyMain = false, declined = null, maybe = false, mainAlive = false;
    let list = candidates();
    const before = isWrite ? unsureBefore(action, params) : null;
    if (before && before.until <= now()) throw unsureError(MSG_UNSURE_WRITE + MSG_AFTER_CHECK);
    if (before) { params = Object.assign({}, params, { opId: before.opId }); list = list.filter(b => b.url === before.url); }
    if (only) list = backends.filter(b => b.url === only);
    const mainFirst = MAIN_FIRST.test(action) && backends.some(b => b.kind === 'cloudflare');
    if (mainFirst) list = list.filter(b => b.kind === 'cloudflare').concat(list.filter(b => b.kind !== 'cloudflare'));
 
    const unsureAt = b => { if (!isWrite) return; if (!WRITE_RETRY_SAFE.test(action)) { noteUnsure(action, params, b); throw unsureError('', b); } maybe = true; };
 
    const again = r => api(action, params, r, only).catch(e => { throw maybe && !(e && (e.uncertain || (e.code >= 400 && e.code < 500))) ? unsureError() : e; });
    for (const b of list) {
      if (mainFirst && b.kind !== 'cloudflare' && lastErr.code !== 501) { lastErr = new Error(MSG_MAIN_ONLY); onlyMain = true; break; }
      if (WORKER_ONLY.test(action) && b.kind !== 'cloudflare') { onlyMain = true; continue; }
      if (unsupported.has(b.url + '|' + action)) { onlyMain = true; lastErr = Object.assign(new Error('Akcja niedostępna na żadnym backendzie: ' + action), { code: 501 }); continue; }
      let token;
      try { token = await o.getToken(retried === true || retried === b.kind, b.kind); } catch (e) {
        if (!e || e.code !== 'no-fallback') throw e;
        denied = true; continue;
      }
      let res, body, timer = 0, timedOut = false;
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const limit = (o.timeouts || TIMEOUT_MS)[b.kind] || TIMEOUT_MS.gas;

      const deadline = new Promise((_, reject) => { timer = setTimeout(() => { timedOut = true; if (ctl) ctl.abort(); reject(new Error('timeout')); }, limit); });
      deadline.catch(() => {});
      const within = p => Promise.race([p, deadline]);
      try {
        res = await within(fetchImpl(b.url, requestFor(b, token, action, params, ctl ? ctl.signal : undefined)));
      } catch (e) {
        clearTimeout(timer);
        markDown(b.url);
        if (timedOut) {
          failed(b, action, 'przekroczony czas (' + Math.round(limit / 1000) + ' s)');
          if (isWrite) { noteUnsure(action, params, b); throw unsureError(MSG_TIMEOUT_WRITE, b); }
          lastErr = new Error(MSG_NETWORK); continue;
        }
        failed(b, action, 'brak połączenia'); lastErr = new Error(MSG_NETWORK);

        if (isWrite && declined) { noteUnsure(action, params, b); throw Object.assign(new Error(declined.message + '. Najpierw sprawdź, czy zmiana się nie zapisała.'), { code: declined.code, uncertain: true }); }
        if (isWrite && !WRITE_RETRY_SAFE.test(action) && b.kind === 'cloudflare') down('server');
        unsureAt(b);
        continue;
      }
      if (res.status >= 500) { clearTimeout(timer); markDown(b.url); failed(b, action, 'HTTP ' + res.status, res.status); lastErr = new Error(MSG_BAD_REPLY); unsureAt(b); continue; }
      try { body = await within(res.json()); } catch (e) {
        clearTimeout(timer);
        if (timedOut) { markDown(b.url); failed(b, action, 'przekroczony czas (' + Math.round(limit / 1000) + ' s)'); if (isWrite) { noteUnsure(action, params, b); throw unsureError(MSG_TIMEOUT_WRITE, b); } lastErr = new Error(MSG_NETWORK); continue; }
        markDown(b.url); failed(b, action, 'odpowiedź nie jest JSON-em'); lastErr = new Error(MSG_BAD_REPLY);
        if (!(res.status >= 400)) unsureAt(b);
        continue; }
      clearTimeout(timer);
      if (!body || typeof body !== 'object') { markDown(b.url); failed(b, action, 'nieoczekiwana odpowiedź'); lastErr = new Error(MSG_BAD_REPLY); unsureAt(b); continue; }
      markUp(b.url);
      const dbDown = !body.ok && body.code === D1_UNAVAILABLE;
      info = { url: b.url, kind: b.kind, label: backendLabel(b), fallback: b.url !== backends[0].url, at: now(),


        degraded: !!body.ok && (d1Down || !!(body.data && body.data.degraded)), outage };
      if (!dbDown) listeners.forEach(f => { try { f(info); } catch (e) {  } });
      if (!body.ok) {
        if (body.code === 401 && !retried) return again(b.kind);
        if (body.code === 401 && b.kind === 'gas') {

          if (d1Down && retried === 'gas') {
            let ok = true;
            try { await o.getToken('login', 'gas'); } catch (e) { if (!e || e.code !== 'no-fallback') throw e; ok = false; }
            if (ok) return again('login');
          }
          denied = true; continue;
        }


        if (body.code === 501) { onlyMain = true; if (b.kind === 'cloudflare') mainAlive = true; if (!VARYING_501.test(action)) unsupported.add(b.url + '|' + action); lastErr = Object.assign(new Error(body.error), { code: 501 }); continue; }

        if (dbDown) { d1Down = true; info.degraded = true; info.outage = outage = { limit: !!body.limit, untilMs: Number(body.untilMs) || 0 }; lastErr = Object.assign(new Error(body.error), { code: D1_UNAVAILABLE }); continue; }
        if (body.code >= 500 && body.code !== 503) failed(b, action, String(body.error || 'błąd serwera').slice(0, 150), body.code);
        const err = new Error(body.error + (before && body.uncertain ? MSG_AFTER_CHECK : ''));
        err.code = body.code;
        if (body.uncertain && isWrite) { err.uncertain = true; noteUnsure(action, params, b); }
        if (body.detail && typeof body.detail === 'object') err.detail = body.detail;




        if (body.code === 503 && b.kind === 'gas') { declined = err; continue; }
        throw err;
      }

      const d = body.data;
      if (isWrite && NO_REPEAT.includes(action) && d && d.ok === false && (d.unknown === true || d.code === 'pending')) {
        noteUnsure(action, params, b);
        return before ? { ...d, error: String(d.error || MSG_UNSURE_WRITE) + MSG_AFTER_CHECK } : d;
      }
      if (before) settledOp(before);
      return d;
    }
    if (maybe) throw unsureError();

    if (only && isWrite && (d1Down || denied)) throw unsureError('', { url: only });
    if (d1Down) {

      if (!denied && !before && (declined || onlyMain)) throw Object.assign(new Error(mainOnlyText(outage, isWrite)), { code: D1_UNAVAILABLE });
      throw down('db', outage);
    }
    if (declined) throw declined;
    if (!denied && lastErr.message !== MSG_NETWORK && lastErr.message !== MSG_BAD_REPLY) throw lastErr;
    if (mainAlive && !isOffline()) throw Object.assign(new Error(MSG_NO_BACKUP), { code: 501 });
    throw down('server');
  }

  return { api, allowRepeat, apiInfo: () => info, onInfo: cb => { listeners.push(cb); }, onDown: cb => { downListeners.push(cb); },
 
    state: () => ({ open: backends.filter(b => (breaker.get(b.url) || {}).openUntil > now()).map(b => b.url), unsupported: [...unsupported] }) };
}
//osa:h87b4fb66b000
