// Raport licencji — sekcja 3 widoku orszaków: „Dane do poprawienia w Selly” (anomalie zakupów licencji, licencje bez danych,
// poziom cen klientów z licencją i korony / śpiewniki bez licencji — akcja licfix), filtry grup i eksport.
import { $, el, plural, store, norm, downloadMenuButton, copyToClipboard } from '../core/ui.js?v=ecf6eeb6';
import { api } from '../core/client.js?v=ecf6eeb6';
import { hooks, state, seasonLabel, commonParams, canonParams, panelClientUrl, orderLink, clientLink, SRC_FIELD, fix, WOJ_LABEL, WOJ, checkMenu, AN_LIMIT, statusName, asCards, foldDesc } from './licencjeWspolne.js?v=ecf6eeb6';

/**
 * „Licencje bez danych” — grupa w „Dane do poprawienia w Selly”: zamówienia licencji (liczone statusy), którym komentarze ani adres
 * zamówienia nie dają miejscowości, województwa lub podmiotu, albo których komentarz ma takie pole nieczytelne (rodzaj podmiotu — dodatkowy).
 * Dane z serwera (orszaki): noData [{ id, n, y, d, miss: [pola], bad?: [pola nieczytelne] }] (najnowsze, maks. 1000), noDataTotal.
 */
const MISS_LABEL = SRC_FIELD;
const missText = x => [x.miss.length ? 'brak: ' + x.miss.map(m => MISS_LABEL[m] || m).join(', ') : '',
  (x.bad || []).length ? 'nieczytelny komentarz: ' + x.bad.map(m => MISS_LABEL[m] || m).join(', ') : ''].filter(Boolean).join('; ');
// Filtry grupy (rok, czego brak, rodzaj problemu): stan w pamięci karty przeglądarki — po odświeżeniu zostaje; eksport bierze przefiltrowane wiersze
const ND_KEY = 'osa.lic.ndFilter';
const ndF = (() => { try { const v = JSON.parse(sessionStorage.getItem(ND_KEY) || '{}'); return { y: String(v.y || ''), miss: Array.isArray(v.miss) ? v.miss.filter(k => SRC_FIELD[k]) : [], kind: v.kind === 'miss' || v.kind === 'bad' ? v.kind : '' }; } catch (e) { return { y: '', miss: [], kind: '' }; } })();
const ndSave = () => { try { sessionStorage.setItem(ND_KEY, JSON.stringify(ndF)); } catch (e) { /* bez pamięci — filtry działają do odświeżenia */ } };
const ndActive = () => !!(ndF.y || ndF.miss.length || ndF.kind);
/** Wiersz pasuje do filtrów f (domyślnie bieżących): rok; „czego brak” = pole brakujące LUB nieczytelne (którekolwiek z zaznaczonych); rodzaj: tylko braki / tylko nieczytelne. */
function ndMatch(x, f = ndF) {
  if (f.y && String(x.y || '') !== f.y) return false;
  const miss = x.miss || [], bad = x.bad || [];
  if (f.kind === 'miss' && !miss.length) return false;
  if (f.kind === 'bad' && !bad.length) return false;
  if (f.miss.length) { const pool = f.kind === 'miss' ? miss : f.kind === 'bad' ? bad : miss.concat(bad); if (!f.miss.some(k => pool.includes(k))) return false; }
  return true;
}
const ndFilterItems = items => (ndActive() ? items.filter(it => ndMatch(it.nd)) : items);
const noDataSort = { key: 'd', dir: -1 };
const ND_KIND = [['', 'Wszystkie', 'Braki i nieczytelne pola razem'],
  ['miss', 'Braki', 'Tylko braki — pola nie ma ani w komentarzu do licencji, ani w adresie zamówienia'],
  ['bad', 'Nieczytelne', 'Tylko nieczytelne — komentarz zawiera pole, ale nie da się go pewnie odczytać (nie zgadujemy)']];
/**
 * Pasek filtrów grupy (wzór: chipy z liczbą jak w Zamówieniach, segment `.seg`): rok i „czego brak” jako chipy, rodzaj jako segment.
 * Liczba przy opcji = ile licencji zostanie po jej wybraniu przy pozostałych filtrach; opcja bez wyników jest wyłączona (z wyjaśnieniem).
 */
