// Widok „Zestaw” raportów sprzedaży: dowolny zestaw produktów (albo całych rodzin, kategorii, producentów) obok siebie w okresach (lata / sezony / te same dni), jak w widoku „Lata”.
// Wybór: wyszukiwarka + chipy; zestaw siedzi w adresie (set=p11,p12,c5,r3), więc link można wysłać; nazwane zestawy zapamiętuje przeglądarka (localStorage).
import { el, downloadMenuButton, debounce, sortTh, store, flash, copyToClipboard } from '../core/ui.js?v=56c844f7';
import { zl0, int, qty, rangeText, zoomButton, pcsLabel, PCS_TIP, multBadge, ordersHref, periodsBatched, pctFmt } from './raportyKit.js?v=56c844f7';
import { lineChart, sortState, sortRows, slotLabels } from './raportyLata.js?v=56c844f7';
import { MAX_SET, parseSet, setKeys, axisLabels, roleOf, periodStyle, pickPeriod, zestawMatrix, anySales, bucketValues, sumBucketValues, bucketCount, sortValue } from './raportyZestawLogika.js?v=56c844f7';
export { MAX_SET, parseSet, setKeys, axisLabels };

const SETS_KEY = 'osa.raporty.zestawy';
const KIND = { p: 'Produkt', c: 'Kategoria', r: 'Producent' };
const MEAS = { value: ['Wartość', zl0, 'Suma wartości pozycji po rabatach i kuponach (bez dostawy, brutto)'], qty: ['Sztuki', qty, 'Suma sprzedanych sztuk'], orders: ['Zamówienia', int, 'W ilu zamówieniach wystąpił produkt (zamówienie z kilkoma elementami zestawu liczy się przy każdym, a w „Razem” raz)'] };
const NAMES = new Map();   // klucz elementu (p11) → nazwa, z wyszukiwarki i odpowiedzi serwera

export function loadSaved() { const v = store(SETS_KEY); return Array.isArray(v) ? v.filter(x => x && typeof x.name === 'string' && typeof x.set === 'string') : []; }
export function saveSaved(list) { store(SETS_KEY, list.slice(0, 50)); }

/** Pobranie: okresy z filtrów czasu (lataRequest(E)) wysyłane partiami; pusty zestaw → { mode: 'empty' }, brak okresów → { mode: 'noperiods' }. */
export async function zestawFetch(api, E, Q, lataRequest, onProgress) {
  const items = parseSet(Q.set);
  if (!items.length) return { mode: 'empty' };
  const req = lataRequest(E);
  if (!req.periods || !req.periods.length) return { mode: 'noperiods' };
  const d = await periodsBatched(api, 'reports:compare', { items: items.map(x => ({ k: x.k, id: x.id })), ...req }, onProgress);
  for (const s of d.items || []) NAMES.set(s.key, s.name);
  return { mode: 'data', ...d };
}

