/**
 * Rent per the data model: Σ over each day of (units held at end of day) ×
 * dailyRateCents, per asset type, per customer. Delivery day counts; return
 * day does not. Computed from v2_assetMovements on demand and never stored
 * as an editable number (billing previews will call calculateRentForCustomer).
 */
import { ENFORCE_APP_CHECK } from './runtime'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import {
  COLLECTIONS,
  computeRent,
  paths,
  type AssetMovement,
  type AssetType,
  type BusinessDate,
  type CalculateRentResponse,
  type RentAssetType,
} from '@ogs/shared'
import { db } from './admin'
import { asRecord, requireDate, requireId, requireRole, toHttpsError } from './lib/callable'

/** Loads the ledger and asset types for one customer and applies the pure rent rule. */
export async function calculateRentForCustomer(
  customerId: string,
  periodStart: BusinessDate,
  periodEnd: BusinessDate,
): Promise<CalculateRentResponse> {
  // Equality on customerId only: adding a businessDate range would need a
  // composite index. computeRent ignores movements after periodEnd.
  const ledger = await db.collection(COLLECTIONS.assetMovements).where('customerId', '==', customerId).get()
  const movements = ledger.docs.map((d) => d.data() as AssetMovement)

  const typeIds = [...new Set(movements.map((m) => m.assetTypeId))]
  const typeSnaps = typeIds.length ? await db.getAll(...typeIds.map((id) => db.doc(paths.assetType(id)))) : []
  const assetTypes = new Map<string, RentAssetType>()
  for (const snap of typeSnaps) {
    if (!snap.exists) continue
    const t = snap.data() as AssetType
    assetTypes.set(snap.id, { id: snap.id, name: t.name, dailyRateCents: t.dailyRateCents })
  }

  try {
    return { customerId, ...computeRent(movements, assetTypes, periodStart, periodEnd) }
  } catch (error) {
    return toHttpsError(error)
  }
}

/** Read-only preview for admin/staff. Writes nothing, so it records no event. */
export const calculateRent = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<CalculateRentResponse> => {
  requireRole(request, ['admin', 'staff'])
  const data = asRecord(request.data)
  const customerId = requireId(data.customerId, 'customerId')
  const periodStart = requireDate(data.periodStart, 'periodStart')
  const periodEnd = requireDate(data.periodEnd, 'periodEnd')
  if (periodEnd < periodStart) throw new HttpsError('invalid-argument', 'periodEnd is before periodStart.')
  return calculateRentForCustomer(customerId, periodStart, periodEnd)
})
