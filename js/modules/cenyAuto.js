// „Ustalanie cen” — automatyczne zmiany cen wg kalendarza (Worker: modules/priceAuto.js). Jeden wydzielony element do osadzenia w kroku 4
// kalkulatora i w oknie zapisu (autoSwitchBlock) + teksty stanów automatu wspólne z listą „Ustalanie cen” (AUTO_STATE).
// Treść z serwera wstawiana przez el() (textContent) — bez innerHTML.

import { el, toggleSwitch } from '../core/ui.js?v=aa6912c';

const PL_MONTHS = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
/** Data w czasie polskim słownie: „1 marca 2027”. */
export function plDate(ms) {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Warsaw', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    return Number(p.day) + ' ' + PL_MONTHS[Number(p.month) - 1] + ' ' + p.year;
  } catch (e) { return new Date(ms).toISOString().slice(0, 10); }
}

/** Stan automatu (pole `auto` z price:get stored / price:list) → [etykieta, wyjaśnienie, ton plakietki]. */
export const AUTO_STATE = {
  none: ['—', 'Ceny tego produktu nie były jeszcze zapisane w Selly z kalkulatora — automat nie ma zatwierdzonych cen', 'neutral'],
  off: ['wyłączony', 'Automat wyłączony — ceny w Selly zmieniasz sam (zapisem z kalkulatora)', 'neutral'],
  on: ['włączony', 'Panel sam zmieni ceny w Selly po północy, gdy zacznie się kolejny okres wg kalendarza', 'ok'],
  manual: ['wstrzymany: zmiana ręczna w Selly', 'Ktoś zmienił cenę tego produktu bezpośrednio w Selly — panel jej nie nadpisze. Włącz automat ponownie (ceny z Selly zostaną do najbliższej zmiany okresu) albo zapisz ceny z kalkulatora', 'warn'],
  error: ['błąd — ponowi jutro', 'Ostatni zapis cen do Selly się nie udał — panel spróbuje ponownie następnej nocy (szczegóły w dzienniku automatu)', 'bad'],
  hold: ['wstrzymany', 'Automat czeka na decyzję — przyczyna w dzienniku automatu', 'warn'],
  review: ['do zatwierdzenia', 'Ustawienia (profil) kalkulatora zmieniły się po zapisie cen — automat dalej używa ostatnio zatwierdzonych cen. Otwórz produkt i zapisz ceny w Selly, żeby zatwierdzić nowe', 'warn'],
};
/** Przyczyny wstrzymania / błędu (kod z serwera). */
export const AUTO_CODE = {
  manual: 'zmiana ręczna w Selly', write: 'błąd zapisu w Selly', read: 'błąd odczytu z Selly', verify: 'odczyt kontrolny pokazał inne ceny', missing: 'brak produktu w Selly',
  gate: 'tryb sprawdzania zapisu cen (czeka na potwierdzenie administratora)', below: 'cena poniżej minimum bez zatwierdzenia administratora',
  vat: 'stawka VAT w Selly zmieniła się — zapisz ceny ponownie', data: 'uszkodzone zatwierdzone ceny — zapisz ceny ponownie', unverified: 'zapis bez odczytu kontrolnego',
  on: 'włączony', off: 'wyłączony', resume: 'wznowiony',
  selly: 'harmonogram w Selly nie zmienił cen na czas — panel zapisał je sam',
};
/** Klucz widoku: review ma pierwszeństwo przed „włączony”. */
export const autoKey = a => (!a ? 'none' : a.review && a.state === 'on' ? 'review' : a.state || 'none');

/**
 * „Automatyczne zmiany cen” — zdanie o najbliższej zmianie + przełącznik (osadzane w kroku 4 i w oknie zapisu).
 * st: { on: boolean (stan przełącznika), state: none|off|on|manual|error|hold, code?: string, review?: boolean,
 *       next: { ms, label } | null (najbliższa zmiana okresu wg kalendarza: data 00:00 PL i nazwa okresu), example?: { ms, label },
 *       schedule?: { mode: 'selly' | 'panel', why } (serwer: lib/promoPrices.js schedStatus), sched?: wynik price:schedSave po zapisie }
 * opts: { id = 'cwAuto', onToggle(on) — zmiana przełącznika, disabled?: string (powód — przełącznik wyłączony z tooltipem) }
 */
