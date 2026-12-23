// Zwroty i reklamacje („sprawy” klientów) — lista na core/listView.js i karta (sprawyKarta.js, wczytywana przy otwarciu) na natywnych ekranach Selly:
// serwer główny czyta i zapisuje Selly sesją zalogowanego użytkownika (native:read / native:save / native:create / native:delete — docs/selly-embed.md).
// Lista: Selly podaje po 20 wpisów na stronę; filtry statusu i pola „Szukaj w Selly” idą do Selly, wyszukiwarka (składnia matchSearch), daty i sortowanie
// działają na wczytanych wpisach („Wczytaj kolejne z Selly” dobiera następną stronę — każda to jedno żądanie do Selly). Zapisane widoki: w tej przeglądarce.
import { el, store, menuButton, norm, statusPill } from '../core/ui.js?v=ecf6eeb6';
import { listView } from '../core/listView.js?v=ecf6eeb6';
import { go } from '../core/router.js?v=ecf6eeb6';
import { confirmDialog } from '../core/confirm.js?v=ecf6eeb6';
import { registerListKeys } from '../core/shortcuts.js?v=ecf6eeb6';
import { sellyCall } from './sellyNative.js?v=ecf6eeb6';
import { sellyUrl } from './_placeholder.js?v=ecf6eeb6';
import { panelLink } from './koszyki.js?v=ecf6eeb6';

/** Ton plakietki statusu sprawy z nazwy (Selly podaje tylko nazwę): do zrobienia = warn, w toku = acc, trzeba oddać pieniądze = bad, zamknięte = ok / neutral. */
export function caseTone(name) {
  const n = norm(name);
  if (/anul|odrzuc/.test(n)) return 'neutral';
  if (/zwrocono|zakoncz|zrealiz/.test(n)) return 'ok';
  if (/zwrocic/.test(n)) return 'bad';
  if (/nowy|nowa/.test(n)) return 'warn';
  if (/przyjet|trakcie|realizacji/.test(n)) return 'acc';
  return 'neutral';
}
/** Następny krok dla statusu: { text, to? } (to = RegExp nazwy statusu docelowego, po norm()). */
export function nextStep(steps, status) {
  const n = norm(status);
  return (steps || []).find(s => s.when.test(n)) || null;
}

// ─── Zapisane widoki (filtry listy jako tekst zapytania adresu; localStorage tej przeglądarki) ───
// bez frazy i pól z danymi osób (memQ / mem — także w widokach zapisanych przed tą zmianą: nazwisko nie zostaje w localStorage ani w podpowiedzi menu)
export const VIEW_DROP = ['page', 'q', 'nazwisko', 'email'];
export const viewQs = qs => { const p = new URLSearchParams(String(qs || '').replace(/^\?/, '')); for (const k of VIEW_DROP) p.delete(k); return p.toString(); };
export function cleanViews(raw) {
  return (Array.isArray(raw) ? raw : []).filter(v => v && typeof v.name === 'string' && typeof v.qs === 'string').slice(0, 30)
    .map(v => ({ name: v.name.trim().slice(0, 60), qs: viewQs(v.qs) })).filter(v => v.name);
}
export const addView = (views, name, qs) => { const nm = String(name || '').trim().slice(0, 60); return nm ? [...views.filter(v => v.name.toLowerCase() !== nm.toLowerCase()), { name: nm, qs: viewQs(qs) }].slice(-30) : views; };

/** Wiersze listy Selly → obiekty (kolumny rozpoznane po nagłówkach z cfg.heads: [[klucz, RegExp nagłówka]]). Wiersz bez linku do karty jest pomijany. */
export function mapRows(d, heads) {
  const idx = {};
  (d.headers || []).forEach((h, i) => { for (const [k, re] of heads) if (idx[k] == null && re.test(h)) idx[k] = i; });
  const cell = (r, k) => (idx[k] != null && r.cells[idx[k]]) || { text: '', href: '' };
  return (d.rows || []).filter(r => r.id).map(r => {
    const date = cell(r, 'date').text;
    return { id: String(r.id), date, day: (date.match(/\d{4}-\d{2}-\d{2}/) || [''])[0], number: cell(r, 'number').text || String(r.id),
      client: cell(r, 'client').text, clientLink: panelLink(cell(r, 'client').href || ''), products: cell(r, 'products').text, product: cell(r, 'product').text,
      order: cell(r, 'order').text, orderLink: panelLink(cell(r, 'order').href || ''), status: cell(r, 'status').text };
  });
}

