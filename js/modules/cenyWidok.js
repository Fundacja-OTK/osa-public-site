// Widok „Ceny” produktu — „Kto ile płaci”: jedna tabela rodzaj klienta × pakiet z cenami wyliczonymi przez kalkulator (lib/priceCore.js,
// port otk-price-helper) i z cenami, które produkt ma teraz w Selly; jeden główny przycisk „Zapisz ceny w Selly…” (podgląd różnic →
// potwierdzenie → zapis → odczyt kontrolny). Ten sam komponent jest w karcie produktu (zakładka „Ceny”) i w „Ustalaniu cen” (#/ustalanie-cen/<id>).
// Zaawansowane (zwijane): edycja pojedynczych cen i nadpisania, elastyczny cennik, rabaty kwotowe, „Skąd ta cena?”, ustawienia zespołu.
// Serwer rozstrzyga: Worker sam przelicza cennik i odrzuca zapis przy rozbieżności (modules/priceHelper.js) — tu nic nie jest „ukryte dla ochrony”.
// Klawiatura: strzałki chodzą po tabeli, Enter / F2 = zmiana ceny, Enter = zatwierdź, Esc = anuluj.
import { PRICE as P, PRICE_SELLY as PS } from '../lib/priceCore.js?v=c9d4379';
import { BREAKDOWN } from './cenyTeksty.js?v=c9d4379';
import { el, flash, segmented, toggleSwitch, downloadMenuButton, loadingBox } from '../core/ui.js?v=c9d4379';
import { confirmDialog } from '../core/confirm.js?v=c9d4379';
import { api, ctx } from '../core/client.js?v=c9d4379';
import { addLeaveGuard } from '../core/router.js?v=c9d4379';

const R = P.R;
const NB = ' ';
const zl = gr => P.formatMoney(BigInt(gr), 'pl') + NB + 'zł';
const zlRat = r => P.formatMoneyRat(r, 'pl') + NB + 'zł';
const pct = r => P.formatPercent(r, 'pl') + NB + '%';
const newOp = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op' + Math.random().toString(36).slice(2) + Date.now().toString(36));
const tipSpan = (text, title) => el('span', { class: 'tip', title }, text);

// ─── Strażnik wyjścia: niezapisana kalkulacja ───────────────────────────────
let active = null;   // { root, dirty() } aktualnie pokazanego widoku (usunięty z dokumentu = nieaktywny)
addLeaveGuard(() => (active && active.root.isConnected && !active.root.closest('[hidden]') && active.root.getClientRects().length > 0 && active.dirty() ? 'Kalkulacja cen ma niezapisane zmiany. Opuścić ją i je odrzucić?' : null));

// ─── Formatowanie kroków „Skąd ta cena?” (jak src/ui/format.ts oryginału) ───
function moneyPrecise(r) {
  const scaled = R.roundHalf(R.mul(r, R.rat(100)));
  return (R.eq(R.rat(scaled, 100), r) ? '' : '≈') + P.formatScaled(scaled, 4, { decimalSep: ',', groupSep: NB }) + NB + 'zł';
}
function multText(m) {
  const scaled = R.roundHalf(R.mul(m, R.rat(10n ** 8n)));
  return (R.eq(R.rat(scaled, 10n ** 8n), m) ? '' : '≈') + '×' + P.formatScaled(scaled, 8, { decimalSep: ',', trim: true });
}
function paramText(p) {
  if (typeof p === 'string' || typeof p === 'number') return String(p);
  if ('money' in p) return zl(p.money);
  if ('moneyRat' in p) return zlRat(p.moneyRat);
  if ('moneyPrecise' in p) return moneyPrecise(p.moneyPrecise);
  if ('pct' in p) return pct(p.pct);
  if ('mult' in p) return multText(p.mult);
  if ('text' in p) return p.text.pl;
  return p.key === 'months.sale' ? 'WYPRZEDAŻ' : String(p.key || '');
}
const stepLabel = s => String(BREAKDOWN[s.key] || s.key).replace(/\{\{(\w+)\}\}/g, (_, k) => (s.params && s.params[k] !== undefined ? paramText(s.params[k]) : ''));

/**
 * Montuje widok w `host`. o: { standalone?: bool, goTab?(zakładka karty), onSellySaved?() }.
 * Zwraca { dirty(), stop() }.
 */
