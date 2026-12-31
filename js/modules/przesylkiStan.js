// Przesyłki — wspólny stan modułu i pomocnicze funkcje bez DOM (przewoźnicy, statusy, paczkomaty, etykiety pobrane, „Następny krok”).
// Używają: przesylki.js (powłoka), przesylkiKolejka.js (tabela), przesylkiWynik.js (tworzenie listów, etykiety, status), przesylkiReczne.js (formularz Selly).
import { store, today, norm } from '../core/ui.js?v=56c844f7';
import { ctx } from '../core/client.js?v=56c844f7';
import { deadlineMark, DEADLINE_DEFAULT } from './przesylkiZegar.js?v=56c844f7';

export const SELLY_FALLBACK = 'https://takimarket.pl/adm/';
export const MSG_UNAVAILABLE = 'Moduł Przesyłki wymaga backendu Cloudflare — chwilowo niedostępny, użyj panelu Selly.';
const COURIER_FALLBACK = [{ key: 'inpost', name: 'InPost' }, { key: 'dpd', name: 'DPD' }, { key: 'dhl', name: 'DHL' }, { key: 'orlenpaczka', name: 'Orlen Paczka' }, { key: 'ups', name: 'UPS' }];
export const OTHER = {
  fedex: { name: 'FedEx', title: 'FedEx — przez magazyn SpeedMail', text: 'Przesyłki FedEx nie są nadawane z panelu — idą przez magazyn SpeedMail, poza Selly. Zamówienia do wysyłki SpeedMail przygotujesz w „Wysyłce SpeedMail”.',
    href: '#/speedmail', link: 'Otwórz wysyłkę SpeedMail →', tip: 'Przechodzi do kreatora wysyłki SpeedMail', external: false,
    more: { href: '#/statusy-przesylek', link: 'Statusy przesyłek FedEx →', tip: 'Statusy nadanych przesyłek FedEx (sprawdzane przez rozszerzenie OSA) i dodawanie niedoręczonych do furgonetka.pl' } },
};
// Przewoźnicy bez tworzenia listów przez API (jak MANUAL w Workerze); native = podgląd listy z Selly w panelu (adminNative.js)
const MANUAL_FALLBACK = [{ key: 'furgonetka', name: 'Furgonetka.pl', screen: 'furgonetka.przesylki' }, { key: 'suus', name: 'Rohlig Suus', screen: 'suus.przesylki' }, { key: 'poczta', name: 'Poczta Polska', screen: 'enadawca.przesylki' }];
const NATIVE = { furgonetka: 'furgonetka', suus: 'suus' };
// Akcje formularzem Selly (Worker: SHIP_FORMS). Dostępne dopiero, gdy meta.manual[].ship[kind] = true (struktura potwierdzona sondą shipprobe).
const MANUAL_KINDS = { furgonetka: ['create', 'buffer'], suus: ['create'], poczta: ['create', 'buffer'] };
export const KIND = {
  create: { one: 'Utwórz przesyłkę', many: 'Utwórz przesyłki', doing: 'Tworzę przesyłki…', done: 'Przesyłki utworzone', fail: 'Przesyłki utworzone z błędami', id: 'shipManCreate',
    tip: 'Utworzy przesyłkę u przewoźnika tak, jak przycisk „Utwórz przesyłkę” w Selly (formularz Selly na Twojej sesji). Najpierw pokażemy formularz i podsumowanie.' },
  buffer: { one: 'Prześlij do bufora', many: 'Prześlij do bufora', doing: 'Przesyłam do bufora…', done: 'Przesłano do bufora', fail: 'Przesłano do bufora z błędami', id: 'shipManBuffer',
    tip: 'Przekaże zamówienie do bufora przesyłek przewoźnika tak, jak „Prześlij do bufora” w Selly. Najpierw poprosimy o potwierdzenie.' },
};
export const MSG_UNVERIFIED = 'Strażnik Selly nie potwierdził (jeszcze) budowy formularza tego przewoźnika (sprawdza go sam, automatycznie; stan: Konto → Strażnik Selly). Do tego czasu zrób to w Selly — „Utwórz w Selly ↗” w menu ▾ wiersza.';
const DL_KEY = 'osa-ship-dl';     // identyfikatory zamówień, których etykiety pobrano w tej przeglądarce
const DAY_KEY = 'osa-ship-day';   // „Następny krok”: identyfikatory zamówień nadanych dziś w tej przeglądarce (bez danych klientów)

