// Kalkulator cen — krok 3 „Cennik” i krok „Szczegóły”: macierz pakiet × rodzaj klienta (PriceMatrix oryginału) z edycją w komórce, przeciąganiem
// prawym przyciskiem i klawiaturą, macierz rabatów kwotowych (AmountMatrix), tabela wszystkich kombinacji (PriceTable), edytowalna cena
// (EditablePrice) i panel „Skąd ta cena?” z edytorem ceny za sztukę / za pakiet (Breakdown + PriceEditor). Sam widok: stan i zapisy ma cenyWidok.js
// (obiekt V: S — stan, list(), rowOf(), cfg(), data(), act — zmiany, constrain, scrub, selly(row)). Treść tylko przez el() / textContent.
import { PRICE as P, PRICE_SELLY as PS } from '../lib/priceCore.js?v=8393ab54';
import { T } from './cenyTeksty.js?v=8393ab54';
import { el, segmented, toggleSwitch, sortMark } from '../core/ui.js?v=8393ab54';
import { startScrub, nudged, scrubStep, scrubField } from './cenyScrub.js?v=8393ab54';
import { R, zl, num, zlRat, pct, bpPct, amountOff, moneyOff, pctOff, scrubMoney, t, stepLabel, paramText, parseError, monthLabel, customerLabel, qtyLabel, badge, STATUS_TIP, markNode, marksLegend } from './cenyFormat.js?v=8393ab54';

const STATUSES = ['anchor', 'sale', 'override', 'error'];
const PACK_TIP = 'Selly nie przechowuje cen pakietów przy produkcie — rabat ilościowy daje grupa rabatowa. Ten próg zostaje w kalkulacji: jest wyłączony w sekcji „Rabaty za ilość” albo zapis grup czeka na sprawdzenie przez administratora.';
const PACK_TIP_ON = 'Ten próg trafia do Selly jako próg grupy rabatowej produktu (sekcja „Rabaty za ilość”): od tej liczby sztuk klient płaci tę cenę za sztukę.';
const SALE_ANCHOR_TIP = 'Kotwica wyprzedaży: najgłębsza kombinacja pakiet × klient — ma dokładnie minimum wyprzedaży, pozostałe ceny wyprzedażowe są od niej wyższe wg rabatów';
/** Wyprzedaż liczy się od kosztu, nie od ceny bazowej — objaśnienie nad tabelą (jak „Minimum wyprzedaży” w ustawieniach oryginału). */
function saleInfo(list, cfg) {
  const fee = cfg.fees.percentBp > 0;
  return el('div', { class: 'cw-sale-note', id: 'cwSaleInfo' },
    el('strong', null, 'Wyprzedaż — ceny liczone od kosztu, nie rabat od ceny detalicznej. '),
    'Minimum wyprzedaży: ', el('strong', null, zlRat(list.sale.cost) + ' netto'), ' = koszt jednostkowy ' + zlRat(list.unitCost) + ' × ', tipSpanC(bpPct(cfg.sale.factorBp), 'Ustawienia → Wyprzedaż → „Minimum wyprzedaży”: % kosztu jednostkowego (100 % = sprzedaż po koszcie), netto; VAT doliczany'),
    fee ? ' (z doliczoną prowizją ' + bpPct(cfg.fees.percentBp) + ')' : '', '. 100 % = sprzedaż po koszcie. ',
    'Najgłębsza kombinacja (◆ kotwica wyprzedaży) ma dokładnie to minimum, pozostałe są od niej wyższe wg rabatów pakietów i klientów.');
}
const tipSpanC = (text, title) => el('span', { class: 'tip', title }, text);
const moneyErr = v => (!v.ok ? parseError(v) : v.value <= 0n ? T.issues.costNonPositive : '');

/** „o 4,51 zł (20,00 %) taniej niż cena bazowa 22,57 zł” — jak cena detaliczna miesiąca ma się do ceny bazowej. */
export function retailRelation(list, retail) {
  if (retail.belowTop === 0n) return T.matrix.relationEqual;
  const above = retail.belowTop < 0n;
  return t(above ? 'matrix.relationAbove' : 'matrix.relationBelow', { amount: zl(above ? -retail.belowTop : retail.belowTop), pct: pct(above ? R.rat(-retail.belowTopPct.n, retail.belowTopPct.d) : retail.belowTopPct), top: zl(list.topPrice) });
}

/**
 * Cena, która po kliknięciu zamienia się w pole (Enter / wyjście z pola = zastosuj, Esc = anuluj); prawy przycisk + przeciągnięcie zmienia ją płynnie.
 * o: { id, value, overridden, onCommit(value | undefined, note?), constrain?(v) → { value, note? }, scrub?: { begin, set(v, start), cancel, end, mode(start) }, note?, strong? }
 */
/** Otwarte pole ceny / liczby sztuk: przeciąganie prawym przyciskiem zmienia wpisaną wartość (zapis jak zwykle: Enter albo wyjście z pola = jeden krok cofania). */
const scrubPrice = inp => scrubField(inp, { parse: x => { const r = P.parseMoney(x); return r.ok ? r.value : null; }, format: v => P.formatMoneyInput(v, 'pl'), min: 1n, onValue: v => { inp.value = P.formatMoneyInput(v, 'pl'); } });
const scrubQty = inp => scrubField(inp, { parse: x => { const r = P.parseInteger(x); return r.ok ? r.value : null; }, format: v => String(v), min: 2n, onValue: v => { inp.value = String(v); } });
export function editablePrice(o) {
  const box = el('span', { class: 'cw-ep', id: o.id });
  const show = () => {
    const val = el('button', { type: 'button', class: 'cw-ep-v' + (o.strong ? ' cw-ep-strong' : ''), id: o.id + 'V', title: T.scrub.priceHint, onclick: ev => { ev.stopPropagation(); edit(); },
      onmousedown: ev => {
        const from = o.value, step = scrubStep(from), wasOver = o.overridden;
        const at = steps => { const w = nudged(from, steps, step, 1n); return o.constrain ? o.constrain(w).value : w; };
        let last = from;
        if (startScrub(ev, {
          onSteps: (steps, start) => { const next = at(steps); if (next === last) return; last = next; if (o.scrub) o.scrub.set(next, start); else o.onCommit(next); },
          onCancel: () => (o.scrub ? o.scrub.cancel() : o.onCommit(wasOver ? from : undefined)),
          onEnd: () => o.scrub && o.scrub.end && o.scrub.end(),
          label: (steps, start) => [scrubMoney(at(steps), from), o.scrub ? o.scrub.mode(start) : '', T.scrub.esc].filter(Boolean).join(' · '),
        }) && o.scrub) o.scrub.begin();
      } }, num(o.value));
    box.replaceChildren(val,
      el('button', { type: 'button', class: 'ghost small cw-ico', id: o.id + 'Pen', title: T.edit.edit, 'aria-label': T.edit.edit, onclick: ev => { ev.stopPropagation(); edit(); } }, '✎'),
      o.overridden ? el('button', { type: 'button', class: 'ghost small cw-ico', id: o.id + 'Reset', title: T.edit.reset, 'aria-label': T.edit.reset, onclick: ev => { ev.stopPropagation(); o.onCommit(undefined); } }, '↺') : null,
      o.note ? el('span', { class: 'cw-ep-note', id: o.id + 'Note' }, o.note) : null);
  };
  const edit = () => {
    let done = false;
    const err = el('span', { class: 'cw-in-err', role: 'alert' });
    const inp = el('input', { type: 'text', inputmode: 'decimal', class: 'cw-edit', id: o.id + 'In', value: P.formatMoneyInput(o.value, 'pl'), 'aria-label': T.edit.netUnit, onclick: ev => ev.stopPropagation(),
      onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); commit(); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); done = true; show(); const b = box.querySelector('.cw-ep-v'); if (b) b.focus(); } },
      onblur: () => { if (!done) commit(true); } });
    const commit = quiet => {
      const v = P.parseMoney(inp.value), e = moneyErr(v);
      if (e) { if (quiet) { done = true; show(); } else err.textContent = e; return; }
      const c = o.constrain ? o.constrain(v.value) : null, next = c ? c.value : v.value;
      done = true;
      if (next !== o.value) o.onCommit(next, c && c.value !== v.value ? c.note : ''); else show();
    };
    scrubPrice(inp);
    box.replaceChildren(inp, err);
    inp.focus(); inp.select();
  };
  show();
  return box;
}

