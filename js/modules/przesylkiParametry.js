// Przesyłki — parametry listu przewozowego wg przewoźnika (usługa, gabaryt, sposób nadania…): definicje, zapamiętanie w przeglądarce,
// budowa parametrów dla shipping:create i panel ustawień schowany w „Więcej ▾” na pasku kolejki (wzorzec ustawień raportu).
import { el, store, today, dateInput, segmented, toggleSwitch } from '../core/ui.js?v=a303f2a6';
import { courierName } from './przesylkiStan.js?v=a303f2a6';

// ─── Parametry listu wg przewoźnika ─────────────────────────────────────────
// type: select | checks | flag | text | date; adv — schowane w „Więcej opcji”. Wartości: select/text/date → tekst, checks → tablica, flag → bool.
// Domyślnie NIC nie wysyłamy (wartość '' = „wg ustawień integracji w Selly”): Selly bierze wtedy usługę, gabaryt, sposób nadania itd.
// z konfiguracji integracji przewoźnika (Konfiguracja → Integracje). Nazwy parametrów są ze specyfikacji Selly API 1.10;
// NIEZWERYFIKOWANE na żywym API (utworzenie listu kosztuje): dokładne WARTOŚCI opcji poniżej — przyjęte za API przewoźników
// (InPost ShipX: inpost_locker_standard, small/medium/large, parcel_locker/pok/pop/branch/dispatch_order; DHL24: kody produktów,
// ENVELOPE/PACKAGE/PALLET; DPD: TIME0930…), a formularze integracji w Selly (docs/selly-screens/configuration.integracja*.md)
// pokazują tylko etykiety, np. „Kurier doręczenie 10:00 (courier_express_1000)”, „[AM] przesyłka krajowa” (DHL24: AH).
// Potwierdzone etykietami Selly: DHL selectedDropOffType (REQUEST_COURIER / REGULAR_PICKUP), gabaryty A/B/C i skrytki S/M/L.
const o3 = (v, l, t) => [v, l, t];
const BY_SELLY = o3('', 'wg ustawień integracji w Selly', 'Bez wskazania — obowiązuje ustawienie zapisane w konfiguracji integracji przewoźnika w Selly');
export const PARAMS = {
  inpost: [
    { key: 'service', label: 'Usługa', type: 'select', def: '', tip: 'Rodzaj przesyłki InPost: do paczkomatu albo kurierska. „Wg ustawień integracji” = usługa z konfiguracji InPost w Selly.',
      options: [BY_SELLY, o3('inpost_locker_standard', 'Paczkomat (standard)', 'Paczka odbierana przez klienta w paczkomacie'), o3('inpost_courier_standard', 'Kurier (standard)', 'Paczka doręczana kurierem pod adres')] },
    { key: 'parcel_template', label: 'Gabaryt paczki', type: 'select', def: '', tip: 'Rozmiar skrytki w paczkomacie (A, B lub C). „Wg ustawień integracji” = gabaryt z konfiguracji InPost w Selly.',
      options: [BY_SELLY, o3('small', 'A — mała', 'Skrytka A: najmniejsza (8 × 38 × 64 cm)'), o3('medium', 'B — średnia', 'Skrytka B: średnia (19 × 38 × 64 cm)'), o3('large', 'C — duża', 'Skrytka C: największa (41 × 38 × 64 cm)')] },
    { key: 'sending_method', label: 'Jak nadasz paczkę', type: 'select', def: '', tip: 'Gdzie fizycznie oddasz paczki InPost (zostaw „wg ustawień integracji”, jeśli nie wiesz)',
      options: [BY_SELLY, o3('parcel_locker', 'nadam w paczkomacie', 'Zaniesiesz paczki do dowolnego paczkomatu'), o3('pok', 'nadam w punkcie obsługi (POK)', 'Punkt Obsługi Klienta InPost'),
        o3('pop', 'nadam w punkcie partnerskim (POP)', 'Punkt Obsługi Paczek — sklep lub punkt partnera'), o3('branch', 'nadam w oddziale', 'Oddział InPost'), o3('dispatch_order', 'odbiór przez kuriera', 'Kurier InPost odbierze paczki z Twojego adresu (wymaga zamówienia odbioru)')] },
    { key: 'additional_service', label: 'Usługi dodatkowe', type: 'checks', tip: 'Dodatkowe usługi InPost (płatne według cennika)',
      options: [o3('insurance', 'ubezpieczenie', 'Ubezpieczenie przesyłki'), o3('cod', 'pobranie', 'Płatność za pobraniem przy odbiorze'), o3('end_of_week_collection', 'paczka w weekend', 'Nadanie z odbiorem w weekend (Paczka w Weekend)')] },
    { key: 'sending_point', label: 'Punkt nadania', type: 'text', adv: true, tip: 'Kod paczkomatu lub punktu, w którym NADASZ paczki (np. przy „nadam w paczkomacie”). To nie jest paczkomat odbiorcy — ten jest w kolumnie „Paczkomat”.', ph: 'np. WAW01M' },
    { key: 'service_custom', label: 'Własny kod usługi', type: 'text', adv: true, tip: 'Jeśli wpiszesz tu kod usługi InPost (np. inpost_locker_pass_thru), zastąpi wybór „Usługa” powyżej', ph: 'np. inpost_locker_pass_thru' },
  ],
  dpd: [
    { key: 'guarantee_type', label: 'Gwarancja doręczenia', type: 'select', def: '', tip: 'Gwarantowana godzina lub dzień doręczenia (usługa płatna)',
      options: [o3('', 'brak / wg ustawień integracji', 'Zwykłe doręczenie bez gwarancji (albo ustawienie z integracji DPD w Selly)'), o3('TIME0930', 'do 9:30', 'Doręczenie do godz. 9:30'), o3('TIME1200', 'do 12:00', 'Doręczenie do godz. 12:00'), o3('TIMEFIXED', 'w ustalonej godzinie', 'Doręczenie o wskazanej godzinie'),
        o3('SATURDAY', 'w sobotę', 'Doręczenie w sobotę'), o3('INTER', 'międzynarodowa', 'Gwarancja dla przesyłek zagranicznych')] },
    { key: 'package_services', label: 'Usługi dodatkowe', type: 'checks', adv: true, tip: 'Dodatkowe usługi DPD wg specyfikacji (kody usług)',
      options: [o3('CarryIn', 'wniesienie (CarryIn)', 'Wniesienie przesyłki do wnętrza budynku'), o3('CUD', 'potwierdzenie doręczenia (CUD)', 'Kod usługi DPD CUD'), o3('DOX', 'dokumenty (DOX)', 'Przesyłka dokumentowa'), o3('Duty', 'cło / opłaty (Duty)', 'Obsługa opłat celnych'),
        o3('InPers', 'do rąk własnych (InPers)', 'Doręczenie do rąk wskazanej osoby'), o3('PrivPers', 'osoba prywatna (PrivPers)', 'Doręczenie do osoby prywatnej'), o3('ROD', 'zwrot dokumentów (ROD)', 'Zwrot podpisanych dokumentów do nadawcy'),
        o3('SelfCol', 'odbiór własny (SelfCol)', 'Odbiór własny przez odbiorcę'), o3('Pickup', 'odbiór od nadawcy (Pickup)', 'Kurier odbiera paczkę od nadawcy')] },
  ],
  dhl: [
    { key: 'incomingDate', label: 'Data nadania', type: 'date', def: '', tip: 'Dzień, w którym DHL odbierze lub przyjmie paczki (domyślnie dziś)' },
    { key: 'selectedDropOffType', label: 'Sposób przekazania', type: 'select', def: '', tip: 'Jak przekażesz paczki DHL',
      options: [BY_SELLY, o3('REQUEST_COURIER', 'zamów kuriera', 'Kurier DHL odbierze paczki w dniu nadania'), o3('REGULAR_PICKUP', 'stały odbiór', 'Masz stałą umowę na regularny odbiór')] },
    { key: 'selectedPackage', label: 'Rodzaj paczki', type: 'select', def: '', tip: 'Typ przesyłki',
      options: [BY_SELLY, o3('PACKAGE', 'paczka', 'Standardowa paczka'), o3('ENVELOPE', 'koperta', 'Przesyłka płaska/dokumenty'), o3('PALLET', 'paleta', 'Przesyłka paletowa')] },
    { key: 'shipTypes', label: 'Produkt DHL', type: 'select', def: '', adv: true, tip: 'Kod produktu DHL wg specyfikacji',
      options: [BY_SELLY, o3('AH', 'AH — krajowa standard', 'Kod produktu DHL: AH'), o3('09', '09 — do 9:00', 'Doręczenie do 9:00'), o3('12', '12 — do 12:00', 'Doręczenie do 12:00'), o3('EK', 'EK', 'Kod produktu DHL: EK'),
        o3('PI', 'PI', 'Kod produktu DHL: PI'), o3('PR', 'PR', 'Kod produktu DHL: PR'), o3('CP', 'CP', 'Kod produktu DHL: CP'), o3('CM', 'CM', 'Kod produktu DHL: CM')] },
    { key: 'services', label: 'Usługi dodatkowe', type: 'checks', adv: true, tip: 'Dodatkowe usługi DHL (płatne według cennika)',
      options: [o3('PDI', 'PDI', 'Kod usługi DHL: PDI'), o3('POD', 'potwierdzenie doręczenia (POD)', 'Potwierdzenie doręczenia'), o3('deliveryEvening', 'doręczenie wieczorem', 'Doręczenie w godzinach wieczornych'),
        o3('deliveryOnSaturday', 'doręczenie w sobotę', 'Doręczenie w sobotę'), o3('pickupOnSaturday', 'odbiór w sobotę', 'Odbiór paczki w sobotę'), o3('receiverPreaviso', 'powiadomienie odbiorcy', 'Awizo (preaviso) dla odbiorcy')] },
  ],
  orlenpaczka: [
    { key: 'box_size', label: 'Rozmiar paczki', type: 'select', def: '', tip: 'Rozmiar skrytki w punkcie Orlen Paczka',
      options: [BY_SELLY, o3('S', 'S — mała', 'Skrytka S'), o3('M', 'M — średnia', 'Skrytka M'), o3('L', 'L — duża', 'Skrytka L')] },
    { key: 'insurance', label: 'Ubezpieczenie', type: 'flag', def: false, tip: 'Dodaje ubezpieczenie paczki' },
    { key: 'transfer_description', label: 'Opis przesyłki', type: 'text', adv: true, tip: 'Krótki opis zawartości widoczny na przesyłce', ph: 'np. materiały orszakowe' },
  ],
  ups: [
    { key: 'notification_enable', label: 'Powiadomienia dla odbiorcy', type: 'flag', def: false, tip: 'UPS wyśle odbiorcy powiadomienia o przesyłce' },
    { key: 'saturday_delivery_indicator', label: 'Doręczenie w sobotę', type: 'flag', def: false, tip: 'Doręczenie przesyłki w sobotę' },
    { key: 'saturday_pickup_indicator', label: 'Odbiór w sobotę', type: 'flag', def: false, tip: 'Odbiór paczki od nadawcy w sobotę' },
  ],
};

