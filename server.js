'use strict';

const http = require('node:http');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const erpRules = import('./erp-position.mjs');
const orderBalance = import('./order-balance.mjs');

const upstream = new URL(process.env.ARSLAN_API_URL || 'http://arslan/api/ai-query/dynamic');
upstream.searchParams.set('token', process.env.ARSLAN_API_TOKEN || '123api');
const model = 'SiparisList';
const orderFields = ['KartNo', 'ProfilNo', 'YuzeyOzelligi', 'Siparismm', 'SiparisDurum'];
const stockFields = ['KartNo', 'Kimlik', 'KartAktif', 'Adet', 'Kg', 'BulunduguYer', 'PlanlananMm', 'Siparismm', 'Rota'];
const positionFields = [...new Set([...orderFields, ...stockFields, 'FirmaAdi', 'SonTermin'])];
const positiveStock = { field: 'Adet', lookup: 'gte', value: 1 };
const excludeClosed = { field: 'SiparisDurum', lookup: 'iexact', value: 'KAPALI' };
const excludeTrial = { field: 'KartTuru', lookup: 'iexact', value: 'Deneme' };
const normalized = value => String(value ?? '').trim().toLocaleUpperCase('tr-TR');
const dist = path.join(__dirname, 'dist');
const assetTypes = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };

function assetFor(pathname) {
  if (pathname === '/' || pathname === '/index.html') return ['index.html', 'text/html; charset=utf-8'];
  const type = assetTypes[path.extname(pathname)];
  if (/^\/assets\/[\w.-]+$/.test(pathname) && type) return [pathname.slice(1), type];
  return null;
}

function send(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(payload));
}

async function query(values, filters, exclude) {
  const response = await fetch(upstream, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ model, values, filters, exclude }),
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) {
    if (response.status === 500 && values.includes('KartTuru')
      && /(?:Cannot resolve keyword|Invalid column name)\s+['"]KartTuru['"]/i.test(await response.text())) {
      throw new Error('Arslan API, KartTuru alanını sunmuyor. Otomatik seçim için KartTuru bilgisi gerekli.');
    }
    throw new Error(`Arslan API HTTP ${response.status} yanıtı verdi.`);
  }
  const payload = await response.json();
  if (!Array.isArray(payload.data)) throw new Error('Arslan API geçerli bir veri listesi döndürmedi.');
  return payload.data;
}

async function queryOrders(fields, filters, exclude) {
  // SiparisKg is a Django model property and cannot be selected with values().
  const rows = await query([...fields, 'SiparisAdet', 'Profil_Gramaj'], filters, exclude);
  return rows.map(row => {
    const { SiparisAdet, Siparismm, Profil_Gramaj } = row;
    const inputs = [SiparisAdet, Siparismm, Profil_Gramaj];
    const valid = inputs.every(value => Number.isFinite(value) && value >= 0);
    const siparisKg = Number.isFinite(row.SiparisKg) && row.SiparisKg >= 0 ? row.SiparisKg : null;
    return { ...row, SiparisKg: siparisKg ?? (valid ? SiparisAdet * Siparismm * Profil_Gramaj / 1000 : null) };
  });
}

async function queryCardRows(fields, cards, filters) {
  const batches = [];
  for (let start = 0; start < cards.length; start += 100) {
    batches.push(query(fields, [{ field: 'KartNo', lookup: 'in', value: cards.slice(start, start + 100) }, ...filters]));
  }
  return (await Promise.all(batches)).flat();
}

async function loadOrderBalances(rows, allPositions) {
  const { shippedQuantities, addOrderBalances } = await orderBalance;
  if (allPositions) return addOrderBalances(rows, shippedQuantities(rows), rows);
  const cards = [...new Set(rows.map(row => row.KartNo).filter(Number.isInteger))];
  const history = await queryCardRows(['KartNo', 'Kimlik', 'BulunduguYer', 'GirenAdet', 'Adet'], cards, [
    { field: 'BulunduguYer', lookup: 'iexact', value: 'SEVKIYAT' },
    { field: 'GirenAdet', lookup: 'gt', value: 0 },
  ]);
  const shipped = shippedQuantities(history);
  const stock = await queryCardRows(stockFields, [...shipped.keys()], [positiveStock]);
  return addOrderBalances(rows, shipped, stock);
}

async function queryAutomaticOrders(filters) {
  const { isErpPosition } = await erpRules;
  const rows = await queryOrders([...positionFields, 'KartTuru'], [
    ...filters, positiveStock,
  ], [excludeClosed, excludeTrial]);
  const eligible = rows.filter(row => {
    const type = normalized(row.KartTuru);
    return isErpPosition(row) && type && type !== 'DENEME' && normalized(row.SiparisDurum) !== 'KAPALI';
  });
  return (await loadOrderBalances(eligible)).filter(row => row.KalanAdet !== 0 && row.KalanKg !== 0);
}

async function readBody(request) {
  let body = '';
  for await (const part of request) {
    body += part;
    if (body.length > 10000) return null;
  }
  try { return JSON.parse(body); } catch { return null; }
}

