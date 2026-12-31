





 
export const GOTO = { h: 'pulpit', z: 'zamowienia', s: 'speedmail', e: 'przesylki', p: 'produkty', m: 'magazyny', k: 'klienci', w: 'wplaty', r: 'raporty', l: 'licencje' };
 
const MOD_OK = new Set(['k', 's']);
const SEQ_MS = 1500;

export function isTyping(t) {
  if (!t) return false;
  const tag = String(t.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return !/^(checkbox|radio|button|submit|reset|file|range|color|image)$/i.test(t.type || 'text');
  return !!t.isContentEditable;
}

const normKey = k => (k === ' ' ? 'space' : String(k || '').toLowerCase());






export function createRegistry(opts) {
  const o = opts || {};
  const now = o.now || (() => Date.now());
  const scopes = new Map();
  const layers = new Map();
  let screen = '';
  let pending = null;

  const on = e => !e.when || e.when();
  const norm = entries => entries.map(e => ({ ...e, keys: e.keys.map(k => k.toLowerCase()) }));
  const active = () => [...layers.values()].flatMap(l => l.entries).concat(scopes.get(screen) || [], scopes.get('global') || []).filter(on);
  const find = key => active().find(e => e.keys.includes(key));

  return {
 
    scope(id, entries) { scopes.set(id, norm(entries)); if (o.onChange) o.onChange(); },


    layer(id, title, entries) { if (entries && entries.length) layers.set(id, { title, entries: norm(entries) }); else layers.delete(id); if (o.onChange) o.onChange(); },
 
    layerList: () => [...layers.values()].map(l => ({ title: l.title, entries: l.entries.filter(on).map(e => ({ label: e.label, desc: e.desc, keys: e.keys })) })).filter(l => l.entries.length),
    setScreen(id) { const s = id || ''; if (s !== screen) pending = null; screen = s;
      if (o.onChange) o.onChange(); },
 
    tips: () => active().filter(e => e.tip).map(e => ({ tip: e.tip, label: e.label })),
    screen: () => screen,
    list(id) { return (scopes.get(id) || []).filter(on).map(e => ({ label: e.label, desc: e.desc, keys: e.keys })); },
 
    handle(e) {
      if (e.defaultPrevented || e.isComposing) return false;
      const key = normKey(e.key), mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey && !e.shiftKey && MOD_OK.has(key)) {
        if (key !== 'k' && o.blocked && o.blocked()) return false;

        for (const en of active()) if (en.keys.includes('ctrl+' + key) && en.run(e) !== false) { e.preventDefault(); return true; }
        return false;
      }
      if (mod || e.altKey) return false;
      if (o.blocked && o.blocked()) return false;
      if (isTyping(e.target)) { pending = null; return false; }
      if (key === 'shift' || key === 'control' || key === 'alt' || key === 'meta') return false;
      if (pending && now() - pending.t <= SEQ_MS) {
        const en = find(pending.k + ' ' + key);
        pending = null;
        if (en && en.run(e) !== false) { e.preventDefault(); return true; }
        return false;
      }
      pending = null;
      if (active().some(x => x.keys.some(k => k.startsWith(key + ' ')))) { pending = { k: key, t: now() }; return false; }

      const full = e.shiftKey && key.startsWith('arrow') ? 'shift+' + key : key;
      for (const en of active()) if (en.keys.includes(full) && en.run(e) !== false) { e.preventDefault(); return true; }
      return false;
    },
  };
}





const KBD = 'data-kbd', KBD_ON = 'data-kbd-on';
 
export function keyTipText(title, label, prev) {
  let t = String(title || '');
  if (prev && prev !== label && t.endsWith(' (' + prev + ')')) t = t.slice(0, -(prev.length + 3));
  else if (prev && prev !== label && t === 'Skrót: ' + prev) t = '';
  if (!label) return t;
  if (t.includes('(' + label + ')') || t.includes('(skrót:') || t === 'Skrót: ' + label) return t;
  return t ? t + ' (' + label + ')' : 'Skrót: ' + label;
}
const tipsOff = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
function paintKeyTip(node) {
  const label = node.getAttribute(KBD) || '', prev = node.getAttribute(KBD_ON) || '';
  const t = node.getAttribute('title') || '', next = keyTipText(t, label, prev);
  if (next !== t) node.setAttribute('title', next);
  if (prev !== label) node.setAttribute(KBD_ON, label);
}
 
