// „Konta i uprawnienia” (Konto i administracja; tylko administrator panelu): konta administratorów Selly i grupy użytkowników w jednym widoku
// z zakładkami-linkami Konta (#/admini) i Grupy (#/grupy). Karta konta (#/admini/<id>): dane, grupy, blokada, usunięcie; nowe konto (#/admini/nowe);
// karta grupy (#/grupy/<id>): nazwa, konta, skrót uprawnień → edytor (#/uprawnienia/<id>, modules/uprawnienia.js); macierz uprawnień (#/grupy?widok=macierz).
// Dane i zapis: Worker accounts:* (panel/worker/src/modules/sellyAccounts.js) — formularze Selly na sesji Selly administratora; serwer rozstrzyga
// o wszystkim (własne konto, ostatni administrator, budowa formularza, potwierdzenia). Każdy zapis: podgląd z serwera → potwierdzenie → zapis z opId.
// Hasła: panel nie wyświetla ani nie zapamiętuje haseł; pole hasła jest tylko w formularzu nowego konta (wymaga go Selly) i czyści się po wysłaniu.
import { el, flash, loadingBox, plural, pageToolbar, emptyState } from '../core/ui.js?v=e1beff35';
import { api, ctx } from '../core/client.js?v=e1beff35';
import { addLeaveGuard, go } from '../core/router.js?v=e1beff35';
import { listView } from '../core/listView.js?v=e1beff35';
import { confirmDialog } from '../core/confirm.js?v=e1beff35';
import { sellyUrl } from './_placeholder.js?v=e1beff35';
import * as L from './kontaLogika.js?v=e1beff35';

const S = { data: null, dataP: null, seq: 0, dirty: false, cached: {} };
const isAdmin = () => !!(ctx.boot && ctx.boot.isAdmin);
const adminBase = () => (ctx.boot && ctx.boot.adminUrl) || '';
const n = (x, one, few, many) => x + ' ' + plural(x, one, few, many);
const selly = (q, tip) => el('a', { class: 'btn-secondary', href: sellyUrl(adminBase(), q), target: '_blank', rel: 'noopener', title: tip || 'Ta sama strona w panelu Selly (nowa karta)' }, '↗ Selly');
addLeaveGuard(() => (S.dirty ? 'Masz niezapisane zmiany konta lub grupy. Opuścić ekran bez zapisywania?' : null));

/** Wywołanie akcji → data albo wyjątek z komunikatem i kodem serwera. */
async function call(action, params) {
  let r;
  try { r = await api(action, params); } catch (e) { throw Object.assign(new Error(e.message || 'błąd serwera'), { code: e.code }); }
  if (r && r.ok === false) throw Object.assign(new Error(r.error || 'błąd'), { code: r.code });
  return r && r.data !== undefined ? r.data : r;
}
/** Lista kont i grup (jedno wywołanie; wspólne dla obu zakładek). force = ponowny odczyt z Selly. */
function loadData(force) {
  if (!force && S.data) return Promise.resolve(S.data);
  if (!force && S.dataP) return S.dataP;
  S.dataP = call('accounts:list', {}).then(d => { S.data = d; S.dataP = null; return d; }, e => { S.dataP = null; throw e; });
  return S.dataP;
}
const groupName = gid => ((S.data && S.data.groups.find(g => g.id === gid)) || {}).name || ('grupa ' + gid);
const isProt = gid => !!(S.data && S.data.protected.includes(gid));
const PROT_TIP = 'Grupa administracyjna: ma dostęp do kont, grup lub uprawnień w Selly (albo nazwę „administratorzy”). Panel pilnuje, żeby zawsze zostało w niej co najmniej jedno aktywne konto.';

function tabs(cur) {
  return el('nav', { class: 'viewnav kt-tabs', 'aria-label': 'Konta i uprawnienia', id: 'ktTabs' },
    el('a', { href: '#/admini', 'aria-current': cur === 'konta' ? 'page' : null, title: 'Konta administratorów Selly: dane, grupy, blokada' }, 'Konta'),
    el('a', { href: '#/grupy', 'aria-current': cur === 'grupy' ? 'page' : null, title: 'Grupy użytkowników Selly i ich uprawnienia' }, 'Grupy'));
}
const denied = root => root.replaceChildren(el('div', { class: 'card' }, emptyState({ text: 'Konta i uprawnienia są dostępne tylko dla administratora panelu.', hint: 'Dostęp ma konto, które w Selly zarządza kontami administratorów.' })));
const errBox = (text, retry) => el('div', { class: 'empty error' }, text, retry ? el('div', null, el('button', { type: 'button', class: 'secondary', onclick: retry }, 'Spróbuj ponownie')) : null);
const stateTag = a => (a.blocked === true ? el('span', { class: 'tag bad tip', title: 'Konto zablokowane w Selly — nie może się zalogować' }, 'zablokowane')
  : a.blocked === false ? el('span', { class: 'tag ok', title: 'Konto aktywne — może się logować' }, 'aktywne') : el('span', { class: 'tag tip', title: 'Selly nie pokazało przycisku blokady — stan nieznany' }, '?'));
const groupChips = gids => (!gids ? el('span', { class: 'muted tip', title: 'Za dużo grup, by odczytać członkostwo na liście — zobacz kartę konta' }, '—')
  : !gids.length ? el('span', { class: 'muted tip', title: 'Konto bez grupy nie ma żadnych uprawnień w Selly' }, 'bez grupy')
  : el('span', { class: 'kt-chips' }, gids.map(g => el('a', { href: '#/grupy/' + g, class: 'chip' + (isProt(g) ? ' kt-prot tip' : ''), title: isProt(g) ? PROT_TIP : 'Grupa „' + groupName(g) + '”' }, groupName(g)))));