function noDataFilters(all, years, shown, onChange) {
  const rows = all.map(it => it.nd);
  const count = over => { const f = { ...ndF, ...over }; return rows.filter(x => ndMatch(x, f)).length; };
  // Po zmianie widok rysuje się od nowa — fokus wraca na tę samą opcję (praca z klawiatury)
  const apply = (over, focusKey) => {
    Object.assign(ndF, over); ndSave(); onChange();
    const b = document.querySelector('.nd-filters [data-nd="' + focusKey + '"]');
    if (b) b.focus({ preventScroll: true });
  };
  const opt = (key, label, on, tip, over, chip = true) => {
    const n = count(over), off = !on && !n;
    return el('button', { type: 'button', class: chip ? 'chip' : null, 'data-nd': key, 'aria-pressed': String(on), disabled: off,
      title: tip + (off ? ' — przy pozostałych filtrach nie ma takich licencji' : ''), onclick: () => apply(over, key) },
      label, el('span', { class: 'ord-n' }, String(n)));
  };
  const group = (label, tip, ctl) => [el('span', { class: 'nd-lab tip', title: tip }, label), ctl];
  const yearOpts = el('div', { class: 'nd-opts', role: 'group', 'aria-label': 'Rok licencji' },
    opt('y:', 'Wszystkie', !ndF.y, 'Licencje ze wszystkich lat', { y: '' }),
    years.map(y => opt('y:' + y, y, ndF.y === y, 'Tylko licencje na rok ' + y, { y: ndF.y === y ? '' : y })));
  const missOpts = el('div', { class: 'nd-opts', role: 'group', 'aria-label': 'Czego brak' },
    Object.keys(SRC_FIELD).map(k => {
      const on = ndF.miss.includes(k);
      return opt('m:' + k, SRC_FIELD[k], on, 'Licencje, którym brakuje pola „' + SRC_FIELD[k] + '” albo jest ono nieczytelne' + (on ? ' — kliknij, aby zdjąć' : ''),
        { miss: on ? ndF.miss.filter(m => m !== k) : ndF.miss.concat(k) });
    }));
  const kindSeg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Rodzaj problemu' },
    ND_KIND.map(([v, label, tip]) => opt('k:' + v, label, ndF.kind === v, tip, { kind: v }, false)));
  return el('div', { class: 'nd-filters' },
    el('div', { class: 'nd-groups' },
      years.length > 1 ? group('Rok licencji', 'Pokaż tylko licencje kupione na wybrany rok', yearOpts) : null,
      group('Czego brak', 'Pola danych orszaku do uzupełnienia. Kilka zaznaczonych = licencje, którym brakuje któregokolwiek z nich (albo jest nieczytelne w komentarzu).', missOpts),
      group('Rodzaj', 'Brak — pola nie ma ani w komentarzu do licencji, ani w adresie zamówienia. Nieczytelne — komentarz zawiera pole, ale nie da się go pewnie odczytać.', kindSeg)),
    el('div', { class: 'nd-sum' },
      el('span', { class: 'tip', id: 'ndCount', title: 'Ile licencji spełnia filtry / ile jest w grupie. „Pobierz tę grupę” pobiera tylko te spełniające filtry.' },
        el('b', null, String(shown)), ' z ' + all.length + ' licencji'),
      ndActive() ? el('button', { type: 'button', class: 'ghost small', id: 'ndClear', title: 'Pokaż całą grupę — zdejmij rok, „czego brak” i rodzaj',
        onclick: () => apply({ y: '', miss: [], kind: '' }, 'y:') }, 'Wyczyść filtry') : null));
}
function noDataTable(all, full, onShowAll, onChange) {
  const years = [...new Set(all.map(it => String(it.nd.y || '')).filter(Boolean))].sort().reverse();
  if (ndF.y && !years.includes(ndF.y)) ndF.y = '';
  const list = ndFilterItems(all).map(it => it.nd);
  const lim = full ? list.length : Math.min(list.length, AN_LIMIT);
  const bar = noDataFilters(all, years, list.length, onChange);
  const COLS = [
    ['n', 'Zamówienie', 'Numer zamówienia z licencją — link otwiera je w panelu Selly'],
    ['d', 'Data', 'Data zamówienia', -1],
    ['y', 'Licencja', 'Rok licencji kupionej w zamówieniu', -1],
    ['miss', 'Do poprawienia', 'Czego brakuje (komentarz zamówienia ani adres nie podają) albo które pole komentarza jest nieczytelne — nie zgadujemy'],
  ];
  const table = el('table', { class: 'nodata-table' });
  const draw = () => {
    const { key, dir } = noDataSort;
    const val = x => key === 'miss' ? missText(x) : key === 'y' ? Number(x.y) || 0 : String(x[key] || '');
    const rows = list.slice().sort((a, b) => (val(a) < val(b) ? -dir : val(a) > val(b) ? dir : 0)).slice(0, lim);
    table.replaceChildren(
      el('thead', null, el('tr', null, COLS.map(([k, label, tip, firstDir]) => {
        const on = key === k;
        return el('th', { 'aria-sort': on ? (dir > 0 ? 'ascending' : 'descending') : 'none' },
          el('button', { type: 'button', class: 'tip', title: tip + '\n\n' + (on ? 'Kliknij, aby odwrócić kolejność' : 'Kliknij, aby posortować'),
            onclick: () => { noDataSort.dir = on ? -dir : firstDir || 1; noDataSort.key = k; draw(); } }, label + (on ? (dir > 0 ? ' ↑' : ' ↓') : '')));
      }))),
      el('tbody', null, rows.map(x => el('tr', null,
        el('td', null, orderLink(x.id, x.n || x.id)),
        el('td', { class: 'nw' }, x.d || ''),
        el('td', null, String(x.y || '')),
        el('td', null, missText(x))))));
    asCards(table, COLS.map(c => c[1]));
  };
  draw();
  return el('div', null, bar, list.length ? el('div', { class: 'table-wrap' }, table) : el('p', { class: 'muted' }, 'Żadna licencja nie spełnia filtrów.'),
    list.length > lim ? el('div', { style: 'padding-top:12px' }, el('button', { type: 'button', class: 'link', onclick: onShowAll }, 'Pokaż wszystkie (' + list.length + ')')) : null);
}

