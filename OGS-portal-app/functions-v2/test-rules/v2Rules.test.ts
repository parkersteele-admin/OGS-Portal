// Firestore rules tests for the v2 blocks in ../../firestore.rules.
// Run with the emulator (from functions-v2/):  npm run test:rules
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-ogs-v2-rules',
    firestore: { rules: readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf8') },
  })
})

afterAll(async () => {
  await env?.cleanup()
})

const as = (uid: string, claims: Record<string, unknown>) => env.authenticatedContext(uid, claims).firestore()
const admin = () => as('u-admin', { appRole: 'admin' })
const staff = () => as('u-staff', { appRole: 'staff' })
const driver = () => as('u-driver', { appRole: 'driver' })
const otherDriver = () => as('u-driver-2', { appRole: 'driver' })
const legacyAdmin = () => as('u-legacy-admin', { role: 'admin' })
const anon = () => env.unauthenticatedContext().firestore()

const releasedOrder = {
  number: 'OGS-00001',
  customerId: 'c1',
  locationId: 'l1',
  customerSnapshot: { name: 'Acme Welding', address: '1 Main St, Columbus, OH 43215' },
  source: 'app',
  fulfilledBy: 'ogs',
  status: 'scheduled',
  exception: { active: false, reason: null },
  requestedDate: '2026-12-10',
  schedule: { date: '2026-12-10', window: 'AM', assignedUid: 'u-driver', version: 1 },
  confirmation: null,
  lines: [],
  totals: { subtotalCents: 0, deliveryFeeCents: 0, totalCents: 0 },
  assetMoves: [],
  delivery: null,
  readyToBill: null,
  billing: null,
}

const callableDraft = {
  ...releasedOrder,
  number: null,
  status: 'draft',
  schedule: { date: null, window: null, assignedUid: null, version: 0 },
}

const clientDraft = {
  customerId: 'c1',
  locationId: 'l1',
  requestedDate: '2026-12-10',
  fulfilledBy: 'ogs',
  source: 'app',
  status: 'draft',
  lines: [{ productId: 'p1', qty: 2 }],
}

/** Every read-only (function-written) top-level collection. */
const READ_ONLY = [
  'v2_products',
  'v2_assetTypes',
  'v2_assetMovements',
  'v2_assetBalances',
  'v2_billingBatches',
  'v2_messages',
  'v2_integrations',
  'v2_counters',
]

/** Read-only collections drivers may also read (asset types: the delivery screen's count rows). */
const DRIVER_READABLE = ['v2_assetTypes']

beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await db.doc('v2_orders/released').set(releasedOrder)
    await db.doc('v2_orders/unassigned').set({ ...releasedOrder, schedule: { ...releasedOrder.schedule, assignedUid: null } })
    await db.doc('v2_orders/draft').set(callableDraft)
    await db.doc('v2_orders/released/events/e1').set({ type: 'order.released', actorUid: 'u-staff' })
    await db.doc('v2_customers/c1').set({ name: 'Acme Welding', status: 'active' })
    await db.doc('v2_customers/c1/locations/l1').set({
      label: 'Main', street: '1 Main St', city: 'Columbus', state: 'OH', zip: '43215', deliveryNotes: null, active: true,
    })
    await db.doc('v2_customers/c1/contacts/k1').set({ name: 'Pat', email: 'pat@example.com' })
    await db.doc('v2_customers/c1/prices/p1').set({ unitPriceCents: 1000, effectiveFrom: '2026-01-01' })
    await db.doc('v2_customers/c1/documents/d1').set({ type: 'w9', status: 'signed' })
    await db.doc('v2_customers/c1/events/ev1').set({ type: 'customer.status_changed', actorUid: 'u-staff' })
    await db.doc('v2_products/x/events/ev1').set({ type: 'product.rate_changed', actorUid: 'u-admin' })
    await db.doc('v2_assetTypes/x/events/ev1').set({ type: 'asset_type.rate_changed', actorUid: 'u-admin' })
    await db.doc('v2_billingBatches/b1/invoices/i1').set({ customerId: 'c1' })
    for (const col of READ_ONLY) await db.doc(`${col}/x`).set({ a: 1 })
    await db.doc('v2_roleChanges/r1').set({ a: 1 })
  })
})

