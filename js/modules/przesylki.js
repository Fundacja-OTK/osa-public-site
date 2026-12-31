// Moduł „Przesyłki”: kolejka „Do nadania” per przewoźnik (InPost, DPD, DHL, Orlen Paczka, UPS — listy przez API; Furgonetka,
// Rohlig Suus, Poczta Polska — „Utwórz przesyłkę” / „Prześlij do bufora” formularzem panelu Selly, jak robi to Selly), przewoźnik i zakres
// jako przełączniki, pasek „Następny krok” (utwórz listy → pobierz etykiety → oznacz wysłane) z jedną akcją główną, parametry w „Więcej ▾”,
// filtry / strony / sortowanie w adresie oraz przypisanie sposobów dostawy (#/przesylki/ustawienia).
// Części: przesylkiStan.js (stan, przewoźnicy, krok dnia), przesylkiKolejka.js (tabela, filtry), przesylkiParametry.js (parametry listu),
// przesylkiWynik.js (tworzenie listów, wynik partii, etykiety, status), przesylkiReczne.js (formularz Selly), przesylkiFurgo.js (Furgonetka).
// Dane i zapisy: backend Cloudflare (shipping:meta, shipping:setMap, shipping:queue, shipping:create, shipping:label, shipping:manualForm,
// shipping:manualCreate, shipping:manualQuote, orders:meta, orders:setStatus) — moduł nie dodaje własnych żądań do Selly.
import { el, store, flash, cnt, isUnavailable, loadingBox, sellyLink, segmented } from '../core/ui.js?v=56c844f7';
import { listView } from '../core/listView.js?v=56c844f7';
import { api, ctx, canWriteSection } from '../core/client.js?v=56c844f7';
import { cachedRead } from '../core/cache.js?v=56c844f7';
import { registerListKeys } from '../core/shortcuts.js?v=56c844f7';
import { S, OTHER, MSG_UNAVAILABLE, MSG_UNVERIFIED, MONO, adminUrl, couriers, manuals, manualOf, shownManuals, shipReady, shipTwo, courierName, isCarrier, dayState, nextStep, noteSent } from './przesylkiStan.js?v=56c844f7';
import { SHIP_VIEWS, SIZES, DEF_SIZE, EXTRA, activeFilters, tabQs, queueParams, localPage, SHIP_SEARCH_IN, columns, barActions, buildFilters, syncControls, emptyInfo, checksCard } from './przesylkiKolejka.js?v=56c844f7';
import { paramsPanel, changedParams } from './przesylkiParametry.js?v=56c844f7';
import { startCreate, startStatus, downloadLabels } from './przesylkiWynik.js?v=56c844f7';
import { startManual, startInspect, manualNote } from './przesylkiReczne.js?v=56c844f7';
import { pickupCard, pickupBarNode, renderPickup, startProtocol, pickupCfg, deadlineCard } from './przesylkiProtokol.js?v=56c844f7';
import { deadlineFor, statusName } from './przesylkiStan.js?v=56c844f7';
import { readyRows } from './przesylkiKontrola.js?v=56c844f7';
import { sortByPickup } from './przesylkiZegar.js?v=56c844f7';
import { watchList, watchCard, RULE_TIP } from './przesylkiWDrodze.js?v=56c844f7';

function unavailableBox(extra) {
  return el('div', { class: 'card' }, el('div', { class: 'empty error' },
    el('p', null, el('strong', null, extra || MSG_UNAVAILABLE)),
    el('p', null, sellyLink('Otwórz przesyłki w panelu Selly ↗', adminUrl() + '?a=zamowienia', 'Otwiera panel administracyjny Selly w nowej karcie')),
    el('p', null, el('button', { type: 'button', class: 'secondary', onclick: () => { S.meta = null; mountRoute(); } }, 'Spróbuj ponownie'))));
}

async function ensureMeta() {
  if (S.meta) return true;
  if (S.metaLoading) return false;
  S.metaLoading = true; S.metaErr = null;
  // przewoźnicy i nazwy statusów równolegle (dawniej jedno po drugim); nazwy z pamięci karty, gdy przed chwilą była otwarta lista zamówień
  const names = S.ordMeta ? null : cachedRead('orders:meta', {}, { personal: true }).catch(() => null);
  try { S.meta = await api('shipping:meta'); } catch (e) { S.metaErr = e; }
  if (S.meta && names) S.ordMeta = await names;
  S.metaLoading = false;
  return !!S.meta;
}

// ─── Powłoka: przewoźnik jako przełącznik (linki), ustawienia obok ──────────
// Tytuł ekranu = nagłówek strony („Przesyłki — do nadania”); nad kolejką nie powtarzamy go — przewoźnika widać w przełączniku.

