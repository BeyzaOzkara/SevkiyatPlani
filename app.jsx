import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, loadPositions, loadFillCandidates } from './api.mjs';
import { Calendar } from './calendar.jsx';
import { ShipmentData as D } from './data.mjs';
import { PlanDialog } from './plan-dialog.jsx';
import { Dialog, FormError, Icon, ShipmentStacks, StatusTag } from './ui.jsx';
import './style.css';

const storagePrefix = 'sevkiyat-planlama:v1:';
const planKey = source => `${storagePrefix}${source}`;
const sourceKey = `${storagePrefix}source`;
const demoIndex = D.indexRows(D.demoRows);
const demoPlans = D.createDemoPlans(D.today());
const editSignature = plan => JSON.stringify([plan.targetMin, plan.targetMax, !!plan.warehouseFill, plan.orders]);
const fillKey = plan => JSON.stringify([plan.company, plan.orders.length === 0]);
const moveReasons = [
  'ÖDEME BEKLENİYOR', 'ARAÇ BEKLENİYOR', 'EKSTRÜZYON BEKLENİYOR', 'KALIP BEKLENİYOR',
  'PAKETLEME BEKLENİYOR', 'BOYA BEKLENİYOR', 'ELOKSAL BEKLENİYOR', 'MEKANİK İŞLEM BEKLENİYOR',
].sort((a, b) => a.localeCompare(b, 'tr-TR'));

function storedSource() {
  try { return localStorage.getItem(sourceKey) === 'live' ? 'live' : 'demo'; } catch { return 'demo'; }
}

function readPlans(source) {
  try {
    const plans = JSON.parse(localStorage.getItem(planKey(source)) || 'null');
    if (Array.isArray(plans)) return plans;
  } catch { /* Example data can still be shown if local storage is unavailable. */ }
  return source === 'demo' ? demoPlans : [];
}

