// „Ustalanie cen” — automatyczne zmiany cen wg kalendarza (Worker: modules/priceAuto.js). Jeden wydzielony element do osadzenia w kroku 4
// kalkulatora i w oknie zapisu (autoSwitchBlock) + teksty stanów automatu wspólne z listą „Ustalanie cen” (AUTO_STATE).
// Treść z serwera wstawiana przez el() (textContent) — bez innerHTML.

import { el, toggleSwitch } from '../core/ui.js?v=af08858';
import { badge } from './cenyFormat.js?v=af08858';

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
  none: ['—', 'Ceny tego produktu nie były jeszcze zapisane w Selly z kalkulatora — panel nie ma planu okresów do sprawdzenia', 'neutral'],
  off: ['wyłączona', 'Kontrola wyłączona — panel nie sprawdza, czy Selly zmienił ceny w kolejnych okresach', 'neutral'],
  on: ['włączona', 'Panel sprawdza, czy Selly zmienił ceny zgodnie z planem, gdy zacznie się kolejny okres wg kalendarza (panel sam cen nie zmienia)', 'ok'],
  manual: ['wstrzymany: zmiana ręczna w Selly', 'Ktoś zmienił cenę tego produktu bezpośrednio w Selly — panel jej nie nadpisze. Włącz automat ponownie (ceny z Selly zostaną do najbliższej zmiany okresu) albo zapisz ceny z kalkulatora', 'warn'],
  error: ['niezgodne z planem', 'Po początku okresu ceny w Selly są inne niż w planie albo nie udało się ich odczytać — sprawdź „Automatyzacje zmian cen” produktu w Selly; panel sprawdzi ponownie następnej nocy', 'bad'],
  hold: ['nie zaplanowano', 'Zmiany cen okresów nie są zaplanowane w Selly — przyczyna w dzienniku kontroli', 'warn'],
  review: ['do zatwierdzenia', 'Ustawienia (profil) kalkulatora zmieniły się po zapisie cen — plan okresów (i harmonogram w Selly) jest z poprzedniego zapisu. Otwórz produkt i zapisz ceny w Selly, żeby zatwierdzić nowe', 'warn'],
};
/** Przyczyny wstrzymania / błędu (kod z serwera). */
export const AUTO_CODE = {
  manual: 'zmiana ręczna w Selly', write: 'błąd zapisu w Selly', read: 'błąd odczytu z Selly', verify: 'odczyt kontrolny pokazał inne ceny', missing: 'brak produktu w Selly',
  gate: 'tryb sprawdzania zapisu cen (czeka na potwierdzenie administratora)', below: 'cena poniżej minimum bez zatwierdzenia administratora',
  vat: 'stawka VAT w Selly zmieniła się — zapisz ceny ponownie', data: 'uszkodzone zatwierdzone ceny — zapisz ceny ponownie', unverified: 'zapis bez odczytu kontrolnego',
  on: 'włączony', off: 'wyłączony', resume: 'wznowiony',
  selly: 'ceny w Selly inne niż plan okresu', nosched: 'zmiany okresów nie są zaplanowane w Selly',
};
/** Klucz widoku: review ma pierwszeństwo przed „włączony”. */
export const autoKey = a => (!a ? 'none' : a.review && a.state === 'on' ? 'review' : a.state || 'none');

/**
 * „Automatyczne zmiany cen” — zdanie o najbliższej zmianie + przełącznik (osadzane w kroku 4 i w oknie zapisu).
 * st: { on: boolean (stan przełącznika), state: none|off|on|manual|error|hold, code?: string, review?: boolean,
 *       next: { ms, label } | null (najbliższa zmiana okresu wg kalendarza: data 00:00 PL i nazwa okresu), example?: { ms, label },
 *       schedule?: { mode: 'selly' | 'panel', why } (serwer: lib/promoPrices.js schedStatus), sched?: wynik price:schedSave po zapisie }
 * opts: { id = 'cwAuto', onToggle(on) — zmiana przełącznika, disabled?: string (powód — przełącznik wyłączony z tooltipem),
 *         onSkipConflicts?() — „Zapisz bez kolidujących okresów” (sched.blocked: cudze automatyzacje obejmują produkt w części okresów) }
 */