/**
 * cfg: { id (ekran panelu = ekran natywny), p (prefiks id elementów), title, noun: [1, 2–4, 5+], a (trasa listy Selly), recordRoute, statusLabel,
 *   heads, columns: [klucze], server: [{ key, param, label, tip, select?, mem? }] (filtry wysyłane do Selly; mem = dane osobowe, poza adresem), steps, links, create?, intro, card: { … } (sprawyKarta.js) }
 */
export function createCases(cfg) {
  const route = '/' + cfg.id, P = cfg.p;
  const S = { key: null, rows: [], pages: 0, want: 1, sellyPages: 1, statusOpts: null, serverOpts: {} };
  let host = null, listBox = null, cardBox = null, cardMod = null, cardSeq = 0, entered = true;   // entered: wejście z innego ekranu → lista z Selly od nowa (powrót z karty — z pamięci)
  const VIEWS = 'osa-views-' + cfg.id;
  const views = () => cleanViews(store(VIEWS));

  /** Parametry dla Selly z filtrów listy (status → s[], pola „Szukaj w Selly”). */
  const sellyQuery = st => {
    const q = {};
    if (st.filters.status) q['s[]'] = [st.filters.status];
    for (const f of cfg.server || []) if (st.filters[f.key]) q[f.param] = String(st.filters[f.key]).slice(0, 100);
    return q;
  };
  async function load(st, kind) {
    const q = sellyQuery(st), key = JSON.stringify(q);
    if (S.key !== key || (kind && kind.manual)) { S.key = key; S.rows = []; S.pages = 0; S.want = 1; S.sellyPages = 1; }
    while (S.pages < S.want && S.pages < S.sellyPages) {
      const page = S.pages + 1;
      const r = await sellyCall({ op: 'read', screen: cfg.id, view: 'list', query: page > 1 ? { ...q, p: String(page) } : q });
      if (!r.ok) throw Object.assign(new Error(r.error || 'Nie udało się pobrać listy z Selly'), { code: r.code });
      if (S.key !== key) break;
      const seen = new Set(S.rows.map(x => x.id));
      S.rows = S.rows.concat(mapRows(r.data, cfg.heads).filter(x => !seen.has(x.id)));
      S.pages = page; S.sellyPages = Math.max(1, Number(r.data.pages) || 1);
      S.canCreate = !!r.data.canCreate;
      if (!S.statusOpts) {
        const boxes = (r.data.filters || []).filter(f => f.name === 's[]' && f.type === 'checkbox');
        S.statusOpts = boxes.map(b => [b.value, b.label || b.value]);
        if (lv) lv.setOptions('status', S.statusOpts);
        for (const f of cfg.server || []) if (f.select) {
          const sf = (r.data.filters || []).find(x => x.name === f.param);
          if (sf && sf.options) { S.serverOpts[f.key] = sf.options.filter(o => o.value !== '').map(o => [o.value, o.text]); lv.setOptions(f.key, S.serverOpts[f.key]); }
        }
      }
    }
    return { rows: S.rows };
  }
  const more = () => { S.want = S.pages + 1; lv.reload(); };

  const pill = r => r.status ? statusPill(r.status, caseTone(r.status), cfg.statusLabel + ': ' + r.status) : '';
  const link = (l, text, fallbackTip) => l ? el('a', { href: l.href, title: l.tip }, text) : el('span', { title: fallbackTip || null }, text);
  const COLS = {
    number: { key: 'number', label: cfg.numberLabel || 'Numer', sort: true, tip: cfg.numberTip || 'Numer w Selly — kliknij, aby otworzyć kartę w panelu',
      cell: r => el('a', { href: '#' + route + '/' + r.id, class: 'cell-name', title: 'Otwiera kartę w panelu OSA (Enter na podświetlonym wierszu)' }, r.number) },
    date: { key: 'day', label: 'Zgłoszono', sort: true, tip: 'Data wpisania w Selly', value: r => r.day || r.date, cell: r => r.date },
    client: { key: 'client', label: 'Klient', sort: true, tip: 'Kto zgłosił — link otwiera klienta w panelu OSA, jeśli Selly podało jego numer', cell: r => link(r.clientLink, r.client) },
    products: { key: 'products', label: 'Produkty', sort: true, tip: 'Zwracane produkty i ilości (z listy Selly)' },
    product: { key: 'product', label: 'Produkt', sort: true, tip: 'Reklamowany produkt' },
    order: { key: 'order', label: 'Zamówienie', sort: true, tip: 'Zamówienie, którego dotyczy — link otwiera je w panelu OSA', cell: r => link(r.orderLink, r.order) },
    status: { key: 'status', label: 'Status', sort: true, tip: 'Etap obsługi (kolor: żółty — do zrobienia, brązowy — w toku, czerwony — oddać pieniądze, zielony — zamknięte)', cell: pill },
  };

  // ─── Pasek: widoki, powiązane ekrany, Selly ───
  const viewsMenu = menuButton({ id: P + 'Views', label: 'Widoki', cls: 'secondary', title: 'Zapisane zestawy filtrów tej listy (w tej przeglądarce): otwórz, zapisz bieżący, usuń',
    items: () => {
      const vs = views();
      return [
        { heading: vs.length ? 'Zapisane widoki' : 'Brak zapisanych widoków' },
        ...vs.map(v => ({ label: v.name, title: 'Pokaż listę z filtrami: ' + (v.qs || 'bez filtrów'), run: () => go(route + (v.qs ? '?' + v.qs : '')) })),
        { label: 'Zapisz bieżący widok…', id: P + 'ViewSave', title: 'Zapamiętuje obecne wyszukiwanie, filtry i sortowanie pod nazwą', run: saveView },
        ...vs.map(v => ({ label: 'Usuń: ' + v.name, title: 'Usuwa zapisany widok (filtry na liście zostają)', run: () => store(VIEWS, views().filter(x => x.name !== v.name)) })),
      ];
    } });
  function saveView() {
    const inp = el('input', { type: 'text', id: P + 'ViewName', maxlength: 60, placeholder: 'np. Nowe do przyjęcia', 'aria-label': 'Nazwa widoku' });
    const qs = (location.hash.split('?')[1] || '');
    confirmDialog({ id: P + 'ViewDlg', title: 'Zapisz widok', confirmLabel: 'Zapisz', body: el('div', null, el('p', null, 'Nazwa widoku (zapis w tej przeglądarce):'), inp),
      onConfirm: ({ close, fail }) => { if (!inp.value.trim()) { fail('Wpisz nazwę widoku.'); return; } store(VIEWS, addView(views(), inp.value, qs)); close(); } });
    setTimeout(() => inp.focus(), 30);
  }
  const navLinks = (cfg.links || []).map(l => el('a', { href: l.href, class: 'btn-secondary', title: l.tip }, l.label));
  const sellyBtn = el('a', { href: sellyUrl('', '?a=' + cfg.a), target: '_blank', rel: 'noopener', class: 'btn-secondary', title: 'Otwiera tę listę w panelu Selly, w nowej karcie' }, '↗ Selly');
  const newBtn = cfg.create ? el('a', { href: '#' + route + '/nowa', class: 'btn-primary', id: P + 'New', title: cfg.create.tip }, cfg.create.label) : null;

  const lv = listView({
    id: P, route, title: cfg.title, noun: cfg.noun, intro: [el('p', { class: 'muted' }, cfg.intro)],
    headActions: [...navLinks, sellyBtn, newBtn].filter(Boolean),
    columns: cfg.columns.map(k => COLS[k]),
    defaultSort: null, sizes: [20, 50, 100], defaultSize: 50, fresh: false,
    memQ: true,   // fraza (nazwiska, e-maile klientów) i pola `mem` tylko w pamięci karty — nie w adresie / historii przeglądarki / zapisanych widokach
    search: { placeholder: cfg.searchPlaceholder, tip: 'Szuka we wczytanych wpisach: numer, klient, produkt, zamówienie, status.' },
    local: { searchFields: r => [r.number, r.client, r.products, r.product, r.order, r.status, r.date],
      match: (r, st) => (!st.filters.od || (r.day && r.day >= st.filters.od)) && (!st.filters.do || (r.day && r.day <= st.filters.do)) },
    filters: [
      { key: 'status', label: 'Status', tip: 'Pokaż tylko wpisy w tym statusie (filtr Selly — obejmuje wszystkie strony)', options: [], all: 'wszystkie (domyślne Selly)' },
      { key: 'od', label: 'Zgłoszone od', type: 'date', tip: 'Data wpisania od (wśród wczytanych wpisów)' },
      { key: 'do', label: 'Zgłoszone do', type: 'date', tip: 'Data wpisania do (wśród wczytanych wpisów)' },
      ...(cfg.server || []).map(f => ({ key: f.key, label: f.label, tip: f.tip, type: f.select ? 'select' : 'text', options: f.select ? [] : undefined, section: 'Szukaj w Selly (wszystkie strony)', fold: true, mem: !!f.mem })),
    ],
    actions: [viewsMenu],
    load,
    above: () => {
      const n = S.rows.length, rest = S.pages < S.sellyPages;
      return el('div', { class: 'cs-loaded muted', id: P + 'Loaded' }, 'Wczytano ' + n + ' z Selly' + (S.sellyPages > 1 ? ' (strony 1–' + S.pages + ' z ' + S.sellyPages + ')' : '') + '. ',
        rest ? el('button', { type: 'button', class: 'secondary small', id: P + 'More', title: 'Pobiera następną stronę listy z Selly (jedno żądanie do Selly); wyszukiwarka i daty obejmą też ją', onclick: more }, 'Wczytaj kolejne z Selly') : null);
    },
    errorBox: (e, retry) => el('div', { class: 'card nat-err', id: P + 'Err', role: 'alert' }, el('p', null, el('strong', null, e.code === 'login' ? 'Selly nie otworzyło tego ekranu' : 'Nie udało się pobrać listy z Selly')),
      el('p', { class: 'muted' }, e.message || 'Nieznany błąd'),
      el('div', { class: 'nat-actions' }, el('a', { href: sellyUrl('', '?a=' + cfg.a), target: '_blank', rel: 'noopener', class: 'btn-secondary', title: 'Otwiera ten sam ekran w Selly' }, '↗ Selly'),
        el('button', { type: 'button', class: 'secondary', onclick: retry, title: 'Pobiera listę z Selly ponownie' }, '↻ Odśwież'))),
    empty: 'Selly nie pokazuje tu żadnych wpisów dla tych filtrów.',
    emptyHint: 'Zmień status albo wyczyść filtry. Selly bez zaznaczonego statusu pokazuje swój domyślny zestaw.',
    open: r => go(route + '/' + r.id),
  });

  function keys() {
    registerListKeys({ screen: cfg.id, table: P + 'Table', back: P + 'Back', extra: [
      { keys: ['s'], label: 'S', desc: 'Karta: przejdź do zmiany statusu', id: P + 'C_status_id', focus: true },
      { keys: ['m'], label: 'M', desc: 'Karta: dopisz komentarz do historii', id: P + 'Evt', focus: true },
      { keys: ['g'], label: 'G', desc: 'Karta: wykonaj następny krok (z podglądem zmian)', id: P + 'Step' },
      { keys: ['h'], label: 'H', desc: 'Karta: pokaż lub ukryj historię zdarzeń', id: P + 'HistSum' },
      ...(newBtn ? [{ keys: ['n'], label: 'N', desc: cfg.create.label, id: P + 'New' }] : []),
    ] });
  }

  async function showCard(part, query) {
    const my = ++cardSeq;
    listBox.hidden = true; cardBox.hidden = false;
    if (!cardMod) cardMod = await import('./sprawyKarta.js?v=ecf6eeb6');
    if (my !== cardSeq || !host) return;
    const backHref = () => { try { return lv.hrefOf(); } catch (e) { return '#' + route; } };   // wejście wprost na kartę: lista bez stanu
    cardMod.showCaseCard(cardBox, { ...cfg, route, backHref, invalidate: () => { S.key = null; } }, part, query, () => my === cardSeq && !!host);   // invalidate: po zapisie lista pobierze Selly od nowa
  }

  return {
    id: cfg.id, title: cfg.title, routes: ['', '<id>', ...(cfg.create ? ['nowa'] : [])],
    mount(el0, params) {
      host = el0;
      if (!listBox) { listBox = el('div', { id: P + 'ListBox' }, lv.node); cardBox = el('div', { id: P + 'CardBox', hidden: true }); }
      if (!listBox.isConnected) el0.replaceChildren(listBox, cardBox);
      keys();
      const part = (params && params.parts && params.parts[0]) || '';
      if (part && (/^\d{1,12}$/.test(part) || (part === 'nowa' && cfg.create))) { lv.stop(); showCard(part, params.query); return; }
      cardSeq++; cardBox.hidden = true; cardBox.replaceChildren(); listBox.hidden = false;
      if (cardMod && cardMod.leave) cardMod.leave();
      if (entered) S.key = null;
      entered = false;
      lv.mount(params && params.query);
    },
    unmount() { entered = true; cardSeq++; lv.stop(); if (cardMod && cardMod.leave) cardMod.leave(); host = null; },
  };
}
