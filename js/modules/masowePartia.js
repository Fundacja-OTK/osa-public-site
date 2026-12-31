

import { el, plural } from '../core/ui.js?v=hcbe944f0c1e4';
import { confirmDialog } from '../core/confirm.js?v=hf025088611f5';
import { api } from '../core/client.js?v=h05b4f10cf3f5';
import { autoPriceNote } from './produktPodglad.js?v=hd251aa952b65';

export const isActive = b => !!b && ['running', 'paused', 'undoing'].includes(b.status);
const RUN = { running: 'Trwa zapisywanie…', undoing: 'Trwa cofanie…' };
const END = { paused: 'Wstrzymano', stopped: 'Zatrzymano', done: 'Gotowe' };
 
export function batchLabel(b, running) {
  if (RUN[b.status]) return running ? RUN[b.status] : (b.status === 'undoing' ? 'Cofanie przerwane' : 'Zapis przerwany') + ' — reszta czeka na „Wznów”';
  return END[b.status] || b.status;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));





export async function runBatch(id, o) {
  let batch = null;
  try {
    while (o.alive()) {
      const r = await api('bulk:step', { batchId: id, n: o.n || 4 });
      batch = r.batch;
      o.onBatch(batch, r);
      if (batch.status !== 'running' && batch.status !== 'undoing') break;
      const per = batch.reqPerItem == null ? 2 : batch.reqPerItem;
      const pace = r.wait || Math.round((r.processed || 0) * per * 60000 / (o.perMin || 120));
      if (pace) await sleep(pace);
    }
    return { batch, error: '' };
  } catch (e) {
    try { const g = await api('bulk:get', { batchId: id, only: 'problems' }); if (g && g.batch && g.batch.id) batch = g.batch; } catch (e2) {  }
    return { batch, error: (e && e.message) || 'błąd połączenia' };
  }
}

export const BIG_BATCH = 100;




export function askBatch(o) {
  const k = o.odd.length, prod = o.n + ' ' + plural(o.n, 'produkt', 'produkty', 'produktów');
  if (!k && o.n < BIG_BATCH) return Promise.resolve(true);
  return confirmDialog({ id: o.id, write: o.write, title: k ? 'Sprawdź przed zapisem: ' + k : 'Zmienisz ' + prod, cancelLabel: k ? 'Wróć i popraw' : 'Anuluj', confirmLabel: 'Zmień ' + prod + (k ? ' mimo to' : ''),
    body: el('div', null, k ? el('ul', { class: 'risk-list', id: o.id + 'Odd' }, o.odd.slice(0, 20).map(t => el('li', null, t)), k > 20 ? el('li', null, '… i ' + (k - 20) + ' więcej') : null) : null,
      o.note ? el('p', null, o.note) : null, el('p', { class: 'muted' }, 'Całą zmianę cofniesz jednym kliknięciem przez 7 dni.')) });
}

 
export async function activeBatch() {
  try { return (((await api('bulk:list')) || {}).batches || []).find(isActive) || null; } catch (e) { return null; }
}





export function autoChoice(o) {
  const off = o.canOff;
  const opt = (v, label, tip) => el('label', { class: 'bm-radio', title: v === 'off' && !off ? 'Potrzebne jest prawo zmian w Produktach (zgodę nadaje administrator panelu)' : tip },
    el('input', { type: 'radio', name: o.id, value: v, checked: o.value === v, disabled: v === 'off' && !off ? true : null, onchange: ev => { if (ev.target.checked) o.onChange(v); } }), el('span', { class: 'tip' }, label));
  return el('div', { class: 'notice warn', id: o.id },
    autoPriceNote(o.n),
    el('div', { role: 'radiogroup', 'aria-label': 'Automatyczne ceny okresów' },
      opt('keep', 'Zostaw automat włączony', 'Automat zostaje włączony, ale nie nadpisze ceny wpisanej ręcznie — przypomni o niej e-mailem na początku okresu. Ruszy znowu po zapisaniu cen z kalkulatora albo po cofnięciu tej zmiany.'),
      opt('off', 'Wyłącz automat dla tych produktów', 'Ceny tych produktów będziesz zmieniać sam, bez przypomnień. Wyłączymy go tylko tam, gdzie nowa cena się zapisze; cofnięcie zmiany włączy go z powrotem.')));
}
//osa:h862aba14f289