// ─── „Dane do poprawienia”: poziom cen klientów z licencją (L1) i korony / śpiewniki / zlokalizowane bez licencji (L2) ───
//
// Dane z Workera (akcja licfix, panel/worker/src/lib/licFix.js) — liczone w D1 osobno od zestawienia orszaków (zależą od roku licencji
// i liczonych statusów), pobierane po wyświetleniu zestawienia. Apps Script (zapas) ich nie liczy — wtedy krótka informacja zamiast grup.
const LV_NAME = { 0: 'detaliczny', 1: 'rabatowy 1', 2: 'rabatowy 2', 3: 'rabatowy 3' };
const lvText = lv => (lv === null || lv === undefined ? 'bez konta' : LV_NAME[lv] || 'poziom ' + lv);
const KIND_NAME = { k: 'korony', s: 'śpiewniki', l: 'zlokalizowane', o: 'inne z tych kategorii' };
const KIND_TIP = {
  k: 'Produkty z kategorii koron (nazwa z „korona”)', s: 'Produkty z kategorii śpiewników (nazwa ze „śpiewnik”)',
  l: 'Produkty zlokalizowane: z kategorii „Produkty zlokalizowane” albo z „lokalizacja” w nazwie (np. „Korona OTK + lokalizacja”)',
  o: 'Inne produkty z kategorii koron i śpiewników (nazwa nie mówi, czy to korona, czy śpiewnik)',
};
function loadFix(Y) {
  const p = commonParams();
  if (p.error) return;
  const params = { year: Number(Y), statusIds: p.statusIds }, key = canonParams(params);
  if (fix.key === key && (fix.data || fix.loading || fix.error)) return;
  Object.assign(fix, { key, Y: Number(Y), data: null, error: '', loading: true });
  api('licfix', params).then(r => { if (fix.key === key) Object.assign(fix, { data: r, loading: false }); })
    .catch(err => { if (fix.key === key) Object.assign(fix, { error: String((err && err.message) || err).slice(0, 200), loading: false }); })
    .then(() => {
      const box = $('anomalies');
      if (fix.key === key && box && state.orszaki && state.view === 'orszaki') box.closest('.card').replaceWith(renderAnomalies(fix.Y));
    });
}
// Filtry grup (stan w pamięci karty, jak „Licencje bez danych”): L1 — poziom cen (domyślnie detaliczny: to jest do poprawienia); L2 — rodzaj produktów, licencja złożona
const ssGet = (k, d) => { try { return Object.assign({}, d, JSON.parse(sessionStorage.getItem(k) || '{}')); } catch (e) { return Object.assign({}, d); } };
const ssSet = (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* bez pamięci — filtry działają do odświeżenia */ } };
const LV_KEY = 'osa.lic.lvFilter', NL_KEY = 'osa.lic.nlFilter';
const lvF = ssGet(LV_KEY, { lv: '0' });
if (!['', '0', '1', '2', '3', 'none'].includes(String(lvF.lv))) lvF.lv = '0';
const nlF = ssGet(NL_KEY, { k: [], pl: '' });
nlF.k = Array.isArray(nlF.k) ? nlF.k.filter(k => KIND_NAME[k]) : [];
if (!['', 'placed', 'none'].includes(nlF.pl)) nlF.pl = '';
const lvMatch = (x, f = lvF) => !f.lv || (f.lv === 'none' ? x.lv === null || x.lv === undefined : String(x.lv) === String(f.lv));
const nlMatch = (x, f = nlF) => (!f.k.length || f.k.some(k => x.kinds.includes(k))) && (!f.pl || (f.pl === 'placed' ? !!x.placed : !x.placed));
const fxItems = (g, items) => (g.key === 'lvl' ? items.filter(it => lvMatch(it.fx)) : g.key === 'nolic' ? items.filter(it => nlMatch(it.fx)) : items);

/** Chip / przycisk segmentu z liczbą (wzór noDataFilters): liczba = ilu zostanie po wybraniu; opcja bez wyników wyłączona. */
function fxOpt(id, label, on, tip, n, apply, chip = true) {
  const off = !on && !n;
  return el('button', { type: 'button', class: chip ? 'chip' : null, 'data-fx': id, 'aria-pressed': String(on), disabled: off,
    title: tip + (off ? ' — przy pozostałych filtrach nie ma takich klientów' : ''), onclick: () => apply(id) },
    label, el('span', { class: 'ord-n' }, String(n)));
}
function fxBar(groups, shown, all, active, clear, countId) {
  return el('div', { class: 'nd-filters' },
    el('div', { class: 'nd-groups' }, groups.map(([label, tip, ctl]) => [el('span', { class: 'nd-lab tip', title: tip }, label), ctl])),
    el('div', { class: 'nd-sum' },
      el('span', { class: 'tip', id: countId, title: 'Ilu klientów spełnia filtry / ilu jest w grupie. „Pobierz tę grupę” pobiera tylko tych spełniających filtry.' },
        el('b', null, String(shown)), ' z ' + all + ' ' + plural(all, 'klienta', 'klientów', 'klientów')),
      active ? el('button', { type: 'button', class: 'ghost small', id: countId + 'Clear', title: 'Pokaż całą grupę — zdejmij filtry', onclick: clear }, 'Wyczyść filtry') : null));
}
/** Tabela grupy z sortowaniem nagłówkiem (klik — sortuj, ponowny — odwróć; puste na końcu); cols: [klucz, etykieta, tooltip, pierwszy kierunek, wartość]. */
function fxTable(cls, list, cols, sortSt, rowOf, lim) {
  const table = el('table', { class: 'fix-table ' + cls });
  const draw = () => {
    const { key, dir } = sortSt, val = (cols.find(c => c[0] === key) || cols[0])[4];
    const rows = list.slice().sort((a, b) => {
      const va = val(a), vb = val(b);
      if (va === '' || vb === '') return va === vb ? 0 : va === '' ? 1 : -1;
      return va < vb ? -dir : va > vb ? dir : 0;
    }).slice(0, lim);
    table.replaceChildren(
      el('thead', null, el('tr', null, cols.map(([k, label, tip, firstDir]) => {
        const on = key === k;
        return el('th', { 'aria-sort': on ? (dir > 0 ? 'ascending' : 'descending') : 'none' },
          el('button', { type: 'button', class: 'tip', title: tip + '\n\n' + (on ? 'Kliknij, aby odwrócić kolejność' : 'Kliknij, aby posortować'),
            onclick: () => { sortSt.dir = on ? -dir : firstDir || 1; sortSt.key = k; draw(); } }, label + (on ? (dir > 0 ? ' ↑' : ' ↓') : '')));
      }))),
      el('tbody', null, rows.map(rowOf)));
    asCards(table, cols.map(c => c[1]));
  };
  draw();
  return table;
}
const fxClient = x => (x.c
  ? el('a', { href: panelClientUrl(x.c), class: 'fx-client', title: 'Otwórz kartę klienta w panelu OSA' }, x.name || 'klient ' + x.c)
  : el('span', { title: 'Zakup bez konta klienta w sklepie (gość) — nie ma karty klienta ani poziomu cen' }, x.name || 'gość', el('span', { class: 'muted small' }, ' (bez konta)')));
const fxWoj = x => (x.woj ? el('span', null, WOJ_LABEL[x.woj] || x.woj,
  x.wsrc === 'a' ? el('span', { class: 'tag', style: 'margin-left:6px', title: 'Województwo wg kodu pocztowego z adresu zamówienia — klient nie ma województwa w notatce orszaku' }, 'adres') : null)
  : el('span', { class: 'muted', title: 'Brak województwa w notatce klienta i w adresie zamówienia' }, '—'));
