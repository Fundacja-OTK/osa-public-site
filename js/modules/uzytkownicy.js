// „Kto się logował” (tylko administrator panelu): konta Selly, które logowały się do panelu OSA — login, kiedy, do których części
// panelu miały dostęp (wg uprawnień w Selly). Tylko do odczytu: dostęp nadaje się w Selly (Konto → Uprawnienia), nie tutaj (docs/auth.md).
import { el, emptyState, loadingBox, isUnavailable, dateStr, sortMark, flash } from '../core/ui.js?v=35e7cc37';
import { api, ctx } from '../core/client.js?v=35e7cc37';
import { TITLES, GRANTABLE, GRANT_PRESETS, grantUntil } from '../lib/panelAuth.js?v=35e7cc37';
import { confirmDialog } from '../core/confirm.js?v=35e7cc37';
import { sessionsBox } from './sesje.js?v=35e7cc37';

const MSG_UNAVAILABLE = 'Ten widok wymaga serwera głównego panelu (Cloudflare) — chwilowo niedostępny.';
const PERMS_TIP = 'Panel OSA nie ma własnej listy uprawnionych: każdy loguje się swoim kontem Selly i widzi te części panelu, do których ma dostęp w Selly. Zmiany danych — kolumna „Może zmieniać”. Uprawnienia zmienia administrator sklepu w Selly (Konto → Grupy użytkowników / Uprawnienia); panel odczytuje je przy logowaniu i co godzinę.';
const ADMIN_TIP = 'Administrator panelu OSA = konto, które w Selly ma dostęp do „Konta administratorów” (albo jest wpisane w konfiguracji Workera, ADMIN_LOGINS). Widzi zgłoszenia, zmiany w Selly i ten widok.';

const COLS = [
  { key: 'login', label: 'Login Selly', tip: 'Login Selly' },
  { key: 'lastMs', label: 'Ostatnio aktywny', tip: 'Ostatnie użycie panelu OSA (dokładność kilku minut)', tipHeader: true, firstDir: 'desc' },
  { key: 'lastLoginMs', label: 'Ostatnie logowanie', tip: 'Kiedy ostatnio wpisano login i hasło (oraz ewentualny kod 2FA)', tipHeader: true, firstDir: 'desc' },
  { key: 'sessions', label: 'Aktywne sesje', tip: 'Na ilu urządzeniach / w ilu przeglądarkach to konto jest teraz zalogowane do panelu OSA', tipHeader: true, firstDir: 'desc' },
  { key: 'logins', label: 'Logowań', tip: 'Ile razy w sumie to konto zalogowało się do panelu OSA', tipHeader: true, firstDir: 'desc' },
  { key: 'perms', label: 'Dostępne części panelu', tip: PERMS_TIP, tipHeader: true, firstDir: 'desc' },
  { key: 'grants', label: 'Może zmieniać', tip: 'Gdzie ta osoba może zmieniać dane w panelu. Podgląd wynika z uprawnień w Selly; zmiany (zapisywane w Selly) — tylko administrator panelu albo za Twoją zgodą tutaj. Reklamacje i Oferty zapisują się kontem Selly tej osoby (sprawdza Selly).', tipHeader: true, firstDir: 'desc' },
];
const GRANT_TIP = 'Zaznacz, aby ta osoba mogła zmieniać dane w tej sekcji (zapisywane w Selly) — z terminem wybranym obok zestawu. Podgląd nadal wynika z uprawnień w Selly. Zmiana działa od razu i jest zapisywana w dzienniku. Ręczna zmiana = „Własny zestaw”.';

const S = { root: null, rows: null, sort: 'lastMs', dir: 'desc', seq: 0, body: null, alert: null };

const ALERT_TIP = 'Gdy konto zaloguje się do panelu z sieci, z której nie logowało się w ostatnich 90 dniach, administrator dostaje e-mail (login, czas, znacznik sieci, liczba aktywnych sesji — bez adresu). Pierwsze logowanie konta nie wysyła maila. Najwyżej 20 maili na dobę.';

