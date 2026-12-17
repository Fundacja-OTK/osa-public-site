// Wskaźnik kompletności produktu (0–100%): pasek + liczba. Wynik liczy Worker wg shared/productCheck.js (score) — tu tylko wygląd.
// Używane w liście produktów (kolumna „Kompletność”); tekst z liczb, bez HTML z danych.
import { el } from '../core/ui.js?v=91ba067e';

/** Poziom do koloru: 100 = ok, od 80 = uwaga, poniżej = słabo. */
export const scoreLevel = n => (n >= 100 ? 'ok' : n >= 80 ? 'warn' : 'bad');

/** score: liczba 0–100, null / undefined = nieznana (np. lista uwag ucięta albo wynik jeszcze niepoliczony). */
export function scoreMeter(score) {
  if (score == null || !isFinite(Number(score))) return el('span', { class: 'muted', title: 'Kompletność nieznana — wynik „Co nie gra” nie obejmuje tego produktu (lista uwag została ucięta).' }, '—');
  const n = Math.max(0, Math.min(100, Math.round(Number(score))));
  return el('span', { class: 'kmp kmp-' + scoreLevel(n), 'data-score': String(n), title: 'Kompletność ' + n + '%' + (n < 100 ? ' — czegoś brakuje albo coś nie gra; szczegóły w widoku „Co nie gra” i na karcie produktu.' : ' — niczego nie brakuje.') },
    el('span', { class: 'kmp-bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + n + '%' })), el('b', null, n + '%'));
}
