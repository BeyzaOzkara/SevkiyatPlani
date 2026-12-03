import { ShipmentData as D } from './data.mjs';

export async function api(path, options = {}) {
  const url = import.meta.env.BASE_URL + path.replace(/^\//, '');
  const response = await fetch(url, { ...options, headers: { Accept: 'application/json', ...options.headers } });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) throw new Error(payload?.error || 'Canlı veri bağlantısı kullanılamıyor.');
  return payload;
}

export async function loadFillCandidates({ company, orders }) {
  const route = orders.length ? '/data/warehouse' : '/data/open-orders';
  const { data } = await api(`${route}?${new URLSearchParams({ company })}`);
  return D.indexRows(data);
}

export async function loadPositions(cards) {
  const unique = [...new Set(cards)];
  const requests = [];
  for (let start = 0; start < unique.length; start += 100) {
    requests.push(api('/data/positions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cards: unique.slice(start, start + 100) }),
    }));
  }
  const results = await Promise.all(requests);
  const rows = results.flatMap(result => result.data);
  const legacyCards = new Map();
  for (const row of rows) {
    if ((!Object.hasOwn(row, 'ProfilNo') || !Object.hasOwn(row, 'SiparisAdet') || !Object.hasOwn(row, 'SiparisDurum')) && row.KartNo != null && row.FirmaAdi) {
      legacyCards.set(String(row.KartNo), row.FirmaAdi);
    }
  }
  if (!legacyCards.size) return D.indexRows(rows);

  const metadata = new Map();
  await Promise.allSettled([...legacyCards].map(async ([card, company]) => {
    const { data } = await api(`/data/orders?${new URLSearchParams({ company, q: card })}`);
    const match = data.find(option => option.kartNo === card);
    if (match) metadata.set(card, match);
  }));
  return D.indexRows(rows.map(row => {
    const card = metadata.get(String(row.KartNo));
    if (!card) return row;
    return { ...row, ProfilNo: card.profilNo, YuzeyOzelligi: card.yuzeyOzelligi, Siparismm: card.siparismm ?? row.Siparismm,
      SiparisKg: card.siparisKg ?? row.SiparisKg, SiparisAdet: card.siparisAdet ?? row.SiparisAdet, SiparisDurum: card.siparisDurum ?? row.SiparisDurum };
  }));
}