export function autoSwitchBlock(st, opts = {}) {
  const id = opts.id || 'cwAuto', next = st && st.next, ex = (st && st.example) || next;
  const key = autoKey(st);
  // tryb domyślny (2026-12-09): ceny okresów wpisuje panel w dniu startu okresu („Przełączanie cen okresów”); 'selly' = dawne automatyzacje Selly
  const sc = st && st.schedule, res = st && st.sched, panel = !(sc && sc.mode === 'selly');
  const sw = toggleSwitch({ id: id + 'Sw', checked: !!(st && st.on), label: panel ? 'Ustawiaj ceny kolejnych okresów' : 'Sprawdzaj ceny w kolejnych okresach',
    tip: opts.disabled || (panel ? 'Włączone: na początku każdego okresu (np. Przedszczyt → Szczyt) panel sam wpisze do Selly ceny z planu zatwierdzonego przy „Zapisz ceny w Selly” — cenę sklepową i hurt (poziomy 1–3). '
      + 'Wyłączone: ceny w Selly zostają takie, jak zapisane teraz.'
      : 'Włączone: po początku każdego okresu (np. Przedszczyt → Szczyt) panel sprawdza, czy Selly („Automatyzacje zmian cen”) ustawił ceny z planu, i ostrzega przy rozbieżności. '
      + 'Panel sam cen w Selly nie zmienia — zmiany okresów planuje w Selly przy „Zapisz ceny w Selly”.'),
    onChange: on => { if (opts.onToggle) opts.onToggle(on); } });
  if (opts.disabled) sw.input.disabled = true;
  const lead = panel ? (st && st.on
    ? ['Panel sam ustawi w Selly ceny z planu, gdy zacznie się kolejny okres', ex ? ' (np. ' + plDate(ex.ms).replace(/ \d{4}$/, '') + ' → ' + ex.label + ')' : '', '. ',
      next ? ['Najbliższa zmiana: ', el('strong', null, plDate(next.ms) + ' → ' + next.label), '.'] : 'Kalendarz ma cały rok jeden okres — zmian nie będzie.']
    : ['Wyłączone — gdy zacznie się kolejny okres', next ? ' (' + plDate(next.ms) + ' → ' + next.label + ')' : '', ', panel nie zmieni cen w Selly.'])
    : st && st.on
    ? ['Panel sprawdza, czy Selly zmienił ceny zgodnie z planem, gdy zacznie się kolejny okres', ex ? ' (np. ' + plDate(ex.ms).replace(/ \d{4}$/, '') + ' → ' + ex.label + ')' : '', '. ',
      next ? ['Najbliższa zmiana: ', el('strong', null, plDate(next.ms) + ' → ' + next.label), '.'] : 'Kalendarz ma cały rok jeden okres — zmian nie będzie.']
    : ['Kontrola wyłączona — gdy zacznie się kolejny okres', next ? ' (' + plDate(next.ms) + ' → ' + next.label + ')' : '', ', panel nie sprawdzi cen w Selly.'];
  const warn = key === 'manual' || key === 'error' || key === 'hold' || key === 'review'
    ? el('p', { class: 'notice ' + (key === 'error' ? 'error' : 'warn') + ' cw-small', id: id + 'State', title: AUTO_STATE[key][1] },
      el('strong', null, 'Kontrola cen: ' + AUTO_STATE[key][0]), st.code && AUTO_CODE[st.code] && key !== 'manual' ? ' (' + AUTO_CODE[st.code] + ')' : '', ' — ' + AUTO_STATE[key][1] + '.')
    : null;
  // zmiany okresów: harmonogram w „Automatyzacjach zmian cen” Selly (panel sam cen nie zmienia) albo zdanie, czemu jeszcze nie — automat panelu — rzeczowe zdanie dlaczego
  const how = sc && !(panel && !(res && res.error)) ? el('p', { class: 'cw-hint', id: id + 'Sched', title: 'Zmiany cen okresów zakłada w Selly „Zapisz ceny w Selly” jako „Automatyzacje zmian cen” (nazwy „OSA: …”); panel sam cen nie zmienia' },
    res && res.error ? 'Harmonogramu w Selly nie udało się zapisać (' + res.error + ') — ceny kolejnych okresów w Selly nie zmienią się same.'
      : res && res.blocked ? 'Harmonogramu w Selly nie zapisano — część okresów koliduje z Twoimi automatyzacjami (szczegóły poniżej).'
      : res && res.planned !== undefined ? (res.ok ? 'Zmiany cen zaplanowane w Selly („Automatyzacje zmian cen”): ' + res.planned + ' okresów' + (res.skippedPeriods ? ' (pominięto ' + res.skippedPeriods + ' — kolidują z Twoimi automatyzacjami)' : '') + '.'
        : 'Harmonogram w Selly zapisany niepełnie — sprawdź „Automatyzacje zmian cen” w Selly.')
        : sc.mode === 'selly' ? 'Przy zapisie panel zaplanuje zmiany cen okresów w Selly („Automatyzacje zmian cen”).' : sc.why,
    '') : null;
  const hurt = sc && sc.levels === true && !panel ? null : hurtNote(st && st.hurt, { on: !!(st && st.on), id, panel });
  return el('div', { class: 'cw-auto', id }, sw, el('p', { class: 'cw-small', id: id + 'Lead' }, lead), how, hurt, conflictBox(res, id, opts.onSkipConflicts), warn);
}

