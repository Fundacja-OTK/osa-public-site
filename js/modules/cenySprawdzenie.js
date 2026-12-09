// „Ustawienia cennika” → „Sprawdzenie zapisu w Selly” (tylko administrator panelu): próbny zapis grupy rabatowej (price:groupProbe) i harmonogramu
// w „Automatyzacjach zmian cen” (price:autoProbe) na WŁASNEJ sesji Selly administratora — wyłącznie produkt testowy i nazwy testowe (pilnuje serwer).
// Kroki: Podgląd (dry, nic nie wysyła) → Uruchom sprawdzenie (run) → wynik zgodny / niezgodny → Posprzątaj (cleanup) i przy zgodności odblokowanie zapisu.
// „Odblokuj” także po odświeżeniu strony: serwer pamięta ostatni przebieg (gate.probes z price:get / price:meta — dziennik audytu) i w price:verifySet
// sam sprawdza, że był zgodny i świeży (PROBE_VALID_MS); przeglądarka tylko pokazuje przycisk.
// Treść z serwera wyłącznie przez el() (textContent).

import { el, flash, syncedLabel } from '../core/ui.js?v=af08858';
import { confirmDialog } from '../core/confirm.js?v=af08858';
import { api, ctx } from '../core/client.js?v=af08858';

const opId = () => 'chk-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
const yes = v => (v ? 'TAK' : 'NIE');

/** Opis ostatniego przebiegu (gate.probes.group / .auto): { ms, by, ok, valid } → zdanie albo ''. */
export function probeLine(p, days = 7) {
  if (!p || !p.ms) return '';
  const who = String(p.by || '').replace(/@.*$/, '');
  const tail = p.valid ? ' — odblokowanie możliwe do ' + syncedLabel(p.ms + days * 86400e3) : p.ok ? ' — starsze niż ' + days + ' dni albo inny produkt testowy: uruchom ponownie, żeby odblokować' : '';
  return 'Ostatnie sprawdzenie: ' + syncedLabel(p.ms) + (who ? ' (' + who + ')' : '') + ', ' + (p.ok ? 'zgodne' : 'niezgodne') + tail + '.';
}

/**
 * Sekcja sprawdzenia. o: { testProductId = '9002', gate: { groupsVerified, schedVerified, probes?: { group, auto, validDays } } }. Zwraca null dla nie-administratora (serwer i tak odmawia).
 */
