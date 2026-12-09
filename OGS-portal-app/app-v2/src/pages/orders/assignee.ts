import type { AppUser, Order } from '@ogs/shared'
import { userLabel } from '../../lib/users'

/** "Linde", the assigned user's name, or "Unassigned". */
export function assigneeLabel(order: Pick<Order, 'fulfilledBy' | 'schedule'>, byUid: Map<string, AppUser>): string {
  if (order.fulfilledBy === 'linde') return 'Linde'
  const uid = order.schedule?.assignedUid
  return uid ? userLabel(byUid.get(uid), uid) : 'Unassigned'
}
