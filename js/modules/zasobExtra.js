// Dodatki ekranu zasobu (zasob.js): składniki zestawu, podgląd logo, moderacja opinii (przyciski w wierszu).
// Osobny plik, żeby zasob.js został czytelny; każdy element dostaje dane i wywołania z zasob.js.
import { el, emptyState, debounce, flash, money } from '../core/ui.js?v=56c844f7';
import { askConfirm } from '../core/confirm.js?v=56c844f7';
import { api } from '../core/client.js?v=56c844f7';
import { imageUploadCard } from '../core/imageUpload.js?v=56c844f7';

const num = v => (v === '' || v == null || !isFinite(Number(v)) ? 0 : Number(v));
const variantLabel = v => (Array.isArray(v.features) ? v.features.map(x => (x && x.name ? x.name + ': ' : '') + (x && x.value != null ? x.value : '')).filter(Boolean).join(', ') : '')
  || (typeof v.name === 'string' && v.name) || 'Wariant ' + (v.variant_id != null ? v.variant_id : v.id);
const fmtQty = v => (v == null ? '—' : String(Math.round(Number(v) * 1000) / 1000));

/** Logo / obrazek tylko z adresu http(s) — inne wartości (np. javascript:) nie trafiają do src. */
export function imageBox(url) {
  const u = String(url || '');
  if (!/^https?:\/\//i.test(u)) return el('div', { class: 'muted zs-img-none' }, 'Brak logo');
  return el('div', { class: 'zs-img' }, el('img', { src: u, alt: 'Logo producenta', loading: 'lazy', referrerpolicy: 'no-referrer' }),
    el('div', { class: 'muted zs-img-url', title: u }, u.length > 70 ? u.slice(0, 70) + '…' : u));
}

/**
 * Karta „Składniki zestawu”: tabela składników z nazwą, stanem i ilością w zestawie (edycja ilości, zwiększania, usuwanie),
 * wiersz dodawania z wyszukiwarką produktów oraz podsumowanie: ile zestawów da się złożyć ze stanów i ile wynosi suma cen składników.
 * data = odpowiedź res:get (items z polami _name/_stock/_can, setStock, item).
 */
export function setComponentsCard(id, data, reload) {
  const items = data.items || [], st = data.setStock || {}, set = data.item || {};
  const host = el('div', { class: 'card zs-sec', id: 'zsItems' });
  const sum = items.reduce((a, it) => a + num(it.quantity) * num(it._price), 0);
  const priceInfo = Number(set.price_type) === 1 ? 'Cena zestawu liczona ze składników (z rabatem).'
    : (sum > 0 && num(set.price) > 0 ? 'Suma cen składników: ' + money(sum) + ' · cena zestawu: ' + money(set.price) + (sum > num(set.price) ? ' (oszczędność klienta: ' + money(sum - num(set.price)) + ')' : '') : '');
  const lim = items.find(it => String(it.product_id) === String(st.limiting));
  const stockLine = !items.length ? 'Zestaw nie ma jeszcze składników — dodaj je poniżej.'
    : st.max == null ? 'Nie znam stanów składników z kopii produktów — liczy je Selly (pole „Stan”).'
      : 'Ze stanów składników można złożyć maksymalnie ' + st.max + ' zestawów' + (lim && lim._name ? ' — ogranicza „' + lim._name + '”' : '') + (st.partial ? ' (nie licząc wariantów i produktów spoza kopii)' : '') + '. Stan zestawu liczy Selly.';

  const msg = el('div', { role: 'status', class: 'zs-item-msg muted' });
  const rowFor = it => {
    const q = el('input', { type: 'number', step: 'any', min: '0', value: String(it.quantity == null ? 1 : it.quantity), 'aria-label': 'Ilość w zestawie', title: 'Ile sztuk tego produktu wchodzi do jednego zestawu', class: 'zs-pos' });
    const inc = el('input', { type: 'checkbox', checked: Number(it.allow_increase) ? true : null, 'aria-label': 'Klient może zwiększyć ilość', title: 'Klient może zwiększyć ilość tego składnika przy zamawianiu zestawu' });
    const btn = el('button', { type: 'button', class: 'secondary', write: 'zestawy', title: 'Zapisuje ilość i ustawienia tego składnika w Selly' }, 'Zapisz');
    btn.addEventListener('click', async () => {
      if (!(num(q.value) > 0)) { msg.textContent = 'Ilość musi być większa od zera.'; return; }
      btn.disabled = true;
      try { await api('res:itemSave', { res: 'zestawy', id, itemId: it.id, fields: { quantity: num(q.value), allow_increase: inc.checked ? 1 : 0 } }); flash('', 'Zapisano składnik'); reload(); }
      catch (e) { btn.disabled = false; msg.textContent = 'Błąd: ' + ((e && e.message) || ''); }
    });
    const del = el('button', { type: 'button', class: 'secondary danger', write: 'zestawy', title: 'Usuwa składnik z zestawu w Selly (sam produkt zostaje w sklepie)' }, 'Usuń');
    del.addEventListener('click', async () => {
      if (!await askConfirm('Usunąć „' + (it._name || 'produkt ' + it.product_id) + '” z zestawu? Sam produkt zostanie w sklepie.', { title: 'Usunąć produkt z zestawu?', confirmLabel: 'Usuń', danger: true })) return;
      del.disabled = true;
      try { await api('res:itemDelete', { res: 'zestawy', id, itemId: it.id }); flash('', 'Usunięto składnik'); reload(); }
      catch (e) { del.disabled = false; msg.textContent = 'Błąd: ' + ((e && e.message) || ''); }
    });
    const isLim = String(it.product_id) === String(st.limiting) && items.length > 1;
    return el('tr', { 'data-item': String(it.id), class: isLim ? 'zs-limit' : null },
      el('td', null, el('a', { href: '#/produkty/' + encodeURIComponent(it.product_id), class: 'cell-name', title: 'Otwórz kartę produktu' }, it._name || ('Produkt ' + it.product_id)),
        el('div', { class: 'cell-sub' }, (it._code ? it._code + ' · ' : '') + 'ID ' + it.product_id + (Number(it.variant_id) ? ' · wariant ' + it.variant_id : ''))),
      el('td', { class: 'n' }, q), el('td', { class: 'n' }, inc),
      el('td', { class: 'n nw' }, it._stock == null ? '—' : fmtQty(it._stock)),
      el('td', { class: 'n nw', title: isLim ? 'To najmniejsza wartość — ten składnik ogranicza liczbę zestawów' : null }, it._can === undefined ? '—' : String(it._can) + (isLim ? ' ◄' : '')),
      el('td', { class: 'n nw' }, it._price == null ? '—' : money(it._price)),
      el('td', { class: 'n nw' }, it._price == null ? '—' : money(num(it._price) * num(it.quantity))),
      el('td', { class: 'nw' }, btn, ' ', del));
  };

  // wiersz dodawania: wyszukiwarka produktów (kopia katalogu w D1 — bez zapytań do Selly)
  const search = el('input', { type: 'search', id: 'zsCompSearch', placeholder: 'Szukaj produktu: nazwa, kod, EAN lub ID', 'aria-label': 'Szukaj produktu do dodania', title: 'Wpisz co najmniej 2 znaki — pokażę pasujące produkty z katalogu' });
  const pick = el('select', { id: 'zsCompPick', 'aria-label': 'Wybierz produkt', title: 'Wybierz produkt do dodania do zestawu', disabled: true }, el('option', { value: '' }, '— najpierw wyszukaj —'));
  const qty = el('input', { type: 'number', id: 'zsCompQty', step: 'any', min: '0', value: '1', 'aria-label': 'Ilość', title: 'Ile sztuk w jednym zestawie', class: 'zs-pos' });
  const variant = el('select', { id: 'zsCompVar', 'aria-label': 'Wariant', title: 'Wariant wybranego produktu', disabled: true }, el('option', { value: '0' }, 'bez wariantu'));
  const incAdd = el('input', { type: 'checkbox', id: 'zsCompInc', 'aria-label': 'Klient może zwiększyć ilość', title: 'Klient może zwiększyć ilość tego składnika przy zamawianiu zestawu' });
  const add = el('button', { type: 'button', class: 'primary', write: 'zestawy', id: 'zsCompAdd', disabled: true, title: 'Dodaje wybrany produkt do zestawu w Selly' }, 'Dodaj składnik');
  const more = el('details', { class: 'zs-comp-more' });
  const resetVariant = () => { variant.replaceChildren(el('option', { value: '0' }, 'bez wariantu')); variant.disabled = true; };
  let variantSeq = 0;
  /** Po wyborze produktu pobiera jego warianty z Selly; „Dodaj” odblokowuje dopiero, gdy je znamy. */
  async function loadVariants(productId) {
    const my = ++variantSeq;
    resetVariant(); add.disabled = true;
    if (!productId) return;
    msg.textContent = 'Sprawdzam warianty produktu…';
    try {
      const r = await api('products:get', { id: productId });
      if (my !== variantSeq) return;
      if (r.variantsError) throw new Error(r.variantsError);
      const list = r.variants || [];
      variant.append(...list.map(v => el('option', { value: String(v.variant_id != null ? v.variant_id : v.id) }, variantLabel(v))));
      variant.disabled = !list.length;
      if (list.length) more.open = true;
      msg.textContent = list.length ? 'Ten produkt ma warianty — sprawdź, który wariant dodajesz.' : '';
      add.disabled = false;
    } catch (e) {
      if (my !== variantSeq) return;
      msg.textContent = 'Nie udało się sprawdzić wariantów produktu — wybierz go ponownie za chwilę. (' + ((e && e.message) || 'błąd') + ')';
      pick.value = '';
    }
  }
  let found = [], findSeq = 0;
  search.addEventListener('input', debounce(async () => {
    const q = search.value.trim(), my = ++findSeq;
    variantSeq++; resetVariant();
    if (q.length < 2) { pick.replaceChildren(el('option', { value: '' }, '— najpierw wyszukaj —')); pick.disabled = true; add.disabled = true; return; }
    try {
      const r = await api('products:list', { q, page: 1, pageSize: 20 });
      if (my !== findSeq) return;   // starsza odpowiedź: lista wyboru zmieniłaby się pod wybranym już produktem
      found = (r.rows || []).filter(x => String(x.id) !== String(id));
      pick.replaceChildren(el('option', { value: '' }, found.length ? '— wybierz (' + found.length + ') —' : '— brak wyników —'),
        ...found.map(x => el('option', { value: String(x.id) }, x.name + (x.code ? ' (' + x.code + ')' : '') + ' · stan ' + fmtQty(x.qty))));
      pick.disabled = !found.length;
    } catch (e) { if (my !== findSeq) return; pick.replaceChildren(el('option', { value: '' }, 'Nie udało się wyszukać')); }
    add.disabled = true;
  }, 300));
  pick.addEventListener('change', () => loadVariants(pick.value));
  add.addEventListener('click', async () => {
    if (!pick.value) return;
    if (!(num(qty.value) > 0)) { msg.textContent = 'Ilość musi być większa od zera.'; return; }
    if (items.some(it => String(it.product_id) === pick.value && String(it.variant_id || 0) === String(num(variant.value))) && !await askConfirm('Ten produkt jest już w zestawie. Dodać jeszcze raz?')) return;
    add.disabled = true;
    try { await api('res:itemSave', { res: 'zestawy', id, fields: { product_id: Number(pick.value), variant_id: num(variant.value), quantity: num(qty.value), allow_increase: incAdd.checked ? 1 : 0 } }); flash('', 'Dodano składnik'); reload(); }
    catch (e) { add.disabled = false; msg.textContent = 'Błąd: ' + ((e && e.message) || ''); }
  });

  more.append(el('summary', { title: 'Wariant produktu i zwiększanie ilości przez klienta' }, 'Więcej'),
    el('label', { class: 'field-inline' }, 'Wariant ', variant), el('label', { class: 'field-inline' }, incAdd, ' klient może zwiększyć ilość'));

  const th = (label, tip, n) => el('th', { class: n ? 'n' : null }, el('span', { title: tip, class: tip === label ? null : 'tip' }, label));
  host.replaceChildren(
    el('div', { class: 'card-head' }, el('h2', null, 'Składniki zestawu (' + items.length + ')'), el('div', { class: 'sub', id: 'zsSetStock' }, stockLine + (priceInfo ? ' ' + priceInfo : ''))),
    el('div', { class: 'table-wrap' }, el('table', { id: 'zsItemsTable' },
      el('thead', null, el('tr', null, th('Produkt', 'Składnik zestawu: nazwa, kod i numer produktu'), th('Ilość w zestawie', 'Ile sztuk tego produktu wchodzi do jednego zestawu', true),
        th('Zwiększanie', 'Czy klient może zwiększyć ilość tego składnika przy zamawianiu', true), th('Stan produktu', 'Dostępna ilość produktu (kopia katalogu w panelu OSA; stany wariantów nie są wliczone)', true),
        th('Wystarczy na', 'Ile zestawów da się złożyć z samego tego składnika (stan ÷ ilość w zestawie). Najmniejsza wartość ogranicza cały zestaw.', true),
        th('Cena szt.', 'Cena jednostkowa brutto składnika', true), th('Wartość', 'Ilość w zestawie × cena jednostkowa', true), th('Akcje', 'Zapisz zmianę ilości albo usuń składnik'))),
      el('tbody', null, items.length ? items.map(rowFor) : el('tr', null, emptyState({ text: 'Brak składników.', tag: 'td', colspan: 8 }))))),
    el('div', { class: 'zs-comp-add' }, el('h3', null, 'Dodaj składnik'),
      el('div', { class: 'zs-comp-row' }, search, pick, el('label', { class: 'field-inline', title: 'Ile sztuk w jednym zestawie' }, 'Ilość ', qty),
        more, add)),
    msg);
  return host;
}

/** Przycisk „Ukryj / Pokaż” opinii w wierszu listy (moderacja jednym kliknięciem); onDone(nowaWartość) po zapisie. */
export function reviewToggle(row, productId, onDone) {
  const on = row.active === true || row.active === 1 || row.active === '1';
  if (!productId) return el('span', { class: 'muted', title: 'Wpisz w filtrze „Produkt (ID)” numer jednego produktu, aby moderować jego opinie' }, on ? 'tak' : 'nie');
  const b = el('button', { type: 'button', write: 'opinie', class: 'secondary zs-rev-toggle', title: on ? 'Opinia jest widoczna w sklepie — kliknij, aby ją ukryć' : 'Opinia jest ukryta — kliknij, aby ją pokazać w sklepie' }, on ? 'Ukryj' : 'Pokaż');
  b.addEventListener('click', async ev => {
    ev.stopPropagation(); b.disabled = true;
    try { await api('res:save', { res: 'opinie', id: row.review_id, productId, fields: { active: on ? 0 : 1 } }); flash('', on ? 'Opinia ukryta' : 'Opinia jest widoczna'); onDone(on ? 0 : 1); }
    catch (e) { b.disabled = false; flash('', 'Nie udało się: ' + ((e && e.message) || 'błąd')); }
  });
  return el('span', { class: 'nw' }, el('span', { class: on ? 'tag ok' : 'muted' }, on ? 'tak' : 'nie'), ' ', b);
}

/**
 * Karta „Marża minimalna producenta” — zapis przez PUT /producers/{id}/margins (NIEZWERYFIKOWANE; Selly nie pozwala tej wartości odczytać,
 * więc pole startuje puste i zapisuje się tylko po wpisaniu). Rabaty wg poziomów cen są w sekcji „Marże wg poziomów cen” formularza.
 */
export function marginsCard(id, producerId, canEdit) {
  const inp = el('input', { type: 'text', inputmode: 'decimal', id: 'zsMarginMin', 'aria-label': 'Marża minimalna (%)', disabled: !canEdit, class: 'zs-pos', placeholder: 'np. 15',
    title: 'Najniższa dozwolona marża produktów tego producenta (%). Selly nie pozwala odczytać aktualnej wartości — wpisz nową, aby ją ustawić.' });
  const msg = el('div', { role: 'status' });
  const save = el('button', { type: 'button', class: 'secondary', write: id, id: 'zsMarginsSave', disabled: !canEdit, title: canEdit ? 'Ustawia marżę minimalną producenta w Selly' : 'Brak uprawnień do edycji' }, 'Ustaw marżę minimalną');
  save.addEventListener('click', async () => {
    if (!inp.value.trim()) { msg.replaceChildren(el('div', { class: 'notice warn' }, 'Wpisz wartość marży minimalnej.')); return; }
    const v = Number(inp.value.trim().replace(',', '.'));
    if (!isFinite(v)) { msg.replaceChildren(el('div', { class: 'notice warn' }, 'Wpisz liczbę, np. 15.')); inp.focus(); return; }
    // zwykła marża: jeden klik; okno tylko przy wartości, która wyłącza ochronę (0 i mniej) albo jest nie do wiary (100% i więcej)
    if ((v <= 0 || v >= 100) && !await askConfirm(v <= 0 ? 'Marża ' + inp.value.trim() + '% oznacza, że produkty tego producenta można sprzedawać bez zysku.' : 'Marża ' + inp.value.trim() + '% jest nietypowo wysoka. Sprawdź, czy przecinek jest w dobrym miejscu.', { title: 'Na pewno taka marża?', cancelLabel: 'Wróć i popraw', confirmLabel: 'Ustaw ' + inp.value.trim() + '%', id: 'zsMarginAsk' })) return;
    save.disabled = true;
    try { await api('res:marginsSave', { res: id, id: producerId, fields: { margin_minimal: inp.value.trim() } }); flash('', 'Zapisano marżę minimalną w Selly: ' + inp.value.trim() + '%'); msg.replaceChildren(); save.disabled = false; }
    catch (e) { save.disabled = false; msg.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, 'Nie udało się zapisać: ' + ((e && e.message) || 'błąd'))); }
  });
  return el('div', { class: 'card zs-sec', id: 'zsMargins' },
    el('div', { class: 'card-head' }, el('h2', null, 'Marża minimalna producenta'),
      el('div', { class: 'sub' }, 'Obecnej wartości Selly nie udostępnia. Zapis zastąpi ją nową; po zapisie sprawdź ją w Selly („Producenci — rabaty”), bo tej funkcji jeszcze nie potwierdziliśmy.')),
    el('div', { class: 'zs-margin-row' }, el('label', { class: 'field-inline', for: 'zsMarginMin' }, 'Marża minimalna (%)'), inp, save), msg);
}

