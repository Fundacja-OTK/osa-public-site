// Moduł „Magazyny” — inwentaryzacja, start ewidencji i historia. Część podzielona z magazyny.js (zachowanie bez zmian).
import { $, el, plural, flash, norm, dateInput, isOffline, NO_NET } from '../core/ui.js?v=e1beff35';
import { api } from '../core/client.js?v=e1beff35';
import { listView } from '../core/listView.js?v=e1beff35';
import { go, placeMark } from '../core/router.js?v=e1beff35';
import { stepper } from './magazynyKrok.js?v=e1beff35';
import { magRender, mag, MOVE_NAMES, nf, whName, isPartial, magDate, sellyOf, sellyWhQty, magLoadSelly, magLoad, magSave, prodCell, magLv, PRODUCTS_NOUN, PRODUCT_SEARCH, SIZES, magRefreshBox } from './magazyny.js?v=e1beff35';

const CHUNK = 100;   // pozycji inwentaryzacji w jednym zapisie `mag:moves`
// Wpisane ilości (ID produktu → liczba; bez danych osobowych) przetrwają przeładowanie karty — np. po utracie zasięgu w trakcie liczenia
const COUNTS_KEY = 'osa-mag-inv-counts';
const keepCounts = iv => { try { sessionStorage.setItem(COUNTS_KEY, JSON.stringify(iv.counts)); } catch (e) { /* bez magazynu */ } };
function restoreCounts(iv) {
  if (Object.keys(iv.counts).length) return;
  try { const v = JSON.parse(sessionStorage.getItem(COUNTS_KEY) || 'null'); if (v && typeof v === 'object' && !Array.isArray(v)) iv.counts = v; } catch (e) { /* uszkodzony wpis */ }
}

