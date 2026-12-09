import { describe, expect, it } from 'vitest'
import { formatOrderNumber } from './orderNumber'

describe('formatOrderNumber', () => {
  it('pads to 5 digits', () => {
    expect(formatOrderNumber(1)).toBe('OGS-00001')
    expect(formatOrderNumber(12345)).toBe('OGS-12345')
  })
  it('grows past 5 digits instead of wrapping', () => {
    expect(formatOrderNumber(100000)).toBe('OGS-100000')
  })
  it('rejects non-positive or fractional numbers', () => {
    expect(() => formatOrderNumber(0)).toThrow()
    expect(() => formatOrderNumber(1.5)).toThrow()
  })
})
