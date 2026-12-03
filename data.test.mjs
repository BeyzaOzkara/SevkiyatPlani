import assert from 'node:assert/strict';
import test from 'node:test';
import { ShipmentData as D } from './data.mjs';
import { isErpPosition, shipmentPieces } from './erp-position.mjs';
import { addOrderBalances, shippedQuantities } from './order-balance.mjs';

const company = 'Test Metal';
const order = (kartNo, mode, quantity, unit = 'kg') => ({ kartNo, mode, quantity, unit });
const row = (KartNo, BulunduguYer, Kg, Adet = Kg > 0 ? 1 : 0) => ({ KartNo, FirmaAdi: company, BulunduguYer, Kg, Adet, KartAktif: 1, Rota: 'TESTERE+PAKETLEME+DEPO+ ', SiparisDurum: 'ACIK', KartTuru: 'Normal' });
const measure = (orders, rows, targetMin = 2000, targetMax = 2400) => D.measure({ company, targetMin, targetMax, orders }, D.indexRows(rows));

test('Tam miktarı sondan başlayarak karşılar ve kapasite fazlasını grafiğe almaz', () => {
  const plan = measure([order('1', 'Tam', 2000)], [row('1', 'TESTERE', 8000), row('1', 'DEPO', 1500), row('1', 'PAKETLEME', 900)]);
  assert.deepEqual(plan.orders[0].segments.map(({ label, amount }) => [label, amount]), [['PAKETLEME', 500], ['DEPO', 1500]]);
  assert.equal(plan.readyKg, 1500);
  assert.equal(plan.status, 'planned');
});

test('alt hedefi yalnızca Min kartların sevke en yakın ek miktarıyla tamamlar', () => {
  const plan = measure([order('1', 'Tam', 1200), order('2', 'Min', 200), order('3', 'Min', 200)], [
    row('1', 'DEPO', 1700), row('2', 'DEPO', 200), row('2', 'PAKETLEME', 1200), row('3', 'DEPO', 1300),
  ]);
  assert.deepEqual(plan.orders.map(item => item.picked), [1200, 200, 600]);
  assert.equal(plan.orders[2].supplemental, 400);
  assert.equal(plan.readyKg, 2000);
  assert.equal(plan.status, 'ready');
});

test('Max seçilen kartın üst sınırını aşmaz ve tamamlanamayan alt hedefi hazır saymaz', () => {
  const plan = measure([order('1', 'Max', 1500)], [row('1', 'DEPO', 3800)]);
  assert.equal(plan.pickedKg, 1500);
  assert.equal(plan.status, 'planned');
});

test('adet bazında Min tamamlama tam profil kullanır ve kg üst hedefini aşmaz', () => {
  const rows = [row('1', 'DEPO', 30, 10)];
  const orders = [order('1', 'Min', 2, 'adet')];
  const covered = measure(orders, rows, 11, 12);
  assert.equal(covered.orders[0].picked, 4);
  assert.equal(covered.readyKg, 12);
  assert.equal(covered.status, 'ready');
  const limited = measure(orders, rows, 11, 11);
  assert.equal(limited.orders[0].picked, 3);
  assert.equal(limited.status, 'planned');
});

test('rotanın son istasyonunu KartNo satırına göre tespit eder', () => {
  const special = { ...row('1', 'PAKETLEME', 2000), Rota: 'TESTERE+PAKETLEME' };
  const plan = measure([order('1', 'Tam', 2000)], [special]);
  assert.equal(plan.readyKg, 2000);
  assert.equal(plan.orders[0].segments[0].complete, true);
});

test('kayıtlı eski planın ürün bilgilerini pozisyon listesindeki KartNo satırlarından getirir', () => {
  const current = { ...row('1', 'DEPO', 2000), ProfilNo: 'P120', YuzeyOzelligi: 'Doğal eloksal', Siparismm: 2360.5, SiparisKg: 3000, SiparisAdet: 1500 };
  const otherCustomer = { ...current, ProfilNo: 'P200', FirmaAdi: 'Başka müşteri' };
  const plan = measure([order('1', 'Tam', 2000)], [otherCustomer, current]);
  assert.deepEqual(plan.orders[0].card, { profilNo: 'P120', yuzeyOzelligi: 'Doğal eloksal', siparismm: 2360.5, siparisKg: 3000, siparisAdet: 1500, kalanKg: null, kalanAdet: null, siparisDurum: 'ACIK', kartTuru: 'Normal' });
});

