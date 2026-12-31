// Ustawienia kalkulatora cen — czysta logika edycji kopii roboczej (bez DOM, bez importów przeglądarkowych; testy jednostkowe).
// Widok: modules/cenyUstawienia.js.
import { PRICE, PRICE_SELLY } from '../lib/priceCore.js?v=e1beff35';

export const MAX_FILE = 60 * 1024;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const clone = x => JSON.parse(JSON.stringify(x));
export const SECTION = { costs: 'Koszty i zysk', packages: 'Pakiety', customers: 'Rodzaje klientów', months: 'Rodzaje miesięcy i wyprzedaż', advanced: 'Zaawansowane' };

/** Sposób odczytu pola: [skala, jednostka błędu]. */
const PARSERS = {
  percent: t => PRICE.parsePercentBp(t),
  money: t => PRICE.parseMoney(t),
  int: t => PRICE.parseInteger(t),
  multiplier: t => PRICE.parseMultiplierBp(t),
};
function parseMessage(error, kind) {
  if (error === 'empty') return 'Podaj liczbę.';
  if (error === 'tooManyDecimals') return 'Najwyżej ' + (kind === 'multiplier' ? 4 : 2) + ' miejsca po przecinku.';
  if (error === 'negative') return 'Wartość nie może być ujemna.';
  return kind === 'int' ? 'Podaj liczbę całkowitą.' : 'Podaj liczbę, np. 2,5.';
}
const loadErrorText = (r) => ({
  notJson: 'Plik nie jest poprawnym JSON-em.',
  noVersion: 'To nie jest plik ustawień kalkulatora cen (brak schemaVersion).',
  newerVersion: 'Plik pochodzi z nowszej wersji kalkulatora (schemat ' + String((r.details || [])[0] || '?').slice(0, 10) + ').',
  invalid: 'Plik zawiera niepoprawne wpisy — nic nie zostało zmienione: ' + (r.details || []).slice(0, 5).map(d => String(d).slice(0, 120)).join('; '),
}[r.error] || 'Nie udało się wczytać pliku.');

/** Przenosi wartość z ścieżki typu „packages.2.discountBp”. */
function walk(root, parts) {
  let o = root;
  for (let i = 0; i < parts.length - 1; i++) { o = o == null ? null : o[parts[i]]; }
  return o;
}

/**
 * Czysta logika edycji kopii roboczej (bez DOM).
 * Kopia robocza = config + mapping (rodzaj klienta → pole ceny w Selly). Pola tekstowe z nieczytelną wartością trzymamy w `bad`
 * (ścieżka → { text, msg }), dopóki użytkownik jej nie poprawi; do konfiguracji trafiają tylko poprawne liczby.
 */
