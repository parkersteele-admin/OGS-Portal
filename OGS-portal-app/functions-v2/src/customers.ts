/**
 * Customer callables (admin + staff). Every change appends an event to
 * v2_customers/{customerId}/events/{requestId} and is idempotent on requestId.
 *
 *   saveCustomer      create / edit (status changes → customer.status_changed)
 *   saveContact       add / edit a contact
 *   saveLocation      add / edit a location (address, delivery notes, active)
 *   setCustomerPrice  set or remove a customer-specific price
 */
import { ENFORCE_APP_CHECK } from './runtime'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { FieldValue, type Transaction } from 'firebase-admin/firestore'
import {
  COLLECTIONS,
  paths,

  validateContactInput,
  validateCustomerInput,
  validateCustomerPriceInput,
  validateLocationInput,
  type AppRole,
  type CustomerPrice,
  type SaveResponse,
} from '@ogs/shared'
import { adminAuth, db } from './admin'
import { auditEvent, saveWithEvent, validOrThrow } from './lib/audit'
import { asRecord, optionalNote, requireId, requireRequestId, requireRole } from './lib/callable'
import { isAppRole, ROLE_CLAIM } from './roles'

const OFFICE: readonly AppRole[] = ['admin', 'staff']

const customerRef = (id: string) => db.doc(paths.customer(id))
const customerEventRef = (customerId: string, requestId: string) =>
  db.doc(`${paths.customerEvents(customerId)}/${requestId}`)

function optionalDocId(value: unknown, field: string): string | null {
  return value === undefined || value === null || value === '' ? null : requireId(value, field)
}

async function requireCustomer(tx: Transaction, customerId: string): Promise<void> {
  const snap = await tx.get(customerRef(customerId))
  if (!snap.exists) throw new HttpsError('not-found', 'Customer not found.')
}

/** The account owner must be an office user (admin or staff). */
async function requireOfficeUser(uid: string): Promise<void> {
  const user = await adminAuth.getUser(uid).catch(() => null)
  const role = user?.customClaims?.[ROLE_CLAIM]
  if (!user || !isAppRole(role) || !OFFICE.includes(role)) {
    throw new HttpsError('invalid-argument', 'accountOwnerUid: The account owner must be an admin or staff user.', {
      fields: { accountOwnerUid: 'Choose an admin or staff user.' },
    })
  }
}

// ── saveCustomer ─────────────────────────────────────────────────────────────

export const saveCustomer = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<SaveResponse> => {
  const actor = requireRole(request, OFFICE)
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const customerId = optionalDocId(data.customerId, 'customerId')
  const input = validOrThrow(validateCustomerInput(data))
  const reason = optionalNote(data.reason, 'reason', 500)
  if (input.accountOwnerUid) await requireOfficeUser(input.accountOwnerUid)

  const ref = customerRef(customerId ?? requestId)
  const now = FieldValue.serverTimestamp()
  return saveWithEvent({
    actor,
    docRef: ref,
    eventRef: customerEventRef(ref.id, requestId),
    create: customerId === null,
    input,
    reason,
    checks: async (tx) => {
      // The fee line is billed with this QuickBooks item, so it must be a real product.
      if (!input.deliveryFee.enabled) return
      const match = await tx.get(
        db.collection(COLLECTIONS.products).where('qboItemId', '==', input.deliveryFee.qboItemId).limit(1),
      )
      if (match.empty) {
        throw new HttpsError('failed-precondition', 'No product has that QuickBooks item id. Add the delivery-fee product first.', {
          fields: { 'deliveryFee.qboItemId': 'Choose an existing delivery-fee product.' },
        })
      }
    },
    createDoc: (i) => ({
      ...i,
      qboCustomerId: null,
      authorizationOnFile: false,
      onboardingComplete: false,
      createdAt: now,
      createdBy: actor.uid,
      updatedAt: now,
    }),
    touch: { updatedAt: now },
    eventType: (created, changed) =>
      created ? 'customer.created' : changed.includes('status') ? 'customer.status_changed' : 'customer.updated',
  })
})

