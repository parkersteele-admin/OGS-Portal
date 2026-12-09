/** Auth, validation and error mapping shared by the v2 callables. */
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https'
import {
  isBusinessDate,
  MoneyError,
  PricingError,
  REQUEST_ID_PATTERN,
  RentError,
  type AppRole,
  type BusinessDate,
  type PricingErrorCode,
} from '@ogs/shared'
import { isAppRole, ROLE_CLAIM } from '../roles'

export interface Actor {
  uid: string
  role: AppRole
}

/** Role comes from the appRole custom claim only. */
export function requireRole(request: CallableRequest, allowed: readonly AppRole[]): Actor {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.')
  const role = request.auth.token[ROLE_CLAIM]
  if (!isAppRole(role) || !allowed.includes(role)) {
    throw new HttpsError('permission-denied', `This action requires one of: ${allowed.join(', ')}.`)
  }
  return { uid: request.auth.uid, role }
}

export function asRecord(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpsError('invalid-argument', 'Request body must be an object.')
  }
  return data as Record<string, unknown>
}

export function requireRequestId(value: unknown): string {
  if (typeof value !== 'string' || !REQUEST_ID_PATTERN.test(value)) {
    throw new HttpsError('invalid-argument', 'requestId must be 8-128 characters of A-Z, a-z, 0-9, _ or -.')
  }
  return value
}

/** A Firestore document id supplied by the client. */
export function requireId(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 128 || value.includes('/') || value === '.' || value === '..') {
    throw new HttpsError('invalid-argument', `${field} must be a valid document id.`)
  }
  return value
}

export function optionalId(value: unknown, field: string): string | undefined {
  return value === undefined ? undefined : requireId(value, field)
}

export function requireDate(value: unknown, field: string): BusinessDate {
  if (!isBusinessDate(value)) throw new HttpsError('invalid-argument', `${field} must be a YYYY-MM-DD date.`)
  return value
}

export function optionalNullableDate(value: unknown, field: string): BusinessDate | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  return requireDate(value, field)
}

export function optionalNote(value: unknown, field: string, max = 2000): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string' || value.length > max) {
    throw new HttpsError('invalid-argument', `${field} must be a string of at most ${max} characters.`)
  }
  return value.trim() || null
}

export function requireEnum<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new HttpsError('invalid-argument', `${field} must be one of: ${allowed.join(', ')}.`)
  }
  return value as T
}

const PRICING_PERMISSION: readonly PricingErrorCode[] = ['override-not-allowed']
const PRICING_PRECONDITION: readonly PricingErrorCode[] = ['inactive-product', 'no-price', 'delivery-fee-misconfigured']

/** Maps domain errors to HttpsError; rethrows anything else unchanged. */
export function toHttpsError(error: unknown): never {
  if (error instanceof HttpsError) throw error
  if (error instanceof PricingError) {
    const code = PRICING_PERMISSION.includes(error.code)
      ? 'permission-denied'
      : PRICING_PRECONDITION.includes(error.code)
        ? 'failed-precondition'
        : 'invalid-argument'
    throw new HttpsError(code, error.message, { reason: error.code })
  }
  if (error instanceof RentError || error instanceof MoneyError) {
    throw new HttpsError('invalid-argument', error.message)
  }
  throw error
}
