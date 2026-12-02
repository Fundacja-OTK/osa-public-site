// Logika bez DOM dla „Konta i uprawnienia” (modules/konta.js): walidacja pól konta (ta sama co na serwerze — lib/sellyAccounts.js RULES;
// serwer i tak rozstrzyga), obszary ryzykownych uprawnień, macierz uprawnień „moduły × grupy” z kopii panelu (perms:cached, bez zapytań do Selly).
// Testy: tests/unit/kontaLogika.test.js.

export const FIELDS = [
  { name: 'imie', label: 'Imię', max: 60, required: true },
  { name: 'nazwisko', label: 'Nazwisko', max: 80, required: true },
  { name: 'email', label: 'E-mail', max: 120, required: true, type: 'email', tip: 'Adres konta w Selly (powiadomienia, odzyskiwanie hasła). Zmiana adresu innej osoby to zmiana ryzykowna — panel zapyta osobno.' },
  { name: 'telefon', label: 'Telefon', max: 30, type: 'tel' },
  { name: 'telefon2', label: 'Telefon 2', max: 30, type: 'tel', more: true },
  { name: 'GG', label: 'GG', max: 12, more: true, tip: 'Numer komunikatora Gadu-Gadu (pole z formularza Selly; zwykle puste)' },
];
const CTRL = /[\u0000-\u001f\u007f]/;
const RE = {
  imie: v => !/[<>]/.test(v), nazwisko: v => !/[<>]/.test(v),
  email: v => /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[A-Za-z]{2,}$/.test(v),
  telefon: v => /^[\d +()\-/.]*$/.test(v), telefon2: v => /^[\d +()\-/.]*$/.test(v), GG: v => /^\d*$/.test(v),
  login: v => /^[A-Za-z0-9][A-Za-z0-9._@-]{2,59}$/.test(v),
};
export const PASS_MIN = 1;   // jak w Workerze: wymagania hasła rozstrzyga Selly

/** Błędy pól → { pole: komunikat } (puste = poprawne). creating: login + hasło + co najmniej jedna grupa. */
export function validate(v, creating) {
  const err = {};
  const list = creating ? [{ name: 'login', label: 'Login', max: 60, required: true }, ...FIELDS] : FIELDS;
  for (const f of list) {
    const s = String(v[f.name] == null ? '' : v[f.name]).trim();
    if (!s) { if (f.required) err[f.name] = 'Pole wymagane'; continue; }
    if (s.length > f.max || CTRL.test(s) || !RE[f.name](s)) err[f.name] = f.name === 'login' ? 'Login: 3–60 znaków — litery, cyfry, kropka, myślnik, @, _' : f.name === 'email' ? 'Nieprawidłowy adres e-mail' : 'Nieprawidłowa wartość';
  }
  if (creating) {
    if (!Array.isArray(v.groups) || !v.groups.length) err.groups = 'Wybierz co najmniej jedną grupę';
    const p = passProblem(v.pass, v.pass2); if (p) err.pass = p;
  }
  return err;
}
export function passProblem(p, p2) {
  if (!p) return 'Podaj hasło';
  if (p.length < PASS_MIN) return 'Podaj hasło';
  if (p.length > 128 || CTRL.test(p)) return 'Hasło jest za długie albo zawiera niedozwolone znaki';
  if (p !== p2) return 'Hasła nie są takie same';
  return '';
}
/** Siła hasła (tylko podpowiedź): 0–3. */
export function passStrength(p) {
  const s = String(p || '');
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(re => re.test(s)).length;
  return s.length < 10 ? 0 :   // wskaźnik siły to tylko podpowiedź — nie blokuje (wymagania sprawdza Selly)
  s.length >= 16 && kinds >= 3 ? 3 : kinds >= 3 || s.length >= 14 ? 2 : 1;
}

