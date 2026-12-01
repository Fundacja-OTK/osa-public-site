// Kalkulator cen: historia cofnij / ponów (czysta logika, bez DOM). Port historyReducer z oryginału.
// Migawki są niezmienne (nie klonujemy, nie mutujemy); o tożsamości zmiany decyduje key(migawka).

export function createHistory(initial, opts = {}) {
  const key = opts.key;
  if (typeof key !== 'function') throw new Error('createHistory: wymagane opts.key');
  const limit = opts.limit ?? 100;       // ile kroków wstecz pamiętamy
  const mergeMs = opts.mergeMs ?? 1000;  // zmiany tej samej grupy bliższe niż to = jeden krok
  let cur = initial;
  let past = [];
  let future = [];
  let group;
  let at = 0;

  const reset = snapshot => { cur = snapshot; past = []; future = []; group = undefined; at = 0; };

  // Zapisuje przejście current → next. o: { at = Date.now(), merge = false } (merge: zawsze scalaj z poprzednim krokiem tej grupy, np. jedno przeciągnięcie).
  const push = (next, grp, o = {}) => {
    const when = o.at ?? Date.now();
    const before = key(cur);
    const after = key(next);
    if (before === after) { cur = next; return; }
    const merge = past.length > 0 && group === grp && (o.merge || when - at < mergeMs);
    if (!merge) {
      past = [...past, cur].slice(-limit);
    } else if (key(past[past.length - 1]) === after) {
      past = past.slice(0, -1);          // scalony krok wrócił do stanu sprzed (np. przeciągnięcie anulowane) — nie ma kroku
    }
    future = [];
    cur = next; group = grp; at = when;
  };

  const undo = () => {
    if (!past.length) return null;
    future = [...future, cur];
    cur = past[past.length - 1];
    past = past.slice(0, -1);
    at = 0; group = undefined;
    return cur;
  };
  const redo = () => {
    if (!future.length) return null;
    past = [...past, cur];
    cur = future[future.length - 1];
    future = future.slice(0, -1);
    at = 0; group = undefined;
    return cur;
  };

  return { current: () => cur, push, undo, redo, canUndo: () => past.length > 0, canRedo: () => future.length > 0, reset };
}
