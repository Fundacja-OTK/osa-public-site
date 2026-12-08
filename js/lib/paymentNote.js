// WYGENEROWANE z shared/paymentNote.js przez scripts/sync-parser.sh — nie edytuj ręcznie.

/**
 * Panel OSA — informacja o płatności z komentarza zamówienia (np. „płatność po 1 stycznia”, „przelew w styczniu”, „termin płatności 14 dni”).
 * Źródło: shared/paymentNote.js; kopię dla przeglądarki generuje scripts/sync-parser.sh (panel/app/js/lib/paymentNote.js — nie edytuj ręcznie).
 * Czysta funkcja bez DOM i bez wyjścia: dostaje zwykły tekst komentarzy (bez HTML), zwraca krótką etykietę do plakietki przy statusie płatności
 * i podpowiedź z fragmentem komentarza (pokazywane przez textContent). Testy: tests/unit/paymentNote.test.js.
 * Ostrożnie z fałszywymi trafieniami: data / termin liczy się tylko w zdaniu ze słowem o płatności (płatność, zapłata, przelew, faktura…),
 * więc „wysyłka po 1 stycznia” etykiety nie daje.
 */
(() => {
  const L = '\\p{L}';
  const PAY = '(?:płatno\\p{L}*|platno\\p{L}*|zapłat\\p{L}*|zaplat\\p{L}*|zapłac\\p{L}*|zaplac\\p{L}*|opłac\\p{L}*|oplac\\p{L}*|przelew\\p{L}*|wpłat\\p{L}*|wplat\\p{L}*|uregul\\p{L}*|należno\\p{L}*|faktur\\p{L}*|fv)';
  const MONTH = '(?:stycz\\p{L}*|lut\\p{L}*|mar[cz]\\p{L}*|kwie\\p{L}*|maj\\p{L}*|czerw\\p{L}*|lip\\p{L}*|sierp\\p{L}*|wrze[sś]\\p{L}*|pa[zź]dziern\\p{L}*|listopad\\p{L}*|grud\\p{L}*)';
  const WHEN = '(?:\\d{1,2}\\s*' + MONTH + '(?:\\s+\\d{4})?|\\d{1,2}[./-]\\d{1,2}(?:[./-]\\d{2,4})?|' + MONTH + '(?:\\s+\\d{4})?|nowym\\s+roku|nowy\\s+rok|świętach|swietach|świętami|swietami|feriach|wypłacie|wyplacie|dotacji|otrzymaniu\\s+\\p{L}+)';
  const B = '(?<!' + L + ')', E = '(?!' + L + ')';
  // [wzorzec, etykieta(m)] — pierwszy pasujący wygrywa; zdanie = fragment między . ! ? i końcem linii
  const RULES = [
    [new RegExp(B + PAY + E + '[^.!?\\n]{0,60}?' + B + '(po|od|w|we|do|przed)\\s+(' + WHEN + ')', 'iu'), m => m[1].toLowerCase() + ' ' + m[2]],
    [new RegExp(B + '(po|od|w|we|do|przed)\\s+(' + WHEN + ')' + E + '[^.!?\\n]{0,40}?' + B + PAY + E, 'iu'), m => m[1].toLowerCase() + ' ' + m[2]],
    [new RegExp(B + 'termin\\p{L}*\\s+(?:płatno|platno)\\p{L}*[^.!?\\n\\d]{0,15}(\\d{1,3})\\s*(?:dni|dn\\.)', 'iu'), m => 'termin ' + m[1] + ' dni'],
    [new RegExp(B + '(?:płatno|platno|zapłat|zaplat)\\p{L}*\\s+odroczon\\p{L}*|' + B + 'odroczon\\p{L}*\\s+(?:płatno|platno|termin)\\p{L}*', 'iu'), () => 'płatność odroczona'],
    [new RegExp(B + '(?:przelew|płatno|platno)\\p{L}*\\s+(\\d{1,3})\\s*(?:dni|dniowy)', 'iu'), m => 'termin ' + m[1] + ' dni'],
  ];
  const MAX_LABEL = 32, MAX_TIP = 160;
  const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  /** Fragment komentarza wokół trafienia (do podpowiedzi), najwyżej MAX_TIP znaków. */
  function around(text, at, len) {
    const from = Math.max(0, at - 40), to = Math.min(text.length, at + len + 60);
    return (from > 0 ? '…' : '') + text.slice(from, to).trim() + (to < text.length ? '…' : '');
  }

  /**
   * Informacja o płatności w jednym tekście → { label, tip, source } albo null. source = nazwa komentarza (do podpowiedzi).
   */
  function detectOne(text, source) {
    const t = clean(text);
    if (!t) return null;
    for (const [re, label] of RULES) {
      const m = re.exec(t);
      if (!m) continue;
      let l = clean(label(m)).replace(/\s+\d{4}$/, '');
      if (l.length > MAX_LABEL) l = l.slice(0, MAX_LABEL - 1) + '…';
      const frag = around(t, m.index, m[0].length).slice(0, MAX_TIP);
      return { label: l, tip: 'Informacja o płatności' + (source ? ' z komentarza (' + source + ')' : ' z komentarza') + ': „' + frag + '”', source: source || '' };
    }
    return null;
  }

  /**
   * Komentarze zamówienia: [{ text, source }] (najpierw notatka wewnętrzna — obsługa wie najlepiej, potem komentarz klienta) → pierwsza informacja albo null.
   */
  function detect(list) {
    for (const x of Array.isArray(list) ? list : [list]) {
      const r = x && typeof x === 'object' ? detectOne(x.text, x.source) : detectOne(x, '');
      if (r) return r;
    }
    return null;
  }

  const api = { detect, detectOne };
  globalThis.OSA_PAYMENT_NOTE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

export const PN = globalThis.OSA_PAYMENT_NOTE;
