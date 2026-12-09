import { describe, expect, it } from 'vitest'
import type { OrderLine } from '../types'
import {
  applyDeliveredQuantities,
  balancesFromMovements,
  confirmationAction,
  deliveryMovements,
  exceptionForOutcome,
  NO_RESPONSE_AFTER_MS,
  REMIND_AFTER_MS,
  reviewDiff,
  validateDeliveryInput,
  validateScheduleInput,
} from './delivery'

const line = (description: string, qty: number, extra: Partial<OrderLine> = {}): OrderLine => ({
  productId: description,
  qboItemId: null,
  description,
  qty,
  unitPriceCents: 1000,
  priceSource: 'standard',
  overrideReason: null,
  lineTotalCents: 1000 * qty,
  isDeliveryFee: false,
  ...extra,
})
const fee: OrderLine = { ...line('Delivery fee', 1), productId: null, isDeliveryFee: true, lineTotalCents: 1000 }
const LINES = [line('Argon', 2), line('CO2', 3), fee]
const TODAY = '2026-12-09'

describe('validateScheduleInput', () => {
  it('accepts today or later, a known window and an assignee', () => {
    expect(validateScheduleInput({ date: TODAY, window: 'morning', assignee: 'u1' }, TODAY)).toEqual({
      ok: true,
      value: { date: TODAY, window: 'morning', assignee: 'u1' },
    })
  })
  it('rejects a past date, an unknown window and a missing assignee', () => {
    const r = validateScheduleInput({ date: '2026-12-08', window: 'AM', assignee: '' }, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['assignee', 'date', 'window'])
  })
})

describe('confirmationAction', () => {
  const t0 = 1_000_000_000_000
  it('does nothing before 24h', () => {
    expect(confirmationAction({ requestedAtMs: t0, nowMs: t0 + REMIND_AFTER_MS - 1, reminded: false })).toBe('none')
  })
  it('reminds once after 24h', () => {
    expect(confirmationAction({ requestedAtMs: t0, nowMs: t0 + REMIND_AFTER_MS, reminded: false })).toBe('remind')
    expect(confirmationAction({ requestedAtMs: t0, nowMs: t0 + REMIND_AFTER_MS + 1, reminded: true })).toBe('none')
  })
  it('flags no_response after 48h, reminded or not', () => {
    expect(confirmationAction({ requestedAtMs: t0, nowMs: t0 + NO_RESPONSE_AFTER_MS, reminded: true })).toBe('no_response')
    expect(confirmationAction({ requestedAtMs: t0, nowMs: t0 + NO_RESPONSE_AFTER_MS, reminded: false })).toBe('no_response')
  })
  it('does nothing without a send time', () => {
    expect(confirmationAction({ requestedAtMs: null, nowMs: t0, reminded: false })).toBe('none')
  })
})

