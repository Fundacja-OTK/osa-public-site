// Świeżość danych zamówień w otwartym panelu (lista zamówień, pulpit; do użycia także w innych widokach zamówień).
//
//   • kontrolka „Odśwież · dane sprzed 40 s” — klik pobiera zmiany z Selly teraz (orders:refresh) i wczytuje widok od nowa,
//   • co pollMs (gdy karta przeglądarki jest widoczna) tani odczyt znacznika wersji (orders:stamp — 1 wiersz bazy, bez Selly);
//     widok wczytywany od nowa tylko, gdy znacznik się zmienił (i najwyżej raz na bgGapMs),
//   • powrót do karty / okna (visibilitychange, focus): gdy dane starsze niż maxAgeMs — pobranie zmian z Selly i ewentualnie widoku,
//   • nic nie dzieje się, gdy busy() (otwarty formularz, okno dialogowe, użytkownik właśnie klika w listę) — spróbujemy przy następnym takcie.
// Serwer pilnuje limitów (orders:refresh: raz na 20 s dla wszystkich, budżet Selly) — tu tylko uprzejme odstępy.
//
// Użycie:
//   const live = liveRefresh({ id: 'ord', reload: ({ background, manual }) => loadList(...), busy: () => … });
//   toolbar.append(live.node); live.start();   // po każdym wczytaniu danych: live.loaded(r.stamp); przy wyjściu z widoku: live.stop()

import { el } from './ui.js?v=8393ab54';
import { api as defaultApi } from './client.js?v=8393ab54';

const SEC = 1000;

/** „dane aktualne” / „dane sprzed 40 s” / „sprzed 3 min” / „dane z 14:05” / starsze niż doba: „dane z 28.11 14:05”. */
export function ageText(ms) {
  const s = Math.max(0, Math.round(ms / SEC));
  if (s < 10) return 'dane aktualne';
  if (s < 60) return 'dane sprzed ' + s + ' s';
  const m = Math.floor(s / 60);
  if (m < 60) return 'dane sprzed ' + m + ' min';
  const d = new Date(Date.now() - ms), hm = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  if (m < 20 * 60) return 'dane z ' + hm;
  return 'dane z ' + d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'numeric' }) + ' ' + hm;
}
/** Pełna data i godzina do podpowiedzi („28.11.2026, 14:05:12”). */
export const fullTime = ms => new Date(ms).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'medium' });

/** Godzina danych do zdania „dane z godz. …”: dziś „14:05”, wcześniej z datą („28.11, 14:05”). */
export function dataHour(ms) {
  const d = new Date(ms), hm = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  return new Date().toDateString() === d.toDateString() ? hm : d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'numeric' }) + ', ' + hm;
}
export const AUTO_RETRY_MS = 30 * SEC;   // jedna samoczynna druga próba po nieudanym „Odśwież”
/** Nieudane pobranie z Selly prostym językiem (bez kodów — szczegół w podpowiedzi). what: „Raport” / „Panel”; again: czy panel sam spróbuje jeszcze raz. */
export const sellyDownText = (what, ms, again) => (again ? 'Selly chwilowo nie odpowiada. ' : 'Selly nadal nie odpowiada. ') + what + ' pokazuje dane '
  + (ms ? 'z godz. ' + dataHour(ms) : 'z ostatniego pobrania') + '. ' + (again ? 'Spróbuję sam jeszcze raz za chwilę.' : 'Panel dociągnie zmiany sam, gdy Selly wróci.');

/** Wynik orders:refresh → krótki komunikat dla użytkownika (albo '' — wtedy pokazujemy wiek danych). */
export function refreshMessage(r, again) {
  if (!r) return '';
  if (r.ran === false) return r.reason === 'recent' ? 'Sprawdzono przed chwilą' : (r.message || 'Odświeżenie wstrzymane');
  if (r.error) return sellyDownText('Panel', r.dataMs, again);
  if (r.changed) return 'Zaktualizowano: ' + r.changed + ' zam.';
  return 'Bez zmian w Selly';
}

