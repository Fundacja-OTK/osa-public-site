// Przesyłki — zegar odbioru kuriera (ustawienia + pasek nad kolejką) i protokół nadania (podgląd + wydruk).
// Czysta logika odliczania: przesylkiZegar.js. Dane: shipping:meta (pickup), shipping:pickupSet (WRITE), shipping:protocol (READ, z ship_log).
// Protokół ma tylko numery zamówień i przesyłek — bez danych odbiorców. Obejmuje wyłącznie paczki utworzone w panelu (od wdrożenia dziennika).
import { el, flash, isUnavailable } from '../core/ui.js?v=da35fdbf';
import { api } from '../core/client.js?v=da35fdbf';
import { S, courierName, couriers, shownManuals, deadlineFor, deadlineCfg } from './przesylkiStan.js?v=da35fdbf';
import { DAY_SHORT, DAY_NAMES, pickupBar, warsawDate, paczek } from './przesylkiZegar.js?v=da35fdbf';

export const pickupCfg = () => (S.meta && S.meta.pickup) || {};

// ─── Ustawienia: godziny odbioru (zwijane, wspólne dla wszystkich) ──────────────
export function pickupCard() {
  const cur = pickupCfg(), rows = new Map();
  const res = el('span', { class: 'muted small', id: 'shipPickupRes', role: 'status' });
  const all = [...couriers(), ...shownManuals()];
  const row = c => {
    const cfg = cur[c.key] || { time: '', days: [1, 2, 3, 4, 5] };
    const time = el('input', { type: 'time', id: 'shipPickT-' + c.key, value: cfg.time || '', 'aria-label': 'Godzina odbioru: ' + c.name,
      title: 'Godzina, o której kurier ' + c.name + ' odbiera paczki. Puste = bez zegara dla tego przewoźnika.' });
    const days = DAY_SHORT.map((d, i) => el('label', { class: 'ship-pick-day', title: DAY_NAMES[i] },
      el('input', { type: 'checkbox', id: 'shipPickD-' + c.key + '-' + (i + 1), value: String(i + 1), checked: (cfg.days || []).includes(i + 1) || null, 'aria-label': DAY_NAMES[i] + ' — odbiór ' + c.name }), d));
    rows.set(c.key, { time, days, orig: JSON.stringify([cur[c.key] ? cur[c.key].time : '', cur[c.key] ? cur[c.key].days : []]) });
    return el('div', { class: 'ship-pick-row', 'data-carrier': c.key }, el('span', { class: 'ship-pick-name' }, c.name), time, el('span', { class: 'ship-pick-days' }, days));
  };
  const val = r => ({ time: r.time.value, days: r.days.map(l => l.firstChild).filter(i => i.checked).map(i => +i.value) });
  const save = el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipPickupSave',
    title: 'Zapisuje godziny odbioru (wspólne dla wszystkich osób w panelu). Puste pole godziny wyłącza zegar danego przewoźnika.',
    onclick: async () => {
      const ch = [...rows].map(([k, r]) => [k, val(r), r]).filter(([, v, r]) => JSON.stringify([v.time, v.time ? v.days : []]) !== r.orig);
      if (!ch.length) { res.textContent = 'Brak zmian do zapisania.'; return; }
      if (ch.some(([, v]) => v.time && !v.days.length)) { res.textContent = 'Zaznacz przynajmniej jeden dzień odbioru.'; return; }
      save.disabled = true; res.textContent = 'Zapisuję…';
      try {
        let out = null;
        for (const [k, v] of ch) out = await api('shipping:pickupSet', { carrier: k, time: v.time, days: v.time ? v.days : [] });
        if (S.meta && out && out.pickup) S.meta.pickup = out.pickup;
        flash('', 'Zapisano godziny odbioru'); res.textContent = 'Zapisano (' + ch.length + ').';
        S.remount();
      } catch (e) { res.textContent = 'Nie udało się zapisać: ' + (e.message || 'błąd') + ' — spróbuj ponownie.'; }
      save.disabled = false;
    } }, 'Zapisz godziny odbioru');
  return el('div', { class: 'card', id: 'shipPickupCard' },
    el('details', { class: 'fold', id: 'shipPickupFold' },
      el('summary', { title: 'Godzina i dni, w które kurier odbiera paczki — nad kolejką pojawi się odliczanie, a zakładki ułożą się wg najbliższego odbioru' },
        el('span', null, 'Godziny odbioru kuriera'), el('span', { class: 'sum' }, ' — odliczanie nad kolejką (opcjonalne)')),
      el('p', { class: 'ship-hint' }, 'Wpisz, o której kurier odbiera paczki, i zaznacz dni. Puste pole = bez zegara. Ustawienie jest wspólne dla wszystkich osób w panelu. Odliczanie jest orientacyjne (wg ustawień, nie uwzględnia świąt).'),
      el('div', { class: 'ship-pick' }, all.map(row)),
      el('div', { class: 'ord-actions' }, save, res)));
}

