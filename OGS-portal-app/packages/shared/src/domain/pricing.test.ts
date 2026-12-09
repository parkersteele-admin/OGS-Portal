import { describe, expect, it } from 'vitest'
import {
  buildOrderLines,
  computeTotals,
  deliveryFeeLine,
  lineInputsFromStoredLines,
  PricingError,
  resolveLinePrice,
  type PricingCustomerPrice,
  type PricingProduct,
} from './pricing'
import type { DeliveryFeeSettings, OrderLine } from '../types'

const argon: PricingProduct = { id: 'argon', name: 'Argon 300', qboItemId: 'Q-ARGON', kind: 'gas', standardRateCents: 4500, active: true }
const cage: PricingProduct = { id: 'cage', name: 'Cage', qboItemId: 'Q-CAGE', kind: 'hardgoods', standardRateCents: 1999, active: true }
const noRate: PricingProduct = { id: 'norate', name: 'Special', qboItemId: 'Q-SPEC', kind: 'hardgoods', standardRateCents: null, active: true }
const retired: PricingProduct = { id: 'old', name: 'Retired', qboItemId: 'Q-OLD', kind: 'gas', standardRateCents: 100, active: false }
const feeProduct: PricingProduct = { id: 'fee', name: 'Delivery Fee', qboItemId: 'Q-DELIVERY', kind: 'fee', standardRateCents: 3450, active: true }

const products = new Map([argon, cage, noRate, retired, feeProduct].map((p) => [p.id, p]))
const fee: DeliveryFeeSettings = { enabled: true, amountCents: 3450, qboItemId: 'Q-DELIVERY' }
const noFee: DeliveryFeeSettings = { enabled: false, amountCents: 3450, qboItemId: 'Q-DELIVERY' }
const DATE = '2026-12-08'

function errorCode(fn: () => unknown): string | null {
  try {
    fn()
    return null
  } catch (e) {
    return e instanceof PricingError ? e.code : `non-pricing:${String(e)}`
  }
}

describe('resolveLinePrice', () => {
  const customerPrice: PricingCustomerPrice = { unitPriceCents: 3900, effectiveFrom: '2026-12-01' }

  it('uses the standard rate when there is no customer price', () => {
    expect(resolveLinePrice({ product: argon, customerPrice: null, override: null, pricingDate: DATE, actorRole: 'staff' }))
      .toEqual({ unitPriceCents: 4500, priceSource: 'standard', overrideReason: null })
  })

  it('prefers an effective customer price over the standard rate', () => {
    expect(resolveLinePrice({ product: argon, customerPrice, override: null, pricingDate: DATE, actorRole: 'staff' }))
      .toEqual({ unitPriceCents: 3900, priceSource: 'customer', overrideReason: null })
  })

  it('ignores a customer price that is not effective yet', () => {
    const future = { unitPriceCents: 3900, effectiveFrom: '2026-12-09' }
    expect(resolveLinePrice({ product: argon, customerPrice: future, override: null, pricingDate: DATE, actorRole: 'staff' }).priceSource)
      .toBe('standard')
  })

  it('applies a customer price on its effectiveFrom date', () => {
    const today = { unitPriceCents: 3900, effectiveFrom: DATE }
    expect(resolveLinePrice({ product: argon, customerPrice: today, override: null, pricingDate: DATE, actorRole: 'staff' }).priceSource)
      .toBe('customer')
  })

  it('an override beats both, and keeps the trimmed reason', () => {
    expect(
      resolveLinePrice({ product: argon, customerPrice, override: { unitPriceCents: 3000, reason: '  price match  ' }, pricingDate: DATE, actorRole: 'admin' }),
    ).toEqual({ unitPriceCents: 3000, priceSource: 'override', overrideReason: 'price match' })
  })

  it('an override requires a reason', () => {
    expect(errorCode(() => resolveLinePrice({ product: argon, customerPrice, override: { unitPriceCents: 3000, reason: '  ' }, pricingDate: DATE, actorRole: 'staff' })))
      .toBe('override-reason-required')
  })

  it('drivers cannot override', () => {
    expect(errorCode(() => resolveLinePrice({ product: argon, customerPrice, override: { unitPriceCents: 3000, reason: 'x' }, pricingDate: DATE, actorRole: 'driver' })))
      .toBe('override-not-allowed')
  })

  it('rejects fractional or negative override prices', () => {
    for (const unitPriceCents of [29.99, -1]) {
      expect(errorCode(() => resolveLinePrice({ product: argon, customerPrice: null, override: { unitPriceCents, reason: 'x' }, pricingDate: DATE, actorRole: 'admin' })))
        .toBe('invalid-override-price')
    }
  })

  it('fails when no price can be found', () => {
    expect(errorCode(() => resolveLinePrice({ product: noRate, customerPrice: null, override: null, pricingDate: DATE, actorRole: 'staff' })))
      .toBe('no-price')
  })
})

