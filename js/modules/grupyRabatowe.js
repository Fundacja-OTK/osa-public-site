// „Grupy rabatowe” (#/grupy-rabatowe, Asortyment → Sprzedaż hurtowa): lista grup Selly (core/listView.js, dane z price:groupsList — lista Selly
// + indeks progów + liczba produktów z kopii panelu), karta grupy #/grupy-rabatowe/<id> (progi, nazwa, produkty w grupie, przenoszenie produktów,
// usuwanie) i „Porządki” (nieużywane grupy panelu, „Uporządkuj grupy…” — puste grupy panelu ≥ 24 h, grupy o identycznych progach — scalanie). Serwer rozstrzyga: modules/priceGroupsAdmin.js
// (zmiana grupy ręcznej albo używanej przez > 1 produkt, usuwanie i scalanie — tylko administrator; usunięcie tylko po potwierdzeniu w Selly,
// że grupy nikt nie używa). Treść z Selly wyłącznie przez el() / textContent.
import { el, flash, plural, statusPill, loadingBox } from '../core/ui.js?v=56c844f7';
import { listView } from '../core/listView.js?v=56c844f7';
import { confirmDialog } from '../core/confirm.js?v=56c844f7';
import { api, ctx } from '../core/client.js?v=56c844f7';
import { go } from '../core/router.js?v=56c844f7';
import { PRICE_SELLY as PS } from '../lib/priceCore.js?v=56c844f7';

const FIELDS = ['price', 'discount_price_level_1', 'discount_price_level_2', 'discount_price_level_3'];
const COL = { price: 'Detal', discount_price_level_1: 'Poziom 1', discount_price_level_2: 'Poziom 2', discount_price_level_3: 'Poziom 3' };
const COL_TIP = { price: 'Rabat dla klienta detalicznego (cena sklepowa)', discount_price_level_1: 'Rabat dla klientów z poziomem cen 1 (hurt)',
  discount_price_level_2: 'Rabat dla klientów z poziomem cen 2', discount_price_level_3: 'Rabat dla klientów z poziomem cen 3' };
const KIND = { qty: ['wg ilości', 'Rabaty za liczbę sztuk w zamówieniu (progi „od N szt.”) — tylko te grupy mają progi'], orders: ['wg zamówień', 'Rabat za liczbę / wartość wcześniejszych zamówień klienta — bez progów ilościowych'],
  value: ['wg wartości', 'Rabat za wartość zamówienia — bez progów ilościowych'], other: ['inny', 'Grupa bez progów ilościowych'], '': ['?', 'Rodzaj grupy jeszcze nieodczytany z Selly'] };
const MOVE_CHUNK = 20;
const newOp = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op' + Math.random().toString(36).slice(2) + Date.now().toString(36));
const isAdmin = () => !!(ctx.boot && ctx.boot.isAdmin);
const noun = n => plural(n, 'produkt', 'produkty', 'produktów');
const S = { root: null, listBox: null, detailBox: null, lv: null, data: null, listHash: '#/grupy-rabatowe', seq: 0, cleanBox: null };
const href = id => '#/grupy-rabatowe/' + encodeURIComponent(id);
const num = v => Number(String(v == null ? '' : v).replace(',', '.')) || 0;
const zl = gr => (gr == null ? '—' : (gr / 100).toFixed(2).replace('.', ',') + ' zł');

/** „−2 %” / „−0,50 zł” / „0”. */
const cellText = c => (c && num(c.val) ? '−' + String(c.val).replace('.', ',').replace(/,00$/, '') + (c.typ === 'procent' ? ' %' : ' zł') : '0');
/** Skrót progów (detal): „od 50: −2 % · od 100: −4 %”; „(+ poziomy)”, gdy poziomy 1–3 mają własne rabaty. */
export const tierShort = ts => (!ts ? '—' : !ts.length ? 'bez progów' : ts.map(t => 'od ' + num(t.min) + ': ' + cellText((t.cells || {}).price)).join(' · ') +
  (ts.some(t => Object.keys(t.cells || {}).some(k => k !== 'price' && num(t.cells[k].val))) ? ' (+ poziomy)' : ''));
/** Cena za sztukę po rabacie progu (kwota w zł albo % — jak Selly i kalkulator). */
const applyCell = (unitGr, c) => (!c || !num(c.val) ? unitGr : c.typ === 'kwota' ? unitGr - Math.round(num(c.val) * 100) : Math.round(unitGr * (10000 - Math.round(num(c.val) * 100)) / 10000));
const tierAt = (ts, q) => (ts || []).filter(t => num(t.min) <= q).sort((a, b) => num(b.min) - num(a.min))[0] || null;
/** Różnica progów słowami: dodane / usunięte / zmienione progi. */
export function tierDiff(a, b) {
  const ma = (a || []).map(t => num(t.min)), mb = (b || []).map(t => num(t.min));
  const added = mb.filter(q => !ma.includes(q)), removed = ma.filter(q => !mb.includes(q));
  const changed = mb.filter(q => ma.includes(q) && !PS.tiersEqual([tierAt(a, q)], [tierAt(b, q)]));
  const part = (l, qs) => (qs.length ? l + ': ' + qs.map(q => 'od ' + q + ' szt.').join(', ') : '');
  return [part('dodane', added), part('usunięte', removed), part('zmienione', changed)].filter(Boolean).join('; ');
}
function notesOf(r) {
  const out = [];
  if (r.osa && !r.products) out.push('nieużywana grupa panelu');
  else if (!r.products) out.push('bez produktów (wg kopii panelu)');
  if (r.same && r.same.length) out.push('identyczne progi jak nr ' + r.same.join(', '));
  if (r.cleanup) out.push('do porządków');
  return out;
}

