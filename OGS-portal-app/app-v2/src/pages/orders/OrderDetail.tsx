import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useSignedInUser } from '../../auth/authContext'
import { Badge, OrderStatusBadge } from '../../components/ui/bits'
import { SheetForm } from '../../components/ui/Sheet'
import { Timeline } from '../../components/ui/Timeline'
import { EmptyState, ErrorState, LoadingState } from '../../components/states/states'
import { useAction } from '../../lib/actions'
import { useOrder, useOrderEvents, useOrderMessages, type Row } from '../../lib/data'
import {
  CONFIRMATION_LABELS,
  formatBusinessDate,
  formatTimestamp,
  FULFILLED_BY_LABELS,
  MESSAGE_STATUS_LABELS,
  MESSAGE_TEMPLATE_LABELS,
  SCHEDULE_WINDOW_LABELS,
} from '../../lib/format'
import { useAppUsers } from '../../lib/users'
import type { Order } from '@ogs/shared'
import { DeliverySummary } from './DeliverySummary'
import { assigneeLabel } from './assignee'
import { ConfirmationBadge, ConfirmByPhoneSheet, ScheduleSheet } from './ScheduleSheet'
import { releaseOrder } from '../../lib/functions'
import { BackIcon } from '../../shell/icons'
import { OrderLines } from './OrderLines'

const SOURCE_LABELS = { app: 'App', qbo_import: 'QuickBooks import', legacy: 'Legacy app' } as const

export default function OrderDetail() {
  const { orderId = '' } = useParams()
  const { role, user } = useSignedInUser()
  const office = role === 'admin' || role === 'staff'
  const order = useOrder(orderId)
  const [confirming, setConfirming] = useState(false)
  const [sheet, setSheet] = useState<'schedule' | 'phone' | null>(null)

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
            <ConfirmationBadge order={o} />
            {o.exception?.active ? <Badge tone="danger" wrap>Exception{o.exception.reason ? `: ${o.exception.reason}` : ''}</Badge> : null}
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
        ) : (
          <WorkflowActions order={o} office={office} uid={user.uid} onSchedule={() => setSheet('schedule')} onPhone={() => setSheet('phone')} />
        )}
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

        {!isDraft && o.status !== 'cancelled' ? <ScheduleCard order={o} office={office} /> : null}

        {o.delivery ? <DeliverySummary order={o} office={office} /> : null}

        <section className="card" aria-labelledby="od-lines">
          <h2 id="od-lines" className="card__title">
            Lines
          </h2>
          {o.lines?.length && o.totals ? <OrderLines lines={o.lines} totals={o.totals} /> : <p className="muted">No lines.</p>}
        </section>

        {office ? <OrderActivity orderId={o.id} /> : null}
      </div>

      {confirming ? <ReleaseSheet orderId={o.id} onClose={() => setConfirming(false)} /> : null}
      {sheet === 'schedule' ? <ScheduleSheet order={o} onClose={() => setSheet(null)} /> : null}
      {sheet === 'phone' ? <ConfirmByPhoneSheet orderId={o.id} onClose={() => setSheet(null)} /> : null}
    </>
  )
}

/** The next step for this order, per docs/OPERATIONS_WORKFLOW.md. */
function WorkflowActions({
  order: o,
  office,
  uid,
  onSchedule,
  onPhone,
}: {
  order: Row<Order>
  office: boolean
  uid: string
  onSchedule: () => void
  onPhone: () => void
}) {
  const canDeliver = (o.status === 'awaiting_confirmation' || o.status === 'scheduled') && (office || o.schedule?.assignedUid === uid)
  const buttons = []
  if (office && (o.status === 'new' || o.status === 'needs_scheduling'))
    buttons.push(
      <button key="s" type="button" className="btn btn--primary" onClick={onSchedule}>
        Schedule
      </button>,
    )
  if (office && o.status === 'awaiting_confirmation')
    buttons.push(
      <button key="p" type="button" className="btn btn--secondary" onClick={onPhone}>
        Confirmed by phone
      </button>,
    )
  if (office && (o.status === 'awaiting_confirmation' || o.status === 'scheduled'))
    buttons.push(
      <button key="r" type="button" className="btn btn--secondary" onClick={onSchedule}>
        Reschedule
      </button>,
    )
  if (canDeliver)
    buttons.push(
      <Link key="d" to="deliver" className="btn btn--primary">
        Record delivery
      </Link>,
    )
  if (office && o.status === 'delivered_needs_review')
    buttons.push(
      <Link key="v" to="review" className="btn btn--primary">
        Review
      </Link>,
    )
  return buttons.length ? <div className="page-header__actions">{buttons}</div> : null
}

function ScheduleCard({ order: o, office }: { order: Row<Order>; office: boolean }) {
  const { byUid } = useAppUsers(office)
  const messages = useOrderMessages(o.id, office)
  const scheduled = (o.schedule?.version ?? 0) > 0
  const window = o.schedule?.window && o.schedule.window in SCHEDULE_WINDOW_LABELS ? SCHEDULE_WINDOW_LABELS[o.schedule.window as keyof typeof SCHEDULE_WINDOW_LABELS] : null
  const emails = messages.status === 'ready' ? [...messages.data].sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)) : []
  return (
    <section className="card" aria-labelledby="od-schedule">
      <h2 id="od-schedule" className="card__title">
        Schedule
      </h2>
      {!scheduled ? (
        <p className="muted">Not scheduled yet.</p>
      ) : (
        <dl className="kv kv--2">
          <div>
            <dt>Date and window</dt>
            <dd>
              {formatBusinessDate(o.schedule.date)}
              {window ? `, ${window}` : ''}
            </dd>
          </div>
          <div>
            <dt>Who delivers</dt>
            <dd>{office ? assigneeLabel(o, byUid) : o.fulfilledBy === 'linde' ? 'Linde' : 'You'}</dd>
          </div>
          <div>
            <dt>Confirmation</dt>
            <dd>
              <ConfirmationBadge order={o} />
              {o.status !== 'awaiting_confirmation' && o.status !== 'scheduled' && o.confirmation ? CONFIRMATION_LABELS[o.confirmation.state] : null}
            </dd>
          </div>
          {o.confirmation?.note ? (
            <div>
              <dt>{o.confirmation.state === 'change_requested' ? "Customer's request" : 'Note'}</dt>
              <dd>{o.confirmation.note}</dd>
            </div>
          ) : null}
        </dl>
      )}
      {office && emails.length > 0 ? (
        <ul className="email-list" aria-label="Emails">
          {emails.map((m) => (
            <li key={m.id}>
              <span>
                {MESSAGE_TEMPLATE_LABELS[m.template] ?? m.template}
                {m.scheduleVersion ? ` (schedule v${m.scheduleVersion})` : ''}
                {m.to ? ` · ${m.to}` : ''}
              </span>
              <span>
                {m.status === 'failed' || m.status === 'skipped' ? (
                  <Badge tone="danger">{MESSAGE_STATUS_LABELS[m.status]}</Badge>
                ) : (
                  <Badge tone="muted">{MESSAGE_STATUS_LABELS[m.status] ?? m.status}</Badge>
                )}{' '}
                <span className="muted">{m.sentAt ? formatTimestamp(m.sentAt) : (m.error ?? '')}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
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
