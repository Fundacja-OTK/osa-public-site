// Moduł „Strażnik Selly” (tylko administrator): stan każdej strony Selly, na której opiera się panel (ekrany natywne, formularze przewoźników,
// formularz faktury) — sprawdzanej automatycznie przez serwer kontem technicznym — oraz trasy Selly znalezione na tych stronach (same nazwy).
// Zakładka „Gotowość zapisów”: sucha próba zapisu każdego ekranu z zapisem (formularz Selly kontra definicja ekranu; same nazwy pól).
// Backend: guard:status (odczyt), guard:reset (ponowne sprawdzenie; obejście diagnostyczne). Worker: modules/sellyGuard.js.
import { el, dateStr } from '../core/ui.js?v=5d26c85d';
import { api } from '../core/client.js?v=5d26c85d';
import { listView } from '../core/listView.js?v=5d26c85d';
import { confirmDialog } from '../core/confirm.js?v=5d26c85d';

const STATUS = {
  ok: ['działa', 'Budowa strony zgodna z zapisanym wzorcem — funkcja panelu działa.'],
  suspect: ['do potwierdzenia', 'Jeden odczyt pokazał inną budowę — strażnik potwierdza ją ponownym odczytem w następnym przebiegu; do tego czasu funkcja działa jak dotąd.'],
  changed: ['zmienione', 'Selly zmieniło budowę tej strony — funkcja panelu wstrzymana (zrób to w Selly), zmiana zgłoszona do aktualizacji (selly-zmiana).'],
  invalid: ['nie potwierdzone', 'Strona nie przeszła automatycznej walidacji (np. brak formularza zapisu, nieznane pole wymagane, nieznana trasa zapisu) — strażnik nie zapisał wzorca. Ekrany i faktura działają jak dotąd; przewoźnik pozostaje wyłączony (jak przed strażnikiem).'],
  'no-access': ['brak uprawnienia', 'Potwierdzone ekranem odmowy Selly: konto techniczne nie ma uprawnienia do tej strony — nadaj je w Selly (Konto → Uprawnienia), kolumna „Uprawnienie”.'],
  'no-sample': ['nie sprawdzono', 'Nie udało się sprawdzić: brak próbnego rekordu albo Selly przekierowało na inną stronę (np. produkt bez tej zakładki, zamówienie ma już fakturę). To NIE jest brak uprawnień — nic nie trzeba nadawać; strażnik spróbuje z innym rekordem.'],
  pending: ['czeka', 'Jeszcze nie sprawdzono (pierwszy obieg strażnika trwa kilka godzin, porcjami).'],
};
// klasy zmian budowy (serwer: NATIVE.guardClass) — A: nowy wzorzec sam, B: do sprawdzenia, C: łamiąca
const CLS = {
  A: ['łagodna', 'Zmiana bez znaczenia dla zapisu (np. nowe lub zniknięte pole ukryte, takie jak token formularza) — strażnik sam zapisał nowy wzorzec, funkcja działa.'],
  B: ['do sprawdzenia', 'Zmieniło się pole widoczne, typ pola albo adres zapisu (to samo pochodzenie) — zapis tej strony wstrzymany. Wraca sam po zgodnej suchej próbie i udanej próbie zapisu na rekordzie testowym (nie dotyczy ekranów z pieniędzmi, stanami, danymi osobowymi i uprawnieniami); inaczej „Ponów”, gdy zmiana jest w porządku.'],
  C: ['łamiąca', 'Zniknęło pole, które panel zapisuje, doszło pole wymagane, zmieniło się pochodzenie / metoda zapisu albo logowanie — funkcja wstrzymana i alarm; potrzebna poprawka panelu. Do tego czasu zrób to w Selly.'],
};
const VIEW = { list: 'lista', record: 'karta', settings: 'ustawienia', new: 'dodawanie', form: 'formularz' };
const KIND = { native: 'ekran', ship: 'przewoźnik', inv: 'faktura' };
const RKIND = { delete: 'usuwanie', save: 'zapis', edit: 'edycja', moderate: 'moderacja', print: 'wydruk', other: 'inna' };
const when = ms => (ms ? dateStr(new Date(Number(ms)).toISOString()) : '—');
const READY = {
  ok: ['zgodny', 'Formularz Selly odczytany przez strażnika ma wszystko, czego panel potrzebuje do zapisu: formularz z trasą zapisu, każde pole edytowalne / wymagane z właściwym typem, wartości list używane przez panel, ukryte pola (token, numer). To sprawdzenie budowy formularza — sam zapis na prawdziwym Selly może nadal wymagać próby.'],
  bad: ['niezgodny', 'Formularz Selly nie pasuje do definicji ekranu w panelu (lista pól i powodów obok). Po dwóch takich odczytach z rzędu zapis w panelu jest wstrzymany („zrób to w Selly”), a zmiana trafia do zgłoszenia „selly-zmiana”. Wraca sam, gdy formularz znów będzie zgodny albo po wdrożeniu poprawki.'],
  unchecked: ['nie sprawdzono', 'Strażnik nie odczytał jeszcze formularza dla bieżącej definicji ekranu albo ekran jest poza strażnikiem (dane wrażliwe) — powód w podpowiedzi. Zapis działa jak dotąd.'],
};
const S = { data: null, seq: 0, lvS: null, lvR: null, lvW: null, root: null, head: null, box: null };

