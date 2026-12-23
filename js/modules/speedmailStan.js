// „Wysyłka SpeedMail” → zakładka Stan w SpeedMail (sekcje 5–6 specyfikacji): stan = wysłane + dosyłki − zlecone ± korekty,
// zlecone w ostatnich 7 dniach, dni zapasu, przewidywane wyczerpanie, alert (zielony / żółty / czerwony / stop), alert przedsprzedaży.
// Tabela stanu i historia to listy z core/listView.js (sortowanie, filtr „Do uwagi”, wyszukiwanie, karty na telefonie).
// Dosyłki i korekty (zwrot od klienta, uszkodzenie, inwentaryzacja) — formularz w zwijanym panelu; import dosyłki z pliku dostawcy
// (speedmailImport.js); historia z sm:list.
import { el, statusPill, store } from '../core/ui.js?v=52f6e084';
import { listView } from '../core/listView.js?v=52f6e084';
import { S, SM, WRITE, nf, dmy, notice, tile, prodOf, freshBar, loadError, fold, th, save, reload, jobBusy } from './speedmailKit.js?v=52f6e084';
import { deliveryCard } from './speedmailImport.js?v=52f6e084';

const LEVEL_ORDER = { stop: 0, red: 1, yellow: 2, green: 3, none: 4 };
const form = { key: '', kind: 'dosylka', qty: '', note: '' };
const needsLook = r => r.level === 'stop' || r.level === 'red' || r.level === 'yellow' || r.presaleAlert;
const NOUN = ['produkt', 'produkty', 'produktów'];
const lvs = {};   // listy (Stan, Historia) przeżywają przerysowania zakładki: nowa dopiero po nowych danych (S.d / S.list)

function cached(name, deps, make) {
  const c = lvs[name];
  if (c && c.deps.length === deps.length && c.deps.every((d, i) => d === deps[i])) return c.lv;
  if (c) c.lv.stop();
  const lv = make();
  lvs[name] = { deps, lv };
  return lv;
}