describe('buildOrderLines', () => {
  const base = { products, customerPrices: new Map<string, PricingCustomerPrice>(), pricingDate: DATE, actorRole: 'staff' as const }

  it('prices each line as qty × unit price in integer cents', () => {
    const lines = buildOrderLines({ ...base, deliveryFee: noFee, inputs: [{ productId: 'argon', qty: 3 }, { productId: 'cage', qty: 2 }] })
    expect(lines.map((l) => [l.productId, l.unitPriceCents, l.lineTotalCents])).toEqual([
      ['argon', 4500, 13500],
      ['cage', 1999, 3998],
    ])
  })

  it('adds exactly one delivery-fee line when enabled', () => {
    const lines = buildOrderLines({ ...base, deliveryFee: fee, inputs: [{ productId: 'argon', qty: 1 }, { productId: 'cage', qty: 1 }] })
    const feeLines = lines.filter((l) => l.isDeliveryFee)
    expect(feeLines).toHaveLength(1)
    expect(feeLines[0]).toMatchObject({ qboItemId: 'Q-DELIVERY', qty: 1, unitPriceCents: 3450, lineTotalCents: 3450, productId: null })
  })

  it('adds no fee line when disabled', () => {
    const lines = buildOrderLines({ ...base, deliveryFee: noFee, inputs: [{ productId: 'argon', qty: 1 }] })
    expect(lines.some((l) => l.isDeliveryFee)).toBe(false)
  })

  it('rejects the delivery-fee item as a regular line (it can never appear twice)', () => {
    expect(errorCode(() => buildOrderLines({ ...base, deliveryFee: fee, inputs: [{ productId: 'fee', qty: 1 }] })))
      .toBe('delivery-fee-line-not-allowed')
  })

  it('rejects a misconfigured fee', () => {
    for (const bad of [
      { enabled: true, amountCents: 0, qboItemId: 'Q' },
      { enabled: true, amountCents: 34.5, qboItemId: 'Q' },
      { enabled: true, amountCents: 3450, qboItemId: null },
    ]) {
      expect(errorCode(() => buildOrderLines({ ...base, deliveryFee: bad, inputs: [{ productId: 'argon', qty: 1 }] })))
        .toBe('delivery-fee-misconfigured')
    }
  })

  it('validates inputs', () => {
    expect(errorCode(() => buildOrderLines({ ...base, deliveryFee: noFee, inputs: [] }))).toBe('no-lines')
    expect(errorCode(() => buildOrderLines({ ...base, deliveryFee: noFee, inputs: [{ productId: 'argon', qty: 0 }] }))).toBe('invalid-qty')
    expect(errorCode(() => buildOrderLines({ ...base, deliveryFee: noFee, inputs: [{ productId: 'argon', qty: 1.5 }] }))).toBe('invalid-qty')
    expect(errorCode(() => buildOrderLines({ ...base, deliveryFee: noFee, inputs: [{ productId: 'nope', qty: 1 }] }))).toBe('unknown-product')
    expect(errorCode(() => buildOrderLines({ ...base, deliveryFee: noFee, inputs: [{ productId: 'old', qty: 1 }] }))).toBe('inactive-product')
    const many = Array.from({ length: 101 }, () => ({ productId: 'argon', qty: 1 }))
    expect(errorCode(() => buildOrderLines({ ...base, deliveryFee: noFee, inputs: many }))).toBe('too-many-lines')
  })
})

