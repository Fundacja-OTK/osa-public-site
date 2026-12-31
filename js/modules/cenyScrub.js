// Kalkulator cen: przeciąganie wartości prawym przyciskiem myszy (port scrub.ts bez Reacta).
// W prawo = więcej, w lewo = mniej (ruch pionowy ignorowany), jeden krok na STEP_PX pikseli, dziesięć z Shiftem.
// Etykieta przy kursorze pokazuje ustawianą wartość; Esc anuluje. Menu kontekstowe blokujemy tylko, gdy był ruch
// (zwykłe prawe kliknięcie nadal je otwiera). Moduł nie dotyka window / document przy imporcie.

import { T } from './cenyTeksty.js?v=9e08d673';

const STEP_PX = 3;

// Wykonuje zmianę i trzyma `el` w tym samym miejscu ekranu (komunikaty nad nim nie odsuwają edytowanej wartości).
export function keepInPlace(el, change) {
  const before = el && el.isConnected ? el.getBoundingClientRect().top : undefined;
  change();
  if (before === undefined || !el.isConnected) return;
  const moved = el.getBoundingClientRect().top - before;
  if (Math.abs(moved) >= 1) window.scrollBy(0, moved);
}

let dragging = false;   // czy trwa przeciąganie (reszta UI może się wtedy nie ruszać)
let dragId = 0;         // numer bieżącego przeciągania (historia scala jego zmiany w jeden krok)
export const isScrubbing = () => dragging;
export const scrubId = () => (dragging ? dragId : undefined);

let finishActive;       // zakończenie aktywnego przeciągania — naraz tylko jedno

// handlers: { onSteps(steps, start), onCancel?(), label?(steps, start) → string, onEnd?() }; start = { ctrl }.
// Zwraca false dla innych przycisków niż prawy.
export function startScrub(e, handlers) {
  if (e.button !== 2) return false;
  e.preventDefault();
  e.stopPropagation();
  if (finishActive) finishActive();
  const start = { ctrl: !!(e.ctrlKey || e.metaKey) };
  const target = e.currentTarget || null;
  let lastX = e.clientX;
  let pending = 0;
  let steps = 0;
  let moved = false;
  let ended = false;
  let tag;

  const showLabel = (x, y) => {
    if (!handlers.label) return;
    if (!tag) {
      tag = document.createElement('div');
      tag.className = 'cw-scrub-label';
      tag.style.position = 'fixed';
      document.body.appendChild(tag);
    }
    tag.textContent = handlers.label(steps, start);
    tag.style.left = (x + 14) + 'px';
    tag.style.top = (y + 14) + 'px';
  };

  const move = ev => {
    // Puszczenie przycisku można przegapić (menu, puszczenie poza oknem): kończymy, gdy prawy nie jest wciśnięty.
    if ((ev.buttons & 2) === 0) return finish();
    pending += ev.clientX - lastX;
    lastX = ev.clientX;
    const whole = Math.trunc(pending / STEP_PX);
    if (whole !== 0) {
      pending -= whole * STEP_PX;
      steps += whole * (ev.shiftKey ? 10 : 1);
      if (!moved) {
        moved = true;
        document.body.classList.add('cw-scrubbing');
        if (target) target.classList.add('cw-scrub-target');
        dragging = true;
        dragId++;
      }
      keepInPlace(target, () => handlers.onSteps(steps, start));
    }
    if (moved) showLabel(ev.clientX, ev.clientY);
  };
  const blockMenu = ev => { if (moved) ev.preventDefault(); };
  // Przestaje zmieniać wartość (po Esc menu zostaje zablokowane do puszczenia przycisku); onEnd raz.
  const stopTracking = () => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('keydown', key, true);
    document.body.classList.remove('cw-scrubbing');
    if (target) target.classList.remove('cw-scrub-target');
    if (tag) tag.remove();
    tag = undefined;
    if (ended) return;
    ended = true;
    const was = dragging;
    // Wstrzymane aktualizacje (komunikaty) nadrabiają teraz, nie ruszając wartości.
    keepInPlace(target, () => { dragging = false; if ((was || moved) && handlers.onEnd) handlers.onEnd(); });
  };
  const finish = () => {
    if (finishActive === finish) finishActive = undefined;
    stopTracking();
    window.removeEventListener('mouseup', up);
    window.removeEventListener('blur', finish);
    // W Windows zdarzenie menu następuje po mouseup.
    setTimeout(() => window.removeEventListener('contextmenu', blockMenu, { capture: true }), 0);
  };
  const up = ev => { if (ev.button === 2) finish(); };
  const key = ev => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();   // Esc kończy tylko przeciąganie — nie zamyka widoku (np. ustawień) pod spodem
    if (handlers.onCancel) keepInPlace(target, handlers.onCancel);
    moved = true;
    stopTracking();
  };
  finishActive = finish;
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
  window.addEventListener('keydown', key, true);
  window.addEventListener('blur', finish);
  window.addEventListener('contextmenu', blockMenu, { capture: true });
  return true;
}