export function mountPriceView(host, id, o = {}) {
  const S = { data: null, month: '', gross: true, cost: '', qty: '', max: '', overrides: { rows: {} }, flexible: false, amounts: {}, individual: false,
    res: null, cfg: null, sel: '', editing: '', saved: '', lastResult: null, op: null, notice: '' };
  let alive = true;
  const root = el('div', { class: 'cw-root', id: 'cwRoot' }, loadingBox('Pobieram ceny produktu z Selly…'));
  host.replaceChildren(root);
  const handle = { root, dirty: () => !!S.data && snapshotKey() !== S.saved && inputsValid(), stop() { alive = false; if (active === handle) active = null; } };
  active = handle;

  // ── stan → rdzeń ────────────────────────────────────────────────────────────
  const parsed = () => {
    const c = P.parseMoney(S.cost), q = P.parseInteger(S.qty), m = S.max.trim() === '' ? null : P.parseMoney(S.max);
    return { c, q, m };
  };
  const inputsValid = () => { const { c, q, m } = parsed(); return c.ok && c.value > 0n && q.ok && q.value > 0n && (!m || (m.ok && m.value > 0n)); };
  function coreArgs() {
    const { c, q, m } = parsed();
    const input = { name: '', costGr: c.value, qty: q.value };
    if (m) input.maxPriceGr = m.value;
    const options = { flexible: S.flexible };
    if (Object.keys(S.amounts).length) options.amounts = S.amounts;
    return { input, overrides: S.overrides, options };
  }
  const jsonInputs = () => { const a = coreArgs(); return PS.fromCore(a.input, a.overrides, a.options); };
  const snapshotKey = () => (inputsValid() ? JSON.stringify(jsonInputs()) : '');
  function recalc() {
    S.res = null;
    if (!S.data || !inputsValid()) return;
    S.cfg = PS.effectiveConfig(S.data.config, S.data.product.vatBp);
    const a = coreArgs();
    try { S.res = P.calculate(a.input, S.cfg, a.overrides, a.options); } catch (e) { S.res = { ok: false, issues: [] }; }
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

  // ── wczytanie ───────────────────────────────────────────────────────────────
  async function load(keep) {
    let d;
    try { d = await api('price:get', { id }); if (!d || !d.product || !d.config || !d.mapping) throw new Error('niepełna odpowiedź serwera'); }
    catch (e) {
      if (!alive) return;
      root.replaceChildren(el('div', { class: 'empty error' }, 'Nie udało się pobrać cen produktu: ' + (e.message || 'błąd') + ' ',
        el('button', { type: 'button', class: 'secondary', onclick: () => { root.replaceChildren(loadingBox('Pobieram ceny produktu z Selly…')); load(keep); } }, 'Spróbuj ponownie')));
      return;
    }
    if (!alive) return;
    S.data = d;
    if (o.onName) o.onName(d.product.name);
    if (!keep) {
      S.month = d.month;
      const st = d.stored && d.stored.inputs;
      if (st) {
        const c = PS.toCore(st);
        S.cost = P.formatMoneyInput(c.input.costGr, 'pl'); S.qty = String(c.input.qty); S.max = c.input.maxPriceGr === undefined ? '' : P.formatMoneyInput(c.input.maxPriceGr, 'pl');
        S.overrides = c.overrides; S.flexible = !!c.options.flexible; S.amounts = c.options.amounts || {};
        if (d.stored.cfgVersion !== d.version && (Object.keys(S.overrides.rows).length || S.overrides.base !== undefined || S.overrides.saleBase !== undefined)) {
          S.overrides = { rows: {} }; S.amounts = {};
          S.notice = 'Ustawienia kalkulatora zmieniły się od ostatniej kalkulacji — ręcznie zmienione ceny zostały usunięte, bo odnosiły się do starych wyliczeń.';
        }
      } else {
        // podpowiedź: cena zakupu z Selly (netto) — użytkownik ją potwierdza albo zmienia
        S.cost = d.product.purchaseGr ? P.formatMoneyInput(d.product.purchaseGr, 'pl') : ''; S.qty = ''; S.max = '';
      }
    }
    if (!P.monthIds(d.config).includes(S.month)) S.month = d.month;
    recalc();
    if (!keep) S.saved = d.stored && d.stored.inputs && !S.notice ? snapshotKey() : '';
    render();
  }

  // ── zmiany ──────────────────────────────────────────────────────────────────
  function dropManual(why) {
    if (!Object.keys(S.overrides.rows).length && S.overrides.base === undefined && S.overrides.saleBase === undefined && S.overrides.flexLow === undefined && S.overrides.flexSaleLow === undefined) return;
    S.overrides = { rows: {} };
    S.notice = 'Ręcznie zmienione ceny zostały usunięte (' + why + ') — odnosiły się do poprzednich wyliczeń.';
  }
  function setInput(k, v) { S[k] = v; if (k !== 'max') dropManual('zmiana kosztu lub liczby'); recalc(); renderLive(); }
  /** Zmiana ceny komórki: targetNet w groszach netto. Tryb domyślny przesuwa cały cennik (rabaty zostają), „indywidualnie” zmienia tylko tę cenę. */
  function applyPrice(key, targetNet) {
    const l = list(), row = rowOf(key);
    if (!l || !row || targetNet <= 0n) return;
    let target = targetNet, note = '';
    const cl = P.clampToFlex(l, row, target);
    if (cl.reason) { target = cl.value; note = cl.reason === 'min' ? 'Cena podniesiona do minimum (' + zl(target) + ' netto).' : 'Cena obniżona do najwyższej dozwolonej (' + zl(target) + ' netto) — ogranicza ją cena maksymalna.'; }
    if (S.individual) {
      const rows = { ...S.overrides.rows };
      if (target === row.calculatedNet) delete rows[key]; else rows[key] = target;
      S.overrides = { ...S.overrides, rows };
    } else S.overrides = P.shiftOverrides(row, target, S.overrides, l);
    S.notice = note; S.editing = ''; recalc(); render(); focusCell(key);
  }
  function resetPrice(key) { const rows = { ...S.overrides.rows }; delete rows[key]; S.overrides = { ...S.overrides, rows }; recalc(); render(); focusCell(key); }
  function resetAll() { S.overrides = { rows: {} }; S.notice = ''; recalc(); render(); }

  // ── tabela „kto ile płaci” ──────────────────────────────────────────────────
  const focusCell = key => { const b = root.querySelector('[data-cell="' + CSS.escape(key) + '"]'); if (b) b.focus(); };
  function cellKeys(ev, r, c, key) {
    const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[ev.key];
    if (mv) {
      const n = root.querySelector('[data-r="' + (r + mv[0]) + '"][data-c="' + (c + mv[1]) + '"]');
      if (n) { ev.preventDefault(); n.focus(); }
    } else if (ev.key === 'Enter' || ev.key === 'F2') { ev.preventDefault(); startEdit(key); }
    else if (ev.key === 'Delete' && rowOf(key) && rowOf(key).overridden) { ev.preventDefault(); resetPrice(key); }
  }
  function startEdit(key) { if (!list()) return; S.sel = key; S.editing = key; render(); const i = root.querySelector('#cwEdit'); if (i) { i.focus(); i.select(); } }
  function commitEdit(key, text) {
    const v = P.parseMoney(text);
    const err = !v.ok ? ({ empty: 'Podaj cenę.', invalid: 'Podaj liczbę, np. 12,50.', tooManyDecimals: 'Najwyżej 2 miejsca po przecinku (grosze).', negative: 'Cena nie może być ujemna.' })[v.error] : v.value <= 0n ? 'Cena musi być większa od zera.' : '';
    if (err) { const m = root.querySelector('#cwEditErr'); if (m) m.textContent = err; return; }
    // w widoku brutto wpisana kwota to brutto — przeliczamy na netto (podstawą cennika jest netto; brutto wraca to samo po zaokrągleniu)
    const net = S.gross ? R.roundHalf(R.div(R.rat(v.value), vatFactor())) : v.value;
    applyPrice(key, net < 1n ? 1n : net);
  }
  function matrix() {
    const l = list(), cfg = S.data.config, mapping = S.data.mapping, prod = S.data.product;
    const customers = cfg.customers;
    const tiers = l ? l.tiers : [{ qty: 1n, implicit: true }];
    const head = el('tr', null, el('th', { scope: 'col', class: 'cw-corner', title: 'Pakiet = liczba sztuk w jednym zamówieniu, od której obowiązuje cena' }, tipSpan('Pakiet', 'Pakiet = liczba sztuk w jednym zamówieniu, od której obowiązuje cena')),
      customers.map(c => {
        const f = mapping.customers[c.id];
        const where = f ? 'w Selly: ' + (f === 'price' ? 'cena sklepowa' : 'poziom ' + f.slice(-1)) : 'nie zapisuje się';
        const t = f ? 'Cena za 1 szt. dla tego rodzaju klienta trafia w Selly do pola „' + PS.FIELD_LABEL[f] + '” (karta produktu Selly: ' + (f === 'price' ? 'Pola obowiązkowe → Cena brutto' : 'Sprzedaż hurtowa → ceny poziomów') + ').'
          : 'Ten rodzaj klienta nie ma przypisanego pola ceny w Selly (Selly ma cenę sklepową i 3 poziomy cenowe). Zmienisz to w ustawieniach kalkulatora → Rodzaje klientów.';
        return el('th', { scope: 'col', title: t }, el('span', { class: 'cw-cust' }, c.label.pl), el('span', { class: 'cw-where tip' + (f ? '' : ' cw-off'), title: t }, where));
      }));
    const body = tiers.map((tier, r) => el('tr', null,
      el('th', { scope: 'row', title: tier.implicit ? 'Cena pojedynczej sztuki — tę cenę przechowuje Selly' : 'Cena za sztukę przy zamówieniu co najmniej ' + tier.qty + ' szt. Selly nie przechowuje cen pakietów przy produkcie — rabat ilościowy nalicza z grupy rabatowej.' },
        el('span', { class: 'cw-tier' }, tier.implicit ? '1 szt.' : 'od ' + tier.qty + ' szt.'),
        tier.implicit ? el('span', { class: 'cw-tag cw-tag-on' }, 'zapis do Selly') : el('span', { class: 'cw-tag tip', title: 'Selly nie przechowuje cen pakietów przy produkcie — te ceny zostają w kalkulacji (eksport: Pobierz ▾). Rabat ilościowy w sklepie nalicza grupa rabatowa (Sprzedaż hurtowa).' }, 'tylko kalkulacja')),
      customers.map((c, ci) => {
        const key = P.rowKey(tier.qty, c.id, S.month), row = l ? rowOf(key) : null;
        const field = tier.implicit ? mapping.customers[c.id] : '';
        const cur = field ? prod.prices[field] : null;
        if (!row) {
          return el('td', { class: 'cw-cell cw-empty' }, field ? el('span', { class: 'cw-now', title: 'Cena, którą ten produkt ma teraz w Selly' }, cur ? 'w Selly: ' + zl(cur) : 'w Selly: brak') : el('span', { class: 'muted' }, '—'));
        }
        const shown = S.gross ? row.grossUnit : row.netUnit;
        const cls = ['cw-cell', row.status === 'error' ? 'cw-err' : '', row.overridden ? 'cw-over' : '', row.status === 'anchor' ? 'cw-anchor' : '', row.aboveMax ? 'cw-max' : '', S.sel === key ? 'cw-sel' : ''].filter(Boolean).join(' ');
        const tipParts = [zl(row.netUnit) + ' netto · ' + zl(row.grossUnit) + ' brutto za szt.', 'zysk na sztuce: ' + zlRat(row.profitUnit),
          row.status === 'error' ? 'PONIŻEJ ceny minimalnej o ' + zlRat(row.shortfall) : '', row.overridden ? 'zmieniona ręcznie (wyliczona: ' + zl(row.calculatedNet) + ' netto)' : '',
          row.status === 'anchor' ? 'najgłębszy rabat — ta cena wyznacza cały cennik' : '', row.aboveMax ? 'powyżej ceny maksymalnej' : '', 'Enter = zmień cenę'].filter(Boolean);
        if (S.editing === key) {
          const inp = el('input', { type: 'text', inputmode: 'decimal', id: 'cwEdit', class: 'cw-edit', value: P.formatMoneyInput(shown, 'pl'), 'aria-label': 'Nowa cena ' + (S.gross ? 'brutto' : 'netto') + ' za sztukę',
            onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); commitEdit(key, inp.value); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); S.editing = ''; render(); focusCell(key); } },
            onblur: () => { if (S.editing === key) { S.editing = ''; render(); } } });
          return el('td', { class: cls + ' cw-editing' }, inp, el('span', { class: 'cw-edit-unit' }, S.gross ? 'zł brutto' : 'zł netto'), el('span', { class: 'cw-edit-err', id: 'cwEditErr', role: 'alert' }));
        }
        let now = null;
        if (field) {
          const target = PS.targets(l, S.cfg, mapping, S.month).items.find(i => i.field === field);
          const same = target && cur === target.valueGr;
          now = el('span', { class: 'cw-now ' + (same ? 'cw-same' : 'cw-diff'), title: same ? 'W Selly jest już ta cena' : 'Cena w Selly różni się od wyliczonej — „Zapisz ceny w Selly…” pokaże różnice' },
            cur ? (same ? '✓ w Selly' : 'w Selly: ' + zl(cur)) : 'w Selly: brak');
        }
        return el('td', { class: cls },
          el('button', { type: 'button', class: 'cw-btn', 'data-cell': key, 'data-r': r, 'data-c': ci, title: tipParts.join('\n'), 'aria-label': (tier.implicit ? '1 szt.' : 'od ' + tier.qty + ' szt.') + ', ' + c.label.pl + ': ' + zl(shown),
            onclick: () => { S.sel = key; renderLive(); focusCell(key); }, ondblclick: () => startEdit(key), onkeydown: ev => cellKeys(ev, r, ci, key) },
          el('span', { class: 'cw-price' }, P.formatMoney(shown, 'pl')), row.overridden ? el('span', { class: 'cw-mark', 'aria-hidden': 'true' }, '✎') : null, row.status === 'error' ? el('span', { class: 'cw-mark', 'aria-hidden': 'true' }, '▼') : null),
          now);
      })));
    return el('div', { class: 'cw-scroll' }, el('table', { class: 'cw-matrix', id: 'cwMatrix' },
      el('caption', { class: 'cw-cap' }, 'Ceny ' + (S.gross ? 'brutto' : 'netto') + ' za sztukę, w złotych · typ miesiąca: ' + PS.monthLabel(S.data.config, S.month)), el('thead', null, head), el('tbody', null, body)));
  }

  // ── podsumowanie, uwagi, wybrana cena ───────────────────────────────────────
  function summary() {
    const l = list();
    if (!l) return null;
    const card = (label, value, sub, tip, id) => el('div', { class: 'cw-sum', title: tip, id }, el('span', { class: 'cw-sum-l tip' }, label), el('strong', null, value), sub ? el('span', { class: 'cw-sum-s' }, sub) : null);
    return el('div', { class: 'cw-sums' },
      card('Koszt jednostkowy', zlRat(l.unitCost), 'zakup + obsługa', 'Koszt jednej sztuki, zanim doliczysz zysk: koszt zakupu + koszty obsługi % + stałe koszty obsługi podzielone przez liczbę sztuk (w górę do grosza).', 'cwSumK'),
      card('Cena minimalna', zlRat(l.floor), 'netto za szt.', 'Najniższa cena netto za sztukę, jaką może mieć którakolwiek zwykła kombinacja (poza wyprzedażą) — zostaje na niej dokładnie minimalny zysk.', 'cwSumF'),
      card('Cena bazowa', zl(l.topPrice), zl(l.topPriceGross) + ' brutto', 'Cena 1 szt. bez żadnych rabatów (pierwszy rodzaj klienta, pierwszy typ miesiąca) — ustalona tak, żeby najgłębsza kombinacja rabatów trafiła w cenę minimalną.', 'cwSumB'),
      card('Narzut / marża', pct(l.retailProfitPct), 'marża ' + pct(l.retailMarginPct), 'Narzut = zysk ÷ koszt zakupu, marża = zysk ÷ cena netto — dla ceny bazowej, czyli najwyższe w cenniku.', 'cwSumM'));
  }
  function issues() {
    const all = S.res ? (S.res.ok ? S.res.list.issues : S.res.issues) : [];
    const box = (level, cls) => { const xs = all.filter(i => i.level === level); return xs.length ? el('div', { class: 'notice ' + cls, role: level === 'error' ? 'alert' : null }, el('ul', { class: 'cw-issues' }, xs.map(i => el('li', null, P.issueText(i))))) : null; };
    const infos = all.filter(i => i.level === 'info');
    return el('div', { id: 'cwIssues' }, box('error', 'error'), box('warning', 'warn'),
      infos.length ? el('details', { class: 'cw-info' }, el('summary', { title: 'Objaśnienia do wyliczeń — nie wymagają działania' }, 'Objaśnienia (' + infos.length + ')'), el('ul', { class: 'cw-issues' }, infos.map(i => el('li', null, P.issueText(i))))) : null);
  }
  function selection() {
    const row = S.sel ? rowOf(S.sel) : null;
    if (!row) return el('div', { class: 'cw-selbar muted small', id: 'cwSel' }, 'Kliknij cenę, żeby zobaczyć szczegóły; dwuklik albo Enter — zmiana ceny.');
    const c = S.data.config.customers.find(x => x.id === row.customerId);
    return el('div', { class: 'cw-selbar', id: 'cwSel' },
      el('span', null, el('strong', null, (row.qty === 1n ? '1 szt.' : 'od ' + row.qty + ' szt.') + ' · ' + (c ? c.label.pl : '') + ' · ' + PS.monthLabel(S.data.config, row.month)), ': ' + zl(row.netUnit) + ' netto · ' + zl(row.grossUnit) + ' brutto',
        row.qty > 1n ? ' · pakiet ' + zl(row.netTotal) + ' netto' : '', ' · zysk ' + zlRat(row.profitUnit) + '/szt.'),
      el('span', { class: 'spacer' }),
      row.overridden ? el('button', { type: 'button', class: 'secondary small', id: 'cwSelReset', title: 'Usuwa ręczną zmianę tej ceny — wraca cena wyliczona (' + zl(row.calculatedNet) + ' netto)', onclick: () => resetPrice(row.key) }, 'Przywróć wyliczoną') : null,
      el('button', { type: 'button', class: 'secondary small', id: 'cwSelEdit', title: S.individual ? 'Zmienia tylko tę jedną cenę (tryb „Edytuj indywidualnie”)' : 'Zmienia tę cenę i przesuwa cały cennik tak, żeby rabaty zostały bez zmian', onclick: () => startEdit(row.key) }, 'Zmień cenę'));
  }
  function breakdown() {
    const l = list(), row = S.sel ? rowOf(S.sel) : null;
    if (!l || !row) return el('p', { class: 'muted small' }, 'Kliknij cenę w tabeli — pokażemy krok po kroku, skąd się wzięła.');
    let steps = [];
    try { steps = P.explainRow(l, row, S.cfg); } catch (e) { steps = []; }
    return el('table', { class: 'cw-steps', id: 'cwSteps' }, el('tbody', null, steps.map(s => el('tr', { class: s.note ? 'cw-step-note' : null },
      el('td', null, stepLabel(s)), el('td', { class: 'n' }, s.value ? paramText(s.value) : '')))));
  }

  // ── rabaty kwotowe (tryb „kwoty”) ───────────────────────────────────────────
  function amountsPanel() {
    const l = list();
    if (!l || !l.amounts) return null;
    const cfg = S.data.config;
    const cell = (tier, c) => {
      const k = P.amountKey(tier.qty, c.id), a = l.amounts.cells[k];
      const inp = el('input', { type: 'text', inputmode: 'decimal', class: 'cw-amt' + (a.manual ? ' cw-over' : ''), value: P.formatMoneyInput(a.gr, 'pl'), 'aria-label': 'Rabat kwotowy: ' + (tier.implicit ? '1 szt.' : tier.qty + ' szt.') + ', ' + c.label.pl,
        title: a.manual ? 'Wpisany ręcznie (wyliczony z ustawień: ' + zl(a.auto) + ')' : 'Wyliczony z rabatów procentowych w ustawieniach',
        onchange: () => {
          const v = P.parseMoney(inp.value);
          if (!v.ok) { inp.value = P.formatMoneyInput(a.gr, 'pl'); flash('', 'Nie zmieniono rabatu: podaj kwotę, np. 1,50', 'error'); return; }
          const am = { ...S.amounts };
          if (v.value === a.auto) delete am[k]; else am[k] = v.value;
          S.amounts = am; dropManual('zmiana rabatów kwotowych'); recalc(); render();
        } });
      return el('td', null, inp);
    };
    return el('details', { class: 'fp-sec fold cw-fold', id: 'cwAmounts', open: true }, el('summary', { title: 'Rabat w złotych na sztuce dla pakietu i rodzaju klienta — ten sam w każdym typie miesiąca' }, 'Rabaty kwotowe (zł netto na sztuce)'),
      el('div', { class: 'cw-scroll' }, el('table', { class: 'cw-matrix cw-amounts' },
        el('thead', null, el('tr', null, el('th', { title: 'Pakiet' }, 'Pakiet'), cfg.customers.map(c => el('th', { title: 'Rabat dla rodzaju klienta: ' + c.label.pl }, c.label.pl)))),
        el('tbody', null, l.tiers.map(t => el('tr', null, el('th', { scope: 'row' }, t.implicit ? '1 szt.' : 'od ' + t.qty + ' szt.'), cfg.customers.map(c => cell(t, c))))))),
      Object.keys(S.amounts).length ? el('button', { type: 'button', class: 'secondary small', id: 'cwAmtReset', title: 'Usuwa ręcznie wpisane kwoty — wracają wyliczone z ustawień', onclick: () => { S.amounts = {}; dropManual('zmiana rabatów kwotowych'); recalc(); render(); } }, 'Wylicz ponownie z ustawień') : null);
  }

  // ── co trafi do Selly ───────────────────────────────────────────────────────
  function sellyPlan() {
    const cfg = S.data.config, mapping = S.data.mapping, l = list();
    const cur = d => (d == null ? 'brak' : zl(d));
    const basis = f => (f !== 'price' && mapping.levelBasis === 'net' ? 'netto' : 'brutto');
    const items = [];
    for (const c of cfg.customers) {
      const f = mapping.customers[c.id];
      if (f) items.push(el('li', { class: 'cw-yes' }, '1 szt. · ' + c.label.pl + ' → ' + PS.FIELD_LABEL[f] + ' (' + basis(f) + '; teraz: ' + cur(S.data.product.prices[f]) + ')'));
      else items.push(el('li', { class: 'cw-no' }, c.label.pl + ' — nie zostanie zapisane: brak pola ceny w Selly dla tego rodzaju klienta (ustawienia kalkulatora → Rodzaje klientów)'));
    }
    const packs = l ? l.tiers.filter(t => !t.implicit).map(t => String(t.qty)) : cfg.packages.map(p => String(p.qty));
    if (packs.length) items.push(el('li', { class: 'cw-no' }, 'Ceny pakietów (od ' + packs.join(', ') + ' szt.) — nie zostaną zapisane: Selly nie przechowuje ich przy produkcie. Rabat ilościowy w sklepie nalicza grupa rabatowa: ',
      el('a', { href: '#/hurt', title: 'Sprzedaż hurtowa — grupy rabatowe (progi ilościowe ustawia się w grupie; w Selly: Asortyment → Sprzedaż hurtowa)' }, 'Sprzedaż hurtowa'),
      S.data.product.discountGroupId ? ' (ten produkt: grupa nr ' + S.data.product.discountGroupId + ')' : ' (ten produkt nie ma przypisanej grupy)'));
    items.push(el('li', { class: 'cw-no', title: 'Cena poprzednia i oznaczenie „wyprzedaż” mają skutki prawne (najniższa cena z 30 dni) — zmieniasz je świadomie w polach produktu poniżej / w zakładce „Podstawowe”' }, 'Oznaczenie „wyprzedaż” i cena poprzednia — nie są zmieniane, także przy zapisie cen typu WYPRZEDAŻ (ustawiasz je ręcznie w polach produktu).'));
    items.push(el('li', { class: 'cw-no' }, 'Ceny innych typów miesiąca — nie zostaną zapisane: Selly ma jedną, aktualną cenę. Przy zmianie typu miesiąca (kalendarz) zapisz ceny ponownie — lista „Ustalanie cen” pokaże wtedy „rozjazd”.'));
    return el('details', { class: 'fp-sec fold cw-fold', id: 'cwPlan' }, el('summary', { title: 'Które ceny z tabeli trafiają do Selly i do jakich pól, a które zostają tylko w kalkulacji' }, 'Co zostanie zapisane w Selly, a co nie'), el('ul', { class: 'cw-plan' }, items));
  }

  // ── zapis do Selly: podgląd różnic → potwierdzenie → zapis → odczyt kontrolny ─
  async function saveInputs() {
    try { await api('price:inputSave', { id, inputs: jsonInputs(), cfgVersion: S.data.version, opId: newOp() }); S.saved = snapshotKey(); flash('', 'Zapisano kalkulację (bez zmiany cen w Selly)'); renderLive(); }
    catch (e) { flash('', 'Nie zapisano kalkulacji: ' + (e.message || 'błąd') + ' — spróbuj ponownie', 'error'); }
  }
  function openSave() {
    const l = list();
    if (!l) return;
    const t = PS.targets(l, S.cfg, S.data.mapping, S.month), diff = PS.compare(t.items, sellyProduct());
    const changed = diff.filter(d => d.changed), below = t.items.filter(i => i.below);
    const isAdmin = !!(ctx.boot && ctx.boot.isAdmin);
    const basis = f => (f !== 'price' && S.data.mapping.levelBasis === 'net' ? 'netto' : 'brutto');
    const custOf = f => { const i = t.items.find(x => x.field === f), c = S.data.config.customers.find(x => x.id === i.customerId); return c ? c.label.pl : ''; };
    const delta = d => { if (d.current == null || d.current === 0) return 'nowa'; const x = d.target - d.current; return x === 0 ? 'bez zmian' : (x > 0 ? '+' : '−') + zl(Math.abs(x)); };
    const table = el('table', { class: 'cw-diff-t', id: 'cwDiff' },
      el('thead', null, el('tr', null, ['Pole w Selly', 'Rodzaj klienta', 'Obecnie w Selly', 'Nowa cena', 'Zmiana'].map((h, i) => el('th', { class: i > 1 ? 'n' : null, title: ['Pole produktu w Selly, do którego trafi cena', 'Rodzaj klienta z kalkulatora (cena za 1 szt.)', 'Cena odczytana z Selly przy otwarciu tego widoku', 'Cena z kalkulatora, która zostanie zapisana', 'Różnica: nowa − obecna'][i] }, h)))),
      el('tbody', null, diff.map(d => { const it = t.items.find(i => i.field === d.field); return el('tr', { class: (d.changed ? 'cw-chg' : 'cw-nochg') + (it.below ? ' cw-err' : '') },
        el('td', null, PS.FIELD_LABEL[d.field] + ' (' + basis(d.field) + ')'), el('td', null, custOf(d.field) + (it.below ? ' — poniżej ceny minimalnej' : '')),
        el('td', { class: 'n' }, d.current ? zl(d.current) : 'brak'), el('td', { class: 'n' }, el('strong', null, zl(d.target))), el('td', { class: 'n' }, delta(d))); })));
    const chk = below.length && isAdmin ? el('input', { type: 'checkbox', id: 'cwBelowOk' }) : null;
    const month = PS.monthLabel(S.data.config, S.month), isCur = S.month === S.data.month;
    const body = el('div', null,
      el('p', null, 'Typ miesiąca: ', el('strong', null, month), isCur ? ' (bieżący wg kalendarza)' : ' — to NIE jest bieżący typ miesiąca wg kalendarza (' + PS.monthLabel(S.data.config, S.data.month) + ').',
        ' VAT produktu: ' + pct(R.fromBp(S.cfg.vatBp)) + '.'),
      table,
      el('p', { class: 'muted small' }, 'Nie zostaną zapisane: ceny pakietów' + (t.unsaved.customers.length ? ', ceny rodzajów klientów bez pola w Selly (' + t.unsaved.customers.map(cid => (S.data.config.customers.find(c => c.id === cid) || { label: { pl: cid } }).label.pl).join(', ') + ')' : '') + ' i ceny innych typów miesiąca. Po zapisie odczytamy ceny z Selly i pokażemy wynik dla każdego pola.'),
      S.data.product.hasVariants ? el('div', { class: 'notice warn' }, 'Produkt ma warianty z własnymi cenami — ceny wariantów nie są zmieniane (zakładka „Warianty”).') : null,
      below.length ? el('div', { class: 'notice error', id: 'cwBelowBox' }, 'Uwaga: ' + (below.length === 1 ? 'jedna cena jest' : 'ceny: ' + below.length + ' są') + ' poniżej ceny minimalnej (' + zlRat(l.floor) + ' netto) — sprzedaż z zyskiem mniejszym niż minimalny. ',
        isAdmin ? el('label', { class: 'cw-chk' }, chk, ' Tak, zapisz cenę poniżej ceny minimalnej') : 'Taki zapis może zatwierdzić tylko administrator panelu — podnieś cenę albo poproś administratora.') : null);
    if (!changed.length) body.append(el('div', { class: 'notice info' }, 'Ceny w Selly są już takie same jak w kalkulacji — nie ma nic do zapisania.'));
    const payload = { id, inputs: jsonInputs(), month: S.month, cfgVersion: S.data.version, expect: Object.fromEntries(t.items.map(i => [i.field, i.valueGr])), seen: Object.fromEntries(diff.map(d => [d.field, d.current])) };
    const key = JSON.stringify(payload);
    if (!S.op || S.op.key !== key) S.op = { key, id: newOp() };   // ponowienie tego samego zapisu = ten sam opId (bez duplikatu)
    confirmDialog({ id: 'cwSaveDlg', title: 'Zapisać ceny w Selly?', body, write: 'produkty',
      confirmLabel: changed.length ? 'Zapisz w Selly: ' + changed.length + ' ' + (changed.length === 1 ? 'cena' : changed.length < 5 ? 'ceny' : 'cen') : 'Zapisz samą kalkulację',
      onConfirm: async ({ fail }) => {
        if (below.length && !isAdmin) { fail('Cena poniżej ceny minimalnej — zapis może zatwierdzić tylko administrator panelu.'); return; }
        if (below.length && !chk.checked) { fail('Zaznacz potwierdzenie zapisu ceny poniżej ceny minimalnej.'); return; }
        let res;
        try { res = await api('price:save', { ...payload, ...(below.length ? { confirmBelow: true } : {}), opId: S.op.id }); }
        catch (e) { if (e && e.code === 409) load(true); throw e; }   // ceny w Selly albo ustawienia zmieniły się — w tle pobieramy świeże dane do nowego podglądu
        S.lastResult = res; S.saved = snapshotKey(); S.op = null;
        flash('', res.allSaved ? 'Zapisano ceny w Selly i sprawdzono odczytem' : 'Nie wszystkie ceny zapisały się w Selly — sprawdź wynik pod tabelą', res.allSaved ? undefined : 'error');
        if (o.onSellySaved) o.onSellySaved();
        await load(true);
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
  function exportTable() {
    const l = list(), cfg = S.data.config, num = gr => Number(gr) / 100;
    const cust = idc => (cfg.customers.find(c => c.id === idc) || { label: { pl: idc } }).label.pl;
    return { file: 'cennik-produkt-' + id, sheet: 'Cennik', note: 'Kalkulacja cen: ' + S.data.product.name + ' (ID ' + id + '). Ceny w złotych; Selly przechowuje tylko ceny 1 szt. dla bieżącego typu miesiąca.',
      columns: [{ header: 'Pakiet (szt.)', type: 'number' }, { header: 'Rodzaj klienta' }, { header: 'Typ miesiąca' }, { header: 'Netto za szt.', type: 'number' }, { header: 'Brutto za szt.', type: 'number' },
        { header: 'Pakiet netto', type: 'number' }, { header: 'Pakiet brutto', type: 'number' }, { header: 'Zysk na szt.', type: 'number' }, { header: 'Status' }],
      rows: l ? l.rows.map(r => [Number(r.qty), cust(r.customerId), PS.monthLabel(cfg, r.month), num(r.netUnit), num(r.grossUnit), num(r.netTotal), num(r.grossTotal), Number(R.roundHalf(r.profitUnit)) / 100,
        r.status === 'error' ? 'poniżej minimum' : r.overridden ? 'zmieniona ręcznie' : r.status === 'anchor' ? 'najgłębszy rabat' : r.status === 'sale' ? 'wyprzedaż' : 'ok']) : [] };
  }

  // ── tryb sprawdzania zapisu (bramka weryfikacji formatu cen poziomów) ────────
  function gateBar() {
    const g = gate();
    if (g.levelsVerified) return null;
    const admin = isAdminNow(), onTest = String(id) === g.testProductId;
    const confirmBtn = el('button', { type: 'button', class: 'secondary', id: 'cwGateOk', write: 'produkty', title: 'Potwierdza, że ceny zapisane na produkcie testowym zgadzają się w Selly — odblokowuje zapis cen dla wszystkich produktów',
      onclick: () => confirmDialog({ id: 'cwGateDlg', title: 'Potwierdzić, że ceny w Selly się zgadzają?', write: 'produkty', confirmLabel: 'Potwierdzam — odblokuj zapis cen',
        body: 'Potwierdzasz, że po zapisie na produkcie testowym (ID ' + g.testProductId + ') cena sklepowa i ceny poziomów 1–3 w Selly są takie jak w tabeli. Od tej chwili zapis cen będzie dostępny dla wszystkich produktów i osób z prawem zmian w Produktach.',
        onConfirm: async () => { await api('price:verifySet', { verified: true, confirm: true, opId: newOp() }); flash('', 'Potwierdzono — zapis cen odblokowany'); await load(true); } }) }, 'Ceny w Selly się zgadzają — odblokuj zapis');
    return el('div', { class: 'notice info cw-gate', id: 'cwGate' },
      el('p', null, el('strong', null, 'Zapis cen jest w trybie sprawdzania. '), 'Pierwszy zapis zrób na ',
        onTest ? el('strong', null, 'tym produkcie testowym') : el('a', { href: '#/produkty/' + encodeURIComponent(g.testProductId) + '?tab=ceny', title: 'Otwiera kartę produktu testowego na zakładce „Ceny”' }, 'produkcie testowym (ID ' + g.testProductId + ')'),
        ' i potwierdź, że ceny w Selly się zgadzają. Podgląd, kalkulacja i „Zapisz kalkulację” działają normalnie.'),
      admin ? el('div', { class: 'cw-opts' }, confirmBtn) : el('p', { class: 'muted small' }, 'Zapis na produkcie testowym i potwierdzenie wykonuje administrator panelu.'));
  }

  // ── całość ──────────────────────────────────────────────────────────────────
  const live = {};   // węzły odświeżane bez przebudowy pól wejściowych (fokus zostaje w polu)
  function renderLive() {
    if (!alive || !S.data) return;
    const l = list();
    live.sums.replaceChildren(...[summary()].filter(Boolean));
    live.matrix.replaceChildren(matrix());
    live.issues.replaceChildren(issues());
    live.sel.replaceChildren(selection());
    live.result.replaceChildren(...[resultBox(), S.notice ? el('div', { class: 'notice info', id: 'cwNotice' }, S.notice) : null].filter(Boolean));
    live.steps.replaceChildren(breakdown());
    live.amounts.replaceChildren(...[amountsPanel()].filter(Boolean));
    live.plan.replaceChildren(sellyPlan());
    live.hint.hidden = !!l;
    const why = !l ? 'Podaj koszt zakupu i liczbę, żeby policzyć cennik' : gateBlocks() ? 'Zapis cen jest w trybie sprawdzania — do potwierdzenia przez administratora ceny można zapisać tylko na produkcie testowym (ID ' + gate().testProductId + '). Kalkulację zapiszesz przyciskiem obok.' : !S.data.live ? 'Selly chwilowo nie odpowiada — ceny pokazane z kopii panelu; odśwież widok, żeby zapisać' : S.data.product.vatBp === null ? 'Produkt nie ma w Selly poprawnej stawki VAT — ustaw ją w polach produktu poniżej' : '';
    live.save.disabled = !!why || !canSave(); live.save.title = why || 'Pokazuje różnice między cenami w Selly a kalkulacją i po potwierdzeniu zapisuje ceny 1 szt. dla wybranego typu miesiąca';
    live.keep.disabled = !l || !handle.dirty(); live.keep.title = !l ? 'Najpierw podaj koszt zakupu i liczbę' : handle.dirty() ? 'Zapisuje koszt, liczbę i ręczne zmiany w panelu (wspólne dla zespołu) — bez zmiany cen w Selly' : 'Kalkulacja jest zapisana';
    live.dirty.textContent = l && handle.dirty() ? 'kalkulacja niezapisana' : '';
    live.resetAll.hidden = !(l && (Object.keys(S.overrides.rows).length || l.baseOverridden || l.sale.baseOverridden || l.flex.lowRaised || l.flex.saleLowRaised));
    for (const [k, node] of Object.entries(live.err)) {
      const { c, q, m } = parsed(), v = { cost: c, qty: q, max: m }[k], raw = S[k].trim();
      node.textContent = raw === '' ? '' : !v || !v.ok ? (v && v.error === 'tooManyDecimals' ? 'Najwyżej 2 miejsca po przecinku.' : 'Podaj liczbę' + (k === 'qty' ? ' całkowitą.' : ', np. 12,50.')) : v.value <= 0n ? 'Musi być większe od zera.' : '';
    }
  }
  function render() {
    if (!alive || !S.data) return;
    const d = S.data, cfg = d.config;
    const monthSeg = segmented({ id: 'cwMonth', label: 'Typ miesiąca', cls: 'wrap', value: S.month, key: 'month',
      options: P.monthIds(cfg).map(m => [m, PS.monthLabel(cfg, m) + (m === d.month ? ' ●' : ''), m === d.month ? 'Bieżący typ miesiąca wg kalendarza w ustawieniach — ceny tego typu powinny być teraz w Selly' : 'Pokaż ceny dla tego typu miesiąca (zapis do Selly też będzie go dotyczył)']),
      onChange: v => { S.month = v; S.sel = ''; S.editing = ''; monthSeg.set(v); note(); renderLive(); } });
    const grossSeg = segmented({ id: 'cwGross', label: 'Ceny netto albo brutto', value: S.gross ? 'g' : 'n', key: 'gross',
      options: [['g', 'brutto', 'Ceny z VAT ' + (d.product.vatBp === null ? '' : pct(R.fromBp(d.product.vatBp))) + ' — tak jak w sklepie i w polach Selly'], ['n', 'netto', 'Ceny bez VAT — podstawa wyliczeń kalkulatora']],
      onChange: v => { S.gross = v === 'g'; grossSeg.set(v); S.editing = ''; renderLive(); } });
    const monthNote = el('p', { class: 'cw-note', id: 'cwMonthNote' });
    const note = () => monthNote.replaceChildren('Selly przechowuje jedną, aktualną cenę produktu. Zapis dotyczy typu miesiąca: ', el('strong', null, PS.monthLabel(cfg, S.month)),
      S.month === d.month ? ' (bieżący wg kalendarza).' : ' — uwaga, bieżący wg kalendarza to „' + PS.monthLabel(cfg, d.month) + '”.');
    note();
    const fld = (k, label, tip, ph, mode) => {
      const err = el('span', { class: 'cw-in-err', role: 'alert' });
      live.err[k] = err;
      const inp = el('input', { type: 'text', inputmode: mode, id: 'cwIn_' + k, value: S[k], placeholder: ph, autocomplete: 'off', oninput: () => setInput(k, inp.value),
        onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); const b = root.querySelector('[data-cell]'); if (b) b.focus(); } } });
      return el('label', { class: 'cw-in', title: tip }, el('span', { class: 'cw-in-l tip' }, label), inp, err);
    };
    live.err = {};
    live.sums = el('div'); live.matrix = el('div'); live.issues = el('div'); live.sel = el('div'); live.result = el('div'); live.steps = el('div'); live.amounts = el('div'); live.plan = el('div');
    live.hint = el('div', { class: 'notice info', id: 'cwHint' }, 'Podaj koszt zakupu i liczbę sztuk — policzymy ceny dla każdego rodzaju klienta i pakietu tak, żeby żadna (poza wyprzedażą) nie spadła poniżej minimalnego zysku. Na razie widzisz ceny, które produkt ma teraz w Selly.');
    live.save = el('button', { type: 'button', class: 'primary', id: 'cwSave', write: 'produkty', onclick: openSave }, 'Zapisz ceny w Selly…');
    live.keep = el('button', { type: 'button', class: 'secondary', id: 'cwKeep', write: 'produkty', onclick: saveInputs }, 'Zapisz kalkulację');
    live.dirty = el('span', { class: 'muted small', id: 'cwDirty', role: 'status' });
    live.resetAll = el('button', { type: 'button', class: 'secondary small', id: 'cwResetAll', title: 'Usuwa wszystkie ręczne zmiany cen i przesunięcia — wraca cennik wyliczony z kosztu i ustawień', onclick: resetAll }, 'Przywróć wyliczone ceny');
    const settingsHost = el('div', { id: 'cwSettings' });
    let settingsLoaded = false;
    const settings = el('details', { class: 'fp-sec fold cw-fold', id: 'cwSettingsFold', ontoggle: () => {
      if (!settings.open || settingsLoaded) return;
      settingsLoaded = true;
      settingsHost.replaceChildren(loadingBox('Wczytuję ustawienia…'));
      import('./cenyUstawienia.js?v=c9d4379').then(m => { if (alive) settingsHost.replaceChildren(m.settingsPanel({ config: d.config, mapping: d.mapping, version: d.version, isDefault: d.isDefault, onSaved: () => { S.notice = 'Zapisano ustawienia kalkulatora — ceny przeliczone wg nowych ustawień.'; dropManual('zmiana ustawień'); load(true); } })); })
        .catch(() => { settingsLoaded = false; settingsHost.replaceChildren(el('div', { class: 'notice error' }, 'Nie udało się wczytać ustawień — zwiń i rozwiń tę sekcję, żeby spróbować ponownie.')); });
    } }, el('summary', { title: 'Koszty obsługi, minimalny zysk, pakiety, rodzaje klientów i ich pola w Selly, typy miesięcy, kalendarz — wspólne dla całego zespołu i wszystkich produktów' }, 'Ustawienia kalkulatora (wspólne dla zespołu)'), settingsHost);

    root.replaceChildren(
      el('div', { class: 'cw-head' }, el('div', null, el('h3', { class: 'cw-title' }, 'Kto ile płaci'),
        el('p', { class: 'cw-sub' }, 'Cena za sztukę dla każdego rodzaju klienta i pakietu. ', el('span', { class: 'cw-where tip', title: 'W Selly te ceny są w formularzu produktu w dwóch miejscach: „Pola obowiązkowe” (cena brutto) i „Sprzedaż hurtowa” (ceny poziomów 1–3); rabaty ilościowe — osobny ekran „Sprzedaż hurtowa” (grupy rabatowe).' }, 'w Selly: Pola obowiązkowe + Sprzedaż hurtowa'))),
        el('span', { class: 'spacer' }), grossSeg),
      gateBar(),
      d.live ? null : el('div', { class: 'notice warn', id: 'cwStale' }, 'Selly chwilowo nie odpowiada — ceny „w Selly” pochodzą z kopii panelu i mogą być nieaktualne. Zapis będzie możliwy po odświeżeniu widoku.'),
      d.product.vatBp === null ? el('div', { class: 'notice warn', id: 'cwNoVat' }, 'Produkt nie ma w Selly poprawnej stawki VAT — ceny brutto liczę stawką domyślną z ustawień (' + pct(R.fromBp(cfg.vatBp)) + '), a zapis do Selly jest wyłączony, dopóki nie ustawisz VAT produktu.') : null,
      d.product.hasVariants ? el('div', { class: 'notice info', id: 'cwVariants' }, 'Produkt ma warianty — warianty mogą mieć własne ceny (zakładka „Warianty”); kalkulator zmienia tylko ceny produktu.') : null,
      el('div', { class: 'cw-inputs' },
        fld('cost', 'Koszt zakupu netto za szt. (zł)', 'Ile płacisz dostawcy za jedną sztukę, bez VAT.' + (d.product.purchaseGr && !(d.stored && d.stored.inputs) ? ' Podpowiedź pochodzi z „Ceny zakupu” produktu w Selly — sprawdź ją.' : ''), 'np. 10,00', 'decimal'),
        fld('qty', 'Liczba kupionych sztuk', 'Wielkość partii, którą kupuje sklep — stałe koszty obsługi dzielą się na tyle sztuk, a pakiety większe niż ta liczba są pomijane.', 'np. 1000', 'numeric'),
        fld('max', 'Cena maksymalna netto (opcjonalnie)', 'Najwyższa cena netto za sztukę, jakiej nie chcesz przekroczyć. Niczego nie zmienia — ceny powyżej są tylko oznaczane (z „elastycznym cennikiem” rabaty są ściskane pod tę cenę).', 'bez limitu', 'decimal')),
      live.hint, live.sums,
      el('div', { class: 'cw-monthbar' }, el('span', { class: 'cw-in-l' }, 'Typ miesiąca'), monthSeg), monthNote,
      live.matrix, live.sel, live.result, live.issues,
      el('div', { class: 'cw-actions', id: 'cwActions' }, live.dirty, el('span', { class: 'spacer' }), live.resetAll,
        downloadMenuButton('cwExport', exportTable, '', false, { cls: 'secondary', label: 'Pobierz', title: 'Cały cennik (wszystkie pakiety, rodzaje klientów i typy miesięcy) jako plik Excel albo CSV' }),
        live.keep, live.save),
      live.plan,
      el('details', { class: 'fp-sec fold cw-fold', id: 'cwEditFold' }, el('summary', { title: 'Jak działa ręczna zmiana ceny i elastyczny cennik' }, 'Edycja cen i nadpisania'),
        el('div', { class: 'cw-opts' },
          toggleSwitch({ id: 'cwIndividual', label: 'Edytuj indywidualnie', checked: S.individual, tip: 'Wyłączone (domyślnie): zmiana jednej ceny przesuwa cały cennik tak, żeby wpisana cena się zgadzała, a rabaty zostały bez zmian. Włączone: zmienia się tylko ta jedna cena (nadpisanie, oznaczone ✎).', onChange: v => { S.individual = v; renderLive(); } }),
          toggleSwitch({ id: 'cwFlexible', label: 'Elastyczny cennik', checked: S.flexible, tip: 'Gdy pełne rabaty nie mieszczą się pod ceną maksymalną, ceny są rozkładane równomiernie między ceną minimalną a maksymalną (rabaty się zmniejszają, minimalny zysk zostaje).', onChange: v => { S.flexible = v; dropManual('zmiana trybu cennika'); recalc(); renderLive(); } })),
        el('p', { class: 'muted small' }, 'Zmiana ceny: dwuklik albo Enter na cenie w tabeli (strzałki przechodzą między cenami, Esc anuluje, Delete usuwa nadpisanie). W widoku brutto wpisujesz cenę brutto. Zmiana kosztu, liczby albo ustawień usuwa ręczne zmiany — odnosiłyby się do nieaktualnych wyliczeń.')),
      live.amounts,
      el('details', { class: 'fp-sec fold cw-fold', id: 'cwStepsFold' }, el('summary', { title: 'Wyliczenie wybranej ceny krok po kroku: od kosztu zakupu do ceny brutto' }, 'Skąd ta cena?'), live.steps),
      settings);
    renderLive();
  }

  load(false);
  return handle;
}