// v2: wcześniejsze wersje zapamiętywały zgadnięte wartości domyślne (np. usługa, gabaryt) — teraz domyślnie „wg ustawień integracji”
const PARAMS_KEY = 'osa-ship-params2-';
const CACHE = {};
// ─── Parametry: stan, zapamiętanie, budowa ──────────────────────────────────

export function loadParams(key) {
  if (CACHE[key]) return CACHE[key];
  const saved = store(PARAMS_KEY + key) || {}, v = {};
  for (const d of PARAMS[key] || []) {
    const s = saved[d.key];
    v[d.key] = d.type === 'checks' ? (Array.isArray(s) ? s : []) : d.type === 'flag' ? (s == null ? !!d.def : !!s) : (s == null ? (d.def || '') : String(s));
  }
  return (CACHE[key] = v);
}
function saveParams(key) {
  const v = Object.assign({}, CACHE[key]); delete v.incomingDate;
  store(PARAMS_KEY + key, v);
}
export function buildParams(key) {
  const v = loadParams(key), out = {};
  for (const d of PARAMS[key] || []) {
    const x = v[d.key];
    if (d.type === 'checks') { if (x.length) out[d.key] = x.join(','); }
    else if (d.type === 'flag') { if (x) out[d.key] = '1'; }
    else if (d.type === 'date') out[d.key] = x || today();
    else if (x !== '' && d.key !== 'service_custom') out[d.key] = x;
  }
  if (key === 'inpost' && v.service_custom && v.service_custom.trim()) out.service = v.service_custom.trim();
  return out;
}
export function paramsText(key) {
  const v = loadParams(key), parts = [];
  for (const d of PARAMS[key] || []) {
    const x = v[d.key];
    if (d.type === 'checks') { if (x.length) parts.push(d.label + ': ' + x.map(c => (d.options.find(o => o[0] === c) || [0, c])[1]).join(', ')); }
    else if (d.type === 'flag') { if (x) parts.push(d.label); }
    else if (d.type === 'select') { const o = d.options.find(q => q[0] === x); if (x !== '' && o) parts.push(d.label + ': ' + o[1]); }
    else if (d.type === 'date') parts.push(d.label + ': ' + (x || today()));
    else if (x) parts.push(d.label + ': ' + x);
  }
  return parts.join(' · ') || 'wg ustawień integracji w Selly';
}

