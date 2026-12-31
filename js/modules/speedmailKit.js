// „Wysyłka SpeedMail” — wspólny stan i klocki zakładek (speedmail.js + speedmailZam / Stan / Paczki / Tempo / Ust).
// Dane (sm:init / sm:list / sm:pace / sm:history) są trzymane w pamięci i w sessionStorage (numery zamówień, daty, produkty, liczby, komentarze
// dla osób z dostępem do Zamówień; dane klienta — tylko w pamięci karty), więc strona rysuje się od razu z ostatniej kopii i odświeża w tle.
import { $, el, cnt, flash, isOffline, NO_NET, buildXlsx, saveBlob, tableTsv, tableHtml, copyToClipboard, canWrite } from '../core/ui.js?v=56c844f7';
import { api, ctx } from '../core/client.js?v=56c844f7';
import { setStatusInChunks } from '../lib/statusBatch.js?v=56c844f7';
import { liveRefresh, changedIds } from '../core/liveRefresh.js?v=56c844f7';
import { SM } from '../lib/speedmailLogic.js?v=56c844f7';

export { SM };
export const WRITE = ['magazyny'];                       // jak reguła sm:* (shared/panelAuth.js)
export const STATUS_WRITE = ['zamowienia', 'przesylki'];   // jak reguła orders:setStatus
export const FRESH_MS = 60e3;                            // młodszych danych nie odświeżamy przy przełączaniu zakładek

export const S = {
  view: 'zamowienia', query: new URLSearchParams(), err: '', rerender: () => {},
  d: null, list: null, pace: null, hist: null,           // wpisy pamięci: { t, v }
  loading: { init: false, list: false, pace: false, hist: false }, errs: { init: '', list: '', pace: '', hist: '' },
  since: { init: 0, list: 0, pace: 0, hist: 0 }, retryAt: { init: 0, list: 0, pace: 0, hist: 0 }, mounted: false,   // początek pobierania; kiedy automatyczne ponowienie
  sel: new Set(), dlg: null, job: null, busy: false, withStopped: 0,   // withStopped: nr paczki, której plik ma zawierać także zlecenia zatrzymane (świadomy wybór)
  lastBatch: null, skipNote: null, flashIds: null,   // skipNote: { no, text } — co pominięto w pobranym pliku
};

/** Przerwa bazy panelu: dane z kopii w serwerze zapasowym (SpeedMailZapas.gs) → { copyMs, limit, file, why, unsure?, from? } albo null. */
export const zapas = () => (S.d && S.d.v.zapas) || (S.list && S.list.v.zapas) || null;

// ─── Pamięć podręczna (stale-while-revalidate) ──────────────────────────────
// SNAP — wersja układu kopii w sessionStorage; kopia innej wersji albo bez wymaganych pól (np. sprzed wdrożenia, które zmieniło sm:init)
// jest pomijana — inaczej widok rysowany ze starej kopii rzucał wyjątkiem i ekran zostawał pusty (bez błędu, bez ponowienia).
export const SNAP = 2;
const SHAPE = {
  init: v => !!(v && v.cfg && Array.isArray(v.cfg.products) && Array.isArray(v.orders) && Array.isArray(v.statuses) && v.use && Array.isArray(v.use.open) && typeof v.today === 'string'),
  list: v => !!(v && Array.isArray(v.batches) && Array.isArray(v.moves)),
  pace: v => !!(v && Array.isArray(v.rows)),
  hist: v => !!(v && Array.isArray(v.seasons) && Number.isInteger(v.n) && typeof v.from === 'string'),
};
export const validSnapshot = (kind, e) => !!(e && e.t && e.s === SNAP && SHAPE[kind] && SHAPE[kind](e.v));
const mem = new Map();
const keyOf = k => 'osa-sm:' + ((ctx.boot && ctx.boot.email) || '') + ':' + k;
/** Ostatnia kopia danych. Kopia sprzed przeładowania strony (stored) jest pokazywana, ale zawsze odświeżana w tle. */
function cached(k) {
  const key = keyOf(k);
  if (mem.has(key)) return mem.get(key);
  try {
    const raw = sessionStorage.getItem(key);
    if (raw) {
      const e = JSON.parse(raw);
      if (validSnapshot(k, e)) { e.stored = true; mem.set(key, e); return e; }
      sessionStorage.removeItem(key);   // stary układ — pobierzemy świeże dane
    }
  } catch (e) { /* brak pamięci sesji albo uszkodzony wpis */ }
  return null;
}
// Dane klienta (imię i nazwisko, firma, miejscowość — kolumna „Klient”) zostają tylko w pamięci karty, nie w sessionStorage:
// kopia z przeładowania strony pokazuje kolumnę pustą do czasu odświeżenia w tle (zawsze następuje).
const noCust = (key, val) => (key === 'cust' ? undefined : val);
function remember(k, v) {
  const key = keyOf(k), e = { t: Date.now(), s: SNAP, v };
  mem.set(key, e);
  try { const s = JSON.stringify(e, noCust); if (s.length < 1.5e6) sessionStorage.setItem(key, s); else sessionStorage.removeItem(key); } catch (x) { /* pełna pamięć — zostaje kopia w pamięci karty */ }
  return e;
}
function forget(k) { mem.delete(keyOf(k)); try { sessionStorage.removeItem(keyOf(k)); } catch (e) { /* ok */ } }

