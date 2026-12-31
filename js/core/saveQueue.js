


















export const DELAYS = [2000, 5000, 15000, 60000];
export const MAX_ITEMS = 200;
 
export const STALE_MS = 10 * 60 * 1000;
export const MSG_OFFLINE = 'brak zasięgu — wyśle się po powrocie sieci';
export const MSG_AUTH = 'sesja wygasła — zaloguj się ponownie, zapis czeka';

const codeOf = e => (e && typeof e.code === 'number' ? e.code : (e && /^\d{3}$/.test(String(e.code || '')) ? Number(e.code) : 0));
 
export function isPermanent(e) {
  const c = codeOf(e);
  return c >= 400 && c < 500 && c !== 401 && c !== 408 && c !== 429;
}
 
export const isNetError = e => !!e && (e.code == null || e.code === 'timeout');

const delayFor = tries => DELAYS[Math.min(Math.max(tries, 1), DELAYS.length) - 1];
const browserOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;



const G = typeof globalThis !== 'undefined' ? globalThis : {};
export function createNetStatus(win) {
  const queues = new Map();
  let failed = false;
  const ns = {
    get offline() { return failed || browserOffline(); },
    setOffline(v) { if (failed !== !!v) { failed = !!v; ns.notify(); } },
    register(key, q, meta) { queues.set(key, { q, label: (meta && meta.label) || '', href: (meta && meta.href) || '' }); ns.notify(); },
    unregister(key) { if (queues.delete(key)) ns.notify(); },
 
    list() { return [...queues].map(([key, x]) => ({ key, label: x.label, href: x.href, q: x.q, items: x.q.items() })).filter(x => x.items.length); },
    waiting() { let n = 0; for (const x of queues.values()) n += x.q.pending().length; return n; },
    rejected() { let n = 0; for (const x of queues.values()) n += x.q.failed().length; return n; },
    authWait() { for (const x of queues.values()) if (x.q.authWait && x.q.authWait()) return true; return false; },
    retryAll() { for (const x of queues.values()) x.q.retry(); },
 
    clearAll() { for (const x of queues.values()) x.q.clear(); },
    notify() { if (win && win.dispatchEvent && typeof CustomEvent === 'function') { try { win.dispatchEvent(new CustomEvent('osa-net', { detail: ns })); } catch (e) {  } } },
  };
  if (win && win.addEventListener) {
    win.addEventListener('online', () => { failed = false; ns.notify(); });
    win.addEventListener('offline', () => ns.notify());

    win.addEventListener('beforeunload', ev => { if (ns.waiting()) { ev.preventDefault(); ev.returnValue = ''; } });
  }
  return ns;
}
export const netStatus = G.__osaNet || (G.__osaNet = createNetStatus(typeof window !== 'undefined' ? window : null));

