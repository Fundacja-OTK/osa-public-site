// Logowanie do panelu OSA własnym kontem Selly (docs/auth.md). Ekran logowania (login + hasło, potem ewentualnie kod 2FA) jest w index.html
// (#cardSignIn); hasło idzie wyłącznie do serwera głównego (Worker), który przekazuje je do Selly i nigdzie go nie zapisuje.
// Po zalogowaniu: token sesji (256 bitów) w localStorage — wspólny dla kart (nowa karta otwiera panel od razu; zalogowanie / wylogowanie
// w jednej karcie dociera do pozostałych przez zdarzenie „storage”) + krótki token dla serwera zapasowego (Apps Script), odświeżany w tle.
import { $ } from './ui.js?v=e1beff35';
import { isOffline, MSG_NO_INTERNET, loginText, RELOGIN_TEXT } from './api.js?v=e1beff35';

const ENV = () => window.OSA_CONFIG || {};
export const SESSION_KEY = 'osa-sess';
const LEGACY_KEYS = ['osa-idt'];   // dawny token Google — usuwany przy starcie
const GAS_MIN_LEFT_MS = 5 * 60 * 1000;
const TICKET_FRESH_MS = 60 * 60 * 1000;   // używany panel odświeża bilet na czas przerwy bazy co godzinę (docs/auth.md → „Awaria bazy D1”)
const RENEW_RETRY_MS = 60 * 1000;         // po nieudanym odnowieniu: następna próba najwcześniej za minutę
const AUTH_TIMEOUT_MS = 45000;      // logowanie sprawdza uprawnienia w Selly (kilka stron) — może potrwać kilka sekund

let renewErr = null, renewFailMs = 0, reloginMs = 0;   // ostatnie nieudane odnowienie dostępu zapasowego; ostatnie logowanie wymuszone odmową zapasu
let sess = null, waiters = [], pending = null, refreshing = null, resume = null;   // resume: { login, hidden } gdy trwa wstrzymanie po 401

const store = () => { try { return localStorage; } catch (e) { try { return sessionStorage; } catch (e2) { return null; } } };
function read(raw) {
  try { const s = JSON.parse(raw || 'null'); return s && typeof s.t === 'string' && s.t.length >= 40 ? s : null; } catch (e) { return null; }
}
function save(s) {
  sess = s;
  if (!s) { try { localStorage.removeItem(ACT_KEY); } catch (e) { /* ok */ } }
  try { const st = store(); if (st) { if (s) st.setItem(SESSION_KEY, JSON.stringify(s)); else st.removeItem(SESSION_KEY); } } catch (e) { /* bez zapisu */ }
}
try {
  const st = store();
  if (st) { sess = read(st.getItem(SESSION_KEY)); for (const k of LEGACY_KEYS) st.removeItem(k); }
} catch (e) { /* bez magazynu — logowanie przy każdym otwarciu */ }

if (typeof window !== 'undefined') window.addEventListener('storage', ev => {
  if (ev.key !== SESSION_KEY) return;
  const s = read(ev.newValue);
  if (s) {
    const r = resume; resume = null; sess = s;
    if (r && r.login !== s.login) { waiters = []; try { location.reload(); } catch (e2) { /* bez przeglądarki */ } return; }   // w innej karcie zalogowała się inna osoba: wstrzymane zapisy giną
    hideLogin(r ? r.hidden : null); flush();
  }           // inna karta się zalogowała
  else if (sess) { sess = null; dropToLogin('Wylogowano w innej karcie — zaloguj się ponownie.'); }   // inna karta się wylogowała / sesja tam wygasła
});

const NOTE_KEY = 'osa-login-note', ACT_KEY = 'osa-act';
/** Klucze kolejek zapisu (core/saveQueue.js): Tryb magazynowy, „Zmień stan” w Magazynach — kasowane przy wylogowaniu. */
export const QUEUE_KEYS = ['osa-pwm-queue', 'osa-mag-queue'];
const MSG_EXPIRED = 'Sesja wygasła — zaloguj się ponownie.';
const IDLE_MS = () => Number(ENV().idleMs) || 12 * 3600e3;   // jak na serwerze: 12 h bezczynności