async function handle(request, response) {
  const url = new URL(request.url, 'http://localhost');
  const file = assetFor(url.pathname);
  if (request.method === 'GET' && file) {
    const content = await readFile(path.join(dist, file[0])).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!content) {
      if (file[0] === 'index.html') return send(response, 503, { error: 'React arayüzünü derleyip sunmak için npm start çalıştırın.' });
      return send(response, 404, { error: 'Kaynak bulunamadı.' });
    }
    response.writeHead(200, { 'Content-Type': file[1], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
    response.end(content);
    return;
  }

  if (request.method === 'GET' && url.pathname === '/data/status') {
    await query(['KartNo'], [{ field: 'KartNo', lookup: 'exact', value: -1 }]);
    return send(response, 200, { connected: true });
  }

  if (request.method === 'GET' && url.pathname === '/data/customers') {
    const term = url.searchParams.get('q')?.trim() || '';
    if (term.length < 3 || term.length > 120) return send(response, 400, { error: 'Arama metni 3–120 karakter olmalı.' });
    const rows = await query(['FirmaAdi'], [{ field: 'FirmaAdi', lookup: 'icontains', value: term }]);
    const names = [...new Set(rows.map(row => row.FirmaAdi?.trim()).filter(Boolean))];
    return send(response, 200, { data: names.sort((a, b) => a.localeCompare(b, 'tr')).slice(0, 20) });
  }

  if (request.method === 'GET' && url.pathname === '/data/orders') {
    const company = url.searchParams.get('company')?.trim() || '';
    const term = url.searchParams.get('q')?.trim() || '';
    if (!company || company.length > 250 || !/^\d{0,12}$/.test(term)) return send(response, 400, { error: 'Müşteri veya KartNo geçersiz.' });
    const filters = [{ field: 'FirmaAdi', lookup: 'exact', value: company }];
    if (term) filters.push({ field: 'KartNo', lookup: 'startswith', value: term });
    const rows = await queryOrders(orderFields, filters, [excludeClosed]);
    const cards = new Map();
    for (const row of rows) {
      if (!Number.isInteger(row.KartNo) || normalized(row.SiparisDurum) === 'KAPALI') continue;
      const kartNo = String(row.KartNo);
      const details = cards.get(kartNo) || { kartNo, profilNo: null, yuzeyOzelligi: null, siparismm: null, siparisKg: null, siparisAdet: null, siparisDurum: null };
      details.profilNo ??= String(row.ProfilNo ?? '').trim() || null;
      details.yuzeyOzelligi ??= String(row.YuzeyOzelligi ?? '').trim() || null;
      details.siparismm ??= row.Siparismm ?? null;
      details.siparisKg ??= row.SiparisKg ?? null;
      details.siparisAdet ??= row.SiparisAdet ?? null;
      details.siparisDurum ??= String(row.SiparisDurum ?? '').trim() || null;
      cards.set(kartNo, details);
    }
    const matches = [...cards.values()].sort((a, b) => Number(b.kartNo) - Number(a.kartNo)).slice(0, 35);
    const balances = await loadOrderBalances(matches.map(card => ({
      KartNo: Number(card.kartNo), SiparisAdet: card.siparisAdet, SiparisKg: card.siparisKg,
    })));
    return send(response, 200, { data: matches.map((card, index) => ({
      ...card, kalanAdet: balances[index].KalanAdet, kalanKg: balances[index].KalanKg,
    })) });
  }

  if (request.method === 'GET' && url.pathname === '/data/warehouse') {
    const company = url.searchParams.get('company')?.trim() || '';
    if (!company || company.length > 250) return send(response, 400, { error: 'Müşteri adı geçersiz.' });
    const rows = await queryAutomaticOrders([
      { field: 'FirmaAdi', lookup: 'exact', value: company },
      { field: 'BulunduguYer', lookup: 'in', value: ['DEPO', 'SEVKIYAT'] },
      { field: 'Kg', lookup: 'gt', value: 0 },
    ]);
    return send(response, 200, { data: rows });
  }

  if (request.method === 'GET' && url.pathname === '/data/open-orders') {
    const company = url.searchParams.get('company')?.trim() || '';
    if (!company || company.length > 250) return send(response, 400, { error: 'Müşteri adı geçersiz.' });
    const rows = await queryAutomaticOrders([
      { field: 'FirmaAdi', lookup: 'exact', value: company },
    ]);
    return send(response, 200, { data: rows });
  }

  if (request.method === 'POST' && url.pathname === '/data/positions') {
    const body = await readBody(request);
    const cards = body?.cards;
    if (!Array.isArray(cards) || cards.length < 1 || cards.length > 100 || !cards.every(card => typeof card === 'string' && /^\d{1,12}$/.test(card))) {
      return send(response, 400, { error: 'KartNo listesi geçersiz.' });
    }
    const rows = await queryOrders([...positionFields, 'GirenAdet'], [{ field: 'KartNo', lookup: 'in', value: [...new Set(cards.map(Number))] }]);
    return send(response, 200, { data: await loadOrderBalances(rows, true) });
  }

  send(response, 404, { error: 'Kaynak bulunamadı.' });
}

const port = Number(process.env.SEVKIYAT_PORT || 4173);
http.createServer((request, response) => {
  handle(request, response).catch(error => {
    const message = error.message.startsWith('Arslan API') ? error.message : 'Arslan API bağlantısı kurulamadı.';
    if (!response.headersSent) send(response, 502, { error: message });
  });
}).listen(port, '127.0.0.1', () => console.log(`Sevkiyat Planlama    http://127.0.0.1:${port}`));
