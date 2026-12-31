










(() => {
  const L = '\\p{L}';
  const PAY = '(?:płatno\\p{L}*|platno\\p{L}*|zapłat\\p{L}*|zaplat\\p{L}*|zapłac\\p{L}*|zaplac\\p{L}*|opłac\\p{L}*|oplac\\p{L}*|przelew\\p{L}*|przelej\\p{L}*|wpłat\\p{L}*|wplat\\p{L}*|uregul\\p{L}*|należno\\p{L}*|faktur\\p{L}*|fv)';
  const MONTH = '(?:stycz\\p{L}*|lut\\p{L}*|mar[cz]\\p{L}*|kwie\\p{L}*|maj\\p{L}*|czerw\\p{L}*|lip\\p{L}*|sierp\\p{L}*|wrze[sś]\\p{L}*|pa[zź]dziern\\p{L}*|listopad\\p{L}*|grud\\p{L}*)';
  const WHEN = '(?:\\d{1,2}\\s*' + MONTH + '(?:\\s+\\d{4})?|\\d{1,2}[./-]\\d{1,2}(?:[./-]\\d{2,4})?|' + MONTH + '(?:\\s+\\d{4})?|nowym\\s+roku|nowy\\s+rok|świętach|swietach|świętami|swietami|święta|swieta|feri\\p{L}*'
    + '|wypłac\\p{L}*|wyplac\\p{L}*|pensj\\p{L}*|dotacji|otrzymaniu\\s+\\p{L}+|(?:ciągu\\s+|ciagu\\s+)?\\d{1,3}\\s+(?:dni|dniach|tygodni\\p{L}*))';
  const PREP = '((?:najpó[źz]niej\\s+|najpo[źz]niej\\s+)?(?:po|od|w|we|do|przed|na))';
  const B = '(?<!' + L + ')', E = '(?!' + L + ')', S = '[^.!?;\\n]';

  const RULES = [
    [new RegExp(B + PAY + E + S + '{0,60}?' + B + PREP + '\\s+(' + WHEN + ')' + E, 'iu'), m => m[1].toLowerCase() + ' ' + m[2]],
    [new RegExp(B + PREP + '\\s+(' + WHEN + ')' + E + S + '{0,40}?' + B + PAY + E, 'iu'), m => m[1].toLowerCase() + ' ' + m[2]],
    [new RegExp(B + 'termin\\p{L}*\\s+(?:płatno|platno)\\p{L}*[^.!?;\\n\\d]{0,15}(\\d{1,3})\\s*(?:dni|dn\\.)', 'iu'), m => 'termin ' + m[1] + ' dni'],
    [new RegExp(B + '(?:płatno|platno|zapłat|zaplat)\\p{L}*\\s+odroczon\\p{L}*|' + B + 'odroczon\\p{L}*\\s+(?:płatno|platno|termin)\\p{L}*', 'iu'), () => 'płatność odroczona'],
    [new RegExp(B + '(?:przelew|płatno|platno)\\p{L}*\\s+(\\d{1,3})\\s*(?:dni|dniowy)', 'iu'), m => 'termin ' + m[1] + ' dni'],
  ];
  const MAX_LABEL = 32, MAX_TIP = 160, MAX_TEXT = 2000;

  const plain = s => String(s == null ? '' : s).slice(0, MAX_TEXT * 2).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').slice(0, MAX_TEXT)
    .replace(/[^\S\n]+/g, ' ').replace(/ *\n\s*/g, '\n').trim();
  const oneLine = s => String(s).replace(/\s+/g, ' ').trim();

 
  function around(text, at, len) {
    const from = Math.max(0, at - 40), to = Math.min(text.length, at + len + 60);
    return (from > 0 ? '…' : '') + oneLine(text.slice(from, to)) + (to < text.length ? '…' : '');
  }




  function detectOne(text, source) {
    const t = plain(text);
    if (!t) return null;
    for (const [re, label] of RULES) {
      const m = re.exec(t);
      if (!m) continue;
      let l = oneLine(label(m)).replace(/\s+\d{4}$/, '');
      if (l.length > MAX_LABEL) l = l.slice(0, MAX_LABEL - 1) + '…';
      const frag = around(t, m.index, m[0].length).slice(0, MAX_TIP);
      return { label: l, tip: 'Termin płatności z komentarza' + (source ? ' (' + source + ')' : '') + ' — wykryty automatycznie, sprawdź treść: „' + frag + '”', source: source || '' };
    }
    return null;
  }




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
//osa:h50b876f9036e
