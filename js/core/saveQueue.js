/**
 * Kolejka zapisu odporna na słaby zasięg (Tryb magazynowy, „Zmień stan” w Magazynach) — bez DOM, testowalna w Node.
 * Zapisy idą po kolei (jeden naraz), stan jest trwały w `storage` (po przeładowaniu strony kolejka wraca i wysyła dalej),
 * a ten sam `opId` przy każdej powtórce czyni ponowienie bezpiecznym (serwer zwraca zapamiętany wynik).
 *
 *   const q = createSaveQueue({ key, owner: login, allow: ['products:update'], send: item => api(item.action, item.params), onChange: q => repaint(q) });
 *   q.add({ id: '12', label: 'Chorągiewka', action: 'products:update', params: { id: '12', fields: { weight: '1.2' } } });
 *
 * Element: { qid, id, label, action, params (z opId), state: 'pending'|'sending'|'retry'|'rejected', tries, error, at, nextAt }.
 *  - błąd przejściowy (brak `code`, 'timeout', 5xx, 408, 429) → `retry` z rosnącą przerwą (2 s, 5 s, 15 s, 60 s, potem co 60 s);
 *  - brak sieci (przeglądarka „offline”) → `retry` bez wysyłania; rusza samo po zdarzeniu „online” (albo „Ponów teraz”);
 *  - 401 (sesja wygasła) → kolejka STOI (nic nie odrzuca) do retry() — po zalogowaniu / „Ponów teraz”;
 *  - błąd trwały (4xx poza 401 / 408 / 429) → `rejected`: zostaje na liście z komunikatem, aż użytkownik zrobi retry(id) („Popraw”) albo drop(id).
 * Bezpieczeństwo: w `params` tylko ID, liczby i pola produktu — nigdy dane osobowe, hasła ani tokeny (zamówień / klientów nie kolejkujemy).
 * `allow` = lista akcji BEZWZGLĘDNYCH (ponowienie nic nie psuje); inna akcja = wyjątek w add(), bo kolejka ponawia dłużej niż
 * 10-minutowe okno idempotencji serwera (OP_TTL_S w shared/failover.js) — przyrost ponowiony po nim dodałby drugi raz.
 * `owner` = login sesji: kolejka zapisana przez inny login jest kasowana przy starcie (zapis nie pójdzie z cudzej sesji).
 */

export const DELAYS = [2000, 5000, 15000, 60000];
export const MAX_ITEMS = 200;
/** Po tylu ms od dodania zapis bezwzględny mógł nadpisać zmianę z tego czasu (sprzedaż) — widok pokazuje „stan mógł się zmienić”. */
export const STALE_MS = 10 * 60 * 1000;
export const MSG_OFFLINE = 'brak zasięgu — wyśle się po powrocie sieci';
export const MSG_AUTH = 'sesja wygasła — zaloguj się ponownie, zapis czeka';

const codeOf = e => (e && typeof e.code === 'number' ? e.code : (e && /^\d{3}$/.test(String(e.code || '')) ? Number(e.code) : 0));
/** Błąd trwały: serwer odrzucił zapis (4xx poza 401 / 408 / 429) — ponawianie nic nie zmieni. */
export function isPermanent(e) {
  const c = codeOf(e);
  return c >= 400 && c < 500 && c !== 401 && c !== 408 && c !== 429;
}
/** Błąd sieci (zapytanie nie doszło / brak odpowiedzi) — to on, a nie `navigator.onLine` (bywa nieprawdziwe), mówi „brak zasięgu”. */
export const isNetError = e => !!e && (e.code == null || e.code === 'timeout');

const delayFor = tries => DELAYS[Math.min(Math.max(tries, 1), DELAYS.length) - 1];
const browserOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

