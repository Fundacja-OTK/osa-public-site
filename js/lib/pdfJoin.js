// Łączenie kilku plików PDF w jeden (etykiety partii = jeden wydruk), w przeglądarce, bez biblioteki.
// Zasada: z każdego pliku kopiujemy bajt w bajt obiekty osiągalne z jego drzewa stron (strony, zasoby, czcionki,
// strumienie treści), zmieniając tylko numery obiektów w odwołaniach „n g R” (poza napisami i strumieniami).
// Drzewo stron każdego pliku zostaje całe i staje się dzieckiem nowego korzenia → kolejność stron = kolejność plików,
// dziedziczone atrybuty (MediaBox, Resources) działają jak w oryginale.
// Obsługujemy klasyczną tablicę xref (także aktualizacje przyrostowe /Prev). Czego nie umiemy bezpiecznie połączyć —
// plik zaszyfrowany, xref jako strumień / strumienie obiektów (PDF 1.5+ skompresowany), uszkodzony — rzuca PdfJoinError
// z kodem; wywołujący wraca wtedy do archiwum ZIP z osobnymi plikami.

export class PdfJoinError extends Error {
  constructor(code, detail) { super(code + (detail ? ': ' + detail : '')); this.name = 'PdfJoinError'; this.code = code; }
}
const fail = (code, detail) => { throw new PdfJoinError(code, detail); };

/** Opis powodu po polsku (do komunikatu „pobrano ZIP, bo…”). */
export function joinReason(code) {
  return ({
    notpdf: 'jeden z plików nie jest PDF',
    encrypted: 'jeden z plików jest zaszyfrowany',
    unsupported: 'jeden z plików ma format PDF, którego nie łączymy (skompresowana budowa)',
    damaged: 'jeden z plików jest uszkodzony lub nietypowy',
  })[code] || 'nie udało się połączyć plików';
}

// ─── Bajty ↔ tekst 1:1 (latin1), żeby pracować na indeksach bajtów ───
function toBin(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return s;
}
function fromBin(s) {
  const a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 255;
  return a;
}

// ─── Leksykon PDF ───
const isWs = c => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const isDelim = c => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)$/, INT_RE = /^\d+$/;

function lex(s, p, lim) {
  const n = lim == null ? s.length : lim;
  for (;;) {
    while (p < n && isWs(s.charCodeAt(p))) p++;
    if (p >= n) return null;
    if (s.charCodeAt(p) !== 37) break;
    while (p < n && s[p] !== '\n' && s[p] !== '\r') p++;   // komentarz %
  }
  const st = p, c = s[p];
  if (c === '(') {
    let d = 0;
    for (; p < n; p++) {
      const ch = s[p];
      if (ch === '\\') { p++; continue; }
      if (ch === '(') d++;
      else if (ch === ')' && --d === 0) return { t: 'str', start: st, end: p + 1 };
    }
    fail('damaged', 'string');
  }
  if (c === '<') {
    if (s[p + 1] === '<') return { t: '<<', start: st, end: p + 2 };
    const e = s.indexOf('>', p);
    if (e < 0 || e >= n) fail('damaged', 'hex');
    return { t: 'hex', start: st, end: e + 1 };
  }
  if (c === '>') { if (s[p + 1] === '>') return { t: '>>', start: st, end: p + 2 }; fail('damaged', '>'); }
  if (c === '[' || c === ']' || c === '{' || c === '}') return { t: c, start: st, end: p + 1 };
  if (c === ')') fail('damaged', ')');
  if (c === '/') {
    p++;
    while (p < n && !isWs(s.charCodeAt(p)) && !isDelim(s.charCodeAt(p))) p++;
    return { t: 'name', v: s.slice(st + 1, p), start: st, end: p };
  }
  while (p < n && !isWs(s.charCodeAt(p)) && !isDelim(s.charCodeAt(p))) p++;
  const v = s.slice(st, p);
  return NUM_RE.test(v) ? { t: 'num', v: Number(v), int: INT_RE.test(v), start: st, end: p } : { t: 'kw', v, start: st, end: p };
}

