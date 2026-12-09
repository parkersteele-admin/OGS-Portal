/**
 * Business dates are "YYYY-MM-DD" strings in America/New_York. They are
 * compared lexicographically and stepped with integer day numbers (UTC
 * midnight / 86_400_000), so there is no DST or timezone drift.
 */
export type BusinessDate = string

export const BUSINESS_TIME_ZONE = 'America/New_York'
const DAY_MS = 86_400_000

export function isBusinessDate(value: unknown): value is BusinessDate {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  return fromDayNumber(toDayNumberUnchecked(value)) === value
}

function toDayNumberUnchecked(date: string): number {
  const y = Number(date.slice(0, 4))
  const m = Number(date.slice(5, 7))
  const d = Number(date.slice(8, 10))
  return Date.UTC(y, m - 1, d) / DAY_MS // exact integer: Date.UTC of a midnight
}

export function toDayNumber(date: BusinessDate): number {
  if (!isBusinessDate(date)) throw new RangeError(`Invalid business date: ${date}`)
  return toDayNumberUnchecked(date)
}

export function fromDayNumber(day: number): BusinessDate {
  return new Date(day * DAY_MS).toISOString().slice(0, 10)
}

export function addDays(date: BusinessDate, days: number): BusinessDate {
  return fromDayNumber(toDayNumber(date) + days)
}

/** Inclusive count of days from start to end (same day = 1). */
export function daysInclusive(start: BusinessDate, end: BusinessDate): number {
  return toDayNumber(end) - toDayNumber(start) + 1
}

/** Today's business date in America/New_York. */
export function todayBusinessDate(now: Date = new Date()): BusinessDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}
