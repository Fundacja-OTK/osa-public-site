// Wystawianie dokumentów sprzedaży z panelu (karta zamówienia, lista „Faktury” → „Do wystawienia”) — tak, jak w panelu Selly: formularz
// wypełniony przez Selly (numer, nabywca, pozycje, VAT), wysłany sesją Selly użytkownika. Rodzaje: faktura VAT (zawsze), paragon, faktura wFirma
// i korekta faktury (tylko administrator) — te trzy dopiero wtedy, gdy Strażnik Selly odnajdzie i sprawdzi ich formularze w Selly (invoices:forms → enabled).
// Backend: invoices:forms / invoices:issueForm (podgląd, nic nie wysyła) / invoices:issue (opId, potwierdzenie, kwota z podglądu; serwer blokuje duplikat
// i pilnuje limitu) — panel/worker/src/modules/invoiceIssue.js. Prawo zmian: sekcja „faktury” (administrator albo zgoda administratora).
// Korekta: tylko zmniejszenie ilości / kwot pozycji (podgląd „było → będzie” na pozycję). Usunięcie faktury — w Selly. Treść z Selly wyłącznie przez el() / textContent.
import { gateWrite, el, flash, money, dl, sellyLink, cnt } from '../core/ui.js?v=af5fc75';
import { confirmDialog } from '../core/confirm.js?v=af5fc75';
import { api } from '../core/client.js?v=af5fc75';

