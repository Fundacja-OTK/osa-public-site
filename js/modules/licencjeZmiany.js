// Raport licencji — karta „Dane ze sklepu”: aktualność danych, „Co się zmieniło” i „↻ Odśwież dane” (wspólna dla widoków raportu).
import { $, el, plural, store } from '../core/ui.js?v=ecf6eeb6';
import { api } from '../core/client.js?v=ecf6eeb6';
import { hooks, state, orderLink, clientLink, WOJ_LABEL, fmtMs, asCards } from './licencjeWspolne.js?v=ecf6eeb6';

// ─── Dane i zmiany ─────────────────────────────────────────────────────────
//
// Backend zapisuje zmiany z każdej synchronizacji (nowe licencje, statusy, notatki orszaków).
// „Od Twojej ostatniej wizyty” = od poprzedniego otwarcia strony w tej przeglądarce.
// „Odśwież dane” pobiera ze sklepu zmiany od razu (backend: nie częściej niż co 3 min).

const DAY = 24 * 60 * 60 * 1000;
const CHG_KINDS = {
  'lic-new': ['lic', 'nowa licencja', 'lic'], 'lic-status': ['lic', 'status licencji', 'lic'],
  'lic-removed': ['lic', 'licencja usunięta', 'lic-bad'], 'client-new': ['client', 'nowy orszak', 'client'],
  'client-note': ['client', 'notatka', 'client'], 'order-new': ['order', 'zamówienie', 'order'],
};
const CHG_GROUPS = [['lic', 'Licencje', 'Nowe licencje, zmiany statusu zamówień z licencją i usunięte licencje'], ['client', 'Notatki orszaków', 'Nowe orszaki i zmiany w notatkach klientów (miejscowość, województwo, tagi)'],
  ['order', 'Inne zamówienia', 'Pozostałe nowe zamówienia orszaków (bez licencji)']];
const chg = { rows: null, runs: [], range: 'visit', show: { lic: true, client: true, order: false }, all: false, refreshSince: 0, msg: '' };

export function initChanges() {
  chg.prevVisit = Number(store('otk-seen-ms')) || 0;
  store('otk-seen-ms', Date.now());
  if (!chg.prevVisit) chg.range = '7';
  $('cardChanges').hidden = false;
  $('refreshBtn').addEventListener('click', refreshData);
  $('changesSummary').addEventListener('click', () => { chg.touched = true; });
  loadChanges();
}

function loadChanges() {
  const since = Math.min(Date.now() - 31 * DAY, chg.prevVisit || Infinity);
  return api('changes', { sinceMs: since }).then(d => { chg.rows = d.rows; chg.runs = d.runs; renderChanges(); })
    .catch(err => { $('changesBody').replaceChildren(el('div', { class: 'empty error' }, 'Nie udało się wczytać zmian: ' + err.message)); });
}

function rangeSince() {
  if (chg.range === 'visit') return chg.prevVisit;
  if (chg.range === 'refresh') return chg.refreshSince;
  if (chg.range === 'last') return chg.runs.length ? chg.runs[0].ms - 1 : Date.now();
  return Date.now() - Number(chg.range) * DAY;
}

function renderDataMsg() {
  const box = $('dataMsg');
  if (!chg.msg) { box.replaceChildren(); return; }
  const kind = chg.msgKind || (chg.msgError ? 'error' : 'info');
  box.replaceChildren(el('div', { class: 'msg ' + kind },
    chg.busy ? el('span', { class: 'spinner', style: 'margin-top:4px' }) : el('span', { 'aria-hidden': 'true' }, kind === 'ok' ? '✓' : kind === 'error' ? '⚠' : 'ℹ'),
    el('span', null, chg.msg)));
}