const fxOrders = os => el('span', null, os.map((o, i) => [i ? ', ' : null, orderLink(o.id, o.n || o.id)]));
const fxName = x => norm(x.name || '');
const fxWojName = x => WOJ_LABEL[x.woj] || x.woj || '';
const lvSort = { key: 'd', dir: -1 }, nlSort = { key: 'd', dir: -1 };
const showMore = (list, lim, onShowAll) => (list.length > lim ? el('div', { style: 'padding-top:12px' },
  el('button', { type: 'button', class: 'link', onclick: onShowAll }, 'Pokaż wszystkich (' + list.length + ')')) : null);
const fxFocus = (gid, id) => { const b = document.querySelector('#' + gid + ' [data-fx="' + id + '"]'); if (b) b.focus({ preventScroll: true }); };

function lvlTable(all, full, onShowAll, rerender) {
  const rows = all.map(it => it.fx), list = rows.filter(x => lvMatch(x)), lim = full ? list.length : Math.min(list.length, AN_LIMIT);
  const apply = (over, id) => { Object.assign(lvF, over); ssSet(LV_KEY, lvF); rerender(); fxFocus('an-lvl', id); };
  const LV_OPTS = [['', 'Wszyscy', 'Wszyscy klienci, którzy kupili licencję'], ['0', 'Detaliczny', 'Klienci z detalicznym poziomem cen — zwykle do zmiany na rabatowy'],
    ['1', 'Rabatowy 1', 'Poziom cen: rabaty — poziom 1'], ['2', 'Rabatowy 2', 'Poziom cen: rabaty — poziom 2'], ['3', 'Rabatowy 3', 'Poziom cen: rabaty — poziom 3'],
    ['none', 'Bez konta', 'Zakup bez konta klienta (gość) — nie ma poziomu cen']];
  const opts = el('div', { class: 'nd-opts', role: 'group', 'aria-label': 'Poziom cen' },
    LV_OPTS.map(([v, label, tip]) => fxOpt('lv:' + v, label, String(lvF.lv) === v, tip, rows.filter(x => lvMatch(x, { lv: v })).length, id => apply({ lv: v }, id))));
  const bar = fxBar([['Poziom cen', 'Aktualny poziom cen klienta w Selly (karta klienta → „Poziom cen”). Domyślnie pokazujemy detaliczny — klienci z licencją zwykle powinni mieć poziom rabatowy.', opts]],
    list.length, rows.length, lvF.lv !== '', () => apply({ lv: '' }, 'lv:'), 'lvCount');
  const COLS = [
    ['name', 'Klient', 'Klient, który kupił licencję — link otwiera jego kartę w panelu OSA (tam zmienisz poziom cen)', 1, fxName],
    ['woj', 'Województwo', 'Z notatki orszaku klienta, a bez niej z kodu pocztowego zamówienia (znacznik „adres”)', 1, fxWojName],
    ['lv', 'Poziom cen', 'Aktualny poziom cen klienta w Selly: detaliczny albo rabatowy 1 / 2 / 3', 1, x => (x.lv === null || x.lv === undefined ? '' : x.lv)],
    ['orders', 'Zamówienia licencji', 'Zamówienia z licencją na ten rok (liczone statusy, bez „złożone, potwierdzone przez klienta”) — link otwiera zamówienie w panelu OSA', -1, x => x.orders.length],
    ['d', 'Data', 'Data najnowszego zamówienia licencji', -1, x => x.d || ''],
  ];
  const lvCell = x => (x.lv === 0 ? el('span', { class: 'tag bad', style: 'margin-left:0', title: 'Detaliczny poziom cen — klient z licencją zwykle powinien mieć poziom rabatowy' }, 'detaliczny')
    : x.lv === null || x.lv === undefined ? el('span', { class: 'muted', title: 'Zakup bez konta klienta — nie ma poziomu cen' }, 'bez konta')
      : el('span', { title: 'Rabaty — poziom ' + x.lv + (x.disc ? '; indywidualny rabat ' + x.disc + '%' : '') }, lvText(x.lv)));
  const table = fxTable('fix-lvl', list, COLS, lvSort, x => el('tr', { class: x.lv === 0 ? 'fx-hl' : null },
    el('td', null, fxClient(x)), el('td', null, fxWoj(x)), el('td', null, lvCell(x)), el('td', null, fxOrders(x.orders)), el('td', { class: 'nw' }, x.d || '')), lim);
  return el('div', null, bar, list.length ? el('div', { class: 'table-wrap' }, table) : el('p', { class: 'muted' }, 'Żaden klient nie spełnia filtrów.'), showMore(list, lim, onShowAll));
}

