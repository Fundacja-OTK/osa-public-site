







import { el, flash } from './ui.js?v=hcbe944f0c1e4';
import { go } from './router.js?v=h33e912fb8931';
import { MAX_CODE, WEDGE_GAP, WEDGE_MIN, cleanCode, looksLikeCode, wedge, scanIcon, gtinOk, classify } from './shortcuts.js?v=h7d66b8be4ab6';

export { MAX_CODE, WEDGE_GAP, WEDGE_MIN, cleanCode, looksLikeCode, wedge, scanIcon, gtinOk, classify };

export const REPEAT_MS = 1500;
export const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code'];
export const NO_CAMERA = 'Ta przeglądarka nie skanuje kodów — wpisz kod ręcznie albo użyj czytnika';
const NO_CAMERA_LONG = 'Ta przeglądarka nie skanuje kodów aparatem (np. iPhone, iPad, Firefox). Wpisz kod poniżej albo zeskanuj go czytnikiem kodów podłączonym do urządzenia.';




 
export const eanKey = v => String(v == null ? '' : v).trim().replace(/^0+(?=\d{8})/, '');
 
export const sameEan = (a, b) => { const x = eanKey(a); return /^\d{8,14}$/.test(x) && x === eanKey(b); };
 
export function repeatGuard(ms, now) {
  const clock = now || (() => Date.now());
  let last = '', at = -Infinity;
  return code => {
    const t = clock();
    if (code === last && t - at < (ms == null ? REPEAT_MS : ms)) return false;
    last = code; at = t;
    return true;
  };
}




 
export const scanSupported = () => typeof window !== 'undefined' && 'BarcodeDetector' in window &&
  !!(typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

 
export function cameraError(e) {
  const s = e ? (e.name || '') + ' ' + (e.message || '') : '';
  if (/NotAllowed|Permission|Security/i.test(s)) return 'Brak zgody na użycie aparatu — zezwól na aparat w ustawieniach przeglądarki albo wpisz kod ręcznie.';
  if (e && /NotFound|Overconstrained/i.test(e.name)) return 'Nie znaleziono aparatu w tym urządzeniu — wpisz kod ręcznie.';
  return 'Nie udało się uruchomić aparatu — wpisz kod ręcznie.';
}

async function detectorFor(formats) {
  const want = formats || FORMATS;
  try {
    const sup = window.BarcodeDetector.getSupportedFormats ? await window.BarcodeDetector.getSupportedFormats() : null;
    const f = Array.isArray(sup) && sup.length ? want.filter(x => sup.includes(x)) : want;
    return new window.BarcodeDetector({ formats: f.length ? f : want });
  } catch (e) { return new window.BarcodeDetector(); }
}







export function cameraScan({ video, onCode, onState, keepOpen, formats }) {
  const st = { dead: false, stream: null, timer: 0 };
  const emit = s => { if (onState) { try { onState(s); } catch (e) {  } } };
  const pass = repeatGuard(REPEAT_MS);
  function close() {
    const was = !st.dead;
    st.dead = true; clearInterval(st.timer);
    if (st.stream) for (const t of st.stream.getTracks()) { try { t.stop(); } catch (e) {  } }
    st.stream = null;
    try { video.pause(); } catch (e) {  }
    try { video.srcObject = null; } catch (e) {  }
    if (was) emit({ state: 'stopped' });
  }
  (async () => {
    if (!scanSupported()) { emit({ state: 'error', msg: NO_CAMERA }); return; }
    emit({ state: 'starting', msg: 'Uruchamiam aparat…' });
    try {
      const det = await detectorFor(formats);
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (st.dead) { for (const t of stream.getTracks()) t.stop(); return; }
      st.stream = stream; video.srcObject = stream;
      try { const pr = video.play(); if (pr && pr.catch) pr.catch(() => {  }); } catch (e) {  }
      const track = stream.getVideoTracks ? stream.getVideoTracks()[0] : null;
      let caps = null; try { caps = track && track.getCapabilities ? track.getCapabilities() : null; } catch (e) {  }
      const torch = caps && caps.torch ? on => track.applyConstraints({ advanced: [{ torch: !!on }] }).catch(() => {  }) : null;
      emit({ state: 'ready', msg: 'Skieruj aparat na kod kreskowy.', torch });
      let busy = false;
      st.timer = setInterval(async () => {
        if (busy || st.dead) return;
        busy = true;
        try {
          const codes = await det.detect(video);
          const hit = codes && codes.find(c => c && c.rawValue);
          const code = hit ? cleanCode(hit.rawValue) : '';
          if (code && !st.dead && (!keepOpen || pass(code))) {
            try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) {  }
            if (!keepOpen) close();
            onCode(code);
          }
        } catch (e) {  }
        busy = false;
      }, 250);
    } catch (e) {
      if (st.dead) return;
      close();
      emit({ state: 'error', msg: cameraError(e) });
    }
  })();
  return { close };
}





