/**
 * Scheduling, confirmation, delivery and review rules (docs/OPERATIONS_WORKFLOW.md
 * steps 2–5). Pure functions: the client uses them to validate forms and the
 * server (functions-v2) uses the same ones before writing anything.
 */
import { addDays, isBusinessDate, type BusinessDate } from '../dates'
import {
  DELIVERY_OUTCOMES,
  SCHEDULE_WINDOWS,
  type AssetMovement,
  type DeliveryOutcome,
  type OrderAssetMove,
  type OrderLine,
  type OrderStatus,
  type ScheduleWindow,
} from '../types'

export const SCHEDULE_WINDOW_LABELS: Record<ScheduleWindow, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  anytime: 'Anytime',
}

export const DELIVERY_OUTCOME_LABELS: Record<DeliveryOutcome, string> = {
  delivered: 'Delivered',
  partial: 'Partial',
  unable: 'Unable to deliver',
  follow_up: 'Needs follow-up',
}

/** "Linde" in the assignee picker: fulfilledBy = linde, no assigned user (an admin records it). */
export const LINDE_ASSIGNEE = 'linde'

/** Orders that can be (re)scheduled. `new` is folded into needs_scheduling (workflow step 1). */
export const SCHEDULABLE_STATUSES: readonly OrderStatus[] = ['new', 'needs_scheduling', 'awaiting_confirmation', 'scheduled']
/** Orders a delivery can be recorded on. An unconfirmed delivery still happens, so awaiting_confirmation counts. */
export const DELIVERABLE_STATUSES: readonly OrderStatus[] = ['awaiting_confirmation', 'scheduled']

export const MAX_ASSET_COUNT = 10_000
export const MAX_NOTE = 2000
/** How far back a delivery may be dated (an admin recording a Linde run late). */
export const MAX_DELIVERY_BACKDATE_DAYS = 31

export const REMIND_AFTER_MS = 24 * 3600_000
export const NO_RESPONSE_AFTER_MS = 48 * 3600_000

export type Problems = Record<string, string>

// ── Scheduling ──────────────────────────────────────────────────────────────

export interface ScheduleInput {
  date: BusinessDate
  window: ScheduleWindow
  /** A user uid, or LINDE_ASSIGNEE. */
  assignee: string
}

export function validateScheduleInput(raw: Record<string, unknown>, today: BusinessDate): { ok: true; value: ScheduleInput } | { ok: false; errors: Problems } {
  const errors: Problems = {}
  const { date, window, assignee } = raw
  if (!isBusinessDate(date)) errors.date = 'Choose a delivery date.'
  else if (date < today) errors.date = 'The delivery date cannot be in the past.'
  if (typeof window !== 'string' || !(SCHEDULE_WINDOWS as readonly string[]).includes(window)) errors.window = 'Choose a window.'
  if (typeof assignee !== 'string' || assignee.length === 0 || assignee.length > 128 || assignee.includes('/')) {
    errors.assignee = 'Choose who delivers.'
  }
  if (Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, value: { date: date as BusinessDate, window: window as ScheduleWindow, assignee: assignee as string } }
}

// ── Confirmation timing (hourly sweep) ──────────────────────────────────────

export type ConfirmationAction = 'none' | 'remind' | 'no_response'

/**
 * What the hourly sweep does for a pending confirmation: remind once after
 * 24h, flag no_response after 48h. Both are measured from when the schedule
 * was sent; a flagged order is left for a phone call.
 */
export function confirmationAction(args: { requestedAtMs: number | null; nowMs: number; reminded: boolean }): ConfirmationAction {
  if (args.requestedAtMs === null) return 'none'
  const elapsed = args.nowMs - args.requestedAtMs
  if (elapsed >= NO_RESPONSE_AFTER_MS) return 'no_response'
  if (elapsed >= REMIND_AFTER_MS && !args.reminded) return 'remind'
  return 'none'
}

// ── Recording a delivery ────────────────────────────────────────────────────

export interface DeliveredLineInput {
  /** Index into order.lines (a non-fee line). */
  index: number
  deliveredQty: number
}

