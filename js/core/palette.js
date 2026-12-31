// Szybkie wyszukiwanie (Ctrl+K): okno w środku ekranu — ekrany panelu, ostatnio otwarte miejsca i rekordy na żywo
// (zamówienia, klienci, produkty z istniejących akcji API), prefiksy zam: kli: prod: ekran:. Oraz okno pomocy „?” ze skrótami.
import { el } from './ui.js?v=56c844f7';
import { api } from './client.js?v=56c844f7';
import { go } from './router.js?v=56c844f7';
import { ITEMS, itemById, icon, menuModel, groupOf, groupById, keywordsOf } from './nav.js?v=56c844f7';
import { highlightParts, matchScreens, parseQuery, PREFIXES, score } from './search.js?v=56c844f7';
import { loadRecents, noteVisit, hashOf, TYPES, parseOrderQuery, yearNote, handQ } from './recents.js?v=56c844f7';
import { shortcuts, GOTO, saveCurrent, neighborRecord, scanIcon, classifyPaste } from './shortcuts.js?v=56c844f7';

const MIN_Q = 2, DEBOUNCE = 250, TOP = 5;
const GOTO_KEY = Object.fromEntries(Object.entries(GOTO).map(([k, id]) => [id, 'G ' + k.toUpperCase()]));
let cfg = { sellyHref: () => '#', isAdmin: () => false, canSee: () => true };
const RECENT_TOP = 5;   // „Ostatnio otwierane” w oknie szukania
let open = null;   // { close } — bieżące okno (paleta albo pomoc)

const hl = (text, q) => highlightParts(text, q).map(p => (p.hit ? el('mark', null, p.t) : p.t));
const kbd = t => el('kbd', null, t);
const closeAny = () => { if (open) open.close(); };

function overlay(cls, label, node) {
  const ov = el('div', { class: 'pal-overlay ' + cls, onmousedown: e => { if (e.target === ov) closeAny(); } }, node);
  node.setAttribute('role', 'dialog'); node.setAttribute('aria-modal', 'true'); node.setAttribute('aria-label', label);
  document.body.append(ov);
  return ov;
}

// ─── Paleta ─────────────────────────────────────────────────────────────────

const REC = {
  orders: { title: 'Zamówienia', type: 'order', run: async q => {
    // Numer zamówienia: trafione zamówienie (bez roku: bieżący, a gdy go brak — poprzedni) na górze, potem pozostałe zawierające
    const pn = parseOrderQuery(q), list = api('orders:list', { q, pageSize: TOP, broad: 1 });
    if (!pn) return list;
    const [res, d] = await Promise.all([api('orders:resolve', { q }).catch(() => null), list]);
    if (!res || !res.found) return d;
    const hit = (d.rows || []).find(r => String(r.id) === res.id) || { id: res.id, number: res.number };
    return { ...d, rows: [{ ...hit, note: yearNote(res) }, ...(d.rows || []).filter(r => String(r.id) !== res.id)] };
  },
    row: r => ({ id: r.id, label: r.number || r.id, sub: [r.note || '', [r.firstName, r.lastName].filter(Boolean).join(' ') || r.company || '', r.due != null ? r.due + ' zł' : r.total != null ? r.total + ' zł' : ''].filter(Boolean).join(' · ') }) },
  clients: { title: 'Klienci', type: 'client', run: q => api('clients:list', { q, pageSize: TOP }),
    row: r => ({ id: r.id, label: r.name || r.company || ('Klient ' + r.id), sub: [r.company && r.company !== r.name ? r.company : '', r.city].filter(Boolean).join(' · ') }) },
  products: { title: 'Produkty', type: 'product', run: q => api('products:list', { q, pageSize: TOP }),
    row: r => ({ id: r.id, label: r.name || ('Produkt ' + r.id), sub: [r.code, r.ean].filter(Boolean).join(' · ') }) },
};

