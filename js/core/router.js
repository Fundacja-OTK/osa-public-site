


















function createRouter() {
  const modules = new Map();
  const hooks = { container: null, onRoute: null, onLoading: null, loading: null, fallback: null, failed: null, onNav: null, onMounted: null };
  let current = null;
  let leaveGuard = null, lastHash = null;
  const extraGuards = [];
  let resolveSeq = 0;


  const scrollMem = new Map(), cameFrom = new Map();
  let appNav = false, scrollJob = 0;
  if (typeof document !== 'undefined') document.addEventListener('click', ev => {
    const a = ev.target && ev.target.closest && ev.target.closest('a[href^="#"]');
    if (a && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && ev.button === 0) appNav = true;
  }, true);
  const pathOf = h => String(h || '').split('?')[0];
  function restoreScroll(y) {
    const job = ++scrollJob, t0 = Date.now();
    const stop = () => { scrollJob++; off(); };
    const off = () => { for (const e of ['wheel', 'touchstart', 'keydown']) removeEventListener(e, stop, true); };
    for (const e of ['wheel', 'touchstart', 'keydown']) addEventListener(e, stop, true);
    const tick = () => {
      if (job !== scrollJob) return;
      if (document.documentElement.scrollHeight - innerHeight >= y - 1) { scrollTo(scrollX, y); off(); return; }
      if (Date.now() - t0 > 3000) { off(); return; }
      requestAnimationFrame(tick);
    };
    tick();
  }
  function placeScroll(prev, next, fromApp) {
    if (prev == null || pathOf(prev) === pathOf(next)) return;
    const back = !fromApp || cameFrom.get(prev) === next;
    if (!cameFrom.has(next) || !back) cameFrom.set(next, prev);
    if (back && scrollMem.has(next)) restoreScroll(scrollMem.get(next));
    else { scrollJob++; scrollTo(scrollX, 0); }
  }




  let curIdx = 1, pos = 1, shown = null, asking = 0;
  const hashIn = u => { const i = String(u || '').indexOf('#'); return i < 0 ? '' : String(u).slice(i); };
  const idxOf = () => { const n = history.state && history.state.osaIdx; return Number.isInteger(n) ? n : null; };

  const navIdx = () => { try { const i = navigation.currentEntry.index; return Number.isInteger(i) && i >= 0 ? i : null; } catch (e) { return null; } };
  let posNav = null;
  const stamp = n => { pos = n; posNav = navIdx(); try { history.replaceState({ ...(history.state || {}), osaIdx: n }, ''); } catch (e) {  } };
  function onHash(ev) {
    if (!ev || !ev.oldURL) return again();
    if (!asking) shown = hashIn(ev.oldURL);
    const n = idxOf(), ni = navIdx(), back = n === null && ni !== null && posNav !== null && ni < posNav, pushed = n === null && !back;
    if (back) stamp(pos + ni - posNav); else if (pushed) stamp(pos + 1); else { pos = n; posNav = ni; }
    if (pos === curIdx) { if (asking) resolveSeq++; appNav = false; return undefined; }
    return resolve(pushed);
  }
  const again = () => { if (!asking) shown = location.hash; return resolve(); };
 
  function stay(pushed) {
    const d = curIdx - pos;
    if (pushed || !d) history.replaceState(history.state, '', shown);
    if (d) { pos = curIdx; if (posNav !== null) posNav += d; history.go(d); }
  }

  function register(mod) {
    if (!mod || !mod.id) throw new Error('Moduł bez id');
    modules.set(mod.id, mod);
    return mod;
  }
  const getModule = id => modules.get(id) || null;
  function prefetch(id) {
    const m = modules.get(id);
    if (m && m.load && !m.mount && m.prefetch) m.prefetch();
  }
  const listModules = () => [...modules.values()];

  function go(path, opts) {
    const h = '#/' + String(path).replace(/^[#/]+/, '');


    if (opts && opts.replace && lastHash !== null && !asking && idxOf() !== pos) return;
    appNav = true;
    if (opts && opts.replace && !asking) shown = location.hash;
    if (opts && opts.replace) history.replaceState(history.state, '', h); else if (location.hash !== h) location.hash = h;
    if (opts && opts.replace) resolve();
  }

  function containerFor(mod) {
    let el = document.getElementById('mod-' + mod.id);
    if (!el) {
      el = document.createElement('section');
      el.id = 'mod-' + mod.id;
      el.className = 'module';
      el.hidden = true;
      el.setAttribute('aria-label', mod.title || mod.id);
      hooks.container.append(el);
    }
    return el;
  }




  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('beforeunload', ev => { if (guardMessage('')) { ev.preventDefault(); ev.returnValue = ''; } });
  function guardMessage(hash) {
    for (const g of [leaveGuard, ...extraGuards]) { const m = g && g(hash); if (m) return m; }
    return null;
  }

 
  function switchTo(mod, el) {
    if (current && current.mod !== mod && current.el !== el) {
      try { current.mod.unmount && current.mod.unmount(); } catch (e) {  }
      current.el.hidden = true;
    }
    el.hidden = false;
  }

 
  function showLoading(stub, params) {
    if (!hooks.loading) return null;
    const el = containerFor(stub);
    switchTo(stub, el);
    current = { mod: stub, el };
    if (hooks.onLoading) { try { hooks.onLoading(stub, params); } catch (e) {  } }
    const box = hooks.loading();
    box.setAttribute('data-router-loading', '');
    el.prepend(box);
    return box;
  }

  const clearFailure = el => { for (const n of el.querySelectorAll(':scope > [data-router-error]')) n.remove(); };
 
  function showFailure(mod, el, err, phase) {
    try { console.error(err); } catch (e) {  }
    clearFailure(el);
    const retry = () => { clearFailure(el); again(); };
    let box = null;
    try { box = hooks.failed && hooks.failed({ mod, err, phase, retry }); } catch (e) { box = null; }
    if (!box) {
      box = document.createElement('div');
      box.className = 'notice error';
      box.textContent = 'Nie udało się ' + (phase === 'load' ? 'wczytać' : 'pokazać') + ' ekranu. ';
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'secondary'; b.textContent = 'Spróbuj ponownie'; b.onclick = retry;
      box.append(b);
    }
    box.setAttribute('data-router-error', phase);
    el.prepend(box);
  }

  async function resolve(pushed) {
    if (idxOf() === null) stamp(pos);
    const seq = ++resolveSeq;
    const from = shown;
    if (lastHash !== null && location.hash !== from) {
      const msg = guardMessage(location.hash);
      if (msg) {
        asking++;
        let leave = false;
        try { leave = await (await import('./confirm.js?v=hf025088611f5')).askConfirm(msg, { title: 'Opuścić stronę?', confirmLabel: 'Opuść' }); } finally { asking--; }
        if (seq !== resolveSeq) return;
        if (!leave) { appNav = false; stay(pushed); return; }
      }
    }
    const prevHash = lastHash, fromApp = appNav;
    appNav = false;
    if (prevHash != null && pathOf(prevHash) !== pathOf(location.hash)) { scrollMem.set(prevHash, scrollY); if (from) scrollMem.set(from, scrollY); }
    lastHash = location.hash;
    curIdx = pos; shown = location.hash;

    if (hooks.onNav && (prevHash == null || pathOf(prevHash) !== pathOf(location.hash))) { try { hooks.onNav(); } catch (e) {  } }
    const { id, parts, query } = parseHash(location.hash);
    const params = { parts, view: parts[0] || '', query };
    let mod = modules.get(id);
    if (mod && mod.load && !mod.mount) {
      const stub = mod, box = showLoading(stub, params);
      let err = null;
      try {
        const m = await stub.load();
        if (!m || typeof m.mount !== 'function') throw new Error('Moduł „' + id + '” nie ma funkcji mount');
        modules.set(id, m); mod = m;
      } catch (e) { err = e; }
      if (box) box.remove();
      if (seq !== resolveSeq) return;

      if (err) {
        const el = containerFor(stub);
        switchTo(stub, el); current = { mod: stub, el };
        showFailure(stub, el, err, 'load');
        return;
      }
    }
    if (!mod) { const d = hooks.fallback && hooks.fallback(); if (d) go(d, { replace: true }); return; }
    const el = containerFor(mod);
    switchTo(mod, el);
    current = { mod, el };
    clearFailure(el);
    if (hooks.onRoute) { try { hooks.onRoute(mod, params); } catch (e) { console.error(e); } }
    const failed = e => { if (seq === resolveSeq) showFailure(mod, el, e, 'mount'); else console.error(e); };
    try {
      const r = mod.mount(el, params);
      if (r && typeof r.then === 'function') r.then(null, failed);
      if (hooks.onMounted) { try { hooks.onMounted(mod, params, r); } catch (e) {  } }
    } catch (e) { failed(e); }
    if (seq === resolveSeq) placeScroll(prevHash, location.hash, fromApp);
  }

  function startRouter(o) {
    hooks.container = o.container; hooks.fallback = o.fallback; hooks.onRoute = o.onRoute || null;
    hooks.onLoading = o.onLoading || null; hooks.loading = o.loading || null; hooks.failed = o.failed || null;
    hooks.onNav = o.onNav || null; hooks.onMounted = o.onMounted || null;


    const scrollMode = m => { try { history.scrollRestoration = m; } catch (e) {  } };
    scrollMode('manual');
    window.addEventListener('pagehide', () => scrollMode('auto'));
    window.addEventListener('pageshow', ev => { if (ev.persisted) scrollMode('manual'); });
    window.addEventListener('hashchange', onHash);
    resolve();
  }

  return {
    register, getModule, prefetch, listModules, go, startRouter,
    setLeaveGuard: fn => { leaveGuard = fn; },
    addLeaveGuard: fn => { extraGuards.push(fn); },
    leaveMessage: () => guardMessage(location.hash),
  };
}

export function parseHash(hash) {
  const full = String(hash || '').replace(/^#\/?/, '');
  const qi = full.indexOf('?');
  const query = new URLSearchParams(qi < 0 ? '' : full.slice(qi + 1));
  const parts = (qi < 0 ? full : full.slice(0, qi)).split('/').filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch (e) { return p; } });
  return { id: parts[0] || '', parts: parts.slice(1), query };
}

const G = typeof globalThis !== 'undefined' ? globalThis : window;
const SELF = import.meta.url;
if (!G.__osaRouter) G.__osaRouter = Object.assign(createRouter(), { url: SELF });
else if (G.__osaRouter.url !== SELF) {

  try { window.dispatchEvent(new CustomEvent('osa:skew', { detail: { file: 'router.js' } })); } catch (e) {  }
}
const R = G.__osaRouter;

export const register = mod => R.register(mod);
export const getModule = id => R.getModule(id);
 
export const prefetch = id => R.prefetch(id);
export const listModules = () => R.listModules();
 
export const go = (path, opts) => R.go(path, opts);




export const placeMark = node => { const path = () => location.hash.split('?')[0], at = path(); return () => path() === at && (!node || node.isConnected); };
export const addLeaveGuard = fn => R.addLeaveGuard(fn);
 
export const leaveMessage = () => R.leaveMessage();







export const startRouter = o => R.startRouter(o);
//osa:h33e912fb8931
