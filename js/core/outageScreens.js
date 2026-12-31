// Przerwa bazy albo serwera głównego: które ekrany działają na serwerze zapasowym (Apps Script), a które nie (docs/failover.md → „Co działa w czasie przerwy”).
// Ekran niedostępny dostaje nad treścią krótką kartę (czego nie ma, kiedy wróci, link do Selly), a jego pozycja w menu znacznik „przerwa”.
// Bez zapytań: stan wynika z odpowiedzi, które i tak przychodzą (core/api.js → onInfo).
import { el } from './ui.js?v=e1beff35';

/** Ekrany działające na zapasie. SpeedMail i „Kto się logował” same mówią, czego im brakuje. */
export const WORKS = new Set(['pulpit', 'zamowienia', 'klienci', 'produkty', 'przesylki', 'licencje', 'magazyny', 'speedmail', 'pomoc', 'sesje', 'uzytkownicy', 'zgloszenia-osa',
  'przesylki-inpost', 'przesylki-dpd', 'przesylki-dhl', 'przesylki-orlenpaczka', 'przesylki-ups', 'przesylki-furgonetka', 'przesylki-suus', 'przesylki-poczta', 'przesylki-fedex', 'furgonetka', 'suus']);
/** Części działających ekranów, których zapas nie ma: [adres, nazwa, trasa Selly]. */
const PARTS = [
  [/^zamowienia\/faktury/, 'Lista faktur', 'zamowienia'],
  [/^klienci\/grupy/, 'Grupy klientów', 'klienci'],
  [/^klienci\/(notatki|subkonta-uprawnienia|adresy|faktury-erp|ceny-produktow)/, 'Ta część Klientów', 'klienci'],
  [/^produkty\/(co-nie-gra|siatka)/, 'Ta część Produktów', 'produkty'],
  [/^przesylki\/w-drodze/, 'Lista „W drodze”', 'zamowienia'],
  [/^licencje\/vouchery/, 'Raport voucherów', 'rabaty.kuponyRabatowe'],
  [/^licencje\/orszak\//, 'Karta orszaku', 'klienci'],
];
/** Ekrany OSA bez własnej trasy Selly → miejsce w Selly, w którym da się zrobić to samo. */
const INSTEAD = { 'ustalanie-cen': 'produkty', 'grupy-rabatowe': 'rabaty.grupyRabatowe', 'zamkniecie-dnia': 'zamowienia', 'statusy-przesylek': 'zamowienia' };

/** item: pozycja menu (core/nav.js) albo null; path: adres bez „#/”. → { name, a } dla ekranu niedostępnego w przerwie, null = działa. */
export function missingIn(item, path) {
  const p = String(path || '').replace(/^#?\/?/, '').split('?')[0];
  const part = PARTS.find(([re]) => re.test(p));
  if (part) return { name: part[1], a: part[2] };
  if (!item || WORKS.has(item.id) || item.kind === 'selly' || item.kind === 'soon') return null;
  return { name: item.title, a: item.a || INSTEAD[item.id] || '' };
}

/** Kiedy wróci: outage = { limit, untilMs } z odpowiedzi Workera (dzienny limit bazy ma znaną godzinę). */
export function backText(outage) {
  const ms = outage && outage.limit ? Number(outage.untilMs) : 0;
  return ms > 0 ? 'Wróci sam ok. ' + new Date(ms).toLocaleTimeString('pl-PL', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit' }) + '.' : 'Zwykle wraca po kilku minutach, najpóźniej w nocy.';
}

/**
 * Stan przerwy z kolejnych odpowiedzi serwerów: 'db' — serwer główny mówi, że nie ma bazy; 'server' — odpowiada tylko zapasowy; '' — brak przerwy.
 * Pojedyncza odpowiedź zapasu to jeszcze nie przerwa (niektóre akcje zawsze robi Apps Script) — dopiero trzecia z rzędu bez odpowiedzi głównego.
 */
export function outageState() {
  let state = '', backup = 0;
  return info => {
    if (!info) return state;
    if (info.degraded) { state = 'db'; backup = 0; }
    else if (!info.fallback) { state = ''; backup = 0; }
    else if (!state && ++backup >= 3) state = 'server';
    return state;
  };
}

/**
 * o: { nav: () => element menu, modules: () => kontener ekranów, anchor: () => element, przed którym staje karta, itemById, sellyHref, busy: () => niezapisane zmiany?, retry: () => ponowne otwarcie ekranu }
 * → { onInfo(info), onRoute(item), paintNav() }
 */
export function initOutageScreens(o) {
  const next = outageState();
  let state = '', outage = null, item = null, hid = false;

  function paintNav() {
    const nav = o.nav();
    if (!nav) return;
    for (const a of nav.querySelectorAll('a[data-nav]')) {
      const off = !!state && !!missingIn(o.itemById(a.dataset.nav), a.dataset.nav);
      if (off === a.classList.contains('off-now')) continue;
      a.classList.toggle('off-now', off);
      if (off) {
        a.dataset.tip = a.title;
        a.title = 'Niedostępne w czasie przerwy panelu. ' + backText(outage);
        a.append(el('span', { class: 'fly-badge off sb-text' }, 'przerwa'));
      } else { a.title = a.dataset.tip || ''; delete a.dataset.tip; const b = a.querySelector('.fly-badge.off'); if (b) b.remove(); }
    }
  }

  function paintCard() {
    const miss = state ? missingIn(item, location.hash) : null, old = document.getElementById('outageCard'), box = o.modules();
    // Ekran chowamy tylko przy pewnej przerwie bazy i bez niezapisanych zmian — inaczej zostaje pod kartą
    const hide = !!miss && state === 'db' && (hid || !o.busy());
    if (box && hide !== hid) { box.hidden = hide; hid = hide; }
    if (!miss) { if (old) old.remove(); return; }
    const key = miss.name + '|' + miss.a + '|' + backText(outage);
    if (old && old.dataset.key === key) return;
    const card = el('div', { id: 'outageCard', class: 'card', role: 'status', 'data-key': key }, el('div', { class: 'empty' },
      el('p', null, el('strong', null, '„' + miss.name + '” nie działa w czasie przerwy panelu.')),
      el('p', null, backText(outage) + ' ' + (miss.a ? 'Do tego czasu zrób to w Selly.' : 'W Selly nie ma takiego ekranu. Twoje dane są bezpieczne.')),
      el('div', null, miss.a ? el('a', { class: 'btn-primary', id: 'outageSelly', href: o.sellyHref(miss.a), target: '_blank', rel: 'noopener', title: 'Otwiera właściwe miejsce w panelu Selly w nowej karcie' }, 'Otwórz w Selly ↗') : null, ' ',
        el('button', { type: 'button', class: 'secondary', id: 'outageRetry', title: 'Sprawdza, czy przerwa już się skończyła', onclick: () => o.retry() }, 'Sprawdź ponownie'))));
    if (old) old.replaceWith(card); else { const a = o.anchor(); if (a && a.parentNode) a.parentNode.insertBefore(card, a); }
  }

  return {
    paintNav,
    onInfo(info) {
      const was = state, back = backText(outage);
      state = next(info);
      if (info && info.outage) outage = info.outage; else if (!state) outage = null;
      if (state === was && back === backText(outage)) return;
      const wasHidden = hid;
      if (state && back !== backText(outage)) for (const a of (o.nav() || document).querySelectorAll('a.off-now')) a.title = 'Niedostępne w czasie przerwy panelu. ' + backText(outage);
      paintNav(); paintCard();
      if (!state && wasHidden) o.retry();   // przerwa minęła: ekran wczytuje się od nowa
    },
    onRoute(it) { item = it || null; paintCard(); },
  };
}
