// Powłoka aplikacji: górny pasek (wyszukiwarki, Selly ↗, konto i motyw), boczne menu: Pulpit, krótka lista codzienna,
// zwijane grupy z resztą ekranów (pełne menu panelu Selly — core/nav.js), „Ostatnie”, szybkie wyszukiwanie (Ctrl+K lub „/”),
// okruszki i tytuł strony, logowanie/start, stopka.
import { $, el, store, pageError, refreshWriteGates, loadingBox, flash } from './ui.js?v=56c844f7';
import { askConfirm } from './confirm.js?v=56c844f7';
import { api, ctx, ENV, apiInfo, onApiInfo, onApiDown, canWriteSection, READONLY_TIP } from './client.js?v=56c844f7';
import { isOffline, servedText, dbDownText, backAt } from './api.js?v=56c844f7';
import { signOut, freshToken, hasToken, sessionLogin, sessionEmergency, sessionOffline, adoptBoot, completePerms } from './auth.js?v=56c844f7';
import { canSee } from '../lib/panelAuth.js?v=56c844f7';
import { register, getModule, go, startRouter, parseHash, leaveMessage, prefetch } from './router.js?v=56c844f7';
import { initErrorReporting } from './errors.js?v=56c844f7';
import { initSellyExits, perf, perfRoute, hideTextId } from './sellyExits.js?v=56c844f7';
import { setReporter } from './errorHook.js?v=56c844f7';
import { initFeedback } from './feedback.js?v=56c844f7';
import { watchVersion, showNewVersion } from './update.js?v=56c844f7';
import { createPlaceholder, SELLY_ADMIN } from '../modules/_placeholder.js?v=56c844f7';
import { ITEMS, itemById, icon, menuModel, groupOf, groupById } from './nav.js?v=56c844f7';
import { initPalette, openPalette, openHelp } from './palette.js?v=56c844f7';
import { installShortcuts, shortcuts, scanIcon, wedge } from './shortcuts.js?v=56c844f7';
import { loadRecents, noteVisit, hashOf, TYPES, RECENT_MAX, RECENT_DAYS, bindRecents, recordTitle, tabTitle } from './recents.js?v=56c844f7';
import { listHashOf, pendingTitle } from './recents.js?v=56c844f7';
import { warmModule, moduleUrlOf, prefetchOnIntent, importRetry } from './preload.js?v=56c844f7';

const ROUTE_KEY = 'osa-route';
const RECORD_MODS = new Set(['zamowienia', 'klienci', 'produkty']);   // karta rekordu zapisuje się sama (z nazwą)
const BOOT_KEY = 'osa-boot';   // ostatni start: login Selly, rola, sekcje, adres Selly i rok — do natychmiastowego otwarcia panelu
const COLLAPSE_KEY = 'osa-sb-collapsed';
const MODPATH_KEY = 'osa-modpath';   // { trasa: 'js/modules/x.js' } — pliki modułów tras do wstępnego pobrania (js/preboot.js); bez danych osobowych

const adminUrl = () => (ctx.boot && ctx.boot.adminUrl) || SELLY_ADMIN;
export const sellyHref = a => adminUrl() + (a ? '?a=' + a : '');

/**
 * Moduły ładowane przy pierwszym wejściu na trasę (brak pozycji → strona „w planie”): () => import('…') albo [() => import('…'), m => moduł trasy]
 * (gdy plik ma kilka ekranów). Każda funkcja to dosłownie import('…') —
 * scripts/bust-cache.js dopisuje do literału ?v=<wersja>, a core/preload.js odczytuje z niego adres pliku (wstępne pobranie zależności).
 */