export const S = {
  root: null, ui: {}, meta: null, metaErr: null, metaLoading: false, ordMeta: null,
  view: 'inpost', route: null, Q: null, lv: null, lvs: {},
  note: '', sel: new Map(), lockers: new Map(), numOf: new Map(),
  counts: {}, seq: 0, routeSeq: 0, params: {}, dl: new Set((() => { const v = store(DL_KEY); return Array.isArray(v) ? v.map(String) : []; })()),
  remount: () => {}, refreshStep: () => {},   // ustawia powłoka (przesylki.js)
};

export const adminUrl = () => (ctx.boot && ctx.boot.adminUrl) || SELLY_FALLBACK;
export const couriers = () => (S.meta && S.meta.couriers && S.meta.couriers.length ? S.meta.couriers : COURIER_FALLBACK);
export const manuals = () => ((S.meta && S.meta.manual && S.meta.manual.length ? S.meta.manual : MANUAL_FALLBACK).map(m => Object.assign({ native: NATIVE[m.key] || '' }, m)));
export const manualOf = k => manuals().find(x => x.key === k) || null;
// Rohlig Suus nieużywany (decyzja właściciela): schowany z zakładek i z listy przewoźników w ustawieniach — kod i trasa #/przesylki/suus zostają;
// widoczny, gdy jest otwarty albo ktoś ma do niego przypisany sposób dostawy.
const HIDDEN_MANUAL = new Set(['suus']);
export const shownManuals = () => manuals().filter(c => !HIDDEN_MANUAL.has(c.key) || S.view === c.key || ((S.meta && S.meta.deliveries) || []).some(d => d.courier === c.key));
export const manKinds = k => MANUAL_KINDS[k] || ['create'];
/** Akcja formularzem Selly potwierdzona (SHIP_FORMS verified) — inaczej przycisk wyłączony z wyjaśnieniem. */
export const shipReady = (k, kind) => { const m = manualOf(k); return !!(m && m.ship && m.ship[kind] === true); };
// tryb dwuetapowy (Furgonetka, nowa integracja): wycena → wybór oferty → utworzenie — zawsze pojedynczo
export const shipTwo = k => { const m = manualOf(k); return !!(m && m.ship && m.ship.twoStep === true); };
export const courierName = k => { const c = couriers().find(x => x.key === k) || manualOf(k); return c ? c.name : k; };
export const maxBatch = () => Math.max(1, Number(S.meta && S.meta.maxBatch) || 10);
export const statuses = () => (S.ordMeta && S.ordMeta.statuses) || [];
export const statusName = id => { const s = statuses().find(x => String(x.id) === String(id)); return s ? s.name : (id == null || id === '' ? '—' : 'Status ' + id); };
/** Podpowiadany status po nadaniu: pierwszy z „nadan” w nazwie. */
export const sentStatusGuess = () => { const g = statuses().find(s => /nadan/.test(norm(s.name))); return g ? String(g.id) : ''; };
export const lockerOf = r => (S.lockers.has(String(r.id)) ? S.lockers.get(String(r.id)) : (r.locker || ''));
export const isCourier = k => !!k && couriers().some(c => c.key === k);
export const isCarrier = k => isCourier(k) || !!manualOf(k);
export const LOCKER_RE = /^[A-Z0-9][A-Z0-9-]{2,19}$/i;   // jak w Workerze (shipping.js)
/** Paczkomat zmieniony w kolejce względem zamówienia (pusty / taki sam → null). */
export const lockerChange = r => { const v = S.lockers.has(String(r.id)) ? S.lockers.get(String(r.id)).toUpperCase() : ''; return v && v !== String(r.locker || '').toUpperCase() ? v : null; };
/** Ustawienia terminu z shipping:meta.deadline (brak -> domyślne 6 I, 1–2 dni robocze). */
export const deadlineCfg = key => { const d = (S.meta && S.meta.deadline) || {}, c = (d.carriers && d.carriers[key]) || {}; return { target: d.target || DEADLINE_DEFAULT.target, min: c.min != null ? c.min : DEADLINE_DEFAULT.min, max: c.max != null ? c.max : DEADLINE_DEFAULT.max }; };
/** Znacznik „zdąży przed 6 I” dla zamówienia bez etykiety u przewoźnika (null: poza oknem listopad–6.01 albo stary backend bez ustawień). */
export const deadlineFor = (key, ms) => (S.meta && S.meta.pickup !== undefined && key ? deadlineMark(ms || Date.now(), (S.meta.pickup || {})[key], deadlineCfg(key), courierName(key)) : null);
export const numOf = id => S.numOf.get(String(id)) || id;