export function editState(config, mapping) {
  const norm = (cfg, m) => PRICE_SELLY.checkMapping(m || PRICE_SELLY.defaultMapping(cfg), cfg).mapping;
  const base = clone(config);
  const baseMap = norm(base, mapping);
  const st = { config: clone(base), mapping: clone(baseMap), bad: {}, loadNote: '' };
  let seq = 0;

  const newId = (prefix, taken) => {
    for (;;) {
      seq++;
      const id = prefix + (Date.now() % 100000).toString(36) + seq.toString(36);
      if (!taken.includes(id)) return id;
    }
  };
  const newLabel = (items, text) => {
    const used = new Set(items.map(x => x.label.pl));
    if (!used.has(text)) return text;
    for (let n = 2; ; n++) if (!used.has(text + ' ' + n)) return text + ' ' + n;
  };
  const dropBad = prefix => { for (const k of Object.keys(st.bad)) if (k === prefix || k.startsWith(prefix + '.')) delete st.bad[k]; };

  st.set = (path, value) => {
    if (path.startsWith('mapping.')) {
      const p = path.split('.');
      if (p[1] === 'levelBasis') st.mapping.levelBasis = value === 'net' ? 'net' : 'gross';
      else if (p[1] === 'customers' && p[2]) st.mapping.customers[p[2]] = String(value || '');
      // mapping.off.<id>: rodzaj klienta domyślnie WYŁĄCZONY w kalkulacjach (true) — produkt może go włączyć przełącznikiem przy cenniku
      else if (p[1] === 'off' && p[2]) { const cur = (st.mapping.off || []).filter(x => x !== p[2]); if (value) cur.push(p[2]); if (cur.length) st.mapping.off = cur; else delete st.mapping.off; }
      else if (p[1] === 'saleDays' && /^(?:[0-9]|1[01])$/.test(p[2] || '') && Number.isInteger(value) && value >= 1 && value <= 31) { st.mapping.saleDays[p[2]] = value; delete st.bad[path]; }
      return;
    }
    const parts = path.split('.');
    if (parts[parts.length - 1] === 'label') {
      const item = walk(st.config, parts);
      if (item) {
        const before = item.label.pl;
        item.label.pl = String(value);
        if (!item.label.en || item.label.en === before) item.label.en = String(value);
      }
      return;
    }
    const holder = walk(st.config, parts);
    if (holder) holder[parts[parts.length - 1]] = value;
    delete st.bad[path];
    if (path === 'ui.discountInput') { for (const k of Object.keys(st.bad)) if (/discountBp$|factorBp$/.test(k)) delete st.bad[k]; }
  };

  /** Pole liczbowe z tekstu: kind = percent | money | int | multiplier; to = (liczba) → wartość w konfiguracji albo komunikat. */
  /** Dzień startu wyprzedaży w miesiącu m (0–11) w kopii roboczej; brak wpisu (kalendarz zmieniony) = domyślny (styczeń 7, reszta 1). */
  st.saleDay = m => { const v = st.mapping.saleDays && st.mapping.saleDays[String(m)]; return Number.isInteger(v) ? v : (m === 0 ? PRICE_SELLY.DEFAULT_SALE_DAY : 1); };
  const saleMap = (days, cal) => Object.fromEntries(PRICE_SELLY.saleStarts(cal, {}).map(x => [x.m, days && Number.isInteger(days[String(x.m)]) ? days[String(x.m)] : (x.m === 0 ? PRICE_SELLY.DEFAULT_SALE_DAY : 1)]));
  st.setField = (path, kind, text, to) => {
    const r = PARSERS[kind](String(text));
    if (!r.ok) { st.bad[path] = { text: String(text), msg: parseMessage(r.error, kind) }; return false; }
    const v = to ? to(Number(r.value)) : Number(r.value);
    if (typeof v === 'string') { st.bad[path] = { text: String(text), msg: v }; return false; }
    st.set(path, v);
    return true;
  };

  st.addPackage = () => {
    const last = st.config.packages[st.config.packages.length - 1];
    st.config.packages.push({ qty: last ? last.qty + 100 : 50, discountBp: last ? last.discountBp : 0 });
  };
  st.removePackage = i => { st.config.packages.splice(i, 1); dropBad('packages'); };

  st.addCustomer = () => {
    const c = st.config.customers, last = c[c.length - 1];
    const id = newId('c', c.map(x => x.id));
    const label = newLabel(c, 'Nowy klient');
    c.push({ id, label: { pl: label, en: label }, discountBp: last ? last.discountBp : 0 });
    st.mapping.customers[id] = '';
  };
  st.removeCustomer = i => {
    const [gone] = st.config.customers.splice(i, 1);
    if (gone) { delete st.mapping.customers[gone.id]; if (st.mapping.off) { st.mapping.off = st.mapping.off.filter(x => x !== gone.id); if (!st.mapping.off.length) delete st.mapping.off; } }
    dropBad('customers');
  };
  st.moveCustomer = (i, dir) => swap(st.config.customers, i, i + dir);

  st.addMonth = () => {
    const m = st.config.months, last = m[m.length - 1];
    const id = newId('m', m.map(x => x.id));
    const label = newLabel(m, 'Nowy typ miesiąca');
    m.push({ id, label: { pl: label, en: label }, discountBp: last ? last.discountBp : 0 });
  };
  st.removeMonth = i => {
    const [gone] = st.config.months.splice(i, 1);
    if (gone) {
      const to = st.config.months[0] ? st.config.months[0].id : PRICE.SALE;
      st.config.calendar = st.config.calendar.map(id => (id === gone.id ? to : id));
    }
    dropBad('months');
  };
  st.moveMonth = (i, dir) => swap(st.config.months, i, i + dir);
  function swap(list, a, b) {
    if (a < 0 || b < 0 || a >= list.length || b >= list.length) return;
    [list[a], list[b]] = [list[b], list[a]];
    dropBad('customers'); dropBad('months');
  }

  st.reset = () => {
    st.config = PRICE.cloneConfig(PRICE_SELLY.SELLY_DEFAULT_CONFIG);   // „Domyślne ustawienia cennika” zgodne z Selly (jak wbudowany profil „Domyślny”)
    st.mapping = clone(PRICE_SELLY.defaultMapping(st.config));
    st.bad = {};
  };

  /** Wstawia konfigurację zgodną z Selly (PRICE_SELLY.compatConfig: wyprzedaż od kosztu → zwykły okres z procentem); przypisania pól Selly bez zmian. */
  st.applyCompat = config => { st.config = PRICE.cloneConfig(config); st.bad = {}; };

  st.loadFile = text => {
    if (typeof text !== 'string' || text.length > MAX_FILE) return { ok: false, error: 'Plik jest za duży (najwyżej 200 KB).' };
    const r = PRICE.parseConfigFile(text);
    if (!r.ok) return { ok: false, error: loadErrorText(r) };
    const old = st.mapping.customers, customers = {};
    for (const c of r.config.customers) customers[c.id] = own(old, c.id) ? old[c.id] : '';
    st.config = r.config;
    st.mapping = { customers, levelBasis: st.mapping.levelBasis, saleDays: st.mapping.saleDays, ...(st.mapping.off ? { off: st.mapping.off.filter(x => own(customers, x)) } : {}) };   // plik = sama konfiguracja (format otk-price-helper); ustawienia Selly zostają
    st.bad = {};
    return { ok: true, migratedFrom: r.migratedFrom };
  };

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  st.sections = () => {
    const c = st.config, b = base, out = [];
    if (['handling', 'minProfit', 'vatBp', 'fees'].some(k => !same(c[k], b[k]))) out.push(SECTION.costs);
    if (!same(c.packages, b.packages)) out.push(SECTION.packages);
    if (!same(c.customers, b.customers) || !same(st.mapping.customers, baseMap.customers) || !same((st.mapping.off || []).slice().sort(), (baseMap.off || []).slice().sort())) out.push(SECTION.customers);
    if (!same(c.months, b.months) || !same(c.sale, b.sale) || !same(saleMap(st.mapping.saleDays, st.config.calendar), saleMap(baseMap.saleDays, base.calendar))) out.push(SECTION.months);
    if (!same(c.calendar, b.calendar) || c.discountMode !== b.discountMode || !same(c.ui, b.ui) || st.mapping.levelBasis !== baseMap.levelBasis) out.push(SECTION.advanced);
    return out;
  };
  st.dirty = () => st.sections().length > 0 || Object.keys(st.bad).length > 0;

  /** Błędy i ostrzeżenia: teksty zbiorcze + błędy per pole (byPath) + ostrzeżenia per pole (warnByPath). */
  st.issues = () => {
    const errors = [], warnings = [], byPath = {}, warnByPath = {};
    let list = [];
    try { list = PRICE.validateConfig(st.config); } catch { errors.push('Nie udało się sprawdzić ustawień.'); }
    for (const i of list) {
      if (i.level === 'info') continue;
      const t = PRICE.issueText(i);
      if (i.level === 'error') { errors.push(t); if (i.path && !byPath[i.path]) byPath[i.path] = t; }
      else { warnings.push(t); if (i.path && !warnByPath[i.path]) warnByPath[i.path] = t; }
    }
    for (const [p, b] of Object.entries(st.bad)) { byPath[p] = b.msg; errors.push(b.msg + ' (' + pathName(p) + ')'); }
    const m = PRICE_SELLY.checkMapping(st.mapping, st.config);
    errors.push(...m.errors); warnings.push(...m.warnings);
    // jedna „Wyprzedaż”: zapis usuwa zwykły „Wyprzedaż” nieużyty w kalendarzu z WYPRZEDAŻĄ od kosztu; powtórzone nazwy zakładek = błąd (serwer sprawdza to samo)
    try {
      const td = PRICE_SELLY.tidyPeriods(st.config);
      warnings.push(...td.changes.map(x => x.replace(/^Usunięto/, 'Przy zapisie zniknie')));
      for (const i of PRICE_SELLY.periodNameIssues(td.config)) { errors.push(i.text); if (!byPath[i.path]) byPath[i.path] = i.text; }
    } catch { /* błędy budowy zgłasza validateConfig */ }
    return { errors, warnings, byPath, warnByPath };
  };
  function pathName(p) {
    const q = p.split('.');
    const nm = { handling: 'koszty obsługi', minProfit: 'minimalny zysk', fees: 'opłaty', vatBp: 'VAT', sale: 'wyprzedaż', mapping: 'wyprzedaż od dnia' };
    if (nm[q[0]]) return nm[q[0]];
    const row = Number(q[1]) + 1;
    return ({ packages: 'pakiet ' + row, customers: 'klient ' + row, months: 'typ miesiąca ' + row }[q[0]]) || p;
  }
  st.blocked = () => st.issues().errors.length > 0;
  return st;
}


