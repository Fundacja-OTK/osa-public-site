


import { $, el, plural, store } from '../core/ui.js?v=hcbe944f0c1e4';

const LATE_DAYS_DEFAULT = 14;

export let BOOT = null;
export const setBoot = b => { BOOT = b; };
export const hooks = {};

export const state = {
  view: 'list',
  report: null,
  requestId: 0,
  orszaki: null,
  stale: { list: true, orszaki: true },
};

export const people = n => n + ' ' + plural(n, 'osoba', 'osoby', 'osób');




export function countNotes(y, repeats, outside) {
  const out = [], st = Object.entries(outside || {}).map(([id, n]) => [statusName(id).trim(), n]);
  if (repeats) out.push(' + ', el('span', { class: 'tip', title: 'Kolejne zamówienia licencji ' + y + ' tego samego orszaku — nie zwiększają liczby orszaków. Lista: „Orszaki wg województw” → „Dane do poprawienia w Selly”.' },
    repeats + ' ' + plural(repeats, 'powtórne zamówienie', 'powtórne zamówienia', 'powtórnych zamówień')));
  const open = st.filter(([name]) => !/anulowan/i.test(name));
  if (open.length) out.push(repeats ? ', ' : ' ', el('span', { class: 'tip', title: 'Zamówienia z licencją ' + y + ' w statusach, których nie liczymy: ' + st.map(([name, n]) => name + ' — ' + n).join(', ') + '. Statusy zmienisz w „⚙ Ustawienia zaawansowane”.' },
    'bez ' + open.map(([name, n]) => n + ' „' + name + '”').join(', ')));
  return out;
}
export const orszakow = n => n + ' ' + plural(n, 'orszak', 'orszaki', 'orszaków');

export const seasonLabel = y => (y - 1) + '/' + String(y).slice(2);

export const yearsLabel = ys => (ys.length > 1 ? ys[0] + '–' + ys[ys.length - 1] : String(ys[0]));

export const orList = (xs, word) => (xs.length > 1 ? xs.slice(0, -1).join(', ') + ' ' + (word || 'lub') + ' ' + xs[xs.length - 1] : String(xs[0]));
export function year() { return parseInt($('year').value, 10); }
 

export const packsActive = ys => !!(BOOT && BOOT.packs && BOOT.packs.length && $('packsOn') && $('packsOn').checked &&
  (!ys || BOOT.packs.some(p => ys.indexOf(p.year) >= 0)));
 
export function packTip(p, y) {
  const orders = (p.orders || []).map(o => (o && o.number) || o).join(', ');
  return 'Pakiet startowy „' + (p.name || p.n) + '” na rok ' + y + ' (sezon ' + seasonLabel(y) + '). Reguła: w sezonie suma sztuk każdego składnika ze wszystkich zamówień ≥ ilość w zestawie. ' +
    'Składniki kupione osobno: ' + (p.parts || []).map(x => x.name + ' ×' + x.got + ' (w zestawie ' + x.need + ')').join(', ') +
    (orders ? '. Zamówienia: ' + orders : '') + (p.lic ? '. Ten sam rok: jest też licencja.' : '.');
}
 
export function setAdvanced(open, scroll) {
  $('moreOpts').style.display = open ? '' : 'none';
  $('optsToggle').setAttribute('aria-expanded', String(open));
  $('optsToggle').classList.toggle('on', open);
  if (open && scroll) $('optsToggle').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function selectedProducts() {
  if (!BOOT.products.length) return undefined;
  return [...$('products').querySelectorAll('input:checked')].map(c => c.value);
}
export function commonParams() {
  const statusIds = [...$('statuses').querySelectorAll('input:checked')].map(c => c.value);
  if (BOOT.statuses.length && !statusIds.length) return { error: 'Zaznacz co najmniej jeden status zamówienia w ustawieniach zaawansowanych.' };
  const out = { statusIds, products: selectedProducts() };
  if (BOOT.packs && BOOT.packs.length && !$('packsOn').checked) out.packs = false;
  if ($('placeSource') && $('placeSource').value === 'note') out.placeSource = 'note';
  return out;
}


export const canonParams = p => JSON.stringify(p, (k, v) => (Array.isArray(v) && (k === 'statusIds' || k === 'products') ? v.slice().sort()
  : v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, x) => { o[x] = v[x]; return o; }, {}) : v));