const LAZY = {
  pulpit: () => import('../modules/pulpit.js?v=56c844f7'),
  zamowienia: () => import('../modules/zamowienia.js?v=56c844f7'), produkty: () => import('../modules/produkty.js?v=56c844f7'), klienci: () => import('../modules/klienci.js?v=56c844f7'),
  magazyny: () => import('../modules/magazyny.js?v=56c844f7'), licencje: () => import('../modules/licencje.js?v=56c844f7'), uzytkownicy: () => import('../modules/uzytkownicy.js?v=56c844f7'),
  speedmail: () => import('../modules/speedmail.js?v=56c844f7'),
  przesylki: () => import('../modules/przesylki.js?v=56c844f7'),
  'statusy-przesylek': () => import('../modules/statusyPrzesylek.js?v=56c844f7'),   // statusy FedEx krajowy przez rozszerzenie OSA (shipTrack:*)
  dropshipping: () => import('../modules/dropshipping.js?v=56c844f7'),
  wplaty: () => import('../modules/wplaty.js?v=56c844f7'),
  'zamkniecie-dnia': () => import('../modules/zamkniecieDnia.js?v=56c844f7'),   // Zamknięcie dnia: liczniki z kopii D1 i numeracja faktur (dayclose:*)
  'zgloszenia-osa': () => import('../modules/zgloszeniaOsa.js?v=56c844f7'),
  sezon: () => import('../modules/sezon.js?v=56c844f7'),   // Sezon: lista przed sezonem i zamknięcie sezonu (season:*, tylko administrator)
  dziennik: () => import('../modules/dziennik.js?v=56c844f7'),   // Dziennik zmian (tylko administrator; audit:list)
  // edytor uprawnień grup Selly (tylko administrator; dawny podgląd „uprawnienia” z modułu adminNative zastąpiony)
  'uprawnienia': () => import('../modules/uprawnienia.js?v=56c844f7'),
  // konta administratorów i grupy Selly (tylko administrator): jeden widok z zakładkami Konta / Grupy (modules/konta.js)
  'admini': [() => import('../modules/konta.js?v=56c844f7'), m => m.views.admini], 'grupy': [() => import('../modules/konta.js?v=56c844f7'), m => m.views.grupy],
  'selly-zmiany': () => import('../modules/sellyZmiany.js?v=56c844f7'),
  'straznik-selly': () => import('../modules/straznikSelly.js?v=56c844f7'),
  weryfikacja: () => import('../modules/weryfikacja.js?v=56c844f7'),
  pomoc: () => import('../modules/pomoc.js?v=56c844f7'),
  sesje: () => import('../modules/sesje.js?v=56c844f7'),
  raporty: () => import('../modules/raporty.js?v=56c844f7'),
  // konfiguracja sklepu — natywne ekrany „strona ustawień” (modules/konfSklepu.js)
  konf: [() => import('../modules/konfSklepu.js?v=56c844f7'), m => m.konf], 'panel-konf': [() => import('../modules/konfSklepu.js?v=56c844f7'), m => m.panelKonf],
  'wyglad-konf': [() => import('../modules/konfSklepu.js?v=56c844f7'), m => m.wygladKonf], znaki: [() => import('../modules/konfSklepu.js?v=56c844f7'), m => m.znaki],
  jezyki: [() => import('../modules/konfSklepu.js?v=56c844f7'), m => m.jezyki], dostepnosc: [() => import('../modules/konfSklepu.js?v=56c844f7'), m => m.dostepnosc],
  dostawa: [() => import('../modules/konfSklepu.js?v=56c844f7'), m => m.dostawa],   // P10: koszty i warunki formy dostawy (#/dostawa/<id>)
  // marketplace, integracje, treści, konfiguracja zamówień — natywne ekrany „strona ustawień” (modules/konfSklepu.js)
  ...Object.fromEntries(['allegro', 'allegro-aukcje', 'empik', 'allegro-wysylka', 'allegro-operatorzy', 'allegro-statusy', 'allegro-dostawy', 'allegro-szablony', 'ceneo-opinie', 'ceneo-konto', 'ceneo-mapa', 'int-porownywarki', 'int-przesylki', 'int-fk', 'int-dodatkowe', 'ai', 'slajdy', 'ksztalty', 'dostawy-konf', 'statusy-konf', 'vat', 'kraje', 'int-opcje-eksportow', 'atrybuty-nazwy', 'producenci-prowizje']
    .map(id => [id, [() => import('../modules/konfSklepu.js?v=56c844f7'), m => m.extra[id]]])),
  'integracje-przeglad': () => import('../modules/integracje.js?v=56c844f7'), hurt: [() => import('../modules/integracje.js?v=56c844f7'), m => m.hurt], tlumaczenia: [() => import('../modules/integracje.js?v=56c844f7'), m => m.tlumaczenia],
  ...Object.fromEntries(['apaczka', 'furgonetka', 'inpost', 'orlen', 'dpd', 'ups', 'dhl', 'schenker', 'suus', 'gls', 'wfirma', 'ifirma', 'fakturownia', 'pcmarket', 'subiekt', 'wfmag', 'apilo', 'baselinker', 'head', 'google', 'facebook', 'edrone', 'salesmanago', 'webepartners', 'pragmago', 'subskrypcje', 'raty', 'opineo', 'okazjeinfo', 'trustisto', 'trustmate', 'eopisy', 'easyprotect']
    .map(s => ['int-' + s, [() => import('../modules/integracje.js?v=56c844f7'), m => m.previews['int-' + s]]])),
  ceneo: () => import('../modules/ceneo.js?v=56c844f7'), reklamacje: () => import('../modules/reklamacje.js?v=56c844f7'), oferty: () => import('../modules/oferty.js?v=56c844f7'), 'subskrypcje-pozycje': () => import('../modules/subskrypcje.js?v=56c844f7'),
  'reklamacje-zdarzenia': [() => import('../modules/reklamacje.js?v=56c844f7'), m => m.zdarzenia], 'reklamacje-statusy': [() => import('../modules/reklamacje.js?v=56c844f7'), m => m.statusy],
  'zwroty-obsluga': () => import('../modules/zwroty.js?v=56c844f7'), 'zwroty-zdarzenia': [() => import('../modules/zwroty.js?v=56c844f7'), m => m.zdarzenia],
  'zwroty-statusy': [() => import('../modules/zwroty.js?v=56c844f7'), m => m.statusy],
  // === administracja i system (podgląd): ekrany tylko do odczytu, jeden moduł (modules/adminNative.js) ===
  ...Object.fromEntries(['allegro-aukcje-lista', 'allegro-zdarzenia', 'odo', 'zgloszenia', 'platnosci', 'zlecenia', 'uslugi', 'uslugi-partnerow', 'rozszerzenia', 'wizyty', 'transfer', 'pliki', 'automatyzacje', 'ceny-auto', 'integrator', 'int-eksporty', 'api', 'frontapi'].map(id => [id, [() => import('../modules/adminNative.js?v=56c844f7'), m => m.views[id]]])),
  // treści (CMS): natywne ekrany z jednego pliku
  gpsr: [() => import('../modules/gpsr.js?v=56c844f7'), m => m.screens.gpsr],
  ...Object.fromEntries(['grupy-cech', 'slowniki', 'atrybuty-grupy', 'kategorie-ust', 'tagi-ed', 'producenci-ed', 'statusy-dostepnosci', 'kategorie-tagi'].map(id => [id, [() => import('../modules/asortymentRozsz.js?v=56c844f7'), m => m.screens[id]]])),
  ...Object.fromEntries(['cms', 'aktualnosci', 'menu-ed', 'bloki', 'formularze', 'przekierowania', 'gwarancje', 'opisy', 'rejestracja', 'rejestracja-odpowiedzi', 'blog-kategorie', 'blog-tagi', 'blog-komentarze', 'przekierowania-grupy'].map(id => [id, [() => import('../modules/tresci.js?v=56c844f7'), m => m.screens[id]]])),
  // === sprzedaż (kupony, koszyki) ===
  kupony: () => import('../modules/kupony.js?v=56c844f7'), koszyki: () => import('../modules/koszyki.js?v=56c844f7'),
  // marketing: newsletter, powiadomienia, partnerzy, ankieta, wyszukiwarka, powiadomienia o koszykach, automatyczna wysyłka kuponów (modules/marketing.js)
  ...Object.fromEntries(['newsletter', 'powiadomienia', 'partnerzy', 'partnerzy-prowizje', 'partnerzy-konf', 'ankieta', 'ankieta-edycja', 'wyszukiwarka', 'koszyki-powiadomienia', 'kupony-auto', 'newsletter-klienci', 'powiadomienia-zdarzenia', 'ai-zdarzenia', 'ai-tlumaczenia'].map(id => [id, [() => import('../modules/marketing.js?v=56c844f7'), m => m.screens[id]]])),
  'grupy-rabatowe': () => import('../modules/grupyRabatowe.js?v=56c844f7'),   // grupy rabatowe: lista, karta (progi, produkty), porządki (modules/priceGroupsAdmin.js)
  'ustalanie-cen': () => import('../modules/ustalanieCen.js?v=56c844f7'),   // kalkulator cen (lista + widok „Ceny” produktu)
  'zmiana-cen': () => import('../modules/masowe.js?v=56c844f7'), 'zmiana-danych': [() => import('../modules/masowe.js?v=56c844f7'), m => m.modes.dane], 'oznaczenia': [() => import('../modules/masowe.js?v=56c844f7'), m => m.modes.ozn], 'zmiana-kategorii': [() => import('../modules/masowe.js?v=56c844f7'), m => m.modes.kat],
};

/**
 * Moduł wczytywany przy pierwszym wejściu: przed import() dodaje <link rel="modulepreload"> dla całego drzewa zależności pliku
 * (mapa z wdrożenia — core/preload.js), więc zależności pobierają się równolegle, a nie kaskadą. Ten sam Promise dla trasy i dla
 * wstępnego pobrania po najechaniu na pozycję menu (prefetch); po błędzie można spróbować ponownie. Nieudane pobranie pliku jest ponawiane
 * raz pod adresem omijającym pamięć (core/preload.js importRetry); gdy i to zawiedzie — router pokazuje komunikat z „Spróbuj ponownie”.
 * loader = dosłownie () => import('…'), pick = moduł ES → obiekt modułu trasy (domyślnie m.default).
 */
function lazyModule(id, title, loader, pick) {
  let p = null;
  const load = () => {
    if (!p) {
      const url = moduleUrlOf(loader, import.meta.url);
      warmModule(url);
      rememberModPath(id, url);
      p = importRetry(loader, import.meta.url).then(pick);
      p.catch(() => { p = null; });
    }
    return p;
  };
  return { id, title, load, prefetch: () => load().catch(() => {}) };
}

/** Plik modułu trasy (bez ?v=) w „osa-modpath” — js/preboot.js pobiera go zawczasu przy następnym otwarciu panelu na tej trasie. */
function rememberModPath(id, url) {
  try {
    const base = new URL('.', document.baseURI).pathname, p = url ? new URL(url).pathname : '';
    if (!p.startsWith(base)) return;
    const rel = p.slice(base.length), m = store(MODPATH_KEY) || {};
    if (m[id] !== rel) { m[id] = rel; store(MODPATH_KEY, m); }
  } catch (e) { /* tylko przyspieszenie */ }
}

// ─── Błędy strony ───────────────────────────────────────────────────────────

function setupErrors() {
  window.addEventListener('error', ev => pageError(ev.message + (ev.lineno ? ' [linia ' + ev.lineno + ']' : '')));
  window.addEventListener('unhandledrejection', ev => pageError(ev.reason && (ev.reason.message || ev.reason)));
}

// ─── Motyw: system (domyślnie) / jasny / ciemny ─────────────────────────────

function setupTheme() {
  let cur = 'system';
  try { const t = JSON.parse(localStorage.getItem('otk-theme') || 'null'); if (t === 'light' || t === 'dark') cur = t; } catch (e) {}
  const apply = t => {
    if (t === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', t);
    for (const b of $('themeSw').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.themeOpt === t));
  };
  apply(cur);
  for (const b of $('themeSw').querySelectorAll('button')) b.addEventListener('click', () => {
    apply(b.dataset.themeOpt);
    try { localStorage.setItem('otk-theme', JSON.stringify(b.dataset.themeOpt === 'system' ? null : b.dataset.themeOpt)); } catch (e) {}
  });
}

// ─── Rozmiar tekstu: zwykły (domyślnie) / duży — klasa text-lg na <html>, ustawiana wcześniej przez preboot.js ───

function setupTextSize() {
  const sw = $('textSw');
  if (!sw) return;
  const apply = big => {
    document.documentElement.classList.toggle('text-lg', big);
    for (const b of sw.querySelectorAll('button')) b.setAttribute('aria-pressed', String((b.dataset.textOpt === 'large') === big));
  };
  apply(document.documentElement.classList.contains('text-lg'));
  for (const b of sw.querySelectorAll('button')) b.addEventListener('click', () => {
    const big = b.dataset.textOpt === 'large';
    apply(big);
    try { localStorage.setItem('osa-text-size', JSON.stringify(big ? 'large' : null)); } catch (e) {}
  });
}

