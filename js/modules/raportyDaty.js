// Czyste (bez DOM) funkcje dat i okresów raportów sprzedaży — wydzielone, żeby dało się je testować jednostkowo.
const DAY = 86400e3;
export const pad = n => String(n).padStart(2, '0');
const parse = s => new Date(s + 'T12:00:00Z');
export const isoOf = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
export const addDays = (iso, n) => isoOf(new Date(parse(iso).getTime() + n * DAY));
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / DAY) + 1;
export const addYears = (iso, n) => { const y = Number(iso.slice(0, 4)) + n, m = iso.slice(5, 7), d = iso.slice(8, 10); return y + '-' + m + '-' + (m === '02' && d === '29' && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? '28' : d); };
export const validIso = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(parse(s));

const MONTHS_GEN = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
/** Ostatni dzień miesiąca, w którym wypada podana data. */
const monthEnd = iso => addDays(nextMonth(iso), -1);
const nextMonth = iso => { const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)); return m === 12 ? (y + 1) + '-01-01' : y + '-' + pad(m + 1) + '-01'; };

/** Opis niepełnego (bieżącego) miesiąca: do którego dnia liczymy go we wszystkich latach. Null, gdy dzisiaj jest ostatni dzień miesiąca. */
export function partialMonth(today) {
  if (today >= monthEnd(today)) return null;
  const d = Number(today.slice(8, 10)), mo = Number(today.slice(5, 7));
  return { day: d, short: ddmmOf(today), range: (d === 1 ? '1' : '1–' + d) + ' ' + MONTHS_GEN[mo - 1], note: 'Porównanie do tego samego dnia miesiąca: ' + (d === 1 ? '1' : '1–' + d) + ' ' + MONTHS_GEN[mo - 1] + ' w każdym roku' };
}
const ddmmOf = iso => iso.slice(8, 10) + '.' + iso.slice(5, 7);

// ─── Okresy ─────────────────────────────────────────────────────────────────

// „Te same dni w każdym roku” (B2): tylko dzień i miesiąc, zapis „MM-DD”.
const MD_MAX = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const daysInMonth = m => MD_MAX[m - 1] || 31;
export const validMd = s => { const m = /^(\d\d)-(\d\d)$/.exec(String(s || '')); return !!m && Number(m[1]) >= 1 && Number(m[1]) <= 12 && Number(m[2]) >= 1 && Number(m[2]) <= daysInMonth(Number(m[1])); };
const leap = y => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
/** Dzień „MM-DD” w roku Y (29 lutego → 28 lutego w latach nieprzestępnych). */
export const mdDate = (Y, md) => Y + '-' + (md === '02-29' && !leap(Y) ? '02-28' : md);
/** Domyślne okno: od początku sezonu (1. dzień miesiąca ss, domyślnie 1 września) do dzisiejszego dnia i miesiąca. */
export const windowDefault = (today, ss) => ({ wf: pad(Number(ss) || 9) + '-01', wt: today.slice(5) });
/** Okno z ustawień (wf / wt) albo domyślne; zgodność ze starymi linkami: pełne daty from / to → ich dzień i miesiąc. */
export function windowOf(E) {
  const d = windowDefault(E.today, E.ss);
  return { wf: validMd(E.wf) ? E.wf : E.winFrom && validIso(E.winFrom) ? E.winFrom.slice(5) : d.wf, wt: validMd(E.wt) ? E.wt : E.winTo && validIso(E.winTo) ? E.winTo.slice(5) : d.wt };
}
/** „1.9–1.12” (bez roku) i liczba dni okna w roku nieprzestępnym. */
export function windowText(w) {
  const t = md => Number(md.slice(3)) + '.' + Number(md.slice(0, 2));   // jak rangeText: „1.9”, „15.10”
  const a = mdDate(2025, w.wf), b = mdDate(w.wf <= w.wt ? 2025 : 2026, w.wt);
  return { text: w.wf === w.wt ? t(w.wf) : t(w.wf) + '–' + t(w.wt), days: daysBetween(a, b), wraps: w.wf > w.wt };
}

