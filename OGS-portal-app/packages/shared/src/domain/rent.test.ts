import { describe, expect, it } from 'vitest'
import { computeRent, RentError, type RentAssetType, type RentMovement } from './rent'

const types = new Map<string, RentAssetType>([
  ['argon', { id: 'argon', name: 'Argon 300', dailyRateCents: 25 }],
  ['cage', { id: 'cage', name: 'Cage', dailyRateCents: 100 }],
  ['dolly', { id: 'dolly', name: 'Dolly', dailyRateCents: 50 }],
])
const mv = (assetTypeId: string, businessDate: string, qty: number): RentMovement => ({ assetTypeId, businessDate, qty })
const line = (r: ReturnType<typeof computeRent>, id: string) => r.lines.find((l) => l.assetTypeId === id)

describe('computeRent', () => {
  it('mid-period delivery: the delivery day counts', () => {
    // 2 cylinders delivered Dec 10; held Dec 10..31 = 22 days × 2 units
    const r = computeRent([mv('argon', '2026-12-10', 2)], types, '2026-12-01', '2026-12-31')
    expect(line(r, 'argon')).toMatchObject({ openingQty: 0, closingQty: 2, unitDays: 44, daysWithUnits: 22, amountCents: 44 * 25 })
    expect(r.totalCents).toBe(1100)
    expect(r.days).toBe(31)
  })

  it('same-day deliver + return: zero days', () => {
    const r = computeRent([mv('argon', '2026-12-10', 1), mv('argon', '2026-12-10', -1)], types, '2026-12-01', '2026-12-31')
    expect(line(r, 'argon')).toMatchObject({ unitDays: 0, amountCents: 0 })
    expect(r.totalCents).toBe(0)
  })

  it('return day does not count; return to zero stops rent', () => {
    // Delivered Dec 5, returned Dec 8 → held Dec 5, 6, 7 = 3 days
    const r = computeRent([mv('cage', '2026-12-05', 1), mv('cage', '2026-12-08', -1)], types, '2026-12-01', '2026-12-31')
    expect(line(r, 'cage')).toMatchObject({ unitDays: 3, daysWithUnits: 3, closingQty: 0, amountCents: 300 })
  })

  it('partial return reduces the count from the return day', () => {
    // 3 delivered Dec 1 (held Dec 1-4: 3/day = 12), 2 returned Dec 5 (Dec 5-10: 1/day = 6)
    const r = computeRent([mv('argon', '2026-12-01', 3), mv('argon', '2026-12-05', -2)], types, '2026-12-01', '2026-12-10')
    expect(line(r, 'argon')?.unitDays).toBe(18)
  })

  it('multiple asset types are priced separately and summed', () => {
    const r = computeRent(
      [mv('argon', '2026-12-01', 4), mv('cage', '2026-12-16', 1), mv('dolly', '2026-12-31', 1)],
      types,
      '2026-12-01',
      '2026-12-31',
    )
    expect(line(r, 'argon')).toMatchObject({ unitDays: 124, amountCents: 3100 })
    expect(line(r, 'cage')).toMatchObject({ unitDays: 16, amountCents: 1600 })
    expect(line(r, 'dolly')).toMatchObject({ unitDays: 1, amountCents: 50 }) // delivered on the last day: 1 day
    expect(r.totalCents).toBe(3100 + 1600 + 50)
    expect(r.lines.map((l) => l.name)).toEqual(['Argon 300', 'Cage', 'Dolly'])
  })

  it('carries the opening balance from movements before the period', () => {
    const r = computeRent([mv('argon', '2026-11-15', 2)], types, '2026-12-01', '2026-12-31')
    expect(line(r, 'argon')).toMatchObject({ openingQty: 2, unitDays: 62 })
  })

  it('ignores movements after the period', () => {
    const r = computeRent([mv('argon', '2026-12-01', 1), mv('argon', '2027-01-05', -1)], types, '2026-12-01', '2026-12-31')
    expect(line(r, 'argon')).toMatchObject({ unitDays: 31, closingQty: 1 })
  })

  describe('month boundaries', () => {
    it('November has 30 days, December 31', () => {
      const held = [mv('cage', '2026-10-01', 1)]
      expect(computeRent(held, types, '2026-11-01', '2026-11-30').lines[0]?.unitDays).toBe(30)
      expect(computeRent(held, types, '2026-12-01', '2026-12-31').lines[0]?.unitDays).toBe(31)
    })

    it('February: 28 days in 2027, 29 in leap year 2028', () => {
      const held = [mv('cage', '2026-01-01', 1)]
      expect(computeRent(held, types, '2027-02-01', '2027-02-28').lines[0]?.unitDays).toBe(28)
      expect(computeRent(held, types, '2028-02-01', '2028-02-29').lines[0]?.unitDays).toBe(29)
    })

    it('a return on the 1st of the next month bills through the last day of this month only', () => {
      const moves = [mv('argon', '2026-11-30', 1), mv('argon', '2026-12-01', -1)]
      expect(computeRent(moves, types, '2026-11-01', '2026-11-30').lines[0]?.unitDays).toBe(1)
      expect(computeRent(moves, types, '2026-12-01', '2026-12-31').lines[0]?.unitDays).toBe(0)
    })

    it('a period spanning a month boundary counts both sides', () => {
      const r = computeRent([mv('argon', '2026-12-30', 1)], types, '2026-12-30', '2027-01-02')
      expect(r.lines[0]?.unitDays).toBe(4)
    })
  })

  it('flags (and does not bill) a negative balance', () => {
    const r = computeRent([mv('cage', '2026-12-05', -1)], types, '2026-12-01', '2026-12-31')
    expect(line(r, 'cage')?.unitDays).toBe(0)
    expect(r.warnings[0]).toMatch(/negative/)
  })

  it('rejects bad input', () => {
    expect(() => computeRent([], types, '2026-12-31', '2026-12-01')).toThrow(RentError)
    expect(() => computeRent([], types, '2026-02-30', '2026-03-01')).toThrow(RentError)
    expect(() => computeRent([mv('unknown', '2026-12-01', 1)], types, '2026-12-01', '2026-12-31')).toThrow(/Unknown asset type/)
    expect(() => computeRent([], types, '2026-01-01', '2027-12-31')).toThrow(/limited/)
  })

  it('stays in integer cents', () => {
    const r = computeRent([mv('argon', '2026-12-01', 7)], types, '2026-12-01', '2026-12-31')
    expect(Number.isSafeInteger(r.totalCents)).toBe(true)
    expect(r.totalCents).toBe(7 * 31 * 25)
  })
})
