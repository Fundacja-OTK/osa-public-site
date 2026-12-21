// „Sprawdź, czy Selly samo przełączy ceny (detal + hurt)” — przycisk administratora w Ustawieniach cennika → „Kto przełącza okresy cen”.
// Serwer (Worker: modules/priceHurtLive.js, akcja price:hurtLiveTest) prowadzi przebieg krokami (kontrola widoku, sposoby na hurt, automatyzacja); tu tylko: potwierdzenie, wołanie kroków (z przerwą,
// gdy serwer czeka na Selly), postęp (krok, czas), „Przerwij i posprzątaj” oraz wynik: jeden wniosek + tabele. Treści z serwera wstawiane przez el().
import { el, flash } from '../core/ui.js?v=0b5b31f1';
import { confirmDialog } from '../core/confirm.js?v=0b5b31f1';
import { api } from '../core/client.js?v=0b5b31f1';

const opId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op' + Math.random().toString(36).slice(2) + Date.now().toString(36));
const zl = gr => (Number.isSafeInteger(gr) ? (gr / 100).toFixed(2).replace('.', ',') + ' zł' : '—');
const when = ms => { try { return new Date(ms).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return ''; } };
const mmss = ms => { const s = Math.max(0, Math.round(ms / 1e3)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const GROUP_NAME = 'OSA TEST hurt grupa';
const GROUP_WHY = { used: 'Selly pokazuje, że grupa jest jeszcze używana', unknown: 'nie dało się potwierdzić w Selly, że nikt jej nie używa', nodel: 'Selly nie pokazało przycisku usuwania', still: 'grupa nadal jest na liście Selly' };
const OUTCOME = { error: 'Sprawdzenie przerwał błąd — panel posprzątał (szczegóły niżej).', aborted: 'Sprawdzenie przerwano — panel posprzątał.' };
const MODE_CLASS = { levels: 'info', cand: 'info', no: 'warn', view: 'warn', unknown: 'warn' };

/** Sekcja (tylko administrator). → { node } */
export function hurtLiveBox() {
  const node = el('div', { class: 'cu-check', id: 'cuHurtLive' });
  let st = null, busy = false, err = '', t0 = 0, tick = null;
  const seen = x => { st = x; if (st && st.running) t0 = Date.now() - (Number(st.elapsedMs) || 0); };

  async function loop() {
    if (busy) return;
    busy = true; err = '';
    tick = tick || setInterval(() => { if (!document.contains(node) || !(st && st.running)) { clearInterval(tick); tick = null; return; } const p = node.querySelector('#cuHurtLiveTime'); if (p) p.textContent = mmss(Date.now() - t0); }, 1000);
    try {
      for (let i = 0; i < 600 && st && st.running; i++) {
        if (!document.contains(node)) break;   // widok zamknięty — przebieg można dokończyć później („Kontynuuj”)
        render();
        if (st.pollMs) await sleep(st.pollMs);
        seen(await api('price:hurtLiveTest', { mode: 'step', opId: opId() }));
        if (st.busy) await sleep(3000);
      }
    } catch (e) { err = (e && e.message) || 'błąd'; }
    busy = false;
    render();
    if (st && !st.running && st.last) flash('', st.last.line, st.last.outcome === 'ok' ? undefined : 'error');
  }
  const startDlg = () => confirmDialog({ id: 'cuHurtLiveDlg', title: 'Sprawdzić, czy Selly samo przełączy ceny (detal + hurt)?', confirmLabel: 'Uruchom sprawdzenie', write: 'produkty',
    body: el('div', null,
      el('p', null, 'Panel na Twojej sesji Selly, wyłącznie na produkcie testowym (ukrytym w sklepie):'),
      el('ul', null,
        el('li', null, 'cenę klienta „Test Test” odczyta w sklepie: przy każdym odczycie ustawi mu nowe losowe hasło (zostaje losowe), zaloguje się jako on, sprawdzi cenę na karcie produktu i w koszyku, a potem usunie produkt z koszyka — zamówienie NIE powstaje;'),
        el('li', null, 'gdy sklep nie pokaże klientowi ukrytego produktu testowego, odkryje go najwyżej na 2 min przy stanie 0 i od razu ukryje (stan wraca);'),
        el('li', null, 'najpierw sprawdzi, czy sklep pokazuje klientowi cenę jego poziomu; jeśli nie, na tym skończy;'),
        el('li', null, 'po kolei, każdy na chwilę i z przywróceniem: „Indywidualny rabat” 10 % na karcie klienta testowego, jego rabat „[ dowolny producent ]” 10 %, grupę „' + GROUP_NAME + '” typu „Rabaty wg zamówień” oraz (tylko producent z „test” w nazwie) rabat producenta „cena hurtowa 1” — i odczyta cenę klienta;'),
        el('li', null, 'gdy któryś sposób zadziała, założy jedną automatyzację „OSA TEST hurt −10%” (tylko ten produkt), poczeka, aż Selly ją uruchomi, i sprawdzi te sposoby jeszcze raz;'),
        el('li', null, 'zawsze — także po błędzie lub przerwaniu — ukryje produkt testowy, usunie automatyzację, przywróci kartę klienta, jego rabaty, rabat producenta, ceny i grupę produktu oraz poziom klienta, a grupę testową usunie.')),
      el('p', { class: 'muted small' }, 'Trwa zwykle kilka minut (najdłużej ok. 15) — postęp i czas widać na bieżąco; nie zamykaj tej strony. Twoich automatyzacji i grup panel nie rusza; gdy w Selly nie ma wolnego miejsca na automatyzację, nic nie zapisze. Panel nigdy nie wysyła maili do klienta.')),
    onConfirm: async () => {
      try { seen(await api('price:hurtLiveTest', { mode: 'start', confirm: true, opId: opId() })); }
      catch (e) { err = (e && e.message) || 'błąd'; render(); return; }
      loop();
    } });
  const abortDlg = () => confirmDialog({ id: 'cuHurtLiveAbortDlg', title: 'Przerwać sprawdzenie i posprzątać?', confirmLabel: 'Przerwij i posprzątaj', write: 'produkty',
    body: 'Panel usunie automatyzację testową „OSA TEST hurt …”, przywróci kartę (poziom cen, „Indywidualny rabat”) i rabaty klienta testowego, rabat producenta testowego oraz ceny i grupę rabatową produktu testowego (grupę testową usunie, gdy nikt jej nie używa). Twoich automatyzacji nie rusza.',
    onConfirm: async () => {
      try { seen(await api('price:hurtLiveTest', { mode: 'cleanup', confirm: true, opId: opId() })); }
      catch (e) { err = (e && e.message) || 'błąd'; render(); return; }
      loop();
    } });

  const th = (t, tip) => el('th', { scope: 'col', title: tip || t, class: tip ? 'tip' : null }, t);
  const tag = (ok, yes, no, tipYes, tipNo) => (ok === true ? el('span', { class: 'badge ok', title: tipYes }, yes) : ok === false ? el('span', { class: 'badge warn', title: tipNo }, no) : null);
  function apiTable(last) {
    const p = last.autoPct;
    return el('table', { class: 'cu-tbl', id: 'cuHurtLiveTbl' },
      el('thead', null, el('tr', null, th('Cena produktu', 'Pola produktu testowego w Selly (API): cena sklepowa i ceny poziomów 1–3'), th('Przed testem', 'Cena bez automatyzacji'),
        th('Przy −' + p + '%', 'Cena przy działającej automatyzacji „OSA TEST hurt −' + p + '%”'), th('Oczekiwane −' + p + '%', 'Cena przed testem pomniejszona o ' + p + ' % — tyle byłoby, gdyby Selly przesunęło też to pole'))),
      el('tbody', null, (last.rows || []).map(r => el('tr', { 'data-field': r.field }, el('th', { scope: 'row' }, r.label), el('td', null, zl(r.base)),
        el('td', null, zl(r.auto), r.shifted != null ? ' ' : null, tag(r.shifted, 'przesunięte', 'bez zmian', 'Cena inna niż przed testem', 'Cena taka sama jak przed testem')), el('td', null, zl(r.exp))))));
  }
  function viewLine(last) {
    const v = last.view;
    if (!v) return null;
    const src = ' (karta produktu ' + zl(v.page) + ', koszyk ' + zl(v.cart) + ')';
    const txt = v.ok === true ? 'Kontrola: sklep pokazał klientowi testowemu cenę jego poziomu 1' + src + ' — wyniki sposobów niżej są wiarygodne.'
      : v.ok === false ? 'Kontrola: sklep pokazał ' + zl(v.read) + src + ' zamiast ceny poziomu 1 (' + zl(v.set) + ') — sposobów na hurt nie da się ocenić.'
      : 'Kontrola: nie odczytano ceny klienta testowego w sklepie.';
    return el('p', { class: 'small', id: 'cuHurtView' }, el('span', { class: 'tip', title: 'Klient testowy na chwilę na poziomie 1, produkt z ceną poziomu 1 = 80 % detalu: jeśli sklep po zalogowaniu ją pokaże, liczy cenę dla klienta' }, txt));
  }
  const VERDICT = { follows: ['ok', 'idzie za automatyzacją'], fixed: ['warn', 'nie idzie za automatyzacją'], preonly: ['info', 'działa (bez automatyzacji)'], retail: ['warn', 'detal'], other: ['warn', 'inna cena'], unread: ['warn', 'nie odczytano'], skip: ['', 'pominięto'] };
  function candTable(last) {
    const p = last.autoPct;
    // cena główna = koszyk (gdy odczytany), pod nią osobno karta produktu i koszyk
    const cell = (c, x, w) => el('td', { title: 'Oczekiwane: ' + zl(c && c.exp) }, zl(c && c.read), c && c.ok != null ? ' ' : null,
      tag(c && c.ok, 'zgodne', 'inne', 'Odczyt = cena detaliczna pomniejszona o rabat (±1 gr)', 'Odczyt inny niż cena detaliczna pomniejszona o rabat'),
      x.page && x.cart ? el('div', { class: 'muted small' }, 'karta ' + zl(x.page[w]) + ' · koszyk ' + zl(x.cart[w])) : null);
    return el('table', { class: 'cu-tbl', id: 'cuHurtCandTbl' },
      el('thead', null, el('tr', null, th('Sposób na hurt', 'Ustawienie w Selly sprawdzane na chwilę na kliencie / produkcie testowym (potem przywrócone)'),
        th('Bez automatyzacji', 'Cena klienta testowego w sklepie po zalogowaniu (koszyk; pod spodem osobno karta produktu i koszyk); oczekiwana: detal pomniejszony o rabat sposobu'),
        th('Przy −' + p + '%', 'Ta sama cena przy działającej automatyzacji „OSA TEST hurt −' + p + '%”; oczekiwana: nowy detal pomniejszony o rabat'),
        th('Wynik', 'Czy sposób daje cenę hurtową, która sama idzie za automatyzacją zmian cen'))),
      el('tbody', null, (last.cands || []).map(x => {
        const [cls, label] = VERDICT[x.verdict] || ['', x.verdict];
        return el('tr', { 'data-cand': x.key }, el('th', { scope: 'row' }, x.label + (x.pct ? ' (−' + x.pct + ' %)' : '')),
          x.verdict === 'skip' ? el('td', { colspan: '2', class: 'muted' }, x.why || 'pominięto') : cell(x.pre, x, 'pre'), x.verdict === 'skip' ? null : cell(x.post, x, 'post'),
          el('td', null, el('span', { class: 'badge ' + cls, title: x.text }, label)));
      })));
  }

  function result(last) {
    if (!last) return null;
    const notes = [], cl = last.cleanup || {};
    if (last.client && !last.client.used) notes.push('Ceny klienta: ' + last.client.why + ' — sposobów na hurt nie sprawdzono.');
    const rest = last.cardRest != null ? last.cardRest : ((last.cands || []).find(x => x.rest != null) || {}).rest;
    if (rest != null) notes.push('API klientów przy „Indywidualnym rabacie” podaje poziom cen: ' + rest + ' (raport licencji i panel dzielą klientów wg tego poziomu).');
    if (cl.passRandom) notes.push('Klient testowy „Test Test” ma teraz losowe hasło ustawione przez test (do logowania w sklepie) — to celowe; hasła nigdzie nie zapisano.');
    if (last.shop && last.shop.activated) notes.push('Konto „Test Test” włączone na stałe (decyzja właściciela).');
    if (last.shop && last.shop.visN) notes.push('Produkt testowy był na chwilę widoczny w sklepie (' + last.shop.visN + ' razy, najdłużej ' + mmss((last.shop.visMaxS || 0) * 1e3) + ' min, przy stanie 0) — sklep nie pokazywał go klientowi, gdy był ukryty.');
    if (cl.cartEmptied === false) notes.push('UWAGA: produkt testowy został w koszyku klienta „Test Test” (sklep nie pokazał przycisku usuwania) — usuń go z koszyka po zalogowaniu jako ten klient.');
    if (cl.productHidden === false) notes.push('UWAGA: produkt testowy może być nadal widoczny w sklepie — ukryj go w Selly.');
    if (cl.discZero) notes.push('Selly nie pokazało przycisku usuwania rabatu klienta — rabat testowy „[ dowolny producent ]” klienta „Test Test” ustawiono na 0 %; można go usunąć w Selly.');
    if (last.inactive) notes.push('Automatyzacja nie uruchomiła się w Selly w czasie testu (12 min) — nie rozstrzygnięto.');
    else if (last.autoS != null) notes.push('Selly uruchomiło automatyzację po ' + mmss(last.autoS * 1e3) + ' min od założenia.');
    if (cl.selfRestored === false) notes.push('Po usunięciu automatyzacji Selly nie przywróciło od razu ceny — panel wpisał ceny sprzed testu.');
    if (cl.groupLeft) notes.push('Grupa testowa „' + GROUP_NAME + '” została w Selly (' + (GROUP_WHY[cl.groupWhy] || 'nie usunięto') + ') — usuń ją ręcznie, gdy nie będzie używana.');
    if (cl.left || !cl.clientRestored || cl.cardRestored === false || cl.discRemoved === false || cl.marzeRestored === false || !cl.pricesRestored || !cl.groupRestored) notes.push('UWAGA: ' + [cl.left ? 'w Selly zostało ' + cl.left + ' automatyzacji „OSA TEST hurt …” — usuń je ręcznie' : '', !cl.clientRestored || cl.cardRestored === false ? 'sprawdź poziom cen i „Indywidualny rabat” klienta „Test Test”' : '', cl.discRemoved === false ? 'usuń rabat „[ dowolny producent ]” klienta „Test Test”' : '', cl.marzeRestored === false ? 'sprawdź „cena hurtowa 1” producenta testowego (Producenci – rabaty)' : '', !cl.pricesRestored || !cl.groupRestored ? 'sprawdź ceny, ceny poziomów i grupę rabatową produktu testowego ' + last.product : ''].filter(Boolean).join('; ') + '.');
    const k = last.conclusion || {};
    return el('div', { id: 'cuHurtLiveOut', 'data-outcome': last.outcome, 'data-mode': k.mode || '' },
      el('p', { class: 'notice ' + (last.outcome === 'ok' ? MODE_CLASS[k.mode] || 'info' : 'warn'), id: 'cuHurtLiveLine' }, el('strong', null, last.line)),
      last.detail ? el('p', { class: 'small', id: 'cuHurtLiveDetail' }, last.detail) : null,
      OUTCOME[last.outcome] ? el('p', { class: 'small' }, OUTCOME[last.outcome]) : null,
      viewLine(last),
      (last.cands || []).length ? el('h5', null, el('span', { class: 'tip', title: 'Każdy sposób: ustawienie na chwilę, odczyt ceny klienta testowego, przywrócenie — raz bez automatyzacji, raz przy niej' }, 'Sposoby na hurt (ceny klienta testowego)')) : null,
      (last.cands || []).length ? candTable(last) : null,
      last.active && (last.rows || []).length ? apiTable(last) : null,
      ...notes.map(t => el('p', { class: 'muted small' }, t)),
      el('p', { class: 'muted small' }, 'Sprawdzono ' + when(last.ms) + (last.by ? ' (' + last.by + ')' : '') + ' w ' + mmss((last.durationS || 0) * 1e3) + ' min, produkt testowy ' + last.product + '. Automatyzacji utworzono: ' + (cl.made || 0) + ', usunięto: ' + (cl.removed || 0) + (cl.groupUsed ? '; grupa testowa: ' + (cl.groupDeleted ? 'usunięta' : cl.groupLeft ? 'została' : '—') : '') + '.'));
  }
  function render() {
    const running = !!(st && st.running), restore = !!(st && st.needsRestore);
    const btn = el('button', { type: 'button', class: 'secondary small', id: 'cuHurtLiveRun', write: 'produkty', disabled: running || busy || restore,
      title: running ? 'Sprawdzenie już trwa' : restore ? 'Najpierw przywróć produkt testowy' : 'Na kliencie i produkcie testowym sprawdza po kolei sposoby na hurt (rabat klienta, grupa, rabat producenta) i — gdy któryś działa — czy idzie za automatyzacją −10% — zwykle kilka minut', onclick: startDlg },
    'Sprawdź, czy Selly samo przełączy ceny (detal + hurt)');
    node.replaceChildren(
      el('h4', null, el('span', { class: 'tip', title: 'Odpowiada na pytanie: czy tryb Selly (okresy cen przełączane automatyzacjami Selly) może działać bez automatu panelu — także dla cen hurtowych (poziomy 1–3)' }, 'Czy Selly samo przełączy ceny hurtowe?')),
      el('div', { class: 'cu-row' }, btn,
        running && !busy ? el('button', { type: 'button', class: 'ghost small', id: 'cuHurtLiveGo', title: 'Dokończ rozpoczęte sprawdzenie', onclick: loop }, 'Kontynuuj') : null,
        running ? el('button', { type: 'button', class: 'ghost small', id: 'cuHurtLiveAbort', title: 'Usuwa automatyzację testową i przywraca ceny, grupę produktu oraz poziom klienta', onclick: abortDlg }, 'Przerwij i posprzątaj') : null),
      running ? el('p', { class: 'notice info', id: 'cuHurtLiveStep', role: 'status' },
        el('span', { class: 'tip', title: 'Kroki bez czekania idą od razu; czeka się tylko na chwilę, w której Selly samo uruchamia automatyzację' }, st.cleaning ? 'Sprzątanie' : 'Krok ' + st.stepNo + ' z ' + st.steps),
        ': ' + (st.step || '…') + ' · czas ', el('span', { id: 'cuHurtLiveTime' }, mmss(Date.now() - (t0 || Date.now()))),
        st.stale ? ' (przebieg wstrzymany — kliknij „Kontynuuj” albo „Przerwij i posprzątaj”)' : '', '. Nie zamykaj tej strony.') : null,
      restore ? el('p', { class: 'notice warn', id: 'cuHurtRestore', role: 'alert' },
        'Produkt testowy ' + (st.restoreProduct || '') + ' wymaga przywrócenia — poprzednie sprawdzenie nie przywróciło jego grupy i cen poziomów. ',
        el('button', { type: 'button', class: 'secondary small', id: 'cuHurtRestoreBtn', write: 'produkty', disabled: busy, title: 'Wpisuje grupę rabatową i ceny poziomów 1–3 sprzed testu i usuwa grupę testową, gdy nikt jej nie używa', onclick: abortDlg }, 'Przywróć produkt testowy')) : null,
      err ? el('p', { class: 'notice error', role: 'alert' }, err) : null,
      running ? null : result(st && st.last));
  }
  render();
  api('price:hurtLiveTest', { mode: 'get' }).then(x => { seen(x); render(); }).catch(e => { err = (e && e.message) || 'błąd'; render(); });
  return { node };
}