export const wojText = r => WOJ_LABEL[r.woj] || r.wojLabel || '';
export const orderUrl = id => BOOT.adminUrl + '?a=zamowienia.view&id=' + encodeURIComponent(id);
export const clientUrl = id => BOOT.adminUrl + '?a=klienci.view&id=' + encodeURIComponent(id);


export const panelOrderUrl = id => '#/zamowienia/' + encodeURIComponent(id);
export const panelClientUrl = id => '#/klienci/' + encodeURIComponent(id);
export const sellyLink = (url, title) => el('a', { class: 'btn-quiet small sel-ext', href: url, target: '_blank', rel: 'noopener', title }, '↗ Selly');
export function orderLink(id, text) {
  return el('span', { class: 'nw' }, el('a', { href: panelOrderUrl(id), class: 'order-link', title: 'Otwórz zamówienie w panelu OSA' }, text), ' ',
    sellyLink(orderUrl(id), 'Otwórz to zamówienie w panelu Selly (nowa karta)'));
}
export function clientLink(id, text) {
  return el('span', { class: 'nw' }, el('a', { href: panelClientUrl(id), title: 'Otwórz klienta w panelu OSA' }, text), ' ',
    sellyLink(clientUrl(id), 'Otwórz tego klienta w panelu Selly (nowa karta)'));
}
export function orderLinksCell(r) {
  const links = r.orderLinks || [];
  if (!links.length) return r.orders || '';
  return el('span', null, links.map((o, i) => [i ? ', ' : null,
    orderLink(o.id, o.number || o.id)]));
}

 
export const placeNote = () => !!($('placeSource') && $('placeSource').value === 'note');
export const SRC_FIELD = { town: 'miejscowość', woj: 'województwo', org: 'podmiot', kind: 'rodzaj podmiotu' };
export function srcText(r) {
  const s = (r && r.src) || {}, of = v => Object.keys(SRC_FIELD).filter(f => s[f] === v).map(f => SRC_FIELD[f]).join(', ');
  return [of('p') ? 'z komentarza do licencji w zamówieniu: ' + of('p') : '', of('p~') ? 'z komentarza do licencji, nazwa może zawierać początek adresu (brak separatora przed adresem): ' + of('p~') : '', of('n') ? 'rozpoznany z nazwy podmiotu: ' + of('n') : '', of('k~') ? 'z komentarza klienta, nazwa może zawierać początek adresu: ' + of('k~') : '', of('o') ? 'z komentarza innej pozycji tego zamówienia: ' + of('o') : '', of('k') ? 'z komentarza klienta: ' + of('k') : '',
    ...[...new Set(Object.values(s).filter(v => /^h\d+$/.test(v)))].map(v => 'z licencji z roku ' + v.slice(1) + ' tego samego klienta (to zamówienie nie ma danych): ' + of(v)),
    of('N') ? 'z notatki klienta w Selly: ' + of('N') : '', 
    of('a') ? 'z adresu zamówienia: ' + of('a') : ''].filter(Boolean).join('; ');
}
 
export function srcTag(r) {
  const vals = Object.values((r && r.src) || {});
  if (!vals.length) return null;
  const allK = vals.every(v => v !== 'a' && v !== 'N'), anyN = vals.indexOf('N') >= 0;
  return el('span', { class: 'tag', style: 'margin-left:6px', title: 'Dane orszaku ' + srcText(r) + (allK ? '.' : anyN ? '. Adres to zapas, gdy notatka klienta nie ma pola.' : '. Adres to zapas, gdy komentarz zamówienia nie podaje pola.') }, allK ? 'kom.' : anyN ? 'notatka' : 'adres');
}
 
export const nil = title => el('span', { class: 'muted lic-nil', title }, '—');
 
export function foldDesc(node) {
  if (node.dataset.fold) return node;
  node.dataset.fold = '1';
  node.classList.add('lv-desc');
  node.addEventListener('click', ev => { if (!ev.target.closest('a, button, .tip')) node.classList.toggle('open'); });
  return node;
}
 
