// Magazyny na telefonie: pole liczby z przyciskami − / + (44 px na telefonie). Klawiatura numeryczna; bez zmiany logiki zapisu.
import { el } from '../core/ui.js?v=04f4f2a3';

const parse = v => { const n = parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : null; };

/**
 * Pole liczby z przyciskami − / +. `input` to istniejące pole (zdarzenie `input` robi resztę, jak przy wpisywaniu z klawiatury).
 * `base()` — wartość startowa, gdy pole jest puste (np. obecny stan); `min` — dolna granica (domyślnie bez).
 */
export function stepper(input, { label, base = () => 0, min = null } = {}) {
  const bump = d => {
    const cur = parse(input.value), from = cur == null ? parse(base()) || 0 : cur;
    let n = Math.round((from + d) * 1e6) / 1e6;
    if (min != null && n < min) n = min;
    input.value = String(n);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const btn = (d, txt, lbl) => el('button', { type: 'button', class: 'secondary mag-step-btn', 'aria-label': lbl + (label ? ': ' + label : ''), title: lbl, onclick: () => bump(d) }, txt);
  input.setAttribute('inputmode', 'decimal');
  input.classList.add('mag-step-in');
  return el('span', { class: 'mag-step' }, btn(-1, '−', 'Zmniejsz o 1'), input, btn(1, '+', 'Zwiększ o 1'));
}
