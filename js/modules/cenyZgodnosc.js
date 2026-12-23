// „Kto przełącza okresy cen”: Selly (własne „Automatyzacje zmian cen”) czy automat panelu — status w kalkulatorze (compatLine) i sekcja w Ustawieniach
// cennika (compatBox). Decyduje serwer (Worker: modules/priceCompat.js) i wspólna czysta funkcja PRICE_SELLY.sellyCompat — tu tylko widok:
// prosty status dla wszystkich, powody i „Przełącz na ustawienia zgodne z Selly” (podgląd różnic cen, nic nie zapisuje bez „Zapisz”), a dla administratora
// włącznik trybu i ręczne uzgodnienie z Selly. Treści z serwera wstawiane przez el() (textContent).
import { PRICE as P, PRICE_SELLY as PS } from '../lib/priceCore.js?v=5199cdb5';
import { el, flash } from '../core/ui.js?v=5199cdb5';
import { confirmDialog } from '../core/confirm.js?v=5199cdb5';
import { api } from '../core/client.js?v=5199cdb5';
import { hurtLiveBox } from './cenyHurtLive.js?v=5199cdb5';

export const COMPAT_TIP = 'Okresy cen (np. Przedszczyt, Wyprzedaż) może przełączać samo Selly — swoimi „Automatyzacjami zmian cen” — albo automat panelu. '
  + 'Selly potrafi tylko obniżyć cenę sklepową o ten sam procent dla wszystkich produktów, więc wystarcza przy prostych ustawieniach kalkulatora. '
  + 'Przy bardziej złożonych (np. wyprzedaż liczona od kosztu, ceny ustawione ręcznie) okresy przełącza automat panelu. '
  + 'Ceny hurtowe (poziomy 1–3) automatyzacje Selly pomijają — przełącza je automat panelu, chyba że produkt jest w trybie Selly hurtu (bez cen poziomów; hurt = grupa rabatowa z kwotami od detalu, idzie sam za ceną sklepową).';
const opId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op' + Math.random().toString(36).slice(2) + Date.now().toString(36));
const zl = gr => (gr / 100).toFixed(2).replace('.', ',') + ' zł';
const ddmm = ms => { const p = PS.plParts(ms); return p.d + '.' + String(p.m + 1).padStart(2, '0') + '.' + p.y; };
const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
const COUNT_TEXT = { manual: 'ceny okresów ustawione ręcznie albo ograniczone ceną maksymalną', wait: 'czekają na okres szczytowy (dołączą po uzgodnieniu, gdy cena w Selly = cena szczytowa)', stale: 'kalkulacja do przeliczenia po zmianie ustawień',
  foreign: 'objęte Twoją własną automatyzacją w Selly', off: 'wyłączone przełączanie okresów dla produktu', profile: 'konfiguracja niezgodna z Selly', scope: 'poza produktem testowym (tryb sprawdzania)', data: 'brak zapisanych cen okresów' };

/** Uzgodnienie z Selly porcjami (limit zapytań na wywołanie — serwer zwraca more). */
export async function compatSync() {
  const op = opId();
  let r = await api('price:compatSync', { opId: op });
  for (let i = 1; i < 8 && r && r.more; i++) r = await api('price:compatSync', { opId: op + ':' + i });
  return r;
}

/**
 * Status w kalkulatorze. c = price:get → compat: { on, mode ('selly' | 'automat' — ten produkt), profileOk, reasons: [tekst], pending }.
 * Tylko ostrzeżenie (tryb Selly włączony, a te ustawienia się do niego nie nadają); zwykły stan pokazuje linia „Okresy: …” (cenyWidok.js periodLine).
 */
export function compatLine(c, { onSettings } = {}) {
  // Zwykły stan („okresy przełącza Selly / panel”) pokazuje jedna linia „Okresy: …” kalkulatora (cenyWidok.js periodLine) — tu tylko ostrzeżenie z naprawą.
  if (!c || typeof c !== 'object' || c.mode === 'selly' || !(c.on && !c.profileOk)) return null;
  const reasons = Array.isArray(c.reasons) ? c.reasons.map(String).slice(0, 3) : [];
  return el('div', { class: 'notice warn cw-small', id: 'cwCompat', 'data-mode': 'automat', role: 'status' },
    el('strong', null, 'Te ustawienia wykraczają poza możliwości Selly'), reasons.length ? ' (' + reasons.join(' ').replace(/[.]$/, '') + ')' : '', ' — ',
    el('span', { class: 'tip', title: COMPAT_TIP }, 'okresy przełącza automat panelu'), '. ',
    onSettings ? el('button', { type: 'button', class: 'link', id: 'cwCompatFix', title: 'Otwiera Ustawienia cennika, gdzie jednym przyciskiem przełączysz konfigurację na zgodną z Selly', onclick: onSettings }, 'Jak to naprawić') : null);
}

