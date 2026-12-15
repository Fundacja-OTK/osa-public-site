// Tryb bezpieczny: wspólny baner „Zapis chwilowo wyłączony” dla ekranów, których zapis wstrzymał Strażnik Selly albo
// których formularz w Selly zmienił się (form_drift). Ekran zostaje do odczytu, przyciski zapisu są wyłączone (z tooltipem).
// Czysta logika (safeModeState) jest osobno, żeby dało się ją testować bez DOM.
import { el } from './ui.js?v=d4332d9d';
import { safeModeState } from './safeModeLogic.js?v=d4332d9d';
export { safeModeState, safeModeTip } from './safeModeLogic.js?v=d4332d9d';

export const SAFE_TITLE = 'Zapis chwilowo wyłączony: Selly zmieniło ten formularz.';
export const SAFE_TIP = 'Zapis z panelu jest wstrzymany, dopóki panel nie sprawdzi formularza ponownie. Przyciski zapisu są wyłączone.';

/** Baner (calm: bez alarmu); techniczny powód w zwiniętym <details>. `href` = ten sam rekord / ekran w Selly. */
export function safeBanner(state, href) {
  if (!state) return null;
  return el('div', { class: 'card nat-safe', id: 'natSafe', role: 'status', 'aria-live': 'polite', title: SAFE_TIP },
    el('p', null, el('strong', null, SAFE_TITLE), ' Możesz zrobić to w ',
      el('a', { href: href || '#', target: '_blank', rel: 'noopener noreferrer', title: 'Otwiera ten sam rekord w panelu Selly, w nowej karcie' }, 'Selly ↗'),
      '. Panel sprawdza formularz ponownie automatycznie.'),
    state.reason || state.guard ? el('details', { class: 'nat-safe-tech' }, el('summary', { class: 'muted', title: 'Szczegóły dla administratora — bez danych osobowych' }, 'Szczegóły techniczne'),
      el('p', { class: 'muted' }, [state.reason, state.guard ? '(' + state.guard + ')' : ''].filter(Boolean).join(' '))) : null);
}
