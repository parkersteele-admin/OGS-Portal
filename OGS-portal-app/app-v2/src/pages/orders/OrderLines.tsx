import { formatCents, type OrderLine, type OrderTotals } from '@ogs/shared'
import { PRICE_SOURCE_LABELS } from '../../lib/format'

/**
 * Lines and totals exactly as the server returned or stored them. The
 * delivery fee is its own line; nothing here adds, multiplies or recomputes.
 */
export function OrderLines({ lines, totals }: { lines: readonly OrderLine[]; totals: OrderTotals }) {
  return (
    <>
      <ul className="lines">
        {lines.map((l, i) => (
          <li key={`${l.productId ?? 'fee'}-${i}`} className={`line${l.isDeliveryFee ? ' line--fee' : ''}`}>
            <span className="line__desc">{l.description}</span>
            <span className="line__meta">
              {l.isDeliveryFee
                ? 'Delivery fee, once per order'
                : `${l.qty} × ${formatCents(l.unitPriceCents)} · ${PRICE_SOURCE_LABELS[l.priceSource]}`}
              {l.overrideReason ? ` · ${l.overrideReason}` : ''}
            </span>
            {!l.isDeliveryFee && l.deliveredQty !== undefined && l.deliveredQty !== null ? (
              <span className={`line__meta${l.deliveredQty !== l.qty ? ' line__meta--alert' : ''}`}>Delivered {l.deliveredQty}</span>
            ) : null}
            <span className="line__total money">{formatCents(l.lineTotalCents)}</span>
          </li>
        ))}
      </ul>
      <dl className="totals">
        <div>
          <dt>Subtotal</dt>
          <dd className="money">{formatCents(totals.subtotalCents)}</dd>
        </div>
        <div>
          <dt>Delivery fee</dt>
          <dd className="money">{formatCents(totals.deliveryFeeCents)}</dd>
        </div>
        <div className="totals__grand">
          <dt>Total</dt>
          <dd className="money">{formatCents(totals.totalCents)}</dd>
        </div>
      </dl>
    </>
  )
}