/** Przełącznik „Mail o logowaniu z nowej sieci” (logins:alertSet — serwer sprawdza administratora). */
function alertToggle(on) {
  const box = el('input', { type: 'checkbox', id: 'usrLoginAlert', checked: on ? true : null });
  box.onchange = async () => {
    const want = box.checked;
    box.disabled = true;
    try { await api('logins:alertSet', { on: want }); flash('', want ? 'Mail o logowaniu z nowej sieci: włączony.' : 'Mail o logowaniu z nowej sieci: wyłączony.', 'info'); }
    catch (e) { box.checked = !want; flash('', 'Nie udało się zapisać ustawienia: ' + (e.message || 'błąd'), 'error'); }
    box.disabled = false;
  };
  return el('label', { class: 'check tip', title: ALERT_TIP }, box, ' Mail o logowaniu z nowej sieci');
}
const isAdmin = () => !!(ctx.boot && ctx.boot.isAdmin);
const when = ms => (ms ? dateStr(new Date(Number(ms)).toISOString()) : '');
const permsText = r => (r.perms || []).map(p => TITLES[p] || p).sort((a, b) => a.localeCompare(b, 'pl'));

const DAY = 86400e3;
const day = ms => new Date(Number(ms)).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Warsaw' });
const dayFull = ms => new Date(Number(ms)).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Warsaw' });
const opId = () => 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const TERMS = [   // kolejność = lista wyboru; domyślnie bez terminu (decyzja właściciela 2026-12-15)
  { id: 'none', label: 'bez terminu', tip: 'Zgoda obowiązuje, dopóki jej nie odbierzesz.' },
  { id: 'season', label: () => 'do końca sezonu (' + day(grantUntil('season', Date.now())) + ')', tip: 'Zgoda wygaśnie sama 31.01 o 23:59 — po sezonie trzeba ją przedłużyć.' },
  { id: '7d', label: '7 dni', tip: 'Zgoda wygaśnie sama za 7 dni (np. zastępstwo).' },
  { id: '30d', label: '30 dni', tip: 'Zgoda wygaśnie sama za 30 dni.' },
];
const termLabel = t => { const x = TERMS.find(y => y.id === t) || TERMS[0]; return typeof x.label === 'function' ? x.label() : x.label; };
const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
/** Nazwa zestawu z porównania zbiorów (bez kolumny w bazie): '' = tylko podgląd, id zestawu albo 'custom'. */
const presetOf = grants => (!grants.length ? '' : ((GRANT_PRESETS.find(p => sameSet(p.sections, grants)) || {}).id || 'custom'));
const secNames = list => list.map(s => TITLES[s] || s).sort((a, b) => a.localeCompare(b, 'pl'));

/** Zapis całego zbioru zgód (grants:setMany) po potwierdzeniu z listą sekcji; odświeża komórkę. */
async function saveSet(r, sections, preset, term, cell) {
  const names = secNames(sections);
  const ok = await confirmDialog({ title: 'Zmienić zgody?', id: 'usrGrantConfirm', confirmLabel: 'Zapisz',
    body: r.login + ': ' + (sections.length ? 'zmiany w ' + sections.length + ' ' + (sections.length === 1 ? 'sekcji' : 'sekcjach') + ', ' + termLabel(term) : 'tylko podgląd (odbierasz wszystkie zgody)') +
      '.\n\nDotychczasowe zgody tej osoby zostaną zastąpione tą listą.', items: names });
  if (!ok) { cell.replaceWith(grantsCell(r)); return; }
  try {
    const g = await api('grants:setMany', { login: r.login, sections, ...(preset && preset !== 'custom' ? { preset } : {}), term, opId: opId() });
    r.grants = g.grants || []; r.grantsExpired = []; r.grantsUntil = {};
    if (term !== 'none') { const u = grantUntil(term, Date.now()); for (const s of r.grants) r.grantsUntil[s] = u; }
  } catch (e) { flash('', 'Nie udało się zapisać zgód: ' + (e.message || 'błąd'), 'error'); }
  cell.replaceWith(grantsCell(r));
}

