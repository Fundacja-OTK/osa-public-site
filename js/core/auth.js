



import { $ } from './ui.js?v=hcbe944f0c1e4';
import { isOffline, MSG_NO_INTERNET, loginText, RELOGIN_TEXT } from './api.js?v=h87b4fb66b000';

const ENV = () => window.OSA_CONFIG || {};
export const SESSION_KEY = 'osa-sess';
const LEGACY_KEYS = ['osa-idt'];
const GAS_MIN_LEFT_MS = 5 * 60 * 1000;
const TICKET_FRESH_MS = 60 * 60 * 1000;
const RENEW_RETRY_MS = 60 * 1000;
const AUTH_TIMEOUT_MS = 45000;

let renewErr = null, renewFailMs = 0, reloginMs = 0;
let sess = null, waiters = [], pending = null, refreshing = null, resume = null;

const store = () => { try { return localStorage; } catch (e) { try { return sessionStorage; } catch (e2) { return null; } } };
function read(raw) {
  try { const s = JSON.parse(raw || 'null'); return s && typeof s.t === 'string' && s.t.length >= 40 ? s : null; } catch (e) { return null; }
}
function save(s) {
  sess = s;
  if (!s) { try { localStorage.removeItem(ACT_KEY); } catch (e) {  } }
  try { const st = store(); if (st) { if (s) st.setItem(SESSION_KEY, JSON.stringify(s)); else st.removeItem(SESSION_KEY); } } catch (e) {  }
}
try {
  const st = store();
  if (st) { sess = read(st.getItem(SESSION_KEY)); for (const k of LEGACY_KEYS) st.removeItem(k); }
} catch (e) {  }

if (typeof window !== 'undefined') window.addEventListener('storage', ev => {
  if (ev.key !== SESSION_KEY) return;
  const s = read(ev.newValue);
  if (s) {
    const r = resume; resume = null; sess = s;
    if (r && r.login !== s.login) { waiters = []; try { location.reload(); } catch (e2) {  } return; }
    hideLogin(r ? r.hidden : null); flush();
  }
  else if (sess) { sess = null; dropToLogin('Wylogowano w innej karcie — zaloguj się ponownie.'); }
});

const NOTE_KEY = 'osa-login-note', ACT_KEY = 'osa-act';
 
export const QUEUE_KEYS = ['osa-pwm-queue', 'osa-mag-queue'];
const MSG_EXPIRED = 'Sesja wygasła — zaloguj się ponownie.';
const IDLE_MS = () => Number(ENV().idleMs) || 12 * 3600e3;






function dropToLogin(reason) {
  try { document.documentElement.classList.add('auth-screen'); } catch (e) {  }
  wipeLocal();
  try { sessionStorage.setItem(NOTE_KEY, reason || MSG_EXPIRED); } catch (e) {  }
  try { location.reload(); } catch (e) {  }
  return new Promise(() => {});
}
 
export function expireSession(reason) { sess = null; save(null); return dropToLogin(reason); }

function wipeLocal() {
  try { for (const k of ['osa-recent', 'osa-recent-who', 'osa-boot']) localStorage.removeItem(k); } catch (e) {  }
  try { sessionStorage.removeItem('osa-listback'); } catch (e) {  }

  try { for (let i = sessionStorage.length - 1; i >= 0; i--) { const k = sessionStorage.key(i); if (k && k.startsWith('osa-c:')) sessionStorage.removeItem(k); } } catch (e) {  }
}


function guardSession() {
  if (!sess) return;
  if (sess.em > 1 && Date.now() > sess.em) { expireSession(MSG_EXPIRED); return; }
  let last = 0;
  try { last = Number(localStorage.getItem(ACT_KEY)) || 0; } catch (e) {  }
  if (last && Date.now() - last > IDLE_MS()) expireSession(MSG_EXPIRED);
}
function noteActivity() {
  if (!sess) return;
  try { const n = Date.now(); if (n - (Number(localStorage.getItem(ACT_KEY)) || 0) > 5000) localStorage.setItem(ACT_KEY, String(n)); } catch (e) {  }

  if (sess.k && Date.now() - (sess.kAt || 0) > TICKET_FRESH_MS && Date.now() - renewFailMs > 10 * RENEW_RETRY_MS) refreshGas();
}
if (typeof window !== 'undefined') {
  for (const ev of ['pointerdown', 'keydown', 'scroll']) window.addEventListener(ev, noteActivity, { passive: true, capture: true });
  setInterval(guardSession, 2000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) guardSession(); });
  setTimeout(() => { guardSession(); noteActivity(); }, 0);
}

