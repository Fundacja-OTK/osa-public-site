// Przesyłki — przewoźnicy bez API (Furgonetka, Poczta Polska, Rohlig Suus): „Utwórz przesyłkę” / „Prześlij do bufora” formularzem panelu Selly
// (jak przycisk w Selly) i — dla administratora — sprawdzenie budowy tego formularza (shipping:inspect*). Treść z Selly przez el() / textContent.
import { el, cnt, loadingBox, sellyLink } from '../core/ui.js?v=56c844f7';
import { askConfirm } from '../core/confirm.js?v=56c844f7';
import { api } from '../core/client.js?v=56c844f7';
import { furgoFlow, manField, manValue, costText as costTextOf } from './przesylkiFurgo.js?v=56c844f7';
import { S, KIND, courierName, manKinds, shipReady, shipTwo, screenOf, sellyScreenUrl, numOf, noteMade } from './przesylkiStan.js?v=56c844f7';
import { resultView } from './przesylkiWynik.js?v=56c844f7';
import { gateBox } from './przesylkiKontrola.js?v=56c844f7';
import { manualOutcome, manualError } from '../lib/shipResult.js?v=56c844f7';

/** Selly: „Brak danych konfiguracyjnych dla <X>” = sposób dostawy tego zamówienia nie ma konfiguracji <X> w Selly (to nie błąd panelu). */
export function noConfigHint(attempts) {
  for (const a of attempts || []) {
    const m = /Brak danych konfiguracyjnych dla\s+([^.:;,\n]{1,40})/i.exec(String(a.messageText || ''));
    if (m) return el('div', { class: 'notice info', id: 'shipInspNoCfg' }, 'Sposób dostawy tego zamówienia nie ma w Selly konfiguracji „' + m[1].trim() + '”, więc Selly nie otwiera formularza. Spróbuj „Sprawdź budowę formularza” z karty zamówienia, dla którego „Utwórz przesyłkę” w Selly otwiera formularz (np. zamówienia z dostawą tym kurierem: ' + m[1].trim() + ').');
  }
  return null;
}

export function manualNote(key, name) {
  const ready = manKinds(key).filter(k => shipReady(key, k)), what = manKinds(key).map(k => '„' + KIND[k].one + '”').join(' i ');
  if (shipTwo(key)) return name + ': „Utwórz przesyłkę” działa tu tak jak w Selly — formularz przewoźnika z Selly, „Wyceń” (ceny przewoźników, nic nie kosztuje), wybór oferty i potwierdzenie. Utworzenie przesyłki jest płatne; każdą tworzysz osobno.';
  return ready.length === manKinds(key).length
    ? name + ': ' + what + ' działa tu tak jak w Selly — panel wypełnia formularz przewoźnika w Selly na Twojej sesji (Selly nie ma tego w API, ale ma w panelu). Utworzenie przesyłki jest płatne.'
    : name + ': ' + what + ' zrobimy tu tak jak Selly (formularzem panelu Selly), ale ' + (ready.length ? 'część akcji ' : '') + 'czeka, aż Strażnik Selly sam potwierdzi budowę formularza przewoźnika (stan: Konto → Strażnik Selly). '
      + 'Do tego czasu „Utwórz w Selly ↗” w menu ▾ wiersza otwiera ekran przewoźnika w Selly wyszukany po numerze zamówienia.';
}

/**
 * „Utwórz przesyłkę” / „Prześlij do bufora” formularzem Selly. Jedno zamówienie (tworzenie): formularz wypełniony przez Selly → zmiany parametrów
 * paczki → podgląd „było → będzie” → potwierdzenie (płatne). Kilka zamówień: potwierdzenie i po kolei, z wynikiem dla każdego, „Ponów nieudane”.
 */
