// „Wysyłka SpeedMail” → Zamówienia: kolumny i komórki listy (core/listView.js), pasek zaznaczenia, braki towaru, okna potwierdzeń i zapisy.
import { payState } from '../lib/payState.js?v=56c844f7';
import { el, cnt, statusPill, menuButton, store } from '../core/ui.js?v=56c844f7';
import { itemsCell, commentsCell, commentColumns, deliveryTag, paymentTag } from '../lib/orderCells.js?v=56c844f7';
import { askConfirm } from '../core/confirm.js?v=56c844f7';
import { go } from '../core/router.js?v=56c844f7';
import { S, SM, WRITE, STATUS_WRITE, plan, planSel, nf, dmy, notice, statusName, prodOf, needText, save, reload, seenFiles, runStatus, jobBusy, downloadBatch, zlPill, smFrom } from './speedmailKit.js?v=56c844f7';

// stan widoku (obiekt tworzony w build() speedmailZam.js — tu tylko odczyt)
let u = null;
export const bindU = x => { u = x; };

export const DEC = { sm: ['do SpeedMail', 'ok', 'SpeedMail pakuje to zamówienie w całości'], my: ['pakujemy sami', 'neutral', 'Zamówienie zostaje u nas — pakujemy je w całości sami'], sent: ['przekazane', 'acc', 'Zamówienie jest już w paczce zleceń przekazanej do SpeedMail'] };
// Należność do porównania z wpłatą: kwota do zapłaty z serwera (z dopłatą za płatność i rabatem na zamówienie); stary serwer — wartość zamówienia
export const dueOf = o => (o.due != null ? o.due : o.total);
export const collator = new Intl.Collator('pl', { numeric: true, sensitivity: 'base' });

/**
 * Braki zaznaczenia: rows — zaznaczone bez towaru (zostają u nas), forced — zaznaczone ręcznie „do SM” mimo braku, other — inne zamówienia,
 * którym zabraknie przez zaznaczenie; lack — produkt → ile brakuje, żeby wszystkie zaznaczone poszły do SpeedMail (potrzeba − stan).
 * Tylko gdy zaznaczenie idzie do SpeedMail (same „pakujemy sami” nie zużywają stanu, więc nie ostrzegamy).
 */
export function shortInfo(v, selRows, selSm, all) {
  const none = { any: false, rows: [], forced: [], other: [], lack: [], ids: new Set() };
  if (!selSm.length) return none;
  const rows = selRows.filter(x => x.result === 'my' && x.code === 'stock'), forced = selSm.filter(x => x.r.missing && x.r.missing.length), other = all.filter(x => x.r.bySel);
  if (!rows.length && !forced.length && !other.length) return none;
  const want = selSm.concat(rows), u2 = SM.selectionUse(want.map(x => x.r), new Set(want.map(x => x.id)), v.totals, v.cfg);
  const lack = u2.over.map(k => ({ k, p: prodOf(k) || { name: k, unit: '' }, n: u2.lack[k] })).sort((a, b) => b.n - a.n);
  return { any: true, rows, forced, other, lack, ids: new Set(rows.concat(forced, other).map(x => x.id)) };
}

/** Tekst ostrzeżenia o brakach: { what: „Lizak −250 szt. · Korona −1 200 szt.”, who: „2 zaznaczone zamówienia się nie mieszczą …”, tip }. */
function shortText(sh) {
  const shown = sh.lack.slice(0, 4), rest = sh.lack.length - shown.length;
  const what = shown.map(x => shortName(x.p.name) + ' −' + nf(x.n) + ' ' + x.p.unit).join(' · ') + (rest ? ' · +' + rest + ' ' + (rest === 1 ? 'produkt' : rest < 5 ? 'produkty' : 'produktów') : '');
  const who = [
    sh.rows.length ? cnt(sh.rows.length, 'zaznaczone zamówienie się nie mieści', 'zaznaczone zamówienia się nie mieszczą', 'zaznaczonych zamówień się nie mieści') + ' — zostaje u nas' : '',
    sh.forced.length ? cnt(sh.forced.length, 'zamówienie', 'zamówienia', 'zamówień') + ' przekazujesz mimo braku' : '',
    sh.other.length ? cnt(sh.other.length, 'innemu zamówieniu', 'innym zamówieniom', 'innym zamówieniom') + ' zabraknie przez zaznaczenie' : ''].filter(Boolean).join(' · ');
  const NL = String.fromCharCode(10);
  const tip = 'Ile towaru brakuje w SpeedMail, żeby wszystkie zaznaczone zamówienia poszły do SpeedMail (potrzeba zaznaczonych − stan SpeedMail)' +
    (sh.lack.length ? ':' + NL + sh.lack.map(x => x.p.name + ': brakuje ' + nf(x.n) + ' ' + x.p.unit).join(NL) : ' — zaznaczone się mieszczą, ale zabierają towar innym zamówieniom.') +
    NL + NL + (who ? who + '.' + NL : '') + 'Wiersze z brakiem są podświetlone w tabeli. Kliknij, aby zobaczyć „Szczegóły braków”.';
  return { what, who, tip, head: sh.lack.length ? 'Brakuje towaru: ' : 'Zaznaczenie zabiera towar innym zamówieniom' };
}

const BAR_OPEN = 'osa.sm.barOpen';
/**
 * Przyklejony dolny pasek zaznaczenia — domyślnie JEDNA linia (liczba wg decyzji · ostrzeżenie o brakach · akcje), żeby nie zasłaniał listy.
 * Resztę (stan SpeedMail, „Szczegóły braków”, wyjaśnienia) pokazuje panel rozwijany w górę przyciskiem „Szczegóły ▴” (zapamiętane w przeglądarce).
 * Pasek stoi w układzie strony pod tabelą (sticky), więc koniec listy nigdy nie jest nim zasłonięty.
 */