function flush() {
  const w = waiters; waiters = []; w.forEach(f => f(sess.t));
  try { const n = globalThis.__osaNet; if (n) n.retryAll(); } catch (e) {  }
}

 
export function authUrl(config = ENV()) {
  const list = Array.isArray(config.backends) && config.backends.length ? config.backends : [];
  const b = list.find(x => x && x.url && x.kind === 'cloudflare');
  return b ? b.url : '';
}

 
export async function authCall(action, params, token, { fetchImpl = (...a) => fetch(...a), config = ENV(), timeoutMs = AUTH_TIMEOUT_MS } = {}) {
  const url = authUrl(config);
  if (!url) throw Object.assign(new Error('Logowanie wymaga serwera głównego panelu, którego nie ma w konfiguracji strony.'), { code: 'config' });
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : 0;
  let res;
  try {
    res = await fetchImpl(url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'text/plain;charset=UTF-8' }, token ? { Authorization: 'Bearer ' + token } : {}),
      body: JSON.stringify({ action, params: params || {} }), signal: ctl ? ctl.signal : undefined });
  } catch (e) {
    throw Object.assign(new Error(isOffline() ? MSG_NO_INTERNET : 'Serwer panelu chwilowo nie odpowiada, więc nie można się zalogować. Pracuj w Selly i spróbuj za kilka minut.'), { code: 'network' });
  } finally { clearTimeout(timer); }
  let body = null;
  try { body = await res.json(); } catch (e) {  }
  if (!body || typeof body !== 'object' || res.status >= 500) throw Object.assign(new Error('Serwer panelu chwilowo nie działa, więc nie można się zalogować. Pracuj w Selly i spróbuj za kilka minut.'), { code: 'network' });
  if (!body.ok) {
    const outage = body.code === 'd1_unavailable' ? { limit: !!body.limit, untilMs: Number(body.untilMs) || 0 } : null;
    throw Object.assign(new Error(outage ? loginText(outage) : (body.error || 'Nie udało się zalogować.')), { code: body.code, outage, relogin: body.relogin === true });
  }
  return body.data;
}

 
const gasExp = d => (d.gasExpMs && d.serverNow ? Date.now() + (d.gasExpMs - d.serverNow) : 0);






export async function completePerms(data, onStep) {
  let d = data;
  const token = data.session || (sess && sess.t);
  for (let i = 0; i < 12 && d.permsComplete === false; i++) {
    if (onStep) onStep(i);
    const n = await authCall('auth:perms', d.probe ? { probe: d.probe } : {}, token);
    d = n.permsComplete === false ? { ...d, probe: n.probe } : { ...n, session: data.session };
  }
  if (d.permsComplete === false) throw Object.assign(new Error('Nie udało się sprawdzić uprawnień w Selly — spróbuj zalogować się ponownie.'), { code: 'perms' });
  return d;
}

 
const ticketOf = d => (d.ticket ? { k: d.ticket, kAt: Date.now() } : {});
 
export function adoptLogin(data) {

  try { localStorage.setItem(ACT_KEY, String(Date.now())); sessionStorage.removeItem(NOTE_KEY); } catch (e) {  }
  save({ t: data.session, login: data.login || '', g: data.gasToken || '', gExp: gasExp(data), ...ticketOf(data), of: data.outage === true ? 1 : 0, em: data.emergency === true ? Number(data.emergencyUntilMs) || 1 : 0 });
  const r = resume; resume = null;
  if (r && r.login !== (data.login || '')) { waiters = []; try { location.reload(); } catch (e) {  } return; }
  hideLogin(r ? r.hidden : null);
  flush();
}
 
export function adoptBoot(data) {
  if (!sess || !data || !data.gasToken) return;
  renewErr = null; renewFailMs = 0;
  save({ ...sess, g: data.gasToken, gExp: gasExp(data), ...ticketOf(data) });
}

export const sessionLogin = () => (sess ? sess.login : '');
 
export const sessionOffline = () => !!(sess && sess.of);
 
export const sessionEmergency = () => (sess && sess.em ? Number(sess.em) || 0 : 0);
 
export const hasToken = () => !!sess;

function refreshGas() {
  const t = sess.t, same = () => !!sess && sess.t === t;
  if (!refreshing) refreshing = authCall('auth:refresh', sess.k ? { ticket: sess.k } : {}, t, { timeoutMs: 15000 }).then(d => { if (same()) adoptBoot(d); }).catch(e => { if (same()) { renewErr = e; renewFailMs = Date.now(); } }).finally(() => { refreshing = null; });
  return refreshing;
}