/** Oś automatyczna widoków „Okres” i „Zysk” (jak autoGroup w panel/worker/src/modules/reports.js). */
export const autoGroupOf = days => (days <= 62 ? 'day' : days <= 400 ? 'week' : 'month');
/**
 * Okres porównawczy (ta sama reguła co prevRange w panel/worker/src/modules/reports.js — zgodność pilnuje tests/unit/raportyLiczby.test.js):
 * rok temu = te same daty; „poprzedni” = tyle samo dni przed okresem, a dla pełnych miesięcy na osi miesięcznej — tyle samo pełnych miesięcy.
 */
export function comparePeriod(from, to, group, yoy) {
  if (yoy) return { from: addYears(from, -1), to: addYears(to, -1) };
  const days = daysBetween(from, to), last = addDays(from, -1);
  if ((group === 'auto' || !group ? autoGroupOf(days) : group) !== 'month' || !from.endsWith('-01') || to !== monthEnd(to)) return { from: addDays(from, -days), to: last };
  const t = 2 * (Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7)) - 1) - (Number(to.slice(0, 4)) * 12 + Number(to.slice(5, 7)));
  return { from: Math.floor(t / 12) + '-' + pad(t % 12 + 1) + '-01', to: last };
}

/** Okresy do porównania. Okres obejmujący dzisiejszy dzień kończy się dziś, a przy „do dzisiejszego dnia” wcześniejsze lata też (ten sam dzień kalendarzowy). */
export function lataPeriods(E) {
  const out = [];
  for (let Y = E.yf; Y <= E.yt; Y++) {
    let from, fullTo;
    if (E.per === 'year') { from = Y + '-01-01'; fullTo = Y + '-12-31'; }
    else if (E.per === 'season') { from = Y + '-' + pad(E.ss) + '-01'; fullTo = addDays((Y + 1) + '-' + pad(E.ss) + '-01', -1); }
    else {
      // „te same dni”: okno dzień + miesiąc (wf–wt, „MM-DD”) powtórzone w każdym roku; okno przez Nowy Rok (np. 01.12–31.01) kończy się w następnym roku
      const w = windowOf(E);
      from = mdDate(Y, w.wf); fullTo = mdDate(w.wf <= w.wt ? Y : Y + 1, w.wt);
    }
    if (from > E.today) continue;
    out.push({ Y, from, to: fullTo, fullTo, label: from.slice(0, 4) === fullTo.slice(0, 4) ? from.slice(0, 4) : from.slice(0, 4) + '/' + fullTo.slice(2, 4) });
  }
  const cur = out.find(p => p.from <= E.today && E.today <= p.fullTo);
  if (cur) for (const p of out) {
    if (p === cur) { p.to = E.today; p.partial = partialMonth(E.today); }
    else if (E.ytd) { const t = addYears(E.today, p.Y - cur.Y); p.to = t > p.fullTo ? p.fullTo : t < p.from ? p.from : t; }
    else {
      // pełne okresy: miesiąc, w którym jest dziś, wcześniejsze lata liczymy tylko do tego samego dnia (reszta miesięcy zostaje pełna)
      const t = addYears(E.today, p.Y - cur.Y), me = monthEnd(t);
      if (t >= p.from && t < me && t < p.to) { p.cutFrom = addDays(t, 1); p.cutTo = me < p.to ? me : p.to; }
    }
  }
  // oś „Dzień”: linie zakończonych lat idą do końca okresu, ale kafle, tabele i „Zmiana” liczą je do tego samego dnia (jak na osi miesięcznej)
  if (cur && E.group === 'day') for (const p of out) if (p !== cur && (p.cutFrom || p.to < p.fullTo)) p.fullLine = true;
  if (cur) for (const p of out) if (cur.partial && p !== cur) p.partial = cur.partial;
  return E.group === 'week' ? applyWeekly(out, E) : out;
}

