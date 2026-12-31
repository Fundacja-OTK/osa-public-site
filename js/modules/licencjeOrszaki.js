// Raport licencji — widok „Orszaki wg województw” (#/licencje/orszaki), wczytywany leniwie: warunki („Kogo liczymy”), tabela województw,
// lista orszaków (licencjeOrszakiLista.js) i „Dane do poprawienia w Selly” (licencjePoprawki.js).
// Serwer zwraca fakty o każdym orszaku (lata licencji, sezony z zamówieniem, notatka, tagi); kryteria liczymy tutaj, więc przełączanie
// opcji działa od razu. Każdy orszak liczy się w zestawieniu raz — także gdy spełnia kilka kryteriów naraz (nie sumujemy kryteriów).
import { $, el, plural, downloadMenuButton, sortMark } from '../core/ui.js?v=e1beff35';
import { hooks, state, seasonLabel, yearsLabel, countNotes, orszakow, orList, year, packsActive, setAdvanced, LIC_WORD, WOJ, WOJ_LABEL, NO_WOJ, UNKNOWN, UNLINKED, wojGroup, isOrszak, ors, saveOrs, licStatus, rangeYears, cap, checkMenu, statusName, asCards } from './licencjeWspolne.js?v=e1beff35';
import { renderDetail, mountDetail, clearSearch } from './licencjeOrszakiLista.js?v=e1beff35';
import { licCycle, CYCLE_KEYS, cleanLateDays, LATE_DAYS_MAX } from '../lib/licCycle.js?v=e1beff35';
import { cycleInfo, todayIso } from './licencjeWspolne.js?v=e1beff35';
import { renderAnomalies } from './licencjePoprawki.js?v=e1beff35';

/**
 * Warunki zestawienia = kolumny tabeli województw: każdy rok licencji z zakresu osobno, potem
 * (opcjonalnie) zamówienie w sezonie. Orszak „liczony” (lista, kolumna unikatowych) spełnia
 * którykolwiek albo wszystkie warunki — ors.mode.
 */
function units(Y) {
  const ex = new Set(ors.stEx);
  const out = [];
  if (ors.lic) for (const y of rangeYears(Y)) {
    out.push({ grp: packsActive([y]) ? 'Licencja lub pakiet' : 'Licencja', head: String(y), short: LIC_WORD([y]) + ' ' + y,
      title: 'Orszaki z licencją członkowską ' + (packsActive([y]) ? '(lub pakietem startowym) ' : '') + y + (ex.size ? ' (bez odznaczonych statusów zamówień)' : '') + '. Orszak z licencjami z kilku lat jest w kilku kolumnach.',
      test: e => { const s = licStatus(e, [y]); return s !== null && !ex.has(s); } });
  }
  if (ors.ord) out.push({ grp: 'Zamówienie', head: seasonLabel(Y), short: 'Zamówienie ' + seasonLabel(Y),
    title: 'Dowolne zamówienie (dowolny produkt) od 1 lipca ' + (Y - 1) + ' do 30 czerwca ' + Y,
    test: e => (e.ord || []).indexOf(Y) >= 0 });
  return out;
}

const PRESETS = Y => [
  { label: 'Licencja ' + Y, set: { lic: true, span: 0, ord: false }, title: 'Tylko licencja ' + Y + ' — jedna kolumna' },
  { label: 'Licencje z ostatnich 3 lat', set: { lic: true, span: 2, ord: false, mode: 'any' }, title: 'Lata ' + (Y - 2) + '–' + Y + ', każdy rok w osobnej kolumnie' },
  { label: 'Przedłużyli licencję', set: { lic: true, span: 1, ord: false, mode: 'all' }, title: 'Licencja ' + (Y - 1) + ' i licencja ' + Y },
  { label: 'Kupowali w sezonie ' + seasonLabel(Y), set: { lic: false, ord: true }, title: 'Dowolne zamówienie (np. korony) od 1 lipca ' + (Y - 1) + ' do 30 czerwca ' + Y + ', bez względu na licencję' },
  { label: 'Wszystkie znane orszaki', set: { lic: false, ord: false, reg: true }, title: 'Każdy orszak (notatka orszaku albo zakupiona licencja), bez warunków' },
];

function presetMatches(set) {
  const n = (ors.lic ? ors.span + 1 : 0) + (ors.ord ? 1 : 0);
  for (const k in set) {
    if (k === 'mode' && n < 2) continue; // przy jednym warunku łączenie nie ma znaczenia
    if (k === 'span' && !ors.lic) continue;
    if (ors[k] !== set[k]) return false;
  }
  return true;
}

/**
 * Nazwa grupy orszaków „liczonych” (dawniej „aktywne”) zależna od konfiguracji — żeby w każdym
 * ustawieniu było jasne, kto to jest. { yes: „z licencją 2025–2027”, no: „bez licencji 2025–2027” }.
 */
