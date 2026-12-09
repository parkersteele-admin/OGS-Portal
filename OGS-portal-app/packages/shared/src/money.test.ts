import { describe, expect, it } from 'vitest'
import { formatCents, multiplyCents, parseDollarsToCents, sumCents } from './money'

describe('formatCents', () => {
  it.each([
    [0, '$0.00'],
    [5, '$0.05'],
    [100, '$1.00'],
    [123456, '$1,234.56'],
    [100000000, '$1,000,000.00'],
    [-5, '-$0.05'],
    [-123456, '-$1,234.56'],
  ])('%i → %s', (cents, text) => {
    expect(formatCents(cents)).toBe(text)
  })

  it('rejects non-integers', () => {
    expect(() => formatCents(1.5)).toThrow()
    expect(() => formatCents(Number.NaN)).toThrow()
  })
})

describe('parseDollarsToCents', () => {
  it.each([
    ['12', 1200],
    ['12.5', 1250],
    ['12.05', 1205],
    ['$1,234.56', 123456],
    ['0.10', 10],
    ['-3.20', -320],
  ])('%s → %i', (text, cents) => {
    expect(parseDollarsToCents(text)).toBe(cents)
  })

  it('handles values that are inexact in floating point', () => {
    // 0.1 + 0.2 style traps: 1.15 * 100 === 114.99999999999999 in floats
    expect(parseDollarsToCents('1.15')).toBe(115)
    expect(parseDollarsToCents('4.35')).toBe(435)
  })

  it.each(['', 'abc', '1.234', '1.2.3', '--1'])('rejects %j', (text) => {
    expect(() => parseDollarsToCents(text)).toThrow()
  })
})

describe('sum and multiply', () => {
  it('sums and multiplies integers exactly', () => {
    expect(sumCents([1999, 1, 5000])).toBe(7000)
    expect(multiplyCents(1999, 3)).toBe(5997)
  })

  it('rejects fractional inputs', () => {
    expect(() => sumCents([1.5])).toThrow()
    expect(() => multiplyCents(100, 1.5)).toThrow()
  })

  it('rejects overflow', () => {
    expect(() => multiplyCents(Number.MAX_SAFE_INTEGER, 2)).toThrow()
  })
})