// ─── Pasek nad kolejką ──────────────────────────────────────────────────────
// ─── Ustawienia: termin „zdąży przed 6 I” (data docelowa + czas doręczenia per przewoźnik; tylko administrator zapisuje) ───
export function deadlineCard() {
  const dl = (S.meta && S.meta.deadline) || {}, all = [...couriers(), ...shownManuals()], res = el('span', { class: 'muted small', id: 'shipDlRes', role: 'status' });
  const day = el('input', { type: 'number', id: 'shipDlDay', min: '1', max: '31', value: String(+(dl.target || '01-06').slice(3)), 'aria-label': 'Dzień stycznia', title: 'Dzień stycznia, do którego paczki mają dotrzeć (domyślnie 6 — Orszak Trzech Króli)' });
  const rows = new Map(), row = c => {
    const cfg = deadlineCfg(c.key);
    const mk = (id, v, t) => el('input', { type: 'number', id, min: '0', max: '15', value: String(v), 'aria-label': t + ' — ' + c.name, title: t });
    const a = mk('shipDlMin-' + c.key, cfg.min, 'Doręczenie najwcześniej po tylu dniach roboczych od nadania'), b = mk('shipDlMax-' + c.key, cfg.max, 'Doręczenie najpóźniej po tylu dniach roboczych od nadania');
    rows.set(c.key, [a, b]);
    return el('div', { class: 'ship-pick-row', 'data-carrier': c.key }, el('span', { class: 'ship-pick-name' }, c.name), a, el('span', { class: 'muted' }, '–'), b, el('span', { class: 'muted' }, 'dni rob.'));
  };
  const list = el('div', { class: 'ship-pick' }, all.map(row));
  const save = el('button', { type: 'button', class: 'primary', write: 'przesylki', id: 'shipDlSave', title: 'Zapisuje datę docelową i czas doręczenia (wspólne dla wszystkich; zapis tylko administrator)',
    onclick: async () => {
      const carriers = {}; let bad = false;
      for (const [k, [a, b]] of rows) { const mn = Number(a.value), mx = Number(b.value); if (!Number.isInteger(mn) || !Number.isInteger(mx) || mn < 0 || mx < mn || mx > 15) bad = true; else carriers[k] = { min: mn, max: mx }; }
      const d = Number(day.value);
      if (bad || !Number.isInteger(d) || d < 1 || d > 31) { res.textContent = 'Sprawdź liczby: dzień 1–31, doręczenie od ≤ do (0–15 dni roboczych).'; return; }
      save.disabled = true; res.textContent = 'Zapisuję…';
      try {
        const out = await api('shipping:deadlineSet', { target: '01-' + String(d).padStart(2, '0'), carriers });
        if (S.meta && out && out.deadline) S.meta.deadline = out.deadline;
        flash('', 'Zapisano termin doręczenia'); res.textContent = 'Zapisano.';
      } catch (e) { res.textContent = 'Nie udało się zapisać: ' + (e.message || 'błąd') + ' — spróbuj ponownie.'; }
      save.disabled = false;
    } }, 'Zapisz termin');
  return el('div', { class: 'card', id: 'shipDeadlineCard' },
    el('details', { class: 'fold', id: 'shipDeadlineFold' },
      el('summary', { title: 'Od 1 listopada do daty docelowej przy zamówieniach pojawia się znacznik „zdąży / ryzyko / nie zdąży”' }, el('span', null, 'Termin doręczenia (np. 6 I)'), el('span', { class: 'sum' }, ' — czy paczka zdąży (orientacyjnie)')),
      el('p', { class: 'ship-hint' }, 'Liczone z dziś, najbliższego odbioru kuriera i czasu doręczenia (dni robocze Pn–Pt, bez świąt — dlatego orientacyjnie). Poza okresem 1 listopada – data docelowa znacznik jest ukryty. Zapisuje administrator.'),
      el('label', { class: 'ship-pick-row' }, el('span', { class: 'ship-pick-name' }, 'Data docelowa — dzień stycznia'), day),
      list, el('div', { class: 'ord-actions' }, save, res)));
}

export function pickupBarNode() { return el('div', { id: 'shipPickup', class: 'ship-pickup', role: 'status', hidden: true }); }
/** Odświeża pasek odbioru bieżącego przewoźnika (wołane przy danych kolejki i co kilkadziesiąt sekund). */
export function renderPickup() {
  const box = document.getElementById('shipPickup');
  if (!box) return;
  const key = S.view, b = key ? pickupBar(courierName(key), pickupCfg()[key], Date.now(), S.counts[key]) : null;
  if (!b) { box.hidden = true; box.replaceChildren(); return; }
  box.hidden = false;
  box.className = 'ship-pickup' + (b.level ? ' ' + b.level : '');
  box.title = 'Orientacyjnie, wg godzin odbioru z ustawień (nie uwzględnia świąt). Zmienisz je w Ustawieniach przewoźników.';
  const d = deadlineFor(key);
  box.replaceChildren(el('span', { class: 'ship-pickup-ico', 'aria-hidden': 'true' }, b.level === 'alarm' ? '⏰' : '🕑'), el('span', { class: 'ship-pickup-txt' }, b.text + (d ? ' · ' + d.text : '')));
  if (d) box.title += ' Termin: ' + d.tip;
}