function nolicTable(all, full, onShowAll, rerender) {
  const rows = all.map(it => it.fx), list = rows.filter(x => nlMatch(x)), lim = full ? list.length : Math.min(list.length, AN_LIMIT);
  const apply = (over, id) => { Object.assign(nlF, over); ssSet(NL_KEY, nlF); rerender(); fxFocus('an-nolic', id); };
  const count = over => rows.filter(x => nlMatch(x, { ...nlF, ...over })).length;
  const kinds = ['k', 's', 'l', 'o'].filter(k => rows.some(x => x.kinds.includes(k)));
  const kindOpts = el('div', { class: 'nd-opts', role: 'group', 'aria-label': 'Co kupił' }, kinds.map(k => {
    const on = nlF.k.includes(k), next = on ? nlF.k.filter(m => m !== k) : nlF.k.concat(k);
    return fxOpt('k:' + k, KIND_NAME[k], on, KIND_TIP[k] + (on ? ' — kliknij, aby zdjąć' : ''), count({ k: next }), id => apply({ k: next }, id));
  }));
  const PL_OPTS = [['', 'Wszyscy', 'Wszyscy kupujący bez licencji'], ['none', 'Bez zamówienia licencji', 'Nie złożyli żadnego zamówienia licencji na ten rok'],
    ['placed', 'Licencja złożona', 'Mają zamówienie licencji tylko w statusie „złożone, potwierdzone przez klienta” (jeszcze nie kupione)']];
  const plSeg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Zamówienie licencji' },
    PL_OPTS.map(([v, label, tip]) => fxOpt('pl:' + v, label, nlF.pl === v, tip, count({ pl: v }), id => apply({ pl: v }, id), false)));
  const bar = fxBar([['Co kupił', 'Rodzaj kupionych produktów. Kilka zaznaczonych = klienci, którzy kupili którykolwiek z nich.', kindOpts],
    ['Licencja', 'Czy klient ma zamówienie licencji, które nie jest jeszcze kupione (status „złożone, potwierdzone przez klienta”)', plSeg]],
  list.length, rows.length, !!(nlF.k.length || nlF.pl), () => apply({ k: [], pl: '' }, 'pl:'), 'nlCount');
  const COLS = [
    ['name', 'Klient', 'Kupujący — link otwiera kartę klienta w panelu OSA; „bez konta” = zakup jako gość', 1, fxName],
    ['woj', 'Województwo', 'Z notatki orszaku klienta, a bez niej z kodu pocztowego zamówienia (znacznik „adres”)', 1, fxWojName],
    ['prods', 'Kupione produkty', 'Korony, śpiewniki i produkty zlokalizowane kupione w tym sezonie (łączna liczba sztuk z zamówień)', 1, x => norm((x.prods[0] || {}).name || '')],
    ['orders', 'Zamówienia', 'Zamówienia z tymi produktami (liczone statusy, bieżący sezon) — link otwiera zamówienie w panelu OSA', -1, x => x.orders.length],
    ['d', 'Data', 'Data najnowszego z tych zamówień', -1, x => x.d || ''],
  ];
  const prodCell = x => el('div', { class: 'stack' }, x.prods.slice(0, 6).map(p => el('span', { title: KIND_TIP[p.k] }, p.name + (p.q ? ' ×' + p.q : ''))),
    x.prods.length > 6 ? el('span', { class: 'muted small', title: x.prods.slice(6).map(p => p.name).join(', ') }, '+ ' + (x.prods.length - 6) + ' więcej') : null);
  const table = fxTable('fix-nolic', list, COLS, nlSort, x => el('tr', null,
    el('td', null, fxClient(x), x.placed ? el('div', { class: 'cell-sub' },
      el('span', { class: 'tag', title: 'Zamówienie licencji tylko w statusie „złożone, potwierdzone przez klienta” — jeszcze nie kupione' }, 'licencja złożona'), ' ', fxOrders(x.placed)) : null),
    el('td', null, fxWoj(x)), el('td', null, prodCell(x)), el('td', null, fxOrders(x.orders)), el('td', { class: 'nw' }, x.d || '')), lim);
  return el('div', null, bar, list.length ? el('div', { class: 'table-wrap' }, table) : el('p', { class: 'muted' }, 'Żaden klient nie spełnia filtrów.'), showMore(list, lim, onShowAll));
}
const FX_TABLES = { lvl: lvlTable, nolic: nolicTable };
// ─── Do sprawdzenia: anomalie w danych ─────────────────────────────────────
//
// Liczone po stronie strony z orszak.licOrders (wszystkie zakupy licencji połączone z orszakiem,
// także w nieliczonych statusach). To lista kontroli jakości danych — nie zależy od kryteriów
// aktywności ani od pomijanych tagów.

// excl: grupy pominięte w głównym „Pobierz” (menu „Grupy w pliku”) — zapamiętywane
const an = { open: new Set(), full: new Set(), excl: new Set(store('otk-an-excl') || []) };
const EARLY_STATUS = /zlozon|nowe\b|nowy\b|oczekuj|niepotwierdz|w trakcie|przyjet/;
const CANCEL_STATUS = /anul|odrzuc|zwrot|zwroc|usuni/;
const VIA = { a: 'konto', e: 'e-mail', p: 'telefon', g: 'gość' };
const clientIdOf = e => { const m = /^c(\d+)$/.exec(e.id || ''); return m ? m[1] : ''; };
const uniqOrders = os => { const seen = new Set(); return os.filter(o => !seen.has(o.id) && seen.add(o.id)); };