/** Czytnik z podglądem (leniwie — nie zagląda za słowo „stream” w dane binarne). */
function reader(s, pos, lim) {
  const buf = [];
  let p = pos;
  return {
    peek(i = 0) {
      while (buf.length <= i) { const t = lex(s, p, lim); if (!t) return null; buf.push(t); p = t.end; }
      return buf[i];
    },
    take() { const t = this.peek(); if (!t) fail('damaged', 'eof'); buf.shift(); return t; },
  };
}

const isKw = (t, v) => !!t && t.t === 'kw' && t.v === v;
const isInt = t => !!t && t.t === 'num' && t.int;

/** Wartość PDF: liczba, {name}, {dict}, tablica, {ref}, {str}, null/true/false. refs ← numery odwołań. */
function value(r, refs, depth) {
  if (depth > 100) fail('damaged', 'depth');
  const t = r.take();
  if (t.t === 'num') {
    if (t.int && isInt(r.peek(0)) && isKw(r.peek(1), 'R')) {
      const g = r.take(); r.take();
      if (refs) refs.push(t.v);
      return { ref: t.v, gen: g.v };
    }
    return t.v;
  }
  if (t.t === '<<') {
    const d = Object.create(null);
    for (;;) {
      const k = r.take();
      if (k.t === '>>') return { dict: d };
      if (k.t !== 'name') fail('damaged', 'dict key');
      d[k.v] = value(r, refs, depth + 1);
    }
  }
  if (t.t === '[') {
    const a = [];
    for (;;) {
      const k = r.peek();
      if (!k) fail('damaged', 'array');
      if (k.t === ']') { r.take(); return a; }
      a.push(value(r, refs, depth + 1));
    }
  }
  if (t.t === 'name') return { name: t.v };
  if (t.t === 'str' || t.t === 'hex') return { str: true };
  if (isKw(t, 'null')) return null;
  if (isKw(t, 'true')) return true;
  if (isKw(t, 'false')) return false;
  return fail('damaged', 'token ' + t.t);
}

const nameOf = v => (v && typeof v === 'object' && 'name' in v ? v.name : null);

// ─── Dokument: xref, trailer, obiekty ───
function openDoc(u8) {
  const s = toBin(u8);
  const hdr = s.indexOf('%PDF-');
  if (hdr < 0 || hdr > 1024) fail('notpdf');
  const vm = /^%PDF-(\d)\.(\d)/.exec(s.slice(hdr, hdr + 10));
  const version = vm ? Number(vm[1]) * 10 + Number(vm[2]) : 14;
  const sx = s.lastIndexOf('startxref');
  if (sx < 0) fail('damaged', 'startxref');
  const so = lex(s, sx + 9);
  if (!isInt(so)) fail('damaged', 'startxref');
  let shift = 0;
  if (!isKw(lex(s, so.v), 'xref')) {
    if (hdr > 0 && isKw(lex(s, so.v + hdr), 'xref')) shift = hdr;
    else {
      const r = reader(s, so.v);
      if (isInt(r.peek(0)) && isInt(r.peek(1)) && isKw(r.peek(2), 'obj')) fail('unsupported', 'xref stream');
      fail('damaged', 'xref');
    }
  }
  const xref = new Map();
  let trailer = null, pos = so.v + shift;
  const seen = new Set();
  while (pos != null) {
    if (seen.has(pos) || seen.size > 64) fail('damaged', 'xref loop');
    seen.add(pos);
    const r = reader(s, pos);
    if (!isKw(r.take(), 'xref')) fail('damaged', 'xref');
    let tr = null;
    for (;;) {
      const t = r.peek();
      if (isKw(t, 'trailer')) { r.take(); tr = value(r, null, 0); break; }
      const a = r.take(), b = r.take();
      if (!isInt(a) || !isInt(b) || b.v > 1e6) fail('damaged', 'xref section');
      for (let i = 0; i < b.v; i++) {
        const o = r.take(), g = r.take(), f = r.take();
        if (!isInt(o) || !isInt(g) || !(isKw(f, 'n') || isKw(f, 'f'))) fail('damaged', 'xref entry');
        const num = a.v + i;
        if (!xref.has(num)) xref.set(num, f.v === 'n' ? o.v + shift : null);   // nowsza sekcja wygrywa
      }
    }
    if (!tr || !tr.dict) fail('damaged', 'trailer');
    if (tr.dict.Encrypt != null) fail('encrypted');
    if (tr.dict.XRefStm != null) fail('unsupported', 'XRefStm');
    if (!trailer) trailer = tr.dict;
    pos = isFinite(tr.dict.Prev) && typeof tr.dict.Prev === 'number' ? tr.dict.Prev + shift : null;
  }
  return { s, xref, trailer, version, cache: new Map() };
}