function countedName(C) {
  const ys = C.ys, all = ors.mode === 'all' && C.U.length > 1;
  if (!C.U.length) return { yes: 'wszystkie znane orszaki', no: 'pozostałe' };
  const pk = packsActive(ys), L = pk ? 'licencją lub pakietem' : 'licencją';
  const lic = !ors.lic ? '' : ys.length === 1 ? L + ' ' + ys[0] : all ? L + ' co roku ' + yearsLabel(ys) : L + ' ' + yearsLabel(ys);
  const ord = ors.ord ? 'zamówieniem ' + seasonLabel(C.Y) : '';
  if (lic && !ord) {
    if (all && ys.length === 2) return { yes: 'przedłużyli (' + (pk ? 'licencja lub pakiet ' : 'licencja ') + ys[0] + ' i ' + ys[1] + ')', no: 'nie przedłużyli' };
    return { yes: 'z ' + lic, no: all ? 'pozostałe' : 'bez ' + lic.replace(L, pk ? 'licencji lub pakietu' : 'licencji') };
  }
  if (ord && !lic) return { yes: 'z ' + ord, no: 'bez ' + ord.replace('zamówieniem', 'zamówienia') };
  return { yes: 'z ' + lic + (all ? ' i ' : ' lub ') + ord, no: 'pozostałe' };
}
// Kolumna unikatowych: tylko gdy jest co scalać (kilka kolumn); bez warunków to jedyna kolumna liczb
const uShown = C => !C.U.length || (C.U.length > 1 && !!ors.cols.u);
const uTitle = C => !C.U.length ? 'Wszystkie znane orszaki w wierszu (bez warunków)'
  : ors.mode === 'any'
    ? 'Każdy orszak liczony raz — także gdy ma licencje z kilku lat' + (ors.ord ? ' albo też zamówienie w sezonie' : '') +
      '. Suma kolumn obok bywa większa, bo jeden orszak może być w kilku.'
    : 'Orszaki spełniające wszystkie warunki naraz: ' + C.U.map(t => t.short).join(' + ') + '.';
const KNOWN_TITLE = 'Wszystkie znane orszaki w wierszu — niezależnie od wybranych lat i warunków: klienci z miejscowością lub województwem w notatce ' +
  'oraz kupujący licencję z dowolnego roku (bez pominiętych tagami). Zmienia się tylko po zmianie tagów lub danych w sklepie.';

/** Liczy zestawienie dla bieżących opcji. */
function computeOrszaki() {
  const Y = year();
  const ys = rangeYears(Y);
  const U = units(Y);
  const excl = new Set(ors.excl), stEx = new Set(ors.stEx);
  const groups = new Map();
  const group = key => {
    if (!groups.has(key)) groups.set(key, { key, u: 0, tc: U.map(() => 0), known: 0, label: '', values: new Map() });
    return groups.get(key);
  };
  const stats = { pop: 0, u: 0, multi: 0, known: 0, tc: U.map(() => 0), licAny: 0, fromPostcode: 0,
    status: new Map() }; // liczniki statusów licencji — także odznaczonych, żeby było widać, ile odpada
  const tagCounts = new Map();
  const activeSet = new Set();
  const unlinked = [];

  for (const e of state.orszaki.orszaki) {
    // Wpisy tylko z zamówieniami licencji w nieliczonych statusach (licOrders) służą wyłącznie do „Do sprawdzenia”
    if (!e.reg && !(e.lic && e.lic.length) && !(e.ord && e.ord.length)) continue;
    if (isOrszak(e)) for (const t of e.tags || []) tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
    if ((e.tags || []).some(t => excl.has(t))) continue;
    const hits = U.map(t => t.test(e));
    const n = hits.filter(Boolean).length;
    const active = U.length === 0 ? true : ors.mode === 'any' ? n > 0 : n === U.length;
    if (ors.reg && !isOrszak(e)) {
      // Spełnia warunki, ale nie wiemy, z którego jest województwa — pokazujemy osobno, nie gubimy po cichu
      if (U.length && active) unlinked.push(e);
      continue;
    }
    stats.pop++;
    const g = group(wojGroup(e));
    if (g.key === UNKNOWN) { const v = e.wojLabel || e.woj; g.values.set(v, (g.values.get(v) || 0) + 1); }
    if (isOrszak(e)) { g.known++; stats.known++; if (e.woj) stats.fromPostcode++; }
    hits.forEach((h, j) => { if (h) { g.tc[j]++; stats.tc[j]++; } });
    if (ors.lic) {
      const st = licStatus(e, ys);
      if (st !== null) {
        stats.status.set(st, (stats.status.get(st) || 0) + 1);
        if (!stEx.has(st)) stats.licAny++;
      }
    }
    if (active) {
      activeSet.add(e);
      stats.u++;
      g.u++;
      if (n > 1) stats.multi++;
    }
  }
  for (const [k] of WOJ) group(k).label = WOJ_LABEL[k];
  group(UNKNOWN).label = 'nierozpoznane województwo';
  group(NO_WOJ).label = 'bez województwa';
  const tags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12);
  for (const t of ors.excl) if (!tags.some(x => x[0] === t)) tags.push([t, 0]);
  return { Y, ys, U, groups: [...groups.values()], stats, tags, activeSet, unlinked };
}

/** Zdanie: kogo liczymy na liście „liczone” i w kolumnie unikatowych. */
function definitionText(C) {
  const excl = ors.excl.length ? ' (bez oznaczonych ' + ors.excl.map(t => '#' + t).join(', ') + ')' : '';
  if (!C.U.length) return 'Liczymy każdy ' + (ors.reg ? 'znany orszak' : 'klient sklepu') + excl + ' — bez warunków.';
  const parts = [];
  if (ors.lic) {
    const st = ors.stEx.length ? ' (bez statusu ' + ors.stEx.map(s => '„' + (s === '?' ? 'nieznany' : statusName(s)) + '”').join(', ') + ')' : '';
    parts.push((C.ys.length === 1 ? 'licencję ' + C.ys[0]
      : ors.mode === 'any' ? 'licencję ' + orList(C.ys) : 'licencję z każdego roku: ' + orList(C.ys, 'i')) + st);
  }
  if (ors.ord) parts.push('zamówienie w sezonie ' + seasonLabel(C.Y));
  return (ors.reg ? 'Orszak' : 'Klient sklepu') + excl + ' jest liczony, jeśli ma ' + parts.join(ors.mode === 'any' ? ' lub ' : ' oraz ') + '.';
}

