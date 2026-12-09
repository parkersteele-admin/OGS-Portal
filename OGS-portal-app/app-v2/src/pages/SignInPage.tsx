import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { FirebaseError } from 'firebase/app'
import { useAuth } from '../auth/authContext'
import { LoadingState } from '../components/states/states'
import { useOnlineStatus } from '../components/states/useOnlineStatus'
import './sign-in.css'

function messageFor(error: unknown): string {
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
      case 'auth/invalid-email':
        return 'Email or password is incorrect.'
      case 'auth/too-many-requests':
        return 'Too many attempts. Wait a few minutes or reset your password.'
      case 'auth/user-disabled':
        return 'This account has been disabled. Contact an admin.'
      case 'auth/network-request-failed':
        return "Can't reach the server. Check your connection."
      default:
        if (error.code.startsWith('appCheck/')) return 'Security check failed. Reload the page and try again.'
    }
  }
  return 'Sign-in failed. Try again.'
}

export default function SignInPage() {
  const { state, signIn, sendPasswordReset } = useAuth()
  const location = useLocation()
  const online = useOnlineStatus()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (state.status === 'loading') return <LoadingState fullScreen label="Checking your session" />
  if (state.status === 'signedIn') {
    const from = (location.state as { from?: string } | null)?.from
    return <Navigate to={from && from !== '/sign-in' ? from : '/'} replace />
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await signIn(email, password)
    } catch (err) {
      setError(messageFor(err))
    } finally {
      setBusy(false)
    }
  }

  const onReset = async () => {
    setError(null)
    setNotice(null)
    if (!email.trim()) {
      setError('Enter your email first, then tap Forgot password.')
      return
    }
    try {
      await sendPasswordReset(email)
    } catch {
      // Same message either way, so the form does not reveal which emails exist.
    }
    setNotice('If that email has an account, a reset link is on its way.')
  }

  return (
    <div className="sign-in">
      <div className="sign-in__brand">
        <img src="/brand/ogs-logo-on-dark.svg" alt="Ohio Gas Supply" width="200" height="79" />
      </div>
      <form className="sign-in__form" onSubmit={(e) => void onSubmit(e)} noValidate>
        <h1 className="sign-in__title">Sign in</h1>
        {!online ? (
          <p className="form-msg form-msg--warn" role="status">
            You're offline. Connect to sign in.
          </p>
        ) : null}
        {state.status === 'error' ? (
          <p className="form-msg form-msg--error" role="alert">
            {state.error.message}
          </p>
        ) : null}
        <label className="field">
          <span className="field__label">Email</span>
          <input
            className="field__input"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field__label">Password</span>
          <input
            className="field__input"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error ? (
          <p className="form-msg form-msg--error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="form-msg" role="status">
            {notice}
          </p>
        ) : null}
        <button
          type="submit"
          className="btn btn--primary btn--block"
          disabled={busy || !online || state.status === 'error' || !email || !password}
        >
          {busy ? 'Signing in' : 'Sign in'}
        </button>
        <button type="button" className="btn btn--link" onClick={() => void onReset()} disabled={!online}>
          Forgot password
        </button>
      </form>
    </div>
  )
}