/**
 * Koniec sesji (401, termin sesji awaryjnej, bezczynność, wylogowanie w innej karcie): pełny ekran logowania jak przy pierwszej wizycie —
 * bez menu i paska, bez stanu w pamięci (przeładowanie strony), z tą samą trasą w adresie (po zalogowaniu wracamy w to samo miejsce).
 * Powód zostaje w sessionStorage i pokazuje go ekran logowania. Zwraca obietnicę, która się nie kończy (strona i tak się przeładowuje).
 */
function dropToLogin(reason) {
  try { document.documentElement.classList.add('auth-screen'); } catch (e) { /* bez DOM */ }
  wipeLocal();
  try { sessionStorage.setItem(NOTE_KEY, reason || MSG_EXPIRED); } catch (e) { /* bez magazynu */ }
  try { location.reload(); } catch (e) { /* bez przeglądarki */ }
  return new Promise(() => {});
}
/** Zakończenie sesji z zewnątrz (np. 401 po stronie serwera). */
export function expireSession(reason) { sess = null; save(null); return dropToLogin(reason); }

function wipeLocal() {
  try { for (const k of ['osa-recent', 'osa-recent-who', 'osa-boot']) localStorage.removeItem(k); } catch (e) { /* brak magazynu */ }
  try { sessionStorage.removeItem('osa-listback'); } catch (e) { /* bez magazynu */ }   // adresy list mogą zawierać wyszukiwane nazwiska (core/recents.js)
  // pamięć odczytów (core/cache.js, klucze „osa-c:…”) — bez importu cache.js (cykl auth ↔ client)
  try { for (let i = sessionStorage.length - 1; i >= 0; i--) { const k = sessionStorage.key(i); if (k && k.startsWith('osa-c:')) sessionStorage.removeItem(k); } } catch (e) { /* bez magazynu */ }
}

// Straże czasu: termin sesji awaryjnej i bezczynność (aktywność wspólna dla kart — localStorage)
function guardSession() {
  if (!sess) return;
  if (sess.em > 1 && Date.now() > sess.em) { expireSession(MSG_EXPIRED); return; }
  let last = 0;
  try { last = Number(localStorage.getItem(ACT_KEY)) || 0; } catch (e) { /* bez magazynu */ }
  if (last && Date.now() - last > IDLE_MS()) expireSession(MSG_EXPIRED);
}
function noteActivity() {
  if (!sess) return;
  try { const n = Date.now(); if (n - (Number(localStorage.getItem(ACT_KEY)) || 0) > 5000) localStorage.setItem(ACT_KEY, String(n)); } catch (e) { /* ok */ }
  // tylko przy prawdziwym użyciu panelu (nieużywana karta nie trzyma sesji przy życiu)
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
  try { const n = globalThis.__osaNet; if (n) n.retryAll(); } catch (e) { /* bez kolejek */ }   // kolejki zapisu wstrzymane przez 401 ruszają po zalogowaniu
}

/** Serwer główny (Cloudflare Worker) — tylko on loguje do Selly. */
export function authUrl(config = ENV()) {
  const list = Array.isArray(config.backends) && config.backends.length ? config.backends : [];
  const b = list.find(x => x && x.url && x.kind === 'cloudflare');
  return b ? b.url : '';
}

/** POST do Workera (bez sesji: logowanie; z sesją: Authorization). → data albo wyjątek { message, code }. */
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
  try { body = await res.json(); } catch (e) { /* niżej */ }
  if (!body || typeof body !== 'object' || res.status >= 500) throw Object.assign(new Error('Serwer panelu chwilowo nie działa, więc nie można się zalogować. Pracuj w Selly i spróbuj za kilka minut.'), { code: 'network' });
  if (!body.ok) {
    const outage = body.code === 'd1_unavailable' ? { limit: !!body.limit, untilMs: Number(body.untilMs) || 0 } : null;
    throw Object.assign(new Error(outage ? loginText(outage) : (body.error || 'Nie udało się zalogować.')), { code: body.code, outage, relogin: body.relogin === true });
  }
  return body.data;
}

