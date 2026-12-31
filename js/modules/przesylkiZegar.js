




export const DAY_NAMES = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
export const DAY_ACC = ['poniedziałek', 'wtorek', 'środę', 'czwartek', 'piątek', 'sobotę', 'niedzielę'];
export const DAY_SHORT = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];
export const WARN_MIN = 60, ALARM_MIN = 20;

const FMT = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : null;
const WD = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

 
export function warsawNow(ms) {
  const p = {};
  for (const x of FMT.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { dow: WD[p.weekday], min: (+p.hour) * 60 + (+p.minute) };
}
const toMin = t => (+t.slice(0, 2)) * 60 + (+t.slice(3, 5));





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

 
export function fmtLeft(min) {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return m + ' min';
  if (m < 1440) return Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return d + ' d' + (h ? ' ' + h + ' h' : '');
}
 
export const whenText = n => (n.dayOff === 0 ? 'dziś' : n.dayOff === 1 ? 'jutro' : (n.dow === 2 ? 'we ' : 'w ') + DAY_ACC[n.dow - 1]) + ' ' + n.time;

 
export const paczek = n => n + (n === 1 ? ' paczka' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? ' paczki' : ' paczek');





export function pickupBar(name, cfg, ms, waiting) {
  const n = nextPickup(cfg, ms);
  if (!n) return null;
  const w = Number(waiting) > 0 ? ' · ' + paczek(Number(waiting)) + ' bez etykiety' : '';
  if (n.missed && n.dayOff > 0 && n.left > 0) {

    return { text: 'Odbiór ' + name + ' minął — kolejny ' + whenText(n) + w, level: 'late', left: n.left };
  }
  const level = n.left < ALARM_MIN ? 'alarm' : n.left < WARN_MIN ? 'warn' : '';
  return { text: name + ' odbiera ' + (n.dayOff === 0 ? 'za ' + fmtLeft(n.left) : whenText(n) + ' (za ' + fmtLeft(n.left) + ')') + w, level, left: n.left };
}

 
export function sortByPickup(keys, pickup, ms) {
  const left = k => { const n = nextPickup(pickup && pickup[k], ms); return n ? n.left : null; };
  const withT = keys.map((k, i) => ({ k, i, l: left(k) }));
  if (!withT.some(x => x.l != null)) return keys.slice();
  return withT.sort((a, b) => (a.l == null) - (b.l == null) || (a.l != null ? a.l - b.l : 0) || a.i - b.i).map(x => x.k);
}

 
export const warsawDate = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));



export const DEADLINE_DEFAULT = { target: '01-06', min: 1, max: 2 };
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const ymd = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
const dayDow = s => ((new Date(s + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
const dayPlus = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);

 
export function addWorkdays(date, n) {
  let d = date;
  for (let left = n; left > 0;) { d = dayPlus(d, 1); if (dayDow(d) <= 5) left--; }
  return d;
}
 
export const targetLabel = mmdd => (+mmdd.slice(3, 5)) + ' ' + ROMAN[+mmdd.slice(0, 2) - 1];
 
export function deadlineDate(today, mmdd) {
  if (!/^01-(0[1-9]|[12]\d|3[01])$/.test(mmdd || '') || !/^\d{4}-\d{2}-\d{2}$/.test(today || '')) return null;
  const y = +today.slice(0, 4), m = +today.slice(5, 7);
  const t = ymd(m >= 11 ? y + 1 : y, 1, +mmdd.slice(3, 5));
  return today <= t && (m >= 11 || m === 1) ? t : null;
}






export function deadlineMark(ms, pickup, dl, carrierName) {
  const cfg = Object.assign({}, DEADLINE_DEFAULT, dl || {});
  const today = warsawDate(ms), target = deadlineDate(today, cfg.target);
  if (!target) return null;
  const min = Math.max(0, Math.round(+cfg.min || 0)), max = Math.max(min, Math.round(+cfg.max || 0));
  const n = nextPickup(pickup, ms);
  const handoff = n ? dayPlus(today, n.dayOff) : (dayDow(today) <= 5 ? today : addWorkdays(today, 1));
  const earliest = addWorkdays(handoff, min), latest = addWorkdays(handoff, max);
  const lab = targetLabel(cfg.target), level = latest < target ? 'ok' : earliest < target ? 'risk' : 'late';
  const text = level === 'ok' ? 'zdąży przed ' + lab : level === 'risk' ? 'ryzyko przed ' + lab : 'nie zdąży przed ' + lab;
  const tip = 'Orientacyjnie (bez świąt): nadanie ' + handoff + (n ? ' (najbliższy odbiór ' + carrierName + ')' : ' (bez godziny odbioru — zakładam dziś)') + ', doręczenie '
    + min + '–' + max + ' dni roboczych, czyli ' + earliest + ' … ' + latest + '; termin: ' + target + '. Dni doręczenia ustawisz w Ustawieniach przewoźników.';
  return { level, text, tip, handoff, earliest, latest, target };
}
//osa:hb96f0342dc4e
