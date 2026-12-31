// Karta orszaka (#/licencje/orszak/<ok>): nagłówek (podmiot, miejsce, skąd dane, stan w cyklu odnowienia), oś lat (licencja / pakiet,
// zamówienia sezonu, numery zamówień licencji), powiązane konta i możliwe duplikaty. Tylko odczyt — akcja „orszak” (Worker), z tymi samymi
// ustawieniami co lista orszaków. Wczytywany leniwie z licencje.js (lista licencji startuje bez tego pliku).
import { el, money, plural, loadingBox, pageToolbar } from '../core/ui.js?v=8393ab54';
import { api } from '../core/client.js?v=8393ab54';
import { BOOT, ors, commonParams, seasonLabel, WOJ_LABEL, srcTag, orderLink, clientLink, clientUrl, contactLines,
  cyclePill, todayIso, statusName } from './licencjeWspolne.js?v=8393ab54';
import { cycleOf, cleanLateDays } from '../lib/licCycle.js?v=8393ab54';

const OK_RE = /^o[1-9]\d{0,11}$/;
const cardHref = ok => '#/licencje/orszak/' + ok;
const backLink = () => el('a', { href: '#/licencje/orszaki', class: 'btn-secondary', title: 'Wróć do zestawienia „Orszaki wg województw”' }, '← Orszaki');

// Jak zamówienie licencji trafiło do konta (pole v w licOrders) i reguły połączenia grupy (match z akcji orszak)
const VIA = { a: 'konto w sklepie', e: 'ten sam e-mail', p: 'ten sam telefon', g: 'zakup bez konta (gość)' };
const MATCH = {
  a: 'Zamówienia złożone z tego samego konta w sklepie.',
  e: 'Zamówienia z tym samym adresem e-mail.',
  p: 'Zamówienie przypisane do konta po numerze telefonu.',
  g: 'Część zakupów bez konta w sklepie (gość) — rozpoznana po e-mailu zamówienia.',
  k: 'Kilka kont w Selly to jeden orszak: zamówienia licencji mają wspólne dane (e-mail, telefon, ta sama osoba albo podmiot z tym samym kodem pocztowym).',
  m: 'Co najmniej jedno zamówienie ma inny e-mail niż konto, do którego je przypisano.',
};
const DUP_BY = { e: 'ten sam e-mail', p: 'ten sam telefon' };

let reqId = 0;