/** Komórka „Może zmieniać”: administrator — wszędzie; inni — zestaw (lista), termin, stan terminu, „Dostosuj ▾” z polami sekcji. */
function grantsCell(r) {
  if (r.isAdmin) return el('span', { class: 'tip', title: 'Administrator panelu (dostęp do „Konta administratorów” w Selly) zmienia dane we wszystkich swoich sekcjach' }, 'wszędzie (administrator)');
  const sections = (r.perms || []).filter(p => GRANTABLE.includes(p)).sort((a, b) => (TITLES[a] || a).localeCompare(TITLES[b] || b, 'pl'));
  const expired = r.grantsExpired || [];
  if (!sections.length && !expired.length) return el('span', { class: 'muted', title: 'Konto Selly tej osoby nie ma podglądu żadnej sekcji, w której panel może dać zgodę na zmiany' }, '—');
  const grants = r.grants || [];
  const cur = presetOf(grants);
  const cell = el('div', { class: 'usr-gcell', 'data-login': r.login });
  const term = el('select', { class: 'usr-term', 'aria-label': 'Ważność zgody', title: 'Jak długo ważna ma być zgoda nadana zestawem lub przyciskiem „Przedłuż”. Domyślnie bez terminu.' },
    TERMS.map(t => el('option', { value: t.id, title: t.tip }, termLabel(t.id))));
  const pick = el('select', { class: 'usr-preset', 'aria-label': 'Zestaw zgód', title: 'Gotowy zestaw zgód na zmiany — podpowiedź; po wyborze zobaczysz listę sekcji do potwierdzenia. Szczegóły: „Dostosuj ▾”.',
    onchange: () => {
      const v = pick.value;
      if (v === 'custom') { cell.querySelector('details').open = true; pick.value = cur; return; }
      const p = GRANT_PRESETS.find(x => x.id === v);
      saveSet(r, p ? p.sections.slice() : [], v, term.value, cell);
    } },
    el('option', { value: '', title: 'Bez zgód na zmiany — tylko podgląd z uprawnień Selly', selected: cur === '' }, 'Tylko podgląd'),
    GRANT_PRESETS.map(p => el('option', { value: p.id, title: p.tip + ' Sekcje: ' + secNames(p.sections).join(', ') + '.', selected: cur === p.id }, p.label)),
    el('option', { value: 'custom', title: 'Własny wybór sekcji — zaznacz je pod „Dostosuj ▾”', selected: cur === 'custom' }, 'Własny zestaw'));
  // stan terminu: najbliższe wygaśnięcie ważnych zgód; po terminie — „wygasło” + Przedłuż (ten sam zbiór, nowy termin)
  const untils = Object.values(r.grantsUntil || {}).filter(Boolean);
  let status = null;
  if (untils.length) {
    const u = Math.min(...untils), d = Math.max(0, Math.ceil((u - Date.now()) / DAY));
    status = el('span', { class: 'tip small usr-until', title: 'Zgoda wygaśnie ' + dayFull(u) + '. Kto ją nadał — Dziennik zmian („Co robił →” administratora).' }, d <= 1 ? 'wygasa jutro' : 'wygasa za ' + d + ' dni');
  } else if (expired.length) {
    status = el('span', { class: 'usr-expired' },
      el('span', { class: 'tip small', title: 'Zgoda na zmiany w: ' + secNames(expired).join(', ') + ' wygasła — ta osoba ma w tych sekcjach tylko podgląd.' }, 'wygasło'), ' ',
      el('button', { type: 'button', class: 'secondary', title: 'Nadaj ponownie te same zgody z terminem wybranym obok', onclick: () => {
        const all = [...new Set([...grants, ...expired])];
        saveSet(r, all, presetOf(all), term.value, cell);
      } }, 'Przedłuż'));
  }
  const on = new Set(grants);
  const custom = el('details', { class: 'usr-grants' }, el('summary', { title: GRANT_TIP }, 'Dostosuj ▾'),
    ...sections.map(sec => el('label', { class: 'usr-grant', title: GRANT_TIP },
      el('input', { type: 'checkbox', checked: on.has(sec), 'data-login': r.login, 'data-section': sec, onchange: async ev => {
        const cb = ev.target; cb.disabled = true;
        try {
          const g = await api('grants:set', { login: r.login, section: sec, allow: cb.checked, ...(cb.checked ? { term: term.value } : {}) });
          r.grants = g.grants || [];
          if (cb.checked && term.value !== 'none') (r.grantsUntil = r.grantsUntil || {})[sec] = grantUntil(term.value, Date.now());
          else if (r.grantsUntil) delete r.grantsUntil[sec];
          r.grantsExpired = (r.grantsExpired || []).filter(x => x !== sec);
          const next = grantsCell(r); cell.replaceWith(next); const d = next.querySelector('details'); if (d) d.open = true;
        } catch (e) { cb.checked = !cb.checked; cb.disabled = false; flash('', 'Nie udało się zapisać zgody: ' + (e.message || 'błąd'), 'error'); }
      } }), ' ' + (TITLES[sec] || sec))));
  cell.append(el('div', { class: 'usr-grow' }, pick, ' ', term), status ? el('div', null, status) : null, custom);
  return cell;
}

