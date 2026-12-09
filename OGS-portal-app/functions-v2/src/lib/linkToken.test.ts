import { describe, expect, it } from 'vitest'
import { LINK_TTL_DAYS, signLinkToken, verifyLinkToken } from './linkToken'

const KEY = 'test-key'
const NOW = Date.UTC(2026, 11, 9)

describe('link tokens', () => {
  it('round-trips the order id and schedule version', () => {
    const t = signLinkToken({ orderId: 'o1', version: 3 }, KEY, NOW)
    expect(verifyLinkToken(t, KEY, NOW)).toEqual({ ok: true, claims: { orderId: 'o1', version: 3 } })
  })

  it('rejects a token signed with another key, or edited in any way', () => {
    const t = signLinkToken({ orderId: 'o1', version: 3 }, KEY, NOW)
    expect(verifyLinkToken(t, 'other', NOW)).toEqual({ ok: false, reason: 'invalid' })
    const [payload, sig] = t.split('.') as [string, string]
    const forged = Buffer.from(JSON.stringify({ o: 'o1', v: 4, e: 9_999_999_999 })).toString('base64url')
    expect(verifyLinkToken(`${forged}.${sig}`, KEY, NOW).ok).toBe(false)
    expect(verifyLinkToken(`${payload}.${sig.slice(0, -2)}AA`, KEY, NOW).ok).toBe(false)
    expect(verifyLinkToken(`${payload}`, KEY, NOW).ok).toBe(false)
    expect(verifyLinkToken(null, KEY, NOW).ok).toBe(false)
    expect(verifyLinkToken('x'.repeat(2000), KEY, NOW).ok).toBe(false)
  })

  it(`expires after ${LINK_TTL_DAYS} days`, () => {
    const t = signLinkToken({ orderId: 'o1', version: 1 }, KEY, NOW)
    expect(verifyLinkToken(t, KEY, NOW + (LINK_TTL_DAYS * 86_400 - 1) * 1000).ok).toBe(true)
    expect(verifyLinkToken(t, KEY, NOW + (LINK_TTL_DAYS * 86_400 + 1) * 1000)).toEqual({ ok: false, reason: 'expired' })
  })

  it('a token for one version is not a token for another', () => {
    const v1 = signLinkToken({ orderId: 'o1', version: 1 }, KEY, NOW)
    const v2 = signLinkToken({ orderId: 'o1', version: 2 }, KEY, NOW)
    expect(v1).not.toBe(v2)
    expect(verifyLinkToken(v1, KEY, NOW)).toMatchObject({ claims: { version: 1 } })
  })
})
