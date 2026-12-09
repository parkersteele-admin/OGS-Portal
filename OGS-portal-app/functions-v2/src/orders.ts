/**
 * Order callables. All pricing and totals are computed here, server-side, from
 * v2_products, v2_customers/{id}/prices and the customer's deliveryFee.
 *
 *   createOrder      → new draft (doc id = requestId)
 *   updateOrderDraft → re-prices a draft
 *   releaseOrder     → draft → new; assigns the OGS-xxxxx number
 *   previewOrder     → read-only: the lines and totals createOrder would store
 *
 * Each validates the role claim (admin | staff), writes one event to
 * v2_orders/{id}/events/{requestId}, and is idempotent: a retry with the same
 * requestId finds that event and returns without writing again.
 */
import { ENFORCE_APP_CHECK } from './runtime'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { FieldValue, type DocumentReference, type Transaction } from 'firebase-admin/firestore'
import {
  buildOrderLines,
  COLLECTIONS,
  computeTotals,
  FULFILLED_BY,
  lineInputsFromStoredLines,
  MAX_ORDER_LINES,
  paths,
  SUBCOLLECTIONS,
  todayBusinessDate,
  type AppRole,
  type BusinessDate,
  type Customer,
  type CustomerSnapshot,
  type FulfilledBy,
  type LineInput,
  type Location,
  type Order,
  type OrderEvent,
  type OrderLine,
  type OrderMutationResponse,
  type PreviewOrderResponse,
  type OrderTotals,
  type PricingCustomerPrice,
  type PricingProduct,
  type Product,
} from '@ogs/shared'
import { db } from './admin'
import { nextOrderNumber } from './counters'
import {
  asRecord,
  optionalId,
  optionalNullableDate,
  requireEnum,
  requireId,
  requireRequestId,
  requireRole,
  toHttpsError,
  type Actor,
} from './lib/callable'

const ORDER_WRITERS: readonly AppRole[] = ['admin', 'staff']

// ── Input parsing ────────────────────────────────────────────────────────────

function parseLines(value: unknown): LineInput[] {
  if (!Array.isArray(value)) throw new HttpsError('invalid-argument', 'lines must be an array.')
  if (value.length > MAX_ORDER_LINES) throw new HttpsError('invalid-argument', `At most ${MAX_ORDER_LINES} lines.`)
  return value.map((raw, i) => {
    const line = asRecord(raw)
    const input: LineInput = { productId: requireId(line.productId, `lines[${i}].productId`), qty: line.qty as number }
    if (line.override !== undefined && line.override !== null) {
      const o = asRecord(line.override)
      input.override = { unitPriceCents: o.unitPriceCents as number, reason: typeof o.reason === 'string' ? o.reason : '' }
    }
    // Any client-sent price, priceSource or isDeliveryFee is ignored by design.
    return input
  })
}

function parseFulfilledBy(value: unknown): FulfilledBy | undefined {
  return value === undefined ? undefined : requireEnum(value, FULFILLED_BY, 'fulfilledBy')
}

// ── Pricing context (transaction reads) ─────────────────────────────────────

interface PricingContext {
  customer: Customer
  location: Location
  products: Map<string, PricingProduct>
  customerPrices: Map<string, PricingCustomerPrice>
}

async function loadPricingContext(
  tx: Transaction,
  customerId: string,
  locationId: string,
  inputs: readonly LineInput[],
): Promise<PricingContext> {
  const productIds = [...new Set(inputs.map((l) => l.productId))]
  const customerRef = db.doc(paths.customer(customerId))
  const locationRef = db.doc(paths.location(customerId, locationId))
  const productRefs = productIds.map((id) => db.doc(paths.product(id)))
  const priceRefs = productIds.map((id) => db.doc(paths.price(customerId, id)))

  const snaps = await tx.getAll(customerRef, locationRef, ...productRefs, ...priceRefs)
  const [customerSnap, locationSnap] = snaps
  if (!customerSnap?.exists) throw new HttpsError('not-found', `Customer ${customerId} not found.`)
  if (!locationSnap?.exists) throw new HttpsError('not-found', `Location ${locationId} not found for this customer.`)
  const location = locationSnap.data() as Location
  if (location.active === false) throw new HttpsError('failed-precondition', 'That delivery location is inactive.')

  const products = new Map<string, PricingProduct>()
  const customerPrices = new Map<string, PricingCustomerPrice>()
  productIds.forEach((id, i) => {
    const p = snaps[2 + i]
    if (p?.exists) {
      const d = p.data() as Product
      products.set(id, {
        id,
        name: d.name,
        qboItemId: d.qboItemId ?? null,
        kind: d.kind,
        standardRateCents: d.standardRateCents ?? null,
        active: d.active !== false,
      })
    }
    const price = snaps[2 + productIds.length + i]
    if (price?.exists) {
      const d = price.data() as { unitPriceCents: number; effectiveFrom: BusinessDate }
      customerPrices.set(id, { unitPriceCents: d.unitPriceCents, effectiveFrom: d.effectiveFrom })
    }
  })
  return { customer: customerSnap.data() as Customer, location, products, customerPrices }
}

