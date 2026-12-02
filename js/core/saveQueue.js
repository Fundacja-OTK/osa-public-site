/**
 * Kolejka zapisu odporna na słaby zasięg (Tryb magazynowy) — bez DOM, testowalna w Node.
 * Zapisy idą po kolei (jeden naraz), stan jest trwały w `storage` (po przeładowaniu strony kolejka wraca i wysyła dalej),
 * a ten sam `opId` przy każdej powtórce czyni ponowienie bezpiecznym (serwer zwraca zapamiętany wynik).
 *
 *   const q = createSaveQueue({ key, send: item => api(item.action, item.params), onChange: q => repaint(q) });
 *   q.add({ id: '12', label: 'Chorągiewka', action: 'products:update', params: { id: '12', fields: { weight: '1.2' } } });
 *
 * Element: { qid, id, label, action, params (z opId), state: 'pending'|'sending'|'retry'|'rejected', tries, error, at, nextAt }.
 *  - błąd przejściowy (brak `code`, 'timeout', 5xx, 408, 429) → `retry` z rosnącą przerwą (2 s, 5 s, 15 s, 60 s, potem co 60 s);
 *  - błąd trwały (4xx poza 408 / 429) → `rejected`: zostaje na liście z komunikatem, aż użytkownik zrobi retry(id) („Popraw”) albo drop(id);
 *  - w `params` tylko pola produktu — kolejka nie przechowuje danych osobowych.
 */

export const DELAYS = [2000, 5000, 15000, 60000];
export const MAX_ITEMS = 200;

/** Błąd trwały: serwer odrzucił zapis (4xx poza 408 / 429) — ponawianie nic nie zmieni. */
export function isPermanent(e) {
  const c = e && typeof e.code === 'number' ? e.code : (e && /^\d{3}$/.test(String(e.code || '')) ? Number(e.code) : 0);
  return c >= 400 && c < 500 && c !== 408 && c !== 429;
}

const delayFor = tries => DELAYS[Math.min(Math.max(tries, 1), DELAYS.length) - 1];

export function createSaveQueue(o) {
  const key = o.key || 'osa-save-queue';
  const now = o.now || (() => Date.now());
  const T = o.timers || { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: id => clearTimeout(id) };
  let store = o.storage;
  if (store === undefined) { try { store = typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { store = null; } }
  let items = [], timer = null, busy = false, stopped = false, seq = 0;

  const persist = () => { if (!store) return; try { store.setItem(key, JSON.stringify(items)); } catch (e) { /* pełny / zablokowany magazyn: kolejka działa w pamięci */ } };
  const emit = () => { if (o.onChange) { try { o.onChange(api); } catch (e) { /* błąd widoku nie zatrzymuje zapisów */ } } };
  const rnd = () => Math.random().toString(36).slice(2, 8);
  const newId = () => 'q' + now().toString(36) + (++seq).toString(36) + rnd();

  // Przywrócenie po „przeładowaniu”: wysyłany w chwili zamknięcia strony wraca jako oczekujący, z tym samym opId
  try {
    const raw = store && store.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    if (Array.isArray(arr)) items = arr.filter(i => i && i.qid && i.action && i.params).slice(0, MAX_ITEMS).map(i => ({ ...i, state: i.state === 'sending' ? 'pending' : i.state }));
  } catch (e) { items = []; }

  const clearTimer = () => { if (timer != null) { T.clearTimeout(timer); timer = null; } };
  function schedule(ms) { clearTimer(); if (!stopped) timer = T.setTimeout(() => { timer = null; pump(); }, Math.max(0, ms)); }

  async function pump() {
    if (busy || stopped) return;
    const it = items.find(i => i.state !== 'rejected');
    if (!it) return;
    if (it.state === 'retry' && (it.nextAt || 0) > now()) { schedule(it.nextAt - now()); return; }
    busy = true; clearTimer();
    it.state = 'sending'; it.error = it.error || ''; persist(); emit();
    let ok = false, err = null;
    try { await o.send(it); ok = true; } catch (e) { err = e; }
    busy = false;
    if (!items.includes(it)) { if (!stopped) pump(); return; }   // w trakcie wysyłania użytkownik odrzucił element
    if (ok) items = items.filter(i => i !== it);
    else if (isPermanent(err)) { it.state = 'rejected'; it.error = String((err && err.message) || 'Zapis odrzucony'); }
    else { it.tries = (it.tries || 0) + 1; it.state = 'retry'; it.error = String((err && err.message) || 'brak połączenia'); it.nextAt = now() + delayFor(it.tries); }
    persist(); emit();
    pump();
  }

  const onOnline = () => api.retry();
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('online', onOnline);

  const api = {
    add({ id, label, action, params }) {
      if (items.length >= MAX_ITEMS) throw new Error('Kolejka zapisu jest pełna (' + MAX_ITEMS + ') — poczekaj, aż się wyśle, albo odrzuć nieudane.');
      const qid = newId();
      const it = { qid, id: String(id == null ? '' : id), label: String(label || ''), action, params: { ...params, opId: ('pwm-' + qid).slice(0, 80) }, state: 'pending', tries: 0, error: '', at: now(), nextAt: 0 };
      items.push(it); persist(); emit(); pump();
      return it;
    },
    items: () => items.map(i => ({ ...i, params: { ...i.params } })),
    pending: () => items.filter(i => i.state !== 'rejected').map(i => ({ ...i })),
    failed: () => items.filter(i => i.state === 'rejected').map(i => ({ ...i })),
    /** Bez id: natychmiast ponawia oczekujące (po zdarzeniu „online” albo „Ponów teraz”); z id: także odrzucony element wraca do wysyłki. */
    retry(itemId) {
      let changed = false;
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
    stop() { stopped = true; clearTimer(); if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('online', onOnline); },
  };
  Promise.resolve().then(() => { emit(); pump(); });
  return api;
}
