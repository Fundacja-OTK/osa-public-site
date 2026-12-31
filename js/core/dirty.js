







import { addLeaveGuard } from './router.js?v=h33e912fb8931';

const isOn = v => v === true || v === 1 || v === '1' || v === 'true' || v === 'on';
const isEmpty = v => v == null || (typeof v === 'string' && v.trim() === '');

 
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
      if (m && !/<\/?p[\s>]/i.test(m[1])) s = m[1].trim();
      return s;
    }
    case 'select': return isEmpty(v) ? '' : String(v).trim();
    default: return isEmpty(v) ? '' : String(v).replace(/\r\n?/g, '\n').trim();
  }
}

 
export function sameValue(kind, a, b) { return normValue(kind, a) === normValue(kind, b); }













export function dirtyTracker(onChange) {
  const items = new Map();
  const isCh = e => !sameValue(e.kind, e.read(), e.base);
  const t = {
    add(key, o) { items.set(key, { read: o.read, write: o.write, kind: o.kind || 'text', label: o.label || key, base: o.read() }); return t; },
    remove(key) { items.delete(key); return t; },
    clear() { items.clear(); return t; },
    has: key => items.has(key),
 
    changed: () => [...items].filter(([, e]) => isCh(e)).map(([k]) => k),
    labels: () => [...items.values()].filter(isCh).map(e => e.label),
    count: () => t.changed().length,
    isDirty: () => [...items.values()].some(isCh),
    isChanged: key => { const e = items.get(key); return !!e && isCh(e); },
 
    values() { const o = {}; for (const [k, e] of items) if (isCh(e)) o[k] = e.read(); return o; },
 
    base: key => (items.has(key) ? items.get(key).base : undefined),
 
    rebase(keys) { for (const [k, e] of items) if (!keys || keys.includes(k)) e.base = e.read(); t.notify(); return t; },
 
    reset() { for (const e of items.values()) if (e.write && isCh(e)) e.write(e.base); t.notify(); return t; },
    notify() { if (onChange) onChange(t); },
  };
  return t;
}





export function showWhenDirty(node, cond, focusBack) {
  if (!node) return;
  const show = !!cond;
  if (!show && !node.hidden && node.contains(document.activeElement)) { if (focusBack && focusBack.focus) focusBack.focus(); else document.activeElement.blur(); }
  node.hidden = !show;
  node.setAttribute('data-dirty', show ? '1' : '0');
}

const held = new Map();
 
export function formsDirty(box) {
  for (const h of held.keys()) if (!h.isConnected) held.delete(h);
  const off = h => { for (let n = h.closest('[hidden]'); n; n = n.parentElement && n.parentElement.closest('[hidden]')) if (n.getAttribute('role') !== 'tabpanel') return true; return false; };
  return [...held].some(([h, dirty]) => (box ? box.contains(h) : !off(h)) && dirty());
}
 
export function guardForm(host, isDirty) {
  if (!guardForm.on) {
    guardForm.on = true;
    addLeaveGuard(() => (formsDirty() ? 'Masz niezapisane zmiany w formularzu. Opuścić bez zapisywania?' : null));
  }
  held.set(host, isDirty);
}
//osa:h41ed22072945
