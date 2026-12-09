/**
 * Catalog callables (admin only): products and asset types. QuickBooks sync
 * will later write products too; manual entry keeps qboItemId editable.
 * Every change appends an event to v2_products|v2_assetTypes/{id}/events/{requestId}.
 */
import { ENFORCE_APP_CHECK } from './runtime'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import {
  COLLECTIONS,
  paths,
  validateAssetTypeInput,
  validateProductInput,
  type SaveResponse,
} from '@ogs/shared'
import { db } from './admin'
import { saveWithEvent, validOrThrow } from './lib/audit'
import { asRecord, requireId, requireRequestId, requireRole } from './lib/callable'

function optionalDocId(value: unknown, field: string): string | null {
  return value === undefined || value === null || value === '' ? null : requireId(value, field)
}

export const saveProduct = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<SaveResponse> => {
  const actor = requireRole(request, ['admin'])
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const productId = optionalDocId(data.productId, 'productId')
  const input = validOrThrow(validateProductInput(data))
  const ref = db.doc(paths.product(productId ?? requestId))

  return saveWithEvent({
    actor,
    docRef: ref,
    eventRef: db.doc(`${paths.productEvents(ref.id)}/${requestId}`),
    create: productId === null,
    input,
    checks: async (tx) => {
      if (input.assetTypeId) {
        const at = await tx.get(db.doc(paths.assetType(input.assetTypeId)))
        if (!at.exists) throw new HttpsError('not-found', 'assetTypeId: Asset type not found.', { fields: { assetTypeId: 'Not found.' } })
      }
      // qboItemId identifies the delivery-fee line and the QuickBooks item, so it must be unique.
      if (input.qboItemId) {
        const dupes = await tx.get(db.collection(COLLECTIONS.products).where('qboItemId', '==', input.qboItemId).limit(2))
        if (dupes.docs.some((d) => d.id !== ref.id)) {
          throw new HttpsError('already-exists', 'qboItemId: Another product already uses this QuickBooks item id.', {
            fields: { qboItemId: 'Another product already uses this id.' },
          })
        }
      }
    },
    createDoc: (i) => ({ ...i, lastSyncedAt: null }),
    eventType: (created, changed) =>
      created ? 'product.created' : changed.includes('standardRateCents') ? 'product.rate_changed' : 'product.updated',
  })
})

export const saveAssetType = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<SaveResponse> => {
  const actor = requireRole(request, ['admin'])
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const assetTypeId = optionalDocId(data.assetTypeId, 'assetTypeId')
  const input = validOrThrow(validateAssetTypeInput(data))
  const ref = db.doc(paths.assetType(assetTypeId ?? requestId))

  return saveWithEvent({
    actor,
    docRef: ref,
    eventRef: db.doc(`${paths.assetTypeEvents(ref.id)}/${requestId}`),
    create: assetTypeId === null,
    input,
    checks: async (tx) => {
      if (!input.rentProductId) return
      const p = await tx.get(db.doc(paths.product(input.rentProductId)))
      if (!p.exists) throw new HttpsError('not-found', 'rentProductId: Product not found.', { fields: { rentProductId: 'Not found.' } })
    },
    createDoc: (i) => ({ ...i }),
    eventType: (created, changed) =>
      created ? 'asset_type.created' : changed.includes('dailyRateCents') ? 'asset_type.rate_changed' : 'asset_type.updated',
  })
})
