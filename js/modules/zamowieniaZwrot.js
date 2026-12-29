// Karta zamówienia → „Utwórz zwrot…” (Worker returns:create, modules/learnedAdds.js): serwer otwiera formularz NOWEGO zwrotu przyciskiem „Utwórz zwrot” z karty
// zamówienia w Selly (trasa „uczona” podglądem administratora panelu), pokazuje go tutaj (pozycje, kwota, status, uwagi) → potwierdzenie → zapis z opId.
// E-mail, etykieta i formularz zwrotu do klienta NIE są wysyłane. Gdy panel nie umie (jeszcze) — komunikat z linkiem do Selly. Treść wyłącznie przez el().
import { el, flash } from '../core/ui.js?v=3d33f7ae';
import { confirmDialog } from '../core/confirm.js?v=3d33f7ae';
import { api } from '../core/client.js?v=3d33f7ae';
import { dryRunWithButton } from './przyciskSelly.js?v=3d33f7ae';

const str = v => (v == null ? '' : String(v));
const newOpId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

/** Otwiera okno tworzenia zwrotu dla zamówienia (C: kontekst karty — id, sellyUrl). Podgląd administratora uczy panel (serwer). */
export async function openReturnCreate(C) {
  const params = { screen: 'zwroty-obsluga', orderId: String(C.id) };
  const selly = /^https:\/\//.test(str(C.sellyUrl)) ? el('a', { href: C.sellyUrl, target: '_blank', rel: 'noopener', class: 'btn-secondary', id: 'ordRetSelly', title: 'Otwiera to zamówienie w Selly (nowa karta) — tam „Utwórz zwrot”' }, 'Utwórz zwrot w Selly ↗') : null;
  let pre;
  try { pre = await dryRunWithButton('returns:create', params); }
  catch (e) {
    await confirmDialog({ id: 'ordRetInfo', title: 'Zwrot — zrób to w Selly', confirmLabel: 'Zamknij', cancelLabel: 'Anuluj',
      body: el('div', null, el('p', { id: 'ordRetWhy' }, (e && e.message) || 'Panel nie może teraz utworzyć zwrotu.'), selly ? el('p', null, selly) : null) });
    return null;
  }
  if (!pre) return null;   // administrator nie zatwierdził przycisku Selly — nic nie wysłano
  const status = pre.status ? el('select', { id: 'ordRetStatus', 'aria-label': 'Status zwrotu', title: 'Status nowego zwrotu (lista z Selly). Status z szablonem listu może w Selly powiadomić klienta.' },
    pre.status.options.map(o => el('option', { value: o.value, selected: o.value === pre.status.value ? true : null }, o.text))) : null;
  const kwota = el('input', { type: 'text', id: 'ordRetKwota', value: str(pre.kwota), size: 10, inputmode: 'decimal', 'aria-label': 'Kwota zwrotu', title: 'Ile oddajemy klientowi (np. 129.99) — podpowiedź z Selly' });
  const uwagi = el('textarea', { id: 'ordRetUwagi', rows: 2, maxlength: 2000, 'aria-label': 'Uwagi wewnętrzne', title: 'Notatka widoczna tylko dla obsługi sklepu' }, str(pre.uwagi));
  const qtys = pre.positions.map(p => el('input', { type: 'text', 'data-n': p.n, value: str(p.qty), size: 4, inputmode: 'numeric', 'aria-label': 'Ilość: ' + str(p.name), title: 'Ile sztuk wraca (0–99999)' }));
  const msg = el('div', { class: 'muted small', role: 'status', id: 'ordRetMsg' });
  const changes = () => {
    const ch = {};
    if (status && status.value !== pre.status.value) ch.status_id = status.value;
    if (kwota.value.trim() !== str(pre.kwota)) ch.kwota_zwrotu = kwota.value.trim();
    if (uwagi.value !== str(pre.uwagi)) ch.uwagi = uwagi.value;
    qtys.forEach((q, i) => { if (q.value.trim() !== str(pre.positions[i].qty)) ch['produkt_ilosc[' + pre.positions[i].n + ']'] = q.value.trim(); });
    return ch;
  };
  const opId = newOpId();
  let out = null;
  const ok = await confirmDialog({ id: 'ordRetConfirm', title: 'Utworzyć zwrot w Selly?', confirmLabel: 'Utwórz zwrot', focus: 'cancel', write: 'zwroty',
    body: el('div', null,
      pre.justLearned ? el('p', { class: 'notice' }, 'Panel właśnie nauczył się tworzenia zwrotu z karty zamówienia (podgląd administratora) — od teraz działa także dla innych.') : null,
      el('p', null, 'Formularz nowego zwrotu z Selly' + (pre.order ? ' dla zamówienia ' + pre.order : '') + ':'),
      pre.positions.length ? el('table', { id: 'ordRetPos' }, el('thead', null, el('tr', null, el('th', { title: 'Produkt z zamówienia' }, 'Produkt'), el('th', { title: 'Ile sztuk wraca' }, 'Ilość'))),
        el('tbody', null, pre.positions.map((p, i) => el('tr', null, el('td', null, str(p.name)), el('td', null, qtys[i]))))) : el('p', { class: 'muted' }, 'Selly nie podało pozycji — dodasz je potem na karcie zwrotu.'),
      el('p', null, el('label', { class: 'tip', title: 'Status nowego zwrotu' }, 'Status: '), status || el('span', { class: 'muted' }, '(brak)')),
      el('p', null, el('label', { class: 'tip', title: 'Kwota zwrotu — pole wysokiego ryzyka' }, 'Kwota zwrotu: '), kwota),
      el('p', null, el('label', null, 'Uwagi wewnętrzne: '), uwagi),
      el('p', { class: 'muted small' }, 'Numer konta do zwrotu: ' + (pre.account ? 'wpisany w Selly (nie pokazujemy go tutaj)' : 'brak')),
      msg,
      el('p', { class: 'muted small' }, 'E-mail, etykieta adresowa i formularz zwrotu NIE są wysyłane do klienta.')),
    onConfirm: async ({ close, fail }) => {
      const ch = changes();
      if (ch.kwota_zwrotu != null && !/^\d{1,7}([.,]\d{1,2})?$/.test(ch.kwota_zwrotu)) return fail('Kwota zwrotu: np. 129.99');
      if (Object.keys(ch).some(k => /^produkt_ilosc/.test(k) && !/^\d{1,5}$/.test(ch[k]))) return fail('Ilość: liczba całkowita 0–99999.');
      try { out = await api('returns:create', { ...params, changes: ch, opId }); close(); }
      catch (e) { fail((e && e.message) || 'Utworzenie zwrotu nie powiodło się.'); }
    } });
  if (!ok || !out) return null;
  flash('', out.verified ? 'Zwrot utworzony w Selly i sprawdzony' + (out.returnId ? ' (nr ' + out.returnId + ')' : '') : 'Selly przyjęło zwrot, ale panel nie potwierdził go — sprawdź listę zwrotów');
  if (out.returnId) location.hash = '#/zwroty-obsluga/' + encodeURIComponent(out.returnId);
  return out;
}