function stockList(v, all, parts) {
  const t = v.cfg.thresholds;
  const lv = cached('stock', [S.d, parts], () => listView({
    id: 'smStock', route: '/speedmail/stan', noun: NOUN, search: { fields: [{ key: 'name', label: 'nazwa', tip: 'Nazwa produktu SpeedMail', value: r => r.name }, { key: 'key', label: 'kod wewnętrzny', tip: 'Wewnętrzny klucz produktu SpeedMail (z ustawień)', value: r => r.key }], placeholder: 'Szukaj produktu…', label: 'Szukaj produktu', tip: 'Szuka w nazwie produktu SpeedMail' },
    sizes: [100, 200], defaultSize: 100, fresh: false, keys: { screen: 'speedmail' },
    columns: [
      { key: 'name', label: 'Produkt', sort: true, tip: 'Produkt z listy SpeedMail', value: r => r.name,
        cell: r => [r.name, r.presale ? el('span', { class: 'ord-st acc', title: 'Produkt z przedsprzedaży' }, 'przedsprzedaż') : null] },
      { key: 'level', label: 'Alert', sort: true, firstDir: 'asc', cls: 'nw', value: r => LEVEL_ORDER[r.level],
        tip: 'Zielony: zapas na ponad ' + nf(t.greenDays) + ' dni i stan powyżej minimum. Żółty: ' + nf(t.redDays) + '–' + nf(t.greenDays) + ' dni albo mało na typowe zamówienia. Czerwony: mniej niż ' + nf(t.redDays) + ' dni albo poniżej minimum. Stop: brak towaru. Progi zmienisz w Ustawieniach.',
        cell: r => { const L = SM.LEVELS[r.level]; return statusPill(L.label, L.tone, L.tip + (r.why.length ? '\n\nPowód: ' + r.why.join('; ') : '')); } },
      { key: 'stock', label: 'Stan', sort: true, num: true, cls: 'nw', value: r => r.stock, tip: 'Ile jest w SpeedMail: wysłane + dosyłki − zlecone ± korekty (w sztukach; OrszaKrówki w kg)',
        cell: r => el('span', { class: r.stock < 0 ? 'diffbad' : null, title: r.stock < 0 ? 'Stan ujemny: przekazano więcej, niż wpisano jako wysłane — sprawdź ilości albo zapisz inwentaryzację' : null }, nf(r.stock) + ' ' + r.unit) },
      { key: 'packs', label: 'Opakowań', sort: true, num: true, value: r => r.packs, tip: 'Stan przeliczony na opakowania SpeedMail (wiązki, paczki) — tak jak w tabeli zleceń', cell: r => nf(r.packs) },
      { key: 'sent', label: 'Wysłane', sort: true, num: true, value: r => r.sent, tip: 'Ilość wysłana do SpeedMail na start sezonu (Ustawienia → Produkty SpeedMail)', part: true, cell: r => nf(r.sent) },
      { key: 'topups', label: 'Dosyłki', sort: true, num: true, value: r => r.topups, tip: 'Suma dosyłek zapisanych w tej zakładce', part: true, cell: r => nf(r.topups) },
      { key: 'ordered', label: 'Zlecone', sort: true, num: true, value: r => r.ordered, tip: 'Suma ze wszystkich paczek zleceń przekazanych do SpeedMail', part: true, cell: r => nf(r.ordered) },
      { key: 'corr', label: 'Korekty', sort: true, num: true, value: r => r.corr, tip: 'Zwroty od klientów i anulowane zlecenia (+), uszkodzenia (−), różnice z inwentaryzacji (±)', part: true,
        cell: r => el('span', { title: Object.keys(SM.MOVE_KINDS).filter(k => r.parts[k]).map(k => SM.MOVE_KINDS[k].label + ': ' + (r.parts[k] > 0 ? '+' : '') + nf(r.parts[k])).join('\n') || null }, (r.corr > 0 ? '+' : '') + nf(r.corr)) },
      { key: 'o7', label: 'Zlecone 7 dni', sort: true, num: true, value: r => r.ordered7, tip: 'Ile przekazano do SpeedMail w ostatnich 7 dniach (z dzisiejszym) — z tego liczymy dzienne tempo', cell: r => nf(r.ordered7) },
      { key: 'days', label: 'Dni zapasu', sort: true, num: true, firstDir: 'asc', value: r => r.days,
        tip: 'Stan ÷ średnia dzienna z ostatnich 7 dni. Dla przedsprzedaży przed startem wysyłki nie liczymy (zlecenia czekają) — patrz ostatnia kolumna',
        cell: r => r.waiting ? el('span', { class: 'muted tip', title: 'Przedsprzedaż: SpeedMail zacznie wysyłkę ' + dmy(S.d.v.cfg.dates.presaleStart) + ', do tego czasu zlecenia czekają' }, 'czeka')
          : r.days == null ? el('span', { class: 'muted', title: 'Brak zleceń w ostatnich 7 dniach — nie ma z czego policzyć tempa' }, '—') : nf(Math.floor(r.days * 10) / 10) },
      { key: 'run', label: 'Wyczerpie się', sort: true, cls: 'nw', value: r => r.runOut || null, tip: 'Przewidywany dzień, w którym towar się skończy przy tempie z ostatnich 7 dni', cell: r => (r.runOut ? dmy(r.runOut) : '—') },
      { key: 'pre', label: 'Przedsprzedaż', sort: true, num: true, value: r => r.presalePct, tip: 'Tylko produkty z przedsprzedaży: zlecone zamówienia jako % towaru w SpeedMail. Powyżej ' + nf(t.presalePct) + '% — alert (trzeba dosłać albo dodrukować)',
        cell: r => (r.presalePct == null ? '' : el('span', { class: r.presaleAlert ? 'diffbad' : null, title: 'Zlecone ' + nf(r.ordered) + ' ' + r.unit + ' z ' + nf(r.sent + r.topups + r.corr) + ' ' + r.unit + ' w SpeedMail' + (r.presaleAlert ? ' — powyżej progu ' + nf(t.presalePct) + '%' : '') }, nf(Math.round(r.presalePct)) + '%')) },
    ],
    hideCol: c => !!c.part && !parts,
    defaultSort: { key: 'level', dir: 'asc' }, rowId: r => r.key,
    rowAttrs: r => ({ 'data-key': r.key, 'data-level': r.level }),
    filters: [{ key: 'poziom', label: 'Pokaż', tip: 'Tylko produkty z alertem żółtym, czerwonym, stop albo alertem przedsprzedaży', all: 'Wszystkie (' + all.length + ')', options: [['uwaga', 'Do uwagi (' + all.filter(needsLook).length + ')']] }],
    local: { searchFields: r => [r.name, r.key], match: (r, st) => st.filters.poziom !== 'uwaga' || needsLook(r) },
    load: () => ({ rows: SM.stockRows(S.d.v.cfg, S.d.v.totals, S.d.v.today) }),
    empty: 'Brak produktów SpeedMail — dodaj je w Ustawieniach.', emptyFiltered: 'Żaden produkt nie wymaga uwagi.',
  }));
  return lv;
}