// ─── Menu użytkownika i wyszukiwarki w górnym pasku ─────────────────────────

function popup(btn, menu) {
  const set = open => { menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)); };
  if (menu.id) btn.setAttribute('aria-controls', menu.id);
  btn.addEventListener('click', e => { e.stopPropagation(); set(menu.hidden); });
  document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target)) set(false); });
  // Esc zamyka menu i oddaje fokus przyciskowi, który je otworzył (gdy fokus był w menu lub na przycisku)
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || menu.hidden) return;
    const inside = menu.contains(document.activeElement) || document.activeElement === btn;
    set(false); if (inside) btn.focus();
  });
}

// Skanuj (core/scan.js): przycisk w górnym pasku (CSS pokazuje go tylko na telefonie / tablecie) i czytnik kodów-klawiatura na każdym ekranie
function setupScan() {
  const btn = el('button', { type: 'button', class: 'tb-btn tb-scanbtn', id: 'tbScan', hidden: true, 'aria-haspopup': 'dialog',
    title: 'Skanuj kod: EAN produktu, numer zamówienia albo list przewozowy — aparatem, czytnikiem albo wpisując' }, scanIcon(), el('span', { class: 'sr-only' }, 'Skanuj'));
  // Arkusz i aparat (core/scan.js) wczytywane dopiero przy użyciu — otwarcie ekranu nie dokłada pliku
  const scanMod = () => importRetry(() => import('./scan.js?v=56c844f7'), import.meta.url)
    .catch(e => { flash('', 'Nie udało się wczytać skanera — odśwież stronę i spróbuj ponownie.', 'error'); throw e; });
  btn.addEventListener('click', () => { scanMod().then(m => m.openScan(), () => {}); });
  $('tbSearch').after(btn);
  wedge(document, code => { if (!$('tbSearch').hidden) scanMod().then(m => m.handleWedgeCode(code), () => {}); });
}

// Stan sieci i kolejki zapisu (core/saveQueue.js → zdarzenie „osa-net”): pigułka „Brak zasięgu · N czeka”, widoczna tylko bez sieci
// albo gdy coś czeka w kolejce; klik = lista z „Ponów teraz” / „Odrzuć”. Bez importu kolejki przy starcie (plik ładują ekrany, które jej używają).
const czeka = n => (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'czekają' : 'czeka');
const NET_STATE = { pending: 'czeka', sending: 'wysyłam…', retry: 'czeka', rejected: 'nie zapisano' };
function setupNet() {
  const btn = $('tbNet'), menu = $('tbNetMenu'), text = $('tbNetText');
  if (!btn || !menu) return;
  let ns = globalThis.__osaNet || null;
  const offline = () => (ns ? ns.offline : navigator.onLine === false);
  function renderMenu() {
    const lists = ns ? ns.list() : [];
    const off = offline();
    const head = off
      ? el('p', { class: 'small' }, 'Brak połączenia z internetem. Zapisy z Trybu magazynowego i „Zmień stan” (Magazyny) czekają w kolejce i wyślą się same po powrocie zasięgu. Inne zmiany — spróbuj ponownie, gdy wróci sieć.')
      : el('p', { class: 'small' }, 'Zapisy czekające na wysłanie. Wysyłają się same; „Ponów teraz” próbuje od razu.');
    const body = lists.map(L => el('div', { class: 'tb-net-q' },
      L.href ? el('a', { href: L.href, class: 'small', title: 'Przejdź do ekranu, z którego pochodzą te zapisy' }, L.label || 'Zapisy') : el('div', { class: 'small' }, L.label || 'Zapisy'),
      el('ul', { class: 'tb-net-list' }, L.items.map(it => el('li', { class: it.state === 'rejected' ? 'is-bad' : null },
        el('span', { class: 'tb-net-name' }, it.label || it.id || 'zapis'),
        el('span', { class: 'muted small', title: it.error || '' }, NET_STATE[it.state] || it.state, it.error && it.state === 'rejected' ? ': ' + it.error : ''),
        el('span', { class: 'tb-net-acts' },
          it.state === 'sending' ? null : el('button', { type: 'button', class: 'ghost small', title: 'Wyślij ten zapis jeszcze raz teraz (ten sam identyfikator operacji — serwer nie wykona go dwa razy)', onclick: e => { e.stopPropagation(); L.q.retry(it.qid); } }, 'Ponów teraz'),
          el('button', { type: 'button', class: 'ghost small', title: 'Usuwa zapis z kolejki — ta zmiana NIE trafi do Selly', onclick: async e => {
            e.stopPropagation();
            if (await askConfirm('Odrzucić zapis „' + (it.label || it.id) + '”? Ta zmiana nie trafi do Selly.', { title: 'Odrzucić zapis?', confirmLabel: 'Odrzuć', danger: true })) L.q.drop(it.qid);
          } }, 'Odrzuć')))))));
    const all = lists.length ? el('button', { type: 'button', class: 'secondary small', id: 'tbNetRetry', title: 'Próbuje wysłać od razu wszystkie czekające zapisy', onclick: e => { e.stopPropagation(); if (ns) ns.retryAll(); } }, 'Ponów teraz') : null;
    menu.replaceChildren(head, ...body, all);
  }
  function paint() {
    const off = offline(), n = ns ? ns.waiting() : 0, bad = ns ? ns.rejected() : 0;
    btn.hidden = !off && !n && !bad;
    if (btn.hidden) { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); return; }
    text.textContent = [off ? 'Brak zasięgu' : '', n ? n + ' ' + czeka(n) : '', bad ? bad + ' nie zapisano' : ''].filter(Boolean).join(' · ');
    btn.classList.toggle('is-off', off); btn.classList.toggle('is-bad', !!bad);
    btn.title = (off ? 'Brak połączenia z internetem. ' : '') + (n ? 'Zapisy czekające na wysłanie: ' + n + ' (wyślą się same). ' : '') + (bad ? 'Odrzucone przez Selly: ' + bad + '. ' : '') + 'Kliknij, żeby zobaczyć listę.';
    if (!menu.hidden) renderMenu();
  }
  btn.addEventListener('click', () => renderMenu());   // przed przełączeniem przez popup() — lista zawsze aktualna
  popup(btn, menu);
  window.addEventListener('osa-net', e => { ns = e.detail || ns; paint(); });
  window.addEventListener('online', paint);
  window.addEventListener('offline', paint);
  paint();
}

function setupTopbar(data) {
  $('tbUser').hidden = false;
  $('tbFeedback').hidden = false;
  $('tbHelp').hidden = false;
  const login = data.login || data.email || '';
  $('who').textContent = login ? 'Zalogowano do Selly jako: ' + login : '';
  $('who').title = 'Panel pokazuje sekcje, do których to konto ma dostęp w Selly (' + (data.perms || []).length + '). Uprawnienia zmienia administrator sklepu w Selly; po zmianie wyloguj się i zaloguj ponownie.';
  $('avatar').textContent = (login || '?').slice(0, 1).toUpperCase();
  popup($('userBtn'), $('userMenu'));
  $('tbSearch').hidden = false;
  if ($('tbScan')) $('tbScan').hidden = false;
}

// ─── Boczne menu: Szukaj (Ctrl+K), Pulpit, „Ostatnie”, krótka lista codzienna, zwijane grupy ───
// Układ (główne / grupy / synonimy) — core/nav.js (PRIMARY, GROUPS, GROUP_OF, SYNONYMS, menuModel).

const isAdminNow = () => !!(ctx.boot && ctx.boot.isAdmin);
/** Pozycja widoczna: sekcje OSA wg uprawnień z Selly (shared/panelAuth.js), administracyjne tylko dla administratora; linki do Selly zawsze. */
const visible = i => i !== '-' && (!i.admin || isAdminNow()) && canSee({ perms: (ctx.boot && ctx.boot.perms) || [], admin: isAdminNow() }, i.perm || i.parent || i.id);   // perm: sekcja uprawnień inna niż id pozycji (np. „Ustalanie cen” → produkty)

