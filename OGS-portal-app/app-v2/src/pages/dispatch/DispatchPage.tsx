/**
 * Dispatch (workflow steps 2–3). Office: orders that need a date, orders that
 * need a call (change requested / no response), and a day or week view of
 * what is scheduled. Drivers: their own schedule only.
 */
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { todayBusinessDate, type BusinessDate, type Order } from '@ogs/shared'
import { useSignedInUser } from '../../auth/authContext'
import { Badge, OrderStatusBadge } from '../../components/ui/bits'
import { Segmented } from '../../components/ui/fields'
import { EmptyState, ErrorState, LoadingState } from '../../components/states/states'
import type { Row } from '../../lib/data'
import { formatShortDate, SCHEDULE_WINDOW_LABELS } from '../../lib/format'
import { useLiveQuery } from '../../lib/live'
import { useAppUsers } from '../../lib/users'
import { BackIcon, ChevronRightIcon, DispatchIcon } from '../../shell/icons'
import { PageHeader } from '../../shell/PageHeader'
import { assigneeLabel } from '../orders/assignee'
import { ConfirmationBadge, ScheduleSheet } from '../orders/ScheduleSheet'
import { daysInView, DISPATCH_STATUSES, groupByDay, needsAttention, needsScheduling, shiftAnchor, type ViewMode } from './dispatch'

