import { describe, expect, it } from 'vitest'
import { SECTIONS, canAccess, landingPathFor, sectionsFor } from './sections'

describe('section access', () => {
  it('lands admin and staff on Orders', () => {
    expect(landingPathFor('admin')).toBe('/orders')
    expect(landingPathFor('staff')).toBe('/orders')
  })

  it('hides Customers and Billing from drivers', () => {
    const ids = sectionsFor('driver').map((s) => s.id)
    expect(ids).not.toContain('customers')
    expect(ids).not.toContain('billing')
    expect(ids).toContain('settings')
  })

  it('gives a user with no app role nothing', () => {
    expect(sectionsFor(null)).toEqual([])
    expect(SECTIONS.some((s) => canAccess(s, null))).toBe(false)
  })
})
