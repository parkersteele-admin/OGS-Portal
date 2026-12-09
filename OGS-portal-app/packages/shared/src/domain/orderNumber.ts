export const ORDER_NUMBER_PREFIX = 'OGS-'

/** 1 → "OGS-00001". Grows past 5 digits rather than wrapping (100000 → "OGS-100000"). */
export function formatOrderNumber(n: number): string {
  if (!Number.isSafeInteger(n) || n < 1) throw new RangeError('Order number must be a positive integer')
  return `${ORDER_NUMBER_PREFIX}${String(n).padStart(5, '0')}`
}
