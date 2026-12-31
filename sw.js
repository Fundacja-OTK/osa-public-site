// Pamięć plików panelu (JS i CSS) między wdrożeniami. GitHub Pages po każdym wdrożeniu zmienia ETag wszystkich plików i pozwala trzymać je 10 min,
// więc bez tego przeglądarka pobierała cały panel od nowa, także gdy plik się nie zmienił.
//  • dotyczy WYŁĄCZNIE plików tej strony z adresem ?v=h<skrót treści> (scripts/pack-site.js): ten sam adres = ta sama treść, więc nie może się zestarzeć;
//  • index.html, config.js, dane z serwera panelu i Selly przechodzą bez udziału tego pliku — nic osobowego nie jest tu zapisywane;
//  • znacznik „osa:h…” na końcu pliku musi zgadzać się z adresem (tuż po wdrożeniu serwer może podać starą treść, a zerwane pobranie — pół pliku):
//    niezgodna treść nie trafia do pamięci, a plik jest raz pobierany jeszcze raz z pominięciem pamięci przeglądarki;
//  • każdy błąd (także zawieszona pamięć przeglądarki) = zwykłe pobranie z sieci.
// Wyłączenie: OFF = true i wdrożenie — przeglądarki same usuwają pamięć i ten skrypt (tutaj i w core/preload.js keepFiles), panel działa jak dawniej. NIE wystarczy usunąć pliku ze strony
// (przeglądarka zostawia wtedy ostatnią działającą wersję; stara strona działa z nią normalnie, bo jej adresy nie mają ?v=h…).
const OFF = false;
const CACHE = 'osa-files-1', KEEP_VERSIONS = 2;   // dwie wersje pliku: otwarta karta sprzed wdrożenia może jeszcze potrzebować starej
const CACHE_WAIT_MS = 2000, FILE_WAIT_MS = 5000;   // FILE_WAIT_MS: sprawdzenie treści i ponowne pobranie, razem z treścią; potem plik idzie prosto z sieci

const verOf = url => {
  try {
    const u = new URL(url), home = new URL(self.registration.scope);
    if (u.origin !== home.origin || !u.pathname.startsWith(home.pathname) || !/^(js|css)\/[\w./-]+\.(js|css)$/.test(u.pathname.slice(home.pathname.length))) return '';
    const m = /^\?v=(h[0-9a-f]{12})$/.exec(u.search);
    return m ? m[1] : '';
  } catch (e) { return ''; }
};
const inTime = (job, ms) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('za długo')), ms); job.then(ok, no).finally(() => clearTimeout(t)); });

/** Czy odpowiedź to cały plik dokładnie w wersji z adresu. */
async function matches(url, res) {
  if (!res || !res.ok || res.type !== 'basic' || res.redirected) return false;
  return (await res.clone().text()).slice(-40).includes('osa:' + verOf(url));
}

async function remember(cache, url, res) {
  await cache.put(url, res);
  const same = await cache.keys(url, { ignoreSearch: true });
  for (const r of same.slice(0, Math.max(0, same.length - KEEP_VERSIONS))) await cache.delete(r);
}

async function answer(event) {
  const url = event.request.url;
  let cache = null;
  try {
    const hit = await inTime((async () => { cache = await caches.open(CACHE); return cache.match(url); })(), CACHE_WAIT_MS);
    if (hit) return hit;
  } catch (e) { cache = null; }
  let res = await fetch(event.request), good = false;
  try {
    good = await inTime(matches(url, res), FILE_WAIT_MS);
    if (!good && res.ok) {
      const again = await inTime((async () => { const r = await fetch(url, { cache: 'reload' }); return (await matches(url, r)) && r; })(), FILE_WAIT_MS);
      if (again) { res = again; good = true; }
    }
  } catch (e) { /* zostaje pierwsza odpowiedź */ }
  if (cache && good) event.waitUntil(remember(cache, url, res.clone()).catch(() => {}));
  return res;
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('osa-files-') && (OFF || k !== CACHE)) await caches.delete(k);
  if (OFF) await self.registration.unregister(); else await self.clients.claim();
})()));
self.addEventListener('fetch', event => { if (!OFF && event.request.method === 'GET' && verOf(event.request.url)) event.respondWith(answer(event)); });

// Pierwsza wizyta: pliki wczytane, zanim ten skrypt zaczął działać (panel podaje ich adresy; core/preload.js keepFiles) — zwykle z pamięci przeglądarki
self.addEventListener('message', event => {
  const list = event.data && Array.isArray(event.data.keep) ? event.data.keep.filter(u => typeof u === 'string' && verOf(u)).slice(0, 400) : [];
  if (OFF || !list.length) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const u of list) {
      try {
        if (await cache.match(u)) continue;
        const res = await inTime((async () => { const r = await fetch(u, { cache: 'force-cache' }); return (await matches(u, r)) && r; })(), FILE_WAIT_MS);
        if (res) await remember(cache, u, res);
      } catch (e) { /* następnym razem */ }
    }
  })());
});
