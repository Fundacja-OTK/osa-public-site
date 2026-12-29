// Moduł „Zgłoszenia z panelu” (tylko administrator): uwagi z przycisku „Zgłoś” (feedback:list / feedback:status),
// błędy z przeglądarek z ostatnich 7 dni (client:errors:list) i stan zdrowia Workera (health:get).
import { el, flash, loadingBox, isUnavailable, dateStr, field } from '../core/ui.js?v=121f734f';
import { api, ctx } from '../core/client.js?v=121f734f';
import { sellyExitsCard } from './sellyExitsCard.js?v=121f734f';
import { intHealthCard } from './intHealthCard.js?v=121f734f';

const STATUS = { nowe: 'Nowe', w_toku: 'W toku', zamkniete: 'Zamknięte' };
const STATUS_TIP = 'Nowe — jeszcze nikt się nie zajął; W toku — ktoś nad tym pracuje; Zamknięte — załatwione (zostaje na liście).';
const TYPE = { blad: 'Błąd', pomysl: 'Pomysł', pytanie: 'Pytanie' };
const KIND_TIP = { js: 'Błąd skryptu na stronie', promise: 'Nieobsłużony błąd operacji w tle', api: 'Nieudane wywołanie serwera (sieć, błąd 5xx)' };

const REPLY_MAX = 2000;
const newOp = () => 'fr-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const S = { root: null, ui: null, filter: '', seq: 0, loaded: false };
const isAdmin = () => !!(ctx.boot && ctx.boot.isAdmin);
const ms = v => dateStr(new Date(Number(v)).toISOString());

function renderItems(items) {
  const list = items.filter(x => !S.filter || x.status === S.filter);
  if (!list.length) return el('div', { class: 'empty' }, S.filter ? 'Brak zgłoszeń o tym statusie.' : 'Brak zgłoszeń. Użytkownicy zgłaszają uwagi przyciskiem „Zgłoś” w górnym pasku.');
  return el('div', { id: 'fbkList' }, list.map(x => {
    const sel = el('select', { class: 'fbk-status', 'data-id': String(x.id), 'aria-label': 'Status zgłoszenia ' + x.id, title: STATUS_TIP,
      onchange: async ev => {
        try { await api('feedback:status', { id: x.id, status: ev.target.value }); flash('', 'Zapisano status'); x.status = ev.target.value; load(); }
        catch (e) { flash('', 'Nie udało się zapisać: ' + (e.message || 'błąd')); ev.target.value = x.status; }
      } }, Object.entries(STATUS).map(([v, l]) => el('option', { value: v, selected: x.status === v }, l)));
    let tech = null;
    try { tech = x.tech ? JSON.parse(x.tech) : null; } catch (e) { /* uszkodzone */ }
    return el('div', { class: 'fbk-item' + (x.status === 'zamkniete' ? ' closed' : ''), 'data-id': String(x.id) },
      el('div', { class: 'fbk-head' }, el('span', { class: 'tag', title: 'Rodzaj zgłoszenia wybrany przez zgłaszającego' }, TYPE[x.type] || x.type), el('span', { title: 'Kto zgłosił' }, x.email), el('span', { class: 'nw', title: 'Kiedy wysłano zgłoszenie' }, ms(x.ms)),
        x.mailed ? null : el('span', { class: 'tag bad tip', title: 'E-mail do administratora jeszcze nie wyszedł — Worker ponawia próbę co kilkanaście minut' }, 'bez e-maila'), sel),
      el('div', { class: 'fbk-text' }, x.text),
      replyBox(x),
      tech ? el('details', null, el('summary', { class: 'small muted', title: 'Trasa, wersja, przeglądarka i ostatnie błędy dołączone przez zgłaszającego' }, 'Informacje techniczne'),
        el('pre', { class: 'fb-preview' }, ['Trasa: ' + tech.route, 'Wersja: ' + tech.version, 'Przeglądarka: ' + tech.browser, ...(tech.errors || []).map(e => ' • ' + e.message + (e.count > 1 ? ' (×' + e.count + ')' : ''))].join('\n'))) : null);
  }));
}

// Odpowiedź do zgłaszającego: widzi ją w „Moje zgłoszenia” (menu konta). Zapis z opId; pusta treść usuwa odpowiedź.
function replyBox(x) {
  const ta = el('textarea', { class: 'fbk-reply', rows: '2', maxlength: String(REPLY_MAX), 'aria-label': 'Odpowiedź do zgłoszenia ' + x.id, placeholder: 'Odpowiedź dla zgłaszającego (widzi ją w „Moje zgłoszenia”)' });
  ta.value = x.reply || '';
  const save = el('button', { type: 'button', class: 'secondary small', title: 'Zapisuje odpowiedź; zgłaszający zobaczy plakietkę „nowa odpowiedź” w menu konta. Pusta treść usuwa odpowiedź.', onclick: async () => {
    save.disabled = true;
    try { await api('feedback:reply', { id: x.id, reply: ta.value, opId: newOp() }); x.reply = ta.value.trim(); flash('', 'Zapisano odpowiedź'); }
    catch (e) { flash('', 'Nie udało się zapisać odpowiedzi: ' + (e.message || 'błąd')); }
    save.disabled = false;
  } }, 'Zapisz odpowiedź');
  return el('div', { class: 'fbk-replybox' }, ta, save);
}