const KIND_TIP = {
  soon: 'W planie w panelu OSA — na razie strona z linkiem do panelu Selly',
  selly: 'Tylko w panelu Selly (brak API) — otwiera Selly w nowej karcie',
};
const PULPIT_TIP = 'Pulpit — sprzedaż, zamówienia do zrobienia i najnowsze zmiany';

/** Link pozycji menu: ekran OSA → #/id; tylko Selly → Selly w nowej karcie; w planie → #/id (strona z linkiem do Selly). */
function itemLink(i, cls, ico) {
  const text = el('span', { class: cls === 'fly-item' ? 'fly-text' : 'sb-text' }, i.label || i.title);
  const tip = (i.label && i.label !== i.title ? i.title + ' — ' : '') + (i.tip || KIND_TIP[i.kind] || (i.label ? '' : i.title));
  if (i.kind === 'selly') {
    return el('a', { href: sellyHref(i.a), target: '_blank', rel: 'noopener', class: cls + ' ext', 'data-nav': i.id, title: tip },
      ico ? icon(ico) : null, text, el('span', { class: 'fly-badge sb-text', 'aria-hidden': 'true' }, '↗'));
  }
  return el('a', { href: i.to ? '#' + i.to : '#/' + i.id, class: cls + (i.kind === 'soon' ? ' soon' : ''), 'data-nav': i.id, title: tip, 'aria-current': 'false' },
    ico ? icon(ico) : null, text, i.kind === 'soon' ? el('span', { class: 'fly-badge soon', 'aria-hidden': 'true' }, 'wkrótce') : null);
}

let isAdminNav = false;

const RC_OPEN_KEY = 'osa-rc-open';
const OPEN_KEY = 'osa-nav-open';   // rozwinięte grupy (id)
const loadOpen = () => { const v = store(OPEN_KEY); return new Set(Array.isArray(v) ? v.filter(x => typeof x === 'string') : []); };

let autoGrp = null;   // grupa rozwinięta sama, bo zawiera bieżący ekran (niezapamiętywana)
let lastGrp;          // grupa bieżącego ekranu przy ostatnim markNav
let flyGrp = null;    // zwinięte menu (same ikony): grupa wysunięta obok paska
const drawerMode = () => typeof matchMedia === 'function' && matchMedia('(max-width: 900px)').matches;
const iconMode = () => document.documentElement.classList.contains('sb-collapsed') && !drawerMode();

/** Rozwinięcie grup: zapamiętane + grupa bieżącego ekranu; w zwiniętym menu — jedna wysunięta grupa. */
function applyGroups() {
  const open = loadOpen(), icons = iconMode();
  for (const b of $('modNav').querySelectorAll('[data-sec]')) {
    const g = b.dataset.sec, on = icons ? flyGrp === g : open.has(g) || autoGrp === g;
    b.setAttribute('aria-expanded', String(on));
    const list = $('grp-' + g);
    if (list) list.hidden = !on;
  }
}

function toggleGroup(g) {
  if (iconMode()) { flyGrp = flyGrp === g ? null : g; applyGroups(); return; }
  const open = loadOpen(), was = open.has(g) || autoGrp === g;
  if (was) { open.delete(g); if (autoGrp === g) autoGrp = null; } else open.add(g);
  store(OPEN_KEY, [...open]);
  applyGroups();
}

/** Wiersze grupy; kolejne pozycje z `parent` (przewoźnicy Przesyłek) trafiają do zwijanego bloku <details> (otwiera się sam na ich trasie). */
function flyRows(items) {
  const rows = [];
  for (let k = 0; k < items.length; k++) {
    const i = items[k];
    if (i === '-') { rows.push(el('hr', { class: 'fly-sep' })); continue; }
    if (!i.parent) { rows.push(el('div', { class: 'fly-row' }, itemLink(i, 'fly-item'))); continue; }
    const kids = [];
    while (k < items.length && items[k] !== '-' && items[k].parent === i.parent) kids.push(items[k++]);
    k--;
    rows.push(el('details', { class: 'fly-sub', 'data-sub': i.parent },
      el('summary', { class: 'fly-sub-sum', title: 'Przesyłki osobno dla każdego przewoźnika — każdy link otwiera jego zakładkę' }, 'Przesyłki wg przewoźnika'),
      ...kids.map(c => el('div', { class: 'fly-row fly-sub-row' }, itemLink(c, 'fly-item')))));
  }
  return rows;
}

function renderNav(isAdmin) {
  isAdminNav = isAdmin;
  const nav = $('modNav');
  const model = menuModel(visible);

  const search = el('button', { type: 'button', class: 'sb-search', id: 'sbSearch', 'aria-haspopup': 'dialog', title: 'Szukaj ekranów (także po słowach, np. „rabaty”, „InPost”), zamówień, klientów i produktów; poza listami także klawisz /', onclick: () => openPalette() },
    icon('search'), el('span', { class: 'sb-text sb-search-text' }, 'Szukaj…'), el('kbd', { class: 'sb-text sb-kbd' }, 'Ctrl K'));

  const home = el('div', { class: 'sb-group sb-home' }, el('a', { href: '#/pulpit', class: 'sb-label sb-home-link', 'data-nav': 'pulpit', title: PULPIT_TIP, 'aria-current': 'false' }, icon('home'), el('span', { class: 'sb-text' }, 'Pulpit')));

  const primary = el('div', { class: 'sb-primary', id: 'sbPrimary', role: 'group', 'aria-label': 'Menu główne' },
    ...model.primary.map(i => el('div', { class: 'sb-row' }, itemLink(i, 'sb-item', i.icon))));

  const groups = model.groups.map(g => {
    const n = g.items.filter(i => i !== '-').length;
    const btn = el('button', { type: 'button', class: 'sb-sec', 'data-sec': g.id, id: 'grpBtn-' + g.id, 'aria-expanded': 'false', 'aria-controls': 'grp-' + g.id,
      title: g.title + ': ' + g.tip + ' (' + n + ' ' + (n === 1 ? 'pozycja' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'pozycje' : 'pozycji') + '). Kliknij, aby rozwinąć lub zwinąć.' },
      icon(g.icon), el('span', { class: 'sb-text' }, g.title), el('span', { class: 'sb-text grp-chev', 'aria-hidden': 'true' }, '›'));
    btn.addEventListener('click', e => { e.stopPropagation(); toggleGroup(g.id); });
    const list = el('div', { class: 'grp-list flyout', id: 'grp-' + g.id, 'data-fly': g.id, role: 'group', 'aria-label': g.title, hidden: true },
      el('div', { class: 'fly-head' }, g.title),
      ...flyRows(g.items));
    return el('div', { class: 'sb-group', 'data-group': g.id }, btn, list);
  });
  const moreTip = 'Pozostałe ekrany panelu OSA i panelu Selly, w grupach. Kliknij grupę, aby ją rozwinąć (zapamiętamy to). Każdy ekran znajdziesz też przez „Szukaj…” (Ctrl+K).';
  const more = el('div', { class: 'sb-more sb-text tip', title: moreTip }, 'Więcej');

  // „Ostatnie” — zwijane/rozwijane W MIEJSCU: nagłówek ze strzałką, lista pod nim; stan pamiętany.
  // Bez ręcznego czyszczenia: max RECENT_MAX pozycji z ostatnich RECENT_DAYS dni.
  const rcOpen = store(RC_OPEN_KEY) !== 0;
  const rcList = el('div', { class: 'rc-list', id: 'rcList', hidden: !rcOpen });
  const rcBtn = el('button', { type: 'button', class: 'sb-sec rc-toggle', id: 'sbRecentBtn', 'aria-expanded': String(rcOpen), 'aria-controls': 'rcList',
    title: 'Ostatnio otwarte ekrany i rekordy (zamówienia, klienci, produkty): do ' + RECENT_MAX + ' pozycji z ostatnich ' + RECENT_DAYS + ' dni, tylko w tej przeglądarce. Kliknij, aby zwinąć lub rozwinąć.',
    onclick: e => { e.stopPropagation(); const open = rcList.hidden; rcList.hidden = !open; rcBtn.setAttribute('aria-expanded', String(open)); store(RC_OPEN_KEY, open ? 1 : 0); } },
    icon('clock'), el('span', { class: 'sb-text' }, 'Ostatnie'), el('span', { class: 'sb-text rc-chev', 'aria-hidden': 'true' }, '›'));
  const recent = el('div', { class: 'sb-group sb-recent', id: 'sbRecent' }, rcBtn, rcList);

  const main = el('div', { class: 'sb-main', id: 'sbMain' }, home, recent, primary, more, ...groups);   // „Ostatnie” zaraz pod Pulpitem (prośba właściciela)
  // Wyszukiwarka przyklejona u góry menu (zostaje widoczna po przewinięciu); cień pojawia się dopiero, gdy pod nią przewija się treść
  const searchWrap = el('div', { class: 'sb-search-wrap' }, search);
  nav.replaceChildren(searchWrap, main);
  if (!nav.dataset.stickyHook) { nav.dataset.stickyHook = '1'; nav.addEventListener('scroll', () => nav.classList.toggle('sb-scrolled', nav.scrollTop > 4), { passive: true }); }
  renderRecents();
  applyGroups();
  if (navId) markNav(navId);
  outage.paintNav();
}

