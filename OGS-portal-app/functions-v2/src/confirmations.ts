/**
 * Customer confirmation (docs/OPERATIONS_WORKFLOW.md step 3).
 *
 *   orderLink           PUBLIC https function behind the email buttons
 *                       (v2 Hosting rewrites /r to it). GET shows a branded
 *                       page with a button; only the POST from that button
 *                       changes the order, because mail scanners open links.
 *   confirmationSweep   every hour: one reminder after 24h without an
 *                       answer, "no_response" after 48h; also retries emails
 *                       that did not go out.
 *
 * A link names one order + schedule version (lib/linkToken.ts). It is single
 * use: once any answer is recorded for that version, it only shows the answer.
 */
import { ENFORCE_APP_CHECK } from './runtime'
import { onRequest, type Request } from 'firebase-functions/v2/https'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { logger } from 'firebase-functions/v2'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import {
  COLLECTIONS,
  confirmationAction,
  messageId,
  paths,
  SUBCOLLECTIONS,
  type Customer,
  type Order,
} from '@ogs/shared'
import type { Response } from 'express'
import { adminAuth, db } from './admin'
import { DISPATCH_EMAIL, EMAIL_SECRETS, linkSigningKey } from './config'
import { deliverMessage, messageRef, orderingContactEmail, queueMessage, retryPendingMessages } from './email/outbox'
import { linkPage, longDate, windowLabel, type LinkPageData } from './email/templates'
import { verifyLinkToken } from './lib/linkToken'

void ENFORCE_APP_CHECK // imported first for setGlobalOptions; a public link carries no App Check token.

type LinkAction = 'confirm' | 'change'

/** What a link resolves to, before or after applying it. */
export type LinkState =
  | { kind: 'invalid' | 'expired' | 'missing' | 'inactive' | 'superseded' | 'closed' }
  | { kind: 'open'; order: Order }
  | { kind: 'answered'; order: Order; state: 'confirmed' | 'verbal' | 'change_requested' }

export function classifyLink(order: Order | null, version: number): LinkState {
  if (!order) return { kind: 'missing' }
  if (order.status === 'cancelled') return { kind: 'inactive' }
  if ((order.schedule?.version ?? 0) !== version) return { kind: 'superseded' }
  if (order.status !== 'awaiting_confirmation' && order.status !== 'scheduled') return { kind: 'closed' }
  const state = order.confirmation?.scheduleVersion === version ? order.confirmation.state : 'pending'
  if (state === 'confirmed' || state === 'verbal' || state === 'change_requested') return { kind: 'answered', order, state }
  return { kind: 'open', order }
}

function details(order: Order): [string, string][] {
  return [
    ['Order', order.number ?? ''],
    ['When', `${longDate(order.schedule?.date)}, ${windowLabel(order.schedule?.window)}`],
    ['Where', `${order.customerSnapshot?.locationLabel ?? ''}\n${order.customerSnapshot?.address ?? ''}`],
  ]
}

export function pageFor(state: LinkState, action: LinkAction, token: string, justApplied = false): LinkPageData {
  switch (state.kind) {
    case 'invalid':
    case 'missing':
      return { title: 'This link is not valid', message: 'Please use the buttons in your most recent email from Ohio Gas Supply, or reply to that email.' }
    case 'expired':
      return { title: 'This link has expired', message: 'Please reply to your most recent email from Ohio Gas Supply and we will help.' }
    case 'inactive':
      return { title: 'This order is no longer active', message: 'Please reply to your email from Ohio Gas Supply if you have questions.' }
    case 'superseded':
      return { title: 'This schedule was updated', message: 'We have sent you a newer email with the current date and time. Please use the buttons in that email.' }
    case 'closed':
      return { title: 'This delivery is complete', message: 'There is nothing to confirm. Thank you!' }
    case 'answered':
      if (state.state === 'change_requested')
        return {
          title: justApplied ? 'Thanks, we got your request' : 'We already have your change request',
          message: 'Someone from Ohio Gas Supply will contact you to arrange a new time.',
          details: details(state.order),
        }
      return {
        title: justApplied ? 'Delivery confirmed. Thank you!' : 'This delivery is already confirmed',
        message: action === 'change' && !justApplied ? 'To change it now, please reply to your confirmation email.' : 'We will see you then.',
        details: details(state.order),
      }
    case 'open':
      return action === 'confirm'
        ? { title: 'Confirm your delivery', message: 'Tap the button to confirm this delivery.', details: details(state.order), form: { token, action, submitLabel: 'Confirm delivery', withNote: false } }
        : { title: 'Request a change', message: 'Tell us what should change and we will contact you.', details: details(state.order), form: { token, action, submitLabel: 'Send change request', withNote: true } }
  }
}