function renderChanges() {
  renderDataMsg();
  const ranges = [];
  if (chg.refreshSince) ranges.push(['refresh', 'to odświeżenie', 'Zmiany pobrane przyciskiem „↻ Odśwież dane” przed chwilą']);
  if (chg.prevVisit) ranges.push(['visit', 'od ostatniej wizyty', 'Zmiany od poprzedniego otwarcia raportu w tej przeglądarce (' + fmtMs(chg.prevVisit) + ')']);
  if (chg.runs.length) ranges.push(['last', 'ostatnie pobranie', 'Zmiany z ostatniej synchronizacji ze sklepem' + (chg.runs[0] ? ' (' + chg.runs[0].at + ')' : '')]);
  ranges.push(['7', '7 dni', 'Zmiany z ostatnich 7 dni'], ['30', '30 dni', 'Zmiany z ostatnich 30 dni']);
  if (!ranges.some(r => r[0] === chg.range)) chg.range = ranges[0][0];
  $('changesRange').replaceChildren(...ranges.map(([k, label, tip]) => el('button', { type: 'button', 'aria-pressed': String(chg.range === k), title: tip,
    onclick: () => { chg.range = k; chg.all = false; renderChanges(); } }, label)));

  const since = rangeSince();
  const inRange = (chg.rows || []).filter(c => c.ms > since);
  const n = t => inRange.filter(c => c.type === t).length;
  const g = k => inRange.filter(c => (CHG_KINDS[c.type] || [])[0] === k).length;
  const when = chg.range === 'visit' ? 'Od Twojej ostatniej wizyty (' + fmtMs(chg.prevVisit) + ')'
    : chg.range === 'refresh' ? 'Z tego odświeżenia'
    : chg.range === 'last' ? 'Z ostatniego pobrania danych' + (chg.runs[0] ? ' (' + chg.runs[0].at + ')' : '')
    : 'Z ostatnich ' + chg.range + ' dni';
  const parts = [];
  const part = (k, one, few, many) => { const v = n(k); if (v) parts.push(el('span', null, el('b', null, String(v)), ' ' + plural(v, one, few, many))); };
  part('lic-new', 'nowa licencja', 'nowe licencje', 'nowych licencji');
  part('lic-status', 'zmiana statusu licencji', 'zmiany statusu licencji', 'zmian statusu licencji');
  part('lic-removed', 'usunięta licencja', 'usunięte licencje', 'usuniętych licencji');
  part('client-new', 'nowy orszak', 'nowe orszaki', 'nowych orszaków');
  part('client-note', 'zmiana w notatce', 'zmiany w notatkach', 'zmian w notatkach');
  part('order-new', 'inne zamówienie', 'inne zamówienia', 'innych zamówień');
  const list = parts.length ? parts.map((x, i) => (i ? [', ', x] : [x])).flat() : ['bez zmian'];
  // Podsumowanie w jednej linii (widoczne także po zwinięciu)
  $('changesSum').replaceChildren('· ', ...list, chg.range === 'visit' ? ' od ostatniej wizyty' : '');

  const box = $('changesBody');
  // kopie węzłów: te same liczby są już w podsumowaniu nagłówka (węzeł może być tylko w jednym miejscu — inaczej znikał z nagłówka)
  const kids = [el('p', { class: 'muted small' }, when + ': ', parts.length ? parts.map((x, i) => [i ? ', ' : null, x.cloneNode(true)]) : 'bez zmian', '.')];
  if (inRange.length) {
    const chips = el('div', { class: 'presets' }, el('span', { class: 'small muted' }, 'Pokaż:'),
      CHG_GROUPS.map(([k, label, tip]) => el('button', { type: 'button', class: 'chip', 'aria-pressed': String(chg.show[k]), title: tip + ' — kliknij, aby ' + (chg.show[k] ? 'ukryć' : 'pokazać') + '. Liczba = ile takich zmian w wybranym okresie.',
        onclick: () => { chg.show[k] = !chg.show[k]; renderChanges(); } }, label + ' (' + g(k) + ')')));
    const shown = inRange.filter(c => chg.show[(CHG_KINDS[c.type] || ['order'])[0]]);
    const limit = chg.all ? shown.length : 50;
    const body = el('tbody', null, shown.slice(0, limit).map(c => {
      const k = CHG_KINDS[c.type] || ['order', c.type, 'order'];
      const isClient = k[0] === 'client';
      const ref = isClient
        ? clientLink(c.id, 'klient ' + c.id)
        : orderLink(c.id, c.number || c.id);
      const woj = WOJ_LABEL[c.woj] || c.woj || '';
      return el('tr', null,
        el('td', { class: 'cell-sub nw' }, c.at),
        // jedna otoczka na komórkę: na telefonie komórka jest siatką „etykieta – wartość” (kilka węzłów rozjeżdżało się po kolumnach)
        el('td', null, el('div', null, el('span', { class: 'kind ' + k[2] }, k[1]), el('div', null, ref))),
        el('td', null, el('div', null, el('div', { class: 'cell-name' }, c.name || ''),
          c.email ? el('div', { class: 'cell-sub' }, el('span', { class: 'ell', title: c.email }, c.email)) : null,
          woj ? el('div', { class: 'cell-sub' }, woj) : null)),
        el('td', null, c.desc));
    }));
    if (!shown.length) body.append(el('tr', null, el('td', { colspan: 4, class: 'empty' }, 'Zaznacz rodzaj zmian powyżej.')));
    if (shown.length > limit) body.append(el('tr', null, el('td', { colspan: 4 },
      el('button', { type: 'button', class: 'link', onclick: () => { chg.all = true; renderChanges(); } }, 'Pokaż wszystkie (' + shown.length + ')'))));
    kids.push(el('div', { class: 'row' }, chips), el('div', { class: 'table-wrap', style: 'max-height:420px' },
      asCards(el('table', null, el('thead', null, el('tr', null, [['Czas', 'Kiedy zmianę wykryła synchronizacja ze sklepem'], ['Zmiana', 'Rodzaj zmiany: zakup licencji, notatka klienta, zamówienie'], ['Kto', 'Kto'], ['Co się zmieniło', 'Co się zmieniło']].map(([h, t]) => el('th', null, el('span', { class: t !== h ? 'tip' : null, title: t }, h))))), body), ['Czas', 'Zmiana', 'Kto', 'Co się zmieniło'])));
  }
  if (chg.range !== 'refresh' && state.lastSync && state.lastSync.lastRunMs) {
    kids.push(el('p', { class: 'muted small', style: 'margin-top:8px' }, 'Ostatnie pobranie ze sklepu: ' + fmtMs(state.lastSync.lastRunMs) +
      '. Zmiany zapisujemy od włączenia tej funkcji; województwo przy zamówieniach — z kodu pocztowego dostawy.'));
  }
  box.replaceChildren(...kids.filter(Boolean));
}

