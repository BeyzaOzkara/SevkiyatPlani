import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from './api.mjs';
import { ShipmentData as D } from './data.mjs';
import { Dialog, FormError, Icon } from './ui.jsx';

function ComboBox({ id, label, value, onInput, onSelect, load, minChars = 0, disabled, required = true, showButton, columns, renderOption, optionValue, optionClass, selected, ...inputProps }) {
  const input = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [active, setActive] = useState(-1);
  const [result, setResult] = useState(null);
  const [placement, setPlacement] = useState({ above: false, height: 190 });
  const term = value.trim();
  const open = expanded && !disabled && term.length >= minChars;
  const currentResult = result?.term === term && result.load === load ? result : null;
  const matches = currentResult?.options || [];
  const listId = `${id}-options`;

  useLayoutEffect(() => {
    if (!open) return;
    const field = input.current;
    const dialog = field.closest('dialog');
    const preferred = columns ? 208 : 190;
    function positionList() {
      const bounds = field.getBoundingClientRect();
      const dialogBounds = dialog.getBoundingClientRect();
      const above = bounds.top - Math.max(dialogBounds.top, 0) - 11;
      const below = Math.min(dialogBounds.bottom, window.innerHeight) - bounds.bottom - 11;
      const openAbove = below < preferred && above > below;
      setPlacement({ above: openAbove, height: Math.max(44, Math.min(preferred, openAbove ? above : below)) });
    }
    positionList();
    dialog.addEventListener('scroll', positionList);
    window.addEventListener('resize', positionList);
    return () => {
      dialog.removeEventListener('scroll', positionList);
      window.removeEventListener('resize', positionList);
    };
  }, [open, columns]);

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const options = await load(term, request.signal);
        if (!request.signal.aborted) setResult({ term, load, options });
      } catch (error) {
        if (!request.signal.aborted) setResult({ term, load, options: [], error: error.message });
      }
    }, 160);
    return () => { clearTimeout(timer); request.abort(); };
  }, [open, load, term]);

  function close() {
    setExpanded(false);
    setActive(-1);
  }

  function choose(item) {
    input.current.focus();
    onSelect(item);
    close();
  }

  function handleKeys(event) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && term.length >= minChars) {
      event.preventDefault();
      setExpanded(true);
      if (!matches.length) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next = ((active < 0 && delta < 0 ? 0 : active) + delta + matches.length) % matches.length;
      setActive(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: 'nearest' });
    }
    if (event.key === 'Enter' && open && matches[active]) {
      event.preventDefault();
      choose(matches[active]);
    }
  }

  return <div className={`field autocomplete${showButton ? ' kart-field' : ''}`} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) close();
  }}>
    <label htmlFor={id}>{label}</label>
    <div className={`combo-input${showButton ? ' has-toggle' : ''}`}>
      <input {...inputProps} id={id} ref={input} value={value} disabled={disabled} required={required} autoComplete="off" role="combobox"
        aria-autocomplete="list" aria-controls={listId} aria-expanded={open}
        aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
        onFocus={() => { if (!selected || showButton) setExpanded(true); }} onKeyDown={handleKeys}
        onChange={event => { onInput(event.target.value); setExpanded(true); setActive(-1); setResult(null); }}/>
      {showButton && <button className="icon-button combo-toggle" type="button" aria-label="KartNo listesini aç veya kapat" aria-controls={listId}
        aria-expanded={open} disabled={disabled} onPointerDown={event => event.preventDefault()} onClick={() => {
          if (open) close(); else { input.current.focus(); setExpanded(true); }
        }}><Icon name="chevronDown"/></button>}
      <div className={`options${columns ? ' order-options' : ''}${placement.above ? ' options-up' : ''}`} style={{ maxHeight: placement.height }} hidden={!open}>
        {columns && matches.length > 0 && <div className="order-option-columns" aria-hidden="true">{columns.map(column => <span key={column}>{column}</span>)}</div>}
        <div id={listId} role="listbox" aria-label={`${label} sonuçları`}>
          {matches.map((item, optionIndex) => <button className={`option${columns ? ' order-option-columns' : ''}${optionClass?.(item) || ''}`} type="button" role="option"
            key={optionValue(item)} id={`${listId}-${optionIndex}`} aria-selected={optionIndex === active} tabIndex={-1}
            onPointerDown={event => event.preventDefault()} onClick={() => choose(item)}>{renderOption(item)}</button>)}
        </div>
        {matches.length === 0 && <div className="option-message" role="status">{currentResult ? currentResult.error || 'Eşleşme bulunamadı.' : 'Aranıyor…'}</div>}
      </div>
    </div>
  </div>;
}

