
import { createApi, READ_ACTION, WRITE_RETRY_SAFE, setReadList } from './api.js?v=h87b4fb66b000';
import { freshToken } from './auth.js?v=h9cc419d32742';
import { reportApiFailure } from './errorHook.js?v=h2753f8d2ae14';
import { perf } from './sellyExits.js?v=had35af1fa311';
import { bindWriteState, flash } from './ui.js?v=hcbe944f0c1e4';
import { denyReason, isWriteAction, GRANTABLE } from '../lib/panelAuth.js?v=h488890f2f920';


setReadList(a => a !== 'shipping:label' && !isWriteAction(a));

export const ENV = window.OSA_CONFIG || {};


const G = typeof globalThis !== 'undefined' ? globalThis : window;
const client = G.__osaClient || (G.__osaClient = createApi({ config: ENV, getToken: freshToken, onFailure: reportApiFailure, timeouts: ENV.timeouts }));




export function api(action, params, retried) {
  const b = ctx.boot;
  const write = isWriteAction(action);
  if (b && Array.isArray(b.write) && write) {

    const msg = denyReason({ perms: b.perms || [], write: b.write, admin: !!b.isAdmin, complete: true }, action, params || {});
    if (msg) return Promise.reject(Object.assign(new Error(msg), { code: 403 }));
  }
  const wire = !READ_ACTION.test(action);
  if (wire) params = withOpId(params);
  let p = write && wire ? client.api(action, params, retried).catch(e => resumeAfterOffline(e, action, () => client.api(action, params, retried))) : client.api(action, params, retried);

  if (write && wire && KEYED.test(action) && !(params && (params.dryRun || params.dry))) {
    p = p.catch(e => (e && e.uncertain && e.server ? import('./settle.js?v=h5f45fdfb160c').then(m => m.settle(e, url => client.api(action, params, retried, url)), () => { throw e; }) : Promise.reject(e)));
  }
  const perfEnd = perf.apiStart();
  if (perfEnd) p.then(perfEnd, perfEnd);
  if (write) {
    noteWrite(); p.then(noteWrite, noteWrite);
    busyWhile(p);

    p.catch(e => { if (e && e.uncertain && !(params && params.dryRun)) flash('', String(e.message || '').slice(0, 300), 'error'); });

    p = p.then(d => { if (d && typeof d.warn === 'string' && d.warn) flash('', d.warn.slice(0, 200), 'error'); return d; });
  }
  return p;
}





export const writeMark = () => G.__osaWrites || 0;
function noteWrite() { G.__osaWrites = writeMark() + 1; }

 
const KEYED = /^(orders:(setStatus|update|updateItem|addItem|create|cardSave|itemDelete|fileAdd)|(clients|products|dropshipping|res|returns|offers|subs):\w+|shipping:(create|manualCreate)|invoices:(issue|batchIssue)|price:groups\w+|mag:moves|native:(create|send|bulk))$/;
function withOpId(params) {
  if (params && params.opId) return params;
  const a = new Uint8Array(12); try { crypto.getRandomValues(a); } catch (e) { for (let i = 0; i < a.length; i++) a[i] = Math.random() * 256; }
  return Object.assign({}, params, { opId: 'w-' + Array.from(a, x => x.toString(16).padStart(2, '0')).join('') });
}




function resumeAfterOffline(e, action, again) {
  const net = !!e && (e.code == null || e.code === 'timeout');
  if (!net || typeof navigator === 'undefined' || navigator.onLine !== false || typeof window === 'undefined') return Promise.reject(e);

  if (!WRITE_RETRY_SAFE.test(action)) return Promise.reject(Object.assign(new Error('Brak sieci w trakcie zapisu — sprawdź wynik (odśwież widok) przed ponowieniem.'), { code: e.code, uncertain: true }));
  flash('', 'Brak sieci — zapis wstrzymany, ruszy dalej po powrocie połączenia.', 'error');
  return new Promise((resolve, reject) => {
    const go = () => { window.removeEventListener('online', go); again().then(resolve, reject); };
    window.addEventListener('online', go);
  });
}




let lastBtn = null, lastAt = 0;
if (typeof document !== 'undefined') document.addEventListener('click', ev => {
  const t = ev.target && ev.target.closest && ev.target.closest('button, [role=menuitem]');

  if (t && t.__busy > 0) { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
  lastBtn = !t ? null : t.matches('[role=menuitem]') ? ((t.closest('.menu') || {}).querySelector?.(':scope > button') || t) : t;
  lastAt = Date.now();
}, true);
function busyWhile(p) {
  const btn = lastBtn;
  const sameClick = typeof window !== 'undefined' && window.event && window.event.type === 'click';
  if (!btn || !btn.isConnected || (btn.closest && btn.closest('#cardSignIn')) || (!sameClick && Date.now() - lastAt > 1500)) return;
  btn.__busy = (btn.__busy || 0) + 1;
  btn.classList.add('is-busy'); btn.setAttribute('aria-busy', 'true');
  const end = () => { if (--btn.__busy > 0) return; btn.classList.remove('is-busy'); btn.removeAttribute('aria-busy'); };
  p.then(end, end);
}
 
export const canWriteSection = id => { const b = ctx.boot; return !b || !Array.isArray(b.write) || !GRANTABLE.includes(id) || !!b.isAdmin || b.write.includes(id); };
export const READONLY_TIP = 'Zmiany w tej sekcji wymagają zgody administratora panelu. Podgląd masz z uprawnień w Selly; zgodę nadaje administrator w Konto → Kto się logował.';
 
export const allowRepeat = action => { if (client.allowRepeat) client.allowRepeat(action); };
export const apiInfo = client.apiInfo;
export const onApiInfo = client.onInfo;
export const onApiDown = cb => { if (client.onDown) client.onDown(cb); };

 
export const ctx = G.__osaCtx || (G.__osaCtx = { boot: null });
bindWriteState(() => ctx.boot, GRANTABLE);
//osa:h05b4f10cf3f5
