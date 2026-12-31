// „Moje sesje” (każdy zalogowany) i panel „Aktywne sesje” przy loginie w „Kto się logował” (administrator):
// gdzie konto jest zalogowane do panelu OSA, zakończenie jednej sesji, „Wyloguj pozostałe” / „Wyloguj wszędzie”.
// Serwer rozstrzyga (modules/secAdmin.js): nie-administrator widzi i kończy tylko własne sesje. Bez adresów — tylko 6-znakowy znacznik.
// Ekran #/sesje = wspólna lista (core/listView.js); panel przy loginie (sessionsBox) to mała tabela wewnątrz wiersza innej listy.
import { el, emptyState, loadingBox, isUnavailable, flash } from '../core/ui.js?v=9e08d673';
import { api, ctx } from '../core/client.js?v=9e08d673';
import { confirmDialog } from '../core/confirm.js?v=9e08d673';
import { signOut } from '../core/auth.js?v=9e08d673';
import { listView } from '../core/listView.js?v=9e08d673';

const MSG_UNAVAILABLE = 'Lista sesji jest w bazie panelu, która ma teraz przerwę.';
const CACHE_NOTE = 'Zakończona sesja przestaje działać od razu; w rzadkich przypadkach (inna lokalizacja serwera) — najpóźniej do minuty.';
const TAKEOVER = 'Jeśli podejrzewasz przejęcie konta — zmień hasło w Selly (panel OSA hasła nie zna i go nie zmieni).';
const IP_TIP = 'Znacznik sieci, z której zalogowano (skrót adresu, nie sam adres). Ten sam znacznik = ta sama sieć (dom, biuro); inny = inna sieć lub urządzenie mobilne.';
const TIPS = {
  created: 'Kiedy zalogowano (wpisanie loginu i hasła Selly)',
  seen: 'Ostatnie użycie panelu w tej sesji (dokładność kilku minut)',
  kind: 'Zwykła — logowanie kontem Selly; awaryjna — wejście kodem od właściciela, gdy logowanie przez Selly nie działa',
  act: 'Zakończenie sesji: wylogowuje to urządzenie z panelu OSA i z Selly',
};
const COLS = [['Początek', TIPS.created], ['Ostatnia aktywność', TIPS.seen], ['Sieć', IP_TIP], ['Rodzaj', TIPS.kind], ['Działania', TIPS.act]];