/** Czy lista produktów okresu jest ucięta (serwer oddaje najwyżej 500 najlepszych na okres). */
export const listCut = p => p.productsTotal > p.products.length;
/**
 * Produkt w okresach: vs — wartości miary, off[i] — produktu nie ma na UCIĘTEJ liście okresu (sprzedaż nieznana, a nie 0), badge — „nowy” / „wycofany”
 * tylko wtedy, gdy brak sprzedaży jest pewny. per[i] = wiersz produktu z listy okresu albo null.
 */
export function productCells(per, P, m) {
  const last = P.length - 1, vs = P.map((_, i) => (per[i] && per[i][m]) || 0), off = P.map((p, i) => !per[i] && listCut(p));
  const before = vs.slice(0, last).some(v => v > 0), sure = !off.slice(0, last).some(Boolean);
  return { vs, off, badge: last > 0 && vs[last] > 0 && !before && sure ? 'nowy' : vs[last] === 0 && before && !off[last] ? 'wycofany' : '' };
}

/** Ile jednostek osi obejmują sumy okresu (do średniej „na dzień / tydzień / miesiąc”): rozpoczęty miesiąc liczy się jako ułamek (10 z 31 dni = 0,32). */
export function unitsCounted(p, group) {
  let n = 0;
  for (let d = p.from; d <= p.to; d = addDays(d, 1)) if (!(p.cutFrom && d >= p.cutFrom && d <= p.cutTo)) n += group === 'month' ? 1 / Number(monthEnd(d).slice(8)) : group === 'week' ? 1 / 7 : 1;
  return n;
}

// ─── Tygodnie ISO (kopia panel/worker/src/lib/weeks.js — testy pilnują zgodności) ──────────────────────────────
export const weekday = iso => ((parse(iso).getUTCDay() + 6) % 7) + 1;
export function isoWeekOf(iso) {
  const thu = addDays(iso, 4 - weekday(iso)), y = Number(thu.slice(0, 4));
  return { y, w: Math.floor((daysBetween(y + '-01-01', thu) - 1) / 7) + 1 };
}
export const isoWeeksInYear = y => isoWeekOf(y + '-12-28').w;
export const isoWeekStart = (y, w) => addDays(addDays(y + '-01-04', 1 - weekday(y + '-01-04')), (w - 1) * 7);
export const isoWeekDate = (y, w, wd) => addDays(isoWeekStart(y, w), wd - 1);
export function weekSlot(iso, per) {
  if (per.isoY) { const { y, w } = isoWeekOf(iso); return y < per.isoY ? 0 : y > per.isoY ? isoWeeksInYear(per.isoY) - 1 : w - 1; }
  return Math.floor((daysBetween(per.from, iso) - 1) / 7);
}
export const weekSlotCount = (per, axisTo) => (per.isoY ? isoWeeksInYear(per.isoY) : Math.floor((daysBetween(per.from, axisTo) - 1) / 7) + 1);
const WD = ['pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.', 'niedz.'];
export const weekdayName = wd => WD[wd - 1];
/** „17–23.11” albo „27.10–2.11”. */
export function weekRangeText(a, b) {
  const d = s => Number(s.slice(8, 10)), m = s => Number(s.slice(5, 7));
  return m(a) === m(b) ? d(a) + '–' + d(b) + '.' + m(b) : d(a) + '.' + m(a) + '–' + d(b) + '.' + m(b);
}
/** Etykieta tygodnia ISO: „tydz. 47 (17–23.11)”. */
export const weekLabel = (y, w) => 'tydz. ' + w + ' (' + weekRangeText(isoWeekStart(y, w), isoWeekDate(y, w, 7)) + ')';

