// Wspólny ekran „natywny” dla sekcji Selly bez API (docs/selly-embed.md): lista z filtrami → karta rekordu → bezpieczny zapis / dodawanie.
// Dane: serwer główny panelu (Worker) otwiera strony Selly SESJĄ ZALOGOWANEGO UŻYTKOWNIKA (jego uprawnienia i jego wpis w historii Selly),
// czyta je i zwraca strukturę (sekrety zamaskowane po stronie serwera); zapis tylko z allowlisty pól, zawsze przez podgląd zmian (dryRun)
// i potwierdzenie (docs/selly-embed.md, docs/auth.md). „Tylko do podglądu” = flaga `readOnly` z odpowiedzi serwera (jedna, z silnika).
// Strony ustawień (jedna strona-formularz) obsługuje modules/sellyNativeSettings.js.
import { el, loadingBox, tapOpen, sortMark, emptyState, gateWrite } from '../core/ui.js?v=3d33f7ae';
import { nativeWriteGate } from '../lib/panelAuth.js?v=3d33f7ae';
import { confirmDialog, askConfirm } from '../core/confirm.js?v=3d33f7ae';
import { api, ctx } from '../core/client.js?v=3d33f7ae';
import { freshStamp } from '../core/liveRefresh.js?v=3d33f7ae';
import { sellyUrl } from './_placeholder.js?v=3d33f7ae';
import { sanitizeHtml } from '../lib/htmlSanitize.js?v=3d33f7ae';
import { addLeaveGuard } from '../core/router.js?v=3d33f7ae';
import { nl, stripReport, reportText, lineDiff, hunks, contentStats } from './tresciEdytor.js?v=3d33f7ae';
import { safeModeState, safeModeTip, safeBanner } from '../core/safeMode.js?v=3d33f7ae';

/** Żądanie do Workera: native:read / native:save / native:create → { ok, data } albo { ok:false, code, error } (nigdy nie rzuca). */
/** Tytuł komunikatu błędu ekranu natywnego wg klasy odmowy (Worker modules/auth.js nativeCall; silnik 03-parse.js page()); inaczej `fallback`. */
const ERR_TITLES = { login: 'Sesja Selly wygasła', denied: 'Brak uprawnień w Selly', redirect: 'Selly otworzyło inny ekran', layout: 'Selly chwilowo nie odpowiada poprawnie', budget: 'Limit zapytań do Selly', uncertain: 'Nie wiadomo, czy Selly zapisało', network: 'Brak połączenia z Selly', forbidden: 'Brak dostępu' };
export const nativeErrTitle = (code, fallback = 'Nie udało się pobrać danych z Selly') => Object.prototype.hasOwnProperty.call(ERR_TITLES, code) ? ERR_TITLES[code] : fallback;
export function sellyCall(req) {
  return api('native:' + req.op, req).catch(e => ({ ok: false, code: e.code === 403 ? 'forbidden' : e.code === 501 ? 'unavailable' : 'backend', error: e.code === 501
    ? 'Ten ekran działa tylko przez serwer główny panelu, który chwilowo nie odpowiada — spróbuj za kilka minut albo otwórz go w Selly.' : e.message }));
}

/**
 * Podgląd treści HTML z Selly (L3): oczyszczony (sanitizeHtml) i dodatkowo — w obojętnym <template> (obrazki się nie ładują) — linki tylko
 * w nowej karcie (rel noopener noreferrer), obrazki zdalne zamienione na link „obraz ↗” (bez pobierania z obcych serwerów), bez atrybutów
 * stylu pozycjonowania. CSS .nat-html: position:relative, overflow:hidden, contain:paint; potomkowie position:static — treść nie nakryje panelu.
 */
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

/** Nagłówek kolumny Selly bez sklejeń: Selly składa w jednej komórce kilka podpisów bez odstępu („LoginImię i nazwisko”, „DatawpisaniaId”) —
 *  rozdzielamy je „ / ” na granicy małej i wielkiej litery (wyjątki: nazwy własne pisane w ten sposób). Klucz tooltipa (headerTips) = surowy nagłówek. */