// Działania (nie ekrany): „Skanuj kod” — arkusz z aparatem / czytnikiem / wpisaniem (core/scan.js)
const SCAN_ROW = { type: 'action', label: 'Skanuj kod', sub: 'EAN produktu, numer zamówienia albo list przewozowy', iconEl: scanIcon, href: '#', run: () => import('./scan.js?v=56c844f7').then(m => m.openScan()),   // arkusz skanera wczytywany dopiero przy użyciu
  tip: 'Otwiera skaner: aparat (jeśli przeglądarka go obsługuje), czytnik kodów albo wpisanie kodu' };
const SCAN_WORDS = 'Skanuj kod skaner kod kreskowy EAN aparat czytnik';

// Wklejony tekst rozpoznany jako konkretna rzecz (numer zamówienia, EAN, list przewozowy, NIP, e-mail, numer faktury) → pierwsza pozycja.
// Reguły są w shortcuts.js (classifyPaste, nad core/scan.js classify). To działania bez `recent`: nie trafiają do „Ostatnio otwierane”;
// e-mail i NIP lądują tylko w parametrze wyszukiwania listy (?q=), jak przy zwykłym wpisaniu w pole szukania listy.
function pasteRows(raw) {
  const c = classifyPaste(raw);
  if (!c.value) return [];
  const e = encodeURIComponent(c.value), row = (label, sub, href, tip, run) => ({ type: 'action', label, sub, icon: 'search', href, tip, run, q: '' });
  // NIP i e-mail nie idą do adresu: fraza trafia do pamięci listy klientów (ten sam mechanizm co memQ)
  const toClients = () => { handQ('/klienci', c.value); go('/klienci', location.hash === '#/klienci' ? { replace: true } : undefined); };
  const parcel = v => row('Szukaj zamówienia po numerze przesyłki ' + v, 'List przewozowy', '#/zamowienia?q=' + encodeURIComponent(v), 'Lista zamówień z tym numerem przesyłki');
  switch (c.kind) {
    case 'order': return [row('Otwórz zamówienie ' + c.value, 'Numer zamówienia', '#/zamowienia?q=' + e, 'Otwiera kartę zamówienia o tym numerze (bez roku: bieżący rok, a gdy go brak — poprzedni); gdy nie istnieje, pokazuje wyszukiwanie',
      () => import('./scan.js?v=56c844f7').then(m => m.routeCode(c.value)))];
    case 'ean': return [row('Szukaj produktu po EAN ' + c.value, 'Kod kreskowy', '#/produkty/tryb-magazynowy?q=' + e, 'Otwiera Tryb magazynowy z tym kodem EAN (stan, lokalizacje)')];
    case 'parcel': return [parcel(c.value)];
    case 'nip': return [row('Szukaj klienta po NIP ' + c.value, 'NIP', '#/klienci', 'Lista klientów z tym NIP w danych do faktury (NIP nie trafia do adresu strony)', toClients),
      ...(c.alt && c.alt.kind === 'parcel' ? [parcel(c.alt.value)] : [])];
    case 'email': return [row('Szukaj klienta po e-mailu ' + c.value, 'E-mail', '#/klienci', 'Lista klientów z tym adresem e-mail (adres nie trafia do adresu strony)', toClients)];
    case 'invoice': return [row('Szukaj faktury ' + c.value, 'Numer faktury', '#/zamowienia/faktury?q=' + e, 'Lista faktur ze wszystkich zamówień, wyszukana po tym numerze')];
    default: return [];
  }
}