describe('validateDeliveryInput', () => {
  const ok = { outcome: 'delivered', lines: [{ index: 0, deliveredQty: 2 }, { index: 1, deliveredQty: 3 }], assets: [] }

  it('defaults the date to today and drops zero asset rows', () => {
    const r = validateDeliveryInput({ ...ok, assets: [{ assetTypeId: 'cyl', delivered: 0, returned: 0 }, { assetTypeId: 'cage', delivered: 1, returned: 2 }] }, LINES, TODAY)
    expect(r).toEqual({
      ok: true,
      value: { outcome: 'delivered', deliveredOn: TODAY, lines: ok.lines, assets: [{ assetTypeId: 'cage', delivered: 1, returned: 2 }], notes: null },
    })
  })

  it('requires a quantity for every non-fee line, and never one for the fee line', () => {
    const missing = validateDeliveryInput({ ...ok, lines: [{ index: 0, deliveredQty: 2 }] }, LINES, TODAY)
    expect(missing.ok === false && missing.errors['lines.1']).toBeTruthy()
    const feeLine = validateDeliveryInput({ ...ok, lines: [...ok.lines, { index: 2, deliveredQty: 1 }] }, LINES, TODAY)
    expect(feeLine.ok).toBe(false)
  })

  it('rejects negative, fractional and duplicate counts', () => {
    expect(validateDeliveryInput({ ...ok, lines: [{ index: 0, deliveredQty: -1 }, { index: 1, deliveredQty: 1 }] }, LINES, TODAY).ok).toBe(false)
    expect(validateDeliveryInput({ ...ok, lines: [{ index: 0, deliveredQty: 1.5 }, { index: 1, deliveredQty: 1 }] }, LINES, TODAY).ok).toBe(false)
    expect(validateDeliveryInput({ ...ok, assets: [{ assetTypeId: 'a', delivered: 1, returned: 0 }, { assetTypeId: 'a', delivered: 1, returned: 0 }] }, LINES, TODAY).ok).toBe(false)
  })

  it('requires notes for partial, unable and follow-up', () => {
    for (const outcome of ['partial', 'unable', 'follow_up']) {
      const zero = { ...ok, outcome, lines: [{ index: 0, deliveredQty: 0 }, { index: 1, deliveredQty: 0 }] }
      const r = validateDeliveryInput(zero, LINES, TODAY)
      expect(r.ok === false && r.errors.notes).toBe('Say what happened.')
      expect(validateDeliveryInput({ ...zero, notes: 'Gate locked' }, LINES, TODAY).ok).toBe(true)
    }
  })

  it('unable to deliver: nothing delivered or dropped off, but pick-ups are allowed', () => {
    const base = { outcome: 'unable', notes: 'Closed', lines: [{ index: 0, deliveredQty: 0 }, { index: 1, deliveredQty: 0 }] }
    expect(validateDeliveryInput({ ...base, assets: [{ assetTypeId: 'cyl', delivered: 0, returned: 3 }] }, LINES, TODAY).ok).toBe(true)
    expect(validateDeliveryInput({ ...base, assets: [{ assetTypeId: 'cyl', delivered: 1, returned: 0 }] }, LINES, TODAY).ok).toBe(false)
    expect(validateDeliveryInput({ ...base, lines: [{ index: 0, deliveredQty: 1 }, { index: 1, deliveredQty: 0 }] }, LINES, TODAY).ok).toBe(false)
  })

  it('"delivered" with nothing delivered is rejected', () => {
    const r = validateDeliveryInput({ ...ok, lines: [{ index: 0, deliveredQty: 0 }, { index: 1, deliveredQty: 0 }] }, LINES, TODAY)
    expect(r.ok === false && r.errors.outcome).toBeTruthy()
  })

  it('rejects future dates and back-dating beyond 31 days', () => {
    expect(validateDeliveryInput({ ...ok, deliveredOn: '2026-12-10' }, LINES, TODAY).ok).toBe(false)
    expect(validateDeliveryInput({ ...ok, deliveredOn: '2026-11-08' }, LINES, TODAY).ok).toBe(true)
    expect(validateDeliveryInput({ ...ok, deliveredOn: '2026-11-07' }, LINES, TODAY).ok).toBe(false)
  })
})

describe('exceptionForOutcome', () => {
  it('only a full delivery clears the exception', () => {
    expect(exceptionForOutcome('delivered', 'fine')).toEqual({ active: false, reason: null })
    expect(exceptionForOutcome('partial', 'Short 1')).toEqual({ active: true, reason: 'Partial: Short 1' })
    expect(exceptionForOutcome('unable', null)).toEqual({ active: true, reason: 'Unable to deliver' })
  })
})

describe('applyDeliveredQuantities', () => {
  it('sets deliveredQty and leaves qty, price, totals and the fee line alone', () => {
    const out = applyDeliveredQuantities(LINES, [{ index: 0, deliveredQty: 1 }, { index: 1, deliveredQty: 3 }])
    expect(out.map((l) => [l.qty, l.deliveredQty ?? null, l.lineTotalCents])).toEqual([
      [2, 1, 2000],
      [3, 3, 3000],
      [1, null, 1000],
    ])
  })
})

describe('deliveryMovements', () => {
  it('drop-offs are +qty deliveries, pick-ups are −qty returns, with deterministic ids', () => {
    const out = deliveryMovements({
      orderId: 'o1',
      customerId: 'c1',
      locationId: 'l1',
      businessDate: TODAY,
      recordedBy: 'u1',
      moves: [
        { assetTypeId: 'cyl', delivered: 3, returned: 2 },
        { assetTypeId: 'cage', delivered: 0, returned: 1 },
      ],
    })
    expect(out.map((m) => [m.id, m.movement.qty, m.movement.reason])).toEqual([
      ['o1_cyl_delivery', 3, 'delivery'],
      ['o1_cyl_return', -2, 'return'],
      ['o1_cage_return', -1, 'return'],
    ])
    expect(out[0]?.movement).toMatchObject({ customerId: 'c1', locationId: 'l1', businessDate: TODAY, orderId: 'o1', recordedBy: 'u1' })
  })
})