// ─── Macierz cen (pakiet × rodzaj klienta dla jednego typu miesiąca) ─────────
/** Tekst komórki w wybranym widoku: [linia główna, linia pomocnicza]; pkg = wartość całego pakietu. */
function cellText(V, row, implicit, retail, retailKey) {
  const S = V.S, pkg = v => (implicit ? null : v);
  if (S.view === 'price' || row.key === retailKey) {
    const net = { unit: num(row.netUnit), pkg: pkg(num(row.netTotal)) }, gross = { unit: num(row.grossUnit), pkg: pkg(num(row.grossTotal)) };
    if (S.view !== 'price') return [S.gross ? gross : net, { unit: T.matrix.retailRef }];
    return S.gross ? [gross, { label: T.summary.net, ...net }] : [net, { label: T.summary.gross, ...gross }];
  }
  const d = P.retailDiscount(retail, row.netUnit, row.grossUnit);
  const net = { unit: amountOff(d.net), pkg: pkg(amountOff(d.net * row.qty)) };
  if (S.view === 'percent') return [{ unit: pctOff(d.pct) }, { label: T.summary.net, ...net }];
  return [net, { label: T.summary.gross, unit: amountOff(d.gross), tail: pctOff(d.pct) }];
}
const linePart = l => [l.pkg ? [el('span', { class: 'cw-pkg-sep' }, ' / '), el('span', { class: 'cw-pkg' }, l.pkg)] : null, l.tail ? ' · ' + l.tail : null];

function rowScrub(V, row) {
  return ev => {
    const from = row.netUnit, step = scrubStep(from);
    let last = from;
    if (startScrub(ev, {
      onSteps: (steps, start) => { const next = nudged(from, steps, step, 1n); if (next !== last) V.scrub.set(row.key, (last = next), start.ctrl); },
      onCancel: V.scrub.cancel, onEnd: V.scrub.end,
      label: (steps, start) => [scrubMoney(nudged(from, steps, step, 1n), from), t(start.ctrl ? 'scrub.one' : 'scrub.all'), T.scrub.esc].join(' · '),
    })) V.scrub.begin();
  };
}

/** Nagłówek wiersza pakietu w macierzy: liczba sztuk (klik → pole do zmiany) i „×” (usuń pakiet). Operacje: V.act.pkg* (cenyWidok.js pkgOps —
 *  te same co edytor „Rabaty za ilość”, zmieniają pakiety własne produktu). */
