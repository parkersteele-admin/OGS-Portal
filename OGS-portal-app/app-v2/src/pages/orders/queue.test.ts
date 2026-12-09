import { describe, expect, it } from 'vitest'
import type { Order, OrderStatus, WithId } from '@ogs/shared'
import { countByFilter, inFilter, searchOrders, sortOrdersNewestFirst, sortQueue } from './queue'

function order(id: string, status: OrderStatus, extra: Partial<Order> = {}): WithId<Order> {
  return {
    id,
    number: status === 'draft' ? null : `OGS-${id.padStart(5, '0')}`,
    customerId: 'c1',
    locationId: 'l1',
    customerSnapshot: { name: `Customer ${id}`, locationLabel: 'Main', address: '1 Main St, Columbus, OH 43215' },
    source: 'app',
    fulfilledBy: 'ogs',
    status,
    exception: { active: false, reason: null },
    requestedDate: null,
    schedule: { date: null, window: null, assignedUid: null, version: 0 },
    confirmation: null,
    lines: [],
    totals: { subtotalCents: 0, deliveryFeeCents: 0, totalCents: 0 },
    assetMoves: [],
    delivery: null,
    readyToBill: null,
    billing: null,
    ...extra,
  }
}

const orders = [
  order('1', 'new'),
  order('2', 'needs_scheduling', { exception: { active: true, reason: 'Wrong address' } }),
  order('3', 'scheduled'),
  order('4', 'draft'),
  order('5', 'delivered_needs_review'),
  order('6', 'ready_to_bill'),
  order('7', 'awaiting_confirmation'),
]

describe('order queue filters', () => {
  it('counts each chip; All open excludes drafts; Exceptions is a flag across statuses', () => {
    expect(countByFilter(orders)).toEqual({
      all: 6,
      new: 1,
      needs_scheduling: 1,
      awaiting_confirmation: 1,
      scheduled: 1,
      delivered_needs_review: 1,
      ready_to_bill: 1,
      exceptions: 1,
      draft: 1,
    })
  })

  it('an exception order also appears under its status', () => {
    const flagged = order('2', 'needs_scheduling', { exception: { active: true, reason: 'Wrong address' } })
    expect(inFilter(flagged, 'needs_scheduling')).toBe(true)
    expect(inFilter(flagged, 'exceptions')).toBe(true)
  })

  it('drafts with an exception flag do not count as exceptions', () => {
    expect(inFilter(order('9', 'draft', { exception: { active: true, reason: null } }), 'exceptions')).toBe(false)
  })
})

describe('searchOrders', () => {
  it('matches number, customer, location and address, case-insensitively', () => {
    expect(searchOrders(orders, 'ogs-00003').map((o) => o.id)).toEqual(['3'])
    expect(searchOrders(orders, 'customer 5').map((o) => o.id)).toEqual(['5'])
    expect(searchOrders(orders, 'columbus')).toHaveLength(orders.length)
    expect(searchOrders(orders, '  ')).toHaveLength(orders.length)
  })
})

describe('sorting', () => {
  it('queue: earliest requested date first, undated last, then number', () => {
    const list = [
      order('1', 'new', { requestedDate: null }),
      order('2', 'new', { requestedDate: '2026-12-20' }),
      order('3', 'new', { requestedDate: '2026-12-10' }),
      order('4', 'new', { requestedDate: '2026-12-10' }),
    ]
    expect(sortQueue(list).map((o) => o.id)).toEqual(['3', '4', '2', '1'])
  })

  it('history: drafts first, then highest number', () => {
    expect(sortOrdersNewestFirst([order('1', 'new'), order('4', 'draft'), order('3', 'billed')]).map((o) => o.id)).toEqual(['4', '3', '1'])
  })
})
