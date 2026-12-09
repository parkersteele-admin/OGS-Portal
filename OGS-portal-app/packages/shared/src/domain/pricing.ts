/**
 * Order pricing: line price resolution, the single delivery-fee line, and
 * totals. Pure functions; the server (functions-v2) is the only authority that
 * persists their output. Integer cents only.
 *
 * Price resolution per line:
 *   1. override (admin/staff only, reason required)
 *   2. customer price  (v2_customers/{id}/prices/{productId}, if effectiveFrom <= pricing date)
 *   3. standard rate   (v2_products/{id}.standardRateCents)
 *
 * Delivery fee: if the customer has deliveryFee.enabled, exactly ONE line with
 * isDeliveryFee = true is added. totals.totalCents is the sum of all line
 * totals, so the fee is counted once: never added again on top (the legacy
 * double-count bug).
 */
import type { BusinessDate } from '../dates'
import { assertNonNegativeCents, multiplyCents, sumCents, type Cents } from '../money'
import type { AppRole, DeliveryFeeSettings, OrderLine, OrderTotals, PriceSource, ProductKind } from '../types'

export const MAX_ORDER_LINES = 100
export const MAX_LINE_QTY = 1_000_000
export const DELIVERY_FEE_DESCRIPTION = 'Delivery fee'

export type PricingErrorCode =
  | 'no-lines'
  | 'too-many-lines'
  | 'invalid-qty'
  | 'unknown-product'
  | 'inactive-product'
  | 'no-price'
  | 'override-not-allowed'
  | 'override-reason-required'
  | 'invalid-override-price'
  | 'delivery-fee-line-not-allowed'
  | 'delivery-fee-misconfigured'
  | 'multiple-delivery-fee-lines'

