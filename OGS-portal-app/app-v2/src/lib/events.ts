/** Human descriptions of audit events (orders, customers, catalog) for timelines. */
import { formatCents, type AuditEvent } from '@ogs/shared'
import { CUSTOMER_STATUS_LABELS, DELIVERY_OUTCOME_LABELS, formatBusinessDate, ORDER_STATUS_LABELS, SCHEDULE_WINDOW_LABELS } from './format'

type Obj = Record<string, unknown> | null

const str = (o: Obj, k: string) => (o && typeof o[k] === 'string' ? (o[k] as string) : null)
const num = (o: Obj, k: string) => (o && typeof o[k] === 'number' ? (o[k] as number) : null)

function label<T extends string>(labels: Record<T, string>, v: string | null): string {
  return v && v in labels ? labels[v as T] : (v ?? 'none')
}

const FIELD_LABELS: Record<string, string> = {
  name: 'name',
  accountOwnerUid: 'account owner',
  termsLabel: 'terms',
  deliveryFee: 'delivery fee',
  notes: 'notes',
  role: 'role',
  email: 'email',
  phone: 'phone',
  isOrdering: 'ordering contact',
  isBilling: 'billing contact',
  emailOptOut: 'email opt-out',
  optOutReason: 'opt-out reason',
  label: 'label',
  street: 'street',
  city: 'city',
  state: 'state',
  zip: 'ZIP',
  deliveryNotes: 'delivery notes',
  requestedDate: 'requested date',
  fulfilledBy: 'fulfilled by',
  lines: 'lines',
  locationId: 'location',
  customerId: 'customer',
}

function changedList(after: Obj, skip: string[] = []): string | null {
  if (!after) return null
  const keys = Object.keys(after).filter((k) => !skip.includes(k) && k !== 'totals' && !k.endsWith('Id') && k !== 'productName')
  const names = keys.map((k) => FIELD_LABELS[k] ?? k)
  return names.length ? `Changed ${names.join(', ')}` : null
}

export function describeEvent(ev: AuditEvent): { title: string; detail: string | null } {
  const { before, after } = ev
  switch (ev.type) {
    case 'order.created':
      return { title: 'Draft created', detail: totalLine(after) }
    case 'order.draft_updated':
      return { title: 'Draft updated', detail: totalLine(after) }
    case 'order.released':
      return { title: `Released as ${str(after, 'number') ?? 'a new order'}`, detail: totalLine(after) }
    case 'customer.created':
      return { title: 'Customer created', detail: `Status ${label(CUSTOMER_STATUS_LABELS, str(after, 'status'))}` }
    case 'customer.status_changed':
      return {
        title: `Status: ${label(CUSTOMER_STATUS_LABELS, str(before, 'status'))} to ${label(CUSTOMER_STATUS_LABELS, str(after, 'status'))}`,
        detail: ev.reason ? `Reason: ${ev.reason}` : changedList(after, ['status']),
      }
    case 'customer.updated':
      return { title: 'Customer details updated', detail: changedList(after) }
    case 'contact.added':
      return { title: `Contact added: ${str(after, 'name') ?? ''}`, detail: null }
    case 'contact.updated':
      return { title: 'Contact updated', detail: changedList(after) }
    case 'location.added':
      return { title: `Location added: ${str(after, 'label') ?? ''}`, detail: null }
    case 'location.updated':
      return { title: `Location updated: ${str(after, 'label') ?? ''}`, detail: changedList(after, ['label']) }
    case 'location.deactivated':
      return { title: `Location deactivated: ${str(after, 'label') ?? ''}`, detail: null }
    case 'location.reactivated':
      return { title: `Location reactivated: ${str(after, 'label') ?? ''}`, detail: null }
    case 'price.set': {
      const price = num(after, 'unitPriceCents')
      const was = num(before, 'unitPriceCents')
      return {
        title: `Price for ${str(after, 'productName') ?? 'a product'}: ${price === null ? '' : formatCents(price)}`,
        detail: [
          `From ${formatBusinessDate(str(after, 'effectiveFrom'))}`,
          was === null ? null : `was ${formatCents(was)}`,
          str(after, 'note'),
        ]
          .filter(Boolean)
          .join(' · '),
      }
    }
    case 'price.removed':
      return { title: `Customer price removed: ${str(before, 'productName') ?? 'a product'}`, detail: 'The standard rate applies.' }
    case 'order.scheduled':
    case 'order.rescheduled': {
      const sched = (after?.schedule ?? null) as Obj
      const to = str(after, 'emailTo')
      return {
        title: `${ev.type === 'order.scheduled' ? 'Scheduled' : 'Rescheduled'} for ${formatBusinessDate(str(sched, 'date'))}, ${label(SCHEDULE_WINDOW_LABELS, str(sched, 'window'))}`,
        detail: [
          str(after, 'fulfilledBy') === 'linde' ? 'Linde delivers' : null,
          to ? `Confirmation emailed to ${to}` : 'No confirmation email: no ordering contact',
        ]
          .filter(Boolean)
          .join(' · '),
      }
    }
    case 'confirmation.confirmed':
      return { title: 'Customer confirmed by email', detail: null }
    case 'confirmation.verbal':
      return { title: 'Confirmed by phone', detail: ev.reason }
    case 'confirmation.change_requested':
      return { title: 'Customer requested a change', detail: ev.reason }
    case 'confirmation.reminder_sent':
      return { title: 'Reminder emailed (no answer after 24 hours)', detail: null }
    case 'confirmation.no_response':
      return { title: 'No response after 48 hours: call the customer', detail: null }
    case 'order.delivered':
      return {
        title: `Delivery recorded: ${label(DELIVERY_OUTCOME_LABELS, str(after, 'outcome'))}`,
        detail: [str(after, 'deliveredOn') ? formatBusinessDate(str(after, 'deliveredOn')) : null, ev.reason].filter(Boolean).join(' · ') || null,
      }
    case 'order.review_corrected': {
      const lines = Array.isArray(after?.lines) ? (after.lines as unknown[]).length : 0
      const assets = Array.isArray(after?.assetMoves) ? (after.assetMoves as unknown[]).length : 0
      const what = [lines ? `${lines} quantit${lines === 1 ? 'y' : 'ies'}` : null, assets ? `${assets} asset count${assets === 1 ? '' : 's'}` : null]
      return { title: `Review corrected ${what.filter(Boolean).join(' and ')}`, detail: ev.reason ? `Reason: ${ev.reason}` : null }
    }
    case 'order.ready_to_bill':
      return { title: 'Marked ready to bill', detail: ev.reason ? `Exception resolved: ${ev.reason}` : null }
    default:
      return { title: ev.type.replace(/[._]/g, ' '), detail: ev.reason }
  }
}

function totalLine(after: Obj): string | null {
  const totals = after?.totals as { totalCents?: number } | undefined
  const status = str(after, 'status')
  const parts = [
    status ? label(ORDER_STATUS_LABELS, status) : null,
    typeof totals?.totalCents === 'number' ? `Total ${formatCents(totals.totalCents)}` : null,
  ]
  return parts.filter(Boolean).join(' · ') || null
}
