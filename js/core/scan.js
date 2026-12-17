// Skanowanie kodów — jeden arkusz „Skanuj” dla całego panelu (pasek powłoki na telefonie / tablecie, pozycja w palecie Ctrl+K)
// i wspólny silnik aparatu dla modułów (Tryb magazynowy, kompletacja). Trzy drogi wpisania kodu, zawsze wszystkie dostępne:
//  1) aparat — BarcodeDetector + getUserMedia (Android Chrome / Edge / Samsung; wykrywane wyłącznie cechą, nigdy po User-Agencie);
//  2) czytnik-klawiatura (USB / Bluetooth) — `wedge`: szybka seria znaków zakończona Enterem;
//  3) wpisanie ręczne — pole w arkuszu (iPhone / iPad i Firefox nie mają BarcodeDetector: przycisk aparatu znika, pole dostaje fokus).
// Bezpieczeństwo: kod przycinany do 64 znaków i znaków [\w\-/ .] (`cleanCode`) przed użyciem w adresie (encodeURIComponent);
// do DOM tylko przez el() / textContent; nic nie logujemy (numer listu przewozowego to pośrednio dane klienta).
// Strumień aparatu zawsze zatrzymywany: zamknięcie, Esc, zmiana trasy, ukrycie karty (visibilitychange).
import { el, flash } from './ui.js?v=91ba067e';
import { go } from './router.js?v=91ba067e';
import { isTyping } from './shortcuts.js?v=91ba067e';

export const MAX_CODE = 64;
export const REPEAT_MS = 1500;          // keepOpen: ten sam kod nie częściej niż co 1,5 s
export const WEDGE_GAP = 50;            // czytnik-klawiatura: odstęp między znakami < 50 ms
export const WEDGE_MIN = 4;             // … i co najmniej 4 znaki przed Enterem
export const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code'];
export const NO_CAMERA = 'Ta przeglądarka nie skanuje kodów — wpisz kod ręcznie albo użyj czytnika';
const NO_CAMERA_LONG = 'Ta przeglądarka nie skanuje kodów aparatem (np. iPhone, iPad, Firefox). Wpisz kod poniżej albo zeskanuj go czytnikiem kodów podłączonym do urządzenia.';

// ─── Czyste funkcje (testy jednostkowe) ────────────────────────────────────────────────────────

/** Kod do użycia w adresie / wyszukiwaniu: tylko [\w\-/ .], najwyżej 64 znaki, bez spacji na brzegach. */
export function cleanCode(raw) {
  return String(raw == null ? '' : raw).replace(/[^\w\-/ .]/g, '').trim().slice(0, MAX_CODE).trim();
}

