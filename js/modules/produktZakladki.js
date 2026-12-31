// Karta produktu — zakładki z ekranów Selly (ekrany osadzone `produkt-*`, shared/native/asortyment.js), ładowane leniwie po otwarciu zakładki:
//   „Płatności i dostawa” (edycja), „Konfigurator wymiarów” (edycja), „Dodatkowe” (edycja zapisem budowanym skryptem Selly — jsSave: polecane w koszyku,
//   kategorie dodatkowe, ceny indywidualne; zwykły zapis: subskrypcje, aukcje, pliki (znakowanie PDF); tagi: zaznaczanie istniejących, zapis całej listy), „Historia” (podgląd: historia ceny, zdarzenia),
//   „Opcje sprzedaży” (pola formularza produktu Selly bez API: bestseller, przedsprzedaż, prezent, import…) oraz sekcja „Sposób wyświetlania wariantów” w zakładce Warianty
//   (mountSellySection). Zapis: tylko zmienione pola → podgląd (dryRun) → potwierdzenie → zapis → weryfikacja.
// Uprawnienia i allowlisty rozstrzyga serwer (panelAuth + silnik natywny); tu nic nie jest ukryte „dla ochrony”.
import { el, sellyLink, flash } from '../core/ui.js?v=1a727c00';
import { confirmDialog } from '../core/confirm.js?v=1a727c00';
import { ctx } from '../core/client.js?v=1a727c00';
import { sellyCall, restoreForm, AGAIN_CONFLICT, AGAIN_UNSURE, unsureNote, saveOrAsk, changeList, SAVE_TIP, isUnsure, unsureBody } from './sellyNative.js?v=1a727c00';
import { showWhenDirty, guardForm } from '../core/dirty.js?v=1a727c00';
import { fileUploadBox } from './produktKartaPliki.js?v=1a727c00';
import { sellyIdQuery } from './_placeholder.js?v=1a727c00';

/** Zapis w drodze blokuje drugie kliknięcie (bez drugiego żądania). */
function once(fn) { let busy = false; return async () => { if (busy) return; busy = true; try { return await fn(); } finally { busy = false; } }; }
const str = v => (v == null ? '' : String(v));
const WHAT = { min: 'wartość minimalna', przyrost: 'przyrost', wartosc: 'wartość domyślna', max: 'wartość maksymalna' };
// formularz produktu Selly: numer w produkt= (z id= wraca do listy); zakładki — id= (niepotwierdzone, docs/verification.md)
const sUrl = (route, id) => ((ctx.boot && ctx.boot.adminUrl) || 'https://takimarket.pl/adm/') + '?a=' + route + sellyIdQuery(route, id);
const digits = n => n.replace(/\D/g, '');

