


export const RECENT_KEY = 'osa-recent';
export const RECENT_MAX = 8;
export const RECENT_DAYS = 7;
export const TYPES = {
  screen: { icon: 'sliders', name: 'Ekran' },
  order: { route: 'zamowienia', icon: 'bag', name: 'Zamówienie' },
  client: { route: 'klienci', icon: 'user', name: 'Klient' },
  product: { route: 'produkty', icon: 'box', name: 'Produkt' },
};

const keyOf = e => e.t + ':' + e.id;
 
export function hashOf(e) {
  if (e.t === 'screen') return '#/' + (e.path || e.id);
  return '#/' + TYPES[e.t].route + '/' + encodeURIComponent(e.id);
}

const REC_TYPE = { zamowienia: 'order', klienci: 'client', produkty: 'product' };
 
export function recordTitle(modId, parts, list) {
  const t = REC_TYPE[modId], id = parts && parts[0];
  if (!t || !id) return '';
  const e = (list || []).find(x => x && x.t === t && String(x.id) === String(id));
  if (!e || !e.label) return '';
  return t === 'order' ? 'Zamówienie ' + e.label : e.label;
}

 
export const pendingTitle = (modId, parts) => (REC_TYPE[modId] && parts && /^\d{1,12}$/.test(String(parts[0] || '')) ? TYPES[REC_TYPE[modId]].name : '');





export function tabTitle(modId, parts, list, screenTitle) {
  const id = parts && parts[0];
  const own = modId === 'klienci' ? (id && /^\d{1,12}$/.test(String(id)) ? 'Klient nr ' + id : '') : recordTitle(modId, parts, list);
  const base = own || String(screenTitle || '').trim();
  const t = base ? base + ' — Panel OSA' : 'Panel OSA';
  return t.length > 80 ? t.slice(0, 79) + '…' : t;
}

 
export function addRecent(list, entry, max, now) {
  if (!entry || !TYPES[entry.t] || entry.id == null || entry.id === '') return list || [];
  const e = { t: entry.t, id: String(entry.id), label: String(entry.label || entry.id).slice(0, 80), ts: now || Date.now() };
  if (entry.path) e.path = String(entry.path);
  return [e, ...(list || []).filter(x => keyOf(x) !== keyOf(e))].slice(0, max || RECENT_MAX);
}

 
export const fresh = (l, now) => (Array.isArray(l) ? l.filter(e => e && TYPES[e.t] && e.id != null && (!e.ts || (now || Date.now()) - e.ts <= RECENT_DAYS * 864e5)).slice(0, RECENT_MAX) : []);
const sane = l => fresh(l);

function ls() { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch (e) { return null; } }

export function loadRecents(storage) {
  try { const s = storage || ls(); return s ? sane(JSON.parse(s.getItem(RECENT_KEY) || '[]')) : []; } catch (e) { return []; }
}
export function saveRecents(list, storage) { try { const s = storage || ls(); if (s) s.setItem(RECENT_KEY, JSON.stringify(list)); } catch (e) {  } }

function changed() { try { if (typeof window !== 'undefined') window.dispatchEvent(new Event('osa-recents')); } catch (e) {  } }

 
export function noteVisit(entry, storage) { saveRecents(addRecent(loadRecents(storage), entry), storage); changed(); }
export function clearRecents(storage) { saveRecents([], storage); changed(); }

export const RECENT_OWNER_KEY = 'osa-recent-who';




export function bindRecents(login, storage) {
  const who = String(login || '').trim().toLowerCase();
  if (!who) return false;
  try {
    const s = storage || ls(); if (!s) return false;
    const prev = s.getItem(RECENT_OWNER_KEY);
    if (prev === who) return false;
    const had = !!s.getItem(RECENT_KEY) && s.getItem(RECENT_KEY) !== '[]';

    s.setItem(RECENT_KEY, '[]'); s.setItem(RECENT_OWNER_KEY, who);
    if (had) changed();
    return had;
  } catch (e) { return false; }
}
 
export function forgetRecents(storage) {
  try { const s = storage || ls(); if (s) { s.removeItem(RECENT_KEY); s.removeItem(RECENT_OWNER_KEY); } } catch (e) {  }
}


export function parseOrderQuery(q) {
  const m = /^#?\s*(\d{1,9})\s*(?:\/\s*(\d{4}))?$/.exec(String(q == null ? '' : q).trim());
  return m ? { num: String(Number(m[1])), year: m[2] ? Number(m[2]) : null } : null;
}

 
export function yearNote(res) {
  return res && res.found && res.fallback ? res.number + ' — w tym roku jeszcze nie ma nr ' + res.num : '';
}