// ─── Zakładka Konta ───────────────────────────────────────────────────────
let accLv = null;
function accountsList() {
  if (accLv) return accLv;
  accLv = listView({
    id: 'kta', route: '/admini', title: 'Konta administratorów', noun: ['konto', 'konta', 'kont'], titleId: 'ktaTitle',
    intro: ['Konta, którymi ludzie logują się do panelu Selly. Uprawnienia konta wynikają z jego grup. Kliknij konto, aby zmienić dane, grupy albo je zablokować.'],
    columns: [
      { key: 'login', label: 'Konto', sort: true, tip: 'Login i imię i nazwisko w Selly', value: a => a.login,
        cell: a => el('span', null, el('a', { href: '#/admini/' + a.id, class: 'cell-name' }, a.login || ('konto ' + a.id)),
          S.data && S.data.selfId === a.id ? el('span', { class: 'tag tip kt-self', title: 'Twoje konto — panel nie pozwoli go zablokować, usunąć ani odebrać mu grup' }, 'Ty') : null,
          a.name ? el('div', { class: 'small muted' }, a.name) : null) },
      { key: 'email', label: 'E-mail', sort: true, tip: 'E-mail' },
      { key: 'groups', label: 'Grupy', tip: 'Grupy uprawnień konta (z kart grup w Selly). Wyróżnione — grupy administracyjne.', value: a => (a.groups || []).map(groupName).join(', '), cell: a => groupChips(a.groups) },
      { key: 'state', label: 'Stan', sort: true, tip: 'Aktywne = może się logować; zablokowane = zablokowane w Selly', value: a => (a.blocked === true ? 'zablokowane' : a.blocked === false ? 'aktywne' : '?'), cell: stateTag },
      { key: 'twoFa', label: '2FA', tip: 'Logowanie dwuetapowe (kod z aplikacji) — stan, jeśli Selly go pokazuje', value: a => (a.twoFa === true ? 'tak' : a.twoFa === false ? 'nie' : ''),
        cell: a => (a.twoFa == null ? '—' : a.twoFa ? el('span', { class: 'tag ok' }, 'włączone') : el('span', { class: 'tag warn' }, 'wyłączone')) },
      { key: 'lastLogin', label: 'Ostatnie logowanie', sort: true, tip: 'Kiedy konto ostatnio zalogowało się do panelu Selly', firstDir: 'desc' },
      { key: 'lastBad', label: 'Ostatnie złe logowanie', sort: true, tip: 'Ostatnia nieudana próba logowania na to konto (np. złe hasło)', def: false, firstDir: 'desc' },
    ],
    columnsStore: 'osa-kta-cols',
    hideCol: c => c.key === 'twoFa' && !(S.data && S.data.twoFaCol),
    local: { searchFields: ['login', 'name', 'email'], match: (a, st) => (!st.filters.stan || (st.filters.stan === 'z' ? a.blocked === true : a.blocked !== true))
      && (!st.filters.grupa || (a.groups || []).includes(st.filters.grupa)) },
    memQ: true, search: { placeholder: 'Szukaj loginu, nazwiska, e-maila' },
    filters: [
      { key: 'stan', label: 'Stan', tip: 'Tylko aktywne albo tylko zablokowane konta', options: [['a', 'aktywne'], ['z', 'zablokowane']] },
      { key: 'grupa', label: 'Grupa', tip: 'Tylko konta z wybranej grupy', options: async () => ((await loadData()).groups || []).map(g => [g.id, g.name]) },
    ],
    defaultSort: { key: 'login', dir: 'asc' },
    headActions: [el('a', { class: 'btn-primary', href: '#/admini/nowe', id: 'ktaNew', title: 'Nowe konto administratora w Selly (login, dane, grupy, hasło startowe)' }, '+ Nowe konto')],
    load: async (st, kind) => { const d = await loadData(!!(kind && (kind.manual || kind.background))); return { rows: d.accounts, total: d.accounts.length, syncedMs: d.ms }; },
    fresh: { source: 'Selly' },
    open: a => go('/admini/' + a.id),
    rowClass: a => (a.blocked === true ? 'kt-blocked' : ''),
    empty: 'Selly nie pokazało żadnego konta.',
  });
  return accLv;
}

// ─── Karta konta ──────────────────────────────────────────────────────────
async function showAccount(root, id) {
  const my = ++S.seq;
  root.replaceChildren(tabs('konta'), el('div', { class: 'card' }, loadingBox('Wczytuję konto z Selly…', { variant: 'form' })));
  let d;
  try { [d] = await Promise.all([call('accounts:get', { id }), loadData().catch(() => null)]); }
  catch (e) { if (my === S.seq) root.replaceChildren(tabs('konta'), el('div', { class: 'card' }, errBox('Nie udało się wczytać konta: ' + e.message, () => showAccount(root, id)))); return; }
  if (my !== S.seq) return;
  const a = d.account, row = (S.data && S.data.accounts.find(x => x.id === id)) || {};
  const reload = () => { S.data = null; showAccount(root, id); };
  const top = el('div', { class: 'ord-detail-top kt-top' }, el('a', { class: 'btn-secondary', href: '#/admini', title: 'Lista kont (filtry zachowane)' }, '← Wróć do listy'),
    el('span', { class: 'kt-gap' }), selly('?a=users.edit&id=' + encodeURIComponent(id), 'To konto w panelu Selly (nowa karta) — m.in. zdjęcie, zmiana hasła'));
  const head = el('div', { class: 'card kt-head' },
    el('h2', { id: 'ktAccTitle' }, a.login, d.self ? el('span', { class: 'tag tip kt-self', title: 'Twoje konto — panel nie pozwoli go zablokować, usunąć ani odebrać mu grup' }, 'Ty') : null),
    el('div', { class: 'ord-facts kt-facts' },
      fact('Stan', stateTag(row)), fact('Grupy', groupChips(a.groups.filter(g => g.checked).map(g => g.id))),
      fact('Ostatnie logowanie', row.lastLogin || '—', 'Kiedy konto ostatnio zalogowało się do panelu Selly'),
      fact('Ostatnie złe logowanie', row.lastBad || '—', 'Ostatnia nieudana próba logowania (np. złe hasło)')));
  const drift = !d.canSave ? el('div', { class: 'notice warn', role: 'alert', id: 'ktDrift' }, 'Selly zmieniło budowę formularza konta (' + [...(d.drift.added || []).map(x => '+' + x), ...(d.drift.removed || []).map(x => '−' + x)].join(', ')
    + ') — zmiany z panelu są wstrzymane do aktualizacji panelu. Zmień konto w Selly.') : null;
  root.replaceChildren(tabs('konta'), top, head, drift || '', dataSection(a, d, reload), groupsSection(a, d, reload), accessSection(a, d, row, reload));
}
const fact = (label, value, tip) => el('div', { class: 'ord-fact' }, el('span', { class: 'lbl' + (tip ? ' tip' : ''), title: tip || null }, label), el('span', { class: 'val' }, value));

