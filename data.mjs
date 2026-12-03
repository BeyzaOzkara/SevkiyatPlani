'use strict';

import { isErpPosition, shipmentPieces } from './erp-position.mjs';

export const ShipmentData = (() => {
  const positions = 'TESTERE+TERMIK+TERMIK.KALITE+YIRTMA+SATINAJ+POLİSAJ+KUMLAMA+ELK.URETIM+ELK.KALITE+BOYAHANE+KESİM+AÇILI KESİM+CNC İŞLEM+MATKAP+EKSANTRİK İŞLEM+PUNCH+ÇAPAK ALMA+FİTİL TAKMA+BARIYER+FOLYO+SHRINK+PAKETLEME+KASALAMA+BITIS+DEPO+SEVKIYAT'.split('+');
  const statuses = { planned: 'Planlandı', ready: 'Sevke hazır', shipped: 'Sevk edildi', cancelled: 'İptal edildi' };
  const dateOptions = { timeZone: 'UTC' };
  const dayNames = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
  const monthFormat = new Intl.DateTimeFormat('tr-TR', { ...dateOptions, month: 'long', year: 'numeric' });
  const fullDateFormat = new Intl.DateTimeFormat('tr-TR', { ...dateOptions, day: 'numeric', month: 'long', year: 'numeric' });
  const dayMonthFormat = new Intl.DateTimeFormat('tr-TR', { ...dateOptions, day: 'numeric', month: 'long' });
  const shortDateFormat = new Intl.DateTimeFormat('tr-TR', { ...dateOptions, day: 'numeric', month: 'short' });
  const fmt = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });
  const format = value => fmt.format(value);
  const isoDate = date => date.toISOString().slice(0, 10);
  const asDate = iso => new Date(`${iso}T12:00:00Z`);
  const addDays = (date, days) => {
    const result = asDate(date);
    result.setUTCDate(result.getUTCDate() + days);
    return isoDate(result);
  };
  const monday = date => addDays(date, -((asDate(date).getUTCDay() + 6) % 7));
  const monthStart = date => `${date.slice(0, 7)}-01`;
  const addMonths = (date, months) => {
    const result = asDate(monthStart(date));
    result.setUTCMonth(result.getUTCMonth() + months);
    return isoDate(result);
  };
  const monthLabel = date => monthFormat.format(asDate(date));
  const dateLabel = (date, full = true) => (full ? fullDateFormat : shortDateFormat).format(asDate(date));

  function weekLabel(start, end) {
    if (monthStart(start) === monthStart(end)) return `${Number(start.slice(-2))}–${dateLabel(end)}`;
    const first = start.slice(0, 4) === end.slice(0, 4) ? dayMonthFormat.format(asDate(start)) : dateLabel(start);
    return `${first} – ${dateLabel(end)}`;
  }

  function today() {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts();
    const part = type => parts.find(item => item.type === type).value;
    return `${part('year')}-${part('month')}-${part('day')}`;
  }

  function period(anchor, view) {
    const weekly = view === 'week';
    const start = weekly ? monday(anchor) : monthStart(anchor);
    const end = weekly ? addDays(start, 6) : addDays(addMonths(anchor, 1), -1);
    const days = [];
    const last = weekly ? end : addDays(monday(end), 6);
    for (let date = monday(start); date <= last; date = addDays(date, 1)) days.push(date);
    return { start, end, days };
  }

  function parseQuantity(value) {
    const source = String(value).trim().replace(/\s/g, '');
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,3})?$/.test(source)) return NaN;
    const number = Number(source.replaceAll('.', '').replace(',', '.'));
    return number > 0 && number <= 1e9 ? number : NaN;
  }

  const targetLabel = plan => plan.targetMin === plan.targetMax
    ? `${format(plan.targetMin)} kg`
    : `${format(plan.targetMin)}–${format(plan.targetMax)} kg`;
  const normalize = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').replaceAll('ı', 'i').toUpperCase().trim().replace(/\s+/g, ' ');
  const positionIndices = new Map(positions.map((position, index) => [normalize(position), index]));
  const positionName = position => positions[positionIndices.get(normalize(position))] || position;
  const positionColors = [
    '#c6313b', '#ce4439', '#d65436', '#df6532', '#e67831', '#eb8a2d', '#ee9a28',
    '#eba923', '#e9b920', '#dbc120', '#cac31f', '#b9c024', '#a6bd27', '#94ba2c',
    '#81b635', '#6fb23f', '#62ad46', '#54a94d', '#48a352', '#3c9d55', '#329655',
    '#299054', '#228850', '#1c814b', '#177847', '#137044',
  ];

  function swatch(color) {
    const [r, g, b] = color.slice(1).match(/../g).map(hex => {
      const channel = parseInt(hex, 16) / 255;
      return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
    });
    const luminance = .2126 * r + .7152 * g + .0722 * b;
    return { color, ink: luminance > .179 ? '#000' : '#fff' };
  }

  const positionSwatches = positionColors.map(swatch);
  const unknownPosition = swatch('#687991');
  const positionSwatch = rank => positionSwatches[rank] || unknownPosition;

  function positionKg(row) {
    const numeric = Number(row.Kg);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
  }

  const positiveNumber = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;
  const orderTotal = value => value != null && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;

  function cardInfo(rows, saved = {}) {
    const details = { profilNo: null, yuzeyOzelligi: null, siparismm: null, siparisKg: null, siparisAdet: null,
      kalanKg: null, kalanAdet: null, siparisDurum: null, kartTuru: null };
    for (const row of rows) {
      details.profilNo ??= String(row.ProfilNo ?? '').trim() || null;
      details.yuzeyOzelligi ??= String(row.YuzeyOzelligi ?? '').trim() || null;
      details.siparismm ??= positiveNumber(row.Siparismm);
      details.siparisKg ??= orderTotal(row.SiparisKg);
      details.siparisAdet ??= orderTotal(row.SiparisAdet);
      details.kalanKg ??= orderTotal(row.KalanKg);
      details.kalanAdet ??= orderTotal(row.KalanAdet);
      const status = String(row.SiparisDurum ?? '').trim();
      const type = String(row.KartTuru ?? '').trim();
      if (normalize(status) === 'KAPALI') details.siparisDurum = status;
      else details.siparisDurum ??= status || null;
      if (normalize(type) === 'DENEME') details.kartTuru = type;
      else details.kartTuru ??= type || null;
    }
    for (const key of Object.keys(details)) details[key] ??= saved[key] ?? null;
    return details;
  }

  const isClosedOrder = card => normalize(card?.siparisDurum) === 'KAPALI';
  const hasNoRemaining = card => card?.kalanAdet === 0 || (card?.kalanAdet == null && card?.kalanKg === 0);
  const hasPartialShipment = card => card?.kalanAdet != null && card.siparisAdet != null && card.kalanAdet < card.siparisAdet;
  function orderStatusClass(card) {
    const status = normalize(card?.siparisDurum);
    if (status === 'BLOKE') return ' blocked-card';
    if (status === 'ACIK') return ' open-card';
    return '';
  }
  const allowsAutomaticSelection = card => !!normalize(card.kartTuru) && normalize(card.kartTuru) !== 'DENEME' && !isClosedOrder(card);

  function orderQuantity(card, unit, useRemaining = true) {
    const total = unit === 'adet' ? card?.siparisAdet : card?.siparisKg;
    const balance = unit === 'adet' ? card?.kalanAdet : card?.kalanKg;
    const amount = positiveNumber(useRemaining ? balance ?? (hasPartialShipment(card) ? null : total) : total);
    return unit === 'adet' && !Number.isInteger(amount) ? null : amount;
  }

  function toPlannedKg(amount, unit, card, useRemaining = true) {
    if (unit === 'kg') return amount;
    const kg = orderQuantity(card, 'kg', useRemaining);
    const adet = orderQuantity(card, 'adet', useRemaining);
    return kg && adet ? amount * kg / adet : null;
  }

  const epsilon = 1e-7;
  const closeToShipment = (a, b) => a.stepsLeft - b.stepsLeft || b.positionRank - a.positionRank;

  function toPosition(row, order) {
    const location = String(row.BulunduguYer ?? '').trim() || 'Pozisyon belirtilmemiş';
    const key = normalize(location);
    const route = String(row.Rota ?? '').split('+').map(normalize).filter(Boolean);
    const step = route.lastIndexOf(key);
    const pieces = shipmentPieces(row);
    const kg = pieces > 0 ? positionKg(row) : 0;
    const capacity = order.unit === 'kg' ? kg : pieces;
    return {
      label: positionName(location),
      stepsLeft: step < 0 ? Infinity : route.length - step - 1,
      positionRank: positionIndices.get(key) ?? -1,
      capacity, taken: 0,
      kgPerUnit: order.unit === 'kg' ? 1 : capacity > 0 ? kg / capacity : 0,
    };
  }

  function summarizeOrder(order) {
    const grouped = new Map();
    let picked = 0;
    let pickedKg = 0;
    let ready = 0;
    let readyKg = 0;
    for (const position of order.positions) {
      if (position.taken <= epsilon) continue;
      const complete = position.stepsLeft === 0;
      const key = `${position.label}/${complete}`;
      if (!grouped.has(key)) grouped.set(key, { ...position, complete, amount: 0 });
      grouped.get(key).amount += position.taken;
      picked += position.taken;
      pickedKg += position.taken * position.kgPerUnit;
      if (complete) {
        ready += position.taken;
        readyKg += position.taken * position.kgPerUnit;
      }
    }
    return {
      ...order.details, card: order.card, picked, pickedKg, ready, readyKg,
      missing: Math.max(0, order.details.quantity - picked),
      supplemental: Math.max(0, picked - order.details.quantity),
      segments: [...grouped.values()].sort((a, b) => closeToShipment(b, a)),
    };
  }

  const warehouseStations = new Set(['DEPO', 'SEVKIYAT']);
  const warehouseStationOrder = (a, b) => b.positionRank - a.positionRank || closeToShipment(a, b);

  function orderDueDate(rows) {
    let earliest = null;
    for (const row of rows) {
      const date = String(row.SonTermin ?? '').slice(0, 10);
      // The warehouse view uses this date for an unset deadline.
      if (date === '1899-12-30' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(asDate(date).getTime())) continue;
      if (earliest == null || date < earliest) earliest = date;
    }
    return earliest;
  }

  function compareDue(a, b) {
    return (a.sonTermin ?? '9999-12-31').localeCompare(b.sonTermin ?? '9999-12-31');
  }

  function assignPositions(positions, amount) {
    let remaining = amount;
    for (const position of positions) {
      if (remaining <= epsilon) break;
      position.taken = Math.min(remaining, position.capacity);
      remaining -= position.taken;
    }
    return amount - remaining;
  }

  function limitPositions(positions, limit) {
    let remaining = limit;
    for (const position of positions) {
      position.capacity = Math.min(position.capacity, remaining);
      remaining -= position.capacity;
    }
  }

  function allocateOpenOrders(plan, inventory) {
    let remaining = plan.targetMax;
    if (!inventory) return { orders: [], remaining, issue: 'unavailable' };
    const company = normalize(plan.company);
    const candidates = [];
    for (const [kartNo, records] of inventory) {
      const rows = records.filter(row => normalize(row.FirmaAdi) === company);
      const stock = rows.filter(isErpPosition);
      if (!stock.length) continue;
      const card = cardInfo(rows);
      if (!allowsAutomaticSelection(card) || hasNoRemaining(card)) continue;
      const quantity = orderQuantity(card, 'kg');
      if (quantity == null) continue;
      const details = { kartNo, unit: 'kg', mode: 'Tam', quantity, fromWarehouse: true, wholeOrder: true, sonTermin: orderDueDate(stock) };
      candidates.push({ details, card, rows: stock });
    }
    candidates.sort((a, b) => compareDue(a.details, b.details)
      || a.details.kartNo.localeCompare(b.details.kartNo, 'tr', { numeric: true }));

    const orders = [];
    for (const { details, card, rows } of candidates) {
      if (remaining <= epsilon) break;
      if (details.quantity > remaining + epsilon) continue;
      const positions = rows.map(row => toPosition(row, details)).filter(position => position.capacity > 0).sort(closeToShipment);
      assignPositions(positions, details.quantity);
      orders.push(summarizeOrder({ details, card, positions }));
      remaining -= details.quantity;
    }
    return { orders, remaining: remaining > epsilon ? remaining : 0 };
  }

  function allocateWarehouse(plan, orders, inventory) {
    if (!plan.warehouseFill) return { orders: [], remaining: 0 };
    if (plan.cancelledAt || plan.shippedAt) return { orders: plan.warehouseSnapshot || [], remaining: 0 };
    if (!orders.length) return allocateOpenOrders(plan, inventory);

    let plannedKg = 0;
    for (const order of orders) {
      if (order.excluded) continue;
      const weight = toPlannedKg(Math.max(order.quantity, order.picked), order.unit, order.card);
      if (weight == null) return { orders: [], remaining: null, issue: 'unknown-weight' };
      plannedKg += Math.max(weight, order.pickedKg);
    }
    let remaining = Math.max(0, plan.targetMax - plannedKg);
    if (remaining <= epsilon) return { orders: [], remaining: 0 };
    if (!inventory) return { orders: [], remaining, issue: 'unavailable' };

    const selected = new Set(orders.map(order => order.kartNo));
    const company = normalize(plan.company);
    const candidates = [];
    for (const [kartNo, records] of inventory) {
      if (selected.has(kartNo)) continue;
      const rows = records.filter(row => normalize(row.FirmaAdi) === company
        && warehouseStations.has(normalize(row.BulunduguYer)) && isErpPosition(row));
      if (!rows.length) continue;
      const card = cardInfo(rows);
      if (!allowsAutomaticSelection(card) || hasNoRemaining(card)) continue;
      const limit = orderQuantity(card, 'kg');
      if (hasPartialShipment(card) && limit == null) continue;
      const details = { kartNo, unit: 'kg', quantity: 0, fromWarehouse: true, sonTermin: orderDueDate(rows) };
      const positions = rows.map(row => toPosition(row, details)).filter(position => position.capacity > 0).sort(warehouseStationOrder);
      if (positions.length) candidates.push({ details, card, positions, limit });
    }

    candidates.sort((a, b) => compareDue(a.details, b.details)
      || warehouseStationOrder(a.positions[0], b.positions[0]) || a.details.kartNo.localeCompare(b.details.kartNo, 'tr', { numeric: true }));
    const filled = [];
    for (const order of candidates) {
      if (remaining <= epsilon) break;
      order.details.quantity = assignPositions(order.positions, Math.min(remaining, order.limit ?? Infinity));
      remaining -= order.details.quantity;
      filled.push(summarizeOrder(order));
    }
    return { orders: filled, remaining: remaining > epsilon ? remaining : 0 };
  }

  function measure(plan, index, warehouseIndex) {
    let pickedKg = 0;
    const candidates = [];
    const active = !plan.shippedAt && !plan.cancelledAt;
    const work = plan.orders.map(request => {
      let details = request;
      const rows = (index.get(details.kartNo) || []).filter(row => normalize(row.FirmaAdi) === normalize(plan.company));
      const card = cardInfo(rows, details.card);
      if (active && (isClosedOrder(card) || hasNoRemaining(card))) {
        return { details: { ...details, excluded: true }, card, positions: [] };
      }
      const positions = rows.filter(isErpPosition).map(row => toPosition(row, details)).filter(row => row.capacity > 0).sort(closeToShipment);
      if (active && hasPartialShipment(card)) {
        const limit = orderQuantity(card, details.unit);
        if (limit != null) {
          details = { ...details, quantity: Math.min(details.quantity, limit) };
          limitPositions(positions, limit);
        }
      }
      let remaining = details.quantity;
      for (const position of positions) {
        position.taken = Math.min(remaining, position.capacity);
        remaining -= position.taken;
        pickedKg += position.taken * position.kgPerUnit;
        if (details.mode === 'Min' && position.kgPerUnit > 0 && position.capacity - position.taken > epsilon) {
          candidates.push({ position, unit: details.unit });
        }
      }
      return { details, positions, card };
    });

    candidates.sort((a, b) => closeToShipment(a.position, b.position));
    for (const { position, unit } of candidates) {
      const gapKg = plan.targetMin - pickedKg;
      if (gapKg <= epsilon) break;
      const remaining = position.capacity - position.taken;
      let required = gapKg / position.kgPerUnit;
      if (unit === 'adet') {
        const pieceHeadroom = Math.floor((plan.targetMax - pickedKg + epsilon) / position.kgPerUnit);
        required = Math.min(Math.ceil(required - epsilon), pieceHeadroom, Math.floor(remaining + epsilon));
      }
      const additional = Math.min(remaining, Math.max(0, required));
      position.taken += additional;
      pickedKg += additional * position.kgPerUnit;
    }

    const orders = work.map(summarizeOrder);
    const warehouse = allocateWarehouse(plan, orders, warehouseIndex);
    const allOrders = [...orders, ...warehouse.orders];
    const addedKg = warehouse.orders.reduce((total, order) => total + order.quantity, 0);
    const addedStockKg = warehouse.orders.reduce((total, order) => total + (order.pickedKg ?? order.picked), 0);
    const readyKg = allOrders.reduce((total, order) => total + order.readyKg, 0);
    let plannedKg = 0;
    let incompleteWeight = !!warehouse.issue;
    for (const order of allOrders) {
      if (order.excluded) continue;
      const weight = toPlannedKg(Math.max(order.quantity, order.picked), order.unit, order.card, active);
      if (weight == null) incompleteWeight = true;
      else plannedKg += weight;
    }
    const ready = !warehouse.issue && readyKg + epsilon >= plan.targetMin && allOrders.every(order => !order.excluded && order.ready + epsilon >= order.quantity);
    const status = plan.cancelledAt ? 'cancelled' : plan.shippedAt ? 'shipped' : ready ? 'ready' : 'planned';
    return { ...plan, orders, warehouse, status, plannedKg, incompleteWeight, readyKg, pickedKg: pickedKg + addedStockKg, warehouseKg: addedKg };
  }

  function indexRows(rows) {
    const index = new Map();
    const seen = new Set();
    for (const row of rows) {
      if (row.KartNo == null || (row.Kimlik != null && seen.has(row.Kimlik))) continue;
      if (row.Kimlik != null) seen.add(row.Kimlik);
      const card = String(row.KartNo);
      if (!index.has(card)) index.set(card, []);
      index.get(card).push(row);
    }
    return index;
  }

  const demoCompanies = [
    'Akdeniz Cephe', 'Arven Alüminyum', 'Bahçe Metal', 'Delta Mimarlık', 'Eksen Yapı', 'Formetal Sanayi',
    'Kuzey Profil', 'Mavi Sistem', 'Nova Endüstri', 'Orion Yapı', 'Pera Alüminyum', 'Vizyon Cephe', 'Yıldız Teknik',
  ];
  const demoRows = [];
  const demoDate = today();
  let rowId = 0;
  const routeOptions = [
    ['TESTERE', 'TERMIK', 'KESİM', 'CNC İŞLEM', 'PAKETLEME', 'DEPO'],
    ['TESTERE', 'SATINAJ', 'BOYAHANE', 'KESİM', 'FOLYO', 'PAKETLEME'],
    ['TESTERE', 'TERMIK', 'BOYAHANE', 'KESİM', 'KASALAMA', 'BITIS'],
  ];
  const demoCards = new Map(demoCompanies.map((company, index) => {
    const route = routeOptions[index % routeOptions.length];
    const stocked = [0, 2, 3, 5, 8, 10].includes(index);
    const cards = [0, 1, 2].map(cardIndex => {
      const card = String(48210 + index * 10 + cardIndex);
      const profile = `PR-${23100 + index * 100 + cardIndex}`;
      const surface = ['Ham', 'RAL 7016', 'Doğal eloksal'][cardIndex];
      const length = 6000 + cardIndex * 250;
      const totals = stocked ? [800, 400, 1400, 700, 1600, 9800] : [1200, 850, 2400, 600, 950, 2200];
      const rows = totals.flatMap((total, position) => {
        if (stocked && position === 1 || !stocked && position === index % (route.length - 1)) return [];
        const kg = total - cardIndex * 140;
        return [{ Kimlik: ++rowId, KartNo: card, FirmaAdi: company, BulunduguYer: route[position], Rota: `${route.join('+')}+`, Kg: kg, Adet: Math.round(kg / (6 + index % 4)), ProfilNo: profile, YuzeyOzelligi: surface, Siparismm: length }];
      });
      const siparisKg = rows.reduce((sum, row) => sum + row.Kg, 0);
      const siparisAdet = rows.reduce((sum, row) => sum + row.Adet, 0);
      const inWarehouse = cardIndex === 2 && route.at(-1) === 'DEPO';
      const stock = inWarehouse ? [{ ...rows.at(-1), Kg: siparisKg, Adet: siparisAdet }] : rows;
      const SonTermin = addDays(demoDate, [7, 2, -4][cardIndex]);
      const SiparisDurum = [0, 2, 5].includes(index) && cardIndex < 2 ? 'KAPALI' : cardIndex === 1 ? 'BLOKE' : 'ACIK';
      const KartTuru = index === 7 && cardIndex === 2 ? 'Deneme' : 'Normal';
      for (const row of stock) demoRows.push({ ...row, SonTermin, SiparisDurum, KartAktif: 1, KartTuru, SiparisKg: siparisKg, SiparisAdet: siparisAdet });
      return { kartNo: card, profilNo: profile, yuzeyOzelligi: surface, siparismm: length, siparisKg, siparisAdet, siparisDurum: SiparisDurum, kartTuru: KartTuru };
    });
    return [company, cards];
  }));

  function createDemoPlans(date) {
    const planDays = [1, 3, 4, 7, 9, 10, 10, 14, 16, 18, 22, 23, 29];
    const lowerTargets = [12000, 10000, 16000, 14000, 10000, 14000, 12000, 9000, 8000, 13000, 11000, 14000, 12000];
    const month = monthStart(date);
    const monthLength = asDate(addDays(addMonths(month, 1), -1)).getUTCDate();
    return demoCompanies.map((company, index) => {
      const shipmentDate = addDays(month, Math.min(planDays[index], monthLength) - 1);
      const cards = demoCards.get(company);
      const targetMin = lowerTargets[index];
      return {
        id: `demo-${month}-${index}`, company, date: shipmentDate, targetMin, targetMax: targetMin + 4000,
        orders: [{ kartNo: cards[0].kartNo, mode: 'Min', unit: 'kg', quantity: targetMin / 2 }, { kartNo: cards[1].kartNo, mode: 'Tam', unit: 'kg', quantity: targetMin / 2 }],
        shippedAt: [0, 2, 5].includes(index) ? `${shipmentDate}T10:00:00+03:00` : null,
        moves: [],
      };
    });
  }

  return { statuses, dayNames, format, today, period, addDays, addMonths, monthStart, monthLabel, dateLabel, weekLabel, parseQuantity, targetLabel, normalize, indexRows, measure, orderQuantity, toPlannedKg, positionSwatch, isClosedOrder, hasNoRemaining, hasPartialShipment, orderStatusClass, demoCompanies, demoRows, demoCards, createDemoPlans };
})();