function screenRows(q, limit) {
  const ok = i => (!i.admin || cfg.isAdmin()) && cfg.canSee(i.id);
  const vis = ITEMS.filter(ok);
  const sec = i => { const g = groupById(groupOf(i.id)); return g ? g.title : 'Menu główne'; };
  // bez zapytania: menu główne; z zapytaniem: nazwa, grupa, synonimy i nazwy z Selly
  const list = q ? matchScreens(vis, q, sec, limit, keywordsOf) : menuModel(ok).primary.slice(0, limit);
  return list.map(i => ({ type: 'screen', label: i.title, sub: sec(i) + (i.kind === 'soon' ? ' · wkrótce' : ''), icon: i.kind === 'selly' ? 'external' : 'sliders', ext: i.kind === 'selly',
    href: i.kind === 'selly' ? cfg.sellyHref(i.a) : i.to ? '#' + i.to : '#/' + i.id, hint: GOTO_KEY[i.id] || '', tip: i.tip || (i.kind === 'soon' ? 'W planie w panelu OSA — na razie strona z linkiem do panelu Selly' : ''), _id: i.id }));
}

export function openPalette(initial) {
  closeAny();
  let seq = 0, timer = 0, active = 0, rows = [];
  const input = el('input', { type: 'text', class: 'pal-input', id: 'palInput', placeholder: 'Szukaj ekranów, zamówień, klientów, produktów…', autocomplete: 'off', spellcheck: 'false',
    'aria-label': 'Szukaj w panelu', 'aria-controls': 'palList', title: 'Wpisz nazwę ekranu, numer zamówienia, nazwisko klienta albo nazwę produktu' });
  const list = el('div', { class: 'pal-list', id: 'palList', role: 'listbox' });
  const box = el('div', { class: 'pal' },
    el('div', { class: 'pal-top' }, icon('search'), input, el('span', { class: 'pal-esc', title: 'Esc zamyka okno' }, kbd('Esc'))),
    list,
    el('div', { class: 'pal-foot' }, el('span', null, kbd('↑↓'), ' nawigacja · ', kbd('Enter'), ' otwórz · ', kbd('Esc'), ' zamknij')));
  const ov = overlay('pal-search', 'Szukaj w panelu', box);

  function close() { clearTimeout(timer); seq++; ov.remove(); open = null; }
  open = { close };

  const rowEl = (r, idx) => el('a', { class: 'pal-row' + (idx === active ? ' on' : ''), role: 'option', 'aria-selected': String(idx === active), 'data-i': String(idx), href: r.href || '#', title: r.tip || (r.ext ? 'Otwiera panel Selly w nowej karcie' : null),
    target: r.ext ? '_blank' : null, rel: r.ext ? 'noopener' : null, onmousemove: () => { if (active !== idx) { active = idx; paintActive(); } },
    onclick: e => { e.preventDefault(); activate(r); } },
    r.iconEl ? r.iconEl() : icon(r.icon || 'box'), el('span', { class: 'pal-label' }, hl(r.label, r.q)), r.sub ? el('span', { class: 'pal-sub' }, hl(r.sub, r.q)) : null,
    r.ext ? el('span', { class: 'pal-ext', title: 'Tylko w panelu Selly — nowa karta', 'aria-hidden': 'true' }, '↗') : null,
    r.hint ? el('span', { class: 'pal-hint', title: 'Skrót klawiszowy przejścia do tego ekranu' }, r.hint.split(' ').map(kbd)) : null);

  function paintActive() {
    for (const a of list.querySelectorAll('.pal-row')) {
      const on = Number(a.dataset.i) === active;
      a.classList.toggle('on', on); a.setAttribute('aria-selected', String(on));
      if (on) a.scrollIntoView({ block: 'nearest' });
    }
  }

  /** groups: [{ title, rows, note? }] → lista; rows dostają indeksy do nawigacji strzałkami. */
  function paint(groups) {
    rows = []; const nodes = [];
    for (const g of groups) {
      if (g.rows && g.rows.length) nodes.push(el('div', { class: 'pal-group' }, g.title));
      for (const r of g.rows || []) { nodes.push(rowEl(r, rows.length)); rows.push(r); }
      if (g.note) nodes.push(el('div', { class: 'pal-note', 'data-note': g.noteKey || '' }, g.note));
      if (g.tips) nodes.push(g.tips);
    }
    if (!nodes.length) nodes.push(el('div', { class: 'pal-note' }, 'Brak wyników.'));
    active = Math.min(active, Math.max(0, rows.length - 1));
    list.replaceChildren(...nodes);
    paintActive();
  }

  const tips = () => el('div', { class: 'pal-tips' }, ...PREFIXES.map(p => el('button', { type: 'button', class: 'pal-tip tip', title: p.tip + '. Kliknij, aby wstawić prefiks.',
    onclick: () => { input.value = p.key + ': '; input.focus(); update(); } }, el('code', null, p.key + ':'), ' ' + p.title)));

  const recentRows = () => loadRecents().slice(0, RECENT_TOP).map(e => ({ type: e.t, label: e.label, sub: TYPES[e.t].name, icon: TYPES[e.t].icon, href: hashOf(e), recent: e, q: '' }));

  let recGroups = {};   // wyniki rekordów z ostatniego zapytania: scope → { rows, state }
  function render() {
    const { scope, q } = parseQuery(input.value);
    const groups = [];
    if (!q && !scope) {
      groups.push({ title: 'Ostatnio otwierane', rows: recentRows() });
      groups.push({ title: 'Wskazówki', rows: [], tips: el('div', null, el('div', { class: 'pal-group' }, 'Wskazówki'), tips(), el('div', { class: 'pal-note' }, 'Wpisz prefiks, aby szukać tylko w jednej grupie. Skrót ? pokazuje wszystkie skróty klawiszowe.')) });
      groups.push({ title: 'Menu główne', rows: screenRows('', 12).map(r => ({ ...r, q: '' })) });
      groups.push({ title: 'Działania', rows: [{ ...SCAN_ROW, q: '' }] });
    } else {
      if (!scope) groups.push({ title: 'Rozpoznano', rows: pasteRows(q) });
      if (!scope || scope === 'screens') groups.push({ title: 'Ekrany', rows: screenRows(q, 8).map(r => ({ ...r, q })) });
      if ((!scope || scope === 'screens') && q.length >= 3 && score(SCAN_WORDS, q) > 0) groups.push({ title: 'Działania', rows: [{ ...SCAN_ROW, q }] });
      for (const k of ['orders', 'clients', 'products']) {
        if (scope && scope !== k) continue;
        const st = recGroups[k];
        if (q.length < MIN_Q) { if (scope === k) groups.push({ title: REC[k].title, rows: [], note: 'Wpisz co najmniej ' + MIN_Q + ' znaki.' }); continue; }
        const g = { title: REC[k].title, rows: st && st.rows ? st.rows.map(r => ({ ...r, q })) : [] };
        if (!st || st.loading) g.note = 'Szukam: ' + REC[k].title.toLowerCase() + '…'; else if (st.err) g.note = REC[k].title + ': nie udało się wyszukać.';
        else if (!st.rows.length && scope === k) g.note = 'Brak wyników.';
        groups.push(g);
      }
    }
    paint(groups);
  }

  function fetchRecords() {
    clearTimeout(timer); const my = ++seq;
    const { scope, q } = parseQuery(input.value);
    recGroups = {};
    if (q.length < MIN_Q || scope === 'screens') { render(); return; }
    const kinds = ['orders', 'clients', 'products'].filter(k => !scope || scope === k);
    for (const k of kinds) recGroups[k] = { loading: true };
    render();
    timer = setTimeout(() => {
      for (const k of kinds) {
        Promise.resolve().then(() => REC[k].run(q)).then(d => {
          if (my !== seq) return;   // nieaktualny wynik (zapytanie zmieniło się albo okno zamknięto)
          const r = REC[k];
          recGroups[k] = { rows: ((d && d.rows) || []).slice(0, TOP).map(x => { const v = r.row(x); return { type: r.type, label: String(v.label), sub: v.sub, icon: TYPES[r.type].icon, href: hashOf({ t: r.type, id: v.id }), recent: { t: r.type, id: v.id, label: String(v.label) } }; }) };
          render();
        }).catch(() => { if (my !== seq) return; recGroups[k] = { err: true, rows: [] }; render(); });
      }
    }, DEBOUNCE);
  }

  function update() { active = 0; fetchRecords(); }

  function activate(r) {
    if (!r) return;
    close();
    if (r.run) { r.run(); return; }
    if (r.ext) { window.open(r.href, '_blank', 'noopener'); return; }
    if (r.recent) noteVisit(r.recent);
    go(r.href.replace(/^#/, ''));
  }

  input.addEventListener('input', update);
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (rows.length) { active = (active + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length; paintActive(); } }
    else if (e.key === 'Enter') { e.preventDefault(); activate(rows[active]); }
    else if (e.key === 'Tab') { e.preventDefault(); input.focus(); }
  });
  input.value = initial || '';
  update();
  input.focus();
}

