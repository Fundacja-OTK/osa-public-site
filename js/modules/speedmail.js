




import { $, el } from '../core/ui.js?v=hcbe944f0c1e4';
import { askConfirm } from '../core/confirm.js?v=hf025088611f5';
import { go, addLeaveGuard } from '../core/router.js?v=h33e912fb8931';
import { S, SM, ensure, plan, skeleton, loadError, notice, jobCard, liveCtl, liveStop, resumeRetries, SLOW_MS, zapas, timeOf, save, reload } from './speedmailKit.js?v=h0739fece8fbc';
import { importRetry } from '../core/preload.js?v=ha4b14720bd97';
import { viewOrders } from './speedmailZam.js?v=he627cd26f641';


const LAZY = {
  stan: [() => import('./speedmailStan.js?v=h3f04c79196aa'), m => m.viewStock],
  paczki: [() => import('./speedmailPaczki.js?v=h0f17e9dd7563'), m => m.viewBatches],
  tempo: [() => import('./speedmailTempo.js?v=hc0e0cf612636'), m => m.viewPace],
  ustawienia: [() => import('./speedmailUst.js?v=hc732d8a2421f'), m => { settingsDirty = m.settingsDirty; return m.viewSettings; }],
};
const tabLoading = {};
const VIEWS = { zamowienia: viewOrders };
let settingsDirty = () => false;

const TABS = [
  ['zamowienia', 'Zamówienia', 'Wszystkie otwarte zamówienia z podpowiedzią, kto je pakuje — SpeedMail czy my — i dlaczego. Stąd przekazujesz zamówienia do SpeedMail.', viewOrders, []],
  ['stan', 'Stan w SpeedMail', 'Ile towaru ma SpeedMail (wysłane + dosyłki − zlecone ± korekty), na ile dni wystarczy i co wymaga dosyłki', null, ['list']],
  ['paczki', 'Paczki zleceń', 'Paczki zamówień przekazane do SpeedMail: plik Excel, statusy w Selly, anulowanie zlecenia', null, ['list']],
  ['tempo', 'Tempo sprzedaży', 'Sprzedaż narastająco wobec prognozy — sygnał do dodruku albo zmiany ceny', null, ['pace', 'hist']],
  ['ustawienia', 'Ustawienia', 'Lista produktów SpeedMail, rozbicia zestawów, terminy sezonu, formy dostawy, statusy, progi alertów, prognozy', null, ['hist']],
];

const OLD = { kandydaci: 'zamowienia', podzial: 'zamowienia', plik: 'paczki', zatwierdz: 'paczki', historia: 'paczki' };
const tabOf = k => TABS.find(t => t[0] === k);