const gCount = g => (g.n !== undefined ? g.n : g.items.length);
function computeAnomalies(Y) {
  const defs = [
    { key: 'multi', sev: 'warn', short: 'Kilka zakupów', title: 'Kilka zakupów licencji ' + Y + ' u jednego orszaku',
      why: 'Co najmniej dwa różne zamówienia z licencją ' + Y + ' w liczonych statusach przypisano do jednego orszaku. Raport liczy orszak raz.' },
    { key: 'qty', sev: 'info', short: 'Kilka sztuk', title: 'Kilka sztuk licencji w jednym zamówieniu',
      why: 'Zamówienie zawiera więcej niż jedną licencję ' + Y + ' — to może być zakup dla kilku orszaków.' },
    { key: 'uncounted', sev: 'warn', short: 'Status się nie liczy', title: 'Licencja w statusie, który się nie liczy',
      why: 'Zamówienie z licencją ' + Y + ' ma status wyłączony z zakupów (np. „Nieopłacone – Dostarczone”) i nie wchodzi do raportu. Anulowane i zwrócone pomijamy.' },
    { key: 'noreg', sev: 'warn', short: 'Bez notatki orszaku', title: 'Licencja bez notatki orszaku',
      why: 'Orszak kupił licencję ' + Y + ', ale nie łączy się z klientem z notatką orszaku (konto, e-mail, telefon) — tagi z notatki go nie obejmą.' },
    { key: 'phone', sev: 'info', short: 'Tylko po telefonie', title: 'Połączone tylko po telefonie',
      why: 'Zamówienie z licencją ' + Y + ' dopasowano do orszaka wyłącznie po numerze telefonu (nie po koncie ani e-mailu) — dopasowanie bywa błędne.' },
    { key: 'nodata', sev: 'info', short: 'Licencje bez danych', title: 'Licencje bez danych orszaku',
      why: 'Zamówienia licencji (liczone statusy, wszystkie lata), w których komentarze (do licencji, klienta) ani adres nie podają miejscowości, województwa lub podmiotu, ' +
        'albo komentarz ma pole nieczytelne. Raport nie uzupełnia ich z notatki klienta — popraw komentarz lub adres w zamówieniu.' },
  ];
  const G = Object.fromEntries(defs.map(d => [d.key, Object.assign(d, { items: [] })]));
  for (const e of state.orszaki.orszaki) {
    const lo = e.licOrders || [];
    const licY = lo.filter(o => o.y === Y);
    const counted = uniqOrders(licY.filter(o => !o.x));
    if (counted.length >= 2) {
      const anyM = counted.some(o => o.m);
      const early = counted.filter(o => EARLY_STATUS.test(norm(statusName(o.st))));
      let action;
      if (!anyM && early.length && early.length < counted.length) {
        action = 'Prawdopodobny duplikat — rozważ anulowanie niepotwierdzonego zamówienia (' + early.map(o => '#' + o.n).join(', ') + ').';
      } else if (anyM) {
        action = 'Jeden klient, kilka e-maili — możliwe kilka orszaków jednego organizatora (raport liczy orszak raz). Sprawdź, czy to jeden orszak.';
      } else {
        action = 'Dwa zakupy z tego samego e-maila — duplikat albo licencje dla kilku orszaków. Sprawdź zamówienia; duplikat anuluj.';
      }
      G.multi.items.push({ e, orders: counted, action });
    }
    const qty = uniqOrders(licY.filter(o => !o.x && o.q > 1));
    if (qty.length) G.qty.items.push({ e, orders: qty, action: 'Sprawdź, dla ilu orszaków kupiono licencje; w razie potrzeby załóż osobne konta lub notatki.' });
    const unc = uniqOrders(licY.filter(o => o.x && !CANCEL_STATUS.test(norm(statusName(o.st)))));
    if (unc.length) G.uncounted.items.push({ e, orders: unc, action: 'Sprawdź w Selly, czy zamówienie jest opłacone; jeśli tak — zmień status na liczony albo włącz ten status w ustawieniach zaawansowanych.' });
    if (counted.length && !e.reg) {
      G.noreg.items.push({ e, orders: counted, action: 'Sprawdź, czy kupujący to znany orszak — załóż konto albo dopisz notatkę orszaku (tagi) u właściwego klienta w Selly.' });
    }
    const ph = uniqOrders(licY.filter(o => !o.x && o.v === 'p'));
    if (ph.length) G.phone.items.push({ e, orders: ph, action: 'Zweryfikuj, czy zamówienie na pewno należy do tego orszaka (ten sam telefon może mieć kilku organizatorów).' });
  }
  // tylko licencje na bieżący rok licencyjny (Y) — poprzednich lat nie da się już poprawić z pożytkiem dla tego sezonu (decyzja właściciela 2026-12-01)
  const ndAll = (state.orszaki && state.orszaki.noData) || [], nd = ndAll.filter(x => String(x.y) === String(Y)), ndTotal = nd.length;
  G.nodata.title = 'Licencje ' + Y + ' bez danych orszaku'; G.nodata.items = nd.map(x => ({ e: {}, orders: [], nd: x, action: 'Uzupełnij w zamówieniu w Selly komentarz do licencji (miejscowość, województwo, podmiot) albo adres.' }));
  if (ndTotal > nd.length) G.nodata.why += ' Pokazano ' + nd.length + ' najnowszych z ' + ndTotal + '.';
  // L1 / L2 — z akcji licfix (dla tego samego roku licencji); liczba w nagłówku L1 = klienci z detalicznym poziomem cen (to jest do poprawienia)
  const F = fix.data && fix.Y === Number(Y) ? fix.data : null;
  if (F) {
    const placedName = (F.placed || []).length ? '„' + F.placed.join('”, „') + '”' : '„złożone, potwierdzone przez klienta”';
    defs.push({ key: 'lvl', sev: 'warn', short: 'Licencja, cena detaliczna', title: 'Klienci z licencją ' + Y + ' a poziom cen',
      why: 'Klienci, którzy kupili licencję ' + Y + ' (zamówienie w liczonym statusie innym niż ' + placedName + '), z aktualnym poziomem cen w Selly. ' +
        'Liczba = klienci z poziomem detalicznym — zwykle do zmiany na rabatowy w karcie klienta.',
      n: (F.lvl || []).filter(x => x.lv === 0).length,
      items: (F.lvl || []).map(x => ({ e: {}, orders: [], fx: x, action: x.lv === 0 ? 'Sprawdź poziom cen w karcie klienta — klient z licencją ma ceny detaliczne.' : '' })) });
    defs.push({ key: 'nolic', sev: 'warn', short: 'Korony bez licencji', title: 'Korony, śpiewniki, produkty zlokalizowane bez licencji ' + Y,
      why: 'Klienci, którzy w sezonie ' + seasonLabel(Number(Y)) + ' (od 1 lipca ' + (Y - 1) + ') kupili produkty z kategorii koron, śpiewników lub produktów zlokalizowanych ' +
        '(albo z „lokalizacja” w nazwie), a nie kupili licencji ' + Y + ' (ani na to konto, ani z tego e-maila). Liczone statusy zamówień.',
      items: (F.nolic || []).map(x => ({ e: {}, orders: [], fx: x, action: x.placed ? 'Zamówienie licencji czeka w statusie złożonym — sprawdź płatność.' : 'Sprawdź, czy klient potrzebuje licencji ' + Y + '.' })) });
    for (const [k, t] of [['lvl', F.lvlTotal], ['nolic', F.nolicTotal]]) {
      const g = defs.find(d => d.key === k);
      if (t > g.items.length) g.why += ' Pokazano ' + g.items.length + ' najnowszych z ' + t + '.';
    }
  }
  const groups = defs.filter(d => d.items.length);
  return { Y, groups, total: groups.reduce((n, g) => n + gCount(g), 0) };
}