/** Podgląd różnic cen po przełączeniu na ustawienia zgodne z Selly — cena detaliczna 1 szt. produktu przykładowego (koszt 10 zł, 1000 szt.) w każdym miesiącu. */
export function compatPreview(before, after, mapping) {
  const prices = config => {
    const cfg = PS.effectiveConfig(config, 2300), core = PS.toCore(PS.checkInputs({ costGr: 1000, qty: 1000 }));
    const res = P.calculate(core.input, cfg, core.overrides, core.options);
    if (!res.ok) return null;
    const snap = PS.snapshot(res.list, config, PS.checkMapping(mapping, config).mapping || PS.defaultMapping(config));
    return config.calendar.map(m => ({ label: PS.monthLabel(config, m), gr: snap.months[m] ? snap.months[m].price : null }));
  };
  let a = null, b = null;
  try { a = prices(before); b = prices(after); } catch (e) { a = b = null; }
  if (!a || !b) return { rows: [], same: 0, ok: false };
  const rows = a.map((x, i) => ({ month: MONTHS[i], from: x, to: b[i] })).filter(r => r.from.gr !== r.to.gr || r.from.label !== r.to.label);
  return { rows, same: 12 - rows.length, ok: true };
}

/**
 * Sekcja w Ustawieniach cennika. o: { getConfig(), getMapping(), profileId, isAdmin, onApply(config) — wstawia konfigurację zgodną do formularza (bez zapisu) }.
 * → { node, refresh() — po każdej zmianie w formularzu, reload() — po zapisie ustawień (odczyt stanu z serwera), sync() }
 */