function packHead(V, qty) {
  const S = V.S;
  if (!V.act.pkgEdit) return el('span', { class: 'cw-tier' }, qtyLabel(BigInt(qty)));
  if (S.pkgEdit === qty) {
    const inp = el('input', { type: 'text', inputmode: 'numeric', class: 'cw-pk-in', id: 'cwPkQ_' + qty, value: String(qty), 'aria-label': 'Liczba sztuk pakietu (było ' + qty + ')',
      title: 'Od ilu sztuk działa ten pakiet — Enter zapisuje, Esc anuluje',
      onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); V.act.pkgQty(qty, inp.value); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); V.act.pkgEditCancel(qty); } },
      onblur: () => V.act.pkgQty(qty, inp.value) });
    scrubQty(inp);
    return el('span', { class: 'cw-pk-ed' }, el('span', { class: 'cw-pk-od' }, 'od'), inp, el('span', { class: 'cw-pk-od' }, 'szt.'));
  }
  return el('span', { class: 'cw-pk' },
    el('button', { type: 'button', class: 'cw-tier cw-pk-q', id: 'cwPkQb_' + qty, title: 'Zmień liczbę sztuk tego pakietu (pakiety własne produktu — jak w „Rabaty za ilość”)', 'aria-label': 'Zmień pakiet ' + qtyLabel(BigInt(qty)),
      onclick: () => V.act.pkgEdit(qty) }, qtyLabel(BigInt(qty))),
    el('button', { type: 'button', class: 'ghost small cw-pk-x', id: 'cwPkDel_' + qty, title: 'Usuń pakiet „od ' + qty + ' szt.” z kalkulacji tego produktu (można cofnąć; w Selly zmieni się dopiero po zapisie)', 'aria-label': 'Usuń pakiet od ' + qty + ' szt.',
      onclick: () => V.act.pkgDel(qty) }, '×'));
}
/** Pod macierzą: „+ Dodaj pakiet”, „Cofnij” po usunięciu pakietu i komunikat walidacji pakietów. */
function packBar(V, list) {
  const S = V.S, n = list.tiers.filter(x => !x.implicit).length, full = n >= (V.maxPacks || 20);
  return el('div', { class: 'cw-opts cw-pk-bar', id: 'cwMxPkgBar' },
    el('button', { type: 'button', class: 'secondary small', id: 'cwMxPkgAdd', disabled: full ? true : null,
      title: full ? 'Najwyżej ' + (V.maxPacks || 20) + ' pakietów — usuń któryś, żeby dodać nowy' : 'Dodaje pakiet o 2× większej liczbie sztuk niż ostatni (rabat o 1 punkt procentowy większy); liczbę sztuk zmienisz klikając ją w kolumnie „Pakiet”',
      onclick: () => V.act.pkgAdd() }, '+ Dodaj pakiet'),
    S.pkgUndo ? el('span', { class: 'cw-hint', id: 'cwMxPkgUndo', role: 'status' }, 'Usunięto pakiet „od ' + S.pkgUndo.qty + ' szt.” ',
      el('button', { type: 'button', class: 'ghost small', id: 'cwMxPkgUndoB', title: 'Przywraca usunięty pakiet (to samo co Ctrl+Z)', onclick: () => V.act.pkgUndo() }, 'Cofnij')) : null,
    S.pkgNote ? el('p', { class: 'notice warn cw-small', id: 'cwMxPkgNote', role: 'alert' }, S.pkgNote) : null);
}
export function priceMatrix(V) {
  const S = V.S, list = V.list(), cfg = V.cfg(), d = V.data(), mapping = d.mapping;
  const byKey = new Map(list.rows.map(r => [r.key, r]));
  const retail = P.monthRetail(list, cfg, S.month), retailKey = P.rowKey(1n, cfg.customers[0].id, S.month), isSale = S.month === P.SALE;
  const custs = V.custs();
  const inSelly = custs.filter(c => mapping.customers[c.id]).map(c => c.label.pl), offSelly = custs.filter(c => !mapping.customers[c.id]).map(c => c.label.pl);
  const monthSeg = segmented({ id: 'cwMonth', label: 'Typ miesiąca', cls: 'wrap', value: S.month, key: 'month',
    options: PS.shownMonthIds(cfg).map(m => [m, [m === P.SALE ? el('span', { class: 'cw-sale-dot', 'aria-hidden': 'true' }) : null, monthLabel(cfg, m) + (m === d.month ? ' • ' + T.months.current : '')], (m === d.month ? 'Bieżący typ miesiąca wg kalendarza w ustawieniach — ceny tego typu powinny być teraz w Selly' : 'Pokaż ceny dla tego typu miesiąca (zapis do Selly też będzie go dotyczył)') + (m === P.SALE && PS.saleStartText(cfg.calendar, mapping.saleDay) ? ' · ' + PS.saleStartText(cfg.calendar, mapping.saleDay) + ' (ustawienie „Wyprzedaż od dnia”)' : '')]),
    onChange: v => V.act.setMonth(v) });
  const hint = S.view === 'amount' ? T.matrix.cellHintAmount : S.view === 'percent' ? T.matrix.cellHintPercent
    : S.gross ? 'W komórce: brutto za szt. / za cały pakiet, pod spodem netto za szt. / za pakiet.' : T.matrix.cellHint;

  const head = el('tr', null, el('th', { scope: 'col', class: 'cw-corner', title: 'Pakiet = liczba sztuk w jednym zamówieniu, od której obowiązuje cena' }, T.matrix.package),
    custs.map(c => {
      const f = mapping.customers[c.id];
      const offK = (mapping.off || []).includes(c.id);   // rodzaj wyłączony dla produktu (detaliczny zostaje w cenniku jako podstawa rabatów)
      const tip = offK ? 'Rodzaj klienta wyłączony dla tego produktu („Rodzaje klientów” nad cennikiem): cena jest liczona jako podstawa rabatów, ale kalkulator nie zapisuje ceny sklepowej w Selly.' : f ? 'Cena 1 szt. dla tego rodzaju klienta trafia w Selly do pola „' + V.fieldLabel(f) + '”.' : 'Selly ma cenę sklepową i 3 poziomy cenowe — ten rodzaj klienta nie ma swojego pola, więc zostaje w kalkulacji (i w eksporcie). Rabat takiego klienta ustawia się w karcie klienta w Selly (Poziom cen → Indywidualny rabat). Zmienisz to w Ustawieniach → Rodzaje klientów.';
      return el('th', { scope: 'col', title: tip }, el('span', { class: 'cw-cust' }, c.label.pl), el('span', { class: 'cw-where tip' + (f ? '' : ' cw-off') }, f ? '→ Selly: ' + (f === 'price' ? 'cena sklepowa' : 'poziom ' + f.slice(-1)) : offK ? 'wyłączony — bez zapisu' : 'tylko kalkulacja'));
    }));
  const body = list.tiers.map((tier, r) => { const lim = V.saleLimit ? V.saleLimit(Number(tier.qty)) : null; return el('tr', { class: lim && lim.off ? 'cw-nosale' : null },
    el('th', { scope: 'row', title: tier.implicit ? 'Cena pojedynczej sztuki — tę cenę zapisujemy w Selly' : 'Cena za sztukę przy zamówieniu co najmniej ' + tier.qty + ' szt. ' + PACK_TIP },
      tier.implicit ? el('span', { class: 'cw-tier' }, qtyLabel(tier.qty, tier.implicit)) : packHead(V, Number(tier.qty)),
      tier.implicit ? el('span', { class: 'cw-where tip', title: 'Ten wiersz trafia do Selly: cena 1 szt. dla rodzajów klientów z polem w Selly (bieżący typ miesiąca)' }, '→ Selly')
        : V.packInSelly && V.packInSelly(tier.qty) ? el('span', { class: 'cw-where tip', title: PACK_TIP_ON }, '→ Selly: grupa')
        : el('span', { class: 'cw-where cw-off tip', title: PACK_TIP }, 'tylko kalkulacja'),
      // ograniczenie sprzedaży w Selly (minimalna ilość / przyrost z karty produktu): wiersz zostaje, z oznaczeniem i wyjaśnieniem
      lim ? el('span', { class: 'cw-where cw-lim tip' + (lim.off ? ' cw-off' : ''), title: lim.tip }, lim.short) : null),
    custs.map((c, ci) => {
      const row = byKey.get(P.rowKey(tier.qty, c.id, S.month)), key = row.key;
      const saleAnchor = row.status === 'sale' && R.cmp(row.multiplier, list.sale.deepMultiplier) === 0;
      const cls = ['cw-cell', 'cw-st-' + row.status, saleAnchor ? 'cw-sale-anchor' : '', row.aboveMax ? 'cw-max' : '', row.overridden ? 'cw-over' : '', S.sel === key ? 'cw-sel' : ''].filter(Boolean).join(' ');
      if (S.editing === key) {
        const inp = el('input', { type: 'text', inputmode: 'decimal', id: 'cwEdit', class: 'cw-edit', value: P.formatMoneyInput(S.gross ? row.grossUnit : row.netUnit, 'pl'), 'aria-label': 'Nowa cena ' + (S.gross ? 'brutto' : 'netto') + ' za sztukę',
          onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); V.act.commitCell(key, inp.value); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); V.act.cancelCell(key); } },
          onblur: () => { if (S.editing === key) V.act.cancelCell(key, true); } });
        scrubPrice(inp);
        return el('td', { class: cls + ' cw-editing' }, inp, el('span', { class: 'cw-edit-unit' }, S.gross ? 'zł brutto / szt.' : 'zł netto / szt.'), el('span', { class: 'cw-in-err', id: 'cwEditErr', role: 'alert' }));
      }
      const [main, second] = cellText(V, row, tier.implicit, retail, retailKey);
      const sy = tier.implicit ? V.selly(row) : V.packSelly ? V.packSelly(row) : null;
      const tip = [qtyLabel(tier.qty, tier.implicit) + ' · ' + c.label.pl + ' · ' + monthLabel(cfg, S.month), zl(row.netUnit) + ' netto · ' + zl(row.grossUnit) + ' brutto za szt.', 'Zysk na sztuce: ' + zlRat(row.profitUnit),
        row.status !== 'ok' ? STATUS_TIP[row.status] : '', saleAnchor ? SALE_ANCHOR_TIP : '', row.aboveMax ? 'Powyżej ceny maksymalnej' : '', 'Klik — wyliczenie i zmiana ceny · Enter / F2 — wpisz cenę · prawy przycisk + przeciągnięcie — przesuń ceny'].filter(Boolean).join('\n');
      return el('td', { class: cls },
        el('button', { type: 'button', class: 'cw-btn', 'data-cell': key, 'data-r': r, 'data-c': ci, 'data-status': row.status, 'data-above-max': row.aboveMax ? '1' : null, title: tip,
          'aria-label': qtyLabel(tier.qty, tier.implicit) + ', ' + c.label.pl + ': ' + zl(S.gross ? row.grossUnit : row.netUnit) + (S.gross ? ' brutto' : ' netto'),
          onclick: () => V.act.select(key), ondblclick: () => V.act.startCell(key), onkeydown: ev => cellKeys(V, ev, r, ci, row), onmousedown: rowScrub(V, row) },
        el('span', { class: 'cw-l1' }, saleAnchor ? el('span', { class: 'cw-sa', 'aria-hidden': 'true' }, '◆ ') : null, row.aboveMax ? el('span', { class: 'cw-up', 'aria-hidden': 'true' }, '▲ ') : null, el('span', { class: 'cw-price' }, main.unit), linePart(main)),
        el('span', { class: 'cw-l2' }, second.label ? second.label + ' ' : null, second.unit, linePart(second))),
        sy ? markNode(sy, V.fieldLabel(sy.field)) : null);
    })); });
  return el('div', { class: 'cw-mx' },
    el('div', { class: 'cw-mx-bar' }, el('div', { class: 'cw-scroll' }, monthSeg)),
    S.view !== 'price' ? el('p', { class: 'cw-retail', id: 'cwRetail' }, t('matrix.retailInfo', { month: monthLabel(cfg, S.month), customer: cfg.customers[0].label.pl, net: zl(retail.net), gross: zl(retail.gross), relation: retailRelation(list, retail) })) : null,
    isSale ? saleInfo(list, cfg) : null,
    el('div', { class: 'cw-scroll cw-mx-scroll', id: 'cwMxScroll', tabindex: '-1' }, el('table', { class: 'cw-matrix', id: 'cwMatrix' }, el('thead', null, head), el('tbody', null, body))),
    custs.length > 1 ? el('p', { class: 'cw-hint cw-swipe', id: 'cwSwipe', 'aria-hidden': 'true' }, '← przesuń tabelę w bok, żeby zobaczyć: ' + custs.slice(1).map(c => c.label.pl).join(', ') + ' →') : null,
    V.act.pkgAdd ? packBar(V, list) : null,
    S.cellNote ? el('div', { class: 'notice warn cw-small', id: 'cwCellNote', role: 'status' }, S.cellNote) : null,
    // Jedna zwijana legenda: znaczki „w Selly”, kolory komórek, co jest w komórce, co trafia do Selly i obsługa (mysz / klawiatura)
    el('details', { class: 'cw-acc cw-legend-box', id: 'cwLegend', open: S.legendOpen ? true : null, ontoggle: ev => { S.legendOpen = ev.target.open; } },
      el('summary', { id: 'cwLegendS', title: 'Objaśnienie znaczków pod cenami (✓ w Selly, ✓ ustawi panel, Selly zmieni, różni się, brak w Selly), kolorów komórek i obsługi tabeli' },
        el('span', { class: 'cw-acc-t' }, 'Co oznaczają znaczki?'), el('span', { class: 'cw-acc-s' }, 'znaczki pod cenami · kolory komórek · obsługa tabeli')),
      el('div', { class: 'cw-acc-b' },
        el('p', { class: 'cw-hint' }, el('strong', null, 'Znaczek pod ceną'), ' mówi, co jest (albo będzie) w Selly. Najedź na znaczek — podpowiedź poda kwoty i daty.'),
        marksLegend(),
        el('div', { class: 'cw-legend' }, el('span', { class: 'cw-hint' }, 'Kolory komórek:'),
          (isSale ? STATUSES.filter(s => s !== 'anchor') : STATUSES).map(s => badge(T.status[s], s, STATUS_TIP[s])),
          isSale ? badge('◆ kotwica wyprzedaży', 'sale-anchor', SALE_ANCHOR_TIP) : null,
          list.input.maxPriceGr !== undefined ? badge('▲ ' + T.status.aboveMax, 'max', 'Cena powyżej ceny maksymalnej z kroku 1') : null),
        el('p', { class: 'cw-hint', id: 'cwCellHint' }, hint),
        el('p', { class: 'cw-hint cw-phone-only' }, 'Na telefonie komórka pokazuje tylko cenę za sztukę — cenę całego pakietu zobaczysz po dotknięciu ceny („Skąd ta cena?” → „za pakiet”).'),
        el('p', { class: 'cw-hint', id: 'cwSellyScope' }, el('strong', null, 'Do Selly trafia: '), 'wiersz „1 szt.” w kolumnach ' + (inSelly.length ? inSelly.join(', ') : '— (żaden rodzaj klienta nie ma pola w Selly)') + ' — ceny typu miesiąca ',
          el('strong', null, monthLabel(cfg, S.month)), S.month === d.month ? ' (bieżący).' : ' (bieżący wg kalendarza: ' + monthLabel(cfg, d.month) + ').', ' Pakiety' + (offSelly.length ? ' i ' + offSelly.join(', ') : '') + ' zostają w kalkulacji.'),
        el('p', { class: 'cw-hint cw-legend-hint' }, T.matrix.clickHint + ' Klawiatura: strzałki, Enter / F2 — wpisz cenę, Delete — przywróć wyliczoną, Esc — zamknij.'))));
}
function cellKeys(V, ev, r, c, row) {
  const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Home: [0, -99], End: [0, 99] }[ev.key];
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (mv) {
    let n = V.root.querySelector('[data-r="' + (r + mv[0]) + '"][data-c="' + (c + mv[1]) + '"]');
    if (!n && Math.abs(mv[1]) > 1) { const all = V.root.querySelectorAll('[data-r="' + r + '"]'); n = all[mv[1] < 0 ? 0 : all.length - 1]; }
    if (n) { ev.preventDefault(); ev.stopPropagation(); n.focus(); }
  } else if (ev.key === 'Enter' || ev.key === 'F2') { ev.preventDefault(); ev.stopPropagation(); V.act.startCell(row.key); }
  else if (ev.key === 'Delete' && row.overridden) { ev.preventDefault(); V.act.editRow(row.key, undefined, true); }
  else if (ev.key === 'Escape' && V.S.sel) { ev.preventDefault(); ev.stopPropagation(); V.act.select(''); }
}