/** „Ostatnie”: ostatnio otwarte miejsca (ekrany i rekordy), najnowsze pierwsze. */
// Lista „Ostatnie” nie przestawia się pod kursorem: kliknięty wpis zostaje na miejscu (podświetlony jako bieżący),
// nowa kolejność pojawia się dopiero, gdy kursor opuści listę (albo przy następnym otwarciu menu na telefonie).
let rcPending = false;
function renderRecents() {
  const host = $('rcList');
  if (!host) return;
  if (!host.dataset.rcBound) {
    host.dataset.rcBound = '1';
    host.addEventListener('mouseleave', () => { if (rcPending) { rcPending = false; renderRecents(); } });
    window.addEventListener('hashchange', markRecent);
  }
  if (host.matches(':hover') && host.children.length && host.querySelector('.rc-item')) { rcPending = true; markRecent(); return; }
  const list = loadRecents().filter(e => e.t !== 'screen' || itemById(e.id));
  // pusta lista (nowa przeglądarka, inny login): cały blok znika z menu — nagłówek bez pozycji tylko zajmował miejsce
  const box = $('sbRecent');
  if (box) box.hidden = !list.length;
  host.replaceChildren(...list.map(e => el('a', { href: hashOf(e), class: 'rc-item', 'data-rc': e.t + ':' + e.id, title: TYPES[e.t].name + ': ' + e.label },
    icon(TYPES[e.t].icon, 'rc-ico'), el('span', { class: 'rc-text' }, e.label))));
  markRecent();
}
function markRecent() {
  const host = $('rcList'); if (!host) return;
  for (const a of host.querySelectorAll('.rc-item')) { const on = a.getAttribute('href') === location.hash; a.classList.toggle('on', on); }   // bez aria-current — to ma pozycja menu, nie skrót w „Ostatnie”
}

// ─── Szuflada (telefon), zwijanie paska ─────────────────────────────────────

function setupSidebar() {
  const sb = $('sidebar'), toggle = $('navToggle');
  const setDrawer = open => { sb.classList.toggle('open', open); toggle.setAttribute('aria-expanded', String(open)); };
  toggle.addEventListener('click', e => { e.stopPropagation(); setDrawer(!sb.classList.contains('open')); });
  const closeFly = () => { if (flyGrp) { flyGrp = null; applyGroups(); } };
  // Klik w pozycję zamyka wysuniętą grupę (zwinięte menu) i szufladę na telefonie; klik poza menu — też
  sb.addEventListener('click', e => { if (e.target.closest('a')) { closeFly(); setDrawer(false); } });
  document.addEventListener('click', e => { if (!sb.contains(e.target)) { closeFly(); if (!toggle.contains(e.target)) setDrawer(false); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeFly(); setDrawer(false); } });
  const col = $('sbCollapse');
  const applyCol = c => { document.documentElement.classList.toggle('sb-collapsed', c); col.setAttribute('aria-pressed', String(c)); flyGrp = null; if ($('modNav').firstChild) applyGroups(); };
  applyCol(!!store(COLLAPSE_KEY));
  col.addEventListener('click', () => { const c = !document.documentElement.classList.contains('sb-collapsed'); store(COLLAPSE_KEY, c); applyCol(c); });
  if (typeof matchMedia === 'function') { const mq = matchMedia('(max-width: 900px)'); const re = () => { flyGrp = null; if ($('modNav').firstChild) applyGroups(); }; if (mq.addEventListener) mq.addEventListener('change', re); }
}

let navId = null;  // pozycja menu bieżącej trasy
addEventListener('hashchange', () => { if (navId === 'przesylki') markNav(navId); });   // zmiana zakładki przewoźnika w tym samym ekranie

// ─── Jeden tytuł na ekran ───────────────────────────────────────────────────
// Nagłówek strony (h1) pokazuje tytuł bieżącego widoku: gdy ekran ma własny pasek (`pageToolbar`) z innym tytułem niż pozycja menu
// (np. „Faktury” w Zamówieniach), h1 = ten tytuł, a pozycja menu przechodzi do okruszka. Tytuł karty równy h1 jest chowany
// (zostaje dla czytników ekranu) — bez „Zamówienia” dwa razy pod rząd.
let headBase = { sub: '', title: '' }, titleObs = null, titleRaf = 0, routeParts = [];
function syncTitle() {
  titleRaf = 0;
  const main = document.querySelector('main.content'); if (!main) return;
  const pt = [...main.querySelectorAll('.page-toolbar .pt-title h2')].find(h => h.offsetParent !== null || h.closest('.page-toolbar').offsetParent !== null);
  const own = recordTitle(navId, routeParts, loadRecents()) || (pt ? [...pt.childNodes].map(n => (n.nodeType === 1 && n.matches('.ord-st, .tag, .badge') ? ' · ' : '') + n.textContent).join('').replace(/\s+/g, ' ').trim() : '') || pendingTitle(navId, routeParts);   // karta rekordu: h1 = „Zamówienie 101/2026”, lista jako okruszek
  const title = own && own !== headBase.title ? own : headBase.title;
  if (!document.body.classList.contains('inv-printing')) {   // nie w czasie druku faktury — tytuł karty to wtedy numer dokumentu
    const dt = tabTitle(navId, routeParts, loadRecents(), title);
    if (document.title !== dt) document.title = dt;
  }
  if ($('pageTitle').textContent !== title) $('pageTitle').textContent = title;
  const up = title !== headBase.title && headBase.title && navId ? headBase.title : '';   // ekran nadrzędny jako link (nowa karta działa)
  const sub = up ? (headBase.sub ? headBase.sub + ' ' : '') + up + ' ›' : headBase.sub;
  if ($('modSub').textContent !== sub) $('modSub').replaceChildren(...(up ? [headBase.sub ? headBase.sub + ' ' : '', el('a', { href: listHashOf(navId) || '#/' + navId, title: 'Wróć do: ' + up }, up), ' ›'] : [sub]));
  for (const h of main.querySelectorAll('.lv-head > h2, .card > .toolbar.head > h2')) h.classList.toggle('dup-title', !!title && h.textContent.trim() === title);
}
// ─── Pływający pasek (I1): .viewnav / .lv-toolbar / .stick-bar przyklejone pod górnym paskiem (CSS sticky), zwijane; stan w localStorage ───
const STICK_KEY = 'osa-stick-collapsed';
const SEL = '.viewnav, .lv-toolbar, .stick-bar';
const read = () => { try { return localStorage.getItem(STICK_KEY) === '1'; } catch (e) { return false; } };
const write = v => { try { localStorage.setItem(STICK_KEY, v ? '1' : '0'); } catch (e) { /* tryb prywatny: stan tylko w tej karcie */ } };
let collapsed = read();

function topBase() { const t = document.querySelector('.topbar'); return t ? t.offsetHeight : 56; }

/**
 * Układa paski jeden pod drugim (suma wysokości widocznych poprzednich pasków), żeby się nie zasłaniały. Najpierw wszystkie odczyty, potem zapisy
 * i tylko zmienione: każdy zapis stylu w <html> unieważniał układ całej strony (przy długiej liście — druga pełna runda liczenia po każdej zmianie).
 */
