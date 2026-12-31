// Automat cen okresów — JEDEN słownik tekstów (lista „Ustalanie cen”, nagłówek karty produktu, kalkulator). Bez DOM i bez zapytań (test: tests/rel/priceAutoState.test.js).
// Zdania mówią, co automat naprawdę robi w trybie produktu:
//   mode 'panel' (domyślny) — ceny okresów wpisuje panel (Worker: modules/priceHurt.js), src 'switch';
//   mode 'selly'            — cenę sklepową zmieniają „Automatyzacje zmian cen” Selly, panel tylko sprawdza (modules/priceAuto.js), src 'check'.

/** Ponowienia przełączenia — te same liczby co Worker (HURT_RETRY_STEPS, HURT_MAX_TRIES, HURT_VERIFY_MAX, HURT_WINDOW_MS); zgodności pilnuje test. */
export const RETRY = { stepsMin: [10, 10, 15, 30, 60], maxTries: 30, verifyMax: 3, windowH: 36 };
const RETRY_TEXT = 'Panel ponawia sam: najpierw co ' + RETRY.stepsMin[0] + '–' + RETRY.stepsMin[3] + ' minut, potem co godzinę (najwyżej ' + RETRY.maxTries + ' prób, do ' + RETRY.windowH + ' godzin od początku okresu)';
const RETRY_VERIFY = 'Selly przyjęło zapis, ale pokazuje inne ceny. Panel ponawia co godzinę, najwyżej ' + RETRY.verifyMax + ' próby';
const BY_HAND = '„Przełącz teraz” w kalkulatorze pokaże różnice i wpisze ceny okresu';

/** Przyczyny przełączenia cen okresu przez panel (kody z serwera, modules/priceHurt.js REASON). */
export const HURT_CODE = {
  read: 'nie udało się odczytać produktu z Selly', write: 'błąd zapisu w Selly', verify: 'odczyt kontrolny po zapisie pokazał inne ceny', missing: 'brak produktu w Selly',
  reject: 'Selly odrzuciło zapis cen', shape: 'Selly zwróciło dane produktu o innej budowie (zmiana API) — nic nie zapisano',
  vat: 'stawka VAT produktu w Selly zmieniła się — zapisz ceny z kalkulatora, żeby przeliczyć plan', below: 'cena poniżej minimum bez zatwierdzenia administratora',
  data: 'uszkodzony plan okresów — zapisz ceny z kalkulatora', manual: 'cena zmieniona ręcznie w Selly — panel jej nie nadpisał (użyj „Przełącz teraz”, żeby zdecydować)',
  queue: 'okres już się zaczął, panel jeszcze nie wpisał cen',
};
/** Przyczyny kontroli cen (modules/priceAuto.js) i wpisów dziennika. */
export const AUTO_CODE = {
  manual: 'zmiana ręczna w Selly', write: 'błąd zapisu w Selly', read: 'błąd odczytu z Selly', verify: 'odczyt kontrolny pokazał inne ceny', missing: 'brak produktu w Selly',
  gate: 'tryb sprawdzania zapisu cen (czeka na potwierdzenie administratora)', below: 'cena poniżej minimum bez zatwierdzenia administratora',
  vat: 'stawka VAT w Selly zmieniła się — zapisz ceny ponownie', data: 'uszkodzone zatwierdzone ceny — zapisz ceny ponownie', unverified: 'zapis bez odczytu kontrolnego',
  on: 'włączony', off: 'wyłączony', resume: 'wznowiony',
  selly: 'ceny w Selly inne niż plan okresu', nosched: 'zmiany okresów nie są zaplanowane w Selly',
  kanarek: 'próba na produkcie testowym przed resztą', reczne: 'przycisk „Przełącz teraz”',
};
/** Opis kodu wpisu dziennika: wyniki 'hurt-…' (przełączenie przez panel) mają własne przyczyny. */
export const logReason = r => (!r || !r.code ? '' : (/^hurt-/.test(String(r.result)) && HURT_CODE[r.code]) || AUTO_CODE[r.code] || '');

