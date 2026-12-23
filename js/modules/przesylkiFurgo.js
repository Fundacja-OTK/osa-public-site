// Furgonetka (nowa integracja, tryb dwuetapowy) — jedno okno używane w Przesyłkach (wiersz kolejki) i w karcie zamówienia („Utwórz list przewozowy”):
// formularz Selly (shipping:manualForm) → „Wyceń” (shipping:manualQuote — nic nie zamawia) → wybór oferty → JEDNO potwierdzenie z kosztem
// → shipping:manualCreate (płatne; jeden opId na wycenę — ponowienie po błędzie połączenia nie utworzy drugiej przesyłki; serwer: blokada zamówienia,
// limit płatnych przesyłek na osobę, „kolejna paczka” tylko świadomie). Treści z Selly wyłącznie przez el() / textContent.
import { el, loadingBox, money, sellyLink } from '../core/ui.js?v=ecf6eeb6';
import { confirmDialog } from '../core/confirm.js?v=ecf6eeb6';
import { api } from '../core/client.js?v=ecf6eeb6';

export const newOpId = () => 'ship-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
export const costText = (kind, name) => (kind === 'buffer'
  ? 'Przesłanie do bufora przygotowuje przesyłkę u przewoźnika ' + name + ' (dalsze nadanie i opłaty — wg zasad przewoźnika). Z panelu nie da się tego cofnąć.'
  : 'Utworzenie przesyłki zamawia usługę u przewoźnika ' + name + ' — jest płatne i nie da się go cofnąć z panelu.');

/** Jedno pole formularza Selly do edycji (tylko pola z allowlisty serwera: parametry paczki). */
export function manField(f) {
  const id = 'shipF-' + f.name.replace(/[^\w-]/g, '_'), common = { id, 'data-name': f.name, title: f.help || null };
  let input;
  if (f.type === 'select' || f.type === 'radio') input = el('select', common, (f.options || []).map(o => el('option', { value: o.value, selected: o.value === f.value ? true : null }, o.text || o.value || '—')));
  else if (f.type === 'checkbox') input = el('input', { ...common, type: 'checkbox', checked: f.checked ? true : null, 'data-on': f.onValue || '1' });
  else if (f.type === 'textarea') input = el('textarea', { ...common, rows: '2', maxlength: '200' }, f.value || '');
  else input = el('input', { ...common, type: f.type === 'date' || f.type === 'time' ? f.type : 'text', value: f.value || '', maxlength: '200' });
  return el('label', { class: 'field ship-man-field' }, el('span', null, f.label || f.name), input);
}
export const manValue = i => (i.type === 'checkbox' ? (i.checked ? i.dataset.on : '') : i.value);
/** Pola tylko do podglądu (np. odbiorca) — wyślemy je bez zmian. */
export function roFields(ro) {
  return ro.length ? el('details', { class: 'ship-man-ro' }, el('summary', { title: 'Dane, które Selly wpisało do formularza (np. odbiorca) — wyślemy je bez zmian; zmienisz je w zamówieniu' }, 'Pozostałe dane formularza Selly (' + ro.length + ', tylko podgląd)'),
    el('dl', null, ro.map(f => [el('dt', null, f.label || f.name), el('dd', null, f.type === 'select' || f.type === 'radio' ? ((f.options || []).find(o => o.value === f.value) || { text: f.value }).text : f.type === 'checkbox' ? (f.checked ? 'tak' : 'nie') : f.value)]))) : null;
}

/**
 * Okno Furgonetki w `box`. o: { carrier, name, orderId, orderNo, sellyHref?, onCreated?(data), onClose() }.
 * onCreated — po utworzeniu (albo wyniku niepewnym) do odświeżenia listy / karty; onClose — „Anuluj” / „Zamknij”.
 */