function anomalyItem(it) {
  const e = it.e;
  const cid = clientIdOf(e);
  const place = [e.org, e.town, WOJ_LABEL[e.woj]].filter(Boolean).join(' · ');
  return el('div', { class: 'an-item' },
    el('div', null,
      el('span', { class: 'cell-name' }, e.name || e.email || e.id || '—'),
      place ? el('span', { class: 'muted small' }, ' · ' + place) : null,
      cid ? [' ', clientLink(cid, 'klient ' + cid)] : null),
    e.email || e.phone ? el('div', { class: 'cell-sub' }, [e.email, e.phone].filter(Boolean).join(' · ')) : null,
    it.note ? el('div', { class: 'cell-sub' }, it.note) : null,
    it.orders.length ? el('div', { class: 'an-orders' }, it.orders.map(o => el('span', { class: 'an-order' },
      orderLink(o.id, '#' + (o.n || o.id)),
      el('span', { class: 'muted' }, statusName(o.st) + ' · ' + o.d),
      o.q > 1 ? el('span', null, '×' + o.q) : null,
      o.m ? el('span', { class: 'muted', title: 'E-mail w zamówieniu różni się od e-maila orszaka' }, 'inny e-mail') : null,
      el('span', { class: 'muted', title: 'Jak połączono zamówienie z orszakiem' }, '(' + (VIA[o.v] || o.v) + ')')))) : null,
    el('div', { class: 'an-action' }, it.action));
}

// Pisownia rozpoznawana przez parser komentarza zamówienia (shared/licences.js): etykiety z LIC_LABELS, województwa (LIC_WOJ_STEMS), rodzaje (LIC_KIND_STEMS → nazwa)
const HOW_KINDS = ['parafia', 'kuria', 'inna organizacja religijna', 'fundacja', 'stowarzyszenie', 'instytucja kultury', 'jednostka samorządu terytorialnego i in.', 'szkoła', 'podmiot edukacyjny'];
const HOW_TEMPLATE = 'Miejscowość: …; Województwo: …; Nazwa podmiotu: …; Rodzaj podmiotu: …';

/** Zwijany panel „Jak wpisywać dane w zamówieniu licencji” (tylko podpowiedź, nic nie zapisuje). */
function howToPanel() {
  const chips = list => el('div', { class: 'how-list' }, list.map(x => el('code', { class: 'how-chip' }, x)));
  return el('details', { class: 'an-group how-to', id: 'howTo' },
    el('summary', null, el('span', { class: 'tip', title: 'Wzór komentarza zamówienia licencji, który raport czyta bezbłędnie — pomaga uniknąć grupy „Licencje bez danych”' }, 'Jak wpisywać dane w zamówieniu licencji')),
    el('div', { class: 'an-body' },
      el('p', { class: 'muted small' }, 'Wpisz w komentarzu pozycji licencji w Selly cztery dane, każdą z etykietą i średnikiem. Raport rozpozna je wtedy na pewno, a orszak trafi do właściwego województwa.'),
      el('div', { class: 'toolbar', style: 'margin-top:0' },
        el('code', { id: 'howTpl', class: 'how-tpl', title: 'Wzór do skopiowania — zamiast „…” wpisz dane orszaku' }, HOW_TEMPLATE),
        el('button', { type: 'button', class: 'secondary small', id: 'howCopy', title: 'Kopiuje wzór do schowka', onclick: () => copyToClipboard(HOW_TEMPLATE, null, 'Skopiowano wzór', 'anToast') }, 'Kopiuj wzór')),
      el('p', { class: 'small' }, el('b', { class: 'tip', title: 'Wielkość liter i polskie znaki nie mają znaczenia (łódzkie = lodzkie)' }, 'Województwo'), ' — jedno z 16:'),
      chips(WOJ.filter(w => w[0] !== 'inne - zagranica').map(w => w[1])),
      el('p', { class: 'small' }, el('b', { class: 'tip', title: 'Inny zapis zostanie odczytany jako wpisany, ale nie trafi do żadnej z kategorii' }, 'Rodzaj podmiotu'), ' — jeden z:'),
      chips(HOW_KINDS),
      el('p', { class: 'muted small' }, 'Miejscowość bez dopisków („Kraków”, nie „Kraków, ul. Długa 5”). Nie wstawiaj średnika ani znaku | w wartościach — rozdzielają pola.')));
}

