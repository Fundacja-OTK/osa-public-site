// Karta zamówienia z edycją (moduł Zamówienia) — nagłówek „w jednym spojrzeniu”, „Następny krok”, „Więcej ▾”, uwagi, zamówienia rozdzielone, historia zdarzeń, układ sekcji.
// Pozycje i sumy: zamowieniaKartaPozycje.js; dostawa, płatność, adresy, faktury i wspólne pola formularza: zamowieniaKartaDostawa.js; pola z formularza Selly: zamowieniaKartaSelly.js.
// Backend: orders:update / orders:updateItem / orders:addItem / orders:invoices / orders:invoiceUpdate / orders:get, products:list (wyszukiwarka produktów).
import { gateWrite, el, flash, money, store, copyToClipboard, toggleSwitch, plural, loadingBox } from '../core/ui.js?v=56c844f7';
import { photoSrc } from '../core/photo.js?v=56c844f7';
import { neighborRecord } from '../core/shortcuts.js?v=56c844f7';
import { payState, orderSteps } from '../lib/payState.js?v=56c844f7';
import { PN } from '../lib/paymentNote.js?v=56c844f7';
import { deliveryTag, paymentTag } from '../lib/orderCells.js?v=56c844f7';
import { askConfirm } from '../core/confirm.js?v=56c844f7';
import { api, ctx, canWriteSection } from '../core/client.js?v=56c844f7';
import { orderTotals, itemsCard, totalsCard } from './zamowieniaKartaPozycje.js?v=56c844f7';
import { sellyFieldsCard, gw, EDIT_KEY, num, dayOf, previewBox, section, invoicesCard, sellyOnlyCard, clean, addrParts, copyBtn, shipQueueHref, TWO_STEP, openShipDrawer, carrierKnown, contactSection, shipSection, invoiceSection, deliverySection } from './zamowieniaKartaDostawa.js?v=56c844f7';

/** Sekcja „Meta (Selly)”: <details> zwinięte; treść (zamowieniaMeta.js) i zapytanie do Selly dopiero po pierwszym rozwinięciu. */
function orderMetaCard(C) {
  const body = el('div', { class: 'kf-fold-body', id: 'ordMetaBody' });
  const msg = el('p', { class: 'muted small' }, 'Wpisy klucz–wartość, które Selly przechowuje przy zamówieniu (np. ustawiane przez automatyzacje). W panelu Selly ich nie widać. Tylko podgląd.');
  const d = el('details', { class: 'card ord-selly-meta', id: 'ordSellyMeta' },
    el('summary', { class: 'tip', title: 'Dane klucz–wartość zapisane przy zamówieniu w Selly (automatyzacje, integracje). Pobierane z Selly dopiero po rozwinięciu — 1 zapytanie.' }, 'Meta (Selly) ▾'),
    msg, body);
  let done = false;
  d.addEventListener('toggle', () => {
    if (!d.open || done) return;
    done = true;
    body.replaceChildren(loadingBox('Pobieram meta z Selly…'));
    import('./zamowieniaMeta.js?v=56c844f7').then(m => m.fillOrderMeta(C, body), () => {
      done = false;
      body.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, 'Nie udało się wczytać tej sekcji — zwiń ją i rozwiń ponownie albo odśwież stronę.'));
    });
  });
  return d;
}
// dotychczasowe eksporty karty (zamowienia.js, zamowieniaFakturyKit.js) — bez zmian adresów importu
export { productPicker, orderTotals } from './zamowieniaKartaPozycje.js?v=56c844f7';
export { previewBox, addrParts, invoiceSameAsShip, addrText, shipQueueHref, carrierKnown } from './zamowieniaKartaDostawa.js?v=56c844f7';

// ─── Nagłówek karty: najważniejsze w jednym spojrzeniu, oznaczenia, „Następny krok”, „Więcej ▾”, sąsiednie zamówienia ─────────

/** „dzisiaj” / „wczoraj” / „N dni temu” z daty zamówienia (dni kalendarzowe przeglądarki); nieznana albo przyszła data → ''. */
export function daysAgo(date, now) {
  const d = new Date(String(date || '').slice(0, 10) + 'T00:00:00'), n = now ? new Date(now) : new Date();
  if (isNaN(d)) return '';
  const k = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - d) / 864e5);
  return k < 0 ? '' : k === 0 ? 'dzisiaj' : k === 1 ? 'wczoraj' : k + ' ' + plural(k, 'dzień', 'dni', 'dni') + ' temu';
}
/** ‹ Poprzednie / Następne › — sąsiednie zamówienia listy, z której otwarto kartę (kolejność i filtry listy; te same adresy co skróty [ i ]). Bez listy → null. */
export function neighborLinks(id) {
  const cur = '#/zamowienia/' + encodeURIComponent(id), hrefs = [neighborRecord(cur, -1), neighborRecord(cur, 1)];
  if (!hrefs[0] && !hrefs[1]) return null;
  const mk = (h, label, nid, kbd, what, edge) => (h
    ? el('a', { href: h, class: 'btn-secondary ord-nb', id: nid, 'data-kbd': kbd, title: what + ' zamówienie z listy (w kolejności i z filtrami listy, z której otwarto kartę)' }, label)
    : el('span', { class: 'btn-secondary ord-nb is-off', id: nid, 'aria-disabled': 'true', title: 'To ' + edge + ' zamówienie na tej stronie listy' }, label));
  return el('span', { class: 'ord-nbs', role: 'group', 'aria-label': 'Sąsiednie zamówienia z listy' },
    mk(hrefs[0], '‹ Poprzednie', 'ordPrevRec', '[', 'Poprzednie', 'pierwsze'), mk(hrefs[1], 'Następne ›', 'ordNextRec', ']', 'Następne', 'ostatnie'));
}

