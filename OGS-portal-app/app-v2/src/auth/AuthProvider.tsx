import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  onIdTokenChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth'
import { getFirebase } from '../lib/firebase'
import { AuthContext, type AuthContextValue, type AuthState } from './authContext'
import { parseAppRole } from './roles'

async function stateFor(user: User, forceRefresh = false): Promise<AuthState> {
  const token = await user.getIdTokenResult(forceRefresh)
  return { status: 'signedIn', user, role: parseAppRole(token.claims) }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(() => {
    try {
      getFirebase()
      return { status: 'loading' }
    } catch (error) {
      return { status: 'error', error: error as Error }
    }
  })

  useEffect(() => {
    let auth
    try {
      auth = getFirebase().auth
    } catch {
      return undefined
    }
    // onIdTokenChanged (not onAuthStateChanged) so claim refreshes propagate.
    // `seq` drops results from an earlier event that resolve after a newer one.
    let seq = 0
    return onIdTokenChanged(auth, (user) => {
      const current = ++seq
      if (!user) {
        setState({ status: 'signedOut' })
        return
      }
      stateFor(user).then(
        (next) => {
          if (current === seq) setState(next)
        },
        (error: unknown) => {
          if (current === seq) {
            setState({ status: 'error', error: error instanceof Error ? error : new Error(String(error)) })
          }
        },
      )
    })
  }, [])

  const refreshClaims = useCallback(async () => {
    const user = getFirebase().auth.currentUser
    if (!user) return
    setState(await stateFor(user, true))
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(getFirebase().auth, email.trim(), password)
  }, [])

  const sendPasswordReset = useCallback(async (email: string) => {
    await sendPasswordResetEmail(getFirebase().auth, email.trim())
  }, [])

  const signOut = useCallback(async () => {
    await firebaseSignOut(getFirebase().auth)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ state, refreshClaims, signIn, sendPasswordReset, signOut }),
    [state, refreshClaims, signIn, sendPasswordReset, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