/** Ważność tokenu zapasowego wg zegara przeglądarki (serwer podaje swój czas — różnica zegarów nie przeszkadza). */
const gasExp = d => (d.gasExpMs && d.serverNow ? Date.now() + (d.gasExpMs - d.serverNow) : 0);

/**
 * Dokończenie sprawdzania uprawnień w Selly: serwer sprawdza je porcjami (limit zapytań na wywołanie), więc gdy permsComplete:false,
 * wołamy auth:perms, aż będzie komplet. → dane startowe z uprawnieniami (z tokenem sesji). Błąd (np. brak dostępu) = wyjątek.
 * onStep — informacja dla interfejsu („Sprawdzam uprawnienia w Selly…”).
 */
export async function completePerms(data, onStep) {
  let d = data;
  const token = data.session || (sess && sess.t);
  for (let i = 0; i < 12 && d.permsComplete === false; i++) {
    if (onStep) onStep(i);
    const n = await authCall('auth:perms', d.probe ? { probe: d.probe } : {}, token);   // probe: stan sprawdzania u nas, gdy baza ma przerwę
    d = n.permsComplete === false ? { ...d, probe: n.probe } : { ...n, session: data.session };
  }
  if (d.permsComplete === false) throw Object.assign(new Error('Nie udało się sprawdzić uprawnień w Selly — spróbuj zalogować się ponownie.'), { code: 'perms' });
  return d;
}

/** Bilet odnowienia dostępu zapasowego (zaszyfrowany, czyta go tylko serwer główny i tylko przy awarii bazy). */
const ticketOf = d => (d.ticket ? { k: d.ticket, kAt: Date.now() } : {});
/** Zapamiętanie sesji po zalogowaniu (data = odpowiedź auth:login). */
export function adoptLogin(data) {
  // em: termin sesji awaryjnej (baner także wtedy, gdy dane startowe przyjdą z serwera zapasowego, który trybu awaryjnego nie zna)
  try { localStorage.setItem(ACT_KEY, String(Date.now())); sessionStorage.removeItem(NOTE_KEY); } catch (e) { /* ok */ }
  save({ t: data.session, login: data.login || '', g: data.gasToken || '', gExp: gasExp(data), ...ticketOf(data), of: data.outage === true ? 1 : 0, em: data.emergency === true ? Number(data.emergencyUntilMs) || 1 : 0 });
  const r = resume; resume = null;
  if (r && r.login !== (data.login || '')) { waiters = []; try { location.reload(); } catch (e) { /* bez przeglądarki */ } return; }   // inna osoba: świeży panel
  hideLogin(r ? r.hidden : null);
  flush();
}
/** Świeży token zapasowy z whoami / auth:refresh. */
export function adoptBoot(data) {
  if (!sess || !data || !data.gasToken) return;
  renewErr = null; renewFailMs = 0;
  save({ ...sess, g: data.gasToken, gExp: gasExp(data), ...ticketOf(data) });
}

export const sessionLogin = () => (sess ? sess.login : '');
/** Zalogowano w czasie przerwy bazy (bez zgód na zmiany — docs/auth.md → „Awaria bazy D1”). */
export const sessionOffline = () => !!(sess && sess.of);
/** Termin sesji awaryjnej (ms) albo 0 — zwykła sesja. */
export const sessionEmergency = () => (sess && sess.em ? Number(sess.em) || 0 : 0);
/** Czy jesteśmy zalogowani (bez pokazywania ekranu logowania) — dla raportów w tle. */
export const hasToken = () => !!sess;

