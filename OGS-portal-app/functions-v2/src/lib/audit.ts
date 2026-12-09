/**
 * Save-with-event: the pattern behind every customer and catalog callable.
 *
 * In ONE transaction: read the target doc and the event doc (id = requestId);
 * if the event exists this requestId was already applied, so return
 * replayed=true and write nothing. Otherwise run extra checks (reads only),
 * then create or update the doc and create the event. An update that changes
 * nothing writes nothing (changed=false).
 */
import { HttpsError } from 'firebase-functions/v2/https'
import { FieldValue, type DocumentReference, type Transaction } from 'firebase-admin/firestore'
import { changedKeys, type AuditEvent, type SaveResponse, type Validated } from '@ogs/shared'
import { db } from '../admin'
import type { Actor } from './callable'

export type EventWrite = Omit<AuditEvent, 'at'> & { at: FieldValue }

export function auditEvent(
  type: string,
  actor: Actor,
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  reason: string | null = null,
): EventWrite {
  return { type, actorUid: actor.uid, at: FieldValue.serverTimestamp(), before, after, reason }
}

/** Validation failures become invalid-argument with per-field messages in details.fields. */
export function validOrThrow<T>(result: Validated<T>): T {
  if (result.ok) return result.value
  const [field, message] = Object.entries(result.errors)[0] ?? ['input', 'Invalid input.']
  throw new HttpsError('invalid-argument', `${field}: ${message}`, { fields: result.errors })
}

function pick(source: Record<string, unknown>, keys: readonly PropertyKey[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((k) => [String(k), source[String(k)] ?? null]))
}

export async function saveWithEvent<T extends object>(opts: {
  actor: Actor
  docRef: DocumentReference
  eventRef: DocumentReference
  /** true: create a new doc (fails if it exists). false: update (fails if missing). */
  create: boolean
  input: T
  /** Extra reads/validation inside the transaction, before any write. */
  checks?: (tx: Transaction) => Promise<void>
  /** Full document for a create (input plus server-owned fields). */
  createDoc: (input: T) => Record<string, unknown>
  /** Fields set on every update that changes something (e.g. updatedAt). */
  touch?: Record<string, unknown>
  eventType: (created: boolean, changed: readonly string[]) => string
  /** Identifies the subject when the event lives on a parent (e.g. { contactId }). */
  subject?: Record<string, unknown>
  reason?: string | null
}): Promise<SaveResponse> {
  const { actor, docRef, eventRef, create, input } = opts
  const subject = opts.subject ?? {}
  return db.runTransaction(async (tx) => {
    const [snap, ev] = await tx.getAll(docRef, eventRef)
    if (ev?.exists) return { id: docRef.id, replayed: true, changed: true }
    await opts.checks?.(tx)

    if (create) {
      if (snap?.exists) throw new HttpsError('already-exists', 'That record already exists.')
      tx.create(docRef, opts.createDoc(input))
      tx.create(eventRef, auditEvent(opts.eventType(true, Object.keys(input)), actor, null, { ...subject, ...input }, opts.reason ?? null))
      return { id: docRef.id, replayed: false, changed: true }
    }

    if (!snap?.exists) throw new HttpsError('not-found', 'That record no longer exists.')
    const current = snap.data() as Partial<T>
    const keys = changedKeys(current, input).map(String)
    if (keys.length === 0) return { id: docRef.id, replayed: false, changed: false }
    const after = pick(input as Record<string, unknown>, keys)
    tx.update(docRef, { ...after, ...(opts.touch ?? {}) })
    tx.create(
      eventRef,
      auditEvent(
        opts.eventType(false, keys),
        actor,
        { ...subject, ...pick(current as Record<string, unknown>, keys) },
        { ...subject, ...after },
        opts.reason ?? null,
      ),
    )
    return { id: docRef.id, replayed: false, changed: true }
  })
}
