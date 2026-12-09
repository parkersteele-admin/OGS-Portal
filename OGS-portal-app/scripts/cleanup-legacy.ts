/**
 * scripts/cleanup-legacy.ts
 *
 * ONE-TIME cleanup of legacy Firestore data before the staff-app rebuild.
 *
 *   - KEEPS the top-level `orders` collection and all of its subcollections.
 *   - KEEPS every `v2_*` collection (the new app's data), always.
 *   - Deletes every other top-level collection (found with listCollections())
 *     and all of their subcollections, recursively.
 *   - Never touches Firebase Auth accounts (this script does not load Auth).
 *   - Writes scripts/archive/orders-YYYYMMDD.json first, with each order's
 *     customer name/address and delivery location denormalized into it.
 *
 * DRY RUN IS THE DEFAULT. Nothing is deleted unless you pass --execute. An
 * execute run also needs:
 *   --backup gs://<bucket>/<prefix>  an existing, finished Firestore export
 *                                    (checked for its overall_export_metadata file)
 *   typing the project id at the prompt
 *
 * Usage (from OGS-portal-app/):
 *   npx tsx scripts/cleanup-legacy.ts --project ogs-portal
 *   npx tsx scripts/cleanup-legacy.ts --project ogs-portal --execute --backup gs://ogs-portal-backups/pre-rebuild-YYYYMMDD
 *
 * Options:
 *   --project <id>    required; the Firebase/GCP project id
 *   --execute         actually delete (default is a dry run)
 *   --backup <gs://>  required with --execute (not checked against the emulator)
 *   --keep a,b        extra top-level collections to keep, in addition to `orders` and v2_*
 *
 * Credentials: Application Default Credentials
 *   (gcloud auth application-default login). Set FIRESTORE_EMULATOR_HOST to
 *   run against the emulator instead.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { applicationDefault, initializeApp } from 'firebase-admin/app'
import {
  DocumentReference,
  GeoPoint,
  Timestamp,
  getFirestore,
  type CollectionReference,
  type DocumentData,
  type Firestore,
} from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'

const ALWAYS_KEEP = ['orders'] as const
/** Collections owned by the v2 app. Never legacy data, never deleted here. */
const KEEP_PREFIX = 'v2_'
const BATCH_SIZE = 500 // Firestore's maximum number of writes per batch

// ── Args ─────────────────────────────────────────────────────────────────────

type Args = { project: string; execute: boolean; backup: string | null; keep: Set<string> }

function parseArgs(argv: string[]): Args {
  const value = (flag: string): string | null => {
    const i = argv.indexOf(flag)
    if (i === -1) return null
    const v = argv[i + 1]
    if (!v || v.startsWith('--')) fail(`${flag} needs a value`)
    return v
  }
  const known = new Set(['--project', '--execute', '--dry-run', '--backup', '--keep'])
  for (const a of argv) {
    if (a.startsWith('--') && !known.has(a)) fail(`Unknown option ${a}`)
  }
  const project = value('--project')
  if (!project) fail('--project <id> is required (e.g. --project ogs-portal)')
  const execute = argv.includes('--execute')
  if (execute && argv.includes('--dry-run')) fail('Pass either --dry-run or --execute, not both')
  const extra = (value('--keep') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  return { project, execute, backup: value('--backup'), keep: new Set<string>([...ALWAYS_KEEP, ...extra]) }
}

function fail(message: string): never {
  console.error(`\nERROR: ${message}\n`)
  process.exit(1)
}

const log = (msg = '') => console.log(msg)
const stamp = () => {
  const d = new Date()
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
}

// ── Inventory (read-only) ────────────────────────────────────────────────────

type Tree = {
  path: string
  /** Document refs, including "placeholder" docs that only hold subcollections. */
  docs: number
  /** Total docs in this collection plus all nested subcollections. */
  total: number
  /** Nested subcollection doc counts, keyed by collection id (e.g. "locations"). */
  nested: Map<string, number>
}

async function inventory(col: CollectionReference): Promise<Tree> {
  const refs = await col.listDocuments()
  const tree: Tree = { path: col.path, docs: refs.length, total: refs.length, nested: new Map() }
  for (const ref of refs) {
    for (const sub of await ref.listCollections()) {
      const child = await inventory(sub)
      tree.total += child.total
      tree.nested.set(sub.id, (tree.nested.get(sub.id) ?? 0) + child.docs)
      for (const [id, n] of child.nested) tree.nested.set(id, (tree.nested.get(id) ?? 0) + n)
    }
  }
  return tree
}

// ── Orders archive ───────────────────────────────────────────────────────────

/** Converts Firestore values into plain JSON that keeps their meaning. */
function toJson(value: unknown): unknown {
  if (value === null || value === undefined) return value ?? null
  if (value instanceof Timestamp) return { __type: 'timestamp', iso: value.toDate().toISOString() }
  if (value instanceof GeoPoint) return { __type: 'geopoint', lat: value.latitude, lng: value.longitude }
  if (value instanceof DocumentReference) return { __type: 'ref', path: value.path }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return { __type: 'bytes', base64: Buffer.from(value).toString('base64') }
  }
  if (Array.isArray(value)) return value.map(toJson)
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, toJson(v)]))
  }
  return value
}

