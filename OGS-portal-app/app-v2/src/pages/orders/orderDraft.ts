/** Order form line state and per-line validation (no prices: the server prices every line). */
import type { FulfilledBy, LineInput } from '@ogs/shared'
import { parseMoney } from '../../lib/money'

export type LineDraft = {
  key: string
  productId: string
  qty: string
  overrideOn: boolean
  overridePrice: string
  overrideReason: string
}

export type OrderFormInitial = {
  orderId: string | null
  customerId: string
  locationId: string
  requestedDate: string
  fulfilledBy: FulfilledBy
  lines: LineDraft[]
}

let lineSeq = 0
export const newLine = (): LineDraft => ({
  key: `line-${++lineSeq}`,
  productId: '',
  qty: '1',
  overrideOn: false,
  overridePrice: '',
  overrideReason: '',
})

export type LineCheck = { input: LineInput | null; errors: Partial<Record<'productId' | 'qty' | 'overridePrice' | 'overrideReason', string>> }

export function checkLine(l: LineDraft): LineCheck {
  const errors: LineCheck['errors'] = {}
  if (!l.productId) errors.productId = 'Choose a product.'
  const qty = /^\d{1,7}$/.test(l.qty.trim()) ? Number(l.qty.trim()) : NaN
  if (!Number.isSafeInteger(qty) || qty < 1) errors.qty = 'Whole number, 1 or more.'
  let override: LineInput['override'] = null
  if (l.overrideOn) {
    const price = parseMoney(l.overridePrice)
    if (price.error || price.cents === null) errors.overridePrice = price.error ?? 'Enter the override price.'
    if (!l.overrideReason.trim()) errors.overrideReason = 'A reason is required to override a price.'
    if (price.cents !== null && l.overrideReason.trim()) override = { unitPriceCents: price.cents, reason: l.overrideReason.trim() }
  }
  if (Object.keys(errors).length) return { input: null, errors }
  return { input: { productId: l.productId, qty, ...(override ? { override } : {}) }, errors }
}