export function renderOrszaki() {
  const wrap = $('resultOrszaki');
  wrap.style.opacity = 1;
  const data = state.orszaki;
  if (!data.orszaki.length) {
    wrap.replaceChildren(el('div', { class: 'empty' }, data.sync.clientsPending
      ? 'Notatki klientów jeszcze się pobierają — spróbuj ponownie za kilka minut.'
      : 'Brak danych o klientach i zamówieniach.'));
    return;
  }
  const C = computeOrszaki();
  C.names = countedName(C); C.defText = definitionText(C);   // dla listy orszaków (licencjeOrszakiLista.js)
  // Stan w cyklu odnowienia: orszaki (bez pominiętych tagami), wspólny stan dla kont jednego orszaku (ok); zależy od „dziś”
  const exclTags = new Set(ors.excl);
  C.late = cleanLateDays(ors.late); C.today = todayIso();
  C.cycle = licCycle(state.orszaki.orszaki.filter(e => isOrszak(e) && !(e.tags || []).some(t => exclTags.has(t))), C.Y, C.today, C.late);
  if (ors.stan && CYCLE_KEYS.indexOf(ors.stan) < 0) ors.stan = null;
  const { Y, U } = C;
  const set = patch => { Object.assign(ors, patch); saveOrs(); hooks.updateTexts(); renderOrszaki(); };
  advancedPanel(C, set); // treść w panelu „Ustawienia zaawansowane” u góry strony

  if (!U.length && !ors.reg) {
    wrap.replaceChildren(el('div', { class: 'empty' },
      'Zaznacz licencję, zamówienie w sezonie albo „Tylko orszaki” (wtedy policzymy wszystkie znane orszaki) — w „⚙ Ustawienia zaawansowane” u góry strony.'));
    afterRender();
    return;
  }

  let missing = null;
  if (C.unlinked.length) {
    const n = C.unlinked.length;
    missing = el('div', { class: 'notice warn' },
      el('b', null, '⚠ ' + n + ' ' + plural(n, 'kupujący spełnia', 'kupujących spełnia', 'kupujących spełnia') + ' warunki, ale nie ma ' +
        plural(n, 'go', 'ich', 'ich') + ' w zestawieniu. '),
      'Nie są orszakami: nie mają notatki orszaku ani zakupionej licencji (np. kupili tylko korony). ' +
      'Jeśli to orszak — uzupełnij notatkę u klienta w Selly. ',
      el('button', { type: 'button', class: 'link', onclick: () => {
        ors.woj = UNLINKED; ors.list = 'active'; renderOrszaki(); clearSearch();
        const d = $('detail'); if (d) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } }, 'Pokaż listę'));
  }
  const what = ors.lic ? 'z licencją ' + (packsActive(C.ys) ? 'lub pakietem ' : '') + yearsLabel(C.ys) : ors.ord ? 'z zamówieniem w sezonie ' + seasonLabel(Y) : '';
  // replaceChildren zamienia null na tekst „null” — puste sekcje odfiltrowujemy
  const result = sectionCard(1, 'Orszaki ' + (what ? what + ' ' : '') + 'wg województw',
    'Każda kolumna liczona osobno. Kliknij wiersz, żeby w sekcji 2 zobaczyć listę orszaków z tego województwa.', '',
    ...[summaryTiles(C), sumNote(C), cycleTiles(C), missing, renderWojTable(C)].filter(Boolean));
  wrap.replaceChildren(result, renderDetail(C), renderAnomalies(Y));
  mountDetail();   // lista orszaków (core/listView.js): stan z adresu, wczytanie po wstawieniu karty
  afterRender();
}

