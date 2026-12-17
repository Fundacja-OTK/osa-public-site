// Raport licencji — sekcja 2 widoku orszaków: lista orszaków wybranego województwa (liczone / pozostałe), filtry, eksport.
import { $, el, debounce, norm, copyMenuButton, downloadMenuButton, sortMark } from '../core/ui.js?v=adcd9500';
import { matchSearch, SEARCH_TIP } from '../core/ui.js?v=adcd9500';
import { hooks, state, orszakow, seasonLabel, yearsLabel, packsActive, srcText, srcTag, LIC_WORD, licPills, contactLines, WOJ_LABEL, UNLINKED, wojGroup, isOrszak, ors, cap, checkMenu, asCards, cycleInfo, cyclePill, cycleTip } from './licencjeWspolne.js?v=adcd9500';

// Kolejność stanów przy sortowaniu kolumny „Stan” (od najlepszego do utraconych)
const CYC_ORDER = ['odnowil', 'pozno', 'odzyskany', 'nowy', 'czeka', 'zagrozony', 'utracony1', 'utracony2'];

// Filtry listy orszaków (menu „Filtry”) — zapamiętywane
const DETAIL_FILTERS = [
  { key: 'noData', label: 'Pomiń bez danych kontaktowych', note: 'brak e-maila i telefonu', test: e => !e.email && !e.phone },
  { key: 'noEmail', label: 'Pomiń bez e-maila', test: e => !e.email },
  { key: 'noPhone', label: 'Pomiń bez telefonu', test: e => !e.phone },
  { key: 'noName', label: 'Pomiń bez nazwy orszaku / klienta', test: e => !e.name },
  { key: 'noTown', label: 'Pomiń bez miejscowości', note: 'brak miejscowości w zamówieniu licencji', test: e => !e.town },
  { key: 'noWoj', label: 'Pomiń bez województwa', note: 'brak kodu pocztowego w zamówieniu licencji', test: e => !WOJ_LABEL[e.woj] },
  ];