// ─── Stan sieci + rejestr kolejek (jeden na kartę — globalThis, także gdy w karcie są dwie kopie pliku) ─────────────
// Pigułkę „Brak zasięgu · N czeka” rysuje core/shell.js po zdarzeniu `osa-net` (window) — bez importu tego pliku przy starcie panelu.
const G = typeof globalThis !== 'undefined' ? globalThis : {};
export function createNetStatus(win) {
  const queues = new Map();   // key → { q, label, href }
  let failed = false;          // ostatnia wysyłka z kolejki skończyła się błędem sieci (navigator.onLine bywa true bez zasięgu)
  const ns = {
    get offline() { return failed || browserOffline(); },
    setOffline(v) { if (failed !== !!v) { failed = !!v; ns.notify(); } },
    register(key, q, meta) { queues.set(key, { q, label: (meta && meta.label) || '', href: (meta && meta.href) || '' }); ns.notify(); },
    unregister(key) { if (queues.delete(key)) ns.notify(); },
    /** [{ key, label, href, q, items }] — tylko kolejki z czymkolwiek do pokazania. */
    list() { return [...queues].map(([key, x]) => ({ key, label: x.label, href: x.href, q: x.q, items: x.q.items() })).filter(x => x.items.length); },
    waiting() { let n = 0; for (const x of queues.values()) n += x.q.pending().length; return n; },
    rejected() { let n = 0; for (const x of queues.values()) n += x.q.failed().length; return n; },
    authWait() { for (const x of queues.values()) if (x.q.authWait && x.q.authWait()) return true; return false; },
    retryAll() { for (const x of queues.values()) x.q.retry(); },
    /** Wylogowanie: kasuje wszystkie kolejki zarejestrowane w tej karcie. */
    clearAll() { for (const x of queues.values()) x.q.clear(); },
    notify() { if (win && win.dispatchEvent && typeof CustomEvent === 'function') { try { win.dispatchEvent(new CustomEvent('osa-net', { detail: ns })); } catch (e) { /* bez DOM */ } } },
  };
  if (win && win.addEventListener) {
    win.addEventListener('online', () => { failed = false; ns.notify(); });
    win.addEventListener('offline', () => ns.notify());
    // Zamknięcie karty z niewysłanymi zapisami → ostrzeżenie przeglądarki (wpisy zostają w kolejce, ale wyślą się dopiero po ponownym otwarciu)
    win.addEventListener('beforeunload', ev => { if (ns.waiting()) { ev.preventDefault(); ev.returnValue = ''; } });
  }
  return ns;
}
export const netStatus = G.__osaNet || (G.__osaNet = createNetStatus(typeof window !== 'undefined' ? window : null));