function DetailDialog({ plan, edit, stale, fillError, onClose, onMove, onEditOrders, onResolve }) {
  const [confirming, setConfirming] = useState(null);
  const [error, setError] = useState('');
  const cancelButton = useRef(null);
  useEffect(() => { if (confirming) cancelButton.current?.focus(); }, [confirming]);
  const canShip = edit && plan.status === 'ready' && !stale;
  const canEdit = edit && !plan.cancelledAt;
  const canCancel = canEdit && !plan.shippedAt;
  const cancelling = confirming === 'cancel';
  const showConfirm = cancelling ? canCancel : confirming === 'ship' && canShip;
  const activeWarehouse = plan.warehouseFill && !plan.cancelledAt && !plan.shippedAt;
  const automaticPlan = plan.orders.length === 0;
  const warehouseMessage = {
    'unknown-weight': 'Seçili adet kalemlerinden birinin kg karşılığı bulunamadı.',
    unavailable: fillError || (automaticPlan ? 'Müşterinin açık siparişleri alınamadı.' : 'Müşterinin depo ve sevkiyat stokları alınamadı.'),
  }[plan.warehouse.issue];

  return <Dialog id="detail-dialog" title="Sevkiyat ayrıntısı" detail={D.dateLabel(plan.date)} icon="truck" wide onClose={onClose}
    footer={<><button type="button" className="button secondary" onClick={onClose}>Kapat</button>
      {canEdit && !showConfirm && <button type="button" className="button secondary" onClick={onMove}><Icon name="calendar"/>Tarih değiştir</button>}
      {canEdit && !showConfirm && <button type="button" className="button secondary" onClick={onEditOrders}><Icon name="edit"/>Kalemleri düzenle</button>}
      {canCancel && !showConfirm && <button type="button" className="button danger-outline" onClick={() => setConfirming('cancel')}><Icon name="ban"/>Sevkiyat İptal</button>}
      {showConfirm && <>
        <button type="button" className="button secondary" ref={cancelButton} onClick={() => setConfirming(null)}>Vazgeç</button>
        <button type="button" className={`button ${cancelling ? 'danger' : 'primary'}`} aria-describedby="shipment-confirm" onClick={() => {
          try { onResolve(confirming); setConfirming(null); } catch (failure) { setError(failure.message); }
        }}><Icon name={cancelling ? 'ban' : 'check'}/>{cancelling ? 'İptali onayla' : 'Sevk edildi olarak işaretle'}</button>
      </>}
      {canShip && !showConfirm && <button type="button" className="button primary" onClick={() => setConfirming('ship')}><Icon name="check"/>Sevki onayla</button>}</>}>
    <div className="detail-summary"><div><strong className="detail-company">{plan.company}</strong><p>Hedef {D.targetLabel(plan)}</p></div><StatusTag status={plan.status}/></div>
    <div className="plan-amounts"><div><span>Sevke hazır</span><strong>{D.format(plan.readyKg)} kg</strong></div>
      <div><span>Hesaba katılan stok</span><strong>{D.format(plan.pickedKg)} kg</strong></div></div>
    {activeWarehouse && <div className="warehouse-summary">
      <strong>{automaticPlan ? 'Termine göre otomatik plan' : 'Otomatik depo dolumu'}</strong>
      {warehouseMessage ? <span>{warehouseMessage}</span> : <span>
        {automaticPlan && plan.warehouseKg > 0 && `${D.format(plan.warehouse.orders.length)} sipariş · `}
        {automaticPlan && plan.warehouseKg === 0 ? 'Kalan miktarı hedefe sığan uygun sipariş bulunamadı.' : `${D.format(plan.warehouseKg)} kg ${automaticPlan ? 'planlandı' : 'eklendi'}`}
        {plan.warehouse.remaining > 0 && ` · ${D.format(plan.warehouse.remaining)} kg kapasite kaldı`}
      </span>}
    </div>}
    <ShipmentStacks plan={plan}/>
    {plan.moves.length > 0 && <section className="detail-section history-section"><h3>Tarih değişiklikleri</h3><ul className="history-list">
      {[...plan.moves].reverse().map((move, index) => <li key={`${move.at}-${index}`}><strong>{D.dateLabel(move.from)} → {D.dateLabel(move.to)}</strong><div>{move.reason}</div></li>)}
    </ul></section>}
    {showConfirm && <p className={`shipment-confirm${cancelling ? ' cancel-confirm' : ''}`} id="shipment-confirm">
      {cancelling ? 'Bu sevkiyat planını iptal etmek istiyor musunuz?' : 'Bu planı sevk edildi olarak işaretlemek istiyor musunuz?'}
    </p>}
    <FormError message={error}/>
  </Dialog>;
}

function MoveDialog({ plan, target, onClose, onSave }) {
  const [error, setError] = useState('');
  function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const date = fields.get('date');
    const reason = fields.get('reason');
    if (!moveReasons.includes(reason)) { setError('Listeden bir değişiklik sebebi seçin.'); document.getElementById('move-reason').focus(); return; }
    if (date === plan.date) { setError('Mevcut tarihten farklı bir gün seçin.'); document.getElementById('move-date').focus(); return; }
    try { onSave(date, reason); } catch (failure) { setError(failure.message); }
  }

  return <Dialog id="move-dialog" title="Sevkiyat tarihini değiştir" detail={`${plan.company} · ${D.dateLabel(plan.date)}`} icon="calendar" onClose={onClose} onSubmit={submit}
    footer={<><button className="button secondary" type="button" onClick={onClose}>Vazgeç</button><button className="button primary" type="submit">Tarihi güncelle</button></>}>
    <div className="move-fields">
      <div className="field"><label htmlFor="move-date">Yeni sevkiyat tarihi</label><input id="move-date" name="date" type="date" required defaultValue={target}
        data-initial-focus={target === plan.date ? '' : undefined}/></div>
      <div className="field"><label htmlFor="move-reason">Değişiklik sebebi</label><select id="move-reason" name="reason" required defaultValue=""
        data-initial-focus={target !== plan.date ? '' : undefined}>
        <option value="" disabled>Sebep seçin</option>
        {moveReasons.map(reason => <option key={reason}>{reason}</option>)}
      </select></div>
      <FormError message={error}/>
    </div>
  </Dialog>;
}

