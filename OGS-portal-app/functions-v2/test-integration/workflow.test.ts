/**
 * Workflow steps 2–5 against the emulators: scheduleOrder, orderLink,
 * confirmByPhone, the hourly sweep (run in-process at chosen times),
 * recordDelivery, reviewDelivery, markReadyToBill and getDeliveryFile.
 */
import { Timestamp } from 'firebase-admin/firestore'
import {
  addDays,
  todayBusinessDate,
  type AssetMovement,
  type GetDeliveryFileResponse,
  type Message,
  type Order,
  type OrderActionResponse,
  type OrderMutationResponse,
  type ReviewDeliveryResponse,
  type ScheduleOrderResponse,
} from '@ogs/shared'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { EMULATOR_LINK_KEY } from '../src/config'
import { signLinkToken } from '../src/lib/linkToken'
import { call, clearFirestore, db, eventually, functionUrl, rid, seedCatalog, statusOf, tokenFor } from './harness'

let admin: string
let staff: string
let driver: string
let otherDriver: string

const TODAY = todayBusinessDate()
const TOMORROW = addDays(TODAY, 1)
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64')
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7, 6]).toString('base64')

beforeAll(async () => {
  ;[admin, staff, driver, otherDriver] = await Promise.all([
    tokenFor('it-admin', 'admin'),
    tokenFor('it-staff', 'staff'),
    tokenFor('it-driver', 'driver'),
    tokenFor('it-driver-2', 'driver'),
  ])
})

beforeEach(async () => {
  await clearFirestore()
  await seedCatalog()
  await db.doc('v2_customers/c1/contacts/k1').set({
    name: 'Pat Buyer', role: null, email: 'pat@acme.test', phone: null, isOrdering: true, isBilling: false, emailOptOut: false, optOutReason: null,
  })
})

const getOrder = async (id: string) => (await db.doc(`v2_orders/${id}`).get()).data() as Order
const eventTypes = async (id: string) =>
  (await db.collection(`v2_orders/${id}/events`).orderBy('at').get()).docs.map((d) => d.get('type') as string)
const message = async (id: string) => (await db.doc(`v2_messages/${id}`).get()).data() as Message | undefined

/** A released order: 2 × p-std, 1 × p-cust, plus the delivery-fee line (index 2). */
async function releasedOrder(): Promise<string> {
  const c = await call<OrderMutationResponse>(
    'createOrder',
    { requestId: rid('c'), customerId: 'c1', locationId: 'l1', requestedDate: TOMORROW, lines: [{ productId: 'p-std', qty: 2 }, { productId: 'p-cust', qty: 1 }] },
    staff,
  )
  await call('releaseOrder', { requestId: rid('r'), orderId: c.orderId }, staff)
  return c.orderId
}

const schedule = (orderId: string, extra: Record<string, unknown> = {}, token = staff, requestId = rid('s')) =>
  call<ScheduleOrderResponse>('scheduleOrder', { requestId, orderId, date: TOMORROW, window: 'morning', assignee: 'it-driver', ...extra }, token)

const link = (orderId: string, version: number) => signLinkToken({ orderId, version }, EMULATOR_LINK_KEY)

async function openLink(method: 'GET' | 'POST', token: string, action: 'confirm' | 'change', note?: string) {
  const url = functionUrl('orderLink')
  const res =
    method === 'GET'
      ? await fetch(`${url}?a=${action}&t=${encodeURIComponent(token)}`)
      : await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ t: token, a: action, ...(note ? { note } : {}) }).toString(),
        })
  return { status: res.status, html: await res.text(), headers: res.headers }
}

// ── Step 2: scheduling ──────────────────────────────────────────────────────

