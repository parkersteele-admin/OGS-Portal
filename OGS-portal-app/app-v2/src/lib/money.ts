import { MoneyError, parseDollarsToCents, type Cents } from '@ogs/shared'

/** Form text → integer cents. "" → null; "12.5" → 1250; "abc" → error. String parsing only, never floats. */
export function parseMoney(text: string): { cents: Cents | null; error?: string } {
  if (text.trim() === '') return { cents: null }
  try {
    const cents = parseDollarsToCents(text)
    if (cents < 0) return { cents: null, error: 'Cannot be negative.' }
    return { cents }
  } catch (e) {
    return { cents: null, error: e instanceof MoneyError ? 'Enter dollars and cents, like 12.50.' : 'Invalid amount.' }
  }
}
