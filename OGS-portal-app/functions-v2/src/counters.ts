/**
 * Order numbers from v2_counters/orders, allocated inside the caller's
 * transaction so a number is only consumed if the whole write commits.
 *
 * Call it AFTER all other transaction reads (it reads and writes the counter)
 * and BEFORE the order write.
 */
import type { Transaction } from 'firebase-admin/firestore'
import { COUNTER_IDS, formatOrderNumber, paths } from '@ogs/shared'
import { db } from './admin'

export async function nextOrderNumber(tx: Transaction): Promise<string> {
  const ref = db.doc(paths.counter(COUNTER_IDS.orders))
  const snap = await tx.get(ref)
  const stored = snap.exists ? snap.get('next') : undefined
  const next = stored === undefined ? 1 : stored
  if (!Number.isSafeInteger(next) || next < 1) {
    throw new Error(`v2_counters/${COUNTER_IDS.orders}.next is corrupt: ${String(stored)}`)
  }
  tx.set(ref, { next: next + 1 })
  return formatOrderNumber(next)
}