function layoutSticky(root) {
  const bars = [...(root || document).querySelectorAll('.stick-bar')].filter(b => b.offsetParent !== null);
  const base = topBase(), hs = bars.map(b => b.offsetHeight), html = document.documentElement.style;
  let top = base;
  bars.forEach((b, i) => { const v = top + 'px'; if (b.style.top !== v) b.style.top = v; top += hs[i]; });
  const h = (top - base) + 'px';
  if (html.getPropertyValue('--stick-h') !== h) html.setProperty('--stick-h', h);
}

function apply(bars) { for (const b of bars) { b.classList.toggle('stick-collapsed', collapsed); const t = b.querySelector(':scope > .stick-toggle'); if (t) paintToggle(t); } }
function paintToggle(t) {
  t.textContent = collapsed ? '▾ Widoki i filtry' : '▴';
  t.title = collapsed ? 'Rozwiń pasek widoków i filtrów' : 'Zwiń pasek do jednej linii (ustawienie zapamiętane w tej przeglądarce)';
  t.setAttribute('aria-expanded', String(!collapsed));
  t.setAttribute('aria-label', 'Pasek widoków i filtrów: ' + (collapsed ? 'rozwiń' : 'zwiń'));
}

function scanSticky(root) {
  const main = root || document;
  let fresh = false;
  for (const b of main.querySelectorAll(SEL)) {
    if (b.classList.contains('no-stick') || (b.dataset.stick && b.querySelector(':scope > .stick-toggle'))) continue;   // moduł mógł przebudować zawartość paska
    b.dataset.stick = '1'; b.classList.add('stick-bar'); fresh = true;
    const t = document.createElement('button');
    t.type = 'button'; t.className = 'stick-toggle ghost';
    if (!b.getAttribute('role')) b.setAttribute('role', 'group');
    if (!b.getAttribute('aria-label') && !b.getAttribute('aria-labelledby')) b.setAttribute('aria-label', 'Widoki i filtry');
    t.addEventListener('click', () => { collapsed = !collapsed; write(collapsed); const all = document.querySelectorAll('.stick-bar'); apply(all); layoutSticky(document); });
    b.appendChild(t);
  }
  if (fresh) apply(main.querySelectorAll('.stick-bar'));
  layoutSticky(document);
}
window.addEventListener('resize', () => layoutSticky(document));

function watchTitle() {
  const main = document.querySelector('main.content'); if (!main) return;
  const kick = () => { if (!titleRaf) titleRaf = requestAnimationFrame(() => { syncTitle(); scanSticky(main); }); };
  if (!titleObs) { titleObs = new MutationObserver(kick); titleObs.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }
  kick();
}

// Przerwa bazy / serwera głównego: znaczniki „przerwa” w menu i karta zamiast ekranu, którego zapas nie ma. Kod (core/outageScreens.js) wczytuje się
// dopiero przy pierwszej odpowiedzi serwera zapasowego — zwykły start panelu nie pobiera dodatkowego pliku.
const outage = {
  ui: null, item: null, queue: null,
  onInfo(info) {
    if (this.ui) { this.ui.onInfo(info); return; }
    if (this.queue) { this.queue.push(info); return; }
    if (!info || !(info.degraded || info.fallback)) return;
    this.queue = [info];
    importRetry(() => import('./outageScreens.js?v=56c844f7'), import.meta.url).then(m => {
      this.ui = m.initOutageScreens({ nav: () => $('modNav'), modules: () => $('modules'), anchor: () => $('modules'), itemById, sellyHref, busy: () => !!leaveMessage(),
        retry: () => window.dispatchEvent(new HashChangeEvent('hashchange')) });
      this.ui.onRoute(this.item);
      this.queue.forEach(x => this.ui.onInfo(x));
    }).catch(() => {}).then(() => { this.queue = null; });   // bez tego pliku ekrany pokazują własny komunikat; następna odpowiedź spróbuje znowu
  },
  onRoute(item) { this.item = item; if (this.ui) this.ui.onRoute(item); },
  paintNav() { if (this.ui) this.ui.paintNav(); },
};

function markNav(modId) {
  const item = itemById(modId);
  const hm = /^#\/przesylki\/([a-z]+)/.exec(location.hash), subId = modId === 'przesylki' && hm ? 'przesylki-' + hm[1] : null;
  for (const a of $('modNav').querySelectorAll('a[data-nav]')) a.setAttribute('aria-current', a.dataset.nav === modId || a.dataset.nav === subId ? 'page' : 'false');
  const subOn = subId && $('modNav').querySelector('a[data-nav="' + subId + '"]');
  if (subOn) { const d = subOn.closest('details'); if (d) d.open = true; }
  // grupa bieżącego ekranu: wyróżniona i rozwinięta sama (pozycja w menu głównym / przypięta — bez grupy)
  const inMain = !!$('modNav').querySelector('#sbPrimary [data-nav="' + modId + '"]');
  const grp = subOn ? groupOf(subId) : item && !inMain ? groupOf(modId) : null;
  if (grp !== lastGrp) { lastGrp = grp; autoGrp = grp; applyGroups(); }
  for (const b of $('modNav').querySelectorAll('[data-sec]')) b.classList.toggle('on', !!grp && b.dataset.sec === grp);
  const g = item && groupById(groupOf(modId));
  const mod = getModule(modId);
  $('pageHead').hidden = !item && !mod;
  headBase = { sub: g ? g.title + ' ›' : '', title: item ? item.title : mod ? mod.title || '' : '' };
  // karta rekordu: okruszek z linkiem do listy zostaje (syncTitle od razu) — bez chwili, w której nagłówek traci „Zamówienia ›”
  if (recordTitle(navId, routeParts, loadRecents()) || pendingTitle(navId, routeParts)) syncTitle();
  else { $('modSub').textContent = headBase.sub; $('pageTitle').textContent = headBase.title; }
  if (!document.body.classList.contains('inv-printing')) document.title = tabTitle(navId, routeParts, loadRecents(), headBase.title);   // od razu, bez czekania na obserwator
  watchTitle();
  // sekcja bez prawa zmian: znacznik „tylko podgląd” w nagłówku strony (zapisy i tak zablokuje serwer; client.api odpowiada od razu)
  let ro = $('roNotice');
  if (!ro) { ro = document.createElement('span'); ro.id = 'roNotice'; ro.className = 'tag tip ro-tag'; ro.textContent = 'tylko podgląd'; ro.title = READONLY_TIP; $('pageTitle').after(ro); }
  const roSec = item && (item.perm || item.id);   // ekran należący do sekcji (np. statusy-przesylek → przesylki) dostaje znacznik wg prawa sekcji
  ro.hidden = !item || canWriteSection(roSec);
  document.documentElement.classList.toggle('osa-readonly', !!item && !canWriteSection(roSec));
  const sl = $('tbSelly');
  sl.hidden = !(item && item.a);
  if (item && item.a) { sl.href = sellyHref(item.a); sl.title = 'Otwiera „' + item.title + '” w panelu Selly (nowa karta)'; }
}

// ─── Trasa domyślna ─────────────────────────────────────────────────────────

/** Ostatnio używana trasa; starsze zapamiętane ustawienia (osa-module, otk-view) przeliczane na trasę. */
export function defaultRoute() {
  const saved = store(ROUTE_KEY);
  if (typeof saved === 'string') { const m = getModule(saved.split('/')[0]); if (m && !m.placeholder) return '/' + saved; }
  if (store('osa-module') === 'magazyny') return '/magazyny';
  return store('otk-view') === 'orszaki' ? '/licencje/orszaki' : '/pulpit';
}

// ─── Stopka: wersja i backend ───────────────────────────────────────────────

function renderFoot() {
  const foot = $('appFoot');
  foot.textContent = ENV.version ? 'Panel OSA · wersja ' + ENV.version : '';
  const info = apiInfo();
  const be = $('beInfo');
  if (!info) { be.hidden = true; $('beSep').hidden = true; return; }
  be.hidden = false; $('beSep').hidden = false;
  be.textContent = info.fallback ? 'serwer zapasowy' : 'serwer główny';
  be.title = info.fallback
    ? 'Dane pochodzą z zapasowego serwera, bo główny chwilowo nie odpowiada. Panel działa normalnie; główny serwer sprawdzimy ponownie za kilka minut.'
    : 'Z którego serwera pochodzą dane panelu (serwer główny).';
  be.classList.toggle('tip', true);
  renderDbNotice(info);
}