/** Przyczyny ostatniego przełączenia cen okresu (kod z serwera, modules/priceHurt.js). */
export const HURT_CODE = {
  read: 'nie udało się odczytać produktu z Selly', write: 'błąd zapisu w Selly', verify: 'odczyt kontrolny po zapisie pokazał inne ceny', missing: 'brak produktu w Selly',
  vat: 'stawka VAT produktu w Selly zmieniła się — zapisz ceny z kalkulatora, żeby przeliczyć plan', below: 'cena poniżej minimum bez zatwierdzenia administratora',
  data: 'uszkodzony plan okresów — zapisz ceny z kalkulatora',
};
/**
 * „Przełączanie cen okresów”: ceny kolejnych okresów (sklepowa i hurt, poziomy 1–3) wpisuje panel (Worker: modules/priceHurt.js) o północy początku okresu.
 * h: { active, why, state: none|off|ok|wait|error|hold, code, month, monthLabel?, ms, nextMs, nextLabel? } (price:get / price:save → hurt) albo null.
 * opts: { on (przełącznik zmian cen wg kalendarza produktu), id, panel (false = cenę sklepową prowadzą jeszcze automatyzacje Selly — tylko hurt) }.
 */
export function hurtNote(h, opts = {}) {
  if (!h) return null;
  const id = (opts.id || 'cwAuto') + 'Hurt', panel = opts.panel !== false;
  const name = panel ? 'Przełączanie cen okresów' : 'Hurt (poziomy 1–3)', what = panel ? 'ceny' : 'poziomy hurtowe';
  const TIP = (panel ? 'Ceny z planu okresu (cenę sklepową i hurt, poziomy 1–3) wpisuje do Selly panel' : 'Selly („Automatyzacje zmian cen”) zmienia tylko cenę sklepową. Ceny hurtowe (poziomy 1–3) z planu okresu wpisuje do Selly panel')
    + ' — o północy dnia, w którym zaczyna się okres (zwykle w ciągu kilkunastu minut, przy wielu produktach do kilku godzin). Nie trzeba niczego zapisywać ponownie.';
  if (!h.active) return el('p', { class: 'cw-hint', id, title: h.why || TIP }, el('span', { class: 'tip' }, name), ': ' + String(h.why || '').replace(/^Panel /, 'panel '));
  if (opts.on === false) return el('p', { class: 'cw-hint', id, title: TIP }, el('span', { class: 'tip' }, name), ' — zmiana cen wg kalendarza jest wyłączona dla tego produktu, więc panel nie zmieni ' + (panel ? 'cen' : 'poziomów hurtowych') + ' w kolejnych okresach.');
  const next = h.nextMs ? ['najbliższe: ', el('strong', null, plDate(h.nextMs) + (h.nextLabel ? ' → ' + h.nextLabel : '')), '.'] : 'kalendarz ma cały rok jeden okres — zmian nie będzie.';
  const when = h.ms ? ' (' + plDate(h.ms) + ')' : '';
  const status = h.state === 'wait' ? badge('czeka: ' + (HURT_CODE[h.code] || h.code || 'ponowienie'), 'warn', 'Panel ponowi przełączenie za ok. 2 godziny (przez 3 dni od początku okresu).', id + 'St')
    : h.state === 'error' ? badge('błąd: ' + (HURT_CODE[h.code] || h.code || 'nieznany'), 'error', 'Przez 3 dni nie udało się przełączyć — panel spróbuje na początku następnego okresu (wysłano e-mail). Możesz też zapisać ceny z kalkulatora.', id + 'St')
    : h.state === 'hold' ? badge('wstrzymane: ' + (HURT_CODE[h.code] || h.code || ''), 'warn', 'Panel nie zmienił ' + (panel ? 'cen' : 'poziomów') + ' w tym okresie — przyczyna obok.', id + 'St')
    : h.state === 'ok' && h.month ? badge('ok: ' + (h.monthLabel || h.month), '', 'W Selly są ' + what + ' z planu tego okresu' + when + '.', id + 'St') : null;
  return el('p', { class: 'cw-hint', id, title: TIP }, el('span', { class: 'tip' }, name), panel ? ': panel sam wpisuje ceny na początku każdego okresu — ' : ' przełącza panel automatycznie na początku każdego okresu — ', next, status ? [' Ostatnie przełączenie: ', status] : null);
}

