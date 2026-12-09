import { describe, expect, it } from 'vitest'
import {
  changedKeys,
  validateAssetTypeInput,
  validateContactInput,
  validateCustomerInput,
  validateCustomerPriceInput,
  validateLocationInput,
  validateProductInput,
} from './validate'

const customer = {
  name: '  Acme Welding ',
  status: 'active',
  accountOwnerUid: null,
  termsLabel: 'Net 30',
  deliveryFee: { enabled: true, amountCents: 3450, qboItemId: 'qbo-fee' },
  notes: '',
}

describe('validateCustomerInput', () => {
  it('normalises a valid customer', () => {
    const r = validateCustomerInput(customer)
    expect(r).toEqual({
      ok: true,
      value: {
        name: 'Acme Welding',
        status: 'active',
        accountOwnerUid: null,
        termsLabel: 'Net 30',
        deliveryFee: { enabled: true, amountCents: 3450, qboItemId: 'qbo-fee' },
        notes: null,
      },
    })
  })

  it('requires a name and a known status', () => {
    const r = validateCustomerInput({ ...customer, name: ' ', status: 'gone' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['name', 'status'])
  })

  it('an enabled delivery fee needs a positive integer amount and a fee item', () => {
    const r = validateCustomerInput({ ...customer, deliveryFee: { enabled: true, amountCents: 0, qboItemId: null } })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['deliveryFee.amountCents', 'deliveryFee.qboItemId'])
  })

  it('rejects fractional cents (no floating-point money)', () => {
    const r = validateCustomerInput({ ...customer, deliveryFee: { enabled: true, amountCents: 34.5, qboItemId: 'x' } })
    expect(r.ok).toBe(false)
  })

  it('a disabled fee keeps its stored amount and item but needs neither', () => {
    const r = validateCustomerInput({ ...customer, deliveryFee: { enabled: false, amountCents: null, qboItemId: null } })
    expect(r).toMatchObject({ ok: true, value: { deliveryFee: { enabled: false, amountCents: 0, qboItemId: null } } })
  })
})

describe('validateContactInput', () => {
  it('lower-cases email and drops the opt-out reason when not opted out', () => {
    const r = validateContactInput({ name: 'Pat', email: 'Pat@Example.com', isBilling: true, optOutReason: 'x' })
    expect(r).toMatchObject({ ok: true, value: { email: 'pat@example.com', isBilling: true, isOrdering: false, optOutReason: null } })
  })

  it('rejects a bad email or phone', () => {
    const r = validateContactInput({ name: 'Pat', email: 'nope', phone: '12' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['email', 'phone'])
  })
})

describe('validateLocationInput', () => {
  const loc = { label: 'Main', street: '1 Main St', city: 'Columbus', state: 'oh', zip: '43215', deliveryNotes: '', active: true }
  it('upper-cases the state and defaults notes to null', () => {
    expect(validateLocationInput(loc)).toMatchObject({ ok: true, value: { state: 'OH', deliveryNotes: null } })
  })
  it('rejects a bad state or ZIP, and notes over 2000 characters', () => {
    const r = validateLocationInput({ ...loc, state: 'Ohio', zip: '432', deliveryNotes: 'x'.repeat(2001) })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['deliveryNotes', 'state', 'zip'])
  })
})

describe('validateCustomerPriceInput', () => {
  it('accepts integer cents or null (remove)', () => {
    expect(validateCustomerPriceInput({ productId: 'p1', unitPriceCents: 4000, effectiveFrom: '2026-12-01' }).ok).toBe(true)
    expect(validateCustomerPriceInput({ productId: 'p1', unitPriceCents: null, effectiveFrom: '2026-12-01' }).ok).toBe(true)
  })
  it('rejects negative or fractional prices and bad dates', () => {
    expect(validateCustomerPriceInput({ productId: 'p1', unitPriceCents: -1, effectiveFrom: '2026-12-01' }).ok).toBe(false)
    expect(validateCustomerPriceInput({ productId: 'p1', unitPriceCents: 10.5, effectiveFrom: '2026-12-01' }).ok).toBe(false)
    expect(validateCustomerPriceInput({ productId: 'p1', unitPriceCents: 10, effectiveFrom: '12/01/2026' }).ok).toBe(false)
  })
})

describe('validateProductInput / validateAssetTypeInput', () => {
  it('accepts a product with no standard rate (price must then come from the customer)', () => {
    expect(validateProductInput({ name: 'Mix', kind: 'gas', standardRateCents: null })).toMatchObject({ ok: true, value: { active: true } })
  })
  it('rejects an unknown kind', () => {
    expect(validateProductInput({ name: 'Mix', kind: 'food' }).ok).toBe(false)
  })
  it('asset types need a daily rate and an owner of linde or ogs', () => {
    expect(validateAssetTypeInput({ name: 'Cage', dailyRateCents: 100, owner: 'ogs' }).ok).toBe(true)
    const r = validateAssetTypeInput({ name: 'Cage', owner: 'airgas' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['dailyRateCents', 'owner'])
  })
})

describe('changedKeys', () => {
  it('lists only fields whose values changed, comparing nested values', () => {
    expect(
      changedKeys(
        { name: 'A', status: 'active', deliveryFee: { enabled: true, amountCents: 1 } },
        { name: 'A', status: 'on_hold', deliveryFee: { enabled: true, amountCents: 2 } },
      ),
    ).toEqual(['status', 'deliveryFee'])
  })
})