/** Staff to tell about a change request: the assigned owner and the account owner; dispatch if neither has an email. */
async function staffRecipients(order: Order): Promise<string> {
  const customer = (await db.doc(paths.customer(order.customerId)).get()).data() as Customer | undefined
  const uids = [order.schedule?.assignedUid, customer?.accountOwnerUid].filter((u): u is string => typeof u === 'string' && u.length > 0)
  const users = await Promise.all([...new Set(uids)].map((uid) => adminAuth.getUser(uid).catch(() => null)))
  const emails = [...new Set(users.map((u) => u?.email).filter((e): e is string => !!e))]
  return (emails.length ? emails : [DISPATCH_EMAIL]).join(', ')
}

/** Applies a customer's answer once. Returns the resulting state and the staff email to send, if any. */
export async function applyLinkAction(
  orderId: string,
  version: number,
  action: LinkAction,
  note: string | null,
): Promise<{ state: LinkState; applied: boolean; messageId: string | null }> {
  const orderRef = db.doc(paths.order(orderId))
  const pre = await orderRef.get()
  const preState = classifyLink(pre.exists ? (pre.data() as Order) : null, version)
  if (preState.kind !== 'open') return { state: preState, applied: false, messageId: null }
  const recipients = action === 'change' ? await staffRecipients(preState.order) : null

  const evRef = orderRef.collection(SUBCOLLECTIONS.events).doc(`link-v${version}-${action}`)
  const changeMsgId = messageId(orderId, 'change_request', version)
  return db.runTransaction(async (tx) => {
    const [snap, ev, msg] = await tx.getAll(orderRef, evRef, messageRef(changeMsgId))
    const order = snap?.exists ? (snap.data() as Order) : null
    const state = classifyLink(order, version)
    if (state.kind !== 'open' || ev?.exists) return { state, applied: false, messageId: null }

    const now = FieldValue.serverTimestamp()
    const base = { ...state.order.confirmation, scheduleVersion: version, respondedAt: now, respondedBy: 'customer' }
    const event = (type: string, after: Record<string, unknown>) => ({
      type,
      actorUid: 'customer',
      at: now,
      before: { status: state.order.status, confirmationState: state.order.confirmation?.state ?? null },
      after,
      reason: note,
    })
    if (action === 'confirm') {
      tx.update(orderRef, { status: 'scheduled', confirmation: { ...base, state: 'confirmed' } })
      tx.create(evRef, event('confirmation.confirmed', { status: 'scheduled', confirmationState: 'confirmed', scheduleVersion: version }))
      const next = { ...state.order, status: 'scheduled' as const }
      return { state: { kind: 'answered' as const, order: next, state: 'confirmed' as const }, applied: true, messageId: null }
    }
    tx.update(orderRef, { confirmation: { ...base, state: 'change_requested', note } })
    tx.create(evRef, event('confirmation.change_requested', { confirmationState: 'change_requested', scheduleVersion: version, note }))
    const queued = queueMessage(tx, {
      template: 'change_request',
      orderId,
      customerId: state.order.customerId,
      scheduleVersion: version,
      to: recipients,
      exists: msg?.exists ?? false,
    })
    return { state: { kind: 'answered' as const, order: state.order, state: 'change_requested' as const }, applied: true, messageId: queued }
  })
}

function send(res: Response, status: number, page: LinkPageData): void {
  res
    .status(status)
    .set({
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    })
    .send(linkPage(page))
}

function param(req: Request, name: string): string | null {
  const body = (req.body ?? {}) as Record<string, unknown>
  const v = req.method === 'POST' ? (body[name] ?? req.query[name]) : req.query[name]
  return typeof v === 'string' ? v : null
}