function payBadge(o) {
  if (o.total == null) return null;
  const ps = payState(o.paid, dueOf(o));
  return el('span', { class: 'ord-ico ' + ps.cls, title: ps.tip }, ps.label);
}
export function selBar(v, selRows, selSm, selMy, sh, clearSel) {
  const n = selRows.length;
  if (!n) return el('div', { class: 'save-bar lv-bar sm-bar', id: 'smBulk', hidden: true });
  // Zużycie stanu SM liczą tylko zaznaczone, które pójdą do SpeedMail (decyzja SM, także ręczne „do SM”) — tak samo jak sm:batch, który
  // przyjmuje tylko je (zaznaczone bez towaru zostają u nas; ręczne „do SM” mimo braku serwer przyjmuje i oznacza „mimo braku”).
  const selShort = sh.rows, bySel = sh.other.length;
  const use = SM.selectionUse(selSm.map(x => x.r), new Set(selSm.map(x => x.id)), v.totals, v.cfg);
  const cfgSt = v.use;
  let open = !!store(BAR_OPEN);
  const st = sh.any ? shortText(sh) : null;
  const panel = el('div', { class: 'sm-bar-panel', id: 'smBarPanel', hidden: !open || null },
    st ? el('div', { class: 'sm-short', id: 'smShortLine' }, el('span', { class: 'sm-short-ico', 'aria-hidden': 'true' }, '⚠'), ' ', el('strong', null, st.head), st.what, st.who ? ' (' + st.who + ')' : '') : null,
    el('div', { class: 'sm-sel', id: 'smSelFull' }, 'Zaznaczono ' + cnt(n, 'zamówienie', 'zamówienia', 'zamówień') + ': do SpeedMail ' + selSm.length + ' · pakujemy sami ' + selMy.length),
    selSm.length ? useLine(use) : null,
    el('div', { class: 'muted small', id: 'smSelHint' }, 'Kolumna „Towar w SM” i decyzje są liczone po uwzględnieniu zaznaczonych: dostają one towar pierwsze, pozostałe zamówienia — z tego, co zostanie.',
      selShort.length ? el('span', { id: 'smSelStockNote', class: 'tip', title: 'Na te zamówienia nie starcza towaru w SpeedMail nawet z pierwszeństwem — przy przekazaniu nie pójdą do SpeedMail i nie zmniejszą jego stanu. Szczegóły poniżej („Szczegóły braków”).' },
        ' ' + cnt(selShort.length, 'zaznaczone zostaje', 'zaznaczone zostają', 'zaznaczonych zostaje') + ' u nas z powodu braku towaru w SpeedMail.') : null,
      bySel ? el('strong', null, ' Przez zaznaczenie towaru zabraknie dla ' + cnt(bySel, 'innego zamówienia', 'innych zamówień', 'innych zamówień') + ' (oznaczone „brak po zaznaczeniu”).') : null),
    sh.any ? shortDetails(selShort, sh.other, sh.forced) : null,
    el('div', { class: 'sm-bar-sec2' },
      el('button', { type: 'button', class: 'ghost', id: 'smSelClearM', title: 'Odznacza wszystkie zamówienia (to samo co odznaczenie pola w nagłówku tabeli)', onclick: clearSel }, 'Wyczyść zaznaczenie')));
  const more = el('button', { type: 'button', class: 'ghost sm-bar-more', id: 'smBarMore', 'aria-controls': 'smBarPanel', 'aria-expanded': String(open), 'aria-label': 'Szczegóły zaznaczenia',
    title: 'Pokaż albo ukryj szczegóły zaznaczenia: zużycie stanu SpeedMail, braki i wyjaśnienia (wybór zapamiętany w tej przeglądarce)' }, el('span', { class: 'sm-more-l' }, 'Szczegóły '), el('span', { class: 'sm-more-a' }, open ? '▾' : '▴'));
  const setOpen = o => { open = o; panel.hidden = !o; more.setAttribute('aria-expanded', String(o)); more.querySelector('.sm-more-a').textContent = o ? '▾' : '▴'; bar.classList.toggle('open', o); store(BAR_OPEN, o); };
  more.addEventListener('click', () => setOpen(!open));
  const warn = st ? el('button', { type: 'button', class: 'secondary small sm-warn-badge', id: 'smShortWarn', title: st.tip, 'aria-controls': 'smBarPanel', onclick: () => setOpen(true) },
    el('span', { 'aria-hidden': 'true' }, '⚠ '), el('span', { class: 'sm-warn-t' }, st.head + st.what)) : null;
  const sendTail = selShort.length ? ' (' + selShort.length + ' bez towaru)' : sh.forced.length ? ' (' + sh.forced.length + ' mimo braku)' : '';
  const line = el('div', { class: 'sm-bar-line' },
    el('div', { class: 'sm-sel', id: 'smSelSum', role: 'status', title: 'Zaznaczono ' + cnt(n, 'zamówienie', 'zamówienia', 'zamówień') + ': do SpeedMail ' + selSm.length + ', pakujemy sami ' + selMy.length },
      el('span', { class: 'sm-sel-w' }, 'Zaznaczono '), el('strong', { id: 'smSelCount' }, cnt(n, 'zamówienie', 'zamówienia', 'zamówień')),
      el('span', { class: 'sm-sel-by' }, ': do SpeedMail ', el('strong', null, String(selSm.length)), ' · pakujemy sami ', el('strong', null, String(selMy.length)))),
    el('button', { type: 'button', class: 'ghost icon sm-clear', id: 'smSelClear', 'aria-label': 'Wyczyść zaznaczenie', title: 'Wyczyść zaznaczenie — odznacza wszystkie zamówienia (to samo co odznaczenie pola w nagłówku tabeli)', onclick: clearSel }, '✕'),
    warn, more,
    el('span', { class: 'spacer' }),
    el('div', { class: 'sm-bar-sec' },
      el('button', { type: 'button', class: 'secondary', id: 'smKeep', write: STATUS_WRITE, disabled: !selMy.length || !cfgSt.otk || jobBusy(),
        title: !cfgSt.otk ? 'Wybierz w Ustawieniach status dla zamówień pakowanych u nas (np. „Złożone OTK”)' : selMy.length ? 'Zapisuje decyzję „pakujemy sami” i zmienia w Selly status na „' + statusName(cfgSt.otk) + '” — zamówienia znikną z tej listy' : 'Żadne zaznaczone zamówienie nie jest „pakujemy sami”',
        onclick: () => keep(selMy, cfgSt.otk) }, 'Zostają u nas' + (selMy.length ? ' (' + selMy.length + ')' : '')),
      menuButton({ id: 'smMarkMenu', label: 'Zmień decyzję', cls: 'secondary', write: WRITE, disabled: jobBusy(), title: 'Ręczna zmiana decyzji dla zaznaczonych zamówień — w obie strony, z powodem',
        items: () => [
          { label: 'Pakujemy sami (np. wysyłka pilna, inny kurier)…', title: 'Zaznaczone zamówienia zostają u nas niezależnie od reguł', run: () => { S.dlg = { kind: 'mark', to: 'my', ids: [...S.sel] }; S.rerender(); } },
          { label: 'Do SpeedMail mimo reguł…', title: 'Zaznaczone zamówienia idą do SpeedMail mimo formy dostawy, terminu albo braku towaru. Nie działa dla produktów spoza listy SpeedMail', run: () => { S.dlg = { kind: 'mark', to: 'sm', ids: [...S.sel] }; S.rerender(); } },
          { label: 'Usuń ręczne oznaczenie', title: 'Wraca do podpowiedzi wg reguł', run: () => mark([...S.sel], '', '') }] })),
    el('button', { type: 'button', class: 'primary', id: 'smSend', write: WRITE, disabled: !selSm.length || jobBusy(),
      title: selSm.length ? (selShort.length ? 'Przekaże tylko ' + cnt(selSm.length, 'zamówienie', 'zamówienia', 'zamówień') + ' z towarem; ' + cnt(selShort.length, 'zaznaczone bez towaru zostaje', 'zaznaczone bez towaru zostają', 'zaznaczonych bez towaru zostaje') + ' u nas (serwer przyjmuje tylko zamówienia „do SpeedMail”). ' : '') +
        (sh.forced.length ? cnt(sh.forced.length, 'zamówienie oznaczone', 'zamówienia oznaczone', 'zamówień oznaczonych') + ' ręcznie „do SpeedMail” przekażesz mimo braku — stan zejdzie poniżej zera. ' : '') +
        'Zapisuje paczkę zleceń (stan SpeedMail zmniejsza się o te zamówienia)' + (cfgSt.sm ? ' i zmienia w Selly status na „' + statusName(cfgSt.sm) + '”' : '') + '. Potem pobierzesz plik Excel dla SpeedMail.' : 'Żadne zaznaczone zamówienie nie idzie do SpeedMail' + (selShort.length ? ' — na zaznaczone brakuje towaru' : ''),
      onclick: () => { S.dlg = { kind: 'batch', ids: selSm.map(x => x.id) }; S.rerender(); } },
      selSm.length ? ['Przekaż ' + selSm.length, el('span', { class: 'sm-send-l' }, ' do SpeedMail'), sendTail ? el('span', { class: 'sm-send-t' }, sendTail) : null] : 'Przekaż do SpeedMail'));
  const bar = el('div', { class: 'save-bar lv-bar sm-bar' + (sh.any ? ' sm-bar-warn' : '') + (open ? ' open' : ''), id: 'smBulk', role: 'region', 'aria-label': 'Akcje dla zaznaczonych zamówień' }, panel, line);
  return bar;
}

