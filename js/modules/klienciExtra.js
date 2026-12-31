// Klienci — sekcje karty ładowane na żądanie (adresy dodatkowe, ceny indywidualne, program partnerski, subkonta, rozwiązania „tylko w Selly”)
// (ekran „Grupy klientów”, zmiana grupy i limit zamówień: klienciGrupy.js). Sekcje pobierają dane dopiero po rozwinięciu (oszczędność limitu Selly).
import { el, flash, loadingBox, sellyLink, field, money, fullName, debounce } from '../core/ui.js?v=56c844f7';
import { askConfirm, confirmDialog } from '../core/confirm.js?v=56c844f7';
import { api } from '../core/client.js?v=56c844f7';
import { nipError, postcodeError } from './klienciForm.js?v=56c844f7';

const errBox = (host, e) => host.replaceChildren(el('div', { class: 'notice error' }, (e && e.message) || 'Nie udało się pobrać danych.'));

/** Sekcja zwijana, której treść ładuje się przy pierwszym rozwinięciu: load(body, reload). */
export function lazyFold(id, title, sub, load) {
  const body = el('div', { class: 'kf-fold-body' });
  const d = el('details', { class: 'card fold', id }, el('summary', { title: sub }, el('h2', null, title), el('span', { class: 'muted small' }, sub)), body);
  let done = false;
  const reload = async () => { body.replaceChildren(loadingBox('Pobieram…')); try { await load(body, reload); labelCells(body); } catch (e) { errBox(body, e); } };
  d.addEventListener('toggle', () => { if (d.open && !done) { done = true; reload(); } });
  return d;
}

/** Telefon: komórki tabel sekcji dostają etykietę z nagłówka (data-label) — CSS układa wiersz jako kartę „etykieta – wartość”. */
export function labelCells(root) {
  for (const t of root.querySelectorAll('table')) {
    const heads = [...t.querySelectorAll('thead th')].map(th => th.textContent.trim());
    for (const tr of t.querySelectorAll('tbody tr')) [...tr.children].forEach((td, i) => { if (heads[i] && !td.hasAttribute('data-label')) td.setAttribute('data-label', heads[i]); });
  }
}

const TYPES = { DELIVERY: 'dostawy', INVOICE: 'faktury', RECIPIENT: 'odbiorcy' };
const addrId = a => a.id != null ? a.id : (a.address_id != null ? a.address_id : a.additional_address_id);

// ─── Adresy dodatkowe ───────────────────────────────────────────────────────

