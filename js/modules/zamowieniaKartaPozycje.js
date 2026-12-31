
import { el, flash, money, dl, sellyLink, thumb } from '../core/ui.js?v=hcbe944f0c1e4';
import { allowRepeat, api, ctx } from '../core/client.js?v=h05b4f10cf3f5';
import { orderLink } from './zamowieniaKarta.js?v=h4465b3cc630d';
import { gw, r2, num, isMoney, fmtIn, str, EMPTY, previewBox } from './zamowieniaKartaDostawa.js?v=h806671574a20';
import { importRetry } from '../core/preload.js?v=ha4b14720bd97';
import { productPicker } from './wyszukiwarkaProduktu.js?v=had538efa7e24';
import { orderDue } from '../lib/payState.js?v=h7b888ba00e3f';

export const kartaSelly = () => import('./zamowieniaKartaSelly.js?v=h37eb3013e94d');
function itemDeleteButton(C, p) {
  if (!(ctx.boot && ctx.boot.isAdmin) || p.product_order_id == null) return null;
  const btn = gw(el('button', { type: 'button', class: 'secondary danger small-btn', id: 'ordItemDel-' + p.product_order_id,
    title: 'Usuwa tę pozycję z zamówienia w Selly (tylko administrator panelu; formularzem Selly, po potwierdzeniu). API Selly nie pozwala usuwać pozycji.' }, 'Usuń…'));
  btn.addEventListener('click', () => kartaSelly().then(m => m.deleteItem(C, p, money, btn)).catch(e => flash('', 'Nie udało się: ' + (e.message || 'błąd'), 'error')));
  return btn;
}



export { productPicker };



export function orderTotals(o) {
  const items = (o.products || []).reduce((a, p) => a + (isFinite(Number(p.price_total)) && p.price_total !== '' && p.price_total != null ? Number(p.price_total) : (Number(p.price_with_tax) || 0) * (Number(p.quantity) || 0)), 0);
  const delivery = Number(o.delivery_price) || 0, payment = Number(o.payment_price) || 0, discount = Number(o.discount_price) || 0, paid = Number(o.paid_price) || 0;
  const total = orderDue(items + delivery, payment, discount);
  return { items: r2(items), delivery, payment, discount, total, paid, diff: r2(total - paid) };
}