// ── Lista ──
async function loadList() {
  let d = await api('price:groupsList', {});
  for (let i = 0; i < 4 && d.pending && !d.limited; i++) d = await api('price:groupsList', {});   // indeks progów porcjami (≤ 8 kart na wywołanie)
  S.data = d;
  return { rows: d.rows, total: d.rows.length };
}
function buildList() {
  S.cleanBox = el('div', { id: 'grClean' });
  S.lv = listView({
    id: 'gr', route: '/grupy-rabatowe', title: 'Grupy rabatowe', noun: ['grupa', 'grupy', 'grup'], loadingText: 'Wczytuję grupy rabatowe z Selly…',
    intro: [el('p', { class: 'intro' }, 'Grupy rabatowe Selly: progi „od N szt.” dają rabat za ilość wszystkim produktom w grupie. Otwórz grupę, żeby zobaczyć jej produkty, zmienić progi albo przenieść produkty. Grupy „OSA: …” tworzy kalkulator cen.')],
    columns: [
      { key: 'name', label: 'Nazwa', sort: true, value: r => r.name, tip: 'Nazwa grupy w Selly — otwiera kartę grupy', locked: true,
        cell: r => el('td', null, el('a', { href: href(r.id), class: 'cell-name', title: 'Otwórz kartę grupy nr ' + r.id }, r.name || 'Grupa ' + r.id), el('span', { class: 'muted small' }, ' · nr ' + r.id)) },
      { key: 'kind', label: 'Typ', sort: true, value: r => (KIND[r.kind] || KIND[''])[0], tip: 'Rodzaj grupy w Selly: wg ilości (progi), wg zamówień, wg wartości',
        cell: r => { const k = KIND[r.kind] || KIND['']; return el('td', { class: 'tip', title: k[1] }, k[0]); } },
      { key: 'tiers', label: 'Progi', value: r => tierShort(r.tiers), tip: 'Progi grupy w skrócie: od ilu sztuk i jaki rabat dla klienta detalicznego; „(+ poziomy)” — poziomy cen 1–3 mają własne rabaty',
        cell: r => el('td', { class: 'small' }, r.kind === 'qty' ? tierShort(r.tiers) : '—') },
      { key: 'osa', label: 'Pochodzenie', sort: true, value: r => (r.osa ? 'panel' : 'ręczna'), tip: 'panel — grupa utworzona przez kalkulator cen (nieużywaną panel sam usuwa); ręczna — utworzona w Selly (panel zmienia ją tylko na polecenie administratora)',
        cell: r => el('td', null, statusPill(r.osa ? 'panel' : 'ręczna', r.osa ? 'neutral' : 'ok', r.osa ? 'Utworzona przez kalkulator cen (OSA:)' : 'Utworzona ręcznie w Selly')) },
      { key: 'products', label: 'Produkty', sort: true, num: true, value: r => r.products, tip: 'Ile produktów jest w grupie — z kopii panelu (synchronizacja co ok. 10 min)', cell: r => String(r.products) },
      { key: 'notes', label: 'Uwagi', value: r => notesOf(r).join('; '), tip: 'Nieużywane grupy, grupy o identycznych progach i oznaczone do porządków (szczegóły w „Porządki”)',
        cell: r => { const n = notesOf(r); return el('td', { class: 'small' + (n.length ? ' tip' : ''), title: r.cleanup || n.join('; ') }, n.join('; ') || '—'); } },
    ],
    local: { searchFields: ['name', 'id'], match: (r, st) => {
      const f = st.filters || {};
      if (f.kind && r.kind !== f.kind) return false;
      if (f.show === 'unused' && r.products) return false;
      if (f.show === 'osa' && !r.osa) return false;
      if (f.show === 'manual' && r.osa) return false;
      if (f.show === 'dup' && !(r.same && r.same.length)) return false;
      if (f.show === 'cleanup' && !r.cleanup && !(r.osa && !r.products) && !(r.same && r.same.length)) return false;
      return true;
    } },
    filters: [
      { key: 'show', label: 'Pokaż', tip: 'Zawęża listę: grupy bez produktów, utworzone przez panel, ręczne, o identycznych progach albo wszystkie do porządków',
        options: [['unused', 'nieużywane'], ['osa', 'grupy panelu'], ['manual', 'ręczne'], ['dup', 'identyczne progi'], ['cleanup', 'do porządków']] },
      { key: 'kind', label: 'Typ', tip: 'Rodzaj grupy w Selly', options: [['qty', 'wg ilości'], ['orders', 'wg zamówień'], ['value', 'wg wartości']] },
    ],
    defaultSort: { key: 'name', dir: 'asc' }, search: { placeholder: 'Szukaj: nazwa albo numer grupy' },
    load: () => loadList(),
    onData: d => renderCleanup(),
    open: r => go('/grupy-rabatowe/' + encodeURIComponent(r.id)),
    top: [S.cleanBox],
    empty: 'W Selly nie ma grup rabatowych.', emptyFiltered: 'Żadna grupa nie pasuje do filtrów.',
    headActions: [el('a', { href: '#/hurt', class: 'btn-secondary', title: 'Ten sam ekran w układzie Selly (wszystkie pola grupy, dodawanie nowej grupy)' }, 'Widok Selly'),
      el('a', { href: '#/ustalanie-cen', class: 'btn-secondary', title: 'Kalkulator cen — pakiety produktu trafiają do grup „OSA: …”; „Wczytaj gotową grupę…” przy pakietach' }, 'Ustalanie cen')],
  });
  S.listBox = el('div', null, S.lv.node);
  S.root.prepend(S.listBox);
}