// ─── Pomoc „?” ──────────────────────────────────────────────────────────────

export function openHelp() {
  closeAny();
  const scr = shortcuts.screen(), it = itemById(scr);
  const sect = (title, entries) => el('div', { class: 'hlp-sec' }, el('h3', null, title),
    el('dl', null, entries.map(e => [el('dt', null, String(e.label).split(' / ').map((p, i) => [i ? ' / ' : '', p.split(' ').map(kbd)])), el('dd', null, e.desc)])));
  const local = shortcuts.list(scr);
  const box = el('div', { class: 'pal hlp' },
    el('div', { class: 'pal-top' }, el('strong', null, 'Skróty klawiszowe'), el('span', { class: 'pal-esc' }, kbd('Esc'))),
    el('div', { class: 'hlp-body' },
      sect('Wszędzie', shortcuts.list('global')),
      ...shortcuts.layerList().map(l => sect(l.title, l.entries)),
      local.length ? sect('Ten ekran' + (it ? ': ' + it.title : ''), local) : el('p', { class: 'muted small' }, 'Ten ekran nie ma własnych skrótów.'),
      el('p', { class: 'muted small' }, 'Skróty nie działają podczas pisania w polach (poza Ctrl+K, Ctrl+S i Esc) i nie zastępują innych skrótów przeglądarki. W oknach: Enter potwierdza (nie przy usuwaniu), Esc anuluje. Shift + klik w pole wyboru zaznacza zakres wierszy.'),
      el('p', { class: 'muted small', id: 'hlpEsc' }, 'Esc działa po kolei: zamyka otwarte okno, menu albo edycję sekcji; w polu szukania czyści je lub wraca do listy; na liście zdejmuje wyróżnienie wiersza (zaznaczenie zostaje — to samo robi klik poza tabelą); dopiero potem wraca z karty do listy. Przyciski ze skrótem mają go w podpowiedzi, np. „Wróć do listy (Esc / Backspace)”.')));
  const ov = overlay('hlp-overlay', 'Skróty klawiszowe', box);
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); open = null; };
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  open = { close };
}

