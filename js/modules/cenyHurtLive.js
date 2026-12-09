// „Sprawdź, czy automatyzacje Selly zmieniają ceny hurtowe” — przycisk administratora w Ustawieniach cennika → „Kto przełącza okresy cen”.
// Serwer (Worker: modules/priceHurtLive.js, akcja price:hurtLiveTest) prowadzi przebieg krokami; tu tylko: potwierdzenie, wołanie kroków (z przerwą,
// gdy serwer czeka na Selly), postęp, „Przerwij i posprzątaj” oraz tabela wyniku. Treści z serwera wstawiane przez el() (textContent).
import { el, flash } from '../core/ui.js?v=8b31f2c';
import { confirmDialog } from '../core/confirm.js?v=8b31f2c';
import { api } from '../core/client.js?v=8b31f2c';

const opId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op' + Math.random().toString(36).slice(2) + Date.now().toString(36));
const zl = gr => (Number.isSafeInteger(gr) ? (gr / 100).toFixed(2).replace('.', ',') + ' zł' : '—');
const when = ms => { try { return new Date(ms).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return ''; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const COLS = [['base', 'Przed testem', 'Ceny bez automatyzacji'], ['fixed', 'Przy −1 zł', 'Przy automatyzacji kwotowej „OSA TEST hurt −1 zł” (−1,00 zł)'], ['percent', 'Przy −10%', 'Przy automatyzacji procentowej „OSA TEST hurt −10%”']];
const OUTCOME = { ok: '', error: 'Sprawdzenie przerwał błąd — automatyzacje testowe usunięto, poziom klienta i ceny przywrócono (szczegóły niżej).', aborted: 'Sprawdzenie przerwano — automatyzacje testowe usunięto.', noslot: '' };

/** Sekcja (tylko administrator). → { node } */
export function hurtLiveBox() {
  const node = el('div', { class: 'cu-check', id: 'cuHurtLive' });
  let st = null, busy = false, err = '';

  async function loop() {
    if (busy) return;
    busy = true; err = '';
    try {
      for (let i = 0; i < 400 && st && st.running; i++) {
        if (!document.contains(node)) break;   // widok zamknięty — przebieg można dokończyć później („Kontynuuj”)
        render();
        if (st.pollMs) await sleep(st.pollMs);
        st = await api('price:hurtLiveTest', { mode: 'step', opId: opId() });
        if (st.busy) await sleep(5000);
      }
    } catch (e) { err = (e && e.message) || 'błąd'; }
    busy = false;
    render();
    if (st && !st.running && st.last) flash('', st.last.line, st.last.outcome === 'ok' ? undefined : 'error');
  }
  const startDlg = () => confirmDialog({ id: 'cuHurtLiveDlg', title: 'Sprawdzić, czy automatyzacje Selly zmieniają ceny hurtowe?', confirmLabel: 'Uruchom sprawdzenie', write: 'produkty',
    body: el('div', null,
      el('p', null, 'Panel na Twojej sesji Selly:'),
      el('ul', null,
        el('li', null, 'odczyta ceny produktu testowego (ukrytego w sklepie): sklepową i poziomy 1–3 oraz cenę, jaką Selly liczy klientowi „Test Test” przy każdym poziomie (formularz „Dodaj zamówienie” — tylko podgląd, zamówienie NIE powstaje);'),
        el('li', null, 'założy automatyzację „OSA TEST hurt −1 zł” (tylko ten produkt, najwyżej 20 min), poczeka, aż Selly ją uruchomi, odczyta ceny i ją usunie; potem to samo z „OSA TEST hurt −10%”;'),
        el('li', null, 'na chwilę zmieni poziom cen klienta „Test Test” i od razu go przywróci; na końcu sprawdzi, że ceny produktu wróciły.')),
      el('p', { class: 'muted small' }, 'Trwa ok. 5–20 minut — nie zamykaj tej strony. Twoich automatyzacji panel nie rusza; gdy w Selly nie ma wolnego miejsca na automatyzację, nic nie zapisze. Można uruchomić raz na 10 minut.')),
    onConfirm: async () => {
      try { st = await api('price:hurtLiveTest', { mode: 'start', confirm: true, opId: opId() }); }
      catch (e) { err = (e && e.message) || 'błąd'; render(); return; }
      loop();
    } });
  const abortDlg = () => confirmDialog({ id: 'cuHurtLiveAbort', title: 'Przerwać sprawdzenie i posprzątać?', confirmLabel: 'Przerwij i posprzątaj', write: 'produkty',
    body: 'Panel usunie automatyzacje testowe „OSA TEST hurt …”, przywróci poziom cen klienta testowego i ceny produktu testowego. Twoich automatyzacji nie rusza.',
    onConfirm: async () => {
      try { st = await api('price:hurtLiveTest', { mode: 'cleanup', confirm: true, opId: opId() }); }
      catch (e) { err = (e && e.message) || 'błąd'; render(); return; }
      loop();
    } });

  function table(last) {
    const th = (t, tip) => el('th', { scope: 'col', title: tip || t, class: tip ? 'tip' : null }, t);
    const cell = (c, base) => {
      if (!c) return el('td', null, '—');
      const tip = 'Pole produktu w API: ' + zl(c.api) + (c.form != null ? '; formularz „Dodaj zamówienie” (klient testowy): ' + zl(c.form) : '');
      const tag = base ? null : c.shifted === true ? el('span', { class: 'badge warn', title: 'Cena inna niż przed testem' }, 'przesunięte') : c.shifted === false ? el('span', { class: 'badge ok', title: 'Cena taka sama jak przed testem' }, 'bez zmian') : null;
      return el('td', { title: tip }, zl(c.val), tag ? ' ' : null, tag);
    };
    return el('table', { class: 'cu-tbl', id: 'cuHurtLiveTbl' },
      el('thead', null, el('tr', null, th('Cena', 'Cena sklepowa (detaliczna) i ceny poziomów 1–3 produktu testowego'), ...COLS.map(([, t, tip]) => th(t, tip)))),
      el('tbody', null, (last.rows || []).map(r => el('tr', { 'data-field': r.field }, el('th', { scope: 'row' }, r.label), ...COLS.map(([k]) => cell(r[k], k === 'base'))))));
  }
  function result(last) {
    if (!last) return null;
    const notes = [];
    if (last.client && !last.client.used) notes.push('Ceny klienta: ' + last.client.why + ' — porównano pola produktu z API.');
    for (const k of ['fixed', 'percent']) if (last.inactive && last.inactive[k]) notes.push('Automatyzacja ' + (k === 'fixed' ? '−1 zł' : '−10%') + ' nie uruchomiła się w Selly w czasie testu (12 min) — tej części nie rozstrzygnięto.');
    const cl = last.cleanup || {};
    if (cl.byPanel && cl.byPanel.length) notes.push('Selly nie przywróciło samo cen po usunięciu automatyzacji — panel wpisał ceny sprzed testu.');
    if (cl.left || !cl.clientRestored || !cl.pricesRestored) notes.push('UWAGA: ' + [cl.left ? 'w Selly zostało ' + cl.left + ' automatyzacji „OSA TEST hurt …” — usuń je ręcznie' : '', !cl.clientRestored ? 'sprawdź poziom cen klienta „Test Test”' : '', !cl.pricesRestored ? 'sprawdź ceny produktu testowego ' + last.product : ''].filter(Boolean).join('; ') + '.');
    return el('div', { id: 'cuHurtLiveOut', 'data-outcome': last.outcome },
      el('p', { class: 'notice ' + (last.outcome === 'ok' ? 'info' : 'warn'), id: 'cuHurtLiveLine' }, el('strong', null, last.line)),
      OUTCOME[last.outcome] ? el('p', { class: 'small' }, OUTCOME[last.outcome]) : null,
      last.outcome !== 'noslot' ? table(last) : null,
      ...notes.map(t => el('p', { class: 'muted small' }, t)),
      el('p', { class: 'muted small' }, 'Sprawdzono ' + when(last.ms) + (last.by ? ' (' + last.by + ')' : '') + ', produkt testowy ' + last.product + '. Utworzono automatyzacji: ' + (cl.made || 0) + ', usunięto: ' + (cl.removed || 0) + '.'));
  }
  function render() {
    const running = !!(st && st.running);
    const btn = el('button', { type: 'button', class: 'secondary small', id: 'cuHurtLiveRun', write: 'produkty', disabled: running || busy,
      title: running ? 'Sprawdzenie już trwa' : 'Zakłada na chwilę dwie automatyzacje testowe na produkcie testowym i porównuje ceny hurtowe przed i w trakcie — około 5–20 minut', onclick: startDlg },
    'Sprawdź, czy automatyzacje Selly zmieniają ceny hurtowe');
    node.replaceChildren(
      el('h4', null, el('span', { class: 'tip', title: 'Odpowiada na pytanie: czy obniżka z „Automatyzacji zmian cen” Selly obejmuje też ceny poziomów 1–3 (hurt), czy tylko cenę sklepową' }, 'Automatyzacje Selly a ceny hurtowe')),
      el('div', { class: 'cu-row' }, btn,
        running && !busy ? el('button', { type: 'button', class: 'ghost small', id: 'cuHurtLiveGo', title: 'Dokończ rozpoczęte sprawdzenie', onclick: loop }, 'Kontynuuj') : null,
        running ? el('button', { type: 'button', class: 'ghost small', id: 'cuHurtLiveAbort', title: 'Usuwa automatyzacje testowe i przywraca ceny oraz poziom klienta', onclick: abortDlg }, 'Przerwij i posprzątaj') : null),
      running ? el('p', { class: 'notice info', id: 'cuHurtLiveStep', role: 'status' }, 'Trwa: ' + (st.step || '…') + (st.stale ? ' (przebieg wstrzymany — kliknij „Kontynuuj” albo „Przerwij i posprzątaj”)' : '') + '. Nie zamykaj tej strony.') : null,
      err ? el('p', { class: 'notice error', role: 'alert' }, err) : null,
      result(st && st.last));
  }
  render();
  api('price:hurtLiveTest', { mode: 'get' }).then(x => { st = x; render(); }).catch(e => { err = (e && e.message) || 'błąd'; render(); });
  return { node };
}