// ── Porządki: nieużywane grupy panelu, grupy o identycznych progach (scalanie), grupy wstrzymane przy sprzątaniu ──
function renderCleanup() {
  const d = S.data;
  if (!d || !S.cleanBox) return;
  const rows = d.rows, byId = id => rows.find(r => r.id === id);
  const unused = rows.filter(r => r.osa && !r.products);
  const seen = new Set(), clusters = [];
  for (const r of rows) if (r.same && r.same.length && !seen.has(r.id)) { const c = [r.id, ...r.same].map(byId).filter(Boolean); c.forEach(x => seen.add(x.id)); clusters.push(c); }
  const held = rows.filter(r => r.cleanup);
  const n = unused.length + clusters.length + held.filter(r => !unused.includes(r)).length;
  if (!n) { S.cleanBox.replaceChildren(); return; }
  const admin = isAdmin(), why = !admin ? 'Tylko administrator panelu' : !d.canWrite ? d.why : '';
  const delBtn = r => el('button', { type: 'button', class: 'danger small', id: 'grDel_' + r.id, disabled: why ? true : null, title: why || 'Usuwa grupę nr ' + r.id + ' z Selly — najpierw panel sprawdzi w Selly, że żaden produkt jej nie używa', onclick: () => removeGroup(r) }, 'Usuń');
  const cluster = c => {
    const keep = c.slice().sort((a, b) => b.products - a.products || (a.osa - b.osa) || Number(a.id) - Number(b.id))[0];
    return el('li', null, 'Identyczne progi (' + tierShort(keep.tiers) + '): ', c.map((x, i) => [i ? ', ' : '', el('a', { href: href(x.id) }, x.name + ' (nr ' + x.id + ', ' + x.products + ' ' + noun(x.products) + ')')]), ' ',
      c.filter(x => x !== keep).map(x => el('button', { type: 'button', class: 'secondary small', id: 'grMerge_' + x.id, disabled: why ? true : null,
        title: why || 'Przepina produkty grupy nr ' + x.id + ' do grupy nr ' + keep.id + ' (progi identyczne — ceny bez zmian) i usuwa pustą grupę nr ' + x.id, onclick: () => mergeGroups(keep, x) }, 'Scal nr ' + x.id + ' → nr ' + keep.id)));
  };
  const tidy = unused.length || held.length ? el('div', { class: 'cw-opts' }, el('button', { type: 'button', class: 'secondary', id: 'grTidy', disabled: why ? true : null,
    title: why || 'Pokazuje, które puste grupy utworzone przez kalkulator cen (bez produktów od co najmniej 24 h) panel usunie z Selly — usuwa dopiero po potwierdzeniu. Grup ręcznych nie dotyka.',
    onclick: () => tidyGroups() }, 'Uporządkuj grupy…')) : null;
  S.cleanBox.replaceChildren(el('details', { class: 'fp-sec fold card', id: 'grCleanFold' },
    el('summary', { title: 'Grupy, które można usunąć albo scalić — każda zmiana po podglądzie i potwierdzeniu (administrator)' }, 'Porządki (' + n + ')'),
    tidy,
    unused.length ? [el('h4', null, 'Nieużywane grupy panelu'), el('p', { class: 'cw-hint' }, 'Grupy „OSA: …”, w których kopia panelu nie widzi produktów. Przed usunięciem panel sprawdza to jeszcze w Selly.'),
      el('ul', { id: 'grUnused' }, unused.map(r => el('li', null, el('a', { href: href(r.id) }, r.name + ' (nr ' + r.id + ')'), ' — ' + tierShort(r.tiers) + ' ', delBtn(r))))] : null,
    clusters.length ? [el('h4', null, 'Grupy o identycznych progach'), el('p', { class: 'cw-hint' }, 'Scalenie przepina produkty do jednej grupy (ceny się nie zmieniają — progi są takie same) i usuwa pustą.'), el('ul', { id: 'grDups' }, clusters.map(cluster))] : null,
    held.length ? [el('h4', null, 'Wstrzymane przy sprzątaniu'), el('ul', { id: 'grHeld' }, held.map(r => el('li', null, el('a', { href: href(r.id) }, r.name + ' (nr ' + r.id + ')'), ' — ' + r.cleanup)))] : null));
}
/** „Uporządkuj grupy…”: podgląd z serwera (price:groupsCleanupPlan — co zostanie usunięte, co pominięte i dlaczego), jedno potwierdzenie z listą grup, usunięcie
 *  (price:groupsCleanup — administrator; serwer liczy podgląd od nowa i usuwa najwyżej `max` grup naraz). */