async function load(force) {
  if (!S.data || force) S.data = await api('guard:status', {});
  return S.data;
}

function tabs(part) {
  return el('div', { class: 'toolbar' },
    el('a', { href: '#/straznik-selly', class: part ? 'btn-secondary' : 'btn-primary', title: 'Stan każdej pilnowanej strony Selly' }, 'Strony'),
    el('a', { href: '#/straznik-selly/zapisy', class: part === 'zapisy' ? 'btn-primary' : 'btn-secondary', title: 'Sucha próba zapisu: czy formularz Selly każdego ekranu z zapisem ma pola, których panel potrzebuje (bez wysyłania czegokolwiek)' }, 'Gotowość zapisów'),
    el('a', { href: '#/straznik-selly/trasy', class: part === 'trasy' ? 'btn-primary' : 'btn-secondary', title: 'Trasy Selly (np. usuwanie, zapis) znalezione na stronach — do podłączenia w kolejnych etapach' }, 'Znalezione trasy'),
    el('a', { href: '#/weryfikacja', class: 'btn-secondary', title: 'Centrum weryfikacji: sprawdzenie zapisów na prawdziwym Selly (rekord testowy albo instrukcja) i ich stan' }, 'Centrum weryfikacji'));
}

function summary(d) {
  const c = (d.summary && d.summary.counts) || {};
  const perms = (d.summary && d.summary.perms) || [];
  const unchecked = (d.summary && d.summary.unchecked) || [];
  const cyc = d.cycle ? 'obieg w toku: ' + d.cycle.done + ' z ' + d.cycle.total + ' stron' : 'następny obieg: ' + when(d.nextMs);
  return el('div', { class: 'card' },
    el('p', null, 'Serwer sam, kontem technicznym Selly, odczytuje budowę każdej strony, na której opiera się panel (tylko nazwy pól i przycisków, bez danych). ',
      'Zmiana budowy wstrzymuje tylko tę jedną funkcję i trafia do zgłoszenia „selly-zmiana”. Nic nie trzeba klikać.'),
    el('p', { class: 'sub' },
      ...Object.keys(STATUS).map(k => el('span', { class: 'tag tip', title: STATUS[k][1] }, STATUS[k][0] + ': ' + (c[k] || 0))), ' · ',
      el('span', { class: 'tip', title: 'Strażnik sprawdza wszystkie strony raz na dobę, kilka stron na przebieg (limit zapytań do Selly)' }, cyc),
      d.run ? ' · ostatni przebieg: ' + when(d.run.ms) : ''),
    d.configured ? null : el('p', { class: 'notice' }, 'Brak konta technicznego (SELLY_ADMIN_LOGIN / SELLY_ADMIN_PASSWORD) — strażnik nie działa.'),
    perms.length ? el('p', { class: 'notice', id: 'guardPerms' },
      el('b', { class: 'tip', title: 'Selly pokazało ekran odmowy (logowanie z komunikatem „brak uprawnień” albo ekran logowania mimo świeżo zalogowanej sesji) — to pewny brak uprawnienia.' }, 'Brak uprawnienia (potwierdzone ekranem odmowy Selly): '),
      'nadaj grupie konta technicznego w Selly (Konto → Uprawnienia) uprawnienia do tras: ', perms.join(', '), '.') : null,
    unchecked.length ? el('p', { class: 'sub', id: 'guardUnchecked' },
      el('span', { class: 'tip', title: 'Strażnik nie mógł odczytać tych stron: nie było próbnego rekordu albo Selly przekierowało na inną stronę (np. wybrany produkt nie ma tej zakładki). To nie jest brak uprawnień — nie trzeba nic nadawać; w kolejnych przebiegach strażnik próbuje innych rekordów. Funkcje panelu działają jak dotąd.' },
        'Nie udało się sprawdzić (brak próbki / przekierowanie) — nic nie trzeba robić: '),
      el('span', { title: unchecked.join(', ') }, unchecked.slice(0, 6).join(', ') + (unchecked.length > 6 ? ' … (+' + (unchecked.length - 6) + ')' : ''))) : null,
    el('p', null, el('button', { class: 'secondary', title: 'Sprawdza teraz formularze przewoźników (najwyżej 3 strony, tylko odczyt). Najwyżej raz na minutę; resztę sprawdzi zwykły przebieg.',
      onclick: async e => { const b = e.currentTarget; b.disabled = true; try { const r = await api('guard:checkShip', {}); b.textContent = r.throttled ? 'Poczekaj minutę' : r.ran ? 'Sprawdzono' : 'Zaplanowano'; S.data = null; if (S.lvS) S.lvS.reload(); } catch (err) { b.disabled = false; throw err; } } }, 'Sprawdź teraz przewoźników')),
    historyBox(d.history), jsAutoBox(d.jsAuto), shapes(d.quoteShapes));
}
/** Historia klas zmian (A: nowy wzorzec sam, B: wstrzymane / potwierdzone, C: alarm) — klucze stron i nazwy pól, bez wartości. */
function historyBox(list) {
  if (!Array.isArray(list) || !list.length) return null;
  return el('details', { class: 'sub', id: 'guardHistory' },
    el('summary', { class: 'tip', title: 'Co strażnik zrobił ze zmianami w Selly: łagodne przyjął sam (nowy wzorzec), pozostałe wstrzymał. Same nazwy pól i kody, bez danych.' }, 'Historia zmian (' + list.length + ')'),
    list.slice(0, 30).map(x => el('p', { class: 'sub' },
      el('span', { class: 'tag tip', title: (CLS[x.cls] || ['', ''])[1] }, (CLS[x.cls] || [String(x.cls || '')])[0]), ' ',
      when(x.ms), ' · ', String(x.key || ''), ' · ', String(x.act || ''), (x.what || []).length ? ' · ' + x.what.slice(0, 4).join(', ') : '')));
}
/** Opisy zapisu budowanego skryptem Selly (jsSave) przyjęte automatycznie przez strażnika — same nazwy (trasa, postać danych, nazwy pól). */
function jsAutoBox(list) {
  if (!Array.isArray(list) || !list.length) return null;
  return el('details', { class: 'sub', id: 'guardJsAuto' },
    el('summary', { class: 'tip', title: 'Zakładki, których zapis buduje skrypt strony Selly: deklaracja w kodzie różniła się od żywej strony, więc strażnik sam przyjął opis z Selly po ścisłym sprawdzeniu (trasa zapisu tego ekranu, nic niszczącego, tylko dozwolone pola, numer rekordu = karta). Późniejsza zmiana wstrzymuje zapis i trafia do zgłoszenia.' },
      'Zapisy przyjęte automatycznie (' + list.length + ')'),
    list.map(x => el('p', { class: 'sub' },
      el('span', { class: 'tag tip', title: x.active ? 'Panel używa tego opisu przy zapisie.' : 'Nieużywany: definicja ekranu w kodzie zmieniła się od przyjęcia (strażnik sprawdzi stronę ponownie) albo opis nie spełnia już polityki.' }, x.active ? 'używany' : 'nieużywany'), ' ',
      String(x.title || x.screen), ' · ', String(x.method || ''), ' ', String(x.route || ''), ' · ', String(x.shape || '') + (x.from ? ' ' + x.from : ''),
      ' · pola: ', (x.names || []).join(', ') || '—', ' · ', when(x.ms))));
}
/** Postać odpowiedzi wyceny Furgonetki (same klucze i typy, bez wartości) — do dopracowania odczytu ofert (docs/verification.md). */
function shapes(list) {
  if (!Array.isArray(list) || !list.length) return null;
  return el('details', { class: 'sub', id: 'guardQuoteShapes' },
    el('summary', { class: 'tip', title: 'Zapisywane przy wycenie przesyłki Furgonetki: jak wygląda odpowiedź Selly (klucze i typy, bez wartości i danych). Służy do poprawienia odczytu ofert.' }, 'Postać odpowiedzi wyceny (' + list.length + ')'),
    list.map(x => el('div', null, el('p', { class: 'sub' }, (x.carrier || '') + ' · ' + (x.kind || '') + ' · ofert odczytanych: ' + (x.offers || 0) + ' · razy: ' + (x.n || 1) + ' · pierwsza: ' + when(x.ms)),
      el('pre', { class: 'small' }, JSON.stringify(x.shape, null, 1).slice(0, 4000)))));
}