export default function DispatchPage() {
  const { role, user } = useSignedInUser()
  const office = role === 'admin' || role === 'staff'
  const orders = useLiveQuery<Row<Order>>(office ? 'dispatch' : `dispatch:${user.uid}`, (c) =>
    office
      ? c.fs.query(c.orders(), c.fs.where('status', 'in', DISPATCH_STATUSES), c.fs.limit(1000))
      : c.fs.query(c.orders(), c.fs.where('schedule.assignedUid', '==', user.uid), c.fs.limit(200)),
  )
  const users = useAppUsers(office)
  // Drivers cannot list users; everything on their board is assigned to them.
  const byUid = office ? users.byUid : new Map([[user.uid, { uid: user.uid, email: null, displayName: 'You', role: 'driver' as const, disabled: false }]])
  const [scheduling, setScheduling] = useState<Row<Order> | null>(null)

  if (orders.status === 'loading') return <LoadingState label="Loading dispatch" />
  if (orders.status === 'error')
    return (
      <>
        <PageHeader title="Dispatch" />
        <ErrorState title="Could not load dispatch" error={orders.error} onRetry={orders.retry} />
      </>
    )

  const all = orders.data
  const toSchedule = office ? needsScheduling(all) : []
  const attention = office ? needsAttention(all) : []

  return (
    <>
      <PageHeader title="Dispatch" subtitle={office ? 'Schedule deliveries and follow up on confirmations' : 'Your deliveries'} />
      <div className="stack" style={{ gap: 'var(--space-6)' }}>
        {office ? (
          <section aria-labelledby="d-needs" className="stack stack--tight">
            <h2 id="d-needs" className="section-title">
              Needs scheduling <span className="muted">({toSchedule.length})</span>
            </h2>
            {toSchedule.length === 0 ? (
              <p className="inline-empty">Every released order has a date.</p>
            ) : (
              <ul className="card-list">
                {toSchedule.map((o) => (
                  <li key={o.id} className="dispatch-row">
                    <Link to={`/orders/${o.id}`} className="list-card">
                      <div className="list-card__main">
                        <span className="list-card__title">
                          {o.number} · {o.customerSnapshot?.name ?? 'Unknown'}
                        </span>
                        <span className="list-card__meta">
                          {o.customerSnapshot?.locationLabel} · requested {o.requestedDate ? formatShortDate(o.requestedDate) : 'no date'}
                        </span>
                      </div>
                    </Link>
                    <button type="button" className="btn btn--primary dispatch-row__action" onClick={() => setScheduling(o)}>
                      Schedule
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {attention.length > 0 ? (
          <section aria-labelledby="d-attention" className="stack stack--tight">
            <h2 id="d-attention" className="section-title">
              Needs a call <Badge tone="danger">{attention.length}</Badge>
            </h2>
            <ul className="card-list">
              {attention.map((o) => (
                <li key={o.id}>
                  <ScheduleCard order={o} byUid={byUid} showDate />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <ScheduleView orders={all} byUid={byUid} />
      </div>
      {scheduling ? <ScheduleSheet order={scheduling} onClose={() => setScheduling(null)} /> : null}
    </>
  )
}

function ScheduleView({ orders, byUid }: { orders: readonly Row<Order>[]; byUid: ReturnType<typeof useAppUsers>['byUid'] }) {
  const today = todayBusinessDate()
  const [mode, setMode] = useState<ViewMode>('day')
  const [anchor, setAnchor] = useState<BusinessDate>(today)
  const days = useMemo(() => daysInView(anchor, mode), [anchor, mode])
  const byDay = useMemo(() => groupByDay(orders, days), [orders, days])
  const total = [...byDay.values()].reduce((n, l) => n + l.length, 0)
  const range = mode === 'day' ? formatShortDate(anchor) : `${formatShortDate(days[0])} – ${formatShortDate(days[6])}`

  return (
    <section aria-labelledby="d-schedule" className="stack">
      <div className="row row--between">
        <h2 id="d-schedule" className="section-title">
          Schedule <span className="muted">({total})</span>
        </h2>
        <div className="dispatch-mode">
          <Segmented label="View" value={mode} onChange={setMode} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }]} />
        </div>
      </div>
      <div className="date-nav">
        <button type="button" className="icon-btn" aria-label={mode === 'day' ? 'Previous day' : 'Previous week'} onClick={() => setAnchor(shiftAnchor(anchor, mode, -1))}>
          <BackIcon />
        </button>
        <span className="date-nav__label" aria-live="polite">
          {range}
        </span>
        <button type="button" className="icon-btn" aria-label={mode === 'day' ? 'Next day' : 'Next week'} onClick={() => setAnchor(shiftAnchor(anchor, mode, 1))}>
          <ChevronRightIcon />
        </button>
        {anchor !== today ? (
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => setAnchor(today)}>
            Today
          </button>
        ) : null}
      </div>

      {mode === 'day' ? (
        (byDay.get(anchor) ?? []).length === 0 ? (
          <EmptyState icon={DispatchIcon} title="Nothing scheduled">
            <p>No deliveries on {formatShortDate(anchor)}.</p>
          </EmptyState>
        ) : (
          <ul className="card-list">
            {(byDay.get(anchor) ?? []).map((o) => (
              <li key={o.id}>
                <ScheduleCard order={o} byUid={byUid} />
              </li>
            ))}
          </ul>
        )
      ) : (
        <div className="week-grid">
          {days.map((d) => {
            const list = byDay.get(d) ?? []
            return (
              <section key={d} className={`week-day${d === today ? ' is-today' : ''}`} aria-label={formatShortDate(d)}>
                <h3 className="week-day__title">
                  {formatShortDate(d)} <span className="muted">({list.length})</span>
                </h3>
                {list.length === 0 ? (
                  <p className="week-day__empty">None</p>
                ) : (
                  <ul className="card-list">
                    {list.map((o) => (
                      <li key={o.id}>
                        <ScheduleCard order={o} byUid={byUid} compact />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )
          })}
        </div>
      )}
    </section>
  )
}

function ScheduleCard({
  order: o,
  byUid,
  showDate,
  compact,
}: {
  order: Row<Order>
  byUid: ReturnType<typeof useAppUsers>['byUid']
  showDate?: boolean
  compact?: boolean
}) {
  const window = o.schedule?.window && o.schedule.window in SCHEDULE_WINDOW_LABELS ? SCHEDULE_WINDOW_LABELS[o.schedule.window as keyof typeof SCHEDULE_WINDOW_LABELS] : 'Anytime'
  return (
    <Link to={`/orders/${o.id}`} className={`list-card${compact ? ' list-card--compact' : ''}`}>
      <div className="list-card__main">
        <span className="list-card__title">
          {o.number} · {o.customerSnapshot?.name ?? 'Unknown'}
        </span>
        <span className="list-card__meta">
          {showDate ? `${formatShortDate(o.schedule?.date)} · ` : ''}
          {window} · {assigneeLabel(o, byUid)}
        </span>
        {!compact ? <span className="list-card__meta">{o.customerSnapshot?.address}</span> : null}
        <span className="row" style={{ gap: 'var(--space-1)', marginTop: 4 }}>
          {o.status === 'scheduled' && !compact ? <OrderStatusBadge status={o.status} /> : null}
          <ConfirmationBadge order={o} />
        </span>
      </div>
      {!compact ? <ChevronRightIcon className="list-card__chevron" /> : null}
    </Link>
  )
}
