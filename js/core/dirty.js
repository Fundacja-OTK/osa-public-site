/**
 * Porównanie „czy pole zmienione” odporne na normalizację przeglądarki i formatów danych z Selly.
 * Przyczyna błędu „niezapisane zmiany: 1 pól” zaraz po otwarciu karty: przeglądarka zmienia wartość wstawioną do kontrolki
 * (textarea zamienia CRLF na LF, input type=text usuwa znaki nowej linii, input type=number czyści „10,00”, select bez pasującej
 * opcji wybiera pierwszą) — porównanie surowej wartości z danych z wartością kontrolki dawało różnicę bez żadnej edycji.
 * Zasada: punkt odniesienia = wartość odczytana z kontrolki tuż po jej zbudowaniu, porównanie znormalizowane wg rodzaju pola.
 */

import { addLeaveGuard } from './router.js?v=1a727c00';

const isOn = v => v === true || v === 1 || v === '1' || v === 'true' || v === 'on';
const isEmpty = v => v == null || (typeof v === 'string' && v.trim() === '');

/** Wartość w postaci porównywalnej. kind: num|int|number, check|flag|bool, html, select, text (domyślnie). */
export function normValue(kind, v) {
  switch (kind) {
    case 'num': case 'int': case 'number': {
      if (isEmpty(v)) return '';
      const n = Number(String(v).trim().replace(/\s+/g, '').replace(',', '.'));
      return isFinite(n) ? String(Math.round(n * 1e6) / 1e6) : String(v).trim();
    }
    case 'check': case 'flag': case 'bool': return isOn(v) ? '1' : '0';
    case 'html': {
      if (isEmpty(v)) return '';
      let s = String(v).replace(/\r\n?/g, '\n').replace(/&nbsp;| /g, ' ').replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim();
      const m = /^<p>([\s\S]*)<\/p>$/i.exec(s);
      if (m && !/<\/?p[\s>]/i.test(m[1])) s = m[1].trim();   // pojedynczy akapit-otoczka = ta sama treść
      return s;
    }
    case 'select': return isEmpty(v) ? '' : String(v).trim();
    default: return isEmpty(v) ? '' : String(v).replace(/\r\n?/g, '\n').trim();
  }
}

/** true, gdy dwie wartości pola są równoważne (np. „10.00” i 10, null i '', 0/1 i false/true, CRLF i LF). */
export function sameValue(kind, a, b) { return normValue(kind, a) === normValue(kind, b); }

/**
 * Wspólny stan „czy są niezapisane zmiany” — dla pasków zapisu i przycisków „Zapisz”, które mają być widoczne / aktywne
 * tylko przy RZECZYWISTEJ zmianie (bez fałszywych „1 pole zmienione”). Punkt odniesienia każdego pola = wartość odczytana
 * z kontrolki w chwili dodania (add) albo po zapisie (rebase); porównanie znormalizowane wg rodzaju pola (sameValue).
 *
 *   const t = dirtyTracker(() => bar.set(t.count()));
 *   t.add('price', { read: () => input.value, write: v => { input.value = v; }, kind: 'num', label: 'Cena' });
 *   input.addEventListener('input', t.notify);
 *   t.changed() → ['price'];  t.values() → { price: '12.5' };  t.reset() (przywraca);  t.rebase() (po zapisie: bieżące = zapisane)
 *
 * Kontrolki bez pól (np. kalkulator ze stanem w pamięci): add(key, { read: () => migawkaJakoNapis }) — działa tak samo.
 */
export function dirtyTracker(onChange) {
  const items = new Map();
  const isCh = e => !sameValue(e.kind, e.read(), e.base);
  const t = {
    add(key, o) { items.set(key, { read: o.read, write: o.write, kind: o.kind || 'text', label: o.label || key, base: o.read() }); return t; },
    remove(key) { items.delete(key); return t; },
    clear() { items.clear(); return t; },
    has: key => items.has(key),
    /** Klucze pól, których wartość różni się od punktu odniesienia. */
    changed: () => [...items].filter(([, e]) => isCh(e)).map(([k]) => k),
    labels: () => [...items.values()].filter(isCh).map(e => e.label),
    count: () => t.changed().length,
    isDirty: () => [...items.values()].some(isCh),
    isChanged: key => { const e = items.get(key); return !!e && isCh(e); },
    /** Bieżące wartości zmienionych pól: { klucz: wartość }. */
    values() { const o = {}; for (const [k, e] of items) if (isCh(e)) o[k] = e.read(); return o; },
    /** Punkt odniesienia pola (wartość „zapisana”). */
    base: key => (items.has(key) ? items.get(key).base : undefined),
    /** Po udanym zapisie: bieżące wartości stają się punktem odniesienia (wszystkie albo wskazane klucze). */
    rebase(keys) { for (const [k, e] of items) if (!keys || keys.includes(k)) e.base = e.read(); t.notify(); return t; },
    /** Odrzucenie zmian: pola z write() wracają do punktu odniesienia. */
    reset() { for (const e of items.values()) if (e.write && isCh(e)) e.write(e.base); t.notify(); return t; },
    notify() { if (onChange) onChange(t); },
  };
  return t;
}

/**
 * Pasek / przycisk zapisu widoczny tylko wtedy, gdy jest co zapisać. node: element paska; cond: true = pokaż.
 * Chowany pasek nie zabiera fokusu z ekranu: gdy fokus był w pasku, wraca na `focusBack` (albo na body).
 */
export function showWhenDirty(node, cond, focusBack) {
  if (!node) return;
  const show = !!cond;
  if (!show && !node.hidden && node.contains(document.activeElement)) { if (focusBack && focusBack.focus) focusBack.focus(); else document.activeElement.blur(); }
  node.hidden = !show;
  node.setAttribute('data-dirty', show ? '1' : '0');
}

const held = new Map();   // formularze osadzone: element → isDirty()
/** Czy formularz osadzony w `box` (domyślnie: na ekranie) ma niezapisane zmiany. Ukryta zakładka karty się liczy, ukryty ekran — nie. */
export function formsDirty(box) {
  for (const h of held.keys()) if (!h.isConnected) held.delete(h);
  const off = h => { for (let n = h.closest('[hidden]'); n; n = n.parentElement && n.parentElement.closest('[hidden]')) if (n.getAttribute('role') !== 'tabpanel') return true; return false; };
  return [...held].some(([h, dirty]) => (box ? box.contains(h) : !off(h)) && dirty());
}
/** Strażnik wyjścia dla formularza osadzonego: dopóki `host` jest na ekranie i isDirty() — wyjście i zamknięcie karty przeglądarki pytają. */
export function guardForm(host, isDirty) {
  if (!guardForm.on) {
    guardForm.on = true;
    addLeaveGuard(() => (formsDirty() ? 'Masz niezapisane zmiany w formularzu. Opuścić bez zapisywania?' : null));
  }
  held.set(host, isDirty);
}