async function tidyGroups() {
  let d;
  try { d = await api('price:groupsCleanupPlan', {}); } catch (e) { flash('', 'Nie udało się przygotować porządków: ' + (e.message || 'błąd'), 'error'); return; }
  const take = d.ready.slice(0, d.max), gn = k => plural(k, 'grupę', 'grupy', 'grup');
  const li = r => el('li', null, el('a', { href: href(r.id) }, r.name || 'Grupa ' + r.id), ' (nr ' + r.id + ')' + (r.why ? ' — ' + r.why : ' — bez produktów od ' + r.hours + ' h'));
  const body = el('div', null,
    el('p', null, 'Puste grupy z kalkulatora cen (bez produktów od co najmniej ' + d.ageHours + ' h). Ceny się nie zmienią:'),
    take.length ? el('ul', { id: 'grTidyReady' }, take.map(li)) : null,
    d.ready.length > take.length ? el('p', { class: 'cw-hint' }, 'Kolejne ' + (d.ready.length - take.length) + ' — w następnym przebiegu (najwyżej ' + d.max + ' naraz, żeby nie wyczerpać limitu zapytań Selly).') : null,
    d.skip.length ? el('details', { class: 'fold', id: 'grTidySkip' }, el('summary', { title: 'Grupy utworzone przez panel, których te porządki nie usuwają — z powodem' }, 'Pominięte grupy panelu (' + d.skip.length + ')'),
      el('ul', null, d.skip.map(li))) : null,
    d.foreign ? el('p', { class: 'muted small' }, 'Grupy „OSA: …” utworzone poza panelem: ' + d.foreign + ' — panel ich nie usuwa.') : null,
    el('p', { class: 'muted small' }, 'Grupę, której w Selly używa choć jeden produkt, panel pominie. Usuniętej grupy nie da się przywrócić.'));
  if (!take.length) { flash('', 'Nie ma pustych grup do usunięcia' + (d.skip.length ? ' (pominięte ' + d.skip.length + ': ' + d.skip[0].why + ')' : '') + '.'); return; }
  const op = newOp();
  const ok = await confirmDialog({ id: 'grTidyDlg', title: 'Usunąć ' + take.length + ' ' + gn(take.length) + ' z Selly?', danger: true, write: 'produkty', confirmLabel: 'Usuń ' + take.length + ' ' + gn(take.length), body,
    onConfirm: async () => {
      const res = await api('price:groupsCleanup', { ids: take.map(r => r.id), confirm: true, opId: op });
      const parts = ['usunięto ' + res.removed.length + ' ' + gn(res.removed.length)];
      if (res.held.length) parts.push('wstrzymane ' + res.held.length + ' (powód w „Porządkach”)');
      if (res.skipped.length) parts.push('pominięte ' + res.skipped.length + ' (' + res.skipped[0].why + ')');
      flash('', 'Porządki: ' + parts.join(', ') + '.', res.held.length ? 'error' : undefined);
    } });
  if (ok) S.lv.reload();
}
async function removeGroup(r) {
  const op = newOp();
  const ok = await confirmDialog({ id: 'grDelDlg', title: 'Usunąć grupę rabatową „' + (r.name || 'nr ' + r.id) + '”?', danger: true, write: 'produkty', confirmLabel: 'Usuń z Selly',
    body: 'Grupa nr ' + r.id + ' zniknie z Selly razem z progami. Jeśli używa jej choć jeden produkt, panel nic nie usunie. Tego nie da się cofnąć z panelu.',
    onConfirm: async () => {
      const res = await api('price:groupsDelete', { groupId: r.id, confirm: true, opId: op });
      flash('', res.deleted ? 'Usunięto grupę nr ' + r.id + '.' : 'Grupa nr ' + r.id + ' nadal jest w Selly — sprawdź w Selly.', res.deleted ? undefined : 'error');
    } });
  if (!ok) return;
  if (location.hash.startsWith(href(r.id))) go('/grupy-rabatowe'); else S.lv.reload();
}
async function mergeGroups(keep, drop) {
  const op = newOp();
  const ok = await confirmDialog({ id: 'grMergeDlg', title: 'Scalić grupę nr ' + drop.id + ' z nr ' + keep.id + '?', write: 'produkty', confirmLabel: 'Scal',
    body: el('div', null, el('p', null, 'Produkty grupy „' + drop.name + '” (' + drop.products + ' ' + noun(drop.products) + ' wg kopii panelu) przejdą do „' + keep.name + '”. Progi obu grup są identyczne (panel sprawdzi to w Selly), więc ceny się nie zmienią.'),
      el('p', null, 'Pusta grupa nr ' + drop.id + ' zostanie usunięta, gdy Selly potwierdzi, że nikt jej nie używa.')),
    onConfirm: async ({ fail }) => {
      let res, guard = 0;
      do { res = await api('price:groupsMerge', { keep: keep.id, drop: drop.id, confirm: true, opId: op + ':' + guard }); guard++; }
      while (res.remaining > 0 && res.moved.length && !res.failed.length && guard < 20);
      if (res.failed.length) { fail('Nie przeniesiono ' + res.failed.length + ' ' + noun(res.failed.length) + ' (' + res.failed[0].why + ') — spróbuj ponownie.'); return; }
      flash('', res.deleted ? 'Scalono: produkty w grupie nr ' + keep.id + ', grupa nr ' + drop.id + ' usunięta.' : 'Produkty przeniesione do nr ' + keep.id + '; grupa nr ' + drop.id + ' została (' + (res.why || 'zostały w niej produkty') + ').');
    } });
  if (ok) S.lv.reload();
}

