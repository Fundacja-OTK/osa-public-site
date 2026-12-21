// „Dziennik zmian” (tylko administrator panelu): kto, kiedy i co zmienił przez panel OSA — odczyt tabeli audit z D1 (akcja audit:list).
// Treść wpisu („Szczegóły”) to NIEZAUFANY tekst (pisany przez różne moduły, część z danymi wpisanymi przez ludzi): wyłącznie textContent
// (el() / td), obcięta do DETAIL_MAX znaków; pełny tekst w podpowiedzi (atrybut title — też tekst). Stronicowanie kursorem (beforeId) — bez liczby wszystkich.
import { el, isUnavailable } from '../core/ui.js?v=0b5b31f1';
import { listView } from '../core/listView.js?v=0b5b31f1';
import { api, ctx } from '../core/client.js?v=0b5b31f1';

export const DETAIL_MAX = 160;
const DAY = 86400e3, RANGE_DEF_DAYS = 7, RANGE_MAX_DAYS = 92;
// Grupa akcji = pierwszy człon wpisu (przed „:”) → nazwa dla człowieka. Nieznana grupa pokazuje się technicznie (sam człon).
export const GROUPS = [
  ['auth', 'Logowanie'], ['grants', 'Zgody na zmiany'], ['emergency', 'Wejście awaryjne'], ['orders', 'Zamówienia'], ['invoices', 'Faktury'],
  ['clients', 'Klienci'], ['products', 'Produkty'], ['price', 'Ceny'], ['shipping', 'Przesyłki'], ['mag', 'Magazyny'], ['sm', 'SpeedMail'],
  ['bulk', 'Masowe zmiany'], ['reports', 'Raporty'], ['res', 'Zasoby (zestawy, kategorie…)'], ['native', 'Ekrany Selly'], ['perms', 'Uprawnienia grup Selly'],
  ['accounts', 'Konta Selly'], ['guard', 'Strażnik Selly'], ['verify', 'Centrum weryfikacji'], ['vouchers', 'Vouchery'], ['learn', 'Nauka formularzy Selly'],
];
const GROUP_NAME = Object.fromEntries(GROUPS);

/** Wpis „orders:cardSave 123 status” → { token: 'orders:cardSave', group: 'orders', rest: '123 status' }. Czysta funkcja (testy jednostkowe). */
export function splitAction(action) {
  const s = String(action == null ? '' : action);
  const sp = s.indexOf(' ');
  const token = sp < 0 ? s : s.slice(0, sp), rest = sp < 0 ? '' : s.slice(sp + 1);
  const c = token.indexOf(':');
  return { token, group: c < 0 ? token : token.slice(0, c), name: c < 0 ? '' : token.slice(c + 1), rest };
}
/** Obcięcie niezaufanego tekstu do wyświetlenia (pełny tekst idzie do title). */
export const clip = (s, n = DETAIL_MAX) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));

/** Dzień „RRRR-MM-DD” (czas lokalny) → ms początku / końca dnia; zły format → null. */
function dayMs(v, end) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
  if (!m) return null;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (end ? 1 : 0)).getTime();
  return end ? t - 1 : t;
}
/** Filtry z adresu → zakres ms (domyślnie ostatnie 7 dni). */
export function rangeOf(f, now) {
  const to = f.to ? dayMs(f.to, true) : null, from = f.from ? dayMs(f.from, false) : null;
  const toMs = to != null ? Math.min(to, now) : now;
  const fromMs = from != null ? from : toMs - RANGE_DEF_DAYS * DAY;
  return { fromMs, toMs };
}

