/**
 * Delivery and review (docs/OPERATIONS_WORKFLOW.md steps 4–5).
 *
 *   recordDelivery   admin/staff, or the driver assigned to the order.
 *                    Writes delivered quantities, asset counts and ledger
 *                    movements (drop-off +, pick-up −), stores the optional
 *                    BOL photo and signature in Storage (v2/orders/{id}/…,
 *                    function-only), sets delivered_needs_review (+ exception
 *                    unless delivered) and emails the customer a summary.
 *   reviewDelivery   admin/staff: corrects quantities / counts with a required
 *                    reason. Originals stay in the event; asset changes are
 *                    appended to the ledger as adjustments.
 *   markReadyToBill  admin/staff: delivered_needs_review → ready_to_bill.
 *   getDeliveryFile  reads the BOL photo or signature back for the app.
 */
import { ENFORCE_APP_CHECK } from './runtime'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { FieldValue } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'
import {
  applyDeliveredQuantities,
  assetMovesFrom,
  COLLECTIONS,
  DELIVERABLE_STATUSES,
  deliveryMovements,
  exceptionForOutcome,
  messageId,
  paths,
  parseAssetCounts,
  parseLineCounts,
  reviewDiff,
  SUBCOLLECTIONS,
  todayBusinessDate,
  validateDeliveryInput,
  type AppRole,
  type GetDeliveryFileResponse,
  type Order,
  type OrderActionResponse,
  type OrderDelivery,
  type Problems,
  type ReviewDeliveryResponse,
  type UploadedFile,
} from '@ogs/shared'
import { db } from './admin'
import { EMAIL_SECRETS } from './config'
import { deliverMessage, messageRef, orderingContactEmail, queueMessage } from './email/outbox'
import { writeAssetMovement } from './assets'
import { auditEvent } from './lib/audit'
import { asRecord, optionalNote, requireEnum, requireId, requireRequestId, requireRole, type Actor } from './lib/callable'

const OFFICE: readonly AppRole[] = ['admin', 'staff']

function invalid(errors: Problems): never {
  const [field, message] = Object.entries(errors)[0] ?? ['input', 'Invalid input.']
  throw new HttpsError('invalid-argument', `${field}: ${message}`, { fields: errors })
}

/** Drivers may act only on orders assigned to them. */
function requireOrderAccess(actor: Actor, order: Order): void {
  if (actor.role === 'driver' && order.schedule?.assignedUid !== actor.uid) {
    throw new HttpsError('permission-denied', 'This order is not assigned to you.')
  }
}

// ── Files ───────────────────────────────────────────────────────────────────

const MAX_PHOTO_BYTES = 6 * 1024 * 1024
const MAX_SIGNATURE_BYTES = 512 * 1024
const IMAGE_TYPES: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': { ext: 'png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/webp': { ext: 'webp', magic: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
}

/** Decodes and checks an uploaded image: allowed type, real image bytes, size limit. */
export function parseUpload(raw: unknown, field: string, maxBytes: number, types: readonly string[]): { bytes: Buffer; contentType: string; ext: string } | null {
  if (raw === undefined || raw === null) return null
  const f = raw as Partial<UploadedFile>
  if (typeof f.contentType !== 'string' || !types.includes(f.contentType) || typeof f.base64 !== 'string') {
    throw new HttpsError('invalid-argument', `${field}: must be one of ${types.join(', ')}.`, { fields: { [field]: 'Unsupported file.' } })
  }
  if (f.base64.length > Math.ceil((maxBytes * 4) / 3) + 4) {
    throw new HttpsError('invalid-argument', `${field}: file is too large.`, { fields: { [field]: 'File is too large.' } })
  }
  const bytes = Buffer.from(f.base64, 'base64')
  const kind = IMAGE_TYPES[f.contentType]
  if (bytes.length === 0 || bytes.length > maxBytes || !kind?.magic(bytes)) {
    throw new HttpsError('invalid-argument', `${field}: not a valid image.`, { fields: { [field]: 'Not a valid image.' } })
  }
  return { bytes, contentType: f.contentType, ext: kind.ext }
}

/** Function-only Storage path (storage.rules deny every client). */
export const deliveryFilePath = (orderId: string, requestId: string, kind: 'bol' | 'signature', ext: string) =>
  `v2/orders/${orderId}/delivery/${requestId}-${kind}.${ext}`

