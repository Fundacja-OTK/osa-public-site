// Wspólny rejestr skrótów klawiszowych. Skróty globalne i skróty ekranu (moduł rejestruje je z opisem — widać je w oknie „?”).
// Ignorowane podczas pisania w polach (input / textarea / select / contenteditable) — poza Ctrl/Cmd+K i Ctrl/Cmd+S.
// Nigdy nie nadpisują skrótów przeglądarki: z Ctrl/Cmd działają tylko klawisze z MOD_OK (K = szukaj, S = zapisz), z Alt żadne.
// Konwencja liter (jedna litera = jedno znaczenie na wszystkich ekranach): F filtry · C kolumny · E eksport · R odśwież · N nowy ·
// X zaznacz · J/K lub ↓/↑ wiersz · Enter otwórz · [ ] poprzedni / następny rekord · Esc wróć · Ctrl+S zapisz · ? pomoc.

/** „G, potem litera” = przejście do ekranu (pozycje bez uprawnień pomija powłoka — core/palette.js). */
export const GOTO = { h: 'pulpit', z: 'zamowienia', s: 'speedmail', e: 'przesylki', p: 'produkty', m: 'magazyny', k: 'klienci', w: 'wplaty', r: 'raporty', l: 'licencje' };
/** Klawisze dozwolone z Ctrl/Cmd — reszta zostaje przeglądarce. */
const MOD_OK = new Set(['k', 's']);
const SEQ_MS = 1500;

export function isTyping(t) {
  if (!t) return false;
  const tag = String(t.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return !/^(checkbox|radio|button|submit|reset|file|range|color|image)$/i.test(t.type || 'text');
  return !!t.isContentEditable;
}

const normKey = k => (k === ' ' ? 'space' : String(k || '').toLowerCase());

/**
 * Wpis: { keys: ['f'] | ['g z'] | ['arrowdown', 'j'] | ['ctrl+k'], label: 'F', desc, run(e) — false = nie obsłużono,
 *         tip?: selektor CSS | węzeł | () => węzły — kontrolki tego skrótu: ich podpowiedź (title) dostaje „(F)”, patrz installKeyTips }.
 * opts: { blocked(): bool — np. otwarte okno dialogowe, now(): ms, onChange() — po zmianie skrótów (odświeżenie podpowiedzi) }.
 */
export function createRegistry(opts) {
  const o = opts || {};
  const now = o.now || (() => Date.now());
  const scopes = new Map();   // 'global' | id ekranu → wpisy
  const layers = new Map();   // id → { title, entries } — skróty widoku osadzonego na kilku ekranach (np. kalkulator cen); aktywne przez when(), mają pierwszeństwo
  let screen = '';
  let pending = null;         // { k, t } — pierwszy klawisz sekwencji

  const on = e => !e.when || e.when();   // wpis z when() → false jest nieaktywny i niewidoczny w „?” (np. ekran bez uprawnień)
  const norm = entries => entries.map(e => ({ ...e, keys: e.keys.map(k => k.toLowerCase()) }));
  const active = () => [...layers.values()].flatMap(l => l.entries).concat(scopes.get(screen) || [], scopes.get('global') || []).filter(on);
  const find = key => active().find(e => e.keys.includes(key));

  return {
    /** Zastępuje komplet skrótów danego zakresu (idempotentne — moduł może wołać przy każdym mount). */
    scope(id, entries) { scopes.set(id, norm(entries)); if (o.onChange) o.onChange(); },
    /** Warstwa skrótów widoku, który może być na różnych ekranach (np. kalkulator cen w karcie produktu i osobno): wpisy z when() (widok widoczny),
     *  sprawdzane przed skrótami ekranu; w pomocy „?” osobna sekcja `title`. Pusta lista usuwa warstwę. */
    layer(id, title, entries) { if (entries && entries.length) layers.set(id, { title, entries: norm(entries) }); else layers.delete(id); if (o.onChange) o.onChange(); },
    /** Aktywne warstwy dla pomocy „?”: [{ title, entries: [{ label, desc, keys }] }] (tylko te z co najmniej jednym aktywnym wpisem). */
    layerList: () => [...layers.values()].map(l => ({ title: l.title, entries: l.entries.filter(on).map(e => ({ label: e.label, desc: e.desc, keys: e.keys })) })).filter(l => l.entries.length),
    setScreen(id) { const s = id || ''; if (s !== screen) pending = null; screen = s;   // ten sam ekran (np. następna karta po „]”) nie kasuje zaczętej sekwencji „G …”
      if (o.onChange) o.onChange(); },
    /** Aktywne wpisy z kontrolkami: [{ tip, label }] (ekran + globalne) — dla podpowiedzi przy przyciskach. */
    tips: () => active().filter(e => e.tip).map(e => ({ tip: e.tip, label: e.label })),
    screen: () => screen,
    list(id) { return (scopes.get(id) || []).filter(on).map(e => ({ label: e.label, desc: e.desc, keys: e.keys })); },
    /** Zwraca true, gdy zdarzenie obsłużono. */
    handle(e) {
      if (e.defaultPrevented || e.isComposing) return false;
      const key = normKey(e.key), mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey && !e.shiftKey && MOD_OK.has(key)) {   // działa także podczas pisania w polu
        if (key !== 'k' && o.blocked && o.blocked()) return false;
        // pierwszy wpis, który coś zrobił (warstwa widoku może oddać Ctrl+S ekranowi albo globalnemu „Zapisz”)
        for (const en of active()) if (en.keys.includes('ctrl+' + key) && en.run(e) !== false) { e.preventDefault(); return true; }
        return false;
      }
      if (mod || e.altKey) return false;
      if (o.blocked && o.blocked()) return false;
      if (isTyping(e.target)) { pending = null; return false; }
      if (key === 'shift' || key === 'control' || key === 'alt' || key === 'meta') return false;
      if (pending && now() - pending.t <= SEQ_MS) {
        const en = find(pending.k + ' ' + key);
        pending = null;
        if (en && en.run(e) !== false) { e.preventDefault(); return true; }
        return false;
      }
      pending = null;
      if (active().some(x => x.keys.some(k => k.startsWith(key + ' ')))) { pending = { k: key, t: now() }; return false; }
      // ta sama litera może mieć kilka znaczeń zależnych od tego, co widać (E = eksport na liście, edycja na karcie) — pierwszy wpis, który coś zrobił
      const full = e.shiftKey && key.startsWith('arrow') ? 'shift+' + key : key;
      for (const en of active()) if (en.keys.includes(full) && en.run(e) !== false) { e.preventDefault(); return true; }
      return false;
    },
  };
}