describe('scheduleOrder', () => {
  it('sets the schedule (version 1), awaiting_confirmation, an event, and emails the ordering contact once', async () => {
    const id = await releasedOrder()
    const res = await schedule(id)
    expect(res).toMatchObject({ status: 'awaiting_confirmation', scheduleVersion: 1, replayed: false })
    expect(res.email).toMatchObject({ messageId: `${id}_delivery_confirmation_1`, status: 'sent', to: 'pat@acme.test' })

    const o = await getOrder(id)
    expect(o.status).toBe('awaiting_confirmation')
    expect(o.schedule).toEqual({ date: TOMORROW, window: 'morning', assignedUid: 'it-driver', version: 1 })
    expect(o.fulfilledBy).toBe('ogs')
    expect(o.confirmation).toMatchObject({ state: 'pending', scheduleVersion: 1, respondedAt: null })
    expect(o.confirmation?.requestedAt).toBeTruthy()
    expect(await eventTypes(id)).toContain('order.scheduled')

    const m = await message(`${id}_delivery_confirmation_1`)
    expect(m).toMatchObject({ template: 'delivery_confirmation', orderId: id, customerId: 'c1', scheduleVersion: 1, status: 'sent', to: 'pat@acme.test' })
    expect(m?.subject).toMatch(/^Please confirm your delivery on .* \(OGS-\d{5}\)$/)
  })

  it('is idempotent: a retry with the same requestId changes nothing and sends nothing new', async () => {
    const id = await releasedOrder()
    const requestId = rid('same')
    await schedule(id, {}, staff, requestId)
    const again = await schedule(id, { window: 'afternoon' }, staff, requestId)
    expect(again).toMatchObject({ replayed: true, scheduleVersion: 1 })
    expect((await getOrder(id)).schedule.window).toBe('morning')
    expect((await db.collection('v2_messages').where('orderId', '==', id).get()).size).toBe(1)
  })

  it('rescheduling bumps the version and sends a new email; the old link says the schedule was updated', async () => {
    const id = await releasedOrder()
    await schedule(id)
    const second = await schedule(id, { window: 'afternoon' })
    expect(second.scheduleVersion).toBe(2)
    expect(await eventTypes(id)).toEqual(expect.arrayContaining(['order.scheduled', 'order.rescheduled']))
    expect((await message(`${id}_delivery_confirmation_2`))?.status).toBe('sent')

    const old = await openLink('POST', link(id, 1), 'confirm')
    expect(old.html).toContain('This schedule was updated')
    expect((await getOrder(id)).status).toBe('awaiting_confirmation')
  })

  it('Linde: fulfilledBy linde, no assigned user', async () => {
    const id = await releasedOrder()
    await schedule(id, { assignee: 'linde' })
    const o = await getOrder(id)
    expect(o.fulfilledBy).toBe('linde')
    expect(o.schedule.assignedUid).toBeNull()
  })

  it('records a skipped email when there is no ordering contact (or they opted out)', async () => {
    await db.doc('v2_customers/c1/contacts/k1').update({ emailOptOut: true })
    const id = await releasedOrder()
    const res = await schedule(id)
    expect(res.email).toMatchObject({ status: 'skipped', to: null })
    expect((await message(`${id}_delivery_confirmation_1`))?.error).toMatch(/No ordering contact/)
  })

  it('rejects drivers, past dates, unknown assignees, drafts and delivered orders', async () => {
    const id = await releasedOrder()
    expect(await statusOf(schedule(id, {}, driver))).toBe('PERMISSION_DENIED')
    expect(await statusOf(schedule(id, { date: addDays(TODAY, -1) }))).toBe('INVALID_ARGUMENT')
    expect(await statusOf(schedule(id, { assignee: 'no-such-user' }))).toBe('INVALID_ARGUMENT')
    expect(await statusOf(schedule(id, { window: 'evening' }))).toBe('INVALID_ARGUMENT')
    const draft = await call<OrderMutationResponse>('createOrder', { requestId: rid('d'), customerId: 'c1', locationId: 'l1', lines: [{ productId: 'p-std', qty: 1 }] }, staff)
    expect(await statusOf(schedule(draft.orderId))).toBe('FAILED_PRECONDITION')
  })
})

// ── Step 3: confirmation ────────────────────────────────────────────────────

