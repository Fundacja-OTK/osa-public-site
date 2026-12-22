// Zbieranie na telefonie (#/zamowienia/kompletacja?ids=…&view=zbieranie) i kontrola paczki przed zaklejeniem (…&view=kontrola, jedno zamówienie):
// pozycje wg lokalizacji, duże pola odhaczania, licznik sztuk; kod EAN / kod producenta ze skanera (aparat, czytnik-klawiatura albo wpisany)
// = +1 w pasującej pozycji, obcy kod = czerwony ekran + wibracja, nadmiar = ostrzeżenie (w kontroli — liczony jako nadmiar).
// Stan: tylko w tej przeglądarce (localStorage `osa.pick.<ID zamówień>`), wyłącznie klucze pozycji (ID produktu + cechy wariantu) i liczby,
// wpisy starsze niż 48 h kasowane przy wejściu; bez wspólnego postępu między urządzeniami (świadomie). Zero zapytań do serwera —
// dane przyszły z kopii D1 w zamowieniaKompletacja.js. Zeskanowanych kodów nie zapisujemy ani nie logujemy.
import { el, plural } from '../core/ui.js?v=00685757';
import { wedge } from '../core/shortcuts.js?v=00685757';
import { confirmDialog } from '../core/confirm.js?v=00685757';
import { openScan, cleanCode, closeScan } from '../core/scan.js?v=00685757';
import { pickState, packSummary, packSaved, readSaved, isStale, PICK_PREFIX } from './zamowieniaSkan.js?v=00685757';

const store = {
  read(k, rows) { try { return readSaved(localStorage.getItem(PICK_PREFIX + k), rows, Date.now()); } catch (e) { return { counts: {}, foreign: 0 }; } },
  write(k, counts, foreign) { try { const v = packSaved(counts, Date.now(), foreign); if (v) localStorage.setItem(PICK_PREFIX + k, v); else localStorage.removeItem(PICK_PREFIX + k); } catch (e) { /* tryb prywatny — bez zapamiętania */ } },
  clear(k) { try { localStorage.removeItem(PICK_PREFIX + k); } catch (e) { /* j.w. */ } },
  sweep() { try { const now = Date.now(); for (const k of Object.keys(localStorage)) if (k.startsWith(PICK_PREFIX) && isStale(localStorage.getItem(k), now)) localStorage.removeItem(k); } catch (e) { /* j.w. */ } },
};

let live = null;   // { root, stop } — bieżący widok (czytnik-klawiatura, blokada wygaszania ekranu)
/** Zatrzymuje nasłuch czytnika, arkusz aparatu i blokadę ekranu (wywołuje zamowieniaKompletacja.js przy wyjściu z widoku / przebudowie). */
export function stopPicking() { if (live) { const l = live; live = null; l.stop(); } }

const piece = n => n + ' ' + plural(n, 'sztuka', 'sztuki', 'sztuk');
const vibrate = p => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* brak API */ } };

/**
 * rows = wynik aggregate() (key, name, code, ean, location, qty, orders), ids = ID zamówień (klucz stanu i linki), back = link „Wróć”.
 * opts: { mode: 'zbieranie' | 'kontrola', title, note } — kontrola: jedno zamówienie, nadmiar i obce kody liczone, werdykt „kompletna / brakuje / nadmiar”.
 */