/** Menu „Więcej ▾” w pasku karty: rzadsze działania (linki zostają linkami — Ctrl+klik, nowa karta) i narzędzie administratora. */
function cardMenu(C, card) {
  const item = (tag, attrs, label, desc) => el(tag, { class: 'menu-item', role: 'menuitem', ...attrs }, label, desc ? el('span', { class: 'menu-desc' }, desc) : null);
  const admin = !!(ctx.boot && ctx.boot.isAdmin), safe = /^https:\/\//.test(String(C.sellyUrl || ''));
  const afterSale = el('div', { id: 'ordAfterSale', role: 'presentation' });
  const pop = el('div', { class: 'menu-pop', role: 'menu', 'aria-label': 'Więcej działań' },
    item('a', { href: '#/zamowienia/kompletacja?ids=' + encodeURIComponent(C.id), id: 'ordPickOne', title: 'Wydruk do magazynu: produkty do zebrania z półek i kartka pakowania tego zamówienia' }, 'Lista kompletacyjna', 'wydruk do magazynu'),
    safe ? item('a', { href: C.sellyUrl, target: '_blank', rel: 'noopener', id: 'ordSellyOpen', title: 'Otwiera to zamówienie w panelu administracyjnym Selly (nowa karta)' }, 'Otwórz w panelu Selly ↗') : null,
    item('button', { type: 'button', id: 'ordLayoutBtn', title: 'Zmień kolejność sekcji karty (przeciąganie albo strzałki), zwiń te, których nie potrzebujesz, albo włącz otwieranie sekcji od razu do edycji — zapamiętane w tej przeglądarce',
      onclick: () => card.layout && card.layout() }, 'Dostosuj kartę…', 'kolejność i zwijanie sekcji, tryb edycji'),
    afterSale,   // zgłoś reklamację / zwrot, wydruki — zamowieniaKartaAkcje.js, ładowany przy pierwszym otwarciu menu (budżet plików karty — tests/e2e/perf)
    // administrator: budowa formularza przesyłki przewoźnika bez API (Przesyłki → „Sprawdź budowę formularza (Selly)”) — dostępna z każdego zamówienia
    admin ? el('div', { class: 'menu-head tip', role: 'presentation', title: 'Tylko administrator: otwiera formularz „Utwórz przesyłkę” przewoźnika z Selly dla tego zamówienia i pokazuje samą budowę (bez zapisu w Selly)' }, 'Sprawdź budowę formularza (Selly)') : null,
    admin ? el('div', { id: 'ordShipInspect' }, [['furgonetka', 'Furgonetka.pl'], ['poczta', 'Poczta Polska']].map(([k, n]) =>   // Suus nieużywany — schowany
      item('a', { href: '#/przesylki/' + k + '?scope=all&inspect=' + encodeURIComponent(C.id), title: 'Budowa formularza ' + n + ' dla tego zamówienia' }, n))) : null);
  const sum = el('summary', { class: 'btn-secondary', id: 'ordMoreBtn', 'aria-haspopup': 'menu', title: 'Rzadziej używane: lista kompletacyjna, panel Selly, dostosowanie karty, zgłoszenie reklamacji lub zwrotu, wydruki' }, 'Więcej ', el('span', { class: 'caret', 'aria-hidden': 'true' }, '▾'));
  const det = el('details', { class: 'menu ord-more', id: 'ordMore' }, sum, pop);
  const close = focus => { det.open = false; if (focus) sum.focus(); };
  const onDoc = ev => { if (!det.isConnected || !det.contains(ev.target)) close(false); };
  det.addEventListener('toggle', () => { if (det.open) document.addEventListener('mousedown', onDoc, true); else document.removeEventListener('mousedown', onDoc, true); });
  det.addEventListener('toggle', () => { if (det.open && !afterSale.dataset.on) { afterSale.dataset.on = '1'; import('./zamowieniaKartaAkcje.js?v=56c844f7').then(m => m.printDocs().then(docs => afterSale.replaceChildren(...m.afterSaleItems(C, item, docs)))).catch(() => { afterSale.dataset.on = ''; }); } });
  pop.addEventListener('click', ev => { if (ev.target.closest('.menu-item')) close(false); });
  det.addEventListener('keydown', ev => {
    if (!det.open) return;
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(true); return; }
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    const l = [...pop.querySelectorAll('.menu-item:not(:disabled)')], i = l.indexOf(document.activeElement);
    ev.preventDefault(); l[(i + (ev.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length].focus();
  });
  return det;
}

/** Przewija do sekcji karty (rozwija, jeśli zwinięta). */
function jumpTo(key) {
  const t = document.querySelector('#ordTiles .ord-tile[data-tile="' + key + '"]');
  if (!t) return null;
  if (t.classList.contains('folded')) { const b = t.querySelector('.ord-fold'); if (b) b.click(); }
  try { t.scrollIntoView({ block: 'start' }); } catch (e) { /* bez przewijania */ }
  return t;
}

/**
 * Nagłówek: oznaczenia (uwaga wewnętrzna, komentarz klienta, SpeedMail, przedsprzedaż), cztery fakty (status, wartość i płatność, dostawa, klient)
 * i pasek „Następny krok” (lib/payState.js → orderSteps): etapy płatność → przesyłka → dokument oraz JEDNA akcja główna; pozostałe drugorzędne.
 * Jest „sekcją” karty (C.secs) — po każdym zapisie odświeża się razem z resztą.
 */
function heroCard(C) {
  const marks = el('div', { class: 'ord-marks', id: 'ordMarks' });
  const pay = el('div', { class: 'ord-fact', id: 'ordFactPay' }), ship = el('div', { class: 'ord-fact', id: 'ordFactShip' }), client = el('div', { class: 'ord-fact', id: 'ordFactClient' });
  const host = el('div', { class: 'ord-facts', id: 'ordFacts' },
    el('div', { class: 'ord-fact ord-detail-status', id: 'ordFactStatus' }, el('div', { class: 'ord-eyebrow' }, 'Status'), el('div', { class: 'ord-fact-row' }, C.status.nodes || C.status.name)), pay, ship, client);
  const next = el('div', { class: 'ord-next', id: 'ordStepBar', role: 'region', 'aria-label': 'Następny krok w obsłudze zamówienia' });
  // Telefon: gdy pasek „Następny krok” zniknie z ekranu przy przewijaniu, akcja główna zostaje przyklejona u dołu (jeden przycisk — to samo działanie)
  const dock = el('div', { class: 'ord-dock', id: 'ordDock', role: 'region', 'aria-label': 'Następny krok' });
  if (typeof IntersectionObserver === 'function') new IntersectionObserver(es => { for (const e of es) dock.classList.toggle('show', !e.isIntersecting); }).observe(next);
  let preview = false;
  const mark = (id, cls, text, tip) => el('span', { class: 'ord-mark ' + cls, id, title: tip }, text);

  function renderMarks() {
    const o = C.o, pre = !!(C.exact && C.exact.presale);
    marks.replaceChildren(...[
      o.order_attention ? mark('ordMarkAttn', cmClass('internal'), 'Uwaga wewnętrzna', 'Zamówienie ma uwagę wewnętrzną (klient jej nie widzi) — treść w sekcji „Uwagi”') : null,
      o.client_comment ? mark('ordMarkComment', cmClass('client'), 'Komentarz klienta', 'Klient dopisał komentarz przy składaniu zamówienia — treść w sekcji „Uwagi”') : null,
      /speedmail/i.test(C.status.name) ? el('a', { class: 'ord-mark sm', id: 'ordMarkSm', href: '#/speedmail', title: 'Status „' + C.status.name + '” — zamówienie przekazane do SpeedMail (magazyn zewnętrzny). Otwiera Wysyłkę SpeedMail.' }, 'SpeedMail') : null,
      pre ? mark('ordMarkPre', 'pre', 'Przedsprzedaż', 'Zamówienie ma produkt oznaczony jako przedsprzedaż w ustawieniach SpeedMail — towar może być wysyłany później niż zwykle') : null,
    ].filter(Boolean));
    marks.hidden = !marks.firstChild;
  }

  function renderFacts() {
    const o = C.o, t = orderTotals(o), ps = payState(t.paid, t.total);
    const pn = ps.state === 'unpaid' || ps.state === 'partial' ? PN.detectOne(o.client_comment, 'komentarz klienta') : null;   // „po 1 stycznia” z komentarza klienta
    pay.replaceChildren(el('div', { class: 'ord-eyebrow' }, 'Wartość i płatność'),
      el('div', { class: 'ord-fact-row' },
        el('strong', { class: 'ord-fact-big tip', id: 'ordHeroTotal', title: 'Wartość zamówienia: pozycje + dostawa + koszt płatności − rabat (rozbicie w sekcji „Podsumowanie płatności”)' }, money(t.total) + ' zł'),
        t.total > 0 || t.paid > 0 ? el('span', { class: 'ord-ico ' + ps.cls, id: 'ordHeroPay', title: ps.tip }, ps.label) : null,
        pn ? el('span', { class: 'ord-ico info ord-paynote tip', id: 'ordHeroPayNote', title: pn.tip }, pn.label) : null),
      paymentTag(o.payment_name) || el('div', { class: 'muted small' }, 'Nie wybrano sposobu płatności'));
    const trk = clean(o.tracking_code), pt = clean(o.inpost_parcel_locker) || clean(o.poczta_polska_pickup_point), due = dayOf(o.required_completion_date);
    ship.replaceChildren(el('div', { class: 'ord-eyebrow' }, 'Dostawa'),
      deliveryTag(o.delivery_name, o.delivery_price) || el('div', { class: 'muted small' }, 'Nie wybrano sposobu dostawy'),
      trk ? el('div', { class: 'ord-cval small' }, el('span', { class: 'muted' }, 'Nr przesyłki'), el('span', { class: 'ord-code', id: 'ordHeroTracking' }, trk), copyBtn(trk, 'numer przesyłki', 'ordHeroTrackingCopy')) : null,
      pt ? el('div', { class: 'small tip', title: 'Klient wybrał odbiór w punkcie — przesyłka trafia tam, nie pod adres wysyłki' }, el('span', { class: 'muted' }, 'Punkt odbioru '), el('span', { class: 'ord-code' }, pt)) : null,
      due ? el('div', { class: 'small tip', title: 'Wymagana data realizacji zamówienia' }, 'Realizacja do ' + due) : null);
    const s = addrParts(o, 'ship'), i = addrParts(o, 'invoice'), name = s.name || i.name || s.company || i.company, co = s.name || i.name ? (s.company || i.company) : '';
    const mail = clean(o.email), tel = clean(o.phone), telHref = tel.replace(/[^\d+]/g, ''), cid = C.row && C.row.clientId;
    client.replaceChildren(el('div', { class: 'ord-eyebrow' }, 'Klient'),
      name ? el('div', { class: 'ord-fact-name' }, cid ? el('a', { href: '#/klienci/' + encodeURIComponent(cid), id: 'ordHeroClient', title: 'Otwiera kartę klienta przypisanego do zamówienia' }, name) : name) : el('div', { class: 'muted small' }, 'Brak danych klienta'),
      co || s.city || i.city ? el('div', { class: 'small muted' }, [co, s.city || i.city].filter(Boolean).join(' · ')) : null,
      mail || tel ? el('div', { class: 'small ord-fact-contact' }, mail ? el('a', { href: 'mailto:' + mail, title: 'Napisz e-mail: ' + mail }, mail) : null,
        tel && telHref ? el('a', { href: 'tel:' + telHref, title: 'Zadzwoń: ' + tel }, tel) : tel || null) : null);
  }

  function renderNext() {
    if (preview) return;
    const o = C.o, t = orderTotals(o), r = orderSteps(o, { total: t.total, paid: t.paid, tone: C.status.tone, statusName: C.status.name, inv: C.inv });
    const state = k => r.steps.find(x => x.key === k).state, cancelled = r.closed === 'cancelled';
    const SIGN = { done: '✓', todo: '●', wait: '…', na: '–' };
    const steps = el('ol', { class: 'ord-steps', id: 'ordSteps', 'aria-label': 'Etapy obsługi zamówienia' }, r.steps.map(x =>
      el('li', { class: 'ord-step ' + x.state + ((x.key === 'doc' ? 'invoice' : x.key) === r.next ? ' now' : ''), 'data-step': x.key, 'data-state': x.state, title: x.tip },
        el('span', { class: 'ord-step-i', 'aria-hidden': 'true' }, SIGN[x.state]), el('span', { class: 'ord-step-l' }, x.label + ': '), el('span', { class: 'ord-step-t' }, x.text))));
    const kind = k => (r.next === k ? 'primary' : 'secondary');
    const make = {
      pay: () => gw(el('button', { type: 'button', class: kind('pay'), id: 'ordMarkPaid', title: 'Ustawia kwotę zapłaconą = wartość zamówienia (' + money(t.total) + ' zł); przed zapisem pokażemy podgląd', onclick: () => {
        preview = true; next.classList.add('pv'); dock.replaceChildren();
        next.replaceChildren(previewBox('paid', [['Zapłacono', money(t.paid) + ' zł', money(t.total) + ' zł']], {
          onBack: () => { preview = false; renderNext(); const b = next.querySelector('#ordMarkPaid'); if (b) b.focus({ preventScroll: true }); },
          onConfirm: async () => {
            // kwota z ekranu idzie z zapisem: gdy ktoś wpisał w międzyczasie inną, serwer odmawia i mówi, ile jest teraz (kwotę potwierdza ten podgląd)
            try { await api('orders:update', { id: C.id, fields: { paid_price: t.total }, quick: true, expect: { paid_price: C.o.paid_price == null ? null : C.o.paid_price }, confirmRisk: ['paid_price:money'] }); } catch (e) {
              if (!e || !e.detail || e.detail.kind !== 'changed') throw e;
              preview = false; flash('', e.message, 'error');
              try { await C.refresh(true); } catch (x) { /* komunikat już widać; kartę odświeży ponowne otwarcie */ }
              renderNext(); return;
            }
            flash('', 'Oznaczono jako opłacone: ' + money(t.total) + ' zł'); preview = false;
            try { await C.refresh(); } catch (e) { /* zapis się udał; dane odświeży ponowne otwarcie karty */ }
            renderNext();
          },
        }));
      } }, 'Oznacz jako opłacone (' + money(t.total) + ' zł)')),
      ship: () => {
        const known = carrierKnown(C.exact), cn = C.exact && C.exact.carrier ? C.exact.carrier.name : '', ck = known ? C.exact.carrier.key : '';
        // Furgonetka z prawem zmian w Przesyłkach: okno w karcie (wycena → oferta → jedno potwierdzenie z kosztem); bez prawa — link do kolejki (podgląd)
        if (known && Object.hasOwn(TWO_STEP, ck) && canWriteSection('przesylki')) {
          const b = el('button', { type: 'button', class: r.next === 'ship' ? 'primary' : 'secondary', id: 'ordShipGo', 'data-carrier': ck,
            title: 'Utworzy przesyłkę ' + cn + ' bez wychodzenia z karty: formularz z Selly, wycena (nic nie kosztuje), wybór oferty i jedno potwierdzenie z ceną (utworzenie jest płatne)',
            onclick: () => openShipDrawer(C, b) }, 'Utwórz list przewozowy…');
          return b;
        }
        const go = el('a', { href: shipQueueHref(o, C.exact), class: r.next === 'ship' ? 'btn-primary' : 'btn-secondary', id: 'ordShipGo',
          title: known ? 'Otwiera Przesyłki: kolejkę przewoźnika przypisanego do sposobu dostawy „' + cn + '” z tym zamówieniem i oknem tworzenia listu przewozowego (najpierw podsumowanie do potwierdzenia)' : 'Otwiera Przesyłki — przewoźnik nie jest przypisany do tego sposobu dostawy' }, 'Utwórz list przewozowy →');
        return known === false ? el('span', { class: 'ord-ship' }, go, el('a', { href: '#/przesylki', class: 'muted small', id: 'ordShipUnset', title: 'Sposób dostawy tego zamówienia nie ma przypisanego przewoźnika — przypisania ustawia się w Przesyłkach' }, 'przewoźnik nieprzypisany — ustaw w Przesyłkach')) : go;
      },
      invoice: () => gateWrite(el('button', { type: 'button', class: kind('invoice'), id: 'ordNextInvoice', title: 'Przechodzi do sekcji „Faktury i paragon” i otwiera podgląd faktury VAT przygotowanej przez Selly (wystawienie dopiero po potwierdzeniu)',
        onclick: () => { jumpTo('invoices'); const b = document.getElementById('ordInvIssue'); if (b && !b.disabled) b.click(); } }, 'Wystaw fakturę…'), 'faktury'),
    };
    const want = { pay: Math.abs(t.diff) >= 0.005, ship: !cancelled && state('ship') === 'todo', invoice: !cancelled && state('doc') === 'todo' };
    // drugorzędne najpierw, akcja główna (następny krok) ostatnia — po prawej
    const acts = ['pay', 'ship', 'invoice'].filter(k => want[k]).sort((a, b) => (a === r.next) - (b === r.next)).map(k => make[k]());
    const say = cancelled ? 'Zamówienie anulowane — nic więcej do zrobienia.' : r.closed === 'done' ? 'Zamówienie zrealizowane.'
      : r.next === 'pay' ? 'Następny krok: płatność' : r.next === 'ship' ? 'Następny krok: przesyłka' : r.next === 'invoice' ? 'Następny krok: faktura' : 'Żaden etap nie czeka teraz na Ciebie.';
    next.classList.remove('pv');
    next.classList.toggle('has-next', !!r.next);
    next.replaceChildren(el('div', { class: 'ord-next-info' }, el('div', { class: 'ord-next-say', id: 'ordNextSay', 'data-next': r.next || r.closed || 'none' }, say), steps),
      acts.length ? el('div', { class: 'ord-next-acts' }, acts) : null);
    // przyklejony odpowiednik akcji głównej (telefon): link zostaje linkiem, przycisk wywołuje ten sam przycisk paska (ten sam podgląd / uprawnienia)
    const main = r.next ? acts[acts.length - 1] : null;
    const real = main && (main.matches('button, a') ? main : main.querySelector('button, a'));
    dock.replaceChildren(...(!real ? [] : [real.tagName === 'A'
      ? el('a', { href: real.getAttribute('href'), class: 'btn-primary', id: 'ordDockGo', title: real.title }, real.textContent)
      : gateWrite(el('button', { type: 'button', class: 'primary', id: 'ordDockGo', title: real.title, onclick: () => { try { next.scrollIntoView({ block: 'center' }); } catch (e) { /* bez przewijania */ } real.click(); } }, real.textContent), r.next === 'invoice' ? 'faktury' : r.next === 'ship' ? 'przesylki' : 'zamowienia')]));
  }
  const render = () => { renderMarks(); renderFacts(); renderNext(); };
  C.onInv.push(renderNext);
  C.onRow.push(renderFacts);
  render();
  return { host, marks, next, dock, render, dirty: () => false, setEditing: () => {} };
}

/** deps: { id, order, meta, adminUrl, sellyUrl, status: { name, tone, nodes }, row: Promise<wiersz listy | null>, onSaved() } → { sections: węzły kart, dirty(), refresh(), toggle, secs } */
export function buildOrderCard(deps) {
  const C = { id: String(deps.id), o: deps.order, meta: deps.meta, sellyUrl: deps.sellyUrl, editDefault: !!store(EDIT_KEY), secs: [], onStatus: null, split: null, onSplit: [],
    status: deps.status || { name: '', tone: 'neutral', nodes: null }, exact: deps.exact || null, inv: null, onInv: [], row: null, photos: new Map(), onRow: [] };
  // wiersz listy zamówień (kopia panelu): identyfikator klienta do linku w nagłówku i zdjęcia pozycji — bez dodatkowych zapytań (ten sam wiersz co sekcja „Orszak”)
  if (deps.row) deps.row.then(r => {
    if (!r) return;
    C.row = r;
    try { for (const x of JSON.parse(r.itemsJson || '[]')) { const u = photoSrc(x.ph, deps.adminUrl); if (x.p != null && u) C.photos.set(String(x.p), u); } } catch (e) { /* starszy backend: bez zdjęć */ }
    for (const f of C.onRow) { try { f(); } catch (e) { /* jeden fragment nie psuje reszty */ } }
  }, () => {});
  C.dirty = () => C.secs.some(s => s.dirty());
  /** fresh: sprawdzenie po zapisie bez potwierdzenia — zamówienie na pewno wprost z Selly (inaczej wyjątek). */
  C.refresh = async fresh => {
    const r = await api('orders:get', { id: C.id, events: false, ...(fresh ? { fresh: true } : {}) });
    if (fresh && r && r.liveError) throw new Error(r.liveError);
    if (r && r.order) C.o = r.order;
    if (r && r.exact) C.exact = r.exact;
    for (const s of C.secs) { if (!s.dirty()) s.render(); }
    if (deps.onSaved) deps.onSaved(C.o);
  };
  const mk = f => { const s = f(C); C.secs.push(s); return s; };

  const notes = mk(c => section(c, {
    id: 'notes', title: 'Uwagi', sub: 'Uwagi do zamówienia (wewnętrzne) i komentarz klienta', attention: true, isEmpty: o => !o.order_attention && !o.client_comment,
    fields: [{ k: 'order_attention', label: 'Uwagi do zamówienia (wewnętrzne)', type: 'textarea', wide: true, cls: 'ord-attn-in', tip: 'Wewnętrzna uwaga dla obsługi — klient jej nie widzi' },
      { k: 'client_comment', label: 'Komentarz klienta', type: 'textarea', wide: true, tip: 'Komentarz wpisany przez klienta przy składaniu zamówienia' }],
    view: o => el('div', null,
      o.order_attention ? el('div', { class: 'notice ' + cmClass('internal'), id: 'ordAttention', title: 'Uwagi wewnętrzne — klient ich nie widzi' }, el('strong', null, 'Uwagi do zamówienia: '), o.order_attention) : null,
      o.client_comment ? el('div', { class: 'notice ' + cmClass('client'), id: 'ordClientComment', title: 'Komentarz wpisany przez klienta przy składaniu zamówienia' }, el('strong', null, 'Komentarz klienta: '), o.client_comment) : null,
      !o.order_attention && !o.client_comment ? el('p', { class: 'muted' }, 'Brak uwag i komentarza klienta.') : null),
  }));
  const contact = mk(contactSection);
  const ship = mk(shipSection);
  const inv = mk(invoiceSection);

  const delivery = mk(deliverySection);
  const items = mk(itemsCard);
  const totals = mk(totalsCard);
  const prevRefresh = C.refresh;
  C.refresh = async fresh => { await prevRefresh(fresh); totals.render(); };
  const invoices = invoicesCard(C);

  // przełącznik „Domyślnie w trybie edycji”
  const toggle = toggleSwitch({ id: 'ordEditDefault', label: 'Domyślnie w trybie edycji', checked: C.editDefault,
    tip: 'Po włączeniu wszystkie sekcje karty zamówienia od razu otwierają się do edycji (zapamiętane w tej przeglądarce). Domyślnie widzisz podgląd z przyciskami „Edytuj”.',
    onChange: async on => {
      if (C.dirty() && !await askConfirm('W karcie są niezapisane zmiany — przełączenie trybu je odrzuci. Kontynuować?', { title: 'Niezapisane zmiany', confirmLabel: 'Kontynuuj' })) { toggle.input.checked = !on; return; }
      C.editDefault = on; store(EDIT_KEY, C.editDefault);
      for (const s of C.secs) s.setEditing && s.setEditing(C.editDefault);
    } });
  const sellyFields = sellyFieldsCard(C);   // opiekun, data sprzedaży, paczka… — formularz Selly (API ich nie zapisuje)
  const splitHost = el('div', { id: 'ordSplit', class: 'ord-split' });
  C.onSplit.push(() => splitHost.replaceChildren(...splitLinks(C)));
  loadSplit(C);
  const checksHost = el('div', { id: 'ordChecks', class: 'ord-checks' });
  loadChecks(C, checksHost);
  const refreshChecks = C.refresh;
  C.refresh = async fresh => { await refreshChecks(fresh); loadChecks(C, checksHost); };
  const hero = mk(heroCard);
  const card = { C, toggle, notes: notes.host, grid: [contact.host, ship.host, inv.host, delivery.host], items: items.host, totals: totals.host, invoices: invoices.host,
    sellyFields: sellyFields.host, sellyOnly: sellyOnlyCard(C), sellyMeta: orderMetaCard(C), split: splitHost, checks: checksHost, facts: hero.host, marks: hero.marks, next: hero.next, dock: hero.dock, layout: null };
  card.menu = cardMenu(C, card);
  // Układ karty (kolejność i zwijanie sekcji, numer w nagłówku, historia zdarzeń): po wstawieniu węzłów przez zamowienia.js (ta sama ramka zadania)
  queueMicrotask(() => { try { arrangeDetail(card); } catch (e) { /* karta działa w układzie domyślnym */ } });
  return card;
}

// ─── Kolory komentarzy (różne rodzaje się nie zlewają) ─────────────────────
// Kolory rodzajów z lib/orderCells.js (tokeny --cm-client / --cm-internal / --cm-groups; „Ustawienia listy…” sklepu i użytkownika — applyPrefs w zamowienia.js);
// rodzaje: client (komentarz klienta), internal (uwagi wewnętrzne), groups (notatka grupowa), event (komentarz w historii zdarzeń — własny kolor karty).
export const cmClass = kind => 'ord-cm ord-cm-' + kind;

// ─── Zamówienia rozdzielone: źródło, wydzielone, faktura „** ”, kwota pierwotnego zamówienia ─────────

/** orders:split (kopia panelu, bez zapytań do Selly) → C.split; potem odświeża zależne fragmenty karty. Brak akcji (zapas Apps Script) = karta bez tych informacji. */
export function loadSplit(C) {
  return api('orders:split', { id: C.id }).then(r => {
    C.split = r && (r.parent || (r.children || []).length || r.invoice) ? r : null;
    for (const f of C.onSplit) { try { f(); } catch (e) { /* jeden fragment nie psuje reszty */ } }
  }, () => {});
}
// ─── „Sprawdź przed nadaniem”: ostrzeżenia z kopii panelu (orders:checks — bez zapytań do Selly); tylko informacja, nadania nie blokują ───
/** Wczytuje ostrzeżenia zamówienia do host (pusty = brak ostrzeżeń / zamówienie nadane / starszy backend). */
export function loadChecks(C, host) {
  if (String((C.o && C.o.tracking_code) || '').trim()) { host.replaceChildren(); return Promise.resolve(); }
  return api('orders:checks', { ids: [C.id] }).then(r => renderChecks(C, host, (r && r.warns && r.warns[C.id]) || []), () => host.replaceChildren());
}
function renderChecks(C, host, list) {
  if (!Array.isArray(list) || !list.length) { host.replaceChildren(); return; }
  const act = list.filter(w => !w.skipped), skipped = list.filter(w => w.skipped);
  const res = el('span', { class: 'muted small', role: 'status' });
  const btn = (w, undo) => gateWrite(el('button', { type: 'button', class: 'ghost small-btn ord-check-btn', 'data-code': w.code, 'data-undo': undo ? '1' : null,
    title: undo ? 'Przywraca to ostrzeżenie dla tego zamówienia' : 'Ukrywa to ostrzeżenie tylko dla tego zamówienia (np. klient naprawdę zamówił drugi raz) — znika też znak ⚠ w kolejce Przesyłek',
    onclick: async ev => {
      const b = ev.currentTarget; b.disabled = true;
      try { const r = await api('orders:checkSkip', { orderId: C.id, code: w.code, undo }); renderChecks(C, host, (r && r.warns) || []); }
      catch (e) { res.textContent = 'Nie udało się zapisać: ' + (e.message || 'błąd'); b.disabled = false; }
    } }, undo ? 'Przywróć' : 'Pomiń dla tego zamówienia'), ['zamowienia', 'przesylki']);
  host.replaceChildren(el('div', { class: 'notice ' + (act.length ? 'warn' : ''), id: 'ordChecksBox', role: 'note' },
    el('strong', { class: 'tip', title: 'Panel sprawdza zamówienie z kopii danych (bez zapytań do Selly): dubel, opłacone a pobranie, kod pocztowy, telefon, paczkomat, licencja. To tylko ostrzeżenie — nadania nie blokuje. Sprawdzenia włączasz w Przesyłki → Ustawienia przewoźników.' },
      act.length ? '⚠ Sprawdź przed nadaniem' : 'Sprawdź przed nadaniem — pominięte ostrzeżenia'),
    el('ul', { class: 'ord-checks-list' }, act.map(w => el('li', { 'data-code': w.code }, w.text, ' ', btn(w, false))),
      skipped.map(w => el('li', { class: 'muted', 'data-code': w.code, 'data-skipped': '1' }, el('s', { title: 'Pominięte dla tego zamówienia' }, w.text), ' ', btn(w, true)))), res));
}

export const orderLink = (x, id) => el('a', { href: x.id ? '#/zamowienia/' + encodeURIComponent(x.id) : '#/zamowienia?q=' + encodeURIComponent(x.number), id: id || null,
  title: x.id ? 'Otwiera zamówienie ' + x.number : 'Szuka zamówienia ' + x.number + ' na liście (nie ma go jeszcze w kopii panelu)' }, x.number);

/** „Wydzielone z zamówienia X” / „Wydzielono: Y, Z” (nagłówek karty). */
function splitLinks(C) {
  const s = C.split;
  if (!s) return [];
  const out = [];
  if (s.parent) out.push(el('span', { class: 'ord-split-item', id: 'ordSplitParent' },
    el('span', { class: 'tip', title: 'To zamówienie powstało przez wydzielenie części pozycji z innego zamówienia (informacja z historii zdarzeń Selly)' }, 'Wydzielone z zamówienia'), ' ', orderLink(s.parent, 'ordSplitParentLink')));
  if ((s.children || []).length) out.push(el('span', { class: 'ord-split-item', id: 'ordSplitChildren' },
    el('span', { class: 'tip', title: 'Z tego zamówienia wydzielono inne zamówienia (z historii zdarzeń Selly; panel zna je od otwarcia karty jednego z nich albo tego zamówienia)' }, 'Wydzielono:'), ' ',
    s.children.flatMap((c, i) => (i ? [', ', orderLink(c)] : [orderLink(c)]))));
  return out;
}

// ─── Historia zdarzeń: opisy z HTML z Selly → bezpieczne węzły (bez innerHTML) ─────────

const RICH_TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'br', 'p', 'div', 'span', 'ul', 'ol', 'li', 'small', 'mark', 'code', 'sub', 'sup']);
const RICH_DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'svg', 'math', 'noscript', 'head', 'title', 'form', 'button', 'select', 'textarea', 'img', 'video', 'audio', 'canvas', 'link', 'meta']);
/** HTML (po htmlSanitize) → węzły: tylko proste formatowanie z listy i linki https (nowa karta); reszta znaczników znika (treść zostaje), skrypty i obrazy w całości.
 * sanitize = sanitizeHtml z lib/htmlSanitize.js (usuwa on*, skrypty — parser nie widzi już niczego wykonywalnego); węzły budujemy sami, bez innerHTML. */