export interface AssetCountInput {
  assetTypeId: string
  /** Full units dropped off. */
  delivered: number
  /** Units picked up (empties / returns). */
  returned: number
}

export interface DeliveryInput {
  outcome: DeliveryOutcome
  deliveredOn: BusinessDate
  lines: DeliveredLineInput[]
  assets: AssetCountInput[]
  notes: string | null
}

const isCount = (v: unknown, max: number): v is number => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= max

export function parseLineCounts(raw: unknown, orderLines: readonly OrderLine[], errors: Problems): DeliveredLineInput[] {
  if (!Array.isArray(raw)) {
    errors.lines = 'lines must be a list.'
    return []
  }
  const seen = new Set<number>()
  const out: DeliveredLineInput[] = []
  raw.forEach((r, i) => {
    const row = (r ?? {}) as Record<string, unknown>
    const index = row.index
    if (!Number.isSafeInteger(index) || (index as number) < 0 || (index as number) >= orderLines.length) {
      errors[`lines.${i}`] = 'Unknown line.'
      return
    }
    const line = orderLines[index as number] as OrderLine
    if (line.isDeliveryFee) {
      errors[`lines.${i}`] = 'The delivery fee has no delivered quantity.'
      return
    }
    if (seen.has(index as number)) {
      errors[`lines.${i}`] = 'Line listed twice.'
      return
    }
    seen.add(index as number)
    if (!isCount(row.deliveredQty, 1_000_000)) {
      errors[`lines.${index as number}`] = 'Enter a whole number, 0 or more.'
      return
    }
    out.push({ index: index as number, deliveredQty: row.deliveredQty as number })
  })
  return out
}

export function parseAssetCounts(raw: unknown, errors: Problems): AssetCountInput[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    errors.assets = 'assets must be a list.'
    return []
  }
  const seen = new Set<string>()
  const out: AssetCountInput[] = []
  raw.forEach((r, i) => {
    const row = (r ?? {}) as Record<string, unknown>
    const id = row.assetTypeId
    if (typeof id !== 'string' || id.length === 0 || id.length > 128 || id.includes('/')) {
      errors[`assets.${i}`] = 'Unknown asset type.'
      return
    }
    if (seen.has(id)) {
      errors[`assets.${id}`] = 'Asset type listed twice.'
      return
    }
    seen.add(id)
    if (!isCount(row.delivered, MAX_ASSET_COUNT) || !isCount(row.returned, MAX_ASSET_COUNT)) {
      errors[`assets.${id}`] = 'Counts must be whole numbers, 0 or more.'
      return
    }
    // A row of zeros carries no information; drop it.
    if (row.delivered === 0 && row.returned === 0) return
    out.push({ assetTypeId: id, delivered: row.delivered as number, returned: row.returned as number })
  })
  return out
}

/**
 * Validates a delivery record against the order. Every non-fee line must get
 * a delivered quantity (0 is allowed). Notes are required unless the outcome
 * is a plain delivery. "Unable to deliver" means nothing was dropped off,
 * although empties may still have been picked up.
 */
