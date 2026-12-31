// Moduł „Zgłoszenia z panelu” (tylko administrator): uwagi z przycisku „Zgłoś” (feedback:list / feedback:status),
// błędy z przeglądarek z ostatnich 7 dni (client:errors:list) i stan zdrowia Workera (health:get).
import { el, flash, loadingBox, isUnavailable, dateStr, cnt, sortTh } from '../core/ui.js?v=e1beff35';
import { listView } from '../core/listView.js?v=e1beff35';
import { sortRows } from '../core/listLogic.js?v=e1beff35';
import { api, ctx } from '../core/client.js?v=e1beff35';
import { sellyExitsCard } from './sellyExitsCard.js?v=e1beff35';
import { intHealthCard } from './intHealthCard.js?v=e1beff35';

const STATUS = { nowe: 'Nowe', w_toku: 'W toku', zamkniete: 'Zamknięte' };
const STATUS_TIP = 'Nowe — jeszcze nikt się nie zajął; W toku — ktoś nad tym pracuje; Zamknięte — załatwione (zostaje na liście).';
const TYPE = { blad: 'Błąd', pomysl: 'Pomysł', pytanie: 'Pytanie' };
const KIND_TIP = { js: 'Błąd skryptu na stronie', promise: 'Nieobsłużony błąd operacji w tle', api: 'Nieudane wywołanie serwera (sieć, błąd 5xx)' };

const REPLY_MAX = 2000;
const newOp = () => 'fr-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const S = { root: null, ui: null, seq: 0 };
// Niezapisane odpowiedzi po numerze zgłoszenia: lista rysuje wiersze od nowa (sortowanie, szukanie, strona, status) — treść nie może przy tym zginąć.
const drafts = new Map();
const isAdmin = () => !!(ctx.boot && ctx.boot.isAdmin);
const ms = v => dateStr(new Date(Number(v)).toISOString());

const TYPE_TIP = 'Rodzaj zgłoszenia wybrany przez zgłaszającego: błąd, pomysł albo pytanie';
const techOf = x => { try { return x.tech ? JSON.parse(x.tech) : null; } catch (e) { return null; /* uszkodzone */ } };

function statusCell(x) {
  return el('select', { class: 'fbk-status', 'data-id': String(x.id), 'aria-label': 'Status zgłoszenia ' + x.id, title: STATUS_TIP,
    onchange: async ev => {
      try { await api('feedback:status', { id: x.id, status: ev.target.value }); flash('', 'Zapisano status'); x.status = ev.target.value; lv.reload({ manual: true }); }
      catch (e) { flash('', 'Nie udało się zapisać: ' + (e.message || 'błąd')); ev.target.value = x.status; }
    } }, Object.entries(STATUS).map(([v, l]) => el('option', { value: v, selected: x.status === v }, l)));
}
function textCell(x) {
  const tech = techOf(x);
  return el('div', { class: 'fbk-body' }, el('div', { class: 'fbk-text' }, x.text), replyBox(x),
    tech ? el('details', null, el('summary', { class: 'small muted', title: 'Trasa, wersja, przeglądarka i ostatnie błędy dołączone przez zgłaszającego' }, 'Informacje techniczne'),
      el('pre', { class: 'fb-preview' }, ['Trasa: ' + tech.route, 'Wersja: ' + tech.version, 'Przeglądarka: ' + tech.browser, ...(tech.errors || []).map(e => ' • ' + e.message + (e.count > 1 ? ' (×' + e.count + ')' : ''))].join('\n'))) : null);
}
/** Zmiana statusu wielu zgłoszeń: istniejąca akcja feedback:status po kolei (serwer sprawdza administratora), najwyżej 50 na raz. */
const BULK_MAX = 50;
async function setStatusMany(rows, status) {
  const list = rows.filter(x => x.status !== status).slice(0, BULK_MAX);
  let ok = 0, bad = 0;
  for (const x of list) { try { await api('feedback:status', { id: x.id, status }); x.status = status; ok++; } catch (e) { bad++; } }
  flash('', 'Status „' + STATUS[status] + '”: zmieniono ' + cnt(ok, 'zgłoszenie', 'zgłoszenia', 'zgłoszeń') + (bad ? ', nie udało się: ' + bad : '') + (rows.length > BULK_MAX ? ' (najwyżej ' + BULK_MAX + ' na raz)' : '') + '.', bad ? 'error' : undefined);
  lv.clearSelection();
  lv.reload({ manual: true });
}

