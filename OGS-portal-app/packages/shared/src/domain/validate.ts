/**
 * Input validation for the customer and catalog callables. The SAME functions
 * run in the browser (inline form errors) and in functions-v2 (the authority).
 * Each returns either the normalised value or a map of field → message.
 */
import { isBusinessDate, type BusinessDate } from '../dates'
import { isCents, type Cents } from '../money'
import {
  ASSET_OWNERS,
  CUSTOMER_STATUSES,
  PRODUCT_KINDS,
  type AssetOwner,
  type CustomerStatus,
  type DeliveryFeeSettings,
  type ProductKind,
} from '../types'

export type FieldErrors = Record<string, string>
export type Validated<T> = { ok: true; value: T } | { ok: false; errors: FieldErrors }

export const LIMITS = {
  name: 120,
  short: 80,
  id: 128,
  notes: 2000,
  priceNote: 500,
} as const

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const US_STATE = /^[A-Z]{2}$/
const ZIP = /^\d{5}(-\d{4})?$/

type Rec = Record<string, unknown>

/** Tiny collector so each validator reads as a list of fields. */
class Check {
  readonly errors: FieldErrors = {}
  private readonly raw: Rec
  constructor(raw: Rec) {
    this.raw = raw
  }

  text(field: string, max: number, required: true): string
  text(field: string, max: number, required?: boolean): string | null
  text(field: string, max: number, required = false): string | null {
    const v = this.raw[field]
    if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
      if (required) this.errors[field] = 'Required.'
      return required ? '' : null
    }
    if (typeof v !== 'string') {
      this.errors[field] = 'Must be text.'
      return null
    }
    const t = v.trim()
    if (t.length > max) this.errors[field] = `At most ${max} characters.`
    return t
  }

  bool(field: string, fallback = false): boolean {
    const v = this.raw[field]
    if (v === undefined || v === null) return fallback
    if (typeof v !== 'boolean') this.errors[field] = 'Must be true or false.'
    return v === true
  }

  oneOf<T extends string>(field: string, allowed: readonly T[]): T {
    const v = this.raw[field]
    if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) {
      this.errors[field] = `Choose one of: ${allowed.join(', ')}.`
      return allowed[0] as T
    }
    return v as T
  }

  cents(field: string, opts: { nullable?: boolean; positive?: boolean } = {}): Cents | null {
    const v = this.raw[field]
    if (v === undefined || v === null) {
      if (!opts.nullable) this.errors[field] = 'Required.'
      return null
    }
    if (!isCents(v) || v < 0) {
      this.errors[field] = 'Enter an amount in dollars and cents, not negative.'
      return null
    }
    if (opts.positive && v === 0) this.errors[field] = 'Must be more than $0.00.'
    return v
  }

  id(field: string, required: boolean): string | null {
    const v = this.raw[field]
    if (v === undefined || v === null || v === '') {
      if (required) this.errors[field] = 'Required.'
      return null
    }
    if (typeof v !== 'string' || v.length > LIMITS.id || v.includes('/')) {
      this.errors[field] = 'Invalid id.'
      return null
    }
    return v
  }

  date(field: string): BusinessDate {
    const v = this.raw[field]
    if (!isBusinessDate(v)) {
      this.errors[field] = 'Enter a valid date.'
      return ''
    }
    return v
  }

  result<T>(value: T): Validated<T> {
    return Object.keys(this.errors).length ? { ok: false, errors: this.errors } : { ok: true, value }
  }
}

function rec(raw: unknown): Rec {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Rec) : {}
}

// ── Customer ─────────────────────────────────────────────────────────────────

export interface CustomerInput {
  name: string
  status: CustomerStatus
  accountOwnerUid: string | null
  termsLabel: string | null
  deliveryFee: DeliveryFeeSettings
  notes: string | null
}

export function validateCustomerInput(raw: unknown): Validated<CustomerInput> {
  const r = rec(raw)
  const c = new Check(r)
  const name = c.text('name', LIMITS.name, true)
  const status = c.oneOf('status', CUSTOMER_STATUSES)
  const accountOwnerUid = c.id('accountOwnerUid', false)
  const termsLabel = c.text('termsLabel', LIMITS.short)
  const notes = c.text('notes', LIMITS.notes)

  const fee = new Check(rec(r.deliveryFee))
  const enabled = fee.bool('enabled')
  const amountCents = fee.cents('amountCents', { nullable: !enabled, positive: enabled }) ?? 0
  const qboItemId = fee.text('qboItemId', LIMITS.short, enabled)
  for (const [k, v] of Object.entries(fee.errors)) {
    c.errors[`deliveryFee.${k}`] = k === 'qboItemId' && v === 'Required.' ? 'Choose the delivery-fee product.' : v
  }

  return c.result({
    name,
    status,
    accountOwnerUid,
    termsLabel,
    deliveryFee: { enabled, amountCents, qboItemId: qboItemId || null },
    notes,
  })
}