export function createSaveQueue(o) {
  const key = o.key || 'osa-save-queue';
  const now = o.now || (() => Date.now());
  const T = o.timers || { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: id => clearTimeout(id) };
  const prefix = o.opPrefix == null ? 'pwm-' : String(o.opPrefix);   // 'pwm-' = zgodność ze starymi wpisami w telefonach
  const allow = Array.isArray(o.allow) ? new Set(o.allow) : null;
  const isOffline = o.isOffline || browserOffline;
  const net = o.net === undefined ? netStatus : o.net;
  let store = o.storage;
  if (store === undefined) { try { store = typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { store = null; } }
  let items = [], timer = null, busy = false, stopped = false, authWait = false, seq = 0;
  const WHO = key + '-who';
  const owner = o.owner ? String(o.owner).toLowerCase() : null;

  const persist = () => {
    if (!store) return;
    try { store.setItem(key, JSON.stringify(items)); if (owner) store.setItem(WHO, owner); } catch (e) { /* pełny / zablokowany magazyn: kolejka działa w pamięci */ }
  };
  const emit = () => {
    if (o.onChange) { try { o.onChange(api); } catch (e) { /* błąd widoku nie zatrzymuje zapisów */ } }
    if (net) net.notify();
  };
  const rnd = () => Math.random().toString(36).slice(2, 8);
  const newId = () => 'q' + now().toString(36) + (++seq).toString(36) + rnd();

  // Przywrócenie po „przeładowaniu”: wysyłany w chwili zamknięcia strony wraca jako oczekujący, z tym samym opId.
  // Kolejka innego loginu (zmiana konta na tym urządzeniu) jest kasowana — zapis nie może pójść z cudzej sesji.
  try {
    const who = store && store.getItem(WHO);
    if (owner && who && who !== owner) { store.removeItem(key); store.removeItem(WHO); }
    const raw = store && store.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    if (Array.isArray(arr)) items = arr.filter(i => i && i.qid && i.action && i.params && (!allow || allow.has(i.action))).slice(0, MAX_ITEMS).map(i => ({ ...i, state: i.state === 'sending' ? 'pending' : i.state }));
  } catch (e) { items = []; }

  const clearTimer = () => { if (timer != null) { T.clearTimeout(timer); timer = null; } };
  function schedule(ms) { clearTimer(); if (!stopped) timer = T.setTimeout(() => { timer = null; pump(); }, Math.max(0, ms)); }

  async function pump() {
    if (busy || stopped || authWait) return;
    const it = items.find(i => i.state !== 'rejected');
    if (!it) return;
    if (it.state === 'retry' && (it.nextAt || 0) > now()) { schedule(it.nextAt - now()); return; }
    if (isOffline()) {   // bez sieci nie wysyłamy (zapytanie i tak by nie doszło); rusza po „online”, zapasowo co 60 s
      if (it.state !== 'retry' || it.error !== MSG_OFFLINE) { it.state = 'retry'; it.error = MSG_OFFLINE; it.nextAt = 0; persist(); emit(); }
      schedule(DELAYS[DELAYS.length - 1]); return;
    }
    busy = true; clearTimer();
    it.state = 'sending'; it.error = it.error || ''; persist(); emit();
    let ok = false, err = null, res;
    try { res = await o.send(it); ok = true; } catch (e) { err = e; }
    busy = false;
    if (net) net.setOffline(!ok && isNetError(err));
    if (!items.includes(it)) { if (!stopped) pump(); return; }   // w trakcie wysyłania użytkownik odrzucił element
    if (ok) { items = items.filter(i => i !== it); if (o.onSent) { try { o.onSent(it, res); } catch (e) { /* widok zamknięty */ } } }
    else if (codeOf(err) === 401) { authWait = true; it.state = 'retry'; it.error = MSG_AUTH; it.nextAt = 0; }
    else if (isPermanent(err)) { it.state = 'rejected'; it.error = String((err && err.message) || 'Zapis odrzucony').slice(0, 300); }
    else { it.tries = (it.tries || 0) + 1; it.state = 'retry'; it.error = isNetError(err) ? MSG_OFFLINE : String((err && err.message) || 'brak połączenia').slice(0, 300); it.nextAt = now() + delayFor(it.tries); }
    persist(); emit();
    pump();
  }

  const onOnline = () => api.retry();
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('online', onOnline);

  const api = {
    key,
    add({ id, label, action, params }) {
      if (allow && !allow.has(action)) throw new Error('Akcja „' + action + '” nie może iść przez kolejkę zapisu (tylko zapisy bezwzględne: ' + [...allow].join(', ') + ').');
      if (items.length >= MAX_ITEMS) throw new Error('Kolejka zapisu jest pełna (' + MAX_ITEMS + ') — poczekaj, aż się wyśle, albo odrzuć nieudane.');
      const qid = newId();
      const it = { qid, id: String(id == null ? '' : id), label: String(label || ''), action, params: { ...params, opId: (prefix + qid).slice(0, 80) }, state: 'pending', tries: 0, error: '', at: now(), nextAt: 0 };
      items.push(it); persist(); emit(); pump();
      return it;
    },
    items: () => items.map(i => ({ ...i, params: { ...i.params } })),
    pending: () => items.filter(i => i.state !== 'rejected').map(i => ({ ...i })),
    failed: () => items.filter(i => i.state === 'rejected').map(i => ({ ...i })),
    /** Czy kolejka czeka na ponowne zalogowanie (401). */
    authWait: () => authWait,
    /** Bez id: natychmiast ponawia oczekujące (po zdarzeniu „online”, zalogowaniu albo „Ponów teraz”); z id: także odrzucony element wraca do wysyłki. */
    retry(itemId) {
      let changed = authWait; authWait = false;
      for (const i of items) {
        if (itemId != null ? i.qid === itemId : i.state === 'retry') {
          if (i.state === 'sending') continue;
          i.state = 'pending'; i.nextAt = 0; if (itemId != null) { i.tries = 0; i.error = ''; } changed = true;
        }
      }
      if (changed) { persist(); emit(); }
      pump();
    },
    drop(itemId) { const n = items.length; items = items.filter(i => i.qid !== itemId); if (items.length !== n) { persist(); emit(); } pump(); },
    /** Kasuje całą kolejkę (wylogowanie). */
    clear() { items = []; authWait = false; clearTimer(); if (store) { try { store.removeItem(key); store.removeItem(WHO); } catch (e) { /* bez magazynu */ } } emit(); },
    stop() { stopped = true; clearTimer(); if (net) net.unregister(key); if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('online', onOnline); },
  };
  if (net) net.register(key, api, { label: o.label, href: o.href });
  Promise.resolve().then(() => { emit(); pump(); });
  return api;
}
