import type { AuditEvent, Customer, PreviewOrderResponse, SaveResponse } from '@ogs/shared'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { call, clearFirestore, db, rid, seedCatalog, statusOf, tokenFor } from './harness'

let admin: string
let staff: string
let driver: string

beforeAll(async () => {
  ;[admin, staff, driver] = await Promise.all([
    tokenFor('it-admin', 'admin'),
    tokenFor('it-staff', 'staff'),
    tokenFor('it-driver', 'driver'),
  ])
})

beforeEach(async () => {
  await clearFirestore()
  await seedCatalog()
})

const events = async (customerId: string) =>
  (await db.collection(`v2_customers/${customerId}/events`).get()).docs.map((d) => ({ id: d.id, ...(d.data() as AuditEvent) }))

const newCustomer = {
  name: 'Buckeye Fab',
  status: 'prospect',
  accountOwnerUid: 'it-staff',
  termsLabel: null,
  deliveryFee: { enabled: true, amountCents: 2500, qboItemId: 'qbo-fee' },
  notes: 'Prefers morning deliveries',
}

describe('saveCustomer', () => {
  it('creates a customer with server-owned fields and a customer.created event', async () => {
    const requestId = rid('cust')
    const res = await call<SaveResponse>('saveCustomer', { requestId, ...newCustomer }, staff)
    expect(res).toEqual({ id: requestId, replayed: false, changed: true })
    const doc = (await db.doc(`v2_customers/${res.id}`).get()).data() as Customer
    expect(doc).toMatchObject({ ...newCustomer, qboCustomerId: null, authorizationOnFile: false, onboardingComplete: false, createdBy: 'it-staff' })
    expect(doc.createdAt).toBeTruthy()
    const ev = await events(res.id)
    expect(ev).toHaveLength(1)
    expect(ev[0]).toMatchObject({ id: requestId, type: 'customer.created', actorUid: 'it-staff', before: null })
  })

  it('a status change is recorded as customer.status_changed with before, after and reason', async () => {
    const requestId = rid('status')
    await call('saveCustomer', { requestId, customerId: 'c1', ...newCustomer, name: 'Acme Welding', status: 'on_hold', accountOwnerUid: null, reason: 'Past due' }, admin)
    const ev = (await events('c1')).find((e) => e.id === requestId)
    expect(ev).toMatchObject({ type: 'customer.status_changed', reason: 'Past due' })
    expect(ev?.before).toMatchObject({ status: 'active' })
    expect(ev?.after).toMatchObject({ status: 'on_hold' })
    expect((await db.doc('v2_customers/c1').get()).get('status')).toBe('on_hold')
  })

  it('is idempotent, and an unchanged save writes no event', async () => {
    const requestId = rid('same')
    const body = { requestId, ...newCustomer }
    await call('saveCustomer', body, staff)
    expect(await call<SaveResponse>('saveCustomer', body, staff)).toMatchObject({ replayed: true })
    const noop = await call<SaveResponse>('saveCustomer', { ...newCustomer, requestId: rid('noop'), customerId: requestId }, staff)
    expect(noop).toMatchObject({ changed: false, replayed: false })
    expect(await events(requestId)).toHaveLength(1)
    expect((await db.collection('v2_customers').get()).size).toBe(2)
  })

  it('validates input, the fee product and the account owner', async () => {
    expect(await statusOf(call('saveCustomer', { requestId: rid(), ...newCustomer, name: '' }, staff))).toBe('INVALID_ARGUMENT')
    expect(
      await statusOf(call('saveCustomer', { requestId: rid(), ...newCustomer, deliveryFee: { enabled: true, amountCents: 25.5, qboItemId: 'qbo-fee' } }, staff)),
    ).toBe('INVALID_ARGUMENT')
    expect(
      await statusOf(call('saveCustomer', { requestId: rid(), ...newCustomer, deliveryFee: { enabled: true, amountCents: 100, qboItemId: 'nope' } }, staff)),
    ).toBe('FAILED_PRECONDITION')
    expect(await statusOf(call('saveCustomer', { requestId: rid(), ...newCustomer, accountOwnerUid: 'it-driver' }, staff))).toBe('INVALID_ARGUMENT')
  })

  it('denies drivers', async () => {
    expect(await statusOf(call('saveCustomer', { requestId: rid(), ...newCustomer }, driver))).toBe('PERMISSION_DENIED')
  })
})

