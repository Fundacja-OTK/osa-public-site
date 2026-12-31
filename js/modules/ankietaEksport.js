// Ankieta do zamówień: eksport odpowiedzi z okresu do CSV. Plik składa Selly (formularz „Pobierz CSV”, serwer: native:read z `export`);
// panel zapisuje go od nowa przez downloadCsv, które unieszkodliwia komórki zaczynające się jak formuły arkusza (odpowiedzi wpisują klienci).
import { el, downloadCsv } from '../core/ui.js?v=9e08d673';
import { parseCsv, detectSeparator } from './wplatyCsv.js?v=9e08d673';

export function surveyExport({ query, call }) {
  const day = d => d.toISOString().slice(0, 10), now = new Date();
  const from = el('input', { type: 'date', id: 'ankFrom', value: day(new Date(now.getTime() - 30 * 86400e3)) });
  const to = el('input', { type: 'date', id: 'ankTo', value: day(now) });
  const msg = el('p', { class: 'muted small', id: 'ankMsg', role: 'status' });
  const btn = el('button', { type: 'button', class: 'secondary', id: 'ankExport', title: 'Pobiera z Selly odpowiedzi z wybranego okresu i zapisuje je jako plik CSV (separator „;”). Plik może zawierać dane kontaktowe klientów.' }, 'Eksport CSV');
  btn.onclick = async () => {
    if (!query.sonda_id) { msg.textContent = 'Najpierw wybierz ankietę powyżej i pokaż jej wyniki.'; return; }
    if (!from.value || !to.value || from.value > to.value) { msg.textContent = 'Wybierz okres: data „od” nie może być późniejsza niż „do”.'; return; }
    btn.disabled = true; msg.textContent = 'Pobieram z Selly…';
    const r = await call({ op: 'read', screen: 'ankieta', view: 'list', query, export: { from: from.value, to: to.value } });
    btn.disabled = false;
    if (!r.ok) { msg.textContent = r.error || 'Nie udało się pobrać pliku.'; return; }
    const text = String((r.data && r.data.csv) || '').replace(/^\uFEFF/, '');
    const rows = parseCsv(text, detectSeparator(text));
    if (!rows.length) { msg.textContent = 'Brak odpowiedzi w tym okresie.'; return; }
    msg.textContent = text.includes('\uFFFD') ? 'Uwaga: część polskich znaków mogła się nie zapisać — w razie potrzeby pobierz plik w Selly.' : '';
    downloadCsv(rows, 'ankieta-' + from.value + '_' + to.value, '');
  };
  return el('div', { class: 'card', id: 'ankBox' }, el('h3', null, 'Eksport odpowiedzi'),
    el('p', { class: 'notice warn', id: 'ankPii' }, 'Plik może zawierać dane kontaktowe klientów (odpowiedzi wpisują oni sami). Nie przesyłaj go dalej bez potrzeby i usuń po użyciu.'),
    el('p', null, el('label', null, 'od ', from), ' ', el('label', null, 'do ', to), ' ', btn), msg);
}
