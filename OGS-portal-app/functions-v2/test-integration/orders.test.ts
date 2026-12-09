import type { Order, OrderMutationResponse } from '@ogs/shared'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { call, clearFirestore, db, rid, seedCatalog, statusOf, tokenFor } from './harness'

let admin: string
let staff: string
let driver: string
let noRole: string

beforeAll(async () => {
  ;[admin, staff, driver, noRole] = await Promise.all([
    tokenFor('it-admin', 'admin'),
    tokenFor('it-staff', 'staff'),
    tokenFor('it-driver', 'driver'),
    tokenFor('it-norole', null),
  ])
})

beforeEach(async () => {
  await clearFirestore()
  await seedCatalog()
})

const baseOrder = { customerId: 'c1', locationId: 'l1', requestedDate: '2026-12-15' }
const create = (lines: unknown, token = staff, requestId = rid('create')) =>
  call<OrderMutationResponse>('createOrder', { requestId, ...baseOrder, lines }, token)

describe('createOrder', () => {
  it('creates a draft priced server-side: customer price, standard rate, one delivery-fee line', async () => {
    const res = await create([
      { productId: 'p-std', qty: 2 },
      { productId: 'p-cust', qty: 3 },
    ])
    expect(res.status).toBe('draft')
    expect(res.number).toBeNull()
    expect(res.replayed).toBe(false)

    const [std, cust, fee] = res.lines
    expect(std).toMatchObject({ productId: 'p-std', unitPriceCents: 5000, priceSource: 'standard', lineTotalCents: 10000 })
    expect(cust).toMatchObject({ productId: 'p-cust', unitPriceCents: 4000, priceSource: 'customer', lineTotalCents: 12000 })
    expect(fee).toMatchObject({ isDeliveryFee: true, productId: null, qboItemId: 'qbo-fee', lineTotalCents: 3450 })
    expect(res.lines.filter((l) => l.isDeliveryFee)).toHaveLength(1)
    expect(res.totals).toEqual({ subtotalCents: 22000, deliveryFeeCents: 3450, totalCents: 25450 })

    const stored = (await db.doc(`v2_orders/${res.orderId}`).get()).data() as Order
    expect(stored.totals).toEqual(res.totals)
    expect(stored.customerSnapshot).toEqual({ name: 'Acme Welding', locationLabel: 'Main', address: '1 Main St, Columbus, OH 43215' })
    const events = await db.collection(`v2_orders/${res.orderId}/events`).get()
    expect(events.docs.map((d) => d.get('type'))).toEqual(['order.created'])
  })

  it('is idempotent: the same requestId returns the first result and writes nothing new', async () => {
    const requestId = rid('same')
    const first = await create([{ productId: 'p-std', qty: 1 }], staff, requestId)
    const again = await create([{ productId: 'p-std', qty: 9 }], staff, requestId)
    expect(again.replayed).toBe(true)
    expect(again.orderId).toBe(first.orderId)
    expect(again.totals).toEqual(first.totals)
    expect((await db.collection('v2_orders').get()).size).toBe(1)
    expect((await db.collection(`v2_orders/${first.orderId}/events`).get()).size).toBe(1)
  })

  it('omits the fee line when the customer has no delivery fee', async () => {
    await db.doc('v2_customers/c1').update({ 'deliveryFee.enabled': false })
    const res = await create([{ productId: 'p-std', qty: 1 }])
    expect(res.lines.some((l) => l.isDeliveryFee)).toBe(false)
    expect(res.totals).toEqual({ subtotalCents: 5000, deliveryFeeCents: 0, totalCents: 5000 })
  })

  it('accepts an override with a reason, and rejects one without', async () => {
    const res = await create([{ productId: 'p-none', qty: 1, override: { unitPriceCents: 1234, reason: 'Quoted by phone' } }])
    expect(res.lines[0]).toMatchObject({ priceSource: 'override', unitPriceCents: 1234, overrideReason: 'Quoted by phone' })
    expect(await statusOf(create([{ productId: 'p-none', qty: 1, override: { unitPriceCents: 1234, reason: '' } }]))).toBe('INVALID_ARGUMENT')
  })

  it('rejects a product with no price and no override', async () => {
    expect(await statusOf(create([{ productId: 'p-none', qty: 1 }]))).toBe('FAILED_PRECONDITION')
  })

  it('rejects the delivery-fee product as a regular line (no double fee)', async () => {
    expect(await statusOf(create([{ productId: 'p-fee', qty: 1 }]))).toBe('INVALID_ARGUMENT')
  })

  it('rejects fractional quantities and unknown products', async () => {
    expect(await statusOf(create([{ productId: 'p-std', qty: 1.5 }]))).toBe('INVALID_ARGUMENT')
    expect(await statusOf(create([{ productId: 'nope', qty: 1 }]))).not.toBe('OK')
  })

  it('denies drivers, users without a role, and anonymous callers', async () => {
    expect(await statusOf(create([{ productId: 'p-std', qty: 1 }], driver))).toBe('PERMISSION_DENIED')
    expect(await statusOf(create([{ productId: 'p-std', qty: 1 }], noRole))).toBe('PERMISSION_DENIED')
    expect(await statusOf(call('createOrder', { requestId: rid(), ...baseOrder, lines: [] }))).toBe('UNAUTHENTICATED')
  })
})