/** Sekcja z edycją: podgląd → „Edytuj” → formularz → „Zapisz…” (podgląd z serwera) → potwierdzenie → zapis. */
function section({ id, title, tip, view, form, canEdit, why, preview, save, after }) {
  const box = el('section', { class: 'card ord-sec kt-sec', id });
  const editBtn = el('button', { type: 'button', class: 'secondary small', id: id + 'Edit', disabled: canEdit ? null : true, title: canEdit ? 'Zmień (podgląd zmian przed zapisem w Selly)' : why }, 'Edytuj');
  const headRow = el('div', { class: 'ord-sec-head card-head' }, el('h3', { class: tip ? 'tip' : null, title: tip || null }, title), editBtn);
  const showView = () => { S.dirty = false; box.replaceChildren(headRow, view()); };
  editBtn.onclick = () => {
    const f = form();
    const cancel = el('button', { type: 'button', class: 'secondary', onclick: async () => { if (S.dirty && !(await confirmDialog({ id: 'ktDiscard', title: 'Odrzucić zmiany?', body: 'Wpisane zmiany nie zostały zapisane w Selly.', confirmLabel: 'Odrzuć zmiany', focus: 'cancel' }))) return; showView(); editBtn.focus(); } }, 'Anuluj');
    const ok = el('button', { type: 'submit', class: 'primary', id: id + 'Save', title: 'Pokazuje „było → będzie” sprawdzone przez serwer w Selly — nic jeszcze nie zapisuje' }, 'Zapisz…');
    const msg = el('div', { class: 'notice error', role: 'alert', hidden: true });
    const fm = el('form', { class: 'kt-form', novalidate: true, onsubmit: async ev => {
      ev.preventDefault(); msg.hidden = true;
      const p = f.params(); if (!p) return;
      ok.disabled = true;
      try {
        const pv = await call(preview.action, { ...p, dryRun: true });
        if (!pv.diff || !pv.diff.length) { msg.textContent = pv.note || 'Bez zmian — wartości są już takie w Selly.'; msg.className = 'notice info'; msg.hidden = false; return; }
        const done = await confirmDialog({ id: 'ktConfirm', title: preview.title, danger: !!pv.danger, confirmLabel: preview.label, write: true,
          body: el('div', null, pv.danger ? el('p', { class: 'notice warn' }, preview.dangerText || 'Ta zmiana dotyczy dostępu do sklepu — sprawdź dokładnie.') : null, diffTable(pv.diff)),
          onConfirm: async ({ fail }) => { const r = await call(save.action, p); after(r, fail); } });
        if (done) { S.dirty = false; }
      } catch (e) { msg.textContent = 'Nie udało się: ' + e.message; msg.className = 'notice error'; msg.hidden = false; }
      finally { ok.disabled = false; }
    }, onkeydown: ev => { if (ev.key === 'Escape') { ev.preventDefault(); cancel.click(); } }, oninput: () => { S.dirty = true; } },
    f.node, msg, el('div', { class: 'nat-actions' }, cancel, ok));
    box.replaceChildren(headRow, fm);
    const first = fm.querySelector('input:not([disabled])'); if (first) first.focus();
  };
  showView();
  return box;
}
const diffTable = diff => el('table', { class: 'kt-diff', id: 'ktDiff' }, el('thead', null, el('tr', null, el('th', { title: 'Pole' }, 'Pole'), el('th', { title: 'Wartość w Selly teraz' }, 'Było'), el('th', { title: 'Wartość po zapisie' }, 'Będzie'))),
  el('tbody', null, diff.map(x => el('tr', { class: x.kind === 'group' && x.after === 'nie' ? 'kt-minus' : null }, el('td', null, x.label), el('td', { class: 'nat-before' }, x.before || '(puste)'), el('td', null, el('b', null, x.after || '(puste)'))))));
const afterSave = reload => (r, fail) => {
  if (r.replayed || r.verified) { flash('', 'Zapisano w Selly i sprawdzono'); reload(); return; }
  if (r.changed) { flash('', 'Zapisano, ale ponowny odczyt pokazuje inne wartości (' + (r.mismatches || []).join(', ') + ') — sprawdź w Selly', 'error'); reload(); return; }
  fail(r.note || 'Selly nie przyjęło zmiany.');
};

function dataSection(a, d, reload) {
  const view = () => el('dl', { class: 'ord-dl kt-dl' }, L.FIELDS.flatMap(f => [el('dt', { class: f.tip ? 'tip' : null, title: f.tip || null }, f.label), el('dd', null, a[f.name] || '—')]));
  const form = () => {
    const inputs = {};
    const fieldNode = f => { const i = el('input', { type: f.type || 'text', name: f.name, value: a[f.name] || '', maxlength: String(f.max), autocomplete: 'off', required: f.required || null, 'aria-describedby': 'kt-e-' + f.name });
      inputs[f.name] = i; return el('label', { class: 'nat-field' + (f.tip ? ' tip' : ''), title: f.tip || null }, f.label + (f.required ? ' *' : ''), i, el('span', { class: 'kt-err', id: 'kt-e-' + f.name, role: 'alert' })); };
    const node = el('div', { class: 'kt-grid' }, L.FIELDS.filter(f => !f.more).map(fieldNode),
      el('details', { class: 'kt-more' }, el('summary', { title: 'Rzadziej używane pola z formularza Selly' }, 'Więcej pól'), el('div', { class: 'kt-grid' }, L.FIELDS.filter(f => f.more).map(fieldNode))));
    return { node, params: () => {
      const v = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value.trim()]));
      const err = L.validate(v, false);
      for (const [k, i] of Object.entries(inputs)) { const e = node.querySelector('#kt-e-' + k); e.textContent = err[k] || ''; i.setAttribute('aria-invalid', err[k] ? 'true' : 'false'); }
      if (Object.keys(err).length) { inputs[Object.keys(err)[0]].focus(); return null; }
      const text = {}; for (const k of Object.keys(v)) if (v[k] !== (a[k] || '')) text[k] = v[k];
      return { id: a.id, text, expect: Object.fromEntries(L.FIELDS.map(f => [f.name, a[f.name] || ''])) };
    } };
  };
  return section({ id: 'ktData', title: 'Dane konta', tip: 'Imię, nazwisko i kontakt z formularza konta w Selly. Login i hasło zmienia się w Selly.', view, form, canEdit: d.canSave,
    why: 'Zmiany wstrzymane — Selly zmieniło formularz konta', preview: { action: 'accounts:save', title: 'Zmiana danych konta — było → będzie', label: 'Zapisz w Selly',
      dangerText: 'Zmieniasz dane kontaktowe konta administratora (np. e-mail, na który Selly wysyła odzyskiwanie hasła) — upewnij się, że adres należy do tej osoby.' },
    save: { action: 'accounts:save' }, after: afterSave(reload) });
}