export function rowKeys(prefix) {
  const ids = new WeakMap();
  let seq = 0;
  return r => { if (!ids.has(r)) ids.set(r, prefix + (++seq)); return ids.get(r); };
}
export const fix = { key: '', Y: 0, data: null, error: '', loading: false };
export const yesNo = (v, yes, no) => el('span', { class: 'pill ' + (v ? 'yes' : 'no'), title: v ? yes : no }, v ? '✓' : '—');
 
export const LIC_WORD = ys => (packsActive(ys) ? 'Licencja lub pakiet' : 'Licencja');
export const licPills = (flags, years, packs) => el('div', { class: 'stack' }, years.map((y, i) => {
  const pk = packs && packs[i];
  if (pk) {
    return el('span', { class: 'lp yes pk', title: packTip(pk, y) }, y + ' ✓ ' + (pk.lic ? 'licencja + pakiet' : 'pakiet'));
  }
  return el('span', { class: 'lp' + (flags[i] ? ' yes' : ''), title: flags[i] ? 'Licencja ' + y + ': kupiona' : 'Licencja ' + y + ': brak' }, y + ' ' + (flags[i] ? '✓' : '—'));
}));
 
export function contactLines(email, phone) {
  return [
    email ? el('div', { class: 'cell-sub' }, el('a', { class: 'ell', href: 'mailto:' + email, title: email }, email)) : null,
    phone ? el('div', { class: 'cell-sub' }, el('a', { href: 'tel:' + String(phone).replace(/[^\d+]/g, '') }, phone)) : null,
  ];
}
export const WOJ = [
  ['dolnoslaskie', 'dolnośląskie'], ['kujawsko-pomorskie', 'kujawsko-pomorskie'], ['lubelskie', 'lubelskie'],
  ['lubuskie', 'lubuskie'], ['lodzkie', 'łódzkie'], ['malopolskie', 'małopolskie'], ['mazowieckie', 'mazowieckie'],
  ['opolskie', 'opolskie'], ['podkarpackie', 'podkarpackie'], ['podlaskie', 'podlaskie'], ['pomorskie', 'pomorskie'],
  ['slaskie', 'śląskie'], ['swietokrzyskie', 'świętokrzyskie'], ['warminsko-mazurskie', 'warmińsko-mazurskie'],
  ['wielkopolskie', 'wielkopolskie'], ['zachodniopomorskie', 'zachodniopomorskie'], ['inne - zagranica', 'zagranica'],
];
export const WOJ_LABEL = Object.fromEntries(WOJ);
export const NO_WOJ = '';
export const UNKNOWN = '?';
export const UNLINKED = '!';

export const wojGroup = e => (WOJ_LABEL[e.woj] ? e.woj : e.woj || e.wojLabel ? UNKNOWN : NO_WOJ);

export const isOrszak = e => !!(e.reg || (e.lic && e.lic.length));

export const ORS_PREFS = 'otk-orszaki-v2';
export const MAX_SPAN = 10;
export const ors = Object.assign(
  { lic: true, span: 0, ord: false, mode: 'any', reg: true, excl: [], stEx: [], cols: { u: false, known: true }, filt: {}, late: LATE_DAYS_DEFAULT },
  store(ORS_PREFS) || {},


  { woj: null, list: 'active', sort: 'main', sortDir: 0, stOpen: false, reopen: null, stan: null, qs: null });

export function saveOrs() {
  store(ORS_PREFS, { lic: ors.lic, span: ors.span, ord: ors.ord, mode: ors.mode, reg: ors.reg, excl: ors.excl, stEx: ors.stEx,
    cols: ors.cols, filt: ors.filt, late: ors.late });
}


const ddmm = iso => (iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '');
const days = n => n + ' ' + plural(n, 'dzień', 'dni', 'dni');
 
