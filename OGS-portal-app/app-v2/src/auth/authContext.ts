import { createContext, useContext } from 'react'
import type { User } from 'firebase/auth'
import type { AppRole } from './roles'

export type AuthState =
  | { status: 'loading' }
  | { status: 'error'; error: Error }
  | { status: 'signedOut' }
  | { status: 'signedIn'; user: User; role: AppRole | null }

export type AuthContextValue = {
  state: AuthState
  /** Force-refresh the ID token so a just-changed role claim takes effect. */
  refreshClaims: () => Promise<void>
  signIn: (email: string, password: string) => Promise<void>
  sendPasswordReset: (email: string) => Promise<void>
  signOut: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}

/** Convenience for components that only render when signed in. */
export function useSignedInUser() {
  const { state } = useAuth()
  if (state.status !== 'signedIn') throw new Error('useSignedInUser used while not signed in')
  return state
}