function groupsSection(a, d, reload) {
  const checked = a.groups.filter(g => g.checked).map(g => g.id);
  const view = () => (a.groups.length ? el('ul', { class: 'kt-glist' }, a.groups.map(g => el('li', { class: g.checked ? 'on' : 'off' },
    el('span', { class: 'kt-mark', 'aria-hidden': 'true' }, g.checked ? '✓' : '·'), el('a', { href: '#/grupy/' + g.id, title: 'Karta grupy „' + g.name + '” i jej uprawnienia' }, g.name),
    isProt(g.id) ? el('span', { class: 'tag warn tip', title: PROT_TIP }, 'administracyjna') : null, g.checked ? null : el('span', { class: 'sr-only' }, ' (nie należy)'))))
    : emptyState({ text: 'Selly nie pokazało grup w formularzu konta.' }));
  const form = () => {
    const boxes = a.groups.map(g => {
      const lock = d.self && g.checked;
      const i = el('input', { type: 'checkbox', name: 'g' + g.id, value: g.id, checked: g.checked || null, disabled: lock || null });
      return el('label', { class: 'kt-check' + (lock ? ' tip' : ''), title: lock ? 'Nie możesz odebrać grupy własnemu kontu — poproś innego administratora' : isProt(g.id) ? PROT_TIP : null },
        i, ' ', g.name, isProt(g.id) ? el('span', { class: 'tag warn' }, 'administracyjna') : null);
    });
    const node = el('fieldset', { class: 'kt-groups' }, el('legend', null, 'Grupy konta (uprawnienia = suma uprawnień zaznaczonych grup)'), ...boxes);
    return { node, params: () => ({ id: a.id, groups: [...node.querySelectorAll('input:checked')].map(i => i.value), expect: { groups: checked } }) };
  };
  return section({ id: 'ktGroups', title: 'Grupy uprawnień', tip: 'Do których grup należy konto. Uprawnienia grup zmienisz na karcie grupy.', view, form, canEdit: d.canSave,
    why: 'Zmiany wstrzymane — Selly zmieniło formularz konta', preview: { action: 'accounts:save', title: 'Zmiana grup konta — było → będzie', label: 'Zmień grupy w Selly',
      dangerText: 'Zmiana grup zmienia, co to konto może zrobić w sklepie. Dodanie grupy administracyjnej daje pełną kontrolę nad kontami i uprawnieniami.' },
    save: { action: 'accounts:save' }, after: afterSave(reload) });
}

function accessSection(a, d, row, reload) {
  const blocked = row.blocked === true;
  const selfTip = 'To Twoje konto — panel nie pozwala go zablokować ani usunąć';
  const blockBtn = el('button', { type: 'button', class: 'secondary', id: 'ktBlock', disabled: d.self || row.canBlock === false || row.blocked == null ? true : null,
    title: d.self ? selfTip : row.blocked == null ? 'Selly nie pokazuje przycisku blokady dla tego konta' : blocked ? 'Konto znów będzie mogło się logować' : 'Konto nie będzie mogło się zalogować (dane zostają)',
    onclick: async () => {
      try {
        await call('accounts:block', { id: a.id, block: !blocked, dryRun: true });
        await confirmDialog({ id: 'ktConfirm', title: blocked ? 'Odblokować konto „' + a.login + '”?' : 'Zablokować konto „' + a.login + '”?', danger: !blocked, write: true,
          body: blocked ? 'Konto znów będzie mogło logować się do panelu Selly.' : 'Konto nie będzie mogło logować się do panelu Selly. Dane i grupy zostają — odblokujesz je w każdej chwili.',
          confirmLabel: blocked ? 'Odblokuj konto' : 'Zablokuj konto',
          onConfirm: async ({ fail }) => { const r = await call('accounts:block', { id: a.id, block: !blocked }); if (!r.changed && !r.replayed) { fail(r.note || 'Selly nie zmieniło stanu konta'); return; } flash('', r.verified || r.replayed ? (blocked ? 'Konto odblokowane' : 'Konto zablokowane') : 'Wysłano, ale Selly nie potwierdziło zmiany — sprawdź w Selly', r.verified || r.replayed ? '' : 'error'); reload(); } });
      } catch (e) { flash('', 'Nie udało się: ' + e.message, 'error'); }
    } }, blocked ? 'Odblokuj konto' : 'Zablokuj konto…');
  const delBtn = el('button', { type: 'button', class: 'danger', id: 'ktDelete', disabled: d.self || row.deletable === false ? true : null,
    title: d.self ? selfTip : row.deletable === false ? 'Selly nie pokazuje przycisku usuwania tego konta — usuń je w Selly' : 'Trwale usuwa konto w Selly (wymaga wpisania loginu)',
    onclick: async () => {
      try {
        const pv = await call('accounts:delete', { id: a.id, dryRun: true });
        await confirmDialog({ id: 'ktConfirm', title: 'Usunąć konto „' + a.login + '”?', danger: true, write: true, confirmLabel: 'Usuń konto',
          body: 'Konto zostanie trwale usunięte w Selly — tego nie da się cofnąć. Jeśli chcesz tylko odebrać dostęp, wybierz „Zablokuj konto”.',
          typed: { text: pv.login, label: 'Wpisz login „' + pv.login + '”, aby potwierdzić' },
          onConfirm: async ({ fail }) => { const r = await call('accounts:delete', { id: a.id, confirm: pv.login }); if (!r.deleted && !r.replayed) { fail('Selly nie usunęło konta'); return; } flash('', 'Konto usunięte'); S.data = null; go('/admini'); } });
      } catch (e) { flash('', 'Nie udało się: ' + e.message, 'error'); }
    } }, 'Usuń konto…');
  return el('section', { class: 'card ord-sec kt-sec', id: 'ktAccess' },
    el('div', { class: 'ord-sec-head card-head' }, el('h3', { class: 'tip', title: 'Logowanie do panelu Selly: blokada, hasło, logowanie dwuetapowe' }, 'Dostęp')),
    el('div', { class: 'kt-access' }, blockBtn,
      el('p', { class: 'small muted' }, 'Hasło: panel nie widzi i nie zmienia haseł. Hasło zmienia właściciel konta w Selly (albo administrator w Selly ↗).'),
      el('p', { class: 'small muted' }, row.twoFa == null ? 'Logowanie dwuetapowe (2FA): Selly nie pokazuje jego stanu dla innych kont i nie pozwala go wymusić z formularza — każdy włącza je na swoim koncie w Selly.'
        : 'Logowanie dwuetapowe (2FA): ' + (row.twoFa ? 'włączone.' : 'wyłączone — poproś właściciela konta o włączenie w Selly.'))),
    el('details', { class: 'kt-danger' }, el('summary', { title: 'Operacje nieodwracalne' }, 'Usuwanie konta'), el('div', { class: 'kt-access' }, delBtn)));
}

