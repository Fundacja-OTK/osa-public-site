





import { el, store } from './ui.js?v=hcbe944f0c1e4';
import { noteRow, restoreRow } from './shortcuts.js?v=h7d66b8be4ab6';
import { isTyping } from './shortcuts.js?v=h7d66b8be4ab6';

 
export const SPLIT_MQ = '(min-width: 1100px), (min-width: 1000px) and (orientation: landscape) and (pointer: coarse)';
const SKIP = 'input,a,button,select,textarea,label,summary,details,[contenteditable],.lv-bar';
const MOVE_KEYS = new Set(['ArrowDown', 'ArrowUp', 'j', 'k', 'J', 'K']);






export function splitView(o) {
  const mq = typeof matchMedia === 'function' ? matchMedia(SPLIT_MQ) : null;
  const S = { pref: !!store(o.key), shown: '', listing: false, timer: 0 };
  const wide = () => !!(mq && mq.matches);
  const active = () => S.pref && S.listing && wide();
  const onList = () => (location.hash.slice(1).split('?')[0] || '') === o.route;

  function selOf() { const q = location.hash.split('?')[1] || ''; return new URLSearchParams(q).get('sel') || ''; }
  function writeSel(id) {
    if (!onList()) return;
    const [path, q] = location.hash.slice(1).split('?');
    const u = new URLSearchParams(q || '');
    if (id) u.set('sel', id); else u.delete('sel');
    const s = u.toString(), h = '#' + path + (s ? '?' + s : '');
    if (h !== location.hash) history.replaceState(history.state, '', h);
    if (o.onUrl) o.onUrl(location.hash);
  }
  function placeholder() {
    o.detailBox.replaceChildren(el('div', { class: 'card split-empty', id: 'splitEmpty' },
      el('p', null, el('strong', null, 'Podgląd')),
      el('p', { class: 'muted' }, 'Kliknij wiersz listy albo przejdź po liście strzałkami ↑ ↓ — tutaj pojawi się ' + o.noun + '. Enter albo numer otwiera pełną kartę.')));
  }
  function paintBtn() {
    if (!o.btn) return;
    o.btn.textContent = S.pref ? 'Widok: lista + podgląd' : 'Widok: lista';
    o.btn.setAttribute('aria-pressed', S.pref ? 'true' : 'false');
    o.btn.title = (S.pref ? 'Teraz: lista i obok podgląd wybranej pozycji. Kliknij, aby wrócić do samej listy.' : 'Teraz: sama lista. Kliknij, aby obok listy pokazywać podgląd wybranej pozycji (kliknięcie wiersza albo ↑ ↓; Enter otwiera pełną kartę).')
      + ' Wybór jest zapamiętywany w tej przeglądarce; dostępne na szerokim ekranie i na tablecie poziomo.';
  }
  function layout() {
    const on = active();
    o.root.classList.toggle('split-on', on);
    o.listBox.classList.toggle('split-list', on);
    o.detailBox.classList.toggle('split-pane', on);
    if (on) { o.detailBox.hidden = false; o.detailBox.setAttribute('aria-label', 'Podgląd: ' + o.noun); o.detailBox.setAttribute('role', 'region'); o.detailBox.tabIndex = -1; }
    else { o.detailBox.removeAttribute('aria-label'); o.detailBox.removeAttribute('role'); o.detailBox.removeAttribute('tabindex'); }
    return on;
  }
 
  async function select(id, opts) {
    id = id == null ? '' : String(id);
    if (!active()) return false;
    if (id === S.shown && !(opts && opts.force)) { writeSel(id); return true; }
    if (S.shown && o.dirty && o.dirty() && !(await o.confirmLeave())) { if (S.shown) { noteRow(o.table, S.shown); restoreRow(o.table); } return false; }
    S.shown = id;
    writeSel(id);
    if (!id) { o.clear(); placeholder(); return true; }
    noteRow(o.table, id); restoreRow(o.table);
    o.detailBox.scrollTop = 0;
    o.render(id, o.detailBox);
    return true;
  }
 
  function sync() {
    if (!onList()) return;
    S.listing = true;
    paintBtn();
    if (!layout()) return;
    const want = selOf();
    if (want && want !== S.shown) select(want);
    else if (!want && S.shown) writeSel(S.shown);
    else if (!S.shown) { o.clear(); placeholder(); }
  }
 
  function leave() {
    S.listing = false;
    clearTimeout(S.timer);
    if (S.shown) o.clear();
    S.shown = '';
    layout();
  }
  function toggle() {
    S.pref = !S.pref;
    if (S.pref) store(o.key, 1); else { try { localStorage.removeItem(o.key); } catch (e) {  } }
    paintBtn();
    if (!S.pref) {
      if (S.shown) o.clear();
      S.shown = ''; writeSel('');
      layout();
      o.detailBox.hidden = true; o.detailBox.replaceChildren();
      return;
    }
    sync();
  }

  o.listBox.addEventListener('click', ev => {
    if (!active() || ev.button || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
    const t = ev.target;
    if (!t || !t.closest || t.closest(SKIP)) return;
    const tr = t.closest('#' + o.table + ' tbody tr[data-id]');
    if (!tr) return;
    if (window.getSelection && String(window.getSelection()).trim()) return;
    select(tr.dataset.id);
  });

  const onKey = ev => {
    if (!active() || !MOVE_KEYS.has(ev.key) || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || isTyping(ev.target)) return;
    clearTimeout(S.timer);
    S.timer = setTimeout(() => {
      const tr = document.querySelector('#' + o.table + ' tbody tr.kb-hl[data-id]');
      if (tr && tr.dataset.id !== S.shown) select(tr.dataset.id);
    }, 150);
  };
  document.addEventListener('keyup', onKey);
  if (mq) {
    const onMq = () => { if (!S.listing) return; if (layout()) sync(); else { if (S.shown) o.clear(); S.shown = ''; o.detailBox.hidden = true; } };
    if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);
  }
  paintBtn();
  return { active, sync, leave, toggle, select, shown: () => S.shown };
}
//osa:h397e11e5324b
