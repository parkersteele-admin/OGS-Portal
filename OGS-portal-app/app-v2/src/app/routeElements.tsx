import { Suspense, lazy } from 'react'
import { Navigate } from 'react-router'
import { useSignedInUser } from '../auth/authContext'
import { LoadingState } from '../components/states/states'
import { landingPathFor } from './sections'

const SignInPage = lazy(() => import('../pages/SignInPage'))
const NotFoundPage = lazy(() => import('../pages/NotFoundPage'))

export function SignInRoute() {
  return (
    <Suspense fallback={<LoadingState fullScreen />}>
      <SignInPage />
    </Suspense>
  )
}

export function NotFoundRoute() {
  return <NotFoundPage />
}

/** "/" sends each role to its landing section (Orders unless the role lacks it). */
export function LandingRoute() {
  const { role } = useSignedInUser()
  return <Navigate to={landingPathFor(role)} replace />
}
