import type { ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { ErrorState, LoadingState, PermissionDenied } from '../components/states/states'
import { canAccess, type Section } from '../app/sections'
import { ConfigError } from '../lib/firebase'
import { useAuth } from './authContext'

/** Signed-in users with a valid app role (appRole claim) only. Everyone else is redirected or blocked. */
export function RequireAppUser() {
  const { state, refreshClaims, signOut } = useAuth()
  const location = useLocation()

  switch (state.status) {
    case 'loading':
      return <LoadingState fullScreen label="Checking your session" />
    case 'error':
      return (
        <ErrorState
          fullScreen
          title={state.error instanceof ConfigError ? 'App is not configured' : 'Could not start'}
          error={state.error}
          onRetry={() => window.location.reload()}
        />
      )
    case 'signedOut':
      return <Navigate to="/sign-in" replace state={{ from: location.pathname + location.search }} />
    case 'signedIn':
      if (state.role === null) {
        return (
          <PermissionDenied
            fullScreen
            title="No access"
            onRefresh={() => void refreshClaims()}
            onSignOut={() => void signOut()}
          >
            <p>
              {state.user.email ?? 'This account'} is signed in but has no role in this app. Ask an admin to grant you
              access, then tap Check again.
            </p>
          </PermissionDenied>
        )
      }
      return <Outlet />
  }
}

/** Per-section guard inside the shell. */
export function RequireSection({ section, children }: { section: Section; children: ReactNode }) {
  const { state, refreshClaims } = useAuth()
  const role = state.status === 'signedIn' ? state.role : null
  if (!canAccess(section, role)) {
    return <PermissionDenied onRefresh={() => void refreshClaims()} />
  }
  return children
}