// ─── Uprawnienia: obszary ryzykowne ───────────────────────────────────────
export const RISKS = [
  { id: 'konta', label: 'konta i uprawnienia', tip: 'Zarządzanie kontami administratorów, grupami i uprawnieniami — kto to ma, może nadać sobie i innym dowolny dostęp', re: /^(users|groups|actions)\./i },
  { id: 'usuwanie', label: 'usuwanie', tip: 'Trwałe usuwanie danych (zamówień, produktów, klientów…) — zwykle nie da się cofnąć', re: /(delete|usun|remove|kasuj|drop|truncate|purge)/i },
  { id: 'platnosci', label: 'płatności', tip: 'Płatności, zwroty pieniędzy, faktury i rozliczenia ze sklepem', re: /^(billing|platnosci|payments?|wplaty|przelewy|faktur|invoice|wfirma)\.|refund|zwrot.*wykonaj|platnos/i },
  { id: 'konfiguracja', label: 'konfiguracja', tip: 'Ustawienia sklepu, integracje, klucze API, automatyzacje — zmiana działa na cały sklep', re: /^(configuration|konfiguracja|settings|ustawienia|automation|api|integrator|cache)\.|ustawieni|config/i },
];
export const riskOf = key => RISKS.filter(r => r.re.test(String(key || '')));

export const normText = s => String(s || '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Macierz z kopii panelu: groups [{ id, name }], cached { gid: { modules:[{ module, title }], pages:[{ module, rows:[{ key, desc, value }] }] } }.
 * → { modules: [{ module, title, rows: [{ key, desc, risk:[id], cells: { gid: 'Tak'|'Nie'|null } }], counts: { gid: { yes, known, total } } }], missing: [gid] }
 */
export function buildMatrix(groups, cached) {
  const mods = new Map(), missing = [];
  for (const g of groups) {
    const c = cached[g.id];
    if (!c || !(c.pages || []).length) { missing.push(g.id); continue; }
    for (const m of c.modules || []) if (!mods.has(m.module)) mods.set(m.module, { module: m.module, title: m.title || m.module, rows: new Map() });
    for (const pg of c.pages || []) {
      if (!mods.has(pg.module)) mods.set(pg.module, { module: pg.module, title: pg.module, rows: new Map() });
      const mod = mods.get(pg.module);
      for (const r of pg.rows || []) {
        if (!r || !r.key) continue;
        if (!mod.rows.has(r.key)) mod.rows.set(r.key, { key: r.key, desc: r.desc || '', risk: riskOf(r.key).map(x => x.id), cells: {} });
        mod.rows.get(r.key).cells[g.id] = r.value === 'Tak' ? 'Tak' : r.value === 'Nie' ? 'Nie' : null;
      }
    }
  }
  const modules = [...mods.values()].map(m => {
    const rows = [...m.rows.values()].sort((a, b) => a.key.localeCompare(b.key));
    const counts = {};
    for (const g of groups) {
      const known = rows.filter(r => r.cells[g.id] != null);
      counts[g.id] = { yes: known.filter(r => r.cells[g.id] === 'Tak').length, known: known.length, total: rows.length };
    }
    return { module: m.module, title: m.title, rows, counts };
  }).sort((a, b) => a.title.localeCompare(b.title, 'pl'));
  return { modules, missing };
}
/** Różnią się grupy w tym wierszu (wśród grup ze znanym stanem). */
export const rowDiffers = (r, gids) => new Set(gids.map(g => r.cells[g]).filter(v => v != null)).size > 1;
/** Filtr macierzy: q (klucz, opis, moduł), risky (tylko obszary ryzykowne z „Tak” w którejś grupie), diff (tylko różnice). */
export function filterMatrix(mx, gids, { q = '', risky = false, diff = false } = {}) {
  const nq = normText(q).trim();
  return mx.modules.map(m => {
    const modHit = nq && (normText(m.title).includes(nq) || normText(m.module).includes(nq));
    const rows = m.rows.filter(r => (!nq || modHit || normText(r.key).includes(nq) || normText(r.desc).includes(nq))
      && (!risky || (r.risk.length && gids.some(g => r.cells[g] === 'Tak'))) && (!diff || rowDiffers(r, gids)));
    return rows.length ? { ...m, rows } : null;
  }).filter(Boolean);
}
/** Skrót uprawnień grupy (z serwera: summary[gid]) → tekst i lista obszarów ryzykownych z liczbą „Tak”. */
export function summaryParts(s) {
  if (!s || !s.total) return null;
  const risky = RISKS.map(r => ({ ...r, n: (s.risky && s.risky[r.id]) || 0 })).filter(r => r.n);
  return { text: 'Tak: ' + s.yes + ' z ' + s.total + ' tras (' + s.modules + ' mod.)', risky, ms: s.ms || 0 };
}
