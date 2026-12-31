



import { el, norm, copyMenuButton, downloadMenuButton } from '../core/ui.js?v=hcbe944f0c1e4';
import { listView } from '../core/listView.js?v=h9dc92c63c152';
import { sortRows } from '../core/listLogic.js?v=hb3f26b9b76c8';
import { hooks, state, orszakow, seasonLabel, yearsLabel, packsActive, srcText, srcTag, LIC_WORD, licPills, contactLines, WOJ_LABEL, UNLINKED, wojGroup, isOrszak, ors, cap, checkMenu, cycleInfo, cyclePill, cycleTip, rowKeys, foldDesc } from './licencjeWspolne.js?v=he8a737822620';


const CYC_ORDER = ['odnowil', 'pozno', 'odzyskany', 'nowy', 'czeka', 'zagrozony', 'utracony1', 'utracony2'];


const DETAIL_FILTERS = [
  { key: 'noData', label: 'Pomiń bez danych kontaktowych', note: 'brak e-maila i telefonu', test: e => !e.email && !e.phone },
  { key: 'noEmail', label: 'Pomiń bez e-maila', test: e => !e.email },
  { key: 'noPhone', label: 'Pomiń bez telefonu', test: e => !e.phone },
  { key: 'noName', label: 'Pomiń bez nazwy orszaku / klienta', test: e => !e.name },
  { key: 'noTown', label: 'Pomiń bez miejscowości', note: 'brak miejscowości w zamówieniu licencji', test: e => !e.town },
  { key: 'noWoj', label: 'Pomiń bez województwa', note: 'brak kodu pocztowego w zamówieniu licencji', test: e => !WOJ_LABEL[e.woj] },
];


let X = null;
const rowId = rowKeys('o');
const searchFields = e => [e.name, e.org, e.kind, e.town, e.email, e.phone];
 
const cycRow = (C, e) => (ors.stan && (C.cycle.all.get(e) || []).find(s => s.key === ors.stan)) || C.cycle.of.get(e) || null;
const cyc = e => cycRow(X.C, e);
const townOf = e => e.town || e.name || e.email || '';

const SORT = {
  name: e => e.name || e.email || '',
  town: townOf,
  lic: e => X.licYears.filter(y => (e.lic || []).indexOf(y) >= 0).length,
  ord: e => ((e.ord || []).indexOf(X.C.Y) >= 0 ? 1 : 0),
  stan: e => (cyc(e) ? String(CYC_ORDER.indexOf(cyc(e).key)) : ''),
  tags: e => (e.tags || []).join(' '),
};
 
const visible = () => (X && lv.state ? lv.allRows() : []);