/** Pasek nad treścią, gdy baza panelu (D1) ma przerwę, a dane i tak przyszły: z Selly na żywo albo z serwera zapasowego (odmowa: renderDown). */
function renderDbNotice(info) {
  let n = $('dbNotice');
  if (!info || !info.degraded) { if (n) n.hidden = true; return; }
  if (!n) {
    const anchor = $('pageErrors');
    if (!anchor || !anchor.parentNode) return;
    n = document.createElement('div'); n.id = 'dbNotice'; n.className = 'notice warn'; n.setAttribute('role', 'status');
    anchor.parentNode.insertBefore(n, anchor);
  }
  const o = info.outage;
  n.title = 'Panel trzyma kopię danych w bazie Cloudflare D1, która ma dzienny limit.' + (backAt(o) ? ' Limit odnawia się o północy czasu UTC, czyli ' + backAt(o) + ' w Polsce.' : ' Teraz nie odpowiada; zwykle wraca po kilku minutach.');
  const readOnly = sessionOffline() && !(ctx.boot && ctx.boot.isAdmin);
  n.textContent = servedText(o, readOnly);
  n.hidden = false;
}

const DOWN_TEXT = {
  offline: ['Brak internetu.', 'Panel ruszy dalej, gdy wróci połączenie.'],
  server: ['Serwer panelu chwilowo nie odpowiada.', 'Pracuj w Selly — zmiany zrobione w Selly pojawią się w panelu, gdy wróci. Przerwaną etykietę, fakturę lub przesyłkę najpierw sprawdź w Selly.'],
};
const sellyOut = id => el('a', { class: 'btn-secondary', id, href: adminUrl(), target: '_blank', rel: 'noopener', title: 'Otwiera panel administracyjny Selly w nowej karcie — działa niezależnie od panelu OSA' }, 'Otwórz Selly ↗');
/** Pasek „panel nie odpowiada” (żaden serwer nie dał odpowiedzi); znika przy pierwszej odpowiedzi. */
function renderDown(reason, outage) {
  const t = reason === 'db' ? dbDownText(outage) : DOWN_TEXT[reason], old = $('downNotice');
  if (!t) { if (old) old.remove(); return; }
  if (old && old.dataset.reason === reason) return;
  const anchor = $('pageErrors');
  if (!anchor || !anchor.parentNode) return;
  const db = $('dbNotice'); if (db) db.hidden = true;   // „możesz pracować dalej” byłoby teraz nieprawdą
  const n = el('div', { id: 'downNotice', class: 'notice warn', role: 'status', 'data-reason': reason }, el('strong', null, t[0]), ' ' + t[1] + ' ', reason === 'offline' ? null : sellyOut('downSelly'));
  if (old) old.replaceWith(n); else anchor.parentNode.insertBefore(n, anchor);
}

// ─── Start ──────────────────────────────────────────────────────────────────

