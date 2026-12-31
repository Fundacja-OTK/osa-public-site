// Statystyka „wyjść do Selly”: zlicza kliknięcia w linki (↗) prowadzące do panelu administracyjnego Selly, żeby wiedzieć,
// które ekrany warto jeszcze wbudować w panel OSA. Jeden nasłuch kliknięć w całym dokumencie (nie trzeba zmieniać miejsc tworzenia linków).
// Wysyłamy WYŁĄCZNIE: trasę Selly (wartość a=, np. zamowienia.add) i trasę panelu bez identyfikatorów (np. /zamowienia/:id).
// Bez numerów rekordów, parametrów adresu, tekstu i danych użytkownika. Paczka co najwyżej raz na minutę i przy ukryciu strony; błędy są ciche.
// Ten sam plik (już wczytywany przy starcie — bez dodatkowego żądania) mierzy też czasy ekranów u prawdziwych użytkowników: sekcja „Czasy ekranów” niżej.
import { deliver } from './delivery.js?v=e1beff35';

export const FLUSH_MS = 60000;
export const MAX_ROWS = 20;        // zgodnie z limitem Workera (modules/exits.js)
const SELLY_RE = /^[a-z0-9][a-z0-9._-]{0,59}$/i;

/** Trasa Selly z adresu, gdy adres wskazuje panel Selly (ten sam host i ścieżka co adminUrl); inaczej null. Bez parametru a= → 'start'. */
export function sellyRouteOf(href, adminUrl, base) {
  let u, a;
  try { u = new URL(href, base || 'http://x.invalid/'); a = new URL(adminUrl); } catch (e) { return null; }
  if (u.host !== a.host || !u.pathname.startsWith(a.pathname)) return null;
  const route = u.searchParams.get('a') || 'start';
  return SELLY_RE.test(route) ? route.toLowerCase() : null;
}

/** Ekrany, w których numerem karty jest tekst (np. kod kuponu) — w statystyce i zgłoszeniach błędów zamiast niego „:id”. */
const TEXT_ID = new Set(['kupony']);
export const hideTextId = path => { const s = String(path || '').split('/'), i = s[0] === '' ? 1 : 0; if (TEXT_ID.has(s[i]) && s[i + 1] && s[i + 1] !== 'nowy') s[i + 1] = ':id'; return s.join('/'); };

/** Ekran panelu z hasha: bez parametrów; segmenty z cyfrą (numery, identyfikatory, numery zamówień) → :id. */
export function panelRouteOf(hash) {
  const path = hideTextId(String(hash || '').replace(/^#/, '').split('?')[0].split('#')[0]);
  const segs = path.split('/').filter(Boolean).slice(0, 6).map(s => (/\d/.test(s) || s.length > 30 ? ':id' : s.toLowerCase()));
  return ('/' + segs.join('/')).slice(0, 80);
}

/** Rdzeń bez przeglądarki: licznik w pamięci + wysyłka co najmniej minutę od poprzedniej (czas, timer i wysyłka wstrzykiwane). */
export function createExitCounter(o) {
  const now = o.now || Date.now;
  const setTimer = o.setTimer || ((f, ms) => setTimeout(f, ms));
  const pending = new Map();   // 'trasaSelly\ntrasaPanelu' → n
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
    try { await o.send(rows); } catch (e) { /* ciche: statystyka nie jest warta błędu */ }
    inFlight = false;
    schedule();
    return true;
  }

  return { note, flush, pendingCount: () => pending.size };
}

/** Okablowanie w przeglądarce: nasłuch kliknięć (także środkowy przycisk), window.open i zdarzenia ukrycia strony. */
export function initSellyExits({ config, getToken, hasToken, getAdminUrl }) {
  const adminUrl = () => getAdminUrl();
  const c = createExitCounter({
    send: rows => deliver({ config, only: 'A', getToken: (f, k) => (hasToken() ? getToken(f, k) : Promise.reject(new Error('niezalogowany'))),
      action: 'client:exits', params: { rows }, fetchImpl: (u, opts) => fetch(u, { ...opts, keepalive: true }) }),   // keepalive: przeżywa zamknięcie karty
  });
  const note = href => { try { const s = sellyRouteOf(href, adminUrl(), location.href); if (s) c.note(s, panelRouteOf(location.hash)); } catch (e) { /* ignorujemy */ } };
  const onClick = ev => {
    if (ev.button > 1) return;   // lewy i środkowy; prawy (menu) nie otwiera strony
    const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (a) note(a.getAttribute('href'));
  };
  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onClick, true);
  // Przyciski otwierające Selly przez window.open (bez elementu <a>)
  const open = window.open;
  window.open = function (u, ...rest) { if (u) note(String(u)); return open.call(this, u, ...rest); };
  // czasy ekranów (próbka sesji): ta sama droga co wyjścia — Worker, sesja, keepalive; wysyłka przy ukryciu strony (perf.flush pilnuje 1 / min)
  if (perf.on) perf.setSender(m => deliver({ config, only: 'A', getToken: (f, k) => (hasToken() ? getToken(f, k) : Promise.reject(new Error('niezalogowany'))),
    action: 'perf:note', params: { m }, fetchImpl: (u, opts) => fetch(u, { ...opts, keepalive: true }) }));
  const hide = () => { if (document.visibilityState === 'hidden') { c.flush(true); perf.flush(); } };
  document.addEventListener('visibilitychange', hide);
  window.addEventListener('pagehide', () => { c.flush(true); perf.flush(); });
  return c;
}