/** Pokazuje kartę orszaka `ok` w `box` (wywołuje licencje.js przy wejściu na #/licencje/orszak/<ok> i po „Odśwież dane”). */
export function showOrszak(box, ok) {
  const id = ++reqId;
  box.style.opacity = 1;
  if (!OK_RE.test(String(ok || ''))) {
    box.replaceChildren(el('div', { class: 'card' }, pageToolbar({ title: 'Karta orszaka', actions: [backLink()] }),
      el('div', { class: 'empty error' }, 'Nieprawidłowy adres karty orszaka. Otwórz kartę z listy orszaków.')));
    return;
  }
  const params = commonParams();
  if (params.error) { box.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error' }, params.error))); return; }
  if (box.firstChild) box.style.opacity = .5; else box.replaceChildren(el('div', { class: 'card' }, loadingBox('Wczytuję kartę orszaka…')));
  api('orszak', Object.assign({ ok }, params)).then(r => {
    if (id !== reqId) return;
    // stary klucz (scalenie grup / przesunięta kotwica) → adres z kluczem kanonicznym, bez nowego wpisu w historii
    if (r.ok && r.ok !== ok && OK_RE.test(r.ok) && location.hash.indexOf(cardHref(ok)) === 0) history.replaceState(history.state, '', cardHref(r.ok));
    box.style.opacity = 1;
    box.replaceChildren(render(r));
  }).catch(err => {
    if (id !== reqId) return;
    box.style.opacity = 1;
    const msg = err && err.code === 404 ? (err.message || 'Nie znaleziono orszaka.')
      : 'Nie udało się wczytać karty orszaka: ' + ((err && err.message) || 'błąd') + ' (karta działa tylko na serwerze głównym — w trybie zapasowym jest niedostępna).';
    box.replaceChildren(el('div', { class: 'card' }, pageToolbar({ title: 'Karta orszaka', actions: [backLink()] }), el('div', { class: 'empty error' }, msg)));
  });
}

/** Daty zakupów do stanu w cyklu (lib/licCycle.js): najwcześniejszy liczony zakup licencji / pakietu roku; rok bez szczegółów = ''. */
function datesOf(years) {
  const out = new Map();
  const put = (y, d) => { if (d && !(out.get(y) <= d)) out.set(y, d); else if (!out.has(y)) out.set(y, d || ''); };
  for (const Y of years) {
    for (const o of Y.orders) if (!o.x) put(Y.y, String(o.d || '').slice(0, 10));
    if (Y.pack) put(Y.y, String(Y.pack.d || '').slice(0, 10));
    if (Y.lic && !out.has(Y.y)) out.set(Y.y, '');
  }
  return out;
}

const fmtDate = d => (d ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : '');

function render(r) {
  const P = r.place || {}, years = r.years || [], accounts = r.accounts || [];
  const title = P.org || P.name || (accounts[0] && accounts[0].name) || 'Orszak bez nazwy';
  const Y = BOOT.year, late = cleanLateDays(ors.late), today = todayIso();
  const st = cycleOf(datesOf(years), Y, today, late);
  const mainAcc = accounts.find(a => a.id);
  const placeBits = [
    P.town ? el('span', { title: 'Miejscowość orszaku' }, P.town) : null,
    P.woj ? el('span', { title: 'Województwo' }, WOJ_LABEL[P.woj] || P.woj) : null,
    P.kind ? el('span', { title: 'Rodzaj podmiotu' }, P.kind) : null,
  ].filter(Boolean);
  const sub = el('div', null,
    placeBits.length ? placeBits.map((b, i) => [i ? ' · ' : null, b]) : el('span', { class: 'muted', title: 'Zamówienia licencji nie podają miejscowości, województwa ani rodzaju podmiotu (zob. „Dane do poprawienia w Selly” w zestawieniu orszaków)' }, 'bez danych miejsca'),
    srcTag({ src: r.src }), ' ', cyclePill(st, late, today));
  return el('div', { class: 'card', id: 'orszakCard' },
    pageToolbar({ title, sub, actions: [backLink(),
      mainAcc ? el('a', { class: 'btn-secondary', href: clientUrl(mainAcc.id), target: '_blank', rel: 'noopener', title: 'Otwórz konto klienta tego orszaka w panelu Selly (nowa karta)' }, '↗ Selly') : null] }),
    P.org && P.name && P.org !== P.name ? el('p', { class: 'muted small' }, el('span', { class: 'tip', title: 'Nazwa konta klienta w Selly (firma albo imię i nazwisko z karty klienta)' }, 'Konto: '), P.name) : null,
    r.sharedAcc ? el('div', { class: 'notice warn', id: 'orszakShared' }, el('b', null, 'Konto wspólne. '),
      'Co najmniej jedno konto kupowało licencje także dla innych orszaków (np. koordynator kilku parafii) — liczba i wartość zamówień sezonu to wartość łączna konta, nie tylko tego orszaku.') : null,
    yearsAxis(years),
    accountsBlock(r, accounts),
    dupesBlock(r));
}

/** Oś lat: jedna kolumna na sezon (od pierwszego w danych do bieżącego), wiersze: licencja, pakiet, zamówienia, wartość, numery zamówień licencji. */
function yearsAxis(years) {
  const head = el('tr', null, el('th', { scope: 'col', title: 'Co pokazuje wiersz' }, 'Sezon'),
    years.map(Y => el('th', { scope: 'col', class: 'n', title: 'Licencja ' + Y.y + ' — sezon ' + seasonLabel(Y.y) + ' (1 lipca ' + (Y.y - 1) + ' – 30 czerwca ' + Y.y + ')' + (Y.y === BOOT.year ? ', bieżący' : '') }, Y.y + (Y.y === BOOT.year ? ' •' : ''))));
  const row = (label, tip, cells) => el('tr', null, el('th', { scope: 'row', class: 'tip', title: tip }, label), cells);
  const anyPack = years.some(Y => Y.pack);
  return el('section', { 'aria-label': 'Oś lat' },
    el('h3', null, 'Oś lat'),
    el('div', { class: 'table-wrap' }, el('table', { id: 'orszakYears' },
      el('thead', null, head),
      el('tbody', null,
        row('Licencja', 'Czy orszak kupił licencję na ten rok (zamówienie o liczonym statusie — ustawienia zaawansowane zestawienia orszaków)',
          years.map(Y => el('td', { class: 'n' }, el('span', { class: 'lp' + (Y.lic ? ' yes' : ''), title: Y.lic ? 'Licencja ' + Y.y + ': kupiona' : 'Licencja ' + Y.y + ': brak' }, Y.lic ? '✓' : '—')))),
        anyPack ? row('Pakiet', 'Pakiet startowy (dawna forma licencji, lata do 2024) — liczy się jak licencja z tego roku, gdy jest włączony w ustawieniach',
          years.map(Y => el('td', { class: 'n' }, Y.pack ? el('span', { class: 'lp yes pk', title: 'Pakiet startowy „' + Y.pack.n + '”' + (Y.pack.d ? ', zamówiony ' + fmtDate(Y.pack.d) : '') + (Y.pack.orders.length ? ' (zamówienia: ' + Y.pack.orders.join(', ') + ')' : '') }, 'pakiet') : ''))) : null,
        row('Zamówienia', 'Liczba wszystkich zamówień kont i e-maili tego orszaka w sezonie (liczone statusy), nie tylko licencji',
          years.map(Y => el('td', { class: 'n' }, Y.ordCount ? String(Y.ordCount) : el('span', { class: 'muted' }, '0')))),
        row('Wartość zamówień', 'Suma wartości tych zamówień w sezonie (po rabatach i kuponach, z dostawą, zł)',
          years.map(Y => el('td', { class: 'n nw' }, Y.ordValue ? money(Y.ordValue) + ' zł' : el('span', { class: 'muted' }, '—')))),
        row('Zamówienia licencji', 'Numery zamówień z licencją na ten rok — link otwiera kartę zamówienia. Przekreślone: status nieliczony (np. anulowane)',
          years.map(Y => el('td', null, Y.orders.length ? el('div', { class: 'stack' }, Y.orders.map(o => el('div', {
            title: (o.x ? 'Status nieliczony: ' : 'Status: ') + statusName(o.st) + (o.d ? ' · ' + fmtDate(o.d) : '') + (o.q ? ' · ' + o.q + ' szt.' : '') }, o.x ? el('s', null, orderLink(o.id, o.n || o.id)) : orderLink(o.id, o.n || o.id)))) : '')))))));
}

function accountsBlock(r, accounts) {
  const rules = (r.match || []).filter(k => MATCH[k]);
  const n = accounts.length;
  return el('details', { class: 'fold', id: 'orszakAccounts' },
    el('summary', { title: 'Konta klientów w Selly, z których pochodzą zamówienia tego orszaka, i dlaczego zostały uznane za jeden orszak' },
      el('span', null, 'Powiązane konta i dlaczego połączone'), ' ', el('span', { class: 'sum' }, n + ' ' + plural(n, 'konto', 'konta', 'kont'))),
    rules.length ? el('ul', null, rules.map(k => el('li', null, MATCH[k]))) : null,
    el('div', { class: 'table-wrap' }, el('table', null,
      el('thead', null, el('tr', null,
        el('th', { title: 'Nazwa konta klienta (firma albo imię i nazwisko) i kontakt' }, 'Konto / kontakt'),
        el('th', { class: 'tip', title: 'Jak zamówienia licencji tego orszaka zostały przypisane do konta: po koncie w sklepie, e-mailu, telefonie albo jako zakup bez konta' }, 'Przypisane przez'),
        el('th', { title: 'Tagi z notatki klienta w Selly' }, 'Tagi'))),
      el('tbody', null, accounts.map(a => el('tr', null,
        el('td', null, el('div', { class: 'cell-name' }, a.id ? clientLink(a.id, a.name || 'klient ' + a.id) : (a.name || el('span', { class: 'muted', title: 'Zakupy bez konta w sklepie — rozpoznane po e-mailu zamówienia' }, 'bez konta')),
          a.shared ? el('span', { class: 'tag', style: 'margin-left:6px', title: 'To konto kupowało licencje także dla innych orszaków — jego zamówienia liczą się w każdym z nich' }, 'konto wspólne') : null),
        contactLines(a.email, a.phone)),
        el('td', null, (a.via || []).map(v => VIA[v]).filter(Boolean).join(', ') || el('span', { class: 'muted' }, '—')),
        el('td', null, (a.tags || []).map(t => '#' + t).join(' '))))))));
}

function dupesBlock(r) {
  const ds = r.dupes || [];
  return el('section', { 'aria-label': 'Możliwe duplikaty', id: 'orszakDupes' },
    el('h3', { class: 'tip', title: 'Inne orszaki z tym samym e-mailem albo telefonem co ten — może to ten sam orszak zapisany jako osobny. Sprawdź i w razie potrzeby popraw dane w Selly.' }, 'Możliwe duplikaty'),
    ds.length ? el('ul', null, ds.map(d => el('li', null,
      el('a', { href: cardHref(d.ok), title: 'Otwórz kartę tego orszaka' }, d.name || 'orszak ' + d.ok),
      d.town ? ' — ' + d.town : '', d.woj && WOJ_LABEL[d.woj] ? ', ' + WOJ_LABEL[d.woj] : '',
      el('span', { class: 'muted small' }, ' (' + d.by.map(b => DUP_BY[b] || b).join(', ') + ')'))),
    r.dupesMore ? el('li', { class: 'muted' }, 'i ' + r.dupesMore + ' więcej') : null)
      : el('p', { class: 'muted small' }, 'Brak — żaden inny orszak nie ma tego samego e-maila ani telefonu.'));
}

