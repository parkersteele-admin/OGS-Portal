/**
 * Helpers for the emulator integration tests: Admin SDK seeding, emulator
 * users with appRole claims, and a raw callable client (the same wire
 * protocol httpsCallable uses).
 */
import { initializeApp, getApps } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'

export const PROJECT_ID = process.env.GCLOUD_PROJECT ?? 'demo-ogs-v2-it'
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9109'
const FUNCTIONS_HOST = process.env.FUNCTIONS_EMULATOR_HOST ?? '127.0.0.1:5011'
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8090'
process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_HOST
process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE_HOST

if (!PROJECT_ID.startsWith('demo-')) throw new Error('Integration tests only run against a demo- project.')

const app = getApps()[0] ?? initializeApp({ projectId: PROJECT_ID })
export const db = getFirestore(app)
export const auth = getAuth(app)

export type Role = 'admin' | 'staff' | 'driver' | null

/** Creates (or reuses) an emulator user with the given appRole and returns an ID token carrying it. */
export async function tokenFor(uid: string, appRole: Role): Promise<string> {
  const email = `${uid}@example.test`
  const password = 'password-123'
  await auth.createUser({ uid, email, password }).catch((e: { code?: string }) => {
    if (e.code !== 'auth/uid-already-exists') throw e
  })
  await auth.setCustomUserClaims(uid, appRole ? { appRole } : {})
  const res = await fetch(
    `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) },
  )
  const body = (await res.json()) as { idToken?: string }
  if (!body.idToken) throw new Error(`sign-in failed: ${JSON.stringify(body)}`)
  return body.idToken
}

/** URL of an HTTP (onRequest) function on the emulator. */
export const functionUrl = (name: string) => `http://${FUNCTIONS_HOST}/${PROJECT_ID}/us-east5/${name}`

export class CallableError extends Error {
  constructor(public readonly status: string, message: string) {
    super(`${status}: ${message}`)
  }
}

/** Calls a us-east5 callable on the emulator. Throws CallableError on an error response. */
export async function call<T>(name: string, data: unknown, idToken?: string): Promise<T> {
  const res = await fetch(`http://${FUNCTIONS_HOST}/${PROJECT_ID}/us-east5/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(idToken ? { authorization: `Bearer ${idToken}` } : {}) },
    body: JSON.stringify({ data }),
  })
  const body = (await res.json()) as { result?: T; error?: { status: string; message: string } }
  if (body.error) throw new CallableError(body.error.status, body.error.message)
  return body.result as T
}

/** Resolves with the rejection's callable status, or fails if the call succeeded. */
export async function statusOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    if (e instanceof CallableError) return e.status
    throw e
  }
  throw new Error('expected the call to fail')
}

export async function clearFirestore(): Promise<void> {
  await fetch(`http://${FIRESTORE_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' })
}

/** Polls until fn returns a non-undefined value (for trigger side effects). */
export async function eventually<T>(fn: () => Promise<T | undefined>, timeoutMs = 15_000): Promise<T> {
  const start = Date.now()
  for (;;) {
    const v = await fn()
    if (v !== undefined) return v
    if (Date.now() - start > timeoutMs) throw new Error('timed out waiting for condition')
    await new Promise((r) => setTimeout(r, 200))
  }
}

let seq = 0
/** A fresh, valid requestId. */
export const rid = (label = 'req') => `${label}-${Date.now()}-${++seq}`.replace(/[^A-Za-z0-9_-]/g, '')

/** Customer c1 / location l1 with a $34.50 delivery fee, products p-std (standard $50) and p-cust (customer $40). */
export async function seedCatalog(opts: { deliveryFee?: boolean } = {}): Promise<void> {
  const fee = opts.deliveryFee ?? true
  const batch = db.batch()
  batch.set(db.doc('v2_customers/c1'), {
    name: 'Acme Welding',
    status: 'active',
    accountOwnerUid: null,
    qboCustomerId: '42',
    termsLabel: 'Net 30',
    deliveryFee: { enabled: fee, amountCents: 3450, qboItemId: 'qbo-fee' },
    authorizationOnFile: false,
    onboardingComplete: true,
    notes: null,
    createdAt: null,
    createdBy: null,
    updatedAt: null,
  })
  batch.set(db.doc('v2_customers/c1/locations/l1'), {
    label: 'Main', street: '1 Main St', city: 'Columbus', state: 'OH', zip: '43215', deliveryNotes: null, active: true,
  })
  const product = (name: string, cents: number | null, qboItemId: string, kind = 'gas') => ({
    qboItemId, name, sku: null, unit: 'ea', kind, standardRateCents: cents, assetTypeId: null, active: true, lastSyncedAt: null,
  })
  batch.set(db.doc('v2_products/p-std'), product('Argon 300', 5000, 'qbo-std'))
  batch.set(db.doc('v2_products/p-cust'), product('CO2 50', 6000, 'qbo-cust'))
  batch.set(db.doc('v2_products/p-none'), product('Special mix', null, 'qbo-none'))
  batch.set(db.doc('v2_products/p-fee'), product('Delivery fee', 3450, 'qbo-fee', 'fee'))
  batch.set(db.doc('v2_customers/c1/prices/p-cust'), { unitPriceCents: 4000, effectiveFrom: '2026-01-01', setBy: null, note: null })
  batch.set(db.doc('v2_assetTypes/cyl-300'), { name: '300 cu ft cylinder', dailyRateCents: 25, rentProductId: null, owner: 'linde', active: true })
  batch.set(db.doc('v2_assetTypes/cage'), { name: 'Cage', dailyRateCents: 100, rentProductId: null, owner: 'ogs', active: true })
  await batch.commit()
}