// ── Karta grupy ──
async function renderDetail(id) {
  const seq = ++S.seq;
  S.detailBox.replaceChildren(el('div', { class: 'card' }, loadingBox('Wczytuję grupę z Selly…')));
  let g;
  try { g = await api('price:groupsGet', { groupId: id }); }
  catch (e) {
    if (seq !== S.seq) return;
    S.detailBox.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error', id: 'grErr' }, 'Nie udało się wczytać grupy: ' + ((e && e.message) || 'błąd') + ' ',
      el('a', { href: S.listHash }, '← Wróć do listy'), ' ', el('button', { type: 'button', class: 'secondary small', onclick: () => renderDetail(id) }, 'Spróbuj ponownie'))));
    return;
  }
  if (seq !== S.seq) return;
  const admin = isAdmin(), n = g.productsN, needAdmin = n > 1 || !g.osa;
  const editWhy = !g.quantity ? 'Grupa nie jest „wg ilości” — nie ma progów; zmienisz ją w widoku Selly' : !g.canWrite ? g.why : needAdmin && !admin ? 'Grupę ' + (g.osa ? 'używaną przez ' + n + ' ' + noun(n) : 'ręczną (spoza panelu)') + ' zmienia tylko administrator panelu' : '';
  const delWhy = !admin ? 'Usuwa tylko administrator panelu' : n ? 'Grupa ma produkty — najpierw przenieś je do innej grupy' : !g.canWrite ? g.why : '';
  const editHost = el('div', { id: 'grEditHost' });
  const tiersTable = ts => el('div', { class: 'cw-scroll' }, el('table', { class: 'cw-diff-t', id: 'grTiers' },
    el('thead', null, el('tr', null, el('th', { title: 'Próg: od ilu sztuk w zamówieniu działa rabat' }, 'Od (szt.)'), FIELDS.map(f => el('th', { class: 'n', title: COL_TIP[f] }, COL[f])))),
    el('tbody', null, ts.map(t => el('tr', null, el('td', null, String(num(t.min))), FIELDS.map(f => el('td', { class: 'n' }, cellText((t.cells || {})[f]))))))));
  S.detailBox.replaceChildren(
    el('div', { class: 'card' },
      el('div', { class: 'ord-detail-top' }, el('a', { href: S.listHash, class: 'btn-link', id: 'grBack', title: 'Wróć do listy z zachowanymi filtrami' }, '← Wróć do listy'), el('span', { class: 'spacer' }),
        el('a', { href: '#/hurt', class: 'btn-secondary', title: 'Grupy w układzie Selly — wszystkie pola grupy (rabaty poziomów, warunki zamówień, uwagi); otwórz tam grupę nr ' + id }, 'Widok Selly')),
      el('div', { class: 'card-head' }, el('h2', { id: 'grTitle' }, g.name || 'Grupa ' + id)),
      el('p', { class: 'cw-hint' }, 'Nr ' + id + ' · ', statusPill(g.quantity ? 'wg ilości' : 'bez progów', 'neutral', g.quantity ? KIND.qty[1] : 'Grupa innego rodzaju niż „wg ilości”'), ' ',
        statusPill(g.osa ? 'panel' : 'ręczna', g.osa ? 'neutral' : 'ok', g.osa ? 'Utworzona przez kalkulator cen' : 'Utworzona ręcznie w Selly'), ' · ',
        el('span', { class: 'tip', title: 'Liczba produktów z kopii panelu (synchronizacja co ok. 10 min)' }, n + ' ' + noun(n))),
      g.cleanup ? el('p', { class: 'notice warn cw-small', id: 'grHeldNote' }, 'Do porządków: ' + g.cleanup) : null,
      g.quantity ? (g.tiers.length ? tiersTable(g.tiers) : el('p', { class: 'muted' }, 'Grupa nie ma progów.')) : el('p', { class: 'muted' }, 'To nie jest grupa „Rabaty wg ilości” — nie ma progów ilościowych.'),
      el('div', { class: 'cw-opts' },
        el('button', { type: 'button', class: 'secondary', id: 'grEdit', write: 'produkty', disabled: editWhy ? true : null, title: editWhy || 'Zmień progi i nazwę grupy — przed zapisem podgląd zmian cen produktów', onclick: () => editTiers(g, editHost) }, 'Zmień progi…'),
        el('button', { type: 'button', class: 'danger', id: 'grDelete', disabled: delWhy ? true : null, title: delWhy || 'Usuwa pustą grupę z Selly (po sprawdzeniu w Selly, że nikt jej nie używa)', onclick: () => removeGroup({ id, name: g.name }) }, 'Usuń grupę')),
      editHost),
    productsCard(g));
}

