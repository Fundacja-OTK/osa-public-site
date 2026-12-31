



















import { api, ENV } from './client.js?v=h05b4f10cf3f5';
import { sessionLogin } from './auth.js?v=h9cc419d32742';

export const DEFAULT_TTL = 60 * 1000;
export const KEY_PREFIX = 'osa-c:';
const MAX_STORED = 256 * 1024;

 
const SAFE_RES = new Set(['kategorie', 'statusy', 'dostawy', 'atrybuty', 'producenci', 'platnosci-formy']);
export const PERSIST = {
  'products:facets': () => true,
  'products:dicts': () => true,
  'res:options': p => SAFE_RES.has(p && p.res),
  'shipping:meta': () => true,
};

const mem = new Map();
const inflight = new Map();

const stable = v => (v && typeof v === 'object' ? (Array.isArray(v) ? '[' + v.map(stable).join(',') + ']'
  : '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}') : JSON.stringify(v === undefined ? null : v));
export const cacheKey = (action, params) => action + '|' + stable(params || {});
const persistable = (action, params, personal) => personal === false && !!PERSIST[action] && !!PERSIST[action](params || {});
const login = () => { try { return String(sessionLogin() || ''); } catch (e) { return ''; } };

function readStored(key) {
  try {
    const raw = sessionStorage.getItem(KEY_PREFIX + key);
    if (!raw) return null;
    const e = JSON.parse(raw);
    return e && e.v === (ENV.version || '') && e.u === login() && typeof e.at === 'number' ? { at: e.at, data: e.data, stored: true } : null;
  } catch (e) { return null; }
}
function writeStored(key, entry) {
  try {
    const raw = JSON.stringify({ v: ENV.version || '', u: login(), at: entry.at, data: entry.data });
    if (raw.length <= MAX_STORED) sessionStorage.setItem(KEY_PREFIX + key, raw);
  } catch (e) {  }
}

function entryOf(action, params, personal) {
  const key = cacheKey(action, params);
  let e = mem.get(key);
  if (!e && persistable(action, params, personal)) { e = readStored(key); if (e) mem.set(key, e); }
  return e || null;
}

function fetchFresh(action, params, personal) {
  const key = cacheKey(action, params);
  if (inflight.has(key)) return inflight.get(key);
  const p = api(action, params).then(data => {
    const e = { at: Date.now(), data, stamp: data && data.stamp != null ? data.stamp : undefined };
    mem.set(key, e);
    if (persistable(action, params, personal)) writeStored(key, e);
    return data;
  });
  inflight.set(key, p);
  const drop = () => { if (inflight.get(key) === p) inflight.delete(key); };
  p.then(drop, drop);
  return p;
}

export function cachedRead(action, params, opts) {
  const o = opts || {}, ttl = o.ttl === undefined ? DEFAULT_TTL : o.ttl, personal = o.personal !== false;
  if (o.fresh) return fetchFresh(action, params, personal);
  const e = entryOf(action, params, personal);
  const sameStamp = o.stamp == null || (e && e.stamp === o.stamp);
  if (e && !e.stored && sameStamp && Date.now() - e.at < ttl) return Promise.resolve(e.data);
  if (e && typeof o.onUpdate === 'function') {
    const before = JSON.stringify(e.data);
    fetchFresh(action, params, personal).then(d => { if (JSON.stringify(d) !== before) o.onUpdate(d); }).catch(() => {  });
    return Promise.resolve(e.data);
  }
  return fetchFresh(action, params, personal);
}

export function peekCached(action, params, opts) {
  const o = opts || {}, ttl = o.ttl === undefined ? DEFAULT_TTL : o.ttl;
  const e = entryOf(action, params, o.personal !== false);
  return e ? { data: e.data, at: e.at, stale: !!e.stored || Date.now() - e.at >= ttl } : null;
}

export function invalidate(prefix) {
  const p = String(prefix || '');
  for (const k of [...mem.keys()]) if (k.startsWith(p)) mem.delete(k);
  try { for (let i = sessionStorage.length - 1; i >= 0; i--) { const k = sessionStorage.key(i); if (k && k.startsWith(KEY_PREFIX + p)) sessionStorage.removeItem(k); } } catch (e) {  }
}

export function clearReadCache() { invalidate(''); }
//osa:hc09e746af806
