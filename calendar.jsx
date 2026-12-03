import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ShipmentData as D } from './data.mjs';
import { Icon, ShipmentStacks, StatusTag } from './ui.jsx';

function ShipmentPopover({ plan, anchor, edit, keepOpen, scheduleClose }) {
  const popover = useRef(null);
  useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect();
    const node = popover.current;
    const gridTop = Math.max(12, anchor.closest('.calendar-view').getBoundingClientRect().top + 4);
    const spaceAbove = rect.top - gridTop - 7;
    const spaceBelow = window.innerHeight - rect.bottom - 19;
    const desiredHeight = Math.min(450, node.scrollHeight + 2);
    const showAbove = spaceBelow < desiredHeight && spaceAbove > spaceBelow;
    node.style.maxHeight = `${Math.max(64, Math.min(desiredHeight, showAbove ? spaceAbove : spaceBelow))}px`;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - node.offsetWidth - 12));
    const top = showAbove ? rect.top - node.offsetHeight - 7 : rect.bottom + 7;
    node.style.left = `${left}px`;
    node.style.top = `${Math.max(gridTop, top)}px`;
  }, [anchor, plan]);

  return <div className={`plan-popover${edit ? ' pass-through' : ''}`} id="plan-popover" ref={popover} onPointerEnter={keepOpen} onPointerLeave={scheduleClose}>
    <div className="popover-header"><div><strong>{plan.company}</strong><small>{D.targetLabel(plan)} · {plan.orders.length + plan.warehouse.orders.length} KartNo</small></div><StatusTag status={plan.status}/></div>
    <ShipmentStacks plan={plan}/>
  </div>;
}