// ─── Skrót w podpowiedzi (title) kontrolki ──────────────────────────────────
// Jedna forma w całym panelu: „Wróć do listy (Esc / Backspace)” — ta sama etykieta co w pomocy „?” i w oknie Ctrl+K.
// Kontrolka jest powiązana ze skrótem atrybutem data-kbd (ustawia go rejestr z pola `tip` wpisu albo moduł wprost, także w el()).
// Obserwator dokumentu dopisuje etykietę, gdy kontrolka się pojawi i gdy moduł zmieni jej title; na telefonie (pointer: coarse) nic nie robi.
const KBD = 'data-kbd', KBD_ON = 'data-kbd-on';
/** Tekst podpowiedzi z dopiskiem skrótu (bez dublowania: tekst już zawiera „(F)” albo starsze „(skrót: …)”). prev = poprzednio dopisana etykieta. */
export function keyTipText(title, label, prev) {
  let t = String(title || '');
  if (prev && prev !== label && t.endsWith(' (' + prev + ')')) t = t.slice(0, -(prev.length + 3));
  else if (prev && prev !== label && t === 'Skrót: ' + prev) t = '';
  if (!label) return t;
  if (t.includes('(' + label + ')') || t.includes('(skrót:') || t === 'Skrót: ' + label) return t;
  return t ? t + ' (' + label + ')' : 'Skrót: ' + label;
}
const tipsOff = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
function paintKeyTip(node) {
  const label = node.getAttribute(KBD) || '', prev = node.getAttribute(KBD_ON) || '';
  const t = node.getAttribute('title') || '', next = keyTipText(t, label, prev);
  if (next !== t) node.setAttribute('title', next);
  if (prev !== label) node.setAttribute(KBD_ON, label);
}
/** Wiąże kontrolkę ze skrótem: „Filtry…” → „Filtry… (F)” (i tak zostaje po zmianie title — patrz installKeyTips). */
export function addKeyTip(node, label) {
  if (!node || !label || !node.setAttribute) return node;
  node.setAttribute(KBD, label);
  if (!tipsOff()) paintKeyTip(node);
  return node;
}
const tipNodes = (doc, tip) => {
  try {
    if (typeof tip === 'function') return [].concat(tip() || []).filter(Boolean);
    if (typeof tip === 'string') return [...doc.querySelectorAll(tip)];
    return tip && tip.nodeType === 1 ? [tip] : [];
  } catch (e) { return []; }
};
/** Uzgadnia podpowiedzi z rejestrem: kontrolki aktywnych skrótów dostają data-kbd, każda z data-kbd — dopisek w title. */
export function syncKeyTips(reg, doc) {
  const d = doc || document;
  if (tipsOff()) return;
  for (const x of (reg || shortcuts).tips()) for (const n of tipNodes(d, x.tip)) if (n.getAttribute(KBD) !== x.label) n.setAttribute(KBD, x.label);
  for (const n of d.querySelectorAll('[' + KBD + ']')) paintKeyTip(n);
}
let tipTimer = 0, tipDoc = null;
const scheduleTips = () => { if (!tipDoc || tipTimer) return; tipTimer = setTimeout(() => { tipTimer = 0; syncKeyTips(shortcuts, tipDoc); }, 0); };
/** Raz z powłoką: obserwuje dokument (nowe kontrolki, zmiany title) i odświeża dopiski skrótów. */
export function installKeyTips(doc) {
  const d = doc || document;
  if (tipDoc || tipsOff() || typeof MutationObserver !== 'function') return;
  tipDoc = d;
  new MutationObserver(muts => {
    // własny zapis title (już z dopiskiem) nic nie zmienia, więc nie zapętla
    if (muts.some(m => m.type === 'childList' ? m.addedNodes.length : m.target.hasAttribute && m.target.hasAttribute(KBD))) scheduleTips();
  }).observe(d.body || d.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });
  scheduleTips();
}

