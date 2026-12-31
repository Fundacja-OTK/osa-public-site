


export function photoSrc(raw, shopBase) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || /^(javascript|data|blob):/i.test(s)) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('//')) return 'https:' + s;
  const base = String(shopBase || '').replace(/\/adm\/?$/, '').replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) return null;
  return base + '/' + s.replace(/^\/+/, '');
}
//osa:hb7be8b346402