/** Krótka nazwa produktu do komórki: bez roku, „OTK” i nawiasów; „Sztandar Trzech Króli – wielki” → „Sztandar wielki”; maks. ~18 znaków. */
function shortRaw(name) {
  let s = String(name || '').replace(/\([^)]*\)/g, ' ').replace(/(^|\s)(OTK|20\d\d)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  const dash = s.split(/\s[–-]\s/);
  if (dash.length > 1) s = dash[0].split(' ')[0] + ' ' + dash.slice(1).join(' ');
  if (s.length > 18) {
    const w = s.split(' '), out = [w[0]];
    for (const x of w.slice(1)) { if ((out.join(' ') + ' ' + x).length > 17) break; out.push(x); }
    while (out.length > 1 && out[out.length - 1].length <= 2) out.pop();   // bez „z…”, „na…” na końcu
    s = out.join(' ') + '…';
  }
  return s || String(name || '');
}
// Skróty liczone dla całej listy produktów: gdy dwa skróty wychodzą takie same („Opaska silikonowa…”), bierzemy pierwsze i ostatnie słowo („Opaska zielona”)
let shortMemo = { of: null, map: new Map() };
function shortName(name) {
  const prods = S.d ? S.d.v.cfg.products : [];
  if (shortMemo.of !== prods) {
    const raw = prods.map(p => [p.name, shortRaw(p.name)]), n = new Map();
    for (const [, r] of raw) n.set(r, (n.get(r) || 0) + 1);
    shortMemo = { of: prods, map: new Map(raw.map(([full, r]) => { const w = full.split(' '); return [full, n.get(r) > 1 && w.length > 1 ? w[0] + ' ' + w[w.length - 1] : r]; })) };
  }
  return shortMemo.map.get(name) || shortRaw(name);
}

const USE_ALL = 'osa.sm.useAll', TIGHT = 0.9, INLINE_MAX = 4, FEW = 6;
/**
 * Suma zaznaczonych wobec stanu SM, zwięźle (przy ~30 produktach jedna linia wychodziła poza ekran): w linii najpierw produkty z brakiem
 * (czerwone, z ile brakuje) i zużyte > 90 % stanu; reszta jako „+N produktów w normie” z „Pokaż wszystkie” → siatka (nazwa, użyte / stan,
 * pasek zużycia), stan rozwinięcia zapamiętany. Do 6 produktów — wszystkie w linii (zawijane), bez rozwijania.
 */