export function addKeyTip(node, label) {
  if (!node || !label || !node.setAttribute) return node;
  node.setAttribute(KBD, label);
  if (!tipsOff()) paintKeyTip(node);
  return node;
}
const tipNodes = (doc, tip) => {
  try {
    if (typeof tip === 'function') return [].concat(tip() || []).filter(Boolean);
    if (typeof tip === 'string') return [...doc.querySelectorAll(tip)];
    return tip && tip.nodeType === 1 ? [tip] : [];
  } catch (e) { return []; }
};
 
export function syncKeyTips(reg, doc) {
  const d = doc || document;
  if (tipsOff()) return;
  for (const x of (reg || shortcuts).tips()) for (const n of tipNodes(d, x.tip)) if (n.getAttribute(KBD) !== x.label) n.setAttribute(KBD, x.label);
  for (const n of d.querySelectorAll('[' + KBD + ']')) paintKeyTip(n);
}
let tipTimer = 0, tipDoc = null;
const scheduleTips = () => { if (!tipDoc || tipTimer) return; tipTimer = setTimeout(() => { tipTimer = 0; syncKeyTips(shortcuts, tipDoc); }, 0); };
 
export function installKeyTips(doc) {
  const d = doc || document;
  if (tipDoc || tipsOff() || typeof MutationObserver !== 'function') return;
  tipDoc = d;
  new MutationObserver(muts => {

    if (muts.some(m => m.type === 'childList' ? m.addedNodes.length : m.target.hasAttribute && m.target.hasAttribute(KBD))) scheduleTips();
  }).observe(d.body || d.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });
  scheduleTips();
}