export function buildPicking(rows, ids, back, opts) {
  stopPicking();
  store.sweep();
  const o = opts || {}, check = o.mode === 'kontrola';
  const sk = (check ? 'k' : '') + ids.join(',');
  const saved = store.read(sk, rows);
  let counts = saved.counts, foreign = check ? saved.foreign : 0, onlyMissing = false, choosing = false;
  const undo = [];
  const hasEan = rows.some(r => r.ean);

  const list = el('div', { class: 'pz-list', id: 'pzList' });
  const count = el('div', { class: 'pz-count tip', id: 'pzCount', role: 'status', title: 'Pozycje zebrane w całości / wszystkie pozycje listy (pozycja = produkt; wariant liczony osobno)' });
  const pcs = el('span', { class: 'pz-pcs tip', id: 'pzPcs', title: 'Sztuki zebrane / sztuki do zebrania ze wszystkich pozycji (nadmiar nie jest tu liczony)' });
  const bar = el('progress', { class: 'pz-bar', max: '1', value: '0', 'aria-label': check ? 'Postęp kontroli paczki' : 'Postęp zbierania' });
  const msg = el('p', { class: 'pz-msg', id: 'pzMsg', role: 'status' });
  const verdict = check ? el('div', { class: 'pz-verdict', id: 'pzVerdict', role: 'status', title: 'Porównanie zeskanowanej zawartości paczki z zamówieniem' }) : null;
  const pickBox = el('div', { class: 'card pz-choose', id: 'pzChoose', hidden: true });
  const fin = el('div', { class: 'card pz-fin', id: 'pzFin', hidden: true });
  const filter = el('input', { type: 'checkbox', id: 'pzMissing', onchange: e => { onlyMissing = e.target.checked; paint(); } });
  const bUndo = el('button', { type: 'button', class: 'secondary', id: 'pzUndo', disabled: true, onclick: () => doUndo() }, 'Cofnij');
  const scanIn = el('input', { type: 'text', id: 'pzCode', class: 'pz-code', inputmode: 'numeric', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go',
    maxlength: '64', 'aria-label': 'Kod produktu', placeholder: hasEan ? 'EAN albo kod producenta' : 'Kod producenta',
    title: 'Wpisz kod z opakowania (EAN albo kod producenta) i naciśnij Enter. Czytnik kodów podłączony do urządzenia wpisuje kod sam — działa też bez kliknięcia w to pole.' });

  const save = () => store.write(sk, counts, foreign);
  function setMsg(text, kind) { msg.textContent = text || ''; msg.className = 'pz-msg' + (kind ? ' ' + kind : ''); }
  function change(next, nextForeign) {
    undo.push({ counts, foreign }); if (undo.length > 50) undo.shift();
    counts = next; if (nextForeign != null) foreign = nextForeign;
    save(); paint();
  }
  function doUndo() { const u = undo.pop(); if (!u) return; counts = u.counts; foreign = u.foreign; save(); setMsg('Cofnięto ostatnią zmianę.'); paint(); }

  function paint() {
    const s = packSummary(rows, counts, foreign);
    count.textContent = (check ? 'sprawdzono ' : 'zebrano ') + s.done + ' z ' + s.positions;
    pcs.textContent = 'szt. ' + s.pcs + ' z ' + s.total;
    bar.max = Math.max(1, s.total); bar.value = s.pcs;
    bUndo.disabled = !undo.length;
    bUndo.title = undo.length ? 'Cofa ostatnie odhaczenie albo skan' : 'Nie ma czego cofać';
    if (check) {
      verdict.className = 'pz-verdict ' + (s.ok ? 'ok' : s.extra ? 'bad' : 'wait');
      verdict.textContent = s.ok ? 'Paczka kompletna — można zaklejać.'
        : [s.missing ? 'Brakuje ' + piece(s.missing) : '', s.extra ? 'Nadmiar ' + piece(s.extra) + (foreign ? ' (w tym obce kody: ' + foreign + ')' : '') : ''].filter(Boolean).join(' · ');
    }
    fin.hidden = check ? !s.ok : s.done < s.positions || !rows.length;
    let lastLoc = null;
    const nodes = [];
    for (const r of rows) {
      const n = counts[r.key] || 0, full = n >= r.qty, over = n > r.qty;
      if (onlyMissing && full && !over) continue;
      if (r.location !== lastLoc) { lastLoc = r.location; nodes.push(el('h3', { class: 'pz-loc' }, r.location || 'bez lokalizacji')); }
      const qtyTxt = over ? n + ' z ' + r.qty + ' · nadmiar ' + (n - r.qty) : n && !full ? n + ' z ' + r.qty : '× ' + r.qty;
      nodes.push(el('label', { class: 'pz-row' + (full ? ' done' : '') + (over ? ' over' : ''), 'data-key': r.key },
        el('input', { type: 'checkbox', checked: full, 'aria-label': (check ? 'Jest w paczce: ' : 'Zebrano: ') + r.name,
          onchange: e => { const c = Object.assign({}, counts); if (e.target.checked) c[r.key] = Math.max(r.qty, c[r.key] || 0); else delete c[r.key]; change(c); } }),
        el('span', { class: 'pz-main' }, el('strong', null, r.name), r.code ? el('span', { class: 'muted' }, ' · ' + r.code) : null,
          r.ean ? el('span', { class: 'muted pz-ean' }, ' · EAN ' + r.ean) : null),
        el('span', { class: 'pz-qty', title: (n ? 'Zebrano ' + n + ' z ' + r.qty + ' szt.' : 'Sztuk do zebrania') + ' (w ' + r.orders + ' ' + plural(r.orders, 'zamówieniu', 'zamówieniach', 'zamówieniach') + ')' }, qtyTxt)));
    }
    if (!nodes.length) nodes.push(el('p', { class: 'muted' }, rows.length ? 'Wszystko zebrane.' : 'Brak pozycji do zebrania.'));
    list.replaceChildren(...nodes);
  }

  function blink(key) {
    const row = [...list.querySelectorAll('.pz-row')].find(x => x.getAttribute('data-key') === key);
    if (!row) return;
    row.classList.add('pz-hit');
    try { row.scrollIntoView({ block: 'nearest' }); } catch (e) { /* stare przeglądarki */ }
    setTimeout(() => row.classList.remove('pz-hit'), 700);
  }
  function alarm(text) {
    vibrate([80, 60, 80]);
    const old = document.getElementById('pzAlarm'); if (old) old.remove();
    const ov = el('div', { class: 'pz-alarm', id: 'pzAlarm', role: 'alert' }, text);
    document.body.append(ov);
    setTimeout(() => ov.remove(), 1000);
  }
  function closeChoose() { pickBox.hidden = true; choosing = false; }
  function showChoose(code, keys) {
    choosing = true;
    pickBox.replaceChildren(el('p', null, el('strong', null, 'Ten kod ma kilka pozycji'), ' — wybierz, którą sztukę masz w ręku:'),
      el('div', { class: 'pz-opts' }, ...rows.filter(r => keys.includes(r.key)).map(r => el('button', { type: 'button', class: 'secondary pz-opt', 'data-key': r.key,
        onclick: () => { closeChoose(); apply(code, r.key); } }, r.name + ' (' + (counts[r.key] || 0) + ' z ' + r.qty + ')')),
      el('button', { type: 'button', class: 'ghost', id: 'pzChooseX', onclick: () => { closeChoose(); setMsg(''); } }, 'Anuluj')));
    pickBox.hidden = false;
    setMsg('Kod ' + code + ' pasuje do kilku pozycji — wybierz właściwą.', 'warn');
  }

  function apply(raw, key) {
    const code = cleanCode(raw);
    if (!code) return;
    if (choosing && key == null) closeChoose();
    const r = pickState(rows, counts, code, { key, allowOver: check });
    const row = r.key != null ? rows.find(x => x.key === r.key) : null;
    if (r.status === 'hit') {
      change(r.counts); blink(r.key);
      setMsg('✓ ' + row.name + ' — ' + r.counts[r.key] + ' z ' + row.qty, 'ok');
    } else if (r.status === 'choose') showChoose(code, r.keys);
    else if (r.status === 'over') {
      vibrate(200);
      if (check) { change(r.counts); blink(r.key); setMsg('Nadmiar: ' + row.name + ' — w paczce ' + r.counts[r.key] + ', zamówiono ' + row.qty + '.', 'warn'); }
      else setMsg('Już zebrane w całości: ' + row.name + ' (' + row.qty + ' szt.) — odłóż nadmiarową sztukę.', 'warn');
    } else {
      if (check) change(counts, foreign + 1);
      setMsg('Kod ' + code + ' nie pasuje do żadnej pozycji' + (check ? ' — policzony jako nadmiar.' : ' — nic nie zmieniono.'), 'err');
      alarm('Kod spoza listy: ' + code);
    }
  }

  const form = el('form', { class: 'pz-scan', onsubmit: ev => { ev.preventDefault(); const v = scanIn.value; scanIn.value = ''; apply(v); } },
    scanIn, el('button', { type: 'submit', class: 'secondary', id: 'pzCodeGo', title: 'Dolicza jedną sztukę pozycji o tym kodzie' }, 'Dodaj'),
    'BarcodeDetector' in window ? el('button', { type: 'button', class: 'primary', id: 'pzCam', title: 'Skanuje kody aparatem jeden po drugim — okno zostaje otwarte, aż je zamkniesz',
      onclick: () => openScan({ keepOpen: true, onCode: c => apply(c), title: check ? 'Kontrola paczki — skanuj' : 'Zbieranie — skanuj', formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] }) }, 'Skanuj') : null);

  const reset = el('button', { type: 'button', class: 'danger small', id: 'pzReset', title: 'Zeruje wszystkie odhaczenia tej listy w tej przeglądarce (po potwierdzeniu)',
    onclick: async () => {
      const yes = await confirmDialog({ id: 'pzResetDlg', title: check ? 'Zacząć kontrolę od nowa?' : 'Zacząć zbieranie od nowa?', body: 'Wszystkie odhaczenia i zeskanowane sztuki tej listy zostaną wyzerowane.',
        confirmLabel: 'Zacznij od nowa', danger: true, focus: 'cancel' });
      if (yes) { change({}, 0); setMsg('Wyzerowano.'); }
    } }, 'Zacznij od nowa');
  const more = el('details', { class: 'pz-more' }, el('summary', { title: 'Dodatkowe opcje: tylko brakujące, zaczęcie od nowa' }, 'Więcej ▾'),
    el('div', { class: 'pz-more-body' }, el('label', { class: 'pz-only', title: 'Chowa pozycje, które już są zebrane w całości' }, filter, ' Pokaż tylko brakujące'), reset));

  const nextLinks = check ? [] : [
    el('a', { href: '#/przesylki', class: 'btn-secondary', id: 'pzShip', title: 'Kolejka „Do nadania” — tam utworzysz listy przewozowe' }, 'Do nadania'),
    el('a', { href: '#/zamowienia', class: 'btn-secondary', id: 'pzStatus', title: 'Lista zamówień — zaznacz te, które zebrałeś, i użyj „Zmień status”' }, 'Zmień status'),
    el('a', { href: '#/zamowienia/kompletacja?ids=' + ids.join(',') + '&view=kontrola', class: 'btn-secondary', id: 'pzPack', title: 'Przed zaklejeniem: zeskanuj zawartość paczki jednego zamówienia i sprawdź, czy niczego nie brakuje' }, 'Kontrola paczki')];
  fin.append(
    el('p', null, el('strong', null, check ? 'Paczka kompletna.' : 'Wszystko zebrane.'), check ? ' Zawartość zgadza się z zamówieniem.' : ' Co dalej z tymi zamówieniami:'),
    nextLinks.length ? el('div', { class: 'pz-next' }, ...nextLinks) : null,
    el('button', { type: 'button', class: 'primary', id: 'pzFinish', title: 'Kasuje zapamiętane odhaczenia w tej przeglądarce',
      onclick: () => { store.clear(sk); counts = {}; foreign = 0; undo.length = 0; setMsg(''); paint(); } }, check ? 'Zakończ kontrolę' : 'Zakończ zbieranie'));

  const notes = [o.note, rows.length && !hasEan ? 'Produkty na tej liście nie mają EAN w kopii danych — skanuj kod producenta albo odhaczaj dotykiem.' : ''].filter(Boolean);

  paint();
  const root = el('div', { class: 'pz-root' + (check ? ' pz-check' : ''), id: 'pzRoot' },
    el('div', { class: 'card pz-head' },
      el('div', { class: 'pz-nav' }, back,
        el('a', { href: '#/zamowienia/kompletacja?ids=' + ids.join(','), class: 'btn-quiet', id: 'pzPrintView', title: 'Wróć do listy do druku' }, 'Lista do druku')),
      check ? el('h2', { class: 'pz-title' }, 'Kontrola paczki' + (o.title ? ': ' + o.title : '')) : null,
      el('div', { class: 'pz-counts' }, count, pcs), bar, verdict, form, msg,
      el('div', { class: 'pz-tools' }, bUndo, more)),
    notes.map(t => el('div', { class: 'notice warn' }, t)),
    pickBox, el('div', { class: 'card' }, list), fin);

  // Czytnik-klawiatura poza polem kodu: przechwytujemy kod przed powłoką (która otworzyłaby produkt / zamówienie), dopóki widok jest otwarty
  const offWedge = wedge(window, code => apply(code));
  let lock = null;
  const wake = () => {   // ekran nie gaśnie w trakcie zbierania (Screen Wake Lock; brak API = bez zmian)
    try { if (navigator.wakeLock && !document.hidden && !lock) navigator.wakeLock.request('screen').then(l => { if (live && live.root === root) { lock = l; l.addEventListener('release', () => { if (lock === l) lock = null; }); } else Promise.resolve(l.release()).catch(() => {}); }, () => {}); } catch (e) { /* brak API */ }
  };
  const onVis = () => { if (!document.hidden) wake(); };
  const onHash = () => { if (!/^#\/zamowienia\/kompletacja(\?|$)/.test(location.hash)) stopPicking(); };
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('hashchange', onHash);
  live = { root, stop() {
    offWedge(); closeScan();
    document.removeEventListener('visibilitychange', onVis); window.removeEventListener('hashchange', onHash);
    if (lock) { const l = lock; lock = null; try { Promise.resolve(l.release()).catch(() => {}); } catch (e) { /* ok */ } }
  } };
  wake();
  return root;
}
