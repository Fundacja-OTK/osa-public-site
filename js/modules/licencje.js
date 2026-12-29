// Moduł „Licencje”: raport licencji członkowskich — przedłużenia, orszaki wg województw, anomalie, dziennik zmian.
// Trasy: #/licencje (lista przedłużeń), #/licencje/orszaki (orszaki wg województw — licencjeOrszaki.js, wczytywany przy pierwszym wejściu),
// #/licencje/vouchery (vouchery wg województw — licencjeVouchery.js), #/licencje/orszak/<ok> (karta orszaka z osią lat — licencjeOrszak.js,
// wczytywany dopiero przy wejściu na kartę). Ten plik: szablon, ustawienia, pobieranie i kontrakt modułu.
import { $, el, plural, debounce, store, pageError } from '../core/ui.js?v=121f734f';
import { api } from '../core/client.js?v=121f734f';
import { loadingBox } from '../core/ui.js?v=121f734f';
import { BOOT, setBoot, hooks, state, seasonLabel, year, setAdvanced, commonParams, canonParams, fix, MAX_SPAN, ors, saveOrs, fmtMs, placeNote, foldDesc } from './licencjeWspolne.js?v=121f734f';
import { render, setQuery } from './licencjeLista.js?v=121f734f';
import { initChanges } from './licencjeZmiany.js?v=121f734f';