/**
 * Karta „Logo” producenta: aktualne logo, wybór pliku z podglądem, okno potwierdzenia, wgranie przez res:logoUpload
 * (serwer sprawdza typ z zawartości, rozmiar, wymiary i limit wgrań). Ten sam komponent (core/imageUpload.js) nadaje się do zdjęć produktów.
 */
export function logoCard(id, producerId, currentUrl, canEdit) {
  return imageUploadCard({
    id: 'zsLogo', write: id, title: 'Logo', canEdit, currentUrl, alt: 'Logo producenta',
    sub: 'Plik PNG, JPG lub WebP do 5 MB. Przed wysłaniem zobaczysz podgląd i potwierdzisz zmianę.',
    confirmTitle: 'Zmienić logo producenta?', confirmText: 'Nowe logo zostanie wysłane do Selly i od razu pokaże się w sklepie.',
    upload: base64 => api('res:logoUpload', { res: id, id: producerId, base64, opId: 'logo-' + producerId + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) }),
  });
}

export const VALUES_MAX = 50;
/** Wklejona lista wartości (każda w osobnej linii) → { add: nowe bez powtórzeń, skip: już są w grupie albo dwa razy na liście, long: za długie }. Bez rozróżniania wielkości liter. */
export function parseValues(text, existing) {
  const seen = new Set((existing || []).map(x => String(x).trim().toLowerCase())), add = [], skip = [], long = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const v = line.replace(/\s+/g, ' ').trim(), k = v.toLowerCase();
    if (!v) continue;
    if (v.length > 100) long.push(v); else if (seen.has(k)) skip.push(v); else { seen.add(k); add.push(v); }
  }
  return { add, skip, long };
}
/**
 * „Dodaj kilka wartości naraz” (np. wszystkie rozmiary). Zapis po kolei, na końcu listy. Przy błędzie stop: niedodane zostają w polu.
 * o: { write, names: [nazwy z grupy], last: najwyższa kolejność albo null, save(fields) → Promise, done(), text: wpisane przed odświeżeniem, keep(text) }.
 */