async function refreshData() {
  const btn = $('refreshBtn');
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  btn.replaceChildren(el('span', { class: 'spinner', style: 'margin-right:0' }), 'Pobieram…');
  chg.busy = true;
  chg.msg = 'Pobieram nowe dane ze sklepu — zwykle kilka sekund, z notatkami klientów do ok. 2 minut…';
  chg.msgKind = 'info';
  renderDataMsg();
  try {
    let r = await api('refresh');
    // pobieranie w tle: pytamy o stan co 3 s (do ok. 3 min), żeby nie trzymać jednego żądania dłużej niż limit czasu
    for (let i = 0; r.status === 'running' && i < 60; i++) {
      await new Promise(res => setTimeout(res, 3000));
      r = await api('refresh', { poll: 1 });
    }
    if (r.status === 'running') r = { ...r, status: 'busy' };
    hooks.renderBanners(r.sync);
    if (r.status === 'done' || r.status === 'error') {
      chg.refreshSince = r.startedMs - 1;
      chg.range = 'refresh';
      chg.touched = false;
      chg.msg = r.status === 'error' ? 'Pobieranie nie powiodło się: ' + r.sync.lastError : 'Dane odświeżone (' + fmtMs(Date.now()) + ') — raport przelicza się z nowymi danymi.';
      chg.msgKind = r.status === 'error' ? 'error' : 'ok';
      state.stale.list = state.stale.orszaki = true;
      hooks.run();
    } else if (r.status === 'recent') {
      chg.msg = 'Dane pobrano przed chwilą (' + fmtMs(r.sync.lastRunMs) + ') — kolejne odświeżenie możliwe po 3 minutach.';
      chg.msgKind = 'info';
    } else if (r.status === 'busy') {
      chg.msg = 'Pobieranie danych właśnie trwa — spróbuj ponownie za minutę.';
      chg.msgKind = 'warn';
    } else {
      chg.msg = 'Trwa pierwsze pobieranie danych ze sklepu — odśwież stronę za kilka minut.';
      chg.msgKind = 'warn';
    }
    chg.busy = false;
    await loadChanges();
  } catch (err) {
    chg.busy = false;
    chg.msg = 'Nie udało się odświeżyć danych: ' + err.message;
    chg.msgKind = 'error';
    renderChanges();
  } finally {
    chg.busy = false;
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    btn.textContent = '↻ Odśwież dane';
    renderDataMsg();
  }
}