describe('updateOrderDraft', () => {
  it('re-prices the draft, keeps exactly one fee line, and records an event', async () => {
    const draft = await create([{ productId: 'p-std', qty: 1 }])
    const res = await call<OrderMutationResponse>(
      'updateOrderDraft',
      { requestId: rid('upd'), orderId: draft.orderId, lines: [{ productId: 'p-cust', qty: 2 }] },
      admin,
    )
    expect(res.lines.filter((l) => l.isDeliveryFee)).toHaveLength(1)
    expect(res.totals).toEqual({ subtotalCents: 8000, deliveryFeeCents: 3450, totalCents: 11450 })
    const types = (await db.collection(`v2_orders/${draft.orderId}/events`).get()).docs.map((d) => d.get('type')).sort()
    expect(types).toEqual(['order.created', 'order.draft_updated'])
  })

  it('refuses to edit a released order', async () => {
    const draft = await create([{ productId: 'p-std', qty: 1 }])
    await call('releaseOrder', { requestId: rid('rel'), orderId: draft.orderId }, staff)
    const status = await statusOf(
      call('updateOrderDraft', { requestId: rid('upd'), orderId: draft.orderId, lines: [{ productId: 'p-std', qty: 2 }] }, staff),
    )
    expect(status).toBe('FAILED_PRECONDITION')
  })
})

describe('releaseOrder', () => {
  it('moves draft → new and assigns sequential numbers OGS-00001, OGS-00002', async () => {
    const a = await create([{ productId: 'p-std', qty: 1 }])
    const b = await create([{ productId: 'p-std', qty: 1 }])
    const ra = await call<OrderMutationResponse>('releaseOrder', { requestId: rid('rel'), orderId: a.orderId }, staff)
    const rb = await call<OrderMutationResponse>('releaseOrder', { requestId: rid('rel'), orderId: b.orderId }, staff)
    expect([ra.number, rb.number]).toEqual(['OGS-00001', 'OGS-00002'])
    expect(ra.status).toBe('new')
    expect((await db.doc('v2_counters/orders').get()).get('next')).toBe(3)
  })

  it('is idempotent: a replay neither consumes a number nor writes a second event', async () => {
    const draft = await create([{ productId: 'p-std', qty: 1 }])
    const requestId = rid('rel')
    const first = await call<OrderMutationResponse>('releaseOrder', { requestId, orderId: draft.orderId }, staff)
    const again = await call<OrderMutationResponse>('releaseOrder', { requestId, orderId: draft.orderId }, staff)
    expect(again.replayed).toBe(true)
    expect(again.number).toBe(first.number)
    expect((await db.doc('v2_counters/orders').get()).get('next')).toBe(2)
  })

  it('re-prices a draft written directly by a client and fills the rest of the order', async () => {
    await db.doc('v2_orders/client-draft').set({
      customerId: 'c1', locationId: 'l1', status: 'draft', source: 'app',
      lines: [{ productId: 'p-cust', qty: 1, unitPriceCents: 1, lineTotalCents: 1, priceSource: 'customer' }],
    })
    const res = await call<OrderMutationResponse>('releaseOrder', { requestId: rid('rel'), orderId: 'client-draft' }, staff)
    expect(res.totals).toEqual({ subtotalCents: 4000, deliveryFeeCents: 3450, totalCents: 7450 })
    const stored = (await db.doc('v2_orders/client-draft').get()).data() as Order
    expect(stored.schedule).toEqual({ date: null, window: null, assignedUid: null, version: 0 })
    expect(stored.exception).toEqual({ active: false, reason: null })
  })

  it('denies drivers', async () => {
    const draft = await create([{ productId: 'p-std', qty: 1 }])
    expect(await statusOf(call('releaseOrder', { requestId: rid('rel'), orderId: draft.orderId }, driver))).toBe('PERMISSION_DENIED')
  })
})