async function store(path: string, file: { bytes: Buffer; contentType: string }): Promise<void> {
  await getStorage().bucket().file(path).save(file.bytes, { contentType: file.contentType, resumable: false, metadata: { cacheControl: 'private, max-age=0' } })
}

// ── recordDelivery ──────────────────────────────────────────────────────────

export const recordDelivery = onCall(
  { enforceAppCheck: ENFORCE_APP_CHECK, secrets: EMAIL_SECRETS, memory: '512MiB' },
  async (request): Promise<OrderActionResponse> => {
    const actor = requireRole(request, ['admin', 'staff', 'driver'])
    const data = asRecord(request.data)
    const requestId = requireRequestId(data.requestId)
    const orderId = requireId(data.orderId, 'orderId')
    const photo = parseUpload(data.bolPhoto, 'bolPhoto', MAX_PHOTO_BYTES, ['image/jpeg', 'image/png', 'image/webp'])
    const signature = parseUpload(data.signature, 'signature', MAX_SIGNATURE_BYTES, ['image/png'])

    const orderRef = db.doc(paths.order(orderId))
    const evRef = orderRef.collection(SUBCOLLECTIONS.events).doc(requestId)

    // Validate against the current order before uploading anything.
    const pre = await orderRef.get()
    if (!pre.exists) throw new HttpsError('not-found', `Order ${orderId} not found.`)
    const preOrder = pre.data() as Order
    requireOrderAccess(actor, preOrder)
    if (!(await evRef.get()).exists) {
      if (!DELIVERABLE_STATUSES.includes(preOrder.status)) {
        throw new HttpsError('failed-precondition', `Order is ${preOrder.status}; a delivery can only be recorded on a scheduled order.`)
      }
      const checked = validateDeliveryInput(data, preOrder.lines ?? [], todayBusinessDate())
      if (!checked.ok) invalid(checked.errors)
    }

    // Deterministic paths (requestId): a retry overwrites the same objects.
    const bolPath = photo ? deliveryFilePath(orderId, requestId, 'bol', photo.ext) : null
    const signaturePath = signature ? deliveryFilePath(orderId, requestId, 'signature', signature.ext) : null
    if (photo && bolPath) await store(bolPath, photo)
    if (signature && signaturePath) await store(signaturePath, signature)

    const result = await db.runTransaction(async (tx) => {
      const [orderSnap, evSnap] = await tx.getAll(orderRef, evRef)
      const order = orderSnap?.data() as Order | undefined
      if (!order) throw new HttpsError('not-found', `Order ${orderId} not found.`)
      if (evSnap?.exists) return { status: order.status, queued: false, replayed: true }
      requireOrderAccess(actor, order)
      if (!DELIVERABLE_STATUSES.includes(order.status)) {
        throw new HttpsError('failed-precondition', `Order is ${order.status}; a delivery can only be recorded on a scheduled order.`)
      }
      const checked = validateDeliveryInput(data, order.lines ?? [], todayBusinessDate())
      if (!checked.ok) invalid(checked.errors)
      const input = checked.value

      const typeIds = input.assets.map((a) => a.assetTypeId)
      const typeSnaps = typeIds.length ? await tx.getAll(...typeIds.map((id) => db.doc(paths.assetType(id)))) : []
      const unknown = typeSnaps.find((s) => !s.exists)
      if (unknown) invalid({ [`assets.${unknown.id}`]: 'Unknown asset type.' })
      const version = order.schedule?.version ?? 0
      const msgId = messageId(orderId, 'delivered', version)
      const msgSnap = await tx.get(messageRef(msgId))
      const to = await orderingContactEmail(tx, order.customerId)

      const lines = applyDeliveredQuantities(order.lines ?? [], input.lines)
      const assetMoves = assetMovesFrom(input.assets)
      const exception = exceptionForOutcome(input.outcome, input.notes)
      const delivery: Omit<OrderDelivery, 'completedAt'> & { completedAt: FieldValue } = {
        deliveredOn: input.deliveredOn,
        completedAt: FieldValue.serverTimestamp(),
        recordedBy: actor.uid,
        outcome: input.outcome,
        notes: input.notes,
        bolPath,
        signaturePath,
      }
      tx.update(orderRef, { lines, assetMoves, delivery, exception, status: 'delivered_needs_review' })
      for (const planned of deliveryMovements({
        orderId,
        customerId: order.customerId,
        locationId: order.locationId,
        businessDate: input.deliveredOn,
        recordedBy: actor.uid,
        moves: assetMoves,
      })) {
        writeAssetMovement(tx, db.collection(COLLECTIONS.assetMovements).doc(planned.id), planned.movement)
      }
      tx.create(
        evRef,
        auditEvent(
          'order.delivered',
          actor,
          { status: order.status },
          {
            status: 'delivered_needs_review',
            outcome: input.outcome,
            deliveredOn: input.deliveredOn,
            lines: input.lines.map((l) => ({ index: l.index, description: order.lines[l.index]?.description ?? '', qty: order.lines[l.index]?.qty ?? 0, deliveredQty: l.deliveredQty })),
            assetMoves,
            exception,
            bolPath,
            signaturePath,
            emailTo: to,
          },
          input.notes,
        ),
      )
      const queued = queueMessage(tx, { template: 'delivered', orderId, customerId: order.customerId, scheduleVersion: version, to, exists: msgSnap.exists })
      return { status: 'delivered_needs_review' as const, queued: queued !== null, replayed: false, msgId }
    })

    const email = result.queued && result.msgId ? await deliverMessage(result.msgId) : null
    return { orderId, status: result.status, replayed: result.replayed, email }
  },
)