/** Przełączanie nie działa dla CAŁEGO sklepu (pole `blocked`): produkt jest włączony, ale jego ceny się nie zmienią. */
export const BLOCKED = {
  gate: ['czeka na potwierdzenie zapisu', 'Panel nie przełącza jeszcze cen okresów: administrator musi potwierdzić format cen poziomów w Selly (Więcej ▾ → Ustawienia cennika)', 'warn'],
  off: ['przełączanie wyłączone', 'Administrator wyłączył przełączanie cen okresów w całym sklepie (Więcej ▾ → Ustawienia cennika) — ceny w Selly zostaną takie, jak zapisane', 'warn'],
  paused: ['przełączanie wstrzymane', 'Przełączanie cen jest wstrzymane w całym sklepie: próba na produkcie testowym się nie powiodła. Administrator wznawia je w Ustawieniach cennika („Wznów przełączanie”)', 'bad'],
  shape: ['przełączanie wstrzymane', 'Przełączanie cen jest wstrzymane w całym sklepie: Selly zwróciło dane produktu o innej budowie niż znana, więc panel nic nie zapisuje. Administrator sprawdza Strażnika Selly i wznawia w Ustawieniach cennika', 'bad'],
};

/** Stany niezależne od trybu + domyślne brzmienie pozostałych: klucz → [etykieta, wyjaśnienie, ton plakietki]. Do widoku używaj autoText(a). */
export const AUTO_STATE = {
  none: ['—', 'Ceny tego produktu nie były jeszcze zapisane w Selly z kalkulatora — automat nie ma planu okresów', 'neutral'],
  off: ['wyłączony', 'Automat tego produktu jest wyłączony — gdy zacznie się kolejny okres, ceny w Selly nie zmienią się same', 'neutral'],
  on: ['włączony', 'Panel sam wpisze do Selly ceny kolejnego okresu (cenę sklepową i hurt) w dniu jego rozpoczęcia, z planu zatwierdzonego przy „Zapisz ceny w Selly”', 'ok'],
  manual: ['wstrzymany: zmiana ręczna w Selly', 'Ktoś zmienił cenę tego produktu poza kalkulatorem, więc panel jej nie nadpisał — ceny bieżącego okresu nie są wpisane. ' + BY_HAND + '; możesz też zapisać ceny ponownie', 'warn'],
  error: ['błąd przełączenia', 'Panel nie wpisał cen bieżącego okresu i przestał ponawiać — w Selly mogą być ceny poprzedniego okresu. ' + BY_HAND + '. Sam spróbuje dopiero na początku następnego okresu', 'bad'],
  hold: ['wstrzymany', 'Panel nie wpisał cen bieżącego okresu, bo wymagają decyzji. Otwórz produkt w kalkulatorze i zapisz ceny w Selly', 'warn'],
  wait: ['ponawia przełączenie', RETRY_TEXT + '. Do tego czasu w Selly mogą być ceny poprzedniego okresu', 'warn'],
  review: ['do zatwierdzenia', 'Ustawienia (profil) kalkulatora zmieniły się po zapisie cen — plan okresów jest z poprzedniego zapisu. Otwórz produkt i zapisz ceny w Selly, żeby zatwierdzić nowe', 'warn'],
  blocked: ['przełączanie nie działa', 'Przełączanie cen okresów nie działa teraz w całym sklepie — ceny w Selly się nie zmienią', 'warn'],
};
const QUEUE = ['w kolejce do przełączenia', 'Nowy okres już się zaczął, a panel nie wpisał jeszcze cen tego produktu. Robi to porcjami co 10 minut, przy wielu produktach trwa to do kilku godzin', 'warn'];
const CHECK = {
  manual: ['wstrzymany: zmiana ręczna w Selly', 'Ktoś zmienił cenę tego produktu bezpośrednio w Selly — panel jej nie nadpisze. Włącz automat ponownie (ceny z Selly zostaną do najbliższej zmiany okresu) albo zapisz ceny z kalkulatora', 'warn'],
  error: ['niezgodne z planem', 'Po początku okresu ceny w Selly są inne niż w planie albo nie udało się ich odczytać — sprawdź „Automatyzacje zmian cen” produktu w Selly; panel sprawdzi ponownie następnej nocy', 'bad'],
  hold: ['nie zaplanowano', 'Kontrola cen okresu nie jest możliwa — zapisz ceny z kalkulatora ponownie', 'warn'],
};
const ON_SELLY = ['włączony', 'Cenę sklepową kolejnego okresu zmieniają „Automatyzacje zmian cen” w Selly, a panel sprawdza po początku okresu, czy to zrobiły', 'ok'];

