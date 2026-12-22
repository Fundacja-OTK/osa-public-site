// Przesyłki → „W drodze” (#/przesylki/w-drodze): paczki nadane z panelu, które od N dni roboczych nie dotarły (etap A — bez zapytań
// do Selly i przewoźników; spec .plan/spec/wysylka.md §1). Dane: shipping:watch (dziennik ship_log + status zamówienia z kopii
// + doręczenie z „Statusów przesyłek FedEx”, gdy jest), ręczny stan paczki: shipping:watchMark, ustawienia: shipping:watchSet.
// Wiadomość dla klienta składa przeglądarka (numer zamówienia, przewoźnik, link śledzenia) — bez danych osobowych z serwera.
import { el, flash, cnt, isUnavailable, copyToClipboard } from '../core/ui.js?v=cf034dfe';
import { listView } from '../core/listView.js?v=cf034dfe';
import { api } from '../core/client.js?v=cf034dfe';
import { S, MSG_UNAVAILABLE, TRACK_URL, courierName, couriers, manuals, statuses, statusName } from './przesylkiStan.js?v=cf034dfe';
import { rowMenu } from './przesylkiKolejka.js?v=cf034dfe';

export const RULE_TIP = 'Liczone od utworzenia listu w panelu, w dniach roboczych (pon–pt, bez świąt); paczki nadane poza panelem nie są tu widoczne.';
const STATE = {
  '': ['w drodze', 'Paczka nadana, nikt jej jeszcze nie oznaczył — a zamówienie nie ma statusu końcowego'],
  checking: ['wyjaśniam', 'Ktoś już to wyjaśnia (u przewoźnika albo z klientem) — paczka zostaje na liście, dopóki nie oznaczysz jej jako doręczonej lub zwróconej'],
};
const daysOf = () => (S.meta && S.meta.watchDays) || 3;
const trackUrl = r => (r.tracking && Object.hasOwn(TRACK_URL, r.carrier) ? TRACK_URL[r.carrier] + encodeURIComponent(r.tracking) : '');
const plDate = ms => new Date(ms).toLocaleDateString('pl-PL', { day: 'numeric', month: 'numeric', year: 'numeric' });

/** Treść wiadomości dla klienta (do wklejenia w e-mail / SMS). */
export function customerMessage(r) {
  const url = trackUrl(r);
  return ['Dzień dobry,', '',
    'Państwa zamówienie nr ' + (r.number || r.orderId) + ' wysłaliśmy ' + plDate(r.ms) + ' przesyłką ' + courierName(r.carrier) + (r.tracking ? ' (numer przesyłki: ' + r.tracking + ')' : '') + '.',
    url ? 'Aktualny stan przesyłki można sprawdzić tutaj: ' + url : '',
    'Widzimy, że dostawa trwa dłużej niż zwykle — sprawdzamy to u przewoźnika i odezwiemy się, gdy tylko będziemy coś wiedzieć. Jeśli paczka już do Państwa dotarła, prosimy o krótką informację.',
    '', 'Pozdrawiamy'].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');
}

async function mark(r, state, label) {
  try {
    await api('shipping:watchMark', { orderId: String(r.orderId), state });
    flash('', 'Zamówienie ' + (r.number || r.orderId) + ': ' + label);
    S.wlv.reload();
  } catch (e) { flash('', 'Nie udało się zapisać: ' + (e.message || 'błąd'), 'error'); }
}

