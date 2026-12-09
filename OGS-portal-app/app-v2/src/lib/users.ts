/** App users (admin/staff/driver) for pickers and timelines; fetched once per session. */
import { useEffect, useState } from 'react'
import type { AppUser } from '@ogs/shared'
import { listAppUsers } from './functions'

let cache: Promise<AppUser[]> | null = null

function load(): Promise<AppUser[]> {
  cache ??= listAppUsers()
    .then((r) => r.users)
    .catch((e: unknown) => {
      cache = null
      throw e
    })
  return cache
}

export function useAppUsers(enabled = true): { users: AppUser[]; byUid: Map<string, AppUser>; failed: boolean } {
  const [users, setUsers] = useState<AppUser[]>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let live = true
    load()
      .then((u) => live && setUsers(u))
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [enabled])
  return { users, byUid: new Map(users.map((u) => [u.uid, u])), failed }
}

export function userLabel(user: AppUser | undefined, fallbackUid: string | null): string {
  if (user) return user.displayName ?? user.email ?? user.uid
  return fallbackUid ? 'Unknown user' : 'Not set'
}