export function addressesFold(id, sellyUrl) {
  return lazyFold('cliAddrFold', 'Adresy dodatkowe', 'Dodatkowe adresy dostawy, faktury i odbiorcy klienta', async (body, reload) => {
    const r = await api('clients:addresses', { id });
    const rows = (r && r.rows) || [];
    const formHost = el('div');
    const openForm = a => {
      const x = a || { type: 'DELIVERY' }, inp = (k, label, tip) => field(label, el('input', { type: 'text', id: 'cliAd_' + k, value: x[k] || '', maxlength: '200', autocomplete: 'off' }), tip);
      const type = el('select', { id: 'cliAd_type' }, Object.entries(TYPES).map(([v, t]) => el('option', { value: v, selected: v === (x.type || 'DELIVERY') }, 'adres ' + t)));
      const msg = el('div', { role: 'alert' });
      const save = el('button', { type: 'button', class: 'primary', write: 'klienci', id: 'cliAdSave', onclick: async () => {
        const g = k => document.getElementById('cliAd_' + k).value.trim();
        const addr = { type: type.value, firstname: g('firstname'), lastname: g('lastname'), company: g('company'), address: g('address'), postcode: g('postcode'), city: g('city'), nip: g('nip') };
        const bad = !addr.firstname ? 'Podaj imię.' : !addr.lastname ? 'Podaj nazwisko.' : !addr.address ? 'Podaj adres.' : !addr.city ? 'Podaj miejscowość.' : postcodeError(addr.postcode || '00-000', '') || (!addr.postcode ? 'Podaj kod pocztowy.' : '') || nipError(addr.nip, '');
        if (bad) { msg.replaceChildren(el('div', { class: 'notice error' }, bad)); return; }
        save.disabled = true;
        try { await api('clients:addressSave', { id, addressId: a ? addrId(a) : undefined, address: addr }); flash('', 'Adres zapisany w Selly'); reload(); }
        catch (e) { save.disabled = false; msg.replaceChildren(el('div', { class: 'notice error' }, e.message || 'Nie udało się zapisać.')); }
      } }, a ? 'Zapisz adres' : 'Dodaj adres');
      formHost.replaceChildren(el('div', { class: 'opts-box kf-inline' }, el('div', { class: 'kf-grid' }, field('Rodzaj', type, 'Do czego służy adres: dostawa, faktura albo odbiorca'),
        inp('firstname', 'Imię'), inp('lastname', 'Nazwisko'), inp('company', 'Firma'), inp('address', 'Adres'), inp('postcode', 'Kod pocztowy'), inp('city', 'Miejscowość'), inp('nip', 'NIP', 'Tylko dla adresu faktury')),
        msg, el('div', { class: 'ord-actions' }, save, el('button', { type: 'button', class: 'secondary', onclick: () => formHost.replaceChildren() }, 'Anuluj'))));
    };
    const table = rows.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'cliAddrTable' }, el('thead', null, el('tr', null,
      [['Rodzaj', 'Do czego służy adres: dostawa, faktura albo odbiorca'], ['Firma'], ['Imię i nazwisko'], ['Adres'], ['Kod', 'Kod pocztowy'], ['Miasto'], ['NIP', 'NIP (dla adresu faktury)'], ['Działania']].map(([h, t]) => el('th', { title: t || h }, h)))),
      el('tbody', null, rows.map(a => el('tr', null, el('td', null, TYPES[a.type] || a.type || ''), el('td', null, a.company || ''), el('td', null, fullName(a.firstname, a.lastname)), el('td', null, a.address || ''),
        el('td', { class: 'nw' }, a.postcode || ''), el('td', null, a.city || ''), el('td', { class: 'nw' }, a.nip || ''),
        el('td', { class: 'nw' }, addrId(a) == null ? el('span', { class: 'muted small', title: 'Selly nie podało numeru adresu — edytuj w panelu Selly' }, '—') : [
          el('button', { type: 'button', class: 'ghost', write: 'klienci', title: 'Edytuj ten adres', onclick: () => openForm(a) }, 'Edytuj'), ' ',
          el('button', { type: 'button', class: 'ghost', write: 'klienci', title: 'Usuń ten adres z konta klienta', onclick: async () => {
            if (!await askConfirm('Usunąć ten adres klienta?', { title: 'Usunąć adres?', confirmLabel: 'Usuń', danger: true })) return;
            try { await api('clients:addressDelete', { id, addressId: addrId(a) }); flash('', 'Adres usunięty'); reload(); } catch (e) { flash('', e.message || 'Nie udało się usunąć'); }
          } }, 'Usuń')]))))))
      : el('div', { class: 'empty' }, 'Klient nie ma dodatkowych adresów.');
    body.replaceChildren(table, el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', write: 'klienci', id: 'cliAddrAdd', onclick: () => openForm(null) }, 'Dodaj adres'),
      sellyLink('Adresy w Selly ↗', sellyUrl + '?a=klienci.addresses&id=' + encodeURIComponent(id), 'Otwiera adresy klienta w panelu Selly')), formHost);
  });
}

// ─── Ceny indywidualne ──────────────────────────────────────────────────────