const fmt = ms => (ms ? new Date(Number(ms)).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Warsaw' }) : '—');
const me = () => String((ctx.boot && ctx.boot.login) || '').toLowerCase();

/**
 * Zakończenie sesji po potwierdzeniu. list: parametry kolejnych wywołań sessions:end (bieżąca sesja na końcu — po niej następuje wylogowanie).
 * → true, gdy coś wysłano (lista wymaga odświeżenia). Serwer sprawdza, czy wolno (własne sesje albo administrator).
 */
async function endSessions(list, what, foreign) {
  const ok = await confirmDialog({ id: 'sesEndConfirm', title: what.title, danger: true, confirmLabel: what.label,
    body: what.body + '\n\n' + CACHE_NOTE + (foreign ? '\n\n' + TAKEOVER : '') });
  if (!ok) return false;
  try {
    let n = 0, self = false, all = '';   // all: login, którego wszystkie sesje zakończył serwer zapasowy (bez listy, więc bez liczby)
    for (const params of list) {
      let r = await api('sessions:end', params);
      n += r.ended || 0;
      for (let i = 0; i < 20 && r.more; i++) { r = await api('sessions:end', params); n += r.ended || 0; }   // > 10 sesji: porcjami po 10
      if (r.ended == null) all = params.login;
      if (r.self) self = true;
    }
    if (self) { flash('', 'Wylogowano — zakończono też tę sesję.', 'info'); await signOut(); return true; }
    flash('', (all ? 'Zakończono sesje konta ' + all : 'Zakończono sesje: ' + n) + '.' + (foreign ? ' ' + TAKEOVER : ''), 'info');
  } catch (e) { flash('', 'Nie udało się zakończyć sesji: ' + (e.message || 'błąd'), 'error'); }
  return true;
}
/** Przycisk na czas przerwy bazy: bez listy sesji da się zakończyć wszystkie naraz (serwer zapasowy). keep: oprócz tej przeglądarki. */
const endAllBtn = (login, keep, done) => el('button', { type: 'button', class: 'danger', title: 'Działa także bez listy sesji: wszystkie ' + (keep ? 'inne ' : '') + 'przeglądarki tego konta stracą dostęp od razu',
  onclick: async () => { if (await endSessions([{ login, all: true, ...(keep ? { keepCurrent: true } : {}) }], { title: keep ? 'Wylogować pozostałe sesje?' : 'Wylogować ' + login + ' wszędzie?', label: keep ? 'Wyloguj pozostałe' : 'Wyloguj wszędzie',
    body: 'Lista sesji jest teraz niedostępna, więc zakończysz wszystkie ' + (keep ? 'oprócz tej przeglądarki.' : 'sesje konta ' + login + '.') }, login !== me())) done(); } }, keep ? 'Wyloguj pozostałe' : 'Wyloguj wszędzie');
const endOne = s => ({ title: s.current ? 'Wylogować tę przeglądarkę?' : 'Zakończyć sesję?', label: s.current ? 'Wyloguj' : 'Zakończ',
  body: s.current ? 'To Twoja bieżąca sesja — zostaniesz wylogowany.' : 'Sesja rozpoczęta ' + fmt(s.createdMs) + ' zostanie zakończona; to urządzenie zostanie wylogowane z panelu OSA i z Selly.' });
const startCell = s => el('span', { class: 'ses-start' }, fmt(s.createdMs), s.current ? el('span', { class: 'tag', title: 'Sesja w tej przeglądarce' }, 'ta sesja') : null);
const netCell = s => (s.ip ? el('code', { class: 'tip', title: IP_TIP }, s.ip) : el('span', { class: 'muted', title: 'Brak znacznika (sesja sprzed tej funkcji albo awaryjna)' }, '—'));
const kindOf = s => (s.emergency ? 'awaryjna' : s.checking ? 'w toku' : 'zwykła');
const kindCell = s => (s.emergency ? el('span', { class: 'tag tip', title: 'Wejście kodem awaryjnym od właściciela (bez sesji Selly)' }, 'awaryjna')
  : (s.checking ? el('span', { class: 'muted tip', title: 'Sprawdzanie uprawnień w Selly jeszcze trwa' }, 'w toku') : el('span', null, 'zwykła')));
const endBtn = (s, run) => el('button', { type: 'button', class: 'secondary ses-end', title: s.current ? 'Wyloguj tę przeglądarkę' : 'Zakończ tę sesję (wylogowuje to urządzenie z panelu i z Selly)', onclick: run }, s.current ? 'Wyloguj' : 'Zakończ');

/**
 * Lista sesji loginu z przyciskami. o: { login, own: bool (własne — sessions:mine), onChange?(n) — liczba sesji po zmianie }.
 * → element (ładuje się sam).
 */
export function sessionsBox(o) {
  const box = el('div', { class: 'ses-box', 'data-login': o.login });
  const own = !!o.own;
  const load = async () => {
    box.replaceChildren(loadingBox('Pobieram sesje…'));
    try {
      const r = own ? await api('sessions:mine', {}) : await api('sessions:list', { login: o.login });
      render(r.sessions || []);
    } catch (e) {
      const off = isUnavailable(e) || e.code === 503;   // bez bazy nie ma listy, ale zakończenie wszystkich sesji konta działa (serwer zapasowy)
      box.replaceChildren(el('div', { class: 'empty error' }, off ? MSG_UNAVAILABLE : 'Nie udało się pobrać sesji: ' + (e.message || 'błąd'),
        el('div', null, el('button', { type: 'button', class: 'secondary', onclick: load }, 'Spróbuj ponownie'), ' ', off ? endAllBtn(o.login, own, load) : null)));
    }
  };
  const end = async (params, what) => { if (await endSessions([params], what, !own && o.login !== me())) load(); };
  const render = list => {
    if (o.onChange) o.onChange(list.length);
    if (!list.length) { box.replaceChildren(emptyState({ text: 'Brak aktywnych sesji.', hint: 'Sesje pojawiają się po zalogowaniu i znikają po wylogowaniu albo 12 h bezczynności.' })); return; }
    const others = list.filter(s => !s.current).length;
    const cell = (i, cls, v) => el('td', { class: cls || null, 'data-label': COLS[i][0] }, v);
    const rows = list.map(s => el('tr', { 'data-sid': s.sid },
      cell(0, 'nw', startCell(s)), cell(1, 'nw', fmt(s.lastSeenMs)), cell(2, '', netCell(s)), cell(3, '', kindCell(s)),
      cell(4, 'num', endBtn(s, () => end({ sid: s.sid }, endOne(s))))));
    const head = el('tr', null, COLS.map(([l, t], i) => el('th', { title: t, class: i ? 'tip' : null }, l)));
    const isMine = own || o.login === me();
    const bulk = isMine
      ? el('button', { type: 'button', class: 'danger', disabled: !others, title: others ? 'Zakończ wszystkie sesje oprócz tej przeglądarki (inne urządzenia zostaną wylogowane z panelu i z Selly)' : 'Nie masz innych aktywnych sesji',
        onclick: () => end({ login: o.login, all: true, keepCurrent: true }, { title: 'Wylogować pozostałe sesje?', label: 'Wyloguj pozostałe', body: 'Zakończysz ' + others + ' ' + (others === 1 ? 'sesję' : 'sesje') + ' na innych urządzeniach; ta przeglądarka zostaje zalogowana.' }) }, 'Wyloguj pozostałe')
      : el('button', { type: 'button', class: 'danger', title: 'Zakończ wszystkie sesje tego konta w panelu OSA (wylogowuje też z Selly)',
        onclick: () => end({ login: o.login, all: true }, { title: 'Wylogować ' + o.login + ' wszędzie?', label: 'Wyloguj wszędzie', body: 'Zakończysz wszystkie sesje (' + list.length + ') konta ' + o.login + ' w panelu OSA; ta osoba zostanie też wylogowana z Selly.' }) }, 'Wyloguj wszędzie');
    box.replaceChildren(el('div', { class: 'table-wrap' }, el('table', { class: 'ses-table lv-table lv-cards' }, el('thead', null, head), el('tbody', null, rows))),
      el('div', { class: 'ses-actions' }, bulk));
  };
  load();
  return box;
}

/** „Kto się logował” bez bazy panelu: listy nie ma, ale konto o znanym loginie można wylogować wszędzie (administrator; serwer zapasowy). */
export function endByLoginBox() {
  const input = el('input', { type: 'text', id: 'offLogin', maxlength: '100', autocomplete: 'off', spellcheck: 'false' });
  const slot = el('div', { id: 'offSes' });
  return el('form', { class: 'ses-off', id: 'offForm', onsubmit: ev => { ev.preventDefault(); const l = input.value.trim().toLowerCase(); if (l) slot.replaceChildren(sessionsBox({ login: l })); } },
    el('label', { for: 'offLogin' }, 'Chcesz odebrać komuś dostęp teraz? Podaj login Selly: '), input, ' ',
    el('button', { type: 'submit', class: 'secondary' }, 'Dalej'), slot);
}

// ─── Ekran „Moje sesje” (#/sesje): wspólna lista — sortowanie, filtry, strony, zaznaczenie („Zakończ zaznaczone”) ───
// Budowana przy pierwszym wejściu (ten plik importuje też „Kto się logował” dla sessionsBox).
let lv = null;
const others = () => ((lv.data && lv.data.rows) || []).filter(s => !s.current).length;
const restBtn = el('button', { type: 'button', class: 'danger', id: 'sesRest', disabled: true, 'data-more': '0', title: 'Nie masz innych aktywnych sesji',
  onclick: async () => {
    const n = others();
    if (await endSessions([{ login: me(), all: true, keepCurrent: true }], { title: 'Wylogować pozostałe sesje?', label: 'Wyloguj pozostałe',
      body: 'Zakończysz ' + n + ' ' + (n === 1 ? 'sesję' : 'sesje') + ' na innych urządzeniach; ta przeglądarka zostaje zalogowana.' }, false)) lv.reload({ manual: true });
  } }, 'Wyloguj pozostałe');

const build = () => listView({
  id: 'ses', route: '/sesje', title: 'Moje sesje', noun: ['sesja', 'sesje', 'sesji'],
  intro: [el('div', { class: 'sub' }, 'Gdzie Twoje konto jest zalogowane do panelu OSA. Nie rozpoznajesz sesji? Zakończ ją i zmień hasło w Selly.'),
    el('p', { class: 'muted small ses-note', id: 'sesNote' }, 'Sesja kończy się sama po 12 godzinach bez używania panelu. Adresów sieci panel nie zapisuje — „Sieć” to tylko skrót do porównania.')],
  tableClass: 'ses-table',
  columns: [
    { key: 'createdMs', label: 'Początek', tip: TIPS.created, sort: true, num: true, cls: 'nw', cell: startCell },
    { key: 'lastSeenMs', label: 'Ostatnia aktywność', tip: TIPS.seen, sort: true, num: true, cls: 'nw', cell: s => fmt(s.lastSeenMs) },
    { key: 'ip', label: 'Sieć', tip: IP_TIP, sort: true, cell: netCell },
    { key: 'kind', label: 'Rodzaj', tip: TIPS.kind, sort: true, value: kindOf, cell: kindCell },
    { key: 'act', label: 'Działania', tip: TIPS.act, cls: 'ses-act', cell: s => endBtn(s, async () => { if (await endSessions([{ sid: s.sid }], endOne(s), false)) lv.reload({ manual: true }); }) },
  ],
  defaultSort: { key: 'lastSeenMs', dir: 'desc' },
  search: { placeholder: 'Szukaj znacznika sieci', label: 'Szukaj sesji po znaczniku sieci', tip: 'Szuka w znaczniku sieci i rodzaju sesji.' },
  local: { searchFields: s => [s.ip, kindOf(s)],
    match: (s, st) => {
      const f = st.filters;
      if (f.rodzaj && f.rodzaj !== (s.emergency ? 'awaryjna' : 'zwykla')) return false;
      if (f.ktora && (f.ktora === 'ta') !== !!s.current) return false;
      return true;
    } },
  filters: [
    { key: 'ktora', label: 'Urządzenie', tip: 'Ta przeglądarka albo pozostałe urządzenia zalogowane na Twoje konto', options: [['ta', 'ta przeglądarka'], ['inne', 'inne urządzenia']] },
    { key: 'rodzaj', label: 'Rodzaj sesji', tip: TIPS.kind, options: [['zwykla', 'zwykła'], ['awaryjna', 'awaryjna']] },
  ],
  actions: [restBtn],
  load: async () => ({ rows: (await api('sessions:mine', {})).sessions || [] }),
  onData: () => { const n = others(); restBtn.disabled = !n; restBtn.title = n ? 'Zakończ wszystkie sesje oprócz tej przeglądarki (inne urządzenia zostaną wylogowane z panelu i z Selly)' : 'Nie masz innych aktywnych sesji'; },
  rowId: s => s.sid,
  rowAttrs: s => ({ 'data-sid': s.sid, 'data-current': s.current ? '1' : null }),
  select: { noun: ['sesję', 'sesje', 'sesji'], label: s => 'sesja z ' + fmt(s.createdMs),
    actions: rows => [el('button', { type: 'button', class: 'danger', id: 'sesEndSel', title: 'Zakończ zaznaczone sesje (te urządzenia zostaną wylogowane z panelu i z Selly). Gdy zaznaczysz też tę przeglądarkę — na końcu zostaniesz wylogowany.',
      onclick: async () => {
        const list = rows.slice().sort((a, b) => (a.current ? 1 : 0) - (b.current ? 1 : 0));   // bieżąca na końcu
        const self = list.some(s => s.current);
        if (await endSessions(list.map(s => ({ sid: s.sid })), { title: 'Zakończyć zaznaczone sesje (' + list.length + ')?', label: 'Zakończ zaznaczone',
          body: 'Zaznaczone urządzenia zostaną wylogowane z panelu OSA i z Selly.' + (self ? ' Wśród nich jest ta przeglądarka — zostaniesz wylogowany.' : '') }, false)) { lv.clearSelection(); lv.reload({ manual: true }); }
      } }, 'Zakończ zaznaczone')] },
  fresh: false, resize: false, sizes: [25, 50], defaultSize: 25,
  loadingText: 'Pobieram sesje…',
  empty: 'Brak aktywnych sesji.', emptyHint: 'Sesje pojawiają się po zalogowaniu i znikają po wylogowaniu albo 12 h bezczynności.',
  emptyFiltered: 'Żadna sesja nie pasuje do wyszukiwania i filtrów',
  errorBox: (e, retry) => el('div', { class: 'empty error', role: 'alert' }, isUnavailable(e) ? MSG_UNAVAILABLE : 'Nie udało się pobrać sesji: ' + (e.message || 'błąd'),
    el('div', null, el('button', { type: 'button', class: 'secondary', onclick: retry }, 'Spróbuj ponownie'), ' ', isUnavailable(e) || e.code === 503 ? endAllBtn(me(), true, retry) : null)),
});

export default {
  id: 'sesje',
  title: 'Moje sesje',
  routes: [''],
  mount(host, params) {
    if (!lv) lv = build();
    if (lv.node.parentNode !== host) host.replaceChildren(lv.node);
    lv.mount(params && params.query);
  },
  unmount() { if (lv) lv.stop(); },
};