export function cycleInfo(Y, N) {
  const L = 'licencję', rule = ' Termin liczymy wg dnia sezonu (dni od 1 lipca), np. zakup 12.11 rok po roku = 0 dni różnicy.';
  return {
    odnowil: { label: 'Odnowili ' + Y + ' w terminie', short: 'odnowił w terminie', cls: 'yes',
      tip: 'Mieli ' + L + ' ' + (Y - 1) + ' i kupili ' + Y + ' najpóźniej ' + days(N) + ' później niż rok temu (albo wcześniej).' + rule },
    pozno: { label: 'Odnowili ' + Y + ' później niż rok temu', short: 'odnowił później', cls: 'yes',
      tip: 'Mieli ' + L + ' ' + (Y - 1) + ' i kupili ' + Y + ', ale o więcej niż ' + days(N) + ' później niż rok temu.' + rule },
    czeka: { label: 'Jeszcze mają czas (' + (Y - 1) + ', bez ' + Y + ')', short: 'jeszcze ma czas', cls: '',
      tip: 'Mieli ' + L + ' ' + (Y - 1) + ', nie mają ' + Y + ', ale dziś jest najwyżej ' + days(N) + ' po dniu, w którym kupili rok temu.' + rule },
    zagrozony: { label: 'Spóźnieni — mieli ' + (Y - 1) + ', brak ' + Y, short: 'spóźniony', cls: 'warn',
      tip: 'Mieli ' + L + ' ' + (Y - 1) + ', nie mają ' + Y + ', a dziś jest już ponad ' + days(N) + ' po dniu, w którym kupili rok temu — warto się odezwać.' + rule },
    utracony1: { label: 'Nie ma ich 1 sezon (ostatnia ' + (Y - 2) + ')', short: 'brak 1 sezon', cls: 'no',
      tip: 'Ostatnia licencja z roku ' + (Y - 2) + ': nie kupili ' + (Y - 1) + ' ani ' + Y + '.' },
    utracony2: { label: 'Nie ma ich 2+ sezony (ostatnia ' + (Y - 3) + ' lub wcześniej)', short: 'brak 2+ sezony', cls: 'no',
      tip: 'Ostatnia licencja z roku ' + (Y - 3) + ' lub starsza: nie kupili ' + (Y - 2) + ', ' + (Y - 1) + ' ani ' + Y + '.' },
    odzyskany: { label: 'Wrócili w ' + Y + ' po przerwie', short: 'wrócił po przerwie', cls: 'yes',
      tip: 'Kupili ' + L + ' ' + Y + ', nie mieli ' + (Y - 1) + ', ale mieli starszą (' + (Y - 2) + ' lub wcześniej). W „Przedłużeniach” ci z licencją ' + (Y - 2) + ' są w „przedłużyło”.' },
    nowy: { label: 'Nowi w ' + Y, short: 'nowy', cls: 'yes',
      tip: 'Pierwsza licencja w danych to ' + Y + ' — wcześniej nie kupowali (w zakresie danych ze sklepu).' },
  };
}
 
export function cycleTip(st, N, todayIso) {
  if (!st) return '';
  const Y = st.y, info = cycleInfo(Y, N)[st.key];
  const bought = (y, d) => (d ? 'kupiona ' + ddmm(d) : 'kupiona (data nieznana)');
  const parts = [];
  if (st.key === 'utracony1' || st.key === 'utracony2' || st.key === 'odzyskany') parts.push('ostatnia licencja przed ' + Y + ': ' + st.last);
  else if (st.key !== 'nowy') parts.push('licencja ' + (Y - 1) + ': ' + bought(Y - 1, st.dPrev));
  parts.push(Y + ': ' + (st.dY ? 'kupiona ' + ddmm(st.dY) : st.key === 'odnowil' || st.key === 'pozno' || st.key === 'odzyskany' || st.key === 'nowy' ? 'kupiona' : 'brak'));
  if (st.key === 'czeka' || st.key === 'zagrozony') parts.push('dziś ' + ddmm(todayIso));
  const res = st.key === 'zagrozony' ? 'spóźniony ' + days(st.late)
    : st.key === 'czeka' && st.left != null ? 'termin za ' + days(st.left)
    : st.key === 'pozno' ? 'o ' + days(st.late) + ' później niż rok temu'
    : info.short;
  return parts.join('; ') + ' → ' + res + '\n\n' + info.tip;
}
 