type ArchivedDoc = { id: string; path: string; data: unknown; subcollections: Record<string, ArchivedDoc[]> }

async function archiveDoc(ref: DocumentReference, data: DocumentData | undefined): Promise<ArchivedDoc> {
  const subcollections: Record<string, ArchivedDoc[]> = {}
  for (const sub of await ref.listCollections()) {
    const snap = await sub.get()
    subcollections[sub.id] = await Promise.all(snap.docs.map((d) => archiveDoc(d.ref, d.data())))
  }
  return { id: ref.id, path: ref.path, data: toJson(data ?? null), subcollections }
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)

function customerSnapshot(id: string, data: DocumentData | undefined) {
  if (!data) return { id, found: false as const }
  return {
    id,
    found: true as const,
    status: str(data.status),
    name: str(data.name),
    companyName: str(data.companyName),
    email: str(data.email),
    phone: str(data.phone) ?? str(data.mainPhone),
    address: {
      street: str(data.address),
      city: str(data.city),
      state: str(data.state),
      zip: str(data.zip),
      formatted: str(data.formattedAddress),
    },
    billingAddress: toJson(data.billingAddress ?? null),
  }
}

async function locationSnapshot(db: Firestore, customerId: string, customer: DocumentData | undefined, locationId: string | null) {
  if (!locationId) return null
  // Locations are stored either as an array on the customer doc or as a subcollection.
  const inline = Array.isArray(customer?.locations)
    ? (customer.locations as Array<Record<string, unknown>>).find((l) => l?.id === locationId)
    : undefined
  if (inline) return { id: locationId, source: 'customer.locations[]', name: str(inline.name), shipToAddress: toJson(inline.shipToAddress ?? null) }
  const sub = await db.doc(`customers/${customerId}/locations/${locationId}`).get()
  if (sub.exists) {
    const d = sub.data() ?? {}
    return { id: locationId, source: 'customers/{id}/locations', name: str(d.name), shipToAddress: toJson(d.shipToAddress ?? d.address ?? null) }
  }
  return { id: locationId, found: false }
}

async function writeOrdersArchive(db: Firestore, project: string, archiveDir: string): Promise<{ file: string; count: number; missingCustomers: number }> {
  const orders = await db.collection('orders').listDocuments()
  const customerCache = new Map<string, DocumentData | undefined>()
  const out = []
  let missingCustomers = 0

  for (const ref of orders) {
    const snap = await ref.get()
    const data = snap.data()
    const customerId = str(data?.customerId) ?? str(data?.companyId)
    let customer: DocumentData | undefined
    if (customerId) {
      if (!customerCache.has(customerId)) customerCache.set(customerId, (await db.doc(`customers/${customerId}`).get()).data())
      customer = customerCache.get(customerId)
      if (!customer) missingCustomers++
    }
    out.push({
      ...(await archiveDoc(ref, data)),
      exists: snap.exists, // false = placeholder doc that only holds subcollections
      customer: customerId ? customerSnapshot(customerId, customer) : null,
      location: customerId ? await locationSnapshot(db, customerId, customer, str(data?.locationId)) : null,
    })
  }

  mkdirSync(archiveDir, { recursive: true })
  const file = resolve(archiveDir, `orders-${stamp()}.json`)
  const payload = { exportedAt: new Date().toISOString(), projectId: project, orderCount: out.length, orders: out }
  writeFileSync(file, JSON.stringify(payload, null, 2) + '\n', { mode: 0o600 })

  // Read it back so a truncated or unparseable file stops the run.
  const check = JSON.parse(readFileSync(file, 'utf8')) as { orderCount: number; orders: unknown[] }
  if (check.orderCount !== orders.length || check.orders.length !== orders.length) {
    fail(`Archive verification failed: wrote ${check.orders.length} orders, expected ${orders.length}`)
  }
  return { file, count: out.length, missingCustomers }
}

// ── Safety checks ────────────────────────────────────────────────────────────

async function verifyBackup(uri: string): Promise<string> {
  const m = /^gs:\/\/([^/]+)\/(.+?)\/?$/.exec(uri)
  if (!m) fail(`--backup must look like gs://bucket/prefix, got ${uri}`)
  const [, bucket, prefix] = m as unknown as [string, string, string]
  const [files] = await getStorage().bucket(bucket).getFiles({ prefix: `${prefix}/` })
  const meta = files.find((f) => f.name.endsWith('.overall_export_metadata'))
  if (!meta) {
    fail(`No finished Firestore export found at ${uri} (no *.overall_export_metadata). Run the backup first.`)
  }
  return `gs://${bucket}/${meta.name}`
}