// ─── Protokół nadania ───────────────────────────────────────────────────────
function doc(r) {
  const n = r.rows.length, name = r.name || courierName(r.courier);
  return el('div', { class: 'ship-proto-doc' },
    el('h2', null, 'Protokół nadania'),
    el('div', { class: 'ship-proto-meta' }, el('span', null, 'Przewoźnik: ', el('strong', null, name)), el('span', null, 'Data: ', el('strong', null, r.date)), el('span', null, 'Liczba paczek: ', el('strong', null, String(n)))),
    el('table', { class: 'ship-proto-tbl' },
      el('thead', null, el('tr', null, el('th', { class: 'n', title: 'Liczba porządkowa' }, 'Lp.'), el('th', { title: 'Numer zamówienia w sklepie' }, 'Nr zamówienia'), el('th', { title: 'Numer listu przewozowego (przesyłki)' }, 'Nr listu'))),
      el('tbody', null, r.rows.map((x, i) => el('tr', null, el('td', { class: 'n' }, String(i + 1)), el('td', null, x.number || x.orderId), el('td', null, x.tracking || '—'))))),
    el('div', { class: 'ship-proto-sign' },
      el('div', null, el('span', { class: 'ship-proto-line' }), 'Kurier (czytelnie)'), el('div', null, el('span', { class: 'ship-proto-line' }), 'Podpis'), el('div', null, el('span', { class: 'ship-proto-line' }), 'Godzina')));
}

/** Wydruk w tej samej karcie: kopia dokumentu w <body>, reszta ukryta przez css/przesylki.css (body.ship-printing). */
function printDoc(content) {
  const host = el('div', { id: 'shipPrint' }, content);
  document.body.append(host);
  document.body.classList.add('ship-printing');
  const done = () => { document.body.classList.remove('ship-printing'); host.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  try { window.print(); } finally { setTimeout(() => { if (document.body.classList.contains('ship-printing') && !matchMedia('print').matches) done(); }, 1000); }
}

/** Okno „Protokół nadania…”: data (domyślnie dziś) → podgląd z serwera → wydruk. */
export function startProtocol(key) {
  const host = S.ui.dlg;
  if (!host) return;
  const date = el('input', { type: 'date', id: 'shipProtoDate', value: warsawDate(Date.now()), 'aria-label': 'Data nadania', title: 'Dzień, z którego paczki trafią do protokołu (wg czasu w Polsce)' });
  const out = el('div', { id: 'shipProtoOut', role: 'status' });
  const printBtn = el('button', { type: 'button', class: 'primary', id: 'shipProtoPrint', hidden: true, title: 'Drukuje protokół (A4) z polami na podpis kuriera', onclick: () => printDoc(doc(last)) }, 'Drukuj');
  let last = null, seq = 0;
  const show = async () => {
    const my = ++seq;
    last = null; printBtn.hidden = true; out.replaceChildren(el('p', { class: 'muted small' }, 'Wczytuję paczki…'));
    try {
      const r = await api('shipping:protocol', { courier: key, date: date.value });
      if (my !== seq) return;
      last = r;
      if (!r.rows.length) { out.replaceChildren(el('div', { class: 'notice info', id: 'shipProtoEmpty' }, 'Brak paczek ' + courierName(key) + ' utworzonych w panelu w tym dniu. Paczki nadane poza panelem (np. bezpośrednio w Selly) nie są uwzględniane.')); return; }
      printBtn.hidden = false;
      out.replaceChildren(el('div', { class: 'ship-proto' }, doc(r)),
        el('p', { class: 'muted small' }, 'Protokół obejmuje tylko paczki utworzone w tym panelu (' + paczek(r.rows.length) + (r.rows.length >= (r.max || 500) ? ', pokazano maksimum' : '') + '); nadane poza panelem — nie ma ich na liście.'));
    } catch (e) {
      if (my !== seq) return;
      out.replaceChildren(el('div', { class: 'notice warn', id: 'shipProtoErr' }, isUnavailable(e) ? 'Protokół wymaga backendu Cloudflare — chwilowo niedostępny.' : 'Nie udało się wczytać protokołu: ' + (e.message || 'błąd')));
    }
  };
  date.addEventListener('change', () => { if (date.value) show(); });
  const box = el('div', { class: 'card ord-dialog', role: 'dialog', 'aria-label': 'Protokół nadania' },
    el('h3', null, 'Protokół nadania — ' + courierName(key)),
    el('p', { class: 'small' }, 'Lista paczek utworzonych w panelu w wybranym dniu: numer zamówienia i numer listu, z miejscem na podpis kuriera. Bez danych odbiorców.'),
    el('div', { class: 'ship-status-row' }, el('label', { class: 'field-inline' }, 'Data', date)),
    out,
    el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', id: 'shipProtoClose', onclick: () => host.replaceChildren() }, 'Zamknij'), printBtn));
  host.replaceChildren(box);
  box.scrollIntoView && box.scrollIntoView({ block: 'nearest' });
  show();
}
