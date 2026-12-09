/**
 * v2_messages outbox. A message is created INSIDE the transaction that
 * causes it, with the deterministic id messageId(orderId, template,
 * scheduleVersion). tx.create fails if it exists, so a (order, template,
 * version) email can never be queued twice.
 *
 * deliverMessage() then claims it (queued → sending) in a transaction, renders
 * it from the CURRENT order, and sends it through Resend with the message id
 * as the Idempotency-Key, so a retry after a crash cannot send it twice
 * either. The hourly sweep retries queued/sending messages younger than 23h
 * (inside Resend's 24h idempotency window).
 */
import { logger } from 'firebase-functions/v2'
import { FieldValue, Timestamp, type Transaction } from 'firebase-admin/firestore'
import {
  COLLECTIONS,
  messageId,
  paths,
  type Contact,
  type EmailOutcome,
  type Message,
  type MessageTemplate,
  type Order,
} from '@ogs/shared'
import { db } from '../admin'
import { DISPATCH_EMAIL, EMAIL_FROM, IN_EMULATOR, linkSigningKey, PUBLIC_BASE_URL, RESEND_API_KEY } from '../config'
import { signLinkToken } from '../lib/linkToken'
import { changeRequestEmail, confirmationEmail, deliveredEmail, type RenderedEmail } from './templates'

export const messageRef = (id: string) => db.doc(paths.message(id))

/** Retry window for stuck messages: inside Resend's 24h idempotency window. */
export const RETRY_MAX_AGE_MS = 23 * 3600_000
export const RETRY_MIN_AGE_MS = 10 * 60_000

/** First ordering contact with an email who has not opted out. Read inside the caller's transaction. */
export async function orderingContactEmail(tx: Transaction, customerId: string): Promise<string | null> {
  const snap = await tx.get(db.collection(paths.contacts(customerId)).where('isOrdering', '==', true))
  const contacts = snap.docs
    .map((d) => d.data() as Contact)
    .filter((c) => typeof c.email === 'string' && c.email.includes('@') && !c.emailOptOut)
    .sort((a, b) => a.name.localeCompare(b.name))
  return contacts[0]?.email ?? null
}

/**
 * Queues one message in the caller's transaction (all reads must be done).
 * With no recipient it is recorded as skipped, so staff can see no email went
 * out. Returns the id, or null when that (order, template, version) message
 * already exists.
 */
export function queueMessage(
  tx: Transaction,
  args: {
    template: MessageTemplate
    orderId: string
    customerId: string
    scheduleVersion: number | null
    to: string | null
    exists: boolean
    skipReason?: string
  },
): string | null {
  const id = messageId(args.orderId, args.template, args.scheduleVersion)
  if (args.exists) return null
  tx.create(messageRef(id), {
    to: args.to ?? '',
    template: args.template,
    orderId: args.orderId,
    customerId: args.customerId,
    scheduleVersion: args.scheduleVersion,
    status: args.to ? 'queued' : 'skipped',
    providerId: null,
    sentAt: null,
    error: args.to ? null : (args.skipReason ?? 'No ordering contact with an email address.'),
    subject: null,
    createdAt: FieldValue.serverTimestamp(),
  })
  return id
}

// ── Rendering from the current order ───────────────────────────────────────

class Superseded extends Error {}

export function linkUrls(orderId: string, version: number): { confirmUrl: string; changeUrl: string } {
  const t = encodeURIComponent(signLinkToken({ orderId, version }, linkSigningKey()))
  return { confirmUrl: `${PUBLIC_BASE_URL}/r?a=confirm&t=${t}`, changeUrl: `${PUBLIC_BASE_URL}/r?a=change&t=${t}` }
}

async function render(msg: Message): Promise<RenderedEmail> {
  const orderSnap = msg.orderId ? await db.doc(paths.order(msg.orderId)).get() : null
  if (!orderSnap?.exists) throw new Superseded('The order no longer exists.')
  const order = orderSnap.data() as Order
  const snap = order.customerSnapshot ?? { name: 'Customer', locationLabel: '', address: '' }
  const number = order.number ?? 'your order'
  const productLines = (order.lines ?? []).filter((l) => !l.isDeliveryFee)

  switch (msg.template) {
    case 'delivery_confirmation':
    case 'reminder': {
      if (order.status !== 'awaiting_confirmation' || order.schedule?.version !== msg.scheduleVersion) {
        throw new Superseded('The schedule changed or was answered before this email went out.')
      }
      if (!order.schedule.date) throw new Superseded('The order has no delivery date.')
      return confirmationEmail({
        reminder: msg.template === 'reminder',
        customerName: snap.name,
        orderNumber: number,
        date: order.schedule.date,
        window: order.schedule.window,
        locationLabel: snap.locationLabel,
        address: snap.address,
        items: productLines.map((l) => ({ description: l.description, qty: l.qty })),
        ...linkUrls(orderSnap.id, order.schedule.version),
      })
    }
    case 'delivered': {
      const d = order.delivery
      if (!d) throw new Superseded('The order has no delivery record.')
      const typeIds = (order.assetMoves ?? []).map((m) => m.assetTypeId)
      const typeSnaps = typeIds.length ? await db.getAll(...typeIds.map((id) => db.doc(paths.assetType(id)))) : []
      const names = new Map(typeSnaps.map((s) => [s.id, (s.get('name') as string | undefined) ?? s.id]))
      return deliveredEmail({
        customerName: snap.name,
        orderNumber: number,
        deliveredOn: d.deliveredOn ?? order.schedule?.date ?? '',
        outcome: d.outcome,
        locationLabel: snap.locationLabel,
        address: snap.address,
        items: productLines.map((l) => ({ description: l.description, ordered: l.qty, delivered: l.deliveredQty ?? 0 })),
        assets: (order.assetMoves ?? []).map((m) => ({ name: names.get(m.assetTypeId) ?? m.assetTypeId, delivered: m.delivered, returned: m.returned })),
      })
    }
    case 'change_request':
      return changeRequestEmail({
        customerName: snap.name,
        orderNumber: number,
        date: order.schedule?.date ?? null,
        window: order.schedule?.window ?? null,
        note: order.confirmation?.note ?? null,
        orderUrl: `${PUBLIC_BASE_URL}/orders/${orderSnap.id}`,
      })
    default:
      throw new Superseded(`Template ${msg.template} is not sent by functions-v2.`)
  }
}

