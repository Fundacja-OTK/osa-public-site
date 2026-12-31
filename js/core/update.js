


import { el } from './ui.js?v=hcbe944f0c1e4';

const scriptsIn = html => [...String(html || '').matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/g)].map(m => m[1]).join(' ');





export async function reloadBrings({ fetchImpl = (...a) => fetch(...a), page = location.href.split('#')[0], now = [...document.querySelectorAll('script[src]')].map(s => s.getAttribute('src')).join(' ') } = {}) {
  if (!/\?v=/.test(now)) return true;
  try {
    const res = await fetchImpl(page, { cache: 'no-store' });
    const next = res.ok ? scriptsIn(await res.text()) : '';
    return /\?v=/.test(next) && next !== now;
  } catch (e) { return false; }
}

export const POLL_MS = 10 * 60 * 1000;

 
export function parseVersion(js) {
  const m = /"version"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(String(js || ''));
  if (!m) return '';
  try { return JSON.parse('"' + m[1] + '"'); } catch (e) { return m[1]; }
}







export function watchVersion(o) {
  const fetchImpl = o.fetchImpl || ((...a) => fetch(...a));
  const url = o.url || 'config.js';
  const canLoad = o.canLoad || (async () => true);
  let found = false, suspected = false;
  const tell = async v => { if (!(await canLoad()) || found) return false; found = true; o.onNew(v); return true; };
  const suspect = async () => { suspected = true; return !found && tell(''); };
  async function check() {
    if (found) return false;
    if (suspected && await tell('')) return true;
    if (!o.current) return false;
    try {
      const res = await fetchImpl(url + (url.includes('?') ? '&' : '?') + 'v=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) return false;
      const v = parseVersion(await res.text());
      if (v && v !== o.current) return await tell(v);
    } catch (e) {  }
    return false;
  }
  if (!o.noTimer) (o.setTimer || ((f, ms) => setInterval(f, ms)))(check, POLL_MS);
  return { check, suspect };
}

 
export function showNewVersion({ canLeave, reload }) {
  if (document.getElementById('newVer')) return;
  const bar = el('div', { id: 'newVer', class: 'newver', role: 'status' },
    el('span', null, 'Jest nowa wersja panelu.'),
    el('button', { type: 'button', class: 'primary small', id: 'newVerReload', title: 'Wczytuje nową wersję. Jeśli masz niezapisane zmiany, najpierw zapytamy.', onclick: async () => { if (await canLeave()) reload(); } }, 'Odśwież'),
    el('button', { type: 'button', class: 'secondary small', id: 'newVerLater', title: 'Ukrywa ten komunikat do czasu odświeżenia strony', onclick: () => bar.remove() }, 'Później'));
  document.body.append(bar);
}
//osa:h4cce20580924
