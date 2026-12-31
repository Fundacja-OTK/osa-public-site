// Ograniczenia kuponu (Selly rabaty.kuponyRabatoweEdycja): panel POKAZUJE wszystkie, a zapisuje tylko opisane wprost („nie działa na…”, „bez sumowania”: pola w kupony.js) — opis formularza (docs/selly-screens/rabaty.kuponyRabatoweEdycja.md)
// nie wyjaśnia przypisywania produktów i tagów ani znaczenia części opcji, więc ich edycja zostaje w Selly.
// Kopia kuponu nie przenosi żadnego z nich, dlatego wypisujemy brakujące ograniczenia i kopia powstaje WYŁĄCZONA (koniec ważności = wczoraj),
// dopóki użytkownik nie potwierdzi, że je sprawdził.
import { el } from '../core/ui.js?v=56c844f7';
import { DATES, couponLimits, copyPlan, endedBefore } from './kuponyLogika.js?v=56c844f7';

const NOT_READ = 'Panel nie widzi produktów, tagów ani form dostawy przypisanych do kuponu. Sprawdź je w Selly.';
const line = x => (x.values.length === 1 && x.values[0] === 'tak' ? x.label : x.label + ': ' + (x.values.length > 3 ? x.values.length : x.values.join(', ')));
const fullList = items => el('dl', { class: 'ord-dl' }, items.flatMap(x => [el('dt', null, x.label), el('dd', null, x.values.join(', '))]));
const sellyA = (url, text) => el('a', { href: url, target: '_blank', rel: 'noopener', class: 'btn-secondary', title: 'Otwiera ten kupon w Selly, w nowej karcie. Kategorie, producentów, tagi i sposób naliczania zmienisz tylko tam.' }, text);

/** Blok „Ograniczenia” na karcie kuponu: krótkie podsumowanie, pełna lista zwinięta. */
export function limitsCard({ d, skip }) {
  const l = couponLimits(d, skip);
  return el('div', { class: 'card', id: 'kupLimits' }, el('h3', null, 'Ograniczenia'),
    !l.known ? el('p', { class: 'notice warn' }, 'Selly nie pokazało opcji ograniczeń tego kuponu. Sprawdź je w Selly.') : null,
    l.items.length ? el('ul', { id: 'kupLimitsSum' }, l.items.map(x => el('li', null, line(x)))) : l.known ? el('p', { id: 'kupLimitsSum' }, 'W formularzu Selly nie zaznaczono dodatkowych ograniczeń.') : null,
    el('p', { class: 'muted small' }, NOT_READ + ' Kategorie, producentów i sposób naliczania zmienisz przyciskiem „Otwórz w Selly ↗” u góry, pozostałe niżej, w części „Kiedy kupon nie działa”.'),
    l.items.some(x => x.values.length > 3) ? el('details', { class: 'nat-opts', id: 'kupLimitsAll' }, el('summary', null, 'Pokaż pełną listę'), fullList(l.items)) : null);
}

/** Kopia kuponu dla sellyNative.js (cfg.copy.plan): wartości startowe, karta z ostrzeżeniem, blokada zapisu bez potwierdzenia i komunikaty. */
export function couponCopy(o) {
  const p = copyPlan(o);
  const ack = el('input', { type: 'checkbox', id: 'kupCopyOk' });
  const state = el('p', { id: 'kupCopyState', role: 'status' });
  const isOff = v => endedBefore(v);
  const names = p.missing.map(line).join('; ');
  return {
    values: p.values,
    /** get / set: wartości kontrolek formularza kopii. */
    node({ get, set }) {
      ack.addEventListener('change', () => {
        const v = ack.checked ? p.full : { kupon_od: p.values.kupon_od || '', kupon_do: p.off || '' };
        for (const n of DATES) set(n, v[n]);
      });
      return el('div', { id: 'kupCopyWarn' },
        el('p', null, el('strong', null, p.missing.length ? 'Kopia nie ma tych ograniczeń oryginału, więc może działać szerzej:' : p.known ? 'W formularzu oryginału nie zaznaczono dodatkowych ograniczeń.' : 'Selly nie pokazało ograniczeń oryginału, więc panel nie wie, czego brakuje w kopii.')),
        p.missing.length ? el('ul', { id: 'kupCopyMissing' }, p.missing.map(x => el('li', null, x.values.length === 1 && x.values[0] === 'tak' ? x.label : x.label + ': ' + x.values.join(', ')))) : null,
        p.tables.length ? el('p', null, 'Przy oryginale Selly pokazuje też tabelę (wierszy: ' + p.tables.join(', ') + '). Jej zawartości kopia nie ma.') : null,
        el('p', { class: 'muted small' }, NOT_READ),
        el('label', { class: 'nat-check', title: 'Bez zaznaczenia nowy kupon powstanie wyłączony: z końcem ważności wczoraj' }, ack, ' Kupon może działać bez tych ograniczeń. Ustaw daty z oryginału.'),
        state, el('div', { class: 'nat-actions' }, sellyA(o.url, 'Oryginał w Selly ↗')));
    },
    /** Po każdej zmianie pól: opis stanu zgodny z tym, co naprawdę zostanie wysłane (także po „Cofnij zmiany” i ręcznej zmianie daty). */
    sync(get) {
      const off = isOff(get('kupon_do'));
      if (off && p.off && get('kupon_do') === p.off) ack.checked = false;
      state.textContent = off ? 'Nowy kupon będzie wyłączony (koniec ważności: ' + get('kupon_do') + ').' : ack.checked ? 'Nowy kupon zacznie działać zgodnie z wpisanymi datami.' : 'Nowy kupon by działał. Zaznacz potwierdzenie powyżej albo wpisz przeszłą datę w polu „Ważny do”.';
    },
    /** Powód wstrzymania zapisu albo ''. */
    stop: get => (isOff(get('kupon_do')) || ack.checked ? '' : 'Kopia nie ma ograniczeń oryginału. Sprawdź je i zaznacz potwierdzenie albo wpisz w polu „Ważny do” datę, która już minęła.'),
    confirm: get => (isOff(get('kupon_do')) ? 'Kupon powstanie wyłączony (koniec ważności: ' + get('kupon_do') + ').'
      : 'Kupon będzie działał według wpisanych dat' + (names ? ' bez ograniczeń oryginału: ' + names + '.' : '.')),
    done: get => (isOff(get('kupon_do')) ? 'Kupon jest wyłączony. Ustaw ograniczenia w Selly, a potem zmień datę „Ważny do”.' : ''),
  };
}