export class PricingError extends Error {
  override readonly name = 'PricingError'
  readonly code: PricingErrorCode
  constructor(code: PricingErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export interface PriceOverride {
  unitPriceCents: Cents
  reason: string
}

/** What a caller asks for. Prices are never taken from the client except as an explicit override. */
export interface LineInput {
  productId: string
  qty: number
  override?: PriceOverride | null
}

export interface PricingProduct {
  id: string
  name: string
  qboItemId: string | null
  kind: ProductKind
  standardRateCents: Cents | null
  active: boolean
}

export interface PricingCustomerPrice {
  unitPriceCents: Cents
  effectiveFrom: BusinessDate
}

export interface ResolvedPrice {
  unitPriceCents: Cents
  priceSource: PriceSource
  overrideReason: string | null
}

const OVERRIDE_ROLES: readonly AppRole[] = ['admin', 'staff']

export function resolveLinePrice(args: {
  product: PricingProduct
  customerPrice: PricingCustomerPrice | null
  override: PriceOverride | null
  pricingDate: BusinessDate
  actorRole: AppRole
}): ResolvedPrice {
  const { product, customerPrice, override, pricingDate, actorRole } = args

  if (override) {
    if (!OVERRIDE_ROLES.includes(actorRole)) {
      throw new PricingError('override-not-allowed', 'Only admin or staff can override a price.')
    }
    const reason = typeof override.reason === 'string' ? override.reason.trim() : ''
    if (!reason) {
      throw new PricingError('override-reason-required', `A reason is required to override the price of ${product.name}.`)
    }
    try {
      assertNonNegativeCents(override.unitPriceCents, 'override price')
    } catch {
      throw new PricingError('invalid-override-price', 'Override price must be a non-negative integer number of cents.')
    }
    return { unitPriceCents: override.unitPriceCents, priceSource: 'override', overrideReason: reason }
  }

  if (customerPrice && customerPrice.effectiveFrom <= pricingDate) {
    assertNonNegativeCents(customerPrice.unitPriceCents, 'customer price')
    return { unitPriceCents: customerPrice.unitPriceCents, priceSource: 'customer', overrideReason: null }
  }

  if (product.standardRateCents !== null) {
    assertNonNegativeCents(product.standardRateCents, 'standard rate')
    return { unitPriceCents: product.standardRateCents, priceSource: 'standard', overrideReason: null }
  }

  throw new PricingError('no-price', `${product.name} has no customer price or standard rate.`)
}

/** The delivery-fee line for a customer, or null when the fee is off. */
export function deliveryFeeLine(fee: DeliveryFeeSettings | null | undefined): OrderLine | null {
  if (!fee?.enabled) return null
  if (!Number.isSafeInteger(fee.amountCents) || fee.amountCents <= 0 || !fee.qboItemId) {
    throw new PricingError(
      'delivery-fee-misconfigured',
      'Customer has the delivery fee enabled but no positive amountCents or no qboItemId.',
    )
  }
  return {
    productId: null,
    qboItemId: fee.qboItemId,
    description: DELIVERY_FEE_DESCRIPTION,
    qty: 1,
    unitPriceCents: fee.amountCents,
    priceSource: 'customer',
    overrideReason: null,
    lineTotalCents: fee.amountCents,
    isDeliveryFee: true,
  }
}

/**
 * Builds the full, priced line list for an order: one line per input, plus
 * exactly one delivery-fee line when enabled. Any attempt to add the fee as a
 * regular line is rejected so it can never appear twice.
 */
export function buildOrderLines(args: {
  inputs: readonly LineInput[]
  products: ReadonlyMap<string, PricingProduct>
  customerPrices: ReadonlyMap<string, PricingCustomerPrice>
  deliveryFee: DeliveryFeeSettings | null | undefined
  pricingDate: BusinessDate
  actorRole: AppRole
}): OrderLine[] {
  const { inputs, products, customerPrices, deliveryFee, pricingDate, actorRole } = args
  if (inputs.length === 0) throw new PricingError('no-lines', 'An order needs at least one product line.')
  if (inputs.length > MAX_ORDER_LINES) {
    throw new PricingError('too-many-lines', `An order can have at most ${MAX_ORDER_LINES} lines.`)
  }

  const feeItemId = deliveryFee?.qboItemId ?? null
  const lines: OrderLine[] = inputs.map((input) => {
    if (!Number.isSafeInteger(input.qty) || input.qty <= 0 || input.qty > MAX_LINE_QTY) {
      throw new PricingError('invalid-qty', `Quantity must be a whole number from 1 to ${MAX_LINE_QTY}.`)
    }
    const product = products.get(input.productId)
    if (!product) throw new PricingError('unknown-product', `Unknown product ${input.productId}.`)
    if (!product.active) throw new PricingError('inactive-product', `${product.name} is not active.`)
    if (feeItemId !== null && product.qboItemId === feeItemId) {
      throw new PricingError(
        'delivery-fee-line-not-allowed',
        'The delivery fee is added automatically from the customer settings; do not add it as a line.',
      )
    }
    const price = resolveLinePrice({
      product,
      customerPrice: customerPrices.get(product.id) ?? null,
      override: input.override ?? null,
      pricingDate,
      actorRole,
    })
    return {
      productId: product.id,
      qboItemId: product.qboItemId,
      description: product.name,
      qty: input.qty,
      unitPriceCents: price.unitPriceCents,
      priceSource: price.priceSource,
      overrideReason: price.overrideReason,
      lineTotalCents: multiplyCents(price.unitPriceCents, input.qty),
      isDeliveryFee: false,
    }
  })

  const fee = deliveryFeeLine(deliveryFee)
  if (fee) lines.push(fee)
  return lines
}

/** Totals from priced lines. The fee is one line and is counted exactly once. */
export function computeTotals(lines: readonly OrderLine[]): OrderTotals {
  const feeLines = lines.filter((l) => l.isDeliveryFee)
  if (feeLines.length > 1) {
    throw new PricingError('multiple-delivery-fee-lines', 'An order can have at most one delivery-fee line.')
  }
  for (const line of lines) {
    if (line.lineTotalCents !== multiplyCents(line.unitPriceCents, line.qty)) {
      throw new PricingError('invalid-qty', `Line total for "${line.description}" does not equal qty × unit price.`)
    }
  }
  const subtotalCents = sumCents(lines.filter((l) => !l.isDeliveryFee).map((l) => l.lineTotalCents))
  const deliveryFeeCents = sumCents(feeLines.map((l) => l.lineTotalCents))
  const totalCents = sumCents(lines.map((l) => l.lineTotalCents))
  if (totalCents !== subtotalCents + deliveryFeeCents) {
    throw new Error('Invariant violated: total must equal subtotal + delivery fee')
  }
  return { subtotalCents, deliveryFeeCents, totalCents }
}

/**
 * Recovers line inputs from stored lines (e.g. a draft edited directly by a
 * client). Prices are NOT trusted: only productId, qty and an explicit
 * override (price + reason) carry over. Delivery-fee lines are dropped; the
 * fee is re-derived from the customer.
 */
export function lineInputsFromStoredLines(lines: unknown): LineInput[] {
  if (!Array.isArray(lines)) return []
  const inputs: LineInput[] = []
  for (const raw of lines as unknown[]) {
    if (!raw || typeof raw !== 'object') continue
    const line = raw as Partial<OrderLine>
    if (line.isDeliveryFee === true) continue
    if (typeof line.productId !== 'string') continue
    const input: LineInput = { productId: line.productId, qty: Number(line.qty) }
    if (line.priceSource === 'override') {
      input.override = {
        unitPriceCents: line.unitPriceCents as Cents,
        reason: typeof line.overrideReason === 'string' ? line.overrideReason : '',
      }
    }
    inputs.push(input)
  }
  return inputs
}
