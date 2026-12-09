import { useState } from 'react'
import { Link, Route, Routes } from 'react-router'
import { useAuth, useSignedInUser } from '../../auth/authContext'
import { PermissionDenied } from '../../components/states/states'
import { ChevronRightIcon } from '../../shell/icons'
import AssetTypesPage from './AssetTypesPage'
import ProductsPage from './ProductsPage'
import { ROLE_LABELS } from '../../auth/roles'
import { appEnv } from '../../lib/env'
import { PageHeader } from '../../shell/PageHeader'
import './settings.css'

export default function SettingsPage() {
  const { role } = useSignedInUser()
  const adminOnly = (el: React.ReactElement) => (role === 'admin' ? el : <PermissionDenied />)
  return (
    <Routes>
      <Route index element={<SettingsHome />} />
      <Route path="products" element={adminOnly(<ProductsPage />)} />
      <Route path="asset-types" element={adminOnly(<AssetTypesPage />)} />
    </Routes>
  )
}

function SettingsHome() {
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
      {role === 'admin' ? (
        <section className="card" aria-labelledby="catalog-heading" style={{ marginTop: 'var(--space-4)' }}>
          <h2 id="catalog-heading" className="card__title">
            Catalog (admin)
          </h2>
          <ul className="card-list">
            <li>
              <Link to="products" className="list-card">
                <div className="list-card__main">
                  <span className="list-card__title">Products</span>
                  <span className="list-card__meta">Names, SKUs, standard rates, QuickBooks item IDs</span>
                </div>
                <ChevronRightIcon className="list-card__chevron" />
              </Link>
            </li>
            <li>
              <Link to="asset-types" className="list-card">
                <div className="list-card__main">
                  <span className="list-card__title">Asset types</span>
                  <span className="list-card__meta">Cylinders, cages and dollies: daily rent rate and owner</span>
                </div>
                <ChevronRightIcon className="list-card__chevron" />
              </Link>
            </li>
          </ul>
        </section>
      ) : null}
      <p className="app-meta">
        Version {__APP_VERSION__} · {appEnv}
      </p>
    </>
  )
}