// ── v2_orders ────────────────────────────────────────────────────────────────

describe('v2_orders reads', () => {
  it('admin and staff read any order', async () => {
    await assertSucceeds(admin().doc('v2_orders/released').get())
    await assertSucceeds(staff().doc('v2_orders/unassigned').get())
    await assertSucceeds(staff().collection('v2_orders').get())
  })

  it('a driver reads an order assigned to them, including the customer name and address snapshot', async () => {
    await assertSucceeds(driver().doc('v2_orders/released').get())
    await assertSucceeds(driver().collection('v2_orders').where('schedule.assignedUid', '==', 'u-driver').get())
  })

  it('a driver cannot read unassigned orders, drafts, or another driver\'s orders', async () => {
    await assertFails(driver().doc('v2_orders/unassigned').get())
    await assertFails(driver().doc('v2_orders/draft').get())
    await assertFails(otherDriver().doc('v2_orders/released').get())
    await assertFails(driver().collection('v2_orders').get())
  })

  it('legacy admins and anonymous callers cannot read', async () => {
    await assertFails(legacyAdmin().doc('v2_orders/released').get())
    await assertFails(anon().doc('v2_orders/released').get())
  })
})

describe('v2_orders client writes (drafts only)', () => {
  it('staff and admin can create a draft with only the editable fields', async () => {
    await assertSucceeds(staff().doc('v2_orders/new1').set(clientDraft))
    await assertSucceeds(admin().doc('v2_orders/new2').set({ customerId: 'c1', locationId: 'l1', status: 'draft' }))
  })

  it('a draft cannot be created with any other status', async () => {
    await assertFails(staff().doc('v2_orders/n').set({ ...clientDraft, status: 'new' }))
  })

  it('a client draft cannot carry server-owned fields (totals, number, snapshot, schedule)', async () => {
    await assertFails(staff().doc('v2_orders/n').set({ ...clientDraft, totals: { subtotalCents: 1, deliveryFeeCents: 0, totalCents: 1 } }))
    await assertFails(staff().doc('v2_orders/n').set({ ...clientDraft, number: 'OGS-99999' }))
    await assertFails(staff().doc('v2_orders/n').set({ ...clientDraft, customerSnapshot: { name: 'x', address: 'y' } }))
    await assertFails(staff().doc('v2_orders/n').set({ ...clientDraft, schedule: { assignedUid: 'u-driver' } }))
  })

  it('invalid draft fields are rejected', async () => {
    await assertFails(staff().doc('v2_orders/n').set({ ...clientDraft, customerId: '' }))
    await assertFails(staff().doc('v2_orders/n').set({ ...clientDraft, requestedDate: '12/10/2026' }))
    await assertFails(staff().doc('v2_orders/n').set({ ...clientDraft, fulfilledBy: 'someone' }))
    await assertFails(staff().doc('v2_orders/n').set({ ...clientDraft, source: 'qbo_import' }))
    await assertFails(staff().doc('v2_orders/n').set({ ...clientDraft, lines: Array.from({ length: 101 }, () => ({})) }))
  })

  it('drivers, legacy admins and anonymous callers cannot create drafts', async () => {
    await assertFails(driver().doc('v2_orders/n').set(clientDraft))
    await assertFails(legacyAdmin().doc('v2_orders/n').set(clientDraft))
    await assertFails(anon().doc('v2_orders/n').set(clientDraft))
  })

  it('staff can edit the editable fields of a draft', async () => {
    await assertSucceeds(staff().doc('v2_orders/draft').update({ lines: [{ productId: 'p2', qty: 1 }], requestedDate: '2026-12-11' }))
  })

  it('staff cannot edit server-owned fields of a draft, or release it by writing status', async () => {
    await assertFails(staff().doc('v2_orders/draft').update({ 'totals.totalCents': 1 }))
    await assertFails(staff().doc('v2_orders/draft').update({ number: 'OGS-00009' }))
    await assertFails(staff().doc('v2_orders/draft').update({ status: 'new' }))
  })

  it('released orders cannot be edited by any client', async () => {
    await assertFails(staff().doc('v2_orders/released').update({ requestedDate: '2026-12-12' }))
    await assertFails(admin().doc('v2_orders/released').update({ status: 'draft' }))
    await assertFails(driver().doc('v2_orders/released').update({ requestedDate: '2026-12-12' }))
  })

  it('orders cannot be deleted', async () => {
    await assertFails(staff().doc('v2_orders/draft').delete())
    await assertFails(admin().doc('v2_orders/released').delete())
  })
})