/** Lista orszaków wybranego województwa (albo wszystkich): liczone / pozostałe znane. */
export function renderDetail(C) {
  const box = el('div', { id: 'detail' });
  const card = el('section', { class: 'card' }, box);
  if (ors.woj === UNLINKED && !C.unlinked.length) ors.woj = null;
  const unlinkedView = ors.woj === UNLINKED;
  const inWoj = e => ors.woj === null || wojGroup(e) === ors.woj;
  const excl = new Set(ors.excl);
  // Filtr stanu odnowienia (kafel „Stan odnowień”, ?stan=…): wszystkie orszaki w tym stanie, bez podziału na liczone / pozostałe
  const stan = !unlinkedView && ors.stan ? ors.stan : null;
  const cyc = e => C.cycle.of.get(e) || null;
  const activeAll = unlinkedView ? C.unlinked
    : stan ? state.orszaki.orszaki.filter(e => inWoj(e) && (cyc(e) || {}).key === stan)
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

  const search = el('input', { type: 'search', placeholder: 'Szukaj: nazwa, miejscowość, e-mail…', 'aria-label': 'Szukaj orszaku', title: SEARCH_TIP });
  search.value = ors.query;
  search.addEventListener('input', debounce(() => { ors.query = search.value; fill(); }, 150));

  const Y = C.Y;
  // Pigułki licencji: lata z zakresu, ale co najmniej trzy ostatnie
  const licYears = [];
  for (let y = Math.min(Y - 2, C.ys[0]); y <= Y; y++) licYears.push(y);
  const visible = () => {
    const q = norm(ors.query).trim();
    const { key, dir } = ors.dsort;
    const txt = e => norm(key === 'name' ? e.name || e.email : key === 'tags' ? (e.tags || []).join(' ')
      : key === 'stan' ? (cyc(e) ? String(CYC_ORDER.indexOf(cyc(e).key)) : '') : e.town || e.name || e.email);
    const num = e => (key === 'lic' ? licYears.filter(y => (e.lic || []).indexOf(y) >= 0).length : (e.ord || []).indexOf(Y) >= 0 ? 1 : 0);
    // Puste wartości zawsze na końcu, niezależnie od kierunku
    const cmp = key === 'lic' || key === 'ord'
      ? (a, b) => (num(a) - num(b)) * dir || txt(a).localeCompare(txt(b), 'pl')
      : (a, b) => (!txt(a) - !txt(b)) || txt(a).localeCompare(txt(b), 'pl') * dir;
    return list.filter(e => !q || matchSearch([e.name, e.org, e.kind, e.town, e.email, e.phone], q)).sort(cmp);
  };
  // Nagłówek z sortowaniem w obie strony: ponowny klik odwraca; tooltip opisuje kolumnę
  const dHead = (key, label, tip, firstDir) => {
    const on = ors.dsort.key === key, dir = ors.dsort.dir;
    return el('th', { 'aria-sort': on ? (dir > 0 ? 'ascending' : 'descending') : 'none' },
      el('button', { type: 'button', class: tip !== label ? 'tip' : null, title: tip + '\n\n' + (on ? 'Kliknij, aby odwrócić kolejność' : 'Kliknij, aby posortować'),
        onclick: () => { ors.dsort = { key, dir: on ? -dir : firstDir || 1 }; fill(); } },
        label, sortMark(on, dir > 0)));
  };
  const table = el('table');
  const count = el('span', { class: 'muted' });
  const copyBtn = copyMenuButton('detailCopyMenu', () => {
    const rows = visible();
    return { emails: rows.map(e => e.email), phones: rows.map(e => e.phone), table: detailTable(rows, licYears, label, C) };
  }, 'detailToast');
  const csvBtn = downloadMenuButton('detailDlMenu', () => detailTable(visible(), licYears, label, C), 'detailToast');
  const filtBtn = checkMenu({ id: 'detailFilt', label: 'Filtry' + (fOn.length ? ' (' + fOn.length + ')' : ''), cls: fOn.length ? 'secondary on' : 'secondary',
    title: 'Ukryj na liście orszaki bez danych (e-maila, telefonu, nazwy…)', rerender: hooks.renderOrszaki,
    items: () => DETAIL_FILTERS.map(f => ({ label: f.label, note: f.note, checked: !!ors.filt[f.key], count: listAll.filter(f.test).length,
      title: 'Na liście „' + (ors.list === 'inactive' ? names.no : names.yes) + '” pasuje: ' + listAll.filter(f.test).length,
      onChange: v => { ors.filt = Object.assign({}, ors.filt, { [f.key]: v }); } })) });

  function fill() {
    const rows = visible();
    const hidden = listAll.length - list.length;
    count.textContent = (ors.query ? 'Znaleziono: ' + rows.length + ' z ' + list.length : orszakow(rows.length)) +
      (hidden ? ' · ukryto filtrami: ' + hidden : '');
    copyBtn.setDisabled(rows.length === 0);
    csvBtn.setDisabled(rows.length === 0);
    const head = el('tr', null,
      dHead('name', 'Orszak / klient', 'Orszak / klient'),
      dHead('town', ors.woj === null ? 'Miejscowość · województwo' : 'Miejscowość',
        'Miejscowość orszaku z komentarza zamówienia licencji, a bez niego — z adresu zamówienia (nie z notatki klienta)' + (ors.woj === null ? '; pod nią województwo' : '') + '; niżej podmiot i rodzaj podmiotu. Znacznik „kom.” / „adres” — skąd dane'),
      dHead('lic', packsActive(licYears) ? 'Licencja lub pakiet' : 'Licencje', (packsActive(licYears) ? 'Licencje i pakiety startowe z lat ' : 'Licencje z lat ') + yearsLabel(licYears) + ': ✓ kupiona, — brak' +
        (packsActive(licYears) ? '; „pakiet” = pakiet startowy (najedź, by zobaczyć składniki)' : '') + '. Sortowanie wg liczby kupionych.', -1),
      dHead('ord', 'Zam. ' + seasonLabel(Y), 'Czy orszak złożył dowolne zamówienie w sezonie ' + seasonLabel(Y) + ' (1 lipca ' + (Y - 1) + ' – 30 czerwca ' + Y + ')', -1),
      dHead('stan', 'Stan', 'Stan w cyklu odnowienia licencji ' + Y + ' (jak kafle „Stan odnowień na sezon ' + seasonLabel(Y) + '” wyżej). Najedź na stan, by zobaczyć daty zakupów i regułę. Próg spóźnienia: ' + C.late + ' dni.'),
      dHead('tags', 'Tagi', 'Tagi z notatki klienta w Selly (np. #nieaktywny)'));
    const body = el('tbody');
    if (!rows.length) {
      body.append(el('tr', null, el('td', { colspan: 6, class: 'empty' },
        ors.query ? 'Nic nie pasuje do wyszukiwania „' + ors.query + '”.'
          : hidden ? 'Wszystkie ukryte filtrami (menu „Filtry”).'
          : stanInfo ? 'Brak orszaków w stanie „' + stanInfo.label + '”' + (ors.woj === null ? '.' : ' w tym wierszu tabeli.')
          : 'Brak orszaków: ' + (ors.list === 'inactive' ? names.no : names.yes) + '.')));
    }
    for (const e of rows.slice(0, 2000)) {
      const hasOrd = (e.ord || []).indexOf(Y) >= 0;
      body.append(el('tr', null,
        // nazwa = link do karty orszaka (oś lat; środkowy przycisk / Ctrl+klik — nowa karta); bez trwałego klucza (bez licencji) — sam tekst
        el('td', null, el('div', { class: 'cell-name' }, /^o[1-9]\d{0,11}$/.test(e.ok || '') ? el('a', { href: '#/licencje/orszak/' + e.ok, class: 'orszak-link', title: 'Karta orszaka: licencje i zamówienia rok po roku, powiązane konta, możliwe duplikaty' }, e.name || 'orszak bez nazwy')
          : e.name || el('span', { class: 'muted' }, '—')), contactLines(e.email, e.phone)),
        el('td', null, e.town || el('span', { class: 'muted' }, '—'), srcTag(e),
          ors.woj === null && (WOJ_LABEL[e.woj] || e.wojLabel) ? el('div', { class: 'cell-sub' }, WOJ_LABEL[e.woj] || e.wojLabel) : null,
          // Podmiot i rodzaj podmiotu (komentarz / adres zamówienia licencji) — pod miejscowością
          e.org || e.kind ? el('div', { class: 'cell-sub', title: 'Podmiot i rodzaj podmiotu z zamówienia licencji' }, [e.org, e.kind].filter(Boolean).join(' · ')) : null),
        el('td', null, licPills(licYears.map(y => (e.lic || []).indexOf(y) >= 0), licYears, licYears.map(y => (e.packs || []).find(p => p.y === y)))),
        el('td', null, el('span', { class: 'lp' + (hasOrd ? ' yes' : ''), title: hasOrd ? 'Zamówienie w sezonie' : 'Bez zamówień w sezonie' }, hasOrd ? '✓' : '—')),
        el('td', null, cyclePill(cyc(e), C.late, C.today)),
        el('td', null, (e.tags || []).map(t => el('span', { class: 'tag', title: 'Tag z notatki klienta w Selly — można go pominąć w opcjach zaawansowanych' }, '#' + t)))));
    }
    if (rows.length > 2000) body.append(el('tr', null, el('td', { colspan: 6, class: 'muted small' }, 'Pokazano 2000 z ' + rows.length + ' — zawęź wyszukiwaniem albo pobierz CSV.')));
    table.replaceChildren(el('thead', null, head), body);
    asCards(table, [...head.children].map(th => th.textContent.replace(/[↑↓]/g, '').trim()));
  }

  const tab = (key, n, text, title) => el('button', { type: 'button', 'aria-pressed': String(ors.list === key), title,
    onclick: () => { ors.list = key; hooks.renderOrszaki(); } }, text + ' (' + n + ')');
  box.append(
    el('div', { class: 'card-head' },
      el('h2', null, el('span', { class: 'step', 'aria-hidden': 'true' }, '2'), 'Lista orszaków — ' + label,
        ors.woj !== null ? el('button', { type: 'button', class: 'link small', style: 'font-weight:600',
          onclick: () => { ors.woj = null; hooks.renderOrszaki(); } }, '← pokaż całą Polskę') : null),
      el('p', { class: 'sub' }, unlinkedView
        ? 'Kupili coś w sezonie, ale nie mają notatki orszaku ani licencji — nie wiemy, z którego są województwa.'
        : C.defText + ' Druga zakładka („' + names.no + '”) to pozostałe znane orszaki, np. do kontaktu. ' +
          'Województwo wybierasz kliknięciem w tabelę w sekcji 1.')),
    el('div', { class: 'detail-head' },
      unlinkedView ? el('span', { class: 'small muted' }, 'Wyszukaj ich w Selly po e-mailu lub telefonie i uzupełnij notatkę u właściwego klienta.')
        : stanInfo ? el('span', { class: 'cyc-filter' },
          el('span', { class: 'chip', 'aria-pressed': 'true', title: stanInfo.tip }, 'Stan: ' + stanInfo.label + ' (' + active.length + ')'),
          el('a', { href: '#/licencje/orszaki', class: 'btn-quiet small', title: 'Pokaż znowu listę orszaków liczonych / pozostałych (bez filtra stanu)' }, '✕ pokaż wszystkie'))
        : el('span', { class: 'seg', role: 'group', 'aria-label': 'Które orszaki pokazać' },
          tab('active', active.length, names.yes, C.defText),
          tab('inactive', inactive.length, names.no, 'Inne znane orszaki — nie spełniają warunków')),
      el('span', { class: 'spacer' })),
    el('div', { class: 'toolbar', style: 'margin-top:8px' }, search, count, el('span', { class: 'spacer' }),
      el('span', { class: 'toast', id: 'detailToast', role: 'status' }), filtBtn, copyBtn, csvBtn),
    el('div', { class: 'table-wrap' }, table));
  fill();
  return card;
}

