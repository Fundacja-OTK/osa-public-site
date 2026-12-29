// Stan orszaku w cyklu odnowienia licencji (widok „Orszaki wg województw”) — czysta funkcja nad odpowiedzią „orszaki”.
// Liczona w przeglądarce, bo zależy od „dziś” (nie może siedzieć w cache serwera). Bez DOM, bez sieci — testy: tests/unit/licCycle.test.js.
//
// Reguła (rok licencji Y = sezon od 1 lipca Y−1 do 30 czerwca Y, dziś T, próg N dni):
//   d(y) = najwcześniejszy liczony zakup licencji roku y (pakiet startowy liczy się jak licencja, data z packs[].d);
//   termin porównujemy jako „dzień sezonu” (dni od 1 lipca), więc zakup 12.11 rok po roku = 0 dni różnicy.
//   Ma Y:  bez wcześniejszych lat → nowy; brak Y−1, jest starsza → odzyskany; dzień(Y) − dzień(Y−1) > N → pozno; inaczej → odnowil.
//   Brak Y: ma Y−1 i dzień(T) ≤ dzień(Y−1) + N → czeka; ma Y−1, po terminie → zagrozony; ostatnia Y−2 → utracony1; starsza → utracony2.
// Wiersze z tym samym trwałym kluczem orszaku `ok` (kilka kont jednego orszaku) dają jeden wspólny stan.

export const CYCLE_KEYS = ['odnowil', 'pozno', 'czeka', 'zagrozony', 'utracony1', 'utracony2', 'odzyskany', 'nowy'];
export const LATE_DAYS_DEFAULT = 14;
export const LATE_DAYS_MAX = 180;

const DAY = 86400000;
const dayNo = iso => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY : NaN;
};
/** Dzień sezonu licencji roku y: 0 = 1 lipca roku y−1. */
export const seasonDay = (iso, y) => dayNo(iso) - dayNo((y - 1) + '-07-01');
/** Próg z ustawień → liczba całkowita 0…LATE_DAYS_MAX (zły wpis = domyślny). */
export const cleanLateDays = v => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(LATE_DAYS_MAX, Math.round(n)) : LATE_DAYS_DEFAULT;
};

/** Najwcześniejsze daty zakupu wg roku licencji (Map y → 'YYYY-MM-DD') z wierszy jednego orszaka. */
function firstDates(rows) {
  const out = new Map();
  const put = (y, d) => { if (y && d && !(out.get(y) <= d)) out.set(y, d); };
  for (const e of rows) {
    for (const lo of e.licOrders || []) if (!lo.x) put(lo.y, String(lo.d || '').slice(0, 10));
    for (const p of e.packs || []) put(p.y, String(p.d || '').slice(0, 10));
    // Rok w lic bez szczegółów zakupu (starsze dane) — wiadomo, że jest, nie wiadomo kiedy
    for (const y of e.lic || []) if (!out.has(y)) out.set(y, '');
  }
  return out;
}

/**
 * Stan jednego orszaka. dates: Map y → data ('' = rok jest, data nieznana). Wynik: null (brak licencji przed / w roku Y)
 * albo { key, y, prev, last, late, dY, dPrev } — late: o ile dni później niż rok temu (pozno) / po terminie (zagrozony).
 */
export function cycleOf(dates, Y, todayIso, lateDays) {
  const N = cleanLateDays(lateDays);
  const ys = [...dates.keys()].filter(y => y <= Y).sort((a, b) => a - b);
  if (!ys.length) return null;
  const has = y => dates.has(y), dY = dates.get(Y), dPrev = dates.get(Y - 1);
  const older = ys.filter(y => y < Y);
  const base = { y: Y, dY: dY || '', dPrev: dPrev || '' };
  if (has(Y)) {
    if (!older.length) return Object.assign(base, { key: 'nowy' });
    if (!has(Y - 1)) return Object.assign(base, { key: 'odzyskany', last: older[older.length - 1] });
    const late = dY && dPrev ? seasonDay(dY, Y) - seasonDay(dPrev, Y - 1) : 0;
    return Object.assign(base, { key: late > N ? 'pozno' : 'odnowil', late });
  }
  const last = older[older.length - 1];
  if (last === Y - 1) {
    const due = dPrev ? seasonDay(dPrev, Y - 1) + N : Infinity;
    const late = seasonDay(todayIso, Y) - due;
    return Object.assign(base, late > 0 ? { key: 'zagrozony', late } : { key: 'czeka', left: Number.isFinite(late) ? -late : null });
  }
  return Object.assign(base, { key: last === Y - 2 ? 'utracony1' : 'utracony2', last });
}

/**
 * Stany dla listy orszaków. rows: wpisy z „orszaki” (lic, licOrders, packs, ok). Wynik:
 *   of: Map wiersz → stan (null — bez stanu), counts: { klucz: liczba orszaków (grup ok, nie kont) }, groups: liczba orszaków ze stanem.
 */
export function licCycle(rows, Y, todayIso, lateDays) {
  const byOk = new Map(), solo = [];
  for (const e of rows || []) {
    if (!e || !((e.lic && e.lic.length) || (e.licOrders && e.licOrders.length))) continue;
    if (e.ok) { if (!byOk.has(e.ok)) byOk.set(e.ok, []); byOk.get(e.ok).push(e); } else solo.push([e]);
  }
  const of = new Map(), counts = Object.fromEntries(CYCLE_KEYS.map(k => [k, 0]));
  let groups = 0;
  for (const g of [...byOk.values(), ...solo]) {
    let st = cycleOf(firstDates(g), Y, todayIso, lateDays);
    // przedłużył zamówieniem policzonym w innym orszaku (via z shared/licences.js) — nie jest „spóźniony” ani „nie ma go”, a licencja roku liczy się tam
    if (st && !st.dY && ['czeka', 'zagrozony', 'utracony1', 'utracony2'].includes(st.key) && g.some(e => e.via && e.via[Y])) st = null;
    for (const e of g) of.set(e, st);
    if (!st) continue;
    counts[st.key]++;
    groups++;
  }
  return { of, counts, groups };
}