describe('reviewDiff', () => {
  const base = {
    orderId: 'o1',
    customerId: 'c1',
    locationId: 'l1',
    businessDate: '2026-12-08',
    recordedBy: 'u2',
    requestId: 'req12345',
    reason: 'Driver miscounted',
    lines: applyDeliveredQuantities(LINES, [{ index: 0, deliveredQty: 2 }, { index: 1, deliveredQty: 3 }]),
    assetMoves: [{ assetTypeId: 'cyl', delivered: 3, returned: 2 }],
  }

  it('records nothing when the corrections match what is stored', () => {
    const d = reviewDiff({ ...base, lineCorrections: [{ index: 0, deliveredQty: 2 }], assetCorrections: [{ assetTypeId: 'cyl', delivered: 3, returned: 2 }] })
    expect(d.changedLines).toEqual([])
    expect(d.changedAssets).toEqual([])
    expect(d.adjustments).toEqual([])
  })

  it('keeps the original value for the event and changes only deliveredQty', () => {
    const d = reviewDiff({ ...base, lineCorrections: [{ index: 1, deliveredQty: 1 }], assetCorrections: [] })
    expect(d.changedLines).toEqual([{ index: 1, description: 'CO2', before: 3, after: 1 }])
    expect(d.lines[1]).toMatchObject({ qty: 3, deliveredQty: 1, lineTotalCents: 3000 })
  })

  it('appends one adjustment with the net custody change, dated on the delivery date', () => {
    // delivered 3→4 (+1), returned 2→4 (+2): net −1
    const d = reviewDiff({ ...base, lineCorrections: [], assetCorrections: [{ assetTypeId: 'cyl', delivered: 4, returned: 4 }] })
    expect(d.changedAssets).toEqual([
      { assetTypeId: 'cyl', before: { assetTypeId: 'cyl', delivered: 3, returned: 2 }, after: { assetTypeId: 'cyl', delivered: 4, returned: 4 } },
    ])
    expect(d.adjustments).toHaveLength(1)
    expect(d.adjustments[0]).toMatchObject({
      id: 'o1_cyl_adj_req12345',
      movement: { qty: -1, reason: 'adjustment', businessDate: '2026-12-08', orderId: 'o1', recordedBy: 'u2', note: 'Review correction: Driver miscounted' },
    })
  })

  it('a count change with no net custody change updates counts but writes no movement', () => {
    const d = reviewDiff({ ...base, lineCorrections: [], assetCorrections: [{ assetTypeId: 'cyl', delivered: 4, returned: 3 }] })
    expect(d.changedAssets).toHaveLength(1)
    expect(d.adjustments).toEqual([])
  })

  it('adds a new asset type and drops a type corrected to zero', () => {
    const d = reviewDiff({
      ...base,
      lineCorrections: [],
      assetCorrections: [
        { assetTypeId: 'cyl', delivered: 0, returned: 0 },
        { assetTypeId: 'cage', delivered: 1, returned: 0 },
      ],
    })
    expect(d.assetMoves).toEqual([{ assetTypeId: 'cage', delivered: 1, returned: 0 }])
    expect(d.adjustments.map((a) => [a.movement.assetTypeId, a.movement.qty])).toEqual([
      ['cyl', -1],
      ['cage', 1],
    ])
  })
})

describe('balancesFromMovements', () => {
  it('sums per location and asset type and drops zero balances', () => {
    expect(
      balancesFromMovements([
        { locationId: 'l1', assetTypeId: 'cyl', qty: 5 },
        { locationId: 'l1', assetTypeId: 'cyl', qty: -2 },
        { locationId: 'l2', assetTypeId: 'cyl', qty: 1 },
        { locationId: 'l1', assetTypeId: 'cage', qty: 1 },
        { locationId: 'l1', assetTypeId: 'cage', qty: -1 },
      ]),
    ).toEqual([
      { locationId: 'l1', assetTypeId: 'cyl', qty: 3 },
      { locationId: 'l2', assetTypeId: 'cyl', qty: 1 },
    ])
  })
})
