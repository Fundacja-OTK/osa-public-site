// Formularz klienta (dodawanie i edycja) — walidacja po stronie przeglądarki lustrzana do Workera (clients.js), który i tak sprawdza wszystko.
// Podstawy na wierzchu, reszta w zwijanych sekcjach (faktura, ceny i grupa, zaawansowane). Zapis wysyła tylko zmienione pola.
import { el, dateInput, plural } from '../core/ui.js?v=56c844f7';
import { sameValue } from '../core/dirty.js?v=56c844f7';
import { askConfirm } from '../core/confirm.js?v=56c844f7';

const isOn = v => v === true || v === 1 || v === '1' || v === 'true';
const DISC = 'disc';   // „Indywidualny rabat” w wyborze poziomu cen (jak radio w Selly); zapis: price_level 0 + discount X (docs/verification.md)
const pctText = v => String(v).replace('.', ',');
// Walidatory (czysta logika, wspólna z importem CSV): klienciValid.js
export { nipError, postcodeError, emailError, phoneError, fixPostcode } from './klienciValid.js?v=56c844f7';
import { nipError, postcodeError, emailError, phoneError, fixPostcode } from './klienciValid.js?v=56c844f7';

// ─── Rabat klienta a marża minimalna ───
// Jedno pytanie dla wszystkich dróg zapisu; rozstrzyga serwer (modules/clientDiscount.js Workera): rabat zbyt wysoki dla części produktów wraca jako odmowa 409
// z `detail.kind = 'discountMargin'`; dopiero ponowienie z `discountConfirm` (ten sam procent i nie mniejsza liczba produktów, niż ktoś zobaczył) zapisuje.
const isMargin = d => !!d && d.kind === 'discountMargin';
/** Zgoda dla serwera: dokładnie to, co było pokazane. */
export const confirmOf = d => (d.hidden ? { pct: d.pct, hidden: true } : { pct: d.pct, below: d.below });

/**
 * send(discountConfirm | undefined) → wynik zapisu. seen: zgoda na to, co formularz już pokazał (tylko „nie wiadomo” — ostrzeżenie „poniżej marży” zawsze pyta). → wynik albo null, gdy użytkownik zrezygnował. Inne błędy przechodzą dalej.
 * Najwyżej 3 pytania (gdy między pytaniem a zapisem przybyło produktów, serwer pyta jeszcze raz z nową liczbą).
 */
export async function saveWithMargin(send, seen, ask = askConfirm) {
  let ok = seen;
  for (let i = 0; ; i++) {
    try { return await send(ok); } catch (e) {
      if (!isMargin(e && e.detail) || i >= 3) throw e;
      if (!await ask(e.detail.text, { title: e.detail.hidden ? 'Nie sprawdzono marży minimalnej' : 'Rabat poniżej marży minimalnej', cancelLabel: 'Wróć i popraw', confirmLabel: 'Zapisz rabat ' + String(e.detail.pct).replace('.', ',') + '% mimo to', id: 'cliDiscConfirm' })) return null;
      ok = confirmOf(e.detail);
    }
  }
}

/** Ekran natywny (rabaty wg producentów): ostrzeżenie z podglądu (dryRun) do okna potwierdzenia + zgoda do właściwego zapisu. */
export const nativeMargin = data => {
  const d = data && data.discountMargin;
  return isMargin(d) ? { node: el('div', { class: 'notice warn', id: 'cliProdDiscMargin' }, d.text), param: { discountConfirm: confirmOf(d) } } : { node: null, param: {} };
};

