import { describe, expect, it } from 'vitest'
import { parseAppRole } from './roles'

describe('parseAppRole', () => {
  it('reads only the appRole claim', () => {
    expect(parseAppRole({ appRole: 'admin' })).toBe('admin')
    expect(parseAppRole({ appRole: 'driver', role: 'admin' })).toBe('driver')
  })

  it('ignores the legacy portal role claim', () => {
    expect(parseAppRole({ role: 'admin' })).toBeNull()
  })

  it('rejects unknown values', () => {
    expect(parseAppRole({ appRole: 'dispatch' })).toBeNull()
    expect(parseAppRole({ appRole: 1 })).toBeNull()
    expect(parseAppRole({})).toBeNull()
  })
})
