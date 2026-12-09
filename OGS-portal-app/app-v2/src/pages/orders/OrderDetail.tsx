import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useSignedInUser } from '../../auth/authContext'
import { Badge, OrderStatusBadge } from '../../components/ui/bits'
import { SheetForm } from '../../components/ui/Sheet'
import { Timeline } from '../../components/ui/Timeline'
import { EmptyState, ErrorState, LoadingState } from '../../components/states/states'
import { useAction } from '../../lib/actions'
import { useOrder, useOrderEvents } from '../../lib/data'
import { formatBusinessDate, FULFILLED_BY_LABELS } from '../../lib/format'
import { releaseOrder } from '../../lib/functions'
import { BackIcon } from '../../shell/icons'
import { OrderLines } from './OrderLines'

const SOURCE_LABELS = { app: 'App', qbo_import: 'QuickBooks import', legacy: 'Legacy app' } as const

export default function OrderDetail() {
  const { orderId = '' } = useParams()
  const { role } = useSignedInUser()
  const office = role === 'admin' || role === 'staff'
  const order = useOrder(orderId)
  const [confirming, setConfirming] = useState(false)

  const back = (
    <Link to="/orders" className="back-link">
      <BackIcon /> Orders
    </Link>
  )

  if (order.status === 'loading') return <LoadingState label="Loading order" />
  if (order.status === 'error')
    return (
      <>
        {back}
        <ErrorState title="Could not load order" error={order.error} onRetry={order.retry} />
      </>
    )
  if (!order.data)
    return (
      <>
        {back}
        <EmptyState title="Order not found">
          <p>It may not exist, or it is not assigned to you.</p>
        </EmptyState>
      </>
    )

  const o = order.data
  const isDraft = o.status === 'draft'
  return (
    <>
      {back}
      <header className="page-header">
        <div className="grow">
          <h1 className="page-header__title">{o.number ?? 'Draft order'}</h1>
          <div className="row" style={{ marginTop: 'var(--space-2)', gap: 'var(--space-2)' }}>
            <OrderStatusBadge status={o.status} />
            {o.exception?.active ? <Badge tone="danger">Exception{o.exception.reason ? `: ${o.exception.reason}` : ''}</Badge> : null}
          </div>
        </div>
        {office && isDraft ? (
          <div className="page-header__actions">
            <Link to="edit" className="btn btn--secondary">
              Edit
            </Link>
            <button type="button" className="btn btn--primary" onClick={() => setConfirming(true)}>
              Release
            </button>
          </div>
        ) : null}
      </header>

      <div className="stack">
        <section className="card" aria-labelledby="od-customer">
          <h2 id="od-customer" className="card__title">
            Customer and delivery
          </h2>
          <dl className="kv kv--2">
            <div>
              <dt>Customer</dt>
              <dd>
                {office ? (
                  <Link to={`/customers/${o.customerId}`}>{o.customerSnapshot?.name ?? 'View customer'}</Link>
                ) : (
                  (o.customerSnapshot?.name ?? 'Unknown')
                )}
              </dd>
            </div>
            <div>
              <dt>Location</dt>
              <dd>
                {o.customerSnapshot?.locationLabel ?? ''}
                {o.customerSnapshot?.address ? <span className="small muted" style={{ display: 'block' }}>{o.customerSnapshot.address}</span> : null}
              </dd>
            </div>
            <div>
              <dt>Requested date</dt>
              <dd>{formatBusinessDate(o.requestedDate)}</dd>
            </div>
            <div>
              <dt>Fulfilled by</dt>
              <dd>{FULFILLED_BY_LABELS[o.fulfilledBy] ?? o.fulfilledBy}</dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd>{SOURCE_LABELS[o.source] ?? o.source}</dd>
            </div>
          </dl>
        </section>

        <section className="card" aria-labelledby="od-lines">
          <h2 id="od-lines" className="card__title">
            Lines
          </h2>
          {o.lines?.length && o.totals ? <OrderLines lines={o.lines} totals={o.totals} /> : <p className="muted">No lines.</p>}
        </section>

        {office ? <OrderActivity orderId={o.id} /> : null}
      </div>

      {confirming ? <ReleaseSheet orderId={o.id} onClose={() => setConfirming(false)} /> : null}
    </>
  )
}

function OrderActivity({ orderId }: { orderId: string }) {
  const events = useOrderEvents(orderId)
  return (
    <section className="card" aria-labelledby="od-activity">
      <h2 id="od-activity" className="card__title">
        Timeline
      </h2>
      <Timeline events={events} onRetry={events.retry} />
    </section>
  )
}

function ReleaseSheet({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const action = useAction(releaseOrder)
  return (
    <SheetForm
      title="Release this order?"
      submitLabel="Release order"
      onClose={onClose}
      pending={action.pending}
      error={action.error}
      onSubmit={() => void action.run({ orderId }).then((r) => r && onClose())}
    >
      <p>The server re-prices the order, assigns its order number and moves it to New. It can no longer be edited as a draft.</p>
    </SheetForm>
  )
}