export function magInwent() {
  const d = mag.data, iv = mag.inv, box = el('div'), msg = el('div'), info = el('div');
  restoreCounts(iv);
  if (!iv.startDate) { const t = new Date(); iv.startDate = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }
  const counts = () => (iv.counts[iv.wh] = iv.counts[iv.wh] || {});
  const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : null; };
  const now = p => (p.phys[iv.wh] || 0);
  const cnt = p => num(counts()[p.id]);
  const cor = p => { const c = cnt(p); return c == null ? null : c - now(p); };
  const corNode = p => { const x = cor(p); return x == null ? '—' : el('span', { class: x !== 0 ? 'diffbad' : 'muted' }, (x > 0 ? '+' : '') + nf(x)); };
  const diffs = () => d.products.map(p => ({ p, d: cor(p) })).filter(x => x.d != null && x.d !== 0);
  const save = el('button', { type: 'button', class: 'primary', id: 'magInvSave', write: 'magazyny' }, 'Zapisz inwentaryzację');
  const SAVE_TIP = 'Zapisuje policzone ilości w ewidencji fizycznej panelu — stanów w Selly nie zmienia';
  const upd = () => { const n = diffs().length; save.disabled = (!n && !first) || !iv.wh; if (!save.classList.contains('write-locked')) save.title = save.disabled ? (iv.wh ? 'Nie ma jeszcze czego zapisać — wpisz policzone ilości w kolumnie „Policzono”' : 'Najpierw wybierz magazyn') : SAVE_TIP; info.textContent = n ? 'Do zapisania: ' + n + ' ' + plural(n, 'korekta', 'korekty', 'korekt') + '.' : 'Wpisz ilości w kolumnie „Policzono” — zapisane zostaną tylko produkty, w których różnią się od „Teraz”.'; };
  const lv = listView({
    id: 'magInv', route: '/magazyny/inwentaryzacja', noun: PRODUCTS_NOUN, search: PRODUCT_SEARCH, sizes: [100, 200, 500], defaultSize: 200, sizeStore: 'osa-mag-size', keys: false, fresh: false,
    columns: [
      { key: 'name', label: 'Produkt', sort: true, tip: 'Nazwa produktu i jego kod', value: p => p.name, cell: prodCell },
      { key: 'now', label: 'Teraz (wg panelu)', sort: true, num: true, tip: 'Stan tego magazynu wg panelu: ruchy wpisane od startu ewidencji', value: now, cell: p => nf(now(p)) },
      { key: 'cnt', label: 'Policzono', sort: true, num: true, tip: 'Ile faktycznie naliczyłeś. Puste pole = nie liczyłeś tego produktu (bez zmian)', value: cnt,
        cell: p => { const i = el('input', { type: 'number', step: 'any', inputmode: 'decimal', 'aria-label': 'Policzono: ' + p.name, value: counts()[p.id] == null ? '' : counts()[p.id] });
          i.addEventListener('input', () => { counts()[p.id] = i.value; keepCounts(iv); i.closest('tr').querySelector('.cor').replaceChildren(corNode(p)); upd(); }); return stepper(i, { label: p.name, base: () => now(p) }); } },
      { key: 'cor', label: 'Korekta', sort: true, num: true, tip: 'Policzono − Teraz. Tyle panel doda (+) albo odejmie (−) po zapisie', value: cor, cell: p => el('span', { class: 'cor' }, corNode(p)) },
    ],
    defaultSort: { key: 'name', dir: 'asc' }, local: { searchFields: p => [p.name, p.code] }, load: () => ({ rows: d.products }), rowId: p => p.id,
    empty: 'Brak produktów.', emptyFiltered: 'Żaden produkt nie pasuje do wyszukiwania — zmień lub wyczyść wyszukiwanie.',
  });
  const draw = () => { lv.render(); upd(); };

  const whSel = el('select', { 'aria-label': 'Magazyn do inwentaryzacji' }, d.warehouses.map(w => el('option', { value: w.id }, w.name)));
  whSel.value = iv.wh; whSel.addEventListener('change', () => { iv.wh = whSel.value; draw(); });

  const pasteBox = el('textarea', { rows: '5', style: 'width:100%', placeholder: 'kod lub nazwa [Tab] ilość — po jednym produkcie w wierszu', 'aria-label': 'Wklej z Excela' }, iv.paste);
  const unm = el('div');
  const showUnm = () => unm.replaceChildren(iv.unmatched.length ? el('div', { class: 'notice warn' }, el('div', null, 'Nie dopasowano wierszy: ' + iv.unmatched.length), el('ul', null, iv.unmatched.map(t => el('li', null, t)))) : '');
  const load = el('button', { type: 'button', class: 'secondary', title: 'Dopasowuje wiersze po kodzie, a gdy się nie uda — po nazwie, i wpisuje ilości w kolumnę „Policzono”' }, 'Wczytaj wklejone');
  load.addEventListener('click', () => {
    iv.paste = pasteBox.value; iv.unmatched = []; let n = 0;
    for (const line of iv.paste.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let key, qty;
      const tab = line.split('\t').map(s => s.trim()).filter(s => s !== '');
      if (tab.length >= 2) { key = tab[0]; qty = tab[tab.length - 1]; } else { const m = line.trim().match(/^(.*\S)\s+(-?[\d.,]+)$/); if (m) { key = m[1]; qty = m[2]; } }
      const c = key == null ? null : num(qty), k = key && norm(key);
      const p = k && (d.products.find(x => x.code && norm(x.code) === k) || d.products.find(x => norm(x.name) === k));
      if (!p || c == null) { iv.unmatched.push(line.trim().slice(0, 120)); continue; }
      counts()[p.id] = String(c); n++;
    }
    showUnm(); draw();
    if (n) flash('', 'Wczytano ilości: ' + n);
  });

  const first = isPartial();
  const dateIn = dateInput({ value: iv.startDate, label: 'Data startu ewidencji', required: true });
  dateIn.addEventListener('input', () => { iv.startDate = dateIn.value; });
  save.addEventListener('click', async () => {
    const list = diffs();
    if (!list.length && !first) return;
    if (isOffline()) { msg.replaceChildren(el('div', { class: 'notice error', role: 'alert', id: 'magInvNoNet' }, NO_NET)); return; }   // inwentaryzacja poza kolejką offline
    let startMs;
    if (first) { startMs = new Date(iv.startDate + 'T00:00:00').getTime(); if (!isFinite(startMs)) { msg.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, 'Wpisz poprawną datę startu ewidencji.')); return; } }
    const moves = list.map(x => ({ type: 'korekta', productId: x.p.id, productName: x.p.name, qty: x.d, from: '', to: iv.wh, orderId: '', productOrderId: '', note: 'Inwentaryzacja' }));
    if (moves.length <= CHUNK) {   // zwykły przypadek: jeden zapis, jak dotąd
      const done = await magSave(moves, msg, save, startMs);
      if (done) { delete iv.counts[iv.wh]; keepCounts(iv); iv.unmatched = []; iv.paste = ''; }
      return;
    }
    // dużo pozycji (telefon, długie liczenie): porcje po CHUNK; zapisane pozycje znikają z formularza, żeby ponowienie ich nie dublowało
    msg.replaceChildren(); save.disabled = true;
    let saved = 0;
    try {
      for (let off = 0; off < moves.length; off += CHUNK) {
        const part = moves.slice(off, off + CHUNK), params = { moves: part };
        if (startMs != null && off === 0) params.startMs = startMs;
        msg.replaceChildren(el('div', { class: 'muted small', role: 'status' }, 'Zapisuję… ' + off + ' z ' + moves.length));
        const r = await api('mag:moves', params);
        saved += part.length;
        for (const m of part) delete counts()[m.productId];
        keepCounts(iv);
        if (r && r.skipped) iv.skipped = (iv.skipped || 0) + r.skipped;
      }
      flash('', 'Zapisano w ewidencji: ' + saved + ' z ' + moves.length);
      iv.unmatched = []; iv.paste = '';
      await magLoad();
    } catch (e) {
      flash('', 'Zapisano ' + saved + ' z ' + moves.length + ' korekt; reszta czeka w formularzu (' + (e.message || 'błąd') + '). Zapisz ponownie, żeby dokończyć.', 'error');
      if (saved) await magLoad(); else { msg.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, e.message)); save.disabled = false; }
    }
  });

  // „Wypełnij stanami z Selly”: wpisuje w „Policzono” stany wybranego magazynu wg Selly — do poprawienia; nieznane i ujemne zostają puste
  const fillMsg = el('div', { id: 'magInvFillMsg' });
  const hasSs = !!(mag.ss && mag.ss.stock);
  const fill = el('button', { type: 'button', class: 'secondary', id: 'magInvFill', disabled: !hasSs || null,
    title: hasSs ? 'Wpisuje w kolumnę „Policzono” stany tego magazynu wg Selly (z ostatniego sprawdzenia) — popraw tylko to, co się nie zgadza. Produkty bez znanego stanu i z ujemnym stanem w Selly zostają puste.'
      : 'Stany magazynów wg Selly są chwilowo niedostępne' }, 'Wypełnij stanami z Selly');
  fill.addEventListener('click', () => {
    let n = 0, unknown = 0, neg = 0;
    for (const p of d.products) {
      const s = sellyOf(p);
      if (!s) { unknown++; continue; }
      const x = sellyWhQty(s, iv.wh);
      if (x < 0) { neg++; continue; }
      counts()[p.id] = String(x); n++;
    }
    draw();
    fillMsg.replaceChildren(unknown || neg ? el('div', { class: 'notice warn' }, 'Wpisano stany z Selly: ' + n + '. Puste zostały: ' +
      [unknown ? unknown + ' bez sprawdzonego stanu w Selly' : '', neg ? neg + ' z ujemnym stanem w Selly' : ''].filter(Boolean).join(', ') + ' — policz je i wpisz ręcznie.') : '');
    flash('', 'Wpisano stany z Selly: ' + n + ' — popraw to, co się nie zgadza');
  });

  box.append(el('div', { class: 'card' },
    el('h2', null, 'Inwentaryzacja (ewidencja fizyczna)'),
    el('p', { class: 'muted small', id: 'magInvInfo' }, 'Liczenie trafia do ewidencji fizycznej panelu, żeby porównać je z Selly — stanów w Selly nie zmienia (do tego jest „Zmień stan”). ' +
      'Możesz wypełnić formularz stanami z Selly i poprawić tylko różnice' + (first ? ', albo ' : '.'), first ? el('a', { href: '#/magazyny/start' }, 'wypełnić wszystkie magazyny naraz') : null, first ? '.' : null),
    el('div', { class: 'toolbar' }, el('label', { title: 'Magazyn, w którym liczysz towar' }, 'Magazyn: ', whSel), fill,
      first ? el('label', { class: 'tip', title: 'Data liczenia (godz. 00:00): od niej ewidencja pokazuje w „Do rozliczenia” wysłane zamówienia. Ustawiana tylko przy pierwszym zapisie ewidencji — zwykle dzień, w którym liczysz towar.' }, 'Data liczenia: ', dateIn) : null),
    fillMsg,
    el('details', { class: 'fold' }, el('summary', { title: 'Wklej policzone ilości skopiowane z arkusza zamiast wpisywać je po kolei' }, el('span', null, 'Wklej z Excela')),
      el('p', { class: 'muted small' }, 'Dwie kolumny: kod (albo nazwa produktu) i ilość. Dopasowanie najpierw po kodzie, potem po nazwie.'), pasteBox, el('div', { class: 'row' }, load), unm),
    lv.node, el('p', { class: 'muted small' }, info), msg, el('div', { class: 'row' }, save)));
  showUnm(); lv.mount(mag.query); upd();
  return box;
}

