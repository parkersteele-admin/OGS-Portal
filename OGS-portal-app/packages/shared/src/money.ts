/**
 * Money is integer cents everywhere. These helpers never use floating-point
 * arithmetic: every operation is on safe integers (or on strings when parsing),
 * and every result is checked to still be a safe integer.
 */
export type Cents = number

export class MoneyError extends Error {
  override readonly name = 'MoneyError'
}

export function isCents(value: unknown): value is Cents {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

export function assertCents(value: unknown, label = 'amount'): asserts value is Cents {
  if (!isCents(value)) throw new MoneyError(`${label} must be an integer number of cents`)
}

export function assertNonNegativeCents(value: unknown, label = 'amount'): asserts value is Cents {
  assertCents(value, label)
  if (value < 0) throw new MoneyError(`${label} must not be negative`)
}

/** Sum of integer cents; throws if any input or the result is not a safe integer. */
export function sumCents(values: readonly Cents[]): Cents {
  let total = 0
  for (const v of values) {
    assertCents(v)
    total += v
    if (!Number.isSafeInteger(total)) throw new MoneyError('sum overflowed safe integer range')
  }
  return total
}

/** unitCents × qty, both integers. */
export function multiplyCents(unitCents: Cents, qty: number): Cents {
  assertCents(unitCents, 'unit price')
  if (!Number.isSafeInteger(qty)) throw new MoneyError('quantity must be an integer')
  const result = unitCents * qty
  if (!Number.isSafeInteger(result)) throw new MoneyError('amount overflowed safe integer range')
  return result
}

/** 123456 → "$1,234.56"; -5 → "-$0.05". Integer-only arithmetic. */
export function formatCents(cents: Cents): string {
  assertCents(cents)
  const negative = cents < 0
  const abs = negative ? -cents : cents
  const remainder = abs % 100
  const dollars = (abs - remainder) / 100 // exact: abs - remainder is a multiple of 100
  const dollarText = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${negative ? '-' : ''}$${dollarText}.${String(remainder).padStart(2, '0')}`
}

/**
 * Parses a user-typed dollar amount ("12", "12.5", "1,234.56", "$7.05") into
 * cents using string manipulation only. More than 2 decimal places is an error.
 */
export function parseDollarsToCents(input: string): Cents {
  const cleaned = input.trim().replace(/[$,\s]/g, '')
  const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned)
  if (!match) throw new MoneyError(`"${input}" is not a valid dollar amount`)
  const [, sign, whole = '0', frac = ''] = match
  const cents = Number(whole + frac.padEnd(2, '0'))
  if (!Number.isSafeInteger(cents)) throw new MoneyError('amount is too large')
  return sign && cents !== 0 ? -cents : cents
}