function screensList() {
  return listView({
    id: 'grd', route: '/straznik-selly', title: 'Strażnik Selly', noun: ['strona', 'strony', 'stron'],
    columns: [
      { key: 'title', label: 'Funkcja', sort: true, tip: 'Ekran panelu / przewoźnik / faktura, którego dotyczy strona Selly', cell: r => el('span', { title: r.key }, r.title) },
      { key: 'view', label: 'Strona', sort: true, tip: 'Która strona Selly: lista, karta rekordu, ustawienia, formularz dodawania albo formularz przewoźnika / faktury', value: r => VIEW[r.view] || r.view, cell: r => (KIND[r.kind] || '') + ' · ' + (VIEW[r.view] || r.view) },
      { key: 'route', label: 'Trasa', sort: true, tip: 'Trasa Selly (?a=) odczytywana przez strażnika', cls: 'nw' },
      { key: 'status', label: 'Stan', sort: true, tip: 'Wynik ostatniego sprawdzenia (najedź na stan, żeby zobaczyć, co znaczy)',
        cell: r => el('span', { class: 'tag tip' + (r.status === 'changed' && r.cls === 'C' ? ' error' : ''), title: (STATUS[r.status] || ['', ''])[1] + (r.cls && CLS[r.cls] ? ' Klasa zmiany: ' + CLS[r.cls][0] + ' — ' + CLS[r.cls][1] : '') + (r.reason ? ' — ' + r.reason : '') },
          (STATUS[r.status] || [r.status])[0] + (r.status === 'changed' && CLS[r.cls] ? ' (' + CLS[r.cls][0] + ')' : '')) },
      { key: 'diff', label: 'Zmiany', tip: 'Co się zmieniło względem wzorca (same nazwy pól i przycisków: + nowe, − zniknęło, ~ inny typ)', value: r => r.diff.length, cell: r => r.diff.length ? el('span', { class: 'tip', title: r.diff.join('\n') }, r.diff.slice(0, 3).join(', ') + (r.diff.length > 3 ? ' …' : '')) : '' },
      { key: 'perm', label: 'Uprawnienie', sort: true, tip: 'Trasa, do której trzeba nadać uprawnienie grupie konta technicznego w Selly — tylko przy „brak uprawnienia” (potwierdzonym ekranem odmowy Selly); przy „nie sprawdzono” puste', cls: 'nw' },
      { key: 'checkedMs', label: 'Sprawdzono', sort: true, num: true, tip: 'Kiedy strażnik ostatnio odczytał tę stronę', cell: r => when(r.checkedMs) },
      { key: 'act', label: 'Ponów', tip: 'Ponów: kasuje wzorzec i prosi strażnika o ponowne automatyczne sprawdzenie (przy następnym przebiegu). Tylko diagnostyka — normalnie nie jest potrzebne.',
        cell: r => el('button', { class: 'ghost', title: 'Sprawdź tę stronę od nowa (nowy wzorzec po automatycznej walidacji)', onclick: e => { e.stopPropagation(); reset(r.key); } }, 'Ponów') },
    ],
    defaultSort: null, search: { placeholder: 'Szukaj funkcji lub trasy' },
    local: { searchFields: ['title', 'route', 'key', 'perm'], match: (r, st) => (!st.filters.status || r.status === st.filters.status) && (!st.filters.kind || r.kind === st.filters.kind) },
    filters: [{ key: 'status', label: 'Stan', tip: 'Pokaż tylko strony w wybranym stanie', options: Object.keys(STATUS).map(k => [k, STATUS[k][0]]) },
      { key: 'kind', label: 'Rodzaj', tip: 'Ekrany natywne, formularze przewoźników albo faktura', options: Object.keys(KIND).map(k => [k, KIND[k]]) }],
    load: async (st, kind) => { const d = await load(kind && kind.manual); S.head.replaceChildren(summary(d)); return { rows: d.screens, total: d.screens.length }; },
    empty: 'Brak pilnowanych stron.',
  });
}