export function validateDeliveryInput(
  raw: Record<string, unknown>,
  orderLines: readonly OrderLine[],
  today: BusinessDate,
): { ok: true; value: DeliveryInput } | { ok: false; errors: Problems } {
  const errors: Problems = {}
  const outcome = raw.outcome
  if (typeof outcome !== 'string' || !(DELIVERY_OUTCOMES as readonly string[]).includes(outcome)) errors.outcome = 'Choose an outcome.'

  const deliveredOn = raw.deliveredOn === undefined || raw.deliveredOn === null ? today : raw.deliveredOn
  if (!isBusinessDate(deliveredOn)) errors.deliveredOn = 'Enter a valid date.'
  else if (deliveredOn > today) errors.deliveredOn = 'The delivery date cannot be in the future.'
  else if (deliveredOn < addDays(today, -MAX_DELIVERY_BACKDATE_DAYS)) errors.deliveredOn = `Deliveries can be back-dated at most ${MAX_DELIVERY_BACKDATE_DAYS} days.`

  let notes: string | null = null
  if (raw.notes !== undefined && raw.notes !== null) {
    if (typeof raw.notes !== 'string' || raw.notes.length > MAX_NOTE) errors.notes = `Notes are limited to ${MAX_NOTE} characters.`
    else notes = raw.notes.trim() || null
  }
  if (!errors.outcome && outcome !== 'delivered' && !notes && !errors.notes) errors.notes = 'Say what happened.'

  const lines = parseLineCounts(raw.lines, orderLines, errors)
  const productLines = orderLines.map((l, i) => ({ l, i })).filter(({ l }) => !l.isDeliveryFee)
  for (const { i } of productLines) {
    if (!lines.some((x) => x.index === i) && !errors[`lines.${i}`]) errors[`lines.${i}`] = 'Enter the delivered quantity.'
  }
  const assets = parseAssetCounts(raw.assets, errors)

  if (outcome === 'unable') {
    if (lines.some((l) => l.deliveredQty > 0)) errors.lines = 'Unable to deliver: delivered quantities must be 0.'
    if (assets.some((a) => a.delivered > 0)) errors.assets = 'Unable to deliver: nothing can be dropped off.'
  }
  if (outcome === 'delivered' && lines.length > 0 && lines.every((l) => l.deliveredQty === 0)) {
    errors.outcome = 'Nothing was delivered. Choose Unable to deliver or Needs follow-up.'
  }

  if (Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, value: { outcome: outcome as DeliveryOutcome, deliveredOn: deliveredOn as BusinessDate, lines, assets, notes } }
}

/** Partial, unable and follow-up set the order exception (workflow step 4). */
export function exceptionForOutcome(outcome: DeliveryOutcome, notes: string | null): { active: boolean; reason: string | null } {
  if (outcome === 'delivered') return { active: false, reason: null }
  return { active: true, reason: notes ? `${DELIVERY_OUTCOME_LABELS[outcome]}: ${notes}`.slice(0, 500) : DELIVERY_OUTCOME_LABELS[outcome] }
}

/** Stored lines with deliveredQty applied. qty, price and totals are untouched. */
export function applyDeliveredQuantities(lines: readonly OrderLine[], delivered: readonly DeliveredLineInput[]): OrderLine[] {
  const byIndex = new Map(delivered.map((d) => [d.index, d.deliveredQty]))
  return lines.map((l, i) => (l.isDeliveryFee ? { ...l } : { ...l, deliveredQty: byIndex.get(i) ?? l.deliveredQty ?? null }))
}

export function assetMovesFrom(counts: readonly AssetCountInput[]): OrderAssetMove[] {
  return counts.map((c) => ({ assetTypeId: c.assetTypeId, delivered: c.delivered, returned: c.returned }))
}

/** A ledger entry to append, with a deterministic doc id so a retry cannot double it. */
export interface PlannedMovement {
  id: string
  movement: AssetMovement
}

/**
 * Ledger entries for a recorded delivery: drop-offs are +qty (reason
 * delivery), pick-ups are −qty (reason return). Ids are derived from the
 * order and asset type, so the same delivery can never be written twice.
 */
export function deliveryMovements(args: {
  orderId: string
  customerId: string
  locationId: string
  businessDate: BusinessDate
  recordedBy: string
  moves: readonly OrderAssetMove[]
}): PlannedMovement[] {
  const out: PlannedMovement[] = []
  for (const m of args.moves) {
    const base = { customerId: args.customerId, locationId: args.locationId, assetTypeId: m.assetTypeId, businessDate: args.businessDate, orderId: args.orderId, recordedBy: args.recordedBy, note: null }
    if (m.delivered > 0) out.push({ id: `${args.orderId}_${m.assetTypeId}_delivery`, movement: { ...base, qty: m.delivered, reason: 'delivery' } })
    if (m.returned > 0) out.push({ id: `${args.orderId}_${m.assetTypeId}_return`, movement: { ...base, qty: -m.returned, reason: 'return' } })
  }
  return out
}