describe('v2_orders/{id}/events', () => {
  it('staff read events', async () => {
    await assertSucceeds(staff().doc('v2_orders/released/events/e1').get())
  })

  it('drivers cannot read events, and nobody writes them from a client', async () => {
    await assertFails(driver().doc('v2_orders/released/events/e1').get())
    await assertFails(admin().doc('v2_orders/released/events/e2').set({ type: 'x' }))
    await assertFails(staff().doc('v2_orders/draft/events/e2').set({ type: 'x' }))
    await assertFails(staff().doc('v2_orders/released/events/e1').delete())
  })
})

// ── v2_customers ─────────────────────────────────────────────────────────────

describe('v2_customers', () => {
  it('staff and admin read customers and every subcollection', async () => {
    for (const path of [
      'v2_customers/c1',
      'v2_customers/c1/locations/l1',
      'v2_customers/c1/contacts/k1',
      'v2_customers/c1/prices/p1',
      'v2_customers/c1/documents/d1',
      'v2_customers/c1/events/ev1',
    ]) {
      await assertSucceeds(staff().doc(path).get())
      await assertSucceeds(admin().doc(path).get())
    }
  })

  it('drivers cannot read customers or their subcollections', async () => {
    await assertFails(driver().doc('v2_customers/c1').get())
    await assertFails(driver().doc('v2_customers/c1/locations/l1').get())
    await assertFails(driver().doc('v2_customers/c1/contacts/k1').get())
  })

  it('customers, contacts, prices and documents are not client-writable', async () => {
    await assertFails(admin().doc('v2_customers/c1').update({ name: 'x' }))
    await assertFails(admin().doc('v2_customers/c2').set({ name: 'x' }))
    await assertFails(staff().doc('v2_customers/c1/contacts/k1').update({ name: 'x' }))
    await assertFails(admin().doc('v2_customers/c1/prices/p1').update({ unitPriceCents: 1 }))
    await assertFails(admin().doc('v2_customers/c1/documents/d1').update({ status: 'sent' }))
  })

  it('customer events (status and price changes) are read-only and hidden from drivers', async () => {
    await assertFails(driver().doc('v2_customers/c1/events/ev1').get())
    await assertFails(admin().doc('v2_customers/c1/events/ev2').set({ type: 'customer.status_changed' }))
    await assertFails(staff().doc('v2_customers/c1/events/ev1').update({ type: 'x' }))
    await assertFails(admin().doc('v2_customers/c1/events/ev1').delete())
  })

  it('customer status, notes and delivery fee cannot be written by a client', async () => {
    await assertFails(staff().doc('v2_customers/c1').update({ status: 'on_hold' }))
    await assertFails(staff().doc('v2_customers/c1').update({ notes: 'x' }))
    await assertFails(admin().doc('v2_customers/c1').update({ 'deliveryFee.amountCents': 1 }))
  })

  it('unknown customer subcollections are denied', async () => {
    await assertFails(staff().doc('v2_customers/c1/other/x').get())
  })
})