const COLS = [
  { key: 'name', label: 'Orszak / klient', tip: 'Orszak / klient', sort: true, value: SORT.name,

    cell: e => el('div', null, el('div', { class: 'cell-name' }, /^o[1-9]\d{0,11}$/.test(e.ok || '') ? el('a', { href: '#/licencje/orszak/' + e.ok, class: 'orszak-link', title: 'Karta orszaka: licencje i zamówienia rok po roku, powiązane konta, możliwe duplikaty' }, e.name || 'orszak bez nazwy')
      : e.name || el('span', { class: 'muted', title: 'Brak nazwy orszaku / klienta' }, '—')), contactLines(e.email, e.phone)) },
  { key: 'town', label: () => (ors.woj === null ? 'Miejscowość · województwo' : 'Miejscowość'), sort: true, value: SORT.town,
    tip: () => 'Miejscowość orszaku z komentarza zamówienia licencji, a bez niego — z adresu zamówienia (nie z notatki klienta)' + (ors.woj === null ? '; pod nią województwo' : '') + '; niżej podmiot i rodzaj podmiotu. Znacznik „kom.” / „adres” — skąd dane',
    cell: e => el('div', null, e.town || el('span', { class: 'muted', title: 'Brak miejscowości w zamówieniu licencji' }, '—'), srcTag(e),
      ors.woj === null && (WOJ_LABEL[e.woj] || e.wojLabel) ? el('div', { class: 'cell-sub' }, WOJ_LABEL[e.woj] || e.wojLabel) : null,

      e.org || e.kind ? el('div', { class: 'cell-sub', title: 'Podmiot i rodzaj podmiotu z zamówienia licencji' }, [e.org, e.kind].filter(Boolean).join(' · ')) : null) },
  { key: 'lic', label: () => (X && packsActive(X.licYears) ? 'Licencja lub pakiet' : 'Licencje'), sort: true, firstDir: 'desc', value: SORT.lic,
    tip: () => { if (!X) return 'Licencje'; const pk = packsActive(X.licYears); return (pk ? 'Licencje i pakiety startowe z lat ' : 'Licencje z lat ') + yearsLabel(X.licYears) + ': ✓ kupiona, — brak' + (pk ? '; „pakiet” = pakiet startowy (najedź, by zobaczyć składniki)' : '') + '. Sortowanie wg liczby kupionych.'; },
    cell: e => licPills(X.licYears.map(y => (e.lic || []).indexOf(y) >= 0), X.licYears, X.licYears.map(y => (e.packs || []).find(p => p.y === y))) },
  { key: 'ord', label: () => (X ? 'Zam. ' + seasonLabel(X.C.Y) : 'Zam.'), sort: true, firstDir: 'desc', value: SORT.ord,
    tip: () => (X ? 'Czy orszak złożył dowolne zamówienie w sezonie ' + seasonLabel(X.C.Y) + ' (1 lipca ' + (X.C.Y - 1) + ' – 30 czerwca ' + X.C.Y + ')' : 'Zamówienia w sezonie'),
    cell: e => { const has = (e.ord || []).indexOf(X.C.Y) >= 0; return el('span', { class: 'lp' + (has ? ' yes' : ''), title: has ? 'Zamówienie w sezonie' : 'Bez zamówień w sezonie' }, has ? '✓' : '—'); } },
  { key: 'stan', label: 'Stan', sort: true, value: SORT.stan,
    tip: () => (X ? 'Stan w cyklu odnowienia licencji ' + X.C.Y + ' (jak kafle „Stan odnowień na sezon ' + seasonLabel(X.C.Y) + '” wyżej). Najedź na stan, by zobaczyć daty zakupów i regułę. Próg spóźnienia: ' + X.C.late + ' dni.' : 'Stan odnowienia'), cell: e => { const more = (X.C.cycle.all.get(e) || []).length - 1; return more > 0 ? [cyclePill(cyc(e), X.C.late, X.C.today), el('span', { class: 'muted small tip', title: 'Z tego konta kupiono licencje dla ' + (more + 1) + ' różnych orszaków (jak w „Przedłużeniach”). Kafle „Stan odnowień” liczą każdy z nich osobno, tu widać jeden.' }, ' +' + more)] : cyclePill(cyc(e), X.C.late, X.C.today); } },
  { key: 'tags', label: 'Tagi', tip: 'Tagi z notatki klienta w Selly (np. #nieaktywny)', sort: true, value: SORT.tags,
    cell: e => ((e.tags || []).length ? el('div', { class: 'ors-tags' }, e.tags.map(t => el('span', { class: 'tag', title: 'Tag z notatki klienta w Selly — można go pominąć w opcjach zaawansowanych' }, '#' + t))) : '') },
];
const headBox = el('div', { class: 'ors-list-head' });
const filtHost = el('span', { class: 'ors-filt' });
const count = el('span', { class: 'muted count', id: 'detailCount', role: 'status' });
const copyBtn = copyMenuButton('detailCopyMenu', () => {
  const rows = visible();
  return { emails: rows.map(e => e.email), phones: rows.map(e => e.phone), table: detailTable(rows) };
}, 'detailToast');
const csvBtn = downloadMenuButton('detailDlMenu', () => detailTable(visible()), 'detailToast', false, { cls: 'secondary', title: 'Pobierz całą listę po filtrach (wszystkie strony) jako plik' });

function emptyBox(st) {
  const { C, hidden, stanInfo } = X;
  return [st.q ? 'Nic nie pasuje do wyszukiwania „' + st.q + '”.'
    : hidden ? 'Wszystkie ukryte filtrami (menu „Filtry”).'
      : stanInfo ? 'Brak orszaków w stanie „' + stanInfo.label + '”' + (ors.woj === null ? '.' : ' w tym wierszu tabeli.')
        : 'Brak orszaków: ' + (ors.list === 'inactive' ? C.names.no : C.names.yes) + '.',
  st.q ? el('span', { class: 'es-act' }, el('a', { class: 'btn-secondary', id: 'orlEmptyClear', href: lv.hrefOf({ ...st, q: '', page: 1 }), title: 'Usuń wyszukiwaną frazę',
    onclick: ev => { if (ev.button || ev.ctrlKey || ev.metaKey || ev.shiftKey) return; ev.preventDefault(); lv.set({ q: '' }); } }, 'Wyczyść wyszukiwanie')) : null];
}

