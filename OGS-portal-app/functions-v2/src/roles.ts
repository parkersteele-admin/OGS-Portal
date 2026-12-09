/**
 * Role claim helpers. The role list itself lives in @ogs/shared (APP_ROLES);
 * this file adds the server-only claim merge used by setUserRole.
 */
import { APP_ROLES, type AppRole } from '@ogs/shared'

export { APP_ROLES, type AppRole }
export const ROLE_CLAIM = 'appRole' as const

export function isAppRole(value: unknown): value is AppRole {
  return typeof value === 'string' && (APP_ROLES as readonly string[]).includes(value)
}

/** Firebase rejects custom claims whose JSON payload exceeds 1000 bytes. */
export const MAX_CLAIMS_BYTES = 1000

type Claims = Record<string, unknown>

/** Returns a new claims object with `appRole` set (or removed) and every other claim untouched. */
export function mergeAppRole(existing: Claims | undefined | null, role: AppRole | null): Claims {
  const next: Claims = { ...(existing ?? {}) }
  if (role === null) delete next[ROLE_CLAIM]
  else next[ROLE_CLAIM] = role
  return next
}