// ─── Rabaty kwotowe (tryb „kwotowe” w ustawieniach) ──────────────────────────
/** Faktyczna obniżka każdej komórki od ceny detalicznej miesiąca — tylko gdy elastyczny cennik ściska ceny. */
function actualAmounts(list, cfg) {
  const out = new Map();
  if (!list.flex.active && !list.flex.saleActive) return out;
  const net = new Map(list.rows.map(r => [r.key, r.netUnit])), first = cfg.customers[0].id;
  for (const [key, cell] of Object.entries(list.amounts.cells)) {
    const [qty, customer] = key.split('|');
    const per = PS.shownMonthIds(cfg).flatMap(m => { const a = net.get(P.rowKey(1n, first, m)), b = net.get(P.rowKey(BigInt(qty), customer, m)); return a === undefined || b === undefined ? [] : [[m, a - b]]; });
    if (per.some(([, v]) => v !== cell.gr)) out.set(key, per);
  }
  return out;
}
export function amountMatrix(V) {
  const S = V.S, list = V.list(), cfg = V.cfg(), am = list.amounts;
  if (!am) return null;
  const manual = Object.values(am.cells).filter(c => c.manual).length;
  const custs = V.custs(), warns = new Map(V.issues().filter(i => i.path && i.path.startsWith('amounts.')).map(i => [i.path, i]));
  const actual = actualAmounts(list, cfg);
  const cell = (tier, c) => {
    const k = P.amountKey(tier.qty, c.id), a = am.cells[k], w = warns.get('amounts.' + k), real = actual.get(k);
    const tip = [w ? P.issueText(w) : t('amounts.autoValue', { value: zl(a.auto) }), real ? T.amounts.actualTitle + ' ' + real.map(([m, v]) => monthLabel(cfg, m) + ' ' + zl(v)).join(' · ') : ''].filter(Boolean).join('\n');
    const inp = el('input', { type: 'text', inputmode: 'decimal', class: 'cw-amt', 'data-amount': k, value: P.formatMoneyInput(a.gr, 'pl'), title: tip, 'aria-label': t('amounts.cellLabel', { qty: qtyLabel(tier.qty, tier.implicit), customer: c.label.pl }),
      onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); } },
      onchange: () => { const v = P.parseMoney(inp.value); if (!v.ok) { inp.value = P.formatMoneyInput(a.gr, 'pl'); V.act.note('Nie zmieniono rabatu: ' + parseError(v).toLowerCase() + ' (np. 1,50).'); return; } V.act.setAmount(k, v.value === a.auto ? undefined : v.value); } });
    scrubField(inp, { parse: x => { const r = P.parseMoney(x); return r.ok ? r.value : null; }, format: v => P.formatMoneyInput(v, 'pl'), hintText: T.scrub.hint + ' Z Ctrl: rabaty wszystkich pakietów tego rodzaju klienta naraz.',
      group: { label: c.label.pl + ' — wszystkie pakiety',
        // „1 szt.” klienta detalicznego (podstawa, rabat 0) nie przesuwa się razem z pakietami
        members: () => list.tiers.map(x => P.amountKey(x.qty, c.id)).filter(x => x !== P.amountKey(1n, cfg.customers[0].id)).map(x => ({ key: x, input: V.root.querySelector('[data-amount="' + CSS.escape(x) + '"]'), value: am.cells[x].gr })).filter(x => x.input),
        onEnd: xs => V.act.setAmounts(Object.fromEntries(xs.map(x => { const key = x.input.dataset.amount; return [key, x.value === am.cells[key].auto ? undefined : x.value]; }))) } });
    let sub = null;
    if (real) {
      const reg = real.filter(([m]) => m !== P.SALE).map(([, v]) => v), sale = (real.find(([m]) => m === P.SALE) || [])[1];
      const lo = reg.reduce((x, y) => (y < x ? y : x), reg[0] || 0n), hi = reg.reduce((x, y) => (y > x ? y : x), reg[0] || 0n);
      const regText = !reg.length || reg.every(v => v === a.gr) ? '' : hi - lo <= 1n ? zl(reg[0]) : num(lo) + '–' + zl(hi);
      sub = el('span', { class: 'cw-amt-real' }, regText ? t('amounts.actual', { value: regText }) : null, regText && sale !== undefined && sale !== a.gr ? ' · ' : null, sale !== undefined && sale !== a.gr ? t('amounts.actualSale', { value: zl(sale) }) : null);
    }
    return el('td', { class: w ? 'cw-st-warn' : a.manual ? 'cw-st-override' : null }, inp, el('span', { class: 'cw-edit-unit' }, 'zł'), sub);
  };
  return el('div', { class: 'cw-amounts', id: 'cwAmounts' },
    el('div', { class: 'cw-amounts-h' },
      el('button', { type: 'button', class: 'ghost cw-fold-btn', id: 'cwAmountsToggle', 'aria-expanded': String(!!S.amountsOpen), title: 'Tabela rabatów w złotych (netto na sztuce) dla pakietu i rodzaju klienta — wspólna dla wszystkich typów miesięcy', onclick: () => V.act.toggleAmounts() },
        el('span', { 'aria-hidden': 'true' }, S.amountsOpen ? '▾ ' : '▸ '), T.amounts.title),
      badge(manual ? t('amounts.manual', { count: manual }) : T.amounts.generated, manual ? 'override' : '', manual ? 'Kwoty wpisane ręcznie' : 'Wszystkie kwoty wyliczone z rabatów % w ustawieniach'),
      warns.size ? badge(t('amounts.warnings', { count: warns.size }), 'warn', 'Kwoty, które odwracają kolejność rabatów — rozwiń i najedź na pole') : null,
      el('span', { class: 'spacer' }),
      manual ? el('button', { type: 'button', class: 'secondary small', id: 'cwAmtReset', title: 'Usuwa ręcznie wpisane kwoty — wracają wyliczone z ustawień', onclick: () => V.act.resetAmounts() }, T.amounts.regenerate) : null),
    S.amountsOpen ? el('div', null,
      el('p', { class: 'cw-hint' }, t('amounts.hint', { month: monthLabel(cfg, am.refMonth), retail: zl(am.refRetail) })),
      actual.size ? el('p', { class: 'cw-hint', id: 'cwAmountsActual' }, T.amounts.actualNote) : null,
      el('div', { class: 'cw-scroll' }, el('table', { class: 'cw-matrix cw-amt-t' },
        el('thead', null, el('tr', null, el('th', { title: T.matrix.package }, T.matrix.package), custs.map(c => el('th', { title: 'Rabat kwotowy dla rodzaju klienta: ' + c.label.pl }, c.label.pl)))),
        el('tbody', null, list.tiers.map(tier => el('tr', null, el('th', { scope: 'row', title: qtyLabel(tier.qty, tier.implicit) }, qtyLabel(tier.qty, tier.implicit)), custs.map(c => cell(tier, c)))))))) : null);
}