export function compatBox(o) {
  const node = el('section', { class: 'cu-sec card', id: 'cuCompat' });
  let srv = null, busy = false, err = '';
  const live = o.isAdmin ? hurtLiveBox() : null;   // „Sprawdź, czy automatyzacje Selly zmieniają ceny hurtowe” (tylko administrator; węzeł trwały między odświeżeniami)
  const load = async () => { try { srv = await api('price:compatGet', o.profileId != null ? { profileId: String(o.profileId) } : {}); err = ''; } catch (e) { srv = null; err = (e && e.message) || 'błąd'; } render(); };

  // save: true (kreator, krok 2) — „Zapisz ustawienia zgodne” zapisuje od razu (o.applyAndSave); bez — tylko wstawia do formularza
  function applyCompat(opts = {}) {
    const save = !!(opts.save && typeof o.applyAndSave === 'function');
    const before = o.getConfig(), conv = PS.compatConfig(before), pv = compatPreview(before, conv.config, o.getMapping());
    const th = t => el('th', { scope: 'col', title: t }, t);
    return confirmDialog({ id: save ? 'cuWizCfgDlg' : 'cuCompatDlg', title: 'Przełączyć na ustawienia zgodne z Selly?', confirmLabel: save ? 'Zapisz ustawienia zgodne' : 'Wstaw do formularza', write: save ? 'produkty' : null,
      body: el('div', null,
        el('p', null, 'Zmienimy tylko to, czego Selly nie potrafi wykonać samo:'), el('ul', null, conv.changes.map(t => el('li', null, t))),
        pv.ok && pv.rows.length ? el('div', { id: 'cuCompatPreview' },
          el('p', null, el('span', { class: 'tip', title: 'Cena detaliczna brutto za 1 szt. produktu przykładowego: koszt zakupu 10,00 zł, 1000 szt., VAT 23 %. Twoje produkty zmienią się w tych samych miesiącach i w podobnej proporcji.' }, 'Różnice cen (produkt przykładowy):')),
          el('table', { class: 'cu-tbl' }, el('thead', null, el('tr', null, th('Miesiąc'), th('Teraz'), th('Po zmianie'), th('Różnica'))),
            el('tbody', null, pv.rows.map(r => el('tr', null, el('td', null, r.month), el('td', null, r.from.label + ': ' + (r.from.gr == null ? '—' : zl(r.from.gr))), el('td', null, r.to.label + ': ' + (r.to.gr == null ? '—' : zl(r.to.gr))),
              el('td', null, r.from.gr == null || r.to.gr == null ? '—' : (r.to.gr > r.from.gr ? '+' : r.to.gr < r.from.gr ? '−' : '') + zl(Math.abs(r.to.gr - r.from.gr))))))),
          el('p', { class: 'muted small' }, pv.same ? 'W pozostałych miesiącach (' + pv.same + ') ceny się nie zmieniają.' : '')) : null,
        el('p', { class: 'muted small' }, save ? 'Po kliknięciu „Zapisz ustawienia zgodne” zapiszemy tę konfigurację od razu. Zapisane kalkulacje produktów trzeba będzie potem przeliczyć (zapisać ceny ponownie).'
          : 'Niczego jeszcze nie zapisujemy — zmiana trafi do formularza; zapiszesz ją przyciskiem „Zapisz” albo cofniesz „Odrzuć zmiany”. Zapisane kalkulacje produktów trzeba będzie potem przeliczyć.')),
      onConfirm: async () => {
        if (save) { await o.applyAndSave(conv.config); render(); return; }
        o.onApply(conv.config); flash('', 'Wstawiono ustawienia zgodne z Selly — sprawdź i zapisz');
      } });
  }
  async function toggle(on) {
    await confirmDialog({ id: 'cuCompatSetDlg', title: on ? 'Włączyć przełączanie okresów przez Selly?' : 'Wyłączyć przełączanie okresów przez Selly?', confirmLabel: on ? 'Włącz' : 'Wyłącz', write: 'produkty',
      body: on
        ? 'Panel założy w Selly własne „Automatyzacje zmian cen” (nazwy „OSA okresy: …”, po jednej na okres) dla produktów, których ceny da się uzyskać procentem od ceny szczytowej. Twoich automatyzacji nie dotyka. Produkty dołączają w okresie szczytowym; pozostałe i ceny hurtowe nadal przełącza automat panelu.'
          + (srv && srv.testOnly ? '\n\nZapis harmonogramu nie został jeszcze potwierdzony („Sprawdzenie zapisu w Selly” poniżej) — do tego czasu tryb obejmie tylko produkt testowy (ID ' + srv.testProductId + ').' : '')
        : 'Panel usunie swoje automatyzacje „OSA okresy: …”, które jeszcze się nie zaczęły; trwającej nie rusza (skończy się sama). Okresy będzie przełączał automat panelu.',
      onConfirm: async () => { await api('price:compatSet', { on, confirm: true, opId: opId() }); await sync(true); } });
  }
  async function sync(quiet) {
    if (busy) return;
    busy = true; render();
    try { const r = await compatSync(); if (!quiet) flash('', r && r.mode === 'selly' ? 'Uzgodniono z Selly — okresy przełącza Selly' : 'Uzgodniono — okresy przełącza automat panelu', r && r.more ? 'error' : undefined); }
    catch (e) { err = (e && e.message) || 'błąd'; if (!quiet) flash('', 'Nie udało się uzgodnić z Selly: ' + err, 'error'); }
    busy = false;
    await load();
  }

  // ── Kreator „Przełącz okresy na Selly” (tylko administrator): 1) miejsca na automatyzacje, 2) ustawienia zgodne, 3) włączenie + wynik ──
  // Stan liczony na żywo (formularz + serwer); kroki odblokowują się po kolei. Miejsca czyta serwer z Selly (price:promoEnded, ≤ raz na 10 s).
  const wiz = { node: o.isAdmin ? el('details', { class: 'cu-wiz', id: 'cuWiz' }) : null, slots: null, busy: '', err: '', result: null, asked: false };
  if (wiz.node) wiz.node.addEventListener('toggle', () => { if (wiz.node.open && !wiz.slots && !wiz.busy) loadSlots(); });
  async function loadSlots() {
    wiz.busy = 'slots'; wiz.err = ''; renderWiz();
    try { wiz.slots = await api('price:promoEnded', {}); } catch (e) { wiz.err = (e && e.message) || 'błąd'; }
    wiz.busy = ''; renderWiz();
  }
  async function pruneEnded() {
    const list = wiz.slots && Array.isArray(wiz.slots.ended) ? wiz.slots.ended : [];
    if (!list.length) return;
    await confirmDialog({ id: 'cuWizPruneDlg', danger: true, write: 'produkty', title: 'Usunąć ' + list.length + ' zakończonych automatyzacji z Selly?', confirmLabel: 'Usuń zakończone',
      body: el('div', null, el('p', null, 'Usuniemy z „Automatyzacji zmian cen” w Selly tylko te, które już się skończyły (data końca minęła). Trwających i zaplanowanych na przyszłość nie dotykamy — serwer sprawdzi to jeszcze raz tuż przed usunięciem.'),
        el('p', { class: 'muted small' }, 'Zakończona automatyzacja niczego już nie zmienia w cenach — zajmuje tylko miejsce. Tego nie można cofnąć (w Selly zniknie z listy).')),
      items: list.map(e => e.name + ' — zakończona ' + e.end),
      onConfirm: async () => {
        let ids = list.map(e => e.id), r = null, removed = 0;
        for (let i = 0; i < 5 && ids.length; i++) {
          r = await api('price:promoPruneEnded', { ids, confirm: true, opId: opId() });
          removed += Number(r && r.removed) || 0;
          if (!r || !r.more) break;
          ids = (Array.isArray(r.ended) ? r.ended : []).map(e => e.id).filter(id => ids.includes(id));
        }
        if (r) wiz.slots = r;
        flash('', 'Usunięto zakończone automatyzacje: ' + removed + (r && r.skipped ? ' (pominięto ' + r.skipped + ' — już nie są zakończone albo zniknęły)' : ''), r && r.failed ? 'error' : undefined);
        renderWiz();
      } });
  }
  async function wizEnable() {
    await confirmDialog({ id: 'cuWizOnDlg', write: 'produkty', title: 'Włączyć przełączanie okresów przez Selly?', confirmLabel: 'Włącz',
      body: 'Panel założy w Selly własne „Automatyzacje zmian cen” (nazwy „OSA okresy: …”, po jednej na okres) i od razu sprawdzi wszystkie produkty. Twoich automatyzacji nie dotyka. '
        + 'Produkty, których ceny nie są „procentem od ceny szczytowej”, dalej przełącza automat panelu — zobaczysz, które i dlaczego.'
        + (srv && srv.testOnly ? ' Zapis harmonogramu nie jest jeszcze potwierdzony — na razie tryb obejmie tylko produkt testowy (ID ' + srv.testProductId + ').' : ''),
      onConfirm: async () => {
        if (!(srv && srv.on)) await api('price:compatSet', { on: true, confirm: true, opId: opId() });
        wiz.busy = 'sync'; renderWiz();
        try { wiz.result = await compatSync(); } finally { wiz.busy = ''; }
        await load();
      } });
  }
  async function wizSync() {
    wiz.busy = 'sync'; renderWiz();
    try { wiz.result = await compatSync(); } catch (e) { flash('', 'Nie udało się uzgodnić z Selly: ' + ((e && e.message) || 'błąd'), 'error'); }
    wiz.busy = ''; await load();
  }
  function step(n, done, locked, title, content) {
    return el('li', { class: 'cu-step' + (done ? ' done' : locked ? ' locked' : ' now'), id: 'cuWizStep' + n, 'data-done': done ? '1' : '0' },
      el('span', { class: 'cu-step-mark', 'aria-hidden': 'true' }, done ? '✓' : String(n)),
      el('div', { class: 'cu-step-body' }, el('strong', null, title), done ? el('span', { class: 'muted' }, ' — zrobione') : locked ? el('span', { class: 'muted' }, ' — po poprzednim kroku') : null, content));
  }
  function renderWiz() {
    if (!wiz.node) return;
    if (!(srv && srv.canSet)) { wiz.node.hidden = true; return; }
    wiz.node.hidden = false;
    const config = o.getConfig(), now = Date.now();
    const cfgOk = !PS.sellyCompat(config, { now }).reasons.some(r => r.code !== 'off' && r.code !== 'slots');
    const need = PS.sellyCompat(cfgOk ? config : PS.compatConfig(config).config, { now }).need;
    const dirty = typeof o.isDirty === 'function' && o.isDirty();
    const sl = wiz.slots, active = !!srv.active && !srv.pending;
    const s1 = active || (!!sl && (sl.free == null || need == null || sl.free >= need));
    const s2 = cfgOk && !dirty;
    const s3 = active;
    if (!wiz.asked) { wiz.asked = true; wiz.node.open = !active; }   // otwarcie wywoła „toggle” → odczyt miejsc
    const ended = sl && Array.isArray(sl.ended) ? sl.ended : [];
    const short = sl && need != null && sl.free != null ? Math.max(0, need - sl.free) : 0;
    const SLOT_TIP = 'Selly pozwala mieć ograniczoną liczbę „Automatyzacji zmian cen” (limit sklepu). Panel potrzebuje po jednej na każdy tańszy okres w najbliższych 12 miesiącach. '
      + 'Wolne = limit − zajęte + automatyzacje panelu „OSA okresy”, które jeszcze się nie zaczęły (panel użyje ich ponownie).';
    const slotLine = !sl ? (wiz.busy === 'slots' ? 'sprawdzam w Selly…' : wiz.err ? 'nie udało się sprawdzić: ' + wiz.err : 'jeszcze nie sprawdzono.')
      : sl.limit == null ? 'Selly nie podało limitu — panel sprawdzi miejsce przy włączaniu.'
        : sl.used + '/' + sl.limit + ' zajęte, wolne dla panelu ' + sl.free + ' (potrzeba ' + (need == null ? '?' : need) + ').';
    const one = el('div', { id: 'cuWizSlots' },
      el('p', { class: 'small' }, el('span', { class: 'tip', title: SLOT_TIP }, 'Miejsca na automatyzacje:'), ' ', slotLine),
      sl && !s1 ? el('div', { id: 'cuWizEnded' },
        ended.length ? [el('p', { class: 'small' }, 'Brakuje ' + short + ' miejsc. Te automatyzacje już się skończyły i tylko zajmują miejsce:'),
          el('ul', { class: 'cu-ended' }, ended.map(e => el('li', null, e.name, el('span', { class: 'muted' }, ' — zakończona ' + e.end)))),
          sl.endedTotal > ended.length ? el('p', { class: 'muted small' }, 'Pokazano ' + ended.length + ' z ' + sl.endedTotal + ' — resztę usuniesz kolejnym kliknięciem.') : null]
          : el('p', { class: 'notice warn small' }, 'Brakuje ' + short + ' miejsc, a nie ma zakończonych automatyzacji do usunięcia. Usuń w Selly niepotrzebne automatyzacje ręcznie i kliknij „Sprawdź ponownie”.')) : null,
      !active ? el('div', { class: 'cu-row' },
        sl && !s1 && ended.length ? el('button', { type: 'button', class: 'secondary danger small', id: 'cuWizPrune', title: 'Pokaże listę do potwierdzenia; usuwa tylko zakończone (data końca minęła)', onclick: pruneEnded }, 'Usuń zakończone (' + ended.length + ')…') : null,
        el('button', { type: 'button', class: 'ghost small', id: 'cuWizRecheck', disabled: wiz.busy === 'slots', title: 'Odczytuje z Selly aktualną liczbę automatyzacji', onclick: loadSlots }, 'Sprawdź ponownie')) : null);
    const two = s2 ? el('p', { class: 'muted small' }, 'Selly wykona te ustawienia samo (wyprzedaż i przedszczyt jako procent od ceny szczytowej).')
      : el('div', null,
        el('p', { class: 'small' }, dirty && cfgOk ? 'Ustawienia są zgodne, ale niezapisane — zapisz je przyciskiem „Zapisz ustawienia”.' : 'Wyprzedaż i przedszczyt zamienimy na procent od ceny szczytowej — przed zapisem pokażemy, jak zmienią się ceny.'),
        !cfgOk ? el('button', { type: 'button', class: 'secondary small', id: 'cuWizCfg', disabled: !s1 || dirty,
          title: !s1 ? 'Najpierw zrób krok 1 (miejsca na automatyzacje).' : dirty ? 'W formularzu są inne niezapisane zmiany — najpierw je zapisz albo odrzuć.' : 'Pokaże różnice cen i po potwierdzeniu zapisze ustawienia zgodne z Selly',
          onclick: () => applyCompat({ save: true }) }, 'Przełącz na ustawienia zgodne…') : null);
    const res = wiz.result, cnt = res && res.counts ? Object.entries(res.counts).filter(([k, n]) => n > 0 && COUNT_TEXT[k]) : [];
    const three = el('div', null,
      s3 ? el('p', { class: 'muted small' }, 'Okresy przełącza Selly: ' + srv.selly + ' prod., ' + srv.records + ' automatyzacji' + (srv.untilMs ? ', zaplanowane do ' + ddmm(srv.untilMs - 1) : '') + '.')
        : el('div', { class: 'cu-row' },
          el('button', { type: 'button', class: 'secondary small', id: 'cuWizOn', disabled: !s1 || !s2 || !!wiz.busy,
            title: !s1 ? 'Najpierw zrób krok 1 (miejsca na automatyzacje).' : !s2 ? 'Najpierw zrób krok 2 (ustawienia zgodne z Selly).' : srv.on ? 'Tryb jest włączony — porówna plan z Selly i założy brakujące automatyzacje' : 'Włącza tryb i od razu zakłada automatyzacje w Selly dla wszystkich produktów',
            onclick: () => (srv.on ? wizSync() : wizEnable()) }, wiz.busy === 'sync' ? 'Zakładam automatyzacje…' : srv.on ? 'Uzgodnij z Selly teraz' : 'Włącz…')),
      res ? el('div', { class: 'notice ' + (res.mode === 'selly' && !res.more ? 'ok' : 'warn') + ' small', id: 'cuWizResult', role: 'status' },
        el('strong', null, res.mode === 'selly' ? 'Gotowe: okresy przełącza Selly.' : 'Okresy nadal przełącza automat panelu.'),
        ' Nowe automatyzacje w Selly: ' + (Number(res.created) || 0) + '; produkty prowadzone przez Selly: ' + (Number(res.selly) || 0) + '.',
        Array.isArray(res.reasons) && res.reasons.length ? el('ul', null, res.reasons.map(r => el('li', null, String((r && r.text) || '')))) : null,
        cnt.length ? el('p', null, el('span', { class: 'tip', title: 'Te produkty nadal przełącza automat panelu — nic nie trzeba robić.' }, 'Przy automacie panelu: '), cnt.map(([k, n]) => n + ' — ' + COUNT_TEXT[k]).join('; ') + '.') : null,
        res.more ? el('p', null, 'Selly nie przyjęło wszystkiego za jednym razem — kliknij „Uzgodnij z Selly teraz”.') : null) : null);
    wiz.node.replaceChildren(
      el('summary', null, el('span', { class: 'tip', title: 'Trzy kroki, po których okresy cen (Przedszczyt, Wyprzedaż…) przełącza samo Selly, a nie automat panelu.' }, 'Przełącz okresy na Selly'),
        el('span', { class: 'muted', id: 'cuWizCount' }, ' — ' + [s1, s2, s3].filter(Boolean).length + ' z 3 kroków' + (s3 ? ' ✓' : ''))),
      el('ol', { class: 'cu-steps' },
        step(1, s1, false, 'Miejsca na automatyzacje w Selly', one),
        step(2, s2, !s1, 'Ustawienia zgodne z Selly', two),
        step(3, s3, !s1 || !s2, 'Włącz przełączanie przez Selly', three)),
      el('p', { class: 'muted small', id: 'cuWizHurt' }, 'Ceny hurtowe (poziomy 1–3) dalej przełącza automat panelu przez API, dopóki sprawdzenie nie pokaże, że Selly umie to samo.'));
  }

  function render() {
    renderWiz();
    const config = o.getConfig();
    const sl = srv && srv.slots ? srv.slots : {};
    const local = PS.sellyCompat(config, { now: Date.now(), ...(srv ? { enabled: srv.on && !srv.block, limit: sl.limit, free: sl.free } : {}) });
    const cfgReasons = local.reasons.filter(r => r.code !== 'off'), on = !!(srv && srv.on), canFix = PS.compatConfig(config).changes.length > 0;
    const active = !!(srv && srv.active) && local.ok;
    const counts = srv && srv.counts ? Object.entries(srv.counts).filter(([k, n]) => n > 0 && COUNT_TEXT[k]) : [];
    const head = el('h3', null, el('span', { class: 'tip', title: COMPAT_TIP }, 'Kto przełącza okresy cen'));
    const status = active
      ? el('div', { class: 'notice ok', id: 'cuCompatStatus', 'data-mode': 'selly' }, el('strong', null, 'Okresy przełącza: Selly (automatyzacje) ✓'),
        ' ' + srv.selly + ' prod., ' + srv.records + ' automatyzacji w Selly' + (srv.untilMs ? ', zaplanowane do ' + ddmm(srv.untilMs - 1) : '') + '.')
      : cfgReasons.length
        ? el('div', { class: 'notice warn', id: 'cuCompatStatus', 'data-mode': 'automat', role: 'status' }, el('strong', null, 'Te ustawienia wykraczają poza możliwości Selly — okresy przełącza automat panelu.'),
          el('ul', null, cfgReasons.map(r => el('li', { 'data-code': r.code }, r.text))),
          canFix ? el('button', { type: 'button', class: 'secondary small', id: 'cuCompatApply', title: 'Pokaże, co się zmieni i jak zmienią się ceny; niczego nie zapisuje bez „Zapisz”', onclick: applyCompat }, 'Przełącz na ustawienia zgodne z Selly…') : null)
        : el('div', { class: 'notice info', id: 'cuCompatStatus', 'data-mode': 'automat' }, el('strong', null, 'Okresy przełącza: automat panelu.'), ' ',
          !srv ? 'Te ustawienia są zgodne z Selly.' : !on ? 'Te ustawienia są zgodne z Selly — przełączanie przez Selly jest wyłączone' + (srv.block === 'verify' ? ' (wstrzymane po niezgodnym odczycie kontrolnym z Selly).' : '.')
            : srv.pending ? 'Te ustawienia są zgodne z Selly — trwa uzgadnianie.' : 'Te ustawienia są zgodne z Selly — ' + ((srv.reasons || []).map(r => r.text).join(' ') || 'po uzgodnieniu okresy przejmie Selly.'));
    node.replaceChildren(head, status, wiz.node && !wiz.node.hidden ? wiz.node : null,
      el('p', { class: 'muted small', id: 'cuCompatHurt' }, local.hurtNote),
      local.hurtGroup ? el('p', { class: local.hurtGroup.ok ? 'muted small' : 'small', id: 'cuCompatHurtGroup', 'data-ok': local.hurtGroup.ok ? '1' : '0' }, local.hurtGroup.text) : null,
      active && counts.length ? el('p', { class: 'muted small', id: 'cuCompatRest' }, el('span', { class: 'tip', title: 'Te produkty nadal przełącza automat panelu — nic nie trzeba robić.' }, 'Przy automacie panelu zostają: '),
        counts.map(([k, n]) => n + ' — ' + COUNT_TEXT[k]).join('; ') + '.') : null,
      srv && srv.testOnly && on ? el('p', { class: 'notice info', id: 'cuCompatTest' }, 'Tryb sprawdzania: do potwierdzenia zapisu harmonogramu przez administratora przełączanie przez Selly obejmuje tylko produkt testowy (ID ' + srv.testProductId + ').') : null,
      err ? el('p', { class: 'notice error', role: 'alert' }, 'Nie udało się odczytać stanu: ' + err) : null,
      srv && srv.canSet && o.isAdmin ? el('details', { class: 'cu-more', id: 'cuCompatAdmin' }, el('summary', null, 'Opcje administratora'),
        el('p', { class: 'muted small' }, 'Włączenie zakłada w Selly własne automatyzacje panelu („OSA okresy: …”). Limit automatyzacji w sklepie: ' + (sl.limit == null ? 'nieznany (pokaże pierwsze uzgodnienie)' : sl.limit + ', zajęte ' + sl.used + ', potrzeba ' + (local.need == null ? '?' : local.need)) + '.'),
        el('div', { class: 'cu-row' },
          el('button', { type: 'button', class: 'secondary small', id: 'cuCompatToggle', disabled: busy, title: on ? 'Wraca do automatu panelu dla wszystkich produktów' : 'Okresy przejmie Selly tam, gdzie ustawienia na to pozwalają', onclick: () => toggle(!on) }, on ? 'Wyłącz przełączanie przez Selly…' : 'Włącz przełączanie przez Selly…'),
          on ? el('button', { type: 'button', class: 'ghost small', id: 'cuCompatSync', disabled: busy, title: 'Porównuje plan z automatyzacjami w Selly i poprawia własne (bez ruszania Twoich)', onclick: () => sync(false) }, busy ? 'Uzgadniam…' : 'Uzgodnij z Selly teraz') : null)) : null,
      live ? live.node : null);
  }
  render(); load();
  return { node, refresh: render, reload: load, sync: () => (srv && srv.on ? sync(true) : null) };
}