function build() {
  const u = S.ui;
  u.segs = el('nav', { class: 'seg ship-segs', id: 'shipSegs', 'aria-label': 'Przewoźnik' });
  u.setLink = el('a', { class: 'btn-quiet ship-setlink', id: 'shipSeg-ustawienia', href: '#/przesylki/ustawienia', 'aria-label': 'Ustawienia przewoźników', title: 'Ustawienia przewoźników: przypisz sposoby dostawy ze sklepu do przewoźników — od tego zależy, co trafia do kolejki' }, el('span', { 'aria-hidden': 'true' }, '⚙'), el('span', { class: 'ship-setlink-l' }, ' Ustawienia'));
  u.body = el('div', { class: 'ship-body' });
  S.root.append(el('div', { class: 'ship-wrap' }, el('div', { class: 'ship-navrow' }, u.segs, u.setLink), u.body));
}

function renderSegs() {
  const qs = tabQs(), withSt = !!(S.Q && (S.Q.status || S.Q.from || S.Q.to));
  const seg = (id, label, tip, n) => el('a', { class: 'ship-seg', id: 'shipSeg-' + id, href: '#/przesylki/' + id + (OTHER[id] ? '' : qs), 'aria-current': S.view === id ? 'page' : null, title: tip },
    MONO[id] ? el('span', { class: 'ship-ico', 'aria-hidden': 'true' }, MONO[id]) : null, el('span', { class: 'ship-seg-l' }, label),
    n != null ? el('span', { class: 'ord-n', title: cnt(n, 'zamówienie', 'zamówienia', 'zamówień') + ' bez etykiety (numeru przesyłki)' + (withSt ? ' w wybranych statusach / datach' : S.Q && S.Q.all ? ' we wszystkich statusach' : ' w statusach gotowych do nadania') + ' ze sposobem dostawy przypisanym do ' + label }, String(n)) : null);
  const tabs = [
    ...couriers().map(c => [c.key, seg(c.key, c.name, 'Kolejka do nadania przez ' + c.name + ' — listy przewozowe tworzysz stąd (przez integrację w Selly). Liczba = zamówienia bez etykiety.', S.counts[c.key])]),
    ...shownManuals().map(c => [c.key, seg(c.key, c.name, c.name + ': kolejka zamówień do nadania; przesyłkę tworzymy formularzem panelu Selly (jak przycisk w Selly — ten przewoźnik nie ma tego w API Selly)', S.counts[c.key])])];
  // zakładki wg najbliższego odbioru kuriera (tylko przewoźnicy z ustawioną godziną; reszta w dotychczasowej kolejności)
  const byKey = new Map(tabs);
  S.ui.segs.replaceChildren(
    ...sortByPickup(tabs.map(t => t[0]), pickupCfg(), Date.now()).map(k => byKey.get(k)),
    seg('fedex', 'FedEx', 'FedEx idzie przez magazyn SpeedMail — poza Selly'), watchSeg());
  S.ui.setLink.setAttribute('aria-current', S.view === 'ustawienia' ? 'page' : 'false');
}

/** Zakładka „W drodze” (tylko gdy backend ją zna — shipping:meta.watch; zapasowy backend nie ma dziennika przesyłek). */
function watchSeg() {
  if (!S.meta || S.meta.watch === undefined) return '';
  const n = S.meta.watch;
  return el('a', { class: 'ship-seg ship-seg-watch', id: 'shipSeg-w-drodze', href: '#/przesylki/w-drodze', 'aria-current': S.view === 'w-drodze' ? 'page' : null,
    title: 'Paczki nadane z panelu, które są w drodze dłużej niż próg z ustawień, a zamówienie nie ma statusu końcowego. ' + RULE_TIP },
  el('span', { class: 'ship-seg-l' }, 'W drodze'),
  n ? el('span', { class: 'ord-n warn', id: 'shipWatchN', title: cnt(n, 'paczka', 'paczki', 'paczek') + ' w drodze ponad próg z ustawień' }, String(n)) : null);
}
S.refreshSegs = () => renderSegs();

// ─── Pasek „Następny krok”: utwórz listy → pobierz etykiety → oznacz wysłane ───
// Stan dnia (co nadano dziś w tej przeglądarce) — przesylkiStan.js; jedna akcja główna, a gdy coś zaznaczono — akcja główna jest na dolnym pasku.

