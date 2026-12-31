


import { el, sellyLink, flash } from '../core/ui.js?v=hcbe944f0c1e4';
import { confirmDialog } from '../core/confirm.js?v=hf025088611f5';
import { sellyCall, saveOrAsk } from './sellyNative.js?v=h7b70cb5d1e50';

const SCREEN = 'klient-blokada', FIELD = 'blokada_zamawiania';
let savedAt = 0;
const isOn = v => v !== '' && v != null && v !== '0';

function modal(title, body, okLabel, onOk) {
  return confirmDialog({ id: 'cliBlockConfirm', title, body, confirmLabel: okLabel, focus: 'cancel', write: 'klienci', onConfirm: ({ close }) => onOk(close) }).close;
}

 
export async function mountBlockToggle(host, id, fallbackLink) {
  host.replaceChildren(fallbackLink());
  const r = await sellyCall({ op: 'read', screen: SCREEN, view: 'record', id });
  const f = r && r.ok && r.data && r.data.canSave ? r.data.fields.find(x => x.name === FIELD && x.editable) : null;
  if (!f) return;
  paint(host, id, isOn(f.value) ? f.onValue || '1' : '', fallbackLink, f.onValue || '1');
}

function paint(host, id, cur, fallbackLink, onValue) {
  const blocked = cur !== '';
  const btn = el('button', { type: 'button', id: 'cliBlockBtn', write: 'klienci', class: blocked ? 'secondary' : 'danger',
    title: blocked ? 'Zdejmuje blokadę — klient znów będzie mógł składać zamówienia (zapis w Selly na Twojej sesji, od razu)'
      : 'Klient nie będzie mógł składać nowych zamówień w sklepie (zapis w Selly na Twojej sesji, po potwierdzeniu)',
    onclick: async ev => { if (Date.now() - savedAt < 600) return; const b = ev.currentTarget; b.disabled = true; try { await change(host, id, cur, blocked ? '' : onValue, fallbackLink, onValue); } finally { b.disabled = false; } } }, blocked ? 'Odblokuj zamówienia' : 'Zablokuj zamówienia');
  host.replaceChildren(
    el('span', { id: 'cliBlockState', class: 'tip' + (blocked ? ' error' : ''), title: 'Pole „Zablokowane składanie zamówień przez klienta” z karty klienta w Selly' }, blocked ? 'Zamówienia: zablokowane' : 'Zamówienia: dozwolone'),
    ' ', btn, ' ', fallbackLink());
}

async function change(host, id, cur, next, fallbackLink, onValue) {
  const changes = { [FIELD]: next }, expect = { [FIELD]: cur };
  const pre = await sellyCall({ op: 'save', screen: SCREEN, id, changes, expect, dryRun: true });
  if (!pre || !pre.ok) { flash('', (pre && pre.error) || 'Nie udało się przygotować zapisu'); return; }
  if (!pre.data.diff.length) { flash('', 'Bez zmian — wartość jest już taka w Selly'); return; }
  const body = el('div', null, el('p', null, 'Do Selly zostanie zapisane:'),
    el('p', null, el('strong', null, next ? 'Zablokowane składanie zamówień przez klienta: TAK' : 'Zablokowane składanie zamówień przez klienta: NIE')),
    pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null);

  return saveOrAsk(pre, go => modal(next ? 'Zablokować zamówienia klienta?' : 'Odblokować zamówienia klienta?', body, next ? 'Zablokuj zamówienia' : 'Odblokuj zamówienia', go), async (extra, close) => {
    const r = await sellyCall({ op: 'save', screen: SCREEN, id, changes, expect, ...extra });
    close();
    if (!r || !r.ok) { flash('', (r && r.code === 'conflict' ? '' : 'Zapis nie powiódł się: ') + ((r && r.error) || 'błąd')); return; }
    flash('', r.data.verified ? 'Zapisano w Selly i sprawdzono' : 'Selly przyjęło zapis, ale nie potwierdziło pola — sprawdź kartę w Selly');
    savedAt = Date.now();
    paint(host, id, r.data.verified ? next : cur, fallbackLink, onValue);
  });
}
//osa:hde9dfa3bbf24