describe('v2_customers/{id}/locations delivery notes', () => {
  it('staff and admin can set or clear deliveryNotes', async () => {
    await assertSucceeds(staff().doc('v2_customers/c1/locations/l1').update({ deliveryNotes: 'Dock 3, ring bell' }))
    await assertSucceeds(admin().doc('v2_customers/c1/locations/l1').update({ deliveryNotes: null }))
  })

  it('notes over 2000 characters or of the wrong type are rejected', async () => {
    await assertFails(staff().doc('v2_customers/c1/locations/l1').update({ deliveryNotes: 'x'.repeat(2001) }))
    await assertFails(staff().doc('v2_customers/c1/locations/l1').update({ deliveryNotes: 42 }))
  })

  it('no other location field is client-writable', async () => {
    await assertFails(staff().doc('v2_customers/c1/locations/l1').update({ street: '2 Elm St' }))
    await assertFails(staff().doc('v2_customers/c1/locations/l1').update({ deliveryNotes: 'ok', active: false }))
  })

  it('locations cannot be created or deleted from a client', async () => {
    await assertFails(admin().doc('v2_customers/c1/locations/l2').set({ deliveryNotes: 'x' }))
    await assertFails(admin().doc('v2_customers/c1/locations/l1').delete())
  })

  it('drivers cannot write notes', async () => {
    await assertFails(driver().doc('v2_customers/c1/locations/l1').update({ deliveryNotes: 'x' }))
  })
})

// ── Function-only collections ────────────────────────────────────────────────

describe('function-only collections', () => {
  for (const col of READ_ONLY) {
    const driverReads = DRIVER_READABLE.includes(col)
    it(`${col}: staff and admin read, drivers ${driverReads ? 'read too' : 'do not'}`, async () => {
      await assertSucceeds(staff().doc(`${col}/x`).get())
      await assertSucceeds(admin().doc(`${col}/x`).get())
      await (driverReads ? assertSucceeds : assertFails)(driver().doc(`${col}/x`).get())
      await assertFails(legacyAdmin().doc(`${col}/x`).get())
      await assertFails(anon().doc(`${col}/x`).get())
    })

    it(`${col}: no client creates, updates or deletes`, async () => {
      await assertFails(admin().doc(`${col}/new`).set({ a: 1 }))
      await assertFails(admin().doc(`${col}/x`).update({ a: 2 }))
      await assertFails(admin().doc(`${col}/x`).delete())
      await assertFails(staff().doc(`${col}/new`).set({ a: 1 }))
    })
  }

  for (const col of ['v2_products', 'v2_assetTypes']) {
    it(`${col}/{id}/events: staff read, drivers denied, no client writes`, async () => {
      await assertSucceeds(staff().doc(`${col}/x/events/ev1`).get())
      await assertFails(driver().doc(`${col}/x/events/ev1`).get())
      await assertFails(admin().doc(`${col}/x/events/ev2`).set({ type: 'x' }))
      await assertFails(admin().doc(`${col}/x/events/ev1`).delete())
    })
  }

  it('v2_billingBatches/{id}/invoices: staff read, no client writes', async () => {
    await assertSucceeds(staff().doc('v2_billingBatches/b1/invoices/i1').get())
    await assertFails(driver().doc('v2_billingBatches/b1/invoices/i1').get())
    await assertFails(admin().doc('v2_billingBatches/b1/invoices/i2').set({ a: 1 }))
  })
})

// ── Namespace default ────────────────────────────────────────────────────────

describe('v2_* collections without a block stay denied', () => {
  for (const appRole of ['admin', 'staff', 'driver']) {
    it(`denies appRole=${appRole}`, async () => {
      const db = as(`u-${appRole}`, { appRole })
      await assertFails(db.doc('v2_roleChanges/r1').get())
      await assertFails(db.doc('v2_somethingNew/x').get())
      await assertFails(db.doc('v2_somethingNew/x').set({ a: 1 }))
    })
  }
})

