// WYGENEROWANE z shared/htmlSanitize.js przez scripts/sync-parser.sh — nie edytuj ręcznie.

// Czyszczenie HTML opisów produktów (lista dozwolonych znaczników i atrybutów; bez skryptów, ramek, zdarzeń on*, adresów javascript:).
// Źródło: shared/htmlSanitize.js; kopie generuje scripts/sync-parser.sh (panel/backend/HtmlSanitize.gs, panel/worker/src/lib/htmlSanitize.js, panel/app/js/lib/htmlSanitize.js).
// Zasada: wszystko spoza listy znika (treść znaczników zwykłych zostaje, treść script/style/iframe… znika razem ze znacznikiem).

const OK_TAGS = new Set(('p br b strong i em u s strike del ins sub sup small mark ul ol li dl dt dd a img h1 h2 h3 h4 h5 h6 table thead tbody tfoot tr td th caption ' +
  'colgroup col blockquote hr div span pre code figure figcaption center').split(' '));
const VOID = new Set(['br', 'hr', 'img', 'col']);
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'noscript', 'template', 'svg', 'math', 'textarea', 'select',
  'title', 'head', 'form', 'button', 'applet', 'audio', 'video', 'canvas']);
const ATTRS = { a: ['href', 'title', 'target', 'rel'], img: ['src', 'alt', 'title', 'width', 'height'], td: ['colspan', 'rowspan', 'align'], th: ['colspan', 'rowspan', 'align'], col: ['span'], '*': ['style', 'align'] };
const URL_ATTRS = new Set(['href', 'src']);
const SAFE_STYLE = /^[\w\s:;#%.,()'"!-]*$/;

/**
 * Wartość atrybutu tak, jak ją zapisano: gotowe encje (&gt; &amp; &oacute; &#243;) zostają, koduje się tylko goły „&”, cudzysłów i nawiasy ostre.
 * Dzięki temu ponowne czyszczenie niczego nie zmienia (wcześniej &gt; → &amp;gt; → &amp;amp;gt; z każdym zapisem opisu, także & w adresach).
 */
const escAttr = s => String(s).replace(/&(?!(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});)/gi, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function decodeEntities(s) {
  return s.replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10FFFF)))
    .replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(Math.min(Number(d), 0x10FFFF)))
    .replace(/&(colon|tab|newline|lpar|rpar);?/gi, (_, n) => ({ colon: ':', tab: '\t', newline: '\n', lpar: '(', rpar: ')' })[n.toLowerCase()])
    .replace(/&(quot|apos);/gi, (_, n) => (n.toLowerCase() === 'quot' ? '"' : "'"))
    .replace(/&amp;/gi, '&');
}

/** Adres dozwolony: http(s), mailto, tel (tylko href), adresy względne i kotwice. */
function safeUrl(raw, attr) {
  const v = decodeEntities(String(raw)).replace(/[\u0000-\u0020\u007F-\u009F\u200B-\u200F\u2028\u2029\uFEFF]+/g, '');
  if (!v) return null;
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(v);
  if (!m) return String(raw).trim().replace(/[\u0000-\u001F\u007F]/g, '');
  const scheme = m[1].toLowerCase();
  if (scheme === 'http' || scheme === 'https' || (attr === 'href' && (scheme === 'mailto' || scheme === 'tel'))) return String(raw).trim().replace(/[\u0000-\u001F\u007F]/g, '');
  return null;
}

function cleanAttrs(tag, rest) {
  const allowed = new Set([...(ATTRS[tag] || []), ...ATTRS['*']]);
  const out = [];
  let target = '';
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;
  let m;
  while ((m = re.exec(rest))) {
    const name = m[1].toLowerCase();
    if (!allowed.has(name)) continue;
    let val = m[2] == null ? '' : m[2].replace(/^["']|["']$/g, '');
    if (URL_ATTRS.has(name)) { val = safeUrl(val, name); if (val == null) continue; }
    else if (name === 'style') { const d = decodeEntities(val); if (!SAFE_STYLE.test(d) || /url\s*\(|expression|javascript|@import|behavior|-moz-binding/i.test(d)) continue; val = d; }
    else if (name === 'target') { target = /^_blank$/i.test(val) ? '_blank' : ''; if (!target) continue; val = '_blank'; }
    else if (name === 'rel') continue;
    out.push(name + '="' + escAttr(val) + '"');
  }
  if (tag === 'a' && target) out.push('rel="noopener noreferrer"');
  return out.length ? ' ' + out.join(' ') : '';
}

/**
 * Koniec znacznika: pierwszy „>” poza cudzysłowami od pozycji p (albo −1, np. niedomknięty cudzysłów). Wszystko liczone jednym przejściem od końca,
 * więc czas czyszczenia jest liniowy także dla „<a<a<a…” (wyrażenie regularne w tym miejscu miało czas kwadratowy: 40 kB = 6 s). p nie może maleć.
 */
function tagEnds(s) {
  const pos = [], end = [];
  for (let k = 0; k < s.length; k++) { const c = s[k]; if (c === '>' || c === '"' || c === "'") pos.push(k); }
  const last = { '"': -1, "'": -1 };   // najbliższy dalszy cudzysłów tego samego rodzaju (indeks w pos)
  for (let k = pos.length - 1; k >= 0; k--) {
    const c = s[pos[k]];
    if (c === '>') { end[k] = pos[k]; continue; }
    const j = last[c];
    end[k] = j < 0 || j + 1 >= pos.length ? -1 : end[j + 1];
    last[c] = k;
  }
  let at = 0;
  return p => { while (at < pos.length && pos[at] < p) at++; return at < pos.length ? end[at] : -1; };
}

function sanitizeHtml(input) {
  const s = String(input == null ? '' : input), endOf = tagEnds(s), lastGt = s.lastIndexOf('>');
  const name = /(\/?)([a-zA-Z][a-zA-Z0-9:-]*)/y;
  let out = '', i = 0, at;
  while ((at = s.indexOf('<', i)) >= 0) {
    out += s.slice(i, at);
    const next = s[at + 1];
    if (s.startsWith('<!--', at)) {                                  // komentarz (niedomknięty — do końca)
      const e = s.indexOf('-->', at + 4);
      i = e < 0 ? s.length : e + 3;
      continue;
    }
    if ((next === '!' || next === '?') && lastGt > at) { i = s.indexOf('>', at + 2) + 1; continue; }   // <!DOCTYPE>, instrukcje
    name.lastIndex = at + 1;
    const m = name.exec(s), end = m ? endOf(name.lastIndex) : -1;
    if (end < 0) { out += '&lt;'; i = at + 1; continue; }            // goły „<” w tekście
    const rest = s.slice(at + 1 + m[0].length, end), closing = m[1] === '/', tag = m[2].toLowerCase();
    i = end + 1;
    if (DROP_WITH_CONTENT.has(tag)) {
      if (!closing) {                                                // pomiń do znacznika zamykającego (albo do końca)
        const close = new RegExp('</' + tag + '\\s*>', 'ig');
        close.lastIndex = i;
        i = close.exec(s) ? close.lastIndex : s.length;
      }
      continue;
    }
    if (!OK_TAGS.has(tag)) continue;
    if (closing) { if (!VOID.has(tag)) out += '</' + tag + '>'; continue; }
    out += '<' + tag + cleanAttrs(tag, rest) + '>';
  }
  return out + s.slice(i);
}

export { sanitizeHtml, safeUrl };