function priceOrder(ctx: PricingContext, inputs: readonly LineInput[], pricingDate: BusinessDate, actor: Actor) {
  try {
    const lines = buildOrderLines({
      inputs,
      products: ctx.products,
      customerPrices: ctx.customerPrices,
      deliveryFee: ctx.customer.deliveryFee,
      pricingDate,
      actorRole: actor.role,
    })
    return { lines, totals: computeTotals(lines) }
  } catch (error) {
    return toHttpsError(error)
  }
}

function customerSnapshot(customer: Customer, location: Location): CustomerSnapshot {
  return {
    name: customer.name,
    locationLabel: location.label,
    address: `${location.street}, ${location.city}, ${location.state} ${location.zip}`,
  }
}

/** Prices are effective on the requested delivery date, else today (New York). */
function pricingDateFor(requestedDate: BusinessDate | null): BusinessDate {
  return requestedDate ?? todayBusinessDate()
}

// ── Events & responses ──────────────────────────────────────────────────────

function eventRef(orderRef: DocumentReference, requestId: string) {
  return orderRef.collection(SUBCOLLECTIONS.events).doc(requestId)
}

function event(
  type: string,
  actor: Actor,
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  reason: string | null = null,
): Omit<OrderEvent, 'at'> & { at: FieldValue } {
  return { type, actorUid: actor.uid, at: FieldValue.serverTimestamp(), before, after, reason }
}

function respond(orderId: string, order: Pick<Order, 'number' | 'status' | 'lines' | 'totals'>, replayed: boolean): OrderMutationResponse {
  return { orderId, number: order.number ?? null, status: order.status, lines: order.lines ?? [], totals: order.totals, replayed }
}

const pricedView = (o: { lines: OrderLine[]; totals: OrderTotals }) => ({ lines: o.lines, totals: o.totals })

// ── createOrder ──────────────────────────────────────────────────────────────

export const createOrder = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<OrderMutationResponse> => {
  const actor = requireRole(request, ORDER_WRITERS)
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const customerId = requireId(data.customerId, 'customerId')
  const locationId = requireId(data.locationId, 'locationId')
  const requestedDate = optionalNullableDate(data.requestedDate, 'requestedDate') ?? null
  const fulfilledBy = parseFulfilledBy(data.fulfilledBy) ?? 'ogs'
  const inputs = parseLines(data.lines)

  const orderRef = db.collection(COLLECTIONS.orders).doc(requestId)
  const evRef = eventRef(orderRef, requestId)

  return db.runTransaction(async (tx) => {
    const [orderSnap, evSnap] = await tx.getAll(orderRef, evRef)
    if (evSnap?.exists && orderSnap?.exists) return respond(orderRef.id, orderSnap.data() as Order, true)
    if (orderSnap?.exists) throw new HttpsError('already-exists', 'An order with this id already exists.')

    const ctx = await loadPricingContext(tx, customerId, locationId, inputs)
    const { lines, totals } = priceOrder(ctx, inputs, pricingDateFor(requestedDate), actor)

    const order: Order = {
      number: null,
      customerId,
      locationId,
      customerSnapshot: customerSnapshot(ctx.customer, ctx.location),
      source: 'app',
      fulfilledBy,
      status: 'draft',
      exception: { active: false, reason: null },
      requestedDate,
      schedule: { date: null, window: null, assignedUid: null, version: 0 },
      confirmation: null,
      lines,
      totals,
      assetMoves: [],
      delivery: null,
      readyToBill: null,
      billing: null,
    }
    tx.create(orderRef, order)
    tx.create(evRef, event('order.created', actor, null, { status: 'draft', customerId, locationId, ...pricedView(order) }))
    return respond(orderRef.id, order, false)
  })
})

// ── updateOrderDraft ─────────────────────────────────────────────────────────

