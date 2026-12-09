import { describe, expect, it } from 'vitest'
import { addDays, daysInclusive, isBusinessDate, todayBusinessDate } from './dates'

describe('business dates', () => {
  it('validates real calendar dates only', () => {
    expect(isBusinessDate('2026-12-08')).toBe(true)
    expect(isBusinessDate('2028-02-29')).toBe(true)
    expect(isBusinessDate('2026-02-29')).toBe(false)
    expect(isBusinessDate('2026-13-01')).toBe(false)
    expect(isBusinessDate('2026-1-01')).toBe(false)
    expect(isBusinessDate(20261208)).toBe(false)
  })

  it('steps across month, year and DST boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09') // US DST start
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02') // US DST end
  })

  it('counts inclusive days', () => {
    expect(daysInclusive('2026-12-01', '2026-12-31')).toBe(31)
    expect(daysInclusive('2026-12-08', '2026-12-08')).toBe(1)
  })

  it('uses New York time for "today"', () => {
    // 03:30 UTC on Dec 9 is still Dec 8 in New York (UTC-5)
    expect(todayBusinessDate(new Date('2026-12-09T03:30:00Z'))).toBe('2026-12-08')
    expect(todayBusinessDate(new Date('2026-12-09T05:30:00Z'))).toBe('2026-12-09')
  })
})