/** [ / ]: sąsiedni rekord listy, z której otwarto kartę (zwykła zmiana adresu — strażnik niezapisanych zmian działa jak przy linku). */
function stepRecord(delta) {
  if (document.querySelector('[aria-modal="true"]')) return false;
  const h = neighborRecord(location.hash, delta);
  if (!h) return false;
  location.hash = h;
  return true;
}

// Elementy z własną obsługą strzałek (komórki kalkulatora cen, zakładki, przełączniki segmentowe, menu, kalendarz) i otwarte okna — strzałki zostają dla nich
const OWN_ARROWS = '[data-r][data-c], [role=tab], [role=tablist], [role=radiogroup], [role=radio], [role=menu], [role=menuitem], [role=listbox], [role=option], [role=slider], [role=spinbutton], [role=grid], [class^="dp-"], [data-own-arrows]';
/** ← / → (Shift = do krawędzi): przewija w poziomie szeroką tabelę — tę z fokusem, inaczej najbardziej widoczną na ekranie. false = nie obsłużono (zostaje zwykłe działanie). */
export function scrollWide(e) {
  if (typeof document === 'undefined') return false;
  const a = document.activeElement;
  if (a && a !== document.body && a.closest && a.closest(OWN_ARROWS)) return false;
  if (document.querySelector('.cf-overlay, dialog[open], .pal-overlay')) return false;
  const vw = window.innerWidth, vh = window.innerHeight;
  const wide = [...document.querySelectorAll('.table-wrap, [data-hscroll]')].filter(w => w.scrollWidth > w.clientWidth + 4 && w.offsetParent !== null);
  if (!wide.length) return false;
  const area = w => { const r = w.getBoundingClientRect(); return Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0)); };
  const w = (a && wide.find(x => x.contains(a))) || wide.sort((x, y) => area(y) - area(x))[0];
  if (!area(w)) return false;
  if (a === w) return false;   // przewijany kontener ma fokus — przeglądarka przewinie sama
  const dir = /left/.test(String(e && e.key).toLowerCase()) ? -1 : 1, max = w.scrollWidth - w.clientWidth;
  if ((dir < 0 && w.scrollLeft <= 0) || (dir > 0 && w.scrollLeft >= max - 1)) return false;
  const smooth = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (e && e.shiftKey) w.scrollTo({ left: dir < 0 ? 0 : max, behavior: smooth ? 'smooth' : 'auto' });
  else w.scrollBy({ left: dir * Math.max(120, Math.round(w.clientWidth * 0.6)), behavior: smooth ? 'smooth' : 'auto' });
  return true;
}
/** \ — zwiń / rozwiń menu boczne (na telefonie: wysuń / schowaj menu). */
export function toggleSidebar() {
  if (typeof document === 'undefined') return false;
  const col = document.getElementById('sbCollapse'), nav = document.getElementById('navToggle');
  const b = col && col.offsetParent !== null ? col : nav && nav.offsetParent !== null ? nav : null;
  if (!b) return false;
  b.click();
  return true;
}