function refreshGas() {
  const t = sess.t, same = () => !!sess && sess.t === t;   // w międzyczasie mógł zalogować się ktoś inny — wynik starej sesji przepada
  if (!refreshing) refreshing = authCall('auth:refresh', sess.k ? { ticket: sess.k } : {}, t, { timeoutMs: 15000 }).then(d => { if (same()) adoptBoot(d); }).catch(e => { if (same()) { renewErr = e; renewFailMs = Date.now(); } }).finally(() => { refreshing = null; });
  return refreshing;
}

/**
 * Token zapasowy: odnawiany po cichu przez Workera (gdy zostaje < 5 min albo zapas go odrzucił), także przy niedostępnej bazie (bilet sess.k).
 * Nie da się odnowić, a stary już nie działa: ekran logowania — tylko gdy logowanie może pomóc (sesja się skończyła albo przerwa bazy bez biletu);
 * w innych przypadkach wyjątek { code: 'no-fallback' } i czytelny komunikat zamiast „zaloguj się ponownie”.
 * force 'login': zapas odrzucił świeżo odnowiony token (sesję zakończono albo odebrano uprawnienia).
 */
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
  if (resume) { await pauseForLogin(); return (sess && sess.g) || ''; }   // równoległe zapytanie już pokazało ekran logowania — czekamy razem z nim
  const e = renewErr;
  if (sess && e && (e.code === 401 || (e.relogin && e.outage.limit && !sess.em))) {
    renewErr = null; renewFailMs = 0;
    await pauseForLogin(e.code === 401 ? MSG_EXPIRED : RELOGIN_TEXT);
    return (sess && sess.g) || '';
  }
  throw none();
}

/**
 * Token dla backendu: kind 'cloudflare' (domyślnie) → token sesji; 'gas' → token zapasowy (gasToken). force = poprzedni token odrzucony (401):
 * sesja się skończyła → ekran logowania; obietnica czeka na ponowne zalogowanie (także w innej karcie).
 */
export async function freshToken(force, kind) {
  if (kind === 'gas') return gasToken(force);
  if (sess && !force) return sess.t;
  if (sess && force) return pauseForLogin();
  return waitLogin('');
}

/**
 * 401 w trakcie pracy (np. w środku partii): bez przeładowania strony — sesja i pamięć odczytów są czyszczone, pokazuje się okno logowania,
 * a wstrzymane zapytanie (z tym samym opId, więc bez dubli) czeka i rusza dalej po zalogowaniu TĄ SAMĄ osobą.
 * Inna osoba → przeładowanie (świeży panel, wstrzymane zapytania giną). Kolejne 401 w czasie oczekiwania dołączają do tego samego oczekiwania.
 */
function pauseForLogin(reason = MSG_EXPIRED) {
  if (!resume) {
    const hidden = ['cardStart', 'modules', 'pageHead'].filter(id => { const x = $(id); return x && !x.hidden; });
    resume = { login: sess ? sess.login : '', hidden };
    sess = null; save(null); wipeLocal();
    try { sessionStorage.setItem(NOTE_KEY, reason + ' Przerwana operacja ruszy dalej po zalogowaniu.'); } catch (e) { /* bez magazynu */ }
  }
  return new Promise(resolve => { waiters.push(resolve); showLogin(''); });
}

function waitLogin(message) {
  return new Promise(resolve => { waiters.push(resolve); showLogin(message); });
}

/* ———————————— ekran logowania ———————————— */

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
  try { document.documentElement.classList.remove('auth-screen'); } catch (e) { /* ok */ }
  for (const id of restore || []) { const x = $(id); if (x) x.hidden = false; }   // po wstrzymaniu wracają elementy ukryte przez okno logowania
  const m = $('modules'); if (m) m.hidden = false;   // ekran logowania je ukrył; start panelu (shell.begin) pokaże resztę
}