// ── Start ewidencji ze stanów Selly (#/magazyny/start) ──────────────────────
export async function magLoadPreview() {
  mag.pvLoading = true; mag.pvErr = '';
  if (isOffline()) { mag.pvLoading = false; mag.pv = null; mag.pvErr = NO_NET; magRender(); return; }
  try { mag.pv = await api('mag:sellyPreview', {}); } catch (e) { mag.pv = null; mag.pvErr = e.message || 'Nie udało się przygotować podglądu.'; }
  mag.pvLoading = false;
  magRender();
}

export function magStart() {
  const back = el('a', { class: 'btn-secondary', href: '#/magazyny/ewidencja' }, '← Ewidencja');
  if (!mag.pv && !mag.pvLoading && !mag.pvErr) { mag.pvLoading = true; Promise.resolve().then(magLoadPreview); }
  if (!mag.pv) {
    return el('div', { class: 'card', id: 'magStart' }, mag.pvErr
      ? el('div', { class: 'empty error' }, 'Nie udało się przygotować podglądu: ' + mag.pvErr,
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'secondary', onclick: () => { mag.pvErr = ''; magRender(); } }, 'Spróbuj ponownie'), back))
      : el('div', { class: 'loading' }, el('div', { class: 'line' }, el('span', { class: 'spinner' }), 'Przygotowuję podgląd ze stanów Selly…')));
  }
  const pv = mag.pv, started = pv.started, msg = el('div');
  const th = (t, tip, n) => el('th', { class: n ? 'n' : null }, el('span', { class: tip === t ? null : 'tip', title: tip }, t));
  const whRows = pv.warehouses.filter(w => w.products || w.pieces);
  const more = (n, shown) => (n > shown ? el('li', { class: 'muted' }, '… i ' + (n - shown) + ' więcej') : null);
  const notices = [];
  if (pv.unknown.count) notices.push(el('div', { class: 'notice warn', id: 'magPvUnknown' },
    el('div', null, pv.unknown.count + ' ' + plural(pv.unknown.count, 'produkt nie ma', 'produkty nie mają', 'produktów nie ma') + ' jeszcze sprawdzonych stanów w magazynach Selly — ' +
      (started ? 'w ewidencji zostaną bez zmian' : 'nie trafią do ewidencji (będą w niej 0)') + '. Uzupełnij je z Selly przed zapisem albo policz później ręcznie.'),
    el('details', null, el('summary', { title: 'Lista produktów bez sprawdzonych stanów' }, 'Pokaż'), el('ul', null, pv.unknown.list.map(x => el('li', null, x.name || 'Produkt ' + x.id)), more(pv.unknown.count, pv.unknown.list.length)))));
  if (pv.negative.count) notices.push(el('div', { class: 'notice warn', id: 'magPvNeg' },
    el('div', null, pv.negative.count + ' ' + plural(pv.negative.count, 'pozycja ma', 'pozycje mają', 'pozycji ma') + ' w Selly stan ujemny — panel go nie przepisze (' +
      (started ? 'w ewidencji zostanie bez zmian' : 'w ewidencji będzie 0') + '). Popraw stan w Selly albo policz te produkty ręcznie.'),
    el('details', null, el('summary', { title: 'Lista pozycji ze stanem ujemnym w Selly' }, 'Pokaż'), el('ul', null, pv.negative.list.map(x => el('li', null, (x.name || 'Produkt ' + x.id) + ' · ' + x.whName + ': ' + (x.qty == null ? 'nieczytelny' : nf(x.qty)))), more(pv.negative.count, pv.negative.list.length)))));
  if (pv.stale) notices.push(el('div', { class: 'muted small', id: 'magPvStale' }, pv.stale + ' ' + plural(pv.stale, 'produkt ma', 'produkty mają', 'produktów ma') +
    ' starsze dane (≈) — zmienił się albo był zamówiony po ostatnim sprawdzeniu stanów. Warto je najpierw uzupełnić.'));
  if (pv.otherWh) notices.push(el('div', { class: 'muted small' }, 'Pominięto ' + pv.otherWh + ' ' + plural(pv.otherWh, 'stan', 'stany', 'stanów') + ' w magazynach Selly, których nie ma na liście magazynów panelu.'));
  let block = '';
  if (!pv.magD1) block = 'Start ze stanów Selly działa, gdy ewidencja magazynu jest w bazie Workera. Teraz użyj „Policz ręcznie”.';
  else if (pv.moves > pv.maxMoves) block = 'To ' + pv.moves + ' pozycji — więcej, niż panel zapisze naraz (' + pv.maxMoves + '). Policz magazyny ręcznie po kolei (formularz można wypełnić stanami z Selly).';
  else if (!started && !pv.products) block = 'Panel nie zna jeszcze stanów żadnego produktu w magazynach Selly — uzupełnij je z Selly albo policz towar ręcznie.';
  const confirm = el('input', { type: 'checkbox', id: 'magPvConfirm' }); confirm.checked = mag.pvConfirm;
  const startBtn = el('button', { type: 'button', class: 'primary', id: 'magStartGo', write: 'magazyny',
    title: 'Zapisuje stany z Selly jako wynik liczenia w ewidencji fizycznej (Selly bez zmian)' },
  'Zapisz jako inwentaryzację');
  const upd = () => {
    startBtn.disabled = !!block || (started && (!pv.moves || !confirm.checked));
    if (!startBtn.classList.contains('write-locked')) startBtn.title = block ? block : started && !pv.moves ? 'Nie ma czego zmieniać — ewidencja zgadza się z Selly'
      : started && !confirm.checked ? 'Najpierw zaznacz potwierdzenie powyżej' : 'Zapisuje stany z Selly jako wynik liczenia w ewidencji fizycznej (Selly bez zmian)';
  };
  confirm.addEventListener('change', () => { mag.pvConfirm = confirm.checked; upd(); });
  startBtn.addEventListener('click', async () => {
    if (isOffline()) { msg.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, NO_NET)); return; }
    msg.replaceChildren(); startBtn.disabled = true;
    const here = placeMark();
    if (mag.pvOpKey !== pv.key) { mag.pvOp = 'sellystart-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); mag.pvOpKey = pv.key; }   // ten sam opId przy ponowieniu
    try {
      const r = await api('mag:sellyStart', Object.assign({ key: pv.key, opId: mag.pvOp }, started ? { newInventory: true } : {}));
      flash('', started ? 'Zapisano w ewidencji: ' + r.saved + ' ' + plural(r.saved, 'korekta', 'korekty', 'korekt')
        : 'Zapisano w ewidencji: ' + r.products + ' ' + plural(r.products, 'produkt', 'produkty', 'produktów') + ', ' + nf(r.pieces) + ' szt.');
      mag.pv = null; mag.pvOpKey = ''; mag.pvConfirm = false; mag.pvNote = '';
      await magLoad();
      if (here()) go('/magazyny/porownanie');
    } catch (e) {
      if (/zmieniły się od podglądu/.test(e.message || '')) { mag.pvNote = e.message; mag.pv = null; mag.pvConfirm = false; magRender(); return; }
      msg.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, e.message || 'Nie udało się zapisać.'));
      upd();
    }
  });
  upd();
  const note = mag.pvNote; mag.pvNote = '';
  return el('div', { class: 'card', id: 'magStart' },
    el('h2', null, 'Ewidencja fizyczna: wszystkie magazyny wg Selly'),
    note ? el('div', { class: 'notice warn', role: 'status' }, note) : null,
    el('p', null, 'Zapisze obecne stany z Selly jako wynik liczenia we wszystkich magazynach ewidencji — tak, jakbyś je policzył i wpisał w inwentaryzacji. ' +
      (started ? 'Ewidencja jest prowadzona od ' + magDate(pv.startMs) + '; różnice zapiszą się jako korekty. ' : '') + 'Stany w Selly się nie zmieniają.'),
    el('p', { id: 'magPvSum' }, el('strong', null, started
      ? (pv.moves ? 'Do zmiany: ' + pv.moves + ' ' + plural(pv.moves, 'pozycja', 'pozycje', 'pozycji') + ' (w górę: ' + pv.up + ', w dół: ' + pv.down + ').' : 'Ewidencja zgadza się z Selly — nie ma czego zmieniać.')
      : 'Zapiszemy ' + pv.products + ' ' + plural(pv.products, 'produkt', 'produkty', 'produktów') + ' w ' + pv.pairs + ' ' + plural(pv.pairs, 'pozycji', 'pozycjach', 'pozycjach') +
        ' (produkt × magazyn), razem ' + nf(pv.pieces) + ' szt.')),
    whRows.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'magPvWh' },
      el('thead', null, el('tr', null, th('Magazyn', 'Magazyn'), th('Produktów', 'Ile produktów ma w tym magazynie stan większy od 0 wg Selly', true), th('Sztuk', 'Suma sztuk w tym magazynie wg Selly', true))),
      el('tbody', null, whRows.map(w => el('tr', null, el('td', null, w.name), el('td', { class: 'n' }, String(w.products)), el('td', { class: 'n' }, nf(w.pieces))))))) : null,
    notices,
    pv.refresh.needed ? [magRefreshBox(pv.refresh.needed, async () => { await magLoadSelly(); await magLoadPreview(); }),
      el('div', { class: 'muted small' }, 'Uzupełnianie: ok. jedno zapytanie do Selly na produkt, porcjami po ' + pv.refresh.perCall + ' i z przerwami — reszta sklepu działa normalnie.')] : null,
    block ? el('div', { class: 'notice warn', id: 'magPvBlock' }, block) : null,
    started && pv.moves && !block ? el('div', { class: 'row' }, el('label', { title: 'Potwierdzenie jest wymagane, bo ewidencja już trwa — zapis zmieni policzone wcześniej stany' }, confirm,
      ' Rozumiem: stany w ewidencji panelu zostaną zastąpione stanami z Selly (różnice zapiszą się jako korekty).')) : null,
    msg,
    el('div', { class: 'ord-actions' }, back,
      el('a', { class: 'btn-secondary', href: '#/magazyny/inwentaryzacja', title: 'Policz towar w jednym magazynie i wpisz ilości (formularz można wypełnić stanami z Selly)' }, 'Policz ręcznie'), startBtn));
}

