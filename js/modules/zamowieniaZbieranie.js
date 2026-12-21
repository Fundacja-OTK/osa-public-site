// Zbieranie na telefonie (#/zamowienia/kompletacja?ids=…&view=zbieranie): pozycje wg lokalizacji, duże pola odhaczania.
// Stan odhaczeń: tylko w tej przeglądarce (localStorage), wyłącznie klucze pozycji (ID produktu + cechy wariantu) — bez adresów i nazw
// klientów; kasowany po „Zakończ zbieranie”. Zero zapytań do serwera (dane przyszły z kopii D1 w zamowieniaKompletacja.js).
import { el, plural } from '../core/ui.js?v=704a4eae';

const KEY = 'osa.pick.';
const store = {
  read(k) { try { const a = JSON.parse(localStorage.getItem(KEY + k) || '[]'); return new Set(Array.isArray(a) ? a.filter(x => typeof x === 'string').slice(0, 2000) : []); } catch (e) { return new Set(); } },
  write(k, set) { try { if (set.size) localStorage.setItem(KEY + k, JSON.stringify([...set])); else localStorage.removeItem(KEY + k); } catch (e) { /* tryb prywatny — bez zapamiętania */ } },
  clear(k) { try { localStorage.removeItem(KEY + k); } catch (e) { /* j.w. */ } },
};

/** rows = wynik aggregate() (z polem key), ids = ID zamówień (do kluczy stanu i linków). */
export function buildPicking(rows, ids, back) {
  const sk = ids.join(',');
  const done = store.read(sk);
  let onlyMissing = false;
  const list = el('div', { class: 'pz-list', id: 'pzList' });
  const count = el('div', { class: 'pz-count', id: 'pzCount', role: 'status' });
  const fin = el('div', { class: 'card pz-fin', id: 'pzFin', hidden: true });
  const bar = el('progress', { class: 'pz-bar', max: String(rows.length), value: '0', 'aria-label': 'Postęp zbierania' });
  const filter = el('input', { type: 'checkbox', id: 'pzMissing', onchange: e => { onlyMissing = e.target.checked; paint(); } });

  function paint() {
    const n = rows.filter(r => done.has(r.key)).length;
    count.textContent = 'zebrano ' + n + ' z ' + rows.length;
    bar.value = n;
    fin.hidden = n < rows.length || !rows.length;
    let lastLoc = null;
    const nodes = [];
    for (const r of rows) {
      const ok = done.has(r.key);
      if (onlyMissing && ok) continue;
      if (r.location !== lastLoc) { lastLoc = r.location; nodes.push(el('h3', { class: 'pz-loc' }, r.location || 'bez lokalizacji')); }
      nodes.push(el('label', { class: 'pz-row' + (ok ? ' done' : ''), 'data-key': r.key },
        el('input', { type: 'checkbox', checked: ok, 'aria-label': 'Zebrano: ' + r.name, onchange: e => { if (e.target.checked) done.add(r.key); else done.delete(r.key); store.write(sk, done); paint(); } }),
        el('span', { class: 'pz-main' }, el('strong', null, r.name), r.code ? el('span', { class: 'muted' }, ' · ' + r.code) : null),
        el('span', { class: 'pz-qty', title: 'Sztuk do zebrania (w ' + r.orders + ' ' + plural(r.orders, 'zamówieniu', 'zamówieniach', 'zamówieniach') + ')' }, '× ' + r.qty)));
    }
    if (!nodes.length) nodes.push(el('p', { class: 'muted' }, rows.length ? 'Wszystko zebrane.' : 'Brak pozycji do zebrania.'));
    list.replaceChildren(...nodes);
  }

  fin.append(
    el('p', null, el('strong', null, 'Wszystko zebrane.'), ' Co dalej z tymi zamówieniami:'),
    el('div', { class: 'pz-next' },
      el('a', { href: '#/przesylki', class: 'btn-secondary', id: 'pzShip', title: 'Kolejka „Do nadania” — tam utworzysz listy przewozowe' }, 'Do nadania'),
      el('a', { href: '#/zamowienia', class: 'btn-secondary', id: 'pzStatus', title: 'Lista zamówień — zaznacz te, które zebrałeś, i użyj „Zmień status”' }, 'Zmień status')),
    el('button', { type: 'button', class: 'primary', id: 'pzFinish', title: 'Kasuje zapamiętane odhaczenia w tej przeglądarce', onclick: () => { store.clear(sk); done.clear(); paint(); } }, 'Zakończ zbieranie'));

  paint();
  return el('div', { class: 'pz-root', id: 'pzRoot' },
    el('div', { class: 'card pz-head' }, back,
      el('a', { href: '#/zamowienia/kompletacja?ids=' + sk, class: 'btn-quiet', id: 'pzPrintView', title: 'Wróć do listy do druku' }, 'Lista do druku'),
      count, bar,
      el('label', { class: 'pz-only', title: 'Chowa pozycje, które już odhaczyłeś' }, filter, ' Pokaż tylko brakujące')),
    el('div', { class: 'card' }, list), fin);
}