const CAMEL_OK = /^(PayPal|PayU|InPost|BaseLinker|WooCommerce|PrestaShop|FedEx|YouTube|TikTok|LinkedIn|WhatsApp|SpeedMail|OpenAI|ChatGPT|GitHub|iPhone|eBay|AliExpress|PocztexKurier|DHLParcel)$/;
export const cleanHead = h => String(h == null ? '' : h).replace(/\p{L}+/gu, w => (CAMEL_OK.test(w) ? w : w.replace(/(\p{Ll}{2})(?=\p{Lu})/gu, '$1 / '))).replace(/\s+/g, ' ').trim();
// Selly często nie podpisuje pól formularza — wtedy etykietę składamy z nazwy pola: najpierw gotowe nazwy całych pól (NAMES), potem słowo po słowie (WORDS:
// polskie znaki i angielskie nazwy). Ekran może to zawsze nadpisać przez cfg.labels.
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
/** Etykieta z technicznej nazwy pola (gdy Selly nie podało podpisu): „rabat_typ” → „Typ rabatu”, „produkty_atrybuty_grupa” → „Produkty atrybuty grupa”, „alt[3]” → „Alt 3”. */
export const prettyName = n => {
  const raw = String(n || '').trim(), m = /^(.*?)(?:\[(\d+)\]|(\d+))?$/.exec(raw), known = NAMES[raw.toLowerCase()] || (m[1] && NAMES[m[1].toLowerCase()]);
  if (known) return known + (NAMES[raw.toLowerCase()] || !(m[2] || m[3]) ? '' : ' ' + (m[2] || m[3]));
  const s = raw.replace(/([a-ząćęłńóśźż])([A-ZĄĆĘŁŃÓŚŹŻ])/g, '$1 $2').replace(/([a-zA-Z]{4,})(\d+)(?![a-zA-Z])/g, '$1 $2').replace(/[_[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length <= 3 && !SHORT_WORD.test(s)) return WORDS[s.toLowerCase()] && s.length > 2 ? tidyLabel(WORDS[s.toLowerCase()]) : s.toUpperCase();
  const ws = s.split(' '), last = ws.length > 1 && /^id$/i.test(ws[ws.length - 1]);   // „pracownik_id” → „Pracownik”
  return tidyLabel((last ? ws.slice(0, -1) : ws).map(w => WORDS[w.toLowerCase()] || w).join(' '));
};
/** Podpis z Selly w jednej postaci: bez końcowego dwukropka, wielką literą („stosuj znaki wodne:” → „Stosuj znaki wodne”). */
export const tidyLabel = t => { const s = String(t == null ? '' : t).replace(/\s*:\s*$/, '').trim(); return s ? s[0].toUpperCase() + s.slice(1) : s; };
export const isRawName = (label, name) => !label || (label === name && /^[\w[\]]+$/.test(name));

/** Podpis filtra listy, gdy Selly go nie podało (pola formularza wyszukiwania bez etykiet): rozpoznanie po opcjach i nazwie pola. */
export function filterName(f, next) {
  const texts = (f.options || []).map(o => String(o.text || '').trim().toLowerCase()).filter(t => t && !/^-+.*-+$/.test(t));
  if (texts.length && texts.every(t => /^(rosn|malej)/.test(t))) return 'Kolejność';
  if (texts.length && texts.every(t => /^\d+$/.test(t))) return 'Na stronie';
  if (/^(sort|order|by|sortuj|kolejnosc)/i.test(f.name || '') || (f.type === 'select' && next && filterName(next) === 'Kolejność')) return 'Sortuj według';
  if (f.type === 'date') return /do|to|end/i.test(f.name) ? 'Data do' : /od|from|start/i.test(f.name) ? 'Data od' : 'Data';
  if (f.type !== 'select' && (/^(q|s|t|f|fraza|szukaj|search|szukane|query|text|tekst|phrase)$/i.test(f.name || '') || String(f.name || '').length <= 3)) return 'Szukaj';
  return prettyName(f.name) || 'Filtr';
}

const HIST_HEAD = /dat[ay]|zdarzeni|kiedy|zmian|wpis/i;
const ACT_HEAD = /^(działani[ea]|akcj[ae]|operacje)$/i, ACT_WORD = /^(edytuj|edycja|zmień|usuń|skasuj|kopiuj|szczegóły|pokaż|zobacz|otwórz)$/i;
/**
 * Czy pominąć kolumnę „Działanie” z Selly (edytuj / usuń / kopiuj): tylko gdy każdy jej wiersz ma kartę w panelu, a w komórkach są wyłącznie te czynności
 * (to samo robi „Otwórz”, „Usuń” i karta). Link bez tekstu (ikona) = czynność, której nie znamy (np. wydruk) — kolumna zostaje i pokazuje „↗”.
 */
export function dropActCol(head, rows, i) {
  return ACT_HEAD.test(head) && rows.length > 0 && rows.every(r => {
    const c = r.cells[i] || {}, t = String(c.text || '').trim();
    if (!t) return !c.href && !(c.links && c.links.length);
    return !!r.id && !c.links && t.split(/[\s|,/·]+/).every(w => ACT_WORD.test(w));
  });
}
// ─── Formularz a zmiany w Selly (wspólne: karty natywne i strony ustawień): wpisane wartości nigdy nie znikają przez błąd zapisu ani konflikt ───
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/** Pola edytowalne, które mają teraz w Selly inną wartość niż przy otwarciu formularza (orig): [{ f, was, now, mine }]; mine = wartość użytkownika albo null (pola nie zmieniał). */
export function sellyDrift(orig, fields, mine) {
  return fields.filter(f => f.editable && has(orig, f.name) && nl(f.value) !== nl(orig[f.name])).map(f => ({ f, was: orig[f.name], now: f.value, mine: has(mine, f.name) ? mine[f.name] : null }));
}
/** Czy Selly ma już wszystkie te wartości (np. poprzedni zapis dotarł, a odpowiedź nie). */
export const sellyHasAll = (fields, vals) => Object.keys(vals).length > 0 && Object.keys(vals).every(n => fields.some(f => f.name === n && nl(f.value) === nl(vals[n])));
export const HAS_ALL = 'Selly ma już wszystkie Twoje wartości — nie trzeba zapisywać ponownie.';
/** Tabela „co zmieniło się w Selly”: przy otwarciu → teraz w Selly, obok wartość użytkownika. */
export function driftTable(rows, labelOf) {
  const text = (f, v) => { const t = f.type === 'select' || f.type === 'radio' ? (((f.options || []).find(o => o.value === v) || {}).text || v) : f.type === 'checkbox' ? (v ? 'włączone' : 'wyłączone') : String(v == null ? '' : v);
    return !t ? '—' : t.length > 160 ? t.slice(0, 160) + '… (' + t.length.toLocaleString('pl-PL') + ' znaków)' : t; };
  const heads = [['Pole', 'Pole formularza zmienione w Selly'], ['Przy otwarciu', 'Wartość, którą widać było po otwarciu formularza'], ['Teraz w Selly', 'Wartość zapisana w Selly w tej chwili'], ['Twoja wartość', 'To, co masz wpisane w formularzu']];
  return el('div', { class: 'table-wrap' }, el('table', { class: 'lv-table lv-cards nat-drift' }, el('thead', null, el('tr', null, heads.map(([h, t]) => el('th', { title: t }, h)))),
    el('tbody', null, rows.map(r => el('tr', { 'data-drift': r.f.name }, el('td', null, labelOf(r.f)), el('td', { 'data-label': 'Przy otwarciu', class: 'nat-before' }, text(r.f, r.was)), el('td', { 'data-label': 'Teraz w Selly' }, el('strong', null, text(r.f, r.now))),
      el('td', { 'data-label': 'Twoja wartość' }, r.mine == null ? 'bez Twojej zmiany' : text(r.f, r.mine)))))));
}
/** Wstawia wartości użytkownika do świeżo zbudowanego formularza (i rozwija sekcje, w których są) → nazwy pól, których nie dało się odtworzyć (np. opcja zniknęła z listy). */
export function putValues(box, vals) {   // box: element z polami [data-field] albo mapa nazwa → kontrolka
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
/** „Nie udało się przenieść: …” — z wartością, żeby można ją było przepisać. */
export const lostNote = (lost, vals, labelOf) => (lost.length ? el('p', { class: 'nat-lost' }, el('strong', null, 'Nie udało się przenieść: '), lost.map(n => labelOf(n) + ' („' + String(vals[n]).slice(0, 200) + '”)').join(', ') + ' — Selly nie ma już takiego pola albo takiej opcji.') : null);
/**
 * Konflikt na ekranie z własnym komunikatem: nic nie zapisano, formularz zostaje; panel czyta dane jeszcze raz i pokazuje, co zmieniło się w Selly.
 * Nadpisanie dopiero po decyzji („Zostaw moje zmiany”) i nowym podglądzie „było → będzie”.
 * o: { p: przedrostek id, msg(cls, ...treść) → węzeł komunikatu, show(węzeł), read() → odpowiedź odczytu, fields(data) → pola, alive() → czy ekran jest ten sam,
 *      orig, changes (nieudany zapis), mine() → zmiany w formularzu, labelOf(f), reload() (porzuca zmiany — po pytaniu), paint(data, komunikat, keep) }
 */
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
/**
 * Formularz osadzony w innym ekranie (zakładka karty produktu, sekcja kategorii): po konflikcie albo niepotwierdzonym zapisie wczytuje się od nowa
 * z wpisanymi wartościami. again: { mine: wartości użytkownika, seen: wartości, które widział, text: co się stało } → komunikat nad formularzem.
 */
export function restoreForm(again, fields, ctl, labelOf) {
  if (again.text === AGAIN_CONFLICT && sellyHasAll(fields, again.mine)) return el('div', { class: 'notice nat-again', role: 'status', tabindex: '-1' }, HAS_ALL);   // poprzedni zapis dotarł, tylko odpowiedź nie
  const rows = sellyDrift(again.seen, fields, again.mine), lost = putValues(ctl, again.mine);
  return el('div', { class: 'notice warn nat-again', role: 'alert', tabindex: '-1' }, el('p', null, again.text), rows.length ? driftTable(rows, labelOf) : null, lostNote(lost, again.mine, n => labelOf(fields.find(f => f.name === n) || { name: n })));
}
export const AGAIN_CONFLICT = 'Nic nie zapisano: te dane zmieniły się w Selly po otwarciu formularza. Pokazujemy aktualne, a Twoje zmiany zostały — porównaj i zapisz ponownie.';
export const AGAIN_UNSURE = 'Selly przyjęło zapis, ale nie potwierdziło wszystkich pól. Niepotwierdzone wartości zostały w formularzu — sprawdź je w Selly.';

/** Dopisek do błędu wysyłki, po której nie wiadomo, czy Selly zdążyło zapisać (zerwane połączenie, brak odpowiedzi serwera). */
export const unsureNote = r => (r && ['network', 'backend', 'http'].includes(r.code) ? ' Nie wiadomo, czy zmiana dotarła do Selly — zanim ponowisz, sprawdź to w Selly.' : '');

const numeric = vals => vals.length > 0 && vals.every(v => v === '' || /^-?[\d\s.,]+(\s?(zł|PLN|szt\.?))?$/.test(v));
const num = s => parseFloat(String(s).replace(/\s/g, '').replace(',', '.')) || 0;

/**
 * cfg: { id, title, screen, a (trasa listy), recordRoute (brak/null = tylko lista), idParam?, noun, recordTitle(id), headerTips: {nagłówek: opis},
 *  opcjonalnie: labels {pole: etykieta}, fieldTips {pole: opis}, cellLink(href) → { href, tip } (link do panelu OSA zamiast Selly),
 *  create: { label, title?, tip } (przycisk „dodaj”: pusty formularz z Selly → podgląd → potwierdzenie → native:create),
 *  copy: { label, tip, note, fields: [pola kopiowane] } (przycisk „Kopiuj” na karcie: nowa pozycja z wartościami z karty — przez dodawanie, podgląd i potwierdzenie),
 *  quick(rec) → [{ key, label, tip, changes }] (szybkie akcje na karcie — przez to samo potwierdzenie zmian),
 *  advanced: [pole | RegExp] (pola schowane w zwijanym panelu „Ustawienia zaawansowane”), advancedTitle, labelOf(f) → etykieta (pola o zmiennych nazwach),
 *  send: { title, tip, note, confirmTitle?, options: [{ key, label, fields: [pola], tip }] } (blok „Wyślij do klienta” na karcie: osobna akcja native:send, domyślnie nic nie zaznaczone, potwierdzenie „niebezpieczne”),
 *  moderate: { approve?: { label, tip }, reject?: { label, tip, title } } (kolumna „Moderacja” na liście: przyciski z linków Selly w wierszu; serwer: native:act, ekran z `act`),
 *  bulk: { tip?, title?, done?(n) } (kolumna „Zaznacz” + przycisk działania zbiorczego w pasku: podgląd zaznaczonych → potwierdzenie → native:bulk; ekran z `bulk`;
 *        nazwa, ostrzeżenie, limit i „tylko administrator” przychodzą z serwera w data.bulk), links:
 *  remove: { title?, tip?, body?(id) } (przycisk „Usuń” na karcie — tylko administrator; serwer: native:delete, ekran z `del`), links: [{ href:"#/…", label, tip }] (powiązane widoki panelu w pasku — linki drugorzędne),
 *  contentTitle (nagłówek edytora treści HTML — pola `content` z odpowiedzi serwera; edytor: tresciEdytor.js),
 *  baseQuery: { parametr: wartość } (stały kontekst listy, np. numer klienta — dołączany do każdego odczytu i linku Selly, niewidoczny w filtrach) }
 */
export function createNative(cfg) {
  let root = null, seq = 0, dirty = null, mine = () => ({}), lastMsg = null;   // dirty() → czy formularz karty ma niezapisane zmiany (strażnik wyjścia); mine() → zmienione pola { nazwa: wartość }
  const gate = nativeWriteGate(cfg.screen);   // prawo zmian, którego wymaga serwer (writePerm / adminWrite); null = decyduje Selly
  const S = { q: {}, page: 1, sort: null, dir: 'asc', data: null, rec: null, sel: new Map() };   // sel: zaznaczone wiersze działania zbiorczego (bulkRef → strona Selly)
  const BQ = cfg.baseQuery && typeof cfg.baseQuery === 'object' ? cfg.baseQuery : {};
  const sellyList = () => sellyUrl('', '?a=' + cfg.a + Object.entries(BQ).map(([k, v]) => '&' + encodeURIComponent(k) + '=' + encodeURIComponent(v)).join(''));
  const sellyRecord = id => sellyUrl('', '?a=' + cfg.recordRoute + (id == null ? '' : '&' + (cfg.idParam || 'id') + '=' + encodeURIComponent(id)));
  const lab = f => (cfg.labels && cfg.labels[f.name]) || (cfg.labelOf && cfg.labelOf(f)) || (isRawName(f.label, f.name) ? prettyName(f.name) : tidyLabel(f.label));
  const ftip = f => (cfg.fieldTips && cfg.fieldTips[f.name]) || lab(f);
  const headerTips = cfg.headerTips || {};
  const isAdv = n => (cfg.advanced || []).some(e => e instanceof RegExp ? e.test(n) : e === n);
  const LEAVE = 'Masz niezapisane zmiany (' + cfg.title + '). Opuścić bez zapisywania?';
  const isDirty = () => !!(root && dirty && dirty());
  addLeaveGuard(() => (isDirty() ? LEAVE : null));
  if (typeof window !== 'undefined') window.addEventListener('beforeunload', ev => { if (isDirty()) { ev.preventDefault(); ev.returnValue = ''; } });
  const mayLeave = async () => !isDirty() || await askConfirm(LEAVE, { title: 'Opuścić stronę?', confirmLabel: 'Opuść' });
  const backToList = async () => { if (await mayLeave()) { dirty = null; showList(); } };
  /** Komunikat nad kartą bez przerysowania formularza (wpisana treść zostaje w edytorze). */
  const showMsg = node => { if (!root) return; const old = root.querySelector('#natMsg'); if (old) old.remove(); if (lastMsg) lastMsg.remove(); lastMsg = node; const t = root.querySelector('.page-toolbar'); if (t) t.after(node); else root.prepend(node);  focusMsg(); };

  // „↻ Odśwież · dane sprzed …” — jeden znacznik na ekran (dane pobrane z Selly na żywo, nie z kopii panelu)
  const fresh = freshStamp({ id: 'nat', source: 'Selly', onRefresh: () => showList(),
    btnTip: 'Pobiera listę z Selly ponownie (jedno żądanie do Selly na stronę)', tip: (ms, full) => 'Lista pobrana z Selly na żywo (z Twoimi uprawnieniami) o ' + full + '. Kliknij „↻ Odśwież”, aby pobrać ją ponownie.' });

  function mount(host) {
    root = host; S.q = {}; S.page = 1; S.sort = null; S.data = null; dirty = null;
    root.classList.add('nat-mod');
    showList();
  }
  function unmount() { seq++; fresh.stop(); root = null; dirty = null; }

  /** Linki do powiązanych widoków panelu (np. zdarzenia, słownik statusów) — zawsze drugorzędne, jako <a href="#/…">. */
  const navLinks = () => (cfg.links || []).filter(l => /^#\/[\w/-]+$/.test(l.href)).map(l => el('a', { href: l.href, class: 'btn-secondary', title: l.tip || null }, l.label));
  const RO_WHY = cfg.roReason || 'Panel OSA nie zapisuje tego ekranu — Selly nie udostępnia tu bezpiecznego zapisu albo nie został on jeszcze sprawdzony na prawdziwym Selly.';
  const RO_TIP = 'Ten ekran w panelu OSA służy tylko do podglądu — niczego tu nie zmienisz. ' + RO_WHY + ' Kliknij, aby otworzyć go w Selly (nowa karta) i tam wprowadzić zmiany.';
  const RO_NOTE = 'Ten ekran w panelu OSA służy tylko do podglądu — niczego tu nie zmienisz. ' + RO_WHY + ' Zmiany wprowadzisz w Selly: przycisk „Zmień w Selly ↗”.';
  const isRO = () => !!(S.data && S.data.readOnly);
  // h2 jest ukryty (tytuł strony pokazuje nagłówek panelu) — plakietka „tylko podgląd” stoi w linii opisu, pierwsza
  const toolbar = (sub, extra, primary, selly) => el('div', { class: 'page-toolbar' }, el('div', { class: 'pt-title' }, el('h2', null, cfg.title),
    sub || isRO() ? el('div', { class: 'sub' }, isRO() ? el('span', { class: 'nat-ro tip', id: 'natRo', tabindex: '0', title: RO_NOTE }, 'tylko podgląd') : null, sub || null) : null),
    el('div', { class: 'pt-actions' }, extra, navLinks(),
      el('a', { href: selly || sellyList(), target: '_blank', rel: 'noopener', class: 'btn-secondary', title: isRO() ? RO_TIP : 'Otwiera ten sam ekran w panelu Selly, w nowej karcie' }, isRO() ? 'Zmień w Selly ↗' : 'Otwórz w Selly ↗'), primary || null));   // akcja główna ostatnia (docs/ui-system.md)
  /** Komunikat wyniku (zapis, dodanie, usunięcie): czytniki ekranu go ogłaszają (błąd — od razu), fokus przechodzi na niego (przerysowanie usuwa przycisk, który otworzył okno). */
  const note = (cls, ...kids) => el('div', { class: 'card ' + cls, id: 'natMsg', tabindex: '-1', role: /nat-err/.test(cls) ? 'alert' : 'status', 'aria-live': /nat-err/.test(cls) ? 'assertive' : 'polite' }, ...kids);
  const focusMsg = () => { const m = root && root.querySelector('#natMsg'); if (m && typeof m.focus === 'function') m.focus({ preventScroll: false }); };

  function errorBox(r, retry) {
    const title = nativeErrTitle(r.code);
    return el('div', { class: 'card nat-err', id: 'natErr', role: 'alert' }, el('p', null, el('strong', null, title)),
      el('p', { class: 'muted' }, r.error || 'Nieznany błąd'),
      el('div', { class: 'nat-actions' },
        el('a', { href: sellyList(), target: '_blank', rel: 'noopener', class: 'btn-link', title: 'Otwiera ten sam ekran w panelu Selly, w nowej karcie' }, 'Otwórz w Selly ↗'),
        el('button', { type: 'button', class: 'secondary', onclick: retry, title: 'Pobiera dane z Selly ponownie' }, '↻ Odśwież')));
  }

  // ─── Lista ──────────────────────────────────────────────────────────────
  async function showList() {
    const my = ++seq; dirty = null;
    S.page = 1; S.sel = new Map();
    root.replaceChildren(toolbar('Dane na żywo z Selly — z Twoimi uprawnieniami w Selly'), loadingBox('Pobieram listę z Selly…'));
    const r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'list', query: { ...S.q, ...BQ } });
    if (my !== seq || !root) return;
    if (!r.ok) { root.replaceChildren(toolbar(''), errorBox(r, showList)); return; }
    S.data = r.data; S.at = Date.now(); paintList();
  }
  /** „Wczytaj kolejne z Selly”: następna strona listy Selly (jedno żądanie) dopisana pod wczytanymi — bez przeskoku na górę i bez gubienia sortowania. */
  async function more(btn) {
    const my = seq, next = S.page + 1;
    btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = 'Wczytuję…';
    const r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'list', query: { ...S.q, ...BQ, p: String(next) } });
    if (my !== seq || !root) return;
    if (!r.ok) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = 'Wczytaj kolejne z Selly'; showMsg(note('nat-err', 'Nie udało się wczytać kolejnej strony z Selly: ' + (r.error || 'błąd') + ' — spróbuj ponownie.')); return; }
    const key = x => x.id ? 'i' + x.id : 'c' + JSON.stringify(x.cells.map(c => c.text));
    const seen = new Set(S.data.rows.map(key));
    S.data = { ...S.data, rows: S.data.rows.concat(r.data.rows.filter(x => !seen.has(key(x))).map(x => ({ ...x, pg: next }))), pages: Math.max(Number(S.data.pages) || 1, Number(r.data.pages) || 1) };
    S.page = next;
    const y = window.scrollY;
    paintList();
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
    const apply = ev => { if (ev) ev.preventDefault(); S.q = read(); S.page = 1; showList(); };
    // każdy filtr z widoczną etykietą (label for): podpis z Selly, a bez niego — nazwa pola w czytelnej postaci
    const inputs = others.map((f, i) => {
      const id = 'natQ_' + i, name = f.label || filterName(f, others[i + 1]), tip = (f.label ? f.label + ' — ' : '') + 'filtr Selly (obejmuje wszystkie strony listy)';
      const ctl = f.type === 'select'
        ? el('select', { id, 'data-fname': f.name, title: tip }, f.options.map(o => el('option', { value: o.value, selected: o.value === f.value || null }, o.text)))
        : el('input', { id, type: f.type === 'date' ? 'date' : 'text', 'data-fname': f.name, value: f.value, placeholder: f.type === 'date' ? null : 'wpisz…', title: tip, maxlength: 100 });
      return el('div', { class: 'nat-field nat-qf' }, el('label', { class: 'nat-lbl', for: id }, name), ctl);
    });
    const statuses = boxes.length ? el('details', { class: 'nat-opts', open: boxes.some(b => b.checked) || null },
      el('summary', { title: 'Zaznacz, które statusy mają być widoczne; bez zaznaczenia Selly pokazuje domyślny zestaw' }, 'Statusy'),
      el('div', { class: 'nat-checks' }, boxes.map(b => el('label', { class: 'nat-check' }, el('input', { type: 'checkbox', 'data-fname': b.name, value: b.value, checked: b.checked || null }), ' ' + (b.label || b.value))))) : null;
    const form = el('form', { class: 'nat-filters', id: 'natFilters', onsubmit: apply },
      el('div', { class: 'nat-frow' }, inputs, el('div', { class: 'nat-fbtns' }, el('button', { type: 'button', class: 'ghost', title: 'Czyści filtry i pobiera domyślną listę z Selly', onclick: () => { S.q = {}; S.page = 1; showList(); } }, 'Wyczyść'),
        el('button', { type: 'submit', class: 'secondary', title: 'Pobiera listę z Selly z wybranymi filtrami' }, 'Pokaż'))),
      statuses);
    // telefon: filtry zwinięte pod „Filtry (N)” (lista od razu widoczna); komputer i tablet — zawsze rozwinięte
    const n = Object.keys(S.q).length, phone = typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches;
    return el('details', { class: 'nat-fold', id: 'natFold', open: !phone || n > 0 || null },
      el('summary', { title: 'Pokaż lub ukryj filtry listy (filtrowanie robi Selly — obejmuje wszystkie strony)' }, 'Filtry' + (n ? ' (' + n + ')' : '')), form);
  }

  function paintList() {
    const d = S.data, safe = safeModeState(d);   // tryb bezpieczny: lista zostaje do odczytu, przyciski zapisu wyłączone
    const rows = d.rows.map((r, i) => ({ ...r, i }));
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
          paintList();
        } }, el('span', { class: tip ? 'tip' : null }, name), sortMark(act, S.dir === 'asc')));
    };
    const heads = d.headers.map(cleanHead);
    const admin = !!(ctx.boot && ctx.boot.isAdmin);
    const delCol = !!cfg.remove && admin && rows.some(r => r.delId);   // numer z linku usuwania pokazanego przez Selly w wierszu
    const modCol = !!cfg.moderate && rows.some(r => r.actId && (r.acts || []).length);   // moderacja: numer i czynności z linków Selly w wierszu (serwer: native:act)
    const bk = cfg.bulk && d.bulk && (admin || !d.bulk.destructive) ? d.bulk : null;   // działanie zbiorcze (serwer: native:bulk; niszczące — tylko administrator)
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
    const open = r => { if (cfg.recordRoute && r.id) showRecord(r.id); };
    const anchor = (href, text) => {
      const l = cfg.cellLink && cfg.cellLink(href);
      return l ? el('a', { href: l.href, title: l.tip }, text || '→') : el('a', { href, target: '_blank', rel: 'noopener', title: 'Otwiera w Selly' }, text || '↗');
    };
    // link Selly do karty tego samego rekordu w wierszu, który ma kartę w panelu = zwykły tekst (kartę otwiera wiersz i „Otwórz”; do Selly prowadzi „Otwórz w Selly ↗” na karcie)
    const ownRec = href => !!cfg.recordRoute && !(cfg.cellLink && cfg.cellLink(href)) && String(href).split(/[?&]/).includes('a=' + cfg.recordRoute);
    const cellBody = (c, hasCard, i) => c.links && !hasCard ? [el('span', null, c.text), el('div', { class: 'nat-links' }, c.links.map(l => [anchor(l.href, l.text), ' ']))]
      : c.href && !(hasCard && ownRec(c.href)) ? anchor(c.href, c.text) : hasCard && !i && c.text ? el('span', { class: 'cell-name' }, c.text) : c.text;
    const skip = heads.map((h, i) => cards && dropActCol(h, rows, i));
    const acted = skip.some(Boolean);
    const roEmpty = d.readOnly && !(d.extra || []).length && !(d.settings || []).length;
    const filtered = Object.keys(S.q).length > 0;
    // tabela = na telefonie karty „etykieta – wartość” (te same klasy co core/listView.js: lv-table lv-cards, td[data-label]; pierwsza kolumna = nagłówek karty)
    const table = rows.length ? el('div', { class: 'table-wrap' }, el('table', { id: 'natTable', class: 'lv-table lv-cards' },
      el('thead', null, el('tr', null, d.headers.map((h, i) => (skip[i] ? null : th(h, i))), cards ? el('th', { title: 'Otwiera kartę ' + cfg.noun + ' w panelu OSA' + (acted ? ' — tam edycja' + (cfg.copy ? ', kopiowanie' : '') + ' i link do tej pozycji w Selly' : '') }, 'Karta') : null, modCol ? el('th', { title: 'Zatwierdza albo odrzuca wpis w Selly (przyciski pokazane przez Selly w tym wierszu)' }, 'Moderacja') : null, delCol ? el('th', { title: 'Usuwa wpis z Selly (tylko administrator, po potwierdzeniu)' }, 'Usuń') : null, bulkCol ? el('th', { class: 'nat-sel', title: 'Zaznacz wiersze do działania „' + bk.label + '” (przed wysłaniem pokażemy listę i poprosimy o potwierdzenie)' }, allBox) : null)),
      el('tbody', null, rows.map(r => el('tr', { class: cards && r.id ? 'pick' : null, 'data-id': r.id || null, onclick: tapOpen(() => open(r)) },
        r.cells.map((c, i) => (skip[i] ? null : el('td', { 'data-label': i ? heads[i] || null : null }, cellBody(c, cards && !!r.id, i)))),
        cards ? el('td', { class: 'nat-open' }, r.id ? el('button', { type: 'button', class: 'secondary small', 'data-open': r.id, title: 'Otwiera kartę ' + cfg.noun + ' w panelu OSA', onclick: ev => { ev.stopPropagation(); open(r); } }, 'Otwórz') : '') : null,
        modCol ? el('td', { class: 'nat-mod', 'data-label': 'Moderacja' }, (r.acts || []).map(k => modButton(r.actId, k, r.pg, safe))) : null,
        delCol ? el('td', { class: 'nat-open' }, r.delId ? el('button', { type: 'button', class: 'secondary small danger', 'data-del': r.delId, disabled: safe ? true : null, title: safeModeTip(safe, cfg.remove.tip || 'Usuwa ten wpis z Selly (tylko administrator, po potwierdzeniu)'), onclick: ev => { ev.stopPropagation(); confirmDelete(r.delId, true); } }, 'Usuń') : '') : null,
        bulkCol ? el('td', { class: 'nat-sel', 'data-label': 'Zaznacz' }, r.bulkRef ? bulkBox(r) : '') : null))))) :
      emptyState({ id: 'natEmpty', text: roEmpty ? 'Selly nie pokazuje tu listy do odczytu (strona może być zbudowana inaczej albo nic tu jeszcze nie ma).' : filtered ? 'Brak pozycji dla tych filtrów.' : 'Selly nie ma tu jeszcze żadnych pozycji.',
        hint: roEmpty ? 'Otwórz ją w Selly.' : filtered ? 'Zmień filtry albo kliknij „Wyczyść”.' : null,
        action: roEmpty ? { href: sellyList(), label: 'Otwórz w Selly ↗', tip: 'Otwiera ten sam ekran w panelu Selly, w nowej karcie' } : null });
    const pages = Number(d.pages) || 1, rest = S.page < pages;
    const loaded = rows.length ? el('div', { class: 'nat-loaded muted', id: 'natLoaded', tabindex: '-1', 'aria-live': 'polite' },
      'Wczytano ' + rows.length + ' ' + (rows.length === 1 ? 'pozycję' : 'pozycji') + ' z Selly' + (pages > 1 ? ' (strony 1–' + S.page + ' z ' + pages + ')' : '') + '. ',
      rest ? el('button', { type: 'button', class: 'secondary', id: 'natMore', title: 'Pobiera następną stronę listy z Selly (jedno żądanie do Selly) i dopisuje ją pod wczytanymi', onclick: ev => more(ev.currentTarget) }, 'Wczytaj kolejne z Selly') : null) : null;
    const add = cfg.create && d.canCreate ? el('button', { type: 'button', class: 'primary', id: 'natNew', disabled: safe ? true : null, title: safeModeTip(safe, cfg.create.tip || 'Dodaje nową pozycję w Selly (przed wysłaniem pokażemy podsumowanie)'), onclick: showCreate }, cfg.create.label || 'Dodaj') : null;
    if (add && gate) gateWrite(add, gate);
    fresh.set(S.at);
    syncBulk();
    root.replaceChildren(
      toolbar(rows.length + ' ' + (rows.length === 1 ? 'pozycja' : 'pozycji') + (pages > 1 ? ' (wczytane strony 1–' + S.page + ' z ' + pages + ')' : ''), [fresh.node, bulkBtn,cfg.moderate && modNoneNote(d) ? el('button', { type: 'button', class: 'secondary', id: 'natModNone', disabled: true, title: d.act.none }, 'Moderacja…') : null, cfg.remove && admin && delNoneNote(d) && !delCol ? el('button', { type: 'button', class: 'secondary danger', id: 'natDelNone', disabled: true, title: d.del.none }, 'Usuń…') : null], add),
      safeBanner(safe, sellyList()),
      d.filters.length || !d.readOnly ? el('div', { class: 'card' }, filterBox(d)) : null, el('div', { class: 'card nat-tablecard' }, table, loaded),
      (d.settings || []).length ? el('div', { class: 'card', id: 'natSettings' }, el('h3', null, 'Ustawienia (tylko podgląd)'), el('dl', { class: 'ord-dl' }, d.settings.flatMap(f => [el('dt', null, f.label || f.name), el('dd', null, f.value)]))) : null,
      (d.extra || []).map(t => el('div', { class: 'card nat-extra' }, el('div', { class: 'table-wrap' }, el('table', { class: 'lv-table lv-cards' }, el('thead', null, el('tr', null, t.headers.map(h => el('th', { title: cleanHead(h) }, cleanHead(h))))), el('tbody', null, t.rows.map(r => el('tr', null, r.map((c, i) => el('td', { 'data-label': i ? cleanHead(t.headers[i]) || null : null }, c))))))))));
  }

  // ─── Karta rekordu / nowy rekord (ten sam formularz) ────────────────────
  async function showRecord(id) {
    const my = ++seq; dirty = null;
    root.replaceChildren(toolbar(''), loadingBox('Pobieram kartę z Selly…'));
    const r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'record', id });
    if (my !== seq || !root) return;
    if (!r.ok) { root.replaceChildren(toolbar(''), el('button', { type: 'button', class: 'secondary', onclick: showList }, '← Wróć do listy'), errorBox(r, () => showRecord(id))); return true; }
    S.rec = r.data; paintRecord(id);
    return true;   // ekran jest nadal ten sam — można pokazać komunikat wyniku
  }
  async function showCreate() {
    const my = ++seq; dirty = null;
    root.replaceChildren(toolbar(''), loadingBox('Pobieram formularz dodawania z Selly…'));
    const r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'new' });
    if (my !== seq || !root) return;
    if (!r.ok) { root.replaceChildren(toolbar(''), el('button', { type: 'button', class: 'secondary', onclick: showList }, '← Wróć do listy'), errorBox(r, showCreate)); return; }
    S.rec = r.data; paintRecord(null);
  }

  /** Kopiowanie: pusty formularz dodawania z Selly + wartości kopiowanych pól z karty (cfg.copy.fields); do wysłania idą tylko pola zmienione względem pustego formularza. */
  async function showCopy(src) {
    const my = ++seq; dirty = null;
    root.replaceChildren(toolbar(''), loadingBox('Pobieram formularz dodawania z Selly…'));
    const r = await sellyCall({ op: 'read', screen: cfg.screen, view: 'new' });
    if (my !== seq || !root) return;
    if (!r.ok) { root.replaceChildren(toolbar(''), el('button', { type: 'button', class: 'secondary', onclick: showList }, '← Wróć do listy'), errorBox(r, () => showCopy(src))); return; }
    const want = new Set(cfg.copy.fields), vals = Object.fromEntries(src.fields.filter(f => want.has(f.name) && f.editable).map(f => [f.name, f.value]));
    S.rec = r.data; S.prefill = vals; paintRecord(null);
  }

  const ctl = (f, isNew) => {
    const common = { 'data-field': f.name, id: 'natF_' + f.name, title: ftip(f), required: isNew && (S.rec.required || []).includes(f.name) || null };
    if (f.type === 'checkbox') return el('input', { ...common, type: 'checkbox', 'data-on': f.onValue || 'on', checked: f.value !== '' || null });
    if (f.type === 'select' || f.type === 'radio') return el('select', common, (f.options || []).map(o => el('option', { value: o.value, selected: o.value === f.value || null }, o.text)));
    if (f.type === 'textarea') return el('textarea', { ...common, rows: 3 }, f.value);
    return el('input', { ...common, type: f.type === 'date' || f.type === 'time' ? f.type : 'text', value: f.value });
  };

  // ─── Edytor treści HTML (pola `content`): źródło + podgląd oczyszczony na żywo; do Selly idzie DOKŁADNIE wpisany tekst ───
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
  /** Karta treści tylko do podglądu (bez edycji): oczyszczony podgląd + powód (np. treść wygląda na sekret, encje, formularz skryptowy). */
  function contentReadOnly(f, id, reason) {
    const box = f.type === 'secret' || !f.value ? null : el('div', { class: 'nat-html', 'data-html': f.name, title: 'Podgląd treści z Selly (oczyszczony z niebezpiecznych elementów); treść edytujesz w Selly' });
    if (box) box.append(safePreview(f.value));
    return el('div', { class: 'card', 'data-content-ro': f.name }, el('h3', null, lab(f) + ' (tylko do odczytu)'),
      reason ? el('p', { class: 'muted', id: 'natWhy_' + f.name }, reason) : null, box,
      id == null ? null : el('p', { class: 'muted' }, el('a', { href: sellyRecord(id), target: '_blank', rel: 'noopener', class: 'btn-secondary', title: 'Treść HTML zmienisz w Selly' }, 'Edytuj w Selly ↗')));
  }

  /** keep: wartości wpisane wcześniej przez użytkownika (po odświeżeniu z Selly) — wracają na formularz jako niezapisane zmiany. */
  function paintRecord(id, message, keep) {
    const isNew = id == null, orig = Object.fromEntries(S.rec.fields.map(f => [f.name, f.value]));
    const pre0 = isNew ? S.prefill : null; S.prefill = null;   // kopia: pola z wartościami skopiowanej pozycji (orig = pusty formularz)
    const d = pre0 ? { ...S.rec, fields: S.rec.fields.map(f => Object.prototype.hasOwnProperty.call(pre0, f.name) ? { ...f, value: pre0[f.name] } : f) } : S.rec;
    const cNames = d.content || [], isC = f => cNames.includes(f.name) || !!f.content;
    const edit = d.fields.filter(f => f.editable && !isC(f)), cEdit = d.canSave ? d.fields.filter(f => f.editable && isC(f)) : [];
    const basic = edit.filter(f => !isAdv(f.name)), adv = edit.filter(f => isAdv(f.name));
    const htmlNames = d.html || [];
    const info = isNew ? [] : d.fields.filter(f => !f.editable && !isC(f) && f.value !== '' && !htmlNames.includes(f.name) && (d.readOnly || f.type === 'secret' || (f.type !== 'checkbox' && f.type !== 'radio')));
    const htmlCards = isNew ? [] : d.fields.filter(f => htmlNames.includes(f.name) && f.value).map(f => {
      const box = el('div', { class: 'nat-html', 'data-html': f.name, title: 'Podgląd treści z Selly (oczyszczony z niebezpiecznych elementów); treść edytujesz w Selly' });
      box.append(safePreview(f.value));
      return el('div', { class: 'card' }, el('h3', null, lab(f) + ' (tylko do odczytu)'), box,
        el('p', { class: 'muted' }, el('a', { href: sellyRecord(id), target: '_blank', rel: 'noopener', class: 'btn-link', title: 'Treść HTML edytujesz w Selly — panel nie zmienia jej, żeby nic nie zepsuć' }, 'Edytuj w Selly ↗')));
    });
    const contentRO = d.fields.filter(f => isC(f) && !cEdit.includes(f) && (f.value || f.reason)).map(f => contentReadOnly(f, id, f.reason || (d.canSave ? '' : 'Edycja wyłączona — formularz w Selly wygląda inaczej niż oczekiwano.')));
    const shown = f => f.type === 'select' || f.type === 'radio' ? (((f.options || []).find(o => o.selected) || {}).text || f.value) : f.value;
    const tip0 = 'Najpierw ' + (isNew ? 'wypełnij' : 'zmień') + ' któreś z pól — przed ' + (isNew ? 'wysłaniem' : 'zapisem') + ' pokażemy dokładnie, co trafi do Selly';
    const save = el('button', { type: 'button', class: 'primary', id: 'natSave', disabled: true, title: tip0 }, isNew ? 'Dodaj w Selly…' : 'Zapisz w Selly…');
    if (gate) gateWrite(save, gate);
    const quick = !isNew && cfg.quick ? cfg.quick(d) : [];
    const collect = () => {
      const ch = {};
      for (const i of root.querySelectorAll('#natEdit [data-field]')) {
        const n = i.dataset.field, v = i.type === 'checkbox' ? (i.checked ? i.dataset.on : '') : i.value;
        if (!isNew && base && ctlVal(i) === base.get(i)) continue;   // nietknięte pole nigdy nie jest „zmianą” (przeglądarka normalizuje np. końce linii i listy bez pasującej opcji)
        if (nl(v) !== nl(orig[n])) ch[n] = v;
      }
      return ch;
    };
    const over = () => cEdit.some(f => { const i = root.querySelector('#natF_' + CSS.escape(f.name)); return i && contentStats(i.value, d.contentMax).over; });
    // pasek zapisu (przyklejony u dołu) tylko przy rzeczywistej zmianie: porównanie z wartością kontrolki tuż po zbudowaniu (bez fałszywych „zmian” z normalizacji przeglądarki)
    const chg = el('span', { class: 'nat-chg', id: 'natChg', 'aria-live': 'polite' });
    const ctlVal = i => (i.type === 'checkbox' ? (i.checked ? '1' : '0') : i.value);
    const normCtl = v => String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim();   // jak normValue z core/dirty.js (bez dodatkowego pliku przy otwarciu ekranu — budżet perf)
    const sameCtl = (a, b) => normCtl(a) === normCtl(b);
    let base = null;
    const touched = () => (base ? [...root.querySelectorAll('#natEdit [data-field]')].filter(i => !sameCtl(ctlVal(i), base.get(i))) : []);
    const undo = el('button', { type: 'button', class: 'ghost', id: 'natUndo', title: 'Przywraca wartości z chwili otwarcia ' + (isNew ? 'formularza' : 'karty') + ' (nic nie jest wysyłane do Selly)', onclick: () => {
      for (const i of touched()) { if (i.type === 'checkbox') i.checked = base.get(i) === '1'; else i.value = base.get(i); i.dispatchEvent(new Event('input', { bubbles: true })); }
      sync(); save.focus();
    } }, 'Cofnij zmiany');
    const bar = el('div', { class: 'nat-savebar', id: 'natSaveBar', hidden: true }, chg, undo, save);
    const sync = () => {
      const n = Object.keys(collect()).length, tooLong = over(), t = touched().length;
      save.disabled = !n || tooLong;
      save.title = tooLong ? 'Treść przekracza limit panelu (' + (d.contentMax || 0).toLocaleString('pl-PL') + ' znaków) — skróć ją albo zmień w Selly' : n ? 'Pokaże podsumowanie do potwierdzenia, potem wyśle do Selly' : tip0;
      bar.hidden = !(t || (pre0 && n));
      undo.hidden = !t;
      chg.textContent = t ? 'Zmieniono: ' + t + ' ' + (t === 1 ? 'pole' : t < 5 ? 'pola' : 'pól') : pre0 && n ? 'Skopiowane wartości — sprawdź i dodaj' : '';
    };
    dirty = () => touched().length > 0 || ((!!pre0 || cEdit.length > 0) && Object.keys(collect()).length > 0);
    mine = collect;
    let busy = false;   // podgląd w drodze — drugi klik nie otwiera drugiego okna
    save.addEventListener('click', async () => { if (busy) return; busy = true; try { await (isNew ? confirmCreate(collect()) : confirmSave(id, collect(), orig)); } finally { busy = false; } });
    // pole: etykieta połączona z kontrolką (label for); przełącznik — cały wiersz klikalny (cel dotyku 44 px na telefonie)
    const fieldEl = f => {
      const tip = cfg.fieldTips && cfg.fieldTips[f.name], req = isNew && (d.required || []).includes(f.name);
      const text = el('span', { class: 'nat-lbl' + (tip ? ' tip' : ''), title: tip || null }, lab(f), req ? el('span', { class: 'nat-req', title: 'Pole wymagane' }, ' *') : null);
      if (f.type === 'checkbox') return el('label', { class: 'nat-field nat-check nat-switchrow', for: 'natF_' + f.name }, ctl(f, isNew), text);
      return el('div', { class: 'nat-field' }, el('label', { for: 'natF_' + f.name, class: 'nat-lbl-wrap' }, text), ctl(f, isNew));
    };
    /** Grupy pól: kolejne pola o wspólnym przedrostku nazwy (rabat_*, kupon_*, produkty_*) — w ramce z podpisem; przełączniki razem w „Opcje”. */
    const groups = list => {
      const pre = f => String(f.name).split(/[_[]/)[0];
      if (list.filter(f => f.type !== 'checkbox').length < 6) return [el('div', { class: 'nat-form' }, list.map(fieldEl))];   // krótki formularz: jedna siatka w kolejności Selly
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
      el('div', { class: 'nat-recbar' }, el('button', { type: 'button', class: 'secondary', id: 'natBack', onclick: backToList, title: 'Wraca do listy' }, '← Wróć do listy'),
        isNew || !cfg.copy || !d.canCreate ? null : el('button', { type: 'button', class: 'secondary', id: 'natCopy', write: gate, title: cfg.copy.tip, onclick: async () => { if (await mayLeave()) showCopy(d); } }, cfg.copy.label),
        !isNew && cfg.remove && !d.readOnly && ctx.boot && ctx.boot.isAdmin ? [delNoneNote(d) ? el('button', { type: 'button', class: 'secondary danger', id: 'natDelete', disabled: true, title: d.del.none }, 'Usuń') : el('button', { type: 'button', class: 'secondary danger', id: 'natDelete', disabled: d.paused ? true : null, title: safeModeTip(d.paused, cfg.remove.tip || 'Usuwa ten wpis z Selly (tylko administrator, po potwierdzeniu)'), onclick: () => confirmDelete(id) }, 'Usuń')] : null,
        null),
      safeBanner(safeModeState(d), !isNew && cfg.recordRoute ? sellyRecord(id) : sellyList()),
      d.canSave || d.readOnly || d.paused ? null : el('div', { class: 'card nat-err', id: 'natNoSave' }, el('p', null, 'Formularz w Selly wygląda inaczej niż oczekiwano — ' + (isNew ? 'dodawanie' : 'edycja') + ' wyłączona. Użyj Selly.')),
      info.length ? el('div', { class: 'card' }, el('h3', null, 'Dane'), el('dl', { class: 'ord-dl', id: 'natInfo' }, info.flatMap(f => [el('dt', null, lab(f)), el('dd', { class: f.type === 'secret' ? 'tip' : null, title: f.type === 'secret' ? 'Wartość poufna — ukryta przez serwer panelu; zobaczysz ją tylko w Selly' : null }, shown(f))]))) : null,
      ...htmlCards,
      editable ? el('div', { class: 'card', id: 'natEdit', oninput: sync, onchange: sync }, el('h3', null, isNew ? 'Nowa pozycja' : 'Edycja'),
        el('p', { class: 'muted' }, isNew ? 'Wypełnij pola (z gwiazdką — wymagane). Przed wysłaniem pokażemy podsumowanie.' : 'Zmieniasz tylko wybrane pola. Wysyłka e-maila i załączniki z tego ekranu są wyłączone.'),
        basic.length ? groups(basic) : null,
        adv.length ? el('details', { class: 'nat-opts', id: 'natAdv' }, el('summary', { title: 'Pola rzadziej zmieniane — rozwiń, aby je zobaczyć i edytować' }, cfg.advancedTitle || 'Ustawienia zaawansowane'),
          groups(adv)) : null,
        cEdit.map(f => contentEditor(f, d, isNew, sync)),
        quick.length ? el('div', { class: 'nat-actions nat-quick' }, el('span', { class: 'muted tip', title: 'Gotowe zmiany jednym kliknięciem — każda najpierw pokazuje podgląd do potwierdzenia' }, 'Szybkie zmiany:'),
          quick.map(q => el('button', { type: 'button', class: 'secondary', 'data-quick': q.key || null, title: q.tip, onclick: () => confirmSave(id, q.changes, orig) }, q.label))) : null,
        bar) : null,
      ...contentRO,
      !isNew && cfg.send && d.canSave ? sendBlock(id) : null,
      !isNew && cfg.recordExtra && d.canSave ? cfg.recordExtra({ id, d, admin: !!(ctx.boot && ctx.boot.isAdmin), reload: () => reloadKeep(id, orig) }) : null,   // blok modułu (np. oferty: dodaj pozycję)
      ...(d.tables || []).map((t, i) => { const hs = t.headers.map(cleanHead); return t.rows.length ? el('div', { class: 'card', 'data-rectable': String(i) }, el('h3', null, (i === 0 && d.tables.length > 1) || !HIST_HEAD.test(hs.join(' ')) ? 'Pozycje' : 'Historia zdarzeń'),
        el('div', { class: 'table-wrap' }, el('table', { class: 'lv-table lv-cards' }, el('thead', null, el('tr', null, hs.map(h => el('th', { title: h }, h)))),
          el('tbody', null, t.rows.map(r => el('tr', null, r.map((c, k) => el('td', { 'data-label': k ? hs[k] || null : null }, c)))))))) : null; }));
    base = new Map([...root.querySelectorAll('#natEdit [data-field]')].map(i => [i, ctlVal(i)]));
    if (keep) {
      const lost = putValues(root.querySelector('#natEdit') || root, keep);
      sync();
      if (message) message.append(lostNote(lost, keep, n => lab(byName(n))));
    }
    if (message) { lastMsg = message; focusMsg(); }
    if (pre0) { sync(); if (!message) root.querySelector('.page-toolbar').after(el('div', { class: 'card', id: 'natCopyNote' }, cfg.copy ? cfg.copy.note : 'Skopiowano wartości — sprawdź je i zapisz.')); }
  }

  const byName = n => (S.rec && S.rec.fields.find(f => f.name === n)) || { name: n };
  const names = list => list.map(n => lab(byName(n))).join(', ');
  /**
   * Karta od nowa z Selly bez utraty wpisanych wartości (po zapisie części pól, dodaniu pozycji, wysyłce). Najpierw odczyt, potem przerysowanie —
   * gdy odczyt się nie uda, formularz zostaje. seen = wartości, które użytkownik już widział; left() = co zostaje niezapisane; msg = komunikat wyniku.
   */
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
    return confirmDialog({ id: 'natConfirm', title, body, confirmLabel: okLabel, focus: 'cancel', onConfirm: ({ close }) => onOk(close) }).close;
  }
  const diffTable = (diff, head) => el('table', { id: 'natDiff' }, el('thead', null, el('tr', null, el('th', null, 'Pole'), head.map(h => el('th', null, h)))),
    el('tbody', null, diff.map(x => el('tr', null, el('td', null, lab(x)),
      head.length > 1 ? el('td', { class: 'nat-before' }, x.beforeText || '—') : null, el('td', null, el('strong', null, x.afterText || '—'))))));
  /** Zmiany treści HTML w oknie potwierdzenia: różnica wierszy (zwinięta) + ostrzeżenie o elementach aktywnych. Liczone z wpisanego tekstu w przeglądarce. */
  function contentDiffs(changes, before) {
    const names = Object.keys(changes).filter(n => (S.rec.content || []).includes(n));
    return names.map(n => {
      const ld = lineDiff(before ? before[n] : '', changes[n]), h = hunks(ld.ops);
      const f = S.rec.fields.find(x => x.name === n) || { name: n };
      const rows = h.items.map(o => o.gap ? el('div', { class: 'nat-ld-gap' }, '… ' + o.gap + ' niezmienionych wierszy …')
        : el('div', { class: 'nat-ld nat-ld-' + (o.t === '+' ? 'add' : o.t === '-' ? 'del' : 'eq') }, el('span', { class: 'nat-ld-sign', 'aria-hidden': 'true' }, o.t), o.s || ' '));
      return el('div', { 'data-cdiff': n },
        before ? el('details', { class: 'nat-opts', id: 'natLineDiff_' + n }, el('summary', { title: 'Pokazuje dodane (+) i usunięte (−) wiersze kodu HTML' }, lab(f) + ': zmienione wiersze (+' + ld.added + ' / −' + ld.removed + ')' + (ld.approx ? ' — w przybliżeniu' : '')),
          el('div', { class: 'nat-ldiff' }, rows, h.cut ? el('div', { class: 'nat-ld-gap' }, '… dalsze zmiany pominięte (zobacz w edytorze) …') : null)) : null,
        stripNotice(changes[n], 'Dlg_' + n));
    });
  }

  // ─── Moderacja wpisu z listy (cfg.moderate; serwer: native:act, ekran z `act`) — zatwierdzenie jednym kliknięciem, odrzucenie po potwierdzeniu ───
  const MOD = { approve: { label: 'Zatwierdź', tip: 'Zatwierdza wpis — będzie widoczny w sklepie' }, reject: { label: 'Odrzuć', tip: 'Odrzuca wpis — zniknie ze sklepu (po potwierdzeniu)' } };
  /** Selly nie pokazało (jeszcze) przycisków moderacji, których trasy odkrywa strażnik — przycisk wyłączony z wyjaśnieniem. */
  const modNoneNote = d => !!(d && d.act && d.act.available === false);
  const listQuery = pg => { const q = { ...S.q }; if (pg > 1) q.p = String(pg); return q; };   // strona Selly, z której pochodzi wiersz („Wczytaj kolejne”)
  const modButton = (id, kind, pg, safe) => el('button', { type: 'button', class: 'secondary small', write: gate, 'data-act': kind, 'data-act-id': id, disabled: safe ? true : null, title: safeModeTip(safe, (cfg.moderate[kind] && cfg.moderate[kind].tip) || MOD[kind].tip),
    onclick: ev => { ev.stopPropagation(); const b = ev.currentTarget; b.disabled = true; moderate(id, kind, pg).finally(() => { if (b.isConnected) b.disabled = false; }); } }, (cfg.moderate[kind] && cfg.moderate[kind].label) || MOD[kind].label);
  const listMsg = (cls, text) => { const old = root && root.querySelector('#natMsg'); if (old) old.remove(); const tb = root && root.querySelector('.page-toolbar'); if (tb) tb.after(note(cls, el('p', null, text)));  focusMsg(); };
  async function moderate(id, kind, pg) {
    const query = listQuery(pg), label = (cfg.moderate[kind] && cfg.moderate[kind].label) || MOD[kind].label;
    const pre = await sellyCall({ op: 'act', screen: cfg.screen, id, act: kind, query, dryRun: true });
    if (!pre || !pre.ok) { listMsg('nat-err', (pre && pre.error) || 'Nie udało się przygotować czynności'); return; }
    const run = async close => {
      const r = await sellyCall({ op: 'act', screen: cfg.screen, id, act: kind, query });
      if (close) close();
      if (!r || !r.ok) { listMsg('nat-err', label + ' — nie powiodło się: ' + ((r && r.error) || 'błąd')); return; }
      await showList();
      listMsg(r.data.verified ? 'nat-ok' : 'nat-err', r.data.verified ? (kind === 'approve' ? 'Zatwierdzono w Selly.' : 'Odrzucono w Selly.') : (r.data.note || 'Selly nie potwierdziło zmiany — sprawdź w Selly.'));
    };
    if (kind === 'approve') return run(null);   // przycisk zablokowany do końca (bez podwójnego kliknięcia)
    confirmDialog({ id: 'natActConfirm', title: (cfg.moderate.reject && cfg.moderate.reject.title) || 'Odrzucić wpis?', confirmLabel: label, focus: 'cancel',
      body: el('div', null, el('p', null, (cfg.recordTitle ? cfg.recordTitle(id) : 'Wpis nr ' + id) + ' — ' + label.toLowerCase() + ' w Selly?'), pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null),
      onConfirm: ({ close }) => run(close) });
  }
  /** Usuwanie wpisu (cfg.remove; tylko administrator — serwer też to sprawdza): podgląd → okno „Usuń” → native:delete → powrót do listy. */
  /** Selly nie pokazało (jeszcze) przycisku usuwania, którego trasę odkrywa strażnik — przycisk wyłączony z wyjaśnieniem. */
  const delNoneNote = d => !!(d && d.del && d.del.available === false);
  async function confirmDelete(id, fromList) {
    const pre = await sellyCall({ op: 'delete', screen: cfg.screen, id, dryRun: true });
    if (!pre || !pre.ok) { const eb = note('nat-err', el('p', null, (pre && pre.error) || 'Nie udało się przygotować usunięcia')); if (fromList) { const tb = root && root.querySelector('.page-toolbar'); if (tb) tb.after(eb); focusMsg(); } else showMsg(eb); return; }
    confirmDialog({ id: 'natDelConfirm', title: cfg.remove.title || 'Usunąć wpis?', danger: true, confirmLabel: 'Usuń', focus: 'cancel',
      body: el('div', null, el('p', null, cfg.remove.body ? cfg.remove.body(id) : 'Usunąć ' + (cfg.recordTitle ? cfg.recordTitle(id) : 'wpis nr ' + id) + ' z Selly?'), pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null, el('p', null, el('strong', null, 'Tego nie można cofnąć.'))),
      onConfirm: async ({ close }) => {
        const r = await sellyCall({ op: 'delete', screen: cfg.screen, id });
        close();
        if (!r || !r.ok) { const eb = note('nat-err', el('p', null, 'Usuwanie nie powiodło się: ' + ((r && r.error) || 'błąd'))); if (fromList) { const tb = root && root.querySelector('.page-toolbar'); if (tb) tb.after(eb); focusMsg(); } else showMsg(eb); return; }
        dirty = null; await showList();
        const tb = root && root.querySelector('.page-toolbar'); if (tb) tb.after(note('nat-ok', 'Usunięto w Selly.')); focusMsg();
      } });
  }
  /** Działanie zbiorcze (cfg.bulk; serwer: native:bulk): zaznaczone wiersze jednej strony Selly → podgląd (dokładnie te pozycje, zamaskowane) → okno „niebezpieczne” → wysyłka → lista od nowa. */
  async function confirmBulk(bk) {
    const pgs = new Set(S.sel.values());
    if (pgs.size > 1) { listMsg('nat-err', 'Zaznacz pozycje z jednej strony listy Selly naraz (wczytane „Wczytaj kolejne” to inne strony) — odznacz część i powtórz.'); return; }
    const query = listQuery([...pgs][0] || 1), refs = [...S.sel.keys()];
    const pre = await sellyCall({ op: 'bulk', screen: cfg.screen, refs, query, dryRun: true });
    if (!pre || !pre.ok) { listMsg('nat-err', (pre && pre.error) || 'Nie udało się przygotować działania'); return; }
    const p = pre.data, title = (cfg.bulk.title || bk.label) + ': ' + p.count + ' ' + (p.count === 1 ? 'pozycja' : 'pozycji');
    confirmDialog({ id: 'natBulkConfirm', title, danger: !!p.destructive, confirmLabel: bk.label, focus: 'cancel',
      body: el('div', null, el('p', null, 'Selly wykona „' + bk.label + '” dla tych pozycji (adresy częściowo ukryte — pełne są w Selly):'),
        el('ul', { id: 'natBulkList', class: 'nat-bulk-list', 'aria-label': 'Pozycje do wykonania (' + p.count + ')' }, p.rows.map(x => el('li', null, x.label))),
        p.warn ? el('p', { class: 'muted' }, p.warn) : null, p.destructive ? el('p', null, el('strong', null, 'Tego nie można cofnąć z panelu.')) : null),
      onConfirm: async ({ close }) => {
        const r = await sellyCall({ op: 'bulk', screen: cfg.screen, refs, query });
        close();
        if (!r || !r.ok) { listMsg('nat-err', bk.label + ' — nie powiodło się: ' + ((r && r.error) || 'błąd')); return; }
        await showList();
        listMsg(r.data.verified ? 'nat-ok' : 'nat-err', r.data.verified ? (cfg.bulk.done ? cfg.bulk.done(r.data.count) : 'Gotowe w Selly: ' + r.data.count + ' ' + (r.data.count === 1 ? 'pozycja' : 'pozycji') + '.') : (r.data.note || 'Selly nie potwierdziło zmiany — sprawdź w Selly.'));
      } });
  }
  /** Wysyłka do klienta (cfg.send): domyślnie nic nie jest zaznaczone; przycisk aktywny dopiero po zaznaczeniu; potem podgląd (adresat) → okno „niebezpieczne” → native:send. */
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
    const fields = [...new Set(opts.flatMap(o => o.fields))];
    const seen = n => { const f = (S.rec.fields || []).find(x => x.name === n); return f && typeof f.value === 'string' ? f.value : null; };
    const expect = {}; for (const n of ['email', 'status_id']) { const v = seen(n); if (v !== null) expect[n] = v; }
    const box = node => { const old = root.querySelector('#natMsg'); if (old) old.remove(); root.querySelector('.page-toolbar').after(node);  focusMsg(); };
    const pre = await sellyCall({ op: 'send', screen: cfg.screen, id, fields, expect, dryRun: true });
    if (!root) return;
    if (!pre.ok) { box(note('nat-err', pre.error || 'Nie udało się przygotować wysyłki')); return; }
    const body = el('div', null,
      el('p', null, el('strong', null, 'Selly wyśle wiadomość do klienta: '), opts.map(o => o.label).join(', '), '.'),
      el('p', null, 'Adresat (e-mail z karty w Selly): ', el('strong', { id: 'natSendTo' }, pre.data.to || '(brak adresu na karcie)')),
      pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null, el('p', null, el('strong', null, 'Tego nie można cofnąć.')));
    confirmDialog({ id: 'natSendConfirm', title: cfg.send.confirmTitle || 'Wysłać wiadomość do klienta?', danger: true, confirmLabel: 'Tak, wyślij do klienta', focus: 'cancel', body,
      onConfirm: async ({ close }) => {
        const r = await sellyCall({ op: 'send', screen: cfg.screen, id, fields, expect });
        close();
        if (!root) return;
        if (!r.ok || r.data.failed) { const m = r.ok ? ((r.data.notices.find(n => n.kind === 'error') || {}).text || 'Selly odrzuciło wysyłkę') : r.error; box(note('nat-err', 'Wysyłka nie powiodła się: ' + (m || 'błąd'))); return; }
        const notes = (r.data.notices || []).map(n => n.text).join(' ');
        await reloadKeep(id, Object.fromEntries(S.rec.fields.map(f => [f.name, f.value])), note('nat-ok', 'Wysłano w Selly.' + (notes ? ' Selly: ' + notes + '.' : '') + ' Sprawdź historię zdarzeń na karcie.'));
      } });
  }
  async function confirmSave(id, changes, orig) {
    const hasContent = !!(S.rec.content && S.rec.content.length);
    // ekran z treścią: oczekiwany stan WSZYSTKICH edytowalnych pól z chwili otwarcia — zmiana czegokolwiek w Selly od tamtej pory = odmowa (konflikt)
    const keys = hasContent ? S.rec.fields.filter(f => f.editable).map(f => f.name) : Object.keys(changes);
    const expect = Object.fromEntries(keys.map(k => [k, orig[k]]));
    const failed = (r, pre) => { if (r.code === 'conflict') return conflict(id, orig, changes);
      showMsg(safeModeState(r) ? safeBanner(safeModeState(r), sellyRecord(id)) : note('nat-err', (pre ? '' : 'Zapis nie powiódł się: ') + (r.error || (pre ? 'Nie udało się przygotować zapisu' : 'błąd')) + (pre ? '' : unsureNote(r)))); };
    const my = seq;
    const pre = await sellyCall({ op: 'save', screen: cfg.screen, id, changes, expect, dryRun: true });
    if (!root || my !== seq) return;   // w międzyczasie otwarto coś innego
    if (!pre.ok) { failed(pre, true); return; }
    if (!pre.data.diff.length) { showMsg(note('', 'Bez zmian — wartości są już takie w Selly.')); return; }
    const body = el('div', null, el('p', null, 'Do Selly zostanie zapisane:'), diffTable(pre.data.diff, ['Było', 'Będzie']), contentDiffs(changes, orig), pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null);
    modal('Zapisać zmiany w Selly?', body, 'Zapisz w Selly', async close => {
      const r = await sellyCall({ op: 'save', screen: cfg.screen, id, changes, expect });
      close();
      if (!root) return;
      if (!r.ok) { failed(r, false); return; }
      const v = r.data.verified, bad = v ? [] : r.data.mismatches || [];
      const refused = v ? '' : (r.data.notices || []).filter(n => n.kind === 'error').map(n => n.text).join(' ');
      const m = note(v ? 'nat-ok' : 'nat-err', el('p', null, v ? 'Zapisano w Selly i sprawdzono: wartości zgadzają się.'
        : 'Selly przyjęło zapis, ale nie potwierdziło wszystkich pól (' + names(bad) + ').' + (refused ? ' Selly: ' + refused : '') + ' Sprawdź kartę w Selly.'));
      // zostaje w formularzu: to, czego Selly nie potwierdziło, i zmiany spoza tego zapisu (np. przy szybkiej zmianie)
      const left = () => Object.fromEntries(Object.entries(mine()).filter(([n, x]) => bad.includes(n) || x !== changes[n]));
      await reloadKeep(id, { ...orig, ...Object.fromEntries(Object.entries(changes).filter(([n]) => !bad.includes(n))) }, m, left);
    });
  }

  async function confirmCreate(values) {
    const my = seq;
    const pre = await sellyCall({ op: 'create', screen: cfg.screen, values, dryRun: true });
    if (!root || my !== seq) return;
    if (!pre.ok) { showMsg(note('nat-err', pre.error || 'Nie udało się przygotować dodawania')); return; }
    const body = el('div', null, el('p', null, 'Do Selly zostanie wysłane:'), diffTable(pre.data.diff, ['Wartość']), contentDiffs(values, null), pre.data.warn ? el('p', { class: 'muted' }, pre.data.warn) : null);
    modal('Dodać w Selly?', body, 'Dodaj w Selly', async close => {
      const r = await sellyCall({ op: 'create', screen: cfg.screen, values });
      close();
      if (!root) return;
      if (!r.ok || r.data.failed) {
        const m = r.ok ? ((r.data.notices.find(n => n.kind === 'error') || {}).text || 'Selly odrzuciło dane') : r.error;
        showMsg(note('nat-err', 'Dodawanie nie powiodło się: ' + (m || 'błąd') + (r.ok ? '' : unsureNote(r)))); return;
      }
      const notes = (r.data.notices || []).map(n => n.text).join(' ');
      dirty = null;
      await showList();
      if (root) root.querySelector('.page-toolbar').after(note('nat-ok', 'Dodano w Selly.' + (notes ? ' Selly: ' + notes + '.' : '') + ' Sprawdź listę (nowa pozycja może być na innej stronie).')); focusMsg();
    });
  }

  return { id: cfg.id, title: cfg.title, routes: [], mount, unmount, native: true };
}