export async function furgoFlow(box, o) {
  const key = o.carrier, name = o.name, orderId = String(o.orderId), cost = costText('create', name);
  const title = () => el('h3', null, 'Utwórz przesyłkę — ' + name + ', zamówienie ' + (o.orderNo || orderId));
  const sellyBtn = () => (o.sellyHref ? sellyLink('Zrób to w Selly ↗', o.sellyHref, 'Otwiera ekran przesyłek ' + name + ' w Selly wyszukany po numerze zamówienia') : null);
  const closeBtn = (label, id) => el('button', { type: 'button', class: 'secondary', id, onclick: () => o.onClose() }, label);
  box.replaceChildren(title(), loadingBox('Pobieram formularz przesyłki z Selly…'));
  let x;
  try { x = await api('shipping:manualForm', { carrier: key, kind: 'create', orderId }); } catch (e) { x = { ok: false, error: e.message || 'błąd połączenia' }; }
  if (!x || !x.ok) {
    box.replaceChildren(title(), el('div', { class: 'notice error', role: 'alert', id: 'shipManErr' }, (x && x.error) || 'Nie udało się pobrać formularza z Selly.'),
      el('div', { class: 'ord-actions' }, sellyBtn(), closeBtn('Zamknij', 'shipClose')));
    return;
  }
  const d = x.data, ed = d.fields.filter(f => f.editable), ro = d.fields.filter(f => !f.editable && f.type !== 'secret' && String(f.value || '') !== '');
  const before = Object.fromEntries(ed.map(f => [f.name, f.type === 'checkbox' ? (f.checked ? f.onValue : '') : f.value]));
  const offersBox = el('div', { id: 'shipOffers', 'aria-live': 'polite' });
  const quoteBtn = el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipQuoteBtn', disabled: !d.canSubmit,
    title: d.canSubmit ? 'Pobiera z Furgonetki (przez Selly) ceny przewoźników dla tej paczki — nic nie zamawia i nic nie kosztuje' : d.note || 'Formularza nie da się wysłać z panelu', onclick: () => quote() }, 'Wyceń');
  box.replaceChildren(title(),
    el('p', { class: 'muted small' }, 'Formularz wypełnił Selly (tak jak po kliknięciu „Utwórz przesyłkę” w Selly). Zmień parametry paczki, jeśli trzeba, kliknij „Wyceń”, wybierz ofertę przewoźnika i potwierdź.'),
    d.note ? el('div', { class: 'notice warn', role: 'status' }, d.note) : null,
    (d.notices || []).length ? el('div', { class: 'notice info', role: 'status' }, d.notices.map(n => n.text).join(' · ')) : null,
    ed.length ? el('div', { class: 'ship-man-fields', id: 'shipManFields' }, ed.map(manField)) : el('p', { class: 'muted small', id: 'shipManNoFields' }, 'Brak pól do zmiany — wycenimy paczkę z ustawieniami wypełnionymi przez Selly.'),
    roFields(ro), offersBox,
    el('div', { class: 'ord-actions' }, quoteBtn, sellyBtn(), closeBtn('Anuluj', 'shipCancel')));

  async function quote() {
    const values = {};
    for (const i of box.querySelectorAll('#shipManFields [data-name]')) { const v = manValue(i); if (v !== before[i.dataset.name]) values[i.dataset.name] = v; }
    quoteBtn.disabled = true;
    offersBox.replaceChildren(loadingBox('Pobieram ceny przewoźników…'));
    let q;
    try { q = await api('shipping:manualQuote', { carrier: key, kind: 'create', orderId, values, expect: before }); } catch (e) { q = { ok: false, error: e.message || 'błąd połączenia' }; }
    quoteBtn.disabled = false;
    if (!q || !q.ok) { offersBox.replaceChildren(el('div', { class: 'notice error', role: 'alert', id: 'shipQuoteErr' }, (q && q.error) || 'Nie udało się pobrać wyceny.')); return; }
    const w = q.data;
    if (!w.offers.length) {
      offersBox.replaceChildren(el('div', { class: 'notice warn', role: 'status', id: 'shipNoOffers' }, [w.message, w.note].filter(Boolean).join(' — ') || 'Brak ofert.', ' ', sellyBtn()));
      return;
    }
    Object.assign(quoteBtn, { className: 'secondary', textContent: 'Wyceń ponownie', title: 'Pobierz ceny jeszcze raz (np. po zmianie wagi lub wymiarów)' });
    const opId = newOpId();   // jeden klucz na tę wycenę: ponowienie po błędzie połączenia nie utworzy drugiej przesyłki
    const createBtn = el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipTwoCreate', disabled: true,
      title: 'Utworzy przesyłkę wybraną usługą (płatne) — najpierw pokażemy podsumowanie do potwierdzenia', onclick: () => confirmCreate() }, 'Utwórz przesyłkę (płatne)');
    const list = el('fieldset', { class: 'ship-offers', id: 'shipOfferList' },
      el('legend', { class: 'tip', title: 'Ceny z Furgonetki dla tej paczki (wycena ważna ' + (w.ttlMin || 15) + ' min). Wybierz jedną ofertę.' }, 'Oferty przewoźników'),
      w.offers.map((of, i) => el('label', { class: 'ship-offer', title: 'Usługa ' + (of.name || of.id) + (of.carrier ? ' (' + of.carrier + ')' : '') + ' — cena z wyceny' },
        el('input', { type: 'radio', name: 'shipOffer', value: of.id, 'data-i': String(i), onchange: () => { createBtn.disabled = false; } }),
        el('span', { class: 'ship-offer-car' }, of.carrier || '—'), el('span', { class: 'ship-offer-name' }, of.name || of.id), el('strong', { class: 'ship-offer-price' }, money(of.price) + ' zł'))));
    const another = w.already ? el('label', { class: 'field-inline', id: 'shipAnotherL', title: 'To zamówienie ma już przesyłkę. Zaznacz tylko, jeśli świadomie wysyłasz kolejną paczkę (to kolejna opłata).' },
      el('input', { type: 'checkbox', id: 'shipAnother' }), ' To kolejna paczka do tego zamówienia') : null;
    const res = el('div', { id: 'shipTwoRes', 'aria-live': 'polite' });
    offersBox.replaceChildren(list, w.already ? el('div', { class: 'notice warn', role: 'status', id: 'shipAlready' }, 'To zamówienie ma już przesyłkę — drugą utworzysz tylko po zaznaczeniu „To kolejna paczka”.') : null,
      another, res, el('div', { class: 'ord-actions' }, createBtn));

    async function confirmCreate() {
      const sel = list.querySelector('input:checked'); if (!sel) return;
      const of = w.offers[Number(sel.dataset.i)], cod = Number(String(w.cod || '').replace(',', '.'));
      const ok = await confirmDialog({ title: 'Utworzyć przesyłkę?', id: 'shipTwoConfirm', write: 'przesylki', confirmLabel: 'Utwórz przesyłkę (płatne)', body: cost,
        items: ['Przewoźnik: ' + (of.carrier || '—'), 'Usługa: ' + (of.name || of.id), 'Cena: ' + money(of.price) + ' zł', 'Pobranie: ' + (cod > 0 ? money(cod) + ' zł' : 'brak'), 'Odbiorca (miejscowość): ' + (w.city || '—')] });
      if (!ok) return;
      createBtn.disabled = true; res.replaceChildren(loadingBox('Tworzę przesyłkę w Selly…'));
      let c;
      try { c = await api('shipping:manualCreate', { carrier: key, kind: 'create', orderId, quoteId: w.quoteId, offerId: of.id, expectPrice: of.price, confirm: true, opId,
        another: !!(box.querySelector('#shipAnother') && box.querySelector('#shipAnother').checked) }); } catch (e) { c = { ok: false, error: (e.message || 'błąd połączenia') + ' — zanim ponowisz, sprawdź w Selly, czy przesyłka nie powstała' }; }
      if (c && c.ok && c.data && (c.data.created || c.data.unknown)) { done(of, c.data); if (o.onCreated) o.onCreated(c.data); return; }
      const msg = (c && (c.error || (c.data && c.data.message))) || 'Selly nie utworzyło przesyłki.';
      res.replaceChildren(el('div', { class: 'notice error', role: 'alert', id: 'shipTwoErr' }, msg));
      if (c && c.code === 'exists' && !box.querySelector('#shipAnother')) list.after(el('label', { class: 'field-inline', id: 'shipAnotherL', title: 'Zaznacz tylko, jeśli świadomie wysyłasz kolejną paczkę do tego zamówienia (to kolejna opłata).' }, el('input', { type: 'checkbox', id: 'shipAnother' }), ' To kolejna paczka do tego zamówienia'));
      createBtn.disabled = false;
    }
  }

  function done(of, r) {
    const href = r.label && /^https:\/\//.test(r.label.href || '') ? r.label.href : '';
    box.replaceChildren(el('h3', null, r.created ? 'Przesyłka utworzona — zamówienie ' + (o.orderNo || orderId) : 'Sprawdź w Selly — zamówienie ' + (o.orderNo || orderId)),
      el('p', { id: 'shipSummary' }, (of.carrier ? of.carrier + ' — ' : '') + (of.name || of.id) + ', ' + money(of.price) + ' zł'),
      r.created ? el('p', { class: 'ship-done' }, r.tracking ? 'Nr przesyłki ' + r.tracking : el('span', { class: 'muted', title: 'Selly zapisuje numer przesyłki w zamówieniu — pojawi się w kolejce po synchronizacji' }, 'Numer przesyłki pojawi się po synchronizacji'))
        : el('div', { class: 'notice warn', role: 'status', id: 'shipTwoUnknown' }, r.message || 'Selly nie potwierdziło utworzenia — sprawdź w Selly, zanim spróbujesz ponownie.'),
      el('div', { class: 'ord-actions' }, href ? el('a', { class: 'btn-secondary', id: 'shipLabelLink', href, target: '_blank', rel: 'noopener', title: 'Etykieta przesyłki (nowa karta)' }, 'Etykieta ↗') : null,
        r.created ? null : sellyBtn(), closeBtn('Zamknij', 'shipClose')));
  }
}