export function renderAnomalies(Y) {
  loadFix(Y);
  const A = computeAnomalies(Y);
  const box = el('section', { class: 'anom', id: 'anomalies', 'aria-label': 'Dane do poprawienia w Selly' });
  const card = el('section', { class: 'card card-anom' }, box);
  box.append(el('div', { class: 'section-title card-head' },
    el('div', null,
      el('h2', null, el('span', { class: 'step', 'aria-hidden': 'true' }, '3'), 'Dane do poprawienia w Selly',
        el('span', { class: 'muted small', style: 'font-weight:400' }, 'licencje ' + Y)),
      foldDesc(el('p', { class: 'sub' }, 'Zamówienia, przez które zestawienie może być niedokładne: zdublowane zakupy, licencje bez orszaku, statusy, licencje bez danych orszaku (miejscowość, województwo, podmiot), ' +
        'a także klienci z licencją i detalicznym poziomem cen oraz kupujący korony, śpiewniki lub produkty zlokalizowane bez licencji. ' +
        'Pokazujemy wszystko, niezależnie od ustawień zestawienia. Linki otwierają zamówienie lub klienta w panelu OSA. ' +
        'Pobierz wszystko jednym plikiem albo jedną grupę przyciskiem w jej środku.'))),
    A.groups.length ? el('div', { class: 'toolbar', style: 'margin-top:0' }, anGroupsMenu(A), anDownload(A)) : null));
  box.append(howToPanel());
  if (fix.loading || fix.error) {
    box.append(el('p', { class: 'muted small', id: 'fixState', title: fix.error ? 'Grupy „Klienci z licencją a poziom cen” i „Korony, śpiewniki, produkty zlokalizowane bez licencji” liczy serwer główny panelu (Cloudflare)' : null },
      fix.loading ? 'Sprawdzam poziomy cen klientów z licencją i zakupy koron, śpiewników i produktów zlokalizowanych bez licencji…'
        : 'Nie udało się sprawdzić poziomów cen i zakupów bez licencji: ' + fix.error));
  }
  if (!A.groups.length) {
    box.append(el('div', { class: 'an-ok' }, '✓ Nic do poprawienia — dane wyglądają spójnie.'));
    return card;
  }
  box.append(el('div', { class: 'an-sum' }, el('span', { class: 'muted small', style: 'align-self:center' }, 'Do poprawienia: ' + A.total),
    A.groups.map(g => el('button', { type: 'button', class: 'chip', title: g.title + (g.n !== undefined ? ' — ' + g.n + ' do poprawienia z ' + g.items.length : ''), onclick: () => {
      const d = $('an-' + g.key);
      if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    } }, g.short, el('b', null, String(gCount(g)))))));
  for (const g of A.groups) {
    const full = an.full.has(g.key);
    const shown = full ? g.items : g.items.slice(0, AN_LIMIT);
    const d = el('details', { class: 'an-group sev-' + g.sev, id: 'an-' + g.key, open: an.open.has(g.key) },
      el('summary', null, el('span', { class: 'an-count', title: g.n !== undefined ? g.n + ' do poprawienia z ' + g.items.length + ' w grupie' : 'Liczba pozycji w tej grupie' }, String(gCount(g))),
        el('span', null, el('b', null, g.title), el('div', { class: 'muted small' }, g.why))),
      el('div', { class: 'an-body' },
        el('div', { class: 'toolbar', style: 'margin-top:0;justify-content:flex-end' },
          downloadMenuButton('anDl-' + g.key, () => anomaliesTable(A, [g.key === 'nodata' ? { ...g, items: ndFilterItems(g.items) } : { ...g, items: fxItems(g, g.items) }]), 'anToast', false,
            { label: 'Pobierz tę grupę', cls: 'secondary small', title: 'Pobierz tylko „' + g.title + '” (' + g.items.length + ') jako plik' })),
        g.key === 'nodata' ? noDataTable(g.items, full, () => { an.full.add(g.key); an.open.add(g.key); hooks.renderOrszaki(); }, () => { an.open.add(g.key); hooks.renderOrszaki(); })
          : FX_TABLES[g.key] ? FX_TABLES[g.key](g.items, full, () => { an.full.add(g.key); an.open.add(g.key); hooks.renderOrszaki(); }, () => { an.open.add(g.key); hooks.renderOrszaki(); })
            : shown.map(anomalyItem),
        g.key !== 'nodata' && !FX_TABLES[g.key] && g.items.length > shown.length ? el('div', { style: 'padding-top:12px' },
          el('button', { type: 'button', class: 'link', onclick: () => { an.full.add(g.key); an.open.add(g.key); hooks.renderOrszaki(); } },
            'Pokaż wszystkie (' + g.items.length + ')')) : null));
    d.addEventListener('toggle', () => { if (d.open) an.open.add(g.key); else an.open.delete(g.key); });
    box.append(d);
  }
  return card;
}

/** Główne „Pobierz”: grupy zaznaczone w „Grupy w pliku” (domyślnie wszystkie). */
const anSelected = A => A.groups.filter(g => !an.excl.has(g.key));
function anDownload(A) {
  const sel = anSelected(A), n = sel.reduce((s, g) => s + g.items.length, 0);
  return downloadMenuButton('anMenu', () => anomaliesTable(A, anSelected(A)), 'anToast', !sel.length, {
    label: sel.length === A.groups.length ? 'Pobierz wszystko' : 'Pobierz zaznaczone', cls: 'secondary',
    title: sel.length ? 'Pobierz jednym plikiem: ' + sel.map(g => g.short).join(', ') + ' (' + n + ' pozycji). Kolumna „Grupa” mówi, czego dotyczy wiersz.'
      : 'Zaznacz co najmniej jedną grupę w „Grupy w pliku”' });
}
function anGroupsMenu(A) {
  const sel = anSelected(A).length;
  return checkMenu({ id: 'anGroups', label: 'Grupy w pliku: ' + (sel === A.groups.length ? 'wszystkie' : sel + ' z ' + A.groups.length),
    cls: sel === A.groups.length ? 'secondary' : 'secondary on',
    title: 'Wybierz, które grupy problemów trafią do pobieranego pliku', rerender: hooks.renderOrszaki,
    items: () => A.groups.map(g => ({ label: g.title, title: g.why, count: gCount(g), checked: !an.excl.has(g.key),
      onChange: v => { if (v) an.excl.delete(g.key); else an.excl.add(g.key); store('otk-an-excl', [...an.excl]); } })) });
}

function anomaliesTable(A, groups) {
  groups = groups || A.groups;
  const columns = ['Grupa', 'Orszak / klient', 'Miejscowość', 'Województwo', 'Email', 'Telefon', 'client_id', 'Zamówienia', 'Wyjaśnienie', 'Zalecane działanie']
    .map(h => ({ header: h, type: 'text' }));
  const rows = [];
  for (const g of groups) for (const it of g.items) {
    const e = it.e, x = it.fx;
    if (x) {
      rows.push([g.title, x.name || (x.c ? 'klient ' + x.c : 'gość'), '', WOJ_LABEL[x.woj] || x.woj || '', '', '', x.c || '',
        x.orders.map(o => o.n + ' (' + statusName(o.st) + ', ' + o.d + ')').join('; '),
        g.key === 'lvl' ? 'Poziom cen: ' + lvText(x.lv) : x.prods.map(p => p.name + (p.q ? ' ×' + p.q : '')).join('; ') + (x.placed ? '; licencja złożona: ' + x.placed.map(o => o.n).join(', ') : ''),
        it.action]);
      continue;
    }
    rows.push([g.title, e.name || '', e.town || '', WOJ_LABEL[e.woj] || e.wojLabel || '', e.email || '', e.phone || '', clientIdOf(e),
      it.nd ? it.nd.n + ' (' + it.nd.d + ', licencja ' + it.nd.y + ')' : it.orders.map(o => o.n + ' (' + statusName(o.st) + ', ' + o.d + (o.q > 1 ? ', ×' + o.q : '') + ')').join('; '),
      it.nd ? missText(it.nd) : g.why + (it.note ? ' ' + it.note + '.' : ''), it.action]);
  }
  const part = groups.length === 1 && A.groups.length > 1 ? '-' + groups[0].key : groups.length < A.groups.length ? '-wybrane' : '';
  return { file: 'orszaki-do-poprawienia' + part + '-' + A.Y, sheet: 'Do poprawienia ' + A.Y, columns, rows };
}