function detailTable(rows, licYears, label, C) {
  const Y = licYears[licYears.length - 1];
  const yn = b => (b ? 'tak' : 'nie');
  const T = h => ({ header: h, type: 'text' }), Cn = h => ({ header: h, type: 'center' });
  const columns = [T('Orszak / klient'), T('Miejscowość orszaku'), T('Województwo'), T('Podmiot'), T('Rodzaj podmiotu'), T('Źródło danych'), T('Email'), T('Telefon')]
    .concat(licYears.map(y => Cn(LIC_WORD([y]) + ' ' + y)), [Cn('Zamówienie w sezonie ' + seasonLabel(Y)), T('Stan odnowienia ' + seasonLabel(Y)), T('Stan — szczegóły'), T('Tagi'), Cn(cap(C.names.yes))]);
  const info = cycleInfo(Y, C.late), st = e => C.cycle.of.get(e) || null;
  const data = rows.map(e => [e.name, e.town, WOJ_LABEL[e.woj] || e.wojLabel || '',
    e.org || '', e.kind || '', srcText(e), e.email, e.phone]
    .concat(licYears.map(y => { const p = (e.packs || []).find(x => x.y === y); return p ? (p.lic ? 'licencja + pakiet' : 'pakiet') : yn((e.lic || []).indexOf(y) >= 0); }),
      [yn((e.ord || []).indexOf(Y) >= 0), st(e) ? info[st(e).key].label : '', st(e) ? cycleTip(st(e), C.late, C.today).split('\n')[0] : '',
        (e.tags || []).map(t => '#' + t).join(' '), ors.stan ? (C.activeSet.has(e) ? 'tak' : 'nie') : ors.list === 'inactive' ? 'nie' : 'tak']));
  const slug = norm(label).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const kind = ors.stan ? 'stan-' + ors.stan : ors.list === 'inactive' ? 'pozostale' : 'liczone';
  return { file: 'orszaki-' + slug + '-' + kind + '-' + Y, sheet: ('Orszaki ' + (ors.stan ? 'stan odnowienia' : ors.list === 'inactive' ? 'pozostałe' : 'liczone') + ' ' + Y), columns, rows: data };
}
