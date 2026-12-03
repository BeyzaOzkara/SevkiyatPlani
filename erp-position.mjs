export function isErpPosition(row) {
  const quantity = Number(row.Adet);
  const active = row.KartAktif === 1 || row.KartAktif === '1';
  const depot = String(row.BulunduguYer ?? '').trim().toUpperCase() === 'DEPO';
  return Number.isFinite(quantity) && quantity >= 1 && (active || depot);
}

const station = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase().trim();
const cutStations = new Set(['KESIM', 'ACILI KESIM']);

export function shipmentPieces(row) {
  const quantity = Number(row.Adet);
  if (!Number.isFinite(quantity) || quantity <= 0) return 0;
  const plannedLength = Number(row.PlanlananMm);
  const orderLength = Number(row.Siparismm);
  if (!Number.isFinite(plannedLength) || plannedLength <= 0 || !Number.isFinite(orderLength) || orderLength <= 0) return quantity;

  const location = station(row.BulunduguYer);
  const route = String(row.Rota ?? '').split('+').map(station).filter(Boolean);
  const cut = route.findIndex(step => cutStations.has(step));
  const current = route.lastIndexOf(location);
  // The stock at the cutting station still consists of uncut profiles.
  const pendingCut = location === 'TESTERE' || (current >= 0 && cut >= 0 && current <= cut);
  return pendingCut ? quantity * Math.floor(plannedLength / orderLength) : quantity;
}