export function viewStock() {
  const v = S.d.v, t = v.cfg.thresholds;
  const all = SM.stockRows(v.cfg, v.totals, v.today);
  const n = lv => all.filter(r => r.level === lv).length;
  const parts = store('osa-sm-stan-parts') === true;
  const box = el('div', { id: 'smStock' });
  box.append(el('div', { class: 'tabs', style: 'margin-top:var(--s3)' },
    tile(n('stop') + n('red'), 'czerwony / stop', 'Produkty, których w SpeedMail już nie ma albo wystarczy na mniej niż ' + nf(t.redDays) + ' dni, albo jest ich mniej niż minimum — dosyłka albo wstrzymanie przekazywania', 'smTileRed'),
    tile(n('yellow'), 'żółty', 'Rozważ dosyłkę: zapas na ' + nf(t.redDays) + '–' + nf(t.greenDays) + ' dni albo stan mniejszy niż ' + nf(t.typicalFactor) + ' typowe zamówienia', 'smTileYellow'),
    tile(all.filter(r => r.presaleAlert).length, 'przedsprzedaż: brak towaru', 'Produkty z przedsprzedaży, których zlecone zamówienia (czekające na start wysyłki) przekroczyły ' + nf(t.presalePct) + '% towaru w SpeedMail', 'smTilePre'),
    tile(n('none'), 'bez wpisanej ilości', 'Produkty, dla których nie wpisano jeszcze, ile wysłano do SpeedMail (Ustawienia → Produkty SpeedMail)', 'smTileNone')));
  if (n('none') === all.length) box.append(notice('warn', 'Nie wpisano jeszcze ilości wysłanych do SpeedMail. ', el('a', { href: '#/speedmail/ustawienia' }, 'Wpisz je w Ustawieniach →'), ' — można wstawić propozycję ze specyfikacji i poprawić.'));

  const partsCb = el('input', { type: 'checkbox', id: 'smStockParts' }); partsCb.checked = parts;
  partsCb.addEventListener('change', () => { store('osa-sm-stan-parts', partsCb.checked); S.rerender(); });
  const lv = stockList(v, all, parts);
  box.append(el('div', { class: 'toolbar', style: 'margin-top:0' },
    el('label', { title: 'Pokazuje kolumny, z których wynika stan: wysłane, dosyłki, zlecone, korekty' }, partsCb, ' pokaż, z czego wynika stan'),
    el('span', { class: 'spacer' }), freshBar('init')), lv.node);
  lv.mount(S.query);
  box.append(buildCard(v, all), moveCard(v, all), deliveryCard(v), historyCard());
  return box;
}

