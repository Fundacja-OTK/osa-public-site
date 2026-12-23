// Moduł „Magazyny” — widok „Zmień stan”. Część podzielona z magazyny.js (zachowanie bez zmian).
import { $, el, flash, isOffline as offlineNow } from '../core/ui.js?v=52f6e084';
import { api, ctx } from '../core/client.js?v=52f6e084';
import { createSaveQueue, STALE_MS, isNetError as netErr } from '../core/saveQueue.js?v=52f6e084';
import { go } from '../core/router.js?v=52f6e084';
import { stepper } from './magazynyKrok.js?v=52f6e084';
import { findProduct, magRender, mag, nf, whName, prodLabel, magTime, isSm, SM_TIP, magLoadSelly, magLoad } from './magazyny.js?v=52f6e084';

export const CHG_TIPS = {
  przyjecie: 'Towar dotarł (dostawa, produkcja) — stan w Selly w wybranym magazynie rośnie o podaną ilość',
  przesuniecie: 'Towar przenosisz między magazynami — w Selly ubywa w jednym, przybywa w drugim (dwa zapisy)',
  ustaw: 'Policzyłeś towar — stan w Selly w wybranym magazynie zostanie ustawiony na podaną liczbę',
};
export const CHG_NAMES = { przyjecie: 'Przyjęcie', przesuniecie: 'Przesunięcie', ustaw: 'Popraw stan' };

/** Plan zapisów w Selly z bieżącego stanu (odczyt na żywo): [{ wh, was, will, attached }] albo błąd. */
export function chgPlan(f, live) {
  const qty = parseFloat(String(f.qty).replace(',', '.'));
  const was = wid => Number(live.wh[wid]) || 0, att = wid => live.attached.includes(wid);
  if (!isFinite(qty) || (f.type !== 'ustaw' && qty <= 0) || qty < 0) return { err: f.type === 'ustaw' ? 'Wpisz stan (liczba ≥ 0).' : 'Wpisz ilość większą od zera.' };
  if (f.type === 'przyjecie') return { rows: [{ wh: f.to, was: was(f.to), will: was(f.to) + qty, attached: att(f.to) }] };
  if (f.type === 'ustaw') return { rows: [{ wh: f.to, was: was(f.to), will: qty, attached: att(f.to) }] };
  if (was(f.from) < qty) return { err: 'W magazynie „' + whName(f.from) + '” wg Selly jest teraz ' + nf(was(f.from)) + ' szt. — nie da się przesunąć ' + nf(qty) + '.' };
  return { rows: [{ wh: f.from, was: was(f.from), will: was(f.from) - qty, attached: att(f.from) }, { wh: f.to, was: was(f.to), will: was(f.to) + qty, attached: att(f.to) }] };
}

// ─── Kolejka zapisu (core/saveQueue.js): poprawka stanu jednego magazynu (products:setStock — zapis bezwzględny) ────────
// przetrwa brak zasięgu i zamknięcie strony; wysyła się sama po powrocie sieci z tym samym opId. Przyrost (stockAdd — produkt nieprzypięty
// do magazynu) i przesunięcie (dwa zapisy, kolejność ma znaczenie) idą na żywo; bez sieci — komunikat „spróbuj ponownie”.
export const MAG_QKEY = 'osa-mag-queue';
const MSG_NO_NET = 'Brak zasięgu — tej zmiany nie da się zapisać bez sieci. Spróbuj ponownie po powrocie połączenia (wpisane dane zostają).';
let Q = null;
const waits = new Map();   // qid → resolve({ state: 'ok' | 'waiting' | 'rejected', error })
const settle = (qid, out) => { const w = waits.get(qid); if (w) { waits.delete(qid); w(out); } };
export function magQueue() {
  if (!Q) Q = createSaveQueue({ key: MAG_QKEY, opPrefix: 'mag-', allow: ['products:setStock'], owner: (ctx.boot && ctx.boot.login) || '',
    label: 'Magazyny — Zmień stan', href: '#/magazyny/zmiana',
    send: it => api(it.action, it.params),
    onSent: it => {
      const mine = waits.has(it.qid);
      settle(it.qid, { state: 'ok' });
      const min = Math.round((Date.now() - (it.at || Date.now())) / 60000);
      if (Date.now() - (it.at || 0) > STALE_MS) flash('', 'Zapis „' + it.label + '” poszedł do Selly po ' + min + ' min — stan mógł się w tym czasie zmienić (np. sprzedaż). Sprawdź go w Magazynach.', 'error');
      else if (!mine) flash('', 'Zapisano w Selly (z kolejki): ' + it.label);
      if (!mine && mag.data) magLoadSelly().then(() => magRender(), () => {});
    },
    onChange: q => { for (const it of q.items()) if (waits.has(it.qid) && (it.state === 'retry' || it.state === 'rejected')) settle(it.qid, it.state === 'rejected' ? { state: 'rejected', error: it.error } : { state: 'waiting' }); } });
  return Q;
}
/** Dodaje zapis do kolejki i czeka na pierwszy wynik: wysłany / czeka na zasięg / odrzucony (odrzucony znika z kolejki — błąd widać w formularzu). */
function sendQueued(item) {
  const q = magQueue(), it = q.add(item);
  return new Promise(resolve => {
    waits.set(it.qid, resolve);
    const now = q.items().find(i => i.qid === it.qid);   // bez sieci kolejka oznacza „czeka” już w add() — zanim zapisaliśmy oczekiwanie
    if (now && (now.state === 'retry' || now.state === 'rejected')) settle(it.qid, now.state === 'rejected' ? { state: 'rejected', error: now.error } : { state: 'waiting' });
  }).then(out => { if (out.state === 'rejected') q.drop(it.qid); return out; });
}

