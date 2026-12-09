import { formatCents, type Customer } from '@ogs/shared'
import { Timeline } from '../../components/ui/Timeline'
import { useCustomerEvents, useProducts, type Row } from '../../lib/data'
import { CUSTOMER_STATUS_LABELS, formatTimestamp } from '../../lib/format'
import { useAppUsers, userLabel } from '../../lib/users'

export function OverviewTab({ customer: c }: { customer: Row<Customer> }) {
  const { byUid } = useAppUsers()
  const events = useCustomerEvents(c.id)
  const products = useProducts()
  const feeProduct =
    products.status === 'ready' && c.deliveryFee?.qboItemId
      ? products.data.find((p) => p.qboItemId === c.deliveryFee.qboItemId)
      : undefined

  return (
    <div className="stack">
      <section className="card" aria-labelledby="ov-details">
        <h2 id="ov-details" className="card__title">
          Details
        </h2>
        <dl className="kv kv--2">
          <div>
            <dt>Status</dt>
            <dd>{CUSTOMER_STATUS_LABELS[c.status]}</dd>
          </div>
          <div>
            <dt>Account owner</dt>
            <dd>{c.accountOwnerUid ? userLabel(byUid.get(c.accountOwnerUid), c.accountOwnerUid) : 'No owner'}</dd>
          </div>
          <div>
            <dt>Delivery fee</dt>
            <dd>
              {c.deliveryFee?.enabled
                ? `${formatCents(c.deliveryFee.amountCents)} per order${feeProduct ? ` (${feeProduct.name})` : ''}`
                : 'None'}
            </dd>
          </div>
          <div>
            <dt>Terms</dt>
            <dd>{c.termsLabel ?? 'Not set'}</dd>
          </div>
          <div>
            <dt>QuickBooks customer</dt>
            <dd>{c.qboCustomerId ?? 'Not linked'}</dd>
          </div>
          <div>
            <dt>Created</dt>
            <dd>{c.createdAt ? formatTimestamp(c.createdAt) : 'Unknown'}</dd>
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <dt>Notes</dt>
            <dd>{c.notes ?? 'None'}</dd>
          </div>
        </dl>
      </section>

      <section className="card" aria-labelledby="ov-activity">
        <h2 id="ov-activity" className="card__title">
          Activity
        </h2>
        <Timeline events={events} onRetry={events.retry} />
      </section>
    </div>
  )
}