const emptyOrder = id => ({ id, kartNo: '', mode: 'Min', quantity: '', unit: 'kg' });
const hasOrderInput = order => !!(order.kartNo || order.quantity.trim());
const cardPattern = /^\d{1,12}$/;
const normalizeCardNo = value => value.replace(/^0+(?=\d)/, '');
const maxOrders = 100;
const orderColumns = ['KartNo', 'ProfilNo', 'Yüzey özelliği', 'Sipariş boyu', 'Sipariş kg'];

function orderLabel(card) {
  return <><strong title={card.siparisDurum || undefined}>{card.kartNo}</strong><span>{card.profilNo || '—'}</span><span>{card.yuzeyOzelligi || '—'}</span>
    <span>{card.siparismm == null ? '—' : `${D.format(card.siparismm)} mm`}</span>
    <span>{card.siparisKg == null ? '—' : `${D.format(card.siparisKg)} kg`}</span></>;
}

function quantityInput(card, unit) {
  const quantity = D.orderQuantity(card, unit);
  return quantity == null ? '' : D.format(quantity);
}

export function PlanDialog({ source, date, plan, onClose, onFill, onSave }) {
  const editing = !!plan;
  const [customerValue, setCustomerValue] = useState(plan?.company || '');
  const [company, setCompany] = useState(plan?.company || '');
  const previousCustomer = useRef(company);
  const excludedCards = useRef(new Set());
  const [orders, setOrders] = useState(() => {
    if (!plan) return [emptyOrder(1)];
    const legacyOrders = plan.shippedAt ? [] : plan.warehouse.orders;
    return [...plan.orders, ...legacyOrders].map((order, index) => ({
      id: index + 1, kartNo: order.kartNo, mode: order.mode ?? 'Tam', unit: order.unit, quantity: D.format(order.quantity),
      card: order.card, sonTermin: order.sonTermin,
    }));
  });
  const rowSequence = useRef(orders.length);
  const [saving, setSaving] = useState(false);
  const [filling, setFilling] = useState(false);
  const [error, setError] = useState('');
  const [fillFeedback, setFillFeedback] = useState('');
  const busy = saving || filling;
  const enteredOrders = orders.filter(hasOrderInput);
  const plannedWeights = enteredOrders.map(order => {
    const quantity = D.parseQuantity(order.quantity);
    return Number.isFinite(quantity) ? D.toPlannedKg(quantity, order.unit, order.card) : null;
  });
  const plannedKg = plannedWeights.every(weight => weight != null) ? plannedWeights.reduce((total, weight) => total + weight, 0) : null;

  const searchCustomers = useCallback(async (term, signal) => {
    if (source === 'demo') return D.demoCompanies.filter(name => D.normalize(name).includes(D.normalize(term)));
    const result = await api(`/data/customers?${new URLSearchParams({ q: term })}`, { signal });
    return result.data;
  }, [source]);

  const searchCards = useCallback(async (term, signal) => {
    if (!company || !/^\d{0,12}$/.test(term)) return [];
    if (source === 'demo') return (D.demoCards.get(company) || []).filter(item => !D.isClosedOrder(item) && item.kartNo.startsWith(term));
    const result = await api(`/data/orders?${new URLSearchParams({ company, q: term })}`, { signal });
    return result.data;
  }, [source, company]);

  function updateOrder(id, changes) {
    setFillFeedback('');
    setOrders(items => items.map(item => item.id === id ? { ...item, ...changes } : item));
  }

  function selectCustomer(name) {
    if (previousCustomer.current !== name) {
      excludedCards.current.clear();
      setOrders([emptyOrder(++rowSequence.current)]);
      setFillFeedback('');
    }
    previousCustomer.current = name;
    setCompany(name);
    setCustomerValue(name);
  }

  function readDraft(form) {
    const fields = new FormData(form);
    const targetMin = D.parseQuantity(fields.get('target-min'));
    const targetMax = D.parseQuantity(fields.get('target-max'));
    const requested = enteredOrders.map(({ kartNo, mode, unit, quantity, card, sonTermin }) => ({
      kartNo: normalizeCardNo(kartNo), mode, unit, quantity: D.parseQuantity(quantity),
      ...(card ? { card } : {}), ...(sonTermin ? { sonTermin } : {}),
    }));
    if (!company) throw new Error('Listeden bir müşteri seçin.');
    if (!Number.isFinite(targetMin) || !Number.isFinite(targetMax) || targetMin > targetMax) {
      throw new Error('Geçerli bir kg aralığı girin. Alt sınır üst sınırdan büyük olamaz.');
    }
    if (requested.some(order => !cardPattern.test(order.kartNo) || !Number.isFinite(order.quantity) || (order.unit === 'adet' && !Number.isInteger(order.quantity)))) {
      throw new Error('Her satır için geçerli bir KartNo ve miktar girin. Adet biriminde tam sayı kullanın.');
    }
    if (new Set(requested.map(order => order.kartNo)).size !== requested.length) {
      throw new Error('Aynı KartNo bir planda yalnızca bir kez yer alabilir.');
    }
    return { company, date: plan?.date ?? fields.get('shipment-date'), targetMin, targetMax, orders: requested };
  }

  async function fill(form) {
    if (busy) return;
    setError('');
    setFillFeedback('');
    try {
      const draft = readDraft(form);
      setFilling(true);
      const suggested = await onFill(draft, excludedCards.current);
      const additions = suggested.map(order => ({
        ...order, quantity: Math.floor((order.quantity + 1e-7) * 1000) / 1000,
      })).filter(order => order.quantity > 0).slice(0, maxOrders - enteredOrders.length);
      if (!additions.length) {
        setFillFeedback('Kalan kapasiteye uygun kart bulunamadı.');
        return;
      }
      const rows = additions.map(order => ({
        id: ++rowSequence.current, kartNo: order.kartNo, mode: 'Tam', unit: order.unit,
        quantity: D.format(order.quantity), card: order.card, sonTermin: order.sonTermin,
      }));
      setOrders([...enteredOrders, ...rows]);
      setFillFeedback(`${D.format(rows.length)} kalem eklendi.`);
    } catch (failure) {
      setError(failure.message || 'Termine göre doldurma yapılamadı.');
    } finally {
      setFilling(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    try {
      const draft = readDraft(event.currentTarget);
      if (!draft.orders.length && !plan?.shippedAt) throw new Error('En az bir KartNo ekleyin.');
      setSaving(true);
      await onSave(draft);
    } catch (failure) {
      setError(failure.message || 'Plan kaydedilemedi.');
      setSaving(false);
    }
  }

  return <Dialog id={editing ? 'edit-orders-dialog' : 'new-dialog'} title={editing ? 'Sevkiyat kalemlerini düzenle' : 'Yeni sevkiyat planı'}
    icon={editing ? 'edit' : 'plus'} wide busy={busy} onClose={onClose} onSubmit={submit}
    detail={editing ? `${plan.company} · ${D.dateLabel(plan.date)}` : 'Müşteriyi, sevkiyat gününü ve gönderilecek siparişleri seçin.'}
    footer={<><button className="button secondary" type="button" disabled={busy} onClick={onClose}>Vazgeç</button><button className="button primary" type="submit" disabled={busy}><Icon name="check"/>{saving ? 'Kaydediliyor…' : editing ? 'Değişiklikleri kaydet' : 'Planı kaydet'}</button></>}>
    <fieldset className="plan-editor" disabled={busy}>
    <div className="form-grid plan-fields">
      {!editing && <>
      <ComboBox id="customer-search" label="Müşteri adı" value={customerValue} selected={!!company} minChars={3} maxLength={120}
        placeholder="En az 3 karakter girin" data-initial-focus load={searchCustomers} onSelect={selectCustomer}
        onInput={value => { setCompany(''); setCustomerValue(value); }} optionValue={name => name} renderOption={name => name}/>
      <div className="field"><label htmlFor="shipment-date">Sevkiyat tarihi</label><input id="shipment-date" name="shipment-date" type="date" defaultValue={date} required/></div>
      </>}
      <fieldset className="field target-field" onChange={() => setFillFeedback('')}><legend>Hedeflenen sevkiyat ağırlığı</legend><div className="target-inputs">
        <div className="with-unit"><input id="target-min" name="target-min" inputMode="decimal" aria-label="En düşük ağırlık (kg)" placeholder="10.000"
          defaultValue={editing ? D.format(plan.targetMin) : undefined} required/><span>kg</span></div>
        <span className="target-dash">–</span>
        <div className="with-unit"><input id="target-max" name="target-max" inputMode="decimal" aria-label="En yüksek ağırlık (kg)" placeholder="20.000"
          defaultValue={editing ? D.format(plan.targetMax) : undefined} required/><span>kg</span></div>
      </div></fieldset>
    </div>
    <FormError message={error}/>
    <section className="order-section" aria-labelledby="order-title">
      <div className="section-heading"><div><h3 id="order-title">Siparişler</h3>
        <p role="status">{enteredOrders.length ? `${D.format(enteredOrders.length)} kalem${plannedKg == null ? '' : ` · ${D.format(plannedKg)} kg planlandı`}` : 'Henüz kalem eklenmedi.'}</p></div>
        <div className="order-actions">
        {!plan?.shippedAt && <button className="button secondary small" type="button" disabled={enteredOrders.length >= maxOrders}
          onClick={event => fill(event.currentTarget.form)}><Icon name="clock"/>{filling ? 'Hesaplanıyor…' : 'Termine Göre Doldur'}</button>}
        <button className="button secondary small" type="button" id="add-order" disabled={orders.length >= maxOrders} onClick={() => {
          const id = ++rowSequence.current;
          setOrders(items => [...items, emptyOrder(id)]);
          if (company) requestAnimationFrame(() => document.getElementById(`kart-${id}`)?.focus());
        }}><Icon name="plus"/>KartNo ekle</button>
        </div>
      </div>
      {fillFeedback && <p className="fill-feedback" role="status">{fillFeedback}</p>}
      {plan?.warehouseFill && !plan.shippedAt && plan.warehouse.issue && <p className="fill-feedback">Önceki otomatik kalemler yüklenemedi. Kalemleri yeniden getirmek için Termine Göre Doldur’u seçin.</p>}
      <div className="order-rows" id="order-rows">{orders.map(order => <div className={`order-row${D.orderStatusClass(order.card)}`} key={order.id}>
        <ComboBox id={`kart-${order.id}`} label="KartNo" value={order.kartNo} load={searchCards} showButton columns={orderColumns}
          disabled={!company} required={hasOrderInput(order)} optionValue={item => item.kartNo} renderOption={orderLabel}
          optionClass={D.orderStatusClass} inputMode="numeric" maxLength={12}
          placeholder={company ? 'KartNo girin veya seçin' : 'Önce müşteriyi seçin'}
          onInput={value => updateOrder(order.id, { kartNo: value.replace(/\D/g, ''), card: undefined, sonTermin: undefined })}
          onSelect={item => updateOrder(order.id, { kartNo: item.kartNo, card: item, quantity: quantityInput(item, order.unit), sonTermin: undefined })}/>
        <div className="field"><label htmlFor={`mode-${order.id}`}>Tür</label><select id={`mode-${order.id}`} value={order.mode}
          onChange={event => updateOrder(order.id, { mode: event.target.value })}><option>Min</option><option>Max</option><option>Tam</option></select></div>
        <div className="field"><label htmlFor={`quantity-${order.id}`}>Miktar</label><input required={hasOrderInput(order)} id={`quantity-${order.id}`} value={order.quantity} inputMode="decimal"
          placeholder="0" onChange={event => updateOrder(order.id, { quantity: event.target.value })}/></div>
        <div className="field"><label htmlFor={`unit-${order.id}`}>Birim</label><select id={`unit-${order.id}`} value={order.unit} onChange={event => {
          const unit = event.target.value;
          updateOrder(order.id, { unit, ...(order.card ? { quantity: quantityInput(order.card, unit) } : {}) });
        }}>
          <option value="kg">Kg</option><option value="adet">Adet</option></select></div>
        <button type="button" className="icon-button remove-order" aria-label={order.kartNo ? `${order.kartNo} KartNo satırını kaldır` : 'KartNo satırını kaldır'}
          onClick={() => {
            if (cardPattern.test(order.kartNo)) excludedCards.current.add(normalizeCardNo(order.kartNo));
            setFillFeedback('');
            setOrders(items => items.filter(item => item.id !== order.id));
          }}><Icon name="trash"/></button>
        {order.sonTermin && <p className="order-total-note">Termin {D.dateLabel(order.sonTermin)}</p>}
        {D.hasPartialShipment(order.card) && !plan?.shippedAt && <p className="order-total-note">
          Kalan {D.format(order.card.kalanAdet)} adet{order.card.kalanKg != null && ` · ${D.format(order.card.kalanKg)} kg`}
        </p>}
        {order.card && !order.quantity && !D.hasNoRemaining(order.card) && D.orderQuantity(order.card, order.unit) == null && <p className="order-total-note" role="status">Sipariş {order.unit} bilgisi alınamadı. Miktarı elle girin.</p>}
        {D.isClosedOrder(order.card) && !plan?.shippedAt && <p className="order-total-note closed-order-note">Kart KAPALI. Planı kaydetmek için kalemi çıkarın veya KartNo’yu değiştirin.</p>}
      </div>)}</div>
    </section>
    </fieldset>
  </Dialog>;
}
