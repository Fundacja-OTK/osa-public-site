// Centrum weryfikacji — logika bez DOM: „Otwórz raz, żeby włączyć” i kilka następnych kroków dla administratora. Testy: tests/unit/weryfikacjaKroki.test.js.

const RANK = { wysokie: 3, 'średnie': 2, niskie: 1 };
export const MAX_STEPS = 3;
export const LEARN_STATE = { wait: ['czeka', 'warn'], paused: ['wstrzymany', 'bad'], on: ['włączony', 'ok'] };
const ORDER = { paused: 0, wait: 1, on: 2 };

/** Kolejność listy: wstrzymane, czekające, włączone; w grupie alfabetycznie. */
export const sortLearn = rows => (rows || []).slice().sort((a, b) => (ORDER[a.state] - ORDER[b.state]) || a.title.localeCompare(b.title, 'pl'));

/** Co ma zrobić człowiek — jedno zdanie bez żargonu. */
export function learnHint(r) {
  if (r.state === 'on') return 'Nic nie trzeba robić.';
  if (r.state === 'paused') return r.why === 'changed'
    ? 'Selly zmieniło ten formularz. Na razie zapisuj w Selly.'
    : 'Formularz w Selly wygląda inaczej, niż oczekuje panel. Zapisuj w Selly.';
  if (r.screen === 'dostawa') return 'Otwórz jedną formę dostawy, potem „Koszty i warunki”.';
  if (r.screen === 'aktualnosci') return 'Otwórz edycję jednej aktualności.';
  return 'Otwórz ten ekran.';
}

/**
 * Następne kroki (najwyżej MAX_STEPS), od najpilniejszego. d = odpowiedź verify:list.
 * Krok: { id, text, href? (link), open? (id zwijanej sekcji na tym ekranie) }.
 */
export function nextSteps(d) {
  const items = (d && d.items) || [], learn = sortLearn(d && d.learn), t = (d && d.test) || {}, out = [];
  const byRisk = (a, b) => (b.season ? 1 : 0) - (a.season ? 1 : 0) || RANK[b.risk] - RANK[a.risk];
  const card = it => '#/weryfikacja/' + it.id;
  const more = n => (n > 1 ? ' (i jeszcze ' + (n - 1) + ')' : '');

  const bad = items.filter(x => x.status === 'bad').sort(byRisk);
  if (bad.length) out.push({ id: 'bad', text: 'Nie działa jak trzeba: „' + bad[0].title + '”' + more(bad.length) + '. Na razie rób to w Selly i zgłoś.', href: card(bad[0]) });
  const paused = learn.filter(x => x.state === 'paused');
  if (paused.length) out.push({ id: 'paused', text: 'Zapis wstrzymany: „' + paused[0].title + '”' + more(paused.length) + '. Na razie rób to w Selly.', open: 'verLearn' });
  const probes = ((d && d.auto && d.auto.checks) || []).filter(x => !x.ok);
  if (probes.length) out.push({ id: 'probe', text: 'Codzienna kontrola znalazła niezgodność: ' + probes[0].title + more(probes.length) + '.', open: 'verAutoDaily' });
  const wait = learn.filter(x => x.state === 'wait');
  if (wait.length) out.push({ id: 'open', text: 'Otwórz raz ekran „' + wait[0].title + '”, żeby włączyć na nim zapis' + more(wait.length) + '.', href: wait[0].href, open: 'verLearn' });

  const todo = items.filter(x => x.status === 'todo').sort(byRisk);
  const auto = todo.filter(x => x.auto);
  const missing = [!t.clientId && 'klienta', !t.orderId && 'zamówienie', !t.couponId && 'kupon'].filter(Boolean);
  if (auto.length && missing.length) out.push({ id: 'records', text: 'Wskaż rekordy testowe: ' + missing.join(', ') + '.', open: 'verRecs' });
  if (auto.length) out.push({ id: 'auto', text: 'Sprawdź jednym kliknięciem: „' + auto[0].title + '”' + more(auto.length) + '.', href: card(auto[0]) });
  const manual = todo.filter(x => !x.auto);
  if (manual.length) out.push({ id: 'manual', text: 'Sprawdź ręcznie: „' + manual[0].title + '”' + more(manual.length) + '.', href: card(manual[0]) });
  return out.slice(0, MAX_STEPS);
}