function readObj(doc, num, depth = 0) {
  if (doc.cache.has(num)) return doc.cache.get(num);
  const off = doc.xref.get(num);
  if (off == null) { doc.cache.set(num, null); return null; }
  const s = doc.s;
  const r = reader(s, off);
  const a = r.take(), b = r.take(), c = r.take();
  if (!isInt(a) || a.v !== num || !isInt(b) || !isKw(c, 'obj')) fail('damaged', 'obj ' + num);
  const refs = [];
  const val = value(r, refs, 0);
  const t = r.take();
  const o = { num, val, refs, body: s.slice(c.end, t.start), stream: '' };
  if (isKw(t, 'stream')) {
    if (!val || !val.dict) fail('damaged', 'stream dict');
    let p = t.end;
    if (s[p] === '\r') p++;
    if (s[p] === '\n') p++;
    let len = val.dict.Length;
    if (len && typeof len === 'object' && len.ref != null) {
      if (depth > 2) fail('damaged', 'length');
      const lo = readObj(doc, len.ref, depth + 1);
      len = lo ? lo.val : null;
    }
    let e = -1;
    if (typeof len === 'number' && len >= 0 && p + len <= s.length) {
      const m = /^[\0\t\n\f\r ]*endstream/.exec(s.slice(p + len, p + len + 64));
      if (m) e = p + len + m[0].length - 9;
    }
    if (e < 0) e = s.indexOf('endstream', p);   // zła /Length — jak czytniki: szukamy końca
    if (e < 0) fail('damaged', 'endstream');
    o.stream = s.slice(t.start, e + 9);
    if (!isKw(lex(s, e + 9), 'endobj')) fail('damaged', 'endobj');
  } else if (!isKw(t, 'endobj')) fail('damaged', 'endobj');
  const type = val && val.dict ? nameOf(val.dict.Type) : null;
  if (type === 'ObjStm' || type === 'XRef') fail('unsupported', type);
  doc.cache.set(num, o);
  return o;
}

function resolve(doc, v) {
  if (v && typeof v === 'object' && v.ref != null) { const o = readObj(doc, v.ref); return o ? o.val : null; }
  return v;
}

/** Przepisuje odwołania „n g R” w treści słownika (poza napisami / komentarzami); map(n) → nowy numer albo null. */
function rewriteRefs(body, map) {
  const out = [];
  const toks = [];
  for (let p = 0, t; (t = lex(body, p)); p = t.end) toks.push(t);
  let last = 0;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (isInt(t) && isInt(toks[i + 1]) && isKw(toks[i + 2], 'R')) {
      const nn = map(t.v);
      out.push(body.slice(last, t.start), nn == null ? 'null' : nn + ' 0 R');
      last = toks[i + 2].end;
      i += 2;
    }
  }
  out.push(body.slice(last));
  return out.join('');
}

const trimWs = x => x.replace(/^[\0\t\n\f\r ]+|[\0\t\n\f\r ]+$/g, '');

/**
 * files: tablica Uint8Array (kolejne PDF-y). Zwraca Uint8Array jednego PDF ze wszystkimi stronami w tej kolejności.
 * Rzuca PdfJoinError (code: notpdf | encrypted | unsupported | damaged), gdy któregoś pliku nie łączymy bezpiecznie.
 */
export function joinPdfs(files) {
  try {
    return joinInner(files);
  } catch (e) {
    if (e instanceof PdfJoinError) throw e;
    throw new PdfJoinError('damaged', 'parse');
  }
}