test('sipariş toplamını seçili birime göre kullanır ve adet için planlanan kg karşılığını hesaplar', () => {
  const card = { siparisKg: 3000, siparisAdet: 1500 };
  assert.equal(D.orderQuantity(card, 'kg'), 3000);
  assert.equal(D.orderQuantity(card, 'adet'), 1500);
  assert.equal(D.toPlannedKg(450, 'adet', card), 900);
  assert.equal(D.toPlannedKg(450, 'kg', card), 450);
  assert.equal(D.orderQuantity({ siparisAdet: 1500 }, 'kg'), null);
  assert.equal(D.toPlannedKg(450, 'adet', { siparisAdet: 1500 }), null);
});

test('pozisyon renkleri rota ve sevke hazır durumundan bağımsızdır', () => {
  const terminal = { ...row('1', 'SEVKİYAT', 1200), Rota: 'TESTERE+SEVKIYAT' };
  const start = { ...row('1', 'TESTERE', 800), Rota: 'TESTERE+SEVKIYAT' };
  const plan = measure([order('1', 'Tam', 2000)], [terminal, start]);
  assert.deepEqual(plan.orders[0].segments.map(item => D.positionSwatch(item.positionRank).color), ['#c6313b', '#137044']);
  const endingAtSaw = measure([order('1', 'Tam', 800)], [{ ...start, Rota: 'TESTERE' }]);
  assert.equal(endingAtSaw.orders[0].segments[0].complete, true);
  assert.equal(D.positionSwatch(endingAtSaw.orders[0].segments[0].positionRank).color, '#c6313b');
});

test('otomatik dolum seçili kalemlerin üzerine yalnızca aynı müşterinin diğer depo ve sevkiyat stoklarını ekler', () => {
  const selected = D.indexRows([row('1', 'DEPO', 2000)]);
  const warehouse = D.indexRows([
    row('1', 'DEPO', 2000), row('2', 'DEPO', 1900),
    { ...row('3', 'SEVKIYAT', 500), Rota: 'TESTERE+DEPO+SEVKIYAT' },
    row('4', 'PAKETLEME', 7000), { ...row('5', 'DEPO', 7000), FirmaAdi: 'Başka müşteri' },
    { ...row('6', 'DEPO', 8000), SiparisDurum: 'KAPALI', SonTermin: '2026-11-11' },
    { ...row('7', 'DEPO', 8000), KartTuru: 'Deneme', SonTermin: '2026-11-11' },
  ]);
  const plan = { company, targetMin: 2000, targetMax: 2400, orders: [order('1', 'Tam', 1000)] };
  assert.equal(D.measure(plan, selected, warehouse).warehouseKg, 0);
  const filled = D.measure({ ...plan, warehouseFill: true }, selected, warehouse);
  assert.deepEqual(filled.warehouse.orders.map(item => [item.kartNo, item.quantity]), [['3', 500], ['2', 900]]);
  assert.equal(filled.pickedKg, 2400);
  assert.equal(filled.warehouse.remaining, 0);
  assert.equal(filled.status, 'ready');
});

test('depo dolumu seçili kalemin henüz stoğa girmemiş planlanan miktarı için yer bırakır', () => {
  const plan = { company, targetMin: 1700, targetMax: 2000, warehouseFill: true, orders: [order('1', 'Tam', 1500)] };
  const selected = D.indexRows([row('1', 'DEPO', 500)]);
  const warehouse = D.indexRows([row('2', 'DEPO', 2000)]);
  const measured = D.measure(plan, selected, warehouse);
  assert.equal(measured.warehouseKg, 500);
  assert.equal(measured.orders[0].missing, 1000);
  assert.equal(measured.status, 'planned');
});

test('iptal edilen plan yeni depodan dolum almaz ve iptal durumu önceliklidir', () => {
  const plan = { company, targetMin: 2000, targetMax: 2400, orders: [order('1', 'Tam', 2000)],
    warehouseFill: true, cancelledAt: '2026-12-02T10:00:00Z' };
  const selected = D.indexRows([row('1', 'DEPO', 2000)]);
  const warehouse = D.indexRows([row('2', 'DEPO', 3000)]);
  const cancelled = D.measure(plan, selected, warehouse);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.warehouseKg, 0);
});