export function liveRefresh(o) {
  const api = o.api || defaultApi;
  const pollMs = o.pollMs || 30 * SEC, maxAgeMs = o.maxAgeMs || 30 * SEC, bgGapMs = o.bgGapMs != null ? o.bgGapMs : 60 * SEC;
  const busy = () => { try { return !!(o.busy && o.busy()); } catch (e) { return true; } };
  const now = () => (o.now ? o.now() : Date.now());
  const S = { known: null, checkedAt: 0, lastBgAt: 0, active: false, inflight: false, pollTimer: 0, tickTimer: 0, retryTimer: 0,
    noStamp: false, noPull: false, msg: '', msgTip: '', msgUntil: 0, backoff: 1, againTimer: 0 };

  const label = el('span', { class: 'live-age', id: o.id + 'LiveAge', 'aria-live': 'polite' });
  const btn = el('button', { type: 'button', class: 'ghost live-btn', id: o.id + 'LiveBtn',
    title: 'Pobierz zmiany z Selly teraz i odśwież widok. Panel sam sprawdza zmiany co ok. 30 s, gdy ta karta jest otwarta, oraz po powrocie do niej.',
    onclick: () => run({ manual: true }) }, '↻ Odśwież');
  const node = el('span', { class: 'live-ctl', id: o.id + 'Live',
    title: 'Dane pochodzą z kopii zamówień w panelu, synchronizowanej z Selly co minutę. Zmiany z Selly pojawiają się same; „Odśwież” pobiera je od razu.' }, btn, label);

  const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
  function render() {
    const t = now();
    if (S.msg && t < S.msgUntil) label.textContent = S.msg;
    else { S.msg = ''; S.msgTip = ''; label.textContent = S.checkedAt ? ageText(t - S.checkedAt) : ''; }
    label.classList.toggle('tip', !!S.checkedAt);
    label.title = S.msgTip ? S.msgTip : S.checkedAt ? 'Ostatnie sprawdzenie zmian: ' + fullTime(Date.now() - (t - S.checkedAt)) + '.' : '';
  }
  const say = (text, ms = 6 * SEC, tip = '') => { S.msg = text; S.msgTip = tip; S.msgUntil = now() + ms; render(); };

  async function reload(kind) {
    S.lastBgAt = now();
    await o.reload(kind);   // moduł woła live.loaded(stamp) po udanym wczytaniu
  }

  /** Pobranie zmian z Selly (gdy wolno) + wczytanie widoku, gdy znacznik się zmienił (albo zawsze przy kliknięciu). */
  async function run({ manual = false, again = false } = {}) {
    if (!S.active) return;
    if (S.inflight) { if (manual) { clearTimeout(S.againTimer); S.againTimer = setTimeout(() => run({ manual, again }), 300); } return; }   // klik i obiecana druga próba nie przepadają, gdy akurat trwa sprawdzanie w tle
    if (!manual && busy()) return;
    if (manual) clearTimeout(S.againTimer);
    if (again && busy()) { S.againTimer = setTimeout(() => run({ manual, again }), 5 * SEC); return; }   // samoczynna druga próba czeka, aż zamkniesz formularz / skończysz klikać
    S.inflight = true;
    if (manual) { btn.disabled = true; btn.classList.add('busy'); say('Sprawdzam zmiany w Selly…', 60 * SEC); }
    try {
      let r = null, down = '';   // down: powód nieudanego pobrania z Selly (podpowiedź)
      if (!S.noPull) {
        try { r = await api('orders:refresh', {}); if (r && r.error) down = r.detail || r.error; }
        catch (e) { if (e && e.code === 501) S.noPull = true; else if (!(e && e.code >= 400 && e.code < 500)) down = String((e && e.message) || e); r = null; }
      }
      const stamp = r && r.stamp != null ? r.stamp : null;
      if (manual) await reload({ background: false, manual: true });
      else if (stamp == null) { S.inflight = false; await poll(); }   // bez odświeżenia z Selly — przynajmniej znacznik
      else if (stamp !== S.known) { if (!busy()) await reload({ background: true }); }
      else S.checkedAt = now();
      if (r && r.ran === false && r.reason === 'recent' && r.retryInMs) later(r.retryInMs + 500);   // czyjeś odświeżenie w toku — sprawdzimy jego wynik
      if (down && r && r.dataMs) S.checkedAt = Math.min(S.checkedAt, r.dataMs);   // wiek danych liczony od ostatniego udanego pobrania
      if (manual && down) {
        say(refreshMessage(r || { error: down }, !again), again ? 15 * SEC : AUTO_RETRY_MS + 5 * SEC, 'Powód: ' + down);
        if (!again) S.againTimer = setTimeout(() => run({ manual: true, again: true }), o.retryMs || AUTO_RETRY_MS);
      } else if (manual) say(r ? refreshMessage(r) : 'Odświeżono z kopii panelu');
    } catch (e) {
      if (manual) say('Nie udało się odświeżyć — spróbuj za chwilę');
    } finally {
      S.inflight = false; btn.disabled = false; btn.classList.remove('busy'); render();
    }
  }

  /** Tani takt: znacznik wersji (bez Selly). */
  async function poll() {
    if (!S.active || S.inflight || S.noStamp || !visible() || busy()) return;
    S.inflight = true;
    try {
      const r = await api('orders:stamp', {});
      S.backoff = 1;
      if (r && r.stamp != null && r.stamp !== S.known) {
        if (now() - S.lastBgAt >= bgGapMs && !busy()) await reload({ background: true });
      } else S.checkedAt = now();
    } catch (e) {
      if (e && e.code === 501) S.noStamp = true;   // backend zapasowy nie zna znacznika — kontrolka działa dalej tylko na żądanie
      else S.backoff = Math.min(8, S.backoff * 2);
    } finally { S.inflight = false; render(); }
  }

  function later(ms) { clearTimeout(S.retryTimer); S.retryTimer = setTimeout(() => poll(), ms); }
  function schedule() {
    clearTimeout(S.pollTimer);
    if (!S.active) return;
    S.pollTimer = setTimeout(async () => { await poll(); schedule(); }, pollMs * S.backoff);
  }
  function onVisible() {
    if (!S.active || !visible()) return;
    render();
    if (now() - S.checkedAt > maxAgeMs) run();
  }

  return {
    node,
    /** Po każdym wczytaniu danych widoku (r.stamp z orders:list / orders:meta / dashboard:get). */
    loaded(stamp) { if (stamp != null) S.known = stamp; S.checkedAt = now(); render(); },
    start() {
      if (S.active) return;
      S.active = true; S.backoff = 1;
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('focus', onVisible);
      S.tickTimer = setInterval(() => { if (visible()) render(); }, 10 * SEC);
      schedule(); render();
    },
    stop() {
      S.active = false;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      clearInterval(S.tickTimer); clearTimeout(S.pollTimer); clearTimeout(S.retryTimer); clearTimeout(S.againTimer);
    },
    refresh: () => run({ manual: true }),
    poll, onVisible,
    get state() { return { ...S }; },
  };
}