describe('orderLink (public confirmation page)', () => {
  it('GET shows a branded page with a POST button and changes nothing', async () => {
    const id = await releasedOrder()
    await schedule(id)
    const page = await openLink('GET', link(id, 1), 'confirm')
    expect(page.status).toBe(200)
    expect(page.html).toContain('OHIO GAS SUPPLY')
    expect(page.html).toContain('<form method="post"')
    expect(page.headers.get('cache-control')).toBe('no-store')
    expect((await getOrder(id)).status).toBe('awaiting_confirmation')
  })

  it('POST confirm → scheduled; the link is single use', async () => {
    const id = await releasedOrder()
    await schedule(id)
    const first = await openLink('POST', link(id, 1), 'confirm')
    expect(first.html).toContain('Delivery confirmed. Thank you!')
    const o = await getOrder(id)
    expect(o.status).toBe('scheduled')
    expect(o.confirmation).toMatchObject({ state: 'confirmed', respondedBy: 'customer', scheduleVersion: 1 })

    const second = await openLink('POST', link(id, 1), 'confirm')
    expect(second.html).toContain('already confirmed')
    const change = await openLink('POST', link(id, 1), 'change', 'Actually Friday')
    expect(change.html).not.toContain('<form')
    expect((await getOrder(id)).confirmation?.state).toBe('confirmed')
    expect((await eventTypes(id)).filter((t) => t.startsWith('confirmation.'))).toEqual(['confirmation.confirmed'])
  })

  it('POST change → change_requested with the note, and staff are emailed once', async () => {
    const id = await releasedOrder()
    await schedule(id)
    const res = await openLink('POST', link(id, 1), 'change', 'Friday afternoon please')
    expect(res.html).toContain('we got your request')
    const o = await getOrder(id)
    expect(o.status).toBe('awaiting_confirmation')
    expect(o.confirmation).toMatchObject({ state: 'change_requested', note: 'Friday afternoon please' })
    const staffMsg = await message(`${id}_change_request_1`)
    // The assigned driver's email (the customer has no account owner).
    expect(staffMsg).toMatchObject({ template: 'change_request', status: 'sent', to: 'it-driver@example.test' })

    await openLink('POST', link(id, 1), 'change', 'again')
    expect((await db.collection('v2_messages').where('template', '==', 'change_request').get()).size).toBe(1)
  })

  it('rejects forged and garbage tokens with a 400 page', async () => {
    const id = await releasedOrder()
    await schedule(id)
    const forged = signLinkToken({ orderId: id, version: 1 }, 'wrong-key')
    const res = await openLink('POST', forged, 'confirm')
    expect(res.status).toBe(400)
    expect(res.html).toContain('This link is not valid')
    expect((await openLink('GET', 'garbage', 'confirm')).status).toBe(400)
    expect((await getOrder(id)).status).toBe('awaiting_confirmation')
  })
})

describe('confirmByPhone', () => {
  it('staff mark a pending order confirmed by phone (verbal)', async () => {
    const id = await releasedOrder()
    await schedule(id)
    const res = await call<OrderActionResponse>('confirmByPhone', { requestId: rid('p'), orderId: id, note: 'Spoke to Pat' }, staff)
    expect(res).toMatchObject({ status: 'scheduled', replayed: false })
    expect((await getOrder(id)).confirmation).toMatchObject({ state: 'verbal', respondedBy: 'it-staff', note: 'Spoke to Pat' })
    expect(await eventTypes(id)).toContain('confirmation.verbal')
    // The customer's link now only reports the answer.
    expect((await openLink('POST', link(id, 1), 'confirm')).html).toContain('already confirmed')
  })

  it('drivers cannot, and only awaiting_confirmation orders can be confirmed', async () => {
    const id = await releasedOrder()
    expect(await statusOf(call('confirmByPhone', { requestId: rid('p'), orderId: id }, staff))).toBe('FAILED_PRECONDITION')
    await schedule(id)
    expect(await statusOf(call('confirmByPhone', { requestId: rid('p'), orderId: id }, driver))).toBe('PERMISSION_DENIED')
  })
})