/**
 * Kolizje harmonogramu z cudzymi automatyzacjami (price:schedSave → conflicts: [{ name, from, to, plan, why }]): ostrzeżenie z nazwą i datami
 * automatyzacji właściciela; przy blocked — przycisk zapisu bez kolidujących okresów. Nazwy z Selly przez el() (textContent).
 */
export function conflictBox(res, id, onSkip) {
  const conf = res && Array.isArray(res.conflicts) ? res.conflicts : [];
  if (!conf.length) return null;
  const rows = [...new Map(conf.map(x => [x.name + '|' + x.from + '|' + x.plan, x])).values()].slice(0, 12);
  return el('div', { class: 'notice warn cw-small', id: id + 'Conf', role: 'status' },
    el('strong', null, res.blocked ? 'Te okresy kolidują z Twoimi automatyzacjami w Selly:' : 'Pominięte okresy (kolidują z Twoimi automatyzacjami w Selly):'),
    el('ul', null, rows.map(x => el('li', { title: x.why }, '„' + x.name + '” (' + x.from + ' → ' + x.to + ') — okres „' + String(x.plan || '').replace(/^OSA: /, '') + '”'))),
    el('div', null, 'W tych okresach Selly zsumowałoby obie zmiany ceny, więc panel ich nie zapisze. Twoich automatyzacji panel nie zmienia.'),
    res.blocked && onSkip ? el('button', { type: 'button', class: 'secondary', id: id + 'Skip', write: 'produkty', onclick: onSkip,
      title: 'Zapisuje w Selly pozostałe okresy; w kolidujących cenę ustala Twoja automatyzacja (panel jej nie zmienia ani tam nie sprawdza cen)' }, 'Zapisz bez kolidujących okresów') : null);
}