const ACTION = { init: 'sm:init', list: 'sm:list', pace: 'sm:pace', hist: 'sm:history' }, SLOT = { init: 'd', list: 'list', pace: 'pace', hist: 'hist' };
const running = {};
// Automatyczne ponowienie po błędzie pobrania (sieć, przekroczony czas, serwer zapasowy bez nadzoru SpeedMail): po 3 s, 10 s, potem co 30 s,
// tylko gdy ekran jest otwarty. Ostatnia kopia (jeśli jest) zostaje na ekranie z komunikatem; „Spróbuj ponownie” — od razu.
export const RETRY_MS = [3000, 10000, 30000];
// Gdy pierwsze pobranie (bez kopii) trwa dłużej — komunikat „serwer odpowiada wolniej”, zamiast samego szkieletu
export const SLOW_MS = 8000;
const ZAPAS_MS = 60000;   // w czasie przerwy bazy: jak często sprawdzamy, czy wróciła
const retries = { init: 0, list: 0, pace: 0, hist: 0 }, retryTimer = {};
function scheduleRetry(kind) {
  clearTimeout(retryTimer[kind]);
  const ms = RETRY_MS[Math.min(retries[kind], RETRY_MS.length - 1)];
  retries[kind]++;
  S.retryAt[kind] = Date.now() + ms;
  retryTimer[kind] = setTimeout(() => { S.retryAt[kind] = 0; if (S.mounted && S.errs[kind]) ensure(kind, true); }, ms);
}
/** Po wejściu na ekran: zaległe ponowienie (ekran był zamknięty, gdy minął jego czas) — od razu. */
export function resumeRetries() { for (const k of Object.keys(retries)) if (S.errs[k] && !running[k] && !S.retryAt[k]) ensure(k, true); }
/**
 * Dane zakładki: od razu ostatnia kopia (jeśli jest), a w tle świeże — chyba że kopia ma mniej niż minutę (force = zawsze pobierz).
 * Równoległe wywołania tej samej akcji łączą się w jedno zapytanie.
 */