// ─── Szczegóły: wszystkie kombinacje (te same wiersze co eksport) ────────────
export const COLUMNS = [
  ['qty', r => R.rat(r.qty), r => String(r.qty)], ['customer', null, (r, cfg) => customerLabel(cfg, r.customerId)], ['month', null, (r, cfg) => monthLabel(cfg, r.month)],
  ['netUnit', r => R.rat(r.netUnit)], ['grossUnit', r => R.rat(r.grossUnit), r => num(r.grossUnit)], ['netTotal', r => R.rat(r.netTotal), r => num(r.netTotal)], ['grossTotal', r => R.rat(r.grossTotal), r => num(r.grossTotal)],
  ['feeUnit', r => r.feeUnit, r => zlRat(r.feeUnit)], ['profitUnit', r => r.profitUnit, r => zlRat(r.profitUnit)], ['profitTotal', r => r.profitTotal, r => zlRat(r.profitTotal)],
  ['profitPct', r => r.profitPct, r => pct(r.profitPct)], ['marginPct', r => r.marginPct, r => pct(r.marginPct)], ['nominalDiscount', r => r.nominalDiscount, r => pct(r.nominalDiscount)],
  ['effectiveDiscount', r => r.effectiveDiscount, r => pct(r.effectiveDiscount)], ['status', null, r => T.status[r.status]],
];
const COL_TIP = { qty: 'Pakiet: od ilu sztuk w zamówieniu obowiązuje cena', customer: 'Rodzaj klienta', month: 'Typ miesiąca', netUnit: 'Cena netto za sztukę — kliknij, żeby wpisać', grossUnit: 'Cena brutto za sztukę (VAT produktu)',
  netTotal: 'Cena netto za cały pakiet', grossTotal: 'Cena brutto za cały pakiet (VAT od sumy netto, jak na fakturze)', feeUnit: 'Prowizja od ceny sprzedaży na sztuce', profitUnit: 'Zysk na sztuce po kosztach i prowizji', profitTotal: 'Zysk na całym pakiecie',
  profitPct: T.columnTips.profitPct, marginPct: T.columnTips.marginPct, nominalDiscount: 'Rabat z ustawień (pakiet × klient × miesiąc)', effectiveDiscount: 'Rabat faktyczny względem najwyższej ceny — różni się przez zaokrąglenia, ręczne zmiany i elastyczny cennik', status: 'Status ceny: OK / kotwica / wyprzedaż / edytowana / poniżej minimum' };