/** Etykiety pól wg ekranu: (wszystkie pola, tabele) → funkcja pole → { label, group, tip }. */
const LABELERS = {
  'produkt-opcje': (all, tables) => {
    const names = t => (t && t.rows ? t.rows.map(r => str(r[0]).trim()).filter(Boolean) : []);
    const pay = all.filter(f => /^platnosc\[\d+\]$/.test(f.name)), del = all.filter(f => /^dostawa\[\d+\]$/.test(f.name));
    const pn = names(tables[0]), dn = names(tables[1]), payName = {}, delName = {};
    // nazwy z tabel Selly tylko, gdy liczba wierszy zgadza się z liczbą pól — inaczej numer (nie zgadujemy)
    pay.forEach((f, i) => { payName[digits(f.name)] = pn.length === pay.length ? pn[i] : 'forma płatności nr ' + digits(f.name); });
    del.forEach((f, i) => { delName[digits(f.name)] = dn.length === del.length ? dn[i] : 'forma dostawy nr ' + digits(f.name); });
    return f => {
      const n = digits(f.name);
      if (f.name === 'blokada_platnosci') return { label: 'Formy płatności — skąd ustawienia', group: 'Formy płatności', tip: 'Czy o dostępnych formach płatności decyduje kategoria, czy lista zaznaczona poniżej dla tego produktu' };
      if (f.name === 'blokada_dostawy') return { label: 'Formy dostawy — skąd ustawienia', group: 'Formy dostawy', tip: 'Czy o dostępnych formach dostawy decyduje kategoria / producent, czy lista zaznaczona poniżej dla tego produktu' };
      if (/^platnosc\[/.test(f.name)) return { label: 'Dostępna: ' + payName[n], group: 'Formy płatności', tip: 'Działa tylko przy ustawieniu „wg ustawień produktu”' };
      if (/^dostawa\[/.test(f.name)) return { label: 'Dostępna: ' + delName[n], group: 'Formy dostawy', tip: 'Działa tylko przy ustawieniu „wg ustawień produktu”' };
      if (/^koszt_dostawy\[/.test(f.name)) return { label: 'Koszt dostawy (' + (delName[n] || n) + ')', group: 'Formy dostawy', tip: 'Koszt tej formy dostawy dla tego produktu (zł); puste = wg ustawień ogólnych' };
      if (f.name === 'koszt_dostawy_staly') return { label: 'Koszt dostawy niezależny od liczby sztuk', group: 'Formy dostawy', tip: 'Koszt dostawy wg ustawień produktu nie rośnie z ilością sztuk w zamówieniu' };
      return { label: f.label && f.label !== f.name ? f.label : f.name, group: 'Inne', tip: '' };
    };
  },
  'produkt-wymiary': all => {
    const pname = {};
    for (const f of all) { const m = /^parametr_min\[(\d+)\]\[(\d+)\]$/.exec(f.name); if (m && f.label && f.label !== f.name) pname[m[1] + '.' + m[2]] = f.label; }
    const L = { wymiary_cena_jm: 'Jednostka ceny', wymiary_cena: 'Cena podstawowa', wymiary_cena1: 'Cena — poziom 1', wymiary_cena2: 'Cena — poziom 2', wymiary_cena3: 'Cena — poziom 3',
      wymiary_cena_wg: 'Cena obliczana wg', wymiary_dokladnosc: 'Dokładność wymiarów', wymiary_jednostka: 'Jednostka wymiarów' };
    return f => {
      let m;
      if (L[f.name]) return { label: L[f.name], group: 'Cennik i jednostki', tip: 'Ogólne ustawienia cennika wg wymiarów' };
      if ((m = /^parametr_(min|przyrost|wartosc|max)\[(\d+)\]\[(\d+)\]$/.exec(f.name))) return { label: (pname[m[2] + '.' + m[3]] || 'parametr ' + m[3]) + ' — ' + WHAT[m[1]], group: 'Kształt ' + m[2], tip: 'Ograniczenia wymiaru, który wpisuje klient' };
      if ((m = /^px_sposob_wyswietlania\[(\d+)\]$/.exec(f.name))) return { label: 'Sposób wyświetlania pola', group: 'Kształt ' + m[1], tip: 'Jak klient wpisuje wymiar w sklepie (pole, liczba, suwak, lista)' };
      if ((m = /^pozycja\[(\d+)\]$/.exec(f.name))) return { label: 'Pozycja kształtu (niedostępny = wyłączony)', group: 'Kształt ' + m[1], tip: 'Kolejność kształtu w sklepie; „niedostępny” wyłącza go dla tego produktu' };
      if (f.name === 'prostokat_proporcjonalnie') return { label: 'Zachowaj proporcje prostokąta', group: 'Kształt 2', tip: 'Zmiana jednego boku zmienia drugi proporcjonalnie' };
      return { label: f.label && f.label !== f.name ? f.label : f.name, group: 'Inne', tip: '' };
    };
  },
};

// Zakładka „Opcje sprzedaży” (produkt-formularz): grupy i podpowiedzi. Pokazujemy tylko te pola — reszta formularza Selly ma zapis przez API (inne zakładki).
const FORM_GROUPS = [
  ['Wyróżnienia', { bestseller: 'Oznaczenie „bestseller” przy produkcie w sklepie', przedsprzedaz: 'Produkt w przedsprzedaży — klient zamawia przed dostępnością',
    negocjacja_ceny: 'Klient może zaproponować własną cenę (negocjacja)' }],
  ['Ceny specjalne i prezenty', { cena_specjalna: 'Cena specjalna produktu wg ustawień Selly (zł); puste = brak', prezent_cena: 'Za ile produkt jest dodawany jako prezent do koszyka (zł); puste = nie jest prezentem',
    prezent_wartosc_min: 'Od jakiej wartości koszyka klient może dostać produkt jako prezent (zł)', prezent_subskrypcja_cena: 'Cena produktu jako prezentu do subskrypcji (zł)',
    prezent_subskrypcja_min: 'Od jakiej wartości subskrypcji produkt może być prezentem (zł)' }],
  ['Szczegóły produktu', { stan_id: 'Nowy albo używany — pokazywane w sklepie i w eksportach', gwarancja: 'Tekst o gwarancji, np. „24 miesiące”', kod_pcn: 'Kod CN/PCN (towar w obrocie zagranicznym)',
    cena_jednostkowa_wspolczynnik: 'Ile jednostek ceny jednostkowej jest w produkcie (np. 0.5 dla 500 ml przy cenie za litr)', cena_jednostkowa_jm: 'Jednostka ceny jednostkowej (np. za kg, za litr)' }],
  ['Zamawianie', { 'meta[produkt_ilosc_max]': 'Najwięcej sztuk w jednym zamówieniu; puste = bez limitu', ilosc_karta_produktu: 'Czy na karcie produktu jest pole wyboru ilości',
    komentarz_produktu_checked: 'Klient może dopisać komentarz do tego produktu w koszyku', komentarz_produktu_label: 'Napis nad polem komentarza (np. „Tekst grawerunku”)' }],
  ['Pozycjonowanie i powiązane', { canonical_produkt_id: 'Numer produktu, który wyszukiwarki mają traktować jako główny (link kanoniczny); puste = ten produkt',
    'meta[produkty_powiazane_blok]': 'Jak w sklepie pokazać produkty powiązane: siatka, lista lub suwak' }],
  ['Porównywarki (Ceneo)', { ceneo_basket: 'Udział w „Kup Teraz” Ceneo', ceneo_cat: 'Kategoria produktu w Ceneo', ceneo_id: 'Numer produktu w Ceneo' }],
  ['Import i automatyzacja', { import_blokada_dane: 'Import z hurtowni nie nadpisze danych produktu', import_blokada_ceny: 'Import nie nadpisze cen', import_blokada_ilosc: 'Import nie nadpisze stanów',
    import_blokada_wyswietlenie: 'Import nie zmieni widoczności', import_marza_procent: 'Marża doliczana przy imporcie (%)', import_marza_kwota: 'Marża doliczana przy imporcie (zł)',
    'meta[selly_sync_to_export]': 'Eksportuj produkt do osobnego panelu w ramach automatyzacji Selly' }],
];
const FORM_INFO = new Map(FORM_GROUPS.flatMap(([g, m]) => Object.entries(m).map(([n, tip]) => [n, { group: g, tip }])));
LABELERS['produkt-formularz'] = () => f => ({ label: f.label || f.name, ...(FORM_INFO.get(f.name) || { group: 'Inne', tip: '' }) });
const SIMPLE_TIPS = {
  sposob_wyswietlania_wariantow: 'Jak klient wybiera wariant na stronie produktu: lista rozwijalna, pola wyboru albo wg ustawień grup atrybutów',
  subskrypcja_cena_wzor: 'Wzór ceny produktu w subskrypcji (jak w Selly)', subskrypcja_prezenty_ids: 'Numery produktów-prezentów do subskrypcji, oddzielone przecinkami',
  cena_aukcji: 'Cena produktu na aukcji (zł)', aukcja_zakonczenie_prog: 'Przy jakim stanie aukcja kończy się automatycznie',
  'znakowanie_sprzedanych_plików_pdf_wlacz': 'Selly dopisze tekst w stopce każdej strony sprzedanego pliku PDF', 'znakowanie_sprzedanych_plików_pdf_text': 'Tekst w stopce sprzedanych plików PDF',
};
/** Etykiety ekranów bez własnego opisu: etykieta z serwera (labels ekranu), jedna grupa. */
const simpleLabeler = group => () => f => ({ label: f.label || f.name, group, tip: SIMPLE_TIPS[f.name] || '' });

function control(f, can) {
  const dis = can && f.editable ? null : true, id = 'pzF_' + f.name.replace(/[^\w]/g, '_');
  if (f.type === 'checkbox') return el('input', { type: 'checkbox', id, 'data-on': f.onValue || 'on', checked: str(f.value) !== '' ? true : null, disabled: dis });
  if (f.type === 'select' || f.type === 'radio') return el('select', { id, disabled: dis }, (f.options || []).map(o => el('option', { value: o.value, selected: o.value === f.value ? true : null }, o.text)));
  return el('input', { type: 'text', id, value: str(f.value), maxlength: 200, disabled: dis });
}
const valueOf = c => (c.type === 'checkbox' ? (c.checked ? c.dataset.on : '') : c.value);

const tableEl = t => el('div', { class: 'table-wrap' }, el('table', null, el('thead', null, el('tr', null, t.headers.map(h => el('th', null, el('span', { title: h }, h))))),
  el('tbody', null, t.rows.map(r => el('tr', null, r.map(c => el('td', null, c)))))));

/** Pliki do pobrania produktu: linki pobrania (tylko https) i tabele z Selly; „Usuń” przy wierszu tylko dla administratora i tylko gdy Selly pokazuje przycisk usuwania (rowDel). */
function filesBlock(d, screen, id, reload) {
  const admin = !!(ctx.boot && ctx.boot.isAdmin), rowDel = (t, r) => admin ? (d.rowDel || []).find(x => x.t === t && x.r === r) : null;
  const msg = el('div', { role: 'status', id: 'pzFilesMsg' });
  const remove = (itemId, label) => sellyCall({ op: 'delete', screen, id, itemId, dryRun: true }).then(pre => {
    if (!pre || !pre.ok) { msg.replaceChildren(el('div', { class: 'notice error' }, (pre && pre.error) || 'Nie udało się przygotować usunięcia.')); return; }
    confirmDialog({ id: 'pzFileDelConfirm', title: 'Usunąć plik produktu?', danger: true, confirmLabel: 'Usuń z Selly', focus: 'cancel',
      body: el('div', null, el('p', null, 'Usuniesz plik: ', el('strong', null, str(label).slice(0, 200)), '.'), pre.data && pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null, el('p', null, el('strong', null, 'Tego nie można cofnąć.'))),
      onConfirm: async ({ close, fail }) => {
        const w = await sellyCall({ op: 'delete', screen, id, itemId });
        if (!w || !w.ok) { fail((w && w.error) || 'Usuwanie nie powiodło się.'); return; }
        close(); flash('', 'Usunięto w Selly i sprawdzono'); reload();
      } });
  });
  const files = (d.files || []).filter(f => /^https:\/\//.test(f.href));
  const tabs = (d.tables || []).map((t, ti) => ({ t, ti })).filter(x => x.t.rows.length);
  const tbl = ({ t, ti }) => {
    const del = t.rows.some((_, ri) => rowDel(ti, ri));
    return el('div', { class: 'table-wrap' }, el('table', { class: 'lv-cards', id: 'pzFilesTbl' + ti }, el('thead', null, el('tr', null, t.headers.filter((_, i) => !(del && /^usuń$/i.test(t.headers[i]))).map(h => el('th', null, el('span', { title: h }, h))), del ? el('th', null, el('span', { title: 'Usuwanie pliku z Selly — tylko administrator' }, 'Usuń')) : null)),
      el('tbody', null, t.rows.map((r, ri) => { const x = rowDel(ti, ri);
        return el('tr', null, r.filter((_, i) => !(del && /^usuń$/i.test(t.headers[i]))).map(c => el('td', null, c)),
          del ? el('td', null, x ? el('button', { type: 'button', class: 'secondary small danger', 'data-rowdel': x.id, title: 'Usuwa plik z Selly (tylko administrator; najpierw okno z ostrzeżeniem)', onclick: () => remove(x.id, r[1] || r[0]) }, 'Usuń') : null) : null); }))));
  };
  return el('div', { class: 'pz-files', id: 'pzFiles' },
    files.length ? el('ul', { class: 'pz-items', id: 'pzFileLinks' }, files.map(f => el('li', null, el('a', { href: f.href, target: '_blank', rel: 'noopener noreferrer', title: 'Pobiera plik z Selly w nowej karcie (wymaga zalogowania)' }, f.text)))) : null,
    ...tabs.map(tbl),
    tabs.length || files.length ? null : el('p', { class: 'muted', id: 'pzFilesNone' }, 'Produkt nie ma plików do pobrania.'),
    msg,
    fileUploadBox({ id, reload }),
    admin ? null : el('p', { class: 'muted small' }, 'Usunąć plik z listy może administrator panelu.'));
}

const STAYS = r => 'Formularz zostaje bez zmian: ' + ((r && r.error) || 'nie udało się pobrać aktualnych danych z Selly') + ' — spróbuj ponownie za chwilę';
/** Edytowalna zakładka z jednego ekranu osadzonego. */
async function editable(host, id, screen, o, again) {   // again: niezapisane wartości po konflikcie / odświeżeniu listy plików (restoreForm)
  if (!again) host.replaceChildren(el('p', { class: 'muted' }, 'Wczytuję z Selly…'));
  const r = await sellyCall({ op: 'read', screen, view: 'record', id });
  if (again && !(r && r.ok && r.data && r.data.canSave)) { flash('', STAYS(r)); return; }
  const d = r && r.ok && r.data;
  const fields = d ? (d.fields || []).filter(f => f.name !== 'shopid' && (!o.pick || o.pick(f))) : [];
  const open = el('p', null, sellyLink('Otwórz w Selly ↗', sUrl(o.route, id), 'Pełny ekran w Selly, w nowej karcie'));
  if (!d || !fields.length) { host.replaceChildren(el('p', { class: 'muted' }, (r && r.error) || 'Nie udało się wczytać (brak uprawnień lub Selly nie odpowiada).'), open); return; }
  const can = !!d.canSave, lab = (LABELERS[screen] || simpleLabeler(o.group || o.title || 'Ustawienia'))(fields, d.tables || []);
  const ctl = new Map(), orig = {}, info = new Map(), groups = new Map();
  for (const f of fields) {
    const li = lab(f), c = control(f, can);
    info.set(f.name, li); ctl.set(f.name, c); orig[f.name] = valueOf(c);
    const lbl = el('label', { class: 'field' + (f.type === 'checkbox' ? ' check' : '') }, el('span', { class: li.tip ? 'tip' : null, title: li.tip || null }, li.label), c);
    if (!groups.has(li.group)) groups.set(li.group, []);
    groups.get(li.group).push(lbl);
  }
  const text = (n, v) => { const c = ctl.get(n); if (c.tagName === 'SELECT') { const op = [...c.options].find(x => x.value === v); return op ? op.textContent : v; } return c.type === 'checkbox' ? (v ? 'tak' : 'nie') : v; };
  const collect = () => Object.fromEntries([...ctl].filter(([n, c]) => !c.disabled && valueOf(c) !== orig[n]).map(([n, c]) => [n, valueOf(c)]));
  const redo = (mine, text) => editable(host, id, screen, o, Object.keys(mine).length ? { mine, seen: { ...orig }, text } : undefined);
  const save = once(async () => {
    const changes = collect(), expect = Object.fromEntries(Object.keys(changes).map(n => [n, orig[n]]));
    if (!Object.keys(changes).length) { flash('', 'Bez zmian — nic do zapisania'); return; }
    const pre = await sellyCall({ op: 'save', screen, id, changes, expect, dryRun: true });
    if (pre && pre.code === 'conflict') { redo(collect(), AGAIN_CONFLICT); return; }
    if (!pre || !pre.ok) { flash('', (pre && pre.error) || 'Nie udało się przygotować zapisu'); return; }
    if (!pre.data.diff.length) { flash('', 'Bez zmian — wartości są już takie w Selly'); return; }
    const body = el('div', null, el('p', null, 'Do Selly zostanie zapisane:'),
      el('ul', null, pre.data.diff.map(x => el('li', null, el('strong', null, (info.get(x.name) || { label: x.name }).label + ': '),
        (x.beforeText || text(x.name, x.before) || '(puste)') + ' → ' + (x.afterText || text(x.name, x.after) || '(puste)')))),
      pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null);
    return saveOrAsk(pre, go => { confirmDialog({ id: 'pzConfirm', title: o.confirmTitle, body, confirmLabel: 'Zapisz w Selly', focus: 'cancel', danger: pre.data.diff.some(x => x.danger) || null, onConfirm: ({ close }) => go(close) }); }, async (extra, close) => {
      const w = await sellyCall({ op: 'save', screen, id, changes, expect, ...extra });
      close();
      if (!w || !w.ok) {
        if (w && w.code === 'conflict') redo(collect(), AGAIN_CONFLICT);
        else flash('', 'Zapis nie powiódł się: ' + ((w && w.error) || 'błąd') + unsureNote(w));
        return;
      }
      flash('', w.data.verified ? 'Zapisano w Selly i sprawdzono' : 'Selly przyjęło zapis, ale nie potwierdziło pól — sprawdź w Selly');
      const bad = w.data.verified ? [] : w.data.mismatches || [];
      redo(Object.fromEntries(Object.entries(changes).filter(([n]) => bad.includes(n))), AGAIN_UNSURE);
    });
  });
  const fileTables = !!o.files;
  const ref = fileTables ? [] : (d.tables || []).filter(t => t.rows.length);
  const filesBox = fileTables ? filesBlock(d, screen, id, () => redo(collect(), 'Lista plików odświeżona. Twoje niezapisane zmiany zostały w formularzu.')) : null;
  // „Zapisz…” pojawia się dopiero przy rzeczywistej zmianie pola (jak pasek zapisu karty)
  const saveBtn = can ? el('button', { type: 'button', class: 'primary', id: 'pzSave_' + screen, write: 'produkty', title: SAVE_TIP, onclick: save }, o.saveLabel) : null;
  const isDirty = () => Object.keys(collect()).length > 0;
  const chgs = changeList('pzChgs_' + screen);
  const upd = () => { showWhenDirty(saveBtn, isDirty()); chgs.set(Object.entries(collect()).map(([n, v]) => ({ label: (info.get(n) || { label: n }).label, before: text(n, orig[n]), after: text(n, v) }))); };
  host.oninput = upd; host.onchange = upd; upd();
  host.replaceChildren(
    el('p', { class: 'muted small tip', title: o.tip }, o.intro),
    filesBox,
    ...[...groups].map(([g, rows]) => el('fieldset', { class: 'pz-group' }, el('legend', null, g), rows)),
    ref.length ? el('details', { class: 'pz-ref' }, el('summary', { title: 'Co Selly pokazuje o ustawieniach odziedziczonych i bieżących' }, 'Ustawienia odziedziczone (podgląd)'), ...ref.map(tableEl)) : null,
    el('div', { class: 'ord-actions' },
      saveBtn,
      sellyLink('Otwórz w Selly ↗', sUrl(o.route, id), 'Pełny ekran w Selly, w nowej karcie')),
    can ? null : el('p', { class: 'muted small' }, 'Tylko podgląd — zapis niedostępny. Zmienisz w Selly.'));
  guardForm(host, isDirty);
  if (again) { const m = restoreForm(again, fields, ctl, f => (info.get(f.name) || { label: f.name }).label); upd(); host.prepend(m); m.focus(); }
}

/** „W Selly w międzyczasie: dodano … / usunięto …” — lista z chwili otwarcia (before) i bieżąca (now); name(v) → nazwa pozycji. */
function listDrift(before, now, name) {
  const add = now.filter(v => !before.includes(v)), del = before.filter(v => !now.includes(v));
  return [add.length ? 'dodano: ' + add.map(name).join(', ') : '', del.length ? 'usunięto: ' + del.map(name).join(', ') : ''].filter(Boolean).join('; ');
}
const againNote = (text, drift) => el('div', { class: 'notice warn nat-again', role: 'alert', tabindex: '-1' }, el('p', null, text), drift ? el('p', null, el('strong', null, 'W Selly w międzyczasie — '), drift + '.') : null);

/**
 * Sekcja z zapisem budowanym skryptem Selly (jsSave): listy (dodaj / usuń) i ceny. Serwer pokazuje blok `jsSave` tylko, gdy skrypt strony Selly
 * zgadza się z deklaracją — inaczej sekcja jest podglądem z linkiem do Selly. Zapis: podgląd (dryRun) → potwierdzenie → zapis → weryfikacja.
 */
async function jsEditor(host, id, s, again) {   // again: { ch, ex, names, text } — niezapisane zmiany list i cen po konflikcie
  if (!again) host.replaceChildren(el('p', { class: 'muted' }, 'Wczytuję z Selly…'));
  const r = await sellyCall({ op: 'read', screen: s.screen, view: 'record', id });
  const d = r && r.ok && r.data;
  if (again && !(d && d.canSave && d.jsSave)) { flash('', STAYS(r)); return; }
  if (!d || !d.canSave || !d.jsSave) return readOnly(host, id, s, r);
  const lists = d.jsSave.lists || [], prices = d.jsSave.prices || [];
  const saveBtn = el('button', { type: 'button', class: 'primary', id: 'pzSave_' + s.screen, write: 'produkty', title: SAVE_TIP, onclick: () => save() }, 'Zapisz');
  const upd = () => showWhenDirty(saveBtn, priceCtl.size === (d.jsSave.prices || []).length && Object.keys(changes().ch).length > 0);
  const state = new Map(lists.map(l => [l.name, { orig: l.items.map(x => x.value), add: [], remove: new Set(), names: new Map([...((again && again.names[l.name]) || []), ...l.items.concat(l.options || []).map(x => [x.value, x.text])]) }]));
  const priceCtl = new Map(), drifts = [];
  if (again) for (const [n, st] of state) {   // dodane i usunięte przez użytkownika nakładamy na aktualną listę z Selly
    const c = again.ch[n];
    if (again.ex[n]) drifts.push(listDrift(again.ex[n], st.orig, v => st.names.get(v) || 'nr ' + v));
    if (c) { st.add = c.add.filter(v => !st.orig.includes(v)); st.remove = new Set(c.remove.filter(v => st.orig.includes(v))); }
  }
  const listBox = l => {
    const st = state.get(l.name), box = el('div', { class: 'pz-jslist' });
    const draw = () => {
      const label = v => st.names.get(v) || (l.add === 'id' ? 'produkt nr ' + v : v);
      const items = st.orig.concat(st.add).map(v => {
        const isNew = st.add.includes(v), gone = st.remove.has(v);
        return el('li', { class: gone ? 'pz-gone' : null },
          el('span', { title: isNew ? 'Dodana w panelu — trafi do Selly po zapisaniu' : gone ? 'Zostanie usunięta po zapisaniu' : null, class: isNew || gone ? 'tip' : null }, label(v) + (isNew ? ' (nowa)' : '')),
          el('button', { type: 'button', class: 'ghost', title: gone ? 'Cofnij usunięcie' : isNew ? 'Nie dodawaj' : 'Usuń z listy (zapis dopiero po potwierdzeniu)',
            onclick: () => { if (isNew) st.add = st.add.filter(x => x !== v); else if (gone) st.remove.delete(v); else st.remove.add(v); draw(); } }, gone ? 'Przywróć' : 'Usuń'));
      });
      const taken = new Set(st.orig.concat(st.add));
      const free = (l.options || []).filter(o => !taken.has(o.value));
      const inp = l.add === 'id'
        ? el('input', { type: 'text', inputmode: 'numeric', maxlength: 12, placeholder: 'numer produktu', id: 'pzAdd_' + s.screen, title: 'Numer (ID) produktu z listy produktów' })
        : el('select', { id: 'pzAdd_' + s.screen, title: 'Wybierz pozycję z listy Selly' }, el('option', { value: '' }, '— wybierz —'), free.map(o => el('option', { value: o.value }, o.text)));
      const add = () => {
        const v = String(inp.value || '').trim();
        if (!v) return;
        if (l.add === 'id' && !/^\d{1,12}$/.test(v)) { flash('', 'Numer produktu to same cyfry'); return; }
        if (taken.has(v)) { st.remove.delete(v); draw(); return; }
        if (taken.size - st.remove.size >= l.max) { flash('', 'Limit pozycji: ' + l.max); return; }
        st.add.push(v); draw();
      };
      upd();
      box.replaceChildren(items.length ? el('ul', { class: 'pz-items' }, items) : el('p', { class: 'muted small' }, 'Lista jest pusta.'),
        el('div', { class: 'pz-add' }, inp, el('button', { type: 'button', class: 'secondary', id: 'pzAddBtn_' + s.screen, onclick: add }, 'Dodaj')));
    };
    draw();
    return box;
  };
  const changes = () => {
    const ch = {}, ex = {};
    for (const [n, st] of state) {
      const rem = [...st.remove];
      if (st.add.length || rem.length) { ch[n] = { add: st.add.slice(), remove: rem }; ex[n] = st.orig.slice(); }
    }
    for (const p of prices) { const v = priceCtl.get(p.name).value.trim(); if (v !== str(p.value)) { ch[p.name] = v; ex[p.name] = str(p.value); } }
    return { ch, ex };
  };
  const line = x => x.kind === 'list'
    ? [x.added && x.added.length ? 'dodane: ' + x.added.map(a => a.text).join(', ') : '', x.removed && x.removed.length ? 'usunięte: ' + x.removed.map(a => a.text).join(', ') : ''].filter(Boolean).join('; ')
    : (x.beforeText || '(brak)') + ' → ' + (x.afterText || '(brak)');
  const redo = () => { const { ch, ex } = changes(); return jsEditor(host, id, s, { ch, ex, names: Object.fromEntries([...state].map(([n, st]) => [n, [...st.names]])), text: AGAIN_CONFLICT }); };
  const save = once(async () => {
    const { ch, ex } = changes();
    if (!Object.keys(ch).length) { flash('', 'Bez zmian — nic do zapisania'); return; }
    const pre = await sellyCall({ op: 'save', screen: s.screen, id, changes: ch, expect: ex, dryRun: true });
    if (pre && pre.code === 'conflict') { redo(); return; }
    if (!pre || !pre.ok) { flash('', (pre && pre.error) || 'Nie udało się przygotować zapisu'); return; }
    if (!pre.data.diff.length) { flash('', 'Bez zmian — tak jest już w Selly'); return; }
    const body = el('div', null, el('p', null, 'Do Selly zostanie zapisane:'),
      el('ul', null, pre.data.diff.map(x => el('li', null, el('strong', null, (x.kind === 'list' ? s.title : x.label || x.name) + ': '), line(x)))),
      pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null);
    return saveOrAsk(pre, go => { confirmDialog({ id: 'pzConfirm', title: 'Zapisać: ' + s.title + '?', body, confirmLabel: 'Zapisz w Selly', focus: 'cancel', onConfirm: ({ close }) => go(close) }); }, async (extra, close) => {
      const w = await sellyCall({ op: 'save', screen: s.screen, id, changes: ch, expect: ex, ...extra });
      close();
      if (!w || !w.ok) {
        if (w && w.code === 'conflict') redo(); else flash('', 'Zapis nie powiódł się: ' + ((w && w.error) || 'błąd') + unsureNote(w));
        return;
      }
      flash('', w.data.verified ? 'Zapisano w Selly i sprawdzono' : 'Selly przyjęło zapis, ale nie potwierdziło zmian — sprawdź w Selly');
      jsEditor(host, id, s);
    });
  });
  const ref = (d.tables || []).filter(t => t.rows.length);
  host.replaceChildren(
    el('p', { class: 'muted small tip', title: s.tipEdit || s.tip }, s.intro),
    ...lists.map(listBox),
    prices.length ? el('fieldset', { class: 'pz-group', oninput: () => upd() }, el('legend', null, 'Ceny netto dla klientów'), prices.map(p => {
      const c = el('input', { type: 'text', id: 'pzF_' + p.name.replace(/[^\w]/g, '_'), value: str(p.value), maxlength: 14, inputmode: 'decimal', placeholder: 'brak' });
      priceCtl.set(p.name, c);
      return el('label', { class: 'field' }, el('span', { class: 'tip', title: 'Cena netto tylko dla tego klienta; puste = cena zwykła. Dane klienta — w tabeli poniżej (zamaskowane).' }, p.label), c);
    })) : null,
    ref.length ? el('details', { class: 'pz-ref' }, el('summary', { title: 'Tabela z ekranu Selly (dane osobowe zamaskowane)' }, 'Podgląd z Selly'), ...ref.map(tableEl)) : null,
    el('div', { class: 'ord-actions' },
      saveBtn,
      sellyLink('Otwórz w Selly ↗', sUrl(s.route, id), 'Pełny ekran w Selly, w nowej karcie')));
  if (again) {
    for (const p of prices) if (typeof again.ch[p.name] === 'string') { priceCtl.get(p.name).value = again.ch[p.name]; if (str(p.value) !== again.ex[p.name]) drifts.push(p.label + ': ' + (again.ex[p.name] || '(brak)') + ' → ' + (str(p.value) || '(brak)')); }
    const m = againNote(again.text, drifts.filter(Boolean).join('; ')); host.prepend(m); m.focus();
  }
  upd();
  guardForm(host, () => Object.keys(changes().ch).length > 0);
}

/** Sekcja tylko do podglądu (tabele + wypełnione pola). pre = odpowiedź już pobrana (jsEditor bez zgodnego skryptu Selly — note mówi dlaczego). */
async function readOnly(host, id, s, pre) {
  host.replaceChildren(el('p', { class: 'muted' }, 'Wczytuję z Selly…'));
  const r = pre || await sellyCall({ op: 'read', screen: s.screen, view: 'record', id });
  const d = r && r.ok && r.data;
  const link = el('p', null, sellyLink(s.edit || 'Otwórz w Selly ↗', sUrl(s.route, id), 'Edycja i szczegóły w Selly (nowa karta)'));
  if (!d) { host.replaceChildren(el('p', { class: 'muted' }, (r && r.error) || 'Nie udało się wczytać (brak uprawnień lub Selly nie odpowiada).'), link); return; }
  const tables = (d.tables || []).filter(t => t.rows.length);
  const shown = f => (f.type === 'checkbox' ? 'tak' : ((f.options || []).find(x => x.value === f.value) || {}).text || str(f.value));
  const info = (d.fields || []).filter(f => f.name !== 'shopid' && f.label && f.label !== f.name && str(f.value) !== '' && f.type !== 'hidden');
  host.replaceChildren(
    el('p', { class: 'muted small tip', title: s.tip }, s.intro),
    d.jsForm && d.note ? el('p', { class: 'muted small', id: 'pzNote_' + s.screen }, d.note) : null,
    info.length ? el('dl', { class: 'ord-dl' }, info.flatMap(f => [el('dt', null, f.label), el('dd', null, shown(f))])) : null,
    s.list ? listChips(d, s) : null,
    ...tables.map(tableEl),
    tables.length || info.length ? null : el('p', { class: 'muted', id: 'pzEmpty_' + s.screen }, 'Brak danych w Selly dla tego produktu.'),
    link);
}

/** Tagi produktu (ekran z `pick`): zaznaczanie istniejących tagów jak pola wyboru; zapis całej listy przez silnik (podgląd → potwierdzenie → zapis → weryfikacja).
 *  Nowy tag: dodawany od razu z karty (ekran `tagi-ed`, ta sama akcja co „Tagi → Dodaj tagi”, prawo zmian w Tagach), po dodaniu zaznaczony — przypisuje go „Zapisz tagi”.
 *  keep: { picked: Set wartości zaznaczonych przed przeładowaniem, add: nazwa nowego tagu do zaznaczenia } */
export const TAG_MAX = 100;
/** Nazwa nowego tagu: '' = OK, inaczej komunikat. existing: nazwy tagów z listy (bez rozróżniania wielkości liter). */
export function checkNewTag(name, existing) {
  const t = str(name).trim();
  if (!t) return 'Wpisz nazwę tagu.';
  if (t.length > TAG_MAX) return 'Nazwa tagu może mieć najwyżej ' + TAG_MAX + ' znaków.';
  if (/[\r\n\t<>]/.test(t)) return 'Nazwa tagu nie może zawierać znaków < > ani nowych linii.';
  if ((existing || []).some(x => str(x).trim().toLowerCase() === t.toLowerCase())) return 'exists';
  return '';
}
async function pickEditor(host, id, s, keep) {   // keep.was: przypisane przy otwarciu (konflikt) — zaznaczenia użytkownika nakładamy na aktualną listę z Selly
  if (!(keep && keep.was)) host.replaceChildren(el('p', { class: 'muted' }, 'Wczytuję z Selly…'));
  const r = await sellyCall({ op: 'read', screen: s.screen, view: 'record', id });
  const d = r && r.ok && r.data, pick = d && d.canSave && d.pick;
  if (keep && keep.was && !pick) { flash('', STAYS(r)); return; }
  if (!pick) return readOnly(host, id, s, r);   // układ inny niż oczekiwany albo brak uprawnień: tylko podgląd + link do Selly
  const field = pick.field, cur = pick.blocked.map(o => o.value).sort((a, b) => a - b).join(',');
  const all = pick.blocked.concat(pick.available).sort((x, y) => x.text.localeCompare(y.text, 'pl'));
  const same = (a, b) => str(a).trim().toLowerCase() === str(b).trim().toLowerCase();
  const inSelly = v => pick.blocked.some(b => b.value === v);
  const isPicked = o => (keep && keep.was ? (keep.was.includes(o.value) === keep.picked.has(o.value) ? inSelly(o.value) : keep.picked.has(o.value)) : keep ? keep.picked.has(o.value) || (keep.add && same(o.text, keep.add)) : pick.blocked.some(b => b.value === o.value));
  const boxes = all.map(o => el('label', { class: 'pk-chk', title: 'Zaznaczony = produkt ma ten tag w sklepie' },
    el('input', { type: 'checkbox', value: o.value, id: 'pzTag_' + o.value, checked: isPicked(o) || null }), ' ' + o.text));
  const picked = () => boxes.map(b => b.querySelector('input')).filter(i => i.checked).map(i => i.value).sort((a, b) => a - b).join(',');
  const saveBtn = el('button', { type: 'button', class: 'primary', write: 'produkty', id: 'pzSave_' + s.screen, title: SAVE_TIP }, 'Zapisz tagi');
  const msg = el('div', { role: 'status', id: 'pzMsg_' + s.screen });
  const upd = () => showWhenDirty(saveBtn, picked() !== cur);
  const redo = () => pickEditor(host, id, s, { picked: pickedNow(), was: cur ? cur.split(',') : [] });
  saveBtn.addEventListener('click', once(async () => {
    const changes = { [field]: picked() }, expect = { [field]: cur };
    saveBtn.disabled = true;
    const pre = await sellyCall({ op: 'save', screen: s.screen, id, changes, expect, dryRun: true });
    saveBtn.disabled = false;
    if (pre && pre.code === 'conflict') { redo(); return; }
    if (!pre || !pre.ok) { msg.replaceChildren(el('div', { class: 'notice error' }, (pre && pre.error) || 'Nie udało się przygotować zapisu')); return; }
    if (!pre.data.diff.length) { msg.replaceChildren(el('div', { class: 'notice' }, 'Bez zmian — tagi są już takie w Selly.')); return; }
    const x = pre.data.diff[0];
    const body = el('div', null, el('p', null, 'Do Selly zostanie zapisane:'),
      el('ul', null, el('li', null, el('strong', null, 'Tagi: '), (x.beforeText || '(brak)') + ' → ' + (x.afterText || '(brak tagów)'))),
      pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null);
    return saveOrAsk(pre, go => { confirmDialog({ id: 'pzConfirm', title: 'Zapisać tagi produktu?', body, confirmLabel: 'Zapisz w Selly', focus: 'cancel', onConfirm: ({ close }) => go(close) }); }, async (extra, close) => {
      const w = await sellyCall({ op: 'save', screen: s.screen, id, changes, expect, ...extra });
      close();
      if (!w || !w.ok) {
        if (w && w.code === 'conflict') redo(); else flash('', 'Zapis nie powiódł się: ' + ((w && w.error) || 'błąd') + unsureNote(w));
        return;
      }
      flash('', w.data.verified ? 'Zapisano w Selly i sprawdzono' : 'Selly przyjęło zapis, ale lista wygląda inaczej — sprawdź w Selly');
      pickEditor(host, id, s);
    });
  }));
  const list = el('div', { class: 'pk-chks', id: 'pzTags_' + s.screen }, boxes);
  list.addEventListener('change', upd);
  // ── nowy tag (ekran tagi-ed: podgląd → potwierdzenie → dodanie), potem zaznaczony na liście ──
  const newIn = el('input', { type: 'text', id: 'pzTagNew', maxlength: String(TAG_MAX), placeholder: 'np. Prezent na święta', 'aria-label': 'Nazwa nowego tagu',
    title: 'Nazwa nowego tagu (do ' + TAG_MAX + ' znaków). Tag pojawi się w sklepie (strona tagu, filtry), gdy przypiszesz go do produktu.' });
  const newMsg = el('div', { class: 'muted small', role: 'status', id: 'pzTagNewMsg' });
  const newBtn = el('button', { type: 'button', class: 'secondary', id: 'pzTagNewGo', write: 'tagi', title: 'Dodaje nowy tag w Selly (z podglądem przed zapisem) i zaznacza go dla tego produktu' }, 'Dodaj tag…');
  const pickedNow = () => new Set(boxes.map(b => b.querySelector('input')).filter(i => i.checked).map(i => i.value));
  newBtn.addEventListener('click', async () => {
    const name = newIn.value.trim();
    const bad = checkNewTag(name, all.map(o => o.text));
    newMsg.textContent = '';
    if (bad === 'exists') {   // tag już jest — zaznaczamy go zamiast tworzyć drugi
      const o = all.find(x => same(x.text, name)), box = o && document.getElementById('pzTag_' + o.value);
      if (box) { box.checked = true; upd(); }
      newIn.value = ''; newMsg.textContent = 'Taki tag już jest — zaznaczono go na liście. Zapisz tagi, aby przypisać go do produktu.';
      return;
    }
    if (bad) { newMsg.textContent = bad; return; }
    newBtn.disabled = true;
    const values = { tags: name };
    const pre = await sellyCall({ op: 'create', screen: 'tagi-ed', values, dryRun: true });
    newBtn.disabled = false;
    if (!pre || !pre.ok) { newMsg.textContent = (pre && pre.error) || 'Nie udało się przygotować dodawania tagu.'; return; }
    confirmDialog({ id: 'pzTagNewConfirm', title: 'Dodać tag w Selly?', confirmLabel: 'Dodaj w Selly', focus: 'ok', write: 'tagi',
      body: el('div', null, el('p', null, 'Nowy tag: ', el('strong', null, name)),
        el('p', { class: 'muted small' }, 'Tag trafi do listy tagów sklepu. Po dodaniu zaznaczymy go dla tego produktu — przypiszesz go przyciskiem „Zapisz tagi”.'),
        pre.data && pre.data.warn ? el('p', { class: 'muted small' }, pre.data.warn) : null),
      onConfirm: async ({ close, fail }) => {
        const r = await sellyCall({ op: 'create', screen: 'tagi-ed', values });
        if (isUnsure(r)) { close(); newMsg.replaceChildren(...unsureBody('create', r)); return; }
        if (!r || !r.ok || r.data.failed) {
          const m = r && r.ok ? (((r.data.notices || []).find(n => n.kind === 'error') || {}).text || 'Selly odrzuciło tag') : (r && r.error) || 'błąd';
          fail('Nie udało się dodać tagu: ' + m); return;
        }
        close();
        const picked = pickedNow();
        await pickEditor(host, id, s, { picked, add: name });
        const found = [...host.querySelectorAll('#pzTags_' + s.screen + ' label')].some(l => same(l.textContent, name) && l.querySelector('input:checked'));
        const m2 = host.querySelector('#pzTagNewMsg');
        if (m2) m2.textContent = found ? 'Tag „' + name + '” dodany w Selly i zaznaczony — kliknij „Zapisz tagi”, aby przypisać go do produktu.'
          : 'Tag dodany w Selly, ale nie widać go jeszcze na liście — odśwież sekcję za chwilę.';
        flash('', 'Dodano tag w Selly');
      } });
  });
  newIn.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); newBtn.click(); } });
  host.replaceChildren(el('p', { class: 'muted small tip', title: s.tipEdit || s.tip }, s.intro),
    all.length ? list : el('p', { class: 'muted', id: 'pzList_' + s.screen }, 'Selly nie podało listy tagów.'), msg,
    el('div', { class: 'ord-actions' }, saveBtn),
    el('div', { class: 'pk-sec', id: 'pzTagNewBox' }, el('h3', { class: 'tip', title: 'Tworzy tag w Selly (jak „Tagi → Dodaj tagi”) — wymaga prawa zmian w Tagach' }, 'Nowy tag'),
      el('div', { class: 'pk-upload' }, newIn, newBtn), newMsg));
  upd();
  guardForm(host, () => picked() !== cur);
  if (keep && keep.was) { const m = againNote(AGAIN_CONFLICT, listDrift(keep.was, pick.blocked.map(o => o.value), v => (all.find(o => o.value === v) || { text: 'tag nr ' + v }).text)); host.prepend(m); m.focus(); }
}

