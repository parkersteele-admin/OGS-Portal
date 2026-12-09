import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import type { Order } from '@ogs/shared'
import { useSignedInUser } from '../../auth/authContext'
import { Chips, SearchBox } from '../../components/ui/bits'
import { EmptyState, ErrorState, LoadingState } from '../../components/states/states'
import type { Row } from '../../lib/data'
import { useLiveQuery } from '../../lib/live'
import { OrdersIcon, PlusIcon } from '../../shell/icons'
import { PageHeader } from '../../shell/PageHeader'
import { OrderCards } from './OrderCards'
import { countByFilter, inFilter, OPEN_STATUSES, QUEUE_FILTERS, searchOrders, sortQueue, type QueueFilter } from './queue'

export default function OrderQueue() {
  const { role, user } = useSignedInUser()
  const office = role === 'admin' || role === 'staff'

  // Office: every open order (one `in` query, no composite index). Driver: only orders assigned to them (rules require this filter).
  const orders = useLiveQuery<Row<Order>>(office ? 'openOrders' : `assigned:${user.uid}`, (c) =>
    office
      ? c.fs.query(c.orders(), c.fs.where('status', 'in', OPEN_STATUSES), c.fs.limit(1000))
      : c.fs.query(c.orders(), c.fs.where('schedule.assignedUid', '==', user.uid), c.fs.limit(200)),
  )
  const [filter, setFilter] = useState<QueueFilter>('all')
  const [query, setQuery] = useState('')

  const all = useMemo(() => (orders.status === 'ready' ? orders.data : []), [orders])
  const counts = useMemo(() => countByFilter(all), [all])
  const visible = useMemo(
    () => sortQueue(searchOrders(office ? all.filter((o) => inFilter(o, filter)) : all, query)),
    [all, filter, query, office],
  )

  const newButton = office ? (
    <Link to="new" className="btn btn--primary">
      <PlusIcon width={20} height={20} /> New order
    </Link>
  ) : undefined

  let body
  if (orders.status === 'loading') body = <LoadingState label="Loading orders" />
  else if (orders.status === 'error') body = <ErrorState title="Could not load orders" error={orders.error} onRetry={orders.retry} />
  else if (all.length === 0)
    body = (
      <EmptyState icon={OrdersIcon} title={office ? 'No open orders' : 'No orders assigned to you'}>
        <p>{office ? 'Create an order to get started.' : 'Orders show up here once dispatch assigns them to you.'}</p>
      </EmptyState>
    )
  else if (visible.length === 0)
    body = (
      <EmptyState title="Nothing here" actions={query ? [{ label: 'Clear search', variant: 'secondary', onClick: () => setQuery('') }] : []}>
        <p>{query ? `No orders match "${query}".` : 'No orders in this view right now.'}</p>
      </EmptyState>
    )
  else body = <OrderCards orders={visible} />

  return (
    <>
      <PageHeader title="Orders" {...(office ? {} : { subtitle: 'Assigned to you' })} actions={newButton} />
      {all.length > 0 ? (
        <div className="stack" style={{ marginBottom: 'var(--space-4)' }}>
          <SearchBox value={query} onChange={setQuery} label="Search by order number or customer" />
          {office ? (
            <Chips
              label="Filter orders by status"
              value={filter}
              onChange={setFilter}
              options={QUEUE_FILTERS.map((f) => ({ ...f, count: counts[f.value] }))}
            />
          ) : null}
        </div>
      ) : null}
      {body}
    </>
  )
}
