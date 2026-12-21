// „Zamknięcie dnia” — logika bez DOM (testy jednostkowe: tests/unit/dayClose.test.js): kafle z regułami i linkami do list, wiersze CSV.
// Liczby przychodzą z dayclose:summary / dayclose:numbering (panel/worker/src/modules/dayClose.js); grupy statusów jak lista Zamówień (zamFiltry.js).
import { groupStatuses } from './zamFiltry.js?v=5d26c85d';

export function plural(n, one, few, many) {
  const d = n % 10, h = n % 100;
  if (n === 1) return one;
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return few;
  return many;
}

export const UNITS = { ord: ['zamówienie', 'zamówienia', 'zamówień'], pack: ['paczka', 'paczki', 'paczek'], pay: ['wpłata', 'wpłaty', 'wpłat'], num: ['numer', 'numery', 'numerów'] };

export const nf = n => Number(n || 0).toLocaleString('pl-PL');
const zl = gr => (Number(gr || 0) / 100).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' zł';
export const plDate = iso => (iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '');
export const qs = o => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
export const isoOk = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
export const form = (n, u) => plural(Number(n) || 0, u[0], u[1], u[2]);

/** ID statusów grup listy Zamówień (te same reguły i przypisania co filtr „Status” i szybkie widoki). */
export function statusGroups(statuses, overrides) {
  const g = groupStatuses(statuses || [], overrides || {});
  const ids = keys => g.filter(x => keys.includes(x.key)).flatMap(x => x.statuses.map(s => String(s.id)));
  return { open: ids(['new', 'work']), sent: ids(['sent']) };
}

/** Kafle podsumowania dnia: [{ id, label, count, unit, sub, tip, href, kind: 'warn'|'info' }] — czysta funkcja (testy jednostkowe). */
export function dayTiles(d, overrides) {
  const G = statusGroups(d.statuses, overrides);
  const sum = (ids, k) => { const s = new Set(ids); return (d.byStatus || []).filter(r => s.has(String(r.id))).reduce((a, r) => a + (Number(r[k]) || 0), 0); };
  const out = [];
  const sh = d.shipped || { total: 0, couriers: [] };
  out.push({ id: 'dcShipped', label: 'Dziś nadane', count: sh.total, unit: UNITS.pack, kind: 'info',
    sub: sh.couriers.length ? sh.couriers.map(c => c.name + ' ' + c.n).join(' · ') : 'nic nie nadano z panelu',
    href: sh.couriers.length ? '#/przesylki/' + encodeURIComponent(sh.couriers[0].key) : '#/przesylki',
    tip: 'Listy przewozowe utworzone dziś (' + plDate(d.today) + ', czas polski) w panelu OSA — z dziennika przesyłek. Listy utworzone wprost w Selly albo u przewoźnika się tu nie liczą. Protokół nadania wydrukujesz w kolejce przewoźnika.' });
  const paidIds = G.open;
  out.push({ id: 'dcPaidTodo', label: 'Opłacone, nienadane', count: sum(paidIds, 'paidNoTrk'), unit: UNITS.ord, kind: 'warn', sub: 'klient zapłacił, paczka bez listu',
    href: '#/zamowienia?' + qs({ status: paidIds.join(','), pay: 'paid', trk: 'without' }),
    tip: 'Ta sama reguła co widok „Opłacone do wysłania” w Zamówieniach: opłacone w całości ORAZ status z grup „Nowe i oczekujące” lub „W realizacji” ORAZ bez numeru przesyłki (cała historia).' });
  out.push({ id: 'dcSentNoTrk', label: 'Wysłane bez numeru', count: sum(G.sent, 'noTrk'), unit: UNITS.ord, kind: 'warn', sub: 'status „wysłane”, brak etykiety / numeru',
    href: G.sent.length ? '#/zamowienia?' + qs({ status: G.sent.join(','), trk: 'without' }) : '#/zamowienia',
    tip: 'Ta sama reguła co widok „Wysłane bez numeru przesyłki”: status z grupy „Wysłane”, a w zamówieniu nie ma numeru przesyłki — klient nie prześledzi paczki. Uzupełnij numer albo utwórz etykietę.' });
  const ni = d.noInvoice || {};
  out.push({ id: 'dcNoInv', label: 'Bez faktury', count: ni.all, unit: UNITS.ord, kind: 'warn', sub: 'w tym opłacone: ' + nf(ni.paid),
    href: '#/zamowienia/faktury?todo=1',
    tip: 'Klient wybrał dokument „faktura”, zamówienie sprawdzone w Selly i nadal bez faktury (ta sama lista co „Zamówienia bez faktury” w Fakturach). „W tym opłacone” — wpłacono całą kwotę. Niesprawdzone zamówienia uzupełnisz tam przyciskiem „Uzupełnij z Selly”.' });
  const w = d.warn || { total: 0, couriers: [] };
  const wq = c => '#/przesylki/' + encodeURIComponent(c.key) + '?' + qs({ status: (w.statusIds || []).join(','), from: w.from || '', scope: 'mapped', warn: 'only' });
  out.push({ id: 'dcWarn', label: 'Sprawdź przed nadaniem', count: w.total, unit: UNITS.ord, kind: 'warn',
    sub: w.couriers.length ? w.couriers.map(c => c.name + ' ' + c.n).join(' · ') + (w.other ? ' · bez przewoźnika ' + w.other : '') : (w.total ? 'bez przypisanego przewoźnika' : 'bez ostrzeżeń'),
    href: w.couriers.length ? wq(w.couriers[0]) : '#/przesylki',
    tip: 'Zamówienia w kolejce „Do nadania” (jak kafel pulpitu: ostatnie 60 dni, statusy otwarte bez nieopłaconych i SpeedMail, bez numeru przesyłki) z aktywnym ostrzeżeniem „Sprawdź przed nadaniem” (np. możliwy duplikat, brak telefonu). Kliknij, by otworzyć kolejkę przewoźnika z filtrem „Z ostrzeżeniami”.'
      + (w.capped ? ' Sprawdzono najstarsze ' + nf(w.checked) + ' zamówień kolejki.' : '') });
  const p = d.pay;  // brak pola = użytkownik bez prawa do sekcji „Wpłaty” — kafel pominięty
  if (p) out.push({ id: 'dcPay', label: 'Wpłaty z importu dziś', count: p.n, unit: UNITS.pay, kind: 'info', sub: p.n ? zl(p.gr) + ' · ' + nf(p.orders) + ' ' + form(p.orders, UNITS.ord) + (p.undone ? ' · cofnięte ' + nf(p.undone) : '') : 'dziś nic nie zaksięgowano',
    href: '#/wplaty',
    tip: 'Pozycje wyciągu zaksięgowane dziś przez „Import wpłat bankowych” (oznaczone jako opłacone), bez cofniętych; suma netto (wpływy − zwroty). Historię importów zobaczysz w Imporcie wpłat.' });
  return out;
}