const when = ms => {
  const d = new Date(Number(ms));
  return isNaN(d) ? '' : d.toLocaleString('pl-PL', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
};
const loginHref = login => '#/dziennik?login=' + encodeURIComponent(login);

// Kursor stron: numer strony → beforeId (dla bieżących filtrów); strona 1 = od najnowszych
const CUR = { key: '', at: { 1: null } };
async function fetchPage(st) {
  const f = st.filters || {};
  const { fromMs, toMs } = rangeOf(f, Date.now());
  if (fromMs > toMs) throw Object.assign(new Error('Data „od” jest po dacie „do”.'), { local: true });
  if (toMs - fromMs > RANGE_MAX_DAYS * DAY) throw Object.assign(new Error('Zakres dat może mieć najwyżej ' + RANGE_MAX_DAYS + ' dni — zawęź „Od dnia” / „Do dnia”.'), { local: true });
  const base = { fromMs, toMs, limit: st.size || 50 };
  if (f.login) base.login = String(f.login).slice(0, 100);
  if (f.prefix) base.prefix = String(f.prefix);
  const key = JSON.stringify(base);
  if (CUR.key !== key) { CUR.key = key; CUR.at = { 1: null }; }
  // brak kursora dla tej strony (np. adres z ?page=3) — dochodzimy od najbliższej znanej strony
  let p = Math.max(1, Number(st.page) || 1), k = p;
  while (!(k in CUR.at)) k--;
  for (;;) {
    const r = await api('audit:list', CUR.at[k] ? { ...base, beforeId: CUR.at[k] } : base);
    if (r.nextBeforeId) CUR.at[k + 1] = r.nextBeforeId;
    if (k === p || !r.nextBeforeId) return { rows: r.rows || [], hasNext: !!r.nextBeforeId };
    k++;
  }
}

async function loginOptions() {
  const out = new Map();
  try { for (const l of (await api('logins:list')).logins || []) if (l && l.login) out.set(l.login, l.login); } catch (e) { /* lista loginów pomocnicza */ }
  out.set('strażnik-selly', 'strażnik-selly (automat)');
  const q = new URLSearchParams((location.hash.split('?')[1]) || '').get('login');   // login z linku „Co robił →” spoza listy
  if (q && !out.has(q)) out.set(q, q);
  return [...out.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pl'));
}

const lv = listView({
  id: 'dzn', route: '/dziennik', title: 'Dziennik zmian', noun: ['wpis', 'wpisy', 'wpisów'], loadingText: 'Wczytuję dziennik…',
  intro: [el('div', { class: 'sub' }, 'Kto i kiedy zmieniał dane przez panel OSA (zapisy, zgody, logowania). Domyślnie ostatnie 7 dni, najnowsze na górze. Same identyfikatory i liczby — bez treści danych klientów.')],
  columns: [
    { key: 'ms', label: 'Kiedy', tip: 'Data i godzina wpisu (czas tego komputera)', cell: r => el('span', { class: 'nw' }, when(r.ms)) },
    { key: 'login', label: 'Kto', tip: 'Login Selly osoby, która wykonała zmianę (albo automat panelu). Kliknij, aby zobaczyć tylko jej wpisy',
      cell: r => (r.login ? el('a', { href: loginHref(r.login), title: 'Pokaż tylko wpisy: ' + r.login }, r.login) : '—') },
    { key: 'action', label: 'Akcja', tip: 'Czego dotyczy wpis: część panelu i nazwa operacji (techniczna)', cell: r => {
      const a = splitAction(r.action);
      return el('span', { title: a.token }, (GROUP_NAME[a.group] || a.group) + (a.name ? ' · ' + a.name : ''));
    } },
    { key: 'details', label: 'Szczegóły', tip: 'Reszta wpisu: zwykle numery rekordów, liczby i nazwy zmienionych pól (zapis techniczny). Długie wpisy są skrócone — pełny tekst po najechaniu',
      cell: r => { const rest = splitAction(r.action).rest; return rest ? el('span', { class: 'small dzn-det', title: rest }, clip(rest)) : el('span', { class: 'muted' }, '—'); } },
  ],
  search: false, defaultSort: null, sizes: [50, 100], defaultSize: 50, sizeStore: 'osa-dzn-size',
  filters: [
    { key: 'login', label: 'Kto', tip: 'Tylko wpisy wybranej osoby (login Selly)', options: loginOptions, all: 'wszyscy' },
    { key: 'prefix', label: 'Część panelu', tip: 'Tylko wpisy z wybranej części panelu (grupa akcji)', options: GROUPS, all: 'wszystkie' },
    { key: 'from', label: 'Od dnia', type: 'date', tip: 'Wpisy od tego dnia (puste = 7 dni przed „Do dnia”). Zakres najwyżej ' + RANGE_MAX_DAYS + ' dni', section: 'Okres' },
    { key: 'to', label: 'Do dnia', type: 'date', tip: 'Wpisy do tego dnia włącznie (puste = dziś)', section: 'Okres' },
  ],
  load: st => fetchPage(st),
  empty: 'Brak wpisów w ostatnich 7 dniach.', emptyHint: 'Zmień zakres dat w „Filtry”, żeby zobaczyć starsze wpisy.',
  emptyFiltered: 'Brak wpisów dla tych filtrów.',
  errorBox: (e, retry) => el('div', { class: 'empty error', id: 'dznError' },
    e && e.local ? e.message : isUnavailable(e) || (e && e.code === 503) ? 'Dziennik zmian jest niedostępny w trybie zapasowym — działa tylko na serwerze głównym panelu (Cloudflare). Spróbuj za chwilę.'
      : (e && e.code === 403 ? 'Ten widok jest dostępny tylko dla administratora panelu.' : 'Nie udało się wczytać dziennika: ' + ((e && e.message) || 'błąd')), ' ',
    el('button', { type: 'button', class: 'secondary', onclick: retry }, 'Spróbuj ponownie')),
});

export default {
  id: 'dziennik', title: 'Dziennik zmian',
  mount(host, params) {
    if (!(ctx.boot && ctx.boot.isAdmin)) {
      host.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Ten widok jest dostępny tylko dla administratora panelu.')));
      return;
    }
    if (!lv.node.isConnected) host.append(lv.node);
    lv.mount(params && params.query);
  },
  unmount() { lv.stop(); },
};