function joinInner(files) {
  if (!Array.isArray(files) || !files.length) fail('damaged', 'empty');
  let next = 1, version = 14;
  const parts = [];   // { doc, order: [old nums], map: Map(old → new), rootOld }
  let total = 0;
  for (const f of files) {
    const doc = openDoc(f instanceof Uint8Array ? f : new Uint8Array(f));
    version = Math.max(version, doc.version);
    const cat = resolve(doc, doc.trailer.Root);
    if (!cat || !cat.dict || !doc.trailer.Root || doc.trailer.Root.ref == null) fail('damaged', 'catalog');
    const pref = cat.dict.Pages;
    if (!pref || pref.ref == null) fail('damaged', 'pages');
    const root = readObj(doc, pref.ref);
    if (!root || !root.val || !root.val.dict || nameOf(root.val.dict.Type) !== 'Pages' || root.val.dict.Parent != null) fail('damaged', 'pages root');
    const count = resolve(doc, root.val.dict.Count);
    if (typeof count !== 'number' || !(count >= 1) || count !== Math.floor(count)) fail('damaged', 'count');
    total += count;
    // obiekty osiągalne z drzewa stron (bez katalogu, /Info, słownika linearyzacji, starych xref)
    const order = [], seen = new Set([pref.ref]), queue = [pref.ref];
    while (queue.length) {
      const n = queue.shift(), o = readObj(doc, n);
      if (!o) continue;
      order.push(n);
      for (const k of o.refs) if (!seen.has(k)) { seen.add(k); queue.push(k); }
      if (order.length > 200000) fail('damaged', 'size');
    }
    const map = new Map();
    for (const n of order) map.set(n, next++);
    parts.push({ doc, order, map, rootOld: pref.ref });
  }
  const pagesNum = next++, catNum = next++;
  const offs = [];
  const ver = version >= 20 ? '2.0' : '1.' + Math.min(Math.max(version - 10, 4), 7);
  const out = ['%PDF-' + ver + '\n%\xE2\xE3\xCF\xD3\n'];
  let len = out[0].length;
  const push = x => { out.push(x); len += x.length; };
  for (const pt of parts) {
    const mapFn = n => (pt.map.has(n) ? pt.map.get(n) : null);
    for (const n of pt.order) {
      const o = readObj(pt.doc, n);
      let body = trimWs(rewriteRefs(o.body, mapFn));
      if (n === pt.rootOld) {
        const i = body.indexOf('<<');
        body = body.slice(0, i + 2) + ' /Parent ' + pagesNum + ' 0 R' + body.slice(i + 2);
      }
      offs[pt.map.get(n)] = len;
      push(pt.map.get(n) + ' 0 obj\n' + body + (o.stream ? '\n' + o.stream : '') + '\nendobj\n');
    }
  }
  offs[pagesNum] = len;
  push(pagesNum + ' 0 obj\n<< /Type /Pages /Kids [' + parts.map(pt => pt.map.get(pt.rootOld) + ' 0 R').join(' ') + '] /Count ' + total + ' >>\nendobj\n');
  offs[catNum] = len;
  push(catNum + ' 0 obj\n<< /Type /Catalog /Pages ' + pagesNum + ' 0 R >>\nendobj\n');
  const xrefAt = len;
  const rows = ['xref\n0 ' + next + '\n0000000000 65535 f\r\n'];
  for (let i = 1; i < next; i++) rows.push(String(offs[i]).padStart(10, '0') + ' 00000 n\r\n');
  push(rows.join(''));
  push('trailer\n<< /Size ' + next + ' /Root ' + catNum + ' 0 R >>\nstartxref\n' + xrefAt + '\n%%EOF\n');
  return fromBin(out.join(''));
}

/** Liczba stron w PDF (do testów i kontroli wyniku); rzuca PdfJoinError jak joinPdfs. */
export function pdfPageCount(u8) {
  try {
    const doc = openDoc(u8);
    const cat = resolve(doc, doc.trailer.Root);
    const root = cat && cat.dict ? resolve(doc, cat.dict.Pages) : null;
    const c = root && root.dict ? resolve(doc, root.dict.Count) : null;
    if (typeof c !== 'number') fail('damaged', 'count');
    return c;
  } catch (e) {
    if (e instanceof PdfJoinError) throw e;
    throw new PdfJoinError('damaged', 'parse');
  }
}