/** Pozycje listy z formularza Selly (opcje pola s.list, np. przypisane tagi) jako chipy — tylko tekst. */
function listChips(d, s) {
  const f = (d.fields || []).find(x => x.name === s.list), items = f && f.options ? f.options.map(o => str(o.text).trim()).filter(Boolean) : [];
  return items.length ? el('div', { class: 'pk-chips', id: 'pzList_' + s.screen }, items.map(t => el('span', { class: 'pk-chip' }, t))) : el('p', { class: 'muted small', id: 'pzList_' + s.screen }, s.emptyList || 'Brak pozycji.');
}

const SECTIONS = {
  dodatkowe: [
    { screen: 'produkt-polecane', route: 'produkty.koszykPolecane', title: 'Polecane w koszyku', js: true, intro: 'Produkty i kategorie proponowane klientowi w koszyku przy tym produkcie.', tip: 'Lista powiązań „kup razem”.', tipEdit: 'Dodajesz produkty po numerze (ID); pozycje-kategorie i producentów zmienisz w Selly — zostają bez zmian.', edit: 'Edytuj w Selly ↗' },
    { screen: 'produkt-kategorie-dod', route: 'produkty.produktKategorieDodatkowe', title: 'Kategorie dodatkowe', js: true, intro: 'Dodatkowe kategorie, w których produkt jest widoczny w sklepie.', tip: 'Główną kategorię zmieniasz w zakładce „Podstawowe”.', tipEdit: 'Główną kategorię zmieniasz w zakładce „Podstawowe”. Kategorie nadrzędne nie są dodawane automatycznie.', edit: 'Edytuj w Selly ↗' },
    { screen: 'produkt-ceny-indyw', route: 'produkty.indywidualneCeny', title: 'Ceny indywidualne', js: true, intro: 'Ceny ustalone dla wybranych klientów (adresy e-mail i telefony są maskowane).', tip: 'Ceny indywidualne klientów dla tego produktu.', tipEdit: 'Tylko klienci z pierwszej strony listy Selly; pozostałych ustawisz w Selly albo w karcie klienta.', edit: 'Edytuj w Selly ↗' },
    { screen: 'produkt-subskrypcje', route: 'produkty.produktSubskrypcje', title: 'Subskrypcje', ed: true, group: 'Subskrypcja', confirmTitle: 'Zapisać ustawienia subskrypcji produktu?', saveLabel: 'Zapisz subskrypcje',
      intro: 'Ustawienia sprzedaży tego produktu w subskrypcji (okresy, wzór ceny, prezenty).', tip: 'Zmiana dotyczy nowych subskrypcji tego produktu.' },
    { screen: 'produkt-aukcje', route: 'produkty.produktAukcje', title: 'Aukcje', ed: true, group: 'Aukcja', confirmTitle: 'Zapisać ustawienia aukcji produktu?', saveLabel: 'Zapisz aukcje',
      intro: 'Ustawienia aukcji tego produktu (tytuł, cena, limity). Zdjęcie i opis aukcji zmieniasz w Selly.', tip: 'Zdjęcie i opis aukcji — w Selly (pole pliku i edytor treści).' },
    { screen: 'produkt-pliki', route: 'menadzer.produktPliki', title: 'Pliki do pobrania', ed: true, files: true, group: 'Znakowanie plików PDF', confirmTitle: 'Zapisać znakowanie plików produktu?', saveLabel: 'Zapisz znakowanie',
      intro: 'Pliki wydawane klientom po zakupie i ich znakowanie. Lista plików z linkami do pobrania; nowy plik dodasz poniżej, usuwa je administrator.', tip: 'Plik trafia do Selly przez panel (typ sprawdzany z zawartości); katalogi plików — w Selly; usunięcie pliku z listy: tylko administrator.' },
    { screen: 'produkt-tagi', route: 'produkty.produktTagi', title: 'Tagi', pick: true, list: 'tags_assigned', emptyList: 'Produkt nie ma tagów.', intro: 'Tagi przypisane do produktu (filtrowanie i grupowanie w sklepie). Zaznacz lub odznacz istniejące tagi.',
      tip: 'Przypisane tagi; nowy tag dodasz tutaj (pole „Nowy tag”).', tipEdit: 'Zaznacz tagi, które ma mieć produkt. Zapis podmienia całą listę tagów produktu (po potwierdzeniu). Nowy tag dodasz polem „Nowy tag” — zostanie od razu zaznaczony.', edit: 'Zmień tagi w Selly ↗' },
  ],
  historia: [
    { screen: 'produkt-historia-ceny', route: 'produkty.historiaCeny', title: 'Historia ceny', intro: 'Zmiany ceny tego produktu zapisane w Selly.', tip: 'Selly udostępnia tylko historię — nie da się jej edytować.' },
    { screen: 'produkt-zdarzenia', route: 'produkty.produktZdarzenia', title: 'Zdarzenia produktu', intro: 'Dziennik zmian produktu: kto i kiedy co zmienił.', tip: 'Tylko odczyt — to dziennik Selly.' },
  ],
};

