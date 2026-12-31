// Podgląd zapisu formularzem Selly, gdy panel nie zna przycisku zapisu (Worker lib/opGuard.js → needButton): administrator widzi nazwy przycisków z Selly
// i świadomie zatwierdza jeden; pozostali użytkownicy dostają odmowę z serwera. Zatwierdzenie niczego nie zapisuje w Selly — potem idzie zwykły podgląd i potwierdzenie.
import { el } from '../core/ui.js?v=9e08d673';
import { confirmDialog } from '../core/confirm.js?v=9e08d673';
import { allowRepeat, api, ctx } from '../core/client.js?v=9e08d673';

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

/** Odmowy, które administrator usuwa podglądem: nieznany przycisk zapisu albo funkcja, której panel jeszcze się nie nauczył. Nic wtedy nie wysłano. */
const NEEDS_LOOK = /zatwierdzić go w podglądzie|jeszcze nie poznał|otworzy podgląd|naucz ponownie/;
/**
 * Dodanie jednym kliknięciem: od razu zapis (serwer i tak sprawdza kartę, plik i przycisk przed wysłaniem). Podgląd z zatwierdzeniem przycisku / uczeniem — tylko u administratora
 * i tylko, gdy serwer tego wymaga. look: parametry podglądu wykonywanego zawsze najpierw (np. { relearn: true }). → wynik albo null (administrator nie zatwierdził). Błędy jak api().
 */
export async function sendDirect(action, params, look) {
  if (look) { if (!await dryRunWithButton(action, { ...params, ...look })) return null; }
  try { return await api(action, params); } catch (e) {
    if (look || (e && e.uncertain) || !(ctx.boot && ctx.boot.isAdmin) || !NEEDS_LOOK.test(String((e && e.message) || ''))) throw e;
    return await dryRunWithButton(action, params) ? api(action, params) : null;
  }
}
/** Dodanie, którego wyniku ani serwer, ani panel nie umiały sprawdzić: jedno zdanie i jedno kliknięcie „jeszcze raz” (nowa operacja). */
export function unsureLine(action, e, again) {
  const b = el('button', { type: 'button', class: 'secondary small', title: 'Użyj, gdy na karcie w Selly tego nie ma — inaczej powstanie drugi wpis', onclick: () => { b.disabled = true; allowRepeat(action); again(); } }, 'Nie ma w Selly — dodaj jeszcze raz');
  return [el('span', null, 'Nie wiadomo, czy się dodało, a Selly teraz nie odpowiada. Zajrzyj na kartę w Selly. '), b];
}
