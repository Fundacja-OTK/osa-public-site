// Forma dostawy — koszty i warunki (P10): natywny ekran `dostawa` (shared/native/konfiguracja.js) na sesji Selly zalogowanego użytkownika.
// Trasa #/dostawa/<id>; wejście z listy „Formy dostawy” (zasob.js → listView) i karty formy dostawy. Edycja: nazwa, aktywność, sposób liczenia,
// progi kosztów (w tym darmowa dostawa = koszt 0), limity wagi / wartości, płatności z dopłatą, kraje. Zapis: tylko zmienione pola → podgląd (dryRun)
// z różnicą → okno potwierdzenia (koszty = okno „niebezpieczne”) → zapis → ponowny odczyt. Usuwanie: tylko administrator (native:delete) z wpisaniem numeru.
import { el, loadingBox } from '../core/ui.js?v=e1beff35';
import { confirmDialog, askConfirm } from '../core/confirm.js?v=e1beff35';
import { ctx } from '../core/client.js?v=e1beff35';
import { addLeaveGuard } from '../core/router.js?v=e1beff35';
import { invalidate } from '../core/cache.js?v=e1beff35';
import { sellyCall, nativeErrTitle } from './sellyNative.js?v=e1beff35';
import { sellyUrl } from './_placeholder.js?v=e1beff35';
import { sellyDrift, driftTable, putValues, lostNote, showConflict, unsureNote, saveOrAsk, SAVE_TIP, changeList } from './sellyNative.js?v=e1beff35';

const SCREEN = 'dostawa';
const LABELS = { delivery: 'Nazwa w sklepie', paramters_active: 'Aktywna w sklepie', cost_by: 'Koszt liczony według', min_weight: 'Waga minimalna (kg)', max_weight: 'Waga maksymalna (kg)',
  products_min_value: 'Wartość produktów od (zł)', products_max_value: 'Wartość produktów do (zł)' };
const TIPS = {
  delivery: 'Nazwa formy dostawy widoczna dla klientów w koszyku',
  paramters_active: 'Wyłączona forma dostawy znika z koszyka (zamówienia, które ją mają, zostają bez zmian)',
  cost_by: 'Od czego zależy koszt dostawy: wagi, wartości koszyka albo liczby sztuk — progi niżej są w tej jednostce',
  min_weight: 'Forma dostawy jest dostępna tylko dla koszyków o wadze co najmniej tyle (puste = bez limitu)',
  max_weight: 'Forma dostawy jest dostępna tylko dla koszyków o wadze najwyżej tyle (puste = bez limitu)',
  products_min_value: 'Dostępna tylko, gdy wartość produktów w koszyku jest co najmniej taka (puste = bez limitu)',
  products_max_value: 'Dostępna tylko, gdy wartość produktów w koszyku jest najwyżej taka (puste = bez limitu)',
};
const idxOf = (n, base) => { const m = new RegExp('^' + base + '\\[(-?\\d+)\\]$').exec(n); return m ? m[1] : null; };