/** Komórka „Aktywne sesje”: liczba; przy sesjach — zwijany panel z listą (ładowaną dopiero po rozwinięciu), „Zakończ” i „Wyloguj wszędzie”. */
function sessCell(r) {
  const n = r.sessions || 0;
  if (!n) return '0';
  const sum = el('summary', { title: 'Pokaż sesje: początek, ostatnia aktywność, znacznik sieci; zakończenie jednej albo wszystkich' }, 'Aktywne sesje (' + n + ') ▾');
  const d = el('details', { class: 'usr-sess', ontoggle: () => {
    if (!d.open || d.dataset.loaded) return;
    d.dataset.loaded = '1';
    d.append(sessionsBox({ login: r.login, onChange: k => { r.sessions = k; sum.textContent = 'Aktywne sesje (' + k + ') ▾'; } }));
  } }, sum);
  return d;
}

function sorted() {
  const k = S.sort, m = S.dir === 'asc' ? 1 : -1;
  return S.rows.slice().sort((a, b) => {
    const len = (r, kk) => (kk === 'perms' || kk === 'grants' ? (r[kk] || []).length : r[kk]);
    const x = len(a, k), y = len(b, k);
    const ex = x == null || x === '', ey = y == null || y === '';
    if (ex || ey) return ex === ey ? 0 : ex ? 1 : -1;  // puste zawsze na końcu
    return (typeof x === 'number' || typeof y === 'number' ? Number(x) - Number(y) : String(x).localeCompare(String(y), 'pl')) * m;
  });
}

