import { describe, expect, it } from 'vitest'
import { isAppRole, mergeAppRole } from './roles'

describe('mergeAppRole', () => {
  it('adds appRole and keeps every other claim', () => {
    const existing = { role: 'dispatch', customerId: 'c1', companyId: 'co1' }
    expect(mergeAppRole(existing, 'staff')).toEqual({ ...existing, appRole: 'staff' })
  })

  it('replaces only appRole', () => {
    expect(mergeAppRole({ role: 'admin', appRole: 'driver' }, 'admin')).toEqual({ role: 'admin', appRole: 'admin' })
  })

  it('removes only appRole when role is null', () => {
    expect(mergeAppRole({ role: 'admin', appRole: 'admin' }, null)).toEqual({ role: 'admin' })
  })

  it('handles users with no claims', () => {
    expect(mergeAppRole(undefined, 'driver')).toEqual({ appRole: 'driver' })
  })

  it('does not mutate the input', () => {
    const existing = { role: 'admin' }
    mergeAppRole(existing, 'staff')
    expect(existing).toEqual({ role: 'admin' })
  })
})

describe('isAppRole', () => {
  it('accepts only the three app roles', () => {
    expect(['admin', 'staff', 'driver'].every(isAppRole)).toBe(true)
    expect(['dispatch', 'sales', 'customer', '', null, 1].some(isAppRole)).toBe(false)
  })
})