/** Opis pól: sec = sekcja, req = wymagane przy dodawaniu, kind = rodzaj kontrolki. */
const SPEC = [
  { key: 'first_name', label: 'Imię', req: 1, sec: 'base' }, { key: 'last_name', label: 'Nazwisko', req: 1, sec: 'base' },
  { key: 'email', label: 'E-mail', kind: 'email', req: 1, sec: 'base', tip: 'Adres e-mail = login klienta w sklepie' },
  { key: 'phone', label: 'Telefon', kind: 'tel', req: 1, sec: 'base' },
  { key: 'ship_company', label: 'Firma (przy adresie wysyłki)', sec: 'base' }, { key: 'country', label: 'Państwo', sec: 'base', def: 'Polska', tip: 'Od państwa zależy sprawdzanie NIP i kodu pocztowego (dla Polski: format 00-000 i suma kontrolna NIP).' },
  { key: 'ship_address', label: 'Adres (ulica i numer)', req: 1, sec: 'base' }, { key: 'ship_postcode', label: 'Kod pocztowy', req: 1, sec: 'base', ph: '00-000' },
  { key: 'ship_city', label: 'Miejscowość', req: 1, sec: 'base' },

  { key: 'invoice_as_ship', label: 'Dane do faktury takie same jak adres wysyłki', kind: 'flag', sec: 'inv', tip: 'Zaznaczone: faktura wystawiana na dane z adresu wysyłki, pola poniżej są nieaktywne.' },
  { key: 'invoice_company', label: 'Nazwa firmy', sec: 'inv' }, { key: 'invoice_nip', label: 'NIP', sec: 'inv', tip: 'Dla Polski 10 cyfr; myślniki i spacje są dozwolone. Zapisywany bez myślników.', ph: '123-456-32-18' },
  { key: 'invoice_first_name', label: 'Imię (faktura)', sec: 'inv' }, { key: 'invoice_last_name', label: 'Nazwisko (faktura)', sec: 'inv' },
  { key: 'invoice_address', label: 'Adres (faktura)', sec: 'inv' }, { key: 'invoice_postcode', label: 'Kod pocztowy (faktura)', sec: 'inv', ph: '00-000' }, { key: 'invoice_city', label: 'Miejscowość (faktura)', sec: 'inv' },
  { key: 'sell_document', label: 'Dokument sprzedaży', kind: 'select', opts: [['', '— domyślny —'], ['faktura', 'faktura'], ['paragon', 'paragon']], sec: 'inv' },
  { key: 'vat_ue', label: 'Klient VAT UE (kupuje wg stawki 0% WDT)', kind: 'flag', sec: 'inv', tip: 'Zaznacz tylko dla firm z innego kraju UE z ważnym numerem VAT UE.' },

  { key: 'activate_account', label: 'Konto aktywne', kind: 'flag', sec: 'acc', def: 1, tip: 'Odznaczone: konto jest nieaktywne (klient nie zaloguje się).' },
  { key: 'newsletter', label: 'Zgoda na newsletter', kind: 'flag', sec: 'acc' }, { key: 'marketing_agree', label: 'Zgoda marketingowa', kind: 'flag', sec: 'acc' },

  { key: 'notes', label: 'Notatka', kind: 'area', sec: 'note', tip: 'W sklepie notatka klienta to zwykle opis orszaku: województwo, miejscowość, rodzaj podmiotu.' },
  { key: 'notes_date', label: 'Data notatki', kind: 'date', sec: 'note' },

  { key: 'group_id', label: 'Grupa klientów', kind: 'group', sec: 'price', tip: 'Grupa decyduje m.in. o limitach zamówień. Grupy tworzy się w Selly.' },
  { key: 'price_level', label: 'Poziom cen', kind: 'select', sec: 'price', opts: [['0', 'detaliczny'], ['1', 'rabaty — poziom 1'], ['2', 'rabaty — poziom 2'], ['3', 'rabaty — poziom 3'], [DISC, 'indywidualny rabat (%)']],
    tip: 'Który cennik stosuje sklep wobec klienta (jak w Selly: klient detaliczny / z rabatami poziom 1–3 / indywidualny rabat). Indywidualny rabat zastępuje poziom 1–3.' },
  { key: 'discount', label: 'Indywidualny rabat (%)', kind: 'num', sec: 'price', tip: 'Procent rabatu klienta na produkty. Panel zakłada cenę = bieżąca cena detaliczna minus ten procent (tak liczy ostrzeżenie o marży). NIESPRAWDZONE w sklepie: od jakiej ceny Selly go liczy i czy łączy się z grupami rabatowymi (rabaty za ilość) i ceną promocyjną — gdy się łączy, faktyczna cena może być niższa niż w ostrzeżeniu. Pole aktywne po wybraniu poziomu „indywidualny rabat”.' },
  { key: 'salesperson_id', label: 'Opiekun klienta', kind: 'int', sec: 'price', tip: 'Pracownik opiekujący się klientem; zapisywany jest jego numer. Nazwiska pochodzą z listy opiekunów na karcie zamówienia w Selly. Gdy zamiast listy jest pole na numer, nazwisk nie udało się pobrać z Selly — wpisz numer pracownika (0 = brak opiekuna).' },

  { key: 'client_type', label: 'Rodzaj konta', kind: 'select', sec: 'adv', opts: [['CLIENT', 'konto podstawowe'], ['SUBACCOUNT_CLIENT', 'subkonto']], tip: 'Subkonto należy do konta głównego (poniżej podaj jego e-mail).' },
  { key: 'subclient_parent', label: 'Subkonto dla konta (e-mail)', kind: 'email', sec: 'adv', opt: 1 },
  { key: 'subclient_permission', label: 'Poziom uprawnień subkonta', kind: 'select', sec: 'adv', opts: [['', '—'], ['FULL', 'dostęp pełny'], ['MEDIUM', 'poziom średni'], ['LOW', 'poziom niski']] },
  { key: 'shop_restriction_login', label: 'Ograniczenia logowania', kind: 'select', sec: 'adv', opts: [['0', 'brak'], ['1', 'tylko sklep podstawowy']] },
  { key: 'acronym', label: 'Akronim', sec: 'adv', tip: 'Krótka nazwa klienta (np. do wyszukiwania w Selly).' },
  { key: 'label', label: 'Etykieta / PESEL', sec: 'adv', hide: 1, tip: 'Pole „PESEL / etykieta” z Selly. Wpisuj tylko, gdy to konieczne (dane osobowe). Wpisanej wartości panel nie pokazuje.' },
  { key: 'birth_date', label: 'Data urodzenia', kind: 'date', sec: 'adv', hide: 1 }, { key: 'identification', label: 'Numer dokumentu tożsamości', sec: 'adv', hide: 1 },
];
const SECTIONS = { base: 'Dane podstawowe', inv: 'Dane do faktury', acc: 'Konto i zgody', note: 'Notatka', price: 'Ceny, grupa i opiekun', adv: 'Zaawansowane' };
const FOLDED = { inv: 'Faktura, NIP, VAT UE', price: 'Poziom cen, rabat, grupa, opiekun', adv: 'Subkonta, PESEL, dodatkowe pola' };