export function showLogin(message) {
  const card = $('cardSignIn');
  if (!card) return;
  for (const id of ['cardStart', 'modules', 'pageHead']) { const x = $(id); if (x) x.hidden = true; }
  card.hidden = false;
  wire();
  // link od właściciela panelu (…#awaryjne) otwiera od razu wejście awaryjne
  showStep(location.hash === '#awaryjne' ? 'em' : 'login');
  try { document.documentElement.classList.add('auth-screen'); } catch (e) { /* ok */ }
  try { window.dispatchEvent(new Event('osa-auth-screen')); } catch (e) { /* bez okna */ }   // okienka informacyjne (Co nowego, Moje zgłoszenia) zamykają się — nie zasłaniają logowania
  let note = message || '';
  try { const n = sessionStorage.getItem(NOTE_KEY); if (n) note = note || n; /* zostaje do zalogowania (adoptLogin) — przeżywa ewentualne ponowne wczytanie */ } catch (e) { /* ok */ }
  const ln = $('loginNote'); if (ln && note) { ln.textContent = note; ln.hidden = false; }   // kolejne wywołania (równoległe zapytania) nie zmazują powodu
  showError('loginErr', '');
  const u = $('loginUser');
  if (u && !u.value) { try { u.value = localStorage.getItem('osa-last-login') || ''; } catch (e) { /* ok */ } }
  setTimeout(() => { if (inField('loginForm')) return; const f = u && u.value ? $('loginPass') : u; if (f) f.focus(); }, 0);
}

// Fokus ustawiany „po chwili” nie zabiera go komuś, kto już pisze w polu (szybkie pisanie, menedżer haseł, wolny komputer):
// inaczej reszta loginu trafia do pola kodu / hasła.
const inField = form => { const a = document.activeElement, f = $(form); return !!a && !!f && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName || '') && f.contains(a); };

function showStep(step) {
  $('loginForm').hidden = step !== 'login';
  $('codeForm').hidden = step !== 'code';
  const em = $('emForm'), row = $('emLinkRow');
  if (em) em.hidden = step !== 'em';
  if (row) row.hidden = step !== 'login';
  if (step !== 'em') return;
  const u = $('emUser'); if (u && !u.value) u.value = $('loginUser').value;   // od razu, nie w odroczeniu — nie dopisuje się do tego, co ktoś już wpisuje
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
      try { localStorage.setItem('osa-last-login', login); } catch (e) { /* ok */ }
      if (!r.need2fa) r = await completePerms(r, () => { $('loginBtn').textContent = 'Sprawdzam uprawnienia w Selly…'; });
    } catch (e) {
      showError('loginErr', e.message);
      const out = $('loginSelly'); if (out) out.hidden = !['network', 'd1_unavailable'].includes(e.code) || isOffline();   // panel stoi → droga do Selly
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
  // Wejście awaryjne (docs/auth.md): login + jednorazowy kod od właściciela; serwer sprawdza kod (limit prób jak przy logowaniu)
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
    $('emCode').value = '';   // kod jest jednorazowy — nie zostaje w formularzu
    busy(emForm, false);
    if (!r) { $('emCode').focus(); return; }
    if (location.hash === '#awaryjne') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ok */ } }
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

/** Wylogowanie: koniec sesji w panelu (i w Selly — po stronie serwera), na wszystkich kartach tej przeglądarki. */
export async function signOut() {
  const t = sess && sess.t, proof = sess ? { ...(sess.k ? { ticket: sess.k } : {}), ...(sess.g ? { gasToken: sess.g } : {}) } : {};   // przy przerwie bazy to dowód sesji
  save(null);
  // dane startowe i „Ostatnie” (nazwy klientów, numery zamówień) nie zostają w przeglądarce po wylogowaniu
  wipeLocal();
  // kolejki zapisu (core/saveQueue.js) nie przechodzą na następną osobę na tym urządzeniu — przy samym wygaśnięciu sesji zostają (wyślą się po zalogowaniu tej samej osoby)
  try { const n = globalThis.__osaNet; if (n) n.clearAll(); for (const k of QUEUE_KEYS) { localStorage.removeItem(k); localStorage.removeItem(k + '-who'); } } catch (e) { /* bez magazynu */ }
  if (t) { try { await authCall('auth:logout', proof, t, { timeoutMs: 6000 }); } catch (e) { /* sesja i tak wygaśnie */ } }
  location.reload();
}
