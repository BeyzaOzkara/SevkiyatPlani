import { isErpPosition, shipmentPieces } from './erp-position.mjs';

export function shippedQuantities(rows) {
  const shipped = new Map();
  const seen = new Set();
  for (const row of rows) {
    if (String(row.BulunduguYer ?? '').trim().toUpperCase().replaceAll('İ', 'I') !== 'SEVKIYAT'
      || !Number.isFinite(row.GirenAdet) || !Number.isFinite(row.Adet)
      || row.Adet < 0 || row.GirenAdet <= row.Adet || seen.has(row.Kimlik)) continue;
    if (row.Kimlik != null) seen.add(row.Kimlik);
    // The final station keeps the incoming piece count after stock has gone out.
    shipped.set(row.KartNo, (shipped.get(row.KartNo) || 0) + row.GirenAdet - row.Adet);
  }
  return shipped;
}

export function addOrderBalances(orders, shipped, positions) {
  const weighed = new Map();
  const seen = new Set();
  for (const row of positions) {
    if (!shipped.has(row.KartNo) || !isErpPosition(row) || !(row.Kg > 0) || seen.has(row.Kimlik)) continue;
    if (row.Kimlik != null) seen.add(row.Kimlik);
    const pieces = shipmentPieces(row);
    if (pieces === 0) continue;
    const total = weighed.get(row.KartNo) ?? { adet: 0, kg: 0 };
    total.adet += pieces;
    total.kg += Number(row.Kg);
    weighed.set(row.KartNo, total);
  }
  return orders.map(row => {
    const count = Number.isFinite(row.SiparisAdet) && row.SiparisAdet >= 0 ? row.SiparisAdet : null;
    const sent = shipped.get(row.KartNo) || 0;
    const KalanAdet = count == null ? null : Math.max(0, count - sent);
    let KalanKg = sent > 0 ? null : row.SiparisKg;
    if (KalanAdet === 0) KalanKg = 0;
    if (sent > 0 && KalanAdet > 0) {
      const stock = weighed.get(row.KartNo);
      const weighedAdet = Math.min(KalanAdet, stock?.adet ?? 0);
      const weighedKg = stock ? weighedAdet * stock.kg / stock.adet : 0;
      const unweighed = KalanAdet - weighedAdet;
      const unitKg = row.SiparisKg == null ? null : row.SiparisKg / count;
      if (unweighed === 0 || unitKg != null) KalanKg = weighedKg + unweighed * (unitKg ?? 0);
    }
    return { ...row, KalanAdet, KalanKg };
  });
}
