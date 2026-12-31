




import { el, loadingBox, tapOpen, sortMark, emptyState, gateWrite, canWrite, flash, sellyLink, changeList } from '../core/ui.js?v=hcbe944f0c1e4';
import { nativeWriteGate, TITLES } from '../lib/panelAuth.js?v=h488890f2f920';
import { confirmDialog, askConfirm } from '../core/confirm.js?v=hf025088611f5';
import { allowRepeat, api, ctx } from '../core/client.js?v=h05b4f10cf3f5';
import { freshStamp } from '../core/liveRefresh.js?v=hacfa82e81662';
import { sellyUrl } from './_placeholder.js?v=h29166fd5948e';
import { sanitizeHtml } from '../lib/htmlSanitize.js?v=h1f9f3bc53b39';
import { addLeaveGuard, go } from '../core/router.js?v=h33e912fb8931';
import { rememberList, listHashOf, listMem } from '../core/recents.js?v=ha827f72bb4cb';
import { nl, stripReport, reportText, lineDiff, hunks, contentStats } from './tresciEdytor.js?v=h8f2dcac9c6a5';
import { safeModeState, safeModeTip, safeBanner } from '../core/safeMode.js?v=h0e008ac6f441';





 
const ERR_TITLES = { login: 'Sesja Selly wygasła', denied: 'Brak uprawnień w Selly', redirect: 'Selly otworzyło inny ekran', layout: 'Selly chwilowo nie odpowiada poprawnie', budget: 'Limit zapytań do Selly', uncertain: 'Nie wiadomo, czy Selly zapisało', network: 'Brak połączenia z Selly', forbidden: 'Brak dostępu' };
export const nativeErrTitle = (code, fallback = 'Nie udało się pobrać danych z Selly') => Object.prototype.hasOwnProperty.call(ERR_TITLES, code) ? ERR_TITLES[code] : fallback;
export async function sellyCall(req, o) {
  const r = await rawCall(req);
  if (!WRITE_OPS.has(req.op) || req.dryRun || r.ok || r.refused || !(isUnsure(r) || ['network', 'http'].includes(r.code))) return r;
  try { return await (await import('./sellySprawdz.js?v=he7a6935a862f')).checkNative(rawCall, req, r, o); } catch (e) { return r; }
}
const WRITE_OPS = new Set(['save', 'create', 'delete', 'bulk']);
function rawCall(req) {
  return api('native:' + req.op, req).catch(e => ({ ok: false, code: e.code === 403 ? 'forbidden' : e.code === 501 ? 'unavailable' : 'backend', ...(e.uncertain ? { unknown: true } : {}), error: e.code === 501
    ? 'Ten ekran działa tylko przez serwer główny panelu, który chwilowo nie odpowiada — spróbuj za kilka minut albo otwórz go w Selly.' : e.message }));
}