function SourceDialog({ live, connected, onClose, onDemo, onSync }) {
  const synced = connected && live.updatedAt?.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
  return <Dialog id="source-dialog" title="Veri kaynağı" detail="View051_ProsesDepoListesi" icon="database" onClose={onClose} busy={live.busy}
    footer={<>{connected && <button className="button secondary" type="button" disabled={live.busy} onClick={onDemo}>Örnek veriye dön</button>}
      <button className="button primary" type="button" disabled={live.busy} onClick={onSync}><Icon name="refresh"/>{live.busy ? 'Bağlanıyor…' : connected ? 'Canlı veriyi yenile' : 'Canlı veriyi al'}</button></>}>
    <div className="source-summary">
      <p>{connected ? 'Müşteriler, KartNo ve profil pozisyonları Arslan API’den alınır.' : 'Takvim şu anda örnek müşterileri ve planları gösteriyor.'}</p>
      <p>Sevkiyat planları ve tarih değişiklikleri bu tarayıcıda saklanır.</p>
      {synced && <p>Son güncelleme {synced}.</p>}
      <FormError message={live.error}/>
    </div>
  </Dialog>;
}

const metricIcons = { all: 'calendar', planned: 'clock', ready: 'box', shipped: 'checkCircle', cancelled: 'ban' };

