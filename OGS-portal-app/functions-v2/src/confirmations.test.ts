import { describe, expect, it } from 'vitest'
import type { Order } from '@ogs/shared'
import { classifyLink, pageFor } from './confirmations'

const order = (patch: Partial<Order> = {}): Order =>
  ({
    number: 'OGS-00001',
    customerId: 'c1',
    locationId: 'l1',
    customerSnapshot: { name: 'Acme', locationLabel: 'Main', address: '1 Main St' },
    status: 'awaiting_confirmation',
    schedule: { date: '2026-12-15', window: 'morning', assignedUid: 'u1', version: 2 },
    confirmation: { state: 'pending', respondedAt: null, respondedBy: null, scheduleVersion: 2 },
    lines: [],
    ...patch,
  }) as Order

describe('classifyLink', () => {
  it('a pending confirmation for the current version is open', () => {
    expect(classifyLink(order(), 2).kind).toBe('open')
    expect(classifyLink(order({ confirmation: { state: 'no_response', respondedAt: null, respondedBy: null, scheduleVersion: 2 } }), 2).kind).toBe('open')
  })
  it('an older version says the schedule was updated', () => {
    expect(classifyLink(order(), 1).kind).toBe('superseded')
  })
  it('is single use: once answered it only reports the answer', () => {
    for (const state of ['confirmed', 'verbal', 'change_requested'] as const) {
      const s = classifyLink(order({ status: state === 'change_requested' ? 'awaiting_confirmation' : 'scheduled', confirmation: { state, respondedAt: null, respondedBy: 'customer', scheduleVersion: 2 } }), 2)
      expect(s).toMatchObject({ kind: 'answered', state })
    }
  })
  it('missing, cancelled and delivered orders', () => {
    expect(classifyLink(null, 1).kind).toBe('missing')
    expect(classifyLink(order({ status: 'cancelled' }), 2).kind).toBe('inactive')
    expect(classifyLink(order({ status: 'delivered_needs_review' }), 2).kind).toBe('closed')
  })
})

describe('pageFor', () => {
  it('GET on an open link shows a POST form, never applies it', () => {
    const p = pageFor(classifyLink(order(), 2), 'confirm', 'tok')
    expect(p.form).toEqual({ token: 'tok', action: 'confirm', submitLabel: 'Confirm delivery', withNote: false })
    expect(pageFor(classifyLink(order(), 2), 'change', 'tok').form?.withNote).toBe(true)
  })
  it('an old link says the schedule was updated', () => {
    expect(pageFor({ kind: 'superseded' }, 'confirm', 't').title).toBe('This schedule was updated')
  })
  it('after applying, thanks the customer; on a second visit, says it is already done', () => {
    const answered = { kind: 'answered' as const, order: order(), state: 'confirmed' as const }
    expect(pageFor(answered, 'confirm', 't', true).title).toBe('Delivery confirmed. Thank you!')
    expect(pageFor(answered, 'confirm', 't').title).toBe('This delivery is already confirmed')
    expect(pageFor(answered, 'confirm', 't').form).toBeUndefined()
  })
})