describe('confirmation sweep (hourly)', () => {
  let sweep: (nowMs: number) => Promise<{ reminded: string[]; flagged: string[] }>
  beforeAll(async () => {
    sweep = (await import('../src/confirmations')).runConfirmationSweep
  })

  it('reminds once after 24h, flags no_response after 48h, and leaves answered orders alone', async () => {
    const pending = await releasedOrder()
    const answered = await releasedOrder()
    await schedule(pending)
    await schedule(answered)
    await openLink('POST', link(answered, 1), 'confirm')
    const sentAt = (await getOrder(pending)).confirmation?.requestedAt as unknown as Timestamp
    const t0 = sentAt.toMillis()

    expect((await sweep(t0 + 23 * 3600_000)).reminded).toEqual([])

    const r1 = await sweep(t0 + 25 * 3600_000)
    expect(r1.reminded).toEqual([pending])
    expect(await message(`${pending}_reminder_1`)).toMatchObject({ template: 'reminder', status: 'sent', to: 'pat@acme.test' })
    expect((await message(`${pending}_reminder_1`))?.subject).toMatch(/^Reminder: please confirm/)
    expect((await getOrder(pending)).confirmation?.remindedAt).toBeTruthy()

    const r2 = await sweep(t0 + 26 * 3600_000)
    expect(r2.reminded).toEqual([])
    expect((await db.collection('v2_messages').where('template', '==', 'reminder').get()).size).toBe(1)

    const r3 = await sweep(t0 + 49 * 3600_000)
    expect(r3.flagged).toEqual([pending])
    expect((await getOrder(pending)).confirmation?.state).toBe('no_response')
    expect((await getOrder(answered)).confirmation?.state).toBe('confirmed')
    expect(await eventTypes(pending)).toEqual(expect.arrayContaining(['confirmation.reminder_sent', 'confirmation.no_response']))

    // A no_response order can still be confirmed by the customer's link.
    expect((await openLink('POST', link(pending, 1), 'confirm')).html).toContain('Delivery confirmed')
  })

  it('never reminds about an older schedule version', async () => {
    const id = await releasedOrder()
    await schedule(id)
    const t0 = ((await getOrder(id)).confirmation?.requestedAt as unknown as Timestamp).toMillis()
    await schedule(id, { window: 'afternoon' })
    // Pretend v2 was sent long ago too, then sweep: the reminder is for v2 only.
    await db.doc(`v2_orders/${id}`).update({ 'confirmation.requestedAt': Timestamp.fromMillis(t0) })
    await sweep(t0 + 25 * 3600_000)
    expect(await message(`${id}_reminder_1`)).toBeUndefined()
    expect((await message(`${id}_reminder_2`))?.status).toBe('sent')
  })
})

// ── Step 4: delivery ────────────────────────────────────────────────────────

const delivery = (orderId: string, extra: Record<string, unknown> = {}, token = driver, requestId = rid('dl')) =>
  call<OrderActionResponse>(
    'recordDelivery',
    {
      requestId,
      orderId,
      outcome: 'delivered',
      lines: [{ index: 0, deliveredQty: 2 }, { index: 1, deliveredQty: 1 }],
      assets: [{ assetTypeId: 'cyl-300', delivered: 3, returned: 2 }],
      notes: null,
      ...extra,
    },
    token,
  )

async function scheduledOrder(): Promise<string> {
  const id = await releasedOrder()
  await schedule(id)
  await openLink('POST', link(id, 1), 'confirm')
  return id
}

