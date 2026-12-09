import type { AppUser, AuditEvent, PreviewOrderResponse, SaveResponse } from '@ogs/shared'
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

const productEvents = async (col: string, id: string) =>
  (await db.collection(`${col}/${id}/events`).get()).docs.map((d) => d.data() as AuditEvent)

const product = { qboItemId: 'qbo-new', name: 'Oxygen 250', sku: 'OX250', unit: 'cyl', kind: 'gas', standardRateCents: 3200, assetTypeId: 'cyl-300', active: true }

describe('saveProduct (admin)', () => {
  it('creates a product and records a rate change as product.rate_changed', async () => {
    const res = await call<SaveResponse>('saveProduct', { requestId: rid('prod'), ...product }, admin)
    expect((await db.doc(`v2_products/${res.id}`).get()).data()).toEqual({ ...product, lastSyncedAt: null })
    await call('saveProduct', { requestId: rid('prod'), productId: res.id, ...product, standardRateCents: 3400 }, admin)
    const ev = await productEvents('v2_products', res.id)
    expect(ev.map((e) => e.type).sort()).toEqual(['product.created', 'product.rate_changed'])
    expect(ev.find((e) => e.type === 'product.rate_changed')).toMatchObject({ before: { standardRateCents: 3200 }, after: { standardRateCents: 3400 } })
  })

  it('keeps qboItemId unique so the delivery-fee item can never be ordered as a line', async () => {
    expect(await statusOf(call('saveProduct', { requestId: rid(), ...product, qboItemId: 'qbo-fee' }, admin))).toBe('ALREADY_EXISTS')
  })

  it('rejects an unknown asset type and fractional cents', async () => {
    expect(await statusOf(call('saveProduct', { requestId: rid(), ...product, assetTypeId: 'nope' }, admin))).toBe('NOT_FOUND')
    expect(await statusOf(call('saveProduct', { requestId: rid(), ...product, standardRateCents: 32.5 }, admin))).toBe('INVALID_ARGUMENT')
  })

  it('is admin only', async () => {
    expect(await statusOf(call('saveProduct', { requestId: rid(), ...product }, staff))).toBe('PERMISSION_DENIED')
    expect(await statusOf(call('saveProduct', { requestId: rid(), ...product }, driver))).toBe('PERMISSION_DENIED')
  })
})

describe('saveAssetType (admin)', () => {
  it('creates and re-rates an asset type with events', async () => {
    const at = { name: 'Dolly', dailyRateCents: 50, rentProductId: null, owner: 'ogs', active: true }
    const res = await call<SaveResponse>('saveAssetType', { requestId: rid('at'), ...at }, admin)
    await call('saveAssetType', { requestId: rid('at'), assetTypeId: res.id, ...at, dailyRateCents: 75 }, admin)
    expect((await db.doc(`v2_assetTypes/${res.id}`).get()).get('dailyRateCents')).toBe(75)
    expect((await productEvents('v2_assetTypes', res.id)).map((e) => e.type).sort()).toEqual(['asset_type.created', 'asset_type.rate_changed'])
  })

  it('rejects an owner other than linde or ogs, and staff', async () => {
    const at = { name: 'Dolly', dailyRateCents: 50, owner: 'airgas' }
    expect(await statusOf(call('saveAssetType', { requestId: rid(), ...at }, admin))).toBe('INVALID_ARGUMENT')
    expect(await statusOf(call('saveAssetType', { requestId: rid(), ...at, owner: 'ogs' }, staff))).toBe('PERMISSION_DENIED')
  })
})

describe('previewOrder', () => {
  it('returns exactly what createOrder stores, with one fee line, and writes nothing', async () => {
    const body = { customerId: 'c1', locationId: 'l1', requestedDate: '2026-12-15', lines: [{ productId: 'p-std', qty: 2 }, { productId: 'p-cust', qty: 1 }] }
    const preview = await call<PreviewOrderResponse>('previewOrder', body, staff)
    expect(preview.lines.filter((l) => l.isDeliveryFee)).toHaveLength(1)
    expect(preview.totals).toEqual({ subtotalCents: 14000, deliveryFeeCents: 3450, totalCents: 17450 })
    expect((await db.collection('v2_orders').get()).size).toBe(0)

    const created = await call<PreviewOrderResponse>('createOrder', { requestId: rid('c'), ...body }, staff)
    expect(created.lines).toEqual(preview.lines)
    expect(created.totals).toEqual(preview.totals)
  })

  it('denies drivers', async () => {
    expect(await statusOf(call('previewOrder', { customerId: 'c1', locationId: 'l1', lines: [{ productId: 'p-std', qty: 1 }] }, driver))).toBe('PERMISSION_DENIED')
  })
})

describe('listAppUsers', () => {
  it('lists users with an appRole for office roles only', async () => {
    const { users } = await call<{ users: AppUser[] }>('listAppUsers', {}, staff)
    const uids = users.map((u) => u.uid)
    expect(uids).toEqual(expect.arrayContaining(['it-admin', 'it-staff', 'it-driver']))
    expect(users.find((u) => u.uid === 'it-staff')?.role).toBe('staff')
    expect(await statusOf(call('listAppUsers', {}, driver))).toBe('PERMISSION_DENIED')
  })
})
