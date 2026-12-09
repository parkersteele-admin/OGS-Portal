/**
 * SDK-agnostic Firestore converters. Both the client SDK (firebase/firestore)
 * and the Admin SDK accept these structurally; adapt them with
 * `withConverter(...)` on either side:
 *
 *   app-v2:        collection(db, COLLECTIONS.orders).withConverter(orderConverter as FirestoreDataConverter<WithId<Order>>)
 *   functions-v2:  db.collection(COLLECTIONS.orders).withConverter(adminConverter(orderConverter))
 *
 * fromFirestore adds the document id; toFirestore strips it. Reads are not
 * re-validated: every v2 write that matters is validated server-side.
 */
import type {
  AssetBalance,
  AssetMovement,
  AssetType,
  BatchInvoice,
  BillingBatch,
  Contact,
  Counter,
  Customer,
  CustomerDocument,
  CustomerPrice,
  Location,
  Message,
  Order,
  OrderEvent,
  AuditEvent,
  Product,
  QboIntegration,
  WithId,
} from './types'

export type DocumentDataLike = Record<string, unknown>

/** The part of a QueryDocumentSnapshot both SDKs provide. */
export interface SnapshotLike {
  readonly id: string
  data(): DocumentDataLike | undefined
}

export interface SharedConverter<T> {
  toFirestore(model: T | WithId<T>): DocumentDataLike
  fromFirestore(snapshot: SnapshotLike): WithId<T>
}

export function makeConverter<T extends object>(): SharedConverter<T> {
  return {
    toFirestore(model) {
      const { id: _id, ...rest } = model as WithId<T>
      void _id
      return rest as DocumentDataLike
    },
    fromFirestore(snapshot) {
      return { ...(snapshot.data() ?? {}), id: snapshot.id } as WithId<T>
    },
  }
}

export const customerConverter = makeConverter<Customer>()
export const contactConverter = makeConverter<Contact>()
export const locationConverter = makeConverter<Location>()
export const customerPriceConverter = makeConverter<CustomerPrice>()
export const customerDocumentConverter = makeConverter<CustomerDocument>()
export const productConverter = makeConverter<Product>()
export const assetTypeConverter = makeConverter<AssetType>()
export const orderConverter = makeConverter<Order>()
export const orderEventConverter = makeConverter<OrderEvent>()
export const auditEventConverter = makeConverter<AuditEvent>()
export const assetMovementConverter = makeConverter<AssetMovement>()
export const assetBalanceConverter = makeConverter<AssetBalance>()
export const billingBatchConverter = makeConverter<BillingBatch>()
export const batchInvoiceConverter = makeConverter<BatchInvoice>()
export const messageConverter = makeConverter<Message>()
export const qboIntegrationConverter = makeConverter<QboIntegration>()
export const counterConverter = makeConverter<Counter>()
