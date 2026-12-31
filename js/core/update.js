


import { el } from './ui.js?v=hcbe944f0c1e4';

export const POLL_MS = 10 * 60 * 1000;

 
export function parseVersion(js) {
  const m = /"version"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(String(js || ''));
  if (!m) return '';
  try { return JSON.parse('"' + m[1] + '"'); } catch (e) { return m[1]; }
}





export function watchVersion(o) {
  const fetchImpl = o.fetchImpl || ((...a) => fetch(...a));
  const url = o.url || 'config.js';
  let found = false;
  async function check() {
    if (found || !o.current) return false;
    try {
      const res = await fetchImpl(url + (url.includes('?') ? '&' : '?') + 'v=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) return false;
      const v = parseVersion(await res.text());
      if (v && v !== o.current) { found = true; o.onNew(v); return true; }
    } catch (e) {  }
    return false;
  }
  if (!o.noTimer) (o.setTimer || ((f, ms) => setInterval(f, ms)))(check, POLL_MS);
  return { check };
}

 
export function showNewVersion({ canLeave, reload }) {
  if (document.getElementById('newVer')) return;
  const bar = el('div', { id: 'newVer', class: 'newver', role: 'status' },
    el('span', null, 'Jest nowa wersja panelu.'),
    el('button', { type: 'button', class: 'primary small', id: 'newVerReload', title: 'Wczytuje nową wersję. Jeśli masz niezapisane zmiany, najpierw zapytamy.', onclick: async () => { if (await canLeave()) reload(); } }, 'Odśwież'),
    el('button', { type: 'button', class: 'secondary small', id: 'newVerLater', title: 'Ukrywa ten komunikat do czasu odświeżenia strony', onclick: () => bar.remove() }, 'Później'));
  document.body.append(bar);
}
//osa:h9a6c31636808