export function writeCheckSection(o = {}) {
  if (!(ctx.boot && ctx.boot.isAdmin)) return null;
  const testId = String(o.testProductId || (o.gate && o.gate.testProductId) || '9002');
  const gate = { ...(o.gate || {}) };
  const card = (kind) => {
    const isGroup = kind === 'group';
    const action = isGroup ? 'price:groupProbe' : 'price:autoProbe';
    const testName = isGroup ? 'OSA TEST pakiety' : 'OSA TEST harmonogram';
    const out = el('div', { class: 'cu-check-out', id: 'cuChk' + kind + 'Out', 'aria-live': 'polite' });
    const runBtn = el('button', { type: 'button', class: 'secondary', id: 'cuChk' + kind + 'Run', write: 'produkty', disabled: true, title: 'Najpierw „Podgląd” — pokaże, co zostanie wysłane' }, 'Uruchom sprawdzenie');
    const cleanBtn = el('button', { type: 'button', class: 'ghost', id: 'cuChk' + kind + 'Clean', write: 'produkty',
      title: isGroup ? 'Przywraca poprzednią grupę produktu testowego i usuwa grupę „' + testName + '” (tylko ją)' : 'Usuwa z Selly automatyzacje o nazwie „' + testName + '” (tylko je)' }, 'Posprzątaj');
    const unlockBtn = el('button', { type: 'button', class: 'secondary', id: 'cuChk' + kind + 'Ok', write: 'produkty', hidden: true,
      title: isGroup ? 'Odblokowuje dla wszystkich automatyczne dobieranie grup rabatowych przy zapisie cen' : 'Odblokowuje zapis harmonogramu cen do „Automatyzacji zmian cen” Selly' },
      isGroup ? 'Grupy sprawdzone — odblokuj zapis' : 'Harmonogram sprawdzony — odblokuj zapis');
    const probes = gate.probes || {}, last = probes[isGroup ? 'group' : 'auto'] || null, days = Number(probes.validDays) || 7;
    const lastLine = el('p', { class: 'muted small', id: 'cuChk' + kind + 'Last', title: 'Wynik zapamiętany przez serwer — „Odblokuj” działa ' + days + ' dni po zgodnym sprawdzeniu, także po odświeżeniu strony' }, probeLine(last, days));
    if (!(isGroup ? gate.groupsVerified : gate.schedVerified) && last && last.valid) unlockBtn.hidden = false;
    const show = (cls, lines) => out.replaceChildren(el('div', { class: 'notice ' + cls }, lines.filter(Boolean).map((t, i) => (i ? el('div', { class: 'small' }, t) : el('strong', null, t)))));
    const call = async (params, label) => {
      try { return await api(action, params); } catch (e) { show('error', [label + ': ' + ((e && e.message) || 'błąd')]); return null; }
    };
    const preview = el('button', { type: 'button', class: 'secondary', id: 'cuChk' + kind + 'Dry', title: 'Odczytuje formularz z Selly i pokazuje, co zostałoby wysłane — niczego nie zapisuje' }, 'Podgląd');
    preview.onclick = async () => {
      const r = await call({ mode: 'dry' }, 'Podgląd');
      if (!r) return;
      if (isGroup) {
        show(r.plan ? 'info' : 'warn', [r.plan ? 'Podgląd: zapis jest możliwy (nic nie wysłano).' : 'Podgląd: formularz Selly nie pasuje — ' + (r.why || 'brak opcji'),
          'Produkt testowy: ' + r.product + ' (teraz w grupie nr ' + (r.productGroup || '0') + ')' + (r.testGroup ? '; grupa testowa już istnieje (nr ' + r.testGroup + ') — zostanie nadpisana' : ''),
          'Progi testowe: ' + r.probeTiers, r.plan ? 'Pola progów: ' + r.plan.tierFields.length + ' (nowe ' + r.plan.added + ', zmienione ' + r.plan.updated + ', usunięte ' + r.plan.removed + '); trasa zapisu: ' + r.action : '']);
        runBtn.disabled = !r.plan; runBtn.title = r.plan ? 'Tworzy w Selly grupę „' + testName + '” i przypina do niej tylko produkt ' + testId : 'Formularz Selly nie pasuje — zapis wyłączony';
      } else {
        show(r.ready ? 'info' : 'warn', [r.ready ? 'Podgląd: zapis próbny jest możliwy (nic nie wysłano).' : 'Podgląd: zapis próbny jeszcze niedostępny.', r.why,
          'Budowa danych automatyzacji w Selly: ' + ((r.initShape || []).length ? (r.initShape || []).length + ' pól' : 'nie odczytano') + ' (automatyzacja Selly ma jedną wartość — obejmuje cenę sklepową)',
          'Automatyzacji na liście: ' + r.listRows + (r.testRows ? ' (w tym testowych: ' + r.testRows + ' — najpierw „Posprzątaj”)' : ''),
          r.would ? 'Zostanie wysłane: produkt ' + r.would.product + ', „' + r.would.name + '”, od ' + r.would.from + ' na jeden dzień, ' + 'cena stała = bieżąca cena' + ' (bez zmiany cen w sklepie)' : '']);
        runBtn.disabled = !r.ready || !!r.testRows; runBtn.title = !r.ready ? (r.why || 'Zapis próbny niedostępny') : r.testRows ? 'Najpierw „Posprzątaj”' : 'Tworzy w Selly automatyzację „' + testName + '” dla produktu ' + testId;
      }
    };
    runBtn.onclick = () => confirmDialog({ id: 'cuChk' + kind + 'Dlg', title: 'Uruchomić sprawdzenie zapisu w Selly?', write: 'produkty', confirmLabel: 'Uruchom sprawdzenie',
      body: isGroup ? 'Panel utworzy w Selly grupę rabatową „' + testName + '” i przypnie do niej tylko produkt testowy ' + testId + '. Potem odczyta, jak Selly to zapisał. Na koniec możesz to posprzątać jednym kliknięciem.'
        : 'Panel utworzy w Selly automatyzację „' + testName + '” dla produktu testowego ' + testId + ' z jego bieżącymi cenami (od jutra, na jeden dzień — ceny w sklepie się nie zmienią). Potem odczyta, jak Selly to zapisał. Na koniec możesz to posprzątać jednym kliknięciem.',
      onConfirm: async () => {
        const r = await call({ mode: 'run', confirm: true, opId: opId() }, 'Sprawdzenie');
        if (!r) return;
        if (isGroup) {
          show(r.ok ? 'ok' : 'error', [r.ok ? 'Zgodne: Selly zapisał progi tak jak w planie, a produkt ' + r.product + ' jest w grupie.' : 'Niezgodne — sprawdź szczegóły i posprzątaj.',
            'Grupa znaleziona po zapisie: ' + yes(r.found) + (r.group ? ' (nr ' + r.group + ')' : '') + '; typ „Rabaty wg ilości”: ' + yes(r.quantityType),
            'Progi zgodne z planem: ' + yes(r.tiersOk), 'Plan: ' + r.want, r.got ? 'W Selly: ' + r.got : '', 'Produkt przypięty: ' + yes(r.assigned),
            r.ok ? 'Sprawdź jeszcze cenę w koszyku sklepu dla 10 i 50 szt. produktu ' + r.product + ' — potem odblokuj zapis.' : (r.tiersOk ? '' : 'Inny układ pól progów — zgłoś wynik (styl ' + r.style + ').')]);
        } else {
          show(r.ok ? 'ok' : 'error', [r.ok ? 'Zgodne: Selly zapisał automatyzację z produktem, datą i ceną z planu.' : 'Niezgodne — sprawdź szczegóły i posprzątaj.',
            'Automatyzacja znaleziona po zapisie: ' + yes(r.found),
            r.found ? '' : 'Odpowiedź Selly na zapis: ' + (r.saveOk ? 'sukces' : 'odmowa') + (r.saveStatus ? ' (kod ' + r.saveStatus + ')' : '') + (r.saveMsg ? ' — „' + r.saveMsg + '”' : '') + (r.saveKeys && r.saveKeys.length && !r.saveMsg ? ' · pola: ' + r.saveKeys.join(', ') : ''),
            r.checks ? Object.entries(r.checks).map(([k, v]) => k + ': ' + (v === null ? 'nie odczytano' : yes(v))).join(', ') : '',
            // cena stała: plan panelu vs. wyliczenie Selly i to, co Selly zapisało w wierszu produktu (ceny sklepu)
            r.fixed ? 'Cena stała: plan ' + (r.fixed.planGr == null ? '—' : (r.fixed.planGr / 100).toFixed(2) + ' zł') + ', Selly liczy ' + (r.fixed.calcGr == null ? '—' : (r.fixed.calcGr / 100).toFixed(2) + ' zł') +
              (r.fixed.after ? ' · w Selly: nadpisanie ' + (r.fixed.after.override ? 'tak' : 'nie') + ', cena stała „' + r.fixed.after.priceOverride + '”, cena ' + r.fixed.after.price + ', po zmianie ' + r.fixed.after.calc + (r.fixed.after.ignore ? ', pominięty' : '') + ', wierszy ' + r.fixed.after.rows : ' · wiersza produktu nie odczytano') : '',
            r.why ? 'Uwaga: ' + r.why : '']);
        }
        unlockBtn.hidden = !r.ok || (isGroup ? gate.groupsVerified : gate.schedVerified);
        lastLine.textContent = probeLine({ ms: Date.now(), ok: !!r.ok, valid: !!r.ok }, days);
        runBtn.disabled = true;
      } });
    cleanBtn.onclick = () => confirmDialog({ id: 'cuChk' + kind + 'CleanDlg', title: 'Posprzątać po sprawdzeniu?', write: 'produkty', confirmLabel: 'Posprzątaj',
      body: isGroup ? 'Produkt ' + testId + ' wróci do poprzedniej grupy, a grupa „' + testName + '” zostanie usunięta (tylko gdy nie ma w niej innych produktów).' : 'Z Selly zostaną usunięte automatyzacje o nazwie „' + testName + '” — inne automatyzacje zostają.',
      onConfirm: async () => {
        const r = await call({ mode: 'cleanup', confirm: true, opId: opId() }, 'Sprzątanie');
        if (!r) return;
        show(isGroup ? (r.deleted || !r.group ? 'ok' : 'warn') : (r.left ? 'warn' : 'ok'), isGroup
          ? ['Sprzątanie: ' + (r.group ? 'grupa nr ' + r.group + (r.deleted ? ' usunięta' : ' NIE usunięta') : 'grupy testowej nie było'), r.restored === null ? '' : 'Grupa produktu przywrócona: ' + yes(r.restored), r.why]
          : ['Sprzątanie: usunięto ' + r.deleted + (r.left ? ', zostało ' + r.left + ' — usuń ręcznie w Selly' : '')]);
      } });
    unlockBtn.onclick = () => confirmDialog({ id: 'cuChk' + kind + 'OkDlg', title: isGroup ? 'Odblokować zapis grup rabatowych?' : 'Odblokować harmonogram w Selly?', write: 'produkty',
      confirmLabel: 'Potwierdzam — odblokuj', body: isGroup ? 'Potwierdzasz, że sprawdzenie było zgodne i cena w koszyku dla progów zgadza się z kalkulacją. Od teraz przy „Zapisz ceny w Selly” panel sam dobierze grupę rabatową.'
        : 'Potwierdzasz, że sprawdzenie było zgodne. Od teraz przy „Zapisz ceny w Selly” panel zaplanuje zmiany cen w „Automatyzacjach zmian cen” Selly (panel tylko sprawdza, czy Selly zmienił ceny — sam ich nie zmienia; zostaje jako kontrola).',
      onConfirm: async () => {
        try { await api('price:verifySet', { ...(isGroup ? { groupsVerified: true } : { schedVerified: true }), confirm: true, opId: opId() }); }
        catch (e) { show('error', ['Nie odblokowano: ' + ((e && e.message) || 'błąd')]); unlockBtn.hidden = true; return; }
        if (isGroup) gate.groupsVerified = true; else gate.schedVerified = true;
        unlockBtn.hidden = true;
        flash('', isGroup ? 'Zapis grup rabatowych odblokowany' : 'Harmonogram w Selly odblokowany');
      } });
    const done = isGroup ? gate.groupsVerified : gate.schedVerified;
    return el('div', { class: 'cu-check', id: 'cuChk' + kind },
      el('h4', null, isGroup ? 'Rabaty za ilość — grupa rabatowa' : 'Harmonogram cen — „Automatyzacje zmian cen”',
        done ? el('span', { class: 'badge ok', title: 'Administrator potwierdził zgodny zapis' }, ' sprawdzone') : null),
      el('p', { class: 'muted small' }, isGroup
        ? 'Panel utworzy w Selly testową grupę rabatową i przypnie do niej tylko produkt testowy ' + testId + '. Potem odczyta, jak Selly to zapisał. Na koniec możesz to posprzątać jednym kliknięciem.'
        : 'Panel utworzy w Selly testową automatyzację zmiany cen dla produktu testowego ' + testId + ' (z jego bieżącymi cenami — sklep się nie zmieni). Potem odczyta, jak Selly to zapisał. Na koniec możesz to posprzątać jednym kliknięciem.'),
      lastLine, el('div', { class: 'cu-row cu-files' }, preview, runBtn, cleanBtn, unlockBtn), out);
  };
  // „Przełączanie cen okresów”: panel wpisuje ceny okresu (sklepową i poziomy 1–3) na początku okresu (Worker: modules/priceHurt.js, price:hurtSet) — wyłącznik
  // dla wszystkich produktów; domyślnie włączony po potwierdzeniu formatu poziomów, administrator może wyłączyć
  const hurtCard = () => {
    const h = { ...(gate.hurt || {}) };
    const out = el('div', { class: 'cu-check-out', id: 'cuChkHurtOut', 'aria-live': 'polite' });
    const btn = el('button', { type: 'button', class: 'secondary', id: 'cuChkHurtSw', write: 'produkty' });
    const state = el('span', { id: 'cuChkHurtState' });
    const paint = () => {
      const active = h.on && gate.levelsVerified;
      btn.textContent = h.on ? 'Wyłącz przełączanie cen okresów' : 'Włącz przełączanie cen okresów';
      btn.disabled = !h.on && !gate.levelsVerified;
      btn.title = btn.disabled ? 'Najpierw potwierdź format cen poziomów (zapis cen na produkcie testowym ' + testId + ' i potwierdzenie w widoku „Ceny”)'
        : h.on ? 'Panel przestanie zmieniać ceny na początku okresów — zostaną takie, jak ostatnio zapisane' : 'Panel zacznie sam wpisywać ceny okresów (sklepową i hurt) z zapisanych planów o północy początku każdego okresu';
      state.replaceChildren(active ? el('span', { class: 'badge ok', title: 'Panel wpisuje ceny okresu (sklepową i poziomy 1–3) na początku każdego okresu' }, ' włączone')
        : h.on ? el('span', { class: 'badge warn', title: 'Włączy się samo po potwierdzeniu formatu cen poziomów' }, ' czeka na potwierdzenie formatu')
        : el('span', { class: 'badge warn', title: 'Ceny zostają takie, jak zapisane z kalkulatora' }, ' wyłączone'));
    };
    paint();
    btn.onclick = () => confirmDialog({ id: 'cuChkHurtDlg', title: h.on ? 'Wyłączyć przełączanie cen okresów?' : 'Włączyć przełączanie cen okresów?', write: 'produkty', confirmLabel: h.on ? 'Wyłącz' : 'Potwierdzam — włącz',
      body: h.on ? 'Panel przestanie zmieniać ceny (sklepowe i hurtowe) na początku okresów — w Selly zostaną ceny ostatnio zapisane. Po zmianie okresu trzeba będzie zapisać ceny ręcznie.'
        : 'Od najbliższej północy, w której zaczyna się okres, panel sam wpisze w Selly ceny (sklepową i poziomy 1–3) z planu zapisanego przy „Zapisz ceny w Selly” — dla wszystkich produktów z włączoną zmianą cen wg kalendarza. '
          + 'Produkty, w których okres zmienił się od ostatniego zapisu, przełączy od razu. Podgląd na sucho: scripts/panel-admin.ps1 -Run hurtswitch.',
      onConfirm: async () => {
        const on = !h.on;
        try { await api('price:hurtSet', { on, confirm: true, opId: opId() }); }
        catch (e) { out.replaceChildren(el('div', { class: 'notice error' }, 'Nie zmieniono: ' + ((e && e.message) || 'błąd'))); return; }
        h.on = on; gate.hurt = h; paint();
        flash('', on ? 'Przełączanie cen okresów włączone' : 'Przełączanie cen okresów wyłączone');
      } });
    return el('div', { class: 'cu-check', id: 'cuChkhurt' },
      el('h4', null, 'Przełączanie cen okresów', state),
      el('p', { class: 'muted small' }, 'Panel o północy początku każdego okresu wpisuje w Selly ceny z zapisanego planu — cenę sklepową i poziomy 1–3 '
        + '(ta sama droga zapisu co „Zapisz ceny w Selly”, z odczytem kontrolnym). Nie trzeba co okres zapisywać cen ponownie. Włączone domyślnie po potwierdzeniu formatu cen poziomów.'),
      el('div', { class: 'cu-row cu-files' }, btn), out);
  };
  return el('details', { class: 'cu-sec card cu-fold', id: 'cuSecCheck' },
    el('summary', { title: 'Tylko administrator: próbny zapis na produkcie testowym, odczyt kontrolny i odblokowanie zapisu dla wszystkich' }, 'Sprawdzenie zapisu w Selly'),
    el('p', { class: 'muted small' }, 'Zapis robi Twoja sesja Selly. Dotyczy wyłącznie produktu testowego (ID ' + testId + ') i obiektów o nazwach testowych — innych nie zmienia.'),
    card('group'), card('auto'), hurtCard());
}