export function priceTable(V) {
  const S = V.S, list = V.list(), cfg = V.cfg();
  const cols = COLUMNS.filter(c => c[0] !== 'feeUnit' || cfg.fees.percentBp > 0);
  const shown = new Set(PS.shownMonthIds(cfg)), all = V.rows().filter(r => shown.has(r.month));   // bez zastąpionej WYPRZEDAŻY od kosztu (jedna „Wyprzedaż”)
  let rows = all.filter(r => (!S.tblMonth || r.month === S.tblMonth) && (!S.tblCust || r.customerId === S.tblCust));
  if (S.tblSort) { const col = COLUMNS.find(c => c[0] === S.tblSort.col), dir = S.tblSort.dir; if (col && col[1]) rows = [...rows].sort((a, b) => R.cmp(col[1](a), col[1](b)) * dir); }
  const sel = (id, label, value, opts, on) => el('label', { class: 'cw-in cw-in-sm' }, el('span', { class: 'cw-in-l' }, label),
    el('select', { id, onchange: ev => on(ev.target.value) }, el('option', { value: '' }, T.details.all), opts.map(([v, l]) => el('option', { value: v, selected: v === value }, l))));
  return el('div', { class: 'cw-tbl', id: 'cwTbl' },
    el('div', { class: 'cw-tbl-bar' },
      sel('cwTblMonth', T.details.filterMonth, S.tblMonth, PS.shownMonthIds(cfg).map(m => [m, monthLabel(cfg, m)]), v => V.act.tbl({ tblMonth: v })),
      sel('cwTblCust', T.details.filterCustomer, S.tblCust, V.custs().map(c => [c.id, c.label.pl]), v => V.act.tbl({ tblCust: v })),
      el('span', { class: 'cw-hint', id: 'cwTblCount' }, t('details.rowsShown', { shown: rows.length, total: all.length }))),
    el('div', { class: 'cw-scroll cw-tbl-scroll' }, el('table', { class: 'cw-all', id: 'cwAll' },
      el('thead', null, el('tr', null, cols.map(([k, numOf]) => {
        const on = S.tblSort && S.tblSort.col === k;
        const tipCls = k === 'profitPct' || k === 'marginPct' || k === 'effectiveDiscount' || k === 'nominalDiscount' ? ' tip' : '';
        return el('th', { class: numOf ? 'n' : null, title: numOf ? null : COL_TIP[k], 'aria-sort': on ? (S.tblSort.dir === 1 ? 'ascending' : 'descending') : null },
          numOf ? el('button', { type: 'button', class: 'th-sort' + tipCls, 'data-col': k, title: COL_TIP[k], onclick: () => V.act.tbl({ tblSort: on ? { col: k, dir: -S.tblSort.dir } : { col: k, dir: -1 } }) }, T.columns[k], sortMark(on, on && S.tblSort.dir === 1)) : T.columns[k]);
      }))),
      el('tbody', null, rows.map(r => el('tr', { class: 'cw-st-' + r.status + (S.sel === r.key ? ' cw-sel' : ''), 'data-row': r.key, title: 'Kliknij wiersz — wyliczenie tej ceny', onclick: () => V.act.select(r.key) },
        cols.map(([k, numOf, text]) => (k === 'netUnit'
          ? el('td', { class: 'n' }, editablePrice({ id: 'cwEp_' + r.key.replace(/[^\w]/g, '_'), value: r.netUnit, overridden: r.overridden, note: S.epNote && S.epNote.key === r.key ? S.epNote.text : '',
            constrain: V.constrain ? v => V.constrain(r, v) : null, onCommit: (v, note) => V.act.editRow(r.key, v, undefined, note),
            scrub: { begin: V.scrub.begin, set: (v, start) => V.scrub.set(r.key, v, start.ctrl), cancel: V.scrub.cancel, end: V.scrub.end, mode: start => t(start.ctrl ? 'scrub.one' : 'scrub.all') } }))
          : el('td', { class: numOf ? 'n' : null }, k === 'status' ? badge(text(r, cfg), r.status === 'ok' ? '' : r.status, STATUS_TIP[r.status]) : text(r, cfg))))))))));
}