test('depodan dolumda geçmiş termin, sonradan terminli sevkiyat stokundan ve terminsiz karttan önce gelir', () => {
  const plan = { company, targetMin: 1500, targetMax: 2000, warehouseFill: true, orders: [order('1', 'Tam', 500)] };
  const selected = D.indexRows([row('1', 'DEPO', 500)]);
  const warehouse = D.indexRows([
    { ...row('2', 'SEVKIYAT', 2000), Rota: 'TESTERE+SEVKIYAT', SonTermin: '2026-12-08T00:00:00' },
    { ...row('3', 'DEPO', 1000), SonTermin: '2026-12-01T00:00:00' },
    { ...row('4', 'SEVKIYAT', 2000), Rota: 'TESTERE+SEVKIYAT', SonTermin: '1899-12-30T00:00:00' },
  ]);
  const result = D.measure(plan, selected, warehouse);
  assert.deepEqual(result.warehouse.orders.map(item => [item.kartNo, item.quantity, item.sonTermin]), [
    ['3', 1000, '2026-12-01'], ['2', 500, '2026-12-08'],
  ]);
});

test('KartNo girilmezse BLOKE dahil uygun siparişler tam miktarla planlanır, kapalı ve Deneme kartlar elenir', () => {
  const plan = { company, targetMin: 1000, targetMax: 1800, warehouseFill: true, orders: [] };
  const openOrders = D.indexRows([
    { ...row('1', 'DEPO', 500), SiparisKg: 500, SonTermin: '2026-11-20', SiparisDurum: 'BLOKE' },
    { ...row('2', 'TESTERE', 100), SiparisKg: 900, SonTermin: '2026-11-22', SiparisDurum: 'ACIK' },
    { ...row('3', 'DEPO', 1700), SiparisKg: 1700, SonTermin: '2026-11-23', SiparisDurum: 'ACIK' },
    { ...row('4', 'PAKETLEME', 5), SiparisKg: 350, SonTermin: '2026-11-24', SiparisDurum: 'ACIK' },
    { ...row('5', 'DEPO', 200), SiparisKg: 200, SonTermin: '2026-11-15', SiparisDurum: 'KAPALI' },
    { ...row('6', 'DEPO', 800), SiparisKg: 800, SiparisDurum: 'ACIK' },
    { ...row('7', 'DEPO', 700), SiparisKg: 700, SonTermin: '2026-11-13', KartTuru: 'Deneme' },
    { ...row('8', 'DEPO', 700), SiparisKg: 700, SonTermin: '2026-11-12', KartTuru: null },
  ]);
  const result = D.measure(plan, new Map(), openOrders);
  assert.equal(result.orders.length, 0);
  assert.deepEqual(result.warehouse.orders.map(item => [item.kartNo, item.quantity, item.missing]), [['1', 500, 0], ['2', 900, 800], ['4', 350, 345]]);
  assert.equal(result.warehouseKg, 1750);
  assert.equal(result.pickedKg, 605);
  assert.equal(result.readyKg, 500);
  assert.equal(result.warehouse.remaining, 50);
  assert.equal(result.status, 'planned');
});

test('manuel plan Deneme kartı kabul eder, kapalı kartı plana katmaz ve BLOKE ile AÇIK kartları ayırır', () => {
  const selected = D.indexRows([
    { ...row('1', 'DEPO', 1000), SiparisDurum: 'KAPALI' },
    { ...row('2', 'DEPO', 1000), KartTuru: 'Deneme' },
  ]);
  const plan = { company, targetMin: 1000, targetMax: 2000, orders: [order('1', 'Tam', 1000), order('2', 'Tam', 1000)] };
  const result = D.measure(plan, selected);
  assert.equal(result.orders[0].excluded, true);
  assert.equal(result.orders[1].picked, 1000);
  assert.equal(result.pickedKg, 1000);
  assert.equal(result.status, 'planned');
  assert.equal(D.orderStatusClass({ siparisDurum: 'AÇIK' }).trim(), 'open-card');
  assert.equal(D.orderStatusClass({ siparisDurum: 'BLOKE' }).trim(), 'blocked-card');
});