/** Rejestruje skróty globalne i podaje powłoce zależności (adres Selly, rola). */
export function initPalette(o) {
  cfg = { ...cfg, ...o };
  shortcuts.scope('global', [
    { keys: ['ctrl+k'], label: 'Ctrl K', desc: 'Szukaj w panelu (ekrany, zamówienia, klienci, produkty)', run: () => openPalette(), tip: '#sbSearch, #tbSearch' },
    { keys: ['?'], label: '?', desc: 'Pokaż skróty klawiszowe', run: () => openHelp(), tip: '#keysHelp' },
    { keys: ['/'], label: '/', desc: 'Szukaj w panelu (na ekranach z listą: pole szukania listy)', run: () => openPalette() },
    { keys: ['ctrl+s'], label: 'Ctrl S', desc: 'Zapisz otwarty formularz (zapyta tylko przy ryzykownej zmianie)', run: () => saveCurrent() },
    { keys: ['['], label: '[', desc: 'Poprzedni rekord z listy, z której otwarto kartę', run: () => stepRecord(-1) },
    { keys: [']'], label: ']', desc: 'Następny rekord z listy, z której otwarto kartę', run: () => stepRecord(1) },
    { keys: ['\\'], label: '\\', desc: 'Zwiń / rozwiń menu boczne', run: () => toggleSidebar(), tip: '#sbCollapse' },
    { keys: ['arrowleft', 'arrowright', 'shift+arrowleft', 'shift+arrowright'], label: '← →', desc: 'Przewiń szeroką tabelę w lewo / w prawo (z Shift — do początku / końca)', run: e => scrollWide(e) },
    ...Object.entries(GOTO).map(([k, id]) => ({ keys: ['g ' + k], label: 'G ' + k.toUpperCase(), desc: 'Przejdź do: ' + (id === 'pulpit' ? 'Pulpit' : (itemById(id) || { title: id }).title),
      when: () => id === 'pulpit' || (!!itemById(id) && cfg.canSee(id)), run: () => { go('/' + id); }, tip: '#sidebar a[data-nav="' + id + '"]' })),
  ]);
}
export { openPalette as open };
