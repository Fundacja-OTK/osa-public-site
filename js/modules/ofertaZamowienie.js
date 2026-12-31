// „Utwórz zamówienie” z oferty (#/zamowienia/nowe?oferta=<nr>): czyta kartę oferty z Selly, dopasowuje produkty i oddaje pozycje do formularza
// zamowienieNowe.js. Tylko odczyt: nic nie zapisuje ani w ofercie, ani w zamówieniach.
import { el, money } from '../core/ui.js?v=56c844f7';
import { api } from '../core/client.js?v=56c844f7';
import { sellyCall } from './sellyNative.js?v=56c844f7';
import { sellyUrl } from './_placeholder.js?v=56c844f7';
import { r2, discounted, num } from './zamowienieNoweLogika.js?v=56c844f7';
import { offerLines, matchProduct, vatId, searchWords } from './ofertaZamowienieLogika.js?v=56c844f7';

const MAX = 60, AT_ONCE = 4;   // pozycji z jednej oferty / wyszukiwań produktów naraz (kopia panelu, bez zapytań do Selly)
export const offerId = q => { const v = (q && q.get('oferta')) || ''; return /^\d{1,12}$/.test(v) ? v : ''; };

/** → { id, status, lines: [{ …offerLines, product, vatId }], over } ; rzuca Error z czytelnym powodem. */
export async function loadOffer(id, meta) {
  const r = await sellyCall({ op: 'read', screen: 'oferty', view: 'record', id });
  if (!r.ok) throw new Error(r.error || 'Selly nie pokazało oferty');
  if (!r.data.fields.some(f => f.name === 'status_id')) throw new Error('Selly nie pokazało formularza tej oferty.');   // np. nie ma oferty o tym numerze
  const all = offerLines(r.data), lines = all.slice(0, MAX), st = r.data.fields.find(f => f.name === 'status_id'), cur = st && (st.options || []).find(o => o.selected);
  let i = 0;
  const work = async () => {
    while (i < lines.length) {
      const l = lines[i++], q = l.productId || searchWords(l.name);
      if (!q) continue;
      try { l.product = matchProduct(l, ((await api('products:list', { q, pageSize: 50 })) || {}).rows || []); } catch (e) { l.failed = true; }
      l.vatId = vatId(l.vat, meta.vat);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return { id, status: cur ? cur.text : '', lines, over: all.length - lines.length };
}

const card = (...kids) => el('section', { class: 'card', id: 'onOffer', role: 'status', tabindex: '-1' }, ...kids);
const link = id => el('a', { href: sellyUrl('', '?a=offersAdm.view&id=' + encodeURIComponent(id)), target: '_blank', rel: 'noopener', class: 'btn-secondary', title: 'Otwiera tę ofertę w Selly, w nowej karcie' }, 'Oferta w Selly ↗');
const zl = v => money(v) + ' zł';

export const offerError = (id, e, retry) => card(el('p', { class: 'notice error' }, 'Nie wczytano oferty nr ' + id + ': ' + ((e && e.message) || 'błąd')),
  el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', id: 'onOfferRetry', onclick: retry }, 'Spróbuj ponownie'), link(id)));

/** Podsumowanie nad formularzem: co przeszło z oferty, a co trzeba uzupełnić ręcznie. */
export function offerNote(o) {
  const ok = o.lines.filter(l => l.product), noPrice = ok.filter(l => l.why), gone = o.lines.filter(l => !l.product);
  const sum = r2(ok.reduce((s, l) => s + (l.why ? 0 : r2(discounted(l.price, l.disc) * (num(l.qty) || 0))), 0)), values = ok.filter(l => !l.why), offer = r2(values.reduce((s, l) => s + l.value, 0));
  const desc = l => (l.name || 'pozycja ' + l.n) + ', ilość ' + (l.qty || '?') + (l.raw ? ', cena w ofercie ' + l.raw : '');
  const vatLost = ok.filter(l => l.vat && !l.vatId);
  return card(el('h3', null, 'Pozycje z oferty nr ' + o.id),
    el('p', null, (o.lines.length ? 'Dodano ' + ok.length + ' z ' + (o.lines.length + o.over) + ' pozycji.' : 'Oferta nie ma pozycji, które panel umie odczytać.') + (o.status ? ' Status oferty: ' + o.status + '.' : '') + ' Wybierz klienta, dostawę i płatność. Zamówienie powstanie dopiero po Twoim potwierdzeniu.'),
    gone.length ? el('div', { class: 'notice warn', id: 'onOfferGone' }, el('p', null, 'Dodaj ręcznie. Panel nie znalazł jednego pasującego produktu:'), el('ul', null, gone.map(l => el('li', null, desc(l) + (l.failed ? ' (błąd wyszukiwania)' : ''))))) : null,
    o.over > 0 ? el('p', { class: 'notice warn' }, 'Panel wczytał pierwsze ' + MAX + ' pozycji. Pozostałe (' + o.over + ') dodaj ręcznie.') : null,
    noPrice.length ? el('div', { class: 'notice warn', id: 'onOfferNoPrice' }, el('p', null, 'Wpisz cenę ręcznie:'), el('ul', null, noPrice.map(l => el('li', null, desc(l) + ' (' + l.why + ')')))) : null,
    vatLost.length ? el('p', { class: 'notice warn' }, 'Sprawdź VAT. Te pozycje mają stawkę domyślną produktu: ' + vatLost.map(l => (l.name || l.n) + ' (w ofercie ' + l.vat + ')').join(', ') + '.') : null,
    values.length && Math.abs(sum - offer) >= 0.005 ? el('p', { class: 'notice warn', id: 'onOfferDiff' }, 'Po zaokrągleniu cen do groszy suma pozycji to ' + zl(sum) + ', a w ofercie ' + zl(offer) + '.') : null,
    el('p', { class: 'muted small' }, 'Panel nie sprawdza, czy z tej oferty powstało już zamówienie.'), el('div', { class: 'ord-actions' }, link(o.id)));
}