export function startManual(given, kind) {
  const host = S.ui.dlg, key = S.view, name = courierName(key), K = KIND[kind];
  const rows = (given || [...S.sel.values()]).filter(r => !r.tracking);
  if (!rows.length || !shipReady(key, kind)) return;
  const box = el('div', { class: 'card ord-dialog', role: 'dialog', id: 'shipManDlg', 'aria-label': K.many + ' — ' + name });
  host.replaceChildren(box);
  const close = () => host.replaceChildren();
  const cancelBtn = () => el('button', { type: 'button', class: 'secondary', id: 'shipCancel', onclick: close }, 'Anuluj');
  const sellyBtn = r => (screenOf(key) ? sellyLink('Zrób to w Selly ↗', sellyScreenUrl(key, r), 'Otwiera ekran przesyłek ' + name + ' w Selly wyszukany po numerze zamówienia') : null);
  const costText = costTextOf(kind, name);
  box.scrollIntoView && box.scrollIntoView({ block: 'nearest' });
  if (kind === 'create' && shipTwo(key)) { if (rows.length === 1) guard(rows[0], twoStep); else twoMany(); }   // Furgonetka: wycena i wybór oferty — pojedynczo
  else if (given && rows.length === 1 && kind === 'create') guard(rows[0], single); else confirmMany();   // z wiersza: formularz; z paska: potwierdzenie i po kolei

  /** Jedno zamówienie, które nie powinno dostać przesyłki (nieopłacone, już wysłane…): najpierw powód i świadoma zgoda, potem formularz. */
  function guard(r, go) {
    const next = el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipGateNext', onclick: () => { if (gate.rows().length) go(r); } }, 'Dalej');
    const sync = () => { next.disabled = !gate.rows().length; if (!next.classList.contains('write-locked')) next.title = next.disabled ? 'Najpierw zaznacz, że chcesz utworzyć przesyłkę mimo to' : 'Otwiera formularz przesyłki — jeszcze nic nie kosztuje'; };
    const gate = gateBox([r], sync, true);
    if (gate.rows().length) { go(r); return; }
    sync();
    box.replaceChildren(el('h3', null, K.one + ' — ' + name + ', zamówienie ' + numOf(r.id)), gate.node, el('div', { class: 'ord-actions' }, cancelBtn(), next));
  }

  async function single(r) {
    box.replaceChildren(el('h3', null, K.one + ' — ' + name + ', zamówienie ' + numOf(r.id)), loadingBox('Pobieram formularz przesyłki z Selly…'));
    let x;
    try { x = await api('shipping:manualForm', { carrier: key, kind, orderId: String(r.id) }); } catch (e) { x = { ok: false, error: e.message || 'błąd połączenia' }; }
    if (!x || !x.ok) {
      box.replaceChildren(el('h3', null, K.one + ' — ' + name), el('div', { class: 'notice error', role: 'alert', id: 'shipManErr' }, (x && x.error) || 'Nie udało się pobrać formularza z Selly.'),
        el('div', { class: 'ord-actions' }, sellyBtn(r), el('button', { type: 'button', class: 'secondary', id: 'shipClose', onclick: close }, 'Zamknij')));
      return;
    }
    const d = x.data, ed = d.fields.filter(f => f.editable), ro = d.fields.filter(f => !f.editable && f.type !== 'secret' && String(f.value || '') !== '');
    const before = Object.fromEntries(ed.map(f => [f.name, f.type === 'checkbox' ? (f.checked ? f.onValue : '') : f.value]));
    const inputs = ed.map(manField);
    box.replaceChildren(
      el('h3', null, K.one + ' — ' + name + ', zamówienie ' + numOf(r.id)),
      el('p', { class: 'muted small' }, 'Formularz wypełnił Selly (tak jak po kliknięciu „Utwórz przesyłkę” w Selly). Zmienić możesz tylko parametry paczki; resztę wyślemy dokładnie tak, jak podało Selly.'),
      d.note ? el('div', { class: 'notice warn', role: 'status' }, d.note) : null,
      (d.notices || []).length ? el('div', { class: 'notice info', role: 'status' }, d.notices.map(n => n.text).join(' · ')) : null,
      ed.length ? el('div', { class: 'ship-man-fields', id: 'shipManFields' }, inputs) : el('p', { class: 'muted small', id: 'shipManNoFields' }, 'Brak pól do zmiany — użyjemy ustawień wypełnionych przez Selly.'),
      ro.length ? el('details', { class: 'ship-man-ro' }, el('summary', { title: 'Dane, które Selly wpisało do formularza (np. odbiorca) — wyślemy je bez zmian; zmienisz je w zamówieniu' }, 'Pozostałe dane formularza Selly (' + ro.length + ', tylko podgląd)'),
        el('dl', null, ro.map(f => [el('dt', null, f.label || f.name), el('dd', null, f.type === 'select' || f.type === 'radio' ? ((f.options || []).find(o => o.value === f.value) || { text: f.value }).text : f.type === 'checkbox' ? (f.checked ? 'tak' : 'nie') : f.value)]))) : null,
      el('div', { class: 'ord-actions' },
        el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipManNext', disabled: !d.canSubmit, title: d.canSubmit ? 'Pokaż podsumowanie zmian przed utworzeniem przesyłki' : d.note || 'Formularza nie da się wysłać z panelu', onclick: () => preview() }, 'Dalej — podsumowanie'),
        sellyBtn(r), cancelBtn()));

    async function preview() {
      const values = {};
      for (const i of box.querySelectorAll('[data-name]')) { const v = manValue(i); if (v !== before[i.dataset.name]) values[i.dataset.name] = v; }
      const btn = box.querySelector('#shipManNext'); btn.disabled = true;
      let p;
      try { p = await api('shipping:manualCreate', { carrier: key, kind, orderId: String(r.id), values, expect: before, dryRun: true }); } catch (e) { p = { ok: false, error: e.message || 'błąd połączenia' }; }
      btn.disabled = false;
      const old = box.querySelector('#shipManPreview'); if (old) old.remove();
      if (!p || !p.ok) { box.querySelector('.ord-actions').before(el('div', { class: 'notice error', role: 'alert', id: 'shipManPreview' }, (p && p.error) || 'Nie udało się przygotować podsumowania.')); return; }
      const diff = p.data.diff || [];
      box.querySelector('.ord-actions').before(el('div', { class: 'card ship-man-preview', id: 'shipManPreview' },
        el('strong', null, diff.length ? 'Zmienisz względem formularza Selly:' : 'Bez zmian — użyjemy danych wypełnionych przez Selly.'),
        diff.length ? el('ul', { class: 'ship-man-diff' }, diff.map(x => el('li', null, el('span', null, x.label || x.name), ': ', el('s', null, x.beforeText || '(puste)'), ' → ', el('strong', null, x.afterText || '(puste)')))) : null,
        el('div', { class: 'notice warn', role: 'status' }, costText),
        el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipManConfirm', title: costText, onclick: () => run([String(r.id)], { [String(r.id)]: { values, expect: before } }) }, K.one + ' (płatne)'))));
    }
  }

  function twoMany() {
    box.replaceChildren(el('h3', null, 'Utwórz przesyłki — ' + name),
      el('div', { class: 'notice info', role: 'status', id: 'shipTwoMany' }, name + ': każdą przesyłkę tworzysz osobno — panel pobiera ceny przewoźników dla paczki, a Ty wybierasz ofertę (jak w Selly). Użyj „Utwórz przesyłkę” w wierszu zamówienia.'),
      el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', id: 'shipClose', onclick: close }, 'Zamknij')));
  }

  /** Furgonetka (nowa integracja): formularz Selly → „Wyceń” → wybór oferty → potwierdzenie → utworzenie (płatne) — wspólne okno (przesylkiFurgo.js, także karta zamówienia). */
  function twoStep(r) {
    furgoFlow(box, { carrier: key, name, orderId: String(r.id), orderNo: numOf(r.id), sellyHref: screenOf(key) ? sellyScreenUrl(key, r) : '', onCreated: () => S.lv.reload(), onClose: close });
  }

  function confirmMany() {
    // anulowane, nieopłacone, już wysłane i z ⚠ są pomijane — liczby i powody w oknie
    const gate = gateBox(rows, () => paint(), !!given && rows.length === 1);
    const title = el('h3', { id: 'shipDlgTitle' }), who = el('p', { class: 'small' });
    const go = el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipManConfirm', onclick: () => { const ids = gate.rows().map(r => String(r.id)); if (ids.length) run(ids, {}); } });
    function paint() {
      const list = gate.rows(), n = list.length;
      title.textContent = n ? (kind === 'create' ? 'Utworzyć przesyłki ' + name + ' dla ' : 'Przesłać do bufora ' + name + ' ') + cnt(n, 'zamówienia', 'zamówień', 'zamówień') + '?' : 'Nie ma zamówień do nadania';
      who.textContent = n ? 'Zamówienia: ' + list.slice(0, 12).map(r => r.number || r.id).join(', ') + (n > 12 ? ' …' : '') : '';
      go.textContent = K.many + ' (' + n + ')' + (kind === 'create' ? ' — płatne' : '');
      go.disabled = !n; if (!go.classList.contains('write-locked')) go.title = n ? costText : 'Wszystkie wybrane zamówienia są pominięte — powody powyżej';
    }
    paint();
    box.replaceChildren(title, gate.node || '', who,
      el('p', { class: 'muted small' }, kind === 'create' ? 'Parametry paczki dla każdego zamówienia — tak, jak wypełni je Selly (ustawienia integracji przewoźnika). Aby zmienić wagę, wymiary czy usługę, użyj „Utwórz przesyłkę” w wierszu.'
        : 'Każde zamówienie przekażemy osobno, tak jak zaznaczenie go na ekranie przewoźnika w Selly i „Prześlij do bufora”.'),
      el('div', { class: 'notice warn', role: 'status', id: 'shipManCost' }, costText + ' Zamówienia idą po kolei; zobaczysz wynik dla każdego.'),
      el('div', { class: 'ord-actions' },
        go,
        cancelBtn()));
  }

  const results = new Map();   // zamówienie → wynik ostatniej próby; ponowienie części nie gubi reszty (zwłaszcza niepewnych)
  async function run(ids, per) {
    const bar = el('progress', { max: String(ids.length), value: '0', id: 'shipProgress', 'aria-label': 'Postęp' });
    const label = el('div', { class: 'muted small', role: 'status' }, K.doing + ' 0 z ' + ids.length);
    box.replaceChildren(el('h3', null, K.doing), bar, label);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i], p = per[id] || {};
      let r;
      try { r = manualOutcome(await api('shipping:manualCreate', { carrier: key, kind, orderId: id, values: p.values || {}, expect: p.expect })); } catch (e) { r = manualError(e); }
      results.set(id, r);
      if (r.created) S.sel.delete(id);
      bar.value = i + 1; label.textContent = K.doing + ' ' + (i + 1) + ' z ' + ids.length;
    }
    const all = [...results].map(([id, r]) => ({ id, ...r })), done = all.filter(r => r.created), failed = all.filter(r => !r.created);
    if (kind === 'create') noteMade(key, done.map(d => d.id));
    resultView(box, { key, title: failed.length ? K.fail : K.done, okWord: 'Udane', done, failed, labels: false, pendingNote: 'numer przesyłki pojawi się po synchronizacji', close,
      retry: ids2 => run(ids2, {}), retryTip: 'Spróbuj ponownie tylko dla odrzuconych (z ustawieniami wypełnionymi przez Selly). Niepewne mają osobną listę — najpierw sprawdź je w Selly.',
      force: ids2 => run(ids2, {}), forceText: kind === 'create' ? 'Każda przesyłka, która jednak powstała, zostanie utworzona i policzona drugi raz.' : 'Zamówienie, które jednak trafiło do bufora, zostanie przekazane drugi raz.' });
    S.lv.reload();
  }
}

// ─── Administrator: budowa formularza przewoźnika z Selly (shipping:inspect*) ─

/** Budowa formularza „Utwórz przesyłkę” z sesji administratora: sama struktura → „Zapisz budowę dla panelu” → „Zatwierdź formularz”. */
export async function startInspect(r) {
  const host = S.ui.dlg, key = S.view, name = courierName(key);
  const box = el('div', { class: 'card ord-dialog', role: 'dialog', id: 'shipInspDlg', 'aria-label': 'Budowa formularza ' + name });
  const close = () => host.replaceChildren();
  host.replaceChildren(box);
  box.replaceChildren(el('h3', null, 'Budowa formularza przesyłki — ' + name), loadingBox('Otwieram formularz w Selly (jak przycisk „Utwórz przesyłkę”)…'));
  let x;
  try { x = await api('shipping:inspect', { carrier: key, orderId: String(r.id) }); } catch (e) { x = { ok: false, error: e.message || 'błąd połączenia' }; }
  if (!x || !x.ok) { box.replaceChildren(el('h3', null, 'Budowa formularza przesyłki — ' + name), el('div', { class: 'notice error', role: 'alert' }, (x && x.error) || 'Nie udało się.'), el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', onclick: close }, 'Zamknij'))); return; }
  const d = x.data, st = d.structure, c = d.candidate;
  const nm = /^furgonetkaDelivery/.test(d.route || '') ? 'Furgonetka (nowa integracja)' : name;
  const fieldRow = f => el('tr', null, el('td', null, f.name), el('td', null, f.type + (f.hidden ? ' (ukryte)' : '')), el('td', null, f.required ? 'tak' : ''),
    el('td', { class: 'small' }, (f.options || []).join(', ')), el('td', null, c.editable.includes(f.name) ? el('span', { class: 'tip', title: 'Panel pozwoli zmienić to pole (parametr paczki)' }, 'tak') : ''));
  const status = el('div', { id: 'shipInspStatus', role: 'status' });
  let pickSel = null;
  box.replaceChildren(
    el('h3', null, 'Budowa formularza przesyłki — ' + nm),
    el('p', { class: 'muted small' }, 'Selly otworzyło formularz tak jak po kliknięciu „Utwórz przesyłkę” (trasa ' + d.route + '). Poniżej tylko budowa — bez wartości i danych zamówienia. Nic nie zostało zapisane w Selly.'),
    st.kind === 'message' ? noConfigHint(d.attempts) : null,
    st.kind === 'message' ? el('div', { class: 'notice warn', id: 'shipInspMsg' }, 'Selly nie zwróciło formularza w żadnym wariancie żądania (poniżej, co odpowiedziało). Spróbuj z innym zamówieniem albo sprawdź komunikat.') : null,
    // Warianty żądania i tekst komunikatu Selly (zamaskowany) — tylko do wglądu administratora, nigdzie nie zapisywany
    (d.attempts || []).length ? el('div', { class: 'card', id: 'shipInspAttempts' }, el('strong', { title: 'Panel próbuje kolejno żądań jak przycisk Selly (tylko trasa wyświetlająca formularz) i kończy na pierwszym formularzu' }, 'Próby otwarcia formularza'),
      el('ol', null, d.attempts.map(a => el('li', null, el('span', null, a.variant + ' → '), el('strong', null, a.result), a.messageText ? el('div', { class: 'small muted ship-insp-msgtext', title: 'Tekst komunikatu Selly (e-maile, telefony, kody pocztowe i liczby ukryte); nie jest nigdzie zapisywany' }, '„' + a.messageText + '”') : null))),
      d.variant ? el('div', { class: 'small' }, 'Formularz otworzył wariant: ', el('strong', null, d.variant)) : null,
      d.csrf ? el('details', null, el('summary', { class: 'tip', title: 'Token zabezpieczający żądania panelu Selly — wartość nie jest pokazywana' }, 'Token CSRF panelu: ' + (d.csrf.found ? 'znaleziony (' + d.csrf.source + ')' : 'nie znaleziony') + (d.csrf.headers.length ? ', nagłówek ' + d.csrf.headers.join(', ') : '')),
        d.csrf.script.length ? el('pre', { class: 'small ship-insp-src' }, d.csrf.script.join('\n')) : null) : null) : null,
    ...st.forms.map((f, i) => el('div', { class: 'ship-insp-form' },
      el('strong', null, 'Formularz ' + (i + 1) + ': ' + (f.loose ? 'pola bez <form> (wysyła je skrypt Selly)' : f.method.toUpperCase() + ' → ' + (f.action || '(ta sama strona)'))),
      el('div', { class: 'table-wrap' }, el('table', { class: 'ship-insp-fields' }, el('thead', null, el('tr', null,
        el('th', { title: 'Nazwa pola w formularzu Selly' }, 'Pole'), el('th', { title: 'Rodzaj pola' }, 'Typ'), el('th', { title: 'Czy Selly wymaga wypełnienia' }, 'Wymagane'),
        el('th', { title: 'Wartości opcji listy — tylko techniczne; inne ukryte jako <v>' }, 'Opcje'), el('th', { title: 'Czy panel pozwoli zmienić to pole przy tworzeniu przesyłki' }, 'Edytowalne'))),
        el('tbody', null, f.fields.map(fieldRow)))))),
    // trasy obiektu JS przewoźnika (np. furgonetkaDelivery) ze skryptów Selly — same nazwy tras i pól; panel ich nie wywołuje
    (st.routes || []).length ? el('details', { class: 'card', id: 'shipInspRoutes', open: true }, el('summary', { class: 'tip', title: 'Trasy znalezione w plikach skryptów Selly (' + ((d.scripts && d.scripts.checked) || 0) + ' sprawdzonych). Panel ich nie wywołał — to tylko nazwy.' }, 'Trasy skryptu Selly (' + st.routes.length + ')'),
      el('ul', { class: 'small' }, st.routes.map(x => el('li', null, el('code', null, x.route), ' — ' + x.method + (x.serialize ? ', wszystkie pola formularza' : '') + (x.fields.length ? ', pola: ' + x.fields.join(', ') : ''))))) : null,
    d.scripts && d.scripts.note ? el('div', { class: 'notice warn small' }, 'Skrypty Selly: ' + d.scripts.note) : null,
    st.ajax.length ? el('p', { class: 'small', id: 'shipInspAjax' }, 'Zapis skryptem Selly: ' + st.ajax.map(a => a.method + ' ' + (a.route || '?') + (a.serialize ? ' (wszystkie pola)' : a.params.length ? ' (' + a.params.join(', ') + ')' : '')).join('; ')) : null,
    el('div', { class: 'card', id: 'shipInspCand' }, el('strong', null, 'Propozycja dla panelu: '),
      'formularz ' + c.form + (c.quote ? ', wycena ' + c.quote.route : '') + ', zapis ' + (c.save || '— nieznany') + ', pola do zmiany: ' + (c.editable.join(', ') || 'brak'),
      // wybór trasy zapisu (tylko administrator; serwer przyjmie wyłącznie trasę z tej listy — odkrytą przy tym sprawdzeniu)
      (d.choices || []).length ? el('label', { class: 'small', title: 'Trasa, którą Selly tworzy przesyłkę po wyborze oferty. Lista = trasy ze skryptu Selly bez wyceny, bufora, usuwania i konfiguracji.' },
        'Trasa zapisu: ', pickSel = el('select', { id: 'shipInspPick' }, el('option', { value: '' }, c.save ? '(proponowana: ' + c.save + ')' : '— wybierz —'), d.choices.map(x => el('option', { value: x }, x)))) : null,
      d.missing.length ? el('div', { class: 'notice warn' }, 'Brakuje: ' + d.missing.join('; ')) : null,
      d.approved ? el('div', { class: 'notice info' }, 'Formularz tego przewoźnika jest już zatwierdzony w panelu.') : null),
    status,
    el('div', { class: 'ord-actions' },
      el('button', { type: 'button', class: 'secondary', id: 'shipClose', onclick: close }, 'Zamknij'),
      el('button', { type: 'button', class: 'secondary', id: 'shipInspSave', disabled: !st.forms.length, title: st.forms.length ? 'Zapisuje tę budowę (bez wartości) jako propozycję dla panelu — jeszcze niczego nie włącza' : 'Brak formularza do zapisania',
        onclick: async ev => {
          ev.target.disabled = true;
          try { const s2 = await api('shipping:inspectSave', { carrier: key, ...(pickSel && pickSel.value ? { save: pickSel.value } : {}) });   // budowę serwer bierze z ostatniego sprawdzenia status.replaceChildren(el('div', { class: 'notice info' }, 'Zapisano budowę dla panelu.' + (s2.data.missing.length ? ' Brakuje: ' + s2.data.missing.join('; ') : ' Można ją zatwierdzić.')));
            box.querySelector('#shipInspApprove').disabled = !!s2.data.missing.length; }
          catch (e) { status.replaceChildren(el('div', { class: 'notice error' }, e.message || 'Nie zapisano.')); ev.target.disabled = false; }
        } }, 'Zapisz budowę dla panelu'),
      d.approved ? el('button', { type: 'button', class: 'ghost', id: 'shipInspRevoke', title: 'Wyłącza tworzenie przesyłek ' + name + ' w panelu (wraca „Utwórz w Selly ↗”)',
        onclick: async ev => { ev.target.disabled = true; try { await api('shipping:inspectApprove', { carrier: key, approve: false }); status.replaceChildren(el('div', { class: 'notice info' }, 'Cofnięto zatwierdzenie.')); S.meta = null; S.remount(); } catch (e) { ev.target.disabled = false; } } }, 'Cofnij zatwierdzenie') : null,
      el('button', { type: 'button', class: 'primary', id: 'shipInspApprove', disabled: !d.saved || !!d.missing.length,
        title: 'Włącza w panelu „Utwórz przesyłkę” dla ' + name + ' według zapisanej budowy (po sprawdzeniu z właścicielem). Tworzenie przesyłki jest płatne.',
        onclick: async ev => {
          if (!await askConfirm('Zatwierdzić formularz ' + name + '? Panel zacznie tworzyć przesyłki tego przewoźnika (płatne) według zapisanej budowy.', { title: 'Zatwierdzić formularz?', confirmLabel: 'Zatwierdź' })) return;
          ev.target.disabled = true;
          try { await api('shipping:inspectApprove', { carrier: key, approve: true }); status.replaceChildren(el('div', { class: 'notice info' }, 'Zatwierdzono — „Utwórz przesyłkę” jest włączone.')); S.meta = null; S.remount(); }
          catch (e) { status.replaceChildren(el('div', { class: 'notice error' }, e.message || 'Nie zatwierdzono.')); ev.target.disabled = false; }
        } }, 'Zatwierdź formularz')));
  box.scrollIntoView && box.scrollIntoView({ block: 'nearest' });
}
