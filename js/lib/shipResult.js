



 
export function manualOutcome(x) {
  const d = (x && x.data) || {};
  if (x && x.ok && d.created) return { created: true, tracking: d.tracking || '' };
  const text = (d.notices || []).filter(n => n.kind === 'error').map(n => n.text).join(' ');
  const refused = !!x && (x.ok ? d.failed === true && !d.unknown : !x.uncertain && !x.unknown && !!x.code && !['uncertain', 'pending'].includes(x.code));
  return { error: (x && x.error) || d.message || text || (refused ? 'Selly odrzuciło przesyłkę' : 'Selly nie potwierdziło utworzenia — sprawdź w Selly'), code: (x && x.code) || '', uncertain: !refused };
}

 
export function manualError(e) {
  const c = e && e.code, refused = !(e && e.uncertain) && typeof c === 'number' && ((c >= 400 && c < 500 && c !== 408 && c !== 409) || c === 501 || c === 503);
  return { error: ((e && e.message) || 'błąd połączenia') + (refused ? '' : ' — sprawdź w Selly, czy przesyłka nie powstała'), code: c == null ? '' : c, uncertain: !refused };
}
//osa:h7df944cb83b4