// ── reviewDelivery ──────────────────────────────────────────────────────────

export const reviewDelivery = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<ReviewDeliveryResponse> => {
  const actor = requireRole(request, OFFICE)
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const orderId = requireId(data.orderId, 'orderId')
  const reason = optionalNote(data.reason, 'reason', 1000)
  if (!reason) invalid({ reason: 'Give a reason for the correction.' })

  const orderRef = db.doc(paths.order(orderId))
  const evRef = orderRef.collection(SUBCOLLECTIONS.events).doc(requestId)
  return db.runTransaction(async (tx) => {
    const [orderSnap, evSnap] = await tx.getAll(orderRef, evRef)
    const order = orderSnap?.data() as Order | undefined
    if (!order) throw new HttpsError('not-found', `Order ${orderId} not found.`)
    if (evSnap?.exists) return { orderId, status: order.status, replayed: true, changed: true }
    if (order.status !== 'delivered_needs_review') {
      throw new HttpsError('failed-precondition', `Order is ${order.status}; only delivered orders awaiting review can be corrected.`)
    }
    const errors: Problems = {}
    const lineCorrections = data.lines === undefined ? [] : parseLineCounts(data.lines, order.lines ?? [], errors)
    const assetCorrections = parseAssetCountsKeepingZeros(data.assets, errors)
    if (Object.keys(errors).length) invalid(errors)
    const typeIds = assetCorrections.map((a) => a.assetTypeId)
    const typeSnaps = typeIds.length ? await tx.getAll(...typeIds.map((id) => db.doc(paths.assetType(id)))) : []
    const unknown = typeSnaps.find((s) => !s.exists)
    if (unknown) invalid({ [`assets.${unknown.id}`]: 'Unknown asset type.' })

    const diff = reviewDiff({
      orderId,
      customerId: order.customerId,
      locationId: order.locationId,
      businessDate: order.delivery?.deliveredOn ?? order.schedule?.date ?? todayBusinessDate(),
      recordedBy: actor.uid,
      requestId,
      reason: reason as string,
      lines: order.lines ?? [],
      assetMoves: order.assetMoves ?? [],
      lineCorrections,
      assetCorrections,
    })
    if (diff.changedLines.length === 0 && diff.changedAssets.length === 0) {
      return { orderId, status: order.status, replayed: false, changed: false }
    }
    tx.update(orderRef, { lines: diff.lines, assetMoves: diff.assetMoves })
    for (const adj of diff.adjustments) writeAssetMovement(tx, db.collection(COLLECTIONS.assetMovements).doc(adj.id), adj.movement)
    tx.create(
      evRef,
      auditEvent(
        'order.review_corrected',
        actor,
        {
          lines: diff.changedLines.map((c) => ({ index: c.index, description: c.description, deliveredQty: c.before })),
          assetMoves: diff.changedAssets.map((c) => c.before),
        },
        {
          lines: diff.changedLines.map((c) => ({ index: c.index, description: c.description, deliveredQty: c.after })),
          assetMoves: diff.changedAssets.map((c) => c.after),
          adjustments: diff.adjustments.map((a) => ({ id: a.id, assetTypeId: a.movement.assetTypeId, qty: a.movement.qty })),
        },
        reason,
      ),
    )
    return { orderId, status: order.status, replayed: false, changed: true }
  })
})

