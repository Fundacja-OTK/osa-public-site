// WYGENEROWANE z shared/productCheck.js przez scripts/sync-parser.sh — nie edytuj ręcznie.

/**
 * Panel OSA — „Co nie gra” w produktach: czysta logika kontroli danych produktu, porównania z ODPOWIEDNIKIEM
 * (ten sam produkt z poprzedniego roku — rodziny produktów z raportów sprzedaży) i pól wymaganych przy tworzeniu.
 * Źródło: shared/productCheck.js; kopie generuje scripts/sync-parser.sh — nie edytuj ich ręcznie:
 *   panel/worker/src/lib/productCheck.js (moduł ES, Worker)   panel/app/js/lib/productCheck.js (moduł ES, przeglądarka)
 * Bez wejścia/wyjścia i bez danych osobowych. Testy: tests/unit/productCheck.test.js.
 *
 * Fakty o produkcie (wynik facts()): { id, name, weight, dims: [dł, szer, wys], loc, ean, photo, desc, cat, prd, vat (liczba albo null),
 *   price, purchase, qty, visible, virtual } — virtual = produkt bez wysyłki (licencja, usługa): waga, wymiary i lokalizacja go nie dotyczą.
 * Uwaga (issue): { k: klucz z ISSUES, lv: 'wazne' | 'uwaga' | 'info', cur?, ref?, pct? } — cur / ref to wartości do pokazania obok siebie.
 */