export function ensure(kind, force) {
  const slot = SLOT[kind];
  if (!S[slot]) S[slot] = cached(kind);
  if (!force && S[slot] && !S[slot].stored && Date.now() - S[slot].t < FRESH_MS) return Promise.resolve(S[slot]);
  if (running[kind]) return running[kind];
  S.loading[kind] = true; S.since[kind] = Date.now();
  clearTimeout(retryTimer[kind]); S.retryAt[kind] = 0;
  if (kind === 'init') S.flashIds = null;
  const slow = setTimeout(() => { if (running[kind]) S.rerender(); }, SLOW_MS);
  running[kind] = Promise.resolve().then(() => api(ACTION[kind], {})).then(v => {
    S[slot] = remember(kind, v); S.errs[kind] = ''; retries[kind] = 0; plans.clear();
    if (v && v.zapas) retryTimer[kind] = setTimeout(() => { if (S.mounted) ensure(kind, true); }, ZAPAS_MS);   // baza wróciła? ekran sam przechodzi do pełnej pracy
    if (kind === 'init' && live) live.loaded(v.stamp);
  }, e => {
    S.errs[kind] = (e && e.message) || 'Nie udało się pobrać danych.';
    if (e && (e.code === 403 || e.code === 401)) { S[slot] = null; forget(kind); }   // bez uprawnień nie pokazujemy starej kopii
    else scheduleRetry(kind);
  }).then(() => { clearTimeout(slow); S.loading[kind] = false; running[kind] = null; S.rerender(); return S[slot]; })
    .catch(e => { console.error(e); return S[slot]; });   // błąd rysowania obsługuje render() — tu tylko, by Promise zawsze się rozstrzygnął
  return running[kind];
}
/** Po zapisie: pobierz ponownie to, co zapis zmienił (równolegle). */
/**
 * Do sm:cancel i ponownego przekazania (sm:batch z resend): paczki, które ekran zna jako pobrane — z listy paczek i ze znacznika `file` przy zamówieniach (także anulowanych).
 * Serwer odmawia, gdy plik pobrano, a ekran o tym nie wiedział. Starszy serwer nie zna tego pola.
 */
export function seenFiles() {
  if (!(S.d && S.d.v.batchOpts >= 2)) return {};
  const nos = new Set(((S.list && S.list.v.batches) || []).filter(b => b.fileMs > 0).map(b => Number(b.no)));
  for (const x of Object.values(S.d.v.sent || {})) if (x.file || x.state === 'pobrane' || x.state === 'przeslane') nos.add(Number(x.no));
  return { fileSeen: [...nos].sort((a, b) => b - a).slice(0, 400) };
}
export const reload = (...kinds) => Promise.all(kinds.map(k => ensure(k, true)));

// ─── Świeżość zamówień (core/liveRefresh.js): znacznik wersji co 30 s, powrót do karty, „Odśwież” = zmiany z Selly teraz ──
let live = null;
/** Kontrolka świeżości zakładki Zamówienia; zmienione wiersze krótko podświetlone (changedIds). Nie przerywa okna ani zmiany statusu. */
export function liveCtl() {
  if (!live) {
    live = liveRefresh({ id: 'sm', busy: () => !!S.dlg || jobBusy() || S.view !== 'zamowienia', reload: async ({ background }) => {
      const prev = S.d && S.d.v.orders;
      await ensure('init', true);
      if (background && prev && S.d) S.flashIds = changedIds(prev, S.d.v.orders, r => r.orderId);
      S.rerender();
    } });
    if (S.d) live.loaded(S.d.v.stamp);
  }
  return live;
}
export const liveStop = () => { if (live) live.stop(); };

// ─── Decyzje (wspólna logika z serwerem) ────────────────────────────────────
const plans = new Map();
/** Zamówienia bez powtórzeń (to samo id dwa razy — np. z nakładających się stron synchronizacji): inaczej liczby przy przyciskach „Zaznacz …”
 *  i w zakładce liczyły duplikaty, a zaznaczenie (zbiór id) — nie. Liczone raz na dane. */
function uniqOrders(e) {
  const hit = plans.get('u');
  if (hit && hit.of === e) return hit.plan;
  const seen = new Set(), out = e.v.orders.filter(o => { const id = String(o.orderId); if (seen.has(id)) return false; seen.add(id); return true; });
  plans.set('u', { of: e, plan: out });
  return out;
}
/** Wiersze decyzji dla bieżących danych sm:init (liczone raz na pobranie danych). */
export function plan() {
  const e = S.d;
  if (!e) return null;
  const hit = plans.get('p');
  if (hit && hit.of === e) return hit.plan;
  const v = e.v, active = Object.fromEntries(Object.entries(v.sent || {}).filter(([, x]) => !x.cancelled));
  const p = SM.plan(uniqOrders(e), { cfg: v.cfg, today: v.today, totals: v.totals, marks: v.marks, sent: active });
  plans.set('p', { of: e, plan: p });
  return p;
}
/**
 * Plan z zaznaczeniem: zaznaczone zamówienia dostają towar PIERWSZE (tak samo liczy serwer w sm:batch), potem reszta w zwykłej kolejności.
 * Bez zaznaczenia = plan(). Liczone raz na dane + zestaw zaznaczonych (bez pobierania danych).
 */