// ── Historia ───────────────────────────────────────────────────────────────
export function magHistoria() {
  const lv = magLv('historia', () => listView({
    id: 'magHist', route: '/magazyny/historia', noun: ['ruch', 'ruchy', 'ruchów'], search: false, sizes: SIZES, defaultSize: 100, sizeStore: 'osa-mag-size',
    title: 'Historia ewidencji', intro: [el('div', { class: 'muted small' }, 'Ostatnie ruchy w ewidencji panelu (do 200), najnowsze pierwsze. Zmiany stanów w Selly są w historii produktu w Selly.')],
    columns: [
      { key: 'ms', label: 'Czas', sort: true, num: true, tip: 'Kiedy ruch został zapisany', value: m => m.ms, cell: m => el('span', { class: 'nw' }, m.time) },
      { key: 'type', label: 'Rodzaj', sort: true, tip: 'Przyjęcie, przesunięcie, wydanie (zamówienie) albo korekta', value: m => MOVE_NAMES[m.type] || m.type, cell: m => MOVE_NAMES[m.type] || m.type },
      { key: 'prod', label: 'Produkt', sort: true, tip: 'Produkt, którego dotyczy ruch', value: m => m.productName, cell: m => m.productName },
      { key: 'qty', label: 'Ilość', sort: true, num: true, tip: 'Ile sztuk (przy korekcie ze znakiem + lub −)', value: m => m.qty, cell: m => nf(m.qty) },
      { key: 'from', label: 'Z', sort: true, tip: 'Magazyn, z którego towar ubył', value: m => whName(m.from), cell: m => whName(m.from) || '—' },
      { key: 'to', label: 'Do', sort: true, tip: 'Magazyn, do którego towar trafił', value: m => whName(m.to), cell: m => whName(m.to) || '—' },
      { key: 'order', label: 'Zamówienie', sort: true, tip: 'Zamówienie, z którego pochodzi wydanie', value: m => m.orderNumber || m.orderId, cell: m => m.orderNumber || m.orderId || '—' },
      { key: 'author', label: 'Autor', sort: true, tip: 'Kto zapisał ruch', value: m => m.author, cell: m => m.author || '—' },
      { key: 'note', label: 'Notatka', sort: true, tip: 'Notatka wpisana przy ruchu', value: m => m.note, cell: m => m.note || '' },
    ],
    defaultSort: { key: 'ms', dir: 'desc' }, local: {}, load: () => ({ rows: mag.data.moves }), rowId: m => m.id != null ? m.id : m.ms + '|' + m.productName + '|' + m.type,
    empty: 'Nie zapisano jeszcze żadnych ruchów.',
  }));
  lv.mount(mag.query);
  return lv.node;
}