async function confirm(project: string): Promise<void> {
  if (!process.stdin.isTTY && !process.env.FIRESTORE_EMULATOR_HOST) {
    fail('--execute needs an interactive terminal for confirmation')
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await rl.question(`\nType the project id (${project}) to permanently delete the collections above: `)
  rl.close()
  if (answer.trim() !== project) fail('Confirmation did not match. Nothing was deleted.')
}

// ── Delete ───────────────────────────────────────────────────────────────────

type Progress = { deleted: number; batches: number }

/** Deletes every doc in `col` (subcollections first), committing at most 500 deletes per batch. */
async function deleteCollection(db: Firestore, col: CollectionReference, progress: Progress): Promise<void> {
  const refs = await col.listDocuments()
  for (let i = 0; i < refs.length; i += BATCH_SIZE) {
    const chunk = refs.slice(i, i + BATCH_SIZE)
    for (const ref of chunk) {
      for (const sub of await ref.listCollections()) await deleteCollection(db, sub, progress)
    }
    const batch = db.batch()
    for (const ref of chunk) batch.delete(ref)
    await batch.commit()
    progress.batches++
    progress.deleted += chunk.length
    log(`    ${col.path}: deleted ${Math.min(i + BATCH_SIZE, refs.length)}/${refs.length}  (run total ${progress.deleted} docs, ${progress.batches} batches)`)
  }
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const emulator = process.env.FIRESTORE_EMULATOR_HOST ?? null
  const archiveDir = resolve(dirname(fileURLToPath(import.meta.url)), 'archive')

  initializeApp({ ...(emulator ? {} : { credential: applicationDefault() }), projectId: args.project })
  const db = getFirestore()

  log('════════════════════════════════════════════════════════════════')
  log(` Legacy Firestore cleanup: ${args.execute ? 'EXECUTE (DELETES DATA)' : 'DRY RUN (no changes)'}`)
  log(` Project:  ${args.project}${emulator ? `  [EMULATOR ${emulator}]` : ''}`)
  log(` Keeping:  ${[...args.keep].join(', ')}, ${KEEP_PREFIX}*`)
  log(' Auth accounts are never touched.')
  log('════════════════════════════════════════════════════════════════')

  if (args.execute && !emulator) {
    if (!args.backup) fail('--execute requires --backup gs://<bucket>/<prefix> pointing at a finished export')
    log(`\nBackup check: found ${await verifyBackup(args.backup)}`)
  }

  const collections = (await db.listCollections()).sort((a, b) => a.id.localeCompare(b.id))
  log(`\nTop-level collections found (${collections.length}): ${collections.map((c) => c.id).join(', ')}`)

  const toDelete: Array<{ col: CollectionReference; tree: Tree }> = []
  log('\nPlan:')
  for (const col of collections) {
    const tree = await inventory(col)
    const nested = [...tree.nested].map(([id, n]) => `${id}: ${n}`).join(', ')
    const keep = args.keep.has(col.id) || col.id.startsWith(KEEP_PREFIX)
    const action = keep ? 'KEEP  ' : 'DELETE'
    log(`  ${action} ${col.id.padEnd(24)} ${String(tree.docs).padStart(6)} docs   ${String(tree.total).padStart(6)} incl. subcollections${nested ? `   [${nested}]` : ''}`)
    if (!keep) toDelete.push({ col, tree })
  }
  const grand = toDelete.reduce((n, t) => n + t.tree.total, 0)
  log(`\nWould delete ${toDelete.length} collections, ${grand} documents in total (incl. subcollections).`)

  log('\nWriting orders archive...')
  const archive = await writeOrdersArchive(db, args.project, archiveDir)
  log(`  ${archive.file}`)
  log(`  ${archive.count} orders archived; ${archive.missingCustomers} reference a customer doc that does not exist.`)

  if (!args.execute) {
    log('\nDRY RUN complete. Nothing was deleted. Re-run with --execute --backup gs://... to delete.')
    return
  }
  if (toDelete.length === 0) {
    log('\nNothing to delete.')
    return
  }

  await confirm(args.project)

  const progress: Progress = { deleted: 0, batches: 0 }
  for (const { col, tree } of toDelete) {
    log(`\n  Deleting ${col.id} (${tree.total} docs incl. subcollections)...`)
    await deleteCollection(db, col, progress)
  }

  const remaining = (await db.listCollections()).map((c) => c.id).sort()
  log(`\nDone. Deleted ${progress.deleted} documents in ${progress.batches} batches.`)
  log(`Top-level collections now: ${remaining.join(', ') || '(none)'}`)
}

main().catch((err: unknown) => {
  console.error('\nFAILED:', err instanceof Error ? err.stack ?? err.message : err)
  console.error('Deletion may be partial. Re-running is safe: it picks up whatever remains.')
  process.exit(1)
})