export function richNodes(html, sanitize) {
  let doc;
  try { doc = new DOMParser().parseFromString('<body>' + sanitize(String(html == null ? '' : html)) + '</body>', 'text/html'); } catch (e) { return [document.createTextNode(String(html))]; }
  const walk = n => {
    if (n.nodeType === 3) return [document.createTextNode(n.nodeValue)];
    if (n.nodeType !== 1) return [];
    const tag = n.nodeName.toLowerCase(), kids = () => [...n.childNodes].flatMap(walk);
    if (RICH_DROP.has(tag)) return [];
    if (tag === 'a') {
      const href = String(n.getAttribute('href') || '').trim();
      return /^https:\/\/[^\s"'<>]+$/i.test(href) ? [el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, kids())] : kids();
    }
    return RICH_TAGS.has(tag) ? [el(tag, null, tag === 'br' ? null : kids())] : kids();
  };
  return [...doc.body.childNodes].flatMap(walk);
}
const looksHtml = s => { const m = /<\/?[a-z]/i.exec(s); return !!(m && s.indexOf('>', m.index) >= 0) || /&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i.test(s); };   // bez [^>]* — czas liniowy
function enhanceEvents(root) {
  if (!root) return;
  const rich = [];
  for (const li of root.querySelectorAll('.ord-events li')) {
    for (const sp of li.querySelectorAll(':scope > span:not(.muted), :scope > strong')) if (looksHtml(sp.textContent)) rich.push(sp);
    const type = (li.querySelector(':scope > strong') || {}).textContent || '';
    if (/komentarz|notatk|uwag/i.test(type)) { li.classList.add(...cmClass('event').split(' ')); li.title = 'Komentarz w historii zdarzeń'; }
  }
  // moduł czyszczenia HTML ładowany tylko, gdy w historii jest HTML (budżet plików karty — tests/e2e/perf)
  if (rich.length) import('../lib/htmlSanitize.js?v=56c844f7').then(m => { for (const sp of rich) sp.replaceChildren(...richNodes(sp.textContent, m.sanitizeHtml)); }).catch(() => {});
}

// ─── Układ karty: kolejność sekcji (przeciąganie + ↑ ↓), zwijanie, numer w nagłówku ─────────

const LAYOUT_KEY = 'osa-ord-layout';
// [klucz, nazwa, wąska (kafelek obok innych)] — kolejność = układ domyślny
// Hierarchia: uwagi (to, co trzeba wiedzieć przed pracą) → co jest w zamówieniu i ile kosztuje → dokąd i jak jedzie → kto zamawia → dokumenty → kontekst i historia → rzadkie
const TILES = [['notes', 'Uwagi'], ['items', 'Pozycje'], ['totals', 'Podsumowanie płatności'],
  ['delivery', 'Dostawa i płatność', 1], ['ship', 'Adres wysyłki', 1], ['contact', 'Klient i kontakt', 1], ['invoice', 'Dane do faktury', 1],
  ['invoices', 'Faktury i paragon'], ['osa', 'Orszak (z notatki)'], ['events', 'Historia zdarzeń'], ['moves', 'Ruchy magazynowe'],
  ['sellyFields', 'Pola z Selly (opiekun, paczka…)'], ['sellyOnly', 'Czego tu nie zmienisz'], ['sellyMeta', 'Meta (Selly)']];
const DEF_ORDER = TILES.map(t => t[0]);
// Domyślnie zwinięte (do samego nagłówka z licznikiem): długie listy „do wglądu”; użytkownik rozwija jednym kliknięciem i wybór jest zapamiętany
const DEF_FOLDED = ['events', 'moves'];
// Telefon (bez zapisanego układu): sekcje poniżej pozycji zwinięte do nagłówka — karta ma ~3700 px; kwoty zostają w „Podsumowaniu płatności”
const PHONE_FOLDED = ['delivery', 'ship', 'contact', 'invoice', 'invoices', 'osa', 'sellyFields', 'sellyOnly'];
const defFolded = () => (typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches ? DEF_FOLDED.concat(PHONE_FOLDED) : DEF_FOLDED);

/** Zapisana kolejność + sekcje, których w niej brak (nowe), na miejscu z układu domyślnego (za poprzednią obecną). */
export function mergeOrder(saved, present) {
  const out = (Array.isArray(saved) ? saved : []).filter((k, i, a) => present.includes(k) && a.indexOf(k) === i);
  const rank = k => { const i = DEF_ORDER.indexOf(k); return i < 0 ? DEF_ORDER.length + present.indexOf(k) : i; };
  for (const k of present.slice().sort((a, b) => rank(a) - rank(b))) {
    if (out.includes(k)) continue;
    const prev = out.filter(x => rank(x) < rank(k)).sort((a, b) => rank(b) - rank(a))[0];
    out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, k);
  }
  return out;
}