export function planSel(sel) {
  const base = plan();
  if (!base || !sel || !sel.size) return base;
  const e = S.d, key = [...sel].sort().join(','), hit = plans.get('s');
  if (hit && hit.of === e && hit.key === key) return hit.plan;
  const v = e.v, active = Object.fromEntries(Object.entries(v.sent || {}).filter(([, x]) => !x.cancelled));
  const p = SM.plan(uniqOrders(e), { cfg: v.cfg, today: v.today, totals: v.totals, marks: v.marks, sent: active, priority: sel });
  plans.set('s', { of: e, key, plan: p });
  return p;
}

// ─── Drobne klocki widoku ───────────────────────────────────────────────────
// Jeden obiekt formatu (toLocaleString z opcjami tworzy go przy każdym wywołaniu — przy ~3000 zamówień to setki ms na przerysowanie)
const NF = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 3 });
export const nf = n => (n == null || n === '' || isNaN(n) ? '—' : NF.format(Math.round(Number(n) * 1000) / 1000));
export const dmy = d => (d ? String(d).slice(8, 10) + '.' + String(d).slice(5, 7) + '.' + String(d).slice(0, 4) : '—');
export const notice = (kind, ...c) => el('div', { class: 'notice ' + kind, role: kind === 'error' ? 'alert' : null }, ...c);
export const th = (label, tip, num) => el('th', { class: num ? 'n' : null }, el('span', { class: tip ? 'tip' : null, title: tip || label }, label));
export const tile = (n, label, title, id) => el('div', { class: 'tab static', title, id: id || null }, el('b', null, String(n)), el('span', null, label));
export const statusName = id => { const s = S.d && S.d.v.statuses.find(x => String(x.id) === String(id)); return s ? s.name : (id ? '#' + id : '—'); };
export const prodOf = key => (S.d ? S.d.v.cfg.products.find(p => p.key === key) : null);
export const needText = need => Object.keys(need || {}).map(k => { const p = prodOf(k); return (p ? p.name : k) + ' × ' + nf(need[k]) + (p && p.unit !== 'szt.' ? ' ' + p.unit : ''); }).join(', ');
export const skeleton = (rows = 6) => el('div', { class: 'card loading', 'aria-busy': 'true', 'aria-label': 'Wczytuję dane SpeedMail' }, Array.from({ length: rows }, () => el('div', { class: 'skel' })));
/** Plakietka statusu zlecenia (SM.ZL: przygotowane / zmienione / pobrane / przesłane / anulowane) z opisem w podpowiedzi. */
export const zlPill = (state, extra) => { const z = SM.ZL[state] || SM.ZL.przygotowane; return el('span', { class: 'ord-st ' + z.cls + ' sm-zl', 'data-zl': state, title: 'Status zlecenia: ' + z.label + ' — ' + z.tip + (extra ? '\n' + extra : '') }, z.label); };
/** Opcje filtra statusu zlecenia: [[klucz, etykieta]]. */
export const ZL_OPTS = Object.keys(SM.ZL).map(k => [k, SM.ZL[k].label]);
export const timeOf = ms => (ms ? new Date(ms).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }) : '—');

const openFolds = new Set();
/** Zwijany panel, który pamięta, czy jest otwarty (widok jest przerysowywany po każdej zmianie). summary: [tytuł, dopisek?]. */
export function fold(id, summary, ...body) {
  return el('details', { class: 'fold', id, open: openFolds.has(id) || null, ontoggle: ev => { if (ev.target.open) openFolds.add(id); else openFolds.delete(id); } },
    el('summary', null, el('span', null, summary[0]), summary[1] ? el('span', { class: 'sum' }, summary[1]) : null), ...body);
}