async function gasToken(force) {
  if (!sess) await waitLogin();
  const live = () => !!(sess && sess.g && sess.gExp > Date.now());
  const none = () => Object.assign(new Error('Brak dostępu do serwera zapasowego.'), { code: 'no-fallback' });
  if (force === 'login') {
    if (!resume) {
      if (sess.em || renewErr || Date.now() - reloginMs < 10 * 60e3) throw none();
      reloginMs = Date.now();
    }
    await pauseForLogin('Dostęp do panelu został zakończony albo zmieniły się uprawnienia. Zaloguj się, żeby pracować dalej.');
    return (sess && sess.g) || '';
  }
  if ((force || !sess.g || sess.gExp - Date.now() < GAS_MIN_LEFT_MS) && Date.now() - renewFailMs > RENEW_RETRY_MS) await refreshGas();
  if (live() && !(force && renewErr)) return sess.g;
  if (resume) { await pauseForLogin(); return (sess && sess.g) || ''; }
  const e = renewErr;
  if (sess && e && (e.code === 401 || (e.relogin && e.outage.limit && !sess.em))) {
    renewErr = null; renewFailMs = 0;
    await pauseForLogin(e.code === 401 ? MSG_EXPIRED : RELOGIN_TEXT);
    return (sess && sess.g) || '';
  }
  throw none();
}





export async function freshToken(force, kind) {
  if (kind === 'gas') return gasToken(force);
  if (sess && !force) return sess.t;
  if (sess && force) return pauseForLogin();
  return waitLogin('');
}






function pauseForLogin(reason = MSG_EXPIRED) {
  if (!resume) {
    const hidden = ['cardStart', 'modules', 'pageHead'].filter(id => { const x = $(id); return x && !x.hidden; });
    resume = { login: sess ? sess.login : '', hidden };
    sess = null; save(null); wipeLocal();
    try { sessionStorage.setItem(NOTE_KEY, reason + ' Przerwana operacja ruszy dalej po zalogowaniu.'); } catch (e) {  }
  }
  return new Promise(resolve => { waiters.push(resolve); showLogin(''); });
}

function waitLogin(message) {
  return new Promise(resolve => { waiters.push(resolve); showLogin(message); });
}

 

let wired = false;
function busy(form, on, label) {
  for (const x of form.querySelectorAll('input, button')) x.disabled = on;
  const b = form.querySelector('button[type=submit]');
  if (b) b.textContent = on && label ? label : b.dataset.label;
}
function showError(id, msg) {
  const e = $(id); if (e) { e.textContent = msg || ''; e.hidden = !msg; }
  if (id === 'loginErr') { const s = $('loginSelly'); if (s) s.hidden = true; }
}

function hideLogin(restore) {
  const c = $('cardSignIn');
  if (!c || c.hidden) return;
  c.hidden = true;
  try { document.documentElement.classList.remove('auth-screen'); } catch (e) {  }
  for (const id of restore || []) { const x = $(id); if (x) x.hidden = false; }
  const m = $('modules'); if (m) m.hidden = false;
}

export function showLogin(message) {
  const card = $('cardSignIn');
  if (!card) return;
  for (const id of ['cardStart', 'modules', 'pageHead']) { const x = $(id); if (x) x.hidden = true; }
  card.hidden = false;
  wire();

  showStep(location.hash === '#awaryjne' ? 'em' : 'login');
  try { document.documentElement.classList.add('auth-screen'); } catch (e) {  }
  try { window.dispatchEvent(new Event('osa-auth-screen')); } catch (e) {  }
  let note = message || '';
  try { const n = sessionStorage.getItem(NOTE_KEY); if (n) note = note || n;  } catch (e) {  }
  const ln = $('loginNote'); if (ln && note) { ln.textContent = note; ln.hidden = false; }
  showError('loginErr', '');
  const u = $('loginUser');
  if (u && !u.value) { try { u.value = localStorage.getItem('osa-last-login') || ''; } catch (e) {  } }
  setTimeout(() => { if (inField('loginForm')) return; const f = u && u.value ? $('loginPass') : u; if (f) f.focus(); }, 0);
}



const inField = form => { const a = document.activeElement, f = $(form); return !!a && !!f && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName || '') && f.contains(a); };

function showStep(step) {
  $('loginForm').hidden = step !== 'login';
  $('codeForm').hidden = step !== 'code';
  const em = $('emForm'), row = $('emLinkRow');
  if (em) em.hidden = step !== 'em';
  if (row) row.hidden = step !== 'login';
  if (step !== 'em') return;
  const u = $('emUser'); if (u && !u.value) u.value = $('loginUser').value;
  setTimeout(() => { if (inField('emForm')) return; const f = u && u.value ? $('emCode') : u; if (f) f.focus(); }, 0);
}

