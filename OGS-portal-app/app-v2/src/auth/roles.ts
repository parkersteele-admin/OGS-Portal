/**
 * App roles. Source of truth: the `appRole` custom claim on the ID token,
 * written only by the setUserRole callable (functions-v2/src/setUserRole.ts).
 * The role list lives in @ogs/shared (also used by functions-v2); keep
 * firestore.rules (isApp* helpers) in step with it.
 */
import { APP_ROLES, type AppRole } from '@ogs/shared'

export { APP_ROLES, type AppRole }
export const ROLE_CLAIM = 'appRole'

export function parseAppRole(claims: Record<string, unknown>): AppRole | null {
  const value = claims[ROLE_CLAIM]
  return typeof value === 'string' && (APP_ROLES as readonly string[]).includes(value)
    ? (value as AppRole)
    : null
}

export const ROLE_LABELS: Record<AppRole, string> = {
  admin: 'Admin',
  staff: 'Staff',
  driver: 'Driver',
}
