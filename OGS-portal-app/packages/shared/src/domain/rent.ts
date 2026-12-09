/**
 * Rent rule (docs/ogs-v2-data-model.md):
 *   rent for a period = Σ over each day of (units held at END of day) × dailyRateCents,
 *   per asset type, per customer.
 *   The delivery day counts. The return day does not.
 *
 * "Units held at end of day D" = sum of ledger qty with businessDate <= D, across
 * all of the customer's locations. A delivery on D therefore counts on D; a
 * return on D removes the unit from D's end-of-day balance.
 */
import { addDays, daysInclusive, isBusinessDate, type BusinessDate } from '../dates'
import { multiplyCents, sumCents, type Cents } from '../money'

export const MAX_RENT_PERIOD_DAYS = 400

export class RentError extends Error {
  override readonly name = 'RentError'
}

export interface RentMovement {
  assetTypeId: string
  qty: number
  businessDate: BusinessDate
}

export interface RentAssetType {
  id: string
  name: string
  dailyRateCents: Cents
}

export interface RentLine {
  assetTypeId: string
  name: string
  dailyRateCents: Cents
  /** Units held at the end of the day before periodStart. */
  openingQty: number
  /** Units held at the end of periodEnd. */
  closingQty: number
  /** Σ units held at end of each day in the period (the billable day count). */
  unitDays: number
  /** Days in the period with at least one unit held. */
  daysWithUnits: number
  amountCents: Cents
}

export interface RentResult {
  periodStart: BusinessDate
  periodEnd: BusinessDate
  days: number
  lines: RentLine[]
  totalCents: Cents
  /** Data problems found (e.g. a negative balance), surfaced for review instead of silently billed. */
  warnings: string[]
}

export function computeRent(
  movements: readonly RentMovement[],
  assetTypes: ReadonlyMap<string, RentAssetType>,
  periodStart: BusinessDate,
  periodEnd: BusinessDate,
): RentResult {
  if (!isBusinessDate(periodStart) || !isBusinessDate(periodEnd)) {
    throw new RentError('periodStart and periodEnd must be YYYY-MM-DD dates')
  }
  if (periodEnd < periodStart) throw new RentError('periodEnd is before periodStart')
  const days = daysInclusive(periodStart, periodEnd)
  if (days > MAX_RENT_PERIOD_DAYS) throw new RentError(`Rent period is limited to ${MAX_RENT_PERIOD_DAYS} days`)

  // Group by asset type: opening balance + per-day net change inside the period.
  const byType = new Map<string, { opening: number; deltas: Map<BusinessDate, number> }>()
  for (const m of movements) {
    if (!isBusinessDate(m.businessDate)) throw new RentError(`Invalid businessDate on movement: ${m.businessDate}`)
    if (!Number.isSafeInteger(m.qty)) throw new RentError('Movement qty must be an integer')
    if (m.businessDate > periodEnd) continue
    const entry = byType.get(m.assetTypeId) ?? { opening: 0, deltas: new Map<BusinessDate, number>() }
    if (m.businessDate < periodStart) entry.opening += m.qty
    else entry.deltas.set(m.businessDate, (entry.deltas.get(m.businessDate) ?? 0) + m.qty)
    byType.set(m.assetTypeId, entry)
  }

  const warnings: string[] = []
  const lines: RentLine[] = []
  for (const [assetTypeId, { opening, deltas }] of byType) {
    const assetType = assetTypes.get(assetTypeId)
    if (!assetType) throw new RentError(`Unknown asset type ${assetTypeId} in movements`)
    if (!Number.isSafeInteger(assetType.dailyRateCents) || assetType.dailyRateCents < 0) {
      throw new RentError(`Asset type ${assetType.name} has an invalid dailyRateCents`)
    }

    let balance = opening
    let unitDays = 0
    let daysWithUnits = 0
    let warned = false
    for (let i = 0, day = periodStart; i < days; i++, day = addDays(day, 1)) {
      balance += deltas.get(day) ?? 0
      if (balance < 0 && !warned) {
        warnings.push(`${assetType.name}: balance goes negative (${balance}) on ${day}; counted as 0`)
        warned = true
      }
      const held = Math.max(balance, 0)
      unitDays += held
      if (held > 0) daysWithUnits++
    }
    if (opening === 0 && balance === 0 && unitDays === 0 && deltas.size === 0) continue
    lines.push({
      assetTypeId,
      name: assetType.name,
      dailyRateCents: assetType.dailyRateCents,
      openingQty: opening,
      closingQty: balance,
      unitDays,
      daysWithUnits,
      amountCents: multiplyCents(assetType.dailyRateCents, unitDays),
    })
  }

  lines.sort((a, b) => a.name.localeCompare(b.name))
  return {
    periodStart,
    periodEnd,
    days,
    lines,
    totalCents: sumCents(lines.map((l) => l.amountCents)),
    warnings,
  }
}