function counts() {
  const out = {}, p = plan();
  if (p) out.zamowienia = p.rows.filter(r => r.result === 'sm').length;
  if (S.d) out.stan = SM.stockRows(S.d.v.cfg, S.d.v.totals, S.d.v.today).filter(r => r.level === 'red' || r.level === 'stop' || r.presaleAlert).length;
  if (S.list) out.paczki = S.list.v.batches.length;
  return out;
}
const COUNT_TIP = { zamowienia: 'zamówienia, które wg reguł idą do SpeedMail', stan: 'produkty z czerwonym alertem', paczki: 'przekazane paczki zleceń' };

 
function zapasBar(z) {
  const back = new Date(); back.setUTCHours(24, 5, 0, 0);
  return el('div', { class: 'notice warn', id: 'smZapas', role: 'status' },
    el('strong', null, 'Baza panelu ma przerwę. '), 'Widzisz paczki i stany z kopii z ' + timeOf(z.copyMs) + ', a zamówienia prosto z Selly. ',
    z.file ? 'Możesz pobrać plik zapisanej paczki i oznaczyć ją jako przesłaną. Jeśli ktoś zmieniał ją tuż przed przerwą, najpierw go zapytaj. ' : z.why + ' ',
    'Nowe paczki, anulowanie i zmiany stanów wrócą razem z bazą' + (z.limit ? ', zwykle do ' + timeOf(back.getTime()) : '') + '. Ekran odświeży się sam.',
    el('details', { class: 'fold', id: 'smZapasWhy' }, el('summary', null, el('span', null, 'Dlaczego nie można przekazać nowych zamówień?')),
      el('p', null, 'Panel nie może teraz sprawdzić, czy ktoś nie przekazał tych zamówień tuż przed przerwą. Klient mógłby dostać dwie paczki.' + (z.unsure ? ' Dlatego na liście nie ma też ' + z.unsure + ' zamówień, które ktoś wtedy zmieniał.' : '')),
      z.from ? el('p', null, 'Lista obejmuje zamówienia złożone od ' + z.from.slice(8, 10) + '.' + z.from.slice(5, 7) + '.') : null));
}

 
function waitBar(w) {
  const unlock = async () => {
    if (!await askConfirm('W czasie przerwy ktoś mógł pobrać i wysłać plik starszej paczki. Jeśli wyślesz ją jeszcze raz, klienci dostaną po dwie paczki. Najpierw zapytaj osoby, które wtedy pracowały.',
      { title: 'Odblokować starsze paczki?', confirmLabel: 'Odblokuj', danger: true })) return;
    if (await save('sm:zapasUnlock', { confirm: true }, 'Starsze paczki odblokowane')) await reload('init', 'list');
  };
  return el('div', { class: 'notice warn', id: 'smZapasWait', role: 'status' }, el('strong', null, 'Starsze paczki czekają. '),
    w.sinceMs ? 'Po przerwie bazy panel nie wie jeszcze, które pliki już pobrano. Sprawdza to sam co minutę. Nowe paczki działają. '
      : 'Wpis z przerwy bazy jest nieczytelny' + (w.bad.length ? ' (paczka nr ' + w.bad.join(', ') + ')' : '') + ', więc ktoś mógł już pobrać plik. ',
    S.d.v.isAdmin ? el('button', { type: 'button', class: 'secondary', id: 'smZapasUnlock', write: 'admin', title: 'Tylko gdy wiesz, że w czasie przerwy nikt nie wysłał tych paczek', onclick: unlock }, 'Odblokuj…') : 'Odblokować może administrator.');
}

 
function render() {
  const root = $('smBody');
  if (!root) return;
  try { draw(root); } catch (e) {
    console.error(e);
    root.replaceChildren(notice('error', 'Nie udało się pokazać danych SpeedMail (' + String((e && e.message) || e).slice(0, 120) + '). ',
      el('button', { type: 'button', class: 'secondary', id: 'smDrawRetry', onclick: () => { S.d = null; S.list = null; S.pace = null; S.hist = null; ensure('init', true); for (const k of (tabOf(S.view) || [])[4] || []) ensure(k, true); render(); } }, 'Spróbuj ponownie')));
  }
}
function draw(root) {
  const nav = $('smNav');
  const c = counts();
  nav.replaceChildren(...TABS.map(([k, label, tip]) => el('a', { href: '#/speedmail/' + k, 'aria-current': S.view === k ? 'page' : null,
    title: tip + (c[k] != null ? '\n\nLiczba w nawiasie: ' + COUNT_TIP[k] : '') }, label + (c[k] ? ' (' + c[k] + ')' : ''))));

  const a = document.activeElement, keep = a && a.id && root.contains(a) ? { id: a.id, s: a.selectionStart, e: a.selectionEnd } : null;


  const scrolls = [...root.querySelectorAll('[data-keep-scroll][id]')].map(n => [n.id, n.scrollTop, n.scrollLeft]).filter(x => x[1] || x[2]);

  const dlg0 = $('smDlg'), typed = dlg0 && S.dlg && dlg0.__for === S.dlg ? [...dlg0.querySelectorAll('input[id], select[id]')].map(n => [n.id, n.type === 'checkbox' ? n.checked : n.value]) : [];
  const parts = [], z = zapas();
  $('modSm').classList.toggle('sm-zapas', !!z);
  if (z) parts.push(zapasBar(z));
  if (!z && S.d && S.d.v.zapasWait) parts.push(waitBar(S.d.v.zapasWait));
  const err = loadError('init', 'zamówienia i stan SpeedMail');
  if (err) parts.push(err);
  if (!S.d) {
    if (!err) {
      if (S.loading.init && Date.now() - S.since.init >= SLOW_MS) parts.push(el('div', { class: 'notice info', id: 'smSlow', role: 'status', title: 'Gdy serwer główny nie odpowie w ciągu 20 s, panel pokaże błąd z przyciskiem „Spróbuj ponownie” i sam ponowi pobranie' }, 'Serwer odpowiada wolniej niż zwykle — wciąż pobieram dane SpeedMail…'));
      parts.push(skeleton(8));
    }
    root.replaceChildren(...parts); return;
  }

  if (S.skipNote && !(S.view === 'paczki' && S.query.get('paczka') === String(S.skipNote.no))) parts.push(el('div', { id: 'smSkipNote' }, notice('info', S.skipNote.text, el('a', { href: '#/speedmail/paczki?paczka=' + S.skipNote.no, title: 'Otwórz paczkę — tam jednym przyciskiem anulujesz te zlecenia, żeby towar wrócił na stan' }, 'Otwórz paczkę'), ' ',
    el('button', { type: 'button', class: 'link', onclick: () => { S.skipNote = null; render(); } }, 'Zamknij'))));
  if (S.err) parts.push(notice('error', S.err, ' ', el('button', { type: 'button', class: 'link', onclick: () => { S.err = ''; render(); } }, 'Zamknij')));

  if (S.job) parts.push(S.view === 'paczki' ? el('div', { class: 'sm-modal', id: 'smJobModal' }, jobCard()) : jobCard());
  const cfgOk = S.d.v && S.d.v.cfg && Array.isArray(S.d.v.cfg.products);
  if (!cfgOk) { parts.push(notice('error', 'Serwer zwrócił niepełne dane SpeedMail (brak ustawień produktów). Odśwież stronę; jeśli problem wraca, sprawdź wdrożenie backendu.')); root.replaceChildren(...parts); return; }
  const view = VIEWS[S.view];
  if (!view) {
    const k = S.view;
    if (tabLoading[k] === 'error') {
      parts.push(notice('error', 'Nie udało się wczytać zakładki — sprawdź połączenie z internetem. ', el('button', { type: 'button', class: 'secondary', id: 'smTabRetry', onclick: () => { tabLoading[k] = null; render(); } }, 'Spróbuj ponownie')));
      root.replaceChildren(...parts); return;
    }
    parts.push(skeleton(6)); root.replaceChildren(...parts);
    if (!tabLoading[k]) {
      tabLoading[k] = 'loading';
      importRetry(LAZY[k][0], import.meta.url).then(LAZY[k][1]).then(fn => { VIEWS[k] = fn; tabLoading[k] = null; }, e => { console.error(e); tabLoading[k] = 'error'; })
        .then(() => { if (S.view === k) render(); });
    }
    return;
  }
  parts.push(view());
  root.replaceChildren(...parts);
  const dlg = $('smDlg');
  if (dlg) dlg.__for = S.dlg;
  for (const [id, v] of dlg ? typed : []) {
    const n = $(id);
    if (!n || (n.type === 'checkbox' ? n.checked : n.value) === v) continue;
    if (n.type === 'checkbox') n.checked = v; else n.value = v;
    n.dispatchEvent(new Event('change'));
  }
  for (const [id, top, left] of scrolls) { const n = $(id); if (n && n.hasAttribute('data-keep-scroll')) { n.scrollTop = top; n.scrollLeft = left; } }
  if (keep) { const n = $(keep.id); if (n && n !== document.activeElement) { n.focus({ preventScroll: true }); try { if (keep.s != null) n.setSelectionRange(keep.s, keep.e); } catch (e) {  } } }
}
S.rerender = render;

