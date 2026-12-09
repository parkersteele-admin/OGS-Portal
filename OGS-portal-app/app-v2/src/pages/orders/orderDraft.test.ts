import { describe, expect, it } from 'vitest'
import { checkLine, newLine } from './orderDraft'

describe('checkLine', () => {
  it('a complete line becomes a LineInput with no price (the server prices it)', () => {
    expect(checkLine({ ...newLine(), productId: 'p1', qty: '3' })).toEqual({ input: { productId: 'p1', qty: 3 }, errors: {} })
  })

  it('requires a product and a whole quantity of at least 1', () => {
    expect(Object.keys(checkLine({ ...newLine(), qty: '1.5' }).errors).sort()).toEqual(['productId', 'qty'])
    expect(checkLine({ ...newLine(), productId: 'p1', qty: '0' }).errors.qty).toBeTruthy()
  })

  it('an override needs a valid price in cents and a reason', () => {
    const base = { ...newLine(), productId: 'p1', qty: '2', overrideOn: true }
    expect(Object.keys(checkLine({ ...base, overridePrice: '', overrideReason: '' }).errors).sort()).toEqual(['overridePrice', 'overrideReason'])
    expect(checkLine({ ...base, overridePrice: '12.345', overrideReason: 'x' }).errors.overridePrice).toBeTruthy()
    expect(checkLine({ ...base, overridePrice: '12.50', overrideReason: ' Quoted ' }).input).toEqual({
      productId: 'p1',
      qty: 2,
      override: { unitPriceCents: 1250, reason: 'Quoted' },
    })
  })
})