function renderStep() {
  const box = document.getElementById('shipStep'), key = S.view;
  if (!box || !isCarrier(key) || !S.lv) return;
  const m = manualOf(key), lv = S.lv, day = dayState(key, !!m), waiting = Number(S.counts[key]) || 0;
  if (S.meta && !(S.meta.deliveries || []).some(d => d.courier === key)) {   // brak przypisanych dostaw: nie pokazujemy kroków ani „Wszystko nadane”
    box.className = 'ship-next unconfigured';
    box.replaceChildren(el('div', { class: 'ship-next-row' }, el('p', { class: 'ship-next-txt', id: 'shipUnconf' }, 'Nie skonfigurowano — przypisz sposoby dostawy do ' + courierName(key) + ', żeby zamówienia trafiły do kolejki. '),
      el('div', { class: 'ship-next-act' }, el('a', { class: 'btn-secondary', href: '#/przesylki/ustawienia', title: 'Przypisz sposoby dostawy ze sklepu do przewoźników' }, 'Ustawienia przewoźników'))));
    return;
  }
  const cur = nextStep({ waiting, labels: day.labels, mark: day.mark });
  const selN = lv.selection.size, pageNoT = (lv.rows || []).filter(r => !r.tracking), good = readyRows(pageNoT), held = pageNoT.length - good.length;
  const steps = [
    ['create', m ? 'Utwórz przesyłki' : 'Utwórz listy', waiting ? waiting + ' czeka' : 'nic nie czeka', 'Zamówienia bez listu przewozowego w tej kolejce (liczba jak przy przewoźniku)'],
    m ? null : ['labels', 'Pobierz etykiety', day.labels.length ? day.labels.length + ' do pobrania' : '', 'Listy utworzone dziś w tej przeglądarce, których etykiety jeszcze nie pobrano'],
    ['mark', 'Oznacz wysłane', day.mark.length ? day.mark.length + ' do oznaczenia' : '', 'Nadane dziś zamówienia, którym nie zmieniono jeszcze statusu (np. na „Nadane”) — zmiana statusu w Selly'],
  ].filter(Boolean);
  const order = steps.map(s => s[0]);
  const state = k => (cur === k ? 'cur' : cur === 'done' || order.indexOf(k) < order.indexOf(cur) ? 'ok' : 'todo');
  const act = (label, tip, run, write) => el('button', { type: 'button', class: selN ? 'secondary' : 'primary', id: 'shipStepAct', title: tip, write: write || null, onclick: ev => run(ev.currentTarget) }, label);
  const skip = ids => el('button', { type: 'button', class: 'ghost', id: 'shipStepSkip', title: 'Usuń tę partię z paska kroków (nic nie zmienia w Selly ani w zamówieniach)', onclick: () => noteSent(key, ids) }, 'Pomiń');
  let text, actions = [];
  if (cur === 'labels') {
    text = 'Dziś utworzono listy — pobierz etykiety (' + day.labels.length + ') i naklej je na paczki.';
    actions = [skip(day.labels), act('Pobierz etykiety (' + day.labels.length + ')', 'Pobierz etykiety PDF list utworzonych dziś (kilka — jeden PDF; gdy się nie da połączyć, archiwum ZIP)', b => downloadLabels(day.labels.map(id => ({ id })), b))];
  } else if (cur === 'mark') {
    text = m ? 'Przesyłki utworzone. Po oddaniu paczek oznacz zamówienia jako wysłane (zmiana statusu w Selly).' : 'Etykiety pobrane. Po oddaniu paczek kurierowi oznacz zamówienia jako wysłane (zmiana statusu w Selly).';
    actions = [protocolBtn(key), skip(day.mark), act('Oznacz wysłane (' + day.mark.length + ')…', 'Zmień status nadanych dziś zamówień (np. na „Nadane”) — najpierw wybierzesz status', () => startStatus(day.mark, 'Oznaczyć ' + cnt(day.mark.length, 'zamówienie', 'zamówienia', 'zamówień') + ' jako wysłane?'), ['przesylki', 'zamowienia'])];
  } else if (cur === 'create') {
    const what = m ? 'przesyłki' : 'listy przewozowe';
    if (selN) text = 'Zaznaczono ' + selN + ' — „Utwórz ' + what + '” jest na dole, na pasku zaznaczonych.';
    else if (!pageNoT.length) text = 'Na tej stronie nie ma zamówień bez listu — zmień filtry albo stronę.';
    else if (m && shipTwo(key)) text = courierName(key) + ': każdą przesyłkę tworzysz w wierszu („Utwórz przesyłkę”) — z wyceną i wyborem oferty.';
    else if (m && !shipReady(key, 'create')) text = MSG_UNVERIFIED;
    else if (!good.length) text = 'Zamówienia na tej stronie wymagają decyzji (np. nieopłacone, już wysłane albo z ostrzeżeniem ⚠). Zaznacz właściwe — przed utworzeniem pokażemy powody.';
    else {
      text = 'Zaznacz zamówienia i utwórz ' + what + ' na dole — albo od razu dla gotowych na tej stronie (najpierw potwierdzenie). Potem pobierzesz etykiety.' + (held ? ' Pomijamy ' + held + ' — powody zobaczysz w oknie potwierdzenia.' : '');
      actions = [act('Utwórz ' + what + ' (' + good.length + ')…', 'Dla gotowych zamówień bez listu na tej stronie (' + good.length + ') — pokażemy podsumowanie do potwierdzenia; może to naliczyć opłaty u przewoźnika',
        () => (m ? startManual(pageNoT, 'create') : startCreate(pageNoT)), 'przesylki')];
    }
  } else {
    text = 'Wszystko nadane — nic nie czeka na list przewozowy.' + (day.made ? ' Dziś nadano stąd: ' + day.made + '.' : '');
    if (day.made) actions = [protocolBtn(key)];
  }
  actions = actions.filter(Boolean);
  if (S.ui.dlg && S.ui.dlg.childElementCount && actions.length) { actions = []; text += ' (najpierw dokończ otwarte okno poniżej)'; }
  box.className = 'ship-next' + (cur === 'done' ? ' done' : '');
  box.replaceChildren(
    el('ol', { class: 'ship-steps', 'aria-label': 'Kroki nadawania' }, steps.map(([k, label, n, tip], i) => el('li', { class: 'ship-step ' + state(k), title: label + (n ? ' (' + n + ')' : '') + ' — ' + tip, 'aria-current': state(k) === 'cur' ? 'step' : null },
      el('span', { class: 'ship-step-n', 'aria-hidden': 'true' }, state(k) === 'ok' ? '✓' : String(i + 1)), el('span', { class: 'ship-step-l' }, label), n ? el('span', { class: 'ship-step-c' }, n) : null))),
    el('div', { class: 'ship-next-row' }, el('p', { class: 'ship-next-txt' }, text), actions.length ? el('div', { class: 'ship-next-act' }, actions) : null));
}
S.refreshStep = () => renderStep();

