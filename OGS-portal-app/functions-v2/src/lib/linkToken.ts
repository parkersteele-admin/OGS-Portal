/**
 * Signed links for the customer's Confirm / Request change buttons.
 *
 * token = base64url(JSON {o: orderId, v: scheduleVersion, e: expiry (unix s)}) "." base64url(HMAC-SHA256)
 *
 * The token names one order and one schedule version. Rescheduling bumps the
 * version, so every older link resolves to "this schedule was updated".
 * Single use is enforced by the order itself: once a response is recorded for
 * a version, the link only shows that response (see confirmations.ts).
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

export const LINK_TTL_DAYS = 30

export interface LinkClaims {
  orderId: string
  version: number
}

const b64url = (buf: Buffer) => buf.toString('base64url')

function mac(payload: string, key: string): Buffer {
  return createHmac('sha256', key).update(`ogs-v2-link.${payload}`).digest()
}

export function signLinkToken(claims: LinkClaims, key: string, nowMs: number = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + LINK_TTL_DAYS * 86_400
  const payload = b64url(Buffer.from(JSON.stringify({ o: claims.orderId, v: claims.version, e: exp })))
  return `${payload}.${b64url(mac(payload, key))}`
}

export type VerifyResult = { ok: true; claims: LinkClaims } | { ok: false; reason: 'invalid' | 'expired' }

export function verifyLinkToken(token: unknown, key: string, nowMs: number = Date.now()): VerifyResult {
  if (typeof token !== 'string' || token.length > 1024) return { ok: false, reason: 'invalid' }
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'invalid' }
  const [payload, sig] = parts as [string, string]
  const expected = mac(payload, key)
  const given = Buffer.from(sig, 'base64url')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: 'invalid' }
  let data: { o?: unknown; v?: unknown; e?: unknown }
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as typeof data
  } catch {
    return { ok: false, reason: 'invalid' }
  }
  if (typeof data.o !== 'string' || !data.o || data.o.includes('/') || !Number.isSafeInteger(data.v) || !Number.isSafeInteger(data.e)) {
    return { ok: false, reason: 'invalid' }
  }
  if ((data.e as number) * 1000 < nowMs) return { ok: false, reason: 'expired' }
  return { ok: true, claims: { orderId: data.o, version: data.v as number } }
}