// Jedyne miejsce w panelu, które opisuje podstawę kwoty (netto / brutto) ceny klienta zapisywanej przez API. Podstawę podaje serwer (shared/failover.js, CLIENT_PRICE_BASIS).
const BASIS = { net: 'netto', gross: 'brutto' };
const basisNote = b => 'Cena klienta to kwota ' + BASIS[b] + '.';
const LOCK_WHY = 'Zmiana ceny z panelu jest wstrzymana: nie sprawdziliśmy jeszcze, czy Selly przyjmuje tę kwotę jako netto, czy brutto. W Selly widać obie kwoty.';
/** Kwota z Selly: co najmniej 2 miejsca, bez gubienia 3. i 4. */
const amt = v => (v == null || v === '' || isNaN(Number(v)) ? '—' : Number(v).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) + ' zł');

/** Zapis ceny klienta: podstawa (netto / brutto) znana → jedno kliknięcie; okno tylko przy zmianie ≥ 5× albo gdy cena w Selly jest inna niż na ekranie. */
function priceDoubt(pv, shown) {
  const now = pv.before, out = [];
  if ((now == null) !== (shown == null) || (now != null && Math.abs(Number(now) - Number(shown)) > 0.00005)) out.push('W Selly jest teraz inna cena tego klienta niż na ekranie: ' + (now == null ? 'brak' : amt(now)) + '.');
  if (now > 0 && (pv.after / now >= 5 || now / pv.after >= 5)) out.push('Nowa cena jest około ' + Math.round(Math.max(pv.after / now, now / pv.after)) + ' razy ' + (pv.after > now ? 'wyższa' : 'niższa') + '. Sprawdź przecinek.');
  return out;
}