describe('computeTotals', () => {
  it('total = subtotal + fee = sum of all line totals', () => {
    const lines = buildOrderLines({
      products,
      customerPrices: new Map(),
      pricingDate: DATE,
      actorRole: 'staff',
      deliveryFee: fee,
      inputs: [{ productId: 'argon', qty: 3 }, { productId: 'cage', qty: 1 }],
    })
    const totals = computeTotals(lines)
    expect(totals).toEqual({ subtotalCents: 13500 + 1999, deliveryFeeCents: 3450, totalCents: 13500 + 1999 + 3450 })
    expect(totals.totalCents).toBe(lines.reduce((n, l) => n + l.lineTotalCents, 0))
  })

  it('REGRESSION (legacy double-count): the fee is counted once, never added on top of a total that already includes it', () => {
    // Legacy QB #1008/#1009 stored 215.87 while their lines summed to 181.37: the
    // 34.50 fee had been added again on top of a total that already contained it.
    const lines: OrderLine[] = [
      { productId: 'argon', qboItemId: 'Q-ARGON', description: 'Argon', qty: 1, unitPriceCents: 14687, priceSource: 'standard', overrideReason: null, lineTotalCents: 14687, isDeliveryFee: false },
      deliveryFeeLine(fee) as OrderLine,
    ]
    const totals = computeTotals(lines)
    expect(totals.totalCents).toBe(18137) // $181.37, not $215.87
    expect(totals.totalCents).not.toBe(18137 + 3450)
    expect(totals.subtotalCents + totals.deliveryFeeCents).toBe(totals.totalCents)
  })

  it('rejects two fee lines', () => {
    const feeL = deliveryFeeLine(fee) as OrderLine
    expect(errorCode(() => computeTotals([feeL, feeL]))).toBe('multiple-delivery-fee-lines')
  })

  it('rejects a tampered line total', () => {
    const line: OrderLine = { productId: 'argon', qboItemId: null, description: 'Argon', qty: 2, unitPriceCents: 4500, priceSource: 'standard', overrideReason: null, lineTotalCents: 1, isDeliveryFee: false }
    expect(errorCode(() => computeTotals([line]))).toBe('invalid-qty')
  })

  it('handles an order with no fee', () => {
    const line: OrderLine = { productId: 'cage', qboItemId: null, description: 'Cage', qty: 1, unitPriceCents: 1999, priceSource: 'standard', overrideReason: null, lineTotalCents: 1999, isDeliveryFee: false }
    expect(computeTotals([line])).toEqual({ subtotalCents: 1999, deliveryFeeCents: 0, totalCents: 1999 })
  })
})

describe('lineInputsFromStoredLines (client-edited drafts)', () => {
  it('keeps product, qty and explicit overrides; drops fee lines and untrusted prices', () => {
    const stored = [
      { productId: 'argon', qty: 2, unitPriceCents: 1, priceSource: 'customer', lineTotalCents: 2, isDeliveryFee: false },
      { productId: 'cage', qty: 1, unitPriceCents: 1500, priceSource: 'override', overrideReason: 'damaged', isDeliveryFee: false },
      { productId: null, qty: 1, unitPriceCents: 3450, isDeliveryFee: true },
    ]
    expect(lineInputsFromStoredLines(stored)).toEqual([
      { productId: 'argon', qty: 2 },
      { productId: 'cage', qty: 1, override: { unitPriceCents: 1500, reason: 'damaged' } },
    ])
  })

  it('re-pricing a client draft re-derives exactly one fee line', () => {
    const stored = [
      { productId: 'argon', qty: 1, isDeliveryFee: false },
      { productId: null, qty: 1, unitPriceCents: 3450, isDeliveryFee: true },
      { productId: null, qty: 1, unitPriceCents: 3450, isDeliveryFee: true },
    ]
    const lines = buildOrderLines({
      products,
      customerPrices: new Map(),
      pricingDate: DATE,
      actorRole: 'staff',
      deliveryFee: fee,
      inputs: lineInputsFromStoredLines(stored),
    })
    expect(lines.filter((l) => l.isDeliveryFee)).toHaveLength(1)
    expect(computeTotals(lines).totalCents).toBe(4500 + 3450)
  })

  it('returns [] for non-arrays', () => {
    expect(lineInputsFromStoredLines(null)).toEqual([])
  })
})
