


import { el, plural, store, flash, gateWrite } from '../core/ui.js?v=hcbe944f0c1e4';
import { confirmDialog } from '../core/confirm.js?v=hf025088611f5';
import { api } from '../core/client.js?v=h05b4f10cf3f5';
import { setStatusInChunks } from '../lib/statusBatch.js?v=haa40d5a7d028';

const KEY = 'osa-wplaty-nextstatus';
const PREVIEW = 8;

 
export function pickStatus(statuses, saved) {
  const list = statuses || [];
  if (saved === '') return '';
  if (saved != null && list.some(s => String(s.id) === String(saved))) return String(saved);
  const p = list.find(s => /^op[łl]acone$/i.test(String(s.name || '').trim()));
  return p ? String(p.id) : '';
}





export function dalejPanel(orders, { onStatus } = {}) {
  if (!orders || !orders.length) return null;
  const ids = orders.map(o => String(o.id)), n = orders.length;
  const box = el('section', { class: 'card bm-card wp-next', id: 'wpNext' }, el('h2', null, 'Co dalej?'),
    el('p', { class: 'muted wp-hint' }, 'Dla ' + n + ' ' + plural(n, 'zamówienia', 'zamówień', 'zamówień') + ' opłaconych w tym imporcie. Panel niczego nie zmienia sam.'));
  const invoice = el('a', { class: 'btn-secondary', id: 'wpNextInv', href: '#/zamowienia/faktury?todo=1', title: 'Otwiera listę „Zamówienia bez faktury” — znajdź na niej zamówienia z tego importu i wystaw faktury.' }, 'Wystaw faktury');
  const ship = el('a', { class: 'btn-secondary', id: 'wpNextShip', href: '#/przesylki', title: 'Kolejka „Do nadania”: zamówienia w statusach gotowych do wysyłki, także spoza tego importu. Zamówienie w statusie „nieopłacone” lub „oczekuje na płatność” trafi do niej dopiero po zmianie statusu (poniżej).' }, 'Do nadania');
  const statusRow = el('div', { class: 'bm-row wp-next-st', id: 'wpNextSt' });
  box.append(el('div', { class: 'bm-row' }, invoice, ship), statusRow);


  api('orders:invoiceTodo', {}).then(r => {
    const set = new Set(ids), k = ((r && r.rows) || []).filter(x => set.has(String(x.orderId))).length;
    invoice.textContent = 'Wystaw faktury (' + k + ')';
    invoice.title = k ? k + ' z tych zamówień nie ma jeszcze faktury (wg kopii panelu). Otwiera listę „Zamówienia bez faktury”.' : 'Żadne z tych zamówień nie czeka na fakturę (wg kopii panelu).';
  }).catch(() => {});

  api('orders:meta').then(meta => {
    const statuses = (meta && meta.statuses) || [];
    if (!statuses.length) return;
    const nameOf = id => (statuses.find(s => String(s.id) === String(id)) || {}).name || ('Status ' + id);
    const paint = () => {
      const sid = pickStatus(statuses, store(KEY)), sel = el('select', { id: 'wpNextPick', 'aria-label': 'Status do zaproponowania', title: 'Status, który panel zaproponuje po imporcie. Wybór jest zapamiętany.' },
        el('option', { value: '' }, 'nie proponuj zmiany statusu'), ...statuses.map(s => el('option', { value: String(s.id) }, s.name)));
      sel.value = sid;
      sel.addEventListener('change', () => { store(KEY, sel.value); paint(); });
      const todo = orders.filter(o => sid && String(o.statusId) !== sid);
      const parts = [el('label', { class: 'field-inline wp-f' }, 'Proponowany status', sel)];
      if (sid && todo.length) {
        parts.push(gateWrite(el('button', { type: 'button', class: 'secondary', id: 'wpNextSet', title: 'Pokaże listę zamówień i zapyta o potwierdzenie — dopiero potem zmieni status w Selly.', onclick: () => preview(todo, sid, nameOf(sid), paint) },
          'Ustaw status „' + nameOf(sid) + '” (' + todo.length + ')'), ['zamowienia', 'przesylki']));
      } else if (sid) parts.push(el('span', { class: 'muted', id: 'wpNextSame' }, 'Wszystkie mają już status „' + nameOf(sid) + '”.'));
      statusRow.replaceChildren(...parts);
    };
    paint();
  }).catch(() => {});

  async function preview(todo, sid, name, repaint) {
    const shown = todo.slice(0, PREVIEW).map(o => '#' + (o.number || o.id)).join(', ') + (todo.length > PREVIEW ? ' i ' + (todo.length - PREVIEW) + ' więcej' : '');
    const yes = await confirmDialog({ id: 'wpNextDlg', title: 'Zmienić status ' + todo.length + ' ' + plural(todo.length, 'zamówienia', 'zamówień', 'zamówień') + ' na „' + name + '”?',
      body: el('div', null, el('p', { id: 'wpNextList' }, shown), el('p', { class: 'muted' }, 'Zmiana zostanie zapisana w Selly (może uruchomić powiadomienia dla klientów, jeśli tak skonfigurowano status).')),
      confirmLabel: 'Zmień status', focus: 'cancel' });
    if (!yes) return;
    const r = await setStatusInChunks(api, todo.map(o => o.id), sid);
    const ok = new Set(r.done.map(String));
    for (const o of todo) if (ok.has(String(o.id))) o.statusId = sid;
    if (onStatus && r.done.length) onStatus(r.done, sid);
    flash(null, 'Zmieniono status ' + r.done.length + ' z ' + todo.length + (r.failed.length ? ' (błędów: ' + r.failed.length + ')' : '') + '.');
    repaint();
  }
  return box;
}
//osa:hdd160cdf09fd
