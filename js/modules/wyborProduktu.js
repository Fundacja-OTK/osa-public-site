// Wspólny wybór wariantu i ceny pozycji: „Nowe zamówienie” (zamowienieNowe.js) i „Dodaj produkt” na karcie zamówienia (zamowieniaKartaPozycje.js).
// Dane: products:get { pick: true } (ceny i grupa rabatowa z kopii panelu, warianty na żywo z Selly), clients:prices (ceny indywidualne).
// Zasady ceny: wyborProduktuLogika.js. Pola ceny i rabatu należą do formularza — tu tylko podpowiedź: cena zmienia się WYŁĄCZNIE po „Zastosuj”
// (także po wyborze wariantu i po zmianie klienta). Bez kliknięcia zapisuje się cena z katalogu;
// wyjątek: wariant z inną ceną niż produkt wymaga wyboru jednej z nich (albo wpisania własnej).
import { el, money } from '../core/ui.js?v=e1beff35';
import { api } from '../core/client.js?v=e1beff35';
import { priceLevelName } from '../lib/orderCells.js?v=e1beff35';
import { fmtIn, num } from './zamowienieNoweLogika.js?v=e1beff35';
import { clientTerms, productTerms, variantList, suggest, priceState, ownPrice } from './wyborProduktuLogika.js?v=e1beff35';

const zl = v => money(v) + ' zł';

/** Klient jest, ale jego warunków nie znamy (błąd odczytu) — cena detaliczna z ostrzeżeniem. */
export const UNKNOWN_TERMS = { level: null, discount: 0, individual: null };

/** Warunki cenowe klienta. card: rekord z clients:get, jeśli już wczytany. Brak cen indywidualnych (błąd odczytu) = individual: null. */
export async function loadClientTerms(id, card) {
  const [c, prices] = await Promise.all([card || api('clients:get', { id }).then(r => r.client || {}), api('clients:prices', { id }).then(r => (r && r.rows) || [], () => null)]);
  return clientTerms(c, prices);
}

/**
 * Wariant i cena jednej pozycji.
 * o: { product: wiersz products:list, client(): clientTerms | null, qty(): liczba, read(): { price, disc }, write({ price, disc }) — teksty pól,
 *      netOnly: formularz nie ma pola rabatu, prefs: orders:meta.prefs (nazwy poziomów), onChange() — zmiana wariantu, ceny lub stanu wczytywania }
 * → { node, refresh(), check(): ''|'wait'|'error'|'choose'|'price', typed(), pending(), apply(), variantId(), variantName(), hasVariants(), setId(id), focus() }
 */