/**
 * Buduje formularz. o: { client (rekord z Selly albo null przy dodawaniu), groups: [{id,name,count}], handlers: [{id,name}], creating }.
 * Zwraca { node, changed() → {pole: wartość}, all(), validate() → true gdy bez błędów, dirty(), reset() }.
 */
export function clientForm(o) {
  const c = o.client || {}, creating = !!o.creating;
  const ctl = {}, errBox = {}, orig = {}, wipe = {}, hiddenSet = Array.isArray(c.hiddenSet) ? c.hiddenSet : [];
  const raw = k => (k === 'acronym' ? (c.additional_data && c.additional_data.acronym) : c[k]);
  const initial = f => {
    const v = raw(f.key);
    if (f.kind === 'flag') return v == null || v === '' ? (creating && f.def != null ? f.def : 0) : (isOn(v) ? 1 : 0);
    if (f.key === 'price_level' && Number(c.discount) > 0) return DISC;
    if (f.kind === 'select') return v == null || v === '' ? (f.key === 'client_type' ? 'CLIENT' : f.key === 'price_level' || f.key === 'shop_restriction_login' ? '0' : '') : String(v);
    if (f.kind === 'group' || f.kind === 'int') return v == null || v === '' ? '0' : String(v);
    if (f.kind === 'num') return v == null || v === '' ? '0' : String(Number(v));
    return v == null || v === '' ? (creating && f.def ? f.def : '') : String(v).replace('T', ' ').slice(0, f.kind === 'date' ? 10 : 5000);
  };
  const groups = (o.groups || []).slice();
  const cur = initial({ key: 'group_id', kind: 'group' });
  if (cur !== '0' && !groups.some(g => String(g.id) === cur)) groups.push({ id: cur, name: '', count: null });
  const staff = (o.handlers || []).filter(h => h.name);
  const curSp = initial({ key: 'salesperson_id', kind: 'int' });
  if (staff.length && curSp !== '0' && !staff.some(h => String(h.id) === curSp)) staff.push({ id: curSp, name: '' });
  const read = f => { const x = ctl[f.key]; return f.kind === 'flag' ? (x.checked ? 1 : 0) : x.value; };

  for (const f of SPEC) {
    orig[f.key] = initial(f);
    const id = 'cf_' + f.key, tip = f.tip || null;
    if (f.key === 'salesperson_id' && staff.length) ctl[f.key] = el('select', { id }, el('option', { value: '0', selected: orig[f.key] === '0' }, 'brak opiekuna'),
      staff.map(h => el('option', { value: String(h.id), selected: String(h.id) === orig[f.key] }, h.name ? h.name + ' (nr ' + h.id + ')' : 'nr ' + h.id)));
    else if (f.kind === 'flag') ctl[f.key] = el('input', { type: 'checkbox', id, checked: orig[f.key] === 1 });
    else if (f.kind === 'select') ctl[f.key] = el('select', { id }, f.opts.map(([v, t]) => el('option', { value: v, selected: v === orig[f.key] }, t)));
    else if (f.kind === 'group') ctl[f.key] = el('select', { id }, el('option', { value: '0', selected: orig[f.key] === '0' }, 'brak grupy'),
      groups.map(g => el('option', { value: String(g.id), selected: String(g.id) === orig[f.key] }, (g.name || 'Grupa nr ' + g.id) + (g.count != null ? ' (' + g.count + ')' : ''))));
    else if (f.kind === 'area') { ctl[f.key] = el('textarea', { id, rows: '4', maxlength: '5000' }); ctl[f.key].value = orig[f.key]; }
    else if (f.kind === 'date') ctl[f.key] = dateInput({ id, value: orig[f.key] || '', label: f.label, title: tip });
    else ctl[f.key] = el('input', { type: f.kind === 'email' ? 'email' : f.kind === 'tel' ? 'tel' : f.kind === 'num' || f.kind === 'int' ? 'text' : 'text', id, value: orig[f.key],
      placeholder: f.ph || null, inputmode: f.kind === 'num' ? 'decimal' : f.kind === 'int' ? 'numeric' : null, autocomplete: 'off', maxlength: f.kind === 'int' || f.kind === 'num' ? '10' : '200' });
    // Wartość jest w Selly, ale do przeglądarki nie przychodzi (serwer podaje tylko, że jest): puste pole = bez zmian, usunięcie osobnym zaznaczeniem
    if (f.hide && hiddenSet.includes(f.key)) {
      wipe[f.key] = el('input', { type: 'checkbox', id: id + '_wipe' });
      wipe[f.key].addEventListener('change', () => { const x = ctl[f.key], on = wipe[f.key].checked; if (on) x.value = ''; for (const n of [x, ...x.querySelectorAll('input, button')]) n.disabled = on; });
    }
    errBox[f.key] = el('div', { class: 'kf-err', id: 'cfe_' + f.key, role: 'alert', hidden: true });
    ctl[f.key]._f = f;
  }
  // kod pocztowy wpisany jako 5 cyfr sam dostaje myślnik
  for (const k of ['ship_postcode', 'invoice_postcode']) ctl[k].addEventListener('blur', () => { const v = fixPostcode(ctl[k].value, ctl.country.value); if (v !== ctl[k].value.trim()) ctl[k].value = v; });

  const fieldNode = f => {
    const x = ctl[f.key];
    if (f.kind === 'flag') return el('label', { class: 'kf-check', title: f.tip || null }, x, el('span', null, f.label));
    return el('div', { class: 'kf-field' + (f.kind === 'area' ? ' wide' : '') }, el('label', { for: 'cf_' + f.key, class: f.tip ? 'tip' : null, title: f.tip || null }, f.label + (f.req && creating ? ' *' : '')), x, wipe[f.key] ? el('div', { class: 'muted small' }, 'Wpisane w Selly, ukryte. Puste pole = bez zmian. ', el('label', { class: 'kf-check' }, wipe[f.key], el('span', null, 'Usuń z Selly'))) : null, errBox[f.key]);
  };
  const section = sec => {
    const fs = SPEC.filter(f => f.sec === sec);
    const grid = el('div', { class: 'kf-grid' }, fs.map(fieldNode));
    const extra = sec === 'price' ? discBox : null;
    if (!FOLDED[sec]) return el('section', { class: 'card kf-sec', id: 'cfSec_' + sec }, el('div', { class: 'card-head' }, el('h2', null, SECTIONS[sec])), grid, extra);
    const dirty = fs.some(f => (f.kind === 'flag' ? false : orig[f.key] !== '' && orig[f.key] !== '0' && orig[f.key] !== 'CLIENT') || hiddenSet.includes(f.key) || (f.key === 'invoice_as_ship' && orig[f.key] === 1));
    return el('details', { class: 'card kf-sec fold', id: 'cfSec_' + sec, open: dirty && !creating ? true : null },
      el('summary', { title: 'Zaawansowane — rozwiń, aby edytować: ' + FOLDED[sec] }, el('h2', null, SECTIONS[sec]), el('span', { class: 'muted small' }, FOLDED[sec])), grid, extra);
  };

  // faktura: pola nieaktywne, gdy „takie same jak wysyłka”
  const syncInv = () => { for (const f of SPEC.filter(x => x.sec === 'inv' && !['invoice_as_ship', 'sell_document', 'vat_ue'].includes(x.key))) ctl[f.key].disabled = !!ctl.invoice_as_ship.checked; };
  ctl.invoice_as_ship.addEventListener('change', syncInv); syncInv();
  const syncSub = () => { const sub = ctl.client_type.value === 'SUBACCOUNT_CLIENT'; ctl.subclient_parent.disabled = ctl.subclient_permission.disabled = !sub;
    ctl.subclient_parent.title = sub ? '' : 'Dostępne tylko dla subkonta'; };
  ctl.client_type.addEventListener('change', syncSub); syncSub();

  // Indywidualny rabat: pole procentu aktywne tylko przy tym wyborze; pod spodem informacja o poziomach 1–3 i ostrzeżenie o marży (o.checkDiscount → clients:discountCheck)
  const discBox = el('div', { class: 'kf-disc', id: 'cfDiscBox', 'aria-live': 'polite' });
  let discSeq = 0, discTimer = null, seenHidden = null;   // seenHidden: procent, przy którym formularz pokazał „nie wiadomo, czy nie za wysoki”
  const levelInfo = () => el('div', { class: 'notice info', id: 'cfDiscLevelInfo' },
    'Klient z indywidualnym rabatem najpewniej nie korzysta z cen poziomów 1–3' + (rawLevel > 0 && !rawDisc ? ' (dziś: poziom ' + rawLevel + ')' : '') + '. ',
    el('span', { class: 'tip', title: 'Tak wynika z ekranu Selly (jeden wybór: detaliczny / poziom 1–3 / indywidualny rabat); nie sprawdzono jeszcze w sklepie (próba 2026-12-17: sklep po zalogowaniu klienta pokazywał cenę detaliczną nawet przy poziomie 1). Lista klientów (filtr „Poziom cen”) i raport licencji pokażą go jako „rabat X%”, a nie w grupie poziomu 1–3.' },
      'W podziale klientów wg poziomu cen (lista klientów, raport licencji) będzie liczony jako „rabat X%”.'));
  const fall = n => n + ' ' + plural(n, 'produkt zejdzie', 'produkty zejdą', 'produktów zejdzie');
  const renderCheck = (pct, d) => {
    // bez prawa „Produkty” serwer nie podaje kwot ani listy — sama liczba albo (mały zbiór / limit prób) informacja, że wyniku nie pokaże
    if (d.hidden && !d.limited) return el('div', { class: 'notice info', id: 'cfDiscHidden' }, 'Nie wiadomo, czy rabat ' + pctText(pct) + '% nie jest zbyt wysoki: panel nie ma produktów z ceną zakupu.');
    if (d.hidden) return el('div', { class: 'notice info', id: 'cfDiscHidden', title: 'Ceny minimalne wynikają z kosztu zakupu, dlatego panel ogranicza ich sprawdzanie osobom bez prawa do sekcji Produkty' },
      'Nie możemy pokazać, czy rabat ' + pctText(pct) + '% nie jest zbyt wysoki. Zapytaj osobę z prawem do sekcji Produkty; możesz zapisać mimo to.');
    if (d.limited) return d.below
      ? el('div', { class: 'notice warn', id: 'cfDiscWarn' }, el('strong', null, 'Rabat ' + pctText(pct) + '% jest zbyt wysoki dla części produktów: ' + fall(d.below) + ' poniżej marży minimalnej.'), ' ',
        el('span', { class: 'tip', title: 'Liczba dotyczy rabatu zaokrąglonego w górę do pełnego procentu. Listę produktów i ceny widzi osoba z prawem do sekcji Produkty.' }, 'Skąd ta liczba?'))
      : el('div', { class: 'notice ok', id: 'cfDiscOk' }, 'Przy ' + pctText(pct) + '% żaden sprawdzony produkt nie zejdzie poniżej marży minimalnej.');
    const nf = n => Number(n).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const scope = 'Sprawdzono ' + d.checked + ' produktów z ceną zakupu' + (d.noCost ? '; ' + d.noCost + ' bez ceny zakupu pominięto (nie mają progu)' : '') + '.'
      + (d.est ? ' ' + d.est + ' bez kalkulacji w kalkulatorze cen: próg szacowany bez stałego kosztu obsługi (zaniżony).' : '');
    if (!d.below) return el('div', { class: 'notice ok', id: 'cfDiscOk', title: scope }, 'Przy ' + pctText(pct) + '% żaden produkt nie zejdzie poniżej marży minimalnej. ', el('span', { class: 'muted small' }, scope));
    const th = (t, tip, num) => el('th', { title: tip, class: num ? 'num' : null }, t);
    const list = el('details', { class: 'fold', id: 'cfDiscList' }, el('summary', { title: 'Produkty, których cena dla tego klienta byłaby niższa od ceny minimalnej z kalkulatora cen — najbardziej poniżej najpierw' },
      'Pokaż produkty (' + d.below + (d.items.length < d.below ? ', pierwsze ' + d.items.length : '') + ')'),
      el('div', { class: 'table-wrap' }, el('table', { id: 'cfDiscTable' },
        el('thead', null, el('tr', null, th('Produkt', 'Produkt'), th('Cena w sklepie', 'Bieżąca cena detaliczna brutto z kopii danych panelu', 1),
          th('Cena klienta', 'Cena detaliczna minus ' + pctText(pct) + '% — prawdopodobnie tak liczy sklep (niesprawdzone na żywo)', 1),
          th('Cena minimalna', 'Najniższa cena brutto dająca minimalny zysk wg profilu cen produktu (kalkulator cen)', 1))),
        el('tbody', null, d.items.map(r => el('tr', null, el('td', null, el('a', { href: '#/produkty/' + encodeURIComponent(r.id) }, r.name || 'Produkt ' + r.id)),
          el('td', { class: 'num' }, nf(r.price)), el('td', { class: 'num' }, nf(r.clientPrice)), el('td', { class: 'num' }, r.floor == null ? '—' : nf(r.floor))))))));
    return el('div', { class: 'notice warn', id: 'cfDiscWarn' }, el('strong', null, 'Przy ' + pctText(pct) + '% ' + fall(d.below) + ' poniżej marży minimalnej.'),
      ' ', el('span', { class: 'tip', title: 'Cena klienta liczona od bieżącej ceny detalicznej (prawdopodobnie tak liczy Selly — niesprawdzone na żywo); marża minimalna = próg minimalnego zysku z kalkulatora cen. ' + scope }, 'Skąd ta liczba?'), list);
  };
  const runCheck = () => {
    clearTimeout(discTimer);
    const on = ctl.price_level.value === DISC, v = String(ctl.discount.value).trim(), my = ++discSeq;
    if (!on) { discBox.replaceChildren(); return; }
    const info = levelInfo(); seenHidden = null;
    if (check(F('discount')) || typeof o.checkDiscount !== 'function') { discBox.replaceChildren(info); return; }
    const pct = Number(v.replace(',', '.'));
    discBox.replaceChildren(info, el('div', { class: 'muted small', id: 'cfDiscWait' }, 'Sprawdzam marżę przy ' + pctText(pct) + '%…'));
    discTimer = setTimeout(async () => {
      try {
        const d = await o.checkDiscount(pct);
        if (my !== discSeq) return;
        discBox.replaceChildren(info, renderCheck(pct, d));
        seenHidden = d.hidden ? pct : null;
      } catch (e) {
        if (my !== discSeq) return;
        discBox.replaceChildren(info, el('div', { class: 'muted small', id: 'cfDiscErr' }, 'Nie udało się sprawdzić marży: ' + (e.message || 'błąd') + '. Sprawdzimy ją jeszcze raz przy zapisie.'));
      }
    }, 400);
  };
  const syncDisc = () => {
    const on = ctl.price_level.value === DISC;
    ctl.discount.disabled = !on;
    ctl.discount.title = on ? '' : 'Wybierz w „Poziom cen” opcję „indywidualny rabat”, aby wpisać procent';
    if (on && ctl.discount.value.trim() === '0') ctl.discount.value = '';
    if (!on && !errBox.discount.hidden) show(F('discount'), '');
    runCheck();
  };

  const check = f => {
    const v = String(read(f)).trim(), country = ctl.country.value;
    if (ctl[f.key].disabled) return '';
    if (f.req && creating && !v) return 'To pole jest wymagane.';
    if (f.req && !creating && !v) return 'To pole nie może być puste.';
    if (f.key === 'email') return v || creating ? emailError(v) : '';
    if (f.key === 'subclient_parent') return v ? emailError(v) : (ctl.client_type.value === 'SUBACCOUNT_CLIENT' && creating ? 'Subkonto wymaga e-maila konta głównego.' : '');
    if (f.key === 'phone') return phoneError(v);
    if (f.key === 'invoice_nip') return nipError(v, country);
    if (f.key === 'ship_postcode' || f.key === 'invoice_postcode') return postcodeError(v, country);
    if (f.key === 'discount' && v !== '' && Number(v.replace(',', '.')) === rawDisc && rawDisc > 0) return '';   // rabat bez zmian (np. 100% ustawione w Selly) nie blokuje zapisu innych pól
    if (f.key === 'discount') { const n = Number(v.replace(',', '.')); return !v || !isFinite(n) || n <= 0 || n >= 100 || !/^\d{1,2}([.,]\d{1,2})?$/.test(v) ? 'Wpisz rabat większy od 0 i mniejszy od 100 (np. 10 albo 7,5).' : ''; }
    if (f.kind === 'num') { const n = Number(v.replace(',', '.')); return v && (!isFinite(n) || n < 0 || n > 100) ? 'Rabat to liczba od 0 do 100.' : ''; }
    if (f.kind === 'int') return v && !/^\d+$/.test(v) ? 'Wpisz liczbę całkowitą.' : '';
    return '';
  };
  const F = k => SPEC.find(f => f.key === k);
  const show = (f, msg) => { errBox[f.key].textContent = msg; errBox[f.key].hidden = !msg; ctl[f.key].setAttribute('aria-invalid', msg ? 'true' : 'false'); ctl[f.key].classList.toggle('bad', !!msg); };
  for (const f of SPEC) if (f.kind !== 'flag' && f.kind !== 'date') ctl[f.key].addEventListener('blur', () => show(f, check(f)));
  ctl.country.addEventListener('change', () => { for (const k of ['invoice_nip', 'ship_postcode', 'invoice_postcode']) if (errBox[k].textContent) show(F(k), check(F(k))); });

  // Poziom cen i rabat razem (jeden wybór jak w Selly): „indywidualny rabat” = price_level 0 + discount X; poziom 0–3 = discount 0.
  // Wybór bez zmiany → poziomu nie ruszamy (klient z poziomem 1–3 i rabatem naraz zostaje taki, jak był), zapisuje się tylko zmieniony procent.
  const rawLevel = Number(c.price_level) || 0, rawDisc = Number(c.discount) || 0;
  const priceOut = out => {
    const sel = ctl.price_level.value, disc = sel === DISC ? String(ctl.discount.value).trim().replace(',', '.') : '0';
    if (sel !== orig.price_level) { const lv = sel === DISC ? 0 : Number(sel); if (lv !== rawLevel || creating) out.price_level = String(lv); }
    if (Number(disc) !== rawDisc || (creating && sel === DISC)) out.discount = disc;
    return out;
  };
  const changed = () => {
    const out = {};
    for (const f of SPEC) {
      if (f.key === 'price_level' || f.key === 'discount') continue;
      if (wipe[f.key] && wipe[f.key].checked) { out[f.key] = ''; continue; }
      if (ctl[f.key].disabled && f.key !== 'invoice_as_ship') continue;
      const v = read(f);
      if (!sameValue(f.kind === 'flag' ? 'flag' : f.kind === 'num' || f.kind === 'int' ? 'num' : f.kind === 'select' || f.kind === 'group' ? 'select' : 'text', v, orig[f.key])) out[f.key] = f.kind === 'flag' ? v : (f.kind === 'num' ? String(v).replace(',', '.') : String(v).trim());
    }
    return priceOut(out);
  };
  const all = () => {
    const out = {};
    for (const f of SPEC) {
      if (f.key === 'price_level' || f.key === 'discount') continue;
      if (ctl[f.key].disabled && f.key !== 'invoice_as_ship') continue;
      const v = String(read(f)).trim();
      if (f.kind === 'flag') out[f.key] = Number(read(f)); else if (v !== '') out[f.key] = f.kind === 'num' ? v.replace(',', '.') : v;
    }
    const sel = ctl.price_level.value;
    out.price_level = sel === DISC ? '0' : sel;
    if (sel === DISC) out.discount = String(ctl.discount.value).trim().replace(',', '.');
    return out;
  };
  const validate = () => {
    let first = null;
    for (const f of SPEC) if (f.kind !== 'flag' && f.kind !== 'date') { const m = check(f); show(f, m); if (m && !first) first = f; }
    if (first) { const d = ctl[first.key].closest('details'); if (d) d.open = true; ctl[first.key].focus(); }
    return !first;
  };

  const pass = creating ? el('section', { class: 'card kf-sec', id: 'cfSec_pass' }, el('div', { class: 'card-head' }, el('h2', null, 'Hasło')),
    el('div', { class: 'kf-field' }, el('label', { for: 'cf_password', class: 'tip', title: 'Zostaw puste, aby panel wygenerował losowe hasło. Klient ustawi własne przez „Zapomniałem hasła” w sklepie.' }, 'Hasło (opcjonalne)'),
      el('input', { type: 'password', id: 'cf_password', autocomplete: 'new-password', maxlength: '100', placeholder: 'puste = losowe' }), el('div', { class: 'muted small' }, 'Minimum 8 znaków. Puste pole: panel ustawi losowe hasło — klient ustawi własne przez „Zapomniałem hasła” w sklepie.'))) : null;

  ctl.price_level.addEventListener('change', syncDisc); ctl.discount.addEventListener('input', runCheck); syncDisc();
  const node = el('div', { class: 'kf' }, ['base', 'acc', 'note', 'inv', 'price', 'adv'].map(section), pass);
  const dirty = () => Object.keys(changed()).length > 0 || (creating && !!(node.querySelector('#cf_password') || {}).value);
  return { node, changed, all, validate, dirty, discountSeen: () => (seenHidden !== null && Number(String(ctl.discount.value).trim().replace(',', '.')) === seenHidden ? { pct: seenHidden, hidden: true } : undefined), password: () => (node.querySelector('#cf_password') || {}).value || '', setError: (k, msg) => ctl[k] && show(F(k), msg), ctl };
}
