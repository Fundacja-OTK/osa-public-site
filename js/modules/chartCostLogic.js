







export function costInfo(c) {
  if (!c || !(Number(c.goods) > 0)) return { state: 'none' };
  const goods = Number(c.goods), covered = Math.min(Number(c.covered) || 0, goods), gross = Number(c.gross) || 0, net = Number(c.net) || 0, missQty = Number(c.missQty) || 0;
  const missValue = Math.max(0, goods - covered), missShare = goods ? missValue / goods : 0;
  if (!(covered > 0)) return { state: 'unknown', goods, missQty, missValue, missShare: 1 };
  const margin = covered - gross;
  return { state: missValue > 0.005 || missQty > 0 ? 'partial' : 'full', goods, covered, gross, net, margin, marginPct: margin / covered * 100, missQty, missValue, missShare };
}

 
export const costValue = c => { const i = costInfo(c); return i.state === 'full' || i.state === 'partial' ? i.gross : 0; };
//osa:h6978a13dbb0b