// ─── Nowe konto ───────────────────────────────────────────────────────────
async function showNewAccount(root) {
  const my = ++S.seq;
  root.replaceChildren(tabs('konta'), el('div', { class: 'card' }, loadingBox('Wczytuję grupy z Selly…', { variant: 'form' })));
  let data;
  try { data = await loadData(); } catch (e) { if (my === S.seq) root.replaceChildren(tabs('konta'), el('div', { class: 'card' }, errBox('Nie udało się wczytać grup: ' + e.message, () => showNewAccount(root)))); return; }
  if (my !== S.seq) return;
  const inputs = {};
  const fieldNode = f => { const i = el('input', { type: f.type || 'text', id: 'ktn-' + f.name, maxlength: String(f.max), autocomplete: 'off', required: f.required || null, 'aria-describedby': 'ktn-e-' + f.name });
    inputs[f.name] = i; return el('label', { class: 'nat-field' + (f.tip ? ' tip' : ''), title: f.tip || null }, f.label + (f.required ? ' *' : ''), i, el('span', { class: 'kt-err', id: 'ktn-e-' + f.name, role: 'alert' })); };
  const pass = el('input', { type: 'password', id: 'ktn-pass', autocomplete: 'new-password', maxlength: '128', 'aria-describedby': 'ktn-e-pass ktn-strength' });
  const pass2 = el('input', { type: 'password', id: 'ktn-pass2', autocomplete: 'new-password', maxlength: '128' });
  const strength = el('span', { class: 'small muted', id: 'ktn-strength', 'aria-live': 'polite' });
  pass.addEventListener('input', () => { const s = L.passStrength(pass.value); strength.textContent = pass.value ? ['bardzo słabe', 'słabe', 'dobre', 'mocne'][s] : ''; });
  const boxes = data.groups.map(g => el('label', { class: 'kt-check' + (isProt(g.id) ? ' tip' : ''), title: isProt(g.id) ? PROT_TIP : null },
    el('input', { type: 'checkbox', value: g.id }), ' ', g.name, isProt(g.id) ? el('span', { class: 'tag warn' }, 'administracyjna') : null));
  const groupsBox = el('fieldset', { class: 'kt-groups', id: 'ktnGroups' }, el('legend', null, 'Grupy uprawnień * (co najmniej jedna)'), ...boxes, el('span', { class: 'kt-err', id: 'ktn-e-groups', role: 'alert' }));
  const msg = el('div', { class: 'notice error', role: 'alert', hidden: true });
  const clearPass = () => { pass.value = ''; pass2.value = ''; strength.textContent = ''; };
  const submit = el('button', { type: 'submit', class: 'primary', id: 'ktnSave', title: 'Pokazuje podsumowanie sprawdzone przez serwer — konto powstaje dopiero po potwierdzeniu' }, 'Utwórz konto…');
  const form = el('form', { class: 'card kt-form', id: 'ktnForm', novalidate: true, autocomplete: 'off', oninput: () => { S.dirty = true; },
    onsubmit: async ev => {
      ev.preventDefault(); msg.hidden = true;
      const v = { ...Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value.trim()])), groups: boxes.map(b => b.querySelector('input')).filter(i => i.checked).map(i => i.value), pass: pass.value, pass2: pass2.value };
      const err = L.validate(v, true);
      for (const k of [...Object.keys(inputs), 'groups', 'pass']) { const e = form.querySelector('#ktn-e-' + k); if (e) e.textContent = err[k] || ''; }
      if (Object.keys(err).length) { const k = Object.keys(err)[0]; (inputs[k] || (k === 'pass' ? pass : groupsBox.querySelector('input')) || submit).focus(); return; }
      const { pass: p1, pass2: p2, ...values } = v;
      submit.disabled = true;
      try {
        const pv = await call('accounts:create', { values, dryRun: true });   // podgląd bez hasła
        await confirmDialog({ id: 'ktConfirm', title: 'Utworzyć konto „' + values.login + '”?', write: true, confirmLabel: 'Utwórz konto w Selly',
          danger: values.groups.some(isProt),
          body: el('div', null, values.groups.some(isProt) ? el('p', { class: 'notice warn' }, 'Konto dostanie grupę administracyjną — pełną kontrolę nad kontami i uprawnieniami sklepu.') : null, diffTable(pv.diff),
            el('p', { class: 'small muted' }, 'Hasło zostanie wysłane tylko do Selly; panel go nie zapamiętuje. Przekaż je tej osobie bezpiecznie i poproś o zmianę po pierwszym logowaniu.')),
          onConfirm: async ({ fail }) => {
            const r = await call('accounts:create', { values: { ...values, pass: p1, pass2: p2 } });
            clearPass();
            if (r.failed || !r.created) { fail((r.notices || []).map(x => x.text).join(' ') || 'Selly nie utworzyło konta — sprawdź dane'); return; }
            S.dirty = false; S.data = null; flash('', r.verified ? 'Konto utworzone w Selly' : 'Wysłano — sprawdź na liście, czy konto powstało');
            go(r.id ? '/admini/' + r.id : '/admini');
          } });
      } catch (e) { msg.textContent = 'Nie udało się: ' + e.message; msg.hidden = false; }
      finally { submit.disabled = false; clearPass(); }
    } },
    el('h3', null, 'Dane logowania'), el('div', { class: 'kt-grid' }, fieldNode({ name: 'login', label: 'Login', max: 60, required: true, tip: 'Login do panelu Selly: 3–60 znaków (litery, cyfry, kropka, myślnik, @, _). Nie da się go potem zmienić z panelu.' }),
      el('label', { class: 'nat-field tip', title: 'Hasło startowe — wymagania (długość, znaki) sprawdza Selly; jeśli hasło ich nie spełnia, panel pokaże komunikat Selly. Panel nie zapisuje go i nie pokazuje — trafia tylko do Selly.' }, 'Hasło *', pass, strength, el('span', { class: 'kt-err', id: 'ktn-e-pass', role: 'alert' })),
      el('label', { class: 'nat-field' }, 'Powtórz hasło *', pass2)),
    el('h3', null, 'Dane kontaktowe'), el('div', { class: 'kt-grid' }, L.FIELDS.filter(f => !f.more).map(fieldNode)),
    el('details', { class: 'kt-more' }, el('summary', { title: 'Rzadziej używane pola z formularza Selly' }, 'Więcej pól'), el('div', { class: 'kt-grid' }, L.FIELDS.filter(f => f.more).map(fieldNode))),
    groupsBox, msg,
    el('div', { class: 'nat-actions' }, el('a', { class: 'btn-secondary', href: '#/admini', onkeydown: null }, 'Anuluj'), submit));
  root.replaceChildren(tabs('konta'), pageToolbar({ title: 'Nowe konto administratora', sub: 'Konto w panelu Selly. Uprawnienia wynikają z wybranych grup.', actions: [selly('?a=users.newAccount')] }), form);
  inputs.login.focus();
}

