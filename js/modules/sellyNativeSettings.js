// Wspólny ekran „strona ustawień” Selly (etap 2, docs/selly-embed.md → „Tryb strona ustawień”): sekcje z polami formularza Selly,
// edycja tylko pól dozwolonych (allowlista w extension/lib/sellyNative.js), zmiany „było → będzie” w pasku zapisu, zapis jednym kliknięciem; okno tylko przy ryzyku wskazanym przez serwer (saveOrAsk).
// Pola poufne (hasła, klucze, SMTP…) Worker maskuje po stronie serwera — tu widać tylko „••• (ustawione)” / „(puste)”, bez edycji.
// Użycie: createSettings({ id, title, screen, a, intro? }) → moduł panelu (mount / unmount), tak jak createNative.
import { el, loadingBox } from '../core/ui.js?v=56c844f7';
import { confirmDialog, askConfirm } from '../core/confirm.js?v=56c844f7';
import { addLeaveGuard } from '../core/router.js?v=56c844f7';
import { sellyCall, isRawName, prettyName, tidyLabel, nativeErrTitle, sellyDrift, driftTable, putValues, lostNote, showConflict, unsureNote, saveOrAsk, changeList, SAVE_TIP } from './sellyNative.js?v=56c844f7';
import { ctx } from '../core/client.js?v=56c844f7';
import { nativeWriteGate } from '../lib/panelAuth.js?v=56c844f7';
import { sellyUrl } from './_placeholder.js?v=56c844f7';
import { invalidate } from '../core/cache.js?v=56c844f7';

/** cfg: { id, title, screen (klucz w SCREENS), a (trasa strony w Selly), intro? (krótki opis ekranu), links?: [{ href:'#/…', label, tip }] (powiązane widoki panelu),
 *        rowRemove?: { noun: 'status' } — przy sekcjach z polem usun[n] przycisk „Usuń” (tylko administrator; serwer: native:delete, ekran z del.row),
 *        dicts?: true — po zapisie odświeża słowniki panelu (statusy, formy dostawy / płatności: res:*, orders:meta) } */