/** Opcje filtra statusu; po wczytaniu z licznikami „(n)”. */
function statusOptions(rows) {
  return [['', 'Wszystkie'], ...Object.entries(STATUS)].map(([v, l]) => [v, rows ? l + ' (' + rows.filter(x => !v || x.status === v).length + ')' : l]);
}

// Lista zgłoszeń na wspólnym komponencie (docs/list-view.md): całość z feedback:list, szukanie / filtry / sortowanie / strony w przeglądarce.
const lv = listView({
  id: 'fbk', route: '/zgloszenia-osa', title: 'Zgłoszenia z panelu', noun: ['zgłoszenie', 'zgłoszenia', 'zgłoszeń'],
  intro: [el('div', { class: 'sub' }, 'Uwagi, pomysły i pytania wysyłane przyciskiem „Zgłoś”. Do każdego możesz ustawić status.')],
  columns: [
    { key: 'ms', label: 'Kiedy', tip: 'Kiedy wysłano zgłoszenie', sort: true, num: true, cls: 'nw', cell: x => el('span', { class: 'fbk-when' }, ms(x.ms)) },
    { key: 'type', label: 'Rodzaj', tip: TYPE_TIP, sort: true, value: x => TYPE[x.type] || x.type,
      cell: x => el('span', { class: 'fbk-kind' }, el('span', { class: 'tag' }, TYPE[x.type] || x.type),
        x.mailed ? null : el('span', { class: 'tag bad tip', title: 'E-mail do administratora jeszcze nie wyszedł — Worker ponawia próbę co kilkanaście minut' }, 'bez e-maila')) },
    { key: 'email', label: 'Od kogo', tip: 'Konto, z którego wysłano zgłoszenie', sort: true, cls: 'fbk-from', cell: x => el('span', null, x.email) },
    { key: 'text', label: 'Zgłoszenie', tip: 'Treść zgłoszenia, Twoja odpowiedź (zgłaszający widzi ją w „Moje zgłoszenia”) i informacje techniczne', cls: 'fbk-cell', cell: textCell },
    { key: 'status', label: 'Status', tip: STATUS_TIP, sort: true, value: x => Object.keys(STATUS).indexOf(x.status), num: true, firstDir: 'asc', cell: statusCell },
  ],
  defaultSort: { key: 'ms', dir: 'desc' },
  search: { placeholder: 'Szukaj w zgłoszeniach', label: 'Szukaj w treści zgłoszeń', tip: 'Szuka w treści zgłoszenia, odpowiedzi i koncie zgłaszającego.' },
  local: { searchFields: x => [x.text, x.reply, x.email, TYPE[x.type]],
    match: (x, st) => (!st.filters.status || x.status === st.filters.status) && (!st.filters.type || x.type === st.filters.type) && (!st.filters.mail || !x.mailed) },
  filters: [
    { key: 'status', id: 'fbkFilter', label: 'Status', tip: 'Pokaż tylko zgłoszenia o wybranym statusie. ' + STATUS_TIP, all: false, options: statusOptions() },
    { key: 'type', label: 'Rodzaj', tip: TYPE_TIP, options: Object.entries(TYPE) },
    { key: 'mail', label: 'Powiadomienie e-mail', tip: 'Zgłoszenia, o których e-mail do administratora jeszcze nie wyszedł', options: [['0', 'bez e-maila']] },
  ],
  load: async () => {
    const rows = (await api('feedback:list', {})).items || [];
    lv.setOptions('status', statusOptions(rows));   // liczniki przy statusach — od razu widać, ile zgłoszeń czeka
    return { rows };
  },
  rowClass: x => 'fbk-item' + (x.status === 'zamkniete' ? ' closed' : ''),
  select: { noun: ['zgłoszenie', 'zgłoszenia', 'zgłoszeń'], label: x => 'zgłoszenie ' + x.id,
    actions: rows => Object.entries(STATUS).map(([v, l]) => el('button', { type: 'button', class: 'secondary', 'data-status': v,
      title: 'Ustaw status „' + l + '” wszystkim zaznaczonym zgłoszeniom (najwyżej ' + BULK_MAX + ' na raz)', onclick: () => setStatusMany(rows, v) }, 'Status: ' + l)) },
  fresh: false, sizes: [10, 25, 50, 100], defaultSize: 25,
  loadingText: 'Pobieram zgłoszenia…',
  empty: 'Brak zgłoszeń.', emptyHint: 'Użytkownicy zgłaszają uwagi przyciskiem „Zgłoś” w górnym pasku.',
  emptyFiltered: 'Brak zgłoszeń pasujących do wyszukiwania i filtrów',
  errorBox: (e, retry) => el('div', { class: 'empty error', role: 'alert' }, isUnavailable(e) ? 'Ten moduł wymaga backendu Cloudflare — chwilowo niedostępny. Zgłoszenia wysłane zapasową drogą są w arkuszu „Zgłoszenia” i w e-mailu.' : 'Nie udało się pobrać zgłoszeń: ' + (e.message || 'błąd'),
    el('div', null, el('button', { type: 'button', class: 'secondary', onclick: retry }, 'Spróbuj ponownie'))),
});