/** Wiersze, które zmieniły się między dwoma wczytaniami (po id i treści) — do krótkiego podświetlenia. */
export function changedIds(prevRows, rows, key = r => r.id) {
  if (!prevRows) return new Set();
  const before = new Map(prevRows.map(r => [String(key(r)), JSON.stringify(r)]));
  const out = new Set();
  for (const r of rows || []) { const k = String(key(r)), b = before.get(k); if (b !== JSON.stringify(r)) out.add(k); }
  return out;
}

/**
 * Znacznik świeżości dla danych z kopii panelu (bez pobierania z Selly na żądanie) — ten sam wygląd co liveRefresh:
 * „↻ Odśwież · dane sprzed 3 min” z podpowiedzią (skąd dane, dokładny czas synchronizacji). Bez zapytań w tle — tylko zegar co 30 s.
 *   const f = freshStamp({ id: 'cli', onRefresh: () => lv.reload({ manual: true }), source: 'kopii klientów' });
 *   toolbar.append(f.node); f.set(d.syncedMs);   // przy wyjściu z widoku: f.stop()
 *   opcjonalnie: btnTip (podpowiedź przycisku), tip(ms) → podpowiedź znacznika (np. dane pobrane z Selly na żywo, nie z kopii)
 */
export function freshStamp(o) {
  const S = { ms: 0, timer: 0 };
  const src = o.source || 'kopii panelu';
  const label = el('span', { class: 'live-age tip', id: o.id + 'FreshAge' });
  const btn = o.onRefresh ? el('button', { type: 'button', class: 'ghost live-btn', id: o.id + 'FreshBtn',
    title: o.btnTip || 'Wczytaj widok ponownie z ' + src + '. Kopia synchronizuje się z Selly w tle — najświeższe zmiany mogą pojawić się z opóźnieniem.',
    onclick: async () => { btn.disabled = true; btn.classList.add('busy'); try { await o.onRefresh(); } finally { btn.disabled = false; btn.classList.remove('busy'); } } }, '↻ Odśwież') : null;
  const node = el('span', { class: 'live-ctl fresh-ctl', id: o.id + 'Fresh', hidden: true }, btn, label);
  const now = () => (o.now ? o.now() : Date.now());
  function render() {
    if (!S.ms) { node.hidden = true; return; }
    node.hidden = false;
    label.textContent = ageText(now() - S.ms);
    label.title = o.tip ? o.tip(S.ms, fullTime(S.ms)) : 'Dane z ' + src + ', synchronizowanej z Selly w tle. Ostatnia synchronizacja: ' + fullTime(S.ms) + '.';
  }
  return {
    node,
    get shown() { return !!S.ms; },
    /** Czas synchronizacji danych (ms); 0 / brak = znacznik ukryty. Włącza zegar (co 30 s) do stop(). */
    set(ms) {
      S.ms = Number(ms) || 0; render();
      if (S.ms && !S.timer && typeof setInterval === 'function') S.timer = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') render(); }, 30 * SEC);
    },
    stop() { clearInterval(S.timer); S.timer = 0; },
    render,
  };
}