export function createSettings(cfg) {
  let root = null, seq = 0, open = {}, pick = '', pickQ = '', sq = {};   // sq: parametry wyszukiwania / strony (cfg.search)   // pick: wybrana kategoria sklepu (cfg.picker)
  const sellyLink = (label, tip) => el('a', { href: sellyUrl('', '?a=' + cfg.a), target: '_blank', rel: 'noopener', class: 'btn-link', id: 'cfgSelly', title: tip || 'Otwiera ten sam ekran w panelu Selly, w nowej karcie' }, label);

  // Stan wyszukiwania strony (t, s, o, p) w adresie (cfg.search): odświeżenie karty i wysłany link wracają do tej samej strony wyników.
  const SQ_KEYS = ['t', 's', 'o', 'p'];
  function readSq() { const qs = new URLSearchParams(location.hash.split('?')[1] || ''), o = {}; for (const k of SQ_KEYS) { const v = qs.get(k); if (v) o[k] = v.slice(0, 100); } return o; }
  function writeSq() { const qs = new URLSearchParams(sq).toString(); try { history.replaceState(history.state, '', location.pathname + location.search + '#/' + cfg.id + (qs ? '?' + qs : '')); } catch (e) { /* adres bez zmian */ } }

  // Niezapisane zmiany: strażnik wyjścia (router, zamknięcie karty) i pytanie przed każdym wczytaniem strony od nowa (odśwież, kategoria, wyszukiwanie, strona)
  let mine = () => ({}), guarded = null;   // mine() → zmienione ustawienia { nazwa: wartość }; guarded: adres, o który router już zapytał
  const LEAVE = 'Masz niezapisane zmiany (' + cfg.title + '). Opuścić bez zapisywania?';
  const isDirty = () => !!root && Object.keys(mine()).length > 0;
  addLeaveGuard(() => (isDirty() ? (guarded = location.hash, LEAVE) : null));
  const mayDrop = async () => !isDirty() || await askConfirm('Masz niezapisane zmiany (' + cfg.title + '). Wczytać stronę od nowa? Zmiany znikną.', { title: 'Porzucić zmiany?', confirmLabel: 'Porzuć zmiany' });

  async function mount(host) {
    // klik w menu przy adresie z parametrami (wyszukiwanie): router nie widzi zmiany adresu, więc pytamy tutaj
    const ask = root === host && isDirty() && guarded !== location.hash;
    guarded = null;
    if (ask && !await mayDrop()) { if (cfg.search) writeSq(); return; }
    start(host);
  }
  function start(host) { root = host; root.classList.add('nat-mod'); open = {}; pick = ''; pickQ = ''; sq = cfg.search ? readSq() : {}; load(); }
  function unmount() { seq++; root = null; mine = () => ({}); }

  const RO_TIP = 'Tego ekranu nie zmieniasz z panelu OSA — ' + (cfg.roReason || 'Selly nie udostępnia tu bezpiecznego zapisu albo nie został on jeszcze sprawdzony na prawdziwym Selly') + '. Kliknij, aby otworzyć go w Selly (nowa karta) i tam wprowadzić zmiany.';
  // h2 jest ukryty (tytuł strony pokazuje nagłówek panelu) — plakietka „tylko podgląd” stoi w linii opisu, pierwsza
  const toolbar = (sub, extra, canSave) => el('div', { class: 'page-toolbar' }, el('div', { class: 'pt-title' }, el('h2', null, cfg.title),
    sub || canSave === false ? el('div', { class: 'sub' }, canSave === false ? el('span', { class: 'nat-ro tip', id: 'cfgRo', tabindex: '0', title: RO_TIP.replace(/ Kliknij.*$/, ' Zmiany wprowadzisz w Selly: przycisk „Zmień w Selly ↗”.') }, 'tylko podgląd') : null, sub || null) : null),
    el('div', { class: 'pt-actions' }, extra, (cfg.links || []).filter(l => /^#\/[\w/-]+$/.test(l.href)).map(l => el('a', { href: l.href, class: 'btn-secondary', title: l.tip || null }, l.label)), sellyLink(canSave === false ? 'Zmień w Selly ↗' : 'Otwórz w Selly ↗',
      canSave === false ? 'Tego ekranu nie zmieniasz z panelu OSA — otwiera go w panelu Selly, w nowej karcie' : null)));

  function errorBox(r) {
    const title = nativeErrTitle(r.code);
    return el('div', { class: 'card nat-err', id: 'cfgErr', role: 'alert' }, el('p', null, el('strong', null, title)), el('p', { class: 'muted' }, r.error || 'Nieznany błąd'),
      el('div', { class: 'nat-actions' }, sellyLink('Otwórz w Selly ↗'), el('button', { type: 'button', class: 'secondary', onclick: () => load(), title: 'Pobiera dane z Selly ponownie' }, '↻ Odśwież')));
  }

  let r0 = null;   // ostatnio odczytane dane (nazwa parametru wyboru, lista kategorii)
  const query = d => (cfg.search ? (Object.keys(sq).length ? { query: { ...sq } } : {}) : cfg.picker && pick && d && d.qk ? { query: { [d.qk]: pick } } : cfg.picker && pick ? { query: { id: pick } } : {});
  async function load(message) {
    if (!root) return;
    const my = ++seq;
    root.replaceChildren(toolbar(''), loadingBox('Pobieram ustawienia z Selly…'));
    const r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'settings', ...query(r0) });
    if (my !== seq || !root) return;
    if (!r.ok) { root.replaceChildren(toolbar('', null), errorBox(r)); return; }
    r0 = r.data;
    paint(r.data, message);
  }
  const fieldsOf = d => d.sections.flatMap(s => s.fields), byName = n => fieldsOf(r0 || { sections: [] }).find(f => f.name === n) || { name: n };
  const names = list => list.map(n => labelOf(byName(n))).join(', ');
  /** Komunikat nad formularzem bez przerysowania (wpisane wartości zostają); fokus na komunikacie — okno potwierdzenia jest już zamknięte. */
  function showMsg(node) { if (!root) return; const old = root.querySelector('#cfgMsg'); if (old) old.remove(); const t = root.querySelector('.page-toolbar'); if (t) t.after(node); else root.prepend(node); node.focus(); }

  /**
   * Strona od nowa z Selly bez utraty niezapisanych zmian. Najpierw odczyt, potem przerysowanie — gdy odczyt się nie uda, formularz zostaje.
   * seen = wartości, które użytkownik już widział; left() = co zostaje niezapisane; m = komunikat wyniku.
   */
  async function reloadKeep(m, seen, left = mine) {
    if (!Object.keys(left()).length) { await load(m); return; }
    const my = ++seq, r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'settings', ...query(r0) });
    if (my !== seq || !root) return;
    if (!r.ok || !r.data.canSave) { m.append(el('p', { class: 'muted' }, 'Nie udało się odświeżyć ustawień z Selly' + (r.ok ? '' : ': ' + (r.error || 'błąd')) + '. Twoje niezapisane zmiany są nadal w formularzu.')); showMsg(m); return; }
    const keep = left(), rows = sellyDrift(seen, fieldsOf(r.data), keep).filter(x => x.mine != null);
    if (rows.length) m.append(el('p', null, 'Uwaga: te ustawienia mają w Selly inną wartość niż wpisana przez Ciebie. Zanim zapiszesz, porównaj:'), driftTable(rows, labelOf));
    r0 = r.data; paint(r.data, m, keep);
  }
  const conflict = (changes, orig) => { const my = seq; return showConflict({ p: 'cfg', msg: (cls, ...kids) => msg(kids, cls), show: showMsg, orig, changes, mine: () => mine(), labelOf, fields: fieldsOf,
    read: () => sellyCall({ op: 'read', screen: cfg.screen, view: 'settings', ...query(r0) }), alive: () => !!root && my === seq, reload: async () => { if (await mayDrop()) load(); },
    paint: (d, m, keep) => { r0 = d; paint(d, m, keep); } }); };

  /** Podpis ustawienia: z Selly, a gdy Selly podało tylko nazwę pola („position_auctions”) — w czytelnej postaci. */
  const labelOf = f => (isRawName(f.label, f.name) ? prettyName(f.name) : tidyLabel(f.label));
  const shownValue = f => f.type === 'secret' ? f.value
    : f.type === 'select' || f.type === 'radio' ? (((f.options || []).find(o => o.value === f.value) || {}).text || f.value)
    : f.type === 'checkbox' ? (f.value ? 'włączone' : 'wyłączone') : f.value;

  function control(f) {
    const id = 'cfgF_' + f.name.replace(/[^\w]/g, '_'), common = { 'data-field': f.name, id, title: f.help || f.label };
    if (f.type === 'select') return el('select', common, f.options.map(o => el('option', { value: o.value, selected: o.value === f.value || null }, o.text)));
    if (f.type === 'radio') return el('div', { class: 'cfg-radios', role: 'radiogroup', 'aria-label': f.label }, f.options.map(o => el('label', { class: 'nat-check' },
      el('input', { type: 'radio', name: 'cfgR_' + f.name, value: o.value, 'data-field': f.name, checked: o.value === f.value || null }), ' ' + o.text)));
    if (f.type === 'checkbox') return el('label', { class: 'nat-check' }, el('input', { type: 'checkbox', 'data-field': f.name, 'data-on': f.onValue, id, checked: f.checked || null }), ' ' + (f.checked ? 'włączone' : 'wyłączone'));
    if (f.type === 'textarea') return el('textarea', { ...common, rows: 3 }, f.value);
    return el('input', { ...common, type: 'text', value: f.value });
  }

  function row(f) {
    const forId = f.editable && ['text', 'select', 'textarea'].includes(f.type || 'text') ? 'cfgF_' + f.name.replace(/[^\w]/g, '_') : null;   // etykieta połączona z polem (label for)
    const lbl = el(forId ? 'label' : 'span', { for: forId, class: 'cfg-lbl' + (f.help || f.danger ? ' tip' : ''), title: [f.help, f.danger ? 'Ustawienie wysokiego ryzyka (koszty, ceny, stawki albo e-maile do klientów) — zapis wymaga dodatkowego potwierdzenia.' : ''].filter(Boolean).join(' ') || (f.editable ? 'Możesz zmienić to ustawienie z panelu OSA' : f.secret ? 'Dane poufne — panel ich nie pokazuje i nie zmienia' : 'Tylko do podglądu — zmiana w Selly') }, labelOf(f), f.danger ? el('span', { class: 'cfg-risk', 'aria-label': 'wysokie ryzyko' }, ' ⚠') : null);
    const body = f.editable ? control(f)
      : el('span', { class: 'cfg-val' + (f.secret ? ' cfg-secret' : ''), title: f.secret ? 'Wartość ukryta z powodów bezpieczeństwa' : 'Tylko do podglądu' }, shownValue(f) || '—');
    return el('div', { class: 'cfg-row' + (f.editable ? ' cfg-edit' : ''), 'data-name': f.name }, lbl, body);
  }

  /** keep: wartości wpisane wcześniej przez użytkownika (po odświeżeniu z Selly) — wracają na formularz jako niezapisane zmiany. */
  function paint(d, message, keep) {
    const orig = {};
    for (const s of d.sections) for (const f of s.fields) if (f.editable) orig[f.name] = f.value;
    let base = new Map();   // wartości kontrolek tuż po zbudowaniu: nietknięte pole nigdy nie jest „zmianą” (przeglądarka normalizuje np. końce linii i listy bez pasującej opcji)
    const collect = () => {
      const ch = {};
      if (!root) return ch;
      for (const i of root.querySelectorAll('[data-field]')) {
        const n = i.dataset.field;
        if (i.type === 'radio') { if (i.checked && i.value !== orig[n]) ch[n] = i.value; continue; }
        const v = i.type === 'checkbox' ? (i.checked ? i.dataset.on : '') : i.value;
        if (v !== orig[n] && v !== base.get(i)) ch[n] = v;
      }
      return ch;
    };
    mine = collect;
    const tip0 = 'Najpierw zmień któreś z ustawień';
    const save = el('button', { type: 'button', class: 'primary', id: 'cfgSave', 'data-save-key': '', write: nativeWriteGate(cfg.screen), disabled: true, title: tip0 }, 'Zapisz w Selly');
    const chgs = changeList('cfgChgs'), shown = (f, v) => shownValue({ ...f, value: v });
    // pasek zapisu przyklejony u dołu — widoczny tylko przy rzeczywistej zmianie (ze stanem „Zmieniono: N” i „Cofnij zmiany”)
    const chg = el('span', { class: 'nat-chg', id: 'cfgChg', 'aria-live': 'polite' });
    const undo = el('button', { type: 'button', class: 'ghost', id: 'cfgUndo', title: 'Przywraca wartości odczytane z Selly (nic nie jest wysyłane)', onclick: () => {
      for (const i of root.querySelectorAll('#cfgForm [data-field]')) {
        const o = orig[i.dataset.field]; if (o == null) continue;
        if (i.type === 'radio') i.checked = i.value === o; else if (i.type === 'checkbox') i.checked = o !== ''; else i.value = o;
      }
      sync(); save.focus();
    } }, 'Cofnij zmiany');
    const bar = d.canSave ? el('div', { class: 'nat-savebar cfg-actions', hidden: true }, chgs.node, chg, undo, save) : null;
    const sync = () => {
      const ch = collect(), n = Object.keys(ch).length;
      chgs.set(Object.keys(ch).map(k => { const f = byName(k); return { label: labelOf(f), before: shown(f, orig[k]), after: shown(f, ch[k]) }; }));
      save.disabled = !n; save.title = n ? SAVE_TIP : tip0;
      if (bar) bar.hidden = !n;
      chg.textContent = n ? 'Zmieniono: ' + n + ' ' + (n === 1 ? 'ustawienie' : n < 5 ? 'ustawienia' : 'ustawień') : '';
    };
    let busy = false;   // zapis w drodze — drugi klik nic nie wysyła
    save.addEventListener('click', async () => { if (busy) return; busy = true; const t = save.textContent; save.textContent = 'Zapisuję…'; save.setAttribute('aria-busy', 'true'); try { await confirmSave(collect(), orig); } finally { busy = false; save.textContent = t; save.removeAttribute('aria-busy'); } });
    const many = d.sections.length > 1;
    const secs = d.sections.map((s, i) => {
      const ne = s.fields.filter(f => f.editable).length;
      const det = el('details', { class: 'cfg-sec card', 'data-sec': s.title, open: (open[s.title] != null ? open[s.title] : (!many || i === 0 || ne > 0)) || null },
        el('summary', { title: 'Rozwija / zwija sekcję „' + s.title + '”' }, el('span', { class: 'cfg-sec-t' }, s.title),
          el('span', { class: 'muted cfg-sec-n', title: ne ? 'Liczba ustawień, które możesz zmienić z panelu OSA' : 'Wszystkie ustawienia w tej sekcji są tylko do podglądu' },
            s.fields.length + ' · ' + (ne ? ne + ' do edycji' : 'podgląd'))),
        el('div', { class: 'cfg-rows' }, s.fields.map(row)), rowRemove(s));
      det.addEventListener('toggle', () => { open[s.title] = det.open; });
      return det;
    });
    const info = !d.canSave ? el('div', { class: 'card cfg-note', id: 'cfgReadonly' }, el('p', { class: 'muted' }, (d.note ? d.note + ' ' : '') + 'Ten ekran jest tylko do podglądu — wartości poufne są ukryte.'),
      el('p', null, sellyLink('Zmień w Selly ↗', 'Tego ekranu nie zmieniasz z panelu OSA — otwiera go w panelu Selly, w nowej karcie'))) : (d.note ? el('p', { class: 'muted cfg-intro' }, d.note) : null);
    root.replaceChildren(
      toolbar(d.canSave ? 'Ustawienia na żywo z Selly — zmieniasz tylko oznaczone pola' : 'Podgląd ustawień z Selly',
        el('button', { type: 'button', class: 'secondary', id: 'cfgRefresh', title: 'Pobiera ustawienia z Selly ponownie', onclick: async () => { if (await mayDrop()) load(); } }, '↻ Odśwież'), d.canSave),
      message || null, picker(d), searchBar(d), cfg.intro ? el('p', { class: 'muted cfg-intro' }, cfg.intro) : null, info,
      d.missing ? el('div', { class: 'card nat-err', id: 'cfgNoForm' }, el('p', null, 'Formularz w Selly wygląda inaczej niż oczekiwano — ekran niedostępny. Użyj panelu Selly.')) : null,
      el('div', { id: 'cfgForm', oninput: sync, onchange: sync }, secs),
      bar);
    base = new Map([...root.querySelectorAll('#cfgForm [data-field]')].filter(i => i.type !== 'radio').map(i => [i, i.type === 'checkbox' ? (i.checked ? i.dataset.on : '') : i.value]));
    if (keep) {
      const lost = putValues(root.querySelector('#cfgForm'), keep);
      sync();
      if (message) message.append(lostNote(lost, keep, n => labelOf(byName(n))));
    }
    if (message) message.focus();   // wynik zapisu: fokus na komunikacie (okno potwierdzenia już zamknięte, przycisk przerysowany)
  }

  /** Wyszukiwanie i strony (cfg.search): pola formularza GET Selly (d.filters: szukany tekst, zakres, kolejność) + liczba stron (d.pages). Zmiana wczytuje stronę od nowa. */
  function searchBar(d) {
    if (!cfg.search || !d || !Array.isArray(d.filters)) return null;
    const page = Number(sq.p) || 1, pages = Number(d.pages) || 1;
    const go = async (patch) => {
      if (!await mayDrop()) { for (const i of root ? root.querySelectorAll('#cfgSearch select') : []) i.value = i.dataset.was; return; }   // rezygnacja: filtr wraca do stanu listy
      sq = { ...sq, ...patch }; for (const k of Object.keys(sq)) if (sq[k] === '' || sq[k] == null) delete sq[k]; writeSq(); load();
    };
    const ctl = f => {
      if (f.type === 'select') {
        const s = el('select', { id: 'cfgS_' + f.name, 'data-q': f.name, title: f.name === 's' ? 'Które teksty pokazać' : 'Kolejność tekstów' }, (f.options || []).map(o => el('option', { value: o.value, selected: o.value === (sq[f.name] != null ? sq[f.name] : f.value) || null }, o.text)));
        s.dataset.was = s.value;
        s.addEventListener('change', () => go({ [f.name]: s.value, p: '' }));
        return s;
      }
      return el('input', { type: 'search', id: 'cfgS_' + f.name, 'data-q': f.name, value: sq[f.name] != null ? sq[f.name] : (f.value || ''), maxlength: 100, placeholder: 'Szukaj po tekście lub kluczu…', title: 'Szuka w tekstach sklepu (po polsku i po angielsku); Enter albo „Szukaj” uruchamia wyszukiwanie' });
    };
    const fields = d.filters.map(ctl), text = fields.find(x => x.type === 'search');
    const find = el('button', { type: 'button', class: 'secondary', id: 'cfgFind', title: 'Pobiera z Selly teksty pasujące do wpisanej frazy', onclick: () => go({ t: text ? text.value.trim() : '', p: '' }) }, 'Szukaj');
    if (text) text.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); find.click(); } });
    const pager = pages > 1 ? el('span', { class: 'nat-pager', id: 'cfgPager' },
      el('button', { type: 'button', class: 'secondary', disabled: page <= 1 || null, title: 'Poprzednia strona', onclick: () => go({ p: String(page - 1) }) }, '‹ Poprzednia'),
      el('span', { class: 'muted' }, ' Strona ' + page + ' z ' + pages + ' '),
      el('button', { type: 'button', class: 'secondary', disabled: page >= pages || null, title: 'Następna strona', onclick: () => go({ p: String(page + 1) }) }, 'Następna ›')) : null;
    return el('div', { class: 'card cfg-pick', id: 'cfgSearch' }, fields, ' ', find, ' ', pager, el('p', { class: 'muted' }, 'Zapisz zmiany przed przejściem do innej strony wyników — panel przypomni, jeśli zapomnisz.'));
  }

  /** Wybór kategorii sklepu (cfg.picker): wyszukiwarka po nazwie + lista; zmiana wczytuje formularz mapowania tej kategorii. */
  function picker(d) {
    if (!cfg.picker || !d || !Array.isArray(d.choices) || !d.choices.length) return null;
    const sel = el('select', { id: 'cfgPick', 'aria-label': 'Kategoria sklepu', title: 'Kategoria sklepu, której mapowanie edytujesz' });
    const fill = q => {
      const w = String(q || '').trim().toLowerCase(), list = d.choices.filter(c => !w || c.text.toLowerCase().includes(w)).slice(0, 200);
      if (!w && pick && !list.some(c => c.id === pick)) list.push(...d.choices.filter(c => c.id === pick));   // bieżąca kategoria zawsze na liście (nie tylko w pierwszych 200)
      sel.replaceChildren(el('option', { value: '' }, 'Domyślne mapowanie (kategoria 0)'), ...list.map(c => el('option', { value: c.id, selected: c.id === pick || null }, c.text || ('kategoria ' + c.id))));
    };
    fill(pickQ);
    const q = el('input', { type: 'search', id: 'cfgPickQ', placeholder: 'Szukaj kategorii sklepu…', value: pickQ, title: 'Zawęża listę kategorii sklepu do pasujących nazw' });
    q.addEventListener('input', () => { pickQ = q.value; fill(pickQ); });
    sel.addEventListener('change', async () => {
      const want = sel.value;
      if (!await mayDrop()) { pickQ = q.value = ''; fill(''); return; }   // rezygnacja: na liście zostaje kategoria, której formularz jest na ekranie
      pick = want; load();
    });
    return el('div', { class: 'card cfg-pick' }, el('label', { for: 'cfgPickQ' }, 'Kategoria sklepu '), q, ' ', sel);
  }

  /** Przycisk „Usuń” pod sekcją wiersza słownika (tylko administrator, tylko gdy Selly pokazuje pole usun[n] tego wiersza). */
  function rowRemove(s) {
    if (!cfg.rowRemove || !(ctx.boot && ctx.boot.isAdmin)) return null;
    const m = s.fields.map(f => /^usun\[(\d{1,12})\]$/.exec(f.name)).find(Boolean);
    if (!m) return null;
    const noun = cfg.rowRemove.noun || 'wiersz';
    return el('div', { class: 'nat-actions cfg-rowdel' }, el('button', { type: 'button', class: 'secondary danger', 'data-rowdel': m[1], title: 'Usuwa ten ' + noun + ' z Selly (tylko administrator panelu, po potwierdzeniu)', onclick: () => confirmRowDelete(m[1]) }, 'Usuń ' + noun + '…'));
  }
  async function confirmRowDelete(n) {
    const pre = await sellyCall({ op: 'delete', screen: cfg.screen, id: n, dryRun: true });
    if (!pre.ok) { showMsg(msg(pre.error || 'Nie udało się przygotować usuwania', 'nat-err')); return; }
    const noun = (cfg.rowRemove && cfg.rowRemove.noun) || 'wiersz';
    confirmDialog({ id: 'cfgDelConfirm', title: 'Usunąć ' + noun + ' z Selly?', danger: true, confirmLabel: 'Usuń', focus: 'cancel',
      body: el('div', null, el('p', null, 'Zostanie usunięty ' + noun + (pre.data.label ? ': „' + pre.data.label + '”' : ' nr ' + n) + '.'), pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null, el('p', null, el('strong', null, 'Tego nie można cofnąć.'))),
      onConfirm: async ({ close }) => {
        const r = await sellyCall({ op: 'delete', screen: cfg.screen, id: n });
        close();
        if (cfg.dicts) { invalidate('res:'); invalidate('orders:meta'); }
        if (!r.ok) { showMsg(msg('Usuwanie nie powiodło się: ' + (r.error || 'błąd') + unsureNote(r), 'nat-err')); return; }
        // zmiany w pozostałych wierszach zostają; pola usuniętego wiersza (nazwa[n]) znikają razem z nim
        await reloadKeep(msg(el('p', null, 'Usunięto w Selly i sprawdzono: wiersza już nie ma.'), 'nat-ok'), Object.fromEntries(fieldsOf(r0).map(f => [f.name, f.value])),
          () => Object.fromEntries(Object.entries(mine()).filter(([k]) => !k.endsWith('[' + n + ']'))));
      } });
  }

  function modal(title, body, okLabel, onOk, danger) {
    return confirmDialog({ id: 'cfgConfirm', title, body, confirmLabel: okLabel, focus: 'cancel', danger: !!danger, onConfirm: ({ close }) => onOk(close) }).close;
  }

  const msg = (text, cls) => el('div', { class: 'card ' + (cls || ''), id: 'cfgMsg', tabindex: '-1', role: cls === 'nat-err' ? 'alert' : 'status', 'aria-live': cls === 'nat-err' ? 'assertive' : 'polite' }, text);

  async function confirmSave(changes, orig) {
    const expect = Object.fromEntries(Object.keys(changes).map(k => [k, orig[k]]));
    const my = seq, pre = await sellyCall({ op: 'save', screen: cfg.screen, view: 'settings', changes, expect, dryRun: true, ...query(r0) });
    if (!root || my !== seq) return;   // w międzyczasie otwarto coś innego
    if (!pre.ok) { if (pre.code === 'conflict') await conflict(changes, orig); else showMsg(msg(pre.error || 'Nie udało się przygotować zapisu', 'nat-err')); return; }
    if (!pre.data.diff.length) { showMsg(msg('Bez zmian — wartości są już takie w Selly.')); return; }
    const body = el('div', null, el('p', null, 'Do Selly zostanie zapisane:'),
      el('table', { id: 'cfgDiff' }, el('thead', null, el('tr', null, el('th', null, 'Ustawienie'), el('th', null, 'Było'), el('th', null, 'Będzie'))),
        el('tbody', null, pre.data.diff.map(x => el('tr', { class: x.danger ? 'cfg-risk-row' : null }, el('td', null, labelOf(x), x.danger ? ' ⚠' : ''), el('td', { class: 'nat-before' }, x.beforeText || '—'), el('td', null, el('strong', null, x.afterText || '—')))))),
      pre.data.danger ? el('p', { id: 'cfgRisk' }, el('strong', null, 'Uwaga: '), 'zmieniasz koszty, ceny, stawki albo wiadomości e-mail do klientów — działa od razu w sklepie. Sprawdź wartości w tabeli.') : null,
      pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null);
    return saveOrAsk(pre, go => modal(pre.data.danger ? 'Zmienić koszty / ceny w Selly?' : 'Zapisać zmiany w Selly?', body, pre.data.danger ? 'Tak, zapisz w Selly' : 'Zapisz w Selly', go, pre.data.danger), async (extra, close) => {
      const r = await sellyCall({ op: 'save', screen: cfg.screen, view: 'settings', changes, expect, opId: 'cfg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), ...query(r0), ...extra });
      close();
      if (!r.ok) { if (r.code === 'conflict') await conflict(changes, orig); else showMsg(msg('Zapis nie powiódł się: ' + (r.error || 'błąd') + unsureNote(r), 'nat-err')); return; }
      const v = r.data.verified, bad = v ? [] : r.data.mismatches || [];
      const refused = v ? '' : (r.data.notices || []).filter(n => n.kind === 'error').map(n => n.text).join(' ');
      if (cfg.dicts) { invalidate('res:'); invalidate('orders:meta'); }
      const m = msg(el('p', null, v ? 'Zapisano w Selly i sprawdzono: wartości zgadzają się.' : 'Selly przyjęło zapis, ale nie potwierdziło wszystkich pól (' + names(bad) + ').' + (refused ? ' Selly: ' + refused : '') + ' Sprawdź ekran w Selly.'), v ? 'nat-ok' : 'nat-err');
      // zostaje w formularzu to, czego Selly nie potwierdziło
      await reloadKeep(m, { ...orig, ...Object.fromEntries(Object.entries(changes).filter(([n]) => !bad.includes(n))) },
        () => Object.fromEntries(Object.entries(mine()).filter(([n, x]) => bad.includes(n) || x !== changes[n])));
    });
  }

  return { id: cfg.id, title: cfg.title, routes: [], mount, unmount, native: true };
}
