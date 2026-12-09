// „Kto przełącza okresy cen”: Selly (własne „Automatyzacje zmian cen”) czy automat panelu — status w kalkulatorze (compatLine) i sekcja w Ustawieniach
// cennika (compatBox). Decyduje serwer (Worker: modules/priceCompat.js) i wspólna czysta funkcja PRICE_SELLY.sellyCompat — tu tylko widok:
// prosty status dla wszystkich, powody i „Przełącz na ustawienia zgodne z Selly” (podgląd różnic cen, nic nie zapisuje bez „Zapisz”), a dla administratora
// włącznik trybu i ręczne uzgodnienie z Selly. Treści z serwera wstawiane przez el() (textContent).
import { PRICE as P, PRICE_SELLY as PS } from '../lib/priceCore.js?v=1042982';
import { el, flash } from '../core/ui.js?v=1042982';
import { confirmDialog } from '../core/confirm.js?v=1042982';
import { api } from '../core/client.js?v=1042982';
import { hurtLiveBox } from './cenyHurtLive.js?v=1042982';

export const COMPAT_TIP = 'Okresy cen (np. Przedszczyt, Wyprzedaż) może przełączać samo Selly — swoimi „Automatyzacjami zmian cen” — albo automat panelu. '
  + 'Selly potrafi tylko obniżyć cenę sklepową o ten sam procent dla wszystkich produktów, więc wystarcza przy prostych ustawieniach kalkulatora. '
  + 'Przy bardziej złożonych (np. wyprzedaż liczona od kosztu, ceny ustawione ręcznie) okresy przełącza automat panelu. '
  + 'Ceny hurtowe (poziomy 1–3) zawsze przełącza automat panelu — Selly ich w automatyzacjach nie obsługuje.';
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
 * Prosto: jedna linia „Okresy przełącza: …”; ostrzeżenie tylko wtedy, gdy tryb Selly jest włączony, a te ustawienia się do niego nie nadają.
 */
export function compatLine(c, { onSettings } = {}) {
  if (!c || typeof c !== 'object') return null;
  const who = el('span', { class: 'tip', title: COMPAT_TIP }, 'Okresy przełącza:');
  if (c.mode === 'selly') {
    return el('p', { class: 'cw-small', id: 'cwCompat', 'data-mode': 'selly' }, who, ' ', el('strong', null, 'Selly (automatyzacje) ✓'),
      el('span', { class: 'muted' }, ' · hurt (poziomy 1–3): automat panelu'), c.pending ? ' — trwa uzgadnianie z Selly' : null);
  }
  const reasons = Array.isArray(c.reasons) ? c.reasons.map(String).slice(0, 3) : [];
  if (c.on && !c.profileOk) {
    return el('div', { class: 'notice warn cw-small', id: 'cwCompat', 'data-mode': 'automat', role: 'status' },
      el('strong', null, 'Te ustawienia wykraczają poza możliwości Selly'), reasons.length ? ' (' + reasons.join(' ').replace(/\.$/, '') + ')' : '', ' — ',
      el('span', { class: 'tip', title: COMPAT_TIP }, 'okresy przełącza automat panelu'), '. ',
      onSettings ? el('button', { type: 'button', class: 'link', id: 'cwCompatFix', title: 'Otwiera Ustawienia cennika, gdzie jednym przyciskiem przełączysz konfigurację na zgodną z Selly', onclick: onSettings }, 'Jak to naprawić') : null);
  }
  return el('p', { class: 'cw-small', id: 'cwCompat', 'data-mode': 'automat' }, who, ' ', el('strong', null, 'automat panelu'),
    c.on && c.profileOk ? el('span', { class: 'muted tip', title: 'Produkt dołącza do Selly w okresie szczytowym, gdy jego ceny okresów są „procentem od ceny szczytowej” (bez ręcznych poprawek) i nie obejmuje go inna automatyzacja w Selly.' }, ' · ten produkt dołączy do Selly po zapisaniu cen w okresie szczytowym') : null);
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

  function applyCompat() {
    const before = o.getConfig(), conv = PS.compatConfig(before), pv = compatPreview(before, conv.config, o.getMapping());
    const th = t => el('th', { scope: 'col', title: t }, t);
    return confirmDialog({ id: 'cuCompatDlg', title: 'Przełączyć na ustawienia zgodne z Selly?', confirmLabel: 'Wstaw do formularza',
      body: el('div', null,
        el('p', null, 'Zmienimy tylko to, czego Selly nie potrafi wykonać samo:'), el('ul', null, conv.changes.map(t => el('li', null, t))),
        pv.ok && pv.rows.length ? el('div', { id: 'cuCompatPreview' },
          el('p', null, el('span', { class: 'tip', title: 'Cena detaliczna brutto za 1 szt. produktu przykładowego: koszt zakupu 10,00 zł, 1000 szt., VAT 23 %. Twoje produkty zmienią się w tych samych miesiącach i w podobnej proporcji.' }, 'Różnice cen (produkt przykładowy):')),
          el('table', { class: 'cu-tbl' }, el('thead', null, el('tr', null, th('Miesiąc'), th('Teraz'), th('Po zmianie'), th('Różnica'))),
            el('tbody', null, pv.rows.map(r => el('tr', null, el('td', null, r.month), el('td', null, r.from.label + ': ' + (r.from.gr == null ? '—' : zl(r.from.gr))), el('td', null, r.to.label + ': ' + (r.to.gr == null ? '—' : zl(r.to.gr))),
              el('td', null, r.from.gr == null || r.to.gr == null ? '—' : (r.to.gr > r.from.gr ? '+' : r.to.gr < r.from.gr ? '−' : '') + zl(Math.abs(r.to.gr - r.from.gr))))))),
          el('p', { class: 'muted small' }, pv.same ? 'W pozostałych miesiącach (' + pv.same + ') ceny się nie zmieniają.' : '')) : null,
        el('p', { class: 'muted small' }, 'Niczego jeszcze nie zapisujemy — zmiana trafi do formularza; zapiszesz ją przyciskiem „Zapisz” albo cofniesz „Odrzuć zmiany”. Zapisane kalkulacje produktów trzeba będzie potem przeliczyć.')),
      onConfirm: async () => { o.onApply(conv.config); flash('', 'Wstawiono ustawienia zgodne z Selly — sprawdź i zapisz'); } });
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

  function render() {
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
    node.replaceChildren(head, status,
      el('p', { class: 'muted small', id: 'cuCompatHurt' }, local.hurtNote),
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