function rowActions(r) {
  const url = trackUrl(r), checking = r.state === 'checking';
  return el('div', { class: 'ship-acts' },
    el('button', { type: 'button', class: 'secondary small-btn shipw-done', write: 'przesylki', 'data-id': r.orderId,
      title: 'Paczka dotarła do klienta — znika z listy (nic nie zmienia w Selly; status zamówienia zmienisz osobno)', onclick: () => mark(r, 'delivered', 'oznaczono jako doręczone') }, 'Doręczona'),
    rowMenu({ id: r.orderId, number: r.number }, [
      url ? { label: 'Śledź przesyłkę ↗', href: url, ext: true, tip: 'Strona śledzenia u przewoźnika ' + courierName(r.carrier) + ' (nowa karta)' } : null,
      { label: 'Kopiuj wiadomość dla klienta', tip: 'Kopiuje gotową wiadomość: numer zamówienia, data nadania, przewoźnik i link śledzenia — wklej ją w e-mail lub SMS',
        run: () => copyToClipboard(customerMessage(r), null, 'Skopiowano wiadomość dla klienta') },
      { label: checking ? 'Już nie wyjaśniam' : 'Wyjaśniam', write: 'przesylki', tip: checking ? 'Zdejmuje oznaczenie „wyjaśniam”' : 'Oznacza, że ktoś już to wyjaśnia — paczka zostaje na liście, z oznaczeniem dla innych',
        run: () => mark(r, checking ? '' : 'checking', checking ? 'zdjęto „wyjaśniam”' : 'oznaczono „wyjaśniam”') },
      { label: 'Wróciła do nadawcy', write: 'przesylki', tip: 'Paczka wróciła do sklepu — znika z listy (zwrot / reklamację obsłużysz osobno)', run: () => mark(r, 'returned', 'oznaczono jako zwrot do nadawcy') },
      { label: 'Otwórz zamówienie', href: '#/zamowienia/' + encodeURIComponent(r.orderId), tip: 'Szczegóły zamówienia w panelu (Ctrl+klik — nowa karta)' },
    ]));
}

const columns = () => [
  { key: 'number', label: 'Zamówienie', sort: true, tip: 'Numer zamówienia (link do karty zamówienia w panelu)',
    cell: r => el('td', null, el('a', { href: '#/zamowienia/' + encodeURIComponent(r.orderId), class: 'cell-name' }, r.number || r.orderId)) },
  { key: 'carrier', label: 'Przewoźnik', sort: true, tip: 'Przewoźnik, którym utworzono list w panelu', cell: r => courierName(r.carrier) },
  { key: 'age', label: 'Nadano', sort: true, num: true, firstDir: 'desc', tip: 'Ile dni roboczych minęło od utworzenia listu w panelu (pon–pt, bez świąt). ' + RULE_TIP,
    cell: r => el('td', { class: 'num' }, el('span', { class: 'tip', title: 'List utworzony ' + plDate(r.ms) + ' — ' + cnt(r.age, 'dzień roboczy', 'dni robocze', 'dni roboczych') + ' temu' },
      cnt(r.age, 'dzień', 'dni', 'dni') + ' temu')) },
  { key: 'tracking', label: 'Przesyłka', tip: 'Numer przesyłki; „Śledź ↗” otwiera stronę śledzenia przewoźnika (gdy ją znamy)',
    cell: r => { const u = trackUrl(r); return el('td', null, r.tracking ? el('span', { class: 'mono' }, r.tracking) : el('span', { class: 'muted', title: 'List bez numeru przesyłki w dzienniku panelu' }, '—'),
      u ? [' ', el('a', { href: u, target: '_blank', rel: 'noopener', class: 'shipw-track', title: 'Strona śledzenia ' + courierName(r.carrier) + ' (nowa karta)' }, 'Śledź ↗')] : null); } },
  { key: 'state', label: 'Stan', sort: true, tip: 'Stan paczki w panelu (w drodze / wyjaśniam) i bieżący status zamówienia z Selly',
    cell: r => { const s = STATE[r.state] || STATE['']; return el('td', null, el('span', { class: 'shipw-state' + (r.state === 'checking' ? ' checking' : ''), title: s[1] }, s[0]),
      r.statusId ? el('div', { class: 'muted small', title: 'Status zamówienia w Selly (z kopii panelu)' }, statusName(r.statusId)) : null); } },
  { key: 'actions', label: 'Akcje', tip: 'Oznacz jako doręczoną; w menu ▾: śledzenie, wiadomość dla klienta, „wyjaśniam”, zwrot do nadawcy', cell: r => el('td', { class: 'ship-act' }, rowActions(r)) },
];

