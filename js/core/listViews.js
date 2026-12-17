// „Widoki ▾” wspólnej listy (opcja `views` w core/listView.js): gotowe widoki ekranu + własne zapisane w tej przeglądarce
// (localStorage; bez backendu). Widok = parametry adresu listy; wybór to przejście na `#/trasa?…`. Logika bez DOM: listLogic.js.
import { el, flash, menuButton, field } from './ui.js?v=91ba067e';
import { go } from './router.js?v=91ba067e';
import * as LL from './listLogic.js?v=91ba067e';

/**
 * o: { id (prefiks id: <id>Views, <id>ViewDlg, <id>ViewName, <id>ViewSave, <id>ViewAdd), route, storeKey, presets: [[nazwa, qs | () => qs, opis]],
 *      dropQ (nie zapamiętuj i nie porównuj wyszukiwanej frazy — listy z danymi osób), hrefOf() → adres listy z bieżącym stanem, example? }
 * → [przycisk, węzeł okna zapisu]
 */
export function listViewsMenu(o) {
  const p = o.id, drop = !!o.dropQ;
  const read = () => { try { return LL.parseViews(localStorage.getItem(o.storeKey), drop); } catch (e) { return []; } };
  const write = list => { try { localStorage.setItem(o.storeKey, JSON.stringify(list.slice(0, LL.VIEWS_MAX))); return true; } catch (e) { flash('', 'Nie udało się zapamiętać widoku — przeglądarka blokuje pamięć strony'); return false; } };
  const curQs = () => LL.qsOfHref(o.hrefOf(), drop);
  const open = qs => go(o.route + (qs ? '?' + qs : ''));
  const qsOf = q => (typeof q === 'function' ? q() : q);
  const host = el('span', { id: p + 'ViewDlg' });
  function saveDialog() {
    const qs = curQs();
    if (!qs) { flash('', 'Najpierw ustaw filtry albo sortowanie — wtedy będzie co zapamiętać'); return; }
    const nm = el('input', { type: 'text', id: p + 'ViewName', maxlength: String(LL.VIEW_NAME_MAX), 'aria-label': 'Nazwa widoku', placeholder: o.example || 'np. Mój widok' });
    const close = () => host.replaceChildren();
    const ok = () => {
      const name = nm.value.trim();
      if (!name) { nm.focus(); return; }
      if (write(LL.upsertView(read(), name, qs))) { close(); flash('', 'Zapamiętano widok „' + name.slice(0, LL.VIEW_NAME_MAX) + '” — znajdziesz go w „Widoki ▾”'); }
    };
    host.replaceChildren(el('div', { class: 'card ord-dialog', role: 'dialog', 'aria-label': 'Zapisz widok' }, el('h3', null, 'Zapisać bieżący widok?'),
      el('p', { class: 'muted small' }, (drop ? 'Zapamiętamy filtry i sortowanie (wyszukiwanej frazy nie zapisujemy — mogą w niej być dane osób). ' : 'Zapamiętamy wyszukiwanie, filtry i sortowanie. ') + 'Widok zostaje w tej przeglądarce (na tym urządzeniu).'),
      field('Nazwa widoku', nm), el('div', { class: 'ord-actions' }, el('button', { type: 'button', class: 'secondary', onclick: close }, 'Anuluj'),
        el('button', { type: 'button', class: 'primary', id: p + 'ViewSave', onclick: ok }, 'Zapisz widok'))));
    nm.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); ok(); } });
    nm.focus();
  }
  const btn = menuButton({ id: p + 'Views', label: 'Widoki', cls: 'secondary', title: 'Gotowe i własne widoki listy: zapamiętane filtry i sortowanie' + (drop ? '' : ' oraz wyszukiwanie'), items: () => {
    const mine = read(), cur = LL.normQs(curQs(), drop);
    return [
      ...(mine.length ? [{ heading: 'Moje widoki' }, ...mine.map(v => ({ label: v.name, active: LL.normQs(v.qs, drop) === cur, title: 'Otwiera zapamiętany widok', run: () => open(v.qs) }))] : []),
      { heading: 'Gotowe widoki' },
      ...o.presets.map(([label, q, tip]) => ({ label, title: tip, active: LL.normQs(qsOf(q), drop) === cur, run: () => open(qsOf(q)) })),
      { heading: 'Zarządzanie' },
      { label: 'Zapisz bieżący widok…', id: p + 'ViewAdd', title: 'Zapamiętuje bieżące filtry i sortowanie pod własną nazwą', run: saveDialog },
      ...mine.map(v => ({ label: 'Usuń widok „' + v.name + '”', title: 'Usuwa zapamiętany widok z tej przeglądarki', run: () => { if (write(read().filter(x => x.name !== v.name))) flash('', 'Usunięto widok „' + v.name + '”'); } })),
    ];
  } });
  return [btn, host];
}