function App() {
  const [source, setSource] = useState(storedSource);
  const [plans, setPlans] = useState(() => readPlans(source));
  const [live, setLive] = useState(() => ({ index: new Map(), warehouse: new Map(), error: '', updatedAt: null, busy: false }));
  const [anchor, setAnchor] = useState(D.today);
  const [view, setView] = useState('month');
  const [edit, setEdit] = useState(false);
  const [filter, setFilter] = useState('all');
  const [modal, setModal] = useState(null);
  const [notice, setNotice] = useState('');
  const noticeTimer = useRef(null);
  const syncing = useRef(false);
  const period = D.period(anchor, view);
  const index = source === 'live' ? live.index : demoIndex;
  const measured = useMemo(() => new Map(plans.map(plan => [plan.id, D.measure(plan, index,
    source === 'demo' ? demoIndex : live.warehouse.get(fillKey(plan))?.rows)])), [plans, index, source, live.warehouse]);
  const selected = measured.get(modal?.id);
  const totals = Object.fromEntries(['all', ...Object.keys(D.statuses)].map(status => [status, { count: 0, kg: 0, incomplete: false }]));
  for (const plan of measured.values()) {
    if (plan.date < period.start || plan.date > period.end) continue;
    for (const total of [totals.all, totals[plan.status]]) {
      total.count += 1;
      total.kg += plan.plannedKg;
      total.incomplete ||= plan.incompleteWeight;
    }
  }

  function notify(message) {
    clearTimeout(noticeTimer.current);
    setNotice(message);
    noticeTimer.current = setTimeout(() => setNotice(''), 5500);
  }

  function persist(next) {
    try { localStorage.setItem(planKey(source), JSON.stringify(next)); } catch { throw new Error('Plan tarayıcıya kaydedilemedi.'); }
    setPlans(next);
  }

  function switchSource(next) {
    try { localStorage.setItem(sourceKey, next); } catch { /* Source remains usable for this session. */ }
    setSource(next);
    setPlans(readPlans(next));
  }

  async function syncLive(closeDialog = true) {
    if (syncing.current) return;
    syncing.current = true;
    setLive(previous => ({ ...previous, busy: true, error: '' }));
    try {
      const livePlans = readPlans('live');
      const cards = livePlans.flatMap(plan => plan.orders.map(order => order.kartNo));
      const fillPlans = new Map(livePlans.filter(plan => plan.warehouseFill && !plan.cancelledAt && !plan.shippedAt).map(plan => [fillKey(plan), plan]));
      if (!cards.length) await api('/data/status');
      const [latest, warehouses] = await Promise.all([
        loadPositions(cards),
        Promise.all([...fillPlans].map(async ([key, plan]) => {
          try { return [key, { rows: await loadFillCandidates(plan) }]; }
          catch (error) { return [key, { error: error.message }]; }
        })),
      ]);
      setLive(previous => {
        const next = new Map(previous.index);
        for (const card of cards) next.delete(card);
        for (const [card, rows] of latest) next.set(card, rows);
        return { ...previous, index: next, warehouse: new Map([...previous.warehouse, ...warehouses]), updatedAt: new Date() };
      });
      switchSource('live');
      if (closeDialog) setModal(null);
      notify(warehouses.some(([, stock]) => stock.error) ? 'Pozisyonlar güncellendi. Bazı otomatik plan verileri alınamadı.' : 'Canlı veriler güncellendi.');
    } catch (error) {
      setLive(previous => ({ ...previous, error: error.message || 'Canlı veriler güncellenemedi.' }));
      if (!closeDialog) notify(error.message);
    } finally {
      syncing.current = false;
      setLive(previous => ({ ...previous, busy: false }));
    }
  }

  useEffect(() => {
    if (storedSource() === 'live') syncLive(false);
    return () => clearTimeout(noticeTimer.current);
  }, []);

  useEffect(() => {
    function storageChanged(event) { if (event.key === planKey(source)) setPlans(readPlans(source)); }
    window.addEventListener('storage', storageChanged);
    return () => window.removeEventListener('storage', storageChanged);
  }, [source]);

  async function checkCards(orders, company, existingCards = new Set()) {
    const positions = source === 'live' ? await loadPositions(orders.map(order => order.kartNo)) : demoIndex;
    for (const order of orders) {
      const rows = (positions.get(order.kartNo) || []).filter(row => D.normalize(row.FirmaAdi) === D.normalize(company));
      if (rows.some(row => D.isClosedOrder({ siparisDurum: row.SiparisDurum })) || (!rows.length && D.isClosedOrder(order.card))) {
        throw new Error(`${order.kartNo} numaralı kart KAPALI olduğu için plana alınamaz.`);
      }
      if (!existingCards.has(order.kartNo) && (rows.some(row => row.KalanAdet === 0) || (!rows.length && D.hasNoRemaining(order.card)))) {
        throw new Error(`${order.kartNo} numaralı kartta sevk edilecek miktar kalmamış.`);
      }
      if (!rows.length && !existingCards.has(order.kartNo)) throw new Error(`${order.kartNo} KartNo seçilen müşteri için bulunamadı.`);
    }
    return positions;
  }

  async function previewFill(fields, excludedCards) {
    const [positions, stock] = await Promise.all([
      checkCards(fields.orders, fields.company),
      source === 'live' ? loadFillCandidates(fields) : demoIndex,
    ]);
    const available = new Map(stock);
    for (const card of excludedCards) available.delete(card);
    const { warehouse } = D.measure({ ...fields, warehouseFill: true }, positions, available);
    if (warehouse.issue === 'unknown-weight') throw new Error('Seçili adet kalemlerinden birinin kg karşılığı bulunamadı.');
    return warehouse.orders;
  }

  function mergeStock(positions) {
    if (source !== 'live') return;
    setLive(previous => ({ ...previous, index: new Map([...previous.index, ...positions]) }));
  }

  async function savePlan(fields) {
    const positions = await checkCards(fields.orders, fields.company);
    const plan = { ...fields, id: crypto.randomUUID(), moves: [], shippedAt: null };
    persist([...readPlans(source), plan]);
    mergeStock(positions);
    setModal(null);
    setAnchor(plan.date);
    setFilter('all');
    notify('Sevkiyat planı kaydedildi.');
  }

  function startOrdersEdit(id) {
    const plan = readPlans(source).find(item => item.id === id);
    if (edit && plan && !plan.cancelledAt) setModal({ type: 'edit-orders', id, originalOrders: plan.orders, signature: editSignature(plan), shipped: !!plan.shippedAt });
  }

  async function saveOrders({ company, orders, targetMin, targetMax }) {
    const originalCards = new Set(modal.originalOrders.map(order => order.kartNo));
    const checkedOrders = modal.shipped ? orders.filter(order => !originalCards.has(order.kartNo)) : orders;
    const positions = await checkCards(checkedOrders, company, originalCards);
    const current = readPlans(source);
    const plan = current.find(item => item.id === modal.id);
    if (!edit || !plan || plan.cancelledAt || !!plan.shippedAt !== modal.shipped || editSignature(plan) !== modal.signature) {
      throw new Error('Sevkiyat planı değişti. Planı yeniden açıp tekrar deneyin.');
    }
    const updated = { ...plan, orders, targetMin, targetMax, warehouseFill: !!plan.shippedAt && plan.warehouseFill };
    persist(current.map(item => item.id === plan.id ? updated : item));
    mergeStock(positions);
    setModal({ type: 'detail', id: plan.id });
    notify('Sevkiyat planı güncellendi.');
  }

  function startMove(id, target) {
    const plan = measured.get(id);
    if (edit && plan && !plan.cancelledAt) setModal({ type: 'move', id, target, from: plan.date });
  }

  function saveMove(date, reason) {
    const current = readPlans(source);
    const plan = current.find(item => item.id === modal.id);
    if (!plan || plan.cancelledAt || plan.date !== modal.from) throw new Error('Plan değişmiş olabilir. Planı yeniden açıp tekrar deneyin.');
    const moved = { ...plan, date, moves: [...plan.moves, { from: plan.date, to: date, reason, at: new Date().toISOString() }] };
    persist(current.map(item => item.id === plan.id ? moved : item));
    setModal(null);
    setAnchor(date);
    notify('Sevkiyat tarihi ve değişiklik sebebi kaydedildi.');
  }

  function resolveShipment(action) {
    const current = readPlans(source);
    const plan = current.find(item => item.id === modal.id);
    const cancel = action === 'cancel';
    if (!plan || plan.shippedAt || plan.cancelledAt || !edit) throw new Error('Planın güncel durumu bu işleme uygun değil.');
    const result = D.measure(plan, index, source === 'demo' ? demoIndex : live.warehouse.get(fillKey(plan))?.rows);
    if (!cancel && result.status !== 'ready') throw new Error('Planın güncel durumu sevk onayına uygun değil.');
    const resolved = { ...plan, [cancel ? 'cancelledAt' : 'shippedAt']: new Date().toISOString(),
      ...(plan.warehouseFill && { warehouseSnapshot: result.warehouse.orders }) };
    persist(current.map(item => item.id === plan.id ? resolved : item));
    if (filter !== 'all') setFilter(cancel ? 'cancelled' : 'shipped');
    notify(cancel ? 'Sevkiyat iptal edildi.' : 'Plan sevk edildi olarak işaretlendi.');
  }

  function navigate(direction) {
    if (view === 'week') { setAnchor(D.addDays(anchor, direction * 7)); return; }
    const date = D.addMonths(anchor, direction);
    const today = D.today();
    setAnchor(date === D.monthStart(today) ? today : date);
  }

  const today = D.today();
  const closeModal = () => setModal(null);
  const openNew = date => setModal({ type: 'new', date });
  return <>
    <header className="masthead"><div className="masthead-inner">
      <div className="brand"><span className="brand-icon"><Icon name="truck"/></span><span>Sevkiyat <span className="brand-light">Planlama</span></span></div>
      <button className={`source-button${source === 'live' ? ` live${live.error ? ' stale' : ''}` : ''}`} type="button" title="Veri kaynağını görüntüle"
        onClick={() => setModal({ type: 'source' })}><span className="source-dot"/><span>{source === 'live' ? 'Canlı veri' : 'Örnek veri'}</span><Icon name="chevronDown"/></button>
    </div></header>
    <main className="workspace">
      <section className="page-heading" aria-labelledby="page-title">
        <div><h1 id="page-title">Sevkiyat planı</h1><p className="page-description">Planları, sevke hazır miktarları ve tamamlanan gönderimleri takip edin.</p></div>
        <div className="page-actions">
          <button className="button secondary" id="edit-button" type="button" aria-pressed={edit} onClick={() => setEdit(!edit)}><Icon name="edit"/>{edit ? 'Düzenleme açık' : 'Düzenle'}</button>
          <button className="button primary" id="create-button" type="button" onClick={() => openNew(today >= period.start && today <= period.end ? today : anchor)}><Icon name="plus"/>Yeni plan</button>
        </div>
      </section>
      <section className="metrics" id="metrics" aria-label="Sevkiyat durumlarına göre filtrele">
        {Object.entries(totals).map(([status, { count, kg, incomplete }]) => <button className="metric" type="button" key={status} aria-pressed={filter === status}
          onClick={() => setFilter(filter === status ? 'all' : status)}><span className={`metric-icon ${status}`}><Icon name={metricIcons[status]}/></span>
          <span className="metric-body"><span className="metric-title">{status === 'all' ? 'Tüm planlar' : D.statuses[status]}</span>
            <span className="metric-totals">
              <strong className="metric-value" title={incomplete ? 'Bazı kalemlerin ağırlık bilgisi eksik.' : undefined}>
                {incomplete && kg === 0 ? '—' : `${incomplete ? '≥ ' : ''}${D.format(Math.round(kg))}`} <span>kg</span>
              </strong>
              <span className="metric-count">({D.format(count)} Sevkiyat)</span>
            </span>
          </span></button>)}
      </section>
      <Calendar anchor={anchor} view={view} edit={edit} filter={filter} period={period} plans={measured} blocked={!!modal}
        onNavigate={navigate} onView={setView} onToday={() => setAnchor(D.today())} onNew={openNew} onDetail={id => setModal({ type: 'detail', id })} onMove={startMove}/>
      <div className="announce" role="status" aria-live="polite">{notice}</div>
    </main>
    {modal?.type === 'new' && <PlanDialog source={source} date={modal.date} onClose={closeModal} onFill={previewFill} onSave={savePlan}/>}
    {modal?.type === 'detail' && selected && <DetailDialog plan={selected} edit={edit} stale={source === 'live' && (!!live.error || live.busy)}
      fillError={source === 'live' ? live.warehouse.get(fillKey(selected))?.error : null}
      onClose={closeModal} onMove={() => startMove(selected.id, selected.date)} onEditOrders={() => startOrdersEdit(selected.id)} onResolve={resolveShipment}/>}
    {modal?.type === 'edit-orders' && selected && <PlanDialog source={source} plan={selected}
      onClose={() => setModal({ type: 'detail', id: selected.id })} onFill={previewFill} onSave={saveOrders}/>}
    {modal?.type === 'move' && selected && <MoveDialog plan={selected} target={modal.target} onClose={closeModal} onSave={saveMove}/>}
    {modal?.type === 'source' && <SourceDialog live={live} connected={source === 'live'} onClose={closeModal} onDemo={() => {
      switchSource('demo'); setLive(previous => ({ ...previous, error: '' })); closeModal();
    }} onSync={() => syncLive()}/>}
  </>;
}

createRoot(document.getElementById('root')).render(<App/>);