function numberHeader(card, header) {
  const C = card.C, title = header.querySelector('#ordTitle'), num = String(C.o.order_number || C.o.number || '');
  if (!title || !num) return;
  const copy = () => copyToClipboard(num, null, 'Skopiowano: ' + num);
  title.replaceChildren('Zamówienie ',
    el('a', { href: '#/zamowienia/' + encodeURIComponent(C.id), id: 'ordNumber', class: 'ord-num', title: 'Kliknij, aby skopiować numer zamówienia (Ctrl+klik albo środkowy przycisk — otwiera kartę w nowej karcie)',
      onclick: e => { if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; e.preventDefault(); copy(); } }, num),
    el('button', { type: 'button', class: 'ghost small-btn ord-num-copy', id: 'ordNumCopy', title: 'Kopiuj numer zamówienia', 'aria-label': 'Kopiuj numer zamówienia ' + num, onclick: copy }, '⧉'));
}

/** Przenosi sekcje karty (wstawione przez zamowienia.js) do siatki kafelków z zapamiętaną kolejnością i zwinięciem. */
export function arrangeDetail(card) {
  const box = card.notes.parentNode;
  if (!box || box.querySelector('#ordTiles')) return;
  const header = box.firstElementChild;
  if (!header || header === card.notes) return;
  numberHeader(card, header);
  const head = header.querySelector('.card-head');
  if (head) head.after(card.split);
  const known = new Map([[card.notes, 'notes'], [card.grid[0], 'contact'], [card.grid[1], 'ship'], [card.grid[2], 'invoice'], [card.grid[3], 'delivery'], [card.items, 'items'],
    [card.totals, 'totals'], [card.invoices, 'invoices'], [card.sellyFields, 'sellyFields'], [card.sellyOnly, 'sellyOnly'], [card.sellyMeta, 'sellyMeta']]);
  const found = [];
  for (const ch of [...box.children].slice(1)) {
    if (ch === card.next || ch === card.dock) continue;   // pasek „Następny krok” zostaje nad sekcjami, a jego przyklejony odpowiednik (telefon) — pod nimi; to nie kafelki
    if (ch.classList.contains('ord-grid') && card.grid.includes(ch.firstElementChild)) { for (const g of [...ch.children]) found.push([known.get(g) || 'x' + found.length, g]); continue; }
    const h2 = ch.querySelector('h2');
    const k = known.get(ch) || (ch.id === 'ordOsaCard' ? 'osa' : ch.querySelector('#ordMoves') ? 'moves'
      : ch.querySelector('.ord-events') || /Historia zdarzeń/.test(h2 ? h2.textContent : '') ? 'events' : 'x' + found.length);
    found.push([k, ch]);
  }
  const saved = store(LAYOUT_KEY) || {};
  const folded = new Set(Array.isArray(saved.folded) ? saved.folded.filter(k => typeof k === 'string') : defFolded());
  const tiles = new Map();
  const container = el('div', { class: 'ord-tiles', id: 'ordTiles' });
  const save = () => store(LAYOUT_KEY, { v: 1, order: [...container.children].map(t => t.dataset.tile), folded: [...folded].filter(k => tiles.has(k)) });
  const labelOf = k => { const d = TILES.find(t => t[0] === k); return d ? d[1] : 'Sekcja'; };
  const syncButtons = () => {
    const list = [...container.children];
    list.forEach((t, i) => { t.querySelector('.ord-mv-up').disabled = i === 0; t.querySelector('.ord-mv-down').disabled = i === list.length - 1; });
  };
  const move = (k, dir, btn) => {
    const t = tiles.get(k), sib = dir < 0 ? t.previousElementSibling : t.nextElementSibling;
    if (!sib) return;
    if (dir < 0) sib.before(t); else sib.after(t);
    save(); syncButtons();
    const same = t.querySelector(btn.classList.contains('ord-mv-up') ? '.ord-mv-up' : '.ord-mv-down');
    (same.disabled ? t.querySelector(same.classList.contains('ord-mv-up') ? '.ord-mv-down' : '.ord-mv-up') : same).focus();
  };
  const setFold = (k, on) => {
    const t = tiles.get(k);
    if (!t) return;
    if (on) folded.add(k); else folded.delete(k);
    t.classList.toggle('folded', on);
    const b = t.querySelector('.ord-fold');
    if (b) { b.setAttribute('aria-expanded', String(!on)); b.title = (on ? 'Rozwiń' : 'Zwiń') + ' sekcję „' + labelOf(k) + '” (zapamiętane w tej przeglądarce)'; }
  };
  const decorate = t => {
    const k = t.dataset.tile;
    if (t.querySelector(':scope > details')) return;   // sekcje „▾” (pola z Selly, czego nie zmienisz) zwijają się same
    const h = [...t.querySelectorAll('h2')].find(x => !x.closest('.ord-tile-bar'));
    if (!h || h.querySelector('.ord-fold')) return;
    h.prepend(el('button', { type: 'button', class: 'ord-fold', 'data-fold': k, 'aria-expanded': String(!folded.has(k)),
      title: (folded.has(k) ? 'Rozwiń' : 'Zwiń') + ' sekcję „' + labelOf(k) + '” (zapamiętane w tej przeglądarce)', onclick: () => { setFold(k, !folded.has(k)); save(); } }, '▾'));
    // zwinięta sekcja: klik w cały nagłówek ją rozwija (mała strzałka to za mały cel)
    h.addEventListener('click', e => { if (folded.has(k) && !e.target.closest('button, a, input, select')) { setFold(k, false); save(); } });
  };
  for (const [k, node] of found) {
    const def = TILES.find(t => t[0] === k), label = labelOf(k);
    const up = el('button', { type: 'button', class: 'ghost small-btn ord-mv-up', 'aria-label': 'Przenieś sekcję „' + label + '” wyżej', title: 'Przenieś wyżej', onclick: e => move(k, -1, e.currentTarget) }, '↑');
    const down = el('button', { type: 'button', class: 'ghost small-btn ord-mv-down', 'aria-label': 'Przenieś sekcję „' + label + '” niżej', title: 'Przenieś niżej', onclick: e => move(k, 1, e.currentTarget) }, '↓');
    const bar = el('div', { class: 'ord-tile-bar', draggable: 'true', title: 'Przeciągnij, aby przenieść sekcję „' + label + '” (albo użyj strzałek ↑ ↓)' },
      el('span', { class: 'ord-grip', 'aria-hidden': 'true' }, '⠿'), el('span', { class: 'ord-tile-name' }, label), el('span', { class: 'spacer' }), up, down);
    // sekcja „▾” (details) zwija się sama — zwinięty kafelek ukryłby jej nagłówek i nie dałoby się jej otworzyć (telefon)
    if (node.tagName === 'DETAILS') folded.delete(k);
    const t = el('div', { class: 'ord-tile' + (def && def[2] ? '' : ' wide') + (folded.has(k) ? ' folded' : ''), 'data-tile': k }, bar, node);
    tiles.set(k, t);
    decorate(t);
    new MutationObserver(() => decorate(t)).observe(t, { childList: true, subtree: true });   // sekcje rysują się od nowa (edycja, zapis, wczytanie)
  }
  const order = mergeOrder(saved.order, [...tiles.keys()]);
  container.replaceChildren(...order.map(k => tiles.get(k)));
  const mine = n => (n && n.parentNode === box ? n : null);
  box.replaceChildren(...[header, mine(card.next), card.checks, container, mine(card.dock)].filter(Boolean));   // ostrzeżenia „Sprawdź przed nadaniem” pod paskiem kroku
  syncButtons();
  enhanceEvents(tiles.get('events'));

  // Przeciąganie (tryb „Układ sekcji”): uchwyt = pasek nad sekcją
  let dragKey = null;
  const clearMarks = () => { for (const t of container.children) t.classList.remove('drop-before', 'drop-after', 'dragging'); };
  const isBefore = (t, e) => { const r = t.getBoundingClientRect(); return t.classList.contains('wide') ? e.clientY < r.top + r.height / 2 : e.clientX < r.left + r.width / 2; };
  container.addEventListener('dragstart', e => {
    const bar = e.target.closest && e.target.closest('.ord-tile-bar');
    if (!bar || !container.classList.contains('layout-on')) return;
    const t = bar.parentNode;
    dragKey = t.dataset.tile; t.classList.add('dragging');
    try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragKey); e.dataTransfer.setDragImage(t, 24, 16); } catch (x) { /* przeglądarka bez obrazu przeciągania */ }
  });
  container.addEventListener('dragover', e => {
    if (!dragKey) return;
    const t = e.target.closest && e.target.closest('.ord-tile');
    if (!t || t.dataset.tile === dragKey) return;
    e.preventDefault();
    const b = isBefore(t, e);
    for (const x of container.children) if (x !== t) x.classList.remove('drop-before', 'drop-after');
    t.classList.toggle('drop-before', b); t.classList.toggle('drop-after', !b);
  });
  container.addEventListener('drop', e => {
    if (!dragKey) return;
    e.preventDefault();
    const t = e.target.closest && e.target.closest('.ord-tile'), src = tiles.get(dragKey);
    if (t && src && t !== src) { if (isBefore(t, e)) t.before(src); else t.after(src); save(); syncButtons(); }
    dragKey = null; clearMarks();
  });
  container.addEventListener('dragend', () => { dragKey = null; clearMarks(); });

  // „Dostosuj kartę…” (menu „Więcej ▾”) → pasek dostosowania: układ sekcji, zwijanie, tryb edycji
  const allFold = on => { for (const k of tiles.keys()) if (!tiles.get(k).querySelector(':scope > details')) setFold(k, on); save(); };
  const layoutBar = el('div', { class: 'notice info ord-layout-bar', id: 'ordLayoutBar', hidden: true, role: 'region', 'aria-label': 'Układ sekcji karty' },
    el('span', null, 'Przeciągnij sekcję za pasek nad nią albo użyj strzałek ↑ ↓. Układ i zwinięte sekcje zapamiętujemy w tej przeglądarce dla wszystkich zamówień.'),
    card.toggle,
    el('span', { class: 'ord-layout-acts' },
      el('button', { type: 'button', class: 'ghost small-btn', id: 'ordFoldAll', title: 'Zwija wszystkie sekcje do samych nagłówków', onclick: () => allFold(true) }, 'Zwiń wszystkie'),
      el('button', { type: 'button', class: 'ghost small-btn', id: 'ordUnfoldAll', title: 'Rozwija wszystkie sekcje', onclick: () => allFold(false) }, 'Rozwiń wszystkie'),
      el('button', { type: 'button', class: 'secondary small-btn', id: 'ordLayoutReset', title: 'Przywraca domyślną kolejność sekcji; zwinięte zostają tylko „Historia zdarzeń” i „Ruchy magazynowe”', onclick: () => {
        container.replaceChildren(...mergeOrder([], [...tiles.keys()]).map(k => tiles.get(k)));
        for (const k of tiles.keys()) if (!tiles.get(k).querySelector(':scope > details')) setFold(k, DEF_FOLDED.includes(k));
        store(LAYOUT_KEY, null); syncButtons(); flash('', 'Przywrócono domyślny układ karty zamówienia');
      } }, 'Przywróć domyślny układ'),
      el('button', { type: 'button', class: 'secondary small-btn', id: 'ordLayoutDone', title: 'Kończy zmianę układu (zmiany są już zapisane)', onclick: () => setMode(false) }, 'Gotowe')));
  const moreBtn = () => header.querySelector('#ordMoreBtn');
  function setMode(on) {
    container.classList.toggle('layout-on', on); layoutBar.hidden = !on;
    if (on) { try { layoutBar.scrollIntoView({ block: 'nearest' }); } catch (e) { /* bez przewijania */ } const f = container.querySelector('.ord-mv-down:not(:disabled), .ord-mv-up:not(:disabled)'); if (f) f.focus({ preventScroll: true }); }
    else { const b = moreBtn(); if (b) b.focus({ preventScroll: true }); }
  }
  card.layout = () => setMode(!container.classList.contains('layout-on'));
  layoutBar.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); setMode(false); } });
  container.addEventListener('keydown', e => { if (e.key === 'Escape' && container.classList.contains('layout-on') && e.target.closest('.ord-tile-bar')) { e.preventDefault(); setMode(false); } });
  header.append(layoutBar);
}