export function pricesFold(id, sellyUrl) {
  return lazyFold('cliPriceFold', 'Ceny indywidualne produktów', 'Cena tego klienta zamiast ceny katalogowej', async (body, reload) => {
    const r = await api('clients:prices', { id });
    const rows = (r && r.rows) || [];
    const msg = el('div', { role: 'alert' });
    const locked = !BASIS[r && r.basis];   // serwer i tak odmawia (409) — tu wyjaśnienie zamiast nieczynnego formularza
    const listUrl = sellyUrl + '?a=klienci.produktyCeny&id=' + encodeURIComponent(id);
    // Zapis: świeża cena i VAT z Selly (dryRun) → bez wątpliwości od razu zapis z oczekiwaną ceną → odczyt kontrolny po stronie serwera.
    const savePrice = async (productId, price, name) => {
      msg.replaceChildren();
      const old = rows.find(x => String(x.productId) === String(productId));
      try {
        const pv = await api('clients:priceSave', { id, productId, price, dryRun: true });
        if (pv.before != null && Number(pv.before) === Number(pv.after)) { flash('', 'Bez zmian: taka cena jest już w Selly'); return; }
        const doubt = priceDoubt(pv, old ? old.price : null), c = pv.cases[0];
        if (doubt.length && !await confirmDialog({ id: 'cliPriceConfirm', title: 'Na pewno taka cena?', write: 'klienci', cancelLabel: 'Wróć i popraw', confirmLabel: 'Zapisz ' + amt(pv.after),
          body: el('div', null, el('p', null, el('strong', null, name), ': ', pv.before == null ? 'brak' : amt(pv.before), ' → ', el('strong', null, amt(pv.after)), ' ' + BASIS[pv.basis]), doubt.map(t => el('p', null, t))) })) return;
        const r2 = await api('clients:priceSave', { id, productId, price, expect: pv.before });
        await reload();
        flash('', r2.verified ? 'Cena zapisana i sprawdzona w Selly: ' + (c.after.gross == null ? amt(pv.after) + ' ' + BASIS[pv.basis] : amt(c.after.gross) + ' brutto (netto ' + amt(c.after.net) + ')')
          : r2.unread ? 'Selly przyjęło cenę, ale nie udało się jej odczytać — sprawdź w Selly' : 'Selly przyjęło zapis, ale pokazuje inną cenę — sprawdź w Selly');
      } catch (e) { msg.replaceChildren(el('div', { class: 'notice error' }, e.message || 'Nie udało się zapisać.')); }
    };
    const table = rows.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'cliPriceTable' }, el('thead', null, el('tr', null,
      el('th', null, el('span', { title: 'Produkt z kopii katalogu panelu' }, 'Produkt')), el('th', { class: 'n' }, el('span', { title: 'Zwykła cena brutto produktu w sklepie, bez rabatów' }, 'Cena sklepowa')),
      el('th', { class: 'n' }, el('span', { class: 'tip', title: locked ? 'Kwota z Selly. Nie wiemy jeszcze, czy to netto, czy brutto — obie kwoty zobaczysz w Selly' : basisNote(r.basis) }, 'Cena klienta' + (BASIS[r && r.basis] ? ' ' + BASIS[r.basis] : ''))), el('th', { title: 'Działania' }, 'Działania'))),
      el('tbody', null, rows.map(p => {
        const inp = locked ? null : el('input', { type: 'text', class: 'inl', inputmode: 'decimal', value: String(p.price == null ? '' : p.price).replace('.', ','), 'aria-label': 'Cena klienta: ' + (p.name || p.productId), 'data-pid': p.productId });
        return el('tr', null, el('td', null, p.name || ('Produkt ' + p.productId), el('div', { class: 'cell-sub' }, (p.code ? p.code + ' · ' : '') + 'ID ' + p.productId)),
          el('td', { class: 'n nw' }, p.catalogPrice == null ? '—' : money(p.catalogPrice) + ' zł'), el('td', { class: 'n nw' }, inp || amt(p.price)),
          el('td', { class: 'nw' }, locked ? null : el('button', { type: 'button', class: 'secondary', write: 'klienci', title: 'Zapisuje cenę w Selly i sprawdza ją odczytem', onclick: () => savePrice(p.productId, inp.value, p.name || 'Produkt ' + p.productId) }, 'Zapisz'), ' ',
            el('button', { type: 'button', class: 'ghost', write: 'klienci', title: 'Usuń cenę indywidualną — klient wróci do ceny katalogowej', onclick: async () => {
              if (!await askConfirm('Usunąć cenę indywidualną tego produktu?', { title: 'Usunąć cenę indywidualną?', confirmLabel: 'Usuń', danger: true })) return;
              try { const d = await api('clients:priceDelete', { id, productId: p.productId }); await reload(); flash('', d && d.verified ? 'Cena usunięta z Selly i sprawdzona' : 'Selly przyjęło usunięcie, ale nie potwierdziło go — sprawdź w Selly'); } catch (e) { flash('', e.message || 'Nie udało się usunąć'); }
            } }, 'Usuń')));
      }))))
      : el('div', { class: 'empty' }, 'Klient nie ma cen indywidualnych — płaci ceny katalogowe.');
    if (locked) {
      body.replaceChildren(table, msg, el('div', { class: 'opts-box cli-price-lock', id: 'cliPriceLock' },
        el('a', { class: 'btn-secondary', id: 'cliPriceSelly', href: listUrl, target: '_blank', rel: 'noopener noreferrer', title: 'Otwiera ceny tego klienta w panelu Selly (kolumny netto, VAT i brutto)' }, 'Ustaw cenę klienta w Selly ↗'),
        el('span', { class: 'muted small' }, LOCK_WHY)));
      return;
    }

    // dodawanie: wyszukiwarka produktów z kopii katalogu
    const q = el('input', { type: 'search', id: 'cliPriceSearch', placeholder: 'Szukaj produktu: nazwa, kod, EAN', 'aria-label': 'Szukaj produktu do ceny indywidualnej', autocomplete: 'off' });
    const hits = el('div', { class: 'kf-hits' });
    const price = el('input', { type: 'text', id: 'cliPriceNew', inputmode: 'decimal', placeholder: '0,00', 'aria-label': 'Cena klienta' });
    let chosen = null;
    const chosenBox = el('div', { class: 'muted small', id: 'cliPriceChosen' }, 'Wybierz produkt z listy.');
    const add = el('button', { type: 'button', class: 'primary', write: 'klienci', id: 'cliPriceAdd', disabled: true, onclick: async () => {
      add.disabled = true; await savePrice(chosen.id, price.value, chosen.name || 'Produkt ' + chosen.id); add.disabled = false;
    } }, 'Dodaj cenę');
    let hitSeq = 0;   // odpowiedź na wcześniejsze szukanie nie zastępuje nowszej ani nie wraca po wyborze produktu
    const search = debounce(async () => {
      const v = q.value.trim(), my = ++hitSeq;
      if (v.length < 2) { hits.replaceChildren(); return; }
      try {
        const res = await api('products:list', { q: v, pageSize: 10 });
        if (my !== hitSeq) return;
        hits.replaceChildren(...((res && res.rows) || []).map(p => el('button', { type: 'button', class: 'kf-hit', onclick: () => {
          hitSeq++; chosen = p; chosenBox.textContent = 'Wybrano: ' + p.name + ' (' + (p.code || 'ID ' + p.id) + '), cena katalogowa ' + money(p.price) + ' zł brutto'; hits.replaceChildren(); add.disabled = false; price.focus();
        } }, p.name, el('span', { class: 'muted small' }, ' ' + (p.code || '') + ' · ' + money(p.price)))));
      } catch (e) { if (my === hitSeq) hits.replaceChildren(); }
    }, 300);
    q.addEventListener('input', search);
    body.replaceChildren(table, msg, el('div', { class: 'opts-box kf-inline' }, el('strong', null, 'Dodaj lub zmień cenę produktu'), el('div', { class: 'kf-grid' }, field('Produkt', q, 'Wpisz co najmniej 2 znaki'), field('Cena klienta (zł)', price, 'Kwota w złotych, np. 12,50. ' + basisNote(r && r.basis))),
      hits, chosenBox, el('div', { class: 'ord-actions' }, add)),
      el('div', { class: 'muted small' }, basisNote(r && r.basis) + ' ', sellyLink('Ceny klienta w Selly ↗', listUrl, 'Otwiera ceny indywidualne klienta w panelu Selly — z osobnymi kolumnami netto, VAT i brutto')));
  });
}