/** „Protokół nadania…” (drugorzędny): tylko gdy backend zwraca godziny odbioru (shipping:meta.pickup) — zapasowy backend nie ma dziennika przesyłek. */
function protocolBtn(key) {
  if (!S.meta || S.meta.pickup === undefined) return null;
  return el('button', { type: 'button', class: 'secondary', id: 'shipProtoBtn', title: 'Wydruk protokołu nadania dla kuriera: paczki utworzone w panelu w wybranym dniu (numery zamówień i listów), z polami na podpis',
    onclick: () => startProtocol(key) }, 'Protokół nadania…');
}

// ─── „Więcej ▾”: parametry listu przewozowego (przewoźnicy z API) ────────────

function moreButton(key, box) {
  const badge = el('span', { class: 'ord-n', hidden: true });
  const btn = el('button', { type: 'button', class: 'secondary', id: 'shipMoreBtn', 'aria-expanded': 'false', 'aria-controls': 'shipParamsBox',
    title: 'Parametry listu przewozowego ' + courierName(key) + ': usługa, gabaryt, sposób nadania. Domyślnie panel nic nie zmienia — obowiązują ustawienia integracji w Selly.',
    onclick: () => { const open = box.hidden; box.hidden = !open; btn.setAttribute('aria-expanded', String(open)); } }, 'Więcej ▾', badge);
  btn.setBadge = n => { badge.hidden = !n; badge.textContent = String(n || ''); badge.title = n ? 'Zmienione parametry: ' + n + ' (różnią się od ustawień integracji w Selly)' : ''; };
  btn.setBadge(changedParams(key));
  return btn;
}

// ─── Kolejka jednego przewoźnika ────────────────────────────────────────────