const pathOf = h => String(h || '').replace(/^#/, '').split('?')[0];
let listCtx = [];
 
export function rememberRecords(hrefs) { const l = [...new Set((hrefs || []).filter(Boolean))]; if (l.length) listCtx = l; }
 
export function neighborRecord(hash, delta) {
  const i = listCtx.findIndex(h => pathOf(h) === pathOf(hash));
  return i < 0 ? '' : (listCtx[i + delta] || '');
}


 
export const isSaveButton = (text, id, flagged) => !!flagged || /^(zapisz|zatwierdź)/i.test(String(text || '').trim()) || /Save/.test(String(id || ''));




export function pickSave(cands, focused) {
  const inScope = cands.filter(c => c.scope && focused && c.scope.contains(focused));
  if (inScope.length) return inScope[inScope.length - 1].node;
  return cands.length === 1 ? cands[0].node : null;
}
 
export function saveCurrent(doc) {
  const d = doc || document;
  const vis = n => !n.disabled && n.offsetParent !== null && !n.closest('[hidden]');
  const modal = [...d.querySelectorAll('[aria-modal="true"]')].filter(n => n.offsetParent !== null).pop();
  const root = modal || d.querySelector('main.content') || d.body;
  const cands = [...root.querySelectorAll('button.primary:not(.danger), button[type=submit]:not(.danger), [data-save-key]')]
    .filter(n => vis(n) && isSaveButton(n.textContent, n.id, n.hasAttribute('data-save-key')))
    .map(node => ({ node, scope: node.closest('form, section, .card, [role=dialog], [role=alertdialog]') }));
  const b = pickSave(cands, d.activeElement);
  if (!b) return false;
  b.click();
  return true;
}

export const shortcuts = createRegistry({ blocked: () => typeof document !== 'undefined' && !!document.querySelector('.pal-overlay'), onChange: () => scheduleTips() });
export function installShortcuts(doc) {
  const d = doc || document;
  d.addEventListener('keydown', e => shortcuts.handle(e));

  d.addEventListener('pointerdown', e => clearRowsOutside(e.target), true);
  installKeyTips(d);
}





const byId = id => (id && typeof id !== 'string' ? id : id ? document.getElementById(id) : null);
const shown = n => !!n && !n.disabled && n.offsetParent !== null;
const HL = 'kb-hl';

const hlMem = new Map();
const hlOff = new Set();
const rowsOf = tableId => { const t = document.getElementById(tableId); return t && t.offsetParent !== null ? [...t.querySelectorAll('tbody tr[data-id]')] : []; };
const mark = (tableId, row, scroll) => {
  for (const r of document.querySelectorAll('#' + tableId + ' tbody tr.' + HL)) if (r !== row) r.classList.remove(HL);
  row.classList.add(HL); hlMem.set(tableId, row.dataset.id); hlOff.delete(tableId);
  if (scroll) row.scrollIntoView({ block: 'nearest' });
};
 
export function moveRow(tableId, delta) {
  const rows = rowsOf(tableId);
  if (!rows.length) return false;
  const cur = rows.findIndex(r => r.classList.contains(HL));
  if (cur < 0 && hlMem.has(tableId)) { const m = rows.findIndex(r => r.dataset.id === hlMem.get(tableId)); if (m >= 0) { mark(tableId, rows[m], true); return true; } }
  const i = Math.min(rows.length - 1, Math.max(0, cur < 0 ? (delta > 0 ? 0 : rows.length - 1) : cur + delta));
  mark(tableId, rows[i], true);
  return true;
}
 
export function noteRow(tableId, id) { if (id != null) { hlMem.set(tableId, String(id)); hlOff.delete(tableId); } }
 
export function clearRow(tableId) {
  const t = document.getElementById(tableId); if (!t) return false;
  const rows = [...t.querySelectorAll('tbody tr.' + HL)];
  for (const r of rows) r.classList.remove(HL);
  hlOff.add(tableId);
  return rows.length > 0;
}
 
export function clearRowsOutside(target) {
  if (typeof document === 'undefined') return;
  for (const r of document.querySelectorAll('tr.' + HL)) {
    const t = r.closest('table');
    if (t && t.id && !(target && target.nodeType === 1 && t.contains(target))) clearRow(t.id);
  }
}
 
export function restoreRow(tableId) {
  const id = hlMem.get(tableId); if (id == null || hlOff.has(tableId)) return false;
  const row = rowsOf(tableId).find(r => r.dataset.id === id); if (!row) return false;
  mark(tableId, row, false);
  return true;
}
const hlRow = tableId => { const r = document.querySelector('#' + tableId + ' tbody tr.' + HL); return r && r.offsetParent !== null ? r : null; };
const popupOpen = () => [...document.querySelectorAll('.menu-pop:not([hidden]), .ms-pop:not([hidden]), [aria-modal="true"]')].some(n => n.getClientRects().length > 0 && !n.closest('details:not([open])'));
const checkOf = r => r && r.querySelector('td input[type=checkbox]:not(:disabled)');
const wired = new WeakSet();

const autoIds = new Map(), ownIds = new Map();







export function registerListKeys(ids) {
  (ids.auto ? autoIds : ownIds).set(ids.screen, ids);
  return applyListKeys({ ...(autoIds.get(ids.screen) || {}), ...(ownIds.get(ids.screen) || {}), auto: undefined });
}
function applyListKeys(ids) {
  const target = x => (x.sel ? [...document.querySelectorAll(x.sel)].find(shown) : byId(x.id));
  const click = id => () => { const n = byId(id); if (!shown(n)) return false; n.click(); return true; };
  const entries = [];
  const tipOf = id => (!id ? null : typeof id === 'string' ? () => byId(id) : id);
  const add = (keys, label, desc, run, tip) => entries.push({ keys, label, desc, run, tip: tip || null });

  for (const x of ids.extra || []) {
    if (x.run) { add(x.keys, x.label, x.desc, x.run, x.id ? tipOf(x.id) : x.sel ? () => document.querySelector(x.sel) : null); continue; }
    add(x.keys, x.label, x.desc, () => { const n = target(x); if (!shown(n)) return false; if (x.focus) n.focus(); else { n.focus({ preventScroll: true }); n.click(); } return true; },
      x.id ? tipOf(x.id) : x.sel ? () => document.querySelector(x.sel) : null);
  }
  if (ids.filters) add(['f'], 'F', 'Pokaż lub ukryj panel filtrów', click(ids.filters), tipOf(ids.filters));
  if (ids.export) add(['e'], 'E', 'Otwórz menu eksportu', click(ids.export), tipOf(ids.export));
  if (ids.cols) add(['c'], 'C', 'Otwórz menu kolumn', click(ids.cols), tipOf(ids.cols));
  if (ids.search) {
    add(['/'], '/', 'Przejdź do pola wyszukiwania (↓ w polu = do wyników; Esc w pustym polu = z powrotem do listy)', () => { const n = byId(ids.search); if (!shown(n)) return false; n.focus(); if (n.select) n.select(); return true; }, tipOf(ids.search));
    const sn = byId(ids.search);

    if (sn && !wired.has(sn)) {
      wired.add(sn);
      sn.addEventListener('keydown', ev => {
        if (ev.defaultPrevented || ev.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey) return;
        if (ev.key === 'ArrowDown') {
          for (const r of document.querySelectorAll('#' + ids.table + ' tbody tr.' + HL)) r.classList.remove(HL);
          hlMem.delete(ids.table);
          if (moveRow(ids.table, 1)) { ev.preventDefault(); sn.blur(); }
        } else if (ev.key === 'Escape' && !sn.value) { ev.preventDefault(); sn.blur(); }
      });
    }
  }
  if (ids.refresh) add(['r'], 'R', 'Odśwież listę', click(ids.refresh), tipOf(ids.refresh));
  if (ids.add) add(['n'], 'N', 'Nowy: ' + (ids.addLabel || 'dodaj pozycję'), click(ids.add), tipOf(ids.add));
  add(['arrowdown', 'j'], '↓ / J', 'Następny wiersz listy', () => moveRow(ids.table, 1));
  add(['arrowup', 'k'], '↑ / K', 'Poprzedni wiersz listy', () => moveRow(ids.table, -1));
  add(['enter'], 'Enter', 'Otwórz podświetlony wiersz', e => {
    const r = hlRow(ids.table); if (!r || (e && e.target && /^(BUTTON|A|SUMMARY)$/.test(e.target.tagName))) return false;
    const a = r.querySelector('a[href^="#/"]'); (a || r).click(); return true;
  });
  if (ids.select) {
    add(['x'], 'X', 'Zaznacz lub odznacz podświetlony wiersz', () => { const c = checkOf(hlRow(ids.table)); if (!c) return false; c.click(); return true; });
    const extend = d => () => {
      const on = r => { const c = checkOf(r); if (c && !c.checked) c.click(); };
      if (!rowsOf(ids.table).length) return false;
      const r0 = hlRow(ids.table); if (r0) on(r0);
      moveRow(ids.table, d); on(hlRow(ids.table));
      return true;
    };
    add(['shift+arrowdown'], 'Shift ↓', 'Zaznacz wiersz i następny (zakres w dół)', extend(1));
    add(['shift+arrowup'], 'Shift ↑', 'Zaznacz wiersz i poprzedni (zakres w górę)', extend(-1));
    add(['a'], 'A', 'Przejdź do akcji dla zaznaczonych (pasek u dołu; Tab = kolejna akcja)', () => {
      const bar = ids.bar ? byId(ids.bar) : [...document.querySelectorAll('main.content .lv-bar')].find(shown);
      const b = shown(bar) && [...bar.querySelectorAll('button, a[href]')].find(n => shown(n) && !n.matches('.link, .linkbtn'));
      if (!b) return false; b.focus(); return true;
    });
  }


  if (ids.back) add(['escape', 'backspace'], 'Esc / Backspace', 'Wróć z karty do listy (to samo miejsce, filtry i podświetlony wiersz)', () => {
    if (popupOpen()) return false;
    const n = byId(ids.back); if (!shown(n)) return false; n.click(); return true;
  }, tipOf(ids.back));
  add(['escape'], 'Esc', 'Lista: zdejmij wyróżnienie wiersza (zaznaczenie zostaje; ↓ / J wraca do tego wiersza)', () => {
    if (popupOpen() || !hlRow(ids.table)) return false;
    return clearRow(ids.table);
  });
  shortcuts.scope(ids.screen, entries);
}


export const MAX_CODE = 64;
export const WEDGE_GAP = 50;
export const WEDGE_MIN = 4;

 
export function cleanCode(raw) {
  return String(raw == null ? '' : raw).replace(/[^\w\-/ .]/g, '').trim().slice(0, MAX_CODE).trim();
}



 
export function gtinOk(d) {
  const s = String(d == null ? '' : d);
  if (!/^(\d{8}|\d{12,14})$/.test(s)) return false;
  let sum = 0;
  for (let i = s.length - 2, k = 0; i >= 0; i--, k++) sum += Number(s[i]) * (k % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(s[s.length - 1]);
}

 
const eanQuery = d => { let v = d; while (v.length > 12 && v[0] === '0') v = v.slice(1); return v; };








export function classify(raw) {
  const v = cleanCode(raw);
  const c = v.replace(/\s+/g, '');
  if (!c) return { kind: 'text', value: '' };
  let m = /^#?(\d{1,9})\/(\d{4})$/.exec(c);
  if (m) return { kind: 'order', value: String(Number(m[1])) + '/' + m[2] };
  m = /^#?(\d{1,7})$/.exec(c);
  if (m && Number(m[1]) > 0) return { kind: 'order', value: String(Number(m[1])) };
  if (/^\d+$/.test(c) && gtinOk(c)) return { kind: 'ean', value: eanQuery(c) };
  if (/^1Z[0-9A-Z]{16}$/i.test(c) || /^JJD\d{8,}$/i.test(c) || /^[A-Z]{2}\d{9}[A-Z]{2}$/i.test(c) || /^\d{13,14}[A-Z]$/i.test(c) || /^\d{10,30}$/.test(c))
    return { kind: 'parcel', value: c.toUpperCase() };
  return { kind: 'text', value: v };
}

const NIP_W = [6, 5, 7, 2, 3, 4, 5, 6, 7];
 
export function nipOf(raw) {
  const m = /^(?:PL)?[\s-]*(\d{3})[\s-]?(\d{3})[\s-]?(\d{2})[\s-]?(\d{2})$/i.exec(String(raw == null ? '' : raw).trim());
  if (!m) return '';
  const d = m.slice(1).join('');
  const sum = NIP_W.reduce((x, w, i) => x + w * Number(d[i]), 0) % 11;
  return sum === Number(d[9]) ? d : '';
}







export function classifyPaste(raw) {
  const t = String(raw == null ? '' : raw).trim();
  if (!t || t.length > 120) return { kind: 'text', value: '' };
  if (/^[^\s@]{1,64}@[^\s@]+\.[^\s@.]{2,}$/.test(t)) return { kind: 'email', value: t };
  const base = classify(t), nip = nipOf(t);
  if (nip) return base.kind === 'parcel' ? { kind: 'nip', value: nip, alt: base } : { kind: 'nip', value: nip };
  if (base.kind === 'text') {
    const v = t.replace(/\s+/g, ' ');
    if (/^[A-Za-z]{1,5}[ /-]?\d{1,9}(?:\/\d{1,2})?\/\d{4}(?:[ /-][A-Za-z]{1,5})?$/.test(v) || /^\d{1,9}\/\d{1,2}\/\d{4}$/.test(v))
      return { kind: 'invoice', value: cleanCode(v) };
  }
  return base;
}



export function looksLikeCode(s) {
  const v = String(s == null ? '' : s);
  return /\d/.test(v) && /^[A-Za-z0-9#][\w\-/.#]*$/.test(v);
}







export function wedge(target, onCode, opts) {
  const o = opts || {}, now = o.now || (() => Date.now()), gap = o.gap || WEDGE_GAP, min = o.min || WEDGE_MIN;
  let buf = '', last = -Infinity;
  const h = e => {
    if (!e || e.isComposing) return;
    if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) { buf = ''; return; }
    const t = now(), fast = t - last < gap;
    if (e.key === 'Enter') {
      const code = fast && buf.length >= min && looksLikeCode(buf) ? cleanCode(buf) : '';
      buf = ''; last = -Infinity;
      if (code.length >= min) { if (e.preventDefault) e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); onCode(code); }
      return;
    }
    if (typeof e.key !== 'string' || e.key.length !== 1) return;
    buf = fast ? (buf + e.key).slice(0, MAX_CODE * 2) : e.key;
    last = t;
  };
  target.addEventListener('keydown', h, true);
  return () => target.removeEventListener('keydown', h, true);
}

 
export function scanIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'ico');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3M7 8v8M10 8v8M13 8v8M15.5 8v8M18 8v8');
  p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.8'); p.setAttribute('stroke-linecap', 'round');
  svg.append(p);
  return svg;
}
//osa:h7d66b8be4ab6
