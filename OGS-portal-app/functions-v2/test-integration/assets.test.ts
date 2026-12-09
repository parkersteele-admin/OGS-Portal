import type { CalculateRentResponse, RebuildAssetBalancesResponse, RecordAssetMovementResponse } from '@ogs/shared'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { call, clearFirestore, db, eventually, rid, seedCatalog, statusOf, tokenFor } from './harness'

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

const movement = (over: Record<string, unknown> = {}) => ({
  requestId: rid('mv'),
  customerId: 'c1',
  locationId: 'l1',
  assetTypeId: 'cyl-300',
  qty: 5,
  businessDate: '2026-11-01',
  reason: 'opening_balance',
  note: null,
  ...over,
})

const balanceQty = (id = 'c1_l1_cyl-300') =>
  eventually(async () => {
    const snap = await db.doc(`v2_assetBalances/${id}`).get()
    return snap.exists ? (snap.get('qty') as number) : undefined
  })

const waitForBalance = (expected: number, id = 'c1_l1_cyl-300') =>
  eventually(async () => {
    const snap = await db.doc(`v2_assetBalances/${id}`).get()
    return snap.exists && snap.get('qty') === expected ? expected : undefined
  })

describe('recordAssetMovement', () => {
  it('admin records an opening balance; the trigger maintains v2_assetBalances', async () => {
    const res = await call<RecordAssetMovementResponse>('recordAssetMovement', movement(), admin)
    expect(res.replayed).toBe(false)
    expect(await balanceQty()).toBe(5)

    await call('recordAssetMovement', movement({ reason: 'adjustment', qty: -2, note: 'Counted on site', businessDate: '2026-11-10' }), admin)
    expect(await waitForBalance(3)).toBe(3)
  })

  it('is idempotent on requestId', async () => {
    const m = movement()
    await call('recordAssetMovement', m, admin)
    const again = await call<RecordAssetMovementResponse>('recordAssetMovement', m, admin)
    expect(again.replayed).toBe(true)
    expect((await db.collection('v2_assetMovements').get()).size).toBe(1)
  })

  it('validates reason, sign, notes and the resulting balance', async () => {
    expect(await statusOf(call('recordAssetMovement', movement({ reason: 'delivery' }), admin))).toBe('INVALID_ARGUMENT')
    expect(await statusOf(call('recordAssetMovement', movement({ qty: -1 }), admin))).toBe('INVALID_ARGUMENT')
    expect(await statusOf(call('recordAssetMovement', movement({ qty: 0 }), admin))).toBe('INVALID_ARGUMENT')
    expect(await statusOf(call('recordAssetMovement', movement({ qty: 1.5 }), admin))).toBe('INVALID_ARGUMENT')
    expect(await statusOf(call('recordAssetMovement', movement({ reason: 'adjustment', qty: 1 }), admin))).toBe('INVALID_ARGUMENT')
    expect(
      await statusOf(call('recordAssetMovement', movement({ reason: 'adjustment', qty: -1, note: 'x' }), admin)),
    ).toBe('FAILED_PRECONDITION')
    expect(await statusOf(call('recordAssetMovement', movement({ assetTypeId: 'nope' }), admin))).toBe('NOT_FOUND')
  })

  it('is admin only', async () => {
    expect(await statusOf(call('recordAssetMovement', movement(), staff))).toBe('PERMISSION_DENIED')
    expect(await statusOf(call('recordAssetMovement', movement(), driver))).toBe('PERMISSION_DENIED')
  })
})

describe('rebuildAssetBalances', () => {
  it('recomputes balances from the ledger and deletes stale ones', async () => {
    await call('recordAssetMovement', movement({ qty: 4 }), admin)
    await waitForBalance(4)
    // Corrupt one balance and plant a stale one for the same customer.
    await db.doc('v2_assetBalances/c1_l1_cyl-300').set({ qty: 999 })
    await db.doc('v2_assetBalances/c1_l1_cage').set({ qty: 7 })
    await db.doc('v2_assetBalances/c2_l1_cage').set({ qty: 1 }) // other customer: out of scope

    const res = await call<RebuildAssetBalancesResponse>('rebuildAssetBalances', { customerId: 'c1' }, admin)
    expect(res).toEqual({ movementsRead: 1, balancesWritten: 1, balancesDeleted: 1 })
    expect((await db.doc('v2_assetBalances/c1_l1_cyl-300').get()).get('qty')).toBe(4)
    expect((await db.doc('v2_assetBalances/c1_l1_cage').get()).exists).toBe(false)
    expect((await db.doc('v2_assetBalances/c2_l1_cage').get()).exists).toBe(true)
  })

  it('is admin only', async () => {
    expect(await statusOf(call('rebuildAssetBalances', {}, staff))).toBe('PERMISSION_DENIED')
  })
})

describe('calculateRent', () => {
  it('charges end-of-day balances: delivery day counts, return day does not', async () => {
    // Write ledger entries directly (delivery/return come from delivery completion, not a callable yet).
    const add = (id: string, qty: number, businessDate: string, reason: string, assetTypeId = 'cyl-300') =>
      db.doc(`v2_assetMovements/${id}`).set({
        customerId: 'c1', locationId: 'l1', assetTypeId, qty, businessDate, reason, orderId: null, recordedBy: 'it', note: null,
      })
    await add('m1', 2, '2026-11-10', 'delivery') // Nov 10–30: 21 days × 2
    await add('m2', -1, '2026-11-20', 'return') // Nov 20–30: 11 days × −1
    await add('m3', 1, '2026-11-25', 'delivery', 'cage') // Nov 25–30: 6 days
    await add('m4', 5, '2026-12-02', 'delivery') // after the period: ignored

    const res = await call<CalculateRentResponse>(
      'calculateRent',
      { customerId: 'c1', periodStart: '2026-11-01', periodEnd: '2026-11-30' },
      staff,
    )
    const cyl = res.lines.find((l) => l.assetTypeId === 'cyl-300')
    const cage = res.lines.find((l) => l.assetTypeId === 'cage')
    expect(cyl).toMatchObject({ unitDays: 31, amountCents: 31 * 25 })
    expect(cage).toMatchObject({ unitDays: 6, amountCents: 600 })
    expect(res.totalCents).toBe(775 + 600)
  })

  it('denies drivers and rejects a reversed period', async () => {
    const req = { customerId: 'c1', periodStart: '2026-11-01', periodEnd: '2026-11-30' }
    expect(await statusOf(call('calculateRent', req, driver))).toBe('PERMISSION_DENIED')
    expect(await statusOf(call('calculateRent', { ...req, periodEnd: '2026-10-01' }, staff))).toBe('INVALID_ARGUMENT')
  })
})
