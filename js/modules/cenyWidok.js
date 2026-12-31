// Kalkulator cen produktu (zakładka „Ceny” karty produktu i #/ustalanie-cen/<id>) — ten sam przepływ i słownictwo co otk-price-helper:
// Na górze jedna linia stanu „Okresy: Selly (detal) + panel (hurt) — najbliższa zmiana DD.MM” (periodLine); znaczki pod cenami — jeden system (cenyFormat.js MARKS).
// 1 Produkt (koszt, liczba, cena maksymalna) → 2 Wynik (koszt jednostkowy, cena minimalna, bazowa, narzut, marża + komunikaty) → 3 Cennik
// (macierz pakiet × klient × typ miesiąca, modules/cenyCennik.js) → 4 Selly: jedno zdanie „co trafi do sklepu”, uwagi tylko gdy dotyczą, reszta w zwijanych
// sekcjach (teraz → po zapisie, czego zapis nie zmienia, grupa rabatowa, zmiana cen wg kalendarza; stan w localStorage) → „Dla zaawansowanych”: wszystkie
// kombinacje i „Skąd ta cena?” w zakładkach. Nagłówek: profil, cofnij / ponów, „Widok ▾” (prezentacja), „Więcej ▾” (pobranie cennika, ustawienia — cenyUstawienia.js).
// Rdzeń liczenia: lib/priceCore.js (port 1:1). Serwer rozstrzyga: Worker sam przelicza cennik z profilu w D1 i odrzuca zapis przy rozbieżności.
// Klawiatura: strzałki po macierzy, Enter / F2 wpisanie ceny, Esc, Delete, Ctrl+Z / Ctrl+Y (cofnij / ponów zmiany cen i pól; w polu tekstowym działa cofanie pola).
import { PRICE as P, PRICE_SELLY as PS } from '../lib/priceCore.js?v=e1beff35';
import { showWhenDirty } from '../core/dirty.js?v=e1beff35';
import { T } from './cenyTeksty.js?v=e1beff35';
import { el, flash, segmented, toggleSwitch, menuButton, placePop, downloadXlsx, downloadCsv, tableMatrix, loadingBox } from '../core/ui.js?v=e1beff35';
import { confirmDialog } from '../core/confirm.js?v=e1beff35';
import { api, ctx, canWriteSection } from '../core/client.js?v=e1beff35';
import { addLeaveGuard } from '../core/router.js?v=e1beff35';
import { shortcuts, isTyping } from '../core/shortcuts.js?v=e1beff35';
import { createHistory } from './cenyHistoria.js?v=e1beff35';
import { isScrubbing, scrubId, scrubField } from './cenyScrub.js?v=e1beff35';
import { R, zl, zlRat, pct, bpPct, t, parseError, monthLabel, customerLabel, qtyLabel, stepHeader, badge, delta, tipSpan } from './cenyFormat.js?v=e1beff35';
import { autoSwitchBlock, AUTO_STATE, autoKey, autoText, plDate } from './cenyAuto.js?v=e1beff35';
import { compatLine, compatSync } from './cenyZgodnosc.js?v=e1beff35';
import { priceMatrix, amountMatrix, priceTable, breakdownDrawer, stepsTable, detailsTools, editablePrice, COLUMNS, cenLabel } from './cenyCennik.js?v=e1beff35';

const newOp = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op' + Math.random().toString(36).slice(2) + Date.now().toString(36));
const PREFS = 'osa-ceny-widok';
const FOLDS = ['diff', 'not', 'group', 'selly', 'auto', 'more'];   // sekcje kroku 4: tabela „teraz → po zapisie” (diff) domyślnie rozwinięta (zapis widoku sprzed przebudowy, bez „more”, nie zwija jej), reszta zwinięta; stan w tej przeglądarce
const APIWARN = 'osa-ceny-apiwarn';
/** Ostrzeżenie „automat działa na API Selly” w oknie zapisu: odczyt / zapis flagi „nie pokazuj ponownie” (localStorage; bez pamięci w trybie prywatnym). */
function apiWarnHidden(set) {
  try { if (set === undefined) return localStorage.getItem(APIWARN) === '1'; if (set) localStorage.setItem(APIWARN, '1'); else localStorage.removeItem(APIWARN); } catch (e) { /* tryb prywatny */ }
  return false;
}
function loadPrefs() { try { const p = JSON.parse(localStorage.getItem(PREFS) || '{}'); return p && typeof p === 'object' ? p : {}; } catch (e) { return {}; } }
function savePrefs(S) { try { localStorage.setItem(PREFS, JSON.stringify({ view: S.view, gross: S.gross, details: S.details, individual: S.individual, folds: S.folds, proTab: S.proTab })); } catch (e) { /* tryb prywatny — bez pamięci widoku */ } }
const countOverrides = PS.countOverrides;   // po przeliczeniu w S.overrides zostają tylko nadpisania, które coś zmieniają (PS.effectiveOverrides)
const KEEP_TIP = 'Zapamiętuje kalkulację w bazie panelu (nie w Selly): koszt, liczbę sztuk, cenę maks., ręczne zmiany cen i konfigurację. Widoczna dla całego zespołu; jedna na produkt — kolejny zapis nadpisuje poprzedni. Cen w Selly nie zmienia.';
const INPUT_ID = { 'input.costGr': 'cwIn_cost', 'input.qty': 'cwIn_qty', 'input.maxPriceGr': 'cwIn_max' };

// ─── Strażnik wyjścia: niezapisana kalkulacja ───────────────────────────────
let active = null;   // { root, dirty() } aktualnie pokazanego widoku (usunięty z dokumentu = nieaktywny)
addLeaveGuard(() => (active && active.root.isConnected && !active.root.closest('[hidden]') && active.root.getClientRects().length > 0 && active.dirty() ? 'Kalkulacja cen ma niezapisane zmiany. Opuścić ją i je odrzucić?' : null));

// ─── Skróty kalkulatora (warstwa rejestru core/shortcuts.js — działa w karcie produktu i w #/ustalanie-cen/<id>, widać ją w „?”) ───
// U ustawienia cennika (otwórz / wróć) · Esc z ustawień do kalkulatora · Ctrl+S zapis (ceny w Selly / ustawienia) ·
// Ctrl+Z / Ctrl+Y cofnij / ponów (obsługa w onDocKey widoku — rejestr przepuszcza Ctrl+Z/Y przeglądarce, wpisy są tu dla pomocy „?”).
const shownView = () => !!(active && active.keys && active.keys.ready() && active.root.isConnected && !active.root.closest('[hidden]') && active.root.getClientRects().length > 0);
const noModal = () => !document.querySelector('[aria-modal="true"], .cf-overlay');
const onTab = tab => () => shownView() && active.keys.tab() === tab;
if (typeof document !== 'undefined') shortcuts.layer('ceny', 'Kalkulator cen', [
  { keys: ['u'], label: 'U', desc: 'Ustawienia cennika — otwórz; drugi raz wraca do kalkulatora', when: shownView, run: () => noModal() && active.keys.toggleSettings(), tip: '#cwOpenSettings, #cwBack' },
  { keys: ['escape'], label: 'Esc', desc: 'Z ustawień cennika wróć do kalkulatora', when: onTab('settings'), run: () => noModal() && active.keys.toggleSettings() },
  { keys: ['ctrl+s'], label: 'Ctrl S', desc: 'Zapisz: w kalkulatorze „Zapisz ceny w Selly” (okno tylko przy ryzykownej cenie), w ustawieniach „Zapisz ustawienia”', when: shownView, run: () => noModal() && active.keys.save(), tip: '#cwSave, #cuSave' },
  { keys: ['ctrl+z'], label: 'Ctrl Z', desc: 'Cofnij ostatnią zmianę ceny albo pola (w polu tekstowym cofa jego tekst)', when: onTab('calc'), run: () => false },
  { keys: ['ctrl+y'], label: 'Ctrl Y / Ctrl Shift Z', desc: 'Ponów cofniętą zmianę', when: onTab('calc'), run: () => false },
]);

/**
 * Montuje widok w `host`. o: { standalone?: bool, onName?(nazwa), onSellySaved?() }.
 * Zwraca { root, dirty(), stop() }.
 */