// Odpowiedź do zgłaszającego: widzi ją w „Moje zgłoszenia” (menu konta). Zapis z opId; pusta treść usuwa odpowiedź.
function replyBox(x) {
  const ta = el('textarea', { class: 'fbk-reply', rows: '2', maxlength: String(REPLY_MAX), 'aria-label': 'Odpowiedź do zgłoszenia ' + x.id, placeholder: 'Odpowiedź dla zgłaszającego (widzi ją w „Moje zgłoszenia”)' });
  ta.value = drafts.has(x.id) ? drafts.get(x.id) : x.reply || '';
  ta.oninput = () => { if (ta.value === (x.reply || '')) drafts.delete(x.id); else drafts.set(x.id, ta.value); };
  const save = el('button', { type: 'button', class: 'secondary small', title: 'Zapisuje odpowiedź; zgłaszający zobaczy plakietkę „nowa odpowiedź” w menu konta. Pusta treść usuwa odpowiedź.', onclick: async () => {
    save.disabled = true;
    const sent = ta.value;
    try {
      await api('feedback:reply', { id: x.id, reply: sent, opId: newOp() });
      // lista mogła w międzyczasie pobrać dane od nowa — popraw też bieżący wiersz
      for (const r of [x, ...((lv.data && lv.data.rows) || []).filter(y => y.id === x.id)]) r.reply = sent.trim();
      if (drafts.get(x.id) === sent) drafts.delete(x.id);   // dopisane w trakcie zapisu zostaje
      flash('', 'Zapisano odpowiedź');
    }
    catch (e) { flash('', 'Nie udało się zapisać odpowiedzi: ' + (e.message || 'błąd')); }
    save.disabled = false;
  } }, 'Zapisz odpowiedź');
  return el('div', { class: 'fbk-replybox' }, ta, save);
}

const ERR_COLS = [
  { key: 'message', label: 'Błąd', tip: 'Komunikat błędu (bez danych osobowych)' },
  { key: 'version', label: 'Wersja panelu', tip: 'Wersja panelu, w której wystąpił — pozwala wykryć błąd po wdrożeniu' },
  { key: 'count', label: 'Razy', tip: 'Ile razy wystąpił w ostatnich 7 dniach', num: true },
  { key: 'lastMs', label: 'Ostatnio', tip: 'Kiedy ostatnio', num: true },
];
const E = { sort: 'lastMs', dir: 'desc', items: [] };
function renderErrors(items) {
  if (items) E.items = items;
  if (!E.items.length) return el('div', { class: 'empty' }, 'Brak błędów z przeglądarek w ostatnich 7 dniach.');
  const c = ERR_COLS.find(x => x.key === E.sort) || ERR_COLS[3];
  const rows = sortRows(E.items, { value: c.key, num: c.num, dir: E.dir });
  const head = ERR_COLS.map(col => sortTh({ label: col.label, tip: col.tip, num: col.num, sort: col.key, tipHeader: col.tip !== col.label }, E,
    (sort, dir) => { E.sort = sort; E.dir = dir; if (S.ui) S.ui.errors.replaceChildren(renderErrors()); }));
  const td = (i, cls, ...v) => el('td', { class: cls || null, 'data-label': ERR_COLS[i].label }, ...v);
  return el('div', { class: 'table-wrap' }, el('table', { id: 'errTable', class: 'lv-table lv-cards' }, el('thead', null, el('tr', null, head)),
    el('tbody', null, rows.map(e => el('tr', null, td(0, 'err-msg', el('div', null, el('span', { class: 'tag tip', title: KIND_TIP[e.kind] || 'Rodzaj błędu' }, e.kind), ' ' + e.message, e.route ? el('div', { class: 'small muted', title: 'Ekran panelu, na którym wystąpił błąd' }, e.route) : null)),
      td(1, 'nw', e.version), td(2, 'n', String(e.count)), td(3, 'nw', ms(e.lastMs)))))));
}

