/** Dispatch board grouping: what needs a date, what needs a call, and the day/week schedule. Pure, so it is unit-tested. */
import { addDays, toDayNumber, type BusinessDate, type Order, type OrderStatus, type WithId } from '@ogs/shared'

type O = WithId<Order>

/** Loaded for the board: everything released but not yet delivered. */
export const DISPATCH_STATUSES: OrderStatus[] = ['new', 'needs_scheduling', 'awaiting_confirmation', 'scheduled']

export type ViewMode = 'day' | 'week'

const WINDOW_ORDER: Record<string, number> = { morning: 0, afternoon: 1, anytime: 2 }

/** `new` is folded into needs_scheduling (workflow step 1). Earliest requested date first. */
export function needsScheduling(orders: readonly O[]): O[] {
  return orders
    .filter((o) => o.status === 'new' || o.status === 'needs_scheduling')
    .sort((a, b) => (a.requestedDate ?? '9999').localeCompare(b.requestedDate ?? '9999') || (a.number ?? '').localeCompare(b.number ?? ''))
}

/** Customer asked for a change, or never answered: staff should call. */
export function needsAttention(orders: readonly O[]): O[] {
  return orders
    .filter((o) => o.status === 'awaiting_confirmation' && (o.confirmation?.state === 'change_requested' || o.confirmation?.state === 'no_response'))
    .sort((a, b) => (a.schedule?.date ?? '').localeCompare(b.schedule?.date ?? ''))
}

/** Monday of the week containing date. */
export function weekStart(date: BusinessDate): BusinessDate {
  const dow = (toDayNumber(date) + 3) % 7 // day 0 (1970-01-01) was a Thursday → Monday = 0
  return addDays(date, -dow)
}

export function daysInView(anchor: BusinessDate, mode: ViewMode): BusinessDate[] {
  if (mode === 'day') return [anchor]
  const start = weekStart(anchor)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

export function shiftAnchor(anchor: BusinessDate, mode: ViewMode, direction: -1 | 1): BusinessDate {
  return addDays(anchor, direction * (mode === 'day' ? 1 : 7))
}

/** Scheduled and awaiting-confirmation orders per day in view, by window then order number. */
export function groupByDay(orders: readonly O[], days: readonly BusinessDate[]): Map<BusinessDate, O[]> {
  const map = new Map<BusinessDate, O[]>(days.map((d) => [d, []]))
  for (const o of orders) {
    if (o.status !== 'scheduled' && o.status !== 'awaiting_confirmation') continue
    const list = o.schedule?.date ? map.get(o.schedule.date) : undefined
    list?.push(o)
  }
  for (const list of map.values()) {
    list.sort(
      (a, b) =>
        (WINDOW_ORDER[a.schedule.window ?? ''] ?? 9) - (WINDOW_ORDER[b.schedule.window ?? ''] ?? 9) ||
        (a.number ?? '').localeCompare(b.number ?? ''),
    )
  }
  return map
}