addLeaveGuard(hash => (S.view === 'ustawienia' && settingsDirty() && !String(hash || '').startsWith('#/speedmail/ustawienia') ? 'W ustawieniach SpeedMail są niezapisane zmiany. Wyjść i je odrzucić?' : null));

let root = null;
export default {
  id: 'speedmail',
  title: 'Wysyłka SpeedMail',
  routes: TABS.map(t => t[0]).concat(Object.keys(OLD)),
  mount(host, params) {
    if (!root) { root = host; host.replaceChildren(el('div', { id: 'modSm' }, el('nav', { class: 'viewnav wh-views', id: 'smNav', 'aria-label': 'Zakładki wysyłki SpeedMail' }), el('div', { id: 'smBody' }))); }
    const v = params && params.view;
    if (OLD[v]) { go('/speedmail/' + OLD[v], { replace: true }); return; }
    if (!tabOf(v)) { go('/speedmail/' + (tabOf(S.view) ? S.view : 'zamowienia'), { replace: true }); return; }
    if (S.view !== v) S.dlg = null;
    S.view = v; S.query = (params && params.query) || new URLSearchParams();
    S.nav = (S.nav || 0) + 1;

    ensure('init');
    for (const k of tabOf(v)[4]) ensure(k);
    if (v === 'zamowienia') liveCtl().start(); else liveStop();
    S.mounted = true;
    resumeRetries();
    render();
  },
  unmount() { S.mounted = false; liveStop();  },
};
//osa:h38bc0b7ca225