/** Poprawna suma kontrolna GTIN (EAN-8, UPC-A 12, EAN-13, GTIN-14). */
export function gtinOk(d) {
  const s = String(d == null ? '' : d);
  if (!/^(\d{8}|\d{12,14})$/.test(s)) return false;
  let sum = 0;
  for (let i = s.length - 2, k = 0; i >= 0; i--, k++) sum += Number(s[i]) * (k % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(s[s.length - 1]);
}

/** Klucz porównania EAN: bez zer wiodących (EAN-13 „0…” = UPC-A; GTIN-14 „00…” = EAN-13), ale zawsze ≥ 8 cyfr. */
export const eanKey = v => String(v == null ? '' : v).trim().replace(/^0+(?=\d{8})/, '');
/** Ten sam towar? (porównanie po obcięciu zer wiodących) */
export const sameEan = (a, b) => { const x = eanKey(a); return /^\d{8,14}$/.test(x) && x === eanKey(b); };
/** Tekst do wyszukania EAN: zera wiodące obcięte do 12 cyfr — wyszukiwanie „zawiera” trafia wtedy i w zapis 12-, i 13-cyfrowy. */
const eanQuery = d => { let v = d; while (v.length > 12 && v[0] === '0') v = v.slice(1); return v; };

/**
 * Co to za kod? → { kind: 'ean' | 'order' | 'parcel' | 'text', value }.
 *  order  — numer zamówienia: „261/2022”, „#261”, sam numer do 7 cyfr (dłuższe cyfry to już EAN / list przewozowy);
 *  ean    — 8 / 12 / 13 / 14 cyfr z poprawną sumą kontrolną (value bez zbędnych zer wiodących);
 *  parcel — list przewozowy: UPS 1Z…, DHL JJD…, UPU (AB123456789PL), DPD (13–14 cyfr + litera), 10–30 cyfr bez sumy EAN;
 *  text   — reszta (kod produktu, nazwa) → zwykłe wyszukiwanie.
 */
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

/** Bramka powtórzeń dla keepOpen: true = przepuść; ten sam kod w ciągu `ms` od poprzedniego przepuszczonego = false. */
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

/**
 * Czytnik kodów działający jak klawiatura: znaki przychodzące szybciej niż co `gap` ms i zakończone Enterem (≥ `min` znaków) = skan.
 * Zwykłe pisanie (wolniejsze odstępy) nic nie robi. Ignoruje klawisze, gdy fokus jest w polu (pole samo dostaje kod — także pole skanera).
 * target: element / document (keydown w fazie przechwytywania); opts: { now, gap, min }. Zwraca funkcję odłączającą.
 */
export function wedge(target, onCode, opts) {
  const o = opts || {}, now = o.now || (() => Date.now()), gap = o.gap || WEDGE_GAP, min = o.min || WEDGE_MIN;
  let buf = '', last = -Infinity;
  const h = e => {
    if (!e || e.isComposing) return;
    if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) { buf = ''; return; }
    const t = now(), fast = t - last < gap;
    if (e.key === 'Enter') {
      const code = fast && buf.length >= min ? cleanCode(buf) : '';
      buf = ''; last = -Infinity;
      if (code.length >= min) { if (e.preventDefault) e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); onCode(code); }
      return;
    }
    if (typeof e.key !== 'string' || e.key.length !== 1) return;   // Shift i inne klawisze sterujące — bez zmian w buforze
    buf = fast ? (buf + e.key).slice(0, MAX_CODE * 2) : e.key;
    last = t;
  };
  target.addEventListener('keydown', h, true);   // faza przechwytywania: Enter skanu nie trafia już do skrótów list (otwarcie wiersza)
  return () => target.removeEventListener('keydown', h, true);
}

// ─── Aparat ─────────────────────────────────────────────────────────────────────────────────────

/** Czy można skanować aparatem (BarcodeDetector + getUserMedia)? Wyłącznie po cechach przeglądarki. */
export const scanSupported = () => typeof window !== 'undefined' && 'BarcodeDetector' in window &&
  !!(typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

/** Czytelny komunikat po nieudanym uruchomieniu aparatu (bez treści technicznej). */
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

/**
 * Silnik aparatu w podanym <video>: uruchamia tylną kamerę, co 250 ms szuka kodu, oddaje go przez onCode (oczyszczony).
 * keepOpen = po kodzie skanuje dalej (ten sam kod najwyżej co 1,5 s); inaczej zatrzymuje się po pierwszym.
 * onState({ state: 'starting' | 'ready' | 'error' | 'stopped', msg?, torch? }) — torch(on) tylko, gdy aparat ma latarkę.
 * Zwraca { close } — zatrzymuje strumień (bezpieczne wielokrotnie).
 */
export function cameraScan({ video, onCode, onState, keepOpen, formats }) {
  const st = { dead: false, stream: null, timer: 0 };
  const emit = s => { if (onState) { try { onState(s); } catch (e) { /* widok zamknięty */ } } };
  const pass = repeatGuard(REPEAT_MS);
  function close() {
    const was = !st.dead;
    st.dead = true; clearInterval(st.timer);
    if (st.stream) for (const t of st.stream.getTracks()) { try { t.stop(); } catch (e) { /* ok */ } }
    st.stream = null;
    try { video.pause(); } catch (e) { /* ok */ }
    try { video.srcObject = null; } catch (e) { /* ok */ }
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
      try { const pr = video.play(); if (pr && pr.catch) pr.catch(() => { /* automatyczne odtwarzanie zablokowane — podgląd i tak działa po dotknięciu */ }); } catch (e) { /* ok */ }
      const track = stream.getVideoTracks ? stream.getVideoTracks()[0] : null;
      let caps = null; try { caps = track && track.getCapabilities ? track.getCapabilities() : null; } catch (e) { /* brak */ }
      const torch = caps && caps.torch ? on => track.applyConstraints({ advanced: [{ torch: !!on }] }).catch(() => { /* aparat odmówił */ }) : null;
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
            try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) { /* ok */ }
            if (!keepOpen) close();
            onCode(code);
          }
        } catch (e) { /* klatka bez obrazu — próbujemy dalej */ }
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