/** Edytor progów i nazwy: podgląd różnic i cen produktów przed zapisem; zapis z potwierdzeniem (administrator przy grupie ręcznej / wspólnej). */
function editTiers(g, host) {
  const rows = g.tiers.map(t => ({ min: String(num(t.min)), cells: Object.fromEntries(FIELDS.map(f => [f, { typ: ((t.cells || {})[f] || {}).typ || 'procent', val: ((t.cells || {})[f] || {}).val ? String(num(t.cells[f].val)).replace('.', ',') : '' }])) }));
  const name = el('input', { type: 'text', id: 'grName', value: g.name, maxlength: 60, 'aria-label': 'Nazwa grupy', title: 'Nazwa grupy w Selly (1–60 znaków). Grupa panelu z nazwą bez „OSA: ” staje się ręczna — panel nie usunie jej sam.' });
  const preview = el('div', { id: 'grPreview' });
  const tbody = el('tbody');
  const read = () => rows.map(r => ({ min: r.min.trim(), cells: Object.fromEntries(FIELDS.filter(f => String(r.cells[f].val).trim() !== '').map(f => [f, { typ: r.cells[f].typ, val: String(r.cells[f].val).trim().replace(',', '.') }])) }));
  const valid = () => { const t = read(); const mins = t.map(x => Number(x.min)); return t.every(x => /^\d{1,8}$/.test(x.min) && Number(x.min) >= 1 && Object.values(x.cells).every(c => /^\d{1,6}(\.\d{1,2})?$/.test(c.val) && !(c.typ === 'procent' && Number(c.val) > 100))) && new Set(mins).size === mins.length; };
  function paintPreview() {
    if (!valid()) { preview.replaceChildren(el('p', { class: 'notice warn cw-small', role: 'alert' }, 'Popraw progi: „od” — liczba całkowita sztuk (bez powtórzeń), rabat — liczba z najwyżej dwoma miejscami po przecinku, procent do 100.')); return; }
    const next = read(), diff = tierDiff(g.tiers, next), renamed = name.value.trim() !== g.name;
    const sample = (g.products || []).filter(p => p.priceGr != null).slice(0, 10), qs = [...new Set([...g.tiers, ...next].map(t => num(t.min)))].sort((a, b) => a - b).slice(0, 6);
    preview.replaceChildren(
      el('p', { class: diff || renamed ? 'notice info cw-small' : 'muted small', id: 'grDiff' }, diff || renamed ? ['Zmiany: ', [diff, renamed ? 'nazwa' : ''].filter(Boolean).join('; ').replace(/\.$/, ''), '. ', g.productsN ? el('strong', null, 'Zmieni ceny ' + g.productsN + ' ' + noun(g.productsN) + ' w tej grupie.') : 'Grupa nie ma produktów.'] : 'Bez zmian.'),
      diff && sample.length ? el('div', { class: 'cw-scroll' }, el('table', { class: 'cw-diff-t', id: 'grImpact' },
        el('thead', null, el('tr', null, el('th', { title: 'Produkt w grupie (kopia panelu)' }, 'Produkt'), el('th', { class: 'n', title: 'Cena sklepowa 1 szt. (brutto)' }, '1 szt.'),
          qs.map(q => el('th', { class: 'n', title: 'Cena za sztukę dla klienta detalicznego przy ' + q + ' szt.: teraz → po zapisie' }, q + ' szt.')))),
        el('tbody', null, sample.map(p => el('tr', null, el('td', null, p.name || 'Produkt ' + p.id), el('td', { class: 'n' }, zl(p.priceGr)),
          qs.map(q => { const a = applyCell(p.priceGr, (tierAt(g.tiers, q) || { cells: {} }).cells.price), b = applyCell(p.priceGr, (tierAt(next, q) || { cells: {} }).cells.price);
            return el('td', { class: 'n' + (a !== b ? ' bm-warn' : '') }, a === b ? zl(a) : zl(a) + ' → ' + zl(b)); })))))) : null,
      diff && g.productsN > sample.length ? el('p', { class: 'muted small' }, 'Podgląd pokazuje ' + sample.length + ' z ' + g.productsN + ' produktów (detal). Rabaty poziomów 1–3 zmieniają się tak, jak w tabeli progów.') : null);
  }
  function paintRows() {
    tbody.replaceChildren(...rows.map((r, i) => el('tr', null,
      el('td', null, el('input', { type: 'text', inputmode: 'numeric', class: 'cw-pkged-in', id: 'grMin_' + i, value: r.min, 'aria-label': 'Próg ' + (i + 1) + ' — od ilu sztuk', oninput: ev => { r.min = ev.target.value; paintPreview(); } })),
      FIELDS.map(f => el('td', { class: 'n gr-cell' },
        el('select', { id: 'grTyp_' + i + '_' + f, 'aria-label': COL[f] + ' — rodzaj rabatu', title: 'Rodzaj rabatu: procent od ceny albo kwota w zł na sztuce', onchange: ev => { r.cells[f].typ = ev.target.value; paintPreview(); } },
          el('option', { value: 'procent', selected: r.cells[f].typ === 'procent' ? true : null }, '%'), el('option', { value: 'kwota', selected: r.cells[f].typ === 'kwota' ? true : null }, 'zł')),
        el('input', { type: 'text', inputmode: 'decimal', class: 'cw-pkged-in', id: 'grVal_' + i + '_' + f, value: r.cells[f].val, 'aria-label': COL[f] + ' — rabat progu ' + (i + 1), title: 'Rabat (puste = bez rabatu w tej kolumnie)', oninput: ev => { r.cells[f].val = ev.target.value; paintPreview(); } }))),
      el('td', null, el('button', { type: 'button', class: 'ghost small', id: 'grRowDel_' + i, title: 'Usuwa próg „od ' + r.min + ' szt.”', onclick: () => { rows.splice(i, 1); paintRows(); paintPreview(); } }, 'Usuń')))));
  }
  const save = el('button', { type: 'button', class: 'primary', id: 'grSave', write: 'produkty', title: 'Pokaże podsumowanie i zapisze progi w Selly (potem odczyt kontrolny)', onclick: () => confirmSave() }, 'Zapisz w Selly…');
  async function confirmSave() {
    if (!valid()) { paintPreview(); return; }
    const next = read(), newName = name.value.trim();
    if (!newName || newName.length > 60) { flash('', 'Nazwa grupy: 1–60 znaków.', 'error'); return; }
    const shared = g.productsN > 1 || !g.osa, chk = el('input', { type: 'checkbox', id: 'grSharedOk' }), belowChk = el('input', { type: 'checkbox', id: 'grBelowOk' });
    const op = newOp();
    const ok = await confirmDialog({ id: 'grSaveDlg', title: 'Zapisać progi grupy „' + g.name + '”?', write: 'produkty', confirmLabel: 'Zapisz w Selly',
      body: el('div', null, el('p', null, (tierDiff(g.tiers, next) || 'Progi bez zmian') + (newName !== g.name ? '; nowa nazwa: „' + newName + '”' : '') + '.'),
        el('p', null, g.productsN ? 'Zmiana dotyczy wszystkich ' + g.productsN + ' ' + noun(g.productsN) + ' w tej grupie — ich ceny w pakietach zmienią się od razu w sklepie.' : 'Grupa nie ma produktów.'),
        g.admin ? el('label', { class: 'cw-chk' }, belowChk, ' Zatwierdzam, jeśli ceny któregoś produktu spadną poniżej progu minimalnego zysku (ceny z kalkulatora)') : null,
        shared ? el('label', { class: 'cw-chk' }, chk, ' Rozumiem, że zmieniam ' + (g.osa ? 'wspólną grupę' : 'grupę utworzoną ręcznie w Selly') + ' i ceny jej produktów') : null,
        el('p', { class: 'muted small' }, 'Po zapisie panel odczyta grupę z Selly i pokaże wynik.')),
      onConfirm: async ({ fail }) => {
        if (shared && !chk.checked) { fail('Zaznacz potwierdzenie.'); return; }
        const res = await api('price:groupsSave', { groupId: g.id, tiers: next, ...(newName !== g.name ? { name: newName } : {}), confirm: true, expectProducts: g.productsN, ...(g.admin && belowChk.checked ? { confirmBelow: true } : {}), opId: op });
        flash('', res.verified ? 'Zapisano progi grupy „' + res.name + '” (sprawdzono odczytem).' : 'Zapis niepełny — progi w Selly różnią się od zapisanych. Sprawdź grupę w Selly.', res.verified ? undefined : 'error');
      } });
    if (ok) renderDetail(g.id);
  }
  host.replaceChildren(el('div', { class: 'card gr-ed', id: 'grEditor' },
    el('h3', null, 'Zmiana progów'),
    el('label', { class: 'cw-in-l' }, 'Nazwa grupy ', name),
    el('div', { class: 'cw-scroll' }, el('table', { class: 'cw-diff-t', id: 'grEdT' },
      el('thead', null, el('tr', null, el('th', { title: 'Od ilu sztuk w zamówieniu' }, 'Od (szt.)'), FIELDS.map(f => el('th', { class: 'n', title: COL_TIP[f] + ' — % albo zł na sztuce' }, COL[f])), el('th', { title: 'Usuń próg' }, ''))), tbody)),
    el('div', { class: 'cw-opts' }, el('button', { type: 'button', class: 'secondary small', id: 'grRowAdd', title: 'Dodaje pusty próg na końcu', onclick: () => { rows.push({ min: '', cells: Object.fromEntries(FIELDS.map(f => [f, { typ: 'procent', val: '' }])) }); paintRows(); paintPreview(); } }, 'Dodaj próg')),
    preview,
    el('div', { class: 'cw-opts' }, el('button', { type: 'button', class: 'ghost', id: 'grEdCancel', onclick: () => host.replaceChildren() }, 'Anuluj'), save)));
  name.addEventListener('input', paintPreview);
  paintRows(); paintPreview();
}

