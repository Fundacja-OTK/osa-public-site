



const el = (tag, attrs, ...kids) => {
  const e = document.createElement(tag);
  for (const k in attrs || {}) if (attrs[k] != null) { if (k === 'class') e.className = attrs[k]; else e.setAttribute(k, attrs[k]); }
  for (const c of kids) if (c != null && c !== false) e.append(c);
  return e;
};

export const SAFE_TITLE = 'Zapis chwilowo wyłączony: Selly zmieniło ten formularz.';
export const SAFE_TIP = 'Zapis z panelu jest wstrzymany, dopóki panel nie sprawdzi formularza ponownie. Przyciski zapisu są wyłączone.';

 
export function safeBanner(state, href) {
  if (!state) return null;
  return el('div', { class: 'card nat-safe', id: 'natSafe', role: 'status', 'aria-live': 'polite', title: SAFE_TIP },
    el('p', null, el('strong', null, SAFE_TITLE), ' Możesz zrobić to w ',
      el('a', { href: href || '#', target: '_blank', rel: 'noopener noreferrer', title: 'Otwiera ten sam rekord w panelu Selly, w nowej karcie' }, 'Selly ↗'),
      '. Panel sprawdza formularz ponownie automatycznie.'),
    state.reason || state.guard ? el('details', { class: 'nat-safe-tech' }, el('summary', { class: 'muted', title: 'Szczegóły dla administratora — bez danych osobowych' }, 'Szczegóły techniczne'),
      el('p', { class: 'muted' }, [state.reason, state.guard ? '(' + state.guard + ')' : ''].filter(Boolean).join(' '))) : null);
}





export function safeModeState(x) {
  if (!x || typeof x !== 'object') return null;
  const d = x.ok === true && x.data && typeof x.data === 'object' ? x.data : x;
  if (d.paused && typeof d.paused === 'object') return { reason: String(d.paused.reason || ''), guard: String(d.paused.guard || '') };
  if (x.ok === false && x.code === 'form_drift') return { reason: String(x.error || ''), guard: String(x.guard || '') };
  return null;
}

 
export const safeModeTip = (state, fallback) => (state ? 'Zapis chwilowo wyłączony: Selly zmieniło ten formularz. Zrób to w Selly — panel sprawdzi formularz ponownie automatycznie.' : (fallback || null));
//osa:h0e008ac6f441
