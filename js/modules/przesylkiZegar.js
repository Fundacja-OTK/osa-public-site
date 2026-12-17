// Przesyłki — zegar odbioru kuriera: czysta logika bez DOM (testy: tests/unit/shipPickup.test.js).
// Godziny odbioru (D1 shipping_pickup, wspólne dla wszystkich): { <przewoźnik>: { time:'HH:MM', days:[1–7] } }, dni: 1 = poniedziałek … 7 = niedziela.
// Czas liczy PRZEGLĄDARKA wg zegara Europe/Warsaw (Worker działa w UTC). Różnicę liczymy w minutach „na ścianie zegara” — przy zmianie czasu
// (2 noce w roku) może się mylić o godzinę, dlatego pasek jest orientacyjny (podpowiedź w interfejsie).

export const DAY_NAMES = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
export const DAY_ACC = ['poniedziałek', 'wtorek', 'środę', 'czwartek', 'piątek', 'sobotę', 'niedzielę'];   // „w …”
export const DAY_SHORT = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];
export const WARN_MIN = 60, ALARM_MIN = 20;   // ostrzeżenie < 60 min, alarm < 20 min

const FMT = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : null;
const WD = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** Dzień tygodnia (1–7) i minuty od północy w Europe/Warsaw dla chwili ms. */
export function warsawNow(ms) {
  const p = {};
  for (const x of FMT.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { dow: WD[p.weekday], min: (+p.hour) * 60 + (+p.minute) };
}
const toMin = t => (+t.slice(0, 2)) * 60 + (+t.slice(3, 5));

/**
 * Najbliższy odbiór: cfg = { time, days }. Zwraca { left (minuty do odbioru), time, dow, dayOff (0 = dziś, 1 = jutro …), missed (dziś był, już po godzinie) }
 * albo null (brak ustawień). Odliczanie przechodzi przez północ i weekend (dni bez odbioru są pomijane).
 */
export function nextPickup(cfg, ms) {
  if (!cfg || !/^([01]\d|2[0-3]):[0-5]\d$/.test(cfg.time || '') || !Array.isArray(cfg.days) || !cfg.days.length) return null;
  const now = warsawNow(ms), at = toMin(cfg.time);
  const missed = cfg.days.includes(now.dow) && at <= now.min;
  for (let off = 0; off <= 7; off++) {
    const dow = ((now.dow - 1 + off) % 7) + 1;
    if (!cfg.days.includes(dow)) continue;
    if (off === 0 && at <= now.min) continue;
    return { left: off * 1440 + at - now.min, time: cfg.time, dow, dayOff: off, missed };
  }
  return null;
}

/** „1 h 20 min”, „35 min”, „1 d 2 h” (od doby wzwyż). */
export function fmtLeft(min) {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return m + ' min';
  if (m < 1440) return Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return d + ' d' + (h ? ' ' + h + ' h' : '');
}
/** „jutro 14:00”, „w poniedziałek 14:00” (kolejny odbiór po czasie). */
export const whenText = n => (n.dayOff === 0 ? 'dziś' : n.dayOff === 1 ? 'jutro' : (n.dow === 2 ? 'we ' : 'w ') + DAY_ACC[n.dow - 1]) + ' ' + n.time;

/** Liczba paczek: 1 paczka / 2 paczki / 5 paczek. */
export const paczek = n => n + (n === 1 ? ' paczka' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? ' paczki' : ' paczek');

/**
 * Pasek nad kolejką: { text, level:'' | 'warn' | 'alarm' | 'late' } albo null (przewoźnik bez zegara).
 * waiting = zamówienia bez etykiety w kolejce tego przewoźnika.
 */
export function pickupBar(name, cfg, ms, waiting) {
  const n = nextPickup(cfg, ms);
  if (!n) return null;
  const w = Number(waiting) > 0 ? ' · ' + paczek(Number(waiting)) + ' bez etykiety' : '';
  if (n.missed && n.dayOff > 0 && n.left > 0) {
    // dziś odbiór już był — pokazujemy to tylko do końca dnia, a odliczanie do następnego dalej działa
    return { text: 'Odbiór ' + name + ' minął — kolejny ' + whenText(n) + w, level: 'late', left: n.left };
  }
  const level = n.left < ALARM_MIN ? 'alarm' : n.left < WARN_MIN ? 'warn' : '';
  return { text: name + ' odbiera ' + (n.dayOff === 0 ? 'za ' + fmtLeft(n.left) : whenText(n) + ' (za ' + fmtLeft(n.left) + ')') + w, level, left: n.left };
}

/** Klucze przewoźników: najpierw ci z zegarem wg najbliższego odbioru, potem reszta w dotychczasowej kolejności. */
export function sortByPickup(keys, pickup, ms) {
  const left = k => { const n = nextPickup(pickup && pickup[k], ms); return n ? n.left : null; };
  const withT = keys.map((k, i) => ({ k, i, l: left(k) }));
  if (!withT.some(x => x.l != null)) return keys.slice();
  return withT.sort((a, b) => (a.l == null) - (b.l == null) || (a.l != null ? a.l - b.l : 0) || a.i - b.i).map(x => x.k);
}

/** Dzień kalendarzowy RRRR-MM-DD w Europe/Warsaw (domyślna data protokołu — „dziś” wg zegara sklepu, nie UTC). */
export const warsawDate = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
