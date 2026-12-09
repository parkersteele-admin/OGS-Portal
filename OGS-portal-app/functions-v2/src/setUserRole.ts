/**
 * setUserRole — admin-only callable (v2 codebase, region us-east5).
 *
 * Sets or clears the `appRole` custom claim on a Firebase Auth user. Claims are
 * MERGED: every other claim already on the user (the legacy app's `role`,
 * `customerId`, `companyId`, ...) is read first and written back unchanged.
 * This function never replaces the claims object wholesale.
 *
 * Not to be confused with the legacy `setUserRole` (us-central1, codebase
 * "legacy"), which writes the legacy `role` claim. Function identity is
 * region + name, so the two are separate functions.
 *
 * Request:  { uid?: string; email?: string; role: 'admin' | 'staff' | 'driver' | null }
 *           Exactly one of uid / email. role null removes v2 app access.
 * Response: { uid, email, role, previousRole }
 *
 * The target user must refresh their ID token (sign out/in, or the app's
 * "Refresh access" button) before the new role takes effect client-side.
 */
import { ENFORCE_APP_CHECK } from './runtime'
import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { logger } from 'firebase-functions/v2'
import { adminAuth, db, FieldValue } from './admin'
import { MAX_CLAIMS_BYTES, ROLE_CLAIM, isAppRole, mergeAppRole, type AppRole } from './roles'

type SetUserRoleRequest = { uid?: unknown; email?: unknown; role?: unknown }

export const setUserRole = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
  const caller = request.auth
  if (!caller) {
    throw new HttpsError('unauthenticated', 'Sign in required.')
  }
  if (caller.token[ROLE_CLAIM] !== 'admin') {
    throw new HttpsError('permission-denied', 'Only admins can change roles.')
  }

  const data = (request.data ?? {}) as SetUserRoleRequest
  const uid = typeof data.uid === 'string' && data.uid.trim() ? data.uid.trim() : null
  const email = typeof data.email === 'string' && data.email.trim() ? data.email.trim().toLowerCase() : null
  if ((uid === null) === (email === null)) {
    throw new HttpsError('invalid-argument', 'Provide exactly one of uid or email.')
  }

  let role: AppRole | null
  if (data.role === null) {
    role = null
  } else if (isAppRole(data.role)) {
    role = data.role
  } else {
    throw new HttpsError('invalid-argument', 'role must be one of admin, staff, driver, or null.')
  }

  let target
  try {
    target = uid ? await adminAuth.getUser(uid) : await adminAuth.getUserByEmail(email as string)
  } catch {
    throw new HttpsError('not-found', 'No Firebase Auth user matches that uid/email.')
  }

  if (target.uid === caller.uid) {
    // Prevents an admin from locking the app out by demoting the last admin.
    throw new HttpsError('failed-precondition', 'You cannot change your own role.')
  }

  const previous = target.customClaims?.[ROLE_CLAIM]
  const previousRole = isAppRole(previous) ? previous : null
  const nextClaims = mergeAppRole(target.customClaims, role)

  if (JSON.stringify(nextClaims).length > MAX_CLAIMS_BYTES) {
    throw new HttpsError('failed-precondition', 'Resulting custom claims would exceed the 1000-byte limit.')
  }

  await adminAuth.setCustomUserClaims(target.uid, nextClaims)

  // Audit trail. v2_* collections are client-deny in firestore.rules; the
  // Admin SDK bypasses rules.
  await db.collection('v2_roleChanges').add({
    targetUid: target.uid,
    targetEmail: target.email ?? null,
    previousRole,
    role,
    changedByUid: caller.uid,
    changedByEmail: caller.token.email ?? null,
    changedAt: FieldValue.serverTimestamp(),
  })

  logger.info('setUserRole', { targetUid: target.uid, previousRole, role, changedByUid: caller.uid })

  return { uid: target.uid, email: target.email ?? null, role, previousRole }
})