/** Lista kolejki jednego przewoźnika (wspólny core/listView.js; adres `#/przesylki/<przewoźnik>?…`). Budowana raz, potem tylko `mount(query)`. */
function lvFor(key) {
  if (S.lvs[key]) return S.lvs[key];
  const name = courierName(key), m = manualOf(key);
  const dlg = el('div', { id: 'shipDlg' }), hint = el('div', { id: 'shipScopeHint' }), note = el('div', { id: 'shipNote' });
  const step = el('section', { id: 'shipStep', class: 'ship-next', 'aria-label': 'Następny krok' });
  new MutationObserver(() => renderStep()).observe(dlg, { childList: true });   // otwarte okno ma własne akcje — pasek kroku wtedy bez przycisków
  const pBox = m ? null : el('div', { id: 'shipParamsBox', class: 'ship-params-box', hidden: true });
  const more = m ? null : moreButton(key, pBox);
  if (pBox) pBox.append(paramsPanel(key, n => more.setBadge(n)));
  const { f, nodes } = buildFilters(key, patch => lv.set(patch));
  const lv = listView({
    id: 'ship', route: '/przesylki/' + key, storeKey: 'przesylki',
    intro: [m ? el('div', { class: 'notice info', id: 'shipManualNote', role: 'note' }, manualNote(key, name),
      m.native ? [' ', el('a', { href: '#/' + m.native, title: 'Podgląd listy przesyłek ' + name + ' z Selly w panelu' }, 'Podgląd przesyłek ' + name + ' →')] : null) : null].filter(Boolean),
    columns: columns(key), defaultSort: { key: 'date', dir: 'asc' }, sizes: SIZES, defaultSize: DEF_SIZE,
    memQ: true,   // fraza (dane osób) tylko w pamięci karty, nie w adresie — docs/list-view.md
    search: { fields: SHIP_SEARCH_IN, placeholder: 'Szukaj: numer, nazwisko, miasto, paczkomat, nr przesyłki', label: 'Szukaj w kolejce',
      tip: 'Szuka w numerze zamówienia, imieniu i nazwisku odbiorcy, firmie, mieście, kodzie pocztowym, paczkomacie, numerze przesyłki i sposobie dostawy' },
    views: { storeKey: 'osa-ship-views-' + key, dropQ: true, example: 'np. Rano — InPost', presets: SHIP_VIEWS },
    extra: EXTRA, panelActive: activeFilters, panelNodes: nodes, filterSheet: true,
    filtersTip: 'Pokaż lub ukryj filtry: etykieta, status, data, wartość, sposób dostawy' + (key === 'inpost' ? ', nieprawidłowy paczkomat' : '') + '. Liczba w nawiasie = aktywne filtry. Wybór jest zapamiętywany.',
    actions: [scopeSwitch(name), more, el('button', { type: 'button', class: 'secondary', id: 'shipReload', title: 'Wczytaj kolejkę ponownie (z kopii zamówień panelu — bez zapytań do Selly)', onclick: () => lv.reload() }, '↻ Odśwież')].filter(Boolean),
    top: [pickupBarNode(), step, pBox, hint, note, dlg].filter(Boolean),
    noun: ['zamówienie', 'zamówienia', 'zamówień'], loadingText: 'Pobieram zamówienia do nadania…',
    get empty() { return emptyInfo(key).text; }, get emptyHint() { return emptyInfo(key).hint; }, emptyAction: () => emptyInfo(key).action,
    get emptyFiltered() { return S.ready ? 'Brak pasujących zamówień wśród gotowych do nadania.' : 'Brak zamówień pasujących do wyszukiwania i filtrów.'; },
    get emptyFilteredHint() { return S.ready ? 'Zamówienie może mieć inny status albo być starsze — włącz „Wszystkie statusy” w Filtrach.' : null; },
    errorBox: (e, retry) => el('div', { class: 'empty error' }, isUnavailable(e) ? MSG_UNAVAILABLE : (e.message || 'Nie udało się pobrać kolejki.'),
      el('div', null, el('button', { type: 'button', class: 'secondary', id: 'shipRetry', onclick: retry }, 'Spróbuj ponownie'))),
    load: async st => {
      if (st.dl === 'risk') { const d = deadlineFor(key); if (!d || d.level === 'ok') return { rows: [], total: 0 }; }   // „Zagrożone terminem”: status jest wspólny dla przewoźnika — bez zapytania, gdy nic nie zagraża
      const r = await api('shipping:queue', queueParams(st, key, st.q ? lv.searchIn() : null));
      S.note = r.note || (r.warnCapped ? 'Filtr „Z ostrzeżeniami” sprawdził 500 najstarszych zamówień kolejki — zawęź datę lub status, aby zobaczyć resztę.' : ''); if (Array.isArray(r.countsDrift)) S.drift = r.countsDrift; S.scope = r.scope || ''; S.mapped = r.mapped;
      S.ready = r.ready || null;
      let rows, total;
      if (r.total == null) {   // zapas / starszy backend: cała kolejka naraz
        const v = localPage(r.rows || [], st, lv.searchIn());
        rows = v.rows; total = v.total; S.counts[key] = v.waiting;
      } else {
        rows = r.rows || []; total = Number(r.total) || 0;
        if (r.counts) Object.assign(S.counts, r.counts);
      }
      for (const x of rows) { if (!x.statusName) x.statusName = statusName(x.statusId); S.numOf.set(String(x.id), x.number || x.id); if (lv.selection.has(String(x.id))) lv.selection.set(String(x.id), x); }
      return { rows, total };
    },
    onSync: st => { S.Q = st; syncControls(f, st, key); syncScope(); },
    onData: d => { renderSegs(); syncNote(); syncScope(); renderStep(); renderPickup(); openPendingCreate(key, d); },
    select: { noun: ['zamówienie', 'zamówienia', 'zamówień'], label: r => 'zamówienie ' + (r.number || r.id), actions: rows => { queueMicrotask(renderStep); return barActions(key, rows); } },
  });
  lv.node.id = 'shipCard';
  lv.ship = { dlg };
  S.lvs[key] = lv;
  return lv;
}
/**
 * Okno tworzenia przesyłki dla zamówienia wskazanego w adresie (?create=<id>, z karty zamówienia): tylko gdy jest w wczytanej kolejce tego przewoźnika
 * i nie ma jeszcze numeru przesyłki; przewoźnik bez API — gdy formularz jest potwierdzony; inaczej zostaje sama kolejka z wyszukanym zamówieniem.
 */
function openPendingCreate(key, d) {
  const p = S.pendingCreate;
  if (!p || p.view !== key || S.view !== key) return;
  S.pendingCreate = null;
  const r = ((d && d.rows) || []).find(x => String(x.id) === p.id);
  if (!r || r.tracking || !canWriteSection('przesylki')) return;
  if (manualOf(key)) { if (shipReady(key, 'create')) startManual([r], 'create'); }
  else startCreate([r]);
}
const driftText = () => (S.drift || []).length ? 'Liczniki zakładek były nieaktualne i zostały poprawione: ' + S.drift.map(d => courierName(d.courier) + ' ' + d.shown + ' → ' + d.actual).join(', ') + '. Odśwież widok, jeśli coś się nie zgadza.' : '';
const syncNote = () => { const n = document.getElementById('shipNote'); if (n) n.replaceChildren(S.note ? el('div', { class: 'notice warn', role: 'status' }, S.note) : '', driftText() ? el('div', { class: 'notice info', role: 'status', id: 'shipDrift', title: 'Kontrola liczników: zakładki pokazywały inną liczbę niż świeży odczyt kopii zamówień' }, driftText()) : ''); };