function renderErrors(items) {
  if (!items.length) return el('div', { class: 'empty' }, 'Brak błędów z przeglądarek w ostatnich 7 dniach.');
  const tips = ['Komunikat błędu (bez danych osobowych)', 'Wersja panelu, w której wystąpił — pozwala wykryć błąd po wdrożeniu', 'Ile razy wystąpił w ostatnich 7 dniach', 'Kiedy ostatnio'];
  const labels = ['Błąd', 'Wersja panelu', 'Razy', 'Ostatnio'];
  const head = labels.map((h, i) => el('th', { class: i === 2 ? 'n' : null }, el('span', { class: 'tip', title: tips[i] }, h)));
  return el('div', { class: 'table-wrap' }, el('table', { id: 'errTable', class: 'lv-table lv-cards' }, el('thead', null, el('tr', null, head)),
    el('tbody', null, items.map(e => el('tr', null, el('td', { class: 'err-msg' }, el('span', { class: 'tag tip', title: KIND_TIP[e.kind] || 'Rodzaj błędu' }, e.kind), ' ' + e.message, e.route ? el('div', { class: 'small muted', title: 'Ekran panelu, na którym wystąpił błąd' }, e.route) : null),
      el('td', { class: 'nw', 'data-label': labels[1] }, e.version), el('td', { class: 'n', 'data-label': labels[2] }, String(e.count)), el('td', { class: 'nw', 'data-label': labels[3] }, ms(e.lastMs)))))));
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
  if (!S.loaded) u.items.replaceChildren(loadingBox('Pobieram zgłoszenia…'));
  try {
    const [f, e, h] = await Promise.all([api('feedback:list', {}), api('client:errors:list', {}).catch(() => ({ items: [] })), api('health:get', {}).catch(() => ({ health: null, events: [] }))]);
    if (my !== S.seq) return;
    S.loaded = true;
    u.items.replaceChildren(renderItems(f.items || []));
    // liczniki przy statusach filtra — od razu widać, ile zgłoszeń czeka
    for (const o of u.filter.options) { const n = (f.items || []).filter(x => !o.value || x.status === o.value).length; o.textContent = (o.value ? STATUS[o.value] : 'Wszystkie') + ' (' + n + ')'; }
    u.errors.replaceChildren(renderErrors(e.items || []));
    u.health.replaceChildren(...[renderHealth(h.health, h.events, h.backup), renderJobs(h.jobs)].filter(Boolean));
  } catch (err) {
    if (my !== S.seq) return;
    u.items.replaceChildren(el('div', { class: 'empty error' }, isUnavailable(err) ? 'Ten moduł wymaga backendu Cloudflare — chwilowo niedostępny. Zgłoszenia wysłane zapasową drogą są w arkuszu „Zgłoszenia” i w e-mailu.' : 'Nie udało się pobrać zgłoszeń: ' + (err.message || 'błąd'),
      el('div', null, el('button', { type: 'button', class: 'secondary', onclick: () => { S.loaded = false; load(); } }, 'Spróbuj ponownie'))));
  }
}

function build() {
  const filter = el('select', { id: 'fbkFilter', 'aria-label': 'Filtr statusu', title: 'Pokaż tylko zgłoszenia o wybranym statusie', onchange: ev => { S.filter = ev.target.value; S.loaded = false; load(); } },   // liczniki „(n)” dopisuje load()
    el('option', { value: '' }, 'Wszystkie'), ...Object.entries(STATUS).map(([v, l]) => el('option', { value: v }, l)));
  S.ui = { items: el('div'), errors: el('div'), health: el('div'), filter };
  S.root.replaceChildren(
    el('div', { class: 'card' }, el('div', { class: 'card-head' }, el('h2', null, 'Stan systemu'), el('div', { class: 'sub' }, 'Ocena co 10 minut: synchronizacja z Selly, baza D1, Apps Script, zadania w tle, błędy w przeglądarkach. O problemach przychodzi e-mail.')), S.ui.health),
    el('div', { class: 'card' }, el('div', { class: 'card-head' }, el('h2', null, 'Zgłoszenia z panelu'), el('div', { class: 'sub' }, 'Uwagi, pomysły i pytania wysyłane przyciskiem „Zgłoś”. Do każdego możesz ustawić status.')),
      el('div', { class: 'ord-filter-row' }, field('Status', filter, 'Filtr listy według statusu')), S.ui.items),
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
  mount(el0) {
    if (!S.root) S.root = el0;
    if (!isAdmin()) { S.ui = null; S.root.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Ten moduł jest dostępny tylko dla administratora panelu.'))); return; }
    if (!S.ui || !S.ui.items.isConnected) { S.loaded = false; build(); }
    load();
  },
  unmount() { S.seq++; },
};