// Menu z polami wyboru było otwarte przed przeliczeniem — DOM jest budowany od nowa, więc otwieramy je ponownie
function afterRender() {
  const r = ors.reopen;
  ors.reopen = null;
  // Wejście z kafla stanu odnowień — przewiń do listy (po ustawieniu przewinięcia przez router)
  if (ors.scrollDetail && ors.stan) {
    ors.scrollDetail = false;
    setTimeout(() => { const d = $('detail'); if (d) d.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 0);
  }
  if (r && $(r.id) && $(r.id).menuOpen) $(r.id).menuOpen(r.idx);
}

/** Kafelki nad tabelą: liczba orszaków w każdej kolumnie (rok licencji, zamówienie), unikatowe, w bazie. */
function summaryTiles(C) {
  const { U, stats } = C;
  const tile = (n, label, title) => el('div', { class: 'tab static', title }, el('b', null, String(n)), el('span', null, label));
  const tiles = U.map((t, j) => tile(stats.tc[j], t.short, t.title));
  if (uShown(C)) tiles.push(tile(stats.u, U.length ? cap(countedName(C).yes) + ' (unikatowe)' : 'orszaki', uTitle(C)));
  if (ors.cols.known) tiles.push(tile(stats.known, 'w bazie (wszystkie znane)', KNOWN_TITLE));
  return el('div', { id: 'orsSummary' }, el('div', { class: 'tabs' }, tiles));
}

/** Pod kafelkami: orszaki z licencją roku i dopiski jak w „Przedłużeniach” (powtórne zamówienia, statusy nieliczone). */
function sumNote(C) {
  const { U, Y, stats } = C, j = U.findIndex(t => t.head === String(Y));
  if (!ors.lic || j < 0) return null;
  let repeats = 0;
  const outside = {}, excl = new Set(ors.excl), stEx = new Set(ors.stEx);
  for (const e of state.orszaki.orszaki) {
    if ((e.tags || []).some(t => excl.has(t))) continue;
    const now = (e.licOrders || []).filter(lo => lo.y === Y), ids = new Set(now.filter(lo => !lo.x && !stEx.has(String(lo.st))).map(lo => lo.id));
    if (ids.size) repeats += ids.size - 1;
    for (const id of new Set(now.filter(lo => lo.x).map(lo => lo.id))) { const st = String(now.find(lo => lo.id === id).st); outside[st] = (outside[st] || 0) + 1; }
  }
  const notes = countNotes(Y, repeats, outside);
  return notes.length ? el('p', { class: 'muted small', id: 'orsSum' }, 'Z licencją ' + Y + ': ', el('b', null, orszakow(stats.tc[j])), notes) : null;
}

/**
 * Kafle „Stan odnowień na sezon …”: liczba orszaków w każdym stanie (lib/licCycle.js). Każdy kafel to link filtrujący listę
 * (#/licencje/orszaki?stan=…); ponowny klik w wybrany kafel zdejmuje filtr. Tooltip = dokładna reguła dla bieżącego roku i progu.
 */
function cycleTiles(C) {
  const { Y, cycle } = C, info = cycleInfo(Y, C.late);
  if (!cycle.groups) return null;
  const tiles = CYCLE_KEYS.map(k => {
    const on = ors.stan === k;
    return el('a', { class: 'tab cyc-tile' + (info[k].cls ? ' ' + info[k].cls : ''), href: on ? '#/licencje/orszaki' : '#/licencje/orszaki?stan=' + k,
      'aria-current': on ? 'true' : null, 'data-stan': k,
      title: info[k].tip + '\n\n' + (on ? 'Kliknij, aby pokazać znowu całą listę.' : 'Kliknij, aby pokazać ich na liście orszaków poniżej.') },
      el('b', null, String(cycle.counts[k])), el('span', { class: 'tip' }, info[k].label));
  });
  const dupes = state.report && state.report.dupesTotal;
  const warn = coverageWarning(Y - 3, state.orszaki.dataFrom, 'stanów „nowi”, „wrócili” i „nie ma ich 2+ sezony”');
  return el('div', { id: 'orsCycle', class: 'cyc' },
    el('h3', { class: 'cyc-head' }, 'Stan odnowień na sezon ' + seasonLabel(Y),
      el('span', { class: 'muted small tip', title: 'Każdy orszak liczony raz — kilka kont jednego orszaku (rozpoznanych jak w „Przedłużeniach”) to jeden orszak, a kilka orszaków kupionych z jednego konta to kilka orszaków. ' +
        'Liczba orszaków z licencją do roku ' + Y + ': ' + cycle.groups + '. Próg spóźnienia: ' + C.late + ' dni (zmienisz w „⚙ Ustawienia zaawansowane”).' },
        ' · ' + orszakowN(cycle.groups) + ', próg ' + C.late + ' dni')),
    el('div', { class: 'tabs' }, tiles),
    warn ? el('div', { class: 'hint warn' }, warn) : null,
    dupes ? el('div', { class: 'hint small muted' }, 'Możliwe duplikaty orszaków: ' + dupes + ' ' + plural(dupes, 'para', 'pary', 'par') +
      ' (lista w „Przedłużeniach”) — nierozpoznany duplikat zawyża „nowych” i „nie ma ich”.') : null);
}
const orszakowN = n => n + ' ' + plural(n, 'orszak', 'orszaki', 'orszaków');

/** „Kogo liczymy” w panelu „Ustawienia zaawansowane” (widok orszaków): szybkie wybory, warunki, łączenie, zawężenie. */
function advancedPanel(C, set) {
  const { Y, ys, U, stats } = C;

  const presets = el('div', { class: 'presets' }, el('span', { class: 'muted small' }, 'Szybki wybór:'),
    PRESETS(Y).map(p => el('button', { type: 'button', class: 'chip', title: p.title, 'aria-pressed': String(presetMatches(p.set)),
      onclick: () => set(p.set) }, p.label)));

  const critCard = c => {
    const cb = el('input', { type: 'checkbox', 'aria-describedby': 'crit-' + c.key + '-d', 'aria-labelledby': 'crit-' + c.key + '-t' });
    cb.checked = c.on;
    cb.addEventListener('change', () => set({ [c.key]: cb.checked }));
    // Cała karta przełącza warunek — poza kontrolkami w środku (statusy)
    return el('div', { class: 'crit' + (c.on ? ' on' : ''),
      onclick: ev => { if (!ev.target.closest('input, button, a, details')) cb.click(); } },
      el('span', { class: 'count', title: 'Ile orszaków spełnia ten warunek' }, c.on ? String(c.count) : ''),
      el('div', { class: 'title' }, cb, el('span', { id: 'crit-' + c.key + '-t' }, c.title)),
      el('div', { class: 'desc', id: 'crit-' + c.key + '-d' }, c.desc),
      c.extra, c.warn ? el('div', { class: 'hint warn' }, c.warn) : null);
  };
  const cards = [
    critCard({ key: 'lic', on: ors.lic, count: stats.licAny,
      title: (packsActive(ys) ? 'Licencja lub pakiet z ' : 'Licencja z ') + (ys.length > 1 ? 'lat ' + yearsLabel(ys) : 'roku ' + Y),
      desc: 'Kupił licencję członkowską' + (packsActive(ys) ? ' albo pakiet startowy ' : ' ') + orList(ys) + '. Zakres lat ustawiasz u góry strony (od–do); każdy rok to osobna kolumna tabeli.',
      extra: ors.lic ? statusFilter(stats.status, set) : null,
      warn: ors.lic ? coverageWarning(ys[0], state.orszaki.dataFrom, 'licencji ' + ys[0]) : '' }),
    critCard({ key: 'ord', on: ors.ord, count: ors.ord ? stats.tc[U.length - 1] : 0,
      title: 'Zamówienie w sezonie ' + seasonLabel(Y),
      desc: 'Dowolne zamówienie (dowolny produkt) od 1 lipca ' + (Y - 1) + ' do 30 czerwca ' + Y + '. Osobna kolumna tabeli.',
      warn: ors.ord ? coverageWarning(Y, state.orszaki.dataFrom, 'tego sezonu') : '' }),
  ];

  const modeRow = el('div', { class: 'row' },
    el('span', { class: 'small', style: 'font-weight:600' }, 'Gdy warunków jest kilka (kilka lat, zamówienie):'),
    el('span', { class: 'seg', role: 'group', 'aria-label': 'Łączenie warunków' },
      el('button', { type: 'button', 'aria-pressed': String(ors.mode === 'any'), disabled: U.length < 2,
        title: 'Orszak jest liczony, jeśli spełnia co najmniej jeden warunek (np. licencja z któregokolwiek roku)', onclick: () => set({ mode: 'any' }) },
        'wystarczy którykolwiek (LUB)'),
      el('button', { type: 'button', 'aria-pressed': String(ors.mode === 'all'), disabled: U.length < 2,
        title: 'Orszak jest liczony, jeśli spełnia wszystkie warunki (np. licencja z każdego roku)', onclick: () => set({ mode: 'all' }) },
        'muszą być wszystkie (I)')),
    el('span', { class: 'small muted' }, U.length < 2 ? 'dotyczy kilku lat lub licencji z zamówieniem'
      : 'wpływa na kolumnę „(unikatowe)” i podział listy orszaków'));

  // Zawężenie: notatka orszaku + tagi
  const regCb = el('input', { type: 'checkbox' });
  regCb.checked = ors.reg;
  regCb.addEventListener('change', () => set({ reg: regCb.checked }));
  const scope = el('div', { class: 'row' },
    el('label', { title: 'Orszak = klient Selly z miejscowością orszaku lub województwem w notatce albo kupujący licencję (także bez konta). Bez tej opcji liczą się też pozostali kupujący (np. tylko korony), w wierszu „bez województwa”.' },
      regCb, 'Tylko orszaki: z miejscowością lub województwem w notatce albo z zakupioną licencją (także bez konta)'),
    C.tags.length ? el('span', { class: 'presets' }, el('span', { class: 'small muted' }, 'Pomiń oznaczonych:'),
      C.tags.map(([t, n]) => el('button', { type: 'button', class: 'chip', 'aria-pressed': String(ors.excl.indexOf(t) >= 0),
        title: n + ' ' + plural(n, 'orszak', 'orszaki', 'orszaków') + ' z tagiem #' + t,
        onclick: () => set({ excl: ors.excl.indexOf(t) >= 0 ? ors.excl.filter(x => x !== t) : ors.excl.concat(t) }) }, '#' + t))) : null);

  // Próg „spóźnione odnowienie” (stan w cyklu odnowienia) — zapamiętywany w przeglądarce
  const lateIn = el('input', { type: 'number', min: '0', max: String(LATE_DAYS_MAX), step: '1', value: String(C.late), id: 'orsLate', style: 'width:5.5em',
    title: 'Ile dni po dniu zakupu sprzed roku orszak może kupić licencję ' + Y + ', zanim uznamy go za spóźnionego (0–' + LATE_DAYS_MAX + ')' });
  lateIn.addEventListener('change', () => set({ late: cleanLateDays(lateIn.value) }));
  const lateRow = el('div', { class: 'row' },
    el('label', { for: 'orsLate', class: 'small tip', style: 'font-weight:600',
      title: 'Dotyczy kafli „Stan odnowień”: orszak, który miał licencję ' + (Y - 1) + ', jest „spóźniony”, gdy minęło więcej dni niż próg od dnia, w którym kupił rok temu ' +
        '(liczone wg dnia sezonu od 1 lipca); kupił ' + Y + ' po progu → „później niż rok temu”.' }, 'Spóźnione odnowienie: po'),
    lateIn, el('span', { class: 'small' }, 'dniach od daty zakupu sprzed roku'),
    el('span', { class: 'small muted' }, 'domyślnie 14'));

  $('orsOpts').replaceChildren(el('div', { id: 'orsOptsBody' },
    el('span', { class: 'label' }, 'Kogo liczymy w zestawieniu orszaków'),
    el('p', { class: 'muted small' }, definitionText(C)),
    el('fieldset', null, el('legend', { class: 'sr-only' }, 'Kogo liczymy'),
      presets, el('div', { class: 'crit-grid' }, cards), modeRow, scope),
    el('span', { class: 'label' }, 'Stan odnowień'), lateRow));
}

/**
 * Zwijany wybór statusów licencji w karcie warunku. Liczby = orszaki z licencją z lat zakresu
 * wg statusu najnowszego zamówienia licencji (także odznaczone statusy — widać, ile odpada).
 */
function statusFilter(counts, set) {
  const ex = ors.stEx;
  const ids = [...counts.keys()].concat(ex.filter(s => !counts.has(s)));
  if (!ids.length) return null;
  ids.sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0));
  const name = s => (s === '?' ? 'nieznany' : statusName(s));
  const update = next => set({ stEx: next });
  const on = ids.filter(s => ex.indexOf(s) < 0);
  const sum = ex.length
    ? el('span', { class: 'sum' }, el('b', null, on.length + ' z ' + ids.length), ' — bez: ' + ex.map(name).join(', '))
    : el('span', { class: 'sum' }, 'wszystkie (' + ids.length + ')');
  const det = el('details', { class: 'fold st-fold', open: !!ors.stOpen },
    el('summary', null, el('span', null, 'Statusy licencji'), sum),
    el('div', { class: 'st-list' },
      ids.map(s => {
        const box = el('input', { type: 'checkbox', value: s });
        box.checked = ex.indexOf(s) < 0;
        box.addEventListener('change', () => update(box.checked ? ex.filter(x => x !== s) : ex.concat(s)));
        return el('label', null, box, name(s) + ' ', el('b', null, String(counts.get(s) || 0)));
      }),
      ex.length ? el('button', { type: 'button', class: 'link', onclick: () => update([]) }, 'zaznacz wszystkie') : null));
  det.addEventListener('toggle', () => { ors.stOpen = det.open; });
  return det;
}