// ─── Czasy ekranów (prawdziwi użytkownicy, bez danych osobowych) ─────────────────────────────────────────────────────────────────
// Próbka sesji (karty): 1 / N z config.js „perfSample” (domyślnie 5; 0 = wyłączone; 1 = każda sesja), decyzja zapamiętana w sessionStorage.
// Pomiar na przejście do innej ścieżki (zmiana samych filtrów „?…” się nie liczy): rama = ekran zamontowany (core/router.js → onMounted),
// treść = mount zakończony i brak wywołań API w toku przez PERF_QUIET_MS (czas ostatniej odpowiedzi), api = liczba i łączny czas wywołań
// (core/client.js). Pierwsze wejście w ciągu PERF_COLD_MAX_MS od otwarcia strony i bez wcześniejszego kliknięcia / klawisza (logowanie)
// liczy się od otwarcia strony (cold — z wczytaniem plików).
// Wysyłamy WYŁĄCZNIE: trasę z allowlisty routera (id modułu + znany podwidok, inaczej „:id”; segment z cyfrą → „inne”), 3 czasy, liczbę API,
// typ połączenia (5 wartości), telefon tak / nie, cold. Akcja perf:note z sesją, ≤ 20 pomiarów, najwyżej raz na minutę: przy ukryciu strony
// albo po PERF_SEND_EVERY pomiarach (keepalive przy zamykaniu karty bywa gubione na iOS). Żadnego żądania przy otwarciu ekranu.
export const PERF_MAX_ROWS = 20, PERF_SEND_EVERY = 10, PERF_QUIET_MS = 400, PERF_COLD_MAX_MS = 15000, PERF_MAX_MS = 120000;
export const PERF_SAMPLE_DEFAULT = 5, PERF_SAMPLE_KEY = 'osa-perf-sample';
const NETS = ['4g', '3g', '2g', 'slow-2g'];
const SEG_RE = /^[a-z][a-z-]{0,29}$/;

/** Trasa do statystyki: „moduł”, „moduł/podwidok” (tylko podwidok z listy routes modułu) albo „moduł/:id”; nieznany moduł → „inne”. */
export function perfRoute(mod, parts) {
  if (!mod || typeof mod.id !== 'string' || !SEG_RE.test(mod.id)) return 'inne';
  const p = parts && parts[0];
  if (!p) return mod.id;
  return mod.id + '/' + (Array.isArray(mod.routes) && mod.routes.includes(p) && SEG_RE.test(p) ? p : ':id');
}