// Panel parametrów (w „Więcej ▾” paska kolejki) wg wzorca ustawień raportu: jednym zdaniem, co obowiązuje (i ile zmieniono);
// najczęstsze opcje z jednozdaniowym opisem, rzadsze w „Więcej opcji”. Zmiana opcji odświeża tylko podsumowanie (i licznik na przycisku).
const isDef = (d, x) => (d.type === 'checks' ? !x.length : d.type === 'flag' ? !x === !d.def : d.type === 'date' ? !x : x === (d.def || ''));
export const changedParams = (key, defs) => { const v = loadParams(key); return (defs || PARAMS[key] || []).filter(d => d.type !== 'date' && !isDef(d, v[d.key])).length; };
const SEG_MAX = 5;   // lista z najwyżej tyloma krótkimi opcjami = przełącznik segmentowy
const segLabel = o => (o[0] === '' ? 'jak w Selly' : o[1]);

function paramField(key, d, changed) {
  const v = loadParams(key), id = 'shipP-' + d.key, upd = val => { v[d.key] = val; saveParams(key); changed(); };
  const help = el('p', { class: 'ship-hint' }, d.tip);
  if (d.type === 'select' && d.options.length <= SEG_MAX) {
    const seg = segmented({ id, label: d.label, cls: 'wrap', key: 'v', value: v[d.key], options: d.options.map(o => [o[0], segLabel(o), o[0] === '' ? o[2] || BY_SELLY[2] : o[2]]),
      onChange: x => { seg.set(x); upd(x); } });
    return el('div', { class: 'ship-f ship-opt' }, el('span', { class: 'ord-f-l' }, d.label), seg, help);
  }
  if (d.type === 'select') {
    const sel = el('select', { id, 'aria-label': d.label, title: d.tip, onchange: ev => upd(ev.target.value) },
      d.options.map(o => el('option', { value: o[0], title: o[2] }, o[1])));
    sel.value = v[d.key];
    return el('label', { class: 'ship-f ship-opt' }, el('span', { class: 'ord-f-l' }, d.label), sel, help);
  }
  if (d.type === 'checks') {
    return el('fieldset', { class: 'ship-f ship-opt ship-checks', id }, el('legend', { class: 'ord-f-l' }, d.label),
      d.options.map(o => el('label', { class: 'ship-check', title: o[2] }, el('input', { type: 'checkbox', value: o[0], checked: v[d.key].includes(o[0]),
        onchange: ev => { const cur = new Set(v[d.key]); if (ev.target.checked) cur.add(o[0]); else cur.delete(o[0]); upd(d.options.map(q => q[0]).filter(c => cur.has(c))); } }), ' ' + o[1])), help);
  }
  if (d.type === 'flag') {
    return el('div', { class: 'ship-f ship-opt' }, toggleSwitch({ id, label: d.label, tip: d.tip, checked: !!v[d.key], onChange: on => upd(on) }), help);
  }
  const inp = d.type === 'date' ? dateInput({ id, label: d.label, title: d.tip, value: v[d.key], onChange: x => upd(x) }) : el('input', { type: 'text', id, 'aria-label': d.label, title: d.tip, placeholder: d.ph || null, value: v[d.key],
    oninput: ev => upd(ev.target.value) });
  return el('label', { class: 'ship-f ship-opt' }, el('span', { class: 'ord-f-l' }, d.label), inp, help);
}

