// Okno „podgląd zmian przed zapisem” dla karty produktu, wariantów i ustawień magazynów (było → będzie, potwierdzenie).
// Jedno okno naraz; Esc / „Wróć do edycji” zamyka bez zapisu. Opcjonalnie wymaga wpisania tekstu (np. ID przy usuwaniu).
import { el, plural, money } from '../core/ui.js?v=e1beff35';
import { confirmDialog } from '../core/confirm.js?v=e1beff35';

const short = (v, max = 120) => { const s = v == null || v === '' ? '—' : String(v); return s.length > max ? s.slice(0, max - 1) + '…' : s; };

// ─── Ryzykowna cena: jedno okno ze wszystkimi ostrzeżeniami (serwer odmówił zapisu i podał listę: detail.kind 'priceRisk') ───
const NAMES = { price: 'Cena sklepowa', quantity: 'Stan', purchase_price: 'Cena zakupu', vat: 'Stawka VAT', paid_price: 'Zapłacono', delivery_price: 'Koszt dostawy', payment_price: 'Koszt płatności', discount_price: 'Rabat na zamówienie' };
const PRICE_NAME = f => NAMES[f] || 'Cena hurtowa, poziom ' + String(f).slice(-1);
const zl = v => money(v) + ' zł';
const shownAs = (f, v) => (f === 'quantity' ? Number(v) + ' szt.' : f === 'vat' ? Number(v) + '%' : zl(v));
/** Ryzyka zapisu jednym kliknięciem (serwer: quickGate w shared/failover.js): tytuł okna i skutek. */
const QUICK_RISK = {
  empty: ['Stan spadnie do 0?', 'Klienci nie kupią produktu, chyba że sklep pozwala sprzedawać mimo braku.'],
  free: ['Cena zakupu 0 zł?', 'Marża w raportach będzie zawyżona.'],
  vat: ['Zmienić stawkę VAT?', 'Nowa stawka trafi na następne zamówienia i faktury.'],
  money: ['Zmienić kwotę w zamówieniu?', ''],
};
export const riskItems = e => { const d = e && e.detail; return d && d.kind === 'priceRisk' && Array.isArray(d.items) && d.items.length ? d.items : null; };
/** Zgoda dla serwera: dokładnie to, co było w oknie. */
export const riskParams = items => { const z = items.filter(i => i.why === 'zero').map(i => i.field), r = items.filter(i => i.why !== 'zero').map(i => i.field + ':' + i.why);
  return { ...(z.length ? { confirmZero: z } : {}), ...(r.length ? { confirmRisk: r } : {}) }; };
function riskWhy(i) {
  if (i.why === 'money') return i.field === 'paid_price' ? 'Od tej kwoty zależy, czy zamówienie jest opłacone.' : 'Zmienia kwotę, którą klient ma zapłacić.';
  if (QUICK_RISK[i.why]) return QUICK_RISK[i.why][1];
  if (i.why === 'unknown') return 'Panel nie może teraz sprawdzić, czy ta grupa nie obniża cen hurtowych. Jeśli produkt ma też ceny poziomów 1–3, klient hurtowy może dostać oba rabaty naraz.';
  if (i.why === 'double') return 'Ta grupa rabatowa obniża ceny hurtowe, a produkt ma też wpisane ceny poziomów 1–3. Klient hurtowy może dostać oba rabaty naraz. Zwykle zostawia się tylko jedno: grupę albo ceny poziomów.';
  if (i.why === 'zero') return i.field === 'price' ? 'Produkt widoczny w sklepie klienci kupią za darmo.' : 'Klienci z tym poziomem stracą swoją cenę hurtową i najpewniej zapłacą cenę sklepową (sprawdź w sklepie po zapisie).';
  if (i.why === 'below') return 'Poniżej ceny minimalnej' + (i.floor ? ' ' + zl(i.floor) : '') + ': po kosztach zostanie za mały zysk albo strata.';
  const t = Math.round(Math.max(i.to / i.from, i.from / i.to));
  return 'Około ' + t + ' razy ' + (i.to > i.from ? 'drożej' : 'taniej') + ' niż teraz. Sprawdź, czy przecinek jest w dobrym miejscu.';
}
/**
 * groups: [{ name?, items, was?: { pole: kwota teraz } }] (jeden wpis = jeden produkt) → Promise<boolean>. Najgroźniejsze u góry: 0 zł, podwójny rabat, poniżej minimum, duża zmiana.
 */