// ─── Zakres kolejki: przypisane do przewoźnika / wszystkie (jak w Selly) ───────
function scopeSwitch(name) {
  return segmented({ id: 'shipScope', label: 'Które zamówienia pokazać', key: 'scope', cls: 'ship-scope', value: '',
    options: [['mapped', 'Tylko przypisane', 'Tylko zamówienia ze sposobem dostawy przypisanym do ' + name + ' w „Ustawieniach przewoźników”'],
      ['all', 'Wszystkie', 'Wszystkie zamówienia, jak na ekranie przewoźnika w Selly — każde można nadać przez ' + name]],
    onChange: v => S.lv.set({ scope: v }) });
}
/** Jedno zdanie nad listą: jaki zakres statusów widać. Domyślny — krótki opis (szczegóły w tooltipie); „wszystkie statusy” — uwaga z powrotem. */
function scopeLine() {
  const Q = S.Q || {}, r = S.ready;
  if (Q.label && Q.label !== 'none') return '';
  if (Q.all && !Q.status) return el('div', { class: 'notice info', role: 'note', id: 'shipAllNote' }, 'Widać wszystkie statusy, także zamówienia anulowane, nieopłacone i zrealizowane. ',
    el('a', { href: '#/przesylki/' + S.view, title: 'Domyślny zakres kolejki — jak kafel „Do nadania” na Pulpicie' }, 'Pokaż tylko gotowe do nadania'));
  if (!r || Q.status) return '';
  if (!(r.statusIds || []).length) return el('div', { class: 'notice warn', role: 'note', id: 'shipReadyNote' }, 'Nie rozpoznano statusów gotowych do nadania, dlatego kolejka jest pusta. Wybierz status w Filtrach.');
  return el('p', { class: 'muted small', id: 'shipReadyNote' }, el('span', { class: 'tip', title: 'Statusy: ' + (r.statusNames || []).join(', ') + '. Bez anulowanych, nieopłaconych, zrealizowanych i przekazanych do SpeedMail — tak samo liczy kafel „Do nadania” na Pulpicie. Inne statusy: Filtry → „Wszystkie statusy”.' },
    'Zamówienia gotowe do nadania' + (r.from && !Q.from && !Q.to ? ' z ostatnich 60 dni' : '')));
}
function syncScope() {
  const sc = S.scope || (S.Q && S.Q.scope) || 'mapped';
  const seg = document.getElementById('shipScope');
  if (seg && seg.set) seg.set(sc);
  const hint = document.getElementById('shipScopeHint');
  if (hint) hint.replaceChildren(scopeLine(), S.mapped === 0 && manualOf(S.view) ? el('div', { class: 'notice info', role: 'note', id: 'shipScopeNote' },
    'Żaden sposób dostawy nie jest przypisany do ' + courierName(S.view) + ' — pokazujemy wszystkie zamówienia (jak w Selly). ',
    el('a', { href: '#/przesylki/ustawienia', title: 'Przypisz sposoby dostawy do przewoźników — wtedy „Przypisane” pokaże kolejkę tego przewoźnika' }, 'Ustawienia przewoźników →')) : '');
}

// ─── Ustawienia przewoźników ────────────────────────────────────────────────

