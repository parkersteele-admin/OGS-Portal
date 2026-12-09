/**
 * Asset custody: the append-only ledger (v2_assetMovements) and the derived
 * balances (v2_assetBalances/{customerId_locationId_assetTypeId}).
 *
 *   recordAssetMovement      admin callable: adjustment | opening_balance
 *   writeAssetMovement       internal helper (delivery completion will use it for delivery | return)
 *   onAssetMovementCreated   trigger: recomputes the affected balance in a transaction
 *   rebuildAssetBalances     admin callable: recomputes balances from the ledger
 *
 * Balances are always recomputed by SUMMING the ledger for the key (never
 * incremented), so trigger retries and out-of-order delivery cannot drift them.
 */
import { ENFORCE_APP_CHECK } from './runtime'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { onDocumentCreated } from 'firebase-functions/v2/firestore'
import { logger } from 'firebase-functions/v2'
import { FieldPath, FieldValue, type DocumentReference, type Transaction } from 'firebase-admin/firestore'
import {
  assetBalanceId,
  COLLECTIONS,
  paths,
  type AssetMovement,
  type AssetMovementReason,
  type RebuildAssetBalancesResponse,
  type RecordAssetMovementResponse,
} from '@ogs/shared'
import { db } from './admin'
import { asRecord, optionalNote, requireDate, requireEnum, requireId, requireRequestId, requireRole } from './lib/callable'

const MAX_MOVEMENT_QTY = 10_000

/** Sign rules per reason. Returns an error message, or null when valid. */
export function movementProblem(m: Pick<AssetMovement, 'qty' | 'reason'>): string | null {
  if (!Number.isSafeInteger(m.qty) || m.qty === 0 || Math.abs(m.qty) > MAX_MOVEMENT_QTY) {
    return `qty must be a non-zero whole number up to ±${MAX_MOVEMENT_QTY}.`
  }
  if (m.reason === 'delivery' && m.qty < 0) return 'A delivery must have a positive qty.'
  if (m.reason === 'return' && m.qty > 0) return 'A return must have a negative qty.'
  if (m.reason === 'opening_balance' && m.qty < 0) return 'An opening balance must be positive.'
  return null
}

/**
 * Internal: appends one movement inside the caller's transaction. Idempotent
 * when the caller derives `ref` deterministically (e.g. from orderId +
 * assetTypeId + direction): tx.create fails if it already exists. All of the
 * caller's reads must happen before this is called.
 */
export function writeAssetMovement(tx: Transaction, ref: DocumentReference, movement: AssetMovement): void {
  const problem = movementProblem(movement)
  if (problem) throw new HttpsError('invalid-argument', problem)
  tx.create(ref, movement)
}

// ── recordAssetMovement (admin) ──────────────────────────────────────────────

const ADMIN_REASONS: readonly AssetMovementReason[] = ['adjustment', 'opening_balance']

export const recordAssetMovement = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<RecordAssetMovementResponse> => {
  const actor = requireRole(request, ['admin'])
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const customerId = requireId(data.customerId, 'customerId')
  const locationId = requireId(data.locationId, 'locationId')
  const assetTypeId = requireId(data.assetTypeId, 'assetTypeId')
  const businessDate = requireDate(data.businessDate, 'businessDate')
  const reason = requireEnum(data.reason, ADMIN_REASONS, 'reason')
  const note = optionalNote(data.note, 'note')
  const qty = data.qty as number
  const problem = movementProblem({ qty, reason })
  if (problem) throw new HttpsError('invalid-argument', problem)
  if (reason === 'adjustment' && !note) throw new HttpsError('invalid-argument', 'An adjustment needs a note explaining it.')

  // The movement doc id is the requestId: a retry finds it and changes nothing.
  // The ledger entry itself is the event record for this action.
  const movementRef = db.collection(COLLECTIONS.assetMovements).doc(requestId)

  return db.runTransaction(async (tx) => {
    const [existing, customer, location, assetType, balance] = await tx.getAll(
      movementRef,
      db.doc(paths.customer(customerId)),
      db.doc(paths.location(customerId, locationId)),
      db.doc(paths.assetType(assetTypeId)),
      db.doc(paths.assetBalance(customerId, locationId, assetTypeId)),
    )
    if (existing?.exists) return { movementId: movementRef.id, replayed: true }
    if (!customer?.exists) throw new HttpsError('not-found', 'Customer not found.')
    if (!location?.exists) throw new HttpsError('not-found', 'Location not found for this customer.')
    if (!assetType?.exists) throw new HttpsError('not-found', 'Asset type not found.')

    const current = balance?.exists ? Number(balance.get('qty')) : 0
    if (current + qty < 0) {
      throw new HttpsError('failed-precondition', `This would leave a negative balance (${current} + ${qty}).`)
    }

    writeAssetMovement(tx, movementRef, {
      customerId,
      locationId,
      assetTypeId,
      qty,
      businessDate,
      reason,
      orderId: null,
      recordedBy: actor.uid,
      note,
    })
    return { movementId: movementRef.id, replayed: false }
  })
})

