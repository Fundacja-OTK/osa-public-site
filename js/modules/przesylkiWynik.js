// Przesyłki — tworzenie listów przewozowych (porcje, potwierdzenie), czytelny wynik partii (ile OK / które odrzucone i dlaczego, „Ponów nieudane”),
// etykiety (PDF / ZIP) i zmiana statusu („Oznacz wysłane”). Treść z Selly i od serwera wyłącznie przez el() / textContent.
import { el, flash, cnt, saveBlob, zipStored, today, store } from '../core/ui.js?v=8393ab54';
import { api } from '../core/client.js?v=8393ab54';
import { askConfirm } from '../core/confirm.js?v=8393ab54';
import { setStatusInChunks } from '../lib/statusBatch.js?v=8393ab54';
import { joinPdfs, joinReason } from '../lib/pdfJoin.js?v=8393ab54';
import { S, courierName, manualOf, maxBatch, statuses, statusName, sentStatusGuess, lockerOf, lockerChange, LOCKER_RE, numOf, markDownloaded, noteMade, noteSent } from './przesylkiStan.js?v=8393ab54';
import { gateBox } from './przesylkiKontrola.js?v=8393ab54';
import { buildParams, paramsText, isCourierService } from './przesylkiParametry.js?v=8393ab54';

const safeFile = s => String(s).replace(/[\\/:*?"<>|\s]+/g, '-');
const orderLink = id => el('a', { href: '#/zamowienia/' + encodeURIComponent(id), title: 'Otwórz zamówienie ' + numOf(id) + ' (popraw dane i wróć do kolejki)' }, String(numOf(id)));

/** Ponowienie NIEPEWNYCH: nigdy główny przycisk ani część „Ponów nieudane” — dopiero po sprawdzeniu w Selly i potwierdzeniu, czym grozi druga próba. */
function forceButton({ id, n, text, run, write }) {
  return el('button', { type: 'button', class: 'ghost small-btn', write, id, title: 'Panel nie mógł sam sprawdzić tych pozycji. Pokaże jedno pytanie, bo druga próba może kosztować albo wysłać drugi e-mail.', onclick: async ev => {
    const b = ev.currentTarget || ev.target;
    if (await askConfirm(text + ' Zajrzyj najpierw do Selly: ponów tylko, jeśli nic tam nie ma.', { id: id + 'Ask', title: 'Ponowić niepewne (' + n + ')?', confirmLabel: 'Ponów (' + n + ')', danger: true, focus: 'cancel' })) { b.disabled = true; run(); }
  } }, 'Ponów niepewne (' + n + ')…');
}

/** Lista statusów do wyboru z podpowiedzią „Nadane”. */
function statusSelect(id, label, tip) {
  const s = el('select', { id, 'aria-label': label, title: tip }, statuses().map(x => el('option', { value: String(x.id) }, x.name)));
  const g = sentStatusGuess(); if (g) s.value = g;
  return s;
}

/**
 * Wynik partii (listy przez API i przesyłki formularzem Selly): liczby OK / odrzucone, odrzucone z powodem (link do zamówienia),
 * utworzone (zwinięte), jedna akcja główna — „Ponów nieudane”, a bez błędów „Pobierz etykiety”; niżej status udanych.
 * o: { key, title, okWord, done: [{ id, tracking }], failed: [{ id, error }], retry(ids), retryTip, recheck?(ids),
 *      force?(ids) + forceText (ponowienie niepewnych po potwierdzeniu — gdy nie ma recheck), labels: bool, pendingNote, close }
 */
export function resultView(box, o) {
  // „niepewne”: list utworzony bez numeru / etykiety w odczycie zwrotnym albo błąd po wysłaniu żądania — nie ponawiamy tworzenia, tylko „Sprawdź ponownie” (GET)
  const allFailed = o.failed, uncFail = allFailed.filter(f => f.uncertain), failed = allFailed.filter(f => !f.uncertain);
  const again = failed.filter(f => f.code !== 'cancelled');   // anulowanemu serwer odmówi zawsze — ponawianie nic nie da
  const uncDone = o.done.filter(d => d.state === 'uncertain'), done = o.done;
  const unc = [...uncFail.map(f => ({ id: f.id, why: f.error })), ...uncDone.map(d => ({ id: d.id, why: d.tracking ? 'jest numer przesyłki, ale Selly nie zwraca etykiety' : 'brak numeru przesyłki w zamówieniu' }))];
  const stSel = statusSelect('shipNewStatus', 'Nowy status', 'Status, który ustawimy zamówieniom z udaną akcją (podpowiadamy „Nadane”)');
  const okTxt = o.okWord + ': ', badTxt = 'nieudane: ';
  box.replaceChildren(
    el('h3', null, o.title),
    el('p', { id: 'shipSummary', class: 'ship-res-sum', role: 'status' },
      el('span', { class: 'ship-res ok', title: 'Zamówienia, dla których akcja się udała' }, okTxt, el('strong', null, String(done.length))), ' · ',
      el('span', { class: 'ship-res' + (failed.length ? ' bad' : ''), title: 'Zamówienia odrzucone przez przewoźnika lub Selly — powody poniżej' }, badTxt, el('strong', null, String(failed.length))),
      unc.length ? [' · ', el('span', { class: 'ship-res warn', id: 'shipUncertain', title: 'Nie wiemy, czy list powstał (brak numeru lub etykiety w odczycie z Selly) — „Sprawdź ponownie” tylko odczytuje, nie tworzy drugiego listu' }, 'niepewne: ', el('strong', null, String(unc.length)))] : null),
    unc.length ? el('div', { class: 'notice warn ship-unc', id: 'shipUncList' },
      el('strong', null, o.recheck ? 'Niepewne — panel sprawdził w Selly i jeszcze nie widać kompletu:' : 'Niepewne — zajrzyj do Selly, zanim ponowisz:'),
      el('ul', { class: 'ord-fails' }, unc.slice(0, 30).map(u => el('li', null, orderLink(u.id), el('span', { class: 'ship-why' }, ' — ' + u.why))),
        unc.length > 30 ? el('li', { class: 'muted' }, '… i ' + (unc.length - 30) + ' więcej') : null),
      o.force && uncFail.length ? forceButton({ id: 'shipForce', n: uncFail.length, write: 'przesylki', text: o.forceText || '', run: () => o.force(uncFail.map(f => String(f.id))) }) : null) : null,
    failed.length ? el('div', { class: 'notice error ship-fails', id: 'shipFails' },
      el('strong', null, 'Odrzucone — popraw zamówienie i ponów:'),
      el('ul', { class: 'ord-fails' }, failed.slice(0, 30).map(f => el('li', null, orderLink(f.id), el('span', { class: 'ship-why' }, ' — ' + f.error))),
        failed.length > 30 ? el('li', { class: 'muted' }, '… i ' + (failed.length - 30) + ' więcej') : null)) : null,
    done.length ? el('details', { class: 'ship-done-box', open: done.length <= 5 ? true : null },
      el('summary', { title: 'Zamówienia z utworzonym listem / przesyłką i numerem przesyłki' }, 'Utworzone (' + done.length + ')'),
      el('ul', { class: 'ship-done' }, done.slice(0, 50).map(d => el('li', null, el('strong', null, String(numOf(d.id))), ' — ',
        d.tracking ? 'nr przesyłki ' + d.tracking + (d.state === 'uncertain' ? ' (etykieta niedostępna)' : d.state === 'ok' ? ' (etykieta jest)' : '') : el('span', { class: 'muted', title: 'Selly zapisuje numer przesyłki w zamówieniu — pojawi się w kolejce po synchronizacji' }, o.pendingNote || 'bez numeru'),
        o.labels ? [' ', el('button', { type: 'button', class: 'ghost small-btn ship-lbl', title: 'Pobierz etykietę PDF tej przesyłki', onclick: ev => downloadLabels([d], ev.target) }, 'Etykieta')] : null)),
        done.length > 50 ? el('li', { class: 'muted' }, '… i ' + (done.length - 50) + ' więcej') : null)) : null,
    el('div', { class: 'ord-actions' },
      el('button', { type: 'button', class: 'secondary', id: 'shipClose', onclick: o.close }, 'Zamknij'),
      o.labels && done.length ? el('button', { type: 'button', class: again.length ? 'secondary' : 'primary', id: 'shipLabels',
        title: 'Pobierz etykiety wszystkich utworzonych — ' + (labelFmt() === 'zip' ? 'archiwum ZIP z osobnymi plikami PDF (Twój wybór; „jeden PDF” po pobraniu)' : 'jeden plik PDF, wszystkie etykiety po kolei (jeden wydruk)'),
        onclick: ev => downloadLabels(done, ev.target) }, 'Pobierz etykiety (' + done.length + ')') : null,
      o.labels && done.length > 1 && labelFmt() !== 'zip' ? el('button', { type: 'button', class: 'ghost', id: 'shipLabelsZip', title: 'Pobierz etykiety jako archiwum ZIP z osobnymi plikami PDF (zapamiętamy ten wybór)',
        onclick: ev => downloadLabels(done, ev.target, 'zip') }, 'jako ZIP') : null,
      unc.length && o.recheck ? el('button', { type: 'button', class: 'secondary', write: 'przesylki', id: 'shipRecheck', title: 'Tylko odczyt z Selly: czy zamówienie ma numer przesyłki i etykietę. Nie tworzy drugiego listu.',
        onclick: () => o.recheck(unc.map(u => String(u.id))) }, 'Sprawdź ponownie (' + unc.length + ')') : null,
      again.length ? el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipRetry', title: o.retryTip, onclick: () => o.retry(again.map(f => f.id)) }, 'Ponów nieudane (' + again.length + ')') : null),
    done.length && statuses().length ? el('div', { class: 'ship-status-row' },
      el('label', { class: 'field-inline', title: 'Ustaw wybrany status dla zamówień, którym akcja się udała (podpowiadamy status z „Nadane” w nazwie)' }, 'Status udanych', stSel),
      el('button', { type: 'button', class: 'secondary', write: ['przesylki', 'zamowienia'], id: 'shipSetStatus', title: 'Zmienia status w Selly (może uruchomić powiadomienia dla klientów, jeśli tak skonfigurowano status)',
        onclick: ev => setStatusDone(box, done.map(d => String(d.id)), stSel.value, ev.target) }, 'Zmień status udanych')) : null);
  // Wynik (z „Ponów nieudane”) nie może zostać pod przyklejonym dolnym paskiem zaznaczonych — przy wyższej stronie (np. uwaga nad kolejką) przyciski lądowały pod nim
  if (box.scrollIntoView) box.scrollIntoView({ block: (box.offsetHeight || 0) < innerHeight * 0.6 ? 'center' : 'start' });
}

// ─── Tworzenie listów (przewoźnicy z API) ───────────────────────────────────

/** rows: jedno zamówienie z przycisku w wierszu albo (domyślnie) zaznaczone bez numeru przesyłki. */
export function startCreate(given) {
  const host = S.ui.dlg, key = S.view, rows = (given || [...S.sel.values()]).filter(r => !r.tracking), name = courierName(key);
  if (manualOf(key) || !rows.length) return;
  const box = el('div', { class: 'card ord-dialog', role: 'dialog', 'aria-label': 'Tworzenie listów przewozowych' });
  host.replaceChildren(box);
  const doneAll = new Map();   // id → { tracking, state }
  const failedAll = new Map(); // id → { id, error, uncertain }
  const close = () => host.replaceChildren();

  // Zamówienia, które nie powinny dostać płatnego listu (anulowane, nieopłacone, już wysłane, ⚠), są pomijane; liczby i powody widać tutaj
  const gate = gateBox(rows, () => paint(), !!given && rows.length === 1);
  const title = el('h3', { id: 'shipDlgTitle' }), notes = el('div');
  const go = el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipConfirm', onclick: () => { const ids = gate.rows().map(r => String(r.id)); if (ids.length) run(ids); } });
  function paint() {
    const list = gate.rows(), n = list.length;
    const changed = key === 'inpost' ? list.filter(r => lockerChange(r)) : [];
    const badLocker = key === 'inpost' ? list.filter(r => { const v = lockerOf(r); return v && !LOCKER_RE.test(v); }) : [];
    const noLocker = key === 'inpost' && !isCourierService(key) ? list.filter(r => !lockerOf(r)) : [];
    title.textContent = n ? 'Utworzyć listy przewozowe dla ' + cnt(n, 'zamówienia', 'zamówień', 'zamówień') + '?' : 'Nie ma zamówień do utworzenia listów';
    go.textContent = 'Utwórz listy przewozowe (' + n + ')'; go.disabled = !n;
    if (!go.classList.contains('write-locked')) go.title = n ? 'Tworzy płatne listy u przewoźnika — tylko dla tylu zamówień, ile pokazuje liczba' : 'Wszystkie wybrane zamówienia są pominięte — powody powyżej';
    notes.replaceChildren(...[
      changed.length ? el('p', { class: 'small', id: 'shipLockerNote' }, 'Poprawione paczkomaty (' + changed.length + ') zapiszemy w zamówieniach: ' + changed.slice(0, 5).map(r => (r.number || r.id) + ' → ' + lockerChange(r)).join(', ') + (changed.length > 5 ? ' …' : '')) : null,
      badLocker.length ? el('div', { class: 'notice warn', role: 'status', id: 'shipBadLocker' }, 'Nieprawidłowy kod paczkomatu: ' + badLocker.map(r => r.number || r.id).join(', ') + ' — te listy się nie utworzą, popraw kod w tabeli.') : null,
      noLocker.length ? el('div', { class: 'notice warn', role: 'status', id: 'shipNoLocker' }, 'Bez paczkomatu: ' + noLocker.map(r => r.number || r.id).slice(0, 10).join(', ') + (noLocker.length > 10 ? ' …' : '') + '. Dla usługi paczkomatowej list może się nie utworzyć — wpisz paczkomat w tabeli albo wybierz usługę kurierską.') : null,
    ].filter(Boolean));
  }
  paint();
  box.replaceChildren(title, gate.node || '',
    el('p', null, 'Przewoźnik: ', el('strong', null, name)),
    el('p', { class: 'muted small', id: 'shipParamsText' }, 'Parametry: ' + paramsText(key)),
    notes,
    el('p', { class: 'muted small' }, 'Listy zostaną utworzone w Selly u przewoźnika (może to naliczyć opłaty). Porcje po ' + maxBatch() + ' zamówień.'),
    el('div', { class: 'ord-actions' },
      el('button', { type: 'button', class: 'secondary', id: 'shipCancel', onclick: close }, 'Anuluj'),
      go));
  box.scrollIntoView && box.scrollIntoView({ block: 'nearest' });

  async function run(ids) {
    const params = buildParams(key), chunks = [];
    for (let i = 0; i < ids.length; i += maxBatch()) chunks.push(ids.slice(i, i + maxBatch()));
    const bar = el('progress', { max: String(ids.length), value: '0', id: 'shipProgress', 'aria-label': 'Postęp tworzenia listów' });
    const label = el('div', { class: 'muted small', role: 'status' }, 'Tworzę: 0 z ' + ids.length);
    box.replaceChildren(el('h3', null, 'Tworzę listy przewozowe…'), bar, label);
    let handled = 0, existing = 0;
    for (const id of ids) failedAll.delete(id);
    const failed = { push: f => failedAll.set(f.id, f) };
    for (const chunk of chunks) {
      const p = { courier: key, orderIds: chunk, params };
      if (key === 'inpost') {
        // Paczkomat odbiorcy integracja Selly bierze z zamówienia — wysyłamy tylko poprawione (Worker zapisze je w zamówieniu)
        const per = {};
        for (const id of chunk) { const r = rows.find(x => String(x.id) === id) || (S.lv ? S.lv.rows : []).find(x => String(x.id) === id); const v = r ? lockerChange(r) : null; if (v) per[id] = { locker: v }; }
        if (Object.keys(per).length) p.perOrder = per;
      }
      try {
        const r = await api('shipping:create', p);
        const seen = new Set(), ok = [];
        existing += (r.done || []).filter(d => d && d.existing).length;
        for (const d of r.done || []) { doneAll.set(String(d.id), { tracking: d.tracking || '', state: d.state }); seen.add(String(d.id)); ok.push(String(d.id)); S.sel.delete(String(d.id)); S.lockers.delete(String(d.id)); }
        for (const f of r.failed || []) { failed.push({ id: String(f.id), error: String(f.error || 'błąd'), uncertain: !!f.uncertain, code: f.code || '' }); seen.add(String(f.id)); }
        for (const id of chunk) if (!seen.has(id)) failed.push({ id, error: 'brak potwierdzenia z serwera — sprawdź w Selly, czy list nie powstał', uncertain: true });
        noteMade(key, ok);
      } catch (e) {
        // 400 = serwer odrzucił żądanie przed wysłaniem do Selly (np. za długie pole): list na pewno nie powstał
        const refused = e.code === 400;
        for (const id of chunk) failed.push({ id, error: (e.message || 'błąd połączenia') + (refused ? '' : ' — sprawdź w Selly, czy list nie powstał'), uncertain: !refused });
      }
      handled += chunk.length;
      bar.value = handled; label.textContent = 'Tworzę: ' + handled + ' z ' + ids.length;
    }
    // serwer nie tworzy drugiego listu, gdy zamówienie ma już numer przesyłki (np. poprzednia próba przerwana po utworzeniu listu)
    if (existing) flash('', cnt(existing, 'zamówienie miało', 'zamówienia miały', 'zamówień miało') + ' już list przewozowy — nie utworzono drugiego (pokazujemy istniejący numer).');
    // bez numeru / potwierdzenia: panel sam czyta zamówienia z Selly (nic nie tworzy), zanim pokaże wynik
    const open = [...failedAll.values()].filter(f => f.uncertain).map(f => f.id).concat([...doneAll].filter(([, v]) => v.state === 'uncertain').map(([id]) => id));
    if (open.length) { label.textContent = 'Sprawdzam w Selly listy bez potwierdzenia (' + open.length + ')…'; await new Promise(r => setTimeout(r, 2500)); await recheck(open); return; }
    showResult();
    S.lv.reload();
  }

  function showResult() {
    const failed = [...failedAll.values()], done = [...doneAll].map(([id, v]) => ({ id, tracking: v.tracking, state: v.state }));
    const bad = done.some(d => d.state === 'uncertain') || failed.length;
    resultView(box, { key, title: bad ? 'Listy utworzone z uwagami' : 'Listy przewozowe utworzone', okWord: 'Utworzone', done, failed,
      retry: ids => run(ids.filter(id => !(failedAll.get(id) || {}).uncertain)), recheck,
      retryTip: 'Spróbuj ponownie tylko dla zamówień odrzuconych (popraw je najpierw, np. paczkomat); niepewnych nie ponawiamy — użyj „Sprawdź ponownie”', labels: true, close });
  }

  /** „Sprawdź ponownie”: odczyt z Selly (numer przesyłki + etykieta) bez tworzenia listu — serwer przy recheck nic nie zapisuje. */
  async function recheck(ids) {
    const btn = document.getElementById('shipRecheck'); if (btn) btn.disabled = true;
    for (let i = 0; i < ids.length; i += maxBatch()) {
      const chunk = ids.slice(i, i + maxBatch());
      try {
        const r = await api('shipping:create', { courier: key, orderIds: chunk, recheck: true });
        for (const d of r.done || []) { doneAll.set(String(d.id), { tracking: d.tracking || '', state: d.state }); failedAll.delete(String(d.id)); }
        for (const f of r.failed || []) failedAll.set(String(f.id), { id: String(f.id), error: String(f.error || 'błąd'), uncertain: true });
      } catch (e) { flash('', 'Nie udało się sprawdzić: ' + (e.message || 'błąd połączenia')); }
    }
    showResult();
    S.lv.reload();
  }
}

// ─── Status ─────────────────────────────────────────────────────────────────

/** Zmiana statusu zamówień z kolejki (np. „Nadane” po oddaniu paczek kurierowi; z paska „Następny krok” — właśnie nadanych). */
export function startStatus(ids, title) {
  const host = S.ui.dlg;
  if (!ids.length) return;
  if (!statuses().length) { flash('', 'Nie udało się — brak listy statusów, odśwież stronę.'); return; }
  const stSel = statusSelect('shipNewStatus', 'Nowy status', 'Status, który ustawimy tym zamówieniom (podpowiadamy „Nadane”)');
  const box = el('div', { class: 'card ord-dialog', role: 'dialog', 'aria-label': 'Zmiana statusu' });
  box.append(
    el('h3', null, title || 'Zmienić status ' + cnt(ids.length, 'zamówienia', 'zamówień', 'zamówień') + '?'),
    el('p', { class: 'small' }, 'Zamówienia: ' + ids.slice(0, 12).map(numOf).join(', ') + (ids.length > 12 ? ' …' : '')),
    el('div', { class: 'ship-status-row' }, el('label', { class: 'field-inline', title: 'Podpowiadamy status z „Nadane” w nazwie' }, 'Nowy status', stSel)),
    el('p', { class: 'muted small' }, 'Zmiana statusu w Selly może wysłać klientom powiadomienie, jeśli tak skonfigurowano status.'),
    el('div', { class: 'ord-actions' },
      el('button', { type: 'button', class: 'secondary', id: 'shipClose', onclick: () => host.replaceChildren() }, 'Zamknij'),
      el('button', { type: 'button', class: 'primary', write: ['przesylki', 'zamowienia'], id: 'shipSetStatus', onclick: ev => setStatusDone(box, ids, stSel.value, ev.target) }, 'Zmień status (' + ids.length + ')')));
  host.replaceChildren(box);
  box.scrollIntoView && box.scrollIntoView({ block: 'nearest' });
}

export async function setStatusDone(box, ids, statusId, btn, call = api) {   // call: podmiana w teście
  const batch = Math.max(1, Number(S.ordMeta && S.ordMeta.maxStatusBatch) || 50), key = S.view;
  btn.disabled = true;
  const bar = el('progress', { max: String(ids.length), value: '0', 'aria-label': 'Postęp zmiany statusu' });
  const label = el('div', { class: 'muted small', role: 'status', id: 'shipStatusRes' }, 'Zmieniam status: 0 z ' + ids.length);
  box.append(bar, label);
  // wspólna zmiana statusu porcjami (lib/statusBatch.js): rozróżnia odrzucone od niepewnych — ponowienie niepewnego mogłoby wysłać klientowi drugi e-mail
  const r = await setStatusInChunks(call, ids, statusId, { batch, onProgress: n => { bar.value = n; label.textContent = 'Zmieniam status: ' + n + ' z ' + ids.length; } });
  const bad = r.failed.filter(f => !f.uncertain).map(f => f.id), unsure = r.failed.filter(f => f.uncertain).map(f => f.id);
  const list = x => ' (' + x.slice(0, 10).map(numOf).join(', ') + (x.length > 10 ? ' …' : '') + ') ';
  const again = x => setStatusDone(box, x.slice(), statusId, btn, call);
  noteSent(key, r.done);
  label.replaceChildren('Status „' + statusName(statusId) + '”: zmieniono ' + r.done.length + ', nieudane ' + bad.length + (unsure.length ? ', niepewne ' + unsure.length : '') + (r.gone.length ? ', usunięte w Selly ' + r.gone.length : '') + '.',
    ...(bad.length ? [list(bad),
      el('button', { type: 'button', class: 'ghost small-btn', write: ['przesylki', 'zamowienia'], id: 'shipStatusRetry', title: 'Spróbuj ponownie zmienić status tylko tym zamówieniom, którym się nie udało',
        onclick: ev => { ev.target.remove(); again(bad); } }, 'Ponów nieudane (' + bad.length + ')')] : []),
    ...(unsure.length ? [el('div', { class: 'notice warn', id: 'shipStatusUnsure' }, 'Niepewne — status mógł się zmienić, a e-mail do klienta wyjść. Sprawdź w Selly: ', unsure.slice(0, 30).map((id, i) => [i ? ', ' : '', orderLink(id)]), unsure.length > 30 ? ' …' : '', ' ',
      forceButton({ id: 'shipStatusForce', n: unsure.length, write: ['przesylki', 'zamowienia'], text: 'Klient, któremu status jednak się zmienił, może dostać drugi e-mail.', run: () => again(unsure) }))] : []));
  btn.disabled = false;
  S.lv.reload();
}

// ─── Etykiety ───────────────────────────────────────────────────────────────

function b64Bytes(b64) {
  const bin = atob(String(b64 || '').replace(/\s+/g, '')), a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return a;
}

// Format partii etykiet: 'pdf' (domyślnie — jeden plik, jeden wydruk) albo 'zip' (osobne pliki); wybór pamiętany w tej przeglądarce.
const FMT_KEY = 'osa-ship-lblfmt';
function labelFmt(v) {
  if (v === undefined) return store(FMT_KEY) === 'zip' ? 'zip' : 'pdf';
  store(FMT_KEY, v === 'zip' ? 'zip' : 'pdf');
  return v;
}

/** Zapis partii (>1) w wybranym formacie; jeden PDF niemożliwy → ZIP z jawnym powodem. Bez żądań do serwera. */
function saveBatch(files, fmt, key) {
  const base = 'etykiety-' + key + '-' + today(), n = files.length;
  let reason = '';
  if (fmt === 'pdf') {
    try {
      const pdf = joinPdfs(files.map(f => f.data));
      saveBlob(new Blob([pdf], { type: 'application/pdf' }), base + '.pdf', 'Pobrano etykiety (' + n + ') w jednym pliku PDF');
      return { fmt: 'pdf' };
    } catch (e) { reason = joinReason(e && e.code); }
  }
  saveBlob(zipStored(files.map(f => ({ name: f.name, data: f.data })), 'application/zip'), base + '.zip',
    reason ? 'Etykiety (' + n + ') pobrane w archiwum ZIP — nie połączono w jeden PDF' : 'Pobrano etykiety (' + n + ') w archiwum ZIP');
  return { fmt: 'zip', reason };
}

/** Komunikat po pobraniu partii: co dostałeś + zawsze druga postać (z pobranych już danych, bez ponownego pobierania). */
function labelNotice(files, res, key) {
  const old = document.getElementById('shipLblFmt'); if (old) old.remove();
  const swap = to => () => { labelFmt(to); labelNotice(files, saveBatch(files, to, key), key); };
  const n = files.length;
  const body = res.reason
    ? ['Nie udało się połączyć etykiet w jeden PDF — ' + res.reason + '. Pobrano archiwum ZIP z osobnymi plikami (' + n + ').']
    : res.fmt === 'pdf'
      ? ['Etykiety (' + n + ') w jednym pliku PDF — jeden wydruk. ',
        el('button', { type: 'button', class: 'ghost small-btn', id: 'shipLblAsZip', title: 'Zapisz te same etykiety jako osobne pliki PDF w archiwum ZIP (bez ponownego pobierania). Zapamiętamy ten wybór na następne razy.', onclick: swap('zip') }, 'Pobierz jako ZIP')]
      : ['Etykiety (' + n + ') w archiwum ZIP (osobne pliki). ',
        el('button', { type: 'button', class: 'ghost small-btn', id: 'shipLblAsPdf', title: 'Zapisz te same etykiety jako jeden plik PDF (bez ponownego pobierania). Zapamiętamy ten wybór na następne razy.', onclick: swap('pdf') }, 'Pobierz jako jeden PDF')];
  // S.ui.dlg to stały kontener okien listy — „okno otwarte” = ma treść (pusty kontener blokowałby pasek kroku, przesylki.js)
  const host = S.ui.dlg && S.ui.dlg.isConnected && S.ui.dlg.childElementCount ? S.ui.dlg : null;
  if (host) { host.append(el('div', { class: 'notice' + (res.reason ? ' warn' : ''), role: 'status', id: 'shipLblFmt' }, ...body)); return; }
  // bez okna (pasek kroku, lista): komunikat z przyciskiem w obszarze toastów; znika po 15 s (stoi, gdy kursor / fokus na nim)
  const toasts = document.getElementById('toasts');
  if (!toasts) return;
  const t = el('div', { class: 'toast-item ship-lbl-toast' + (res.reason ? ' err' : ''), role: 'status', id: 'shipLblFmt' }, ...body);
  toasts.append(t);
  let timer = 0;
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => t.remove(), 15000); };
  t.addEventListener('mouseenter', () => clearTimeout(timer));
  t.addEventListener('focusin', () => clearTimeout(timer));
  t.addEventListener('mouseleave', () => { if (!t.contains(document.activeElement)) arm(); });
  arm();
}

/** items: [{ id, tracking? }]. Jedna etykieta → PDF; więcej → jeden PDF (domyślnie) albo ZIP (wybór pamiętany; fmt wymusza i zapamiętuje). */
export async function downloadLabels(items, btn, fmt) {
  const key = S.view;
  if (fmt) labelFmt(fmt);
  if (btn) btn.disabled = true;
  const bar = items.length > 1 ? el('progress', { max: String(items.length), value: '0', 'aria-label': 'Postęp pobierania etykiet', id: 'shipLblProgress' }) : null;
  const slot = items.length > 1 ? (S.ui.dlg || document.body) : null;
  if (bar && slot) slot.append(bar);
  const files = [], errors = [];
  for (const it of items) {
    try {
      const r = await api('shipping:label', { courier: key, orderId: String(it.id) });
      files.push({ id: String(it.id), name: 'etykieta-' + safeFile(numOf(it.id)) + '.pdf', data: b64Bytes(r.content), type: r.type || 'application/pdf' });
    } catch (e) { errors.push({ it, msg: numOf(it.id) + ': ' + (e.message || 'błąd') }); }
    if (bar) bar.value = files.length + errors.length;
  }
  if (bar) bar.remove();
  if (btn) btn.disabled = false;
  const old = document.getElementById('shipLblRes'); if (old) old.remove();
  if (errors.length) {
    // Wynik per zamówienie: które etykiety się nie pobrały + ponowienie tylko dla nich
    const host = S.ui.dlg && S.ui.dlg.isConnected ? S.ui.dlg : null;
    if (host) host.append(el('div', { class: 'notice warn', role: 'status', id: 'shipLblRes' },
      'Nie pobrano etykiet (' + errors.length + '): ' + errors.slice(0, 5).map(x => x.msg).join('; ') + (errors.length > 5 ? ' …' : '') + ' ',
      el('button', { type: 'button', class: 'ghost small-btn', id: 'shipLblRetry', title: 'Pobierz ponownie tylko etykiety, których nie udało się pobrać', onclick: ev => downloadLabels(errors.map(x => x.it), ev.target) }, 'Ponów (' + errors.length + ')')));
    else flash('', 'Nie pobrano etykiet: ' + errors.slice(0, 3).map(x => x.msg).join('; ') + (errors.length > 3 ? ' …' : ''));
  }
  if (!files.length) return;
  markDownloaded(files.map(f => f.id));
  if (S.lv && S.lv.node.isConnected && S.lv.rows.length) S.lv.render();
  if (files.length === 1) saveBlob(new Blob([files[0].data], { type: files[0].type }), files[0].name, 'Pobrano etykietę');
  else labelNotice(files, saveBatch(files, labelFmt(), key), key);
}