function picker(c) {
  const { Q, setQ, api } = c, items = parseSet(Q.set);
  const apply = list => setQ({ set: setKeys(list.slice(0, MAX_SET)) }, true);
  const add = (list, note) => { const cur = parseSet(Q.set), keys = new Set(cur.map(x => x.key)); for (const x of list) if (!keys.has(x.key)) { cur.push(x); NAMES.set(x.key, x.name); } if (cur.length > MAX_SET) flash('', 'Zestaw może mieć maks. ' + MAX_SET + ' elementów — reszta pominięta'); apply(cur); };
  const chips = el('div', { class: 'rp-chipset', id: 'zsChips', role: 'list', 'aria-label': 'Wybrane elementy zestawu' }, items.length ? items.map(x => el('span', { class: 'rp-setchip', role: 'listitem', 'data-key': x.key, title: KIND[x.k] + ' (ID ' + x.id + ')' }, (x.k === 'p' ? '' : KIND[x.k] + ': ') + (NAMES.get(x.key) || KIND[x.k] + ' ' + x.id),
    el('button', { type: 'button', class: 'rp-chipx', 'aria-label': 'Usuń z zestawu', title: 'Usuń z zestawu', onclick: () => apply(items.filter(y => y.key !== x.key)) }, '×'))) : el('span', { class: 'muted small' }, 'Zestaw jest pusty — wyszukaj produkt poniżej.'));
  const found = el('div', { class: 'rp-found', id: 'zsFound', hidden: true });
  let findSeq = 0;
  const input = el('input', { type: 'search', id: 'zsSearch', placeholder: 'Szukaj produktu, rodziny, kategorii lub producenta', 'aria-label': 'Szukaj do zestawu', title: 'Wpisz co najmniej 2 znaki. Wyniki: produkty, całe rodziny (ten sam produkt w kolejnych latach), kategorie i producenci — jeden klik dodaje do zestawu.', autocomplete: 'off',
    oninput: debounce(async () => {
      const q = input.value.trim(), my = ++findSeq;
      if (q.length < 2) { found.hidden = true; return; }
      const r = await api('reports:productSearch', { q });
      if (my !== findSeq) return;   // nowsze szukanie już trwa albo wybrano element
      const row = (label, tip, fn) => el('button', { type: 'button', class: 'rp-foundrow', title: tip, onclick: () => { findSeq++; fn(); found.hidden = true; input.value = ''; } }, label);
      const parts = [
        ...r.families.map(f => row('Cała rodzina: ' + f.name + ' (' + f.members.length + ')', 'Dodaje wszystkie produkty rodziny: ' + f.members.map(m => m.name).join(', '), () => add(f.members.map(m => ({ k: 'p', id: m.id, key: 'p' + m.id, name: m.name }))))),
        ...r.categories.map(x => row('Kategoria: ' + x.name, 'Dodaje całą kategorię jako jedną serię', () => add([{ k: 'c', id: x.id, key: 'c' + x.id, name: 'Kategoria: ' + x.name }]))),
        ...r.producers.map(x => row('Producent: ' + x.name, 'Dodaje wszystkich produktów producenta jako jedną serię', () => add([{ k: 'r', id: x.id, key: 'r' + x.id, name: 'Producent: ' + x.name }]))),
        ...r.products.map(p => row(p.name + (p.code ? ' · ' + p.code : ''), 'Dodaje produkt do zestawu', () => add([{ k: 'p', id: p.id, key: 'p' + p.id, name: p.name }])))];
      found.replaceChildren(...(parts.length ? parts : [el('div', { class: 'muted small rp-foundrow' }, 'Nic nie znaleziono dla „' + q + '”.')]));
      found.hidden = false;
    }, 300) });
  // zapisane zestawy (localStorage, per użytkownik/przeglądarka)
  const saved = loadSaved(), nameIn = el('input', { type: 'text', id: 'zsName', placeholder: 'Nazwa zestawu', maxlength: 60, 'aria-label': 'Nazwa zestawu do zapisania', title: 'Nazwa, pod którą zestaw zapamięta ta przeglądarka' });
  const savedSel = el('select', { id: 'zsSaved', 'aria-label': 'Zapisane zestawy', title: 'Zapisane zestawy (tylko w tej przeglądarce). Wybór wczytuje zestaw.', onchange: ev => { const s = saved.find(x => x.name === ev.target.value); if (s) { for (const k of parseSet(s.set)) if (s.names && s.names[k.key]) NAMES.set(k.key, s.names[k.key]); setQ({ set: s.set }, true); } } },
    el('option', { value: '' }, saved.length ? '— zapisane zestawy (' + saved.length + ') —' : '— brak zapisanych zestawów —'), saved.map(s => el('option', { value: s.name }, s.name)));
  const advanced = el('details', { class: 'rp-opts', id: 'zsAdv' }, el('summary', { title: 'Opcje zaawansowane: zapisywanie zestawów i udostępnianie linku' }, 'Zapisane zestawy i link'),
    el('div', { class: 'rp-stack' }, el('div', { class: 'rp-field' }, nameIn, el('button', { type: 'button', class: 'secondary', id: 'zsSave', disabled: !items.length, title: items.length ? 'Zapisuje bieżący zestaw pod podaną nazwą (tylko w tej przeglądarce)' : 'Zestaw jest pusty — nie ma czego zapisać', onclick: () => {
      const name = nameIn.value.trim().slice(0, 60); if (!name) { flash('', 'Podaj nazwę zestawu'); nameIn.focus(); return; }
      const names = Object.fromEntries(items.map(x => [x.key, NAMES.get(x.key)]).filter(x => x[1])), list = loadSaved().filter(x => x.name !== name); list.unshift({ name, set: setKeys(items), names }); saveSaved(list); nameIn.value = ''; flash('', 'Zapisano zestaw „' + name + '”'); setQ({}, true);
    } }, 'Zapisz zestaw')),
    el('div', { class: 'rp-field' }, savedSel, el('button', { type: 'button', class: 'secondary', id: 'zsDel', disabled: !saved.length, title: 'Usuwa wybrany zapisany zestaw z tej przeglądarki', onclick: () => { if (savedSel.value) { saveSaved(loadSaved().filter(x => x.name !== savedSel.value)); setQ({}, true); } } }, 'Usuń zapisany')),
    el('div', { class: 'rp-field' }, el('button', { type: 'button', class: 'secondary', id: 'zsLink', title: 'Kopiuje adres z całym zestawem, zakresem dat i statusami — można go wysłać innym użytkownikom panelu', onclick: () => copyToClipboard(location.href, null, 'Skopiowano link do zestawu') }, 'Kopiuj link do zestawu'))));
  return el('section', { class: 'card rp-card', id: 'zsPicker' }, el('div', { class: 'rp-head' }, el('h2', { class: 'tip', title: 'Do ' + MAX_SET + ' elementów: produkty, całe rodziny (jako osobne produkty), kategorie i producenci. Zestaw jest zapisany w adresie.' }, 'Zestaw do porównania (' + items.length + ')'), el('span', { class: 'rp-grow' }),
    items.length ? el('button', { type: 'button', class: 'secondary', id: 'zsClear', title: 'Usuwa wszystkie elementy z zestawu', onclick: () => apply([]) }, 'Wyczyść') : null),
    chips, el('div', { class: 'rp-searchbox' }, input, found), advanced);
}