// ── Review corrections ──────────────────────────────────────────────────────

export interface ReviewDiff {
  lines: OrderLine[]
  assetMoves: OrderAssetMove[]
  /** Original and corrected values, for the event. Empty when nothing changed. */
  changedLines: { index: number; description: string; before: number | null; after: number }[]
  changedAssets: { assetTypeId: string; before: OrderAssetMove; after: OrderAssetMove }[]
  /** One adjustment per asset type whose net custody changed (Δdelivered − Δreturned ≠ 0). */
  adjustments: PlannedMovement[]
}

/**
 * Applies a reviewer's corrections. Line corrections change deliveredQty;
 * asset corrections replace the counts for that type and append ONE
 * adjustment movement with the net change, dated on the delivery date so
 * rent stays right. The ledger is append-only: originals are never edited.
 */
export function reviewDiff(args: {
  orderId: string
  customerId: string
  locationId: string
  businessDate: BusinessDate
  recordedBy: string
  requestId: string
  reason: string
  lines: readonly OrderLine[]
  assetMoves: readonly OrderAssetMove[]
  lineCorrections: readonly DeliveredLineInput[]
  assetCorrections: readonly AssetCountInput[]
}): ReviewDiff {
  const lines = args.lines.map((l) => ({ ...l }))
  const changedLines: ReviewDiff['changedLines'] = []
  for (const c of args.lineCorrections) {
    const line = lines[c.index]
    if (!line || line.isDeliveryFee) continue
    const before = line.deliveredQty ?? null
    if (before === c.deliveredQty) continue
    line.deliveredQty = c.deliveredQty
    changedLines.push({ index: c.index, description: line.description, before, after: c.deliveredQty })
  }

  const moves = new Map(args.assetMoves.map((m) => [m.assetTypeId, { ...m }]))
  const changedAssets: ReviewDiff['changedAssets'] = []
  const adjustments: PlannedMovement[] = []
  for (const c of args.assetCorrections) {
    const before = moves.get(c.assetTypeId) ?? { assetTypeId: c.assetTypeId, delivered: 0, returned: 0 }
    if (before.delivered === c.delivered && before.returned === c.returned) continue
    const after = { assetTypeId: c.assetTypeId, delivered: c.delivered, returned: c.returned }
    changedAssets.push({ assetTypeId: c.assetTypeId, before: { ...before }, after })
    moves.set(c.assetTypeId, after)
    const net = c.delivered - before.delivered - (c.returned - before.returned)
    if (net !== 0) {
      adjustments.push({
        id: `${args.orderId}_${c.assetTypeId}_adj_${args.requestId}`,
        movement: {
          customerId: args.customerId,
          locationId: args.locationId,
          assetTypeId: c.assetTypeId,
          qty: net,
          businessDate: args.businessDate,
          reason: 'adjustment',
          orderId: args.orderId,
          recordedBy: args.recordedBy,
          note: `Review correction: ${args.reason}`.slice(0, MAX_NOTE),
        },
      })
    }
  }
  const assetMoves = [...moves.values()].filter((m) => m.delivered > 0 || m.returned > 0)
  return { lines, assetMoves, changedLines, changedAssets, adjustments }
}

// ── Asset balances (customer Assets tab) ────────────────────────────────────

export interface BalanceRow {
  assetTypeId: string
  locationId: string
  qty: number
}

/** Current custody per (location, asset type), summed from ledger entries. Zero rows are dropped. */
export function balancesFromMovements(movements: readonly Pick<AssetMovement, 'assetTypeId' | 'locationId' | 'qty'>[]): BalanceRow[] {
  const totals = new Map<string, BalanceRow>()
  for (const m of movements) {
    const key = `${m.locationId}\u0000${m.assetTypeId}`
    const row = totals.get(key) ?? { assetTypeId: m.assetTypeId, locationId: m.locationId, qty: 0 }
    row.qty += Number(m.qty)
    totals.set(key, row)
  }
  return [...totals.values()].filter((r) => r.qty !== 0)
}
