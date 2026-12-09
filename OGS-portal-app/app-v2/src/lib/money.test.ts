import { describe, expect, it } from 'vitest'
import { centsToInput } from './format'
import { parseMoney } from './money'

describe('parseMoney', () => {
  it('parses dollars to integer cents without floating point', () => {
    expect(parseMoney('12.5')).toEqual({ cents: 1250 })
    expect(parseMoney('$1,234.56')).toEqual({ cents: 123456 })
    expect(parseMoney('0.29')).toEqual({ cents: 29 })
    expect(parseMoney('')).toEqual({ cents: null })
  })
  it('rejects bad input and negatives', () => {
    expect(parseMoney('12.345').error).toBeTruthy()
    expect(parseMoney('abc').error).toBeTruthy()
    expect(parseMoney('-1').error).toBe('Cannot be negative.')
  })
  it('round-trips through centsToInput', () => {
    for (const c of [0, 5, 99, 100, 3450, 123456]) expect(parseMoney(centsToInput(c)).cents).toBe(c)
    expect(centsToInput(null)).toBe('')
  })
})