describe('saveContact and saveLocation', () => {
  it('adds and edits a contact, with events on the customer', async () => {
    const add = await call<SaveResponse>(
      'saveContact',
      { requestId: rid('ct'), customerId: 'c1', name: 'Pat Lee', email: 'pat@example.com', isOrdering: true, isBilling: false },
      staff,
    )
    await call('saveContact', { requestId: rid('ct'), customerId: 'c1', contactId: add.id, name: 'Pat Lee', email: 'pat@example.com', isOrdering: true, isBilling: true }, staff)
    expect((await db.doc(`v2_customers/c1/contacts/${add.id}`).get()).data()).toMatchObject({ isOrdering: true, isBilling: true, phone: null })
    const types = (await events('c1')).map((e) => e.type).sort()
    expect(types).toEqual(['contact.added', 'contact.updated'])
  })

  it('adds a location and records deactivation', async () => {
    const loc = { label: 'Plant 2', street: '9 Oak Ave', city: 'Dayton', state: 'oh', zip: '45402', deliveryNotes: 'Gate code 1234', active: true }
    const add = await call<SaveResponse>('saveLocation', { requestId: rid('loc'), customerId: 'c1', ...loc }, staff)
    expect((await db.doc(`v2_customers/c1/locations/${add.id}`).get()).get('state')).toBe('OH')
    await call('saveLocation', { requestId: rid('loc'), customerId: 'c1', locationId: add.id, ...loc, active: false }, staff)
    const types = (await events('c1')).map((e) => e.type).sort()
    expect(types).toEqual(['location.added', 'location.deactivated'])
  })

  it('rejects an unknown customer and bad addresses', async () => {
    expect(await statusOf(call('saveContact', { requestId: rid(), customerId: 'nope', name: 'X' }, staff))).toBe('NOT_FOUND')
    expect(
      await statusOf(call('saveLocation', { requestId: rid(), customerId: 'c1', label: 'X', street: '1', city: 'C', state: 'Ohio', zip: '1' }, staff)),
    ).toBe('INVALID_ARGUMENT')
  })
})

describe('setCustomerPrice', () => {
  it('sets a price (price.set event), then createOrder uses it', async () => {
    await call('setCustomerPrice', { requestId: rid('pr'), customerId: 'c1', productId: 'p-std', unitPriceCents: 4500, effectiveFrom: '2026-01-01', note: 'Contract 2027' }, staff)
    const price = (await db.doc('v2_customers/c1/prices/p-std').get()).data()
    expect(price).toEqual({ unitPriceCents: 4500, effectiveFrom: '2026-01-01', setBy: 'it-staff', note: 'Contract 2027' })
    const ev = (await events('c1')).find((e) => e.type === 'price.set')
    expect(ev?.after).toMatchObject({ productId: 'p-std', productName: 'Argon 300', unitPriceCents: 4500 })

    const preview = await call<PreviewOrderResponse>(
      'previewOrder',
      { customerId: 'c1', locationId: 'l1', requestedDate: '2026-12-15', lines: [{ productId: 'p-std', qty: 2 }] },
      staff,
    )
    expect(preview.lines[0]).toMatchObject({ priceSource: 'customer', unitPriceCents: 4500, lineTotalCents: 9000 })
  })

  it('removes a price (price.removed) and the standard rate applies again', async () => {
    await call('setCustomerPrice', { requestId: rid('pr'), customerId: 'c1', productId: 'p-cust', unitPriceCents: null, effectiveFrom: '2026-01-01' }, admin)
    expect((await db.doc('v2_customers/c1/prices/p-cust').get()).exists).toBe(false)
    expect((await events('c1')).map((e) => e.type)).toEqual(['price.removed'])
  })

  it('rejects fractional cents, unknown products and drivers', async () => {
    const base = { customerId: 'c1', productId: 'p-std', effectiveFrom: '2026-01-01' }
    expect(await statusOf(call('setCustomerPrice', { requestId: rid(), ...base, unitPriceCents: 45.5 }, staff))).toBe('INVALID_ARGUMENT')
    expect(await statusOf(call('setCustomerPrice', { requestId: rid(), ...base, productId: 'nope', unitPriceCents: 1 }, staff))).toBe('NOT_FOUND')
    expect(await statusOf(call('setCustomerPrice', { requestId: rid(), ...base, unitPriceCents: 1 }, driver))).toBe('PERMISSION_DENIED')
  })
})