// ─── Zakładka Grupy ───────────────────────────────────────────────────────
let grpLv = null;
function groupsList() {
  if (grpLv) return grpLv;
  const sumCell = g => {
    const s = L.summaryParts(S.data && S.data.summary[g.id]);
    if (!s) return el('a', { href: '#/uprawnienia/' + g.id, class: 'muted tip', title: 'Panel nie ma jeszcze kopii uprawnień tej grupy — otwórz edytor, by je wczytać z Selly' }, 'nie wczytano');
    return el('span', null, el('span', { class: 'tip', title: 'Trasy Selly z „Tak” w kopii uprawnień panelu (stan z ostatniego odczytu w edytorze)' }, s.text),
      s.risky.length ? el('span', { class: 'kt-risks' }, s.risky.map(r => el('span', { class: 'tag warn tip', title: r.tip + ' — tras z „Tak”: ' + r.n }, r.label + ' ' + r.n))) : null);
  };
  grpLv = listView({
    id: 'ktg', route: '/grupy', title: 'Grupy użytkowników', noun: ['grupa', 'grupy', 'grup'], titleId: 'ktgTitle',
    intro: ['Grupa to zestaw uprawnień w Selly; konto ma uprawnienia wszystkich swoich grup. Kliknij grupę, aby zmienić nazwę, zobaczyć konta albo uprawnienia.'],
    columns: [
      { key: 'name', label: 'Nazwa', sort: true, tip: 'Nazwa grupy w Selly', cell: g => el('span', null, el('a', { href: '#/grupy/' + g.id, class: 'cell-name' }, g.name),
        isProt(g.id) ? el('span', { class: 'tag warn tip', title: PROT_TIP }, 'administracyjna') : null) },
      { key: 'count', label: 'Konta', sort: true, num: true, tip: 'Ile kont należy do grupy (wg Selly)' },
      { key: 'perm', label: 'Uprawnienia', tip: 'Skrót uprawnień z kopii panelu: ile tras ma „Tak” i ile z nich w obszarach ryzykownych (usuwanie, konfiguracja, płatności, konta)', cell: sumCell,
        value: g => ((S.data && S.data.summary[g.id]) || {}).yes || 0 },
    ],
    local: { searchFields: ['name'] },
    search: { placeholder: 'Szukaj grupy' },
    defaultSort: { key: 'name', dir: 'asc' },
    headActions: [el('a', { class: 'btn-secondary', href: '#/grupy?widok=macierz', id: 'ktgMatrix', title: 'Wszystkie grupy obok siebie: które trasy Selly ma każda grupa (z kopii panelu)' }, 'Macierz uprawnień'),
      el('button', { type: 'button', class: 'primary', id: 'ktgNew', title: 'Nowa grupa w Selly (potem nadaj jej uprawnienia)', onclick: newGroupDialog }, '+ Nowa grupa')],
    load: async (st, kind) => { const d = await loadData(!!(kind && (kind.manual || kind.background))); return { rows: d.groups, total: d.groups.length, syncedMs: d.ms }; },
    fresh: { source: 'Selly' },
    open: g => go('/grupy/' + g.id),
    empty: 'Selly nie pokazało żadnej grupy.',
  });
  return grpLv;
}
function newGroupDialog() {
  const inp = el('input', { type: 'text', id: 'ktgName', maxlength: '60', autocomplete: 'off', 'aria-label': 'Nazwa nowej grupy' });
  confirmDialog({ id: 'ktConfirm', title: 'Nowa grupa użytkowników', confirmLabel: 'Utwórz grupę w Selly', write: true, focus: 'cancel',
    body: el('div', null, el('label', { class: 'nat-field' }, 'Nazwa grupy', inp), el('p', { class: 'small muted' }, 'Nowa grupa nie ma uprawnień — nadasz je na karcie grupy.')),
    onConfirm: async ({ fail }) => {
      const name = inp.value.trim();
      if (name.length < 2) { fail('Podaj nazwę (co najmniej 2 znaki)'); return; }
      const r = await call('accounts:groupCreate', { name });
      if (!r.created && !r.replayed) { fail('Selly nie utworzyło grupy'); return; }
      S.data = null; flash('', 'Grupa utworzona'); go(r.id ? '/grupy/' + r.id : '/grupy');
    } });
  setTimeout(() => inp.focus(), 0);
}