// Wzorzec ustawień raportu: najpierw jedno pytanie („Co jeszcze nie ma przewoźnika?” — to wymaga działania), potem przewoźnicy jako zwijane grupy
// z listą ich sposobów dostawy (przegląd „co gdzie trafia” bez długiej tabeli). Zmiana wyboru nie przerysowuje ekranu — wiersz dostaje znacznik,
// a stopka liczy niezapisane zmiany. Zapis jednym przyciskiem (shipping:setMap — tylko zmienione przypisania).
function renderSettings(msg) {
  const dels = (S.meta && S.meta.deliveries) || [];
  const orig = new Map(dels.map(d => [String(d.id), d.courier || '']));
  const selects = new Map();
  const res = el('span', { class: 'muted small', id: 'shipMapRes', role: 'status' }, msg || '');
  const pending = el('span', { class: 'ship-map-pending', id: 'shipMapPending', role: 'status' });
  const changedIds = () => [...selects].filter(([id, sel]) => sel.value !== orig.get(id)).map(([id]) => id);
  const updPending = () => {
    const ch = new Set(changedIds());
    for (const [id, sel] of selects) sel.closest('.ship-map-row').classList.toggle('chg', ch.has(id));
    pending.textContent = ch.size ? 'Niezapisane zmiany: ' + ch.size : '';
    if (ch.size) res.textContent = '';
  };
  const row = d => {
    const sel = el('select', { id: 'shipMap-' + d.id, 'aria-label': 'Przewoźnik dla: ' + d.name, title: 'Przewoźnik, którego listy przewozowe dotyczą zamówień z tym sposobem dostawy', onchange: updPending },
      el('option', { value: '' }, '— bez przewoźnika —'),
      el('optgroup', { label: 'Listy przewozowe z panelu' }, couriers().map(c => el('option', { value: c.key }, c.name))),
      el('optgroup', { label: 'Przesyłki tworzone formularzem Selly' }, shownManuals().map(c => el('option', { value: c.key }, c.name))));
    sel.value = d.courier || ''; selects.set(String(d.id), sel);
    const src = d.courier ? (d.manual ? el('span', { class: 'ship-map-src tip', title: 'Przypisane ręcznie (w tych ustawieniach)' }, 'ręcznie') : el('span', { class: 'ship-map-src tip', title: 'Przewoźnik rozpoznany po nazwie sposobu dostawy — możesz to zmienić' }, 'wg nazwy')) : null;
    return el('div', { class: 'ship-map-row', 'data-id': String(d.id) }, el('label', { class: 'ship-map-name', for: 'shipMap-' + d.id }, d.name, src), sel,
      el('span', { class: 'ship-map-chg', title: 'Zmienione — zapisz przyciskiem „Zapisz przypisania” na dole' }, 'zmienione'));
  };
  const free = dels.filter(d => !d.courier);
  const groups = [...couriers(), ...manuals()].map(c => ({ c, rows: dels.filter(d => d.courier === c.key) })).filter(g => g.rows.length);
  const short = (names, n) => names.slice(0, n).join(', ') + (names.length > n ? ' i ' + (names.length - n) + ' więcej' : '');
  const save = el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipMapSave', title: 'Zapisuje zmiany przypisań — od razu wpływają na kolejki przewoźników', onclick: async () => {
    const map = {};
    for (const id of changedIds()) map[id] = selects.get(id).value;
    if (!Object.keys(map).length) { res.textContent = 'Brak zmian do zapisania.'; return; }
    save.disabled = true; res.textContent = 'Zapisuję…';
    try { await api('shipping:setMap', { map }); S.meta = null; S.sel.clear(); await ensureMeta(); flash('', 'Zapisano przypisania przewoźników'); renderSegs(); renderSettings('Zapisano (' + Object.keys(map).length + ').'); }
    catch (e) { res.textContent = 'Nie udało się zapisać: ' + (e.message || 'błąd') + ' — spróbuj ponownie.'; save.disabled = false; }
  } }, 'Zapisz przypisania');
  S.ui.body.replaceChildren(el('div', { class: 'card', id: 'shipMapCard' },
    el('div', { class: 'card-head' }, el('h2', null, 'Ustawienia przewoźników'), el('div', { class: 'sub' }, 'Którym przewoźnikiem wysyłasz zamówienia z danym sposobem dostawy — od tego zależy, co trafia do kolejki przewoźnika.')),
    !dels.length ? el('div', { class: 'empty' }, 'Sklep nie ma jeszcze skonfigurowanych sposobów dostawy.') : el('div', { id: 'shipMapTable', class: 'ship-map' },
      el('section', { class: 'ship-map-q', id: 'shipMapFree' },
        el('h3', { class: 'ship-map-qh tip', title: 'Zamówienia z tymi sposobami dostawy nie trafiają do kolejki żadnego przewoźnika (widać je tylko w widoku „Wszystkie (jak w Selly)”)' },
          free.length ? 'Bez przewoźnika (' + free.length + ')' : 'Bez przewoźnika'),
        free.length ? [el('p', { class: 'ship-hint' }, 'Wybierz przewoźnika albo zostaw „bez przewoźnika” (np. odbiór osobisty).'), ...free.map(row)]
          : el('p', { class: 'ship-hint', id: 'shipMapAllSet' }, 'Każdy sposób dostawy ma przewoźnika. Zmienić przypisanie możesz niżej, w grupie przewoźnika.')),
      groups.length ? el('section', { class: 'ship-map-q', id: 'shipMapGroups' },
        el('h3', { class: 'ship-map-qh tip', title: 'Rozwiń przewoźnika, aby zobaczyć lub zmienić jego sposoby dostawy' }, 'Przypisane do przewoźników'),
        groups.map(({ c, rows }) => el('details', { class: 'fold ship-map-grp', id: 'shipMapGrp-' + c.key },
          el('summary', { title: 'Sposoby dostawy, których zamówienia trafiają do kolejki ' + c.name },
            MONO[c.key] ? el('span', { class: 'ship-ico', 'aria-hidden': 'true' }, MONO[c.key]) : null, ' ', el('span', null, c.name),
            el('span', { class: 'sum' }, ' — ' + cnt(rows.length, 'sposób dostawy', 'sposoby dostawy', 'sposobów dostawy') + ': ' + short(rows.map(d => d.name), 3))),
          rows.map(row)))) : null),
    el('div', { class: 'ord-actions' }, save, pending, res)),
    S.meta && S.meta.pickup !== undefined ? pickupCard() : null,
    S.meta && S.meta.deadline !== undefined ? deadlineCard() : null,
    S.meta && S.meta.watch !== undefined ? watchCard() : null,
    S.meta && Array.isArray(S.meta.checks) ? checksCard(S.meta.checks, rules => { if (Array.isArray(rules)) S.meta.checks = rules; }) : null);
}