export function safePreview(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = sanitizeHtml(html) || '';
  const frag = tpl.content;
  for (const a of frag.querySelectorAll('a[href]')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  for (const img of frag.querySelectorAll('img')) {
    const src = img.getAttribute('src') || '';
    const link = document.createElement('a');
    link.textContent = '[obraz' + (img.getAttribute('alt') ? ': ' + img.getAttribute('alt') : '') + '] ↗';
    if (/^https?:\/\//i.test(src)) { link.href = src; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.title = 'Obraz z treści — otwiera się w nowej karcie (podgląd go nie pobiera)'; }
    img.replaceWith(link);
  }
  for (const n of frag.querySelectorAll('[style]')) n.removeAttribute('style');
  return frag;
}



const CAMEL_OK = /^(PayPal|PayU|InPost|BaseLinker|WooCommerce|PrestaShop|FedEx|YouTube|TikTok|LinkedIn|WhatsApp|SpeedMail|OpenAI|ChatGPT|GitHub|iPhone|eBay|AliExpress|PocztexKurier|DHLParcel)$/;
export const cleanHead = h => String(h == null ? '' : h).replace(/\p{L}+/gu, w => (CAMEL_OK.test(w) ? w : w.replace(/(\p{Ll}{2})(?=\p{Lu})/gu, '$1 / '))).replace(/\s+/g, ' ').trim();


const dict = t => Object.fromEntries(t.split(',').map(p => p.split('=')));
const NAMES = dict('kupon_prefiks=Kod kuponu (prefiks),kupon_id_new=Kody nowych kuponów,rabat_typ=Typ rabatu,rabat_przecenione=Rabat na produkty przecenione,cena_stala=Stała cena,kupon_od=Ważny od,kupon_do=Ważny do,'
  + 'kupon_tekst=Tekst kuponu,liczba_kuponow=Liczba kuponów,klient_max_uzycie=Ile razy klient może użyć,produkty_wartosc_min=Wartość produktów od,produkty_wartosc_max=Wartość produktów do,produkty_ilosc_min=Liczba produktów od,'
  + 'produkty_ilosc_max=Liczba produktów do,kupon_automatyczny=Naliczaj automatycznie w koszyku,position_shop=Pozycja znaku w sklepie,position_shop_dx=Przesunięcie w poziomie (sklep),position_shop_dy=Przesunięcie w pionie (sklep),'
  + 'cover_shop=Pokrycie zdjęcia w sklepie (%),position_auctions=Pozycja znaku na aukcjach,position_auctions_dx=Przesunięcie w poziomie (aukcje),position_auctions_dy=Przesunięcie w pionie (aukcje),cover_auctions=Pokrycie zdjęcia na aukcjach (%),'
  + 'full_name=Pełna nazwa,postal_code=Kod pocztowy,kod_pocztowy=Kod pocztowy,html_title=Tytuł strony (title),html_description=Opis strony (meta description),html_keywords=Słowa kluczowe (meta keywords),html_h1=Nagłówek H1,page_h1=Nagłówek H1,'
  + 'meta_noindex=Nie indeksuj w wyszukiwarkach (noindex),for_logged_only=Tylko dla zalogowanych,ignore_query_string=Ignoruj parametry adresu,parent_id=Element nadrzędny,shop_id=Sklep,user_id=Użytkownik,status_id=Status,'
  + 'reason_reject_id=Powód odrzucenia,reason_reject_text=Powód odrzucenia — opis,numer_rma=Numer RMA,kwota_min=Kwota minimalna,liczba_dni=Liczba dni,ilosc_min=Ilość minimalna,cost_by=Koszt liczony według,match_action=Adres docelowy,'
  + 'output_limit=Limit długości odpowiedzi,prompt_style=Styl polecenia,is_range_filter=Filtr typu zakres,html_body=Treść HTML,html_editor=Edytor HTML,groupname=Nazwa grupy,paramters_active=Parametry aktywne');
const WORDS = dict('stala=stała,staly=stały,kuponow=kuponów,uzycie=użycie,uzyc=użyć,wartosc=wartość,ilosc=ilość,zamowien=zamówień,zamowienie=zamówienie,zamowienia=zamówienia,platnosc=płatność,platnosci=płatności,wysylka=wysyłka,'
  + 'wysylki=wysyłki,waznosc=ważność,wazny=ważny,wazne=ważne,zakonczenia=zakończenia,zakonczenie=zakończenie,rozpoczecia=rozpoczęcia,tresc=treść,produktow=produktów,uzytkownik=użytkownik,uzytkownika=użytkownika,wieksza=większa,'
  + 'wiecej=więcej,wlaczony=włączony,wylaczony=wyłączony,wlacz=włącz,widocznosc=widoczność,domyslny=domyślny,domyslna=domyślna,jezyk=język,jezyki=języki,panstwo=państwo,moze=może,mozna=można,sposob=sposób,wyswietlania=wyświetlania,'
  + 'wyswietlaj=wyświetlaj,wyswietlanie=wyświetlanie,tytul=tytuł,atrybutow=atrybutów,wariantow=wariantów,producentow=producentów,wybor=wybór,wzor=wzór,zaokraglenie=zaokrąglenie,prog=próg,przedsprzedaz=przedsprzedaż,dostepnosc=dostępność,'
  + 'dostepny=dostępny,niedostepny=niedostępny,powiazane=powiązane,glowna=główna,glowny=główny,zdjecie=zdjęcie,zdjecia=zdjęcia,odbior=odbiór,reklamujacego=reklamującego,imie=imię,sprzedazy=sprzedaży,przesylka=przesyłka,przesylki=przesyłki,'
  + 'skrot=skrót,specjalna=specjalna,ukrywanie=ukrywanie,znizka=zniżka,znizki=zniżki,ktory=który,miesiac=miesiąc,dzien=dzień,srednia=średnia,pol=pól,pelna=pełna,sledzenia=śledzenia,zrodlo=źródło,ksiegowy=księgowy,naglowek=nagłówek,'
  + 'html=HTML,pdf=PDF,ean=EAN,nip=NIP,rma=RMA,seo=SEO,url=URL,api=API,pcn=PCN,h1=H1,vat=VAT,sms=SMS,id=nr,min=min.,max=maks.,wg=wg,'
  + 'name=nazwa,description=opis,title=tytuł,street=ulica,city=miasto,phone=telefon,country=kraj,position=pozycja,cover=pokrycie,auctions=aukcje,shop=sklep,photos=zdjęcia,display=wyświetlanie,size=rozmiar,tags=tagi,code=kod,group=grupa,'
  + 'page=strona,template=szablon,delivery=dostawa,cost=koszt,active=aktywne,reason=powód,text=tekst,user=użytkownik,match=dopasowanie,action=działanie,output=wynik,style=styl,new=nowe,body=treść,editor=edytor,parent=nadrzędny,'
  + 'filter=filtr,range=zakres,keywords=słowa kluczowe,normal=zwykłe,email=e-mail,mail=e-mail,date=data,price=cena,weight=waga,order=zamówienie,client=klient,product=produkt,category=kategoria,value=wartość,type=typ,from=od,to=do');
const SHORT_WORD = /^(tag|kod|typ|rok|dni|opis|stan|kraj)$/i;
 
export const prettyName = n => {
  const raw = String(n || '').trim(), m = /^(.*?)(?:\[(\d+)\]|(\d+))?$/.exec(raw), known = NAMES[raw.toLowerCase()] || (m[1] && NAMES[m[1].toLowerCase()]);
  if (known) return known + (NAMES[raw.toLowerCase()] || !(m[2] || m[3]) ? '' : ' ' + (m[2] || m[3]));
  const s = raw.replace(/([a-ząćęłńóśźż])([A-ZĄĆĘŁŃÓŚŹŻ])/g, '$1 $2').replace(/([a-zA-Z]{4,})(\d+)(?![a-zA-Z])/g, '$1 $2').replace(/[_[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length <= 3 && !SHORT_WORD.test(s)) return WORDS[s.toLowerCase()] && s.length > 2 ? tidyLabel(WORDS[s.toLowerCase()]) : s.toUpperCase();
  const ws = s.split(' '), last = ws.length > 1 && /^id$/i.test(ws[ws.length - 1]);
  return tidyLabel((last ? ws.slice(0, -1) : ws).map(w => WORDS[w.toLowerCase()] || w).join(' '));
};
 
export const tidyLabel = t => { const s = String(t == null ? '' : t).replace(/\s*:\s*$/, '').trim(); return s ? s[0].toUpperCase() + s.slice(1) : s; };
export const isRawName = (label, name) => !label || (label === name && /^[\w[\]]+$/.test(name));

 
export function filterName(f, next) {
  const texts = (f.options || []).map(o => String(o.text || '').trim().toLowerCase()).filter(t => t && !/^-+.*-+$/.test(t));
  if (texts.length && texts.every(t => /^(rosn|malej)/.test(t))) return 'Kolejność';
  if (texts.length && texts.every(t => /^\d+$/.test(t))) return 'Na stronie';
  if (/^(sort|order|by|sortuj|kolejnosc)/i.test(f.name || '') || (f.type === 'select' && next && filterName(next) === 'Kolejność')) return 'Sortuj według';
  if (f.type === 'date') return /do|to|end/i.test(f.name) ? 'Data do' : /od|from|start/i.test(f.name) ? 'Data od' : 'Data';
  if (f.type !== 'select' && (/^(q|s|t|f|fraza|szukaj|search|szukane|query|text|tekst|phrase)$/i.test(f.name || '') || String(f.name || '').length <= 3)) return 'Szukaj';
  return prettyName(f.name) || 'Filtr';
}




export function recId(v, text) {
  const s = String(v == null ? '' : v);
  if (/^\d{1,12}$/.test(s)) return s;
  return text && s && s.length <= 60 && s === s.trim() && !/\p{C}/u.test(s) && !/^(new|add|nowy|dodaj)$/i.test(s) ? s : '';
}
 
export const personal = v => { const s = String(v == null ? '' : v); return /@/.test(s) || (!/^\d{4}-\d{2}-\d{2}$/.test(s) && /\d(?:[\s.\-/]*\d){6,}/.test(s)); };
const vals = v => (Array.isArray(v) ? v : [v]).map(String).filter(x => x !== '');
 
export const hiddenFilter = (f, v, urlText) => vals(v).some(personal) || (!['select', 'checkbox', 'radio', 'date'].includes(f.type) && !(urlText || []).includes(f.name));
 
export const listKey = q => JSON.stringify(Object.keys(q).sort().map(k => [k, vals(q[k]).sort()]).filter(x => x[1].length));
 
export function listQs(st, mem) {
  const p = new URLSearchParams();
  for (const k of Object.keys(st.q).sort()) if (!(mem && has(mem, k))) for (const v of vals(st.q[k])) p.append('f.' + k, v);
  if (st.page > 1) p.set('page', String(st.page));
  if (st.sort != null) { p.set('sort', String(st.sort)); p.set('dir', st.dir === 'desc' ? 'desc' : 'asc'); }
  const t = p.toString();
  return t ? '?' + t : '';
}
 
export function readListQs(query) {
  const st = { q: {}, page: 1, sort: null, dir: 'asc' };
  for (const [k, v] of query || []) {
    const n = /^f\.([A-Za-z_]\w{0,39}(?:\[\])?)$/.exec(k);
    if (!n || n[1] === 'p' || !v || v.length > 100 || (!has(st.q, n[1]) && Object.keys(st.q).length >= 20)) continue;
    const list = has(st.q, n[1]) ? vals(st.q[n[1]]) : [];
    if (list.length < 20) st.q[n[1]] = list.length || n[1].endsWith('[]') ? [...list, v] : v;
  }
  const g = k => (query && query.get(k)) || '';
  if (/^[1-9]\d{0,3}$/.test(g('page'))) st.page = Number(g('page'));
  if (/^\d{1,2}$/.test(g('sort'))) { st.sort = Number(g('sort')); st.dir = g('dir') === 'desc' ? 'desc' : 'asc'; }
  return st;
}
 
export function looksEmpty(d) {
  const t = (d.fields || []).filter(f => !['select', 'checkbox', 'radio', 'hidden'].includes(f.type));
  return t.length > 0 && t.every(f => /^[\s0.,]*$/.test(String(f.value == null ? '' : f.value))) && !(d.tables || []).some(x => x.rows.length);
}
const PAGES_MAX = 5;

const HIST_HEAD = /dat[ay]|zdarzeni|kiedy|zmian|wpis/i;
const ACT_HEAD = /^(działani[ea]|akcj[ae]|operacje)$/i, ACT_WORD = /^(edytuj|edycja|zmień|usuń|skasuj|kopiuj|szczegóły|pokaż|zobacz|otwórz)$/i;




export function dropActCol(head, rows, i) {
  return ACT_HEAD.test(head) && rows.length > 0 && rows.every(r => {
    const c = r.cells[i] || {}, t = String(c.text || '').trim();
    if (!t) return !c.href && !(c.links && c.links.length);
    return !!r.id && !c.links && t.split(/[\s|,/·]+/).every(w => ACT_WORD.test(w));
  });
}

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
 
export function sellyDrift(orig, fields, mine) {
  return fields.filter(f => f.editable && has(orig, f.name) && nl(f.value) !== nl(orig[f.name])).map(f => ({ f, was: orig[f.name], now: f.value, mine: has(mine, f.name) ? mine[f.name] : null }));
}
 
export const sellyHasAll = (fields, vals) => Object.keys(vals).length > 0 && Object.keys(vals).every(n => fields.some(f => f.name === n && nl(f.value) === nl(vals[n])));
export const HAS_ALL = 'Selly ma już wszystkie Twoje wartości — nie trzeba zapisywać ponownie.';
 
export function driftTable(rows, labelOf) {
  const text = (f, v) => { const t = f.type === 'select' || f.type === 'radio' ? (((f.options || []).find(o => o.value === v) || {}).text || v) : f.type === 'checkbox' ? (v ? 'włączone' : 'wyłączone') : String(v == null ? '' : v);
    return !t ? '—' : t.length > 160 ? t.slice(0, 160) + '… (' + t.length.toLocaleString('pl-PL') + ' znaków)' : t; };
  const heads = [['Pole', 'Pole formularza zmienione w Selly'], ['Przy otwarciu', 'Wartość, którą widać było po otwarciu formularza'], ['Teraz w Selly', 'Wartość zapisana w Selly w tej chwili'], ['Twoja wartość', 'To, co masz wpisane w formularzu']];
  return el('div', { class: 'table-wrap' }, el('table', { class: 'lv-table lv-cards nat-drift' }, el('thead', null, el('tr', null, heads.map(([h, t]) => el('th', { title: t }, h)))),
    el('tbody', null, rows.map(r => el('tr', { 'data-drift': r.f.name }, el('td', null, labelOf(r.f)), el('td', { 'data-label': 'Przy otwarciu', class: 'nat-before' }, text(r.f, r.was)), el('td', { 'data-label': 'Teraz w Selly' }, el('strong', null, text(r.f, r.now))),
      el('td', { 'data-label': 'Twoja wartość' }, r.mine == null ? 'bez Twojej zmiany' : text(r.f, r.mine)))))));
}
 
export function putValues(box, vals) {
  const lost = [], byMap = box instanceof Map, all = byMap ? [] : [...box.querySelectorAll('[data-field]')];
  for (const [n, v] of Object.entries(vals)) {
    const same = byMap ? [box.get(n)] : all.filter(i => i.dataset.field === n), i = same[0] && same[0].type === 'radio' ? same.find(x => x.value === v) : same[0];
    if (!i) { lost.push(n); continue; }
    if (i.type === 'radio') i.checked = true;
    else if (i.type === 'checkbox') i.checked = v !== '';
    else { const was = i.value; i.value = v; if (nl(i.value) !== nl(v)) { i.value = was; lost.push(n); continue; } }
    for (let d = i.closest('details'); d && (byMap || box.contains(d)); d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    i.dispatchEvent(new Event('input', { bubbles: true }));
  }
  return lost;
}
 
export const lostNote = (lost, vals, labelOf) => (lost.length ? el('p', { class: 'nat-lost' }, el('strong', null, 'Nie udało się przenieść: '), lost.map(n => labelOf(n) + ' („' + String(vals[n]).slice(0, 200) + '”)').join(', ') + ' — Selly nie ma już takiego pola albo takiej opcji.') : null);






export async function showConflict(o) {
  const slot = el('div', { id: o.p + 'Drift' }, el('p', { class: 'muted' }, 'Sprawdzam, co zmieniło się w Selly…'));
  const keepBtn = el('button', { type: 'button', class: 'secondary', id: o.p + 'Keep', hidden: true, title: 'Wczytuje aktualne dane z Selly i zostawia w formularzu tylko Twoje zmiany. Nic nie zapisuje — przed zapisem znowu zobaczysz „było → będzie”' }, 'Zostaw moje zmiany');
  o.show(o.msg('nat-err', el('p', null, el('strong', null, 'Nic nie zapisano: te dane zmieniły się w Selly po otwarciu formularza.'), ' Twoje zmiany są nadal w formularzu.'), slot,
    el('div', { class: 'nat-actions' }, keepBtn, el('button', { type: 'button', class: 'secondary', id: o.p + 'Reload', title: 'Pobiera dane z Selly od nowa (niezapisane zmiany znikną)', onclick: o.reload }, 'Pobierz aktualną wersję'))));
  const r = await o.read();
  if (!o.alive() || !slot.isConnected) return;
  if (!r.ok) { slot.replaceChildren(el('p', { class: 'muted' }, 'Nie udało się sprawdzić, co się zmieniło: ' + (r.error || 'błąd') + '. Spróbuj zapisać ponownie za chwilę.')); return; }
  const now = o.fields(r.data);
  if (sellyHasAll(now, { ...o.changes, ...o.mine() })) { o.paint(r.data, o.msg('nat-ok', HAS_ALL)); return; }
  const rows = sellyDrift(o.orig, now, o.mine());
  slot.replaceChildren(rows.length ? driftTable(rows, o.labelOf) : el('p', { class: 'muted' }, 'W polach tego formularza nie widać już różnic.'),
    r.data.canSave ? '' : el('p', { class: 'muted' }, 'Formularz w Selly wygląda teraz inaczej niż oczekiwano — skopiuj swoje zmiany i wprowadź je w Selly.'));
  keepBtn.hidden = !r.data.canSave;
  keepBtn.onclick = () => o.paint(r.data, o.msg('', el('p', null, 'Wczytano aktualne dane z Selly, Twoje zmiany zostały. Sprawdź je i zapisz.')), o.mine());
}




export function restoreForm(again, fields, ctl, labelOf) {
  if (again.text === AGAIN_CONFLICT && sellyHasAll(fields, again.mine)) return el('div', { class: 'notice nat-again', role: 'status', tabindex: '-1' }, HAS_ALL);
  const rows = sellyDrift(again.seen, fields, again.mine), lost = putValues(ctl, again.mine);
  return el('div', { class: 'notice warn nat-again', role: 'alert', tabindex: '-1' }, el('p', null, again.text), rows.length ? driftTable(rows, labelOf) : null, lostNote(lost, again.mine, n => labelOf(fields.find(f => f.name === n) || { name: n })));
}
export const AGAIN_CONFLICT = 'Nic nie zapisano: te dane zmieniły się w Selly po otwarciu formularza. Pokazujemy aktualne, a Twoje zmiany zostały — porównaj i zapisz ponownie.';
export const AGAIN_UNSURE = 'Selly przyjęło zapis, ale nie potwierdziło wszystkich pól. Niepotwierdzone wartości zostały w formularzu — sprawdź je w Selly.';

 
export const SAVE_TIP = 'Zapisuje w Selly od razu (Ctrl+S) i sprawdza wynik. Zapytamy tylko przy ryzyku, np. zmianie kwoty, stawki VAT albo wiadomości do klienta.';





export function saveOrAsk(pre, ask, run) {
  return pre.data.risky === false ? run({ quick: true }, () => {}) : ask(close => run({}, close));
}
export { changeList };

 
 
 
export const unsureText = r => (isUnsure(r) ? 'nie wiadomo, czy Selly to wykonało. ' + (r.error || 'Sprawdź w Selly, zanim spróbujesz ponownie.') : '');
export const isUnsure = r => !!r && !r.ok && (r.unknown === true || r.code === 'uncertain' || r.code === 'pending');
const AGAIN = { create: 'Nie ma w Selly — dodaj jeszcze raz', send: 'Nie wyszło — wyślij jeszcze raz', bulk: 'Nie wykonało się — ponów' };




export function unsureBody(op, r, again, url) {
  const b = el('button', { type: 'button', class: 'secondary small', id: 'natCheckedRetry', title: 'Użyj po sprawdzeniu w Selly, że nic nie dotarło — inaczej może powstać drugi wpis albo wyjść druga wiadomość',
    onclick: () => { b.disabled = true; allowRepeat('native:' + op); again(); } }, AGAIN[op] || AGAIN.bulk);
  return [el('p', null, el('strong', null, 'Nie wiadomo, czy Selly to wykonało. '), op === 'send' ? 'Panel nie widzi wysłanych wiadomości — zajrzyj do historii w Selly.' : 'Panel nie mógł tego sam sprawdzić — zajrzyj do Selly.'),
    el('p', { class: 'nat-actions' }, b, url ? sellyLink('Sprawdź w Selly ↗', url, 'Otwiera w Selly miejsce, w którym widać wynik (nowa karta)') : null)];
}
export const unsureNote = r => (r && !r.refused && (isUnsure(r) || ['network', 'http'].includes(r.code)) ? ' Panel nie mógł sam sprawdzić, czy zmiana dotarła do Selly — zajrzyj tam przed ponowieniem.' : '');

const numeric = vals => vals.length > 0 && vals.every(v => v === '' || /^-?[\d\s.,]+(\s?(zł|PLN|szt\.?))?$/.test(v));
const num = s => parseFloat(String(s).replace(/\s/g, '').replace(',', '.')) || 0;























export function createNative(cfg) {
  let root = null, seq = 0, dirty = null, mine = () => ({}), lastMsg = null;
  const gate = nativeWriteGate(cfg.screen);
 
  const gateNote = () => (!gate || canWrite(gate) ? null : el('div', { class: 'notice', id: 'natGate', role: 'status' }, gate[0] === 'admin' ? 'Masz tu tylko podgląd. Zmiany zapisuje administrator panelu.'
    : 'Masz tu tylko podgląd. Zgodę na zmiany może dać administrator panelu: Konto → Kto się logował → ' + gate.map(s => '„' + (TITLES[s] || s) + '”').join(' albo ') + '.'));


  const S = { q: {}, mem: {}, page: 1, sort: null, dir: 'asc', data: null, key: '', stale: false, shown: '', view: '', last: '', flash: null, rec: null, recId: null, sel: new Map() };
  let base = '', vseq = 0, dlg = null;
  let BQ = {}, keep = '';
  const sellyList = () => sellyUrl('', '?a=' + cfg.a + Object.entries(BQ).map(([k, v]) => '&' + encodeURIComponent(k) + '=' + encodeURIComponent(v)).join(''));
  const sellyRecord = id => sellyUrl('', '?a=' + cfg.recordRoute + (id == null ? '' : '&' + (cfg.idParam || 'id') + '=' + encodeURIComponent(id)));
  const lab = f => (cfg.labels && cfg.labels[f.name]) || (cfg.labelOf && cfg.labelOf(f)) || (isRawName(f.label, f.name) ? prettyName(f.name) : tidyLabel(f.label));
  const ftip = f => (cfg.fieldTips && cfg.fieldTips[f.name]) || lab(f);
  const headerTips = cfg.headerTips || {};
  const isAdv = n => (cfg.advanced || []).some(e => e instanceof RegExp ? e.test(n) : e === n);
  const LEAVE = 'Masz niezapisane zmiany (' + cfg.title + '). Opuścić bez zapisywania?';
  const isDirty = () => !!(root && root.isConnected !== false && dirty && dirty());
  addLeaveGuard(() => (isDirty() ? LEAVE : null));
  if (typeof window !== 'undefined') window.addEventListener('beforeunload', ev => { if (isDirty()) { ev.preventDefault(); ev.returnValue = ''; } });
  const mayLeave = async () => !isDirty() || await askConfirm(LEAVE, { title: 'Opuścić stronę?', confirmLabel: 'Opuść' });
  const backToList = async () => { if (await mayLeave()) { dirty = null; showList(); } };


  const addr = qs => '#' + base + (keep ? '?' + keep + (qs ? '&' + qs.slice(1) : '') : qs);
  const listHash = () => (cfg.listHash ? cfg.listHash() : addr(listQs(S, S.mem)));
  const recHash = id => '#' + base + '/' + encodeURIComponent(id);


  const memKey = () => 'nat|' + base;
  const noteMem = () => { if (base) listMem.remember(memKey(), S.mem); };
 
  const goList = (h, opts) => { listMem.markOwn(memKey(), h, S.mem); go(h, opts); };
 
  const syncUrl = () => { if (!base) return; const h = listHash(); S.shown = h; if (cfg.listHash) return; rememberList(cfg.id, h); if (location.hash !== h) goList(h, { replace: true }); };
 
  const ask = o => (dlg = confirmDialog(o));
 
  const moved = (at, text, bad) => { if (root && at === vseq) return false; S.stale = true; flash('', text, bad ? 'error' : 'ok'); return true; };
  const what = id => (id == null ? cfg.title : cfg.recordTitle ? cfg.recordTitle(id) : cfg.title + ' nr ' + id);
 
  const backHash = () => (!S.data && !Object.keys(S.q).length && listHashOf(cfg.id)) || listHash();
  const backLink = () => (base ? el('a', { href: backHash(), class: 'btn-secondary', id: 'natBack', title: 'Wraca do listy (te same filtry i strona)' }, '← Wróć do listy')
    : el('button', { type: 'button', class: 'secondary', id: 'natBack', onclick: backToList, title: 'Wraca do listy' }, '← Wróć do listy'));
  const openRec = id => { if (base) go(recHash(id)); else showRecord(id); };
 
  const toList = msg => { dirty = null; S.data = null; S.flash = msg; if (base && S.view !== 'list') goList(backHash(), { replace: true }); else return loadList(); };
 
  const showMsg = node => { if (!root) return; const old = root.querySelector('#natMsg'); if (old) old.remove(); if (lastMsg) lastMsg.remove(); lastMsg = node; const t = root.querySelector('.page-toolbar'); if (t) t.after(node); else root.prepend(node);  focusMsg(); };


  const fresh = freshStamp({ id: 'nat', source: 'Selly', onRefresh: () => loadList(),
    btnTip: 'Pobiera listę z Selly ponownie (jedno żądanie do Selly na stronę)', tip: (ms, full) => 'Lista pobrana z Selly na żywo (z Twoimi uprawnieniami) o ' + full + '. Kliknij „↻ Odśwież”, aby pobrać ją ponownie.' });

  function mount(host, params, o) {
    const same = root === host, card = !!(params && params.parts && params.parts.length);
    if (card) saveTop();
    root = host; root.classList.add('nat-mod');
    const bq = (o && o.baseQuery) || {};
    if (JSON.stringify(bq) !== JSON.stringify(BQ)) Object.assign(S, { q: {}, mem: {}, data: null, shown: '', sort: null });
    BQ = bq; keep = o && o.keep ? new URLSearchParams(o.keep).toString() : '';
    base = params ? '/' + ((o && o.base) || cfg.id) : '';
    if (!base) { Object.assign(S, { q: {}, mem: {}, page: 1, sort: null, data: null }); dirty = null; vseq++; showList(); return; }
    const parts = params.parts || [];
    if (!parts.length) { mountList(same, readListQs(params.query)); return; }
    vseq++; dirty = null; S.view = 'card'; S.shown = '';
    if (dlg) dlg.close();
    const id = recId(parts[0], cfg.idText);
    if (parts.length === 1 && parts[0] === 'nowy' && cfg.create) {
      const src = cfg.copy ? recId(params.query && params.query.get('kopia'), cfg.idText) : '';
      if (src) copyFrom(src); else showCreate();
    } else if (parts.length === 1 && id && cfg.recordRoute) { S.last = id; showRecord(id); } else badAddr();
  }

  const wrap = () => root && root.querySelector('.nat-tablecard .table-wrap');
  const saveTop = () => { const w = S.view === 'list' && wrap(); if (w) S.top = w.scrollTop; };
  const keepTop = (paint, top) => { const w = wrap(), y = top != null ? top : w ? w.scrollTop : 0; paint(); const n = wrap(); if (n && y) n.scrollTop = y; };
  function mountList(same, st) {
    S.mem = listMem.recall(memKey());
    if (cfg.listHash) st = { q: {}, page: S.page, sort: S.sort, dir: S.dir };
    for (const k of Object.keys(st.q)) if (vals(st.q[k]).some(personal)) S.mem[k] = st.q[k]; else delete S.mem[k];
    const q = { ...S.mem, ...st.q }, h = cfg.listHash ? listHash() : addr(listQs({ ...st, q }, S.mem));
    if (same && S.view === 'list' && S.shown === h && S.key === listKey(q)) { S.q = q; S.page = st.page; noteMem(); return; }
    const from = same && S.view === 'list' ? 0 : S.top || 0;
    vseq++; dirty = null; S.view = 'list';
    if (dlg) dlg.close();
    const reuse = S.data && S.key === listKey(q) && S.page === st.page;
    Object.assign(S, { q, sort: st.sort, dir: st.dir, page: st.page });
    noteMem();
    if (!reuse) { loadList(); return; }

    seq++; S.shown = h; keepTop(paintList, from); syncUrl(); focusLast();
    if (S.stale) loadList(true);
  }
  function unmount() { saveTop(); seq++; vseq++; fresh.stop(); if (dlg) dlg.close(); root = null; dirty = null; S.shown = ''; S.stale = true; }
 
  function focusLast() {
    const a = S.last && document.activeElement === document.body && [...root.querySelectorAll('[data-open]')].find(x => x.dataset.open === S.last);
    if (a) a.focus({ preventScroll: true });
    S.last = '';
  }
 
  function badAddr() {
    seq++;
    root.replaceChildren(toolbar(''), el('div', { class: 'nat-recbar' }, backLink()), el('div', { class: 'card nat-err', id: 'natBadAddr', role: 'alert' },
      el('p', null, el('strong', null, 'Nieprawidłowy adres')), el('p', { class: 'muted' }, cfg.recordRoute ? 'Ten link nie prowadzi do żadnej pozycji. Otwórz ją z listy.' : 'Ten ekran ma tylko listę — pozycje nie mają osobnych kart.')));
  }

 
  const navLinks = () => (cfg.links || []).filter(l => /^#\/[\w/-]+$/.test(l.href)).map(l => el('a', { href: l.href, class: 'btn-secondary', title: l.tip || null }, l.label));
  const RO_WHY = cfg.roReason || 'Panel OSA nie zapisuje tego ekranu — Selly nie udostępnia tu bezpiecznego zapisu albo nie został on jeszcze sprawdzony na prawdziwym Selly.';
  const RO_TIP = 'Ten ekran w panelu OSA służy tylko do podglądu — niczego tu nie zmienisz. ' + RO_WHY + ' Kliknij, aby otworzyć go w Selly (nowa karta) i tam wprowadzić zmiany.';
  const RO_NOTE = 'Ten ekran w panelu OSA służy tylko do podglądu — niczego tu nie zmienisz. ' + RO_WHY + ' Zmiany wprowadzisz w Selly: przycisk „Zmień w Selly ↗”.';
  const isRO = () => !!(S.data && S.data.readOnly);

  const toolbar = (sub, extra, primary, selly) => el('div', { class: 'page-toolbar' }, el('div', { class: 'pt-title' }, el('h2', null, cfg.title),
    sub || isRO() ? el('div', { class: 'sub' }, isRO() ? el('span', { class: 'nat-ro tip', id: 'natRo', tabindex: '0', title: RO_NOTE }, 'tylko podgląd') : null, sub || null) : null),
    el('div', { class: 'pt-actions' }, extra, navLinks(),
      el('a', { href: selly || sellyList(), target: '_blank', rel: 'noopener', class: 'btn-secondary', title: isRO() ? RO_TIP : 'Otwiera ten sam ekran w panelu Selly, w nowej karcie' }, isRO() ? 'Zmień w Selly ↗' : 'Otwórz w Selly ↗'), primary || null));
 
  const note = (cls, ...kids) => el('div', { class: 'card ' + cls, id: 'natMsg', tabindex: '-1', role: /nat-err/.test(cls) ? 'alert' : 'status', 'aria-live': /nat-err/.test(cls) ? 'assertive' : 'polite' }, ...kids);
  const focusMsg = () => { const m = root && root.querySelector('#natMsg'); if (m && typeof m.focus === 'function') m.focus({ preventScroll: false }); };

  function errorBox(r, retry, id) {
    const gone = id != null && r.code === 'redirect';
    const title = gone ? 'Nie znaleziono w Selly: ' + what(id) : nativeErrTitle(r.code);
    return el('div', { class: 'card nat-err', id: 'natErr', role: 'alert' }, el('p', null, el('strong', null, title)),
      gone ? el('p', null, 'Pozycja mogła zostać usunięta albo link zawiera zły numer.') : null,
      el('p', { class: 'muted' }, r.error || 'Nieznany błąd'),
      el('div', { class: 'nat-actions' },
        id == null && base && Object.keys(S.q).length ? el('button', { type: 'button', class: 'secondary', id: 'natNoFilters', onclick: clearFilters, title: 'Pobiera listę bez filtrów z adresu' }, 'Pokaż bez filtrów') : null,
        el('a', { href: id != null && cfg.recordRoute ? sellyRecord(id) : sellyList(), target: '_blank', rel: 'noopener', class: 'btn-link', title: 'Otwiera ten sam ekran w panelu Selly, w nowej karcie' }, 'Otwórz w Selly ↗'),
        el('button', { type: 'button', class: 'secondary', onclick: retry, title: 'Pobiera dane z Selly ponownie' }, '↻ Odśwież')));
  }


  const showList = () => { S.page = 1; S.data = null; return loadList(); };
 
  const applyFilters = (q, mem) => { Object.assign(S, { q, mem, page: 1, data: null }); if (cfg.listHash) S.mem = q; const h = listHash(); if (base && !cfg.listHash && location.hash !== h) goList(h); else { noteMem(); showList(); } };
  const clearFilters = () => applyFilters({}, {});
  const rowKey = x => x.id ? 'i' + x.id : 'c' + JSON.stringify(x.cells.map(c => c.text));
 
  function joinPage(d, next, pg) {
    const seen = new Set(d.rows.map(rowKey));
    return { ...d, rows: d.rows.concat(next.rows.filter(x => !seen.has(rowKey(x))).map(x => ({ ...x, pg }))), pages: Math.max(Number(d.pages) || 1, Number(next.pages) || 1) };
  }




  async function loadList(quiet) {
    const my = ++seq, want = Math.min(S.page, PAGES_MAX), key = listKey(S.q);
    dirty = null; S.view = 'list'; S.key = key; if (base) S.shown = listHash();
    if (!quiet) { S.data = null; S.sel = new Map(); root.replaceChildren(toolbar('Dane na żywo z Selly — z Twoimi uprawnieniami w Selly'), loadingBox('Pobieram listę z Selly…')); }
    else { const t = root.querySelector('.nat-tablecard'); if (t) t.setAttribute('aria-busy', 'true'); }
    let d = null, page = 0, err = null;
    while (page < want && (!d || page < (Number(d.pages) || 1))) {
      const r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'list', query: page ? { ...S.q, ...BQ, p: String(page + 1) } : { ...S.q, ...BQ } });
      if (my !== seq || !root) return;
      if (!r.ok) { err = r; break; }
      page++; d = d ? joinPage(d, r.data, page) : r.data;
    }
    const msg = S.flash; S.flash = null;
    if (!d) {
      if (quiet && !['login', 'denied', 'forbidden', 'redirect'].includes(err.code)) { showMsg(note('nat-err', 'Nie udało się odświeżyć listy z Selly: ' + (err.error || 'błąd') + '. Widzisz dane pobrane wcześniej.')); const t = root.querySelector('.nat-tablecard'); if (t) t.removeAttribute('aria-busy'); return; }
      S.data = null; root.replaceChildren(toolbar(''), ...(msg ? [msg] : []), errorBox(err, () => loadList())); return;
    }

    for (const f of d.filters) if (S.q[f.name] && hiddenFilter(f, S.q[f.name], cfg.urlText)) S.mem[f.name] = S.q[f.name];
    noteMem();
    Object.assign(S, { data: d, key, page, at: Date.now(), stale: false });
    if (quiet) {
      const refs = new Set(d.rows.map(r => r.bulkRef)), y = window.scrollY, act = document.activeElement, fq = () => [...root.querySelectorAll('#natFilters [data-fname]')];
      for (const k of [...S.sel.keys()]) if (!refs.has(k)) S.sel.delete(k);
      const old = fq().map(i => [i.checked, i.value]), at = fq().indexOf(act), open = act && act.dataset ? act.dataset.open : '';
      keepTop(paintList);
      const now = fq(); if (now.length === old.length) now.forEach((i, k) => { i.checked = old[k][0]; i.value = old[k][1]; });
      const to = at >= 0 ? now[at] : open ? [...root.querySelectorAll('[data-open]')].find(x => x.dataset.open === open) : null;
      if (to) to.focus({ preventScroll: true });
      window.scrollTo(window.scrollX, y);
    } else paintList();
    syncUrl();
    if (msg) showMsg(msg);
    else if (err) showMsg(note('nat-err', 'Nie udało się wczytać kolejnej strony z Selly: ' + (err.error || 'błąd') + ' — użyj „Wczytaj kolejne z Selly”.'));
  }
 
  async function more(btn) {
    const my = seq, next = S.page + 1;
    btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = 'Wczytuję…';
    const r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'list', query: { ...S.q, ...BQ, p: String(next) } });
    if (my !== seq || !root) return;
    if (!r.ok) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = 'Wczytaj kolejne z Selly'; showMsg(note('nat-err', 'Nie udało się wczytać kolejnej strony z Selly: ' + (r.error || 'błąd') + ' — spróbuj ponownie.')); return; }
    S.data = joinPage(S.data, r.data, next);
    S.page = next;
    const y = window.scrollY;
    syncUrl();
    keepTop(paintList);
    window.scrollTo(0, y);
    const nb = root.querySelector('#natMore') || root.querySelector('#natLoaded');
    if (nb) nb.focus({ preventScroll: true });
  }

  function filterBox(d) {
    const boxes = d.filters.filter(f => f.type === 'checkbox'), others = d.filters.filter(f => f.type !== 'checkbox' && f.type !== 'hidden');
    const read = () => {
      const q = {};
      for (const i of form.querySelectorAll('[data-fname]')) {
        const n = i.dataset.fname;
        if (i.type === 'checkbox') { if (i.checked) (q[n] = q[n] || []).push(i.value); } else if (i.value) q[n] = i.value;
      }
      return q;
    };
    const apply = ev => { if (ev) ev.preventDefault(); const q = read(); applyFilters(q, Object.fromEntries(d.filters.filter(f => q[f.name] && hiddenFilter(f, q[f.name], cfg.urlText)).map(f => [f.name, q[f.name]]))); };

    const inputs = others.map((f, i) => {
      const id = 'natQ_' + i, name = f.label || filterName(f, others[i + 1]), tip = (f.label ? f.label + ' — ' : '') + 'filtr Selly (obejmuje wszystkie strony listy)' + (base && hiddenFilter(f, '', cfg.urlText) ? '. Tej frazy nie zapisujemy w adresie strony, bo mogą w niej być dane osób' : '');
      const ctl = f.type === 'select'
        ? el('select', { id, 'data-fname': f.name, title: tip }, f.options.map(o => el('option', { value: o.value, selected: o.value === f.value || null }, o.text)))
        : el('input', { id, type: f.type === 'date' ? 'date' : 'text', 'data-fname': f.name, value: f.value, placeholder: f.type === 'date' ? null : 'wpisz…', title: tip, maxlength: 100 });
      return el('div', { class: 'nat-field nat-qf' }, el('label', { class: 'nat-lbl', for: id }, name), ctl);
    });
    const statuses = boxes.length ? el('details', { class: 'nat-opts', open: boxes.some(b => b.checked) || null },
      el('summary', { title: 'Zaznacz, które statusy mają być widoczne; bez zaznaczenia Selly pokazuje domyślny zestaw' }, 'Statusy'),
      el('div', { class: 'nat-checks' }, boxes.map(b => el('label', { class: 'nat-check' }, el('input', { type: 'checkbox', 'data-fname': b.name, value: b.value, checked: b.checked || null }), ' ' + (b.label || b.value))))) : null;
    const form = el('form', { class: 'nat-filters', id: 'natFilters', onsubmit: apply },
      el('div', { class: 'nat-frow' }, inputs, el('div', { class: 'nat-fbtns' }, el('button', { type: 'button', class: 'ghost', title: 'Czyści filtry i pobiera domyślną listę z Selly', onclick: clearFilters }, 'Wyczyść'),
        el('button', { type: 'submit', class: 'secondary', title: 'Pobiera listę z Selly z wybranymi filtrami' }, 'Pokaż'))),
      statuses);

    const n = Object.keys(S.q).length, phone = typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches;
    return el('details', { class: 'nat-fold', id: 'natFold', open: !phone || n > 0 || null },
      el('summary', { title: 'Pokaż lub ukryj filtry listy (filtrowanie robi Selly — obejmuje wszystkie strony)' }, 'Filtry' + (n ? ' (' + n + ')' : '')), form);
  }

  function paintList() {
    const d = S.data, safe = safeModeState(d);
    const rows = d.rows.map((r, i) => ({ ...r, i, id: base ? recId(r.id, cfg.idText) : r.id }));
    if (S.sort != null && S.sort >= d.headers.length) S.sort = null;
    if (S.sort != null) {
      const col = S.sort, isNum = numeric(rows.map(r => (r.cells[col] || {}).text || ''));
      rows.sort((a, b) => {
        const x = (a.cells[col] || {}).text || '', y = (b.cells[col] || {}).text || '';
        if (!x && y) return 1; if (x && !y) return -1;
        const c = isNum ? num(x) - num(y) : x.localeCompare(y, 'pl');
        return S.dir === 'asc' ? c : -c;
      });
    }
    const th = (h, i) => {
      const act = S.sort === i, name = cleanHead(h), tip = headerTips[h] || headerTips[name];
      return el('th', { 'aria-sort': act ? (S.dir === 'asc' ? 'ascending' : 'descending') : 'none' },
        el('button', { type: 'button', class: 'th-sort', title: (tip || name) + ' — kliknij, aby posortować', onclick: () => {
          const isNum = numeric(d.rows.map(r => (r.cells[i] || {}).text || ''));
          if (S.sort === i) S.dir = S.dir === 'asc' ? 'desc' : 'asc'; else { S.sort = i; S.dir = isNum ? 'desc' : 'asc'; }
          if (base && !cfg.listHash) goList(listHash()); else paintList();
        } }, el('span', { class: tip ? 'tip' : null }, name), sortMark(act, S.dir === 'asc')));
    };
    const heads = d.headers.map(cleanHead);
    const admin = !!(ctx.boot && ctx.boot.isAdmin);
    const delCol = !!cfg.remove && admin && rows.some(r => r.delId);
    const modCol = !!cfg.moderate && rows.some(r => r.actId && (r.acts || []).length);
    const bk = cfg.bulk && d.bulk && (admin || !d.bulk.destructive) ? d.bulk : null;
    const bulkCol = !!bk && bk.available && rows.some(r => r.bulkRef);
    const bulkBox = r => el('input', { type: 'checkbox', 'data-bulk': r.bulkRef, checked: S.sel.has(r.bulkRef) || null, 'aria-label': 'Zaznacz: ' + ((r.cells[0] || {}).text || 'wiersz'),
      title: 'Zaznacz do działania „' + bk.label + '”', onclick: ev => ev.stopPropagation(),
      onchange: ev => { if (ev.currentTarget.checked) S.sel.set(r.bulkRef, r.pg || 1); else S.sel.delete(r.bulkRef); syncBulk(); } });
    const allBox = bulkCol ? el('input', { type: 'checkbox', id: 'natBulkAll', 'aria-label': 'Zaznacz wszystkie wczytane', title: 'Zaznacza albo odznacza wszystkie wczytane wiersze (najwyżej ' + bk.max + ' naraz)',
      onchange: ev => { const on = ev.currentTarget.checked; S.sel = new Map(); if (on) rows.filter(r => r.bulkRef).slice(0, bk.max).forEach(r => S.sel.set(r.bulkRef, r.pg || 1));
        for (const b of root.querySelectorAll('[data-bulk]')) b.checked = S.sel.has(b.dataset.bulk); syncBulk(); } }) : null;
    const bulkBtn = bk ? el('button', { type: 'button', class: 'secondary danger', id: 'natBulk', disabled: true, onclick: () => confirmBulk(bk) }) : null;
    const syncBulk = () => {
      if (!bulkBtn) return;
      const n = S.sel.size;
      const ab = root && root.querySelector('#natBulkAll'); if (ab) { const tot = root.querySelectorAll('[data-bulk]').length; ab.indeterminate = n > 0 && n < tot; ab.checked = n > 0 && n >= Math.min(tot, bk.max); }
      bulkBtn.textContent = bk.label + (n ? ' (' + n + ')' : '') + '…';
      bulkBtn.disabled = !bk.available || !n || n > bk.max;
      bulkBtn.title = !bk.available ? (bk.none || 'Niedostępne — zrób to w Selly') : !n ? 'Najpierw zaznacz wiersze w kolumnie „Zaznacz”' : n > bk.max ? 'Najwyżej ' + bk.max + ' pozycji naraz — odznacz część'
        : (cfg.bulk.tip || 'Pokaże zaznaczone pozycje i poprosi o potwierdzenie') + (bk.destructive ? ' (tylko administrator)' : '');
    };
    const cards = !!cfg.recordRoute && (!d.readOnly || rows.some(r => r.id));
    const open = r => { if (cfg.recordRoute && r.id) openRec(r.id); };
    const openBtn = r => (base ? el('a', { href: recHash(r.id), class: 'btn-secondary small', 'data-open': r.id, title: 'Otwiera kartę ' + cfg.noun + ' w panelu OSA' }, 'Otwórz')
      : el('button', { type: 'button', class: 'secondary small', 'data-open': r.id, title: 'Otwiera kartę ' + cfg.noun + ' w panelu OSA', onclick: ev => { ev.stopPropagation(); open(r); } }, 'Otwórz'));
    const anchor = (href, text) => {
      const l = cfg.cellLink && cfg.cellLink(href);
      return l ? el('a', { href: l.href, title: l.tip }, text || '→') : el('a', { href, target: '_blank', rel: 'noopener', title: 'Otwiera w Selly' }, text || '↗');
    };

    const ownRec = href => !!cfg.recordRoute && !(cfg.cellLink && cfg.cellLink(href)) && String(href).split(/[?&]/).includes('a=' + cfg.recordRoute);
    const cellBody = (c, hasCard, i) => c.links && !hasCard ? [el('span', null, c.text), el('div', { class: 'nat-links' }, c.links.map(l => [anchor(l.href, l.text), ' ']))]
      : c.href && !(hasCard && ownRec(c.href)) ? anchor(c.href, c.text) : hasCard && !i && c.text ? (base ? el('a', { class: 'cell-name', href: recHash(hasCard) }, c.text) : el('span', { class: 'cell-name' }, c.text)) : c.text;
    const skip = heads.map((h, i) => cards && dropActCol(h, rows, i));
    const acted = skip.some(Boolean);
    const roEmpty = d.readOnly && !(d.extra || []).length && !(d.settings || []).length;
    const filtered = Object.keys(S.q).length > 0;

    const table = rows.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'natTable', class: 'lv-table lv-cards' },
      el('thead', null, el('tr', null, d.headers.map((h, i) => (skip[i] ? null : th(h, i))), cards ? el('th', { title: 'Otwiera kartę ' + cfg.noun + ' w panelu OSA' + (acted ? ' — tam edycja' + (cfg.copy ? ', kopiowanie' : '') + ' i link do tej pozycji w Selly' : '') }, 'Karta') : null, modCol ? el('th', { title: 'Zatwierdza albo odrzuca wpis w Selly (przyciski pokazane przez Selly w tym wierszu)' }, 'Moderacja') : null, delCol ? el('th', { title: 'Usuwa wpis z Selly (tylko administrator, po potwierdzeniu)' }, 'Usuń') : null, bulkCol ? el('th', { class: 'nat-sel', title: 'Zaznacz wiersze do działania „' + bk.label + '” (przed wysłaniem pokażemy listę i poprosimy o potwierdzenie)' }, allBox) : null)),
      el('tbody', null, rows.map(r => el('tr', { class: cards && r.id ? 'pick' : null, 'data-id': r.id || null, onclick: tapOpen(() => open(r)) },
        r.cells.map((c, i) => (skip[i] ? null : el('td', { 'data-label': i ? heads[i] || null : null }, cellBody(c, cards && r.id, i)))),
        cards ? el('td', { class: 'nat-open' }, r.id ? openBtn(r) : '') : null,
        modCol ? el('td', { class: 'nat-mod', 'data-label': 'Moderacja' }, (r.acts || []).map(k => modButton(r.actId, k, r.pg, safe))) : null,
        delCol ? el('td', { class: 'nat-open' }, r.delId ? el('button', { type: 'button', class: 'secondary small danger', 'data-del': r.delId, disabled: safe || (cfg.remove.blocked && cfg.remove.blocked(r, d.headers)) ? true : null, title: safeModeTip(safe, (cfg.remove.blocked && cfg.remove.blocked(r, d.headers)) || cfg.remove.tip || 'Usuwa ten wpis z Selly (tylko administrator, po potwierdzeniu)'), onclick: ev => { ev.stopPropagation(); confirmDelete(r.delId, true); } }, 'Usuń') : '') : null,
        bulkCol ? el('td', { class: 'nat-sel', 'data-label': 'Zaznacz' }, r.bulkRef ? bulkBox(r) : '') : null))))) :
      emptyState({ id: 'natEmpty', text: roEmpty ? 'Selly nie pokazuje tu listy do odczytu (strona może być zbudowana inaczej albo nic tu jeszcze nie ma).' : filtered ? 'Brak pozycji dla tych filtrów.' : 'Selly nie ma tu jeszcze żadnych pozycji.',
        hint: roEmpty ? 'Otwórz ją w Selly.' : filtered ? 'Zmień filtry albo kliknij „Wyczyść”.' : null,
        action: roEmpty ? { href: sellyList(), label: 'Otwórz w Selly ↗', tip: 'Otwiera ten sam ekran w panelu Selly, w nowej karcie' } : null });
    const pages = Number(d.pages) || 1, rest = S.page < pages;
    const loaded = rows.length ? el('div', { class: 'nat-loaded muted', id: 'natLoaded', tabindex: '-1', 'aria-live': 'polite' },
      'Wczytano ' + rows.length + ' ' + (rows.length === 1 ? 'pozycję' : 'pozycji') + ' z Selly' + (pages > 1 ? ' (strony 1–' + S.page + ' z ' + pages + ')' : '') + '. ',
      rest ? el('button', { type: 'button', class: 'secondary', id: 'natMore', title: 'Pobiera następną stronę listy z Selly (jedno żądanie do Selly) i dopisuje ją pod wczytanymi', onclick: ev => more(ev.currentTarget) }, 'Wczytaj kolejne z Selly') : null) : null;
    const add = cfg.create && d.canCreate ? base && !safe ? el('a', { href: '#' + base + '/nowy', class: 'btn-primary', id: 'natNew', title: cfg.create.tip || 'Dodaje nową pozycję w Selly' }, cfg.create.label || 'Dodaj') : el('button', { type: 'button', class: 'primary', id: 'natNew', disabled: safe ? true : null, title: safeModeTip(safe, cfg.create.tip || 'Dodaje nową pozycję w Selly'), onclick: showCreate }, cfg.create.label || 'Dodaj') : null;
    if (add && gate) gateWrite(add, gate);
    fresh.set(S.at);
    syncBulk();
    root.replaceChildren(
      toolbar(rows.length + ' ' + (rows.length === 1 ? 'pozycja' : 'pozycji') + (pages > 1 ? ' (wczytane strony 1–' + S.page + ' z ' + pages + ')' : ''), [fresh.node, bulkBtn,cfg.moderate && modNoneNote(d) ? el('button', { type: 'button', class: 'secondary', id: 'natModNone', disabled: true, title: d.act.none }, 'Moderacja…') : null, cfg.remove && admin && delNoneNote(d) && !delCol ? el('button', { type: 'button', class: 'secondary danger', id: 'natDelNone', disabled: true, title: d.del.none }, 'Usuń…') : null], add),
      safeBanner(safe, sellyList()), d.readOnly && !cfg.moderate ? null : gateNote(),
      d.filters.length || !d.readOnly ? el('div', { class: 'card' }, filterBox(d)) : null, cfg.listTools ? cfg.listTools({ query: { ...S.q }, call: sellyCall }) : null, el('div', { class: 'card nat-tablecard' }, table, loaded),
      (d.settings || []).length ? el('div', { class: 'card', id: 'natSettings' }, el('h3', null, 'Ustawienia (tylko podgląd)'), el('dl', { class: 'ord-dl' }, d.settings.flatMap(f => [el('dt', null, f.label || f.name), el('dd', null, f.value)]))) : null,
      (d.extra || []).map(t => el('div', { class: 'card nat-extra' }, el('div', { class: 'table-wrap' }, el('table', { class: 'lv-table lv-cards' }, el('thead', null, el('tr', null, t.headers.map(h => el('th', { title: cleanHead(h) }, cleanHead(h))))), el('tbody', null, t.rows.map(r => el('tr', null, r.map((c, i) => el('td', { 'data-label': i ? cleanHead(t.headers[i]) || null : null }, c))))))))));
  }


  async function showRecord(id) {
    const my = ++seq; dirty = null; S.view = 'card';
    root.replaceChildren(toolbar(''), el('div', { class: 'nat-recbar' }, backLink()), loadingBox('Pobieram kartę z Selly…'));
    const r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'record', id });
    if (my !== seq || !root) return;
    if (!r.ok) { root.replaceChildren(toolbar(''), el('div', { class: 'nat-recbar' }, backLink()), errorBox(r, () => showRecord(id), id)); return true; }
    if (base && looksEmpty(r.data) && !(S.data && S.data.rows.some(x => String(x.id) === id))) {
      root.replaceChildren(toolbar(''), el('div', { class: 'nat-recbar' }, backLink()), errorBox({ code: 'redirect', error: 'Selly pokazało pusty formularz zamiast danych tej pozycji.' }, () => showRecord(id), id)); return true;
    }
    S.rec = r.data; S.recId = id; paintRecord(id);
    return true;
  }
  async function showCreate() {
    const my = ++seq; dirty = null; S.view = 'card';
    if (cfg.create.open) {
      const host = el('div', { id: 'natCreateHost' }, loadingBox('Otwieram…'));
      root.replaceChildren(toolbar(''), host);
      Promise.resolve().then(() => cfg.create.open({ host, back: () => { S.stale = true; if (base) go(backHash()); else showList(); } })).catch(() => { if (my === seq && root) host.replaceChildren(errorBox({ error: 'Nie udało się wczytać widoku. Odśwież stronę.' }, showCreate)); });
      return;
    }
    root.replaceChildren(toolbar(''), loadingBox('Pobieram formularz dodawania z Selly…'));
    const r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'new' });
    if (my !== seq || !root) return;
    if (!r.ok) { root.replaceChildren(toolbar(''), el('div', { class: 'nat-recbar' }, backLink()), errorBox(r, showCreate)); return; }
    S.rec = r.data; S.recId = null; paintRecord(null);
  }

 
 
  async function copyFrom(id) {
    if (S.rec && S.recId === id) { showCopy(S.rec); return; }
    const my = ++seq;
    root.replaceChildren(toolbar(''), el('div', { class: 'nat-recbar' }, backLink()), loadingBox('Pobieram kartę z Selly…'));
    const r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'record', id });
    if (my !== seq || !root) return;
    if (!r.ok) { root.replaceChildren(toolbar(''), el('div', { class: 'nat-recbar' }, backLink()), errorBox(r, () => copyFrom(id), id)); return; }
    showCopy(r.data);
  }
  async function showCopy(src) {
    const my = ++seq; dirty = null; S.view = 'card';
    root.replaceChildren(toolbar(''), loadingBox('Pobieram formularz dodawania z Selly…'));
    const r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'new' });
    if (my !== seq || !root) return;
    if (!r.ok) { root.replaceChildren(toolbar(''), el('div', { class: 'nat-recbar' }, backLink()), errorBox(r, () => showCopy(src))); return; }
    const want = new Set(cfg.copy.fields), pre = Object.fromEntries(src.fields.filter(f => want.has(f.name) && f.editable).map(f => [f.name, f.value]));
    S.plan = cfg.copy.plan ? cfg.copy.plan({ src, form: r.data, vals: pre, fields: cfg.copy.fields, url: sellyRecord(src.id), sample: S.data ? S.data.rows.map(x => (x.cells || []).map(c => c.text).join(' ')).join(' ').slice(0, 20000) : '' }) : null;
    S.rec = r.data; S.recId = null; S.prefill = S.plan ? S.plan.values : pre; paintRecord(null);
  }

  const ctl = (f, isNew) => {
    const common = { 'data-field': f.name, id: 'natF_' + f.name, title: ftip(f), required: isNew && (S.rec.required || []).includes(f.name) || null };
    if (f.type === 'checkbox') return el('input', { ...common, type: 'checkbox', 'data-on': f.onValue || 'on', checked: f.value !== '' || null });
    if (f.type === 'select' || f.type === 'radio') return el('select', common, (f.options || []).map(o => el('option', { value: o.value, selected: o.value === f.value || null }, o.text)));
    if (f.type === 'textarea') return el('textarea', { ...common, rows: 3 }, f.value);
    return el('input', { ...common, type: f.type === 'date' || f.type === 'time' ? f.type : 'text', value: f.value });
  };


  const PREVIEW_TIP = 'Podgląd w panelu jest oczyszczony (bez skryptów, ramek, zdarzeń i stylów; obrazy jako linki). Sklep dostanie treść dokładnie taką, jak w polu obok.';
  function stripNotice(v, idSuffix) {
    const r = stripReport(v);
    if (!r.total) return null;
    return el('div', { class: 'nat-strip' + (r.active.length ? ' nat-strip-active' : ''), id: 'natStrip' + (idSuffix || ''), role: 'status' },
      r.active.length ? el('p', null, el('strong', null, 'Podgląd nie pokazuje elementów, które w sklepie zadziałają: '), reportText(r.active),
        '. Selly zapisze je dokładnie tak, jak są wpisane — upewnij się, że to zamierzone.') : null,
      r.other.length ? el('p', { class: 'muted' }, 'Podgląd pomija też: ' + reportText(r.other) + ' — w sklepie zostaną bez zmian.') : null);
  }
  function contentEditor(f, d, isNew, onChange) {
    const max = d.contentMax || 0;
    const ta = el('textarea', { 'data-field': f.name, id: 'natF_' + f.name, class: 'nat-code', rows: 18, spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off',
      'aria-label': lab(f) + ' — kod HTML', title: 'Kod HTML treści — trafi do Selly dokładnie w tej postaci (nic nie jest poprawiane ani usuwane)' });
    ta.value = f.value;
    const stats = el('span', { class: 'muted nat-cstats', id: 'natStats_' + f.name, title: max ? 'Limit panelu: ' + max.toLocaleString('pl-PL') + ' znaków (dłuższą treść zmienisz w Selly)' : null });
    const prev = el('div', { class: 'nat-html nat-cprev', 'data-preview': f.name, title: PREVIEW_TIP });
    const notice = el('div', { 'data-strip': f.name });
    let timer = 0;
    const refresh = () => {
      timer = 0;
      prev.replaceChildren(safePreview(ta.value));
      notice.replaceChildren(stripNotice(ta.value, '_' + f.name) || '');
      const st = contentStats(ta.value, max);
      stats.textContent = st.chars.toLocaleString('pl-PL') + (max ? ' / ' + max.toLocaleString('pl-PL') : '') + ' znaków · ' + st.lines + ' wierszy' + (st.over ? ' — za długa' : '');
      stats.classList.toggle('nat-over', st.over);
    };
    ta.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(refresh, 200); });
    refresh();
    const reset = el('button', { type: 'button', class: 'secondary small', id: 'natReset_' + f.name, title: 'Wstawia z powrotem treść z chwili otwarcia karty (Twoje zmiany w treści znikną)', onclick: async () => {
      if (nl(ta.value) !== nl(f.value) && !await askConfirm('Przywrócić treść z Selly? Twoje zmiany w treści znikną.', { title: 'Przywrócić treść z Selly?', confirmLabel: 'Przywróć' })) return;
      ta.value = f.value; refresh(); onChange();
    } }, isNew ? 'Wyczyść' : 'Przywróć treść z Selly');
    return el('details', { class: 'nat-opts nat-content', id: 'natContent_' + f.name, open: isNew || null },
      el('summary', { title: 'Rozwiń, aby edytować kod HTML i zobaczyć podgląd' }, (cfg.contentTitle || lab(f)) + ' — edytor HTML'),
      el('p', { class: 'muted' }, 'Edytujesz kod HTML. Po lewej kod, po prawej podgląd (bez skryptów i stylów). Do Selly trafi dokładnie to, co wpiszesz.'),
      el('div', { class: 'nat-cgrid' },
        el('label', { class: 'nat-field' }, el('span', { class: 'nat-lbl' }, 'Kod HTML'), ta),
        el('div', { class: 'nat-field' }, el('span', { class: 'nat-lbl tip', title: PREVIEW_TIP }, 'Podgląd'), prev)),
      el('div', { class: 'nat-actions' }, stats, reset), notice);
  }
 
  function contentReadOnly(f, id, reason) {
    const box = f.type === 'secret' || !f.value ? null : el('div', { class: 'nat-html', 'data-html': f.name, title: 'Podgląd treści z Selly (oczyszczony z niebezpiecznych elementów); treść edytujesz w Selly' });
    if (box) box.append(safePreview(f.value));
    return el('div', { class: 'card', 'data-content-ro': f.name }, el('h3', null, lab(f) + ' (tylko do odczytu)'),
      reason ? el('p', { class: 'muted', id: 'natWhy_' + f.name }, reason) : null, box,
      id == null ? null : el('p', { class: 'muted' }, el('a', { href: sellyRecord(id), target: '_blank', rel: 'noopener', class: 'btn-secondary', title: 'Treść HTML zmienisz w Selly' }, 'Edytuj w Selly ↗')));
  }

 
  function paintRecord(id, message, keep) {
    const at = vseq;
    const isNew = id == null, orig = Object.fromEntries(S.rec.fields.map(f => [f.name, f.value]));
    const pre0 = isNew ? S.prefill : null; S.prefill = null; if (!pre0) S.plan = null;
    const plan = S.plan, ctlOf = n => root.querySelector('#natEdit [data-field="' + CSS.escape(n) + '"]');
    const pget = n => { const i = ctlOf(n); return i ? i.value : ''; }, pset = (n, v) => { const i = ctlOf(n); if (i) { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } };
    const d = pre0 ? { ...S.rec, fields: S.rec.fields.map(f => Object.prototype.hasOwnProperty.call(pre0, f.name) ? { ...f, value: pre0[f.name] } : f) } : S.rec;
    const cNames = d.content || [], isC = f => cNames.includes(f.name) || !!f.content;
    const edit = d.fields.filter(f => f.editable && !isC(f)), cEdit = d.canSave ? d.fields.filter(f => f.editable && isC(f)) : [];
    const basic = edit.filter(f => !isAdv(f.name)), adv = edit.filter(f => isAdv(f.name));
    const htmlNames = d.html || [];
    const info = isNew ? [] : d.fields.filter(f => !f.editable && !isC(f) && f.value !== '' && !htmlNames.includes(f.name) && !(cfg.infoHide && cfg.infoHide(f)) && (d.readOnly || f.type === 'secret' || (f.type !== 'checkbox' && f.type !== 'radio')));
    const htmlCards = isNew ? [] : d.fields.filter(f => htmlNames.includes(f.name) && f.value).map(f => {
      const box = el('div', { class: 'nat-html', 'data-html': f.name, title: 'Podgląd treści z Selly (oczyszczony z niebezpiecznych elementów); treść edytujesz w Selly' });
      box.append(safePreview(f.value));
      return el('div', { class: 'card' }, el('h3', null, lab(f) + ' (tylko do odczytu)'), box,
        el('p', { class: 'muted' }, el('a', { href: sellyRecord(id), target: '_blank', rel: 'noopener', class: 'btn-link', title: 'Treść HTML edytujesz w Selly — panel nie zmienia jej, żeby nic nie zepsuć' }, 'Edytuj w Selly ↗')));
    });
    const contentRO = d.fields.filter(f => isC(f) && !cEdit.includes(f) && (f.value || f.reason)).map(f => contentReadOnly(f, id, f.reason || (d.canSave ? '' : 'Edycja wyłączona — formularz w Selly wygląda inaczej niż oczekiwano.')));
    const shown = f => f.type === 'select' || f.type === 'radio' ? (((f.options || []).find(o => o.selected) || {}).text || f.value) : f.value;
    const tip0 = 'Najpierw ' + (isNew ? 'wypełnij' : 'zmień') + ' któreś z pól';
    const save = el('button', { type: 'button', class: 'primary', id: 'natSave', 'data-save-key': '', disabled: true, title: tip0 }, isNew ? 'Dodaj w Selly' : 'Zapisz w Selly');
    if (gate) gateWrite(save, gate);
    const quick = !isNew && cfg.quick ? cfg.quick(d) : [];
    const collect = () => {
      const ch = {};
      for (const i of root.querySelectorAll('#natEdit [data-field]')) {
        const n = i.dataset.field, v = i.type === 'checkbox' ? (i.checked ? i.dataset.on : '') : i.value;
        if (!isNew && was0 && ctlVal(i) === was0.get(i)) continue;
        if (nl(v) !== nl(orig[n])) ch[n] = v;
      }
      return ch;
    };
    const over = () => cEdit.some(f => { const i = root.querySelector('#natF_' + CSS.escape(f.name)); return i && contentStats(i.value, d.contentMax).over; });

    const chg = el('span', { class: 'nat-chg', id: 'natChg', 'aria-live': 'polite' });
    const ctlVal = i => (i.type === 'checkbox' ? (i.checked ? '1' : '0') : i.value);
    const normCtl = v => String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim();
    const sameCtl = (a, b) => normCtl(a) === normCtl(b);
    let was0 = null;
    const touched = () => (was0 ? [...root.querySelectorAll('#natEdit [data-field]')].filter(i => !sameCtl(ctlVal(i), was0.get(i))) : []);
    const undo = el('button', { type: 'button', class: 'ghost', id: 'natUndo', title: 'Przywraca wartości z chwili otwarcia ' + (isNew ? 'formularza' : 'karty') + ' (nic nie jest wysyłane do Selly)', onclick: () => {
      for (const i of touched()) { if (i.type === 'checkbox') i.checked = was0.get(i) === '1'; else i.value = was0.get(i); i.dispatchEvent(new Event('input', { bubbles: true })); }
      sync(); save.focus();
    } }, 'Cofnij zmiany');
    const shownCtl = (i, v) => (i.type === 'checkbox' ? (v === '1' ? 'tak' : 'nie') : i.tagName === 'SELECT' ? (([...i.options].find(o => o.value === v) || {}).textContent || v) : v);
    const chgs = changeList('natChgs', () => (cEdit.length ? contentDiffs(Object.fromEntries(Object.entries(collect()).filter(([n]) => cEdit.some(f => f.name === n))), isNew ? null : orig, 'Bar_') : []));
    const rowOf = i => { const n = i.dataset.field, b = was0.get(i), v = ctlVal(i), html = cEdit.some(f => f.name === n), len = t => (t ? 'HTML, ' + nl(t).length.toLocaleString('pl-PL') + ' znaków' : ''); return { label: lab(byName(n)), before: html ? len(b) : shownCtl(i, b), after: html ? len(v) : shownCtl(i, v) }; };
    const bar = el('div', { class: 'nat-savebar', id: 'natSaveBar', hidden: true }, chgs.node, chg, undo, save);
    const sync = () => {
      const n = Object.keys(collect()).length, tooLong = over(), tl = touched(), t = tl.length;
      save.disabled = !n || tooLong;
      save.title = tooLong ? 'Treść przekracza limit panelu (' + (d.contentMax || 0).toLocaleString('pl-PL') + ' znaków) — skróć ją albo zmień w Selly' : n ? SAVE_TIP : tip0;
      if (!isNew) chgs.set(tl.map(rowOf), tl.some(i => cEdit.some(f => f.name === i.dataset.field)));
      bar.hidden = !(t || (pre0 && n));
      undo.hidden = !t;
      chg.textContent = t ? 'Zmieniono: ' + t + ' ' + (t === 1 ? 'pole' : t < 5 ? 'pola' : 'pól') : pre0 && n ? 'Skopiowane wartości — sprawdź i dodaj' : '';
      if (plan) plan.sync(pget);
    };
    dirty = () => touched().length > 0 || ((!!pre0 || cEdit.length > 0) && Object.keys(collect()).length > 0);
    mine = collect;
    let busy = false;
    const once = async (fn, b) => { if (busy) return; busy = true; const t = b.textContent; b.textContent = 'Zapisuję…'; b.setAttribute('aria-busy', 'true'); try { await fn(); } finally { busy = false; b.textContent = t; b.removeAttribute('aria-busy'); } };
    save.addEventListener('click', () => {
      const why = isNew && plan && plan.stop(pget);
      if (why) { showMsg(note('nat-err', why)); return; }
      return once(() => (isNew ? confirmCreate(collect(), plan && { confirm: plan.confirm(pget), done: plan.done(pget) }) : confirmSave(id, collect(), orig)), save);
    });

    const fieldEl = f => {
      const tip = cfg.fieldTips && cfg.fieldTips[f.name], req = isNew && (d.required || []).includes(f.name);
      const text = el('span', { class: 'nat-lbl' + (tip ? ' tip' : ''), title: tip || null }, lab(f), req ? el('span', { class: 'nat-req', title: 'Pole wymagane' }, ' *') : null);
      if (f.type === 'checkbox') return el('label', { class: 'nat-field nat-check nat-switchrow', for: 'natF_' + f.name }, ctl(f, isNew), text);
      return el('div', { class: 'nat-field' }, el('label', { for: 'natF_' + f.name, class: 'nat-lbl-wrap' }, text), ctl(f, isNew));
    };
 
    const groups = list => {
      const pre = f => String(f.name).split(/[_[]/)[0];
      if (list.filter(f => f.type !== 'checkbox').length < 6) return [el('div', { class: 'nat-form' }, list.map(fieldEl))];
      const plain = list.filter(f => f.type !== 'checkbox'), flags = list.filter(f => f.type === 'checkbox');
      const out = []; let loose = [];
      const flush = () => { if (loose.length) out.push(el('div', { class: 'nat-form' }, loose.map(fieldEl))); loose = []; };
      for (let i = 0; i < plain.length;) {
        let j = i; while (j < plain.length && pre(plain[j]) === pre(plain[i])) j++;
        if (j - i >= 2) { flush(); out.push(el('fieldset', { class: 'nat-group', 'data-group': pre(plain[i]) }, el('legend', null, prettyName(pre(plain[i]))), el('div', { class: 'nat-form' }, plain.slice(i, j).map(fieldEl)))); }
        else loose.push(...plain.slice(i, j));
        i = j;
      }
      flush();
      if (flags.length) out.push(el('fieldset', { class: 'nat-group nat-flags' }, el('legend', null, 'Opcje'), el('div', { class: 'nat-checks' }, flags.map(fieldEl))));
      return out;
    };
    const editable = (edit.length || cEdit.length) && d.canSave;
    root.replaceChildren(
      toolbar(isNew ? ((cfg.create && cfg.create.title) || 'Nowa pozycja') : cfg.recordTitle(id), null, null, !isNew && cfg.recordRoute ? sellyRecord(id) : null),
      message || null,
      el('div', { class: 'nat-recbar' }, backLink(),
        isNew || !cfg.copy || !d.canCreate ? null : base ? el('a', { href: '#' + base + '/nowy?kopia=' + encodeURIComponent(id), class: 'btn-secondary', id: 'natCopy', write: gate, title: cfg.copy.tip }, cfg.copy.label) : el('button', { type: 'button', class: 'secondary', id: 'natCopy', write: gate, title: cfg.copy.tip, onclick: async () => { if (await mayLeave()) showCopy(d); } }, cfg.copy.label),
        !isNew && cfg.remove && !d.readOnly && ctx.boot && ctx.boot.isAdmin ? [delNoneNote(d) ? el('button', { type: 'button', class: 'secondary danger', id: 'natDelete', disabled: true, title: d.del.none }, 'Usuń') : el('button', { type: 'button', class: 'secondary danger', id: 'natDelete', disabled: d.paused ? true : null, title: safeModeTip(d.paused, cfg.remove.tip || 'Usuwa ten wpis z Selly (tylko administrator, po potwierdzeniu)'), onclick: () => confirmDelete(id) }, 'Usuń')] : null,
        null),
      safeBanner(safeModeState(d), !isNew && cfg.recordRoute ? sellyRecord(id) : sellyList()),
      d.canSave ? gateNote() : null,
      d.canSave || d.readOnly || d.paused ? null : el('div', { class: 'card nat-err', id: 'natNoSave' }, el('p', null, 'Formularz w Selly wygląda inaczej niż oczekiwano — ' + (isNew ? 'dodawanie' : 'edycja') + ' wyłączona. Użyj Selly.')),
      info.length ? el('div', { class: 'card' }, el('h3', null, 'Dane'), el('dl', { class: 'ord-dl', id: 'natInfo' }, info.flatMap(f => [el('dt', null, lab(f)), el('dd', { class: f.type === 'secret' ? 'tip' : null, title: f.type === 'secret' ? 'Wartość poufna — ukryta przez serwer panelu; zobaczysz ją tylko w Selly' : null }, shown(f))]))) : null,
      !isNew && cfg.recordInfo ? cfg.recordInfo({ d, url: sellyRecord(id) }) : null,
      ...htmlCards,
      editable ? el('div', { class: 'card', id: 'natEdit', oninput: sync, onchange: sync }, el('h3', null, isNew ? 'Nowa pozycja' : 'Edycja'),
        el('p', { class: 'muted' }, isNew ? 'Wypełnij pola (z gwiazdką — wymagane).' : 'Zmieniasz tylko wybrane pola. Wysyłka e-maila i załączniki z tego ekranu są wyłączone.'),
        basic.length ? groups(basic) : null,
        adv.length ? el('details', { class: 'nat-opts', id: 'natAdv' }, el('summary', { title: 'Pola rzadziej zmieniane — rozwiń, aby je zobaczyć i edytować' }, cfg.advancedTitle || 'Ustawienia zaawansowane'),
          groups(adv)) : null,
        cEdit.map(f => contentEditor(f, d, isNew, sync)),
        quick.length ? el('div', { class: 'nat-actions nat-quick' }, el('span', { class: 'muted tip', title: 'Gotowe zmiany jednym kliknięciem. Zapytamy tylko, gdy zmiana jest ryzykowna (np. termin kuponu).' }, 'Szybkie zmiany:'),
          quick.map(q => el('button', { type: 'button', class: 'secondary', 'data-quick': q.key || null, title: q.tip, onclick: ev => once(() => confirmSave(id, q.changes, orig), ev.currentTarget) }, q.label))) : null,
        bar) : null,
      ...contentRO,
      !isNew && cfg.send && d.canSave ? sendBlock(id) : null,
      !isNew && cfg.recordExtra && d.canSave ? cfg.recordExtra({ id, d, admin: !!(ctx.boot && ctx.boot.isAdmin), reload: () => { if (root && at === vseq) reloadKeep(id, orig); } }) : null,
      ...(d.tables || []).map((t, i) => { const hs = t.headers.map(cleanHead); return t.rows.length ? el('div', { class: 'card', 'data-rectable': String(i) }, el('h3', null, (i === 0 && d.tables.length > 1) || !HIST_HEAD.test(hs.join(' ')) ? 'Pozycje' : 'Historia zdarzeń'),
        el('div', { class: 'table-wrap' }, el('table', { class: 'lv-table lv-cards' }, el('thead', null, el('tr', null, hs.map(h => el('th', { title: h }, h)))),
          el('tbody', null, t.rows.map(r => el('tr', null, r.map((c, k) => el('td', { 'data-label': k ? hs[k] || null : null }, c)))))))) : null; }));
    if (gate && !canWrite(gate)) for (const i of root.querySelectorAll('#natEdit :is(input, select, textarea, [data-quick], [id^=natReset_])')) i.disabled = true;
    was0 = new Map([...root.querySelectorAll('#natEdit [data-field]')].map(i => [i, ctlVal(i)]));
    if (keep) {
      const lost = putValues(root.querySelector('#natEdit') || root, keep);
      sync();
      if (message) message.append(lostNote(lost, keep, n => lab(byName(n))));
    }
    if (message) { lastMsg = message; focusMsg(); }
    if (pre0) { if (!message) root.querySelector('.page-toolbar').after(el('div', { class: 'card', id: 'natCopyNote' }, cfg.copy ? cfg.copy.note : 'Skopiowano wartości — sprawdź je i zapisz.', plan ? plan.node({ get: pget, set: pset }) : null)); sync(); }
  }

  const byName = n => (S.rec && S.rec.fields.find(f => f.name === n)) || { name: n };
  const names = list => list.map(n => lab(byName(n))).join(', ');




  async function reloadKeep(id, seen, msg, left = mine) {
    if (!Object.keys(left()).length) { dirty = null; const shown = await showRecord(id); if (shown && msg) showMsg(msg); return; }
    const my = ++seq, r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'record', id });
    if (my !== seq || !root) return;
    const box = msg || note('', el('p', null, 'Karta odświeżona z Selly — Twoje niezapisane zmiany zostały w formularzu.'));
    if (!r.ok || !r.data.canSave) { box.append(el('p', { class: 'muted' }, 'Nie udało się odświeżyć karty z Selly' + (r.ok ? '' : ': ' + (r.error || 'błąd')) + '. Twoje niezapisane zmiany są nadal w formularzu.')); showMsg(box); return; }
    const keep = left(), rows = sellyDrift(seen, r.data.fields, keep).filter(x => x.mine != null);
    if (rows.length) box.append(el('p', null, 'Uwaga: te pola mają w Selly inną wartość niż wpisana przez Ciebie. Zanim zapiszesz, porównaj:'), driftTable(rows, lab));
    S.rec = r.data; paintRecord(id, box, keep);
  }
  const conflict = (id, orig, changes) => { const my = seq; return showConflict({ p: 'nat', msg: note, show: showMsg, orig, changes, mine: () => mine(), labelOf: lab, fields: d => d.fields,
    read: () => sellyCall({ op: 'read', screen: cfg.screen, view: 'record', id }), alive: () => !!root && my === seq, reload: async () => { if (await mayLeave()) { dirty = null; showRecord(id); } },
    paint: (d, m, keep) => { S.rec = d; paintRecord(id, m, keep); } }); };

  function modal(title, body, okLabel, onOk) {
    return ask({ id: 'natConfirm', title, body, confirmLabel: okLabel, focus: 'cancel', onConfirm: ({ close }) => onOk(close) }).close;
  }
  const diffTable = (diff, head) => el('table', { id: 'natDiff' }, el('thead', null, el('tr', null, el('th', null, 'Pole'), head.map(h => el('th', null, h)))),
    el('tbody', null, diff.map(x => el('tr', null, el('td', null, lab(x)),
      head.length > 1 ? el('td', { class: 'nat-before' }, x.beforeText || '—') : null, el('td', null, el('strong', null, x.afterText || '—'))))));
 
  function contentDiffs(changes, before, sfx = '') {
    const names = Object.keys(changes).filter(n => (S.rec.content || []).includes(n));
    return names.map(n => {
      const ld = lineDiff(before ? before[n] : '', changes[n]), h = hunks(ld.ops);
      const f = S.rec.fields.find(x => x.name === n) || { name: n };
      const rows = h.items.map(o => o.gap ? el('div', { class: 'nat-ld-gap' }, '… ' + o.gap + ' niezmienionych wierszy …')
        : el('div', { class: 'nat-ld nat-ld-' + (o.t === '+' ? 'add' : o.t === '-' ? 'del' : 'eq') }, el('span', { class: 'nat-ld-sign', 'aria-hidden': 'true' }, o.t), o.s || ' '));
      return el('div', { 'data-cdiff': n },
        before ? el('details', { class: 'nat-opts', id: 'natLineDiff_' + sfx + n }, el('summary', { title: 'Pokazuje dodane (+) i usunięte (−) wiersze kodu HTML' }, lab(f) + ': zmienione wiersze (+' + ld.added + ' / −' + ld.removed + ')' + (ld.approx ? ' — w przybliżeniu' : '')),
          el('div', { class: 'nat-ldiff' }, rows, h.cut ? el('div', { class: 'nat-ld-gap' }, '… dalsze zmiany pominięte (zobacz w edytorze) …') : null)) : null,
        sfx ? null : stripNotice(changes[n], 'Dlg_' + n));
    });
  }


  const MOD = { approve: { label: 'Zatwierdź', tip: 'Zatwierdza wpis — będzie widoczny w sklepie' }, reject: { label: 'Odrzuć', tip: 'Odrzuca wpis — zniknie ze sklepu (po potwierdzeniu)' } };
 
  const modNoneNote = d => !!(d && d.act && d.act.available === false);
  const listQuery = pg => { const q = { ...S.q }; if (pg > 1) q.p = String(pg); return q; };
  const modButton = (id, kind, pg, safe) => el('button', { type: 'button', class: 'secondary small', write: gate, 'data-act': kind, 'data-act-id': id, disabled: safe ? true : null, title: safeModeTip(safe, (cfg.moderate[kind] && cfg.moderate[kind].tip) || MOD[kind].tip),
    onclick: ev => { ev.stopPropagation(); const b = ev.currentTarget; b.disabled = true; moderate(id, kind, pg).finally(() => { if (b.isConnected) b.disabled = false; }); } }, (cfg.moderate[kind] && cfg.moderate[kind].label) || MOD[kind].label);
  const listMsg = (cls, text) => { const old = root && root.querySelector('#natMsg'); if (old) old.remove(); const tb = root && root.querySelector('.page-toolbar'); if (tb) tb.after(typeof cls === 'object' ? cls : note(cls, Array.isArray(text) ? text : el('p', null, text)));  focusMsg(); };
  async function moderate(id, kind, pg) {
    const at = vseq, query = listQuery(pg), label = (cfg.moderate[kind] && cfg.moderate[kind].label) || MOD[kind].label;
    const pre = await sellyCall({ op: 'act', screen: cfg.screen, id, act: kind, query, dryRun: true });
    if (!root || at !== vseq) return;
    if (!pre || !pre.ok) { listMsg('nat-err', (pre && pre.error) || 'Nie udało się przygotować czynności'); return; }
    const run = async close => {
      const r = await sellyCall({ op: 'act', screen: cfg.screen, id, act: kind, query });
      if (close) close();
      const ok = !!(r && r.ok), t = !ok ? label + ' — nie powiodło się: ' + ((r && r.error) || 'błąd') : r.data.verified ? (kind === 'approve' ? 'Zatwierdzono w Selly.' : 'Odrzucono w Selly.') : (r.data.note || 'Selly nie potwierdziło zmiany — sprawdź w Selly.');
      if (moved(at, what(id) + ': ' + t, !ok || !r.data.verified)) return;
      if (!ok) { listMsg('nat-err', t); return; }
      S.flash = note(r.data.verified ? 'nat-ok' : 'nat-err', el('p', null, t));
      await loadList();
    };
    if (kind === 'approve') return run(null);
    ask({ id: 'natActConfirm', title: (cfg.moderate.reject && cfg.moderate.reject.title) || 'Odrzucić wpis?', confirmLabel: label, focus: 'cancel',
      body: el('div', null, el('p', null, (cfg.recordTitle ? cfg.recordTitle(id) : 'Wpis nr ' + id) + ' — ' + label.toLowerCase() + ' w Selly?'), pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null),
      onConfirm: ({ close }) => run(close) });
  }
 
 
  const delNoneNote = d => !!(d && d.del && d.del.available === false);
  async function confirmDelete(id, fromList) {
    const at = vseq;
    const show = node => { if (fromList) listMsg(node); else showMsg(node); };
    const pre = await sellyCall({ op: 'delete', screen: cfg.screen, id, dryRun: true });
    if (!root || at !== vseq) return;
    if (!pre || !pre.ok) { show(note('nat-err', el('p', null, (pre && pre.error) || 'Nie udało się przygotować usunięcia'))); return; }

    const name = pre.data.label || rowName(id), effect = [cfg.remove.body ? cfg.remove.body(id) : '', cfg.remove.body && cfg.remove.effect ? '' : pre.data.warn || ''].filter(Boolean).join(' ');
    ask({ id: 'natDelConfirm', title: (cfg.remove.title || 'Usunąć wpis?').replace(/\?$/, '') + (name ? ' „' + name + '”?' : '?'), danger: true, confirmLabel: 'Usuń', focus: 'cancel',
      body: el('div', null, el('p', null, effect || 'Zniknie z Selly: ' + (cfg.recordTitle ? cfg.recordTitle(id) : 'wpis nr ' + id) + '.'), /cofnąć/.test(effect) ? null : el('p', null, el('strong', null, 'Tego nie można cofnąć.'))),
      onConfirm: async ({ close }) => {
        const r = await sellyCall({ op: 'delete', screen: cfg.screen, id });
        close();
        if (moved(at, what(id) + ': ' + (r && r.ok ? 'usunięto w Selly.' : 'usuwanie nie powiodło się — ' + ((r && r.error) || 'błąd')), !(r && r.ok))) return;
        if (!r || !r.ok) { show(note('nat-err', el('p', null, 'Usuwanie nie powiodło się: ' + ((r && r.error) || 'błąd')))); return; }
        await toList(note('nat-ok', 'Usunięto w Selly' + (name ? ': ' + name : '') + '.'));
        if (cfg.remove.onDone) { try { cfg.remove.onDone(id); } catch (e) {  } }
      } });
  }
 
  function rowName(id) {
    const r = S.data && (S.data.rows || []).find(x => String(x.delId || x.id) === String(id));
    const c = r && r.cells.find(x => { const t = String((x && x.text) || '').trim(); return t && t !== String(id) && !/^[\d\s.,:-]+$/.test(t) && !ACT_WORD.test(t); });
    return c ? String(c.text).trim().slice(0, 80) : '';
  }
 
  async function confirmBulk(bk) {
    const at = vseq, pgs = new Set(S.sel.values());
    if (pgs.size > 1) { listMsg('nat-err', 'Zaznacz pozycje z jednej strony listy Selly naraz (wczytane „Wczytaj kolejne” to inne strony) — odznacz część i powtórz.'); return; }
    const query = listQuery([...pgs][0] || 1), refs = [...S.sel.keys()];
    const pre = await sellyCall({ op: 'bulk', screen: cfg.screen, refs, query, dryRun: true });
    if (!root || at !== vseq) return;
    if (!pre || !pre.ok) { listMsg('nat-err', (pre && pre.error) || 'Nie udało się przygotować działania'); return; }
    const p = pre.data, title = (cfg.bulk.title || bk.label) + ': ' + p.count + ' ' + (p.count === 1 ? 'pozycja' : 'pozycji');
    ask({ id: 'natBulkConfirm', title, danger: !!p.destructive, confirmLabel: bk.label, focus: 'cancel',
      body: el('div', null, el('p', null, 'Selly wykona „' + bk.label + '” dla tych pozycji (adresy częściowo ukryte — pełne są w Selly):'),
        el('ul', { id: 'natBulkList', class: 'nat-bulk-list', 'aria-label': 'Pozycje do wykonania (' + p.count + ')' }, p.rows.map(x => el('li', null, x.label))),
        p.warn ? el('p', { class: 'muted' }, p.warn) : null, p.destructive ? el('p', null, el('strong', null, 'Tego nie można cofnąć z panelu.')) : null),
      onConfirm: async ({ close }) => run(close) });
      async function run(close) {
        const r = await sellyCall({ op: 'bulk', screen: cfg.screen, refs, query });
        if (close) close();
        const ok = !!(r && r.ok), t = !ok ? bk.label + ' — nie powiodło się: ' + ((r && r.error) || 'błąd') : r.data.verified ? (cfg.bulk.done ? cfg.bulk.done(r.data.count) : 'Gotowe w Selly: ' + r.data.count + ' ' + (r.data.count === 1 ? 'pozycja' : 'pozycji') + '.') : (r.data.note || 'Selly nie potwierdziło zmiany — sprawdź w Selly.');
        if (moved(at, cfg.title + ': ' + (unsureText(r) || t), !ok || !r.data.verified)) return;
        if (isUnsure(r)) { listMsg('nat-err', unsureBody('bulk', r, () => run(), sellyList())); return; }
        if (!ok) { listMsg('nat-err', t); return; }
        S.flash = note(r.data.verified ? 'nat-ok' : 'nat-err', el('p', null, t));
        await loadList();
      }
  }
 
  function sendBlock(id) {
    const boxes = cfg.send.options.map(o => el('label', { class: 'nat-check', title: o.tip || o.label },
      el('input', { type: 'checkbox', 'data-send': o.key, value: o.key }), ' ' + o.label));
    const none = 'Najpierw zaznacz, co wysłać — nic nie wychodzi bez potwierdzenia';
    const go = el('button', { type: 'button', class: 'danger', id: 'natSendGo', disabled: true, title: none }, cfg.send.title || 'Wyślij do klienta…');
    const sync = () => { const n = boxes.some(b => b.querySelector('input').checked); go.disabled = !n; go.title = n ? 'Pokaże adresata i poprosi o potwierdzenie przed wysyłką' : none; };
    go.addEventListener('click', () => confirmSend(id, cfg.send.options.filter((o, i) => boxes[i].querySelector('input').checked)));
    return el('details', { class: 'card nat-opts', id: 'natSend' }, el('summary', { title: cfg.send.tip || 'Wysyłka wiadomości do klienta — osobna akcja, nigdy część zwykłego zapisu' }, cfg.send.title || 'Wyślij do klienta'),
      el('p', { class: 'muted' }, cfg.send.note || 'Zwykły zapis niczego nie wysyła. Tutaj świadomie wysyłasz wiadomość do klienta.'), el('div', { oninput: sync, onchange: sync }, boxes), el('div', { class: 'nat-actions' }, go));
  }
  async function confirmSend(id, opts) {
    const at = vseq, fields = [...new Set(opts.flatMap(o => o.fields))];
    const seen = n => { const f = (S.rec.fields || []).find(x => x.name === n); return f && typeof f.value === 'string' ? f.value : null; };
    const expect = {}; for (const n of ['email', 'status_id']) { const v = seen(n); if (v !== null) expect[n] = v; }
    const box = node => { const old = root.querySelector('#natMsg'); if (old) old.remove(); root.querySelector('.page-toolbar').after(node);  focusMsg(); };
    const pre = await sellyCall({ op: 'send', screen: cfg.screen, id, fields, expect, dryRun: true });
    if (!root || at !== vseq) return;
    if (!pre.ok) { box(note('nat-err', pre.error || 'Nie udało się przygotować wysyłki')); return; }
    const body = el('div', null,
      el('p', null, el('strong', null, 'Selly wyśle wiadomość do klienta: '), opts.map(o => o.label).join(', '), '.'),
      el('p', null, 'Adresat (e-mail z karty w Selly): ', el('strong', { id: 'natSendTo' }, pre.data.to || '(brak adresu na karcie)')),
      pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null, el('p', null, el('strong', null, 'Tego nie można cofnąć.')));
    ask({ id: 'natSendConfirm', title: cfg.send.confirmTitle || 'Wysłać wiadomość do klienta?', danger: true, confirmLabel: 'Tak, wyślij do klienta', focus: 'cancel', body, onConfirm: ({ close }) => run(close) });
      async function run(close) {
        const r = await sellyCall({ op: 'send', screen: cfg.screen, id, fields, expect });
        if (close) close();
        if (moved(at, what(id) + ': ' + (unsureText(r) || (r.ok && !r.data.failed ? 'wysłano wiadomość w Selly.' : 'wysyłka nie powiodła się — ' + (r.error || 'Selly ją odrzuciło'))), !r.ok || r.data.failed)) return;
        if (isUnsure(r)) { box(note('nat-err', unsureBody('send', r, () => run(), sellyRecord(id)))); return; }
        if (!r.ok || r.data.failed) { const m = r.ok ? ((r.data.notices.find(n => n.kind === 'error') || {}).text || 'Selly odrzuciło wysyłkę') : r.error; box(note('nat-err', 'Wysyłka nie powiodła się: ' + (m || 'błąd'))); return; }
        S.stale = true;
        const notes = (r.data.notices || []).map(n => n.text).join(' ');
        await reloadKeep(id, Object.fromEntries(S.rec.fields.map(f => [f.name, f.value])), note('nat-ok', 'Wysłano w Selly.' + (notes ? ' Selly: ' + notes + '.' : '') + ' Sprawdź historię zdarzeń na karcie.'));
      }
  }
  async function confirmSave(id, changes, orig) {
    const hasContent = !!(S.rec.content && S.rec.content.length);

    const keys = hasContent ? S.rec.fields.filter(f => f.editable).map(f => f.name) : Object.keys(changes);
    const expect = Object.fromEntries(keys.map(k => [k, orig[k]]));
    const failed = (r, pre) => { if (r.code === 'conflict') return conflict(id, orig, changes);
      showMsg(safeModeState(r) ? safeBanner(safeModeState(r), sellyRecord(id)) : note('nat-err', (pre ? '' : 'Zapis nie powiódł się: ') + (r.error || (pre ? 'Nie udało się przygotować zapisu' : 'błąd')) + (pre ? '' : unsureNote(r)))); };
    const my = seq, at = vseq;
    const pre = await sellyCall({ op: 'save', screen: cfg.screen, id, changes, expect, dryRun: true });
    if (!root || my !== seq) return;
    if (!pre.ok) { failed(pre, true); return; }
    if (!pre.data.diff.length) { showMsg(note('', 'Bez zmian — wartości są już takie w Selly.')); return; }
    const body = el('div', null, el('p', null, 'Do Selly zostanie zapisane:'), diffTable(pre.data.diff, ['Było', 'Będzie']), contentDiffs(changes, orig), pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null);
    return saveOrAsk(pre, go => modal('Zapisać zmiany w Selly?', body, 'Zapisz w Selly', go), run);
    async function run(opt, close) {
      const r = await sellyCall({ op: 'save', screen: cfg.screen, id, changes, expect, ...opt });
      close();
      if (moved(at, what(id) + ': ' + (!r.ok ? 'zapis nie powiódł się — ' + (r.error || 'błąd') + unsureNote(r) : r.data.verified ? 'zapisano w Selly.' : 'Selly przyjęło zapis, ale nie potwierdziło wszystkich pól — sprawdź kartę.'), !r.ok || !r.data.verified)) return;
      if (!r.ok) { failed(r, false); return; }
      S.stale = true;
      const v = r.data.verified, bad = v ? [] : r.data.mismatches || [];
      const refused = v ? '' : (r.data.notices || []).filter(n => n.kind === 'error').map(n => n.text).join(' ');
      const m = note(v ? 'nat-ok' : 'nat-err', el('p', null, v ? 'Zapisano w Selly i sprawdzono: wartości zgadzają się.'
        : 'Selly przyjęło zapis, ale nie potwierdziło wszystkich pól (' + names(bad) + ').' + (refused ? ' Selly: ' + refused : '') + ' Sprawdź kartę w Selly.'));

      const left = () => Object.fromEntries(Object.entries(mine()).filter(([n, x]) => bad.includes(n) || x !== changes[n]));
      await reloadKeep(id, { ...orig, ...Object.fromEntries(Object.entries(changes).filter(([n]) => !bad.includes(n))) }, m, left);
    }
  }

  async function confirmCreate(values, extra) {
    const my = seq, at = vseq;
    const pre = await sellyCall({ op: 'create', screen: cfg.screen, values, dryRun: true });
    if (!root || my !== seq) return;
    if (!pre.ok) { showMsg(note('nat-err', pre.error || 'Nie udało się przygotować dodawania')); return; }
    const body = el('div', null, extra ? el('p', { class: 'notice warn', id: 'natCopyConfirm' }, extra.confirm) : null, el('p', null, 'Do Selly zostanie wysłane:'), diffTable(pre.data.diff, ['Wartość']), contentDiffs(values, null), pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null);

    const whole = S.data && !Object.keys(S.q).length ? S.data : null, known = whole && Array.isArray(whole.rows) ? new Set(whole.rows.map(x => String(x.id || x.delId || ''))) : null;
    return saveOrAsk(pre, go => modal('Dodać w Selly?', body, 'Dodaj w Selly', go), run);
    async function run(opt, close) {
      const r = await sellyCall({ op: 'create', screen: cfg.screen, values, ...opt }, { known });
      close();
      if (moved(at, cfg.title + ': ' + (unsureText(r) || (r.ok && !r.data.failed ? 'dodano w Selly.' : 'dodawanie nie powiodło się — ' + (r.error || 'Selly odrzuciło dane') + unsureNote(r))), !r.ok || r.data.failed)) return;
      if (isUnsure(r)) { showMsg(note('nat-err', unsureBody('create', r, () => run(opt, () => {}), sellyList()))); return; }
      if (!r.ok || r.data.failed) {
        const m = r.ok ? ((r.data.notices.find(n => n.kind === 'error') || {}).text || 'Selly odrzuciło dane') : r.error;
        showMsg(note('nat-err', 'Dodawanie nie powiodło się: ' + (m || 'błąd') + (r.ok ? '' : unsureNote(r)))); return;
      }
      const notes = (r.data.notices || []).map(n => n.text).join(' ');
      await toList(note('nat-ok', 'Dodano w Selly.' + (notes ? ' Selly: ' + notes + '.' : '') + (extra && extra.done ? ' ' + extra.done : '') + ' Sprawdź listę (nowa pozycja może być na innej stronie).'));
    }
  }

  return { id: cfg.id, title: cfg.title, routes: cfg.recordRoute ? ['<id>'] : [], mount, unmount, native: true, cards: true };
}
//osa:h7b70cb5d1e50
