// Karta zamówienia → zwijana sekcja „Meta (Selly)”: pary klucz–wartość zapisane przy zamówieniu przez automatyzacje Selly i integracje API
// (panel Selly ich nie pokazuje). Tylko odczyt: orders:sellyMeta (Worker → GET /api/orders/{id}/meta), pobierane dopiero po rozwinięciu
// sekcji albo kliknięciu „Odśwież” — nie przy każdym otwarciu karty (limit zapytań Selly). Wartości to niezaufany tekst: tylko el() / textContent, obcięte.
import { el, loadingBox } from '../core/ui.js?v=91ba067e';
import { api } from '../core/client.js?v=91ba067e';

const SHOW = 200;   // znaków wartości w komórce; całość (≤ 2000 z serwera) w tooltipie
const TYPE_NAMES = { int: 'liczba całkowita', float: 'liczba', string: 'tekst', bool: 'tak / nie', json: 'JSON (dane złożone)' };
const short = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);

function table(meta) {
  const th = (label, tip) => el('th', { title: tip }, label);
  return el('div', { class: 'table-wrap' }, el('table', { id: 'ordMetaTable' },
    el('thead', null, el('tr', null, th('Klucz', 'Nazwa wpisu. Prefiks api__ = zapisane przez API (integracja albo panel), bez prefiksu = automatyzacja / moduł Selly'),
      th('Typ', 'Rodzaj wartości według Selly'), th('Wartość', 'Wartość wpisu (dłuższe obcięte — całość po najechaniu)'))),
    el('tbody', null, meta.map(m => el('tr', null,
      el('td', { class: 'nw', 'data-label': 'Klucz', title: m.api ? 'Zapisane przez API Selly (prefiks api__ dodaje Selly)' : 'Zapisane w Selly (automatyzacja albo moduł sklepu)' }, m.key || '—'),
      el('td', { class: 'nw', 'data-label': 'Typ', title: TYPE_NAMES[m.type] || 'Typ nieznany panelowi' }, m.type || '?'),
      el('td', { 'data-label': 'Wartość', title: m.value.length > SHOW || m.cut ? m.value + (m.cut ? '\n(obcięte przez panel)' : '') : null },
        m.value === '' ? el('span', { class: 'muted' }, '(pusta)') : short(m.value, SHOW) + (m.cut && m.value.length <= SHOW ? '…' : '')))))));
}

/** Sekcja karty: <details> zwinięte; pierwsze rozwinięcie = jedno zapytanie; „Odśwież” = kolejne. */
export function orderMetaCard(C) {
  const body = el('div', { class: 'kf-fold-body', id: 'ordMetaBody' });
  const msg = el('p', { class: 'muted small' }, 'Wpisy klucz–wartość, które Selly przechowuje przy zamówieniu (np. ustawiane przez automatyzacje). W panelu Selly ich nie widać. Tylko podgląd.');
  let loading = false;
  const load = async () => {
    if (loading) return;
    loading = true;
    body.replaceChildren(loadingBox('Pobieram meta z Selly…'));
    try {
      const r = await api('orders:sellyMeta', { id: String(C.id) });
      const meta = (r && Array.isArray(r.meta)) ? r.meta : [];
      body.replaceChildren(
        meta.length ? table(meta) : el('div', { class: 'empty' }, 'To zamówienie nie ma żadnych wpisów meta w Selly.'),
        r && r.truncated ? el('p', { class: 'muted small' }, 'Pokazano ' + meta.length + ' z ' + r.total + ' wpisów.') : null,
        el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', id: 'ordMetaReload', title: 'Pobierz meta tego zamówienia z Selly jeszcze raz (1 zapytanie do Selly)', onclick: load }, 'Odśwież')));
    } catch (e) {
      body.replaceChildren(el('div', { class: 'notice error', role: 'alert' }, (e && e.message) || 'Nie udało się pobrać meta z Selly.'),
        el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', id: 'ordMetaReload', title: 'Spróbuj pobrać meta jeszcze raz', onclick: load }, 'Spróbuj ponownie')));
    } finally { loading = false; }
  };
  const d = el('details', { class: 'card ord-selly-meta', id: 'ordSellyMeta' },
    el('summary', { class: 'tip', title: 'Dane klucz–wartość zapisane przy zamówieniu w Selly (automatyzacje, integracje). Pobierane z Selly dopiero po rozwinięciu — 1 zapytanie.' }, 'Meta (Selly) ▾'),
    msg, body);
  let done = false;
  d.addEventListener('toggle', () => { if (d.open && !done) { done = true; load(); } });
  return d;
}