export function valuesBox(o) {
  const ta = el('textarea', { id: 'zsManyText', rows: '6', 'aria-label': 'Nowe wartości, każda w osobnej linii', title: 'Każda wartość w osobnej linii, np. S, M, L, XL. Powtórzone i już istniejące pominiemy' });
  const info = el('p', { class: 'muted small', id: 'zsManyInfo', role: 'status' });
  const btn = el('button', { type: 'button', class: 'secondary', id: 'zsManyAdd', write: o.write, title: 'Dodaje wartości w Selly, w tej kolejności, na końcu listy' }, 'Dodaj wartości');
  ta.value = o.text || '';
  let busy = false;
  const show = msg => {
    const p = parseValues(ta.value, o.names), over = p.add.length > VALUES_MAX;
    btn.disabled = busy || !p.add.length || over || p.long.length > 0;
    btn.textContent = p.add.length ? 'Dodaj wartości (' + p.add.length + ')' : 'Dodaj wartości';
    info.textContent = msg || [p.long.length ? 'Za długa nazwa (najwyżej 100 znaków): ' + p.long[0].slice(0, 40) + '…' : '', over ? 'Naraz najwyżej ' + VALUES_MAX + ' wartości.' : '', p.skip.length ? 'Pominiemy, bo już są: ' + p.skip.slice(0, 5).join(', ') + (p.skip.length > 5 ? ' i ' + (p.skip.length - 5) + ' innych' : '') + '.' : ''].filter(Boolean).join(' ');
  };
  ta.addEventListener('input', () => { o.keep(ta.value); show(); });
  btn.addEventListener('click', async () => {
    const list = parseValues(ta.value, o.names).add; if (busy || !list.length) return;
    busy = true; ta.readOnly = true; let n = 0, err = '';
    for (const name of list) {
      show('Dodaję ' + (n + 1) + ' z ' + list.length + '…');
      try { await o.save({ name, ...(o.last == null ? {} : { position: o.last + n + 1 }) }); n++; } catch (e) { err = (e && e.message) || 'błąd'; break; }
    }
    busy = false; ta.readOnly = false; ta.value = list.slice(n).join('\n'); o.keep(ta.value);
    if (n) flash('', 'Dodane wartości: ' + n);
    if (n && !err) { o.done(); return; }
    show('Zatrzymano na „' + list[n] + '”: ' + err + ' Dodane: ' + n + '. Pozostałe są nadal w polu. Zanim ponowisz, sprawdź na liście, czy tej wartości już nie ma.');
    if (n) o.done(info.textContent);
  });
  show(o.msg);
  return el('details', { id: 'zsMany', open: o.text || o.msg ? true : null }, el('summary', { title: 'Np. wszystkie rozmiary albo kolory za jednym razem' }, 'Dodaj kilka wartości naraz'),
    el('label', { class: 'field' }, el('span', null, 'Każda wartość w osobnej linii'), ta), info, el('div', { class: 'ord-actions' }, btn));
}