// ─── Karta grupy ──────────────────────────────────────────────────────────
async function showGroup(root, gid) {
  const my = ++S.seq;
  root.replaceChildren(tabs('grupy'), el('div', { class: 'card' }, loadingBox('Wczytuję grupę z Selly…')));
  let d;
  try { [d] = await Promise.all([call('accounts:get', { groupId: gid }), loadData().catch(() => null)]); }
  catch (e) { if (my === S.seq) root.replaceChildren(tabs('grupy'), el('div', { class: 'card' }, errBox('Nie udało się wczytać grupy: ' + e.message, () => showGroup(root, gid)))); return; }
  if (my !== S.seq) return;
  const g = d.group, reload = () => { S.data = null; showGroup(root, gid); };
  const top = el('div', { class: 'ord-detail-top kt-top' }, el('a', { class: 'btn-secondary', href: '#/grupy', title: 'Lista grup' }, '← Wróć do listy'), el('span', { class: 'kt-gap' }),
    selly('?a=groups.view&id=' + encodeURIComponent(gid)));
  const head = el('div', { class: 'card kt-head' }, el('h2', { id: 'ktGrpTitle' }, g.name, d.protected ? el('span', { class: 'tag warn tip', title: PROT_TIP }, 'administracyjna') : null),
    el('div', { class: 'ord-facts kt-facts' }, fact('Konta', String(g.count == null ? d.members.length : g.count), 'Ile kont należy do grupy (wg Selly)')));
  const nameSec = section({ id: 'ktgNameSec', title: 'Nazwa', view: () => el('p', null, g.name), canEdit: d.renamable,
    why: 'Selly nie pokazuje formularza zmiany nazwy tej grupy — zmień ją w Selly ↗',
    form: () => { const i = el('input', { type: 'text', id: 'ktgRename', value: g.name, maxlength: '60', autocomplete: 'off', 'aria-label': 'Nazwa grupy' });
      return { node: el('label', { class: 'nat-field' }, 'Nazwa grupy', i), params: () => (i.value.trim().length < 2 ? (i.focus(), null) : { groupId: gid, name: i.value.trim(), expectName: g.name }) }; },
    preview: { action: 'accounts:groupRename', title: 'Zmiana nazwy grupy', label: 'Zmień nazwę w Selly' }, save: { action: 'accounts:groupRename' },
    after: (r, fail) => { if (r.changed || r.replayed) { flash('', r.verified || r.replayed ? 'Nazwa zmieniona' : 'Wysłano — sprawdź w Selly'); reload(); } else fail(r.note || 'Selly nie zmieniło nazwy'); } });
  const members = el('section', { class: 'card ord-sec kt-sec', id: 'ktgMembers' },
    el('div', { class: 'ord-sec-head card-head' }, el('h3', { class: 'tip', title: 'Konta w tej grupie. Konto dodasz lub usuniesz z grupy na karcie konta (sekcja „Grupy uprawnień”).' }, 'Konta w grupie ', el('span', { class: 'ord-count' }, String(d.members.length)))),
    d.members.length ? el('ul', { class: 'kt-members' }, d.members.map(m => el('li', null, el('a', { href: '#/admini/' + m.id, title: 'Karta konta — tu zmienisz jego grupy' }, m.login), m.name ? el('span', { class: 'small muted' }, ' ' + m.name) : null)))
      : emptyState({ text: 'Grupa nie ma kont.', hint: 'Konto dodasz do grupy na karcie konta.' }));
  const s = L.summaryParts(d.summary);
  const perms = el('section', { class: 'card ord-sec kt-sec', id: 'ktgPerms' },
    el('div', { class: 'ord-sec-head card-head' }, el('h3', { class: 'tip', title: 'Uprawnienia grupy do tras panelu Selly' }, 'Uprawnienia'),
      el('a', { class: 'btn-primary', href: '#/uprawnienia/' + gid, id: 'ktgPermsEdit', title: 'Edytor uprawnień: wyszukiwanie, cały moduł Tak / Nie, „Jak inna grupa”, podgląd zmian przed zapisem' }, 'Edytuj uprawnienia')),
    s ? el('div', null, el('p', null, s.text, ' · ', el('span', { class: 'small muted' }, 'stan z kopii panelu')),
      s.risky.length ? el('p', { class: 'kt-risks' }, 'Ryzykowne z „Tak”: ', s.risky.map(r => el('span', { class: 'tag warn tip', title: r.tip }, r.label + ' ' + r.n))) : el('p', { class: 'small muted' }, 'Brak „Tak” w obszarach ryzykownych.'))
      : el('p', { class: 'small muted' }, 'Panel nie ma jeszcze kopii uprawnień tej grupy — otwórz edytor, wczyta je z Selly.'));
  const canDel = (g.count === 0 && !d.members.length) && g.deletable;
  const delBtn = el('button', { type: 'button', class: 'danger', id: 'ktgDelete', disabled: canDel ? null : true,
    title: canDel ? 'Trwale usuwa pustą grupę w Selly (wymaga wpisania nazwy)' : g.count ? 'Usunąć można tylko pustą grupę — najpierw przenieś konta' : 'Selly nie pokazuje przycisku usuwania tej grupy',
    onclick: async () => {
      try {
        const pv = await call('accounts:groupDelete', { groupId: gid, dryRun: true });
        await confirmDialog({ id: 'ktConfirm', title: 'Usunąć grupę „' + pv.name + '”?', danger: true, write: true, confirmLabel: 'Usuń grupę', body: 'Pusta grupa zostanie trwale usunięta w Selly razem z jej uprawnieniami.',
          typed: { text: pv.name, label: 'Wpisz nazwę „' + pv.name + '”, aby potwierdzić' },
          onConfirm: async ({ fail }) => { const r = await call('accounts:groupDelete', { groupId: gid, confirm: pv.name }); if (!r.deleted && !r.replayed) { fail('Selly nie usunęło grupy'); return; } S.data = null; flash('', 'Grupa usunięta'); go('/grupy'); } });
      } catch (e) { flash('', 'Nie udało się: ' + e.message, 'error'); }
    } }, 'Usuń grupę…');
  root.replaceChildren(tabs('grupy'), top, head, nameSec, members, perms,
    el('details', { class: 'card kt-danger' }, el('summary', { title: 'Operacje nieodwracalne' }, 'Usuwanie grupy'), el('div', { class: 'kt-access' }, delBtn)));
}