// ── Contact ──────────────────────────────────────────────────────────────────

export interface ContactInput {
  name: string
  role: string | null
  email: string | null
  phone: string | null
  isOrdering: boolean
  isBilling: boolean
  emailOptOut: boolean
  optOutReason: string | null
}

export function validateContactInput(raw: unknown): Validated<ContactInput> {
  const c = new Check(rec(raw))
  const name = c.text('name', LIMITS.name, true)
  const role = c.text('role', LIMITS.short)
  const email = c.text('email', 254)
  if (email && !EMAIL.test(email)) c.errors.email = 'Enter a valid email address.'
  const phone = c.text('phone', 40)
  if (phone && phone.replace(/\D/g, '').length < 7) c.errors.phone = 'Enter a valid phone number.'
  const isOrdering = c.bool('isOrdering')
  const isBilling = c.bool('isBilling')
  const emailOptOut = c.bool('emailOptOut')
  const optOutReason = emailOptOut ? c.text('optOutReason', LIMITS.short) : null
  return c.result({ name, role, email: email?.toLowerCase() ?? null, phone, isOrdering, isBilling, emailOptOut, optOutReason })
}

// ── Location ─────────────────────────────────────────────────────────────────

export interface LocationInput {
  label: string
  street: string
  city: string
  state: string
  zip: string
  deliveryNotes: string | null
  active: boolean
}

export function validateLocationInput(raw: unknown): Validated<LocationInput> {
  const r = rec(raw)
  const c = new Check({ ...r, state: typeof r.state === 'string' ? r.state.trim().toUpperCase() : r.state })
  const label = c.text('label', LIMITS.short, true)
  const street = c.text('street', 200, true)
  const city = c.text('city', 100, true)
  const state = c.text('state', 2, true)
  if (state && !US_STATE.test(state)) c.errors.state = 'Use the 2-letter state code.'
  const zip = c.text('zip', 10, true)
  if (zip && !ZIP.test(zip)) c.errors.zip = 'Use a 5-digit ZIP code.'
  const deliveryNotes = c.text('deliveryNotes', LIMITS.notes)
  const active = c.bool('active', true)
  return c.result({ label, street, city, state, zip, deliveryNotes, active })
}

// ── Customer price ───────────────────────────────────────────────────────────

export interface CustomerPriceInput {
  productId: string
  /** null removes the customer price (the standard rate applies again). */
  unitPriceCents: Cents | null
  effectiveFrom: BusinessDate
  note: string | null
}

export function validateCustomerPriceInput(raw: unknown): Validated<CustomerPriceInput> {
  const c = new Check(rec(raw))
  const productId = c.id('productId', true) ?? ''
  const unitPriceCents = c.cents('unitPriceCents', { nullable: true })
  const effectiveFrom = c.date('effectiveFrom')
  const note = c.text('note', LIMITS.priceNote)
  return c.result({ productId, unitPriceCents, effectiveFrom, note })
}

// ── Product ──────────────────────────────────────────────────────────────────

export interface ProductInput {
  qboItemId: string | null
  name: string
  sku: string | null
  unit: string | null
  kind: ProductKind
  standardRateCents: Cents | null
  assetTypeId: string | null
  active: boolean
}

export function validateProductInput(raw: unknown): Validated<ProductInput> {
  const c = new Check(rec(raw))
  const qboItemId = c.text('qboItemId', 64)
  const name = c.text('name', LIMITS.name, true)
  const sku = c.text('sku', 64)
  const unit = c.text('unit', 32)
  const kind = c.oneOf('kind', PRODUCT_KINDS)
  const standardRateCents = c.cents('standardRateCents', { nullable: true })
  const assetTypeId = c.id('assetTypeId', false)
  const active = c.bool('active', true)
  return c.result({ qboItemId, name, sku, unit, kind, standardRateCents, assetTypeId, active })
}

// ── Asset type ───────────────────────────────────────────────────────────────

export interface AssetTypeInput {
  name: string
  dailyRateCents: Cents
  rentProductId: string | null
  owner: AssetOwner
  active: boolean
}

export function validateAssetTypeInput(raw: unknown): Validated<AssetTypeInput> {
  const c = new Check(rec(raw))
  const name = c.text('name', LIMITS.short, true)
  const dailyRateCents = c.cents('dailyRateCents') ?? 0
  const rentProductId = c.id('rentProductId', false)
  const owner = c.oneOf('owner', ASSET_OWNERS)
  const active = c.bool('active', true)
  return c.result({ name, dailyRateCents, rentProductId, owner, active })
}

/** Keys whose values differ (shallow, JSON comparison). Used for event before/after. */
export function changedKeys<T extends object>(before: Partial<T>, after: T): (keyof T)[] {
  return (Object.keys(after) as (keyof T)[]).filter(
    (k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null),
  )
}