/** Pasek „dane z 12:04 · odświeżam…” + przycisk odświeżenia (kind = init | list | pace | hist). */
export function freshBar(kind, extra) {
  const e = S[SLOT[kind]], busy = S.loading[kind];
  return el('div', { class: 'sm-fresh muted small', id: 'smFresh' },
    e ? el('span', { title: 'Kiedy panel pobrał te dane z serwera. Zamówienia na serwerze odświeżają się z Selly co minutę.' + (kind === 'init' && e.v.syncedMs ? '\nOstatnia synchronizacja zamówień z Selly: ' + timeOf(e.v.syncedMs) : '') }, 'Dane z ' + timeOf(e.t)) : null,
    busy ? el('span', { role: 'status' }, el('span', { class: 'spinner' }), ' odświeżam…') : null, extra || null,
    el('button', { type: 'button', class: 'ghost small', id: 'smRefresh', disabled: busy, title: 'Pobierz dane ponownie (panel robi to też sam przy wejściu na zakładkę, gdy dane mają ponad minutę)', onclick: () => ensure(kind, true) }, '↻ Odśwież'));
}

/** Rozmiar listy / błąd pobrania: komunikat z ponowieniem albo null. */
export function loadError(kind, what) {
  if (!S.errs[kind]) return null;
  const unavailable = /niedostępna|nieznana akcja|501/i.test(S.errs[kind]);
  return notice('error', (S[SLOT[kind]] ? 'Nie udało się odświeżyć (' + what + ') — pokazuję ostatnią kopię. ' : 'Nie udało się pobrać: ' + what + '. ') +
    (unavailable ? 'Nadzór SpeedMail działa tylko na serwerze głównym, który chwilowo nie odpowiada — spróbuj za chwilę. ' : S.errs[kind] + ' '),
  S.retryAt[kind] ? el('span', { class: 'muted small', title: 'Panel sam ponawia pobranie po chwili (najpierw po 3 s, potem rzadziej), dopóki ten ekran jest otwarty' }, 'Ponowię automatycznie. ') : null,
  el('button', { type: 'button', class: 'secondary', id: 'smRetry' + kind, onclick: () => ensure(kind, true) }, 'Spróbuj ponownie'));
}

// ─── Zmiana statusu w Selly (porcje, postęp, nieudane + ponowienie) ─────────
export async function runStatus(job) {
  job.running = true; job.n = 0; job.done = job.done || []; job.kept = job.kept || []; job.failed = [];
  S.job = job; S.rerender();
  const r = await setStatusInChunks(api, job.ids, job.target, { from: job.from, onProgress: (n) => { job.n = n; const b = $('smJobBar'); if (b) b.value = n; const t = $('smJobTxt'); if (t) t.textContent = 'Zapisuję: ' + n + ' z ' + job.ids.length; } });
  job.done.push(...r.done); job.kept.push(...r.kept); job.failed = r.failed; job.running = false;
  if (r.done.length) flash('', 'Zmieniono status na „' + statusName(job.target) + '”: ' + r.done.length);
  if (r.kept.length) hooks.batchChanged();
  await reload('init');
  S.rerender();
  if (!r.failed.length && job.then) job.then();
}