function renderOther(key) {
  const o = OTHER[key], href = o.external ? adminUrl() + o.query : o.href;
  S.ui.body.replaceChildren(el('div', { class: 'card', id: 'shipOther' },
    el('div', { class: 'card-head' }, el('h2', null, o.title)),
    el('p', null, o.text),
    o.external ? sellyLink(o.link, href, o.tip) : el('a', { href, class: 'btn-link', title: o.tip }, o.link),
    o.more ? [' ', el('a', { href: o.more.href, class: 'btn-link', id: 'shipOtherMore', title: o.more.tip }, o.more.link)] : null));
}

// ─── Trasa ──────────────────────────────────────────────────────────────────

async function mountRoute() {
  const my = ++S.routeSeq, u = S.ui;
  if (!S.meta) {
    u.body.replaceChildren(el('div', { class: 'card' }, loadingBox('Wczytuję przesyłki…')));
    await ensureMeta();
    if (my !== S.routeSeq) return;
    if (!S.meta) { u.body.replaceChildren(unavailableBox(S.metaErr && !isUnavailable(S.metaErr) ? 'Nie udało się otworzyć przesyłek: ' + S.metaErr.message : MSG_UNAVAILABLE)); return; }
  }
  const part = S.route;
  const watch = part === 'w-drodze' && S.meta.watch !== undefined;
  const view = part === 'ustawienia' || OTHER[part] || watch ? part : isCarrier(part) ? part : (isCarrier(store('osa-ship-courier')) ? store('osa-ship-courier') : 'inpost');
  if (view !== S.view) { if (S.lv) { S.lv.selection.clear(); S.lv.stop(); } if (S.wlv) S.wlv.stop(); S.lockers.clear(); S.note = ''; S.drift = null; }
  S.view = view;
  if (isCarrier(view)) store('osa-ship-courier', view);
  renderSegs();
  if (view === 'ustawienia') { if (S.lv) S.lv.stop(); renderSettings(); return; }
  if (OTHER[view]) { if (S.lv) S.lv.stop(); renderOther(view); return; }
  if (view === 'w-drodze') {
    const w = watchList();
    if (!w.node.isConnected) S.ui.body.replaceChildren(w.node);
    w.mount(S.routeQuery);
    return;
  }
  // Ten sam przewoźnik, inne filtry / strona: lista tylko czyta nowy adres (wyszukiwarka nie traci fokusu)
  const lv = lvFor(view);
  S.lv = lv; S.sel = lv.selection; S.ui.dlg = lv.ship.dlg;
  if (!lv.node.isConnected) S.ui.body.replaceChildren(lv.node);
  registerListKeys({ screen: 'przesylki', table: 'shipTable', select: true, extra: [{ keys: ['r'], label: 'R', desc: 'Odśwież kolejkę', id: 'shipReload' },
    { keys: ['u'], label: 'U', desc: 'Utwórz listy przewozowe dla zaznaczonych (otwiera potwierdzenie)', id: 'shipCreate' }, { keys: ['l'], label: 'L', desc: 'Pobierz etykiety (po utworzeniu listów)', id: 'shipLabels' }] });
  // jednorazowo z karty zamówienia („Utwórz list przewozowy”): ?create=<id zamówienia> — po wczytaniu kolejki otwiera okno tworzenia tego zamówienia
  const cq = S.routeQuery && S.routeQuery.get ? String(S.routeQuery.get('create') || '') : '';
  S.pendingCreate = /^\d{1,12}$/.test(cq) ? { view, id: cq } : null;
  lv.mount(S.routeQuery);
  if (S.pendingCreate && lv.rows && lv.rows.length) openPendingCreate(view, { rows: lv.rows });   // dane z pamięci podręcznej — już wczytane
  const insp = lv.state.inspect;
  if (insp && manualOf(view) && manualOf(view).inspect && ctx.boot && ctx.boot.isAdmin) { lv.state.inspect = ''; startInspect({ id: insp }); }
}

S.remount = () => mountRoute();

export default {
  id: 'przesylki',
  title: 'Przesyłki',
  routes: ['', '<kurier>', 'ustawienia', 'w-drodze'],
  mount(el0, params) {
    if (!S.root) { S.root = el0; build(); }
    S.route = (params && params.parts && params.parts[0]) || '';
    S.routeQuery = params && params.query;
    if (!S.clockTimer) S.clockTimer = setInterval(() => { renderPickup(); if (S.meta) renderSegs(); }, 30000);   // zegar odbioru: odliczanie co 30 s
    mountRoute();
  },
  unmount() { S.seq++; S.routeSeq++; clearInterval(S.clockTimer); S.clockTimer = null; if (S.lv) S.lv.stop(); if (S.wlv) S.wlv.stop(); },
};
