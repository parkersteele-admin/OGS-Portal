/** listAppUsers (admin + staff): users holding an appRole, for pickers (e.g. account owner) and event timelines. */
import { ENFORCE_APP_CHECK } from './runtime'
import { onCall } from 'firebase-functions/v2/https'
import type { AppUser, ListAppUsersResponse } from '@ogs/shared'
import { adminAuth } from './admin'
import { requireRole } from './lib/callable'
import { isAppRole, ROLE_CLAIM } from './roles'

export const listAppUsers = onCall({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request): Promise<ListAppUsersResponse> => {
  requireRole(request, ['admin', 'staff'])
  const users: AppUser[] = []
  let pageToken: string | undefined
  do {
    const page = await adminAuth.listUsers(1000, pageToken)
    for (const u of page.users) {
      const role = u.customClaims?.[ROLE_CLAIM]
      if (!isAppRole(role)) continue
      users.push({ uid: u.uid, email: u.email ?? null, displayName: u.displayName ?? null, role, disabled: u.disabled })
    }
    pageToken = page.pageToken
  } while (pageToken)
  users.sort((a, b) => (a.displayName ?? a.email ?? a.uid).localeCompare(b.displayName ?? b.email ?? b.uid))
  return { users }
})