const lv = listView({
  id: 'orl', route: '/licencje/orszaki', storeKey: 'orl', noun: ['orszak', 'orszaki', 'orszaków'], rowId,
  columns: COLS, defaultSort: { key: 'town', dir: 'asc' },
  sizes: [100, 250, 500, 1000, 2000], defaultSize: 250, sizeStore: 'osa-orl-size',
  memQ: true,
  search: { placeholder: 'Szukaj: nazwa, miejscowość, e-mail…', label: 'Szukaj orszaku' },
  local: { searchFields },

  extra: { read: g => ({ stan: /^[a-z0-9]{1,12}$/.test(g('stan')) ? g('stan') : '' }), write: (st, p) => { if (st.stan) p.set('stan', st.stan); } },
  intro: [headBox], actions: [filtHost, copyBtn, csvBtn, el('span', { class: 'toast', id: 'detailToast', role: 'status' })], info: count,
  fresh: false, more: false, loadingText: 'Przygotowuję listę orszaków…',

  load: () => ({ rows: sortRows(X.list, { value: townOf, dir: 'asc' }) }),
  onData: (d, st) => {
    const n = lv.total;
    count.textContent = (st.q ? 'Znaleziono: ' + n + ' z ' + X.list.length : orszakow(n)) + (X.hidden ? ' · ukryto filtrami: ' + X.hidden : '');
    copyBtn.setDisabled(n === 0); csvBtn.setDisabled(n === 0);
  },
  emptyBox,
});
lv.node.id = 'detail';
lv.node.classList.add('ors-list');

 
export function mountDetail() { if (X && lv.node.isConnected) lv.mount(ors.qs); }
hooks.orszakiList = mountDetail;
 
export function clearSearch() { if (lv.state && lv.state.q && lv.node.isConnected) lv.set({ q: '' }, { replace: true }); }

 
export function renderDetail(C) {
  if (ors.woj === UNLINKED && !C.unlinked.length) ors.woj = null;
  const unlinkedView = ors.woj === UNLINKED;
  const inWoj = e => ors.woj === null || wojGroup(e) === ors.woj;
  const excl = new Set(ors.excl);

  const stan = !unlinkedView && ors.stan ? ors.stan : null;
  const cycOf = e => cycRow(C, e);
  const activeAll = unlinkedView ? C.unlinked
    : stan ? state.orszaki.orszaki.filter(e => inWoj(e) && (cycOf(e) || {}).key === stan)
      : [...C.activeSet].filter(inWoj);
  const inactiveAll = unlinkedView || stan ? [] : state.orszaki.orszaki.filter(e => isOrszak(e) && inWoj(e) && !C.activeSet.has(e) && !(e.tags || []).some(t => excl.has(t)));
  if (unlinkedView || stan) ors.list = 'active';
  const stanInfo = stan ? cycleInfo(C.Y, C.late)[stan] : null;
  const fOn = DETAIL_FILTERS.filter(f => ors.filt[f.key]);
  const pass = e => !fOn.some(f => f.test(e));
  const active = activeAll.filter(pass), inactive = inactiveAll.filter(pass);
  const listAll = ors.list === 'inactive' ? inactiveAll : activeAll;
  const names = C.names;
  const list = ors.list === 'inactive' ? inactive : active;
  const wojName = (C.groups.find(g => g.key === ors.woj) || {}).label;
  const place = ors.woj === null ? 'cała Polska'
    : unlinkedView ? 'kupujący bez przypisanego orszaku'
      : WOJ_LABEL[ors.woj] ? 'województwo ' + wojName : wojName;
  const label = stanInfo ? place + ' — ' + stanInfo.label.charAt(0).toLowerCase() + stanInfo.label.slice(1) : place;

  const licYears = [];
  for (let y = Math.min(C.Y - 2, C.ys[0]); y <= C.Y; y++) licYears.push(y);
  X = { C, list, hidden: listAll.length - list.length, licYears, label, stanInfo };

  filtHost.replaceChildren(checkMenu({ id: 'detailFilt', label: 'Filtry' + (fOn.length ? ' (' + fOn.length + ')' : ''), cls: fOn.length ? 'secondary fbtn on' : 'secondary fbtn',
    title: 'Ukryj na liście orszaki bez danych (e-maila, telefonu, nazwy…)', rerender: hooks.renderOrszaki,
    items: () => DETAIL_FILTERS.map(f => ({ label: f.label, note: f.note, checked: !!ors.filt[f.key], count: listAll.filter(f.test).length,
      title: 'Na liście „' + (ors.list === 'inactive' ? names.no : names.yes) + '” pasuje: ' + listAll.filter(f.test).length,
      onChange: v => { ors.filt = Object.assign({}, ors.filt, { [f.key]: v }); } })) }));

  const tab = (key, n, text, title) => el('button', { type: 'button', 'aria-pressed': String(ors.list === key), title,
    onclick: () => { ors.list = key; hooks.renderOrszaki(); } }, text + ' (' + n + ')');
  headBox.replaceChildren(
    el('div', { class: 'card-head' },
      el('h2', null, el('span', { class: 'step', 'aria-hidden': 'true' }, '2'), 'Lista orszaków — ' + label,
        ors.woj !== null ? el('button', { type: 'button', class: 'link small', style: 'font-weight:600', title: 'Zdejmij wybór województwa — pokaż orszaki z całej Polski',
          onclick: () => { ors.woj = null; hooks.renderOrszaki(); } }, '← pokaż całą Polskę') : null),
      foldDesc(el('p', { class: 'sub' }, unlinkedView
        ? 'Kupili coś w sezonie, ale nie mają notatki orszaku ani licencji — nie wiemy, z którego są województwa.'
        : C.defText + ' Druga zakładka („' + names.no + '”) to pozostałe znane orszaki, np. do kontaktu. ' +
          'Województwo wybierasz kliknięciem w tabelę w sekcji 1.'))),
    el('div', { class: 'detail-head' },
      unlinkedView ? el('span', { class: 'small muted' }, 'Wyszukaj ich w Selly po e-mailu lub telefonie i uzupełnij notatkę u właściwego klienta.')
        : stanInfo ? el('span', { class: 'cyc-filter' },
          el('span', { class: 'chip', 'aria-pressed': 'true', title: stanInfo.tip }, 'Stan: ' + stanInfo.label + ' (' + active.length + ')'),
          el('a', { href: '#/licencje/orszaki', class: 'btn-quiet small', title: 'Pokaż znowu listę orszaków liczonych / pozostałych (bez filtra stanu)' }, '✕ pokaż wszystkie'))
          : el('span', { class: 'seg', role: 'group', 'aria-label': 'Które orszaki pokazać' },
            tab('active', active.length, names.yes, C.defText),
            tab('inactive', inactive.length, names.no, 'Inne znane orszaki — nie spełniają warunków'))));
  return lv.node;
}