// ─── „Skąd ta cena?” — wyliczenie wybranej kombinacji + zmiana ceny za sztukę / za pakiet ───
function priceEditor(V, list, row, cfg) {
  const S = V.S, pack = S.editorMode === 'package' && row.qty > 1n;
  const shown = pack ? row.netTotal : row.netUnit;
  const retail = P.monthRetail(list, cfg, row.month), isRetail = row.qty === 1n && row.customerId === cfg.customers[0].id;
  const disc = unit => { const d = P.retailDiscount(retail, unit); return { amount: moneyOff(d.net), pct: pctOff(d.pct) }; };
  const err = el('span', { class: 'cw-in-err', id: 'cwEdErr', role: 'alert' });
  const after = el('span', { id: 'cwEdAfter' });
  const applyBtn = el('button', { type: 'button', class: 'secondary', id: 'cwEdApply', disabled: true, title: 'Zastosuj wpisaną cenę (Enter w polu)', onclick: () => apply() }, T.edit.save);
  const typed = () => { const v = P.parseMoney(inp.value); return v.ok && v.value > 0n ? (pack ? P.unitForPackageTotal(v.value, row.qty) : v.value) : undefined; };
  const sync = () => {
    const v = P.parseMoney(inp.value), u = typed();
    applyBtn.disabled = !(v.ok && v.value !== shown);
    err.textContent = '';
    after.textContent = !isRetail && S.individual && !applyBtn.disabled && u !== undefined ? ' ' + t('edit.retailDiscountAfter', disc(u)) : '';
  };
  const inp = el('input', { type: 'text', inputmode: 'decimal', id: 'cwEdIn', class: 'cw-edit', value: P.formatMoneyInput(shown, 'pl'), title: T.scrub.hint, 'aria-label': pack ? T.edit.netPackage : T.edit.netUnit,
    oninput: () => sync(), onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); apply(); } },
    onmousedown: ev => {
      const fromText = inp.value, p0 = P.parseMoney(inp.value), from = p0.ok ? p0.value : shown, step = scrubStep(from, pack ? row.qty : 1n), at = steps => nudged(from, steps, step, step);
      startScrub(ev, { onSteps: steps => { inp.value = P.formatMoneyInput(at(steps), 'pl'); sync(); }, onCancel: () => { inp.value = fromText; sync(); }, label: steps => scrubMoney(at(steps), from) + ' · ' + T.scrub.esc });
    } });
  function apply() {
    const v = P.parseMoney(inp.value), e = moneyErr(v);
    if (e) { err.textContent = e; return; }
    const notes = [];
    let unit = v.value;
    if (pack) {
      unit = P.unitForPackageTotal(v.value, row.qty);
      if (unit * row.qty !== v.value) notes.push(t('edit.snappedPackage', { total: zl(unit * row.qty), qty: String(row.qty), unit: zl(unit) }));
    }
    const c = V.constrain ? V.constrain(row, unit) : null;
    if (c && c.value !== unit) { unit = c.value; if (c.note) notes.push(pack ? c.note + ' ' + t('edit.packageTotal', { total: zl(unit * row.qty), qty: String(row.qty) }) : c.note); }
    V.act.editorApply(row.key, unit, notes);
  }
  const shifted = list.flex.requested ? list.baseOverridden || list.flex.lowRaised || list.flex.saleLowRaised : row.month === P.SALE ? list.sale.baseOverridden : list.baseOverridden;
  const ind = el('input', { type: 'checkbox', id: 'cwEdInd', checked: S.individual, onchange: ev => V.act.setIndividual(ev.target.checked) });
  return el('div', { class: 'cw-editor', id: 'cwEditor' },
    el('div', { class: 'cw-editor-h' }, el('strong', null, T.edit.title), el('label', { class: 'cw-chk', title: T.edit.individualHint + ' Wyłączone: ' + T.edit.shiftHint }, ind, ' ' + T.edit.individually)),
    row.qty > 1n ? segmented({ id: 'cwEdMode', label: 'Cena za sztukę albo za cały pakiet', value: pack ? 'package' : 'unit', key: 'mode',
      options: [['unit', T.edit.perUnit, 'Wpisujesz cenę netto jednej sztuki'], ['package', t('edit.perPackage', { qty: String(row.qty) }), 'Wpisujesz cenę netto całego pakietu — zostanie zaokrąglona do kwoty podzielnej przez liczbę sztuk']], onChange: v => V.act.editorMode(v) }) : null,
    el('div', { class: 'cw-editor-row' }, el('span', { class: 'cw-edit-wrap' }, inp, el('span', { class: 'cw-edit-unit' }, pack ? 'zł netto / pakiet' : 'zł netto / szt.')), applyBtn,
      row.overridden ? el('button', { type: 'button', class: 'secondary', id: 'cwEdReset', title: 'Usuwa ręczną zmianę tej ceny', onclick: () => V.act.editRow(row.key, undefined, true) }, t('edit.resetTo', { value: zl(row.calculatedNet) }))
        : shifted ? el('button', { type: 'button', class: 'secondary', id: 'cwEdResetShift', title: 'Cofa przesunięcie cennika — wracają ceny wyliczone z kosztu i ustawień', onclick: () => V.act.resetShift(row.month === P.SALE && !list.flex.requested) }, T.edit.resetShift) : null),
    err,
    S.editorNotes.length ? el('div', { class: 'notice warn cw-small', id: 'cwEdNotes', role: 'status' }, S.editorNotes.map(n => el('div', null, n))) : null,
    el('p', { class: 'cw-small', id: 'cwEdRetail' }, isRetail ? t('edit.retailSelf', { month: monthLabel(cfg, row.month), relation: retailRelation(list, retail) })
      : t('edit.retailDiscount', { month: monthLabel(cfg, row.month), retail: zl(retail.net), ...disc(row.netUnit) }), after),
    el('p', { class: 'cw-hint', id: 'cwEdHint' }, S.individual ? T.edit.individualHint : list.flex.requested ? T.edit.shiftLinkedHint : row.month === P.SALE ? T.edit.shiftSaleHint : T.edit.shiftHint));
}