// ── saveContact ──────────────────────────────────────────────────────────────

export const saveContact = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<SaveResponse> => {
  const actor = requireRole(request, OFFICE)
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const customerId = requireId(data.customerId, 'customerId')
  const contactId = optionalDocId(data.contactId, 'contactId')
  const input = validOrThrow(validateContactInput(data))
  const ref = db.doc(paths.contact(customerId, contactId ?? requestId))
  return saveWithEvent({
    actor,
    docRef: ref,
    eventRef: customerEventRef(customerId, requestId),
    create: contactId === null,
    input,
    subject: { contactId: ref.id },
    checks: (tx) => requireCustomer(tx, customerId),
    createDoc: (i) => ({ ...i }),
    eventType: (created) => (created ? 'contact.added' : 'contact.updated'),
  })
})

// ── saveLocation ─────────────────────────────────────────────────────────────

export const saveLocation = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<SaveResponse> => {
  const actor = requireRole(request, OFFICE)
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const customerId = requireId(data.customerId, 'customerId')
  const locationId = optionalDocId(data.locationId, 'locationId')
  const input = validOrThrow(validateLocationInput(data))
  const ref = db.doc(paths.location(customerId, locationId ?? requestId))
  return saveWithEvent({
    actor,
    docRef: ref,
    eventRef: customerEventRef(customerId, requestId),
    create: locationId === null,
    input,
    subject: { locationId: ref.id, label: input.label },
    checks: (tx) => requireCustomer(tx, customerId),
    createDoc: (i) => ({ ...i }),
    eventType: (created, changed) =>
      created
        ? 'location.added'
        : changed.includes('active')
          ? input.active
            ? 'location.reactivated'
            : 'location.deactivated'
          : 'location.updated',
  })
})

// ── setCustomerPrice ─────────────────────────────────────────────────────────

export const setCustomerPrice = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<SaveResponse> => {
  const actor = requireRole(request, OFFICE)
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const customerId = requireId(data.customerId, 'customerId')
  const input = validOrThrow(validateCustomerPriceInput(data))

  const priceRef = db.doc(paths.price(customerId, input.productId))
  const evRef = customerEventRef(customerId, requestId)
  const productRef = db.doc(paths.product(input.productId))

  return db.runTransaction(async (tx) => {
    const [ev, customer, product, price] = await tx.getAll(evRef, customerRef(customerId), productRef, priceRef)
    if (ev?.exists) return { id: input.productId, replayed: true, changed: true }
    if (!customer?.exists) throw new HttpsError('not-found', 'Customer not found.')
    if (!product?.exists) throw new HttpsError('not-found', 'Product not found.')
    const subject = { productId: input.productId, productName: product.get('name') ?? null }
    const current = price?.exists ? (price.data() as CustomerPrice) : null

    if (input.unitPriceCents === null) {
      if (!current) return { id: input.productId, replayed: false, changed: false }
      tx.delete(priceRef)
      tx.create(evRef, auditEvent('price.removed', actor, { ...subject, ...current }, { ...subject }, input.note))
      return { id: input.productId, replayed: false, changed: true }
    }

    const next: CustomerPrice = {
      unitPriceCents: input.unitPriceCents,
      effectiveFrom: input.effectiveFrom,
      setBy: actor.uid,
      note: input.note,
    }
    if (
      current &&
      current.unitPriceCents === next.unitPriceCents &&
      current.effectiveFrom === next.effectiveFrom &&
      (current.note ?? null) === next.note
    ) {
      return { id: input.productId, replayed: false, changed: false }
    }
    tx.set(priceRef, next)
    tx.create(evRef, auditEvent('price.set', actor, current ? { ...subject, ...current } : null, { ...subject, ...next }))
    return { id: input.productId, replayed: false, changed: true }
  })
})