/** Czy ta sesja (karta) jest w próbce. n = perfSample z config.js (0 / brak liczby ≥ 1 = wyłączone). */
export function perfSampled(n, storage, rand) {
  n = n == null ? PERF_SAMPLE_DEFAULT : Number(n);
  if (!(n >= 1)) return false;
  let v = null;
  try { v = storage && storage.getItem(PERF_SAMPLE_KEY); } catch (e) { v = null; }
  if (v !== '1' && v !== '0') { v = (rand || Math.random)() < 1 / n ? '1' : '0'; try { if (storage) storage.setItem(PERF_SAMPLE_KEY, v); } catch (e) { /* bez zapisu */ } }
  return v === '1';
}

const clampMs = v => Math.max(0, Math.min(PERF_MAX_MS, Math.round(v)));

/** Rdzeń bez przeglądarki (zegar, timery, połączenie, telefon wstrzykiwane). on = false → wszystkie wywołania nic nie robią. */
export function createPerfCollector(o) {
  const now = o.now, setTimer = o.setTimer || ((f, ms) => setTimeout(f, ms)), clearTimer = o.clearTimer || (t => clearTimeout(t));
  const on = !!o.on, pending = [];
  let nav = null, first = true, last = 0, inFlight = false, send = o.send || null;

  function finish(n) {
    if (!n || n !== nav) return;
    nav = null; clearTimer(n.timer); clearTimer(n.guard);
    if (!n.route || n.frame < 0 || !n.mounted || n.inflight) return;   // przerwane przed treścią (inne przejście, błąd) — bez pomiaru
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
  /** Start przejścia (router: zmiana ścieżki). */
  function start() {
    if (!on) return;
    const inherit = !!(nav && nav.cold && nav.frame < 0);   // przekierowanie przed ramą (np. pusty adres → trasa domyślna) — nadal pierwsze wejście
    if (nav) finish(nav);
    const t = now(), cold = inherit || (first && t < PERF_COLD_MAX_MS && !(o.interacted && o.interacted()));   // po logowaniu (klik / klawisz) to nie czas wczytania
    first = false;
    nav = { t0: cold ? 0 : t, cold, route: '', frame: -1, mounted: false, n: 0, apiMs: 0, inflight: 0, lastEnd: 0, timer: null, guard: null };
    const n = nav;
    n.guard = setTimer(() => { if (nav === n) { nav = null; clearTimer(n.timer); } }, PERF_MAX_MS);   // treść się nie doczekała — porzucamy
  }
  /** Ekran zamontowany (rama); r = wynik mount (Promise przy async mount). */
  function mounted(route, r) {
    const n = nav;
    if (!n || n.frame >= 0) return;
    n.route = route; n.frame = now();
    const done = () => { n.mounted = true; check(n); };
    if (r && typeof r.then === 'function') r.then(done, () => { if (nav === n) finish(n); }); else done();
  }
  /** Początek wywołania API → funkcja końca (albo null, gdy nic nie mierzymy). */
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
    try { await send(rows); } catch (e) { /* ciche: statystyka nie jest warta błędu */ }
    inFlight = false;
    return true;
  }
  return { on, start, mounted, apiStart, flush, setSender: f => { send = f; }, pending: () => pending.slice() };
}

const PG = typeof globalThis !== 'undefined' ? globalThis : {};
function browserPerf() {
  if (PG.__osaPerf) return PG.__osaPerf;   // jedna kopia na kartę (także przy mieszaniu wersji plików po wdrożeniu)
  let on = false, touched = false;
  try { on = typeof performance !== 'undefined' && perfSampled((PG.OSA_CONFIG || {}).perfSample, PG.sessionStorage); } catch (e) { on = false; }
  if (on && typeof document !== 'undefined') for (const e of ['keydown', 'pointerdown']) document.addEventListener(e, () => { touched = true; }, { capture: true, once: true });
  return (PG.__osaPerf = createPerfCollector({ on, now: () => performance.now(), interacted: () => touched,
    net: () => { const c = PG.navigator && PG.navigator.connection; return c && c.effectiveType; },
    mobile: () => typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches }));
}
export const perf = browserPerf();
