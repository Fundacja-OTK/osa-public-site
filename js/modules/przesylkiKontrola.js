// Przesyłki — kontrola przed utworzeniem PŁATNEGO listu: które zamówienia nie powinny dostać listu i dlaczego (anulowane, zrealizowane / wysłane,
// przekazane do SpeedMail, nieopłacone, z niedopłatą, z ostrzeżeniem ⚠). W partii takie zamówienia są domyślnie pomijane; do wszystkich poza anulowanymi
// można świadomie wrócić zaznaczeniem. Anulowanym listu odmawia też serwer (świeży status z Selly) — tu tylko mówimy o tym wcześniej.
// Stan płatności: ta sama definicja co lista Zamówień (lib/payState.js).
import { el, cnt } from '../core/ui.js?v=9e08d673';
import { payInfo } from '../lib/payState.js?v=9e08d673';

const CANCELLED = /anulowan|odrzucon/i;   // jak CANCELLED_RE serwera (worker/lib/orderChecks.js)
// „nadane” / „nadana” tak, ale „do nadania” nie
const CLOSED = /wysłan|nadan(e|y|a)(?![a-ząćęłńóśźż])|zrealizowan|dostarczon|doręczon|odebran|zakończon|zwrot|zamknięt/i;
const SPEEDMAIL = /speedmail/i;

/** Powody pominięcia, w kolejności okna. hard = nie da się dołączyć. */
export const REASONS = [
  { key: 'cancelled', hard: true, label: 'anulowane lub odrzucone', tip: 'Do anulowanego zamówienia list nie powstanie — odmawia go także serwer. Jeśli paczka ma jechać, najpierw zmień status zamówienia.' },
  { key: 'closed', label: 'zrealizowane, wysłane lub zwrócone', tip: 'Status mówi, że paczka już wyszła albo sprawa jest zamknięta — list byłby drugą przesyłką' },
  { key: 'sm', label: 'przekazane do SpeedMail', tip: 'Paczkę wysyła magazyn SpeedMail — list z panelu byłby drugą przesyłką' },
  { key: 'unpaid', label: 'nieopłacone', tip: 'Nic nie wpłacono, a to nie jest pobranie (ten sam stan płatności co na liście Zamówień)' },
  { key: 'partial', label: 'z niedopłatą', tip: 'Wpłacono mniej niż kwota do zapłaty, a to nie jest pobranie (ten sam stan płatności co na liście Zamówień)' },
  { key: 'warn', label: 'z ostrzeżeniem ⚠', tip: '„Sprawdź przed nadaniem”: treść ostrzeżenia jest przy zamówieniu w kolejce' },
];

/** Stan płatności wiersza kolejki. Starszy serwer bez `due` → wartość z dostawą. */
export const rowPay = r => payInfo(r.paid, r.due != null ? r.due : r.total, r.payment);
/** Nazwa statusu wiersza (`statusName` z serwera; gdy go brak, uzupełnia ją wczytanie kolejki w przesylki.js). */
export const rowStatus = r => String(r.statusName || '');
export const isCancelled = r => CANCELLED.test(rowStatus(r));

/** Wszystkie powody (klucze REASONS), dla których zamówienie nie powinno dostać listu; pusta tablica = gotowe do nadania. */
export function reasonsOf(r) {
  const st = rowStatus(r), pay = rowPay(r).state, out = [];
  if (CANCELLED.test(st)) out.push('cancelled');
  else if (CLOSED.test(st)) out.push('closed');
  if (SPEEDMAIL.test(st)) out.push('sm');
  if (pay === 'unpaid' || pay === 'partial') out.push(pay);
  if ((Array.isArray(r.warns) ? r.warns : []).some(w => w && !w.skipped)) out.push('warn');
  return out;
}

/** Podział wierszy: allow = zbiór powodów, które użytkownik świadomie dołączył. → { ok, skipped, groups: [{ ...powód, rows }] } */
export function splitRows(rows, allow = new Set()) {
  const why = new Map(rows.map(r => [r, reasonsOf(r)]));
  const pass = r => why.get(r).every(k => k !== 'cancelled' && allow.has(k));
  return { ok: rows.filter(pass), skipped: rows.filter(r => !pass(r)),
    groups: REASONS.map(x => ({ ...x, rows: rows.filter(r => why.get(r).includes(x.key)) })).filter(g => g.rows.length) };
}
/** Zamówienia gotowe do nadania bez dodatkowych pytań (liczba na przycisku „Utwórz listy (N)…”). */
export const readyRows = rows => splitRows(rows).ok;

const nums = rows => rows.slice(0, 8).map(r => r.number || r.id).join(', ') + (rows.length > 8 ? ' i ' + (rows.length - 8) + ' więcej' : '');

/**
 * Sekcja okna potwierdzenia: ile zamówień pomijamy i dlaczego; przy powodach innych niż anulowanie — „dołącz mimo to”.
 * one = użytkownik wskazał jedno zamówienie z wiersza: samo ostrzeżenie ⚠ go nie wstrzymuje (świadomy wybór), tylko o nim przypominamy.
 * → { node (null, gdy nie ma o czym mówić), rows() — zamówienia do utworzenia }; onChange po każdej zmianie zaznaczenia.
 */
export function gateBox(rows, onChange, one = false) {
  const allow = new Set(one ? ['warn'] : []), groups = splitRows(rows).groups;
  if (!groups.length) return { node: null, rows: () => rows };
  const cur = () => splitRows(rows, allow);
  const sum = el('strong', { id: 'shipGateSum' });
  const paint = () => {
    const n = cur().skipped.length;
    sum.textContent = n ? 'Pomijamy ' + n + ' z ' + cnt(rows.length, 'zamówienia', 'zamówień', 'zamówień') + ':' : 'Do sprawdzenia:';
  };
  const line = g => {
    if (one && g.key === 'warn') return el('li', { 'data-why': g.key }, el('span', { class: 'tip', title: g.tip }, 'Ostrzeżenie ⚠'), ': ' + g.rows[0].warns.filter(w => w && !w.skipped).map(w => w.text).join('; '));
    const what = el('span', { class: 'tip', title: g.tip }, cnt(g.rows.length, 'zamówienie', 'zamówienia', 'zamówień') + ' — ' + g.label), who = el('div', { class: 'cell-sub' }, nums(g.rows));
    if (g.hard) return el('li', { 'data-why': g.key }, what, '. Listu nie tworzymy.', who);
    const box = el('input', { type: 'checkbox', id: 'shipAllow-' + g.key, onchange: ev => { if (ev.target.checked) allow.add(g.key); else allow.delete(g.key); paint(); onChange(); } });
    return el('li', { 'data-why': g.key }, what, ' ',
      el('label', { class: 'ship-check', for: 'shipAllow-' + g.key, title: 'Zaznacz tylko wtedy, gdy na pewno chcesz utworzyć płatną przesyłkę także dla tych zamówień' }, box, ' dołącz mimo to'), who);
  };
  paint();
  return { node: el('div', { class: 'notice warn', id: 'shipGate', role: 'group', 'aria-label': 'Zamówienia pominięte i powody' }, sum, el('ul', { class: 'ord-fails' }, groups.map(line))),
    rows: () => cur().ok };
}