/** Kafle kontroli numeracji faktur. */
export function numberTiles(n) {
  const list = (n.series || []).length;
  const period = qs({ from: n.from, to: n.to });
  const caveat = n.pending ? ' Uwaga: ' + nf(n.pending) + ' zamówień z okresu nie ma jeszcze sprawdzonych faktur w kopii — luka może znaczyć „jeszcze nie w kopii”.' : '';
  return [
    { id: 'dcGaps', label: 'Luki w numeracji', count: n.gapCount, unit: UNITS.num, kind: 'warn', sub: list ? 'w ' + list + ' ' + plural(list, 'serii', 'seriach', 'seriach') : 'brak faktur w okresie',
      href: '#/zamowienia/faktury?' + period,
      tip: 'Brakujące numery między najniższym a najwyższym numerem każdej serii (seria = ten sam prefiks i sufiks, np. „FV/…/12/2026”) w okresie — licząc też od ostatniego numeru serii sprzed okresu. Anulowane faktury zajmują numer, więc nie są luką.' + caveat },
    { id: 'dcDups', label: 'Duplikaty numerów', count: (n.dups || []).length, unit: UNITS.num, kind: 'warn', sub: 'ten sam numer w kilku fakturach', href: '#/zamowienia/faktury?' + period,
      tip: 'Numery faktur, które w kopii panelu występują w więcej niż jednej fakturze tej samej serii.' },
    { id: 'dcOrder', label: 'Daty nie po kolei', count: (n.order || []).length, unit: UNITS.num, kind: 'warn', sub: 'wyższy numer, wcześniejsza data', href: '#/zamowienia/faktury?' + period,
      tip: 'Faktury z wyższym numerem serii, a datą wystawienia wcześniejszą niż poprzedni numer — zwykle pomyłka w dacie albo ręcznie nadany numer.' },
  ];
}

/** Wiersze CSV podsumowania: same liczby i numery (bez nabywców i bez ID zamówień). */
export function csvRows(d, n, overrides) {
  const rows = [['Zamknięcie dnia', d ? d.today : ''], [], ['Licznik', 'Liczba', 'Szczegóły']];
  if (d) for (const t of dayTiles(d, overrides)) rows.push([t.label, Number(t.count) || 0, t.sub]);
  if (n) {
    rows.push([], ['Numeracja faktur', n.from, n.to], ['Seria', 'Faktur', 'Pierwszy numer', 'Ostatni numer', 'Brakujących numerów']);
    for (const s of n.series || []) rows.push([s.prefix + '…' + s.sufiks, s.count, s.first, s.last, s.gapN]);
    if ((n.series || []).some(s => s.gaps.length)) { rows.push([], ['Luka od', 'Luka do', 'Ile numerów']); for (const s of n.series) for (const g of s.gaps) rows.push([g.from, g.to, g.n]); }
    if ((n.dups || []).length) { rows.push([], ['Duplikat numeru', 'Ile faktur']); for (const x of n.dups) rows.push([x.number, x.n]); }
    if ((n.order || []).length) { rows.push([], ['Numer', 'Data', 'Poprzedni numer', 'Data poprzedniego']); for (const x of n.order) rows.push([x.number, x.date, x.prevNumber, x.prevDate]); }
    if (n.pending) rows.push([], ['Zamówienia z okresu bez sprawdzonych faktur w kopii', n.pending]);
  }
  return rows;
}
