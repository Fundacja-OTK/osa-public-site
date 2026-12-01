// Kalkulator cen produktu (zakładka „Ceny” karty produktu i #/ustalanie-cen/<id>) — ten sam przepływ i słownictwo co otk-price-helper:
// 1 Produkt (koszt, liczba, cena maksymalna) → 2 Wynik (koszt jednostkowy, cena minimalna, bazowa, narzut, marża + komunikaty) → 3 Cennik
// (macierz pakiet × klient × typ miesiąca, modules/cenyCennik.js) → 4 Selly (obecne ceny obok wyliczonych, co zostanie zapisane, pakiety a grupa
// rabatowa) → „Pokaż szczegóły”: 5 Szczegóły (wszystkie kombinacje). Zakładka „Ustawienia” = konfiguracja (profil) — modules/cenyUstawienia.js.
// Rdzeń liczenia: lib/priceCore.js (port 1:1). Serwer rozstrzyga: Worker sam przelicza cennik z profilu w D1 i odrzuca zapis przy rozbieżności.
// Klawiatura: strzałki po macierzy, Enter / F2 wpisanie ceny, Esc, Delete, Ctrl+Z / Ctrl+Y (cofnij / ponów zmiany cen i pól; w polu tekstowym działa cofanie pola).
import { PRICE as P, PRICE_SELLY as PS } from '../lib/priceCore.js?v=27a42aa';
import { T } from './cenyTeksty.js?v=27a42aa';
import { el, flash, segmented, toggleSwitch, downloadMenuButton, loadingBox } from '../core/ui.js?v=27a42aa';
import { confirmDialog } from '../core/confirm.js?v=27a42aa';
import { api, ctx } from '../core/client.js?v=27a42aa';
import { addLeaveGuard } from '../core/router.js?v=27a42aa';
import { createHistory } from './cenyHistoria.js?v=27a42aa';
import { isScrubbing, scrubId } from './cenyScrub.js?v=27a42aa';
import { R, zl, zlRat, pct, bpPct, t, parseError, monthLabel, customerLabel, qtyLabel, stepHeader, badge, delta, tipSpan } from './cenyFormat.js?v=27a42aa';
import { priceMatrix, amountMatrix, priceTable, breakdownDrawer, detailsTools, editablePrice, COLUMNS } from './cenyCennik.js?v=27a42aa';

const newOp = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op' + Math.random().toString(36).slice(2) + Date.now().toString(36));
const PREFS = 'osa-ceny-widok';
function loadPrefs() { try { const p = JSON.parse(localStorage.getItem(PREFS) || '{}'); return p && typeof p === 'object' ? p : {}; } catch (e) { return {}; } }
function savePrefs(S) { try { localStorage.setItem(PREFS, JSON.stringify({ view: S.view, gross: S.gross, details: S.details, individual: S.individual })); } catch (e) { /* tryb prywatny — bez pamięci widoku */ } }
const countOverrides = o => Object.keys(o.rows).length + [o.base, o.saleBase, o.flexLow, o.flexSaleLow].filter(v => v !== undefined).length;
const KEEP_TIP = 'Zapamiętuje kalkulację w bazie panelu (nie w Selly): koszt, liczbę sztuk, cenę maks., ręczne zmiany cen i konfigurację. Widoczna dla całego zespołu; jedna na produkt — kolejny zapis nadpisuje poprzedni. Cen w Selly nie zmienia.';
const INPUT_ID = { 'input.costGr': 'cwIn_cost', 'input.qty': 'cwIn_qty', 'input.maxPriceGr': 'cwIn_max' };

// ─── Strażnik wyjścia: niezapisana kalkulacja ───────────────────────────────
let active = null;   // { root, dirty() } aktualnie pokazanego widoku (usunięty z dokumentu = nieaktywny)
addLeaveGuard(() => (active && active.root.isConnected && !active.root.closest('[hidden]') && active.root.getClientRects().length > 0 && active.dirty() ? 'Kalkulacja cen ma niezapisane zmiany. Opuścić ją i je odrzucić?' : null));

/**
 * Montuje widok w `host`. o: { standalone?: bool, onName?(nazwa), onSellySaved?() }.
 * Zwraca { root, dirty(), stop() }.
 */