function renderEvents(items) {
  if (!items || !items.length) return null;
  const dur = e => { const m = Math.max(1, Math.round((e.closeMs - e.openMs) / 60e3)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; };
  return el('details', { class: 'fbk-events' }, el('summary', { class: 'small muted', title: 'Kiedy problemy z oceny stanu pojawiły się i ustąpiły (ostatnie 20; dziennik trzymany 180 dni, bez danych osobowych)' }, 'Historia incydentów'),
    el('ul', { class: 'small' }, items.map(e => el('li', null, el('span', { class: 'tag' }, e.issue), ' ' + (e.level === 'broken' ? 'awaria' : 'ostrzeżenie') + ' od ' + ms(e.openMs) + (e.closeMs ? ' — ustąpiło po ' + dur(e) : ' — trwa')))));
}

// „Co zrobić” pod problemem (todo / link / who z Workera, lib/healthActions.js): #/… → link w panelu, scripts/… → polecenie tekstem
function renderTodo(i) {
  if (!i.todo) return null;
  const self = i.who === 'self';
  return el('div', { class: 'small fbk-todo', 'data-who': self ? 'self' : 'owner' },
    self ? el('span', { class: 'tag tip', title: 'Ten problem minie sam — nie trzeba nic robić poza ewentualnym czekaniem.' }, 'minie samo') : el('strong', null, 'Co zrobić: '),
    ' ' + i.todo + ' ',
    typeof i.link === 'string' && /^#\/[a-z0-9\-\/]*$/.test(i.link) ? el('a', { class: 'btn-quiet', href: i.link, title: 'Przejdź do miejsca, gdzie to zrobisz' }, 'Otwórz →')
      : (i.link ? el('code', { title: 'Polecenie do uruchomienia na komputerze administratora' }, i.link) : null));
}

// Awaria serwera zapasowego / e-maili po ludzku (health:get → backup, Worker lib/health.js backupStatus)
function renderBackup(b) {
  if (!b) return null;
  return el('div', { class: 'notice warn', id: 'fbkBackup' }, el('strong', null, b.exec ? 'Serwer zapasowy Google nie działa — panel działa bez niego.' : 'E-maile z panelu teraz nie wychodzą — panel działa bez nich.'),
    el('div', null, el('strong', null, 'Działa dalej (nie zależy od Google): '), b.works + '.'), el('div', null, el('strong', null, 'Nie działa: '), b.broken + '.'),
    el('div', { class: 'small tip', title: 'Zadanie w GitHubie sprawdza panel kilka razy na dobę niezależnie od Google i zakłada zgłoszenie; GitHub wysyła wtedy e-mail. Bywa opóźnione o kilka godzin.' },
      'O poważnych problemach powiadomią w tym czasie zgłoszenia w GitHubie. Panel sam sprawdza co 10 minut, czy serwer zapasowy wrócił.'));
}

function renderHealth(h, events, backup) {
  if (!h) return el('div', { class: 'small muted' }, 'Stan Workera jeszcze nie został oceniony (ocena co 10 minut).');
  const lines = (h.issues || []).filter(i => !backup || (i.id !== 'gas-exec' && i.id !== 'notify-failed')).map(i => el('div', { class: 'notice ' + (i.level === 'broken' ? 'error' : 'warn'), 'data-issue': i.id }, el('strong', null, i.title), ' — ' + i.detail, renderTodo(i)));
  return el('div', { class: 'fbk-health' }, renderBackup(backup), ...(lines.length ? lines : [el('div', { class: 'notice ok' }, (backup ? 'Pozostałe sprawdzenia: w porządku' : 'Worker: wszystko działa') + ' (sprawdzono ' + ms(h.checkedMs) + ').')]),
    renderEvents(events));
}

// Puls zadań w tle (health:get → jobs, Worker lib/jobPulse.js): jeden wiersz na zadanie — stan, ostatni sukces / wykonanie, błąd
const JOB_STATE = {
  ok: ['ok', '✓ działa', 'Ostatnie wywołanie zakończyło się bez błędu.'],
  warn: ['warn', '! błąd (świeży)', 'Ostatnie wywołanie zgłosiło błąd, ale krócej niż próg alarmu — zwykle ustępuje samo przy kolejnym przebiegu.'],
  err: ['error', '✗ nie działa', 'Błędy trwają dłużej niż próg tego zadania — poszedł e-mail (jeden na problem, bez codziennych przypomnień).'],
  stale: ['error', '✗ nie wykonało się', 'Zadanie z harmonogramem nie wykonało się w terminie — poszedł e-mail.'],
  off: ['muted', 'wyłączone', 'Zadanie wyłączone w ustawieniach.'],
  wait: ['muted', '— brak danych', 'Zadanie jeszcze się nie wykonało od wdrożenia pulsu (albo jest wyłączone w konfiguracji).'],
};
export function renderJobs(j) {
  if (!j || !Array.isArray(j.rows)) return null;
  const when = v => (v ? ms(v) : '—');
  return el('div', { class: 'fbk-jobs', id: 'fbkJobs' },
    el('h3', { class: 'tip', title: 'Każde zadanie crona Workera zapisuje ostatni sukces, wykonanie i błąd. E-mail przychodzi tylko przy problemie (i gdy ustąpi).' }, 'Zadania w tle' + (j.bad ? ' — problemy: ' + j.bad : '')),
    ...j.rows.map(r => {
      const [cls, label, tip] = JOB_STATE[r.state] || JOB_STATE.wait;
      return el('div', { class: 'fbk-job', 'data-job': r.id, 'data-state': r.state },
        el('span', { class: 'fbk-job-name tip', title: r.tip }, r.title),
        el('span', { class: 'fbk-job-st ' + cls + ' tip', title: tip }, label),
        el('span', { class: 'small muted tip', title: 'Ostatnie wywołanie bez błędu' + (r.durMs != null ? ' (ostatni przebieg trwał ' + r.durMs + ' ms)' : '') }, 'sukces: ' + when(r.okMs)),
        el('span', { class: 'small muted tip', title: 'Ostatni raz, gdy zadanie faktycznie coś zrobiło (a nie tylko sprawdziło, że nie ma pracy)' }, 'wykonanie: ' + when(r.didMs)),
        r.msg ? el('span', { class: 'small fbk-job-err', title: 'Ostatni błąd: ' + when(r.errMs) }, r.msg) : null);
    }));
}

// Usunięte w Selly (health:get → gone, Worker lib/gone.js): same liczby
export function renderGone(g) {
  if (!g || !g.products || !g.clients) return null;
  const c = g.clients, p = g.products;
  const row = (name, tip, text, state, err) => el('div', { class: 'fbk-job', 'data-gone': state }, el('span', { class: 'fbk-job-name tip', title: tip }, name), el('span', { class: 'small' }, text),
    el('span', { class: 'small muted tip', title: 'Koniec ostatniego pełnego porównania z Selly' }, 'sprawdzono: ' + ((state === 'clients' ? c : p).doneMs ? ms((state === 'clients' ? c : p).doneMs) : '—')),
    err ? el('span', { class: 'small fbk-job-err' }, err + ' — nic nie usunięto') : null);
  return el('div', { class: 'fbk-jobs', id: 'fbkGone' },
    el('h3', { class: 'tip', title: 'Raz na dobę panel porównuje swoją kopię z Selly. Rekord uznaje za usunięty dopiero po osobnym potwierdzeniu.' }, 'Usunięte w Selly'),
    row('Produkty', 'Ukryte na listach panelu; w raportach zostają, bo zamówienia z nimi nadal istnieją.', 'ukryte: ' + p.total, 'products', p.anomaly),
    row('Klienci do usunięcia', c.purge ? 'Dane tych klientów są kasowane z kopii panelu (najwyżej 20 na dobę). Zamówienia i liczby w raporcie licencji zostają.'
      : 'Klienci, których nie ma już w Selly. Ich dane nadal są w kopii panelu — kasowanie czeka na zgodę właściciela.', c.waiting + (c.purged ? ' · skasowano: ' + c.purged : '') + (c.purge ? '' : ' · kasowanie wyłączone'), 'clients', c.anomaly));
}

// Kalendarz wygasania (expiry:get / expiry:set, Worker lib/expiry.js): administrator wpisuje daty ważności; Worker ostrzega mailem (30 i 7 dni przed).
function expiryCard() {
  const box = el('div', { id: 'expiryList' }, loadingBox('Pobieram kalendarz…'));
  const draw = (d, typed = {}) => box.replaceChildren(...(d.items || []).map(it => {
    const inp = el('input', { type: 'date', value: typed[it.id] != null ? typed[it.id] : it.date || '', 'data-was': it.date || '', 'aria-label': 'Data ważności: ' + it.title, title: 'Dzień, w którym ta pozycja przestaje być ważna (puste = nie pilnuj)' });
    const state = it.days == null ? el('span', { class: 'small muted' }, 'brak daty') : el('span', { class: 'small tip ' + (it.days <= 7 ? 'error' : it.days <= 30 ? 'warn' : 'muted'), title: 'Dni do terminu; ostrzeżenie mailem przy 30 i 7 dniach' }, it.days < 0 ? 'po terminie (' + (-it.days) + ' dni)' : 'za ' + it.days + ' dni');
    return el('div', { class: 'fbk-job', 'data-expiry': it.id },
      el('span', { class: 'fbk-job-name tip', title: it.tip }, it.title), inp, state,
      el('button', { type: 'button', class: 'secondary', title: 'Zapisz datę ważności tej pozycji', onclick: async () => {
        try {
          const r = await api('expiry:set', { id: it.id, date: inp.value || '' });
          // daty wpisane w innych wierszach i jeszcze niezapisane zostają na ekranie
          const typed = Object.fromEntries([...box.querySelectorAll('[data-expiry]')].map(x => [x.dataset.expiry, x.querySelector('input')]).filter(([id, i]) => id !== it.id && i.value !== i.dataset.was).map(([id, i]) => [id, i.value]));
          draw(r, typed); flash('', 'Zapisano termin.');
        }
        catch (e) { flash('', 'Nie udało się zapisać: ' + (e.message || 'błąd')); }
      } }, 'Zapisz'));
  }));
  api('expiry:get', {}).then(draw).catch(() => box.replaceChildren(el('div', { class: 'empty error' }, 'Nie udało się pobrać kalendarza.')));
  return el('div', { class: 'card', id: 'expiryCard' }, el('div', { class: 'card-head' }, el('h2', null, 'Kalendarz wygasania'),
    el('div', { class: 'sub' }, 'Wpisz, kiedy wygasają tokeny, domena, wdrożenia i konto techniczne (tylko daty, bez haseł i kluczy). Mail ostrzegawczy przyjdzie 30 i 7 dni przed terminem.')), box);
}

async function load() {
  const my = ++S.seq, u = S.ui;
  const [e, h] = await Promise.all([api('client:errors:list', {}).catch(() => ({ items: [] })), api('health:get', {}).catch(() => ({ health: null, events: [] }))]);
  if (my !== S.seq) return;
  u.errors.replaceChildren(renderErrors(e.items || []));
  u.health.replaceChildren(...[renderHealth(h.health, h.events, h.backup), renderJobs(h.jobs), renderGone(h.gone)].filter(Boolean));
}

function build() {
  S.ui = { errors: el('div', null, loadingBox('Pobieram błędy…')), health: el('div', null, loadingBox('Sprawdzam stan…')) };
  S.root.replaceChildren(
    el('div', { class: 'card' }, el('div', { class: 'card-head' }, el('h2', null, 'Stan systemu'), el('div', { class: 'sub' }, 'Ocena co 10 minut: synchronizacja z Selly, baza D1, Apps Script, zadania w tle, błędy w przeglądarkach. O problemach przychodzi e-mail.')), S.ui.health),
    lv.node,
    el('div', { class: 'card' }, el('div', { class: 'card-head' }, el('h2', null, 'Błędy w przeglądarkach (7 dni)'),
      el('div', { class: 'sub' }, 'Zbierane automatycznie, bez danych osobowych; powtarzające się błędy są zliczane razem.')), S.ui.errors),
    expiryCard(),
    intHealthCard(),
    sellyExitsCard());
}

export default {
  id: 'zgloszenia-osa',
  title: 'Zgłoszenia z panelu',
  routes: [''],
  mount(el0, params) {
    if (!S.root) S.root = el0;
    if (!isAdmin()) { S.ui = null; S.root.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Ten moduł jest dostępny tylko dla administratora panelu.'))); return; }
    if (!S.ui || !S.ui.health.isConnected) build();
    lv.mount(params && params.query);
    load();
  },
  unmount() { S.seq++; lv.stop(); },
};