/** Kod powodu suchej próby → opis (słownik z serwera: whyText; kody „typ:…” → wpis „typ”). */
const whyOf = (d, w) => { const t = (d && d.whyText) || {}, k = String(w || ''); return t[k] || (k.startsWith('typ:') ? (t.typ || 'inny typ') + ' (' + k.slice(4) + ')' : k); };
const VIEW_W = { record: 'karta', settings: 'ustawienia', new: 'dodawanie' };
const oldest = r => Math.min(...r.views.map(v => v.ms || 0));
function readyList() {
  return listView({
    id: 'grw', route: '/straznik-selly/zapisy', title: 'Gotowość zapisów', noun: ['ekran', 'ekrany', 'ekranów'],
    columns: [
      { key: 'title', label: 'Ekran', sort: true, tip: 'Ekran panelu z zapisem do Selly (definicja w rejestrze ekranów natywnych)', cell: r => el('span', { title: r.screen }, r.title) },
      { key: 'views', label: 'Strony', tip: 'Które formularze Selly sprawdza sucha próba: karta rekordu, strona ustawień, formularz dodawania (najedź, żeby zobaczyć trasy)', value: r => r.views.length,
        cell: r => el('span', { class: 'tip', title: r.views.map(v => (VIEW_W[v.view] || v.view || '—') + ': ' + (v.route || '—')).join('\n') }, r.views.map(v => VIEW_W[v.view] || v.view || '—').join(', ')) },
      { key: 'state', label: 'Stan', sort: true, tip: 'Wynik suchej próby (najedź na stan, żeby zobaczyć, co znaczy)',
        cell: r => el('span', { class: 'tag tip' + (r.state === 'bad' ? ' error' : ''), title: READY[r.state][1] + r.views.filter(v => v.why).map(v => '\n' + (VIEW_W[v.view] || v.view || '') + ': ' + v.why).join('') }, READY[r.state][0]) },
      { key: 'issues', label: 'Niezgodności', tip: 'Nazwy pól i powód (bez wartości): pole zniknęło, inny typ, brak wartości w liście, nowe pole wymagane, zniknęło pole ukryte', value: r => r.views.reduce((a, v) => a + (v.issues || []).length, 0),
        cell: r => { const all = [].concat(...r.views.map(v => (v.issues || []).map(i => (VIEW_W[v.view] || v.view) + ': ' + i.n + ' — ' + whyOf(S.data, i.why)))); return all.length ? el('span', { class: 'tip', title: all.join('\n') }, all.slice(0, 2).join('; ') + (all.length > 2 ? ' … (+' + (all.length - 2) + ')' : '')) : ''; } },
      { key: 'blocked', label: 'Zapis w panelu', sort: true, tip: 'Czy zapis z panelu jest wstrzymany przez suchą próbę (po dwóch niezgodnych odczytach z rzędu)', value: r => (r.blocked ? 1 : 0),
        cell: r => (r.blocked ? el('span', { class: 'tag tip error', title: 'Zapis wstrzymany — panel pokazuje „zrób to w Selly”; zmiana zgłoszona (selly-zmiana). Wraca sam po zgodnym odczycie albo wdrożeniu poprawki.' }, 'wstrzymany')
          : r.state === 'bad' ? el('span', { class: 'tip', title: 'Pierwszy niezgodny odczyt — strażnik potwierdzi go przy następnym odczycie strony (na innym próbnym rekordzie); do tego czasu zapis działa jak dotąd.' }, 'do potwierdzenia') : 'działa') },
      { key: 'ms', label: 'Sprawdzono', sort: true, num: true, tip: 'Kiedy strażnik ostatnio odczytał formularz (najstarszy odczyt spośród stron ekranu)', value: oldest, cell: r => when(oldest(r)) },
    ],
    defaultSort: null, search: { placeholder: 'Szukaj ekranu' },
    local: { searchFields: ['title', 'screen'], match: (r, st) => !st.filters.state || r.state === st.filters.state },
    filters: [{ key: 'state', label: 'Stan', tip: 'Pokaż tylko ekrany w wybranym stanie (np. tylko niezgodne)', options: Object.keys(READY).map(k => [k, READY[k][0]]) }],
    load: async (st, kind) => {
      const d = await load(kind && kind.manual), rows = d.ready || [], c = k => rows.filter(r => r.state === k).length;
      S.head.replaceChildren(el('div', { class: 'card' }, el('p', null, 'Sucha próba zapisu: przy każdym odczycie strony strażnik porównuje formularz Selly z tym, czego panel potrzebuje do zapisu — bez wysyłania czegokolwiek i bez dodatkowych zapytań. ',
        'Niezgodny formularz (dwa odczyty z rzędu) wstrzymuje zapis tego ekranu i trafia do zgłoszenia „selly-zmiana”.'),
        el('p', { class: 'sub', id: 'guardReadyCounts' }, ...Object.keys(READY).map(k => el('span', { class: 'tag tip', title: READY[k][1] }, READY[k][0] + ': ' + c(k))))));
      return { rows, total: rows.length };
    },
    empty: 'Brak ekranów z zapisem.',
  });
}