// ─── Program partnerski ─────────────────────────────────────────────────────

export function affiliateFold(id) {
  return lazyFold('cliAffFold', 'Program partnerski', 'Poziom, polecający, prowizje klienta', async (body, reload) => {
    const r = await api('clients:affiliate', { id });
    const a = r && r.affiliate;
    if (!a) { body.replaceChildren(el('div', { class: 'empty' }, 'Klient nie uczestniczy w programie partnerskim (albo program jest wyłączony w sklepie).')); return; }
    const num = v => (v == null ? '0' : String(v));
    const comm = a.commissions || [];
    const msg = el('div', { role: 'alert' });
    const order = el('input', { type: 'text', id: 'cliAffOrder', inputmode: 'numeric', placeholder: 'np. 1234', 'aria-label': 'ID zamówienia' });
    const amount = el('input', { type: 'text', id: 'cliAffAmount', inputmode: 'decimal', placeholder: '0,00', 'aria-label': 'Kwota prowizji' });
    body.replaceChildren(
      el('dl', { class: 'ord-dl' }, [['Numer partnera', a.partner_id], ['Poziom', a.level], ['Zarobiono', money(a.earned)], ['Do wypłaty', num(a.pending_payout)], ['Wypłacono', num(a.completed)],
        ['Polecone osoby (poziomy 1–5)', [1, 2, 3, 4, 5].map(i => num(a['referrals_count_' + i])).join(' / ')]].flatMap(([k, v]) => [el('dt', null, k), el('dd', null, v == null ? '—' : String(v))])),
      comm.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'cliAffTable' }, el('thead', null, el('tr', null, [['Data', 'Kiedy naliczono prowizję'], ['Zamówienie (ID)', 'Numer zamówienia w Selly, od którego naliczono prowizję'], ['Poziom', 'Poziom polecenia (1 = bezpośrednio polecony klient)'], ['Prowizja', 'Kwota prowizji'], ['Działania']].map(([h, t]) => el('th', { title: t || h }, h)))),
        el('tbody', null, comm.map(x => el('tr', null, el('td', { class: 'nw' }, String(x.created_at || '').slice(0, 10)), el('td', null, String(x.order_id || '')), el('td', null, String(x.level || '')), el('td', { class: 'n' }, money(x.commission)),
          el('td', null, x.commission_id == null ? '' : el('button', { type: 'button', class: 'ghost', write: 'klienci', onclick: async () => {
            if (!await askConfirm('Usunąć tę prowizję?', { title: 'Usunąć prowizję?', confirmLabel: 'Usuń', danger: true })) return;
            try { await api('clients:affiliateDelete', { id, commissionId: x.commission_id }); flash('', 'Prowizja usunięta'); reload(); } catch (e) { flash('', e.message || 'Nie udało się usunąć'); }
          } }, 'Usuń'))))))) : el('p', { class: 'muted' }, 'Brak prowizji.'),
      el('details', { class: 'fold-inline' }, el('summary', { title: 'Zaawansowane: ręczne dodanie prowizji (doładowanie) klientowi' }, 'Dodaj prowizję ręcznie'),
        el('div', { class: 'kf-grid' }, field('Zamówienie (ID)', order, 'ID zamówienia w Selly, którego dotyczy prowizja'), field('Kwota prowizji', amount, 'Kwota w złotych, większa od zera')), msg,
        el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', write: 'klienci', id: 'cliAffAdd', onclick: async () => {
          try { await api('clients:affiliateAdd', { id, orderId: order.value.trim(), commission: amount.value }); flash('', 'Prowizja dodana'); reload(); }
          catch (e) { msg.replaceChildren(el('div', { class: 'notice error' }, e.message || 'Nie udało się dodać.')); }
        } }, 'Dodaj prowizję'))));
  });
}

