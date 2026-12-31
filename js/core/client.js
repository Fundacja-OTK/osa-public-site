// Wspólny klient API panelu (konfiguracja z config.js + sesja z logowania kontem Selly — core/auth.js) i kontekst sesji.
import { createApi, READ_ACTION, WRITE_RETRY_SAFE, setReadList } from './api.js?v=56c844f7';
import { freshToken } from './auth.js?v=56c844f7';
import { reportApiFailure } from './errorHook.js?v=56c844f7';
import { perf } from './sellyExits.js?v=56c844f7';
import { bindWriteState, flash } from './ui.js?v=56c844f7';
import { denyReason, isWriteAction, GRANTABLE } from '../lib/panelAuth.js?v=56c844f7';
// odczyt = także każda akcja z jawnej listy odczytów serwera (bez opId, bez blokady „zapis w toku”) — nowe odczyty nie wymagają dopisywania wzorca w api.js
// wyjątek: shipping:label (GET etykiety z tokenem zapisu) — celowo bez powtórki na zapasowym serwerze, jak dotąd
setReadList(a => a !== 'shipping:label' && !isWriteAction(a));

export const ENV = window.OSA_CONFIG || {}; // { backendUrl, version, backends } — config.js
// Jeden klient i jeden kontekst na kartę (globalThis): gdy w karcie miesza się kod dwóch wdrożeń (client.js pod innym ?v= — core/router.js),
// druga kopia pliku korzysta z tych samych danych startowych (ctx.boot) i stanu backendów, zamiast zaczynać od pustych.
const G = typeof globalThis !== 'undefined' ? globalThis : window;
const client = G.__osaClient || (G.__osaClient = createApi({ config: ENV, getToken: freshToken, onFailure: reportApiFailure, timeouts: ENV.timeouts }));
/**
 * Zapis bez prawa zmian (zgoda administratora — docs/auth.md) kończy się od razu tym samym komunikatem co na serwerze, bez zapytania.
 * Serwer sprawdza to i tak (to tylko szybsza i czytelniejsza odpowiedź).
 */
export function api(action, params, retried) {
  const b = ctx.boot;
  const write = isWriteAction(action);
  if (b && Array.isArray(b.write) && write) {
    // complete: panel startuje dopiero po zakończeniu sprawdzania uprawnień (core/auth.js completePerms) — bez tego reguła NATIVE odrzuca każdy zapis
    const msg = denyReason({ perms: b.perms || [], write: b.write, admin: !!b.isAdmin, complete: true }, action, params || {});
    if (msg) return Promise.reject(Object.assign(new Error(msg), { code: 403 }));
  }
  const wire = !READ_ACTION.test(action);   // ta sama reguła co w api.js (opId dostają dokładnie te akcje, które api.js uznaje za zapis)
  if (wire) params = withOpId(params);   // ten sam opId przy każdej powtórce (także po wznowieniu): serwer nie wykona zapisu drugi raz
  let p = write && wire ? client.api(action, params, retried).catch(e => resumeAfterOffline(e, action, () => client.api(action, params, retried))) : client.api(action, params, retried);
  // bez odpowiedzi serwera: panel sam pyta o wynik (ten sam opId, ten sam serwer), zanim pokaże „nie wiadomo” (core/settle.js)
  if (write && wire && KEYED.test(action) && !(params && (params.dryRun || params.dry))) {
    p = p.catch(e => (e && e.uncertain && e.server ? import('./settle.js?v=56c844f7').then(m => m.settle(e, url => client.api(action, params, retried, url)), () => { throw e; }) : Promise.reject(e)));
  }
  const perfEnd = perf.apiStart();   // czasy ekranów (próbka sesji): liczba i czas wywołań do chwili treści
  if (perfEnd) p.then(perfEnd, perfEnd);
  if (write) {
    noteWrite(); p.then(noteWrite, noteWrite);
    busyWhile(p);
    // Niepewny wynik: pełny komunikat „mogło się zapisać — sprawdź” także tam, gdzie moduł pokazuje tylko „Nie udało się…”
    p.catch(e => { if (e && e.uncertain && !(params && params.dryRun)) flash('', String(e.message || '').slice(0, 300), 'error'); });
    // warn: Selly przyjęło zapis, ale kopia panelu / audyt nie zostały zaktualizowane (awaria bazy po zapisie) — widoczny komunikat dla każdego modułu
    p = p.then(d => { if (d && typeof d.warn === 'string' && d.warn) flash('', d.warn.slice(0, 200), 'error'); return d; });
  }
  return p;
}

/**
 * Znacznik zapisów tej karty: rośnie przy wysłaniu i przy zakończeniu każdego zapisu (także nieudanego). Dane pobrane przy innym znaczniku mogą być
 * sprzed zapisu — listy nie pokazują ich wtedy jako aktualnych (core/listView.js `keepOnReturn`).
 */
export const writeMark = () => G.__osaWrites || 0;   // na karcie, nie w pliku: druga kopia kodu (dwa wdrożenia w jednej karcie) liczy razem
function noteWrite() { G.__osaWrites = writeMark() + 1; }