export function createSaveQueue(o) {
  const key = o.key || 'osa-save-queue';
  const now = o.now || (() => Date.now());
  const T = o.timers || { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: id => clearTimeout(id) };
  const prefix = o.opPrefix == null ? 'pwm-' : String(o.opPrefix);
  const allow = Array.isArray(o.allow) ? new Set(o.allow) : null;
  const isOffline = o.isOffline || browserOffline;
  const net = o.net === undefined ? netStatus : o.net;
  let store = o.storage;
  if (store === undefined) { try { store = typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { store = null; } }
  let items = [], timer = null, busy = false, stopped = false, authWait = false, seq = 0;
  const WHO = key + '-who';
  const owner = o.owner ? String(o.owner).toLowerCase() : null;

  const persist = () => {
    if (!store) return;
    try { store.setItem(key, JSON.stringify(items)); if (owner) store.setItem(WHO, owner); } catch (e) {  }
  };
  const emit = () => {
    if (o.onChange) { try { o.onChange(api); } catch (e) {  } }
    if (net) net.notify();
  };
  const rnd = () => Math.random().toString(36).slice(2, 8);
  const newId = () => 'q' + now().toString(36) + (++seq).toString(36) + rnd();



  try {
    const who = store && store.getItem(WHO);
    if (owner && who && who !== owner) { store.removeItem(key); store.removeItem(WHO); }
    const raw = store && store.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    if (Array.isArray(arr)) items = arr.filter(i => i && i.qid && i.action && i.params && (!allow || allow.has(i.action))).slice(0, MAX_ITEMS).map(i => ({ ...i, state: i.state === 'sending' ? 'pending' : i.state }));
  } catch (e) { items = []; }

  const clearTimer = () => { if (timer != null) { T.clearTimeout(timer); timer = null; } };
  function schedule(ms) { clearTimer(); if (!stopped) timer = T.setTimeout(() => { timer = null; pump(); }, Math.max(0, ms)); }

  async function pump() {
    if (busy || stopped || authWait) return;
    const it = items.find(i => i.state !== 'rejected');
    if (!it) return;
    if (it.state === 'retry' && (it.nextAt || 0) > now()) { schedule(it.nextAt - now()); return; }
    if (isOffline()) {
      if (it.state !== 'retry' || it.error !== MSG_OFFLINE) { it.state = 'retry'; it.error = MSG_OFFLINE; it.nextAt = 0; persist(); emit(); }
      schedule(DELAYS[DELAYS.length - 1]); return;
    }
    busy = true; clearTimer();
    it.state = 'sending'; it.error = it.error || ''; persist(); emit();
    let ok = false, err = null, res;
    try { res = await o.send(it); ok = true; } catch (e) { err = e; }
    busy = false;
    if (net) net.setOffline(!ok && isNetError(err));
    if (!items.includes(it)) { if (!stopped) pump(); return; }
    if (ok) { items = items.filter(i => i !== it); if (o.onSent) { try { o.onSent(it, res); } catch (e) {  } } }
    else if (codeOf(err) === 401) { authWait = true; it.state = 'retry'; it.error = MSG_AUTH; it.nextAt = 0; }
    else if (isPermanent(err)) { it.state = 'rejected'; it.error = String((err && err.message) || 'Zapis odrzucony').slice(0, 300); }
    else { it.tries = (it.tries || 0) + 1; it.state = 'retry'; it.error = isNetError(err) ? MSG_OFFLINE : String((err && err.message) || 'brak połączenia').slice(0, 300); it.nextAt = now() + delayFor(it.tries); }
    persist(); emit();
    pump();
  }

  const onOnline = () => api.retry();
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('online', onOnline);

  const api = {
    key,
    add({ id, label, action, params }) {
      if (allow && !allow.has(action)) throw new Error('Akcja „' + action + '” nie może iść przez kolejkę zapisu (tylko zapisy bezwzględne: ' + [...allow].join(', ') + ').');
      if (items.length >= MAX_ITEMS) throw new Error('Kolejka zapisu jest pełna (' + MAX_ITEMS + ') — poczekaj, aż się wyśle, albo odrzuć nieudane.');
      const qid = newId();
      const it = { qid, id: String(id == null ? '' : id), label: String(label || ''), action, params: { ...params, opId: (prefix + qid).slice(0, 80) }, state: 'pending', tries: 0, error: '', at: now(), nextAt: 0 };
      items.push(it); persist(); emit(); pump();
      return it;
    },
    items: () => items.map(i => ({ ...i, params: { ...i.params } })),
    pending: () => items.filter(i => i.state !== 'rejected').map(i => ({ ...i })),
    failed: () => items.filter(i => i.state === 'rejected').map(i => ({ ...i })),
 
    authWait: () => authWait,
 
    retry(itemId) {
      let changed = authWait; authWait = false;
      for (const i of items) {
        if (itemId != null ? i.qid === itemId : i.state === 'retry') {
          if (i.state === 'sending') continue;
          i.state = 'pending'; i.nextAt = 0; if (itemId != null) { i.tries = 0; i.error = ''; } changed = true;
        }
      }
      if (changed) { persist(); emit(); }
      pump();
    },
    drop(itemId) { const n = items.length; items = items.filter(i => i.qid !== itemId); if (items.length !== n) { persist(); emit(); } pump(); },
 
    clear() { items = []; authWait = false; clearTimer(); if (store) { try { store.removeItem(key); store.removeItem(WHO); } catch (e) {  } } emit(); },
    stop() { stopped = true; clearTimer(); if (net) net.unregister(key); if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('online', onOnline); },
  };
  if (net) net.register(key, api, { label: o.label, href: o.href });
  Promise.resolve().then(() => { emit(); pump(); });
  return api;
}
//osa:hd158bb63a510