export async function routeCode(raw) {
  const c = classify(raw);
  if (!c.value) return;
  const q = encodeURIComponent(c.value);
  if (c.kind === 'ean') { go('/produkty/tryb-magazynowy?q=' + q); return; }
  if (c.kind === 'order') {
    try {
      const { api } = await import('./client.js?v=h05b4f10cf3f5');
      const r = await api('orders:resolve', { q: c.value });
      if (r && r.found && r.id != null) { go('/zamowienia/' + encodeURIComponent(String(r.id))); return; }
      flash('', 'Nie znaleziono zamówienia o numerze ' + c.value + ' — pokazuję wyszukiwanie.', 'error');
    } catch (e) {  }
    go('/zamowienia?q=' + q);
    return;
  }
  if (c.kind === 'parcel') { go('/zamowienia?q=' + q); return; }
  const { openPalette } = await import('./palette.js?v=hc041ece836c7');
  openPalette(c.value);
}



let sheet = null;







export function openScan(opts) {
  const o = opts || {};
  closeScan();
  const onCode = o.onCode || routeCode, keepOpen = !!o.keepOpen, cam = scanSupported();
  let engine = null, torchOn = false, dead = false;

  const video = el('video', { class: 'scan-video', id: 'scanVideo', playsinline: '', muted: '', autoplay: '', 'aria-label': 'Podgląd z aparatu', hidden: !cam });
  video.muted = true;
  const msg = el('p', { class: 'scan-msg', id: 'scanMsg', role: 'status' }, cam ? 'Uruchamiam aparat…' : NO_CAMERA_LONG);
  const bTorch = el('button', { type: 'button', class: 'secondary', id: 'scanTorch', hidden: true, 'aria-pressed': 'false',
    title: 'Włącza lub wyłącza latarkę aparatu — pomaga przy słabym świetle i z bliska' }, 'Latarka');
  const bCam = el('button', { type: 'button', class: 'secondary', id: 'scanCam', hidden: true, title: 'Uruchamia aparat ponownie', onclick: () => startCam() }, 'Włącz aparat');
  const input = el('input', { type: 'text', id: 'scanInput', class: 'scan-input', inputmode: 'numeric', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go',
    maxlength: String(MAX_CODE), 'aria-label': 'Kod do wyszukania', placeholder: 'Wpisz albo zeskanuj czytnikiem',
    title: 'EAN produktu, numer zamówienia (np. 261/2022) albo numer listu przewozowego. Czytnik kodów wpisuje tu kod sam i naciska Enter.' });
  const form = el('form', { class: 'scan-form', onsubmit: ev => { ev.preventDefault(); const v = cleanCode(input.value); if (!v) { input.focus(); return; } input.value = ''; deliver(v, true); } },
    el('label', { class: 'scan-lab', for: 'scanInput' }, 'Wpisz albo zeskanuj czytnikiem'),
    el('div', { class: 'scan-row' }, input, el('button', { type: 'submit', class: 'primary', id: 'scanGo', title: keepOpen ? 'Dodaje wpisany kod' : 'Otwiera produkt, zamówienie albo przesyłkę o tym kodzie' }, keepOpen ? 'Dodaj' : 'Szukaj')));
  const bClose = el('button', { type: 'button', class: 'ghost scan-x', id: 'scanClose', 'aria-label': 'Zamknij skaner', title: 'Zamyka skaner i wyłącza aparat', onclick: () => close() }, '×');
  const box = el('div', { class: 'pal scan-sheet', id: 'scanSheet' },
    el('div', { class: 'pal-top scan-head' }, scanIcon(), el('strong', null, o.title || 'Skanuj kod'), bClose),
    el('div', { class: 'scan-body' }, video, msg, el('div', { class: 'scan-tools' }, bTorch, bCam), form));
  bTorch.addEventListener('click', () => { if (!engine || !engine.torch) return; torchOn = !torchOn; engine.torch(torchOn); bTorch.setAttribute('aria-pressed', String(torchOn)); });

  let ov = null;
  if (o.host) o.host.append(box);
  else {
    ov = el('div', { class: 'pal-overlay scan-overlay', onmousedown: e => { if (e.target === ov) close(); } }, box);
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', o.title || 'Skanuj kod');
    document.body.append(ov);
  }

  function setMsg(text, err) { msg.textContent = text || ''; msg.className = 'scan-msg' + (err ? ' err' : ''); if (err) msg.setAttribute('role', 'alert'); else msg.setAttribute('role', 'status'); }
  function stopCam() { if (engine) { const e = engine; engine = null; e.close(); } bTorch.hidden = true; torchOn = false; }
  function startCam() {
    if (!cam || dead) return;
    stopCam(); bCam.hidden = true; video.hidden = false;
    const me = { close: null, torch: null };
    engine = me;
    const h = cameraScan({ video, keepOpen, formats: o.formats,
      onCode: code => deliver(code, false),
      onState: s => {
        if (engine !== me && s.state !== 'stopped') return;
        if (s.state === 'ready') { setMsg(keepOpen ? 'Skieruj aparat na kod — skanowanie trwa, aż zamkniesz okno.' : s.msg); me.torch = s.torch; bTorch.hidden = !s.torch; }
        else if (s.state === 'starting') setMsg(s.msg);
        else if (s.state === 'error') { setMsg(s.msg, true); video.hidden = true; engine = null; if (!dead) { bCam.hidden = false; input.focus(); } }
      } });
    me.close = h.close;
  }
  function deliver(code, manual) {
    if (dead || !code) return;
    if (!keepOpen) close();
    try { onCode(code); } catch (e) {  }
    if (keepOpen && !dead) { setMsg('Zeskanowano: ' + code); if (manual) input.focus(); }
  }
  function onVis() { if (document.hidden && engine) { stopCam(); video.hidden = true; bCam.hidden = false; setMsg('Aparat wyłączony (karta była w tle) — dotknij „Włącz aparat” albo wpisz kod.'); } }
  function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }
  function close() {
    if (dead) return;
    dead = true; stopCam();
    document.removeEventListener('visibilitychange', onVis);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('hashchange', close);
    if (ov) ov.remove(); else box.remove();
    if (sheet && sheet.close === close) sheet = null;
  }
  document.addEventListener('visibilitychange', onVis);
  if (!o.host) document.addEventListener('keydown', onKey, true);
  window.addEventListener('hashchange', close);
  sheet = { close, deliver: code => deliver(code, true) };
  if (cam) startCam();
  else input.focus();
  return { close };
}

 
export function closeScan() { if (sheet) sheet.close(); }

 
export function handleWedgeCode(code) {
  if (document.querySelector('[aria-modal="true"]:not(#scanSheet)')) return;
  if (sheet) sheet.deliver(code); else routeCode(code);
}
//osa:h820d39402abd
