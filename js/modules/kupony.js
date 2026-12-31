// Kupony rabatowe (Selly ?a=rabaty.kuponyRabatowe) — natywny ekran: lista z filtrami, karta kuponu, dodawanie i edycja (rabat, ważność, limity).
// Kopiowanie = dodanie nowego kuponu z wartościami z karty (przez zwykłe dodawanie, bez trasy kopiowania Selly). Usuwanie (tylko administrator, po potwierdzeniu) jest w panelu; raport wykorzystania i zapis „automatycznych” zostają w Selly (osobne formularze).
import { createNative } from './sellyNative.js?v=e1beff35';
import { yesterdayLike } from './kuponyLogika.js?v=e1beff35';
import { limitsCard, couponCopy } from './kuponyOgraniczenia.js?v=e1beff35';

/** Pola przenoszone do kopii (te same panel pozwala edytować). */
const FIELDS = ['opis', 'rabat_typ', 'rabat', 'rabat_przecenione', 'cena_stala', 'kupon_od', 'kupon_do', 'kupon_tekst', 'liczba_kuponow', 'klient_max_uzycie',
  'produkty_wartosc_min', 'produkty_wartosc_max', 'produkty_ilosc_min', 'produkty_ilosc_max', 'darmowa_dostawa', 'kupon_automatyczny'];

export default createNative({
  id: 'kupony', title: 'Kupony rabatowe', screen: 'kupony', a: 'rabaty.kuponyRabatowe', recordRoute: 'rabaty.kuponyRabatoweEdycja', noun: 'kuponu', idText: true, urlText: ['id'],
  remove: { title: 'Usunąć kupon?', tip: 'Usuwa ten wpis z Selly (tylko administrator, po potwierdzeniu)', body: id => 'Kupon ' + id + ' zniknie z Selly. Tego nie da się cofnąć z panelu.' },
  recordTitle: id => 'Kupon ' + id,   // id = kod kuponu (tekst)
  create: { label: '+ Dodaj kupon', title: 'Nowy kupon', tip: 'Otwiera pusty formularz kuponu; przed wysłaniem do Selly pokażemy podsumowanie' },
  copy: {
    label: 'Kopiuj kupon', tip: 'Otwiera nowy kupon z rabatem i limitami tego kuponu i pokazuje, których ograniczeń kopia nie ma. Nic nie powstanie bez potwierdzenia.',
    note: 'Skopiowano rabat i limity. Wpisz nowy kod albo prefiks kuponu, inny niż istniejące. Nowy kupon powstanie wyłączony, dopóki nie potwierdzisz ograniczeń.',
    fields: FIELDS, plan: couponCopy,
  },
  advanced: [/^(ograniczenia|wyklucz_grupy_poziomy)\[/, 'rabat_bez_sumowania', 'wyklucz_grupy_rabatowe', 'wyklucz_ceny_hurtowe'], advancedTitle: 'Kiedy kupon nie działa',
  labelOf: f => (f.label && f.label !== f.name ? /^ograniczenia\[/.test(f.name) ? f.label.replace(/^nie obowiązuje na /i, 'Nie działa na ') : /^wyklucz_grupy_poziomy\[/.test(f.name) ? 'Nie działa dla poziomu cen: ' + f.label : '' : ''),
  fieldTips: { rabat_bez_sumowania: 'Kupon nie łączy się z innymi rabatami', wyklucz_grupy_rabatowe: 'Produkty z grup rabatowych (sprzedaż hurtowa) nie dostaną zniżki z kuponu', wyklucz_ceny_hurtowe: 'Produkty kupowane w cenie hurtowej nie dostaną zniżki z kuponu' },
  recordInfo: ({ d }) => limitsCard({ d, skip: FIELDS }),
  infoHide: f => !FIELDS.includes(f.name) && !/^kupon_/.test(f.name),   // reszta formularza: blok „Ograniczenia” (wyszukiwarka produktów Selly to nie dane kuponu)
  quick: d => {
    const f = n => d.fields.find(x => x.name === n && x.editable);
    const to = f('kupon_do'); if (!to) return [];
    const out = [];
    const y = yesterdayLike(to.value || (f('kupon_od') || {}).value || '');
    if (y && to.value !== y) out.push({ key: 'off', label: 'Wyłącz kupon', tip: 'Ustawia datę końca ważności na wczoraj — kupon przestaje działać w sklepie (nic nie jest usuwane)', changes: { kupon_do: y } });
    if (to.value) out.push({ key: 'on', label: 'Włącz bezterminowo', tip: 'Czyści datę końca ważności — kupon działa bez terminu (od daty początku, jeśli jest ustawiona)', changes: { kupon_do: '' } });
    return out;
  },
  headerTips: {
    'Kupon': 'Kod kuponu (albo prefiks, gdy kupon ma wiele kodów)',
    'Opis': 'Opis kuponu widoczny tylko w Selly',
    'Naliczaj w koszyku automatycznie': 'Czy kupon jest doliczany w koszyku bez wpisywania kodu',
    'Rabat': 'Rodzaj i wysokość rabatu',
    'Data ważności': 'Od kiedy do kiedy kupon działa',
    'Ograniczenia wartości / ilości': 'Minimalna / maksymalna wartość lub liczba produktów w koszyku',
    'Liczba kuponów (dostępne / wszystkie)': 'Ile kodów zostało do wykorzystania z ilu wszystkich',
    'Działanie': 'Dostępne czynności w Selly (edycja, kopiowanie, usuwanie)',
  },
});
