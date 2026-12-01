/**
 * Porównanie „czy pole zmienione” odporne na normalizację przeglądarki i formatów danych z Selly.
 * Przyczyna błędu „niezapisane zmiany: 1 pól” zaraz po otwarciu karty: przeglądarka zmienia wartość wstawioną do kontrolki
 * (textarea zamienia CRLF na LF, input type=text usuwa znaki nowej linii, input type=number czyści „10,00”, select bez pasującej
 * opcji wybiera pierwszą) — porównanie surowej wartości z danych z wartością kontrolki dawało różnicę bez żadnej edycji.
 * Zasada: punkt odniesienia = wartość odczytana z kontrolki tuż po jej zbudowaniu, porównanie znormalizowane wg rodzaju pola.
 */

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