export function zestawRender(c) {
  const { Q, E, d, setQ } = c, nodes = [picker(c)];
  if (d.mode === 'empty') return [...nodes, el('div', { class: 'card' }, el('div', { class: 'empty', id: 'zsEmpty' }, 'Wybierz co najmniej dwa produkty (albo rodzinę, kategorię, producenta), aby zestawić je obok siebie w wybranych okresach.'))];
  if (d.mode === 'noperiods' || !d.periods || !d.periods.length) return [...nodes, el('div', { class: 'card' }, el('div', { class: 'empty', id: 'rpEmpty' }, 'Brak okresów do pokazania (rok jest w przyszłości). Zmień zakres lat w ustawieniach.'))];
  if (!anySales(d)) return [...nodes, el('div', { class: 'card' }, el('div', { class: 'empty', id: 'rpEmpty' }, 'Brak sprzedaży wybranych elementów w tych okresach przy ustawieniu „statusy: ' + c.statusPhrase().text + '”.'))];
  const P = d.periods, n = P.length, last = n - 1, I = d.items, m = Q.fm in MEAS ? Q.fm : 'value', sum = Q.sum === '1', fmt = MEAS[m][1];
  const mLabel = m === 'qty' ? pcsLabel(c.pcs) : MEAS[m][0], mTip = MEAS[m][2] + (m === 'qty' && c.pcs ? PCS_TIP : '');
  const roleTxt = i => P[i].label + ' (' + roleOf(i, n) + ')';
  const pi = pickPeriod(Q.zp, n), gword = { day: 'dniami', week: 'tygodniami', month: 'miesiącami' }[d.group];
  const M = zestawMatrix(d, m);
  // ── wykres
  const msel = el('select', { id: 'zsMeas', 'aria-label': 'Miara', title: 'Co pokazać na wykresie i w tabeli', onchange: ev => setQ({ fm: ev.target.value }, true) }, Object.entries(MEAS).map(([k, v]) => el('option', { value: k, selected: k === m, title: v[2] + (k === 'qty' && c.pcs ? PCS_TIP : '') }, k === 'qty' ? pcsLabel(c.pcs) : v[0])));
  const psel = n > 1 && !sum ? el('label', { class: 'field-inline', title: 'Który okres pokazać na wykresie elementów zestawu. Porównanie okresów włączysz przełącznikiem „Razem”.' }, 'Okres na wykresie', el('select', { id: 'zsPeriod', 'aria-label': 'Okres na wykresie', onchange: ev => setQ({ zp: Number(ev.target.value) === last ? '' : ev.target.value }, true) }, P.map((p, i) => el('option', { value: String(i), selected: i === pi }, roleTxt(i))))) : null;
  const sumBox = el('input', { type: 'checkbox', id: 'zsSum', checked: sum, onchange: ev => setQ({ sum: ev.target.checked ? '1' : '' }, true) });
  const colors = i => 'var(--tone-' + (i % 6 + 1) + ')';
  const ref = E.periods[sum ? last : pi] || E.periods[last], SL = slotLabels(d.group, ref);
  const nb = sum ? bucketCount(P) : Math.max(0, ...P[pi].series.map(s => s.buckets.length));
  let series, legend, title, drawsCur;
  if (sum) {
    series = P.map((p, i) => ({ name: roleTxt(i), values: sumBucketValues(p, m, nb), ...periodStyle(i, n) }));
    legend = P.map((p, i) => { const s = periodStyle(i, n); return el('span', { class: 'tip', title: p.label + ' (' + roleOf(i, n) + ', ' + rangeText(p.from, p.to) + '): ' + fmt(M.totals[i]) + ' — suma zestawu' }, el('i', { class: 'rp-swl', style: 'border-top:' + Math.min(s.w, 3) + 'px ' + (s.dash ? 'dashed' : 'solid') + ' ' + s.color, 'aria-hidden': 'true' }), p.label); });
    title = mLabel + ' — suma zestawu rok do roku'; drawsCur = true;
  } else {
    const p = P[pi];
    series = I.map((x, j) => ({ name: x.name, values: bucketValues(p.series[j], m, p.last, nb), color: colors(j), w: j === 0 ? 2.6 : 2, dash: j > 5 ? '6 4' : '' }));
    legend = I.map((x, j) => el('span', { class: 'tip', title: x.name + ': ' + fmt(M.rows[j].vs[pi]) + ' w okresie ' + p.label }, el('i', { class: 'rp-swl', style: 'border-top:3px solid ' + colors(j), 'aria-hidden': 'true' }), x.name));
    title = mLabel + ' ' + gword + ' — ' + p.label; drawsCur = pi === last;
  }
  const pl = E.periods[last] && E.periods[last].partial, partial = drawsCur && pl ? { k: P[last].last, label: 'do ' + pl.short, note: pl.note } : null;
  const chartCard = el('section', { class: 'card rp-card', id: 'zsChart' }, el('div', { class: 'rp-head' }, el('h2', null, title), el('span', { class: 'rp-grow' }), el('label', { class: 'field-inline' }, 'Miara', msel), psel,
    el('label', { class: 'menu-check', title: 'Zamiast linii dla każdego elementu pokaż jedną linię na okres: sumę całego zestawu, rok do roku (bieżący pełna, porównanie przerywana)' }, sumBox, el('span', null, 'Razem — suma zestawu rok do roku')),
    zoomButton(() => document.getElementById('zsLine'), title, () => document.getElementById('zsLegend'))),
    el('div', { class: 'rp-legend', id: 'zsLegend' }, ...legend),
    lineChart({ labels: Array.from({ length: nb }, (_, k) => SL.short(k)), series, fmt, id: 'zsLine', aria: 'Wykres liniowy: ' + title, titleOf: SL.full, partial }));
  // ── tabela
  const st = sortState(Q, 'zs', { sort: 'p' + last, dir: 'desc' });
  const sorted = sortRows(M.rows, st, sortValue);
  const th = (key, label, tip, num, fd) => sortTh({ label, sort: key, num, tip, tipHeader: tip !== label, firstDir: fd }, st, (k, dd) => setQ({ so: 'zs_' + k + ':' + dd }, true));
  const chgEl = v => el('td', { class: 'n ' + (v > 0 ? 'rp-up' : v < 0 ? 'rp-down' : '') }, pctFmt(v));
  const cell = (r, i) => {
    const v = r.vs[i], x = r.item;
    if (x.kind !== 'p' || m === 'value' || !v) return el('td', { class: 'n' }, v ? fmt(v) : '—');
    return el('td', { class: 'n' }, el('a', { href: ordersHref(x.id, x.name, P[i].from, P[i].to, d.statuses), title: 'Pokaż zamówienia z tym produktem w okresie ' + rangeText(P[i].from, P[i].to) + ' (filtry raportu: okres i statusy)' }, fmt(v)));
  };
  const tbl = el('table', { id: 'zsTable' }, el('thead', null, el('tr', null, th('name', 'Element', 'Produkt, kategoria albo producent z zestawu', false, 'asc'),
    ...P.map((p, i) => th('p' + i, p.label, mLabel + ' w okresie ' + p.label + ' (' + roleOf(i, n) + ', ' + rangeText(p.from, p.to) + '). ' + mTip, true, 'desc')),
    th('sum', 'Razem', mLabel + ' we wszystkich okresach razem', true, 'desc'),
    n > 1 ? th('chg', 'Zmiana', 'Zmiana: ' + mLabel + ' w okresie ' + P[last].label + ' (bieżący) kontra ' + P[last - 1].label + ' (porównanie). Puste, gdy w porównaniu było 0', true, 'desc') : null,
    th('share', 'Udział ' + P[last].label, 'Jaką część sumy miary „' + mLabel + '” całego zestawu w okresie ' + P[last].label + ' ma ten element', true, 'desc'))),
    el('tbody', null, sorted.map(r => el('tr', { 'data-key': r.item.key }, el('td', null, r.item.kind === 'p' ? el('a', { href: '#/produkty/' + encodeURIComponent(r.item.id), title: 'Karta produktu w panelu' }, r.item.name) : r.item.name, multBadge(r.item)),
      ...P.map((_, i) => cell(r, i)), el('td', { class: 'n' }, fmt(r.sum)), n > 1 ? chgEl(r.chg) : null,
      el('td', { class: 'n' }, (r.share * 100).toLocaleString('pl-PL', { maximumFractionDigits: 1 }) + '%', el('span', { class: 'rp-share', 'aria-hidden': 'true' }, el('span', { style: 'width:' + (r.share * 100).toFixed(1) + '%' })))))),
    el('tfoot', null, el('tr', { class: 'rp-total', id: 'zsTotal' }, el('th', { scope: 'row' }, 'Razem'), ...M.totals.map(v => el('td', { class: 'n' }, fmt(v))), el('td', { class: 'n' }, fmt(M.sumAll)), n > 1 ? chgEl(M.chg) : null, el('td', { class: 'n' }, M.cur ? '100%' : '—'))));
  const exportCols = [{ header: 'Element', type: 'text', width: 44 }, ...P.map(p => ({ header: mLabel + ' ' + p.label, type: 'number', width: 14 })), { header: 'Razem', type: 'number', width: 14 }, ...(n > 1 ? [{ header: 'Zmiana %', type: 'number', width: 10 }] : []), { header: 'Udział ' + P[last].label + ' %', type: 'number', width: 12 }];
  const r1 = v => (v == null ? null : Math.round(v * 10) / 10);
  const tableCard = el('section', { class: 'card rp-card', id: 'zsTableCard' }, el('div', { class: 'rp-head' }, el('h2', { class: 'tip', title: 'Wiersz = element zestawu, kolumny = okresy (' + mLabel + '). Uwaga: jeśli produkt jest w zestawie także przez kategorię albo producenta, jego sprzedaż liczy się w obu wierszach, więc „Razem” może się nakładać.' }, 'Zestawienie w okresach'), el('span', { class: 'rp-grow' }),
    downloadMenuButton('zsDl', () => ({ sheet: 'Zestaw', file: 'raport-zestaw-produktow', columns: exportCols,
      rows: M.rows.map(r => [r.item.name, ...r.vs, r.sum, ...(n > 1 ? [r1(r.chg)] : []), r1(r.share * 100)]), note: c.sentence() + ' · miara: ' + mLabel }), null, false, { cls: 'secondary', label: 'Pobierz', title: 'Pobierz zestawienie jako Excel albo CSV' })),
    el('div', { class: 'table-wrap' }, tbl));
  return [...nodes, chartCard, tableCard];
}