/** Panel boczny (na telefonie arkusz od dołu). Zwraca null, gdy nic nie wybrano. */
/** Wyliczenie ceny krok po kroku (koszt → minimum → rabaty → cena) — w panelu „Skąd ta cena?” i w strefie „Dla zaawansowanych”. */
export function stepsTable(V, row, id) {
  const STRONG = ['netUnit', 'netOverride', 'base', 'floor', 'unitCost'];
  let steps = [];
  try { steps = P.explainRow(V.list(), row, V.cfg()); } catch (e) { steps = []; }
  return el('table', { class: 'cw-steps', id }, el('tbody', null, steps.map(s => el('tr', { class: s.note ? 'cw-step-note' : STRONG.includes(s.key) ? 'cw-step-strong' : null },
    el('td', null, stepLabel(s)), el('td', { class: 'n' }, s.value ? paramText(s.value) : '')))));
}
export function breakdownDrawer(V) {
  const S = V.S, list = V.list(), row = S.sel && list ? V.rowOf(S.sel) : null;
  if (!row) return null;
  const cfg = V.cfg();
  const sy0 = row.qty === 1n ? V.selly(row) : null, sy = sy0 && !sy0.kind && !sy0.tip ? sy0 : null;   // inne okresy (harmonogram): stan tylko w komórce z opisem
  return el('aside', { class: 'cw-drawer', id: 'cwDrawer', role: 'complementary', 'aria-label': T.breakdown ? T.breakdown.title : 'Skąd ta cena?', onkeydown: ev => { if (ev.key === 'Escape' && !ev.defaultPrevented) { ev.preventDefault(); ev.stopPropagation(); V.act.select(''); } } },
    el('div', { class: 'cw-drawer-h' }, el('h3', null, 'Skąd ta cena?'), el('span', { class: 'spacer' }),
      el('button', { type: 'button', class: 'ghost small', id: 'cwDrawerClose', 'data-kbd': 'Esc', title: 'Zamknij wyliczenie', 'aria-label': 'Zamknij', onclick: () => V.act.select('') }, '×')),
    el('div', { class: 'cw-drawer-sub' }, el('strong', { id: 'cwDrawerSub' }, qtyLabel(row.qty) + ' · ' + customerLabel(cfg, row.customerId) + ' · ' + monthLabel(cfg, row.month)), badge(T.status[row.status], row.status === 'ok' ? '' : row.status, STATUS_TIP[row.status])),
    sy ? el('p', { class: 'cw-small cw-drawer-selly', id: 'cwDrawerSelly' }, 'W Selly (' + V.fieldLabel(sy.field) + '): teraz ' + (sy.cur ? zl(sy.cur) : 'brak') + (sy.same ? ' — zgodne z kalkulacją ✓' : ' → po zapisie ' + zl(sy.target) + ' ' + sy.basis)) : null,
    priceEditor(V, list, row, cfg),
    stepsTable(V, row, 'cwSteps'));
}

/** Polska liczba mnoga: 1 cena, 2–4 ceny, 5 cen (12–14 cen). */
export const cenLabel = n => n + ' ' + (n === 1 ? 'cena' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'ceny' : 'cen');
const signedZl = gr => (gr > 0 ? '+' : gr < 0 ? '−' : '') + zl(Math.abs(gr));
/**
 * Licznik ręcznych zmian w słowach użytkownika (PS.overrideSummary): liczba zmienionych cen cennika i skąd się wzięły —
 * jedna edycja w trybie domyślnym przesuwa cały cennik, więc „1 zmiana” byłaby myląca. → { text, tip }
 */
export function overridesText(sum) {
  const cells = sum.cells || sum.entries, how = [];
  if (sum.shiftGr) how.push('przesunięcie cennika ' + signedZl(sum.shiftGr));
  if (sum.saleShiftGr) how.push('przesunięcie wyprzedaży ' + signedZl(sum.saleShiftGr));
  if (sum.single) how.push(sum.single + ' pojedynczo');
  if (sum.flex) how.push('elastyczny cennik');
  const tip = ['Zmienione ceny w cenniku: ' + cells + ' z ' + sum.total + ' (wszystkie kombinacje pakiet × klient × miesiąc).',
    sum.shiftGr ? 'Przesunięcie cennika: cena bazowa (netto) ' + signedZl(sum.shiftGr) + ' — zmiana jednej ceny w trybie domyślnym przesuwa wszystkie ceny poza wyprzedażą zgodnie z rabatami; kolejne takie zmiany poprawiają to samo przesunięcie.' : '',
    sum.saleShiftGr ? 'Przesunięcie wyprzedaży: baza wyprzedaży (netto) ' + signedZl(sum.saleShiftGr) + ' — przesuwa wszystkie ceny wyprzedaży.' : '',
    sum.single ? 'Ceny zmienione pojedynczo (edycja indywidualna): ' + sum.single + '.' : '',
    sum.flex ? 'Podniesiony dół elastycznego cennika.' : '',
    'Kliknij, aby cofnąć wszystkie ręczne zmiany — wraca cennik wyliczony z kosztu i ustawień (można cofnąć).'].filter(Boolean).join('\n');
  return { text: t('details.overrides', { count: cenLabel(cells) }) + (how.length ? ' (' + how.join(', ') + ')' : ''), tip };
}

/** Przełączniki kroku „Szczegóły”: edycja indywidualna i licznik ręcznych zmian (sum = PS.overrideSummary albo null). */
export function detailsTools(V, sum) {
  const o = sum && sum.entries > 0 ? overridesText(sum) : null;
  return [toggleSwitch({ id: 'cwIndividual', label: T.edit.individually, checked: V.S.individual, tip: 'Wyłączone (domyślnie): zmiana jednej ceny przesuwa cały cennik zgodnie z rabatami. Włączone: zmienia się tylko ta jedna kombinacja.', onChange: v => V.act.setIndividual(v) }),
    o ? el('button', { type: 'button', class: 'secondary small', id: 'cwResetAll', title: o.tip, onclick: () => V.act.resetOverrides() },
      o.text + ' · ' + T.details.resetOverrides) : null];
}