export const BATCH_MAX = 10;   // faktur w jednej partii (serwer i tak ma twardy limit na osobę)
const newOpId = () => 'invi-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
const LABELS = {
  termin_platnosci: ['Termin płatności (dni)', 'Ile dni od wystawienia ma klient na zapłatę — wartość zaproponowana przez Selly'],
  forma_platnosci: ['Forma płatności', 'Np. przelew, pobranie, karta — trafia na dokument'],
  uwagi: ['Uwagi na dokumencie', 'Tekst drukowany na dokumencie (opcjonalnie)'],
  przyczyna_korekty: ['Przyczyna korekty', 'Np. zwrot towaru, rabat po sprzedaży — trafia na korektę'],
};
// Teksty per rodzaj (kind) — id elementów wspólne (testy e2e)
export const KINDS = {
  vat: { head: 'Wystaw fakturę VAT', btn: 'Wystaw fakturę…', ask: 'Wystawić fakturę VAT?', ok: 'Wystaw fakturę', acc: 'fakturę', done: 'Wystawiono fakturę',
    tip: 'Pokazuje podgląd faktury VAT przygotowanej przez Selly dla tego zamówienia (numer, nabywca, pozycje, VAT) i pozwala ją wystawić po potwierdzeniu' },
  receipt: { head: 'Wystaw paragon', btn: 'Wystaw paragon…', ask: 'Wystawić paragon?', ok: 'Wystaw paragon', acc: 'paragon', done: 'Wystawiono paragon',
    tip: 'Pokazuje podgląd paragonu przygotowanego przez Selly (pozycje, kwoty) i pozwala go wystawić po potwierdzeniu' },
  wfirma: { head: 'Wystaw fakturę w wFirma', btn: 'Faktura wFirma…', ask: 'Wystawić fakturę w wFirma?', ok: 'Wystaw fakturę wFirma', acc: 'fakturę wFirma', done: 'Wystawiono fakturę wFirma',
    tip: 'Pokazuje podgląd faktury, którą Selly wystawi przez integrację z wFirma, i pozwala ją wystawić po potwierdzeniu' },
  correction: { head: 'Korekta faktury', btn: 'Korekta…', ask: 'Wystawić korektę faktury?', ok: 'Wystaw korektę', acc: 'korektę', done: 'Wystawiono korektę',
    tip: 'Tylko administrator: korekta „in minus” tej faktury (mniejsza ilość albo kwota pozycji) formularzem Selly — z podglądem zmian na każdej pozycji' },
};
const httpsOnly = u => (/^https:\/\//.test(String(u || '')) ? u : null);
const errText = r => (r && r.error) || 'Selly odrzuciło dokument';
const noticeText = d => ((d && d.notices) || []).filter(n => n.kind === 'error').map(n => n.text).join(' ') || '';
const round2 = x => Math.round(x * 100) / 100;
const numIn = v => { const s = String(v == null ? '' : v).trim().replace(',', '.'); return /^\d{1,9}(\.\d{1,3})?$/.test(s) ? Number(s) : null; };

/** Podgląd z serwera → { ok, d } albo { ok:false, error }. */
async function loadForm(orderId, kind, invoiceId) {
  const r = await api('invoices:issueForm', { orderId: String(orderId), ...(kind && kind !== 'vat' ? { kind } : {}), ...(invoiceId ? { invoiceId: String(invoiceId) } : {}) });
  if (!r || r.ok === false) return { ok: false, error: errText(r) };
  return { ok: true, d: r.data };
}

/** Wystawienie jednego dokumentu → wynik serwera (data) albo wyjątek z komunikatem. */
async function issueOne(orderId, d, opId, values, expect, sendEmail, extra) {
  const kind = d.kind || 'vat';
  const r = await api('invoices:issue', { orderId: String(orderId), ...(kind !== 'vat' ? { kind } : {}), ...(d.invoiceId ? { invoiceId: String(d.invoiceId) } : {}),
    opId, confirm: true, expectGross: d.totals.gross, values, expect, ...(sendEmail ? { sendEmail: true } : {}), ...(extra || {}) });
  if (!r || r.ok === false) throw new Error(errText(r));
  if (!r.data || !r.data.created) throw new Error(noticeText(r.data) || 'Selly nie przyjęło dokumentu — sprawdź dane w Selly.');
  return r.data;
}

const th = (t, tip, n) => el('th', { class: n ? 'n' : null }, el('span', { title: tip || t, class: tip ? 'tip' : null }, t));
function itemsTable(d) {
  return el('div', { class: 'table-wrap' }, el('table', { id: 'invIssueItems', class: 'inv-issue-items' },
    el('thead', null, el('tr', null, th('Pozycja', 'Nazwa towaru albo usługi na dokumencie (z Selly)'), th('Ilość', 'Ilość z dokumentu', true), th('Netto (zł)', 'Wartość netto pozycji', true),
      th('VAT', 'Stawka VAT pozycji'), th('Kwota VAT (zł)', 'Kwota podatku VAT pozycji', true), th('Brutto (zł)', 'Wartość brutto pozycji', true))),
    el('tbody', null, d.items.map(x => el('tr', null, el('td', null, x.name || '—'), el('td', { class: 'n' }, x.qty), el('td', { class: 'n nw' }, x.net == null ? '—' : money(x.net)),
      el('td', { class: 'nw' }, x.vatRate), el('td', { class: 'n nw' }, x.vat == null ? '—' : money(x.vat)), el('td', { class: 'n nw' }, x.gross == null ? '—' : money(x.gross))))),
    el('tfoot', null, el('tr', null, el('th', null, 'Razem'), el('td'), el('td', { class: 'n nw', id: 'invIssueNet' }, money(d.totals.net)), el('td'),
      el('td', { class: 'n nw', id: 'invIssueVat' }, money(d.totals.vat)), el('td', { class: 'n nw' }, el('strong', { id: 'invIssueGross' }, money(d.totals.gross)))))));
}

/**
 * Korekta: tabela „było → będzie” na pozycję. Zmieniasz ilość (brutto przelicza się proporcjonalnie) albo brutto; netto i VAT liczone wg proporcji pozycji.
 * Tylko w dół (jak serwer). → { node, state() → { values, lines, after, change, error } }
 */
function correctionTable(d, onChange) {
  const rows = d.items.map(x => {
    const q0 = numIn(x.qty);
    const qty = el('input', { type: 'text', inputmode: 'decimal', id: 'invCorrQty-' + x.i, value: x.qty, maxlength: '12', class: 'inv-corr-in', 'aria-label': 'Ilość po korekcie: ' + (x.name || ''),
      title: 'Ilość po korekcie (najwyżej ' + x.qty + '). Brutto przelicza się proporcjonalnie.' });
    const gross = el('input', { type: 'text', inputmode: 'decimal', id: 'invCorrGross-' + x.i, value: money(x.gross).replace(/\s/g, ''), maxlength: '14', class: 'inv-corr-in',
      'aria-label': 'Brutto po korekcie: ' + (x.name || ''), title: 'Wartość brutto po korekcie (najwyżej ' + money(x.gross) + ' zł)' });
    const change = el('td', { class: 'n nw', id: 'invCorrDiff-' + x.i });
    qty.addEventListener('input', () => { const q = numIn(qty.value); if (q != null && q0 > 0 && q <= q0) gross.value = money(round2(x.gross * q / q0)).replace(/\s/g, ''); onChange(); });
    gross.addEventListener('input', onChange);
    const tr = el('tr', { 'data-line': x.i }, el('td', null, x.name || '—'), el('td', { class: 'n' }, x.qty), el('td', { class: 'n' }, qty),
      el('td', { class: 'n nw' }, money(x.gross)), el('td', { class: 'n' }, gross), change);
    return { x, q0, qty, gross, change, tr };
  });
  const after = el('strong', { id: 'invCorrAfter' }), diff = el('strong', { id: 'invCorrChange' });
  const node = el('div', { class: 'table-wrap' }, el('table', { id: 'invIssueItems', class: 'inv-issue-items inv-corr' },
    el('thead', null, el('tr', null, th('Pozycja', 'Nazwa towaru albo usługi z faktury'), th('Ilość było', 'Ilość na fakturze', true), th('Ilość będzie', 'Ilość po korekcie — tylko mniej albo tyle samo', true),
      th('Brutto było (zł)', 'Wartość brutto pozycji na fakturze', true), th('Brutto będzie (zł)', 'Wartość brutto po korekcie — tylko mniej albo tyle samo', true), th('Zmiana (zł)', 'Różnica brutto: będzie − było', true))),
    el('tbody', null, rows.map(r => r.tr)),
    el('tfoot', null, el('tr', null, el('th', null, 'Razem'), el('td'), el('td'), el('td', { class: 'n nw' }, el('strong', { id: 'invIssueGross' }, money(d.totals.gross))),
      el('td', { class: 'n nw' }, after), el('td', { class: 'n nw' }, diff)))));
  function state() {
    const values = {}, lines = [];
    let error = '', total = 0;
    for (const r of rows) {
      const q = numIn(r.qty.value), g = numIn(String(r.gross.value).replace(/\s/g, ''));
      const name = r.x.name || 'pozycja';
      if (q == null || g == null) { error = error || name + ': wpisz liczby (ilość i brutto).'; r.change.textContent = '—'; total += r.x.gross; continue; }
      if (q > r.q0 || g > r.x.gross + 1e-9) { error = error || name + ': korekta może tylko zmniejszyć ilość i kwotę.'; r.change.textContent = '—'; total += r.x.gross; continue; }
      total += g;
      const dg = round2(g - r.x.gross);
      r.change.textContent = dg ? money(dg) : '0,00';
      if (q === r.q0 && dg === 0) continue;
      const net = r.x.gross > 0 ? round2(g * r.x.net / r.x.gross) : 0, vat = round2(g - net);
      values['produkt_ilosc[' + r.x.i + ']'] = String(q);
      values['produkt_wartosc_netto[' + r.x.i + ']'] = net.toFixed(2);
      values['produkt_wartosc_vat[' + r.x.i + ']'] = vat.toFixed(2);
      values['produkt_wartosc_brutto[' + r.x.i + ']'] = g.toFixed(2);
      lines.push({ name, q0: r.q0, q, g0: r.x.gross, g });
    }
    total = round2(total);
    after.textContent = money(total); diff.textContent = money(round2(total - d.totals.gross));
    if (!error && !lines.length) error = 'Zmień ilość albo kwotę przynajmniej jednej pozycji.';
    return { values, lines, after: total, change: round2(total - d.totals.gross), error };
  }
  return { node, state };
}

const EMAIL_TIP = 'Selly wyśle klientowi wystawiony dokument na adres z zamówienia. Domyślnie wyłączone — dokument tylko powstaje w Selly.';
/** Pole „Wyślij klientowi e-mailem” (domyślnie wyłączone); null, gdy Selly nie oferuje wysyłki. */
function emailBox(canEmail, id, acc) {
  if (!canEmail) return null;
  const input = el('input', { type: 'checkbox', id, title: EMAIL_TIP });
  return { input, node: el('label', { class: 'field check', title: EMAIL_TIP }, input, el('span', { class: 'tip', title: EMAIL_TIP }, ' Wyślij ' + (acc || 'fakturę') + ' klientowi e-mailem')) };
}

/** Pole edytowalne (termin / forma płatności / uwagi / przyczyna korekty) z wartością zaproponowaną przez Selly. */
function editField(f) {
  const [label, tip] = LABELS[f.name] || [f.label || f.name, ''];
  const input = f.type === 'select'
    ? el('select', { id: 'invIssue-' + f.name, title: tip }, (f.options || []).map(o => el('option', { value: o.value, selected: o.selected || null }, o.text)))
    : f.type === 'textarea' ? el('textarea', { id: 'invIssue-' + f.name, rows: '2', maxlength: '500', title: tip })
      : el('input', { type: 'text', id: 'invIssue-' + f.name, maxlength: '200', title: tip, autocomplete: 'off' });
  if (f.type !== 'select') input.value = f.value || '';
  return { name: f.name, before: f.value || '', input, node: el('label', { class: 'field' }, el('span', { class: tip ? 'tip' : null, title: tip || null }, label), input) };
}

/**
 * Panel wystawiania (podgląd → potwierdzenie → wystawienie). o: { orderId, kind?: 'vat'|'receipt'|'wfirma'|'correction', invoiceId? (korekta), onDone(result), onClose() } → węzeł.
 * Jeden opId na otwarty panel: powtórka (zerwane połączenie, drugie kliknięcie) nie wystawi drugiego dokumentu.
 */
export function issuePanel(o) {
  const kind = KINDS[o.kind] ? o.kind : 'vat', K = KINDS[kind];
  const host = el('div', { class: 'card inv-issue', id: 'invIssue', 'data-kind': kind });
  const opId = newOpId();
  const close = el('button', { type: 'button', class: 'ghost small-btn', id: 'invIssueClose', onclick: () => { host.remove(); if (o.onClose) o.onClose(); } }, 'Zamknij');
  const head = el('div', { class: 'card-head' }, el('h3', null, K.head),
    el('div', { class: 'sub' }, kind === 'correction' ? 'Podgląd korekty przygotowanej przez Selly. Zmniejsz ilość albo kwotę pozycji — numer korekty nadaje Selly.'
      : 'Podgląd dokumentu przygotowanego przez Selly. Numer i dane sprzedawcy nadaje Selly — sprawdź kwoty przed wystawieniem.'), close);
  host.append(head, el('p', { class: 'muted small' }, 'Wczytuję formularz z Selly…'));
  (async () => {
    let res;
    try { res = await loadForm(o.orderId, kind, o.invoiceId); } catch (e) { res = { ok: false, error: e.message || 'błąd' }; }
    if (!res.ok) { host.replaceChildren(head, el('div', { class: 'notice warn', role: 'status', id: 'invIssueErr' }, 'Nie udało się otworzyć formularza w Selly: ' + res.error)); return; }
    render({ kind, ...res.d });
  })();

  function render(d) {
    const b = d.buyer || {}, corr = kind === 'correction';
    const facts = dl([
      ['Zamówienie', d.orderNumber || d.orderId],
      corr && d.original ? [el('span', { class: 'tip', title: 'Faktura, którą korygujesz (z Selly)' }, 'Faktura korygowana'),
        el('span', { id: 'invCorrOriginal' }, (d.original.number || '#' + d.original.invoiceId) + (d.original.value != null ? ' — ' + money(d.original.value) + ' zł brutto' : ''))] : null,
      [el('span', { class: 'tip', title: 'Numer, który Selly zaproponowało w formularzu. Ostateczny numer nadaje Selly przy zapisie.' }, 'Numer (wg Selly)'), el('span', { id: 'invIssueNumber' }, d.number || '—')],
      ['Nabywca', el('span', { id: 'invIssueBuyer' }, b.name || '—')],
      ['NIP', el('span', { id: 'invIssueNip' }, b.nip || '—')],
    ]);
    const parts = [head, facts];
    if (kind !== 'receipt' && b.docType === 'paragon') parts.push(el('div', { class: 'notice warn', id: 'invIssueDocType' }, 'Klient wybrał w zamówieniu paragon, nie fakturę — upewnij się, że faktura jest potrzebna.'));
    if (kind === 'receipt' && b.docType === 'faktura') parts.push(el('div', { class: 'notice warn', id: 'invIssueDocType' }, 'Klient wybrał w zamówieniu fakturę, nie paragon — upewnij się, że paragon jest właściwy.'));
    if (!corr && d.existing && d.existing.length) parts.push(el('p', { class: 'muted small', id: 'invIssueExisting' }, 'Faktury tego zamówienia w Selly: ' + d.existing.map(x => x.number || '#' + x.invoiceId).join(', ')));
    const lineEd = corr && !d.blocked && d.lineEdit && d.items && d.items.length ? correctionTable(d, () => sync()) : null;
    parts.push(lineEd ? lineEd.node : d.items && d.items.length ? itemsTable(d) : el('div', { class: 'empty' }, 'Brak pozycji w formularzu Selly.'));
    const edits = d.blocked ? [] : (d.fields || []).filter(f => f.editable).map(editField);
    if (edits.length) parts.push(el('div', { class: 'inv-issue-fields' }, edits.map(e => e.node)));
    const other = (d.fields || []).filter(f => !f.editable);
    if (other.length) {
      parts.push(el('details', { class: 'inv-issue-more', id: 'invIssueMore' },
        el('summary', { title: 'Pozostałe pola formularza Selly — wysyłane bez zmian, tak jak wypełniło je Selly' }, 'Pozostałe dane z Selly ▾'),
        dl(other.map(f => [f.label || f.name, String(f.value == null ? '' : f.value)]))));
    }
    const selly = httpsOnly(d.url) ? sellyLink('Otwórz w Selly ↗', d.url, 'Otwiera ten sam formularz w panelu Selly (nowa karta) — tam zmienisz pozycje, kwoty i dane nabywcy') : null;
    if (d.blocked) {
      parts.push(el('div', { class: 'notice warn', role: 'status', id: 'invIssueBlocked' }, d.blocked), el('div', { class: 'ord-actions' }, selly));
      host.replaceChildren(...parts);
      return;
    }
    const mail = emailBox(d.canEmail, 'invIssueEmail', K.acc);
    if (mail) parts.push(mail.node);
    const err = el('div', { class: 'notice warn small', id: 'invCorrErr', role: 'status', hidden: true });
    if (lineEd) parts.push(err);
    parts.push(el('div', { class: 'notice muted small', id: 'invIssueWarn' }, d.warn || ''));
    const btn = gateWrite(el('button', { type: 'button', class: corr ? 'danger' : 'primary', id: 'invIssueBtn',
      title: corr ? 'Wystawia korektę w Selly ze zmianami z tabeli (Selly nada numer). Najpierw pokaże podsumowanie zmian do potwierdzenia.'
        : 'Wystawia dokument w Selly z danymi z podglądu (Selly nada numer). Najpierw pokaże podsumowanie do potwierdzenia.' }, K.btn), 'faktury');
    btn.addEventListener('click', () => confirmIssue(d, edits, mail, lineEd));
    function sync() {
      if (!lineEd) return;
      const st = lineEd.state();
      err.hidden = !st.error; err.textContent = st.error;
      btn.disabled = !!st.error;
    }
    parts.push(el('div', { class: 'ord-actions' }, btn, selly));
    host.replaceChildren(...parts);
    sync();
  }

  async function confirmIssue(d, edits, mail, lineEd) {
    const sendEmail = !!(mail && mail.input.checked);
    const values = {}, expect = {};
    for (const e of edits) {
      const v = e.input.value;
      expect[e.name] = e.before;
      if (v !== e.before) values[e.name] = v;
    }
    const corr = kind === 'correction';
    const st = lineEd ? lineEd.state() : null;
    if (st && st.error) return;
    if (st) Object.assign(values, st.values);
    const b = d.buyer || {};
    let result = null;
    const items = [
      'Zamówienie: ' + (d.orderNumber || d.orderId),
      ...(corr && d.original ? ['Faktura korygowana: ' + (d.original.number || '#' + d.original.invoiceId)] : []),
      'Nabywca: ' + (b.name || '—'),
      'NIP: ' + (b.nip || '— (bez NIP)'),
      ...(st ? [
        ...st.lines.map(l => l.name + ': ilość ' + l.q0 + ' → ' + l.q + ', brutto ' + money(l.g0) + ' → ' + money(l.g) + ' zł'),
        'Wartość brutto: ' + money(d.totals.gross) + ' → ' + money(st.after) + ' zł (zmiana ' + money(st.change) + ' zł)',
      ] : ['Wartość brutto: ' + money(d.totals.gross) + ' zł (netto ' + money(d.totals.net) + ' zł, VAT ' + money(d.totals.vat) + ' zł), pozycji: ' + d.totals.lines]),
      'Numer nada Selly' + (d.number ? ' (proponowany: ' + d.number + ')' : ''),
      ...(sendEmail ? ['+ e-mail do klienta (Selly wyśle ' + K.acc + ')'] : []),
      ...Object.keys(values).filter(k => !/^produkt_/.test(k)).map(k => ((LABELS[k] || [k])[0]) + ': ' + (expect[k] || '(puste)') + ' → ' + (values[k] || '(puste)')),
    ];
    const ok = await confirmDialog({ id: 'invIssueConfirm', title: K.ask, danger: true, write: true, confirmLabel: K.ok,
      body: kind === 'vat' ? 'Faktura to dokument księgowy: Selly nada jej kolejny numer i z panelu nie da się jej cofnąć (korekta: administrator). ' + (sendEmail ? 'Selly wyśle ją też klientowi e-mailem.' : 'Faktura nie zostanie wysłana klientowi e-mailem.')
        : (corr ? 'Korekta to dokument księgowy: Selly nada jej numer i z panelu nie da się jej cofnąć. '
          : 'To dokument sprzedaży: Selly nada mu kolejny numer i z panelu nie da się go cofnąć. ') + (sendEmail ? 'Selly wyśle go też klientowi e-mailem.' : 'Dokument nie zostanie wysłany klientowi e-mailem.'),
      items,
      onConfirm: async ({ fail }) => {
        try { result = await issueOne(d.orderId, d, opId, values, expect, sendEmail, st ? { expectAfterGross: st.after } : null); } catch (e) { fail(e.message || 'Błąd wystawiania.'); }
      } });
    if (!ok || !result) return;
    const no = result.invoice && result.invoice.number;
    flash('ordToast', no ? K.done + ' nr ' + no + '.' : 'Selly przyjęło dokument — numer pojawi się po odświeżeniu.');
    host.replaceChildren(head, el('div', { class: 'notice ok', role: 'status', id: 'invIssueDone' },
      no ? K.done + ' nr ' + no + ' (' + money(st ? st.after : d.totals.gross) + ' zł brutto).' : 'Selly przyjęło dokument, ale nie widać go jeszcze na liście faktur w API — sprawdź w Selly albo odśwież za chwilę.'));
    if (o.onDone) o.onDone(result);
  }
  return host;
}

/**
 * Partia (lista „Do wystawienia”): najpierw podgląd każdej faktury (bez wysyłania), potem JEDNO potwierdzenie z listą i wpisaniem liczby faktur,
 * potem wystawianie po kolei (osobny opId na zamówienie). rows: [{ orderId, orderNumber }] ≤ BATCH_MAX. onProgress(text). → { done, failed, skipped }
 */
export async function issueBatch(rows, onProgress, opts) {
  if (!rows.length) return { done: [], failed: [], skipped: [] };
  if (rows.length > BATCH_MAX) throw new Error('Najwyżej ' + BATCH_MAX + ' faktur w jednej partii.');
  const ready = [], skipped = [];
  for (const [i, r] of rows.entries()) {
    if (onProgress) onProgress('Sprawdzam fakturę ' + (i + 1) + ' z ' + rows.length + ' w Selly…');
    let res;
    try { res = await loadForm(r.orderId); } catch (e) { res = { ok: false, error: e.message || 'błąd' }; }
    if (!res.ok || res.d.blocked || !res.d.canSubmit) skipped.push({ ...r, why: res.ok ? res.d.blocked || 'niedostępna' : res.error });
    else ready.push({ ...r, d: res.d, opId: newOpId() });
  }
  if (onProgress) onProgress('');
  if (!ready.length) return { done: [], failed: [], skipped };
  const sum = ready.reduce((a, x) => a + x.d.totals.gross, 0);
  const n = String(ready.length);
  const mailed = opts && opts.sendEmail ? ready.filter(x => x.d.canEmail) : [];
  const ok = await confirmDialog({ id: 'invBatchConfirm', title: 'Wystawić ' + cnt(ready.length, 'fakturę', 'faktury', 'faktur') + '?', danger: true, write: true,
    confirmLabel: 'Wystaw ' + cnt(ready.length, 'fakturę', 'faktury', 'faktur'),
    body: 'Każda faktura dostanie w Selly kolejny numer — z panelu nie da się ich cofnąć. Łącznie brutto: ' + money(sum) + ' zł.' +
      (mailed.length ? '\n\n+ e-mail do klienta: Selly wyśle faktury klientom (' + mailed.length + ' z ' + ready.length + (mailed.length < ready.length ? '; pozostałe bez adresu e-mail w Selly — bez wysyłki' : '') + ').' : '') +
      (skipped.length ? '\n\nPominięte (' + skipped.length + '): faktura już jest albo formularz Selly jest niedostępny.' : ''),
    items: ready.map(x => (x.orderNumber || x.orderId) + ' — ' + ((x.d.buyer || {}).name || '—') + ((x.d.buyer || {}).nip ? ', NIP ' + x.d.buyer.nip : '') + ' — ' + money(x.d.totals.gross) + ' zł brutto (VAT ' + money(x.d.totals.vat) + ' zł)'),
    typed: { text: n, label: 'Wpisz liczbę faktur (' + n + '), aby potwierdzić' } });
  if (!ok) return { done: [], failed: [], skipped, cancelled: true };
  const done = [], failed = [];
  for (const [i, x] of ready.entries()) {
    if (onProgress) onProgress('Wystawiam ' + (i + 1) + ' z ' + ready.length + '…');
    try { done.push({ ...x, result: await issueOne(x.orderId, x.d, x.opId, {}, undefined, mailed.includes(x)) }); }
    catch (e) { failed.push({ ...x, why: e.message || 'błąd' }); if (e.code === 429) break; }
  }
  if (onProgress) onProgress('');
  return { done, failed, skipped };
}