function useLine(u) {
  const items = Object.keys(u.use).map(k => {
    const p = prodOf(k) || { name: k, unit: '' }, used = u.use[k], have = u.have[k] || 0, bad = u.over.includes(k);
    const ratio = have > 0 ? used / have : (used > 0 ? Infinity : 0);
    return { k, p, used, have, bad, ratio, lvl: bad ? 'bad' : ratio > TIGHT ? 'warn' : 'ok',
      tip: p.name + ': zaznaczone potrzebują ' + nf(used) + ' ' + p.unit + ', SpeedMail ma ' + nf(have) + ' ' + p.unit + (bad ? ' — brakuje ' + nf(u.lack[k]) + ' ' + p.unit : ' (zużycie ' + Math.round(ratio * 100) + ' %)') };
  }).sort((a, b) => (b.bad - a.bad) || (b.ratio - a.ratio) || collator.compare(a.p.name, b.p.name));
  const few = items.length <= FEW, tight = items.filter(x => x.lvl !== 'ok');
  const inline = few ? items : tight.slice(0, INLINE_MAX), restTight = few ? 0 : tight.length - inline.length, restOk = few ? 0 : items.length - tight.length;
  const chip = x => el('span', { class: 'sm-use-i', 'data-key': x.k, title: x.tip }, shortName(x.p.name) + ' ',
    el('span', { class: x.bad ? 'diffbad' : x.lvl === 'warn' ? 'warn-txt' : 'ok-txt' }, nf(x.used) + ' z ' + nf(x.have) + ' ' + x.p.unit + (x.bad ? ' ✗ brakuje ' + nf(u.lack[x.k]) : '')));
  const label = el('span', { class: 'muted tip', title: 'Ile towaru potrzebują zaznaczone zamówienia, które pójdą do SpeedMail (decyzja „do SpeedMail”, także ręczna), wobec obecnego stanu SpeedMail. Zamówienia pakowane u nas nie zużywają stanu SpeedMail. Najpierw produkty, których brakuje albo zużywają ponad 90 % stanu' }, 'Razem ze stanu SpeedMail:');
  if (few) return el('div', { class: 'sm-use', id: 'smSelUse' }, label, ...inline.map(chip));

  let open = !!store(USE_ALL);
  const grid = el('div', { class: 'sm-ug', id: 'smUseGrid', hidden: !open || null }, items.map(x =>
    el('div', { class: 'sm-ug-c ' + x.lvl, 'data-key': x.k, title: x.tip },
      el('span', { class: 'sm-ug-n' }, shortName(x.p.name)),
      el('span', { class: 'sm-ug-v' }, nf(x.used) + ' / ' + nf(x.have) + (x.bad ? ' ✗' : '')),
      el('span', { class: 'sm-ug-bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.min(100, Math.round((x.have > 0 ? x.ratio : 1) * 100)) + '%' })))));
  const btn = el('button', { type: 'button', class: 'link', id: 'smUseAll', 'aria-controls': 'smUseGrid', 'aria-expanded': String(open), title: 'Pokaż albo ukryj zużycie wszystkich produktów zaznaczonych zamówień (siatka; wybór zapamiętany)',
    onclick: () => { open = !open; grid.hidden = !open; btn.setAttribute('aria-expanded', String(open)); btn.textContent = open ? 'Zwiń' : 'Pokaż wszystkie'; store(USE_ALL, open); } }, open ? 'Zwiń' : 'Pokaż wszystkie');
  const more = [restTight ? cnt(restTight, 'kolejny na styk', 'kolejne na styk', 'kolejnych na styk') : '', restOk ? (tight.length ? '+' : '') + cnt(restOk, 'produkt', 'produkty', 'produktów') + ' w normie' : ''].filter(Boolean);
  return el('div', { class: 'sm-use', id: 'smSelUse' }, label, ...inline.map(chip),
    el('span', { class: 'muted small tip sm-use-more', id: 'smUseMore', title: 'Produkty, których zaznaczone zamówienia zużywają najwyżej 90 % stanu SpeedMail — szczegóły w „Pokaż wszystkie”' },
      (tight.length ? '' : 'wszystkie mieszczą się w stanie: ') + (restTight ? '+' : '') + more.join(' · ')), btn, grid);
}

/**
 * „Towar w SM”: jeden produkt w wierszu (krótka nazwa + liczba), najpierw produkt ograniczający (brakujący, potem najbliższy wyczerpania);
 * kolor tylko na liczbie. Do 4 wierszy, potem „+N” (pełna lista w dymku). Niezaznaczone, którym zabrakło przez zaznaczenie: „brak po zaznaczeniu”.
 */
function stockCell(x) {
  const r = x.r;
  if (x.stock !== 'ok' && x.stock !== 'brak') {
    return el('span', { class: 'muted', title: x.result === 'sent' ? 'Towar tego zamówienia jest już odjęty od stanu SpeedMail' : 'Nie dotyczy — zamówienie ma produkty spoza listy SpeedMail' }, '—');
  }
  const lack = new Map((r.missing || []).map(m => [m.key, m.lack]));
  const lines = (r.have || []).map(h => ({ ...h, lack: lack.get(h.key) || 0, ratio: h.need > 0 ? h.have / h.need : Infinity }))
    .sort((a, b) => (b.lack > 0) - (a.lack > 0) || (b.lack / b.need - a.lack / a.need) || (a.ratio - b.ratio) || collator.compare(a.name, b.name));
  const opk = h => nf(Math.floor(h.have / h.pack + 1e-9));
  const val = h => (h.lack ? '✗ brak ' + nf(h.lack) + ' ' + h.unit : '✓ ' + nf(h.have) + ' ' + h.unit + (h.pack > 1 && h.have >= h.pack ? ' (' + opk(h) + ' op.)' : ''));
  const full = h => h.name + ': ' + (h.lack ? 'brakuje ' + nf(h.lack) + ' ' + h.unit + ' (SpeedMail ma ' + nf(h.have) + ')' : nf(h.have) + ' ' + h.unit) +
    (h.pack > 1 ? ' = ' + opk(h) + ' op. po ' + nf(h.pack) + (h.packName ? ' (' + h.packName + ')' : '') : '') + ', potrzeba ' + nf(h.need);
  const tip = (x.stock === 'ok' ? 'SpeedMail ma towar na całe zamówienie.' : 'SpeedMail nie ma towaru na całe zamówienie.') +
    ' Stan przed tym zamówieniem (po ' + (S.sel.size ? 'zaznaczonych i ' : '') + 'wcześniejszych):\n' + lines.map(full).join('\n') +
    (r.bySel ? '\n\nBez zaznaczenia towar by był — zabrakło go, bo zaznaczone zamówienia dostają towar pierwsze.' : '');
  const shown = lines.length > 4 ? lines.slice(0, 3) : lines, more = lines.length - shown.length;
  const line = h => el('div', { class: 'sm-ln' }, el('span', { class: 'sm-nm' }, shortName(h.name)), ' ', el('span', { class: 'sm-v ' + (h.lack ? 'diffbad' : 'ok-txt') }, val(h)));
  return el('div', { class: 'sm-have', title: tip, 'data-stock': x.stock },
    lines.length ? shown.map(line) : el('div', { class: 'sm-ln' }, el('span', { class: 'sm-v ' + (x.stock === 'ok' ? 'ok-txt' : 'diffbad') }, x.stock === 'ok' ? '✓ jest' : '✗ brak')),
    more ? el('div', { class: 'sm-ln muted small' }, '+' + more + ' ' + (more === 1 ? 'produkt' : more < 5 ? 'produkty' : 'produktów') + ' (w dymku)') : null,
    r.bySel ? el('div', { class: 'sm-ln' }, el('span', { class: 'ord-st warn sm-bysel' }, '⚠ brak po zaznaczeniu')) : null,
    !r.bySel && u.shortIds && u.shortIds.has(x.id) ? el('div', { class: 'sm-ln' }, el('span', { class: 'ord-st warn sm-bysel sm-selshort', title: x.result === 'sm' ? 'Zaznaczone ręcznie „do SpeedMail” mimo braku towaru — stan SpeedMail zejdzie poniżej zera' : 'Zaznaczone, ale towaru w SpeedMail nie starcza nawet z pierwszeństwem — przy przekazaniu zostanie u nas' },
      x.result === 'sm' ? '⚠ mimo braku' : '⚠ zaznaczone — brak towaru')) : null);
}

export const VIEW_KEY = 'osa-sm-view';
const NOTES_NA = 'Komentarze zamówień widzą osoby z dostępem do sekcji Zamówienia.';
/** Pozycje zamówienia SpeedMail → kształt wspólnej komórki produktów (lib/orderCells.js). */
const itemsOf = o => o.items.filter(i => i.qty > 0).map(i => ({ n: i.name + (i.variant ? ' (' + i.variant + ')' : ''), q: i.qty, s: i.symbol || '', v: i.v || null, ph: i.ph || '' }));
/** Kolumny listy (te same komórki co w Zamówieniach). `v` = dane sm:init (do opisów zależnych od ustawień). */
export function colDefs(v) {
  const notesNa = v && v.notesOk === false ? NOTES_NA : '';
  const cm = commentColumns({ unavailable: k => notesNa });
  return [
    { key: 'num', label: 'Zamówienie', sort: 'num', locked: true, tip: 'Numer zamówienia w Selly — klik otwiera kartę zamówienia',
      cell: x => el('td', { class: 'nw' }, el('a', { href: '#/zamowienia/' + encodeURIComponent(x.id), class: 'ord-no', title: 'Otwórz kartę zamówienia ' + x.num }, x.num),
        x.prev ? el('span', { class: 'ord-st warn', title: 'To zamówienie było już w paczce nr ' + x.prev + ', a zlecenie anulowano (status zlecenia: anulowane). Możesz przekazać je ponownie.' }, 'było w paczce ' + x.prev) : null) },
    { key: 'date', label: 'Data', sort: 'date', tip: 'Data złożenia zamówienia (od niej zależy reguła terminów)', firstDir: 'asc', cell: x => el('td', { class: 'nw' }, dmy(x.day)) },
    { key: 'client', label: 'Klient', sort: 'client', def: true, unavailable: notesNa ? 'Dane klienta widzą osoby z dostępem do sekcji Zamówienia.' : '', tipHeader: true,
      tip: 'Imię i nazwisko z faktury (albo z wysyłki), firma i miejscowość wysyłki — jak w Zamówieniach. Ukryjesz kolumnę w „Kolumny ▾”.',
      cell: x => { const c = x.r.o.cust; return el('td', { class: 'sm-client' }, c && (c.name || c.company || c.city) ? [el('div', { class: 'cell-name' }, c.name || c.company || '—'),
        c.name && c.company ? el('div', { class: 'cell-sub' }, c.company) : null, c.city ? el('div', { class: 'cell-sub', title: 'Miejscowość z adresu wysyłki' }, c.city) : null]
        : el('span', { class: 'muted', title: x.r.o.cust ? 'Brak danych klienta w zamówieniu' : 'Dane klienta pojawią się po odświeżeniu (nie są zapisywane w pamięci przeglądarki)' }, '—')); } },
    { key: 'status', label: 'Status', sort: 'status', tip: 'Obecny status zamówienia w Selly, stan płatności i informacja o płatności z komentarza (np. „po 1 stycznia”)',
      cell: x => el('td', null, x.status, ' ', payBadge(x.r.o), x.cm.pay ? el('span', { class: 'ord-ico info sm-paynote tip', title: x.cm.pay.tip + '\n\nWykryte automatycznie w komentarzu — sprawdź treść komentarza.' }, '⏱ ' + x.cm.pay.label) : null) },
    { key: 'delivery', label: 'Dostawa', sort: 'delivery', tipHeader: true, tip: 'Forma dostawy (🚚) i płatności (💳) z zamówienia. Do SpeedMail idą tylko: ' + ((v && v.cfg.couriers.join(', ')) || '—') + ' (zmienisz w Ustawieniach)',
      cell: x => el('td', null, el('div', { class: 'ord-tags' }, deliveryTag(x.r.o.delivery, x.r.o.deliveryPrice) || '—', paymentTag(x.r.o.payment))) },
    { key: 'items', label: 'Produkty', sort: 'items', tipHeader: true, tip: 'Pozycje zamówienia (jak na liście Zamówień; zdjęcia i symbol — „Kolumny ▾ → Widok produktów”). Najedź na komórkę, aby zobaczyć je przeliczone na produkty SpeedMail (zestawy rozbite na składniki)',
      cell: x => el('td', { class: 'sm-items ord-prods', title: Object.keys(x.r.need).length ? 'W produktach SpeedMail: ' + needText(x.r.need) : null },
        x.items ? itemsCell({ items: itemsOf(x.r.o) }, { view: u.view, photo: i => i.ph, title: ' ', onMore: () => go('/zamowienia/' + encodeURIComponent(x.id)) }) : '—',
        x.presale ? el('span', { class: 'ord-st acc', title: 'Zawiera produkty z przedsprzedaży — SpeedMail wysyła je od ' + dmy(S.d.v.cfg.dates.presaleStart) }, 'przedsprzedaż') : null) },
    { key: 'stock', label: 'Towar w SM', sort: 'stock', tipHeader: true, tip: 'Czy SpeedMail ma towar na CAŁE zamówienie: stan przed tym zamówieniem, produkt ograniczający pierwszy. Panel przydziela towar od najstarszych zamówień (zaznaczone dostają go pierwsze), a wcześniej przekazane już go zmniejszyły',
      cell: x => el('td', { class: 'sm-stock' }, stockCell(x)) },
    { key: 'dec', label: 'Kto pakuje', sort: 'dec', locked: true, tipHeader: true, tip: 'Podpowiedź panelu: SpeedMail albo my. Zamówienia nie dzielimy — pakuje je w całości jedna strona. Decyzję możesz zmienić w ostatniej kolumnie',
      cell: x => { const d = DEC[x.result], r = x.r; return el('td', { class: 'nw' }, statusPill(d[0], d[1], d[2]), r.manual ? el('span', { class: 'ord-st warn', title: 'Decyzja oznaczona ręcznie' + ((S.d.v.marks[x.id] || {}).author ? ' przez: ' + S.d.v.marks[x.id].author : '') }, 'ręcznie') : null); } },
    { key: 'reason', label: 'Dlaczego', sort: 'reason', tipHeader: true, tip: 'Powód decyzji: która reguła zdecydowała (forma dostawy, lista produktów, terminy, ręczne oznaczenie, stan SpeedMail)',
      cell: x => el('td', { class: 'sm-why' }, el('div', null, x.r.rule ? el('span', { class: 'muted small tip', title: 'Numer reguły ze specyfikacji (1 forma dostawy, 2 lista produktów, 3 terminy, 4 ręcznie „my”, 5 stan SpeedMail)' }, 'reguła ' + x.r.rule + ' · ') : null, x.reason)) },
    { key: 'info', label: 'Komentarze', tipHeader: true, unavailable: notesNa, tip: 'Komentarz klienta i notatka wewnętrzna — jeden pod drugim, każdy rodzaj w swoim kolorze. Osobne kolumny dla rodzajów włączysz w „Kolumny ▾”.',
      cell: x => el('td', null, commentsCell(x.r.o)) },
    ...cm.map(c => ({ ...c, cell: x => el('td', null, c.cell(x.r.o)) })),
  ];
}

/** Ostatnia kolumna „Zmień”: ręczna zmiana decyzji dla jednego zamówienia albo link do paczki (już przekazane). */
export function changeCell(x) {
  const r = x.r;
  return x.result === 'sent'
    ? el('span', { class: 'sm-sentcell' }, el('a', { href: '#/speedmail/paczki?paczka=' + r.batch, title: 'Otwórz paczkę zleceń nr ' + r.batch + ' (plik, statusy, anulowanie zlecenia)' }, 'paczka ' + r.batch), ' ', zlPill(x.zl))
    : r.manual ? el('button', { type: 'button', class: 'ghost small', write: WRITE, title: 'Usuń ręczne oznaczenie — wróć do podpowiedzi wg reguł', onclick: () => mark([x.id], '', '') }, '↺ wg reguł')
      : x.result === 'sm' ? el('button', { type: 'button', class: 'ghost small', write: WRITE, title: 'Oznacz ręcznie: to zamówienie pakujemy sami (np. wysyłka pilna, inny kurier)', onclick: () => { S.dlg = { kind: 'mark', to: 'my', ids: [x.id] }; S.rerender(); } }, '→ my')
        : r.canForce ? el('button', { type: 'button', class: 'ghost small', write: WRITE, title: 'Oznacz ręcznie: to zamówienie idzie do SpeedMail mimo reguł', onclick: () => { S.dlg = { kind: 'mark', to: 'sm', ids: [x.id] }; S.rerender(); } }, '→ SM')
          : el('span', { class: 'muted small tip', title: 'Tego zamówienia nie da się przekazać do SpeedMail: ma produkt spoza listy SpeedMail (albo z lokalizacją). Dopisz produkt do listy w Ustawieniach, jeśli SpeedMail go ma.' }, 'nie da się');
}

// ─── Okna potwierdzeń ───────────────────────────────────────────────────────
export function dialog(v) {
  const d = S.dlg, close = () => { S.dlg = null; S.rerender(); };
  const noteIn = (ph, req, val) => el('input', { type: 'text', id: 'smDlgNote', maxlength: '200', placeholder: ph, value: val || null, 'aria-label': ph, required: req || null, style: 'width:100%' });
  const val = () => { const n = document.getElementById('smDlgNote'); return n ? n.value.trim() : ''; };
  if (d.kind === 'mark') {
    const my = d.to === 'my';
    return el('div', { class: 'card ord-dialog', id: 'smDlg', role: 'dialog', 'aria-label': 'Zmiana decyzji' },
      el('h3', null, (my ? 'Pakujemy sami: ' : 'Do SpeedMail mimo reguł: ') + cnt(d.ids.length, 'zamówienie', 'zamówienia', 'zamówień')),
      el('p', { class: 'muted small' }, my ? 'Zamówienie zostanie u nas niezależnie od reguł (np. wysyłka pilna albo klient prosi o innego kuriera niż FedEx). Powód zobaczysz w tabeli.'
        : 'Zamówienie pójdzie do SpeedMail mimo formy dostawy, terminu albo braku towaru. Zamówień z produktem spoza listy SpeedMail to nie obejmie.'),
      noteIn(my ? 'Powód, np. „pilne — DHL”' : 'Powód, np. „uzgodnione ze SpeedMail”'),
      el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', id: 'smDlgCancel', onclick: close }, 'Anuluj'),
        el('button', { type: 'button', class: 'primary', id: 'smDlgOk', onclick: () => mark(d.ids, d.to, val()) }, 'Zapisz oznaczenie')));
  }
  // paczka zleceń
  const rows = planSel(S.sel).rows.filter(r => d.ids.includes(String(r.o.orderId)));
  const again = d.ids.filter(id => v.sent[id]), taken = [...new Set(again.filter(id => v.sent[id].file).map(id => v.sent[id].no))];
  const short = rows.filter(r => r.missing.length).length, waits = rows.filter(r => r.waits).length;
  const sum = SM.selectionUse(rows, new Set(d.ids), v.totals, v.cfg).use;
  const packs = Object.keys(sum).map(k => { const p = prodOf(k); return p.name + ': ' + nf(sum[k] / p.pack) + ' ' + (p.packName || p.unit) + (p.pack !== 1 ? ' (' + nf(sum[k]) + ' ' + p.unit + ')' : ''); });
  return el('div', { class: 'card ord-dialog', id: 'smDlg', role: 'dialog', 'aria-label': 'Przekazanie do SpeedMail' },
    el('h3', null, 'Przekazać do SpeedMail ' + cnt(d.ids.length, 'zamówienie', 'zamówienia', 'zamówień') + '?'),
    el('p', null, 'Panel zapisze paczkę zleceń — stan SpeedMail zmniejszy się o te zamówienia' + (v.use.sm ? ', a status w Selly zmieni się na „' + statusName(v.use.sm) + '” (klient może dostać powiadomienie, jeśli tak ustawiono ten status)' : '') + '. Potem pobierzesz plik Excel dla SpeedMail.'),
    el('details', { class: 'fold' }, el('summary', null, el('span', null, 'Co zawiera paczka'), el('span', { class: 'sum' }, ' — ' + packs.length + ' produktów, w opakowaniach SpeedMail')), el('ul', { class: 'small', id: 'smDlgSum' }, packs.map(t => el('li', null, t)))),
    waits ? el('p', { class: 'muted small' }, cnt(waits, 'zamówienie', 'zamówienia', 'zamówień') + ' z przedsprzedażą — SpeedMail wyśle je od ' + dmy(v.cfg.dates.presaleStart) + '.') : null,
    short ? notice('warn', 'Uwaga: ' + cnt(short, 'zamówienie przekazujesz', 'zamówienia przekazujesz', 'zamówień przekazujesz') + ' mimo braku towaru w SpeedMail (ręczne oznaczenie) — stan zejdzie poniżej zera.') : null,
    again.length ? el('div', null, notice('warn', cnt(again.length, 'zamówienie było', 'zamówienia były', 'zamówień było') + ' już w paczce zleceń (zlecenie anulowano). ' + (taken.length ? 'Plik wcześniejszej paczki (nr ' + taken.slice(0, 5).join(', ') + ') był już pobrany. ' : '') + 'Żeby SpeedMail nie dostał tego samego zamówienia dwa razy, sprawdź, czy nie realizuje wcześniejszego zlecenia. Powód możesz zmienić:'),
      noteIn('Powód ponownego przekazania', true, 'wcześniejsze zlecenie anulowano')) : null,
    el('div', { class: 'ord-actions' },
      el('button', { type: 'button', class: 'secondary', id: 'smDlgCancel', onclick: close }, 'Anuluj'),
      el('button', { type: 'button', class: 'primary', id: 'smDlgOk', disabled: jobBusy(), onclick: () => { if (again.length && !val()) { document.getElementById('smDlgNote').focus(); return; } send(d.ids, again, val()); } }, 'Przekaż i zapisz paczkę')));
}

export function batchDone() {
  const b = S.lastBatch;
  return el('div', { class: 'card ord-dialog', id: 'smBatchDone', role: 'status' },
    el('h3', null, 'Paczka zleceń nr ' + b.no + ' zapisana (' + cnt(b.orders, 'zamówienie', 'zamówienia', 'zamówień') + ')'),
    el('p', { class: 'muted small' }, 'Pobierz plik i wyślij go do SpeedMail. Plik pobierzesz też później w zakładce „Paczki zleceń”.'),
    b.left && b.left.length ? el('div', { id: 'smBatchLeft' }, notice('info', 'Pominięto ' + cnt(b.left.length, 'zamówienie', 'zamówienia', 'zamówień') + ' — w Selly zmieniły się w międzyczasie: ' +
      b.left.slice(0, 8).map(o => o.orderNumber + (o.tracking ? ' (ma już numer przesyłki)' : ' („' + o.status + '”)')).join(', ') + (b.left.length > 8 ? ' i ' + (b.left.length - 8) + ' więcej' : '') + '. Nie musisz nic robić.')) : null,
    el('div', { class: 'ord-actions' },
      el('button', { type: 'button', class: 'secondary', id: 'smBatchClose', onclick: () => { S.lastBatch = null; S.rerender(); } }, 'Zamknij'),
      el('a', { class: 'btn-secondary', href: '#/speedmail/paczki?paczka=' + b.no }, 'Otwórz paczkę →'),
      el('button', { type: 'button', class: 'primary', id: 'smBatchFile', title: 'Tabela zleceń w stałym układzie kolumn, ilości w opakowaniach SpeedMail. Nazwa pliku: data i numer paczki.', onclick: () => downloadBatch(b.no) }, 'Pobierz plik dla SpeedMail (.xlsx)')));
}

// ─── Zapisy ─────────────────────────────────────────────────────────────────
async function mark(ids, to, note) {
  const r = await save('sm:mark', { orderIds: ids, result: to, note }, to ? 'Zapisano oznaczenie: ' + ids.length : 'Usunięto ręczne oznaczenie');
  if (!r) return;
  S.dlg = null;
  await reload('init');
}

async function send(ids, again, note) {
  const numOf = new Map(plan().rows.map(r => [String(r.o.orderId), r.o.orderNumber]));
  const p = { orderIds: ids };
  if (again.length) { p.resend = again; p.resendNote = note; Object.assign(p, seenFiles()); }
  if (S.d.v.batchOpts) p.skipStopped = true;   // anulowane przed chwilą nie blokują reszty: serwer pomija je sam i podaje w `left` (starszy serwer: jak dotąd odmowa)
  const r = await save('sm:batch', p);
  // odmowa (np. plik wcześniejszej paczki już pobrano): powód zostaje, a ekran wczytuje stan faktyczny — następna próba jest już świadoma
  if (!r) { const why = S.err; S.dlg = null; S.rerender(); await reload('init', 'list'); S.err = why; S.rerender(); return; }
  S.dlg = null; S.lastBatch = r;
  for (const id of ids) S.sel.delete(id);
  const st = S.d.v.use.sm;
  await reload('init', 'list');
  if (st) runStatus({ ids: r.ids || ids, target: st, from: smFrom(), title: 'Paczka zleceń nr ' + r.no + ' — przekazanie do SpeedMail', numOf });
}

/**
 * Odpowiedź sm:keep → którym zamówieniom wolno zmienić status: bez przekazanych w międzyczasie przez kogoś innego do SpeedMail i bez takich, które mają już inny status.
 * (Starszy serwer bez pola `ids`: jak dotąd wszystkie.) → { ids, note }
 */
export function keepResult(ids, r) {
  if (!Array.isArray(r.ids)) return { ids, note: '' };
  const ok = new Set(r.ids.map(String)), taken = r.taken || [], moved = r.moved || [], out = [];
  const nums = list => list.slice(0, 8).map(o => o.orderNumber + (o.no ? ' (paczka nr ' + o.no + ')' : '')).join(', ') + (list.length > 8 ? '…' : '');
  if (taken.length) out.push('Nie zmieniono: ' + nums(taken) + ' — ktoś przekazał już do SpeedMail. Żeby pakować u nas, najpierw anuluj zlecenie w „Paczki zleceń”.');
  if (moved.length) out.push('Nie zmieniono: ' + nums(moved) + ' — w Selly mają już inny status.');
  return { ids: ids.filter(id => ok.has(String(id))), note: out.join(' ') };
}

async function keep(rows, otk) {
  const ids = rows.map(x => x.id), numOf = new Map(rows.map(x => [x.id, x.num]));
  if (!await askConfirm('Zmienić w Selly status ' + cnt(ids.length, 'zamówienia', 'zamówień', 'zamówień') + ' na „' + statusName(otk) + '”? Będą pakowane u nas i znikną z tej listy.')) return;
  const r = await save('sm:keep', { orderIds: ids });
  if (!r) return;
  for (const id of ids) S.sel.delete(id);
  const k = keepResult(ids, r);
  if (k.note) { S.err = k.note; S.rerender(); }
  if (!k.ids.length) { await reload('init'); return; }
  runStatus({ ids: k.ids, target: otk, from: smFrom(), title: 'Pakujemy sami', numOf });
}

/** „Szczegóły” braków: dla każdego zamówienia — których produktów brakuje, ile, ile SM ma i ile potrzeba. */
function shortDetails(selShort, bySelRows, forced) {
  const line = x => {
    const have = new Map((x.r.have || []).map(h => [h.key, h]));
    const miss = (x.r.missing || []).map(m => {
      const h = have.get(m.key);
      return m.name + ': brakuje ' + nf(m.lack) + ' ' + m.unit + (h ? ' (SpeedMail ma ' + nf(h.have) + ', potrzeba ' + nf(h.need) + ')' : '');
    });
    return el('li', null, el('a', { href: '#/zamowienia/' + x.id, title: 'Otwórz kartę zamówienia' }, x.num), ' — ', miss.join('; ') || 'brak szczegółów');
  };
  const block = (title, rows) => rows.length ? [el('div', { class: 'sm-det-h' }, title + ' (' + rows.length + ')'), el('ul', { class: 'sm-det' }, rows.slice(0, 50).map(line)),
    rows.length > 50 ? el('div', { class: 'muted small' }, '… i ' + (rows.length - 50) + ' więcej') : null] : null;
  const d = el('details', { class: 'sm-sel-det', id: 'smSelDetails', open: u.detClosed ? null : true },
    el('summary', { title: 'Pokaż, których produktów brakuje i ile — dla każdego zamówienia' }, 'Szczegóły braków'),
    block('Zaznaczone, które zostają u nas z braku towaru', selShort), block('Zaznaczone ręcznie „do SpeedMail” mimo braku', forced || []), block('Inne zamówienia, którym zabraknie przez zaznaczenie', bySelRows));
  d.addEventListener('toggle', () => { u.detClosed = !d.open; });
  return d;
}
