// „Moje sesje” (każdy zalogowany) i panel „Aktywne sesje” przy loginie w „Kto się logował” (administrator):
// gdzie konto jest zalogowane do panelu OSA, zakończenie jednej sesji, „Wyloguj pozostałe” / „Wyloguj wszędzie”.
// Serwer rozstrzyga (modules/secAdmin.js): nie-administrator widzi i kończy tylko własne sesje. Bez adresów — tylko 6-znakowy znacznik.
import { el, emptyState, loadingBox, isUnavailable, flash } from '../core/ui.js?v=4924194c';
import { api, ctx } from '../core/client.js?v=4924194c';
import { confirmDialog } from '../core/confirm.js?v=4924194c';
import { signOut } from '../core/auth.js?v=4924194c';

const MSG_UNAVAILABLE = 'Lista sesji wymaga serwera głównego panelu (Cloudflare) — chwilowo niedostępny.';
const CACHE_NOTE = 'Zakończona sesja przestaje działać od razu; w rzadkich przypadkach (inna lokalizacja serwera) — najpóźniej do minuty.';
const TAKEOVER = 'Jeśli podejrzewasz przejęcie konta — zmień hasło w Selly (panel OSA hasła nie zna i go nie zmieni).';
const IP_TIP = 'Znacznik sieci, z której zalogowano (skrót adresu, nie sam adres). Ten sam znacznik = ta sama sieć (dom, biuro); inny = inna sieć lub urządzenie mobilne.';
const COLS = [
  ['Początek', 'Kiedy zalogowano (wpisanie loginu i hasła Selly)'],
  ['Ostatnia aktywność', 'Ostatnie użycie panelu w tej sesji (dokładność kilku minut)'],
  ['Sieć', IP_TIP],
  ['Rodzaj', 'Zwykła — logowanie kontem Selly; awaryjna — wejście kodem od właściciela, gdy logowanie przez Selly nie działa'],
  ['Działania', ''],
];

const fmt = ms => (ms ? new Date(Number(ms)).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Warsaw' }) : '—');
const me = () => String((ctx.boot && ctx.boot.login) || '').toLowerCase();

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
      box.replaceChildren(el('div', { class: 'empty error' }, isUnavailable(e) ? MSG_UNAVAILABLE : 'Nie udało się pobrać sesji: ' + (e.message || 'błąd'),
        el('div', null, el('button', { type: 'button', class: 'secondary', onclick: load }, 'Spróbuj ponownie'))));
    }
  };
  const end = async (params, what) => {
    const foreign = !own && o.login !== me();
    const ok = await confirmDialog({ id: 'sesEndConfirm', title: what.title, danger: true, confirmLabel: what.label,
      body: what.body + '\n\n' + CACHE_NOTE + (foreign ? '\n\n' + TAKEOVER : '') });
    if (!ok) return;
    try {
      let r = await api('sessions:end', params);
      let n = r.ended || 0;
      for (let i = 0; i < 20 && r.more; i++) { r = await api('sessions:end', params); n += r.ended || 0; }   // > 10 sesji: porcjami po 10
      if (r.self) { flash('', 'Wylogowano — zakończono też tę sesję.', 'info'); await signOut(); return; }
      flash('', 'Zakończono sesje: ' + n + '.' + (foreign ? ' ' + TAKEOVER : ''), 'info');
    } catch (e) { flash('', 'Nie udało się zakończyć sesji: ' + (e.message || 'błąd'), 'error'); }
    load();
  };
  const render = list => {
    if (o.onChange) o.onChange(list.length);
    if (!list.length) { box.replaceChildren(emptyState({ text: 'Brak aktywnych sesji.', hint: 'Sesje pojawiają się po zalogowaniu i znikają po wylogowaniu albo 12 h bezczynności.' })); return; }
    const others = list.filter(s => !s.current).length;
    const rows = list.map(s => el('tr', { 'data-sid': s.sid },
      el('td', { class: 'nw', 'data-label': 'Początek' }, fmt(s.createdMs), s.current ? el('span', { class: 'tag', title: 'Sesja w tej przeglądarce' }, 'ta sesja') : null),
      el('td', { class: 'nw', 'data-label': 'Ostatnia aktywność' }, fmt(s.lastSeenMs)),
      el('td', { 'data-label': 'Sieć' }, s.ip ? el('code', { class: 'tip', title: IP_TIP }, s.ip) : el('span', { class: 'muted', title: 'Brak znacznika (sesja sprzed tej funkcji albo awaryjna)' }, '—')),
      el('td', { 'data-label': 'Rodzaj' }, s.emergency ? el('span', { class: 'tag tip', title: 'Wejście kodem awaryjnym od właściciela (bez sesji Selly)' }, 'awaryjna')
        : (s.checking ? el('span', { class: 'muted tip', title: 'Sprawdzanie uprawnień w Selly jeszcze trwa' }, 'w toku') : 'zwykła')),
      el('td', { class: 'num ses-act' }, el('button', { type: 'button', class: 'secondary', title: s.current ? 'Wyloguj tę przeglądarkę' : 'Zakończ tę sesję (wylogowuje to urządzenie z panelu i z Selly)',
        onclick: () => end({ sid: s.sid }, { title: s.current ? 'Wylogować tę przeglądarkę?' : 'Zakończyć sesję?', label: s.current ? 'Wyloguj' : 'Zakończ',
          body: s.current ? 'To Twoja bieżąca sesja — zostaniesz wylogowany.' : 'Sesja rozpoczęta ' + fmt(s.createdMs) + ' zostanie zakończona; to urządzenie zostanie wylogowane z panelu OSA i z Selly.' }) },
      s.current ? 'Wyloguj' : 'Zakończ'))));
    // tooltip na wewnętrznym elemencie nagłówka; kropkowane podkreślenie tylko tam, gdzie tooltip coś wyjaśnia
    const head = el('tr', null, COLS.map(([l, t]) => el('th', null, el('span', { title: t || l, class: t && l !== 'Początek' ? 'tip' : null }, l))));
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

export default {
  id: 'sesje',
  title: 'Moje sesje',
  routes: [''],
  mount(host) {
    host.replaceChildren(el('div', { class: 'card' },
      el('div', { class: 'card-head' }, el('h2', null, 'Moje sesje'),
        el('div', { class: 'sub' }, 'Gdzie Twoje konto jest zalogowane do panelu OSA. Nie rozpoznajesz sesji? Zakończ ją i zmień hasło w Selly.')),
      el('p', { class: 'muted small ses-note', id: 'sesNote' }, 'Sesja kończy się sama po 12 godzinach bez używania panelu. Adresów sieci panel nie zapisuje — „Sieć” to tylko skrót do porównania.'),
      sessionsBox({ login: me(), own: true })));
  },
  unmount() {},
};
