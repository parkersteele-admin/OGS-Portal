import { describe, expect, it } from 'vitest'
import type { Order, WithId } from '@ogs/shared'
import { daysInView, groupByDay, needsAttention, needsScheduling, shiftAnchor, weekStart } from './dispatch'

let n = 0
const order = (patch: Partial<Order>): WithId<Order> =>
  ({
    id: `o${++n}`,
    number: `OGS-${String(n).padStart(5, '0')}`,
    status: 'scheduled',
    requestedDate: null,
    schedule: { date: null, window: null, assignedUid: null, version: 0 },
    confirmation: null,
    ...patch,
  }) as WithId<Order>

describe('weeks', () => {
  it('weeks start on Monday', () => {
    expect(weekStart('2026-12-09')).toBe('2026-12-07') // Wednesday → Monday
    expect(weekStart('2026-12-07')).toBe('2026-12-07')
    expect(weekStart('2026-12-13')).toBe('2026-12-07') // Sunday
  })
  it('day view is one day, week view is Monday..Sunday', () => {
    expect(daysInView('2026-12-09', 'day')).toEqual(['2026-12-09'])
    expect(daysInView('2026-12-09', 'week')).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'])
  })
  it('moves by a day or a week', () => {
    expect(shiftAnchor('2026-12-31', 'day', 1)).toBe('2027-01-01')
    expect(shiftAnchor('2026-12-09', 'week', -1)).toBe('2026-12-02')
  })
})

describe('lists', () => {
  it('needs scheduling: new and needs_scheduling, earliest requested first, undated last', () => {
    const a = order({ status: 'new', requestedDate: '2026-12-12' })
    const b = order({ status: 'needs_scheduling', requestedDate: '2026-12-10' })
    const c = order({ status: 'needs_scheduling' })
    const d = order({ status: 'scheduled', requestedDate: '2026-12-01' })
    expect(needsScheduling([a, b, c, d]).map((o) => o.id)).toEqual([b.id, a.id, c.id])
  })
  it('needs attention: change requested or no response, still awaiting confirmation', () => {
    const conf = (state: NonNullable<Order['confirmation']>['state']) => ({ state, respondedAt: null, respondedBy: null, scheduleVersion: 1 })
    const a = order({ status: 'awaiting_confirmation', confirmation: conf('change_requested') })
    const b = order({ status: 'awaiting_confirmation', confirmation: conf('no_response') })
    const c = order({ status: 'awaiting_confirmation', confirmation: conf('pending') })
    expect(needsAttention([a, b, c]).map((o) => o.id).sort()).toEqual([a.id, b.id].sort())
  })
  it('groups scheduled orders by day, by window then number; ignores other days and statuses', () => {
    const sched = (date: string, window: string) => ({ date, window, assignedUid: null, version: 1 })
    const pm = order({ schedule: sched('2026-12-09', 'afternoon') })
    const am = order({ status: 'awaiting_confirmation', schedule: sched('2026-12-09', 'morning') })
    const other = order({ schedule: sched('2026-12-20', 'morning') })
    const unscheduled = order({ status: 'needs_scheduling', schedule: sched('2026-12-09', 'morning') })
    const map = groupByDay([pm, am, other, unscheduled], ['2026-12-09', '2026-12-10'])
    expect(map.get('2026-12-09')?.map((o) => o.id)).toEqual([am.id, pm.id])
    expect(map.get('2026-12-10')).toEqual([])
    expect(map.has('2026-12-20')).toBe(false)
  })
})