/** Karta sekcji widoku orszaków: numer kroku, tytuł, jednozdaniowe wyjaśnienie. */
function sectionCard(step, title, sub, extraClass, ...body) {
  return el('section', { class: 'card' + (extraClass ? ' ' + extraClass : '') },
    el('div', { class: 'card-head' },
      el('h2', null, step ? el('span', { class: 'step', 'aria-hidden': 'true' }, String(step)) : null, title),
      sub ? el('p', { class: 'sub' }, sub) : null),
    ...body);
}

// Licencję na rok L kupuje się zwykle od lipca L−1; zamówienia sezonu Y — od 1 lipca Y−1
function coverageWarning(first, dataFrom, what) {
  if (!dataFrom) return '';
  return dataFrom > (first - 1) + '-07-01' ? 'Dane ze sklepu są od ' + dataFrom + ' — wynik dla ' + what + ' może być niepełny.' : '';
}

/**
 * Tabela: 16 województw + zagranica, „Razem w województwach”, potem wiersze spoza województw
 * (nierozpoznane, bez województwa) i „Razem” = suma WSZYSTKICH wierszy powyżej — każdy orszak
 * jest w dokładnie jednym wierszu, więc sumy się zgadzają. Kolumny: każdy rok licencji z zakresu,
 * zamówienie w sezonie, opcjonalnie unikatowe i „w bazie” (menu „Kolumny”).
 */