export const MONO = { inpost: 'IP', dpd: 'DPD', dhl: 'DHL', orlenpaczka: 'OP', ups: 'UPS', furgonetka: 'F', suus: 'RS', poczta: 'PP', fedex: 'FX' };
// Ekrany przesyłek przewoźnika w panelu Selly (docs/selly-screens; wyszukiwanie po numerze zamówienia: parametr `st`)
const SELLY_SCREEN = { inpost: 'inpost.listOrders', dpd: 'dpd.przesylki', orlenpaczka: 'pwr.przesylki' };
export const screenOf = k => (manualOf(k) && manualOf(k).screen) || SELLY_SCREEN[k] || '';
export function sellyScreenUrl(key, r) {
  const scr = screenOf(key);
  return scr ? adminUrl() + '?a=' + scr + (r ? '&st=' + encodeURIComponent(r.number || r.id) : '') : '';
}
// Śledzenie u przewoźnika (strony publiczne; numer w parametrze, zakodowany)
export const TRACK_URL = { inpost: 'https://inpost.pl/sledzenie-przesylek?number=', dpd: 'https://tracktrace.dpd.com.pl/parcelDetails?typ=1&p1=',
  dhl: 'https://www.dhl.com/pl-pl/home/sledzenie.html?tracking-id=', ups: 'https://www.ups.com/track?loc=pl_PL&tracknum=', poczta: 'https://emonitoring.poczta-polska.pl/?numer=' };

// ─── Etykiety pobrane w tej przeglądarce ────────────────────────────────────
export const isDownloaded = id => S.dl.has(String(id));
export function markDownloaded(ids) {
  for (const id of ids) S.dl.add(String(id));
  store(DL_KEY, [...S.dl].slice(-3000));   // tylko identyfikatory zamówień (bez danych klientów)
  S.refreshStep();
}

// ─── „Następny krok”: nadane dziś w tej przeglądarce (utworzone → etykieta → oznaczone jako wysłane) ─────
function dayData() {
  const v = store(DAY_KEY);
  return v && v.d === today() && v.k && typeof v.k === 'object' ? v : { d: today(), k: {} };
}
function dayPut(key, fn) {
  const v = dayData(), c = v.k[key] || { m: [], s: [] };
  fn(c); c.m = [...new Set(c.m.map(String))].slice(-500); c.s = [...new Set(c.s.map(String))].slice(-500);
  v.k[key] = c; store(DAY_KEY, v); S.refreshStep();
}
/** Listy utworzone (zamówienia nadane) — zapamiętujemy same identyfikatory, na dziś. */
export const noteMade = (key, ids) => { if (ids.length) dayPut(key, c => { c.m.push(...ids); }); };
/** Status ustawiony (np. „Nadane”) — krok 3 zakończony dla tych zamówień. */
export const noteSent = (key, ids) => { if (ids.length) dayPut(key, c => { c.s.push(...ids); }); };
/** Stan dnia przewoźnika: made — utworzone dziś, labels — bez pobranej etykiety, mark — z etykietą, jeszcze bez statusu. */
export function dayState(key, manual) {
  const c = dayData().k[key] || { m: [], s: [] }, sent = new Set(c.s.map(String));
  const open = c.m.map(String).filter(id => !sent.has(id));
  const labels = manual ? [] : open.filter(id => !isDownloaded(id));
  return { made: c.m.length, labels, mark: open.filter(id => !labels.includes(id)) };
}
/**
 * Który krok teraz: o = { waiting, labels, mark } → 'labels' | 'mark' | 'create' | 'done'.
 * Najpierw kończymy rozpoczętą partię (etykiety, potem status), dopiero potem tworzymy kolejne listy.
 */
export const nextStep = o => (o.labels.length ? 'labels' : o.mark.length ? 'mark' : o.waiting > 0 ? 'create' : 'done');