export function Calendar({ anchor, view, edit, filter, period, plans, blocked, onNavigate, onView, onToday, onNew, onDetail, onMove }) {
  const viewport = useRef(null);
  const gesture = useRef(null);
  const suppressedClick = useRef(null);
  const closeTimer = useRef(null);
  const [popover, setPopover] = useState(null);
  const [drag, setDrag] = useState(null);
  const monthly = view === 'month';
  const today = D.today();
  const activePlans = new Map();
  let count = 0;

  for (const plan of plans.values()) {
    if (plan.date < period.start || plan.date > period.end || (filter !== 'all' && plan.status !== filter)) continue;
    count += 1;
    if (!activePlans.has(plan.date)) activePlans.set(plan.date, []);
    activePlans.get(plan.date).push(plan);
  }
  for (const entries of activePlans.values()) entries.sort((a, b) => a.company.localeCompare(b.company, 'tr'));

  function keepOpen() { clearTimeout(closeTimer.current); }
  function hidePopover() { keepOpen(); setPopover(null); }
  function scheduleClose() { keepOpen(); closeTimer.current = setTimeout(() => setPopover(null), 160); }
  function showPopover(plan, button) {
    keepOpen();
    if (!gesture.current && !blocked) setPopover({ id: plan.id, button });
  }

  useEffect(() => {
    function close() { clearTimeout(closeTimer.current); setPopover(null); }
    function escape(event) { if (event.key === 'Escape') close(); }
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, { passive: true });
    document.addEventListener('keydown', escape);
    return () => {
      clearTimeout(closeTimer.current);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  useEffect(() => { setPopover(null); }, [anchor, view, filter, blocked]);

  function targetAt(x, y, sourceDate) {
    const target = document.elementsFromPoint(x, y).map(node => node.closest('[data-date]'))
      .find(node => node && viewport.current?.contains(node));
    const date = target?.dataset.date;
    return target && viewport.current.contains(target) && date !== sourceDate ? date : null;
  }

  function startGesture(event, plan) {
    if (!edit || plan.cancelledAt || event.button !== 0 || gesture.current) return;
    const button = event.currentTarget;
    suppressedClick.current = null;
    hidePopover();
    button.setPointerCapture(event.pointerId);
    gesture.current = { pointerId: event.pointerId, plan, button, startX: event.clientX, startY: event.clientY, active: false };
  }

  function moveGesture(event) {
    const current = gesture.current;
    if (!current || event.pointerId !== current.pointerId) return;
    const { clientX: x, clientY: y } = event;
    if (!current.active) {
      if (Math.hypot(x - current.startX, y - current.startY) < 6) return;
      current.active = true;
      hidePopover();
    }
    const box = viewport.current.getBoundingClientRect();
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
      if (x < box.left + 26) viewport.current.scrollLeft -= 20;
      if (x > box.right - 26) viewport.current.scrollLeft += 20;
    }
    setDrag({ plan: current.plan, x, y, date: targetAt(x, y, current.plan.date) });
  }

  function endGesture(event, cancelled = false) {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (current.button.hasPointerCapture(event.pointerId)) current.button.releasePointerCapture(event.pointerId);
    if (!current.active) return;
    setDrag(null);
    suppressedClick.current = current.plan.id;
    if (cancelled) return;
    const date = targetAt(event.clientX, event.clientY, current.plan.date);
    if (date) onMove(current.plan.id, date);
  }

  function shipment(plan, compact) {
    const movable = edit && !plan.cancelledAt;
    const description = `${plan.company}, ${D.targetLabel(plan)}, ${D.statuses[plan.status]}`;
    return <button type="button" key={plan.id} className={`shipment ${plan.status}${compact ? ' compact' : ''}${drag?.plan.id === plan.id ? ' dragging' : ''}`}
      data-plan={plan.id} data-movable={movable} draggable={false} aria-label={description} aria-describedby={popover?.id === plan.id && !blocked ? 'plan-popover' : undefined}
      onPointerEnter={event => { if (event.pointerType !== 'touch') showPopover(plan, event.currentTarget); }}
      onPointerLeave={scheduleClose} onFocus={event => { if (event.currentTarget.matches(':focus-visible')) showPopover(plan, event.currentTarget); }} onBlur={scheduleClose}
      onPointerDown={event => startGesture(event, plan)} onPointerMove={moveGesture} onPointerUp={endGesture}
      onPointerCancel={event => endGesture(event, true)} onLostPointerCapture={event => endGesture(event, true)}
      onClick={event => {
        if (event.detail !== 0 && suppressedClick.current === plan.id) { suppressedClick.current = null; return; }
        hidePopover();
        onDetail(plan.id);
      }}>
      <Icon name={plan.cancelledAt ? 'ban' : 'truck'}/><span><span className="shipment-title">{plan.company}</span>
        <span className="shipment-target">{plan.cancelledAt ? D.statuses.cancelled : D.targetLabel(plan)}</span></span>
    </button>;
  }

  function day(date, index) {
    const currentDay = date === today;
    const number = Number(date.slice(-2));
    const dayNumber = <time className="day-number" dateTime={date} aria-current={currentDay ? 'date' : undefined}>{number}</time>;
    const addButton = <button className="icon-button day-add" type="button" aria-label={`${D.dateLabel(date)} için plan ekle`} onClick={() => onNew(date)}><Icon name="plus"/></button>;
    const entries = activePlans.get(date) || [];
    const stateClasses = `${currentDay ? ' today' : ''}${drag?.date === date ? ' drop-active' : ''}`;
    if (monthly) {
      const outside = date < period.start || date > period.end;
      return <div key={date} className={`day-cell${outside ? ' outside' : ''}${index % 7 >= 5 ? ' weekend' : ''}${stateClasses}`}
        data-date={date} role="group" aria-label={D.dateLabel(date)}>
        <div className="day-header">{dayNumber}{addButton}</div><div className="day-plans">{entries.map(plan => shipment(plan, entries.length > 1))}</div>
      </div>;
    }
    return <div key={date} className={`week-row${stateClasses}`} data-date={date} role="group" aria-label={D.dateLabel(date)}>
      <div className="week-date">{dayNumber}<span><strong>{D.dayNames[index]}</strong><small>{D.dateLabel(date, false)}</small></span></div>
      {entries.length ? <div className="week-plans">{entries.map(plan => shipment(plan, false))}</div> : <span className="empty-day">Plan yok</span>}{addButton}
    </div>;
  }

  const popoverPlan = popover && plans.get(popover.id);
  return <section className="calendar-panel" aria-labelledby="period-title">
    <div className="calendar-toolbar">
      <div className="period-heading"><div className="period-icon"><Icon name="calendar"/></div><h2 id="period-title">{monthly ? D.monthLabel(anchor) : D.weekLabel(period.start, period.end)}</h2></div>
      <div className="calendar-actions">
        <div className="date-controls">
          <button className="icon-button" type="button" aria-label={monthly ? 'Önceki ay' : 'Önceki hafta'} onClick={() => onNavigate(-1)}><Icon name="chevronLeft"/></button>
          <button className="today-button" type="button" onClick={onToday}>Bugün</button>
          <button className="icon-button" type="button" aria-label={monthly ? 'Sonraki ay' : 'Sonraki hafta'} onClick={() => onNavigate(1)}><Icon name="chevronRight"/></button>
        </div>
        <div className="segments" role="group" aria-label="Takvim görünümü">
          <button type="button" aria-pressed={!monthly} onClick={() => onView('week')}><Icon name="list"/>Haftalık</button>
          <button type="button" aria-pressed={monthly} onClick={() => onView('month')}><Icon name="grid"/>Aylık</button>
        </div>
      </div>
    </div>
    {edit && <div className="edit-note"><Icon name="edit"/><span>Tarihi değiştirmek için bir planı başka bir güne sürükleyin veya planı açıp <strong>Tarih değiştir</strong> seçeneğini kullanın.</span></div>}
    <div className="calendar-view" id="calendar-view" ref={viewport} onScroll={hidePopover}>
      {monthly ? <div className="month-grid" style={{ '--week-count': period.days.length / 7 }}>
        {D.dayNames.map(name => <div key={name} className="weekday">{name}</div>)}{period.days.map(day)}
      </div> : <div className="week-grid">{period.days.map(day)}</div>}
    </div>
    <footer className="calendar-footer"><span id="calendar-count">{D.format(count)} sevkiyat planı</span>
      <div className="legend" aria-label="Durum renkleri">{Object.entries(D.statuses).map(([status, label]) => <span key={status}><i className={status}/>{label}</span>)}</div>
    </footer>
    {popoverPlan && popover.button.isConnected && !blocked && !drag && <ShipmentPopover plan={popoverPlan} anchor={popover.button} edit={edit} keepOpen={keepOpen} scheduleClose={scheduleClose}/>}
    {drag && <div className={`drag-preview ${drag.plan.status}`} style={{ left: drag.x, top: drag.y }} aria-hidden="true"><Icon name="truck"/>{drag.plan.company}</div>}
  </section>;
}