/** Produkty w grupie (kopia panelu): linki do kart, zaznaczanie i „Przenieś do innej grupy…”. */
function productsCard(g) {
  const sel = new Set(), all = g.products || [];
  const count = el('span', { id: 'grSelN', class: 'muted small', role: 'status' });
  const moveBtn = el('button', { type: 'button', class: 'secondary', id: 'grMove', write: 'produkty', disabled: true, title: 'Zaznacz produkty, które mają przejść do innej grupy rabatowej', onclick: () => moveDialog(g, [...sel]) }, 'Przenieś do innej grupy…');
  const upd = () => { const ab = document.getElementById('grPAll'); if (ab) { ab.indeterminate = sel.size > 0 && sel.size < all.length; ab.checked = sel.size > 0 && sel.size === all.length; } count.textContent = sel.size ? 'zaznaczono ' + sel.size : ''; moveBtn.disabled = !sel.size; moveBtn.title = sel.size ? 'Przenosi zaznaczone produkty (' + sel.size + ') do wybranej grupy — po podglądzie i potwierdzeniu' : 'Zaznacz produkty, które mają przejść do innej grupy rabatowej'; };
  const boxes = all.map(p => el('input', { type: 'checkbox', id: 'grP_' + p.id, 'aria-label': 'Zaznacz ' + (p.name || p.id), onchange: ev => { if (ev.target.checked) sel.add(p.id); else sel.delete(p.id); upd(); } }));
  const allBox = el('input', { type: 'checkbox', id: 'grPAll', 'aria-label': 'Zaznacz wszystkie', title: 'Zaznacz / odznacz wszystkie produkty na liście', onchange: ev => { boxes.forEach((b, i) => { b.checked = ev.target.checked; if (b.checked) sel.add(all[i].id); else sel.delete(all[i].id); }); upd(); } });
  return el('div', { class: 'card', id: 'grProducts' },
    el('div', { class: 'card-head' }, el('h3', null, 'Produkty w grupie (' + g.productsN + ')')),
    !all.length ? el('p', { class: 'muted' }, 'Kopia panelu nie widzi produktów w tej grupie.') : [
      el('div', { class: 'cw-opts' }, moveBtn, count),
      el('div', { class: 'cw-scroll' }, el('table', { class: 'cw-diff-t', id: 'grProdT' },
        el('thead', null, el('tr', null, el('th', { title: 'Zaznacz' }, allBox), el('th', { title: 'Nazwa produktu — otwiera kartę produktu' }, 'Produkt'), el('th', { title: 'Kod producenta' }, 'Kod'),
          el('th', { class: 'n', title: 'Cena sklepowa brutto 1 szt. (kopia panelu)' }, 'Cena'), el('th', { class: 'n', title: 'Ceny poziomów 1 / 2 / 3 (kopia panelu)' }, 'Poziomy 1 / 2 / 3'))),
        el('tbody', null, all.map((p, i) => el('tr', null, el('td', null, boxes[i]), el('td', null, el('a', { href: '#/produkty/' + encodeURIComponent(p.id), class: 'cell-name' }, p.name || 'Produkt ' + p.id)),
          el('td', null, p.code || '—'), el('td', { class: 'n' }, zl(p.priceGr)), el('td', { class: 'n' }, [p.l1Gr, p.l2Gr, p.l3Gr].map(v => (v ? zl(v) : '—')).join(' / '))))))),
      g.productsN > all.length ? el('p', { class: 'muted small' }, 'Pokazano ' + all.length + ' z ' + g.productsN + ' produktów.') : null]);
}
async function moveDialog(g, ids) {
  let list = S.data && S.data.rows;
  if (!list) { try { list = (await api('price:groupsList', {})).rows; } catch (e) { flash('', 'Nie udało się wczytać listy grup: ' + ((e && e.message) || 'błąd'), 'error'); return; } }
  const target = el('select', { id: 'grMoveTo', 'aria-label': 'Grupa docelowa' },
    el('option', { value: '' }, 'Wybierz grupę…'), el('option', { value: '0' }, 'Bez grupy rabatowej (bez rabatów za ilość)'),
    list.filter(r => r.id !== g.id).map(r => el('option', { value: r.id }, r.name + ' (nr ' + r.id + ') — ' + (r.kind === 'qty' ? tierShort(r.tiers) : (KIND[r.kind] || KIND[''])[0]))));
  const op = newOp(), belowChk = el('input', { type: 'checkbox', id: 'grBelowOk' });
  const twiceChk = el('input', { type: 'checkbox', id: 'grDoubleOk' }), twiceBox = el('label', { class: 'cw-chk', id: 'grDoubleBox', hidden: true }, twiceChk, ' Wiem o podwójnym rabacie — przenieś mimo to');
  target.addEventListener('change', () => { twiceChk.checked = false; twiceBox.hidden = true; });
  const ok = await confirmDialog({ id: 'grMoveDlg', title: 'Przenieść ' + ids.length + ' ' + noun(ids.length) + ' do innej grupy?', write: 'produkty', confirmLabel: 'Przenieś',
    body: el('div', null, el('p', null, 'Produkty dostaną rabaty za ilość z grupy docelowej (zmiana od razu w sklepie). Grupa „' + g.name + '” zostaje bez zmian.'), el('label', { class: 'cw-in-l' }, 'Do grupy ', target),
      g.admin ? el('label', { class: 'cw-chk' }, belowChk, ' Zatwierdzam, jeśli ceny któregoś produktu spadną poniżej progu minimalnego zysku') : null, twiceBox,
      el('p', { class: 'muted small' }, 'Zapis po ' + MOVE_CHUNK + ' produktów naraz (limit zapytań Selly); po każdym zapisie panel odczytuje produkt z Selly.')),
    onConfirm: async ({ fail }) => {
      const to = target.value;
      if (to === '') { fail('Wybierz grupę docelową.'); return; }
      let moved = 0, skipped = 0, failed = [];
      for (let i = 0; i < ids.length; i += MOVE_CHUNK) {
        let res;
        try { res = await api('price:groupsMove', { from: g.id, to, ids: ids.slice(i, i + MOVE_CHUNK), confirm: true, ...(g.admin && belowChk.checked ? { confirmBelow: true } : {}), ...(twiceChk.checked ? { confirmDouble: true } : {}), opId: op + ':' + i }); } catch (e) {
          if (!e || !e.detail || e.detail.kind !== 'doubleDiscount') throw e;
          twiceBox.hidden = false; fail(e.message + ' Wybierz inną grupę albo zaznacz zgodę i kliknij „Przenieś”.'); twiceChk.focus(); return;
        }
        moved += res.moved.length; skipped += res.skipped.length; failed = failed.concat(res.failed);
        if (res.failed.length) break;
      }
      if (failed.length) { fail('Przeniesiono ' + moved + ', błąd przy ' + failed.length + ' (' + failed[0].why + ') — spróbuj ponownie.'); return; }
      flash('', 'Przeniesiono ' + moved + ' ' + noun(moved) + (skipped ? '; pominięto ' + skipped + ' (już nie były w tej grupie)' : '') + '.');
    } });
  if (ok) renderDetail(g.id);
}

export default {
  id: 'grupy-rabatowe',
  title: 'Grupy rabatowe',
  routes: ['', '<id>'],
  mount(el0, params) {
    if (!S.root) { S.root = el0; S.detailBox = el('div', { id: 'grDetail' }); S.detailBox.hidden = true; el0.append(S.detailBox); }
    const id = (params && params.parts && params.parts[0]) || '';
    if (!S.lv) buildList();
    S.listBox.hidden = !!id; S.detailBox.hidden = !id;
    if (id) {
      S.lv.stop();
      if (!/^\d{1,9}$/.test(id)) { S.detailBox.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Niepoprawny numer grupy. ', el('a', { href: S.listHash }, '← Wróć do listy')))); return; }
      renderDetail(id);
      return;
    }
    S.seq++;
    S.detailBox.replaceChildren();
    S.listHash = location.hash || '#/grupy-rabatowe';
    S.lv.mount(params && params.query);
  },
  unmount() { if (S.lv) S.lv.stop(); S.seq++; },
};