// start + steps × unit, nie mniej niż min.
export function nudged(start, steps, unit, min) {
  const v = start + BigInt(steps) * unit;
  return v < min ? min : v;
}

// Krok przeciągania wartości: ok. 0,1 % wartości, zaokrąglony w dół do 1, 2 lub 5 × 10ⁿ,
// co najmniej min (i wielokrotność min, np. wielkości opakowania).
export function scrubStep(value, min = 1n) {
  const abs = value < 0n ? -value : value;
  const target = abs / 1000n;
  let step = 1n;
  for (let p = 1n; p <= target; p *= 10n) {
    for (const m of [1n, 2n, 5n]) if (p * m <= target) step = p * m;
  }
  return step < min ? min : step - (step % min);
}

// Pole tekstowe z liczbą: przeciąganie prawym przyciskiem (port DecimalField z oryginału).
// o: { parse(text) → bigint | null, format(bigint) → string, min = 0n, max?, unit = 1n, fallback?, onValue?(v), onEnd?(), hint = true, hintText? }
// group (opcjonalnie): { members() → [{ input, value }], label, onEnd([{ input, value }]) } — Ctrl + prawy przycisk przesuwa wszystkie te pola o tę samą wartość.
// Domyślnie wartość trafia do pola i zdarzenia 'input' (bąbelkowe); po przeciągnięciu — jedno 'change', jeśli wartość się zmieniła.
export function scrubField(input, o) {
  const min = o.min === undefined ? 0n : o.min, unit = o.unit === undefined ? 1n : o.unit;
  const fire = name => input.dispatchEvent(new Event(name, { bubbles: true }));
  const put = o.onValue || (v => { input.value = o.format(v); fire('input'); });
  const hintText = o.hint === false ? '' : (o.hintText || T.scrub.hint);
  if (hintText) input.title = input.title ? input.title + ' ' + hintText : hintText;
  input.addEventListener('mousedown', e => {
    if (e.button !== 2) return;
    const fromText = input.value, p = o.parse(fromText);
    const from = p === null || p === undefined ? (o.fallback === undefined ? min : o.fallback) : p;
    const step = scrubStep(from, unit);
    const at = steps => { let v = nudged(from, steps, step, min); if (o.max !== undefined && v > o.max) v = o.max; return v; };
    let last = null;
    const all = o.group && (e.ctrlKey || e.metaKey) ? o.group.members() : null;
    if (all) {
      const shifted = steps => all.map(m => ({ input: m.input, value: nudged(m.value, steps, step, min) })), diffOf = steps => BigInt(steps) * step;
      let now = null;
      startScrub(e, {
        onSteps: steps => { now = shifted(steps); for (const m of now) m.input.value = o.format(m.value); },
        onCancel: () => { now = null; for (const m of all) m.input.value = o.format(m.value); },
        label: steps => { const d = diffOf(steps); return (d < 0n ? '−' : '+') + o.format(d < 0n ? -d : d) + ' · ' + o.group.label + ' · ' + T.scrub.esc; },
        onEnd: () => { if (now) o.group.onEnd(now); },
      });
      return;
    }
    startScrub(e, {
      onSteps: steps => { const next = at(steps); if (next !== last) put(last = next); },
      onCancel: () => { if (last !== null) { last = null; input.value = fromText; if (o.onValue) o.onValue(from); else fire('input'); } },
      label: steps => {
        const next = at(steps), diff = next - from;
        return o.format(next) + ' (' + (diff < 0n ? '−' : '+') + o.format(diff < 0n ? -diff : diff) + ') · ' + T.scrub.esc;
      },
      onEnd: () => { if (o.onEnd) o.onEnd(); else if (input.value !== fromText) fire('change'); },
    });
  });
  return input;
}
