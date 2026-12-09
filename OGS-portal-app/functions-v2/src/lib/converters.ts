/** Adapts the SDK-agnostic @ogs/shared converters to the Admin SDK. */
import type { FirestoreDataConverter, QueryDocumentSnapshot } from 'firebase-admin/firestore'
import type { SharedConverter, WithId } from '@ogs/shared'

export function adminConverter<T>(shared: SharedConverter<T>): FirestoreDataConverter<WithId<T>> {
  return {
    toFirestore: (model) => shared.toFirestore(model as WithId<T>),
    fromFirestore: (snapshot: QueryDocumentSnapshot) => shared.fromFirestore(snapshot),
  }
}