export function askRisk(groups, o = {}) {
  const RANK = { zero: 0, double: 1, unknown: 1, empty: 1, below: 2, free: 2, jump: 3, vat: 3, money: 3 };
  const rows = groups.flatMap(g => [...new Set(g.items.map(i => i.field))].map(f => { const it = g.items.filter(i => i.field === f).sort((a, b) => RANK[a.why] - RANK[b.why]);
    const from = it.map(i => i.from).find(v => v != null), was = from != null ? from : g.was && g.was[f];
    return { name: g.name, f, it, was, rank: RANK[it[0].why] }; })).sort((a, b) => a.rank - b.rank);
  const zero = rows.some(r => r.rank === 0), n = rows.length, one = rows[0], prices = rows.every(r => !QUICK_RISK[r.it[0].why]);
  return confirmDialog({ id: 'priceRiskDlg', title: n === 1 ? (one.f === 'discount_group_id' ? 'Podwójny rabat?' : prices ? 'Na pewno taka cena?' : QUICK_RISK[one.it[0].why][0]) : (prices ? 'Sprawdź te ceny: ' : 'Sprawdź przed zapisem: ') + n, danger: zero, focus: rows.some(r => r.rank <= 1) ? 'cancel' : 'ok', write: o.write || 'produkty', cancelLabel: 'Wróć i popraw',
    confirmLabel: n === 1 ? (one.f === 'discount_group_id' ? 'Zapisz mimo to' : zero && one.f !== 'price' ? 'Usuń cenę poziomu' : 'Zapisz ' + shownAs(one.f, one.it[0].to)) : !prices ? 'Zapisz mimo to' : 'Zapisz ' + n + ' ' + plural(n, 'cenę', 'ceny', 'cen') + ' mimo to',
    body: el('ul', { class: 'risk-list', id: 'priceRiskList' }, rows.slice(0, 30).map(r => el('li', { 'data-why': r.it.map(i => i.why).join(' ') },
      r.name ? el('div', { class: 'risk-name' }, r.name) : null,
      el('div', { class: 'risk-price' }, r.f === 'discount_group_id' ? el('strong', null, 'Grupa rabatowa nr ' + r.it[0].to + ' i ceny poziomów 1–3') : [PRICE_NAME(r.f) + ': ', r.was != null && r.was !== '' ? [el('span', { class: 'pk-before' }, shownAs(r.f, r.was)), ' → '] : null, el('strong', null, shownAs(r.f, r.it[0].to))]),
      r.it.map(i => el('div', { class: 'risk-why' }, riskWhy(i))))), rows.length > 30 ? el('li', null, '… i ' + (rows.length - 30) + ' więcej') : null) });
}
/** Pola, które zmieniły się w Selly po otwarciu karty (serwer odmówił zapisu jednym kliknięciem) — lista nazw albo null. */
export const changedInSelly = e => { const d = e && e.detail; return d && d.kind === 'changed' ? d.fields || [] : null; };
/** Zapis z jednym oknem przy ryzyku: send(zgoda) → wynik; null = użytkownik wrócił do poprawiania. was: ceny sprzed zmiany (do okna). */
export async function saveWithRisk(send, o = {}) {
  let ok = {};
  for (let i = 0; ; i++) {
    try { return await send(ok); } catch (e) {
      const items = riskItems(e);
      if (!items || i >= 2) throw e;
      if (!await askRisk([{ items, was: o.was, name: o.name }], o)) return null;
      ok = riskParams(items);
    }
  }
}