describe('recordDelivery', () => {
  it('the assigned driver records it: quantities, ledger (+ drop-off, − pick-up), balances, status, email', async () => {
    const id = await scheduledOrder()
    const res = await delivery(id, { bolPhoto: { contentType: 'image/jpeg', base64: JPEG }, signature: { contentType: 'image/png', base64: PNG } })
    expect(res).toMatchObject({ status: 'delivered_needs_review', replayed: false })
    expect(res.email).toMatchObject({ status: 'sent', to: 'pat@acme.test' })

    const o = await getOrder(id)
    expect(o.status).toBe('delivered_needs_review')
    expect(o.exception).toEqual({ active: false, reason: null })
    expect(o.lines.map((l) => [l.qty, l.deliveredQty ?? null, l.isDeliveryFee])).toEqual([
      [2, 2, false],
      [1, 1, false],
      [1, null, true],
    ])
    expect(o.totals.totalCents).toBe(10000 + 4000 + 3450) // money unchanged by delivery
    expect(o.assetMoves).toEqual([{ assetTypeId: 'cyl-300', delivered: 3, returned: 2 }])
    expect(o.delivery).toMatchObject({ outcome: 'delivered', recordedBy: 'it-driver', deliveredOn: TODAY })
    expect(o.delivery?.bolPath).toMatch(new RegExp(`^v2/orders/${id}/delivery/.+-bol\\.jpg$`))
    expect(o.delivery?.signaturePath).toMatch(/-signature\.png$/)

    const moves = (await db.collection('v2_assetMovements').where('orderId', '==', id).get()).docs.map((d) => ({ id: d.id, ...(d.data() as AssetMovement) }))
    expect(moves.map((m) => [m.id, m.qty, m.reason, m.businessDate]).sort()).toEqual([
      [`${id}_cyl-300_delivery`, 3, 'delivery', TODAY],
      [`${id}_cyl-300_return`, -2, 'return', TODAY],
    ])
    const balance = await eventually(async () => {
      const b = await db.doc('v2_assetBalances/c1_l1_cyl-300').get()
      return b.exists && b.get('qty') === 1 ? b.get('qty') : undefined
    })
    expect(balance).toBe(1)

    expect(await eventTypes(id)).toContain('order.delivered')
    expect(await message(`${id}_delivered_1`)).toMatchObject({ template: 'delivered', status: 'sent' })
    expect((await message(`${id}_delivered_1`))?.subject).toBe(`Delivery summary for ${o.number}: Delivered`)

    const file = await call<GetDeliveryFileResponse>('getDeliveryFile', { orderId: id, kind: 'bol' }, staff)
    expect(file).toEqual({ contentType: 'image/jpeg', base64: JPEG })
    expect((await call<GetDeliveryFileResponse>('getDeliveryFile', { orderId: id, kind: 'signature' }, driver)).base64).toBe(PNG)
    expect(await statusOf(call('getDeliveryFile', { orderId: id, kind: 'bol' }, otherDriver))).toBe('PERMISSION_DENIED')
  })

  it('is idempotent: a retry writes no second movement and sends no second email', async () => {
    const id = await scheduledOrder()
    const requestId = rid('same')
    await delivery(id, {}, driver, requestId)
    const again = await delivery(id, {}, driver, requestId)
    expect(again.replayed).toBe(true)
    expect((await db.collection('v2_assetMovements').where('orderId', '==', id).get()).size).toBe(2)
    expect((await db.collection('v2_messages').where('template', '==', 'delivered').get()).size).toBe(1)
    // A different request on an already-delivered order is refused.
    expect(await statusOf(delivery(id))).toBe('FAILED_PRECONDITION')
  })

  it('partial / unable / follow_up set the exception; unable allows pick-ups only', async () => {
    const id = await scheduledOrder()
    await delivery(id, {
      outcome: 'unable',
      notes: 'Gate locked',
      lines: [{ index: 0, deliveredQty: 0 }, { index: 1, deliveredQty: 0 }],
      assets: [{ assetTypeId: 'cyl-300', delivered: 0, returned: 1 }],
    })
    const o = await getOrder(id)
    expect(o.exception).toEqual({ active: true, reason: 'Unable to deliver: Gate locked' })
    expect(o.status).toBe('delivered_needs_review')
    const moves = await db.collection('v2_assetMovements').where('orderId', '==', id).get()
    expect(moves.docs.map((d) => d.get('qty'))).toEqual([-1])
  })

  it('an admin records a Linde run (no assigned user), back-dated', async () => {
    const id = await releasedOrder()
    await schedule(id, { assignee: 'linde' })
    const yesterday = addDays(TODAY, -1)
    await delivery(id, { deliveredOn: yesterday }, admin)
    expect((await getOrder(id)).delivery?.deliveredOn).toBe(yesterday)
    const moves = await db.collection('v2_assetMovements').where('orderId', '==', id).get()
    expect(moves.docs.every((d) => d.get('businessDate') === yesterday)).toBe(true)
  })

  it('rejects other drivers, invalid input, unknown asset types, bad files and unscheduled orders', async () => {
    const id = await scheduledOrder()
    expect(await statusOf(delivery(id, {}, otherDriver))).toBe('PERMISSION_DENIED')
    expect(await statusOf(delivery(id, { lines: [{ index: 0, deliveredQty: 2 }] }))).toBe('INVALID_ARGUMENT')
    expect(await statusOf(delivery(id, { outcome: 'partial' }))).toBe('INVALID_ARGUMENT') // notes required
    expect(await statusOf(delivery(id, { assets: [{ assetTypeId: 'nope', delivered: 1, returned: 0 }] }))).toBe('INVALID_ARGUMENT')
    expect(await statusOf(delivery(id, { bolPhoto: { contentType: 'image/jpeg', base64: PNG } }))).toBe('INVALID_ARGUMENT')
    expect(await statusOf(delivery(id, { deliveredOn: TOMORROW }))).toBe('INVALID_ARGUMENT')
    expect((await getOrder(id)).status).toBe('scheduled')
    expect((await db.collection('v2_assetMovements').get()).size).toBe(0)

    const unscheduled = await releasedOrder()
    expect(await statusOf(delivery(unscheduled, {}, staff))).toBe('FAILED_PRECONDITION')
  })
})