test('ERP satırı en az bir adet gerektirir ve aktif olmayan kartı yalnız DEPO konumunda sayar', () => {
  assert.equal(isErpPosition(row('1', 'TESTERE', 100, 1)), true);
  assert.equal(isErpPosition(row('2', 'TESTERE', 100, 0.5)), false);
  assert.equal(isErpPosition({ ...row('3', 'SEVKIYAT', 100), KartAktif: 0 }), false);
  assert.equal(isErpPosition({ ...row('4', 'DEPO', 100), KartAktif: 0 }), true);
  assert.equal(isErpPosition({ ...row('5', 'DEPO', 100, 0), KartAktif: 0 }), false);
});

test('ERP ile eşleşmeyen eski kart otomatik plandan, eşleşmeyen pozisyon stok hesabından çıkar', () => {
  const former = { ...row('181551', 'TESTERE', 0, 0), SiparisKg: 2115, SonTermin: '2020-01-03' };
  const active = { ...row('2', 'TESTERE', 100, 2), SiparisKg: 500, SonTermin: '2026-12-03' };
  const nonStock = { ...row('2', 'PAKETLEME', 100, 0), SiparisKg: 500, SonTermin: '2026-12-03' };
  const depot = { ...row('3', 'DEPO', 200, 3), SiparisKg: 200, KartAktif: 0, SonTermin: '2026-12-04' };
  const inventory = D.indexRows([former, active, nonStock, depot]);
  const plan = D.measure({ company, targetMin: 500, targetMax: 2500, orders: [], warehouseFill: true }, new Map(), inventory);
  assert.deepEqual(plan.warehouse.orders.map(item => item.kartNo), ['2', '3']);
  assert.deepEqual(plan.warehouse.orders[0].segments.map(item => item.label), ['TESTERE']);
  assert.equal(plan.warehouseKg, 700);
  assert.equal(plan.pickedKg, 300);
  const manual = measure([order('2', 'Tam', 500)], [active, nonStock]);
  assert.equal(manual.pickedKg, 100);
});

test('kalan adet yalnız sevkiyat çıkışlarından düşer ve ERP stok ağırlığıyla hesaplanır', () => {
  const shipment = { ...row('338274', 'SEVKIYAT', 0), GirenAdet: 157, Kimlik: 1 };
  const staged = { ...row('2', 'SEVKIYAT', 300, 30), GirenAdet: 30, Kimlik: 2 };
  const current = { ...row('338274', 'TESTERE', 432.62, 7), GirenAdet: 25, Kimlik: 3, SiparisAdet: 164, SiparisKg: 10002.926 };
  const second = { ...row('2', 'TESTERE', 100, 10), SiparisAdet: 100, SiparisKg: 1000 };
  const depleted = { ...row('3', 'SEVKIYAT', 0), GirenAdet: 10, Kimlik: 4, SiparisAdet: 10, SiparisKg: 200 };
  const ship = shippedQuantities([shipment, shipment, staged, current, depleted]);
  const [partial, unshipped, complete] = addOrderBalances([current, second, depleted], ship, [current, current, staged, second]);
  assert.equal(ship.get('338274'), 157);
  assert.deepEqual([partial.KalanAdet, partial.KalanKg], [7, 432.62]);
  assert.deepEqual([unshipped.KalanAdet, unshipped.KalanKg], [100, 1000]);
  assert.deepEqual([complete.KalanAdet, complete.KalanKg], [0, 0]);
});

test('kısmen sevk edilmiş kart hem otomatik planda hem manuel adet planında kalan miktarla sınırlanır', () => {
  const current = { ...row('338274', 'TESTERE', 432.62, 7), SiparisAdet: 164, SiparisKg: 10002.926, KalanAdet: 7, KalanKg: 432.62 };
  const depleted = { ...row('3', 'DEPO', 200, 10), SiparisAdet: 10, SiparisKg: 200, KalanAdet: 0, KalanKg: 0 };
  const plan = { company, targetMin: 400, targetMax: 600, orders: [], warehouseFill: true };
  const auto = D.measure(plan, new Map(), D.indexRows([current, depleted]));
  assert.deepEqual(auto.warehouse.orders.map(item => [item.kartNo, item.quantity, item.missing]), [['338274', 432.62, 0]]);
  const manual = measure([order('338274', 'Min', 25, 'adet'), order('3', 'Tam', 200)], [current, depleted]);
  assert.equal(manual.orders[0].quantity, 7);
  assert.equal(manual.orders[0].picked, 7);
  assert.equal(manual.orders[1].excluded, true);
  assert.equal(D.toPlannedKg(7, 'adet', manual.orders[0].card), 432.62);
});