function detailTable(rows) {
  const { C, licYears, label } = X;
  const Y = licYears[licYears.length - 1];
  const yn = b => (b ? 'tak' : 'nie');
  const T = h => ({ header: h, type: 'text' }), Cn = h => ({ header: h, type: 'center' });
  const columns = [T('Orszak / klient'), T('Miejscowość orszaku'), T('Województwo'), T('Podmiot'), T('Rodzaj podmiotu'), T('Źródło danych'), T('Email'), T('Telefon')]
    .concat(licYears.map(y => Cn(LIC_WORD([y]) + ' ' + y)), [Cn('Zamówienie w sezonie ' + seasonLabel(Y)), T('Stan odnowienia ' + seasonLabel(Y)), T('Stan — szczegóły'), T('Tagi'), Cn(cap(C.names.yes))]);
  const info = cycleInfo(Y, C.late), st = e => cycRow(C, e);
  const data = rows.map(e => [e.name, e.town, WOJ_LABEL[e.woj] || e.wojLabel || '',
    e.org || '', e.kind || '', srcText(e), e.email, e.phone]
    .concat(licYears.map(y => { const p = (e.packs || []).find(x => x.y === y); return p ? (p.lic ? 'licencja + pakiet' : 'pakiet') : yn((e.lic || []).indexOf(y) >= 0); }),
      [yn((e.ord || []).indexOf(Y) >= 0), st(e) ? info[st(e).key].label : '', st(e) ? cycleTip(st(e), C.late, C.today).split('\n')[0] : '',
        (e.tags || []).map(t => '#' + t).join(' '), ors.stan ? (C.activeSet.has(e) ? 'tak' : 'nie') : ors.list === 'inactive' ? 'nie' : 'tak']));
  const slug = norm(label).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const kind = ors.stan ? 'stan-' + ors.stan : ors.list === 'inactive' ? 'pozostale' : 'liczone';
  return { file: 'orszaki-' + slug + '-' + kind + '-' + Y, sheet: ('Orszaki ' + (ors.stan ? 'stan odnowienia' : ors.list === 'inactive' ? 'pozostałe' : 'liczone') + ' ' + Y), columns, rows: data };
}
//osa:hb11a280dc07e