export const LISTBACK_KEY = 'osa-listback';
const ss = () => { try { return typeof sessionStorage !== 'undefined' ? sessionStorage : null; } catch (e) { return null; } };
const okHash = (modId, h) => typeof h === 'string' && /^[a-z0-9-]+$/.test(modId || '') && h.length <= 600 && (h === '#/' + modId || h.startsWith('#/' + modId + '?'));
function readAll(s) { try { const o = JSON.parse(s.getItem(LISTBACK_KEY) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }

 
export function rememberList(modId, hash, storage) {
  if (!okHash(modId, hash)) return;
  try { const s = storage || ss(); if (!s) return; const o = readAll(s); if (o[modId] === hash) return; o[modId] = hash; s.setItem(LISTBACK_KEY, JSON.stringify(o)); } catch (e) {  }
}
 
export function listHashOf(modId, storage) {
  try { const s = storage || ss(); if (!s) return ''; const h = readAll(s)[modId]; return okHash(modId, h) ? h : ''; } catch (e) { return ''; }
}
export function forgetLists(storage) { try { const s = storage || ss(); if (s) s.removeItem(LISTBACK_KEY); } catch (e) {  } }

const NOT_FILTER = new Set(['page', 'size', 'sort', 'dir']);
 
export function listInfo(hash) {
  const qs = String(hash || '').split('?')[1] || '';
  let filters = 0, page = 1;
  for (const [k, v] of new URLSearchParams(qs)) { if (k === 'page') page = Math.max(1, parseInt(v, 10) || 1); else if (!NOT_FILTER.has(k) && String(v).trim() !== '') filters++; }
  return { filters, page };
}
const filtr = n => n === 1 ? '1 filtr' : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? n + ' filtry' : n + ' filtrów');
 
export function backLabel(title, hash, filterCount) {
  const i = listInfo(hash), n = typeof filterCount === 'number' ? filterCount : i.filters;
  return [title, ...(n > 0 ? [filtr(n)] : []), ...(i.page > 1 ? ['str. ' + i.page] : [])].join(' · ');
}


const handed = new Map();
export const handQ = (route, q) => { handed.set(route, String(q)); };
export const takeQ = route => { const q = handed.get(route) || ''; handed.delete(route); return q; };










const SNAPS_MAX = 60;
const pathOf = h => String(h || '').split('?')[0];

 
export function createListMem(env) {
  const snaps = new Map(), last = new Map(), run = Math.random().toString(36).slice(2, 10);
  let at = env.hash(), own = null, prev = '', menuTo = '', viaMenu = false, seq = 0;
  const filled = m => Object.values(m || {}).some(v => v);
  return {
 
    markOwn(key, hash, mem) { own = hash === env.hash() ? null : { key, hash, mem: { ...mem } }; },
 
    clicked(hash) { menuTo = hash; },




    moved(from, to) { if (at !== to || from !== prev) { prev = from; viaMenu = !!menuTo && menuTo === to; } at = to; menuTo = ''; if (own && own.hash !== to) own = null; },
 
    recall(key) {
      const hash = env.hash(), o = own, st = env.state(), s = st && snaps.get(st.lvm), l = last.get(key);
      own = null;
      if (at !== hash) { prev = at; at = hash; viaMenu = !!menuTo && menuTo === hash; menuTo = ''; }
      if (o && o.key === key && o.hash === hash) return { ...o.mem };
      if (s && s.key === key) return { ...s.mem };
      if (l && l.hash === hash && !viaMenu && pathOf(prev).startsWith(pathOf(hash) + '/')) return { ...l.mem };
      return {};
    },
 
    remember(key, mem) {
      const hash = env.hash(), st = env.state() || {}, cur = snaps.get(st.lvm);
      own = null;
      last.set(key, { hash, mem: { ...mem } });
      if (cur && cur.key === key) { cur.mem = { ...mem }; return; }
      if (!filled(mem)) return;
      const token = run + (++seq);
      snaps.set(token, { key, mem: { ...mem } });
      if (snaps.size > SNAPS_MAX) snaps.delete(snaps.keys().next().value);
      env.setState({ ...st, lvm: token });
    },
  };
}

const web = typeof window !== 'undefined' && !!window.addEventListener && typeof history !== 'undefined' && typeof document !== 'undefined' && !!document.addEventListener;
export const listMem = createListMem(web
  ? { hash: () => location.hash, state: () => history.state, setState: s => { try { history.replaceState(s, '', location.href); } catch (e) {  } } }
  : { hash: () => '', state: () => null, setState: () => {} });
if (web) {
  document.addEventListener('click', ev => {
    const a = ev.target && ev.target.closest && ev.target.closest('a[href^="#"]');
    if (a) listMem.clicked(a.closest('#sidebar') ? a.getAttribute('href') : '');
  }, true);
  const h = u => { const i = String(u || '').indexOf('#'); return i < 0 ? '' : String(u).slice(i); };
  window.addEventListener('hashchange', ev => listMem.moved(h(ev.oldURL), h(ev.newURL)), true);
}
//osa:ha827f72bb4cb
