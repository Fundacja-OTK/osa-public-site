// Subskrypcje — pozycje (Selly ?a=subskrypcje, karta subskrypcje.subskrypcja) — natywny ekran na sesji Selly użytkownika: lista subskrypcji z filtrami
// i karta z pozycjami (ilość i komentarz każdej pozycji; podgląd → potwierdzenie → zapis, e-mail do klienta wyłączony). Dane klienta, status, płatność, dostawa
// i cykl subskrypcji edytuje dotychczasowy widok „Subskrypcje” (API). Tworzenie subskrypcji: Selly nie ma formularza (powstaje z zamówienia produktu-subskrypcji).
import { createNative } from './sellyNative.js?v=4924194c';
import { panelLink } from './koszyki.js?v=4924194c';

const ITEM = /^(ilosc|komentarz)(\d{1,9})$/;

export default createNative({
  id: 'subskrypcje-pozycje', title: 'Subskrypcje — pozycje', screen: 'subskrypcje-pozycje', a: 'subskrypcje', recordRoute: 'subskrypcje.subskrypcja', noun: 'subskrypcji',
  recordTitle: id => 'Subskrypcja nr ' + id,
  cellLink: panelLink,
  links: [{ href: '#/subskrypcje', label: 'Subskrypcje (dane, status)', tip: 'Lista i edycja subskrypcji z API: status, daty, dane klienta, anulowanie' }],
  labelOf: f => { const m = ITEM.exec(f.name); return m ? (m[1] === 'ilosc' ? 'Ilość' : 'Komentarz') + ' — pozycja ' + m[2] + (f.label ? ' (' + String(f.label).slice(0, 50) + ')' : '') : null; },
  fieldTips: {},
  headerTips: {
    'Nr i status': 'Numer subskrypcji i jej aktualny status w Selly',
    'Klient': 'Kto subskrybuje',
    'Zamówione produkty': 'Produkty (pozycje) tej subskrypcji',
    'Informacje dodatkowe': 'Okres, następna data i inne dane subskrypcji wg Selly',
  },
});