export const updateOrderDraft = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<OrderMutationResponse> => {
  const actor = requireRole(request, ORDER_WRITERS)
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const orderId = requireId(data.orderId, 'orderId')
  const customerIdIn = optionalId(data.customerId, 'customerId')
  const locationIdIn = optionalId(data.locationId, 'locationId')
  const requestedDateIn = optionalNullableDate(data.requestedDate, 'requestedDate')
  const fulfilledByIn = parseFulfilledBy(data.fulfilledBy)
  const inputs = parseLines(data.lines)

  const orderRef = db.doc(paths.order(orderId))
  const evRef = eventRef(orderRef, requestId)

  return db.runTransaction(async (tx) => {
    const [orderSnap, evSnap] = await tx.getAll(orderRef, evRef)
    if (!orderSnap?.exists) throw new HttpsError('not-found', `Order ${orderId} not found.`)
    const current = orderSnap.data() as Order
    if (evSnap?.exists) return respond(orderId, current, true)
    if (current.status !== 'draft') throw new HttpsError('failed-precondition', `Order is ${current.status}; only drafts can be edited.`)

    const customerId = customerIdIn ?? current.customerId
    const locationId = locationIdIn ?? current.locationId
    if (!customerId || !locationId) throw new HttpsError('invalid-argument', 'customerId and locationId are required.')
    const requestedDate = requestedDateIn === undefined ? (current.requestedDate ?? null) : requestedDateIn
    const fulfilledBy = fulfilledByIn ?? current.fulfilledBy ?? 'ogs'

    const ctx = await loadPricingContext(tx, customerId, locationId, inputs)
    const { lines, totals } = priceOrder(ctx, inputs, pricingDateFor(requestedDate), actor)
    const patch = {
      customerId,
      locationId,
      customerSnapshot: customerSnapshot(ctx.customer, ctx.location),
      requestedDate,
      fulfilledBy,
      lines,
      totals,
    }
    tx.update(orderRef, patch)
    tx.create(
      evRef,
      event(
        'order.draft_updated',
        actor,
        { customerId: current.customerId, locationId: current.locationId, requestedDate: current.requestedDate ?? null, lines: current.lines ?? [], totals: current.totals ?? null },
        { customerId, locationId, requestedDate, lines, totals },
      ),
    )
    return respond(orderId, { ...current, ...patch }, false)
  })
})

// ── releaseOrder (draft → new) ───────────────────────────────────────────────

export const releaseOrder = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<OrderMutationResponse> => {
  const actor = requireRole(request, ORDER_WRITERS)
  const data = asRecord(request.data)
  const requestId = requireRequestId(data.requestId)
  const orderId = requireId(data.orderId, 'orderId')

  const orderRef = db.doc(paths.order(orderId))
  const evRef = eventRef(orderRef, requestId)

  return db.runTransaction(async (tx) => {
    const [orderSnap, evSnap] = await tx.getAll(orderRef, evRef)
    if (!orderSnap?.exists) throw new HttpsError('not-found', `Order ${orderId} not found.`)
    const current = orderSnap.data() as Partial<Order>
    if (evSnap?.exists) return respond(orderId, current as Order, true)
    if (current.status !== 'draft') throw new HttpsError('failed-precondition', `Order is ${current.status}; only drafts can be released.`)
    if (typeof current.customerId !== 'string' || typeof current.locationId !== 'string') {
      throw new HttpsError('failed-precondition', 'Draft is missing customerId or locationId.')
    }

    // Re-price from scratch: the draft may have been edited directly by a client,
    // so stored prices and totals are never trusted.
    const inputs = lineInputsFromStoredLines(current.lines)
    const requestedDate = current.requestedDate ?? null
    const ctx = await loadPricingContext(tx, current.customerId, current.locationId, inputs)
    const { lines, totals } = priceOrder(ctx, inputs, pricingDateFor(requestedDate), actor)
    const number = await nextOrderNumber(tx) // last read; also writes the counter

    const patch: Partial<Order> = {
      number,
      status: 'new',
      lines,
      totals,
      customerSnapshot: customerSnapshot(ctx.customer, ctx.location),
      requestedDate,
      // Drafts written directly by clients carry only the editable fields;
      // fill in the rest of the order shape on release.
      source: current.source ?? 'app',
      fulfilledBy: current.fulfilledBy ?? 'ogs',
      exception: current.exception ?? { active: false, reason: null },
      schedule: current.schedule ?? { date: null, window: null, assignedUid: null, version: 0 },
      confirmation: current.confirmation ?? null,
      assetMoves: current.assetMoves ?? [],
      delivery: current.delivery ?? null,
      readyToBill: current.readyToBill ?? null,
      billing: current.billing ?? null,
    }
    tx.update(orderRef, patch)
    tx.create(
      evRef,
      event('order.released', actor, { status: 'draft', totals: current.totals ?? null }, { status: 'new', number, ...pricedView({ lines, totals }) }),
    )
    return respond(orderId, { number, status: 'new', lines, totals }, false)
  })
})

// ── previewOrder (read-only) ─────────────────────────────────────────────────

/**
 * Prices a prospective order exactly as createOrder would, without writing.
 * The order form shows these lines and totals, so the browser never computes
 * a price or a total itself. Writes nothing, so it records no event.
 */
export const previewOrder = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<PreviewOrderResponse> => {
  const actor = requireRole(request, ORDER_WRITERS)
  const data = asRecord(request.data)
  const customerId = requireId(data.customerId, 'customerId')
  const locationId = requireId(data.locationId, 'locationId')
  const requestedDate = optionalNullableDate(data.requestedDate, 'requestedDate') ?? null
  const inputs = parseLines(data.lines)
  return db.runTransaction(
    async (tx) => {
      const ctx = await loadPricingContext(tx, customerId, locationId, inputs)
      return priceOrder(ctx, inputs, pricingDateFor(requestedDate), actor)
    },
    { readOnly: true },
  )
})

/** Exported for tests. */
export const __test = { parseLines }