/** Zakładka „Dodatkowe” / „Historia”: sekcje zwinięte, każda wczytuje się dopiero po otwarciu. */
function sections(host, id, kind) {
  host.replaceChildren(...SECTIONS[kind].map(s => {
    const body = el('div', { class: 'pz-body' });
    let loaded = false;
    const det = el('details', { class: 'pz-sec', id: 'pzSec_' + s.screen }, el('summary', { title: s.tip }, s.title), body);
    det.addEventListener('toggle', () => { if (det.open && !loaded) { loaded = true; if (s.ed) editable(body, id, s.screen, s); else (s.pick ? pickEditor : s.js ? jsEditor : readOnly)(body, id, s); } });
    return det;
  }));
}

/** Punkt wejścia: kind = 'platnosci' | 'konfigurator' | 'dodatkowe' | 'historia'. */
export function mountProductTab(host, id, kind) {
  if (kind === 'platnosci') return editable(host, id, 'produkt-opcje', { route: 'produkty.produktOpcje', confirmTitle: 'Zapisać formy płatności i dostawy produktu?', saveLabel: 'Zapisz płatności i dostawę',
    intro: 'Które formy płatności i dostawy są dostępne dla tego produktu oraz ich koszt. Domyślnie decyduje kategoria — własną listę włączasz przełącznikiem „wg ustawień produktu”.', tip: 'Zmiana wpływa na to, co klient zobaczy w koszyku przy tym produkcie' });
  if (kind === 'konfigurator') return editable(host, id, 'produkt-wymiary', { route: 'produkty.produktWymiary', confirmTitle: 'Zapisać konfigurator wymiarów produktu?', saveLabel: 'Zapisz wymiary',
    intro: 'Produkt sprzedawany na wymiar: cennik za jednostkę oraz kształty i zakresy wymiarów wpisywanych przez klienta.', tip: 'Dotyczy tylko produktów sprzedawanych na wymiar (np. banery, tkaniny)' });
  if (kind === 'sprzedaz') return editable(host, id, 'produkt-formularz', { route: 'produkty.zmienProdukt', confirmTitle: 'Zapisać opcje sprzedaży produktu?', saveLabel: 'Zapisz opcje sprzedaży',
    pick: f => FORM_INFO.has(f.name),
    intro: 'Opcje z formularza produktu Selly, których nie ma w pozostałych zakładkach: bestseller, przedsprzedaż, negocjacja ceny, prezenty, limity ilości, import. Zapis zmienia tylko te pola.',
    tip: 'Nazwę, ceny, opisy, SEO i wymiary zmieniasz w pozostałych zakładkach — tu ich nie ma, żeby jedno pole nie miało dwóch miejsc zapisu' });
  return sections(host, id, kind);
}

/** Pojedyncza edytowalna sekcja ekranu Selly w innej zakładce (np. „Sposób wyświetlania wariantów” w Warianty), wczytywana po rozwinięciu. */
export function mountSellySection(host, id, key) {
  const S = { 'warianty-ust': { screen: 'produkt-warianty-ust', route: 'produkty.produktWarianty', title: 'Sposób wyświetlania wariantów', group: 'Wyświetlanie w sklepie',
    confirmTitle: 'Zapisać sposób wyświetlania wariantów?', saveLabel: 'Zapisz sposób wyświetlania', intro: 'Jak klient wybiera wariant na stronie produktu.', tip: 'Ustawienie Selly dla tego produktu' } }[key];
  return editable(host, id, S.screen, S);
}