export const dostawa = (() => {
  let root = null, seq = 0, dirty = null, curId = '';
  addLeaveGuard(() => (root && dirty && dirty() ? 'Masz niezapisane zmiany formy dostawy. Opuścić bez zapisywania?' : null));

  const sellyLink = id => el('a', { href: sellyUrl('', '?a=configuration.delivery&id=' + encodeURIComponent(id)), target: '_blank', rel: 'noopener', class: 'btn-secondary', id: 'dlvSelly',
    title: 'Pełna karta formy dostawy w Selly (opis, logo, punkty odbioru), w nowej karcie' }, 'Otwórz w Selly ↗');
  const toolbar = (id, sub, extra) => el('div', { class: 'page-toolbar' }, el('div', { class: 'pt-title' }, el('h2', null, 'Forma dostawy — koszty i warunki'), sub ? el('div', { class: 'sub' }, sub) : null),
    el('div', { class: 'pt-actions' }, el('a', { href: '#/dostawy' + (id ? '/' + encodeURIComponent(id) : ''), class: 'btn-secondary', id: 'dlvBack', title: 'Wraca do formy dostawy na liście' }, '← Formy dostawy'),
      id ? sellyLink(id) : null, extra || null));

  function mount(host, params) {
    root = host; dirty = null;
    const id = String((params && params.parts && params.parts[0]) || '');
    if (!/^\d{1,12}$/.test(id)) {
      host.replaceChildren(toolbar('', ''), el('div', { class: 'card', id: 'dlvNoId' }, el('p', null, 'Wybierz formę dostawy z listy: '), el('a', { href: '#/dostawy', class: 'btn-primary' }, 'Formy dostawy')));
      return;
    }
    curId = id; load(id);
  }
  function unmount() { seq++; root = null; dirty = null; }

  async function load(id, message) {
    const my = ++seq;
    root.replaceChildren(toolbar(id, 'ID ' + id), loadingBox('Pobieram formę dostawy z Selly…'));
    const r = await sellyCall({ op: 'read', screen: SCREEN, view: 'record', id });
    if (my !== seq || !root) return;
    if (!r.ok) {
      root.replaceChildren(toolbar(id, 'ID ' + id), el('div', { class: 'card nat-err', id: 'dlvErr' }, el('p', null, el('strong', null, nativeErrTitle(r.code))),
        el('p', { class: 'muted' }, r.error || 'Nieznany błąd'), el('button', { type: 'button', class: 'secondary', onclick: () => load(id), title: 'Pobiera dane z Selly ponownie' }, '↻ Odśwież')));
      return;
    }
    paint(id, r.data, message);
  }

  /** keep: wartości wpisane wcześniej przez użytkownika (konflikt, niepotwierdzony zapis) — wracają na formularz jako niezapisane zmiany. */
  function paint(id, d, message, keep) {
    const by = Object.fromEntries(d.fields.map(f => [f.name, f]));
    const can = !!d.canSave;
    const orig = {};
    for (const f of d.fields) if (f.editable) orig[f.name] = f.value;
    const ctl = (name, extra) => {
      const f = by[name];
      if (!f) return el('span', { class: 'muted' }, '—');
      const on = can && f.editable, common = { 'data-field': name, id: 'dlvF_' + name.replace(/[^\w-]/g, '_'), disabled: on ? null : true, title: (extra && extra.title) || TIPS[name] || LABELS[name] || f.label || name };
      if (f.type === 'checkbox') return el('input', { ...common, type: 'checkbox', 'data-on': f.onValue, checked: f.checked || null, 'aria-label': (extra && extra.aria) || common.title });
      if (f.type === 'radio') return el('div', { class: 'cfg-radios', role: 'radiogroup', 'aria-label': LABELS[name] || name }, f.options.map(o => el('label', { class: 'nat-check' },
        el('input', { type: 'radio', name: 'dlvR_' + name, value: o.value, 'data-field': name, disabled: on ? null : true, checked: o.value === f.value || null }), ' ' + o.text)));
      if (f.type === 'select') return el('select', common, (f.options || []).map(o => el('option', { value: o.value, selected: o.value === f.value || null }, o.text)));
      return el('input', { ...common, type: 'text', value: f.value, inputmode: extra && extra.num ? 'decimal' : null, 'aria-label': (extra && extra.aria) || common.title, class: extra && extra.num ? 'num' : null });
    };
    const row = name => by[name] ? el('div', { class: 'cfg-row cfg-edit', 'data-name': name }, el('span', { class: 'cfg-lbl tip', title: TIPS[name] || '' }, LABELS[name] || name), ctl(name, { num: !/^(delivery|paramters_active|cost_by)$/.test(name) })) : null;
    const sec = (title, tip, body, open, id2) => el('details', { class: 'cfg-sec card', id: id2, open: open ? true : null }, el('summary', { title: tip }, el('span', { class: 'cfg-sec-t' }, title)), body);

    // progi kosztów: value_min[i] / cost[i] / gauge[i]; i = -1 → nowy próg
    const tiers = d.fields.map(f => idxOf(f.name, 'value_min')).filter(x => x != null).sort((a, b) => (a === '-1') - (b === '-1') || Number(a) - Number(b));
    const unit = { 1: 'kg', 2: 'zł', 3: 'szt.' }[(by.cost_by || {}).value] || '';
    const th = (t, tip) => el('th', { title: tip, class: 'tip' }, t);
    const tierTable = el('table', { class: 'tbl', id: 'dlvTiers' }, el('thead', null, el('tr', null,
      th('Od (> x)', 'Koszt obowiązuje, gdy waga / wartość / liczba sztuk koszyka jest WIĘKSZA niż ta wartość (jednostka wg „Koszt liczony według”)'),
      th('Koszt dostawy (zł)', 'Koszt dla klienta w tym progu; 0 = darmowa dostawa'), th('Gabaryt', 'Próg dla przesyłek gabarytowych'))),
    el('tbody', null, tiers.map(i => el('tr', { 'data-tier': i },
      el('td', null, i === '-1' ? el('span', { class: 'muted', title: 'Wypełnij, aby dodać nowy próg' }, 'nowy: ') : null, ctl('value_min[' + i + ']', { num: true, aria: 'Próg ' + (i === '-1' ? 'nowy' : i) + ' — od' }), unit ? ' ' + unit : ''),
      el('td', null, ctl('cost[' + i + ']', { num: true, aria: 'Próg ' + (i === '-1' ? 'nowy' : i) + ' — koszt' }), Number(String((by['cost[' + i + ']'] || {}).value || '').replace(',', '.')) === 0 && (by['cost[' + i + ']'] || {}).value !== '' && i !== '-1'
        ? el('span', { class: 'pill', title: 'Koszt 0 — od tego progu dostawa jest darmowa' }, ' darmowa') : null),
      el('td', null, ctl('gauge[' + i + ']', { aria: 'Próg ' + i + ' — gabaryt' }))))));

    const pays = d.fields.map(f => idxOf(f.name, 'payment')).filter(x => x != null);
    const payTable = el('table', { class: 'tbl', id: 'dlvPays' }, el('thead', null, el('tr', null, th('Płatność', 'Forma płatności z Selly'), th('Dostępna', 'Czy klient może wybrać tę płatność przy tej formie dostawy'),
      th('Dopłata', 'Dodatkowy koszt płatności przy tej dostawie (kwota albo procent, np. 2%); puste = bez dopłaty'))),
    el('tbody', null, pays.map(i => el('tr', { 'data-pay': i }, el('td', null, by['payment[' + i + ']'].label || 'ID ' + i), el('td', null, ctl('payment[' + i + ']', { aria: 'Dostępna: ' + (by['payment[' + i + ']'].label || i) })),
      el('td', null, ctl('payment_cost[' + i + ']', { num: true, aria: 'Dopłata: ' + (by['payment[' + i + ']'].label || i) }))))));

    const ctr = d.fields.filter(f => idxOf(f.name, 'country') != null);
    const ctrOn = ctr.filter(f => f.checked).length;
    const ctrBox = el('div', { class: 'dlv-countries', id: 'dlvCountries' }, ctr.map(f => el('label', { class: 'nat-check' }, ctl(f.name, { aria: f.label }), ' ' + (f.label || f.name))));

    const collect = () => {
      const ch = {};
      for (const i of root.querySelectorAll('[data-field]')) {
        const n = i.dataset.field;
        if (!(n in orig)) continue;
        if (i.type === 'radio') { if (i.checked && i.value !== orig[n]) ch[n] = i.value; continue; }
        const v = i.type === 'checkbox' ? (i.checked ? i.dataset.on : '') : i.value.trim();
        if (v !== orig[n]) ch[n] = v;
      }
      return ch;
    };
    dirty = () => Object.keys(collect()).length > 0;
    const tip0 = 'Najpierw zmień któreś z ustawień — nic nie zapisze się samo';
    let busy = false;   // zapis w drodze — drugi klik nic nie wysyła
    const save = el('button', { type: 'button', class: 'primary', id: 'dlvSave', disabled: true, title: tip0, onclick: async () => { if (busy) return; busy = true; try { await confirmSave(id, collect(), orig, by, collect); } finally { busy = false; } } }, 'Zapisz w Selly');
    const chgs = changeList('dlvChgs'), shown = (n, v) => { const f = by[n] || {}; return f.type === 'checkbox' ? (v ? 'tak' : 'nie') : ((f.options || []).find(o => o.value === v) || {}).text || v; };
    const sync = () => { const ch = collect(), n = Object.keys(ch).length; chgs.set(Object.keys(ch).map(k => ({ label: labelOf(k, by), before: shown(k, orig[k]), after: shown(k, ch[k]) }))); save.disabled = !n; save.title = n ? SAVE_TIP : tip0; };
    const del = ctx.boot && ctx.boot.isAdmin && can ? el('button', { type: 'button', class: 'secondary danger', id: 'dlvDelete', title: 'Usuwa formę dostawy z Selly (tylko administrator, po wpisaniu numeru)', onclick: () => confirmDelete(id) }, 'Usuń') : null;

    root.replaceChildren(
      toolbar(id, ((by.delivery || {}).value || 'ID ' + id) + (can ? '' : ' — tylko podgląd'), null),
      message || null,
      can ? null : el('div', { class: 'card cfg-note', id: 'dlvReadonly' }, el('p', { class: 'muted' }, d.reason || 'Tej formy dostawy nie zmienisz z panelu — użyj „Otwórz w Selly ↗”.')),
      d.warn ? el('p', { class: 'muted cfg-intro' }, d.warn) : null,
      el('div', { id: 'dlvForm', oninput: sync, onchange: sync },
        sec('Podstawowe', 'Nazwa i dostępność w koszyku', el('div', { class: 'cfg-rows' }, row('delivery'), row('paramters_active')), true, 'dlvSecBase'),
        sec('Koszty i darmowa dostawa', 'Progi kosztów: od jakiej wartości obowiązuje jaki koszt; koszt 0 = darmowa dostawa',
          el('div', null, el('div', { class: 'cfg-rows' }, row('cost_by')), tierTable), true, 'dlvSecCost'),
        sec('Warunki dostępności', 'Limity wagi i wartości koszyka, przy których forma dostawy jest dostępna',
          el('div', { class: 'cfg-rows' }, row('min_weight'), row('max_weight'), row('products_min_value'), row('products_max_value')), true, 'dlvSecCond'),
        pays.length ? sec('Płatności (' + pays.filter(i => by['payment[' + i + ']'].checked).length + ' z ' + pays.length + ')', 'Formy płatności dostępne przy tej dostawie i ich dopłaty', payTable, false, 'dlvSecPay') : null,
        ctr.length ? sec('Kraje dostawy (' + ctrOn + ' z ' + ctr.length + ')', 'Do jakich krajów można zamówić tę formę dostawy', ctrBox, false, 'dlvSecCtr') : null),
      el('p', { class: 'muted' }, 'Opis, logo, punkty odbioru i sklepy zmienisz w Selly („Otwórz w Selly ↗”) — panel odsyła je bez zmian.'),
      can ? chgs.node : null,
      can ? el('div', { class: 'nat-actions cfg-actions' }, save, del ? [' ', del] : null) : null);
    if (keep) {
      const lost = putValues(root.querySelector('#dlvForm'), keep);
      sync();
      if (message) message.append(lostNote(lost, keep, n => labelOf(n, by)));
    }
  }

  const labelOf = (n, by) => {
    if (LABELS[n]) return LABELS[n];
    let i = idxOf(n, 'value_min'); if (i != null) return 'Próg ' + (i === '-1' ? 'nowy' : Number(i) + 1) + ' — od';
    i = idxOf(n, 'cost'); if (i != null) return 'Próg ' + (i === '-1' ? 'nowy' : Number(i) + 1) + ' — koszt';
    i = idxOf(n, 'gauge'); if (i != null) return 'Próg ' + (i === '-1' ? 'nowy' : Number(i) + 1) + ' — gabaryt';
    i = idxOf(n, 'payment'); if (i != null) return 'Płatność „' + ((by['payment[' + i + ']'] || {}).label || i) + '” — dostępna';
    i = idxOf(n, 'payment_cost'); if (i != null) return 'Płatność „' + ((by['payment[' + i + ']'] || {}).label || i) + '” — dopłata';
    i = idxOf(n, 'country'); if (i != null) return 'Kraj: ' + ((by[n] || {}).label || i);
    return n;
  };

  const note = (cls, ...kids) => el('div', { class: 'card ' + cls, id: 'dlvMsg', role: cls === 'nat-err' ? 'alert' : 'status' }, ...kids);
  async function confirmSave(id, changes, orig, by, collect) {
    const read = () => sellyCall({ op: 'read', screen: SCREEN, view: 'record', id }), label = f => labelOf(f.name, by);
    const conflict = () => { const my = seq; return showConflict({ p: 'dlv', msg: note, show: showMsg, orig, changes, mine: collect, labelOf: label, fields: d => d.fields, read, alive: () => !!root && my === seq,
      reload: async () => { if (await askConfirm('Wczytać aktualne dane z Selly? Twoje niezapisane zmiany znikną.', { title: 'Porzucić zmiany?', confirmLabel: 'Porzuć zmiany' })) { dirty = null; load(id); } },
      paint: (d, m, keep) => paint(id, d, m, keep) }); };
    const expect = Object.fromEntries(Object.keys(changes).map(k => [k, orig[k]]));
    const pre = await sellyCall({ op: 'save', screen: SCREEN, id, changes, expect, dryRun: true });
    if (!root || curId !== id) return;
    if (!pre.ok) { if (pre.code === 'conflict') await conflict(); else showMsg(note('nat-err', pre.error || 'Nie udało się przygotować zapisu')); return; }
    if (!pre.data.diff.length) { showMsg(el('div', { class: 'card', id: 'dlvMsg' }, 'Bez zmian — wartości są już takie w Selly.')); return; }
    const body = el('div', null, el('p', null, 'Do Selly zostanie zapisane (forma dostawy ID ' + id + '):'),
      el('div', { class: 'table-wrap' }, el('table', { id: 'dlvDiff' }, el('thead', null, el('tr', null, el('th', { title: 'Zmieniane ustawienie formy dostawy' }, 'Ustawienie'), el('th', { title: 'Wartość zapisana teraz w Selly' }, 'Było'), el('th', { title: 'Wartość po zapisie' }, 'Będzie'))),
        el('tbody', null, pre.data.diff.map(x => el('tr', { class: x.danger ? 'cfg-risk-row' : null }, el('td', null, labelOf(x.name, by), x.danger ? ' ⚠' : ''),
          el('td', { class: 'nat-before' }, x.beforeText || '—'), el('td', null, el('strong', null, x.afterText || '—'))))))),
      pre.data.danger ? el('p', { id: 'dlvRisk' }, el('strong', null, 'Uwaga: '), 'zmieniasz koszty lub warunki dostawy — klienci zobaczą nowe kwoty w koszyku od razu po zapisie.') : null,
      pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null);
    return saveOrAsk(pre, go => { confirmDialog({ id: 'dlvConfirm', title: pre.data.danger ? 'Zmienić koszty dostawy w Selly?' : 'Zapisać zmiany w Selly?', body, danger: !!pre.data.danger,
      confirmLabel: pre.data.danger ? 'Tak, zapisz koszty' : 'Zapisz w Selly', focus: 'cancel', onConfirm: ({ close }) => go(close) }); }, async (extra, close) => {
        const r = await sellyCall({ op: 'save', screen: SCREEN, id, changes, expect, ...extra });
        close();
        if (!root) return;
        if (!r.ok) { if (r.code === 'conflict') await conflict(); else showMsg(note('nat-err', 'Zapis nie powiódł się: ' + (r.error || 'błąd') + unsureNote(r))); return; }
        invalidate('res:'); invalidate('orders:meta');
        const v = r.data.verified, bad = v ? [] : r.data.mismatches || [];
        if (bad.length) {   // Selly nie potwierdziło części pól: wpisane wartości zostają w formularzu
          const my = ++seq, r2 = await read();
          if (!root || my !== seq) return;
          const m = note('nat-err', el('p', null, 'Selly przyjęło zapis, ale nie potwierdziło wszystkich pól (' + bad.map(n => labelOf(n, by)).join(', ') + '). Twoje wartości zostały w formularzu — sprawdź je w Selly.'));
          if (!r2.ok || !r2.data.canSave) { showMsg(m); return; }
          const keep = Object.fromEntries(Object.entries(collect()).filter(([n]) => bad.includes(n))), rows = sellyDrift(orig, r2.data.fields.filter(f => bad.includes(f.name)), keep);
          if (rows.length) m.append(driftTable(rows, label));
          paint(id, r2.data, m, keep); return;
        }
        dirty = null;
        load(id, el('div', { class: 'card ' + (v ? 'nat-ok' : 'nat-err'), id: 'dlvMsg' }, v ? 'Zapisano w Selly i sprawdzono: wartości zgadzają się.'
          : 'Selly przyjęło zapis, ale nie potwierdziło wszystkich pól (' + (r.data.mismatches || []).map(n => labelOf(n, by)).join(', ') + '). Sprawdź w Selly.'));
      });
  }

  async function confirmDelete(id) {
    if (dirty && dirty() && !(await askConfirm('Masz niezapisane zmiany — usunąć mimo to?', { title: 'Niezapisane zmiany', confirmLabel: 'Dalej' }))) return;
    const pre = await sellyCall({ op: 'delete', screen: SCREEN, id, dryRun: true });
    if (!root) return;
    if (!pre.ok) { showMsg(el('div', { class: 'card nat-err', id: 'dlvMsg' }, pre.error || 'Nie można usunąć')); return; }
    confirmDialog({ id: 'dlvDelConfirm', title: 'Usunąć formę dostawy?', danger: true, confirmLabel: 'Usuń z Selly', focus: 'cancel', typed: { text: String(id), label: 'Wpisz numer formy dostawy (' + id + '), aby potwierdzić' },
      body: el('div', null, el('p', null, 'Usunąć formę dostawy ID ' + id + ' z Selly?'), pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null),
      onConfirm: async ({ close, fail }) => {
        const r = await sellyCall({ op: 'delete', screen: SCREEN, id });
        if (!r.ok) { fail(r.error || 'Nie udało się usunąć'); return; }
        close(); dirty = null; invalidate('res:'); invalidate('orders:meta');
        if (root && curId === id) location.hash = '#/dostawy';
      } });
  }

  function showMsg(node) { if (!root) return; const old = root.querySelector('#dlvMsg'); if (old) old.remove(); const t = root.querySelector('.page-toolbar'); if (t) t.after(node); else root.prepend(node); }

  return { id: 'dostawa', title: 'Forma dostawy — koszty i warunki', routes: ['<id>'], mount, unmount, native: true };
})();