// ── Balance maintenance ─────────────────────────────────────────────────────

async function recomputeBalance(customerId: string, locationId: string, assetTypeId: string): Promise<number> {
  const balanceRef = db.doc(paths.assetBalance(customerId, locationId, assetTypeId))
  const ledger = db
    .collection(COLLECTIONS.assetMovements)
    .where('customerId', '==', customerId)
    .where('locationId', '==', locationId)
    .where('assetTypeId', '==', assetTypeId)
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ledger)
    const qty = snap.docs.reduce((sum, d) => sum + Number(d.get('qty')), 0)
    tx.set(balanceRef, { qty, updatedAt: FieldValue.serverTimestamp() })
    return qty
  })
}

export const onAssetMovementCreated = onDocumentCreated(`${COLLECTIONS.assetMovements}/{movementId}`, async (event) => {
  const m = event.data?.data() as Partial<AssetMovement> | undefined
  if (!m || typeof m.customerId !== 'string' || typeof m.locationId !== 'string' || typeof m.assetTypeId !== 'string') {
    logger.error('onAssetMovementCreated: malformed movement', { movementId: event.params.movementId })
    return
  }
  const qty = await recomputeBalance(m.customerId, m.locationId, m.assetTypeId)
  logger.info('asset balance recomputed', {
    movementId: event.params.movementId,
    balanceId: assetBalanceId(m.customerId, m.locationId, m.assetTypeId),
    qty,
  })
})

// ── rebuildAssetBalances (admin) ─────────────────────────────────────────────

export const rebuildAssetBalances = onCall(
  { enforceAppCheck: ENFORCE_APP_CHECK, timeoutSeconds: 540, memory: '512MiB' },
  async (request): Promise<RebuildAssetBalancesResponse> => {
    const actor = requireRole(request, ['admin'])
    const data = request.data === undefined || request.data === null ? {} : asRecord(request.data)
    const customerId = data.customerId === undefined || data.customerId === null ? null : requireId(data.customerId, 'customerId')

    const ledgerQuery = customerId
      ? db.collection(COLLECTIONS.assetMovements).where('customerId', '==', customerId)
      : db.collection(COLLECTIONS.assetMovements)
    const ledger = await ledgerQuery.get()

    const totals = new Map<string, number>()
    for (const doc of ledger.docs) {
      const m = doc.data() as AssetMovement
      const id = assetBalanceId(m.customerId, m.locationId, m.assetTypeId)
      totals.set(id, (totals.get(id) ?? 0) + Number(m.qty))
    }

    // Existing balances in scope: all, or ids starting with "<customerId>_".
    const balances = db.collection(COLLECTIONS.assetBalances)
    const existing = customerId
      ? await balances
          .where(FieldPath.documentId(), '>=', `${customerId}_`)
          .where(FieldPath.documentId(), '<', `${customerId}_`)
          .get()
      : await balances.get()
    const stale = existing.docs.map((d) => d.id).filter((id) => !totals.has(id))

    const writes: Array<(b: FirebaseFirestore.WriteBatch) => void> = [
      ...[...totals].map(([id, qty]) => (b: FirebaseFirestore.WriteBatch) =>
        b.set(balances.doc(id), { qty, updatedAt: FieldValue.serverTimestamp() }),
      ),
      ...stale.map((id) => (b: FirebaseFirestore.WriteBatch) => b.delete(balances.doc(id))),
    ]
    for (let i = 0; i < writes.length; i += 500) {
      const batch = db.batch()
      for (const w of writes.slice(i, i + 500)) w(batch)
      await batch.commit()
    }

    // Recomputing is idempotent by nature; there is no v2 collection for
    // admin-action events, so the rebuild is recorded in the function log.
    logger.info('rebuildAssetBalances', {
      actorUid: actor.uid,
      customerId,
      movementsRead: ledger.size,
      balancesWritten: totals.size,
      balancesDeleted: stale.length,
    })
    return { movementsRead: ledger.size, balancesWritten: totals.size, balancesDeleted: stale.length }
  },
)