function renderWojTable(C) {
  const { stats, U } = C;
  const cols = U.map((t, j) => ({ key: 'c' + j, grp: t.grp, head: t.head, title: t.title, val: g => g.tc[j] }));
  if (uShown(C)) cols.push({ key: 'u', head: U.length ? cap(countedName(C).yes) + ' (unikatowe)' : 'Orszaki', title: uTitle(C), val: g => g.u });
  if (ors.cols.known) cols.push({ key: 'known', head: 'W bazie', title: KNOWN_TITLE, val: g => g.known });
  // Kolumna z paskiem: unikatowe, a bez nich — najnowszy rok (ostatnia kolumna warunków)
  const mainKey = uShown(C) ? 'u' : 'c' + (U.length - 1);
  if (ors.sort !== 'name' && ors.sort !== 'main' && !cols.some(c => c.key === ors.sort)) { ors.sort = 'main'; ors.sortDir = 0; }
  const sortKey = ors.sort === 'main' ? mainKey : ors.sort;
  const sortCol = cols.find(c => c.key === sortKey);
  // Kierunek: domyślnie nazwy rosnąco, liczby malejąco; ponowny klik w ten sam nagłówek odwraca
  const sortDir = ors.sortDir || (sortKey === 'name' ? 1 : -1);
  const mainCol = cols.find(c => c.key === mainKey);

  const byLabel = (a, b) => a.label.localeCompare(b.label, 'pl');
  const main = C.groups.filter(g => WOJ_LABEL[g.key])
    .sort(sortKey === 'name' ? (a, b) => byLabel(a, b) * sortDir : (a, b) => (sortCol.val(a) - sortCol.val(b)) * sortDir || byLabel(a, b));
  const extra = [UNKNOWN, NO_WOJ].map(k => C.groups.find(g => g.key === k)).filter(g => g && (g.u || g.known || g.tc.some(Boolean)));
  const max = Math.max(1, ...main.concat(extra).map(mainCol.val));
  const barW = cols.length >= 4 ? 70 : 120;
  const sum = (gs, f) => gs.reduce((s, g) => s + f(g), 0);
  const sepAt = j => j === 0 || cols[j - 1].grp !== cols[j].grp || !cols[j].grp;
  const cls = (c, j) => (c.key === mainKey ? 'bar-cell' : 'n') + ' tc' + (sepAt(j) ? ' sep' : '');

  const ariaSort = key => (sortKey === key ? (sortDir > 0 ? 'ascending' : 'descending') : 'none');
  // Tooltip z wyjaśnieniem kolumny musi być na przycisku — jego własny „Sortuj” przykrywał tooltip nagłówka
  const sortBtn = (key, label, tip) => el('button', { type: 'button', class: tip ? 'tip' : null, title: (tip ? tip + '\n\n' : '') + (sortKey === key ? 'Kliknij, aby odwrócić kolejność' : 'Kliknij, aby posortować'),
    onclick: () => { if (sortKey === key) ors.sortDir = -sortDir; else { ors.sort = key; ors.sortDir = 0; } renderOrszaki(); } },
    label, sortMark(sortKey === key, sortDir > 0));
  const two = cols.some(c => c.grp);
  const rs = two ? { rowspan: '2' } : {};
  const r1 = [el('th', Object.assign({ 'aria-sort': ariaSort('name') }, rs), sortBtn('name', 'Województwo',
    'Województwo orszaku z komentarza zamówienia licencji, a bez niego — wg kodu pocztowego zamówienia. Kliknij wiersz, żeby zobaczyć listę orszaków.'))];
  for (let j = 0; j < cols.length;) {
    const c = cols[j];
    if (c.grp) {
      // Wspólny nagłówek nad kolejnymi kolumnami z tej samej grupy (Licencja / Zamówienie)
      let k = j; while (k < cols.length && cols[k].grp === c.grp) k++;
      const grpTip = (c.grp === 'Licencja' ? 'Liczba orszaków z licencją członkowską z danego roku.' : 'Liczba orszaków z dowolnym zamówieniem w sezonie.') +
        (k - j > 1 ? ' Każda kolumna liczona osobno — orszak może być w kilku.' : '');
      r1.push(el('th', { class: 'grp sep', colspan: String(k - j) }, el('span', { class: 'tip', title: grpTip }, c.grp)));
      j = k;
    } else {
      r1.push(el('th', Object.assign({ class: cls(c, j) + ' wrap', 'aria-sort': ariaSort(c.key) }, rs), sortBtn(c.key, c.head, c.title)));
      j++;
    }
  }
  const head = [el('tr', null, r1)];
  if (two) head.push(el('tr', { class: 'sub' }, cols.map((c, j) => c.grp
    ? el('th', { class: cls(c, j), 'aria-sort': ariaSort(c.key) }, sortBtn(c.key, c.head, c.title)) : null)));

  const cell = (c, j, n) => el('td', { class: cls(c, j) }, c.key === mainKey
    ? [el('b', null, String(n)), el('span', { class: 'bar', style: 'width:' + Math.round((n / max) * barW) + 'px' })]
    : String(n));
  const row = g => {
    const selected = ors.woj === g.key;
    let label = g.label;
    if (g.key === UNKNOWN) {
      const vals = [...g.values.entries()].sort((a, b) => b[1] - a[1]);
      label = el('span', null, el('span', { class: 'muted' }, g.label), el('br'),
        el('span', { class: 'small muted' }, vals.slice(0, 4).map(([v, n]) => '„' + v + '”' + (n > 1 ? ' ×' + n : '')).join(', ') +
          (vals.length > 4 ? ' i ' + (vals.length - 4) + ' innych' : '')));
    } else if (g.key === NO_WOJ) label = el('span', { class: 'muted' }, g.label);
    return el('tr', { class: 'pick' + (selected ? ' sel' : '') + (cols.some(c => c.val(g)) ? '' : ' muted'), tabindex: '0', 'aria-selected': String(selected),
      title: (g.key === UNKNOWN ? 'Województwo w notatce zapisane tak, że nie pasuje do żadnego z 16 — popraw notatkę w Selly.\n'
        : g.key === NO_WOJ ? 'Zamówienia licencji nie mają kodu pocztowego (albo orszak nie ma licencji) — nie wiemy, z którego województwa.\n' : '') +
        'Kliknij, aby zobaczyć listę orszaków: ' + g.label,
      onclick: () => { ors.woj = selected ? null : g.key; renderOrszaki(); clearSearch(); },
      onkeydown: ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.currentTarget.click(); } } },
      el('td', { style: 'white-space:normal' }, label),
      cols.map((c, j) => cell(c, j, c.val(g))));
  };
  const totalRow = (label, gs, trCls) => el('tr', { class: trCls },
    el('td', null, label), cols.map((c, j) => el('td', { class: cls(c, j) }, String(sum(gs, c.val)))));

  const body = el('tbody', null, main.map(row));
  const parts = [el('thead', null, head), body];
  if (extra.length) {
    parts.push(el('tbody', { class: 'subtotal' }, totalRow('Razem w województwach', main, 'sum')));
    parts.push(el('tbody', null,
      el('tr', null, el('td', { colspan: String(1 + cols.length), class: 'small muted', style: 'padding-top:12px' }, 'Poza województwami — brak kodu pocztowego w zamówieniu licencji:')),
      extra.map(row)));
  }
  parts.push(el('tfoot', null, totalRow(extra.length ? 'Razem (wszystkie wiersze)' : 'Razem', main.concat(extra))));

  const notes = [];
  if (U.length > 1) {
    notes.push('Każda kolumna liczona osobno — orszak z licencjami z kilku lat jest w kilku kolumnach' +
      (uShown(C) ? '; w kolumnie „(unikatowe)” jest raz.' : '. Liczbę unikatowych orszaków włączysz w menu „Kolumny”.'));
  }
  if (extra.some(g => g.key === UNKNOWN)) {
    notes.push('„Nierozpoznane” — w notatce jest województwo, ale zapisane tak, że nie pasuje do żadnego z 16 (wartości pod nazwą wiersza); popraw notatkę w Selly.');
  }
  if (extra.some(g => g.key === NO_WOJ)) {
    notes.push('„Bez województwa” — zamówienie licencji nie ma kodu pocztowego (lista „Licencje bez danych” na dole) albo orszak nie ma licencji' +
      (ors.reg ? '.' : ' (tu także kupujący, którzy nie są orszakami).'));
  }
  if (stats.fromPostcode) {
    notes.push('Województwo z komentarza zamówienia licencji; gdy komentarz go nie podaje — wg kodu pocztowego (przybliżenie: granice obszarów pocztowych nie pokrywają się dokładnie z województwami).');
  }
  notes.push('Kliknij wiersz, żeby zobaczyć listę orszaków.');
  const L = state.orszaki.link;
  if (L) {
    notes.push('Zakupy licencji połączone z klientem: po koncie ' + L.byAccount + ', po e-mailu ' + L.byEmail +
      ', po telefonie ' + L.byPhone + ', niepołączone ' + L.none + '.');
  }
  const s = state.orszaki.sync;
  notes.push('Dane: ' + (s.dataUntil ? 'zamówienia z ' + s.dataUntil : 'zamówienia w trakcie pobierania') +
    (s.clientsAt ? ', notatki klientów z ' + s.clientsAt : '') + '.');

  const colMenu = checkMenu({ id: 'wojCols', label: 'Kolumny', title: 'Pokaż lub ukryj kolumny tabeli', rerender: renderOrszaki, items: () => [
    { label: U.length < 2 ? 'Orszaki unikatowe' : cap(countedName(C).yes) + ' (unikatowe)', title: uTitle(C), checked: uShown(C), disabled: U.length < 2,
      note: U.length < 2 ? 'Dostępne przy kilku kolumnach (kilka lat licencji lub zamówienie) — przy jednej byłoby jej powtórzeniem.'
        : ors.mode === 'any' ? 'Każdy orszak raz, nawet z licencjami z kilku lat.' : 'Orszaki spełniające wszystkie warunki naraz.',
      onChange: v => { ors.cols = Object.assign({}, ors.cols, { u: v }); } },
    { label: 'W bazie (wszystkie znane orszaki)', title: KNOWN_TITLE, checked: !!ors.cols.known,
      note: 'Nie zależy od wybranych lat ani warunków.',
      onChange: v => { ors.cols = Object.assign({}, ors.cols, { known: v }); } },
  ] });

  // Telefon: przy 1–2 kolumnach liczb zwykła, zwarta tabela (17 województw na jednym ekranie, łatwe porównanie); od 3 kolumn — karty
  const wojTbl = asCards(el('table', { class: 'woj' + (cols.length >= 4 ? ' many' : '') }, parts), ['Województwo'].concat(cols.map(c => (c.grp ? c.grp + ' ' : '') + c.head)));
  if (cols.length <= 2) { wojTbl.classList.remove('lv-cards', 'lic-cards'); wojTbl.classList.add('woj-plain'); }
  return el('div', null,
    el('div', { class: 'toolbar' },
      el('span', { class: 'small muted' }, definitionText(C), ' ',
        el('button', { type: 'button', class: 'link', title: 'Otwórz „Ustawienia zaawansowane”: kogo liczymy, łączenie warunków, statusy, tagi', onclick: () => setAdvanced(true, true) }, 'Zmień')),
      el('span', { class: 'spacer' }),
      el('span', { class: 'toast', id: 'wojToast', role: 'status' }),
      colMenu,
      downloadMenuButton('wojMenu', () => wojTable(C, cols, main, extra), 'wojToast', false, { cls: 'secondary', title: 'Pobierz tabelę województw jako plik' })),
    el('div', { class: 'table-wrap', style: 'max-height:none' }, wojTbl),
    el('p', { class: 'muted small', style: 'margin-top:8px' }, notes.join(' ')));
}

function wojTable(C, cols, main, extra) {
  const columns = [{ header: 'Województwo', type: 'text' }]
    .concat(cols.map(c => ({ header: c.grp ? c.grp + ' ' + c.head : c.head, type: 'number' })));
  const line = (label, gs) => [label].concat(cols.map(c => gs.reduce((n, g) => n + c.val(g), 0)));
  const rows = main.map(g => line(g.label, [g]));
  if (extra.length) {
    rows.push(line('Razem w województwach', main));
    for (const g of extra) rows.push(line(g.label, [g]));
  }
  rows.push(line(extra.length ? 'Razem (wszystkie wiersze)' : 'Razem', main.concat(extra)));
  const span = C.ys.length > 1 ? C.ys[0] + '-' + C.Y : String(C.Y);
  return { file: 'orszaki-wojewodztwa-' + span, sheet: 'Województwa ' + span, columns, rows, note: 'Liczone: ' + definitionText(C) };
}

hooks.renderOrszaki = renderOrszaki;
