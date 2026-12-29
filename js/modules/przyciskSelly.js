// Podgląd zapisu formularzem Selly, gdy panel nie zna przycisku zapisu (Worker lib/opGuard.js → needButton): administrator widzi nazwy przycisków z Selly
// i świadomie zatwierdza jeden; pozostali użytkownicy dostają odmowę z serwera. Zatwierdzenie niczego nie zapisuje w Selly — potem idzie zwykły podgląd i potwierdzenie.
import { el } from '../core/ui.js?v=d8a6d16a';
import { confirmDialog } from '../core/confirm.js?v=d8a6d16a';
import { api } from '../core/client.js?v=d8a6d16a';

/** Podgląd (dryRun) → wynik serwera albo null, gdy administrator nie zatwierdził przycisku. Błędy rzuca jak api(). */
export async function dryRunWithButton(action, params) {
  const pre = await api(action, { ...params, dryRun: true });
  const need = pre && pre.needButton;
  if (!need) return pre;
  const sel = el('select', { id: 'btnApproveSel', 'aria-label': 'Przycisk zapisu w Selly', title: 'Przyciski, które Selly pokazuje w tym formularzu. Wybierz ten, który zapisuje formularz.' },
    el('option', { value: '' }, '- wybierz przycisk -'), need.buttons.map(b => el('option', { value: b.id }, '„' + b.text + '”' + (b.name ? ' (nazwa w Selly: ' + b.name + ')' : ''))));
  let next = null;
  const ok = await confirmDialog({ id: 'btnApprove', title: 'Zatwierdzić przycisk Selly?', danger: true, confirmLabel: 'Zatwierdź przycisk', focus: 'cancel',
    body: el('div', null, el('p', null, need.why + ' Panel nic nie wysłał.'), el('p', null, el('label', null, 'Przycisk, który zapisuje ten formularz: ', sel)),
      el('p', { class: 'muted small' }, 'Zatwierdź tylko przycisk sprawdzony w Selly: panel będzie go „klikał” przy tej czynności u wszystkich użytkowników. Zatwierdzenie trafia do dziennika zmian.')),
    onConfirm: async ({ close, fail }) => {
      if (!sel.value) return fail('Najpierw wybierz przycisk.');
      try { next = await api(action, { ...params, dryRun: true, approveButton: sel.value }); close(); }
      catch (e) { fail((e && e.message) || 'Nie udało się zatwierdzić przycisku.'); }
    } });
  return ok ? next : null;
}
