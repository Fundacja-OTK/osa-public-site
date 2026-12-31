




import { deliver } from './delivery.js?v=h8ff1d4439467';

export const FLUSH_MS = 60000;
export const MAX_ROWS = 20;
const SELLY_RE = /^[a-z0-9][a-z0-9._-]{0,59}$/i;

 
export function sellyRouteOf(href, adminUrl, base) {
  let u, a;
  try { u = new URL(href, base || 'http://x.invalid/'); a = new URL(adminUrl); } catch (e) { return null; }
  if (u.host !== a.host || !u.pathname.startsWith(a.pathname)) return null;
  const route = u.searchParams.get('a') || 'start';
  return SELLY_RE.test(route) ? route.toLowerCase() : null;
}

 
const TEXT_ID = new Set(['kupony']);
export const hideTextId = path => { const s = String(path || '').split('/'), i = s[0] === '' ? 1 : 0; if (TEXT_ID.has(s[i]) && s[i + 1] && s[i + 1] !== 'nowy') s[i + 1] = ':id'; return s.join('/'); };

 
export function panelRouteOf(hash) {
  const path = hideTextId(String(hash || '').replace(/^#/, '').split('?')[0].split('#')[0]);
  const segs = path.split('/').filter(Boolean).slice(0, 6).map(s => (/\d/.test(s) || s.length > 30 ? ':id' : s.toLowerCase()));
  return ('/' + segs.join('/')).slice(0, 80);
}

 
export function createExitCounter(o) {
  const now = o.now || Date.now;
  const setTimer = o.setTimer || ((f, ms) => setTimeout(f, ms));
  const pending = new Map();
  let timer = null, last = 0, inFlight = false;

  const schedule = () => { if (!timer && pending.size) timer = setTimer(() => { timer = null; flush(); }, Math.max(1000, last + FLUSH_MS - now())); };

  function note(sellyRoute, panelRoute) {
    const k = sellyRoute + '\n' + panelRoute;
    if (!pending.has(k) && pending.size >= MAX_ROWS) return;
    pending.set(k, Math.min(50, (pending.get(k) || 0) + 1));
    schedule();
  }

  async function flush(force) {
    if (inFlight || !pending.size) return false;
    if (!force && now() - last < FLUSH_MS && last) { schedule(); return false; }
    const rows = [...pending].map(([k, n]) => { const [s, p] = k.split('\n'); return { s, p, n }; });
    pending.clear();
    last = now(); inFlight = true;
    try { await o.send(rows); } catch (e) {  }
    inFlight = false;
    schedule();
    return true;
  }

  return { note, flush, pendingCount: () => pending.size };
}

 
export function initSellyExits({ config, getToken, hasToken, getAdminUrl }) {
  const adminUrl = () => getAdminUrl();
  const c = createExitCounter({
    send: rows => deliver({ config, only: 'A', getToken: (f, k) => (hasToken() ? getToken(f, k) : Promise.reject(new Error('niezalogowany'))),
      action: 'client:exits', params: { rows }, fetchImpl: (u, opts) => fetch(u, { ...opts, keepalive: true }) }),
  });
  const note = href => { try { const s = sellyRouteOf(href, adminUrl(), location.href); if (s) c.note(s, panelRouteOf(location.hash)); } catch (e) {  } };
  const onClick = ev => {
    if (ev.button > 1) return;
    const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (a) note(a.getAttribute('href'));
  };
  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onClick, true);

  const open = window.open;
  window.open = function (u, ...rest) { if (u) note(String(u)); return open.call(this, u, ...rest); };

  if (perf.on) perf.setSender(m => deliver({ config, only: 'A', getToken: (f, k) => (hasToken() ? getToken(f, k) : Promise.reject(new Error('niezalogowany'))),
    action: 'perf:note', params: { m }, fetchImpl: (u, opts) => fetch(u, { ...opts, keepalive: true }) }));
  const hide = () => { if (document.visibilityState === 'hidden') { c.flush(true); perf.flush(); } };
  document.addEventListener('visibilitychange', hide);
  window.addEventListener('pagehide', () => { c.flush(true); perf.flush(); });
  return c;
}










export const PERF_MAX_ROWS = 20, PERF_SEND_EVERY = 10, PERF_QUIET_MS = 400, PERF_COLD_MAX_MS = 15000, PERF_MAX_MS = 120000;
export const PERF_SAMPLE_DEFAULT = 5, PERF_SAMPLE_KEY = 'osa-perf-sample';
const NETS = ['4g', '3g', '2g', 'slow-2g'];
const SEG_RE = /^[a-z][a-z-]{0,29}$/;

 
export function perfRoute(mod, parts) {
  if (!mod || typeof mod.id !== 'string' || !SEG_RE.test(mod.id)) return 'inne';
  const p = parts && parts[0];
  if (!p) return mod.id;
  return mod.id + '/' + (Array.isArray(mod.routes) && mod.routes.includes(p) && SEG_RE.test(p) ? p : ':id');
}

 
export function perfSampled(n, storage, rand) {
  n = n == null ? PERF_SAMPLE_DEFAULT : Number(n);
  if (!(n >= 1)) return false;
  let v = null;
  try { v = storage && storage.getItem(PERF_SAMPLE_KEY); } catch (e) { v = null; }
  if (v !== '1' && v !== '0') { v = (rand || Math.random)() < 1 / n ? '1' : '0'; try { if (storage) storage.setItem(PERF_SAMPLE_KEY, v); } catch (e) {  } }
  return v === '1';
}

const clampMs = v => Math.max(0, Math.min(PERF_MAX_MS, Math.round(v)));

 
export function createPerfCollector(o) {
  const now = o.now, setTimer = o.setTimer || ((f, ms) => setTimeout(f, ms)), clearTimer = o.clearTimer || (t => clearTimeout(t));
  const on = !!o.on, pending = [];
  let nav = null, first = true, last = 0, inFlight = false, send = o.send || null;

  function finish(n) {
    if (!n || n !== nav) return;
    nav = null; clearTimer(n.timer); clearTimer(n.guard);
    if (!n.route || n.frame < 0 || !n.mounted || n.inflight) return;
    const content = Math.max(n.frame, n.lastEnd) - n.t0;
    if (content > PERF_MAX_MS) return;
    if (pending.length < PERF_MAX_ROWS) {
      pending.push({ r: n.route, f: clampMs(n.frame - n.t0), c: clampMs(content), a: clampMs(n.apiMs), n: Math.min(50, n.n),
        net: NETS.includes(o.net && o.net()) ? o.net() : '?', mob: !!(o.mobile && o.mobile()), cold: n.cold });
    }
    if (pending.length >= PERF_SEND_EVERY) flush();
  }
  function check(n) {
    if (n !== nav || !n.mounted || n.inflight || n.frame < 0) return;
    clearTimer(n.timer);
    n.timer = setTimer(() => finish(n), PERF_QUIET_MS);
  }
 
  function start() {
    if (!on) return;
    const inherit = !!(nav && nav.cold && nav.frame < 0);
    if (nav) finish(nav);
    const t = now(), cold = inherit || (first && t < PERF_COLD_MAX_MS && !(o.interacted && o.interacted()));
    first = false;
    nav = { t0: cold ? 0 : t, cold, route: '', frame: -1, mounted: false, n: 0, apiMs: 0, inflight: 0, lastEnd: 0, timer: null, guard: null };
    const n = nav;
    n.guard = setTimer(() => { if (nav === n) { nav = null; clearTimer(n.timer); } }, PERF_MAX_MS);
  }
 
  function mounted(route, r) {
    const n = nav;
    if (!n || n.frame >= 0) return;
    n.route = route; n.frame = now();
    const done = () => { n.mounted = true; check(n); };
    if (r && typeof r.then === 'function') r.then(done, () => { if (nav === n) finish(n); }); else done();
  }
 
  function apiStart() {
    const n = nav;
    if (!n) return null;
    const t = now();
    n.inflight++; n.n++; clearTimer(n.timer);
    return () => { n.inflight--; n.apiMs += now() - t; n.lastEnd = now(); check(n); };
  }
  async function flush() {
    if (!send || inFlight || !pending.length || (last && now() - last < 60000)) return false;
    const rows = pending.splice(0, PERF_MAX_ROWS);
    last = now(); inFlight = true;
    try { await send(rows); } catch (e) {  }
    inFlight = false;
    return true;
  }
  return { on, start, mounted, apiStart, flush, setSender: f => { send = f; }, pending: () => pending.slice() };
}

const PG = typeof globalThis !== 'undefined' ? globalThis : {};
function browserPerf() {
  if (PG.__osaPerf) return PG.__osaPerf;
  let on = false, touched = false;
  try { on = typeof performance !== 'undefined' && perfSampled((PG.OSA_CONFIG || {}).perfSample, PG.sessionStorage); } catch (e) { on = false; }
  if (on && typeof document !== 'undefined') for (const e of ['keydown', 'pointerdown']) document.addEventListener(e, () => { touched = true; }, { capture: true, once: true });
  return (PG.__osaPerf = createPerfCollector({ on, now: () => performance.now(), interacted: () => touched,
    net: () => { const c = PG.navigator && PG.navigator.connection; return c && c.effectiveType; },
    mobile: () => typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches }));
}
export const perf = browserPerf();
//osa:had35af1fa311