/** Like parseAssetCounts, but a row of zeros is meaningful in review (it removes a type). */
function parseAssetCountsKeepingZeros(raw: unknown, errors: Problems) {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) return parseAssetCounts(raw, errors)
  const nonZero = parseAssetCounts(raw, errors)
  const zeros = (raw as Record<string, unknown>[])
    .filter((r) => r && r.delivered === 0 && r.returned === 0 && typeof r.assetTypeId === 'string' && !(r.assetTypeId as string).includes('/'))
    .map((r) => ({ assetTypeId: r.assetTypeId as string, delivered: 0, returned: 0 }))
  return [...nonZero, ...zeros.filter((z) => !nonZero.some((n) => n.assetTypeId === z.assetTypeId))]
}

// ── markReadyToBill ─────────────────────────────────────────────────────────

export const markReadyToBill = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<OrderActionResponse> => {
  const actor = requireRole(request, OFFICE)
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const orderId = requireId(data.orderId, 'orderId')
  const resolution = optionalNote(data.resolution, 'resolution', 1000)

  const orderRef = db.doc(paths.order(orderId))
  const evRef = orderRef.collection(SUBCOLLECTIONS.events).doc(requestId)
  return db.runTransaction(async (tx) => {
    const [orderSnap, evSnap] = await tx.getAll(orderRef, evRef)
    const order = orderSnap?.data() as Order | undefined
    if (!order) throw new HttpsError('not-found', `Order ${orderId} not found.`)
    if (evSnap?.exists) return { orderId, status: order.status, replayed: true }
    if (order.status !== 'delivered_needs_review') {
      throw new HttpsError('failed-precondition', `Order is ${order.status}; only delivered orders awaiting review can be marked ready to bill.`)
    }
    const hadException = order.exception?.active === true
    if (hadException && !resolution) invalid({ resolution: 'Say how the exception was resolved.' })
    const readyToBill = { approvedBy: actor.uid, approvedAt: FieldValue.serverTimestamp() }
    tx.update(orderRef, {
      status: 'ready_to_bill',
      readyToBill,
      ...(hadException ? { exception: { active: false, reason: null } } : {}),
    })
    tx.create(
      evRef,
      auditEvent(
        'order.ready_to_bill',
        actor,
        { status: order.status, exception: order.exception ?? null },
        { status: 'ready_to_bill', exception: hadException ? { active: false, reason: null } : (order.exception ?? null) },
        resolution,
      ),
    )
    return { orderId, status: 'ready_to_bill' as const, replayed: false }
  })
})

// ── getDeliveryFile ─────────────────────────────────────────────────────────

export const getDeliveryFile = onCall({ enforceAppCheck: ENFORCE_APP_CHECK, memory: '512MiB' }, async (request): Promise<GetDeliveryFileResponse> => {
  const actor = requireRole(request, ['admin', 'staff', 'driver'])
  const data = asRecord(request.data)
  const orderId = requireId(data.orderId, 'orderId')
  const kind = requireEnum(data.kind, ['bol', 'signature'] as const, 'kind')
  const snap = await db.doc(paths.order(orderId)).get()
  const order = snap.data() as Order | undefined
  if (!order) throw new HttpsError('not-found', `Order ${orderId} not found.`)
  requireOrderAccess(actor, order)
  const path = kind === 'bol' ? order.delivery?.bolPath : order.delivery?.signaturePath
  if (!path || !path.startsWith(`v2/orders/${orderId}/`)) throw new HttpsError('not-found', 'No file on this delivery.')
  const file = getStorage().bucket().file(path)
  const [[bytes], [meta]] = await Promise.all([file.download(), file.getMetadata()])
  return { contentType: meta.contentType ?? 'application/octet-stream', base64: bytes.toString('base64') }
})