(function () {
  'use strict';

  const LEVELS = ['wazne', 'uwaga', 'info'];
  const LEVEL_LABEL = { wazne: 'ważne', uwaga: 'uwaga', info: 'informacja' };
  /** Progi różnicy względem odpowiednika (w % wartości odpowiednika): poniżej INFO_MAX = informacja, do WARN_MAX = uwaga, powyżej = ważne. */
  const DIFF = { INFO_MAX: 5, WARN_MAX: 25, EPS: 0.05 };
  /** Progi SEO (znaki) — te same liczby co w podpowiedziach karty produktu. */
  const SEO = { TITLE_MAX: 60, DESC_MAX: 160 };
  /**
   * Wskaźnik kompletności: 100 − Σ wag uwag (dół 0). Uwagi porównawcze (cmp) liczą się połową wagi.
   * Puste SEO (seoTitle / seoDesc) obniża wynik tylko, gdy sklep NIE tworzy tytułu sam (SCORE.SEO_BLANK); Selly bierze puste = nazwa produktu,
   * więc domyślnie nie obniża (wpis w docs/verification.md).
   */
  const SCORE_W = { wazne: 20, uwaga: 8, info: 2 };
  const SCORE = { SEO_BLANK: false, SEO_BLANK_KEYS: ['seoTitle', 'seoDesc'] };

  /** Kolejność = kolejność grup w widoku. unit: jednostka do pokazania wartości. cmp: grupa z porównania z odpowiednikiem. */
  const ISSUES = {
    negStock: { label: 'Stan ujemny', tip: 'Stan wg Selly jest mniejszy od zera — zwykle pomyłka przy korekcie albo sprzedaż ponad stan.' },
    cat: { label: 'Brak kategorii', tip: 'Produkt bez kategorii głównej nie pokaże się w żadnej kategorii sklepu.' },
    vat: { label: 'Brak stawki VAT', tip: 'Produkt nie ma w Selly stawki VAT — faktury i ceny netto będą błędne.' },
    price: { label: 'Brak ceny', tip: 'Cena brutto wynosi 0 zł.' },
    weight: { label: 'Brak wagi', tip: 'Waga jest pusta albo równa 0 — przewoźnicy i SpeedMail liczą z niej koszt i dobór paczki.', unit: 'kg' },
    dims: { label: 'Brak wymiarów', tip: 'Brakuje długości, szerokości albo wysokości paczki.', unit: 'cm' },
    loc: { label: 'Brak lokalizacji', tip: 'Produkt nie ma wpisanej lokalizacji magazynowej (regał, półka).' },
    hiddenStock: { label: 'Ukryty, a jest na stanie', tip: 'Produkt jest ukryty w sklepie, choć ma dodatni stan — być może warto go włączyć albo zdjąć stan.' },
    photo: { label: 'Brak zdjęcia', tip: 'Produkt nie ma zdjęcia głównego.' },
    desc: { label: 'Brak opisu', tip: 'Opis pełny produktu jest pusty.' },
    ean: { label: 'Brak kodu EAN', tip: 'Produkt nie ma kodu kreskowego EAN — nie da się go znaleźć skanerem.' },
    purchase: { label: 'Brak ceny zakupu', tip: 'Cena zakupu wynosi 0 — raporty zysku i kalkulator cen nie mają od czego liczyć.', unit: 'zł' },
    prd: { label: 'Brak producenta (odpowiednik go ma)', tip: 'Odpowiednik z poprzedniego roku ma producenta, a ten produkt nie.', cmp: true },
    diffWeight: { label: 'Waga inna niż u odpowiednika', tip: 'Waga różni się od wagi odpowiednika z poprzedniego roku. Ważność zależy od skali różnicy: do 5% informacja, 5–25% uwaga, powyżej 25% ważne.', unit: 'kg', cmp: true },
    diffDims: { label: 'Wymiary inne niż u odpowiednika', tip: 'Wymiary paczki różnią się od wymiarów odpowiednika (porównanie bez względu na kolejność boków). Do 5% informacja, 5–25% uwaga, powyżej 25% ważne.', unit: 'cm', cmp: true },
    diffVat: { label: 'VAT inny niż u odpowiednika', tip: 'Stawka VAT jest inna niż u odpowiednika z poprzedniego roku — sprawdź, która jest poprawna.', unit: '%', cmp: true },
    // Wyszukiwarki (SEO) — grupa 'seo'; powtórzenia (seoDup*) liczy Worker na całym zbiorze produktów
    seoTitle: { label: 'Brak tytułu SEO', group: 'seo', tip: 'Tytuł strony (SEO) jest pusty — sklep użyje nazwy produktu. Własny tytuł pozwala lepiej kontrolować wynik w wyszukiwarce.' },
    seoDesc: { label: 'Brak opisu SEO', group: 'seo', tip: 'Opis strony (SEO) jest pusty — wyszukiwarka sama wybierze fragment strony.' },
    seoTitleLong: { label: 'Tytuł SEO za długi', group: 'seo', tip: 'Tytuł dłuższy niż ' + SEO.TITLE_MAX + ' znaków bywa ucinany w wynikach wyszukiwarki.', unit: 'znaków' },
    seoDescLong: { label: 'Opis SEO za długi', group: 'seo', tip: 'Opis dłuższy niż ' + SEO.DESC_MAX + ' znaków bywa ucinany w wynikach wyszukiwarki.', unit: 'znaków' },
    seoDupTitle: { label: 'Tytuł SEO powtórzony', group: 'seo', tip: 'Ten sam tytuł SEO (bez względu na wielkość liter i spacje) mają inne produkty — wyszukiwarka może je mylić.' },
    seoDupUrl: { label: 'Adres powtórzony', group: 'seo', tip: 'Ten sam adres (końcówka URL) mają inne produkty — adresy powinny być unikalne.' },
    seoOldYear: { label: 'Stary rok w tytule lub adresie', group: 'seo', tip: 'Tytuł SEO albo adres zawiera rok starszy niż rocznik z nazwy produktu — prawdopodobnie został po poprzednim roczniku.' },
  };
  /** Pola, których brak sprawdzamy także względem odpowiednika („odpowiednik ma, a ten produkt nie” podnosi ważność o stopień). */
  const REF_FIELDS = ['weight', 'dims', 'loc', 'ean', 'photo', 'desc', 'cat', 'purchase', 'vat'];

  const num = v => { if (v == null || v === '') return 0; const n = Number(String(v).trim().replace(/\s+/g, '').replace(',', '.')); return isFinite(n) ? n : 0; };
  const txt = v => (v == null ? '' : String(v).trim());
  const on = v => v === true || v === 1 || v === '1' || v === 'true';
  const r3 = n => Math.round(n * 1000) / 1000;
  const fmt = n => String(r3(n)).replace('.', ',');
  /** Rok (2000–2099) z nazwy: pierwszy, który nie jest częścią dłuższej liczby; 0 = brak. */
  const yearOf = name => { const m = /(?<![\d.,])(20\d\d)(?!\d)/.exec(String(name || '')); return m ? Number(m[1]) : 0; };
  /** Lata (2000–2099) występujące w tekście. */
  const yearsIn = t => (String(t || '').match(/(?<!\d)20\d\d(?!\d)/g) || []).map(Number);
  /** Klucz porównania tytułów / adresów: małe litery, spacje zwinięte. */
  const seoKey = v => txt(v).toLowerCase().replace(/\s+/g, ' ');

  /** Fakty z wiersza (kolumny zapytania Workera albo pola produktu Selly — obie pisownie). */
  function facts(r) {
    r = r || {};
    const vatRaw = r.vat !== undefined ? r.vat : r.vat_rate;
    return {
      id: txt(r.id != null ? r.id : r.product_id), name: txt(r.name),
      weight: num(r.weight), dims: [num(r.length), num(r.width), num(r.height)],
      loc: txt(r.loc != null ? r.loc : r.warehouse_localisation), ean: txt(r.ean),
      photo: r.photo === true || r.photo === 1 || txt(r.photo != null && typeof r.photo !== 'boolean' && typeof r.photo !== 'number' ? r.photo : r.main_photo) !== '',
      desc: r.desc === true || r.desc === 1 || txt(typeof r.desc === 'string' ? r.desc : r.content_html) !== '',
      cat: txt(r.cat != null ? r.cat : r.category_id).replace(/^0$/, ''), prd: txt(r.prd != null ? r.prd : r.producer_id).replace(/^0$/, ''),
      vat: vatRaw == null || txt(vatRaw) === '' || !isFinite(Number(vatRaw)) ? null : Number(vatRaw),
      price: num(r.price), purchase: num(r.purchase != null ? r.purchase : r.price_purchase),
      qty: num(r.qty != null ? r.qty : r.quantity), visible: on(r.visible), virtual: on(r.virtual),
      // SEO: null = nie znamy pól (brak ich w danych — kontrola pomijana); rok = rocznik z nazwy (Worker podaje go z rodzin produktów)
      seo: r.html_title == null && r.html_description == null && r.product_rewrite == null ? null
        : { title: txt(r.html_title), desc: txt(r.html_description), url: txt(r.product_rewrite) },
      year: Number(r.year) > 0 ? Number(r.year) : yearOf(r.name),
    };
  }

  const dimsOk = d => d[0] > 0 && d[1] > 0 && d[2] > 0;
  const dimsText = d => d.map(fmt).join(' × ');
  /** Czy produkt MA daną rzecz (klucze z REF_FIELDS). */
  function has(f, k) {
    switch (k) {
      case 'weight': return f.weight > 0;
      case 'dims': return dimsOk(f.dims);
      case 'vat': return f.vat !== null;
      case 'purchase': return f.purchase > 0;
      case 'photo': case 'desc': return !!f[k];
      default: return f[k] !== '';
    }
  }
  /** Wartość do pokazania (napis) — dla pól tak/nie pusty napis. */
  function shown(f, k) {
    switch (k) {
      case 'weight': return f.weight > 0 ? fmt(f.weight) : '';
      case 'dims': return f.dims.some(x => x > 0) ? dimsText(f.dims) : '';
      case 'vat': return f.vat === null ? '' : String(f.vat);
      case 'purchase': return f.purchase > 0 ? fmt(f.purchase) : '';
      case 'photo': case 'desc': return f[k] ? 'jest' : '';
      case 'cat': case 'prd': return f[k] ? 'nr ' + f[k] : '';
      default: return f[k];
    }
  }

  /** Różnica w % wartości odpowiednika. */
  const pctDiff = (cur, ref) => (ref > 0 ? Math.abs(cur - ref) / ref * 100 : 0);
  /** Ważność różnicy: null = brak różnicy (w granicach zaokrągleń). */
  function diffLevel(pct) {
    if (!(pct > DIFF.EPS)) return null;
    return pct < DIFF.INFO_MAX ? 'info' : pct <= DIFF.WARN_MAX ? 'uwaga' : 'wazne';
  }
  const bump = lv => (lv === 'info' ? 'uwaga' : 'wazne');

  /** Uwagi wynikające z samego produktu (bez odpowiednika). */
  function own(f) {
    const out = [], active = f.visible || f.qty > 0, add = (k, lv) => out.push({ k, lv });
    if (f.qty < 0) add('negStock', 'wazne');
    if (!has(f, 'cat')) add('cat', 'wazne');
    if (!has(f, 'vat')) add('vat', 'wazne');
    if (!(f.price > 0)) add('price', f.visible ? 'wazne' : 'uwaga');
    if (!f.virtual) {
      if (!has(f, 'weight')) add('weight', active ? 'wazne' : 'uwaga');
      if (!has(f, 'dims')) add('dims', 'uwaga');
      if (!has(f, 'loc')) add('loc', f.qty > 0 ? 'uwaga' : 'info');
    }
    if (!f.visible && f.qty > 0) add('hiddenStock', 'uwaga');
    if (!has(f, 'photo')) add('photo', f.visible ? 'uwaga' : 'info');
    if (!has(f, 'desc')) add('desc', f.visible ? 'uwaga' : 'info');
    if (!has(f, 'ean')) add('ean', 'info');
    if (!has(f, 'purchase')) add('purchase', 'info');
    if (f.seo) {
      const { title, desc, url } = f.seo;
      if (!title) add('seoTitle', 'info');
      else if (title.length > SEO.TITLE_MAX) out.push({ k: 'seoTitleLong', lv: 'info', cur: String(title.length), ref: String(SEO.TITLE_MAX) });
      if (!desc) add('seoDesc', 'info');
      else if (desc.length > SEO.DESC_MAX) out.push({ k: 'seoDescLong', lv: 'info', cur: String(desc.length), ref: String(SEO.DESC_MAX) });
      // stary rok: w tytule albo w adresie wszystkie lata są starsze niż rocznik z nazwy (sezon „2025/2026” przy nazwie 2026 nie jest błędem)
      const olds = [yearsIn(title), yearsIn(url)].filter(ys => ys.length && ys.every(y => y < f.year)).flat();
      if (f.year > 0 && olds.length) out.push({ k: 'seoOldYear', lv: 'uwaga', cur: String(Math.max(...olds)), ref: String(f.year) });
    }
    return out;
  }

  /** Wskaźnik kompletności 0–100 (całkowity) z listy uwag — jedno miejsce prawdy dla Workera i karty produktu. */
  function score(issues) {
    let lost = 0;
    for (const it of issues || []) {
      if (!SCORE.SEO_BLANK && SCORE.SEO_BLANK_KEYS.includes(it.k)) continue;
      const w = SCORE_W[it.lv] || 0;
      lost += (ISSUES[it.k] || {}).cmp ? w / 2 : w;
    }
    return Math.max(0, Math.round(100 - lost));
  }

  /**
   * Pełna kontrola: uwagi własne + porównanie z odpowiednikiem (ref = fakty odpowiednika albo null).
   * Brak, który odpowiednik ma uzupełniony, dostaje wartość ref i ważność o stopień wyższą; różnice — ważność wg skali (diffLevel).
   */
  function check(f, ref) {
    const out = own(f);
    if (!ref) return out;
    for (const it of out) {
      if (!REF_FIELDS.includes(it.k) || !has(ref, it.k)) continue;
      it.ref = shown(ref, it.k); it.lv = bump(it.lv);
    }
    if (!has(f, 'prd') && has(ref, 'prd')) out.push({ k: 'prd', lv: 'info', ref: shown(ref, 'prd') });
    if (!f.virtual) {
      if (has(f, 'weight') && has(ref, 'weight')) {
        const pct = pctDiff(f.weight, ref.weight), lv = diffLevel(pct);
        if (lv) out.push({ k: 'diffWeight', lv, cur: fmt(f.weight), ref: fmt(ref.weight), pct: Math.round(pct * 10) / 10 });
      }
      if (has(f, 'dims') && has(ref, 'dims')) {
        const a = f.dims.slice().sort((x, y) => y - x), b = ref.dims.slice().sort((x, y) => y - x);
        const pct = Math.max(pctDiff(a[0], b[0]), pctDiff(a[1], b[1]), pctDiff(a[2], b[2])), lv = diffLevel(pct);
        if (lv) out.push({ k: 'diffDims', lv, cur: dimsText(f.dims), ref: dimsText(ref.dims), pct: Math.round(pct * 10) / 10 });
      }
    }
    if (f.vat !== null && ref.vat !== null && f.vat !== ref.vat) out.push({ k: 'diffVat', lv: 'wazne', cur: String(f.vat), ref: String(ref.vat) });
    return out;
  }

  /** Najwyższa ważność z listy uwag ('' = brak uwag). */
  const worst = list => LEVELS.find(lv => (list || []).some(i => i.lv === lv)) || '';

  /**
   * Odpowiednik produktu w rodzinie: członek z najbliższym WCZEŚNIEJSZYM rokiem (rok z nazwy; 0 = brak roku).
   * Produkt bez roku w nazwie dostaje najnowszego członka z rokiem (rodziny układane ręcznie); gdy nic wcześniejszego nie ma — null.
   * members: [{ id, year, gone? }] — „gone” (usunięty z Selly) pomijamy.
   */
  function pickRef(members, id) {
    const list = (members || []).filter(m => m && !m.gone), me = list.find(m => String(m.id) === String(id));
    if (!me) return null;
    const others = list.filter(m => m !== me);
    const myYear = Number(me.year) || 0;
    const cand = others.filter(m => (Number(m.year) || 0) > 0 && (!myYear || Number(m.year) < myYear));
    if (!cand.length) return null;
    return cand.sort((a, b) => Number(b.year) - Number(a.year) || String(b.id).localeCompare(String(a.id), 'en', { numeric: true }))[0];
  }

  /** Opis jednej uwagi zwykłym zdaniem (do listy, podpowiedzi i pliku). refName = nazwa odpowiednika. */
  function describe(it, refName) {
    const d = ISSUES[it.k] || { label: it.k }, u = d.unit ? ' ' + d.unit : '';
    if (it.k.indexOf('diff') === 0) return d.label + ': ' + it.cur + u + ' — odpowiednik ' + it.ref + u + (it.pct != null ? ' (różnica ' + String(it.pct).replace('.', ',') + '%)' : '');
    if (it.k === 'seoOldYear') return d.label + ': ' + it.cur + ' (w nazwie ' + it.ref + ')';
    if (it.k === 'seoTitleLong' || it.k === 'seoDescLong') return d.label + ': ' + it.cur + ' znaków (zalecane do ' + it.ref + ')';
    if (it.n > 1) return d.label + ' u ' + it.n + ' produktów';
    if (it.ref) return d.label.replace(/ \(odpowiednik go ma\)$/, '') + ' — odpowiednik' + (refName ? ' „' + refName + '”' : '') + ' ma: ' + it.ref + (it.ref === 'jest' ? '' : u);
    return d.label;
  }

  // ─── Pola wymagane przy tworzeniu produktu ─────────────────────────────────
  // Zestaw wynika z tego, czego potrzebuje sprzedaż (nazwa, kategoria, cena, VAT) i wysyłka / magazyn zewnętrzny (waga i wymiary paczki, magazyn).
  // EAN i lokalizacja nie są wymagane (nie każdy produkt je ma w chwili zakładania) — ich brak daje ostrzeżenie.
  // Musi być zgodne z walidacją serwera w shared/failover.js (REQUIRED_NEW) — pilnuje tego test jednostkowy.
  const REQUIRED_NEW = [
    { key: 'name', label: 'Nazwa produktu', kind: 'text' },
    { key: 'category_id', label: 'Kategoria główna', kind: 'id' },
    { key: 'price', label: 'Cena brutto', kind: 'pos', unless: 'priceLater' },
    { key: 'vat_rate', label: 'Stawka VAT', kind: 'num0' },
    { key: 'weight', label: 'Waga', kind: 'pos', unless: 'virtual' },
    { key: 'length', label: 'Długość', kind: 'pos', unless: 'virtual' },
    { key: 'width', label: 'Szerokość', kind: 'pos', unless: 'virtual' },
    { key: 'height', label: 'Wysokość', kind: 'pos', unless: 'virtual' },
    { key: 'warehouse_id', label: 'Magazyn domyślny', kind: 'id', unless: 'virtual' },
  ];
  /**
   * Lista brakujących pól wymaganych. fields = pola formularza (nazwy jak w API Selly), opts: { virtual, priceLater }.
   * Zwraca [{ key, label, msg }].
   */
  function missingRequired(fields, opts) {
    const f = fields || {}, o = opts || {}, out = [];
    for (const r of REQUIRED_NEW) {
      if (r.unless && o[r.unless]) continue;
      const v = f[r.key];
      let ok;
      if (r.kind === 'text') ok = txt(v) !== '';
      else if (r.kind === 'id') ok = num(v) > 0;
      else if (r.kind === 'pos') ok = num(v) > 0;
      else ok = v != null && txt(v) !== '' && isFinite(Number(String(v).replace(',', '.'))) && Number(String(v).replace(',', '.')) >= 0;
      if (!ok) out.push({ key: r.key, label: r.label, msg: r.kind === 'id' ? r.label + ': wybierz z listy.' : r.kind === 'pos' ? r.label + ': podaj wartość większą od 0.' : r.label + ': pole wymagane.' });
    }
    return out;
  }
  /** Pola kopiowane z odpowiednika do nowego produktu („Skopiuj dane z: …”). Bez EAN, symbolu, nazwy, adresu i stanów — te są własne. */
  const COPY_FIELDS = ['category_id', 'producer_id', 'vat_rate', 'weight', 'length', 'width', 'height', 'overall_dimensions', 'warehouse_id', 'warehouse_localisation',
    'unit_of_measure', 'availability_id', 'delivery', 'price_purchase', 'content_html', 'content_html_short', 'product_code', 'provider_code'];

  const api = { LEVELS, LEVEL_LABEL, DIFF, SEO, SCORE_W, SCORE, ISSUES, score, seoKey, yearOf, REF_FIELDS, REQUIRED_NEW, COPY_FIELDS, facts, has, shown, own, check, worst, pickRef, diffLevel, pctDiff, describe, missingRequired, num, fmt };
  globalThis.OSA_PRODUCT_CHECK = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

export const PC = globalThis.OSA_PRODUCT_CHECK;
