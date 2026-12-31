// Stan orszaku w cyklu odnowienia licencji (widok „Orszaki wg województw”) — czysta funkcja nad odpowiedzią „orszaki”.
// Liczona w przeglądarce, bo zależy od „dziś” (nie może siedzieć w cache serwera). Bez DOM, bez sieci — testy: tests/unit/licCycle.test.js.
//
// Reguła (rok licencji Y = sezon od 1 lipca Y−1 do 30 czerwca Y, dziś T, próg N dni):
//   d(y) = najwcześniejszy liczony zakup licencji roku y (pakiet startowy liczy się jak licencja, data z packs[].d);
//   termin porównujemy jako „dzień sezonu” (dni od 1 lipca), więc zakup 12.11 rok po roku = 0 dni różnicy.
//   Ma Y:  bez wcześniejszych lat → nowy; brak Y−1, jest starsza → odzyskany; dzień(Y) − dzień(Y−1) > N → pozno; inaczej → odnowil.
//   Brak Y: ma Y−1 i dzień(T) ≤ dzień(Y−1) + N → czeka; ma Y−1, po terminie → zagrozony; ostatnia Y−2 → utracony1; starsza → utracony2.
// Orszak = trwały klucz `ok` z raportu przedłużeń (licIdentity), NIE konto: kilka kont jednego orszaku to jeden stan, a konto, z którego kupiono
// licencje dla kilku orszaków (koordynator), to kilka orszaków — każdy z własnym stanem (orszakGroups).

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
 * Wiersze „orszaki” (konta) → orszaki, jak w Przedłużeniach: Map klucz → [{ e, lic, licOrders, packs }] (części kont należące do orszaku).
 * Zakup trafia do orszaku swojego zamówienia (licOrders[].ok); bez klucza zakupu (starsze dane, nieliczony status), pakiet i rok bez szczegółów —
 * do orszaku konta (e.ok), a bez niego konto jest osobnym orszakiem.
 */
export function orszakGroups(rows) {
  const out = new Map();
  let solo = 0;
  for (const e of rows || []) {
    if (!e || !((e.lic && e.lic.length) || (e.licOrders && e.licOrders.length))) continue;
    const own = e.ok || '#' + solo++, parts = new Map();
    const part = k => { let p = parts.get(k); if (!p) parts.set(k, p = { e, lic: [], licOrders: [], packs: [] }); return p; };
    const known = new Set((e.packs || []).map(p => p.y));
    for (const lo of e.licOrders || []) {
      const p = part((!lo.x && lo.ok) || own);
      p.licOrders.push(lo);
      if (!lo.x) { p.lic.push(lo.y); known.add(lo.y); }
    }
    if ((e.packs || []).length) { const p = part(own); p.packs = e.packs; for (const pk of e.packs) p.lic.push(pk.y); }
    for (const y of e.lic || []) if (!known.has(y)) part(own).lic.push(y);
    for (const [k, p] of parts) { if (!out.has(k)) out.set(k, []); out.get(k).push(p); }
  }
  return out;
}

/**
 * Stany dla listy orszaków. rows: wpisy z „orszaki” (lic, licOrders, packs, ok). Wynik:
 *   of: Map wiersz → stan orszaku konta (e.ok; null — bez stanu), all: Map wiersz → [stany wszystkich orszaków kupionych z tego konta],
 *   states: [stan każdego orszaku raz], counts: { klucz: liczba orszaków, nie kont }, groups: liczba orszaków ze stanem.
 */
export function licCycle(rows, Y, todayIso, lateDays) {
  const of = new Map(), all = new Map(), states = [], counts = Object.fromEntries(CYCLE_KEYS.map(k => [k, 0]));
  for (const [key, g] of orszakGroups(rows)) {
    let st = cycleOf(firstDates(g), Y, todayIso, lateDays);
    // przedłużył zamówieniem policzonym w innym orszaku (via z shared/licences.js) — nie jest „spóźniony” ani „nie ma go”, a licencja roku liczy się tam
    if (st && !st.dY && ['czeka', 'zagrozony', 'utracony1', 'utracony2'].includes(st.key) && g.some(({ e }) => key === e.ok && e.via && e.via[Y])) st = null;
    for (const { e } of g) {
      if (!of.has(e) || key === e.ok) of.set(e, st);
      if (st) { if (!all.has(e)) all.set(e, []); all.get(e).push(st); }
    }
    if (!st) continue;
    counts[st.key]++;
    states.push(st);
  }
  return { of, all, states, counts, groups: states.length };
}