export function watchList() {
  if (S.wlv) return S.wlv;
  const carrierOpts = () => [...couriers(), ...manuals()].map(c => [c.key, c.name]);
  const lv = listView({
    id: 'shipw', route: '/przesylki/w-drodze', storeKey: 'przesylki-w-drodze',
    intro: [el('div', { class: 'notice info', id: 'shipwNote', role: 'note' }, 'Paczki nadane z panelu, które dłużej niż zwykle są w drodze, a zamówienie nadal nie ma statusu końcowego. ',
      el('span', { class: 'tip', title: RULE_TIP }, 'Jak liczymy?'), ' ', el('a', { href: '#/przesylki/ustawienia', title: 'Próg dni i statusy końcowe (ustawienia przewoźników, sekcja „W drodze”)' }, 'Ustawienia →'))],
    rowId: r => r.orderId, columns: columns(), defaultSort: { key: 'age', dir: 'desc' }, sizes: [10, 25, 50, 100], defaultSize: 25, search: false, views: false,
    filters: [
      { key: 'days', label: 'W drodze', all: 'wg ustawień', tip: 'Pokaż paczki w drodze co najmniej tyle dni roboczych. „wg ustawień” = próg z ustawień. ' + RULE_TIP,
        options: [['3', '3 dni robocze i dłużej'], ['5', '5 dni roboczych i dłużej'], ['7', '7 dni roboczych i dłużej'], ['10', '10 dni roboczych i dłużej']] },
      { key: 'carrier', label: 'Przewoźnik', tip: 'Tylko paczki tego przewoźnika', options: carrierOpts },
    ],
    actions: [el('button', { type: 'button', class: 'secondary', id: 'shipwReload', title: 'Wczytaj listę ponownie (z bazy panelu — bez zapytań do Selly)', onclick: () => lv.reload() }, '↻ Odśwież')],
    noun: ['paczka', 'paczki', 'paczek'], loadingText: 'Szukam paczek w drodze…',
    get empty() { return 'Żadna paczka nie jest w drodze dłużej niż ' + cnt(Number((lv.data && lv.data.days) || daysOf()), 'dzień roboczy', 'dni robocze', 'dni roboczych') + '.'; },
    emptyHint: RULE_TIP,
    errorBox: (e, retry) => el('div', { class: 'empty error' }, isUnavailable(e) ? MSG_UNAVAILABLE : (e.message || 'Nie udało się pobrać listy.'),
      el('div', null, el('button', { type: 'button', class: 'secondary', id: 'shipwRetry', onclick: retry }, 'Spróbuj ponownie'))),
    load: async st => {
      const f = st.filters || {};
      const r = await api('shipping:watch', { days: f.days ? Number(f.days) : undefined, carrier: f.carrier || undefined, page: st.page, pageSize: st.size, sort: st.sort || 'age', dir: st.dir || 'desc' });
      if (r.settings) S.watchSettings = r.settings;
      if (!f.days && !f.carrier && S.meta) { S.meta.watch = Number(r.total) || 0; S.meta.watchDays = r.days; S.refreshSegs(); }
      return { rows: r.rows || [], total: Number(r.total) || 0 };
    },
  });
  lv.node.id = 'shipwCard';
  S.wlv = lv;
  return lv;
}