export function jobCard() {
  const j = S.job;
  if (!j) return null;
  const tn = statusName(j.target), again = (j.failed || []).filter(f => !f.uncertain);   // „mogło się zmienić” — najpierw sprawdzenie, nie ponowienie
  const body = j.running
    ? [el('progress', { id: 'smJobBar', max: String(j.ids.length), value: String(j.n || 0), 'aria-label': 'Postęp zmiany statusu' }), el('div', { class: 'muted small', id: 'smJobTxt', role: 'status' }, 'Zapisuję: ' + (j.n || 0) + ' z ' + j.ids.length)]
    : [el('p', { id: 'smJobSum' }, 'Zmieniono: ', el('strong', null, String(j.done.length)), ' · nieudane: ', el('strong', null, String(j.failed.length))),
      j.kept.length ? el('p', { class: 'notice info', id: 'smJobKept' }, 'Pominięto ' + cnt(j.kept.length, 'zamówienie', 'zamówienia', 'zamówień') + ' — w Selly mają już inny status, więc go nie zmieniono: ' +
        j.kept.slice(0, 8).map(k => ((j.numOf && j.numOf.get(k.id)) || k.id) + ' („' + statusName(k.statusId) + '”)').join(', ') + (j.kept.length > 8 ? ' i ' + (j.kept.length - 8) + ' więcej' : '') + '.' + (j.target === S.d.v.use.sm ? ' Nie trafią do pliku dla SpeedMail.' : '')) : null,
      j.failed.length ? el('ul', { class: 'ord-fails' }, j.failed.slice(0, 30).map(f => el('li', null, el('strong', null, (j.numOf && j.numOf.get(f.id)) || f.id), ' — ' + f.error)),
        j.failed.length > 30 ? el('li', { class: 'muted' }, '… i ' + (j.failed.length - 30) + ' więcej') : null) : null,
      el('div', { class: 'ord-actions' },
        el('button', { type: 'button', class: 'secondary', id: 'smJobClose', onclick: () => { S.job = null; S.rerender(); } }, 'Zamknij'),
        again.length ? el('button', { type: 'button', class: 'primary', id: 'smJobRetry', write: STATUS_WRITE, title: 'Spróbuj ponownie tylko dla zamówień, którym nie udało się zmienić statusu',
          onclick: () => runStatus({ ids: again.map(f => f.id), target: j.target, title: j.title, numOf: j.numOf, then: j.then, done: j.done, from: j.from, kept: j.kept }) }, 'Ponów nieudane (' + again.length + ')') : null)];
  return el('div', { class: 'card ord-dialog', id: 'smJob', role: 'region', 'aria-label': 'Zmiana statusu w Selly' },
    el('h3', null, j.running ? 'Zmieniam status na „' + tn + '”…' : j.failed.length ? 'Zmiana statusu na „' + tn + '” — część się nie udała' : 'Status zmieniony na „' + tn + '”'),
    j.title ? el('div', { class: 'muted small' }, j.title) : null, body);
}
export const jobBusy = () => !!(S.job && S.job.running) || S.busy;

/** Zapis z blokadą przycisków i komunikatem błędu w oknie zakładki. → wynik albo null (błąd pokazany). */
export async function save(action, params, okMsg) {
  if (S.busy) return null;
  if (zapas()) { S.err = 'Baza panelu ma przerwę. Ten zapis wróci razem z nią, nic nie zmieniono.'; S.rerender(); return null; }
  S.busy = true; S.err = ''; S.rerender();
  try {
    const r = await api(action, params);
    if (okMsg) flash('', typeof okMsg === 'function' ? okMsg(r) : okMsg);
    return r;
  } catch (e) { S.err = (e && e.message) || 'Zapis się nie udał.'; return null; } finally { S.busy = false; S.rerender(); }
}