export function magZmiana() {
  magQueue();
  if (mag.chgPid) { const p = mag.data.products.find(x => x.id === mag.chgPid); if (p) mag.chg.product = prodLabel(p); mag.chgPid = null; }
  const f = mag.chg, d = mag.data, box = el('div'), fields = el('div', { class: 'mag-form' }), msg = el('div', { id: 'magChgMsg' });
  const dl = el('datalist', { id: 'magChgProducts' }, d.products.map(p => el('option', { value: prodLabel(p) })));
  const reset = () => { f.plan = null; f.err = ''; f.result = null; };
  const field = (label, tip, input) => el('label', { class: 'field' }, el('span', { class: 'label' }, el('span', { class: tip ? 'tip' : null, title: tip }, label)), input);
  const prod = el('input', { type: 'text', list: 'magChgProducts', value: f.product, placeholder: 'Zacznij pisać nazwę lub kod…', autocomplete: 'off', id: 'magChgProduct' });
  prod.addEventListener('input', () => { f.product = prod.value; reset(); paintPlan(); });
  const qty = el('input', { type: 'number', step: 'any', min: '0', value: f.qty, inputmode: 'decimal', id: 'magChgQty' });
  qty.addEventListener('input', () => { f.qty = qty.value; reset(); paintPlan(); });
  const whSel = (value, key, label, id) => { const s = el('select', { 'aria-label': label, id }, el('option', { value: '' }, '— wybierz —'), d.warehouses.map(w => el('option', { value: w.id }, w.name)));
    s.value = value; s.addEventListener('change', () => { f[key] = s.value; reset(); magRender(); }); return s; };
  const kinds = el('div', { class: 'seg wrap', role: 'group', 'aria-label': 'Rodzaj zmiany' }, ['przyjecie', 'przesuniecie', 'ustaw'].map(k =>
    el('button', { type: 'button', 'aria-pressed': String(f.type === k), title: CHG_TIPS[k], onclick: () => { f.type = k; reset(); magRender(); } }, CHG_NAMES[k])));
  fields.replaceChildren(field('Rodzaj zmiany', null, kinds), el('div', { class: 'muted small' }, CHG_TIPS[f.type]),
    el('div', { class: 'mag-sticky' }, field('Produkt', 'Wybierz z listy podpowiedzi: „nazwa · kod”', prod)),
    field(f.type === 'ustaw' ? 'Stan po policzeniu (szt.)' : 'Ilość (szt.)', f.type === 'ustaw' ? 'Tyle sztuk będzie w Selly w wybranym magazynie' : null, stepper(qty, { label: 'ilość', min: 0 })),
    f.type === 'przesuniecie' ? field('Z magazynu', 'Magazyn, z którego zabierasz towar', whSel(f.from, 'from', 'Z magazynu', 'magChgFrom')) : null,
    field(f.type === 'przesuniecie' ? 'Do magazynu' : 'Magazyn', null, whSel(f.to, 'to', 'Magazyn', 'magChgTo')));
  const planBox = el('div', { id: 'magChgPlan' });
  const smWarn = [f.from, f.to].filter(Boolean).map(id => d.warehouses.find(w => w.id === id)).find(isSm);
  const preview = el('button', { type: 'button', class: 'secondary', id: 'magChgPreview', title: 'Odczytuje stan produktu w Selly na żywo (1 zapytanie) i pokazuje, co się zmieni — nic jeszcze nie zapisuje' }, 'Pokaż podgląd');
  const save = el('button', { type: 'button', class: 'primary', id: 'magChgSave', write: 'produkty', title: 'Zapisuje nowy stan w Selly (wymaga prawa zmian w sekcji „Produkty”)' }, 'Zapisz w Selly');
  const findP = () => findProduct(f.product);
  function paintPlan() {
    save.disabled = !(f.plan && f.plan.rows) || f.busy;
    if (!save.classList.contains('write-locked')) save.title = save.disabled ? 'Najpierw „Pokaż podgląd” — zapis idzie dokładnie według podglądu' : 'Zapisuje nowy stan w Selly (wymaga prawa zmian w sekcji „Produkty”)';
    if (f.result) { planBox.replaceChildren(f.result); return; }
    if (f.err) { planBox.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, f.err)); return; }
    if (!f.plan || !f.plan.rows) { planBox.replaceChildren(); return; }
    const th = (t, tip, n) => el('th', { class: n ? 'n' : null }, el('span', { class: tip === t ? null : 'tip', title: tip }, t));
    planBox.replaceChildren(
      el('div', { class: 'muted small' }, 'Stan w Selly odczytany ' + magTime(f.plan.ms) + ' — ' + f.plan.name + '.'),
      el('div', { class: 'table-wrap' }, el('table', { id: 'magChgTable' },
        el('thead', null, el('tr', null, th('Magazyn', 'Magazyn'), th('Było', 'Stan w Selly teraz (odczyt na żywo)', true), th('Będzie', 'Stan w Selly po zapisie', true))),
        el('tbody', null, f.plan.rows.map(r => el('tr', null, el('td', null, whName(r.wh), r.attached ? null : el('span', { class: 'muted small', title: 'Produkt nie jest jeszcze przypięty do tego magazynu w Selly — zapis go przypnie' }, ' (przypnie)')),
          el('td', { class: 'n' }, nf(r.was)), el('td', { class: 'n' }, el('strong', null, nf(r.will)))))))),
      f.plan.rows.length > 1 ? el('div', { class: 'muted small' }, 'Selly nie ma przesunięcia jednym zapisem — panel zapisze najpierw ubytek, potem przybytek. Jeśli drugi zapis się nie uda, zobaczysz to tutaj.') : null);
  }
  preview.addEventListener('click', async () => {
    reset();
    const p = findP();
    if (!p) { f.err = 'Wybierz produkt z listy podpowiedzi.'; return paintPlan(); }
    if (f.type === 'przesuniecie' && !f.from) { f.err = 'Wybierz magazyn, z którego przesuwasz.'; return paintPlan(); }
    if (!f.to) { f.err = 'Wybierz magazyn' + (f.type === 'przesuniecie' ? ' docelowy.' : '.'); return paintPlan(); }
    if (f.type === 'przesuniecie' && f.from === f.to) { f.err = 'Magazyn źródłowy i docelowy muszą być różne.'; return paintPlan(); }
    preview.disabled = true; planBox.replaceChildren(el('div', { class: 'loading' }, el('span', { class: 'spinner' }), ' Odczytuję stan w Selly…'));
    try {
      const live = await api('mag:sellyLive', { id: p.id });
      const plan = chgPlan(f, live);
      if (plan.err) f.err = plan.err; else f.plan = { ...plan, id: p.id, name: p.name, ms: live.ms };
    } catch (e) { f.err = netErr(e) && offlineNow() ? 'Brak zasięgu — podgląd odczytuje stan z Selly. Spróbuj ponownie po powrocie połączenia.' : 'Nie udało się odczytać stanu z Selly: ' + (e.message || 'błąd'); }
    preview.disabled = false; paintPlan();
  });
  save.addEventListener('click', async () => {
    const plan = f.plan; if (!plan || !plan.rows) return;
    const queued = plan.rows.length === 1 && plan.rows[0].attached;   // jeden zapis bezwzględny → kolejka (powtórka nic nie psuje)
    if (!queued && offlineNow()) { f.plan = null; f.err = MSG_NO_NET; paintPlan(); return; }
    f.busy = true; paintPlan();
    if (queued) {
      const r = plan.rows[0];
      let out;
      try { out = await sendQueued({ id: plan.id, label: plan.name + ' · ' + whName(r.wh) + ' = ' + nf(r.will), action: 'products:setStock', params: { id: plan.id, whId: r.wh, qty: r.will } }); }
      catch (e) { out = { state: 'rejected', error: e.message || 'błąd' }; }
      f.busy = false; f.plan = null;
      f.result = out.state === 'ok' ? el('div', { class: 'notice', role: 'status' }, 'Zapisano w Selly: ' + whName(r.wh) + ' ' + nf(r.was) + ' → ' + nf(r.will) + '.')
        : out.state === 'waiting' ? el('div', { class: 'notice info', role: 'status', id: 'magChgQueued' }, 'Brak zasięgu — zapis „' + whName(r.wh) + ' = ' + nf(r.will) + '” czeka w kolejce i wyśle się sam po powrocie sieci (licznik „czeka” w górnym pasku). Możesz pracować dalej.')
        : el('div', { class: 'notice error', role: 'alert' }, 'Nie zapisano: ' + whName(r.wh) + ' (' + out.error + '). Sprawdź stan w Selly i popraw go tutaj.');
      if (out.state !== 'rejected') f.qty = '';
      if (out.state === 'ok') { flash('', 'Zapisano w Selly'); await magLoadSelly(); }
      magRender();
      return;
    }
    const done = [], failed = [];
    for (const r of plan.rows) {   // ubytek pierwszy (przesunięcie): przy błędzie drugiego zapisu towar nie „rozmnaża się” w Selly
      try {
        if (r.attached) await api('products:setStock', { id: plan.id, whId: r.wh, qty: r.will });
        else await api('products:stockAdd', { id: plan.id, whId: r.wh, qty: r.will });
        done.push(r);
      } catch (e) { failed.push({ r, msg: netErr(e) && offlineNow() ? 'brak zasięgu — spróbuj ponownie po powrocie sieci' : (e.message || 'błąd') }); break; }
    }
    const left = plan.rows.slice(done.length + failed.length);
    f.busy = false; f.plan = null;
    f.result = failed.length
      ? el('div', { class: 'notice error', role: 'alert' }, (done.length ? 'Zapisano w Selly: ' + done.map(r => whName(r.wh) + ' = ' + nf(r.will)).join(', ') + '. ' : '') +
        'Nie zapisano: ' + whName(failed[0].r.wh) + ' (' + failed[0].msg + ')' + (left.length ? ' ani ' + left.map(r => whName(r.wh)).join(', ') : '') + '. Sprawdź stan w Selly i popraw go tutaj.')
      : el('div', { class: 'notice', role: 'status' }, 'Zapisano w Selly: ' + done.map(r => whName(r.wh) + ' ' + nf(r.was) + ' → ' + nf(r.will)).join(', ') + '.');
    if (!failed.length) { flash('', 'Zapisano w Selly'); f.qty = ''; }
    await magLoadSelly();
    magRender();
  });
  box.append(el('div', { class: 'card', id: 'magZmiana' }, el('h2', null, 'Zmień stan w Selly'),
    el('p', { class: 'muted small' }, 'Zmiana trafia od razu do Selly — sklep i wszystkie ekrany zobaczą nowy stan. Przed zapisem zobaczysz „było → będzie” według stanu odczytanego z Selly w tej chwili.'),
    dl, fields,
    smWarn ? el('div', { class: 'notice warn', id: 'magChgSm' }, SM_TIP + ' ', el('a', { href: '#/speedmail' }, 'Przejdź do Wysyłki SpeedMail')) : null,
    el('div', { class: 'row' }, preview, save), planBox, msg));
  paintPlan();
  return box;
}

/** Ile produktów ma już znane stany magazynów wg Selly, jak świeże są dane i „Uzupełnij z Selly”. */