// ─── Ustawienia (zwijane, #/przesylki/ustawienia) ───────────────────────────
export function watchCard() {
  const res = el('span', { class: 'muted small', id: 'shipwSetRes', role: 'status' });
  const days = el('input', { type: 'number', id: 'shipwDays', min: '1', max: '30', step: '1', value: String(daysOf()), 'aria-label': 'Próg w dniach roboczych',
    title: 'Po ilu dniach roboczych od utworzenia listu paczka bez statusu końcowego trafia do „W drodze” (1–30; domyślnie 3)' });
  const box = el('div', { class: 'shipw-fin', id: 'shipwFinal' }, el('span', { class: 'muted small' }, 'Wczytuję…'));
  const auto = el('input', { type: 'checkbox', id: 'shipwAuto', 'aria-label': 'Statusy końcowe wg nazwy' });
  let cfg = null;
  const draw = () => {
    const fin = new Set((cfg && cfg.finalStatuses) || []);
    box.replaceChildren(...(statuses().length ? statuses().map(s => el('label', { class: 'shipw-st', title: 'Zamówienie z tym statusem uznajemy za dostarczone / zamknięte — jego paczka nie trafi do „W drodze”' },
      el('input', { type: 'checkbox', value: String(s.id), checked: fin.has(String(s.id)) || null, disabled: auto.checked || null }), ' ', s.name))
      : [el('span', { class: 'muted small' }, 'Brak listy statusów (kopia zamówień niedostępna).')]));
  };
  auto.addEventListener('change', draw);
  const load = async () => {
    try {
      const r = await api('shipping:watch', { pageSize: 10 });
      cfg = r.settings || { days: 3, finalStatuses: [], guessed: true };
      days.value = String(cfg.days); auto.checked = !!cfg.guessed; draw();
    } catch (e) { box.replaceChildren(el('span', { class: 'muted small' }, 'Nie udało się wczytać ustawień: ' + (e.message || 'błąd'))); }
  };
  const save = el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipwSave', title: 'Zapisuje próg i statusy końcowe (wspólne dla wszystkich osób w panelu)', onclick: async () => {
    const d = Number(days.value);
    if (!Number.isInteger(d) || d < 1 || d > 30) { res.textContent = 'Próg: od 1 do 30 dni roboczych.'; return; }
    const fin = auto.checked ? null : [...box.querySelectorAll('input[type=checkbox]:checked')].map(i => i.value);
    save.disabled = true; res.textContent = 'Zapisuję…';
    try {
      const out = await api('shipping:watchSet', { days: d, finalStatuses: fin });
      cfg = out.settings || cfg; if (S.meta) S.meta.watchDays = d;
      if (S.wlv) S.wlv.reload();
      flash('', 'Zapisano ustawienia „W drodze”'); res.textContent = 'Zapisano.'; draw();
    } catch (e) { res.textContent = 'Nie udało się zapisać: ' + (e.message || 'błąd') + ' — spróbuj ponownie.'; }
    save.disabled = false;
  } }, 'Zapisz ustawienia');
  const fold = el('details', { class: 'fold', id: 'shipwFold', ontoggle: () => { if (fold.open && !cfg) load(); } },
    el('summary', { title: 'Kiedy paczka „utknęła”: próg dni roboczych i statusy zamówienia, przy których paczkę uznajemy za dostarczoną' },
      el('span', null, 'W drodze — kiedy paczka „utknęła”'), el('span', { class: 'sum' }, ' — próg i statusy końcowe')),
    el('p', { class: 'ship-hint' }, RULE_TIP + ' Paczka znika z listy, gdy zamówienie dostanie status końcowy albo ktoś oznaczy ją jako doręczoną / zwróconą.'),
    el('label', { class: 'shipw-days', for: 'shipwDays' }, 'Utknęła po ', days, ' dniach roboczych'),
    el('fieldset', { class: 'shipw-fs' }, el('legend', { class: 'tip', title: 'Statusy zamówienia, przy których paczki nie pokazujemy (dotarła albo zamówienie zamknięte)' }, 'Statusy końcowe'),
      el('label', { class: 'shipw-st', title: 'Panel sam wybiera statusy z nazwą: zrealizowane, doręczone, dostarczone, odebrane, anulowane, zwrot' }, auto, ' Wybierz automatycznie (po nazwie)'),
      box),
    el('div', { class: 'ord-actions' }, save, res));
  return el('div', { class: 'card', id: 'shipwSetCard' }, fold);
}