/** Klucz widoku: problem produktu → blokada całego sklepu → „do zatwierdzenia” → włączony. */
export const autoKey = a => {
  if (!a || !a.state) return 'none';
  if (a.blocked && (a.state === 'on' || a.state === 'wait')) return 'blocked';
  return a.review && a.state === 'on' ? 'review' : AUTO_STATE[a.state] ? a.state : 'none';
};
/** Stan automatu (pole `auto` z price:list / price:get) → [etykieta, wyjaśnienie z przyczyną, ton]. Odpowiedź starszego serwera (bez mode / src) = tryb domyślny. */
export function autoText(a) {
  const k = autoKey(a), code = (a && a.code) || '', src = a && a.src === 'check' ? 'check' : 'switch';
  if (k === 'blocked') return BLOCKED[a.blocked] || AUTO_STATE.blocked;
  if (k === 'on') return a.mode === 'selly' ? ON_SELLY : AUTO_STATE.on;
  if (k === 'wait') return code === 'queue' ? QUEUE : withWhy(code === 'verify' ? [AUTO_STATE.wait[0], RETRY_VERIFY, 'warn'] : AUTO_STATE.wait, HURT_CODE[code]);
  if (src === 'check' && CHECK[k]) return withWhy(CHECK[k], k === 'manual' ? '' : AUTO_CODE[code]);
  if (['error', 'hold'].includes(k)) return withWhy(AUTO_STATE[k], HURT_CODE[code]);
  return AUTO_STATE[k];
}
const withWhy = (t, why) => (why ? [t[0], 'Przyczyna: ' + why + '. ' + t[1], t[2]] : t);
/** Krótka przyczyna do pokazania obok plakietki ('' = plakietka mówi wszystko). */
export function autoWhy(a) {
  const k = autoKey(a);
  if (!['error', 'hold', 'wait'].includes(k) || !a.code || a.code === 'queue') return '';
  return (a.src === 'check' ? AUTO_CODE[a.code] : HURT_CODE[a.code]) || '';
}
const STATE_WORD = { manual: 'zmiana ręczna w Selly', error: 'błąd', hold: 'wstrzymane', wait: 'panel ponawia' };
/** Zdania alertu nad listą: counts + reasons ([{ state, code, src, n }]) z price:autoLog. */
export function alertParts(d) {
  const c = (d && d.counts) || {}, rs = Array.isArray(d && d.reasons) ? d.reasons : [], out = [];
  for (const k of ['error', 'manual', 'hold', 'wait']) {
    if (!c[k]) continue;
    const why = rs.filter(r => r.state === k && k !== 'manual').map(r => [(r.src === 'check' ? AUTO_CODE[r.code] : HURT_CODE[r.code]) || '', Number(r.n) || 0]).filter(x => x[0]);
    out.push(c[k] + ' — ' + STATE_WORD[k] + (why.length ? ' (' + why.map(([t, n]) => t + (why.length > 1 ? ': ' + n : '')).join('; ') + ')' : ''));
  }
  if (c.review) out.push(c.review + ' — do zatwierdzenia (zmieniono ustawienia kalkulatora)');
  return out;
}
/** Plakietka ostatniego przełączenia w kalkulatorze (hurtNote): h.state wait / error / hold → wyjaśnienie. */
export const hurtTip = (h, what = 'cen') => (h.state === 'wait' ? (h.code === 'verify' ? RETRY_VERIFY : RETRY_TEXT) + '.'
  : h.state === 'error' ? 'Panel przestał ponawiać (wysłano e-mail) i sam spróbuje dopiero na początku następnego okresu. Użyj „Przełącz teraz” albo zapisz ceny z kalkulatora.'
    : 'Panel nie zmienił ' + what + ' w tym okresie — przyczyna obok.');