export const orderLink = onRequest({ secrets: EMAIL_SECRETS, cors: false, maxInstances: 10 }, async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).set('allow', 'GET, POST').send('Method not allowed')
    return
  }
  const action: LinkAction = param(req, 'a') === 'change' ? 'change' : 'confirm'
  const token = param(req, 't') ?? ''
  const verified = verifyLinkToken(token, linkSigningKey())
  if (!verified.ok) {
    send(res, 400, pageFor({ kind: verified.reason }, action, token))
    return
  }
  const { orderId, version } = verified.claims
  try {
    if (req.method === 'GET') {
      const snap = await db.doc(paths.order(orderId)).get()
      send(res, 200, pageFor(classifyLink(snap.exists ? (snap.data() as Order) : null, version), action, token))
      return
    }
    const rawNote = param(req, 'note')
    const note = rawNote ? rawNote.trim().slice(0, 1000) || null : null
    const result = await applyLinkAction(orderId, version, action, note)
    if (result.messageId) await deliverMessage(result.messageId)
    send(res, 200, pageFor(result.state, action, token, result.applied))
  } catch (e) {
    logger.error('orderLink failed', { orderId, error: e instanceof Error ? e.message : String(e) })
    send(res, 500, { title: 'Something went wrong', message: 'Please try again in a minute, or reply to your email from Ohio Gas Supply.' })
  }
})

// ── Hourly sweep ────────────────────────────────────────────────────────────

export interface SweepResult {
  reminded: string[]
  flagged: string[]
  retried: number
}

/** The sweep body; exported so tests can run it at a chosen time. */
export async function runConfirmationSweep(nowMs: number = Date.now()): Promise<SweepResult> {
  const result: SweepResult = { reminded: [], flagged: [], retried: 0 }
  const open = await db.collection(COLLECTIONS.orders).where('status', '==', 'awaiting_confirmation').get()
  for (const doc of open.docs) {
    const o = doc.data() as Order
    const c = o.confirmation
    if (!c || c.state !== 'pending') continue
    const requestedAtMs = (c.requestedAt as Timestamp | null | undefined)?.toMillis?.() ?? null
    const action = confirmationAction({ requestedAtMs, nowMs, reminded: !!c.remindedAt })
    if (action === 'none') continue
    const version = o.schedule?.version ?? 0
    const evRef = doc.ref.collection(SUBCOLLECTIONS.events).doc(`sweep-${action}-v${version}`)
    const msgRef = messageRef(messageId(doc.id, 'reminder', version))
    try {
      const queued = await db.runTransaction(async (tx) => {
        const [snap, ev, msg] = await tx.getAll(doc.ref, evRef, msgRef)
        const cur = snap?.data() as Order | undefined
        if (!cur || ev?.exists || cur.status !== 'awaiting_confirmation' || cur.confirmation?.state !== 'pending' || (cur.schedule?.version ?? 0) !== version) {
          return null
        }
        const now = FieldValue.serverTimestamp()
        const event = (type: string, after: Record<string, unknown>) => ({ type, actorUid: 'system', at: now, before: { confirmationState: 'pending' }, after, reason: null })
        if (action === 'no_response') {
          tx.update(doc.ref, { 'confirmation.state': 'no_response' })
          tx.create(evRef, event('confirmation.no_response', { confirmationState: 'no_response', scheduleVersion: version }))
          return 'flagged'
        }
        const to = await orderingContactEmail(tx, cur.customerId)
        tx.update(doc.ref, { 'confirmation.remindedAt': now })
        tx.create(evRef, event('confirmation.reminder_sent', { scheduleVersion: version, emailTo: to }))
        queueMessage(tx, { template: 'reminder', orderId: doc.id, customerId: cur.customerId, scheduleVersion: version, to, exists: msg?.exists ?? false })
        return 'reminded'
      })
      if (queued === 'flagged') result.flagged.push(doc.id)
      if (queued === 'reminded') {
        result.reminded.push(doc.id)
        await deliverMessage(msgRef.id, { nowMs })
      }
    } catch (e) {
      logger.error('confirmation sweep failed for order', { orderId: doc.id, error: e instanceof Error ? e.message : String(e) })
    }
  }
  result.retried = await retryPendingMessages(nowMs)
  return result
}

export const confirmationSweep = onSchedule(
  // Cloud Scheduler is not available in us-east5, so this one function runs in us-east4.
  { region: 'us-east4', schedule: 'every 60 minutes', timeZone: 'America/New_York', secrets: EMAIL_SECRETS, retryCount: 0 },
  async () => {
    const r = await runConfirmationSweep()
    logger.info('confirmation sweep', { reminded: r.reminded.length, flagged: r.flagged.length, retried: r.retried })
  },
)