function routesList() {
  return listView({
    id: 'grr', route: '/straznik-selly/trasy', title: 'Trasy znalezione przez strażnika', noun: ['trasa', 'trasy', 'tras'],
    columns: [
      { key: 'route', label: 'Trasa', sort: true, tip: 'Nazwa trasy Selly (moduł.akcja) — bez parametrów i wartości', cls: 'nw' },
      { key: 'kind', label: 'Rodzaj', sort: true, tip: 'Rozpoznany po nazwie: usuwanie, zapis, edycja, moderacja, inna; wydruk — po etykiecie przycisku „Drukuj …” na karcie zamówienia', value: r => RKIND[r.kind] || r.kind, cell: r => RKIND[r.kind] || r.kind },
      { key: 'known', label: 'W panelu', sort: true, tip: 'Czy panel OSA już używa tej trasy (tak = podłączona w definicjach)', value: r => (r.known ? 1 : 0), cell: r => (r.known ? 'tak' : 'nie') },
      { key: 'via', label: 'Skąd', sort: true, tip: 'Gdzie była na stronie: link, formularz albo skrypt Selly' },
      { key: 'screens', label: 'Na stronach', tip: 'Strony strażnika, na których ją widziano', value: r => r.screens.length, cell: r => el('span', { class: 'tip', title: r.screens.join('\n') }, r.screens.slice(0, 2).join(', ') + (r.screens.length > 2 ? ' …' : '')) },
      { key: 'lastMs', label: 'Ostatnio', sort: true, num: true, tip: 'Kiedy ostatnio widziana', cell: r => when(r.lastMs) },
    ],
    defaultSort: null, search: { placeholder: 'Szukaj trasy' },
    local: { searchFields: ['route'], match: (r, st) => (!st.filters.kind || r.kind === st.filters.kind) && (!st.filters.known || String(r.known ? 1 : 0) === st.filters.known) },
    filters: [{ key: 'kind', label: 'Rodzaj', tip: 'Tylko trasy danego rodzaju', options: Object.keys(RKIND).map(k => [k, RKIND[k]]) },
      { key: 'known', label: 'W panelu', tip: 'Tylko trasy już używane albo jeszcze niepodłączone', options: [['0', 'niepodłączone'], ['1', 'używane']] }],
    load: async (st, kind) => { const d = await load(kind && kind.manual); return { rows: d.routes, total: d.routes.length }; },
    empty: 'Strażnik nie znalazł jeszcze tras (pierwszy obieg trwa kilka godzin).',
  });
}

