







const warmed = new Set();

 
let index = null;
function graph() {
  const g = typeof window !== 'undefined' && window.OSA_MODGRAPH;
  if (!g || !Array.isArray(g.f) || !Array.isArray(g.d)) return null;
  if (!index) {
    index = new Map();
    g.f.forEach((f, i) => { try { index.set(new URL(f, document.baseURI).href, i); } catch (e) {  } });
  }
  return g;
}

 
export function closureOf(g, start) {
  const out = [], seen = new Set([start]), q = [start];
  while (q.length) for (const j of g.d[q.shift()] || []) if (!seen.has(j)) { seen.add(j); out.push(j); q.push(j); }
  return out;
}

export function warmModule(url) {
  try {
    const g = url && graph();
    if (!g) return 0;
    const i = index.get(url);
    if (i === undefined) return 0;
    let n = 0;
    for (const j of [i, ...closureOf(g, i)]) {
      const href = new URL(g.f[j], document.baseURI).href;
      if (warmed.has(href)) continue;
      warmed.add(href);
      if (document.querySelector('link[rel="modulepreload"][href="' + g.f[j].replace(/"/g, '') + '"]')) continue;
      const l = document.createElement('link');
      l.rel = 'modulepreload'; l.href = g.f[j];
      document.head.append(l); n++;
    }
    return n;
  } catch (e) { return 0; }
}

 
export function moduleUrlOf(loader, base) {
  const m = /\bimport\(\s*(['"])([^'"]+)\1\s*\)/.exec(String(loader));
  if (!m) return '';
  try { return new URL(m[2], base).href; } catch (e) { return ''; }
}

export const INTENT_DELAY_MS = 80;

export function prefetchOnIntent(root, onIntent) {
  if (!root) return;
  let timer = 0;
  const target = e => { const a = e.target && e.target.closest && e.target.closest('a[href^="#/"]'); return a && root.contains(a) ? a : null; };
  const fire = a => { try { onIntent(a.getAttribute('href')); } catch (e) {  } };
  root.addEventListener('pointerover', e => { const a = target(e); clearTimeout(timer); if (a) timer = setTimeout(() => fire(a), INTENT_DELAY_MS); });
  root.addEventListener('pointerout', () => clearTimeout(timer));
  root.addEventListener('focusin', e => { const a = target(e); if (a) fire(a); });
  root.addEventListener('touchstart', e => { const a = target(e); if (a) fire(a); }, { passive: true });
}






export function keepFiles() {
  try {
    const g = graph(), sw = navigator.serviceWorker;
    if (!g || !sw || !window.isSecureContext) return;
    if (!g.sw) {
      const home = new URL('./', document.baseURI).href;
      sw.getRegistration().then(r => r && r.scope === home && r.unregister()).then(() => caches.keys()).then(ks => Promise.all(ks.filter(k => k.startsWith('osa-files-')).map(k => caches.delete(k)))).catch(() => {  });
      return;
    }
    sw.register('sw.js', { updateViaCache: 'none' }).then(r => r.update().catch(() => {})).then(() => sw.ready).then(r => {
      const keep = performance.getEntriesByType('resource').map(e => e.name).filter(u => /\?v=h[0-9a-f]{12}$/.test(u));
      if (r.active && keep.length) r.active.postMessage({ keep });
    }).catch(() => {  });
  } catch (e) {  }
}





export function warmLater(loader, base, delayMs = 1500) {
  const c = typeof navigator !== 'undefined' && navigator.connection;
  if (c && (c.saveData || /2g/.test(c.effectiveType || ''))) return;
  const run = () => warmModule(moduleUrlOf(loader, base));
  setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(run, { timeout: 3000 }) : run()), delayMs);
}






export const PART_ERROR = 'Nie udało się wczytać tej części panelu. Sprawdź internet i spróbuj ponownie. Jeśli to nie pomoże, odśwież stronę — mogła wejść nowa wersja panelu.';
export function part(loader, base) {
  let p = null;
  const o = {
    now: null,
    get() {
      if (!p) {
        warmModule(moduleUrlOf(loader, base));
        p = importRetry(loader, base).then(m => (o.now = m));
        p.catch(() => { p = null; });
      }
      return p.catch(e => { throw Object.assign(new Error(PART_ERROR), { code: 'part', cause: e }); });
    },
    warm: () => { if (!o.now) warmLater(loader, base); },
  };
  return o;
}





function checkSkew() {
  try {
    if (!graph()) return;
    if (performance.getEntriesByType('resource').some(e => /\/js\/[\w./-]+\.js\?v=h[0-9a-f]{12}$/.test(e.name) && !index.has(e.name))) window.dispatchEvent(new CustomEvent('osa:skew', { detail: { file: 'js' } }));
  } catch (e) {  }
}






export const RETRY_DELAY_MS = 400;
export async function importRetry(loader, base, delayMs = RETRY_DELAY_MS) {
  try { const m = await loader(); checkSkew(); return m; } catch (first) {
    const url = moduleUrlOf(loader, base);
    if (!url) throw first;
    await new Promise(r => setTimeout(r, delayMs));
    return import(url + (url.includes('?') ? '&' : '?') + 'retry=' + Date.now());
  }
}
//osa:ha4b14720bd97