/** „Ile kompletów da się złożyć” — z bieżącego stanu (dane z sm:init, bez zapytań): minimum po składnikach pakietu. */
function buildCard(v, all) {
  const by = {}; for (const r of all) by[r.key] = r.stock;
  const rows = SM.buildable(v.cfg, by);
  const unit = key => (prodOf(key) || { unit: 'szt.' }).unit;
  const body = rows.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl', id: 'smBuildTable' },
    el('thead', null, el('tr', null,
      th('Pakiet', 'Pakiet z rozbiciem na składniki (Ustawienia → Rozbicia pakietów)'),
      th('Da się złożyć', 'Ile pełnych kompletów wystarczy składników w SpeedMail: najmniejszy wynik ze stanu składnika ÷ ilość w pakiecie, zaokrąglony w dół', true),
      th('Ogranicza', 'Składnik, którego jest najmniej względem potrzeb pakietu — to on wyznacza wynik'))),
    el('tbody', null, rows.map(r => el('tr', { 'data-id': r.id },
      el('td', null, r.name),
      el('td', { class: 'n' }, el('b', { class: r.n === 0 ? 'diffbad' : null, title: r.n === 0 ? 'Brakuje składnika — nie da się złożyć ani jednego kompletu' : null }, nf(r.n))),
      el('td', { title: 'Zostało ' + nf(r.limit.have) + ' ' + unit(r.limit.key) + ', jeden komplet potrzebuje ' + nf(r.limit.per) }, r.limit.name + ' (zostało ' + nf(Math.max(0, r.limit.have)) + ' ' + unit(r.limit.key) + ')'))))))
    : el('p', { class: 'muted small' }, 'Brak pakietów z rozbiciem na składniki — dodaj je w Ustawieniach.');
  return el('div', { class: 'card sm-foldcard' }, fold('smBuild', ['Ile kompletów da się złożyć', ' — z bieżącego stanu, każdy pakiet osobno'], body,
    el('p', { class: 'muted small' }, 'Wyniki nie sumują się: ten sam składnik wystarcza tylko raz (np. korony w pakiecie 150 i 300 to te same korony). Liczone z danych na ekranie, bez zapytań do Selly.')));
}

function moveCard(v, all) {
  const prods = SM.tableProducts(v.cfg);
  if (!prodOf(form.key)) form.key = prods[0] ? prods[0].key : '';
  const p = prodOf(form.key), cur = (all.find(r => r.key === form.key) || { stock: 0 }).stock, inv = form.kind === 'inwentaryzacja';
  const q = Number(String(form.qty).replace(',', '.'));
  const delta = form.qty === '' || !isFinite(q) ? null : inv ? Math.round((q - cur) * 1000) / 1000 : q;
  const sel = (id, label, value, options, on) => { const s = el('select', { id, 'aria-label': label }, options.map(([k, t]) => el('option', { value: k }, t))); s.value = value; s.addEventListener('change', () => { on(s.value); S.rerender(); }); return s; };
  const qty = el('input', { type: 'text', inputmode: 'decimal', id: 'smMoveQty', value: form.qty, 'aria-label': inv ? 'Policzona ilość' : 'Ilość', placeholder: inv ? 'ile policzono' : 'ile' });
  qty.addEventListener('input', () => { form.qty = qty.value.trim(); S.rerender(); });
  const noteIn = el('input', { type: 'text', id: 'smMoveNote', value: form.note, maxlength: '200', 'aria-label': 'Opis', placeholder: 'np. numer dostawy, powód' });
  noteIn.addEventListener('input', () => { form.note = noteIn.value; });
  const valid = delta !== null && delta !== 0 && (inv || q > 0);
  const sign = SM.MOVE_KINDS[form.kind].sign || (delta > 0 ? 1 : -1);
  const btn = el('button', { type: 'button', class: 'primary', id: 'smMoveSave', write: WRITE, disabled: !valid || jobBusy(), title: 'Zapisuje ruch w rejestrze SpeedMail — stan zmienia się od razu',
    onclick: async () => {
      const r = await save('sm:move', { moves: [{ key: form.key, kind: form.kind, qty: inv ? delta : q, note: form.note.trim() + (inv ? (form.note.trim() ? ' · ' : '') + 'policzono ' + nf(q) : '') }] }, 'Zapisano: ' + SM.MOVE_KINDS[form.kind].label.toLowerCase());
      if (!r) return;
      form.qty = ''; form.note = '';
      await reload('init', 'list');
    } }, 'Zapisz');
  return el('div', { class: 'card sm-foldcard' }, fold('smMove', ['Dosyłka lub korekta stanu', ' — dosłany towar, zwrot od klienta, uszkodzenie, inwentaryzacja'],
    el('div', { class: 'mag-form' },
      el('label', null, 'Produkt', sel('smMoveKey', 'Produkt', form.key, prods.map(x => [x.key, x.name]), val => { form.key = val; })),
      el('label', { title: SM.MOVE_KINDS[form.kind].tip }, el('span', { class: 'tip' }, 'Rodzaj'), sel('smMoveKind', 'Rodzaj ruchu', form.kind, Object.keys(SM.MOVE_KINDS).filter(k => k !== 'anulowanie').map(k => [k, SM.MOVE_KINDS[k].label]), val => { form.kind = val; })),
      el('label', { title: inv ? 'Wpisz, ile towaru policzono w SpeedMail — panel sam wyliczy różnicę wobec stanu' : 'Ilość w jednostce produktu (sztuki; OrszaKrówki w kg), nie w opakowaniach' },
        el('span', { class: 'tip' }, inv ? 'Policzona ilość (' + (p ? p.unit : 'szt.') + ')' : 'Ilość (' + (p ? p.unit : 'szt.') + ')'), qty),
      el('label', null, 'Opis (opcjonalnie)', noteIn)),
    el('p', { class: 'muted small', id: 'smMoveInfo' }, p ? 'Stan teraz: ' + nf(cur) + ' ' + p.unit + (delta !== null && valid ? ' → po zapisie: ' + nf(cur + sign * Math.abs(delta)) + ' ' + p.unit + ' (' + (sign > 0 ? '+' : '−') + nf(Math.abs(delta)) + ')' : inv && delta === 0 ? ' — zgadza się, nie ma czego zapisywać' : '') : ''),
    el('p', { class: 'muted small' }, 'Anulowanie zlecenia (zamówienie wycofane po przekazaniu) zapisujesz w zakładce ', el('a', { href: '#/speedmail/paczki' }, 'Paczki zleceń'), ' — towar wraca wtedy na stan sam. Ilość wysłaną na start sezonu zmienia administrator w Ustawieniach.'),
    el('div', { class: 'ord-actions' }, btn)));
}


