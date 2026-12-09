import { useState } from 'react'
import { useAuth, useSignedInUser } from '../../auth/authContext'
import { ROLE_LABELS } from '../../auth/roles'
import { appEnv } from '../../lib/env'
import { PageHeader } from '../../shell/PageHeader'
import './settings.css'

export default function SettingsPage() {
  const { user, role } = useSignedInUser()
  const { refreshClaims, signOut } = useAuth()
  const [refreshing, setRefreshing] = useState(false)

  const refresh = async () => {
    setRefreshing(true)
    try {
      await refreshClaims()
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <>
      <PageHeader title="Settings" />
      <section className="card" aria-labelledby="account-heading">
        <h2 id="account-heading" className="card__title">
          Signed in
        </h2>
        <dl className="details">
          <div>
            <dt>Name</dt>
            <dd>{user.displayName ?? 'Not set'}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{user.email ?? 'Not set'}</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>
              <span className="role-badge">{role ? ROLE_LABELS[role] : 'None'}</span>
            </dd>
          </div>
          <div>
            <dt>User ID</dt>
            <dd className="mono">{user.uid}</dd>
          </div>
        </dl>
        <div className="card__actions">
          <button type="button" className="btn btn--secondary" onClick={() => void refresh()} disabled={refreshing}>
            {refreshing ? 'Refreshing' : 'Refresh access'}
          </button>
          <button type="button" className="btn btn--secondary" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </section>
      <p className="app-meta">
        Version {__APP_VERSION__} · {appEnv}
      </p>
    </>
  )
}