/**
 * Panel „Parametry listu przewozowego” (`#shipParams`) — pokazuje go przycisk „Więcej ▾” paska kolejki. onChange(n) — po każdej zmianie
 * (n = liczba opcji różnych od ustawień integracji w Selly), żeby przycisk pokazał licznik.
 */
export function paramsPanel(key, onChange) {
  const defs = PARAMS[key] || [], main = defs.filter(d => !d.adv), adv = defs.filter(d => d.adv);
  const sum = el('p', { class: 'ship-hint ship-params-sum', id: 'shipParamsSum' }), advCount = el('span', { class: 'sum' }), inner = el('div');
  const reset = el('button', { type: 'button', class: 'secondary small', id: 'shipParamsReset', onclick: () => {
    CACHE[key] = null; store(PARAMS_KEY + key, {}); loadParams(key); build(); changed();
  } }, 'Przywróć ustawienia z Selly');
  function changed() {
    const n = changedParams(key);
    sum.textContent = n ? 'Zmienione: ' + n + ' — ' + paramsText(key) + '.' : 'Teraz: jak w ustawieniach integracji ' + courierName(key) + ' w Selly (panel nic nie zmienia).';
    sum.title = n ? 'Tyle opcji różni się od ustawień integracji w Selly — obowiązują dla wszystkich listów tworzonych stąd' : 'Nic nie zmieniono: Selly bierze usługę, gabaryt i sposób nadania z konfiguracji integracji przewoźnika';
    const a = changedParams(key, adv);
    advCount.textContent = a ? ' · zmienione: ' + a : '';
    reset.disabled = !n;
    reset.title = n ? 'Wraca do ustawień integracji w Selly (nic nie wysyłamy — Selly wypełni parametry sama)' : 'Już obowiązują ustawienia integracji w Selly';
    if (onChange) onChange(n);
  }
  function build() {
    inner.replaceChildren(
      el('div', { class: 'ship-form' }, main.map(d => paramField(key, d, changed))),
      adv.length ? el('details', { class: 'ship-more' }, el('summary', { title: 'Rzadziej potrzebne opcje tego przewoźnika' }, 'Więcej opcji', advCount),
        el('div', { class: 'ship-form' }, adv.map(d => paramField(key, d, changed)))) : null,
      el('div', { class: 'ship-params-foot' }, reset));
  }
  build();
  const node = el('section', { class: 'ship-params', id: 'shipParams', 'aria-labelledby': 'shipParamsH' },
    el('h3', { class: 'ship-params-h', id: 'shipParamsH' }, 'Parametry listu przewozowego — ' + courierName(key)),
    el('p', { class: 'ship-hint' }, 'Dotyczą wszystkich listów tworzonych stąd dla ' + courierName(key) + ' i są zapamiętywane w tej przeglądarce. „Jak w Selly” = panel nic nie wysyła, Selly bierze ustawienie z konfiguracji integracji.'),
    sum, inner);
  changed();
  return node;
}
/** InPost z usługą kurierską (wtedy brak paczkomatu nie jest błędem). */
export const isCourierService = key => key === 'inpost' && /courier/.test(buildParams('inpost').service || '');