describe('legacy rules are unaffected by appRole', () => {
  it('legacy admin (role claim) still reads settings', async () => {
    await assertSucceeds(legacyAdmin().doc('settings/delivery').get())
  })

  it('appRole=admin alone does not grant legacy admin writes', async () => {
    await assertFails(admin().doc('settings/delivery').set({ a: 1 }))
  })

  it('collections outside the allow-list stay denied', async () => {
    await assertFails(staff().doc('somethingElse/x').get())
  })
})

// ── Workflow steps 2–5 (2026-12-09) ──────────────────────────────────────────

describe('v2_assetTypes for the delivery screen', () => {
  it('drivers can list asset types, but not write them or read their events', async () => {
    await assertSucceeds(driver().collection('v2_assetTypes').get())
    await assertFails(driver().doc('v2_assetTypes/x').set({ name: 'Mine' }))
    await assertFails(driver().doc('v2_assetTypes/new').set({ name: 'Mine' }))
    await assertFails(driver().doc('v2_assetTypes/x').delete())
    await assertFails(driver().doc('v2_assetTypes/x/events/ev1').get())
  })
  it('users without an appRole still cannot read asset types', async () => {
    await assertFails(as('u-none', {}).doc('v2_assetTypes/x').get())
    await assertFails(legacyAdmin().collection('v2_assetTypes').get())
  })
})

describe('schedule, confirmation, delivery and review fields are function-only', () => {
  const scheduledPatch = {
    status: 'awaiting_confirmation',
    schedule: { date: '2026-12-15', window: 'morning', assignedUid: 'u-driver', version: 1 },
    confirmation: { state: 'pending', respondedAt: null, respondedBy: null, scheduleVersion: 1 },
  }

  it('staff cannot schedule or confirm a draft by writing it', async () => {
    await assertFails(staff().doc('v2_orders/draft').update(scheduledPatch))
    await assertFails(staff().doc('v2_orders/draft').update({ confirmation: { state: 'confirmed' } }))
  })

  it('nobody can confirm, deliver, correct or mark ready to bill a released order from a client', async () => {
    for (const db of [admin(), staff(), driver()]) {
      await assertFails(db.doc('v2_orders/released').update({ confirmation: { state: 'confirmed', scheduleVersion: 1 } }))
      await assertFails(db.doc('v2_orders/released').update({ status: 'delivered_needs_review', delivery: { outcome: 'delivered' } }))
      await assertFails(db.doc('v2_orders/released').update({ assetMoves: [{ assetTypeId: 'x', delivered: 1, returned: 0 }] }))
      await assertFails(db.doc('v2_orders/released').update({ status: 'ready_to_bill' }))
    }
  })

  it('the assigned driver can read the order (to record the delivery) but not its events', async () => {
    await assertSucceeds(driver().doc('v2_orders/released').get())
    await assertFails(driver().doc('v2_orders/released/events/e1').get())
  })

  it('confirmation and delivery emails in v2_messages: staff read, drivers and clients never write', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('v2_messages/released_change_request_1').set({ template: 'change_request', status: 'sent' })
    })
    await assertSucceeds(staff().doc('v2_messages/released_change_request_1').get())
    await assertSucceeds(staff().collection('v2_messages').get())
    await assertFails(driver().doc('v2_messages/released_change_request_1').get())
    await assertFails(staff().doc('v2_messages/released_delivered_1').set({ template: 'delivered' }))
  })

  it('asset movements written by delivery and review are read-only ledger entries', async () => {
    await assertSucceeds(staff().collection('v2_assetMovements').get())
    await assertFails(staff().doc('v2_assetMovements/released_x_delivery').set({ qty: 1 }))
    await assertFails(admin().doc('v2_assetMovements/x').update({ qty: 5 }))
    await assertFails(driver().collection('v2_assetMovements').get())
  })
})