/** Niepełny (bieżący) tydzień: do którego dnia tygodnia i godziny liczymy go we wszystkich latach. */
export function partialWeek(today, nowTime) {
  const { y, w } = isoWeekOf(today), wd = weekday(today), hm = String(nowTime || '23:59:59').slice(0, 5);
  const short = weekdayName(wd) + ' ' + hm;
  return { y, w, wd, nowTime: nowTime || '23:59:59', short, range: 'tydz. ' + w + ' do ' + short, note: 'Porównanie do tego samego dnia tygodnia i godziny: tydzień ' + w + ' do ' + short + ' w każdym roku' };
}

/** Okresy „Lata” z tygodniami: okres roku kalendarzowego dostaje isoY (oś = numery tygodni ISO), a bieżący tydzień jest ucinany do tego samego dnia i godziny. */
export function applyWeekly(out, E) {
  const cur = out.find(p => p.from <= E.today && E.today <= p.fullTo);
  const pw = partialWeek(E.today, E.nowTime);
  for (const p of out) { if (E.per === 'year') p.isoY = p.Y; delete p.cutFrom; delete p.cutTo; delete p.cutAt; delete p.toAt; delete p.partial; }
  if (!cur) return out;
  cur.to = E.today; cur.partial = pw;
  if (E.per !== 'year') {
    // sezon / „te same dni”: tygodnie to 7-dniowe bloki od początku okresu, bez odpowiednika dnia tygodnia w innych latach — porównanie do tej samej DATY
    const day = { sameDate: true, short: ddmmOf(E.today), range: 'do ' + ddmmOf(E.today), note: 'Porównanie do tego samego dnia: do ' + ddmmOf(E.today) + ' w każdym roku' };
    const end = addDays(cur.from, 7 * weekSlot(E.today, cur) + 6), left = daysBetween(E.today, end) - 1;   // ile dni zostało do końca bieżącego bloku
    for (const p of out) {
      p.partial = day;
      if (p === cur) continue;
      const t = addYears(E.today, p.Y - cur.Y);
      if (E.ytd) p.to = t > p.fullTo ? p.fullTo : t < p.from ? p.from : t;
      else if (left > 0 && t >= p.from && t < p.to) { p.cutFrom = addDays(t, 1); const e = addDays(t, left); p.cutTo = e < p.to ? e : p.to; }
    }
    return out;
  }
  const noWeek = [];   // lata ISO bez bieżącego tygodnia (53.)
  for (const p of out) {
    if (p === cur) continue;
    p.partial = pw;
    {
      const iy = p.isoY + (pw.y - cur.Y);
      if (pw.w > isoWeeksInYear(iy)) { p.weekNA = true; noWeek.push(iy); continue; }   // tygodnia 53 nie ma w tym roku
      const d = isoWeekDate(iy, pw.w, pw.wd);
      if (E.ytd) { p.to = d > p.fullTo ? p.fullTo : d < p.from ? p.from : d; if (d >= p.from && d <= p.fullTo) p.toAt = pw.nowTime; }
      else if (d >= p.from && d <= p.fullTo) { p.cutFrom = d; p.cutAt = pw.nowTime; const sun = isoWeekDate(iy, pw.w, 7); p.cutTo = sun < p.to ? sun : p.to; }
    }
  }
  if (noWeek.length) {   // opis zgodny z obliczeniem: tych lat nie da się uciąć do tego samego dnia tygodnia
    const how = E.ytd ? 'do tej samej daty (' + ddmmOf(E.today) + ')' : 'w całości', rest = noWeek.length < out.length - 1;
    const pn = { ...pw, text: 'tydz. ' + pw.w + ': wcześniejsze lata ' + (rest ? 'bez tego tygodnia ' : '') + how,
      note: 'Tygodnia ' + pw.w + ' nie ma w ' + noWeek.join(', ') + ' — tam liczymy ' + how + (rest ? '; w pozostałych latach do ' + pw.short + ' w tygodniu ' + pw.w : '') };
    for (const p of out) p.partial = pn;
  }
  return out;
}