// ─── Plik dla SpeedMail ─────────────────────────────────────────────────────
/** Paczka z serwera → tabela zleceń w stałym układzie kolumn (bez anulowanych zamówień). */
const denied = () => new Error('Plik tej paczki zawiera dane klientów do wysyłki (Ustawienia → Plik dla SpeedMail) — pobierze go tylko osoba z dostępem do Zamówień.');
export async function batchTable(no) {
  const params = { no, ship: true, ...(S.withStopped === no ? { all: true } : {}) };
  let r = await api('sm:get', params), marked = false;   // ship: dane klienta do pliku (serwer zwraca je tylko na to żądanie)
  const empty = () => { if (r && r.stopped && r.stopped.length && !r.orders.some(o => !o.cancelled)) throw new Error('Nie ma czego wysłać: wszystkie zlecenia tej paczki są zatrzymane (' + stoppedText(r.stopped) + ').'); };
  if (r && r.shipDenied) throw denied();
  empty();
  // Najpierw „pobrane” (od tej chwili nikt nie zmieni zleceń), potem dane do pliku jeszcze raz — plik i rejestr zawsze takie same. Nieudany zapis = brak pliku.
  if (r && !r.batch.fileMs && !r.batch.sentMs && canWrite(WRITE)) {
    await api('sm:state', { no, state: 'pobrane' });
    marked = true; hooks.batchChanged(no);
    r = await api('sm:get', params);
    if (r && r.shipDenied) throw denied();
  }
  empty();
  return { t: SM.smTable(S.d.v.cfg, r.orders.filter(o => !o.cancelled), r.batch), r, marked };
}
/** „T/1 (anulowane w Selly), T/2 (pakujemy sami)” — zlecenia zatrzymane przez status w Selly. */
export const stoppedText = list => list.slice(0, 8).map(o => o.orderNumber + ' (' + (SM.STOP[o.stop] || { label: o.stop }).label + ')').join(', ') + (list.length > 8 ? ' i ' + (list.length - 8) + ' więcej' : '');
/** Po pobraniu / skopiowaniu: które zlecenia pominięto w pliku (zostaje na ekranie, nie tylko w dymku). */
function stoppedWarn(no, r) {
  if (!r.stopped || !r.stopped.length || S.withStopped === no) { S.skipNote = null; return; }
  hooks.batchChanged(no);   // otwarta paczka pokaże tę samą informację nad listą
  S.skipNote = { no, text: 'Paczka nr ' + no + ': w pliku pominięto ' + r.stopped.length + ' — ' + stoppedText(r.stopped) + '. ' }; S.rerender();
}
const partialWarn = t => { if (t.partial.length) flash('', 'Uwaga: ' + t.partial.length + ' pozycji to niepełne opakowania — sprawdź przeliczniki w Ustawieniach'); };
/** Statusy, z których wolno ustawić „Złożone SpeedMail” / „Przyjęte SpeedMail” / „Złożone OTK” (anulowanych i innych panel nie nadpisuje). */
export const smFrom = () => { const u = S.d.v.use; return u.open.concat(u.sm ? [u.sm] : []); };
/** Zakładka Paczki ustawia: co zrobić, gdy zmienił się status paczki (np. zapomnieć pobrane szczegóły). */
export const hooks = { batchChanged: () => {} };
/**
 * Status paczki „pobrane” / „przesłane” (sm:state; tylko w przód). Pobranie pliku zapisuje „pobrane” po cichu — tylko z prawem zmian
 * (podgląd bez prawa pobiera plik, ale statusu nie zmienia). → true, gdy status się zmienił.
 */
export async function batchState(no, state, quiet) {
  if (!canWrite(WRITE)) return false;
  if (isOffline()) { if (!quiet) { S.err = NO_NET; S.rerender(); } return false; }   // SpeedMail poza kolejką offline
  try {
    const r = await api('sm:state', { no, state });
    if (r && r.changed) { hooks.batchChanged(no); await reload('list', 'init'); }
    return !!(r && r.changed);
  } catch (e) { if (!quiet) { S.err = (e && e.message) || 'Nie udało się zapisać statusu paczki.'; S.rerender(); } return false; }
}
/** Pobranie pliku .xlsx paczki (nazwa: data + numer paczki). */
export async function downloadBatch(no) {
  try {
    const { t, r, marked } = await batchTable(no);
    saveBlob(buildXlsx({ sheetName: t.sheet, columns: t.columns, rows: t.rows }), t.file + '.xlsx', 'Pobrano plik dla SpeedMail: ' + t.file + '.xlsx');
    partialWarn(t); stoppedWarn(no, r);
    if (marked) await reload('list', 'init');
  } catch (e) { S.err = (e && e.message) || 'Nie udało się przygotować pliku.'; S.rerender(); if (e && e.code === 503) ensure('init', true); }   // 503 po przerwie bazy: pasek „Starsze paczki czekają”
}
export async function copyBatch(no) {
  try { const { t, r, marked } = await batchTable(no); copyToClipboard(tableTsv(t), tableHtml(t), 'Skopiowano tabelę paczki nr ' + no); partialWarn(t); stoppedWarn(no, r); if (marked) await reload('list', 'init'); } catch (e) { S.err = (e && e.message) || 'Nie udało się przygotować tabeli.'; S.rerender(); }
}