export function mountPriceView(host, id, o = {}) {
  const pf = loadPrefs();
  const S = { data: null, cost: '', qty: '', max: '', overrides: { rows: {} }, amounts: {}, flexible: false, profileId: '',
    month: '', view: ['price', 'amount', 'percent'].includes(pf.view) ? pf.view : 'price', gross: !!pf.gross, details: !!pf.details, individual: !!pf.individual, tab: 'calc',
    res: null, cfg: null, sel: '', editing: '', editorMode: 'unit', editorNotes: [], cellNote: '', epNote: null, cleared: 0, saved: '', lastResult: null, op: null,
    amountsOpen: false, tblMonth: '', tblCust: '', tblSort: null, groupOff: {}, groupOpen: false };
  let alive = true;
  const root = el('div', { class: 'cw-root', id: 'cwRoot' }, loadingBox('Pobieram ceny produktu z Selly…'));
  host.replaceChildren(root);
  const handle = { root, dirty: () => !!S.data && !!list() && snapshotKey() !== S.saved, stop() { alive = false; document.removeEventListener('keydown', onDocKey); if (active === handle) active = null; } };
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
  const jsonInputs = () => { const a = coreArgs(); return PS.fromCore(a.input, a.overrides, a.options); };
  const snapshotKey = () => (list() ? JSON.stringify({ i: jsonInputs(), p: S.profileId }) : '');
  function recalc() {
    S.res = null;
    const a = S.data && coreArgs();
    if (!a) return;
    S.cfg = PS.effectiveConfig(S.data.config, S.data.product.vatBp);
    try { S.res = P.calculate(a.input, S.cfg, a.overrides, a.options); } catch (e) { S.res = { ok: false, issues: [] }; }
    if (S.sel && !(S.res.ok && S.res.list.rows.some(r => r.key === S.sel))) S.sel = '';
  }
  const list = () => (S.res && S.res.ok ? S.res.list : null);
  const rowOf = key => { const l = list(); return l ? l.rows.find(r => r.key === key) : null; };
  const vatFactor = () => R.add(R.ONE, R.fromBp(S.cfg ? S.cfg.vatBp : 2300));
  const sellyProduct = () => Object.fromEntries(PS.FIELDS.map(f => { const g = S.data.product.prices[f]; return [f, g == null ? null : PS.grToSelly(g)]; }));
  const isAdminNow = () => !!(ctx.boot && ctx.boot.isAdmin);
  const gate = () => (S.data && S.data.gate) || { levelsVerified: false, testProductId: '9002' };
  /** Tryb sprawdzania (serwer rozstrzyga — tu tylko objaśnienie): zapis cen tylko przez administratora na produkcie testowym. */
  const gateBlocks = () => !gate().levelsVerified && !(isAdminNow() && String(id) === gate().testProductId);
  const canSave = () => !!S.data && S.data.live && S.data.product.vatBp !== null && !gateBlocks();
  const basisOf = f => (f !== 'price' && S.data.mapping.levelBasis === 'net' ? 'netto' : 'brutto');
  // Zapamiętane dla tego samego wyniku liczenia i typu miesiąca (komórki „w Selly”, krok 4 i pasek zapisu pytają wielokrotnie w jednym odświeżeniu)
  let tgMemo = null;
  const targets = () => { const l = list(); if (!tgMemo || tgMemo.l !== l || tgMemo.m !== S.month || tgMemo.map !== S.data.mapping) tgMemo = { l, m: S.month, map: S.data.mapping, v: PS.targets(l, S.cfg, S.data.mapping, S.month) }; return tgMemo.v; };
  /** Cena w Selly obok wyliczonej dla wiersza „1 szt.” (null = ten rodzaj klienta nie ma pola w Selly albo inny typ miesiąca). */
  function sellyOf(row) {
    const f = row.qty === 1n && row.month === S.month ? S.data.mapping.customers[row.customerId] : '';
    if (!f) return null;
    const it = targets().items.find(i => i.field === f), cur = S.data.product.prices[f];
    return it ? { field: f, cur: cur || null, target: it.valueGr, same: cur === it.valueGr, basis: basisOf(f) } : null;
  }

  // ── historia zmian (cofnij / ponów) ─────────────────────────────────────────
  const snap = () => ({ cost: S.cost, qty: S.qty, max: S.max, overrides: S.overrides, amounts: S.amounts, flexible: S.flexible });
  const hist = createHistory(snap(), { key: s => JSON.stringify(s, (_, v) => (typeof v === 'bigint' ? v + 'n' : v)) });
  /** Każda zmiana, która wpływa na ceny: przeliczenie, wpis do historii (przeciągnięcie = jeden krok), odświeżenie. */
  // Przeciąganie: liczenie od razu (kolejny krok zależy od wyniku), wpis do historii i przerysowanie najwyżej raz na klatkę.
  let frame = 0, frameGroup = '';
  function change(group) {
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
    Object.assign(S, s, { cleared: 0, editing: '', editorNotes: [], cellNote: '', epNote: null });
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
    S.data = d;
    S.profileId = d.profileId || '';
    if (o.onName) o.onName(d.product.name);
    if (!keep) {
      S.month = d.month;
      const st = d.stored && d.stored.inputs;
      if (st) {
        const c = PS.toCore(st);
        S.cost = P.formatMoneyInput(c.input.costGr, 'pl'); S.qty = String(c.input.qty); S.max = c.input.maxPriceGr === undefined ? '' : P.formatMoneyInput(c.input.maxPriceGr, 'pl');
        S.overrides = c.overrides; S.flexible = !!c.options.flexible; S.amounts = c.options.amounts || {};
        if (d.stored.cfgVersion !== d.version && countOverrides(S.overrides)) { S.cleared = countOverrides(S.overrides); S.overrides = { rows: {} }; }
      } else {
        // podpowiedź: cena zakupu z Selly (netto) — użytkownik ją potwierdza albo zmienia
        S.cost = d.product.purchaseGr ? P.formatMoneyInput(d.product.purchaseGr, 'pl') : ''; S.qty = ''; S.max = '';
      }
    }
    if (!P.monthIds(d.config).includes(S.month)) S.month = d.month;
    recalc();
    if (!keep) { S.saved = d.stored && d.stored.inputs && !S.cleared ? snapshotKey() : ''; hist.reset(snap()); }
    render();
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
    resetAmounts() { S.amounts = {}; dropOverrides(); change('resetAmounts'); },
    toggleAmounts() { S.amountsOpen = !S.amountsOpen; renderLive(); },
    tbl(patch) { Object.assign(S, patch); renderLive(); },
    note(text) { flash('', text, 'error'); },
  };
  const V = { root, S, list, rowOf, cfg: () => S.cfg, data: () => S.data, act, scrub, selly: sellyOf, fieldLabel: f => PS.FIELD_LABEL[f],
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
        el('td', null, el('span', { class: 'cw-cust' }, customerLabel(S.data.config, it.customerId) + (it.below ? ' — poniżej ceny minimalnej' : '')),
          el('span', { class: 'cw-where', title: PS.FIELD_LABEL[d.field] + ' (' + basisOf(d.field) + ')' }, fieldShort(d.field) + ' · ' + basisOf(d.field))),
        el('td', { class: 'n' }, d.current ? zl(d.current) : 'brak'), el('td', { class: 'n' }, el('strong', null, zl(d.target))), el('td', { class: 'n' }, !d.current ? 'nowa' : delta(d.target - d.current))); })));
  }
  const few = n => n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20);
  const nCen = n => n + ' ' + (n === 1 ? 'cena' : few(n) ? 'ceny' : 'cen');
  const andList = xs => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' i ' + xs[xs.length - 1]);
  /**
   * Co zapis do Selly zmienia, a czego nie — jedna treść dla kroku 4 i okna zapisu (spójnie).
   * sfx — przyrostek id (okno zapisu ma te same bloki co krok 4).
   * Zdanie o innych okresach jest tylko tu (otherPeriods) — gdyby panel zaczął sam przełączać ceny wg kalendarza, zmienia się jedno miejsce.
   */
  function sellyScope(tg, diff, sfx = '') {
    const cfg = S.data.config, isCur = S.month === S.data.month, changed = diff.filter(d => d.changed).length;
    const custs = tg.items.map(i => customerLabel(cfg, i.customerId));
    const period = [el('strong', null, monthLabel(cfg, S.month)), isCur ? ' (teraz wg kalendarza)' : [' — uwaga: wg kalendarza teraz jest „' + monthLabel(cfg, S.data.month) + '” ',
      el('button', { type: 'button', class: 'linkbtn', id: 'cwMonthCur', title: 'Przełącza cennik na typ miesiąca, który jest teraz wg kalendarza', onclick: () => act.setMonth(S.data.month) }, 'Pokaż bieżący')]];
    const lead = !diff.length ? null : el('p', { class: 'cw-selly-lead', id: 'cwMonthNote' + sfx },
      changed ? 'W sklepie ' + (changed > 1 && few(changed) ? 'zmienią się ' : 'zmieni się ') + nCen(changed) + ' tego produktu (dla 1 sztuki)' : 'W Selly są już ceny z kalkulacji (dla 1 sztuki) ✓ — nic się nie zmieni',
      ': ' + (custs.length === 1 ? 'cena' : 'ceny') + ' dla klientów: ' + andList(custs) + '. Dotyczy okresu: ', period, '. ', el('span', { id: 'cwPlanCount' + sfx }, changed && changed < diff.length ? 'Pozostałe bez zmian: ' + (diff.length - changed) + '.' : ''));
    const packs = tg.unsaved.packages, noField = tg.unsaved.customers.map(cid => customerLabel(cfg, cid)), others = tg.unsaved.months.map(m => monthLabel(cfg, m));
    const otherPeriods = others.length ? el('li', { id: 'cwNotMonths' + sfx }, el('strong', null, 'Ceny innych okresów'), ' (' + others.join(', ') + ') — ',
      tipSpan('Selly trzyma jedną aktualną cenę', 'Gdy kalendarz zmieni typ miesiąca, lista „Ustalanie cen” pokaże „rozjazd” — wtedy zapisz ceny ponownie.'), '; po zmianie okresu w kalendarzu zapisz ceny ponownie.') : null;
    const not = el('div', { class: 'cw-not', id: 'cwLimits' + sfx }, el('strong', { class: 'cw-not-h' }, 'Czego ten zapis NIE zmienia'),
      el('ul', { class: 'cw-plan' },
        packs.length ? el('li', { id: 'cwNotPacks' + sfx }, el('strong', null, 'Rabaty za ilość'), ' (pakiety od ' + packs.join(', ') + ' szt.) — w Selly daje je ',
          tipSpan('grupa rabatowa', 'Selly nie przechowuje cen pakietów przy produkcie — rabat ilościowy daje grupa rabatowa „Rabaty wg ilości” (Sprzedaż hurtowa).'), '; jej zapis z panelu jest w przygotowaniu, na razie zostają w kalkulacji.') : null,
        noField.length ? el('li', { id: 'cwNoField' + sfx }, el('strong', null, andList(noField)), ' — ', tipSpan('Selly ma cenę sklepową i 3 poziomy cen', 'Przypisanie pól Selly do rodzajów klientów zmienisz w Ustawieniach → Rodzaje klientów.'),
          ', więc ' + (noField.length === 1 ? 'ta cena zostaje' : 'te ceny zostają') + ' w kalkulacji.') : null,
        otherPeriods,
        el('li', null, el('strong', null, 'Oznaczenie wyprzedaży i cena poprzednia'), ' (', tipSpan('Omnibus', 'Cena poprzednia i oznaczenie „wyprzedaż” mają skutki prawne (najniższa cena z 30 dni) — zmieniasz je świadomie w polach produktu.'), ') — bez zmian.'),
        S.data.product.hasVariants ? el('li', { id: 'cwVariants' + sfx }, el('strong', null, 'Ceny wariantów'), ' (zakładka „Warianty”) — bez zmian.') : null),
      el('p', { class: 'cw-small', id: 'cwDiscNote' + sfx }, 'Rabaty klientów z ustawień (' + (cfg.discountMode === 'amount' ? 'kwotowe' : 'procentowe') + ') trafiają do Selly jako gotowe ceny poziomów — nie jako % rabatu.'));
    const vat = el('p', { class: 'cw-small', id: 'cwVatLine' + sfx }, tipSpan('Ceny brutto, VAT ' + bpPct(S.cfg.vatBp) + ' z produktu',
      'Do Selly trafiają ceny brutto liczone stawką VAT produktu (' + bpPct(S.cfg.vatBp) + ')' + (S.data.mapping.levelBasis === 'net' ? '; poziomy 1–3 — netto, zgodnie z ustawieniem poziomów w Selly.' : '.') + ' W tabelach kalkulatora podstawą jest cena netto.'));
    return { lead, not, vat, changed };
  }
  /** Pakiety a grupa rabatowa Selly: plan progów do grupy „Rabaty wg ilości” (zapis grupy z panelu czeka na potwierdzenie budowy formularza Selly). */
  function groupBlock() {
    const l = list(), packs = l.tiers.filter(x => !x.implicit);
    if (!packs.length) return null;
    const gid = S.data.product.discountGroupId;
    const chosen = packs.filter(x => !S.groupOff[String(x.qty)]).map(x => Number(x.qty));
    const plan = S.groupOpen && PS.groupPlan ? PS.groupPlan(l, S.cfg, S.data.mapping, S.month, chosen) : null;   // zwinięta sekcja = bez liczenia planu
    return el('details', { class: 'fp-sec fold cw-fold', id: 'cwGroup', open: S.groupOpen ? true : null, ontoggle: ev => { S.groupOpen = ev.target.open; if (S.groupOpen && !plan) renderLive(); } },
      el('summary', { title: 'Progi ilościowe („od 50 szt.”) Selly trzyma w grupie rabatowej, nie przy produkcie — tu wybierasz progi i widzisz, jakie rabaty dadzą ceny z kalkulacji' }, 'Pakiety w Selly — grupa rabatowa (' + chosen.length + ' z ' + packs.length + ' ' + (packs.length === 1 ? 'progu' : 'progów') + ')'),
      el('p', { class: 'cw-small' }, 'Selly nalicza rabat ilościowy z ', el('a', { href: '#/hurt', title: 'Sprzedaż hurtowa — grupy rabatowe (w Selly: Asortyment → Sprzedaż hurtowa)' }, 'grupy rabatowej'), ' typu „Rabaty wg ilości”: próg × (klient detaliczny, poziomy 1–3). ',
        gid ? 'Ten produkt jest w grupie nr ' + gid + '.' : 'Ten produkt nie ma przypisanej grupy.', ' Grupa jest wspólna dla wszystkich produktów, które do niej należą — zmiana jej progów zmienia ceny każdego z nich.'),
      el('div', { class: 'cw-opts', id: 'cwGroupTiers' }, el('span', { class: 'cw-in-l' }, 'Progi do grupy:'), packs.map(x => toggleSwitch({ id: 'cwGroupT_' + x.qty, label: qtyLabel(x.qty), checked: !S.groupOff[String(x.qty)], tip: 'Czy próg „od ' + x.qty + ' szt.” ma trafić do grupy rabatowej w Selly',
        onChange: v => { S.groupOff = { ...S.groupOff, [String(x.qty)]: !v }; S.groupOpen = true; renderLive(); } }))),
      !plan ? null : plan.rows.length ? [el('div', { class: 'cw-scroll' }, el('table', { class: 'cw-diff-t', id: 'cwGroupT' },
        el('thead', null, el('tr', null, el('th', { title: 'Próg: minimalna liczba sztuk w zamówieniu' }, 'Od (szt.)'), plan.columns.map(c => el('th', { class: 'n', title: 'Kolumna grupy rabatowej w Selly: ' + PS.FIELD_LABEL[c.field] + ' — rabat od ceny 1 szt. tego rodzaju klienta (' + basisOf(c.field) + ')' }, customerLabel(S.data.config, c.customerId))))),
        el('tbody', null, plan.rows.map(r => el('tr', null, el('td', null, String(r.qty)), r.cells.map(c => el('td', { class: 'n', title: 'Cena 1 szt.: ' + zl(c.unitGr) + ' → cena w pakiecie: ' + zl(c.packGr) + '. Rabat kwotowy trafia dokładnie; rabat ' + bpPct(c.pctBp) + ' dałby ' + zl(c.pctPriceGr) + (c.pctDiffGr ? ' (różnica ' + delta(c.pctDiffGr) + ' przy zaokrągleniu do grosza)' : ' (bez różnicy)') },
          '−' + zl(c.amountGr), el('span', { class: 'cw-l2' }, bpPct(c.pctBp) + (c.pctDiffGr ? ' · ' + delta(c.pctDiffGr) : ''))))))))),
      el('p', { class: 'cw-hint' }, 'W komórce: rabat kwotowy na sztuce (trafia w cenę z kalkulacji co do grosza), pod spodem ten sam rabat w % i różnica groszowa, gdyby Selly zaokrąglał do grosza. Proponowana nazwa grupy: ', el('strong', { id: 'cwGroupName' }, plan.name), '.')] : el('p', { class: 'cw-hint' }, 'Nie wybrano żadnego progu.'),
      groupWrite(chosen));
  }
  /** Zapis progów do grupy rabatowej Selly: tryb rabatu, przycisk „Zapisz progi w Selly…” (bramka: potwierdzenie administratora + Strażnik Selly). */
  function groupWrite(chosen) {
    const g = gate(), admin = isAdminNow();
    const off = !g.groupsVerified;
    const why = off ? 'Zapis progów do grup rabatowych jest wyłączony, dopóki administrator nie potwierdzi go po sprawdzeniu na produkcie testowym (ID ' + g.testProductId + ')'
      : !chosen.length ? 'Zaznacz co najmniej jeden próg' : !S.data.live ? 'Brak połączenia z Selly' : '';
    const mode = el('div', { class: 'cw-opts', id: 'cwGroupMode' },
      el('span', { class: 'cw-in-l tip', title: 'Kwota: rabat na sztuce w zł — cena w pakiecie wychodzi taka jak w kalkulacji co do grosza. Procent: rabat w % (do 0,01 %) — możliwa różnica groszowa, widoczna w tabeli.' }, 'Rabat w grupie:'),
      segmented({ id: 'cwGroupModeSeg', label: 'Rodzaj rabatu w grupie', value: S.groupMode || 'kwota', options: [['kwota', 'kwota (zł)', 'Rabat w zł na sztuce — cena końcowa = kalkulacja'], ['procent', 'procent', 'Rabat w % do 0,01 % — możliwa różnica groszowa']],
        onChange: v => { S.groupMode = v; S.groupOpen = true; renderLive(); } }));
    const btn = el('button', { type: 'button', class: 'secondary', id: 'cwGroupSave', write: 'produkty', disabled: why ? true : null,
      title: why || 'Pokazuje, do której grupy rabatowej trafi produkt (istniejąca o identycznych progach albo nowa), i zapisuje po potwierdzeniu', onclick: () => openGroupSave(chosen) }, 'Zapisz progi w Selly…');
    const confirmBtn = off && admin ? el('button', { type: 'button', class: 'ghost small', id: 'cwGroupGateOk', write: 'produkty',
      title: 'Odblokowuje zapis progów do grup rabatowych dla wszystkich — tylko po udanej sondzie zapisu na produkcie testowym',
      onclick: () => confirmDialog({ id: 'cwGroupGateDlg', title: 'Odblokować zapis progów do grup rabatowych?', write: 'produkty', confirmLabel: 'Potwierdzam — odblokuj zapis grup',
        body: 'Potwierdzasz, że sonda zapisu grupy rabatowej na produkcie testowym (ID ' + g.testProductId + ') przeszła: progi zapisały się w Selly tak jak w planie, produkt trafił do grupy, a cena w koszyku dla progów zgadza się z kalkulacją.',
        onConfirm: async () => { await api('price:verifySet', { groupsVerified: true, confirm: true, opId: newOp() }); flash('', 'Potwierdzono — zapis progów do grup odblokowany'); await load(true, S.profileId); } }) },
      'Grupy sprawdzone — odblokuj zapis') : null;
    return el('div', { id: 'cwGroupWrite' }, mode, el('div', { class: 'cw-opts' }, btn, confirmBtn),
      off ? el('p', { class: 'cw-hint', id: 'cwGroupWhy' }, 'Zapis grupy z panelu jest jeszcze wyłączony (czeka na sprawdzenie na prawdziwym Selly). Do tego czasu ustaw grupę w ', el('a', { href: '#/hurt' }, 'Sprzedaży hurtowej'), '.') : null);
  }
  async function openGroupSave(chosen) {
    const base = { id, inputs: jsonInputs(), month: S.month, qtys: chosen, mode: S.groupMode || 'kwota', cfgVersion: S.data.version, ...profArg() };
    let plan;
    try { plan = await api('price:groupPlan', base); } catch (e) { flash('', 'Nie udało się przygotować zapisu grupy: ' + (e.message || 'błąd'), 'error'); return; }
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
  function sellyStep() {
    const tg = targets(), diff = PS.compare(tg.items, sellyProduct()), sc = sellyScope(tg, diff);
    return el('div', { class: 'cw-selly', id: 'cwPlan' },
      sc.lead,
      diff.length ? [el('strong', { class: 'cw-not-h' }, 'Co się zmieni w Selly'), el('div', { class: 'cw-scroll' }, diffTable('cwPlanT', tg, diff)), sc.vat]
        : el('div', { class: 'notice warn' }, 'Żaden rodzaj klienta nie ma przypisanego pola ceny w Selly — ustaw je w Ustawieniach → Rodzaje klientów.'),
      sc.not,
      groupBlock());
  }

  // ── zapis do Selly: podgląd różnic → potwierdzenie → zapis → odczyt kontrolny ─
  const profArg = () => (S.profileId ? { profileId: S.profileId } : {});
  async function saveInputs() {
    try { await api('price:inputSave', { id, inputs: jsonInputs(), cfgVersion: S.data.version, ...profArg(), opId: newOp() }); S.saved = snapshotKey(); flash('', 'Zapamiętano kalkulację w panelu (ceny w Selly bez zmian)'); renderLive(); }
    catch (e) { flash('', 'Nie zapamiętano kalkulacji: ' + (e.message || 'błąd') + ' — spróbuj ponownie', 'error'); }
  }
  function openSave() {
    const l = list();
    if (!l) return;
    const tg = targets(), diff = PS.compare(tg.items, sellyProduct());
    const changed = diff.filter(d => d.changed), below = tg.items.filter(i => i.below);
    const isAdmin = isAdminNow();
    const chk = below.length && isAdmin ? el('input', { type: 'checkbox', id: 'cwBelowOk' }) : null;
    const sc = sellyScope(tg, diff, 'D'), g = gate();   // id z „D” — okno leży obok kroku 4 (bez powtórzonych id)
    const body = el('div', { class: 'cw-save-dlg' },
      sc.lead,
      el('strong', { class: 'cw-not-h' }, 'Co się zmieni w Selly'),
      el('div', { class: 'cw-scroll' }, diffTable('cwDiff', tg, diff)),
      sc.vat,
      sc.not,
      !g.levelsVerified ? el('div', { class: 'notice info cw-small', id: 'cwDlgGate' }, el('strong', null, 'Tryb sprawdzania: '), 'to zapis na produkcie testowym. Po zapisie porównaj ceny w Selly z tabelą i potwierdź je przyciskiem nad kalkulatorem — wtedy zapis odblokuje się dla wszystkich produktów.') : null,
      below.length ? el('div', { class: 'notice warn', id: 'cwBelowBox' }, el('strong', null, 'Uwaga: '), (below.length === 1 ? 'jedna cena jest' : 'ceny: ' + below.length + ' są') + ' poniżej ceny minimalnej (' + zlRat(l.floor) + ' netto) — sprzedaż z zyskiem mniejszym niż minimalny. ',
        isAdmin ? el('label', { class: 'cw-chk' }, chk, ' Tak, zapisz cenę poniżej ceny minimalnej') : 'Taki zapis może zatwierdzić tylko administrator panelu — podnieś cenę albo poproś administratora.') : null,
      el('p', { class: 'cw-small' }, 'Po zapisie odczytamy ceny z Selly i pokażemy wynik dla każdego pola.'));
    if (!changed.length) body.append(el('div', { class: 'notice info' }, 'Ceny w Selly są już takie same jak w kalkulacji — nie ma nic do zapisania.'));
    const payload = { id, inputs: jsonInputs(), month: S.month, cfgVersion: S.data.version, ...profArg(), expect: Object.fromEntries(tg.items.map(i => [i.field, i.valueGr])), seen: Object.fromEntries(diff.map(d => [d.field, d.current])) };
    const key = JSON.stringify(payload);
    if (!S.op || S.op.key !== key) S.op = { key, id: newOp() };   // ponowienie tego samego zapisu = ten sam opId (bez duplikatu)
    confirmDialog({ id: 'cwSaveDlg', title: 'Zapisać ceny w Selly?', body, write: 'produkty',
      confirmLabel: changed.length ? 'Zapisz ' + nCen(changed.length) + ' w Selly' : 'Zapisz samą kalkulację',
      onConfirm: async ({ fail }) => {
        if (below.length && !isAdmin) { fail('Cena poniżej ceny minimalnej — zapis może zatwierdzić tylko administrator panelu.'); return; }
        if (below.length && !chk.checked) { fail('Zaznacz potwierdzenie zapisu ceny poniżej ceny minimalnej.'); return; }
        let res;
        try { res = await api('price:save', { ...payload, ...(below.length ? { confirmBelow: true } : {}), opId: S.op.id }); }
        catch (e) { if (e && e.code === 409) load(true, S.profileId); throw e; }   // ceny w Selly albo ustawienia zmieniły się — w tle pobieramy świeże dane do nowego podglądu
        S.lastResult = res; S.saved = snapshotKey(); S.op = null;
        flash('', res.allSaved ? 'Zapisano ceny w Selly i sprawdzono odczytem' : 'Nie wszystkie ceny zapisały się w Selly — sprawdź wynik w kroku 4', res.allSaved ? undefined : 'error');
        if (o.onSellySaved) o.onSellySaved();
        await load(true, S.profileId);
      } });
  }
  function resultBox() {
    const res = S.lastResult;
    if (!res) return null;
    const txt = { saved: 'zapisane ✓', unchanged: 'bez zmian', differs: 'Selly ma inną wartość', unverified: 'zapis wysłany, odczyt kontrolny się nie udał', error: 'błąd' };
    return el('div', { class: 'notice ' + (res.allSaved ? 'ok' : 'error'), id: 'cwResult', role: 'status' },
      el('strong', null, res.allSaved ? 'Ceny zapisane w Selly i potwierdzone odczytem.' : 'Część cen nie zapisała się w Selly — popraw i zapisz ponownie (zapisane pola nie zostaną wysłane drugi raz).'),
      el('ul', { class: 'cw-issues' }, res.results.map(r => el('li', { class: r.state === 'saved' || r.state === 'unchanged' ? null : 'cw-bad' }, PS.FIELD_LABEL[r.field] + ': ' + zl(r.target) + ' — ' + txt[r.state] + (r.state === 'differs' ? ' (' + (r.read == null ? 'brak' : zl(r.read)) + ')' : '')))),
      el('button', { type: 'button', class: 'ghost small', title: 'Ukrywa ten komunikat', onclick: () => { S.lastResult = null; renderLive(); } }, 'Ukryj'));
  }
  /** Eksport: wszystkie kombinacje (te same kolumny co krok „Szczegóły”). */
  function exportTable() {
    const l = list(), cfg = S.cfg, n = gr => Number(gr) / 100, rn = r => Number(R.roundHalf(r)) / 100, pc = r => Number(R.roundHalf(R.mul(r, R.rat(10000)))) / 100;
    const errors = l ? l.rows.filter(r => r.status === 'error').length : 0;
    const PCT = ['profitPct', 'marginPct', 'nominalDiscount', 'effectiveDiscount'];
    return { file: 'cennik-produkt-' + id, sheet: 'Cennik', note: 'Kalkulacja cen: ' + S.data.product.name + ' (ID ' + id + '). Ceny w złotych.' + (errors ? ' UWAGA — ceny poniżej minimum: ' + errors + '.' : ''),
      columns: COLUMNS.map(([k, numOf]) => ({ header: T.columns[k] + (PCT.includes(k) ? ' (%)' : ''), ...(numOf ? { type: 'number' } : {}) })),
      rows: l ? l.rows.map(r => [Number(r.qty), customerLabel(cfg, r.customerId), monthLabel(cfg, r.month), n(r.netUnit), n(r.grossUnit), n(r.netTotal), n(r.grossTotal), rn(r.feeUnit), rn(r.profitUnit), rn(r.profitTotal),
        pc(r.profitPct), pc(r.marginPct), pc(r.nominalDiscount), pc(r.effectiveDiscount), T.status[r.status] + (r.aboveMax ? ', ' + T.status.aboveMax : '')]) : [] };
  }

  // ── tryb sprawdzania zapisu (bramka weryfikacji formatu cen poziomów) ────────
  function gateBar() {
    const g = gate();
    if (g.levelsVerified) return null;
    const admin = isAdminNow(), onTest = String(id) === g.testProductId;
    const why = 'Panel jeszcze nie potwierdził na prawdziwym Selly, że ceny poziomów 1–3 zapisują się tak, jak je liczy. Dlatego pierwszy zapis robi administrator na produkcie testowym, sprawdza ceny w Selly i odblokowuje zapis dla wszystkich.';
    const confirmBtn = admin ? el('button', { type: 'button', class: 'secondary small', id: 'cwGateOk', write: 'produkty', title: 'Potwierdza, że ceny zapisane na produkcie testowym zgadzają się w Selly — odblokowuje zapis cen dla wszystkich produktów',
      onclick: () => confirmDialog({ id: 'cwGateDlg', title: 'Potwierdzić, że ceny w Selly się zgadzają?', write: 'produkty', confirmLabel: 'Potwierdzam — odblokuj zapis cen',
        body: 'Potwierdzasz, że po zapisie na produkcie testowym (ID ' + g.testProductId + ') cena sklepowa i ceny poziomów 1–3 w Selly są takie jak w tabeli. Od tej chwili zapis cen będzie dostępny dla wszystkich produktów i osób z prawem zmian w Produktach.',
        onConfirm: async () => { await api('price:verifySet', { verified: true, confirm: true, opId: newOp() }); flash('', 'Potwierdzono — zapis cen odblokowany'); await load(true, S.profileId); } }) }, 'Ceny w Selly się zgadzają — odblokuj zapis') : null;
    return el('div', { class: 'notice info cw-gate', id: 'cwGate' },
      el('span', null, el('strong', { class: 'tip', title: why }, 'Zapis cen w trybie sprawdzania'), ': na razie tylko administrator, na ',
        onTest ? el('strong', null, 'tym produkcie testowym') : el('a', { href: '#/produkty/' + encodeURIComponent(g.testProductId) + '?tab=ceny', title: 'Otwiera kartę produktu testowego na zakładce „Ceny”' }, 'produkcie testowym (ID ' + g.testProductId + ')'),
        '. Liczenie i „Zapamiętaj kalkulację” działają normalnie.'),
      confirmBtn);
  }

  // ── całość ──────────────────────────────────────────────────────────────────
  const live = { inp: {}, err: {} };   // węzły odświeżane bez przebudowy pól wejściowych (fokus zostaje w polu)
  let drawer = null;
  function renderLive() {
    if (!alive || !S.data || !live.body) return;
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
      const nOver = countOverrides(S.overrides);
      live.body.replaceChildren(...[
        S.cleared ? el('div', { class: 'notice info cw-row', id: 'cwNotice' }, el('span', null, t('details.overridesCleared', { count: S.cleared })), el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'ghost small', title: 'Ukrywa ten komunikat', 'aria-label': 'Zamknij', onclick: () => { S.cleared = 0; renderLive(); } }, '×')) : null,
        !l && !blocked ? el('div', { class: 'cw-empty-state', id: 'cwHint' }, el('h3', null, T.empty.title), el('p', null, T.empty.text),
          el('p', { class: 'cw-small', id: 'cwNowLine' }, 'Teraz w Selly: ', PS.FIELDS.filter(f => Object.values(S.data.mapping.customers).includes(f)).map((f, i) => [i ? ' · ' : '', el('span', { class: 'cw-now' }, PS.FIELD_LABEL[f] + ' — w Selly: ' + (S.data.product.prices[f] ? zl(S.data.product.prices[f]) : 'brak'))]))) : null,
        blocked ? issueList(S.res.issues.filter(i => !(i.path || '').startsWith('input.')), T.issues.fixSettings) : null,
        l ? el('section', { class: 'cw-sec', id: 'cwStep2' }, stepHeader(2, T.steps.result, T.steps.resultHint), summary(), issueList(all)) : null,
        l ? el('section', { class: 'cw-sec', id: 'cwStep3' }, stepHeader(3, T.steps.priceList, T.steps.priceListHint, [
          toggleSwitch({ id: 'cwFlexible', label: T.flex.label, checked: S.flexible, tip: T.flex.tooltip, onChange: v => { S.flexible = v; change('flexible'); } }),
          downloadMenuButton('cwExport', exportTable, '', false, { cls: 'secondary', label: 'Pobierz', title: 'Cały cennik (wszystkie pakiety, rodzaje klientów i typy miesięcy) jako plik Excel albo CSV' })]),
          el('div', { class: 'cw-card' }, amountMatrix(V), el('div', { id: 'cwMatrixHost' }, priceMatrix(V)))) : null,
        l ? el('section', { class: 'cw-sec', id: 'cwStep4' }, stepHeader(4, 'Selly', 'Obecne ceny w sklepie i co zostanie zapisane'), el('div', { class: 'cw-card' }, resultBox(), sellyStep())) : null,
        l ? el('div', { class: 'cw-row' }, toggleSwitch({ id: 'cwDetails', label: T.details.show, checked: S.details, tip: 'Pokazuje krok „Szczegóły”: wszystkie kombinacje w jednej tabeli, edycję ceny bazowej i ręczne zmiany', onChange: v => { S.details = v; savePrefs(S); renderLive(); } }),
          !S.details && nOver ? detailsTools(V, nOver)[1] : null) : null,
        l && S.details ? el('section', { class: 'cw-sec', id: 'cwStep5' }, stepHeader(5, T.steps.details, T.steps.detailsHint, detailsTools(V, nOver)), el('div', { class: 'cw-card' }, priceTable(V))) : null,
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
    const why = !l ? 'Podaj koszt zakupu i liczbę sztuk, żeby policzyć cennik' : gateBlocks() ? 'Zapis cen jest w trybie sprawdzania — do potwierdzenia przez administratora ceny można zapisać tylko na produkcie testowym (ID ' + gate().testProductId + '). Kalkulację zapiszesz przyciskiem obok.' : !S.data.live ? 'Selly chwilowo nie odpowiada — ceny pokazane z kopii panelu; odśwież widok, żeby zapisać' : S.data.product.vatBp === null ? 'Produkt nie ma w Selly poprawnej stawki VAT — ustaw ją w polach produktu' : '';
    live.save.disabled = !!why || !canSave(); live.save.title = why || 'Pokazuje różnice między cenami w Selly a kalkulacją i po potwierdzeniu zapisuje ceny 1 szt. dla wybranego typu miesiąca';
    const dirty = handle.dirty();
    live.keep.disabled = !l || !dirty; live.keep.title = !l ? 'Najpierw podaj koszt zakupu i liczbę sztuk' : dirty ? KEEP_TIP : 'Kalkulacja jest zapamiętana w panelu — kolejne zmiany pól albo cen włączą przycisk ponownie';
    let status = '';
    if (l) { const diff = PS.compare(targets().items, sellyProduct()), ch = diff.filter(d => d.changed).length; status = (dirty ? 'Kalkulacja niezapisana · ' : '') + (ch ? 'do zmiany w Selly: ' + ch + ' z ' + diff.length + ' (' + monthLabel(S.data.config, S.month) + ')' : 'ceny w Selly zgodne z kalkulacją ✓'); }
    live.status.textContent = status;
  }
  function setTab(v) {
    S.tab = v; live.tabs.set(v);
    live.calc.hidden = v !== 'calc'; live.settings.hidden = v !== 'settings'; live.bar.hidden = v !== 'calc';
    if (drawer) drawer.hidden = v !== 'calc';
    if (v !== 'settings' || live.settingsLoaded) return;
    live.settingsLoaded = true;
    const d = S.data;
    live.settings.replaceChildren(loadingBox('Wczytuję ustawienia…'));
    import('./cenyUstawienia.js?v=27a42aa').then(m => { if (alive) live.settings.replaceChildren(m.settingsPanel({ config: d.config, mapping: d.mapping, version: d.version, isDefault: d.isDefault, profileId: S.profileId, profiles: d.profiles || null,
      onSaved: async () => { dropOverrides(); const tab = S.tab; if (await load(true, S.profileId)) { hist.reset(snap()); if (tab === 'settings') setTab('settings'); flash('', 'Zapisano ustawienia — ceny przeliczone wg nowych ustawień'); } },
      onProfiles: async pid => { const tab = S.tab; if (pid && pid !== S.profileId) dropOverrides(); if (await load(true, pid || S.profileId)) { hist.reset(snap()); if (tab === 'settings') setTab('settings'); } } })); })
      .catch(() => { live.settingsLoaded = false; live.settings.replaceChildren(el('div', { class: 'notice error' }, 'Nie udało się wczytać ustawień — przełącz na „Kalkulator” i z powrotem, żeby spróbować ponownie.')); });
  }
  async function setProfile(pid) {
    if (pid === S.profileId) return;
    dropOverrides();
    if (await load(true, pid)) { hist.reset(snap()); flash('', 'Przeliczono wg konfiguracji „' + ((S.data.profiles || []).find(p => p.id === S.profileId) || { name: '' }).name + '” — różnice z Selly są w kroku 4. „Zapamiętaj kalkulację” zachowa ją dla produktu.'); }
    else render();
  }
  function render() {
    if (!alive || !S.data) return;
    const d = S.data, vatTxt = d.product.vatBp === null ? '' : ' VAT produktu: ' + bpPct(d.product.vatBp) + '.';
    const fld = (k, label, hint, tip, unit, mode) => {
      live.err[k] = el('span', { class: 'cw-in-err', role: 'alert' });
      const inp = live.inp[k] = el('input', { type: 'text', inputmode: mode, id: 'cwIn_' + k, value: S[k], autocomplete: 'off', oninput: () => setInput(k, inp.value),
        onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); const b = root.querySelector('[data-cell]'); if (b) b.focus(); } } });
      return el('label', { class: 'cw-in' }, el('span', { class: 'cw-in-l tip', title: tip }, label), el('span', { class: 'cw-in-box' }, inp, el('span', { class: 'cw-in-u' }, unit)), hint ? el('span', { class: 'cw-hint' }, hint) : null, live.err[k]);
    };
    live.tabs = segmented({ id: 'cwTab', label: 'Kalkulator albo ustawienia', value: 'calc', key: 'tab', options: [['calc', T.app.tabs.calculator, 'Ceny tego produktu'], ['settings', T.app.tabs.settings, 'Koszty obsługi, minimalny zysk, pakiety, rodzaje klientów i ich pola w Selly, typy miesięcy, kalendarz — konfiguracja używana do liczenia']], onChange: setTab });
    live.undo = el('button', { type: 'button', class: 'secondary small cw-ico', id: 'cwUndo', 'data-kbd': 'Ctrl Z', title: T.app.undo + ' — ostatnią zmianę ceny albo pola', 'aria-label': T.app.undo, onclick: undo }, '↶');
    live.redo = el('button', { type: 'button', class: 'secondary small cw-ico', id: 'cwRedo', 'data-kbd': 'Ctrl Y', title: T.app.redo + ' — cofniętą zmianę', 'aria-label': T.app.redo, onclick: redo }, '↷');
    live.clear = el('button', { type: 'button', class: 'ghost small', id: 'cwClear', title: 'Czyści koszt, liczbę sztuk i cenę maksymalną (można cofnąć)', onclick: () => { S.cost = S.qty = S.max = ''; for (const k of ['cost', 'qty', 'max']) live.inp[k].value = ''; dropOverrides(); change('clearInput'); live.inp.cost.focus(); } }, T.input.clear);
    const profiles = d.profiles || [];
    const profSel = profiles.length > 1 ? el('label', { class: 'cw-prof', title: 'Konfiguracja (profil), z której liczone są ceny tego produktu: koszty obsługi, minimalny zysk, pakiety, rabaty. Zmiana przelicza cennik; produkt zapamięta ją po zapisaniu kalkulacji.' },
      el('span', { class: 'cw-in-l tip' }, 'Konfiguracja'), el('select', { id: 'cwProfile', onchange: ev => setProfile(ev.target.value) }, profiles.map(p => el('option', { value: p.id, selected: p.id === S.profileId }, p.name + (p.isDefault ? ' (domyślna)' : ''))))) : null;
    live.body = el('div', { class: 'cw-body', id: 'cwBody' });
    live.calc = el('div', { class: 'cw-calc', id: 'cwCalc' },
      gateBar(),
      d.live ? null : el('div', { class: 'notice warn', id: 'cwStale' }, 'Selly chwilowo nie odpowiada — ceny „w Selly” pochodzą z kopii panelu i mogą być nieaktualne. Zapis będzie możliwy po odświeżeniu widoku.'),
      d.product.vatBp === null ? el('div', { class: 'notice warn', id: 'cwNoVat' }, 'Produkt nie ma w Selly poprawnej stawki VAT — ceny brutto liczę stawką domyślną z ustawień (' + bpPct(d.config.vatBp) + '), a zapis do Selly jest wyłączony, dopóki nie ustawisz VAT produktu.') : null,
      el('section', { class: 'cw-sec', id: 'cwStep1' }, stepHeader(1, T.steps.product, T.steps.productHint, live.clear),
        el('div', { class: 'cw-card cw-inputs' },
          fld('cost', T.input.cost, d.product.purchaseGr && !(d.stored && d.stored.inputs) ? 'Podpowiedź z „Ceny zakupu” w Selly — sprawdź ją' : '', 'Ile płacisz dostawcy za jedną sztukę, bez VAT.', 'zł', 'decimal'),
          fld('qty', T.input.qty, T.input.qtyHint, 'Wielkość partii, którą kupuje sklep — stałe koszty obsługi dzielą się na tyle sztuk, a pakiety większe niż ta liczba są pomijane.', T.matrix.unit, 'numeric'),
          fld('max', T.input.maxPrice, T.input.maxPriceHint, 'Najwyższa cena netto za sztukę, jakiej nie chcesz przekroczyć. Ceny powyżej są tylko oznaczane ▲ (z „elastycznym cennikiem” rabaty są ściskane pod tę cenę).', 'zł', 'decimal'))),
      live.body);
    live.settings = el('div', { class: 'cw-settings', id: 'cwSettings', hidden: true });
    live.settingsLoaded = false;
    live.save = el('button', { type: 'button', class: 'primary', id: 'cwSave', write: 'produkty', onclick: openSave }, 'Zapisz ceny w Selly…');
    live.keep = el('button', { type: 'button', class: 'secondary', id: 'cwKeep', write: 'produkty', title: KEEP_TIP, onclick: saveInputs }, 'Zapamiętaj kalkulację');
    const keepInfo = el('details', { class: 'cw-keep-info', id: 'cwKeepInfo', onkeydown: ev => { if (ev.key === 'Escape' && keepInfo.open) { ev.preventDefault(); ev.stopPropagation(); keepInfo.open = false; keepInfo.querySelector('summary').focus(); } } }, el('summary', { title: 'Gdzie trafia zapamiętana kalkulacja i jakie ma ograniczenia' }, 'co to zapamiętuje?'),
      el('div', { class: 'cw-keep-pop' }, el('ul', { class: 'cw-plan' },
        el('li', null, el('strong', null, 'Gdzie: '), 'w bazie panelu OSA, nie w Selly — widzi ją cały zespół (lista „Ustalanie cen”, zakładka „Ceny” produktu).'),
        el('li', null, el('strong', null, 'Co: '), 'koszt zakupu, liczbę sztuk, cenę maksymalną, ręczne zmiany cen (także rabaty kwotowe i elastyczny cennik) i wybraną konfigurację.'),
        el('li', null, el('strong', null, 'Jedna na produkt: '), 'kolejne zapamiętanie nadpisuje poprzednie — bez historii wersji.'),
        el('li', null, el('strong', null, 'Ceny w Selly: '), 'bez zmian — do tego jest „Zapisz ceny w Selly”.'),
        el('li', null, el('strong', null, 'Po zmianie ustawień: '), 'gdy ktoś zmieni konfigurację, kalkulacja jest oznaczona „do przeliczenia”, a ręczne zmiany cen przepadają przy otwarciu (ceny liczą się od nowa).'))));
    live.status = el('span', { class: 'cw-status', id: 'cwDirty', role: 'status' });
    live.bar = el('div', { class: 'cw-actions save-bar', id: 'cwActions' }, live.status, el('span', { class: 'spacer' }), keepInfo, live.keep, live.save);
    drawer = null; S.tab = 'calc';
    root.replaceChildren(
      el('div', { class: 'cw-head' }, el('div', null, el('h3', { class: 'cw-title' }, 'Kalkulator cen'), el('p', { class: 'cw-sub' }, T.app.tagline + '.' + vatTxt)),
        el('span', { class: 'spacer' }), profSel, live.undo, live.redo, live.tabs),
      live.calc, live.settings, live.bar);
    renderLive();
  }

  load(false);
  return handle;
}