function render() {
  const head = el('tr', null, COLS.map(c => {
    const active = S.sort === c.key;
    return el('th', { 'aria-sort': active ? (S.dir === 'asc' ? 'ascending' : 'descending') : 'none' },
      el('button', { type: 'button', class: c.tipHeader ? 'tip' : null, title: c.tip + '\n\n' + (active ? 'Kliknij, aby odwrócić kolejność' : 'Kliknij, aby posortować'),
        onclick: () => { S.dir = active ? (S.dir === 'asc' ? 'desc' : 'asc') : (c.firstDir || 'asc'); S.sort = c.key; render(); } }, c.label, sortMark(active, S.dir === 'asc')));
  }));
  const body = el('tbody');
  const me = String((ctx.boot && ctx.boot.login) || '').toLowerCase();
  for (const r of sorted()) {
    const names = permsText(r);
    body.append(el('tr', { 'data-login': r.login },
      el('td', null, el('span', { class: 'cell-name' }, r.login),
        r.isAdmin ? el('span', { class: 'tag tip', title: ADMIN_TIP }, 'admin') : null,
        r.login === me ? el('span', { class: 'tag', title: 'To Twoje konto' }, 'Ty') : null,
        ' ', el('a', { href: '#/dziennik?login=' + encodeURIComponent(r.login), class: 'btn-quiet usr-log', title: 'Dziennik zmian: co ta osoba zmieniała przez panel OSA (ostatnie 7 dni)' }, 'Co robił →')),
      el('td', { class: 'nw' }, when(r.lastMs)), el('td', { class: 'nw' }, when(r.lastLoginMs)),
      el('td', { class: 'num' }, sessCell(r)), el('td', { class: 'num' }, String(r.logins || 0)),
      el('td', { class: 'small', title: names.join(', ') || 'Brak dostępu do sekcji panelu OSA' }, names.length > 4 ? names.slice(0, 4).join(', ') + ' i ' + (names.length - 4) + ' więcej' : (names.join(', ') || '—')),
      el('td', { class: 'small' }, grantsCell(r))));
  }
  if (!S.rows.length) body.append(el('tr', null, emptyState({ text: 'Nikt jeszcze nie zalogował się kontem Selly.', hint: 'Wpis pojawi się po pierwszym logowaniu do panelu.', tag: 'td', colspan: COLS.length })));
  S.body.replaceChildren(el('div', { class: 'table-wrap' }, el('table', { id: 'usrTable' }, el('thead', null, head), body)));
}

async function load() {
  const my = ++S.seq;
  if (!S.rows) S.body.replaceChildren(loadingBox('Pobieram listę logowań…', { variant: 'table' }));
  try {
    const r = await api('logins:list');
    if (my !== S.seq) return;
    S.rows = r.logins || [];
    if (S.alert && typeof r.loginAlert === 'boolean') S.alert.replaceChildren(alertToggle(r.loginAlert));
    render();
  } catch (e) {
    if (my !== S.seq) return;
    S.body.replaceChildren(el('div', { class: 'empty error' }, isUnavailable(e) ? MSG_UNAVAILABLE : (e.code === 403 ? 'Ten widok jest dostępny tylko dla administratora panelu.' : 'Nie udało się pobrać listy: ' + (e.message || 'błąd')),
      el('div', null, el('button', { type: 'button', class: 'secondary', onclick: () => { S.rows = null; load(); } }, 'Spróbuj ponownie'))));
  }
}

export default {
  id: 'uzytkownicy',
  title: 'Kto się logował',
  routes: [''],
  mount(host) {
    S.root = host;
    if (!isAdmin()) {
      host.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Ten widok jest dostępny tylko dla administratora panelu.')));
      return;
    }
    S.body = el('div', { id: 'usrBody' });
    S.alert = el('div', { class: 'sub', id: 'usrAlert' });
    host.replaceChildren(el('div', { class: 'card' },
      el('div', { class: 'card-head' }, el('h2', null, 'Kto się logował'),
        el('div', { class: 'sub' }, 'Konta Selly, które korzystały z panelu OSA. Bez haseł — panel ich nie zna.')),
      el('div', { class: 'notice info', id: 'usrPermsNote', title: PERMS_TIP }, 'Dostęp do panelu nadajesz w Selly: każdy loguje się swoim kontem Selly i widzi to, na co pozwalają jego uprawnienia w Selly.'),
      el('div', { class: 'sub', id: 'usrLrNote', title: 'Stary raport licencji (osobna strona) nadal korzysta z listy w arkuszu „whitelista”, zakładka „Raport licencji” — edytowanej ręcznie w arkuszu.' },
        'Dostęp do starego raportu licencji: arkusz „whitelista”, zakładka „Raport licencji”.'),
      S.alert, S.body));
    S.rows = null;
    load();
  },
  unmount() { S.seq++; },
};