export const PROFILE_NAME_MAX = 60;
/**
 * Walidacja nazwy konfiguracji (profilu): zwraca tekst błędu albo '' gdy nazwa jest poprawna.
 * Nazwa 1–60 znaków (po obcięciu spacji), unikalna bez rozróżniania wielkości liter; selfId = profil, którego nazwę zmieniamy (jego własna nazwa nie jest duplikatem).
 */
export function profileNameError(name, profiles, selfId) {
  const n = String(name == null ? '' : name).trim();
  if (!n) return 'Podaj nazwę konfiguracji.';
  if (n.length > PROFILE_NAME_MAX) return 'Nazwa może mieć najwyżej ' + PROFILE_NAME_MAX + ' znaków.';
  const low = n.toLocaleLowerCase('pl');
  if (low === 'domyślny' && String(selfId) !== '1') return 'Nazwa „Domyślny” jest zarezerwowana dla wbudowanej konfiguracji — wybierz inną.';
  const dup = (Array.isArray(profiles) ? profiles : []).some(p => p && String(p.id) !== String(selfId) && String(p.name || '').trim().toLocaleLowerCase('pl') === low);
  return dup ? 'Konfiguracja o takiej nazwie już istnieje — wybierz inną.' : '';
}

/** Nazwa pliku eksportu: bezpieczna dla systemu plików (bez znaków specjalnych i separatorów ścieżek). */
export function exportFileName(profileName) {
  const slug = String(profileName || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return 'kalkulator-cen-ustawienia' + (slug ? '-' + slug : '') + '.json';
}
