// Tryb bezpieczny — czysta logika (bez DOM; testowana w tests/unit/safeMode.test.js). Baner: safeMode.js.

/**
 * Stan trybu bezpiecznego z odpowiedzi Workera: dane odczytu (`data.paused`) albo błąd zapisu (`code: 'form_drift'`
 * / pole `guard`). Zwraca null (zapis dozwolony) albo { reason, guard } — reason to techniczny powód (do zwiniętego tooltipu).
 */
export function safeModeState(x) {
  if (!x || typeof x !== 'object') return null;
  const d = x.ok === true && x.data && typeof x.data === 'object' ? x.data : x;
  if (d.paused && typeof d.paused === 'object') return { reason: String(d.paused.reason || ''), guard: String(d.paused.guard || '') };
  if (x.ok === false && x.code === 'form_drift') return { reason: String(x.error || ''), guard: String(x.guard || '') };
  return null;
}

/** Tooltip wyłączonego przycisku zapisu (null, gdy zapis dozwolony — atrybut `title` zostaje bez zmian). */
export const safeModeTip = (state, fallback) => (state ? 'Zapis chwilowo wyłączony: Selly zmieniło ten formularz. Zrób to w Selly — panel sprawdzi formularz ponownie automatycznie.' : (fallback || null));