async function reset(key) {
  const ok = await confirmDialog({ title: 'Sprawdzić stronę od nowa?', body: 'Wzorzec tej strony zostanie skasowany, a strażnik przy następnym przebiegu zapisze nowy po automatycznej walidacji (tylko diagnostyka).', confirmLabel: 'Sprawdź od nowa' });
  if (!ok) return;
  await api('guard:reset', { key });   // serwer od razu sprawdza tę stronę (raz na minutę); gdy limit — zostaje do przebiegu crona
  S.data = null;
  if (S.lvS) S.lvS.reload();
}

export default {
  id: 'straznik-selly', title: 'Strażnik Selly', routes: ['', 'trasy', 'zapisy'],
  mount(host, params) {
    const part = (params && params.parts && params.parts[0]) || '';
    if (!S.root || !S.root.isConnected) { S.root = host; S.head = el('div'); S.box = el('div'); S.tabs = el('div'); host.replaceChildren(S.tabs, S.head, S.box); }
    S.tabs.replaceChildren(tabs(part));
    if (part === 'trasy') { S.head.replaceChildren(); if (!S.lvR) S.lvR = routesList(); S.box.replaceChildren(S.lvR.node); S.lvR.mount(params && params.query); }
    else if (part === 'zapisy') { S.head.replaceChildren(); if (!S.lvW) S.lvW = readyList(); S.box.replaceChildren(S.lvW.node); S.lvW.mount(params && params.query); }
    else { if (!S.lvS) S.lvS = screensList(); S.box.replaceChildren(S.lvS.node); S.lvS.mount(params && params.query); }
  },
  unmount() { S.seq++; if (S.lvS) S.lvS.stop(); if (S.lvR) S.lvR.stop(); if (S.lvW) S.lvW.stop(); },
};
