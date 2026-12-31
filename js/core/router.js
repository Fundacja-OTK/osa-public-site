// Router hash: #/<moduł>[/<podwidok>...], np. #/licencje, #/licencje/orszaki, #/magazyny/stany.
// Moduł rejestruje się obiektem { id, title, icon?, routes, mount(el, params), unmount() }:
//   routes  — lista podwidoków (pierwszy = domyślny), tylko informacyjnie / do nawigacji
//   mount   — pokaż moduł w kontenerze `el`; wołane przy każdej zmianie trasy w obrębie modułu (ma być idempotentne)
//   unmount — moduł przestaje być widoczny (stan zostaje; kontener jest tylko ukrywany)
//   load    — (zamiast mount) moduł wczytywany przy pierwszym wejściu: async () => moduł; podmieniany w rejestrze.
//             Na czas wczytywania kontener modułu pokazuje szkielet (hooks.loading) i nagłówek strony (onLoading) — nigdy pusty obszar.
//   prefetch — (opcjonalnie, przy load) wstępne wczytanie bez pokazywania, np. po najechaniu na pozycję menu (prefetch(id))
// params = { parts: ['orszaki'], view: 'orszaki' | '', query: URLSearchParams } (query = część po „?” w hashu, np. #/zamowienia?status=9).

//
// Odporność (ekran nigdy nie zostaje pusty ani ze szkieletem na zawsze):
//   • błąd wczytania kodu modułu (load) albo wyjątek w mount (także odrzucony Promise z async mount) → w kontenerze modułu komunikat
//     z przyciskiem „Spróbuj ponownie” (hooks.failed), a nie cichy powrót na trasę domyślną;
//   • jeden router na kartę: stan trzymany w globalThis.__osaRouter. Po wdrożeniu nowej wersji przy otwartej karcie (albo ze starym index.html
//     z pamięci przeglądarki) leniwie wczytany moduł może zaimportować router.js pod nowym ?v= — druga kopia pliku korzysta wtedy z tego
//     samego stanu (rejestr modułów, kontener, bieżąca trasa), więc go('/x', { replace: true }) z nowego modułu dalej działa,
//     a powłoka dostaje zdarzenie „osa:skew” (pasek „Jest nowa wersja panelu”).

