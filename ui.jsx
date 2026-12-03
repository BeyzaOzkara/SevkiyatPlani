import React, { useLayoutEffect, useRef } from 'react';
import { ShipmentData as D } from './data.mjs';

const paths = {
  truck: <><path d="M3 5h12v12H3zM15 9h4l3 4v4h-7M16 13h6"/><circle cx="7.5" cy="18" r="2.3" fill="var(--wheel-fill, white)"/><circle cx="18.5" cy="18" r="2.3" fill="var(--wheel-fill, white)"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m-13 5h2m4 0h2m-8 3h2"/></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
  list: <path d="M9 6h12M9 12h12M9 18h12M3 6h.01M3 12h.01M3 18h.01"/>,
  edit: <path d="m15 5 4 4M4 20l4.2-.9 12-12a1.6 1.6 0 0 0 0-2.3l-1-1a1.6 1.6 0 0 0-2.3 0l-12 12L4 20Z"/>,
  plus: <path d="M12 5v14M5 12h14"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  ban: <><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></>,
  chevronDown: <path d="m6 9 6 6 6-6"/>,
  chevronLeft: <path d="m15 6-6 6 6 6"/>,
  chevronRight: <path d="m9 6 6 6-6 6"/>,
  check: <path d="m5 12 4 4L19 6"/>,
  checkCircle: <><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  box: <path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5zM4 7.5l8 4.5 8-4.5M12 12v9M8 5.3l8 4.5"/>,
  database: <><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7"/></>,
  refresh: <path d="M20 7v5h-5M4 17v-5h5M6.1 8A7 7 0 0 1 17.5 5L20 9M4 15l2.5 4A7 7 0 0 0 17.9 16"/>,
  trash: <path d="M4 7h16m-10 4v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/>,
};

export function Icon({ name }) {
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export function StatusTag({ status }) {
  return <span className={`status-tag ${status}`}><Icon name={status === 'cancelled' ? 'ban' : 'truck'}/>{D.statuses[status]}</span>;
}

export function Dialog({ id, title, detail, icon, wide, busy, onClose, onSubmit, children, footer }) {
  const dialogRef = useRef(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    dialog.querySelector('[data-initial-focus]')?.focus();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  const content = <>
    <header className="dialog-header">
      <div className="dialog-icon"><Icon name={icon}/></div>
      <div><h2 id={`${id}-title`}>{title}</h2>{detail && <p>{detail}</p>}</div>
      <button className="icon-button close-dialog" type="button" aria-label="Kapat" disabled={busy} onClick={onClose}><Icon name="close"/></button>
    </header>
    <div className="dialog-body">{children}</div>
    <footer className="dialog-footer">{footer}</footer>
  </>;
  return <dialog id={id} className={`dialog${wide ? ' wide' : ''}`} ref={dialogRef} aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    {onSubmit ? <form onSubmit={onSubmit}>{content}</form> : content}
  </dialog>;
}

export function FormError({ message }) {
  return message ? <p className="form-error" role="alert">{message}</p> : null;
}

export function ShipmentStacks({ plan }) {
  const orders = [...plan.orders, ...plan.warehouse.orders];
  return <section className="shipment-stacks" aria-label="KartNo bazında pozisyon dağılımı">
    <div className="stack-heading"><h3>Pozisyon dağılımı</h3><span>Son istasyon sağda</span></div>
    {orders.map(order => {
      const segments = order.segments.map(segment => ({
        key: `${segment.label}/${segment.complete}`, label: segment.complete ? `Sevke hazır · ${segment.label}` : segment.label,
        amount: segment.amount, ...D.positionSwatch(segment.positionRank),
        complete: segment.complete,
      }));
      if (order.missing > 1e-7) segments.unshift({ key: 'missing', label: 'Eksik', amount: order.missing, color: '#e3eaf3', missing: true });
      const total = Math.max(order.quantity, order.picked);
      const plannedKg = D.toPlannedKg(total, order.unit, order.card, !plan.shippedAt && !plan.cancelledAt);
      const planned = plannedKg == null ? `${D.format(total)} ${order.unit}` : D.format(plannedKg);
      const orderedKg = order.card.siparisKg == null ? '—' : D.format(order.card.siparisKg);
      return <div className={`stack-order${D.orderStatusClass(order.card)}`} key={order.kartNo}>
        <div className="stack-order-title">
          <div className="stack-card-info">
            <strong>KartNo {order.kartNo}</strong>
            <span title="ProfilNo">{order.card.profilNo || '—'}</span>
            <span title="Yüzey özelliği">{order.card.yuzeyOzelligi || '—'}</span>
            <span title="Sipariş boyu">{order.card.siparismm == null ? '—' : `${D.format(order.card.siparismm)} mm`}</span>
          </div>
          {order.excluded ? <strong className="closed-order-note">{D.isClosedOrder(order.card) ? 'KAPALI' : 'Kalan miktar yok'} · Plan dışı</strong>
            : <strong className="stack-planned" title="Planlanan sevkiyat miktarı / Sipariş kg">Planlanan {planned} / {orderedKg} kg</strong>}
        </div>
        {!order.excluded && <><div className="stack-order-amounts">{order.fromWarehouse
          ? <span className="stack-extra">{order.wholeOrder ? 'Termine göre planlandı' : 'Depodan otomatik eklendi'}</span>
          : <span className="stack-mode">{order.mode} {D.format(order.quantity)} {order.unit}</span>}
          {!plan.shippedAt && !plan.cancelledAt && D.hasPartialShipment(order.card) && <span className="stack-mode">
            Kalan {D.format(order.card.kalanAdet)} adet{order.card.kalanKg != null && ` · ${D.format(order.card.kalanKg)} kg`}
          </span>}
          {order.card.siparisDurum && <span className="stack-mode">{order.card.siparisDurum}</span>}
          {order.sonTermin && <span className="stack-mode">Termin {D.dateLabel(order.sonTermin)}</span>}
          {order.supplemental > 1e-7 && <span className="stack-extra">+{D.format(order.supplemental)} {order.unit} tamamlama</span>}
        </div>
        <div className="stack-track" aria-hidden="true">{segments.map(segment => <div key={segment.key}
          className={`stack-segment${segment.missing ? ' missing' : ''}${segment.complete ? ' complete' : ''}`}
          style={{ flexBasis: `${(segment.amount / total) * 100}%`, '--segment-color': segment.color, '--segment-ink': segment.ink }} title={`${segment.label} · ${D.format(segment.amount)} ${order.unit}`}>
          {segment.amount / total >= .19 && <span>{D.format(segment.amount)}</span>}
        </div>)}</div>
        <ul className="stack-legend">{segments.map(segment => <li key={segment.key} title={segment.label}>
          <i style={{ background: segment.color }} aria-hidden="true"/><span>{segment.label}</span><strong>{D.format(segment.amount)} {order.unit}</strong>
        </li>)}</ul></>}
      </div>;
    })}
  </section>;
}