/** Automat cen okresów a ręczna zmiana ceny — jedno zdanie do paska zapisu (bez okna). n = liczba produktów (0 = „ten produkt”). */
export const autoPriceHint = n => el('span', { class: 'save-bar-auto' }, el('strong', null, (n ? n + ' ' + plural(n, 'produkt ma', 'produkty mają', 'produktów ma') : 'Ten produkt ma') + ' automatyczne ceny okresów. '),
  'Po ręcznej zmianie panel przestanie je przełączać. ', el('a', { href: '#/ustalanie-cen', title: 'Kalkulator policzy i zapisze ceny wszystkich okresów — wtedy automat działa dalej' }, 'Zmień w kalkulatorze'));

/** Ostrzeżenie: cena wpisana ręcznie w produktach z planem cen okresów. n = liczba produktów (0 = „ten produkt”). */
export const autoPriceNote = n => el('p', null, el('strong', null, (n ? n + ' ' + plural(n, 'produkt ma', 'produkty mają', 'produktów ma') : 'Ten produkt ma') + ' automatyczne ceny okresów. '),
  'Panel uzna nową cenę za wpisaną ręcznie: na początku kolejnego okresu nie zmieni jej na cenę z planu i wyśle e-mail. Żeby ceny okresów dalej się przełączały, ',
  el('a', { href: '#/ustalanie-cen', title: 'Ustalanie cen: kalkulator policzy i zapisze ceny wszystkich okresów' }, 'zmień cenę w kalkulatorze'), '.');

/**
 * o: { id, title, intro?, warn? (węzeł — ostrzeżenie nad tabelą), rows: [{ label, before, after }], note?, okLabel, danger?, write?, confirmText?, confirmLabel?, onOk: async (close, fail) => {} }
 * fail(msg) pokazuje błąd w oknie i odblokowuje przycisk (okno zostaje otwarte).
 */
export function previewModal(o) {
  const rows = o.rows || [];
  const table = rows.length ? el('div', { class: 'table-wrap pk-diff-wrap' }, el('table', { class: 'pk-diff', id: o.id + 'Diff' },
    el('thead', null, el('tr', null, el('th', null, el('span', { title: 'Zmieniane pole' }, 'Pole')), el('th', null, el('span', { title: 'Wartość zapisana teraz w Selly' }, 'Było')), el('th', null, el('span', { title: 'Wartość po zapisie' }, 'Będzie')))),
    el('tbody', null, rows.map(r => el('tr', null, el('td', null, r.label), el('td', { class: 'pk-before' }, short(r.before)), el('td', null, el('strong', null, short(r.after)))))))) : null;
  return confirmDialog({ id: o.id, title: o.title, confirmLabel: o.okLabel, cancelLabel: 'Wróć do edycji', danger: o.danger, write: o.write,
    typed: o.confirmText ? { text: o.confirmText, label: o.confirmLabel || 'Potwierdzenie' } : null,
    body: el('div', null, o.intro ? el('p', null, o.intro) : null, o.warn ? el('div', { class: 'notice warn', id: o.id + 'Warn' }, o.warn) : null, table, o.extra || null, o.note ? el('p', { class: 'muted small' }, o.note) : null),
    onConfirm: ({ close, fail }) => o.onOk(close, fail) });
}

/** Wartość do pokazania w podglądzie: tak/nie, tekst z listy wyboru, długość opisu HTML. */
export function shownValue(kind, v, input) {
  if (kind === 'check' || kind === 'meta-check') return v ? 'tak' : 'nie';
  if (kind === 'select' && input && input.options) { const o = [...input.options].find(x => x.value === String(v)); return o && v !== '' ? o.textContent : '—'; }
  if (kind === 'html') return v ? String(v).length + ' znaków HTML' : '(pusto)';
  return v;
}