test('manuel kalemlerden sonra yapılan depo dolumu kalan sipariş ağırlığını aşmaz', () => {
  const manual = row('1', 'DEPO', 500);
  const extra = { ...row('2', 'DEPO', 900, 9), SiparisAdet: 10, SiparisKg: 1000, KalanAdet: 3, KalanKg: 300 };
  const result = D.measure({ company, targetMin: 900, targetMax: 1000, orders: [order('1', 'Tam', 500)], warehouseFill: true },
    D.indexRows([manual]), D.indexRows([extra]));
  assert.equal(result.warehouseKg, 300);
  assert.equal(result.warehouse.remaining, 200);
});

test('plan toplamı stokta olmayan plan miktarını ve adet kalemlerinin kg karşılığını içerir', () => {
  const positions = [
    row('1', 'TESTERE', 125),
    { ...row('2', 'TESTERE', 100, 2), SiparisAdet: 10, SiparisKg: 501.25 },
    { ...row('3', 'DEPO', 700), SiparisDurum: 'KAPALI' },
  ];
  const result = measure([order('1', 'Tam', 250.3), order('2', 'Tam', 4, 'adet'), order('3', 'Tam', 700)], positions);
  assert.equal(result.plannedKg, 450.8);
  assert.equal(result.pickedKg, 225);
  assert.equal(result.incompleteWeight, false);
  const missing = measure([order('1', 'Tam', 250.3), order('2', 'Tam', 4, 'adet')], positions.slice(0, 1));
  assert.equal(missing.plannedKg, 250.3);
  assert.equal(missing.incompleteWeight, true);
});

test('kesim öncesi stok sipariş boyuna çevrilir, kesim sonrası adet tekrar çarpılmaz', () => {
  const beforeCut = { ...row('343150', 'KESIM', 325.64, 96), PlanlananMm: 6090, Siparismm: 1491,
    Rota: 'SATINAJ+KESIM+PAKETLEME+SEVKIYAT+' };
  const atSaw = { ...beforeCut, BulunduguYer: 'TESTERE', Adet: 28, Kg: 94.81 };
  const packed = { ...beforeCut, BulunduguYer: 'PAKETLEME', Adet: 172, Kg: 65.31 };
  assert.equal(shipmentPieces(atSaw), 112);
  assert.equal(shipmentPieces(beforeCut), 384);
  assert.equal(shipmentPieces(packed), 172);
  const orderTotals = { ...beforeCut, SiparisAdet: 2000, SiparisKg: 1657.992 };
  const sent = new Map([['343150', 1504]]);
  const [balance] = addOrderBalances([orderTotals], sent, [beforeCut, atSaw]);
  assert.equal(balance.KalanAdet, 496);
  assert.ok(Math.abs(balance.KalanKg - 420.45) < 1e-7);
  const plan = measure([order('343150', 'Tam', 496, 'adet')], [
    { ...beforeCut, KalanAdet: balance.KalanAdet, KalanKg: balance.KalanKg, SiparisAdet: 2000 },
    atSaw,
  ]);
  assert.equal(plan.orders[0].picked, 496);
  assert.equal(plan.orders[0].missing, 0);
  assert.equal(plan.orders[0].ready, 0);
});

test('kesim çarpanı gerçek adet açığını kapatmaz', () => {
  const stock = { ...row('335930', 'TESTERE', 227.34, 121), PlanlananMm: 6120, Siparismm: 1994.5,
    SiparisAdet: 2000, SiparisKg: 1224.623 };
  const [balance] = addOrderBalances([stock], new Map([['335930', 1584]]), [stock]);
  assert.equal(shipmentPieces(stock), 363);
  assert.equal(balance.KalanAdet, 416);
  assert.ok(Math.abs(balance.KalanKg - 259.7925095) < 1e-7);
  assert.equal(measure([order('335930', 'Tam', 416, 'adet')], [balance]).orders[0].missing, 53);
});