// ── Step 5: review ──────────────────────────────────────────────────────────

describe('reviewDelivery and markReadyToBill', () => {
  it('corrects quantities and counts with a reason, keeps originals in the event, appends an adjustment', async () => {
    const id = await scheduledOrder()
    await delivery(id)
    const review = (body: Record<string, unknown>, token = staff) =>
      call<ReviewDeliveryResponse>('reviewDelivery', { requestId: rid('rv'), orderId: id, ...body }, token)

    expect(await statusOf(review({ lines: [{ index: 0, deliveredQty: 1 }], reason: '' }))).toBe('INVALID_ARGUMENT')
    expect(await statusOf(review({ lines: [{ index: 0, deliveredQty: 1 }], reason: 'x' }, driver))).toBe('PERMISSION_DENIED')

    const unchanged = await review({ lines: [{ index: 0, deliveredQty: 2 }], reason: 'Checked' })
    expect(unchanged.changed).toBe(false)

    const res = await review({
      lines: [{ index: 0, deliveredQty: 1 }],
      assets: [{ assetTypeId: 'cyl-300', delivered: 3, returned: 3 }],
      reason: 'BOL shows 3 empties picked up and 1 Argon',
    })
    expect(res).toMatchObject({ changed: true, status: 'delivered_needs_review' })
    const o = await getOrder(id)
    expect(o.lines[0]).toMatchObject({ qty: 2, deliveredQty: 1 })
    expect(o.assetMoves).toEqual([{ assetTypeId: 'cyl-300', delivered: 3, returned: 3 }])

    const ev = (await db.collection(`v2_orders/${id}/events`).where('type', '==', 'order.review_corrected').get()).docs[0]?.data()
    expect(ev?.reason).toBe('BOL shows 3 empties picked up and 1 Argon')
    expect(ev?.before).toMatchObject({ lines: [{ index: 0, deliveredQty: 2 }], assetMoves: [{ assetTypeId: 'cyl-300', delivered: 3, returned: 2 }] })
    expect(ev?.after).toMatchObject({ lines: [{ index: 0, deliveredQty: 1 }] })

    // Ledger: originals untouched, one −1 adjustment on the delivery date.
    const moves = (await db.collection('v2_assetMovements').where('orderId', '==', id).get()).docs.map((d) => d.data() as AssetMovement)
    expect(moves.map((m) => [m.reason, m.qty]).sort()).toEqual([['adjustment', -1], ['delivery', 3], ['return', -2]])
    expect(moves.find((m) => m.reason === 'adjustment')?.businessDate).toBe(TODAY)
    await eventually(async () => ((await db.doc('v2_assetBalances/c1_l1_cyl-300').get()).get('qty') === 0 ? true : undefined))
  })

  it('ready to bill: an exception needs a resolution note, which clears it', async () => {
    const id = await scheduledOrder()
    await delivery(id, { outcome: 'partial', notes: 'Short one CO2', lines: [{ index: 0, deliveredQty: 2 }, { index: 1, deliveredQty: 0 }] })
    const ready = (body: Record<string, unknown> = {}, token = staff) =>
      call<OrderActionResponse>('markReadyToBill', { requestId: rid('rb'), orderId: id, ...body }, token)

    expect(await statusOf(ready({}, driver))).toBe('PERMISSION_DENIED')
    expect(await statusOf(ready())).toBe('INVALID_ARGUMENT')
    const res = await ready({ resolution: 'Customer agreed to bill delivered qty only' })
    expect(res.status).toBe('ready_to_bill')
    const o = await getOrder(id)
    expect(o.status).toBe('ready_to_bill')
    expect(o.exception).toEqual({ active: false, reason: null })
    expect(o.readyToBill?.approvedBy).toBe('it-staff')
    expect(await eventTypes(id)).toContain('order.ready_to_bill')

    // Once ready to bill, the delivery can no longer be corrected or re-marked.
    expect(await statusOf(call('reviewDelivery', { requestId: rid('rv'), orderId: id, lines: [{ index: 0, deliveredQty: 1 }], reason: 'late' }, staff))).toBe('FAILED_PRECONDITION')
    expect(await statusOf(ready({ resolution: 'again' }))).toBe('FAILED_PRECONDITION')
  })
})