export function autoSwitchBlock(st, opts = {}) {
  const id = opts.id || 'cwAuto', next = st && st.next, ex = (st && st.example) || next;
  const key = autoKey(st);
  const sw = toggleSwitch({ id: id + 'Sw', checked: !!(st && st.on), label: 'Automatycznie zmieniaj ceny wg kalendarza',
    tip: opts.disabled || 'Włączone: po północy pierwszego dnia nowego okresu (np. Przedszczyt → Szczyt) panel sam wpisze do Selly ceny tego okresu z tej kalkulacji. '
      + 'Przed zapisem sprawdza ceny w Selly — jeśli ktoś zmienił je ręcznie, niczego nie nadpisze i pokaże ostrzeżenie. Wyłączone: ceny w Selly zmieniasz sam.',
    onChange: on => { if (opts.onToggle) opts.onToggle(on); } });
  if (opts.disabled) sw.input.disabled = true;
  const lead = st && st.on
    ? ['Panel sam zmieni ceny w Selly, gdy zacznie się kolejny okres', ex ? ' (np. ' + plDate(ex.ms).replace(/ \d{4}$/, '') + ' → ' + ex.label + ')' : '', '. ',
      next ? ['Najbliższa zmiana: ', el('strong', null, plDate(next.ms) + ' → ' + next.label), '.'] : 'Kalendarz ma cały rok jeden okres — zmian nie będzie.']
    : ['Automat wyłączony — gdy zacznie się kolejny okres', next ? ' (' + plDate(next.ms) + ' → ' + next.label + ')' : '', ', ceny w Selly zmienisz sam.'];
  const warn = key === 'manual' || key === 'error' || key === 'hold' || key === 'review'
    ? el('p', { class: 'notice ' + (key === 'error' ? 'error' : 'warn') + ' cw-small', id: id + 'State', title: AUTO_STATE[key][1] },
      el('strong', null, 'Automat: ' + AUTO_STATE[key][0]), st.code && AUTO_CODE[st.code] && key !== 'manual' ? ' (' + AUTO_CODE[st.code] + ')' : '', ' — ' + AUTO_STATE[key][1] + '.')
    : null;
  // kto przełącza ceny: harmonogram w „Automatyzacjach zmian cen” Selly albo (do czasu sprawdzenia formularza) nocny automat panelu — rzeczowe zdanie dlaczego
  const sc = st && st.schedule, res = st && st.sched;
  const how = st && st.on && sc ? el('p', { class: 'cw-hint', id: id + 'Sched', title: 'Selly ma ekran „Automatyzacje zmian cen” — panel może zaplanować w nim zmiany cen na kolejne okresy (nazwy „OSA: …”), a nocny automat panelu tylko je sprawdza' },
    res && res.error ? 'Harmonogramu w Selly nie udało się zapisać (' + res.error + ') — ceny przełączy nocny automat panelu.'
      : res && res.planned !== undefined ? (res.ok ? 'Zmiany cen zaplanowane w Selly („Automatyzacje zmian cen”): ' + res.planned + ' — panel po północy sprawdzi, czy Selly je wykonał.' : 'Harmonogram w Selly zapisany niepełnie — ceny przełączy nocny automat panelu.')
        : sc.mode === 'selly' ? 'Zmiany cen zostaną zaplanowane w Selly („Automatyzacje zmian cen”); nocny automat panelu je sprawdza i w razie potrzeby poprawia.' : sc.why) : null;
  return el('div', { class: 'cw-auto', id }, sw, el('p', { class: 'cw-small', id: id + 'Lead' }, lead), how, warn);
}