// ─── Co zrobić z kodem bez modułu (arkusz z powłoki / palety, czytnik na dowolnym ekranie) ──────────────

/** Nawigacja wg rodzaju kodu: EAN → Tryb magazynowy; numer zamówienia → karta (orders:resolve) albo lista; list przewozowy → lista
 *  zamówień (szuka też w numerach przesyłek); reszta → paleta Ctrl+K z tym tekstem. */
export async function routeCode(raw) {
  const c = classify(raw);
  if (!c.value) return;
  const q = encodeURIComponent(c.value);
  if (c.kind === 'ean') { go('/produkty/tryb-magazynowy?q=' + q); return; }
  if (c.kind === 'order') {
    try {
      const { api } = await import('./client.js?v=91ba067e');   // leniwie: czyste funkcje tego pliku działają bez przeglądarki (testy)
      const r = await api('orders:resolve', { q: c.value });
      if (r && r.found && r.id != null) { go('/zamowienia/' + encodeURIComponent(String(r.id))); return; }
      flash('', 'Nie znaleziono zamówienia o numerze ' + c.value + ' — pokazuję wyszukiwanie.', 'error');
    } catch (e) { /* brak sieci / uprawnień — zwykłe wyszukiwanie */ }
    go('/zamowienia?q=' + q);
    return;
  }
  if (c.kind === 'parcel') { go('/zamowienia?q=' + q); return; }
  const { openPalette } = await import('./palette.js?v=91ba067e');
  openPalette(c.value);
}

// ─── Arkusz „Skanuj” ────────────────────────────────────────────────────────────────────────────

let sheet = null;   // { close, deliver } — bieżący arkusz

/** Ikona kodu kreskowego (SVG przez DOM, bez innerHTML). */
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

/**
 * Otwiera arkusz skanowania. onCode(code) — co zrobić z kodem (domyślnie routeCode); keepOpen — arkusz zostaje po kodzie
 * (moduły zbierające serię kodów); host — wstaw w ten element zamiast okna na cały ekran; formats — formaty BarcodeDetector.
 * Zwraca { close }.
 */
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
  function deliver(code, manual) {   // aparat ma własną bramkę powtórzeń (cameraScan); wpis ręczny / czytnik — zawsze
    if (dead || !code) return;
    if (!keepOpen) close();
    try { onCode(code); } catch (e) { /* błąd modułu nie zamyka arkusza w trybie serii */ }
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

/** Zamyka bieżący arkusz (jeśli jest). */
export function closeScan() { if (sheet) sheet.close(); }

/** Kod z czytnika-klawiatury: do otwartego arkusza (np. moduł zbiera serię), inaczej nawigacja wg rodzaju kodu. */
export function handleWedgeCode(code) {
  if (document.querySelector('[aria-modal="true"]:not(#scanSheet)')) return;   // otwarte inne okno — nie przeszkadzamy
  if (sheet) sheet.deliver(code); else routeCode(code);
}
