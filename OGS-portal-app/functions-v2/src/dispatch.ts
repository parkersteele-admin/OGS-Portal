/**
 * Scheduling (docs/OPERATIONS_WORKFLOW.md step 2) and the staff side of
 * confirmation (step 3).
 *
 *   scheduleOrder   admin/staff: date + window + who delivers. Bumps
 *                   schedule.version, sets awaiting_confirmation, writes an
 *                   event, and emails the ordering contact (once per version).
 *   confirmByPhone  admin/staff: awaiting_confirmation → scheduled (verbal).
 *
 * Idempotent on requestId (the event doc id), like every v2 callable.
 */
import { ENFORCE_APP_CHECK } from './runtime'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { FieldValue } from 'firebase-admin/firestore'
import {
  LINDE_ASSIGNEE,
  messageId,
  paths,
  SCHEDULABLE_STATUSES,
  SUBCOLLECTIONS,
  todayBusinessDate,
  validateScheduleInput,
  type AppRole,
  type EmailOutcome,
  type Message,
  type Order,
  type OrderActionResponse,
  type OrderConfirmation,
  type OrderSchedule,
  type ScheduleOrderResponse,
} from '@ogs/shared'
import { adminAuth, db } from './admin'
import { EMAIL_SECRETS } from './config'
import { deliverMessage, messageRef, orderingContactEmail, queueMessage } from './email/outbox'
import { auditEvent, validOrThrow } from './lib/audit'
import { asRecord, optionalNote, requireId, requireRequestId, requireRole } from './lib/callable'
import { isAppRole, ROLE_CLAIM } from './roles'

const OFFICE: readonly AppRole[] = ['admin', 'staff']

export const orderEventRef = (orderId: string, eventId: string) => db.doc(`${paths.orderEvents(orderId)}/${eventId}`)

/** The assignee must hold an appRole (an owner, or a driver). */
async function requireAssignableUser(uid: string): Promise<void> {
  const user = await adminAuth.getUser(uid).catch(() => null)
  if (!user || user.disabled || !isAppRole(user.customClaims?.[ROLE_CLAIM])) {
    throw new HttpsError('invalid-argument', 'assignee: Choose an app user or Linde.', { fields: { assignee: 'Choose an app user or Linde.' } })
  }
}

// ── scheduleOrder ───────────────────────────────────────────────────────────

export const scheduleOrder = onCall({ enforceAppCheck: ENFORCE_APP_CHECK, secrets: EMAIL_SECRETS }, async (request): Promise<ScheduleOrderResponse> => {
  const actor = requireRole(request, OFFICE)
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const orderId = requireId(data.orderId, 'orderId')
  const input = validOrThrow(validateScheduleInput(data, todayBusinessDate()))
  const linde = input.assignee === LINDE_ASSIGNEE
  if (!linde) await requireAssignableUser(input.assignee)

  const orderRef = db.doc(paths.order(orderId))
  const evRef = orderRef.collection(SUBCOLLECTIONS.events).doc(requestId)

  const result = await db.runTransaction(async (tx) => {
    const [orderSnap, evSnap] = await tx.getAll(orderRef, evRef)
    if (!orderSnap?.exists) throw new HttpsError('not-found', `Order ${orderId} not found.`)
    const order = orderSnap.data() as Order
    if (evSnap?.exists) return { status: order.status, version: order.schedule?.version ?? 0, queued: false, replayed: true }
    if (!SCHEDULABLE_STATUSES.includes(order.status)) {
      throw new HttpsError('failed-precondition', `Order is ${order.status}; only released, undelivered orders can be scheduled.`)
    }

    const version = (order.schedule?.version ?? 0) + 1
    const msgId = messageId(orderId, 'delivery_confirmation', version)
    const [msgSnap, to] = [await tx.get(messageRef(msgId)), await orderingContactEmail(tx, order.customerId)]

    const schedule: OrderSchedule = { date: input.date, window: input.window, assignedUid: linde ? null : input.assignee, version }
    const confirmation: OrderConfirmation = {
      state: 'pending',
      respondedAt: null,
      respondedBy: null,
      scheduleVersion: version,
      requestedAt: FieldValue.serverTimestamp() as unknown as OrderConfirmation['requestedAt'],
      remindedAt: null,
      note: null,
    }
    const fulfilledBy = linde ? 'linde' : 'ogs'
    tx.update(orderRef, { schedule, confirmation, fulfilledBy, status: 'awaiting_confirmation' })
    tx.create(
      evRef,
      auditEvent(
        version === 1 ? 'order.scheduled' : 'order.rescheduled',
        actor,
        { status: order.status, schedule: order.schedule ?? null, fulfilledBy: order.fulfilledBy ?? null, confirmation: order.confirmation ?? null },
        { status: 'awaiting_confirmation', schedule, fulfilledBy, emailTo: to },
      ),
    )
    const queued = queueMessage(tx, {
      template: 'delivery_confirmation',
      orderId,
      customerId: order.customerId,
      scheduleVersion: version,
      to,
      exists: msgSnap.exists,
    })
    return { status: 'awaiting_confirmation' as const, version, queued: queued !== null, replayed: false }
  })

  const id = messageId(orderId, 'delivery_confirmation', result.version)
  const email = result.queued ? await deliverMessage(id) : await readEmailOutcome(id)
  return { orderId, status: result.status, scheduleVersion: result.version, email, replayed: result.replayed }
})

async function readEmailOutcome(id: string): Promise<EmailOutcome | null> {
  const snap = await messageRef(id).get()
  const m = snap.data() as Message | undefined
  return m ? { messageId: id, status: m.status, to: m.to || null, error: m.error } : null
}

// ── confirmByPhone ──────────────────────────────────────────────────────────

export const confirmByPhone = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<OrderActionResponse> => {
  const actor = requireRole(request, OFFICE)
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const orderId = requireId(data.orderId, 'orderId')
  const note = optionalNote(data.note, 'note', 1000)

  const orderRef = db.doc(paths.order(orderId))
  const evRef = orderRef.collection(SUBCOLLECTIONS.events).doc(requestId)
  return db.runTransaction(async (tx) => {
    const [orderSnap, evSnap] = await tx.getAll(orderRef, evRef)
    if (!orderSnap?.exists) throw new HttpsError('not-found', `Order ${orderId} not found.`)
    const order = orderSnap.data() as Order
    if (evSnap?.exists) return { orderId, status: order.status, replayed: true }
    if (order.status !== 'awaiting_confirmation') {
      throw new HttpsError('failed-precondition', `Order is ${order.status}; only orders awaiting confirmation can be confirmed.`)
    }
    const confirmation = {
      ...(order.confirmation ?? { requestedAt: null, remindedAt: null }),
      state: 'verbal' as const,
      respondedAt: FieldValue.serverTimestamp(),
      respondedBy: actor.uid,
      scheduleVersion: order.schedule?.version ?? 0,
      note,
    }
    tx.update(orderRef, { status: 'scheduled', confirmation })
    tx.create(
      evRef,
      auditEvent(
        'confirmation.verbal',
        actor,
        { status: order.status, confirmationState: order.confirmation?.state ?? null },
        { status: 'scheduled', confirmationState: 'verbal', scheduleVersion: confirmation.scheduleVersion },
        note,
      ),
    )
    return { orderId, status: 'scheduled' as const, replayed: false }
  })
})
