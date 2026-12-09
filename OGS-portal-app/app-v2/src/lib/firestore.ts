/**
 * Lazily loaded, typed Firestore access for the v2 collections. Importing
 * this module does not pull firebase/firestore into the first bundle; the SDK
 * loads on the first call to firestoreClient().
 *
 * Reads: admin + staff read every v2 collection; drivers may read only orders
 * assigned to them, so driver screens must query with assignedOrdersQuery().
 * Writes: the only direct client write is a location's deliveryNotes
 * (saveDeliveryNotes). Orders, prices and assets change through the callables
 * in ./functions.ts, which price and validate server-side.
 */
import {
  assetBalanceConverter,
  assetMovementConverter,
  assetTypeConverter,
  auditEventConverter,
  batchInvoiceConverter,
  billingBatchConverter,
  COLLECTIONS,
  contactConverter,
  customerConverter,
  customerDocumentConverter,
  customerPriceConverter,
  locationConverter,
  messageConverter,
  orderConverter,
  orderEventConverter,
  paths,
  productConverter,
  SUBCOLLECTIONS,
  type SharedConverter,
  type WithId,
} from '@ogs/shared'
import type { FirestoreDataConverter, Firestore } from 'firebase/firestore'
import { useEmulators } from './env'
import { getFirebase } from './firebase'

/** Adapts an SDK-agnostic @ogs/shared converter to the web SDK. */
export function clientConverter<T>(shared: SharedConverter<T>): FirestoreDataConverter<WithId<T>> {
  return {
    toFirestore: (model) => shared.toFirestore(model as WithId<T>),
    fromFirestore: (snapshot) => shared.fromFirestore(snapshot),
  }
}

let ready: Promise<ReturnType<typeof build>> | null = null
let emulatorConnected = false

async function load() {
  const fs = await import('firebase/firestore')
  const db = fs.getFirestore(getFirebase().app)
  if (useEmulators && !emulatorConnected) {
    fs.connectFirestoreEmulator(db, '127.0.0.1', 8080)
    emulatorConnected = true
  }
  return build(fs, db)
}

function build(fs: typeof import('firebase/firestore'), db: Firestore) {
  const col = <T>(path: string, conv: SharedConverter<T>) => fs.collection(db, path).withConverter(clientConverter(conv))
  const doc = <T>(path: string, conv: SharedConverter<T>) => fs.doc(db, path).withConverter(clientConverter(conv))

  return {
    fs,
    db,
    customers: () => col(COLLECTIONS.customers, customerConverter),
    customer: (id: string) => doc(paths.customer(id), customerConverter),
    contacts: (customerId: string) => col(paths.contacts(customerId), contactConverter),
    locations: (customerId: string) => col(paths.locations(customerId), locationConverter),
    location: (customerId: string, locationId: string) => doc(paths.location(customerId, locationId), locationConverter),
    prices: (customerId: string) => col(paths.prices(customerId), customerPriceConverter),
    documents: (customerId: string) => col(paths.documents(customerId), customerDocumentConverter),
    products: () => col(COLLECTIONS.products, productConverter),
    assetTypes: () => col(COLLECTIONS.assetTypes, assetTypeConverter),
    orders: () => col(COLLECTIONS.orders, orderConverter),
    order: (id: string) => doc(paths.order(id), orderConverter),
    orderEvents: (orderId: string) => col(paths.orderEvents(orderId), orderEventConverter),
    customerEvents: (customerId: string) => col(paths.customerEvents(customerId), auditEventConverter),
    product: (id: string) => doc(paths.product(id), productConverter),
    assetMovements: () => col(COLLECTIONS.assetMovements, assetMovementConverter),
    assetBalances: () => col(COLLECTIONS.assetBalances, assetBalanceConverter),
    billingBatches: () => col(COLLECTIONS.billingBatches, billingBatchConverter),
    batchInvoices: (batchId: string) =>
      col(`${COLLECTIONS.billingBatches}/${batchId}/${SUBCOLLECTIONS.invoices}`, batchInvoiceConverter),
    messages: () => col(COLLECTIONS.messages, messageConverter),
  }
}

export type FirestoreClient = Awaited<ReturnType<typeof load>>

export function firestoreClient() {
  ready ??= load()
  return ready
}

/** The only order query a driver is allowed to run (rules check schedule.assignedUid). */
export async function assignedOrdersQuery(driverUid: string) {
  const c = await firestoreClient()
  return c.fs.query(c.orders(), c.fs.where('schedule.assignedUid', '==', driverUid))
}

/** Admin/staff: the one client-writable location field (≤ 2000 chars; null clears it). */
export async function saveDeliveryNotes(customerId: string, locationId: string, notes: string | null): Promise<void> {
  const trimmed = notes?.trim() || null
  if (trimmed && trimmed.length > 2000) throw new Error('Delivery notes are limited to 2000 characters.')
  const c = await firestoreClient()
  await c.fs.updateDoc(c.fs.doc(c.db, paths.location(customerId, locationId)), { deliveryNotes: trimmed })
}