// ─── Poprzedni / następny rekord ([ i ]) ─────────────────────────────────────
// Lista (core/listView.js) zapamiętuje adresy kart swoich wierszy w kolejności na ekranie; karta otwarta z tej listy
// przechodzi do sąsiedniej bez wracania. Tylko adresy (#/…/id) — bez treści wierszy; pamięć żyje do przeładowania strony.
const pathOf = h => String(h || '').replace(/^#/, '').split('?')[0];
let listCtx = [];
/** hrefs: adresy kart („#/klienci/12”) w kolejności wierszy. Pusta lista nie kasuje poprzedniej (karta mogła ją właśnie przesłonić). */
export function rememberRecords(hrefs) { const l = [...new Set((hrefs || []).filter(Boolean))]; if (l.length) listCtx = l; }
/** Adres sąsiedniego rekordu (delta ±1) względem bieżącego adresu albo '' (brak listy, pierwszy / ostatni, nie karta z tej listy). */
export function neighborRecord(hash, delta) {
  const i = listCtx.findIndex(h => pathOf(h) === pathOf(hash));
  return i < 0 ? '' : (listCtx[i + delta] || '');
}

// ─── Ctrl+S: „Zapisz” bieżącego formularza ───────────────────────────────────
/** Czy przycisk jest „zapisem” (a nie inną akcją główną, np. „Utwórz listy przewozowe”): tekst „Zapisz…” / „Zatwierdź…”, id z „Save” albo jawne data-save-key. */
export const isSaveButton = (text, id, flagged) => !!flagged || /^(zapisz|zatwierdź)/i.test(String(text || '').trim()) || /Save/.test(String(id || ''));
/**
 * Wybór przycisku dla Ctrl+S spośród kandydatów [{ node, scope }] (scope = formularz / sekcja / okno przycisku):
 * ten, w którego zakresie jest fokus; bez fokusu w żadnym — jedyny kandydat; przy kilku — żaden (nie zgadujemy, co zapisać).
 */
export function pickSave(cands, focused) {
  const inScope = cands.filter(c => c.scope && focused && c.scope.contains(focused));
  if (inScope.length) return inScope[inScope.length - 1].node;   // najgłębszy zakres jest ostatni w kolejności dokumentu
  return cands.length === 1 ? cands[0].node : null;
}
/** Klik w „Zapisz…” (ten sam przebieg co myszą: podgląd zmian, potwierdzenie). Zwraca false, gdy nie ma czego zapisać. */
export function saveCurrent(doc) {
  const d = doc || document;
  const vis = n => !n.disabled && n.offsetParent !== null && !n.closest('[hidden]');
  const modal = [...d.querySelectorAll('[aria-modal="true"]')].filter(n => n.offsetParent !== null).pop();
  const root = modal || d.querySelector('main.content') || d.body;
  const cands = [...root.querySelectorAll('button.primary:not(.danger), button[type=submit]:not(.danger), [data-save-key]')]
    .filter(n => vis(n) && isSaveButton(n.textContent, n.id, n.hasAttribute('data-save-key')))
    .map(node => ({ node, scope: node.closest('form, section, .card, [role=dialog], [role=alertdialog]') }));
  const b = pickSave(cands, d.activeElement);
  if (!b) return false;
  b.click();
  return true;
}

export const shortcuts = createRegistry({ blocked: () => typeof document !== 'undefined' && !!document.querySelector('.pal-overlay'), onChange: () => scheduleTips() });
export function installShortcuts(doc) {
  const d = doc || document;
  d.addEventListener('keydown', e => shortcuts.handle(e));
  // klik poza tabelą listy zdejmuje wyróżnienie wiersza (zaznaczenie pól wyboru zostaje, bez przewijania)
  d.addEventListener('pointerdown', e => clearRowsOutside(e.target), true);
  installKeyTips(d);
}

// ─── Skróty list („lista → karta”) ───────────────────────────────────────────
// Skróty ekranu „lista → karta” (Zamówienia, Produkty, Klienci): F filtry, E eksport, C kolumny, / szukaj, ↑↓ / J K wiersz,
// Enter otwiera, X zaznacza, R odświeża, N nowy, Esc wraca z karty. Listy na core/listView.js rejestrują się same (auto);
// moduł dopisuje tylko to, czego lista nie zna (back, export, extra) — id istniejących kontrolek.
const byId = id => (id && typeof id !== 'string' ? id : id ? document.getElementById(id) : null);   // id albo gotowy węzeł (core/listView.js)
const shown = n => !!n && !n.disabled && n.offsetParent !== null;
const HL = 'kb-hl';

const hlMem = new Map();   // tabela → id ostatnio podświetlonego / otwartego wiersza (wraca po powrocie z karty)
const hlOff = new Set();   // tabele, w których wyróżnienie zdjęto (Esc / klik poza) — przerysowanie go nie przywraca, strzałka zaczyna od zapamiętanego
const rowsOf = tableId => { const t = document.getElementById(tableId); return t && t.offsetParent !== null ? [...t.querySelectorAll('tbody tr[data-id]')] : []; };
const mark = (tableId, row, scroll) => {
  for (const r of document.querySelectorAll('#' + tableId + ' tbody tr.' + HL)) if (r !== row) r.classList.remove(HL);
  row.classList.add(HL); hlMem.set(tableId, row.dataset.id); hlOff.delete(tableId);
  if (scroll) row.scrollIntoView({ block: 'nearest' });
};
/** Podświetlenie wiersza klawiaturą: delta ±1 od bieżącego (bez bieżącego: zapamiętany, inaczej pierwszy / ostatni). Ukryta tabela = false. */
export function moveRow(tableId, delta) {
  const rows = rowsOf(tableId);
  if (!rows.length) return false;
  const cur = rows.findIndex(r => r.classList.contains(HL));
  if (cur < 0 && hlMem.has(tableId)) { const m = rows.findIndex(r => r.dataset.id === hlMem.get(tableId)); if (m >= 0) { mark(tableId, rows[m], true); return true; } }
  const i = Math.min(rows.length - 1, Math.max(0, cur < 0 ? (delta > 0 ? 0 : rows.length - 1) : cur + delta));
  mark(tableId, rows[i], true);
  return true;
}
/** Zapamiętaj wiersz (np. kliknięty myszą przed otwarciem karty) — po powrocie z karty będzie podświetlony. */
export function noteRow(tableId, id) { if (id != null) { hlMem.set(tableId, String(id)); hlOff.delete(tableId); } }
/** Zdejmuje wyróżnienie wiersza (klasa) bez przewijania i bez ruszania pól wyboru; pamięć zostaje — kolejna strzałka zaczyna od tego wiersza. */
export function clearRow(tableId) {
  const t = document.getElementById(tableId); if (!t) return false;
  const rows = [...t.querySelectorAll('tbody tr.' + HL)];
  for (const r of rows) r.classList.remove(HL);
  hlOff.add(tableId);
  return rows.length > 0;
}
/** Klik poza tabelą z wyróżnionym wierszem zdejmuje wyróżnienie (klik w samej tabeli — nie). */
export function clearRowsOutside(target) {
  if (typeof document === 'undefined') return;
  for (const r of document.querySelectorAll('tr.' + HL)) {
    const t = r.closest('table');
    if (t && t.id && !(target && target.nodeType === 1 && t.contains(target))) clearRow(t.id);
  }
}
/** Po przerysowaniu tabeli: przywróć podświetlenie zapamiętanego wiersza (bez przewijania — miejsce przywraca router). */
export function restoreRow(tableId) {
  const id = hlMem.get(tableId); if (id == null || hlOff.has(tableId)) return false;
  const row = rowsOf(tableId).find(r => r.dataset.id === id); if (!row) return false;
  mark(tableId, row, false);
  return true;
}
const hlRow = tableId => { const r = document.querySelector('#' + tableId + ' tbody tr.' + HL); return r && r.offsetParent !== null ? r : null; };
const popupOpen = () => [...document.querySelectorAll('.menu-pop:not([hidden]), .ms-pop:not([hidden]), [aria-modal="true"]')].some(n => n.getClientRects().length > 0 && !n.closest('details:not([open])'));
const checkOf = r => r && r.querySelector('td input[type=checkbox]:not(:disabled)');
const wired = new WeakSet();

const autoIds = new Map(), ownIds = new Map();   // ekran → kontrolki listy z core/listView.js / podane przez moduł
/**
 * Skróty ekranu „lista → karta”. Rejestracja z modułu albo automatyczna z listView (`auto: true`); oba źródła się łączą — moduł dopisuje to,
 * czego lista nie zna (back, export, extra), a lista daje resztę (tabela, filtry, kolumny, szukanie, R = odśwież, N = nowy).
 * ids: { screen, table, filters, export, cols, search, refresh, add, back, bar, select? (true = X zaznacza pole wyboru),
 *        extra: [{ keys, label, desc, id | sel, focus?, run? }] } — id / węzeł istniejących kontrolek; `sel` = selektor (pierwszy widoczny),
 *        `focus: true` = sam fokus, `run(e)` = własna akcja (false = nie obsłużono; id / sel wtedy tylko do podpowiedzi). Dopisuje też klawisze do podpowiedzi przycisków.
 */
export function registerListKeys(ids) {
  (ids.auto ? autoIds : ownIds).set(ids.screen, ids);
  return applyListKeys({ ...(autoIds.get(ids.screen) || {}), ...(ownIds.get(ids.screen) || {}), auto: undefined });
}
function applyListKeys(ids) {
  const target = x => (x.sel ? [...document.querySelectorAll(x.sel)].find(shown) : byId(x.id));
  const click = id => () => { const n = byId(id); if (!shown(n)) return false; n.click(); return true; };
  const entries = [];
  const tipOf = id => (!id ? null : typeof id === 'string' ? () => byId(id) : id);   // id albo węzeł → kontrolka do podpowiedzi
  const add = (keys, label, desc, run, tip) => entries.push({ keys, label, desc, run, tip: tip || null });
  // skróty modułu pierwsze: gdy ich kontrolki nie widać (np. karta zamknięta), litera przechodzi do skrótu listy
  for (const x of ids.extra || []) {
    if (x.run) { add(x.keys, x.label, x.desc, x.run, x.id ? tipOf(x.id) : x.sel ? () => document.querySelector(x.sel) : null); continue; }   // własna akcja modułu (false = nie obsłużono → litera idzie dalej)
    add(x.keys, x.label, x.desc, () => { const n = target(x); if (!shown(n)) return false; if (x.focus) n.focus(); else { n.focus({ preventScroll: true }); n.click(); } return true; },
      x.id ? tipOf(x.id) : x.sel ? () => document.querySelector(x.sel) : null);   // `sel`: podpowiedź na pierwszej pasującej (ta, którą skrót kliknie)
  }
  if (ids.filters) add(['f'], 'F', 'Pokaż lub ukryj panel filtrów', click(ids.filters), tipOf(ids.filters));
  if (ids.export) add(['e'], 'E', 'Otwórz menu eksportu', click(ids.export), tipOf(ids.export));
  if (ids.cols) add(['c'], 'C', 'Otwórz menu kolumn', click(ids.cols), tipOf(ids.cols));
  if (ids.search) {
    add(['/'], '/', 'Przejdź do pola wyszukiwania (↓ w polu = do wyników; Esc w pustym polu = z powrotem do listy)', () => { const n = byId(ids.search); if (!shown(n)) return false; n.focus(); if (n.select) n.select(); return true; }, tipOf(ids.search));
    const sn = byId(ids.search);
    // z pola szukania: ↓ przechodzi do pierwszego wyniku, Esc w pustym polu oddaje fokus liście (dalej działają J / K / Enter)
    if (sn && !wired.has(sn)) {
      wired.add(sn);
      sn.addEventListener('keydown', ev => {
        if (ev.defaultPrevented || ev.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey) return;
        if (ev.key === 'ArrowDown') {
          for (const r of document.querySelectorAll('#' + ids.table + ' tbody tr.' + HL)) r.classList.remove(HL);
          hlMem.delete(ids.table);
          if (moveRow(ids.table, 1)) { ev.preventDefault(); sn.blur(); }
        } else if (ev.key === 'Escape' && !sn.value) { ev.preventDefault(); sn.blur(); }
      });
    }
  }
  if (ids.refresh) add(['r'], 'R', 'Odśwież listę', click(ids.refresh), tipOf(ids.refresh));
  if (ids.add) add(['n'], 'N', 'Nowy: ' + (ids.addLabel || 'dodaj pozycję'), click(ids.add), tipOf(ids.add));
  add(['arrowdown', 'j'], '↓ / J', 'Następny wiersz listy', () => moveRow(ids.table, 1));
  add(['arrowup', 'k'], '↑ / K', 'Poprzedni wiersz listy', () => moveRow(ids.table, -1));
  add(['enter'], 'Enter', 'Otwórz podświetlony wiersz', e => {
    const r = hlRow(ids.table); if (!r || (e && e.target && /^(BUTTON|A|SUMMARY)$/.test(e.target.tagName))) return false;
    const a = r.querySelector('a[href^="#/"]'); (a || r).click(); return true;
  });
  if (ids.select) {
    add(['x'], 'X', 'Zaznacz lub odznacz podświetlony wiersz', () => { const c = checkOf(hlRow(ids.table)); if (!c) return false; c.click(); return true; });
    const extend = d => () => {
      const on = r => { const c = checkOf(r); if (c && !c.checked) c.click(); };
      if (!rowsOf(ids.table).length) return false;
      const r0 = hlRow(ids.table); if (r0) on(r0);
      moveRow(ids.table, d); on(hlRow(ids.table));
      return true;
    };
    add(['shift+arrowdown'], 'Shift ↓', 'Zaznacz wiersz i następny (zakres w dół)', extend(1));
    add(['shift+arrowup'], 'Shift ↑', 'Zaznacz wiersz i poprzedni (zakres w górę)', extend(-1));
    add(['a'], 'A', 'Przejdź do akcji dla zaznaczonych (pasek u dołu; Tab = kolejna akcja)', () => {
      const bar = ids.bar ? byId(ids.bar) : [...document.querySelectorAll('main.content .lv-bar')].find(shown);
      const b = shown(bar) && [...bar.querySelectorAll('button, a[href]')].find(n => shown(n) && !n.matches('.link, .linkbtn'));
      if (!b) return false; b.focus(); return true;
    });
  }
  // Esc — kolejność: otwarte okno / menu / edycja (mają własną obsługę) → pole szukania (czyści / oddaje fokus liście) →
  // wyróżnienie wiersza (zdejmuje) → dotychczasowe zachowanie ekranu (karta: wróć do listy)
  if (ids.back) add(['escape', 'backspace'], 'Esc / Backspace', 'Wróć z karty do listy (to samo miejsce, filtry i podświetlony wiersz)', () => {
    if (popupOpen()) return false;   // otwarte menu / okno: Esc należy do niego
    const n = byId(ids.back); if (!shown(n)) return false; n.click(); return true;
  }, tipOf(ids.back));
  add(['escape'], 'Esc', 'Lista: zdejmij wyróżnienie wiersza (zaznaczenie zostaje; ↓ / J wraca do tego wiersza)', () => {
    if (popupOpen() || !hlRow(ids.table)) return false;
    return clearRow(ids.table);
  });
  shortcuts.scope(ids.screen, entries);
}

// ─── Czytnik kodów-klawiatura (część core/scan.js potrzebna od startu; arkusz „Skanuj” i aparat — leniwie w scan.js) ───
export const MAX_CODE = 64;
export const WEDGE_GAP = 50;            // czytnik-klawiatura: odstęp między znakami < 50 ms
export const WEDGE_MIN = 4;             // … i co najmniej 4 znaki przed Enterem

/** Kod do użycia w adresie / wyszukiwaniu: tylko [\w\-/ .], najwyżej 64 znaki, bez spacji na brzegach. */
export function cleanCode(raw) {
  return String(raw == null ? '' : raw).replace(/[^\w\-/ .]/g, '').trim().slice(0, MAX_CODE).trim();
}

// ─── Klasyfikacja kodu (czysta; tu, bo shortcuts.js ładuje się od startu — paleta i scan.js korzystają z jednej definicji) ───

/** Poprawna suma kontrolna GTIN (EAN-8, UPC-A 12, EAN-13, GTIN-14). */
export function gtinOk(d) {
  const s = String(d == null ? '' : d);
  if (!/^(\d{8}|\d{12,14})$/.test(s)) return false;
  let sum = 0;
  for (let i = s.length - 2, k = 0; i >= 0; i--, k++) sum += Number(s[i]) * (k % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(s[s.length - 1]);
}

/** Tekst do wyszukania EAN: zera wiodące obcięte do 12 cyfr — wyszukiwanie „zawiera” trafia wtedy i w zapis 12-, i 13-cyfrowy. */
const eanQuery = d => { let v = d; while (v.length > 12 && v[0] === '0') v = v.slice(1); return v; };

/**
 * Co to za kod? → { kind: 'ean' | 'order' | 'parcel' | 'text', value }.
 *  order  — numer zamówienia: „261/2022”, „#261”, sam numer do 7 cyfr (dłuższe cyfry to już EAN / list przewozowy);
 *  ean    — 8 / 12 / 13 / 14 cyfr z poprawną sumą kontrolną (value bez zbędnych zer wiodących);
 *  parcel — list przewozowy: UPS 1Z…, DHL JJD…, UPU (AB123456789PL), DPD (13–14 cyfr + litera), 10–30 cyfr bez sumy EAN;
 *  text   — reszta (kod produktu, nazwa) → zwykłe wyszukiwanie.
 */
export function classify(raw) {
  const v = cleanCode(raw);
  const c = v.replace(/\s+/g, '');
  if (!c) return { kind: 'text', value: '' };
  let m = /^#?(\d{1,9})\/(\d{4})$/.exec(c);
  if (m) return { kind: 'order', value: String(Number(m[1])) + '/' + m[2] };
  m = /^#?(\d{1,7})$/.exec(c);
  if (m && Number(m[1]) > 0) return { kind: 'order', value: String(Number(m[1])) };
  if (/^\d+$/.test(c) && gtinOk(c)) return { kind: 'ean', value: eanQuery(c) };
  if (/^1Z[0-9A-Z]{16}$/i.test(c) || /^JJD\d{8,}$/i.test(c) || /^[A-Z]{2}\d{9}[A-Z]{2}$/i.test(c) || /^\d{13,14}[A-Z]$/i.test(c) || /^\d{10,30}$/.test(c))
    return { kind: 'parcel', value: c.toUpperCase() };
  return { kind: 'text', value: v };
}

const NIP_W = [6, 5, 7, 2, 3, 4, 5, 6, 7];
/** NIP z poprawną sumą kontrolną (10 cyfr; „PL”, spacje i myślniki ignorowane) → same cyfry albo ''. */
export function nipOf(raw) {
  const m = /^(?:PL)?[\s-]*(\d{3})[\s-]?(\d{3})[\s-]?(\d{2})[\s-]?(\d{2})$/i.exec(String(raw == null ? '' : raw).trim());
  if (!m) return '';
  const d = m.slice(1).join('');
  const sum = NIP_W.reduce((x, w, i) => x + w * Number(d[i]), 0) % 11;
  return sum === Number(d[9]) ? d : '';
}

/**
 * To, co ktoś wkleja do palety Ctrl+K → { kind: 'email' | 'nip' | 'invoice' | 'order' | 'ean' | 'parcel' | 'text', value }.
 * Rozszerza classify (zamówienie / EAN / list przewozowy) o e-mail, NIP i numer faktury (np. „FV 12/03/2026”).
 * 10 cyfr z poprawną sumą NIP, które pasują też na list przewozowy, dostaje dodatkowo `alt` (wynik classify).
 * E-mail i NIP to dane osobowe — wołający nie zapisuje ich do historii.
 */
export function classifyPaste(raw) {
  const t = String(raw == null ? '' : raw).trim();
  if (!t || t.length > 120) return { kind: 'text', value: '' };
  if (/^[^\s@]{1,64}@[^\s@]+\.[^\s@.]{2,}$/.test(t)) return { kind: 'email', value: t };
  const base = classify(t), nip = nipOf(t);
  if (nip) return base.kind === 'parcel' ? { kind: 'nip', value: nip, alt: base } : { kind: 'nip', value: nip };
  if (base.kind === 'text') {
    const v = t.replace(/\s+/g, ' ');
    if (/^[A-Za-z]{1,5}[ /-]?\d{1,9}(?:\/\d{1,2})?\/\d{4}(?:[ /-][A-Za-z]{1,5})?$/.test(v) || /^\d{1,9}\/\d{1,2}\/\d{4}$/.test(v))
      return { kind: 'invoice', value: cleanCode(v) };
  }
  return base;
}

/** Czy szybka seria znaków wygląda jak kod z czytnika (a nie jak skróty klawiszowe J / K / X / G…)? Musi mieć cyfrę
 *  i składać się tylko ze znaków kodu, a pierwszy znak to litera lub cyfra. Same litery (np. „axkx”) nigdy nie są kodem. */
export function looksLikeCode(s) {
  const v = String(s == null ? '' : s);
  return /\d/.test(v) && /^[A-Za-z0-9#][\w\-/.#]*$/.test(v);
}

/**
 * Czytnik kodów działający jak klawiatura: WSZYSTKIE znaki przychodzące szybciej niż co `gap` ms, zakończone Enterem (≥ `min` znaków)
 *  i wyglądające jak kod (looksLikeCode: z cyfrą) = skan. Szybkie skróty literowe (np. z automatu testów) nie są połykane.
 * Zwykłe pisanie (wolniejsze odstępy) nic nie robi. Ignoruje klawisze, gdy fokus jest w polu (pole samo dostaje kod — także pole skanera).
 * target: element / document (keydown w fazie przechwytywania); opts: { now, gap, min }. Zwraca funkcję odłączającą.
 */
export function wedge(target, onCode, opts) {
  const o = opts || {}, now = o.now || (() => Date.now()), gap = o.gap || WEDGE_GAP, min = o.min || WEDGE_MIN;
  let buf = '', last = -Infinity;
  const h = e => {
    if (!e || e.isComposing) return;
    if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) { buf = ''; return; }
    const t = now(), fast = t - last < gap;
    if (e.key === 'Enter') {
      const code = fast && buf.length >= min && looksLikeCode(buf) ? cleanCode(buf) : '';
      buf = ''; last = -Infinity;
      if (code.length >= min) { if (e.preventDefault) e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); onCode(code); }
      return;
    }
    if (typeof e.key !== 'string' || e.key.length !== 1) return;   // Shift i inne klawisze sterujące — bez zmian w buforze
    buf = fast ? (buf + e.key).slice(0, MAX_CODE * 2) : e.key;
    last = t;
  };
  target.addEventListener('keydown', h, true);   // faza przechwytywania: Enter skanu nie trafia już do skrótów list (otwarcie wiersza)
  return () => target.removeEventListener('keydown', h, true);
}

/** Ikona kodu kreskowego (SVG przez DOM, bez innerHTML). */
export function scanIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'ico');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3M7 8v8M10 8v8M13 8v8M15.5 8v8M18 8v8');
  p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.8'); p.setAttribute('stroke-linecap', 'round');
  svg.append(p);
  return svg;
}