/** Zapisy, których wynik serwer pamięta pod opId (shared/failover.js once, nativeOpClaim, invoiceIssue): pytanie z tym samym kluczem nic nie dubluje. */
const KEYED = /^(orders:(setStatus|update|updateItem|addItem|create|cardSave|itemDelete|fileAdd)|(clients|products|dropshipping|res|returns|offers|subs):\w+|shipping:(create|manualCreate)|invoices:(issue|batchIssue)|price:groups\w+|mag:moves|native:(create|send|bulk))$/;
function withOpId(params) {
  if (params && params.opId) return params;
  const a = new Uint8Array(12); try { crypto.getRandomValues(a); } catch (e) { for (let i = 0; i < a.length; i++) a[i] = Math.random() * 256; }
  return Object.assign({}, params, { opId: 'w-' + Array.from(a, x => x.toString(16).padStart(2, '0')).join('') });
}
/**
 * Brak sieci w środku zapisu (przeglądarka zgłasza „offline”): zapis jest WSTRZYMANY do powrotu sieci (zdarzenie „online”) i wysyłany ponownie
 * z tym samym opId — partia nie kończy się „błędem N pozycji”. Błąd serwera / inny niż sieciowy przechodzi bez zmian; bez „offline” — też.
 */
function resumeAfterOffline(e, action, again) {
  const net = !!e && (e.code == null || e.code === 'timeout');
  if (!net || typeof navigator === 'undefined' || navigator.onLine !== false || typeof window === 'undefined') return Promise.reject(e);
  // Powtórka tylko tam, gdzie każdy backend zna opId (WRITE_RETRY_SAFE); inaczej zapasowy Apps Script mógłby wykonać zapis drugi raz
  if (!WRITE_RETRY_SAFE.test(action)) return Promise.reject(Object.assign(new Error('Brak sieci w trakcie zapisu — sprawdź wynik (odśwież widok) przed ponowieniem.'), { code: e.code, uncertain: true }));
  flash('', 'Brak sieci — zapis wstrzymany, ruszy dalej po powrocie połączenia.', 'error');
  return new Promise((resolve, reject) => {
    const go = () => { window.removeEventListener('online', go); again().then(resolve, reject); };
    window.addEventListener('online', go);
  });
}

// ─── Natychmiastowa informacja zwrotna: przycisk, który uruchomił zapis, jest „zajęty” do końca zapisu ───
// (wszystkie moduły naraz; drugi klik nie wyśle zapisu drugi raz). Przycisk = ostatnio kliknięty w ciągu 1,5 s
// albo kliknięty w tym samym zdarzeniu (np. po oknie potwierdzenia). Bez zmiany wymiarów — tylko wygląd i kursor (base.css .is-busy).
let lastBtn = null, lastAt = 0;
if (typeof document !== 'undefined') document.addEventListener('click', ev => {
  const t = ev.target && ev.target.closest && ev.target.closest('button, [role=menuitem]');
  // zapis z tego przycisku jeszcze trwa: CSS zatrzymuje tylko mysz — klawiatura (Enter, Ctrl+S) wysyłała ten sam zapis drugi raz
  if (t && t.__busy > 0) { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
  lastBtn = !t ? null : t.matches('[role=menuitem]') ? ((t.closest('.menu') || {}).querySelector?.(':scope > button') || t) : t;
  lastAt = Date.now();
}, true);
function busyWhile(p) {
  const btn = lastBtn;
  const sameClick = typeof window !== 'undefined' && window.event && window.event.type === 'click';   // np. zapis zaraz po confirm()
  if (!btn || !btn.isConnected || (btn.closest && btn.closest('#cardSignIn')) || (!sameClick && Date.now() - lastAt > 1500)) return;
  btn.__busy = (btn.__busy || 0) + 1;
  btn.classList.add('is-busy'); btn.setAttribute('aria-busy', 'true');
  const end = () => { if (--btn.__busy > 0) return; btn.classList.remove('is-busy'); btn.removeAttribute('aria-busy'); };
  p.then(end, end);
}
/** Czy w sekcji wolno zmieniać (administrator albo zgoda administratora; natywne ekrany i sekcje tylko do odczytu — zawsze). */
export const canWriteSection = id => { const b = ctx.boot; return !b || !Array.isArray(b.write) || !GRANTABLE.includes(id) || !!b.isAdmin || b.write.includes(id); };   // bez listy (stary backend) — decyduje serwer
export const READONLY_TIP = 'Zmiany w tej sekcji wymagają zgody administratora panelu. Podgląd masz z uprawnień w Selly; zgodę nadaje administrator w Konto → Kto się logował.';
/** Po niepewnym zapisie, gdy moduł pokazał świeże dane: pozwala wysłać taki sam zapis jeszcze raz (core/api.js NO_REPEAT). */
export const allowRepeat = action => { if (client.allowRepeat) client.allowRepeat(action); };
export const apiInfo = client.apiInfo;
export const onApiInfo = client.onInfo;
export const onApiDown = cb => { if (client.onDown) client.onDown(cb); };   // żaden serwer nie odpowiedział ('offline' | 'server' | 'db')

/** Kontekst sesji: boot = odpowiedź akcji „init” (email, year, statuses, products, sync, adminUrl…). */
export const ctx = G.__osaCtx || (G.__osaCtx = { boot: null });
bindWriteState(() => ctx.boot, GRANTABLE);