// ─── Macierz uprawnień (moduły × grupy, z kopii panelu — bez zapytań do Selly) ─────────
async function showMatrix(root) {
  const my = ++S.seq;
  root.replaceChildren(tabs('grupy'), el('div', { class: 'card' }, loadingBox('Wczytuję kopię uprawnień grup…', { variant: 'table' })));
  let data;
  try {
    data = await loadData();
    const got = await Promise.all(data.groups.map(g => call('perms:cached', { groupId: g.id }).then(c => [g.id, c], () => [g.id, null])));
    S.cached = Object.fromEntries(got);
  } catch (e) { if (my === S.seq) root.replaceChildren(tabs('grupy'), el('div', { class: 'card' }, errBox('Nie udało się wczytać: ' + e.message, () => showMatrix(root)))); return; }
  if (my !== S.seq) return;
  const groups = data.groups, gids = groups.map(g => g.id), mx = L.buildMatrix(groups, S.cached);
  const st = { q: '', risky: false, diff: false, open: new Set() };
  const body = el('div', { id: 'ktmBody' });
  const search = el('input', { type: 'search', id: 'ktmSearch', placeholder: 'Szukaj trasy, opisu, modułu', 'aria-label': 'Szukaj w uprawnieniach',
    title: 'Szuka w kluczach tras (np. zamowienia.usun), opisach z Selly i nazwach modułów', oninput: ev => { st.q = ev.target.value; render(); } });
  const tog = (id, label, tip, key) => el('label', { class: 'kt-check tip', title: tip }, el('input', { type: 'checkbox', id, onchange: ev => { st[key] = ev.target.checked; render(); } }), ' ', label);
  const cell = (r, g) => { const v = r.cells[g]; return el('td', { class: 'kt-c ' + (v === 'Tak' ? 'yes' : v === 'Nie' ? 'no' : 'unk'), title: groupName(g) + ': ' + (v || 'brak w kopii panelu') },
    el('a', { href: '#/uprawnienia/' + g + '?q=' + encodeURIComponent(r.key), 'aria-label': groupName(g) + ' — ' + r.key + ': ' + (v || 'nieznane') + ' (otwórz w edytorze)' }, v === 'Tak' ? '✓' : v === 'Nie' ? '·' : '?')); };
  function render() {
    const mods = L.filterMatrix(mx, gids, st), auto = !!(st.q || st.risky || st.diff);
    if (!mods.length) { body.replaceChildren(emptyState({ text: mx.modules.length ? 'Nic nie pasuje do wyszukiwania i filtrów.' : 'Panel nie ma jeszcze kopii uprawnień żadnej grupy.', hint: mx.modules.length ? null : 'Otwórz edytor uprawnień grupy — wczyta jej uprawnienia z Selly.' })); return; }
    body.replaceChildren(el('div', { class: 'table-wrap kt-mx-wrap' }, el('table', { class: 'kt-mx', id: 'ktmTable' },
      el('thead', null, el('tr', null, el('th', { title: 'Moduł Selly i trasa (klucz uprawnienia)' }, 'Moduł / trasa'), groups.map(g => el('th', { class: 'kt-gh', title: 'Grupa „' + g.name + '”' + (isProt(g.id) ? ' — ' + PROT_TIP : '') },
        el('a', { href: '#/grupy/' + g.id }, g.name))))),
      mods.map(m => {
        const open = auto || st.open.has(m.module);
        return el('tbody', { 'data-module': m.module },
          el('tr', { class: 'kt-mod' }, el('th', { scope: 'rowgroup' }, el('button', { type: 'button', class: 'ghost small', 'aria-expanded': open ? 'true' : 'false', title: open ? 'Zwiń moduł' : 'Pokaż trasy modułu',
            onclick: () => { if (st.open.has(m.module)) st.open.delete(m.module); else st.open.add(m.module); render(); } }, (open ? '▾ ' : '▸ ') + m.title), ' ', el('code', { class: 'small muted' }, m.module)),
            groups.map(g => { const c = m.counts[g.id]; return el('td', { class: 'kt-cnt' + (c.known && c.yes === c.known ? ' all' : !c.yes ? ' none' : ''), title: groupName(g.id) + ': „Tak” w ' + c.yes + ' z ' + c.known + ' tras modułu (w kopii panelu)' },
              el('a', { href: '#/uprawnienia/' + g.id + '?q=' + encodeURIComponent(m.module), title: 'Edytuj cały moduł „' + m.title + '” w grupie „' + g.name + '” (Tak / Nie dla całego modułu w edytorze)' }, c.known ? c.yes + '/' + c.known : '?')); })),
          open ? m.rows.map(r => el('tr', null, el('td', { class: 'kt-key' }, el('code', null, r.key), r.risk.map(id => { const k = L.RISKS.find(x => x.id === id); return el('span', { class: 'tag warn tip', title: k.tip }, k.label); }),
            r.desc ? el('div', { class: 'small muted' }, r.desc) : null), gids.map(g => cell(r, g)))) : null);
      }))));
  }
  const miss = mx.missing.length ? el('div', { class: 'notice info' }, 'Bez kopii uprawnień (kolumny „?”): ', mx.missing.map(g => el('a', { href: '#/uprawnienia/' + g, class: 'chip', title: 'Otwórz edytor — wczyta uprawnienia tej grupy z Selly' }, groupName(g))), ' — otwórz edytor, aby je wczytać.') : null;
  root.replaceChildren(tabs('grupy'),
    pageToolbar({ title: 'Macierz uprawnień', sub: 'Grupy obok siebie (stan z kopii panelu, bez odpytywania Selly). ✓ = Tak, · = Nie. Kliknięcie otwiera edytor tej grupy.',
      actions: [el('a', { class: 'btn-secondary', href: '#/grupy' }, '← Lista grup')] }),
    el('div', { class: 'card' }, el('div', { class: 'kt-mx-bar' }, search, tog('ktmRisky', 'Tylko ryzykowne', 'Tylko trasy z obszarów ryzykownych (usuwanie, konfiguracja, płatności, konta), które ma choć jedna grupa', 'risky'),
      tog('ktmDiff', 'Tylko różnice', 'Tylko trasy, w których grupy mają różne ustawienia', 'diff')), miss || '', body));
  render();
}

// ─── Widoki (trasy #/admini… i #/grupy…) ───────────────────────────────────
function mountKonta(root, params) {
  S.root = root;
  if (!isAdmin()) { denied(root); return; }
  const id = (params && params.parts && params.parts[0]) || '';
  if (id === 'nowe') { showNewAccount(root); return; }
  if (/^\d{1,12}$/.test(id)) { showAccount(root, id); return; }
  ++S.seq;
  const lv = accountsList();
  root.replaceChildren(tabs('konta'), lv.node);
  lv.mount(params && params.query);
}
function mountGrupy(root, params) {
  S.root = root;
  if (!isAdmin()) { denied(root); return; }
  const id = (params && params.parts && params.parts[0]) || '';
  if (/^\d{1,12}$/.test(id)) { showGroup(root, id); return; }
  if (params && params.query && params.query.get('widok') === 'macierz') { showMatrix(root); return; }
  ++S.seq;
  const lv = groupsList();
  root.replaceChildren(tabs('grupy'), lv.node);
  lv.mount(params && params.query);
}
// wyjście czyści kontener (te same id zakładek / sekcji w obu trasach — bez duplikatów w dokumencie)
const stop = () => { S.seq++; S.dirty = false; if (accLv) accLv.stop(); if (grpLv) grpLv.stop(); if (S.root) S.root.replaceChildren(); };
export const views = {
  admini: { id: 'admini', title: 'Konta i uprawnienia', routes: ['', '<id>', 'nowe'], mount: mountKonta, unmount: stop },
  grupy: { id: 'grupy', title: 'Grupy użytkowników', routes: ['', '<id>'], mount: mountGrupy, unmount: stop },
};