// ─── Subkonta i konto główne (z kopii, bez zapytań do Selly) ────────────────

export function relatedBlock(x, openClient) {
  const items = [];
  if (x && x.parent) items.push(el('p', null, 'Konto główne: ', el('a', { href: '#/klienci/' + encodeURIComponent(x.parent.id) }, x.parent.name || x.parent.email)));
  if (x && x.subaccounts && x.subaccounts.length) items.push(el('div', null, el('strong', null, 'Subkonta (' + x.subaccounts.length + '): '),
    el('ul', { class: 'kf-list' }, x.subaccounts.map(s => el('li', null, el('a', { href: '#/klienci/' + encodeURIComponent(s.id) }, s.name || s.email), el('span', { class: 'muted small' }, ' ' + (s.email || '')))))));
  return items.length ? el('div', { class: 'card', id: 'cliRelated' }, el('div', { class: 'card-head' }, el('h2', null, 'Subkonta')), items) : null;
}

/** Jedyne, czego panel jeszcze nie robi na karcie klienta: zarządzanie subkontami (formularz Selly nieopisany — docs/verification.md). */
export function sellyOnlyBlock(id, sellyUrl) {
  const u = a => sellyUrl + '?a=' + a + '&id=' + encodeURIComponent(id);
  return el('details', { class: 'card fold', id: 'cliSellyOnly' }, el('summary', { title: 'Te funkcje są dostępne tylko w panelu Selly — panel OSA jeszcze ich nie obsługuje' }, el('h2', null, 'Tylko w Selly'), el('span', { class: 'muted small' }, 'Dodawanie subkont')),
    el('ul', { class: 'kf-list' },
      el('li', null, sellyLink('Edytuj w Selly ↗ — subkonta', u('klienci.subkonta'), 'Dodawanie subkont klienta w panelu Selly (usuwanie: sekcja „Subkonta (z Selly)” na karcie, tylko administrator). Listę subkont widać w sekcji „Subkonta”; poziomy uprawnień zmienisz w Klienci → Więcej ▾ → Uprawnienia subkont'))),
    el('p', { class: 'muted small' }, 'Rabaty wg producentów, producentów zablokowanych, limit zamówień i status notatki zmienisz w sekcjach powyżej; faktury ERP zobaczysz w sekcji „Faktury ERP”.'));
}
