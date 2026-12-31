// Subskrypcje — pozycje (Selly ?a=subskrypcje, karta subskrypcje.subskrypcja) — natywny ekran na sesji Selly użytkownika: lista subskrypcji z filtrami
// i karta z pozycjami: ilość i komentarz każdej pozycji (jedno kliknięcie, „było → będzie” w pasku zapisu, e-mail do klienta wyłączony), dodanie pozycji (Worker subs:itemAdd,
// ofertyPozycje.js — wyszukiwarka karty Selly, opId), usunięcie pozycji i całej subskrypcji (tylko administrator, tylko przycisk pokazany przez Selly, potwierdzenie).
// Dane klienta, status, płatność, dostawa i cykl subskrypcji edytuje dotychczasowy widok „Subskrypcje” (API).
// Tworzenie subskrypcji: Selly nie ma formularza (subskrypcja powstaje z zamówienia produktu-subskrypcji) — panel też nie tworzy.
import { createNative, sellyCall } from './sellyNative.js?v=e1beff35';
import { panelLink } from './koszyki.js?v=e1beff35';
import { el, flash } from '../core/ui.js?v=e1beff35';
import { confirmDialog } from '../core/confirm.js?v=e1beff35';

const ITEM = /^(ilosc|komentarz)(\d{1,9})$/;
const SCREEN = 'subskrypcje-pozycje';

/** Pozycje karty (z pól ilosc<n>): numer, nazwa z Selly (etykieta pola), ilość. */
const positionsOf = d => (d.fields || []).map(f => { const m = /^ilosc(\d{1,9})$/.exec(f.name || ''); return m ? { n: m[1], name: String(f.label || '').slice(0, 120), qty: String(f.value == null ? '' : f.value) } : null; }).filter(Boolean);

/** Usuwanie pozycji (administrator): przycisk aktywny tylko przy pozycjach, przy których Selly pokazuje własny przycisk usuwania (d.deletable). */
function positionsDelete({ id, d, admin, reload }) {
  const del = new Set((d.deletable || []).map(String));
  const pos = positionsOf(d);
  if (!admin || !pos.length) return null;
  const msg = el('div', { class: 'muted small', role: 'status', id: 'subDelMsg' });
  async function remove(p, btn) {
    msg.textContent = '';
    btn.disabled = true;
    try {
      const pre = await sellyCall({ op: 'delete', screen: SCREEN, id, itemId: p.n, dryRun: true });
      if (!pre || !pre.ok) { msg.textContent = (pre && pre.error) || 'Nie udało się przygotować usunięcia.'; return; }
      let out = null;
      const ok = await confirmDialog({ id: 'subDelConfirm', title: 'Usunąć „' + (p.name || 'pozycja nr ' + p.n) + '” z subskrypcji?', danger: true, confirmLabel: 'Usuń', focus: 'cancel',
        body: 'Następne zamówienia z subskrypcji nr ' + id + ' nie będą miały tej pozycji (ilość ' + p.qty + '). Pozycję można dodać z powrotem.',
        onConfirm: async ({ close, fail }) => {
          const r = await sellyCall({ op: 'delete', screen: SCREEN, id, itemId: p.n });
          if (!r || !r.ok) { fail((r && r.error) || 'Usuwanie nie powiodło się.'); return; }
          out = r; close();
        } });
      if (ok && out) { flash('', 'Pozycja usunięta w Selly'); reload(); }
    } finally { btn.disabled = false; }
  }
  return el('details', { class: 'card nat-opts', id: 'subDel' },
    el('summary', { class: 'tip', title: 'Usuwa pozycję z subskrypcji przyciskiem, który Selly pokazuje przy pozycji (tylko administrator, po potwierdzeniu)' }, 'Usuń pozycję'),
    el('ul', { id: 'subDelList' }, pos.map(p => el('li', { 'data-pos': p.n },
      el('span', null, (p.name || 'Pozycja nr ' + p.n) + ' — ilość ' + p.qty), ' ',
      del.has(p.n)
        ? el('button', { type: 'button', class: 'secondary small danger', 'data-subdel': p.n, title: 'Usuwa tę pozycję z subskrypcji w Selly (podgląd i potwierdzenie)', onclick: e => remove(p, e.currentTarget) }, 'Usuń')
        : el('button', { type: 'button', class: 'secondary small', disabled: true, title: 'Selly nie pokazuje przycisku usuwania tej pozycji (np. jedyna pozycja albo brak uprawnień w Selly) — panel nie zgaduje adresu' }, 'Usuń')))),
    msg);
}

export default createNative({
  id: SCREEN, title: 'Subskrypcje — pozycje', screen: SCREEN, a: 'subskrypcje', recordRoute: 'subskrypcje.subskrypcja', noun: 'subskrypcji',
  recordTitle: id => 'Subskrypcja nr ' + id,
  cellLink: panelLink,
  links: [{ href: '#/subskrypcje', label: 'Subskrypcje (dane, status)', tip: 'Lista i edycja subskrypcji z API: status, daty, dane klienta, anulowanie' }],
  remove: { title: 'Usunąć subskrypcję?', tip: 'Usuwa subskrypcję z Selly (tylko administrator, po potwierdzeniu). Żeby ją tylko zatrzymać, anuluj ją w widoku „Subskrypcje (dane, status)”.',
    effect: true, body: id => 'Subskrypcja nr ' + id + ' zniknie z Selly i nie utworzy już zamówień; zamówienia, które utworzyła, zostają. Żeby ją tylko zatrzymać, wystarczy status „Anulowane”. Tego nie da się cofnąć z panelu.' },
  recordExtra: o => {
    const host = el('div', { id: 'subExtra' }, positionsDelete(o));
    import('./ofertyPozycje.js?v=e1beff35').then(m => host.append(m.offerAddBox(o, 'sub'))).catch(() => {});
    return host;
  },
  labelOf: f => { const m = ITEM.exec(f.name); return m ? (m[1] === 'ilosc' ? 'Ilość' : 'Komentarz') + ' — pozycja ' + m[2] + (f.label ? ' (' + String(f.label).slice(0, 50) + ')' : '') : /^notatki_grupy\[/.test(f.name) ? 'Widzi grupa: ' + (f.label && f.label !== f.name ? f.label : f.name.replace(/\D/g, '')) : null; },
  labels: { notatki_grupowe: 'Notatka grupowa' },
  fieldTips: { notatki_grupowe: 'Notatka wewnętrzna — widzą ją tylko zaznaczone grupy administratorów Selly, klient nie' },
  advanced: ['notatki_grupowe', /^notatki_grupy\[/], advancedTitle: 'Notatka grupowa',
  headerTips: {
    'Nr i status': 'Numer subskrypcji i jej aktualny status w Selly',
    'Klient': 'Kto subskrybuje',
    'Zamówione produkty': 'Produkty (pozycje) tej subskrypcji',
    'Informacje dodatkowe': 'Okres, następna data i inne dane subskrypcji wg Selly',
  },
});
