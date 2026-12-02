// Ekrany Selly budowane skryptem (aplikacje Vue z API JSON): „Automatyzacje zadań” i Integrator XML/CSV.
// Lista (core/listView.js): nazwa, aktywna (z przełącznikiem), wyzwalacz / akcje albo format / źródło / harmonogram; karta: wszystkie ustawienia
// (sekrety i adresy plików zamaskowane po stronie serwera), zmiana prostych pól, uruchomienie importu (Integrator; tylko administrator + wpisanie numeru).
// Backend: app:* (panel/worker/src/modules/sellyAppScreens.js). Zmiany włączają się same, gdy Strażnik Selly potwierdzi budowę ekranu
// (lib/sellyApps.js writeGate) — do tego czasu przyciski są wyłączone z wyjaśnieniem. Ekran bez API JSON → podgląd strony Selly jak dotąd (sellyNative.js).
import { el, pageToolbar, flash, statusPill, loadingBox, field } from '../core/ui.js?v=4ca903a';
import { confirmDialog } from '../core/confirm.js?v=4ca903a';
import { listView } from '../core/listView.js?v=4ca903a';
import { api, ctx } from '../core/client.js?v=4ca903a';
import { go } from '../core/router.js?v=4ca903a';
import { registerListKeys } from '../core/listKeys.js?v=4ca903a';
import { createNative } from './sellyNative.js?v=4ca903a';

const CFG = {
  automatyzacje: {
    title: 'Automatyzacje zadań', a: 'automation', p: 'au', noun: ['automatyzacja', 'automatyzacje', 'automatyzacji'], one: 'automatyzację',
    sub: 'Zadania, które Selly wykonuje samo po zdarzeniu w sklepie (np. e-mail po opłaceniu zamówienia)',
    intro: 'Automatyzacje zadań na żywo z Selly. Kliknij nazwę, żeby zobaczyć szczegóły: wyzwalacz, warunki i akcje. Nowe automatyzacje dodajesz w Selly.',
    cols: [
      ['trigger', 'Wyzwalacz', 'Zdarzenie w sklepie, które uruchamia automatyzację (np. opłacenie zamówienia)'],
      ['conditions', 'Warunki', 'Dodatkowe warunki, które muszą być spełnione, żeby automatyzacja zadziałała'],
      ['actions', 'Akcje', 'Co Selly robi po zdarzeniu (np. wysyła e-mail, zmienia status); liczba w nawiasie = ile akcji'],
      ['last', 'Ostatnie uruchomienie', 'Kiedy automatyzacja ostatnio zadziałała'],
    ],
    toggleWarn: on => on ? 'Automatyzacja zacznie działać w sklepie od razu — przy najbliższym zdarzeniu Selly wykona jej akcje (np. wyśle e-maile).' : 'Automatyzacja przestanie działać w sklepie od razu. Możesz ją później włączyć ponownie.',
  },
  integrator: {
    title: 'Integrator XML/CSV', a: 'integrator', p: 'ig', noun: ['import', 'importy', 'importów'], one: 'import',
    sub: 'Importy produktów i stanów z plików XML / CSV (np. od hurtowni)',
    intro: 'Importy z plików XML / CSV na żywo z Selly. Kliknij nazwę, żeby zobaczyć ustawienia. Adresy plików pokazujemy bez ścieżki i parametrów — mogą zawierać klucze dostępu.',
    cols: [
      ['format', 'Format', 'Rodzaj pliku: XML albo CSV'],
      ['source', 'Źródło', 'Serwer, z którego Selly pobiera plik (bez ścieżki i parametrów — mogą zawierać klucze dostępu)'],
      ['schedule', 'Harmonogram', 'Jak często Selly sam uruchamia import'],
      ['last', 'Ostatni import', 'Kiedy import ostatnio się wykonał'],
      ['result', 'Wynik', 'Wynik ostatniego importu według Selly'],
    ],
    toggleWarn: on => on ? 'Import zacznie działać według harmonogramu — Selly będzie zmieniać produkty i stany z pliku.' : 'Import przestanie uruchamiać się sam. Produkty już zaimportowane zostają bez zmian.',
    run: true,
  },
};
const opId = p => p + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const isAdmin = () => !!(ctx.boot && ctx.boot.isAdmin);
const MSG_ADMIN = 'Tylko administrator panelu OSA może to zmienić.';
/** Powód wyłączenia przycisku zmiany (administrator / bramka budowy) albo '' gdy wolno. */
const blocked = (gate) => (!isAdmin() ? MSG_ADMIN : gate && gate.ok ? '' : (gate && gate.why) || 'Zmiana niedostępna.');
const txt = v => (v && typeof v === 'object' ? v.text + (v.n != null && v.n > 1 ? ' (' + v.n + ')' : '') : '');
const activePill = a => (a === true ? statusPill('aktywna', 'ok', 'Włączona — Selly wykonuje ją samo') : a === false ? statusPill('wyłączona', 'neutral', 'Wyłączona — Selly jej nie wykonuje') : statusPill('?', 'neutral', 'Selly nie podało stanu'));
const failOf = e => ({ ok: false, error: (e && e.message) || 'Nie udało się', code: e && e.code });   // api() rzuca przy odmowie / braku serwera
const errOf = r => Object.assign(new Error((r && r.error) || 'Nie udało się'), { code: r && r.code });