const TEMPLATE = `
<div id="notices"></div>

<section class="card" id="cardChanges" aria-label="Aktualność danych i zmiany" hidden>
  <div class="data-bar">
    <div class="meta">
      <span class="dot" id="dataDot" aria-hidden="true"></span>
      <div>
        <h2>Dane ze sklepu</h2>
        <div class="muted small" id="dataInfo">—</div>
      </div>
    </div>
    <button type="button" class="secondary" id="refreshBtn" title="Pobierz ze sklepu nowe i zmienione zamówienia (oraz notatki klientów, jeśli starsze niż godzina)">↻ Odśwież dane</button>
  </div>
  <div id="dataMsg" role="status" aria-live="polite"></div>
  <details class="fold" id="changesDet">
    <summary id="changesSummary"><span>Co się zmieniło</span> <span class="sum" id="changesSum">sprawdzam…</span></summary>
    <div class="changes-tools"><span class="seg wrap" role="group" aria-label="Od kiedy" id="changesRange"></span></div>
    <div id="changesBody"><div class="loading"><div class="line"><span class="spinner"></span>Sprawdzam zmiany…</div></div></div>
  </details>
</section>

<nav class="viewnav" aria-label="Widok raportu" id="viewnav" hidden>
  <a href="#/licencje" data-view="list">Przedłużenia licencji</a>
  <a href="#/licencje/orszaki" data-view="orszaki">Orszaki wg województw</a>
  <a href="#/licencje/vouchery" data-view="vouchery" title="Kody voucherów (kupony Selly): wydane, wykorzystane i kwota wg województw">Vouchery wg województw</a>
</nav>
<p class="intro" id="intro"></p>

<div id="settings" hidden>
  <section class="settingsbar" aria-label="Ustawienia raportu">
    <div class="field-inline">
      <span class="label" id="yearLabel">Rok licencji</span>
      <span class="field-inline" id="fromWrap" hidden>
        <span class="muted small">od</span>
        <div class="year" role="group" aria-label="Od roku licencji">
          <button type="button" id="fromPrev" aria-label="Wcześniejszy rok początkowy">‹</button>
          <input type="number" id="yearFrom" min="2000" max="2100" aria-label="Od roku licencji" title="Pierwszy rok licencji w zestawieniu — każdy rok od tego do roku „do” to osobna kolumna tabeli">
          <button type="button" id="fromNext" aria-label="Późniejszy rok początkowy">›</button>
        </div>
        <span class="muted small">do</span>
      </span>
      <div class="year" role="group" aria-labelledby="yearLabel">
        <button type="button" id="yearPrev" aria-label="Poprzedni rok">‹</button>
        <input type="number" id="year" min="2000" max="2100" aria-labelledby="yearLabel" title="Rok licencji (licencja na rok R obowiązuje od 1 lipca R−1). W widoku orszaków: ostatni rok zakresu i sezon zamówień">
        <button type="button" id="yearNext" aria-label="Następny rok">›</button>
      </div>
    </div>
    <div class="muted small" id="seasonHint"></div>
    <span class="sp"></span>
    <!-- Jeden przycisk i jeden panel na wszystkie opcje zaawansowane. Panel pokazywany przez style.display
         (nie <details> ani atrybut hidden) — w Chrome na stronie Apps Script panel się nie rozwijał. -->
    <button type="button" class="secondary" id="optsToggle" aria-expanded="false" aria-controls="moreOpts"
      title="Kogo liczymy, które produkty są licencją, które statusy zamówień są zakupem">⚙ Ustawienia zaawansowane <span class="caret" aria-hidden="true">▾</span></button>
  </section>
  <div id="moreOpts" style="display:none">
    <div class="opts-box">
      <div id="orsOpts"></div>
      <div class="opts-grid">
        <div class="field">
          <span class="label">Które produkty liczą się jako licencja członkowska</span>
          <p class="muted small" id="productsHint"></p>
          <div class="products" id="products"></div>
          <button type="button" class="secondary small" id="productReset" style="margin-top:8px">Przywróć domyślne</button>
        </div>
        <div class="field" id="packsField" hidden>
          <span class="label">Pakiety startowe</span>
          <label title="Przed licencjami organizatorzy kupowali pakiet startowy (zestaw: śpiewniki + korony). Po włączeniu pakiet z roku R liczy się tak samo jak licencja na rok R — w tabelach ma znacznik „pakiet”. Dotyczy tylko lat do 2024: od 2025 jako licencja liczy się wyłącznie licencja."><input type="checkbox" id="packsOn" checked> Licz pakiet startowy jak licencję z tego roku (dawna forma, lata do 2024)</label>
          <p class="muted small" id="packsHint"></p>
        </div>
        <div class="field">
          <span class="label">Źródło danych orszaku</span>
          <label class="tip" for="placeSource" title="Skąd bierzemy województwo, miejscowość i rodzaj podmiotu orszaku. Komentarz do zamówienia (domyślnie): komentarz do licencji w zamówieniu, potem komentarz klienta, a gdy brak — adres zamówienia. Notatka klienta w Selly: dane z notatki na karcie klienta; gdy notatka nie ma pola — tylko adres zamówienia (komentarz jest pomijany). Podmiotu notatka nie zawiera, więc zawsze pochodzi z zamówienia. Uwaga: notatki bywają nieaktualne.">Źródło:
            <select id="placeSource" aria-describedby="placeSourceHint"><option value="comment">Komentarz do zamówienia (domyślnie)</option><option value="note">Notatka klienta w Selly</option></select></label>
          <p class="muted small" id="placeSourceHint">Zmienia województwa, miejscowości i rodzaje podmiotów w liczbach i tabelach. Notatki klientów bywają nieaktualne — zwykle trafniejszy jest komentarz do zamówienia.</p>
        </div>
        <div class="field">
          <span class="label">Które zamówienia liczą się jako zakup</span>
          <p class="muted small">Zaznaczone statusy zamówień. Domyślnie bez anulowanych, zwrotów i nieopłaconych.</p>
          <div class="statuses" id="statuses"></div>
          <button type="button" class="secondary small" id="statusReset" style="margin-top:8px">Przywróć domyślne</button>
        </div>
      </div>
    </div>
  </div>
</div>

<section class="view-stack" aria-live="polite" id="cardList" hidden>
  <div id="resultList"><div class="loading"><div class="line"><span class="spinner"></span>Przygotowuję raport…</div></div></div>
</section>
<section class="view-stack" id="cardOrszak" aria-live="polite" hidden><div id="resultOrszak"></div></section>
<section class="view-stack" id="cardOrszaki" hidden>
  <div id="resultOrszaki"><div class="loading"><div class="line"><span class="spinner"></span>Przygotowuję zestawienie…</div></div></div>
</section>
`;
function init() {
  $('year').value = BOOT.year;

  for (const s of BOOT.statuses) {
    const cb = el('input', { type: 'checkbox', value: s.id });
    cb.checked = s.counted;
    cb.addEventListener('change', settingsChanged);
    $('statuses').append(el('label', null, cb, s.name));
  }
  if (!BOOT.statuses.length) $('statuses').append(el('p', { class: 'muted small' }, 'Lista statusów pojawi się po pierwszej synchronizacji z Selly.'));
  renderProducts();
  renderPacksField();

  const onYear = () => {
    const y = year();
    if (!(y >= 2000 && y <= 2100)) return;
    updateTexts();
    // Lista przedłużeń liczy się na serwerze; zestawienie orszaków ma już wszystkie lata — liczy się od razu
    state.stale.list = true;
    if (state.view === 'list') scheduleRun();
    else if (state.orszaki) hooks.renderOrszaki();
  };
  $('year').addEventListener('input', onYear);
  $('yearPrev').addEventListener('click', () => { $('year').value = year() - 1; onYear(); });
  $('yearNext').addEventListener('click', () => { $('year').value = year() + 1; onYear(); });
  // Zakres lat licencji (widok orszaków): „od” zapamiętujemy jako liczbę lat wstecz, więc przesuwa się razem z „do”
  const setFrom = v => {
    if (!(v >= 2000 && v <= 2100)) return;
    ors.span = Math.max(0, Math.min(MAX_SPAN, year() - v));
    saveOrs();
    updateTexts();
    if (state.orszaki) hooks.renderOrszaki();
  };
  $('yearFrom').addEventListener('change', () => setFrom(parseInt($('yearFrom').value, 10)));
  $('fromPrev').addEventListener('click', () => setFrom(year() - ors.span - 1));
  $('fromNext').addEventListener('click', () => setFrom(year() - ors.span + 1));
  // W Chrome (strona Apps Script) kliknięcie nie docierało do przycisku, w Firefoksie tak. Dlatego reagujemy też na
  // puszczenie przycisku myszy w obszarze przycisku (faza przechwytywania na dokumencie) — działa, nawet gdy
  // coś przykrywa przycisk albo zdarzenie „click” nie powstanie. „click” tuż po obsłużonym pointerup to to samo kliknięcie — pomijamy.
  let advSkipClick = 0;
  const toggleAdv = how => {
    setAdvanced($('moreOpts').style.display === 'none');
    if (how) console.info('Ustawienia zaawansowane: przełączone przez', how);
  };
  // Autodiagnostyka (Chrome: „klikam, podświetla się, i nic”): gdy kliknięcie miało otworzyć panel, a po chwili
  // panelu nie widać — komunikat na stronie z kolejnością zdarzeń i stanem panelu (do przekazania administratorowi)
  const advLog = [];
  let advWant = null;
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    $('optsToggle').addEventListener(t, () => {
      if (t === 'pointerdown' || (t === 'click' && advWant === null)) {
        advWant = $('moreOpts').style.display === 'none';
        advLog.length = 0;
        setTimeout(advCheck, 500);
      }
      advLog.push(t);
    }, true);
  }
  function advCheck() {
    const want = advWant;
    advWant = null;
    if (!want) return;
    const p = $('moreOpts'), r = p.getBoundingClientRect(), cs = getComputedStyle(p);
    const open = $('optsToggle').getAttribute('aria-expanded') === 'true';
    if (open && r.height > 20 && cs.visibility !== 'hidden' && Number(cs.opacity) > 0) return;
    const top = document.elementFromPoint(Math.max(1, r.left + 20), Math.min(Math.max(1, r.top + 20), innerHeight - 2));
    pageError('Diagnostyka „Ustawienia zaawansowane”: otwarte=' + open + ', zdarzenia=' + advLog.join('>') +
      ', display=' + cs.display + ', styl=' + (p.getAttribute('style') || '-') + ', wysokość=' + Math.round(r.height) +
      ', góra=' + Math.round(r.top) + ', okno=' + innerWidth + '×' + innerHeight +
      ', zawartość=' + (p.firstElementChild ? p.firstElementChild.className + ':' + getComputedStyle(p.firstElementChild).display : '-') +
      ', na wierzchu=' + (top ? top.tagName.toLowerCase() + (top.id ? '#' + top.id : '') + (top.className ? '.' + String(top.className).split(' ')[0] : '') : '-'));
  }
  $('optsToggle').addEventListener('click', () => {
    if (Date.now() - advSkipClick < 400) { advSkipClick = 0; return; }
    toggleAdv();
  });
  document.addEventListener('pointerup', ev => {
    if (ev.button !== 0) return;
    const b = $('optsToggle'), r = b.getBoundingClientRect();
    if (!r.width || ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) return;
    if (!b.contains(ev.target)) console.warn('Przycisk „Ustawienia zaawansowane” przykrywa:', ev.target);
    advSkipClick = Date.now();
    toggleAdv(b.contains(ev.target) ? '' : 'pointerup (przykryty)');
  }, true);
  $('statusReset').addEventListener('click', () => {
    for (const cb of $('statuses').querySelectorAll('input')) cb.checked = BOOT.statuses.find(s => s.id === cb.value).counted;
    settingsChanged();
  });
  $('productReset').addEventListener('click', () => {
    for (const cb of $('products').querySelectorAll('input')) cb.checked = BOOT.products.find(p => p.code === cb.value).counted;
    settingsChanged();
  });

  foldDesc($('intro'));   // telefon: opis widoku w jednej linii, dotknięcie rozwija
  renderBanners(BOOT.sync);
  initChanges();
}
function renderPacksField() {
  const ps = $('placeSource');
  if (store('otk-place-src') === 'note') ps.value = 'note';
  ps.addEventListener('change', () => { store('otk-place-src', ps.value); updateTexts(); settingsChanged(); });
  if (!BOOT.packs || !BOOT.packs.length) return;
  $('packsField').hidden = false;
  $('packsOn').addEventListener('change', settingsChanged);
  $('packsHint').replaceChildren(
    'Orszak ma pakiet na rok R, gdy w sezonie R (1 lipca R−1 – 30 czerwca R) suma sztuk każdego składnika ze wszystkich jego zamówień ' +
    'jest co najmniej taka jak w zestawie — także gdy składniki kupił osobno. Pakiety: ' +
    BOOT.packs.map(p => p.year + ' — ' + p.name).join('; ') + '. Definicje: zakładka „Pakiety startowe” w arkuszu danych. ' +
    'Pakiety to dawna forma (do 2024) — od 2025 jako licencja liczy się wyłącznie licencja.');
}
/** Produkty licencji pogrupowane wg roku; bez roku — osobno, z informacją, gdzie go uzupełnić. */
function renderProducts() {
  $('productsHint').replaceChildren(
    'Licencje rozpoznajemy po ', el('b', null, 'kodzie producenta'), ' zaczynającym się od „' + BOOT.codePrefix + '”. ',
    'Rok licencji odczytujemy z nazwy produktu (np. „Licencja Członkowska 2025”) albo z kodu. ',
    'Błędny lub brakujący rok popraw w arkuszu danych (zakładka „Produkty licencji”). Pole wyboru zmienia ustawienie tylko na tej stronie.');
  const box = $('products');
  box.replaceChildren();
  if (!BOOT.products.length) {
    box.append(el('p', { class: 'muted small' }, 'Lista produktów pojawi się po pierwszej synchronizacji z Selly.'));
    $('productReset').hidden = true;
    return;
  }
  const groups = new Map();
  for (const p of BOOT.products) {
    const k = p.year || 0;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  for (const y of [...groups.keys()].sort((a, b) => (b || -1) - (a || -1))) {
    const items = groups.get(y).map(p => {
      const cb = el('input', { type: 'checkbox', value: p.code, disabled: !y });
      cb.checked = !!y && p.counted;
      cb.addEventListener('change', settingsChanged);
      return el('label', { title: y ? '' : 'Bez roku licencji produkt się nie liczy' }, cb, p.name || '(bez nazwy)', ' ', el('code', null, p.code));
    });
    box.append(el('div', { class: 'pgroup' + (y ? '' : ' noyear') },
      el('b', null, y ? String(y) : 'bez roku'),
      el('div', null, items, y ? null : el('p', { class: 'small muted' }, 'Nie liczą się — uzupełnij „Rok licencji” w arkuszu danych.'))));
  }
}
function settingsChanged() {
  state.stale.list = state.stale.orszaki = true;
  scheduleRun();
}

function setView(view) {
  state.view = view;
  if (view !== 'orszak') store('otk-view', view);
  for (const b of $('viewnav').querySelectorAll('a')) { if (b.dataset.view === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  $('cardList').hidden = view !== 'list';
  $('cardOrszaki').hidden = view !== 'orszaki';
  // karta orszaka: bez paska ustawień i opisu (liczy się z tymi samymi ustawieniami co lista orszaków); własny pasek „← Orszaki”
  $('cardOrszak').hidden = view !== 'orszak';
  $('settings').hidden = $('intro').hidden = view === 'orszak';
  if (view === 'orszak') { if (state.lastSync) renderBanners(state.lastSync); showCard(); return; }
  $('yearLabel').textContent = view === 'list' ? 'Rok licencji' : 'Lata licencji';
  $('fromWrap').hidden = view !== 'orszaki';
  $('orsOpts').style.display = view === 'orszaki' ? '' : 'none';
  updateTexts();
  if (state.lastSync) renderBanners(state.lastSync);
  if (state.stale[view]) run();
  else if (view === 'orszaki' && state.orszaki) hooks.renderOrszaki(); // rok mógł się zmienić w drugim widoku
}

function updateTexts() {
  const y = year();
  $('intro').textContent = state.view === 'list'
    ? 'Lista osób, które miały licencję w ' + (y - 2) + ' lub ' + (y - 1) +
      ' — z informacją, czy kupiły już licencję na ' + y + '. Osoby rozpoznajemy po adresie e-mail z zamówienia w sklepie.'
    : 'Ile orszaków w każdym województwie ma licencję z wybranych lat — zakres „od–do” ustawiasz powyżej, każdy rok to osobna kolumna. ' +
      (placeNote() ? 'Województwo, miejscowość i rodzaj podmiotu pochodzą z notatki klienta w Selly (ustawienie „Źródło danych orszaku”), a gdy notatka nie ma pola — z adresu zamówienia; podmiot — z komentarza zamówienia. Notatki bywają nieaktualne. Licencje bez tych danych — w „Dane do poprawienia w Selly”.' : 'Województwo, miejscowość, podmiot i rodzaj podmiotu pochodzą z komentarza do licencji w zamówieniu (pozycja licencji), potem z komentarza klienta, a gdy ich brak — z adresu zamówienia (nie z notatki klienta). Licencje bez tych danych — w „Dane do poprawienia w Selly”.');
  $('yearFrom').value = y - ors.span;
  $('fromNext').disabled = ors.span === 0;
  $('seasonHint').textContent = state.view === 'list'
    ? 'Sezon ' + seasonLabel(y) + ' (1 lip ' + (y - 1) + ' – 30 cze ' + y + ')' + (y === BOOT.year ? ' · bieżący' : '') +
      ' · porównanie z licencjami ' + (y - 2) + ' i ' + (y - 1)
    : (ors.span + 1) + ' ' + plural(ors.span + 1, 'rok', 'lata', 'lat') + ' licencji' +
      ' · sezon ' + seasonLabel(y) + (y === BOOT.year ? ' (bieżący)' : '');
}
const STALE_MS = 36 * 60 * 60 * 1000;

function renderBanners(s) {
  state.lastSync = s;
  const stale = s.phase === 'inc' && s.lastRunMs && Date.now() - s.lastRunMs > STALE_MS;
  if ($('dataInfo')) {
    $('dataInfo').textContent = s.phase === 'inc'
      ? 'stan sklepu z ' + (s.dataUntil || '—') + (s.clientsAt ? ' · notatki klientów: ' + s.clientsAt : '')
      : 'Trwa pierwsze pobieranie danych';
    $('dataDot').className = 'dot' + (s.lastError ? ' err' : stale || s.phase !== 'inc' ? ' stale' : '');
    // kropka = stan danych jednym spojrzeniem; to samo słowami w podpowiedzi (na telefonie: w tekście obok)
    $('dataDot').parentNode.title = s.lastError ? 'Ostatnia synchronizacja ze sklepem nie powiodła się — dane mogą być nieaktualne'
      : s.phase !== 'inc' ? 'Trwa pierwsze pobieranie danych ze sklepu' : stale ? 'Dane nie były aktualizowane od ponad 36 godzin' : 'Dane aktualne — synchronizacja ze sklepem działa';
  }
  const box = $('notices');
  box.replaceChildren();
  if (stale) {
    box.append(el('div', { class: 'notice warn', role: 'alert' },
      el('b', null, 'Dane nie były aktualizowane od ' + fmtMs(s.lastRunMs) + '. '),
      'Spróbuj „↻ Odśwież dane”. Jeśli to nie pomaga, automatyczna synchronizacja mogła przestać działać — daj znać administratorowi (wyzwalacz czasowy w projekcie backendu).'));
  }
  if (s.phase === 'full') {
    box.append(el('div', { class: 'notice warn' },
      el('b', null, 'Trwa pierwsze pobieranie danych ze sklepu. '),
      'Raport może być jeszcze niepełny — odśwież stronę za kilka–kilkanaście minut ' +
      '(pobrano zamówienia od ' + s.from.slice(0, 10) + (s.progress ? ' do ' + s.progress.slice(0, 10) : '') + ').'));
  } else if (s.clientsPending && state.view === 'orszaki') {
    box.append(el('div', { class: 'notice warn' },
      el('b', null, 'Trwa pobieranie notatek klientów (województwa). '),
      'Zestawienie może być jeszcze niepełne' + (s.clients ? ' — pobrano ' + s.clients + ' klientów' : '') + '. Odśwież stronę za kilka minut.'));
  }
  if (s.lastError) {
    box.append(el('div', { class: 'notice warn' },
      el('b', { class: 'tip', title: 'Szczegóły: ' + s.lastError }, 'Ostatnie pobranie danych ze sklepu nie powiodło się'), ' (' + s.lastErrorAt + '). ',
      'Raport pokazuje dane z ostatniego udanego pobrania; panel ponawia sam co kilka minut. Gdy ten pasek nie znika przez godzinę, daj znać administratorowi.'));
  }
  renderHealth(s.health, box);
}

// Health check backendu (Health.gs): problemy z danymi z Selly. Błąd synchronizacji i nieaktualne dane
// mają własne paski wyżej. Ostrzeżenia można ukryć (zapamiętane per problem), awarii nie.
const DISMISS_KEY = 'osa-dismissed';
function renderHealth(h, box) {
  if (!h || !h.issues) return;
  const dismissed = store(DISMISS_KEY) || {};
  for (const i of h.issues) {
    if (i.id === 'sync-error' || i.id === 'stale') continue;
    if (i.level !== 'broken' && dismissed[i.id]) continue;
    const hide = i.level === 'broken' ? null : el('button', { type: 'button', class: 'linkbtn small', title: 'Ukryj to ostrzeżenie na tym urządzeniu (wróci, jeśli problem się pogorszy)' }, 'Ukryj');
    const n = el('div', { class: 'notice ' + (i.level === 'broken' ? 'error' : 'warn'), role: i.level === 'broken' ? 'alert' : null },
      el('b', null, i.title + '. '), i.detail + ' ', hide);
    if (hide) hide.addEventListener('click', () => { dismissed[i.id] = 1; store(DISMISS_KEY, dismissed); n.remove(); });
    box.append(n);
  }
}
// ─── Pobieranie ────────────────────────────────────────────────────────────

const scheduleRun = debounce(run, 400);
let orsP = null;
const loadOrszaki = () => orsP || (orsP = import('./licencjeOrszaki.js?v=121f734f').catch(e => { orsP = null; throw e; }));
function run() {
  const view = state.view;
  if (view === 'orszak') { showCard(); return; }   // np. po „Odśwież dane” na karcie
  const params = commonParams();
  if (params.error) { showMessage(view, params.error); return; }
  const id = ++state.requestId;
  showLoading(view);
  const action = view === 'list' ? 'report' : 'orszaki';
  const reqParams = view === 'list'
    // catalog / packDefs: konfiguracja z init (arkusz Apps Script / jego kopia w D1) — oba backendy liczą raport tym samym kodem
    ? Object.assign({ year: year(), mode: 'all', catalog: BOOT.products.map(p => ({ code: p.code, name: p.name, year: p.year, counted: p.counted })),
      packDefs: BOOT.packs || [] }, params)
    : params;
  // Pierwsze wyświetlenie: backend policzył już ten widok w init (prefetch) — bez drugiego zapytania, jeśli ustawienia te same
  const pf = BOOT.prefetch;
  BOOT.prefetch = null;
  const req = pf && pf.action === action && canonParams(pf.params) === canonParams(reqParams) ? Promise.resolve(pf.data) : api(action, reqParams);
  // widok orszaków (licencjeOrszaki.js) wczytuje się równolegle z danymi — dopiero przy pierwszym wejściu
  (view === 'orszaki' ? Promise.all([req, loadOrszaki()]).then(([r]) => r) : req).then(r => {
    if (id !== state.requestId) return;
    state.stale[view] = false;
    if (view === 'list') { state.report = r; render(); } else { state.orszaki = r; fix.key = ''; hooks.renderOrszaki(); }   // nowe dane — grupy L1 / L2 też od nowa
    renderBanners(r.sync);
  }).catch(err => {
    if (id === state.requestId) showMessage(view, 'Nie udało się przygotować raportu: ' + (err.message || err), true);
  });
}

const resultBox = view => $(view === 'list' ? 'resultList' : 'resultOrszaki');

function showLoading(view) {
  // Przy zmianie ustawień zostaw poprzedni widok, tylko go przygaś
  const wrap = resultBox(view);
  if (view === 'list' ? state.report : state.orszaki) { wrap.style.opacity = .5; return; }
  wrap.replaceChildren(el('div', { class: 'loading' },
    el('div', { class: 'line' }, el('span', { class: 'spinner' }), view === 'list' ? 'Przygotowuję raport…' : 'Przygotowuję zestawienie orszaków…'),
    el('div', { class: 'skel' }), el('div', { class: 'skel' }), el('div', { class: 'skel' }), el('div', { class: 'skel' })));
}

function showMessage(view, text, isError) {
  const wrap = resultBox(view);
  wrap.style.opacity = 1;
  if (view === 'list') state.report = null; else state.orszaki = null;
  state.stale[view] = true;
  wrap.replaceChildren(el('div', { class: 'empty' + (isError ? ' error' : '') }, text));
}
// Karta orszaka (#/licencje/orszak/<ok>) — moduł wczytywany dopiero tutaj (lista licencji startuje bez niego)
let cardP = null, cardOk = '';
const loadCard = () => cardP || (cardP = import('./licencjeOrszak.js?v=121f734f').catch(e => { cardP = null; throw e; }));
function showCard() {
  const box = $('resultOrszak');
  loadCard().then(m => m.showOrszak(box, cardOk)).catch(err => box.replaceChildren(el('div', { class: 'card' },
    el('div', { class: 'empty error' }, 'Nie udało się wczytać karty orszaka: ' + (err.message || 'błąd')))));
}
hooks.run = run; hooks.updateTexts = updateTexts; hooks.renderBanners = renderBanners;

let root = null, pendingView = 'list', bootP = null, licHost = null, vouHost = null, vouMod = null;
// widok voucherów wczytywany dopiero przy wejściu (raport licencji startuje bez listView i jego zależności)
const stopVouchers = () => { if (vouMod) vouMod.stopVouchers(); };
/** „init” (statusy, produkty, pakiety, stan synchronizacji) pobiera tylko ten moduł — raz na sesję; powłoka startuje bez niego.
 *  prefetch: backend dokłada od razu otwierany widok z domyślnymi ustawieniami — strona startuje jednym zapytaniem. */
// karta orszaka: bez prefetch (jej zapytanie samo korzysta z wyniku orszaków w pamięci serwera)
const loadBoot = () => bootP || (bootP = api('init', pendingView === 'orszak' ? {} : { prefetch: pendingView === 'orszaki' ? 'orszaki' : 'report' }).catch(e => { bootP = null; throw e; }));

const el0card = err => (err
  ? el('div', { class: 'card' }, el('div', { class: 'empty error' }, 'Nie udało się wczytać raportu licencji: ' + (err.message || 'błąd'), ' ', el('button', { type: 'button', class: 'secondary', onclick: () => location.reload() }, 'Spróbuj ponownie')))
  : el('div', { class: 'card' }, loadingBox('Wczytuję raport licencji…')));

export default {
  id: 'licencje',
  title: 'Licencje',
  routes: ['', 'orszaki', 'vouchery', 'orszak/<id>'],
  mount(host, params) {
    // dwa kontenery: raport licencji (wczytuje „init”) i vouchery (własna lista, bez „init”) — przełączanie bez przebudowy drugiego
    if (!vouHost) { licHost = document.createElement('div'); vouHost = document.createElement('div'); host.replaceChildren(licHost, vouHost); }
    const vou = !!(params && params.view === 'vouchery');
    licHost.hidden = vou; vouHost.hidden = !vou;
    if (vou) {
      import('./licencjeVouchery.js?v=121f734f').then(m => { vouMod = m; if (!vouHost.hidden) m.mountVouchers(vouHost, params); })
        .catch(e => vouHost.replaceChildren(el0card(e)));
      return;
    }
    stopVouchers();
    const el = licHost;
    const okPart = params && params.view === 'orszak' && params.parts ? String(params.parts[1] || '') : '';
    pendingView = params && params.view === 'orszaki' ? 'orszaki' : params && params.view === 'orszak' ? 'orszak' : 'list';
    if (pendingView === 'orszak') cardOk = /^o[1-9]\d{0,11}$/.test(okPart) ? okPart : '';   // zły klucz — karta pokaże komunikat (bez zapytania)
    // #/licencje/orszaki?stan=… — filtr listy orszaków wg stanu w cyklu odnowienia (kafle „Stan odnowień”); nieznany stan odrzuca renderOrszaki
    const stan = pendingView === 'orszaki' && params.query ? params.query.get('stan') : null;
    const prevStan = ors.stan;
    if (stan !== ors.stan) { ors.stan = stan && /^[a-z0-9]{1,12}$/.test(stan) ? stan : null; ors.scrollDetail = !!ors.stan; }
    if (pendingView === 'orszaki') {
      ors.qs = params.query || null;   // szukanie / sortowanie / strona listy orszaków (licencjeOrszakiLista.js)
      // ten sam widok i ten sam filtr stanu, zmienił się tylko stan listy w adresie — odśwież samą listę (bez przeliczania całego zestawienia)
      if (BOOT && state.view === 'orszaki' && state.orszaki && !state.stale.orszaki && ors.stan === prevStan && hooks.orszakiList && !$('cardOrszaki').hidden) { hooks.orszakiList(); return; }
    }
    if (pendingView === 'list') {
      setQuery(params && params.query);   // stan listy przedłużeń z adresu (kafelek, filtr, sortowanie, strona)
      if (BOOT && state.view === 'list' && state.report && !state.stale.list && !$('cardList').hidden) return;   // ten sam widok — zmienił się tylko stan listy
    }
    if (BOOT) { setView(pendingView); return; }
    if (root) return;   // trwa wczytywanie — widok ustawi się po nim
    root = el;
    if (pendingView === 'orszaki') loadOrszaki().catch(() => {});   // plik widoku razem z „init” (błąd pokaże run)
    if (pendingView === 'orszak') loadCard().catch(() => {});      // j.w. — plik karty (błąd pokaże showCard)
    el.replaceChildren(el0card());
    loadBoot().then(b => {
      if (!b || !Array.isArray(b.statuses) || !Array.isArray(b.products)) throw new Error('Backend zwrócił niepełną konfigurację (brak statusów lub produktów).');
      setBoot(b);
      el.innerHTML = TEMPLATE;
      $('settings').hidden = false; $('viewnav').hidden = false;
      init();
      setView(pendingView);
    }).catch(err => {
      setBoot(null); bootP = null; root = null;   // nic nie zostaje w połowie — kolejne wejście wczytuje od nowa
      el.replaceChildren(el0card(err));
    });
  },
  unmount() { stopVouchers(); /* stan i DOM zostają — kontener jest tylko ukrywany */ },
};
