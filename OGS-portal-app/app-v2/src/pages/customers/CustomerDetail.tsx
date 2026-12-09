import { useState } from 'react'
import { Link, Route, Routes, useParams } from 'react-router'
import { CustomerStatusBadge, TabLinks } from '../../components/ui/bits'
import { EmptyState, ErrorState, LoadingState } from '../../components/states/states'
import { useCustomer } from '../../lib/data'
import { BackIcon } from '../../shell/icons'
import { CustomerForm } from './CustomerForm'
import { AssetsTab } from './AssetsTab'
import { ContactsTab } from './ContactsTab'
import { LocationsTab } from './LocationsTab'
import { OrdersTab } from './OrdersTab'
import { OverviewTab } from './OverviewTab'
import { PricingTab } from './PricingTab'

export default function CustomerDetail() {
  const { customerId = '' } = useParams()
  const customer = useCustomer(customerId)
  const [editing, setEditing] = useState(false)

  const back = (
    <Link to="/customers" className="back-link">
      <BackIcon /> Customers
    </Link>
  )

  if (customer.status === 'loading') return <LoadingState label="Loading customer" />
  if (customer.status === 'error')
    return (
      <>
        {back}
        <ErrorState title="Could not load customer" error={customer.error} onRetry={customer.retry} />
      </>
    )
  if (customer.data === null)
    return (
      <>
        {back}
        <EmptyState title="Customer not found">
          <p>It may have been removed, or the link is wrong.</p>
        </EmptyState>
      </>
    )

  const c = customer.data
  const base = `/customers/${c.id}`
  return (
    <>
      {back}
      <header className="page-header">
        <div className="grow">
          <h1 className="page-header__title" style={{ overflowWrap: 'anywhere' }}>
            {c.name}
          </h1>
          <div className="row" style={{ marginTop: 'var(--space-2)' }}>
            <CustomerStatusBadge status={c.status} />
          </div>
        </div>
        <div className="page-header__actions">
          <Link to={`/orders/new?customerId=${encodeURIComponent(c.id)}`} className="btn btn--secondary">
            New order
          </Link>
          <button type="button" className="btn btn--primary" onClick={() => setEditing(true)}>
            Edit
          </button>
        </div>
      </header>

      <TabLinks
        label="Customer sections"
        tabs={[
          { to: base, label: 'Overview', end: true },
          { to: `${base}/contacts`, label: 'Contacts' },
          { to: `${base}/locations`, label: 'Locations' },
          { to: `${base}/pricing`, label: 'Pricing' },
          { to: `${base}/orders`, label: 'Orders' },
          { to: `${base}/assets`, label: 'Assets' },
        ]}
      />

      <Routes>
        <Route index element={<OverviewTab customer={c} />} />
        <Route path="contacts" element={<ContactsTab customerId={c.id} />} />
        <Route path="locations" element={<LocationsTab customerId={c.id} />} />
        <Route path="pricing" element={<PricingTab customerId={c.id} />} />
        <Route path="orders" element={<OrdersTab customerId={c.id} />} />
        <Route path="assets" element={<AssetsTab customerId={c.id} />} />
      </Routes>

      {editing ? <CustomerForm customer={c} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} /> : null}
    </>
  )
}
