/** Display helpers: labels for enums, dates and timestamps. Money uses formatCents from @ogs/shared. */
import type { ConfirmationState, MessageStatus, MessageTemplate, Location, AssetOwner, CustomerStatus, FulfilledBy, OrderStatus, PriceSource, ProductKind, TimestampLike } from '@ogs/shared'

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  draft: 'Draft',
  new: 'New',
  needs_scheduling: 'Needs scheduling',
  awaiting_confirmation: 'Awaiting confirmation',
  scheduled: 'Scheduled',
  delivered_needs_review: 'Delivered / needs review',
  ready_to_bill: 'Ready to bill',
  billed: 'Billed',
  cancelled: 'Cancelled',
}

export const CUSTOMER_STATUS_LABELS: Record<CustomerStatus, string> = {
  prospect: 'Prospect',
  onboarding: 'Onboarding',
  active: 'Active',
  on_hold: 'On hold',
  inactive: 'Inactive',
}

export const FULFILLED_BY_LABELS: Record<FulfilledBy, string> = { ogs: 'OGS', linde: 'Linde' }
export const OWNER_LABELS: Record<AssetOwner, string> = { ogs: 'OGS', linde: 'Linde' }
export const PRICE_SOURCE_LABELS: Record<PriceSource, string> = { standard: 'Standard rate', customer: 'Customer price', override: 'Override' }
export const PRODUCT_KIND_LABELS: Record<ProductKind, string> = { gas: 'Gas', hardgoods: 'Hardgoods', fee: 'Fee', rental: 'Rental' }

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const timeFmt = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'America/New_York',
})

/** "2026-12-15" → "Dec 15, 2026". Business dates are calendar dates, so format in UTC. */
export function formatBusinessDate(date: string | null | undefined): string {
  if (!date) return 'Not set'
  const [y, m, d] = date.split('-').map(Number)
  if (!y || !m || !d) return date
  return dateFmt.format(new Date(Date.UTC(y, m - 1, d)))
}

export function formatTimestamp(ts: TimestampLike | null | undefined): string {
  return ts ? timeFmt.format(new Date(ts.toMillis())) : 'Just now'
}

/** Integer cents → "12.34" for an input's value. No floating-point math. */
export function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return ''
  const abs = Math.abs(cents)
  const r = abs % 100
  return `${cents < 0 ? '-' : ''}${(abs - r) / 100}.${String(r).padStart(2, '0')}`
}

export function formatAddress(l: Pick<Location, 'street' | 'city' | 'state' | 'zip'>): string {
  return `${l.street}, ${l.city}, ${l.state} ${l.zip}`
}

export { SCHEDULE_WINDOW_LABELS, DELIVERY_OUTCOME_LABELS } from '@ogs/shared'

export const CONFIRMATION_LABELS: Record<ConfirmationState, string> = {
  pending: 'Waiting for customer',
  confirmed: 'Confirmed by customer',
  change_requested: 'Change requested',
  no_response: 'No response: call',
  verbal: 'Confirmed by phone',
}

export const MESSAGE_TEMPLATE_LABELS: Record<MessageTemplate, string> = {
  delivery_confirmation: 'Confirmation email',
  reminder: 'Reminder email',
  delivered: 'Delivery summary',
  onboarding_request: 'Onboarding request',
  change_request: 'Change request (to staff)',
}

export const MESSAGE_STATUS_LABELS: Record<MessageStatus, string> = {
  queued: 'Queued',
  sending: 'Sending',
  sent: 'Sent',
  failed: 'Failed',
  skipped: 'Not sent',
}

/** "2026-12-15" → "Tue, Dec 15" for compact schedule cards. */
const shortFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
export function formatShortDate(date: string | null | undefined): string {
  if (!date) return 'No date'
  const [y, m, d] = date.split('-').map(Number)
  if (!y || !m || !d) return date
  return shortFmt.format(new Date(Date.UTC(y, m - 1, d)))
}
