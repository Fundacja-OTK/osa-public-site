




import { T } from './cenyTeksty.js?v=h89ddbd718c59';

const STEP_PX = 3;


export function keepInPlace(el, change) {
  const before = el && el.isConnected ? el.getBoundingClientRect().top : undefined;
  change();
  if (before === undefined || !el.isConnected) return;
  const moved = el.getBoundingClientRect().top - before;
  if (Math.abs(moved) >= 1) window.scrollBy(0, moved);
}

let dragging = false;
let dragId = 0;
export const isScrubbing = () => dragging;
export const scrubId = () => (dragging ? dragId : undefined);

let finishActive;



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

    keepInPlace(target, () => { dragging = false; if ((was || moved) && handlers.onEnd) handlers.onEnd(); });
  };
  const finish = () => {
    if (finishActive === finish) finishActive = undefined;
    stopTracking();
    window.removeEventListener('mouseup', up);
    window.removeEventListener('blur', finish);

    setTimeout(() => window.removeEventListener('contextmenu', blockMenu, { capture: true }), 0);
  };
  const up = ev => { if (ev.button === 2) finish(); };
  const key = ev => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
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


export function nudged(start, steps, unit, min) {
  const v = start + BigInt(steps) * unit;
  return v < min ? min : v;
}



export function scrubStep(value, min = 1n) {
  const abs = value < 0n ? -value : value;
  const target = abs / 1000n;
  let step = 1n;
  for (let p = 1n; p <= target; p *= 10n) {
    for (const m of [1n, 2n, 5n]) if (p * m <= target) step = p * m;
  }
  return step < min ? min : step - (step % min);
}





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
//osa:h9b99b9b38146
