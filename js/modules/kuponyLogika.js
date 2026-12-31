
const pad = n => String(n).padStart(2, '0');
 
export function yesterdayLike(sample, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (/^\d{4}-\d{2}-\d{2}/.test(sample)) return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  if (/^\d{2}\.\d{2}\.\d{4}/.test(sample)) return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear();
  return null;
}
 
const isoDay = v => { const s = String(v || '').trim(); let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return m[1] + '-' + m[2] + '-' + m[3]; m = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(s); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
 
export function endedBefore(kuponDo, now = new Date()) {
  const d = isoDay(kuponDo);
  return !!d && d < now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
}


const NOT_LIMIT = /^(kupon_id_new|kupon_prefiks|search_.*|sp|\?)$/;
const NAMES = {
  zastosowanie: 'Na które produkty działa', 'kategorie[]': 'Kategorie', 'producenci[]': 'Producenci', tag_id: 'Tag', 'ograniczenia[]': 'Nie działa na',
  rabat_bez_sumowania: 'Bez sumowania rabatów', wyklucz_grupy_rabatowe: 'Nie działa w grupach rabatowych', 'wyklucz_grupy_poziomy[]': 'Wykluczone poziomy cen klientów',
  wyklucz_ceny_hurtowe: 'Nie działa przy cenach hurtowych', 'sklepy_blokowane[]': 'Zablokowane sklepy', najdrozszy: 'Rabaty od najdroższego produktu',
};
 
const LISTED = /\[=\w{1,20}\]$/;
const nameOf = f => NAMES[f.name] || (/\S/.test(f.label || '') && f.label !== f.name ? f.label : 'Pole Selly „' + f.name + '” (Selly go nie podpisuje)');
const textOr = (t, v) => { const s = String(t || '').trim(); return s && s !== '-' ? s : String(v || '').trim(); };






export function couponLimits(d, skip = []) {
  const no = new Set(skip), items = new Map(), fields = (d && d.fields) || [];
  const add = (key, label, v) => { const x = items.get(key) || { key, label, values: [] }; if (!x.values.includes(v)) x.values.push(v); items.set(key, x); };
  for (const f0 of fields) {
    const f = LISTED.test(f0.name) ? { ...f0, name: f0.name.replace(LISTED, '[]') } : f0;
    if (no.has(f.name) || NOT_LIMIT.test(f.name)) continue;
    const steps = /^najdrozszy\[(\d+)\]$/.exec(f.name);
    if (steps) { const v = String(f.value || '').trim(); if (v && !/^0+([.,]0+)?$/.test(v)) add('najdrozszy', NAMES.najdrozszy, steps[1] + '. produkt: ' + v); continue; }
    if (f.type === 'checkbox') {
      if (!(f.checked != null ? f.checked : f.value !== '')) continue;
      add(f.name, nameOf(f), /\[\]$/.test(f.name) ? textOr(f.label === f.name ? '' : f.label, f.onValue).replace(/^nie obowiązuje na /i, '') : 'tak');
    } else if (f.type === 'radio') {
      const o = (f.options || []).find(x => x.selected); if (!o) continue;
      const t = String(o.text || '').trim();
      if (t === '-' || (/^(|0)$/.test(o.value) && (!t || t === o.value))) continue;
      add(f.name, nameOf(f), textOr(t, o.value));
    } else if (f.type === 'select') {
      for (const o of (f.options || [])) if (o.selected && !/^(|0|-1)$/.test(o.value)) add(f.name, nameOf(f), textOr(o.text, o.value));
    } else if (f.type === 'secret') { if (f.value === 'ustawione') add(f.name, nameOf(f), 'ustawione'); }
    else if (String(f.value || '').trim()) add(f.name, nameOf(f), String(f.value).trim().slice(0, 200));
  }
  return { known: fields.some(f => f.name === 'zastosowanie' || /^ograniczenia\[/.test(f.name)), items: [...items.values()],
    tables: ((d && d.tables) || []).filter(t => t.rows && t.rows.length).map(t => t.rows.length) };
}

export const DATES = ['kupon_do', 'kupon_od'];




export function copyPlan({ src, form, vals, fields, sample = '', now = new Date() }) {
  const has = new Set((form.fields || []).filter(f => f.editable).map(f => f.name)), values = {}, lost = [];
  for (const n of fields) {
    const s = (src.fields || []).find(f => f.name === n); if (!s) continue;
    if (n in vals && has.has(n)) values[n] = vals[n]; else lost.push(s);
  }
  const l = couponLimits(src, fields.concat(DATES)), miss = couponLimits({ fields: lost }).items;
  const full = { kupon_od: values.kupon_od || '', kupon_do: values.kupon_do || '' };
  const hint = [full.kupon_do, full.kupon_od, (/\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4}/.exec(sample) || [''])[0]].find(x => yesterdayLike(x, now)) || '';
  const off = has.has('kupon_do') ? yesterdayLike(hint, now) : null;
  if (off) { values.kupon_do = off; if (full.kupon_od && !(isoDay(full.kupon_od) && isoDay(full.kupon_od) <= isoDay(off))) values.kupon_od = ''; }
  return { values, full, off, missing: l.items.concat(miss), known: l.known, tables: l.tables };
}
//osa:h673472460855