export function mountPriceView(host, id, o = {}) {
  const pf = loadPrefs();
  const S = { data: null, cost: '', qty: '', max: '', overrides: { rows: {} }, amounts: {}, flexible: false, packages: null, pkgNote: '', profileId: '',
    month: '', view: ['price', 'amount', 'percent'].includes(pf.view) ? pf.view : 'price', gross: !!pf.gross, details: !!pf.details, individual: !!pf.individual, tab: 'calc',
    res: null, cfg: null, sel: '', editing: '', editorMode: 'unit', editorNotes: [], cellNote: '', epNote: null, cleared: 0, saved: '', lastResult: null, op: null,
    amountsOpen: false, tblMonth: '', tblCust: '', tblSort: null, groupOff: {}, off: null, skip: [], cust: null, probOpen: false,
    folds: Object.fromEntries(FOLDS.map(k => [k, k === 'diff' ? !(pf.folds && pf.folds.diff === false && pf.folds.more !== undefined) : !!(pf.folds && pf.folds[k] === true)])), proTab: pf.proTab === 'why' ? 'why' : 'all' };
  let alive = true;
  const root = el('div', { class: 'cw-root', id: 'cwRoot' }, loadingBox('Pobieram ceny produktu z Selly…'));
  host.replaceChildren(root);
  const handle = { root, dirty: () => !!S.data && !!list() && snapshotKey() !== S.saved, stop() { alive = false; document.removeEventListener('keydown', onDocKey); unstick(); if (active === handle) active = null; },
    keys: { ready: () => alive && !!S.data && !!live.title, tab: () => S.tab, toggleSettings: () => { switchTab(S.tab === 'settings' ? 'calc' : 'settings'); return true; }, save: () => keySave() } };
  active = handle;

  // ── stan → rdzeń ────────────────────────────────────────────────────────────
  const parsed = () => ({ c: P.parseMoney(S.cost), q: P.parseInteger(S.qty), m: P.parseMoney(S.max) });
  function coreArgs() {
    const { c, q, m } = parsed();
    if (!c.ok || !q.ok) return null;
    const input = { name: '', costGr: c.value, qty: q.value };
    if (m.ok && m.value > 0n) input.maxPriceGr = m.value;   // limit jest opcjonalny: puste / błędne pole = bez limitu (błąd pokazuje pole)
    const options = { flexible: S.flexible };
    if (Object.keys(S.amounts).length) options.amounts = S.amounts;
    return { input, overrides: S.overrides, options };
  }
  const jsonInputs = () => { const a = coreArgs(); return PS.fromCore(a.input, a.overrides, a.options, S.packages, S.off, S.skip); };   // S.packages: pakiety własne produktu (null = z profilu)
  const snapshotKey = () => (list() ? JSON.stringify({ i: jsonInputs(), p: S.profileId }) : '');
  function recalc() {
    S.res = null;
    if (S.data) syncKinds();
    const a = S.data && coreArgs();
    if (!a) return;
    S.cfg = PS.effectiveConfig(S.data.config, S.data.product.vatBp, S.packages, skipNow());
    try {
      S.res = P.calculate(a.input, S.cfg, a.overrides, a.options);
      // Nadpisanie równe wartości wyliczonej nie jest ręczną zmianą (np. baza przesunięta z powrotem na wyliczoną, puste wiersze z dawnego zapisu):
      // usuwamy je u źródła — licznik „ręczne zmiany”, „Cofnij wszystkie zmiany” i stan „niezapisane” liczą tylko rzeczywiste zmiany.
      if (S.res.ok) {
        const eff = PS.effectiveOverrides(S.overrides, S.res.list, S.skip);
        if (countOverrides(eff) !== countOverrides(S.overrides)) { S.overrides = eff; S.res = P.calculate(a.input, S.cfg, eff, a.options); }
      }
    } catch (e) { S.res = { ok: false, issues: [] }; }
    if (S.sel && !(S.res.ok && visRows().some(r => r.key === S.sel))) S.sel = '';
  }
  /** Rodzaje klientów widoczne w cenniku: włączone + detaliczny (podstawa rabatów). Wyłączone są nadal w obliczeniach (S.cfg, list), ale nie w tabelach. */
  const visCusts = () => { const off = offNow(); return S.cfg.customers.filter((c, i) => i === 0 || !off.includes(c.id)); };
  const visRows = () => { const l = list(); if (!l) return []; const ids = new Set(visCusts().map(c => c.id)); return l.rows.filter(r => ids.has(r.customerId)); };
  /** Komunikaty rdzenia tylko o tym, co widać: liczniki cen i rabaty kwotowe bez wyłączonych rodzajów. */
  function visIssues() {
    const l = list(), vis = visRows(), ids = new Set(visCusts().map(c => c.id));
    const COUNT = { rowsBelowFloor: r => r.status === 'error', rowsAboveMax: r => r.aboveMax };
    return l.issues.filter(i => !(i.path || '').startsWith('amounts.') || ids.has(i.path.split('|')[1])).map(i => (COUNT[i.code] ? { ...i, params: { ...i.params, count: vis.filter(COUNT[i.code]).length } } : i)).filter(i => !COUNT[i.code] || i.params.count > 0);
  }
  const list = () => (S.res && S.res.ok ? S.res.list : null);
  // ── rodzaje klientów włączone dla produktu (S.off: null = domyślne z profilu; tablica = wybór produktu, zapamiętywany z kalkulacją) ──
  // S.data.mapping0 = mapowanie profilu; S.data.mapping = mapowanie PRODUKTU (PS.productMapping: wyłączony rodzaj bez pola, jego poziom cen w `clear`
  // → zapis go opróżnia). Serwer liczy tak samo z inputs.off (modules/priceHelper.js compute).
  const offNow = () => PS.offIds(S.data.config, S.data.mapping0, S.off);
  const skipNow = () => PS.skipIds(S.data.config, S.data.mapping0, S.off, S.skip);   // pominięte także w obliczeniach (opcja zaawansowana)
  let kindsKey = null;
  function syncKinds() {
    const ids = offNow().join('|'), key = ids && ids + (sellyAllowed() ? '|+' : '|-');
    if (key === kindsKey) return;
    kindsKey = key;
    S.data.mapping = key ? PS.productMapping(S.data.config, S.data.mapping0, S.off, sellyAllowed()) : S.data.mapping0;
  }
  function setKind(cid, on) {
    const cur = new Set(offNow());
    if (on) cur.delete(cid); else cur.add(cid);
    const next = [...cur].sort();
    S.off = next.join('|') === PS.offIds(S.data.config, S.data.mapping0, null).sort().join('|') ? null : next;   // wybór równy domyślnemu = znów za ustawieniem profilu
    if (on) S.skip = S.skip.filter(x => x !== cid);
    change('kind:' + cid);
  }
  /** Ręczne zmiany w słowach użytkownika (PS.overrideSummary: ile cen zmienionych, przesunięcie, pojedyncze) — null bez zmian; liczone raz na wynik. */
  let sumMemo = null;
  function overrideSum() {
    const l = list();
    if (!l || !countOverrides(S.overrides)) return null;
    if (sumMemo && sumMemo.l === l) return sumMemo.v;
    let plain = null;
    try { const a = coreArgs(); const r = a && P.calculate(a.input, S.cfg, { rows: {} }, a.options); plain = r && r.ok ? r.list : null; } catch (e) { plain = null; }
    sumMemo = { l, v: PS.overrideSummary(S.overrides, l && { ...l, rows: visRows() }, plain) };
    return sumMemo.v;
  }
  const rowOf = key => { const l = list(); return l ? l.rows.find(r => r.key === key) : null; };
  const vatFactor = () => R.add(R.ONE, R.fromBp(S.cfg ? S.cfg.vatBp : 2300));
  const sellyProduct = () => Object.fromEntries(PS.FIELDS.map(f => { const g = S.data.product.prices[f]; return [f, g == null ? null : PS.grToSelly(g)]; }));
  const isAdminNow = () => !!(ctx.boot && ctx.boot.isAdmin);
  const gate = () => (S.data && S.data.gate) || { levelsVerified: false, testProductId: '9002' };
  /** Zapis grup odblokowany, ale teraz wstrzymany (Strażnik Selly / formularz grupy) → powód z serwera (price:get groupWrite); '' = może się zapisać. */
  const groupBlocked = () => { const w = S.data && S.data.groupWrite; return gate().groupsVerified && w && w.canWrite === false ? String(w.why || 'zapis grup rabatowych jest wstrzymany') : ''; };
  /** Detal wyłączony: grupy rabatowej nie zapisujemy (serwer też odmawia) — klient detaliczny straciłby rabat za ilość. */
  const retailOff = () => !!(S.data && S.data.mapping.retailOff);
  const RETAIL_OFF_WHY = 'Rodzaj „detaliczny” (cena sklepowa) jest wyłączony dla tego produktu. Zapis progów bez niego odebrałby klientowi detalicznemu rabat za ilość, więc panel zostawia grupę rabatową w Selly bez zmian. Włącz go nad cennikiem, żeby zapisać progi.';
  /** Wynik zapisu grupy po „Zapisz ceny w Selly”: '' = w porządku / nie było zapisu; inaczej powód, dla którego rabaty za ilość NIE zapisały się. */
  const groupFail = () => { const r = S.groupRes; return !r ? '' : r.error ? String(r.error) : r.ok === false ? (!r.groupId ? 'nie znaleziono grupy po zapisie' : !r.tiersVerified ? 'progi w Selly różnią się od planu' : r.assigned !== true ? 'produkt nie jest przypięty do grupy' : r.levelsEmpty === false ? 'ceny poziomów w Selly nie są puste' : 'odczyt kontrolny niezgodny') + ' — sprawdź w Selly' : ''; };
  /** Tryb sprawdzania (serwer rozstrzyga — tu tylko objaśnienie): zapis cen tylko przez administratora na produkcie testowym. */
  const gateBlocks = () => !gate().levelsVerified && !(isAdminNow() && String(id) === gate().testProductId);
  const canSave = () => !!S.data && S.data.live && S.data.product.vatBp !== null && !gateBlocks();
  const basisOf = f => (f !== 'price' && S.data.mapping.levelBasis === 'net' ? 'netto' : 'brutto');
  // Zapamiętane dla tego samego wyniku liczenia i typu miesiąca (komórki „w Selly”, krok 4 i pasek zapisu pytają wielokrotnie w jednym odświeżeniu)
  let tgMemo = null;
  // Selly trzyma ceny okresu, który obowiązuje TERAZ (kolejne okresy ustawia harmonogram „Automatyzacje zmian cen”) — porównanie i zapis zawsze dla
  // bieżącego okresu wg kalendarza (S.data.month); zakładka innego okresu (S.month) to tylko podgląd cennika, nie „zmiana do zapisania”.
  const curMonth = () => S.data.month || S.month;
  const targets = () => { const l = list(), m = curMonth(); if (!tgMemo || tgMemo.l !== l || tgMemo.m !== m || tgMemo.map !== S.data.mapping) tgMemo = { l, m, map: S.data.mapping, v: PS.targets(l, S.cfg, S.data.mapping, m) }; return tgMemo.v; };
  /** Cena w Selly obok wyliczonej dla wiersza „1 szt.” (null = ten rodzaj klienta nie ma pola w Selly albo inny typ miesiąca). */
  function sellyOf(row) {
    if (row.qty === 1n && row.month !== curMonth()) return periodSellyOf(row);
    const f = row.qty === 1n && row.month === curMonth() ? S.data.mapping.customers[row.customerId] : '';
    if (!f) return null;
    const it = targets().items.find(i => i.field === f), cur = f !== 'price' && hurtGroupNow() ? groupLevelPrice(f) : S.data.product.prices[f];
    return it ? { field: f, cur: cur || null, target: it.valueGr, same: cur === it.valueGr, basis: basisOf(f) } : null;
  }

  // ── „w Selly” w zakładkach INNYCH okresów (ceny 1 szt.): harmonogram „Automatyzacje zmian cen” (price:schedGet — lista automatyzacji panelu
  //    i ceny wyliczone przez Selly; cache serwera 10 min, unieważniany po zapisie harmonogramu). Wczytywany dopiero przy pierwszej takiej zakładce. ──
  let ptMemo = null;
  /** Cena kalkulacji (grosze) pola Selly w danym okresie — jak PS.targets dla bieżącego. */
  const periodTarget = (m, f) => {
    const l = list();
    if (!ptMemo || ptMemo.l !== l || ptMemo.map !== S.data.mapping) ptMemo = { l, map: S.data.mapping, by: {} };
    if (!ptMemo.by[m]) { try { ptMemo.by[m] = PS.targets(l, S.cfg, S.data.mapping, m); } catch (e) { ptMemo.by[m] = { items: [] }; } }
    const it = ptMemo.by[m].items.find(i => i.field === f);
    return it ? it.valueGr : null;
  };
  /** Zapis harmonogramu porcjami: serwer zapisuje tyle okresów, ile mieści limit zapytań wywołania, i zwraca more: true — ponawiamy (inny opId), najwyżej 6 razy. */
  async function schedSaveAll(params, op) {
    let r = await api('price:schedSave', { ...params, opId: op });
    for (let i = 1; i < 6 && r && r.more && !r.blocked; i++) r = await api('price:schedSave', { ...params, skipConflicts: true, opId: op + ':' + i });
    return r;
  }
  async function loadSched() {
    S.sched = { loading: true };
    let d;
    try { d = await api('price:schedGet', { id }); }
    catch (e) { if (alive) { S.sched = { err: ((e && e.message) || 'błąd odczytu') + (e && (e.code || e.status) ? ' (kod ' + String(e.code || e.status).slice(0, 20) + ')' : '') }; renderLive(); } return; }
    if (!alive) return;
    S.sched = { data: d && typeof d === 'object' ? d : {} };
    renderLive();
  }
  /** „01.12” — data startu okresu (czas PL) w etykietach „✓ ustawi panel DD.MM”. */
  const ddmm = ms => { try { return new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit' }).format(new Date(ms)); } catch (e) { return new Date(ms).toISOString().slice(5, 10).split('-').reverse().join('.'); } };
  /**
   * Zakładka INNEGO okresu, „Przełączanie cen okresów” (Worker: modules/priceHurt.js): panel sam wpisze ceny okresu (sklepową i hurt) w dniu jego startu.
   * Plan = migawka z ostatniego „Zapisz ceny w Selly” (price:get → hurt.plan, hurt.starts). → komórka albo null (pole prowadzi jeszcze stara automatyzacja Selly).
   */
  function panelPlanned(month, f, target, base, ml, L, cur) {
    const h = S.data.hurt;
    if (!h || (Array.isArray(h.sellyFields) && h.sellyFields.includes(f))) return null;
    const now = 'Teraz w Selly: ' + (cur ? zl(cur) : 'brak') + '.';
    if (!hurtAuto()) {
      const why = S.autoOn === false ? 'Zmiana cen wg kalendarza jest wyłączona dla tego produktu' : String(h.why || 'Przełączanie cen okresów jest wyłączone').replace(/\.$/, '');
      return cur != null && cur === target ? { ...base, kind: 'ok', same: true, tip: 'W Selly jest już ta cena (' + L + '). ' + why + ' — w okresie „' + ml + '” zostanie bez zmian.' }
        : { ...base, kind: 'none', tip: why + ' — cena okresu „' + ml + '” nie ustawi się w Selly sama. ' + now };
    }
    const start = h.starts && Number(h.starts[month]) || null, when = start ? ddmm(start) : '';
    const planned = h.plan && h.plan[month] && Number.isSafeInteger(h.plan[month][f]) ? h.plan[month][f] : null;
    if (planned == null) return { ...base, kind: 'none', text: 'brak planu', tip: 'Ten okres nie ma jeszcze zapisanego planu cen — zapisz ceny. Po „Zapisz ceny w Selly” panel sam wpisze ' + L + ' ' + zl(target) + ' na początku okresu „' + ml + '”. ' + now };
    if (planned === target) return { ...base, kind: 'plan', when, same: true,
      tip: 'Panel wpisze tę cenę (' + L + ' ' + zl(target) + ') do Selly automatycznie na początku okresu „' + ml + '”' + (start ? ' (' + plDate(start) + ', o północy)' : '') + ' — z planu zatwierdzonego przy „Zapisz ceny w Selly”. Nic nie trzeba zapisywać ponownie. ' + now };
    return { ...base, kind: 'diff', text: 'plan ' + zl(planned),
      tip: 'W zapisanym planie okresu „' + ml + '” jest ' + zl(planned) + ' — kalkulacja: ' + zl(target) + '. „Zapisz ceny w Selly” zaktualizuje plan; panel wpisze go' + (when ? ' ' + when : '') + ' na początku okresu. ' + now };
  }
  function periodSellyOf(row) {
    const f = S.data.mapping.customers[row.customerId];
    if (!f) return null;
    const cfg = S.data.config || S.cfg, ml = monthLabel(cfg, row.month), cur = S.data.product.prices[f] || null, target = periodTarget(row.month, f);
    if (target == null) return null;
    const L = PS.FIELD_LABEL[f], base = { field: f, cur, target, basis: basisOf(f) };
    const sch = S.data.schedule;
    // tryb domyślny: ceny okresów (sklepową i hurt) wpisuje panel w dniu startu okresu
    if (!(sch && sch.mode === 'selly') || f !== 'price') { const pp = panelPlanned(row.month, f, target, base, ml, L, cur); if (pp) return pp; }
    const brak = tip => ({ ...base, kind: 'none', tip });
    const startOf = m => { const st = S.data.hurt && S.data.hurt.starts && Number(S.data.hurt.starts[m]); return st ? ddmm(st) : ''; };
    // okresy tego produktu przełącza Selly własną automatyzacją procentową (modules/priceCompat.js): cena sklepowa = procent od ceny szczytowej (± kilka groszy)
    if (f === 'price' && S.data.compat && S.data.compat.mode === 'selly' && S.data.hurt && (S.data.hurt.sellyFields || []).includes(f)) return { ...base, kind: 'selly', when: startOf(row.month), same: true,
      tip: 'Cenę sklepową w okresie „' + ml + '” ustawi samo Selly („Automatyzacje zmian cen”, rekord „OSA okresy: …”) jako procent od ceny szczytowej — wynik może różnić się od kalkulacji o 1–3 grosze (Selly liczy procent od ceny brutto).' };
    if (!(sch && sch.mode === 'selly') && S.data.hurt && (S.data.hurt.sellyFields || []).includes(f)) return { ...base, kind: 'selly', when: startOf(row.month),
      tip: 'Cenę sklepową w okresie „' + ml + '” zmieni samo Selly — automatyzacją założoną przy wcześniejszym zapisie cen. Nic nie trzeba robić; po następnym „Zapisz ceny w Selly” panel ją usunie i sam wpisze cenę na początku okresu.' };
    if (f !== 'price') return { ...base, same: cur === target, tip: 'Automatyzacja Selly zmienia tylko cenę detaliczną; poziomy hurtowe w okresie „' + ml + '” przełącza panel — '
      + String((S.data.hurt && S.data.hurt.why) || 'przełączanie jest wyłączone.').replace(/[.]$/, '') + '. W Selly zostaje ' + L + ' ' + (cur ? zl(cur) : 'bez ceny') + ' (obecna).' };
    if (!S.data.live) return { ...base, kind: 'wait', tip: 'Selly nie odpowiedziało przy otwarciu widoku — nie sprawdzono harmonogramu.' };
    if (!sch || sch.mode !== 'selly') return brak('Harmonogram w Selly („Automatyzacje zmian cen”) jest wyłączony' + (sch && sch.why ? ': ' + sch.why : '') + ' — cena okresu „' + ml + '” nie ustawi się w Selly sama.');
    if (S.autoOn === false) return brak('Zmiana cen wg kalendarza jest wyłączona dla tego produktu — cena okresu „' + ml + '” nie ustawi się w Selly sama.');
    if (!S.sched) queueMicrotask(() => { if (alive && !S.sched) loadSched(); });
    const st = S.sched;
    if (!st || st.loading) return { ...base, kind: 'wait', text: 'sprawdzam…', tip: 'Sprawdzam harmonogram w Selly…' };
    if (st.err) return { ...base, kind: 'wait', tip: 'Nie udało się odczytać harmonogramu z Selly: ' + st.err };
    const d = st.data || {};
    if (d.mode !== 'selly') return brak(String(d.why || 'Harmonogram tego produktu nie jest zapisany w Selly.'));
    if (d.base && d.base === row.month) {
      const bg = Number(d.basePriceGr) || null, tip = 'Okres bazowy: po końcu automatyzacji Selly wraca do ceny bazowej ustawionej przy ostatnim zapisie (' + (bg ? zl(bg) : 'brak') + ').';
      return bg && bg === target ? { ...base, cur: bg, same: true, tip: 'W Selly (cena bazowa) jest już ta cena. ' + tip } : { ...base, cur: bg, same: false, tip: tip + ' Kalkulacja jest inna — zapisz ceny w Selly.' };
    }
    const it = (Array.isArray(d.items) ? d.items : []).find(x => x && x.month === row.month);
    const when = it ? ' (od ' + new Date(it.fromMs).toLocaleDateString('pl-PL') + ')' : '', day = it && Number(it.fromMs) ? ddmm(Number(it.fromMs)) : '';
    if (!it) return brak('W kalendarzu na najbliższe 12 miesięcy nie ma okresu „' + ml + '” do zaplanowania albo nie ma go w zapisanej kalkulacji — zapisz ceny w Selly.');
    if (it.skipped) return { ...base, kind: 'selly', when: day, tip: 'W okresie „' + ml + '”' + when + ' cenę zmieni Twoja własna automatyzacja w Selly (założona poza panelem) — panel jej nie zmienia i nie sprawdza tam ceny.' };
    if (!it.exists) return brak('Brak automatyzacji panelu dla okresu „' + ml + '”' + when + ' w Selly — „Zapisz ceny w Selly” ją założy.');
    const sg = Number(it.sellyGr) || null;
    if (!sg) return { ...base, kind: 'wait', tip: 'Automatyzacja okresu „' + ml + '”' + when + ' jest w Selly, ale Selly nie podało jej ceny.' };
    const pend = it.pending ? ' Selly wyliczy cenę w dniu startu; pokazana cena z ostatniego zapisu.' : '';
    return sg === target ? { ...base, cur: sg, kind: 'selly', when: day, same: true, tip: 'Automatyzacja okresu „' + ml + '”' + when + ' w Selly ustawi tę cenę (' + L + ').' + pend }
      : { ...base, cur: sg, kind: 'diff', same: false, tip: 'Automatyzacja okresu „' + ml + '”' + when + ' w Selly ustawi ' + zl(sg) + ' — kalkulacja: ' + (target ? zl(target) : 'brak') + '. „Zapisz ceny w Selly” ją poprawi.' + pend };
  }

  // ── historia zmian (cofnij / ponów) ─────────────────────────────────────────
  const snap = () => ({ cost: S.cost, qty: S.qty, max: S.max, overrides: S.overrides, amounts: S.amounts, flexible: S.flexible, packages: S.packages, off: S.off, skip: S.skip });
  const hist = createHistory(snap(), { key: s => JSON.stringify(s, (_, v) => (typeof v === 'bigint' ? v + 'n' : v)) });
  /** Każda zmiana, która wpływa na ceny: przeliczenie, wpis do historii (przeciągnięcie = jeden krok), odświeżenie. */
  // Przeciąganie: liczenie od razu (kolejny krok zależy od wyniku), wpis do historii i przerysowanie najwyżej raz na klatkę.
  let frame = 0, frameGroup = '';
  function change(group) {
    if (group !== 'pkg:del') S.pkgUndo = null;   // „Cofnij” przy macierzy dotyczy tylko ostatniego usunięcia pakietu
    recalc();
    const d = scrubId();
    if (d === undefined) { flushFrame(); hist.push(snap(), group); renderLive(); return; }
    frameGroup = 'drag:' + d;
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; if (!alive) return; hist.push(snap(), frameGroup, { merge: true }); renderLive(); });
  }
  function flushFrame() { if (!frame) return; cancelAnimationFrame(frame); frame = 0; hist.push(snap(), frameGroup, { merge: true }); }
  function travel(s) {
    if (!s) return;
    Object.assign(S, s, { cleared: 0, editing: '', editorNotes: [], cellNote: '', epNote: null, pkgUndo: null, pkgEdit: null, pkgNote: '' });
    for (const k of ['cost', 'qty', 'max']) if (live.inp[k]) live.inp[k].value = S[k];
    recalc(); renderLive();
  }
  const undo = () => travel(hist.undo()), redo = () => travel(hist.redo());
  function onDocKey(ev) {
    if (!alive || !root.isConnected || root.getClientRects().length === 0 || S.tab !== 'calc') return;
    if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
    const k = String(ev.key).toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    if (ev.target && ev.target.closest && ev.target.closest('input, textarea, select, [contenteditable="true"], .cf-overlay')) return;   // pole tekstowe cofa własny tekst
    ev.preventDefault();
    if (k === 'y' || ev.shiftKey) redo(); else undo();
  }
  document.addEventListener('keydown', onDocKey);

  // ── wczytanie ───────────────────────────────────────────────────────────────
  async function load(keep, profileId) {
    let d;
    try { d = await api('price:get', profileId ? { id, profileId } : { id }); if (!d || !d.product || !d.config || !d.mapping) throw new Error('niepełna odpowiedź serwera'); }
    catch (e) {
      if (!alive) return false;
      if (keep) { flash('', 'Nie udało się pobrać cen produktu: ' + (e.message || 'błąd') + ' — spróbuj ponownie', 'error'); return false; }
      root.replaceChildren(el('div', { class: 'empty error' }, 'Nie udało się pobrać cen produktu: ' + (e.message || 'błąd') + ' ',
        el('button', { type: 'button', class: 'secondary', onclick: () => { root.replaceChildren(loadingBox('Pobieram ceny produktu z Selly…')); load(keep); } }, 'Spróbuj ponownie')));
      return false;
    }
    if (!alive) return false;
    d.mapping0 = d.mapping; kindsKey = null;   // mapowanie profilu; d.mapping = mapowanie produktu (syncKinds)
    S.data = d;
    S.profileId = d.profileId || '';
    S.autoOn = !(d.stored && d.stored.auto && d.stored.auto.state === 'off');   // automat cen wg kalendarza: domyślnie włączony po zapisie
    if (o.onName) o.onName(d.product.name);
    if (!keep) {
      S.month = d.month;
      const st = d.stored && d.stored.inputs;
      if (st) {
        const c = PS.toCore(st);
        S.cost = P.formatMoneyInput(c.input.costGr, 'pl'); S.qty = String(c.input.qty); S.max = c.input.maxPriceGr === undefined ? '' : P.formatMoneyInput(c.input.maxPriceGr, 'pl');
        S.overrides = c.overrides; S.flexible = !!c.options.flexible; S.amounts = c.options.amounts || {}; S.packages = c.packages || null; S.off = c.off || null; S.skip = c.skip || [];
        if (d.stored.cfgVersion !== d.version && countOverrides(S.overrides)) { S.cleared = countOverrides(S.overrides); S.overrides = { rows: {} }; }
      } else {
        // podpowiedź: cena zakupu z Selly (netto) — użytkownik ją potwierdza albo zmienia
        S.cost = d.product.purchaseGr ? P.formatMoneyInput(d.product.purchaseGr, 'pl') : ''; S.qty = ''; S.max = ''; S.off = null; S.skip = [];
      }
    }
    if (!PS.shownMonthIds(d.config).includes(S.month)) S.month = d.month;
    recalc();
    if (!keep) { S.saved = d.stored && d.stored.inputs && !S.cleared ? snapshotKey() : ''; hist.reset(snap()); }
    S.sched = null;   // harmonogram w Selly (zakładki innych okresów) — odczyt od nowa przy pierwszej takiej zakładce
    if (!keep) loadCust();   // rozkład indywidualnych rabatów klientów (ostrzeżenie w „Do sprawdzenia”; w tle)
    const grp = loadGroup();   // progi grupy rabatowej produktu w Selly (w tle; produkt bez grupy — od razu)
    render();
    await grp;
    return true;
  }

  // ── zmiany cen ──────────────────────────────────────────────────────────────
  /** Ręczne zmiany odnoszą się do konkretnych cen: po zmianie danych wejściowych byłyby mylące. */
  function dropOverrides() { const n = countOverrides(S.overrides); if (n) { S.overrides = { rows: {} }; S.cleared = n; } }
  function setInput(k, v) { S[k] = v; if (k !== 'max') dropOverrides(); change('setInput:' + k); }
  /** Elastyczny cennik trzyma każdą cenę między jej minimum a tym, na co pozwala cena maksymalna. */
  function constrainRow(row, value) {
    const l = list(), c = l ? P.clampToFlex(l, row, value) : { value };
    if (!c.reason) return { value: c.value };
    const p = { value: zl(c.value), min: zl(c.range.min) }, sale = row.month === P.SALE;
    return c.reason === 'max' ? { value: c.value, note: t(sale ? 'edit.clampedMaxSale' : 'edit.clampedMax', { ...p, max: zl(l.input.maxPriceGr) }) } : { value: c.value, note: t(sale ? 'edit.clampedMinSale' : 'edit.clampedMin', p) };
  }
  const flexOn = () => { const l = list(); return !!(l && l.flex.requested); };
  function constrainBase(value) {
    const l = list(), min = R.ceil(l.floor), max = l.input.maxPriceGr;
    if (value < min) return { value: min, note: t('edit.clampedTopMin', { value: zl(min) }) };
    if (max !== undefined && max >= min && value > max) return { value: max, note: t('edit.clampedTopMax', { value: zl(max) }) };
    return { value };
  }
  /** Indywidualnie: zmienia się tylko ta kombinacja. Inaczej przesuwa się baza wiersza i wszystkie ceny, które z niej wynikają. */
  function editRow(key, requested, individually, note) {
    const l = list(), row = rowOf(key);
    if (!l || !row) return;
    const ind = individually === undefined ? S.individual : individually;
    const value = requested !== undefined && flexOn() ? constrainRow(row, requested).value : requested;
    if (value === undefined || ind) {
      const rows = { ...S.overrides.rows };
      if (value === undefined || value === row.calculatedNet) delete rows[key]; else rows[key] = value;   // wpisanie ceny wyliczonej usuwa zmianę
      S.overrides = { ...S.overrides, rows };
    } else S.overrides = P.shiftOverrides(row, value, S.overrides, l);
    S.epNote = note ? { key, text: note } : null;
    change('row:' + key);
  }
  let scrubFrom = null;
  const scrub = { begin: () => { scrubFrom = S.overrides; }, set: (key, value, ind) => editRow(key, value, ind), cancel: () => { if (scrubFrom) { S.overrides = scrubFrom; change('row:cancel'); } }, end: () => { flushFrame(); renderLive(); } };
  const focusCell = key => { const b = root.querySelector('[data-cell="' + CSS.escape(key) + '"]'); if (b) b.focus(); };
  const act = {
    editRow, setMonth(v) { S.month = v; S.editing = ''; S.cellNote = ''; renderLive(); },
    setView(v) { S.view = v; savePrefs(S); renderLive(); }, setGross(v) { S.gross = v; S.editing = ''; savePrefs(S); renderLive(); },
    setIndividual(v) { S.individual = v; savePrefs(S); renderLive(); },
    select(key) { const had = S.sel; if (key !== S.sel) { S.editorMode = 'unit'; S.editorNotes = []; } S.sel = key; renderLive(); if (!key && had) focusCell(had); },
    startCell(key) { if (!rowOf(key)) return; S.editing = key; S.cellNote = ''; renderLive(); const i = root.querySelector('#cwEdit'); if (i) { i.focus(); i.select(); } },
    cancelCell(key, quiet) { S.editing = ''; renderLive(); if (!quiet) focusCell(key); },
    commitCell(key, text) {
      const v = P.parseMoney(text), row = rowOf(key);
      const err = !v.ok ? parseError(v) : v.value <= 0n ? 'Cena musi być większa od 0.' : '';
      if (err || !row) { const m = root.querySelector('#cwEditErr'); if (m) m.textContent = err; return; }
      // w widoku brutto wpisana kwota to brutto — przeliczamy na netto (podstawą cennika jest netto; brutto wraca to samo po zaokrągleniu)
      let net = S.gross ? R.roundHalf(R.div(R.rat(v.value), vatFactor())) : v.value;
      if (net < 1n) net = 1n;
      const c = flexOn() ? constrainRow(row, net) : { value: net };
      S.cellNote = c.note || ''; S.editing = '';
      editRow(key, c.value);
      focusCell(key);
    },
    editorMode(v) { S.editorMode = v; S.editorNotes = []; renderLive(); },
    editorApply(key, unit, notes) { S.editorNotes = notes; const row = rowOf(key); if (row && unit !== row.netUnit) editRow(key, unit); else renderLive(); },
    resetShift(sale) {
      if (flexOn()) S.overrides = { rows: S.overrides.rows };
      else { const { [sale ? 'saleBase' : 'base']: _drop, ...rest } = S.overrides; S.overrides = rest; }
      change('resetShift');
    },
    resetOverrides() { S.overrides = { rows: {} }; S.cellNote = ''; S.epNote = null; S.editorNotes = []; change('resetOverrides'); },
    setBase(value, note) { const { base: _drop, ...rest } = S.overrides; S.overrides = value === undefined || value === list().baseCalculated ? rest : { ...rest, base: value }; S.epNote = note ? { key: 'base', text: note } : null; change('base'); },
    setAmount(key, value) { const am = { ...S.amounts }; if (value === undefined) delete am[key]; else am[key] = value; S.amounts = am; dropOverrides(); change('amount:' + key); },
    setAmounts(map) { const am = { ...S.amounts }; for (const [k, v] of Object.entries(map)) if (v === undefined) delete am[k]; else am[k] = v; S.amounts = am; dropOverrides(); change('amounts'); },
    resetAmounts() { S.amounts = {}; dropOverrides(); change('resetAmounts'); },
    toggleAmounts() { S.amountsOpen = !S.amountsOpen; renderLive(); },
    tbl(patch) { Object.assign(S, patch); renderLive(); },
    note(text) { flash('', text, 'error'); },
    // pakiety z macierzy (kolumna „Pakiet”): te same operacje co edytor w „Rabaty za ilość” (pkgOps — jedno źródło prawdy)
    pkgEdit(qty) { S.pkgEdit = qty; S.pkgNote = ''; renderLive(); const i = root.querySelector('#cwPkQ_' + qty); if (i) { i.focus(); i.select(); } },
    pkgEditCancel(qty) { if (S.pkgEdit !== qty) return; S.pkgEdit = null; renderLive(); },
    pkgQty(qty, raw) { if (S.pkgEdit !== qty) return; S.pkgEdit = null; const i = pkgRows().findIndex(p => p.qty === qty); if (i >= 0) pkgOps.setQty(i, raw); else renderLive(); },
    pkgDel(qty) { const i = pkgRows().findIndex(p => p.qty === qty); if (i >= 0) pkgOps.del(i); },
    pkgAdd() { pkgOps.add(); },
    pkgUndo() { S.pkgUndo = null; undo(); },
  };
  const V = { root, S, list, rowOf, cfg: () => S.cfg, custs: () => visCusts(), rows: () => visRows(), issues: () => visIssues(), data: () => S.data, act, scrub, selly: sellyOf, fieldLabel: f => PS.FIELD_LABEL[f],
    // pakiet → Selly: zapis grup odblokowany (price_gate.groupsVerified) i próg wybrany w „Rabaty za ilość” (S.groupOff)
    packInSelly: qty => !!gate().groupsVerified && !S.groupOff[String(qty)],
    packSelly: row => packSellyOf(row), maxPacks: PS.MAX_PACKS, saleLimit: qty => saleLimitOf(qty),
    get constrain() { return flexOn() ? constrainRow : null; } };

  /** Przejście do pola wskazanego przez komunikat: pole kroku 1, rabat kwotowy albo ustawienie (zakładka „Ustawienia”). */
  function goTo(path) {
    const focusSoon = sel => { let n = 0; const tick = () => { const e = root.querySelector(sel); if (e) { e.scrollIntoView({ block: 'center' }); e.focus(); } else if (alive && n++ < 40) setTimeout(tick, 75); }; tick(); };
    if (INPUT_ID[path]) return focusSoon('#' + INPUT_ID[path]);
    if (path.startsWith('amounts.')) { S.amountsOpen = true; renderLive(); return focusSoon('[data-amount="' + CSS.escape(path.slice(8)) + '"]'); }
    setTab('settings');
    focusSoon('[data-path="' + CSS.escape(path) + '"]');
  }

  // ── krok 2: wynik ───────────────────────────────────────────────────────────
  function summary() {
    const l = list(), cfg = S.cfg, cust = cfg.customers[0].label.pl, month = cfg.months[0].label.pl, cost = l.input.costGr;
    const { percentBp: hBp, fixedGr: hFix } = cfg.handling, feeBp = cfg.fees.percentBp;
    const retail = l.rows.find(r => r.key === l.retailKey), profit = zlRat(retail.profitUnit);
    const lines = xs => xs.filter(Boolean).map(([a, b]) => a + (b ? ': ' + b : '')).join('\n');
    const unitTip = lines([[T.summary.tip.purchase, zl(cost)], hBp > 0 && [t('summary.tip.handlingPct', { pct: bpPct(hBp) }), zlRat(R.mul(R.rat(cost), R.rat(hBp, 10000)))],
      hFix > 0 && [t('summary.tip.handlingFixed', { fixed: zl(hFix), qty: String(l.input.qty) }), zl(R.ceil(R.rat(BigInt(hFix), l.input.qty)))], [T.summary.tip.unitCost, zlRat(l.unitCost)]]) + '\n\n' + T.summary.tip.unitCostNote;
    const floorTip = lines([[T.summary.tip.unitCostShort, zlRat(l.unitCost)], [T.summary.tip.minProfit, zlRat(l.minProfit)], feeBp > 0 && [t('summary.tip.feeDivide', { pct: bpPct(feeBp) })], [T.summary.tip.floor, zlRat(l.floor)]]) + '\n\n' + T.summary.tip.floorNote;
    const profitLines = lines([[T.summary.tip.price, zl(retail.netUnit)], feeBp > 0 && [T.summary.tip.fee, zlRat(retail.feeUnit)], [T.summary.tip.cost, zlRat(l.unitCost)], [T.summary.tip.profit, profit]]);
    const stat = (idc, label, tip, hint, body, hi) => el('div', { class: 'cw-sum' + (hi ? ' cw-sum-hi' : ''), id: idc }, el('span', { class: 'cw-sum-l tip', title: tip, tabindex: '0' }, label), body, el('span', { class: 'cw-sum-s' }, hint));
    const big = text => el('strong', null, text);
    return el('div', { class: 'cw-sums', id: 'cwSums' },
      stat('cwSumK', T.summary.unitCost, unitTip, T.summary.unitCostHint, big(zlRat(l.unitCost))),
      stat('cwSumF', T.summary.floor, floorTip, T.summary.floorHint, big(zlRat(l.floor))),
      stat('cwSumB', T.summary.base, t('summary.tip.baseNote', { customer: cust, month }), t('summary.baseHint', { customer: cust, month }), el('div', { class: 'cw-sum-base' },
        el('div', { class: 'cw-sum-line' },
          S.details ? el('strong', null, editablePrice({ id: 'cwBase', value: l.topPrice, overridden: l.baseOverridden, strong: true, note: S.epNote && S.epNote.key === 'base' ? S.epNote.text : '', constrain: flexOn() ? constrainBase : null, onCommit: (v, note) => act.setBase(v, note) }))
            : big(zl(l.topPrice)),
          el('span', { class: 'cw-sum-s' }, T.summary.net),
          l.baseOverridden ? badge(T.summary.edited, 'override', 'Cena bazowa zmieniona ręcznie', 'cwBaseEdited') : null,
          l.flex.active ? badge(T.flex.badge, 'flex', T.flex.tooltip, 'cwFlexBadge') : null),
        el('span', { class: 'cw-sum-g' }, zl(l.topPriceGross) + ' ' + T.summary.gross),
        l.flex.active ? el('span', { class: 'cw-sum-s' }, t('flex.nominal', { value: zl(l.baseCalculated) })) : null,
        l.baseOverridden ? el('button', { type: 'button', class: 'linkbtn', id: 'cwBaseReset', onclick: () => act.setBase(undefined) }, t('summary.resetBase', { value: zl(l.baseCalculated) })) : null), true),
      stat('cwSumM', T.summary.markup, profitLines + '\n\n' + T.summary.tip.markupFormula + ' = ' + profit + ' ÷ ' + zl(cost) + ' = ' + pct(l.retailProfitPct) + '\n\n' + T.summary.tip.markupNote, T.summary.markupHint,
        [big(pct(l.retailProfitPct)), el('span', { class: 'cw-sum-g' }, t('summary.markupOf', { profit, cost: zl(cost) }))]),
      stat('cwSumMg', T.summary.margin, profitLines + '\n\n' + T.summary.tip.marginFormula + ' = ' + profit + ' ÷ ' + zl(retail.netUnit) + ' = ' + pct(l.retailMarginPct) + '\n\n' + T.summary.tip.marginNote, T.summary.marginHint,
        [big(pct(l.retailMarginPct)), el('span', { class: 'cw-sum-g' }, t('summary.marginOf', { profit, price: zl(retail.netUnit) }))]));
  }
  /** Komunikaty wg wagi (błąd / ostrzeżenie / informacja); każdy z polem prowadzi do niego („Przejdź do pola →”). */
  function issueList(all, title) {
    const LV = [['error', 'error'], ['warning', 'warn'], ['info', 'info']];
    return el('div', { class: 'cw-issue-list', id: 'cwIssues' }, LV.map(([level, cls]) => {
      const xs = all.filter(i => i.level === level);
      return xs.length ? el('div', { class: 'notice ' + cls, 'data-level': level, role: level === 'error' ? 'alert' : null }, level === 'error' && title ? el('strong', null, title) : null,
        el('ul', { class: 'cw-issues' }, xs.map(i => el('li', null, P.issueText(i), i.path ? [' ', el('button', { type: 'button', class: 'linkbtn', 'data-goto': i.path, title: 'Pokazuje pole, które trzeba zmienić', onclick: () => goTo(i.path) }, T.issues.goTo + ' →')] : null)))) : null;
    }));
  }

  // ── krok 4: Selly ───────────────────────────────────────────────────────────
  /** „cena sklepowa” / „poziom 1” — krótka nazwa pola Selly pod nazwą rodzaju klienta. */
  const fieldShort = f => (f === 'price' ? 'cena sklepowa' : 'poziom ' + f.slice(-1));
  /** Tabela „Co się zmieni w Selly”: rodzaj klienta (pole Selly drobno) → teraz w Selly → po zapisie → różnica. Ta sama w kroku 4 i w oknie zapisu. */
  function diffTable(idc, tg, diff) {
    const heads = [['Rodzaj klienta', 'Rodzaj klienta z kalkulatora (cena za 1 szt.); pod spodem pole produktu w Selly, do którego trafi cena'], ['Teraz w Selly', 'Cena odczytana z Selly przy otwarciu tego widoku'], ['Po zapisie', 'Cena z kalkulatora, która zostanie zapisana'], ['Różnica', 'Po zapisie − teraz w Selly']];
    return el('table', { class: 'cw-diff-t', id: idc },
      el('thead', null, el('tr', null, heads.map(([h, tip], i) => el('th', { class: i ? 'n' : null, title: tip }, h)))),
      el('tbody', null, diff.map(d => { const it = tg.items.find(i => i.field === d.field); return el('tr', { class: (d.changed ? 'cw-chg' : 'cw-nochg') + (it.below ? ' cw-err' : ''), 'data-field': d.field },
        el('td', null, el('span', { class: 'cw-cust' }, customerLabel(S.data.config, it.customerId) + (it.cleared ? ' — wyłączony' : it.below ? ' — poniżej ceny minimalnej' : '')),
          el('span', { class: 'cw-where' + (it.cleared ? ' tip' : ''), title: it.cleared ? CLEARED_TIP : PS.FIELD_LABEL[d.field] + ' (' + basisOf(d.field) + ')' }, fieldShort(d.field) + ' · ' + (it.cleared ? 'bez własnej ceny' : basisOf(d.field)))),
        el('td', { class: 'n' }, d.current ? zl(d.current) : 'brak'), it.cleared ? el('td', { class: 'n' }, el('strong', null, retailAfter(diff) ? zl(retailAfter(diff)) : '—'), el('span', { class: 'cw-where' }, '= cena sklepowa'))
          : el('td', { class: 'n' }, el('strong', null, zl(d.target))),
        el('td', { class: 'n' }, it.cleared ? (d.current && retailAfter(diff) ? delta(retailAfter(diff) - d.current) : '—') : !d.current ? 'nowa' : delta(d.target - d.current))); }),
        keptRows(diff)));
  }
  /** Cena sklepowa po zapisie (grosze): z kalkulacji, a gdy rodzaj detaliczny jest wyłączony — obecna w Selly. */
  const retailAfter = diff => { const r = diff.find(d => d.field === 'price'); return r ? r.target : S.data.product.prices.price || 0; };
  /** Poziomy wyłączonych rodzajów, których zapis nie dotyka (mapping.kept — opróżnianie czeka na sprawdzenie na produkcie testowym): wiersz „bez zmian”. */
  const keptList = () => Object.entries(S.data.mapping.kept || {}).sort((a, b) => PS.FIELDS.indexOf(a[0]) - PS.FIELDS.indexOf(b[0])).map(([field, cid]) => ({ field, cid, name: customerLabel(S.data.config, cid), cur: S.data.product.prices[field] || 0 }));
  const keptRows = diff => keptList().map(k => el('tr', { class: 'cw-nochg', 'data-kept': k.field },
    el('td', null, el('span', { class: 'cw-cust' }, k.name + ' — wyłączony'), el('span', { class: 'cw-where tip', title: KEPT_TIP }, fieldShort(k.field) + ' · zapis go nie zmienia')),
    el('td', { class: 'n' }, k.cur ? zl(k.cur) : 'brak'), el('td', { class: 'n' }, k.cur ? zl(k.cur) : [retailAfter(diff) ? zl(retailAfter(diff)) : '—', el('span', { class: 'cw-where' }, '= cena sklepowa')]), el('td', { class: 'n' }, 'bez zmian')));
  const KEPT_TIP = 'Żeby klient z tym poziomem płacił cenę sklepową, trzeba opróżnić poziom w Selly (zapis 0). Panel zrobi to dopiero, gdy administrator potwierdzi na produkcie testowym, że pusty poziom naprawdę znaczy cenę sklepową („Hurt w trybie Selly” → sprawdzenie). Do tego czasu zapis go nie dotyka; możesz opróżnić go ręcznie w Selly.';
  function keptNote(idc) {
    const xs = keptList().filter(k => k.cur);
    return xs.length ? alertLine(idc, 'warn', [el('strong', null, 'Wyłączone, ale z ceną w Selly: ' + xs.map(k => '„' + k.name + '” (' + zl(k.cur) + ')').join(', ') + '. '), 'Zapis jej nie zmieni — klienci z ' + (xs.length === 1 ? 'tym poziomem' : 'tymi poziomami') + ' nadal ją zapłacą.'], KEPT_TIP) : null;
  }
  /** Okna zapisu: co zapłacą klienci z poziomem wyłączonym dla produktu (cenę sklepową) — widoczne przed zapisem. */
  function offNote(idc, diff) {
    const xs = diff.filter(d => d.cleared), after = retailAfter(diff);
    if (!xs.length) return keptNote(idc);
    const name = d => '„' + customerLabel(S.data.config, S.data.mapping.clear[d.field]) + '”' + (d.current ? ' (teraz ' + zl(d.current) + ')' : '');
    return alertLine(idc, 'warn', [el('strong', null, 'Wyłączone dla tego produktu: ' + xs.map(name).join(', ') + '. '), 'Klienci z ' + (xs.length === 1 ? 'tym poziomem' : 'tymi poziomami') + ' zapłacą cenę sklepową', after ? [': ', el('strong', null, zl(after))] : '', '.'], CLEARED_TIP);
  }
  const CLEARED_TIP = 'Ten rodzaj klienta jest wyłączony dla produktu („Rodzaje klientów” nad cennikiem): zapis opróżni jego poziom cen w Selly — klient z tym poziomem zapłaci cenę sklepową (i dostanie rabaty za ilość jak klient detaliczny).';
  /** Okresy, w których obowiążą ceny tej kalkulacji: bieżący i kolejne z kalendarza (bez kolejnych, gdy zmiana cen wg kalendarza jest wyłączona). */
  const livePeriods = () => { const cal = S.cfg.calendar || []; return [curMonth(), ...(S.autoOn === false ? [] : PS.shownMonthIds(S.cfg).filter(m => m !== curMonth() && cal.includes(m)))]; };
  /** Najwyższy bezpieczny rabat klienta { bp, month } — w najgorszym z tych okresów (PS.safeDiscount); null = brak cennika. */
  const safeDiscount = () => { const l = list(); return l ? PS.safeDiscount(l, S.cfg, S.data.mapping, livePeriods(), S.data.product.prices.price) : null; };
  const safeText = safe => pctOf(safe.bp) + (safe.month === curMonth() ? '' : ' (okres „' + monthLabel(S.data.config, safe.month) + '”)');
  /** Hurt droższy niż cena sklepowa w Selly (po zapisie) — teraz albo w kolejnym okresie kalendarza. Tryb Selly hurtu odejmuje kwoty od detalu, więc go nie dotyczy. */
  function aboveRetail() {
    if (sellyOn() || !list()) return [];
    try { return PS.levelsAboveRetail(list(), S.cfg, S.data.mapping, livePeriods(), S.data.product.prices); } catch (e) { return []; }
  }
  function aboveNote(idc) {
    const all = aboveRetail();
    if (!all.length) return null;
    const m = all[0].month, xs = all.filter(x => x.month === m), months = [...new Set(all.map(x => x.month))];
    return alertLine(idc, 'warn', [el('strong', null, 'Hurt drożej niż cena sklepowa' + (m === curMonth() ? '' : ' w okresie „' + monthLabel(S.data.config, m) + '”') + ': '),
      xs.map(x => '„' + customerLabel(S.data.config, x.customerId) + '” ' + zl(x.levelGr)).join(', ') + ', a cena sklepowa ' + zl(xs[0].retailGr) + '.'],
    'Klient z poziomem hurtowym zapłaciłby więcej niż klient detaliczny (1 szt., brutto). ' + (S.data.mapping.retailOff ? 'Rodzaj „detaliczny” jest wyłączony, więc cena sklepowa zostaje taka, jak teraz w Selly — włącz go nad cennikiem albo zmień ją w Selly.' : 'Zmień ręcznie ustawione ceny albo włącz wyłączony rodzaj klienta.')
      + (months.length > 1 ? ' Dotyczy okresów: ' + months.map(x => monthLabel(S.data.config, x)).join(', ') + '.' : ''));
  }
  /** Plan automatu z poprzedniego zapisu cen nadal wpisuje poziomy, które są teraz wyłączone („Zapamiętaj kalkulację” planu nie zmienia) → identyfikatory rodzajów. */
  function stalePlan() {
    const h = S.data && S.data.hurt, m = S.data && S.data.mapping;
    if (!h || !h.active || !h.plan || S.autoOn === false || sellyOn()) return [];
    const off = { ...m.clear, ...m.kept }; if (m.retailOff) off.price = Object.keys(S.data.mapping0.customers).find(c => S.data.mapping0.customers[c] === 'price');
    return Object.keys(off).filter(f => Object.values(h.plan).some(t => t && t[f] !== undefined)).map(f => off[f]);
  }
  const pctOf = bp => bpPct(bp).replace(/,00(?=\s*%)/, '');   // „14 %”, „44,61 %”
  // ── klienci z indywidualnym rabatem (price:custDiscounts — rozkład z kopii panelu, same liczby; próg liczy kalkulator na żywo) ──
  async function loadCust() {
    try { const d = await api('price:custDiscounts', { id }); if (alive && d && Array.isArray(d.individual)) { S.cust = d; renderLive(); } } catch (e) { /* ostrzeżenie pomocnicze — bez niego kalkulator działa */ }
  }
  /** „N klientów z rabatem, przy którym ten produkt sprzedaje się poniżej marży minimalnej” — nic, gdy zero albo brak danych. */
  function custRiskLine() {
    const safe = safeDiscount(), d = S.cust;
    if (!d || safe === null) return null;
    const bad = d.individual.filter(x => Number(x.bp) > safe.bp), n = bad.reduce((a, x) => a + (Number(x.n) || 0), 0);
    if (!n) return null;
    const word = n === 1 ? 'klient' : few(n) ? 'klienci' : 'klientów';
    const tip = 'Najwyższy bezpieczny rabat od ceny detalicznej tego produktu: ' + safeText(safe) + ' — do marży minimalnej, liczone dla najtańszego okresu (1 szt.). Rabaty powyżej: '
      + bad.slice().sort((a, b) => b.bp - a.bp).slice(0, 6).map(x => pctOf(x.bp) + ' — ' + x.n).join(', ') + (bad.length > 6 ? ' …' : '')
      + '. Indywidualny rabat ustawia się w Selly w karcie klienta (Poziom cen → Indywidualny rabat) i działa na wszystkie produkty klienta — tu podnieś cenę albo zmniejsz rabat klienta.'
      + (d.producer === null ? ' Rabaty wg producentów nie są sprawdzane (nie ma ich w kopii panelu).' : '') + ' Dane z kopii panelu.';
    // odsyłacz tylko dla osób z dostępem do Klientów (serwer dołącza wtedy identyfikatory)
    const link = bad.some(x => Array.isArray(x.ids)) ? el('a', { href: '#/klienci?level=custom', id: 'cwCustRiskLink', title: 'Lista klientów z indywidualnym rabatem (filtr „Poziom cen: z rabatem”) — kolumna „Poziom cen” pokazuje procent' }, 'Pokaż klientów z rabatem') : null;
    return alertLine('cwCustRisk', 'warn', [el('strong', null, n + ' ' + word), ' z rabatem, przy którym ten produkt sprzedaje się poniżej marży minimalnej' + (safe.month === curMonth() ? '' : ' w okresie „' + monthLabel(S.data.config, safe.month) + '”')], tip, link);
  }
  /** Rodzaje klientów przy cenniku: szybkie włącz / wyłącz dla TEGO produktu (domyślne z profilu, wybór zapamiętany z kalkulacją) + „Bez sprzedaży pojedynczych sztuk”. */
  function kindsBar() {
    const cfg = S.data.config, m0 = S.data.mapping0, off = offNow(), safe = safeDiscount();
    let anyInd = false;
    const chips = cfg.customers.map((c, i) => {
      const on = !off.includes(c.id), f = m0.customers[c.id], ind = !f && i > 0, name = c.label.pl;
      const where = f === 'price' ? 'cena sklepowa' : f ? 'poziom cen ' + f.slice(-1) : '';
      let tip;
      if (ind) {
        anyInd = true;
        tip = 'W Selly: karta klienta → Poziom cen → Indywidualny rabat ' + pctOf(c.discountBp) + ' — jeden procent na wszystkie produkty klienta, prawdopodobnie liczony od ceny detalicznej. Kalkulator pokazuje, ile taki klient zapłaci; do produktu nic się nie zapisuje.'
          + (safe !== null ? ' Najwyższy bezpieczny rabat dla tego produktu: ' + safeText(safe) + ' — do marży minimalnej.' : '') + (on ? ' Kliknij, żeby ukryć tę kolumnę — ceny pozostałych się nie zmienią (rodzaj zostaje w obliczeniach).' : ' Kolumna ukryta dla tego produktu' + (skipNow().includes(c.id) ? ' i pominięta w obliczeniach.' : ', rodzaj nadal jest w obliczeniach.') + ' Kliknij, żeby pokazać.');
      } else if (i === 0) {
        tip = on ? 'Włączony: cena detaliczna jest liczona i przy zapisie trafia do Selly' + (where ? ' (' + where + ')' : '') + '. Kliknij, żeby kalkulator nie zapisywał ceny sklepowej tego produktu.'
          : 'Wyłączony dla tego produktu: kalkulator nie zapisuje ceny sklepowej w Selly (zostaje obecna). Kolumna zostaje w cenniku, bo od ceny detalicznej liczą się ceny pozostałych rodzajów klientów. Kliknij, żeby włączyć.';
      } else {
        tip = on ? 'Włączony: cena „' + name + '” jest liczona i przy zapisie trafia do Selly (' + where + '). Kliknij, żeby wyłączyć dla tego produktu.'
          : 'Wyłączony dla tego produktu: nie jest zapisywany, ceny pozostałych się nie zmieniają. ' + (sellyAllowed() ? 'Przy zapisie ' + where + ' w Selly zostanie opróżniony — klient z tym poziomem zapłaci cenę sklepową (i rabaty za ilość jak klient detaliczny).' : 'Zapis nie zmieni ceny „' + where + '” w Selly — opróżnianie poziomu czeka na sprawdzenie na produkcie testowym.') + ' Kliknij, żeby włączyć.';
      }
      return el('button', { type: 'button', class: 'chip' + (on ? '' : ' cw-kind-off'), id: 'cwKind_' + c.id, 'data-kind': c.id, 'aria-pressed': String(on), title: tip, onclick: () => setKind(c.id, !on) }, name);
    });
    const def = PS.offIds(cfg, m0, null).join('|'), own = S.off !== null && off.join('|') !== def;
    return el('div', { class: 'cw-kinds', id: 'cwKinds' },
      el('div', { class: 'cw-opts', role: 'group', 'aria-label': 'Rodzaje klientów w kalkulacji tego produktu' },
        el('span', { class: 'cw-in-l tip', title: 'Które rodzaje klientów pokazywać i zapisywać dla tego produktu. Wyłączenie nie zmienia cen pozostałych. Wyłączony rodzaj znika z cennika i kalkulator nie zapisuje jego ceny (co stanie się z ceną, która już jest w Selly, pokazuje krok 4). Domyślne ustawienie pochodzi z konfiguracji (Ustawienia cennika → Rodzaje klientów → „Domyślnie włączony”); wybór dla produktu zapamiętuje się razem z kalkulacją.' }, 'Rodzaje klientów:'),
        chips,
        own ? el('button', { type: 'button', class: 'linkbtn', id: 'cwKindsReset', title: 'Wraca do rodzajów klientów ustawionych domyślnie w konfiguracji', onclick: () => { S.off = null; S.skip = []; change('kind:reset'); } }, 'jak w konfiguracji') : null,
        el('span', { class: 'spacer' }), singleSwitch()),
      anyInd && safe !== null ? el('p', { class: 'cw-hint', id: 'cwSafeDisc' }, tipSpan('Najwyższy bezpieczny rabat indywidualny dla tego produktu: ' + safeText(safe),
        'Tyle procent można najwyżej dać klientowi od ceny detalicznej (1 szt., najtańszy okres kalendarza), żeby cena nie spadła poniżej ceny minimalnej (marża minimalna z ustawień). Indywidualny rabat klienta ustawia się w Selly w karcie klienta i działa na wszystkie jego produkty.')) : null,
      // widoczne też na telefonie (podpowiedzi przełączników wymagają myszy)
      off.length ? el('p', { class: 'cw-hint', id: 'cwKindsOff' }, 'Wyłączone: ' + off.map(x => customerLabel(cfg, x)).join(', ') + ' — ' + (skipNow().length ? 'pominięte w obliczeniach: ' + skipNow().map(x => customerLabel(cfg, x)).join(', ') + ' (ceny pozostałych są przez to inne).' : 'nie zapisują się w Selly, a ceny pozostałych się nie zmieniają.')) : null);
  }
  /** Ostrzeżenia rdzenia (cena maksymalna, wyprzedaż poniżej kosztu…) jako linie „Do sprawdzenia”; to, co mówi już inna uwaga, pomijamy. */
  function coreAlerts(below) {
    const xs = visIssues().filter(i => i.level !== 'info' && !(i.code === 'rowsBelowFloor' && below));
    return xs.map(i => { const n = alertLine('', i.level === 'error' ? 'error' : 'warn', P.issueText(i), '', i.path ? el('button', { type: 'button', class: 'linkbtn', 'data-goto': i.path, title: 'Pokazuje pole, które trzeba zmienić', onclick: () => goTo(i.path) }, T.issues.goTo + ' →') : null); n.removeAttribute('id'); n.dataset.level = i.level; return n; });
  }
  /** Informacje rdzenia o wyniku (np. skąd wysoki narzut) — ciche linie pod wynikiem, nie ostrzeżenia. */
  const calcNotes = all => { const xs = all.filter(i => i.level === 'info'); return xs.length ? el('div', { class: 'cw-calc-notes', id: 'cwCalcNotes' }, xs.map(i => el('p', { class: 'cw-hint' }, P.issueText(i)))) : null; };
  /** Jedno miejsce na uwagi kroku 4: ostrzeżenia zawsze widoczne (najważniejsze pierwsze), informacje zwinięte, gdy są ostrzeżenia. */
  function problemsBox(items) {
    const rank = n => (n.classList.contains('error') ? 0 : n.classList.contains('warn') ? 1 : 2);
    items = items.flat().filter(Boolean).sort((a, b) => rank(a) - rank(b));
    if (!items.length) return null;
    const isInfo = n => n.classList.contains('info');
    const warn = items.filter(n => !isInfo(n)), info = items.filter(isInfo);
    const shown = warn.length ? warn : info.slice(0, 1), rest = warn.length ? info : info.slice(1);
    const more = rest.length ? el('button', { type: 'button', class: 'linkbtn', id: 'cwProbMore', 'aria-expanded': String(!!S.probOpen), 'aria-controls': 'cwProbRest', title: 'Pokazuje pozostałe informacje (nie wymagają działania)',
      onclick: () => { S.probOpen = !S.probOpen; renderLive(); } }, S.probOpen ? 'ukryj informacje' : 'informacje: ' + rest.length) : null;
    return el('div', { class: 'cw-problems' + (warn.length ? ' warn' : ''), id: 'cwProblems', tabindex: '-1', 'data-warn': String(warn.length) },
      el('div', { class: 'cw-prob-h' }, el('strong', null, warn.length ? 'Do sprawdzenia przed zapisem' + (warn.length > 1 ? ' (' + warn.length + ')' : '') : 'Informacja'), el('span', { class: 'spacer' }), more),
      el('ul', { class: 'cw-prob-list', id: 'cwIssues' }, shown.map(n => el('li', null, n))), rest.length ? el('div', { class: 'cw-prob-rest', id: 'cwProbRest', hidden: S.probOpen ? null : true }, rest) : null);
  }
  const few = n => n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20);
  const nCen = n => n + ' ' + (n === 1 ? 'cena' : few(n) ? 'ceny' : 'cen');
  const andList = xs => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' i ' + xs[xs.length - 1]);
  /** „hurt 1, hurt 2, hurt 3” → „hurt 1–3” (kolejne numery o wspólnym początku nazwy); inaczej zwykła lista. */
  function compactLabels(xs) {
    const m = xs.map(x => /^(.*\D)(\d+)$/.exec(x));
    return xs.length > 1 && m.every((r, i) => r && r[1] === m[0][1] && Number(r[2]) === Number(m[0][2]) + i) ? m[0][1] + m[0][2] + '–' + m[m.length - 1][2] : andList(xs);
  }
  const sep = () => el('span', { class: 'cw-sep', 'aria-hidden': 'true' }, ' · ');
  /** Jedna zwięzła linia uwagi: tylko gdy dotyczy; „dlaczego?” w podpowiedzi (też z klawiatury), opcjonalna akcja. */
  const alertLine = (idc, tone, text, why, extra) => el('p', { class: 'cw-alert ' + tone, id: idc, role: 'status' },
    el('span', { class: 'cw-alert-i', 'aria-hidden': 'true' }, tone.startsWith('info') ? 'i' : '!'),
    el('span', { class: 'cw-alert-t' }, text, why ? [' ', el('span', { class: 'tip cw-why', title: why, tabindex: '0' }, 'dlaczego?')] : null), extra || null);
  /** Zwijana sekcja: krótki nagłówek + streszczenie w jednej linii; domyślnie zwinięta, stan zapamiętany per użytkownik (localStorage). */
  function fold(key, idc, title, sum, tip, body, onOpen) {
    return el('details', { class: 'cw-acc', id: idc, open: S.folds[key] ? true : null,
      ontoggle: ev => { const o = ev.target.open; if (o === S.folds[key]) return; S.folds[key] = o; savePrefs(S); if (o && onOpen) onOpen(); } },
      el('summary', { id: idc + 'S', title: tip }, el('span', { class: 'cw-acc-t' }, title), sum ? el('span', { class: 'cw-acc-s' }, sum) : null),
      el('div', { class: 'cw-acc-b' }, body));
  }
  /** Podsumowanie kroku 4 w jednej–dwóch liniach: ile cen trafi do Selly, cena sklepowa z różnicą, pozostałe pola, okres. Szczegóły są w zwijanych sekcjach. */
  /** „Do Selly trafią 3 ceny”, a gdy zapis opróżnia poziomy wyłączonych rodzajów: „Do Selly: ustawi 2 ceny, opróżni 1”. */
  function saveCount(diff) {
    const set = diff.filter(d => d.changed && !d.cleared).length, clr = diff.filter(d => d.changed && d.cleared).length;
    return !clr ? 'Do Selly ' + (few(set) ? 'trafią ' : 'trafi ') + nCen(set) : 'Zapis w Selly ' + (set ? 'ustawi ' + nCen(set) + ' i ' : '') + 'opróżni ' + nCen(clr);
  }
  function sellySummary(tg, diff) {
    const cfg = S.data.config, changed = diff.filter(d => d.changed).length;
    const label = d => customerLabel(cfg, tg.items.find(i => i.field === d.field).customerId);
    const line = d => label(d) + ' (' + fieldShort(d.field) + (d.cleared ? '' : ', ' + basisOf(d.field)) + '): ' + (d.current ? zl(d.current) : 'brak') + ' → ' + (d.cleared ? 'pusta (rodzaj wyłączony)' : zl(d.target)) + (d.changed ? '' : ' — bez zmian');
    const shop = diff.find(d => d.field === 'price'), rest = diff.filter(d => d !== shop);
    return el('p', { class: 'cw-selly-sum', id: 'cwSellySum' },
      el('strong', { id: 'cwPlanCount', class: changed ? null : 'cw-ok' }, changed ? saveCount(diff) : 'W Selly są już ceny z kalkulacji ✓'),
      changed && changed < diff.length ? ' (pozostałe ' + (diff.length - changed) + ' bez zmian)' : null,
      shop ? el('span', { class: 'cw-sum-prices' }, sep(), el('span', { class: 'tip', title: line(shop), tabindex: '0' }, 'cena sklepowa ', el('strong', null, zl(shop.target)), ' ', el('span', { class: 'cw-delta' }, '(' + (!shop.current ? 'nowa' : delta(shop.target - shop.current)) + ')'))) : null,
      rest.length ? el('span', { class: 'cw-sum-prices' }, sep(), el('span', { class: 'tip', title: rest.map(line).join('\n'), tabindex: '0' }, compactLabels(rest.map(label)))) : null,
      sep(), 'okres: ', el('strong', { id: 'cwSumMonth' }, monthLabel(cfg, curMonth())),
      sep(), tipSpan('ceny za 1 szt.', 'Do Selly trafiają ceny jednej sztuki. Rabaty za ilość (pakiety) daje w Selly grupa rabatowa — „Więcej opcji zapisu” → „Rabaty za ilość”.'));
  }
  /** Kolejne okresy przełączy automat panelu przez API Selly — informacja na ekranie (dawniej osobne okno przed zapisem); „Nie pokazuj ponownie” w tej przeglądarce. */
  function apiWarnNote(tg) {
    const other = !!(tg.unsaved && tg.unsaved.months && tg.unsaved.months.length), compat = !!(S.data.compat && S.data.compat.mode === 'selly'), bySelly = sellyOn();
    const sched = !!(S.data.schedule && S.data.schedule.mode === 'selly') && S.autoOn !== false;
    if (!other || !hurtAuto() || (bySelly && compat) || !(compat || !sched || bySelly) || apiWarnHidden()) return null;
    const hi = hurtInfo(), what = bySelly ? 'cenę sklepową (hurt idzie za nią przez grupę Selly)' : compat ? 'hurt 1–3' : 'cenę sklepową i hurt 1–3';
    return alertLine('cwApiWarn', 'info', [el('strong', null, 'Kolejne okresy zmieni panel sam: '), what + (hi && hi.nextMs ? ', najbliżej ' + ddmm(hi.nextMs) : '') + '. Gdyby się nie udało, dostaniesz e-mail i czerwony kafel na Pulpicie.'],
      'Panel wpisuje ceny okresów przez API Selly. Zmiany po stronie Selly mogą go zatrzymać; wtedy ceny przełączysz przyciskiem „Przełącz teraz”.',
      el('span', { class: 'cw-api-links' }, el('button', { type: 'button', class: 'linkbtn', id: 'cwApiWarnHow', title: 'Otwiera w Ustawieniach cennika sekcję „Kto przełącza okresy cen”', onclick: () => { setTab('settings'); let n = 0; const t = setInterval(() => { const x = document.getElementById('cuCompat'); if (x || ++n > 20) { clearInterval(t); if (x) x.scrollIntoView({ block: 'start' }); } }, 150); } }, 'Jak to działa?'),
        el('button', { type: 'button', class: 'linkbtn', id: 'cwApiWarnHide', title: 'Ukrywa tę informację w tej przeglądarce', onclick: () => { apiWarnHidden(true); renderLive(); } }, 'Nie pokazuj ponownie')));
  }
  /** Uwagi kroku 4 — tylko te, które dotyczą: cena poniżej minimum, inny okres niż bieżący, ceny w Selly inne niż w zapamiętanej kalkulacji. */
  function sellyAlerts(tg, diff) {
    const cfg = S.data.config, below = tg.items.filter(i => i.below).length, changed = diff.filter(d => d.changed).length, ai = autoInfo();
    const belowAll = visRows().filter(r => r.status === 'error').length;
    return [
      !tg.items.some(i => !i.cleared) && offNow().length ? alertLine('cwAllOff', 'warn', [el('strong', null, 'Żaden rodzaj klienta z ceną w Selly nie jest włączony: '), diff.some(d => d.changed) ? 'zapis opróżni ceny hurtowe, a cena sklepowa zostanie bez zmian.' : 'zapis nie zmieni żadnej ceny w Selly.'], 'Włącz rodzaje klientów nad cennikiem („Rodzaje klientów”), żeby kalkulator zapisał ich ceny.')
        : !diff.length ? alertLine('cwNoFields', 'warn', 'Żaden rodzaj klienta nie ma pola ceny w Selly — do sklepu nic nie trafi', 'Pola Selly (cena sklepowa, poziomy 1–3) przypiszesz rodzajom klientów w „Więcej ▾ → Ustawienia cennika” → Rodzaje klientów; sprawdź też, czy rodzaje nie są wyłączone nad cennikiem.') : null,
      below ? alertLine('cwBelowLine', 'warn', [el('strong', null, nCen(below)), ' poniżej ceny minimalnej (' + zlRat(list().floor) + ' netto)'],
        (belowAll > below ? 'W całym cenniku (z pakietami i innymi okresami) poniżej minimum: ' + belowAll + '. ' : '') + 'Sprzedaż z zyskiem mniejszym niż minimalny z ustawień. Zapis takiej ceny zatwierdza w oknie zapisu tylko administrator panelu — albo podnieś cenę.') : null,
      S.month !== S.data.month ? alertLine('cwMonthNote', 'info', 'Podgląd okresu „' + monthLabel(cfg, S.month) + '” — w Selly obowiązuje teraz „' + monthLabel(cfg, S.data.month) + '”',
        'Zakładka okresu to tylko podgląd cennika. Porównanie z Selly i „Zapisz ceny w Selly” dotyczą okresu bieżącego wg kalendarza; ceny kolejnych okresów zmienią się same w dniu ich rozpoczęcia, gdy automat cen produktu jest włączony.',
        el('button', { type: 'button', class: 'linkbtn', id: 'cwMonthCur', title: 'Przełącza cennik na typ miesiąca, który jest teraz wg kalendarza', onclick: () => act.setMonth(S.data.month) }, 'Pokaż bieżący')) : null,
      ai.attention && tg.unsaved.months.length ? alertLine('cwAutoLine', 'warn', ['Zmiana cen wg kalendarza: ', el('strong', null, ai.say[0])], ai.say[1],
        el('button', { type: 'button', class: 'linkbtn', id: 'cwAutoShow', title: 'Rozwija sekcję „Zmiana cen wg kalendarza” z przełącznikiem kontroli',
          onclick: () => { S.folds.auto = true; S.folds.more = true; savePrefs(S); renderLive(); const sw = root.querySelector('#cwAutoSw'); if (sw) sw.focus(); } }, 'Pokaż')) : null,
      jumpNote('cwJump', sellyOn() ? diff.filter(d => d.field === 'price') : diff),
      apiWarnNote(tg),
      diff.length && groupBlocked() && chosenQtys().length ? alertLine('cwGroupBlocked', 'warn', [el('strong', null, 'Rabaty za ilość (pakiety) nie zapiszą się teraz w Selly: '), groupBlocked()], 'Zapisze się tylko cena 1 szt. Grupę rabatową ustawisz w Sprzedaży hurtowej Selly albo zapiszesz z panelu, gdy przyczyna zniknie.') : null,
      aboveNote('cwAboveRetail'),
      stalePlan().length ? alertLine('cwStalePlan', 'warn', [el('strong', null, 'Automat cen ma jeszcze stary plan: '), 'w kolejnym okresie wpisze cenę wyłączonego rodzaju (' + stalePlan().map(x => customerLabel(cfg, x)).join(', ') + '). „Zapisz ceny w Selly” usunie ją z planu.'], 'Plan okresów powstaje przy „Zapisz ceny w Selly”. „Zapamiętaj kalkulację” zapisuje tylko kalkulację w panelu i planu nie zmienia.') : null,
      retailOff() && gate().groupsVerified ? alertLine('cwRetailOffGroup', 'info', 'Rabaty za ilość zostają w Selly bez zmian, bo rodzaj „detaliczny” jest wyłączony', RETAIL_OFF_WHY) : null,
      keptNote('cwKeptNote'), custRiskLine(), singleWarn(),
      diff.length && sellyOn() ? alertLine('cwSellyOnNote', 'info', [el('strong', null, 'Tryb Selly hurtu: '), 'do Selly trafi cena sklepowa; ceny poziomów 1–3 będą puste, a klient z poziomem zapłaci cenę sklepową minus kwotę z grupy rabatowej („Więcej opcji zapisu” → „Hurt w trybie Selly”).'],
        'Ceny hurtowe w tabelach to ceny, które klient zobaczy w sklepie — tylko w Selly nie są zapisane jako ceny poziomów, ale jako rabaty w zł od ceny sklepowej.') : null,
      changed && ai.key !== 'manual' && S.saved && S.saved === snapshotKey() && S.month === S.data.month ? alertLine('cwDrift', 'info', 'W Selly są inne ceny niż w zapamiętanej kalkulacji',
        'Kalkulacja nie zmieniła się od zapamiętania, a w sklepie są inne ceny: ktoś zmienił je ręcznie w Selly, zmienił się okres w kalendarzu albo ceny nie zostały jeszcze zapisane. „Zapisz ceny w Selly” ustawi ceny z kalkulacji.') : null,
    ];
  }
  /**
   * Czego zapis do Selly nie zmienia — jedno źródło dla kroku 4 (lista) i okna zapisu (jedno zdanie z „plain”).
   * Ceny innych okresów prowadzi automat (autoBlock → cenyAuto.js autoSwitchBlock); pozycja „inne okresy” jest tu tylko przy wyłączonym automacie.
   */
  function notItems(tg) {
    const cfg = S.data.config, packs = tg.unsaved.packages, noField = tg.unsaved.customers.map(cid => customerLabel(cfg, cid)), others = tg.unsaved.months.map(m => monthLabel(cfg, m));
    return [
      // zapis grup z panelu odblokowany → pakiety nie są „bez zmian” (groupLine: grupa dobierana przy zapisie); przed sprawdzeniem — jedno zdanie, co blokuje
      packs.length && !gate().groupsVerified ? { id: 'cwNotPacks', short: 'pakiety', plain: 'rabaty za ilość (pakiety od ' + packs.join(', ') + ' szt.) — zapis grupy z panelu czeka na sprawdzenie zapisu w Selly przez administratora', head: 'Rabaty za ilość',
        body: () => [' (pakiety od ' + packs.join(', ') + ' szt.) — w Selly daje je ', tipSpan('grupa rabatowa', 'Selly nie przechowuje cen pakietów przy produkcie — rabat ilościowy daje grupa rabatowa „Rabaty wg ilości” (Sprzedaż hurtowa).'),
          '. Panel sam dobierze grupę, gdy administrator sprawdzi zapis grup na produkcie testowym (Więcej ▾ → Ustawienia cennika → Sprawdzenie zapisu w Selly); do tego czasu grupa w Selly zostaje bez zmian.'] } : null,
      noField.length ? { id: 'cwNoField', short: compactLabels(noField), plain: (noField.length === 1 ? 'cena dla: ' : 'ceny dla: ') + andList(noField) + ' (brak pola w Selly)', head: andList(noField),
        body: () => [' — ', tipSpan('Selly ma cenę sklepową i 3 poziomy cen', 'Klient z indywidualnym rabatem: procent ustawia się w Selly w karcie klienta (Poziom cen → Indywidualny rabat), nie przy produkcie. Przypisanie pól Selly do rodzajów klientów zmienisz w „Więcej ▾ → Ustawienia cennika” → Rodzaje klientów.'), ', więc ' + (noField.length === 1 ? 'ta cena zostaje' : 'te ceny zostają') + ' w kalkulacji.'] } : null,
      // ceny innych okresów wpisuje panel w dniu startu okresu („Przełączanie cen okresów”, modules/priceHurt.js) — pozycja tylko, gdy przełączanie nie działa
      others.length && !(S.data.schedule && S.data.schedule.mode === 'selly') && !hurtAuto() ? { id: 'cwNotMonths', short: 'inne okresy', plain: 'ceny innych okresów (' + others.join(', ') + ') — przełączanie cen okresów nie działa', head: 'Ceny innych okresów',
        body: () => [' (' + others.join(', ') + ') — ', tipSpan('przełączanie cen okresów nie działa', S.autoOn === false ? 'Zmiana cen wg kalendarza jest wyłączona dla tego produktu.'
          : String((S.data.hurt && S.data.hurt.why) || 'Panel wpisuje ceny okresów w dniu ich startu, gdy administrator potwierdzi format cen poziomów (Więcej ▾ → Ustawienia cennika).')), '; po zmianie okresu zapisz ceny ponownie.'] } : null,
      // poziomy hurtowe w kolejnych okresach przełącza panel (modules/priceHurt.js) — tu tylko, gdy przełączanie jest wyłączone (administrator / przełącznik produktu)
      others.length && !hurtAuto() && S.data.schedule && S.data.schedule.mode === 'selly' && ['discount_price_level_1', 'discount_price_level_2', 'discount_price_level_3'].some(f => Object.values(S.data.mapping.customers).includes(f))
        ? { id: 'cwNotLevels', short: 'hurt w innych okresach', plain: 'poziomy hurtowe 1–3 w innych okresach (' + others.join(', ') + ') — automatyczne przełączanie jest wyłączone', head: 'Poziomy hurtowe w innych okresach',
          body: () => [' (' + others.join(', ') + ') — ', tipSpan('przełączanie przez panel jest wyłączone', S.autoOn === false ? 'Zmiana cen wg kalendarza jest wyłączona dla tego produktu.'
            : String((S.data.hurt && S.data.hurt.why) || 'Panel przełącza poziomy 1–3 o północy początku okresu, gdy administrator włączy tę funkcję (Więcej ▾ → Ustawienia cennika).')), '; w Selly zostają poziomy zapisane teraz.'] } : null,
      { id: 'cwNotOmni', short: 'Omnibus', plain: 'oznaczenie wyprzedaży i cena poprzednia (Omnibus)', head: 'Oznaczenie wyprzedaży i cena poprzednia',
        body: () => [' (', tipSpan('Omnibus', 'Cena poprzednia i oznaczenie „wyprzedaż” mają skutki prawne (najniższa cena z 30 dni) — zmieniasz je świadomie w polach produktu.'), ') — bez zmian.'] },
      S.data.product.hasVariants ? { id: 'cwVariants', short: 'warianty', plain: 'ceny wariantów', head: 'Ceny wariantów', body: () => ' (zakładka „Warianty”) — bez zmian.' } : null,
    ].filter(Boolean);
  }
  const vatSpan = () => tipSpan('Do Selly trafiają ceny brutto, VAT ' + bpPct(S.cfg.vatBp) + ' z produktu',
    'Do Selly trafiają ceny brutto liczone stawką VAT produktu (' + bpPct(S.cfg.vatBp) + ')' + (S.data.mapping.levelBasis === 'net' ? '; poziomy 1–3 — netto, zgodnie z ustawieniem poziomów w Selly.' : '.') + ' W tabelach kalkulatora podstawą jest cena netto.');
  /** Pakiety a grupa rabatowa Selly: plan progów do grupy „Rabaty wg ilości” (zapis grupy z panelu czeka na potwierdzenie budowy formularza Selly). */
  // ── pakiety własne produktu (edytor w „Rabaty za ilość”): szablon = pakiety profilu; serwer sprawdza te same reguły (PS.packageIssues) ──
  const pkgRows = () => (S.packages || S.data.config.packages || []).map(p => ({ qty: p.qty, discountBp: p.discountBp }));
  /** Zastosuj pakiety (null = z profilu): tylko gdy przechodzą reguły rdzenia; inaczej komunikat przy edytorze, cennik bez zmian. */
  function setPackages(next, group) {
    if (next) {
      const sorted = next.slice().sort((a, b) => a.qty - b.qty);
      const bad = PS.packageIssues(PS.effectiveConfig(S.data.config, S.data.product.vatBp, sorted));
      if (bad.length) { S.pkgNote = bad.slice(0, 3).join(' '); renderLive(); return false; }
      next = sorted;
    }
    S.pkgNote = ''; S.packages = next; dropOverrides(); S.amounts = {}; change(group || 'packages');
    return true;
  }
  /** Operacje na pakietach własnych produktu — wspólne dla edytora „Rabaty za ilość” i kolumny „Pakiet” w macierzy. Walidacja: liczba sztuk
   *  całkowita ≥ 2, bez powtórzeń (komunikat zamiast cichego scalenia), ≤ PS.MAX_PACKS progów; reszta reguł (rabat rośnie z ilością) — setPackages. */
  const pkgOps = {
    setQty(i, raw) {
      const r = pkgRows(), t = String(raw).trim();
      const v = /^\d{1,8}$/.test(t) ? Number(t) : NaN;
      if (!Number.isFinite(v) || v < 2) { S.pkgNote = 'Próg pakietu: liczba całkowita sztuk (od 2).'; renderLive(); return false; }
      if (r.some((p, k) => k !== i && p.qty === v)) { S.pkgNote = 'Pakiet „od ' + v + ' szt.” już jest — wpisz inną liczbę sztuk.'; renderLive(); return false; }
      if (r[i].qty === v) { S.pkgNote = ''; renderLive(); return true; }
      // Zmiana liczby sztuk może przestawić próg w kolejności (np. 600 → 50). Rabaty zostają przy pozycjach: progi rosnąco, rabaty rosnąco —
      // najmniejszy rabat przy najmniejszym progu (inaczej reguła „rabat rośnie z ilością” odrzuciłaby zmianę).
      const qtys = r.map((p, k) => (k === i ? v : p.qty)).sort((a, b) => a - b);
      const discs = r.map(p => p.discountBp).sort((a, b) => a - b);
      return setPackages(qtys.map((q, k) => ({ qty: q, discountBp: discs[k] })), 'pkg:' + i + ':qty');
    },
    setDiscount(i, raw) {
      const t = String(raw).trim().replace(',', '.'), r = pkgRows();
      const v = /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : NaN;
      if (!Number.isFinite(v)) { S.pkgNote = 'Rabat pakietu: liczba z najwyżej dwoma miejscami po przecinku.'; renderLive(); return false; }
      r[i] = { ...r[i], discountBp: v };
      return setPackages(r, 'pkg:' + i + ':discountBp');
    },
    add() {
      const r = pkgRows();
      if (r.length >= PS.MAX_PACKS) { S.pkgNote = 'Najwyżej ' + PS.MAX_PACKS + ' pakietów.'; renderLive(); return false; }
      const last = r[r.length - 1] || { qty: 5, discountBp: 0 }, used = new Set(r.map(p => p.qty));
      let qty = Math.min(Number(P.MAX_QTY), last.qty * 2);
      while (used.has(qty) && qty < Number(P.MAX_QTY)) qty++;
      return setPackages(r.concat({ qty, discountBp: Math.min(10000, last.discountBp + 100) }), 'pkg:add');
    },
    del(i) {
      const r = pkgRows(), gone = r[i];
      if (!gone) return false;
      const ok = setPackages(r.filter((_, k) => k !== i), 'pkg:del');
      if (ok) S.pkgUndo = { qty: gone.qty };   // „Cofnij” przy macierzy = krok historii (to samo co Ctrl+Z)
      if (ok) renderLive();
      return ok;
    },
  };
  function packageEditor() {
    const rows = pkgRows(), own = !!S.packages, pctIn = bp => (bp / 100).toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
    const commit = (i, key, raw) => (key === 'qty' ? pkgOps.setQty(i, raw) : pkgOps.setDiscount(i, raw));
    const inp = (i, key, val, label) => el('input', { type: 'text', inputmode: key === 'qty' ? 'numeric' : 'decimal', class: 'cw-pkged-in', id: 'cwPkg_' + i + '_' + key, value: val, 'aria-label': label,
      title: key === 'qty' ? 'Od ilu sztuk działa ten próg (Enter albo wyjście z pola zapisuje zmianę)' : 'Rabat pakietu w % od ceny 1 szt. (rośnie z ilością; Enter zapisuje)',
      onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); commit(i, key, ev.target.value); } else if (ev.key === 'Escape') { ev.target.value = val; ev.target.blur(); } },
      onchange: ev => commit(i, key, ev.target.value) });
    // przeciąganie prawym przyciskiem: wartość w polu zmienia się na żywo, zapis (jedno zdarzenie change) po puszczeniu = jeden krok cofania
    const pctParse = x => { const t = String(x).trim().replace(',', '.'); return /^\d+(\.\d{1,2})?$/.test(t) ? BigInt(Math.round(Number(t) * 100)) : null; };
    const scrubIn = (node, key) => scrubField(node, key === 'qty' ? { parse: x => (/^\d{1,8}$/.test(String(x).trim()) ? BigInt(String(x).trim()) : null), format: v => String(v), min: 2n, onValue: v => { node.value = String(v); } }
      : { parse: pctParse, format: v => pctIn(Number(v)), min: 0n, max: 10000n, onValue: v => { node.value = pctIn(Number(v)); } });
    return el('div', { class: 'cw-pkged', id: 'cwPkg' },
      el('p', { class: 'cw-hint' }, el('strong', { id: 'cwPkgSrc', class: 'tip', title: own ? 'Ten produkt ma własne progi pakietów — zapisują się z kalkulacją; profil konfiguracji ich nie zmienia' : 'Progi z profilu konfiguracji (szablon dla nowych kalkulacji) — zmiana tutaj utworzy pakiety własne tego produktu' },
        own ? 'Pakiety własne produktu' : 'Pakiety z profilu'), ' — zmień próg lub rabat, dodaj albo usuń próg.'),
      el('table', { class: 'cw-diff-t cw-pkged-t', id: 'cwPkgT' },
        el('thead', null, el('tr', null, el('th', { title: 'Od ilu sztuk w zamówieniu' }, 'Od (szt.)'), el('th', { class: 'n', title: 'Rabat pakietu w % od ceny 1 szt. (dla każdego rodzaju klienta jak w macierzy)' }, 'Rabat %'), el('th', { title: 'Usuń' }, ''))),
        el('tbody', null, rows.map((p, i) => el('tr', null,
          el('td', null, scrubIn(inp(i, 'qty', String(p.qty), 'Próg pakietu ' + (i + 1) + ' (sztuk)'), 'qty')),
          el('td', { class: 'n' }, scrubIn(inp(i, 'discountBp', pctIn(p.discountBp), 'Rabat pakietu ' + (i + 1) + ' (%)'), 'discountBp')),
          el('td', null, el('button', { type: 'button', class: 'ghost small', id: 'cwPkgDel_' + i, title: 'Usuwa próg „od ' + p.qty + ' szt.”', onclick: () => pkgOps.del(i) }, 'Usuń')))))),
      el('div', { class: 'cw-opts' },
        el('button', { type: 'button', class: 'secondary small', id: 'cwPkgAdd', disabled: rows.length >= PS.MAX_PACKS ? true : null, title: rows.length >= PS.MAX_PACKS ? 'Najwyżej ' + PS.MAX_PACKS + ' progów' : 'Dodaje próg o 2× większej ilości i rabacie o 1 punkt procentowy większym niż ostatni',
          onclick: () => pkgOps.add() }, 'Dodaj próg'),
        own ? el('button', { type: 'button', class: 'ghost small', id: 'cwPkgReset', title: 'Wraca do pakietów z profilu konfiguracji (szablon)', onclick: () => setPackages(null, 'pkg:reset') }, 'Przywróć pakiety z profilu') : null),
      S.pkgNote ? el('p', { class: 'notice warn cw-small', id: 'cwPkgNote', role: 'alert' }, S.pkgNote) : null);
  }
  // ── „Wczytaj gotową grupę…”: progi grupy „wg ilości” z Selly → pakiety produktu (podgląd do zapisu). Zapis cen przypina produkt do TEJ grupy bez jej zmiany,
  //    gdy progi kalkulacji = progi grupy (preferGroupId; serwer sprawdza odczytem karty); po zmianie pakietów — zwykła ścieżka (identyczna / nowa grupa).
  //    Mapowanie (PS.packagesFromGroup): rabat pakietu = rabat detalu (procent wprost, kwota → % ceny 1 szt.); grupy z innymi rabatami poziomów 1–3
  //    nie da się wyrazić 1:1 — ostrzeżenie, a „w Selly” przy pakietach pokazuje różnice jak zawsze.
  const NOTE_TEXT = { levels: 'grupa ma inne rabaty dla poziomów 1–3 niż dla klienta detalicznego — kalkulator daje jeden rabat % pakietu wszystkim rodzajom klientów',
    mixed: 'grupa łączy rabaty procentowe i kwotowe', approx: 'rabat kwotowy przeliczony na % ceny 1 szt. (do 0,01 %)', nonint: 'pominięto progi, które nie są liczbą całkowitą od 2 szt.',
    nodetal: 'próg bez rabatu dla klienta detalicznego — pakiet 0 %', nounit: 'brak ceny 1 szt. do przeliczenia rabatu kwotowego — próg pominięty', empty: 'grupa nie ma progów do wczytania' };
  const cellShort = c => (c && centsOf(c.val) ? '−' + String(c.val).replace('.', ',').replace(/,00$/, '') + (c.typ === 'procent' ? ' %' : ' zł') : '0');
  /** Skrót progów: „od 50: −2 % · od 100: −4 %” (detal); „+ poziomy”, gdy poziomy 1–3 mają własne rabaty. */
  const tierShort = ts => (ts && ts.length ? ts.map(t => 'od ' + Number(t.min) + ': ' + cellShort((t.cells || {}).price)).join(' · ') + (ts.some(t => Object.keys(t.cells || {}).some(k => k !== 'price')) ? ' (+ poziomy)' : '') : 'progi nieznane');
  async function openGroupPicker() {
    const st = S.gpick = { loading: true, rows: null, err: '' };
    renderLive();
    try {
      let d = await api('price:groupsList', {});
      for (let i = 0; i < 3 && d.pending && !d.limited; i++) d = await api('price:groupsList', {});   // indeks progów porcjami (≤ 8 kart na wywołanie)
      st.rows = (d.rows || []).filter(r => r.kind === 'qty' || r.kind === '');
    } catch (e) { st.err = (e && e.message) || 'błąd'; }
    st.loading = false;
    if (S.gpick === st) { renderLive(); const sel = document.getElementById('cwGroupPick'); if (sel) sel.focus(); }
  }
  async function pickGroup(gid) {
    if (!gid) return;
    let g;
    try { g = await api('price:groupsGet', { groupId: gid }); } catch (e) { flash('', 'Nie udało się wczytać grupy: ' + ((e && e.message) || 'błąd'), 'error'); return; }
    if (!g.quantity) { flash('', 'Grupa „' + g.name + '” nie jest grupą „Rabaty wg ilości” — nie ma progów do wczytania.', 'error'); return; }
    const it = targets().items.find(i => i.field === 'price'), unit = it ? it.valueGr : S.data.product.prices.price;
    const r = PS.packagesFromGroup(g.tiers, unit);
    if (!r.packages.length) { flash('', 'Grupa „' + g.name + '” nie ma progów, które da się wczytać do kalkulatora (' + r.notes.map(n => NOTE_TEXT[n] || n).join('; ') + ').', 'error'); return; }
    // dopasowanie do zaokrąglonych cen kalkulatora: rabaty, przy których progi z kalkulacji są IDENTYCZNE z grupą (np. grupa panelu z 2 / 4 / 6 %)
    const a = coreArgs();
    if (a) { try { r.packages = PS.fitGroupPackages(g.tiers, r.packages, r.mode, { config: S.data.config, vatBp: S.data.product.vatBp, mapping: S.data.mapping, month: curMonth(), input: a.input, options: a.options, skip: skipNow() }).packages; } catch (e) { /* zostaje przybliżenie */ } }
    if (!setPackages(r.packages, 'pkg:group')) return;   // reguły pakietów (rabat rośnie z ilością) — komunikat przy edytorze
    S.groupMode = r.mode; S.groupModeSet = true; S.groupOff = {};
    S.loadedGroup = { id: String(g.id), name: g.name, tiers: g.tiers, notes: r.notes, products: g.productsN, osa: g.osa };
    S.gpick = null;
    renderLive();
  }
  function groupPicker() {
    const st = S.gpick;
    if (!st) return el('div', { class: 'cw-opts', id: 'cwGroupPickBox' }, el('button', { type: 'button', class: 'secondary small', id: 'cwGroupPickBtn',
      title: 'Wczytuje progi istniejącej grupy rabatowej „wg ilości” z Selly do pakietów tego produktu (podgląd — nic się nie zapisuje do czasu „Zapisz ceny w Selly”)', onclick: () => openGroupPicker() }, 'Wczytaj gotową grupę…'),
      el('a', { href: '#/grupy-rabatowe', class: 'btn-quiet', title: 'Wszystkie grupy rabatowe: progi, produkty w grupach, porządki' }, 'Zarządzaj grupami'));
    if (st.loading) return el('p', { class: 'cw-hint', id: 'cwGroupPickBox' }, 'Wczytuję grupy rabatowe z Selly…');
    if (st.err) return el('p', { class: 'notice error cw-small', id: 'cwGroupPickBox', role: 'alert' }, 'Nie udało się wczytać grup rabatowych: ' + st.err + ' ', el('button', { type: 'button', class: 'linkbtn', onclick: () => openGroupPicker() }, 'Spróbuj ponownie'));
    const opt = r => el('option', { value: r.id, title: tierShort(r.tiers) }, r.name + ' — ' + tierShort(r.tiers) + ' · ' + r.products + ' prod.');
    const panel = st.rows.filter(r => r.osa), own = st.rows.filter(r => !r.osa);
    return el('div', { class: 'cw-opts', id: 'cwGroupPickBox' },
      el('select', { id: 'cwGroupPick', class: 'cw-group-pick', 'aria-label': 'Wczytaj gotową grupę rabatową', title: 'Grupy „wg ilości” z Selly: skrót progów (rabat klienta detalicznego) i liczba produktów w grupie (kopia panelu)',
        onchange: ev => pickGroup(ev.target.value) },
        el('option', { value: '' }, st.rows.length ? 'Wczytaj gotową grupę…' : 'Brak grup „wg ilości” w Selly'),
        panel.length ? el('optgroup', { label: 'Grupy panelu (OSA:)' }, panel.map(opt)) : null,
        own.length ? el('optgroup', { label: 'Twoje grupy w Selly' }, own.map(opt)) : null),
      el('button', { type: 'button', class: 'ghost small', id: 'cwGroupPickCancel', onclick: () => { S.gpick = null; renderLive(); } }, 'Anuluj'));
  }
  /** Po wczytaniu grupy: czy zapis przypnie produkt do niej bez zmian (progi kalkulacji = progi grupy), a jeśli nie — dlaczego. */
  function loadedGroupNote() {
    const lg = S.loadedGroup;
    if (!lg) return null;
    const pt = planTiers(), same = pt !== null && PS.tiersEqual(pt, lg.tiers);
    const head = 'Wczytano grupę »' + lg.name + '« (nr ' + lg.id + ', produktów: ' + lg.products + ')';
    const drop = el('button', { type: 'button', class: 'linkbtn', id: 'cwLoadedDrop', title: 'Zapomina wczytaną grupę (pakiety zostają; cofniesz je Ctrl+Z)', onclick: () => { S.loadedGroup = null; renderLive(); } }, 'Zapomnij');
    if (same) return el('p', { class: 'notice ok cw-small', id: 'cwLoaded' }, '✓ ' + head + ': progi kalkulacji są identyczne z grupą — „Zapisz ceny w Selly” przypnie produkt do tej grupy bez jej zmiany. ', drop);
    const why = lg.notes.map(n => NOTE_TEXT[n]).filter(Boolean);
    return el('div', { class: 'notice warn cw-small', id: 'cwLoaded', role: 'status' }, el('strong', null, head + ': kalkulator nie odtworzy jej 1:1. '),
      (why.length ? why.join('; ') : 'rabaty z kalkulacji (ceny poziomów, zaokrąglenia, rodzaj rabatu) różnią się od progów grupy') + '. ',
      'Zapis cen przypnie produkt do grupy o identycznych progach albo utworzy nową „OSA: …” — grupa »' + lg.name + '« zostanie bez zmian. Różnice cen pakietów widać przy „w Selly” w cenniku. ', drop);
  }
  function groupBlock() {
    const l = list(), packs = l.tiers.filter(x => !x.implicit);
    if (!packs.length) return fold('group', 'cwGroup', 'Rabaty za ilość — pakiety', 'brak progów', 'Progi ilościowe („od 50 szt.”) tego produktu — dodaj próg albo wczytaj gotową grupę', [groupPicker(), packageEditor()], () => renderLive());
    const gid = S.data.product.discountGroupId;
    const chosen = packs.filter(x => !S.groupOff[String(x.qty)]).map(x => Number(x.qty));
    const plan = S.folds.group && PS.groupPlan ? PS.groupPlan(l, S.cfg, S.data.mapping, curMonth(), chosen) : null;   // zwinięta sekcja = bez liczenia planu
    return fold('group', 'cwGroup', 'Rabaty za ilość — grupa rabatowa', chosen.length + ' z ' + packs.length + ' ' + (packs.length === 1 ? 'progu' : 'progów'),
      'Progi ilościowe („od 50 szt.”) Selly trzyma w grupie rabatowej, nie przy produkcie — tu zmieniasz progi tego produktu, wybierasz progi do grupy i widzisz, jakie rabaty dadzą ceny z kalkulacji', [
        groupPicker(), loadedGroupNote(),
        packageEditor(),
        el('p', { class: 'cw-hint' }, 'Rabat za ilość Selly bierze z ', el('a', { href: '#/grupy-rabatowe', title: 'Grupy rabatowe: lista, progi, produkty w grupach, porządki (w Selly: Asortyment → Sprzedaż hurtowa)' }, 'grupy rabatowej'), gid ? ' — ten produkt jest w grupie nr ' + gid + '. ' : ' — ten produkt nie ma jeszcze grupy. ',
          tipSpan('Grupa jest wspólna dla produktów', 'Grupa typu „Rabaty wg ilości”: próg × (klient detaliczny, poziomy 1–3). Jest wspólna dla wszystkich produktów, które do niej należą — zmiana jej progów zmienia ceny każdego z nich.'), '.'),
        el('div', { class: 'cw-opts', id: 'cwGroupTiers' }, el('span', { class: 'cw-in-l' }, 'Progi do grupy:'), packs.map(x => toggleSwitch({ id: 'cwGroupT_' + x.qty, label: qtyLabel(x.qty), checked: !S.groupOff[String(x.qty)], tip: 'Czy próg „od ' + x.qty + ' szt.” ma trafić do grupy rabatowej w Selly',
          onChange: v => { S.groupOff = { ...S.groupOff, [String(x.qty)]: !v }; renderLive(); } }))),
        !plan ? null : plan.rows.length ? [el('div', { class: 'cw-scroll' }, el('table', { class: 'cw-diff-t', id: 'cwGroupT' },
          el('thead', null, el('tr', null, el('th', { title: 'Próg: minimalna liczba sztuk w zamówieniu' }, 'Od (szt.)'), plan.columns.map(c => el('th', { class: 'n', title: 'Kolumna grupy rabatowej w Selly: ' + PS.FIELD_LABEL[c.field] + ' — rabat od ceny 1 szt. tego rodzaju klienta (' + basisOf(c.field) + ')' + (c.basis ? '. Rodzaj wyłączony dla produktu — rabaty jak dla klienta detalicznego.' : '') }, c.basis ? [customerLabel(S.data.config, S.data.mapping.clear[c.field]), el('span', { class: 'cw-where' }, 'jak detaliczny')] : customerLabel(S.data.config, c.customerId))))),
          el('tbody', null, plan.rows.map(r => el('tr', null, el('td', null, String(r.qty)), r.cells.map(c => el('td', { class: 'n', title: 'Cena 1 szt.: ' + zl(c.unitGr) + ' → cena w pakiecie: ' + zl(c.packGr) + '. Rabat kwotowy trafia dokładnie; rabat ' + bpPct(c.pctBp) + ' dałby ' + zl(c.pctPriceGr) + (c.pctDiffGr ? ' (różnica ' + delta(c.pctDiffGr) + ' przy zaokrągleniu do grosza)' : ' (bez różnicy)') },
            '−' + zl(c.amountGr), el('span', { class: 'cw-l2' }, bpPct(c.pctBp) + (c.pctDiffGr ? ' · ' + delta(c.pctDiffGr) : ''))))))))),
        el('p', { class: 'cw-hint' }, tipSpan('W komórce: rabat na sztuce w zł, pod spodem w %', 'Rabat kwotowy trafia w cenę z kalkulacji co do grosza; pod spodem ten sam rabat w % i różnica groszowa, gdyby Selly zaokrąglał do grosza.'), '. Proponowana nazwa grupy: ', el('strong', { id: 'cwGroupName' }, plan.name), '.')] : el('p', { class: 'cw-hint' }, 'Nie wybrano żadnego progu.'),
        groupWrite(chosen)], () => renderLive());
  }
  /** „Bez sprzedaży pojedynczych sztuk”: pole Selly „Minimalna ilość w zamówieniu” (karta produktu → Magazyn) = najmniejszy pakiet; wyłączenie = 1 szt.
   *  Zapis od razu (z potwierdzeniem), osobno od zapisu cen — cena 1 szt. dalej trafia do Selly, bo od niej Selly liczy rabaty za ilość. */
  function singleParts() {
    const p = S.data.product, min = Number(p.qtyMin) || 0, l = list(), packs = l ? l.tiers.filter(x => !x.implicit).map(x => Number(x.qty)).filter(q => q > 1) : [];
    const first = packs.length ? Math.min(...packs) : 0, on = min > 1, n = v => String(v).replace('.', ',');
    if (!on && !first) return { sw: null, warn: null };
    const canW = canWriteSection('produkty');
    // zapis minimum w Selly (z potwierdzeniem); target 1 = sprzedaż od 1 szt.
    const setMin = (target, title, text) => confirmDialog({ id: 'cwNoSingleDlg', write: 'produkty', title, body: el('p', null, text),
      confirmLabel: 'Zapisz w Selly: od ' + target + ' szt.',
      onConfirm: async () => {
        await api('products:update', { id, fields: { quantity_minimum: target } });
        S.data.product.qtyMin = target > 1 ? target : 0;
        flash('', target > 1 ? 'W Selly od ' + target + ' szt.' : 'Sprzedaż pojedynczych sztuk przywrócona');
      } }).then(() => { if (alive) renderLive(); });
    const sw = toggleSwitch({ id: 'cwNoSingle', label: 'Bez sprzedaży pojedynczych sztuk' + (on ? ' — w Selly od ' + n(min) + ' szt.' : ''), checked: on,
      tip: 'Ustawia w Selly „Minimalną ilość w zamówieniu” (karta produktu → Magazyn) na najmniejszy pakiet' + (first ? ' (' + first + ' szt.)' : '') + '. Wyłączone: od 1 szt. Cena 1 szt. dalej trafia do Selly — od niej Selly liczy rabaty za ilość.',
      onChange: () => (on ? setMin(1, 'Przywrócić sprzedaż pojedynczych sztuk?', 'W Selly minimalna ilość w zamówieniu wróci do 1 szt.')
        : setMin(first, 'Wyłączyć sprzedaż pojedynczych sztuk?', 'W Selly minimalna ilość w zamówieniu będzie ' + first + ' szt. (najmniejszy pakiet). Klient nie kupi mniej; ceny się nie zmieniają.')) });
    if (!canW) { sw.input.disabled = true; sw.title = 'Brak prawa zmian w Produktach'; }
    // Pilnowanie, żeby po klikaniu (usunięty / zmieniony pakiet, próg wyłączony z grupy) produkt nie został bez sensownej ceny przy minimum
    const fix = (label, target, title, text) => (canW ? el('button', { type: 'button', class: 'ghost small', write: 'produkty', onclick: () => setMin(target, title, text) }, label) : null);
    let warn = null;
    if (on && !first) warn = alertLine('cwNoSingleNoPack', 'warn', 'W Selly sprzedaż od ' + n(min) + ' szt., a kalkulacja nie ma już pakietów — klient zapłaci cenę 1 szt. przy każdej ilości.',
      'Minimalna ilość w Selly zostaje, dopóki jej nie zmienisz. Bez pakietu nie ma ceny „od ' + n(min) + ' szt.”, więc obowiązuje cena 1 szt.',
      fix('Przywróć od 1 szt.', 1, 'Przywrócić sprzedaż pojedynczych sztuk?', 'Kalkulacja nie ma pakietów — minimalna ilość w Selly wróci do 1 szt.'));
    else if (on && min !== first) warn = alertLine('cwNoSingleMismatch', 'warn', 'W Selly sprzedaż od ' + n(min) + ' szt., a najmniejszy pakiet to ' + first + ' szt. — ' +
      (min < first ? 'od ' + n(min) + ' do ' + (first - 1) + ' szt. klient zapłaci cenę 1 szt.' : 'pakiety poniżej ' + n(min) + ' szt. się nie sprzedadzą.'),
      'Minimalna ilość w Selly nie zmienia się sama, gdy zmieniasz pakiety w kalkulacji.',
      fix('Ustaw od ' + first + ' szt.', first, 'Dopasować minimum do najmniejszego pakietu?', 'W Selly minimalna ilość w zamówieniu będzie ' + first + ' szt.'));
    else if (on && S.groupOff[String(first)]) warn = alertLine('cwNoSingleOff', 'warn', 'Próg „od ' + first + ' szt.” jest wyłączony z grupy rabatowej — przy minimalnej ilości klient zapłaci cenę 1 szt., nie cenę pakietu.',
      'Włącz ten próg w „Więcej opcji zapisu” → „Rabaty za ilość” → „Progi do grupy” albo zmień minimum.');
    return { sw: el('span', { id: 'cwNoSingleBox' }, sw), warn };
  }
  let spMemo = null;   // jeden zestaw na przerysowanie (przełącznik przy cenniku, uwaga w „Do sprawdzenia”)
  const singleMemo = () => { const l = list(); if (!spMemo || spMemo.l !== l || spMemo.t !== renderTick) spMemo = { l, t: renderTick, v: singleParts() }; return spMemo.v; };
  const singleSwitch = () => singleMemo().sw, singleWarn = () => singleMemo().warn;
  let renderTick = 0;
  /** Zapis progów do grupy rabatowej Selly: tryb rabatu, przycisk „Zapisz progi w Selly…” (bramka: potwierdzenie administratora + Strażnik Selly). */
  function groupWrite(chosen) {
    const g = gate();
    const off = !g.groupsVerified;
    const why = off ? 'Zapis progów do grup rabatowych jest wyłączony, dopóki administrator nie potwierdzi go po sprawdzeniu na produkcie testowym (ID ' + g.testProductId + ')'
      : retailOff() ? RETAIL_OFF_WHY : !chosen.length ? 'Zaznacz co najmniej jeden próg' : !S.data.live ? 'Brak połączenia z Selly' : '';
    const mode = el('div', { class: 'cw-opts', id: 'cwGroupMode' },
      el('span', { class: 'cw-in-l tip', title: 'Kwota: rabat na sztuce w zł — cena w pakiecie wychodzi taka jak w kalkulacji co do grosza. Procent: rabat w % (do 0,01 %) — możliwa różnica groszowa, widoczna w tabeli.' }, 'Rabat w grupie:'),
      segmented({ id: 'cwGroupModeSeg', label: 'Rodzaj rabatu w grupie', value: S.groupMode || 'kwota', options: [['kwota', 'kwota (zł)', 'Rabat w zł na sztuce — cena końcowa = kalkulacja'], ['procent', 'procent', 'Rabat w % do 0,01 % — możliwa różnica groszowa']],
        onChange: v => { S.groupMode = v; S.groupModeSet = true; renderLive(); } }));
    const btn = el('button', { type: 'button', class: 'secondary', id: 'cwGroupSave', write: 'produkty', disabled: why ? true : null,
      title: why || 'Pokazuje, do której grupy rabatowej trafi produkt (istniejąca o identycznych progach albo nowa), i zapisuje po potwierdzeniu', onclick: () => openGroupSave(chosen) }, 'Zapisz progi w Selly…');
    // odblokowanie zapisu grup: „Więcej ▾ → Ustawienia cennika → Sprawdzenie zapisu w Selly” (cenySprawdzenie.js, po zgodnym zapisie próbnym)
    return el('div', { id: 'cwGroupWrite' }, mode, el('div', { class: 'cw-opts' }, btn),
      off ? el('p', { class: 'cw-hint', id: 'cwGroupWhy' }, 'Zapis grupy z panelu jest jeszcze wyłączony — czeka na „Sprawdzenie zapisu w Selly” przez administratora (Więcej ▾ → Ustawienia cennika). Do tego czasu ustaw grupę w ', el('a', { href: '#/hurt' }, 'Sprzedaży hurtowej'), '.') : null);
  }
  async function openGroupSave(chosen) {
    const base = { id, inputs: jsonInputs(), month: curMonth(), qtys: chosen, mode: S.groupMode || 'kwota', cfgVersion: S.data.version, ...profArg() };
    let plan;
    try { plan = await api('price:groupPlan', { ...base, ...(S.loadedGroup ? { groupId: S.loadedGroup.id } : {}) }); } catch (e) { flash('', 'Nie udało się przygotować zapisu grupy: ' + (e.message || 'błąd'), 'error'); return; }
    const admin = isAdminNow(), cur = plan.groups.find(x => x.current);
    const opts = plan.groups.filter(x => x.same).map(x => ({ value: 'match:' + x.id, label: 'Przypisz do istniejącej grupy „' + x.name + '” (nr ' + x.id + ', identyczne progi, produktów: ' + x.products + ') — grupa bez zmian' }));
    opts.push({ value: 'new', label: 'Utwórz nową grupę „' + plan.newName + '” i przypisz do niej ten produkt' });
    if (admin && cur && cur.quantity && !cur.same) opts.push({ value: 'update:' + cur.id, label: 'Zmień progi obecnej grupy „' + cur.name + '” (nr ' + cur.id + ') — zmieni ceny WSZYSTKICH jej produktów: ' + cur.products, shared: cur.products });
    const radios = opts.map((o, i) => el('label', { class: 'cw-chk' }, el('input', { type: 'radio', name: 'cwGroupTarget', value: o.value, checked: i === 0 ? true : null }), ' ' + o.label));
    const shared = el('input', { type: 'checkbox', id: 'cwGroupShared' });
    const tierText = plan.tiers.map(t => 'od ' + t.min + ' szt.: ' + Object.entries(t.cells).map(([f, c]) => PS.FIELD_LABEL[f] + ' −' + c.val + (c.typ === 'procent' ? ' %' : ' zł')).join(', ')).join('; ');
    const body = el('div', null,
      el('p', null, 'Progi do zapisu (' + (plan.mode === 'procent' ? 'rabat %' : 'rabat w zł na sztuce') + '): ' + tierText + '.'),
      el('div', { id: 'cwGroupTargets' }, radios),
      opts.some(o => o.shared !== undefined) ? el('label', { class: 'cw-chk' }, shared, ' Rozumiem, że zmiana wspólnej grupy zmienia ceny wszystkich jej produktów') : null,
      plan.canWrite ? null : el('div', { class: 'notice warn' }, plan.why),
      el('p', { class: 'muted small' }, 'Po zapisie odczytamy grupę i produkt z Selly i pokażemy wynik.'));
    if (!S.gop || S.gop.key !== JSON.stringify(base)) S.gop = { key: JSON.stringify(base), id: newOp() };   // ponowienie = ten sam opId
    confirmDialog({ id: 'cwGroupDlg', title: 'Zapisać progi w grupie rabatowej Selly?', body, write: 'produkty', confirmLabel: 'Zapisz w Selly',
      onConfirm: async ({ fail }) => {
        if (!plan.canWrite) { fail(plan.why); return; }
        const v = (body.querySelector('input[name="cwGroupTarget"]:checked') || {}).value || 'new';
        const [target, groupId] = v.split(':');
        const o = opts.find(x => x.value === v) || {};
        if (target === 'update' && !shared.checked) { fail('Zaznacz potwierdzenie zmiany wspólnej grupy.'); return; }
        const res = await api('price:groupSave', { ...base, target, ...(groupId ? { groupId } : {}), ...(target === 'new' ? { name: plan.newName } : {}),
          ...(target === 'update' ? { confirmShared: true, expectProducts: o.shared } : {}), opId: S.gop.id + ':' + v });
        S.gop = null;
        flash('', res.ok ? 'Zapisano progi w grupie „' + res.name + '” i przypisano produkt (sprawdzono odczytem)'
          : 'Zapis grupy niepełny: ' + (!res.groupId ? 'nie znaleziono grupy po zapisie' : !res.tiersVerified ? 'progi w Selly różnią się od planu' : 'produkt nie jest w grupie') + ' — sprawdź w Selly', res.ok ? undefined : 'error');
        await load(true, S.profileId);
      } });
  }
  /** Progi zaznaczone w „Rabaty za ilość” (domyślnie wszystkie pakiety). */
  const chosenQtys = () => list().tiers.filter(x => !x.implicit && !S.groupOff[String(x.qty)]).map(x => Number(x.qty));

  // ── rabaty za ilość w Selly: progi grupy produktu (price:groupGet — karta grupy, cache serwera 10 min, unieważniany po zapisie grupy) ──
  /** Wczytuje progi grupy rabatowej produktu (przy połączeniu z Selly; sam odczyt — niezależnie od odblokowania zapisu grup). Produkt bez grupy = brak progów,
   *  bez zapytania. Nieudany odczyt → S.grp.err + state (komórki pakietów: „nie sprawdzono — powód”, nigdy pustka). */
  async function loadGroup() {
    const gid = String(Number(S.data.product.discountGroupId) || 0);
    if (!S.data.live) { S.grp = { gid, state: 'offline', err: 'Selly nie odpowiedziało przy otwarciu widoku — ceny produktu z kopii panelu' }; return; }
    if (gid === '0') { S.grp = { gid, data: { found: false, quantity: false, tiers: [], state: 'none' } }; return; }
    S.grp = { gid, loading: true };
    let d;
    try { d = await api('price:groupGet', { id, groupId: gid }); }
    catch (e) {
      // tooltip komórki: komunikat serwera + kod (np. „Nieznane pole: opId (kod 400)”) — bez tego „błąd odczytu” nie dało się zdiagnozować
      const code = e && (e.code || e.status);
      if (alive && S.grp && S.grp.gid === gid) { S.grp = { gid, state: e && (e.status === 429 || e.code === 429 || /limit zapyta/i.test(String(e.message || ''))) ? 'limit' : 'error', err: ((e && e.message) || 'błąd odczytu') + (code ? ' (kod ' + String(code).slice(0, 20) + ')' : '') }; renderLive(); }
      return;
    }
    if (!alive || !S.grp || S.grp.gid !== gid) return;
    // serwer: odczyt nieudany (brak dostępu do grup w Selly, brak sesji, błąd) — stan i powód bez treści Selly
    if (d && d.found === null) { S.grp = { gid, state: d.state || 'error', err: (d.why || 'błąd odczytu grupy rabatowej z Selly') + (d.code ? ' (kod ' + Number(d.code) + ')' : '') }; renderLive(); return; }
    S.grp = { gid, data: d };
    // rodzaj rabatu jak w grupie w Selly (dopóki użytkownik go nie wybrał) — inaczej sam rodzaj dawałby stałe „do zapisu”
    const cells = d.found ? d.tiers.flatMap(t => Object.values(t.cells || {})).filter(c => centsOf(c.val) > 0n) : [];
    if (!S.groupModeSet && cells.length && cells.every(c => c.typ === 'procent')) S.groupMode = 'procent';
    renderLive();
  }
  const centsOf = v => BigInt(Math.round(Number(String(v == null ? '' : v).replace(',', '.')) * 100) || 0);
  const divHalfUp = (a, b) => (2n * a + b) / (2n * b);
  /** Cena za sztukę po rabacie progu grupy (kwota w zł albo % do 0,01 — jak plan zapisu groupPlan). */
  const applyTier = (unit, c) => { const v = c ? centsOf(c.val) : 0n; return !v ? unit : c.typ === 'kwota' ? unit - v : divHalfUp(unit * (10000n - v), 10000n); };
  /** Próg obowiązujący przy zamówieniu q sztuk: największy „od” ≤ q. */
  const tierAt = (ts, q) => ts.filter(t => centsOf(t.min) <= BigInt(q) * 100n).sort((a, b) => Number(centsOf(b.min) - centsOf(a.min)))[0] || null;
  /** Progi grupy w Selly: null = nie wiadomo (wczytywanie, błąd, zapis grup wyłączony); [] = produkt bez grupy / grupa nie „wg ilości” / usunięta. */
  const sellyTiers = () => { const g = S.grp && S.grp.data; return !g ? null : g.found && g.quantity ? g.tiers : []; };
  let planMemo = null;
  /** Progi, które zapis wyśle do grupy (wybrane pakiety, bieżący okres, rodzaj rabatu) — ta sama funkcja co serwer (PS.groupPlan / groupTiers). */
  function planTiers() {
    const l = list();
    if (!l) return null;
    const qtys = chosenQtys(), mode = sellyOn() ? 'selly' : S.groupMode || 'kwota', key = qtys.join(',') + '|' + mode + '|' + curMonth();
    if (planMemo && planMemo.l === l && planMemo.key === key && planMemo.map === S.data.mapping) return planMemo.v;
    let v = null;
    if (mode === 'selly') { const h = sellyPlan(); v = h && h.ok ? h.tiers : null; }   // tryb Selly hurtu: wiersz „od 1 szt.” + pakiety, kwoty od detalu
    else try { v = PS.groupTiers(PS.groupPlan(l, S.cfg, S.data.mapping, curMonth(), qtys), mode); } catch (e) { v = null; }
    planMemo = { l, key, map: S.data.mapping, v };
    return v;
  }
  /** Czy rabaty za ilość w Selly różnią się od kalkulacji: true / false; null = nie wiadomo. */
  function groupDiff() {
    if (retailOff()) return false;   // grupa zostaje bez zmian — nie ma czego zapisywać
    if (!(gate().groupsVerified || sellyOn()) || !S.data.live || !list()) return null;
    const st = sellyTiers(), pt = planTiers();
    return st === null || pt === null ? null : !PS.tiersEqual(pt, st);
  }
  // ── TRYB SELLY HURTU (decyzja właściciela 2026-12-21, wzór: produkt 8928 + grupa 14): ceny poziomów 1–3 w Selly PUSTE, hurt = grupa „wg ilości”
  //    z kwotami od ceny sklepowej (wiersz „od 1 szt.” + pakiety) → hurt w sklepie idzie sam za detalem i jego automatyzacjami. Serwer rozstrzyga
  //    (price:save selly, price:groupSave mode 'selly', bramka gate.sellyVerified); tu przełącznik, podgląd i objaśnienia. ──
  /** Czy wolno włączyć tryb dla tego produktu (bramka: po potwierdzeniu wszyscy z prawem zapisu; przed — administrator na produkcie testowym). */
  const sellyAllowed = () => !!gate().sellyVerified || (isAdminNow() && String(id) === gate().testProductId);
  /** Produkt JUŻ jest w trybie Selly hurtu (migawka serwera z ostatniego zapisu cen). */
  const hurtGroupNow = () => !!(S.data && S.data.hurt && S.data.hurt.group);
  /** Zapis w trybie Selly hurtu: wybór użytkownika (przełącznik), domyślnie stan produktu. */
  const sellyOn = () => sellyAllowed() && (S.sellyHurt == null ? hurtGroupNow() : !!S.sellyHurt);
  let shMemo = null;
  /** Macierz grupy trybu Selly (PS.sellyHurt — ta sama funkcja co serwer): progi, okres odniesienia, różnice między okresami. */
  function sellyPlan() {
    const l = list();
    if (!l) return null;
    const key = chosenQtys().join(',');
    if (shMemo && shMemo.l === l && shMemo.key === key && shMemo.map === S.data.mapping) return shMemo.v;
    let v = null;
    try { v = PS.sellyHurt(l, S.cfg, S.data.mapping, chosenQtys()); } catch (e) { v = null; }
    shMemo = { l, key, map: S.data.mapping, v };
    return v;
  }
  /** Cena poziomu w sklepie dla produktu w trybie Selly hurtu: cena sklepowa − kwota z wiersza „od 1 szt.” grupy (null = grupy jeszcze nie znamy). */
  function groupLevelPrice(f) {
    const st = sellyTiers(), r = S.data.product.prices.price;
    if (!st || r == null) return S.data.product.prices[f];
    const t1 = tierAt(st, 1);
    return Number(applyTier(BigInt(r), t1 && t1.cells[f]));
  }
  /** Ceny 1 szt. do zapisu w trybie Selly: cena sklepowa z kalkulacji, poziomy puste (0). Porównanie: poziom pusty w Selly (brak / 0) = zgodny. */
  const sellyItems = tg => tg.items.map(i => (i.field === 'price' ? i : { ...i, valueGr: 0 }));
  const sellyCompare = (items, prod) => PS.compare(items, prod).map(d => (d.field !== 'price' && !d.current ? { ...d, changed: false } : d));
  const zlPlain = gr => (gr / 100).toFixed(2).replace('.', ',') + ' zł';
  /** Tabela macierzy trybu Selly (podgląd w kroku 4 i w oknie zapisu): Od (szt.) / Detal / Poziom 1–3 — rabat w zł od ceny sklepowej. */
  function sellyTable(idc, h) {
    const cols = h.columns;
    const head = el('tr', null, el('th', { title: 'Próg grupy rabatowej: od tylu sztuk w zamówieniu obowiązuje rabat w tym wierszu' }, 'Od (szt.)'),
      cols.map(c => el('th', { class: 'num', title: c.field === 'price' ? 'Rabat w zł od ceny sklepowej dla klienta detalicznego (od 1 szt. zawsze 0)' : 'Rabat w zł od ceny sklepowej dla klienta z poziomem cen ' + c.field.slice(-1) + ' — cena w sklepie = cena sklepowa − ta kwota' }, c.field === 'price' ? 'Detal' : 'Poziom ' + c.field.slice(-1))));
    const body = h.rows.map(r => el('tr', null, el('td', null, String(r.qty)),
      r.cells.map(c => el('td', { class: 'num' + (c.devGr > PS.COMPAT.TOL_GR ? ' cw-bad' : ''), title: c.devGr > PS.COMPAT.TOL_GR ? 'W innym okresie kalkulacja daje różnicę inną o ' + zlPlain(c.devGr) + ' — Selly odejmie tę kwotę (okres „' + h.refLabel + '”)' : 'Ta sama kwota we wszystkich okresach' },
        c.amountGr ? '−' + zlPlain(c.amountGr) : '0'))));
    return el('table', { class: 'cw-diff-t', id: idc }, el('thead', null, head), el('tbody', null, body));
  }
  /** Ostrzeżenia trybu Selly w prostych słowach (konfiguracja niewyrażalna w Selly) + co się stanie. */
  const sellyIssues = (h, idc) => (h.issues.length ? alertLine(idc, h.ok ? 'warn' : 'error', [el('strong', null, h.ok ? 'Nie wszystko da się dokładnie wyrazić w Selly: ' : 'Trybu Selly hurtu nie da się użyć: '), h.issues.map(i => i.text).join(' ')],
    h.ok ? 'Co się stanie: Selly odejmie jedną kwotę (z okresu „' + h.refLabel + '”) we wszystkich okresach. Jeśli hurt ma być w każdym okresie co do grosza jak w kalkulacji — wyłącz tryb Selly hurtu; wtedy ceny poziomów przełącza automat panelu.' : 'Popraw przypisanie pól Selly w Ustawieniach cennika → Rodzaje klientów.')
    : alertLine(idc, 'info', 'Ta sama kwota od detalu we wszystkich okresach — w sklepie hurt = cena sklepowa − kwota, także po zmianie okresu.', 'Okres odniesienia kwot: „' + h.refLabel + '” (cena, którą produkt trzyma w Selly; od niej Selly liczy automatyzacje okresów).'));
  /** Sekcja „Hurt w trybie Selly” w kroku 4 (tylko gdy tryb jest dostępny albo produkt już w nim jest). */
  function sellyBlock() {
    if (!sellyAllowed() && !hurtGroupNow()) return null;
    const h = sellyPlan(), on = sellyOn(), g = gate();
    const sum = on ? (hurtGroupNow() ? 'włączony' : 'włączy się po zapisie') : hurtGroupNow() ? 'wyłączy się po zapisie' : 'wyłączony';
    return fold('selly', 'cwFoldSelly', 'Hurt w trybie Selly', sum, 'Ceny hurtowe jako grupa rabatowa Selly z kwotami od ceny sklepowej — hurt sam idzie za zmianami detalu, panel go nie przełącza', [
      sellyAllowed() ? toggleSwitch({ id: 'cwSellyHurt', label: 'Hurt przez grupę rabatową Selly (kwoty od detalu)', checked: on,
        tip: 'Włączone: przy zapisie ceny poziomów 1–3 w Selly zostaną opróżnione, a grupa rabatowa produktu dostanie rabaty w zł od ceny sklepowej (wiersz „od 1 szt.” + pakiety). Wyłączone: ceny poziomów wpisuje panel (tryb panelu).',
        onChange: v => { S.sellyHurt = v; renderLive(); } })
        : el('p', { class: 'cw-hint', id: 'cwSellyNo' }, 'Ten produkt jest w trybie Selly hurtu. Zmienić to może administrator (tryb jest jeszcze w sprawdzaniu).'),
      el('p', { class: 'cw-hint' }, 'Jak w Selly: produkt bez cen poziomów 1–3, a klient z poziomem płaci cenę sklepową minus kwotę z tabeli. Gdy Selly zmieni cenę sklepową (automatyzacja okresu), hurt zmieni się razem z nią — panel nic nie przełącza.'),
      h && h.rows.length ? el('div', { class: 'cw-scroll' }, sellyTable('cwSellyT', h)) : null,
      h ? sellyIssues(h, 'cwSellyIssues') : null,
      !g.sellyVerified ? alertLine('cwSellyGate', 'info', [el('strong', null, 'Tryb sprawdzania: '), 'na razie tylko administrator, na produkcie testowym (ID ' + g.testProductId + ').'],
        'Po zapisie na produkcie testowym sprawdź w sklepie cenę jako klient z poziomem 1 i potwierdź — wtedy tryb odblokuje się dla wszystkich produktów.') : null,
      hurtGroupNow() && !on ? alertLine('cwSellyLeave', 'info', [el('strong', null, 'Powrót do trybu panelu: '), 'przy zapisie panel najpierw zmieni grupę rabatową (zwykłe pakiety albo bez grupy), potem wpisze ceny poziomów.'],
        'Kolejność chroni przed podwójnym rabatem (cena poziomu − kwota z grupy). Na chwilę klienci hurtowi mogą widzieć cenę sklepową.') : null]);
  }
  /** Zmiany progów słowami: „dodane: od 200 szt.; usunięte: od 100 szt.; zmienione: od 50 szt.” (porównanie z grupą w Selly). */
  function groupDiffText() {
    const st = sellyTiers() || [], pt = planTiers() || [];
    if (!pt.length) return st.length ? 'produkt zostanie odpięty od grupy rabatowej (bez rabatów za ilość)' : '';
    const mins = ts => ts.map(t => Number(centsOf(t.min) / 100n));
    const sm = mins(st), pm = mins(pt);
    const added = pm.filter(q => !sm.includes(q)), removed = sm.filter(q => !pm.includes(q));
    const changed = pm.filter(q => sm.includes(q) && !PS.tiersEqual([tierAt(pt, q)], [tierAt(st, q)]));
    const part = (label, qs) => (qs.length ? label + ': ' + qs.map(q => 'od ' + q + ' szt.').join(', ') : '');
    return [part('dodane', added), part('usunięte', removed), part('zmienione', changed)].filter(Boolean).join('; ') || 'zmienione rabaty';
  }
  /** „✓ w Selly” przy cenie pakietu: cena 1 szt. w Selly minus rabat progu grupy produktu (próg obowiązujący przy tej liczbie sztuk) vs. kalkulacja. */
  /** Ograniczenie sprzedaży w Selly dla wiersza „od qty szt.” (karta produktu: minimalna ilość w zamówieniu, przyrost ilości) → null | { off, short, tip }.
   *  off = Selly nigdy nie naliczy tej ceny: poniżej minimum, a przy minimum obowiązuje już wyższy próg. Wiersz zostaje w kalkulacji; zapis się nie zmienia
   *  (cena 1 szt. to podstawa rabatów za ilość, a nieaktywny próg w grupie rabatowej niczego nie psuje). */
  function saleLimitOf(qty) {
    const p = S.data.product, min = Number(p.qtyMin) || 0, step = Number(p.qtyStep) || 0, l = list();
    if (!l || (min <= 1 && step <= 1)) return null;
    const n = v => String(v).replace('.', ',');
    const stepTip = step > 1 ? ' Przyrost ilości w Selly: co ' + n(step) + ' szt.' : '';
    if (min > qty) {
      const higher = l.tiers.filter(t => !t.implicit).map(t => Number(t.qty)).filter(x => x > qty && x <= min);
      const base = qty === 1 ? ' Cena 1 szt. i tak trafia do Selly — od niej Selly liczy rabaty za ilość.' : ' Wiersz zostaje w kalkulacji; w grupie rabatowej taki próg jest nieaktywny i niczego nie psuje.';
      if (higher.length) return { off: true, short: 'nie sprzedaje się w Selly', tip: 'W Selly minimalna ilość w zamówieniu to ' + n(min) + ' szt. — przy takiej ilości obowiązuje już próg od ' + Math.max(...higher) + ' szt., więc ta cena nigdy nie zostanie naliczona.' + base + stepTip };
      return { off: false, short: 'w Selly od ' + n(min) + ' szt.', tip: 'W Selly minimalna ilość w zamówieniu to ' + n(min) + ' szt. — ta cena obowiązuje dopiero od ' + n(min) + ' szt. (mniejszych ilości Selly nie sprzeda).' + stepTip };
    }
    if (qty === 1 && step > 1) return { off: false, short: 'w Selly co ' + n(step) + ' szt.', tip: 'Przyrost ilości w Selly: klient zamawia co ' + n(step) + ' szt. Ceny i progi obowiązują bez zmian — liczy się łączna liczba sztuk w zamówieniu.' };
    return null;
  }
  // Stan komórki pakietu, gdy progów z Selly nie znamy: krótki powód w komórce, pełny w tooltipie (nigdy pustka).
  const GRP_SHORT = { offline: 'Selly offline', denied: 'brak dostępu', nosession: 'brak sesji Selly', noform: 'błąd odczytu', limit: 'limit zapytań', error: 'błąd odczytu', stale: 'kopia nieaktualna' };
  /** Komórka pakietu: „✓ w Selly” / „w Selly: X → różnica” / „brak w Selly” (produkt bez grupy, brak progu) / „nie sprawdzono — powód” / „sprawdzam…”.
   *  Cena w Selly = cena 1 szt. minus rabat progu grupy produktu obowiązujący przy tej liczbie sztuk; porównanie z ceną po zapisie (albo z kalkulacją,
   *  gdy zapis grup z panelu jest wyłączony). null tylko dla kolumn bez pola w Selly i podglądu innego okresu (jak wiersz 1 szt.). */
  function packSellyOf(row) {
    if (row.qty === 1n || row.month !== curMonth()) return null;
    const f = S.data.mapping.customers[row.customerId], q = Number(row.qty);
    const it = f ? targets().items.find(i => i.field === f) : null;
    if (!f || !it) return null;
    const label = PS.FIELD_LABEL[f], st = sellyTiers(), pt = planTiers();
    if (st === null || pt === null) {
      const g = S.grp || {};
      if (g.loading) return { field: f, kind: 'wait', text: 'sprawdzam…', tip: 'Odczytuję rabaty za ilość z grupy rabatowej produktu w Selly…' };
      const why = pt === null ? 'nie da się policzyć progów z kalkulacji' : g.err || 'grupa rabatowa produktu nie została odczytana';
      return { field: f, kind: 'wait', text: 'nie sprawdzono' + (GRP_SHORT[g.state] ? ' — ' + GRP_SHORT[g.state] : ''),
        tip: 'Nie sprawdzono ceny pakietu w Selly: ' + why + '. Cena 1 szt. jest porównana normalnie; rabaty za ilość sprawdzisz w Sprzedaży hurtowej Selly. Odśwież widok, żeby spróbować ponownie.' };
    }
    // tryb Selly hurtu: rabaty grupy liczone od ceny sklepowej (poziomy puste) — w Selly teraz (produkt w trybie) i po zapisie (przełącznik włączony)
    const sT = tierAt(st, q), pT = tierAt(pt, q), cur1 = hurtGroupNow() ? S.data.product.prices.price : S.data.product.prices[f];
    const retailIt = sellyOn() ? targets().items.find(i => i.field === 'price') : null;
    const target = Number(applyTier(BigInt(retailIt ? retailIt.valueGr : it.valueGr), pT && pT.cells[f]));
    const cur = cur1 == null ? null : Number(applyTier(BigInt(cur1), sT && sT.cells[f]));
    const g = S.grp.data, gname = g.found && g.name ? '»' + g.name + '«' : '';
    const noGroup = !g.found ? (g.state === 'none' || String(S.grp.gid) === '0' ? 'produkt bez grupy rabatowej' : 'grupy rabatowej produktu nie ma już w Selly') : !g.quantity ? 'grupa ' + gname + ' nie jest „wg ilości”' : '';
    const how = !st.length ? (noGroup || 'grupa ' + gname + ' bez progów') + ' — przy ' + q + ' szt. obowiązuje cena 1 szt.'
      : !sT ? 'grupa ' + gname + ' nie ma progu do ' + q + ' szt. — obowiązuje cena 1 szt.'
      : 'grupa ' + gname + ' — próg od ' + Number(centsOf(sT.min) / 100n) + ' szt.' + (sT.cells[f] && centsOf(sT.cells[f].val) ? ', rabat ' + String(sT.cells[f].val).replace('.', ',') + (sT.cells[f].typ === 'procent' ? ' %' : ' zł') : ', bez rabatu w tej kolumnie');
    const writes = !!gate().groupsVerified && !S.groupOff[String(q)];
    const after = writes ? ' — po zapisie: ' : S.groupOff[String(q)] ? ' — próg wyłączony z zapisu („Rabaty za ilość”); po zapisie: ' : ' — w kalkulacji: ';
    const note = writes ? '' : !gate().groupsVerified ? ' Zapis rabatów za ilość z panelu jest jeszcze wyłączony — grupa w Selly zostaje bez zmian.' : '';
    const tip = cur === target ? 'W Selly cena za szt. przy ' + q + ' szt. jest taka jak w kalkulacji (' + label + '; ' + how + ')'
      : 'W Selly przy ' + q + ' szt.: ' + (cur == null ? 'brak ceny (' + label + ')' : zl(cur) + ' za szt. (' + label + ' ' + zl(cur1) + '; ' + how + ')') + after + zl(target) + ' (' + basisOf(f) + ').' + note;
    // brak rabatu w Selly (bez grupy / bez progu przy tej ilości) i inna cena niż w kalkulacji → „brak w Selly” zamiast samej kwoty
    const none = cur !== target && cur != null && !sT;
    return { field: f, cur, target, same: cur === target, basis: basisOf(f), tip, kind: cur === target ? 'ok' : none || cur == null ? 'none' : 'diff' };
  }
  /** „Rabaty za ilość: grupa »…«” — po zapisie wynik (utworzona / bez zmian / zmieniona), przed — która grupa zostanie dobrana. Tylko przy odblokowanym zapisie grup. */
  function groupLine(plainOnly) {
    if (retailOff()) return !gate().groupsVerified ? null : plainOnly ? 'Rabaty za ilość: bez zmian w Selly (rodzaj „detaliczny” jest wyłączony)' : null;
    if (!gate().groupsVerified || !list()) return null;
    const qtys = chosenQtys(), r = S.groupRes;
    if (!qtys.length && !(r && (r.status === 'cleared' || r.status === 'kept' || r.error)) && groupDiff() !== true) return null;
    const STATUS = { created: 'utworzona', unchanged: 'bez zmian', changed: 'zmieniona — produkt przepięty do grupy o identycznych progach' };
    let txt, tip;
    if (r && r.status === 'kept') { txt = 'Rabaty za ilość: ' + String(r.warning || 'produkt zostaje we wspólnej grupie rabatowej'); tip = 'Brak pakietów do Selly, ale grupa produktu jest wspólna (spoza panelu) — panel jej nie odpina bez administratora. Odepnij produkt w Selly albo poproś administratora.'; }
    else if (r && r.status === 'cleared') { txt = 'Rabaty za ilość: produkt odpięty od grupy rabatowej (brak pakietów)' + (r.removed && r.removed.length ? '; usunięto nieużywaną grupę panelu' : ''); tip = 'Wynik ostatniego zapisu — panel odczytał produkt z Selly.'; }
    else if (!qtys.length && !(r && r.error)) { txt = 'Rabaty za ilość: przy zapisie panel odepnie produkt od grupy rabatowej (brak pakietów do Selly)'; tip = 'Grupy spoza panelu zostają w Selly bez zmian; grupę utworzoną przez panel, której nikt już nie używa, panel usuwa.'; }
    else if (r && r.error) { txt = 'Rabaty za ilość: nie udało się ustawić grupy (' + r.error + ')'; tip = 'Ceny produktu zapisały się; grupę rabatową ustawisz w „Rabaty za ilość” niżej albo w Sprzedaży hurtowej.'; }
    else if (r && r.name) { txt = 'Rabaty za ilość: grupa »' + r.name + '« (' + (r.ok ? STATUS[r.status] || 'ustawiona' : 'sprawdź w Selly — odczyt kontrolny niezgodny') + ')' + (r.removed && r.removed.length ? '; usunięto nieużywaną grupę panelu' : ''); tip = 'Wynik ostatniego zapisu — panel odczytał grupę i produkt z Selly.'; }
    else {
      let name = '';
      try { name = PS.groupName(PS.groupPlan(list(), S.cfg, S.data.mapping, S.month, qtys), S.groupMode || 'kwota'); } catch (e) { name = ''; }
      const lg = S.loadedGroup, lgSame = !!lg && planTiers() !== null && PS.tiersEqual(planTiers(), lg.tiers);
      txt = 'Rabaty za ilość: przy zapisie panel przypnie produkt do grupy »' + (lgSame ? lg.name : name || 'OSA: Pakiety') + '«' + (lgSame ? ' (wczytanej, bez jej zmiany)' : '');
      tip = 'Istniejąca grupa o identycznych progach (bez jej zmiany) albo nowa grupa „OSA: …”. Grupy utworzone przez panel, których nie używa już żaden produkt, panel usuwa. Wspólnych grup spoza panelu nie zmienia.';
    }
    if (plainOnly) return txt;
    return el('p', { class: 'cw-hint tip', id: 'cwGroupLine', title: tip }, txt);
  }
  function sellyStep() {
    const tg = targets(), diff = PS.compare(tg.items, sellyProduct()), cfg = S.data.config;
    const changed = diff.filter(d => d.changed).length, not = notItems(tg), ai = autoInfo();
    // Układ: 1) jedno zdanie „co trafi do Selly”, 2) JEDNO miejsce na uwagi, 3) tabela teraz → po zapisie, 4) reszta w „Więcej opcji zapisu” (zwinięte, z opisami).
    const more = [groupBlock(), tg.unsaved.months.length ? fold('auto', 'cwFoldAuto', 'Zmiana cen wg kalendarza', ai.text, 'Ceny kolejnych okresów (np. przedszczyt → szczyt → wyprzedaż): panel wpisuje je do Selly w dniu startu okresu albo zmienia je samo Selly („Automatyzacje zmian cen”) — zależnie od ustawień cennika. Tu włączysz lub wyłączysz automat dla tego produktu.', autoBlock('')) : null,
      sellyBlock(),
      fold('not', 'cwFoldNot', 'Czego zapis nie zmienia', not.map(x => x.short).join(' · '), 'Co zostaje w Selly bez zmian po zapisie cen z kalkulatora',
        [el('ul', { class: 'cw-plan', id: 'cwLimits' }, not.map(x => el('li', { id: x.id }, el('strong', null, x.head), x.body()))),
          el('p', { class: 'cw-hint', id: 'cwDiscNote' }, 'Rabaty klientów z ustawień (' + (cfg.discountMode === 'amount' ? 'kwotowe' : 'procentowe') + ') trafiają do Selly jako gotowe ceny poziomów — nie jako % rabatu.')])].filter(Boolean);
    return el('div', { class: 'cw-selly', id: 'cwPlan' },
      diff.length ? sellySummary(tg, diff) : null,
      problemsBox([sellyAlerts(tg, diff), coreAlerts(tg.items.some(i => i.below))]),
      diff.length ? fold('diff', 'cwFoldDiff', 'Teraz w Selly → po zapisie', changed ? 'zmieni się ' + changed + ' z ' + diff.length : 'bez zmian', 'Cena odczytana z Selly, cena po zapisie i różnica — dla każdego rodzaju klienta',
        [el('div', { class: 'cw-scroll' }, diffTable('cwPlanT', tg, diff)), el('p', { class: 'cw-hint', id: 'cwVatLine' }, vatSpan(), '.'), groupLine()]) : null,
      el('details', { class: 'cw-acc cw-more', id: 'cwMoreFold', open: S.folds.more ? true : null, ontoggle: ev => { const o = ev.target.open; if (ev.target.id !== 'cwMoreFold' || o === S.folds.more) return; S.folds.more = o; savePrefs(S); if (o) renderLive(); } },
        el('summary', { id: 'cwMoreFoldS', title: 'Rzadziej potrzebne ustawienia zapisu: pakiety i grupa rabatowa, zmiany cen w kolejnych okresach, tryb hurtu, lista rzeczy, których zapis nie rusza. Do zwykłego zapisu cen nie trzeba tu zaglądać.' },
          el('span', { class: 'cw-acc-t' }, 'Więcej opcji zapisu'), el('span', { class: 'cw-acc-s' }, more.map(n => n.querySelector('.cw-acc-t').textContent.replace(/ — .*$/, '').toLowerCase()).join(' · '))),
        el('div', { class: 'cw-accs', id: 'cwFolds' }, more)));
  }
  const shortDate = ms => { try { return new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: 'numeric', month: '2-digit' }).format(new Date(ms)); } catch (e) { return new Date(ms).toISOString().slice(5, 10); } };
  /** Stan automatu cen wg kalendarza (cenyAuto.js) — jedno źródło dla podsumowania kroku 4, nagłówków sekcji i uwagi „automat wstrzymany”. */
  function autoInfo() {
    const cfg = S.data.config, a = (S.data.stored && S.data.stored.auto) || { state: 'none' }, key = autoKey(a);
    const nc = PS.nextChange(cfg.calendar, Date.now(), S.data.mapping.saleDays), next = nc ? { ms: nc.ms, label: monthLabel(cfg, nc.month) } : null;
    const attention = S.autoOn && ['manual', 'error', 'hold', 'wait', 'review'].includes(key), say = autoText(a);
    const text = !S.autoOn ? 'wyłączona' : attention || key === 'blocked' ? say[0] : a.state === 'on' ? 'włączona' : 'włączy się po zapisie';
    return { a, key, next, attention, say, text: text + (S.autoOn && next ? ' (następna ' + shortDate(next.ms) + ' → ' + next.label + ')' : ''), tip: !S.autoOn ? AUTO_STATE.off[1] : (attention || key === 'blocked' ? say : AUTO_STATE.on)[1] };
  }
  /** Przełączanie hurtu przez panel (price:get → hurt, modules/priceHurt.js) z nazwami okresów; null = serwer nie podał. */
  function hurtInfo() {
    const h = S.data.hurt, cfg = S.data.config;
    return h ? { ...h, nextLabel: h.nextMonth ? monthLabel(cfg, h.nextMonth) : '', monthLabel: h.month ? monthLabel(cfg, h.month) : '' } : null;
  }
  const hurtAuto = () => !!(S.data.hurt && S.data.hurt.active) && S.autoOn !== false;
  /**
   * Jedna linia stanu nad kalkulatorem: kto zmienia w Selly ceny kolejnych okresów (Selly — cena sklepowa, panel — hurt) i kiedy najbliższa zmiana.
   * Wynika z tego samego, z czego znaczki w komórkach (hurt.sellyFields, schedule, compat, przełącznik produktu) — serwer rozstrzyga, tu tylko opis.
   */
  function periodLine() {
    const d = S.data, h = d.hurt, sch = d.schedule, c = d.compat && typeof d.compat === 'object' ? d.compat : null, ai = autoInfo();
    const sellyF = h && Array.isArray(h.sellyFields) ? h.sellyFields : [];
    const off = S.autoOn === false, saved = !!(h && h.plan && Object.keys(h.plan).length) || ai.a.state !== 'none';   // plan okresów istnieje dopiero po pierwszym „Zapisz ceny w Selly”
    const sellyRetail = sellyF.includes('price') || !!(sch && sch.mode === 'selly') || !!(c && c.mode === 'selly');
    const panelOn = h ? hurtAuto() : !(sch && sch.mode === 'selly');   // serwer nie podał stanu hurtu → tryb domyślny (panel) zacznie działać po zapisie cen
    const why = h && !h.active && h.why ? ' Powód: ' + String(h.why).replace(/[.]$/, '') + '.' : '';
    let who, key, tip;
    if (off) { key = 'off'; who = 'ceny nie zmieniają się same'; tip = 'Zmiana cen wg kalendarza jest wyłączona dla tego produktu — w kolejnych okresach w Selly zostaną ceny zapisane teraz. Włączysz ją w kroku 4 → „Więcej opcji zapisu” → „Zmiana cen wg kalendarza”.'; }
    else if (sellyRetail && panelOn) { key = 'selly+panel'; who = 'Selly (detal) + panel (hurt)'; tip = 'Cenę sklepową (detal) w kolejnych okresach zmienia samo Selly („Automatyzacje zmian cen”). Ceny hurtowe (poziomy 1–3) wpisuje panel w dniu startu okresu, z planu zatwierdzonego przy „Zapisz ceny w Selly”.'; }
    else if (sellyRetail) { key = 'selly'; who = 'Selly (detal), hurt bez zmian'; tip = 'Cenę sklepową (detal) w kolejnych okresach zmienia samo Selly („Automatyzacje zmian cen”). Ceny hurtowe (poziomy 1–3) nie zmienią się same.' + why; }
    else if (panelOn) { key = 'panel'; who = 'panel (detal i hurt)' + (saved ? '' : ', po zapisaniu cen'); tip = 'Ceny kolejnych okresów (cenę sklepową i hurt, poziomy 1–3) wpisuje do Selly panel, w dniu startu okresu, z planu zatwierdzonego przy „Zapisz ceny w Selly”.' + (saved ? '' : ' Plan powstanie przy pierwszym zapisie cen tego produktu.'); }
    else { key = 'off'; who = 'ceny nie zmieniają się same'; tip = 'Nic nie zmieni cen tego produktu w kolejnych okresach — w Selly zostaną ceny zapisane teraz.' + why; }
    // najbliższa zmiana: z planu serwera (hurt.nextMs — dzień, w którym panel wpisze ceny), inaczej z kalendarza ustawień
    const next = hurtAuto() && Number(h.nextMs) && h.nextMonth ? { ms: Number(h.nextMs), label: monthLabel(d.config, h.nextMonth) } : ai.next;
    return el('p', { class: 'cw-periods', id: 'cwPeriods', 'data-who': key },
      el('span', { class: 'cw-per-l tip', title: 'Ceny zmieniają się w ciągu roku wg kalendarza okresów (np. Przedszczyt → Szczyt → Wyprzedaż). Ta linia mówi, kto wpisze do Selly ceny kolejnego okresu i kiedy. Znaczki pod cenami w cenniku mówią to samo dla każdej ceny.' }, 'Okresy:'), ' ',
      el('strong', { class: 'tip', id: 'cwPerWho', title: tip }, who),
      c && c.mode === 'selly' && c.pending ? ' (trwa uzgadnianie z Selly)' : null,
      next ? [' — ', el('span', { class: 'tip', id: 'cwPerNext', title: 'Najbliższa zmiana okresu wg kalendarza w ustawieniach: ' + plDate(next.ms) + ' (o północy) zaczyna się okres „' + next.label + '”.' + (off || key === 'off' ? ' Ceny w Selly nie zmienią się wtedy same.' : '') },
        'najbliższa zmiana ' + ddmm(next.ms) + ' → ' + next.label)] : ' — kalendarz ma cały rok jeden okres, zmian nie będzie',
      c && c.mode !== 'selly' && c.on && c.profileOk ? [' · ', el('span', { class: 'tip', id: 'cwPerJoin', title: 'Produkt dołącza do Selly w okresie szczytowym, gdy jego ceny okresów są „procentem od ceny szczytowej” (bez ręcznych poprawek) i nie obejmuje go inna automatyzacja w Selly.' }, 'detal przejmie Selly po zapisie cen w szczycie')] : null);
  }
  /** „Automatyczne zmiany cen” (cenyAuto.js): w kroku 4 przełącznik przy zatwierdzonych cenach działa od razu (price:autoSet), w oknie zapisu (sfx „D”) — trafia do zapisu. */
  function autoBlock(sfx, after) {
    const ai = autoInfo(), live = !sfx && ai.a.state !== 'none';
    return autoSwitchBlock({ ...ai.a, on: S.autoOn, next: ai.next, schedule: S.data.schedule || null, sched: S.schedRes || null, hurt: hurtInfo() }, { id: 'cwAuto' + sfx,   // uprawnienia sprawdza serwer (price:autoSet → prawo zmian w Produktach)
      // kolizje z automatyzacjami właściciela: zapis harmonogramu bez kolidujących okresów (serwer ponownie sprawdza listę i ich nie zapisuje)
      onSkipConflicts: () => confirmDialog({ id: 'cwSchedSkipDlg', title: 'Zapisać harmonogram bez kolidujących okresów?', write: 'produkty', confirmLabel: 'Zapisz bez nich',
        body: 'Panel zapisze w Selly zmiany cen pozostałych okresów. W okresach kolidujących cenę ustala Twoja automatyzacja — panel jej nie zmienia i nie sprawdza tam cen.',
        onConfirm: async () => {
          try { S.schedRes = await schedSaveAll({ id, skipConflicts: true }, newOp()); } catch (e) { S.schedRes = { error: (e && e.message) || 'błąd' }; }
          renderLive();
        } }),
      onToggle: async on => {
        S.autoOn = on;
        if (!live) { if (after) after(); else renderLive(); return; }
        try { await api('price:autoSet', { id, on, opId: newOp() }); flash('', on ? 'Automat cen włączony' : 'Automat cen wyłączony — ceny w Selly nie zmienią się same'); await load(true, S.profileId); }
        catch (e) { S.autoOn = !on; flash('', 'Nie zmieniono ustawienia automatu cen: ' + (e.message || 'błąd'), 'error'); renderLive(); }
      } });
  }
  /** Zaawansowane: wyłączony rodzaj można pominąć też w obliczeniach — zmienia ceny pozostałych, skutek pokazany w złotych (detal brutto, bieżący okres). */
  function skipBlock() {
    const off = offNow(), kinds = S.cfg && S.data.config.customers.filter((c, i) => i > 0 && off.includes(c.id));
    if (!kinds || !kinds.length) return null;
    const retailAt = skip => { try { const a = coreArgs(), cfg = PS.effectiveConfig(S.data.config, S.data.product.vatBp, S.packages, skip), r = P.calculate(a.input, cfg, a.overrides, a.options);
      return r.ok ? r.list.rows.find(x => x.key === P.rowKey(1n, cfg.customers[0].id, curMonth())).grossUnit : null; } catch (e) { return null; } };
    const now = skipNow();
    return el('div', { class: 'cw-skip', id: 'cwSkip' },
      el('p', { class: 'cw-hint' }, el('strong', null, 'Wyłączone rodzaje klientów a obliczenia. '), 'Wyłączony rodzaj zostaje w obliczeniach, więc ceny pozostałych się nie zmieniają. Pominięcie go obniża je, bo cennik nie musi już zmieścić jego rabatu.'),
      kinds.map(c => { const on = now.includes(c.id), a = retailAt(now.filter(x => x !== c.id)), b = retailAt([...now.filter(x => x !== c.id), c.id]);
        return el('div', { class: 'cw-opts' }, toggleSwitch({ id: 'cwSkip_' + c.id, label: 'Pomiń „' + c.label.pl + '” w obliczeniach', checked: on, tip: 'Zmienia ceny wszystkich pozostałych rodzajów klientów i okresów dla tego produktu. Można cofnąć (Ctrl+Z).',
          onChange: v => { S.skip = v ? [...S.skip.filter(x => x !== c.id), c.id].sort() : S.skip.filter(x => x !== c.id); change('skip:' + c.id); } }),
          a !== null && b !== null ? el('span', { class: 'cw-hint', id: 'cwSkipFx_' + c.id }, a === b ? 'cena detaliczna bez zmian (' + zl(a) + ')' : 'cena detaliczna ' + zl(a) + ' → ' + zl(b) + ' brutto') : null); }));
  }
  /** Strefa „Dla zaawansowanych” (dawny krok 5 i dodatki): jedna zwijana sekcja z zakładkami zamiast długiej kolumny. */
  function proZone(oSum) {
    const tabs = segmented({ id: 'cwProTab', label: 'Narzędzia dla zaawansowanych', value: S.proTab, key: 'pro',
      options: [['all', 'Wszystkie kombinacje', 'Każdy pakiet × rodzaj klienta × typ miesiąca w jednej tabeli: filtry, sortowanie, zysk i marża, wpisywanie cen'], ['why', 'Skąd ta cena?', 'Wyliczenie wybranej ceny krok po kroku: koszt → cena minimalna → rabaty → cena']],
      onChange: v => { S.proTab = v; savePrefs(S); renderLive(); const b = root.querySelector('#cwProTab button[aria-pressed="true"]'); if (b) b.focus(); } });
    return el('details', { class: 'cw-acc cw-pro', id: 'cwDetails', open: S.details ? true : null, ontoggle: ev => { const o = ev.target.open; if (o === S.details) return; S.details = o; savePrefs(S); renderLive(); const s = root.querySelector('#cwDetailsS'); if (s) s.focus(); } },
      el('summary', { id: 'cwDetailsS', title: 'Tabela wszystkich kombinacji, wyliczenie ceny krok po kroku, zmiana pojedynczych cen i edycja ceny bazowej (krok 2). Do zwykłego ustalenia cen nie są potrzebne.' },
        el('span', { class: 'cw-acc-t' }, 'Dla zaawansowanych'), el('span', { class: 'cw-acc-s' }, 'wszystkie kombinacje · skąd ta cena · ręczne zmiany' + (oSum ? ' (' + cenLabel(oSum.cells || oSum.entries) + ')' : ''))),
      S.details ? el('div', { class: 'cw-acc-b', id: 'cwStep5' }, skipBlock(), el('div', { class: 'cw-pro-bar' }, tabs, el('span', { class: 'spacer' }), detailsTools(V, oSum)), S.proTab === 'why' ? whyTab() : priceTable(V)) : null);
  }
  function whyTab() {
    const cfg = S.cfg, row = (S.sel && rowOf(S.sel)) || rowOf(list().retailKey);
    return el('div', { class: 'cw-why-tab', id: 'cwWhy' },
      el('p', { class: 'cw-hint' }, el('strong', { id: 'cwWhySub' }, qtyLabel(row.qty) + ' · ' + customerLabel(cfg, row.customerId) + ' · ' + monthLabel(cfg, row.month)),
        ' — kliknij inną cenę w cenniku (krok 3), żeby zobaczyć jej wyliczenie; w panelu z boku zmienisz ją też za sztukę albo za pakiet.'),
      stepsTable(V, row, 'cwWhySteps'));
  }

  // ── zapis do Selly: podgląd różnic → potwierdzenie → zapis → odczyt kontrolny ─
  const profArg = () => (S.profileId ? { profileId: S.profileId } : {});
  async function saveInputs() {
    try { await api('price:inputSave', { id, inputs: jsonInputs(), cfgVersion: S.data.version, ...profArg(), opId: newOp() }); S.saved = snapshotKey(); flash('', 'Zapamiętano kalkulację w panelu (ceny w Selly bez zmian)'); renderLive(); }
    catch (e) { flash('', 'Nie zapamiętano kalkulacji: ' + (e.message || 'błąd') + ' — spróbuj ponownie', 'error'); }
  }
  /** Zmiany co najmniej 5-krotne (najczęściej zły przecinek w koszcie zakupu) — ta sama granica co na serwerze (shared/failover.js JUMP_TIMES). */
  const jumpsOf = diff => diff.filter(d => d.changed && d.current > 0 && d.target > 0 && (d.target >= d.current * 5 || d.current >= d.target * 5));
  const jumpNote = (idc, diff) => { const xs = jumpsOf(diff); return xs.length ? alertLine(idc, 'warn', [el('strong', null, 'Bardzo duża zmiana: '), xs.map(d => zl(d.current) + ' → ' + zl(d.target)).join(', ') + '. Sprawdź, czy przecinek w koszcie zakupu jest w dobrym miejscu.'], 'Cena zmienia się co najmniej 5-krotnie. To zwykle pomyłka w koszcie albo w liczbie sztuk.') : null; };
  /** Zapis bez okna: ten sam przebieg co po „Zapisz” w oknie, błąd jako komunikat. */
  let direct = false;
  async function saveNow(run) {
    if (direct) return;
    direct = true;
    let bad = '';
    try { await run({ fail: m => { bad = m; } }); } catch (e) { bad = (e && e.message) || 'błąd zapisu'; } finally { direct = false; }
    if (bad) flash('', 'Nie zapisano cen: ' + bad, 'error');
  }
  /**
   * „Zapisz ceny w Selly”: różnice są na ekranie (krok 4 i pasek), więc zwykły zapis rusza od razu. Okno — jedno, ze wszystkimi uwagami naraz — tylko gdy cena jest
   * ryzykowna: poniżej minimum (też w innym okresie), zmiana ≥ 5×, hurt droższy od detalu, opróżnienie poziomu wyłączonego rodzaju, wyjście z trybu Selly hurtu.
   * details = kliknięte podsumowanie w pasku: to samo okno na życzenie.
   */
  async function openSave(details) {
    details = details === true;
    const l = list();
    if (!l) return;
    if (sellyOn()) return openSellySave(details);
    if (hurtGroupNow() && retailOff()) { flash('', 'Nie zapisano: wyjście z trybu Selly hurtu zmienia grupę rabatową, a do tego rodzaj „detaliczny” musi być włączony nad cennikiem.', 'error'); return; }
    const tg = targets(), diff = PS.compare(tg.items, sellyProduct()), cfg = S.data.config;
    const changed = diff.filter(d => d.changed), below = tg.items.filter(i => i.below);
    const isAdmin = isAdminNow(), g = gate(), gd = groupDiff();   // gd: rabaty za ilość w Selly inne niż w kalkulacji (null = nie wiadomo)
    const jumps = jumpsOf(diff), leavingNow = hurtGroupNow();
    const belowOther = l.rows.some(r => r.status === 'error' && r.qty === 1n && r.month !== S.month && S.data.mapping.customers[r.customerId]);
    const chkAuto = belowOther && isAdmin ? el('input', { type: 'checkbox', id: 'cwBelowAuto' }) : null;
    const autoSum = el('span', { class: 'cw-acc-s', id: 'cwAutoDSum' }, autoInfo().text);
    // Okno krótkie: zdanie skutku + tabela; reszta (czego nie zmienia, VAT) zwinięta — pełny opis jest w kroku 4. Id z „D”: okno leży obok kroku 4.
    const above = aboveNote('cwDlgAbove'), cleared = diff.some(d => d.cleared && d.changed && d.current);
    const risky = !!(below.length || belowOther || jumps.length || above || cleared || leavingNow);
    const body = el('div', { class: 'cw-save-dlg' },
      below.length ? el('div', { class: 'cw-alert warn', id: 'cwBelowBox' }, el('span', { class: 'cw-alert-i', 'aria-hidden': 'true' }, '!'),
        el('span', { class: 'cw-alert-t' }, el('strong', null, nCen(below.length)), ' poniżej ceny minimalnej (' + zlRat(l.floor) + ' netto): po kosztach zostanie za mały zysk albo strata.',
          isAdmin ? '' : ' Taki zapis może zatwierdzić tylko administrator panelu — podnieś cenę albo poproś administratora.')) : null,
      jumpNote('cwDlgJump', diff),
      above,
      el('p', { class: 'cw-dlg-lead', id: 'cwMonthNoteD' },
        changed.length ? ['W sklepie ' + (few(changed.length) ? 'zmienią się ' : 'zmieni się '), el('strong', null, nCen(changed.length)), ' tego produktu (dla 1 sztuki)']
          : gd === true ? 'Ceny 1 szt. w Selly są już takie same jak w kalkulacji — zmienią się rabaty za ilość (pakiety)'
          : 'Ceny w Selly są już takie same jak w kalkulacji — w sklepie nic się nie zmieni, zapisze się sama kalkulacja',
        ' · okres: ', el('strong', null, monthLabel(cfg, curMonth())), '.'),
      el('div', { class: 'cw-scroll' }, diffTable('cwDiff', tg, diff)),
      offNote('cwDlgOff', diff),
      !g.levelsVerified ? alertLine('cwDlgGate', 'info', [el('strong', null, 'Tryb sprawdzania: '), 'po zapisie porównaj ceny w Selly z tabelą i potwierdź je przyciskiem nad kalkulatorem.'],
        'To zapis na produkcie testowym. Po potwierdzeniu zapis cen odblokuje się dla wszystkich produktów.') : null,
      // automat cen wg kalendarza: przełącznik trafia do tego zapisu (zwinięte — stan widać w nagłówku sekcji)
      tg.unsaved.months.length ? el('details', { class: 'cw-acc', id: 'cwAutoDFold' }, el('summary', { title: 'Czy panel ma sam zmieniać ceny w Selly, gdy kalendarz zmieni okres — ustawienie zapisze się razem z cenami' }, el('span', { class: 'cw-acc-t' }, 'Zmiana cen wg kalendarza'), autoSum),
        el('div', { class: 'cw-acc-b' }, autoBlock('D', () => { autoSum.textContent = autoInfo().text; renderLive(); }))) : null,
      // ceny poniżej minimum w INNYCH okresach: automat wyśle je tylko po zatwierdzeniu przez administratora (przy tym zapisie) — sekcja jest tylko wtedy, gdy dotyczy
      belowOther ? el('details', { class: 'cw-acc', id: 'cwBelowAutoBox', open: true }, el('summary', { title: 'Bez zatwierdzenia okresy z ceną poniżej minimum nie trafią do harmonogramu w Selly i pokaże ostrzeżenie' },
        el('span', { class: 'cw-alert-i', 'aria-hidden': 'true' }, '!'), el('span', { class: 'cw-acc-t' }, 'Ceny poniżej minimum w innych okresach')),
        el('p', { class: 'cw-hint cw-acc-b' }, chkAuto ? el('label', { class: 'cw-chk' }, chkAuto, ' Zatwierdzam ceny poniżej minimum w innych okresach (harmonogram w Selly)')
          : 'W innych okresach są ceny poniżej minimum — bez zatwierdzenia administratora nie trafią do harmonogramu w Selly.')) : null,
      el('details', { class: 'cw-acc', id: 'cwLimitsD' }, el('summary', { title: 'Co zostaje w Selly bez zmian po tym zapisie (szczegóły w kroku 4)' }, el('span', { class: 'cw-acc-t' }, 'Czego ten zapis nie zmienia')),
        el('p', { class: 'cw-hint cw-acc-b' }, 'Bez zmian zostają: ' + notItems(tg).map(x => x.plain).join('; ') + '. ', el('span', { id: 'cwVatLineD' }, vatSpan()), '. Po zapisie odczytamy ceny z Selly i pokażemy wynik dla każdego pola.')),
      gd === true ? el('p', { class: 'cw-hint', id: 'cwDlgPacks' }, el('strong', null, 'Rabaty za ilość (pakiety): '), groupDiffText() + ' — względem grupy rabatowej produktu w Selly.') : null,
      groupLine(true) ? el('p', { class: 'cw-hint', id: 'cwGroupLineD' }, groupLine(true) + '.') : null);
    // zapis grup wstrzymany (Strażnik / formularz grupy — price:get groupWrite.canWrite false): przycisk nie obiecuje rabatów, ostrzeżenie nad przyciskiem
    const groupWanted = !!g.groupsVerified && (gd === true || (gd === null && chosenQtys().length > 0)), gb = groupBlocked();
    const groupWill = groupWanted && !gb;
    if (groupWanted && gb) body.appendChild(alertLine('cwDlgGroupPaused', 'warn', [el('strong', null, 'Rabaty za ilość nie zapiszą się: '), gb.replace(/\.$/, '') + '. Ceny 1 szt.' + (S.data.schedule && S.data.schedule.mode === 'selly' && S.autoOn !== false ? ' i harmonogram okresów' : '') + ' zapiszą się normalnie.'],
      'Grupa rabatowa produktu w Selly zostanie bez zmian. Gdy Strażnik Selly potwierdzi formularz grupy (sam, przy kolejnym sprawdzeniu), zapisz ceny ponownie — rabaty za ilość dopiszą się wtedy.'));
    const schedWill = !!(S.data.schedule && S.data.schedule.mode === 'selly') && S.autoOn !== false;
    const saveParts = [changed.length ? nCen(changed.length) : '', groupWill ? 'rabaty za ilość' : '', schedWill ? 'harmonogram okresów' : ''].filter(Boolean);
    const otherMonths = !!(tg.unsaved && tg.unsaved.months && tg.unsaved.months.length);
    const afterOff = () => { const x = body.querySelector('#cwDlgOff'); return x ? x.nextSibling : body.querySelector('.cw-scroll').nextSibling; };   // wyłączone rodzaje zostają tuż pod tabelą cen
    if (!schedWill && !hurtAuto() && otherMonths) body.insertBefore(alertLine('cwDlgNoSched', 'info', [el('strong', null, 'Ceny innych okresów: '), S.autoOn === false ? 'zmiana cen wg kalendarza jest wyłączona.'
      : String((S.data.hurt && S.data.hurt.why) || 'przełączanie cen okresów jest wyłączone.').replace(/^Panel /, 'panel ') + ' Teraz zapiszą się ceny okresu „' + monthLabel(cfg, curMonth()) + '”.'],
      'Przełączanie cen okresów: panel sam wpisuje do Selly ceny (sklepową i hurt) w dniu startu każdego okresu wg kalendarza.'), afterOff());
    // ceny kolejnych okresów (sklepowa i poziomy 1–3) wpisuje panel w dniu startu okresu (modules/priceHurt.js) — zdanie z najbliższą datą
    const hi = hurtInfo();
    if (!schedWill && hurtAuto() && otherMonths) body.insertBefore(alertLine('cwDlgHurt', 'info',
      [el('strong', null, 'Kolejne okresy: '), 'teraz zapiszą się ceny bieżącego okresu; kolejne okresy panel ustawi sam w dniu ich startu (najbliższy: ', hi && hi.nextMs ? ddmm(hi.nextMs) + (hi.nextLabel ? ' → ' + hi.nextLabel : '') : 'brak zmian w kalendarzu', ').'],
      'Przełączanie cen okresów: ceny z planu, który zatwierdzasz tym zapisem (cenę sklepową i hurt), panel wpisze do Selly o północy dnia, w którym zaczyna się okres. Nic nie trzeba zapisywać ponownie.'), afterOff());
    const payload = { id, inputs: jsonInputs(), month: curMonth(), cfgVersion: S.data.version, ...profArg(), expect: Object.fromEntries(tg.items.map(i => [i.field, i.valueGr])), seen: Object.fromEntries(diff.map(d => [d.field, d.current])) };
    const key = JSON.stringify(payload);
    if (!S.op || S.op.key !== key) S.op = { key, id: newOp() };   // ponowienie tego samego zapisu = ten sam opId (bez duplikatu)
    const saveLabel = saveParts.length ? 'Zapisz w Selly: ' + saveParts.join(' + ') : 'Zapisz samą kalkulację';
      // etykieta = wszystko, co ten zapis zrobi w Selly: ceny bieżącego okresu, progi pakietów (grupa) i harmonogram kolejnych okresów
      const run = async ({ fail }) => {
        if (below.length && !isAdmin) { fail('Cena poniżej ceny minimalnej — zapis może zatwierdzić tylko administrator panelu.'); return; }
        // powrót z trybu Selly hurtu: NAJPIERW zmiana grupy (grupa z kwotami poziomów od detalu + wpisane ceny poziomów = podwójny rabat; serwer i tak odmawia)
        const leaving = hurtGroupNow();
        if (leaving) {
          try { S.groupRes = await api('price:groupSave', { id, inputs: payload.inputs, month: curMonth(), qtys: chosenQtys(), mode: S.groupMode || 'kwota', cfgVersion: S.data.version, ...profArg(), target: 'auto', opId: S.op.id + ':grp0' }); }
          catch (e) { throw new Error('Nie udało się zmienić grupy rabatowej przed wyjściem z trybu Selly hurtu (' + ((e && e.message) || 'błąd') + ') — nic więcej nie zapisano.'); }
          if (!S.groupRes || !S.groupRes.ok) throw new Error('Grupa rabatowa nie zmieniła się w Selly (odczyt kontrolny) — ceny poziomów NIE zostały wpisane. Sprawdź grupę produktu w Selly.');
        }
        let res;
        try { res = await api('price:save', { ...payload, auto: S.autoOn !== false, ...(below.length ? { confirmBelow: true } : {}), ...(chkAuto && chkAuto.checked ? { confirmBelowAuto: true } : {}), ...(jumps.length ? { confirmJump: true } : {}), opId: S.op.id }); }
        catch (e) { if (e && e.code === 409) load(true, S.profileId); throw e; }   // ceny w Selly albo ustawienia zmieniły się — w tle pobieramy świeże dane do nowego podglądu
        const opBase = S.op.id;
        S.lastResult = res; S.saved = snapshotKey(); S.op = null; S.schedRes = null; S.cleanRes = null; S.sellyHurt = null;
        if (!leaving) S.groupRes = null;
        // rabaty za ilość: grupa dobierana sama (identyczna / nowa „OSA: …”, sprzątanie nieużywanych) — po odblokowaniu zapisu grup
        // wywołanie tylko, gdy progi w Selly różnią się od kalkulacji (albo nie wiadomo, a są progi) — oszczędza budżet Selly; puste progi = odpięcie od grupy
        const qtys = chosenQtys();
        if (leaving) { /* grupa zmieniona przed zapisem cen */ }
        else if (res.groups && res.groups.enabled && res.groups.canWrite === false && (gd === true || (gd === null && qtys.length))) S.groupRes = { error: res.groups.why || 'zapis grup rabatowych jest wstrzymany', paused: true };
        else if (res.groups && res.groups.enabled && (gd === true || (gd === null && qtys.length))) {
          try { S.groupRes = await api('price:groupSave', { id, inputs: payload.inputs, month: curMonth(), qtys, mode: S.groupMode || 'kwota', cfgVersion: S.data.version, ...profArg(), target: 'auto', ...(S.loadedGroup ? { preferGroupId: S.loadedGroup.id } : {}), opId: opBase + ':grp' }); }
          catch (e) { S.groupRes = { error: (e && e.message) || 'błąd' }; }
        }
        // okresy przełączane przez Selly (modules/priceCompat.js): po zapisie cen uzgodnienie własnych automatyzacji w tle (serwer i tak pilnuje znacznika produktu)
        if (res.compat && res.compat.on) { S.data.compat = res.compat; compatSync().catch(() => {}); }
        // harmonogram w Selly („Automatyzacje zmian cen”) — tylko gdy serwer mówi „selly” (formularz znany i sprawdzony); inaczej nocny automat panelu
        if (res.schedule && res.schedule.mode === 'selly' && res.auto && res.auto.on) {
          try { S.schedRes = await schedSaveAll({ id }, opBase + ':sched'); } catch (e) { S.schedRes = { error: (e && e.message) || 'błąd' }; }
        }
        // tryb panelu: produkt miał automatyzacje panelu w Selly („OSA: …”) — usuwamy je (serwer: tylko własne tego produktu, cudzych nie dotyka)
        else if (res.schedCleanup) {
          try { S.cleanRes = await api('price:schedSave', { id, opId: opBase + ':clean' }); } catch (e) { S.cleanRes = { error: (e && e.message) || 'błąd' }; }
        }
        const gf = groupFail(), hn = res.hurt && res.hurt.active && res.auto && res.auto.on ? res.hurt.nextMs : null;
        flash('', !res.allSaved ? 'Nie wszystkie ceny zapisały się w Selly — sprawdź wynik w kroku 4' : gf ? 'Ceny zapisane w Selly, ale rabaty za ilość NIE zapisały się: ' + gf
          : hn ? 'Zapisano ceny bieżącego okresu; kolejne okresy panel ustawi sam w dniu ich startu (najbliższy: ' + ddmm(hn) + ')' : 'Zapisano ceny w Selly i sprawdzono odczytem', res.allSaved && !gf ? undefined : 'error');
        if (o.onSellySaved) o.onSellySaved();
        await load(true, S.profileId);
      };
    if (!risky && !details) return saveNow(run);
    // okno z ostrzeżeniem = ostrzeżenia i tabela; objaśnienia (kolejne okresy, czego zapis nie zmienia) zostają w kroku 4 i w oknie „na życzenie”, żeby przyciski były widoczne bez przewijania
    if (!details) for (const k of ['cwDlgNoSched', 'cwDlgHurt', 'cwAutoDFold', 'cwLimitsD']) { const n = body.querySelector('#' + k); if (n) n.remove(); }
    confirmDialog({ id: 'cwSaveDlg', title: risky ? 'Sprawdź ceny przed zapisem' : 'Zapisać ceny w Selly?', body, write: 'produkty', cancelLabel: risky ? 'Wróć i popraw' : 'Anuluj', confirmLabel: saveLabel + (below.length || jumps.length ? ' mimo to' : ''), onConfirm: run });
  }
  /**
   * Zapis w TRYBIE SELLY HURTU: podgląd dokładnie tego, co zmieni się w Selly (cena sklepowa, opróżnione ceny poziomów, wiersze grupy rabatowej, automatyzacje detalu)
   * → potwierdzenie → price:save selly (najpierw poziomy puste — przy błędzie dalej klienci hurtowi płacą najwyżej detal, nigdy podwójny rabat) → price:groupSave
   * mode 'selly' (serwer przelicza progi i porównuje odcisk z podglądem; grupa tylko przy pustych poziomach) → uzgodnienie automatyzacji detalu (compatSync).
   */
  async function openSellySave(details) {
    const l = list(), h = sellyPlan(), cfg = S.data.config;
    if (!l) return;
    if (!h || !h.ok) { flash('', 'Trybu Selly hurtu nie da się zapisać: ' + (h ? h.issues.map(i => i.text).join(' ') : 'nie udało się policzyć grupy'), 'error'); return; }
    const tg = targets(), items = sellyItems(tg), prod = sellyProduct(), diff = sellyCompare(items, prod);
    const below = tg.items.filter(i => i.below), isAdmin = isAdminNow(), g = gate(), c = S.data.compat && typeof S.data.compat === 'object' ? S.data.compat : null;
    const jumps = jumpsOf(diff.filter(d => d.field === 'price'));
    const retail = diff.find(d => d.field === 'price'), lv = diff.filter(d => d.field !== 'price'), lvNow = lv.filter(d => d.current);
    const sig = PS.tierSig(h.tiers), gd = groupDiff();
    const periods = c && c.on && c.profileOk ? 'Okresy detalu przełączy Selly („Automatyzacje zmian cen” panelu „OSA okresy: …”) — po zapisie panel uzgodni je z Selly; produkt dołącza w okresie szczytowym.'
      : 'Cenę sklepową w kolejnych okresach wpisze automat panelu' + (c && c.reasons && c.reasons.length ? ' (' + String(c.reasons[0]).replace(/[.]$/, '') + ')' : '') + ' — hurt i tak pójdzie za nią sam.';
    const body = el('div', { class: 'cw-save-dlg', id: 'cwSellyDlgBody' },
      below.length ? el('div', { class: 'cw-alert warn', id: 'cwSellyBelowBox' }, el('span', { class: 'cw-alert-i', 'aria-hidden': 'true' }, '!'),
        el('span', { class: 'cw-alert-t' }, el('strong', null, nCen(below.length)), ' poniżej ceny minimalnej: po kosztach zostanie za mały zysk albo strata.' + (isAdmin ? '' : ' Taki zapis może zatwierdzić tylko administrator panelu.'))) : null,
      jumpNote('cwSellyDlgJump', diff.filter(d => d.field === 'price')),
      el('p', { class: 'cw-dlg-lead' }, 'Tryb Selly hurtu — w Selly zmieni się dokładnie to:'),
      el('ul', { class: 'cw-plan', id: 'cwSellyPlan' },
        el('li', { id: 'cwSellyRetail' }, el('strong', null, 'Cena sklepowa: '), retail ? (retail.changed ? (retail.current == null ? 'brak' : zlPlain(retail.current)) + ' → ' + zlPlain(retail.target) : zlPlain(retail.target) + ' (bez zmian)') : '—',
          ' · okres „' + monthLabel(cfg, curMonth()) + '”.'),
        el('li', { id: 'cwSellyLevels' }, el('strong', null, 'Ceny poziomów 1–3: '), lvNow.length ? 'zostaną opróżnione (teraz: ' + lvNow.map(d => PS.FIELD_LABEL[d.field].replace('Cena – ', '') + ' ' + zlPlain(d.current)).join(', ') + ')' : 'już puste (bez zmian)',
          ' — cenę klienta z poziomem liczy grupa rabatowa.'),
        el('li', { id: 'cwSellyGroup' }, el('strong', null, 'Grupa rabatowa „Rabaty wg ilości”: '), gd === false ? 'bez zmian (progi w Selly już takie jak niżej)' : 'panel przypnie produkt do grupy o identycznych progach albo utworzy nową »' + PS.groupName(h, 'selly') + '«', '. Rabaty w zł od ceny sklepowej:'),
        el('li', { id: 'cwSellyAuto' }, el('strong', null, 'Automatyzacje detalu: '), periods)),
      el('div', { class: 'cw-scroll' }, sellyTable('cwSellyDlgT', h)),
      offNote('cwSellyDlgOff', diff),
      sellyIssues(h, 'cwSellyDlgIssues'),
      !g.sellyVerified ? alertLine('cwSellyDlgGate', 'info', [el('strong', null, 'Produkt testowy: '), 'po zapisie sprawdź w sklepie jako klient z poziomem 1: cena = cena sklepowa − kwota z wiersza „od 1 szt.”; potem potwierdź nad krokiem 4.'],
        'Do potwierdzenia tryb działa tylko na produkcie testowym. Powrót: wyłącz „Hurt przez grupę rabatową Selly” i zapisz ceny ponownie — panel zmieni grupę i wpisze ceny poziomów.') : null,
      el('p', { class: 'cw-hint' }, 'Kolejność zapisu: ceny produktu (poziomy puste), potem grupa rabatowa, na końcu uzgodnienie automatyzacji. Gdy grupa się nie zapisze, klienci hurtowi zobaczą chwilowo cenę sklepową — panel pokaże to na czerwono.'));
    const payload = { id, inputs: jsonInputs(), month: curMonth(), cfgVersion: S.data.version, ...profArg(), selly: true,
      expect: Object.fromEntries(items.map(i => [i.field, i.valueGr])), seen: Object.fromEntries(diff.map(d => [d.field, d.current])) };
    const key = JSON.stringify(payload) + sig;
    if (!S.op || S.op.key !== key) S.op = { key, id: newOp() };
      const run = async ({ fail }) => {
        if (below.length && !isAdmin) { fail('Cena poniżej ceny minimalnej — zapis może zatwierdzić tylko administrator panelu.'); return; }
        let res;
        try { res = await api('price:save', { ...payload, auto: S.autoOn !== false, ...(below.length ? { confirmBelow: true } : {}), ...(jumps.length ? { confirmJump: true } : {}), opId: S.op.id }); }
        catch (e) { if (e && e.code === 409) load(true, S.profileId); throw e; }
        const opBase = S.op.id;
        S.lastResult = res; S.saved = snapshotKey(); S.op = null; S.groupRes = null; S.schedRes = null; S.cleanRes = null; S.sellyHurt = null;
        if (res.allSaved) {
          try { S.groupRes = await api('price:groupSave', { id, inputs: payload.inputs, month: curMonth(), qtys: chosenQtys(), mode: 'selly', cfgVersion: S.data.version, ...profArg(), target: 'auto', expectSig: sig, opId: opBase + ':grp' }); }
          catch (e) { S.groupRes = { error: (e && e.message) || 'błąd' }; }
        } else S.groupRes = { error: 'ceny poziomów nie opróżniły się w Selly — grupy nie zapisano (inaczej podwójny rabat)' };
        if (res.compat && res.compat.on) { S.data.compat = res.compat; compatSync().catch(() => {}); }
        const gf = groupFail();
        flash('', !res.allSaved ? 'Nie wszystkie ceny zapisały się w Selly — sprawdź wynik w kroku 4' : gf ? 'Ceny zapisane, ale grupa rabatowa trybu Selly NIE zapisała się: ' + gf + ' — klienci hurtowi widzą teraz cenę sklepową'
          : 'Zapisano w trybie Selly hurtu: poziomy puste, grupa rabatowa z kwotami od detalu (sprawdzone odczytem)', res.allSaved && !gf ? undefined : 'error');
        if (o.onSellySaved) o.onSellySaved();
        await load(true, S.profileId);
      };
    // produkt już w tym trybie (poziomy puste, grupa trybu Selly) i cena bez ryzyka = zwykły zapis bez okna; wejście w tryb zmienia sposób liczenia hurtu → okno
    if (!details && g.sellyVerified && hurtGroupNow() && !lvNow.length && !below.length && !jumps.length) return saveNow(run);
    confirmDialog({ id: 'cwSellyDlg', title: 'Zapisać ceny w trybie Selly hurtu?', body, write: 'produkty', confirmLabel: 'Zapisz w Selly: tryb Selly hurtu', onConfirm: run });
  }
  /** Produkt testowy w trybie Selly hurtu przed potwierdzeniem: co sprawdzić w sklepie i „Działa — odblokuj” (serwer wymaga zgodnego zapisu z ostatnich 7 dni). */
  function sellyGateBar() {
    const g = gate();
    if (g.sellyVerified || !isAdminNow() || String(id) !== g.testProductId || !hurtGroupNow()) return null;
    const pr = g.probes && g.probes.selly, h = sellyPlan(), t1 = h && h.rows[0], r = S.data.product.prices.price;
    const l1 = t1 && t1.cells.find(x => x.field === 'discount_price_level_1');
    const how = 'Zaloguj się w sklepie jako klient z poziomem cen 1 (np. klient testowy) i otwórz ten produkt (jest ukryty — link bezpośredni): cena i koszyk przy 1 szt. = '
      + (r != null && l1 ? zlPlain(r) + ' − ' + zlPlain(l1.amountGr) + ' = ' + zlPlain(r - l1.amountGr) : 'cena sklepowa − kwota z wiersza „od 1 szt.”') + '. Po zmianie okresu (automatyzacja −X %) nadal cena sklepowa − ta sama kwota.';
    const btn = el('button', { type: 'button', class: 'secondary small', id: 'cwSellyOk', write: 'produkty', disabled: pr && pr.valid ? null : true,
      title: pr && pr.valid ? 'Potwierdza, że w sklepie cena klienta z poziomem = cena sklepowa − kwota z grupy — odblokowuje tryb Selly hurtu dla wszystkich produktów' : 'Najpierw zapisz produkt w trybie Selly hurtu — zapis musi skończyć się zgodnym odczytem grupy, przypięciem i pustymi poziomami (ostatnie 7 dni)',
      onclick: () => confirmDialog({ id: 'cwSellyOkDlg', title: 'Tryb Selly hurtu działa w sklepie?', write: 'produkty', confirmLabel: 'Potwierdzam — odblokuj tryb Selly hurtu',
        body: 'Potwierdzasz, że na produkcie testowym (ID ' + g.testProductId + ') klient z poziomem cen 1 widzi w sklepie i w koszyku cenę sklepową pomniejszoną o kwotę z grupy rabatowej. Od tej chwili tryb Selly hurtu będzie dostępny dla wszystkich produktów.',
        onConfirm: async () => { await api('price:verifySet', { sellyVerified: true, confirm: true, opId: newOp() }); flash('', 'Potwierdzono — tryb Selly hurtu odblokowany'); await load(true, S.profileId); } }) }, 'Działa w sklepie — odblokuj tryb Selly');
    return alertLine('cwSellyCheck', 'info cw-gate', [el('strong', null, 'Tryb Selly hurtu — sprawdź w sklepie: '), how], 'Odblokowanie wymaga zgodnego zapisu trybu na tym produkcie (grupa zgodna, produkt przypięty, poziomy puste) z ostatnich 7 dni — serwer sprawdza to ponownie.', btn);
  }
  /** Po zapisie w trybie panelu: usunięte automatyzacje panelu w Selly i (administrator) zajętość miejsc — tylko informacja, cudzych nie usuwa. */
  function cleanLine() {
    const c = S.cleanRes;
    if (!c) return null;
    if (c.error || c.why) return el('p', { class: 'cw-hint', id: 'cwCleanRes' }, 'Nie usunięto dawnych automatyzacji panelu w Selly (' + String(c.error || c.why).replace(/[.]$/, '') + ') — panel spróbuje przy następnym zapisie.');
    const sl = c.slots;
    if (!c.removed && !sl) return null;
    return el('p', { class: 'cw-hint', id: 'cwCleanRes' },
      c.removed ? 'Usunięto ' + c.removed + (c.removed === 1 ? ' dawną automatyzację' : ' dawne automatyzacje') + ' panelu w Selly — ceny okresów ustawia teraz panel. ' : '',
      sl ? el('span', { class: 'tip', id: 'cwSlots', title: 'Tylko informacja: „Automatyzacje zmian cen” w Selly mieszczą ograniczoną liczbę wpisów. Panel nie usuwa Twoich automatyzacji — zakończone możesz usunąć sam w Selly.' },
        'Automatyzacje Selly: ' + sl.used + (sl.limit ? '/' + sl.limit : '') + ' zajęte, zakończonych: ' + sl.ended) : null);
  }
  function resultBox() {
    const res = S.lastResult;
    if (!res) return null;
    const txt = { saved: 'zapisane ✓', unchanged: 'bez zmian', differs: 'Selly ma inną wartość', unverified: 'zapis wysłany, odczyt kontrolny się nie udał', error: 'błąd' };
    return el('div', { class: 'notice ' + (res.allSaved && !groupFail() ? 'ok' : 'error'), id: 'cwResult', role: 'status' },
      el('strong', null, res.allSaved ? 'Ceny zapisane w Selly i potwierdzone odczytem.' : 'Część cen nie zapisała się w Selly — popraw i zapisz ponownie (zapisane pola nie zostaną wysłane drugi raz).'),
      el('ul', { class: 'cw-issues' }, res.results.map(r => el('li', { class: r.state === 'saved' || r.state === 'unchanged' ? null : 'cw-bad' }, PS.FIELD_LABEL[r.field] + ': ' + (res.selly && r.field !== 'price' ? 'pusta (hurt z grupy rabatowej)' : r.target === 0 ? 'pusta (rodzaj klienta wyłączony)' : zl(r.target)) + ' — ' + txt[r.state] + (r.state === 'differs' ? ' (' + (r.read == null ? 'brak' : zl(r.read)) + ')' : '')))),
      cleanLine(),
      groupFail() ? el('p', { class: 'cw-bad', id: 'cwGroupFail' }, el('strong', null, 'Rabaty za ilość NIE zapisały się: '), groupFail() + '. Ceny 1 szt. są zapisane; grupę rabatową ustawisz w ', el('a', { href: '#/hurt' }, 'Sprzedaży hurtowej'), ' albo zapisz ponownie po usunięciu przyczyny.') : null,
      el('button', { type: 'button', class: 'ghost small', title: 'Ukrywa ten komunikat', onclick: () => { S.lastResult = null; renderLive(); } }, 'Ukryj'));
  }
  /** Eksport: wszystkie kombinacje (te same kolumny co krok „Szczegóły”). */
  function exportTable() {
    const l = list(), cfg = S.cfg, n = gr => Number(gr) / 100, rn = r => Number(R.roundHalf(r)) / 100, pc = r => Number(R.roundHalf(R.mul(r, R.rat(10000)))) / 100;
    const shown = new Set(PS.shownMonthIds(cfg)), lr = l ? visRows().filter(r => shown.has(r.month)) : [];   // jedna „Wyprzedaż” (jak zakładki)
    const errors = lr.filter(r => r.status === 'error').length;
    const PCT = ['profitPct', 'marginPct', 'nominalDiscount', 'effectiveDiscount'];
    return { file: 'cennik-produkt-' + id, sheet: 'Cennik', note: 'Kalkulacja cen: ' + S.data.product.name + ' (ID ' + id + '). Ceny w złotych.' + (errors ? ' UWAGA — ceny poniżej minimum: ' + errors + '.' : ''),
      columns: COLUMNS.map(([k, numOf]) => ({ header: T.columns[k] + (PCT.includes(k) ? ' (%)' : ''), ...(numOf ? { type: 'number' } : {}) })),
      rows: l ? lr.map(r => [Number(r.qty), customerLabel(cfg, r.customerId), monthLabel(cfg, r.month), n(r.netUnit), n(r.grossUnit), n(r.netTotal), n(r.grossTotal), rn(r.feeUnit), rn(r.profitUnit), rn(r.profitTotal),
        pc(r.profitPct), pc(r.marginPct), pc(r.nominalDiscount), pc(r.effectiveDiscount), T.status[r.status] + (r.aboveMax ? ', ' + T.status.aboveMax : '')]) : [] };
  }

  // ── tryb sprawdzania zapisu (bramka weryfikacji formatu cen poziomów) ────────
  function gateBar() {
    const g = gate();
    if (g.levelsVerified) return null;
    const admin = isAdminNow(), onTest = String(id) === g.testProductId;
    const why = 'Panel jeszcze nie potwierdził na prawdziwym Selly, że ceny poziomów 1–3 zapisują się tak, jak je liczy. Dlatego pierwszy zapis robi administrator na produkcie testowym, sprawdza ceny w Selly i odblokowuje zapis dla wszystkich. Liczenie i „Zapamiętaj kalkulację” działają normalnie.';
    const confirmBtn = admin ? el('button', { type: 'button', class: 'secondary small', id: 'cwGateOk', write: 'produkty', title: 'Potwierdza, że ceny zapisane na produkcie testowym zgadzają się w Selly — odblokowuje zapis cen dla wszystkich produktów',
      onclick: () => confirmDialog({ id: 'cwGateDlg', title: 'Potwierdzić, że ceny w Selly się zgadzają?', write: 'produkty', confirmLabel: 'Potwierdzam — odblokuj zapis cen',
        body: 'Potwierdzasz, że po zapisie na produkcie testowym (ID ' + g.testProductId + ') cena sklepowa i ceny poziomów 1–3 w Selly są takie jak w tabeli. Od tej chwili zapis cen będzie dostępny dla wszystkich produktów i osób z prawem zmian w Produktach.',
        onConfirm: async () => { await api('price:verifySet', { verified: true, confirm: true, opId: newOp() }); flash('', 'Potwierdzono — zapis cen odblokowany'); await load(true, S.profileId); } }) }, 'Ceny się zgadzają — odblokuj zapis') : null;
    return alertLine('cwGate', 'info cw-gate', [el('strong', null, 'Zapis cen w trybie sprawdzania'), ' — na razie tylko administrator, na ',
      onTest ? el('strong', null, 'tym produkcie testowym') : el('a', { href: '#/produkty/' + encodeURIComponent(g.testProductId) + '?tab=ceny', title: 'Otwiera kartę produktu testowego na zakładce „Ceny”' }, 'produkcie testowym (ID ' + g.testProductId + ')'), '.'], why, confirmBtn);
  }

  // ── całość ──────────────────────────────────────────────────────────────────
  const live = { inp: {}, err: {} };   // węzły odświeżane bez przebudowy pól wejściowych (fokus zostaje w polu)
  let drawer = null;
  function renderLive() {
    if (!alive || !S.data || !live.body) return;
    renderTick++;
    const l = list(), all = S.res ? (S.res.ok ? S.res.list.issues : S.res.issues) : [];
    // pola kroku 1: błędy przy polach (błąd wpisu albo komunikat rdzenia dla tego pola)
    const { c, q, m } = parsed();
    const fieldErr = (path, v, raw) => { if (raw.trim() === '') return ''; if (!v.ok) return parseError(v); const is = all.find(i => i.path === path && i.level === 'error'); return is ? P.issueText(is) : ''; };
    live.err.cost.textContent = fieldErr('input.costGr', c, S.cost); live.err.qty.textContent = fieldErr('input.qty', q, S.qty);
    live.err.max.textContent = S.max.trim() === '' ? '' : !m.ok ? parseError(m) : m.value <= 0n ? T.issues.maxPriceNonPositive : '';
    live.clear.disabled = [S.cost, S.qty, S.max].every(v => v === '');
    live.undo.disabled = !hist.canUndo(); live.redo.disabled = !hist.canRedo();
    const scr = isScrubbing();   // podczas przeciągania komunikaty i krok Selly stoją w miejscu (nie skaczą przy każdym kroku)
    if (!scr) {
      const ae = document.activeElement;
      const keepFocus = ae && live.body.contains(ae) ? (ae.dataset.cell ? '[data-cell="' + CSS.escape(ae.dataset.cell) + '"]' : ae.id && ae.id !== 'cwEdit' ? '#' + CSS.escape(ae.id) : '') : '';
      const blocked = S.res && !S.res.ok && S.res.issues.some(i => !(i.path || '').startsWith('input.'));
      const oSum = overrideSum();
      live.body.replaceChildren(...[
        S.cleared ? el('div', { class: 'notice info cw-row', id: 'cwNotice' }, el('span', null, t('details.overridesCleared', { count: S.cleared })), el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'ghost small', title: 'Ukrywa ten komunikat', 'aria-label': 'Zamknij', onclick: () => { S.cleared = 0; renderLive(); } }, '×')) : null,
        !l && !blocked ? el('div', { class: 'cw-empty-state', id: 'cwHint' }, el('h3', null, T.empty.title), el('p', null, T.empty.text),
          el('p', { class: 'cw-small', id: 'cwNowLine' }, 'Teraz w Selly: ', PS.FIELDS.filter(f => Object.values(S.data.mapping.customers).includes(f)).map(f => el('span', { class: 'cw-now' }, PS.FIELD_LABEL[f] + ' — w Selly: ' + (S.data.product.prices[f] ? zl(S.data.product.prices[f]) : 'brak'))))) : null,
        periodLine(),
        compatLine(S.data.compat, { onSettings: () => setTab('settings') }),
        blocked ? issueList(S.res.issues.filter(i => !(i.path || '').startsWith('input.')), T.issues.fixSettings) : null,
        l ? el('section', { class: 'cw-sec', id: 'cwStep2' }, stepHeader(2, T.steps.result, T.steps.resultHint), summary(), calcNotes(visIssues())) : null,
        // „Elastyczny cennik” ma sens dopiero przy cenie maksymalnej albo ręcznie zmienionej cenie bazowej — wcześniej go nie pokazujemy
        l ? el('section', { class: 'cw-sec', id: 'cwStep3' }, stepHeader(3, T.steps.priceList, T.steps.priceListHint,
          S.flexible || (m.ok && m.value > 0n) || S.overrides.base !== undefined ? toggleSwitch({ id: 'cwFlexible', label: T.flex.label, checked: S.flexible, tip: T.flex.tooltip, onChange: v => { S.flexible = v; change('flexible'); } }) : null),
          el('div', { class: 'cw-card' }, kindsBar(), amountMatrix(V), el('div', { id: 'cwMatrixHost' }, priceMatrix(V)))) : null,
        l ? el('section', { class: 'cw-sec', id: 'cwStep4' }, stepHeader(4, 'Selly', 'Co trafi do sklepu po zapisie'), el('div', { class: 'cw-card' }, resultBox(), sellyGateBar(), sellyStep())) : null,
        l ? proZone(oSum) : null,
        l && !S.details && oSum ? el('div', { class: 'cw-row' }, detailsTools(V, oSum)[1]) : null,
      ].filter(Boolean));
      if (keepFocus) { const f = root.querySelector(keepFocus); if (f && document.activeElement !== f) f.focus(); }
    } else {
      const h = root.querySelector('#cwMatrixHost'), s = root.querySelector('#cwSums'), tb = root.querySelector('#cwTbl');
      if (l && h) h.replaceChildren(priceMatrix(V));
      if (l && s) s.replaceWith(summary());
      if (l && tb && !tb.contains(document.activeElement)) tb.replaceWith(priceTable(V));
    }
    // panel „Skąd ta cena?”
    if (!scr) {
      const hadFocus = drawer && drawer.contains(document.activeElement) ? document.activeElement.id : '';
      if (drawer) drawer.remove();
      drawer = l ? breakdownDrawer(V) : null;
      if (drawer) { drawer.hidden = S.tab !== 'calc'; root.append(drawer); if (hadFocus) { const f = drawer.querySelector('#' + CSS.escape(hadFocus)); if (f) f.focus(); } }
    }
    root.classList.toggle('cw-has-drawer', !!drawer);
    // pasek zapisu
    const why = !l ? 'Podaj koszt zakupu i liczbę sztuk, żeby policzyć cennik' : !targets().items.length ? 'Żaden rodzaj klienta z ceną w Selly nie jest włączony — nie ma czego zapisać' : gateBlocks() ? 'Zapis cen jest w trybie sprawdzania — do potwierdzenia przez administratora ceny można zapisać tylko na produkcie testowym (ID ' + gate().testProductId + '). Kalkulację zapiszesz przyciskiem obok.' : !S.data.live ? 'Selly chwilowo nie odpowiada — ceny pokazane z kopii panelu; odśwież widok, żeby zapisać' : S.data.product.vatBp === null ? 'Produkt nie ma w Selly poprawnej stawki VAT — ustaw ją w polach produktu' : '';
    const adminOnly = !why && !isAdminNow() && targets().items.some(i => i.below) ? 'Cena poniżej minimum: zapis może zatwierdzić tylko administrator panelu — podnieś cenę albo poproś administratora' : '';
    live.save.disabled = !!why || !!adminOnly || !canSave(); live.save.title = why || adminOnly || 'Zapisuje w Selly ceny z kroku 4 (1 szt., bieżący okres) i sprawdza je odczytem. Zapyta tylko przy ryzykownej cenie';
    const dirty = handle.dirty();
    live.keep.disabled = !l || !dirty; live.keep.title = !l ? 'Najpierw podaj koszt zakupu i liczbę sztuk' : dirty ? KEEP_TIP : 'Kalkulacja jest zapamiętana w panelu — kolejne zmiany pól albo cen włączą przycisk ponownie';
    let status = '', todo = false, brief = null;
    if (l) {
      const diff = sellyOn() ? sellyCompare(sellyItems(targets()), sellyProduct()) : PS.compare(targets().items, sellyProduct()), ch = diff.filter(d => d.changed).length, gd = groupDiff() === true;
      const sp = stalePlan().length > 0;
      todo = dirty || ch > 0 || gd || sp;
      const chg = diff.filter(d => d.changed), one = chg.find(d => d.field === 'price') || chg[0];   // „było → będzie” w pasku; klik = wszystkie zmiany
      if (one) brief = [el('span', { class: 'cw-brief-l' }, one.field === 'price' ? 'Cena sklepowa ' : 'Hurt ' + one.field.slice(-1) + ' '), one.current ? zl(one.current) : 'brak', ' → ', el('strong', null, one.cleared ? 'pusta' : zl(one.target)), chg.length > 1 ? ' i ' + (chg.length - 1) + (chg.length === 2 ? ' inna' : few(chg.length - 1) ? ' inne' : ' innych') : ''];
      else if (gd && !groupBlocked()) brief = ['Zobacz zmiany rabatów za ilość'];
      status = (dirty ? 'Kalkulacja niezapisana · ' : '') + (ch ? 'do zmiany w Selly: ' + ch + ' z ' + diff.length + ' (' + monthLabel(S.data.config, S.month) + ')' : sp ? 'plan automatu do odświeżenia' : 'ceny w Selly zgodne z kalkulacją ✓') + (gd ? (groupBlocked() ? ' · rabaty za ilość NIE zapiszą się (wstrzymane)' : ' · rabaty za ilość do zapisu') : '');
    }
    if (!scr) { const pb = root.querySelector('#cwProblems'), n = pb ? Number(pb.dataset.warn) : 0; live.warn.hidden = !n; live.warn.textContent = 'uwagi: ' + n; }
    live.brief.hidden = !brief; live.brief.replaceChildren(...(brief || []));
    if (brief) status = [dirty ? 'Kalkulacja niezapisana' : '', groupDiff() === true ? (groupBlocked() ? 'rabaty za ilość NIE zapiszą się (wstrzymane)' : 'rabaty za ilość do zapisu') : ''].filter(Boolean).join(' · ');   // ile i jakie ceny — mówi podsumowanie obok
    if (adminOnly) status = 'Cena poniżej minimum: zapisze ją tylko administrator';
    live.status.classList.toggle('cw-warn-t', !!adminOnly);
    live.status.textContent = status; live.status.title = status + (l && groupBlocked() ? ' — ' + groupBlocked() : '');
    // Pasek zapisu tylko wtedy, gdy jest co zapisać: kalkulacja różni się od zapamiętanej albo ceny w Selly różnią się od kalkulacji.
    // Gdy wszystko jest aktualne — sama cicha linia „zgodne ✓” (bez przycisków, które i tak nic by nie zmieniły).
    S.todo = todo;
    showWhenDirty(live.bar, todo && S.tab === 'calc');
    live.ok.hidden = !(l && !todo && S.tab === 'calc');
    live.ok.textContent = l && !todo ? 'Kalkulacja zapamiętana, ceny w Selly zgodne z kalkulacją ✓' + (groupDiff() === false && !retailOff() && chosenQtys().length ? ' (także rabaty za ilość)' : '') + ' — nie ma nic do zapisania' : '';
  }
  function setTab(v) {
    S.tab = v; live.title.textContent = v === 'settings' ? 'Ustawienia cennika' : 'Kalkulator cen';
    live.back.hidden = v !== 'settings'; live.tools.hidden = v !== 'calc';
    live.calc.hidden = v !== 'calc'; live.settings.hidden = v !== 'settings'; live.bar.hidden = v !== 'calc' || !S.todo; live.ok.hidden = v !== 'calc' || !!S.todo || !list();
    if (drawer) drawer.hidden = v !== 'calc';
    if (v !== 'settings' || live.settingsLoaded) return;
    live.settingsLoaded = true;
    const d = S.data;
    live.settings.replaceChildren(loadingBox('Wczytuję ustawienia…'));
    import('./cenyUstawienia.js?v=e1beff35').then(m => { if (alive) live.settings.replaceChildren(m.settingsPanel({ config: d.config, mapping: d.mapping0 || d.mapping, version: d.version, isDefault: d.isDefault, profileId: S.profileId, profiles: d.profiles || null, gate: d.gate || null,
      onSaved: async () => { dropOverrides(); const tab = S.tab; if (await load(true, S.profileId)) { hist.reset(snap()); if (tab === 'settings') setTab('settings'); flash('', 'Zapisano ustawienia — ceny przeliczone wg nowych ustawień'); } },
      onProfiles: async pid => { const tab = S.tab; if (pid && pid !== S.profileId) dropOverrides(); if (await load(true, pid || S.profileId)) { hist.reset(snap()); if (tab === 'settings') setTab('settings'); } } })); })
      .catch(() => { live.settingsLoaded = false; live.settings.replaceChildren(el('div', { class: 'notice error' }, 'Nie udało się wczytać ustawień — wróć do kalkulatora i otwórz „Więcej ▾ → Ustawienia cennika” ponownie.')); });
  }
  /** Przełączenie kalkulator ↔ ustawienia z ręki (menu, „← Kalkulator”, klawisz U / Esc): po przewinięciu w dół wraca na górę widoku. */
  function switchTab(v) {
    if (!live.title || v === S.tab) return;
    setTab(v);
    if (live.head && root.getBoundingClientRect().top < (parseFloat(getComputedStyle(live.head).top) || 0)) root.scrollIntoView({ block: 'start' });
    const f = v === 'settings' ? live.back : live.more && live.more.querySelector('button');
    if (f) f.focus({ preventScroll: true });
  }
  /** Ctrl+S w kalkulatorze: ten sam przebieg co klik (zapis od razu, okno tylko przy ryzykownej cenie). false = oddaj ekranowi (np. pola karty produktu). */
  function keySave() {
    const ae = document.activeElement;
    if (ae && isTyping(ae) && !root.contains(ae)) return false;   // fokus w innym formularzu (np. pola cen karty produktu pod kalkulatorem)
    const inCard = !!root.closest('.pk-root');
    if (S.tab === 'settings') {
      const b = root.querySelector('#cuSave');
      if (b && b.offsetParent !== null && !b.disabled) { b.click(); return true; }
      if (inCard) return false;
      flash('', 'Nie ma zmian w ustawieniach cennika do zapisania'); return true;
    }
    if (live.bar && !live.bar.hidden && live.bar.offsetParent !== null) {
      if (live.save.disabled) { flash('', live.save.title || 'Zapis cen jest teraz niedostępny'); return true; }
      live.save.click(); return true;
    }
    if (inCard) return false;
    flash('', list() ? 'Nie ma nic do zapisania — ceny w Selly są zgodne z kalkulacją' : 'Najpierw podaj koszt zakupu i liczbę sztuk'); return true;
  }
  // Przyklejony nagłówek (css/produkt.css → .cw-head): jego wysokość (--cw-head-h) przesuwa pasek ustawień i margines przewijania pól;
  // .cw-stuck (cień, na telefonie zwięźlej) tylko wtedy, gdy nagłówek naprawdę stoi przy górnym pasku.
  let headRo = null, headRaf = 0;
  const onScroll = () => { if (!headRaf) headRaf = requestAnimationFrame(syncHead); };
  function syncHead() {
    headRaf = 0;
    const h = live.head;
    if (!alive || !h || !h.isConnected) return;
    const cs = getComputedStyle(h), on = cs.position === 'sticky' && h.getClientRects().length > 0;
    root.style.setProperty('--cw-head-h', on ? h.offsetHeight + 'px' : '0px');
    const top = parseFloat(cs.top) || 0;
    h.classList.toggle('cw-stuck', on && root.getBoundingClientRect().top < top - 1);
  }
  function stick(h) {
    live.head = h;
    if (headRo) headRo.disconnect();
    if (typeof ResizeObserver === 'function') { headRo = new ResizeObserver(onScroll); headRo.observe(h); }
    window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll);
    window.addEventListener('scroll', onScroll, { passive: true }); window.addEventListener('resize', onScroll, { passive: true });
    onScroll();
  }
  function unstick() {
    if (headRo) headRo.disconnect(); headRo = null;
    window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll);
    if (headRaf) cancelAnimationFrame(headRaf); headRaf = 0;
  }
  async function setProfile(pid) {
    if (pid === S.profileId) return;
    dropOverrides();
    if (await load(true, pid)) { hist.reset(snap()); flash('', 'Przeliczono wg konfiguracji „' + ((S.data.profiles || []).find(p => p.id === S.profileId) || { name: '' }).name + '” — różnice z Selly są w kroku 4. „Zapamiętaj kalkulację” zachowa ją dla produktu.'); }
    else render();
  }
  /** Przycisk z okienkiem ustawień (wzór columnMenu z core/ui.js): okienko zostaje otwarte przy zmianie opcji, Esc / klik obok zamyka. */
  function popButton(idc, label, title, content) {
    const btn = el('button', { type: 'button', class: 'secondary small', id: idc, title, 'aria-haspopup': 'true', 'aria-expanded': 'false' }, label, el('span', { class: 'caret', 'aria-hidden': 'true' }, '▾'));
    const pop = el('div', { class: 'menu-pop wide cw-view-pop', id: idc + 'Pop', role: 'group', 'aria-label': title, hidden: true }, content);
    const node = el('span', { class: 'menu' }, btn, pop);
    const onDoc = ev => { if (!node.isConnected || !node.contains(ev.target)) close(); };
    let unplace = () => {};
    function close() { pop.hidden = true; unplace(); unplace = () => {}; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('mousedown', onDoc, true); }
    btn.addEventListener('click', () => {
      if (!pop.hidden) { close(); return; }
      pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); document.addEventListener('mousedown', onDoc, true);
      unplace = placePop(btn, pop, close);
      const first = pop.querySelector('button[aria-pressed="true"]'); if (first) first.focus();
    });
    node.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !pop.hidden) { ev.preventDefault(); ev.stopPropagation(); close(); btn.focus(); } });
    return node;
  }
  /** „Widok ▾”: przełączniki prezentacji cennika (nie zmieniają cen) — każdy z opisem, wybór zapamiętany w przeglądarce. */
  function viewMenu() {
    const VIEW_TXT = { price: 'Cena za sztukę i za cały pakiet.', amount: 'O ile złotych taniej niż cena detaliczna tego okresu.', percent: 'O ile procent taniej niż cena detaliczna tego okresu.' };
    const hint = el('p', { class: 'cw-hint', id: 'cwViewHint' }, VIEW_TXT[S.view]);
    const viewSeg = segmented({ id: 'cwView', label: 'Co pokazują komórki cennika', cls: 'full', value: S.view, key: 'view',
      options: [['price', T.matrix.view.price, 'Ceny za sztukę i za cały pakiet'], ['amount', T.matrix.view.amount, 'Rabat w złotych od ceny detalicznej tego miesiąca'], ['percent', T.matrix.view.percent, 'Rabat w % od ceny detalicznej tego miesiąca']],
      onChange: v => { viewSeg.set(v); hint.textContent = VIEW_TXT[v]; act.setView(v); } });
    const grossSeg = segmented({ id: 'cwGross', label: 'Która cena jest na górze komórki', cls: 'full', value: S.gross ? 'g' : 'n', key: 'gross',
      options: [['n', T.summary.net, 'Na górze cena netto (podstawa wyliczeń), pod spodem brutto'], ['g', T.summary.gross, 'Na górze cena brutto (taka trafia do Selly i sklepu), pod spodem netto; wpisywana cena też jest brutto']],
      onChange: v => { grossSeg.set(v); act.setGross(v === 'g'); } });
    return popButton('cwViewMenu', 'Widok', 'Jak pokazać cennik: ceny albo rabaty, netto albo brutto na górze komórki. Nie zmienia cen.', [
      el('div', { class: 'cw-view-grp' }, el('span', { class: 'cw-in-l' }, 'Komórki cennika pokazują'), viewSeg, hint),
      el('div', { class: 'cw-view-grp' }, el('span', { class: 'cw-in-l' }, 'Na górze komórki'), grossSeg, el('p', { class: 'cw-hint' }, 'Brutto trafia do Selly i sklepu, netto jest podstawą wyliczeń. Wpisywana cena ma tę samą postać.')),
      el('p', { class: 'cw-hint' }, 'Widok nie zmienia cen; wybór zapamiętuje ta przeglądarka.')]);
  }
  function render() {
    if (!alive || !S.data) return;
    const d = S.data, vatTxt = d.product.vatBp === null ? '' : 'VAT produktu: ' + bpPct(d.product.vatBp);
    const fld = (k, label, hint, tip, unit, mode) => {
      live.err[k] = el('span', { class: 'cw-in-err', role: 'alert' });
      const inp = live.inp[k] = el('input', { type: 'text', inputmode: mode, id: 'cwIn_' + k, value: S[k], autocomplete: 'off', oninput: () => setInput(k, inp.value),
        onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); const b = root.querySelector('[data-cell]'); if (b) b.focus(); } } });
      // przeciąganie prawym przyciskiem (jak w oryginale: DecimalField, scrubMin 0; liczba sztuk — od 1)
      const money = mode === 'decimal';
      scrubField(inp, { parse: x => { const r = money ? P.parseMoney(x) : P.parseInteger(x); return r.ok ? r.value : null; }, format: v => (money ? P.formatMoneyInput(v, 'pl') : String(v)), min: money ? 0n : 1n });
      return el('label', { class: 'cw-in' }, el('span', { class: 'cw-in-l tip', title: tip }, label), el('span', { class: 'cw-in-box' }, inp, el('span', { class: 'cw-in-u' }, unit)), hint ? el('span', { class: 'cw-hint' }, hint) : null, live.err[k]);
    };
    live.undo = el('button', { type: 'button', class: 'secondary small cw-ico', id: 'cwUndo', 'data-kbd': 'Ctrl Z', title: T.app.undo + ' — ostatnią zmianę ceny albo pola', 'aria-label': T.app.undo, onclick: undo }, '↶');
    live.redo = el('button', { type: 'button', class: 'secondary small cw-ico', id: 'cwRedo', 'data-kbd': 'Ctrl Y', title: T.app.redo + ' — cofniętą zmianę', 'aria-label': T.app.redo, onclick: redo }, '↷');
    live.clear = el('button', { type: 'button', class: 'ghost small', id: 'cwClear', title: 'Czyści koszt, liczbę sztuk i cenę maksymalną (można cofnąć)', onclick: () => { S.cost = S.qty = S.max = ''; for (const k of ['cost', 'qty', 'max']) live.inp[k].value = ''; dropOverrides(); change('clearInput'); live.inp.cost.focus(); } }, T.input.clear);
    const profiles = d.profiles || [];
    const PROF_TIP = 'Konfiguracja (profil), z której liczone są ceny tego produktu: koszty obsługi, minimalny zysk, pakiety, rabaty. Zmiana przelicza cennik; produkt zapamięta ją po zapisaniu kalkulacji.';
    const profSel = profiles.length > 1 ? el('label', { class: 'cw-prof', title: PROF_TIP },
      el('select', { id: 'cwProfile', 'aria-label': 'Konfiguracja cennika', title: PROF_TIP, onchange: ev => setProfile(ev.target.value) }, profiles.map(p => el('option', { value: p.id, selected: p.id === S.profileId }, p.name + (p.isDefault ? ' (domyślna)' : ''))))) : null;
    // „Więcej ▾”: rzadkie rzeczy — pobranie cennika i ustawienia wspólne dla zespołu
    live.more = menuButton({ id: 'cwMore', label: 'Więcej', cls: 'secondary small', title: 'Pobranie cennika (Excel / CSV) i ustawienia cennika wspólne dla zespołu', items: () => {
      const tb = exportTable(), n = tb.rows.length;
      return [{ heading: 'Pobierz cennik' },
        { id: 'cwExportXlsx', label: 'Excel (.xlsx)', count: n, title: 'Cały cennik (wszystkie pakiety, rodzaje klientów i typy miesięcy) jako arkusz Excel', run: () => downloadXlsx(tb, '') },
        { id: 'cwExportCsv', label: 'CSV (.csv)', count: n, title: 'Cały cennik jako plik tekstowy (separator „;”, UTF-8)', run: () => downloadCsv(tableMatrix(tb).concat(tb.note ? [[tb.note]] : []), tb.file, '') },
        { heading: 'Zespół' },
        { id: 'cwOpenSettings', label: 'Ustawienia cennika…', desc: 'Koszty obsługi, minimalny zysk, pakiety, rodzaje klientów i ich pola w Selly, kalendarz — wspólne dla zespołu', title: 'Konfiguracja używana do liczenia cen', run: () => switchTab('settings') }];
    } });
    live.title = el('h3', { class: 'cw-title' }, 'Kalkulator cen');
    live.back = el('button', { type: 'button', class: 'secondary small', id: 'cwBack', hidden: true, title: 'Wraca do kalkulatora cen tego produktu', onclick: () => switchTab('calc') }, '← Kalkulator');
    live.tools = el('div', { class: 'cw-head-tools', id: 'cwTools' }, live.undo, live.redo, viewMenu(), live.more);
    live.body = el('div', { class: 'cw-body', id: 'cwBody' });
    live.calc = el('div', { class: 'cw-calc', id: 'cwCalc' },
      gateBar(),
      d.live ? null : alertLine('cwStale', 'warn', 'Selly chwilowo nie odpowiada — ceny „w Selly” są z kopii panelu', 'Mogą być nieaktualne. Zapis będzie możliwy po odświeżeniu widoku, gdy Selly znów odpowie.'),
      d.product.vatBp === null ? alertLine('cwNoVat', 'warn', 'Produkt nie ma w Selly poprawnej stawki VAT — zapis do Selly jest wyłączony', 'Ceny brutto liczę stawką domyślną z ustawień (' + bpPct(d.config.vatBp) + '). Ustaw VAT w polach produktu, żeby odblokować zapis.') : null,
      el('section', { class: 'cw-sec', id: 'cwStep1' }, stepHeader(1, T.steps.product, T.steps.productHint, live.clear),
        el('div', { class: 'cw-card cw-inputs' },
          fld('cost', T.input.cost, d.product.purchaseGr && !(d.stored && d.stored.inputs) ? 'Podpowiedź z „Ceny zakupu” w Selly — sprawdź ją' : '', 'Ile płacisz dostawcy za jedną sztukę, bez VAT.', 'zł', 'decimal'),
          fld('qty', T.input.qty, T.input.qtyHint, 'Wielkość partii, którą kupuje sklep — stałe koszty obsługi dzielą się na tyle sztuk, a pakiety większe niż ta liczba są pomijane.', T.matrix.unit, 'numeric'),
          fld('max', T.input.maxPrice, T.input.maxPriceHint, 'Najwyższa cena netto za sztukę, jakiej nie chcesz przekroczyć. Ceny powyżej są tylko oznaczane ▲ (z „elastycznym cennikiem” rabaty są ściskane pod tę cenę).', 'zł', 'decimal'))),
      live.body);
    live.settings = el('div', { class: 'cw-settings', id: 'cwSettings', hidden: true });
    live.settingsLoaded = false;
    live.save = el('button', { type: 'button', class: 'primary', id: 'cwSave', write: 'produkty', onclick: () => openSave() }, 'Zapisz ceny w Selly');
    live.brief = el('button', { type: 'button', class: 'linkbtn cw-bar-brief', id: 'cwBrief', hidden: true, title: 'Pokazuje dokładnie, co zmieni się w Selly (wszystkie ceny, rabaty za ilość, kolejne okresy)', onclick: () => openSave(true) });
    live.keep = el('button', { type: 'button', class: 'secondary', id: 'cwKeep', write: 'produkty', title: KEEP_TIP, onclick: saveInputs }, 'Zapamiętaj kalkulację');
    const keepInfo = el('details', { class: 'cw-keep-info', id: 'cwKeepInfo', onkeydown: ev => { if (ev.key === 'Escape' && keepInfo.open) { ev.preventDefault(); ev.stopPropagation(); keepInfo.open = false; keepInfo.querySelector('summary').focus(); } } }, el('summary', { title: 'Gdzie trafia zapamiętana kalkulacja i jakie ma ograniczenia' }, 'co to zapamiętuje?'),
      el('div', { class: 'cw-keep-pop' }, el('ul', { class: 'cw-plan' },
        el('li', null, el('strong', null, 'Gdzie: '), 'w bazie panelu OSA, nie w Selly — widzi ją cały zespół (lista „Ustalanie cen”, zakładka „Ceny” produktu).'),
        el('li', null, el('strong', null, 'Co: '), 'koszt zakupu, liczbę sztuk, cenę maksymalną, ręczne zmiany cen (także rabaty kwotowe i elastyczny cennik) i wybraną konfigurację.'),
        el('li', null, el('strong', null, 'Jedna na produkt: '), 'kolejne zapamiętanie nadpisuje poprzednie — bez historii wersji.'),
        el('li', null, el('strong', null, 'Ceny w Selly: '), 'bez zmian — do tego jest „Zapisz ceny w Selly”.'),
        el('li', null, el('strong', null, 'Po zmianie ustawień: '), 'gdy ktoś zmieni konfigurację, kalkulacja jest oznaczona „do przeliczenia”, a ręczne zmiany cen przepadają przy otwarciu (ceny liczą się od nowa).'))));
    live.status = el('span', { class: 'cw-status', id: 'cwDirty', role: 'status' });
    // telefon: pasek jednej linii („było → będzie” + „Zapisz ceny w Selly”); „Zapamiętaj kalkulację” i objaśnienie rozwija „⋯” (css/produkt.css → .cw-actions)
    const barMore = el('button', { type: 'button', class: 'secondary cw-bar-more', id: 'cwBarMore', 'aria-expanded': 'false', 'aria-controls': 'cwBarExtra', 'aria-label': 'Więcej: zapamiętaj kalkulację', title: 'Pokazuje „Zapamiętaj kalkulację” (zapis w panelu, bez zmiany cen w Selly)',
      onclick: () => { const on = !live.bar.classList.contains('open'); live.bar.classList.toggle('open', on); barMore.setAttribute('aria-expanded', String(on)); } }, '⋯');
    live.warn = el('button', { type: 'button', class: 'linkbtn cw-bar-warn', id: 'cwBarWarn', hidden: true, title: 'Przewija do uwag „Do sprawdzenia przed zapisem” w kroku 4', onclick: () => { const b = root.querySelector('#cwProblems'); if (b) { b.scrollIntoView({ block: 'center' }); b.focus({ preventScroll: true }); } } });
    live.bar = el('div', { class: 'cw-actions save-bar', id: 'cwActions' }, live.status, live.brief, live.warn, el('span', { class: 'spacer' }), el('span', { class: 'cw-bar-extra', id: 'cwBarExtra' }, keepInfo, live.keep), barMore, live.save);
    live.ok = el('div', { class: 'cw-okline', id: 'cwAllOk', role: 'status', hidden: true, title: 'Pasek „Zapisz ceny w Selly” pojawi się, gdy zmienisz kalkulację albo gdy ceny w Selly przestaną się z nią zgadzać' });
    drawer = null; S.tab = 'calc';
    const head = el('div', { class: 'cw-head', id: 'cwHead' }, live.title, profSel, vatTxt ? el('span', { class: 'cw-sub tip', title: 'Stawka VAT odczytana z produktu w Selly — nią liczone są ceny brutto' }, vatTxt) : null,
      el('span', { class: 'spacer' }), live.back, live.tools);
    root.replaceChildren(head, live.calc, live.settings, live.ok, live.bar);
    stick(head);
    renderLive();
  }

  load(false);
  return handle;
}