function createRouter() {
  const modules = new Map();
  const hooks = { container: null, onRoute: null, onLoading: null, loading: null, fallback: null, failed: null, onNav: null, onMounted: null };
  let current = null; // { mod, el }
  let leaveGuard = null, lastHash = null;
  const extraGuards = [];
  let resolveSeq = 0;
  // Pozycja przewinięcia: nowy ekran (inna ścieżka) zaczyna się od góry; powrót (Wstecz w przeglądarce albo link „← Lista”
  // prowadzący tam, skąd przyszliśmy) przywraca miejsce na liście. Zmiana samych filtrów (?…) nie przewija.
  const scrollMem = new Map(), cameFrom = new Map();
  let appNav = false, scrollJob = 0;
  if (typeof document !== 'undefined') document.addEventListener('click', ev => {
    const a = ev.target && ev.target.closest && ev.target.closest('a[href^="#"]');
    if (a && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && ev.button === 0) appNav = true;
  }, true);
  const pathOf = h => String(h || '').split('?')[0];
  function restoreScroll(y) {
    const job = ++scrollJob, t0 = Date.now();
    const stop = () => { scrollJob++; off(); };
    const off = () => { for (const e of ['wheel', 'touchstart', 'keydown']) removeEventListener(e, stop, true); };
    for (const e of ['wheel', 'touchstart', 'keydown']) addEventListener(e, stop, true);   // użytkownik sam przewija — nie przeszkadzamy
    const tick = () => {
      if (job !== scrollJob) return;
      if (document.documentElement.scrollHeight - innerHeight >= y - 1) { scrollTo(scrollX, y); off(); return; }
      if (Date.now() - t0 > 3000) { off(); return; }   // treść się nie doczytała — zostajemy, gdzie jesteśmy
      requestAnimationFrame(tick);
    };
    tick();
  }
  function placeScroll(prev, next, fromApp) {
    if (prev == null || pathOf(prev) === pathOf(next)) return;
    const back = !fromApp || cameFrom.get(prev) === next;
    if (!cameFrom.has(next) || !back) cameFrom.set(next, prev);
    if (back && scrollMem.has(next)) restoreScroll(scrollMem.get(next));
    else { scrollJob++; scrollTo(scrollX, 0); }
  }

  // Numer wpisu historii (history.state.osaIdx): po „Anuluj” w pytaniu o niezapisane zmiany wracamy na wpis, z którego użytkownik wyszedł.
  // Powrót poznajemy po numerze, nie po adresie — ekrany zmieniają swój adres same (zakładka ?tab=, ?sel=, wyszukiwanie), bez wiedzy routera.
  // curIdx: wpis pokazanego ekranu; pos: wpis, na którym stoi przeglądarka (w trakcie pytania inny); shown: prawdziwy adres pokazanego ekranu.
  let curIdx = 1, pos = 1, shown = null, asking = 0;
  const hashIn = u => { const i = String(u || '').indexOf('#'); return i < 0 ? '' : String(u).slice(i); };
  const idxOf = () => { const n = history.state && history.state.osaIdx; return Number.isInteger(n) ? n : null; };
  // Adres zmieniony, zanim panel się uruchomił, nie ma numeru; miejsce w historii podaje wtedy przeglądarka (Navigation API), żeby „wstecz” nie wyglądało jak nowy wpis
  const navIdx = () => { try { const i = navigation.currentEntry.index; return Number.isInteger(i) && i >= 0 ? i : null; } catch (e) { return null; } };
  let posNav = null;
  const stamp = n => { pos = n; posNav = navIdx(); try { history.replaceState({ ...(history.state || {}), osaIdx: n }, ''); } catch (e) { /* bez numeru */ } };
  function onHash(ev) {
    if (!ev || !ev.oldURL) return again();   // zdarzenie z kodu panelu = pokaż bieżący ekran od nowa
    if (!asking) shown = hashIn(ev.oldURL);
    const n = idxOf(), ni = navIdx(), back = n === null && ni !== null && posNav !== null && ni < posNav, pushed = n === null && !back;
    if (back) stamp(pos + ni - posNav); else if (pushed) stamp(pos + 1); else { pos = n; posNav = ni; }
    if (pos === curIdx) { if (asking) resolveSeq++; appNav = false; return undefined; }   // przeglądarka wróciła na pokazany ekran — nie rysujemy go od nowa
    return resolve(pushed);
  }
  const again = () => { if (!asking) shown = location.hash; return resolve(); };
  /** „Anuluj”: z powrotem na wpis pokazanego ekranu. pushed: link dodał nowy wpis — dostaje od razu adres ekranu, a potem i tak zostaje „do przodu”. */
  function stay(pushed) {
    const d = curIdx - pos;
    if (pushed || !d) history.replaceState(history.state, '', shown);
    if (d) { pos = curIdx; if (posNav !== null) posNav += d; history.go(d); }
  }

  function register(mod) {
    if (!mod || !mod.id) throw new Error('Moduł bez id');
    modules.set(mod.id, mod);
    return mod;
  }
  const getModule = id => modules.get(id) || null;
  function prefetch(id) {
    const m = modules.get(id);
    if (m && m.load && !m.mount && m.prefetch) m.prefetch();
  }
  const listModules = () => [...modules.values()];

  function go(path, opts) {
    const h = '#/' + String(path).replace(/^[#/]+/, '');
    // Kliknięto link, a przeglądarka jeszcze tego nie zgłosiła (hashchange w kolejce): spóźniona poprawka adresu z poprzedniego ekranu
    // (np. lista odświeżona w tle zapisuje swoje filtry) nadpisałaby nowy adres i klik by przepadł
    if (opts && opts.replace && lastHash !== null && !asking && idxOf() !== pos) return;
    appNav = true;
    if (opts && opts.replace && !asking) shown = location.hash;
    if (opts && opts.replace) history.replaceState(history.state, '', h); else if (location.hash !== h) location.hash = h;
    if (opts && opts.replace) resolve();
  }

  function containerFor(mod) {
    let el = document.getElementById('mod-' + mod.id);
    if (!el) {
      el = document.createElement('section');
      el.id = 'mod-' + mod.id;
      el.className = 'module';
      el.hidden = true;
      el.setAttribute('aria-label', mod.title || mod.id);
      hooks.container.append(el);
    }
    return el;
  }

  // Strażnik wyjścia (np. niezapisane zmiany w karcie): zwraca komunikat → potwierdzenie; „Anuluj” przywraca poprzedni adres.
  // Dodatkowe strażniki (kilka modułów naraz, np. karta produktu obok karty zamówienia): każdy zwraca komunikat albo null.
  // Zamknięcie albo odświeżenie karty przeglądarki pyta o to samo co przejście do innego ekranu ('' = dowolny inny adres).
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('beforeunload', ev => { if (guardMessage('')) { ev.preventDefault(); ev.returnValue = ''; } });
  function guardMessage(hash) {
    for (const g of [leaveGuard, ...extraGuards]) { const m = g && g(hash); if (m) return m; }
    return null;
  }

  /** Ukrywa bieżący moduł i pokazuje kontener `el` (moduł `mod`). */
  function switchTo(mod, el) {
    if (current && current.mod !== mod && current.el !== el) {
      try { current.mod.unmount && current.mod.unmount(); } catch (e) { /* nie blokuje przejścia */ }
      current.el.hidden = true;
    }
    el.hidden = false;
  }

  /** Szkielet w kontenerze modułu na czas pobierania jego kodu (zamiast pustego obszaru); usuwany przed mount(). */
  function showLoading(stub, params) {
    if (!hooks.loading) return null;
    const el = containerFor(stub);
    switchTo(stub, el);
    current = { mod: stub, el };
    if (hooks.onLoading) { try { hooks.onLoading(stub, params); } catch (e) { /* tylko nagłówek */ } }
    const box = hooks.loading();
    box.setAttribute('data-router-loading', '');
    el.prepend(box);
    return box;
  }

  const clearFailure = el => { for (const n of el.querySelectorAll(':scope > [data-router-error]')) n.remove(); };
  /** Komunikat o błędzie wczytania / pokazania ekranu z „Spróbuj ponownie” (ponawia bieżącą trasę) — zamiast pustej strony. */
  function showFailure(mod, el, err, phase) {
    try { console.error(err); } catch (e) { /* bez konsoli */ }
    clearFailure(el);
    const retry = () => { clearFailure(el); again(); };
    let box = null;
    try { box = hooks.failed && hooks.failed({ mod, err, phase, retry }); } catch (e) { box = null; }
    if (!box) {
      box = document.createElement('div');
      box.className = 'notice error';
      box.textContent = 'Nie udało się ' + (phase === 'load' ? 'wczytać' : 'pokazać') + ' ekranu. ';
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'secondary'; b.textContent = 'Spróbuj ponownie'; b.onclick = retry;
      box.append(b);
    }
    box.setAttribute('data-router-error', phase);
    el.prepend(box);
  }

  async function resolve(pushed) {
    if (idxOf() === null) stamp(pos);   // pierwszy ekran
    const seq = ++resolveSeq;
    const from = shown;
    if (lastHash !== null && location.hash !== from) {
      const msg = guardMessage(location.hash);
      if (msg) {
        asking++;
        let leave = false;
        try { leave = await (await import('./confirm.js?v=56c844f7')).askConfirm(msg, { title: 'Opuścić stronę?', confirmLabel: 'Opuść' }); } finally { asking--; }
        if (seq !== resolveSeq) return;   // w trakcie pytania adres znów się zmienił — rozstrzyga nowsze przejście
        if (!leave) { appNav = false; stay(pushed); return; }
      }
    }
    const prevHash = lastHash, fromApp = appNav;
    appNav = false;
    if (prevHash != null && pathOf(prevHash) !== pathOf(location.hash)) { scrollMem.set(prevHash, scrollY); if (from) scrollMem.set(from, scrollY); }
    lastHash = location.hash;
    curIdx = pos; shown = location.hash;
    // pomiar czasów ekranów (core/sellyExits.js → perf): start przejścia tylko przy zmianie ścieżki (same filtry „?…” to nie nowy ekran)
    if (hooks.onNav && (prevHash == null || pathOf(prevHash) !== pathOf(location.hash))) { try { hooks.onNav(); } catch (e) { /* tylko pomiar */ } }
    const { id, parts, query } = parseHash(location.hash);
    const params = { parts, view: parts[0] || '', query };
    let mod = modules.get(id);
    if (mod && mod.load && !mod.mount) {
      const stub = mod, box = showLoading(stub, params);
      let err = null;
      try {
        const m = await stub.load();
        if (!m || typeof m.mount !== 'function') throw new Error('Moduł „' + id + '” nie ma funkcji mount');
        modules.set(id, m); mod = m;
      } catch (e) { err = e; }
      if (box) box.remove();
      if (seq !== resolveSeq) return;
      // kod ekranu się nie wczytał (sieć, chwilowy błąd serwera plików) — komunikat z ponowieniem w miejscu ekranu, adres zostaje
      if (err) {
        const el = containerFor(stub);
        switchTo(stub, el); current = { mod: stub, el };
        showFailure(stub, el, err, 'load');
        return;
      }
    }
    if (!mod) { const d = hooks.fallback && hooks.fallback(); if (d) go(d, { replace: true }); return; }
    const el = containerFor(mod);
    switchTo(mod, el);
    current = { mod, el };
    clearFailure(el);
    if (hooks.onRoute) { try { hooks.onRoute(mod, params); } catch (e) { console.error(e); } }
    const failed = e => { if (seq === resolveSeq) showFailure(mod, el, e, 'mount'); else console.error(e); };
    try {
      const r = mod.mount(el, params);
      if (r && typeof r.then === 'function') r.then(null, failed);   // async mount: błąd po pierwszym await też kończy się komunikatem
      if (hooks.onMounted) { try { hooks.onMounted(mod, params, r); } catch (e) { /* tylko pomiar */ } }
    } catch (e) { failed(e); }
    if (seq === resolveSeq) placeScroll(prevHash, location.hash, fromApp);
  }

  function startRouter(o) {
    hooks.container = o.container; hooks.fallback = o.fallback; hooks.onRoute = o.onRoute || null;
    hooks.onLoading = o.onLoading || null; hooks.loading = o.loading || null; hooks.failed = o.failed || null;
    hooks.onNav = o.onNav || null; hooks.onMounted = o.onMounted || null;
    // „wstecz” / „dalej”: przeglądarka przewija stronę jeszcze przed hashchange i zapamiętalibyśmy złe miejsce — przewijaniem zajmuje się router;
    // przy odświeżeniu strony (F5) zostaje przywracanie przeglądarki
    const scrollMode = m => { try { history.scrollRestoration = m; } catch (e) { /* starsza przeglądarka */ } };
    scrollMode('manual');
    window.addEventListener('pagehide', () => scrollMode('auto'));
    window.addEventListener('pageshow', ev => { if (ev.persisted) scrollMode('manual'); });
    window.addEventListener('hashchange', onHash);
    resolve();
  }

  return {
    register, getModule, prefetch, listModules, go, startRouter,
    setLeaveGuard: fn => { leaveGuard = fn; },   // tylko dla otwartej karty ze starszą wersją modułów (wspólny stan __osaRouter); nowe moduły go nie mają — jeden kasował strażnika drugiego
    addLeaveGuard: fn => { extraGuards.push(fn); },
    leaveMessage: () => guardMessage(location.hash),
  };
}

export function parseHash(hash) {
  const full = String(hash || '').replace(/^#\/?/, '');
  const qi = full.indexOf('?');
  const query = new URLSearchParams(qi < 0 ? '' : full.slice(qi + 1));
  const parts = (qi < 0 ? full : full.slice(0, qi)).split('/').filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch (e) { return p; } });
  return { id: parts[0] || '', parts: parts.slice(1), query };
}

const G = typeof globalThis !== 'undefined' ? globalThis : window;
const SELF = import.meta.url;
if (!G.__osaRouter) G.__osaRouter = Object.assign(createRouter(), { url: SELF });
else if (G.__osaRouter.url !== SELF) {
  // druga kopia router.js pod innym adresem (?v= innej wersji) = w karcie miesza się kod dwóch wdrożeń
  try { window.dispatchEvent(new CustomEvent('osa:skew', { detail: { file: 'router.js' } })); } catch (e) { /* tylko informacja */ }
}
const R = G.__osaRouter;

export const register = mod => R.register(mod);
export const getModule = id => R.getModule(id);
/** Wstępne wczytanie modułu trasy (bez pokazywania); nic nie robi dla modułów już wczytanych i nieznanych tras. */
export const prefetch = id => R.prefetch(id);
export const listModules = () => R.listModules();
/** Przejście do trasy: go('/magazyny/stany'). Ta sama trasa nie wywoła zdarzenia — wołamy ręcznie. */
export const go = (path, opts) => R.go(path, opts);
/**
 * Czy użytkownik jest nadal tam, gdzie zaczął zapis: const here = placeMark(formularz); await api(…); if (here()) go('/…').
 * Ta sama ścieżka (bez filtrów „?…”) i ten sam, niewymieniony element. Bez tego odpowiedź po wyjściu przenosiła go z powrotem albo rysowała kartę A pod adresem B.
 */
export const placeMark = node => { const path = () => location.hash.split('?')[0], at = path(); return () => path() === at && (!node || node.isConnected); };
export const addLeaveGuard = fn => R.addLeaveGuard(fn);
/** Komunikat strażnika dla bieżącego adresu (np. niezapisane zmiany) albo null — dla odświeżenia strony poza routerem. */
export const leaveMessage = () => R.leaveMessage();
/**
 * @param {{ container: HTMLElement, fallback: () => string, onRoute?: (mod, params) => void }} o
 *   fallback — trasa domyślna (np. '/licencje'), gdy hash jest pusty albo nieznany
 *   loading  — () => element szkieletu na czas wczytywania kodu modułu; onLoading(stub, params) — np. tytuł strony od razu
 *   failed   — ({ mod, err, phase: 'load'|'mount', retry }) => element komunikatu o błędzie (z przyciskiem wołającym retry)
 *   onNav    — () => void: początek przejścia na inną ścieżkę; onMounted(mod, params, wynikMount) — ekran zamontowany (pomiar czasów ekranów)
 */
export const startRouter = o => R.startRouter(o);