function historyCard() {
  const e = S.list, err = loadError('list', 'historia korekt');
  const moves = e ? e.v.moves : [];
  // Klucze kolumn z prefiksem „h_”: obie listy zakładki dzielą adres (sortowanie jednej nie psuje drugiej)
  const lv = cached('moves', [S.list], () => listView({
    id: 'smMoves', route: '/speedmail/stan', noun: ['ruch', 'ruchy', 'ruchów'], search: false, sizes: [200], defaultSize: 200, fresh: false, keys: false,
    columns: [
      { key: 'h_day', label: 'Data', sort: true, firstDir: 'desc', cls: 'nw', value: m => m.day, tip: 'Dzień zapisu ruchu', cell: m => dmy(m.day) },
      { key: 'h_prod', label: 'Produkt', sort: true, value: m => (prodOf(m.key) || { name: m.key }).name, tip: 'Produkt SpeedMail, którego dotyczy ruch', cell: m => (prodOf(m.key) || { name: m.key }).name },
      { key: 'h_kind', label: 'Rodzaj', sort: true, value: m => (SM.MOVE_KINDS[m.kind] || { label: m.kind }).label, tip: 'Dosyłka, zwrot od klienta, uszkodzenie, inwentaryzacja albo anulowanie zlecenia', cell: m => (SM.MOVE_KINDS[m.kind] || { label: m.kind }).label },
      { key: 'h_qty', label: 'Ilość', sort: true, num: true, value: m => m.qty, tip: 'Wpływ na stan: + zwiększa, − zmniejsza', cell: m => (m.qty > 0 ? '+' : '') + nf(m.qty) },
      { key: 'h_note', label: 'Opis', sort: true, value: m => m.note || '', tip: 'Opis wpisany przy ruchu (np. numer dostawy, powód)', cell: m => m.note || '' },
      { key: 'h_who', label: 'Kto', sort: true, value: m => m.author || '', tip: 'Kto zapisał ruch', cell: m => m.author || '' },
    ],
    defaultSort: null, rowId: m => m._i,
    local: {}, load: () => ({ rows: (S.list ? S.list.v.moves : []).map((m, i) => ({ ...m, _i: i })) }),
    empty: e ? 'Nie zapisano jeszcze żadnej dosyłki ani korekty.' : 'Wczytuję…',
  }));
  lv.mount(S.query);
  return el('div', { class: 'card sm-foldcard' }, fold('smMoves', ['Historia dosyłek i korekt', e ? ' — ostatnie ' + moves.length : ' — wczytuję…'], err, lv.node));
}