function createApp(id) {
  const C = CFG[id], P = C.p;
  const S = { root: null, route: '', query: null, seq: 0, meta: null, html: null };
  const $ = x => document.getElementById(x);
  const fallback = createNative({ id, title: C.title, screen: id, a: C.a, noun: C.noun[1], recordTitle: i => C.title + ' nr ' + i, headerTips: {} });

  async function toggle(row, on) {
    const ok = await confirmDialog({ id: P + 'ToggleDlg', title: (on ? 'Włączyć ' : 'Wyłączyć ') + C.one + ' „' + (row.name || row.id) + '”?', body: C.toggleWarn(on), confirmLabel: on ? 'Włącz' : 'Wyłącz', danger: !on });
    if (!ok) return;
    const r = await api('app:toggle', { app: id, id: row.id, on, opId: opId(P) }).catch(failOf);
    report(r, on ? 'Włączono w Selly.' : 'Wyłączono w Selly.');
    reload();
  }
  async function run(row) {
    const ok = await confirmDialog({ id: P + 'RunDlg', title: 'Uruchomić import „' + (row.name || row.id) + '” teraz?', danger: true, confirmLabel: 'Uruchom import',
      body: 'Selly pobierze plik i od razu zmieni produkty / stany w sklepie według ustawień importu. Tego nie da się cofnąć z panelu.',
      typed: { text: String(row.id), label: 'Wpisz numer importu (' + row.id + '), żeby potwierdzić' } });
    if (!ok) return;
    const r = await api('app:run', { app: id, id: row.id, confirm: String(row.id), opId: opId(P) }).catch(failOf);
    if (r && r.ok) flash(null, 'Import uruchomiony w Selly — wynik zobaczysz po jego zakończeniu.'); else flash(null, 'Nie uruchomiono: ' + ((r && r.error) || ''));
  }
  function report(r, done) {
    if (!r || !r.ok) { flash(null, 'Nie zapisano: ' + ((r && r.error) || 'błąd')); return; }
    if (r.data && r.data.changed === false) { flash(null, 'Bez zmian — w Selly już tak jest.'); return; }
    flash(null, r.data && r.data.confirmed === false ? 'Wysłano do Selly, ale odczyt kontrolny nie pokazuje zmiany — sprawdź w Selly.' : done);
  }

  // ─── Lista ───
  let first = null;   // pierwsza odpowiedź (z mountRoute) — lista nie pobiera jej drugi raz
  const lv = listView({
    id: P, route: '/' + id, storeKey: 'app-' + id, noun: C.noun, loadingText: 'Wczytuję z Selly…', intro: [C.intro],
    columns: [
      { key: 'name', label: 'Nazwa', sort: true, tip: 'Nazwa w Selly — kliknij, aby zobaczyć szczegóły', value: r => r.name || '', cell: r => el('a', { href: '#/' + id + '/' + encodeURIComponent(r.id), class: 'cell-name' }, r.name || '(bez nazwy) nr ' + r.id) },
      { key: 'active', label: 'Aktywna', sort: true, tip: 'Czy Selly wykonuje ją samo; przycisk obok włącza / wyłącza (administrator, gdy budowa ekranu jest potwierdzona)', value: r => (r.active === true ? 1 : r.active === false ? 0 : -1),
        cell: r => {
          const why = blocked(S.meta && S.meta.gates.toggle), on = r.active !== true;
          return el('td', { class: 'app-active' }, activePill(r.active), r.active == null ? null : ' ',
            r.active == null ? null : el('button', { type: 'button', class: 'secondary small-btn', id: P + 'Toggle' + r.id, disabled: !!why, title: why || (on ? 'Włącz w Selly' : 'Wyłącz w Selly'), onclick: () => toggle(r, on) }, on ? 'Włącz' : 'Wyłącz'));
        } },
      ...C.cols.map(([key, label, tip]) => ({ key, label, tip, sort: true, value: r => txt(r[key]), cell: r => txt(r[key]) || '—' })),
    ],
    defaultSort: { key: 'name', dir: 'asc' }, sizes: [50, 100], defaultSize: 50,
    local: { searchFields: r => [r.name, r.id, ...C.cols.map(([k]) => txt(r[k]))], match: (r, st) => !st.filters.active || (st.filters.active === '1' ? r.active === true : r.active === false) },
    search: { placeholder: 'Szukaj: nazwa, numer…', label: 'Szukaj', tip: 'Filtruje listę po nazwie, numerze i opisach kolumn' },
    filters: [{ key: 'active', label: 'Aktywność', tip: 'Tylko włączone albo tylko wyłączone', options: [['1', 'aktywne'], ['0', 'wyłączone']], all: 'wszystkie' }],
    load: async () => {
      let r = first; first = null;
      if (!r) r = await api('app:list', { app: id });
      if (!r || !r.ok) throw errOf(r);
      S.meta = r.data;
      return { rows: r.data.rows || [], total: r.data.total || 0 };
    },
    hideCol: c => !!(S.meta && S.meta.present && C.cols.some(([k]) => k === c.key) && !S.meta.present.includes(c.key)),
    above: () => gateNote(),
    open: r => go(id + '/' + encodeURIComponent(r.id)),
    empty: 'W Selly nie ma jeszcze ' + C.noun[2] + '.', emptyFiltered: 'Nic nie pasuje do wyszukiwania.',
  });
  /** Jedna linia o tym, czy zmiany z panelu działają (i dlaczego nie) — bez żargonu. */
  function gateNote() {
    const m = S.meta; if (!m) return null;
    const g = m.gates || {}, any = g.toggle && g.toggle.ok || g.save && g.save.ok || g.run && g.run.ok;
    if (any && isAdmin()) return null;
    const why = !isAdmin() ? 'Podgląd. Zmiany wprowadza administrator panelu albo zrobisz je w Selly.' : (g.toggle && g.toggle.why) || '';
    return el('p', { class: 'muted', id: P + 'Gate', title: m.guard === 'changed' ? 'Strażnik Selly wykrył zmianę budowy tego ekranu w Selly' : 'Stan sprawdzenia budowy przez Strażnika Selly: ' + m.guard }, why);
  }

  // ─── Karta ───
  async function card(rid) {
    const my = ++S.seq;
    $(P + 'Body').replaceChildren(el('div', { class: 'card' }, loadingBox('Wczytuję z Selly…')));
    const r = await api('app:get', { app: id, id: rid }).catch(failOf);
    if (my !== S.seq) return;
    if (!r || !r.ok) { $(P + 'Body').replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error', id: P + 'Error' }, 'Nie udało się wczytać: ' + ((r && r.error) || ''), ' ', el('button', { type: 'button', class: 'secondary', onclick: () => card(rid) }, 'Spróbuj ponownie')))); return; }
    if (r.data.mode === 'html') { showFallback(); return; }
    S.meta = r.data;
    const row = r.data.row, g = r.data.gates || {};
    const facts = C.cols.filter(([k]) => row[k] != null).map(([k, label, tip]) => el('div', { class: 'app-fact' }, el('span', { class: 'muted tip', title: tip }, label + ': '), txt(row[k]) || '—'));
    const details = el('details', { class: 'bm-opts', id: P + 'All' }, el('summary', { title: 'Wszystkie ustawienia zapisane w Selly (poufne wartości ukryte)' }, 'Wszystkie ustawienia (' + r.data.detail.length + ')'),
      el('div', { class: 'table-wrap' }, el('table', { id: P + 'Detail' }, el('thead', null, el('tr', null, el('th', null, el('span', { title: 'Nazwa pola w Selly' }, 'Pole')), el('th', null, el('span', { title: 'Wartość (poufne ukryte, adresy plików bez ścieżki)' }, 'Wartość')))),
        el('tbody', null, ...r.data.detail.map(x => el('tr', null, el('td', null, x.key), el('td', null, x.items && x.items.length ? el('ul', { class: 'app-items' }, ...x.items.map(t => el('li', null, t))) : x.value || '—')))))));
    const edit = editForm(rid, r.data.editable || [], g.save);
    const why = blocked(g.toggle), on = row.active !== true;
    const actions = [];
    if (row.active != null) actions.push(el('button', { type: 'button', class: 'secondary', id: P + 'CardToggle', disabled: !!why, title: why || (on ? 'Włącz w Selly' : 'Wyłącz w Selly'), onclick: () => toggle(row, on) }, on ? 'Włącz' : 'Wyłącz'));
    if (C.run) { const w = blocked(g.run); actions.push(el('button', { type: 'button', class: 'secondary danger', id: P + 'Run', disabled: !!w, title: w || 'Uruchom import teraz (Selly zmieni produkty / stany według pliku)', onclick: () => run(row) }, 'Uruchom import teraz')); }
    $(P + 'Body').replaceChildren(el('section', { class: 'card', id: P + 'Card' },
      el('h2', null, row.name || C.title + ' nr ' + row.id, ' ', activePill(row.active)),
      el('p', { class: 'muted' }, 'Nr ' + row.id + ' w Selly'),
      ...facts, actions.length ? el('div', { class: 'bm-row' }, ...actions) : null, gateNote(), edit, details));
  }
  function editForm(rid, fields, gate) {
    if (!fields.length) return null;
    const why = blocked(gate), vals = {};
    const ctl = f => {
      const on = ev => { vals[f.key] = f.type === 'boolean' ? ev.target.checked : f.type === 'number' ? Number(ev.target.value) : ev.target.value; };
      return f.type === 'boolean' ? el('input', { type: 'checkbox', checked: !!f.value, disabled: !!why, onchange: on })
        : el('input', { type: f.type === 'number' ? 'number' : 'text', value: String(f.value == null ? '' : f.value), maxlength: '200', disabled: !!why, oninput: on });
    };
    const save = async () => {
      if (!Object.keys(vals).length) { flash(null, 'Nic nie zmieniono.'); return; }
      const r = await api('app:save', { app: id, id: rid, changes: vals, opId: opId(P) }).catch(failOf);
      report(r, 'Zapisano w Selly.');
      if (r && r.ok) card(rid);
    };
    return el('details', { class: 'bm-opts', id: P + 'Edit', title: why || null }, el('summary', { title: why || 'Zmiana prostych ustawień (nazwa, liczby, tak / nie); reszta w Selly' }, 'Zmień ustawienia'),
      ...fields.map(f => field(f.key, ctl(f), why || 'Pole „' + f.key + '” w Selly')),
      el('div', { class: 'bm-row' }, el('button', { type: 'button', class: 'primary', id: P + 'Save', disabled: !!why, title: why || 'Zapisuje zmienione pola w Selly', onclick: save }, 'Zapisz zmiany')));
  }

  // ─── Moduł ───
  function reload() { if (S.route) card(S.route); else lv.reload(); }
  function showFallback() { S.html = true; lv.stop(); fallback.mount(S.root, { query: S.query }); }
  async function mountRoute() {
    S.seq++; lv.stop();
    if (S.html) { fallback.mount(S.root, { query: S.query }); return; }
    const back = S.route ? [el('a', { class: 'btn-secondary', id: P + 'Back', href: '#/' + id, title: 'Wróć do listy' }, '← Lista')] : [];
    S.root.replaceChildren(pageToolbar({ title: C.title, sub: C.sub, actions: back }), el('div', { id: P + 'Body' }));
    registerListKeys({ screen: id, table: P + 'Table', back: P + 'Back' });
    if (S.route) { card(S.route); return; }
    const my = S.seq;
    $(P + 'Body').replaceChildren(el('div', { class: 'card' }, loadingBox('Wczytuję z Selly…')));
    const r = await api('app:list', { app: id }).catch(failOf);
    if (my !== S.seq) return;
    if (r && r.ok && r.data.mode === 'html') { showFallback(); return; }
    first = r;
    $(P + 'Body').replaceChildren(lv.node);
    lv.mount(S.query);
  }
  return {
    id, title: C.title, routes: ['', '<id>'],
    mount(root, params) { S.root = root; S.route = (params && params.parts && params.parts[0]) || ''; S.query = params && params.query; mountRoute(); },
    unmount() { S.seq++; lv.stop(); if (S.html) fallback.unmount(); },
  };
}

export const views = { automatyzacje: createApp('automatyzacje'), integrator: createApp('integrator') };