export function itemsCard(C) {
  const host = el('div', { class: 'card', id: 'ordItemsCard' });
  let editing = C.editDefault, rows = [], addOpen = false, show = { disc: true, cmt: true, wh: true };
  const discOf = p => { const b = Number(p.pricetax_without_discount) || 0, pr = Number(p.price_with_tax) || 0; return b > pr ? r2((1 - pr / b) * 100) : 0; };
  const sec = { host, dirty: () => editing && rows.some(r => r.fields()), render, setEditing: on => { editing = on; render(); } };
  const vatName = id => { const v = (C.meta.vat || []).find(x => String(x.id) === String(id)); return v ? v.name : (id == null || id === '' ? '—' : '#' + id); };

  function mkRow(p, idx) {
    const price0 = Number(p.price_with_tax) || 0, qty0 = Number(p.quantity) || 0;
    const hasBase = p.pricetax_without_discount != null && p.pricetax_without_discount !== '' && Number(p.pricetax_without_discount) > 0;
    const row = { p, base: hasBase ? Number(p.pricetax_without_discount) : price0, qty0, price0 };
    const disc0 = row.base > price0 ? r2((1 - price0 / row.base) * 100) : 0;
    row.disc0 = disc0;
    const pid = p.product_order_id;
    const tag = k => 'ordItem' + k + '-' + pid;
    row.qty = el('input', { type: 'text', inputmode: 'numeric', class: 'ord-in qty', id: tag('Qty'), value: String(qty0), 'aria-label': 'Nowa ilość: ' + (p.name || ''), title: 'Nowa ilość sztuk (liczba całkowita większa od 0)' });
    row.disc = el('input', { type: 'text', inputmode: 'decimal', class: 'ord-in disc', id: tag('Disc'), value: disc0 ? fmtIn(disc0) : '0', 'aria-label': 'Rabat %: ' + (p.name || ''), title: 'Rabat w procentach od ceny przed rabatem (' + money(row.base) + ' zł). Zmiana rabatu od razu przelicza cenę.' });
    row.price = el('input', { type: 'text', inputmode: 'decimal', class: 'ord-in price', id: tag('Price'), value: fmtIn(price0), 'aria-label': 'Cena brutto: ' + (p.name || ''), title: 'Cena jednostkowa brutto po rabacie. Zmiana ceny od razu przelicza rabat.' });
    row.vat = el('select', { class: 'ord-in vat', id: tag('Vat'), 'aria-label': 'Stawka VAT: ' + (p.name || ''), title: 'Stawka VAT pozycji' },
      el('option', { value: '' }, p.vat_rate_id == null || p.vat_rate_id === '' ? '—' : vatName(p.vat_rate_id)), (C.meta.vat || []).filter(v => String(v.id) !== String(p.vat_rate_id)).map(v => el('option', { value: String(v.id) }, v.name)));
    row.vat.value = '';
    if (p.vat_rate_id != null && p.vat_rate_id !== '') { row.vat.firstChild.value = String(p.vat_rate_id); row.vat.value = String(p.vat_rate_id); }
    row.comment = el('input', { type: 'text', class: 'ord-in cmt', id: tag('Cmt'), value: str(p.personel_comment), 'aria-label': 'Komentarz: ' + (p.name || ''), title: 'Wewnętrzny komentarz do pozycji (niewidoczny dla klienta)' });
    row.nv = el('td', { class: 'n nw ord-nv', 'data-label': 'Nowa wartość (zł)' });
    row.err = el('div', { class: 'ord-warn err', hidden: true });
    const calc = () => { const q = parseInt(row.qty.value, 10), pr = num(row.price.value); row.nv.textContent = q > 0 && isMoney(row.price.value) ? money(q * pr) : '—'; };
    row.disc.addEventListener('input', () => { const d = num(row.disc.value); if (row.disc.value.trim() !== '' && isFinite(d) && d >= 0 && d <= 100) { row.price.value = fmtIn(row.base * (1 - d / 100)); } after(); });
    row.price.addEventListener('input', () => {
      if (isMoney(row.price.value)) { const pr = num(row.price.value); if (pr > row.base) row.base = pr; row.disc.value = row.base > 0 ? fmtIn((1 - pr / row.base) * 100) : '0'; } after();
    });
    for (const x of [row.qty, row.vat, row.comment]) { x.addEventListener('input', after); x.addEventListener('change', after); }
    function after() { calc(); row.tr.classList.toggle('chg', !!row.fields()); updateFoot(); sec.onChange && sec.onChange(); }
    row.fields = () => {
      const f = {}, q = parseInt(row.qty.value, 10), pr = num(row.price.value);
      if (String(q) === row.qty.value.trim() && q > 0 && q !== qty0) f.quantity = q;
      if (isMoney(row.price.value) && r2(pr) !== r2(price0)) { f.price_with_tax = r2(pr); if (!hasBase || r2(row.base) !== r2(Number(p.pricetax_without_discount))) f.pricetax_without_discount = r2(row.base); }
      if (row.vat.value !== '' && row.vat.value !== String(p.vat_rate_id == null ? '' : p.vat_rate_id)) f.vat_rate_id = Number(row.vat.value);
      if (row.comment.value.trim() !== str(p.personel_comment)) f.personel_comment = row.comment.value.trim();
      return Object.keys(f).length ? f : null;
    };
    row.invalid = () => {
      const q = parseInt(row.qty.value, 10);
      if (!(String(q) === row.qty.value.trim() && q > 0)) return 'Ilość musi być liczbą całkowitą większą od 0 (usunięcie pozycji — w panelu Selly).';
      if (!isMoney(row.price.value)) return 'Cena musi być liczbą nieujemną, np. 12,50.';
      const d = num(row.disc.value); if (!isFinite(d) || d < 0 || d > 100) return 'Rabat musi być między 0 a 100%.';
      return '';
    };

    const ph = editing ? null : el('span', { class: 'ord-it-ph' });
    row.photo = () => { if (ph) ph.replaceChildren(thumb(C.photos.get(String(p.product_id)) || '', p.name, 44)); };
    row.photo();
    const sub = [p.producer_code || p.symbol, textFeat(p.variant_features)].filter(Boolean).join(' · ');
    const nm = el('div', { class: 'ord-it-name' }, ph, el('div', { class: 'ord-it-txt' }, el('div', { class: 'cell-name' }, p.name || '—'),
      sub ? el('div', { class: 'cell-sub' }, sub) : null, row.err,
      editing ? itemDeleteButton(C, p) : null));
    row.tr = el('tr', { 'data-pid': pid },
      el('td', { class: 'n ord-it-nr' }, String(idx + 1)), el('td', { class: 'ord-it-prod' }, nm), el('td', { class: 'n', 'data-label': 'Ilość' }, str(p.quantity)),
      editing ? el('td', { 'data-label': 'Nowa ilość' }, row.qty) : null,
      editing ? el('td', { 'data-label': 'Rabat %' }, row.disc) : show.disc ? el('td', { class: 'n', 'data-label': 'Rabat' }, disc0 ? fmtIn(disc0) + '%' : '') : null,
      editing ? el('td', { 'data-label': 'Cena brutto (zł)' }, row.price) : el('td', { class: 'n nw', 'data-label': 'Cena brutto (zł)' }, money(p.price_with_tax)),
      editing ? el('td', { 'data-label': 'VAT' }, row.vat) : el('td', { 'data-label': 'VAT' }, vatName(p.vat_rate_id)),
      el('td', { class: 'n nw ord-it-val', 'data-label': 'Wartość (zł)' }, money(p.price_total)),
      editing ? row.nv : null,
      editing ? el('td', { 'data-label': 'Komentarz' }, row.comment) : show.cmt ? el('td', { 'data-label': 'Komentarz' }, str(p.personel_comment)) : null,
      show.wh ? el('td', { 'data-label': 'Magazyn wg Selly' }, (p.warehouses || []).map(w => (w.name || w.warehouse_id) + ' × ' + w.quantity).join(', ')) : null);
    calc();
    return row;
  }
  const textFeat = v => (v == null ? '' : typeof v === 'object' ? (Array.isArray(v) ? v.map(textFeat).filter(Boolean).join(', ') : Object.values(v).map(textFeat).filter(Boolean).join(', ')) : String(v));

  let foot = null;
  function updateFoot() {
    if (!foot) return;
    const saved = orderTotals(C.o).items;
    const nu = rows.reduce((a, r) => { const q = parseInt(r.qty.value, 10), pr = num(r.price.value); return a + (q > 0 && isMoney(r.price.value) ? q * pr : (Number(r.p.price_total) || 0)); }, 0);
    const changed = editing && rows.some(r => r.fields());
    const tail = (show.cmt ? 1 : 0) + (show.wh ? 1 : 0);
    foot.replaceChildren(el('td', { colspan: String(editing ? 7 : 5 + (show.disc ? 1 : 0)), class: 'n ord-it-sumlbl' }, el('strong', null, 'Razem pozycje')), el('td', { class: 'n nw' }, el('strong', { id: 'ordItemsSum' }, money(saved))),
      editing ? el('td', { class: 'n nw', title: 'Suma pozycji po wprowadzonych (jeszcze niezapisanych) zmianach' }, changed ? el('strong', { id: 'ordItemsNew' }, money(r2(nu))) : '') : null, tail ? el('td', { colspan: String(tail), class: 'ord-it-tail' }) : null);
  }


  function diffRows(r) {
    const f = r.fields() || {}, nm = r.p.name || ('Pozycja ' + r.p.product_order_id), out = [];
    if ('quantity' in f) out.push([nm + ' — ilość', String(r.qty0), String(f.quantity)]);
    if ('price_with_tax' in f) {
      const d = num(r.disc.value);
      if (isFinite(d) && r2(d) !== r2(r.disc0)) out.push([nm + ' — rabat', fmtIn(r.disc0) + '%', fmtIn(d) + '%']);
      out.push([nm + ' — cena brutto', money(r.price0) + ' zł', money(f.price_with_tax) + ' zł']);
    }
    if ('vat_rate_id' in f) out.push([nm + ' — VAT', vatName(r.p.vat_rate_id), vatName(f.vat_rate_id)]);
    if ('personel_comment' in f) out.push([nm + ' — komentarz', str(r.p.personel_comment) || EMPTY, f.personel_comment || EMPTY]);
    return out;
  }
  const lockInputs = on => {
    for (const r of rows) for (const x of [r.qty, r.disc, r.price, r.vat, r.comment]) x.disabled = on;
    for (const x of host.querySelectorAll('#ordBulkItems input, #ordBulkItems select, #ordBulkItems button')) x.disabled = on;
  };


  function preview(actions, pv, box) {
    const todo = rows.filter(r => r.fields());
    let bad = 0;
    for (const r of todo) { const m = r.invalid(); r.err.hidden = !m; r.err.textContent = m; if (m) bad++; }
    if (bad) { flash('', 'Popraw zaznaczone pozycje, aby zapisać'); return; }
    if (!todo.length) return;
    box.hidden = true; lockInputs(true); actions.hidden = true; pv.hidden = false;
    pv.replaceChildren(previewBox('items', todo.flatMap(diffRows), {
      note: todo.length > 1 ? el('p', { class: 'muted small' }, 'Selly zapisuje pozycje po jednej (' + todo.length + ' zapisy). Jeśli któraś się nie zapisze, pokażemy którą.') : null,
      onBack: () => { pv.hidden = true; pv.replaceChildren(); actions.hidden = false; lockInputs(false); },
      onConfirm: () => runSave(todo),
    }));
  }

  async function runSave(todo) {
    let fails = [], done = 0, unsure = [];
    for (const r of todo) {
      const id = String(r.p.product_order_id), fields = r.fields(), nm = r.p.name || id;
      try { await api('orders:updateItem', { id: C.id, productOrderId: id, fields }); done++; } catch (e) { if (e && e.uncertain) unsure.push({ id, fields, nm }); else fails.push(nm + ' — ' + (e.message || 'błąd')); }
    }
    if (unsure.length) {
      try {
        const r = await api('orders:get', { id: C.id, events: false, fresh: true });
        if (r.liveError || !r.order) throw new Error('');
        const now = new Map((r.order.products || []).map(p => [String(p.product_order_id), p]));
        const is = u => { const p = now.get(u.id); return !!p && Object.entries(u.fields).every(([k, v]) => (isFinite(num(v)) && str(v) !== '' ? r2(num(p[k])) === r2(num(v)) : str(p[k]) === str(v))); };
        for (const u of unsure) { if (is(u)) done++; else fails.push(u.nm + ' — nie zapisało się (sprawdziliśmy to w Selly)'); }
        unsure = [];
      } catch (e) { for (const u of unsure) fails.push(u.nm + ' — bez potwierdzenia z Selly'); }
    }
    if (!done && !unsure.length) throw new Error(fails.join('; '));
    flash('', 'Pozycje: zapisano ' + done + ' z ' + todo.length + (fails.length ? ', błędy: ' + fails.length : ''));
    let fresh = true;
    try { await C.refresh(); } catch (e) { fresh = false;  }
    editing = C.editDefault; render();
    if (fails.length) { const b = host.querySelector('#ordItemsMsg'); if (b) { b.hidden = false; b.replaceChildren(el('strong', null, unsure.length ? 'Bez potwierdzenia zapisu: ' + fails.length + ' z ' + todo.length + ' pozycji. ' + (fresh ? 'Tabela poniżej pokazuje aktualne wartości z Selly — porównaj je, zanim zapiszesz ponownie:' : 'Otwórz zamówienie ponownie i sprawdź wartości, zanim zapiszesz jeszcze raz:')
      : 'Nie zapisano ' + fails.length + ' z ' + todo.length + ' pozycji:'), el('ul', null, fails.map(f => el('li', null, f)))); } }
  }


  function bulkTools() {
    const disc = el('input', { type: 'text', inputmode: 'decimal', id: 'ordBulkDisc', class: 'ord-in disc', placeholder: '%', 'aria-label': 'Rabat % dla wszystkich pozycji' });
    const vat = el('select', { id: 'ordBulkVat', class: 'ord-in vat', 'aria-label': 'Stawka VAT dla wszystkich pozycji' }, el('option', { value: '' }, '— wybierz —'), (C.meta.vat || []).map(v => el('option', { value: String(v.id) }, v.name)));
    const fire = (x, ev) => x.dispatchEvent(new Event(ev, { bubbles: true }));
    return el('details', { class: 'ord-bulk-items', id: 'ordBulkItems' },
      el('summary', { title: 'Ustaw ten sam rabat albo tę samą stawkę VAT we wszystkich pozycjach naraz. Pola wypełnią się od razu, a zapis — jak zwykle, po podglądzie zmian.' }, 'Zmień wszystkie pozycje naraz ▾'),
      el('div', { class: 'ord-add-row' },
        el('label', { class: 'ord-f' }, el('span', { class: 'ord-f-l tip', title: 'Rabat w procentach liczony od ceny przed rabatem każdej pozycji' }, 'Rabat % na wszystkie'), disc),
        el('button', { type: 'button', class: 'secondary small-btn', id: 'ordBulkDiscApply', title: 'Wpisuje ten rabat we wszystkich pozycjach i przelicza ich ceny', onclick: () => {
          const d = num(disc.value);
          if (disc.value.trim() === '' || !isFinite(d) || d < 0 || d > 100) { flash('', 'Rabat musi być liczbą od 0 do 100'); return; }
          for (const r of rows) { r.disc.value = fmtIn(d); fire(r.disc, 'input'); }
        } }, 'Przelicz'),
        el('label', { class: 'ord-f' }, el('span', { class: 'ord-f-l' }, 'VAT na wszystkie'), vat),
        el('button', { type: 'button', class: 'secondary small-btn', id: 'ordBulkVatApply', title: 'Ustawia wybraną stawkę VAT we wszystkich pozycjach (kwoty netto przeliczy Selly)', onclick: () => {
          if (!vat.value) { flash('', 'Wybierz stawkę VAT'); return; }
          for (const r of rows) { if (![...r.vat.options].some(o => o.value === vat.value)) r.vat.append(el('option', { value: vat.value }, vatName(vat.value))); r.vat.value = vat.value; fire(r.vat, 'change'); }
        } }, 'Ustaw')));
  }

  function addPanel() {
    const box = el('div', { class: 'ord-add', id: 'ordAddBox' });
    const picked = el('div', { class: 'ord-add-form', hidden: true });
    let pick = null;
    let cid = null;

    let lib = null, libJob = null, terms = null, choice = 0;
    const loadLib = () => (libJob = libJob || importRetry(() => import('./wyborProduktu.js?v=h7daef8120fe3'), import.meta.url).then(m => {
      lib = m;

      const client = () => {
        const now = C.row && C.row.clientId;
        if (now && now === cid) return;
        cid = now; terms = !cid && Number(C.o.user_id) > 0 ? m.UNKNOWN_TERMS : null;
        if (cid) m.loadClientTerms(cid).catch(() => m.UNKNOWN_TERMS).then(t => { terms = t; if (pick) pick.refresh(); });
        if (pick) pick.refresh();
      };
      client();
      if (!C.row) C.onRow.push(client);
    }, e => { libJob = null; throw e; }));
    loadLib().catch(() => {  });
    const wait = el('div', { class: 'muted small', id: 'ordAddWait', role: 'status', hidden: true });
    async function choose(p) {
      const my = ++choice;
      if (!lib) {
        picked.hidden = true; wait.hidden = false; wait.textContent = 'Wczytuję formularz pozycji…';
        try { await loadLib(); } catch (e) {
          if (my === choice) wait.replaceChildren('Nie udało się wczytać formularza pozycji. Sprawdź połączenie z internetem. ', el('button', { type: 'button', class: 'secondary small-btn', id: 'ordAddRetry', onclick: () => choose(p) }, 'Spróbuj ponownie'));
          return;
        }
        if (my !== choice) return;
      }
      wait.hidden = true; showForm(p);
    }
    let prod = null;
    const picker = productPicker({ id: 'ordAddSearch', onPick: p => { choose(p); } });
    function showForm(p) {
      prod = p; picked.hidden = false;
      qty.value = '1'; price.value = p.price != null && p.price !== '' ? fmtIn(Number(p.price)) : ''; cmt.value = ''; vat.value = '';
      title.textContent = p.name + (p.code ? ' (' + p.code + ')' : '');
      pick = lib.itemPick({ product: p, prefs: C.meta.prefs, netOnly: true, client: () => terms, qty: () => parseInt(qty.value, 10) || 0, read: () => ({ price: price.value, disc: '' }), write: v => { price.value = v.price; }, onChange: () => {} });
      pick.setId('ordAddVariant'); pickHost.replaceChildren(pick.node);
      err.hidden = true; qty.focus();
    }
    const title = el('strong', { id: 'ordAddName' });
    const pickHost = el('div');
    const qty = el('input', { type: 'text', inputmode: 'numeric', id: 'ordAddQty', class: 'ord-in qty', value: '1', 'aria-label': 'Ilość', oninput: () => { if (pick) pick.refresh(); } });
    const price = el('input', { type: 'text', inputmode: 'decimal', id: 'ordAddPrice', class: 'ord-in price', 'aria-label': 'Cena brutto', title: 'Cena brutto za sztukę — domyślnie cena produktu; puste = cena z Selly', oninput: () => { if (pick) pick.typed(); } });
    const vat = el('select', { id: 'ordAddVat', class: 'ord-in vat', 'aria-label': 'Stawka VAT', title: 'Puste = stawka domyślna produktu w Selly' }, el('option', { value: '' }, 'domyślna'), (C.meta.vat || []).map(v => el('option', { value: String(v.id) }, v.name)));
    const cmt = el('input', { type: 'text', id: 'ordAddCmt', class: 'ord-in cmt', placeholder: 'Komentarz (opcjonalnie)', 'aria-label': 'Komentarz do pozycji' });
    const err = el('div', { class: 'notice error', role: 'alert', hidden: true });
    const submit = gw(el('button', { type: 'button', class: 'primary', id: 'ordAddSubmit', onclick: async () => {
      const q = parseInt(qty.value, 10);
      if (!(String(q) === qty.value.trim() && q > 0)) { err.textContent = 'Ilość musi być liczbą całkowitą większą od 0.'; err.hidden = false; return; }
      const block = pick.check();
      if (block) { err.textContent = 'Nie dodano: ' + lib.PICK_MSG[block]; err.hidden = false; return; }
      if (price.value.trim() !== '' && !isMoney(price.value)) { err.textContent = 'Cena musi być liczbą nieujemną.'; err.hidden = false; return; }
      const fields = { product_id: Number(prod.id), quantity: q };
      if (pick.variantId()) fields.variant_id = Number(pick.variantId());
      if (price.value.trim() !== '') fields.price_with_tax = r2(num(price.value));
      if (vat.value) fields.vat_rate_id = Number(vat.value);
      if (cmt.value.trim()) fields.personel_comment = cmt.value.trim();
      submit.disabled = true; err.hidden = true;
      try { await api('orders:addItem', { id: C.id, fields }); } catch (e) {
        if (e && e.uncertain) { await checkAdded(fields, e); return; }
        err.textContent = 'Nie udało się dodać produktu: ' + (e.message || 'błąd'); err.hidden = false; submit.disabled = false; return;
      }
      flash('', 'Dodano produkt do zamówienia'); addOpen = false;
      try { await C.refresh(); } catch (e) { flash('', 'Produkt jest dodany, ale nie udało się odświeżyć karty — otwórz zamówienie ponownie. Nie dodawaj go drugi raz.', 'error'); }
      render();
    } }, 'Dodaj do zamówienia'));


    async function checkAdded(f, e) {
      err.replaceChildren('Selly nie potwierdziło dodania — sprawdzam pozycje zamówienia…'); err.hidden = false;
      const { lookTwice, rowsAdded, slowWrite } = await import('../core/settle.js?v=h5f45fdfb160c');
      let now = null;
      const s = await lookTwice(async () => {
        const r = await api('orders:get', { id: C.id, events: false, fresh: true });
        now = r.liveError || !r.order ? null : r.order.products || [];
        const is = now && rowsAdded(C.o.products, now, [f], { id: 'product_order_id', qty: 'quantity' });
        return is === false && slowWrite(e) ? null : is;
      });
      if (!box.isConnected) return;
      if (s === 'saved') {
        flash('', 'Produkt jest w zamówieniu — sprawdziliśmy to w Selly'); addOpen = false;
        try { await C.refresh(); } catch (e) {  }
        render(); return;
      }
      const again = text => { allowRepeat('orders:addItem'); err.textContent = text; submit.disabled = false; submit.focus(); };
      if (s === 'missing') { again('Nie dodało się — sprawdziliśmy to w Selly. Kliknij „Dodaj do zamówienia” jeszcze raz.'); return; }
      const count = rows => (rows || []).filter(p => String(p.product_id) === String(f.product_id)).reduce((n, p) => n + (Number(p.quantity) || 0), 0);
      err.replaceChildren(el('p', null, now ? 'Nie wiadomo, czy produkt się dodał. Przed dodaniem było go w zamówieniu: ' + count(C.o.products) + ' szt., teraz w Selly jest: ' + count(now) + ' szt.' : 'Nie wiadomo, czy produkt się dodał, a Selly teraz nie odpowiada.'),
        now ? el('button', { type: 'button', class: 'secondary', id: 'ordAddAgain', title: 'Użyj, gdy ilość się nie zmieniła. Odblokuje przycisk „Dodaj do zamówienia”', onclick: () => again('Kliknij „Dodaj do zamówienia” jeszcze raz.') }, 'Nie dodał się — odblokuj') : null, ' ',
        el('button', { type: 'button', class: 'secondary', id: 'ordAddCheck', title: 'Wczytuje zamówienie z Selly i sprawdza, czy produkt jest już na liście pozycji', onclick: () => checkAdded(f, e) }, 'Sprawdź ponownie'));
    }
    picked.append(title, pickHost, el('div', { class: 'ord-add-row' },
      el('label', { class: 'ord-f' }, el('span', { class: 'ord-f-l' }, 'Ilość'), qty), el('label', { class: 'ord-f' }, el('span', { class: 'ord-f-l tip', title: 'Domyślnie cena produktu z katalogu; cenę dla klienta wpiszesz przyciskiem „Zastosuj”' }, 'Cena brutto (zł)'), price),
      el('label', { class: 'ord-f' }, el('span', { class: 'ord-f-l' }, 'Stawka VAT'), vat), el('label', { class: 'ord-f grow' }, el('span', { class: 'ord-f-l' }, 'Komentarz'), cmt)), err, el('div', { class: 'ord-actions' }, submit));
    box.append(el('div', { class: 'ord-f-l' }, 'Dodaj produkt do zamówienia'), picker.node, wait, picked);
    return box;
  }

  function render() {
    const prods = C.o.products || [];

    host.classList.toggle('ord-sheet', editing && !C.editDefault);
    if (editing) { const tile = host.closest('.ord-tile.folded'), fb = tile && tile.querySelector('.ord-fold'); if (fb) fb.click(); }
    show = editing ? { disc: true, cmt: true, wh: true } : { disc: prods.some(p => discOf(p) > 0), cmt: prods.some(p => str(p.personel_comment)), wh: prods.some(p => (p.warehouses || []).length) };
    rows = prods.map(mkRow);
    const addBtn = gw(el('button', { type: 'button', class: 'secondary', id: 'ordAddToggle', disabled: sec.dirty(), title: 'Wyszukaj produkt i dodaj go jako nową pozycję zamówienia', onclick: () => { addOpen = !addOpen; render(); } }, addOpen ? 'Zwiń dodawanie' : 'Dodaj produkt'));
    const msg = el('div', { class: 'notice warn', id: 'ordItemsMsg', hidden: true });
    const pv = el('div', { hidden: true });
    let actions = null;
    const saveBtn = gw(el('button', { type: 'button', class: 'primary', id: 'ordSave-items', disabled: true, onclick: () => preview(actions, pv, msg) }, 'Zapisz zmiany w pozycjach…'));
    const dirtyFlag = el('span', { class: 'ord-dirty tip', hidden: true, title: 'W pozycjach są niezapisane zmiany' }, '● niezapisane zmiany');
    sec.onChange = () => {
      const n = rows.filter(r => r.fields()).length;
      saveBtn.disabled = !n; dirtyFlag.hidden = !n; addBtn.disabled = !!n;
      saveBtn.title = n ? 'Pokaże podgląd zmian w pozycjach (' + n + ') — zapis w Selly dopiero po zatwierdzeniu' : 'Nie ma zmian do zapisania';
      addBtn.title = n ? 'Najpierw zapisz lub anuluj zmiany w pozycjach' : 'Wyszukaj produkt i dodaj go jako nową pozycję zamówienia';
    };
    const th = (label, tip, cls, tipped) => el('th', { class: cls || null }, el('span', { title: tip, class: tipped ? 'tip' : null }, label));
    const head = el('tr', null, th('Nr', 'Numer pozycji w zamówieniu', 'n'), th('Produkt', 'Nazwa produktu, kod i wariant'),
      th('Ilość', 'Zamówiona liczba sztuk (zapisana w Selly)', 'n', true), editing ? th('Nowa ilość', 'Wpisz nową ilość — zapisze się po kliknięciu „Zapisz zmiany w pozycjach”', null, true) : null,
      editing || show.disc ? th('Rabat %', editing ? 'Rabat od ceny przed rabatem. Zmiana rabatu od razu przelicza cenę, a zmiana ceny — rabat.' : 'Rabat od ceny przed rabatem', editing ? null : 'n', true) : null,
      th('Cena brutto (zł)', 'Cena jednostkowa brutto po rabacie', editing ? null : 'n'), th('VAT', 'Stawka VAT pozycji'),
      th('Wartość (zł)', 'Zapisana wartość pozycji: cena razy ilość', 'n', true), editing ? th('Nowa wartość (zł)', 'Wartość po wprowadzonych zmianach (liczona na żywo, jeszcze niezapisana)', 'n', true) : null,
      show.cmt ? th('Komentarz', 'Wewnętrzny komentarz do pozycji') : null, show.wh ? th('Magazyn wg Selly', 'Z którego magazynu Selly pobiera towar (według przypisania w Selly, nie według ruchów z panelu)', null, true) : null);
    foot = el('tr');
    const body = el('tbody', null, rows.map(r => r.tr));
    updateFoot();
    host.replaceChildren(
      el('div', { class: 'card-head ord-sec-head' }, el('div', null, el('h2', null, 'Pozycje (' + prods.length + ')'),
        editing ? el('div', { class: 'sub' }, 'Zmień ilość, rabat, cenę, VAT lub komentarz — wartości przeliczają się na żywo. ',
          ctx.boot && ctx.boot.isAdmin ? el('span', { class: 'muted' }, 'Usunięcie pozycji: przycisk „Usuń…” przy pozycji poniżej.')
            : sellyLink('Usunięcie pozycji — w panelu Selly ↗', C.sellyUrl, 'API Selly nie pozwala usuwać pozycji zamówienia, a z panelu usuwa je tylko administrator — otwiera to zamówienie w panelu Selly w nowej karcie')) : null),
      el('div', { class: 'ord-head-actions' }, dirtyFlag, addBtn, editing ? null : gw(el('button', { type: 'button', class: 'secondary', id: 'ordEdit-items', title: 'Edytuj pozycje: ilość, cenę, rabat, VAT, komentarz', disabled: !prods.length, onclick: () => sec.setEditing(true) }, 'Edytuj pozycje')))),
      addOpen ? addPanel() : null, editing && prods.length > 1 ? bulkTools() : null, msg,
      prods.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'ordItems', class: editing ? 'ord-it-edit' : 'ord-it-view' + ([...C.photos.values()].some(Boolean) ? '' : ' no-ph') }, el('thead', null, head), body, el('tfoot', null, foot))) : el('div', { class: 'empty' }, 'Zamówienie nie ma pozycji.'),
      editing && prods.length ? (actions = el('div', { class: 'ord-actions' }, saveBtn, el('button', { type: 'button', class: 'secondary', id: 'ordCancel-items', title: 'Odrzuć niezapisane zmiany w pozycjach', onclick: () => sec.setEditing(false) }, 'Anuluj'))) : null, pv);
    sec.onChange();
  }
  render();

  C.onRow.push(() => { for (const r of rows) r.photo(); const t = host.querySelector('#ordItems.ord-it-view'); if (t) t.classList.toggle('no-ph', ![...C.photos.values()].some(Boolean)); });
  return sec;
}