/** Zgłaszanie błędów i uwag, powiadomienie o nowej wersji (core/errors.js, feedback.js, update.js). */
function setupReporting() {
  const route = () => hideTextId(location.hash.replace(/^#/, '').split('?')[0]) || '/';
  const reporter = initErrorReporting({ config: ENV, getToken: freshToken, hasToken, getRoute: route });
  setReporter(reporter);
  initSellyExits({ config: ENV, getToken: freshToken, hasToken, getAdminUrl: adminUrl });
  initFeedback({ button: $('tbFeedback'), config: ENV, getToken: freshToken, getRoute: route,
    getBackend: () => { const i = apiInfo(); return i ? i.label + (i.fallback ? ' (zapasowy)' : '') : ''; }, getErrors: () => reporter.recent() });
  watchVersion({ current: ENV.version || '', onNew: offerReload });
  setupAccountExtras();
}

/** „Moje zgłoszenia” (plakietka „nowa odpowiedź”) i „Co nowego” z menu konta — oba moduły wczytywane leniwie, po starcie. */
function setupAccountExtras() {
  const closeMenu = () => { $('userMenu').hidden = true; $('userBtn').setAttribute('aria-expanded', 'false'); };
  const dot = on => { $('mineDot').hidden = !on; $('avatar').classList.toggle('has-news', !!on); };
  $('mineBtn').addEventListener('click', () => { closeMenu(); import('./myFeedback.js?v=56c844f7').then(m => m.openMine($('userBtn'), () => dot(false)), () => {}); });
  $('newsBtn').addEventListener('click', () => { closeMenu(); import('./whatsNew.js?v=56c844f7').then(m => m.openFromMenu($('userBtn')), () => {}); });
  if (!hasToken()) return;
  setTimeout(() => {
    if (!hasToken()) return;   // sesja skończyła się w ciągu tych 3 s — bez zapytań i bez okienka nad ekranem logowania
    api('feedback:mine', {}).then(r => dot(!!(r && r.unread)), () => {});   // jedno tanie zapytanie po starcie; bez ponawiania
    import('./whatsNew.js?v=56c844f7').then(m => m.autoShow(), () => {});
  }, 3000);
}
const offerReload = () => showNewVersion({ canLeave: () => { const m = leaveMessage(); return !m || askConfirm(m, { title: 'Opuścić stronę?', confirmLabel: 'Opuść' }); }, reload: () => location.reload() });
// Kod dwóch wdrożeń w jednej karcie (leniwie wczytany ekran nowszej wersji przy starym rdzeniu — core/router.js): od razu pasek „Jest nowa wersja”
window.addEventListener('osa:skew', () => offerReload());

export function startShell(modules = []) {
  setupErrors();
  setupTheme();
  setupTextSize();
  setupSidebar();
  initPalette({ sellyHref, isAdmin: () => !!(ctx.boot && ctx.boot.isAdmin), canSee: id => visible(itemById(id) || { id }) });
  installShortcuts();
  window.addEventListener('osa-recents', renderRecents);
  window.addEventListener('osa-recents', () => syncTitle());   // etykieta rekordu z karty → h1 i okruszek od razu (nie dopiero w następnej klatce)
  $('tbSearch').addEventListener('click', () => openPalette());
  setupScan();
  setupNet();
  $('keysHelp').addEventListener('click', () => { $('userMenu').hidden = true; $('userBtn').setAttribute('aria-expanded', 'false'); openHelp(); });
  renderFoot();
  onApiInfo(renderFoot);
  onApiInfo(() => renderDown(''));   // cokolwiek odpowiedziało — koniec przerwy
  onApiDown(renderDown);
  onApiInfo(info => outage.onInfo({ ...info }));   // kopia: api.js dopisuje do obiektu później
  for (const m of modules) register(m);
  // Dawne osobne listy przesyłek Furgonetki i Suus → zakładki modułu Przesyłki (jak w Selly: jeden ekran, zakładki przewoźników)
  for (const i of ITEMS) if (i.to && !getModule(i.id)) register({ id: i.id, title: i.title, mount: () => go(i.to, { replace: true }) });
  for (const k of ['furgonetka', 'suus']) register({ id: k, title: (itemById(k) || {}).title || k, mount: () => go('/przesylki/' + k, { replace: true }) });
  for (const [id, e] of Object.entries(LAZY)) if (!getModule(id)) register(lazyModule(id, (itemById(id) || {}).title || '', Array.isArray(e) ? e[0] : e, Array.isArray(e) ? e[1] : m => m.default));
  // Ekrany uniwersalne (lista → karta → formularz ze specyfikacji API): kind 'resource'
  const zasob = () => import('../modules/zasob.js?v=56c844f7');
  for (const i of ITEMS) if (i.kind === 'resource' && !getModule(i.id)) register(lazyModule(i.id, i.title, zasob, m => m.createResource(i.id)));
  // Pozycje bez własnego ekranu: strona „w planie / tylko w Selly” z linkiem
  for (const i of ITEMS) if (!getModule(i.id)) register(createPlaceholder({ id: i.id, title: i.title, sellyQuery: i.a ? '?a=' + i.a : '', adminUrl, kind: i.kind, tip: i.tip }));
  $('signOut').addEventListener('click', signOut);

  startWithBoot();
}

// ─── Start: whoami (Worker) → natychmiast z zapamiętanego startu, sprawdzenie w tle ───────────────────────

const slimBoot = d => ({ login: d.login || d.email || '', email: d.login || d.email || '', role: d.role || (d.isAdmin ? 'admin' : 'user'), isAdmin: !!d.isAdmin, perms: Array.isArray(d.perms) ? d.perms : [], ...(Array.isArray(d.write) ? { write: d.write } : {}), adminUrl: d.adminUrl || '', year: d.year || null,
  emergency: d.emergency === true, emergencyUntilMs: d.emergency === true ? Number(d.emergencyUntilMs) || 0 : 0 });

/**
 * Tryb awaryjny (wejście kodem od właściciela — docs/auth.md): stały baner u góry treści, dopóki trwa sesja. Mówi, do kiedy, i czego brakuje
 * (ekranów działających na sesji Selly); serwer i tak odmawia tych akcji.
 */
function renderEmergency(boot) {
  const bar = $('emergencyBar');
  if (!bar) return;
  const untilMs = (boot && boot.emergency && boot.emergencyUntilMs) || sessionEmergency();
  const on = !!(boot && boot.emergency) || untilMs > 0;
  bar.hidden = !on;
  if (!on) { bar.replaceChildren(); return; }
  const until = untilMs > 1 ? new Date(untilMs).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  bar.title = 'Zwykłe logowanie przez Selly nie działa, więc wszedłeś jednorazowym kodem od właściciela panelu. Masz uprawnienia z ostatniego zwykłego logowania; '
    + 'zmiany tylko tam, gdzie wtedy miałeś prawo zmian. Ekrany otwierane w Selly (np. Reklamacje, treści, konfiguracja, formularze przewoźników) są niedostępne. '
    + 'Sesji nie da się przedłużyć — po terminie potrzebny będzie nowy kod albo działające logowanie przez Selly.';
  bar.replaceChildren(el('span', { class: 'tip' }, 'Tryb awaryjny' + (until ? ' — dostęp do ' + until : '')),
    ' · ekrany działające na sesji Selly są niedostępne.');
}
const defer = fn => { if (window.requestIdleCallback) requestIdleCallback(fn, { timeout: 1500 }); else setTimeout(fn, 300); };
let reportingOn = false;
const ensureReporting = () => { if (!reportingOn) { reportingOn = true; setupReporting(); } };

/** Dane startowe: „whoami” z Workera (szybkie, odświeża też token serwera zapasowego); gdy go nie ma (501 / brak sieci) — „init” z Apps Script. */
const fetchBoot = () => api('whoami')
  .then(w => { if (!w || !(w.login || w.email)) throw Object.assign(new Error('whoami bez loginu'), { code: 501 }); return w; })
  // przeładowanie w trakcie sprawdzania uprawnień po logowaniu — dokończ je (do tego czasu sesja nie ma żadnych sekcji)
  .then(w => (w.permsComplete === false ? completePerms(w) : w))
  .then(w => { adoptBoot(w); return w; })
  .catch(e => (e && e.code === 403 ? Promise.reject(e) : api('init')))
  .then(slimBoot);

function cachedBoot() {
  if (!hasToken()) return null;
  const c = store(BOOT_KEY);
  return c && c.login && String(c.login).toLowerCase() === sessionLogin().toLowerCase() ? c : null;
}

function showStartError(err) {
  $('cardSignIn').hidden = true; $('cardStart').hidden = false;
  $('modules').hidden = true; $('pageHead').hidden = true;
  if (err.code === 403) store(BOOT_KEY, null);
  ensureReporting();
  $('tbFeedback').hidden = false;  // także przy błędzie startu — zgłoszenie albo „Kopiuj treść” zawsze dostępne
  if (err.code === 403) { $('signOut').hidden = false; $('tbUser').hidden = false; popup($('userBtn'), $('userMenu')); }  // konto Selly bez dostępu
  $('cardStart').replaceChildren(el('div', { class: 'empty' + (err.code !== 403 ? ' error' : '') },
    err.code === 403 ? err.message + ' Możesz wylogować się i zalogować innym kontem Selly.' : 'Nie udało się otworzyć panelu: ' + err.message,
    err.code === 403 || isOffline() ? null : el('div', null, sellyOut('startSelly'))));
}

function begin(data) {
  ctx.boot = data;
  bindRecents(data && data.login);   // „Ostatnie” (nazwy klientów, numery zamówień) tylko dla loginu, który je otwierał
  $('cardSignIn').hidden = true; $('cardStart').hidden = true; $('signOut').hidden = false;
  setupTopbar(data);
  renderEmergency(data);
  renderNav(!!data.isAdmin);
  startRouter({
    container: $('modules'),
    fallback: defaultRoute,
    loading: () => loadingBox('Wczytuję…'),
    // kod ekranu się nie wczytał / ekran rzucił wyjątkiem — komunikat z ponowieniem zamiast pustego obszaru (core/router.js)
    failed: ({ mod, phase, err, retry }) => el('div', { class: 'empty error', role: 'alert', id: 'routeError' },
      (phase === 'load' ? 'Nie udało się wczytać ekranu „' : 'Nie udało się pokazać ekranu „') + ((itemById(mod.id) || mod).title || mod.id) + '”. '
        + (phase === 'load' ? 'Sprawdź połączenie z internetem i spróbuj ponownie.' : 'Spróbuj ponownie; jeśli błąd wraca, zgłoś go (Uwagi) — szczegóły: ' + String((err && err.message) || err).slice(0, 160)) + ' ',
      el('button', { type: 'button', class: 'secondary', id: 'routeRetry', onclick: retry }, 'Spróbuj ponownie')),
    onLoading: (mod, params) => { navId = mod.id; routeParts = (params && params.parts) || []; markNav(mod.id); },
    // czasy ekranów u prawdziwych użytkowników (próbka sesji; bez żądań przy otwarciu ekranu) — core/sellyExits.js
    onNav: () => perf.start(),
    onMounted: (mod, params, r) => perf.mounted(perfRoute(mod, params.parts), r),
    onRoute: (mod, params) => {
      navId = mod.id; routeParts = params.parts || [];
      markNav(mod.id);
      outage.onRoute(itemById(mod.id));
      shortcuts.setScreen(mod.id);
      if (mod.id !== 'pulpit' && !(RECORD_MODS.has(mod.id) && params.parts.length)) noteVisit({ t: 'screen', id: mod.id, label: (itemById(mod.id) || mod).title || mod.id, path: [mod.id, ...(mod.cards ? [] : params.parts)].join('/') });   // mod.cards: karty ekranów natywnych — w „Ostatnie” sam ekran (wpis ma jego nazwę)
      if (!mod.placeholder) store(ROUTE_KEY, [mod.id, ...params.parts].join('/'));
    },
  });
  defer(ensureReporting);   // błędy, uwagi, kontrola wersji — po pierwszym malowaniu
  // Najechanie / fokus / dotknięcie pozycji menu lub „Ostatnich” → kod ekranu wczytuje się zawczasu (bez danych — te pobiera ekran)
  prefetchOnIntent($('sidebar'), href => prefetch(parseHash(href).id));
}

/** Zmiana roli, uprawnień albo adresu Selly po sprawdzeniu w tle. */
function applyFresh(f) {
  store(BOOT_KEY, f);
  const was = JSON.stringify([!!ctx.boot.isAdmin, ctx.boot.perms || []]);
  ctx.boot = { ...ctx.boot, ...f, adminUrl: f.adminUrl || ctx.boot.adminUrl, emergency: !!f.emergency, emergencyUntilMs: f.emergencyUntilMs || 0 };
  renderEmergency(ctx.boot);
  if (bindRecents(ctx.boot.login)) renderRecents();
  refreshWriteGates(); if (navId) markNav(navId);
  if (was !== JSON.stringify([!!f.isAdmin, f.perms || []])) {
    renderNav(!!f.isAdmin); if (navId) markNav(navId);
    if (navId === 'uzytkownicy') window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
}

function startWithBoot() {
  const cached = cachedBoot();
  if (cached) {   // panel od razu z zapamiętanymi danymi, sprawdzenie dostępu w tle
    begin(cached);
    fetchBoot().then(applyFresh).catch(err => { if (err && err.code === 403) showStartError(err); });
    return;
  }
  fetchBoot().then(f => { store(BOOT_KEY, f); begin(f); }).catch(showStartError);
}

export { go, parseHash };