// ── Transport ───────────────────────────────────────────────────────────────

/** Emails captured in the emulator (no network). Exposed for in-process tests. */
export const capturedEmails: Array<{ id: string; to: string[]; email: RenderedEmail }> = []

async function transport(id: string, to: string[], email: RenderedEmail): Promise<string> {
  if (IN_EMULATOR) {
    capturedEmails.push({ id, to, email })
    logger.info('email (emulator: not sent)', { id, to, subject: email.subject })
    return `emulator-${id}`
  }
  const key = RESEND_API_KEY.value()
  if (!key) throw new Error('RESEND_API_KEY is not configured.')
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'idempotency-key': id },
    body: JSON.stringify({ from: EMAIL_FROM, to, reply_to: DISPATCH_EMAIL, subject: email.subject, html: email.html, text: email.text }),
  })
  const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string }
  if (!res.ok || !body.id) throw new Error(`Resend ${res.status}: ${body.message ?? 'send failed'}`)
  return body.id
}

function outcome(id: string, m: Partial<Message>): EmailOutcome {
  return { messageId: id, status: m.status ?? 'queued', to: m.to || null, error: m.error ?? null }
}

/**
 * Sends a queued message at most once. Safe to call repeatedly and
 * concurrently: only the caller that moves it queued → sending sends it
 * (or, with retryStuck, a 'sending' message older than RETRY_MIN_AGE_MS).
 */
export async function deliverMessage(id: string, opts: { retryStuck?: boolean; nowMs?: number } = {}): Promise<EmailOutcome> {
  const ref = messageRef(id)
  const nowMs = opts.nowMs ?? Date.now()
  const claimed = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists) return null
    const m = snap.data() as Message & { claimedAt?: Timestamp }
    const stuck = opts.retryStuck && m.status === 'sending' && (m.claimedAt?.toMillis() ?? 0) < nowMs - RETRY_MIN_AGE_MS
    if (m.status !== 'queued' && !stuck) return { claimed: false as const, m }
    tx.update(ref, { status: 'sending', claimedAt: Timestamp.fromMillis(nowMs) })
    return { claimed: true as const, m }
  })
  if (!claimed) return { messageId: id, status: 'failed', to: null, error: 'Message not found.' }
  if (!claimed.claimed) return outcome(id, claimed.m)

  const m = claimed.m
  try {
    const email = await render(m)
    const providerId = await transport(id, m.to.split(',').map((s) => s.trim()).filter(Boolean), email)
    const patch = { status: 'sent' as const, providerId, sentAt: FieldValue.serverTimestamp(), error: null, subject: email.subject }
    await ref.update(patch)
    return outcome(id, { ...m, ...patch, sentAt: null })
  } catch (e) {
    const superseded = e instanceof Superseded
    const error = e instanceof Error ? e.message : String(e)
    const patch = { status: superseded ? ('skipped' as const) : ('failed' as const), error }
    await ref.update(patch)
    if (!superseded) logger.error('email send failed', { id, error })
    return outcome(id, { ...m, ...patch })
  }
}

/** Retries queued and stuck messages created 10 min – 23 h ago. */
export async function retryPendingMessages(nowMs: number = Date.now()): Promise<number> {
  const snap = await db.collection(COLLECTIONS.messages).where('status', 'in', ['queued', 'sending']).limit(200).get()
  let n = 0
  for (const doc of snap.docs) {
    const created = (doc.get('createdAt') as Timestamp | null)?.toMillis() ?? 0
    const age = nowMs - created
    if (age < RETRY_MIN_AGE_MS) continue
    if (age > RETRY_MAX_AGE_MS) {
      await doc.ref.update({ status: 'failed', error: 'Not sent within 23 hours; not retried to avoid a duplicate.' })
      continue
    }
    await deliverMessage(doc.id, { retryStuck: true, nowMs })
    n += 1
  }
  return n
}