function wire() {
  if (wired) return;
  wired = true;
  const form = $('loginForm'), codeForm = $('codeForm');
  const emForm = $('emForm');
  for (const b of [form, codeForm, emForm].filter(Boolean).map(f => f.querySelector('button[type=submit]'))) b.dataset.label = b.textContent;
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const login = $('loginUser').value.trim(), pass = $('loginPass').value;
    if (!login || !pass) { showError('loginErr', 'Podaj login i hasło do panelu Selly.'); return; }
    showError('loginErr', '');
    busy(form, true, 'Loguję do Selly…');
    let r = null;
    try {
      r = await authCall('auth:login', { login, password: pass });
      try { localStorage.setItem('osa-last-login', login); } catch (e) {  }
      if (!r.need2fa) r = await completePerms(r, () => { $('loginBtn').textContent = 'Sprawdzam uprawnienia w Selly…'; });
    } catch (e) {
      showError('loginErr', e.message);
      const out = $('loginSelly'); if (out) out.hidden = !['network', 'd1_unavailable'].includes(e.code) || isOffline();
    } finally {
      $('loginPass').value = '';
      busy(form, false);
    }
    if (!r) { $('loginPass').focus(); return; }
    if (r.need2fa) { pending = r.pending; startCode(r); return; }
    adoptLogin(r);
  });
  codeForm.addEventListener('submit', async ev => {
    ev.preventDefault();
    const code = $('loginCode').value.replace(/\s+/g, '');
    if (!/^[0-9A-Za-z-]{4,12}$/.test(code)) { showError('codeErr', 'Wpisz kod z aplikacji lub wiadomości (zwykle 6 cyfr).'); return; }
    showError('codeErr', '');
    busy(codeForm, true, 'Sprawdzam kod…');
    let r = null, err = null;
    try {
      r = await authCall('auth:2fa', { pending, code });
      if (!r.need2fa) r = await completePerms(r, () => { $('codeBtn').textContent = 'Sprawdzam uprawnienia w Selly…'; });
    } catch (e) { err = e; }
    $('loginCode').value = '';
    busy(codeForm, false);
    if (err) { pending = null; showStep('login'); showError('loginErr', err.message); $('loginPass').focus(); return; }
    if (r.need2fa) { pending = r.pending; showError('codeErr', r.error || 'Nieprawidłowy kod — spróbuj ponownie.'); $('loginCode').focus(); return; }
    pending = null;
    adoptLogin(r);
  });
  $('codeBack').addEventListener('click', () => { pending = null; showStep('login'); showError('loginErr', ''); $('loginPass').focus(); });
  if (!emForm) return;

  $('emLink').addEventListener('click', () => { showError('emErr', ''); showStep('em'); });
  $('emBack').addEventListener('click', () => { showStep('login'); showError('loginErr', ''); $('loginUser').focus(); });
  emForm.addEventListener('submit', async ev => {
    ev.preventDefault();
    const login = $('emUser').value.trim(), code = $('emCode').value.trim();
    if (!login || !code) { showError('emErr', 'Podaj login Selly i kod awaryjny od właściciela panelu.'); return; }
    showError('emErr', '');
    busy(emForm, true, 'Sprawdzam kod…');
    let r = null;
    try { r = await authCall('auth:emergency', { login, code }); } catch (e) { showError('emErr', e.message); }
    $('emCode').value = '';
    busy(emForm, false);
    if (!r) { $('emCode').focus(); return; }
    if (location.hash === '#awaryjne') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {  } }
    adoptLogin(r);
  });
}

function startCode(r) {
  showStep('code');
  showError('codeErr', '');
  const min = Math.max(1, Math.round((r.ttlSec || 300) / 60));
  $('codeHint').textContent = r.codeHint === 'app'
    ? 'Selly prosi o kod z aplikacji uwierzytelniającej (logowanie dwuetapowe, 2FA). Wpisz aktualny kod — masz na to ' + min + ' min.'
    : 'Selly prosi o dodatkowy kod weryfikacyjny (logowanie dwuetapowe). Wpisz go poniżej — masz na to ' + min + ' min.';
  setTimeout(() => $('loginCode').focus(), 0);
}

 
export async function signOut() {
  const t = sess && sess.t, proof = sess ? { ...(sess.k ? { ticket: sess.k } : {}), ...(sess.g ? { gasToken: sess.g } : {}) } : {};
  save(null);

  wipeLocal();

  try { const n = globalThis.__osaNet; if (n) n.clearAll(); for (const k of QUEUE_KEYS) { localStorage.removeItem(k); localStorage.removeItem(k + '-who'); } } catch (e) {  }
  if (t) { try { await authCall('auth:logout', proof, t, { timeoutMs: 6000 }); } catch (e) {  } }
  location.reload();
}
//osa:h9cc419d32742
