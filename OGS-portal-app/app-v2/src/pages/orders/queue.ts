/** Order queue filtering, counting, search and sort. Pure, so it is unit-tested. */
import type { Order, OrderStatus, WithId } from '@ogs/shared'

/** Statuses loaded for the queue (billed and cancelled live on the customer's Orders tab). */
export const OPEN_STATUSES: OrderStatus[] = [
  'draft',
  'new',
  'needs_scheduling',
  'awaiting_confirmation',
  'scheduled',
  'delivered_needs_review',
  'ready_to_bill',
]

export type QueueFilter =
  | 'all'
  | 'new'
  | 'needs_scheduling'
  | 'awaiting_confirmation'
  | 'scheduled'
  | 'delivered_needs_review'
  | 'ready_to_bill'
  | 'exceptions'
  | 'draft'

export const QUEUE_FILTERS: readonly { value: QueueFilter; label: string }[] = [
  { value: 'all', label: 'All open' },
  { value: 'new', label: 'New' },
  { value: 'needs_scheduling', label: 'Needs scheduling' },
  { value: 'awaiting_confirmation', label: 'Awaiting confirmation' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'delivered_needs_review', label: 'Delivered / needs review' },
  { value: 'ready_to_bill', label: 'Ready to bill' },
  { value: 'exceptions', label: 'Exceptions' },
  { value: 'draft', label: 'Drafts' },
]

type O = WithId<Order>

/** "All open" and every status chip exclude drafts; drafts have their own chip. Exceptions is a flag, not a status. */
export function inFilter(order: O, filter: QueueFilter): boolean {
  switch (filter) {
    case 'all':
      return order.status !== 'draft' && OPEN_STATUSES.includes(order.status)
    case 'exceptions':
      return order.status !== 'draft' && order.exception?.active === true
    default:
      return order.status === filter
  }
}

export function countByFilter(orders: readonly O[]): Record<QueueFilter, number> {
  const counts = Object.fromEntries(QUEUE_FILTERS.map((f) => [f.value, 0])) as Record<QueueFilter, number>
  for (const o of orders) for (const f of QUEUE_FILTERS) if (inFilter(o, f.value)) counts[f.value] += 1
  return counts
}

export function searchOrders(orders: readonly O[], query: string): O[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...orders]
  return orders.filter((o) =>
    [o.number, o.customerSnapshot?.name, o.customerSnapshot?.locationLabel, o.customerSnapshot?.address].some((f) =>
      f?.toLowerCase().includes(q),
    ),
  )
}

/** Work queue order: earliest requested date first (no date last), then order number. */
export function sortQueue(orders: readonly O[]): O[] {
  return [...orders].sort(
    (a, b) =>
      (a.requestedDate ?? '9999-99-99').localeCompare(b.requestedDate ?? '9999-99-99') ||
      (a.number ?? '~').localeCompare(b.number ?? '~') ||
      a.id.localeCompare(b.id),
  )
}

/** History order: drafts first, then the highest order number. */
export function sortOrdersNewestFirst(orders: readonly O[]): O[] {
  return [...orders].sort((a, b) => {
    if (a.number === null && b.number !== null) return -1
    if (b.number === null && a.number !== null) return 1
    return (b.number ?? '').localeCompare(a.number ?? '') || a.id.localeCompare(b.id)
  })
}