export const cyclePill = (st, N, todayIso) => (st
  ? el('span', { class: 'pill cyc ' + (cycleInfo(st.y, N)[st.key].cls || ''), title: cycleTip(st, N, todayIso) }, cycleInfo(st.y, N)[st.key].short)
  : el('span', { class: 'muted', title: 'Bez licencji do roku wybranego u góry strony — stan odnowienia nie dotyczy' }, '—'));
 
export const todayIso = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };




export const licStatus = (e, years) => {
  if (!e.lic || !years.some(y => e.lic.indexOf(y) >= 0)) return null;
  const os = (e.licOrders || []).filter(o => !o.x && years.indexOf(o.y) >= 0);
  return os.length ? String(os[os.length - 1].st) : '?';
};

 
export const rangeYears = Y => { const ys = []; for (let y = Y - ors.span; y <= Y; y++) ys.push(y); return ys; };
export const cap = s => s.charAt(0).toUpperCase() + s.slice(1);




export function checkMenu({ id, label, title, cls, items, rerender }) {
  const btn = el('button', { type: 'button', class: cls || 'secondary', id, title, 'aria-haspopup': 'true', 'aria-expanded': 'false' },
    label, el('span', { class: 'caret', 'aria-hidden': 'true' }, '▾'));
  const pop = el('div', { class: 'menu-pop wide', role: 'group', 'aria-label': label, hidden: true });
  const wrap = el('span', { class: 'menu' }, btn, pop);
  const isOpen = () => !pop.hidden;
  const onDoc = ev => { if (!wrap.isConnected || !wrap.contains(ev.target)) close(false); };
  function close(refocus) {
    if (!isOpen()) return;
    pop.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', onDoc, true);
    if (refocus) btn.focus();
  }
  function open(focusIdx) {
    pop.replaceChildren(...items().map((it, i) => {
      const cb = el('input', { type: 'checkbox', disabled: !!it.disabled });
      cb.checked = !!it.checked;
      cb.addEventListener('change', () => { it.onChange(cb.checked); saveOrs(); ors.reopen = { id, idx: i }; rerender(); });
      return el('label', { class: 'menu-check' + (it.disabled ? ' dis' : ''), title: it.title },
        cb, el('span', null, it.label, it.note ? el('span', { class: 'menu-note' }, it.note) : null),
        it.count == null ? null : el('span', { class: 'menu-count', title: 'Ile pozycji to dotyczy' }, String(it.count)));
    }));
    pop.style.transform = '';
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    const r = pop.getBoundingClientRect(), vw = document.documentElement.clientWidth;
    let dx = 0;
    if (r.left < 8) dx = 8 - r.left;
    if (r.right + dx > vw - 8) dx = vw - 8 - r.right;
    if (dx) pop.style.transform = 'translateX(' + Math.round(dx) + 'px)';
    document.addEventListener('mousedown', onDoc, true);
    const boxes = [...pop.querySelectorAll('input')];
    const f = boxes[focusIdx || 0];
    (f && !f.disabled ? f : boxes.find(b => !b.disabled) || btn).focus();
  }
  btn.addEventListener('click', () => (isOpen() ? close(true) : open()));
  wrap.addEventListener('keydown', ev => { if (ev.key === 'Escape' && isOpen()) { ev.preventDefault(); ev.stopPropagation(); close(true); } });
  wrap.addEventListener('focusout', ev => { if (isOpen() && ev.relatedTarget && !wrap.contains(ev.relatedTarget)) close(false); });
  btn.menuOpen = open;
  return wrap;
}
export const AN_LIMIT = 50;
export const statusName = id => { const s = (BOOT.statuses || []).find(s => String(s.id) === String(id)); return s ? s.name : 'status ' + id; };
export const fmtMs = ms => { const d = new Date(ms), z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()); };






export function asCards(table, labels) {
  table.classList.add('lv-table', 'lv-cards', 'lic-cards');
  for (const tr of table.querySelectorAll(':scope > tbody > tr, :scope > tfoot > tr')) {
    if (tr.children.length !== labels.length) continue;
    [...tr.children].forEach((td, i) => { if (labels[i]) td.dataset.label = labels[i]; });
  }
  return table;
}
//osa:he8a737822620