export function totalsCard(C) {
  const host = el('div', { class: 'card', id: 'ordTotals' });
  function render() {
    const t = orderTotals(C.o), tip = (label, text) => el('span', { class: 'tip', title: text }, label);
    let verdict;
    if (Math.abs(t.diff) < 0.005) verdict = el('strong', { class: 'ord-ok', id: 'ordPayState' }, 'Opłacone w całości');
    else if (t.diff > 0) verdict = el('strong', { class: 'ord-under', id: 'ordPayState', title: 'Wartość zamówienia jest większa niż kwota zapłacona' }, 'Niedopłata: ' + money(t.diff) + ' zł');
    else verdict = el('strong', { class: 'ord-over', id: 'ordPayState', title: 'Zapłacono więcej niż wartość zamówienia' }, 'Nadpłata: ' + money(-t.diff) + ' zł');
    host.replaceChildren(el('div', { class: 'card-head' }, el('h2', null, 'Podsumowanie płatności'), el('div', { class: 'sub' }, 'Liczone z zapisanych danych zamówienia (po zapisie zmian odświeża się samo).')),
      dl([[tip('Pozycje (zł)', 'Suma wartości wszystkich pozycji'), money(t.items)], [tip('Dostawa (zł)', 'Koszt dostawy'), money(t.delivery)],
        t.payment ? [tip('Koszt płatności (zł)', 'Dopłata za wybrany sposób płatności (np. pobranie)'), money(t.payment)] : null,
        [tip('Rabat (zł)', 'Rabat na całe zamówienie — odejmowany od sumy'), t.discount ? '− ' + money(t.discount) : money(0)],
        [tip('Razem do zapłaty (zł)', 'Pozycje + dostawa + koszt płatności − rabat (gdy rabat jest większy, do zapłaty zostaje 0 zł)'), el('strong', { id: 'ordTotalSum' }, money(t.total))], [tip('Zapłacono (zł)', 'Kwota, którą Selly uznaje za zapłaconą'), el('span', { id: 'ordPaidSum' }, money(t.paid))], ['Stan', verdict],
        parentTotalsRow(C)]));
  }
  render();
  C.onSplit.push(render);
  return { host, render, dirty: () => false, setEditing: () => {} };
}

 
function parentTotalsRow(C) {
  const p = C.split && C.split.parent;
  if (!p || p.total == null) return null;
  const paidAll = p.paid != null && p.paid >= p.total - 0.005;
  return [el('span', { class: 'tip', title: 'Zamówienie wydzielono z ' + p.number + '. Klient zwykle płaci za całe pierwotne zamówienie — tu jego wartość i kwota zapłacona (z kopii panelu).' }, 'Całe pierwotne zamówienie'),
    el('span', { id: 'ordParentSum' }, money(p.total) + ' zł, zapłacono ' + (p.paid == null ? '—' : money(p.paid) + ' zł') + (paidAll ? ' (opłacone w całości)' : '') + ' · ', orderLink(p))];
}
//osa:hff761e28583c