export function itemPick(o) {
  const row = o.product, st = { load: 'wait', product: productTerms({ price: row.price }), levelsKnown: false, group: null, variants: [], vid: '', seq: 0, typed: false, clicked: false }, start = { price: o.read().price, disc: o.read().disc };   // typed: cena wpisana ręcznie; clicked: cena wstawiona przyciskiem dla bieżącego wariantu
  const flagged = !!Number(row.hasVariants);
  const node = el('div', { class: 'wp' });
  const sel = el('select', { class: 'wp-sel', 'aria-required': 'true', 'aria-label': 'Wariant: ' + (row.name || ''), onchange: () => {
    st.vid = sel.value;
    if (st.clicked) { st.clicked = false; o.write({ ...start }); }   // cena wybrana dla poprzedniego wariantu nie przechodzi na nowy
    refresh(); o.onChange();
  } });
  const variantBox = el('label', { class: 'ord-f wp-var', hidden: true }, el('span', { class: 'ord-f-l' }, 'Wariant *'), sel);
  const stockBox = el('div', { class: 'wp-stock small', role: 'status', hidden: true });
  const srcBox = el('div', { class: 'wp-src small' });
  const why = el('dl', { class: 'wp-why' });
  const details = el('details', { class: 'wp-det small', hidden: true }, el('summary', { title: 'Cena detaliczna, ceny dla klienta i rabat za ilość' }, 'Jakie ceny ma ten produkt?'), why);
  node.append(variantBox, stockBox, srcBox, details);

  const variant = () => st.variants.find(v => v.id === st.vid) || null;
  const check = () => (st.load === 'wait' ? (flagged ? 'wait' : '') : st.load === 'error' ? (flagged ? 'error' : '') : st.variants.length && !variant() ? 'choose' : ownPrice(variant(), st.product) && !st.typed && !st.clicked ? 'price' : '');
  const suggestFor = v => {
    const s = suggest({ product: st.product, variant: v, client: o.client(), tiers: st.group && st.group.tiers, qty: o.qty(), productId: row.id });
    return Object.assign(s, { pct: s.disc }, o.netOnly ? { price: s.net, disc: 0 } : null);   // formularz bez pola „Rabat %”: od razu cena po rabacie klienta
  };
  const levelName = l => priceLevelName(l, o.prefs && o.prefs.levels, o.prefs && o.prefs.sellyLevels) || 'poziom ' + l;
  const put = (price, disc) => { st.clicked = true; st.typed = false; o.write({ price: fmtIn(price), disc: disc ? String(disc).replace('.', ',') : '' }); };

  /** Podpowiedź przed kwotą. */
  function hintText(s) {
    if (s.kind === 'individual') return 'Cena indywidualna klienta';
    if (s.kind === 'discount') return 'Klient ma rabat ' + String(s.pct).replace('.', ',') + '%';
    if (s.kind === 'level') return 'Klient ma poziom „' + levelName(s.level) + '”';
    const v = variant();
    return v && v.price != null && v.price !== st.product.price ? 'Cena detaliczna tego wariantu' : 'Cena detaliczna';
  }
  function sourceText(s) {
    if (s.kind === 'individual') return 'indywidualna klienta';
    if (s.kind === 'discount') return 'detaliczna i rabat klienta ' + String(s.pct).replace('.', ',') + '%';
    if (s.kind === 'level') return levelName(s.level);
    return 'detaliczna';
  }
  const offerText = f => (f.kind === 'qty' ? 'rabat za ilość od ' + f.min + ' szt.' : 'cena indywidualna klienta na ten produkt');

  function warnings(s) {
    const cl = o.client(), out = [];
    if (s.net == null) out.push(['Produkt nie ma ceny w katalogu', 'Wpisz cenę ręcznie.']);
    if (st.load === 'error') out.push(['Nie sprawdzono ceny dla klienta', 'Panel nie wczytał cen poziomów i wariantów tego produktu. Sprawdź cenę przed zapisem.']);
    else if (s.warn === 'noLevelPrice') out.push(['Brak ceny dla poziomu „' + levelName(s.level) + '”', 'Klient ma ten poziom cen, ale produkt (lub wariant) nie ma dla niego osobnej ceny. Sprawdź, czy wpisana cena jest właściwa.']);
    if (s.warn === 'noLevel') out.push(['Nieznany poziom cen klienta', 'Karta klienta nie podaje poziomu cen. Sprawdź, czy wpisana cena jest właściwa.']);
    if (cl && !cl.individual) out.push(['Nie sprawdzono cen indywidualnych', 'Selly nie podało listy cen indywidualnych tego klienta. Możesz je sprawdzić na karcie klienta.']);
    return out.map(([t, tip]) => el('span', { class: 'on-tag warn tip', title: tip }, t));
  }

  function renderVariants() {
    variantBox.hidden = !st.variants.length;
    if (variantBox.hidden) { stockBox.hidden = true; return; }
    sel.replaceChildren(el('option', { value: '' }, '— wybierz wariant —'), ...st.variants.map(v => {
      const s = suggestFor(v);
      return el('option', { value: v.id }, [v.name + (v.isDefault ? ' (domyślny)' : ''), s.net == null ? '' : zl(s.net), v.stock == null ? 'stan nieznany' : v.stock > 0 ? 'stan: ' + v.stock : 'brak na stanie'].filter(Boolean).join(' · '));
    }));
    sel.value = st.vid;
    const v = variant(), q = o.qty();
    const msg = !v ? '' : v.stock == null ? 'Selly nie podało stanu tego wariantu.' : v.stock <= 0 ? 'Tego wariantu nie ma na stanie. Możesz go dodać, ale najpierw sprawdź dostępność.' : q > v.stock ? 'Na stanie jest tylko ' + v.stock + ' szt. tego wariantu.' : '';
    stockBox.hidden = !msg; stockBox.textContent = msg;
  }

  function renderSource(s) {
    if (st.load === 'wait') { srcBox.replaceChildren(el('span', { class: 'muted' }, flagged ? 'Wczytuję warianty i ceny…' : 'Sprawdzam cenę…')); details.hidden = true; return; }
    const retry = () => el('button', { type: 'button', class: 'secondary small-btn wp-retry', onclick: load }, 'Spróbuj ponownie');
    if (check() === 'error') { srcBox.replaceChildren(el('span', { class: 'wp-err' }, 'Nie udało się wczytać wariantów tego produktu.'), retry()); details.hidden = true; return; }
    if (check() === 'choose') { srcBox.replaceChildren(el('span', { class: 'muted' }, 'Wybierz wariant — panel pokaże jego cenę.')); details.hidden = true; return; }
    if (check() === 'price') {
      const pickPrice = (label, value, cls) => el('button', { type: 'button', class: 'secondary small-btn ' + cls, onclick: () => { put(value, num(o.read().disc) || 0); refresh(); o.onChange(); const b = srcBox.querySelector('button'); if (b) b.focus(); else sel.focus(); } }, label + ' ' + zl(value));
      srcBox.replaceChildren(el('div', { class: 'wp-choice', role: 'group', 'aria-label': 'Która cena?' }, el('span', { class: 'tip', title: 'Wariant ma inną cenę niż produkt. Wybierz jedną z nich albo wpisz własną w polu ceny.' }, 'Która cena? *'),
        pickPrice('Cena wariantu', variant().price, 'wp-pvar'), st.product.price == null ? null : pickPrice('Cena produktu', st.product.price, 'wp-pprod')));
      details.hidden = true; return;
    }
    const state = priceState(o.read(), s, start);
    const use = (p, d, cls) => el('button', { type: 'button', class: 'secondary small-btn ' + cls, title: 'Wpisuje tę cenę w pozycji', onclick: () => { put(p, d); refresh(); o.onChange(); const b = srcBox.querySelector('button'); if (b) b.focus(); } }, 'Zastosuj');
    const hint = (text, value, btn) => el('span', { class: 'wp-hint' }, el('span', null, text + ': ', el('strong', null, zl(value))), btn);
    srcBox.replaceChildren(...[
      el('span', { class: 'wp-now' }, 'Cena: ' + (state === 'match' ? sourceText(s) : state === 'offer' ? offerText(s.offer) : state === 'start' ? 'z katalogu' : 'zmieniona')),
      ...warnings(s),
      state !== 'match' && s.net != null ? hint(hintText(s), s.net, use(s.price, s.disc, 'wp-apply')) : null,
      s.offer && state !== 'offer' ? hint(s.offer.kind === 'qty' ? 'Rabat za ilość od ' + s.offer.min + ' szt.' : 'Cena indywidualna klienta na ten produkt', s.offer.price, use(s.offer.price, 0, 'wp-offer')) : null,
      st.load === 'error' ? retry() : null].filter(Boolean));
    renderWhy(s);
  }

  function renderWhy(s) {
    const cl = o.client(), v = variant(), rows = [];
    const b = suggest({ product: st.product, variant: v, client: cl && { ...cl, individual: null }, tiers: st.group && st.group.tiers, qty: o.qty() });   // bez ceny indywidualnej: ile dałby sam poziom
    const add = (k, val) => rows.push(el('dt', null, k), el('dd', null, val));
    add(v ? 'Cena detaliczna wariantu' : 'Cena detaliczna', v && v.price != null ? zl(v.price) : st.product.price == null ? 'brak' : zl(st.product.price));
    if (cl) {
      add('Poziom cen klienta', cl.discount > 0 ? 'rabat indywidualny ' + String(cl.discount).replace('.', ',') + '%' : cl.level == null ? 'brak danych' : levelName(cl.level));
      if (cl.level > 0 && !cl.discount) add('Cena tego poziomu', b.kind === 'level' ? zl(b.price) : st.levelsKnown ? 'brak' : 'nie sprawdzono');
      const ip = cl.individual && cl.individual.get(String(row.id));
      add('Cena indywidualna', !cl.individual ? 'nie sprawdzono' : ip != null ? zl(ip) : 'brak');
    } else add('Klient', 'bez konta — cena detaliczna');
    if (st.product.groupId) add('Rabat za ilość', !st.group ? 'produkt ma grupę rabatową, ale panel nie zna jej progów — sprawdź w „Grupach rabatowych”' : s.kind === 'individual' || s.kind === 'discount' ? 'nie jest łączony z ceną tego klienta — sprawdź w Selly' : b.offer ? 'od ' + b.offer.min + ' szt.: ' + zl(b.offer.price) : 'przy tej liczbie sztuk brak');
    why.replaceChildren(...rows); details.hidden = false;
  }

  /** Po zmianie klienta, ilości, wariantu lub pól ceny: odświeża podpowiedzi (pól ceny nie zmienia). */
  function refresh() {
    const s = suggestFor(variant());
    renderVariants(); renderSource(s);
  }

  async function load() {
    const my = ++st.seq;
    st.load = 'wait'; refresh();
    try {
      const r = await api('products:get', { id: row.id, pick: true });
      if (my !== st.seq) return;
      if (!r || !r.product) throw new Error('brak danych produktu');
      st.product = productTerms(r.product); st.levelsKnown = true; st.group = r.group || null;
      if (r.variantsError && flagged) throw new Error('brak wariantów');
      st.variants = variantList(r.variants);
      if (flagged && (r.variants || []).length && !st.variants.length) throw new Error('warianty bez numerów');   // nie dodajemy po cichu bez wariantu
      if (!st.variants.some(v => v.id === st.vid)) st.vid = st.variants.length === 1 ? st.variants[0].id : '';
      st.load = 'ok';
    } catch (e) { if (my !== st.seq) return; st.load = 'error'; }
    refresh(); o.onChange();
  }

  load();
  return {
    node, refresh, check, variantId: () => (variant() ? st.vid : ''), variantName: () => (variant() ? variant().name : ''), hasVariants: () => flagged || st.variants.length > 0,
    /** Użytkownik zmienił cenę w polu — liczy się jako wybór ceny. */
    typed: () => { st.typed = true; st.clicked = false; refresh(); },
    /** Czy podpowiedź różni się od wpisanej ceny (do „Zastosuj przy wszystkich”; przyjęty rabat za ilość zostaje). */
    pending: () => { const s = suggestFor(variant()); return st.load === 'ok' && !check() && s.net != null && ['start', 'other'].includes(priceState(o.read(), s, start)); },
    apply: () => { const s = suggestFor(variant()); if (s.net != null) { put(s.price, s.disc); refresh(); } },
    setId: id => { sel.id = id; }, focus: () => sel.focus(),
  };
}

/** Komunikat blokujący zapis pozycji ('' = można zapisać). */
export const PICK_MSG = { wait: 'panel wczytuje warianty i cenę — spróbuj za chwilę.', error: 'nie wczytano wariantów — kliknij „Spróbuj ponownie” przy pozycji.', choose: 'wybierz wariant.', price: 'wybierz cenę wariantu albo produktu (możesz też wpisać własną).' };
