// Wynik płatnego utworzenia przesyłki formularzem Selly (shipping:manualCreate) → co wolno ponowić. Bez DOM (tests/unit/shipResult.test.js).
// Trzy różne rzeczy: utworzona; odrzucona (na pewno nic nie powstało — „Ponów nieudane”); niepewna (mogła powstać — najpierw sprawdzenie w Selly,
// bo ponowienie to nowa, płatna przesyłka). Wątpliwość zawsze = niepewna.

/** x: odpowiedź serwera ({ ok, data } | { ok: false, code, error, uncertain?, unknown? }). → { created, tracking } | { error, code, uncertain } */
export function manualOutcome(x) {
  const d = (x && x.data) || {};
  if (x && x.ok && d.created) return { created: true, tracking: d.tracking || '' };
  const text = (d.notices || []).filter(n => n.kind === 'error').map(n => n.text).join(' ');
  const refused = !!x && (x.ok ? d.failed === true && !d.unknown : !x.uncertain && !x.unknown && !!x.code && !['uncertain', 'pending'].includes(x.code));
  return { error: (x && x.error) || d.message || text || (refused ? 'Selly odrzuciło przesyłkę' : 'Selly nie potwierdziło utworzenia — sprawdź w Selly'), code: (x && x.code) || '', uncertain: !refused };
}

/** e: wyjątek wywołania. Odmowa przed wysłaniem do Selly (4xx bez uncertain; 501 / 503 = serwer nie wykonuje tej akcji) → odrzucona, reszta → niepewna. */
export function manualError(e) {
  const c = e && e.code, refused = !(e && e.uncertain) && typeof c === 'number' && ((c >= 400 && c < 500 && c !== 408 && c !== 409) || c === 501 || c === 503);
  return { error: ((e && e.message) || 'błąd połączenia') + (refused ? '' : ' — sprawdź w Selly, czy przesyłka nie powstała'), code: c == null ? '' : c, uncertain: !refused };
}
